// دو فایل پایگاه داده: pharmacy.db (داروخانه من) و finance.db (مالی). جدا نگه داشته می‌شوند
// تا نام جدول‌ها و شناسه‌ها هیچ‌وقت با هم تداخل نکنند و انتقال اطلاعات از هر دیتابیس قدیمی مستقل بماند.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openD1 } from './d1.js';
import { migrate } from './migrate.js';

const MIG = { pharmacy: new URL('../db/pharmacy/', import.meta.url), finance: new URL('../db/finance/', import.meta.url) };

export function openAll(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const pharmacy = openD1(join(dataDir, 'pharmacy.db'));
  const finance = openD1(join(dataDir, 'finance.db'));
  migrate(pharmacy._raw, MIG.pharmacy);
  migrate(finance._raw, MIG.finance);
  return { pharmacy, finance, close() { pharmacy.close(); finance.close(); } };
}
