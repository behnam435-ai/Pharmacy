'use strict';
/* ============ helpers ============ */
const V = {}, F = {};                               // V: screens, F: event handlers
const $ = i => document.getElementById(i);
const fa = s => String(s).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const en = s => String(s == null ? '' : s).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const num = v => +en(v).replace(/[,٬،\s]/g, '') || 0;
const e = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mf = n => fa(Math.round(n).toLocaleString('en'));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
const DAY = 864e5;

/* ---- dates: stored as ISO yyyy-mm-dd (Gregorian); shown in the Persian calendar ---- */
const iso = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const today = () => iso(Date.now());
const dt = s => new Date(s + 'T12:00:00');
const addD = (s, n) => iso(dt(s).getTime() + n * DAY);
const dnum = s => Math.round(dt(s).getTime() / DAY);
const PF = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long' });
const PW = new Intl.DateTimeFormat('fa-IR', { weekday: 'long' });
const PN = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric' });
const PM = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', year: 'numeric' });
const fd = s => PF.format(dt(s));
const fw = s => PW.format(dt(s));
const jp = s => { const o = {}; PN.formatToParts(dt(s)).forEach(p => { if (p.type !== 'literal') o[p.type] = +p.value; }); return o; };
const tm = ms => new Date(ms).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
const dtm = ms => fd(iso(ms)) + ' ' + tm(ms);
function jmonth(off) {                                // Persian-calendar month grid, off = months from now
  let s = today(), p = jp(s);
  s = addD(s, -(p.day - 1));
  for (let i = 0; i < Math.abs(off); i++) { s = addD(s, off > 0 ? 35 : -1); p = jp(s); s = addD(s, -(p.day - 1)); }
  let len = 0; const m = jp(s).month;
  while (jp(addD(s, len)).month === m) len++;
  return { first: s, len, name: PM.format(dt(s)), pad: (dt(s).getDay() + 1) % 7 };
}
const dayOpts = (n = 60, sel) => Array.from({ length: n }, (_, i) => { const d = addD(today(), i); return `<option value="${d}"${d === sel ? ' selected' : ''}>${fd(d)} (${fw(d)})</option>`; }).join('');
const hav = (a, b, c, d) => { const R = 6371000, r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r, h = Math.sin(x / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(y / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

/* ---- icons (inline SVG) and card header helper ---- */
const ICON = { cl: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', cal: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>', rep: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>', hr: '<path d="M7 3h10M7 21h10M8 3v3l4 4 4-4V3M8 21v-3l4-4 4 4v3"/>', wn: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>', ok: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>', home: '<path d="M4 11l8-7 8 7v9H4z"/>', wal: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M16 15h2"/>', clip: '<path d="M20 12l-8 8a5 5 0 01-7-7l9-9a3.5 3.5 0 015 5l-9 9a2 2 0 01-3-3l8-8"/>', usr: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 15-5 16 0"/>', bell: '<path d="M6 9a6 6 0 0112 0c0 6 2 7 2 7H4s2-1 2-7M10 19a2 2 0 004 0"/>', cross: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-4 3.2-6 6.5-6s5.9 2 6.5 6M16 4.8a3.5 3.5 0 010 6.4M18 14.2c2 .6 3.3 2.4 3.5 5.8"/>', box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>', chev: '<path d="M15 6l-6 6 6 6"/>', back: '<path d="M9 6l6 6-6 6"/>', bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>', bars: '<path d="M5 20V10M12 20V4M19 20v-7"/>', plus: '<path d="M12 5v14M5 12h14"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>' };
const TICON = { home: 'home', att: 'cl', lv: 'cal', rp: 'rep', ex: 'hr', sh: 'wn', arp: 'rep', nt: 'bell', dash: 'home', tk: 'ok', ord: 'wn', aex: 'hr', usr: 'gear', fin: 'wal', inf: 'bars' };
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k] || ''}</svg>`;
const ct = (c, i, t, x = '') => `<b class="t"><span class="ico" style="--c:var(--${c})">${svg(i)}</span>${t}${x ? `<span style="margin-right:auto">${x}</span>` : ''}</b>`;

/* ---- event delegation (no inline handlers: strict CSP) ---- */
const at = (k, f, a) => ` data-${k}="${f}" data-a="${e(JSON.stringify(a))}"`;
const ck = (f, ...a) => at('c', f, a), ch = (f, ...a) => at('ch', f, a), ip = (f, ...a) => at('in', f, a);
document.addEventListener('click', ev => { const t = ev.target.closest('[data-c]'); if (t && !t.disabled) F[t.dataset.c](...JSON.parse(t.dataset.a || '[]')); });
document.addEventListener('change', ev => { const t = ev.target.closest('[data-ch]'); if (t) F[t.dataset.ch](t.type === 'checkbox' ? t.checked : t.value, ...JSON.parse(t.dataset.a || '[]'), t); });
document.addEventListener('input', ev => { const t = ev.target.closest('[data-in]'); if (t) F[t.dataset.in](t.value, ...JSON.parse(t.dataset.a || '[]'), t); });
document.addEventListener('keydown', ev => {
  if (ev.key === 'Enter' && ev.target.id === 'lp') F.login();
  if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && ev.target.id === 'chm' && F.chSend) { ev.preventDefault(); F.chSend(); }
});

function toast(t) { const d = document.createElement('div'); d.className = 'ts'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 4000); }

/* ============ local storage (IndexedDB) ============ */
const idb = new Promise(ok => { try { const r = indexedDB.open('pharm', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch (_) { ok(null); } });
const kv = async (m, k, v) => {                         // r=read w=write d=delete a=all c=clear
  const db = await idb; if (!db) return;
  return new Promise(ok => {
    const s = db.transaction('kv', m === 'r' || m === 'a' ? 'readonly' : 'readwrite').objectStore('kv');
    const q = m === 'r' ? s.get(k) : m === 'w' ? s.put(v, k) : m === 'a' ? s.getAll() : m === 'c' ? s.clear() : s.delete(k);
    q.onsuccess = () => ok(q.result); q.onerror = () => ok();
  });
};

/* ============ data layer: a local copy of every document the user may see ============ */
let ME = null, USERS = [], CUR = 0, D = {}, S = { tab: 'home', zone: 1, q: '', pick: '', rs: [] }, TIMER = 0, busy = 0, tmr = 0, ONLINE = new Set(), ONKEY = '';
const clean = d => { const o = { ...d }; delete o.id; delete o._ts; return o; };
const A = c => [...(D[c] || new Map()).values()].filter(x => !x.del).map(x => ({ ...x.d, id: x.id, _ts: x.ts }));
const G = (c, id) => { const x = (D[c] || new Map()).get(id); return x && !x.del ? { ...x.d, id } : null; };
const put = (c, id, d) => { const doc = { c, id, d: clean(d), ts: Date.now(), dirty: 1 }; (D[c] || (D[c] = new Map())).set(id, doc); kv('w', c + '/' + id, doc); sched(); };
const upd = (c, id, p) => put(c, id, { ...(G(c, id) || {}), ...p });
const rm = (c, id) => { const x = (D[c] || new Map()).get(id); if (!x) return; x.del = 1; x.dirty = 1; kv('w', c + '/' + id, x); sched(); };
const CF = () => G('cfg', ME && ME.id) || { perm: {}, zn: [], quota: 0 };
const SITE = () => G('cfg', 'site') || {};
const ADM = () => [...new Set([...USERS.filter(u => u.role === 'admin').map(u => u.id), ...(SITE().rcv || [])])];
const UN = id => (USERS.find(u => u.id === id) || { name: id }).name;
const nf = (to, t) => (to === 'admin' ? ADM() : [to]).forEach(x => x !== (ME && ME.id) && put('nt', uid(), { to: x, t, r: 0, w: Date.now() }));
const lg = t => put('lg', uid(), { t, w: Date.now(), u: ME.id });
const isDirty = (c, id) => !!((D[c] || new Map()).get(id) || {}).dirty;            // هنوز به سرور نرسیده
const pend = cs => Object.entries(D).filter(([c]) => cs.includes(c)).flatMap(([, m]) => [...m.values()]).filter(x => x.dirty).length;
const onl = id => ONLINE.has(id) ? '<span class="on" title="آنلاین"></span>' : '';  // نشان سبز آنلاین (فقط برای مدیر می‌آید)
const nrm = s => String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
const headId = () => { const u = USERS.find(x => (G('cfg', x.id) || {}).hd); return u && u.id; };

async function api(p, b, _u, ms) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null, tm = ctl && setTimeout(() => ctl.abort(), ms || 30000);   // درخواست گیرکرده تا ابد منتظر نمی‌ماند
  let r;
  try { r = await fetch('/api/' + p, { method: b ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-req': '1' }, body: b ? JSON.stringify(b) : undefined, credentials: 'same-origin', signal: ctl ? ctl.signal : undefined }); }
  catch (e) { throw { err: e && e.name === 'AbortError' ? 'timeout' : 'network' }; }
  finally { if (tm) clearTimeout(tm); }
  if (r.status === 401 && p !== 'login') { await F.out(true); throw { err: 'auth' }; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw j;
  return j;
}
const sched = () => { clearTimeout(tmr); tmr = setTimeout(flush, 400); };
async function flush() {
  if (busy || !ME || !navigator.onLine) return;
  const dirty = Object.values(D).flatMap(m => [...m.values()]).filter(x => x.dirty);
  if (!dirty.length) return;
  busy = 1; let resync = 0;
  try {
    for (let i = 0; i < dirty.length; i += 20) {
      const part = dirty.slice(i, i + 20);
      const r = await api('push', { docs: part.map(x => ({ c: x.c, id: x.id, d: x.d, del: x.del ? 1 : 0 })) });
      const bad = new Map((r.bad || []).map(b => [b.c + '/' + b.id, b.why]));
      for (const x of part) {
        const k = x.c + '/' + x.id;
        if (bad.has(k)) { toast('این تغییر پذیرفته نشد: ' + bad.get(k)); D[x.c].delete(x.id); kv('d', k); resync = 1; }
        else if (x.del) { D[x.c].delete(x.id); kv('d', k); }
        else { x.dirty = 0; x.ts = r.now; kv('w', k, x); }
      }
    }
  } catch (_) { /* offline or server error: stays queued and is retried */ }
  busy = 0; if (resync) { CUR = 0; await pull(); } render(true);   // a refused change: reload the server's version
}
async function pull() {
  if (!ME || !navigator.onLine) return;
  try {
    let since = Math.max(0, CUR - 5000), first = !CUR, changed = 0;
    for (;;) {
      const r = await api('sync?since=' + since);
      USERS = r.users; let inv = 0;
      if (r.online) { const k = r.online.join(); if (k !== ONKEY) { ONKEY = k; ONLINE = new Set(r.online); changed++; } }
      for (const x of r.docs) {
        const m = D[x.c] || (D[x.c] = new Map()), o = m.get(x.id), k = x.c + '/' + x.id;
        if (o && o.dirty) continue;
        if (!o || o.ts !== x.ts) changed++;
        if (x.c === 'inv' || (x.c === 'cfg' && x.id === 'site')) inv = 1;
        if (x.del) { m.delete(x.id); kv('d', k); continue; }
        const doc = { c: x.c, id: x.id, d: x.d, ts: x.ts }; m.set(x.id, doc); kv('w', k, doc);
        if (x.c === 'nt' && !first && !o && x.d.to === ME.id && !x.d.r) notify(x.d.t);
      }
      if (inv) buildInv();
      CUR = Math.max(CUR, r.cursor);
      if (!r.more) break;
      since = r.cursor + 1;
    }
    if (ME && S.tab === 'chat') {
      const cu = ME.role === 'admin' ? S.chu : ME.id;
      if (cu) chMark(cu);
    }
    kv('w', 'meta', { me: ME, users: USERS, cur: CUR });
    if (changed) render(true);
  } catch (_) { /* offline */ }
}
function notify(t) {
  toast(t);
  try { if (window.Notification && Notification.permission === 'granted' && document.hidden) new Notification('داروخانه من', { body: t, icon: '/icons/icon-192.png' }); } catch (_) { }
}

/* ============ session ============ */
async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });
  const meta = await kv('r', 'meta');
  if (meta && meta.me) {
    ME = meta.me; USERS = meta.users || []; CUR = meta.cur || 0;
    (await kv('a') || []).filter(x => x && x.c).forEach(x => (D[x.c] || (D[x.c] = new Map())).set(x.id, x));
    buildInv(); S.tab = ME.role === 'admin' ? 'dash' : 'home'; render();
    if (navigator.onLine) { try { await api('me'); } catch (er) { if (er && er.err === 'auth') return; } }
    runSync();
  } else render();
}
function runSync() {
  clearInterval(TIMER);
  flush(); pull(); prefetch(); pushSub(false).catch(() => { });      // اگر قبلاً اجازه داده شده، اشتراک بی‌صدا تازه می‌شود
  TIMER = setInterval(() => { if (!document.hidden) { flush(); pull(); } }, 45000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && ME) { flush(); pull(); } });
window.addEventListener('online', () => { if (ME) { flush(); pull(); } });

F.login = async () => {
  try {
    const r = await api('login', { u: $('lu').value.trim().toLowerCase(), p: $('lp').value });
    ME = r.me; D = {}; CUR = 0; await kv('c'); await kv('w', 'meta', { me: ME, users: [], cur: 0 });
    S = { tab: ME.role === 'admin' ? 'dash' : 'home', zone: 1, q: '', pick: '', rs: [] };
    render(); runSync();
  } catch (er) {
    const x = $('le'); x.style.display = 'inline-block';
    x.textContent = er && er.err === 'locked' ? 'تلاش‌های ناموفق زیاد بود؛ چند دقیقه بعد دوباره امتحان کنید' : 'نام کاربری یا رمز عبور اشتباه است';
  }
};
F.out = async quiet => {
  clearInterval(TIMER);
  if (!quiet) {
    try { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) await api('wp/unsub', { endpoint: s.endpoint }); } catch (_) { }   // اعلان‌های این کاربر روی این دستگاه نماند
    try { await api('logout', {}); } catch (_) { }
  }
  ME = null; D = {}; USERS = []; CUR = 0; INV = []; ONLINE = new Set(); ONKEY = ''; await kv('c'); render();
};

/* ============ tabs: each tab file is downloaded in the background right after login ============ */
const TABF = { home: 'staff', att: 'staff', lv: 'staff', rp: 'staff', sh: 'staff', nt: 'staff', chat: 'chat', ex: 'expiry', aex: 'expiry', az: 'expiry', mrep: 'expiry', dash: 'admin', tk: 'admin', arp: 'admin', usr: 'admin', ord: 'admin', dat: 'admin', inf: 'expiry', dlv: 'admin', dlg: 'admin', dal: 'admin', dod: 'admin', dun: 'admin', dzn: 'admin' };
const PL = { att: 'حضور', lv: 'مرخصی', rp: 'گزارش', ex: 'تاریخ نزدیک', sh: 'کسری', vr: 'مشاهده گزارش‌ها' };
const TABK = { att: 'att', lv: 'lv', rp: 'rp', ex: 'ex', sh: 'sh', vr: 'arp' };
const READY = {}, LOADING = {};
function loadJS(f) {
  if (READY[f]) return Promise.resolve();
  return LOADING[f] || (LOADING[f] = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = '/tabs/' + f + '.js';
    s.onload = () => { READY[f] = 1; ok(); }; s.onerror = () => { delete LOADING[f]; no(); };
    document.head.appendChild(s);
  }));
}
function prefetch() {
  const urls = [...new Set(Object.values(TABF))].map(f => '/tabs/' + f + '.js'); if (ME.role === 'admin') urls.push('/xlsx-lite.js', '/fin/', '/fin/app.js', '/fin/style.css', '/fin/jalali.js', '/fin/order.js', '/fin/inventory.js', '/fin/xlsx-lite.js');
  (window.requestIdleCallback || (f => setTimeout(f, 1500)))(() => {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({ prefetch: urls });
    else urls.forEach(u => fetch(u).catch(() => 0));
  });
}
F.go = t => {
  if (t === 'lv') t = 'att';
  S.tab = t; S.q = ''; S.pick = ''; S.edit = 0;
  S.chr = null; S.chd = ''; S.chq = '';
  if (t !== 'chat') { S.chu = null; S.chsc = 0; }
  render(); window.scrollTo(0, 0);
};

/* انیمیشن نوار پایین: حباب و دایره‌ی سبز از تب قبلی تا تب جدید می‌لغزند (رندر هر بار نوار را از نو می‌سازد، پس مکان قبلی را نگه می‌داریم) */
function placeNav(root) {
  const n = root.querySelector && root.querySelector('nav');
  if (!n || typeof n.querySelector !== 'function' || !n.getBoundingClientRect) return;
  const b = n.querySelector('button.on'); n.classList.toggle('noact', !b); if (!b) return;
  const nr = n.getBoundingClientRect(), br = b.getBoundingClientRect(), x = br.left - nr.left + br.width / 2, from = S._nx;
  const bump = n.querySelector('.bump'), orb = n.querySelector('.orb'), at = v => { bump.style.transform = `translateX(${v - 44}px)`; orb.style.transform = `translateX(${v - 23}px)`; };
  const start = from != null ? from : x;          // نوار هر بار از نو ساخته می‌شود؛ پس همیشه از مکان قبلی شروع می‌کنیم تا فقط جابه‌جایی واقعی انیمیشن داشته باشد
  bump.style.transition = orb.style.transition = 'none'; at(start); void n.offsetWidth;
  bump.style.transition = orb.style.transition = '';
  if (Math.abs(start - x) > 1) n.classList.add('mv');
  at(x); S._nx = x;
}
/* انتخاب آزاد تاریخ شمسی (هر سال، هر ماه، هر روز؛ نه از فهرست ثابت) */
const JP = new Intl.DateTimeFormat('en-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const jparts = iso => { const o = {}; JP.formatToParts(new Date(iso + 'T12:00:00Z')).forEach(p => { if (p.type !== 'literal') o[p.type] = parseInt(p.value, 10); }); return [o.year, o.month, o.day]; };
function j2iso(y, m, d) {                                  // شمسی → میلادی با همان تقویم مرورگر؛ تاریخ نامعتبر (مثل ۳۱ مهر) null می‌شود
  if (!(y >= 1300 && y <= 1600 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const base = Date.UTC(y + 621, 2, 21) + ((m < 7 ? (m - 1) * 31 : 186 + (m - 7) * 30) + d - 1) * 864e5;
  for (const k of [0, -1, 1, -2, 2, -3, 3]) { const iso = new Date(base + k * 864e5).toISOString().slice(0, 10), p = jparts(iso); if (p[0] === y && p[1] === m && p[2] === d) return iso; }
  return null;
}
const JMN = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
/* چرخ‌دنده‌ی انتخاب تاریخ (مثل iPhone): ستون‌های اسکرول‌پذیر با snap؛ خروجی با دکمه‌ی «تأیید» */
function wheelUI(title, cols, onOk) {
  const H = 44, ov = document.createElement('div'), sh = document.createElement('div');
  ov.className = 'wov'; sh.className = 'wsh'; sh.setAttribute('role', 'dialog');
  sh.innerHTML = `<div class="r sp"><b>${title}</b><button class="s sm" data-x="1">بستن</button></div><div class="wcols"><i class="wband"></i></div><button class="addbtn wok">تأیید</button>`;
  const wrap = sh.querySelector('.wcols'), els = [];
  cols.forEach(col => { const d = document.createElement('div'); d.className = 'wlc'; d.innerHTML = col.items.map(([v, t]) => `<div class="wli">${t}</div>`).join(''); wrap.appendChild(d); els.push(d); });
  const close = () => { ov.remove(); sh.remove(); };
  ov.onclick = close; sh.querySelector('[data-x]').onclick = close;
  sh.querySelector('.wok').onclick = () => { const vals = els.map((d, i) => cols[i].items[Math.max(0, Math.min(cols[i].items.length - 1, Math.round(d.scrollTop / H)))][0]); close(); onOk(vals); };
  document.body.append(ov, sh);
  els.forEach((d, i) => { d.scrollTop = Math.max(0, cols[i].items.findIndex(x => String(x[0]) === String(cols[i].sel))) * H; });
}
const jdi = (id, iso, f, ...a) => { const p = jparts(iso || today()); return `<button class="wbtn" type="button"${ck('wOpen', iso || today(), f, ...a)}>${fa(p[2])} ${JMN[p[1] - 1]} ${fa(p[0])}</button>`; };   // دکمه‌ی تاریخ شمسی؛ با لمس چرخ باز می‌شود
F.wOpen = (iso, f, ...a) => {
  const p = jparts(iso || today());
  wheelUI('انتخاب تاریخ', [
    { items: Array.from({ length: 31 }, (_, i) => [i + 1, fa(i + 1)]), sel: p[2] },
    { items: JMN.map((n, i) => [i + 1, n]), sel: p[1] },
    { items: Array.from({ length: 30 }, (_, i) => [1400 + i, fa(1400 + i)]), sel: p[0] },     // تا ۱۴۲۹ = ۲۰۵۰ میلادی
  ], ([d, m, y]) => { let dd = +d, out = null; while (dd >= 1 && !(out = j2iso(+y, +m, dd))) dd--; if (out) F[f](out, ...a); });
};
const mwBtn = (y, m, f, ...a) => `<button class="wbtn" type="button"${ck('mwOpen', y, m, f, ...a)}><bdi dir="ltr">${y}/${String(m).padStart(2, '0')}</bdi></button>`;   // ماه/سال میلادی
F.mwOpen = (y, m, f, ...a) => wheelUI('انتخاب ماه و سال', [
  { items: Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1).padStart(2, '0')]), sel: m },
  { items: Array.from({ length: 27 }, (_, i) => [2024 + i, String(2024 + i)]), sel: y },       // تا ۲۰۵۰
], ([mm, yy]) => F[f](+yy, +mm, ...a));
/* موجودی/فروش/کمبود هر قلم از تحلیل موجودی بخش مالی (همان گروه‌بندی ژنریک + دوز + شکل دارویی)؛ برای مدیر و مسئول شیفت */
const xlTrim = s => String(s == null ? '' : s).replace(/ {2,}/g, ' ').replace(/^ +| +$/g, '');
function genericKey(raw) {
  const j = xlTrim(raw); if (j === '') return '';
  const k = j.lastIndexOf(')') + 1, l = k === 0 ? 0 : j.slice(0, k).lastIndexOf('(') + 1;
  let form = '';
  if (k !== 0 && l !== 0) { const rest = xlTrim(j.slice(k)); if (rest.startsWith('-')) form = xlTrim(rest.slice(1)); }
  return form === '' ? j : xlTrim(j.slice(0, l - 1)) + ' - ' + form;
}
let FIN = new Map(), FINST = 0, FINMISS = new Set(), FINNAMES = [];       // FINST: 0 شروع‌نشده، 1 در حال دریافت، 2 آماده، 3 ناموفق
async function loadFin(names) {
  if (names) FINNAMES = names;
  const need = [...new Set(FINNAMES.map(n => genericKey(n).toUpperCase()).filter(k => k && !FIN.has(k) && !FINMISS.has(k)))].slice(0, 300);
  if (FINST === 1 || (FINST === 2 && !need.length) || FINST === 3) return;
  if (!need.length) { FINST = 2; return; }
  FINST = 1;
  try {
    const d = (await api('fininfo', { keys: need }, undefined, 15000)).data;     // فقط قلم‌های همین کارت‌ها؛ با مهلت ۱۵ ثانیه
    if (!d || !d.meta) FINST = 4;
    else { for (const k of need) { if (d.items && d.items[k]) FIN.set(k, { stock: d.items[k][0], sales: d.items[k][1] }); else FINMISS.add(k); } FINST = 2; }
  } catch (_) { FINST = 3; }
  render(true);
}
F.finRetry = () => { FINST = 0; loadFin(); render(true); };
const finInfo = n => {
  const g = FIN.get(genericKey(n).toUpperCase());
  if (g) return `<small>موجودی فعلی: <b>${fa(g.stock)}</b> · فروش ۳ ماهه: <b>${fa(g.sales)}</b> · کمبود: <b>${fa(Math.max(0, g.sales - g.stock))}</b></small>`;
  if (FINST === 4) return '<small>فایل تحلیل موجودی در بخش مالی بارگذاری نشده است</small>';
  if (FINST === 3) return `<small>دریافت اطلاعات موجودی ناموفق بود (شبکه کند است). <button class="lnk" data-c="finRetry">تلاش دوباره</button></small>`;
  if (FINST === 2) return '<small>این قلم در فایل تحلیل موجودی نیست</small>';
  return '<small>در حال دریافت اطلاعات موجودی…</small>';
};
/* پیشرفت نواحی تاریخ نزدیک: دوره = هر ۱۴ روز از «شروع گردش». مخرج = اقلام فعال (بدون «تاریخ گذشته»/«اتمام»، با اقلام تازه)؛ صورت = اقلام بررسی‌شده در این دوره + اقلام تازه. دوره‌ی اول (همه تازه) ۱۰۰٪ است. */
const exPer = iso => { const s = SITE(); return s.rotStart ? Math.floor((dnum(iso || today()) - dnum(s.rotStart)) / 14) : 0; };
const tsIso = ts => iso(ts || Date.now());                       // تاریخ محلی (هم‌راستا با today/iso)
const exAdd = x => x.ap != null ? x.ap : exPer(tsIso(x._ts));           // دوره‌ی افزودن (اقلام قدیمی: دوره‌ی آخرین به‌روزرسانی)
const exRev = x => x.kp != null ? x.kp : (x.k ? exPer(tsIso(x._ts)) : -1);   // دوره‌ی آخرین مرور
const exActive = x => !x.st;
const zProg = z => {
  const P = exPer(), all = A('ex').filter(x => x.z === z), L = all.filter(exActive), R = L.filter(x => exAdd(x) === P || exRev(x) === P);
  return { P, n: L.length, d: R.length, p: L.length ? Math.round(R.length / L.length * 100) : 0, add: L.filter(x => exAdd(x) === P).length, exp: all.filter(x => x.st === 'exp' && x.stp === P).length, fin: all.filter(x => x.st === 'fin' && x.stp === P).length };
};
/* سفارش‌های ثبت‌شده (کارت جمع‌شونده): برای مدیر (با حذف) و مسئول انبار (فقط مشاهده) */
const isoOk = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && iso(dt(s)) === s ? s : '';   // فقط تاریخ میلادیِ واقعی
const odDay = o => isoOk(o.day) || (Number.isFinite(o._ts) ? isoOk(iso(o._ts)) : '');
const odCards = adm => {
  const L = A('od').sort((a, b) => b._ts - a._ts), open = S.odo || {};
  return L.map(o => `<div class="ac${open[o.id] ? ' open' : ''}"><button class="ah"${ck('odTog', o.id)}><span><b>${e(o.co)}</b><br><small>${odDay(o) ? fd(odDay(o)) : '—'} · مدت چک ${fa(o.days)} روز</small></span><span class="r"><span class="b">${fa(o.items.length)} قلم</span>${svg('chev')}</span></button>
  ${open[o.id] ? `<div class="ab">${o.items.map(i => `<div class="r sp" style="margin:6px 0"><span>${e(i.n)}${i.t ? `<br><small>${e(i.t)}</small>` : ''}${i.free ? '<br><small>ثبت دستی (در فهرست نبود)</small>' : ''}</span><b>${i.q ? fa(i.q) : '—'}</b></div>`).join('')}${adm ? `<button class="s sm"${ck('odDel', o.id)}>حذف سفارش</button>` : ''}</div>` : ''}</div>`).join('') || '<div class="c"><small>هنوز سفارشی ثبت نشده است</small></div>';
};
F.odTog = id => { S.odo = { ...(S.odo || {}), [id]: !(S.odo || {})[id] }; render(); };
F.odDel = id => { if (!confirm('این سفارش حذف شود؟')) return; rm('od', id); render(); };
const PAR = { dat: 'dash', dlv: 'dash', dlg: 'dash', dal: 'dash', dod: 'dash', dun: 'dash', dzn: 'dash', az: 'aex', mrep: 'aex', chat: 'arp' };
const TTL = { dash: 'داشبورد', tk: 'وظایف', ord: 'سفارش', arp: 'گزارش‌های شبانه', aex: 'تاریخ نزدیک', usr: 'تنظیمات', fin: 'مالی' };
function render(soft) {
  const a = document.activeElement;
  if (soft && a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;      // never wipe what the user is typing
  const root = $('app');
  if (!ME) { root.innerHTML = V.login(); return; }
  if (soft && S.tab === 'fin' && root.querySelector && root.querySelector('iframe.fin')) return;      // بخش مالی نباید با هر همگام‌سازی از اول بارگذاری شود
  const adm = ME.role === 'admin', cf = CF();
  const tabs = adm ? [['dash', 'داشبورد'], ['tk', 'وظایف'], ['ord', 'سفارش'], ['arp', 'گزارش‌ها'], ['aex', 'تاریخ نزدیک'], ['fin', 'مالی']]
    : [['home', 'خانه'], ...[...new Set(Object.keys(PL).filter(k => cf.perm && cf.perm[k]).map(k => k === 'lv' ? 'att' : k))].map(k => [TABK[k], PL[k]]), ...(cf.hd ? [['tk', 'وظایف']] : []), ...(cf.wm && !(cf.perm || {}).sh ? [['sh', 'کسری']] : []), ...(cf.tb ? [['inf', 'اطلاعات']] : [])];   // «مرخصی» داخل تب «حضور» ادغام شده
  const f = TABF[S.tab];
  if (f && !READY[f]) { root.innerHTML = '<div class="c">در حال بارگذاری…</div>'; loadJS(f).then(() => render(), () => { root.innerHTML = '<div class="c">بارگذاری نشد؛ اینترنت را بررسی کنید.</div>'; }); return; }
  const body = V[S.tab](), n = A('nt').filter(x => x.to === ME.id && !x.r).length;
  let par = PAR[S.tab] || S.tab; if (!adm && par === 'aex') par = 'inf'; if (!adm && par === 'arp') par = 'rp';      // صفحه‌های جزئیات، تب مادر را در منوی پایین فعال نگه می‌دارند
  const head = adm ? `<header class="hd"><div class="who"><button class="av"${ck('go', 'usr')} aria-label="تنظیمات" title="تنظیمات">${svg('usr')}</button><div><b>${e(ME.name)}</b><small>${fw(today())}، ${fd(today())}</small></div></div><b class="ht">${TTL[par] || ''}</b><div class="r"><button class="ib"${ck('go', 'nt')} aria-label="اعلان‌ها">${svg('bell')}${n ? `<i class="bd">${fa(n)}</i>` : ''}</button><button class="s"${ck('out')}>خروج</button></div></header>`
    : `<div class="r sp"><b>${e(ME.name)}</b><span class="r"><button class="s"${ck('go', 'nt')}>${svg('bell')}${n ? ' ' + fa(n) : ''}</button><button class="s"${ck('out')}>خروج</button></span></div>`;
  root.innerHTML = `${head}${body}<nav style="grid-template-columns:repeat(${tabs.length},1fr)"><svg class="bump" viewBox="0 0 88 26" aria-hidden="true"><path d="M0 26C22 26 26 0 44 0S66 26 88 26Z"/></svg><i class="orb"></i>${tabs.map(t => `<button class="${par === t[0] ? 'on' : ''}"${ck('go', t[0])}>${svg(TICON[t[0]] || 'home')}<span>${t[1]}</span></button>`).join('')}</nav>`;
  placeNav(root);
  if (S.tab === 'chat' && S.chsc) { S.chsc = 0; if (root.querySelector) { const m = root.querySelector('.ch-msgs'); if (m) m.scrollTop = m.scrollHeight; } }
}
/* تب «مالی» (فقط مدیر): همان وب‌اپ مالی، زیر /fin/ و با نشست همین اپ */
V.fin = () => '<iframe class="fin" src="/fin/" title="مالی"></iframe>';
V.login = () => `<div class="brand"><div class="logo">${svg('cross')}</div><h1>داروخانه من</h1><small>پنل پرسنل</small></div><div class="c"><input id="lu" placeholder="نام کاربری" autocomplete="username" autocapitalize="none"><input id="lp" type="password" placeholder="رمز عبور" autocomplete="current-password"><button${ck('login')}>ورود</button> <span id="le" class="b w" style="display:none"></span></div>`;

/* ============ shared: stock list search, picker, cash/report helpers ============ */
let INV = [], INVL = [], INVM = new Map();
function buildInv() {
  const s = SITE(), v = s.inv && s.inv.ver;
  INV = A('inv').filter(x => x.ver === v).sort((a, b) => a.n - b.n).flatMap(x => x.i);
  INVL = INV.map(x => x[0].toLowerCase()); INVM = new Map(INV.map(x => [x[0], x]));
}
function sr(q) {                                       // live search: prefix first, then contains, then near-match
  q = en(q).toLowerCase().trim(); if (q.length < 2) return [];
  const t = q.split(/\s+/), c = q.replace(/\s+/g, ''), p = [], a = [], b = [];
  for (let i = 0; i < INVL.length; i++) {
    const l = INVL[i];
    if (t.every(w => l.includes(w))) (l.startsWith(t[0]) || l.includes('(' + t[0]) || l.includes('( ' + t[0]) ? p : a).push(INV[i][0]);
    else if (b.length < 8) { let j = 0; for (let k = 0; k < l.length && j < c.length; k++) if (l[k] === c[j]) j++; if (j === c.length) b.push(INV[i][0]); }
    if (p.length >= 8) break;
  }
  return p.concat(a, b).slice(0, 8);
}
const resH = () => {
  const r = S.rs = sr(S.q);
  if (S.q.trim().length > 1 && !r.length) return `<small>در لیست پیدا نشد</small> <button class="s"${ck('pk', -1)}>ثبت دستی «${e(S.q.trim())}»</button>`;
  return r.map((n, i) => { const it = INVM.get(n); return `<button class="s pr"${ck('pk', i)}>${e(n)}${it ? ` <small>(موجودی ${fa(it[1])})</small>` : ''}</button>`; }).join('');
};
F.sq = v => { S.q = v; $('res').innerHTML = resH(); };
F.pk = i => { S.pick = i < 0 ? S.q.trim() : S.rs[i]; S.q = ''; render(); };
F.pk0 = () => { S.pick = ''; render(); };
const picker = () => `<div class="c"><b>نام دارو</b>${INV.length ? '' : '<br><small>لیست موجودی هنوز بارگذاری نشده؛ فقط ثبت دستی ممکن است</small>'}${S.pick ? `<div class="b">انتخاب‌شده: ${e(S.pick)}</div> <button class="s"${ck('pk0')}>تغییر</button>` : `<input value="${e(S.q)}" placeholder="سه حرف اول نام یا برند، مثلاً lam" autocomplete="off"${ip('sq')}><div id="res">${resH()}</div>`}</div>`;
const price = n => { const it = INVM.get(n); return it ? it[2] : 0; };
const unit = () => 'ریال';                                   // واحد مبالغ همیشه ریال است
const zNames = z => USERS.filter(u => u.role !== 'admin' && ((G('cfg', u.id) || {}).zn || []).includes(z)).map(u => u.name);

const tot = c => num(c.p1) + num(c.p2) + num(c.nq) + num(c.cd);
const tx = c => (c.ex || []).reduce((a, x) => a + num(x.a), 0);
const cashH = c => `<div class="t"><table><tr><td>پوز ۱</td><td>${mf(num(c.p1))}</td></tr><tr><td>پوز ۲</td><td>${mf(num(c.p2))}</td></tr><tr><td>نقدی</td><td>${mf(num(c.nq))}</td></tr><tr><td>واریز به کارت</td><td>${mf(num(c.cd))}</td></tr><tr><th>جمع صندوق</th><th>${mf(tot(c))}</th></tr>${(c.ex || []).filter(x => x.a || x.d).map(x => `<tr><td>${e(x.d) || '—'} <small>(${e(x.s)})</small></td><td>${mf(num(x.a))}</td></tr>`).join('')}<tr><th>جمع مخارج</th><th>${mf(tx(c))}</th></tr></table></div>`;
const RES = { y: 'انجام شد', n: 'انجام نشد' };
/* shortages: status is set by the head of shift: in = in the warehouse, low = low stock, out = out of stock.
   Older records (made before this feature) only have a type text; it is mapped so nothing is lost. */
const SHN = { in: 'موجود در انبار', low: 'کم‌موجودی', out: 'ناموجود' };
const shOpen = () => A('sh').filter(x => ['low', 'out'].includes(shSt(x)) && !x.ord && !x.dup);   // فهرست باز کسری مدیر
const shSt = x => x.st || ({ 'تمام شد': 'out', 'کم‌موجودی': 'low', 'درخواست مشتری': 'out' }[x.t] || '');
/* files attached to reports: images are shrunk on the device before upload (limit about 800 KB) */
const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(blob); });
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const bmp = await createImageBitmap(file);
  for (const [mx, q] of [[1600, .78], [1280, .65], [1000, .55]]) {
    const k = Math.min(1, mx / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q));
    if (b.size <= 800000) return b;
  }
  throw new Error('big');
}
async function uploadFile(file) {
  if (!FILE_TYPES.includes(file.type)) throw new Error('type');
  const blob = await shrink(file);
  if (blob.size > 800000) throw new Error('big');
  return api('file', { name: file.name, type: blob.type || file.type, data: await b64(blob) });
}
F.fview = async id => {
  try {
    const f = await api('file?id=' + encodeURIComponent(id)), bin = atob(f.data), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([u8], { type: f.type }));
    if (/^(image\/|application\/pdf)/.test(f.type)) window.open(url, '_blank');
    else { const a = document.createElement('a'); a.href = url; a.download = f.name; a.click(); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (_) { toast('فایل باز نشد؛ اینترنت و دسترسی را بررسی کنید'); }
};
const fileLinks = L => (L || []).map(f => `<button class="s"${ck('fview', f.id)}>📎 ${e(f.name)} <small>(${fa(Math.round((f.size || 0) / 1024))} کیلوبایت)</small></button>`).join(' ');
const lvTxt = x => x.t === 'd' ? 'روزانه' : 'ساعتی از ' + fa(x.f) + ' تا ' + fa(x.to);
const CKS = ['کسری ارسال شد', 'وظایف روزانه انجام شد'];

/* ثبت خودکار و آفلاین: هر مورد همان لحظه روی گوشی ذخیره می‌شود و بعد از اتصال ارسال می‌شود؛ این نوار وضعیت را نشان می‌دهد
   و دکمهٔ «ثبت و ارسال» همه‌ی موارد ثبت‌شده تا این لحظه را می‌فرستد. شناسهٔ هر مورد ثابت است، پس ارسال دوباره رکورد جدید نمی‌سازد. */
const sendBar = (...cs) => { const n = pend(cs); return `<div class="c r sp"><span>${n ? `<span class="b w">${fa(n)} مورد ارسال‌نشده</span>` : '<span class="b">همه‌ی موارد ارسال شده</span>'}${navigator.onLine ? '' : ' <small>(آفلاین؛ بعد از اتصال خودکار ارسال می‌شود)</small>'}</span><button${ck('sendNow', ...cs)}>ثبت و ارسال</button></div>`; };
F.sendNow = async (...cs) => {
  if (!navigator.onLine) { toast('اینترنت وصل نیست؛ اطلاعات روی گوشی ذخیره است و بعد از اتصال خودکار ارسال می‌شود'); return render(); }
  for (let i = 0; busy && i < 50; i++) await new Promise(r => setTimeout(r, 200));
  await flush(); await pull();
  const n = pend(cs); toast(n ? fa(n) + ' مورد هنوز ارسال نشد؛ دوباره امتحان کنید' : 'همه‌ی موارد ثبت و ارسال شد'); render();
};
/* تقویم شمسی: marks = مجموعهٔ تاریخ‌های ISO که رنگ متفاوت می‌گیرند؛ انتخاب در S['sel_'+key] و ماه نمایش‌داده‌شده در S['co_'+key] */
const WD = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
function jcal(key, sel, marks, cls) {
  const m = jmonth(S['co_' + key] || 0), t = today();
  let h = `<div class="r sp"><button class="s"${ck('calGo', key, -1)}${cls ? ' aria-label="ماه قبل"' : ''}>${cls ? svg('back') : 'ماه قبل'}</button><b>${m.name}</b><button class="s"${ck('calGo', key, 1)}${cls ? ' aria-label="ماه بعد"' : ''}>${cls ? svg('chev') : 'ماه بعد'}</button></div><div class="jc${cls ? ' ' + cls : ''}">${WD.map(w => `<small>${w}</small>`).join('')}`;
  for (let i = 0; i < m.pad; i++) h += '<span></span>';
  for (let i = 0; i < m.len; i++) { const d = addD(m.first, i); h += `<button class="${marks.has(d) ? 'mk' : 's'}${d === sel ? ' sel' : ''}${d === t ? ' td' : ''}"${ck('calPick', key, d)}>${fa(jp(d).day)}</button>`; }
  return h + '</div>';
}
F.calGo = (k, n) => { S['co_' + k] = (S['co_' + k] || 0) + n; render(); };
F.calPick = (k, d) => { S['sel_' + k] = d; render(); };

/* Web Push واقعی: اشتراک این دستگاه روی سرور ثبت می‌شود تا اعلان با بسته‌بودن برنامه هم برسد */
const u8 = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, ch => ch.charCodeAt(0)); };
async function pushSub(ask) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !window.Notification) throw new Error('unsupported');
  if (ask && Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') throw new Error('denied');
  if (Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8((await api('wp/key')).key) });
  await api('wp/sub', sub.toJSON());
}
F.pushPerm = async () => {
  try { await pushSub(true); toast('اعلان پوش فعال شد'); }
  catch (er) { toast(er && er.message === 'denied' ? 'اجازه داده نشد' : er && er.message === 'unsupported' ? 'این مرورگر اعلان پوش را پشتیبانی نمی‌کند (در آیفون ابتدا برنامه را به صفحهٔ اصلی اضافه کنید)' : 'فعال‌سازی انجام نشد؛ اینترنت و دسترسی را بررسی کنید'); }
};
F.pw = async () => {
  try { await api('pw', { old: $('po').value, new: $('pn').value }); $('po').value = $('pn').value = ''; toast('رمز تغییر کرد'); }
  catch (er) { toast(er && er.err === 'short-password' ? 'رمز جدید حداقل ۸ کاراکتر باشد' : 'رمز فعلی درست نیست'); }
};
const pwCard = () => `<div class="c"><b>تغییر رمز</b><input id="po" type="password" placeholder="رمز فعلی" autocomplete="current-password"><input id="pn" type="password" placeholder="رمز جدید (حداقل ۸ کاراکتر)" autocomplete="new-password"><button class="s"${ck('pw')}>ذخیره رمز جدید</button></div>`;

/* گفتگوی خصوصی گزارش‌های شخصی (مدیر ↔ هر پرسنل): پیام‌های جدید (pm) + گزارش‌های قدیمی (pr) + نشانگر خوانده‌شدن (pmr) */
const chItems = u => [
  ...A('pr').filter(p => p.u === u).map(p => ({ id: 'pr_' + p.id, sid: p.id, c: 'pr', u, from: u, t: p.t || '', at: p._ts || dt(p.day).getTime(), leg: 1 })),
  ...A('pm').filter(m => m.u === u).map(m => ({ id: m.id, sid: m.id, c: 'pm', u, from: m.from, t: m.t || '', r: m.r || '', at: m._ts || 0 })),
].sort((a, b) => a.at - b.at);
const chCur = (u, who) => ((G('pmr', (who === 'admin' ? 'a_' : 's_') + u) || {}).at) || 0;
const chIncoming = (m, who) => who === 'admin' ? m.from !== 'admin' : m.from === 'admin';
const chUnread = (u, who) => { const c = chCur(u, who); return chItems(u).filter(m => chIncoming(m, who) && m.at > c).length; };
const chLast = u => { const L = chItems(u); return L[L.length - 1] || null; };
function chMark(u) {
  if (!ME || !u) return;
  const who = ME.role === 'admin' ? 'admin' : 'staff';
  if (who !== 'admin' && u !== ME.id) return;
  const inc = chItems(u).filter(m => chIncoming(m, who));
  if (!inc.length) return;
  const mx = Math.max(...inc.map(m => Number(m.at) || 0));
  if (mx > chCur(u, who)) put('pmr', (who === 'admin' ? 'a_' : 's_') + u, { u, at: mx });
}
F.chOpen = u => {
  const target = ME && ME.role === 'admin' ? u : (ME ? ME.id : '');
  S.chu = target; S.chr = null; S.chq = ''; S.chd = ''; S.chsc = target ? 1 : 0; S.tab = 'chat';
  if (target) chMark(target);
  render(); window.scrollTo(0, 0);
};

boot();
