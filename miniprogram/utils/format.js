// 列表/详情共用的显示逻辑
const COLORS = ["#5aac44", "#f5a623", "#4a90d9", "#e5437a", "#9b59b6", "#00b8a9", "#f0662d", "#5c7cfa"];

function displayName(c) {
  return String(c.name || "").trim() || "(未命名)";
}

function colorFor(key) {
  let h = 0;
  const s = String(key);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length];
}

function initialOf(c) {
  const s = displayName(c).replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, "");
  return s.charAt(0).toUpperCase() || "#";
}

function dateText(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

// 微信地区字段是英文，详情页转成中文（province/city 保留，country 已删）
const PROVINCE_ZH = {
  Fujian: "福建", Guangdong: "广东", Jiangxi: "江西", Shandong: "山东", Shanghai: "上海",
  Zhejiang: "浙江", Jiangsu: "江苏", Beijing: "北京", Tianjin: "天津", Chongqing: "重庆",
  Sichuan: "四川", Hunan: "湖南", Hubei: "湖北", Henan: "河南", Anhui: "安徽", Hebei: "河北",
  Shanxi: "山西", Liaoning: "辽宁", Jilin: "吉林", Heilongjiang: "黑龙江", Shaanxi: "陕西",
  Gansu: "甘肃", Qinghai: "青海", Yunnan: "云南", Guizhou: "贵州", Guangxi: "广西",
  Hainan: "海南", Ningxia: "宁夏", Xinjiang: "新疆", Xizang: "西藏", Tibet: "西藏",
  "Inner Mongolia": "内蒙古", "Hong Kong": "香港", Macau: "澳门", Taiwan: "台湾",
  Victoria: "维多利亚", Dubai: "迪拜",
};
const CITY_ZH = {
  Fuzhou: "福州", Huizhou: "惠州", Shenzhen: "深圳", Nanchang: "南昌", Yichun: "宜春",
  Heze: "菏泽", Huangpu: "黄浦", Melbourne: "墨尔本", Xiamen: "厦门", Quanzhou: "泉州",
  Beijing: "北京", Shanghai: "上海", Guangzhou: "广州", Hangzhou: "杭州", Nanjing: "南京",
  Wuhan: "武汉", Chengdu: "成都", Chongqing: "重庆", Tianjin: "天津", Suzhou: "苏州",
  Ningbo: "宁波", Qingdao: "青岛", Jinan: "济南", Zhengzhou: "郑州", Changsha: "长沙",
  Hefei: "合肥", "Xi'an": "西安", Shenyang: "沈阳", Dalian: "大连", Harbin: "哈尔滨",
  Kunming: "昆明", Guiyang: "贵阳", Nanning: "南宁", Haikou: "海口",
};

function zh(value, map) {
  const s = String(value || "").trim();
  return Object.prototype.hasOwnProperty.call(map, s) ? map[s] : s;
}

function regionText(c) {
  if (!c) return "";
  const parts = [zh(c.province, PROVINCE_ZH), zh(c.city, CITY_ZH)].filter(Boolean);
  // 省和市同名时只显示一次（如 上海 / 上海）
  return parts.filter((v, i) => parts.indexOf(v) === i).join(" · ");
}

module.exports = { displayName, colorFor, initialOf, dateText, regionText };
