import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addJalaliMonths, recurringOccurrences, recurringForMonth,
} from '../../server/finance/lib/recurring.js';
import { jalaliToIso, isLeapJalali } from '../../server/finance/lib/jalali.js';

const M = 1_000_000;
const opts = (fromMonthKey, throughMonthKey) => ({ fromMonthKey, throughMonthKey });

test('کلید ماه: افزودن و کاستن ماه شمسی', () => {
  assert.equal(addJalaliMonths('1405-09', 12), '1406-09');
  assert.equal(addJalaliMonths('1405-12', 1), '1406-01');
  assert.equal(addJalaliMonths('1406-01', -1), '1405-12');
  assert.equal(addJalaliMonths('bad', 1), null);
});

test('نسخه‌بندی: آخرین نسخهٔ با from <= ماه اعمال می‌شود؛ قبل از اولین نسخه چیزی نیست', () => {
  const recurring = {
    rent: [
      { amount: 50 * M, day: 3, from: '1405-09' },
      { amount: 70 * M, day: 7, from: '1405-11' },
    ],
    salary: [{ amount: 30 * M, day: 1, from: '1405-10' }],
  };
  const out = recurringOccurrences(recurring, opts('1405-08', '1405-11'));
  assert.deepEqual(out.map((x) => [x.id, x.type, x.label, x.amount, x.due_date]), [
    ['rc:rent:1405-09', 'rent', 'اجاره', 50 * M, jalaliToIso(1405, 9, 3)],
    ['rc:salary:1405-10', 'salary', 'حقوق', 30 * M, jalaliToIso(1405, 10, 1)],
    ['rc:rent:1405-10', 'rent', 'اجاره', 50 * M, jalaliToIso(1405, 10, 3)],
    ['rc:salary:1405-11', 'salary', 'حقوق', 30 * M, jalaliToIso(1405, 11, 1)],
    ['rc:rent:1405-11', 'rent', 'اجاره', 70 * M, jalaliToIso(1405, 11, 7)],
  ]);
  // ترتیب خروجی بر اساس سررسید است
  assert.equal(out[1].due_date <= out[2].due_date, true);
  assert.deepEqual(recurringOccurrences(recurring, opts('1405-01', '1405-08')), []);
  assert.deepEqual(recurringOccurrences({ rent: [], salary: [] }, opts('1405-09', '1405-10')), []);
});

test('روز ۳۱ در ماه ۳۰روزه و روز ۳۰ در اسفند غیرکبیسه → اول ماه بعد', () => {
  const thirty = recurringOccurrences({ rent: [{ amount: 10 * M, day: 31, from: '1405-09' }] }, opts('1405-09', '1405-09'));
  assert.equal(thirty.length, 1);
  assert.equal(thirty[0].due_date, jalaliToIso(1405, 10, 1)); // ۱۴۰۵/۰۹/۳۱ → ۱۴۰۵/۱۰/۰۱

  assert.equal(isLeapJalali(1405), false);
  const esfand = recurringOccurrences({ salary: [{ amount: 10 * M, day: 30, from: '1405-12' }] }, opts('1405-12', '1405-12'));
  assert.equal(esfand[0].due_date, jalaliToIso(1406, 1, 1)); // ۱۴۰۵/۱۲/۳۰ → ۱۴۰۶/۰۱/۰۱

  // ماه ۳۱روزه: همان روز
  const day31 = recurringOccurrences({ rent: [{ amount: 10 * M, day: 31, from: '1405-01' }] }, opts('1405-01', '1405-01'));
  assert.equal(day31[0].due_date, jalaliToIso(1405, 1, 31));

  // اسفند کبیسه: روز ۳۰ معتبر است
  assert.equal(isLeapJalali(1403), true);
  const leap = recurringOccurrences({ salary: [{ amount: 10 * M, day: 30, from: '1403-12' }] }, opts('1403-12', '1403-12'));
  assert.equal(leap[0].due_date, jalaliToIso(1403, 12, 30));
});

test('recurringForMonth: فقط سررسیدهای همان ماه و با انتقال به ماه بعد', () => {
  const recurring = {
    salary: [{ amount: 40 * M, day: 31, from: '1405-09' }], // ۱۴۰۵/۰۹ ۳۰روزه → ۱۴۰۵/۱۰/۰۱
  };
  assert.deepEqual(recurringForMonth(recurring, 1405, 9), []);
  const oct = recurringForMonth(recurring, 1405, 10);
  assert.equal(oct.length, 1);
  assert.equal(oct[0].id, 'rc:salary:1405-09');
  assert.equal(oct[0].due_date, jalaliToIso(1405, 10, 1));
  assert.equal(oct[0].label, 'حقوق');
  // ماه نوامبر (۱۰) خودش هم یک رخداد جدید دارد
  assert.equal(recurringForMonth(recurring, 1405, 11).length, 1);
});
