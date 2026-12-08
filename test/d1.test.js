import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openD1 } from '../server/d1.js';

const mk = () => openD1(join(mkdtempSync(join(tmpdir(), 'd1-')), 't.db'));

test('پارامترهای شماره‌دار (?1 ?2) و upsert مثل D1 کار می‌کنند', async () => {
  const db = mk();
  await db.exec('CREATE TABLE f(k TEXT PRIMARY KEY, n INTEGER, t INTEGER)');
  const up = 'INSERT INTO f(k,n,t) VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN ?2-t>900000 THEN 1 ELSE n+1 END,t=?2';
  await db.prepare(up).bind('a', 1000).run();
  await db.prepare(up).bind('a', 2000).run();
  assert.equal((await db.prepare('SELECT n FROM f WHERE k=?1').bind('a').first()).n, 2);
  assert.equal(await db.prepare('SELECT n FROM f WHERE k=?').bind('a').first('n'), 2);
});

test('batch اتمیک است و با خطا کامل برمی‌گردد', async () => {
  const db = mk();
  await db.exec('CREATE TABLE x(id INTEGER PRIMARY KEY, v TEXT NOT NULL)');
  await assert.rejects(db.batch([
    db.prepare('INSERT INTO x(v) VALUES(?)').bind('ok'),
    db.prepare('INSERT INTO x(v) VALUES(?)').bind(null),
  ]));
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM x').first()).n, 0);
  const r = await db.batch([db.prepare('INSERT INTO x(v) VALUES(?)').bind('a'), db.prepare('SELECT v FROM x')]);
  assert.equal(r[1].results[0].v, 'a');
});

test('undefined به NULL تبدیل می‌شود و last_row_id برمی‌گردد', async () => {
  const db = mk();
  await db.exec('CREATE TABLE y(id INTEGER PRIMARY KEY, v TEXT)');
  const r = await db.prepare('INSERT INTO y(v) VALUES(?)').bind(undefined).run();
  assert.equal(r.meta.last_row_id, 1);
  assert.equal(r.meta.changes, 1);
});
