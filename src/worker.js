import { neon } from "@neondatabase/serverless";
import { contacts } from "./contacts.js";

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (message, status) => json({ error: message }, status);

async function readObject(request) {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

function validFields(body, keys) {
  if (!body || !keys.some((key) => key in body)) return false;
  for (const key of keys) {
    if (!(key in body)) continue;
    if (key === "tags") {
      if (body.tags === null || typeof body.tags !== "object") return false;
    } else if (typeof body[key] !== "string") return false;
  }
  return true;
}

export function createWorker(connect = neon) {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      const { method } = request;
      if (pathname === "/" || pathname === "/index.html") return new Response("contacts-app API");
      if (!pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
      if (!env.DATABASE_URL || !env.CONTACTS_PIN) return error("服务未配置", 500);

      if (pathname === "/api/login" && method === "POST") {
        const body = await readObject(request);
        if (!body || typeof body.pin !== "string") return error("请输入访问密码", 400);
        return body.pin === env.CONTACTS_PIN ? json({ ok: true }) : error("密码错误", 401);
      }
      if (request.headers.get("X-Pin") !== env.CONTACTS_PIN) return error("未登录", 401);

      const route = pathname.match(/^\/api\/contacts(?:\/(\d+))?$/);
      if (!route) return error("接口不存在", 404);
      const collection = route[1] === undefined;
      const id = Number(route[1]);
      if (!collection && !Number.isSafeInteger(id)) return error("联系人编号无效", 400);
      try {
        const store = contacts(connect(env.DATABASE_URL));
        if (method === "GET") {
          if (collection) return json({ contacts: await store.list() });
          const contact = await store.get(id);
          return contact ? json({ contact }) : error("联系人不存在", 404);
        }
        if (collection && method === "POST") {
          const body = await readObject(request);
          if (!validFields(body, ["name", "phone", "description", "tags"])) return error("联系人资料无效", 400);
          return json({ ok: true, id: await store.create(body) });
        }
        if (!collection && method === "PATCH") {
          const body = await readObject(request);
          if (!validFields(body, ["name", "phone", "notes", "tags"])) return error("更新字段无效", 400);
          return await store.update(id, body) ? json({ ok: true }) : error("联系人不存在", 404);
        }
        if (!collection && method === "DELETE") {
          return await store.remove(id) ? json({ ok: true }) : error("联系人不存在", 404);
        }
        return error("不支持此操作", 405);
      } catch (e) {
        if (e.code === "22003" && !collection) return error("联系人编号无效", 400);
        console.error("Contacts query failed", e.code || e.name);
        return error("服务暂时不可用，请稍后重试", 500);
      }
    },
  };
}

export default createWorker();
