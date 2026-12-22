// 跳转成功后由来源页 onShow 解锁，防止连续点按把同一页压入栈多次。
function navigate(page, url) {
  if (page.navigating) return;
  page.navigating = true;
  wx.navigateTo({
    url,
    fail() {
      page.navigating = false;
      wx.showToast({ title: "无法打开页面，请重试", icon: "none" });
    },
  });
}

function openDetail(page, id) {
  navigate(page, "/pages/detail/detail?id=" + encodeURIComponent(id));
}

module.exports = { navigate, openDetail };
