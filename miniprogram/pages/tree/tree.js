const navigation = require("../../utils/navigation");
const contacts = require("../../utils/contacts");
const { readPeople, buildLayout } = require("./layout");
const viewport = require("./viewport");
const { createRenderer } = require("./render");

Page({
  data: { ready: false, loadErr: "", total: 0, generations: 0, showTip: true },

  onLoad() {
    return this.reload();
  },

  onShow() {
    this.navigating = false;
  },

  onResize() {
    if (this.data.ready) this.initCanvas();
  },

  onUnload() {
    this.disposed = true;
    this.releaseCanvas();
  },

  releaseCanvas() {
    this.canvasVersion = (this.canvasVersion || 0) + 1;
    clearTimeout(this.tipTimer);
    if (this.frame != null) this.canvas.cancelAnimationFrame(this.frame);
    this.frame = this.draw = this.canvas = this.gesture = null;
  },

  async reload() {
    if (this.loading) return;
    this.loading = true;
    this.setData({ loadErr: "", ready: false });
    try {
      const rows = await contacts.list(!!this.attempted);
      if (this.disposed) return;
      const people = readPeople(rows);
      if (!people.length) throw new Error("暂无家谱数据");
      this.scene = buildLayout(people);
      this.setData({
        ready: true, total: this.scene.nodes.length, generations: this.scene.generations,
      }, () => this.initCanvas());
    } catch (e) {
      if (!this.disposed) this.setData({ loadErr: e.message || "家谱加载失败" });
    } finally {
      this.loading = false;
      this.attempted = true;
    }
  },

  initCanvas() {
    if (this.disposed) return;
    this.releaseCanvas();
    const version = this.canvasVersion;
    wx.createSelectorQuery().in(this).select("#treeCanvas")
      .fields({ node: true, size: true }).exec((res) => {
        if (version !== this.canvasVersion) return;
        const { node, width, height } = (res && res[0]) || {};
        if (!node || !width || !height || !node.getContext("2d")) {
          this.setData({ ready: false, loadErr: "画布初始化失败，请重试" });
          return;
        }
        const dpr = Math.min(wx.getWindowInfo ? wx.getWindowInfo().pixelRatio || 1 : 2, 2);
        node.width = width * dpr;
        node.height = height * dpr;
        this.canvas = node;
        this.width = width;
        this.height = height;
        this.draw = createRenderer(this.scene, node.getContext("2d"), width, height, dpr);
        this.view = viewport.fit(this.scene, width, height);
        if (this.view.scale < 0.8) {
          const root = this.scene.nodes.find((n) => n.y === 0);
          this.focus(root, 20);
        }
        this.scheduleDraw();
        this.tipTimer = setTimeout(() => this.setData({ showTip: false }), 4500);
      });
  },

  focus(node, top) {
    this.view.scale = 1;
    this.view.tx = this.width / 2 - node.x - this.scene.NODE_W / 2;
    this.view.ty = top - node.y;
  },

  resetView() {
    if (!this.canvas) return;
    this.view = viewport.fit(this.scene, this.width, this.height);
    this.scheduleDraw();
  },

  adjustZoom(e) {
    if (!this.canvas) return;
    const center = { x: this.width / 2, y: this.height / 2 };
    viewport.zoom(this.view, Number(e.currentTarget.dataset.factor), center);
    this.scheduleDraw();
  },

  scheduleDraw() {
    viewport.constrain(this.view, this.scene, this.width, this.height);
    if (this.frame != null) return;
    this.frame = this.canvas.requestAnimationFrame(() => {
      this.frame = null;
      if (this.draw) this.draw(this.view, this.selected);
    });
  },

  onTouchStart(e) {
    if (this.canvas) this.gesture = viewport.start(e.touches);
  },

  onTouchMove(e) {
    if (!this.gesture) return;
    this.gesture = viewport.move(this.view, this.gesture, e.touches);
    this.scheduleDraw();
  },

  onTouchCancel() {
    this.gesture = null;
  },

  onTouchEnd(e) {
    if (!this.gesture) return;
    const previous = this.gesture;
    this.gesture = viewport.start(e.touches, false);
    const point = e.changedTouches[0];
    if (this.gesture || !viewport.isTap(previous, point) || this.navigating) return;
    const node = viewport.hitTest(this.scene, this.view, point);
    if (!node) return;
    this.selected = node.id;
    if (this.view.scale < 0.6) {
      this.focus(node, (this.height - this.scene.NODE_H) / 2);
      this.scheduleDraw();
      return;
    }
    this.scheduleDraw();
    navigation.openDetail(this, node.rowId);
  },
});
