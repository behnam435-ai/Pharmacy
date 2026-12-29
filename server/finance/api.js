// منطق API. هر handler: (body, ctx) => data   —   ctx = { db, now: () => Date, fetch }
import {
  ApiError, validateCheckInput, validateSettingsPatch, reqInt, reqDate, reqAmount, reqStatus,
  optText, reqText, SETTING_DEFAULTS, MAX_AMOUNT,
} from './lib/validate.js';
import {
  addDays, diffDays, isoToJalali, jalaliToIso, jalaliMonthLength, jalaliMonthKey, jalaliMonthRange,
  weekdayJs, isValidJalali, jalaliYearLength,
} from './lib/jalali.js';
import { makeCalendar, parseHolidayApiResponse } from './lib/calendar.js';
import { buildForecast, evaluateNewCheck, monthlyTotals, projectedBalanceFor, roundDiv } from './lib/forecast.js';
import { recurringOccurrences, addJalaliMonths } from './lib/recurring.js';
import { parseCheckText } from './lib/parser.js';
import { evaluationMessage, fmtToman, fmtDate } from './lib/messages.js';
import { tehranNow } from './lib/time.js';
import { getSettings, saveSettings, loadState } from './db.js';

const pad2 = (n) => String(n).padStart(2, '0');
const nowInfo = (ctx) => tehranNow(ctx.now ? ctx.now() : new Date());

// ---------- ساخت ورودی موتور پیش‌بینی ----------
function calendarOf(state) {
  const s = state.settings;
  return makeCalendar({ holidays: state.holidays, weeklyOffDays: s.weekly_off_days, holidayDefaultPct: s.holiday_sales_factor });
}

function forecastInput(state, { excludeCheckId = null, extraHorizonTo = null } = {}) {
  const s = state.settings;
  const calendar = calendarOf(state);
  let horizon = s.horizon_days;
  if (state.anchor) {
    horizon += Math.max(0, diffDays(state.today, state.anchor.date));
    if (extraHorizonTo) horizon = Math.max(horizon, diffDays(extraHorizonTo, state.anchor.date));
  }
  const currentMonthKey = jalaliMonthKey(state.today);
  return {
    today: state.today,
    calendar,
    anchor: state.anchor,
    sales: state.sales,
    checks: state.checks.filter((c) => c.id !== excludeCheckId),
    recurring: recurringOccurrences(s.recurring, {
      fromMonthKey: '1300-01',
      throughMonthKey: addJalaliMonths(currentMonthKey, 12),
    }),
    settings: {
      depositPct: s.deposit_ratio,
      delayDays: s.deposit_delay_days,
      avgWindow: s.average_window,
      cutoffHour: s.cheque_cutoff_hour,
      safetyMargin: s.safety_margin,
      horizonDays: Math.min(horizon, 480),
    },
  };
}

function dayColor(closing, margin) {
  if (closing < 0) return 'red';
  if (closing < margin) return 'yellow';
  return 'green';
}

function nextMonth(jy, jm) {
  return jm === 12 ? [jy + 1, 1] : [jy, jm + 1];
}

const monthKeyOf = (jy, jm) => `${jy}-${pad2(jm)}`;

// ---------- هشدارها ----------
function buildAlerts(state, input, f) {
  const alerts = [];
  const s = state.settings;
  const add = (level, code, text, extra = {}) => alerts.push({ level, code, text, ...extra });

  if (!f.ok) {
    if (f.missing.includes('anchor')) add('info', 'no_balance', 'موجودی فعلی حساب ثبت نشده است؛ پیش‌بینی نقدینگی ممکن نیست.');
    if (f.missing.includes('depositPct')) add('info', 'no_deposit_ratio', 'درصد واریزی فروش در تنظیمات مشخص نشده است؛ پیش‌بینی نقدینگی ممکن نیست.');
  } else {
    if (f.firstNegative) {
      add('red', 'shortfall', `کمبود موجودی: در ${fmtDate(f.firstNegative.date)} موجودی پیش‌بینی‌شده ${fmtToman(-f.firstNegative.shortfall)} می‌شود (کسری ${fmtToman(f.firstNegative.shortfall)}).`, { date: f.firstNegative.date });
      if (f.negativeDays.length > 1) add('red', 'negative_days', `موجودی پیش‌بینی‌شده در ${f.negativeDays.length} روز منفی است؛ اولین روز: ${fmtDate(f.negativeDays[0])}.`, { dates: f.negativeDays.slice(0, 10) });
    } else if (f.warnings.some((w) => w.code === 'below_margin')) {
      const w = f.warnings.find((x) => x.code === 'below_margin');
      add('yellow', 'below_margin', `موجودی در ${fmtDate(w.date)} به ${fmtToman(w.balance)} می‌رسد که کمتر از حاشیهٔ ایمنی (${fmtToman(s.safety_margin)}) است.`, { date: w.date });
    }
    const risky = f.days.filter((d) => d.date >= state.today && d.closing < s.safety_margin && d.closing >= 0);
    if (risky.length) add('yellow', 'risk_days', `در ${risky.length} روز موجودی کمتر از حاشیهٔ ایمنی است؛ صدور چک جدید با سررسید نزدیک این روزها پرریسک است.`, { dates: risky.slice(0, 10).map((d) => d.date) });

    if (f.avg.value != null) {
      const dailyDeposit = roundDiv(f.avg.value, s.deposit_ratio);
      const heavy = f.days.filter((d) => d.date >= state.today && d.outflow > s.heavy_day_multiple * dailyDeposit && d.outflow > 0);
      if (heavy.length) add('yellow', 'heavy_days', `در ${heavy.length} روز مجموع تعهدات بیش از ${s.heavy_day_multiple} برابر واریزی روزانهٔ معمول است؛ اولین روز: ${fmtDate(heavy[0].date)}.`, { dates: heavy.slice(0, 10).map((d) => d.date) });
    }
    for (const w of f.warnings) {
      if (w.code === 'no_sales_data') add('info', w.code, 'هیچ فروش واقعی ثبت نشده؛ فروش پیش‌بینی‌شده صفر در نظر گرفته می‌شود و پیش‌بینی تخمینی است.');
      if (w.code === 'few_sales_records') add('info', w.code, `فقط ${w.count} روز کاری فروش ثبت شده (از ${w.window} روز مبنای میانگین)؛ پیش‌بینی تخمینی است.`);
      if (w.code === 'no_recent_sales') add('info', w.code, 'در ۷ روز کاری اخیر فروش ثبت نشده؛ میانگین ممکن است به‌روز نباشد.');
    }
    const age = diffDays(state.today, state.anchor.date);
    if (age > 3) add('info', 'old_balance', `آخرین موجودی ${age} روز پیش ثبت شده؛ برای دقت بیشتر موجودی را به‌روز کنید.`);
  }

  // سقف ماهانه: ماه‌هایی که چک یا پرداخت ماهانه دارند
  const recurring = input.recurring || [];
  const totals = monthlyTotals(
    state.checks.filter((c) => c.due_date >= state.today),
    recurring.filter((r) => r.due_date >= state.today),
  );
  const warnPct = s.limit_warn_pct;
  for (const [key, total] of Object.entries(totals)) {
    const limit = state.limits[key];
    if (limit == null) continue;
    const [jy, jm] = key.split('-').map(Number);
    if (total > limit) add('red', 'over_limit', `جمع تعهدات ${monthName(jm)} ${jy} (${fmtToman(total)}) از سقف ${fmtToman(limit)} بیشتر است.`, { month: key });
    else if (total * 100 >= limit * warnPct) add('yellow', 'near_limit', `جمع تعهدات ${monthName(jm)} ${jy} به ${warnPct}٪ سقف (${fmtToman(limit)}) رسیده است.`, { month: key });
  }
  return alerts;
}

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const monthName = (jm) => MONTHS[jm - 1];

function overallStatus(alerts) {
  if (alerts.some((a) => a.level === 'red')) return 'red';
  if (alerts.some((a) => a.level === 'yellow')) return 'yellow';
  return 'green';
}

// ---------- handlers ----------
const handlers = {
  // ===== داشبورد و پیش‌بینی =====
  async dashboard(_b, ctx) {
    const state = await loadState(ctx.db, nowInfo(ctx));
    const input = forecastInput(state);
    const f = buildForecast(input);
    const alerts = buildAlerts(state, input, f);
    const { jy, jm } = isoToJalali(state.today);
    const [ny, nm] = nextMonth(jy, jm);
    const recurring = input.recurring || [];
    const active = state.checks.filter((c) => c.status !== 'cancelled' && c.due_date >= state.today);
    const sum = (arr) => arr.reduce((a, c) => a + c.amount, 0);
    const weekEnd = addDays(state.today, 6);
    const in7 = active.filter((c) => c.due_date <= weekEnd);
    const recFuture = recurring.filter((r) => r.due_date >= state.today);
    const recIn7 = recFuture.filter((r) => r.due_date <= weekEnd);
    const totals = monthlyTotals(state.checks, recurring);
    const curKey = monthKeyOf(jy, jm);
    const nextKey = monthKeyOf(ny, nm);
    const data = {
      today: state.today,
      status: overallStatus(alerts),
      alerts,
      balance: state.anchor ? { amount: state.anchor.balance, date: state.anchor.date } : null,
      balance_today: projectedBalanceFor(f, state.anchor, state.today),
      checks_next7: { total: sum(in7) + sum(recIn7), count: in7.length },
      checks_this_month: { key: curKey, total: totals[curKey] || 0, limit: state.limits[curKey] ?? null },
      checks_next_month: { key: nextKey, total: totals[nextKey] || 0, limit: state.limits[nextKey] ?? null },
      future_obligations: sum(active) + sum(recFuture),
      forecast_ok: f.ok,
      missing: f.ok ? [] : f.missing,
    };
    if (f.ok) {
      data.average_daily_sales = f.avg.value;
      data.average_records = f.avg.count;
      data.min = f.min;
      data.is_estimate = f.isEstimate;
    }
    return data;
  },

  async forecast(b, ctx) {
    const state = await loadState(ctx.db, nowInfo(ctx));
    const f = buildForecast(forecastInput(state));
    if (!f.ok) return { ok: false, missing: f.missing };
    const from = b.from ? reqDate(b.from, 'از تاریخ') : state.today;
    const rows = f.days.filter((d) => d.date >= from).map((d) => ({
      ...d, status: dayColor(d.closing, state.settings.safety_margin),
    }));
    return { ok: true, avg: f.avg, days: rows, monthEnds: f.monthEnds, warnings: f.warnings, is_estimate: f.isEstimate, firstNegative: f.firstNegative };
  },

  async calendar(b, ctx) {
    const jy = reqInt(b.jy, 'سال', { min: 1300, max: 1500 });
    const jm = reqInt(b.jm, 'ماه', { min: 1, max: 12 });
    const state = await loadState(ctx.db, nowInfo(ctx));
    const range = jalaliMonthRange(jy, jm);
    const input = forecastInput(state, { extraHorizonTo: range.end });
    const f = buildForecast(input);
    const closing = new Map(f.ok ? f.days.map((d) => [d.date, d.closing]) : []);
    const cal = input.calendar;
    const byDate = new Map();
    for (const c of state.checks) {
      if (c.due_date < range.start || c.due_date > range.end) continue;
      if (!byDate.has(c.due_date)) byDate.set(c.due_date, []);
      byDate.get(c.due_date).push(c);
    }
    const key = monthKeyOf(jy, jm);
    // رخدادها فقط تا ماه جاری+۱۲ تولید می‌شوند؛ اما هر رخدادی که سررسیدش در این ماه است
    // نمایش داده می‌شود (مثلاً روز ۳۱ ماه +۱۲ که به روز ۱ ماه +۱۳ منتقل شده است).
    const recurring = (input.recurring || []).filter((r) => r.due_date >= range.start && r.due_date <= range.end);
    const recByDate = new Map();
    for (const r of recurring) {
      if (!recByDate.has(r.due_date)) recByDate.set(r.due_date, []);
      recByDate.get(r.due_date).push({ id: r.id, type: r.type, label: r.label, amount: r.amount });
    }
    const days = [];
    const len = jalaliMonthLength(jy, jm);
    for (let d = 1; d <= len; d++) {
      const iso = jalaliToIso(jy, jm, d);
      const list = byDate.get(iso) || [];
      const active = list.filter((c) => c.status !== 'cancelled');
      const recs = recByDate.get(iso) || [];
      const h = cal.holidayInfo(iso);
      days.push({
        date: iso, jd: d, weekday: weekdayJs(iso),
        holiday: h ? { title: h.title, kind: h.kind, is_working_day: !!h.is_working_day } : null,
        is_bank_day: cal.isBankDay(iso),
        is_working_day: cal.isRegularWorkingDay(iso),
        sales_factor: cal.salesFactorPct(iso),
        checks_count: active.length,
        checks_total: active.reduce((a, c) => a + c.amount, 0),
        checks: list.map((c) => ({ id: c.id, payee: c.payee, amount: c.amount, status: c.status, check_number: c.check_number, bank: c.bank, description: c.description })),
        recurring_count: recs.length,
        recurring_total: recs.reduce((a, r) => a + r.amount, 0),
        recurring: recs,
        closing: closing.has(iso) ? closing.get(iso) : null,
        status: closing.has(iso) ? dayColor(closing.get(iso), state.settings.safety_margin) : null,
        has_actual_sales: state.sales.has(iso),
      });
    }
    const totals = monthlyTotals(state.checks, recurring);
    return {
      jy, jm, month_name: monthName(jm), days,
      month_total: totals[key] || 0, limit: state.limits[key] ?? null,
      forecast_ok: f.ok, missing: f.ok ? [] : f.missing,
      first_weekday_saturday_index: (weekdayJs(range.start) + 1) % 7, // شنبه=۰
    };
  },

  // ===== چک‌ها =====
  async 'checks.parse'(b, ctx) {
    const { date } = nowInfo(ctx);
    return parseCheckText(reqText(b.text, 1000, 'متن'), { today: date });
  },

  async 'checks.evaluate'(b, ctx) {
    const amount = reqAmount(b.amount);
    const due = reqDate(b.due_date, 'تاریخ سررسید');
    const state = await loadState(ctx.db, nowInfo(ctx));
    const id = b.id == null ? null : reqInt(b.id, 'شناسه', { min: 1 });
    const input = forecastInput(state, { excludeCheckId: id, extraHorizonTo: due });
    // ماه این چک در جمع سقف هم باید بدون خودش حساب شود (در ویرایش)
    const r = evaluateNewCheck(input, { amount, due_date: due }, state.limits);
    const slim = (x) => (x ? { min: x.min, firstNegative: x.firstNegative, isEstimate: x.isEstimate } : null);
    return {
      status: r.ok === false ? 'incomplete' : r.status,
      verdict: r.verdict ?? null,
      debit_date: r.debit,
      balance_before: r.balanceOnDebitBefore ?? null,
      balance_after: r.balanceOnDebitAfter ?? null,
      first_new_negative: r.firstNewNegative ?? null,
      limit: r.limit,
      is_estimate: r.isEstimate ?? true,
      missing: r.missing ?? [],
      message: evaluationMessage(r, { amount }),
      before: slim(r.before),
      after: slim(r.after),
    };
  },

  async 'checks.list'(b, ctx) {
    const where = [];
    const args = [];
    if (b.jy != null && b.jm != null) {
      const jy = reqInt(b.jy, 'سال', { min: 1300, max: 1500 });
      const jm = reqInt(b.jm, 'ماه', { min: 1, max: 12 });
      const r = jalaliMonthRange(jy, jm);
      where.push('due_date BETWEEN ? AND ?'); args.push(r.start, r.end);
    }
    if (b.status) { where.push('status = ?'); args.push(reqStatus(b.status)); }
    if (b.q) { where.push("payee LIKE ? ESCAPE '\\'"); args.push('%' + String(b.q).slice(0, 100).replace(/[\\%_]/g, (c) => '\\' + c) + '%'); }
    const sql = `SELECT id, payee, amount, due_date, check_number, bank, description, status, paid_date FROM checks${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY due_date, id LIMIT 1000`;
    const { results } = await ctx.db.prepare(sql).bind(...args).all();
    const active = results.filter((c) => c.status !== 'cancelled');
    return { checks: results, total: active.reduce((a, c) => a + c.amount, 0), count: active.length };
  },

  async 'checks.save'(b, ctx) {
    const v = validateCheckInput(b);
    const now = nowInfo(ctx).iso;
    if (v.status === 'paid' && !v.paid_date) v.paid_date = nowInfo(ctx).date;
    if (v.status !== 'paid') v.paid_date = null;
    if (b.id != null) {
      const id = reqInt(b.id, 'شناسه', { min: 1 });
      const ex = await ctx.db.prepare('SELECT id FROM checks WHERE id = ?').bind(id).first();
      if (!ex) throw new ApiError(404, 'چک پیدا نشد.', 'not_found');
      await ctx.db.prepare('UPDATE checks SET payee=?, amount=?, due_date=?, check_number=?, bank=?, description=?, status=?, paid_date=?, updated_at=? WHERE id=?')
        .bind(v.payee, v.amount, v.due_date, v.check_number, v.bank, v.description, v.status, v.paid_date, now, id).run();
      return { id };
    }
    const r = await ctx.db.prepare('INSERT INTO checks (account_id, payee, amount, due_date, check_number, bank, description, status, paid_date, created_at, updated_at) VALUES (1,?,?,?,?,?,?,?,?,?,?)')
      .bind(v.payee, v.amount, v.due_date, v.check_number, v.bank, v.description, v.status, v.paid_date, now, now).run();
    return { id: r.meta.last_row_id };
  },

  async 'checks.setStatus'(b, ctx) {
    const id = reqInt(b.id, 'شناسه', { min: 1 });
    const status = reqStatus(b.status);
    const paid = status === 'paid' ? (b.paid_date ? reqDate(b.paid_date) : nowInfo(ctx).date) : null;
    const r = await ctx.db.prepare('UPDATE checks SET status=?, paid_date=?, updated_at=? WHERE id=?').bind(status, paid, nowInfo(ctx).iso, id).run();
    if (!r.meta.changes) throw new ApiError(404, 'چک پیدا نشد.', 'not_found');
    return { id, status };
  },

  async 'checks.delete'(b, ctx) {
    if (b.confirm !== true) throw new ApiError(400, 'برای حذف باید تأیید کنید.', 'confirm_required');
    const id = reqInt(b.id, 'شناسه', { min: 1 });
    const r = await ctx.db.prepare('DELETE FROM checks WHERE id = ?').bind(id).run();
    if (!r.meta.changes) throw new ApiError(404, 'چک پیدا نشد.', 'not_found');
    return { deleted: id };
  },

  // ===== فروش =====
  async 'sales.list'(b, ctx) {
    const today = nowInfo(ctx).date;
    const from = b.from ? reqDate(b.from) : addDays(today, -60);
    const to = b.to ? reqDate(b.to) : today;
    const { results } = await ctx.db.prepare('SELECT date, actual_sales FROM daily_sales WHERE date BETWEEN ? AND ? ORDER BY date DESC').bind(from, to).all();
    return { sales: results };
  },

  async 'sales.save'(b, ctx) {
    const date = reqDate(b.date, 'تاریخ فروش');
    const amount = reqInt(b.amount, 'مبلغ فروش', { min: 0, max: MAX_AMOUNT });
    const today = nowInfo(ctx).date;
    if (date > today) throw new ApiError(400, 'فروش واقعی برای روز آینده قابل ثبت نیست.', 'future_sale');
    const now = nowInfo(ctx).iso;
    await ctx.db.prepare('INSERT INTO daily_sales (date, actual_sales, created_at, updated_at) VALUES (?,?,?,?) ON CONFLICT(date) DO UPDATE SET actual_sales=excluded.actual_sales, updated_at=excluded.updated_at')
      .bind(date, amount, now, now).run();
    return { date, amount };
  },

  async 'sales.delete'(b, ctx) {
    const date = reqDate(b.date, 'تاریخ فروش');
    const r = await ctx.db.prepare('DELETE FROM daily_sales WHERE date = ?').bind(date).run();
    if (!r.meta.changes) throw new ApiError(404, 'فروشی برای این تاریخ ثبت نشده است.', 'not_found');
    return { deleted: date };
  },

  // ===== موجودی =====
  async 'balance.set'(b, ctx) {
    const now = nowInfo(ctx);
    const balance = reqInt(b.balance, 'موجودی');
    const date = b.date ? reqDate(b.date, 'تاریخ موجودی') : now.date;
    if (date > now.date) throw new ApiError(400, 'تاریخ موجودی نمی‌تواند در آینده باشد.', 'future_balance');
    const hour = b.hour == null ? (date === now.date ? now.hour : 23.99) : Number(b.hour);
    if (!(hour >= 0 && hour < 24)) throw new ApiError(400, 'ساعت نامعتبر است.', 'bad_hour');
    const r = await ctx.db.prepare('INSERT INTO balance_entries (account_id, balance, balance_date, entered_hour, created_at) VALUES (1,?,?,?,?)')
      .bind(balance, date, hour, now.iso).run();
    return { id: r.meta.last_row_id, balance, date, hour };
  },

  async 'balance.get'(_b, ctx) {
    const { results } = await ctx.db.prepare('SELECT id, balance, balance_date, entered_hour, created_at FROM balance_entries ORDER BY id DESC LIMIT 20').all();
    return { current: results[0] || null, history: results };
  },

  // ===== تنظیمات و سقف =====
  async 'settings.get'(_b, ctx) {
    const settings = await getSettings(ctx.db);
    const missing = [];
    if (settings.deposit_ratio == null) missing.push('deposit_ratio');
    let suggest = null;                              // اگر سقف تکی هنوز ثبت نشده، آخرین سقف ماه‌به‌ماه پیشنهاد می‌شود
    if (settings.monthly_limit == null) { const r = await ctx.db.prepare('SELECT limit_amount FROM monthly_limits ORDER BY year DESC, month DESC LIMIT 1').first(); suggest = r ? r.limit_amount : null; }
    return { settings, defaults: SETTING_DEFAULTS, missing, monthly_limit_suggest: suggest };
  },

  async 'settings.save'(b, ctx) {
    const patch = validateSettingsPatch(b.settings);
    await saveSettings(ctx.db, patch);
    return { settings: await getSettings(ctx.db) };
  },

  async 'recurring.save'(b, ctx) {
    const type = b.type;
    if (type !== 'rent' && type !== 'salary') throw new ApiError(400, 'نوع پرداخت ماهانه نامعتبر است.', 'bad_type');
    const label = type === 'rent' ? 'اجاره' : 'حقوق';
    const amount = reqAmount(b.amount, `مبلغ ${label}`);
    const day = reqInt(b.day, `روز ${label}`, { min: 1, max: 31 });
    const { jy, jm } = isoToJalali(nowInfo(ctx).date);
    const from = monthKeyOf(jy, jm);
    const settings = await getSettings(ctx.db);
    const current = settings.recurring && typeof settings.recurring === 'object' ? settings.recurring : {};
    const copy = (rows) => (Array.isArray(rows) ? rows.map((x) => ({ amount: x.amount, day: x.day, from: x.from })) : []);
    const next = { rent: copy(current.rent), salary: copy(current.salary) };
    const idx = next[type].findIndex((x) => x.from === from);
    if (idx >= 0) next[type][idx] = { amount, day, from };
    else next[type].push({ amount, day, from });
    const patch = validateSettingsPatch({ recurring: next });
    await saveSettings(ctx.db, patch);
    const saved = await getSettings(ctx.db);
    return { recurring: saved.recurring };
  },

  async 'limits.list'(b, ctx) {
    const jy = reqInt(b.jy, 'سال', { min: 1300, max: 1500 });
    const { results } = await ctx.db.prepare('SELECT month, limit_amount FROM monthly_limits WHERE year = ? ORDER BY month').bind(jy).all();
    return { jy, limits: results };
  },

  async 'limits.save'(b, ctx) {
    const jy = reqInt(b.jy, 'سال', { min: 1300, max: 1500 });
    const jm = reqInt(b.jm, 'ماه', { min: 1, max: 12 });
    if (b.amount == null) {
      await ctx.db.prepare('DELETE FROM monthly_limits WHERE year=? AND month=?').bind(jy, jm).run();
      return { jy, jm, amount: null };
    }
    const amount = reqInt(b.amount, 'سقف', { min: 0, max: MAX_AMOUNT });
    await ctx.db.prepare('INSERT INTO monthly_limits (year, month, limit_amount) VALUES (?,?,?) ON CONFLICT(year, month) DO UPDATE SET limit_amount=excluded.limit_amount')
      .bind(jy, jm, amount).run();
    return { jy, jm, amount };
  },

  // ===== تعطیلات =====
  async 'holidays.list'(b, ctx) {
    const jy = reqInt(b.jy, 'سال', { min: 1300, max: 1500 });
    const { results } = await ctx.db.prepare('SELECT date, title, kind, is_working_day, sales_factor, source FROM holidays WHERE date BETWEEN ? AND ? ORDER BY date')
      .bind(jalaliToIso(jy, 1, 1), jalaliToIso(jy, 12, jalaliMonthLength(jy, 12))).all();
    return { jy, holidays: results };
  },

  async 'holidays.save'(b, ctx) {
    const date = reqDate(b.date);
    const title = reqText(b.title, 100, 'عنوان');
    const kind = b.kind === 'pharmacy' ? 'pharmacy' : 'official';
    const working = b.is_working_day ? 1 : 0;
    const factor = b.sales_factor == null ? null : reqInt(b.sales_factor, 'ضریب فروش', { min: 0, max: 100 });
    await ctx.db.prepare("INSERT INTO holidays (date, title, kind, is_working_day, sales_factor, source) VALUES (?,?,?,?,?,'manual') ON CONFLICT(date) DO UPDATE SET title=excluded.title, kind=excluded.kind, is_working_day=excluded.is_working_day, sales_factor=excluded.sales_factor, source='manual'")
      .bind(date, title, kind, working, factor).run();
    return { date };
  },

  async 'holidays.delete'(b, ctx) {
    const date = reqDate(b.date);
    await ctx.db.prepare('DELETE FROM holidays WHERE date = ?').bind(date).run();
    return { deleted: date };
  },

  async 'holidays.fetch'(b, ctx) {
    const year = reqInt(b.year, 'سال', { min: 1300, max: 1500 });
    const f = ctx.fetch || globalThis.fetch;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 8000);
    let json;
    try {
      const res = await f(`https://api.persian-calendar.ir/api/v1/calendar/get-year/${year}`, { signal: ac.signal, headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error('status ' + res.status);
      json = await res.json();
    } catch {
      throw new ApiError(502, 'دریافت از سرویس تقویم ممکن نشد (ممکن است از خارج ایران مسدود باشد). JSON را از مرورگر خودتان کپی و جایگذاری کنید.', 'fetch_failed');
    } finally {
      clearTimeout(timer);
    }
    return { json, preview: previewHolidays(json) };
  },

  async 'holidays.import'(b, ctx) {
    let json = b.json;
    if (typeof json === 'string') {
      try { json = JSON.parse(json); } catch { throw new ApiError(400, 'متن واردشده JSON معتبر نیست.', 'bad_json'); }
    }
    const preview = previewHolidays(json);
    if (b.commit !== true) return { committed: false, preview };
    if (!preview.ok) throw new ApiError(400, 'داده معتبر نیست: ' + preview.problems.join(' | '), 'bad_holiday_data');
    const y = preview.year;
    const stmts = [
      ctx.db.prepare("DELETE FROM holidays WHERE source = 'api' AND date BETWEEN ? AND ?").bind(jalaliToIso(y, 1, 1), jalaliToIso(y, 12, jalaliMonthLength(y, 12))),
      ...preview.rows.map((r) => ctx.db.prepare("INSERT OR IGNORE INTO holidays (date, title, kind, is_working_day, sales_factor, source) VALUES (?,?,?,?,?,'api')")
        .bind(r.date, String(r.title).slice(0, 100), 'official', 0, null)),
    ];
    await ctx.db.batch(stmts);
    return { committed: true, year: y, count: preview.rows.length };
  },


  // ===== موجودی و سفارش =====
  async 'inventory.meta'(_b, ctx) {
    const meta = await ctx.db.prepare('SELECT upload_id, uploaded_at, stock_rows, sales_rows, groups, chunks FROM inventory_meta WHERE id = 1').first();
    const settings = await getSettings(ctx.db);
    return { meta: meta || null, overstock_factor: settings.overstock_factor };
  },

  async 'inventory.data'(_b, ctx) {
    const meta = await ctx.db.prepare('SELECT upload_id, uploaded_at, stock_rows, sales_rows, groups, chunks FROM inventory_meta WHERE id = 1').first();
    if (!meta) return { meta: null, chunks: [] };
    const { results } = await ctx.db.prepare('SELECT data FROM inventory_chunks WHERE upload_id = ? ORDER BY idx').bind(meta.upload_id).all();
    return { meta, chunks: results.map((r) => r.data) }; // هر تکه متن JSON است؛ سمت مرورگر خوانده می‌شود (CPU سرور کم می‌ماند)
  },

  async 'inventory.chunk'(b, ctx) {
    const uploadId = uploadIdOf(b);
    const idx = reqInt(b.idx, 'شمارهٔ تکه', { min: 0, max: MAX_CHUNKS - 1 });
    validateInventoryChunk(b.data);
    await ctx.db.prepare('INSERT OR REPLACE INTO inventory_chunks (upload_id, idx, data) VALUES (?,?,?)').bind(uploadId, idx, b.data).run();
    return { idx };
  },

  async 'inventory.commit'(b, ctx) {
    const uploadId = uploadIdOf(b);
    const total = reqInt(b.total, 'تعداد تکه‌ها', { min: 1, max: MAX_CHUNKS });
    const stockRows = reqInt(b.stock_rows, 'ردیف موجودی', { min: 0, max: 1_000_000 });
    const salesRows = reqInt(b.sales_rows, 'ردیف فروش', { min: 0, max: 1_000_000 });
    const groups = reqInt(b.groups, 'تعداد ژنریک', { min: 1, max: 100_000 });
    const st = await ctx.db.prepare('SELECT COUNT(*) AS n, MIN(idx) AS lo, MAX(idx) AS hi FROM inventory_chunks WHERE upload_id = ?').bind(uploadId).first();
    if (st.n !== total || st.lo !== 0 || st.hi !== total - 1) {
      throw new ApiError(400, 'آپلود کامل نشده است؛ دوباره تلاش کنید.', 'incomplete_upload');
    }
    const now = nowInfo(ctx).iso;
    await ctx.db.batch([ // یک تراکنش: نسخهٔ قبلی تا آخرین لحظه سالم می‌ماند
      ctx.db.prepare('INSERT INTO inventory_meta (id, upload_id, uploaded_at, stock_rows, sales_rows, groups, chunks) VALUES (1,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET upload_id=excluded.upload_id, uploaded_at=excluded.uploaded_at, stock_rows=excluded.stock_rows, sales_rows=excluded.sales_rows, groups=excluded.groups, chunks=excluded.chunks')
        .bind(uploadId, now, stockRows, salesRows, groups, total),
      ctx.db.prepare('DELETE FROM inventory_chunks WHERE upload_id != ?').bind(uploadId),
    ]);
    return { upload_id: uploadId, uploaded_at: now, groups };
  },

  async 'inventory.clear'(b, ctx) {
    if (b.confirm !== true) throw new ApiError(400, 'برای حذف باید تأیید کنید.', 'confirm_required');
    await ctx.db.batch([ctx.db.prepare('DELETE FROM inventory_chunks'), ctx.db.prepare('DELETE FROM inventory_meta')]);
    return { cleared: true };
  },

  // ===== پشتیبان =====
  async 'backup.export'(_b, ctx) {
    const q = async (sql) => (await ctx.db.prepare(sql).all()).results;
    return {
      app: 'pharmacy-cheque-app', version: 1, exported_at: nowInfo(ctx).iso,
      checks: await q('SELECT * FROM checks ORDER BY id'),
      daily_sales: await q('SELECT * FROM daily_sales ORDER BY id'),
      monthly_limits: await q('SELECT * FROM monthly_limits ORDER BY id'),
      balance_entries: await q('SELECT * FROM balance_entries ORDER BY id'),
      holidays: await q('SELECT * FROM holidays ORDER BY id'),
      settings: await q('SELECT key, value FROM settings ORDER BY key'),
    };
  },

  async 'backup.import'(b, ctx) {
    if (b.confirm !== true) throw new ApiError(400, 'بازیابی همهٔ اطلاعات فعلی را جایگزین می‌کند؛ باید تأیید کنید.', 'confirm_required');
    const d = b.data;
    if (!d || d.app !== 'pharmacy-cheque-app' || d.version !== 1) throw new ApiError(400, 'فایل پشتیبان معتبر نیست.', 'bad_backup');
    for (const k of ['checks', 'daily_sales', 'monthly_limits', 'balance_entries', 'holidays', 'settings']) {
      if (!Array.isArray(d[k])) throw new ApiError(400, `بخش «${k}» در فایل پشتیبان نیست.`, 'bad_backup');
    }
    const stmts = [];
    const del = (t) => stmts.push(ctx.db.prepare(`DELETE FROM ${t}`));
    ['checks', 'daily_sales', 'monthly_limits', 'balance_entries', 'holidays', 'settings'].forEach(del);

    for (const c of d.checks) {
      const v = validateCheckInput(c);
      const id = reqInt(c.id, 'شناسه', { min: 1 });
      stmts.push(ctx.db.prepare('INSERT INTO checks (id, account_id, payee, amount, due_date, check_number, bank, description, status, paid_date, created_at, updated_at) VALUES (?,1,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, v.payee, v.amount, v.due_date, v.check_number, v.bank, v.description, v.status, v.paid_date, String(c.created_at || ''), String(c.updated_at || '')));
    }
    for (const s of d.daily_sales) {
      stmts.push(ctx.db.prepare('INSERT INTO daily_sales (date, actual_sales, created_at, updated_at) VALUES (?,?,?,?)')
        .bind(reqDate(s.date), reqInt(s.actual_sales, 'فروش', { min: 0, max: MAX_AMOUNT }), String(s.created_at || ''), String(s.updated_at || '')));
    }
    for (const l of d.monthly_limits) {
      stmts.push(ctx.db.prepare('INSERT INTO monthly_limits (year, month, limit_amount) VALUES (?,?,?)')
        .bind(reqInt(l.year, 'سال', { min: 1300, max: 1500 }), reqInt(l.month, 'ماه', { min: 1, max: 12 }), reqInt(l.limit_amount, 'سقف', { min: 0, max: MAX_AMOUNT })));
    }
    for (const e of d.balance_entries) {
      stmts.push(ctx.db.prepare('INSERT INTO balance_entries (account_id, balance, balance_date, entered_hour, created_at) VALUES (1,?,?,?,?)')
        .bind(reqInt(e.balance, 'موجودی'), reqDate(e.balance_date), Number(e.entered_hour) || 0, String(e.created_at || '')));
    }
    for (const h of d.holidays) {
      stmts.push(ctx.db.prepare('INSERT INTO holidays (date, title, kind, is_working_day, sales_factor, source) VALUES (?,?,?,?,?,?)')
        .bind(reqDate(h.date), reqText(h.title, 100, 'عنوان'), h.kind === 'pharmacy' ? 'pharmacy' : 'official', h.is_working_day ? 1 : 0,
          h.sales_factor == null ? null : reqInt(h.sales_factor, 'ضریب', { min: 0, max: 100 }), h.source === 'api' ? 'api' : 'manual'));
    }
    const patch = {};
    for (const s of d.settings) {
      if (!(s.key in SETTING_DEFAULTS)) continue;
      try { patch[s.key] = JSON.parse(s.value); } catch { continue; }
    }
    const clean = validateSettingsPatch(patch);
    for (const [k, v] of Object.entries(clean)) {
      stmts.push(ctx.db.prepare('INSERT INTO settings (key, value) VALUES (?,?)').bind(k, JSON.stringify(v)));
    }
    await ctx.db.batch(stmts); // یک تراکنش: یا همه یا هیچ
    return { restored: { checks: d.checks.length, daily_sales: d.daily_sales.length, balance_entries: d.balance_entries.length } };
  },
};

// ---------- موجودی و سفارش (آپلود از اکسل) ----------
const UPLOAD_ID = /^[0-9a-f]{16,40}$/;
const MAX_CHUNK_CHARS = 200_000;
const MAX_CHUNKS = 60;
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

function validateInventoryChunk(text) {
  const bad = () => new ApiError(400, 'تکهٔ داده نامعتبر است.', 'bad_chunk');
  if (typeof text !== 'string' || !text || text.length > MAX_CHUNK_CHARS) throw bad();
  let arr;
  try { arr = JSON.parse(text); } catch { throw bad(); }
  if (!Array.isArray(arr) || !arr.length || arr.length > 3000) throw bad();
  for (const g of arr) {
    if (!Array.isArray(g) || g.length !== 6 || typeof g[0] !== 'string' || !g[0] || g[0].length > 400) throw bad();
    if (!isNum(g[1]) || !isNum(g[2]) || !isNum(g[3]) || !Number.isInteger(g[4]) || g[4] < 0 || g[4] > 3) throw bad();
    if (!Array.isArray(g[5]) || g[5].length > 300) throw bad();
    for (const r of g[5]) if (!Array.isArray(r) || r.length !== 3 || typeof r[0] !== 'string' || r[0].length > 400 || !isNum(r[1]) || !isNum(r[2])) throw bad();
  }
}
const uploadIdOf = (b) => {
  if (typeof b.uploadId !== 'string' || !UPLOAD_ID.test(b.uploadId)) throw new ApiError(400, 'شناسهٔ آپلود نامعتبر است.', 'bad_upload');
  return b.uploadId;
};

function previewHolidays(json) {
  const r = parseHolidayApiResponse(json, { jalaliToIso, jalaliYearLength, isValidJalali });
  return { ok: r.ok, year: r.year ?? null, dayCount: r.dayCount ?? 0, expected: r.expected ?? null, problems: r.problems, rows: r.rows };
}

export async function dispatch(name, body, ctx) {
  const h = Object.prototype.hasOwnProperty.call(handlers, name) ? handlers[name] : null;
  if (!h) throw new ApiError(404, 'درخواست نامعتبر.', 'unknown_endpoint');
  return h(body && typeof body === 'object' ? body : {}, ctx);
}

export const ENDPOINTS = Object.keys(handlers);
