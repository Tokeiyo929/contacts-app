import test from "node:test";
import assert from "node:assert/strict";
import layout from "../miniprogram/pages/tree/layout.js";
import viewport from "../miniprogram/pages/tree/viewport.js";
import renderer from "../miniprogram/pages/tree/render.js";

const { buildLayout, readPeople } = layout;

test("清洗家谱数据时保留两个编号 0，兼容字符串、单向配偶和重复关系", () => {
  const people = readPeople([
    { id: 0, name: "A", tags: '{"zid":0,"gen":"2","pa":[2,2,0,44]}' },
    { id: 1, name: "B", tags: { zid: 1, sp: [0, 0], gen: 3 }, description: "·女 生于 1990" },
    { id: 2, name: "C", tags: { zid: 2, sp: "broken" } },
    { id: 3, tags: { zid: 0 } }, { id: 4, tags: "{" }, { id: 5, tags: [] },
  ]);
  const scene = buildLayout(people);
  assert.equal(scene.nodes.length, 3);
  const [a, b, c] = ["0", "1", "2"].map((id) => scene.nodes.find((n) => n.id === id));
  assert.equal(a.rowId, 0);
  assert.equal(b.birth, "1990");
  assert.equal(a.y, b.y);
  assert.ok(c.y < a.y);
  assert.deepEqual(scene.pcEdges, [{ p: "2", c: "0" }]);
  assert.equal(scene.spEdges.length, 1);
});

test("没有代数、最后一代缺少标记、孤立节点和环都能布局", () => {
  assert.equal(buildLayout([]).height, 0);
  for (const gen of [null, 1, "3"]) {
    const scene = buildLayout([
      { id: 1, gen }, { id: 2, pa: [1] }, { id: 3, pa: [2] },
      { id: 4, pa: [5] }, { id: 5, pa: [4] }, { id: 6 },
    ]);
    const y = (id) => scene.nodes.find((n) => n.id === String(id)).y;
    assert.ok(y(1) < y(2) && y(2) < y(3));
    assert.equal(scene.nodes.length, 6);
    for (const n of scene.nodes) {
      assert.ok(n.x >= 0 && n.y >= 0 && n.x + scene.NODE_W <= scene.width && n.y + scene.NODE_H <= scene.height);
    }
  }
});

test("多分支家谱无同层重叠，全览同时适配宽高，放大后按屏幕位置命中", () => {
  const scene = buildLayout(Array.from({ length: 511 }, (_, id) => ({
    id, pa: id ? [Math.floor((id - 1) / 2)] : [],
  })));
  assert.equal(scene.nodes.length, 511);
  assert.equal(scene.generations, 9);
  const view = viewport.fit(scene, 375, 640);
  assert.ok(view.scale < 0.15);
  const ends = new Map();
  for (const node of scene.nodes) {
    assert.ok(node.x >= (ends.get(node.y) || 0));
    ends.set(node.y, node.x + scene.NODE_W + scene.GAP);
    assert.ok((node.x + scene.NODE_W) * view.scale + view.tx <= 375);
    assert.ok((node.y + scene.NODE_H) * view.scale + view.ty <= 640);
  }
  const tall = viewport.fit({ width: 64, height: 2500 }, 300, 500);
  assert.ok(tall.scale * 2500 + tall.ty < 500);
  const n = scene.nodes[100];
  const point = { x: view.tx + (n.x + 2) * view.scale, y: view.ty + (n.y + 2) * view.scale };
  viewport.zoom(view, 50, point);
  assert.equal(viewport.hitTest(scene, view, point), n);
});

test("双指移动保持焦点，单指接续拖动不会触发点击，轻微抖动不移动画布", () => {
  const view = { tx: 0, ty: 0, scale: 1, minScale: 0.1 };
  const p = (x, y) => ({ x, y });
  let gesture = viewport.start([p(10, 20), p(30, 20)]);
  gesture = viewport.move(view, gesture, [p(20, 30), p(60, 30)]);
  assert.deepEqual(view, { tx: 0, ty: -10, scale: 2, minScale: 0.1 });
  assert.equal(viewport.isTap(gesture, p(20, 30)), false);
  gesture = viewport.start([p(20, 30)], false);
  gesture = viewport.move(view, gesture, [p(40, 40)]);
  assert.equal(view.tx, 20);
  assert.equal(viewport.isTap(gesture, p(40, 40)), false);
  gesture = viewport.move(view, viewport.start([p(20, 10)]), [p(22, 9)]);
  assert.equal(view.tx, 20);
  assert.equal(viewport.isTap(gesture, p(22, 9)), true);
  assert.equal(viewport.isTap(gesture, p(80, 10)), false);
});

test("全览不建位图，阅读时只绘制可见节点并复用位图", () => {
  const scene = buildLayout(Array.from({ length: 202 }, (_, id) => ({ id, name: "示例" })));
  let sprites = 0;
  const ctx = new Proxy({}, { get: () => () => {} });
  globalThis.wx = { createOffscreenCanvas() {
    sprites++;
    return { getContext: () => ctx };
  } };
  const draw = renderer.createRenderer(scene, ctx, 375, 640, 2);
  draw(viewport.fit(scene, 375, 640));
  assert.equal(sprites, 0);
  draw({ scale: 1, tx: 0, ty: 0 });
  assert.equal(sprites, 5);
  draw({ scale: 1, tx: 0, ty: 0 });
  assert.equal(sprites, 5);
});
