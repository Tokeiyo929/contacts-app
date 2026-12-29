import test from "node:test";
import assert from "node:assert/strict";
import { createWorker } from "../src/worker.js";

const phone = "+8613000000000";
const token = "a".repeat(64);
const auth = { Authorization: "Bearer " + token };

function setup(handler) {
  const env = {
    DATABASE_URL: "memory",
    CONTACTS_PIN: "obsolete",
    OWNER_LOGIN: handler && {
      idFromName: name => name,
      get(name) {
        assert.equal(name, "contacts-app:owner:v1");
        return { fetch: (input, init) => handler(new Request(input, init)) };
      },
    },
  };
  let queries = 0;
  const worker = createWorker(() => ({ query: async () => { queries++; return []; } }));
  return {
    queries: () => queries,
    call(path, method = "GET", headers = {}, body) {
      return worker.fetch(new Request("https://local" + path, {
        method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
      }), env);
    },
  };
}

test("短信登录、会话验证和退出使用独立实例，私有资料不转发", async () => {
  let active = false;
  const { call, queries } = setup(async request => {
    const path = new URL(request.url).pathname;
    if (path === "/auth/send") {
      assert.deepEqual(await request.json(), { phone });
      return Response.json({ ok: true });
    }
    if (path === "/auth/verify") {
      const data = await request.json();
      if (data.phone !== phone || data.code !== "012345") return new Response(null, { status: 401 });
      active = true;
      return Response.json({ ok: true, token });
    }
    assert.equal(request.headers.get("Authorization"), auth.Authorization);
    assert.equal(request.headers.get("X-Pin"), null);
    assert.equal(request.body, null);
    if (!active) return new Response(null, { status: 401 });
    if (path === "/auth/logout") {
      assert.equal(request.method, "POST");
      active = false;
    } else {
      assert.equal(request.method, "GET");
      assert.equal(request.url, "https://owner/session");
    }
    return Response.json({ ok: true });
  });
  assert.equal((await call("/auth/send", "POST", {}, { phone })).status, 200);
  const verify = code => call("/auth/verify", "POST", {}, { phone, code });
  assert.equal((await verify("111111")).status, 401);
  assert.equal((await call("/api/contacts", "GET", auth)).status, 401);
  assert.equal(queries(), 0);
  assert.deepEqual(await (await verify("012345")).json(), { ok: true, token });
  assert.equal((await call("/api/contacts", "GET", auth)).status, 200);
  assert.equal((await call("/api/contacts/0?query=private", "PATCH",
    { ...auth, "X-Pin": "obsolete" }, { phone: 42 })).status, 400);
  assert.equal((await call("/auth/logout", "POST", auth)).status, 200);
  assert.equal((await call("/api/contacts/0", "DELETE", auth)).status, 401);
  assert.equal(queries(), 1);
});

test("拒绝旧密码、无效令牌和内部路由", async () => {
  let calls = 0;
  const { call, queries } = setup(() => { calls++; return Response.json({ ok: true }); });
  const legacy = { "X-Pin": "obsolete" };
  assert.equal((await call("/api/login", "POST", legacy, { pin: "obsolete" })).status, 404);
  for (const [path, method] of [["", "GET"], ["", "POST"], ["/0", "GET"], ["/0", "PATCH"],
                               ["/0", "DELETE"], ["/0/relationships", "PUT"]]) {
    for (const headers of [legacy, {}, { Authorization: "Bearer invalid" }]) {
      assert.equal((await call("/api/contacts" + path, method, headers)).status, 401);
    }
  }
  assert.equal((await call("/auth/send")).status, 404);
  assert.equal((await call("/auth/session", "POST", auth)).status, 404);
  assert.equal((await call("/auth/logout", "POST")).status, 401);
  assert.equal(calls, 0);
  assert.equal(queries(), 0);
});

test("透传短信限流，绑定缺失或验证响应异常时拒绝访问", async () => {
  const { call } = setup(() => Response.json({ ok: false, retryAfter: 42 }, { status: 429 }));
  const limited = await call("/auth/send", "POST", {}, { phone });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).retryAfter, 42);
  for (const handler of [undefined, () => { throw Error(); }, () => new Response("bad"),
                         () => Response.json({ ok: false }), () => Response.json({ ok: true }, { status: 503 })]) {
    const service = setup(handler);
    assert.equal((await service.call("/api/contacts", "GET", auth)).status, 503);
    assert.equal(service.queries(), 0);
  }
  assert.equal((await setup().call("/auth/send", "POST", {}, { phone })).status, 503);
});
