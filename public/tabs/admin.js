'use strict';
/* admin tabs: dash (+ dat dlv dlg dal dod dun dzn), tk, arp, usr */
const STAFF = () => USERS.filter(u => u.role !== 'admin');
const ordL = shOpen;                                   // فهرست باز کسری مدیر (کم‌موجودی/ناموجود، سفارش‌نشده، غیرتکراری)
const wkStart = () => { const t = today(); return addD(t, -((dt(t).getDay() + 1) % 7)); };      // Saturday

/* ---------- dashboard (طراحی جدید؛ منبع همه‌ی اعداد: داده‌ی واقعی همین اپ) ---------- */
const adIds = () => new Set(USERS.filter(u => u.role === 'admin').map(u => u.id));
const monStart = () => addD(today(), -(jparts(today())[2] - 1));
const wkHrs = (u, ws) => A('att').filter(x => x.u === u && x.day >= ws && x.out).reduce((a, x) => a + (x.out - x.in) / 36e5, 0);
const attSt = (u, t) => A('att').some(x => x.u === u && x.day === t) ? 'p' : A('lv').some(x => x.u === u && x.st === 'ok' && x.day === t) ? 'l' : 'a';
const ATN = { p: ['حاضر', 'ok', 's'], l: ['مرخصی', 'cal', 'o'], a: ['غایب', 'wn', 'n'] };
const chip = (k, txt, ic) => `<span class="st ${k}">${txt}${ic ? svg(ic) : ''}</span>`;
const dOd = () => A('tk').filter(x => x.st !== 'done' && x.d < today());
const dUn = () => A('sh').filter(x => !shSt(x) && !x.dup);
const dNear = () => { const nm = nowM_(); return A('ex').filter(x => exActive(x) && x.y * 12 + x.m - (nm.y * 12 + nm.m) <= 3); };
const zoneStat = z => { const o = zProg(z); return { z, n: o.n, d: o.d, p: o.p, o }; };
const actList = n => { const ad = adIds(); return A('lg').filter(l => !ad.has(l.u)).sort((a, b) => b.w - a.w).slice(0, n); };
const actIcon = t => /گزارش/.test(t) ? 'rep' : /کسری/.test(t) ? 'box' : /وظیفه/.test(t) ? 'ok' : /مرخصی/.test(t) ? 'cal' : 'usr';
const actTxt = l => { const n = UN(l.u); return l.t.includes(n) ? l.t : n + ' — ' + l.t; };
const actTime = l => iso(l.w) === today() ? tm(l.w) : fd(iso(l.w)) + '، ' + tm(l.w);
const dBack = () => `<button class="s bk"${ck('go', 'dash')}>${svg('back')} بازگشت به داشبورد</button>`;
const dMore = (f, ...a) => `<button class="s sm"${ck(f, ...a)}>مشاهده همه ${svg('chev')}</button>`;
const sCard = (c, ct2, ic, big, label, f, ...a) => `<button class="sc" style="--c:var(--${c});--ct:var(--${ct2})"${ck(f, ...a)}><span class="ico">${svg(ic)}</span><span class="sv"><b>${big}</b><small>${label}</small></span>${svg('chev')}</button>`;
const barCls = p => p >= 80 ? 'g' : p >= 50 ? 'a' : 'r';

/* هشدارها: هر مورد فقط وقتی هست که واقعاً وجود داشته باشد */
const dAlerts = () => {
  const t = today(), near = dNear(), sh = ordL(), dup = A('sh').filter(x => x.dup && !x.ord), od = dOd(), pend = A('lv').filter(x => x.st === 'p'), un = dUn(), far = [...new Set(A('att').filter(x => x.day === t && (x.far || x.ofar)).map(x => x.u))];
  return [
    near.length && { c: 'co', i: 'hr', t: 'اقلام نزدیک انقضا', n: near.length, u: 'قلم', go: ['go', 'aex'], L: near.slice(0, 6).map(x => x.n) },
    sh.length && { c: 'pl', i: 'box', t: 'کسری‌های ثبت‌شده', n: sh.length, u: 'قلم', go: ['gos'], L: sh.slice(0, 6).map(x => x.n) },
    dup.length && { c: 'am', i: 'wn', t: 'کسری‌های تکراری', n: dup.length, u: 'قلم', go: ['gos'], L: dup.slice(0, 6).map(x => x.n) },
    od.length && { c: 'co', i: 'ok', t: 'وظایف عقب‌افتاده', n: od.length, u: 'وظیفه', go: ['go', 'dod'], L: od.slice(0, 6).map(x => x.t + ' (' + UN(x.to) + ')') },
    pend.length && { c: 'co', i: 'cal', t: 'مرخصی در انتظار تأیید', n: pend.length, u: 'درخواست', go: ['go', 'dlv'], L: pend.slice(0, 6).map(x => UN(x.u) + ' · ' + fd(x.day)) },
    un.length && { c: 'am', i: 'wn', t: 'کسری‌های بررسی‌نشده توسط مسئول شیفت', n: un.length, u: 'قلم', go: ['go', 'dun'], L: un.slice(0, 6).map(x => x.n) },
    far.length && { c: 'am', i: 'usr', t: 'ورود/خروج خارج از محدوده امروز', n: far.length, u: 'نفر', go: ['go', 'dat'], L: far.map(UN) },
  ].filter(Boolean);
};

V.dash = () => {
  const t = today(), ws = monStart(), TD = A('att').filter(x => x.day === t);
  const pend = A('lv').filter(x => x.st === 'p'), od = dOd(), un = dUn(), near = dNear();
  const nearV = near.reduce((a, x) => a + x.c * price(x.n), 0), came = new Set(TD.map(x => x.u)).size;
  const rows = STAFF().map(u => ({ u, s: attSt(u.id, t), h: wkHrs(u.id, ws) })), cnt = k => rows.filter(r => r.s === k).length;
  const AC = actList(3), Z = [1, 2, 3].map(zoneStat), AL = dAlerts();
  return `<div class="stat2">${sCard('pr', 'pr', 'users', fa(came) + ' از ' + fa(STAFF().length), 'حاضر امروز', 'go', 'dat')}${sCard('co', 'cot', 'cal', fa(pend.length), 'مرخصی در انتظار', 'go', 'dlv')}${sCard('pl', 'plt', 'box', fa(ordL().length), 'کسری برای سفارش', 'gos')}${sCard('am', 'amt', 'hr', fa(near.length), 'نزدیک انقضا (۳ ماه)', 'go', 'aex')}</div>
  <div class="c">${ct('pr', 'users', 'پایش ساعات کاری', dMore('go', 'dat'))}<small>${fa(cnt('p'))} حاضر · ${fa(cnt('l'))} مرخصی · ${fa(cnt('a'))} غایب</small>
  <div class="rw g3 hd3"><small>کارمند</small><small>وضعیت</small><small>ساعات این ماه</small></div>${rows.map(r => `<button class="rw g3"${ck('dAt', r.u.id)}><span class="nm">${onl(r.u.id)}${e(r.u.name)}</span>${chip(ATN[r.s][2], ATN[r.s][0], ATN[r.s][1])}<span>${fa(+r.h.toFixed(1))}</span></button>`).join('') || '<small>کارمندی ثبت نشده است</small>'}</div>
  <div class="c">${ct('bl', 'rep', 'گزارش روزانه', dMore('go', 'arp'))}${STAFF().map(u => { const r = G('rp', u.id + '_' + t); return `<button class="rw g3"${ck('dRp', u.id)}><span class="nm">${onl(u.id)}${e(u.name)}</span>${chip(r ? 's' : 'n', r ? 'ارسال شده' : 'ارسال نشده', r ? 'ok' : 'wn')}<small>${r && r.sub ? tm(r.sub) : '—'}${r && (r.ed || []).length ? ' · ویرایش‌شده' : ''}</small></button>`; }).join('') || '<small>کارمندی ثبت نشده است</small>'}</div>
  <div class="c">${ct('pr', 'bolt', 'آخرین فعالیت کاربران', dMore('go', 'dlg'))}${AC.map(l => `<button class="rw ac"${ck('dLg', l.id)}><span class="ico">${svg(actIcon(l.t))}</span><span class="ax">${e(actTxt(l))}</span><small>${actTime(l)}</small></button>`).join('') || '<small>هنوز فعالیتی ثبت نشده است</small>'}</div>
  <div class="c">${ct('pr', 'bars', 'پیشرفت نواحی')}<small>درصد اقلام بررسی‌شده (تیک‌خورده) در فهرست هر ناحیه</small>${Z.map(s => `<button class="rw zr"${ck('dZn', s.z)}><span class="zt">ناحیه ${fa(s.z)}${s.n ? ' — ' + fa(s.d) + ' از ' + fa(s.n) + ' قلم' : ' — ثبت نشده'}</span><span class="bar"><i class="${barCls(s.p)}" style="width:${s.p}%"></i></span><span class="pc ${barCls(s.p)}">${fa(s.p)}٪</span>${svg('chev')}</button>`).join('')}</div>
  <div class="c al-c">${ct('co', 'wn', 'هشدارهای مهم', AL.length > 3 ? dMore('go', 'dal') : '')}${AL.slice(0, 3).map(a => `<button class="rw al"${ck(...a.go)}><span class="ico" style="--c:var(--${a.c})">${svg(a.i)}</span><span class="ax">${a.t}</span><b>${fa(a.n)} ${a.u}</b>${svg('chev')}</button>`).join('') || '<small>هشداری وجود ندارد</small>'}${AL.length && AL.length <= 3 ? `<div class="r" style="justify-content:flex-end">${dMore('go', 'dal')}</div>` : ''}</div>
  <div class="c sum"><button class="sm2"${ck('go', 'dod')}><small>وظایف عقب‌افتاده</small><b>${fa(od.length)}</b></button><button class="sm2"${ck('go', 'dun')}><small>بررسی‌نشده (مسئول شیفت)</small><b>${fa(un.length)}</b></button><button class="sm2"${ck('go', 'aex')}><small>ارزش تقریبی نزدیک انقضا</small><b>${nearV ? mf(nearV) + ' <small>' + e(unit()) + '</small>' : '—'}</b></button></div>`;
};
function nowM_() { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1 }; }
F.gos = () => { S.os = 'sh'; F.go('ord'); };
F.dAt = u => { S.dtu = u; F.go('dat'); };
F.dAtSel = u => { S.dtu = S.dtu === u ? '' : u; render(); };
F.dRp = u => { S.rw = u; S.rd = today(); S.rmode = 'one'; F.go('arp'); };
F.dLg = id => { S.lgx = id; F.go('dlg'); };
F.dLgSel = id => { S.lgx = id; render(); };
F.dZn = z => { S.dz = z; F.go('dzn'); };

/* ---------- صفحه‌های جزئیات داشبورد ---------- */
const hhmm = ms => ms ? tm(ms) : '';
const hm24 = ms => ms ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms) : '';   // برای فیلد ساعت (ارقام لاتین)
const toMs = (day, t) => t ? new Date(`${day}T${t}:00+03:30`).getTime() : 0;           // ساعت ایران (بدون ساعت تابستانی)

/* ---------- ساعات کاری: جدول هفتگی، بازه گزارش و محاسبه کارکرد ---------- */
const WDF = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const HRS = 36e5;
const validTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');
const hmMin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const segMin = s => Array.isArray(s) ? Math.max(0, hmMin(s[1]) - hmMin(s[0])) : 0;
const dayMin = segs => (Array.isArray(segs) ? segs : []).reduce((a, s) => a + segMin(s), 0);
const weekMin = wh => (Array.isArray(wh) ? wh : []).reduce((a, segs) => a + dayMin(segs), 0);
const workDayCount = wh => (Array.isArray(wh) ? wh : []).filter(s => Array.isArray(s) && s.length).length;
const DEF_WH = () => [0, 1, 2, 3, 4, 5].map(() => [['08:00', '16:00']]).concat([[]]);
const whNorm = raw => {
  if (!Array.isArray(raw) || raw.length !== 7) return null;
  return raw.map(day => {
    if (!Array.isArray(day)) return [];
    const out = [];
    for (const s of day) {
      if (out.length >= 2) break;
      if (!Array.isArray(s) || s.length < 2) continue;
      const a = s[0], b = s[1];
      if (!validTime(a) || !validTime(b) || hmMin(b) <= hmMin(a)) continue;
      out.push([a, b]);
    }
    return out;
  });
};
const whOf = id => whNorm((G('cfg', id) || {}).wh) || DEF_WH();
const faNum = (n, dec = 1) => { const p = Math.pow(10, dec), r = Math.round(Number(n) * p) / p; return fa(String(r)).replace('.', '٫'); };
const dhm = ms => {
  const m = Math.max(0, Math.round((ms || 0) / 6e4)), h = Math.floor(m / 60), mi = m % 60;
  if (!m) return '۰ ساعت';
  return (h ? fa(h) + ' ساعت' : '') + (mi ? (h ? ' و ' : '') + fa(mi) + ' دقیقه' : '');
};
const shortDur = ms => { const m = Math.max(0, Math.round((ms || 0) / 6e4)), h = Math.floor(m / 60), mi = m % 60; return fa(h) + ':' + fa(String(mi).padStart(2, '0')); };
const hrsTxt = ms => faNum((ms || 0) / HRS, 1);
const pIdx = iso => (dt(iso).getDay() + 1) % 7;                       // ۰=شنبه … ۶=جمعه

/* بازه گزارش */
const MAXSPAN = 366;
const wFixRange = (from, to, by) => {
  let f = isoOk(from) || monStart(), t = isoOk(to) || today(), msg = '';
  if (dnum(f) > dnum(t)) {
    if (by === 'to') { f = t; msg = 'تاریخ شروع به تاریخ پایان تنظیم شد'; }
    else { t = f; msg = 'تاریخ پایان به تاریخ شروع تنظیم شد'; }
  }
  if (dnum(t) - dnum(f) > MAXSPAN) {
    if (by === 'to') { f = addD(t, -MAXSPAN); msg = 'بازه حداکثر یک سال است؛ تاریخ شروع اصلاح شد'; }
    else { t = addD(f, MAXSPAN); msg = 'بازه حداکثر یک سال است؛ تاریخ پایان اصلاح شد'; }
  }
  return { from: f, to: t, msg };
};
const wRange = () => { const r = wFixRange(isoOk(S.wfrom) || monStart(), isoOk(S.wto) || today(), ''); return { from: r.from, to: r.to }; };
const wPresetRange = k => k === 'd7' ? [addD(today(), -6), today()] : k === 'd30' ? [addD(today(), -29), today()] : [monStart(), today()];
const wPresetOn = (k, rng) => S.wp === k || (!S.wp && k === 'month' && rng.from === monStart() && rng.to === today());

/* محاسبه کارکرد در بازه */
const wIdx = () => {
  const att = new Map(), lv = new Map();
  for (const r of A('att')) {
    const k = r.u + '|' + r.day;
    if (!att.has(k)) att.set(k, []);
    att.get(k).push(r);
  }
  for (const l of A('lv')) {
    if (l.st !== 'ok') continue;
    const k = l.u + '|' + l.day;
    if (!lv.has(k)) lv.set(k, []);
    lv.get(k).push(l);
  }
  return { att, lv };
};
const lvMs = l => {
  if (!l) return 0;
  const h = Number(l.h);
  if (Number.isFinite(h) && h > 0) return h * HRS;
  if (validTime(l.f) && validTime(l.to)) return Math.max(0, hmMin(l.to) - hmMin(l.f)) * 60000;
  if (typeof l.f === 'number' && typeof l.to === 'number' && Number.isFinite(l.f) && Number.isFinite(l.to)) return Math.max(0, l.to - l.f) * HRS;
  return 0;
};
const wCalc = (uId, from, to, idx) => {
  const wh = whOf(uId), t0 = dnum(today()), ix = idx || wIdx();
  const days = []; let worked = 0, deficit = 0, overtime = 0, expected = 0, leave = 0, workDays = 0;
  let d = from, guard = 0;
  while (dnum(d) <= dnum(to) && guard++ < 400) {
    const wd = pIdx(d), segs = wh[wd] || [], work = segs.length > 0, future = dnum(d) > t0;
    const expDay = dayMin(segs) * 60000;
    const recs = ((ix.att.get(uId + '|' + d)) || []).slice().sort((a, b) => a.in - b.in);
    const open = recs.some(r => !r.out);
    const rawW = recs.reduce((s, r) => s + (r.out ? Math.max(0, r.out - r.in) : 0), 0);
    const w = Math.round(rawW / 6e4) * 6e4;
    let leaveMs = 0;
    if (work) {
      const lvs = ix.lv.get(uId + '|' + d) || [];
      if (lvs.some(l => l.t === 'd')) leaveMs = expDay;
      else leaveMs = Math.min(lvs.filter(l => l.t === 'h').reduce((s, l) => s + lvMs(l), 0), expDay);
    }
    const expBase = work ? Math.max(0, expDay - leaveMs) : 0;
    let ot = 0, df = 0;
    if (!future && !open) {
      if (work) { ot = Math.max(0, w - expBase); df = Math.max(0, expBase - w); }
      else { ot = w; df = 0; }
    }
    if (!future) {
      worked += w;
      expected += expBase;
      if (work) { leave += leaveMs; workDays++; }
      if (!open) { deficit += df; overtime += ot; }
    }
    days.push({ day: d, wd, work, future, recs, open, worked: w, leave: leaveMs, expected: expBase, ot, def: df });
    d = addD(d, 1);
  }
  return { days, worked, deficit, overtime, expected, leave, workDays };
};
const aeSheet = () => {
  const f = S.ae; return `<div class="ov"${ck('aeClose')}></div><div class="sheet" role="dialog"><div class="r sp"><b>${f.id ? 'ویرایش' : 'افزودن'} ورود و خروج · ${e(UN(f.u))}</b><button class="s sm"${ck('aeClose')}>بستن</button></div>
  <label><small>تاریخ</small>${jdi('aedd', f.day, 'aeDate')}</label>
  <div class="r2"><label><small>ساعت ورود</small><input type="time" value="${f.inn || ''}"${ch('aeSet', 'inn')}></label><label><small>ساعت خروج (خالی = هنوز خارج نشده)</small><input type="time" value="${f.out || ''}"${ch('aeSet', 'out')}></label></div>
  <button class="addbtn" style="width:100%;margin-top:12px"${ck('aeSave')}>ذخیره</button></div>`;
};
const wBadge = d => {
  if (d.future) return '<span class="st g">در آینده</span>';
  if (d.open) return '<span class="st o">خروج ثبت نشده</span>';
  if (d.leave > 0 && d.worked === 0 && d.recs.length === 0 && d.expected === 0) return '<span class="st l">مرخصی</span>';
  if (!d.work) return d.worked > 0 ? `<span class="st b">+ ${shortDur(d.ot)}</span>` : '<span class="st g">تعطیل</span>';
  if (d.worked === 0) return d.leave > 0 ? `<span class="st c">− ${shortDur(d.def)}</span>` : '<span class="st n">غایب</span>';
  if (d.ot > 0) return `<span class="st b">+ ${shortDur(d.ot)}</span>`;
  if (d.def > 0) return `<span class="st c">− ${shortDur(d.def)}</span>`;
  return '';                                                 // روز عادی: بدون برچسب
};
const wRec = r => `<div class="r sp rec"><small>${r.far || r.ofar ? '<span class="b w">خارج از محدوده</span> ' : ''}${r.out ? `ورود ${tm(r.in)} · خروج ${tm(r.out)} · ${dhm(r.out - r.in)}` : `ورود ${tm(r.in)} · خروج ثبت نشده`}</small><span class="r" style="flex-wrap:nowrap;gap:4px"><button class="s sm"${ck('aeOpen', r.id)}>ویرایش</button><button class="s sm"${ck('aeDel', r.id)}>حذف</button></span></div>`;
F.wFrom = iso => { const cur = wRange(), r = wFixRange(iso, cur.to, 'from'); S.wfrom = r.from; S.wto = r.to; S.wp = null; if (r.msg) toast(r.msg); render(); };
F.wTo = iso => { const cur = wRange(), r = wFixRange(cur.from, iso, 'to'); S.wfrom = r.from; S.wto = r.to; S.wp = null; if (r.msg) toast(r.msg); render(); };
F.wPreset = k => { const key = k === 'd7' || k === 'd30' ? k : 'month', [from, to] = wPresetRange(key), r = wFixRange(from, to, key); S.wfrom = r.from; S.wto = r.to; S.wp = key; if (r.msg) toast(r.msg); render(); };
V.dat = () => {
  const idx = wIdx(), rng = wRange(), u = S.dtu, staff = STAFF();
  const rows = staff.map(x => ({ u: x, r: wCalc(x.id, rng.from, rng.to, idx) }));
  const sel = u ? staff.find(x => x.id === u) : null, sr = sel ? rows.find(x => x.u.id === sel.id).r : null;
  const nDays = dnum(rng.to) - dnum(rng.from) + 1;
  const pchip = (k, l) => `<button class="chip${wPresetOn(k, rng) ? ' on' : ''}"${ck('wPreset', k)}>${l}</button>`;
  const range = `<div class="c">${ct('pr', 'cal', 'بازه گزارش')}
    <div class="r2"><label><small>از تاریخ</small>${jdi('wfd', rng.from, 'wFrom')}</label><label><small>تا تاریخ</small>${jdi('wtd', rng.to, 'wTo')}</label></div>
    <div class="wrap">${pchip('month', 'این ماه')}${pchip('d7', '۷ روز اخیر')}${pchip('d30', '۳۰ روز اخیر')}</div>
    <small>از ${fd(rng.from)} تا ${fd(rng.to)} · ${fa(nDays)} روز · مبنا: ساعات کاری تعریف‌شده هر کاربر</small></div>`;
  const summary = `<div class="c">${ct('bl', 'rep', 'خلاصه پرسنل در بازه')}
    <small>برای ریز کارکرد روزانه، یک نفر را انتخاب کنید</small>
    <div class="rw g4 hd3"><small>کارمند</small><small>کارکرد</small><small>کسری</small><small>اضافه</small></div>
    ${rows.map(({ u: x, r }) => `<button class="rw g4${u === x.id ? ' on' : ''}"${ck('dAtSel', x.id)}><span class="nm">${onl(x.id)}${e(x.name)}</span><span>${hrsTxt(r.worked)}</span><span${r.deficit ? ' style="color:var(--cot);font-weight:700"' : ''}>${r.deficit ? hrsTxt(r.deficit) : '—'}</span><span${r.overtime ? ' style="color:var(--blt);font-weight:700"' : ''}>${r.overtime ? hrsTxt(r.overtime) : '—'}</span></button>`).join('') || '<small>کارمندی ثبت نشده است</small>'}</div>`;
  let det = '<div class="c"><small>برای دیدن جزئیات، یک کارمند را انتخاب کنید</small></div>';
  if (sel) {
    const LV = A('lv').filter(x => x.u === sel.id).sort((a, b) => a.day < b.day ? 1 : -1), chUn = chUnread(sel.id, 'admin');
    det = `<div class="c" id="det">${ct('pr', 'usr', e(UN(sel.id)), `<span class="r" style="gap:6px"><button class="s sm"${ck('chOpen', sel.id)}>گفتگو${chUn ? ` <span class="ch-badge">${fa(chUn)}</span>` : ''}</button><button class="addbtn sm"${ck('aeOpen', '')}>+ افزودن ورود/خروج</button></span>`)}
    <div class="stat3">
      <div class="stt" style="--c:var(--pr);--ct:var(--pr)"><small>مجموع کارکرد</small><b>${dhm(sr.worked)}</b></div>
      <div class="stt" style="--c:var(--co);--ct:var(--cot)"><small>کسری کار</small><b>${dhm(sr.deficit)}</b></div>
      <div class="stt" style="--c:var(--bl);--ct:var(--blt)"><small>اضافه کار</small><b>${dhm(sr.overtime)}</b></div>
    </div>
    <small>${fa(sr.workDays)} روز کاری · انتظار ${dhm(sr.expected)} · مرخصی تأییدشده ${dhm(sr.leave)}</small>
    <hr><b>ریز کارکرد</b>
    ${sr.days.slice().reverse().map(d => {
      const bdg = wBadge(d);
      const dev = !d.future && (d.open || (!d.work && d.worked > 0) || (d.work && (d.ot > 0 || d.def > 0 || (d.worked === 0 && d.leave === 0))));
      const noRec = !d.recs.length && !d.future && d.work && d.leave === 0 ? '<small>بدون ثبت ورود/خروج</small>' : '';
      return `<div class="at"><div class="r sp"><b>${fd(d.day)} (${fw(d.day)})</b>${bdg}</div>
      ${d.leave > 0 ? `<small>مرخصی تأییدشده: ${dhm(d.leave)}</small>` : ''}
      ${d.recs.length ? d.recs.map(wRec).join('') : noRec}
      ${dev ? `<div class="r dayfoot"><small>کارکرد روز: ${dhm(d.worked)}</small><small>انتظار: ${d.expected ? dhm(d.expected) : '۰ ساعت'}</small></div>` : ''}</div>`;
    }).join('') || '<small>در این بازه روزی نیست</small>'}
    <hr><b>تاریخچه مرخصی‌ها</b>${LV.map(x => `<div class="r sp" style="margin:4px 0"><span>${fd(x.day)} · ${lvTxt(x)}</span><span class="b ${x.st === 'no' ? 'w' : ''}">${{ p: 'در انتظار', ok: 'تأیید شد', no: 'رد شد' }[x.st]}</span></div>`).join('') || '<br><small>مرخصی ثبت نشده است</small>'}</div>`;
  }
  return `${dBack()}<h2>پایش ساعات کاری</h2>${range}${summary}${det}${S.ae ? aeSheet() : ''}`;
};
F.aeOpen = id => { const x = id ? G('att', id) : null; S.ae = x ? { id, u: x.u, day: x.day, inn: hm24(x.in), out: hm24(x.out) } : { id: '', u: S.dtu, day: today(), inn: '', out: '' }; render(); };
F.aeClose = () => { S.ae = null; render(); };
F.aeSet = (v, k) => { S.ae[k] = v; };
F.aeDate = iso => { S.ae.day = iso; render(); };
F.aeSave = () => {
  const f = S.ae, i = toMs(f.day, f.inn), o = toMs(f.day, f.out);
  if (!i) return toast('ساعت ورود را وارد کنید');
  if (o && o <= i) return toast('ساعت خروج باید بعد از ورود باشد');
  if (f.id) upd('att', f.id, { day: f.day, in: i, out: o || 0 }); else put('att', uid(), { u: f.u, day: f.day, in: i, out: o || 0 });
  lg((f.id ? 'ورود و خروج ' : 'ورود و خروج جدید برای ') + UN(f.u) + (f.id ? ' ویرایش شد' : ' ثبت شد')); S.ae = null; render(); toast('ذخیره شد');
};
F.aeDel = id => { if (!confirm('این ورود/خروج حذف شود؟')) return; const x = G('att', id); rm('att', id); lg('ورود و خروج ' + UN(x.u) + ' حذف شد'); render(); };
V.dlv = () => {
  const pend = A('lv').filter(x => x.st === 'p').sort((a, b) => a.day < b.day ? -1 : 1), done = A('lv').filter(x => x.st !== 'p').sort((a, b) => a.day < b.day ? 1 : -1).slice(0, 15);
  return `${dBack()}<h2>درخواست‌های مرخصی</h2>
  <div class="c">${ct('co', 'cal', 'در انتظار تأیید')}${pend.map(x => `<div class="r sp" style="margin:6px 0"><span>${e(UN(x.u))} · ${fd(x.day)} · ${lvTxt(x)}${x.x ? ' <span class="b w">استثنا</span>' : ''}</span><span><button${ck('ap', x.id, 1)}>تأیید</button> <button class="s"${ck('ap', x.id, 0)}>رد</button></span></div>`).join('') || '<small>درخواستی در انتظار نیست</small>'}</div>
  <div class="c">${ct('pr', 'cl', 'آخرین تصمیم‌ها')}${done.map(x => `<div class="r sp" style="margin:4px 0"><span>${e(UN(x.u))} · ${fd(x.day)} · ${lvTxt(x)}</span><span class="b ${x.st === 'no' ? 'w' : ''}">${x.st === 'ok' ? 'تأیید شد' : 'رد شد'}</span></div>`).join('') || '<small>سابقه‌ای نیست</small>'}</div>`;
};
V.dod = () => `${dBack()}<h2>وظایف عقب‌افتاده</h2>${tkGroups(dOd()) || '<div class="c"><small>وظیفه‌ی عقب‌افتاده‌ای نیست</small></div>'}`;
V.dun = () => `${dBack()}<h2>کسری‌های بررسی‌نشده</h2><div class="c"><small>کسری‌هایی که مسئول شیفت هنوز وضعیتشان را مشخص نکرده است</small>${dUn().sort((a, b) => b._ts - a._ts).map(x => `<div class="r sp" style="margin:5px 0"><span>${e(x.n)}</span><small>${e(UN(x.u))} · ${x.day ? fd(x.day) : ''}</small></div>`).join('') || '<br><small>مورد بررسی‌نشده‌ای نیست</small>'}</div>`;
V.dzn = () => {
  const z = S.dz || 1, s = zoneStat(z), P = s.o.P, L = A('ex').filter(x => x.z === z && exActive(x)).sort((a, b) => (a.y * 12 + a.m) - (b.y * 12 + b.m));
  const ok = L.filter(x => exAdd(x) === P || exRev(x) === P), no = L.filter(x => !(exAdd(x) === P || exRev(x) === P));
  const row = x => `<div class="r sp" style="margin:4px 0"><span>${e(x.n)}</span><small><bdi dir="ltr">${x.y}/${String(x.m).padStart(2, '0')}</bdi> · ${fa(x.c)} عدد</small></div>`;
  return `${dBack()}<h2>ناحیه ${fa(z)} · ${fa(s.p)}٪ پیشرفت این دوره</h2>
  <div class="c"><span class="bar"><i class="${barCls(s.p)}" style="width:${s.p}%"></i></span><small>${fa(s.d)} از ${fa(s.n)} قلم فعال بررسی یا ثبت شده</small><br><small>این دوره: ${fa(s.o.add)} قلم تازه · ${fa(s.o.exp)} تاریخ‌گذشته · ${fa(s.o.fin)} اتمام</small><br><button class="s"${ck('az0', z)}>فهرست کامل ناحیه</button></div>
  <div class="c">${ct('co', 'wn', 'بررسی‌نشده (' + fa(no.length) + ')')}${no.map(row).join('') || '<small>همه‌ی اقلام این دوره بررسی شده‌اند</small>'}</div>
  <div class="c">${ct('pr', 'ok', 'بررسی‌شده و تازه‌اضافه (' + fa(ok.length) + ')')}${ok.map(row).join('') || '<small>هنوز موردی بررسی نشده است</small>'}</div>`;
};
F.az0 = z => { S.az = z; F.go('az'); };
V.dlg = () => {
  const L = actList(60), sel = S.lgx && G('lg', S.lgx);
  return `${dBack()}<h2>تاریخچه فعالیت کاربران</h2>
  ${sel ? `<div class="c">${ct('pr', actIcon(sel.t), 'جزئیات عملیات')}<div>${e(actTxt(sel))}</div><small>کاربر: ${e(UN(sel.u))} · ${fd(iso(sel.w))} (${fw(iso(sel.w))}) · ساعت ${tm(sel.w)}</small></div>` : ''}
  <div class="c">${L.map(l => `<button class="rw ac${sel && sel.id === l.id ? ' on' : ''}"${ck('dLgSel', l.id)}><span class="ico">${svg(actIcon(l.t))}</span><span class="ax">${e(actTxt(l))}</span><small>${actTime(l)}</small></button>`).join('') || '<small>هنوز فعالیتی ثبت نشده است</small>'}</div>`;
};
V.dal = () => `${dBack()}<h2>هشدارهای مهم</h2>${dAlerts().map(a => `<div class="c">${ct(a.c, a.i, a.t, `<b>${fa(a.n)} ${a.u}</b>`)}${a.L.map(x => `<div>• ${e(x)}</div>`).join('')}${a.n > a.L.length ? `<small>و ${fa(a.n - a.L.length)} مورد دیگر</small><br>` : ''}<button class="s sm"${ck(...a.go)}>باز کردن ${svg('chev')}</button></div>`).join('') || '<div class="c"><small>هشداری وجود ندارد</small></div>'}`;
F.ap = (id, y) => {
  const x = G('lv', id); if (!x) return;
  upd('lv', id, { st: y ? 'ok' : 'no' }); lg('مرخصی ' + UN(x.u) + (y ? ' تأیید شد' : ' رد شد'));
  nf(x.u, y ? 'درخواست مرخصی شما تأیید شد' : 'درخواست مرخصی شما رد شد'); render();
};

/* ---------- tasks ---------- */
/* پیش‌فرض: فقط وظایف امروز، گروه‌بندی بر اساس کاربر (وظایف هر کاربر پشت سر هم)، هر وظیفه در حباب جدا. سابقه با تقویم شمسی پایین صفحه. */
const REPN = { once: 'یک‌بار', daily: 'هر روز', weekly: 'هفتگی', monthly: 'ماهانه' };
const repDays = r => r === 'daily' ? 1 : r === 'weekly' ? 7 : 30;
/* طراحی جدید: انتخاب پرسنل ← تقویم شمسی ← دکمه «+ افزودن وظیفه» ← وظایف همان روز (گروه‌بندی بر اساس پرسنل). فقط تاریخ مبنا است؛ هیچ ساعتی نمایش داده یا مرتب نمی‌شود. */
const tkCard = x => {
  const dn = x.st === 'done', open = (S.tkx || {})[x.id];
  return `<div class="tk${dn ? ' dn' : ''}"><div class="tkr"><button class="tkt"${ck('tkX', x.id)}>${e(x.t)}</button>${chip(dn ? 's' : 'o', dn ? 'انجام شده' : 'انجام نشده')}</div>
  <div class="r tka"><span class="b">${REPN[x.rep] || ''}</span>${x.tpl ? '<span class="b">هفتگی خودکار</span>' : ''}${x.res === 'n' && !dn ? '<span class="b w">انجام نشد (گزارش پرسنل)</span>' : ''}<span style="margin-right:auto"></span>${ME.role === 'admin' ? `${dn ? '' : `<button class="s sm"${ck('tkDone', x.id)}>انجام شد</button>`}<button class="s sm"${ck('tdel', x.id)}>حذف</button>` : ''}</div>
  ${open ? `<div class="tkd">${x.msg ? e(x.msg).replace(/\n/g, '<br>') : '<small>شرح بیشتری ثبت نشده است</small>'}${x.why ? '<br><small>علت (پرسنل): ' + e(x.why) + '</small>' : ''}</div>` : ''}</div>`;
};
const tkGroups = L => {
  const by = {}; L.forEach(x => (by[x.to] = by[x.to] || []).push(x));
  const ord = STAFF().map(u => u.id), ids = [...ord.filter(i => by[i]), ...Object.keys(by).filter(i => !ord.includes(i))];
  return ids.map(i => `<div class="c grp"><button class="gh"${ck('tkWho', i)}><span class="tku">${e(UN(i))}</span><span class="b">${fa(by[i].length)}</span></button>${by[i].sort((a, b) => a._ts - b._ts).map(tkCard).join('')}</div>`).join('');
};
const tfDays = sel => {
  const t = today(), o = []; for (let i = 0; i < 90; i++) o.push(addD(t, i));
  if (sel && !o.includes(sel)) o.unshift(sel);
  return o.map(d => `<option value="${d}"${d === sel ? ' selected' : ''}>${fd(d)} (${fw(d)})</option>`).join('');
};
const tkSheet = () => {
  const f = S.tf || { to: [], d: today(), t: '', msg: '', rep: 'once' };
  return `<div class="ov"${ck('tkClose')}></div><div class="sheet" role="dialog" aria-label="افزودن وظیفه">
  <div class="r sp"><b>افزودن وظیفه</b><button class="s sm"${ck('tkClose')}>بستن</button></div>
  <small>انتخاب پرسنل (می‌توانید چند نفر را انتخاب کنید؛ برای هر نفر وظیفه‌ی جداگانه ثبت می‌شود)</small>
  <div class="r chips">${STAFF().map(u => `<button class="chip${f.to.includes(u.id) ? ' on' : ''}"${ck('tfTo', u.id)}>${e(u.name)}</button>`).join('')}</div>
  <label><small>تاریخ انجام وظیفه (هر تاریخ)</small>${jdi('tfd', f.d, 'tfDate')}</label>
  <label><small>عنوان وظیفه</small><input value="${e(f.t)}" placeholder="مثلاً: بررسی اقلام مازاد"${ip('tfSet', 't')}></label>
  <label><small>شرح وظیفه (اختیاری؛ می‌تواند چندخطی و طولانی باشد)</small><textarea rows="5"${ip('tfSet', 'msg')}>${e(f.msg)}</textarea></label>
  <label><small>تکرار</small><select${ch('tfSet', 'rep')}>${(ME.role === 'admin' ? Object.keys(REPN) : ['once']).map(k => `<option value="${k}"${f.rep === k ? ' selected' : ''}>${REPN[k]}</option>`).join('')}</select></label>
  <button class="addbtn"${ck('tkSave')}>ثبت و ارسال وظیفه</button></div>`;
};
const tkDayNum = s => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return NaN;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? Math.round(dt.getTime() / DAY) : NaN;
};
const isRecurrenceDay = (startIso, dayIso) => {
  const s = tkDayNum(startIso), d = tkDayNum(dayIso);
  if (Number.isNaN(s) || Number.isNaN(d)) return false;
  const diff = d - s;
  return diff >= 0 && diff % 7 === 0;
};
V.tk = () => {
  const t = today(), day = S.sel_tk || t, who = S.tkw || '', TT = A('tt').filter(x => isRecurrenceDay(x.start, day)).sort((a, b) => a._ts - b._ts);
  const L = A('tk').filter(x => !who || x.to === who), DL = L.filter(x => x.d === day), marks = new Set(L.map(x => x.d)), nd = DL.filter(x => x.st === 'done').length;
  return `<div class="c psel"><label class="r"><b>انتخاب پرسنل</b><select${ch('tkW')}><option value="">همه کارکنان</option>${STAFF().map(u => `<option value="${u.id}"${who === u.id ? ' selected' : ''}>${e(u.name)}</option>`).join('')}</select></label></div>
  <div class="c">${jcal('tk', day, marks, 'dots')}${day !== t || S.co_tk ? `<div style="margin-top:8px"><button class="s sm"${ck('tkToday')}>بازگشت به امروز</button></div>` : ''}</div>
  <div class="addrow"><button class="addbtn"${ck('tkOpen')}>${svg('plus')} افزودن وظیفه</button><span class="cnt">${fa(DL.length)} وظیفه</span></div>
  <h2>${day === t ? 'وظایف امروز، ' : 'وظایف روز '}${fd(day)}${who ? ' · ' + e(UN(who)) : ''}</h2>
  ${tkGroups(DL) || '<div class="c"><small>برای این روز وظیفه‌ای ثبت نشده است.</small></div>'}
  ${DL.length ? `<div class="c sum"><div class="sm2"><small>انجام‌شده</small><b>${fa(nd)}</b></div><div class="sm2"><small>باقی‌مانده</small><b>${fa(DL.length - nd)}</b></div></div>` : ''}
  ${ME.role === 'admin' && TT.length ? `<div class="c">${ct('bl', 'cal', 'وظایف هفتگی تکرارشونده')}<small>نمونهٔ هر هفته خودکار و مستقل در کارت وظایف کاربر ساخته می‌شود. حذف یا غیرفعال‌کردن فقط نمونه‌های آینده را متوقف می‌کند؛ سوابق گذشته می‌ماند.</small>${TT.map(x => `<div class="r sp" style="margin:6px 0"><span>${e(x.t)} <small>${e(UN(x.to))} · هر هفته از ${fd(x.start)}</small> ${x.act === 0 ? '<span class="b w">غیرفعال</span>' : '<span class="b">فعال</span>'}</span><span><button class="s"${ck('ttAct', x.id, x.act === 0 ? 1 : 0)}>${x.act === 0 ? 'فعال‌سازی' : 'غیرفعال'}</button> <button class="s"${ck('ttDel', x.id)}>حذف</button></span></div>`).join('')}</div>` : ''}
  ${S.tkAdd ? tkSheet() : ''}`;
};
F.tkW = v => { S.tkw = v; render(); };
F.tkWho = id => { S.tkw = id; render(); };
F.tkToday = () => { S.sel_tk = today(); S.co_tk = 0; render(); };
F.tkX = id => { S.tkx = { ...(S.tkx || {}), [id]: !(S.tkx || {})[id] }; render(); };
F.tkOpen = () => { S.tkAdd = 1; S.tf = { to: S.tkw ? [S.tkw] : [], d: today(), t: '', msg: '', rep: 'once' }; render(); };   // تاریخ پیش‌فرض همیشه امروز
F.tkClose = () => { S.tkAdd = 0; render(); };
F.tfTo = id => { const a = S.tf.to; S.tf.to = a.includes(id) ? a.filter(x => x !== id) : [...a, id]; render(); };
F.tfSet = (v, k) => { S.tf[k] = v; };
F.tfDate = iso => { S.tf.d = iso; };
F.tkSave = async () => {
  const f = S.tf || {}, t = (f.t || '').trim(), msg = (f.msg || '').trim();
  if (!(f.to || []).length) return toast('پرسنل را انتخاب کنید');
  if (!t) return toast('عنوان وظیفه را بنویسید');
  const adm = ME.role === 'admin', rep = adm ? f.rep : 'once';
  let weekly = 0;
  f.to.forEach(to => {
    if (adm && rep === 'weekly') { put('tt', uid(), { t, msg, to, start: f.d, rep: 'weekly', act: 1 }); weekly = 1; }   // نمونه‌ها را سرور هر هفته می‌سازد
    else put('tk', uid(), { t, msg, to, d: f.d, rep, st: 'open' });
    nf(to, 'وظیفه جدید برای شما: ' + t); lg('وظیفه‌ای برای ' + UN(to) + ' ثبت شد');
  });
  S.tkAdd = 0; S.sel_tk = f.d; { const p = jparts(f.d), q = jparts(today()); S.co_tk = (p[0] * 12 + p[1]) - (q[0] * 12 + q[1]); } S.tf = null; render(); toast('وظیفه ثبت و ارسال شد');
  if (weekly) { await flush(); await pull(); render(); }
};
F.tkDone = id => {                                    // همان منطق «انجام شد» در ثبت گزارش پرسنل: وظیفه‌ی تکرارشونده‌ی بدون الگو نمونه‌ی بعدی می‌سازد
  if (ME.role !== 'admin') return;
  const x = G('tk', id); if (!x || x.st === 'done') return;
  upd('tk', id, { st: 'done', dn: today() });
  if (x.rep && x.rep !== 'once' && !x.tpl) put('tk', uid(), { t: x.t, to: x.to, d: addD(x.d > today() ? x.d : today(), repDays(x.rep)), rep: x.rep, st: 'open' });
  lg('وظیفه‌ی ' + UN(x.to) + ' توسط مدیر انجام‌شده ثبت شد'); render();
};
F.tdel = id => { if (ME.role !== 'admin') return; if (!confirm('این وظیفه حذف شود؟')) return; rm('tk', id); render(); };
F.ttAct = (id, v) => { if (ME.role !== 'admin') return; upd('tt', id, { act: +v }); lg('وظیفهٔ هفتگی ' + (+v ? 'فعال' : 'غیرفعال') + ' شد'); render(); };
F.ttDel = id => { if (ME.role !== 'admin') return; if (!confirm('وظیفهٔ هفتگی حذف شود؟ نمونه‌های گذشته می‌ماند و نمونهٔ جدیدی ساخته نمی‌شود.')) return; rm('tt', id); lg('وظیفهٔ هفتگی حذف شد'); render(); };

/* ---------- order tab: «کسری» (فهرست باز مدیر) و «تاریخچه سفارشات» (تقویم شمسی) ---------- */
/* موجودی/فروش/کمبود هر قلم از تحلیل موجودی بخش مالی (همان گروه‌بندی ژنریک + دوز + شکل دارویی) */
const ordGroups = () => {
  const G2 = new Map();
  ordL().sort((a, b) => b._ts - a._ts).forEach(x => { const k = nrm(x.n); if (!G2.has(k)) G2.set(k, { n: x.n, L: [] }); G2.get(k).L.push(x); });
  return [...G2.values()];
};
const ordOrdered = () => A('sh').filter(x => x.ord && x.ordAt);
V.ord = () => S.ov === 'new' ? ordNew() : ordHome();
const odS = () => S.od || (S.od = { co: '', days: '', seg: 'sh', q: '', items: [], hits: [], e: {} });
const ordHome = () => `<button class="addbtn" style="width:100%;padding:14px;font-size:15px"${ck('odStart')}>+ شروع سفارش</button>
  <div class="ac${S.odh ? ' open' : ''}"><button class="ah"${ck('odhTog')}><span><b>سوابق قبلی (بر اساس روز)</b><br><small>برای دیدن سفارشات هر روز، تقویم را باز کنید</small></span><span class="r">${svg('chev')}</span></button>${S.odh ? `<div class="ab">${ordHist()}</div>` : ''}</div>
  <div class="ac${S.odl ? ' open' : ''}"><button class="ah"${ck('odlTog')}><span><b>تاریخچه سفارشات</b> <span class="b">${fa(A('od').length)} سفارش</span><br><small>همه‌ی اقلام سفارش‌داده‌شده به تفکیک سفارش (شرکت، تاریخ، مدت چک) نگه‌داری می‌شود.</small></span><span class="r">${svg('chev')}</span></button>${S.odl ? `<div class="ab">${odCards(true)}</div>` : ''}</div>`;
const odEnt = (k, f) => ((odS().e[k] || {})[f]) || '';
const odEntry = (k, addCk) => `<div class="r" style="margin-top:7px"><input class="cnt" inputmode="numeric" placeholder="تعداد" value="${e(odEnt(k, 'q'))}"${ip('odE', k, 'q')}><input placeholder="توضیح کوتاه" value="${e(odEnt(k, 't'))}"${ip('odE', k, 't')}>${addCk}</div>`;
const odHits = () => { const o = odS(); return o.hits.map((h, i) => `<div class="item"><b>${e(h[0])}</b><br><small>موجودی ${fa(h[1])} · فروش ۳ ماهه ${fa(h[2])}</small>${odEntry('h' + h[0], `<button class="sm"${ck('odAddHit', i)}>افزودن</button>`)}</div>`).join('') + (o.q.length >= 2 && !o.hits.some(h => String(h[0]).toUpperCase() === o.q.toUpperCase()) ? `<div class="item"><b>${e(o.q)}</b><br><small>در فهرست نیست و با همین نام ثبت می‌شود</small>${odEntry('f' + o.q, `<button class="sm"${ck('odAddFree', o.q)}>ثبت با همین نام</button>`)}</div>` : ''); };
const ordNew = () => {
  const o = odS(), G2 = ordGroups().filter(g => !o.items.some(i => i.key === nrm(g.n)));
  loadFin(ordL().map(x => x.n));
  const sh = G2.map(g => `<div class="item"><div class="r sp"><b>${e(g.n)}</b><span class="b w">${[...new Set(g.L.map(x => UN(x.u)))].map(e).join('، ')}</span></div>${finInfo(g.n)}${odEntry('s' + nrm(g.n), `<button class="sm"${ck('odAddSh', nrm(g.n))}>سفارش شد</button>`)}</div>`).join('') || '<div class="c"><small>کسری‌ای باقی نمانده</small></div>';
  return `<div class="r sp"><button class="s sm"${ck('odBack')}>‹ بازگشت</button><b>${fw(today())}، ${fd(today())}</b></div>
  <div class="c"><input placeholder="نام شرکت پخش" value="${e(o.co)}"${ip('odSet', 'co')}><input style="margin-top:8px" inputmode="numeric" placeholder="مدت چک (روز)" value="${e(o.days)}"${ip('odSet', 'days')}></div>
  <div class="tabs3 two"><button class="${o.seg === 'sh' ? 'on' : ''}"${ck('odSeg', 'sh')}>خواندن کسری (${fa(G2.length)})</button><button class="${o.seg === 'ot' ? 'on' : ''}"${ck('odSeg', 'ot')}>سایر سفارشات</button></div>
  ${o.seg === 'sh' ? sh : `<div class="c"><input type="search" id="odqi" placeholder="جست‌وجو در فهرست موجودی و مصرف…" value="${e(o.q)}"${ip('odQ')}><div id="odhits">${odHits()}</div></div>`}
  <div class="c">${ct('pr', 'box', 'اقلام این سفارش', `<span class="b">${fa(o.items.length)} قلم</span>`)}${o.items.map((i, k) => `<div class="r sp" style="margin:6px 0"><span>${e(i.n)}${i.t ? `<br><small>${e(i.t)}</small>` : ''}${i.free ? '<br><small>ثبت دستی</small>' : ''}</span><span><b>${i.q ? fa(i.q) : '—'}</b> <button class="s sm"${ck('odRm', k)}>حذف</button></span></div>`).join('') || '<small>هنوز قلمی اضافه نشده</small>'}
  <button class="addbtn" style="width:100%;margin-top:10px"${ck('odSave')}>ثبت سفارش</button></div>`;
};
F.odStart = () => { S.od = null; S.ov = 'new'; render(); };
F.odBack = () => { S.ov = 'home'; render(); };
F.odSet = (v, k) => { odS()[k] = v; };
F.odE = (v, k, f) => { const o = odS(); (o.e[k] = o.e[k] || {})[f] = v; };
F.odSeg = k => { odS().seg = k; render(); };
let odTimer;
F.odQ = v => { const o = odS(); o.q = v.trim(); clearTimeout(odTimer);
  odTimer = setTimeout(async () => { if (o.q.length < 2) o.hits = []; else { try { o.hits = ((await api('fininfo', { q: o.q }, undefined, 15000)).data || {}).hits || []; } catch (_) { o.hits = []; toast('جست‌وجو ناموفق بود؛ اینترنت را بررسی کنید'); } } const box = $('odhits'); if (box) box.innerHTML = odHits(); }, 350); };
F.odAddSh = key => { const o = odS(), g = ordGroups().find(x => nrm(x.n) === key); if (!g) return; const en = o.e['s' + key] || {}; o.items.push({ key, n: g.n, q: num(en.q) || 0, t: (en.t || '').trim(), sh: g.L.map(x => x.id) }); delete o.e['s' + key]; render(); };
F.odAddHit = i => { const o = odS(), h = o.hits[i]; if (!h) return; const en = o.e['h' + h[0]] || {}; o.items.push({ key: 'h' + h[0], n: String(h[0]), q: num(en.q) || 0, t: (en.t || '').trim() }); delete o.e['h' + h[0]]; render(); };
F.odAddFree = name => { const o = odS(); name = String(name == null ? o.q : name).trim(); if (!name) return; if (o.items.some(i => nrm(i.n) === nrm(name))) { toast('این قلم قبلاً در سفارش است'); return; } const en = o.e['f' + name] || {}; o.items.push({ key: 'f' + name, n: name, q: num(en.q) || 0, t: (en.t || '').trim(), free: 1 }); delete o.e['f' + name]; o.q = ''; o.hits = []; render(); };
F.odRm = k => { odS().items.splice(k, 1); render(); };
F.odSave = () => {
  const o = odS(), co = (o.co || '').trim(), days = num(o.days);
  if (!co) return toast('نام شرکت را بنویسید');
  if (!days) return toast('مدت چک را به روز بنویسید');
  if (!o.items.length) return toast('قلمی به سفارش اضافه نشده');
  const now = Date.now();
  put('od', uid(), { co, days, day: today(), by: ME.id, items: o.items.map(i => ({ n: i.n, q: i.q || 0, t: i.t || '', ...(i.free ? { free: 1 } : {}) })) });
  o.items.filter(i => i.sh).forEach(i => A('sh').filter(x => !x.ord && nrm(x.n) === i.key).forEach(x => upd('sh', x.id, { ord: 1, ordAt: now })));   // کسری‌های سفارش‌شده (با تکراری‌ها) از فهرست کسری بیرون می‌روند
  USERS.filter(u => (G('cfg', u.id) || {}).wm).forEach(u => nf(u.id, 'سفارش جدید ثبت شد: ' + co + ' (' + fa(o.items.length) + ' قلم)'));
  lg('سفارش ثبت شد: ' + co + ' · ' + o.items.length + ' قلم'); S.od = null; S.ov = 'home'; render(); toast('سفارش ثبت شد');
};
function ordShort() {
  loadFin(ordL().map(x => x.n));
  const G2 = ordGroups(), dupOf = n => A('sh').some(x => x.dup && !x.ord && nrm(x.n) === nrm(n));
  return `<div class="c"><small>فقط «کم‌موجودی» و «ناموجود» که مسئول شیفت مشخص کرده است؛ «موجود در انبار» اینجا نمی‌آید.</small>
  <div class="r np"><button class="s"${ck('ordCopy')}>کپی لیست</button><button class="s"${ck('prt')}>چاپ</button></div></div>
  ${G2.map(g => { const st = [...new Set(g.L.map(shSt))]; return `<div class="c"><div class="r sp"><b>${e(g.n)}</b><span>${dupOf(g.n) ? '<span class="b w" style="font-size:11px">کسری تکراری</span> ' : ''}${st.map(k => `<span class="b ${k === 'out' ? 'w' : ''}">${SHN[k]}</span>`).join(' ')}</span></div>${finInfo(g.n)}<br><small>${[...new Set(g.L.map(x => UN(x.u)))].map(e).join('، ')} · ${fd(g.L[0].day || today())}</small><br><button${ck('ordDone', g.n)}>سفارش شد</button></div>`; }).join('') || '<div class="c"><small>موردی برای سفارش نیست</small></div>'}`;
}
function ordHist() {
  const O = ordOrdered(), t = today(), day = S.sel_ord || t;
  const OD = A('od').filter(x => odDay(x) === day), marks = new Set([...O.map(x => iso(x.ordAt)), ...A('od').map(odDay)].filter(Boolean));
  const names = new Map(), shDay = new Map();   // کسری‌های علامت‌خورده‌ی همان روز (کلید ← نام نمایشی و روز علامت)
  O.filter(x => iso(x.ordAt) === day).forEach(x => { const k = nrm(x.n); if (!names.has(k)) { names.set(k, x.n); shDay.set(k, iso(x.ordAt)); } });
  const odKeys = new Set(OD.flatMap(o => o.items.map(i => nrm(i.n))));
  const undo = k => shDay.has(k) ? `<button class="s sm"${ck('ordUndo', names.get(k), shDay.get(k))}>برگردان</button>` : '';
  const n = new Set([...names.keys(), ...odKeys]).size;
  const ordHtml = OD.map(o => `<div style="margin:10px 0"><div class="r sp"><b>${e(o.co)}</b><small>${fa(o.items.length)} قلم · مدت چک ${fa(o.days)} روز</small></div>${o.items.map(i => `<div class="r sp" style="margin:4px 0"><span>${e(i.n)}</span><span><b>${i.q ? fa(i.q) : '—'}</b> ${undo(nrm(i.n))}</span></div>`).join('')}</div>`).join('');
  const rest = [...names.keys()].filter(k => !odKeys.has(k));
  const shHtml = rest.length ? `<small style="display:block;margin-top:8px">اقلام کسری که «سفارش شد» خورده‌اند («برگردان» = بازگشت به فهرست کسری)</small>${rest.map(k => `<div class="r sp" style="margin:6px 0"><span>${e(names.get(k))}</span><button class="s"${ck('ordUndo', names.get(k), shDay.get(k))}>برگردان</button></div>`).join('')}` : '';
  return `<div>${jcal('ord', day, marks)}<small style="display:block;margin-top:8px">روزهای دارای سفارش رنگی است. با لمس هر روز، سفارشات همان روز نمایش داده می‌شود.</small></div>
  <hr><div class="r sp"><b>${fd(day)} (${fw(day)})</b><small>${fa(n)} قلم</small></div>
  ${ordHtml || shHtml ? ordHtml + shHtml : '<br><small>در این روز سفارشی ثبت نشده</small>'}`;
}
F.odhTog = () => { S.odh = !S.odh; render(); };
F.odlTog = () => { S.odl = !S.odl; render(); };
F.ordDone = n => {
  const now = Date.now();
  A('sh').filter(x => !x.ord && nrm(x.n) === nrm(n) && (x.dup || ['low', 'out'].includes(shSt(x)))).forEach(x => upd('sh', x.id, { ord: 1, ordAt: now }));   // بدون تعداد و توضیح
  lg('سفارش ثبت شد: ' + n); render();
};
F.ordUndo = (n, day) => { A('sh').filter(x => x.ord && x.ordAt && iso(x.ordAt) === day && nrm(x.n) === nrm(n)).forEach(x => upd('sh', x.id, { ord: 0, ordAt: 0 })); render(); };
F.ordCopy = () => { const t = ordGroups().map(g => g.n).join('\n'); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('لیست کپی شد'), () => toast('کپی نشد')); };
F.prt = () => window.print();

/* ---------- reports ---------- */
/* گزارش‌های شبانه (طرح جدید): فیلتر کاربر/تاریخ، کارت جمع‌شونده، نشان‌های قابل‌لمس (چک‌لیست، وظایف، صندوق، …) که کارت را با همان بخش باز می‌کنند. منطق و داده بدون تغییر. */
const rxo = id => (S.rx || {})[id] || { o: 0, s: {} };
const rpLong = (key, txt) => {
  const t = String(txt || ''), long = t.length > 70 || t.includes('\n'), open = (S.rl || {})[key];
  return `<div class="${long && !open ? 'clmp' : ''}">${e(t)}</div>${long ? `<button class="lnk"${ck('rpL', key)}>${open ? 'بستن' : 'نمایش متن کامل'}</button>` : ''}`;
};
const rpSec = (id, k, title, inner) => `<div class="sec"><button class="sh"${ck('rpB', id, k)}><b>${title}</b>${svg('chev')}</button>${rxo(id).s[k] ? `<div class="sb">${inner}</div>` : ''}</div>`;
V.arp = () => {
  const mode = S.rmode || 'p', from = S.rf || addD(today(), -7), who = S.rw || '', day = S.rd || today(), to = S.rto || today();
  const R = A('rp').filter(r => (mode === 'one' ? r.day === day : mode === 'r' ? (r.day >= (S.rfrom || from) && r.day <= to) : r.day >= from) && (!who || r.u === who)).sort((a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : 0);
  const PR = ME.role === 'admin' ? A('pr').sort((a, b) => b._ts - a._ts).slice(0, 20) : [];
  const chUnTot = ME.role === 'admin' ? STAFF().reduce((a, u) => a + chUnread(u.id, 'admin'), 0) : 0;
  return `<div class="c"><div class="r2"><label><small>کاربر</small><select${ch('setRw')}><option value="">همه</option>${STAFF().map(u => `<option value="${u.id}"${who === u.id ? ' selected' : ''}>${e(u.name)}</option>`).join('')}</select></label>
  <label><small>بازه تاریخ</small><select${ch('setRf')}>${[[7, '۷ روز اخیر']].map(([n, l]) => `<option value="${addD(today(), -n)}"${mode === 'p' && from === addD(today(), -n) ? ' selected' : ''}>${l}</option>`).join('')}<option value="r"${mode === 'r' ? ' selected' : ''}>بازه دلخواه (از تاریخ تا تاریخ)…</option><option value="one"${mode === 'one' ? ' selected' : ''}>یک روز مشخص…</option></select></label></div>
  ${mode === 'r' ? `<div class="r2"><label><small>از تاریخ</small>${jdi('rfd', S.rfrom || from, 'setRfrom')}</label><label><small>تا تاریخ</small>${jdi('rtd', to, 'setRto')}</label></div>` : mode === 'one' ? `<label><small>روز (هر تاریخ از هر سال)</small>${jdi('rod', day, 'setRd')}</label>` : ''}
  <small>${fa(R.length)} گزارش${mode === 'one' ? ' در ' + fd(day) : mode === 'r' ? ' از ' + fd(S.rfrom || from) + ' تا ' + fd(to) : ' از ' + fd(from) + ' تا امروز'}</small></div>
  ${ME.role === 'admin' ? `<div class="c r sp"><div><b>گفتگوها و گزارش‌های شخصی</b>${chUnTot ? ` <span class="ch-badge">${fa(chUnTot)} خوانده‌نشده</span>` : ''}<br><small>گفتگوی خصوصی با پرسنل و گزارش‌های شخصی قدیمی</small></div><button class="s sm"${ck('chOpen', '')}>گفتگوها</button></div>` : ''}
  ${PR.length ? `<div class="c">${ct('am', 'rep', 'گزارش‌های شخصی')}${PR.map(p => `<div style="margin:6px 0"><div class="r sp"><span><span class="b w">شخصی</span> ${e(UN(p.u))} · ${fd(p.day)}</span><button class="s sm"${ck('chOpen', p.u)}>پاسخ</button></div>${rpLong('pr' + p.id, p.t)}</div>`).join('<hr>')}</div>` : ''}
  ${R.map(r => {
    const x = rxo(r.id), ck2 = CKS.filter((c, i) => (r.ck || {})[i]).length, T = r.tasks || [], td = T.filter(t => t.res === 'y').length, ed = r.ed || [], fl = r.files || [];
    const bd = (k, cls, txt) => `<button class="bdg ${cls}${x.o && x.s[k] ? ' on' : ''}"${ck('rpB', r.id, k)}>${txt}</button>`;
    return `<div class="ac${x.o ? ' open' : ''}"><button class="ah"${ck('rpT', r.id)}><span><b>${e(UN(r.u))}</b> <small>· ${fd(r.day)} (${fw(r.day)})</small></span>${svg('chev')}</button>
    <div class="bds">${bd('ck', ck2 === CKS.length ? 'ok' : 'wn', 'چک‌لیست ' + fa(ck2) + '/' + fa(CKS.length))}${T.length ? bd('tk', td === T.length ? 'ok' : 'wn', 'وظایف ' + fa(td) + '/' + fa(T.length)) : ''}${r.cash ? bd('cash', 'ok', 'صندوق ' + mf(tot(r.cash))) : ''}${r.nt ? bd('nt', 'ne', 'یادداشت') : ''}${fl.length ? bd('fl', 'ne', '📎 ' + fa(fl.length)) : ''}${ed.length ? bd('ed', 'wn', fa(ed.length) + ' ویرایش') : ''}</div>
    ${x.o ? `<div class="ab">${rpSec(r.id, 'ck', 'چک‌لیست', CKS.map((c, i) => `<div class="r sp"><span>${e(c)}</span><span class="b ${(r.ck || {})[i] ? '' : 'w'}">${(r.ck || {})[i] ? '✓ انجام شد' : '✗ انجام نشد'}</span></div>`).join(''))}
    ${T.length ? rpSec(r.id, 'tk', 'وظایف', T.map((t, i) => `<div style="margin:6px 0"><div class="r sp"><span>${e(t.t)}</span><span class="b ${t.res === 'y' ? '' : 'w'}">${t.res === 'y' ? '✓ انجام شد' : 'انجام نشد'}</span></div>${t.why || t.tr ? `<small>علت / انتقال:</small>${rpLong(r.id + ':t' + i, (t.why || '') + (t.tr ? ' → ' + fd(t.d) : ''))}` : ''}</div>`).join('')) : ''}
    ${r.cash ? rpSec(r.id, 'cash', 'ریز صندوق (' + e(unit()) + ')', cashH(r.cash)) : ''}
    ${r.nt ? rpSec(r.id, 'nt', 'یادداشت / سایر', rpLong(r.id + ':n', r.nt)) : ''}
    ${fl.length ? rpSec(r.id, 'fl', 'فایل‌ها', fileLinks(fl)) : ''}
    ${ed.length ? rpSec(r.id, 'ed', 'ویرایش پس از ارسال', `<div class="b w">هشدار: ویرایش پس از ارسال</div>${ed.map(z => `<div><small>${e(UN(z.u))} · ${dtm(z.w)} · بخش: ${e(z.s)}</small></div>`).join('')}`) : ''}<div class="r" style="margin-top:8px"><button class="s sm"${ck('rpEdit', r.id)}>ویرایش گزارش (فقط مدیر)</button></div></div>` : ''}</div>`;
  }).join('') || '<div class="c"><small>گزارشی در این بازه نیست</small></div>'}${S.rpe ? rpeSheet() : ''}`;
};
F.setRw = v => { S.rw = v; render(); };
F.setRf = v => { S.rmode = v === 'one' ? 'one' : v === 'r' ? 'r' : 'p'; if (S.rmode === 'p') S.rf = v; if (S.rmode === 'r' && !S.rfrom) S.rfrom = S.rf || addD(today(), -7); render(); };
F.setRfrom = v => { S.rfrom = v; render(); };
F.setRto = v => { S.rto = v; render(); };
F.setRd = v => { S.rd = v; render(); };
F.rpT = id => { const x = rxo(id); S.rx = { ...(S.rx || {}), [id]: { ...x, o: x.o ? 0 : 1 } }; render(); };
F.rpB = (id, k) => { const x = rxo(id), s = x.o ? { ...x.s, [k]: x.s[k] ? 0 : 1 } : { [k]: 1 }; S.rx = { ...(S.rx || {}), [id]: { o: 1, s } }; render(); };
F.rpL = key => { S.rl = { ...(S.rl || {}), [key]: !(S.rl || {})[key] }; render(); };

/* ---------- users, permissions, settings, log ---------- */
/* ---------- تنظیمات (قبلاً «کاربران»): کاربران و امنیت | داروخانه و موجودی | سابقه تغییرات ---------- */
const LGC = { r: /گزارش/, i: /موجودی|لیست|گردش/, u: /کاربر|رمز|دسترس|ناحیه|تنظیم|وظیفه|مرخصی/ };
const chipB = (on, txt, f, ...a) => `<button class="chip${on ? ' on' : ''}"${ck(f, ...a)}>${on ? '✓' : '+'} ${txt}</button>`;
/* یک ردیف فشرده از ویرایشگر ساعات شیفت هفتگی */
const whRow = (u, i) => {
  const segs = whOf(u.id)[i] || [];
  if (!segs.length) return `<div class="whr offr">
    <button type="button" class="dchip"${ck('whTog', u.id, i)}>${WDF[i]}</button>
    <span class="off">تعطیل</span>
  </div>`;
  const ins = [];
  segs.forEach((s, si) => {
    ins.push(`<input type="time" value="${e(s[0])}" aria-label="${WDF[i]} تکه ${fa(si + 1)} شروع"${ch('whTime', u.id, i, si, 0)}>`);
    ins.push(`<input type="time" value="${e(s[1])}" aria-label="${WDF[i]} تکه ${fa(si + 1)} پایان"${ch('whTime', u.id, i, si, 1)}>`);
  });
  const act = segs.length < 2
    ? `<button type="button" class="act" aria-label="افزودن تکه دوم"${ck('whAdd', u.id, i)}>+</button>`
    : `<button type="button" class="act" aria-label="حذف تکه دوم"${ck('whDel', u.id, i)}>×</button>`;
  return `<div class="whr ${segs.length > 1 ? 'g4' : 'g2'}">
    <button type="button" class="dchip on"${ck('whTog', u.id, i)}>${WDF[i]}</button>
    ${ins.join('')}
    ${act}
  </div>`;
};
const usrCards = () => STAFF().map(u => {
  const c = G('cfg', u.id) || { perm: {}, zn: [] }, s = SITE(), nP = Object.keys(PL).filter(k => (c.perm || {})[k]).length + (c.hd ? 1 : 0), open = (S.uo || {})[u.id], wh = whOf(u.id);
  return `<div class="ac${open ? ' open' : ''}"><button class="ah"${ck('uOpen', u.id)}><span><b>${e(u.name)}</b> <span class="b ${c.hd ? 'w' : ''}">${c.hd ? 'مسئول شیفت' : 'پرسنل'}</span><br><small>${(c.zn || []).length ? 'ناحیه ' + (c.zn || []).map(fa).join('، ') : 'بدون ناحیه'} · سقف مرخصی ${fa(c.quota || 0)} روز · ${fa(workDayCount(wh))} روز · ${faNum(weekMin(wh) / 60)} ساعت در هفته</small></span><span class="r"><span class="b">${fa(nP)} دسترسی</span>${svg('chev')}</span></button>
  ${open ? `<div class="ab"><div class="wrap">${chipB(c.hd, 'مسئول شیفت', 'uHd', u.id)}${chipB(c.tb, 'مسئول تبادل', 'uTb', u.id)}${chipB(c.wm, 'مسئول انبار', 'uWm', u.id)}${Object.keys(PL).map(k => chipB((c.perm || {})[k], PL[k], 'uPerm', u.id, k)).join('')}${chipB((s.rcv || []).includes(u.id), 'اعلان‌ها و گزارش‌های مدیر', 'uRcv', u.id)}</div>
  <small>ناحیه‌های تاریخ نزدیک</small><div class="wrap">${[1, 2, 3].map(n => chipB((c.zn || []).includes(n), 'ناحیه ' + fa(n), 'uZn', u.id, n)).join('')}</div>
  <div class="r2"><label><small>سقف مرخصی سالانه (روز)</small><input inputmode="numeric" value="${c.quota || 0}"${ch('cfgF', u.id, 'quota')}></label><label><small>سابقه استفاده (روز)</small><input inputmode="numeric" value="${c.usedBase || 0}"${ch('cfgF', u.id, 'usedBase')}></label></div>
  <div class="wk">
    <div class="r sp"><b class="t"><span class="ico" style="--c:var(--am)">${svg('cl')}</span>ساعات شیفت هفتگی</b><span class="newtag">جدید</span></div>
    <div class="whlist">${WDF.map((_, i) => whRow(u, i)).join('')}</div>
    <small class="hint">«+» = تکه دوم شیفت · روز بدون ساعت = تعطیل</small>
    <div class="whsum"><small>جمع هفته:</small><b>${faNum(weekMin(wh) / 60)} ساعت</b></div>
    <small class="hint">ساعات کاری برای هر روز هفته جداگانه و حداکثر در دو تکه تعریف می‌شود. فقط مدیر می‌تواند تغییر دهد.</small>
  </div>
  <div class="r sp" style="margin-top:8px"><small>نام کاربری: <bdi dir="ltr">${e(u.id)}</bdi></small><span><button class="s sm"${ck('pwPick', u.id)}>رمز جدید</button> <button class="s sm"${ck('deact', u.id)}>غیرفعال</button></span></div></div>` : ''}</div>`;
}).join('') || '<small>کاربری نیست</small>';
const nuSheet = () => `<div class="ov"${ck('nuClose')}></div><div class="sheet" role="dialog" aria-label="کاربر جدید"><div class="r sp"><b>ساخت کاربر جدید</b><button class="s sm"${ck('nuClose')}>بستن</button></div>
  <div class="r2"><label><small>نام کاربری انگلیسی</small><input id="nu" placeholder="مثلاً ali" autocapitalize="none"></label><label><small>نام نمایشی</small><input id="nn"></label>
  <label><small>رمز موقت (حداقل ۸ کاراکتر)</small><input id="np" type="password"></label><label><small>نقش</small><select id="nr"><option value="staff">پرسنل</option><option value="admin">مدیر (دسترسی کامل)</option></select></label>
  <label><small>سقف مرخصی سالانه (روز)</small><input id="nq" inputmode="numeric" value="26"></label></div>
  <div class="whsum" style="margin:10px 0 4px"><small>ساعات شیفت هفتگی (پیش‌فرض)</small><b>۴۸ ساعت در هفته</b></div>
  <small>شنبه تا پنجشنبه ۰۸:۰۰–۱۶:۰۰ · جمعه تعطیل</small>
  <small>دسترسی‌ها</small><div class="wrap">${Object.entries(PL).map(([k, v]) => `<label class="chk"><input type="checkbox" id="np_${k}"${k === 'vr' ? '' : ' checked'}><span>${v}</span></label>`).join('')}<label class="chk"><input type="checkbox" id="np_hd"><span>مسئول شیفت</span></label><label class="chk"><input type="checkbox" id="np_tb"><span>مسئول تبادل</span></label><label class="chk"><input type="checkbox" id="np_wm"><span>مسئول انبار</span></label><label class="chk"><input type="checkbox" id="np_rcv"><span>اعلان‌های مدیر</span></label></div>
  <small>ناحیه‌های تاریخ نزدیک</small><div class="wrap">${[1, 2, 3].map(n => `<label class="chk"><input type="checkbox" id="np_z${n}"><span>ناحیه ${fa(n)}</span></label>`).join('')}</div>
  <button class="addbtn" style="width:100%;margin-top:12px"${ck('addU')}>ساخت کاربر</button></div>`;
const pwBox = () => {
  const id = S.pwu || ME.id, mine = id === ME.id;
  return `<div class="c" id="pwc">${ct('pr', 'usr', 'تغییر رمز عبور')}<label><small>کاربر</small><select${ch('pwSel')}>${USERS.map(u => `<option value="${u.id}"${id === u.id ? ' selected' : ''}>${e(u.name)}${u.id === ME.id ? ' (حساب من)' : ''}</option>`).join('')}</select></label>
  ${mine ? pwCard() : `<small style="display:block;margin:6px 0">رمز فعلی لازم نیست؛ رمز جدید جایگزین می‌شود و نشست‌های قبلی آن کاربر بسته می‌شود.</small><div class="r2"><input id="pw2" type="password" placeholder="رمز جدید (حداقل ۸ کاراکتر)"><button${ck('pwSet')}>ذخیره رمز</button></div>`}</div>`;
};
const invBox = () => { const inv = SITE().inv; return `<div class="c">${ct('pr', 'rep', 'فایل اکسل لیست موجودی')}<small>همه‌ی مبالغ به ریال است.</small>
  <div class="inv">${inv ? `<b dir="ltr">${e(inv.name || '')}</b><br><small>${fa(inv.count)} قلم · تاریخ گزارش ${e(fa(inv.date || ''))}</small>` : '<small>هنوز لیستی بارگذاری نشده</small>'}</div>
  <input type="file" accept=".xlsx"${ch('invFile')}><small>خواندن فایل روی همین دستگاه انجام می‌شود و فایل جدید جایگزین لیست قبلی می‌شود.</small>
  ${S.pv ? `<div class="b">پیش‌نمایش: ${fa(S.pv.items.length)} قلم · تاریخ ${e(fa(S.pv.date))}</div><br><small>${S.pv.items.slice(0, 3).map(i => e(i[0])).join(' | ')}</small><br><button${ck('invGo')}${S.busy ? ' disabled' : ''}>جایگزینی لیست موجودی</button>` : ''}</div>`; };
const siteBox = () => { const s = SITE(), O = s.rotOrder || []; return `<div class="c">${ct('pr', 'cal', 'تنظیمات داروخانه')}<small>تغییرات همین‌جا خودکار ذخیره می‌شود.</small>
  <div class="r sp" style="margin:6px 0"><button class="s"${ck('setLoc')}>ثبت موقعیت فعلی به‌عنوان موقعیت داروخانه</button><span class="b ${s.lat ? '' : 'w'}">${s.lat ? 'ثبت شده ✓' : 'ثبت نشده'}</span></div>
  <div class="r2"><label><small>شعاع مجاز (متر)</small><input inputmode="numeric" value="${s.radius || 150}"${ch('siteF', 'radius')}></label><label><small>شروع اولین دوره گردش</small><input type="date" value="${e(s.rotStart || '')}"${ch('siteF', 'rotStart')}></label></div>
  <small>نفرات در گردش نواحی</small><div class="r3">${[0, 1, 2].map(i => `<select${ch('rotO', i)}><option value="">—</option>${STAFF().map(u => `<option value="${u.id}"${O[i] === u.id ? ' selected' : ''}>${e(u.name)}</option>`).join('')}</select>`).join('')}</div></div>`; };
const lgBox = () => {
  const q = S.lq || '', cat = S.lc || '', all = A('lg').sort((a, b) => b.w - a.w), L = all.filter(l => (!cat || LGC[cat].test(l.t)) && (!q || l.t.includes(q))), n = S.ln || 8;
  return `<div class="c">${ct('pr', 'cl', 'سابقه تغییرات', `<span class="b">${fa(all.length)} رویداد</span>`)}
  <div class="wrap">${[['', 'همه'], ['r', 'گزارش‌ها'], ['i', 'موجودی و گردش'], ['u', 'کاربران و تنظیمات']].map(([k, l]) => `<button class="chip${cat === k ? ' on' : ''}"${ck('lgCat', k)}>${l}</button>`).join('')}</div>
  <input type="search" placeholder="جست‌وجو (نام، رمز، موجودی…)" value="${e(q)}"${ch('lgQ')} style="margin:8px 0">
  ${L.slice(0, n).map(l => `<div class="r sp" style="margin:5px 0"><span>${e(l.t)}</span><small>${dtm(l.w)}</small></div>`).join('') || '<small>موردی یافت نشد</small>'}
  ${L.length > n ? `<button class="s" style="width:100%;margin-top:6px"${ck('lgMore')}>نمایش ${fa(Math.min(10, L.length - n))} مورد بیشتر (${fa(L.length - n)} باقی‌مانده)</button>` : ''}</div>`;
};
V.usr = () => {
  const st = S.st || 'u';
  return `<div class="tabs3">${[['u', 'کاربران و امنیت'], ['p', 'داروخانه و موجودی'], ['l', 'سابقه تغییرات']].map(([k, l]) => `<button class="${st === k ? 'on' : ''}"${ck('stSet', k)}>${l}</button>`).join('')}</div>
  ${st === 'u' ? `<div class="c">${ct('pr', 'users', 'کاربران و سطح دسترسی', `<button class="addbtn sm"${ck('nuOpen')}>+ کاربر جدید</button>`)}<small>برای ویرایش دسترسی‌ها روی هر کاربر بزنید</small><div class="acl">${usrCards()}</div></div>${pwBox()}`
    : st === 'p' ? invBox() + siteBox() : lgBox()}${S.nu ? nuSheet() : ''}`;
};
F.stSet = k => { S.st = k; render(); };
F.uOpen = id => { S.uo = { ...(S.uo || {}), [id]: !(S.uo || {})[id] }; render(); };
F.uHd = id => { F.cfgF(!(G('cfg', id) || {}).hd, id, 'hd'); render(); };
F.uWm = id => { F.cfgF(!(G('cfg', id) || {}).wm, id, 'wm'); render(); };
F.uTb = id => { F.cfgF(!(G('cfg', id) || {}).tb, id, 'tb'); render(); };
F.uPerm = (id, k) => { F.cfgP(!((G('cfg', id) || {}).perm || {})[k], id, k); render(); };
F.uZn = (id, n) => { F.cfgZ(!((G('cfg', id) || {}).zn || []).includes(n), id, n); render(); };
F.uRcv = id => { F.rcv(!(SITE().rcv || []).includes(id), id); render(); };
F.nuOpen = () => { S.nu = 1; render(); };
F.nuClose = () => { S.nu = 0; render(); };
F.pwSel = v => { S.pwu = v; render(); };
F.pwPick = id => { S.pwu = id; S.st = 'u'; render(); const el = typeof document !== 'undefined' && document.getElementById && document.getElementById('pwc'); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
F.pwSet = async () => {
  const id = S.pwu, p = ($('pw2') || {}).value || '';
  if (p.length < 8) return toast('رمز جدید باید حداقل ۸ کاراکتر باشد');
  try { await api('user', { id, password: p }); lg('رمز عبور ' + UN(id) + ' تغییر یافت'); $('pw2').value = ''; toast('رمز ' + UN(id) + ' تغییر کرد؛ نشست‌های قبلی بسته شد'); } catch (er) { toast('انجام نشد: ' + (er && er.err || '')); }
};
F.lgCat = k => { S.lc = k; S.ln = 8; render(); };
F.lgQ = v => { S.lq = v.trim(); S.ln = 8; render(); };
F.lgMore = () => { S.ln = (S.ln || 8) + 10; render(); };
F.cfgF = (v, id, k, el) => { upd('cfg', id, { [k]: (k === 'hd' || k === 'tb' || k === 'wm') ? (v ? 1 : 0) : num(v) }); lg('تنظیم ' + k + ' برای ' + UN(id) + ' تغییر کرد'); };
F.cfgP = (v, id, k) => { const c = G('cfg', id) || {}; upd('cfg', id, { perm: { ...(c.perm || {}), [k]: v ? 1 : 0 } }); nf(id, 'دسترسی‌های شما تغییر کرد'); lg('دسترسی ' + UN(id) + ' تغییر کرد'); };
F.cfgZ = (v, id, n) => { const c = G('cfg', id) || {}, a = c.zn || []; upd('cfg', id, { zn: v ? [...new Set([...a, n])] : a.filter(x => x !== n) }); nf(id, 'ناحیه‌های فعال شما تغییر کرد'); lg('ناحیه‌های ' + UN(id) + ' تغییر کرد'); };
F.siteF = (v, k) => upd('cfg', 'site', { [k]: k === 'radius' ? num(v) : v });
F.rotO = (v, i) => { const o = [...(SITE().rotOrder || ['', '', ''])]; o[i] = v; upd('cfg', 'site', { rotOrder: o.filter(Boolean) }); };
F.setLoc = async () => {
  try { const p = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 15000 })); upd('cfg', 'site', { lat: p.coords.latitude, lng: p.coords.longitude }); toast('موقعیت داروخانه ثبت شد (دقت ' + Math.round(p.coords.accuracy) + ' متر)'); render(); }
  catch (_) { toast('موقعیت دریافت نشد؛ این کار را داخل داروخانه و با اجازه‌ی موقعیت انجام دهید'); }
};
const whCopy = id => whOf(id).map(day => day.map(s => s.slice()));
const whTarget = (id, i) => Number.isInteger(i) && i >= 0 && i < 7 && USERS.some(u => u.id === id);
F.whTog = (id, i) => {
  if (!ME || ME.role !== 'admin') return;
  if (!whTarget(id, i)) return;
  const wh = whCopy(id);
  wh[i] = wh[i] && wh[i].length ? [] : [['08:00', '16:00']];
  upd('cfg', id, { wh }); lg('ساعات شیفت ' + UN(id) + ' تغییر کرد'); render();
};
F.whAdd = (id, i) => {
  if (!ME || ME.role !== 'admin') return;
  if (!whTarget(id, i)) return;
  const wh = whCopy(id);
  let changed = 0;
  if (!wh[i] || !wh[i].length) { wh[i] = [['08:00', '16:00']]; changed = 1; }
  else if (wh[i].length < 2) { wh[i] = [...wh[i], ['16:00', '20:00']]; changed = 1; }
  if (changed) { upd('cfg', id, { wh }); lg('ساعات شیفت ' + UN(id) + ' تغییر کرد'); }
  render();
};
F.whDel = (id, i) => {
  if (!ME || ME.role !== 'admin') return;
  if (!whTarget(id, i)) return;
  const wh = whCopy(id);
  if (wh[i] && wh[i].length > 1) { wh[i] = wh[i].slice(0, 1); upd('cfg', id, { wh }); lg('ساعات شیفت ' + UN(id) + ' تغییر کرد'); }
  render();
};
F.whTime = (v, id, i, si, ei) => {
  if (!ME || ME.role !== 'admin') return;
  if (!whTarget(id, i) || (si !== 0 && si !== 1) || (ei !== 0 && ei !== 1)) return;
  const wh = whCopy(id), s = wh[i] && wh[i][si];
  if (!s) return;
  const next = s.slice(); next[ei] = v;
  if (!validTime(next[0]) || !validTime(next[1])) { toast('ساعت شروع و پایان را وارد کنید'); return render(); }
  if (hmMin(next[1]) <= hmMin(next[0])) { toast('ساعت پایان باید بعد از شروع باشد'); return render(); }
  wh[i][si] = next;
  upd('cfg', id, { wh }); lg('ساعات شیفت ' + UN(id) + ' تغییر کرد'); render();
};
F.addU = async () => {
  const b = { id: $('nu').value.trim().toLowerCase(), name: $('nn').value.trim(), password: $('np').value, role: $('nr').value };
  try {
    await api('user', b); await pull();
    const perm = {}; Object.keys(PL).forEach(k => { perm[k] = $('np_' + k).checked ? 1 : 0; });
    put('cfg', b.id, { perm, zn: [1, 2, 3].filter(n => $('np_z' + n).checked), hd: $('np_hd').checked ? 1 : 0, tb: $('np_tb') && $('np_tb').checked ? 1 : 0, wm: $('np_wm') && $('np_wm').checked ? 1 : 0, quota: num($('nq').value), usedBase: 0, wh: DEF_WH() });
    if ($('np_rcv').checked) F.rcv(true, b.id);
    lg('کاربر جدید ساخته شد: ' + b.name); toast('کاربر ساخته شد'); S.nu = 0; render();
  } catch (er) { toast('ساخته نشد: ' + (er && er.err || '')); }
};
F.rcv = (v, id) => { const a = SITE().rcv || []; upd('cfg', 'site', { rcv: v ? [...new Set([...a, id])] : a.filter(x => x !== id) }); };
F.rpw = async id => { const p = prompt('رمز جدید برای ' + UN(id) + ' (حداقل ۸ کاراکتر)'); if (!p) return; try { await api('user', { id, password: p }); toast('رمز تغییر کرد؛ نشست‌های قبلی بسته شد'); } catch (er) { toast('انجام نشد: ' + (er && er.err || '')); } };
F.deact = async id => { if (!confirm('کاربر ' + UN(id) + ' غیرفعال شود؟')) return; try { await api('user', { id, active: 0 }); toast('غیرفعال شد'); await pull(); render(); } catch (er) { toast('انجام نشد'); } };

/* بارگذاری فایل اکسل موجودی (از صفحه‌ی تاریخ نزدیک به تنظیمات منتقل شد؛ منطق بدون تغییر) */
F.invFile = async (v, el) => {
  const f = el.files[0]; if (!f) return;
  try {
    await loadScript('/xlsx-lite.js');
    const r = parseInv(await readXlsx(await f.arrayBuffer()));
    if (!r.items.length) throw 0;
    S.pv = { ...r, name: f.name };
  } catch (_) { S.pv = null; toast('خواندن فایل ناموفق بود؛ مطمئن شوید گزارش موجودی با فرمت xlsx است'); }
  render();
};
function loadScript(src) { return window.readXlsx ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
F.invGo = () => {
  const pv = S.pv; if (!pv) return;
  const ver = Date.now().toString(36), N = 400, old = A('inv');
  for (let i = 0, n = 0; i < pv.items.length; i += N, n++) put('inv', ver + '-' + n, { ver, n, i: pv.items.slice(i, i + N) });
  upd('cfg', 'site', { inv: { ver, date: pv.date, count: pv.items.length, name: pv.name, at: Date.now() } });
  old.forEach(x => rm('inv', x.id));
  buildInv(); lg('لیست موجودی جدید بارگذاری شد (' + pv.items.length + ' قلم)'); S.pv = null; render(); toast('لیست موجودی جایگزین شد');
};

const rpeSheet = () => {
  const f = S.rpe, inp = (k, l) => `<label><small>${l}</small><input inputmode="numeric" value="${f[k] || 0}"${ch('rpeSet', k)}></label>`;
  return `<div class="ov"${ck('rpeClose')}></div><div class="sheet" role="dialog"><div class="r sp"><b>ویرایش گزارش · ${e(UN(f.u))} · ${fd(f.day)}</b><button class="s sm"${ck('rpeClose')}>بستن</button></div>
  <small>مبالغ به ${e(unit())}</small><div class="r2">${inp('p1', 'پوز ۱')}${inp('p2', 'پوز ۲')}${inp('nq', 'نقدی')}${inp('cd', 'واریز به کارت')}</div>
  <label><small>یادداشت / سایر</small><textarea rows="4"${ip('rpeSet', 'nt')}>${e(f.nt || '')}</textarea></label>
  <button class="addbtn" style="width:100%;margin-top:10px"${ck('rpeSave')}>ذخیره تغییر</button></div>`;
};
F.rpEdit = id => { const r = G('rp', id), c = r.cash || {}; S.rpe = { id, u: r.u, day: r.day, p1: c.p1 || 0, p2: c.p2 || 0, nq: c.nq || 0, cd: c.cd || 0, nt: r.nt || '' }; render(); };
F.rpeClose = () => { S.rpe = null; render(); };
F.rpeSet = (v, k) => { S.rpe[k] = k === 'nt' ? v : num(v); };
F.rpeSave = () => {
  const f = S.rpe, r = G('rp', f.id);
  upd('rp', f.id, { cash: { ...(r.cash || {}), p1: f.p1, p2: f.p2, nq: f.nq, cd: f.cd }, nt: f.nt, ed: [...(r.ed || []), { u: ME.id, w: Date.now(), s: 'ویرایش مدیر' }] });
  lg('گزارش ' + UN(f.u) + ' (' + fd(f.day) + ') توسط مدیر ویرایش شد'); S.rpe = null; render(); toast('گزارش ویرایش شد');
};
