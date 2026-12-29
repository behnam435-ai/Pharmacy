import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCalendar } from '../../server/finance/lib/calendar.js';
import {
  buildForecast, computeAverage, evaluateNewCheck, monthlyTotals, projectedBalanceFor, roundDiv,
} from '../../server/finance/lib/forecast.js';

const M = 1_000_000;
// ۲۰۲۶-۱۱-۲۲ یکشنبه (=۱۴۰۵/۰۹/۰۱)؛ ۲۶ پنجشنبه؛ ۲۷ جمعه؛ ۲۸ شنبه
const cal = makeCalendar();
const TODAY = '2026-11-22';

const baseSales = () => new Map([
  ['2026-11-18', 50 * M], ['2026-11-19', 50 * M], ['2026-11-21', 50 * M], ['2026-11-22', 50 * M],
]);

function input(over = {}) {
  return {
    today: TODAY,
    calendar: cal,
    anchor: { balance: 100 * M, date: TODAY, enteredHour: 9 },
    sales: baseSales(),
    checks: [],
    settings: { depositPct: 70, delayDays: 1, avgWindow: 4, cutoffHour: 13, horizonDays: 10, safetyMargin: 0 },
    ...over,
  };
}
const row = (f, date) => f.days.find((d) => d.date === date);

// ---- میانگین فروش ----
test('میانگین: تعطیل (جمعه) و روز بدون ثبت وارد نمی‌شود', () => {
  const s = new Map([
    ['2026-11-16', 40 * M], ['2026-11-17', 60 * M], ['2026-11-18', 50 * M],
    ['2026-11-20', 999 * M], // جمعه: نباید حساب شود
  ]);
  const a = computeAverage(s, cal, TODAY, 30);
  assert.equal(a.value, 50 * M);
  assert.equal(a.count, 3);
});

test('میانگین فقط آخرین N روز کاری ثبت‌شده را می‌گیرد', () => {
  const s = new Map();
  // ۳۵ روز کاری: ۵ روز قدیمی ۱ تومان، ۳۰ روز جدید ۱۰۰
  let d = new Date(Date.UTC(2026, 9, 1));
  const days = [];
  while (days.length < 35) {
    const iso = d.toISOString().slice(0, 10);
    if (cal.isRegularWorkingDay(iso)) days.push(iso);
    d = new Date(d.getTime() + 86400000);
  }
  days.forEach((iso, i) => s.set(iso, i < 5 ? 1 : 100));
  const a = computeAverage(s, cal, days[34], 30);
  assert.equal(a.count, 30);
  assert.equal(a.value, 100);
});

test('میانگین بدون داده: null (نه صفر)', () => {
  const a = computeAverage(new Map(), cal, TODAY, 30);
  assert.equal(a.value, null);
});

test('گرد کردن درصد به تومان صحیح', () => {
  assert.equal(roundDiv(50 * M, 70), 35 * M);
  assert.equal(roundDiv(1, 50), 1); // 0.5 -> 1
  assert.equal(roundDiv(1, 49), 0);
});

// ---- زنجیرهٔ موجودی ----
test('موجودی روزانه: واریزی فردا، زنجیره‌ای', () => {
  const f = buildForecast(input());
  assert.equal(f.ok, true);
  assert.equal(row(f, '2026-11-22').closing, 100 * M);
  assert.equal(row(f, '2026-11-23').inflow, 35 * M);
  assert.equal(row(f, '2026-11-23').closing, 135 * M);
  assert.equal(row(f, '2026-11-24').closing, 170 * M);
  assert.equal(row(f, '2026-11-26').closing, 240 * M);
  // فروش پنجشنبه -> واریز جمعه (روز تعطیل هم حساب می‌شود)
  assert.equal(row(f, '2026-11-27').inflow, 35 * M);
  assert.equal(row(f, '2026-11-27').closing, 275 * M);
  // فروش جمعه پیش‌بینی صفر است -> واریز شنبه صفر
  assert.equal(row(f, '2026-11-28').inflow, 0);
  assert.equal(row(f, '2026-11-28').closing, 275 * M);
  assert.equal(row(f, '2026-11-29').closing, 310 * M);
});

test('فروش فردا در موجودی مبنا حساب نمی‌شود؛ فروش روز مبنا فردا می‌آید', () => {
  const f = buildForecast(input());
  assert.equal(row(f, '2026-11-22').inflow, 0);
  assert.deepEqual(row(f, '2026-11-23').depositFrom, { date: '2026-11-22', source: 'actual' });
});

test('فروش واقعی جایگزین پیش‌بینی می‌شود، نه جمع', () => {
  const s = baseSales();
  s.set('2026-11-23', 80 * M);
  const f = buildForecast(input({ sales: s }));
  assert.equal(row(f, '2026-11-24').inflow, 56 * M); // 70% از ۸۰، نه ۸۰+۵۰
  assert.equal(row(f, '2026-11-24').depositFrom.source, 'actual');
  // فروش ثبت‌شدهٔ آینده در میانگین دخالت ندارد
  assert.equal(f.avg.value, 50 * M);
});

test('تغییر درصد واریزی، همهٔ پیش‌بینی‌ها را دوباره حساب می‌کند', () => {
  const a = buildForecast(input());
  const b = buildForecast(input({ settings: { ...input().settings, depositPct: 50 } }));
  assert.equal(row(a, '2026-11-23').inflow, 35 * M);
  assert.equal(row(b, '2026-11-23').inflow, 25 * M);
  assert.notEqual(row(a, '2026-11-29').closing, row(b, '2026-11-29').closing);
});

test('تأخیر ۲ روزه: فروش روز قبل از مبنا هم وارد می‌شود', () => {
  const s = baseSales();
  s.set('2026-11-21', 80 * M);
  const f = buildForecast(input({ sales: s, settings: { ...input().settings, delayDays: 2 } }));
  assert.equal(row(f, '2026-11-22').inflow, 0);
  assert.equal(row(f, '2026-11-23').inflow, 56 * M);
  assert.equal(row(f, '2026-11-23').depositFrom.date, '2026-11-21');
  assert.equal(row(f, '2026-11-24').inflow, 35 * M); // فروش ۲۲
});

// ---- چک‌ها ----
test('چک سررسید جمعه -> شنبه کسر می‌شود', () => {
  const f = buildForecast(input({ checks: [{ id: 1, amount: 100 * M, due_date: '2026-11-27', status: 'registered' }] }));
  assert.equal(row(f, '2026-11-27').outflow, 0);
  assert.equal(row(f, '2026-11-27').closing, 275 * M);
  assert.equal(row(f, '2026-11-28').outflow, 100 * M);
  assert.equal(row(f, '2026-11-28').closing, 175 * M);
});

test('چک قبل از تاریخ مبنا کسر نمی‌شود', () => {
  const f = buildForecast(input({ checks: [{ id: 1, amount: 30 * M, due_date: '2026-11-21', status: 'registered' }] }));
  assert.equal(row(f, '2026-11-22').closing, 100 * M);
  assert.equal(f.counted.length, 0);
});

test('چک روز مبنا: قبل از ساعت قطع کسر می‌شود، بعد از آن نه', () => {
  const chk = [{ id: 1, amount: 30 * M, due_date: TODAY, status: 'registered' }];
  const early = buildForecast(input({ checks: chk }));
  const late = buildForecast(input({ checks: chk, anchor: { balance: 100 * M, date: TODAY, enteredHour: 15 } }));
  assert.equal(row(early, TODAY).closing, 70 * M);
  assert.equal(row(late, TODAY).closing, 100 * M);
});

test('چک لغوشده نادیده گرفته می‌شود؛ پرداخت‌شدهٔ آینده همچنان کسر می‌شود', () => {
  const f = buildForecast(input({ checks: [
    { id: 1, amount: 30 * M, due_date: '2026-11-24', status: 'cancelled' },
    { id: 2, amount: 20 * M, due_date: '2026-11-24', status: 'paid' },
  ] }));
  assert.equal(row(f, '2026-11-24').outflow, 20 * M);
});

test('کسری: اولین روز منفی و مقدار کسری', () => {
  const f = buildForecast(input({
    anchor: { balance: 10 * M, date: TODAY, enteredHour: 9 },
    checks: [{ id: 1, amount: 100 * M, due_date: '2026-11-24', status: 'registered' }],
  }));
  assert.deepEqual(f.firstNegative, { date: '2026-11-24', shortfall: 20 * M });
  assert.deepEqual(f.negativeDays, ['2026-11-24']);
  assert.deepEqual(f.min, { date: '2026-11-24', balance: -20 * M });
  assert.equal(f.warnings.some((w) => w.code === 'shortfall'), true);
});

test('موجودی پایان ماه شمسی (آذر ۱۴۰۵ تا ۳۰ آذر)', () => {
  const f = buildForecast(input({ settings: { ...input().settings, horizonDays: 40 } }));
  assert.equal(typeof f.monthEnds['1405-09'], 'number');
});

// ---- داده ناقص ----
test('بدون موجودی مبنا یا درصد واریزی: پیش‌بینی نمی‌دهد و علت را اعلام می‌کند', () => {
  assert.deepEqual(buildForecast(input({ anchor: null })).missing, ['anchor']);
  const s = { ...input().settings, depositPct: null };
  assert.deepEqual(buildForecast(input({ settings: s })).missing, ['depositPct']);
  assert.equal(buildForecast(input({ anchor: null })).ok, false);
});

test('هشدار داده ناقص: بدون فروش، فروش کم، فروش قدیمی', () => {
  const none = buildForecast(input({ sales: new Map() }));
  assert.equal(none.isEstimate, true);
  assert.equal(none.warnings[0].code, 'no_sales_data');
  assert.equal(row(none, '2026-11-24').inflow, 0);

  const few = buildForecast(input({ settings: { ...input().settings, avgWindow: 30 } }));
  assert.equal(few.warnings.some((w) => w.code === 'few_sales_records'), true);

  const stale = buildForecast(input({ sales: new Map([['2026-10-01', 50 * M], ['2026-10-04', 50 * M]]), settings: { ...input().settings, avgWindow: 2 } }));
  assert.equal(stale.warnings.some((w) => w.code === 'no_recent_sales'), true);

  const ok = buildForecast(input());
  assert.equal(ok.isEstimate, false);
});

// ---- چک جدید ----
test('بررسی چک جدید: موجودی قبل و بعد از پرداخت', () => {
  const r = evaluateNewCheck(input(), { amount: 80 * M, due_date: '2026-11-25' });
  assert.equal(r.status, 'evaluated');
  assert.equal(r.balanceOnDebitBefore, 205 * M);
  assert.equal(r.balanceOnDebitAfter, 125 * M);
  assert.equal(r.verdict, 'ok');
});

test('بررسی چک جدید: کسری در روز سررسید', () => {
  const r = evaluateNewCheck(input(), { amount: 300 * M, due_date: '2026-11-25' });
  assert.equal(r.verdict, 'shortfall_on_due');
  assert.equal(r.balanceOnDebitAfter, -95 * M);
});

test('بررسی چک جدید: منفی‌شدن در روزهای بعد', () => {
  const existing = [{ id: 1, amount: 280 * M, due_date: '2026-11-29', status: 'registered' }];
  const r = evaluateNewCheck(input({ checks: existing }), { amount: 100 * M, due_date: '2026-11-24' });
  assert.equal(r.balanceOnDebitAfter, 70 * M);
  assert.equal(r.verdict, 'shortfall_later');
  assert.equal(r.firstNewNegative, '2026-11-29');
});

test('بررسی چک جدید: سقف ماهانه (بر اساس ماه سررسید)', () => {
  const existing = [
    { id: 1, amount: 150 * M, due_date: '2026-11-25', status: 'registered' }, // آذر ۱۴۰۵
    { id: 2, amount: 999 * M, due_date: '2026-12-25', status: 'registered' }, // دی؛ ربطی ندارد
    { id: 3, amount: 500 * M, due_date: '2026-11-26', status: 'cancelled' },
  ];
  const r = evaluateNewCheck(input({ checks: existing }), { amount: 80 * M, due_date: '2026-11-30' }, { '1405-09': 200 * M });
  assert.deepEqual(r.limit, { monthKey: '1405-09', before: 150 * M, after: 230 * M, limit: 200 * M, exceeded: true, over: 30 * M });
  const free = evaluateNewCheck(input({ checks: existing }), { amount: 10 * M, due_date: '2026-11-30' }, { '1405-09': 200 * M });
  assert.equal(free.limit.exceeded, false);
  const nolimit = evaluateNewCheck(input({ checks: existing }), { amount: 10 * M, due_date: '2026-11-30' }, {});
  assert.equal(nolimit.limit.limit, null);
});

test('بررسی چک جدید با سررسید قبل از موجودی مبنا', () => {
  const r = evaluateNewCheck(input(), { amount: 10 * M, due_date: '2026-11-20' });
  assert.equal(r.status, 'before_anchor');
});

test('جمع ماهانهٔ چک‌ها', () => {
  const t = monthlyTotals([
    { amount: 10, due_date: '2026-11-25', status: 'registered' },
    { amount: 5, due_date: '2026-11-21', status: 'paid' },
    { amount: 7, due_date: '2026-11-21', status: 'cancelled' },
    { amount: 3, due_date: '2026-11-22', status: 'registered' },
  ]);
  assert.deepEqual(t, { '1405-09': 13, '1405-08': 5 });
});

// ---- موجودی پیش‌بینی امروز ----
test('موجودی پیش‌بینی امروز: موارد مرزی (در بازه، قبل، بعد، بدون پیش‌بینی)', () => {
  const f = buildForecast(input({ settings: { ...input().settings, horizonDays: 10 } }));
  assert.deepEqual(projectedBalanceFor(f, null, '2026-11-25'), {
    amount: 205 * M, date: '2026-11-25', source: 'forecast', estimated: false,
  });
  const estimate = buildForecast(input({ sales: new Map() }));
  assert.deepEqual(projectedBalanceFor(estimate, null, TODAY), {
    amount: 100 * M, date: TODAY, source: 'forecast', estimated: true,
  });
  // امروز قبل از اولین روز پیش‌بینی
  assert.deepEqual(projectedBalanceFor(f, null, '2026-11-20'), {
    amount: row(f, '2026-11-22').closing, date: '2026-11-22', source: 'anchor', estimated: false,
  });
  // امروز بعد از آخرین روز پیش‌بینی (۲۰۲۶-۱۱-۲۲ + ۱۰ روز = ۲۰۲۶-۱۲-۰۲)
  assert.deepEqual(projectedBalanceFor(f, null, '2027-01-01'), {
    amount: row(f, '2026-12-02').closing, date: '2026-12-02', source: 'forecast_end', estimated: false,
  });
  // پیش‌بینی ممکن نیست: افت به موجودی مبنا
  const anchor = { balance: 123 * M, date: '2026-11-20', enteredHour: 9 };
  assert.deepEqual(projectedBalanceFor({ ok: false, missing: ['depositPct'] }, anchor, TODAY), {
    amount: 123 * M, date: '2026-11-20', source: 'anchor', estimated: false,
  });
  assert.equal(projectedBalanceFor({ ok: false, missing: ['anchor'] }, null, TODAY), null);
});

// ---- پرداخت‌های ماهانه ----
const rec = (over = {}) => ({
  id: 'rc:rent:1405-09', type: 'rent', label: 'اجاره', amount: 50 * M, due_date: '2026-11-27', ...over,
});

test('پرداخت ماهانه: سررسید جمعه/تعطیل مثل چک به روز بانکی بعد منتقل می‌شود', () => {
  const friday = buildForecast(input({ recurring: [rec()] }));
  assert.equal(row(friday, '2026-11-27').outflow, 0);
  assert.equal(row(friday, '2026-11-27').recurringOutflow, 0);
  assert.deepEqual(row(friday, '2026-11-27').recurring, []);
  assert.equal(row(friday, '2026-11-28').recurringOutflow, 50 * M);
  assert.deepEqual(row(friday, '2026-11-28').recurring, [
    { id: 'rc:rent:1405-09', type: 'rent', label: 'اجاره', amount: 50 * M },
  ]);
  assert.equal(row(friday, '2026-11-28').closing, 225 * M);
  assert.deepEqual(friday.recurringCounted, [{ id: 'rc:rent:1405-09', debit: '2026-11-28', type: 'rent' }]);
  assert.deepEqual(friday.counted, []);

  // تعطیل رسمی پنجشنبه + جمعه → شنبه
  const calHoliday = makeCalendar({ holidays: [{ date: '2026-11-26', title: 'تعطیل', kind: 'official', is_working_day: 0, sales_factor: null }] });
  const holiday = buildForecast(input({ calendar: calHoliday, recurring: [rec({ due_date: '2026-11-26' })] }));
  assert.equal(row(holiday, '2026-11-26').recurringOutflow, 0);
  assert.equal(row(holiday, '2026-11-27').recurringOutflow, 0);
  assert.equal(row(holiday, '2026-11-28').recurringOutflow, 50 * M);
});

test('پرداخت ماهانه: قاعدهٔ ساعت قطع و تاریخ مبنا مثل چک است', () => {
  const dueToday = rec({ due_date: TODAY, amount: 30 * M });
  const early = buildForecast(input({ recurring: [dueToday], anchor: { balance: 100 * M, date: TODAY, enteredHour: 9 } }));
  const late = buildForecast(input({ recurring: [dueToday], anchor: { balance: 100 * M, date: TODAY, enteredHour: 15 } }));
  assert.equal(row(early, TODAY).closing, 70 * M);
  assert.equal(row(early, TODAY).recurringOutflow, 30 * M);
  assert.equal(row(late, TODAY).closing, 100 * M);
  assert.equal(row(late, TODAY).recurringOutflow, 0);
  assert.equal(row(late, TODAY).closing === 100 * M, true);
  // قبل از تاریخ مبنا کسر نمی‌شود
  const before = buildForecast(input({ recurring: [rec({ due_date: '2026-11-21' })] }));
  assert.equal(before.recurringCounted.length, 0);
});

test('پرداخت ماهانه: خروجی روز، جمع ماه و فیلدهای چک دست‌نخورده می‌مانند', () => {
  const checks = [{ id: 7, amount: 20 * M, due_date: '2026-11-28', status: 'registered' }];
  const recurring = [rec({ due_date: '2026-11-28' })];
  const f = buildForecast(input({ checks, recurring }));
  const d28 = row(f, '2026-11-28');
  assert.equal(d28.outflow, 70 * M);
  assert.equal(d28.recurringOutflow, 50 * M);
  assert.deepEqual(d28.checkIds, [7]); // شناسهٔ پرداخت ماهانه در checkIds نمی‌آید
  assert.deepEqual(d28.recurring, [{ id: 'rc:rent:1405-09', type: 'rent', label: 'اجاره', amount: 50 * M }]);
  assert.equal(d28.closing, 275 * M - 70 * M);
  assert.deepEqual(f.counted, [{ id: 7, debit: '2026-11-28' }]);
  assert.deepEqual(f.recurringCounted, [{ id: 'rc:rent:1405-09', debit: '2026-11-28', type: 'rent' }]);

  const settings = { ...input().settings, horizonDays: 40 };
  const withRec = buildForecast(input({ settings, recurring: [rec({ due_date: '2026-11-28' })] }));
  const without = buildForecast(input({ settings }));
  assert.equal(withRec.monthEnds['1405-09'], without.monthEnds['1405-09'] - 50 * M);
});

test('جمع ماهانه با پرداخت‌های ماهانه و سازگاری تک‌آرگومانی', () => {
  assert.deepEqual(monthlyTotals([
    { amount: 10, due_date: '2026-11-25', status: 'registered' },
  ]), { '1405-09': 10 });
  const t = monthlyTotals(
    [{ amount: 10, due_date: '2026-11-25', status: 'registered' }],
    [
      { id: 'rc:rent:1405-09', type: 'rent', label: 'اجاره', amount: 50, due_date: '2026-11-23' },
      // انتقال از ماه ۳۰روزه به اول ماه بعد (۱ دی ۱۴۰۵ = ۲۰۲۶-۱۲-۲۲) → در ماه بعد جمع می‌شود
      { id: 'rc:salary:1405-09', type: 'salary', label: 'حقوق', amount: 20, due_date: '2026-12-22' },
    ],
  );
  assert.deepEqual(t, { '1405-09': 60, '1405-10': 20 });
});

test('بررسی چک جدید: سقف ماهانه شامل پرداخت‌های ماهانه است', () => {
  const inputRec = input({ recurring: [rec({ due_date: '2026-11-25', amount: 150 * M })] });
  const r = evaluateNewCheck(inputRec, { amount: 80 * M, due_date: '2026-11-25' }, { '1405-09': 200 * M });
  assert.deepEqual(r.limit, {
    monthKey: '1405-09', before: 150 * M, after: 230 * M, limit: 200 * M, exceeded: true, over: 30 * M,
  });
  assert.equal(r.balanceOnDebitBefore, 55 * M); // ۲۰۵ − ۱۵۰
  assert.equal(r.balanceOnDebitAfter, -25 * M);
  assert.equal(r.verdict, 'shortfall_on_due');
});
