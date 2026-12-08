import test from 'node:test';
import assert from 'node:assert/strict';
import {
  jalaliToIso, isoToJalali, isLeapJalali, jalaliMonthLength, isValidJalali,
  weekdayJs, normalizeDigits, addDays, formatJalali, jalaliYearLength,
} from '../../server/finance/lib/jalali.js';

// ۱ فروردین هر سال (تاریخ‌های مرجع نوروز)
const NOWRUZ = {
  1400: '2021-03-21', 1401: '2022-03-21', 1402: '2023-03-21', 1403: '2024-03-20',
  1404: '2025-03-21', 1405: '2026-03-21', 1406: '2027-03-21', 1407: '2028-03-20',
  1408: '2029-03-20', 1409: '2030-03-21',
};

test('نوروز سال‌های ۱۴۰۰ تا ۱۴۰۹ درست تبدیل می‌شود', () => {
  for (const [y, iso] of Object.entries(NOWRUZ)) {
    assert.equal(jalaliToIso(Number(y), 1, 1), iso, 'سال ' + y);
    assert.deepEqual(isoToJalali(iso), { jy: Number(y), jm: 1, jd: 1 });
  }
});

test('سال‌های کبیسه', () => {
  for (const y of [1399, 1403, 1408, 1412]) assert.equal(isLeapJalali(y), true, String(y));
  for (const y of [1400, 1401, 1402, 1404, 1405, 1406, 1407]) assert.equal(isLeapJalali(y), false, String(y));
  assert.equal(jalaliYearLength(1403), 366);
  assert.equal(jalaliMonthLength(1403, 12), 30);
  assert.equal(jalaliMonthLength(1404, 12), 29);
});

test('نمونه‌های مرجع', () => {
  assert.equal(jalaliToIso(1404, 5, 31), '2025-08-22');
  assert.equal(jalaliToIso(1403, 12, 30), '2025-03-20'); // آخرین روز سال کبیسه
  assert.equal(jalaliToIso(1405, 8, 29), '2026-11-20'); // امروز طبق این گفتگو
});

test('رفت‌وبرگشت برای همهٔ روزهای ۱۴۰۰ تا ۱۴۱۰', () => {
  let iso = '2021-03-21';
  for (let i = 0; i < 366 * 11; i++) {
    const j = isoToJalali(iso);
    assert.equal(jalaliToIso(j.jy, j.jm, j.jd), iso);
    iso = addDays(iso, 1);
  }
});

test('روز هفته', () => {
  assert.equal(weekdayJs('2021-03-21'), 0); // یکشنبه
  assert.equal(weekdayJs('2026-11-20'), 5); // جمعه
  assert.equal(formatJalali('2026-11-20', { withWeekday: true }), 'جمعه 1405/08/29');
});

test('تاریخ نامعتبر', () => {
  assert.equal(isValidJalali(1404, 12, 30), false);
  assert.equal(isValidJalali(1403, 12, 30), true);
  assert.equal(isValidJalali(1405, 7, 31), false);
  assert.equal(isValidJalali(1405, 13, 1), false);
  assert.throws(() => jalaliToIso(1404, 12, 30));
  assert.throws(() => isoToJalali('2025-02-30'));
  assert.throws(() => isoToJalali('hello'));
});

test('اعداد فارسی و عربی', () => {
  assert.equal(normalizeDigits('۱۴۰۶/۰۸/۱۰'), '1406/08/10');
  assert.equal(normalizeDigits('٨٠'), '80');
  assert.equal(normalizeDigits('۱٬۲۰۰'), '1,200');
});
