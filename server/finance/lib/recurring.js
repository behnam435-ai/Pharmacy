// پرداخت‌های ماهانهٔ تکرارشونده (اجاره و حقوق). هر نوع یک برنامهٔ زمان‌بندی نسخه‌دار دارد؛
// هر نسخه { amount, day, from } که from کلید ماه شمسی «YYYY-MM» است. نسخه‌های صعودی و یکتا.
import { jalaliMonthLength, jalaliMonthRange, jalaliToIso } from './jalali.js';

export const RECURRING_TYPES = ['rent', 'salary'];
export const RECURRING_LABELS = { rent: 'اجاره', salary: 'حقوق' };

const MONTH_KEY_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

function parseMonthKey(key) {
  const m = MONTH_KEY_RE.exec(String(key == null ? '' : key));
  if (!m) return null;
  return { jy: Number(m[1]), jm: Number(m[2]) };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function keyOf(jy, jm) {
  return `${jy}-${pad2(jm)}`;
}

// افزودن (یا کاستن) چند ماه شمسی به کلید ماه «YYYY-MM»
export function addJalaliMonths(monthKey, n) {
  const p = parseMonthKey(monthKey);
  if (!p) return null;
  const total = p.jy * 12 + (p.jm - 1) + n;
  const y = Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12 + 1;
  return keyOf(y, m);
}

function nextMonthKey(key) {
  const p = parseMonthKey(key);
  return p.jm === 12 ? keyOf(p.jy + 1, 1) : keyOf(p.jy, p.jm + 1);
}

function dueDateFor(jy, jm, day) {
  const len = jalaliMonthLength(jy, jm);
  if (day <= len) return jalaliToIso(jy, jm, day);
  // روز ناموجود در ماه (مثل ۳۱ در ماه ۳۰روزه یا ۳۰ در اسفند غیرکبیسه) → اول ماه بعد
  const [ny, nm] = jm === 12 ? [jy + 1, 1] : [jy, jm + 1];
  return jalaliToIso(ny, nm, 1);
}

// رخدادهای پرداخت ماهانه از max(اولین نسخه، fromMonthKey) تا throughMonthKey
export function recurringOccurrences(recurring, { fromMonthKey, throughMonthKey } = {}) {
  const conf = recurring && typeof recurring === 'object' ? recurring : {};
  const types = [];
  for (const type of RECURRING_TYPES) {
    const raw = Array.isArray(conf[type]) ? conf[type] : [];
    const versions = raw
      .filter((v) => v && parseMonthKey(v.from))
      .map((v) => ({ amount: v.amount, day: v.day, from: v.from }))
      .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
    if (versions.length) types.push({ type, label: RECURRING_LABELS[type], versions });
  }
  if (!types.length || !parseMonthKey(throughMonthKey)) return [];

  const earliest = types.reduce((m, t) => (t.versions[0].from < m ? t.versions[0].from : m), types[0].versions[0].from);
  let start = earliest;
  if (parseMonthKey(fromMonthKey) && fromMonthKey > start) start = fromMonthKey;
  if (start > throughMonthKey) return [];

  const out = [];
  for (let key = start; key <= throughMonthKey; key = nextMonthKey(key)) {
    const { jy, jm } = parseMonthKey(key);
    for (const t of types) {
      let effective = null;
      for (const v of t.versions) {
        if (v.from <= key) effective = v;
        else break;
      }
      if (!effective) continue;
      out.push({
        id: `rc:${t.type}:${key}`,
        type: t.type,
        label: t.label,
        amount: effective.amount,
        due_date: dueDateFor(jy, jm, effective.day),
      });
    }
  }
  return out.sort((a, b) =>
    a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 :
      a.type < b.type ? -1 : a.type > b.type ? 1 : 0);
}

// رخدادهایی که سررسیدشان در ماه شمسی مشخص‌شده (jy/jm) است
export function recurringForMonth(recurring, jy, jm) {
  const key = keyOf(jy, jm);
  const range = jalaliMonthRange(jy, jm);
  const prev = addJalaliMonths(key, -1);
  return recurringOccurrences(recurring, { fromMonthKey: prev, throughMonthKey: key })
    .filter((r) => r.due_date >= range.start && r.due_date <= range.end);
}
