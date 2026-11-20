// 家谱图页：canvas 2d 绘制族记家族树（拖动/缩放/点按）
// 性能优化（参考 AntV F6/G6 移动端做法）：
//   1) 节点卡片离屏精灵缓存，每帧只 drawImage（避免逐字 fillText）
//   2) 视口裁剪，只绘制可见节点与边
//   3) 触摸事件只更新视图状态，重绘经 requestAnimationFrame 合帧
//   4) dpr 封顶 2
const api = require("../../utils/api");
const { buildLayout } = require("./layout");

const C = {
  male: "#4a90d9",
  female: "#e5437a",
  edge: "#e05a5a",
  ink: "#1a1a1a",
  sub: "#8a8f99",
  bg: "#f2f3f5",
};
const SPRITE_SCALE = 2; // 精灵位图固定 2 倍采样

Page({
  data: {
    ready: false,
    loadErr: "",
    total: 0,
    maxGen: 0,
    showTip: true,
  },

  onLoad() {
    this.scene = null;      // 布局结果
    this.rowIdByZuji = {};  // 族记id -> contacts.id
    this.sprites = {};      // 节点id -> 离屏canvas
    this.view = { scale: 1, tx: 0, ty: 0, selected: "" };
    this.touch = { mode: "", x0: 0, y0: 0, t0: 0, moved: 0, d0: 0, s0: 1 };
    this.rafId = 0;
    this.reload();
  },

  reload() {
    this.setData({ loadErr: "" });
    api.listContacts()
      .then((res) => this.build(res.contacts || []))
      .catch((e) => this.setData({ loadErr: e.unauthorized ? "请先在首页登录" : e.message || "加载失败" }));
  },

  build(rows) {
    const people = [];
    for (const r of rows) {
      const wxid = String(r.wxid || "");
      let tags = null;
      try {
        if (r.tags) tags = typeof r.tags === "string" ? JSON.parse(r.tags) : r.tags;
      } catch (e) { /* 无 tags */ }
      // 节点来源：zuji_ 行，或合并后带 tags.zid 的微信行（同名同一人）
      let zujiId = "";
      if (wxid.indexOf("zuji_") === 0) zujiId = wxid.slice(5);
      else if (tags && tags.zid) zujiId = String(tags.zid);
      else continue;
      if (this.rowIdByZuji[zujiId]) continue; // 同一节点只取一行
      this.rowIdByZuji[zujiId] = r.id;
      const desc = r.description || "";
      const bm = desc.match(/生于(\d{4})/);
      people.push({
        id: zujiId,
        name: r.remark || "",
        gender: /·女/.test(desc) ? "F" : "M",
        birth: bm ? bm[1] : "",
        gen: tags ? tags.gen : null,
        pa: (tags && tags.pa) || [],
        sp: (tags && tags.sp) || [],
      });
    }
    if (!people.length) {
      this.setData({ loadErr: "暂无族记家谱数据" });
      return;
    }
    const scene = buildLayout(people);
    scene.nodeById = {};
    scene.nodes.forEach((n) => { scene.nodeById[n.id] = n; });
    // 预计算每条边的包围盒，供视口裁剪
    for (const e of scene.pcEdges) {
      const p = scene.nodeById[e.p];
      const c = scene.nodeById[e.c];
      e.bbox = p && c ? this.edgeBbox(p, c, scene) : null;
    }
    for (const e of scene.spEdges) {
      const a = scene.nodeById[e.a];
      const b = scene.nodeById[e.b];
      e.bbox = a && b ? this.spouseBbox(a, b, scene) : null;
    }
    this.scene = scene;
    this.setData({
      ready: true,
      total: scene.nodes.length,
      maxGen: Math.max(...scene.nodes.map((n) => n.gen)),
    });
    setTimeout(() => this.initCanvas(), 50);
  },

  edgeBbox(p, c, L) {
    const x1 = p.x + L.NODE_W / 2, y1 = p.y + L.NODE_H;
    const x2 = c.x + L.NODE_W / 2, y2 = c.y;
    const midY = y1 + L.ROW / 2;
    return {
      l: Math.min(x1, x2), r: Math.max(x1, x2),
      t: Math.min(y1, y2), b: Math.max(y1, midY, y2),
    };
  },

  spouseBbox(a, b, L) {
    const left = a.x < b.x ? a : b;
    const right = left === a ? b : a;
    return { l: left.x + L.NODE_W, r: right.x, t: left.y, b: left.y + L.NODE_H };
  },

  initCanvas() {
    const q = wx.createSelectorQuery().in(this);
    q.select("#treeCanvas").fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return;
      const { node, width, height } = res[0];
      let dpr = 2;
      if (wx.getWindowInfo) dpr = wx.getWindowInfo().pixelRatio;
      else if (wx.getSystemInfoSync) dpr = wx.getSystemInfoSync().pixelRatio || 2;
      dpr = Math.min(dpr, 2);
      node.width = width * dpr;
      node.height = height * dpr;
      const ctx = node.getContext("2d");
      this.canvas = node;
      this.ctx = ctx;
      this.cw = width;
      this.ch = height;
      this.dpr = dpr;
      this.buildSprites();
      this.fitView();
      this.scheduleDraw();
      setTimeout(() => this.setData({ showTip: false }), 4000);
    });
  },

  // 每个节点卡片渲染一次成离屏位图
  buildSprites() {
    if (!wx.createOffscreenCanvas) return; // 旧基础库：走矢量直绘兜底
    try {
      for (const n of this.scene.nodes) {
        const w = Math.ceil(this.scene.NODE_W * SPRITE_SCALE);
        const h = Math.ceil(this.scene.NODE_H * SPRITE_SCALE);
        const off = wx.createOffscreenCanvas({ type: "2d", width: w, height: h });
        const c = off.getContext("2d");
        c.scale(SPRITE_SCALE, SPRITE_SCALE);
        this.drawCard(c, n, 1.5);
        this.sprites[n.id] = off;
      }
    } catch (e) {
      this.sprites = {}; // 创建失败则整批放弃精灵缓存
    }
  },

  drawCard(ctx, n, borderWidth) {
    const L = this.scene;
    const color = n.gender === "F" ? C.female : C.male;
    ctx.beginPath();
    this.roundRectPath(ctx, 0, 0, L.NODE_W, L.NODE_H, 8);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.lineWidth = borderWidth;
    ctx.strokeStyle = color;
    ctx.stroke();
    // 顶部色条
    ctx.beginPath();
    this.roundRectPath(ctx, 4, 4, L.NODE_W - 8, 3, 1.5);
    ctx.fillStyle = color;
    ctx.fill();
    // 竖排名字
    ctx.fillStyle = C.ink;
    ctx.font = "13px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const chars = n.name.slice(0, 4).split("");
    let ty = 12;
    for (const ch of chars) {
      ctx.fillText(ch, L.NODE_W / 2, ty);
      ty += 15;
    }
    if (n.name.length > 4) ctx.fillText("…", L.NODE_W / 2, ty);
    // 生年
    if (n.birth) {
      ctx.fillStyle = C.sub;
      ctx.font = "10px sans-serif";
      ctx.fillText(n.birth, L.NODE_W / 2, L.NODE_H - 14);
    }
  },

  fitView() {
    const L = this.scene;
    const s = Math.min(1, (this.cw - 30) / L.width);
    this.view.scale = s;
    this.view.tx = (this.cw - L.width * s) / 2;
    this.view.ty = 16;
  },

  resetView() {
    this.fitView();
    this.scheduleDraw();
  },

  scheduleDraw() {
    if (this.rafId) return;
    this.rafId = this.canvas.requestAnimationFrame(() => {
      this.rafId = 0;
      this.draw();
    });
  },

  draw() {
    const ctx = this.ctx;
    const L = this.scene;
    if (!ctx || !L) return;
    const v = this.view;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.cw, this.ch);

    // 可视世界范围（含 60px 余量）
    const vl = -v.tx / v.scale - 60;
    const vr = (this.cw - v.tx) / v.scale + 60;
    const vt = -v.ty / v.scale - 60;
    const vb = (this.ch - v.ty) / v.scale + 60;

    ctx.save();
    ctx.translate(v.tx, v.ty);
    ctx.scale(v.scale, v.scale);

    // 父子连线（红色直角线，族记同款）——裁剪后合批
    ctx.strokeStyle = C.edge;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const e of L.pcEdges) {
      const bb = e.bbox;
      if (!bb || bb.r < vl || bb.l > vr || bb.b < vt || bb.t > vb) continue;
      const p = L.nodeById[e.p];
      const c = L.nodeById[e.c];
      const x1 = p.x + L.NODE_W / 2;
      const y1 = p.y + L.NODE_H;
      const x2 = c.x + L.NODE_W / 2;
      const y2 = c.y;
      const midY = y1 + L.ROW / 2;
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1, midY);
      ctx.lineTo(x2, midY);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();

    // 夫妻短线
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (const e of L.spEdges) {
      const bb = e.bbox;
      if (!bb || bb.r < vl || bb.l > vr || bb.b < vt || bb.t > vb) continue;
      const y = (bb.t + bb.b) / 2;
      ctx.moveTo(bb.l, y);
      ctx.lineTo(bb.r, y);
    }
    ctx.stroke();

    // 节点：精灵位图 blit（无精灵缓存则矢量直绘，同样裁剪）
    for (const n of L.nodes) {
      if (n.x + L.NODE_W < vl || n.x > vr || n.y + L.NODE_H < vt || n.y > vb) continue;
      const sp = this.sprites[n.id];
      if (sp) {
        ctx.drawImage(sp, n.x, n.y, L.NODE_W, L.NODE_H);
      } else {
        ctx.save();
        ctx.translate(n.x, n.y);
        this.drawCard(ctx, n, this.view.selected === n.id ? 3 : 1.5);
        ctx.restore();
      }
    }
    // 选中描边（精灵上再套一个框）
    const sel = this.view.selected && L.nodeById[this.view.selected];
    if (sel && sel.x + L.NODE_W >= vl && sel.x <= vr && sel.y + L.NODE_H >= vt && sel.y <= vb) {
      ctx.beginPath();
      this.roundRectPath(ctx, sel.x - 1.5, sel.y - 1.5, L.NODE_W + 3, L.NODE_H + 3, 9);
      ctx.lineWidth = 2;
      ctx.strokeStyle = sel.gender === "F" ? C.female : C.male;
      ctx.stroke();
    }
    ctx.restore();
  },

  roundRectPath(ctx, x, y, w, h, r) {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  },

  // ---- 手势：单指平移 / 双指缩放 / 点按进详情 ----
  onTouchStart(e) {
    const t = e.touches;
    if (t.length === 1) {
      this.touch.mode = "pan";
      this.touch.x0 = t[0].x;
      this.touch.y0 = t[0].y;
      this.touch.t0 = Date.now();
      this.touch.moved = 0;
    } else if (t.length >= 2) {
      this.touch.mode = "pinch";
      const dx = t[0].x - t[1].x;
      const dy = t[0].y - t[1].y;
      this.touch.d0 = Math.hypot(dx, dy) || 1;
      this.touch.s0 = this.view.scale;
    }
  },

  onTouchMove(e) {
    const t = e.touches;
    if (this.touch.mode === "pan" && t.length === 1) {
      const dx = t[0].x - this.touch.x0;
      const dy = t[0].y - this.touch.y0;
      this.touch.moved += Math.abs(dx) + Math.abs(dy);
      this.view.tx += dx;
      this.view.ty += dy;
      this.touch.x0 = t[0].x;
      this.touch.y0 = t[0].y;
      this.scheduleDraw();
    } else if (this.touch.mode === "pinch" && t.length >= 2) {
      const dx = t[0].x - t[1].x;
      const dy = t[0].y - t[1].y;
      const d = Math.hypot(dx, dy) || 1;
      const ns = Math.max(0.15, Math.min(2.5, this.touch.s0 * (d / this.touch.d0)));
      const cx = (t[0].x + t[1].x) / 2;
      const cy = (t[0].y + t[1].y) / 2;
      const k = ns / this.view.scale;
      this.view.tx = cx - (cx - this.view.tx) * k;
      this.view.ty = cy - (cy - this.view.ty) * k;
      this.view.scale = ns;
      this.scheduleDraw();
    }
  },

  onTouchEnd(e) {
    if (this.touch.mode === "pan" && this.touch.moved < 10 && Date.now() - this.touch.t0 < 350) {
      this.tapNode(e.changedTouches[0].x, e.changedTouches[0].y);
    }
    this.touch.mode = "";
  },

  tapNode(sx, sy) {
    const L = this.scene;
    if (!L) return;
    const wxp = (sx - this.view.tx) / this.view.scale;
    const wyp = (sy - this.view.ty) / this.view.scale;
    let hit = "";
    for (const n of L.nodes) {
      if (wxp >= n.x && wxp <= n.x + L.NODE_W && wyp >= n.y && wyp <= n.y + L.NODE_H) {
        hit = n.id;
        break;
      }
    }
    if (!hit) return;
    this.view.selected = hit;
    this.scheduleDraw();
    const rowId = this.rowIdByZuji[hit];
    if (rowId) {
      wx.navigateTo({ url: "/pages/detail/detail?id=" + rowId });
    }
  },
});
