const contacts = require("../../utils/contacts");
const { displayName, colorFor, initialOf, dateText, regionText } = require("../../utils/format");

Page({
  data: { profile: null, loading: true, error: "", invalid: false },

  onLoad({ id }) {
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id))) {
      this.setData({ loading: false, invalid: true, error: "联系人编号无效" });
      return;
    }
    this.id = Number(id);
    return this.load();
  },

  onUnload() {
    this.disposed = true;
  },

  async load() {
    if (this.pending || this.data.invalid) return;
    this.pending = true;
    this.setData({ loading: true, error: "" });
    try {
      const contact = await contacts.get(this.id);
      if (this.disposed) return;
      this.setData({
        profile: {
          name: displayName(contact),
          initial: initialOf(contact),
          color: colorFor(contact.id),
          avatar: contact.avatar_url || "",
          phone: String(contact.phone || "").trim(),
          region: regionText(contact),
          added: dateText(contact.added_at),
          description: contact.description || "",
        },
        loading: false,
      });
    } catch (e) {
      if (!this.disposed) this.setData({ loading: false, error: e.message });
    } finally {
      this.pending = false;
    }
  },

  onAvatarError() {
    this.setData({ "profile.avatar": "" });
  },

  copyPhone() {
    const phone = this.data.profile && this.data.profile.phone;
    if (!phone) return;
    wx.setClipboardData({
      data: phone,
      fail: () => wx.showToast({ title: "复制失败，请重试", icon: "none" }),
    });
  },

  callPhone() {
    const phone = this.data.profile && this.data.profile.phone;
    if (!phone) return;
    wx.makePhoneCall({
      phoneNumber: phone.replace(/[\s()（）-]/g, ""),
      fail({ errMsg }) {
        if (!/cancel/i.test(errMsg)) wx.showToast({ title: "拨打失败，请检查号码", icon: "none" });
      },
    });
  },
});
