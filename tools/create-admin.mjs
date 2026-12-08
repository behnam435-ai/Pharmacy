// برای نصب تازه (بدون انتقال داده): node tools/create-admin.mjs "<رمز حداقل ۸ کاراکتر>"
import { openAll } from '../server/db.js';
import { pbk, rnd } from '../server/pw.js';
const pw = process.argv[2] || '';
if (pw.length < 8) { console.error('رمز مدیر باید حداقل ۸ کاراکتر باشد'); process.exit(1); }
const dbs = openAll(process.env.DATA_DIR || './data');
const raw = dbs.pharmacy._raw, now = Date.now(), salt = rnd(16);
raw.prepare("INSERT OR IGNORE INTO users(id,name,role,salt,hash,active) VALUES('admin','بهزاد','admin',?,?,1)").run(salt, await pbk(pw, salt));
raw.prepare("INSERT OR IGNORE INTO docs(c,id,owner,d,ts,del) VALUES('cfg','admin','',?,?,0)").run(JSON.stringify({ perm: { att: 1, lv: 1, rp: 1, ex: 1, sh: 1 }, quota: 0, usedBase: 0, zn: [1, 2, 3], hd: 0 }), now);
raw.prepare("INSERT OR IGNORE INTO docs(c,id,owner,d,ts,del) VALUES('cfg','site','',?,?,0)").run(JSON.stringify({ rotStart: '2026-11-22', rotOrder: [], radius: 150, unit: 'ریال' }), now);
dbs.close();
console.log('کاربر admin ساخته شد (اگر از قبل وجود داشت، تغییری نکرد).');
