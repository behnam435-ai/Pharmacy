import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dispatch } from '../../server/finance/api.js';
import { ApiError } from '../../server/finance/lib/validate.js';
import { readXlsx } from '../../server/finance/lib/xlsx-lite.js';
import { extractInventory, buildGroups, toCompact, fromCompact, chunkCompact, lowStock, overStock } from '../../server/finance/lib/inventory.js';
import { makeDb } from './helpers/d1shim.js';

const ctx = (db = makeDb()) => ({ db, now: () => new Date('2026-11-22T05:30:00Z') });
const api = (c, n, b) => dispatch(n, b, c);
const rejects = (p, code) => assert.rejects(p, (e) => e instanceof ApiError && (!code || e.code === code));
const ID = (c = 'a') => c.repeat(16);

async function fixtureGroups() {
  const b = readFileSync(new URL('./fixtures/inventory-inline.xlsx', import.meta.url));
  const x = await readXlsx(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), { sheets: ['موجودی', 'فروش سه ماهه'], maxCol: 12 });
  const inv = extractInventory(x.sheets['موجودی'], x.sheets['فروش سه ماهه']);
  return { inv, groups: buildGroups(inv.stock, inv.sales) };
}
async function upload(c, id, groups, inv, maxChars = 400) {
  const chunks = chunkCompact(toCompact(groups), maxChars);
  for (let i = 0; i < chunks.length; i++) await api(c, 'inventory.chunk', { uploadId: id, idx: i, data: chunks[i] });
  await api(c, 'inventory.commit', { uploadId: id, total: chunks.length, stock_rows: inv.stock.length, sales_rows: inv.sales.length, groups: groups.length });
  return chunks.length;
}

test('بدون آپلود: متای خالی؛ ضریب مازاد پیش‌فرض ۴', async () => {
  const c = ctx();
  const m = await api(c, 'inventory.meta', {});
  assert.equal(m.meta, null);
  assert.equal(m.overstock_factor, 4);
  assert.deepEqual(await api(c, 'inventory.data', {}), { meta: null, chunks: [] });
});

test('آپلود تکه‌تکه: ذخیره، خواندن و بازسازی دقیق گروه‌ها', async () => {
  const c = ctx();
  const { inv, groups } = await fixtureGroups();
  const n = await upload(c, ID('a'), groups, inv);
  assert.ok(n >= 2, 'باید چند تکه شده باشد');
  const d = await api(c, 'inventory.data', {});
  assert.equal(d.meta.groups, groups.length);
  assert.equal(d.meta.chunks, n);
  assert.equal(d.meta.stock_rows, 10);
  const back = fromCompact(d.chunks.flatMap((t) => JSON.parse(t)));
  assert.deepEqual(back, groups.map((g) => ({ ...g, val: Math.round(g.val) })));
  assert.deepEqual(lowStock(back).map((x) => x.key), lowStock(groups).map((x) => x.key));
  assert.deepEqual(overStock(back, 4).map((x) => x.key), overStock(groups, 4).map((x) => x.key));
});

test('آپلود جدید جایگزین قبلی می‌شود و تکه‌های قدیمی پاک می‌شوند', async () => {
  const c = ctx();
  const { inv, groups } = await fixtureGroups();
  await upload(c, ID('a'), groups, inv);
  await upload(c, ID('b'), groups.slice(0, 2), inv);
  const d = await api(c, 'inventory.data', {});
  assert.equal(d.meta.upload_id, ID('b'));
  assert.equal(d.meta.groups, 2);
  const left = await c.db.prepare('SELECT DISTINCT upload_id FROM inventory_chunks').all();
  assert.deepEqual(left.results.map((r) => r.upload_id), [ID('b')]);
});

test('آپلود ناقص: ثبت نهایی رد می‌شود و نسخهٔ قبلی سالم می‌ماند', async () => {
  const c = ctx();
  const { inv, groups } = await fixtureGroups();
  await upload(c, ID('a'), groups, inv);
  const chunks = chunkCompact(toCompact(groups), 400);
  await api(c, 'inventory.chunk', { uploadId: ID('b'), idx: 0, data: chunks[0] }); // فقط تکهٔ اول
  await rejects(api(c, 'inventory.commit', { uploadId: ID('b'), total: chunks.length, stock_rows: 1, sales_rows: 1, groups: 5 }), 'incomplete_upload');
  await api(c, 'inventory.chunk', { uploadId: ID('c'), idx: 1, data: chunks[1] }); // شروع از تکهٔ ۱ (تکهٔ ۰ نیست)
  await rejects(api(c, 'inventory.commit', { uploadId: ID('c'), total: 2, stock_rows: 1, sales_rows: 1, groups: 5 }), 'incomplete_upload');
  const d = await api(c, 'inventory.data', {});
  assert.equal(d.meta.upload_id, ID('a')); // هنوز نسخهٔ قبلی
  assert.equal(d.chunks.length, d.meta.chunks);
});

test('ارسال دوبارهٔ یک تکه (تلاش مجدد شبکه) مشکلی ایجاد نمی‌کند', async () => {
  const c = ctx();
  const { inv, groups } = await fixtureGroups();
  const chunks = chunkCompact(toCompact(groups), 100000);
  await api(c, 'inventory.chunk', { uploadId: ID('a'), idx: 0, data: chunks[0] });
  await api(c, 'inventory.chunk', { uploadId: ID('a'), idx: 0, data: chunks[0] });
  await api(c, 'inventory.commit', { uploadId: ID('a'), total: 1, stock_rows: 10, sales_rows: 5, groups: groups.length });
  assert.equal((await api(c, 'inventory.data', {})).chunks.length, 1);
});

test('ورودی نامعتبر رد می‌شود', async () => {
  const c = ctx();
  const ok = JSON.stringify([['A - TAB', 1, 2, 3, 3, [['A - TAB', 1, 2]]]]);
  await rejects(api(c, 'inventory.chunk', { uploadId: 'x', idx: 0, data: ok }), 'bad_upload');
  await rejects(api(c, 'inventory.chunk', { uploadId: "a'; DROP TABLE x;--", idx: 0, data: ok }), 'bad_upload');
  await rejects(api(c, 'inventory.chunk', { uploadId: ID(), idx: 99, data: ok }));
  await rejects(api(c, 'inventory.chunk', { uploadId: ID(), idx: -1, data: ok }));
  for (const bad of [
    'not json', '{}', '[]', JSON.stringify([['A', 1, 2]]), JSON.stringify([['', 1, 2, 3, 3, []]]),
    JSON.stringify([['A', '1', 2, 3, 3, []]]), JSON.stringify([['A', 1, 2, 3, 9, []]]),
    JSON.stringify([['A', 1, 2, 3, 3, [['n', 1]]]]), JSON.stringify([[1, 1, 2, 3, 3, []]]), 'x'.repeat(250000), null, 5,
  ]) await rejects(api(c, 'inventory.chunk', { uploadId: ID(), idx: 0, data: bad }), 'bad_chunk');
  assert.equal((await c.db.prepare('SELECT COUNT(*) AS n FROM inventory_chunks').first()).n, 0);
  await rejects(api(c, 'inventory.commit', { uploadId: ID(), total: 0, stock_rows: 1, sales_rows: 1, groups: 1 }));
  await rejects(api(c, 'inventory.commit', { uploadId: ID(), total: 1, stock_rows: -1, sales_rows: 1, groups: 1 }));
  await api(c, 'inventory.chunk', { uploadId: ID(), idx: 0, data: ok });
});

test('حذف فهرست نیاز به تأیید دارد', async () => {
  const c = ctx();
  const { inv, groups } = await fixtureGroups();
  await upload(c, ID('a'), groups, inv);
  await rejects(api(c, 'inventory.clear', {}), 'confirm_required');
  assert.ok((await api(c, 'inventory.meta', {})).meta);
  await api(c, 'inventory.clear', { confirm: true });
  assert.equal((await api(c, 'inventory.meta', {})).meta, null);
});

test('ضریب مازاد قابل تنظیم و اعتبارسنجی‌شده', async () => {
  const c = ctx();
  await api(c, 'settings.save', { settings: { overstock_factor: 6 } });
  assert.equal((await api(c, 'inventory.meta', {})).overstock_factor, 6);
  await rejects(api(c, 'settings.save', { settings: { overstock_factor: 0 } }));
  await rejects(api(c, 'settings.save', { settings: { overstock_factor: 51 } }));
});
