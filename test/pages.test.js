import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
let requests, paths, pin, stopped;
const rows = [
  { id: 1, name: null, avatar_url: "one", added_at: "invalid" },
  { id: 0, name: "Alice", phone: "123-456", added_at: "2020-05-01", tags: { zid: 0 }, avatar_url: "zero" },
  { id: 2, name: "李明", phone: "789", added_at: "2019-05-01" },
];

beforeEach(() => {
  delete require.cache[require.resolve("../miniprogram/utils/contacts.js")];
  requests = [];
  paths = [];
  pin = "test";
  stopped = 0;
  globalThis.wx = {
    getStorageSync: () => pin,
    setStorageSync: (_, value) => { pin = value; },
    removeStorageSync: () => { pin = ""; },
    request: (params) => requests.push(params),
    reLaunch: ({ url }) => paths.push(url),
    navigateTo: ({ url }) => paths.push(url),
    stopPullDownRefresh: () => stopped++,
  };
});

function page(name) {
  const path = require.resolve("../miniprogram/pages/" + name + "/" + name + ".js");
  delete require.cache[path];
  let instance;
  globalThis.Page = (spec) => { instance = spec; };
  require(path);
  instance.setData = function (values, callback) {
    for (const [key, value] of Object.entries(values)) {
      const fields = key.replace(/\[(\d+)\]/g, ".$1").split(".");
      const last = fields.pop();
      const parent = fields.reduce((obj, field) => obj[field], this.data);
      parent[last] = structuredClone(value);
    }
    if (callback) callback();
  };
  return instance;
}

function respond(data = { contacts: rows }, statusCode = 200) {
  requests.shift().success({ data, statusCode });
}
const event = (dataset) => ({ currentTarget: { dataset } });
const input = (value) => ({ detail: { value } });

test("模板的所有绑定事件都有对应的页面方法", () => {
  for (const name of ["index", "detail", "tree"]) {
    const instance = page(name);
    const wxml = readFileSync(new URL(`../miniprogram/pages/${name}/${name}.wxml`, import.meta.url), "utf8");
    for (const [, method] of wxml.matchAll(/(?:bind|catch)\w+="(\w+)"/g)) {
      assert.equal(typeof instance[method], "function", method);
    }
  }
});

test("登录防重入，输错后可重试，未登录下拉不请求", async () => {
  pin = "";
  const index = page("index");
  index.onLoad({});
  await index.onPullDownRefresh();
  assert.equal(stopped, 1);
  await index.doLogin();
  assert.equal(requests.length, 0);
  index.onPinInput(input("bad"));
  const attempt = index.doLogin();
  index.doLogin();
  assert.equal(requests.length, 1);
  respond({ error: "密码错误" }, 401);
  await attempt;
  assert.equal(index.data.loginErr, "密码错误");
  assert.equal(paths.length, 0);
  index.onPinInput(input("  good  "));
  const login = index.doLogin();
  respond({ ok: true });
  await new Promise(setImmediate);
  assert.equal(requests[0].header["X-Pin"], "good");
  respond();
  await login;
  assert.equal(index.data.pinInput, "");
  assert.equal(index.data.total, 3);
});

test("搜索、清空、迟到的头像错误与详情返回保持正确状态", async () => {
  const index = page("index");
  index.onLoad({});
  const load = index.onShow();
  respond();
  await load;
  assert.deepEqual(index.data.items.map((c) => c.name), ["李明", "Alice", "(未命名)"]);
  index.onSearch(input(" ALIce "));
  assert.equal(index.data.items.length, 1);
  assert.equal(index.data.items[0].id, 0);
  index.onAvatarError(event({ id: 1, src: "one" }));
  assert.equal(index.data.items[0].avatar, "zero");
  index.clearSearch();
  assert.equal(index.data.items[2].avatar, "");
  index.onSearch(input("123456"));
  assert.equal(index.data.items.length, 1);
  assert.ok(!("search" in index.data.items[0]));
  index.openDetail(event({ id: 0 }));
  index.openDetail(event({ id: 0 }));
  assert.deepEqual(paths, ["/pages/detail/detail?id=0"]);
  const detail = page("detail");
  await detail.onLoad({ id: "0" });
  assert.equal(detail.data.profile.name, "Alice");
  let dial, copy;
  wx.makePhoneCall = (o) => { dial = o.phoneNumber; };
  wx.setClipboardData = (o) => { copy = o.data; };
  detail.callPhone();
  detail.copyPhone();
  assert.equal(dial, "123456");
  assert.equal(copy, "123-456");
  await index.onShow();
  assert.equal(index.data.keyword, "123456");
  assert.equal(requests.length, 0);
});

test("合并在途请求，下拉结束时间正确，网络失败保留数据并能够重试", async () => {
  const index = page("index");
  index.onLoad({});
  const load = index.onShow();
  const refresh = index.onPullDownRefresh();
  assert.equal(requests.length, 1);
  assert.equal(stopped, 0);
  respond();
  await Promise.all([load, refresh]);
  assert.equal(stopped, 1);
  const failure = index.onPullDownRefresh();
  requests.shift().fail();
  await failure;
  assert.equal(stopped, 2);
  assert.match(index.data.loadErr, /网络/);
  assert.equal(index.data.items.length, 3);
  const retry = index.retry();
  respond({ contacts: [] });
  await retry;
  assert.equal(index.data.loadErr, "");
  assert.equal(index.data.total, 0);
});

test("失效凭证清空并返回登录页，旧请求不会清除新 PIN", async () => {
  const detail = page("detail");
  const stale = detail.onLoad({ id: "2" });
  pin = "new";
  respond({}, 401);
  await stale;
  assert.equal(pin, "new");
  assert.equal(paths.length, 0);
  const retry = detail.load();
  respond({}, 401);
  await retry;
  assert.equal(pin, "");
  assert.deepEqual(paths, ["/pages/index/index?expired=1"]);
});

test("无效详情编号不发请求，页面卸载后忽略响应", async () => {
  const invalid = page("detail");
  invalid.onLoad({ id: "" });
  assert.ok(invalid.data.invalid);
  assert.equal(requests.length, 0);
  const detail = page("detail");
  const load = detail.onLoad({ id: "0" });
  detail.onUnload();
  respond({ contact: rows[1] });
  await load;
  assert.equal(detail.data.profile, null);
});

test("锁定清除列表，进行中的刷新不能恢复页面或密码", async () => {
  const index = page("index");
  index.onLoad();
  const load = index.onShow();
  respond();
  await load;
  const refresh = index.onPullDownRefresh();
  index.lock();
  respond();
  await refresh;
  assert.equal(pin, "");
  assert.equal(index.data.loggedIn, false);
  assert.deepEqual(index.data.items, []);
  assert.deepEqual(paths, ["/pages/index/index"]);
});

test("一分钟内返回不请求，到期后重新请求并保留筛选条件", async (t) => {
  const date = t.mock.method(Date, "now", () => 0);
  const index = page("index");
  index.onLoad();
  const load = index.onShow();
  respond();
  await load;
  index.onSearch(input("alice"));
  date.mock.mockImplementation(() => 59999);
  await index.onShow();
  assert.equal(requests.length, 0);
  date.mock.mockImplementation(() => 60000);
  const update = index.onShow();
  assert.equal(requests.length, 1);
  respond({ contacts: [rows[0]] });
  await update;
  assert.equal(index.data.total, 1);
  assert.equal(index.data.items.length, 0);
  assert.equal(index.data.keyword, "alice");
});

test("家谱复用列表，取消不跳转，点编号 0 只打开一次，退出时取消帧", async () => {
  const index = page("index");
  index.onLoad({});
  const load = index.onShow();
  respond();
  await load;
  let cancelled;
  const node = {
    getContext: () => ({}),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: (id) => { cancelled = id; },
  };
  wx.createSelectorQuery = () => ({
    in() { return this; }, select() { return this; }, fields() { return this; },
    exec(callback) { callback([{ node, width: 320, height: 480 }]); },
  });
  const tree = page("tree");
  await tree.onLoad();
  try {
    assert.equal(tree.data.total, 1);
    assert.equal(requests.length, 0);
    const touches = [{ x: 160, y: 240 }];
    const end = { touches: [], changedTouches: touches };
    tree.onTouchStart({ touches });
    tree.onTouchCancel();
    tree.onTouchEnd(end);
    assert.equal(paths.length, 0);
    for (let i = 0; i < 2; i++) {
      tree.onTouchStart({ touches });
      tree.onTouchEnd(end);
    }
    assert.deepEqual(paths, ["/pages/detail/detail?id=0"]);
  } finally {
    tree.onUnload();
  }
  assert.equal(cancelled, 0);
});
