'use strict';
/* near-expiry tabs: ex (staff), aex / az / mrep (admin).  Dates are Gregorian: month 1-12 + year. */
const dtx = x => `<bdi dir="ltr">${x.y}/${String(x.m).padStart(2, '0')}</bdi>`;
const mkey = x => x.y * 12 + x.m;
const ACT = ['', 'جایگزین', 'اولویت فروش', 'تبادل', 'برگشت'];
const nowM = () => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1 }; };
const yrs = (from) => Array.from({ length: Math.max(1, 2050 - from + 1) }, (_, i) => from + i);   // انتخاب سال تا ۲۰۵۰

/* ---------- staff ---------- */
V.ex = () => {
  const Z = CF().zn || [];
  if (!Z.length) return '<h2>تاریخ نزدیک</h2><div class="c">ناحیه‌ای برای شما فعال نشده است. از مدیر بخواهید فعال کند.</div>';
  if (!Z.includes(S.zone)) S.zone = Z[0];
  const z = S.zone, L = A('ex').filter(x => x.z === z).sort((a, b) => mkey(a) - mkey(b)), n = nowM(), P = exPer();
  const em = S.em || n.m, ey = S.ey || n.y, act = L.filter(exActive), done = L.filter(x => x.st === 'fin');
  const row = x => `<tr><td><input type="checkbox"${(x.kp === P || (x.kp == null && x.k)) ? ' checked' : ''}${ch('exK', x.id)}></td><td style="text-align:right">${e(x.n)}${isDirty('ex', x.id) ? ' <span class="b w">ارسال‌نشده</span>' : ''}</td><td>${dtx(x)}</td><td><input class="cnt" inputmode="numeric" value="${x.c}"${ch('exC', x.id)}></td><td class="act"><button class="s sm"${ck('exSt', x.id, 'exp')}>تاریخ گذشته</button> <button class="s sm"${ck('exSt', x.id, 'fin')}>اتمام</button>${x.u === ME.id ? ` <button class="s sm"${ck('exDel', x.id)}>حذف</button>` : ''}</td></tr>`;
  return `<h2>تاریخ نزدیک</h2>${sendBar('ex')}
  <div class="r">${Z.map(k => `<button class="${k === z ? '' : 's'}"${ck('zn', k)}>ناحیه ${fa(k)}</button>`).join('')}</div>
  ${picker()}
  <div class="c"><small>تاریخ انقضا (میلادی): ماه / سال</small>${mwBtn(ey, em, 'setEmY')}
  <input id="cn" inputmode="numeric" placeholder="تعداد (عدد)"><button${ck('exAdd')}>افزودن به ناحیه ${fa(z)}</button></div>
  <div class="c t"><b>لیست ناحیه ${fa(z)}</b> <small>(${fa(act.length)} قلم فعال)</small><br><small>مرور کنید و تیک بزنید؛ تعداد موجودی را می‌توانید تغییر دهید؛ «تاریخ گذشته» یا «اتمام» قلم را از شمارش این دوره بیرون می‌برد.</small>
  <table><tr><th>✓</th><th>نام دارو</th><th>تاریخ انقضا</th><th>تعداد</th><th>اقدام</th></tr>${act.map(row).join('') || '<tr><td colspan="5"><small>هنوز ثبتی نیست</small></td></tr>'}</table></div>
  ${done.length ? `<div class="c t"><b>اتمام‌شده</b><table>${done.map(x => `<tr><td style="text-align:right">${e(x.n)}</td><td>${dtx(x)}</td><td><span class="b">اتمام</span></td><td><button class="s sm"${ck('exUn', x.id)}>برگرداندن</button></td></tr>`).join('')}</table></div>` : ''}
  ${expCard(false)}`;
};
F.zn = k => { S.zone = k; S.pick = ''; S.q = ''; render(); };
F.exK = (v, id) => upd('ex', id, { k: v ? 1 : 0, kp: v ? exPer() : -1 });
F.exC = (v, id) => { const c = num(v); if (!c) return toast('تعداد باید عدد مثبت باشد'); upd('ex', id, { c, k: 1, kp: exPer() }); render(); };     // به‌روزکردن تعداد = مرور شده
F.exSt = (id, st) => { upd('ex', id, { st, stp: exPer(), k: 1, kp: exPer(), by: ME.id, ok: 0 }); lg((st === 'exp' ? 'تاریخ گذشته (در انتظار تأیید مسئول شیفت)' : 'اتمام') + ' ثبت شد: ' + ((G('ex', id) || {}).n || '')); render(); if (st === 'exp') toast('به لیست امحا شده‌ها رفت؛ منتظر تأیید مسئول شیفت'); };
F.exUn = id => { upd('ex', id, { st: '', stp: null }); render(); };
F.exDel = id => { rm('ex', id); render(); };
F.setEmY = (y, m) => { S.ey = y; S.em = m; render(); };
F.exAdd = () => {
  const c = num($('cn').value), n = nowM();
  if (!S.pick || !c) return toast('دارو و تعداد را وارد کنید');
  put('ex', uid(), { z: S.zone, n: S.pick, m: S.em || n.m, y: S.ey || n.y, c, u: ME.id, k: 1, ap: exPer(), kp: exPer() });
  S.q = ''; S.pick = ''; render(); toast('ثبت شد');          // ماه/سال برای قلم بعدی می‌ماند
};

/* ---------- admin: overview + stock-list upload ---------- */
V.aex = () => {
  const E = A('ex').filter(exActive), M = {}, n = nowM(), y = S.xy || n.y, m = S.xm || n.m, mk = y + '/' + String(m).padStart(2, '0');
  E.forEach(x => { const k = x.y + '/' + String(x.m).padStart(2, '0'); M[k] = M[k] || { 1: 0, 2: 0, 3: 0 }; M[k][x.z] = (M[k][x.z] || 0) + 1; });
  const chips = [0, 1, 2, 3].map(i => { const t = n.y * 12 + n.m - 1 + i; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; });
  const Z = [1, 2, 3].map(z => ({ z, all: E.filter(x => x.z === z), mo: E.filter(x => x.z === z && x.y === y && x.m === m).sort((a, b) => a.n < b.n ? -1 : 1), who: zNames(z) }));
  const firstOpen = (Z.find(o => o.mo.length) || {}).z, isOpen = z => (S.zo || {})[z] !== undefined ? (S.zo || {})[z] : z === firstOpen;
  const ZC = ['pr', 'am', 'co'];
  return `<div class="zsum">${Z.map(o => `<button class="zc z${o.z}"${ck('zFocus', o.z)}><small><b>ناحیه ${fa(o.z)}</b></small><small>${o.who.length ? e(o.who.join('، ')) : '—'}</small><b>${fa(o.all.length)} قلم</b></button>`).join('')}</div>
  <div class="c"><div class="r sp"><b>گزارش بر اساس ماه</b></div>
  <div class="pills">${chips.map(c => `<button class="pill${c.y === y && c.m === m ? ' on' : ''}"${ck('xMon', c.y, c.m)}><bdi dir="ltr">${c.y}/${String(c.m).padStart(2, '0')}</bdi></button>`).join('')}</div>
  <div class="r sp" style="margin-top:8px"><small>ماه/سال دیگر:</small>${mwBtn(y, m, 'xMon')}</div>
  <small>ماه انتخاب‌شده: <bdi dir="ltr">${mk}</bdi></small></div>
  <small>اقلام ماه به تفکیک ناحیه (برای مشاهده بزنید)</small>
  ${Z.map(o => `<div class="ac${isOpen(o.z) ? ' open' : ''}" id="zacc${o.z}"><button class="ah"${ck('zTog', o.z, isOpen(o.z) ? 0 : 1)}><span><b>ناحیه ${fa(o.z)}</b> <small>${o.who.length ? '· ' + e(o.who.join('، ')) : ''}</small></span><span class="r"><span class="b">${fa(o.mo.length)} قلم در این ماه</span>${svg('chev')}</span></button>
  ${isOpen(o.z) ? `<div class="ab">${o.mo.map(x => `<div class="r sp" style="margin:6px 0"><span>${e(x.n)}</span><small><bdi dir="ltr">${x.y}/${String(x.m).padStart(2, '0')}</bdi> · ${fa(x.c)} عدد</small></div>`).join('') || '<small>موردی برای این ماه ثبت نشده است.</small>'}
  <div class="r" style="margin-top:6px"><button class="s sm"${ck('az', o.z)}>فهرست کامل ناحیه ${fa(o.z)}</button><button class="s sm"${ck('mrep', y, m)}>گزارش کامل ماه</button></div></div>` : ''}</div>`).join('')}
  ${expCard(true)}
  ${xportCard()}
  <details class="c t"><summary><b>تعداد اقلام ماه × ناحیه</b></summary><table><tr><th>ماه</th><th>ناحیه ۱</th><th>ناحیه ۲</th><th>ناحیه ۳</th></tr>${Object.keys(M).sort().map(k => { const [yy, mm] = k.split('/'); return `<tr><td><button class="s"${ck('mrep', +yy, +mm)}><bdi dir="ltr">${k}</bdi></button></td><td>${fa(M[k][1])}</td><td>${fa(M[k][2])}</td><td>${fa(M[k][3])}</td></tr>`; }).join('') || '<tr><td colspan="4"><small>داده‌ای نیست</small></td></tr>'}</table></details>`;
};
F.xMon = (y, m) => { S.xy = y; S.xm = m; render(); };
F.xMore = () => { S.xmore = !S.xmore; render(); };
F.xSel = () => F.xMon(+$('xmy').value, +$('xmm').value);
F.zTog = (z, v) => { S.zo = { ...(S.zo || {}), [z]: !!+v }; render(); };
F.zFocus = z => { S.zo = { ...(S.zo || {}), [z]: true }; render(); const el = typeof document !== 'undefined' && document.getElementById && document.getElementById('zacc' + z); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
F.az = z => { S.az = z; F.go('az'); };
F.mrep = (y, m) => { S.my = y; S.mm = m; S.mz = 0; F.go('mrep'); };
F.mrepSel = () => F.mrep(+$('my').value, +$('mm').value);

/* ---------- admin: one zone (separate page, can hold 30+ items) ---------- */
V.az = () => {
  const z = S.az || 1, L = A('ex').filter(x => x.z === z).sort((a, b) => mkey(a) - mkey(b));
  return `<button class="s"${ck('go', 'aex')}>‹ بازگشت</button><h2>ناحیه ${fa(z)} · ${fa(L.length)} قلم</h2>
  <div class="c t" style="max-height:72vh;overflow:auto"><table><tr><th>نام دارو</th><th>تاریخ انقضا</th><th>تعداد</th><th>ثبت‌کننده</th><th>اقدام</th><th>✓</th><th></th></tr>${L.map(x => `<tr><td style="text-align:right">${e(x.n)}</td><td>${dtx(x)}</td><td>${fa(x.c)}</td><td>${e(UN(x.u))}</td><td><select style="width:auto"${ch('exA', x.id)}>${ACT.map(a => `<option${x.a === a || (!x.a && !a) ? ' selected' : ''}>${a}</option>`).join('')}</select></td><td><input type="checkbox"${x.ad ? ' checked' : ''}${ch('exD', x.id)}></td><td><button class="s"${ck('exDel2', x.id)}>حذف</button></td></tr>`).join('') || '<tr><td colspan="7"><small>ثبت نشده</small></td></tr>'}</table></div>`;
};
F.exA = (v, id) => upd('ex', id, { a: v });
F.exD = (v, id) => upd('ex', id, { ad: v ? 1 : 0 });
F.exDel2 = id => { rm('ex', id); render(); };

/* ---------- admin: report of one month, all zones together ---------- */
V.mrep = () => {
  const n = nowM(), y = S.my || n.y, m = S.mm || n.m, zf = S.mz || 0;
  const L = A('ex').filter(x => exActive(x) && x.y === y && x.m === m && (!zf || x.z === zf)).sort((a, b) => a.n < b.n ? -1 : 1);
  const val = x => x.c * price(x.n), totC = L.reduce((a, x) => a + x.c, 0), totV = L.reduce((a, x) => a + val(x), 0);
  return `<button class="s"${ck('go', 'aex')}>‹ بازگشت</button><h2>اقلام نزدیک انقضا · <bdi dir="ltr">${y}/${String(m).padStart(2, '0')}</bdi></h2>
  <div class="r"><select${ch('setMm')}>${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}"${m === i + 1 ? ' selected' : ''}>${i + 1}</option>`).join('')}</select><select${ch('setMy')}>${yrs(n.y - 1).map(k => `<option${k === y ? ' selected' : ''}>${k}</option>`).join('')}</select></div>
  <div class="r">${[0, 1, 2, 3].map(z => `<button class="${zf === z ? '' : 's'}"${ck('setMz', z)}>${z ? 'ناحیه ' + fa(z) : 'همه'}</button>`).join('')}</div>
  <div class="c"><b>${fa(L.length)} قلم · ${fa(totC)} عدد</b><br>ارزش تقریبی (قیمت خرید): <b>${mf(totV)}</b> ${unit()}<br><small>ارزش فقط برای اقلامی حساب می‌شود که در لیست موجودی پیدا شده‌اند.</small>
  <div class="r np"><button class="s"${ck('csv')}>خروجی Excel (CSV)</button><button class="s"${ck('prt')}>چاپ</button></div></div>
  <div class="c t"><table><tr><th>نام دارو</th><th>تعداد</th><th>ناحیه</th><th>ثبت‌کننده</th><th>ارزش</th><th>اقدام</th></tr>${L.map(x => `<tr><td style="text-align:right">${e(x.n)}</td><td>${fa(x.c)}</td><td>${fa(x.z)}</td><td>${e(UN(x.u))}</td><td>${val(x) ? mf(val(x)) : '—'}</td><td>${e(x.a || '')}${x.ad ? ' ✓' : ''}</td></tr>`).join('') || '<tr><td colspan="6"><small>موردی برای این ماه نیست</small></td></tr>'}</table></div>`;
};
F.setMm = v => { S.mm = +v; render(); };
F.setMy = v => { S.my = +v; render(); };
F.setMz = z => { S.mz = z; render(); };
F.prt = () => window.print();
F.csv = () => {
  const n = nowM(), y = S.my || n.y, m = S.mm || n.m, zf = S.mz || 0;
  const L = A('ex').filter(x => exActive(x) && x.y === y && x.m === m && (!zf || x.z === zf));
  const q = s => '"' + String(s).replace(/"/g, '""') + '"';
  const rows = [['نام دارو', 'سال', 'ماه', 'تعداد', 'ناحیه', 'ثبت‌کننده', 'ارزش خرید', 'اقدام']].concat(L.map(x => [x.n, x.y, x.m, x.c, x.z, UN(x.u), x.c * price(x.n), x.a || '']));
  const b = new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `near-expiry-${y}-${String(m).padStart(2, '0')}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};

/* ---------- خروجی چندماهه: CSV / PDF(چاپ) / متن ---------- */
const xr = () => { const n = nowM(), t = n.y * 12 + n.m - 1 + 3; return { f: S.xf || [n.y, n.m], t: S.xt || [Math.floor(t / 12), (t % 12) + 1] }; };
const xItems = () => { const r = xr(), a = r.f[0] * 12 + r.f[1], b = r.t[0] * 12 + r.t[1]; return A('ex').filter(x => exActive(x) && mkey(x) >= a && mkey(x) <= b).sort((p, q) => mkey(p) - mkey(q) || (p.n < q.n ? -1 : 1)); };
const xportCard = () => { const r = xr(), L = xItems(); return `<div class="c"><b>خروجی لیست چند ماه</b><div class="r2"><label><small>از ماه</small>${mwBtn(r.f[0], r.f[1], 'xFrom')}</label><label><small>تا ماه</small>${mwBtn(r.t[0], r.t[1], 'xTo')}</label></div><small>${fa(L.length)} قلم در این بازه</small>
  <div class="actions"><button class="s"${ck('xCsv')}>CSV</button><button class="s"${ck('xPdf')}>PDF</button><button class="s"${ck('xTxt')}>کپی متن</button></div></div>`; };
const xGroups = () => { const g = new Map(); xItems().forEach(x => { const k = mkey(x); if (!g.has(k)) g.set(k, []); g.get(k).push(x); }); return [...g.values()]; };
const xText = () => xGroups().map(G => `${fa(String(G[0].m).padStart(2, '0'))}/${fa(String(G[0].y).slice(2))}\n\n` + G.map(x => `${x.n} / ${fa(x.y)}/${fa(String(x.m).padStart(2, '0'))} / ${fa(x.c)}`).join('\n\n')).join('\n\n\n');
const xSave = (name, mime, body) => { const b = new Blob([body], { type: mime }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
const xName = () => { const r = xr(); return `near-expiry-${r.f[0]}-${String(r.f[1]).padStart(2, '0')}_${r.t[0]}-${String(r.t[1]).padStart(2, '0')}`; };
F.xFrom = (y, m) => { S.xf = [y, m]; render(); };
F.xTo = (y, m) => { S.xt = [y, m]; render(); };
F.xTxt = () => {                                                  // متن را کپی می‌کند (قابل پیست)، نه فایل
  const t = xText(); if (!t) return toast('قلمی در این بازه نیست');
  const fallback = () => { const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length); let ok = false; try { ok = document.execCommand('copy'); } catch (_) { ok = false; } ta.remove(); toast(ok ? 'متن کپی شد؛ هر جا خواستید پیست کنید' : 'کپی نشد؛ متن را دستی انتخاب کنید'); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(() => toast('متن کپی شد؛ هر جا خواستید پیست کنید'), fallback); else fallback();
};
F.xCsv = () => {
  const L = xItems(); if (!L.length) return toast('قلمی در این بازه نیست');
  const q = s => '"' + String(s).replace(/"/g, '""') + '"', rows = [['ماه', 'نام دارو', 'تاریخ انقضا', 'تعداد', 'ناحیه']].concat(L.map(x => [String(x.m).padStart(2, '0') + '/' + String(x.y).slice(2), x.n, x.y + '/' + String(x.m).padStart(2, '0'), x.c, x.z]));
  xSave(xName() + '.csv', 'text/csv;charset=utf-8', '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'));
};
F.xPdf = () => {                                       // چاپ مرورگر: «ذخیره به‌صورت PDF» (فارسی بدون وابستگی به فونت اضافه)
  const G = xGroups(); if (!G.length) return toast('قلمی در این بازه نیست');
  const d = document.createElement('div'); d.id = 'printArea';
  d.innerHTML = '<h2>لیست اقلام نزدیک انقضا</h2>' + G.map(g => `<h3>${fa(String(g[0].m).padStart(2, '0'))}/${fa(String(g[0].y).slice(2))}</h3>` + g.map(x => `<p>${e(x.n)} / <bdi dir="ltr">${x.y}/${String(x.m).padStart(2, '0')}</bdi> / ${fa(x.c)}</p>`).join('')).join('');
  document.body.appendChild(d); document.body.classList.add('printing');
  const done = () => { d.remove(); document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done); setTimeout(() => { window.print(); setTimeout(done, 1500); }, 50);
};

V.inf = () => V.aex();                                  // تب «اطلاعات» مسئول تبادل: همان نمای مدیر

/* ---------- امحا شده‌ها (تاریخ گذشته): پرسنل ثبت می‌کند ← مسئول شیفت تأیید/رد می‌کند ← مدیر می‌بیند و می‌تواند کامل حذف کند ---------- */
const expCard = adm => {
  const cf = CF(), hd = !!cf.hd, Z = cf.zn || [];
  let L = A('ex').filter(x => x.st === 'exp');
  if (!adm && !hd && !cf.tb) L = L.filter(x => Z.includes(x.z));
  L.sort((a, b) => (b.stp || 0) - (a.stp || 0));
  const pend = L.filter(x => !x.ok), open = (S.xe || {}).exp !== undefined ? (S.xe || {}).exp : pend.length > 0 && hd;
  const row = x => `<div class="item"><div class="r sp"><b>${e(x.n)}</b><span class="b ${x.ok ? '' : 'w'}">${x.ok ? 'امحا شده' : 'در انتظار تأیید'}</span></div>
    <small>ناحیه ${fa(x.z)} · <bdi dir="ltr">${x.y}/${String(x.m).padStart(2, '0')}</bdi> · ${fa(x.c)} عدد · ثبت‌کننده: ${e(UN(x.by || x.u))}${x.ok ? ' · تأیید: ' + e(UN(x.ap)) + (x.apd ? ' (' + fd(x.apd) + ')' : '') : ''}</small>
    <div class="r" style="margin-top:6px">${!x.ok && hd ? `<button class="sm" style="flex:1"${ck('exAp', x.id)}>تأیید (امحا شد)</button><button class="s sm" style="flex:1"${ck('exRej', x.id)}>رد (برگشت به ناحیه)</button>` : ''}${!x.ok && !hd && x.by === ME.id ? `<button class="s sm"${ck('exUn', x.id)}>برگرداندن</button>` : ''}${adm ? `<button class="s sm"${ck('exPurge', x.id)}>حذف کامل از لیست</button>` : ''}</div></div>`;
  return `<div class="ac${open ? ' open' : ''}"><button class="ah"${ck('xeTog')}><span><b>امحا شده‌ها</b><br><small>${fa(L.length - pend.length)} تأییدشده · ${fa(pend.length)} در انتظار تأیید</small></span><span class="r">${pend.length ? `<span class="b w">${fa(pend.length)} جدید</span>` : ''}${svg('chev')}</span></button>
  ${open ? `<div class="ab">${L.map(row).join('') || '<small>موردی نیست</small>'}</div>` : ''}</div>`;
};
F.xeTog = () => { const c = (S.xe || {}).exp; const L = A('ex').filter(x => x.st === 'exp' && !x.ok); const cur = c !== undefined ? c : (L.length > 0 && !!CF().hd); S.xe = { ...(S.xe || {}), exp: !cur }; render(); };
F.exAp = id => { const x = G('ex', id); upd('ex', id, { ok: 1, ap: ME.id, apd: today() }); lg('امحا شدن «' + x.n + '» تأیید شد'); if (x.by) nf(x.by, 'امحا شدن «' + x.n + '» تأیید شد'); render(); };
F.exRej = id => { const x = G('ex', id); upd('ex', id, { st: '', ok: 0, stp: null }); lg('امحا شدن «' + x.n + '» رد شد و به ناحیه برگشت'); if (x.by) nf(x.by, 'امحا شدن «' + x.n + '» رد شد؛ به لیست ناحیه برگشت'); render(); };
F.exPurge = id => { if (!confirm('این قلم برای همیشه از لیست حذف شود؟')) return; rm('ex', id); render(); };
