#!/usr/bin/env node
// دکتر سرور داروخانه — ابزار عیب‌یابی گام‌به‌گام (فقط خواندن، بدون تغییر در سرور)
// اجرا روی سرور (با root):  sudo node tools/doctor.mjs
// اجرا روی مک (بررسی بیرون): node tools/doctor.mjs --remote --domain girnade.ir
// همه‌چیز در همین یک فایل است: منطق بررسی‌ها + رابط کاربری وب محلی + گزارش متنی.
// امنیت: فقط روی 127.0.0.1 گوش می‌دهد، با توکن تصادفی در آدرس، هیچ دستوری را تغییر نمی‌دهد و رمزها را حذف می‌کند.

import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import net from 'node:net';
import dns from 'node:dns';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, statSync, statfsSync, existsSync, accessSync, constants as fsConst } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ------------------------------ تنظیمات پیش‌فرض (قابل تغییر با گزینه‌های خط فرمان) ------------------------------
export const DEFAULTS = {
  domain: 'girnade.ir',
  oldIp: '45.11.187.35',
  newIp: '94.184.8.193',
  service: 'pharmacy',
  proxyService: 'caddy',
  appPort: 3000,
  envFile: '/etc/pharmacy-merged.env',
  appDir: '',
  dataDir: '',
  caddyfile: '/etc/caddy/Caddyfile',
  caddyBin: '/usr/local/bin/caddy',
  uiPort: 8787,
  remote: false,
  text: false,
  help: false,
};

const SERVICE_NAME_RE = /^[A-Za-z0-9_.@-]+$/;
const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const HOST_RE = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

// ------------------------------ توابع کمکی خالص (قابل تست) ------------------------------

export function classifyDns({ a, newIp, oldIp }) {
  const ips = Array.isArray(a) ? a.filter(Boolean) : [];
  if (!ips.length) return { level: 'fail', kind: 'none', ips };
  const hasNew = ips.includes(newIp), hasOld = ips.includes(oldIp);
  if (hasNew && hasOld) return { level: 'warn', kind: 'both', ips };
  if (hasNew) return { level: 'ok', kind: 'new', ips };
  if (hasOld) return { level: 'fail', kind: 'old', ips };
  return { level: 'warn', kind: 'other', ips };
}

export function classifyInterfaces({ addresses, newIp, oldIp }) {
  const ips = Array.isArray(addresses) ? addresses : [];
  const hasNew = ips.includes(newIp), hasOld = ips.includes(oldIp);
  if (hasNew && hasOld) return { level: 'warn', kind: 'both' };
  if (hasNew) return { level: 'ok', kind: 'new' };
  if (hasOld) return { level: 'fail', kind: 'old' };
  return { level: 'fail', kind: 'none' };
}

export function certCoversDomain(cert, domain) {
  if (!cert) return false;
  const names = [];
  if (cert.subjectaltname) for (const part of String(cert.subjectaltname).split(',')) {
    const t = part.trim();
    if (t.startsWith('DNS:')) names.push(t.slice(4).toLowerCase());
  }
  if (cert.subject && cert.subject.CN) names.push(String(cert.subject.CN).toLowerCase());
  const d = String(domain || '').toLowerCase();
  return names.some((n) => n === d || (n.startsWith('*.') && d.endsWith(n.slice(1)) && d.split('.').length === n.split('.').length));
}

export function sanitizeText(input, maxLen = 8000) {
  if (input == null) return '';
  let s = String(input).replace(/\r/g, '');
  s = s.replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[حذف شد]');
  const lines = s.split('\n').map((line) => {
    if (/(password|passwd|secret|token|api[_-]?key|private[_-]?key|authorization|cookie|set-cookie|session|basic_?auth)/i.test(line)) {
      const m = line.match(/^(\s*[^=:]{1,60})([=:])/);
      return m ? m[1] + m[2] + ' [مقدار محرمانه حذف شد]' : '[خط محرمانه حذف شد]';
    }
    return line;
  });
  let out = lines.join('\n');
  if (out.length > maxLen) out = out.slice(0, maxLen) + '\n… (ادامه کوتاه شد)';
  return out;
}

// حذف بلوک‌های basic_auth (شامل هش رمز در خطوط بعدی) از متن Caddyfile قبل از نمایش در گزارش
export function redactConfigSecrets(text) {
  const src = String(text == null ? '' : text).replace(/\r/g, '').split('\n');
  const out = [];
  let depth = 0;
  for (const line of src) {
    if (depth > 0) {
      depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
      if (depth <= 0) depth = 0;
      if (depth === 0) out.push('}');
      continue;
    }
    if (/^\s*#/.test(line)) { out.push(line); continue; }
    if (/\bbasic_?auth\b/i.test(line)) {
      const opens = (line.match(/\{/g) || []).length;
      const closes = (line.match(/\}/g) || []).length;
      if (opens > 0 && opens > closes) { depth = opens - closes; out.push('[بلوک basic_auth محرمانه حذف شد] {'); continue; }
      if (opens === 0 || opens <= closes) { out.push('[خط basic_auth محرمانه حذف شد]'); continue; }
    }
    out.push(line);
  }
  return out.join('\n');
}

export function parseArgs(argv = []) {
  const cfg = { ...DEFAULTS, explicit: {} };
  const need = (i, flag) => {
    if (i + 1 >= argv.length) throw new Error(`مقدار ${flag} داده نشد.`);
    return argv[i + 1];
  };
  const setVal = (key, value, flag) => {
    if (key === 'uiPort' || key === 'appPort') {
      if (!/^\d+$/.test(value)) throw new Error(`${flag} باید عدد باشد.`);
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`${flag} باید بین 1 تا 65535 باشد.`);
      cfg[key] = n;
    } else {
      cfg[key] = value;
    }
    cfg.explicit[key] = true;
  };
  const flags = {
    '--domain': 'domain', '--old-ip': 'oldIp', '--new-ip': 'newIp',
    '--ui-port': 'uiPort', '--app-port': 'appPort', '--service': 'service',
    '--proxy-service': 'proxyService', '--env-file': 'envFile', '--app-dir': 'appDir',
    '--data-dir': 'dataDir', '--caddyfile': 'caddyfile', '--caddy-bin': 'caddyBin',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { cfg.help = true; continue; }
    if (a === '--text') { cfg.text = true; continue; }
    if (a === '--remote') {
      cfg.remote = true;
      if (argv[i + 1] && !argv[i + 1].startsWith('-')) { setVal('domain', argv[++i], '--remote'); }
      continue;
    }
    if (flags[a]) { setVal(flags[a], need(i, a), a); i++; continue; }
    throw new Error(`گزینه ناشناخته: ${a}`);
  }
  cfg.domain = String(cfg.domain).trim().toLowerCase();
  if (!DOMAIN_RE.test(cfg.domain)) throw new Error('نام دامنه معتبر نیست (مثال درست: girnade.ir).');
  if (!net.isIP(cfg.oldIp)) throw new Error('آی‌پی قدیم معتبر نیست.');
  if (!net.isIP(cfg.newIp)) throw new Error('آی‌پی جدید معتبر نیست.');
  if (!SERVICE_NAME_RE.test(cfg.service)) throw new Error('نام سرویس systemd معتبر نیست.');
  if (!SERVICE_NAME_RE.test(cfg.proxyService)) throw new Error('نام سرویس پروکسی معتبر نیست.');
  for (const k of ['envFile', 'caddyfile', 'caddyBin', 'appDir', 'dataDir']) {
    if (cfg[k] !== '' && (typeof cfg[k] !== 'string' || cfg[k].includes('\0'))) throw new Error(`مقدار ${k} معتبر نیست.`);
  }
  if (!cfg.envFile || !cfg.caddyfile || !cfg.caddyBin) throw new Error('مسیر فایل/ابزار معتبر نیست.');
  return cfg;
}

function faDate(iso) {
  try { return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(iso)); }
  catch { return iso; }
}

export function buildReport({ mode, config, checks, generatedAt = new Date().toISOString(), summary }) {
  const labels = { ok: 'موفق', warn: 'هشدار', fail: 'خطا', skip: 'رد شده', info: 'اطلاعات' };
  const icons = { ok: '✓', warn: '!', fail: '✗', skip: '-', info: 'i' };
  const counts = summary || { ok: 0, warn: 0, fail: 0, skip: 0, info: 0 };
  for (const c of checks || []) if (!summary) counts[c.status] = (counts[c.status] || 0) + 1;
  const out = [];
  out.push('گزارش دکتر سرور داروخانه');
  out.push(`تاریخ: ${generatedAt} (${faDate(generatedAt)})`);
  out.push(`حالت: ${mode === 'remote' ? 'بررسی از بیرون' : 'بررسی روی سرور'}`);
  out.push(`دامنه: ${config.domain} | آی‌پی قدیم: ${config.oldIp} | آی‌پی جدید: ${config.newIp} | پورت اپ: ${config.appPort}`);
  out.push(`خلاصه: ${counts.ok || 0} موفق، ${counts.warn || 0} هشدار، ${counts.fail || 0} خطا، ${counts.skip || 0} ردشده`);
  out.push('');
  for (const c of checks || []) {
    out.push(`[${icons[c.status] || '?'} ${labels[c.status] || c.status}] ${c.title}`);
    if (c.summary) out.push(c.summary);
    if (c.details) { out.push('جزئیات:'); out.push(sanitizeText(c.details)); }
    if (c.fix) { out.push('راه‌حل:'); out.push(c.fix); }
    out.push('---');
  }
  return out.join('\n').trim() + '\n';
}

// ------------------------------ ابزارهای اجرایی ------------------------------

function errCode(e) {
  if (!e) return 'UNKNOWN';
  if (e.name === 'TimeoutError' || e.code === 23 || e.code === 'UND_ERR_CONNECT_TIMEOUT'
    || (e.cause && (e.cause.name === 'TimeoutError' || e.cause.code === 'UND_ERR_CONNECT_TIMEOUT'))) return 'TIMEOUT';
  return e.code || (e.cause && (e.cause.code || (e.cause.cause && e.cause.cause.code))) || e.name || 'ERROR';
}

function runCmd(cmd, args = [], { timeout = 4000, cwd } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    let child;
    try {
      child = execFile(cmd, args, { timeout, killSignal: 'SIGKILL', maxBuffer: 512 * 1024, cwd, encoding: 'utf8' }, (err, stdout, stderr) => {
        done({
          ok: !err,
          code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          missing: !!(err && err.code === 'ENOENT'),
          timedOut: !!(err && (err.killed || err.signal === 'SIGKILL')),
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: err ? String(err.message || err) : '',
        });
      });
    } catch (e) {
      done({ ok: false, code: 1, missing: true, timedOut: false, stdout: '', stderr: '', error: String(e.message || e) });
    }
    if (child && child.stdin) child.stdin.end();
  });
}

function outText(r) {
  return [r && r.stdout, r && r.stderr].filter(Boolean).join('\n').trim();
}

function localGet(protocol, host, port, path, { headers = {}, timeout = 3500, servername } = {}) {
  const mod = protocol === 'https' ? https : http;
  const h = { ...headers };
  if (!Object.keys(h).some((k) => k.toLowerCase() === 'host')) h.host = host;
  const opts = { host, port, path, method: 'GET', headers: h, timeout };
  if (protocol === 'https') { opts.servername = servername; opts.rejectUnauthorized = false; }
  return new Promise((resolve) => {
    let settled = false, timer = null, req = null;
    const done = (v) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try { if (req) req.destroy(); } catch { /* ignore */ }
      resolve(v);
    };
    timer = setTimeout(() => done({ ok: false, error: 'ETIMEDOUT' }), timeout + 500);
    try {
      req = mod.request(opts, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { if (body.length < 4096) body += c.slice(0, 4096 - body.length); });
        res.on('end', () => done({ ok: true, status: res.statusCode || 0, headers: res.headers, body }));
        res.on('error', (e) => done({ ok: false, error: errCode(e) }));
        res.on('aborted', () => done({ ok: false, error: 'ECONNRESET' }));
      });
    } catch (e) { done({ ok: false, error: errCode(e) }); return; }
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (e) => done({ ok: false, error: errCode(e) }));
    req.end();
  });
}

async function fetchWithTimeout(url, { timeout = 5000, redirect = 'manual' } = {}) {
  try {
    const res = await fetch(url, { redirect, signal: AbortSignal.timeout(timeout), headers: { 'user-agent': 'pharmacy-doctor/1.0' } });
    const body = await res.text().catch(() => '');
    return { ok: true, status: res.status, headers: res.headers, body: body.slice(0, 8192) };
  } catch (e) {
    return { ok: false, status: 0, headers: new Headers(), body: '', error: errCode(e) + ': ' + String((e && e.message) || e).slice(0, 200) };
  }
}

function tlsCert({ host, port = 443, servername, rejectUnauthorized = false, timeout = 5000 }) {
  return new Promise((resolve) => {
    let settled = false, timer = null, socket = null;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try { if (socket) socket.destroy(); } catch { /* ignore */ }
      resolve(r);
    };
    timer = setTimeout(() => finish({ ok: false, error: 'ETIMEDOUT' }), timeout + 500);
    try { socket = tls.connect({ host, port, servername, rejectUnauthorized, timeout }); }
    catch (e) { finish({ ok: false, error: errCode(e) }); return; }
    socket.once('secureConnect', () => {
      let cert = null;
      try { cert = socket.getPeerCertificate(true) || null; } catch { /* ignore */ }
      finish({ ok: true, cert, authorized: !!socket.authorized, authorizationError: socket.authorizationError ? String(socket.authorizationError) : '' });
    });
    socket.once('timeout', () => finish({ ok: false, error: 'ETIMEDOUT' }));
    socket.once('error', (e) => finish({ ok: false, error: errCode(e) + ': ' + String((e && e.message) || e).slice(0, 180) }));
  });
}

function describeCert(cert) {
  if (!cert || !cert.valid_to) return null;
  const validTo = new Date(cert.valid_to);
  const validFrom = cert.valid_from ? new Date(cert.valid_from) : null;
  const daysLeft = Math.floor((validTo.getTime() - Date.now()) / 86400000);
  const notYetValid = !!(validFrom && isFinite(validFrom.getTime()) && validFrom.getTime() > Date.now());
  const subject = Object.entries(cert.subject || {}).map(([k, v]) => `${k}=${v}`).join(', ');
  const issuer = Object.entries(cert.issuer || {}).map(([k, v]) => `${k}=${v}`).join(', ');
  const sameFingerprint = !!(cert.fingerprint256 && cert.issuerCertificate && cert.issuerCertificate.fingerprint256 === cert.fingerprint256);
  const selfSigned = sameFingerprint || JSON.stringify(cert.subject || {}) === JSON.stringify(cert.issuer || {});
  return {
    subject, issuer, validTo: validTo.toISOString(), daysLeft,
    validFrom: validFrom && isFinite(validFrom.getTime()) ? validFrom.toISOString() : '', notYetValid,
    san: cert.subjectaltname || '', selfSigned,
  };
}

function tcpOpen(host, port, timeout = 3000) {
  return new Promise((resolve) => {
    const started = Date.now();
    let settled = false;
    const s = net.createConnection({ host, port });
    const finish = (open) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { s.destroy(); } catch { /* ignore */ }
      resolve({ open, ms: Date.now() - started });
    };
    const timer = setTimeout(() => finish(false), timeout);
    s.once('connect', () => finish(true));
    s.once('error', () => finish(false));
    s.once('timeout', () => finish(false));
    s.setTimeout(timeout);
  });
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), ms); }),
  ]).finally(() => clearTimeout(timer));
}

async function dnsQuery(domain, kind, timeout = 4000) {
  const fn = { A: () => dns.promises.resolve4(domain), AAAA: () => dns.promises.resolve6(domain), CNAME: () => dns.promises.resolveCname(domain), NS: () => dns.promises.resolveNs(domain) }[kind];
  if (!fn) return { ok: false, code: 'EINVAL' };
  try { return { ok: true, values: await withTimeout(fn(), timeout) }; }
  catch (e) { return { ok: false, code: errCode(e), error: String(e.message || e).slice(0, 120) }; }
}

export function loadEnvFile(file) {
  let st;
  try { st = statSync(file); }
  catch (e) { return { exists: false, readable: false, mode: null, values: {}, error: errCode(e) }; }
  try {
    const txt = readFileSync(file, 'utf8').slice(0, 65536);
    const values = {};
    const allow = new Set(['DATA_DIR', 'PORT', 'HOST', 'TRUST_PROXY']);
    for (const raw of txt.split('\n')) {
      const line = raw.replace(/^\s*export\s+/, '').trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx < 1) continue;
      const key = line.slice(0, idx).trim();
      if (!allow.has(key)) continue;
      let val = line.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      values[key] = val;
    }
    return { exists: true, readable: true, mode: st.mode & 0o777, values };
  } catch (e) {
    return { exists: true, readable: false, mode: st.mode & 0o777, values: {}, error: errCode(e) };
  }
}

export function parseUfwAllowedPorts(text) {
  const allowed = new Set();
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line || /^(status:|default:|logging:|to\s+|--|new profiles)/i.test(line)) continue;
    if (/\bALLOW\s+OUT\b/i.test(line)) continue;
    if (/^OpenSSH(?:\s*\(v6\))?\s+ALLOW\b/i.test(line)) { allowed.add(22); continue; }
    const m = line.match(/^([\d,]+)(?:\/(tcp|udp))?(?:\s*\(v6\))?\s+ALLOW(?:\s+IN)?(?:\s|$)/i);
    if (!m) continue;
    if (m[2] && m[2].toLowerCase() !== 'tcp') continue;
    for (const p of m[1].split(',')) {
      const n = Number(p);
      if (Number.isInteger(n) && n > 0 && n < 65536) allowed.add(n);
    }
  }
  return [...allowed].sort((a, b) => a - b);
}

function localTarget(ctx) {
  const h = ctx.envInfo && ctx.envInfo.values && ctx.envInfo.values.HOST;
  if (!h || h === '0.0.0.0' || h === '::' || h === '::0' || h === 'localhost') return '127.0.0.1';
  if (h === '[::1]') return '::1';
  if (/^[A-Za-z0-9.:_-]+$/.test(h)) return h;
  return '127.0.0.1';
}

// ------------------------------ بررسی‌ها (به ترتیب لایه‌ها) ------------------------------

const R = (status, summary, details = '', fix = '') => ({ status, summary, details, fix });

async function systemdInfo(service) {
  const active = await runCmd('systemctl', ['is-active', service], { timeout: 3000 });
  if (active.missing) return { available: false };
  const show = await runCmd('systemctl', ['show', service, '--property=LoadState,ActiveState,SubState,UnitFileState,MainPID,ExecMainStatus,FragmentPath', '--no-pager'], { timeout: 3000 });
  const props = {};
  for (const line of (show.stdout || '').split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) props[line.slice(0, i)] = line.slice(i + 1);
  }
  return { available: true, active: outText(active) || 'unknown', activeOk: active.ok, props };
}

const CHECKS = [
  {
    id: 'sys.info', layer: 'system', title: 'اطلاعات پایه سیستم', scope: 'server',
    async run(ctx) {
      let osName = `${os.type()} ${os.release()}`;
      try {
        const rel = readFileSync('/etc/os-release', 'utf8');
        const m = rel.match(/^PRETTY_NAME=["']?(.+?)["']?$/m);
        if (m) osName = m[1];
      } catch { /* ignore */ }
      const parts = process.versions.node.split('.').map(Number);
      const nodeOk = parts[0] > 22 || (parts[0] === 22 && parts[1] >= 24);
      const uid = typeof process.getuid === 'function' ? process.getuid() : -1;
      const status = !nodeOk ? 'fail' : (uid !== 0 ? 'warn' : 'ok');
      const summary = !nodeOk
        ? `نسخه Node.js (${process.version}) قدیمی‌تر از 22.24 است`
        : (uid !== 0 ? 'سیستم پایه سالم است؛ برای بررسی کامل‌تر با sudo اجرا کنید' : 'اطلاعات پایه سیستم سالم است');
      const details = [
        `سیستم‌عامل: ${osName}`, `معماری: ${os.arch()}`, `میزبان: ${os.hostname()}`,
        `Node.js: ${process.version}`, `کاربر اجراکننده: ${os.userInfo().username} (uid ${uid})`,
        `مدت روشن بودن: ${(os.uptime() / 3600).toFixed(1)} ساعت`, `زمان سرور: ${new Date().toISOString()}`,
      ].join('\n');
      const fix = !nodeOk ? 'Node.js 22.24 یا بالاتر را نصب کنید.' : (uid !== 0 ? 'برای دیدن همه بررسی‌ها: sudo node tools/doctor.mjs' : '');
      return R(status, summary, details, fix);
    },
  },
  {
    id: 'sys.disk', layer: 'system', title: 'فضای دیسک و پوشه داده', scope: 'server',
    async run(ctx) {
      const target = existsSync(ctx.cfg.dataDir) ? ctx.cfg.dataDir : (existsSync('/') ? '/' : ctx.cfg.appDir);
      let st;
      try { st = statfsSync(target); }
      catch { return R('skip', 'بررسی فضای دیسک در این سیستم پشتیبانی نشد'); }
      const total = st.blocks * st.bsize, free = st.bavail * st.bsize;
      const pct = total ? (free / total) * 100 : 0, gb = free / 1024 ** 3;
      let status = 'ok', summary = 'فضای دیسک کافی است';
      if (pct < 3 || gb < 0.2) { status = 'fail'; summary = 'فضای دیسک تقریباً تمام شده است'; }
      else if (pct < 10 || gb < 1) { status = 'warn'; summary = 'فضای دیسک کم است'; }
      const dataExists = existsSync(ctx.cfg.dataDir);
      const details = [
        `مسیر بررسی: ${target}`,
        `کل: ${(total / 1024 ** 3).toFixed(2)} گیگابایت`,
        `آزاد: ${gb.toFixed(2)} گیگابایت (${pct.toFixed(1)}٪)`,
        `پوشه داده: ${ctx.cfg.dataDir}${dataExists ? '' : ' (وجود ندارد!)'}`,
      ].join('\n');
      const fix = status === 'ok' ? '' : 'فایل‌های غیرضروری/لاگ‌های قدیمی را پاک یا دیسک را بزرگ‌تر کنید. فایل‌های دیتابیس را دستی حذف نکنید.';
      return R(status, summary, details, fix);
    },
  },
  {
    id: 'net.interfaces', layer: 'network', title: 'آی‌پی‌های کارت شبکه سرور', scope: 'server',
    async run(ctx) {
      const all = [];
      for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
        for (const a of addrs || []) if (!a.internal) all.push({ name, address: a.address, family: String(a.family), netmask: a.netmask });
      }
      const v4 = all.filter((a) => a.family === 'IPv4' || a.family === '4').map((a) => a.address);
      const cls = classifyInterfaces({ addresses: v4, newIp: ctx.cfg.newIp, oldIp: ctx.cfg.oldIp });
      const lines = all.length ? all.map((a) => `${a.name}: ${a.address}${a.family === 'IPv4' || a.family === '4' ? ' / ' + a.netmask : ''}`) : ['(هیچ آدرس غیرلوکالی روی کارت شبکه دیده نمی‌شود)'];
      let status = cls.level, summary = '';
      if (cls.kind === 'ok') summary = `آی‌پی جدید ${ctx.cfg.newIp} روی کارت شبکه سرور فعال است`;
      else if (cls.kind === 'both') summary = `آی‌پی جدید فعال است، ولی آی‌پی قدیم ${ctx.cfg.oldIp} هم هنوز روی کارت شبکه مانده است`;
      else if (cls.kind === 'old') summary = `فقط آی‌پی قدیم ${ctx.cfg.oldIp} روی کارت شبکه است؛ آی‌پی جدید ${ctx.cfg.newIp} تنظیم نشده`;
      else summary = `نه آی‌پی جدید ${ctx.cfg.newIp} و نه قدیم ${ctx.cfg.oldIp} روی کارت شبکه دیده نمی‌شود`;
      const fix = cls.kind === 'ok' ? '' : [
        'ip -br addr', 'ip route',
        `# طبق راهنمای پارس‌پک، آی‌پی جدید ${ctx.cfg.newIp} را روی اینترفیس اصلی تنظیم کنید (netplan یا nmcli).`,
        '# قبل از تغییر فایل netplan کپی بگیرید و با netplan try تست کنید تا در صورت قطعی خودکار برگردد.',
        '# اگر مطمئن نیستید کدام اینترفیس/گیت‌وی/نت‌ماسک درست است، خروجی دو دستور بالا را برای پشتیبانی پارس‌پک بفرستید.',
        '# تا وقتی IP جدید روی کارت شبکه نیامده، SSH و وب از بیرون کار نمی‌کند.',
      ].join('\n');
      return R(status, summary, `آی‌پی‌های مورد انتظار: قدیم ${ctx.cfg.oldIp} / جدید ${ctx.cfg.newIp}\n` + lines.join('\n'), fix);
    },
  },
  {
    id: 'net.route', layer: 'network', title: 'مسیر پیش‌فرض شبکه (Gateway)', scope: 'server',
    async run() {
      const r = await runCmd('ip', ['route', 'show', 'default'], { timeout: 2500 });
      if (r.missing) return R('skip', 'دستور ip در دسترس نیست؛ مسیر شبکه دستی بررسی شود');
      const text = outText(r);
      if (r.ok && text) return R('ok', 'مسیر پیش‌فرض شبکه وجود دارد', text);
      return R('fail', 'مسیر پیش‌فرض شبکه پیدا نشد', text || 'خروجی خالی بود', 'ip route\n# اگر default via ندارد، تنظیمات شبکه سرور ناقص است؛ با پشتیبانی پارس‌پک هماهنگ کنید.');
    },
  },
  {
    id: 'net.public_ip', layer: 'network', title: 'آی‌پی خروجی اینترنت سرور', scope: 'server',
    async run(ctx) {
      const endpoints = ['https://api.ipify.org', 'https://ifconfig.me/ip', 'https://icanhazip.com'];
      const tried = [];
      let found = null;
      for (const url of endpoints) {
        const res = await fetchWithTimeout(url, { timeout: 3000, redirect: 'follow' });
        if (!res.ok) { tried.push(`${url} → ${res.error || 'HTTP ' + res.status}`); continue; }
        const ip = (res.body || '').trim();
        if (net.isIP(ip)) { found = { ip, url }; break; }
        tried.push(`${url} → پاسخ نامعتبر`);
      }
      if (!found) return R('info', 'آی‌پی خروجی اینترنت قابل تشخیص نبود (ممکن است دسترسی به این سرویس‌ها محدود باشد)', tried.join('\n'));
      let status, summary;
      if (found.ip === ctx.cfg.newIp) { status = 'ok'; summary = `خروجی اینترنت سرور آی‌پی جدید ${found.ip} است`; }
      else if (found.ip === ctx.cfg.oldIp) { status = 'fail'; summary = `خروجی اینترنت سرور هنوز آی‌پی قدیم ${found.ip} است`; }
      else { status = 'warn'; summary = `خروجی اینترنت سرور ${found.ip} است (نه قدیم و نه جدید)`; }
      return R(status, summary, `آی‌پی خروجی: ${found.ip}\nمنبع: ${found.url}`, status === 'ok' ? '' : 'تنظیمات شبکه سرور/NAT را بررسی کنید؛ در صورت نیاز با پشتیبانی پارس‌پک هماهنگ کنید.');
    },
  },
  {
    id: 'svc.pharmacy', layer: 'service', title: 'سرویس systemd اپ (pharmacy)', scope: 'server',
    async run(ctx) {
      const info = await systemdInfo(ctx.cfg.service);
      if (!info.available) return R('skip', 'systemd در این سیستم در دسترس نیست');
      const p = info.props || {};
      const details = Object.entries(p).map(([k, v]) => `${k}=${v}`).join('\n') || `وضعیت: ${info.active}`;
      if (p.LoadState === 'not-found') return R('fail', `سرویس ${ctx.cfg.service} روی این سرور پیدا نشد`, details, `# سرویس نصب/فعال نشده است؛ اسکریپت نصب را بررسی کنید:\nbash deploy/install.sh`);
      if (info.activeOk) return R('ok', `سرویس ${ctx.cfg.service} فعال است`, details);
      return R('fail', `سرویس ${ctx.cfg.service} فعال نیست (وضعیت: ${info.active})`, details, [
        `systemctl status ${ctx.cfg.service} --no-pager -l`,
        `journalctl -u ${ctx.cfg.service} -n 80 --no-pager`,
        `# بعد از دیدن علت خطا:`,
        `systemctl restart ${ctx.cfg.service}`,
      ].join('\n'));
    },
  },
  {
    id: 'svc.port_app', layer: 'service', title: 'پورت داخلی اپ (محلی)', scope: 'server',
    async run(ctx) {
      const host = localTarget(ctx);
      const port = ctx.cfg.appPort;
      const t = await tcpOpen(host, port, 1800);
      const ss = await runCmd('ss', ['-ltnp'], { timeout: 2500 });
      const lines = ss.ok ? ss.stdout.split('\n').filter((l) => l.includes(`:${port} `) || l.includes(`:${port}\t`) || new RegExp(`:${port}(\\s|$)`).test(l)).slice(0, 6) : [];
      const details = [
        `آدرس بررسی: ${host}:${port}`,
        `نتیجه اتصال: ${t.open ? 'باز' : 'بسته/بدون پاسخ'} (${t.ms} میلی‌ثانیه)`,
        lines.length ? 'شنود پورت:\n' + lines.join('\n') : (ss.missing ? 'دستور ss نصب نیست' : 'خطی برای این پورت در ss دیده نشد'),
      ].join('\n');
      if (t.open) return R('ok', `پورت ${port} روی ${host} باز است`, details);
      return R('fail', `پورت ${port} محلی باز نیست (اپ گوش نمی‌دهد یا روی آدرس دیگری است)`, details, [
        `curl -i http://${host}:${port}/healthz`,
        `journalctl -u ${ctx.cfg.service} -n 80 --no-pager`,
        `grep -E '^(PORT|HOST)=' ${ctx.cfg.envFile}`,
        `systemctl restart ${ctx.cfg.service}`,
      ].join('\n'));
    },
  },
  {
    id: 'svc.caddy', layer: 'service', title: 'سرویس Caddy (HTTPS)', scope: 'server',
    async run(ctx) {
      const info = await systemdInfo(ctx.cfg.proxyService);
      if (!info.available) return R('skip', 'systemd در این سیستم در دسترس نیست');
      const p = info.props || {};
      const details = Object.entries(p).map(([k, v]) => `${k}=${v}`).join('\n') || `وضعیت: ${info.active}`;
      if (p.LoadState === 'not-found') return R('fail', `سرویس ${ctx.cfg.proxyService} پیدا نشد (HTTPS نصب نشده؟)`, details, 'bash deploy/enable-https.sh <دامنه> --caddy <مسیر فایل caddy>');
      if (info.activeOk) return R('ok', `سرویس ${ctx.cfg.proxyService} فعال است`, details);
      return R('fail', `سرویس ${ctx.cfg.proxyService} فعال نیست (وضعیت: ${info.active})`, details, [
        `systemctl status ${ctx.cfg.proxyService} --no-pager -l`,
        `journalctl -u ${ctx.cfg.proxyService} -n 80 --no-pager`,
        `${ctx.cfg.caddyBin} validate --config ${ctx.cfg.caddyfile}`,
        `systemctl restart ${ctx.cfg.proxyService}`,
      ].join('\n'));
    },
  },
  {
    id: 'svc.proxy_ports', layer: 'service', title: 'پورت‌های 80 و 443 (Caddy) محلی', scope: 'server',
    async run(ctx) {
      const ports = [80, 443];
      const results = await Promise.all(ports.map((p) => tcpOpen('127.0.0.1', p, 1500)));
      const details = ports.map((p, i) => `پورت ${p}: ${results[i].open ? 'باز' : 'بسته'}`).join('\n');
      if (results.every((r) => r.open)) return R('ok', 'پورت‌های 80 و 443 روی سرور باز هستند', details);
      const closed = ports.filter((p, i) => !results[i].open);
      const ps = ctx.cfg.proxyService;
      return R('fail', `پورت ${closed.join(' و ')} محلی باز نیست (Caddy گوش نمی‌دهد)`, details, [
        `systemctl status ${ps} --no-pager -l`,
        `journalctl -u ${ps} -n 80 --no-pager`,
        'ss -ltnp | grep -E ":80 |:443 "',
        `systemctl restart ${ps}`,
      ].join('\n'));
    },
  },
  {
    id: 'app.health', layer: 'app', title: 'سلامت اپ (/healthz محلی)', scope: 'server',
    async run(ctx) {
      const host = localTarget(ctx);
      const port = ctx.cfg.appPort;
      const r = await localGet('http', host, port, '/healthz', { timeout: 3000, headers: { host } });
      const body = (r.body || '').trim();
      const details = [
        `آدرس: http://${host}:${port}/healthz`,
        `نتیجه: ${r.ok ? 'HTTP ' + r.status : 'خطا: ' + r.error}`,
        `بدنه: ${body.slice(0, 200) || '(خالی)'}`,
      ].join('\n');
      if (r.ok && r.status === 200 && body === 'ok') return R('ok', 'اپ روی سرور سالم است و /healthz جواب ok می‌دهد', details);
      return R('fail', 'اپ روی سرور به /healthz جواب درست نمی‌دهد', details, [
        `curl -i http://${host}:${port}/healthz`,
        `journalctl -u ${ctx.cfg.service} -n 80 --no-pager`,
        `systemctl restart ${ctx.cfg.service}`,
      ].join('\n'));
    },
  },
  {
    id: 'app.web', layer: 'app', title: 'فایل‌های وب‌اپ و صفحه اصلی', scope: 'server',
    async run(ctx) {
      const files = ['server/index.js', 'public/index.html', 'public/core.js', 'public/sw.js', 'public/fin/index.html', 'public/manifest.webmanifest'];
      const rows = [], missing = [];
      for (const rel of files) {
        const full = join(ctx.cfg.appDir, rel);
        try { const st = statSync(full); rows.push(`${rel}: ${st.size} بایت`); }
        catch { rows.push(`${rel}: پیدا نشد`); missing.push(rel); }
      }
      const host = localTarget(ctx);
      const port = ctx.cfg.appPort;
      const r = await localGet('http', host, port, '/', { timeout: 3000, headers: { host } });
      const ct = r.ok ? String(r.headers['content-type'] || '') : '';
      const htmlOk = r.ok && r.status === 200 && ct.includes('text/html') && /id=["']app["']/.test(r.body || '');
      const httpDetail = `HTTP /: ${r.ok ? `کد ${r.status}، نوع ${ct || 'نامشخص'}` : 'خطا ' + r.error}`;
      const details = [`پوشه اپ: ${ctx.cfg.appDir}`, ...rows, httpDetail, `شروع صفحه: ${(r.body || '').slice(0, 100).replace(/\s+/g, ' ')}`].join('\n');
      if (!missing.length && htmlOk) return R('ok', 'فایل‌های وب‌اپ موجودند و صفحه اصلی سرو می‌شود', details);
      return R('fail', missing.length ? `فایل(های) وب‌اپ پیدا نشد: ${missing.join('، ')}` : 'صفحه اصلی وب‌اپ از اپ محلی درست سرو نمی‌شود', details, [
        `# مسیر اپ را بررسی کنید (پیش‌فرض /opt/pharmacy-merged):`,
        `ls -la ${ctx.cfg.appDir}/public`,
        `journalctl -u ${ctx.cfg.service} -n 80 --no-pager`,
        '# اگر فایل‌ها ناقص هستند، بسته اپ را دوباره با deploy/install.sh مستقر کنید.',
      ].join('\n'));
    },
  },
  {
    id: 'app.db', layer: 'app', title: 'فایل‌های دیتابیس', scope: 'server',
    async run(ctx) {
      const dir = ctx.cfg.dataDir;
      const rows = [];
      let status = 'ok', problems = [];
      if (!existsSync(dir)) {
        return R('fail', `پوشه داده ${dir} پیدا نشد`, `DATA_DIR=${dir}`, `مقدار DATA_DIR در ${ctx.cfg.envFile} و پوشه داده را بررسی کنید. فایل‌های دیتابیس را حذف یا جابه‌جا نکنید؛ در صورت نیاز از backups برگردانید.`);
      }
      for (const name of ['pharmacy.db', 'finance.db']) {
        const full = join(dir, name);
        try {
          const st = statSync(full);
          let rw = true;
          try { accessSync(full, fsConst.R_OK | fsConst.W_OK); } catch { rw = false; }
          rows.push(`${name}: ${st.size} بایت، قابل خواندن/نوشتن: ${rw ? 'بله' : 'خیر'}`);
          if (st.size === 0) { status = status === 'ok' ? 'warn' : status; problems.push(`${name} خالی است`); }
          if (!rw) {
            if (ctx.isRoot) { status = 'fail'; problems.push(`${name} قابل نوشتن نیست`); }
            else { status = status === 'ok' ? 'warn' : status; problems.push(`دسترسی نوشتن ${name} با کاربر فعلی قابل بررسی نیست (با sudo اجرا کنید)`); }
          }
        } catch {
          status = 'fail';
          problems.push(`${name} وجود ندارد`);
          rows.push(`${name}: پیدا نشد`);
        }
      }
      const backups = join(dir, 'backups');
      rows.push(`پوشه پشتیبان: ${existsSync(backups) ? 'وجود دارد' : 'وجود ندارد'}`);
      const details = [`پوشه داده: ${dir}`, ...rows].join('\n');
      if (status === 'ok') return R('ok', 'فایل‌های دیتابیس موجود و در دسترس هستند', details);
      return R(status, problems.join('؛ ') || 'وضعیت دیتابیس نیاز به بررسی دارد', details, [
        `ls -la ${dir}`,
        `grep -E "^DATA_DIR=" ${ctx.cfg.envFile}`,
        `journalctl -u ${ctx.cfg.service} -n 80 --no-pager`,
        '# اگر داده گم شده، بدون حذف فایل‌ها با پشتیبان/پشتیبانی هماهنگ کنید.',
      ].join('\n'));
    },
  },
  {
    id: 'app.env', layer: 'app', title: 'فایل تنظیمات اپ (فقط کلیدهای غیرحساس)', scope: 'server',
    async run(ctx) {
      const info = ctx.envInfo;
      if (!info || !info.exists) return R('warn', `فایل تنظیمات ${ctx.cfg.envFile} پیدا نشد`, `مسیر: ${ctx.cfg.envFile}`, `# فایل تنظیمات در نصب استاندارد باید وجود داشته باشد:\ncat ${ctx.cfg.envFile}\n# یا install.sh را دوباره اجرا کنید (داده‌ها پاک نمی‌شود).`);
      if (!info.readable) return R('warn', 'فایل تنظیمات خوانده نشد (برای خواندن با sudo اجرا کنید)', `مسیر: ${ctx.cfg.envFile}\nخطا: ${info.error}`, 'sudo node tools/doctor.mjs');
      const v = info.values;
      const details = [
        `مسیر: ${ctx.cfg.envFile}`,
        `PORT=${v.PORT || '(پیش‌فرض 3000)'}`,
        `HOST=${v.HOST || '(پیش‌فرض 127.0.0.1)'}`,
        `TRUST_PROXY=${v.TRUST_PROXY || '(پیش‌فرض 0)'}`,
        `DATA_DIR=${v.DATA_DIR || '(پیش‌فرض)'}`,
        `سطح دسترسی فایل: ${info.mode == null ? 'نامشخص' : info.mode.toString(8)}`,
        '(سایر کلیدها عمداً نمایش داده نمی‌شوند)',
      ].join('\n');
      const open = info.mode != null && (info.mode & 0o077) !== 0;
      if (open) return R('warn', 'فایل تنظیمات برای کاربران دیگر قابل خواندن است', details, `chmod 600 ${ctx.cfg.envFile}\nchown root:root ${ctx.cfg.envFile}`);
      return R('ok', 'فایل تنظیمات خوانده شد', details);
    },
  },
  {
    id: 'proxy.config', layer: 'proxy', title: 'تنظیمات Caddy (Caddyfile)', scope: 'server',
    async run(ctx) {
      let text;
      try { text = readFileSync(ctx.cfg.caddyfile, 'utf8'); }
      catch (e) { return R('fail', `فایل Caddyfile پیدا/خوانده نشد: ${ctx.cfg.caddyfile}`, errCode(e), 'bash deploy/enable-https.sh <دامنه> --caddy <مسیر caddy>'); }
      const domainRe = new RegExp(`(^|[\\s,])${ctx.cfg.domain.replace(/\./g, '\\.')}(\\s|,|\\{)`);
      const hasDomain = text.split('\n').some((l) => !l.trim().startsWith('#') && domainRe.test(l));
      const proxyLines = text.split('\n')
        .filter((l) => !l.trim().startsWith('#') && /reverse_proxy/.test(l))
        .map((l) => l.trim().replace(/\s+#.*$/, ''));
      const portOk = proxyLines.some((l) => new RegExp(`(?:127\\.0\\.0\\.1|localhost|\\[::1\\]):${ctx.cfg.appPort}(\\s|$)`).test(l));
      let validateText = '', validateOk = null;
      let bin = ctx.cfg.caddyBin;
      let vr = await runCmd(bin, ['validate', '--config', ctx.cfg.caddyfile], { timeout: 5000 });
      if (vr.missing) {
        bin = 'caddy';
        vr = await runCmd(bin, ['validate', '--config', ctx.cfg.caddyfile], { timeout: 5000 });
      }
      if (!vr.missing) { validateOk = vr.ok; validateText = outText(vr).slice(-1200); }
      let status = 'ok', summary = 'تنظیمات Caddy معتبر به نظر می‌رسد';
      if (!hasDomain) { status = 'fail'; summary = `نام دامنه ${ctx.cfg.domain} در Caddyfile پیدا نشد`; }
      else if (validateOk === false) { status = 'fail'; summary = 'اعتبارسنجی Caddyfile ناموفق بود'; }
      else if (!proxyLines.length) { status = 'fail'; summary = 'خط reverse_proxy در Caddyfile پیدا نشد'; }
      else if (!portOk) { status = 'warn'; summary = `reverse_proxy به پورت ${ctx.cfg.appPort} اشاره نمی‌کند؛ پورت اپ را بررسی کنید`; }
      const details = [
        `مسیر: ${ctx.cfg.caddyfile}`,
        `دامنه در فایل: ${hasDomain ? 'بله' : 'خیر'}`,
        `reverse_proxy: ${proxyLines.join(' | ') || '(پیدا نشد)'}`,
        `اعتبارسنجی: ${validateOk === null ? 'ابزار caddy پیدا نشد' : validateOk ? 'موفق' : 'ناموفق'}`,
        validateText ? `خروجی اعتبارسنجی:\n${validateText}` : '',
        'محتوای فایل (محرمانه‌ها حذف شده):',
        sanitizeText(redactConfigSecrets(text.slice(0, 2500))),
      ].filter(Boolean).join('\n');
      const fix = status === 'ok' ? '' : [
        '# نمونه درست (اگر گواهی دستی دارید خط tls را نگه دارید):',
        `${ctx.cfg.domain} {`,
        '    encode gzip',
        `    reverse_proxy 127.0.0.1:${ctx.cfg.appPort}`,
        '}',
        `${ctx.cfg.caddyBin} validate --config ${ctx.cfg.caddyfile}`,
        'systemctl restart caddy',
      ].join('\n');
      return R(status, summary, details, fix);
    },
  },
  {
    id: 'proxy.local_https', layer: 'proxy', title: 'وب از مسیر Caddy روی خود سرور (HTTPS محلی)', scope: 'server',
    async run(ctx) {
      const h = await localGet('https', '127.0.0.1', 443, '/healthz', { timeout: 4000, servername: ctx.cfg.domain, headers: { host: ctx.cfg.domain } });
      const idx = await localGet('https', '127.0.0.1', 443, '/', { timeout: 4000, servername: ctx.cfg.domain, headers: { host: ctx.cfg.domain } });
      const hBody = (h.body || '').trim().slice(0, 100);
      const ok = h.ok && h.status === 200 && hBody === 'ok' && idx.ok && idx.status === 200 && String(idx.headers['content-type'] || '').includes('text/html');
      const details = [
        `https://${ctx.cfg.domain}/healthz → ${h.ok ? 'HTTP ' + h.status + '، بدنه: ' + hBody : 'خطا: ' + h.error}`,
        `https://${ctx.cfg.domain}/ → ${idx.ok ? 'HTTP ' + idx.status + '، نوع: ' + (idx.headers['content-type'] || 'نامشخص') : 'خطا: ' + idx.error}`,
      ].join('\n');
      if (ok) return R('ok', 'Caddy روی خود سرور درخواست HTTPS را به اپ می‌رساند', details);
      return R('fail', 'Caddy روی خود سرور جواب درست وب‌اپ را برنمی‌گرداند', details, [
        `journalctl -u ${ctx.cfg.proxyService} -n 80 --no-pager`,
        `journalctl -u ${ctx.cfg.service} -n 80 --no-pager`,
        `curl -vk --resolve ${ctx.cfg.domain}:443:127.0.0.1 https://${ctx.cfg.domain}/healthz`,
        `systemctl status ${ctx.cfg.proxyService} ${ctx.cfg.service} --no-pager`,
      ].join('\n'));
    },
  },
  {
    id: 'tls.local', layer: 'proxy', title: 'گواهی HTTPS محلی Caddy', scope: 'server',
    async run(ctx) {
      const r = await tlsCert({ host: '127.0.0.1', port: 443, servername: ctx.cfg.domain, rejectUnauthorized: false, timeout: 4500 });
      if (!r.ok) return R('fail', 'اتصال TLS محلی به Caddy برقرار نشد', r.error, 'systemctl status caddy --no-pager\njournalctl -u caddy -n 80 --no-pager');
      const c = describeCert(r.cert);
      if (!c) return R('fail', 'گواهی TLS از Caddy دریافت نشد', 'پاسخ Caddy گواهی معتبری نداشت', 'journalctl -u caddy -n 80 --no-pager');
      const covers = certCoversDomain(r.cert, ctx.cfg.domain);
      const reasons = [];
      if (!covers) reasons.push('نام دامنه در گواهی نیست');
      if (c.daysLeft <= 0) reasons.push('گواهی منقضی شده است');
      else if (c.daysLeft < 30) reasons.push('کمتر از ۳۰ روز تا پایان گواهی مانده');
      if (c.notYetValid) reasons.push('هنوز تاریخ شروع اعتبار گواهی نرسیده است');
      if (c.selfSigned) reasons.push('گواهی خودامضا است');
      let status = 'ok';
      if (!covers || c.daysLeft <= 0 || c.notYetValid || c.selfSigned) status = 'fail';
      else if (c.daysLeft < 30) status = 'warn';
      const details = [
        `صادرشده برای: ${c.subject}`, `صادرکننده: ${c.issuer}`,
        `اعتبار تا: ${c.validTo} (${c.daysLeft} روز مانده)`, `نام‌های گواهی: ${c.san || '(ندارد)'}`,
        `خودامضا: ${c.selfSigned ? 'بله' : 'خیر'}`,
      ].join('\n');
      return R(status, status === 'ok' ? `گواهی محلی Caddy معتبر است (${c.daysLeft} روز اعتبار)` : reasons.join('؛ '), details,
        status === 'ok' ? '' : 'bash deploy/check-https.sh ' + ctx.cfg.domain + '\n# اگر گواهی منقضی/نامعتبر است، گواهی را تمدید و Caddy را ری‌استارت کنید.\njournalctl -u caddy -n 80 --no-pager');
    },
  },
  {
    id: 'firewall.ufw', layer: 'security', title: 'فایروال داخلی (ufw)', scope: 'server',
    async run(ctx) {
      const r = await runCmd('ufw', ['status'], { timeout: 2500 });
      if (r.missing) return R('skip', 'ufw نصب نیست؛ فایروال پنل پارس‌پک را دستی بررسی کنید', '', 'در پنل پارس‌پک پورت‌های 22، 80 و 443 باید باز باشند.');
      const text = outText(r);
      if (!r.ok && /permission|root/i.test(text + ' ' + r.error)) return R('skip', 'وضعیت فایروال بدون root خوانده نشد', sanitizeText(text || r.error), 'sudo node tools/doctor.mjs');
      if (!r.ok) return R('skip', 'خروجی ufw قابل خواندن نبود', sanitizeText((text || r.error).slice(0, 1500)), 'ufw status\n# در پنل پارس‌پک پورت‌های 22، 80 و 443 باید باز باشند.');
      if (!/Status:\s*active/i.test(text)) return R('info', 'ufw غیرفعال است؛ فایروال پنل پارس‌پک را دستی بررسی کنید', sanitizeText(text.slice(0, 1500)), 'در پنل پارس‌پک پورت‌های 22، 80 و 443 باید باز باشند.');
      const allowed = new Set(parseUfwAllowedPorts(text));
      const missing = [22, 80, 443].filter((p) => !allowed.has(p));
      if (!missing.length) return R('ok', 'فایروال داخلی باز است و پورت‌های 22، 80 و 443 مجاز هستند', sanitizeText(text.slice(0, 1500)));
      const status = missing.some((p) => p !== 22) ? 'fail' : 'warn';
      const fix = [
        ...missing.map((p) => `ufw allow ${p}/tcp`),
        '# همچنین در پنل پارس‌پک (فایروال/گروه امنیتی) پورت‌های 22، 80 و 443 باز باشند.',
        'ufw status verbose',
      ].join('\n');
      return R(status, `پورت(های) ${missing.join('، ')} در فایروال داخلی مجاز نیستند`, sanitizeText(text.slice(0, 1500)), fix);
    },
  },
  {
    id: 'logs.app', layer: 'logs', title: 'آخرین لاگ‌های سرویس اپ', scope: 'server',
    async run(ctx) {
      const r = await runCmd('journalctl', ['-u', ctx.cfg.service, '-n', '80', '--no-pager', '-o', 'short-iso'], { timeout: 4000 });
      if (r.missing) return R('skip', 'journalctl در دسترس نیست');
      const text = outText(r);
      if (!r.ok && !text) return R('skip', 'لاگ‌ها خوانده نشد (با sudo اجرا کنید)', sanitizeText(r.error), 'sudo node tools/doctor.mjs');
      const lines = text.split('\n').filter(Boolean);
      if (!lines.length) return R('info', 'لاگی برای این سرویس ثبت نشده است');
      const bad = lines.filter((l) => /(error|exception|fatal|EADDRINUSE|EACCES|SQLITE|panic|failed to|unhandled)/i.test(l));
      return R(bad.length ? 'warn' : 'ok',
        bad.length ? `در لاگ‌های اخیر اپ ${bad.length} خط مشکوک دیده می‌شود` : 'لاگ‌های اخیر اپ بدون خطای واضح است',
        sanitizeText(lines.slice(-25).join('\n')), bad.length ? `journalctl -u ${ctx.cfg.service} -n 100 --no-pager` : '');
    },
  },
  {
    id: 'logs.caddy', layer: 'logs', title: 'آخرین لاگ‌های Caddy', scope: 'server',
    async run(ctx) {
      const r = await runCmd('journalctl', ['-u', ctx.cfg.proxyService, '-n', '80', '--no-pager', '-o', 'short-iso'], { timeout: 4000 });
      if (r.missing) return R('skip', 'journalctl در دسترس نیست');
      const text = outText(r);
      if (!r.ok && !text) return R('skip', 'لاگ‌های Caddy خوانده نشد (با sudo اجرا کنید)', sanitizeText(r.error), 'sudo node tools/doctor.mjs');
      const lines = text.split('\n').filter(Boolean);
      if (!lines.length) return R('info', 'لاگی برای Caddy ثبت نشده است');
      const bad = lines.filter((l) => /(error|fail|obtain|acme|certificate|panic)/i.test(l));
      return R(bad.length ? 'warn' : 'ok',
        bad.length ? `در لاگ‌های اخیر Caddy ${bad.length} خط مشکوک دیده می‌شود` : 'لاگ‌های اخیر Caddy بدون خطای واضح است',
        sanitizeText(lines.slice(-25).join('\n')), bad.length ? `journalctl -u ${ctx.cfg.proxyService} -n 100 --no-pager` : '');
    },
  },
  {
    id: 'dns.a', layer: 'dns', title: 'رکوردهای DNS دامنه', scope: 'external',
    async run(ctx) {
      const d = ctx.cfg.domain;
      const [a, aaaa, cname, ns, www] = await Promise.all([
        dnsQuery(d, 'A'), dnsQuery(d, 'AAAA'), dnsQuery(d, 'CNAME'), dnsQuery(d, 'NS'), dnsQuery('www.' + d, 'A'),
      ]);
      const detailLines = [
        `دامنه: ${d}`,
        `A: ${a.ok ? a.values.join(', ') : 'خطا (' + (a.code || '?') + ')'}`,
        `AAAA: ${aaaa.ok ? aaaa.values.join(', ') : (aaaa.code === 'ENODATA' || aaaa.code === 'ENOTFOUND' ? '(ندارد)' : 'خطا ' + aaaa.code)}`,
        `CNAME: ${cname.ok ? cname.values.join(', ') : '(ندارد/خطا ' + cname.code + ')'}`,
        `NS: ${ns.ok ? ns.values.join(', ') : 'خطا (' + ns.code + ')'}`,
        `www A: ${www.ok ? www.values.join(', ') : '(ندارد/خطا ' + www.code + ')'}`,
      ];
      if (!a.ok) return R('fail', `DNS برای ${d} جواب نمی‌دهد`, detailLines.join('\n'), [
        `dig +short A ${d}`,
        '# اتصال DNS سرور را بررسی کنید و در پنل ایران‌سرور وضعیت دامنه/رکورد A را ببینید.',
      ].join('\n'));
      const cls = classifyDns({ a: a.values, newIp: ctx.cfg.newIp, oldIp: ctx.cfg.oldIp });
      let summary, fix = '';
      if (cls.kind === 'none') summary = `رکورد A برای ${d} خالی است`;
      else if (cls.kind === 'new') summary = `${d} به آی‌پی جدید ${ctx.cfg.newIp} اشاره می‌کند`;
      else if (cls.kind === 'both') {
        summary = `${d} هم به آی‌پی جدید ${ctx.cfg.newIp} و هم به آی‌پی قدیم ${ctx.cfg.oldIp} اشاره می‌کند؛ رکورد قدیمی باید حذف شود`;
        fix = [
          `# رکورد A قدیمی (${ctx.cfg.oldIp}) هنوز کنار رکورد جدید هست و بعضی کاربران/دستگاه‌ها ممکن است هنوز به سرور خاموش بروند.`,
          `# در پنل ایران‌سرور (بخش DNS/CDN دامنه ${d}) رکورد A قدیمی را حذف کنید تا فقط ${ctx.cfg.newIp} بماند.`,
          `# اگر CDN روشن است، مبدأ (Origin) را روی ${ctx.cfg.newIp} بگذارید و کش را پاک کنید.`,
          `dig +short A ${d}`,
        ].join('\n');
      }
      else if (cls.kind === 'old') {
        summary = `${d} هنوز به آی‌پی قدیم ${ctx.cfg.oldIp} اشاره می‌کند`;
        fix = [
          `# در پنل ایران‌سرور، بخش DNS/CDN دامنه ${d}:`,
          `# ۱) اگر CDN روشن است: آی‌پی مبدأ (Origin) را از ${ctx.cfg.oldIp} به ${ctx.cfg.newIp} تغییر دهید و کش CDN را پاک کنید.`,
          `# ۲) اگر فقط DNS است: رکورد A نام ${d} (و www در صورت وجود) را به ${ctx.cfg.newIp} تغییر دهید.`,
          `# ۳) بعد از چند دقیقه: dig +short A ${d}`,
        ].join('\n');
      } else {
        summary = `${d} به آی‌پی دیگری (${cls.ips.join(', ')}) اشاره می‌کند، نه ${ctx.cfg.newIp}`;
        fix = [
          `# دامنه به ${cls.ips.join(', ')} اشاره می‌کند (احتمالاً CDN ایران‌سرور یا رکورد قدیمی).`,
          '# در پنل ایران‌سرور:',
          `# - اگر CDN/CDN-Proxy فعال است، مبدأ (Origin) را روی ${ctx.cfg.newIp} تنظیم و کش را پاک کنید.`,
          `# - اگر رکورد A/CNAME قدیمی است، آن را به ${ctx.cfg.newIp} اصلاح کنید.`,
          `dig +short A ${d}`,
        ].join('\n');
      }
      const status = cls.level === 'ok' ? 'ok' : cls.level;
      return R(status, summary, detailLines.join('\n'), fix);
    },
  },
  {
    id: 'remote.tcp', layer: 'public', title: 'دسترسی پورت‌ها از بیرون (IP جدید و قدیم)', scope: 'external',
    async run(ctx) {
      const ports = [22, 80, 443];
      const targets = [{ label: 'جدید', ip: ctx.cfg.newIp, key: 'new' }, { label: 'قدیم', ip: ctx.cfg.oldIp, key: 'old' }];
      const results = await Promise.all(targets.flatMap((t) => ports.map(async (p) => ({ ...t, port: p, ...(await tcpOpen(t.ip, p, 3500)) }))));
      const fmt = (key) => {
        const t = targets.find((x) => x.key === key);
        return `آی‌پی ${t.label} (${t.ip}): ` + ports.map((p) => `${p}:${results.find((r) => r.key === key && r.port === p).open ? 'باز' : 'بسته'}`).join('، ');
      };
      const openNew = (p) => results.find((r) => r.key === 'new' && r.port === p).open;
      const webOk = openNew(80) && openNew(443), sshOk = openNew(22);
      const details = [
        fmt('new'), fmt('old'),
        ctx.mode === 'server' ? 'نکته: این تست از روی خود سرور انجام شده؛ اگر سرور NAT loopback ندارد ممکن است نتیجه منفی باشد. برای تست واقعی از بیرون، روی مک با --remote اجرا کنید.' : 'این تست از محل اجرای ابزار (بیرون سرور) انجام شده است.',
      ].join('\n');
      const fix = [
        '# روی سرور (از طریق VNC):',
        'ip -br addr',
        'systemctl status caddy --no-pager',
        'ufw status',
        '# در پنل پارس‌پک: مطمئن شوید IP جدید به VM متصل است و پورت‌های 22، 80 و 443 در فایروال پنل باز هستند.',
      ].join('\n');
      if (webOk && sshOk) return R('ok', 'پورت‌های 22، 80 و 443 روی آی‌پی جدید از بیرون باز هستند', details);
      if (webOk && !sshOk) return R('warn', 'وب روی آی‌پی جدید باز است، ولی پورت SSH (22) باز نیست', details, fix);
      return R('fail', 'پورت‌های 80/443 روی آی‌پی جدید از بیرون باز نیستند', details, fix);
    },
  },
  {
    id: 'remote.http', layer: 'public', title: 'اتصال HTTP دامنه (پورت 80)', scope: 'external',
    async run(ctx) {
      const url = `http://${ctx.cfg.domain}/healthz`;
      const r = await fetchWithTimeout(url, { timeout: 6000, redirect: 'manual' });
      if (!r.ok) return R('fail', `اتصال HTTP به ${url} برقرار نشد`, r.error, `dig +short A ${ctx.cfg.domain}\n# ابتدا لایه‌های IP سرور، DNS و پورت/فایروال را بررسی کنید.`);
      const loc = r.headers.get('location') || '';
      const status = [301, 302, 307, 308].includes(r.status) && /^https:\/\//i.test(loc);
      if (status) return R('ok', 'HTTP دامنه برقرار است و به HTTPS هدایت می‌شود', `کد: ${r.status}\nمقصد: ${loc}`);
      if (r.status === 200) return R('ok', 'HTTP دامنه پاسخ می‌دهد', `کد: ${r.status}\nبدنه: ${(r.body || '').trim().slice(0, 120)}`);
      return R('warn', `پاسخ غیرمنتظره HTTP (کد ${r.status})`, `کد: ${r.status}\nمقصد: ${loc || '(ندارد)'}\nبدنه: ${(r.body || '').trim().slice(0, 160)}`);
    },
  },
  {
    id: 'remote.https_health', layer: 'public', title: 'سلامت وب‌اپ از بیرون (https /healthz)', scope: 'external',
    async run(ctx) {
      const url = `https://${ctx.cfg.domain}/healthz`;
      const r = await fetchWithTimeout(url, { timeout: 7000, redirect: 'follow' });
      if (r.ok && r.status === 200 && (r.body || '').trim() === 'ok') return R('ok', `وب‌اپ از بیرون سالم است و ${url} جواب ok می‌دهد`, `کد: ${r.status}`);
      let summary;
      if (r.status === 502 || r.status === 503) summary = `Caddy/پروکسی جواب می‌دهد ولی اپ در دسترس نیست (کد ${r.status})`;
      else if (r.status) summary = `وب‌اپ از بیرون کد ${r.status} می‌دهد`;
      else summary = 'وب‌اپ از بیرون جواب نمی‌دهد (اتصال برقرار نشد)';
      const details = r.ok ? `کد: ${r.status}\nبدنه: ${(r.body || '').trim().slice(0, 160)}` : `خطا: ${r.error}`;
      return R('fail', summary, details, [
        '# این بررسی آخرین حلقه زنجیره است. اول خطاهای لایه‌های بالاتر را رفع کنید:',
        '1) آی‌پی کارت شبکه سرور (بخش شبکه)',
        '2) DNS دامنه / مبدأ CDN (بخش DNS)',
        '3) پورت‌ها و فایروال (بخش سرویس‌ها / امنیت)',
        '4) سرویس pharmacy و Caddy (بخش سرویس‌ها / لاگ‌ها)',
      ].join('\n'));
    },
  },
  {
    id: 'remote.web_index', layer: 'public', title: 'صفحه اصلی وب‌اپ از بیرون', scope: 'external',
    async run(ctx) {
      const url = `https://${ctx.cfg.domain}/`;
      const r = await fetchWithTimeout(url, { timeout: 7000, redirect: 'follow' });
      const ct = r.ok ? (r.headers.get('content-type') || '') : '';
      const htmlOk = r.ok && r.status === 200 && ct.includes('text/html') && /<html|id=["']app["']/i.test(r.body || '');
      const details = r.ok
        ? `کد: ${r.status}\nنوع محتوا: ${ct || 'نامشخص'}\nحجم دریافتی: ${(r.body || '').length} بایت\nشروع صفحه: ${(r.body || '').slice(0, 120).replace(/\s+/g, ' ')}`
        : `خطا: ${r.error}`;
      if (htmlOk) return R('ok', 'صفحه اصلی وب‌اپ از بیرون سرو می‌شود', details);
      return R('fail', 'صفحه اصلی وب‌اپ از بیرون درست باز نمی‌شود', details, [
        '# اگر /healthz سالم است ولی صفحه اصلی نه، فایل‌های public/ و لاگ اپ را بررسی کنید.',
        `curl -I https://${ctx.cfg.domain}/`,
        'journalctl -u pharmacy -n 80 --no-pager',
      ].join('\n'));
    },
  },
  {
    id: 'remote.tls', layer: 'public', title: 'گواهی HTTPS دامنه از بیرون', scope: 'external',
    async run(ctx) {
      const r = await tlsCert({ host: ctx.cfg.domain, port: 443, servername: ctx.cfg.domain, rejectUnauthorized: false, timeout: 6500 });
      if (!r.ok) return R('fail', `اتصال TLS به ${ctx.cfg.domain}:443 برقرار نشد`, r.error, [
        `dig +short A ${ctx.cfg.domain}`,
        '# اگر DNS درست است، پورت 443/فایروال/Caddy را بررسی کنید.',
      ].join('\n'));
      const c = describeCert(r.cert);
      if (!c) return R('fail', 'گواهی TLS از سرور دریافت نشد', 'پاسخ سرور گواهی نداشت');
      const covers = certCoversDomain(r.cert, ctx.cfg.domain);
      const reasons = [];
      if (!covers) reasons.push('نام دامنه در گواهی نیست');
      if (c.daysLeft <= 0) reasons.push('گواهی منقضی شده است');
      else if (c.daysLeft < 30) reasons.push('کمتر از ۳۰ روز تا پایان گواهی مانده');
      if (c.notYetValid) reasons.push('هنوز تاریخ شروع اعتبار گواهی نرسیده است');
      if (c.selfSigned) reasons.push('گواهی خودامضا است');
      if (!r.authorized) reasons.push('مرورگر گواهی را معتبر نمی‌داند (' + (r.authorizationError || 'نامشخص') + ')');
      let status = 'ok';
      if (!covers || c.daysLeft <= 0 || c.notYetValid || c.selfSigned || !r.authorized) status = 'fail';
      else if (c.daysLeft < 30) status = 'warn';
      const details = [
        `صادرشده برای: ${c.subject}`, `صادرکننده: ${c.issuer}`,
        `اعتبار تا: ${c.validTo} (${c.daysLeft} روز مانده)`, `نام‌های گواهی: ${c.san || '(ندارد)'}`,
        `معتبر از دید سیستم: ${r.authorized ? 'بله' : 'خیر'}`,
        r.authorizationError ? `خطای اعتبارسنجی: ${r.authorizationError}` : '',
      ].filter(Boolean).join('\n');
      const fix = status === 'ok' ? '' : [
        `bash deploy/check-https.sh ${ctx.cfg.domain}`,
        '# اگر DNS/CDN درست است ولی گواهی اشکال دارد، گواهی را تمدید/اصلاح و Caddy را ری‌استارت کنید.',
        'journalctl -u caddy -n 80 --no-pager',
      ].join('\n');
      return R(status, status === 'ok' ? `گواهی HTTPS معتبر است (${c.daysLeft} روز اعتبار)` : reasons.join('؛ '), details, fix);
    },
  },
  {
    id: 'browser.sw', layer: 'browser', title: 'کش مرورگر / Service Worker (صفحه سفید یا قدیمی)', scope: 'both',
    async run(ctx) {
      const d = ctx.cfg.domain;
      const details = [
        'این اپ یک Service Worker دارد (public/sw.js) که فایل‌های برنامه را در مرورگر کش می‌کند.',
        'اگر گوشی/مرورگر قبلاً سایت را باز کرده باشد، ممکن است حتی وقتی سرور خوابیده، صفحه قدیمی یا سفید نشان دهد.',
      ].join('\n');
      const fix = [
        '# ۱) اول در حالت ناشناس/Private مرورگر تست کنید.',
        `# ۲) در تنظیمات مرورگر، داده‌های سایت ${d} را پاک کنید (Clear site data) یا اپ PWA را حذف و دوباره نصب کنید.`,
        '# ۳) روی مک: Command+Shift+R (بارگذاری کامل بدون کش).',
        '# ۴) بعد از بازگشت سرور، اگر همچنان نسخه قدیمی دیده می‌شود، VERSION در public/sw.js را زیاد و برنامه را دوباره مستقر کنید.',
      ].join('\n');
      return R('info', 'اگر صفحه سفید/قدیمی می‌بینید، ممکن است کش مرورگر باشد نه سرور', details, fix);
    },
  },
];

// ------------------------------ اجرای بررسی‌ها ------------------------------

function defaultAppDir() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  if (existsSync(join(root, 'server', 'index.js'))) return root;
  if (existsSync('/opt/pharmacy-merged/server/index.js')) return '/opt/pharmacy-merged';
  return root;
}

export function prepareConfig(cfg) {
  if (!cfg.explicit) cfg.explicit = {};
  if (!cfg.appDir) cfg.appDir = defaultAppDir();
  if (!cfg.remote) {
    cfg.envInfo = loadEnvFile(cfg.envFile);
    if (!cfg.explicit.appPort && cfg.envInfo.readable) {
      const p = cfg.envInfo.values.PORT;
      if (p && /^\d+$/.test(p) && Number(p) >= 1 && Number(p) <= 65535) cfg.appPort = Number(p);
    }
    if (!cfg.explicit.dataDir && cfg.envInfo.readable && cfg.envInfo.values.DATA_DIR) cfg.dataDir = cfg.envInfo.values.DATA_DIR;
  }
  if (!cfg.dataDir) cfg.dataDir = existsSync('/var/lib/pharmacy-merged') ? '/var/lib/pharmacy-merged' : join(cfg.appDir, 'data');
  return cfg;
}

async function safeRun(check, ctx) {
  const started = Date.now();
  try {
    const r = await withTimeout(Promise.resolve().then(() => check.run(ctx)), 20000);
    return {
      id: check.id, layer: check.layer, title: check.title,
      status: r.status || 'info', summary: r.summary || '',
      details: sanitizeText(r.details || ''), fix: r.fix || '',
      durationMs: Date.now() - started,
    };
  } catch (e) {
    const timedOut = e && e.code === 'ETIMEDOUT';
    return {
      id: check.id, layer: check.layer, title: check.title,
      status: 'fail',
      summary: timedOut ? 'این بررسی بیش از ۲۰ ثانیه طول کشید و متوقف شد' : 'خطای غیرمنتظره در اجرای این بررسی',
      details: sanitizeText(timedOut ? 'اتصال یا دستور بدون پاسخ ماند؛ ممکن است سرویس/پورت مربوطه پاسخ ندهد.' : String((e && e.message) || e)),
      fix: '', durationMs: Date.now() - started,
    };
  }
}

export async function runAllChecks(cfg, mode) {
  prepareConfig(cfg);
  const ctx = {
    cfg, mode,
    envInfo: cfg.envInfo || null,
    isRoot: typeof process.getuid === 'function' && process.getuid() === 0,
  };
  const selected = CHECKS.filter((c) => (mode === 'remote' ? c.scope !== 'server' : true));
  const checks = await Promise.all(selected.map((c) => safeRun(c, ctx)));
  const summary = { ok: 0, warn: 0, fail: 0, skip: 0, info: 0 };
  for (const c of checks) summary[c.status] = (summary[c.status] || 0) + 1;
  const config = {
    mode, domain: cfg.domain, oldIp: cfg.oldIp, newIp: cfg.newIp, appPort: cfg.appPort,
    service: cfg.service, proxyService: cfg.proxyService,
    appDir: cfg.appDir || '', dataDir: cfg.dataDir || '', envFile: cfg.envFile || '',
    caddyfile: cfg.caddyfile || '', uiPort: cfg.uiPort,
  };
  const generatedAt = new Date().toISOString();
  const report = buildReport({ mode, config, checks, generatedAt, summary });
  return { mode, config, generatedAt, summary, checks, report };
}

// ------------------------------ رابط کاربری (یک فایل، بدون منبع خارجی) ------------------------------

const HTML = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>دکتر سرور داروخانه</title>
<style>
:root{--bg:#f2f6f5;--card:#fff;--ink:#16302e;--muted:#5f7573;--line:#dce7e5;--accent:#0E5E5B;--ok:#117a4a;--warn:#a86200;--fail:#c62828;--skip:#64748b;--info:#0b6b8f}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:Tahoma,"Segoe UI",system-ui,sans-serif;line-height:1.75}
.wrap{max-width:1080px;margin:0 auto;padding:0 16px}
header.top{background:linear-gradient(135deg,#0E5E5B,#0a4543);color:#fff;padding:22px 0 20px;box-shadow:0 2px 10px rgba(0,0,0,.12)}
header.top .wrap{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
h1{margin:0;font-size:1.45rem}
.sub{margin:4px 0 0;opacity:.9;font-size:.9rem}
.badge{display:inline-block;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.28);padding:3px 10px;border-radius:999px;font-size:.8rem;margin-inline-start:6px}
main{padding-top:18px;padding-bottom:30px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin-bottom:14px;box-shadow:0 1px 4px rgba(15,50,48,.05)}
.hidden{display:none!important}
.meta{font-size:.9rem;color:var(--muted);display:flex;flex-wrap:wrap;gap:6px 18px}
.meta b{color:var(--ink)}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
button{cursor:pointer;font-family:inherit;font-size:.9rem;border-radius:9px;border:1px solid var(--line);background:#fff;color:var(--ink);padding:8px 14px;transition:.15s}
button:hover{background:#f0f7f6;border-color:#b9d3d0}
button.primary{background:var(--accent);border-color:var(--accent);color:#fff}
button.primary:hover{background:#0a4a48}
button:disabled{opacity:.55;cursor:wait}
.progress{display:flex;align-items:center;gap:10px;margin-top:12px;color:var(--accent);font-weight:bold}
.spinner{width:18px;height:18px;border:3px solid #cfe3e1;border-top-color:var(--accent);border-radius:50%;animation:spin .8s linear infinite;display:inline-block}
@keyframes spin{to{transform:rotate(360deg)}}
.summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px;margin-bottom:14px}
.sum-item{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px;text-align:center}
.sum-item .num{font-size:1.5rem;font-weight:bold;line-height:1.2}
.sum-item .lbl{font-size:.82rem;color:var(--muted)}
.sum-item.ok .num{color:var(--ok)} .sum-item.warn .num{color:var(--warn)} .sum-item.fail .num{color:var(--fail)} .sum-item.skip .num,.sum-item.info .num{color:var(--skip)}
.overall{border-radius:12px;padding:12px 14px;margin-bottom:12px;border:1px solid var(--line);background:#fff;font-weight:bold}
.overall.fail{background:#fdeeee;border-color:#f3b9b9;color:#8e1b1b}
.overall.warn{background:#fff7e8;border-color:#f0d29a;color:#7a4a00}
.overall.ok{background:#eaf7f0;border-color:#b5dfc7;color:#0d5a38}
.next-step{border-inline-start:5px solid var(--fail)}
.next-step.warn{border-inline-start-color:var(--warn)}
.next-step h2{margin:0 0 6px;font-size:1rem}
.next-step p{margin:0 0 8px}
.filters{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 16px}
.filters button.on{background:var(--accent);color:#fff;border-color:var(--accent)}
.layer{margin-bottom:20px}
.layer h2{font-size:1.05rem;margin:0 0 8px;color:var(--accent);display:flex;align-items:center;gap:8px}
.layer h2 .count{font-size:.78rem;font-weight:normal;color:var(--muted);background:#fff;border:1px solid var(--line);border-radius:999px;padding:1px 8px}
.check{background:#fff;border:1px solid var(--line);border-inline-start:5px solid var(--skip);border-radius:12px;padding:12px 14px;margin-bottom:10px}
.check.s-ok{border-inline-start-color:var(--ok)} .check.s-warn{border-inline-start-color:var(--warn)} .check.s-fail{border-inline-start-color:var(--fail)} .check.s-info{border-inline-start-color:var(--info)}
.check-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.check h3{margin:0;font-size:.98rem;flex:1;min-width:160px}
.pill{font-size:.75rem;border-radius:999px;padding:2px 9px;font-weight:bold;white-space:nowrap}
.pill.ok{background:#e7f5ee;color:var(--ok)} .pill.warn{background:#fff2dd;color:var(--warn)} .pill.fail{background:#fde8e8;color:var(--fail)} .pill.skip{background:#eef2f6;color:var(--skip)} .pill.info{background:#e8f4f8;color:var(--info)}
.time{font-size:.74rem;color:var(--muted);white-space:nowrap}
.check p.sumtxt{margin:6px 0 0;font-size:.9rem}
details{margin-top:8px;border-top:1px dashed var(--line);padding-top:6px}
details summary{cursor:pointer;color:var(--accent);font-size:.86rem;font-weight:bold}
.block{margin-top:8px}
.block h4{margin:0 0 4px;font-size:.82rem;color:var(--muted)}
pre{background:#f7faf9;border:1px solid var(--line);border-radius:9px;padding:10px;margin:0;font-family:Menlo,Consolas,monospace;font-size:.8rem;direction:ltr;text-align:left;white-space:pre-wrap;word-break:break-word;overflow-x:auto;max-height:360px;overflow-y:auto}
.fix pre{background:#f1f8f4;border-color:#c4e2d2}
.copybtn{margin-top:6px;font-size:.78rem;padding:4px 10px}
.note{font-size:.82rem;color:var(--muted)}
.errbox{background:#fdeeee;border-color:#f3b9b9;color:#8e1b1b}
footer{padding-bottom:26px;font-size:.78rem;color:var(--muted)}
@media(max-width:560px){h1{font-size:1.2rem}.card{padding:13px}.actions button{flex:1 1 auto}}
</style>
</head>
<body>
<header class="top"><div class="wrap">
  <div><h1>🩺 دکتر سرور داروخانه</h1><p class="sub">عیب‌یابی گام‌به‌گام از پایه‌ترین لایه‌ها — فقط تشخیص، بدون تغییر در سرور</p></div>
  <div id="badges"></div>
</div></header>
<main class="wrap">
  <section id="needToken" class="card hidden">
    <h2>آدرس کامل را باز کنید</h2>
    <p>برای دسترسی، آدرس کامل خروجی ترمینال را باز کنید؛ آدرس شامل <code>?t=...</code> است.</p>
  </section>
  <section id="app" class="hidden">
    <div class="card top-card">
      <div id="meta" class="meta"></div>
      <div class="actions">
        <button id="runBtn" class="primary">بررسی مجدد</button>
        <button id="copyReportBtn">کپی گزارش متنی</button>
        <button id="downloadReportBtn">دانلود گزارش (.txt)</button>
      </div>
      <div id="progress" class="progress hidden"><span class="spinner"></span><span>در حال بررسی لایه‌ها… لطفاً چند ثانیه صبر کنید.</span></div>
      <div id="loadError" class="card errbox hidden"></div>
    </div>
    <div id="overall"></div>
    <div id="summary" class="summary"></div>
    <div id="nextStep" class="card next-step hidden"></div>
    <div id="filters" class="filters"></div>
    <div id="groups"></div>
  </section>
</main>
<footer class="wrap">این ابزار فقط اطلاعات را می‌خواند و هیچ سرویس/فایلی را تغییر نمی‌دهد. رمزها و مقادیر محرمانه در گزارش نمایش داده نمی‌شوند.</footer>
<script>
(function () {
  'use strict';
  var token = new URLSearchParams(location.search).get('t') || '';
  var state = { data: null, filter: 'all' };
  var LAYERS = {
    system: 'پایه سیستم', network: 'شبکه و آی‌پی', service: 'سرویس‌ها و پورت‌ها', app: 'اپ و دیتابیس',
    proxy: 'Caddy و HTTPS محلی', security: 'فایروال', logs: 'لاگ‌ها', dns: 'دامنه و DNS',
    public: 'دسترسی از بیرون', browser: 'مرورگر و کش'
  };
  var STATUS_LABEL = { ok: 'موفق', warn: 'هشدار', fail: 'خطا', skip: 'رد شده', info: 'اطلاعات' };
  var STATUS_ICON = { ok: '✓', warn: '!', fail: '✗', skip: '−', info: 'i' };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function faDate(iso) {
    try { return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'full', timeStyle: 'medium' }).format(new Date(iso)); }
    catch (e) { return iso; }
  }
  function api(path) {
    return fetch(path, { headers: { 'x-doctor-token': token }, cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j && j.error ? j.error : ('HTTP ' + r.status));
        return j;
      });
    });
  }
  function copyText(text, btn) {
    function done(ok) {
      if (!btn) return;
      var old = btn.textContent;
      btn.textContent = ok ? 'کپی شد ✓' : 'کپی نشد';
      setTimeout(function () { btn.textContent = old; }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallback(); });
    } else fallback();
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
        done(true);
      } catch (e) { done(false); }
    }
  }

  function renderBadges(data) {
    var b = $('badges'); b.innerHTML = '';
    b.appendChild(el('span', 'badge', data.mode === 'remote' ? 'حالت بررسی بیرونی (مک)' : 'حالت بررسی روی سرور'));
    if (data.mode === 'server') b.appendChild(el('span', 'badge', 'فقط خواندن'));
  }

  function renderMeta(data) {
    var m = $('meta'); m.innerHTML = '';
    var c = data.config;
    function add(label, val) { var s = el('span'); s.appendChild(el('b', '', label + ': ')); s.appendChild(document.createTextNode(val)); m.appendChild(s); }
    add('دامنه', c.domain);
    add('آی‌پی قدیم', c.oldIp);
    add('آی‌پی جدید', c.newIp);
    add('پورت اپ', c.appPort);
    add('زمان بررسی', faDate(data.generatedAt));
  }

  function renderSummary(data) {
    var s = $('summary'); s.innerHTML = '';
    var keys = ['fail', 'warn', 'ok', 'skip', 'info'];
    keys.forEach(function (k) {
      var item = el('div', 'sum-item ' + k);
      item.appendChild(el('div', 'num', data.summary[k] || 0));
      item.appendChild(el('div', 'lbl', STATUS_LABEL[k]));
      s.appendChild(item);
    });
    var o = $('overall'); o.innerHTML = '';
    var cls = 'overall', msg = '';
    if (data.summary.fail > 0) { cls += ' fail'; msg = 'وضعیت کلی: ' + data.summary.fail + ' خطا نیاز به اقدام دارد.'; }
    else if (data.summary.warn > 0) { cls += ' warn'; msg = 'وضعیت کلی: چیزی خطای جدی ندارد، ولی ' + data.summary.warn + ' هشدار دیده می‌شود.'; }
    else { cls += ' ok'; msg = 'وضعیت کلی: همه بررسی‌های حیاتی سالم هستند ✓'; }
    o.appendChild(el('div', cls, msg));
  }

  function renderNext(data) {
    var box = $('nextStep');
    var first = null;
    for (var i = 0; i < data.checks.length; i++) {
      if (data.checks[i].status === 'fail') { first = data.checks[i]; break; }
    }
    if (!first) for (var j = 0; j < data.checks.length; j++) {
      if (data.checks[j].status === 'warn') { first = data.checks[j]; break; }
    }
    if (!first) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.classList.remove('hidden');
    box.className = 'card next-step' + (first.status === 'warn' ? ' warn' : '');
    box.innerHTML = '';
    box.appendChild(el('h2', '', 'قدم بعدی پیشنهادی: ' + first.title));
    box.appendChild(el('p', '', first.summary));
    if (first.fix) {
      var pre = el('pre', '', first.fix);
      box.appendChild(pre);
      var btn = el('button', 'copybtn', 'کپی دستور/راه‌حل');
      btn.addEventListener('click', function () { copyText(first.fix, btn); });
      box.appendChild(document.createElement('br'));
      box.appendChild(btn);
    }
  }

  function renderFilters(data) {
    var f = $('filters'); f.innerHTML = '';
    var items = [
      { key: 'all', label: 'همه (' + data.checks.length + ')' },
      { key: 'problems', label: 'فقط مشکل‌ها (' + ((data.summary.fail || 0) + (data.summary.warn || 0)) + ')' },
      { key: 'fail', label: 'فقط خطاها (' + (data.summary.fail || 0) + ')' }
    ];
    items.forEach(function (it) {
      var b = el('button', state.filter === it.key ? 'on' : '', it.label);
      b.addEventListener('click', function () { state.filter = it.key; renderFilters(data); renderGroups(data); });
      f.appendChild(b);
    });
  }

  function visible(c) {
    if (state.filter === 'problems') return c.status === 'fail' || c.status === 'warn';
    if (state.filter === 'fail') return c.status === 'fail';
    return true;
  }

  function renderGroups(data) {
    var root = $('groups'); root.innerHTML = '';
    var layers = [];
    data.checks.forEach(function (c) { if (layers.indexOf(c.layer) < 0) layers.push(c.layer); });
    layers.forEach(function (layer) {
      var list = data.checks.filter(function (c) { return c.layer === layer && visible(c); });
      if (!list.length) return;
      var sec = el('section', 'layer');
      var h = el('h2', '', (LAYERS[layer] || layer));
      h.appendChild(el('span', 'count', list.length + ' مورد'));
      sec.appendChild(h);
      list.forEach(function (c) {
        var card = el('article', 'check s-' + c.status);
        var head = el('div', 'check-head');
        head.appendChild(el('span', 'pill ' + c.status, STATUS_ICON[c.status] + ' ' + (STATUS_LABEL[c.status] || c.status)));
        head.appendChild(el('h3', '', c.title));
        if (typeof c.durationMs === 'number') head.appendChild(el('span', 'time', (c.durationMs / 1000).toFixed(1) + ' ثانیه'));
        card.appendChild(head);
        if (c.summary) card.appendChild(el('p', 'sumtxt', c.summary));
        if (c.details || c.fix) {
          var det = el('details');
          var openByDefault = (c.status === 'fail' || c.status === 'warn');
          if (openByDefault) det.setAttribute('open', '');
          det.appendChild(el('summary', '', (c.status === 'fail' || c.status === 'warn') ? 'جزئیات و راه‌حل' : 'جزئیات'));
          if (c.details) {
            var b1 = el('div', 'block');
            b1.appendChild(el('h4', '', 'جزئیات'));
            b1.appendChild(el('pre', '', c.details));
            det.appendChild(b1);
          }
          if (c.fix) {
            var b2 = el('div', 'block fix');
            b2.appendChild(el('h4', '', 'راه‌حل / دستور پیشنهادی (فقط برای نمایش؛ خودکار اجرا نمی‌شود)'));
            b2.appendChild(el('pre', '', c.fix));
            var btn = el('button', 'copybtn', 'کپی دستور/راه‌حل');
            btn.addEventListener('click', function () { copyText(c.fix, btn); });
            b2.appendChild(btn);
            det.appendChild(b2);
          }
          card.appendChild(det);
        }
        sec.appendChild(card);
      });
      root.appendChild(sec);
    });
    if (!root.children.length) root.appendChild(el('div', 'card', 'موردی برای نمایش با این فیلتر نیست.'));
  }

  function render(data) {
    state.data = data;
    renderBadges(data);
    renderMeta(data);
    renderSummary(data);
    renderNext(data);
    renderFilters(data);
    renderGroups(data);
    $('loadError').classList.add('hidden');
  }

  function load() {
    show('progress', true);
    show('loadError', false);
    $('runBtn').disabled = true;
    api('/api/checks').then(function (data) {
      render(data);
    }).catch(function (e) {
      $('loadError').textContent = 'خطا در دریافت نتیجه بررسی‌ها: ' + e.message + ' — اگر «Unauthorized» می‌بینید، آدرس کامل همراه ?t=... را باز کنید.';
      show('loadError', true);
    }).finally(function () {
      show('progress', false);
      $('runBtn').disabled = false;
    });
  }

  function reportText() {
    if (!state.data) return '';
    return state.data.report || '';
  }

  $('runBtn').addEventListener('click', load);
  $('copyReportBtn').addEventListener('click', function () {
    var btn = $('copyReportBtn');
    var txt = reportText();
    if (!txt) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () {
        var old = btn.textContent; btn.textContent = 'گزارش کپی شد ✓';
        setTimeout(function () { btn.textContent = old; }, 1500);
      }, function () { copyText(txt, btn); });
    } else copyText(txt, btn);
  });
  $('downloadReportBtn').addEventListener('click', function () {
    var txt = reportText();
    if (!txt) return;
    var blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'doctor-report-' + new Date().toISOString().replace(/[:.]/g, '-') + '.txt';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });

  if (!token) { show('needToken', true); return; }
  show('app', true);
  load();
})();
</script>
</body>
</html>`;

// ------------------------------ وب‌سرور محلی رابط ------------------------------

function send(res, status, body, headers = {}) {
  const buf = Buffer.from(body == null ? '' : String(body), 'utf8');
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    ...headers,
    'content-length': buf.length,
  });
  res.end(buf);
}

function tokenOk(req, url, token) {
  const supplied = req.headers['x-doctor-token'] || url.searchParams.get('t') || '';
  if (typeof supplied !== 'string' || supplied.length !== token.length) return false;
  try { return timingSafeEqual(Buffer.from(supplied), Buffer.from(token)); }
  catch { return false; }
}

export function createDoctorServer({ token, getChecks }) {
  const server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host || '');
      if (!HOST_RE.test(host)) return send(res, 403, 'Forbidden');
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const method = req.method || 'GET';
      if (method !== 'GET' && method !== 'HEAD') return send(res, 405, 'Method not allowed', { allow: 'GET, HEAD' });
      if (url.pathname === '/' || url.pathname === '/index.html') {
        return send(res, 200, method === 'HEAD' ? '' : HTML, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        });
      }
      if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
      if (url.pathname === '/api/checks') {
        if (!tokenOk(req, url, token)) return send(res, 401, JSON.stringify({ error: 'unauthorized' }), { 'content-type': 'application/json; charset=utf-8' });
        const data = await getChecks();
        return send(res, 200, method === 'HEAD' ? '' : JSON.stringify(data), {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
      }
      return send(res, 404, 'Not found');
    } catch (e) {
      console.error('doctor ui error:', errCode(e));
      if (!res.headersSent) return send(res, 500, JSON.stringify({ error: 'internal' }), { 'content-type': 'application/json; charset=utf-8' });
      try { res.end(); } catch { /* ignore */ }
    }
  });
  return server;
}

// ------------------------------ راهنما و اجرای اصلی ------------------------------

const HELP = `دکتر سرور داروخانه — عیب‌یابی گام‌به‌گام، فقط تشخیص و بدون تغییر در سرور

روی سرور (با root):
  sudo node tools/doctor.mjs
  # آدرس رابط با ?t=... چاپ می‌شود.
  # برای دیدن از مک، در ترمینال مک این تونل را باز کنید:
  #   ssh -N -L 8787:127.0.0.1:8787 root@94.184.8.193
  # سپس همان آدرس http://127.0.0.1:8787/?t=... را در مرورگر مک باز کنید.

روی سرور بدون مرورگر (مثلاً فقط VNC):
  sudo node tools/doctor.mjs --text
  # گزارش کامل را در ترمینال چاپ می‌کند؛ برای ذخیره:
  sudo node tools/doctor.mjs --text > /root/doctor-report.txt

روی مک (بررسی از بیرون، بدون دسترسی به سرور):
  node tools/doctor.mjs --remote --domain girnade.ir
  # یا گزارش متنی سریع بدون مرورگر:
  node tools/doctor.mjs --remote --text --domain girnade.ir

گزینه‌ها:
  --remote [domain]      حالت بررسی بیرونی (برای اجرا روی مک)
  --text                 نمایش گزارش متنی در ترمینال بدون باز کردن رابط وب
  --domain <name>        نام دامنه (پیش‌فرض: girnade.ir)
  --old-ip <ip>          آی‌پی قدیم (پیش‌فرض: 45.11.187.35)
  --new-ip <ip>          آی‌پی جدید (پیش‌فرض: 94.184.8.193)
  --ui-port <port>       پورت رابط کاربری (پیش‌فرض: 8787)
  --app-port <port>      پورت داخلی اپ (پیش‌فرض: 3000 یا مقدار env)
  --service <name>       نام سرویس systemd اپ (پیش‌فرض: pharmacy)
  --proxy-service <name> نام سرویس Caddy (پیش‌فرض: caddy)
  --env-file <path>      مسیر فایل تنظیمات (پیش‌فرض: /etc/pharmacy-merged.env)
  --app-dir <path>       مسیر پوشه اپ
  --data-dir <path>      مسیر پوشه داده
  --caddyfile <path>     مسیر Caddyfile (پیش‌فرض: /etc/caddy/Caddyfile)
  --caddy-bin <path>     مسیر اجرایی caddy (پیش‌فرض: /usr/local/bin/caddy)
  --help                 همین راهنما
`;

async function main() {
  let cfg;
  try { cfg = parseArgs(process.argv.slice(2)); }
  catch (e) { console.error(`خطا: ${e.message}\n\n${HELP}`); process.exit(2); }
  if (cfg.help) { console.log(HELP); return; }
  const mode = cfg.remote ? 'remote' : 'server';
  if (!cfg.remote && process.platform !== 'linux') {
    console.error('حالت سرور فقط روی لینوکس اجرا می‌شود. روی مک این‌طور اجرا کنید:\n  node tools/doctor.mjs --remote --domain ' + cfg.domain);
    process.exit(2);
  }
  prepareConfig(cfg);
  if (cfg.text) {
    const result = await runAllChecks(cfg, mode);
    process.stdout.write(result.report);
    return;
  }
  const token = randomBytes(18).toString('hex');
  let inflight = null;
  const getChecks = () => {
    if (!inflight) inflight = runAllChecks(cfg, mode).finally(() => { inflight = null; });
    return inflight;
  };
  const server = createDoctorServer({ token, getChecks });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(cfg.uiPort, '127.0.0.1', resolve);
    });
  } catch (e) {
    const msg = e && e.code === 'EADDRINUSE'
      ? `پورت ${cfg.uiPort} اشغال است. با --ui-port پورت دیگری بدهید، مثلاً: --ui-port 8788`
      : `خطا در اجرای رابط کاربری: ${String((e && e.message) || e)}`;
    console.error(msg);
    process.exit(1);
  }
  const url = `http://127.0.0.1:${cfg.uiPort}/?t=${token}`;
  console.log('\n🩺 دکتر سرور داروخانه آماده است');
  console.log('حالت: ' + (mode === 'remote' ? 'بررسی بیرونی (بدون دسترسی به سرور)' : 'بررسی روی سرور (فقط خواندن)'));
  console.log('آدرس رابط کاربری:\n  ' + url);
  if (mode === 'server') {
    if (typeof process.getuid === 'function' && process.getuid() !== 0) {
      console.log('هشدار: با کاربر root اجرا نشده؛ برخی بررسی‌ها (فایروال/لاگ/تنظیمات) ممکن است محدود باشند.');
      console.log('برای بررسی کامل: sudo node tools/doctor.mjs');
    }
    console.log('برای دیدن از مک، این تونل SSH را در ترمینال مک باز کنید (بعد از وصل شدن IP جدید):');
    console.log(`  ssh -N -L ${cfg.uiPort}:127.0.0.1:${cfg.uiPort} root@${cfg.newIp}`);
    console.log('سپس همان آدرس بالا (با ?t=...) را در مرورگر مک باز کنید.');
  } else {
    console.log('این آدرس را در مرورگر همین مک باز کنید.');
  }
  console.log('برای توقف: Ctrl+C\n');
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500).unref(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((e) => { console.error('خطای اجرا:', String((e && e.message) || e)); process.exit(1); });
}
