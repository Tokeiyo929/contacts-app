// 亲人与非亲人分表：contacts 只留族记亲人，微信导入的普通好友移到 friends 表
// 亲人判定：wxid LIKE 'zuji_%' 或 tags.zid 存在（微信/族记合并行）
// 用法：node scripts/split_family_friends.mjs [--apply]（不带 --apply 只预览）
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const APPLY = process.argv.includes("--apply");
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
const FAMILY_PRED = `wxid LIKE 'zuji_%' OR tags->>'zid' IS NOT NULL`;

const all = await run(() => sql.query(`SELECT id, wxid, remark, phone, tags FROM contacts ORDER BY id`));
const family = all.filter((r) => String(r.wxid).startsWith("zuji_") || (r.tags && r.tags.zid));
const others = all.filter((r) => !(String(r.wxid).startsWith("zuji_") || (r.tags && r.tags.zid)));

mkdirSync("D:/GitHub/contacts-app/backup", { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `D:/GitHub/contacts-app/backup/split-family-friends-${stamp}.json`;
writeFileSync(backupPath, JSON.stringify({ family: family.length, others, all }, null, 2), "utf-8");

console.log(`contacts 总数 ${all.length} = 亲人 ${family.length} + 非亲人 ${others.length} (apply=${APPLY})`);
console.log("非亲人示例:", others.slice(0, 5).map((r) => `${r.remark}(id${r.id})`));

if (APPLY) {
  await run(() => sql.query(`CREATE TABLE IF NOT EXISTS friends (LIKE contacts INCLUDING ALL)`));
  const moved = await run(() => sql.query(
    `WITH moved AS (
       INSERT INTO friends SELECT * FROM contacts WHERE NOT (${FAMILY_PRED}) RETURNING id
     )
     DELETE FROM contacts c USING moved m WHERE c.id = m.id RETURNING c.id`
  ));
  const cnt = await run(() => sql.query(`SELECT
     (SELECT COUNT(*) FROM contacts) AS contacts,
     (SELECT COUNT(*) FROM friends) AS friends`));
  console.log(`已迁移 ${moved.length} 行 | contacts=${cnt[0].contacts} friends=${cnt[0].friends}`);
} else {
  console.log("dry-run 完成，加 --apply 执行迁移");
}
console.log("backup:", backupPath);
