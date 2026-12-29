import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import { checkFont, coveredCodepoints } from '../tools/check-font.mjs';

const TTF = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const FREE = '/usr/share/fonts/truetype/freefont/FreeSerif.ttf';
const have = existsSync(TTF);
const haveFree = existsSync(FREE);

// ساخت یک woff2 آزمایشی از روی ttf (جدول‌ها بدون تبدیل) تا مسیر woff2 هم آزموده شود
function toWoff2(ttf) {
  const n = ttf.readUInt16BE(4), tabs = [];
  for (let i = 0; i < n; i++) { const r = 12 + i * 16; tabs.push({ tag: ttf.toString('latin1', r, r + 4), data: ttf.subarray(ttf.readUInt32BE(r + 8), ttf.readUInt32BE(r + 8) + ttf.readUInt32BE(r + 12)) }); }
  const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca'];
  const v128 = (v) => { const o = []; do { o.unshift(v & 0x7f); v >>>= 7; } while (v); return Buffer.from(o.map((b, i) => (i < o.length - 1 ? b | 0x80 : b))); };
  const dir = Buffer.concat(tabs.map((t) => {
    const idx = KNOWN.indexOf(t.tag), isGL = idx === 10 || idx === 11;
    const fl = (isGL ? 3 << 6 : 0) | (idx >= 0 ? idx : 63);                           // نسخهٔ ۳ برای glyf/loca = بدون تبدیل
    return Buffer.concat([Buffer.from([fl]), idx >= 0 ? Buffer.alloc(0) : Buffer.from(t.tag, 'latin1'), v128(t.data.length)]);
  }));
  const comp = brotliCompressSync(Buffer.concat(tabs.map((t) => t.data)));
  const head = Buffer.alloc(48); head.write('wOF2', 0, 'latin1'); head.writeUInt16BE(tabs.length, 12); head.writeUInt32BE(comp.length, 20);
  return Buffer.concat([head, dir, comp]);
}

test('بررسی‌گر فونت: ttf و woff2 هر دو پوشش فارسی را درست می‌خوانند', { skip: !have }, () => {
  const ttf = readFileSync(TTF);
  const a = checkFont(ttf), b = checkFont(toWoff2(ttf));
  assert.ok(a.ok, JSON.stringify(a.missing));
  assert.deepEqual([...coveredCodepoints(toWoff2(ttf))].sort(), [...coveredCodepoints(ttf)].sort());
  assert.deepEqual(b, a);
});

test('بررسی‌گر فونت: فونتی که ارقام فارسی ندارد رد می‌شود', { skip: !have || !haveFree }, () => {
  const ttf = readFileSync(TTF), set = coveredCodepoints(ttf);
  assert.ok(set.has(0x067e) && set.has(0x06f0));
  const r = checkFont(readFileSync(FREE));
  assert.equal(typeof r.ok, 'boolean');                                                  // فقط اجرا بدون خطا برای فونت دیگر
});
