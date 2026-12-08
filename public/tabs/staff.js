'use strict';
/* staff tabs: home, att, lv, rp, sh, nt */

/* ---------- home ---------- */
const myTasks = () => A('tk').filter(x => x.to === ME.id && x.d <= today() && (x.st !== 'done' || x.dn === today())).sort((a, b) => a.d < b.d ? -1 : 1);
const rotZone = () => {
  const s = SITE(), o = s.rotOrder || [], i = o.indexOf(ME.id);
  if (i < 0 || !s.rotStart) return 0;
  const p = Math.floor((dnum(today()) - dnum(s.rotStart)) / 14);
  return p < 0 ? 0 : ((i + p) % 3) + 1;
};
V.home = () => {
  const L = myTasks().filter(x => x.st !== 'done'), z = rotZone(), cf = CF(), open = (typeof myAtt === 'function' ? myAtt() : A('att').filter(x => x.u === ME.id && x.day === today())).find(x => !x.out);
  const tiles = [['att', 'cl', 'حضور و مرخصی', 'pr'], ['rp', 'rep', 'گزارش', 'bl'], ['ex', 'hr', 'تاریخ نزدیک', 'am'], ['sh', 'wn', 'کسری', 'pl']].filter(t => cf.perm && (cf.perm[t[0]] || (t[0] === 'att' && cf.perm.lv)));
  return `<div class="hero"><small>${fw(today())}، ${fd(today())}</small><h2>سلام ${e(ME.name)}</h2><small>${open ? 'از ساعت ' + tm(open.in) + ' در داروخانه هستید' : 'امروز ورود ثبت نشده است'}</small>${cf.perm && cf.perm.att ? `<br><button class="hb"${ck('go', 'att')}>${open ? 'ثبت خروج' : 'ثبت ورود'}</button>` : ''}</div>
  ${tiles.length ? `<div class="tiles">${tiles.map(([k, i, n, c]) => `<button class="tile" style="--c:var(--${c})"${ck('go', k)}><span class="ico">${svg(i)}</span>${n}</button>`).join('')}</div>` : ''}
  <div class="c">${ct('te', 'ok', 'کارت‌های وظیفه')}${L.map(x => `<div style="margin:6px 0"><div class="r sp"><span>${e(x.t)}</span>${x.tr ? '<span class="b w">منتقل‌شده</span>' : ''}<span class="b">${fd(x.d)}</span></div>${x.msg ? `<details><summary>متن پیام</summary>${e(x.msg).replace(/\n/g, '<br>')}</details>` : ''}</div>`).join('') || '<small>وظیفه‌ای ندارید</small>'}</div>
  ${z ? `<div class="c">${ct('am', 'hr', 'ناحیه نوبتی این دوره')}<b>ناحیه ${fa(z)}</b><br><small>روزانه یک ساعت برای یک بخش از آن</small></div>` : ''}${pwCard()}`;
};

/* ---------- attendance ---------- */
const myAtt = () => A('att').filter(x => x.u === ME.id && x.day === today()).sort((a, b) => a.in - b.in);
const attPart = () => {
  const a = myAtt(), o = a.find(x => !x.out), s = SITE();
  return `<div class="c">
  <label class="r"><input type="checkbox"${S.cs ? ' checked' : ''}${ch('setCs')}> اجازه می‌دهم موقعیت من فقط هنگام ثبت ورود و خروج ارسال شود.</label>
  <button${S.cs && !S.busy ? '' : ' disabled'}${ck('clk')}>${o ? 'ثبت خروج' : 'ثبت ورود'}</button>
  ${s.lat ? '' : '<br><small>موقعیت داروخانه هنوز توسط مدیر تنظیم نشده است.</small>'}</div>
  <div class="c">${a.map(x => `ورود ${tm(x.in)}${x.out ? ' · خروج ' + tm(x.out) : ''} ${x.far || x.ofar ? '<span class="b w">خارج از محدوده</span>' : '<span class="b">داخل محدوده</span>'}`).join('<br>') || '<small>امروز ثبتی ندارید</small>'}</div>`;
};
F.setCs = v => { S.cs = v; render(); };
F.clk = async () => {
  S.busy = 1; render();
  try {
    const p = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }));
    const s = SITE(), c = p.coords, dist = s.lat ? hav(c.latitude, c.longitude, s.lat, s.lng) : 0;
    const far = s.lat ? (dist > (s.radius || 150) + Math.min(c.accuracy || 0, 100) ? 1 : 0) : 0;
    const o = myAtt().find(x => !x.out);
    if (o) upd('att', o.id, { out: Date.now(), olat: c.latitude, olng: c.longitude, oacc: Math.round(c.accuracy), ofar: far });
    else put('att', uid(), { u: ME.id, day: today(), in: Date.now(), lat: c.latitude, lng: c.longitude, acc: Math.round(c.accuracy), far });
    if (far) nf('admin', ME.name + (o ? ' خروج را' : ' ورود را') + ' خارج از محدوده ثبت کرد');
  } catch (er) { toast('موقعیت دریافت نشد؛ اجازه‌ی دسترسی به موقعیت را بررسی کنید.'); }
  S.busy = 0; render();
};

/* ---------- leave ---------- */
const hrs = (f, t) => { const a = f.split(':'), b = t.split(':'); return Math.max(0, ((+b[0]) * 60 + (+b[1]) - (+a[0]) * 60 - (+a[1])) / 60); };
const leaveInfo = u => {
  const y = jp(today()).year, cf = G('cfg', u) || {}, q = cf.quota || 0;
  const used = (cf.usedBase || 0) + A('lv').filter(x => x.u === u && x.st === 'ok' && jp(x.day).year === y).reduce((a, x) => a + (x.t === 'd' ? 1 : x.h / 8), 0);
  return { q, used, rem: q - used };
};
const lvPart = () => {
  const u = ME.id, L = leaveInfo(u), f = S.hf || '09:00', t = S.ht || '11:00', h = hrs(f, t), lt = S.lt || 'd';
  const need = lt === 'd' ? 1 : h / 8, lock = need > L.rem, bad = lt === 'h' && h <= 0, off = !S.day || bad, m = jmonth(S.jo || 0);
  return `<div class="c">سقف سالانه ${fa(L.q)} روز · استفاده‌شده ${fa(+L.used.toFixed(2))} · باقی‌مانده <b>${fa(+L.rem.toFixed(2))} روز</b></div>
  <div class="c"><div class="r sp"><button class="s"${ck('jm', -1)}>‹</button><b>${m.name}</b><button class="s"${ck('jm', 1)}>›</button></div>
  <div class="cal">${['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map(d => `<small>${d}</small>`).join('')}${'<i></i>'.repeat(m.pad)}${Array.from({ length: m.len }, (_, i) => { const d = addD(m.first, i); return `<button class="${S.day === d ? 'on' : ''}"${d < today() ? ' disabled' : ''}${ck('pd', d)}>${fa(jp(d).day)}</button>`; }).join('')}</div>
  ${S.day ? `<small>روز انتخاب‌شده: ${fd(S.day)} (${fw(S.day)})</small>` : ''}
  <select${ch('setLt')}><option value="d"${lt === 'd' ? ' selected' : ''}>روزانه (کل روز)</option><option value="h"${lt === 'h' ? ' selected' : ''}>ساعتی</option></select>
  ${lt === 'h' ? `<div class="r"><label>از ساعت<input type="time" value="${f}"${ch('setHf')}></label><label>تا ساعت<input type="time" value="${t}"${ch('setHt')}></label></div><small>مدت: ${fa(+h.toFixed(2))} ساعت${bad ? ' · ساعت پایان باید بعد از شروع باشد' : ''}</small>` : ''}
  ${lock ? `<br><div class="b w">از سقف باقی‌مانده بیشتر است؛ ثبت عادی قفل است</div><br><button class="w"${off ? ' disabled' : ''}${ck('lvq', 1)}>درخواست استثنا از مدیر</button>` : `<br><button${off ? ' disabled' : ''}${ck('lvq', 0)}>ثبت درخواست</button>`}</div>
  <div class="c"><b>درخواست‌های من</b>${A('lv').filter(x => x.u === u).sort((a, b) => a.day < b.day ? 1 : -1).map(x => `<div>${fd(x.day)} · ${lvTxt(x)} <span class="b ${x.st === 'no' ? 'w' : ''}">${{ p: 'در انتظار', ok: 'تأیید شد', no: 'رد شد' }[x.st]}</span>${x.x ? ' <span class="b w">استثنا</span>' : ''}</div>`).join('') || '<small>ندارید</small>'}</div>`;
};
/* تب «حضور» = ثبت ورود/خروج (بالا) + مرخصی (پایین)؛ هر بخش فقط با دسترسی خودش دیده می‌شود */
V.att = () => {
  const p = CF().perm || {};
  return `${p.att || !p.lv ? '<h2>حضور و غیاب</h2>' + attPart() : ''}${p.lv ? '<h2>مرخصی</h2>' + lvPart() : ''}`;
};
F.jm = d => { S.jo = (S.jo || 0) + d; render(); };
F.pd = d => { S.day = d; render(); };
F.setLt = v => { S.lt = v; render(); };
F.setHf = v => { S.hf = v; render(); };
F.setHt = v => { S.ht = v; render(); };
F.lvq = x => {
  const f = S.hf || '09:00', t = S.ht || '11:00', lt = S.lt || 'd';
  put('lv', uid(), { u: ME.id, day: S.day, t: lt, f, to: t, h: lt === 'h' ? hrs(f, t) : 8, st: 'p', x, at: Date.now() });
  nf('admin', ME.name + ' درخواست مرخصی' + (x ? ' (استثنا)' : '') + ' برای ' + fd(S.day) + ' ثبت کرد');
  S.day = null; render(); toast('درخواست ثبت شد');
};

/* ---------- nightly report ---------- */
const newCash = () => ({ p1: '', p2: '', nq: '', cd: '', ex: [{ d: '', a: '', s: 'از کارت' }] });
const repId = () => ME.id + '_' + today();
const shHead = () => {
  loadFin(A('sh').map(x => x.n));
  // قلمی که همین حالا در فهرست باز مدیر هست و دوباره گزارش شده «کسری تکراری» است: علامت می‌خورد و وضعیتش قابل تغییر نیست
  const open = new Set(shOpen().map(x => nrm(x.n)));
  const un = A('sh').filter(x => !shSt(x) && !x.dup);
  un.filter(x => open.has(nrm(x.n))).forEach(x => upd('sh', x.id, { dup: 1 }));
  const L = un.filter(x => !open.has(nrm(x.n))).sort((a, b) => a._ts - b._ts).slice(0, 100);
  const DP = A('sh').filter(x => x.dup && !x.ord && x.u !== ME.id).sort((a, b) => b._ts - a._ts).slice(0, 30);
  const D = A('sh').filter(x => x.st && x.at && iso(x.at) === today() && !x.dup);
  const row = (x, cur) => `<div style="margin:8px 0"><div>${e(x.n)}${x.c ? ' · ' + fa(x.c) : ''} <small>(${e(UN(x.u))})</small></div><div>${finInfo(x.n)}</div><div class="r">${Object.entries(SHN).map(([k, v]) => `<button class="${cur === k ? '' : 's'}"${ck('shs', x.id, k)}>${v}</button>`).join('')}</div></div>`;
  return `<div class="c">${ct('pl', 'wn', 'کسری‌های ارسال‌شده توسط پرسنل', L.length ? `<span class="b w">${fa(L.length)} مورد بررسی‌نشده</span>` : '<span class="b">همه بررسی شد</span>')}<small>«موجود در انبار» برای مدیر نمی‌رود؛ «کم‌موجودی» و «ناموجود» برای سفارش ذخیره می‌شود.</small>${L.map(x => row(x, '')).join('')}${DP.length ? '<hr><small>کسری تکراری (قبلاً در فهرست مدیر ثبت شده؛ وضعیت قابل تغییر نیست)</small>' + DP.map(x => `<div style="margin:6px 0">${e(x.n)}${x.c ? ' · ' + fa(x.c) : ''} <small>(${e(UN(x.u))})</small> <span class="b w">کسری تکراری</span></div>`).join('') : ''}${D.length ? '<hr><small>بررسی‌شده‌ی امروز (قابل تغییر)</small>' + D.map(x => row(x, x.st)).join('') : ''}</div>`;
};
F.shs = (id, st) => {
  const x = G('sh', id); upd('sh', id, { st, by: ME.id, at: Date.now() });
  if (x && st === 'in') A('sh').filter(y => y.dup && !y.ord && nrm(y.n) === nrm(x.n)).forEach(y => upd('sh', y.id, { ord: 1, ordAt: 0 }));   // دیگر در فهرست باز نیست؛ تکراری‌های آن هم بسته می‌شود
  render();
};
V.rp = () => {
  const hd = !!CF().hd, sub = G('rp', repId()), TL = myTasks();
  S.c = S.c || newCash(); S.ck = S.ck || {}; S.fl = S.fl || [];
  const pr = `<div class="c">${ct('co', 'usr', 'گزارش شخصی برای مدیر')}<small>مستقیم برای مدیر ارسال می‌شود</small><textarea id="pr" rows="2" placeholder="موضوع یا مشکلی که فقط مدیر ببیند"></textarea><button class="s"${ck('spr')}>ارسال مستقیم به مدیر</button></div>`;
  if (sub && !S.edit) return `<h2>گزارش شبانه</h2><div class="c"><span class="b">ارسال شد</span> ${fd(today())}<br>${e(sub.nt) || '—'}${(sub.ed || []).length ? '<br><span class="b w">ویرایش‌شده</span>' : ''}${sub.cash ? cashH(sub.cash) : ''}${(sub.files || []).length ? '<br>' + fileLinks(sub.files) : ''}<br><button class="s"${ck('edr')}>ویرایش گزارش</button></div>${pr}`;
  return `<h2>گزارش شبانه · ${fd(today())}</h2>
  ${hd ? `<div class="c">${ct('bl', 'wal', 'صندوق (' + unit() + ')')}
    <label>پوز ۱<input inputmode="numeric" value="${e(S.c.p1)}"${ip('cs', 'p1')}></label><label>پوز ۲<input inputmode="numeric" value="${e(S.c.p2)}"${ip('cs', 'p2')}></label><label>نقدی<input inputmode="numeric" value="${e(S.c.nq)}"${ip('cs', 'nq')}></label><label>واریز به کارت<input inputmode="numeric" value="${e(S.c.cd || '')}"${ip('cs', 'cd')}></label>
    <div class="r sp"><b>جمع صندوق</b><b id="ct">${mf(tot(S.c))}</b></div><hr><b>مخارج</b>
    ${S.c.ex.map((x, i) => `<div class="r"><input style="flex:2;width:auto" placeholder="شرح" value="${e(x.d)}"${ip('ce', i, 'd')}><input style="flex:1;width:auto" inputmode="numeric" placeholder="مبلغ" value="${e(x.a)}"${ip('ce', i, 'a')}><select style="flex:1;width:auto"${ch('ce', i, 's')}>${['از کارت', 'از نقدی', 'سایر'].map(s => `<option${x.s === s ? ' selected' : ''}>${s}</option>`).join('')}</select></div>`).join('')}
    <button class="s"${ck('addEx')}>+ افزودن ردیف مخارج</button><div class="r sp"><span>جمع مخارج</span><b id="cx">${mf(tx(S.c))}</b></div></div>` : ''}
  ${hd ? shHead() : ''}
  <div class="c">${ct('pr', 'ok', 'چک‌لیست')}${CKS.map((c, i) => `<label class="r"><input type="checkbox"${S.ck[i] ? ' checked' : ''}${ch('ckx', i)}>${c}</label>`).join('')}</div>
  <div class="c">${ct('te', 'ok', 'وظایف محول‌شده')}${TL.map(x => `<div style="margin:8px 0"><div>${e(x.t)}</div>${x.msg ? `<details><summary>متن پیام</summary>${e(x.msg).replace(/\n/g, '<br>')}</details>` : ''}<div class="r"><button class="${x.res === 'y' ? '' : 's'}"${ck('rs', x.id, 'y')}>انجام شد</button><button class="${x.res === 'n' ? 'w' : 's'}"${ck('rs', x.id, 'n')}>انجام نشد</button></div>
    ${x.res === 'n' ? `<input placeholder="علت انجام نشدن" value="${e(x.why || '')}"${ch('why', x.id)}><div class="r"><button class="s"${ck('mv', x.id, addD(today(), 1))}>انتقال به فردا</button><select${ch('mvd', x.id)}><option value="">انتقال به تاریخ دیگر</option>${dayOpts(60)}</select></div>` : ''}</div>`).join('') || '<small>وظیفه‌ای برای امروز نیست</small>'}</div>
  <div class="c">${ct('am', 'clip', 'ارسال فایل')}<small>عکس، PDF، Excel یا Word (تا حدود ۸۰۰ کیلوبایت؛ عکس‌ها خودکار کوچک می‌شوند)</small><input type="file" multiple accept="image/*,.pdf,.xlsx,.docx,.txt,.csv"${ch('upl')}><div>${(S.fl || []).map((f, i) => `<span class="b">📎 ${e(f.name)} <button class="s"${ck('fdel', i)}>×</button></span>`).join(' ')}</div></div>
  <div class="c"><textarea id="nt" rows="3" placeholder="${hd ? 'نکات مهم برای فردا' : 'سایر وظایفی که به شما داده شده'}">${e(sub ? sub.nt : '')}</textarea><button${ck('sb')}>${sub ? 'ذخیره ویرایش' : 'ارسال گزارش'}</button></div>${pr}`;
};
F.cs = (v, k) => { S.c[k] = v; $('ct').textContent = mf(tot(S.c)); };
F.ce = (v, i, k) => { S.c.ex[i][k] = v; $('cx').textContent = mf(tx(S.c)); };
F.upl = async (v, el) => {
  const fs = [...el.files]; el.value = '';
  if (!navigator.onLine) return toast('برای ارسال فایل اینترنت لازم است');
  for (const f of fs) {
    try { toast('در حال ارسال ' + f.name); const r = await uploadFile(f); (S.fl = S.fl || []).push({ id: r.id, name: r.name || f.name, type: r.type, size: r.size }); render(); }
    catch (er) { toast('ارسال نشد: ' + f.name + ' (نوع یا حجم مجاز نیست)'); }
  }
};
F.fdel = i => { S.fl.splice(i, 1); render(); };
F.addEx = () => { S.c.ex.push({ d: '', a: '', s: 'از کارت' }); render(); };
F.ckx = (v, i) => { S.ck[i] = v; };
F.rs = (id, r) => { upd('tk', id, { res: r }); render(); };
F.why = (v, id) => upd('tk', id, { why: v });
F.mvd = (v, id) => { if (v) F.mv(id, v); };
F.mv = (id, d) => {
  const x = G('tk', id); upd('tk', id, { d, tr: 1, res: 0 });
  const h = headId(); if (h && h !== ME.id) nf(h, ME.name + ': کار «' + x.t + '» به ' + fd(d) + ' منتقل شد');
  toast('وظیفه به ' + fd(d) + ' منتقل شد'); render();
};
F.edr = () => { const s = G('rp', repId()); if (s && s.cash) S.c = JSON.parse(JSON.stringify(s.cash)); S.ck = { ...(s.ck || {}) }; S.fl = [...(s.files || [])]; S.edit = 1; render(); };
F.spr = () => { const t = $('pr').value.trim(); if (!t) return; put('pr', uid(), { u: ME.id, day: today(), t }); nf('admin', 'گزارش شخصی از ' + ME.name); $('pr').value = ''; toast('گزارش شخصی برای مدیر ارسال شد'); };
F.sb = () => {
  const tl = myTasks();
  if (tl.some(x => !x.res)) return toast('وضعیت همه‌ی وظایف را مشخص کنید');
  if (tl.some(x => x.res === 'n' && !x.tr && !(x.why || '').trim())) return toast('برای وظیفه‌ی انجام‌نشده علت بنویسید یا آن را منتقل کنید');
  const hd = !!CF().hd, nt = $('nt').value, old = G('rp', repId()), cash = hd ? JSON.parse(JSON.stringify(S.c)) : null;
  const snap = tl.map(x => ({ id: x.id, t: x.t, res: x.res, why: x.why || '', tr: x.tr ? 1 : 0, d: x.d }));
  tl.filter(x => x.res === 'y' && x.st !== 'done').forEach(x => {
    upd('tk', x.id, { st: 'done', dn: today() });
    if (x.rep && x.rep !== 'once' && !x.tpl) put('tk', uid(), { t: x.t, to: x.to, d: addD(x.d > today() ? x.d : today(), (x.rep === 'daily' ? 1 : x.rep === 'weekly' ? 7 : 30)), rep: x.rep, st: 'open' });
  });
  const rec = { u: ME.id, day: today(), nt, ck: { ...S.ck }, tasks: snap, cash, files: [...(S.fl || [])], ed: old ? old.ed || [] : [], sub: old ? old.sub : Date.now() };
  if (old) {
    const s = []; if (old.nt !== nt) s.push('یادداشت'); if (JSON.stringify(old.cash) !== JSON.stringify(cash)) s.push('صندوق');
    if (JSON.stringify(old.ck) !== JSON.stringify(S.ck)) s.push('چک‌لیست'); if (JSON.stringify(old.tasks) !== JSON.stringify(snap)) s.push('وظایف'); if (JSON.stringify(old.files || []) !== JSON.stringify(S.fl || [])) s.push('فایل‌ها');
    rec.ed = [...rec.ed, { u: ME.id, w: Date.now(), s: s.join('، ') || 'ذخیره بدون تغییر' }];
    nf('admin', ME.name + ' گزارش شبانه را ویرایش کرد'); lg(ME.name + ' گزارش را ویرایش کرد');
  } else { nf('admin', ME.name + ': گزارش شبانه ارسال شد'); lg(ME.name + ' گزارش شبانه فرستاد'); }
  put('rp', repId(), rec); S.edit = 0; S.ck = {}; S.c = null; S.fl = []; render(); toast('گزارش شبانه ارسال شد');
};

/* ---------- shortages ---------- */
const shReg = () => {
  const hd = !!CF().hd, mine = A('sh').filter(x => x.u === ME.id && x.day === today()).sort((a, b) => b._ts - a._ts);
  const stBtns = hd ? `<div class="r">${Object.entries(SHN).map(([k, v]) => `<button class="${S.hst === k ? '' : 's'}"${ck('hst', k)}>${v}</button>`).join('')}</div><small>وضعیت را خودتان مشخص می‌کنید؛ فقط «کم‌موجودی» و «ناموجود» مستقیم برای مدیر ارسال می‌شود.</small>` : '';
  return `<h2>ثبت کسری</h2>${sendBar('sh')}${picker()}
  <div class="c">${stBtns}<input id="sc" inputmode="numeric" placeholder="تعداد (اختیاری)"><button${ck('sa')}>${hd ? 'ثبت کسری' : 'ثبت کسری برای مسئول شیفت'}</button>${hd ? '' : '<br><small>موجود بودن یا نبودن را مسئول شیفت مشخص می‌کند؛ شما فقط لیست را می‌فرستید. هر قلم همان لحظه ذخیره می‌شود و با «ثبت و ارسال» یا بعد از اتصال می‌رود.</small>'}</div>
  <div class="c">${ct('pl', 'wn', 'کسری‌های امروز من')}${mine.map(x => { const st = shSt(x); return `<div class="r sp"><span>${e(x.n)}${x.c ? ' · ' + fa(x.c) : ''} ${x.dup ? '<span class="b w">کسری تکراری</span>' : st ? `<span class="b">${SHN[st]}</span>` : '<span class="b w">در انتظار بررسی</span>'} ${isDirty('sh', x.id) ? '<span class="b w">ارسال‌نشده</span>' : '<small>✓ ارسال شد</small>'}</span>${st && !hd ? '' : `<button class="s"${ck('dsh', x.id)}>حذف</button>`}</div>`; }).join('') || '<br><small>ندارید</small>'}</div>`;
};
V.sh = () => {                                           // مسئول انبار: کنار «ثبت کسری» گزینه‌ی «مشاهده سفارشات» (سفارش‌هایی که مدیر ثبت کرده)
  const cf = CF(), reg = !!(cf.perm || {}).sh;
  if (!cf.wm) return shReg();
  const view = S.shv || (reg ? 'reg' : 'ord');
  return `<div class="tabs3 two">${reg ? `<button class="${view === 'reg' ? 'on' : ''}"${ck('shv', 'reg')}>ثبت کسری</button>` : ''}<button class="${view === 'ord' ? 'on' : ''}"${ck('shv', 'ord')}>مشاهده سفارشات</button></div>${view === 'ord' || !reg ? `<h2>سفارشات</h2>${odCards(false)}` : shReg()}`;
};
F.shv = k => { S.shv = k; render(); };
F.hst = k => { S.hst = k; render(); };
F.sa = () => {
  const hd = !!CF().hd;
  if (!S.pick) return toast('دارو را انتخاب کنید');
  if (hd && !S.hst) return toast('وضعیت را انتخاب کنید');
  const doc = { n: S.pick, c: num($('sc').value), u: ME.id, day: today() };
  if (hd) {                                      // مسئول شیفت: وضعیت را خودش می‌گذارد، بدون تأیید دوباره
    doc.st = S.hst; doc.by = ME.id; doc.at = Date.now();
    if (doc.st !== 'in' && shOpen().some(x => nrm(x.n) === nrm(doc.n))) doc.dup = 1;
  }
  put('sh', uid(), doc); S.q = ''; S.pick = ''; render(); toast('ثبت شد');
};
F.dsh = id => { rm('sh', id); render(); };

/* ---------- notifications ---------- */
V.nt = () => {
  const L = A('nt').filter(x => x.to === ME.id).sort((a, b) => b.w - a.w).slice(0, 60);
  L.filter(x => !x.r).forEach(x => upd('nt', x.id, { r: 1 }));
  return `<h2>اعلان‌ها</h2><div class="c"><button class="s"${ck('pushPerm')}>فعال‌سازی اعلان روی این دستگاه</button><br><small>با فعال‌سازی، اعلان حتی وقتی برنامه بسته است می‌رسد (در آیفون ابتدا برنامه را به صفحهٔ اصلی اضافه کنید). اعلان‌ها داخل همین صفحه هم ثبت می‌شود.</small></div>${L.map(x => `<div class="c">${e(x.t)}<br><small>${dtm(x.w)}</small></div>`).join('') || '<div class="c"><small>اعلانی ندارید</small></div>'}`;
};
