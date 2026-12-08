import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatch } from '../../server/finance/api.js';
import { ApiError } from '../../server/finance/lib/validate.js';
import { makeDb } from './helpers/d1shim.js';
import { jalaliMonthLength } from '../../server/finance/lib/jalali.js';

const M = 1_000_000;
// ۱۴۰۵/۰۹/۰۱ یکشنبه ساعت ۹ صبح تهران
const NOW = new Date('2026-11-22T05:30:00Z');

function ctx(db = makeDb(), extra = {}) {
  return { db, now: () => NOW, ...extra };
}
const api = (c, name, body) => dispatch(name, body, c);
async function rejects(promise, code) {
  await assert.rejects(promise, (e) => e instanceof ApiError && (code ? e.code === code : true), code);
}

async function seedHealthy(c, { balance = 100 * M } = {}) {
  await api(c, 'settings.save', { settings: { horizon_days: 30 } });   // واریز ۱۰۰٪ و میانگین ۲۵ روز کاری ثابت‌اند؛ فروش ۳۵م = همان ۵۰م × ۷۰٪ قبلی
  for (let t = Date.parse('2026-10-10T12:00:00Z'); t <= Date.parse('2026-11-22T12:00:00Z'); t += 864e5) {   // بیش از ۲۵ روز کاری فروش (جمعه‌ها نه)
    const dt = new Date(t); if (dt.getUTCDay() === 5) continue;
    await api(c, 'sales.save', { date: dt.toISOString().slice(0, 10), amount: 35 * M });
  }
  await api(c, 'balance.set', { balance });
}

// ---------- چک‌ها ----------
test('چک: ثبت، فهرست ماهانه، ویرایش، وضعیت، حذف با تأیید', async () => {
  const c = ctx();
  const { id } = await api(c, 'checks.save', { payee: 'بهستان', amount: 80 * M, due_date: '2026-12-13', description: 'تست' });
  assert.ok(id > 0);
  // ۲۲ آذر ۱۴۰۵ = ۱۳ دسامبر ۲۰۲۶
  const list = await api(c, 'checks.list', { jy: 1405, jm: 9 });
  assert.equal(list.count, 1);
  assert.equal(list.total, 80 * M);
  assert.equal((await api(c, 'checks.list', { jy: 1405, jm: 10 })).count, 0);

  await api(c, 'checks.save', { id, payee: 'بهستان', amount: 90 * M, due_date: '2026-12-13' });
  assert.equal((await api(c, 'checks.list', {})).checks[0].amount, 90 * M);

  await api(c, 'checks.setStatus', { id, status: 'paid' });
  const paid = (await api(c, 'checks.list', { status: 'paid' })).checks[0];
  assert.equal(paid.paid_date, '2026-11-22');
  await api(c, 'checks.setStatus', { id, status: 'cancelled' });
  assert.equal((await api(c, 'checks.list', { jy: 1405, jm: 9 })).total, 0); // لغوشده جمع نمی‌شود

  await rejects(api(c, 'checks.delete', { id }), 'confirm_required');
  assert.equal((await api(c, 'checks.list', {})).checks.length, 1);
  await api(c, 'checks.delete', { id, confirm: true });
  assert.equal((await api(c, 'checks.list', {})).checks.length, 0);
  await rejects(api(c, 'checks.delete', { id, confirm: true }), 'not_found');
});

test('چک: اعتبارسنجی ورودی', async () => {
  const c = ctx();
  const ok = { payee: 'الف', amount: 10 * M, due_date: '2026-12-13' };
  await rejects(api(c, 'checks.save', { ...ok, amount: -5 }));
  await rejects(api(c, 'checks.save', { ...ok, amount: 0 }));
  await rejects(api(c, 'checks.save', { ...ok, amount: 1.5 }));
  await rejects(api(c, 'checks.save', { ...ok, amount: 'abc' }));
  await rejects(api(c, 'checks.save', { ...ok, amount: 1e15 }));
  await rejects(api(c, 'checks.save', { ...ok, due_date: '2026-02-30' }));
  await rejects(api(c, 'checks.save', { ...ok, due_date: '1405/09/01' }));
  await rejects(api(c, 'checks.save', { ...ok, payee: '   ' }));
  await rejects(api(c, 'checks.save', { ...ok, status: 'hacked' }));
  await rejects(api(c, 'checks.save', { ...ok, id: 999 }), 'not_found');
  await rejects(api(c, 'checks.setStatus', { id: 999, status: 'paid' }), 'not_found');
  // مبلغ رشته‌ای با ارقام فارسی و جداکننده پذیرفته می‌شود
  const { id } = await api(c, 'checks.save', { ...ok, amount: '۸۰٬۰۰۰٬۰۰۰' });
  assert.equal((await api(c, 'checks.list', {})).checks[0].amount, 80 * M);
  assert.ok(id);
});

test('امنیت SQL: متن مخرب ذخیره می‌شود نه اجرا؛ جست‌وجو escape می‌شود', async () => {
  const c = ctx();
  const evil = "x'); DROP TABLE checks;--";
  await api(c, 'checks.save', { payee: evil, amount: 1 * M, due_date: '2026-12-13' });
  await api(c, 'checks.save', { payee: '100% دارو', amount: 2 * M, due_date: '2026-12-14' });
  await api(c, 'checks.save', { payee: 'شرکت الف', amount: 3 * M, due_date: '2026-12-15' });
  const all = await api(c, 'checks.list', {});
  assert.equal(all.checks.length, 3);
  assert.equal(all.checks[0].payee, evil);
  assert.equal((await api(c, 'checks.list', { q: '%' })).checks.length, 1); // فقط «100% دارو»
  assert.equal((await api(c, 'checks.list', { q: '_' })).checks.length, 0);
  assert.equal((await api(c, 'checks.list', { q: 'الف' })).checks.length, 1);
  await rejects(api(c, 'checks.list', { status: "paid' OR '1'='1" }));
});

// ---------- تنظیمات، موجودی، فروش ----------
test('تنظیمات: مفروضات ثابت، سقف تکی، ذخیره و رد مقدار نامعتبر', async () => {
  const c = ctx();
  const g = await api(c, 'settings.get', {});
  assert.equal(g.settings.deposit_ratio, 100);          // ثابت‌ها
  assert.deepEqual(g.missing, []);
  assert.equal(g.settings.deposit_delay_days, 1);
  assert.equal(g.settings.average_window, 25);
  assert.equal(g.settings.cheque_cutoff_hour, 13);
  assert.equal(g.settings.holiday_sales_factor, 0);
  assert.deepEqual(g.settings.weekly_off_days, [5]);
  await api(c, 'settings.save', { settings: { deposit_ratio: 70, weekly_off_days: [5, 4], safety_margin: '۲۰۰۰۰۰۰۰' } });
  const s = (await api(c, 'settings.get', {})).settings;
  assert.equal(s.deposit_ratio, 100);                   // مقدار ثابت با ذخیره عوض نمی‌شود
  assert.deepEqual(s.weekly_off_days, [5]);
  assert.equal(s.safety_margin, 20 * M);
  await api(c, 'settings.save', { settings: { monthly_limit: 600 * M } });
  assert.equal((await api(c, 'settings.get', {})).settings.monthly_limit, 600 * M);
  await rejects(api(c, 'settings.save', { settings: { monthly_limit: -1 } }));
  await rejects(api(c, 'settings.save', { settings: { deposit_ratio: 101 } }));
  await rejects(api(c, 'settings.save', { settings: { deposit_delay_days: -1 } }));
  await rejects(api(c, 'settings.save', { settings: { evil: 1 } }), 'unknown_setting');
  await rejects(api(c, 'settings.save', { settings: { weekly_off_days: [9] } }));
});

test('سقف تکی: برای همه‌ی ماه‌ها یکی است و روی داشبورد و تقویم اعمال می‌شود', async () => {
  const c = ctx();
  await seedHealthy(c);
  await api(c, 'checks.save', { payee: 'الف', amount: 60 * M, due_date: '2026-11-25' });
  await api(c, 'settings.save', { settings: { monthly_limit: 100 * M } });
  const d = await api(c, 'dashboard', {});
  assert.equal(d.checks_this_month.limit, 100 * M);
  assert.equal(d.checks_next_month.limit, 100 * M);
  assert.equal((await api(c, 'calendar', { jy: 1405, jm: 9 })).limit, 100 * M);
  assert.equal((await api(c, 'calendar', { jy: 1406, jm: 2 })).limit, 100 * M);
});

test('موجودی: ثبت با ساعت، رد آینده، تاریخچه', async () => {
  const c = ctx();
  const r = await api(c, 'balance.set', { balance: '۱۰۰٬۰۰۰٬۰۰۰' });
  assert.equal(r.balance, 100 * M);
  assert.equal(r.date, '2026-11-22');
  assert.equal(r.hour, 9);
  await rejects(api(c, 'balance.set', { balance: 1, date: '2026-11-23' }), 'future_balance');
  await rejects(api(c, 'balance.set', { balance: 'x' }));
  await api(c, 'balance.set', { balance: 90 * M, date: '2026-11-21' });
  const g = await api(c, 'balance.get', {});
  assert.equal(g.current.balance, 90 * M); // آخرین ثبت، مبنای پیش‌بینی
  assert.equal(g.history.length, 2);
});

test('فروش: ثبت/جایگزینی/حذف و رد روز آینده', async () => {
  const c = ctx();
  await api(c, 'sales.save', { date: '2026-11-21', amount: 40 * M });
  await api(c, 'sales.save', { date: '2026-11-21', amount: 55 * M }); // ویرایش همان روز
  const l = await api(c, 'sales.list', {});
  assert.equal(l.sales.length, 1);
  assert.equal(l.sales[0].actual_sales, 55 * M);
  await rejects(api(c, 'sales.save', { date: '2026-11-23', amount: 1 }), 'future_sale');
  await rejects(api(c, 'sales.save', { date: '2026-11-21', amount: -1 }));
  await api(c, 'sales.delete', { date: '2026-11-21' });
  await rejects(api(c, 'sales.delete', { date: '2026-11-21' }), 'not_found');
});

test('سقف ماهانه: ثبت، تغییر، حذف', async () => {
  const c = ctx();
  await api(c, 'limits.save', { jy: 1405, jm: 9, amount: 600 * M });
  await api(c, 'limits.save', { jy: 1405, jm: 9, amount: 700 * M });
  await api(c, 'limits.save', { jy: 1405, jm: 8, amount: 500 * M });
  let l = await api(c, 'limits.list', { jy: 1405 });
  assert.deepEqual(l.limits, [{ month: 8, limit_amount: 500 * M }, { month: 9, limit_amount: 700 * M }]);
  await api(c, 'limits.save', { jy: 1405, jm: 9, amount: null });
  l = await api(c, 'limits.list', { jy: 1405 });
  assert.equal(l.limits.length, 1);
  await rejects(api(c, 'limits.save', { jy: 1405, jm: 13, amount: 1 }));
});

// ---------- داشبورد، تقویم، بررسی چک ----------
test('داشبورد بدون داده: پیش‌بینی نمی‌دهد و علت را می‌گوید', async () => {
  const c = ctx();
  const d = await api(c, 'dashboard', {});
  assert.equal(d.forecast_ok, false);
  assert.deepEqual(d.missing, ['anchor']);
  assert.ok(d.alerts.some((a) => a.code === 'no_balance'));
  assert.equal(d.balance, null);
});

test('داشبورد با داده: شاخص‌ها و کسری', async () => {
  const c = ctx();
  await seedHealthy(c, { balance: 10 * M });
  await api(c, 'checks.save', { payee: 'الف', amount: 100 * M, due_date: '2026-11-24' });
  const d = await api(c, 'dashboard', {});
  assert.equal(d.forecast_ok, true);
  assert.equal(d.balance.amount, 10 * M);
  assert.equal(d.average_daily_sales, 35 * M);
  assert.equal(d.checks_next7.total, 100 * M);
  assert.equal(d.future_obligations, 100 * M);
  assert.equal(d.status, 'red');
  const a = d.alerts.find((x) => x.code === 'shortfall');
  assert.equal(a.date, '2026-11-24');
  assert.match(a.text, /کسری/);
  assert.equal(d.is_estimate, false);
});

test('داشبورد: عبور از سقف ماهانه و نزدیک‌شدن به سقف', async () => {
  const c = ctx();
  await seedHealthy(c);
  await api(c, 'checks.save', { payee: 'الف', amount: 60 * M, due_date: '2026-11-25' });
  await api(c, 'limits.save', { jy: 1405, jm: 9, amount: 100 * M });
  let d = await api(c, 'dashboard', {});
  assert.ok(!d.alerts.some((a) => a.code === 'over_limit'));
  assert.ok(!d.alerts.some((a) => a.code === 'near_limit')); // ۶۰٪ < ۹۰٪
  await api(c, 'checks.save', { payee: 'ب', amount: 35 * M, due_date: '2026-11-26' });
  d = await api(c, 'dashboard', {});
  assert.ok(d.alerts.some((a) => a.code === 'near_limit')); // ۹۵٪
  await api(c, 'checks.save', { payee: 'ج', amount: 10 * M, due_date: '2026-11-27' });
  d = await api(c, 'dashboard', {});
  assert.ok(d.alerts.some((a) => a.code === 'over_limit' && a.level === 'red'));
  assert.equal(d.checks_this_month.total, 105 * M);
  assert.equal(d.checks_this_month.limit, 100 * M);
});

test('تقویم ماهانه: روزها، چک‌ها و رنگ نقدینگی', async () => {
  const c = ctx();
  await seedHealthy(c, { balance: 10 * M });
  await api(c, 'checks.save', { payee: 'الف', amount: 100 * M, due_date: '2026-11-24' });
  const cal = await api(c, 'calendar', { jy: 1405, jm: 9 });
  assert.equal(cal.days.length, jalaliMonthLength(1405, 9));
  assert.equal(cal.first_weekday_saturday_index, 1); // ۱ آذر = یکشنبه
  const d3 = cal.days[2];
  assert.equal(d3.date, '2026-11-24');
  assert.equal(d3.checks_count, 1);
  assert.equal(d3.checks_total, 100 * M);
  assert.equal(d3.status, 'red');
  assert.equal(cal.days[0].status, 'green');
  assert.equal(cal.days[0].closing, 10 * M);
  const fri = cal.days.find((x) => x.date === '2026-11-27');
  assert.equal(fri.is_bank_day, false);
  assert.equal(fri.sales_factor, 0);
  assert.equal(cal.month_total, 100 * M);
  // ماه بعد از افق هم محاسبه می‌شود
  const later = await api(c, 'calendar', { jy: 1405, jm: 11 });
  assert.equal(later.days[0].closing !== null, true);
  await rejects(api(c, 'calendar', { jy: 1405, jm: 13 }));
});

test('بررسی چک جدید با پیام فارسی', async () => {
  const c = ctx();
  await seedHealthy(c);
  const r = await api(c, 'checks.evaluate', { amount: 80 * M, due_date: '2026-11-25' });
  assert.equal(r.status, 'evaluated');
  assert.equal(r.balance_before, 205 * M);
  assert.equal(r.balance_after, 125 * M);
  assert.equal(r.verdict, 'ok');
  assert.match(r.message, /۸۰ میلیون تومان/);
  assert.match(r.message, /۲۰۵ میلیون تومان/);
  assert.match(r.message, /۱۲۵ میلیون تومان/);
  assert.doesNotMatch(r.message, /تخمینی/);

  const bad = await api(c, 'checks.evaluate', { amount: 300 * M, due_date: '2026-11-25' });
  assert.equal(bad.verdict, 'shortfall_on_due');
  assert.match(bad.message, /هشدار: .*کسری/);

  // ویرایش: چک خودش دوبار حساب نشود
  const { id } = await api(c, 'checks.save', { payee: 'الف', amount: 80 * M, due_date: '2026-11-25' });
  const same = await api(c, 'checks.evaluate', { id, amount: 80 * M, due_date: '2026-11-25' });
  assert.equal(same.balance_after, 125 * M);
});

test('بررسی چک بدون موجودی یا درصد واریزی: صریحاً اعلام می‌کند', async () => {
  const c = ctx();
  const r = await api(c, 'checks.evaluate', { amount: 80 * M, due_date: '2026-11-25' });
  assert.equal(r.status, 'incomplete');
  assert.match(r.message, /پیش‌بینی ممکن نیست/);
  assert.equal(r.balance_after, null);
});

test('بررسی چک: سقف ماهانه در پیام', async () => {
  const c = ctx();
  await seedHealthy(c);
  await api(c, 'limits.save', { jy: 1405, jm: 9, amount: 50 * M });
  const r = await api(c, 'checks.evaluate', { amount: 80 * M, due_date: '2026-11-25' });
  assert.equal(r.limit.exceeded, true);
  assert.match(r.message, /از سقف/);
});

test('تحلیل پیام فارسی از طریق API', async () => {
  const c = ctx();
  const r = await api(c, 'checks.parse', { text: 'بهستان ۸۰ میلیون ۲۲ مهر ۱۴۰۶' });
  assert.equal(r.status, 'complete');
  assert.equal(r.fields.amount, 80 * M);
  const q = await api(c, 'checks.parse', { text: 'بهستان ۸۰ میلیون ۲۲ مهر' });
  assert.equal(q.status, 'needs_input');
  await rejects(api(c, 'checks.parse', { text: '' }));
});

// ---------- تعطیلات ----------
function fakeYear(y, holidays = {}, drop = 0) {
  const data = [];
  for (let m = 1; m <= 12; m++) {
    for (let d = 1; d <= jalaliMonthLength(y, m); d++) {
      const key = `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
      data.push({ date: key, shamsiDate: key, isHoliday: key in holidays, holidayDescription: holidays[key] ?? null });
    }
  }
  return { data: data.slice(0, data.length - drop), totalCount: data.length - drop };
}

test('تعطیلات: پیش‌نمایش، ثبت، حفظ ویرایش دستی، رد داده ناقص', async () => {
  const c = ctx();
  const json = fakeYear(1405, { '1405/09/05': 'تست الف', '1405/09/10': 'تست ب' });
  const pv = await api(c, 'holidays.import', { json });
  assert.equal(pv.committed, false);
  assert.equal(pv.preview.ok, true);
  assert.equal(pv.preview.rows.length, 2);
  assert.equal((await api(c, 'holidays.list', { jy: 1405 })).holidays.length, 0); // پیش‌نمایش چیزی ذخیره نکرد

  // ویرایش دستی قبل از واردکردن: بازنویسی نشود
  await api(c, 'holidays.save', { date: '2026-12-01', title: 'روز کاری دستی', is_working_day: true }); // ۱۰ آذر
  const done = await api(c, 'holidays.import', { json: JSON.stringify(json), commit: true });
  assert.equal(done.count, 2);
  const list = (await api(c, 'holidays.list', { jy: 1405 })).holidays;
  assert.equal(list.length, 2);
  const manual = list.find((h) => h.date === '2026-12-01');
  assert.equal(manual.title, 'روز کاری دستی');
  assert.equal(manual.source, 'manual');
  assert.equal(list.find((h) => h.date === '2026-11-26').source, 'api');

  // واردکردن مجدد با فهرست کوچکتر: ردیف‌های api قبلی جایگزین می‌شوند
  await api(c, 'holidays.import', { json: fakeYear(1405, { '1405/09/05': 'فقط یکی' }), commit: true });
  const again = (await api(c, 'holidays.list', { jy: 1405 })).holidays;
  assert.equal(again.length, 2); // یکی api + یکی دستی
  assert.equal(again.some((h) => h.title === 'روز کاری دستی'), true);

  // داده ناقص رد می‌شود و چیزی تغییر نمی‌کند
  await rejects(api(c, 'holidays.import', { json: fakeYear(1405, {}, 3), commit: true }), 'bad_holiday_data');
  await rejects(api(c, 'holidays.import', { json: 'not json', commit: true }), 'bad_json');
  assert.equal((await api(c, 'holidays.list', { jy: 1405 })).holidays.length, 2);

  await api(c, 'holidays.delete', { date: '2026-12-01' });
  assert.equal((await api(c, 'holidays.list', { jy: 1405 })).holidays.length, 1);
});

test('تعطیلات: دریافت خودکار و خطای شبکه', async () => {
  const good = ctx(makeDb(), { fetch: async () => ({ ok: true, json: async () => fakeYear(1405, { '1405/01/01': 'نوروز' }) }) });
  const r = await api(good, 'holidays.fetch', { year: 1405 });
  assert.equal(r.preview.ok, true);
  const down = ctx(makeDb(), { fetch: async () => { throw new Error('blocked'); } });
  await rejects(api(down, 'holidays.fetch', { year: 1405 }), 'fetch_failed');
  const http500 = ctx(makeDb(), { fetch: async () => ({ ok: false, status: 500 }) });
  await rejects(api(http500, 'holidays.fetch', { year: 1405 }), 'fetch_failed');
});

test('تعطیل رسمی روی پیش‌بینی اثر می‌گذارد (چک به روز کاری بعد می‌رود)', async () => {
  const c = ctx();
  await seedHealthy(c);
  // ۴ آذر ۱۴۰۵ (۲۵ نوامبر، چهارشنبه) تعطیل رسمی
  await api(c, 'holidays.save', { date: '2026-11-25', title: 'تست', kind: 'official' });
  await api(c, 'checks.save', { payee: 'الف', amount: 50 * M, due_date: '2026-11-25' });
  const f = await api(c, 'forecast', {});
  const d25 = f.days.find((d) => d.date === '2026-11-25');
  const d26 = f.days.find((d) => d.date === '2026-11-26');
  assert.equal(d25.outflow, 0);
  assert.equal(d26.outflow, 50 * M);
});

// ---------- پشتیبان ----------
test('پشتیبان: خروجی، بازیابی روی دیتابیس تازه، ماندگاری', async () => {
  const c1 = ctx();
  await seedHealthy(c1);
  await api(c1, 'checks.save', { payee: 'بهستان', amount: 80 * M, due_date: '2026-11-25', description: 'یادداشت' });
  await api(c1, 'limits.save', { jy: 1405, jm: 9, amount: 500 * M });
  await api(c1, 'holidays.save', { date: '2026-12-01', title: 'دستی', is_working_day: true });
  const dash1 = await api(c1, 'dashboard', {});
  const file = JSON.parse(JSON.stringify(await api(c1, 'backup.export', {})));

  const c2 = ctx(); // دیتابیس خالی (مثل نصب تازه)
  await rejects(api(c2, 'backup.import', { data: file }), 'confirm_required');
  const res = await api(c2, 'backup.import', { data: file, confirm: true });
  assert.equal(res.restored.checks, 1);
  const dash2 = await api(c2, 'dashboard', {});
  assert.deepEqual(dash2, dash1);
  assert.equal((await api(c2, 'checks.list', {})).checks[0].description, 'یادداشت');
  assert.equal((await api(c2, 'limits.list', { jy: 1405 })).limits[0].limit_amount, 500 * M);
});

test('پشتیبان خراب: رد می‌شود و داده‌های فعلی دست‌نخورده می‌ماند', async () => {
  const c = ctx();
  await seedHealthy(c);
  await api(c, 'checks.save', { payee: 'نگهدار', amount: 5 * M, due_date: '2026-11-25' });
  const good = JSON.parse(JSON.stringify(await api(c, 'backup.export', {})));

  await rejects(api(c, 'backup.import', { data: { app: 'x' }, confirm: true }), 'bad_backup');
  await rejects(api(c, 'backup.import', { data: null, confirm: true }), 'bad_backup');
  const broken = JSON.parse(JSON.stringify(good));
  broken.checks.push({ id: 99, payee: 'بد', amount: -5, due_date: '2026-11-25', status: 'registered' });
  await rejects(api(c, 'backup.import', { data: broken, confirm: true }));
  const broken2 = JSON.parse(JSON.stringify(good));
  delete broken2.holidays;
  await rejects(api(c, 'backup.import', { data: broken2, confirm: true }), 'bad_backup');

  const list = await api(c, 'checks.list', {});
  assert.equal(list.checks.length, 1);
  assert.equal(list.checks[0].payee, 'نگهدار');
  assert.equal((await api(c, 'settings.get', {})).settings.deposit_ratio, 100);
});

test('endpoint ناشناخته و نام‌های خطرناک', async () => {
  const c = ctx();
  await rejects(api(c, 'constructor', {}), 'unknown_endpoint');
  await rejects(api(c, '__proto__', {}), 'unknown_endpoint');
  await rejects(api(c, 'toString', {}), 'unknown_endpoint');
});
