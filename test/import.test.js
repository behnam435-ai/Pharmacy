import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importDump } from '../server/import.js';
import { openAll } from '../server/db.js';

const DUMP = `PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE users(id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', salt TEXT NOT NULL, hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
INSERT INTO users VALUES('admin','دکتر صبری','admin','aa','bb',1);
INSERT INTO users VALUES('navid','نوید','staff','cc','dd',1);
CREATE TABLE sessions(th TEXT PRIMARY KEY, uid TEXT NOT NULL, exp INTEGER NOT NULL);
CREATE TABLE docs(c TEXT NOT NULL, id TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', d TEXT NOT NULL, ts INTEGER NOT NULL, del INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(c,id));
INSERT INTO docs VALUES('sh','s1','navid','{"n":"it''s ; tricky\\nline"}',5,0);
CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT);
INSERT INTO d1_migrations VALUES(1,'x');
`;
const MIGS = new URL('../db/pharmacy/', import.meta.url);

test('خروجی به‌سبک D1 وارد می‌شود: داده حفظ، جدول‌های ناخواسته حذف، جدول‌های ناقص کامل می‌شوند', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'imp-'));
  const r = importDump({ dataDir, kind: 'pharmacy', sql: DUMP, migrationsDir: MIGS });
  assert.equal(r.counts.users, 2);
  assert.equal(r.counts.docs, 1);
  assert.ok('files' in r.counts && 'fails' in r.counts, 'جدول‌های جاافتاده ساخته شوند');
  assert.ok(!('d1_migrations' in r.counts));
  const dbs = openAll(dataDir);
  const row = dbs.pharmacy._raw.prepare("SELECT d FROM docs WHERE c='sh'").get();
  assert.equal(JSON.parse(row.d).n, "it's ; tricky\nline");
  dbs.close();
});

test('انتقال دوباره (نهایی) داده‌ی آزمایشی را کامل جایگزین می‌کند و پشتیبان می‌ماند', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'imp-'));
  importDump({ dataDir, kind: 'pharmacy', sql: DUMP, migrationsDir: MIGS });
  const dbs = openAll(dataDir);
  dbs.pharmacy._raw.prepare("INSERT INTO users VALUES('test','آزمایشی','staff','x','y',1)").run();
  dbs.close();
  const r = importDump({ dataDir, kind: 'pharmacy', sql: DUMP, migrationsDir: MIGS });
  assert.equal(r.counts.users, 2, 'کاربر آزمایشی نباید بماند');
  assert.ok(readdirSync(join(dataDir, 'backups')).some((f) => f.startsWith('pharmacy-before-import')));
});

test('فایل خراب: خطا می‌دهد و دیتابیس قبلی دست‌نخورده برمی‌گردد', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'imp-'));
  importDump({ dataDir, kind: 'pharmacy', sql: DUMP, migrationsDir: MIGS });
  assert.throws(() => importDump({ dataDir, kind: 'pharmacy', sql: 'CREATE TABLE broken(', migrationsDir: MIGS }));
  const dbs = openAll(dataDir);
  assert.equal(dbs.pharmacy._raw.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
  dbs.close();
});
