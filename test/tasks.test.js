import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openAll } from '../server/db.js';
import { materializeWeekly } from '../server/tasks.js';

const mk = () => openAll(mkdtempSync(join(tmpdir(), 'tk-')));
const at = (iso) => () => new Date(iso + 'T09:00:00+03:30');
const addTpl = (db, id, d, del = 0) => db.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('tt',?,'',?,1,?)").run(id, JSON.stringify(d), del);
const tks = (db) => db.prepare("SELECT id, owner, d, del FROM docs WHERE c='tk' ORDER BY id").all().map((r) => ({ ...r, d: JSON.parse(r.d) }));

test('الگوی هفتگی هر هفته یک نمونهٔ مستقل می‌سازد و دوباره‌اجرا تکراری نمی‌سازد', async () => {
  const dbs = mk(); const db = dbs.pharmacy;
  addTpl(db._raw, 'T1', { t: 'نظافت', to: 'sama', start: '2026-11-07', rep: 'weekly', act: 1 });
  const r1 = await materializeWeekly(db, { now: at('2026-11-24') });
  assert.equal(r1.created, 3);                                 // ۷ آبان، ۱۴ و ۲۱ آذر... یعنی 2026-11-07/14/21
  assert.deepEqual(tks(db._raw).map((x) => x.d.d), ['2026-11-07', '2026-11-14', '2026-11-21']);
  assert.equal(tks(db._raw)[0].owner, 'sama');
  const r2 = await materializeWeekly(db, { now: at('2026-11-24') });
  assert.equal(r2.created, 0);
  const r3 = await materializeWeekly(db, { now: at('2026-11-28') });
  assert.equal(r3.created, 1);
  dbs.close();
});

test('انجام‌دادن یا حذف یک هفته روی هفته‌های دیگر اثر ندارد و نمونهٔ حذف‌شده دوباره ساخته نمی‌شود', async () => {
  const dbs = mk(); const db = dbs.pharmacy;
  addTpl(db._raw, 'T1', { t: 'انبار', to: 'sama', start: '2026-11-07', rep: 'weekly', act: 1 });
  await materializeWeekly(db, { now: at('2026-11-24') });
  db._raw.prepare("UPDATE docs SET d=json_set(d,'$.st','done') WHERE id='T1_2026-11-07'").run();
  db._raw.prepare("UPDATE docs SET del=1 WHERE id='T1_2026-11-14'").run();
  await materializeWeekly(db, { now: at('2026-11-24') });
  const L = tks(db._raw);
  assert.equal(L.length, 3);
  assert.equal(L.find((x) => x.id.endsWith('11-07')).d.st, 'done');
  assert.equal(L.find((x) => x.id.endsWith('11-14')).del, 1);
  assert.equal(L.find((x) => x.id.endsWith('11-21')).d.st, 'open');
  dbs.close();
});

test('الگوی غیرفعال یا حذف‌شده نمونهٔ جدید نمی‌سازد؛ سوابق می‌مانند', async () => {
  const dbs = mk(); const db = dbs.pharmacy;
  addTpl(db._raw, 'T1', { t: 'الف', to: 'sama', start: '2026-11-07', rep: 'weekly', act: 1 });
  await materializeWeekly(db, { now: at('2026-11-15') });
  assert.equal(tks(db._raw).length, 2);
  db._raw.prepare("UPDATE docs SET d=json_set(d,'$.act',0) WHERE id='T1'").run();
  await materializeWeekly(db, { now: at('2026-12-30') });
  assert.equal(tks(db._raw).length, 2);
  addTpl(db._raw, 'T2', { t: 'ب', to: 'sama', start: '2026-11-07', rep: 'weekly', act: 1 }, 1);
  await materializeWeekly(db, { now: at('2026-12-30') });
  assert.equal(tks(db._raw).length, 2);
  dbs.close();
});

test('وظیفهٔ هفتگی قدیمی (باز) یک بار به الگو تبدیل می‌شود، بدون تکرار؛ ماهانه و یک‌بار دست‌نخورده', async () => {
  const dbs = mk(); const db = dbs.pharmacy;
  const ins = (id, d) => db._raw.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('tk',?,?,?,1,0)").run(id, d.to, JSON.stringify(d));
  ins('a1', { t: 'هفتگی قدیمی', to: 'navid', d: '2026-11-21', rep: 'weekly', st: 'open' });
  ins('a2', { t: 'ماهانه', to: 'navid', d: '2026-11-01', rep: 'monthly', st: 'open' });
  ins('a3', { t: 'هفتگی انجام‌شده', to: 'navid', d: '2026-11-14', rep: 'weekly', st: 'done' });
  const r = await materializeWeekly(db, { now: at('2026-11-24') });
  assert.equal(r.converted, 1);
  assert.equal(r.created, 0);                                    // a1 خودش اولین نمونه است (۲۱ آبان)
  const again = await materializeWeekly(db, { now: at('2026-11-24') });
  assert.deepEqual(again, { converted: 0, created: 0 });
  assert.equal(JSON.parse(db._raw.prepare("SELECT d FROM docs WHERE id='a1'").get().d).tpl, 'tt_a1');
  assert.equal(tks(db._raw).length, 3);
  const r2 = await materializeWeekly(db, { now: at('2026-11-29') });
  assert.equal(r2.created, 1);                                   // ۲۸ آبان
  dbs.close();
});
