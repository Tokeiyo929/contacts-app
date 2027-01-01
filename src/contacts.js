const selectContact = `
  SELECT p.id, p.name, p.phones, p.birthday, p.province, p.city, p.description,
         p.avatar_url, p.notes, c.tags,
         c.gender, c.is_deceased, c.courtesy_name, c.is_self
  FROM contacts c JOIN people p ON p.id = c.id`;

// 每次写入只发一条 SQL。两张表一起成功或回滚，且只能操作 contacts 中的成员。
export function contacts(sql) {
  return {
    list: () => sql.query(selectContact + " ORDER BY p.id"),
    async get(id) {
      const [row] = await sql.query(selectContact + " WHERE c.id = $1", [id]);
      return row;
    },

    async saveRelations(snapshot, changes) {
      // 按固定顺序锁定并重新检查关系快照，避免并发修改绕过环路检查或只写入关系的一端。
      const original = Object.fromEntries(snapshot.map(row => [row.id, row.tags]));
      const updates = Array.from(changes, ([id, patch]) => ({ id, patch }));
      const rows = await sql.query(`
        WITH locked AS MATERIALIZED (SELECT id, tags FROM contacts ORDER BY id FOR UPDATE),
        verified AS (SELECT jsonb_object_agg(id, tags) = $1::jsonb AS ok FROM locked)
        UPDATE contacts c
        SET tags = (CASE WHEN jsonb_typeof(c.tags) = 'object' THEN c.tags ELSE '{}'::jsonb END) || u.patch
        FROM jsonb_to_recordset($2::jsonb) AS u(id integer, patch jsonb), verified
        WHERE verified.ok AND c.id = u.id
        RETURNING c.id`, [JSON.stringify(original), JSON.stringify(updates)]);
      return rows.length === updates.length;
    },

    async create({ name = "", phones = [], birthday = "", description = "", notes = "", tags = [],
                   gender = null, is_deceased = null, courtesy_name = null, city = "" }) {
      const [row] = await sql.query(`
        WITH created AS (
          INSERT INTO people (id, name, phones, description, notes, birthday, city)
          VALUES (nextval('contacts_seq'), $1, $2, $3, $4, $5, $6) RETURNING id
        )
        INSERT INTO contacts (id, tags, gender, is_deceased, courtesy_name)
        SELECT id, $7::jsonb, $8, $9, $10 FROM created RETURNING id`,
        [name, phones, description, notes, birthday || null, city.trim() || null, JSON.stringify(tags), gender, is_deceased, courtesy_name]);
      return row.id;
    },

    async update(id, fields) {
      const values = [id];
      const changes = [];
      for (const key of ["name", "phones", "birthday", "city", "notes"]) {
        if (fields[key] === undefined) continue;
        const value = key === "birthday" || key === "city" ? fields[key].trim() || null : fields[key];
        changes.push(key + " = $" + values.push(value));
      }
      let target = "SELECT id FROM contacts WHERE id = $1 FOR UPDATE";
      const profile = [];
      for (const key of ["gender", "is_deceased", "courtesy_name"]) {
        if (fields[key] !== undefined) profile.push(key + " = $" + values.push(fields[key]));
      }
      if (fields.tags !== undefined) {
        profile.push("tags = $" + values.push(JSON.stringify(fields.tags)) + "::jsonb");
      }
      if (profile.length) {
        target = "UPDATE contacts SET " + profile.join(", ") + " WHERE id = $1 RETURNING id";
      }
      const statement = changes.length
        ? `WITH target AS (${target})
           UPDATE people SET ${changes.join(", ")}
           FROM target WHERE people.id = target.id RETURNING people.id`
        : target;
      const rows = await sql.query(statement, values);
      return rows.length > 0;
    },

    async remove(id) {
      const rows = await sql.query(`
        WITH removed AS (DELETE FROM contacts WHERE id = $1 RETURNING id),
        unused AS (
          DELETE FROM people p USING removed r WHERE p.id = r.id
            AND NOT EXISTS (SELECT FROM friends f WHERE f.id = p.id)
        )
        SELECT id FROM removed`, [id]);
      return rows.length > 0;
    },
  };
}
