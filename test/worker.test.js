import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createWorker } from "../src/worker.js";
import { contacts as contactStore } from "../src/contacts.js";

const db = new PGlite();
const migration = readFileSync(new URL("../migrations/001_contact_profile.sql", import.meta.url), "utf8");
const selfMigration = readFileSync(new URL("../migrations/002_contact_self.sql", import.meta.url), "utf8");
const sharedMigration = readFileSync(new URL("../migrations/003_shared_person_profile.sql", import.meta.url), "utf8");
const token = "c".repeat(64);
const env = {
  DATABASE_URL: "memory",
  OWNER_LOGIN: {
    idFromName: name => name,
    get: () => ({
      fetch: async (_, init) => init.headers.Authorization === "Bearer " + token
        ? Response.json({ ok: true }) : Response.json({ ok: false }, { status: 401 }),
    }),
  },
};
let queries = 0;
const worker = createWorker(() => ({
  async query(text, params) {
    queries++;
    return (await db.query(text, params)).rows;
  },
}));

before(async () => {
  await db.exec(`
    CREATE SEQUENCE contacts_seq MINVALUE 0 START 0;
    CREATE TABLE people (
      id integer PRIMARY KEY, name text, phone text, description text, province text,
      city text, avatar_url text, notes text, added_at timestamptz
    );
    CREATE TABLE friends (id integer PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE);
    CREATE TABLE contacts (
      id integer PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
      tags jsonb CHECK (tags <> '["invalid"]'::jsonb)
    );
    INSERT INTO people(id, name) VALUES (99, 'other');
    INSERT INTO people(id, description, notes) VALUES
      (101, '族记·第2代·女·生于1980·字小青·已故·父:甲·配:乙·本人·普通备注', '旧备注'),
      (102, '族记·本人·男·母:丙', null),
      (103, '族记·男·女·生于2000·生于2001', null),
      (104, '族记·女·生于1990', null);
    INSERT INTO contacts(id,tags) VALUES (101,'{"zid":1,"gen":2}'), (102,'{"zid":2}'), (103,'{"zid":3}'), (104,'[]');
  `);
  await db.query(migration);
  await db.query(selfMigration);
});
after(() => db.close());

async function call(path, method = "GET", data, status = 200) {
  const request = new Request("https://local/api/" + path, {
    method,
    headers: { Authorization: "Bearer " + token },
    body: typeof data === "string" ? data : JSON.stringify(data),
  });
  const response = await worker.fetch(request, env);
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  return body;
}

test("历史资料只迁移一次，保留旧字段和普通备注，跳过本人标记、冲突值和非族记联系人", async () => {
  const { rows } = await db.query(`SELECT gender, birth_year, is_deceased, courtesy_name, notes
    FROM contacts JOIN people USING(id) ORDER BY id`);
  const empty = { gender: null, birth_year: null, is_deceased: null, courtesy_name: null, notes: null };
  assert.deepEqual(rows, [
    { gender: "女", birth_year: 1980, is_deceased: true, courtesy_name: "小青", notes: "旧备注\n普通备注" },
    { ...empty, gender: "男" }, empty, empty,
  ]);
  await db.query("UPDATE contacts SET gender = NULL, birth_year = 1981 WHERE id = 101");
  await db.query(migration);
  const { rows: [saved] } = await db.query("SELECT * FROM contacts JOIN people USING(id) WHERE id = 101");
  assert.equal(saved.gender, null);
  assert.equal(saved.birth_year, 1981);
  assert.equal(saved.notes, "旧备注\n普通备注");
  assert.match(saved.description, /生于1980/);
  assert.deepEqual(saved.tags, { zid: 1, gen: 2 });
  await db.exec(sharedMigration);
  await db.exec(sharedMigration);
  assert.equal((await db.query("SELECT birthday FROM people WHERE id = 101")).rows[0].birthday, "1981");
  await db.query("DELETE FROM people WHERE id BETWEEN 101 AND 104");
});

test("无效的请求不访问数据库，空值、损坏的 JSON 有明确错误", async () => {
  await call("contacts", "POST", null, 400);
  await call("contacts", "POST", "{", 400);
  await call("contacts", "POST", [], 400);
  await call("contacts/0", "PATCH", { phones: 123 }, 400);
  await call("contacts/0", "PATCH", { remark: "old" }, 400);
  for (const fields of [{ gender: 1 }, { gender: "?" }, { birthday: "2023-02-29" }, { birthday: "2999" },
                        { phones: ["123", "1-23"] }, { phones: [1] }, { birthday: 2001.2 }, { is_deceased: 1 }, { courtesy_name: {} }]) {
    await call("contacts", "POST", fields, 400);
    await call("contacts/0", "PATCH", fields, 400);
  }
  await call("contacts/9007199254740992", "GET", undefined, 400);
  assert.equal(queries, 0);
});

test("编号 0、家谱对象、仅改标签、只改公共字段与跨表写入", async () => {
  const tags = { zid: 0, sp: [1] };
  const start = queries;
  const { id } = await call("contacts", "POST", { name: "A", tags });
  assert.equal(id, 0);
  assert.equal(queries - start, 1);
  const { contacts } = await call("contacts");
  assert.equal(contacts.length, 1);
  assert.equal("added_at" in contacts[0], false);
  assert.equal(contacts[0].is_self, false);
  assert.deepEqual(contacts[0].tags, tags);
  const path = "contacts/" + id;
  await call(path, "PATCH", { name: "B" });
  await call(path, "PATCH", { tags: ["family"] });
  const { contact } = await call(path);
  assert.equal("added_at" in contact, false);
  assert.equal(contact.name, "B");
  assert.deepEqual(contact.tags, ["family"]);
  const count = queries;
  await call(path, "PATCH", { phones: ["123","456"], notes: "O'Connor", tags });
  assert.equal(queries - count, 1);
  assert.deepEqual((await call(path)).contact, { ...contact, phones: ["123","456"], notes: "O'Connor", tags });
  await call(path, "DELETE");
  await call(path, "GET", undefined, 404);
  assert.equal((await db.query("SELECT id FROM people WHERE id = 0")).rows.length, 0);
});

test("独立字段增改、清空和列表读取均不依赖描述文本", async () => {
  const fields = { gender: "男", birthday: "1980", is_deceased: false, courtesy_name: "明", notes: "备注" };
  const { id } = await call("contacts", "POST", { ...fields, description: "族记·女·生于1900·已故" });
  const { contacts: [row] } = await call("contacts");
  assert.deepEqual(row, { ...row, ...fields });
  const path = "contacts/" + id;
  const updated = { name: "A", gender: "女", birthday: "1980-02-29", is_deceased: true, courtesy_name: null };
  await call(path, "PATCH", updated);
  await call(path, "PATCH", { gender: null, is_deceased: null });
  const { contact } = await call(path);
  assert.deepEqual(contact, { ...row, ...updated, gender: null, is_deceased: null });
  await call(path, "DELETE");
});

test("不允许用联系人接口修改或删除其他 people 记录", async () => {
  for (const data of [{ name: "edited" }, { phones: ["123"] }, { tags: [] }, { tags: [], birthday: "01-02" }]) {
    await call("contacts/99", "PATCH", data, 404);
  }
  await call("contacts/99", "DELETE", undefined, 404);
  assert.deepEqual((await db.query("SELECT name FROM people WHERE id = 99")).rows, [{ name: "other" }]);
});

test("号码、生日和城市共用人物资料，解除家庭关系保留好友", async () => {
  const { id } = await call("contacts", "POST", { phones: ["123","456"], birthday: "02-29", city: "福州" });
  const path = "contacts/" + id;
  await db.query("INSERT INTO friends(id) VALUES ($1)", [id]);
  assert.deepEqual((await call(path)).contact.phones, ["123","456"]);
  await call(path, "PATCH", { birthday: "1996-02-29", phones: ["456"], city: " 南昌 " });
  assert.deepEqual((await db.query("SELECT birthday,phones,city FROM people WHERE id=$1", [id])).rows[0],
    { birthday: "1996-02-29", phones: ["456"], city: "南昌" });
  await call(path, "PATCH", { birthday: "", phones: [] });
  assert.equal((await call(path)).contact.birthday, null);
  assert.deepEqual((await call(path)).contact.phones, []);
  await call(path, "DELETE");
  await call(path, "GET", undefined, 404);
  assert.equal((await db.query("SELECT id FROM friends JOIN people USING(id) WHERE id=$1", [id])).rows.length, 1);
});

test("第二张表写入失败会回滚，内部错误不返回客户端", async () => {
  const body = await call("contacts", "POST", { name: "orphan", tags: ["invalid"] }, 500);
  assert.doesNotMatch(body.error, /constraint|contacts|tags/);
  assert.equal((await db.query("SELECT id FROM people WHERE name = 'orphan'")).rows.length, 0);
});

test("关系编辑只改变指定的关系，同步配偶与子女，支持反向纠错和无编号成员", async () => {
  const create = async tags => (await call("contacts", "POST", { name: "同名", tags })).id;
  const focus = await create({ zid: 0, gen: 2, pa: [9], extra: { keep: true } });
  const old = await create({ zid: "9", sp: ["0"] });
  const partner = await create({ zid: 11, sp: [12] });
  const child = await create({ zid: 12, pa: [11] });
  const other = await create([]);
  const path = "contacts/" + focus + "/relationships";
  await db.query("UPDATE contacts SET is_self = true WHERE id = $1", [focus]);
  await db.query(selfMigration);
  await assert.rejects(db.query("UPDATE contacts SET is_self = true WHERE id = $1", [other]), { code: "23505" });
  await call("contacts/" + other, "PATCH", { is_self: true }, 400);
  const tags = async id => (await call("contacts/" + id)).contact.tags;
  const previous = { parents: [old], spouses: [old], children: [] };
  const current = { parents: [other], spouses: [partner], children: [child] };
  const result = await call(path, "PUT", { previous, current });
  assert.deepEqual(result.contacts.filter(row => row.is_self).map(row => row.id), [focus]);
  const key = (await tags(other)).zid;
  assert.ok(key);
  assert.deepEqual(await tags(focus), { zid: 0, gen: 2, pa: [key], sp: [11], extra: { keep: true } });
  assert.deepEqual((await tags(old)).sp, []);
  assert.deepEqual((await tags(partner)).sp, [12, 0]);
  assert.deepEqual((await tags(child)).pa, [11, 0]);
  assert.deepEqual(result, await call("contacts"));
  assert.deepEqual(await call(path, "PUT", { previous, current }), result);
  await call(path, "PUT", { previous, current: { ...current, children: [] } }, 409);
  await call(path, "PUT", { previous: current, current: { parents: [child], spouses: [], children: [other] } });
  assert.deepEqual((await tags(child)).pa, [11]);
  assert.deepEqual((await tags(other)).pa, [0]);
  assert.deepEqual((await tags(partner)).sp, [12]);
  for (const id of [focus, old, partner, child, other]) await call("contacts/" + id, "DELETE");
});

test("改父母时保留单向配偶和未知引用，防止将其他配偶变成祖孙", async () => {
  const create = async tags => (await call("contacts", "POST", { tags })).id;
  const focus = await create({ zid: "a", pa: ["unknown"] });
  const partner = await create({ zid: "b", sp: ["a"] });
  const parent = await create({ zid: "c", sp: ["d"] });
  const child = await create({ zid: "d" });
  const path = "contacts/" + focus + "/relationships";
  const previous = { parents: [], spouses: [partner], children: [] };
  const current = { ...previous, parents: [parent] };
  await call(path, "PUT", { previous, current: { ...current, children: [child] } }, 422);
  await call(path, "PUT", { previous, current });
  assert.deepEqual((await call("contacts/" + focus)).contact.tags, { zid: "a", pa: ["unknown", "c"] });
  assert.deepEqual((await call("contacts/" + partner)).contact.tags, { zid: "b", sp: ["a"] });
  for (const id of [focus, partner, parent, child]) await call("contacts/" + id, "DELETE");
});

test("拒绝自引用、重复、跨代环和过期快照，失败时不写入任何一端", async () => {
  const create = async tags => (await call("contacts", "POST", { tags })).id;
  const first = await create({ zid: 20 });
  const next = await create({ zid: 21, pa: [20] });
  const last = await create({ zid: 22, pa: [21] });
  const path = "contacts/" + first + "/relationships";
  const previous = { parents: [], spouses: [], children: [next] };
  const before = await call("contacts");
  for (const [fields, status] of [[{ parents: [first] }, 400], [{ spouses: [next] }, 400],
                                 [{ parents: [last, last] }, 400], [{ parents: [last] }, 422],
                                 [{ spouses: [last] }, 422], [{ children: [99] }, 409]]) {
    await call(path, "PUT", { previous, current: { ...previous, ...fields } }, status);
  }
  await call(path, "PUT", {}, 400);
  await call(path, "DELETE", undefined, 405);
  assert.deepEqual(await call("contacts"), before);
  await call("contacts/" + next, "PATCH", { tags: { zid: 21, pa: [20], gen: 2 } });
  const store = contactStore({ query: async (query, values) => (await db.query(query, values)).rows });
  const edits = new Map([[first, { sp: [22] }], [last, { sp: [20] }]]);
  assert.equal(await store.saveRelations(before.contacts, edits), false);
  assert.equal((await call("contacts/" + first)).contact.tags.sp, undefined);
  assert.equal((await call("contacts/" + last)).contact.tags.sp, undefined);
  for (const id of [first, next, last]) await call("contacts/" + id, "DELETE");
});
