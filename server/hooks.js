// رویدادهای بعد از ذخیرهٔ اطلاعات «داروخانه من» که روی بخش مالی اثر دارند (بدون دست‌زدن به api.js اصلی).
import { MAX_AMOUNT } from './finance/lib/validate.js';
import { isValidIso } from './util.js';
import { tehranNow } from './finance/lib/time.js';

const enDigits = (s) => String(s == null ? '' : s).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
// همان num() فرانت: ارقام فارسی/عربی، حذف جداکننده‌ها
export const num = (v) => Math.max(0, Math.round(+enDigits(v).replace(/[,٬،\s]/g, '') || 0));

// گزارش شبانهٔ مسئول شیفت → فروش روزانهٔ مالی
//   پوز ۱ + پوز ۲ ← کارت‌خوان | نقدی ← نقدی | واریز به کارت ← کارت‌به‌کارت | سایر = ۰ | فروش روز = جمع صندوق
//   واحد گزارش (ریال یا تومان) از تنظیم سایت خوانده می‌شود؛ ریال ÷۱۰ = تومان.
export function salesFromCash(cash, unit) {
  const k = unit === 'تومان' ? 1 : 10;
  const t = (v) => Math.round(num(v) / k);
  const card_reader = t(cash.p1) + t(cash.p2), cash_ = t(cash.nq), card_to_card = t(cash.cd);
  return { cash: cash_, card_reader, card_to_card, other: 0, total: cash_ + card_reader + card_to_card };
}

export async function salesFromReports({ docs, okSet, me, pharmacyDb, financeDb, now = () => new Date() }) {
  const done = [];
  const cfg = async (id) => {
    const r = await pharmacyDb.prepare("SELECT d FROM docs WHERE c='cfg' AND id=?1 AND del=0").bind(id).first();
    try { return r ? JSON.parse(r.d) : {}; } catch { return {}; }
  };
  for (const x of docs) {
    if (!x || x.c !== 'rp' || x.del || !okSet.has(x.c + '|' + x.id)) continue;
    const d = x.d || {};
    if (!d.cash || typeof d.cash !== 'object' || !isValidIso(d.day)) continue;
    if (me.role !== 'admin' && !(await cfg(me.id)).hd) continue;          // فقط مسئول شیفت (یا مدیر) صندوق ثبت می‌کند
    const today = tehranNow(now()).date;
    if (d.day > today) continue;                                          // فروش روز آینده معنی ندارد
    const s = salesFromCash(d.cash, 'ریال');                              // واحد مبالغ همیشه ریال است
    if (s.total > MAX_AMOUNT) continue;
    const iso = tehranNow(now()).iso;
    await financeDb.prepare(
      `INSERT INTO daily_sales (date, actual_sales, created_at, updated_at, cash, card_reader, card_to_card, other, source)
       VALUES (?1,?2,?3,?3,?4,?5,?6,?7,'report')
       ON CONFLICT(date) DO UPDATE SET actual_sales=?2, updated_at=?3, cash=?4, card_reader=?5, card_to_card=?6, other=?7, source='report'`)
      .bind(d.day, s.total, iso, s.cash, s.card_reader, s.card_to_card, s.other).run();
    done.push({ date: d.day, ...s });
  }
  return done;
}

// بازسازی فروش از گزارش‌های قبلی: گزارش‌های واردشده از اپ قدیمی هرگز هوک بالا را اجرا نکرده بودند.
// فقط روزهایی را پر می‌کند که هیچ فروشی ندارند (فروش دستی یا قبلی را بازنویسی نمی‌کند) و بی‌خطر قابل تکرار است.
export async function backfillSalesFromReports({ pharmacyDb, financeDb, now = () => new Date() }) {
  const today = tehranNow(now()).date, iso = tehranNow(now()).iso;
  const { results } = await pharmacyDb.prepare("SELECT d, ts FROM docs WHERE c='rp' AND del=0 ORDER BY ts").all();
  const byDay = new Map();
  for (const r of results) {
    let d; try { d = JSON.parse(r.d); } catch { continue; }
    if (!d || !d.cash || typeof d.cash !== 'object' || !isValidIso(d.day) || d.day > today) continue;
    byDay.set(d.day, d);                                     // گزارش جدیدتر همان روز می‌ماند
  }
  let added = 0;
  for (const [day, d] of byDay) {
    const has = await financeDb.prepare('SELECT 1 AS x FROM daily_sales WHERE date=?1').bind(day).first();
    if (has) continue;
    const s = salesFromCash(d.cash, 'ریال');
    if (!s.total || s.total > MAX_AMOUNT) continue;
    await financeDb.prepare(`INSERT INTO daily_sales (date, actual_sales, created_at, updated_at, cash, card_reader, card_to_card, other, source) VALUES (?1,?2,?3,?3,?4,?5,?6,?7,'report')`)
      .bind(day, s.total, iso, s.cash, s.card_reader, s.card_to_card, s.other).run();
    added++;
  }
  return added;
}

// کارهای یک‌بارهٔ هنگام بالا آمدن سرور (همه بی‌خطر و تکرارپذیر)
export async function runStartup({ pharmacyDb, financeDb }) {
  await pharmacyDb.prepare("UPDATE users SET name='بهزاد' WHERE role='admin' AND name='دکتر صبری'").run();
  try { const n = await backfillSalesFromReports({ pharmacyDb, financeDb }); if (n) console.log(`بازسازی فروش از گزارش‌های قبلی: ${n} روز اضافه شد`); }
  catch (e) { console.error('backfill error', e && e.message); }
}
