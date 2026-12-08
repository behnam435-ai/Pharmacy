// پل بین http در Node و Request/Response استاندارد (همان چیزی که کد اصلی Worker انتظار دارد).
const DROP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'expect', 'upgrade', 'host']);
export const MAX_BODY = 6 * 1024 * 1024;

export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const x = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (x) return x;
  }
  return req.socket.remoteAddress || 'unknown';
}

export async function toRequest(req, { trustProxy }) {
  const proto = trustProxy && req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  const url = `${proto}://${req.headers.host || 'localhost'}${req.url}`;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (!DROP.has(k)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  headers.delete('cf-connecting-ip');                       // هرگز از کلاینت پذیرفته نمی‌شود
  headers.set('cf-connecting-ip', clientIp(req, trustProxy)); // همان نامی که کد قدیمی برای محدودیت ورود می‌خواند
  let body;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const parts = []; let n = 0;
    for await (const c of req) {
      n += c.length;
      if (n > MAX_BODY) { const e = new Error('too large'); e.status = 413; throw e; }
      parts.push(c);
    }
    body = Buffer.concat(parts);
  }
  return new Request(url, { method: req.method, headers, body: body && body.length ? body : undefined });
}

export async function sendResponse(res, resp, { head = false } = {}) {
  const buf = Buffer.from(await resp.arrayBuffer());
  const out = {};
  resp.headers.forEach((v, k) => { if (k !== 'set-cookie' && k !== 'content-length') out[k] = v; });
  const sc = resp.headers.getSetCookie();
  if (sc.length) out['set-cookie'] = sc;
  out['content-length'] = buf.length;
  res.writeHead(resp.status, out);
  res.end(head ? undefined : buf);
}
