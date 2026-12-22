const navigation = require("../../utils/navigation");
const contacts = require("../../utils/contacts");
const { buildDirectory, filterDirectory } = require("../../utils/directory");

Page({
  data: {
    loggedIn: false, pinInput: "", loginErr: "", loggingIn: false,
    items: [], total: 0, keyword: "", loading: false, loadErr: "",
  },

  onLoad(query = {}) {
    this.entries = [];
    this.setData({
      loggedIn: !!contacts.getPin(),
      loginErr: query.expired ? "登录已失效，请重新登录" : "",
    });
  },

  onShow() {
    this.navigating = false;
    if (this.data.loggedIn) return this.refresh();
  },

  onUnload() {
    this.disposed = true;
  },

  lock() {
    this.rows = null;
    this.entries = [];
    this.setData({ loggedIn: false, keyword: "", items: [], total: 0, loading: false, loadErr: "" });
    contacts.lock();
  },

  async onPullDownRefresh() {
    try {
      if (this.data.loggedIn) await this.refresh(true);
    } finally {
      wx.stopPullDownRefresh();
    }
  },

  onPinInput(e) {
    this.setData({ pinInput: e.detail.value, loginErr: "" });
  },

  async doLogin() {
    if (this.data.loggingIn || this.data.loggedIn) return;
    const pin = this.data.pinInput.trim();
    if (!pin) return this.setData({ loginErr: "请输入访问密码" });
    this.setData({ loggingIn: true, loginErr: "" });
    try {
      await contacts.login(pin);
      if (this.disposed) return;
      this.setData({ loggedIn: true, loggingIn: false, pinInput: "" });
      await this.refresh();
    } catch (e) {
      if (!this.disposed) this.setData({ loggingIn: false, loginErr: e.message });
    }
  },

  async refresh(force = false) {
    if (!this.rows || force) this.setData({ loading: true, loadErr: "" });
    try {
      const rows = await contacts.list(force);
      if (this.disposed || !this.data.loggedIn) return;
      if (rows === this.rows) {
        if (this.data.loading) this.setData({ loading: false });
        return;
      }
      this.entries = buildDirectory(rows);
      this.rows = rows;
      this.setData({
        total: rows.length, items: filterDirectory(this.entries, this.data.keyword),
        loading: false, loadErr: "",
      });
    } catch (e) {
      if (!this.disposed && this.data.loggedIn) this.setData({ loading: false, loadErr: e.message });
    }
  },

  onSearch(e) {
    this.applyFilter(e.detail.value);
  },

  clearSearch() {
    this.applyFilter("");
  },

  applyFilter(keyword) {
    this.setData({ keyword, items: filterDirectory(this.entries, keyword) });
  },

  retry() {
    return this.refresh(true);
  },

  openTree() {
    navigation.navigate(this, "/pages/tree/tree");
  },

  openDetail(e) {
    navigation.openDetail(this, e.currentTarget.dataset.id);
  },

  onAvatarError(e) {
    const { id, src } = e.currentTarget.dataset;
    const entry = this.entries.find(({ row }) => row.id === id);
    if (!entry || entry.row.avatar !== src) return;
    entry.row.avatar = "";
    const index = this.data.items.findIndex((item) => item.id === id);
    if (index >= 0) this.setData({ ["items[" + index + "].avatar"]: "" });
  },
});
