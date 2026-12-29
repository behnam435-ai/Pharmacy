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
  for (const f of ['core.js', 'tabs/staff.js', 'tabs/admin.js', 'tabs/expiry.js', 'tabs/chat.js']) vm.runInContext(pub(f), ctx, { filename: f });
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
  assert.match(html, /\+ شروع سفارش/); assert.match(html, /تاریخچه سفارشات/);
  assert.ok(!html.includes('هنوز سفارشی ثبت نشده'));                                     // لیست سفارشات پیش‌فرض بسته است
  run('F.odlTog()'); html = run('V.ord()');
  assert.match(html, /هنوز سفارشی ثبت نشده/);                                            // با لمس کارت «تاریخچه سفارشات»، لیست باز می‌شود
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

test('سفارش مدیر: ثبت دستیِ نام پیدا‌نشده با تعداد و توضیح کوتاه مثل اقلام فهرست', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  const name = 'داروی خارج فهرست';
  run("FINST = 2; FIN = new Map(); F.odStart(); F.odSeg('ot');");
  run(`odS().q = '${name}'; odS().hits = []; render();`);
  let html = run('V.ord()');
  assert.match(html, /placeholder="تعداد"/); assert.match(html, /placeholder="توضیح کوتاه"/);
  assert.ok(html.includes(`data-in="odE" data-a="[&quot;f${name}&quot;,&quot;q&quot;]"`));
  assert.ok(html.includes(`data-in="odE" data-a="[&quot;f${name}&quot;,&quot;t&quot;]"`));
  assert.match(html, /data-c="odAddFree"/);
  assert.ok(html.includes(`data-c="odAddFree" data-a="[&quot;${name}&quot;]"`));      // دکمه نامِ همان بلوک را با خود دارد
  assert.match(html, new RegExp(`>ثبت با همین نام<`));
  run(`F.odE('3', 'f${name}', 'q'); F.odE('  فوری  ', 'f${name}', 't'); F.odAddFree();`);
  assert.equal(run("odS().items.length"), 1);
  const it = run('odS().items[0]');
  assert.equal(it.key, 'f' + name); assert.equal(it.n, name); assert.equal(it.q, 3); assert.equal(it.t, 'فوری'); assert.equal(it.free, 1);
  assert.equal(run("Object.keys(odS().e).length"), 0);
  assert.equal(run('odS().q'), ''); assert.equal(run('odS().hits.length'), 0);
  html = run('V.ord()');
  assert.match(html, /فوری/); assert.match(html, /ثبت دستی/);
  run("F.odSet('پخش البرز', 'co'); F.odSet('30', 'days'); F.odSave()");
  const o = run("A('od')[0]");
  assert.deepEqual(JSON.parse(JSON.stringify(o.items)), [{ n: name, q: 3, t: 'فوری', free: 1 }]);
  // دکمه‌ی بلوک قدیمی (q جدید در جست‌وجو): نام و تعداد/توضیح همان بلوک ثبت می‌شود، نه عبارت تازه
  const prev = 'نام قبلی';
  run("F.odStart(); F.odSeg('ot');");
  run(`odS().q = 'نام تازه'; odS().hits = []; F.odE('2', 'f${prev}', 'q'); F.odE('توضیح', 'f${prev}', 't'); render();`);
  assert.ok(run('V.ord()').includes(`data-c="odAddFree" data-a="[&quot;نام تازه&quot;]"`));
  run(`F.odAddFree('${prev}');`);
  assert.equal(run("odS().items.length"), 1);
  const it2 = run('odS().items[0]');
  assert.equal(it2.key, 'f' + prev); assert.equal(it2.n, prev); assert.equal(it2.q, 2); assert.equal(it2.t, 'توضیح'); assert.equal(it2.free, 1);
  assert.equal(run("Object.keys(odS().e).length"), 0);
  assert.equal(run('odS().q'), '');
  // افزودن دوباره‌ی همان نام: قلم تکراری ساخته نمی‌شود و ورودی پاک نمی‌شود
  run(`odS().q = '${prev}'; F.odAddFree('${prev}');`);
  assert.equal(run("odS().items.length"), 1);
  assert.equal(run('odS().q'), prev);
});

test('سفارش مدیر: کارت «سوابق قبلی» بعد از دکمه شروع و بالای تاریخچه؛ تقویم با انتخاب روز بسته نمی‌شود', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  const t = run('today()'), y = run("addD(today(), -1)"), now = Date.now();
  doc(run, 'sh', 's1', { n: 'دارو الف', u: 'navid', day: t, st: 'low', ord: 1, ordAt: now });
  doc(run, 'od', 'o1', { co: 'پخش البرز', days: 30, day: t, by: 'admin', items: [{ n: 'دارو الف', q: 2, t: '' }] });
  let html = run('V.ord()');
  assert.ok(html.indexOf('شروع سفارش') < html.indexOf('سوابق قبلی (بر اساس روز)'));         // کارت سوابق بعد از دکمه شروع
  assert.ok(html.indexOf('سوابق قبلی (بر اساس روز)') < html.indexOf('تاریخچه سفارشات'));     // و بالای تاریخچه سفارشات
  assert.equal((html.match(/تاریخچه سفارشات/g) || []).length, 1);                            // عنوان تاریخچه فقط یک‌بار
  assert.ok(!html.includes('پخش البرز'));                                                    // لیست سفارشات پیش‌فرض بسته است
  assert.ok(!html.includes('data-c="odTog"'));
  assert.ok(!html.includes('هنوز سفارشی ثبت نشده'));
  assert.ok(!html.includes('class="jc'));                                                    // پیش‌فرض بسته: تقویم نیست
  run('F.odlTog()'); html = run('V.ord()');
  assert.equal((html.match(/تاریخچه سفارشات/g) || []).length, 1);
  assert.ok(html.indexOf('تاریخچه سفارشات') < html.indexOf('پخش البرز'));                   // لیست سفارشات بعد از عنوان تاریخچه
  assert.match(html, /data-c="odTog"/);                                                      // با لمس کارت، لیست باز می‌شود
  run('F.odhTog()'); html = run('V.ord()');
  assert.match(html, /class="jc/);                                                           // با لمس کارت، تقویم باز می‌شود
  assert.ok(html.includes('>دارو الف<'));                                                    // سفارشات امروز
  assert.match(html, /data-c="odTog"/);                                                      // لیست سفارشات همچنان باز است
  run(`F.calPick('ord', '${y}')`); html = run('V.ord()');
  assert.match(html, /class="jc/);                                                           // بعد از انتخاب روز، کارت باز می‌ماند
  assert.match(html, /در این روز سفارشی ثبت نشده/);
  assert.match(html, /data-c="odTog"/);                                                      // انتخاب روز، وضعیت لیست سفارشات را تغییر نمی‌دهد
  run(`F.calPick('ord', '${t}')`); html = run('V.ord()');
  assert.ok(html.includes('>دارو الف<'));
  assert.match(html, /data-c="odTog"/);                                                      // و لیست همچنان باز است
  run('F.odhTog()'); html = run('V.ord()');
  assert.ok(!html.includes('class="jc'));                                                    // لمس دوباره کارت سوابق را می‌بندد
  assert.match(html, /data-c="odTog"/);                                                      // بستن تقویم، لیست سفارشات را نمی‌بندد
  run('F.odhTog()'); html = run('V.ord()');
  assert.match(html, /class="jc/);                                                           // باز کردن دوباره تقویم
  assert.match(html, /data-c="odTog"/);                                                      // لیست سفارشات همچنان باز است
  run('F.odlTog()'); html = run('V.ord()');
  assert.ok(!html.includes('data-c="odTog"'));                                               // لمس دوباره کارت تاریخچه، لیست را می‌بندد
  assert.match(html, /تاریخچه سفارشات/);
});

test('سفارش مدیر: سفارشِ ثبت‌شده در سوابق همان روز دیده می‌شود (حتی بدون کسری علامت‌خورده)', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  const t = run('today()'), y = run("addD(today(), -1)");
  doc(run, 'od', 'o1', { co: 'شرکت دستی', days: 20, day: t, by: 'admin', items: [{ n: 'داروی دستی', q: 5, t: '', free: 1 }] });
  assert.equal(run("A('sh').filter(x => x.ord).length"), 0);                                  // هیچ کسری علامت‌خورده‌ای نیست
  run('F.odhTog()');
  let html = run('V.ord()');
  assert.match(html, /class="mk/);                                                            // روزِ سفارش در تقویم رنگی است
  run(`F.calPick('ord', '${t}')`); html = run('V.ord()');
  assert.ok(html.includes('شرکت دستی'));                                                      // نام شرکت در سوابق روز
  assert.ok(html.includes('>داروی دستی<'));                                                   // اقلام سفارش در سوابق روز
  assert.ok(!html.includes('در این روز سفارشی ثبت نشده'));
  run(`F.calPick('ord', '${y}')`); assert.match(run('V.ord()'), /در این روز سفارشی ثبت نشده/);
});

test('سفارش مدیر: «برگردان» یک‌بار روی قلمِ سفارش و برای کسری‌های بدون سفارشِ همان روز', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  const t = run('today()'), y = run("addD(today(), -1)"), now = Date.now();
  doc(run, 'sh', 's1', { n: 'دارو الف', u: 'navid', day: t, st: 'low', ord: 1, ordAt: now });
  doc(run, 'od', 'o1', { co: 'پخش البرز', days: 30, day: t, by: 'admin', items: [{ n: 'دارو الف', q: 2, t: '' }] });
  run('F.odhTog()');
  let html = run('V.ord()');
  assert.equal((html.match(/>دارو الف</g) || []).length, 1);                                  // قلمِ سفارش تکراری نمایش داده نمی‌شود
  assert.equal((html.match(/data-c="ordUndo"/g) || []).length, 1);                            // «برگردان» درون همان قلم
  assert.match(html, /<small>۱ قلم<\/small>/);
  doc(run, 'sh', 's2', { n: 'دارو ب', u: 'sama', day: y, st: 'out', ord: 1, ordAt: run(`dt('${y}').getTime()`) });
  run(`F.calPick('ord', '${y}')`); html = run('V.ord()');
  assert.equal((html.match(/>دارو ب</g) || []).length, 1);                                   // روزِ فقط کسری علامت‌خورده
  assert.equal((html.match(/data-c="ordUndo"/g) || []).length, 1);
});

test('سفارش قدیمی بدون day: تاریخ از _ts یا خط تیره؛ بدون خطا در سفارش مدیر و مشاهده انبار', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'بهزاد', role: 'admin' });
  const ts = run("dt('2026-06-15').getTime()"), tsDate = run("fd('2026-06-15')");
  doc(run, 'od', 'o1', { co: 'شرکت بدون روز', days: 20, by: 'admin', items: [{ n: 'دارو', q: 1, t: '' }] });
  doc(run, 'od', 'o2', { co: 'شرکت بدون تاریخ', days: 15, day: '', by: 'admin', items: [{ n: 'دارو ۲', q: 2, t: '' }] });
  doc(run, 'od', 'o3', { co: 'شرکت ماه سیزده', days: 10, day: '2026-13-01', by: 'admin', items: [{ n: 'دارو ۳', q: 1, t: '' }] });
  doc(run, 'od', 'o4', { co: 'شرکت سی بهمن', days: 12, day: '2026-02-30', by: 'admin', items: [{ n: 'دارو ۴', q: 1, t: '' }] });
  doc(run, 'od', 'o5', { co: 'شرکت زمان نامعتبر', days: 11, day: '2026-13-01', by: 'admin', items: [{ n: 'دارو ۵', q: 1, t: '' }] });
  assert.ok(Number.isFinite(run("D.od.get('o1').ts")));                                      // _ts معتبر
  run("delete D.od.get('o2').ts");                                                           // بدون _ts
  run(`for (const id of ['o3', 'o4']) D.od.get(id).ts = ${ts};`);                            // _ts معتبر و ثابت
  run("D.od.get('o5').ts = 1e20");                                                           // _ts خارج از بازه → «NaN-NaN-NaN»
  const expected = run("fd(iso(D.od.get('o1').ts))");
  run('F.odlTog()');
  let html = run('V.ord()');
  assert.ok(html.includes('شرکت بدون روز'));
  assert.ok(html.includes(expected));                                                        // تاریخ مشتق از _ts
  assert.ok(html.includes('— · مدت چک ۱۵ روز'));                                             // بدون تاریخ معتبر: خط تیره
  assert.ok(html.includes(`<small>${tsDate} · مدت چک ۱۰ روز</small>`));                      // «2026-13-01» رد و از _ts
  assert.ok(html.includes(`<small>${tsDate} · مدت چک ۱۲ روز</small>`));                      // «2026-02-30» به مارس غلت نمی‌خورد
  assert.ok(html.includes('— · مدت چک ۱۱ روز'));                                             // _ts نامعتبر: خط تیره
  assert.ok(!/NaN|Invalid/.test(html));
  run("USERS.push({ id: 'anbar', name: 'انبار', role: 'staff' }); ME = { id: 'anbar', name: 'انبار', role: 'staff' };");
  doc(run, 'cfg', 'anbar', { perm: {}, zn: [], wm: 1 });
  const wh = run('V.sh()');
  assert.ok(wh.includes('شرکت بدون تاریخ'));
  assert.ok(wh.includes('— · مدت چک ۱۵ روز'));
  assert.ok(wh.includes(`<small>${tsDate} · مدت چک ۱۰ روز</small>`));
  assert.ok(wh.includes(`<small>${tsDate} · مدت چک ۱۲ روز</small>`));
  assert.ok(wh.includes('— · مدت چک ۱۱ روز'));
  assert.ok(!/NaN|Invalid/.test(wh));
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
  const start = run("A('tt')[0].start");
  run(`S.sel_tk = '${start}'`);
  assert.match(run('V.tk()'), /وظایف هفتگی تکرارشونده/);
  doc(run, 'tk', 'inst1', { t: 'نظافت', to: 'sama', d: run('today()'), rep: 'weekly', st: 'open', tpl: 'x' });
  run("F.ttDel(A('tt')[0].id)");
  assert.equal(run("A('tt').length"), 0);
  assert.equal(run("A('tk').length"), 1);
});

test('وظایف هفتگی تکرارشونده: نمایش فقط در روزهای هم‌روز هفته از تاریخ شروع (و حفظ نمونه‌های واقعی)', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  const start = '2026-03-21';                                                    // شنبه
  doc(run, 'tt', 'tpl_sat', { t: 'نظافت هفتگی', msg: '', to: 'sama', start, rep: 'weekly', act: 1 });
  doc(run, 'tt', 'tpl_bad', { t: 'خراب', msg: '', to: 'navid', start: 'invalid-date', rep: 'weekly', act: 1 });
  doc(run, 'tt', 'tpl_miss', { t: 'بی‌تاریخ', msg: '', to: 'navid', rep: 'weekly', act: 1 });
  doc(run, 'tk', 'k_sun', { t: 'کار یکشنبه', msg: '', to: 'navid', d: '2026-03-22', rep: 'once', st: 'open' });
  doc(run, 'tk', 'k_sat', { t: 'کار شنبه', msg: '', to: 'sama', d: start, rep: 'once', st: 'open' });

  // روز غیرهم‌روز هفته: بلوک نباید رندر شود ولی کارت واقعی روز نمایش داده می‌شود
  run(`S.sel_tk = '2026-03-22'`);
  let html = run('V.tk()');
  assert.ok(!html.includes('وظایف هفتگی تکرارشونده'));
  assert.ok(!html.includes('نظافت هفتگی'));
  assert.match(html, />کار یکشنبه</);

  // یک هفته قبل از start (هم‌روز هفته ولی قبل از start): نباید نمایش داده شود
  run(`S.sel_tk = '2026-03-14'`);
  html = run('V.tk()');
  assert.ok(!html.includes('وظایف هفتگی تکرارشونده'));
  assert.ok(!html.includes('نظافت هفتگی'));

  // روز شروع (start)، start+7، start+14: بلوک + متن توضیحی + دکمه‌های فعال/حذف نمایش داده می‌شوند؛ الگوهای با start نامعتبر حذف می‌شوند
  for (const d of ['2026-03-21', '2026-03-28', '2026-04-04']) {
    run(`S.sel_tk = '${d}'`);
    html = run('V.tk()');
    assert.match(html, /وظایف هفتگی تکرارشونده/);
    assert.match(html, /نمونهٔ هر هفته خودکار و مستقل در کارت وظایف کاربر ساخته می‌شود/);
    assert.match(html, /نظافت هفتگی/);
    assert.match(html, /data-c="ttAct"/);
    assert.match(html, /data-c="ttDel"/);
    assert.ok(!html.includes('خراب') && !html.includes('بی‌تاریخ'));
  }
  run(`S.sel_tk = '${start}'`);
  assert.match(run('V.tk()'), />کار شنبه</);

  // الگوی غیرفعال (act: 0) در روز تکرارش همچنان نمایش داده می‌شود تا مدیر بتواند دوباره فعال کند
  run("F.ttAct('tpl_sat', 0)");
  assert.equal(run("G('tt', 'tpl_sat').act"), 0);
  html = run('V.tk()');
  assert.match(html, /وظایف هفتگی تکرارشونده/);
  assert.match(html, /نظافت هفتگی/);
  assert.match(html, /غیرفعال/);
  assert.match(html, /فعال‌سازی/);
  assert.match(html, /data-c="ttAct"/);
  assert.match(html, /data-c="ttDel"/);

  // در روز غیرمرتبط با الگوی غیرفعال هم نمایش داده نمی‌شود
  run(`S.sel_tk = '2026-03-29'`);
  assert.ok(!run('V.tk()').includes('وظایف هفتگی تکرارشونده'));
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
  run("S.dtu = 'navid'"); { const dat = run('V.dat()'); assert.match(dat, /پایش ساعات کاری/); assert.match(dat, /مجموع کارکرد/); }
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
  { const dat = run('V.dat()'); assert.match(dat, /مجموع کارکرد/); assert.match(dat, /۷ ساعت و ۳۰ دقیقه/); }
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

test('مسئول شیفت: تب وظایف را دارد؛ بدون کارت الگو و بدون دکمه‌های انجام/حذف؛ فقط ثبت یک‌بار برای دیگری', () => {
  const { run } = load();
  setup(run, { id: 'navid', name: 'نوید', role: 'staff' });
  run("READY.staff = 1; READY.admin = 1; READY.expiry = 1; S.tab = 'home'; render();");
  const nav = run("$('app').innerHTML");
  assert.match(nav, /<span>وظایف<\/span>/);
  assert.match(nav, /data-c="go" data-a="\[&quot;tk&quot;\]"/);
  run("S.tab = 'tk'; render();");
  const t = run('today()');
  doc(run, 'tt', 'tpl1', { t: 'نظافت', msg: '', to: 'sama', start: t, rep: 'weekly', act: 1 });
  doc(run, 'tk', 'k1', { t: 'کار مسئول شیفت', msg: '', to: 'sama', d: t, rep: 'once', st: 'open' });
  doc(run, 'tk', 'k2', { t: 'کار انجام‌شده', msg: '', to: 'sama', d: t, rep: 'once', st: 'done' });
  const html = run('V.tk()');
  assert.ok(!html.includes('وظایف هفتگی تکرارشونده'));                          // کارت tt برای مسئول شیفت نیست
  assert.ok(!html.includes('data-c="tkDone"'));
  assert.ok(!html.includes('data-c="tdel"'));
  assert.ok(!html.includes('data-c="ttAct"') && !html.includes('data-c="ttDel"'));
  run('F.tkOpen()');
  const sh = run('V.tk()');
  assert.ok(sh.includes('value="once"'));
  assert.ok(!sh.includes('value="daily"') && !sh.includes('value="weekly"') && !sh.includes('value="monthly"'));
  // حتی با دست‌کاری تکرار در حالت فرم، فقط یک‌بار ثبت می‌شود و tt نوشته نمی‌شود
  run("S.tf.to = ['sama']; S.tf.t = 'کار تازه'; S.tf.msg = 'شرح'; S.tf.rep = 'weekly'; F.tkSave();");
  assert.equal(run("A('tt').length"), 1);                                        // فقط الگوی آزمون
  const tks = run("A('tk').filter(x => x.t === 'کار تازه')");
  assert.equal(tks.length, 1);
  assert.equal(tks[0].to, 'sama'); assert.equal(tks[0].rep, 'once'); assert.equal(tks[0].st, 'open');
  assert.deepEqual(Object.keys(tks[0]).filter(k => k !== 'id' && k !== '_ts').sort(), ['d', 'msg', 'rep', 'st', 't', 'to']);
  assert.equal(run("A('nt').filter(n => n.to === 'sama').length"), 1);
  assert.equal(run("A('lg').length"), 1);
  // دفاع در عمق: مدیریت وظایف برای مسئول شیفت بی‌اثر است
  const id = tks[0].id;
  run(`F.tkDone('${id}'); F.tdel('${id}'); F.ttAct('tpl1', 0); F.ttDel('tpl1');`);
  assert.equal(run(`G('tk', '${id}').st`), 'open');
  assert.ok(run(`G('tk', '${id}')`));
  assert.equal(run("G('tt', 'tpl1').act"), 1);
  assert.ok(run("G('tt', 'tpl1')"));
});

test('ناحیه‌ی ثابت پرسنل: فقط نواحی تعیین‌شده‌ی مدیر؛ بدون گردش خودکار؛ بدون ناحیه کارت نیست', () => {
  const { run } = load();
  setup(run, { id: 'sama', name: 'سما', role: 'staff' });
  doc(run, 'cfg', 'sama', { perm: { rp: 1 }, zn: [1, 3] });
  doc(run, 'cfg', 'site', { rotStart: run('addD(today(), -42)'), rotOrder: ['sama', 'navid'] });
  let html = run('V.home()');
  assert.match(html, /ناحیه نوبتی این دوره/);
  assert.match(html, /<b>ناحیه ۱، ناحیه ۳<\/b>/);                             // فقط نواحی تعیین‌شده‌ی کاربر
  assert.ok(!html.includes('ناحیه ۲'));
  run("upd('cfg', 'site', { rotStart: addD(today(), -14), rotOrder: ['navid', 'sama'] })");
  html = run('V.home()');
  assert.match(html, /<b>ناحیه ۱، ناحیه ۳<\/b>/);                             // تغییر rotStart/rotOrder اثری ندارد
  assert.ok(!html.includes('ناحیه ۲'));
  run("upd('cfg', 'site', { rotStart: addD(today(), -84), rotOrder: ['navid', 'setayesh', 'sama'] })");
  html = run('V.home()');
  assert.match(html, /<b>ناحیه ۱، ناحیه ۳<\/b>/);
  // بدون ناحیه‌ی معتبر: کارت پنهان است، حتی اگر نام کاربر در rotOrder باشد
  const l = load();
  setup(l.run, { id: 'setayesh', name: 'ستایش', role: 'staff' });
  doc(l.run, 'cfg', 'site', { rotStart: l.run('addD(today(), -42)'), rotOrder: ['setayesh', 'sama'] });
  doc(l.run, 'cfg', 'setayesh', { perm: { rp: 1 }, zn: [] });
  assert.ok(!l.run('V.home()').includes('ناحیه نوبتی این دوره'));
  doc(l.run, 'cfg', 'setayesh', { perm: { rp: 1 }, zn: [0, -1, 'x', 3] });
  const h = l.run('V.home()');
  assert.match(h, /<b>ناحیه ۳<\/b>/);                                           // فقط نواحی عددی بزرگ‌تر از صفر
  assert.ok(!h.includes('ناحیه ۱') && !h.includes('ناحیه ۰') && !h.includes('ناحیه -'));
});

test('ساعات کاری: کاربر قدیمی بدون wh پیش‌فرض شنبه تا پنجشنبه ۰۸:۰۰–۱۶:۰۰ و جمعه تعطیل؛ بدون نوشتن در cfg', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  assert.equal(run('weekMin(whOf("sama"))'), 48 * 60);
  assert.equal(run('workDayCount(whOf("sama"))'), 6);
  assert.equal(run('whOf("sama")[0][0][0]'), '08:00');
  assert.equal(run('whOf("sama")[0][0][1]'), '16:00');
  assert.equal(run('whOf("sama")[6].length'), 0);
  assert.equal(run('weekMin(whOf("setayesh"))'), 48 * 60);                       // بدون سند cfg هم پیش‌فرض
  doc(run, 'cfg', 'setayesh', { perm: {}, zn: [], wh: [] });                     // wh نامعتبر (طول ۷ نیست) => پیش‌فرض
  assert.equal(run('weekMin(whOf("setayesh"))'), 48 * 60);
  assert.equal(run('workDayCount(whOf("setayesh"))'), 6);
  run('V.dat(); usrCards();');                                                   // خواندن‌ها نباید wh را بنویسند
  assert.equal(run('("wh" in G("cfg", "sama"))'), false);
  assert.equal(run('("wh" in D.cfg.get("sama").d)'), false);
  assert.equal(run('(() => { const a = DEF_WH(); a[0][0][0] = "09:00"; return DEF_WH()[0][0][0]; })()'), '08:00');   // کپی تازه
  assert.equal(run('whNorm([])'), null);
  assert.equal(run('(() => { const w = whNorm([null, [], [["23:00","08:00"],["08:00","16:00"],["17:00","18:00"],["19:00","20:00"]], "x", [["08:00","16:00"]], [], []]); return w && w[2].length + ":" + w[2][0][0] + ":" + w[1].length; })()'), '2:08:00:0');
});

test('پایش ساعات کاری: روز عادی ۸ ساعته بدون کسری/اضافه، بدون برچسب و بدون dayfoot', () => {
  const { run } = load();
  const offWd = 4;
  const wh = Array.from({ length: 7 }, (_, i) => i === offWd ? [] : [['08:00', '16:00']]);
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'cfg', 'sama', { perm: { att: 1, lv: 1 }, zn: [1], quota: 26, wh });
  const day = run(`(() => { let d = addD(today(), -1); for (let i = 0; i < 8; i++) { if (pIdx(d) !== ${offWd}) return d; d = addD(d, -1); } return d; })()`);
  const calc = () => JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${day}', '${day}', wIdx()); const d = r.days[0]; return { worked: r.worked, expected: r.expected, deficit: r.deficit, overtime: r.overtime, workDays: r.workDays, ot: d.ot, def: d.def, badge: wBadge(d), open: d.open, future: d.future }; })())`));
  doc(run, 'att', 'a1', { u: 'sama', day, in: run(`toMs('${day}','08:00')`), out: run(`toMs('${day}','16:00')`) });
  const r = calc();
  assert.equal(r.worked, 8 * 36e5); assert.equal(r.expected, 8 * 36e5);
  assert.equal(r.deficit, 0); assert.equal(r.overtime, 0);
  assert.equal(r.ot, 0); assert.equal(r.def, 0); assert.equal(r.badge, '');
  run(`S.wfrom='${day}'; S.wto='${day}'; S.dtu='sama'; S.wp=null;`);
  const html = run('V.dat()');
  assert.match(html, /پایش ساعات کاری/);
  assert.match(html, /مجموع کارکرد/);
  assert.match(html, /ورود /); assert.match(html, /خروج /);
  assert.ok(!html.includes('dayfoot'));
  assert.ok(!html.includes('مطابق'));
  assert.ok(!html.includes('بدون ثبت ورود/خروج'));
  assert.match(html, /data-c="aeOpen"/); assert.match(html, /data-c="aeDel"/);
  assert.ok(html.includes(run(`fd('${day}')`)));
  assert.ok(html.includes(run(`fw('${day}')`)));
  assert.match(html, /class="rw g4 hd3"/);
  assert.ok(html.includes(run("ck('dAtSel', 'sama')")));
});

test('پایش ساعات کاری: اضافه‌کار و کسری روزانه جدا جمع می‌شوند (خالص نمی‌شوند)', () => {
  const { run } = load();
  const offWd = 4;
  const wh = Array.from({ length: 7 }, (_, i) => i === offWd ? [] : [['08:00', '16:00']]);
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'cfg', 'sama', { perm: { att: 1, lv: 1 }, zn: [1], quota: 26, wh });
  const pastWork = n => run(`(() => { let d = addD(today(), -1), c = 0; for (let i = 0; i < 40; i++) { if (pIdx(d) !== ${offWd}) { if (c === ${n}) return d; c++; } d = addD(d, -1); } return ''; })()`);
  const d1 = pastWork(0), d2 = pastWork(1);
  doc(run, 'att', 'a1', { u: 'sama', day: d1, in: run(`toMs('${d1}','08:00')`), out: run(`toMs('${d1}','16:30')`) });   // ۳۰ دقیقه اضافه
  doc(run, 'att', 'a2', { u: 'sama', day: d2, in: run(`toMs('${d2}','08:00')`), out: run(`toMs('${d2}','15:00')`) });   // ۶۰ دقیقه کسری
  const from = d2 < d1 ? d2 : d1, to = d2 < d1 ? d1 : d2;
  const r = JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${from}', '${to}', wIdx()); return { overtime: r.overtime, deficit: r.deficit, expected: r.expected, days: r.days.map(d => ({ day: d.day, ot: d.ot, def: d.def, badge: wBadge(d) })) }; })())`));
  assert.equal(r.overtime, 30 * 60000);
  assert.equal(r.deficit, 60 * 60000);
  assert.equal(r.expected, 16 * 36e5);
  const day1 = r.days.find(x => x.day === d1), day2 = r.days.find(x => x.day === d2);
  assert.equal(day1.ot, 30 * 60000); assert.equal(day1.def, 0);
  assert.equal(day2.def, 60 * 60000); assert.equal(day2.ot, 0);
  assert.match(day1.badge, /st b/); assert.match(day1.badge, /\+ ۰:۳۰/);
  assert.match(day2.badge, /st c/); assert.match(day2.badge, /− ۱:۰۰/);
});

test('پایش ساعات کاری: کار در روز تعطیل اضافه‌کار است؛ روز کاری بدون ثبت کسری کامل و برچسب غایب دارد', () => {
  const { run } = load();
  const offWd = 4;
  const wh = Array.from({ length: 7 }, (_, i) => i === offWd ? [] : [['08:00', '16:00']]);
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'cfg', 'sama', { perm: { att: 1, lv: 1 }, zn: [1], quota: 26, wh });
  const pastWork = n => run(`(() => { let d = addD(today(), -1), c = 0; for (let i = 0; i < 40; i++) { if (pIdx(d) !== ${offWd}) { if (c === ${n}) return d; c++; } d = addD(d, -1); } return ''; })()`);
  const offDay = run(`(() => { let d = addD(today(), -1); for (let i = 0; i < 8; i++) { if (pIdx(d) === ${offWd}) return d; d = addD(d, -1); } return ''; })()`);
  const workDay = pastWork(0);
  doc(run, 'att', 'o1', { u: 'sama', day: offDay, in: run(`toMs('${offDay}','09:00')`), out: run(`toMs('${offDay}','12:00')`) });
  let r = JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${offDay}', '${offDay}', wIdx()); const d = r.days[0]; return { work: d.work, worked: r.worked, overtime: r.overtime, deficit: r.deficit, expected: r.expected, ot: d.ot, def: d.def, badge: wBadge(d) }; })())`));
  assert.equal(r.work, false); assert.equal(r.worked, 3 * 36e5);
  assert.equal(r.ot, 3 * 36e5); assert.equal(r.def, 0);
  assert.equal(r.overtime, 3 * 36e5); assert.equal(r.deficit, 0); assert.equal(r.expected, 0);
  assert.match(r.badge, /st b/); assert.match(r.badge, /\+ ۳:۰۰/);
  run(`S.wfrom='${offDay}'; S.wto='${offDay}'; S.dtu='sama'; S.wp=null;`);
  let html = run('V.dat()');
  assert.match(html, /dayfoot/); assert.match(html, /انتظار: ۰ ساعت/);
  // working day without record or leave
  r = JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${workDay}', '${workDay}', wIdx()); const d = r.days[0]; return { worked: r.worked, expected: r.expected, deficit: r.deficit, overtime: r.overtime, workDays: r.workDays, badge: wBadge(d) }; })())`));
  assert.equal(r.worked, 0); assert.equal(r.expected, 8 * 36e5); assert.equal(r.deficit, 8 * 36e5); assert.equal(r.overtime, 0); assert.equal(r.workDays, 1);
  assert.match(r.badge, /st n/); assert.match(r.badge, /غایب/);
  run(`S.wfrom='${workDay}'; S.wto='${workDay}'; S.dtu='sama'; S.wp=null;`);
  html = run('V.dat()');
  assert.match(html, /غایب/); assert.match(html, /بدون ثبت ورود\/خروج/);
  assert.match(html, /dayfoot/); assert.match(html, /کارکرد روز: ۰ ساعت/); assert.match(html, /انتظار: ۸ ساعت/);
});

test('پایش ساعات کاری: مرخصی روزانه تأییدشده کل انتظار را پوشش می‌دهد؛ درخواست تأییدنشده بی‌اثر است', () => {
  const { run } = load();
  const offWd = 4;
  const wh = Array.from({ length: 7 }, (_, i) => i === offWd ? [] : [['08:00', '16:00']]);
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'cfg', 'sama', { perm: { att: 1, lv: 1 }, zn: [1], quota: 26, wh });
  const day = run(`(() => { let d = addD(today(), -1); for (let i = 0; i < 8; i++) { if (pIdx(d) !== ${offWd}) return d; d = addD(d, -1); } return d; })()`);
  const clear = () => run('D.att = new Map(); D.lv = new Map();');
  const calc = () => JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${day}', '${day}', wIdx()); const d = r.days[0]; return { expected: r.expected, leave: r.leave, deficit: r.deficit, overtime: r.overtime, worked: r.worked, badge: wBadge(d) }; })())`));
  doc(run, 'lv', 'l1', { u: 'sama', day, t: 'd', st: 'ok', h: 8 });
  let r = calc();
  assert.equal(r.expected, 0); assert.equal(r.leave, 8 * 36e5); assert.equal(r.deficit, 0); assert.equal(r.overtime, 0); assert.equal(r.worked, 0);
  assert.match(r.badge, /st l/); assert.match(r.badge, /مرخصی/);
  clear();
  doc(run, 'lv', 'lp', { u: 'sama', day, t: 'd', st: 'p', h: 8 });
  doc(run, 'lv', 'ln', { u: 'sama', day, t: 'd', st: 'no', h: 8 });
  r = calc();
  assert.equal(r.leave, 0); assert.equal(r.expected, 8 * 36e5); assert.equal(r.deficit, 8 * 36e5);
  // >8h day: full day covers entire expected
  clear();
  const wd = run(`pIdx('${day}')`);
  const wh10 = wh.map((x, i) => i === wd ? [['08:00', '18:00']] : x);
  doc(run, 'cfg', 'sama', { perm: { att: 1, lv: 1 }, zn: [1], quota: 26, wh: wh10 });
  doc(run, 'lv', 'ld', { u: 'sama', day, t: 'd', st: 'ok', h: 8 });
  r = calc();
  assert.equal(r.expected, 0); assert.equal(r.deficit, 0); assert.equal(r.leave, 10 * 36e5);
});

test('پایش ساعات کاری: مرخصی ساعتی با قالب واقعی f/to و h؛ جمع چند مرخصی و سقف انتظار روز', () => {
  const { run } = load();
  const offWd = 4;
  const wh = Array.from({ length: 7 }, (_, i) => i === offWd ? [] : [['08:00', '16:00']]);
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'cfg', 'sama', { perm: { att: 1, lv: 1 }, zn: [1], quota: 26, wh });
  const day = run(`(() => { let d = addD(today(), -1); for (let i = 0; i < 8; i++) { if (pIdx(d) !== ${offWd}) return d; d = addD(d, -1); } return d; })()`);
  const clear = () => run('D.att = new Map(); D.lv = new Map();');
  const calc = () => JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${day}', '${day}', wIdx()); return { expected: r.expected, leave: r.leave, deficit: r.deficit, overtime: r.overtime, worked: r.worked }; })())`));
  doc(run, 'att', 'a1', { u: 'sama', day, in: run(`toMs('${day}','08:00')`), out: run(`toMs('${day}','14:00')`) });   // ۶ ساعت کارکرد
  doc(run, 'lv', 'l1', { u: 'sama', day, t: 'h', f: '09:00', to: '11:00', h: 2, st: 'ok' });
  let r = calc();
  assert.equal(r.expected, 6 * 36e5); assert.equal(r.leave, 2 * 36e5); assert.equal(r.worked, 6 * 36e5); assert.equal(r.deficit, 0); assert.equal(r.overtime, 0);
  // h missing, real f/to strings fallback
  assert.equal(run("lvMs({ f:'09:00', to:'11:00' })"), 2 * 36e5);
  clear();
  doc(run, 'att', 'a1', { u: 'sama', day, in: run(`toMs('${day}','08:00')`), out: run(`toMs('${day}','14:00')`) });
  doc(run, 'lv', 'l2', { u: 'sama', day, t: 'h', f: '09:00', to: '11:00', st: 'ok' });
  r = calc();
  assert.equal(r.expected, 6 * 36e5); assert.equal(r.leave, 2 * 36e5); assert.equal(r.deficit, 0);
  assert.equal(run('lvMs({ f:16, to:18 })'), 2 * 36e5);                                  // قالب قدیمی عددی
  // multiple approved hourly leaves are summed
  clear();
  doc(run, 'att', 'a1', { u: 'sama', day, in: run(`toMs('${day}','08:00')`), out: run(`toMs('${day}','11:00')`) });   // ۳ ساعت
  doc(run, 'lv', 'l3', { u: 'sama', day, t: 'h', f: '09:00', to: '11:00', h: 2, st: 'ok' });
  doc(run, 'lv', 'l4', { u: 'sama', day, t: 'h', f: '11:00', to: '14:00', h: 3, st: 'ok' });
  r = calc();
  assert.equal(r.leave, 5 * 36e5); assert.equal(r.expected, 3 * 36e5); assert.equal(r.worked, 3 * 36e5); assert.equal(r.deficit, 0); assert.equal(r.overtime, 0);
  // capped at day expected
  clear();
  doc(run, 'lv', 'l5', { u: 'sama', day, t: 'h', f: '08:00', to: '20:00', h: 12, st: 'ok' });
  r = calc();
  assert.equal(r.leave, 8 * 36e5); assert.equal(r.expected, 0); assert.equal(r.deficit, 0);
});

test('پایش ساعات کاری: رکورد بدون خروج در جمع نمی‌آید؛ رکورد بسته همان روز حساب می‌شود', () => {
  const { run } = load();
  const offWd = 4;
  const wh = Array.from({ length: 7 }, (_, i) => i === offWd ? [] : [['08:00', '16:00']]);
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'cfg', 'sama', { perm: { att: 1, lv: 1 }, zn: [1], quota: 26, wh });
  const day = run(`(() => { let d = addD(today(), -1); for (let i = 0; i < 8; i++) { if (pIdx(d) !== ${offWd}) return d; d = addD(d, -1); } return d; })()`);
  const calc = () => JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${day}', '${day}', wIdx()); const d = r.days[0]; return { open: d.open, dayWorked: d.worked, ot: d.ot, def: d.def, worked: r.worked, expected: r.expected, deficit: r.deficit, overtime: r.overtime, badge: wBadge(d) }; })())`));
  doc(run, 'att', 'a1', { u: 'sama', day, in: run(`toMs('${day}','08:00')`), out: 0 });
  let r = calc();
  assert.equal(r.open, true); assert.equal(r.dayWorked, 0);
  assert.equal(r.ot, 0); assert.equal(r.def, 0);
  assert.equal(r.worked, 0); assert.equal(r.deficit, 0); assert.equal(r.overtime, 0); assert.equal(r.expected, 8 * 36e5);
  assert.match(r.badge, /st o/); assert.match(r.badge, /خروج ثبت نشده/);
  run('D.att = new Map();');
  doc(run, 'att', 'a1', { u: 'sama', day, in: run(`toMs('${day}','08:00')`), out: run(`toMs('${day}','10:00')`) });
  doc(run, 'att', 'a2', { u: 'sama', day, in: run(`toMs('${day}','11:00')`), out: 0 });
  r = calc();
  assert.equal(r.open, true); assert.equal(r.dayWorked, 2 * 36e5);
  assert.equal(r.worked, 2 * 36e5);
  assert.equal(r.ot, 0); assert.equal(r.def, 0); assert.equal(r.deficit, 0); assert.equal(r.overtime, 0);
  assert.match(r.badge, /خروج ثبت نشده/);
});

test('پایش ساعات کاری: روز آینده در جمع‌ها نمی‌آید؛ مرخصی ساعتی ناقص کسری باقی‌مانده را نشان می‌دهد و پوشش کامل برچسب مرخصی دارد', () => {
  const { run } = load();
  const offWd = 4;
  const wh = Array.from({ length: 7 }, (_, i) => i === offWd ? [] : [['08:00', '16:00']]);
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'cfg', 'sama', { perm: { att: 1, lv: 1 }, zn: [1], quota: 26, wh });
  const fut = run(`(() => { let d = addD(today(), 1); for (let i = 0; i < 8; i++) { if (pIdx(d) !== ${offWd}) return d; d = addD(d, 1); } return d; })()`);
  let r = JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${fut}', '${fut}', wIdx()); const d = r.days[0]; return { future: d.future, worked: r.worked, expected: r.expected, workDays: r.workDays, deficit: r.deficit, overtime: r.overtime, leave: r.leave, badge: wBadge(d) }; })())`));
  assert.equal(r.future, true);
  assert.equal(r.worked, 0); assert.equal(r.expected, 0); assert.equal(r.workDays, 0); assert.equal(r.deficit, 0); assert.equal(r.overtime, 0); assert.equal(r.leave, 0);
  assert.match(r.badge, /در آینده/);
  const day = run(`(() => { let d = addD(today(), -1); for (let i = 0; i < 8; i++) { if (pIdx(d) !== ${offWd}) return d; d = addD(d, -1); } return d; })()`);
  doc(run, 'lv', 'l1', { u: 'sama', day, t: 'h', f: '09:00', to: '11:00', h: 2, st: 'ok' });
  r = JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${day}', '${day}', wIdx()); const d = r.days[0]; return { worked: r.worked, expected: r.expected, leave: r.leave, deficit: r.deficit, overtime: r.overtime, badge: wBadge(d) }; })())`));
  assert.equal(r.worked, 0); assert.equal(r.leave, 2 * 36e5); assert.equal(r.expected, 6 * 36e5); assert.equal(r.deficit, 6 * 36e5); assert.equal(r.overtime, 0);
  assert.match(r.badge, /st c/); assert.match(r.badge, /− ۶:۰۰/); assert.ok(!/st l/.test(r.badge)); assert.ok(!r.badge.includes('مرخصی'));
  run(`S.wfrom='${day}'; S.wto='${day}'; S.dtu='sama'; S.wp=null;`);
  const html = run('V.dat()');
  assert.ok(html.includes('<span class="st c">− ۶:۰۰</span>'));
  assert.ok(!html.includes('<span class="st l">مرخصی</span>'));
  assert.match(html, /dayfoot/);
  assert.match(html, /کارکرد روز: ۰ ساعت/);
  assert.match(html, /انتظار: ۶ ساعت/);
  assert.match(html, /مرخصی تأییدشده: ۲ ساعت/);
  // approved hourly leave partially covering the 8h day (4h) => deficit badge remains, not مرخصی
  run('D.lv = new Map();');
  doc(run, 'lv', 'l3', { u: 'sama', day, t: 'h', f: '08:00', to: '12:00', h: 4, st: 'ok' });
  r = JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${day}', '${day}', wIdx()); const d = r.days[0]; return { worked: r.worked, expected: r.expected, leave: r.leave, deficit: r.deficit, overtime: r.overtime, badge: wBadge(d) }; })())`));
  assert.equal(r.worked, 0); assert.equal(r.leave, 4 * 36e5); assert.equal(r.expected, 4 * 36e5); assert.equal(r.deficit, 4 * 36e5); assert.equal(r.overtime, 0);
  assert.match(r.badge, /st c/); assert.match(r.badge, /− ۴:۰۰/); assert.ok(!/st l/.test(r.badge)); assert.ok(!r.badge.includes('مرخصی'));
  // approved hourly leave fully covering the 8h day => مرخصی badge
  run('D.lv = new Map();');
  doc(run, 'lv', 'l2', { u: 'sama', day, t: 'h', f: '08:00', to: '16:00', h: 8, st: 'ok' });
  r = JSON.parse(run(`JSON.stringify((() => { const r = wCalc('sama', '${day}', '${day}', wIdx()); const d = r.days[0]; return { worked: r.worked, expected: r.expected, leave: r.leave, deficit: r.deficit, overtime: r.overtime, badge: wBadge(d) }; })())`));
  assert.equal(r.worked, 0); assert.equal(r.leave, 8 * 36e5); assert.equal(r.expected, 0); assert.equal(r.deficit, 0); assert.equal(r.overtime, 0);
  assert.equal(r.badge, '<span class="st l">مرخصی</span>');
});

test('پایش ساعات کاری: بازه پیش‌فرض این ماه است؛ پیش‌فرض‌ها، اصلاح ترتیب تاریخ و سقف یک سال', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  const t = run('today()'), ms = run('monStart()');
  let r = JSON.parse(run('JSON.stringify(wRange())'));
  assert.equal(r.from, ms); assert.equal(r.to, t);
  let html = run('V.dat()');
  assert.ok(html.includes('<button class="chip on" data-c="wPreset" data-a="[&quot;month&quot;]">این ماه</button>'));
  run("F.wPreset('d7')");
  assert.equal(run('S.wfrom'), run('addD(today(), -6)'));
  assert.equal(run('S.wto'), t); assert.equal(run('S.wp'), 'd7');
  run("F.wPreset('d30')");
  assert.equal(run('S.wfrom'), run('addD(today(), -29)'));
  assert.equal(run('S.wto'), t); assert.equal(run('S.wp'), 'd30');
  run("F.wPreset('month')");
  assert.equal(run('S.wfrom'), ms); assert.equal(run('S.wto'), t); assert.equal(run('S.wp'), 'month');
  // from > to => to corrected to from
  run('F.wFrom(addD(today(), 3))');
  assert.equal(run('S.wp'), null);
  assert.equal(run('S.wfrom'), run('addD(today(), 3)'));
  assert.equal(run('S.wto'), run('S.wfrom'));
  // to < from => from corrected to to
  run('S.wfrom = addD(today(), -5); S.wto = today(); F.wTo(addD(today(), -8));');
  assert.equal(run('S.wfrom'), run('addD(today(), -8)'));
  assert.equal(run('S.wto'), run('addD(today(), -8)'));
  // MAXSPAN cap when changing from
  run('S.wfrom = addD(today(), -10); S.wto = today(); F.wFrom(addD(today(), -400));');
  assert.equal(run('dnum(S.wto) - dnum(S.wfrom)'), 366);
  assert.equal(run('S.wfrom'), run('addD(today(), -400)'));
  // MAXSPAN cap when changing to
  run('S.wfrom = addD(today(), -400); S.wto = addD(today(), -390); F.wTo(today());');
  assert.equal(run('dnum(S.wto) - dnum(S.wfrom)'), 366);
  assert.equal(run('S.wto'), t);
  assert.equal(run('S.wfrom'), run('addD(today(), -366)'));
  // manual range reflected in V.dat
  const f = run('addD(today(), -3)'), tt = run('addD(today(), -2)');
  run(`S.wfrom='${f}'; S.wto='${tt}'; S.wp=null; S.dtu='sama';`);
  html = run('V.dat()');
  const fTxt = run(`fd('${f}')`), tTxt = run(`fd('${tt}')`);
  assert.ok(html.includes(`از ${fTxt} تا ${tTxt} · ۲ روز`));
  assert.equal((html.match(/class="at"/g) || []).length, 2);
  assert.ok(!html.includes('class="chip on"'));
});

test('تنظیمات کاربران: نمایش و ویرایش ساعات شیفت هفتگی فقط توسط مدیر و بدون آسیب به بقیه cfg', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'cfg', 'sama', { perm: { att: 1, lv: 1 }, zn: [1, 3], quota: 26, usedBase: 5, hd: 0, tb: 1, wm: 0 });
  assert.ok(run('usrCards()').includes('۶ روز · ۴۸ ساعت در هفته'));
  run("F.uOpen('sama')");
  let html = run('V.usr()');
  assert.match(html, /ساعات شیفت هفتگی/);
  assert.equal((html.match(/class="whr /g) || []).length, 7);
  assert.equal((html.match(/class="dchip/g) || []).length, 7);
  assert.match(html, /جمع هفته:/);
  assert.match(html, /۴۸ ساعت/);
  assert.equal((html.match(/class="whr g2"/g) || []).length, 6);
  assert.equal((html.match(/class="whr offr"/g) || []).length, 1);
  // Friday enabled
  run("F.whTog('sama', 6)");
  assert.deepEqual(JSON.parse(run('JSON.stringify(whOf("sama")[6])')), [['08:00', '16:00']]);
  assert.equal(run('weekMin(whOf("sama"))'), 56 * 60);
  let c = JSON.parse(run('JSON.stringify(G("cfg", "sama"))'));
  assert.deepEqual(c.perm, { att: 1, lv: 1 });
  assert.deepEqual(c.zn, [1, 3]);
  assert.equal(c.quota, 26); assert.equal(c.usedBase, 5); assert.equal(c.tb, 1); assert.equal(c.hd, 0); assert.equal(c.wm, 0);
  // second segment
  run("F.whAdd('sama', 6)");
  assert.deepEqual(JSON.parse(run('JSON.stringify(whOf("sama")[6])')), [['08:00', '16:00'], ['16:00', '20:00']]);
  assert.equal(run('weekMin(whOf("sama"))'), 60 * 60);
  // valid time edit
  run("F.whTime('18:00', 'sama', 6, 1, 1)");
  assert.deepEqual(JSON.parse(run('JSON.stringify(whOf("sama")[6])')), [['08:00', '16:00'], ['16:00', '18:00']]);
  const beforeBad = run('JSON.stringify(G("cfg", "sama"))');
  run("F.whTime('15:00', 'sama', 6, 1, 1); F.whTime('25:00', 'sama', 6, 1, 1);");
  assert.equal(run('JSON.stringify(G("cfg", "sama"))'), beforeBad);
  assert.equal(run('weekMin(whOf("sama"))'), 58 * 60);
  // delete second segment
  run("F.whDel('sama', 6)");
  assert.deepEqual(JSON.parse(run('JSON.stringify(whOf("sama")[6])')), [['08:00', '16:00']]);
  assert.equal(run('weekMin(whOf("sama"))'), 56 * 60);
  // disable Friday
  run("F.whTog('sama', 6)");
  assert.deepEqual(JSON.parse(run('JSON.stringify(whOf("sama")[6])')), []);
  assert.equal(run('weekMin(whOf("sama"))'), 48 * 60);
  assert.equal(run('workDayCount(whOf("sama"))'), 6);
  c = JSON.parse(run('JSON.stringify(G("cfg", "sama"))'));
  assert.deepEqual(c.perm, { att: 1, lv: 1 });
  assert.deepEqual(c.zn, [1, 3]);
  assert.equal(c.quota, 26); assert.equal(c.usedBase, 5); assert.equal(c.tb, 1); assert.equal(c.hd, 0); assert.equal(c.wm, 0);
  assert.equal(run("A('lg').filter(l => l.t.includes('ساعات شیفت')).length"), 5);
  // non-admin cannot change
  const beforeStaff = run('JSON.stringify(G("cfg", "sama").wh)');
  run("ME = { id: 'sama', name: 'سما', role: 'staff' }; F.whTog('sama', 0); F.whAdd('sama', 6); F.whTime('09:00', 'sama', 0, 0, 0);");
  assert.equal(run('JSON.stringify(G("cfg", "sama").wh)'), beforeStaff);
});

test('کاربر جدید: یادداشت شیفت پیش‌فرض در فرم و wh پیش‌فرض در سند cfg', async () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  const sheet = run('nuSheet()');
  assert.match(sheet, /ساعات شیفت هفتگی \(پیش.فرض\)/);
  assert.ok(sheet.includes('۴۸ ساعت در هفته'));
  assert.ok(sheet.includes('شنبه تا پنجشنبه'));
  run("api = async () => ({}); pull = async () => {};");
  run(`$('nu').value = 'newbie'; $('nn').value = 'کاربر تازه'; $('np').value = 'secret123'; $('nr').value = 'staff'; $('nq').value = '26';
    ['att', 'lv', 'rp', 'ex', 'sh'].forEach(k => { $('np_' + k).checked = true; });
    $('np_vr').checked = false;
    $('np_hd').checked = false; $('np_tb').checked = false; $('np_wm').checked = false; $('np_rcv').checked = false;
    $('np_z1').checked = true; $('np_z2').checked = false; $('np_z3').checked = false;`);
  await run('F.addU()');
  const c = JSON.parse(run('JSON.stringify(G("cfg", "newbie"))'));
  assert.ok(Array.isArray(c.wh));
  assert.equal(c.wh.length, 7);
  assert.equal(run('weekMin(G("cfg", "newbie").wh)'), 48 * 60);
  assert.equal(run('workDayCount(G("cfg", "newbie").wh)'), 6);
  assert.deepEqual(c.wh[6], []);
  assert.deepEqual(c.wh[0], [['08:00', '16:00']]);
  assert.equal(c.quota, 26);
  assert.equal(c.usedBase, 0);
  assert.deepEqual(c.perm, { att: 1, lv: 1, rp: 1, ex: 1, sh: 1, vr: 0 });
  assert.deepEqual(c.zn, [1]);
  assert.equal(c.hd, 0); assert.equal(c.tb, 0); assert.equal(c.wm, 0);
});

test('گفتگوی گزارش‌های شخصی: یکپارچه‌سازی گزارش قدیمی pr در thread، ارسال پاسخ و نمایش نقل‌قول', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  const now = Date.now();
  doc(run, 'pr', 'p1', { u: 'sama', day: run('today()'), t: 'گزارش قدیمی سما' });
  run(`D.pr.get('p1').ts = ${now - 60000}`);
  const items = JSON.parse(run('JSON.stringify(chItems("sama"))'));
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'pr_p1');
  assert.equal(items[0].leg, 1);
  assert.equal(chUnreadSafe(run, 'sama', 'admin'), 1);

  run(`F.chOpen('sama')`);
  let html = run('V.chat()');
  assert.match(html, /گزارش شخصی/);
  assert.match(html, /گزارش قدیمی سما/);
  assert.equal(chUnreadSafe(run, 'sama', 'admin'), 0);
  assert.ok(run("G('pmr', 'a_sama')"));

  // پاسخ مستقیم روی گزارش قدیمی
  run(`F.chReply('pr_p1'); $('chm').value = 'پاسخ مدیر به گزارش'; F.chSend();`);
  const all = JSON.parse(run('JSON.stringify(chItems("sama"))'));
  assert.equal(all.length, 2);
  assert.equal(all[1].from, 'admin');
  assert.equal(all[1].r, 'pr_p1');
  assert.equal(all[1].t, 'پاسخ مدیر به گزارش');
  assert.equal(run("A('nt').length"), 0);
  html = run('V.chat()');
  assert.match(html, /class="chr"/);
  assert.match(html, /گزارش قدیمی سما/);
  assert.match(html, /پاسخ مدیر به گزارش/);
});

function chUnreadSafe(run, u, who) {
  return run(`chUnread('${u}', '${who}')`);
}

test('گفتگوی گزارش‌های شخصی: جداکننده روزها (امروز/دیروز) و شمارنده خوانده‌نشده دوطرفه', () => {
  const { run } = load();
  setup(run, { id: 'sama', name: 'سما', role: 'staff' });
  const t = run('today()'), y = run('addD(today(), -1)');
  doc(run, 'pm', 'm1', { u: 'sama', from: 'admin', t: 'پیام دیروز مدیر' });
  run(`D.pm.get('m1').ts = new Date('${y}T12:00:00').getTime()`);
  doc(run, 'pm', 'm2', { u: 'sama', from: 'admin', t: 'پیام امروز مدیر' });
  run(`D.pm.get('m2').ts = new Date('${t}T12:00:00').getTime()`);
  assert.equal(run('chUnread("sama", "sama")'), 2);
  assert.equal(run('chUnread("sama", "admin")'), 0);

  // رندر V.chat بدون F.chOpen نباید pmr بنویسد (عاری از عارضه جانبی)
  run(`S.tab = 'chat';`);
  let html = run('V.chat()');
  assert.equal(run("G('pmr', 's_sama')"), null);
  assert.equal(run('chUnread("sama", "sama")'), 2);

  // با باز کردن گفتگو از طرف سما، نشانگر s_sama به‌روز و unread صفر می‌شود
  run(`F.chOpen('sama')`);
  html = run('V.chat()');
  assert.match(html, /class="ch-day"><span>دیروز<\/span>/);
  assert.match(html, /class="ch-day"><span>امروز<\/span>/);
  assert.equal(run('chUnread("sama", "sama")'), 0);
  assert.ok(run("G('pmr', 's_sama')"));

  // ارسال پیام جدید توسط سما باید برای مدیر خوانده‌نشده بسازد بدون ایجاد اعلان nt
  run(`$('chm').value = 'پاسخ سما'; F.chSend();`);
  assert.equal(run('chUnread("sama", "admin")'), 1);
  assert.equal(run("A('nt').length"), 0);
});

test('گفتگوی گزارش‌های شخصی: حذف پیام و حذف تاریخچه فقط برای مدیر؛ پرسنل بی‌اثر است', () => {
  const { run } = load();
  setup(run, { id: 'sama', name: 'سما', role: 'staff' });
  doc(run, 'pr', 'p1', { u: 'sama', day: run('today()'), t: 'گزارش اول' });
  doc(run, 'pm', 'm1', { u: 'sama', from: 'sama', t: 'پیام دوم' });
  doc(run, 'pm', 'm2', { u: 'sama', from: 'admin', t: 'پیام مدیر' });
  run(`F.chOpen('sama')`);
  let staffHtml = run('V.chat()');
  assert.ok(!staffHtml.includes('data-c="chDel"'));
  assert.ok(!staffHtml.includes('data-c="chClear"'));
  run(`F.chDel('pm', 'm1'); F.chClear('sama');`);
  assert.equal(run('chItems("sama").length'), 3);

  // با نقش مدیر: حذف تکی و حذف کل تاریخچه کار می‌کند (نشانگر pmr دست‌نخورده می‌ماند)
  run(`ME = { id: 'admin', name: 'دکتر', role: 'admin' }; F.chOpen('sama');`);
  let admHtml = run('V.chat()');
  assert.match(admHtml, /data-c="chDel"/);
  assert.match(admHtml, /data-c="chClear"/);
  run(`F.chDel('pm', 'm1')`);
  assert.equal(run('chItems("sama").length'), 2);
  assert.ok(!run("G('pm', 'm1')"));
  run(`F.chClear('sama')`);
  assert.equal(run('chItems("sama").length'), 0);
  assert.ok(run("G('pmr', 'a_sama')"));
});

test('گفتگوی گزارش‌های شخصی: جستجو در فهرست گفتگوی مدیر بر اساس نام و متن پیام', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'pm', 'm1', { u: 'sama', from: 'sama', t: 'موجودی سرم قندی کم است' });
  doc(run, 'pm', 'm2', { u: 'navid', from: 'navid', t: 'تحویل صندوق انجام شد' });
  run(`S.chu = null; S.chq = '';`);
  let html = run('V.chat()');
  assert.match(html, /سما/);
  assert.match(html, /نوید/);
  run(`F.chQ('سرم قندی')`);
  html = run('V.chat()');
  assert.match(html, /سما/);
  assert.ok(!html.includes('نوید'));
  run(`F.chQ('نوید')`);
  html = run('V.chat()');
  assert.match(html, /نوید/);
  assert.ok(!html.includes('سما'));
});

test('گفتگوی گزارش‌های شخصی: نقاط ورود در V.arp، V.dat و V.rp + حفظ تب فعال در منوی پایین', () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  doc(run, 'pr', 'p1', { u: 'sama', day: run('today()'), t: 'گزارش فوری' });
  doc(run, 'pm', 'm1', { u: 'sama', from: 'sama', t: 'سلام مدیر' });
  const arp = run('V.arp()');
  assert.match(arp, /گفتگوها و گزارش‌های شخصی/);
  assert.match(arp, /data-c="chOpen"/);
  assert.match(arp, /پاسخ/);
  run(`S.dtu = 'sama'`);
  const dat = run('V.dat()');
  assert.match(dat, /data-c="chOpen" data-a="\[&quot;sama&quot;\]"/);
  assert.match(dat, /گفتگو/);
  // تب فعال منوی پایین برای مدیر در chat باید arp باشد
  run(`READY.chat = 1; READY.admin = 1; F.chOpen('sama'); render();`);
  const admNav = run("$('app').innerHTML");
  assert.match(admNav, /class="on" data-c="go" data-a="\[&quot;arp&quot;\]"/);

  // در نمای پرسنل: V.rp کارت گفتگو با مدیر دارد، تکست‌اریا #pr ندارد، تب فعال rp است
  run(`ME = { id: 'navid', name: 'نوید', role: 'staff' }; READY.staff = 1;`);
  const rp = run('V.rp()');
  assert.match(rp, /گفتگو با مدیر/);
  assert.match(rp, /باز کردن گفتگو/);
  assert.match(rp, /data-c="chOpen" data-a="\[&quot;navid&quot;\]"/);
  assert.ok(!rp.includes('id="pr"'));
  assert.equal(run('typeof F.spr'), 'undefined');
  run(`F.chOpen('navid'); render();`);
  const stNav = run("$('app').innerHTML");
  assert.match(stNav, /class="on" data-c="go" data-a="\[&quot;rp&quot;\]"/);
});

test('گفتگوی گزارش‌های شخصی: اعتبارسنجی متن خالی یا بالای ۲۰۰۰ کاراکتر و پیش‌نویس کهنه در F.chSend', () => {
  const { run } = load();
  setup(run, { id: 'sama', name: 'سما', role: 'staff' });
  run(`F.chOpen('sama')`);
  // اگر تکست‌اریا خالی باشد، پیش‌نویس کهنه در S.chd نباید ارسال شود
  run(`S.chd = 'قبلی'; $('chm').value = ''; F.chSend();`);
  assert.equal(run("A('pm').length"), 0);
  run(`$('chm').value = '   '; S.chd = '   '; F.chSend();`);
  assert.equal(run("A('pm').length"), 0);
  run(`$('chm').value = 'x'.repeat(2001); S.chd = 'x'.repeat(2001); F.chSend();`);
  assert.equal(run("A('pm').length"), 0);
  run(`$('chm').value = 'سلام'; S.chd = 'سلام'; F.chSend();`);
  assert.equal(run("A('pm').length"), 1);
  assert.equal(run("S.chd"), '');
  assert.equal(run("$('chm').value"), '');
});

test('گفتگوی گزارش‌های شخصی: تیک خوانده‌شدن فقط پس از همگام‌سازی (!isDirty)، پیام حذف‌شده، حذف pr و ایزوله‌سازی پرسنل', () => {
  const { run } = load();
  setup(run, { id: 'sama', name: 'سما', role: 'staff' });
  const now = Date.now();
  // پیام محلیِ هنوز ارسال‌نشده (dirty) حتی با at <= peerCur نباید «خوانده شد» بگیرد
  doc(run, 'pmr', 'a_sama', { u: 'sama', at: now + 50000 });
  run(`$('chm').value = 'پیام محلی'; F.chSend();`);
  const mid = run("A('pm')[0].id");
  assert.equal(run(`isDirty('pm', '${mid}')`), true);
  let html = run('V.chat()');
  assert.ok(!html.includes('خوانده شد'));
  run(`D.pm.get('${mid}').dirty = 0;`);
  html = run('V.chat()');
  assert.match(html, /✓✓ خوانده شد/);

  // اگر S.chu برای پرسنل به کاربر دیگری ست شده باشد، باز هم فقط در thread خودش می‌بیند و می‌فرستد
  doc(run, 'pm', 'n1', { u: 'navid', from: 'navid', t: 'پیام محرمانه نوید' });
  run(`S.chu = 'navid'; $('chm').value = 'پیام سما به مدیر'; F.chSend();`);
  html = run('V.chat()');
  assert.ok(!html.includes('پیام محرمانه نوید'));
  assert.ok(run("A('pm').some(m => m.u === 'sama' && m.t === 'پیام سما به مدیر')"));
  assert.ok(!run("A('pm').some(m => m.u === 'navid' && m.from === 'sama')"));

  // جایگزین «پیام حذف شده» وقتی هدف پاسخ حذف شده باشد، و پاک‌شدن S.chr نامعتبر هنگام ارسال/رندر
  doc(run, 'pm', 'm_rep', { u: 'sama', from: 'admin', t: 'با رفرنس حذف‌شده', r: 'gone_id' });
  run(`S.chr = 'gone_id';`);
  html = run('V.chat()');
  assert.match(html, /پیام حذف شده/);
  assert.equal(run('S.chr'), null);
  run(`S.chr = 'gone_id'; $('chm').value = 'بدون رفرنس معلق'; F.chSend();`);
  assert.equal(run("A('pm').find(m => m.t === 'بدون رفرنس معلق').r"), undefined);

  // مدیر می‌تواند گزارش قدیمی pr را با F.chDel('pr', id) حذف کند
  run(`ME = { id: 'admin', name: 'دکتر', role: 'admin' };`);
  doc(run, 'pr', 'p_old', { u: 'sama', day: run('today()'), t: 'گزارش قدیمی قابل حذف' });
  run(`F.chOpen('sama'); F.chDel('pr', 'p_old');`);
  assert.equal(run("G('pr', 'p_old')"), null);
  assert.ok(!run('V.chat()').includes('گزارش قدیمی قابل حذف'));

  // تغییر تب با F.go باید وضعیت موقت گفتگو را پاک کند
  run(`F.chOpen('sama'); S.chd = 'پیش‌نویس'; S.chr = '${mid}'; S.chq = 'جستجو'; F.go('arp');`);
  assert.equal(run('S.chu'), null);
  assert.equal(run('S.chr'), null);
  assert.equal(run('S.chd'), '');
  assert.equal(run('S.chq'), '');
  assert.equal(run('S.chsc'), 0);
});

test('گفتگوی گزارش‌های شخصی: pull وقتی تب chat باز است thread فعال را خوانده علامت می‌زند و scrollFlag فقط پس از open/send ست می‌شود', async () => {
  const { run } = load();
  setup(run, { id: 'admin', name: 'دکتر', role: 'admin' });
  run(`READY.chat = 1; READY.admin = 1;`);
  // شبیه‌سازی باز کردن گفتگو + دریافت پیام جدید از طریق pull()
  run(`F.chOpen('sama');`);
  assert.equal(run('S.chsc'), 0);
  const incomingTs = Date.now() + 1000;
  run(`navigator.onLine = true; api = async () => ({ users: USERS, docs: [{ c: 'pm', id: 'm_pull', d: { u: 'sama', from: 'sama', t: 'پیام از همگام‌سازی' }, ts: ${incomingTs}, del: 0 }], cursor: ${incomingTs}, more: false });`);
  await run('pull()');
  assert.equal(run("G('pmr', 'a_sama').at"), incomingTs);
  assert.equal(run('chUnread("sama", "admin")'), 0);
  // رندر ناشی از pull نباید flag اسکرول را ست کند
  assert.equal(run('S.chsc'), 0);
  // ارسال پیام باید scrollFlag را ست کند و render() آن را مصرف/صفر کند
  run(`$('chm').value = 'سلام بعد از pull'; F.chSend();`);
  assert.equal(run('S.chsc'), 0);
});
