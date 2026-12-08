// تقویم شمسی: تبدیل دقیق شمسی <-> میلادی، بدون وابستگی.
// قاعدهٔ کبیسه: چرخهٔ ۳۳ ساله (با تقویم رسمی برای سال‌های ۱۳۰۰ تا ۱۵۰۰ منطبق است).
// تاریخ میلادی به‌صورت متن YYYY-MM-DD (ISO) ذخیره می‌شود.

export const JALALI_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

// روزهای هفته به ترتیب JS: 0=یکشنبه ... 6=شنبه
export const WEEKDAYS_FA = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];

const MS_DAY = 86400000;
// لنگر: ۱ فروردین ۱۴۰۰ = ۲۱ مارس ۲۰۲۱
const ANCHOR_JY = 1400;
const ANCHOR_EPOCH_DAYS = Date.UTC(2021, 2, 21) / MS_DAY;

export function isLeapJalali(jy) {
  return (((25 * jy + 11) % 33) + 33) % 33 < 8;
}

export function jalaliMonthLength(jy, jm) {
  if (jm >= 1 && jm <= 6) return 31;
  if (jm >= 7 && jm <= 11) return 30;
  if (jm === 12) return isLeapJalali(jy) ? 30 : 29;
  throw new RangeError('ماه نامعتبر: ' + jm);
}

export function jalaliYearLength(jy) {
  return isLeapJalali(jy) ? 366 : 365;
}

export function isValidJalali(jy, jm, jd) {
  if (![jy, jm, jd].every(Number.isInteger)) return false;
  if (jy < 1300 || jy > 1500) return false;
  if (jm < 1 || jm > 12) return false;
  return jd >= 1 && jd <= jalaliMonthLength(jy, jm);
}

function dayOfYear(jm, jd) {
  let n = jd;
  for (let m = 1; m < jm; m++) n += m <= 6 ? 31 : 30;
  return n; // 1..366
}

// تعداد روز از epoch (UTC) برای یک تاریخ شمسی
export function jalaliToEpochDays(jy, jm, jd) {
  let days = ANCHOR_EPOCH_DAYS;
  if (jy >= ANCHOR_JY) {
    for (let y = ANCHOR_JY; y < jy; y++) days += jalaliYearLength(y);
  } else {
    for (let y = jy; y < ANCHOR_JY; y++) days -= jalaliYearLength(y);
  }
  return days + dayOfYear(jm, jd) - 1;
}

export function epochDaysToIso(n) {
  const d = new Date(n * MS_DAY);
  return d.toISOString().slice(0, 10);
}

export function isoToEpochDays(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new RangeError('تاریخ میلادی نامعتبر: ' + iso);
  const [y, m, d] = iso.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t).toISOString().slice(0, 10);
  if (back !== iso) throw new RangeError('تاریخ میلادی نامعتبر: ' + iso);
  return t / MS_DAY;
}

export function jalaliToIso(jy, jm, jd) {
  if (!isValidJalali(jy, jm, jd)) throw new RangeError(`تاریخ شمسی نامعتبر: ${jy}/${jm}/${jd}`);
  return epochDaysToIso(jalaliToEpochDays(jy, jm, jd));
}

export function isoToJalali(iso) {
  const n = isoToEpochDays(iso);
  let jy = ANCHOR_JY;
  let start = ANCHOR_EPOCH_DAYS;
  while (n < start) { jy--; start -= jalaliYearLength(jy); }
  while (n >= start + jalaliYearLength(jy)) { start += jalaliYearLength(jy); jy++; }
  let rem = n - start; // 0-based روز سال
  let jm = 1;
  while (rem >= jalaliMonthLength(jy, jm)) { rem -= jalaliMonthLength(jy, jm); jm++; }
  return { jy, jm, jd: rem + 1 };
}

export function formatJalali(iso, { withWeekday = false } = {}) {
  const { jy, jm, jd } = isoToJalali(iso);
  const s = `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
  return withWeekday ? `${WEEKDAYS_FA[weekdayJs(iso)]} ${s}` : s;
}

export function formatJalaliLong(iso) {
  const { jy, jm, jd } = isoToJalali(iso);
  return `${jd} ${JALALI_MONTHS[jm - 1]} ${jy}`;
}

// 0=یکشنبه ... 6=شنبه (مطابق JS)
export function weekdayJs(iso) {
  return new Date(isoToEpochDays(iso) * MS_DAY).getUTCDay();
}

export function addDays(iso, n) {
  return epochDaysToIso(isoToEpochDays(iso) + n);
}

export function diffDays(isoA, isoB) {
  return isoToEpochDays(isoA) - isoToEpochDays(isoB);
}

// بازهٔ میلادی (ISO) یک ماه شمسی
export function jalaliMonthRange(jy, jm) {
  return {
    start: jalaliToIso(jy, jm, 1),
    end: jalaliToIso(jy, jm, jalaliMonthLength(jy, jm)),
  };
}

// کلید ماه شمسی یک تاریخ ISO، مثل «1405-08»
export function jalaliMonthKey(iso) {
  const { jy, jm } = isoToJalali(iso);
  return `${jy}-${String(jm).padStart(2, '0')}`;
}

// ---- اعداد فارسی/عربی ----
const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

export function normalizeDigits(str) {
  return String(str)
    .replace(/[۰-۹]/g, (c) => String(FA.indexOf(c)))
    .replace(/[٠-٩]/g, (c) => String(AR.indexOf(c)))
    .replace(/[٬،,]/g, ',')
    .replace(/٫/g, '.');
}

export function toPersianDigits(value) {
  return String(value).replace(/\d/g, (d) => FA[Number(d)]);
}
