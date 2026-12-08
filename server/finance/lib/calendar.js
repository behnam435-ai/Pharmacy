// روز کاری بانکی، روز فروش و ضریب فروش.
// holidays: آرایه‌ای از { date, title, kind: 'official'|'pharmacy', is_working_day, sales_factor }
// sales_factor به‌صورت درصد صحیح (۰ تا ۱۰۰) یا null (= مقدار پیش‌فرض تعطیلی)

import { weekdayJs, addDays } from './jalali.js';

export const FRIDAY = 5; // مطابق getUTCDay

export function makeCalendar({
  holidays = [],
  weeklyOffDays = [FRIDAY],
  holidayDefaultPct = 0,
} = {}) {
  const map = new Map();
  for (const h of holidays) map.set(h.date, h);
  const weekly = new Set(weeklyOffDays);

  function entry(iso) {
    return map.get(iso) || null;
  }

  // روز کاری بانکی: تعطیلی رسمی و روزهای تعطیل هفتگی بانک بسته‌اند.
  // تعطیلی «داروخانه» روی بانک اثر ندارد.
  function isBankDay(iso) {
    const e = entry(iso);
    if (e && e.kind === 'official') {
      if (e.is_working_day) return true; // اصلاح دستی: روز کاری
      return false;
    }
    return !weekly.has(weekdayJs(iso));
  }

  // روز فروش عادی (کاری کامل): نه تعطیل رسمی/داروخانه و نه تعطیل هفتگی
  function isRegularWorkingDay(iso) {
    const e = entry(iso);
    if (e) return !!e.is_working_day;
    return !weekly.has(weekdayJs(iso));
  }

  // ضریب فروش به درصد
  function salesFactorPct(iso) {
    const e = entry(iso);
    if (e) {
      if (e.is_working_day) return 100;
      return e.sales_factor == null ? holidayDefaultPct : e.sales_factor;
    }
    return weekly.has(weekdayJs(iso)) ? holidayDefaultPct : 100;
  }

  // اولین روز کاری بانکی >= iso
  function nextBankDay(iso) {
    let d = iso;
    for (let i = 0; i < 30; i++) {
      if (isBankDay(d)) return d;
      d = addDays(d, 1);
    }
    return d; // حالت غیرمنتظره (۳۰ روز تعطیل پیاپی)
  }

  function holidayInfo(iso) {
    return entry(iso);
  }

  return { isBankDay, isRegularWorkingDay, salesFactorPct, nextBankDay, holidayInfo };
}

// تبدیل پاسخ api.persian-calendar.ir به ردیف‌های جدول holidays
// ورودی: { data: [{ date:'1405/01/01', isHoliday, holidayDescription }] , totalCount }
export function parseHolidayApiResponse(json, { jalaliToIso, jalaliYearLength, isValidJalali }) {
  const problems = [];
  if (!json || !Array.isArray(json.data)) {
    return { ok: false, error: 'ساختار پاسخ نامعتبر است (فیلد data یافت نشد).', rows: [], problems };
  }
  const rows = [];
  const seen = new Set();
  let year = null;
  for (const item of json.data) {
    const raw = item.shamsiDate || item.date;
    const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(String(raw || '').trim());
    if (!m) { problems.push('تاریخ نامعتبر: ' + raw); continue; }
    const [jy, jm, jd] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!isValidJalali(jy, jm, jd)) { problems.push('تاریخ ناموجود در تقویم: ' + raw); continue; }
    if (year == null) year = jy;
    if (jy !== year) { problems.push('سال متفاوت در پاسخ: ' + raw); continue; }
    const iso = jalaliToIso(jy, jm, jd);
    if (seen.has(iso)) { problems.push('تاریخ تکراری: ' + raw); continue; }
    seen.add(iso);
    if (item.isHoliday === true) {
      rows.push({
        date: iso,
        title: item.holidayDescription || 'تعطیل',
        kind: 'official',
        is_working_day: 0,
        sales_factor: null,
        source: 'api',
      });
    }
  }
  const expected = year ? jalaliYearLength(year) : null;
  const dayCount = seen.size;
  if (expected && dayCount !== expected) {
    problems.push(`تعداد روزهای دریافتی ${dayCount} است ولی سال ${year} باید ${expected} روز باشد.`);
  }
  return { ok: problems.length === 0, year, dayCount, expected, rows, problems };
}
