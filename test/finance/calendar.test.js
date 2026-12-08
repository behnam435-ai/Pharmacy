import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCalendar, parseHolidayApiResponse } from '../../server/finance/lib/calendar.js';
import {
  jalaliToIso, jalaliYearLength, isValidJalali, jalaliMonthLength,
} from '../../server/finance/lib/jalali.js';

// ۲۰۲۶-۱۱-۲۲ یکشنبه، ۲۶ پنجشنبه، ۲۷ جمعه، ۲۸ شنبه
test('روز کاری بانکی: جمعه بسته، پنجشنبه باز', () => {
  const c = makeCalendar();
  assert.equal(c.isBankDay('2026-11-26'), true);  // پنجشنبه
  assert.equal(c.isBankDay('2026-11-27'), false); // جمعه
  assert.equal(c.isBankDay('2026-11-28'), true);  // شنبه
});

test('تعطیل رسمی بانک را می‌بندد؛ تعطیل داروخانه نه', () => {
  const c = makeCalendar({ holidays: [
    { date: '2026-11-24', title: 'x', kind: 'official', is_working_day: 0, sales_factor: null },
    { date: '2026-11-25', title: 'y', kind: 'pharmacy', is_working_day: 0, sales_factor: null },
  ] });
  assert.equal(c.isBankDay('2026-11-24'), false);
  assert.equal(c.isBankDay('2026-11-25'), true);
  assert.equal(c.salesFactorPct('2026-11-25'), 0);
});

test('اولین روز کاری بعد: پنجشنبه تعطیل رسمی + جمعه -> شنبه', () => {
  const c = makeCalendar({ holidays: [
    { date: '2026-11-26', title: 'x', kind: 'official', is_working_day: 0, sales_factor: null },
  ] });
  assert.equal(c.nextBankDay('2026-11-26'), '2026-11-28');
  assert.equal(c.nextBankDay('2026-11-27'), '2026-11-28');
  assert.equal(c.nextBankDay('2026-11-28'), '2026-11-28');
});

test('تغییر دستی روز تعطیل به کاری و ضریب فروش', () => {
  const c = makeCalendar({ holidays: [
    { date: '2026-11-27', title: 'جمعهٔ کاری', kind: 'official', is_working_day: 1, sales_factor: null },
    { date: '2026-12-04', title: 'تعطیلی با فعالیت محدود', kind: 'pharmacy', is_working_day: 0, sales_factor: 30 },
  ] });
  assert.equal(c.isBankDay('2026-11-27'), true);
  assert.equal(c.salesFactorPct('2026-11-27'), 100);
  assert.equal(c.salesFactorPct('2026-12-04'), 30);
  assert.equal(c.isRegularWorkingDay('2026-12-04'), false);
});

test('جمعه ضریب فروش پیش‌فرض (صفر) دارد و قابل تنظیم است', () => {
  assert.equal(makeCalendar().salesFactorPct('2026-11-27'), 0);
  assert.equal(makeCalendar({ holidayDefaultPct: 30 }).salesFactorPct('2026-11-27'), 30);
});

// --- واردکردن تعطیلات از API ---
const helpers = { jalaliToIso, jalaliYearLength, isValidJalali };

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

test('پاسخ سالم API پذیرفته می‌شود', () => {
  const r = parseHolidayApiResponse(fakeYear(1404, { '1404/01/01': 'نوروز', '1404/01/02': 'نوروز' }), helpers);
  assert.equal(r.ok, true);
  assert.equal(r.dayCount, 365);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].date, '2025-03-21');
  assert.equal(r.rows[0].kind, 'official');
});

test('سال کبیسه با ۳۶۵ روز (مثل نمونهٔ مستندات) هشدار می‌دهد', () => {
  const r = parseHolidayApiResponse(fakeYear(1403, {}, 1), helpers);
  assert.equal(r.ok, false);
  assert.match(r.problems.join(' '), /366/);
});

test('پاسخ خراب یا تاریخ نامعتبر رد می‌شود', () => {
  assert.equal(parseHolidayApiResponse({ foo: 1 }, helpers).ok, false);
  assert.equal(parseHolidayApiResponse(null, helpers).ok, false);
  const bad = fakeYear(1404);
  bad.data.push({ date: '1404/12/30', shamsiDate: '1404/12/30', isHoliday: false });
  const r = parseHolidayApiResponse(bad, helpers);
  assert.equal(r.ok, false);
  assert.match(r.problems.join(' '), /ناموجود/);
});
