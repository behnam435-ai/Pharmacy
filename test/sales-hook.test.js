import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { salesFromCash, num } from '../server/hooks.js';
import { pbk, rnd } from '../server/pw.js';

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());

test('num و salesFromCash: ارقام فارسی، ریال به تومان، نگاشت روش‌ها', () => {
  assert.equal(num('۱٬۲۳۴'), 1234);
  assert.equal(num('abc'), 0);
  assert.equal(num('-5'), 0);
  const s = salesFromCash({ p1: '۱۰۰۰۰', p2: '20,000', nq: '5000', cd: '3000' }, 'ریال');
  assert.deepEqual(s, { cash: 500, card_reader: 3000, card_to_card: 300, other: 0, total: 3800 });
  assert.equal(salesFromCash({ p1: '10', p2: '', nq: '', cd: '' }, 'تومان').total, 10);
});

async function boot() {
  const { server, dbs } = createApp({ dataDir: mkdtempSync(join(tmpdir(), 'sh-')) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const add = async (id, role, hd) => {
    const salt = rnd(16);
    dbs.pharmacy._raw.prepare('INSERT INTO users(id,name,role,salt,hash,active) VALUES(?,?,?,?,?,1)').run(id, id, role, salt, await pbk('pass-12345', salt));
    dbs.pharmacy._raw.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('cfg',?,'',?,1,0)").run(id, JSON.stringify({ perm: { rp: 1, sh: 1 }, hd: hd ? 1 : 0, zn: [] }));
  };
  await add('admin', 'admin', 0); await add('navid', 'staff', 1); await add('sama', 'staff', 0);
  dbs.pharmacy._raw.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('cfg','site','',?,1,0)").run(JSON.stringify({ unit: 'ریال' }));
  const call = async (path, { cookie, body, method = 'POST' } = {}) => fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-req': '1', ...(cookie ? { cookie } : {}) }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  const login = async (u) => (await call('/api/login', { body: { u, p: 'pass-12345' } })).headers.get('set-cookie').split(';')[0];
  const close = () => new Promise((r) => { server.close(() => { dbs.close(); r(); }); server.closeAllConnections(); });
  return { dbs, call, login, close };
}
const report = (u, day, cash) => ({ c: 'rp', id: `${u}_${day}`, d: { u, day, nt: '', ck: {}, tasks: [], cash, files: [], ed: [], sub: 1 } });
const row = (dbs, date) => dbs.finance._raw.prepare('SELECT * FROM daily_sales WHERE date=?').get(date);

test('گزارش شبانهٔ مسئول شیفت → فروش روزانه با تفکیک؛ ویرایش گزارش همان ردیف را به‌روز می‌کند (بدون ثبت دوباره)', async () => {
  const { dbs, call, login, close } = await boot();
  try {
    const nav = await login('navid');
    const cash = { p1: '10000', p2: '20000', nq: '5000', cd: '3000', ex: [] };
    const r = await (await call('/api/push', { cookie: nav, body: { docs: [report('navid', TODAY, cash)] } })).json();
    assert.equal(r.ok.length, 1);
    let s = row(dbs, TODAY);
    assert.deepEqual([s.actual_sales, s.cash, s.card_reader, s.card_to_card, s.other, s.source], [3800, 500, 3000, 300, 0, 'report']);
    await call('/api/push', { cookie: nav, body: { docs: [report('navid', TODAY, { ...cash, nq: '15000' })] } });
    s = row(dbs, TODAY);
    assert.equal(s.actual_sales, 4800);
    assert.equal(dbs.finance._raw.prepare('SELECT COUNT(*) AS n FROM daily_sales').get().n, 1);
  } finally { await close(); }
});

test('کاربر غیر مسئول شیفت، روز آینده و صندوق خالی فروش ثبت نمی‌کنند', async () => {
  const { dbs, call, login, close } = await boot();
  try {
    const sama = await login('sama'), nav = await login('navid');
    await call('/api/push', { cookie: sama, body: { docs: [report('sama', TODAY, { p1: '1000', p2: '', nq: '', cd: '', ex: [] })] } });
    await call('/api/push', { cookie: nav, body: { docs: [report('navid', '2099-01-01', { p1: '1000', p2: '', nq: '', cd: '', ex: [] })] } });
    await call('/api/push', { cookie: nav, body: { docs: [{ ...report('navid', TODAY, null) }] } });
    assert.equal(dbs.finance._raw.prepare('SELECT COUNT(*) AS n FROM daily_sales').get().n, 0);
  } finally { await close(); }
});

test('فروش روزانه: بازه، فیلتر روش پرداخت، مجموع و ثبت دستی بدون تفکیک', async () => {
  const { dbs, call, login, close } = await boot();
  try {
    const nav = await login('navid'), adm = await login('admin');
    await call('/api/push', { cookie: nav, body: { docs: [report('navid', TODAY, { p1: '10000', p2: '0', nq: '0', cd: '5000', ex: [] })] } });
    const prev = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    await call('/api/fin/sales.save', { cookie: adm, body: { date: prev, amount: 777 } });
    const all = (await (await call('/api/fin/sales.range', { cookie: adm, body: { from: prev, to: TODAY } })).json()).data;
    assert.equal(all.days.length, 2);
    assert.equal(all.sums.total, 1500 + 777);
    assert.equal(all.unclassified, 1);
    const cards = (await (await call('/api/fin/sales.range', { cookie: adm, body: { from: prev, to: TODAY, method: 'card_to_card' } })).json()).data;
    assert.equal(cards.days.length, 1);
    assert.equal(cards.sums.card_to_card, 500);
    assert.equal((await call('/api/fin/sales.range', { cookie: adm, body: { from: TODAY, to: TODAY, method: 'bad' } })).status, 400);
    assert.equal((await call('/api/fin/sales.range', { cookie: nav, body: {} })).status, 403);
    // ثبت دستی روی روز دارای گزارش، تفکیک را پاک می‌کند (ناسازگاری نمی‌ماند)
    await call('/api/fin/sales.save', { cookie: adm, body: { date: TODAY, amount: 999 } });
    const s = row(dbs, TODAY);
    assert.deepEqual([s.actual_sales, s.cash, s.source], [999, null, 'manual']);
    // sales.list قدیمی همچنان actual_sales برمی‌گرداند
    const list = (await (await call('/api/fin/sales.list', { cookie: adm, body: {} })).json()).data.sales;
    assert.equal(list.find((x) => x.date === TODAY).actual_sales, 999);
  } finally { await close(); }
});

test('وضعیت آنلاین: sync کاربر ثبت می‌شود و فقط مدیر فهرست آنلاین‌ها را می‌گیرد', async () => {
  const { call, login, close } = await boot();
  try {
    const nav = await login('navid'), adm = await login('admin');
    const sn = await (await call('/api/sync?since=0', { cookie: nav, method: 'GET' })).json();
    assert.equal(sn.online, undefined);
    const sa = await (await call('/api/sync?since=0', { cookie: adm, method: 'GET' })).json();
    assert.deepEqual(sa.online.sort(), ['admin', 'navid']);
  } finally { await close(); }
});
