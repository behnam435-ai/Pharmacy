// آزمون منطق فرانت «داروخانه من» بدون مرورگر: core.js و تب‌ها در یک VM با DOM ساختگی اجرا می‌شوند.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { pbk, rnd } from '../server/pw.js';

const pub = (f) => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');

function load() {
  const els = {};
  const doc = {
    getElementById: (id) => els[id] || (els[id] = { value: '', innerHTML: '', style: {}, textContent: '' }),
    addEventListener() {}, createElement: () => ({ style: {}, remove() {} }), head: { appendChild() {} }, body: { appendChild() {} },
    activeElement: null, hidden: false,
  };
  const ctx = vm.createContext({
    document: doc, window: { scrollTo() {}, print() {}, addEventListener() {} }, navigator: { onLine: false }, console, Intl, Date, Math, JSON, Map, Set, Array, Object, String, Number, RegExp, Promise,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, crypto: globalThis.crypto, confirm: () => true, prompt: () => '', alert() {},
    scrollTo() {}, fetch: () => Promise.reject(new Error('no net')), Notification: undefined,
  });
  for (const f of ['core.js', 'tabs/staff.js', 'tabs/admin.js', 'tabs/expiry.js']) vm.runInContext(pub(f), ctx, { filename: f });
  const run = (code) => vm.runInContext(code, ctx);
  return { run, ctx };
}
const setup = (run, me, extra = '') => run(`
  ME = ${JSON.stringify(me)}; D = {}; USERS = [
    {id:'admin',name:'دکتر',role:'admin'},{id:'navid',name:'نوید',role:'staff'},{id:'sama',name:'سما',role:'staff'},{id:'setayesh',name:'ستایش',role:'staff'}];
  D.cfg = new Map([['navid',{c:'cfg',id:'navid',d:{perm:{sh:1,ex:1,rp:1},hd:1,zn:[1]},ts:1}],['sama',{c:'cfg',id:'sama',d:{perm:{sh:1,ex:1},hd:0,zn:[1]},ts:1}],['site',{c:'cfg',id:'site',d:{},ts:1}]]);
  ${extra}`);
const doc = (run, c, id, d) => run(`(D['${c}'] || (D['${c}'] = new Map())).set('${id}', {c:'${c}', id:'${id}', d:${JSON.stringify(d)}, ts:Date.now()})`);

test('پرسنل: ثبت کسری ذخیره‌ی محلی می‌شود، نوار ارسال و برچسب «ارسال‌نشده» دارد', () => {
  const { run } = load();
  setup(run, { id: 'sama', name: 'سما', role: 'staff' });
  run("S.pick = 'LAMOTRIGINE 100MG'; $('sc').value = '2'; F.sa();");
  const html = run('V.sh()');
  assert.match(html, /ثبت و ارسال/);
  assert.match(html, /۱ مورد ارسال‌نشده/);
  assert.match(html, /LAMOTRIGINE 100MG/);
  assert.match(html, /در انتظار بررسی/);
  assert.equal(run("A('sh').length"), 1);
  run("D.sh.forEach(x => x.dirty = 0)");
  assert.match(run('V.sh()'), /همه‌ی موارد ارسال شده/);
});

test('مسئول شیفت: وضعیت را خودش می‌گذارد؛ «موجود» برای مدیر نمی‌رود، تکراری علامت می‌خورد', () => {
  const { run } = load();
  setup(run, { id: 'navid', name: 'نوید', role: 'staff' });
  assert.match(run('V.sh()'), /کم‌موجودی/);
  assert.equal(run("S.pick = 'A'; F.sa()"), undefined);                      // بدون وضعیت ثبت نمی‌شود
  assert.equal(run("A('sh').length"), 0);
  run("S.hst = 'low'; S.pick = 'DRUG X'; F.sa(); S.pick = 'DRUG Y'; S.hst = 'in'; F.sa();");
  assert.equal(run("shOpen().map(x => x.n).join()"), 'DRUG X');              // فقط کم‌موجودی/ناموجود
  run("S.hst = 'out'; S.pick = ' drug x '; F.sa();");                       // دوباره‌ی همان قلم: تکراری
  assert.equal(run("A('sh').filter(x => x.dup).length"), 1);
  assert.equal(run("shOpen().length"), 1);                                   // فهرست باز دو بار نمی‌شود
});

test('گزارش پرسنل: قلمِ موجود در فهرست باز مدیر «کسری تکراری» می‌شود و دکمه‌ی وضعیت ندارد', () => {
  const { run } = load();
  setup(run, { id: 'navid', name: 'نوید', role: 'staff' });
  doc(run, 'sh', 's1', { n: 'DRUG X', u: 'navid', day: '2026-11-24', st: 'out', at: 1 });
  doc(run, 'sh', 's2', { n: 'drug x', u: 'sama', day: '2026-11-24' });
  doc(run, 'sh', 's3', { n: 'DRUG Z', u: 'sama', day: '2026-11-24' });
  const html = run('shHead()');
  assert.equal(run("G('sh','s2').dup"), 1);
  assert.equal(run("G('sh','s3').dup"), undefined);
  assert.match(html, /۱ مورد بررسی‌نشده/);
  assert.match(html, /کسری تکراری/);
  assert.equal((html.match(/data-c="shs"/g) || []).length, 3);               // فقط DRUG Z دکمه دارد (۳ وضعیت)
});

test('سفارش جدید مدیر: شرکت و مدت چک؛ خواندن کسری با موجودی/فروش/کمبود؛ تعداد اختیاری؛ ثبت در تاریخچه و خروج از کسری‌ها', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  run(`FINST = 2; FIN = new Map([[genericKey('LAMOTRIGINE 100MG ( LAMICTAL ) - TABLET').toUpperCase(), {stock: 10, sales: 40}]]);`);
  doc(run, 'sh', 's1', { n: 'LAMOTRIGINE 100MG ( LAMICTAL ) - TABLET', u: 'navid', day: '2026-11-24', st: 'low', at: 1 });
  doc(run, 'sh', 's2', { n: 'lamotrigine 100mg ( lamictal ) - tablet', u: 'sama', day: '2026-11-24', dup: 1 });
  doc(run, 'sh', 's3', { n: 'UNKNOWN THING', u: 'navid', day: '2026-11-24', st: 'out', at: 1 });
  doc(run, 'cfg', 'anbar', { perm: {}, zn: [], wm: 1 });
  run("USERS.push({ id: 'anbar', name: 'انبار', role: 'staff' })");
  run("A('sh').forEach(x => { const k = genericKey(x.n).toUpperCase(); if (!FIN.has(k)) FINMISS.add(k); })");
  let html = run('V.ord()');
  assert.match(html, /\+ شروع سفارش/); assert.match(html, /هنوز سفارشی ثبت نشده/);
  run('F.odStart()'); html = run('V.ord()');
  assert.match(html, /placeholder="نام شرکت پخش"/); assert.match(html, /placeholder="مدت چک \(روز\)"/);
  assert.match(html, /موجودی فعلی: <b>۱۰<\/b> · فروش ۳ ماهه: <b>۴۰<\/b> · کمبود: <b>۳۰<\/b>/);
  assert.equal((html.match(/data-c="odAddSh"/g) || []).length, 2);
  run("F.odSave()");                                                              // بدون شرکت: رد
  assert.equal(run("A('od').length"), 0);
  run("F.odSet('پخش البرز', 'co'); F.odSet('45', 'days'); F.odE('3', 's' + nrm('LAMOTRIGINE 100MG ( LAMICTAL ) - TABLET'), 'q'); F.odAddSh(nrm('LAMOTRIGINE 100MG ( LAMICTAL ) - TABLET')); F.odAddSh(nrm('UNKNOWN THING'))");
  assert.equal(run('odS().items.length'), 2);
  assert.equal(run('odS().items[1].q'), 0);                                       // بدون تعداد هم اضافه می‌شود
  run("odS().items.push({ key: 'f1', n: 'چیزی که پیدا نشد', q: 0, t: '', free: 1 }); F.odSave()");
  const o = run("A('od')[0]");
  assert.equal(o.co, 'پخش البرز'); assert.equal(o.days, 45); assert.equal(o.items.length, 3);
  assert.equal(run("A('sh').filter(x => x.ord).length"), 3);                      // کسری‌های سفارش‌شده (با تکراری) بسته می‌شوند
  assert.equal(run("ordL().length"), 0);
  assert.equal(run("A('nt').filter(n => n.to === 'anbar').length"), 1);          // اعلان برای مسئول انبار
  html = run('V.ord()'); assert.match(html, /پخش البرز/); assert.match(html, /۳ قلم/);
  run(`F.odTog('${o.id}')`); assert.match(run('V.ord()'), /ثبت دستی/);
});

test('مسئول انبار: تب کسری با «مشاهده سفارشات» فقط‌خواندنی؛ مدیر می‌تواند سفارش را حذف کند', () => {
  const { run } = load();
  setup(run, { id: 'anbar', name: 'انبار', role: 'staff' });
  doc(run, 'cfg', 'anbar', { perm: {}, zn: [], wm: 1 });
  doc(run, 'od', 'o1', { co: 'کاسپین', days: 30, day: run('today()'), by: 'admin', items: [{ n: 'دارو', q: 5, t: 'فوری' }, { n: 'دارو ۲', q: 0, t: '' }] });
  run("READY.staff = 1; READY.admin = 1; READY.expiry = 1; S.tab = 'sh'; render();");
  const nav = run("$('app').innerHTML");
  assert.match(nav, /<span>کسری<\/span>/);
  const h = run('V.sh()');
  assert.match(h, /مشاهده سفارشات/); assert.match(h, /کاسپین/); assert.ok(!h.includes('حذف سفارش'));
  run("F.odTog('o1')"); assert.match(run('V.sh()'), /فوری/);
});

test('وظایف مدیر (طرح جدید): ترتیب تقویم ← دکمه افزودن ← فهرست؛ گروه‌بندی بر اساس کاربر؛ بدون ساعت', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  const t = run('today()'), y = run("addD(today(), -1)");
  let n = 0; const tk = (to, d, title) => doc(run, 'tk', 'k' + n++, { t: title, to, d, st: 'open', rep: 'once' });
  tk('sama', t, 'A1'); tk('navid', t, 'B1'); tk('sama', t, 'A2'); tk('navid', y, 'دیروز'); tk('setayesh', t, 'C1');
  const html = run('V.tk()');
  const pos = (s) => html.indexOf('>' + s + '<');
  assert.ok(pos('A1') > 0 && pos('B1') > 0 && pos('C1') > 0);
  assert.equal(pos('دیروز'), -1);                                             // پیش‌فرض فقط امروز
  const order = [...html.matchAll(/class="tku">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(order, ['نوید', 'سما', 'ستایش']);                         // هر کاربر یک گروه؛ وظایف او پشت‌سر هم
  assert.ok(html.indexOf('انتخاب پرسنل') < html.indexOf('class="jc dots"'));
  assert.ok(html.indexOf('class="jc dots"') < html.indexOf('افزودن وظیفه'));
  assert.ok(html.indexOf('افزودن وظیفه') < html.indexOf('class="tku"'));
  assert.ok(!/[0-9۰-۹]{1,2}:[0-9۰-۹]{2}/.test(html), 'هیچ ساعتی نباید در صفحه‌ی وظایف باشد');
  run(`F.calPick('tk', addD(today(), -1))`);
  const old = run('V.tk()');
  assert.match(old, />دیروز</);
  assert.ok(!old.includes('>A1<'));
  assert.match(old, /class="jc dots"/);                                        // تقویم با تغییر روز سر جایش می‌ماند
  run(`F.calPick('tk', addD(today(), 3))`);
  assert.match(run('V.tk()'), /برای این روز وظیفه‌ای ثبت نشده است/);
  assert.match(run('V.tk()'), /افزودن وظیفه/);                                  // دکمه با فهرست خالی هم هست
  run("F.tkToday(); F.tkW('sama')");                                           // فیلتر پرسنل
  const f = run('V.tk()');
  assert.ok(f.includes('>A1<') && !f.includes('>B1<') && !f.includes('>C1<'));
});

test('وظایف مدیر: ثبت از Bottom Sheet برای چند نفر، وظیفه‌ی مستقل برای هر نفر؛ انجام شد و حذف با تأیید', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  run("F.tkOpen()");
  assert.match(run('V.tk()'), /ثبت و ارسال وظیفه/);
  run('F.tkSave()');                                                           // بدون پرسنل/عنوان ثبت نمی‌شود
  assert.equal(run("A('tk').length"), 0);
  run("F.tfTo('sama'); F.tfTo('navid'); F.tfSet('کنترل موجودی', 't'); F.tfSet('توضیح\\nچندخطی', 'msg'); F.tkSave();");
  assert.equal(run("A('tk').length"), 2);
  assert.equal(run("A('tk').map(x => x.to).sort().join()"), 'navid,sama');
  assert.equal(run("A('tk')[0].d"), run('today()'));
  assert.equal(run("A('nt').length"), 2);                                      // اعلان برای هر نفر
  assert.ok(!run('V.tk()').includes('ثبت و ارسال وظیفه'));                      // بعد از ثبت، sheet بسته است
  const id = run("A('tk')[0].id");
  run(`F.tkDone('${id}')`);
  assert.equal(run(`G('tk', '${id}').st`), 'done');
  run(`F.tdel('${id}')`);
  assert.equal(run("A('tk').length"), 1);
});

test('وظیفه‌ی هفتگی جدید: الگو ساخته می‌شود (نه نمونه‌ی مستقیم)؛ حذف الگو، نمونه‌ها را نگه می‌دارد', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  run(`F.tkOpen(); F.tfTo('sama'); F.tfSet('نظافت', 't'); F.tfSet('weekly', 'rep'); F.tkSave();`);
  assert.equal(run("A('tt').length"), 1);
  assert.equal(run("A('tk').length"), 0);
  assert.match(run('V.tk()'), /وظایف هفتگی تکرارشونده/);
  doc(run, 'tk', 'inst1', { t: 'نظافت', to: 'sama', d: run('today()'), rep: 'weekly', st: 'open', tpl: 'x' });
  run("F.ttDel(A('tt')[0].id)");
  assert.equal(run("A('tt').length"), 0);
  assert.equal(run("A('tk').length"), 1);
});

test('داشبورد مدیر (طرح جدید): اعداد از داده‌ی واقعی؛ پیشرفت ناحیه = بررسی‌شده ÷ کل؛ فعالیت‌ها از سابقه‌ی عملیات (نه ورود)', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  const t = run('today()');
  doc(run, 'att', 'a1', { u: 'navid', day: t, in: Date.now() });
  doc(run, 'lv', 'l1', { u: 'sama', day: t, t: 'd', st: 'p' });
  doc(run, 'cfg', 'site', { rotStart: run('addD(today(), -42)') });                  // دوره‌ی جاری = ۳ (هر ۱۴ روز)
  [1, 1, 1, 1].forEach((z, i) => doc(run, 'ex', 'e' + i, { z, n: 'D' + i, m: 12, y: 2030, c: 2, k: 1, ap: 2, kp: i < 3 ? 3 : 2, u: 'navid' }));   // ۳ از ۴ قلم در این دوره بررسی شده
  doc(run, 'ex', 'e9', { z: 1, n: 'گذشته', m: 1, y: 2020, c: 1, ap: 1, kp: 2, st: 'exp', stp: 3, u: 'navid' });     // تاریخ‌گذشته: از مخرج بیرون می‌رود
  doc(run, 'lg', 'g1', { t: 'نوید گزارش شبانه فرستاد', w: Date.now() - 2000, u: 'navid' });
  doc(run, 'lg', 'g2', { t: 'تنظیم hd برای نوید تغییر کرد', w: Date.now(), u: 'admin' });
  doc(run, 'rp', 'navid_' + t, { u: 'navid', day: t, sub: Date.now() });
  const html = run('V.dash()');
  assert.match(html, /۱ از ۳/);                                                // ۱ حاضر از ۳ پرسنل
  assert.match(html, /۷۵٪/);                                                  // ناحیه ۱: ۳ از ۴ قلم
  assert.match(html, /ناحیه ۲ — ثبت نشده/);                                    // بدون داده‌ی جعلی
  assert.match(html, /نوید گزارش شبانه فرستاد/);
  assert.ok(!html.includes('تنظیم hd'));                                      // فعالیت مدیر در فهرست کاربران نیست
  assert.match(html, /ارسال شده/);
  assert.match(html, /ارسال نشده/);
  for (const v of ['dat', 'dlv', 'dlg', 'dal', 'dod', 'dun', 'dzn']) { run(`S.tab='${v}'; S.dz = 1;`); assert.ok(run(`V.${v}()`).length > 50, v); }
  assert.match(run('V.dlv()'), /تأیید/);
  run("S.dtu = 'navid'"); assert.match(run('V.dat()'), /ساعت کار این ماه/);
  assert.match(run('V.dzn()'), /بررسی‌نشده \(۱\)/);
});

test('ادغام «حضور» و «مرخصی»: یک تب با ثبت ورود/خروج در بالا و مرخصی پایین‌تر؛ منوی پایین یک تب دارد', () => {
  const { run } = load();
  setup(run, { id: 'sama', name: 'سما', role: 'staff' });
  run("D.cfg.set('sama', {c:'cfg', id:'sama', d:{perm:{att:1, lv:1, rp:1}, quota: 26}, ts:1}); READY.staff = 1; READY.admin = 1; S.tab = 'att'; render();");
  const html = run('V.att()');
  assert.ok(html.indexOf('ثبت ورود') > 0 && html.indexOf('ثبت ورود') < html.indexOf('سقف سالانه'));
  assert.match(html, /<h2>مرخصی<\/h2>/);
  const nav = run("$('app').innerHTML");
  assert.equal((nav.match(/data-c="go" data-a="\[&quot;att&quot;\]"/g) || []).length, 1);
  assert.ok(!nav.includes('&quot;lv&quot;'));
  run("F.go('lv')"); assert.equal(run('S.tab'), 'att');                         // مسیرهای قدیمی به تب ادغام‌شده می‌روند
  run("D.cfg.set('sama', {c:'cfg', id:'sama', d:{perm:{lv:1}, quota: 26}, ts:1}); S.tab='att'; render();");   // فقط دسترسی مرخصی: تب «حضور» با بخش مرخصی
  assert.ok(!run('V.att()').includes('ثبت ورود') && run('V.att()').includes('سقف سالانه'));
});

test('هدر و منوی ادمین: هدر فشرده، عنوان صفحه، نشان اعلان؛ صفحه‌ی جزئیات داشبورد تب داشبورد را فعال نگه می‌دارد', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'nt', 'n1', { to: 'admin', t: 'x', r: 0, w: Date.now() });
  run("READY.admin = 1; READY.staff = 1; READY.expiry = 1; S.tab = 'dat'; render();");
  const h = run("$('app').innerHTML");
  assert.match(h, /class="hd"/);
  assert.match(h, /<b>دکتر<\/b>/);
  assert.match(h, /class="bd">۱</);
  assert.match(h, /class="on"[^>]*data-a="\[&quot;dash&quot;\]"/);
});


test('گزارش‌های شبانه (طرح جدید): ۱۴ روز اخیر پیش‌فرض؛ نشان‌ها کارت را با همان بخش باز می‌کنند (چک‌لیست، ریز صندوق)', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  const t = run('today()'), old = run('addD(today(), -20)');
  doc(run, 'rp', 'r1', { u: 'navid', day: t, ck: { 0: 1 }, tasks: [{ t: 'سفارش', res: 'n', why: 'x'.repeat(120) }], nt: 'یادداشت', cash: { p1: 1000, p2: 2000, nq: 3000, cd: 4000, ex: [{ d: 'چای', s: 'نقد', a: 500 }] } });
  doc(run, 'rp', 'r2', { u: 'sama', day: old, ck: {}, tasks: [] });
  let h = run('V.arp()');
  assert.match(h, /۱ گزارش/);                                               // گزارش ۲۰ روز پیش در بازه‌ی پیش‌فرض نیست
  assert.match(h, /چک‌لیست ۱\/۲/);
  assert.match(h, /وظایف ۰\/۱/);
  assert.ok(!h.includes('پوز ۱') && !h.includes('کسری ارسال شد'));          // کارت بسته: جزئیات نیست
  run("F.rpB('r1', 'cash')");
  h = run('V.arp()');
  assert.match(h, /پوز ۱/);
  assert.match(h, /جمع مخارج/);
  assert.ok(!h.includes('کسری ارسال شد'));                                  // فقط بخش لمس‌شده باز است
  run("F.rpB('r1', 'ck')");
  assert.match(run('V.arp()'), /کسری ارسال شد/);
  run("F.rpB('r1', 'tk')");
  assert.match(run('V.arp()'), /class="clmp"/);                              // متن بلند جمع‌شده
  run("F.rpL('r1:t0')");
  assert.ok(!run('V.arp()').includes('class="clmp">xxx'));
  run("F.setRf(addD(today(), -30))");
  assert.match(run('V.arp()'), /۲ گزارش/);
  run("F.setRf('one'); F.setRd(addD(today(), -20))");
  assert.match(run('V.arp()'), /۱ گزارش/);
  run("F.setRw('navid')");
  assert.match(run('V.arp()'), /گزارشی در این بازه نیست/);
});

test('انتخاب آزاد تاریخ شمسی: هر سال؛ تاریخ نامعتبر رد می‌شود؛ بازه‌ی دلخواه در گزارش‌ها', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  assert.equal(run('j2iso(1405, 9, 7)'), '2026-11-28');
  assert.equal(run('j2iso(1399, 12, 30)'), '2021-03-20');                    // سال کبیسه
  assert.equal(run('j2iso(1404, 12, 30)'), null);                            // ۱۴۰۴ کبیسه نیست
  assert.equal(run('j2iso(1405, 7, 31)'), null);                             // مهر ۳۱ روز ندارد... ماه ۷ سی‌روزه است
  assert.equal(run('jparts("2021-03-20").join("/")'), '1399/12/30');
  doc(run, 'rp', 'o1', { u: 'navid', day: '2024-05-10', ck: {}, tasks: [] });
  doc(run, 'rp', 'o2', { u: 'navid', day: '2024-06-20', ck: {}, tasks: [] });
  run("F.setRf('r'); F.setRfrom('2024-05-01'); F.setRto('2024-05-31')");
  let h = run('V.arp()'); assert.match(h, /۱ گزارش از/); assert.match(h, /class="wbtn"/);
  run("F.setRf('one'); F.setRd('2024-06-20')"); assert.match(run('V.arp()'), /۱ گزارش در/);
});

test('تنظیمات: سه بخش؛ آپلود اکسل اینجاست و از تاریخ نزدیک رفته؛ فیلد واحد پول نیست؛ تغییر رمز هر کاربر؛ سابقه با فیلتر و «بیشتر»', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'cfg', 'sama', { perm: { att: 1 }, zn: [3], quota: 26 });
  for (let i = 0; i < 12; i++) doc(run, 'lg', 'g' + i, { t: i % 2 ? 'نوید گزارش شبانه فرستاد' : 'لیست موجودی جدید بارگذاری شد', w: Date.now() - i * 1000, u: 'navid' });
  let h = run('V.usr()');
  assert.match(h, /کاربران و امنیت/); assert.match(h, /تغییر رمز عبور/); assert.match(h, /\+ کاربر جدید/);
  assert.ok(!h.includes('واحد پول'));
  assert.ok(!run('V.aex()').includes('type="file"'));
  run("F.stSet('p')"); h = run('V.usr()');
  assert.match(h, /فایل اکسل لیست موجودی/); assert.match(h, /type="file"/); assert.ok(!h.includes('واحد پول'));
  run("F.stSet('u'); F.uOpen('sama')"); h = run('V.usr()');
  assert.match(h, /ناحیه ۳/); assert.match(h, /رمز جدید/);
  run("F.pwPick('sama')"); h = run('V.usr()');
  assert.match(h, /id="pw2"/); assert.match(h, /رمز فعلی لازم نیست/);
  run("F.pwSel('admin')"); assert.ok(!run('V.usr()').includes('id="pw2"'));      // رمز خود مدیر با فرم قبلی
  run("F.uPerm('sama', 'lv')"); assert.equal(run("G('cfg', 'sama').perm.lv"), 1);
  run("F.nuOpen()"); assert.match(run('V.usr()'), /ساخت کاربر جدید/); run('F.nuClose()');
  run("F.stSet('l')"); h = run('V.usr()');
  assert.equal((h.match(/class="r sp" style="margin:5px 0"/g) || []).length, 8);
  assert.match(h, /نمایش [۰-۹]+ مورد بیشتر/);
  run("F.lgCat('r')"); assert.ok(!run('V.usr()').includes('لیست موجودی جدید'));
  assert.equal(run("unit()"), 'ریال');
});

test('تاریخ نزدیک مدیر: ۳ کارت خلاصه ناحیه، قرص‌های ماه، کارت‌های بازشونده با اقلام همان ماه', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  const n = run('nowM()');
  doc(run, 'cfg', 'setayesh', { perm: {}, zn: [1] });
  doc(run, 'ex', 'e1', { z: 1, n: 'دارو الف', m: n.m, y: n.y, c: 3, u: 'setayesh' });
  doc(run, 'ex', 'e2', { z: 1, n: 'دارو ب', m: n.m === 12 ? 1 : n.m + 1, y: n.m === 12 ? n.y + 1 : n.y, c: 1, u: 'setayesh' });
  doc(run, 'ex', 'e3', { z: 2, n: 'دارو ج', m: n.m, y: n.y, c: 2, u: 'navid' });
  let h = run('V.aex()');
  assert.match(h, /class="zc z1"[^>]*>.*?۲ قلم/s);                           // کل اقلام ناحیه ۱
  assert.match(h, /ستایش/);
  assert.match(h, /۱ قلم در این ماه/);
  assert.match(h, /دارو الف/); assert.ok(!h.includes('دارو ب'));            // فقط ماه انتخاب‌شده
  run(`F.xMon(${n.m === 12 ? n.y + 1 : n.y}, ${n.m === 12 ? 1 : n.m + 1})`);
  assert.match(run('V.aex()'), /دارو ب/);
  run('F.zFocus(2)'); assert.match(run('V.aex()'), /id="zacc2"/);
});

test('تاریخ نزدیک پرسنل: ثبت بالا و جدول پایین؛ چرخ ماه/سال؛ اقدام‌های تاریخ‌گذشته و اتمام؛ تغییر تعداد', () => {
  const { run } = load();
  setup(run, { id: 'sama', name: 'سما', role: 'staff' });
  const html = run('V.ex()');
  assert.ok(html.indexOf('افزودن به ناحیه') < html.indexOf('لیست ناحیه'));        // ثبت بالا، جدول پایین
  assert.match(html, /class="wbtn"/); assert.match(html, /ثبت و ارسال/);
  run("S.pick = 'DRUG'; $('cn').value = '3'; F.setEmY(2049, 6); F.exAdd();");
  const x = run("A('ex')[0]");
  assert.deepEqual([x.y, x.m, x.c, x.z], [2049, 6, 3, 1]);
  assert.equal(x.ap, x.kp);                                                    // دوره‌ی افزودن ثبت می‌شود
  assert.match(run('V.ex()'), /ارسال‌نشده/); assert.match(run('V.ex()'), /تاریخ گذشته/);
  const id = x.id;
  run(`F.exC('5', '${id}')`); assert.equal(run(`G('ex', '${id}').c`), 5);
  run(`F.exSt('${id}', 'exp')`); assert.equal(run(`G('ex', '${id}').st`), 'exp');
  assert.match(run('V.ex()'), /امحا شده‌ها/); assert.equal(run('zProg(1).n'), 0);
  run('F.xeTog()'); assert.match(run('V.ex()'), /در انتظار تأیید/); assert.match(run('V.ex()'), /ثبت‌کننده: سما/);
  run(`F.exUn('${id}')`); assert.equal(run('zProg(1).n'), 1);
});

test('ثبت و ارسال آفلاین: پیام درست و داده از دست نمی‌رود', async () => {
  const { run } = load();
  setup(run, { id: 'sama', name: 'سما', role: 'staff' });
  run("S.pick = 'D'; F.sa();");
  await run("F.sendNow('sh')");
  assert.equal(run("pend(['sh'])"), 1);
});

test('نشان آنلاین فقط برای شناسه‌های موجود در فهرست آنلاین', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  run("ONLINE = new Set(['navid'])");
  assert.match(run("onl('navid')"), /class="on"/);
  assert.equal(run("onl('sama')"), '');
});

test('تب «مالی» برای مدیر هست، iframe می‌سازد و با همگام‌سازی نرم دوباره بارگذاری نمی‌شود', () => {
  const { run, ctx } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  assert.match(run("V.fin()"), /<iframe class="fin" src="\/fin\/"/);
  run("S.tab = 'fin'; render();");
  const root = ctx.document.getElementById('app');
  assert.match(root.innerHTML, /مالی/);
  root.innerHTML = 'MARK';
  root.querySelector = () => ({});                    // نشان می‌دهد iframe از قبل هست
  run('render(true)');
  assert.equal(root.innerHTML, 'MARK');
});

test('پیشرفت نواحی: دوره‌ی اول ۱۰۰٪؛ بعد از دوره‌ی جدید با اقلام تازه، تاریخ‌گذشته و اتمام', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  doc(run, 'cfg', 'site', { rotStart: run('addD(today(), -14)') });                   // دوره‌ی جاری = ۱
  for (let i = 0; i < 10; i++) doc(run, 'ex', 'p' + i, { z: 1, n: 'P' + i, m: 12, y: 2030, c: 1, ap: 0, kp: 0, k: 1, u: 'navid' });
  assert.equal(run('zProg(1).p'), 0);                                                    // دوره‌ی جدید: هنوز چیزی مرور نشده
  run("upd('ex', 'p0', { kp: 1, k: 1 }); upd('ex', 'p1', { kp: 1, k: 1 })");
  doc(run, 'ex', 'x1', { z: 1, n: 'تازه ۱', m: 12, y: 2030, c: 1, ap: 1, kp: 1, k: 1, u: 'navid' });
  doc(run, 'ex', 'x2', { z: 1, n: 'تازه ۲', m: 12, y: 2030, c: 1, ap: 1, kp: 1, k: 1, u: 'navid' });
  run("upd('ex', 'p8', { st: 'exp', stp: 1 }); upd('ex', 'p9', { st: 'fin', stp: 1 })");
  const o = run('zProg(1)');
  assert.equal(o.n, 10); assert.equal(o.d, 4);                                           // ۱۰ − ۲ (تاریخ‌گذشته، اتمام) + ۲ تازه؛ مرورشده ۲ + تازه ۲
  assert.equal(o.p, 40); assert.equal(o.exp, 1); assert.equal(o.fin, 1); assert.equal(o.add, 2);
  run("upd('cfg', 'site', { rotStart: addD(today(), 0) })");                             // دور اول: همه تازه
  for (let i = 0; i < 10; i++) doc(run, 'ex', 'n' + i, { z: 2, n: 'N' + i, m: 12, y: 2030, c: 1, u: 'navid' });
  assert.equal(run('zProg(2).p'), 100);
});

test('نوار مدیر بدون تب تنظیمات؛ آیکون پروفایل تنظیمات را باز می‌کند؛ مسئول تبادل تب «اطلاعات» دارد', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  run("READY.admin = 1; READY.staff = 1; READY.expiry = 1; S.tab = 'usr'; render();");
  let h = run("$('app').innerHTML");
  assert.ok(!/<span>تنظیمات<\/span>/.test(h));                                   // تب پایین نیست
  assert.match(h, /class="av"[^>]*data-a="\[&quot;usr&quot;\]"/);              // آیکون پروفایل
  assert.ok(!/class="on"/.test(h.slice(h.indexOf('<nav'))));                      // در تنظیمات هیچ تبی فعال نیست
  const l = load(); setup(l.run, { id: 'omid', name: 'امید', role: 'staff' });
  doc(l.run, 'cfg', 'omid', { perm: { ex: 1 }, zn: [1], tb: 1 });
  l.run("READY.staff = 1; READY.admin = 1; READY.expiry = 1; S.tab = 'inf'; render();");
  h = l.run("$('app').innerHTML");
  assert.match(h, /<span>اطلاعات<\/span>/); assert.match(h, /خروجی لیست چند ماه/);
  assert.match(h, /class="on"[^>]*data-a="\[&quot;inf&quot;\]"/);
});

test('خروجی تاریخ نزدیک: قالب متنی ماه/سال و «نام / تاریخ انقضا / تعداد»؛ اقلام تاریخ‌گذشته نمی‌آیند', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  doc(run, 'ex', 'a', { z: 1, n: 'دارو ب', m: 11, y: 2026, c: 3 });
  doc(run, 'ex', 'b', { z: 2, n: 'دارو الف', m: 11, y: 2026, c: 5 });
  doc(run, 'ex', 'c', { z: 1, n: 'دارو ج', m: 12, y: 2026, c: 7 });
  doc(run, 'ex', 'd', { z: 1, n: 'گذشته', m: 12, y: 2026, c: 1, st: 'exp', stp: 1 });
  doc(run, 'ex', 'e', { z: 1, n: 'بعد از بازه', m: 6, y: 2027, c: 1 });
  run("F.xFrom(2026, 11); F.xTo(2026, 12)");
  const t = run('xText()');
  assert.equal(t, '۱۱/۲۶\n\nدارو الف / ۲۰۲۶/۱۱ / ۵\n\nدارو ب / ۲۰۲۶/۱۱ / ۳\n\n\n۱۲/۲۶\n\nدارو ج / ۲۰۲۶/۱۲ / ۷');
  assert.equal(run('xItems().length'), 3);
});

test('حضور و غیاب مدیر: ثبت/ویرایش/حذف ورود و خروج با ساعت ایران؛ ویرایش گزارش صندوق توسط مدیر', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  run("S.dtu = 'sama'; F.aeOpen('')");
  run(`F.aeSet('08:30', 'inn'); F.aeSet('16:00', 'out'); F.aeSave()`);
  let x = run("A('att')[0]");
  assert.equal(x.u, 'sama'); assert.equal(new Date(x.out - x.in).getTime(), 7.5 * 36e5);
  assert.match(run('V.dat()'), /مجموع ۷ ساعت و ۳۰ دقیقه/);
  run(`F.aeOpen('${x.id}'); F.aeSet('09:00', 'inn'); F.aeSave()`);
  assert.equal(run("A('att')[0].out - A('att')[0].in"), 7 * 36e5);
  run("globalThis.confirm = () => true"); run(`F.aeDel('${x.id}')`); assert.equal(run("A('att').length"), 0);
  doc(run, 'rp', 'sama_x', { u: 'sama', day: run('addD(today(), -3)'), ck: {}, tasks: [], cash: { p1: 100, p2: 0, nq: 0, cd: 0 }, nt: 'قدیمی' });
  run("F.rpEdit('sama_x'); F.rpeSet('900', 'p1'); F.rpeSet('اصلاح شد', 'nt'); F.rpeSave()");
  const r = run("G('rp', 'sama_x')");
  assert.equal(r.cash.p1, 900); assert.equal(r.nt, 'اصلاح شد'); assert.equal(r.ed.length, 1);
});

test('کارت کسری: اطلاعات موجودی فقط با کلیدهای لازم گرفته می‌شود؛ خطای شبکه «تلاش دوباره» دارد و گیر نمی‌کند', async () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  doc(run, 'sh', 's1', { n: 'LAMOTRIGINE 100MG ( LAMICTAL ) - TABLET', c: 2, u: 'sama', day: run('today()') });
  run("globalThis.__calls = []; api = async (p, b) => { __calls.push([p, b]); if (p !== 'fininfo') return {}; throw { err: 'timeout' }; }");
  run("loadFin(['LAMOTRIGINE 100MG ( LAMICTAL ) - TABLET'])");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(run('__calls.length'), 1);
  assert.deepEqual(JSON.parse(run('JSON.stringify(__calls[0][1])')).keys.length, 1);     // فقط یک کلید، نه کل فایل
  assert.equal(run('FINST'), 3);
  assert.match(run("finInfo('X')"), /تلاش دوباره/);
});

test('همگام‌سازی: اسناد هم‌زمان (همان ts) بین دو صفحه نصف نمی‌شوند', async () => {
  const { dbs, raw, call, login, close } = await bootV10();
  try {
    const ins = raw.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('tk',?,'navid','{}',5000,0)");
    for (let i = 0; i < 620; i++) ins.run('t' + String(i).padStart(4, '0'));
    const adm = await login('admin');
    let since = 0, seen = new Set(), pages = 0;
    for (;;) {
      const r = await (await call('/api/sync?since=' + since, { cookie: adm, method: 'GET' })).json(); pages++;
      r.docs.forEach((d) => seen.add(d.c + d.id));
      if (!r.more) break; since = r.cursor + 1;
    }
    for (let i = 0; i < 620; i++) assert.ok(seen.has('tk' + 't' + String(i).padStart(4, '0')), 'گم‌شده: ' + i);
  } finally { await close(); }
});

async function bootV10() {
  const { server, dbs } = createApp({ dataDir: mkdtempSync(join(tmpdir(), 'v10-')) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, raw = dbs.pharmacy._raw;
  const add = async (id, role, cfg, name = id) => {
    const salt = rnd(16);
    raw.prepare('INSERT INTO users(id,name,role,salt,hash,active) VALUES(?,?,?,?,?,1)').run(id, name, role, salt, await pbk('pass-12345', salt));
    raw.prepare("INSERT INTO docs(c,id,owner,d,ts,del) VALUES('cfg',?,'',?,1,0)").run(id, JSON.stringify(cfg));
  };
  await add('admin', 'admin', {}, 'دکتر صبری');
  await add('navid', 'staff', { perm: { ex: 1, rp: 1 }, zn: [1] });
  await add('sama', 'staff', { perm: { ex: 1, rp: 1 }, zn: [1] });
  await add('omid', 'staff', { perm: { ex: 1 }, zn: [2], tb: 1 });
  await add('lila', 'staff', { perm: { ex: 1 }, zn: [2] });
  const call = (path, { cookie, body, method = 'POST' } = {}) => fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-req': '1', ...(cookie ? { cookie } : {}) }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const login = async (u) => (await call('/api/login', { body: { u, p: 'pass-12345' } })).headers.get('set-cookie').split(';')[0];
  const close = () => new Promise((r) => { server.close(() => { dbs.close(); r(); }); server.closeAllConnections(); });
  return { dbs, raw, call, login, close };
}


test('امحا شده‌ها: ثبت‌کننده مشخص؛ تأیید یا رد مسئول شیفت؛ مدیر کامل حذف می‌کند', () => {
  const { run } = load();
  setup(run, { id: 'navid', name: 'نوید', role: 'staff' });
  doc(run, 'cfg', 'navid', { perm: { ex: 1 }, zn: [1], hd: 1 });
  run("USERS.push({ id: 'sama', name: 'سما', role: 'staff' }, { id: 'admin', name: 'بهزاد', role: 'admin' })");
  doc(run, 'ex', 'e1', { z: 2, n: 'قطره', m: 12, y: 2030, c: 2, u: 'sama', k: 1, st: 'exp', stp: 3, by: 'sama', ok: 0 });
  doc(run, 'ex', 'e2', { z: 3, n: 'شربت', m: 12, y: 2030, c: 1, u: 'sama', k: 1, st: 'exp', stp: 3, by: 'sama', ok: 0 });
  let h = run('expCard(false)');                                                  // مسئول شیفت همه‌ی ناحیه‌ها را می‌بیند و کارت برایش باز است
  assert.match(h, /ثبت‌کننده: سما/); assert.match(h, /data-c="exAp"/); assert.match(h, /data-c="exRej"/);
  run("F.exAp('e1')"); assert.equal(run("G('ex', 'e1').ok"), 1); assert.equal(run("G('ex', 'e1').ap"), 'navid');
  assert.match(run('expCard(false)'), /امحا شده/);
  run("F.exRej('e2')"); assert.equal(run("G('ex', 'e2').st"), ''); assert.equal(run('zProg(3).n'), 1);   // برگشت به ناحیه
  const l = load(); setup(l.run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  doc(l.run, 'ex', 'e1', { z: 2, n: 'قطره', m: 12, y: 2030, c: 2, u: 'sama', st: 'exp', stp: 3, by: 'sama', ok: 1, ap: 'navid', apd: '2026-11-20' });
  assert.match(l.run('V.aex()'), /امحا شده‌ها/);
  l.run("S.xe = { exp: true }"); assert.match(l.run('V.aex()'), /حذف کامل از لیست/);
  l.run("globalThis.confirm = () => true; F.exPurge('e1')"); assert.equal(l.run("A('ex').length"), 0);
});
