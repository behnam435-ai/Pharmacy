// وظایف هفتگی: هر الگوی هفتگی (مجموعهٔ tt) هر هفته یک نمونهٔ مستقل در مجموعهٔ tk می‌سازد.
//  • شناسهٔ نمونه = <الگو>_<تاریخ> و فقط «اگر نبود» ساخته می‌شود؛ پس انجام/عدم انجام یا حذف یک هفته روی هفته‌های دیگر اثر ندارد.
//  • الگوی حذف‌شده یا غیرفعال (act=0) نمونهٔ جدید نمی‌سازد؛ نمونه‌های گذشته دست‌نخورده می‌مانند.
//  • وظایف هفتگی قدیمی (که با «انجام شد» نمونهٔ بعدی می‌ساختند) یک بار به الگو تبدیل می‌شوند؛ خود نمونهٔ باز، اولین هفته است و الگو از هفتهٔ بعد شروع می‌شود.
import { tehranNow } from './finance/lib/time.js';
import { isValidIso } from './util.js';

const addIso = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

export async function materializeWeekly(db, { now = () => new Date() } = {}) {
  const today = tehranNow(now()).date;
  let ts = Date.now(), converted = 0, created = 0;

  // ۱) تبدیل وظایف هفتگی قدیمی که هنوز باز هستند
  const old = await db.prepare("SELECT id, d FROM docs WHERE c='tk' AND del=0").all();
  for (const r of old.results) {
    const d = parse(r.d);
    if (!d || d.rep !== 'weekly' || d.tpl || d.st === 'done' || !isValidIso(d.d) || !d.to) continue;
    const tplId = 'tt_' + r.id;
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO docs(c,id,owner,d,ts,del) VALUES('tt',?1,'',?2,?3,0)")
        .bind(tplId, JSON.stringify({ t: d.t, msg: d.msg || '', to: d.to, start: addIso(d.d, 7), rep: 'weekly', act: 1, legacy: 1 }), ts++),
      db.prepare("UPDATE docs SET d=json_set(d,'$.tpl',?2), ts=?3 WHERE c='tk' AND id=?1").bind(r.id, tplId, ts++),
    ]);
    converted++;
  }

  // ۲) ساخت نمونه‌های هر الگوی فعال تا امروز
  const tpls = await db.prepare("SELECT id, d FROM docs WHERE c='tt' AND del=0").all();
  for (const r of tpls.results) {
    const t = parse(r.d);
    if (!t || t.rep !== 'weekly' || t.act === 0 || !t.to || !t.t || !isValidIso(t.start)) continue;
    for (let day = t.start, n = 0; day <= today && n < 600; day = addIso(day, 7), n++) {
      const res = await db.prepare("INSERT OR IGNORE INTO docs(c,id,owner,d,ts,del) VALUES('tk',?1,?2,?3,?4,0)")
        .bind(`${r.id}_${day}`, t.to, JSON.stringify({ t: t.t, msg: t.msg || '', to: t.to, d: day, rep: 'weekly', st: 'open', tpl: r.id }), ts++).run();
      created += res.meta.changes;
    }
  }
  return { converted, created };
}
