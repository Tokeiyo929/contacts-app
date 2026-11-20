// 把微信导出的加好友时间写入 contacts.added_at（按 wxid 匹配）
// 用法：node scripts/import_added_at.mjs
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const envText = readFileSync("D:/GitHub/MyFood/.env", "utf-8");
const DATABASE_URL = envText.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g, "");
const items = JSON.parse(readFileSync("D:/tmp/added_at.json", "utf-8"));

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
await run(() => sql.query(`ALTER TABLE contacts ADD COLUMN IF NOT EXISTS added_at timestamptz`));

const contacts = await run(() => sql.query(`SELECT id, wxid, remark FROM contacts`));
const byWxid = new Map(contacts.map((c) => [String(c.wxid), c]));

const matched = [];
const unmatchedContacts = [];
for (const c of contacts) {
  const hit = items.find((i) => i.wxid === c.wxid);
  if (hit) matched.push({ id: c.id, wxid: c.wxid, remark: c.remark, added_at: hit.added_at });
  else unmatchedContacts.push({ id: c.id, wxid: c.wxid, remark: c.remark });
}

for (const m of matched) {
  await run(() =>
    sql.query(`UPDATE contacts SET added_at = $1 WHERE id = $2`, [m.added_at, Number(m.id)])
  );
}

mkdirSync("D:/GitHub/contacts-app/backup", { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `D:/GitHub/contacts-app/backup/added-at-${stamp}.json`;
writeFileSync(backupPath, JSON.stringify({ matched, unmatchedContacts }, null, 2), "utf-8");

console.log(JSON.stringify({
  contacts: contacts.length,
  matched: matched.length,
  unmatchedContacts,
  backup: backupPath,
}, null, 2));
