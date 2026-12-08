// تحلیل پیام فارسی برای ثبت چک: «بهستان ۸۰ میلیون ۲۲ مهر ۱۴۰۶»
// اصل: هرگز حدس نمی‌زند. اگر مبلغ، تاریخ یا گیرنده مبهم/ناقص بود، سؤال برمی‌گرداند.
// خروجی: { status: 'complete'|'needs_input'|'invalid', fields, questions, notes }

import { normalizeDigits, isValidJalali, jalaliToIso, jalaliMonthLength, JALALI_MONTHS } from './jalali.js';

const MONTH_ALIASES = {
  'فروردین': 1, 'اردیبهشت': 2, 'خرداد': 3, 'تیر': 4, 'مرداد': 5, 'شهریور': 6,
  'مهر': 7, 'آبان': 8, 'ابان': 8, 'آذر': 9, 'اذر': 9, 'دی': 10, 'بهمن': 11, 'اسفند': 12,
};
const MONTH_RE = Object.keys(MONTH_ALIASES).join('|');
const NB = '[\\u0600-\\u06FF\\u200c]'; // حروف فارسی؛ برای مرز کلمه

const ONES = {
  'صفر': 0, 'یک': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'پنج': 5, 'شش': 6, 'شیش': 6, 'هفت': 7, 'هشت': 8, 'نه': 9,
  'ده': 10, 'یازده': 11, 'دوازده': 12, 'سیزده': 13, 'چهارده': 14, 'پانزده': 15, 'شانزده': 16,
  'هفده': 17, 'هجده': 18, 'نوزده': 19,
};
const TENS = { 'بیست': 20, 'سی': 30, 'چهل': 40, 'پنجاه': 50, 'شصت': 60, 'هفتاد': 70, 'هشتاد': 80, 'نود': 90 };
const HUNDREDS = {
  'صد': 100, 'یکصد': 100, 'دویست': 200, 'سیصد': 300, 'چهارصد': 400, 'پانصد': 500, 'پانسد': 500,
  'ششصد': 600, 'شیشصد': 600, 'هفتصد': 700, 'هشتصد': 800, 'نهصد': 900,
};
const MULT = { 'هزار': 1e3, 'میلیون': 1e6, 'میلیارد': 1e9 };
const UNITS = { 'تومان': 'toman', 'تومن': 'toman', 'تومانی': 'toman', 'ریال': 'rial' };
const FILLER = new Set(['چک', 'به', 'مبلغ', 'سررسید', 'تاریخ', 'برای', 'در', 'روز', 'تومان', 'تومن', 'ریال', 'و', 'از', 'بابت']);

export function normalizeText(text) {
  return normalizeDigits(String(text ?? ''))
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/ى/g, 'ی')
    .replace(/ـ/g, '')
    .replace(/[\u064B-\u0652]/g, '') // اعراب
    .replace(/\s+/g, ' ')
    .trim();
}

function stripZw(t) { return t.replace(/\u200c/g, ''); }

// ---------- تاریخ ----------
function extractDate(s, questions, notes) {
  let date = null;
  let rest = s;
  const dateErr = (text, code) => questions.push({ field: 'due_date', code, text });

  const finish = (jy, jm, jd, match) => {
    rest = rest.replace(match, ' ');
    if (jy < 1300 || jy > 1500) {
      if (jy >= 1900 && jy <= 2200) dateErr(`سال ${jy} میلادی به نظر می‌رسد؛ تاریخ را شمسی وارد کنید (مثل ۱۴۰۶).`, 'gregorian_year');
      else dateErr(`سال ${jy} نامعتبر است.`, 'bad_year');
      return;
    }
    if (jm < 1 || jm > 12) { dateErr(`ماه ${jm} نامعتبر است.`, 'bad_month'); return; }
    if (!isValidJalali(jy, jm, jd)) {
      const len = jalaliMonthLength(jy, jm);
      dateErr(`تاریخ ${jd} ${JALALI_MONTHS[jm - 1]} ${jy} وجود ندارد (این ماه ${len} روز دارد).`, 'invalid_date');
      return;
    }
    date = jalaliToIso(jy, jm, jd);
  };

  // ۱) سال‌اول: 1406/07/22
  let m = /(?<!\d)(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?!\d)/.exec(rest);
  if (m) { finish(+m[1], +m[2], +m[3], m[0]); return { date, rest }; }

  // ۲) روز اول با سال: 22/07/1406
  m = /(?<!\d)(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?!\d)/.exec(rest);
  if (m) { finish(+m[3], +m[2], +m[1], m[0]); return { date, rest }; }

  // ۳) روز + نام ماه + سال اختیاری: «۲۲ مهر ۱۴۰۶»، «۲۲ام مهر»
  const re3 = new RegExp(`(?<!\\d)(\\d{1,2})\\s*(?:ام|م)?\\s*(${MONTH_RE})(?!${NB})(?:\\s*ماه)?(?:\\s+(\\d{4})(?!\\d))?`);
  m = re3.exec(rest);
  if (m) {
    const jd = +m[1];
    const jm = MONTH_ALIASES[m[2]];
    if (m[3] == null) {
      rest = rest.replace(m[0], ' ');
      dateErr(`سال تاریخ «${jd} ${JALALI_MONTHS[jm - 1]}» مشخص نیست. کدام سال؟`, 'missing_year');
      return { date: null, rest };
    }
    finish(+m[3], jm, jd, m[0]);
    return { date, rest };
  }

  // ۴) نام ماه + روز + سال: «مهر ۲۲ ۱۴۰۶» (فقط اگر روز با مبلغ اشتباه نشود)
  const re4 = new RegExp(`(?<!${NB})(${MONTH_RE})(?!${NB})\\s+(\\d{1,2})(?!\\d)(?!\\s*(?:میلیون|میلیارد|هزار|تومان|تومن|ریال))(?:\\s+(\\d{4})(?!\\d))?`);
  m = re4.exec(rest);
  if (m) {
    const jm = MONTH_ALIASES[m[1]];
    const jd = +m[2];
    if (m[3] == null) {
      rest = rest.replace(m[0], ' ');
      dateErr(`سال تاریخ «${jd} ${JALALI_MONTHS[jm - 1]}» مشخص نیست. کدام سال؟`, 'missing_year');
      return { date: null, rest };
    }
    finish(+m[3], jm, jd, m[0]);
    return { date, rest };
  }

  // ۵) ماه/روز بدون سال یا سال دو رقمی: 07/22، 06/07/22
  m = /(?<![\d\/.])(\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})(?![\d\/])/.exec(rest);
  if (m) {
    rest = rest.replace(m[0], ' ');
    dateErr(`سال در «${m[0]}» دو رقمی است. سال را کامل بنویسید (مثل ۱۴۰۶).`, 'short_year');
    return { date: null, rest };
  }
  m = /(?<![\d\/.])(\d{1,2})[\/\-](\d{1,2})(?![\d\/.])/.exec(rest);
  if (m) {
    rest = rest.replace(m[0], ' ');
    dateErr(`سال تاریخ «${m[0]}» مشخص نیست. کدام سال؟`, 'missing_year');
    return { date: null, rest };
  }

  dateErr('تاریخ سررسید پیدا نشد.', 'missing_date');
  return { date: null, rest };
}

// ---------- مبلغ ----------
function tokenType(raw) {
  const t = stripZw(raw);
  if (/^\d+(\.\d+)?$/.test(t.replace(/,/g, ''))) return 'digits';
  if (t in ONES || t in TENS || t in HUNDREDS) return 'word';
  if (t in MULT) return 'mult';
  if (t === 'و') return 'and';
  if (t in UNITS) return 'unit';
  return 'other';
}

function parseRun(tokens) {
  let total = 0;
  let current = 0;
  let hasScale = false;
  let lastMult = Infinity;
  for (const raw of tokens) {
    const t = stripZw(raw);
    const type = tokenType(raw);
    if (type === 'and') continue;
    if (type === 'digits') { current += Number(t.replace(/,/g, '')); continue; }
    if (type === 'word') { current += ONES[t] ?? TENS[t] ?? HUNDREDS[t]; continue; }
    if (type === 'mult') {
      const m = MULT[t];
      if (m >= lastMult) return { error: 'ترتیب نامعتبر اعداد' };
      lastMult = m;
      hasScale = true;
      total += Math.round((current === 0 ? 1 : current) * m);
      current = 0;
    }
  }
  return { value: total + Math.round(current), hasScale };
}

function extractAmount(s, questions, notes) {
  // جداکردن چسبیده‌ها: «۸۰میلیون» -> «۸۰ میلیون»
  const spaced = s.replace(/(\d)([^\d\s.,\/-])/g, '$1 $2').replace(/([^\d\s.,\/-])(\d)/g, '$1 $2');
  const tokens = spaced.split(' ').filter(Boolean);
  const types = tokens.map(tokenType);
  const isNum = (i) => i >= 0 && i < tokens.length && ['digits', 'word', 'mult'].includes(types[i]);

  const runs = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!isNum(i)) continue;
    let j = i;
    while (j + 1 < tokens.length) {
      if (isNum(j + 1)) {
        // «دو ۸۰ میلیون»: کلمه/رقم کوچک پشت‌سرهم بدون «و» یا مقیاس، یک عدد نیستند
        const a = types[j], b = types[j + 1];
        if ((a === 'digits' && (b === 'digits' || b === 'word')) || (a === 'word' && b === 'digits')) break;
        j++; continue;
      }
      if (types[j + 1] === 'and' && isNum(j + 2)) { j += 2; continue; }
      break;
    }
    let unit = null;
    let end = j;
    if (j + 1 < tokens.length && types[j + 1] === 'unit') { unit = UNITS[stripZw(tokens[j + 1])]; end = j + 1; }
    const parsed = parseRun(tokens.slice(i, j + 1));
    runs.push({ start: i, end, unit, ...parsed });
    i = end;
  }

  const valid = runs.filter((r) => !r.error);
  const strong = valid.filter((r) => r.value > 0 && (r.hasScale || r.unit || r.value >= 1e6));
  const weak = valid.filter((r) => !strong.includes(r) && r.value > 0);

  let chosen = null;
  const amountQ = (text, code) => questions.push({ field: 'amount', code, text });

  if (runs.some((r) => r.error)) {
    amountQ('مبلغ مبهم است (چند عدد پشت‌سرهم). مبلغ چک را یک‌بار و با واحد بنویسید.', 'multiple_amounts');
  } else if (strong.length === 1) chosen = strong[0];
  else if (strong.length > 1) {
    amountQ('چند مبلغ در پیام پیدا شد. مبلغ چک کدام است؟', 'multiple_amounts');
  } else if (weak.length === 1) {
    amountQ(`واحد مبلغ «${weak[0].value}» مشخص نیست (میلیون؟ هزار؟ تومان؟). مبلغ را با واحد بنویسید.`, 'unit_missing');
  } else if (weak.length > 1) {
    amountQ('چند عدد بدون واحد پیدا شد. مبلغ چک را با واحد (مثل «۸۰ میلیون») بنویسید.', 'multiple_amounts');
  } else {
    amountQ('مبلغ پیدا نشد.', 'missing_amount');
  }

  let amount = null;
  const used = new Set();
  if (chosen) {
    let v = chosen.value;
    if (chosen.unit === 'rial') {
      if (v % 10 !== 0) {
        amountQ(`مبلغ ${v} ریال به تومان صحیح تبدیل نمی‌شود.`, 'rial_not_divisible');
        v = null;
      } else {
        v = v / 10;
        notes.push({ code: 'rial_converted', text: 'مبلغ به ریال بود و به تومان تبدیل شد؛ لطفاً دقت کنید.' });
      }
    }
    if (v != null) {
      if (v >= 1e11) notes.push({ code: 'large_amount', text: 'مبلغ بسیار بزرگ است؛ لطفاً با دقت بررسی کنید.' });
      amount = v;
    }
    for (let k = chosen.start; k <= chosen.end; k++) used.add(k);
  }
  const restTokens = tokens.filter((_, k) => !used.has(k));
  return { amount, restTokens };
}

// ---------- شماره چک ----------
function extractCheckNumber(s) {
  const m = /(?:شماره(?:\s*چک)?|ش)\s*[:：]?\s*(\d{3,})(?!\d)/.exec(s);
  if (!m) return { checkNumber: null, rest: s };
  return { checkNumber: m[1], rest: s.replace(m[0], ' ') };
}

// ---------- ورودی اصلی ----------
export function parseCheckText(text, { today = null } = {}) {
  const questions = [];
  const notes = [];
  const s0 = normalizeText(text);
  const fields = { payee: null, amount: null, due_date: null, check_number: null };

  if (!s0) {
    return {
      status: 'needs_input', fields,
      questions: [
        { field: 'payee', code: 'missing_payee', text: 'نام گیرنده چک را بنویسید.' },
        { field: 'amount', code: 'missing_amount', text: 'مبلغ پیدا نشد.' },
        { field: 'due_date', code: 'missing_date', text: 'تاریخ سررسید پیدا نشد.' },
      ],
      notes,
    };
  }

  const cn = extractCheckNumber(s0);
  fields.check_number = cn.checkNumber;

  const d = extractDate(cn.rest, questions, notes);
  fields.due_date = d.date;

  const a = extractAmount(d.rest.replace(/\s+/g, ' ').trim(), questions, notes);
  fields.amount = a.amount;

  // گیرنده: باقی‌ماندهٔ متن
  const payeeTokens = a.restTokens.filter((t) => !FILLER.has(stripZw(t)));
  let payee = payeeTokens.join(' ').replace(/^[\s،,:؛\-–]+|[\s،,:؛\-–]+$/g, '').trim();
  if (!payee) questions.push({ field: 'payee', code: 'missing_payee', text: 'نام گیرنده چک را بنویسید.' });
  else fields.payee = payee;

  if (today && fields.due_date && fields.due_date < today) {
    notes.push({ code: 'past_date', text: 'تاریخ سررسید گذشته است.' });
  }

  const hasInvalid = questions.some((q) => ['invalid_date', 'bad_year', 'bad_month', 'gregorian_year'].includes(q.code));
  const status = questions.length === 0 ? 'complete' : hasInvalid ? 'invalid' : 'needs_input';
  return { status, fields, questions, notes };
}
