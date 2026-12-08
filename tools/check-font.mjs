// بررسی پوشش حروف و ارقام فارسی یک فایل فونت (woff2 / ttf / otf):  node tools/check-font.mjs public/fonts/plex-arabic-400.woff2
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

const WOFF2_KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca'];   // ۱۲ جدول اول فهرست استاندارد
function u128(b, o) { let v = 0; for (let i = 0; i < 5; i++) { const c = b[o.p++]; v = (v << 7) | (c & 0x7f); if (!(c & 0x80)) return v >>> 0; } throw new Error('bad woff2 varint'); }

function sfntTables(buf) {                                   // → Map(tag → Buffer)
  const t = new Map(), tag = buf.toString('latin1', 0, 4);
  if (tag === 'wOF2') {
    const n = buf.readUInt16BE(12), compSize = buf.readUInt32BE(20), o = { p: 48 }, dir = [];
    for (let i = 0; i < n; i++) {
      const fl = buf[o.p++], idx = fl & 0x3f, ver = fl >> 6;
      const name = idx === 63 ? (o.p += 4, buf.toString('latin1', o.p - 4, o.p)) : (WOFF2_KNOWN[idx] || '?' + idx);
      const orig = u128(buf, o), isGlyfLoca = idx === 10 || idx === 11;
      const transformed = isGlyfLoca ? ver === 0 : ver !== 0;
      dir.push({ name, len: transformed ? u128(buf, o) : orig });
    }
    const data = brotliDecompressSync(buf.subarray(o.p, o.p + compSize));
    let p = 0; for (const d of dir) { t.set(d.name, data.subarray(p, p + d.len)); p += d.len; }
  } else {
    const n = buf.readUInt16BE(4);
    for (let i = 0; i < n; i++) { const r = 12 + i * 16; t.set(buf.toString('latin1', r, r + 4), buf.subarray(buf.readUInt32BE(r + 8), buf.readUInt32BE(r + 8) + buf.readUInt32BE(r + 12))); }
  }
  return t;
}

export function coveredCodepoints(buf) {
  const cmap = sfntTables(buf).get('cmap');
  if (!cmap) throw new Error('cmap table not found');
  const set = new Set(), n = cmap.readUInt16BE(2);
  for (let i = 0; i < n; i++) {
    const off = cmap.readUInt32BE(4 + i * 8 + 4), fmt = cmap.readUInt16BE(off);
    if (fmt === 4) {
      const sc = cmap.readUInt16BE(off + 6) / 2, ends = off + 14, starts = ends + sc * 2 + 2, deltas = starts + sc * 2, ranges = deltas + sc * 2;
      for (let s = 0; s < sc; s++) {
        const end = cmap.readUInt16BE(ends + s * 2), start = cmap.readUInt16BE(starts + s * 2), delta = cmap.readInt16BE(deltas + s * 2), ro = cmap.readUInt16BE(ranges + s * 2);
        for (let c = start; c <= end && c < 0xffff; c++) {
          let g;
          if (ro === 0) g = (c + delta) & 0xffff;
          else { const gp = ranges + s * 2 + ro + (c - start) * 2; if (gp + 2 > cmap.length) continue; g = cmap.readUInt16BE(gp); if (g) g = (g + delta) & 0xffff; }
          if (g) set.add(c);
        }
      }
    } else if (fmt === 12) {
      const ng = cmap.readUInt32BE(off + 12);
      for (let g = 0; g < ng; g++) { const b = off + 16 + g * 12, s = cmap.readUInt32BE(b), e = cmap.readUInt32BE(b + 4), sg = cmap.readUInt32BE(b + 8); for (let c = s; c <= e; c++) if (sg + (c - s)) set.add(c); }
    }
  }
  return set;
}

// آنچه این برنامه واقعاً نمایش می‌دهد: حروف فارسی، ارقام فارسی، جداکنندهٔ هزارگان/اعشار و علامت‌های پرکاربرد
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const REQUIRED = {
  'حروف عربی پایه (ا تا ی)': [...range(0x0627, 0x063a), ...range(0x0641, 0x064a)],   // ۰۶۳B–۰۶۳F در یونیکد تخصیص نیافته
  'حروف ویژهٔ فارسی (پ چ ژ گ ک ی)': [0x067e, 0x0686, 0x0698, 0x06af, 0x06a9, 0x06cc],
  'ارقام فارسی ۰ تا ۹': range(0x06f0, 0x06f9),
  'ویرگول، هزارگان، اعشار (، ٬ ٫)': [0x060c, 0x066c, 0x066b],
};
export function checkFont(buf) {
  const have = coveredCodepoints(buf), missing = {};
  for (const [name, cps] of Object.entries(REQUIRED)) { const m = cps.filter((c) => !have.has(c)); if (m.length) missing[name] = m.map((c) => 'U+' + c.toString(16).toUpperCase().padStart(4, '0')); }
  return { ok: Object.keys(missing).length === 0, missing, total: have.size };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const f = process.argv[2];
  if (!f) { console.error('usage: node tools/check-font.mjs <font.woff2|ttf|otf>'); process.exit(1); }
  const r = checkFont(readFileSync(f));
  if (r.ok) console.log(`✓ ${f}: پوشش فارسی کامل است (${r.total} نویسه).`);
  else { console.log(`✗ ${f}: نویسه‌های زیر در فونت نیست و جایگزین می‌شود:`); console.log(r.missing); process.exitCode = 2; }
}
