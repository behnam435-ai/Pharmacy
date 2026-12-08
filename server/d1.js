// لایهٔ سازگار با D1 روی node:sqlite (بدون هیچ وابستگی خارجی).
// کد اصلی هر دو اپ از prepare().bind().all()/first()/run() و batch() استفاده می‌کند؛
// این لایه همان رابط را روی یک فایل SQLite محلی فراهم می‌کند تا منطق اپ‌ها دست‌نخورده بماند.
import { DatabaseSync } from 'node:sqlite';

const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
const isReader = (sql) => /^\s*(select|with|pragma|explain)\b/i.test(sql);
const plain = (r) => ({ ...r });

export function openD1(file) {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
  const cache = new Map();
  const prep = (sql) => {
    let s = cache.get(sql);
    if (!s) { if (cache.size > 300) cache.clear(); s = raw.prepare(sql); cache.set(sql, s); }
    return s;
  };

  function stmt(sql, args = []) {
    const a = args.map(norm);
    const exec = () => {
      if (isReader(sql)) return { results: prep(sql).all(...a).map(plain), success: true, meta: {} };
      const r = prep(sql).run(...a);
      return { results: [], success: true, meta: { last_row_id: Number(r.lastInsertRowid), changes: Number(r.changes) } };
    };
    return {
      bind: (...b) => stmt(sql, b),
      all: async () => exec(),
      first: async (col) => {
        const r = prep(sql).get(...a);
        if (!r) return null;
        return col ? r[col] ?? null : plain(r);
      },
      run: async () => exec(),
      _exec: exec,
    };
  }

  return {
    prepare: (sql) => stmt(sql),
    async batch(stmts) {
      raw.exec('BEGIN');
      try {
        const out = stmts.map((s) => s._exec());
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
    async exec(sql) { raw.exec(sql); return { count: 1 }; },
    close() { cache.clear(); raw.close(); },
    _raw: raw,
  };
}
