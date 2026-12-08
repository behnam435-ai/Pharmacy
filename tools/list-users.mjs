// فهرست کاربران دیتابیس: node tools/list-users.mjs   (برای پیدا کردن شناسه‌ی درست ورود، مثلاً بعد از وارد کردن خروجی SQL)
import { openAll } from '../server/db.js';
const dbs = openAll(process.env.DATA_DIR || './data');
const rows = dbs.pharmacy._raw.prepare('SELECT id, name, role, active FROM users ORDER BY role, id').all();
console.table(rows.map((r) => ({ 'شناسه ورود': r.id, نام: r.name, نقش: r.role, فعال: r.active ? 'بله' : 'خیر' })));
const lock = dbs.pharmacy._raw.prepare('SELECT COUNT(*) AS n FROM fails').get().n;
if (lock) console.log(`توجه: ${lock} رکورد «قفل ورود» وجود دارد (بعد از چند رمز اشتباه، ورود ۱۵ دقیقه قفل می‌شود). set-password آن‌ها را پاک می‌کند.`);
for (const r of rows) if (r.id !== r.id.toLowerCase()) console.log(`هشدار: شناسه‌ی «${r.id}» حروف بزرگ دارد؛ ورود همیشه با حروف کوچک بررسی می‌شود.`);
dbs.close();
