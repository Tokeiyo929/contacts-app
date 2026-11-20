// 把备注里的「前缀-姓名」拆开：prefix 存前缀，remark 只留姓名
// 用法：node scripts/split_prefix.mjs
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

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

await run(() => sql.query(`ALTER TABLE contacts ADD COLUMN IF NOT EXISTS prefix text NOT NULL DEFAULT ''`));

const rows = await run(() =>
  sql.query(`SELECT id, remark, prefix FROM contacts WHERE remark LIKE '%-%' AND prefix = '' ORDER BY id`)
);

const changes = [];
for (const r of rows) {
  const idx = String(r.remark).indexOf("-");
  if (idx <= 0) continue;
  const prefix = String(r.remark).slice(0, idx).trim();
  const name = String(r.remark).slice(idx + 1).trim();
  if (!prefix || !name) continue;
  changes.push({ id: r.id, prefix, name });
}

if (!changes.length) {
  console.log("没有需要拆分的前缀");
  process.exit(0);
}

mkdirSync("D:/GitHub/contacts-app/backup", { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `D:/GitHub/contacts-app/backup/prefix-split-${stamp}.json`;
writeFileSync(backupPath, JSON.stringify(changes, null, 2), "utf-8");

for (const c of changes) {
  await run(() =>
    sql.query(`UPDATE contacts SET prefix = $1, remark = $2, updated_at = now() WHERE id = $3`, [
      c.prefix,
      c.name,
      c.id,
    ])
  );
}

console.log(JSON.stringify({ backup: backupPath, changed: changes }, null, 2));
