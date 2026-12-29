import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  parseArgs, classifyDns, classifyInterfaces, certCoversDomain,
  sanitizeText, redactConfigSecrets, parseUfwAllowedPorts, buildReport, createDoctorServer,
} from '../tools/doctor.mjs';

function rawGet(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'GET', headers: { host: '127.0.0.1:' + port, ...headers } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('دکتر سرور: پیش‌فرض‌ها، گزینه‌ها و رد ورودی نامعتبر', () => {
  const c = parseArgs([]);
  assert.equal(c.domain, 'girnade.ir');
  assert.equal(c.oldIp, '45.11.187.35');
  assert.equal(c.newIp, '94.184.8.193');
  assert.equal(c.uiPort, 8787);
  assert.equal(c.remote, false);

  const r = parseArgs(['--remote', 'Example.IR', '--ui-port', '9000', '--new-ip', '10.0.0.2']);
  assert.equal(r.remote, true);
  assert.equal(r.domain, 'example.ir');
  assert.equal(r.uiPort, 9000);
  assert.equal(r.newIp, '10.0.0.2');
  assert.equal(parseArgs(['--text']).text, true);
  assert.equal(parseArgs([]).text, false);

  assert.throws(() => parseArgs(['--domain', 'bad domain']));
  assert.throws(() => parseArgs(['--new-ip', '999.1.1.1']));
  assert.throws(() => parseArgs(['--ui-port', '70000']));
  assert.throws(() => parseArgs(['--service', 'x;rm -rf /']));
  assert.throws(() => parseArgs(['--unknown']));
});

test('دکتر سرور: تشخیص DNS و کارت شبکه برای آی‌پی قدیم/جدید/دیگر', () => {
  const cfg = { oldIp: '1.1.1.1', newIp: '2.2.2.2' };
  assert.deepEqual(classifyDns({ a: ['2.2.2.2'], ...cfg }).kind, 'new');
  assert.equal(classifyDns({ a: ['1.1.1.1'], ...cfg }).level, 'fail');
  assert.equal(classifyDns({ a: ['9.9.9.9'], ...cfg }).level, 'warn');
  assert.equal(classifyDns({ a: [], ...cfg }).level, 'fail');
  assert.equal(classifyDns({ a: ['1.1.1.1', '2.2.2.2'], ...cfg }).kind, 'both');
  assert.equal(classifyDns({ a: ['1.1.1.1', '2.2.2.2'], ...cfg }).level, 'warn');

  assert.equal(classifyInterfaces({ addresses: ['2.2.2.2'], ...cfg }).kind, 'new');
  assert.equal(classifyInterfaces({ addresses: ['1.1.1.1'], ...cfg }).kind, 'old');
  assert.equal(classifyInterfaces({ addresses: ['1.1.1.1', '2.2.2.2'], ...cfg }).level, 'warn');
  assert.equal(classifyInterfaces({ addresses: ['9.9.9.9'], ...cfg }).kind, 'none');
});

test('دکتر سرور: پوشش دامنه در گواهی و wildcard', () => {
  assert.equal(certCoversDomain({ subject: { CN: 'girnade.ir' }, subjectaltname: 'DNS:girnade.ir, DNS:www.girnade.ir' }, 'girnade.ir'), true);
  assert.equal(certCoversDomain({ subjectaltname: 'DNS:*.girnade.ir' }, 'app.girnade.ir'), true);
  assert.equal(certCoversDomain({ subjectaltname: 'DNS:*.girnade.ir' }, 'girnade.ir'), false);
  assert.equal(certCoversDomain({ subjectaltname: 'DNS:other.ir' }, 'girnade.ir'), false);
  assert.equal(certCoversDomain(null, 'girnade.ir'), false);
});

test('دکتر سرور: حذف رمز و توکن از خروجی‌ها', () => {
  const s = sanitizeText('خط عادی\npassword=super-secret-1\nAuthorization: Bearer abc.def.ghi\nVAPID_TOKEN=xyz');
  assert.ok(!s.includes('super-secret-1'));
  assert.ok(!s.includes('abc.def.ghi'));
  assert.ok(!s.includes('xyz'));
  assert.ok(s.includes('خط عادی'));
  assert.match(s, /محرمانه حذف شد/);
  assert.ok(sanitizeText('x'.repeat(20), 5).includes('کوتاه شد'));
});

test('دکتر سرور: حذف بلوک basic_auth از Caddyfile', () => {
  const cfgText = [
    'girnade.ir {',
    '  encode gzip',
    '  basic_auth {',
    '    admin $2a$14$verysecretbcrypthashvalue',
    '  }',
    '  reverse_proxy 127.0.0.1:3000',
    '}',
  ].join('\n');
  const out = redactConfigSecrets(cfgText);
  assert.ok(!out.includes('verysecretbcrypthashvalue'));
  assert.ok(out.includes('[بلوک basic_auth محرمانه حذف شد]'));
  assert.ok(out.includes('reverse_proxy 127.0.0.1:3000'));
  assert.ok(out.includes('girnade.ir {'));
  assert.ok(!redactConfigSecrets('basic_auth admin $2a$secrethash').includes('secrethash'));
});

test('دکتر سرور: پارس دقیق پورت‌های مجاز UFW', () => {
  const status = [
    'Status: active',
    '',
    'To                         Action      From',
    '--                         ------      ----',
    '22/tcp                     ALLOW       Anywhere',
    '22/tcp (v6)                ALLOW       Anywhere (v6)',
    '80/tcp                     ALLOW       Anywhere',
    '443,8443/tcp               ALLOW IN    Anywhere',
    '3306/tcp                   ALLOW OUT   Anywhere',
    '53/udp                     ALLOW       Anywhere',
  ].join('\n');
  const ports = parseUfwAllowedPorts(status);
  assert.ok(ports.includes(22));
  assert.ok(ports.includes(80));
  assert.ok(ports.includes(443));
  assert.ok(ports.includes(8443));
  assert.ok(!ports.includes(3306));
  assert.ok(!ports.includes(53));

  const openssh = parseUfwAllowedPorts('Status: active\nOpenSSH                    ALLOW       Anywhere\n80/tcp (v6) ALLOW IN Anywhere (v6)');
  assert.ok(openssh.includes(22));
  assert.ok(openssh.includes(80));
});

test('دکتر سرور: گزارش متنی خلاصه دارد و راز را چاپ نمی‌کند', () => {
  const report = buildReport({
    mode: 'remote',
    config: { domain: 'girnade.ir', oldIp: '1.1.1.1', newIp: '2.2.2.2', appPort: 3000 },
    checks: [
      { title: 'بررسی نمونه', status: 'warn', summary: 'هشدار نمونه', details: 'password=secret-value', fix: 'echo ok' },
      { title: 'بررسی سالم', status: 'ok', summary: 'خوب', details: '', fix: '' },
    ],
    generatedAt: '2026-12-29T00:00:00.000Z',
  });
  assert.match(report, /گزارش دکتر سرور داروخانه/);
  assert.match(report, /خلاصه: 1 موفق، 1 هشدار/);
  assert.match(report, /echo ok/);
  assert.ok(!report.includes('secret-value'));
  assert.match(report, /محرمانه حذف شد/);
});

test('دکتر سرور: رابط فقط با توکن و Host لوکال جواب می‌دهد', async () => {
  const token = 'test-token-0123456789abcdef';
  const payload = {
    mode: 'remote',
    config: { domain: 'girnade.ir', oldIp: '1.1.1.1', newIp: '2.2.2.2', appPort: 3000 },
    generatedAt: '2026-12-29T00:00:00.000Z',
    summary: { ok: 1, warn: 0, fail: 0, skip: 0, info: 0 },
    checks: [{ id: 'x', layer: 'dns', title: 'آزمایش', status: 'ok', summary: 'خوب', details: '', fix: '', durationMs: 1 }],
    report: 'گزارش آزمایشی',
  };
  const server = createDoctorServer({ token, getChecks: async () => payload });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const home = await rawGet(port, '/');
    assert.equal(home.status, 200);
    assert.match(home.body, /دکتر سرور داروخانه/);
    assert.match(home.headers['content-security-policy'], /default-src 'none'/);

    assert.equal((await rawGet(port, '/api/checks')).status, 401);
    assert.equal((await rawGet(port, '/api/checks', { 'x-doctor-token': 'wrong-token-0000000000000000' })).status, 401);

    const okHeader = await rawGet(port, '/api/checks', { 'x-doctor-token': token });
    assert.equal(okHeader.status, 200);
    assert.equal(JSON.parse(okHeader.body).mode, 'remote');

    const okQuery = await rawGet(port, '/api/checks?t=' + encodeURIComponent(token));
    assert.equal(okQuery.status, 200);

    const badHost = await rawGet(port, '/api/checks?t=' + encodeURIComponent(token), { host: 'evil.example' });
    assert.equal(badHost.status, 403);

    const post = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/checks', method: 'POST', headers: { host: '127.0.0.1:' + port, 'x-doctor-token': token } }, (res) => {
        res.resume(); res.on('end', () => resolve(res.statusCode));
      });
      req.on('error', reject); req.end();
    });
    assert.equal(post, 405);
  } finally {
    await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  }
});
