// 家谱树布局：输入 zuji 联系人（含 tags 关系），输出节点坐标与连线
// 纯 JS、无小程序 API 依赖，便于 node 冒烟测试
const NODE_W = 64;   // 节点宽
const NODE_H = 88;   // 节点高
const GAP = 14;      // 同层间距
const ROW = 130;     // 世代行高

function buildLayout(people) {
  // people: [{id, name, gender, birth, gen, pa:[], sp:[]}] id 为族记 id 字符串
  const byId = new Map();
  people.forEach((p) => {
    byId.set(String(p.id), {
      id: String(p.id),
      name: p.name || "",
      gender: p.gender === "F" ? "F" : "M",
      birth: p.birth || "",
      rawGen: Number.isFinite(p.gen) ? p.gen : null,
      pa: (p.pa || []).map(String),
      sp: (p.sp || []).map(String),
      dsp: null, // 展示世代
    });
  });
  // 只保留两端都存在的关系
  for (const n of byId.values()) {
    n.pa = n.pa.filter((x) => byId.has(x) && x !== n.id);
    n.sp = n.sp.filter((x) => byId.has(x) && x !== n.id);
  }
  const children = new Map(); // parent -> [childId]
  for (const n of byId.values()) {
    for (const pa of n.pa) {
      if (!children.has(pa)) children.set(pa, []);
      children.get(pa).push(n.id);
    }
  }

  // ---- 展示世代：主线用 rawGen；嫁入者跟随配偶；再随子女/父母传导 ----
  for (const n of byId.values()) if (n.rawGen != null) n.dsp = n.rawGen;
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of byId.values()) {
      if (n.dsp == null) {
        for (const s of n.sp) {
          const m = byId.get(s);
          if (m && m.dsp != null) { n.dsp = m.dsp; changed = true; break; }
        }
      }
      if (n.dsp == null) {
        for (const c of children.get(n.id) || []) {
          const m = byId.get(c);
          if (m && m.dsp != null) { n.dsp = m.dsp - 1; changed = true; break; }
        }
      }
      if (n.dsp == null && n.pa.length) {
        for (const pa of n.pa) {
          const m = byId.get(pa);
          if (m && m.dsp != null) { n.dsp = m.dsp + 1; changed = true; break; }
        }
      }
    }
  }
  const knownGens = [...byId.values()].filter((n) => n.dsp != null).map((n) => n.dsp);
  const fallbackGen = knownGens.length ? Math.max(...knownGens) + 1 : 1;
  for (const n of byId.values()) if (n.dsp == null) n.dsp = fallbackGen; // 孤立节点放最后一排

  // 传导出的世代不超过数据中最深主线世代（防脏数据多出一层）
  const maxRaw = Math.max(...[...byId.values()].filter((n) => n.rawGen != null).map((n) => n.rawGen));
  for (const n of byId.values()) if (n.dsp != null && n.dsp > maxRaw) n.dsp = maxRaw;

  const minGen = Math.min(...[...byId.values()].map((n) => n.dsp));
  const shift = minGen <= 0 ? 1 - minGen : 0;
  for (const n of byId.values()) n.dsp += shift;

  // ---- 世代内排序 + 坐标 ----
  const placed = new Set();
  const nodes = [];
  const pcEdges = []; // {p, c}
  const spEdges = []; // {a, b}
  const cursor = new Map(); // gen -> next x slot

  function nextX(gen, width) {
    const x = cursor.get(gen) || 0;
    cursor.set(gen, x + width + GAP);
    return x;
  }

  // 夫妻块：node + 未放置的配偶们（一般 0/1 个）
  function place(id) {
    if (placed.has(id)) return null;
    const n = byId.get(id);
    placed.add(id);
    const couple = [n];
    for (const s of n.sp) {
      if (!placed.has(s)) {
        placed.add(s);
        couple.push(byId.get(s));
      }
    }
    const coupleW = couple.length * NODE_W + (couple.length - 1) * GAP;

    // 子女：夫妻任一方的子女（去重、未放置）
    const kidIds = [];
    const kidSet = new Set();
    for (const m of couple) {
      for (const c of children.get(m.id) || []) {
        if (!kidSet.has(c) && !placed.has(c)) { kidSet.add(c); kidIds.push(c); }
      }
    }
    let startX = 0;
    let endX = 0;
    if (kidIds.length) {
      const blocks = [];
      for (const k of kidIds) {
        const b = place(k);
        if (b) blocks.push(b);
      }
      // 子女按 x 排序（place 内部可能已推进游标）
      blocks.sort((a, b) => a.start - b.start);
      startX = blocks[0].start;
      endX = blocks[blocks.length - 1].end;
      const mid = (startX + endX) / 2;
      // 放置夫妻块：居中于子女上方
      let cx = mid - coupleW / 2;
      const g = couple[0].dsp;
      // 防同层重叠：不能侵入已放置区域（游标记录已占用右边界）
      const occupied = cursor.get(g) || 0;
      if (cx < occupied) cx = occupied;
      cursor.set(g, cx + coupleW);
      couple.forEach((m, i) => {
        m._x = cx + i * (NODE_W + GAP);
        m._y = (m.dsp - 1) * ROW;
        nodes.push(m);
      });
      return { start: Math.min(startX, cx), end: Math.max(endX, cx + coupleW) };
    }
    // 无子女：顺序游标放置
    const g = couple[0].dsp;
    const cx = nextX(g, coupleW);
    couple.forEach((m, i) => {
      m._x = cx + i * (NODE_W + GAP);
      m._y = (m.dsp - 1) * ROW;
      nodes.push(m);
    });
    return { start: cx, end: cx + coupleW };
  }

  // 根：无父母者（含嫁入者），按世代升序处理保持大致左右顺序
  const roots = [...byId.values()].filter((n) => !n.pa.length)
    .sort((a, b) => a.dsp - b.dsp);
  for (const r of roots) place(r.id);
  for (const n of byId.values()) if (!placed.has(n.id)) place(n.id); // 环兜底

  // ---- 同层防重叠整理（从左到右推开）----
  const byGen = new Map();
  for (const n of nodes) {
    if (!byGen.has(n.dsp)) byGen.set(n.dsp, []);
    byGen.get(n.dsp).push(n);
  }
  for (const [, arr] of byGen) {
    arr.sort((a, b) => a._x - b._x);
    for (let i = 1; i < arr.length; i++) {
      if (arr[i]._x < arr[i - 1]._x + NODE_W + GAP) {
        arr[i]._x = arr[i - 1]._x + NODE_W + GAP;
      }
    }
  }

  // 夫妻对齐：配偶应并排（防重叠整理可能拆开），按 spEdges 微调
  for (const e of spEdges) {
    const a = byId.get(e.a);
    const b = byId.get(e.b);
    if (!a || !b || a._x == null || b._x == null) continue;
    if (a._y !== b._y) {
      // 世代不同时以主线一方为准（有父母的一方）
      const lineage = a.pa.length ? a : b;
      const other = lineage === a ? b : a;
      other._y = lineage._y;
    }
  }

  // 父子/夫妻连线全量生成（含被另一方家庭放置的成员）
  for (const n of byId.values()) {
    for (const pa of n.pa) pcEdges.push({ p: pa, c: n.id });
    for (const s of n.sp) {
      if (n.id < s) spEdges.push({ a: n.id, b: s });
    }
  }

  const maxGen = Math.max(...nodes.map((n) => n.dsp));
  const maxX = Math.max(...nodes.map((n) => n._x + NODE_W));
  return {
    NODE_W, NODE_H, GAP, ROW,
    nodes: nodes.map((n) => ({
      id: n.id, name: n.name, gender: n.gender, birth: n.birth,
      gen: n.dsp, x: Math.round(n._x), y: Math.round(n._y),
    })),
    pcEdges, spEdges,
    width: maxX, height: maxGen * ROW + NODE_H + 40,
  };
}

module.exports = { buildLayout };
