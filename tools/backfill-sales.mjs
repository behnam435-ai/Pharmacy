// بازسازی دستی فروش از گزارش‌های شبانه‌ی قبلی (روزهای بدون فروش را پر می‌کند؛ چیزی را بازنویسی نمی‌کند).
// خودکار هم هنگام بالا آمدن سرور اجرا می‌شود. اجرا: node tools/backfill-sales.mjs
import { openAll } from '../server/db.js';
import { backfillSalesFromReports } from '../server/hooks.js';
const dbs = openAll(process.env.DATA_DIR || './data');
const n = await backfillSalesFromReports({ pharmacyDb: dbs.pharmacy, financeDb: dbs.finance });
console.log(`روزهای اضافه‌شده: ${n}`);
dbs.close();
