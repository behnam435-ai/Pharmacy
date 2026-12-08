// اجرای فایل‌های db/<name>/*.sql به ترتیب نام؛ هر فایل فقط یک بار (جدول app_migrations).
import { readdirSync, readFileSync } from 'node:fs';

export function migrate(raw, dir) {
  raw.exec('CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  const done = new Set(raw.prepare('SELECT name FROM app_migrations').all().map((r) => r.name));
  const applied = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    raw.exec('BEGIN');
    try {
      raw.exec(readFileSync(new URL(f, dir), 'utf8'));
      raw.prepare('INSERT INTO app_migrations (name, at) VALUES (?, ?)').run(f, Date.now());
      raw.exec('COMMIT');
      applied.push(f);
    } catch (e) {
      raw.exec('ROLLBACK');
      throw new Error(`migration ${f} failed: ${e.message}`);
    }
  }
  return applied;
}
