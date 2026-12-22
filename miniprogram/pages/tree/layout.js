const { displayName } = require("../../utils/format");

const NODE_W = 64;
const NODE_H = 88;
const GAP = 14;
const ROW = 130;

function readPeople(rows) {
  const people = new Map();
  for (const row of rows) {
    let tags = row.tags;
    if (typeof tags === "string") {
      try { tags = JSON.parse(tags); } catch { continue; }
    }
    if (!tags || tags.zid == null) continue;
    const id = String(tags.zid).trim();
    if (!id || people.has(id)) continue;
    const desc = String(row.description || "");
    const birth = desc.match(/生于\s*(\d{4})/);
    people.set(id, {
      id, rowId: row.id, name: displayName(row),
      gender: /·\s*女/.test(desc) ? "F" : "M",
      birth: birth ? birth[1] : "",
      gen: tags.gen, pa: tags.pa, sp: tags.sp,
    });
  }
  return Array.from(people.values());
}

function link(nodes, ids, person, relation) {
  if (!Array.isArray(ids)) return;
  for (const id of ids) {
    const other = nodes.get(String(id));
    if (!other || other === person) continue;
    relation(person, other);
  }
}

// 配偶共用一个布局块和代数。优先采用有父母记录的成员给出的代数。
function groupFamilies(nodes) {
  const groups = [];
  for (const node of nodes.values()) {
    if (node.group) continue;
    const group = { members: [node], parents: new Set(), children: new Set() };
    groups.push(group);
    node.group = group;
    for (const member of group.members) {
      for (const spouse of member.spouses) {
        if (spouse.group) continue;
        spouse.group = group;
        group.members.push(spouse);
      }
    }
    const known = group.members.filter((m) => Number.isSafeInteger(m.gen) && m.gen > 0);
    const anchor = known.find((m) => m.parents.size) || known[0];
    if (anchor) group.gen = anchor.gen;
  }
  for (const node of nodes.values()) {
    for (const parent of node.parents) {
      if (parent.group === node.group) continue;
      node.group.parents.add(parent.group);
      parent.group.children.add(node.group);
    }
  }
  return groups;
}

// 先从已知代数双向传播，再为没有任何代数标记的独立分支选择起点。
function assignGenerations(groups) {
  function propagate(queue) {
    for (const group of queue) {
      for (const child of group.children) {
        if (child.gen == null) {
          child.gen = group.gen + 1;
          queue.push(child);
        }
      }
      for (const parent of group.parents) {
        if (parent.gen == null) {
          parent.gen = group.gen - 1;
          queue.push(parent);
        }
      }
    }
  }
  propagate(groups.filter((group) => group.gen != null));
  const roots = groups.filter((group) => !group.parents.size && group.gen == null);
  for (const root of roots) root.gen = 1;
  propagate(roots);
  for (const group of groups) {
    if (group.gen == null) {
      group.gen = 1;
      propagate([group]); // 循环关系没有根
    }
  }
  const min = groups.reduce((value, g) => Math.min(value, g.gen), 1);
  for (const group of groups) group.gen += 1 - min;
}

function buildLayout(people) {
  const nodes = new Map();
  const pcEdges = [];
  const spEdges = [];
  for (const person of people) {
    const id = String(person.id);
    if (!nodes.has(id)) nodes.set(id, {
      ...person, id, gen: Number(person.gen), parents: new Set(), spouses: new Set(),
    });
  }
  for (const node of nodes.values()) {
    link(nodes, node.pa, node, (child, parent) => child.parents.add(parent));
    link(nodes, node.sp, node, (a, b) => {
      if (!a.spouses.has(b)) spEdges.push({ a: a.id, b: b.id });
      a.spouses.add(b);
      b.spouses.add(a);
    });
    for (const parent of node.parents) pcEdges.push({ p: parent.id, c: node.id });
  }

  const groups = groupFamilies(nodes);
  assignGenerations(groups);
  const levels = Array.from(new Set(groups.map((g) => g.gen))).sort((a, b) => a - b);
  const y = new Map(levels.map((level, i) => [level, i * ROW]));
  const cursor = new Map();
  const placed = [];
  let width = 0;

  // 后序放置，父母居中于子女上方。每行只向右推进，避免二次挪动拆散配偶。
  function place(group) {
    if (group.visited) return;
    group.visited = true;
    let left = Infinity, right = 0;
    for (const child of group.children) {
      if (child.visited) continue;
      place(child);
      left = Math.min(left, child.x);
      right = Math.max(right, child.end);
    }
    const size = group.members.length * (NODE_W + GAP) - GAP;
    const center = left === Infinity ? 0 : (left + right - size) / 2;
    group.x = Math.max(cursor.get(group.gen) || 0, center);
    group.end = group.x + size;
    cursor.set(group.gen, group.end + GAP);
    width = Math.max(width, group.end);
    group.members.forEach(({ id, rowId, name, gender, birth }, i) => {
      placed.push({
        id, rowId, name, gender, birth, gen: group.gen,
        x: group.x + i * (NODE_W + GAP), y: y.get(group.gen),
      });
    });
  }
  groups.sort((a, b) => a.gen - b.gen);
  for (const group of groups) if (!group.parents.size) place(group);
  for (const group of groups) place(group);
  return {
    NODE_W, NODE_H, GAP, ROW, nodes: placed, pcEdges, spEdges, width,
    generations: levels.length,
    height: levels.length ? (levels.length - 1) * ROW + NODE_H : 0,
  };
}

module.exports = { readPeople, buildLayout };
