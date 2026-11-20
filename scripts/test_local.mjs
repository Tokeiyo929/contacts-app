// 本地验证 Worker 逻辑（不部署，直接调 worker.fetch）
import worker from "../src/worker.js";
import { readFileSync } from "node:fs";

const envText = readFileSync("D:/GitHub/MyFood/.env", "utf-8");
const DATABASE_URL = envText.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g, "");
const env = { DATABASE_URL, CONTACTS_PIN: "test-pin-9527" };

const call = async (path, opts = {}, pin = env.CONTACTS_PIN) => {
  const headers = { "Content-Type": "application/json", ...(pin ? { "X-Pin": pin } : {}) };
  // 本机→Neon 偶发断流，连接类失败自动重试
  let lastErr;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await worker.fetch(new Request("http://x" + path, { ...opts, headers }), env, {});
      const body = res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text();
      return { status: res.status, body };
    } catch (e) {
      lastErr = e;
      await new Promise(r => setTimeout(r, 800 * (i + 1)));
    }
  }
  return { status: 599, body: { error: String(lastErr) } };
};

let fail = 0;
const check = (name, cond, extra = "") => {
  console.log((cond ? "✓" : "✗") + " " + name + (cond ? "" : "  " + extra));
  if (!cond) fail++;
};

const resDetail = (r) => typeof r.body === "string" ? r.body.slice(0, 200) : JSON.stringify(r.body).slice(0, 200);

// 1. 错误 PIN 拒绝
const bad = await call("/api/contacts", {}, "wrong-pin");
check("错误 PIN 返回 401", bad.status === 401);

// 2. 无 PIN 拒绝
const anon = await call("/api/contacts", {}, null);
check("无 PIN 返回 401", anon.status === 401);

// 3. 登录
const login = await call("/api/login", { method: "POST", body: JSON.stringify({ pin: env.CONTACTS_PIN }) });
check("登录成功", login.status === 200 && login.body.ok === true);

// 4. 列表
const list = await call("/api/contacts");
check("列表 200", list.status === 200, resDetail(list));
check("列表 46 人", (list.body.contacts || []).length === 46, "got " + (list.body.contacts || []).length);
const first = list.body.contacts[0];
check("字段完整", typeof first.wxid === "string" && typeof first.prefix === "string" && typeof first.added_at === "string" && Array.isArray(first.tags) && "starred" in first);

// 5. PATCH 星标 + 备注 + 标签
const patch = await call(`/api/contacts/${first.id}`, {
  method: "PATCH",
  body: JSON.stringify({ starred: true, remark: "测试备注XYZ", tags: ["测试", "同事"] }),
});
check("PATCH 200", patch.status === 200, JSON.stringify(patch.body).slice(0, 120));
check("PATCH 生效", patch.body.contact?.starred === true && patch.body.contact?.remark === "测试备注XYZ");

// 6. 还原
const restore = await call(`/api/contacts/${first.id}`, {
  method: "PATCH",
  body: JSON.stringify({ starred: false, remark: first.remark, tags: first.tags }),
});
check("还原成功", restore.status === 200);

// 7. 详情
const detail = await call(`/api/contacts/${first.id}`);
check("详情 200", detail.status === 200 && detail.body.contact?.wxid === first.wxid);

// 7.5 新增 + 删除
const add = await call("/api/contacts", {
  method: "POST",
  body: JSON.stringify({ wxid: "test_del_check", remark: "临时测试" }),
});
check("新增 200", add.status === 200 && add.body.id > 0, resDetail(add));
const del = await call(`/api/contacts/${add.body.id}`, { method: "DELETE" });
check("删除 200", del.status === 200, resDetail(del));
const delGone = await call(`/api/contacts/${add.body.id}`);
check("删除后 404", delGone.status === 404);
const delAgain = await call(`/api/contacts/${add.body.id}`, { method: "DELETE" });
check("重复删除 404", delAgain.status === 404);

// 8. 页面
const page = await call("/", {}, null);
check("首页 HTML", typeof page.body === "string" && page.body.includes("联系人"));

console.log(fail ? `\n${fail} 项失败` : "\n全部通过");
process.exit(fail ? 1 : 0);
