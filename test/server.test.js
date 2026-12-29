import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { pbk, rnd } from '../server/pw.js';

async function boot() {
  const dataDir = mkdtempSync(join(tmpdir(), 'app-'));
  const { server, dbs } = createApp({ dataDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const [id, role, pw] of [['admin', 'admin', 'admin-pass-123'], ['navid', 'staff', 'staff-pass-123']]) {
    const salt = rnd(16);
    dbs.pharmacy._raw.prepare('INSERT INTO users(id,name,role,salt,hash,active) VALUES(?,?,?,?,?,1)').run(id, id, role, salt, await pbk(pw, salt));
  }
  const close = () => new Promise((r) => { server.close(() => { dbs.close(); r(); }); server.closeAllConnections(); });
  return { base, dbs, close };
}
const api = (base, path, { cookie, body, method = 'POST', headers = {} } = {}) => fetch(base + path, {
  method, headers: { 'content-type': 'application/json', 'x-req': '1', ...(cookie ? { cookie } : {}), ...headers },
  body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
});
async function login(base, u, p) {
  const r = await api(base, '/api/login', { body: { u, p } });
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

test('ورود «داروخانه من» و /api/me', async () => {
  const { base, close } = await boot();
  try {
    assert.equal((await login(base, 'admin', 'wrong-pass-123')).status, 401);
    const { status, cookie } = await login(base, 'admin', 'admin-pass-123');
    assert.equal(status, 200);
    const me = await (await api(base, '/api/me', { cookie, method: 'GET' })).json();
    assert.equal(me.me.role, 'admin');
    assert.equal((await api(base, '/api/me', { method: 'GET' })).status, 401);
  } finally { await close(); }
});

test('بخش مالی فقط برای مدیر؛ مدیر با همان نشست وارد می‌شود', async () => {
  const { base, close } = await boot();
  try {
    assert.equal((await api(base, '/api/fin/dashboard')).status, 401);
    const staff = await login(base, 'navid', 'staff-pass-123');
    assert.equal((await api(base, '/api/fin/dashboard', { cookie: staff.cookie })).status, 403);
    const admin = await login(base, 'admin', 'admin-pass-123');
    const r = await api(base, '/api/fin/dashboard', { cookie: admin.cookie });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).ok, true);
    assert.equal((await (await api(base, '/api/fin/session', { cookie: admin.cookie })).json()).data.authenticated, true);
    assert.equal((await api(base, '/api/fin/login', { cookie: admin.cookie, body: { password: 'x' } })).status, 404);
    assert.equal((await api(base, '/api/fin/nope', { cookie: admin.cookie })).status, 404);
  } finally { await close(); }
});

test('فایل ایستا با هدرهای امنیتی و ETag؛ مسیر خطرناک بسته است', async () => {
  const { base, close } = await boot();
  try {
    const r = await fetch(base + '/');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    const again = await fetch(base + '/', { headers: { 'if-none-match': r.headers.get('etag') } });
    assert.equal(again.status, 304);
    assert.equal((await fetch(base + '/sw.js')).headers.get('cache-control'), 'no-cache');
    assert.equal((await fetch(base + '/_headers')).status, 404);
    assert.equal((await fetch(base + '/%2e%2e/package.json')).status, 404);
    assert.equal((await fetch(base + '/healthz')).status, 200);
    const ver = await (await fetch(base + '/version')).json();
    assert.equal(typeof ver.version, 'string');
    assert.match(ver.version, /^\d+\.\d+\.\d+/);
  } finally { await close(); }
});

test('هدر cf-connecting-ip کلاینت جعل‌پذیر نیست: قفل ورود بر اساس آی‌پی واقعی', async () => {
  const { base, close } = await boot();
  try {
    let last;
    for (let i = 0; i < 9; i++) last = await api(base, '/api/login', { body: { u: 'admin', p: 'bad-pass-xyz' }, headers: { 'cf-connecting-ip': '9.9.9.' + i } });
    assert.equal(last.status, 429);
  } finally { await close(); }
});

test('همگام‌سازی docs برای مدیر: نوشتن و خواندن', async () => {
  const { base, close } = await boot();
  try {
    const { cookie } = await login(base, 'admin', 'admin-pass-123');
    const w = await (await api(base, '/api/push', { cookie, body: { docs: [{ c: 'tk', id: 't1', d: { to: 'navid', t: 'x' } }] } })).json();
    assert.equal(w.ok.length, 1);
    const s = await (await api(base, '/api/sync?since=0', { cookie, method: 'GET' })).json();
    assert.ok(s.docs.some((d) => d.c === 'tk' && d.id === 't1'));
  } finally { await close(); }
});

test('وب‌اپ مالی زیر /fin/ سرو می‌شود؛ فقط همان‌سایت می‌تواند آن را در iframe بگذارد', async () => {
  const { base, close } = await boot();
  try {
    const r = await fetch(base + '/fin/');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'self'/);
    assert.equal((await fetch(base + '/fin/app.js')).status, 200);
    assert.equal((await fetch(base + '/')).headers.get('x-frame-options'), 'DENY');
    const js = await (await fetch(base + '/fin/app.js')).text();
    assert.ok(js.includes("'/api/fin/' + name") && !js.includes("['forecast', 'پیش‌بینی'"));
  } finally { await close(); }
});

test('گفتگوی گزارش‌های شخصی (pm/pmr): تفکیک کامل بین پرسنل، محدودیت نوشتن/حذف پرسنل، و دسترسی مدیر', async () => {
  const { base, dbs, close } = await boot();
  try {
    const salt = rnd(16);
    dbs.pharmacy._raw.prepare('INSERT INTO users(id,name,role,salt,hash,active) VALUES(?,?,?,?,?,1)').run('sama', 'sama', 'staff', salt, await pbk('sama-pass-123', salt));
    const adm = await login(base, 'admin', 'admin-pass-123');
    const nav = await login(base, 'navid', 'staff-pass-123');
    const sam = await login(base, 'sama', 'sama-pass-123');
    const push = (cookie, docs) => api(base, '/api/push', { cookie, body: { docs } }).then(r => r.json());
    const sync = (cookie) => api(base, '/api/sync?since=0', { cookie, method: 'GET' }).then(r => r.json());

    // پرسنل می‌تواند پیام خود (u=me, from=me) و نشانگر s_<me> را بنویسد
    let r = await push(nav.cookie, [{ c: 'pm', id: 'm1', d: { u: 'navid', from: 'navid', t: 'سلام مدیر' } }]);
    assert.equal(r.ok.length, 1);
    r = await push(nav.cookie, [{ c: 'pm', id: 'm2', d: { u: 'navid', from: 'navid', t: 'پیرو پیام قبل', r: 'm1' } }]);
    assert.equal(r.ok.length, 1);
    r = await push(nav.cookie, [{ c: 'pmr', id: 's_navid', d: { u: 'navid', at: 12345 } }]);
    assert.equal(r.ok.length, 1);
    // به‌روزرسانی نشانگر خوانده‌شدن توسط خود پرسنل مجاز است
    r = await push(nav.cookie, [{ c: 'pmr', id: 's_navid', d: { u: 'navid', at: 23456 } }]);
    assert.equal(r.ok.length, 1);

    // موارد ممنوع برای پرسنل: جعل فرستنده، نوشتن در گفتگوی دیگری، فیلد اضافه، متن خالی/بیش‌ازحد، پاسخ بلند، ویرایش/حذف پیام، دست‌کاری نشانگر مدیر یا دیگری، حذف pmr
    const badDocs = [
      { c: 'pm', id: 'b1', d: { u: 'navid', from: 'admin', t: 'جعل مدیر' } },
      { c: 'pm', id: 'b2', d: { u: 'sama', from: 'navid', t: 'گفتگوی دیگری' } },
      { c: 'pm', id: 'b3', d: { u: 'sama', from: 'sama', t: 'جعل کامل' } },
      { c: 'pm', id: 'b4', d: { u: 'navid', from: 'navid', t: 'فیلد اضافه', extra: 1 } },
      { c: 'pm', id: 'b5', d: { u: 'navid', from: 'navid', t: '   ' } },
      { c: 'pm', id: 'b6', d: { u: 'navid', from: 'navid', t: 'x'.repeat(2001) } },
      { c: 'pm', id: 'b7', d: { u: 'navid', from: 'navid', t: 'پاسخ بلند', r: 'x'.repeat(91) } },
      { c: 'pm', id: 'b8', d: { u: 'navid', from: 'navid', t: 'پاسخ خالی', r: '' } },
      { c: 'pm', id: 'b9', d: { u: 'navid', from: 'navid', t: 'پاسخ null', r: null } },
      { c: 'pm', id: 'm1', d: { u: 'navid', from: 'navid', t: 'ویرایش پیام' } },
      { c: 'pm', id: 'm1', d: { u: 'navid', from: 'navid', t: 'حذف پیام' }, del: 1 },
      { c: 'pmr', id: 'a_navid', d: { u: 'navid', at: 100 } },
      { c: 'pmr', id: 's_sama', d: { u: 'sama', at: 100 } },
      { c: 'pmr', id: 's_navid', d: { u: 'navid', at: -1 } },
      { c: 'pmr', id: 's_navid', d: { u: 'navid', at: null } },
      { c: 'pmr', id: 's_navid', d: { u: 'navid', at: Number.NaN } },
      { c: 'pmr', id: 's_navid', d: { u: 'navid', at: 100, extra: 1 } },
      { c: 'pmr', id: 's_navid', d: { u: 'navid', at: 100 }, del: 1 },
    ];
    r = await push(nav.cookie, badDocs);
    assert.equal(r.ok.length, 0);
    assert.equal(r.bad.length, badDocs.length);

    // مدیر می‌تواند پاسخ بفرستد، نشانگر مدیر را ثبت کند، و پیام/گزارش قدیمی را حذف کند
    r = await push(adm.cookie, [
      { c: 'pm', id: 'a1', d: { u: 'navid', from: 'admin', t: 'پاسخ مدیر', r: 'm1' } },
      { c: 'pmr', id: 'a_navid', d: { u: 'navid', at: 99999 } },
      { c: 'pm', id: 's_msg', d: { u: 'sama', from: 'admin', t: 'پیام برای سما' } },
      { c: 'cfg', id: 'sama', d: { perm: { vr: 1 }, zn: [], hd: 0 } },
      { c: 'pr', id: 'p_nav1', d: { u: 'navid', day: '2026-12-30', t: 'گزارش شخصی نوید' } },
    ]);
    assert.equal(r.ok.length, 5);

    // همگام‌سازی: نوید فقط پیام‌ها و نشانگرهای خودش را می‌بیند؛ سما حتی با perm.vr=1 پیام/نشانگر/گزارش شخصی نوید را نمی‌بیند؛ مدیر همه را می‌بیند
    const sNav = await sync(nav.cookie);
    assert.ok(sNav.docs.some(x => x.c === 'pm' && x.id === 'm1'));
    assert.ok(sNav.docs.some(x => x.c === 'pm' && x.id === 'a1'));
    assert.ok(sNav.docs.some(x => x.c === 'pmr' && x.id === 'a_navid'));
    assert.ok(!sNav.docs.some(x => x.id === 's_msg'));

    const sSam = await sync(sam.cookie);
    assert.ok(sSam.docs.some(x => x.c === 'pm' && x.id === 's_msg'));
    assert.ok(!sSam.docs.some(x => x.id === 'm1' || x.id === 'a1' || x.id === 's_navid' || x.id === 'a_navid' || x.id === 'p_nav1'));

    const sAdm = await sync(adm.cookie);
    assert.ok(sAdm.docs.some(x => x.id === 'm1') && sAdm.docs.some(x => x.id === 's_msg'));

    // مدیر می‌تواند پیام یا گزارش قدیمی pr را حذف کند ولی پرسنل نمی‌تواند شناسه حذف‌شده را تصاحب/ویرایش/حذف/احیا کند
    r = await push(adm.cookie, [
      { c: 'pm', id: 'm1', d: {}, del: 1 },
      { c: 'pr', id: 'p_nav1', d: {}, del: 1 },
    ]);
    assert.equal(r.ok.length, 2);
    r = await push(nav.cookie, [
      { c: 'pm', id: 'm1', d: { u: 'navid', from: 'navid', t: 'احیا' } },
      { c: 'pr', id: 'p_nav1', d: { u: 'navid', day: '2026-12-30', t: 'ویرایش گزارش حذف‌شده' } },
      { c: 'pr', id: 'p_nav1', d: { u: 'navid' }, del: 1 },
    ]);
    assert.equal(r.ok.length, 0);
    assert.equal(r.bad.length, 3);
    assert.ok(r.bad.every(b => b.why === 'denied'));
  } finally { await close(); }
});
