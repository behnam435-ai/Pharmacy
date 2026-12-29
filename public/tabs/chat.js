'use strict';
/* گفتگوی خصوصی گزارش‌های شخصی (مدیر ↔ پرسنل) */

const chStaff = () => typeof STAFF === 'function' ? STAFF() : USERS.filter(u => u.role !== 'admin');
const chAv = n => { const p = String(n || '').trim().split(/\s+/).filter(Boolean); return (p[0] ? p[0][0] : '') + (p.length > 1 ? p[p.length - 1][0] : ''); };
const chTime = ms => !ms ? '' : iso(ms) === today() ? tm(ms) : iso(ms) === addD(today(), -1) ? 'دیروز' : fd(iso(ms));
const chDay = ms => { const d = iso(ms || Date.now()), t = today(); return d === t ? 'امروز' : d === addD(t, -1) ? 'دیروز' : fd(d); };
const chAuthor = (m, u) => m.from === 'admin' ? 'مدیر' : UN(u);

function chThread(u, adm) {
  const L = chItems(u), who = adm ? 'admin' : 'staff', peer = who === 'admin' ? 'staff' : 'admin';
  const peerCur = chCur(u, peer), byId = new Map(L.map(m => [m.id, m]));
  let lastDay = '', msgs = '';
  for (const m of L) {
    const dk = iso(m.at || Date.now());
    if (dk !== lastDay) { msgs += `<div class="ch-day"><span>${e(chDay(m.at))}</span></div>`; lastDay = dk; }
    const own = adm ? m.from === 'admin' : m.from !== 'admin';
    const rep = m.r ? byId.get(m.r) : null;
    const read = own && !isDirty(m.c, m.sid) && m.at <= peerCur;
    const ticks = own ? `<span class="ticks">${read ? '✓✓ خوانده شد' : '✓'}</span>` : '';
    const quote = rep
      ? `<div class="chr"><b>${e(chAuthor(rep, u))}</b><span>${e(rep.t.slice(0, 72))}${rep.t.length > 72 ? '…' : ''}</span></div>`
      : (m.r ? '<div class="chr"><span>پیام حذف شده</span></div>' : '');
    const leg = m.leg ? '<span class="b w">گزارش شخصی</span> ' : '';
    const del = adm ? `<button class="s sm"${ck('chDel', m.c, m.sid)}>حذف</button>` : '';
    msgs += `<div class="bub${own ? ' me' : ''}">${quote}${leg}<div>${e(m.t).replace(/\n/g, '<br>')}</div><div class="meta"><span>${tm(m.at)}</span>${ticks}</div><div class="r" style="margin-top:4px;gap:4px"><button class="s sm"${ck('chReply', m.id)}>پاسخ</button>${del}</div></div>`;
  }
  const repM = S.chr ? byId.get(S.chr) : null;
  if (S.chr && !repM) S.chr = null;
  const repBox = repM
    ? `<div class="ch-rep"><span>پاسخ به <b>${e(chAuthor(repM, u))}</b>: ${e(repM.t.slice(0, 60))}${repM.t.length > 60 ? '…' : ''}</span><button class="s sm"${ck('chCancelReply')}>×</button></div>`
    : '';
  const body = msgs || `<div class="ch-empty"><b>پیامی در این گفتگو نیست</b><small>${adm ? 'اولین پیام را بنویسید تا گفتگو با این کارمند شروع شود.' : 'اولین پیام را برای مدیر بنویسید تا گفتگو شروع شود.'}</small></div>`;
  return `<div class="ch-head"><button class="s sm"${ck('chBack')}>${svg('back')} ${adm ? 'فهرست گفتگوها' : 'بازگشت'}</button><b>${adm ? e(UN(u)) : 'مدیر داروخانه'}</b>${adm && L.length ? `<button class="w sm"${ck('chClear', u)}>حذف تاریخچه</button>` : '<span></span>'}</div>
  <div class="ch-msgs">${body}</div>
  <div class="ch-box">${repBox}<div class="r" style="flex-wrap:nowrap;align-items:flex-end"><textarea id="chm" rows="2" placeholder="پیام خود را بنویسید…"${ip('chDraft')}>${e(S.chd || '')}</textarea><button${ck('chSend')}>ارسال</button></div><small>Enter برای ارسال · Shift+Enter برای خط جدید · گفتگوی خصوصی</small></div>`;
}

V.chat = () => {
  const adm = ME.role === 'admin';
  if (!adm) return `<div class="chat"><div class="chm">${chThread(ME.id, false)}</div></div>`;
  const u = S.chu;
  if (u) return `<div class="chat"><div class="chm">${chThread(u, true)}</div></div>`;
  const q = nrm(S.chq || '');
  const list = chStaff().map(s => {
    const L = chItems(s.id), last = L[L.length - 1] || null, un = chUnread(s.id, 'admin');
    return { s, L, last, un };
  }).filter(x => !q || nrm(x.s.name).includes(q) || x.L.some(m => nrm(m.t).includes(q)))
    .sort((a, b) => (b.last ? b.last.at : 0) - (a.last ? a.last.at : 0));
  const rows = list.map(x => {
    const last = x.last, pre = last ? (last.from === 'admin' ? 'شما: ' : last.leg ? 'گزارش شخصی: ' : '') : '';
    const pv = last ? pre + last.t.slice(0, 70) + (last.t.length > 70 ? '…' : '') : 'هنوز پیامی نیست';
    return `<button class="ch-item"${ck('chOpen', x.s.id)}><span class="ch-av">${e(chAv(x.s.name))}</span><span style="flex:1;min-width:0;text-align:right"><div class="r sp"><b>${onl(x.s.id)}${e(x.s.name)}</b><small>${last ? chTime(last.at) : ''}</small></div><div class="r sp"><span class="ch-last">${e(pv)}</span>${x.un ? `<span class="ch-badge">${fa(x.un)}</span>` : ''}</div></span></button>`;
  }).join('') || '<div class="ch-empty"><small>گفتگویی با این جستجو پیدا نشد</small></div>';
  return `<h2>گفتگوها</h2><div class="chat"><div class="chs"><input type="search" placeholder="جستجوی پرسنل یا پیام…" value="${e(S.chq || '')}"${ip('chQ')}>${rows}</div></div>`;
};

F.chBack = () => {
  if (ME.role === 'admin') { S.chu = null; S.chr = null; S.chd = ''; S.chsc = 0; render(); }
  else F.go('rp');
};
F.chDraft = v => { S.chd = v; };
F.chReply = id => { S.chr = id; render(); };
F.chCancelReply = () => { S.chr = null; render(); };
F.chQ = v => { S.chq = v; render(); };
F.chSend = () => {
  const adm = ME.role === 'admin', u = adm ? S.chu : ME.id;
  if (!u) return;
  const el = $('chm'), t = (el ? el.value : (S.chd || '')).trim();
  if (!t) return;
  if (t.length > 2000) return toast('پیام بیش از حد طولانی است (حداکثر ۲۰۰۰ کاراکتر)');
  const doc = { u, from: adm ? 'admin' : ME.id, t };
  const rep = S.chr && chItems(u).some(m => m.id === S.chr) ? String(S.chr).trim().slice(0, 90) : '';
  if (rep) doc.r = rep;
  put('pm', uid(), doc);
  if (el) el.value = '';
  S.chd = ''; S.chr = null; S.chsc = 1;
  render();
};
F.chDel = (c, sid) => {
  if (ME.role !== 'admin') return;
  if (!confirm('این پیام برای هر دو طرف حذف شود؟')) return;
  rm(c, sid);
  render();
};
F.chClear = u => {
  if (ME.role !== 'admin') return;
  const L = chItems(u);
  if (!L.length || !confirm('تمام پیام‌های گفتگوی ' + UN(u) + ' (' + fa(L.length) + ' پیام) برای هر دو طرف حذف شود؟')) return;
  L.forEach(m => rm(m.c, m.sid));
  S.chr = null;
  render();
  toast('تاریخچهٔ گفتگو حذف شد');
};
