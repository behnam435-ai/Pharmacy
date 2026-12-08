// خواندن فایل xlsx بدون هیچ کتابخانه‌ای (zip + XML)، هم در مرورگر و هم در Node.
// فقط مقدار سلول‌ها را می‌خواند (برای سلول‌های فرمول‌دار، مقدار ذخیره‌شده).
// رشته‌ها هم به‌صورت sharedStrings (اکسل) و هم inlineStr (کتابخانه‌های دیگر) پشتیبانی می‌شود.

const td = new TextDecoder('utf-8');
export const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_ENTRY_BYTES = 200 * 1024 * 1024;

function readDirectory(buf) {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('این فایل xlsx معتبر نیست (ساختار zip پیدا نشد).');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.byteLength || v.getUint32(p, true) !== 0x02014b50) throw new Error('فهرست فایل zip خراب است.');
    const nl = v.getUint16(p + 28, true), el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    entries.set(td.decode(new Uint8Array(buf, p + 46, nl)), {
      method: v.getUint16(p + 10, true), comp: v.getUint32(p + 20, true), uncomp: v.getUint32(p + 24, true), lho: v.getUint32(p + 42, true),
    });
    p += 46 + nl + el + cl;
  }
  return entries;
}

async function entryText(buf, e) {
  const v = new DataView(buf);
  if (v.getUint32(e.lho, true) !== 0x04034b50) throw new Error('فایل zip خراب است.');
  if (e.uncomp > MAX_ENTRY_BYTES) throw new Error('فایل بیش از حد بزرگ است.');
  const start = e.lho + 30 + v.getUint16(e.lho + 26, true) + v.getUint16(e.lho + 28, true);
  const raw = new Uint8Array(buf, start, e.comp);
  if (e.method === 0) return td.decode(raw);
  if (e.method !== 8) throw new Error('روش فشرده‌سازی فایل پشتیبانی نمی‌شود.');
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return td.decode(await new Response(stream).arrayBuffer());
}

const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (s) => (s.includes('&')
  ? s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (_, g) => (g[0] === '#'
    ? String.fromCodePoint(g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10)) : ENT[g]))
  : s);

const textParts = (xml) => {
  let out = '';
  const re = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(xml))) out += decode(m[1]);
  return out;
};

function parseSharedStrings(xml) {
  const out = [];
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = re.exec(xml))) out.push(textParts(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')));
  return out;
}

const colIndex = (letters) => {
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
};

function parseSheet(xml, sst, maxCol) {
  const rows = [];
  const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[2] == null) continue;
    const rm = /\br="([A-Z]+)(\d+)"/.exec(m[1]);
    if (!rm) continue;
    const col = colIndex(rm[1]);
    if (col >= maxCol) continue;
    const t = (/\bt="([^"]*)"/.exec(m[1]) || [])[1];
    let val;
    if (t === 'inlineStr') val = textParts(m[2]);
    else {
      const vm = /<v>([\s\S]*?)<\/v>/.exec(m[2]);
      if (!vm) continue;
      if (t === 's') val = sst[Number(vm[1])];
      else if (t === 'str') val = decode(vm[1]);
      else if (t === 'b') val = vm[1] === '1';
      else if (t === 'e') continue;
      else val = Number(vm[1]);
    }
    const r = Number(rm[2]) - 1;
    (rows[r] ||= [])[col] = val;
  }
  return rows;
}

const attrOf = (tag, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag); return m ? decode(m[1]) : null; };

// خروجی: { sheetNames: [...], sheets: { [name]: rows } } (rows: آرایه‌ای از آرایه‌ها؛ ردیف اول = اندیس ۰)
export async function readXlsx(buffer, { sheets: wanted = null, maxCol = 14 } = {}) {
  if (buffer.byteLength > MAX_FILE_BYTES) throw new Error('حجم فایل بیش از ۳۰ مگابایت است.');
  const entries = readDirectory(buffer);
  const need = (n) => { const e = entries.get(n); if (!e) throw new Error(`بخش «${n}» در فایل نیست؛ فایل xlsx معتبر نیست.`); return e; };

  const wb = await entryText(buffer, need('xl/workbook.xml'));
  const rels = await entryText(buffer, need('xl/_rels/workbook.xml.rels'));
  const relTarget = new Map();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attrOf(m[0], 'Id'); const target = attrOf(m[0], 'Target');
    if (id && target) relTarget.set(id, target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, ''));
  }
  const list = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attrOf(m[0], 'name'); const rid = attrOf(m[0], 'r:id');
    if (name && rid && relTarget.has(rid)) list.push({ name, path: relTarget.get(rid) });
  }
  const sheetNames = list.map((s) => s.name);
  const sstEntry = entries.get('xl/sharedStrings.xml');
  const sst = sstEntry ? parseSharedStrings(await entryText(buffer, sstEntry)) : [];

  const out = {};
  for (const s of list) {
    if (wanted && !wanted.includes(s.name)) continue;
    out[s.name] = parseSheet(await entryText(buffer, need(s.path)), sst, maxCol);
  }
  return { sheetNames, sheets: out };
}
