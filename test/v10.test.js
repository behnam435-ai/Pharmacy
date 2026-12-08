import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { backfillSalesFromReports, runStartup } from '../server/hooks.js';
import { pbk, rnd } from '../server/pw.js';

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

async function boot() {
  const { server, dbs } = createApp({ dataDir: mkdtempSync(join(tmpdir(), 'v10-')) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, raw = dbs.pharmacy._raw;
  const add = async (id, role, cfg, name = id) => {
    const salt = rnd(16);
    raw.prepare('INSERT INTO users(id,name,role,salt,hash,active) VALUES(?,?,?,?,?,1)').run(id, name, role, salt, await pbk('pass-12345', salt));
    raw.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('cfg',?,'',?,1,0)").run(id, JSON.stringify(cfg));
  };
  await add('admin', 'admin', {}, 'دکتر صبری');
  await add('navid', 'staff', { perm: { ex: 1, rp: 1 }, zn: [1] });
  await add('sama', 'staff', { perm: { ex: 1, rp: 1 }, zn: [1] });
  await add('omid', 'staff', { perm: { ex: 1 }, zn: [2], tb: 1 });
  await add('lila', 'staff', { perm: { ex: 1 }, zn: [2] });
  await add('hadi', 'staff', { perm: { ex: 1 }, zn: [3], hd: 1 });
  await add('anbar', 'staff', { perm: {}, zn: [], wm: 1 });
  const call = (path, { cookie, body, method = 'POST' } = {}) => fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-req': '1', ...(cookie ? { cookie } : {}) }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const login = async (u) => (await call('/api/login', { body: { u, p: 'pass-12345' } })).headers.get('set-cookie').split(';')[0];
  const close = () => new Promise((r) => { server.close(() => { dbs.close(); r(); }); server.closeAllConnections(); });
  return { dbs, raw, call, login, close };
}

test('گزارش روزهای قبل را پرسنل نمی‌تواند ویرایش کند؛ گزارش امروز را می‌تواند؛ مدیر هر دو', async () => {
  const { raw, call, login, close } = await boot();
  try {
    const sama = await login('sama'), adm = await login('admin');
    const rep = (day, nt) => ({ c: 'rp', id: `sama_${day}`, d: { u: 'sama', day, nt, ck: {}, tasks: [], cash: null, files: [], ed: [], sub: 1 } });
    raw.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('rp',?,'sama',?,1,0)").run(`sama_${ago(3)}`, JSON.stringify(rep(ago(3), 'قدیمی').d));
    let r = await (await call('/api/push', { cookie: sama, body: { docs: [rep(ago(3), 'تغییر')] } })).json();
    assert.equal(r.ok.length, 0);                                       // روز قبل: رد
    r = await (await call('/api/push', { cookie: sama, body: { docs: [rep(TODAY, 'امروز')] } })).json();
    assert.equal(r.ok.length, 1);
    r = await (await call('/api/push', { cookie: sama, body: { docs: [rep(TODAY, 'امروز ۲')] } })).json();
    assert.equal(r.ok.length, 1);                                       // ویرایش امروز: مجاز
    r = await (await call('/api/push', { cookie: adm, body: { docs: [rep(ago(3), 'مدیر')] } })).json();
    assert.equal(r.ok.length, 1);                                       // مدیر: مجاز
  } finally { await close(); }
});

test('تاریخ نزدیک: پرسنل همان ناحیه وضعیت قلم را به‌روز می‌کند ولی حذفِ قلم دیگری رد می‌شود؛ مسئول تبادل همه‌ی اقلام را می‌بیند', async () => {
  const { call, login, close } = await boot();
  try {
    const nav = await login('navid'), sama = await login('sama'), omid = await login('omid'), lila = await login('lila');
    const item = { z: 1, n: 'دارو', m: 12, y: 2030, c: 2, u: 'navid' };
    let r = await (await call('/api/push', { cookie: nav, body: { docs: [{ c: 'ex', id: 'e1', d: item }] } })).json();
    assert.equal(r.ok.length, 1);
    r = await (await call('/api/push', { cookie: sama, body: { docs: [{ c: 'ex', id: 'e1', d: { ...item, st: 'exp', stp: 1, kp: 1 } }] } })).json();
    assert.equal(r.ok.length, 1);                                       // اقدام «تاریخ گذشته» توسط همکارِ همان ناحیه
    r = await (await call('/api/push', { cookie: sama, body: { docs: [{ c: 'ex', id: 'e1', d: { ...item, n: 'نام دیگر' } }] } })).json();
    assert.equal(r.ok.length, 0);                                       // نام قلم عوض نمی‌شود
    r = await (await call('/api/push', { cookie: sama, body: { docs: [{ c: 'ex', id: 'e1', d: item, del: 1 }] } })).json();
    assert.equal(r.ok.length, 0);                                       // حذف فقط ثبت‌کننده
    const see = async (ck) => (await (await call('/api/sync?since=0', { cookie: ck, method: 'GET' })).json()).docs.some((d) => d.c === 'ex' && d.id === 'e1');
    assert.equal(await see(omid), true);                                // مسئول تبادل (ناحیه ۲) اقلام ناحیه ۱ را هم می‌بیند
    assert.equal(await see(lila), false);                               // پرسنل ناحیه ۲ نه
  } finally { await close(); }
});

test('بازسازی فروش از گزارش‌های قبلی: فقط روزهای بدون فروش؛ تکرارپذیر؛ نام مدیر', async () => {
  const { dbs, raw, close } = await boot();
  try {
    const put = (day, p1) => raw.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('rp',?,'navid',?,?,0)").run(`navid_${day}`, JSON.stringify({ u: 'navid', day, cash: { p1, p2: '', nq: '', cd: '', ex: [] } }), Date.now());
    put(ago(2), '10000'); put(ago(5), '20000'); put(ago(1), '30000');
    dbs.finance._raw.prepare("INSERT INTO daily_sales (date, actual_sales, created_at, updated_at, cash, card_reader, card_to_card, other, source) VALUES (?, 777, 'x', 'x', 0, 777, 0, 0, 'manual')").run(ago(1));
    let n = await backfillSalesFromReports({ pharmacyDb: dbs.pharmacy, financeDb: dbs.finance });
    assert.equal(n, 2);
    const row = (d) => dbs.finance._raw.prepare('SELECT * FROM daily_sales WHERE date=?').get(d);
    assert.equal(row(ago(2)).actual_sales, 1000); assert.equal(row(ago(5)).actual_sales, 2000);   // ریال ÷ ۱۰ = تومان
    assert.equal(row(ago(1)).actual_sales, 777);                        // فروش دستی بازنویسی نمی‌شود
    assert.equal(await backfillSalesFromReports({ pharmacyDb: dbs.pharmacy, financeDb: dbs.finance }), 0);
    await runStartup({ pharmacyDb: dbs.pharmacy, financeDb: dbs.finance });
    assert.equal(raw.prepare("SELECT name FROM users WHERE id='admin'").get().name, 'بهزاد');
  } finally { await close(); }
});

test('مسئول شیفت امحا شدن قلم هر ناحیه را تأیید می‌کند؛ مسئول انبار فقط سفارش‌ها را می‌بیند', async () => {
  const { call, login, close } = await boot();
  try {
    const nav = await login('navid'), hadi = await login('hadi'), lila = await login('lila'), anbar = await login('anbar'), adm = await login('admin');
    const item = { z: 1, n: 'دارو', m: 12, y: 2030, c: 2, u: 'navid', st: 'exp', stp: 1, by: 'navid', ok: 0 };
    let r = await (await call('/api/push', { cookie: nav, body: { docs: [{ c: 'ex', id: 'e1', d: item }] } })).json(); assert.equal(r.ok.length, 1);
    r = await (await call('/api/push', { cookie: hadi, body: { docs: [{ c: 'ex', id: 'e1', d: { ...item, ok: 1, ap: 'hadi' } }] } })).json();
    assert.equal(r.ok.length, 1);                                       // مسئول شیفت (ناحیه ۳) قلم ناحیه ۱ را تأیید می‌کند
    r = await (await call('/api/push', { cookie: lila, body: { docs: [{ c: 'ex', id: 'e1', d: { ...item, ok: 1 } }] } })).json();
    assert.equal(r.ok.length, 0);                                       // پرسنل ناحیه‌ی دیگر نمی‌تواند
    r = await (await call('/api/push', { cookie: hadi, body: { docs: [{ c: 'ex', id: 'e1', d: item, del: 1 }] } })).json();
    assert.equal(r.ok.length, 0);                                       // حذف کامل فقط مدیر/ثبت‌کننده
    const seeEx = async (ck) => (await (await call('/api/sync?since=0', { cookie: ck, method: 'GET' })).json()).docs.some((d) => d.c === 'ex' && d.id === 'e1');
    assert.equal(await seeEx(hadi), true); assert.equal(await seeEx(lila), false);
    r = await (await call('/api/push', { cookie: adm, body: { docs: [{ c: 'od', id: 'o1', d: { co: 'پخش', days: 30, day: TODAY, items: [{ n: 'دارو', q: 0, t: '' }] } }] } })).json();
    assert.equal(r.ok.length, 1);
    const seeOd = async (ck) => (await (await call('/api/sync?since=0', { cookie: ck, method: 'GET' })).json()).docs.some((d) => d.c === 'od');
    assert.equal(await seeOd(anbar), true); assert.equal(await seeOd(lila), false);
    r = await (await call('/api/push', { cookie: anbar, body: { docs: [{ c: 'od', id: 'o2', d: { co: 'x', days: 1, day: TODAY, items: [] } }] } })).json();
    assert.equal(r.ok.length, 0);                                       // مسئول انبار نمی‌نویسد
  } finally { await close(); }
});
