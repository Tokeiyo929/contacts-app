// 把族记结构化关系写入 contacts.tags（wxid=zuji_<id> 的 202 行）
// tags JSON: {"gen":N,"pa":[父id],"sp":[配偶id]}；幂等可重复执行
// 用法：node scripts/add_zuji_relations.mjs [--apply]（不带 --apply 只打印不写库）
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const APPLY = process.argv.includes("--apply");
const envText = readFileSync("D:/GitHub/MyFood/.env", "utf-8");
const DATABASE_URL = envText.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g, "");
const people = JSON.parse(readFileSync("D:/tmp/zuji_tree_clean.json", "utf-8"));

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

// 主线世代：从始祖涂继修 BFS，配偶跟随配偶世代（与导入 description 的第N代口径一致）
const ROOT_NAME = "涂继修";
const root = people.find((p) => p.name === ROOT_NAME);
const children = new Map();
for (const p of people) for (const pa of p.parents || []) {
  if (!children.has(pa)) children.set(pa, []);
  children.get(pa).push(p.id);
}
const gen = new Map();
if (root) {
  gen.set(root.id, 1);
  let frontier = [root.id];
  while (frontier.length) {
    const nxt = [];
    for (const u of frontier) for (const c of children.get(u) || []) {
      if (!gen.has(c)) { gen.set(c, gen.get(u) + 1); nxt.push(c); }
    }
    frontier = nxt;
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of people) if (!gen.has(p.id)) {
      for (const s of p.spouses || []) if (gen.has(s)) { gen.set(p.id, gen.get(s)); changed = true; break; }
    }
  }
}

// 备份现有 tags
const rows = await run(() => sql.query(`SELECT id, wxid, tags FROM contacts WHERE wxid LIKE 'zuji_%'`));
mkdirSync("D:/GitHub/contacts-app/backup", { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `D:/GitHub/contacts-app/backup/zuji-relations-${stamp}.json`;
writeFileSync(backupPath, JSON.stringify(rows, null, 2), "utf-8");

const byId = new Map(rows.map((r) => [r.wxid.slice(5), r.id])); // 族记id -> contacts.id
let updated = 0;
const samples = [];
for (const p of people) {
  const rowId = byId.get(String(p.id));
  if (!rowId) continue;
  const tags = JSON.stringify({
    gen: gen.get(p.id) ?? null,
    pa: p.parents || [],
    sp: p.spouses || [],
  });
  if (samples.length < 3) samples.push({ wxid: `zuji_${p.id}`, contactId: rowId, tags });
  if (APPLY) {
    await run(() => sql.query(`UPDATE contacts SET tags = $1::jsonb WHERE id = $2`, [tags, rowId]));
  }
  updated++;
}

console.log(JSON.stringify({ apply: APPLY, zujiRows: rows.length, updated, backup: backupPath, samples }, null, 2));
if (!APPLY) console.log("dry-run 完成，加 --apply 执行写入");
