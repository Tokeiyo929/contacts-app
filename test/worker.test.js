import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { createWorker } from "../src/worker.js";

const db = new PGlite();
const env = { DATABASE_URL: "memory", CONTACTS_PIN: "test" };
let queries = 0;
const worker = createWorker(() => ({
  async query(text, params) {
    queries++;
    return (await db.query(text, params)).rows;
  },
}));

before(async () => {
  await db.exec(`
    CREATE SEQUENCE contacts_seq MINVALUE 0 START 0;
    CREATE TABLE people (
      id integer PRIMARY KEY, name text, phone text, description text, province text,
      city text, avatar_url text, notes text, added_at timestamptz
    );
    CREATE TABLE contacts (
      id integer PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
      tags jsonb CHECK (tags <> '["invalid"]'::jsonb)
    );
    INSERT INTO people(id, name) VALUES (99, 'other');
  `);
});
after(() => db.close());

async function call(path, method = "GET", data, pin = "test", status = 200) {
  const request = new Request("https://local/api/" + path, {
    method,
    headers: pin ? { "X-Pin": pin } : {},
    body: typeof data === "string" ? data : JSON.stringify(data),
  });
  const response = await worker.fetch(request, env);
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  return body;
}

test("登录与鉴权不访问数据库，空值、损坏的 JSON 有明确错误", async () => {
  await call("login", "POST", null, null, 400);
  await call("login", "POST", "{", null, 400);
  await call("login", "POST", { pin: "wrong" }, null, 401);
  assert.deepEqual(await call("login", "POST", { pin: "test" }, null), { ok: true });
  await call("contacts", "GET", undefined, null, 401);
  await call("contacts/0", "DELETE", undefined, "wrong", 401);
  await call("contacts", "POST", [], "test", 400);
  await call("contacts/0", "PATCH", { phone: 123 }, "test", 400);
  await call("contacts/0", "PATCH", { remark: "old" }, "test", 400);
  await call("contacts/9007199254740992", "GET", undefined, "test", 400);
  assert.equal(queries, 0);
});

test("编号 0、家谱对象、仅改标签、只改公共字段与跨表写入", async () => {
  const tags = { zid: 0, sp: [1] };
  const start = queries;
  const { id } = await call("contacts", "POST", { name: "A", tags });
  assert.equal(id, 0);
  assert.equal(queries - start, 1);
  const { contacts } = await call("contacts");
  assert.equal(contacts.length, 1);
  assert.deepEqual(contacts[0].tags, tags);
  const path = "contacts/" + id;
  await call(path, "PATCH", { name: "B" });
  await call(path, "PATCH", { tags: ["family"] });
  const { contact } = await call(path);
  assert.equal(contact.name, "B");
  assert.deepEqual(contact.tags, ["family"]);
  const count = queries;
  await call(path, "PATCH", { phone: "123", notes: "O'Connor", tags });
  assert.equal(queries - count, 1);
  assert.deepEqual((await call(path)).contact, { ...contact, phone: "123", notes: "O'Connor", tags });
  await call(path, "DELETE");
  await call(path, "GET", undefined, "test", 404);
  assert.equal((await db.query("SELECT id FROM people WHERE id = 0")).rows.length, 0);
});

test("不允许用联系人接口修改或删除其他 people 记录", async () => {
  for (const data of [{ name: "edited" }, { tags: [] }, { tags: [], phone: "1" }]) {
    await call("contacts/99", "PATCH", data, "test", 404);
  }
  await call("contacts/99", "DELETE", undefined, "test", 404);
  assert.deepEqual((await db.query("SELECT name FROM people WHERE id = 99")).rows, [{ name: "other" }]);
});

test("第二张表写入失败会回滚，内部错误不返回客户端", async () => {
  const body = await call("contacts", "POST", { name: "orphan", tags: ["invalid"] }, "test", 500);
  assert.doesNotMatch(body.error, /constraint|contacts|tags/);
  assert.equal((await db.query("SELECT id FROM people WHERE name = 'orphan'")).rows.length, 0);
});
