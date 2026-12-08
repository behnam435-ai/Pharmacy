// شبیه‌ساز API پایگاه داده D1 روی node:sqlite، برای تست واقعی SQL و منطق ذخیره‌سازی
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

export function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  const dir = new URL('../../../db/finance/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(f, dir), 'utf8'));
  }

  function stmt(sql, args = []) {
    return {
      sql, args,
      bind(...a) { return stmt(sql, a); },
      async all() { return { results: sqlite.prepare(sql).all(...args).map((r) => ({ ...r })), success: true }; },
      async first() { const r = sqlite.prepare(sql).get(...args); return r ? { ...r } : null; },
      async run() {
        const r = sqlite.prepare(sql).run(...args);
        return { success: true, meta: { last_row_id: Number(r.lastInsertRowid), changes: Number(r.changes) } };
      },
      _runSync() { return sqlite.prepare(sql).run(...args); },
    };
  }
  return {
    prepare: (sql) => stmt(sql),
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = stmts.map((s) => {
          const r = s._runSync();
          return { success: true, meta: { changes: Number(r.changes) } };
        });
        sqlite.exec('COMMIT');
        return out;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
    _raw: sqlite,
  };
}
