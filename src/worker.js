// 联系人应用 - Cloudflare Worker（纯 API，网页版已移除，小程序为唯一入口）
// 数据存 Neon Postgres（contacts 表，族记亲人）
import { neon } from "@neondatabase/serverless";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

const text = (body) =>
  new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (typeof env.DATABASE_URL !== "string" || !env.DATABASE_URL) {
      return json({ error: "DATABASE_URL missing" }, 500);
    }
    if (typeof env.CONTACTS_PIN !== "string" || !env.CONTACTS_PIN) {
      return json({ error: "CONTACTS_PIN missing" }, 500);
    }

    // ---------- 登录 ----------
    if (url.pathname === "/api/login" && request.method === "POST") {
      const { pin } = await request.json().catch(() => ({}));
      if (pin === env.CONTACTS_PIN) return json({ ok: true });
      return json({ error: "PIN 错误" }, 401);
    }

    // ---------- API 鉴权 ----------
    if (url.pathname.startsWith("/api/")) {
      const pin = request.headers.get("X-Pin");
      if (pin !== env.CONTACTS_PIN) return json({ error: "未登录" }, 401);
      const sql = neon(env.DATABASE_URL);

      try {
        // 列表
        if (url.pathname === "/api/contacts" && request.method === "GET") {
          const rows = await sql`
            SELECT id, wxid, wechat_id, remark, nickname, phone, country, province, city,
                   prefix, signature, description, avatar_url, tags, notes, starred,
                   added_at, updated_at
            FROM contacts ORDER BY id`;
          return json({ contacts: rows });
        }

        // 新增
        if (url.pathname === "/api/contacts" && request.method === "POST") {
          const b = await request.json();
          const wxid = (b.wxid || "").trim() || "local_" + Date.now().toString(36);
          const r = await sql`
            INSERT INTO contacts (wxid, wechat_id, remark, nickname, phone, description)
            VALUES (${wxid}, ${b.wechat_id || ""}, ${b.remark || ""}, ${b.nickname || ""},
                    ${b.phone || ""}, ${b.description || ""})
            ON CONFLICT (wxid) DO UPDATE SET remark = EXCLUDED.remark, updated_at = now()
            RETURNING id`;
          return json({ ok: true, id: r[0]?.id });
        }

        // 详情
        const idMatch = url.pathname.match(/^\/api\/contacts\/(\d+)$/);
        if (idMatch && request.method === "GET") {
          const rows = await sql`SELECT * FROM contacts WHERE id = ${Number(idMatch[1])}`;
          if (!rows.length) return json({ error: "不存在" }, 404);
          return json({ contact: rows[0] });
        }

        // 更新（白名单字段，参数化查询）
        if (idMatch && request.method === "PATCH") {
          const b = await request.json();
          const id = Number(idMatch[1]);
          const params = [];
          const sets = [];
          const push = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
          if (typeof b.remark === "string") push("remark", b.remark);
          if (typeof b.prefix === "string") push("prefix", b.prefix);
          if (typeof b.notes === "string") push("notes", b.notes);
          if (typeof b.starred === "boolean") push("starred", b.starred);
          if (typeof b.phone === "string") push("phone", b.phone);
          if (Array.isArray(b.tags)) push("tags", JSON.stringify(b.tags));
          if (!sets.length) return json({ error: "无可更新字段" }, 400);
          sets.push("updated_at = now()");
          params.push(id);
          const rows = await sql.query(
            `UPDATE contacts SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`, params);
          if (!rows.length) return json({ error: "不存在" }, 404);
          return json({ ok: true, contact: rows[0] });
        }

        // 删除（仅删除本应用记录，不影响微信）
        if (idMatch && request.method === "DELETE") {
          const id = Number(idMatch[1]);
          const rows = await sql`DELETE FROM contacts WHERE id = ${id} RETURNING id`;
          if (!rows.length) return json({ error: "不存在" }, 404);
          return json({ ok: true });
        }

        return json({ error: "not found" }, 404);
      } catch (e) {
        return json({ error: String(e.message || e) }, 500);
      }
    }

    // ---------- 占位（网页版已移除） ----------
    if (url.pathname === "/" || url.pathname === "/index.html") return text("contacts-app API");
    return new Response("Not found", { status: 404 });
  },
};
