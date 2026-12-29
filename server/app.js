// ساخت سرور: مسیریابی /api/fin/* (مالی، فقط مدیر) و /api/* (داروخانه من) و فایل‌های ایستا.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openAll } from './db.js';
import { handle as pharmacyApi, auth } from './pharmacy/api.js';
import { salesFromReports } from './hooks.js';
import { touch, onlineIds } from './presence.js';
import { materializeWeekly } from './tasks.js';
import { loadVapid, sendToUser, subscribe, unsubscribe } from './webpush.js';
import { handleFinance, handleInvInfo } from './finance-http.js';
import { makeStatic } from './static.js';
import { toRequest, sendResponse } from './http.js';

// «داروخانه من» همان کد اصلی است؛ رویدادهای جدید (فروش مالی از گزارش شبانه، وضعیت آنلاین) بعد از آن اجرا می‌شوند.
// خطای این رویدادها هرگز نباید ذخیرهٔ اطلاعات کاربر را خراب کند.
async function pharmacyWithHooks(request, pathname, dbs, ctx) {
  const isPush = pathname === '/api/push' && request.method === 'POST';
  const isSync = pathname === '/api/sync' && request.method === 'GET';
  const sent = isPush ? await request.clone().json().catch(() => null) : null;
  const resp = await pharmacyApi({ request, env: { DB: dbs.pharmacy } });
  if (resp.status !== 200 || !(isPush || isSync)) return resp;
  try {
    const me = await auth(request, dbs.pharmacy);
    if (!me) return resp;
    if (isPush && sent && Array.isArray(sent.docs)) {
      const body = await resp.clone().json();
      const okSet = new Set((body.ok || []).map((x) => x.c + '|' + x.id));
      await salesFromReports({ docs: sent.docs, okSet, me, pharmacyDb: dbs.pharmacy, financeDb: dbs.finance });
      if (me.role === 'admin' && sent.docs.some((x) => x && x.c === 'tt')) await materializeWeekly(dbs.pharmacy);
      // اعلان‌های جدید (همان رویدادهای فعلی که ردیف nt می‌سازند) علاوه بر درون‌برنامه، پوش هم می‌شوند؛ هر اعلان فقط یک بار
      for (const x of sent.docs) {
        if (!x || x.c !== 'nt' || x.del || !x.d || !x.d.to || x.d.r || !okSet.has('nt|' + x.id)) continue;
        const ins = await dbs.pharmacy.prepare('INSERT OR IGNORE INTO push_sent(id,ts) VALUES(?1,?2)').bind(x.id, Date.now()).run();
        if (ins.meta.changes) sendToUser(dbs.pharmacy, ctx.vapid, String(x.d.to), { body: x.d.t }, { subject: ctx.subject, fetchImpl: ctx.fetchImpl }).catch((e) => console.error('push error', e && e.message));
      }
    }
    if (isSync) {
      await touch(dbs.pharmacy, me.id);
      if (me.role === 'admin') {
        const body = await resp.clone().json();
        body.online = await onlineIds(dbs.pharmacy);
        const h = new Headers(resp.headers); h.delete('content-length');
        return new Response(JSON.stringify(body), { status: 200, headers: h });
      }
    }
  } catch (e) { console.error('hook error', e); }
  return resp;
}

const jres = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
// نسخهٔ در حال اجرا: version از package.json و commit از RELEASE.json (نوشته‌شده هنگام استقرار) یا متغیر محیطی APP_COMMIT.
function readReleaseInfo() {
  const info = { version: null, commit: null };
  try { info.version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || null; } catch {}
  try {
    const r = JSON.parse(readFileSync(new URL('../RELEASE.json', import.meta.url), 'utf8'));
    if (r.version) info.version = r.version;
    if (r.commit) info.commit = r.commit;
  } catch {}
  if (process.env.APP_COMMIT) info.commit = process.env.APP_COMMIT;
  return info;
}
// /api/wp/key (کلید عمومی)، /api/wp/sub (ثبت اشتراک این دستگاه)، /api/wp/unsub (خروج دستگاه)
async function webPushApi(request, pathname, dbs, ctx) {
  const me = await auth(request, dbs.pharmacy);
  if (!me) return jres(401, { err: 'auth' });
  if (request.headers.get('x-req') !== '1') return jres(400, { err: 'bad-request' });
  const name = pathname.slice('/api/wp/'.length);
  if (name === 'key' && request.method === 'GET') return jres(200, { key: ctx.vapid.publicKey });
  if (request.method !== 'POST') return jres(405, { err: 'method' });
  const b = await request.json().catch(() => null);
  if (name === 'sub') return (await subscribe(dbs.pharmacy, me.id, b, { allowHttp: ctx.allowHttp })) ? jres(200, { ok: 1 }) : jres(400, { err: 'bad-subscription' });
  if (name === 'unsub') { await unsubscribe(dbs.pharmacy, me.id, b && b.endpoint); return jres(200, { ok: 1 }); }
  return jres(404, { err: 'not-found' });
}

export function createApp({ dataDir, publicDir = fileURLToPath(new URL('../public', import.meta.url)), trustProxy = false, pushAllowHttp = false, pushFetch = fetch, vapidSubject = process.env.VAPID_SUBJECT || 'mailto:admin@localhost' } = {}) {
  const dbs = openAll(resolve(dataDir));
  const ctx = { vapid: loadVapid(resolve(dataDir)), allowHttp: pushAllowHttp, fetchImpl: pushFetch, subject: vapidSubject };
  const serve = makeStatic(resolve(publicDir));
  const release = readReleaseInfo();

  const server = http.createServer(async (req, res) => {
    const head = req.method === 'HEAD';
    try {
      const { pathname } = new URL(req.url, 'http://x');
      if (pathname === '/healthz') {
        await dbs.pharmacy.prepare('SELECT 1').first();
        return sendResponse(res, new Response('ok'), { head });
      }
      if (pathname === '/version') return sendResponse(res, jres(200, release), { head });
      if (pathname.startsWith('/api/')) {
        const request = await toRequest(req, { trustProxy });
        if (pathname.startsWith('/api/fin/')) {
          return sendResponse(res, await handleFinance(request, { pharmacyDb: dbs.pharmacy, financeDb: dbs.finance }), { head });
        }
        if (pathname === '/api/fininfo') return sendResponse(res, await handleInvInfo(request, { pharmacyDb: dbs.pharmacy, financeDb: dbs.finance }), { head });
        if (pathname.startsWith('/api/wp/')) return sendResponse(res, await webPushApi(request, pathname, dbs, ctx), { head });
        return sendResponse(res, await pharmacyWithHooks(request, pathname, dbs, ctx), { head });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendResponse(res, new Response('Method not allowed', { status: 405 }), { head });
      return sendResponse(res, serve(pathname, req.headers['if-none-match']), { head });
    } catch (e) {
      const status = e && e.status === 413 ? 413 : 500;
      if (status === 500) console.error('server error', e);
      if (!res.headersSent) return sendResponse(res, new Response(JSON.stringify({ err: status === 413 ? 'too-large' : 'server' }), { status, headers: { 'content-type': 'application/json' } }));
      res.end();
    }
  });
  // وظایف هفتگی: هنگام شروع و هر ۱۰ دقیقه (و بلافاصله بعد از ذخیرهٔ الگوی جدید توسط مدیر)
  const tick = () => materializeWeekly(dbs.pharmacy).catch((e) => console.error('weekly tasks error', e));
  const startScheduler = () => { tick(); const t = setInterval(tick, 10 * 60 * 1000); t.unref(); return t; };
  return { server, dbs, startScheduler };
}
