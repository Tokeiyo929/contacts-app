// 联系人应用 - Cloudflare Worker（网页 + API 一体）
// 移动端优先设计，数据存 Neon Postgres（contacts 表）
import { neon } from "@neondatabase/serverless";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Pin",
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });

function html(body) {
  return new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (typeof env.DATABASE_URL !== "string" || !env.DATABASE_URL) {
      return json({ error: "DATABASE_URL missing" }, 500);
    }
    if (typeof env.CONTACTS_PIN !== "string" || !env.CONTACTS_PIN) {
      return json({ error: "CONTACTS_PIN missing" }, 500);
    }

    // ---------- 登录 ----------
    if (url.pathname === "/api/login" && request.method === "POST") {
      const { pin } = await request.json().catch(() => ({}));
      if (pin === env.CONTACTS_PIN) return json({ ok: true });
      return json({ error: "PIN 错误" }, 401);
    }

    // ---------- API 鉴权 ----------
    let listPayload = null;
    if (url.pathname.startsWith("/api/")) {
      const pin = request.headers.get("X-Pin");
      if (pin !== env.CONTACTS_PIN) return json({ error: "未登录" }, 401);
      const sql = neon(env.DATABASE_URL);

      try {
        // 列表
        if (url.pathname === "/api/contacts" && request.method === "GET") {
          const rows = await sql`
            SELECT id, wxid, wechat_id, remark, nickname, phone, country, province, city,
                   signature, description, avatar_url, tags, notes, starred, updated_at
            FROM contacts ORDER BY id`;
          return json({ contacts: rows });
        }

        // 新增
        if (url.pathname === "/api/contacts" && request.method === "POST") {
          const b = await request.json();
          const wxid = (b.wxid || "").trim() || "local_" + Date.now().toString(36);
          const r = await sql`
            INSERT INTO contacts (wxid, wechat_id, remark, nickname, phone, description)
            VALUES (${wxid}, ${b.wechat_id || ""}, ${b.remark || ""}, ${b.nickname || ""},
                    ${b.phone || ""}, ${b.description || ""})
            ON CONFLICT (wxid) DO UPDATE SET remark = EXCLUDED.remark, updated_at = now()
            RETURNING id`;
          return json({ ok: true, id: r[0]?.id });
        }

        // 详情
        const idMatch = url.pathname.match(/^\/api\/contacts\/(\d+)$/);
        if (idMatch && request.method === "GET") {
          const rows = await sql`SELECT * FROM contacts WHERE id = ${Number(idMatch[1])}`;
          if (!rows.length) return json({ error: "不存在" }, 404);
          return json({ contact: rows[0] });
        }

        // 更新（白名单字段，参数化查询）
        if (idMatch && request.method === "PATCH") {
          const b = await request.json();
          const id = Number(idMatch[1]);
          const params = [];
          const sets = [];
          const push = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
          if (typeof b.remark === "string") push("remark", b.remark);
          if (typeof b.notes === "string") push("notes", b.notes);
          if (typeof b.starred === "boolean") push("starred", b.starred);
          if (typeof b.phone === "string") push("phone", b.phone);
          if (Array.isArray(b.tags)) push("tags", JSON.stringify(b.tags));
          if (!sets.length) return json({ error: "无可更新字段" }, 400);
          sets.push("updated_at = now()");
          params.push(id);
          const rows = await sql.query(
            `UPDATE contacts SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`, params);
          if (!rows.length) return json({ error: "不存在" }, 404);
          return json({ ok: true, contact: rows[0] });
        }

        // 删除（仅删除本应用记录，不影响微信）
        if (idMatch && request.method === "DELETE") {
          const id = Number(idMatch[1]);
          const rows = await sql`DELETE FROM contacts WHERE id = ${id} RETURNING id`;
          if (!rows.length) return json({ error: "不存在" }, 404);
          return json({ ok: true });
        }

        return json({ error: "not found" }, 404);
      } catch (e) {
        return json({ error: String(e.message || e) }, 500);
      }
    }

    // ---------- 静态页面 ----------
    if (url.pathname === "/" || url.pathname === "/index.html") return html(PAGE);
    return new Response("Not found", { status: 404 });
  },
};

// ==================== 前端页面 ====================
const PAGE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<title>联系人</title>
<style>
  :root { --bg:#f2f3f5; --card:#fff; --ink:#1a1a1a; --sub:#8a8f99; --line:#ececec; --blue:#3478f6; }
  * { margin:0; padding:0; box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
  body { background:var(--bg); color:var(--ink);
    font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif; }
  #app { max-width:560px; margin:0 auto; min-height:100vh; }
  /* 登录 */
  #login { display:none; padding:36px 24px; text-align:center; }
  #login h1 { font-size:22px; margin-bottom:6px; }
  #login p { color:var(--sub); font-size:13px; margin-bottom:28px; }
  #login input { width:100%; padding:13px 14px; font-size:16px; border:1px solid var(--line);
    border-radius:12px; text-align:center; letter-spacing:4px; background:var(--card); }
  #login button { width:100%; margin-top:14px; padding:13px; font-size:16px; color:#fff;
    background:var(--blue); border:0; border-radius:12px; }
  /* 主界面 */
  #main { display:none; padding-bottom:40px; }
  header { position:sticky; top:0; z-index:10; background:rgba(242,243,245,.92);
    backdrop-filter:blur(14px); padding:14px 16px 10px; }
  header h1 { font-size:24px; margin-bottom:12px; }
  #search { width:100%; padding:10px 14px; font-size:15px; border:0; border-radius:11px;
    background:#e4e5e8; outline:none; }
  .meta { color:var(--sub); font-size:12px; padding:10px 16px 6px; }
  .row { display:flex; align-items:center; gap:12px; padding:11px 16px; background:var(--card);
    border-bottom:1px solid var(--line); cursor:pointer; }
  .avatar { width:46px; height:46px; border-radius:9px; flex:none; overflow:hidden;
    display:flex; align-items:center; justify-content:center; color:#fff; font-size:19px; font-weight:600; }
  .avatar img { width:100%; height:100%; object-fit:cover; }
  .info { flex:1; min-width:0; }
  .name { font-size:16px; display:flex; align-items:center; gap:5px; }
  .name .star { color:#f7b500; font-size:13px; }
  .sub { color:var(--sub); font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px; }
  .tag { display:inline-block; font-size:10px; color:var(--blue); background:#e8f0fe;
    border-radius:4px; padding:1px 5px; margin-right:4px; vertical-align:1px; }
  /* 详情浮层 */
  #detail { position:fixed; inset:0; z-index:20; display:none; background:var(--bg); }
  #detail.open { display:block; }
  #detail header { display:flex; align-items:center; gap:10px; background:var(--card); padding:12px 16px; }
  #detail header h2 { font-size:17px; flex:1; text-align:center; }
  .back { font-size:15px; color:var(--blue); background:none; border:0; width:44px; text-align:left; }
  .card { background:var(--card); border-radius:14px; margin:12px; overflow:hidden; }
  .profile-top { display:flex; flex-direction:column; align-items:center; padding:26px 16px 20px; }
  .profile-top .avatar { width:76px; height:76px; border-radius:14px; font-size:32px; }
  .profile-top h2 { font-size:21px; margin-top:12px; }
  .profile-top .sub { margin-top:4px; }
  .frow { display:flex; padding:13px 16px; font-size:15px; border-bottom:1px solid var(--line); align-items:center; }
  .frow:last-child { border-bottom:0; }
  .frow label { color:var(--sub); width:76px; flex:none; font-size:14px; }
  .frow .val { flex:1; word-break:break-all; }
  .mini { color:var(--blue); background:none; border:0; font-size:14px; padding:2px 4px; }
  .sect { padding:13px 16px 6px; color:var(--sub); font-size:13px; background:transparent; }
  #detail textarea { width:100%; min-height:74px; border:0; outline:none; font-size:15px;
    font-family:inherit; padding:0 16px 12px; background:transparent; resize:vertical; }
  .chip { display:inline-flex; align-items:center; gap:5px; background:#e8f0fe; color:var(--blue);
    border-radius:7px; padding:4px 9px; font-size:13px; margin:0 6px 8px 0; }
  .chip b { font-weight:400; opacity:.6; padding:0 2px; }
  .inputline { display:flex; gap:8px; padding:10px 16px 14px; }
  .inputline input { flex:1; border:1px solid var(--line); border-radius:9px; padding:8px 10px; font-size:14px; outline:none; }
  .btn { color:#fff; background:var(--blue); border:0; border-radius:9px; padding:8px 16px; font-size:14px; }
  .btn.gray { background:#c9ccd2; }
  .actions { display:flex; gap:10px; padding:4px 16px 16px; }
  .actions .btn { flex:1; padding:12px; font-size:15px; border-radius:11px; }
  .ok { color:#34c759; }
  .err { color:#ff3b30; }
  .savehint { font-size:13px; color:var(--sub); padding:0 16px 12px; }
</style>
</head>
<body>
<div id="app">
  <div id="login">
    <h1>联系人</h1>
    <p>请输入访问密码</p>
    <input id="pin" type="password" inputmode="numeric" placeholder="····">
    <button onclick="doLogin()">进入</button>
    <p id="loginErr" class="err" style="margin-top:12px"></p>
  </div>
  <div id="main">
    <header>
      <h1>联系人 <span id="cnt" style="font-size:14px;color:var(--sub);font-weight:400"></span></h1>
      <input id="search" placeholder="搜索 备注 / 昵称 / 微信号 / 手机号" oninput="renderList()">
    </header>
    <div class="meta" id="hint">仅你可见 · 数据库同步</div>
    <div id="list"></div>
  </div>

  <div id="detail">
    <header><button class="back" onclick="closeDetail()">返回</button><h2>详细资料</h2><span style="width:44px"></span></header>
    <div id="detailBody"></div>
  </div>
</div>
<script>
var PIN = localStorage.getItem('pin') || '';
var ALL = [];
var COLORS = ['#5aac44','#f5a623','#4a90d9','#e5437a','#9b59b6','#00b8a9','#f0662d','#5c7cfa'];

function api(path, opts) {
  opts = opts || {};
  opts.headers = Object.assign({'X-Pin': PIN, 'Content-Type':'application/json'}, opts.headers || {});
  return fetch(path, opts).then(function(r){
    if (r.status === 401) { showLogin(); throw new Error('unauthorized'); }
    return r.json();
  });
}

function showLogin() {
  document.getElementById('login').style.display = 'block';
  document.getElementById('main').style.display = 'none';
}
function showMain() {
  document.getElementById('login').style.display = 'none';
  document.getElementById('main').style.display = 'block';
  load();
}
function doLogin() {
  var p = document.getElementById('pin').value.trim();
  fetch('/api/login', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({pin:p})})
    .then(function(r){ return r.json().then(function(j){ return {ok:r.ok, j:j}; }); })
    .then(function(res){
      if (res.ok) { PIN = p; localStorage.setItem('pin', p); showMain(); }
      else document.getElementById('loginErr').textContent = res.j.error || 'PIN 错误';
    });
}
document.getElementById('pin').addEventListener('keydown', function(e){ if(e.key==='Enter') doLogin(); });

function load() {
  api('/api/contacts').then(function(j){
    ALL = j.contacts || [];
    document.getElementById('cnt').textContent = ALL.length ? '· ' + ALL.length : '';
    renderList();
  }).catch(function(e){ if(e.message!=='unauthorized') alert('加载失败: '+e.message); });
}

function displayName(c) { return c.remark || c.nickname || c.wechat_id || c.wxid || '(未命名)'; }
function subLine(c) {
  var s = c.remark ? c.nickname : (c.nickname && c.wechat_id ? '微信号: ' + c.wechat_id : (c.wechat_id || c.wxid));
  if (c.phone) s = (s ? s + ' · ' : '') + c.phone;
  return s || '';
}
function colorFor(id) { return COLORS[(id * 7) % COLORS.length]; }
function avatarHtml(c, big) {
  var initial = displayName(c).replace(/[^\\u4e00-\\u9fa5a-zA-Z0-9]/g,'').charAt(0).toUpperCase() || '#';
  var img = c.avatar_url
    ? '<img src="' + c.avatar_url + '" onerror="this.remove()">'
    : '';
  return '<div class="avatar" style="background:' + colorFor(c.id) + '">' + img + initial + '</div>';
}

function renderList() {
  var q = document.getElementById('search').value.trim().toLowerCase();
  var rows = ALL.filter(function(c){
    if (!q) return true;
    return [c.remark,c.nickname,c.wechat_id,c.wxid,c.phone].join(' ').toLowerCase().indexOf(q) >= 0;
  });
  rows.sort(function(a,b){
    if (a.starred !== b.starred) return b.starred - a.starred;
    return displayName(a).localeCompare(displayName(b), 'zh-Hans-CN');
  });
  var html = '';
  for (var i = 0; i < rows.length; i++) {
    var c = rows[i];
    var tags = (c.tags || []).map(function(t){ return '<span class="tag">' + esc(t) + '</span>'; }).join('');
    html += '<div class="row" onclick="openDetail(' + c.id + ')">' + avatarHtml(c)
      + '<div class="info"><div class="name">' + esc(displayName(c))
      + (c.starred ? ' <span class="star">★</span>' : '') + '</div>'
      + '<div class="sub">' + tags + esc(subLine(c)) + '</div></div></div>';
  }
  document.getElementById('list').innerHTML = html || '<div class="meta" style="padding:30px;text-align:center">没有匹配的联系人</div>';
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function(m){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]; }); }

var CUR = null;
function openDetail(id) {
  CUR = ALL.find(function(c){ return c.id === id; });
  if (!CUR) return;
  var c = CUR;
  var region = [c.country, c.province, c.city].filter(Boolean).join(' · ');
  var tags = (c.tags || []).map(function(t, idx){
    return '<span class="chip">' + esc(t) + '<b onclick="removeTag(' + idx + ')">✕</b></span>';
  }).join('');
  document.getElementById('detailBody').innerHTML =
    '<div class="card"><div class="profile-top">' + avatarHtml(c, true)
    + '<h2>' + esc(displayName(c)) + '</h2>'
    + (c.nickname && c.remark ? '<div class="sub">昵称: ' + esc(c.nickname) + '</div>' : '') + '</div></div>'

    + (c.phone ? '<div class="card"><div class="frow"><label>手机号</label><div class="val">' + esc(c.phone)
      + '</div><button class="mini" onclick="copyField(\\'phone\\')">复制</button></div></div>'
      + '<div class="actions"><a class="btn" style="text-align:center;text-decoration:none" href="tel:' + esc(c.phone) + '">📞 打电话</a>'
      + '<a class="btn" style="text-align:center;text-decoration:none;background:#34c759" href="sms:' + esc(c.phone) + '">💬 发短信</a></div>' : '')

    + '<div class="card">'
    + (c.wechat_id ? frow('微信号', 'wechat_id') : '')
    + frow('wxid', 'wxid')
    + (region ? frowText('地区', region) : '')
    + (c.signature ? frowText('签名', c.signature) : '')
    + (c.description ? frowText('描述', c.description) : '')
    + '</div>'

    + '<div class="sect">备注（微信同步字段，改动会保存在本应用）</div>'
    + '<div class="card"><div class="frow"><input id="editRemark" style="flex:1;border:0;outline:none;font-size:15px" value="' + esc(c.remark) + '" placeholder="备注名"></div>'
    + '<div class="inputline" style="padding-top:0"><button class="btn" onclick="saveField(\\'remark\\')">保存备注</button>'
    + '<button class="btn gray" onclick="saveField(\\'star\\')">' + (c.starred ? '取消星标' : '加星标') + '</button></div></div>'

    + '<div class="sect">标签</div>'
    + '<div class="card"><div style="padding:12px 16px 2px">' + (tags || '<span class="sub" style="font-size:13px">暂无标签</span>') + '</div>'
    + '<div class="inputline"><input id="tagInput" placeholder="新标签"><button class="btn" onclick="addTag()">添加</button></div></div>'

    + '<div class="sect">笔记</div>'
    + '<div class="card"><textarea id="editNotes" placeholder="写点什么…（见面印象、怎么认识的等）">' + esc(c.notes || '') + '</textarea>'
    + '<div class="savehint" id="notesHint"></div>'
    + '<div class="inputline" style="padding-top:0"><button class="btn" onclick="saveField(\\'notes\\')">保存笔记</button></div></div>'

    + '<div class="actions"><button class="btn" style="background:#ff3b30" onclick="delContact()">删除此联系人（仅本应用）</button></div>'
    + '<div style="height:30px"></div>';
  document.getElementById('detail').classList.add('open');
  window.scrollTo(0,0);
}
function frow(label, field) {
  var val = CUR ? CUR[field] : '';
  return '<div class="frow"><label>' + label + '</label><div class="val">' + esc(val)
    + '</div><button class="mini" onclick="copyField(\\'' + field + '\\')">复制</button></div>';
}
function frowText(label, val) {
  return '<div class="frow"><label>' + label + '</label><div class="val">' + esc(val) + '</div></div>';
}
function closeDetail() { document.getElementById('detail').classList.remove('open'); CUR = null; }

function copyField(field) { if (CUR) copyText(String(CUR[field] == null ? '' : CUR[field])); }
function delContact() {
  if (!CUR) return;
  if (!confirm('确定删除「' + displayName(CUR) + '」吗？\\n只删除本应用的记录，不影响你的微信。')) return;
  api('/api/contacts/' + CUR.id, {method:'DELETE'}).then(function(){
    closeDetail(); load();
  }).catch(function(e){ if(e.message!=='unauthorized') alert('删除失败: '+e.message); });
}

function saveField(kind) {
  if (!CUR) return;
  var body = {};
  if (kind === 'remark') body.remark = document.getElementById('editRemark').value.trim();
  if (kind === 'notes') body.notes = document.getElementById('editNotes').value;
  if (kind === 'star') body.starred = !CUR.starred;
  api('/api/contacts/' + CUR.id, {method:'PATCH', body: JSON.stringify(body)}).then(function(){
    if (body.starred !== undefined) CUR.starred = body.starred;
    if (body.remark !== undefined) CUR.remark = body.remark;
    if (body.notes !== undefined) { CUR.notes = body.notes; document.getElementById('notesHint').textContent = '已保存 ✓'; }
    load(); openDetail(CUR.id);
  }).catch(function(e){ if(e.message!=='unauthorized') alert('保存失败: '+e.message); });
}
function addTag() {
  var v = document.getElementById('tagInput').value.trim();
  if (!v || !CUR) return;
  var tags = (CUR.tags || []).slice();
  if (tags.indexOf(v) < 0) tags.push(v);
  api('/api/contacts/' + CUR.id, {method:'PATCH', body: JSON.stringify({tags: tags})}).then(function(){
    CUR.tags = tags; load(); openDetail(CUR.id);
  });
}
function removeTag(idx) {
  if (!CUR) return;
  var tags = (CUR.tags || []).filter(function(_, i){ return i !== idx; });
  api('/api/contacts/' + CUR.id, {method:'PATCH', body: JSON.stringify({tags: tags})}).then(function(){
    CUR.tags = tags; load(); openDetail(CUR.id);
  });
}
function copyText(t) {
  if (navigator.clipboard) navigator.clipboard.writeText(t).then(function(){}, function(){});
  else { var i = document.createElement('input'); i.value = t; document.body.appendChild(i); i.select(); document.execCommand('copy'); i.remove(); }
}

if (PIN) showMain(); else showLogin();
</script>
</body>
</html>`;
