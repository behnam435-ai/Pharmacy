// API بخش مالی زیر /api/fin/<name>. منطق (dispatch) همان اپ مالی قدیمی است؛
// فقط ورود با رمز تکی حذف شده و به‌جایش نشست کاربران «داروخانه من» با نقش مدیر لازم است.
import { dispatchFinance } from './finance-dispatch.js';
import { ApiError } from './finance/lib/validate.js';
import { auth } from './pharmacy/api.js';

const H = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const respond = (status, payload) => new Response(JSON.stringify(payload), { status, headers: H });
const fail = (status, code, message) => respond(status, { ok: false, error: { code, message } });

export async function handleFinance(request, { pharmacyDb, financeDb }) {
  const url = new URL(request.url);
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', 'روش درخواست مجاز نیست.');
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== url.host) return fail(403, 'bad_origin', 'درخواست نامعتبر.');
  if (!(request.headers.get('content-type') || '').includes('application/json')) return fail(415, 'bad_content_type', 'درخواست نامعتبر.');

  const me = await auth(request, pharmacyDb);
  if (!me) return fail(401, 'unauthenticated', 'برای ادامه وارد شوید.');
  if (me.role !== 'admin') return fail(403, 'forbidden', 'بخش مالی فقط برای مدیر در دسترس است.');

  let body = {};
  try {
    const text = await request.text();
    if (text.length > 5_000_000) return fail(413, 'too_large', 'حجم درخواست زیاد است.');
    body = text ? JSON.parse(text) : {};
    if (body === null || typeof body !== 'object') body = {};
  } catch {
    return fail(400, 'bad_json', 'درخواست نامعتبر است.');
  }

  const name = url.pathname.replace(/^\/api\/fin\//, '');
  if (name === 'session') return respond(200, { ok: true, data: { authenticated: true } });
  if (name === 'login' || name === 'logout') return fail(404, 'unknown_endpoint', 'درخواست نامعتبر.'); // ورود فقط از سیستم کاربران یکپارچه
  try {
    return respond(200, { ok: true, data: await dispatchFinance(name, body, { db: financeDb, now: () => new Date() }) });
  } catch (e) {
    if (e instanceof ApiError) return fail(e.status, e.code, e.message);
    console.error('finance internal error', name, e && e.message);
    return fail(500, 'internal', 'خطای داخلی سرور.');
  }
}

// موجودی/فروش ژنریک‌ها (فقط‌خواندنی) برای مسئول شیفت: کارت کسری او موجودی، فروش ۳ ماهه و کمبود را نشان می‌دهد. بقیه‌ی بخش مالی فقط مدیر است.
export async function handleInvInfo(request, { pharmacyDb, financeDb }) {
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', 'روش درخواست مجاز نیست.');
  if (request.headers.get('x-req') !== '1') return fail(400, 'bad_request', 'درخواست نامعتبر.');
  const me = await auth(request, pharmacyDb);
  if (!me) return fail(401, 'unauthenticated', 'برای ادامه وارد شوید.');
  if (me.role !== 'admin') {
    const row = await pharmacyDb.prepare("SELECT d FROM docs WHERE c = 'cfg' AND id = ? AND del = 0").bind(me.id).first();
    let hd = 0; try { hd = row ? JSON.parse(row.d).hd : 0; } catch { hd = 0; }
    if (!hd) return fail(403, 'forbidden', 'فقط مسئول شیفت.');
  }
  let body = {}; try { body = await request.json(); } catch { body = {}; }
  const want = new Set((Array.isArray(body.keys) ? body.keys : []).slice(0, 300).map((k) => String(k).toUpperCase()));
  try {
    const d = await dispatchFinance('inventory.data', {}, { db: financeDb, now: () => new Date() });
    const q = typeof body.q === 'string' ? body.q.trim().toUpperCase() : '', hits = [];
    const items = {};                                           // فقط قلم‌های خواسته‌شده برمی‌گردند (به‌جای ~۲۵۰ کیلوبایت کل فایل)
    if (d && d.meta) for (const t of d.chunks) for (const c of JSON.parse(t)) {
      const k = String(c[0]).toUpperCase();
      if (want.has(k)) items[k] = [c[1], c[2]];
      if (q.length >= 2 && hits.length < 25 && k.includes(q)) hits.push([c[0], c[1], c[2]]);        // جست‌وجو در فهرست موجودی و مصرف (سایر سفارشات)
    }
    return respond(200, { ok: true, data: { meta: d ? d.meta : null, items, hits } });
  }
  catch (e) { console.error('invinfo error', e && e.message); return fail(500, 'internal', 'خطای داخلی سرور.'); }
}
