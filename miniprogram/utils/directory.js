const { displayName, colorFor, initialOf } = require("./format");

function normalize(value) {
  return String(value || "").toLowerCase().replace(/[\s()（）-]/g, "");
}

function buildDirectory(contacts) {
  const entries = contacts.map((c) => {
    const name = displayName(c);
    const phone = String(c.phone || "");
    const time = Date.parse(c.added_at);
    return {
      time: Number.isFinite(time) ? time : Infinity,
      search: normalize(name) + " " + normalize(phone),
      row: { id: c.id, name, phone, avatar: c.avatar_url || "", initial: initialOf(c), color: colorFor(c.id) },
    };
  });
  entries.sort((a, b) => a.time - b.time || a.row.name.localeCompare(b.row.name, "zh-Hans-CN"));
  return entries;
}

function filterDirectory(entries, keyword) {
  const query = normalize(keyword);
  return entries.filter((entry) => !query || entry.search.includes(query)).map((entry) => entry.row);
}

module.exports = { buildDirectory, filterDirectory };
