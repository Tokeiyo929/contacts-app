const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function fit(scene, width, height) {
  const scale = Math.min(1, Math.max(1, width - 32) / scene.width, Math.max(1, height - 32) / scene.height);
  return {
    scale, minScale: scale,
    tx: (width - scene.width * scale) / 2,
    ty: (height - scene.height * scale) / 2,
  };
}

function constrain(view, scene, width, height) {
  // 至少保留部分图形在视口内，避免拖动后找不到树。
  const w = scene.width * view.scale;
  const h = scene.height * view.scale;
  const mx = Math.min(48, w / 2, width / 2);
  const my = Math.min(48, h / 2, height / 2);
  view.tx = clamp(view.tx, mx - w, width - mx);
  view.ty = clamp(view.ty, my - h, height - my);
}

function zoom(view, factor, origin, target = origin) {
  const scale = clamp(view.scale * factor, view.minScale, 3);
  view.tx = target.x - (origin.x - view.tx) * scale / view.scale;
  view.ty = target.y - (origin.y - view.ty) * scale / view.scale;
  view.scale = scale;
}

function start(touches, canTap = true) {
  const [a, b] = touches;
  if (!a) return null;
  if (!b) return { x: a.x, y: a.y, canTap, time: Date.now() };
  return {
    x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

function move(view, gesture, touches) {
  const next = start(touches, false);
  if (!gesture || !next || !!gesture.distance !== !!next.distance) return next;
  if (gesture.canTap && Math.hypot(next.x - gesture.x, next.y - gesture.y) < 8) return gesture;
  zoom(view, next.distance ? next.distance / gesture.distance : 1, gesture, next);
  return next;
}

function isTap(gesture, point) {
  return !!(gesture && gesture.canTap && point && Date.now() - gesture.time < 350 &&
    Math.hypot(point.x - gesture.x, point.y - gesture.y) < 8);
}

function hitTest(scene, view, point) {
  const x = (point.x - view.tx) / view.scale;
  const y = (point.y - view.ty) / view.scale;
  return scene.nodes.find((node) =>
    x >= node.x && x <= node.x + scene.NODE_W && y >= node.y && y <= node.y + scene.NODE_H);
}

module.exports = { fit, constrain, zoom, start, move, isTap, hitTest };
