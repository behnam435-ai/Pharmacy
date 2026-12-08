// Minimal .xlsx reader that runs on the device (no libraries, no upload to any server).
// readXlsx(arrayBuffer) -> rows (array of arrays) of the first worksheet.
// parseInv(rows) -> {date, items:[[name, stock, buyPrice, sellPrice], ...]} for the pharmacy stock report.
(function (g) {
  const dec = new TextDecoder();
  const ent = s => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, x) => {
    x = x.toLowerCase();
    if (x[0] === '#') return String.fromCodePoint(x[1] === 'x' ? parseInt(x.slice(2), 16) : parseInt(x.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[x];
  });
  const colIdx = ref => { let n = 0; for (const ch of ref.replace(/[0-9]/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let i = u8.length - 22;
    while (i >= 0 && dv.getUint32(i, true) !== 0x06054b50) i--;
    if (i < 0) throw new Error('not a zip');
    const n = dv.getUint16(i + 10, true);
    let p = dv.getUint32(i + 16, true);
    const files = {};
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const meth = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true),
        nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true),
        lo = dv.getUint32(p + 42, true), name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
      files[name] = { meth, csz, lo };
      p += 46 + nl + el + cl;
    }
    const read = async name => {
      const x = files[name]; if (!x) return null;
      const s = x.lo + 30 + dv.getUint16(x.lo + 26, true) + dv.getUint16(x.lo + 28, true), data = u8.subarray(s, s + x.csz);
      if (x.meth === 0) return dec.decode(data);
      const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter();
      w.write(data); w.close();
      return dec.decode(await new Response(ds.readable).arrayBuffer());
    };
    return { names: Object.keys(files), read };
  }

  g.readXlsx = async function (buf) {
    const z = await unzip(buf);
    const sst = [], ss = await z.read('xl/sharedStrings.xml');
    if (ss) for (const m of ss.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      let t = ''; for (const x of m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) t += x[1];
      sst.push(ent(t));
    }
    const sheet = z.names.includes('xl/worksheets/sheet1.xml') ? 'xl/worksheets/sheet1.xml'
      : z.names.filter(x => /^xl\/worksheets\/sheet\d+\.xml$/.test(x)).sort()[0];
    const xml = await z.read(sheet);
    if (!xml) throw new Error('no worksheet');
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rn = +(/\br="(\d+)"/.exec(rm[1]) || [0, rows.length + 1])[1], row = [];
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const at = cm[1], body = cm[2] || '', ref = (/\br="([A-Z]+\d+)"/.exec(at) || [])[1];
        if (!ref) continue;
        const t = (/\bt="(\w+)"/.exec(at) || [])[1], v = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1];
        let val = null;
        if (t === 's') val = sst[+v] ?? null;
        else if (t === 'inlineStr') val = ent([...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''));
        else if (t === 'str') val = ent(v || '');
        else if (t === 'b') val = v === '1';
        else if (v !== undefined) val = isNaN(+v) ? ent(v) : +v;
        row[colIdx(ref)] = val;
      }
      rows[rn - 1] = row;
    }
    for (let i = 0; i < rows.length; i++) rows[i] = rows[i] || [];
    return rows;
  };

  const en = s => String(s == null ? '' : s).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const nn = v => +en(v).replace(/[,٬،\s]/g, '') || 0;

  g.parseInv = function (rows) {
    const hi = rows.findIndex(r => r && String(r[0] || '').trim() === 'ردیف' && String(r[1] || '').includes('کالا'));
    if (hi < 0) throw new Error('header not found');
    const H = rows[hi].map(x => String(x || '').trim());
    const ix = k => H.findIndex(h => h.includes(k));
    const cS = ix('موجودی'), cB = ix('میانگین خرید'), cP = ix('قیمت فروش');
    let date = '';
    for (const r of rows.slice(0, hi)) { const j = (r || []).findIndex(x => String(x || '').includes('در تاریخ')); if (j >= 0 && r[j + 1]) date = en(r[j + 1]); }
    const items = [], seen = new Set();
    for (const r of rows.slice(hi + 1)) {
      if (!r || !r[1] || !(+en(r[0]) > 0)) continue;
      const name = String(r[1]).replace(/\s+/g, ' ').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      items.push([name, nn(r[cS]), nn(r[cB]), nn(r[cP])]);
    }
    return { date, items };
  };
})(typeof window !== 'undefined' ? window : globalThis);
