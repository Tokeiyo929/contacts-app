const selectContact = `
  SELECT p.id, p.name, p.phone, p.province, p.city, p.description,
         p.avatar_url, p.notes, p.added_at, c.tags,
         c.gender, c.birth_year, c.is_deceased, c.courtesy_name
  FROM contacts c JOIN people p ON p.id = c.id`;

// 每次写入只发一条 SQL。两张表一起成功或回滚，且只能操作 contacts 中的成员。
export function contacts(sql) {
  return {
    list: () => sql.query(selectContact + " ORDER BY p.id"),
    async get(id) {
      const [row] = await sql.query(selectContact + " WHERE c.id = $1", [id]);
      return row;
    },

    async create({ name = "", phone = "", description = "", notes = "", tags = [],
                   gender = null, birth_year = null, is_deceased = null, courtesy_name = null }) {
      const [row] = await sql.query(`
        WITH created AS (
          INSERT INTO people (id, name, phone, description, notes)
          VALUES (nextval('contacts_seq'), $1, $2, $3, $4) RETURNING id
        )
        INSERT INTO contacts (id, tags, gender, birth_year, is_deceased, courtesy_name)
        SELECT id, $5::jsonb, $6, $7, $8, $9 FROM created RETURNING id`,
        [name, phone, description, notes, JSON.stringify(tags), gender, birth_year, is_deceased, courtesy_name]);
      return row.id;
    },

    async update(id, fields) {
      const values = [id];
      const changes = [];
      for (const key of ["name", "phone", "notes"]) {
        if (fields[key] !== undefined) changes.push(key + " = $" + values.push(fields[key]));
      }
      let target = "SELECT id FROM contacts WHERE id = $1 FOR UPDATE";
      const profile = [];
      for (const key of ["gender", "birth_year", "is_deceased", "courtesy_name"]) {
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
        WITH removed AS (DELETE FROM contacts WHERE id = $1 RETURNING id)
        DELETE FROM people USING removed WHERE people.id = removed.id RETURNING people.id`, [id]);
      return rows.length > 0;
    },
  };
}
