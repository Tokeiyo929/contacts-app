// 按 id 删除联系人（先备份到 backup/，仅删本应用记录）
// 用法：node scripts/delete_contacts.mjs 1 2 3
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const ids = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
if (!ids.length) {
  console.error("用法: node scripts/delete_contacts.mjs <id> [id...]");
  process.exit(1);
}

const envText = readFileSync("D:/GitHub/MyFood/.env", "utf-8");
const DATABASE_URL = envText.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g, "");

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

const rows = await run(() =>
  sql.query(
    `SELECT * FROM contacts WHERE id = ANY($1::int[]) ORDER BY id`,
    [ids]
  )
);
if (!rows.length) {
  console.log("没有匹配的联系人");
  process.exit(0);
}

mkdirSync("D:/GitHub/contacts-app/backup", { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `D:/GitHub/contacts-app/backup/deleted-${stamp}.json`;
writeFileSync(backupPath, JSON.stringify(rows, null, 2), "utf-8");

const deleted = await run(() =>
  sql.query(`DELETE FROM contacts WHERE id = ANY($1::int[]) RETURNING id`, [ids])
);

console.log(JSON.stringify({
  backup: backupPath,
  requested: ids.length,
  deleted: deleted.map((r) => r.id).sort((a, b) => a - b),
  missing: ids.filter((id) => !rows.find((r) => r.id === id)),
}, null, 2));
