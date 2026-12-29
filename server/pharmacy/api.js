import { tehranNow } from '../finance/lib/time.js';
import { isValidIso } from '../util.js';
// Cloudflare Worker API  →  /api/*      (D1 binding name: DB)
// Generic document store: every record is a "doc" {c: collection, id, d: JSON}.
// The server only authenticates, checks permissions and stores docs;
// all calculations (reports, search, totals) happen on the device.

const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
const rnd = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), {
  status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });

async function pbk(pw, saltHex) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: 100000 }, k, 256));
}
const same = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };

const OWN = { att: 'u', lv: 'u', rp: 'u', sh: 'u', pr: 'u', pm: 'u', pmr: 'u', nt: 'to', tk: 'to' };   // owner field per collection
const MAXD = 200000;                                                                 // max JSON size of one doc

export async function handle({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  const DB = env.DB;
  if (!DB) return json({ err: 'no-db' }, 500);
  if (request.headers.get('x-req') !== '1') return json({ err: 'bad-request' }, 400);   // basic CSRF guard
  try {
    if (path === 'login' && request.method === 'POST') return await login(request, DB, url);
    const me = await auth(request, DB);
    if (!me) return json({ err: 'auth' }, 401);
    if (path === 'me') return json({ me, users: await users(DB) });
    if (path === 'logout') return await logout(request, DB, url);
    if (path === 'sync') return json(await sync(url, me, DB));
    if (path === 'push' && request.method === 'POST') return await push(request, me, DB);
    if (path === 'user' && request.method === 'POST') return await userAdmin(request, me, DB);
    if (path === 'pw' && request.method === 'POST') return await changePw(request, me, DB);
    if (path === 'file' && request.method === 'POST') return await fileUp(request, me, DB);
    if (path === 'file' && request.method === 'GET') return await fileGet(url, me, DB);
    return json({ err: 'not-found' }, 404);
  } catch (e) {
    return json({ err: 'server', msg: String(e && e.message || e) }, 500);
  }
}

const users = async DB => (await DB.prepare('SELECT id,name,role FROM users WHERE active=1 ORDER BY role,name').all()).results;
const cookieOf = (req, n) => ((req.headers.get('cookie') || '').split(/;\s*/).find(x => x.startsWith(n + '=')) || '').slice(n.length + 1);
const cfgOf = async (DB, id) => {
  const r = await DB.prepare("SELECT d FROM docs WHERE c='cfg' AND id=?1 AND del=0").bind(id).first();
  const d = r ? JSON.parse(r.d) : {};
  return { perm: {}, zn: [], ...d };
};

export async function auth(req, DB) {
  const t = cookieOf(req, 'sid'); if (!t) return null;
  const r = await DB.prepare('SELECT u.id,u.name,u.role FROM sessions s JOIN users u ON u.id=s.uid WHERE s.th=?1 AND s.exp>?2 AND u.active=1')
    .bind(await sha(t), Date.now()).first();
  return r || null;
}

async function login(req, DB, url) {
  const b = await req.json().catch(() => ({}));
  const u = String(b.u || '').toLowerCase().slice(0, 40), p = String(b.p || '').slice(0, 200);
  const k = u + '|' + (req.headers.get('cf-connecting-ip') || 'x'), now = Date.now();
  const f = await DB.prepare('SELECT n,t FROM fails WHERE k=?1').bind(k).first();
  if (f && f.n >= 8 && now - f.t < 15 * 60 * 1000) return json({ err: 'locked' }, 429);
  const row = await DB.prepare('SELECT id,name,role,salt,hash FROM users WHERE id=?1 AND active=1').bind(u).first();
  const ok = row && same(await pbk(p, row.salt), row.hash);
  if (!ok) {
    await DB.prepare('INSERT INTO fails(k,n,t) VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN ?2-t>900000 THEN 1 ELSE n+1 END,t=?2').bind(k, now).run();
    return json({ err: 'bad-login' }, 401);
  }
  await DB.prepare('DELETE FROM fails WHERE k=?1').bind(k).run();
  await DB.prepare('DELETE FROM sessions WHERE exp<?1').bind(now).run();
  const tok = rnd(32);
  await DB.prepare('INSERT INTO sessions(th,uid,exp) VALUES(?1,?2,?3)').bind(await sha(tok), row.id, now + 30 * 864e5).run();
  const sec = url.protocol === 'https:' ? '; Secure' : '';
  return json({ me: { id: row.id, name: row.name, role: row.role } }, 200,
    { 'set-cookie': `sid=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${30 * 86400}${sec}` });
}

async function logout(req, DB, url) {
  const t = cookieOf(req, 'sid');
  if (t) await DB.prepare('DELETE FROM sessions WHERE th=?1').bind(await sha(t)).run();
  return json({ ok: 1 }, 200, { 'set-cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
}

// ---- reading: only documents the user is allowed to see, changed since a timestamp
async function sync(url, me, DB) {
  const since = +url.searchParams.get('since') || 0, LIM = 500;
  let sql = 'SELECT c,id,d,ts,del FROM docs WHERE ts>=?1', args = [since];
  if (me.role !== 'admin') {
    const cf = await cfgOf(DB, me.id), zs = cf.zn || [];
    const extra = (cf.hd ? " OR c='sh' OR c='tk'" : '') + ((cf.perm || {}).vr ? " OR c='rp'" : '') + ((cf.tb || cf.hd) ? " OR c='ex'" : '') + (cf.wm ? " OR c='od'" : '');   // مسئول تبادل همه‌ی اقلام تاریخ نزدیک را می‌بیند
    const zp = zs.length ? zs.map((_, i) => '?' + (3 + i)).join(',') : '-1';
    sql += ` AND ( c='inv'
      OR (c='cfg' AND (id=?2 OR id='site'))
      OR (c IN ('att','lv','rp','sh','pr','pm','pmr','nt','tk') AND owner=?2)
      OR (c='ex' AND json_extract(d,'$.z') IN (${zp})) ${extra} )`;
    args.push(me.id, ...zs.map(Number));
  }
  const base = sql, baseArgs = [...args];
  sql += ' ORDER BY ts,c,id LIMIT ' + LIM;
  const rows = (await DB.prepare(sql).bind(...args).all()).results;
  if (rows.length === LIM) {                                  // اسناد هم‌زمان (همان ts) نباید بین دو صفحه نصف شوند؛ وگرنه کلاینت (since = cursor+1) بعضی را هرگز نمی‌بیند
    const last = rows[LIM - 1], n = baseArgs.length;
    const tail = (await DB.prepare(base + ` AND ts=?${n + 1} AND (c>?${n + 2} OR (c=?${n + 2} AND id>?${n + 3})) ORDER BY c,id`).bind(...baseArgs, last.ts, last.c, last.id).all()).results;
    rows.push(...tail);
  }
  return {
    docs: rows.map(x => ({ c: x.c, id: x.id, d: JSON.parse(x.d), ts: x.ts, del: x.del })),
    more: rows.length >= LIM, cursor: rows.length ? rows[rows.length - 1].ts : since,
    users: await users(DB), now: Date.now(),
  };
}

// ---- writing: permission rules for non-admin users
async function canWrite(me, cf, c, id, d, old, del, exists, DB) {
  const p = cf.perm || {};
  switch (c) {
    case 'att': return d.u === me.id && p.att && (!old || old.u === me.id) && !del;
    case 'lv': return d.u === me.id && p.lv && (!old || (old.u === me.id && old.st === 'p')) && d.st === 'p';
    case 'rp': return d.u === me.id && p.rp && id === me.id + '_' + d.day && !del && (!old || old.day >= tehranNow(new Date()).date);   // ویرایش گزارش روزهای قبل فقط با مدیر
    case 'sh':                                   // the head of shift may classify other people's shortages (status only)
      if (old && cf.hd && old.u !== me.id) return d.u === old.u && d.n === old.n && !del;
      return d.u === me.id && (p.sh || cf.hd) && (!old || old.u === me.id);
    case 'pr': return d.u === me.id && !old && !exists && !del;
    case 'pm': {
      if (old || exists || del) return false;
      if (d.u !== me.id || d.from !== me.id) return false;
      const keys = Object.keys(d), K = ['u', 'from', 't', 'r'];
      if (!keys.every(k => K.includes(k))) return false;
      if (typeof d.t !== 'string' || !d.t.trim() || d.t.length > 2000) return false;
      if (d.r !== undefined && (typeof d.r !== 'string' || !d.r.trim() || d.r.length > 90)) return false;
      return true;
    }
    case 'pmr': {
      if (del) return false;
      if (id !== 's_' + me.id || d.u !== me.id) return false;
      const keys = Object.keys(d), K = ['u', 'at'];
      if (!keys.every(k => K.includes(k))) return false;
      return typeof d.at === 'number' && Number.isFinite(d.at) && d.at >= 0;
    }
    case 'nt': return old ? (old.to === me.id && d.to === old.to && d.t === old.t && !del) : !del;
    case 'tk': {
      if (d.to === me.id && (!exists || (old && old.to === me.id)) && !del) return true;
      if (!cf.hd || exists || old || del || d.to === me.id) return false;
      const keys = Object.keys(d), K = ['t', 'msg', 'to', 'd', 'rep', 'st'];
      if (!keys.every(k => K.includes(k))) return false;
      if (d.rep !== 'once' || d.st !== 'open') return false;
      if (typeof d.t !== 'string' || !d.t.trim()) return false;
      if (d.msg !== null && typeof d.msg !== 'string') return false;
      if (typeof d.to !== 'string' || !d.to || d.to.length > 64) return false;
      const target = await DB.prepare('SELECT id FROM users WHERE id=?1 AND active=1').bind(d.to).first();
      if (!target) return false;
      return isValidIso(d.d);
    }
    case 'ex':                                   // هر پرسنلِ همان ناحیه می‌تواند وضعیت/تعداد/تیک را به‌روز کند؛ حذف فقط ثبت‌کننده
      if (cf.hd && old && d.n === old.n && d.z === old.z && !del) return true;      // مسئول شیفت: تأیید/رد «امحا شده» در همه‌ی ناحیه‌ها
      if (!(cf.zn || []).includes(d.z)) return false;
      return old ? (old.z === d.z && d.n === old.n && d.u === old.u && (!del || old.u === me.id)) : d.u === me.id;
    case 'lg': return !old && !del;
    default: return false;                       // cfg, inv: admin only
  }
}

async function push(req, me, DB) {
  const b = await req.json().catch(() => ({}));
  const docs = b.docs;
  if (!Array.isArray(docs) || docs.length > 40) return json({ err: 'size' }, 400);
  const cf = me.role === 'admin' ? null : await cfgOf(DB, me.id);
  const now = Date.now(), ok = [], bad = [], st = [];
  let i = 0;
  for (const x of docs) {
    const { c, id, d, del } = x || {};
    if (typeof c !== 'string' || typeof id !== 'string' || id.length > 90 || !/^[a-z]{2,4}$/.test(c)) { bad.push({ c, id, why: 'format' }); continue; }
    const js = JSON.stringify(d || {});
    if (js.length > MAXD) { bad.push({ c, id, why: 'size' }); continue; }
    const old = await DB.prepare('SELECT d,del FROM docs WHERE c=?1 AND id=?2').bind(c, id).first();
    const od = old && !old.del ? JSON.parse(old.d) : null;
    if (me.role !== 'admin' && !(await canWrite(me, cf, c, id, d || {}, od, !!del, !!old, DB))) { bad.push({ c, id, why: 'denied' }); continue; }
    const f = OWN[c], owner = String((f && ((d || {})[f] || (od && od[f]))) || '');
    st.push(DB.prepare('INSERT INTO docs(c,id,owner,d,ts,del) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(c,id) DO UPDATE SET owner=?3,d=?4,ts=?5,del=?6')
      .bind(c, id, owner, js, now + i++, del ? 1 : 0));
    ok.push({ c, id });
  }
  if (st.length) await DB.batch(st);
  return json({ ok, bad, now: now + i });
}

// ---- admin: create / update users, reset passwords, deactivate
async function userAdmin(req, me, DB) {
  if (me.role !== 'admin') return json({ err: 'denied' }, 403);
  const b = await req.json().catch(() => ({}));
  const id = String(b.id || '').toLowerCase();
  if (!/^[a-z0-9_]{2,30}$/.test(id)) return json({ err: 'bad-id' }, 400);
  const ex = await DB.prepare('SELECT id FROM users WHERE id=?1').bind(id).first();
  if (!ex) {
    if (!b.name || String(b.password || '').length < 8) return json({ err: 'need-name-and-8-char-password' }, 400);
    const salt = rnd(16);
    await DB.prepare('INSERT INTO users(id,name,role,salt,hash,active) VALUES(?1,?2,?3,?4,?5,1)')
      .bind(id, String(b.name).slice(0, 60), b.role === 'admin' ? 'admin' : 'staff', salt, await pbk(String(b.password), salt)).run();
    const cfg = { perm: { att: 1, lv: 1, rp: 1, ex: 1, sh: 1 }, quota: 26, usedBase: 0, zn: [], hd: 0 };
    await DB.prepare("INSERT OR IGNORE INTO docs(c,id,owner,d,ts,del) VALUES('cfg',?1,'',?2,?3,0)").bind(id, JSON.stringify(cfg), Date.now()).run();
    return json({ ok: 1, created: 1 });
  }
  if (b.password !== undefined) {
    if (String(b.password).length < 8) return json({ err: 'short-password' }, 400);
    const salt = rnd(16);
    await DB.prepare('UPDATE users SET salt=?2,hash=?3 WHERE id=?1').bind(id, salt, await pbk(String(b.password), salt)).run();
    await DB.prepare('DELETE FROM sessions WHERE uid=?1').bind(id).run();
  }
  if (b.name) await DB.prepare('UPDATE users SET name=?2 WHERE id=?1').bind(id, String(b.name).slice(0, 60)).run();
  if (b.active !== undefined && id !== me.id) {
    await DB.prepare('UPDATE users SET active=?2 WHERE id=?1').bind(id, b.active ? 1 : 0).run();
    if (!b.active) await DB.prepare('DELETE FROM sessions WHERE uid=?1').bind(id).run();
  }
  return json({ ok: 1 });
}

async function changePw(req, me, DB) {
  const b = await req.json().catch(() => ({}));
  const row = await DB.prepare('SELECT salt,hash FROM users WHERE id=?1').bind(me.id).first();
  if (!row || !same(await pbk(String(b.old || ''), row.salt), row.hash)) return json({ err: 'bad-old' }, 400);
  if (String(b.new || '').length < 8) return json({ err: 'short-password' }, 400);
  const salt = rnd(16);
  await DB.prepare('UPDATE users SET salt=?2,hash=?3 WHERE id=?1').bind(me.id, salt, await pbk(String(b.new), salt)).run();
  return json({ ok: 1 });
}

// ---- files attached to nightly reports (kept in D1 as base64 text; the device compresses images first)
const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
async function fileUp(req, me, DB) {
  const cf = me.role === 'admin' ? { perm: { rp: 1 } } : await cfgOf(DB, me.id);
  if (!(cf.perm || {}).rp) return json({ err: 'denied' }, 403);
  const b = await req.json().catch(() => ({}));
  const data = String(b.data || ''), type = String(b.type || ''), name = String(b.name || 'file').slice(0, 120);
  if (!MIMES.has(type)) return json({ err: 'type' }, 400);
  if (!data || data.length > 1100000 || !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 2000))) return json({ err: 'size' }, 400);
  const id = rnd(12), size = Math.round(data.length * 3 / 4);
  await DB.prepare('INSERT INTO files(id,owner,name,type,size,data,ts) VALUES(?1,?2,?3,?4,?5,?6,?7)').bind(id, me.id, name, type, size, data, Date.now()).run();
  return json({ id, name, type, size });
}
async function fileGet(url, me, DB) {
  const id = String(url.searchParams.get('id') || '');
  const f = await DB.prepare('SELECT owner,name,type,size,data FROM files WHERE id=?1').bind(id).first();
  if (!f) return json({ err: 'not-found' }, 404);
  if (me.role !== 'admin' && f.owner !== me.id && !(await cfgOf(DB, me.id)).perm.vr) return json({ err: 'denied' }, 403);
  return json({ name: f.name, type: f.type, size: f.size, data: f.data });
}
