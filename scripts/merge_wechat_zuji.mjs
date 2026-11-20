// 合并微信导入与族记导入的同名联系人（同一个人两条记录）
// 保留微信行（真实 wxid/头像/added_at），并入族记 tags/电话/描述，删除 zuji 行
// tags 额外带 zid（族记 id），家谱图节点 id 不变，连线引用不断
// 用法：node scripts/merge_wechat_zuji.mjs --apply（不带 --apply 只预览）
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
const rows = await run(() => sql.query(`SELECT * FROM contacts ORDER BY id`));
const zuji = rows.filter((r) => String(r.wxid).startsWith("zuji_"));
const wx = rows.filter((r) => !String(r.wxid).startsWith("zuji_"));

const zByName = new Map(zuji.map((r) => [r.remark, r]));
const pairs = [];
for (const w of wx) {
  const n = (w.remark || "").trim();
  const z = n && zByName.get(n);
  if (z && !z._taken) {
    z._taken = true;
    pairs.push([w, z]);
  }
}

mkdirSync("D:/GitHub/contacts-app/backup", { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `D:/GitHub/contacts-app/backup/wechat-zuji-merge-${stamp}.json`;
writeFileSync(backupPath, JSON.stringify({ pairs: pairs.map(([w, z]) => ({ wechat: w, zuji: z })) }, null, 2), "utf-8");

console.log(`同名对: ${pairs.length} (apply=${APPLY})`);
let merged = 0;
for (const [w, z] of pairs) {
  const description = [w.description, z.description].filter(Boolean).join("\n");
  const phone = w.phone || z.phone || "";
  let tags = null;
  try {
    if (z.tags) tags = typeof z.tags === "string" ? JSON.parse(z.tags) : z.tags;
  } catch (e) { /* 无 tags */ }
  if (tags) tags.zid = String(z.wxid).slice(5);
  console.log(`  『${w.remark}』 微信id${w.id} ← ${z.wxid}(id${z.id}) phone:${w.phone || "无"}+${z.phone || "无"}→${phone || "无"} tags:${tags ? "yes" : "no"}`);
  if (APPLY) {
    await run(() =>
      sql.query(
        `UPDATE contacts SET description = $1, phone = $2, tags = $3::jsonb WHERE id = $4`,
        [description, phone, tags ? JSON.stringify(tags) : null, w.id]
      )
    );
    await run(() => sql.query(`DELETE FROM contacts WHERE id = $1`, [z.id]));
    merged++;
  }
}
console.log(APPLY ? `已合并 ${merged} 对` : "dry-run 完成，加 --apply 执行");
console.log("backup:", backupPath);
