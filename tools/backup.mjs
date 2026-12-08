// پشتیبان سازگار (بدون توقف سرور): node tools/backup.mjs   → data/backups/<نام>-<زمان>.db
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const dir = process.env.DATA_DIR || './data', out = join(dir, 'backups');
mkdirSync(out, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
for (const n of ['pharmacy', 'finance']) {
  const db = new DatabaseSync(join(dir, n + '.db'));
  db.exec(`VACUUM INTO '${join(out, `${n}-${stamp}.db`).replace(/'/g, "''")}'`);
  db.close();
  console.log('saved', join(out, `${n}-${stamp}.db`));
}
