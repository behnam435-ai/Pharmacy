// دو فایل اکسل واقعی نمونه: فایل موجودی «داروخانه من» و فایل ورودی تب سفارش مالی
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readXlsx } from '../server/finance/lib/xlsx-lite.js';
import { genericKey, buildGroups, extractInventory, lowStock } from '../server/finance/lib/inventory.js';

const load = (f) => { const b = readFileSync(new URL('./samples/' + f, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

test('فایل ژنریک واقعی: بدون هشدار خوانده می‌شود و تعداد «موجودی کمتر از فروش» با خود اکسل (۶۱۲) یکی است', async () => {
  const x = await readXlsx(load('generic-inventory-sales.xlsx'), { sheets: ['موجودی', 'فروش سه ماهه'], maxCol: 12 });
  const inv = extractInventory(x.sheets['موجودی'], x.sheets['فروش سه ماهه']);
  assert.deepEqual(inv.warnings, []);
  assert.equal(lowStock(buildGroups(inv.stock, inv.sales)).length, 612);
});

test('گزارش موجودی «داروخانه من»: تمام اقلام با گروه‌های تحلیل موجودی (genericKey) جور می‌شوند', async () => {
  const g = await readXlsx(load('generic-inventory-sales.xlsx'), { sheets: ['موجودی', 'فروش سه ماهه'], maxCol: 12 });
  const groups = buildGroups(...Object.values(extractInventory(g.sheets['موجودی'], g.sheets['فروش سه ماهه'])).slice(0, 2));
  const keys = new Set(groups.map((x) => genericKey(x.key).toUpperCase()));
  const r = await readXlsx(load('pharmacy-stock-report.xlsx'));
  const rows = r.sheets[r.sheetNames[0]];
  const hi = rows.findIndex((row) => row && row.includes('کالا'));
  const names = rows.slice(hi + 1).filter((row) => row && row[1]).map((row) => String(row[1]));
  assert.ok(names.length >= 30);
  for (const n of names) assert.ok(keys.has(genericKey(n).toUpperCase()), 'بدون تطبیق: ' + n);
});
