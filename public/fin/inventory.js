// گروه‌بندی بر اساس «ژنریک (دوز + شکل دارویی)» — پورت دقیق فرمول‌های فایل اکسل شما.
// نام کالا مثل «VALPROATE SODIUM 500MG ( ROPAKIN CHRONO ) - TABLET SR» است:
//   قبل از آخرین «(» = ژنریک و دوز، داخل پرانتز = برند، بعد از «)» و «-» = شکل دارویی
// کلید = «ژنریک و دوز - شکل». اگر برند/شکل پیدا نشود، کل نام (تمیزشده) کلید است.

// معادل TRIM اکسل: فقط فاصلهٔ معمولی؛ فاصله‌های پشت‌سرهم یکی می‌شود.
export const xlTrim = (s) => String(s ?? '').replace(/ {2,}/g, ' ').replace(/^ +| +$/g, '');

export function genericKey(rawName) {
  const j = xlTrim(rawName);
  if (j === '') return '';
  const k = j.lastIndexOf(')') + 1;                     // موقعیت (۱‌مبنا) آخرین «)»؛ ۰ = ندارد
  const l = k === 0 ? 0 : j.slice(0, k).lastIndexOf('(') + 1;
  let form = '';
  if (k !== 0 && l !== 0) {
    const rest = xlTrim(j.slice(k));
    if (rest.startsWith('-')) form = xlTrim(rest.slice(1));
  }
  if (form === '') return j;
  return xlTrim(j.slice(0, l - 1)) + ' - ' + form;
}

const up = (s) => s.toUpperCase();
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// stockRows: [{name, qty, value?}]  salesRows: [{name, qty}]  (value = ارزش انبار به قیمت خرید، اختیاری)
// خروجی: آرایهٔ گروه‌ها به ترتیب اولین ظهور (اول موجودی، بعد فروش)
export function buildGroups(stockRows, salesRows) {
  const map = new Map(); // کلید بزرگ‌شده -> گروه
  const get = (key) => {
    const id = up(key);
    let g = map.get(id);
    if (!g) { g = { key, stock: 0, sales: 0, val: 0, inStock: false, inSales: false, rows: [] }; map.set(id, g); }
    return g;
  };
  for (const r of stockRows) {
    const key = genericKey(r.name);
    if (!key) continue;
    const g = get(key); const q = num(r.qty);
    g.stock += q; g.val += num(r.value); g.inStock = true; g.rows.push({ n: xlTrim(r.name), s: q, v: 0 });
  }
  for (const r of salesRows) {
    const key = genericKey(r.name);
    if (!key) continue;
    const g = get(key); const q = num(r.qty);
    g.sales += q; g.inSales = true;
    const n = xlTrim(r.name);
    const row = g.rows.find((x) => x.n === n);
    if (row) row.v += q; else g.rows.push({ n, s: 0, v: q });
  }
  return [...map.values()];
}

const excluded = (key) => key.startsWith('--');

// کمبود: جمع موجودی کمتر از فروش سه‌ماهه (فقط ژنریک‌هایی که در فروش آمده‌اند)
export function lowStock(groups) {
  return groups
    .filter((g) => g.inSales && !excluded(g.key) && g.stock < g.sales)
    .map((g) => ({ key: g.key, stock: g.stock, sales: g.sales, shortage: g.sales - g.stock, val: g.val }));
}

// مازاد: موجودی بیشتر از «ضریب × فروش سه‌ماهه» (فقط ژنریک‌هایی که موجودی مثبت دارند)
export function overStock(groups, factor = 4) {
  return groups
    .filter((g) => g.inStock && !excluded(g.key) && g.stock > 0 && g.stock > factor * g.sales)
    .map((g) => ({ key: g.key, stock: g.stock, sales: g.sales, ratio: g.sales === 0 ? null : g.stock / g.sales, val: g.val }));
}

// متن برای جست‌وجو: حروف بزرگ، ی/ک عربی ← فارسی، ارقام فارسی/عربی ← انگلیسی
export function normSearch(s) {
  return String(s ?? '')
    .replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c))
    .replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/ـ/g, '').replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ').trim().toUpperCase();
}

// وضعیت یک ژنریک: کمبود / مازاد / راکد (موجودی دارد ولی فروش سه‌ماهه ندارد) / متعادل
export function classify(g, factor = 4) {
  if (g.inSales && !excluded(g.key) && g.stock < g.sales) return 'low';
  if (g.inStock && !excluded(g.key) && g.stock > 0 && g.stock > factor * g.sales) return g.sales === 0 ? 'dead' : 'over';
  return 'ok';
}
// موجودی برای چند ماه فروش کافی است (فروش ماهانه = فروش سه‌ماهه ÷ ۳)؛ بدون فروش: null
export const coverageMonths = (g) => (g.sales > 0 ? g.stock / (g.sales / 3) : null);

// جست‌وجوی زنده در نام ژنریک و نام همهٔ برندها؛ چند کلمه = همه باید بیایند
export function searchGroups(groups, query, limit = 50) {
  const words = normSearch(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  for (const g of groups) {
    if (g._s === undefined) Object.defineProperty(g, '_s', { value: normSearch(g.key + ' ' + g.rows.map((r) => r.n).join(' ')), enumerable: false });
    if (words.every((w) => g._s.includes(w))) hits.push(g);
  }
  const first = words[0];
  hits.sort((a, b) => (normSearch(a.key).startsWith(first) ? 0 : 1) - (normSearch(b.key).startsWith(first) ? 0 : 1) || a.key.localeCompare(b.key));
  return hits.slice(0, limit);
}

// ---------- استخراج ردیف‌ها از شیت‌های خام ----------
const normHeader = (s) => String(s ?? '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();

function findColumns(rows, nameHeader, qtyHeader, fallbackName, fallbackQty, valueHeader = null) {
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const row = rows[r] || [];
    const norm = row.map(normHeader);
    const n = norm.indexOf(nameHeader), q = norm.indexOf(qtyHeader);
    if (n >= 0 && q >= 0) return { header: r, name: n, qty: q, value: valueHeader ? norm.indexOf(valueHeader) : -1, byHeader: true };
  }
  return { header: 0, name: fallbackName, qty: fallbackQty, value: -1, byHeader: false };
}

function takeRows(rows, cols, warnings, label) {
  const out = [];
  let badQty = 0;
  for (let r = cols.header + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    const name = row[cols.name];
    if (name == null || String(name).trim() === '') continue;
    const raw = row[cols.qty];
    let qty = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(/,/g, ''));
    if (!Number.isFinite(qty)) { qty = 0; badQty++; }
    const item = { name: String(name), qty };
    if (cols.value >= 0 && typeof row[cols.value] === 'number') item.value = row[cols.value];
    out.push(item);
  }
  if (badQty) warnings.push(`${badQty} ردیف ${label} مقدار عددی نداشت و صفر حساب شد.`);
  if (!cols.byHeader) warnings.push(`عنوان ستون‌های «${label}» پیدا نشد؛ ستون‌های پیش‌فرض (نام: B، مقدار: ${label === 'موجودی' ? 'D' : 'C'}) استفاده شد.`);
  return out;
}

// stockSheet: شیت «موجودی» (ستون‌ها: کالا، موجودی)   salesSheet: شیت «فروش سه ماهه» (ستون‌ها: نام کالا، تعداد)
export function extractInventory(stockSheet, salesSheet) {
  const warnings = [];
  const stock = takeRows(stockSheet, findColumns(stockSheet, 'کالا', 'موجودی', 1, 3, 'ارزش انبار(خرید)'), warnings, 'موجودی');
  const sales = takeRows(salesSheet, findColumns(salesSheet, 'نام کالا', 'تعداد', 1, 2), warnings, 'فروش');
  return { stock, sales, warnings };
}

// ---------- فرمت فشردهٔ ذخیره‌سازی ----------
// گروه: [کلید، موجودی، فروش، ارزش خرید (ریال، صحیح)، پرچم‌ها (۱=در موجودی، ۲=در فروش)، [[نام، موجودی، فروش], ...]]
export function toCompact(groups) {
  return groups.map((g) => [g.key, g.stock, g.sales, Math.round(g.val), (g.inStock ? 1 : 0) | (g.inSales ? 2 : 0),
    g.rows.map((r) => [r.n, r.s, r.v])]);
}
export function fromCompact(arr) {
  return arr.map((c) => ({
    key: c[0], stock: c[1], sales: c[2], val: c[3], inStock: !!(c[4] & 1), inSales: !!(c[4] & 2),
    rows: c[5].map((r) => ({ n: r[0], s: r[1], v: r[2] })),
  }));
}
// تکه‌تکه کردن برای آپلود (هر تکه یک متن JSON با اندازهٔ محدود)
export function chunkCompact(compact, maxChars = 60000) {
  const chunks = []; let cur = []; let size = 0;
  for (const g of compact) {
    const len = JSON.stringify(g).length;
    if (cur.length && size + len > maxChars) { chunks.push(JSON.stringify(cur)); cur = []; size = 0; }
    cur.push(g); size += len;
  }
  if (cur.length) chunks.push(JSON.stringify(cur));
  return chunks;
}
