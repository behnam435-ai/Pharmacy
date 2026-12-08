// دسترسی به D1. همهٔ کوئری‌ها پارامتری هستند (بدون الحاق متن).
import { SETTING_DEFAULTS } from './lib/validate.js';
import { addDays } from './lib/jalali.js';

const pad2 = (n) => String(n).padStart(2, '0');

// مفروضات ثابت پیش‌بینی (دیگر قابل تنظیم نیستند): واریز ۱۰۰٪، تأخیر ۱ روز، میانگین ۲۵ روز کاری، قطع چک ساعت ۱۳، ضریب فروش تعطیل ۰، تعطیل هفتگی فقط جمعه
export const FIXED_SETTINGS = { deposit_ratio: 100, deposit_delay_days: 1, average_window: 25, cheque_cutoff_hour: 13, holiday_sales_factor: 0, weekly_off_days: [5] };

export async function getSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const s = { ...SETTING_DEFAULTS };
  for (const r of results) {
    if (!(r.key in SETTING_DEFAULTS)) continue;
    try { s[r.key] = JSON.parse(r.value); } catch { /* مقدار خراب: پیش‌فرض */ }
  }
  return { ...s, ...FIXED_SETTINGS };
}

export async function saveSettings(db, patch) {
  const stmts = Object.entries(patch).map(([k, v]) =>
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind(k, JSON.stringify(v)));
  if (stmts.length) await db.batch(stmts);
}

export async function getLatestBalance(db) {
  return db.prepare('SELECT id, balance, balance_date, entered_hour, created_at FROM balance_entries ORDER BY id DESC LIMIT 1').first();
}

export async function loadState(db, now) {
  const [settings, anchorRow, checks, salesRows, holidays, limitRows] = await Promise.all([
    getSettings(db),
    getLatestBalance(db),
    db.prepare('SELECT id, payee, amount, due_date, check_number, bank, description, status, paid_date FROM checks ORDER BY due_date, id').all(),
    db.prepare('SELECT date, actual_sales FROM daily_sales WHERE date >= ? ORDER BY date').bind(addDays(now.date, -400)).all(),
    db.prepare('SELECT date, title, kind, is_working_day, sales_factor, source FROM holidays ORDER BY date').all(),
    db.prepare('SELECT year, month, limit_amount FROM monthly_limits').all(),
  ]);
  const sales = new Map(salesRows.results.map((r) => [r.date, r.actual_sales]));
  const limits = {};
  for (const l of limitRows.results) limits[`${l.year}-${pad2(l.month)}`] = l.limit_amount;
  const one = settings.monthly_limit;       // سقف تکی: برای هر ماه همان عدد (ورودی‌های قدیمی ماه‌به‌ماه فقط وقتی سقف تکی نیست)
  const limitsAll = one == null ? limits : new Proxy(limits, { get: (t, k) => (typeof k === 'string' && /^\d{4}-\d{2}$/.test(k) ? one : t[k]) });
  return {
    today: now.date,
    hour: now.hour,
    settings,
    anchor: anchorRow
      ? { balance: anchorRow.balance, date: anchorRow.balance_date, enteredHour: anchorRow.entered_hour }
      : null,
    checks: checks.results,
    sales,
    holidays: holidays.results,
    limits: limitsAll,
  };
}
