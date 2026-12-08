// پیام‌های فارسی ساده برای کاربر
import { toPersianDigits, formatJalaliLong } from './jalali.js';

export function groupDigits(n) {
  const neg = n < 0 ? '-' : '';
  return neg + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function fmtToman(n) {
  const a = Math.abs(n);
  const sign = n < 0 ? 'منفی ' : '';
  if (a >= 1e6 && a % 1e6 === 0) return sign + toPersianDigits(groupDigits(a / 1e6)) + ' میلیون تومان';
  return sign + toPersianDigits(groupDigits(a)) + ' تومان';
}

export function fmtDate(iso) {
  return toPersianDigits(formatJalaliLong(iso));
}

export function evaluationMessage(r, check) {
  const amount = fmtToman(check.amount);
  const lines = [];
  if (r.ok === false) {
    const miss = [];
    if (r.missing?.includes('anchor')) miss.push('موجودی فعلی حساب ثبت نشده است');
    if (r.missing?.includes('depositPct')) miss.push('درصد واریزی فروش تنظیم نشده است');
    return `پیش‌بینی ممکن نیست: ${miss.join(' و ')}.`;
  }
  if (r.status === 'before_anchor') {
    lines.push(`تاریخ کسر این چک (${fmtDate(r.debit)}) قبل از تاریخ آخرین موجودی ثبت‌شده است؛ اثر آن در موجودی واقعی هست و پیش‌بینی قابل محاسبه نیست.`);
  } else {
    const due = fmtDate(r.debit);
    const before = fmtToman(r.balanceOnDebitBefore);
    const after = fmtToman(r.balanceOnDebitAfter);
    if (r.verdict === 'shortfall_on_due') {
      lines.push(`هشدار: با ثبت این چک به مبلغ ${amount}، موجودی حساب در تاریخ ${due} حدود ${fmtToman(-r.balanceOnDebitAfter)} کسری خواهد داشت.`);
    } else {
      lines.push(`با ثبت این چک به مبلغ ${amount} برای تاریخ ${due}، موجودی پیش‌بینی‌شدهٔ حساب در آن روز ${before} خواهد بود. پس از پرداخت چک، ${after} باقی می‌ماند.`);
      if (r.verdict === 'shortfall_later') lines.push(`هشدار: این چک باعث منفی‌شدن موجودی در تاریخ ${fmtDate(r.firstNewNegative)} می‌شود.`);
      else if (r.verdict === 'tight') lines.push('هشدار: موجودی پس از پرداخت از حاشیهٔ ایمنی کمتر است.');
    }
  }
  const l = r.limit;
  if (l.limit != null) {
    if (l.exceeded) lines.push(`هشدار: جمع چک‌های این ماه ${fmtToman(l.after)} می‌شود و از سقف ${fmtToman(l.limit)} به اندازهٔ ${fmtToman(l.over)} بیشتر است.`);
    else lines.push(`جمع چک‌های این ماه ${fmtToman(l.after)} از سقف ${fmtToman(l.limit)} است.`);
  } else {
    lines.push('برای این ماه سقف تعیین نشده است.');
  }
  if (r.isEstimate) lines.push('توجه: داده‌های فروش ناقص است و این پیش‌بینی تخمینی است، نه قطعی.');
  return lines.join('\n');
}
