import { randomUUID } from "node:crypto";

const groups = ["parents", "spouses", "children"];
const conflict = { status: 409, error: "亲属关系已变动，请刷新后再编辑。" };
const invalid = { status: 400, error: "请检查所选亲属，不能选择本人或重复添加同一人。" };

function valid(data, id) {
  return groups.every(key => {
    const ids = data?.[key];
    return Array.isArray(ids) && ids.every(n => Number.isSafeInteger(n) && n >= 0 && n !== id) &&
      new Set(ids).size === ids.length;
  });
}

function same(a, b) {
  return groups.every(key => a[key].size === b[key].length && b[key].every(n => a[key].has(n)));
}

const keyOf = value => String(value ?? "").trim();

// 客户端只提交联系人编号。服务端根据最新的族记编号增删指定的边，保留其他标签与未知引用。
export async function editRelationships(store, id, body) {
  const { previous, current } = body ?? {};
  if (!valid(previous, id) || !valid(current, id)) return invalid;
  const selected = groups.flatMap(key => current[key]);
  if (new Set(selected).size !== selected.length) return invalid;

  // PostgreSQL 的大整数编号可能以字符串返回。与客户端提交的数字保持一致。
  const contacts = (await store.list()).map(row => ({ ...row, id: Number(row.id) }));
  if (contacts.some(row => !Number.isSafeInteger(row.id))) return conflict;
  const people = new Map(contacts.map(row => [row.id, row]));
  if (!people.has(id)) return { status: 404, error: "联系人不存在" };
  const byFamily = new Map();
  for (const row of contacts) {
    const key = keyOf(row.tags?.zid);
    if (!key) continue;
    if (byFamily.has(key)) return { status: 422, error: "有重复的族记编号，请先核对资料。" };
    byFamily.set(key, row.id);
  }
  const refs = (row, field) => Array.isArray(row.tags?.[field]) ? row.tags[field] : [];
  const resolve = ref => byFamily.get(keyOf(ref));
  const parents = new Map();
  const otherCouples = [];
  const actual = { parents: new Set(), spouses: new Set(), children: new Set() };
  for (const row of contacts) {
    const ids = new Set(refs(row, "pa").map(resolve).filter(n => n !== undefined && n !== row.id));
    parents.set(row.id, ids);
    if (row.id === id) actual.parents = ids;
    if (ids.has(id)) actual.children.add(row.id);
    for (const ref of refs(row, "sp")) {
      const other = resolve(ref);
      if (other === undefined || other === row.id) continue;
      if (row.id === id) actual.spouses.add(other);
      else if (other === id) actual.spouses.add(row.id);
      else otherCouples.push([row.id, other]);
    }
  }
  if (same(actual, current)) return { contacts }; // 保存后断网，重试仍可成功
  if (!same(actual, previous) || selected.some(n => !people.has(n))) return conflict;

  // 先用本次编辑后的完整亲子关系判断是否形成环，允许在一次保存中纠正方向。
  parents.set(id, new Set(current.parents));
  for (const child of actual.children) parents.get(child).delete(id);
  for (const child of current.children) parents.get(child).add(id);
  function reaches(start, target) {
    const pending = [...parents.get(start)];
    const visited = new Set();
    while (pending.length) {
      const next = pending.pop();
      if (next === target) return true;
      if (visited.has(next)) continue;
      visited.add(next);
      pending.push(...parents.get(next));
    }
    return false;
  }
  if (reaches(id, id)) return { status: 422, error: "不能将后代设为父母，或将长辈设为子女。" };
  // 本人也可能成为另一对配偶之间新增的亲子路径上的一环。
  const viaFocus = (a, b) => reaches(a, id) && reaches(id, b);
  if (current.spouses.some(n => reaches(id, n) || reaches(n, id)) ||
      otherCouples.some(([a, b]) => viaFocus(a, b) || viaFocus(b, a))) {
    return { status: 422, error: "配偶不能同时是直系长辈或后代。" };
  }

  const changes = new Map();
  const changed = {};
  for (const key of groups) {
    const before = actual[key], after = new Set(current[key]);
    changed[key] = [...new Set([...before, ...after])].filter(n => before.has(n) !== after.has(n));
  }
  for (const n of new Set([id, ...Object.values(changed).flat()])) {
    const tags = people.get(n).tags;
    if ((Array.isArray(tags) && tags.length) || (tags != null && typeof tags !== "object") ||
        ["pa", "sp"].some(k => tags?.[k] != null && !Array.isArray(tags[k]))) {
      return { status: 422, error: "亲属资料格式异常，未覆盖原有记录。" };
    }
    if (!keyOf(tags?.zid)) changes.set(n, { zid: randomUUID() });
  }
  function link(from, field, to, add) {
    const patch = changes.get(from) ?? {};
    const ids = patch[field] ?? refs(people.get(from), field);
    const key = changes.get(to)?.zid ?? people.get(to).tags.zid;
    const matches = value => keyOf(value) === keyOf(key);
    if (ids.some(matches) === add) return;
    patch[field] = add ? [...ids, key] : ids.filter(value => !matches(value));
    changes.set(from, patch);
  }
  for (const n of changed.parents) {
    link(id, "pa", n, current.parents.includes(n));
  }
  for (const n of changed.children) {
    link(n, "pa", id, current.children.includes(n));
  }
  for (const n of changed.spouses) {
    link(id, "sp", n, current.spouses.includes(n));
    link(n, "sp", id, current.spouses.includes(n));
  }
  if (!(await store.saveRelations(contacts, changes))) return conflict;
  for (const [n, patch] of changes) {
    const row = people.get(n);
    row.tags = { ...row.tags, ...patch };
  }
  return { contacts };
}
