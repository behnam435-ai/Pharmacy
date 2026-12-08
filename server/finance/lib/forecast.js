// موتور پیش‌بینی نقدینگی. همهٔ مبالغ عدد صحیح به تومان؛ درصدها عدد صحیح.
// قواعد (طبق سند طراحی):
//  - فروش روز D در روز D+delay به حساب می‌آید (ساعت و تعطیلی مهم نیست).
//  - موجودی مبنا (B در تاریخ A) شامل واریزی‌هایی است که تاریخشان <= A است.
//  - هر چک غیرلغوشده در اولین روز کاری بانکی >= سررسید کسر می‌شود (پاس‌شدن خودکار).
//  - چک با تاریخ کسر < A کسر نمی‌شود (اثرش در موجودی واقعی هست).
//  - چک روز A: اگر ساعت ثبت موجودی < ساعت قطع باشد کسر می‌شود، وگرنه نه.

import { addDays, diffDays, jalaliMonthKey } from './jalali.js';

const MAX_DAYS = 500;

export function roundDiv(amount, pct) {
  // amount * pct / 100 با گرد کردن به نزدیک‌ترین تومان، بدون ممیز شناور
  const num = amount * pct;
  return Math.floor((num + 50) / 100);
}

// میانگین فروش: آخرین N روز کاری عادی که فروش واقعی ثبت‌شده دارند
export function computeAverage(sales, calendar, today, windowDays) {
  const days = [...sales.keys()]
    .filter((d) => d <= today && calendar.isRegularWorkingDay(d))
    .sort()
    .reverse()
    .slice(0, windowDays);
  if (days.length === 0) return { value: null, count: 0, from: null, to: null };
  let sum = 0;
  for (const d of days) sum += sales.get(d);
  return {
    value: Math.floor((sum + Math.floor(days.length / 2)) / days.length),
    count: days.length,
    from: days[days.length - 1],
    to: days[0],
  };
}

function lastWorkingDays(calendar, today, n) {
  const out = [];
  let d = today;
  for (let i = 0; i < 60 && out.length < n; i++) {
    if (calendar.isRegularWorkingDay(d)) out.push(d);
    d = addDays(d, -1);
  }
  return out;
}

export function debitDateOf(check, calendar) {
  return calendar.nextBankDay(check.due_date);
}

export function buildForecast(input) {
  const { anchor, today, checks = [], settings = {}, calendar } = input;
  const sales = input.sales instanceof Map ? input.sales : new Map(Object.entries(input.sales || {}));
  const missing = [];
  if (!anchor || anchor.balance == null || !anchor.date) missing.push('anchor');
  if (settings.depositPct == null) missing.push('depositPct');
  if (missing.length) return { ok: false, missing };

  const {
    depositPct, delayDays = 1, avgWindow = 30, cutoffHour = 13,
    safetyMargin = 0, horizonDays = 90,
  } = settings;

  const A = anchor.date;
  const warnings = [];
  const avg = computeAverage(sales, calendar, today, avgWindow);
  if (avg.value == null) warnings.push({ code: 'no_sales_data' });
  else if (avg.count < avgWindow) warnings.push({ code: 'few_sales_records', count: avg.count, window: avgWindow });

  const recent = lastWorkingDays(calendar, today, 7);
  if (avg.value != null && !recent.some((d) => sales.has(d))) warnings.push({ code: 'no_recent_sales' });

  const active = checks.filter((c) => c.status !== 'cancelled');
  const debits = active.map((c) => ({ check: c, debit: debitDateOf(c, calendar) }));

  // چک‌هایی که اثرشان در موجودی مبنا هست یا نیست
  const counted = debits.filter(({ debit }) => {
    if (debit < A) return false;
    if (debit === A) {
      const hour = anchor.enteredHour == null ? 0 : anchor.enteredHour;
      return hour < cutoffHour;
    }
    return true;
  });

  const maxDebit = counted.reduce((m, x) => (x.debit > m ? x.debit : m), A);
  let end = addDays(A, horizonDays);
  if (maxDebit > end) end = maxDebit;
  if (diffDays(end, A) > MAX_DAYS) end = addDays(A, MAX_DAYS);

  const outByDate = new Map();
  for (const { check, debit } of counted) {
    if (debit > end) continue;
    const cur = outByDate.get(debit) || { sum: 0, ids: [] };
    cur.sum += check.amount;
    cur.ids.push(check.id);
    outByDate.set(debit, cur);
  }

  function saleOn(d) {
    if (sales.has(d)) return { amount: sales.get(d), source: 'actual' };
    if (avg.value == null) return { amount: 0, source: 'unknown' };
    const pct = calendar.salesFactorPct(d);
    return { amount: roundDiv(avg.value, pct), source: pct === 0 ? 'holiday' : 'average' };
  }

  const days = [];
  let prev = null;
  for (let d = A; d <= end; d = addDays(d, 1)) {
    const sale = saleOn(d);
    let inflow = 0;
    let depositFrom = null;
    if (d > A) {
      const s = addDays(d, -delayDays);
      const ss = saleOn(s);
      inflow = roundDiv(ss.amount, depositPct);
      depositFrom = { date: s, source: ss.source };
    }
    const out = outByDate.get(d) || { sum: 0, ids: [] };
    const opening = d === A ? anchor.balance : prev;
    const closing = opening + inflow - out.sum;
    days.push({
      date: d,
      opening,
      sales: sale.amount,
      salesSource: sale.source,
      inflow,
      depositFrom,
      outflow: out.sum,
      checkIds: out.ids,
      closing,
    });
    prev = closing;
  }

  // شاخص‌ها
  let first = null;
  let min = days[0];
  for (const day of days) {
    if (day.closing < 0 && !first) first = day;
    if (day.closing < min.closing) min = day;
  }
  const negativeDays = days.filter((x) => x.closing < 0).map((x) => x.date);

  const monthEnds = {};
  for (const day of days) monthEnds[jalaliMonthKey(day.date)] = day.closing;

  if (first) warnings.push({ code: 'shortfall', date: first.date, amount: -first.closing });
  else if (min.closing < safetyMargin) warnings.push({ code: 'below_margin', date: min.date, balance: min.closing });

  return {
    ok: true,
    anchor: { ...anchor },
    avg,
    days,
    end,
    firstNegative: first ? { date: first.date, shortfall: -first.closing } : null,
    negativeDays,
    min: { date: min.date, balance: min.closing },
    monthEnds,
    warnings,
    counted: counted.map((x) => ({ id: x.check.id, debit: x.debit })),
    isEstimate: warnings.some((w) => ['no_sales_data', 'few_sales_records', 'no_recent_sales'].includes(w.code)),
  };
}

// جمع چک‌های هر ماه شمسی سررسید (غیرلغوشده)
export function monthlyTotals(checks) {
  const t = {};
  for (const c of checks) {
    if (c.status === 'cancelled') continue;
    const k = jalaliMonthKey(c.due_date);
    t[k] = (t[k] || 0) + c.amount;
  }
  return t;
}

// بررسی یک چک جدید پیش از ثبت
export function evaluateNewCheck(input, newCheck, limits = {}) {
  const calendar = input.calendar;
  const debit = debitDateOf(newCheck, calendar);
  const monthKey = jalaliMonthKey(newCheck.due_date);

  const totals = monthlyTotals(input.checks || []);
  const monthBefore = totals[monthKey] || 0;
  const monthAfter = monthBefore + newCheck.amount;
  const limit = limits[monthKey] == null ? null : limits[monthKey];
  const limitInfo = {
    monthKey, before: monthBefore, after: monthAfter, limit,
    exceeded: limit != null && monthAfter > limit,
    over: limit != null && monthAfter > limit ? monthAfter - limit : 0,
  };

  const before = buildForecast(input);
  if (!before.ok) return { ok: false, missing: before.missing, debit, limit: limitInfo };

  if (debit < input.anchor.date) {
    return { ok: true, status: 'before_anchor', debit, limit: limitInfo, before, after: null };
  }

  const probe = { ...newCheck, id: newCheck.id ?? '__new__', status: 'registered' };
  const after = buildForecast({ ...input, checks: [...(input.checks || []), probe] });

  const rowBefore = before.days.find((d) => d.date === debit) || null;
  const rowAfter = after.days.find((d) => d.date === debit) || null;
  const newNegatives = after.negativeDays.filter((d) => !before.negativeDays.includes(d));
  const firstNewNegative = newNegatives.length ? newNegatives[0] : null;

  let verdict = 'ok';
  if (rowAfter && rowAfter.closing < 0) verdict = 'shortfall_on_due';
  else if (firstNewNegative) verdict = 'shortfall_later';
  else if (rowAfter && rowAfter.closing < (input.settings.safetyMargin || 0)) verdict = 'tight';

  return {
    ok: true,
    status: 'evaluated',
    debit,
    balanceOnDebitBefore: rowBefore ? rowBefore.closing : null,
    balanceOnDebitAfter: rowAfter ? rowAfter.closing : null,
    firstNewNegative,
    newNegativeDays: newNegatives,
    minAfter: after.min,
    verdict,
    limit: limitInfo,
    isEstimate: after.isEstimate,
    warnings: after.warnings,
    before,
    after,
  };
}
