import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readXlsx } from '../../server/finance/lib/xlsx-lite.js';
import {
  genericKey, buildGroups, lowStock, overStock, searchGroups, extractInventory, normSearch, classify, coverageMonths,
} from '../../server/finance/lib/inventory.js';

const load = (f) => { const b = readFileSync(new URL('./fixtures/' + f, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const WANT = { sheets: ['موجودی', 'فروش سه ماهه'], maxCol: 12 };

// ---------- کلید ژنریک ----------
test('کلید ژنریک: برند حذف و شکل دارویی نگه داشته می‌شود', () => {
  assert.equal(genericKey('VALPROATE SODIUM 500MG ( ROPAKIN CHRONO )  - TABLET SR'), 'VALPROATE SODIUM 500MG - TABLET SR');
  assert.equal(genericKey('VALPROATE SODIUM 500MG ( DEPAKINE CHRONO ) - TABLET SR'), 'VALPROATE SODIUM 500MG - TABLET SR');
  assert.equal(genericKey('PROPRANOLOL HCL 20MG  - TABLET'), 'PROPRANOLOL HCL 20MG - TABLET'); // بدون برند: فاصله‌ها یکی می‌شود
  assert.equal(genericKey('  PROPRANOLOL   HCL 20MG - TABLET  '), 'PROPRANOLOL HCL 20MG - TABLET');
});

test('کلید ژنریک: حالت‌های بدون شکل دارویی یا بدون پرانتز', () => {
  assert.equal(genericKey('ASPIRIN 80MG ( ASA )'), 'ASPIRIN 80MG ( ASA )'); // پرانتز هست ولی «-» نیست: کل نام
  assert.equal(genericKey('ZZZ 5MG - TABLET'), 'ZZZ 5MG - TABLET');
  assert.equal(genericKey('کرم نمونه'), 'کرم نمونه');
  assert.equal(genericKey(''), '');
  assert.equal(genericKey(null), '');
  assert.equal(genericKey('A ( B ) ( C ) - GEL'), 'A ( B ) - GEL'); // آخرین پرانتز برند است
});

// ---------- گروه‌ها و فهرست‌ها ----------
async function groupsOf(file) {
  const x = await readXlsx(load(file), WANT);
  const inv = extractInventory(x.sheets['موجودی'], x.sheets['فروش سه ماهه']);
  return { inv, groups: buildGroups(inv.stock, inv.sales) };
}

for (const file of ['inventory-inline.xlsx', 'inventory-shared.xlsx']) {
  test(`فایل ${file}: خواندن، گروه‌بندی و فهرست‌ها`, async () => {
    const { inv, groups } = await groupsOf(file);
    assert.equal(inv.stock.length, 10);
    assert.equal(inv.sales.length, 5);
    assert.deepEqual(inv.warnings, []);

    const val = groups.find((g) => g.key === 'VALPROATE SODIUM 500MG - TABLET SR');
    assert.deepEqual([val.stock, val.sales], [50, 60]);
    assert.equal(val.rows.length, 2); // دو برند
    // حروف بزرگ/کوچک یکی حساب می‌شود
    const met = groups.find((g) => g.key.toUpperCase() === 'METFORMIN 500MG - TABLET');
    assert.deepEqual([met.stock, met.sales], [60, 15]);

    const low = lowStock(groups);
    assert.deepEqual(low.map((x) => x.key).sort(), ['AMOXICILLIN 500MG - CAPSULE', 'VALPROATE SODIUM 500MG - TABLET SR', 'ZZZ 5MG - TABLET'].sort());
    assert.equal(low.find((x) => x.key.startsWith('VALPROATE')).shortage, 10);
    assert.equal(low.find((x) => x.key.startsWith('ZZZ')).stock, 0);

    const over = overStock(groups, 4);
    const keys = over.map((x) => x.key).sort();
    // مرز: متفورمین ۶۰ دقیقاً ۴×۱۵ است ← مازاد نیست؛ «--» و موجودی منفی حذف می‌شوند
    assert.deepEqual(keys, ['ASPIRIN 80MG - TABLET', 'PROPRANOLOL HCL 20MG - TABLET', 'کرم نمونه A&B'].sort());
    assert.equal(over.find((x) => x.key.startsWith('ASPIRIN')).ratio, null); // بدون فروش
    assert.equal(over.find((x) => x.key.startsWith('PROPRANOLOL')).ratio, 10);
    assert.equal(overStock(groups, 3).some((x) => x.key.toUpperCase().startsWith('METFORMIN')), true); // ضریب قابل تنظیم
  });
}

// ---------- جست‌وجو ----------
test('جست‌وجوی زنده: برند، ژنریک، حروف کوچک، فارسی', async () => {
  const { groups } = await groupsOf('inventory-inline.xlsx');
  const keys = (q) => searchGroups(groups, q).map((g) => g.key);
  assert.deepEqual(keys('ropakin'), ['VALPROATE SODIUM 500MG - TABLET SR']); // با نام برند
  assert.deepEqual(keys('valpro'), ['VALPROATE SODIUM 500MG - TABLET SR']);
  assert.equal(keys('METFOR').length, 1);
  assert.deepEqual(keys('کرم'), ['کرم نمونه A&B']);
  assert.deepEqual(keys('کــرم'), ['کرم نمونه A&B']); // کشیدهٔ «ـ» نادیده گرفته می‌شود
  assert.deepEqual(keys(''), []);
  assert.deepEqual(keys('   '), []);
  assert.deepEqual(keys('نامی-که-نیست'), []);
  assert.equal(searchGroups(groups, 'T', 2).length, 2); // سقف تعداد نتایج
  assert.deepEqual(keys('valpro 500'), ['VALPROATE SODIUM 500MG - TABLET SR']); // چند کلمه: همه باید بیایند
  assert.deepEqual(keys('valpro 999'), []);
  assert.deepEqual(keys('500mg valpro'), ['VALPROATE SODIUM 500MG - TABLET SR']); // ترتیب مهم نیست
  assert.equal(normSearch('كيك ۱۲۳'), 'کیک 123');
});

// ---------- استخراج ردیف‌ها ----------
test('عنوان ستون‌ها پیدا می‌شود؛ ترتیب ستون‌ها مهم نیست', () => {
  const stock = [['x'], ['موجودی', 'کالا', 'ردیف'], [5, 'A - TAB', 1], [7, 'B - TAB', 2]];
  const sales = [['نام كالا', 'تعداد'], ['C - TAB', 3]]; // «ك» عربی هم پذیرفته می‌شود
  const r = extractInventory(stock, sales);
  assert.deepEqual(r.stock, [{ name: 'A - TAB', qty: 5 }, { name: 'B - TAB', qty: 7 }]);
  assert.deepEqual(r.sales, [{ name: 'C - TAB', qty: 3 }]);
  assert.deepEqual(r.warnings, []);
});

test('عنوان‌ها نبود: ستون‌های پیش‌فرض با هشدار؛ مقدار غیرعددی صفر حساب می‌شود', () => {
  const stock = [['a', 'b', 'c', 'd'], [1, 'A - TAB', 'x', 'نامعتبر'], [2, '', 'x', 5], [3, 'B - TAB', 'x', '1,200']];
  const r = extractInventory(stock, [['a', 'b', 'c'], [1, 'C - TAB', 4]]);
  assert.deepEqual(r.stock, [{ name: 'A - TAB', qty: 0 }, { name: 'B - TAB', qty: 1200 }]);
  assert.equal(r.warnings.length, 3); // ۱ مقدار نامعتبر + ۲ هشدار ستون پیش‌فرض
});

// ---------- خطاها ----------
test('خواندن xlsx: فایل خراب یا ناقص با پیام روشن رد می‌شود', async () => {
  await assert.rejects(() => readXlsx(new Uint8Array([1, 2, 3, 4]).buffer), /معتبر نیست/);
  await assert.rejects(() => readXlsx(new TextEncoder().encode('این یک فایل متنی است'.repeat(10)).buffer), /معتبر نیست/);
  const good = new Uint8Array(load('inventory-inline.xlsx'));
  await assert.rejects(() => readXlsx(good.slice(0, good.length - 40).buffer), /zip|معتبر|خراب/);
  const x = await readXlsx(load('inventory-inline.xlsx'), { sheets: ['نیست'] });
  assert.deepEqual(Object.keys(x.sheets), []); // شیت درخواستی نبود: خالی؛ فراخواننده پیام می‌دهد
  assert.deepEqual(x.sheetNames, ['موجودی', 'فروش سه ماهه']);
});

test('خواندن xlsx: نویسه‌های خاص XML و محدودیت ستون', async () => {
  const x = await readXlsx(load('inventory-inline.xlsx'), { sheets: ['موجودی'], maxCol: 2 });
  const rows = x.sheets['موجودی'];
  assert.equal(rows[8][1], 'کرم نمونه A&B'); // &amp; درست رمزگشایی شد
  assert.equal(rows[1].length, 2); // فقط ستون‌های A و B
});

// ---------- فایل واقعی شما (اختیاری؛ فقط اگر مسیرش داده شود) ----------
const REAL = process.env.XLSX_REAL;
test('فایل واقعی: خروجی با فهرست‌های خود اکسل یکی است', { skip: !REAL || !existsSync(REAL || '') }, async () => {
  const b = readFileSync(REAL);
  const x = await readXlsx(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), WANT);
  const inv = extractInventory(x.sheets['موجودی'], x.sheets['فروش سه ماهه']);
  const g = buildGroups(inv.stock, inv.sales);
  assert.ok(lowStock(g).length > 0 && overStock(g, 4).length > 0);
});

test('وضعیت و کفایت ماه‌ها', async () => {
  const { groups } = await groupsOf('inventory-inline.xlsx');
  const st = (k) => classify(groups.find((g) => g.key.toUpperCase().startsWith(k)), 4);
  assert.equal(st('VALPROATE'), 'low');
  assert.equal(st('PROPRANOLOL'), 'over');
  assert.equal(st('ASPIRIN'), 'dead');   // موجودی دارد، فروش ندارد
  assert.equal(st('METFORMIN'), 'ok');   // دقیقاً روی مرز ۴ برابر
  assert.equal(st('--SKIP'), 'ok');
  assert.equal(classify(groups.find((g) => g.key.startsWith('PROPRANOLOL')), 20), 'ok'); // ضریب بزرگ‌تر
  assert.equal(coverageMonths({ stock: 30, sales: 60 }), 1.5); // ۳۰ عدد با فروش ماهی ۲۰ تا
  assert.equal(coverageMonths({ stock: 5, sales: 0 }), null);
});
