// 导入族记家谱 202 人到 contacts 表（wxid=zuji_<族记id>，关系写 description）
// 用法：node scripts/import_zuji_tree.mjs
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const envText = readFileSync("D:/GitHub/MyFood/.env", "utf-8");
const DATABASE_URL = envText.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g, "");
const items = JSON.parse(readFileSync("D:/tmp/zuji_import.json", "utf-8"));

async function run(fn) {
  let lastErr;
  for (let i = 0; i < 4; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw lastErr;
}

const sql = neon(DATABASE_URL);

// 幂等：已存在的 zuji_ 行跳过
const existing = await run(() => sql.query(`SELECT wxid FROM contacts WHERE wxid LIKE 'zuji_%'`));
const have = new Set(existing.map((r) => r.wxid));
const pending = items.filter((it) => !have.has(it.wxid));

let inserted = 0;
for (const it of pending) {
  await run(() =>
    sql.query(
      `INSERT INTO contacts (wxid, wechat_id, remark, nickname, phone, description) VALUES ($1,$2,$3,$4,$5,$6)`,
      [it.wxid, "", it.remark, it.nickname, it.phone, it.description]
    )
  );
  inserted++;
  if (inserted % 40 === 0) console.log(`... ${inserted}/${pending.length}`);
}

mkdirSync("D:/GitHub/contacts-app/backup", { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `D:/GitHub/contacts-app/backup/zuji-import-${stamp}.json`;
writeFileSync(backupPath, JSON.stringify({ inserted, skipped: have.size, items: pending }, null, 2), "utf-8");

console.log(JSON.stringify({ total: items.length, inserted, skippedExisting: have.size, backup: backupPath }, null, 2));
