// سرو فایل‌های public/ با همان هدرهای امنیتی فایل public/_headers (CSP و ...).
import { readFileSync, statSync, existsSync } from 'node:fs';
import { join, normalize, extname, sep } from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

function parseHeaders(file) {
  if (!existsSync(file)) return [];
  const rules = []; let cur = null;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    if (/^\S/.test(line)) { cur = { pat: line.trim(), h: {} }; rules.push(cur); }
    else if (cur) { const i = line.indexOf(':'); if (i > 0) cur.h[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
  }
  return rules;
}
const matches = (pat, p) => (pat.endsWith('/*') ? p.startsWith(pat.slice(0, -1)) : pat === p);

export function makeStatic(publicDir) {
  const rules = parseHeaders(join(publicDir, '_headers'));
  return function serve(pathname, ifNoneMatch) {
    let p;
    try { p = decodeURIComponent(pathname); } catch { return new Response('Bad request', { status: 400 }); }
    if (p.endsWith('/')) p += 'index.html';
    const full = normalize(join(publicDir, p));
    if (!full.startsWith(publicDir + sep) || full.endsWith('_headers')) return new Response('Not found', { status: 404 });
    let st;
    try { st = statSync(full); } catch { return new Response('Not found', { status: 404 }); }
    if (!st.isFile()) return new Response('Not found', { status: 404 });
    const headers = {};
    for (const r of rules) if (matches(r.pat, p)) Object.assign(headers, r.h);
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    headers['content-type'] = MIME[extname(full).toLowerCase()] || 'application/octet-stream';
    headers.etag = etag;
    headers['cache-control'] = headers['cache-control'] || 'public, max-age=0, must-revalidate';
    if (ifNoneMatch === etag) return new Response(null, { status: 304, headers });
    return new Response(readFileSync(full), { status: 200, headers });
  };
}
