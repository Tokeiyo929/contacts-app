import { neon } from "@neondatabase/serverless";
import { contacts } from "./contacts.js";
import { editRelationships } from "./relationships.js";

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (message, status) => json({ error: message }, status);

// 使用知序的机主短信配置，独立保存家庭联系人的验证码状态、限额和会话。
const loginInstance = "contacts-app:owner:v1";

async function authenticate(request, env, path) {
  const sms = path === "/auth/send" || path === "/auth/verify";
  const logout = path === "/auth/logout";
  const authorization = request.headers.get("Authorization");
  if (!sms && !/^Bearer [0-9a-f]{64}$/.test(authorization ?? "")) return error("未登录", 401);

  const unavailable = () => error("登录服务暂不可用，请稍后重试", 503);
  try {
    const owner = env.OWNER_LOGIN.get(env.OWNER_LOGIN.idFromName(loginInstance));
    if (sms) return await owner.fetch(request);

    // 校验会话时只转发令牌，联系人资料留在当前 Worker。
    const result = await owner.fetch(logout ? "https://owner/auth/logout" : "https://owner/session", {
      method: logout ? "POST" : "GET", headers: { Authorization: authorization },
    });
    if (result.status === 401) return error("登录已失效，请重新登录", 401);
    if (result.status !== 200 || (await result.json())?.ok !== true) return unavailable();
    return logout ? json({ ok: true }) : null;
  } catch {
    return unavailable();
  }
}

async function readObject(request) {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

const editable = ["name", "phone", "notes", "tags", "gender", "birth_year", "is_deceased", "courtesy_name"];

function validFields(body, keys) {
  if (!body || !keys.some((key) => key in body)) return false;
  for (const key of keys) {
    if (!(key in body)) continue;
    if (key === "gender") {
      if (![null, "男", "女"].includes(body[key])) return false;
    } else if (key === "birth_year") {
      const year = body[key];
      if (year !== null && (!Number.isInteger(year) || year < 1000 || year > new Date().getUTCFullYear())) return false;
    } else if (key === "is_deceased") {
      if (body[key] !== null && typeof body[key] !== "boolean") return false;
    } else if (key === "courtesy_name") {
      if (body[key] !== null && typeof body[key] !== "string") return false;
    } else if (key === "tags") {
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
      const route = pathname.match(/^\/api\/contacts(?:\/(\d+)(\/relationships)?)?$/);
      const auth = method === "POST" && ["/auth/send", "/auth/verify", "/auth/logout"].includes(pathname);
      if (!route && !auth) return error("接口不存在", 404);
      const response = await authenticate(request, env, pathname);
      if (response) return response;
      if (!env.DATABASE_URL) return error("服务未配置", 500);
      const collection = route[1] === undefined;
      const id = Number(route[1]);
      if (!collection && !Number.isSafeInteger(id)) return error("联系人编号无效", 400);
      try {
        const store = contacts(connect(env.DATABASE_URL));
        if (route[2]) {
          if (method !== "PUT") return error("不支持此操作", 405);
          const result = await editRelationships(store, id, await readObject(request));
          return result.error ? error(result.error, result.status) : json(result);
        }
        if (method === "GET") {
          if (collection) return json({ contacts: await store.list() });
          const contact = await store.get(id);
          return contact ? json({ contact }) : error("联系人不存在", 404);
        }
        if (collection && method === "POST") {
          const body = await readObject(request);
          if (!validFields(body, [...editable, "description"])) return error("联系人资料无效", 400);
          return json({ ok: true, id: await store.create(body) });
        }
        if (!collection && method === "PATCH") {
          const body = await readObject(request);
          if (!validFields(body, editable)) return error("更新字段无效", 400);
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
