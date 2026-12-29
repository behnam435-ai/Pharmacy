// اعتبارسنجی ورودی‌ها. هر خطا یک ApiError با پیام فارسی است.
import { isoToEpochDays } from './jalali.js';
import { normalizeDigits } from './jalali.js';

export class ApiError extends Error {
  constructor(status, message, code = 'error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const MAX_AMOUNT = 10_000_000_000_000; // ۱۰ تریلیون تومان
export const STATUSES = ['registered', 'paid', 'cancelled'];

export function reqInt(v, name, { min = -MAX_AMOUNT, max = MAX_AMOUNT } = {}) {
  let n = v;
  if (typeof v === 'string') {
    const s = normalizeDigits(v).replace(/,/g, '').trim();
    if (!/^-?\d+$/.test(s)) throw new ApiError(400, `«${name}» باید عدد صحیح باشد.`, 'bad_' + name);
    n = Number(s);
  }
  if (!Number.isSafeInteger(n)) throw new ApiError(400, `«${name}» باید عدد صحیح باشد.`, 'bad_' + name);
  if (n < min || n > max) throw new ApiError(400, `«${name}» خارج از محدودهٔ مجاز است.`, 'bad_' + name);
  return n;
}

export function reqAmount(v, name = 'مبلغ') {
  return reqInt(v, name, { min: 1, max: MAX_AMOUNT });
}

export function reqDate(v, name = 'تاریخ') {
  if (typeof v !== 'string') throw new ApiError(400, `«${name}» نامعتبر است.`, 'bad_date');
  try { isoToEpochDays(v); } catch { throw new ApiError(400, `«${name}» نامعتبر است.`, 'bad_date'); }
  const y = Number(v.slice(0, 4));
  if (y < 1900 || y > 2200) throw new ApiError(400, `«${name}» خارج از محدوده است.`, 'bad_date');
  return v;
}

export function optText(v, max, name) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string') throw new ApiError(400, `«${name}» باید متن باشد.`, 'bad_text');
  const t = v.trim();
  if (t.length > max) throw new ApiError(400, `«${name}» بیش از حد طولانی است.`, 'bad_text');
  return t || null;
}

export function reqText(v, max, name) {
  const t = optText(v, max, name);
  if (!t) throw new ApiError(400, `«${name}» الزامی است.`, 'missing_' + name);
  return t;
}

export function reqStatus(v) {
  if (!STATUSES.includes(v)) throw new ApiError(400, 'وضعیت چک نامعتبر است.', 'bad_status');
  return v;
}

export function validateCheckInput(b) {
  const status = b.status == null ? 'registered' : reqStatus(b.status);
  return {
    payee: reqText(b.payee, 200, 'گیرنده'),
    amount: reqAmount(b.amount),
    due_date: reqDate(b.due_date, 'تاریخ سررسید'),
    check_number: optText(b.check_number, 50, 'شماره چک'),
    bank: optText(b.bank, 100, 'بانک'),
    description: optText(b.description, 500, 'توضیحات'),
    status,
    paid_date: b.paid_date ? reqDate(b.paid_date, 'تاریخ پرداخت') : null,
  };
}

// ---- تنظیمات ----
export const SETTING_DEFAULTS = {
  deposit_ratio: null,           // درصد واریزی (۰ تا ۱۰۰)؛ باید توسط کاربر تنظیم شود
  deposit_delay_days: 1,
  average_window: 30,
  weekly_off_days: [5],           // ۵ = جمعه
  holiday_sales_factor: 0,        // درصد
  safety_margin: 0,               // تومان
  horizon_days: 90,
  cheque_cutoff_hour: 13,
  limit_warn_pct: 90,
  heavy_day_multiple: 3,
  overstock_factor: 4,            // مازاد = موجودی بیشتر از این ضریب × فروش سه‌ماهه
  monthly_limit: null,            // سقف تکی چک برای همه‌ی ماه‌ها (تومان)؛ اگر خالی باشد سقف‌های قدیمیِ ماه‌به‌ماه خوانده می‌شود
  recurring: { rent: [], salary: [] }, // پرداخت‌های ماهانهٔ تکرارشونده؛ هر نوع [{ amount, day, from }] با نسخه‌های صعودی
};

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function validateRecurring(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ApiError(400, 'تنظیم پرداخت‌های ماهانه نامعتبر است.', 'bad_recurring');
  for (const k of Object.keys(v)) {
    if (k !== 'rent' && k !== 'salary') throw new ApiError(400, 'نوع پرداخت ماهانه ناشناخته است.', 'bad_recurring');
  }
  const out = {};
  for (const [type, label] of [['rent', 'اجاره'], ['salary', 'حقوق']]) {
    const list = v[type] == null ? [] : v[type];
    if (!Array.isArray(list) || list.length > 240) throw new ApiError(400, `فهرست ${label} نامعتبر است.`, 'bad_recurring');
    const seen = new Set();
    const rows = list.map((x) => {
      if (!x || typeof x !== 'object' || Array.isArray(x)) throw new ApiError(400, `نسخهٔ ${label} نامعتبر است.`, 'bad_recurring');
      const amount = reqInt(x.amount, `مبلغ ${label}`, { min: 1, max: MAX_AMOUNT });
      const day = reqInt(x.day, `روز ${label}`, { min: 1, max: 31 });
      if (typeof x.from !== 'string' || !MONTH_KEY_RE.test(x.from)) throw new ApiError(400, `ماه شروع ${label} نامعتبر است.`, 'bad_recurring');
      if (seen.has(x.from)) throw new ApiError(400, `ماه شروع تکراری در ${label} وجود دارد.`, 'bad_recurring');
      seen.add(x.from);
      return { amount, day, from: x.from };
    });
    rows.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
    out[type] = rows;
  }
  return out;
}

const SETTING_RULES = {
  deposit_ratio: (v) => (v === null ? null : reqInt(v, 'درصد واریزی', { min: 0, max: 100 })),
  deposit_delay_days: (v) => reqInt(v, 'تأخیر واریز', { min: 0, max: 7 }),
  average_window: (v) => reqInt(v, 'تعداد روز میانگین', { min: 1, max: 90 }),
  weekly_off_days: (v) => {
    if (!Array.isArray(v) || v.length > 6) throw new ApiError(400, 'روزهای تعطیل هفته نامعتبر است.', 'bad_weekly');
    const out = [...new Set(v.map((x) => reqInt(x, 'روز هفته', { min: 0, max: 6 })))].sort();
    return out;
  },
  holiday_sales_factor: (v) => reqInt(v, 'ضریب فروش تعطیل', { min: 0, max: 100 }),
  safety_margin: (v) => reqInt(v, 'حاشیهٔ ایمنی', { min: 0, max: MAX_AMOUNT }),
  horizon_days: (v) => reqInt(v, 'افق پیش‌بینی', { min: 7, max: 365 }),
  cheque_cutoff_hour: (v) => reqInt(v, 'ساعت قطع چک', { min: 0, max: 23 }),
  limit_warn_pct: (v) => reqInt(v, 'درصد هشدار سقف', { min: 1, max: 100 }),
  heavy_day_multiple: (v) => reqInt(v, 'ضریب روز سنگین', { min: 1, max: 100 }),
  overstock_factor: (v) => reqInt(v, 'ضریب مازاد', { min: 1, max: 50 }),
  monthly_limit: (v) => (v === null ? null : reqInt(v, 'سقف ماهانه', { min: 0, max: MAX_AMOUNT })),
  recurring: validateRecurring,
};

export function validateSettingsPatch(patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in SETTING_RULES)) throw new ApiError(400, `تنظیم ناشناخته: ${k}`, 'unknown_setting');
    out[k] = SETTING_RULES[k](v);
  }
  return out;
}
