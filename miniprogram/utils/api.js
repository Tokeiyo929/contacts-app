// 接口封装 —— 与 Worker 端契约保持一致
// 后端绑自定义域：workers.dev 在国内被 DNS 污染，不能用
const BASE = "https://contacts.tuqingyu.xyz";
const PIN_KEY = "contacts_pin";

function getPin() {
  return wx.getStorageSync(PIN_KEY) || "";
}

function setPin(pin) {
  wx.setStorageSync(PIN_KEY, pin);
}

function clearPin() {
  wx.removeStorageSync(PIN_KEY);
}

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const header = { "X-Pin": getPin() };
    if (body) header["Content-Type"] = "application/json";
    wx.request({
      url: BASE + path,
      method,
      data: body,
      timeout: 20000,
      header,
      success(res) {
        if (res.statusCode === 401) {
          clearPin();
          const err = new Error("未登录");
          err.unauthorized = true;
          reject(err);
          return;
        }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
          return;
        }
        reject(new Error((res.data && res.data.error) || "请求失败：" + res.statusCode));
      },
      fail() {
        reject(new Error("网络异常，检查网络后重试"));
      },
    });
  });
}

function login(pin) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: BASE + "/api/login",
      method: "POST",
      data: { pin },
      timeout: 20000,
      header: { "Content-Type": "application/json" },
      success(res) {
        if (res.statusCode === 200 && res.data && res.data.ok) resolve(res.data);
        else reject(new Error((res.data && res.data.error) || "密码错误"));
      },
      fail() {
        reject(new Error("网络异常，检查网络后重试"));
      },
    });
  });
}

function listContacts() {
  return request("GET", "/api/contacts");
}

function getContact(id) {
  return request("GET", `/api/contacts/${id}`);
}

function updateContact(id, body) {
  return request("PATCH", `/api/contacts/${id}`, body);
}

function deleteContact(id) {
  return request("DELETE", `/api/contacts/${id}`);
}

module.exports = {
  getPin,
  setPin,
  clearPin,
  login,
  listContacts,
  getContact,
  updateContact,
  deleteContact,
};
