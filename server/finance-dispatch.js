// لایهٔ بالای dispatch اصلی اپ مالی: همه‌چیز عیناً به کد اصلی می‌رسد، به‌جز
// فروش روزانه که تفکیک روش پرداخت (نقدی/کارت‌خوان/کارت‌به‌کارت/سایر) و فیلتر بازه‌ای/روش پیدا کرده است.
import { dispatch } from './finance/api.js';
import { ApiError, reqDate } from './finance/lib/validate.js';
import { addDays } from './finance/lib/jalali.js';
import { tehranNow } from './finance/lib/time.js';

export const METHODS = ['cash', 'card_reader', 'card_to_card', 'other'];
const COLS = 'date, actual_sales AS total, cash, card_reader, card_to_card, other, source';

export async function dispatchFinance(name, body, ctx) {
  if (name === 'sales.list') {              // همان خروجی قبلی + ستون‌های تفکیک (فرانت قدیمی همچنان کار می‌کند)
    const today = tehranNow(ctx.now()).date;
    const from = body.from ? reqDate(body.from) : addDays(today, -60);
    const to = body.to ? reqDate(body.to) : today;
    const { results } = await ctx.db.prepare(`SELECT ${COLS} FROM daily_sales WHERE date BETWEEN ? AND ? ORDER BY date DESC`).bind(from, to).all();
    return { sales: results.map((r) => ({ ...r, actual_sales: r.total })) };
  }
  if (name === 'sales.save') {              // ثبت دستی: رفتار قبلی؛ تفکیک قبلی همان روز پاک می‌شود تا ناسازگار نماند
    const out = await dispatch(name, body, ctx);
    await ctx.db.prepare("UPDATE daily_sales SET cash=NULL, card_reader=NULL, card_to_card=NULL, other=NULL, source='manual' WHERE date=?").bind(out.date).run();
    return out;
  }
  if (name === 'sales.range') {
    const today = tehranNow(ctx.now()).date;
    const from = body.from ? reqDate(body.from, 'از تاریخ') : today;
    const to = body.to ? reqDate(body.to, 'تا تاریخ') : from;
    if (from > to) throw new ApiError(400, 'تاریخ شروع بعد از تاریخ پایان است.', 'bad_range');
    const method = body.method == null || body.method === '' ? null : String(body.method);
    if (method && !METHODS.includes(method)) throw new ApiError(400, 'روش پرداخت نامعتبر است.', 'bad_method');
    const { results } = await ctx.db.prepare(`SELECT ${COLS} FROM daily_sales WHERE date BETWEEN ? AND ? ORDER BY date`).bind(from, to).all();
    const sums = { total: 0, cash: 0, card_reader: 0, card_to_card: 0, other: 0 };
    let unclassified = 0;
    const days = [];
    for (const r of results) {
      if (r.source === 'manual' || r.cash == null) unclassified++;
      if (method && !(r[method] > 0)) continue;
      days.push(r);
      sums.total += r.total;
      for (const m of METHODS) sums[m] += r[m] || 0;
    }
    return { from, to, method, days, sums, unclassified };
  }
  return dispatch(name, body, ctx);
}
