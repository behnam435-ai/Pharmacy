// ساخت پوشهٔ data و دو دیتابیس خالی (با جدول‌ها). اجرا: node tools/init.mjs
import { openAll } from '../server/db.js';
const dbs = openAll(process.env.DATA_DIR || './data');
dbs.close();
console.log('دیتابیس‌ها آماده است:', process.env.DATA_DIR || './data');
