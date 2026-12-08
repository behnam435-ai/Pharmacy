import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCheckText } from '../../server/finance/lib/parser.js';
import { jalaliToIso } from '../../server/finance/lib/jalali.js';

const M = 1_000_000;
const ok = (r) => assert.equal(r.status, 'complete', JSON.stringify(r.questions));

test('مثال‌های دستور کار', () => {
  let r = parseCheckText('بهستان ۸۰ میلیون ۲۲ مهر ۱۴۰۶');
  ok(r);
  assert.deepEqual(r.fields, { payee: 'بهستان', amount: 80 * M, due_date: jalaliToIso(1406, 7, 22), check_number: null });

  r = parseCheckText('شرکت پخش الف ۱۵۰ میلیون ۵ آبان ۱۴۰۶');
  ok(r);
  assert.equal(r.fields.payee, 'شرکت پخش الف');
  assert.equal(r.fields.amount, 150 * M);
  assert.equal(r.fields.due_date, jalaliToIso(1406, 8, 5));

  r = parseCheckText('داروگستر ۷۵ میلیون تومان ۱۴۰۶/۰۸/۱۰');
  ok(r);
  assert.equal(r.fields.payee, 'داروگستر');
  assert.equal(r.fields.amount, 75 * M);
  assert.equal(r.fields.due_date, jalaliToIso(1406, 8, 10));
});

test('اعداد حروفی', () => {
  const cases = [
    ['بهستان هشتاد میلیون ۲۲ مهر ۱۴۰۶', 80 * M],
    ['بهستان صد و پنجاه میلیون ۲۲ مهر ۱۴۰۶', 150 * M],
    ['بهستان دو میلیارد و پانصد میلیون ۲۲ مهر ۱۴۰۶', 2_500 * M],
    ['بهستان یک میلیون و دویست هزار ۲۲ مهر ۱۴۰۶', 1_200_000],
    ['بهستان نه‌صد هزار تومان ۲۲ مهر ۱۴۰۶', 900_000],
    ['بهستان ۲ میلیارد و ۵۰۰ میلیون ۲۲ مهر ۱۴۰۶', 2_500 * M],
  ];
  for (const [txt, amt] of cases) {
    const r = parseCheckText(txt);
    ok(r);
    assert.equal(r.fields.amount, amt, txt);
    assert.equal(r.fields.payee, 'بهستان', txt);
  }
});

test('ترتیب‌های مختلف اجزا', () => {
  for (const txt of [
    '۲۲ مهر ۱۴۰۶ بهستان ۸۰ میلیون',
    '۸۰ میلیون بهستان ۱۴۰۶/۰۷/۲۲',
    'چک بهستان به مبلغ ۸۰ میلیون تومان سررسید ۲۲ مهر ۱۴۰۶',
    'بهستان ۲۲ام مهر ۱۴۰۶ ۸۰ میلیون',
    'بهستان ۸۰میلیون ۲۲/۰۷/۱۴۰۶',
  ]) {
    const r = parseCheckText(txt);
    ok(r);
    assert.deepEqual([r.fields.payee, r.fields.amount, r.fields.due_date], ['بهستان', 80 * M, jalaliToIso(1406, 7, 22)], txt);
  }
});

test('ارقام و حروف عربی و انگلیسی', () => {
  let r = parseCheckText('بهستان ٨٠ ميليون ٢٢ مهر ١٤٠٦');
  ok(r);
  assert.equal(r.fields.amount, 80 * M);
  r = parseCheckText('بهستان 80 میلیون 1406/7/22');
  ok(r);
  assert.equal(r.fields.due_date, jalaliToIso(1406, 7, 22));
  r = parseCheckText('بهستان 80,000,000 1406-07-22');
  ok(r);
  assert.equal(r.fields.amount, 80 * M);
});

test('اعشار و ریال', () => {
  let r = parseCheckText('شرکت ۱٫۵ میلیارد ۱۴۰۶/۰۸/۱۰');
  ok(r);
  assert.equal(r.fields.amount, 1_500 * M);
  r = parseCheckText('بهستان ۸۰۰٬۰۰۰٬۰۰۰ ریال ۲۲ مهر ۱۴۰۶');
  ok(r);
  assert.equal(r.fields.amount, 80 * M);
  assert.equal(r.notes[0].code, 'rial_converted');
  r = parseCheckText('بهستان ۸۰۰۰۰۰۰۰۵ ریال ۲۲ مهر ۱۴۰۶');
  assert.equal(r.status, 'needs_input');
  assert.equal(r.fields.amount, null);
});

test('شماره چک', () => {
  const r = parseCheckText('بهستان ۸۰ میلیون ۲۲ مهر ۱۴۰۶ شماره ۴۵۶۷۸۹');
  ok(r);
  assert.equal(r.fields.check_number, '456789');
  assert.equal(r.fields.payee, 'بهستان');
});

// ---- خطاها: نباید حدس بزند ----
test('سال مشخص نیست -> سؤال، بدون حدس', () => {
  for (const txt of ['بهستان ۸۰ میلیون ۲۲ مهر', 'بهستان ۸۰ میلیون ۲۲/۰۷', 'بهستان ۸۰ میلیون ۰۶/۰۷/۲۲']) {
    const r = parseCheckText(txt);
    assert.equal(r.status, 'needs_input', txt);
    assert.equal(r.fields.due_date, null, txt);
    assert.equal(r.fields.amount, 80 * M, txt);
    assert.ok(r.questions.some((q) => q.field === 'due_date'), txt);
  }
});

test('تاریخ نامعتبر', () => {
  let r = parseCheckText('بهستان ۸۰ میلیون ۳۱ مهر ۱۴۰۶');
  assert.equal(r.status, 'invalid');
  assert.equal(r.questions[0].code, 'invalid_date');
  r = parseCheckText('بهستان ۸۰ میلیون ۳۰ اسفند ۱۴۰۴'); // کبیسه نیست
  assert.equal(r.status, 'invalid');
  r = parseCheckText('بهستان ۸۰ میلیون ۳۰ اسفند ۱۴۰۳'); // کبیسه است
  ok(r);
  r = parseCheckText('بهستان ۸۰ میلیون ۱۴۰۶/۱۳/۰۱');
  assert.equal(r.status, 'invalid');
  r = parseCheckText('بهستان ۸۰ میلیون ۱۴۰۶/۰۷/۰۰');
  assert.equal(r.status, 'invalid');
});

test('سال میلادی رد می‌شود', () => {
  const r = parseCheckText('بهستان ۸۰ میلیون ۲۰۲۶/۱۱/۲۲');
  assert.equal(r.status, 'invalid');
  assert.equal(r.questions[0].code, 'gregorian_year');
});

test('مبلغ بدون واحد یا مبهم', () => {
  let r = parseCheckText('بهستان ۸۰ ۲۲ مهر ۱۴۰۶');
  assert.equal(r.status, 'needs_input');
  assert.equal(r.fields.amount, null);
  assert.equal(r.questions[0].code, 'unit_missing');

  r = parseCheckText('بهستان ۸۰ میلیون ۱۵۰ میلیون ۲۲ مهر ۱۴۰۶');
  assert.equal(r.status, 'needs_input');
  assert.equal(r.questions[0].code, 'multiple_amounts');

  r = parseCheckText('بهستان ۲۲ مهر ۱۴۰۶');
  assert.equal(r.questions[0].code, 'missing_amount');
});

test('گیرنده یا کل پیام خالی', () => {
  let r = parseCheckText('۸۰ میلیون ۲۲ مهر ۱۴۰۶');
  assert.equal(r.status, 'needs_input');
  assert.equal(r.questions[0].field, 'payee');
  r = parseCheckText('');
  assert.equal(r.questions.length, 3);
  r = parseCheckText('   ');
  assert.equal(r.status, 'needs_input');
});

test('عدد حروفی داخل نام گیرنده، وقتی مبلغ مشخص است', () => {
  const r = parseCheckText('داروپخش دو ۸۰ میلیون ۲۲ مهر ۱۴۰۶');
  ok(r);
  assert.equal(r.fields.amount, 80 * M);
  assert.equal(r.fields.payee, 'داروپخش دو');
});

test('تاریخ گذشته هشدار می‌دهد ولی پذیرفته می‌شود', () => {
  const r = parseCheckText('بهستان ۸۰ میلیون ۲۲ مهر ۱۴۰۶', { today: '2030-01-01' });
  ok(r);
  assert.equal(r.notes[0].code, 'past_date');
});
