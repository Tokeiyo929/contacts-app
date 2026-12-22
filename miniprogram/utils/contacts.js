const api = require("./api");

const TTL = 60000;
let cache;
let pending;

function fresh(pin) {
  return pin && cache && cache.pin === pin && Date.now() < cache.expires;
}

function lock() {
  cache = pending = null;
  api.lock();
}

async function login(pin) {
  await api.login(pin);
  cache = pending = null;
}

// 列表已包含完整资料。只在当前会话的内存中复用，合并并发请求。
function list(force = false) {
  const pin = api.getPin();
  if (pending && pending.pin === pin) return pending.promise;
  if (!force && fresh(pin)) return Promise.resolve(cache.rows);
  const task = { pin };
  pending = task;
  task.promise = api.request("/api/contacts").then(({ contacts }) => {
    if (pending !== task || api.getPin() !== pin) throw new Error("登录已变更");
    if (!Array.isArray(contacts)) throw new Error("联系人数据异常");
    cache = { pin, rows: contacts, expires: Date.now() + TTL };
    return contacts;
  }).finally(() => {
    if (pending === task) pending = null;
    if (!api.getPin()) cache = null;
  });
  return task.promise;
}

async function get(id) {
  if (pending || fresh(api.getPin())) {
    const rows = await list();
    const row = rows.find((item) => String(item.id) === String(id));
    if (row) return row;
  }
  const { contact } = await api.request("/api/contacts/" + id);
  if (!contact) throw new Error("联系人不存在");
  return contact;
}

module.exports = { login, lock, list, get, getPin: api.getPin };
