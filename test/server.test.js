import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { pbk, rnd } from '../server/pw.js';

async function boot() {
  const dataDir = mkdtempSync(join(tmpdir(), 'app-'));
  const { server, dbs } = createApp({ dataDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const [id, role, pw] of [['admin', 'admin', 'admin-pass-123'], ['navid', 'staff', 'staff-pass-123']]) {
    const salt = rnd(16);
    dbs.pharmacy._raw.prepare('INSERT INTO users(id,name,role,salt,hash,active) VALUES(?,?,?,?,?,1)').run(id, id, role, salt, await pbk(pw, salt));
  }
  const close = () => new Promise((r) => { server.close(() => { dbs.close(); r(); }); server.closeAllConnections(); });
  return { base, dbs, close };
}
const api = (base, path, { cookie, body, method = 'POST', headers = {} } = {}) => fetch(base + path, {
  method, headers: { 'content-type': 'application/json', 'x-req': '1', ...(cookie ? { cookie } : {}), ...headers },
  body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
});
async function login(base, u, p) {
  const r = await api(base, '/api/login', { body: { u, p } });
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

test('ورود «داروخانه من» و /api/me', async () => {
  const { base, close } = await boot();
  try {
    assert.equal((await login(base, 'admin', 'wrong-pass-123')).status, 401);
    const { status, cookie } = await login(base, 'admin', 'admin-pass-123');
    assert.equal(status, 200);
    const me = await (await api(base, '/api/me', { cookie, method: 'GET' })).json();
    assert.equal(me.me.role, 'admin');
    assert.equal((await api(base, '/api/me', { method: 'GET' })).status, 401);
  } finally { await close(); }
});

test('بخش مالی فقط برای مدیر؛ مدیر با همان نشست وارد می‌شود', async () => {
  const { base, close } = await boot();
  try {
    assert.equal((await api(base, '/api/fin/dashboard')).status, 401);
    const staff = await login(base, 'navid', 'staff-pass-123');
    assert.equal((await api(base, '/api/fin/dashboard', { cookie: staff.cookie })).status, 403);
    const admin = await login(base, 'admin', 'admin-pass-123');
    const r = await api(base, '/api/fin/dashboard', { cookie: admin.cookie });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).ok, true);
    assert.equal((await (await api(base, '/api/fin/session', { cookie: admin.cookie })).json()).data.authenticated, true);
    assert.equal((await api(base, '/api/fin/login', { cookie: admin.cookie, body: { password: 'x' } })).status, 404);
    assert.equal((await api(base, '/api/fin/nope', { cookie: admin.cookie })).status, 404);
  } finally { await close(); }
});

test('فایل ایستا با هدرهای امنیتی و ETag؛ مسیر خطرناک بسته است', async () => {
  const { base, close } = await boot();
  try {
    const r = await fetch(base + '/');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    const again = await fetch(base + '/', { headers: { 'if-none-match': r.headers.get('etag') } });
    assert.equal(again.status, 304);
    assert.equal((await fetch(base + '/sw.js')).headers.get('cache-control'), 'no-cache');
    assert.equal((await fetch(base + '/_headers')).status, 404);
    assert.equal((await fetch(base + '/%2e%2e/package.json')).status, 404);
    assert.equal((await fetch(base + '/healthz')).status, 200);
    const ver = await (await fetch(base + '/version')).json();
    assert.equal(typeof ver.version, 'string');
    assert.match(ver.version, /^\d+\.\d+\.\d+/);
  } finally { await close(); }
});

test('هدر cf-connecting-ip کلاینت جعل‌پذیر نیست: قفل ورود بر اساس آی‌پی واقعی', async () => {
  const { base, close } = await boot();
  try {
    let last;
    for (let i = 0; i < 9; i++) last = await api(base, '/api/login', { body: { u: 'admin', p: 'bad-pass-xyz' }, headers: { 'cf-connecting-ip': '9.9.9.' + i } });
    assert.equal(last.status, 429);
  } finally { await close(); }
});

test('همگام‌سازی docs برای مدیر: نوشتن و خواندن', async () => {
  const { base, close } = await boot();
  try {
    const { cookie } = await login(base, 'admin', 'admin-pass-123');
    const w = await (await api(base, '/api/push', { cookie, body: { docs: [{ c: 'tk', id: 't1', d: { to: 'navid', t: 'x' } }] } })).json();
    assert.equal(w.ok.length, 1);
    const s = await (await api(base, '/api/sync?since=0', { cookie, method: 'GET' })).json();
    assert.ok(s.docs.some((d) => d.c === 'tk' && d.id === 't1'));
  } finally { await close(); }
});

test('وب‌اپ مالی زیر /fin/ سرو می‌شود؛ فقط همان‌سایت می‌تواند آن را در iframe بگذارد', async () => {
  const { base, close } = await boot();
  try {
    const r = await fetch(base + '/fin/');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'self'/);
    assert.equal((await fetch(base + '/fin/app.js')).status, 200);
    assert.equal((await fetch(base + '/')).headers.get('x-frame-options'), 'DENY');
    const js = await (await fetch(base + '/fin/app.js')).text();
    assert.ok(js.includes("'/api/fin/' + name") && !js.includes("['forecast', 'پیش‌بینی'"));
  } finally { await close(); }
});
