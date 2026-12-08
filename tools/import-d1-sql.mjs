// اجرا:  node tools/import-d1-sql.mjs pharmacy pharmacy-db.sql
//        node tools/import-d1-sql.mjs finance  cheques-db.sql
import { readFileSync } from 'node:fs';
import { importDump } from '../server/import.js';
const [kind, file] = process.argv.slice(2);
if (!kind || !file) { console.error('usage: node tools/import-d1-sql.mjs <pharmacy|finance> <export.sql>'); process.exit(1); }
const dir = new URL(`../db/${kind}/`, import.meta.url);
const r = importDump({ dataDir: process.env.DATA_DIR || './data', kind, sql: readFileSync(file, 'utf8'), migrationsDir: dir });
console.log('وارد شد. تعداد رکورد هر جدول:'); console.table(r.counts);
if (r.backups.length) console.log('دیتابیس قبلی در این مسیر نگه داشته شد:', r.backups.join(', '));
