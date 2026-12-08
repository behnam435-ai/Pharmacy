// وارد کردن خروجی `wrangler d1 export` در فایل دیتابیس محلی. دیتابیس قبلی (آزمایشی) ابتدا کنار گذاشته (پشتیبان) و جایگزین می‌شود؛
// اگر وارد کردن خطا بدهد، وضعیت قبلی برمی‌گردد. اجرای دوباره = انتقال نهایی با داده‌ی تازه، بدون رکورد تکراری.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { openD1 } from './d1.js';
import { migrate } from './migrate.js';

const SKIP_TABLES = new Set(['app_migrations', 'd1_migrations', '_cf_KV', 'sqlite_sequence']);

export function importDump({ dataDir, kind, sql, migrationsDir }) {
  if (!['pharmacy', 'finance'].includes(kind)) throw new Error('kind must be pharmacy or finance');
  mkdirSync(join(dataDir, 'backups'), { recursive: true });
  const target = join(dataDir, `${kind}.db`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const sides = ['', '-wal', '-shm'];
  const moved = [];
  for (const s of sides) {
    if (existsSync(target + s)) { const to = join(dataDir, 'backups', `${kind}-before-import-${stamp}.db${s}`); renameSync(target + s, to); moved.push([target + s, to]); }
  }
  const restore = () => {
    for (const s of sides) rmSync(target + s, { force: true });
    for (const [from, to] of moved) renameSync(to, from);
  };
  try {
    const raw = new DatabaseSync(target);
    raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=OFF; PRAGMA foreign_keys=OFF;');
    raw.exec(sql);                       // فایل خروجی D1 خودش تراکنش/ترتیب جدول‌ها را مدیریت می‌کند
    for (const t of SKIP_TABLES) if (t !== 'sqlite_sequence') raw.exec(`DROP TABLE IF EXISTS "${t}"`);
    raw.close();
    const db = openD1(target);
    const applied = migrate(db._raw, migrationsDir);    // جدول‌های جدید اپ یکپارچه روی داده‌ی وارد‌شده
    const check = db._raw.prepare('PRAGMA integrity_check').get();
    const tables = db._raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != 'app_migrations' ORDER BY name").all();
    const counts = {};
    for (const { name } of tables) counts[name] = db._raw.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get().n;
    db.close();
    if (check.integrity_check !== 'ok') throw new Error('integrity_check failed: ' + check.integrity_check);
    return { counts, applied, backups: moved.map(([, to]) => to) };
  } catch (e) {
    restore();
    throw e;
  }
}
