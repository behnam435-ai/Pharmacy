// بازنشانی رمز یک کاربر: node tools/set-password.mjs <شناسه‌ی ورود> "<رمز جدید حداقل ۸ کاراکتر>"
// شناسه را می‌توانید با node tools/list-users.mjs ببینید. حروف بزرگ/کوچک مهم نیست. قفل ورود (بعد از رمز اشتباه) هم پاک می‌شود.
import { openAll } from '../server/db.js';
import { pbk, rnd } from '../server/pw.js';
const [id, pw] = process.argv.slice(2);
if (!id || !pw || pw.length < 8) { console.error('usage: node tools/set-password.mjs <userId> "<password ≥ 8 chars>"'); process.exit(1); }
const dbs = openAll(process.env.DATA_DIR || './data'), raw = dbs.pharmacy._raw;
const row = raw.prepare('SELECT id FROM users WHERE lower(id)=lower(?)').get(id);
if (!row) {
  console.log('کاربری با این شناسه پیدا نشد. شناسه‌های موجود:');
  console.log(raw.prepare('SELECT id FROM users ORDER BY id').all().map((r) => r.id).join('، '));
  dbs.close(); process.exit(2);
}
const salt = rnd(16);
raw.prepare('UPDATE users SET salt=?, hash=?, active=1 WHERE id=?').run(salt, await pbk(pw, salt), row.id);
raw.prepare('DELETE FROM sessions WHERE uid=?').run(row.id);
raw.prepare('DELETE FROM fails').run();
dbs.close();
console.log(`رمز «${row.id}» عوض شد و کاربر فعال است. حالا با شناسه‌ی «${row.id.toLowerCase()}» وارد شوید.`);
