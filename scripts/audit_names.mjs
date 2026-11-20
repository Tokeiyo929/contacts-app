// 盘点联系人姓名情况：备注/昵称是否像真人姓名
// 用法：node scripts/audit_names.mjs
import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";

const envText = readFileSync("D:/GitHub/MyFood/.env", "utf-8");
const DATABASE_URL = envText.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g, "");

async function query(sqlText) {
  const sql = neon(DATABASE_URL);
  let lastErr;
  for (let i = 0; i < 4; i++) {
    try {
      return await sql.query(sqlText);
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw lastErr;
}

const rows = await query(`
  SELECT id, wxid, wechat_id, remark, nickname, phone, country, province, city,
         signature, description, tags, starred
  FROM contacts ORDER BY id
`);

// 判断备注是否像真人姓名
const CJK = /[\u4e00-\u9fa5]/;
function looksLikeRealName(s) {
  if (!s) return false;
  const t = String(s).trim();
  if (!t) return false;
  // 纯中文（2-4 字）最像姓名；中文+称谓/后缀也算
  if (CJK.test(t) && t.replace(/[^\u4e00-\u9fa5]/g, "").length >= 2) {
    // 排除明显的营销/机构名
    if (/(公司|有限|科技|工作室|客服|助理|老师|团队|官方|旗舰|批发|代购|微商)/.test(t)) return false;
    return true;
  }
  return false;
}

const detail = rows.map((r) => ({
  id: r.id,
  remark: r.remark || "",
  nickname: r.nickname || "",
  wechat_id: r.wechat_id || "",
  wxid: r.wxid || "",
  phone: r.phone || "",
  region: [r.country, r.province, r.city].filter(Boolean).join(" · "),
  remarkReal: looksLikeRealName(r.remark),
  nicknameReal: looksLikeRealName(r.nickname),
}));

const noRemark = detail.filter((d) => !d.remark);
const remarkNotName = detail.filter((d) => d.remark && !d.remarkReal);
const noRealName = detail.filter((d) => !d.remarkReal);

console.log(JSON.stringify({
  total: rows.length,
  withRemark: rows.filter((r) => (r.remark || "").trim()).length,
  noRemarkCount: noRemark.length,
  remarkNotNameCount: remarkNotName.length,
  noRealNameCount: noRealName.length,
}, null, 2));

console.log("\n=== A. 没有备注（显示昵称） ===");
for (const d of noRemark) {
  console.log([d.id, d.nickname, d.wechat_id, d.phone, d.region].join(" | "));
}

console.log("\n=== B. 有备注但不像真人姓名 ===");
for (const d of remarkNotName) {
  console.log([d.id, d.remark, d.nickname, d.wechat_id, d.phone, d.region].join(" | "));
}

console.log("\n=== 全部有备注 ===");
for (const d of detail.filter((x) => x.remark)) {
  console.log([d.id, d.remark, "|", d.nickname, "|", d.wechat_id].join(" "));
}
