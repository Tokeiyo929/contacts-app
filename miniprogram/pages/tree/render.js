const BLUE = "#4a90d9";
const PINK = "#e5437a";
const MAX_SPRITES = 64;

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function card(ctx, node, w, h) {
  const color = node.gender === "F" ? PINK : BLUE;
  roundedRect(ctx, 1, 1, w - 2, h - 2, 8);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillRect(6, 5, w - 12, 3);
  ctx.fillStyle = "#1a1a1a";
  ctx.font = "13px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const chars = Array.from(node.name);
  const label = chars.length > 4 ? chars.slice(0, 3).concat("…") : chars;
  label.forEach((ch, i) => ctx.fillText(ch, w / 2, 12 + i * 15));
  if (node.birth) {
    ctx.fillStyle = "#68707e";
    ctx.font = "10px sans-serif";
    ctx.fillText(node.birth, w / 2, h - 14);
  }
}

function prepareEdges(scene) {
  const { nodes, NODE_W: w, NODE_H: h } = scene;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges = [];
  for (const { p, c } of scene.pcEdges) {
    const a = byId.get(p), b = byId.get(c);
    const x = a.x + w / 2, y = a.y + h, end = b.x + w / 2;
    edges.push({ x, y, end, bottom: b.y, mid: (y + b.y) / 2 });
  }
  for (const { a, b } of scene.spEdges) {
    const first = byId.get(a), second = byId.get(b);
    const y = first.y + h / 2;
    edges.push({ x: Math.min(first.x, second.x) + w, y, end: Math.max(first.x, second.x), bottom: y, mid: y });
  }
  return edges;
}

function createRenderer(scene, ctx, width, height, dpr) {
  const { NODE_W: w, NODE_H: h } = scene;
  const edges = prepareEdges(scene);
  const cache = new Map();
  let useSprites = !!wx.createOffscreenCanvas;

  function drawNode(node, cacheVisible) {
    if (useSprites && cacheVisible) {
      try {
        let bitmap = cache.get(node.id);
        if (!bitmap) {
          bitmap = wx.createOffscreenCanvas({ type: "2d", width: w * 2, height: h * 2 });
          const off = bitmap.getContext("2d");
          off.scale(2, 2);
          card(off, node, w, h);
          if (cache.size >= MAX_SPRITES) cache.delete(cache.keys().next().value);
          cache.set(node.id, bitmap);
        }
        ctx.drawImage(bitmap, node.x, node.y, w, h);
        return;
      } catch {
        useSprites = false;
        cache.clear();
      }
    }
    ctx.save();
    ctx.translate(node.x, node.y);
    card(ctx, node, w, h);
    ctx.restore();
  }

  return function draw({ scale, tx, ty }, selected) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#f2f3f5";
    ctx.fillRect(0, 0, width, height);
    const left = -tx / scale, right = (width - tx) / scale;
    const top = -ty / scale, bottom = (height - ty) / scale;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);
    ctx.strokeStyle = "#e05a5a";
    ctx.lineWidth = Math.max(1.3, 0.7 / scale);
    ctx.beginPath();
    for (const edge of edges) {
      const { x, y, end, mid } = edge;
      if (Math.max(x, end) < left || Math.min(x, end) > right ||
          Math.max(y, edge.bottom) < top || Math.min(y, edge.bottom) > bottom) continue;
      ctx.moveTo(x, y);
      ctx.lineTo(x, mid);
      ctx.lineTo(end, mid);
      ctx.lineTo(end, edge.bottom);
    }
    ctx.stroke();
    // 视口能容纳的卡片超过缓存上限时直接画，避免每帧淘汰后重建整批位图。
    const columns = Math.ceil((right - left + w) / (w + scene.GAP));
    const rows = Math.ceil((bottom - top + h) / scene.ROW);
    const cacheVisible = columns * rows <= MAX_SPRITES;
    for (const node of scene.nodes) {
      if (node.x + w < left || node.x > right || node.y + h < top || node.y > bottom) continue;
      if (scale < 0.45) {
        ctx.fillStyle = node.gender === "F" ? PINK : BLUE;
        ctx.fillRect(node.x, node.y, w, h);
      } else {
        drawNode(node, cacheVisible);
      }
      if (selected === node.id) {
        roundedRect(ctx, node.x - 2, node.y - 2, w + 4, h + 4, 9);
        ctx.lineWidth = 2 / scale;
        ctx.strokeStyle = "#233465";
        ctx.stroke();
      }
    }
    ctx.restore();
  };
}

module.exports = { createRenderer };
