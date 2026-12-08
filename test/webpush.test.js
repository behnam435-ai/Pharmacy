import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { encryptPayload, vapidAuth, loadVapid, b64u, unb64u } from '../server/webpush.js';
import { pbk, rnd } from '../server/pw.js';

// مرورگر (گیرنده): کلید و auth می‌سازد و پیام را طبق RFC 8291 رمزگشایی می‌کند
function makeUA() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const sub = { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) };
  const decrypt = (body) => {
    const salt = body.subarray(0, 16), rs = body.readUInt32BE(16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
    assert.equal(rs, 4096); assert.equal(idlen, 65);
    const ua = ecdh.getPublicKey(), secret = ecdh.computeSecret(asPub);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(ct.subarray(ct.length - 16));
    const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
    assert.equal(pt[pt.length - 1], 2);                                    // جداکنندهٔ پایان رکورد
    return pt.subarray(0, pt.length - 1).toString('utf8');
  };
  return { sub, decrypt };
}

test('رمزنگاری پیام: گیرنده دقیقاً متن فارسی را رمزگشایی می‌کند و هر بار نمک/کلید تازه است', () => {
  const ua = makeUA();
  const msg = JSON.stringify({ title: 'داروخانه من', body: 'وظیفه جدید برای شما: نظافت انبار' });
  const a = encryptPayload(ua.sub, msg), b = encryptPayload(ua.sub, msg);
  assert.equal(ua.decrypt(a), msg);
  assert.equal(ua.decrypt(b), msg);
  assert.notDeepEqual(a.subarray(0, 16), b.subarray(0, 16));
  assert.throws(() => encryptPayload({ p256dh: 'AAAA', auth: ua.sub.auth }, 'x'));
});

test('هدر VAPID: امضای ES256 با کلید عمومی سرور تأیید می‌شود و audience همان سرویس پوش است', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-'));
  const v = loadVapid(dir), v2 = loadVapid(dir);
  assert.equal(v.publicKey, v2.publicKey);                               // کلید پایدار است
  const h = vapidAuth('https://fcm.googleapis.com/fcm/send/abc', v, 'mailto:a@b.ir', 1_700_000_000_000);
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  assert.equal(k, v.publicKey);
  const [head, body, sig] = t.split('.');
  const pub = unb64u(v.publicKey);
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' }, unb64u(sig)));
  const p = JSON.parse(unb64u(body));
  assert.deepEqual([p.aud, p.sub, p.exp], ['https://fcm.googleapis.com', 'mailto:a@b.ir', 1_700_000_000 + 43200]);
});

async function boot(fetchImpl) {
  const { server, dbs } = createApp({ dataDir: mkdtempSync(join(tmpdir(), 'wp-')), pushAllowHttp: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const id of ['admin', 'navid', 'sama']) {
    const salt = rnd(16);
    dbs.pharmacy._raw.prepare('INSERT INTO users(id,name,role,salt,hash,active) VALUES(?,?,?,?,?,1)').run(id, id, id === 'admin' ? 'admin' : 'staff', salt, await pbk('pass-12345', salt));
    dbs.pharmacy._raw.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('cfg',?,'',?,1,0)").run(id, JSON.stringify({ perm: {}, zn: [] }));
  }
  const call = (path, { cookie, body, method = 'POST' } = {}) => fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-req': '1', ...(cookie ? { cookie } : {}) }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  const login = async (u) => (await call('/api/login', { body: { u, p: 'pass-12345' } })).headers.get('set-cookie').split(';')[0];
  const close = () => new Promise((r) => { server.close(() => { dbs.close(); r(); }); server.closeAllConnections(); });
  return { base, dbs, call, login, close };
}
const fakePushService = async (status = 201) => {
  const got = []; let wake; let next = new Promise((r) => { wake = r; });
  const srv = http.createServer((req, res) => {
    const parts = []; req.on('data', (c) => parts.push(c));
    req.on('end', () => { got.push({ headers: req.headers, body: Buffer.concat(parts), url: req.url }); res.writeHead(status).end(); wake(); next = new Promise((r) => { wake = r; }); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { got, url: `http://127.0.0.1:${srv.address().port}/send/abc`, wait: () => Promise.race([next, new Promise((r) => setTimeout(r, 1500))]), close: () => srv.close() };
};
const nt = (id, to, t) => ({ c: 'nt', id, d: { to, t, r: 0, w: Date.now() } });

test('اشتراک و ارسال کامل: اعلان جدید برای کاربر پوش می‌شود، یک بار، و مرورگر آن را رمزگشایی می‌کند', async () => {
  const { call, login, dbs, close } = await boot();
  const svc = await fakePushService(), ua = makeUA();
  try {
    const nav = await login('navid'), adm = await login('admin');
    assert.equal((await call('/api/wp/key', { method: 'GET' })).status, 401);
    const key = await (await call('/api/wp/key', { cookie: nav, method: 'GET' })).json();
    assert.ok(unb64u(key.key).length === 65);
    assert.equal((await call('/api/wp/sub', { cookie: nav, body: { endpoint: 'ftp://x', keys: ua.sub } })).status, 400);
    assert.equal((await call('/api/wp/sub', { cookie: nav, body: { endpoint: svc.url, keys: { p256dh: 'x', auth: 'y' } } })).status, 400);
    assert.equal((await call('/api/wp/sub', { cookie: nav, body: { endpoint: svc.url, keys: ua.sub } })).status, 200);
    // مدیر اعلان می‌سازد (مثل nf() در فرانت)
    await call('/api/push', { cookie: adm, body: { docs: [nt('n1', 'navid', 'وظیفه جدید برای شما: نظافت')] } });
    await svc.wait();
    assert.equal(svc.got.length, 1);
    const r = svc.got[0];
    assert.equal(r.headers['content-encoding'], 'aes128gcm');
    assert.equal(r.headers.ttl, '86400');
    assert.match(r.headers.authorization, /^vapid t=.+, k=.+$/);
    const m = JSON.parse(ua.decrypt(r.body));
    assert.deepEqual([m.title, m.body], ['داروخانه من', 'وظیفه جدید برای شما: نظافت']);
    // ارسال دوباره‌ی همان اعلان (تلاش مجدد کلاینت) پوش دوباره نمی‌سازد؛ خواندن اعلان (r=1) هم پوش نیست
    await call('/api/push', { cookie: adm, body: { docs: [nt('n1', 'navid', 'وظیفه جدید برای شما: نظافت'), { c: 'nt', id: 'n2', d: { to: 'navid', t: 'x', r: 1, w: 1 } }] } });
    await new Promise((r2) => setTimeout(r2, 300));
    assert.equal(svc.got.length, 1);
    // کاربری که اشتراک ندارد، چیزی نمی‌گیرد و خطایی نمی‌دهد
    const ok = await (await call('/api/push', { cookie: adm, body: { docs: [nt('n3', 'sama', 'سلام')] } })).json();
    assert.equal(ok.ok.length, 1);
    assert.equal(dbs.pharmacy._raw.prepare('SELECT COUNT(*) AS n FROM push_subs').get().n, 1);
  } finally { svc.close(); await close(); }
});

test('اشتراک منقضی (۴۱۰) پاک می‌شود؛ خروج دستگاه اشتراک را حذف می‌کند و اشتراک هر دستگاه فقط مال یک کاربر است', async () => {
  const { call, login, dbs, close } = await boot();
  const svc = await fakePushService(410), ua = makeUA();
  try {
    const nav = await login('navid'), adm = await login('admin'), sam = await login('sama');
    await call('/api/wp/sub', { cookie: nav, body: { endpoint: svc.url, keys: ua.sub } });
    await call('/api/push', { cookie: adm, body: { docs: [nt('g1', 'navid', 'الف')] } });
    await svc.wait(); await new Promise((r) => setTimeout(r, 300));
    assert.equal(dbs.pharmacy._raw.prepare('SELECT COUNT(*) AS n FROM push_subs').get().n, 0);
    // همان دستگاه با کاربر دیگر وارد شد: اشتراک به کاربر جدید منتقل می‌شود
    await call('/api/wp/sub', { cookie: nav, body: { endpoint: svc.url, keys: ua.sub } });
    await call('/api/wp/sub', { cookie: sam, body: { endpoint: svc.url, keys: ua.sub } });
    assert.equal(dbs.pharmacy._raw.prepare('SELECT uid FROM push_subs').get().uid, 'sama');
    await call('/api/wp/unsub', { cookie: nav, body: { endpoint: svc.url } });          // کاربر دیگر نمی‌تواند حذف کند
    assert.equal(dbs.pharmacy._raw.prepare('SELECT COUNT(*) AS n FROM push_subs').get().n, 1);
    await call('/api/wp/unsub', { cookie: sam, body: { endpoint: svc.url } });
    assert.equal(dbs.pharmacy._raw.prepare('SELECT COUNT(*) AS n FROM push_subs').get().n, 0);
  } finally { svc.close(); await close(); }
});
