// Web Push استاندارد (RFC 8030 + VAPID RFC 8292 + رمزنگاری aes128gcm RFC 8188/8291) فقط با node:crypto، بدون پکیج خارجی.
import crypto from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

export const b64u = (buf) => Buffer.from(buf).toString('base64url');
export const unb64u = (s) => Buffer.from(String(s), 'base64url');

// کلیدهای VAPID یک‌بار ساخته و در data/vapid.json (فقط خواندنی برای صاحب فایل) نگه داشته می‌شود
export function loadVapid(dataDir) {
  const file = join(dataDir, 'vapid.json');
  if (!existsSync(file)) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pub = publicKey.export({ format: 'jwk' }), prv = privateKey.export({ format: 'jwk' });
    writeFileSync(file, JSON.stringify({ publicKey: b64u(Buffer.concat([Buffer.from([4]), unb64u(pub.x), unb64u(pub.y)])), privateJwk: prv }));
    try { chmodSync(file, 0o600); } catch { /* ویندوز */ }
  }
  const j = JSON.parse(readFileSync(file, 'utf8'));
  return { publicKey: j.publicKey, privateKey: crypto.createPrivateKey({ key: j.privateJwk, format: 'jwk' }) };
}

export function vapidAuth(endpoint, vapid, subject, nowMs = Date.now()) {
  const enc = (o) => b64u(JSON.stringify(o));
  const head = enc({ typ: 'JWT', alg: 'ES256' }), body = enc({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: vapid.privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${vapid.publicKey}`;
}

// رمزنگاری بار پیام برای یک اشتراک (کلیدهای p256dh و auth به‌صورت base64url)
export function encryptPayload(sub, payload) {
  const ua = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  if (ua.length !== 65 || ua[0] !== 4 || authSecret.length !== 16) throw new Error('bad subscription keys');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(), secret = ecdh.computeSecret(ua);
  const salt = crypto.randomBytes(16);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPublic]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const data = Buffer.concat([Buffer.from(payload), Buffer.from([2])]);          // یک رکورد، جداکنندهٔ پایانی
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, ct]);
}

export const validEndpoint = (u, allowHttp = false) => {
  try { const x = new URL(u); return String(u).length <= 600 && (x.protocol === 'https:' || (allowHttp && x.protocol === 'http:')); } catch { return false; }
};
export const validKeys = (k) => { try { const p = unb64u(k && k.p256dh), a = unb64u(k && k.auth); return p.length === 65 && p[0] === 4 && a.length === 16; } catch { return false; } };

export async function subscribe(db, uid, sub, { allowHttp = false } = {}) {
  if (!sub || !validEndpoint(sub.endpoint, allowHttp) || !validKeys(sub.keys)) return false;
  await db.prepare('INSERT INTO push_subs(endpoint,uid,p256dh,auth,ts) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(endpoint) DO UPDATE SET uid=?2,p256dh=?3,auth=?4,ts=?5')
    .bind(sub.endpoint, uid, sub.keys.p256dh, sub.keys.auth, Date.now()).run();
  await db.prepare('DELETE FROM push_subs WHERE uid=?1 AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE uid=?1 ORDER BY ts DESC LIMIT 5)').bind(uid).run();
  return true;
}
export const unsubscribe = (db, uid, endpoint) => db.prepare('DELETE FROM push_subs WHERE endpoint=?1 AND uid=?2').bind(String(endpoint), uid).run();

// ارسال به همهٔ دستگاه‌های یک کاربر؛ اشتراک منقضی (404/410) پاک می‌شود. خطا هرگز به بیرون پرتاب نمی‌شود.
export async function sendToUser(db, vapid, uid, msg, { subject = 'mailto:admin@localhost', fetchImpl = fetch } = {}) {
  const { results } = await db.prepare('SELECT endpoint,p256dh,auth FROM push_subs WHERE uid=?1').bind(uid).all();
  const payload = JSON.stringify({ title: msg.title || 'داروخانه من', body: String(msg.body || '').slice(0, 300), url: msg.url || '/' });
  const out = { sent: 0, gone: 0, failed: 0 };
  await Promise.all(results.map(async (s) => {
    try {
      const r = await fetchImpl(s.endpoint, {
        method: 'POST', body: encryptPayload(s, payload), signal: AbortSignal.timeout(10000),
        headers: { Authorization: vapidAuth(s.endpoint, vapid, subject), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' },
      });
      if (r.status === 404 || r.status === 410) { await db.prepare('DELETE FROM push_subs WHERE endpoint=?1').bind(s.endpoint).run(); out.gone++; }
      else if (r.ok) out.sent++; else out.failed++;
    } catch { out.failed++; }
  }));
  return out;
}
