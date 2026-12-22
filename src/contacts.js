const selectContact = `
  SELECT p.id, p.name, p.phone, p.province, p.city, p.description,
         p.avatar_url, p.notes, p.added_at, c.tags
  FROM contacts c JOIN people p ON p.id = c.id`;

// 每次写入只发一条 SQL。两张表一起成功或回滚，且只能操作 contacts 中的成员。
export function contacts(sql) {
  return {
    list: () => sql.query(selectContact + " ORDER BY p.id"),
    async get(id) {
      const [row] = await sql.query(selectContact + " WHERE c.id = $1", [id]);
      return row;
    },

    async create({ name = "", phone = "", description = "", tags = [] }) {
      const [row] = await sql.query(`
        WITH created AS (
          INSERT INTO people (id, name, phone, description)
          VALUES (nextval('contacts_seq'), $1, $2, $3) RETURNING id
        )
        INSERT INTO contacts (id, tags) SELECT id, $4::jsonb FROM created RETURNING id`,
        [name, phone, description, JSON.stringify(tags)]);
      return row.id;
    },

    async update(id, fields) {
      const values = [id];
      const changes = [];
      for (const key of ["name", "phone", "notes"]) {
        if (fields[key] !== undefined) changes.push(key + " = $" + values.push(fields[key]));
      }
      let target = "SELECT id FROM contacts WHERE id = $1 FOR UPDATE";
      if (fields.tags !== undefined) {
        const param = values.push(JSON.stringify(fields.tags));
        target = `UPDATE contacts SET tags = $${param}::jsonb WHERE id = $1 RETURNING id`;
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
        WITH removed AS (DELETE FROM contacts WHERE id = $1 RETURNING id)
        DELETE FROM people USING removed WHERE people.id = removed.id RETURNING people.id`, [id]);
      return rows.length > 0;
    },
  };
}
