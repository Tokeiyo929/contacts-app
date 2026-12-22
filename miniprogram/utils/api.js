const BASE = "https://contacts.tuqingyu.xyz";
const PIN_KEY = "contacts_pin";
let session = 0;

function getPin() {
  return wx.getStorageSync(PIN_KEY) || "";
}

function lock(expired = false) {
  session++;
  wx.removeStorageSync(PIN_KEY);
  wx.reLaunch({ url: "/pages/index/index" + (expired ? "?expired=1" : "") });
}

function request(path, body) {
  const login = path === "/api/login";
  const pin = login ? "" : getPin();
  const current = session;
  return new Promise((resolve, reject) => {
    wx.request({
      url: BASE + path,
      method: login ? "POST" : "GET",
      data: body,
      timeout: 20000,
      header: login ? { "Content-Type": "application/json" } : { "X-Pin": pin },
      success({ statusCode, data }) {
        if (current !== session || (!login && pin !== getPin())) {
          reject(new Error("登录已变更"));
        } else if (statusCode === 401 && !login) {
          lock(true);
          reject(new Error("登录已失效，请重新登录"));
        } else if (statusCode >= 200 && statusCode < 300 && data && typeof data === "object") {
          resolve(data);
        } else {
          reject(new Error((data && data.error) || "请求失败，请稍后重试"));
        }
      },
      fail() {
        reject(new Error("网络异常，请检查网络后重试"));
      },
    });
  });
}

async function login(pin) {
  const result = await request("/api/login", { pin });
  if (!result.ok) throw new Error("登录失败，请重试");
  wx.setStorageSync(PIN_KEY, pin);
  session++;
}

module.exports = { getPin, login, lock, request };
