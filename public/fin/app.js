import {
  isoToJalali, jalaliToIso, isValidJalali, formatJalali, JALALI_MONTHS, WEEKDAYS_FA,
  normalizeDigits, toPersianDigits as fa, jalaliMonthLength,
} from './jalali.js';
import { createOrder } from './order.js';

// ---------- ابزارها ----------
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(c));
  return n;
};
const group = (n) => fa(String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));
const toman = (n) => (n < 0 ? 'منفی ' : '') + group(n) + ' تومان';
const mil = (n) => {
  if (n == null) return '—';
  const a = Math.abs(n);
  const v = a >= 1e6 ? fa((a / 1e6).toFixed(1).replace(/\.0$/, '').replace('.', '٫')) + ' میلیون' : group(a);
  return (n < 0 ? 'منفی ' : '') + v + ' تومان';
};
const short = (n) => (Math.abs(n) >= 1e6 ? fa((n / 1e6).toFixed(0)) : fa(Math.round(n / 1e3)) + 'ه');
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
const addIsoDays0 = (n) => new Date(Date.parse(todayIso() + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const colorName = { green: 'مناسب', yellow: 'نزدیک به محدودیت', red: 'احتمال کسری' };
const STATUS_FA = { registered: 'ثبت‌شده', paid: 'پرداخت‌شده', cancelled: 'لغوشده' };

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

class AuthError extends Error {}
const READ = new Set(['dashboard', 'forecast', 'calendar', 'checks.list', 'sales.list', 'sales.range', 'balance.get', 'settings.get', 'limits.list', 'holidays.list', 'holidays.fetch', 'checks.parse', 'checks.evaluate', 'session', 'backup.export']);
const last = new Map(); // تب → آخرین نمای ساخته‌شده (برای نمایش فوری)
const SWR_TABS = new Set(['dashboard', 'calendar', 'checks', 'sales', 'forecast']);
async function api(name, body = {}, attempt = 0) {
  let r;
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), name.startsWith('inventory.') ? 60000 : 20000);   // بدون مهلت، درخواست گیرکرده تا ابد «در حال بارگذاری» می‌ماند
  try {
    r = await fetch('/api/fin/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
  } catch (e) {
    clearTimeout(tm);
    if (READ.has(name) && attempt < 1) return api(name, body, attempt + 1);            // خواندن‌ها یک بار خودکار دوباره امتحان می‌شوند
    throw new Error(e && e.name === 'AbortError' ? 'پاسخی از سرور نرسید (شبکه کند یا قطع است). «تلاش دوباره» را بزنید.' : 'ارتباط با سرور برقرار نشد. اینترنت یا فیلترشکن را بررسی کنید.');
  }
  clearTimeout(tm);
  const j = await r.json().catch(() => null);
  if (r.status === 401 && name !== 'login' && name !== 'session') { renderLogin(); throw new AuthError(); }
  if (!j || !j.ok) throw new Error(j?.error?.message || 'خطای ناشناخته');
  if (!READ.has(name) && name !== 'login') last.clear(); // داده عوض شد؛ نماهای ذخیره‌شده کهنه‌اند
  return j.data;
}

// ---------- ورودی‌های تخصصی ----------
function amountInput(initial) {
  let raw = initial || '';
  const input = el('input', { inputmode: 'numeric', autocomplete: 'off', placeholder: 'مثلاً ۸۰٬۰۰۰٬۰۰۰', dir: 'ltr', style: 'text-align:right' });
  const hint = el('div', { class: 'hint' });
  const sync = () => {
    input.value = raw ? group(Number(raw)) : '';
    hint.textContent = raw ? mil(Number(raw)) : 'مبلغ به تومان';
  };
  input.addEventListener('input', () => {
    raw = normalizeDigits(input.value).replace(/[^\d]/g, '').replace(/^0+/, '').slice(0, 14);
    sync();
  });
  sync();
  return { input, hint, get: () => (raw ? Number(raw) : null), set: (v) => { raw = v ? String(v) : ''; sync(); } };
}

function parseJalaliInput(text) {
  const m = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/.exec(normalizeDigits(text).trim());
  if (!m) return null;
  const [jy, jm, jd] = [+m[1], +m[2], +m[3]];
  return isValidJalali(jy, jm, jd) ? jalaliToIso(jy, jm, jd) : null;
}
function dateInput(iso) {
  const input = el('input', { inputmode: 'numeric', placeholder: 'مثلاً ۱۴۰۶/۰۷/۲۲', dir: 'ltr', style: 'text-align:right', autocomplete: 'off' });
  const hint = el('div', { class: 'hint' }, 'تاریخ شمسی: سال/ماه/روز');
  const upd = () => {
    const v = parseJalaliInput(input.value);
    hint.textContent = v ? formatJalali(v, { withWeekday: true }).replace(/\d/g, (d) => fa(d)) : 'تاریخ شمسی: سال/ماه/روز';
  };
  input.addEventListener('input', upd);
  const set = (v) => { input.value = v ? fa(formatJalali(v)) : ''; upd(); };
  set(iso);
  return { input, hint, get: () => parseJalaliInput(input.value), set };
}
const field = (label, ...nodes) => el('div', {}, el('label', {}, label), ...nodes);

// ---------- پنجرهٔ پایین‌صفحه ----------
function sheet(title, build) {
  const bg = el('div', { class: 'sheet-bg' });
  const s = el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const rawAppend = s.append.bind(s); // مقدارهای خالی (null) نباید به‌صورت متن «null» نمایش داده شوند
  s.append = (...n) => rawAppend(...n.filter((x) => x != null && x !== false));
  const close = () => { bg.remove(); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  s.append(el('h3', {}, title, el('button', { 'aria-label': 'بستن', onclick: close }, '×')));
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  document.addEventListener('keydown', esc);
  build(s, close);
  bg.append(s); document.body.append(bg);
  s.querySelector('input,textarea,select')?.focus();
}
const guard = (btn, fn) => async () => {
  btn.disabled = true;
  try { await fn(); } catch (e) { if (!(e instanceof AuthError)) toast(e.message); } finally { btn.disabled = false; }
};

// ---------- ورود ----------
// ورود فقط از سیستم کاربران اصلی «داروخانه من» انجام می‌شود (این بخش فقط برای مدیر است).
function renderLogin() {
  document.getElementById('app').replaceChildren(
    el('div', { class: 'login' },
      el('h1', {}, 'مالی'),
      el('p', { class: 'hint' }, 'نشست شما تمام شده یا دسترسی مدیر ندارید. دوباره از صفحهٔ اصلی وارد شوید.'),
      el('button', { class: 'btn primary', style: 'width:100%;margin-top:12px', onclick: () => { (window.top || window).location.href = '/'; } }, 'رفتن به صفحهٔ اصلی')));
}

// ---------- قاب اصلی ----------
const TABS = [
  ['dashboard', 'داشبورد', '▦'], ['calendar', 'تقویم', '▤'], ['checks', 'چک‌ها', '✎'],
  ['sales', 'فروش', '＄'], ['order', 'سفارش', '☰'], ['settings', 'تنظیمات', '⚙'],
];
const state = { tab: 'dashboard', cal: null, chk: null };
// وضعیت باز/بستهٔ کارت‌های بازشوندهٔ تنظیمات؛ با rerender (refresh) حفظ می‌شود
const openCards = { assumptions: false, holidays: false };
const cardOpen = (key) => ({ open: openCards[key], ontoggle: (e) => { openCards[key] = e.currentTarget.open; } });
const salesUi = { mode: 'range', from: addIsoDays0(-60), to: todayIso(), day: todayIso(), method: '' };   // وضعیت فیلتر فروش
let view;

function renderShell() {
  const nav = el('nav', { class: 'tabs', 'aria-label': 'بخش‌ها' }, TABS.map(([id, name, ic]) =>
    el('button', { 'data-tab': id, onclick: () => show(id) }, el('b', { 'aria-hidden': 'true' }, ic), name)));
  view = el('main', { id: 'view' });
  document.getElementById('app').replaceChildren(
    el('header', { class: 'top' }, el('h1', {}, 'چک و نقدینگی داروخانه')),
    view, nav);
}
let showSeq = 0;
async function show(tab = state.tab, { fresh = false } = {}) {
  const my = ++showSeq;
  state.tab = tab;
  if (tab !== 'settings') { openCards.assumptions = false; openCards.holidays = false; } // با ترک تنظیمات، کارت‌ها دوباره بسته شروع می‌شوند
  document.querySelectorAll('nav.tabs button').forEach((b) => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  const cached = !fresh && SWR_TABS.has(tab) ? last.get(tab) : null;
  view.replaceChildren(...(cached || [el('p', { class: 'empty' }, 'در حال بارگذاری…')]));
  try {
    const node = await screens[tab]();
    if (my !== showSeq) return; // کاربر در این فاصله به تب دیگری رفته؛ نتیجهٔ کهنه نمایش داده نشود
    const kids = [].concat(node).flat().filter((x) => x != null && x !== false);
    if (SWR_TABS.has(tab)) last.set(tab, kids);
    view.replaceChildren(...kids);
    schedulePrefetch();
  } catch (e) {
    if (e instanceof AuthError || my !== showSeq) return;
    view.replaceChildren(el('p', { class: 'empty' }, e.message, el('br'), el('button', { class: 'btn', onclick: () => show(tab, { fresh: true }) }, 'تلاش دوباره')));
  }
}
const refresh = () => show(state.tab, { fresh: true });

// بقیهٔ تب‌ها را در پس‌زمینه آماده می‌کنیم تا جابه‌جایی بین تب‌ها فوری باشد
let prefetchTimer;
function schedulePrefetch() {
  clearTimeout(prefetchTimer);
  prefetchTimer = setTimeout(async () => {
    for (const t of ['calendar', 'checks', 'sales', 'dashboard']) {
      if (t === state.tab || last.has(t)) continue;
      try { last.set(t, [].concat(await screens[t]()).flat().filter((x) => x != null && x !== false)); } catch { /* نادیده */ }
    }
  }, 400);
}

// ---------- ثبت موجودی و فروش ----------
function balanceSheet(date = todayIso()) {
  sheet('ثبت موجودی فعلی حساب', (s, close) => {
    const amt = amountInput(); const dt = dateInput(date);
    const btn = el('button', { class: 'btn primary', style: 'width:100%;margin-top:14px' }, 'ثبت موجودی');
    btn.addEventListener('click', guard(btn, async () => {
      if (amt.get() == null) return toast('مبلغ موجودی را وارد کنید.');
      if (!dt.get()) return toast('تاریخ نامعتبر است.');
      await api('balance.set', { balance: amt.get(), date: dt.get() });
      close(); toast('موجودی ثبت شد.'); refresh();
    }));
    s.append(el('p', { class: 'hint' }, 'موجودی واقعی بانک، شامل واریزی‌های روز قبل. جایگزین همهٔ پیش‌بینی‌های قبلی می‌شود.'),
      field('موجودی (تومان)', amt.input, amt.hint), field('تاریخ', dt.input, dt.hint), btn);
  });
}
function salesSheet(date = todayIso(), amount = null, canDelete = false) {
  sheet('ثبت فروش روزانه', (s, close) => {
    const amt = amountInput(amount); const dt = dateInput(date);
    const btn = el('button', { class: 'btn primary', style: 'width:100%;margin-top:14px' }, 'ثبت فروش');
    btn.addEventListener('click', guard(btn, async () => {
      if (amt.get() == null) return toast('مبلغ فروش را وارد کنید.');
      if (!dt.get()) return toast('تاریخ نامعتبر است.');
      await api('sales.save', { date: dt.get(), amount: amt.get() });
      close(); toast('فروش ثبت شد.'); refresh();
    }));
    s.append(field('مبلغ کل فروش روز (تومان)', amt.input, amt.hint), field('تاریخ', dt.input, dt.hint), btn);
    if (canDelete) {
      const del = el('button', { class: 'btn danger', style: 'width:100%;margin-top:10px' }, 'حذف این فروش');
      del.addEventListener('click', guard(del, async () => {
        if (!confirm('فروش این روز حذف شود؟')) return;
        await api('sales.delete', { date }); close(); toast('حذف شد.'); refresh();
      }));
      s.append(del);
    }
  });
}

// ---------- ثبت و ویرایش چک ----------
function checkSheet(existing = null, presetIso = null) {
  sheet(existing ? 'ویرایش چک' : 'ثبت چک', (s, close) => {
    const msg = el('textarea', { rows: 2, placeholder: 'مثلاً: بهستان ۸۰ میلیون ۲۲ مهر ۱۴۰۶' });
    const parsed = el('div');
    const payee = el('input', { placeholder: 'نام گیرنده یا تأمین‌کننده', value: existing?.payee || '' });
    const amt = amountInput(existing?.amount); const dt = dateInput(existing?.due_date || presetIso);
    const num = el('input', { inputmode: 'numeric', placeholder: 'اختیاری', value: existing?.check_number || '', dir: 'ltr', style: 'text-align:right' });
    const desc = el('input', { placeholder: 'اختیاری', value: existing?.description || '' });
    const out = el('div'); const act = el('div');

    const pbtn = el('button', { class: 'btn', style: 'margin-top:6px' }, 'تحلیل پیام');
    pbtn.addEventListener('click', guard(pbtn, async () => {
      const r = await api('checks.parse', { text: msg.value });
      if (r.fields.payee) payee.value = r.fields.payee;
      if (r.fields.amount) amt.set(r.fields.amount);
      if (r.fields.due_date) dt.set(r.fields.due_date);
      if (r.fields.check_number) num.value = r.fields.check_number;
      parsed.replaceChildren(
        ...r.questions.map((q) => el('div', { class: 'alert yellow' }, q.text)),
        ...r.notes.map((n) => el('div', { class: 'alert info' }, n.text)),
        ...(r.status === 'complete' ? [el('div', { class: 'hint' }, 'اطلاعات استخراج شد. بررسی کنید و «بررسی و ثبت» را بزنید.')] : []));
    }));

    const ebtn = el('button', { class: 'btn primary', style: 'width:100%;margin-top:14px' }, 'بررسی و ثبت');
    ebtn.addEventListener('click', guard(ebtn, async () => {
      if (!payee.value.trim()) return toast('نام گیرنده را وارد کنید.');
      if (amt.get() == null) return toast('مبلغ را وارد کنید.');
      if (!dt.get()) return toast('تاریخ سررسید نامعتبر است.');
      const ev = await api('checks.evaluate', { id: existing?.id, amount: amt.get(), due_date: dt.get() });
      const bad = ['shortfall_on_due', 'shortfall_later'].includes(ev.verdict) || ev.limit.exceeded;
      const cls = ev.status === 'incomplete' ? 'info' : ev.verdict === 'shortfall_on_due' || ev.verdict === 'shortfall_later' ? 'red' : (ev.limit.exceeded || ev.verdict === 'tight') ? 'yellow' : 'green';
      out.replaceChildren(el('div', { class: 'result ' + cls }, ev.message));
      const save = el('button', { class: 'btn primary', style: 'width:100%' }, bad ? 'با این حال ثبت شود' : 'ثبت چک');
      save.addEventListener('click', guard(save, async () => {
        await api('checks.save', {
          id: existing?.id, payee: payee.value, amount: amt.get(), due_date: dt.get(),
          check_number: num.value, bank: existing?.bank, description: desc.value, status: existing?.status || 'registered',
        });
        close(); toast('چک ثبت شد.'); refresh();
      }));
      act.replaceChildren(save);
    }));

    s.append(
      existing ? null : el('div', {}, field('ثبت سریع با پیام', msg), pbtn, parsed),
      field('گیرنده', payee), field('مبلغ (تومان)', amt.input, amt.hint), field('تاریخ سررسید', dt.input, dt.hint),
      field('شماره چک', num), field('توضیحات', desc), ebtn, out, act);

    if (existing) {
      const row = el('div', { class: 'actions' });
      const setSt = (st, label) => {
        const b = el('button', { class: 'btn' }, label);
        b.addEventListener('click', guard(b, async () => { await api('checks.setStatus', { id: existing.id, status: st }); close(); toast('وضعیت تغییر کرد.'); refresh(); }));
        return b;
      };
      if (existing.status !== 'registered') row.append(setSt('registered', 'بازگرداندن به ثبت‌شده'));
      if (existing.status !== 'paid') row.append(setSt('paid', 'ثبت پرداخت'));
      if (existing.status !== 'cancelled') row.append(setSt('cancelled', 'لغو چک'));
      const del = el('button', { class: 'btn danger' }, 'حذف');
      del.addEventListener('click', guard(del, async () => {
        if (!confirm('این چک برای همیشه حذف شود؟')) return;
        await api('checks.delete', { id: existing.id, confirm: true }); close(); toast('حذف شد.'); refresh();
      }));
      row.append(del); s.append(el('h2', {}, 'وضعیت چک'), row);
    }
  });
}

const checkRow = (c) => el('button', { class: 'row', onclick: () => checkSheet(c) },
  el('span', { class: 'l' }, el('b', {}, c.payee), el('small', {}, fa(formatJalali(c.due_date)), c.check_number ? ' • ' + fa(c.check_number) : '')),
  el('span', { style: 'text-align:left' }, el('b', {}, mil(c.amount)), el('span', { class: 'chip ' + c.status }, STATUS_FA[c.status])));

// ---------- صفحه‌ها ----------
const screens = {
  async dashboard() {
    const d = await api('dashboard');
    const nodes = [];
    nodes.push(el('div', { class: 'banner ' + d.status }, 'وضعیت نقدینگی: ' + colorName[d.status],
      d.forecast_ok ? null : el('small', {}, 'برای فعال‌شدن پیش‌بینی، موجودی حساب را از تقویم ثبت کنید (روی یک روز بزنید ← ثبت موجودی).')));
    nodes.push(el('div', { class: 'actions' },
      el('button', { class: 'btn primary', onclick: () => checkSheet() }, 'ثبت چک'),
      el('button', { class: 'btn', onclick: () => salesSheet() }, 'ثبت فروش امروز')));    // ثبت موجودی از تقویم (روی هر روز) انجام می‌شود
    const lim = (o) => (o.limit != null ? `سقف: ${mil(o.limit)}` : 'سقف تعیین نشده');
    const bt = d.balance_today;
    const balanceValue = bt ? mil(bt.amount) : '—';
    const balanceSub = !bt ? 'ثبت نشده'
      : bt.source === 'anchor'
        ? 'تاریخ ' + fa(formatJalali(bt.date)) + (bt.estimated ? ' · تخمینی' : '')
        : 'پیش‌بینی امروز' + (bt.estimated ? ' · تخمینی' : '');
    nodes.push(el('div', { class: 'grid' },
      stat('موجودی فعلی', balanceValue, balanceSub),
      stat('میانگین فروش روزانه', mil(d.average_daily_sales), d.average_records != null ? `از ${fa(d.average_records)} روز کاری` : ''),
      stat('چک‌های ۷ روز آینده', mil(d.checks_next7.total), fa(d.checks_next7.count) + ' چک'),
      stat('چک‌های این ماه', mil(d.checks_this_month.total), lim(d.checks_this_month)),
      stat('چک‌های ماه آینده', mil(d.checks_next_month.total), lim(d.checks_next_month)),
      stat('کل تعهدات چکی آینده', mil(d.future_obligations), '')));
    if (d.alerts.length) nodes.push(el('h2', {}, 'هشدارها'), ...d.alerts.map((a) => el('div', { class: 'alert ' + a.level }, a.text)));
    return nodes;
  },

  async calendar() {
    const t = isoToJalali(todayIso());
    const c = (state.cal ||= { jy: t.jy, jm: t.jm });
    const d = await api('calendar', { jy: c.jy, jm: c.jm });
    const step = (n) => { c.jm += n; if (c.jm > 12) { c.jm = 1; c.jy++; } if (c.jm < 1) { c.jm = 12; c.jy--; } refresh(); };
    const wd = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
    const cells = [...wd.map((w) => el('div', { class: 'wd' }, w))];
    for (let i = 0; i < d.first_weekday_saturday_index; i++) cells.push(el('div', { class: 'cell empty' }));
    const today = todayIso();
    for (const day of d.days) {
      const off = !day.is_bank_day || (day.holiday && !day.holiday.is_working_day);
      const tags = [];
      if (day.checks_count) tags.push(fa(day.checks_count) + ' چک');
      if (day.recurring_count) tags.push(...day.recurring.map((r) => r.label));
      const dayTotal = (day.checks_total || 0) + (day.recurring_total || 0);
      cells.push(el('button', {
        class: `cell ${day.status || ''} ${off ? 'off' : ''} ${day.date === today ? 'today' : ''}`,
        'aria-label': `${fa(day.jd)} ${JALALI_MONTHS[c.jm - 1]}، ${fa(day.checks_count)} چک` + (day.recurring_count ? '، ' + day.recurring.map((r) => r.label).join('، ') : ''),
        onclick: () => daySheet(day),
      }, el('span', { class: 'd' }, fa(day.jd)),
      tags.length ? el('small', {}, tags.join(' · '), el('br'), short(dayTotal) + (dayTotal >= 1e6 ? 'م' : '')) : null));
    }
    return [
      el('div', { class: 'monthbar' },
        el('button', { class: 'btn', 'aria-label': 'ماه بعد', onclick: () => step(1) }, '›'),
        el('strong', {}, `${JALALI_MONTHS[c.jm - 1]} ${fa(c.jy)}`),
        el('button', { class: 'btn', 'aria-label': 'ماه قبل', onclick: () => step(-1) }, '‹')),
      el('div', { class: 'cal' }, cells),
      el('div', { class: 'legend' }, el('span', {}, '■ سبز: مناسب'), el('span', {}, '■ زرد: نزدیک محدودیت'), el('span', {}, '■ قرمز: کسری'), el('span', {}, 'م = میلیون تومان')),
      el('div', { class: 'stat', style: 'margin-top:12px' }, el('span', {}, 'جمع تعهدات این ماه'), el('strong', {}, mil(d.month_total)),
        el('em', {}, d.limit != null ? 'سقف: ' + mil(d.limit) : 'سقف تعیین نشده')),
      d.forecast_ok ? null : el('div', { class: 'alert info', style: 'margin-top:10px' }, 'رنگ روزها بعد از ثبت موجودی حساب نمایش داده می‌شود.'),
    ];
  },

  async checks() {
    const t = isoToJalali(todayIso());
    const f = (state.chk ||= { jy: t.jy, jm: t.jm, status: '', q: '' });
    const r = await api('checks.list', { jy: f.jy, jm: f.jm, status: f.status || undefined, q: f.q || undefined });
    const step = (n) => { f.jm += n; if (f.jm > 12) { f.jm = 1; f.jy++; } if (f.jm < 1) { f.jm = 12; f.jy--; } refresh(); };
    const status = el('select', { 'aria-label': 'وضعیت', onchange: (e) => { f.status = e.target.value; refresh(); } },
      el('option', { value: '' }, 'همهٔ وضعیت‌ها'), ...Object.entries(STATUS_FA).map(([k, v]) => el('option', { value: k, selected: f.status === k }, v)));
    const q = el('input', { type: 'search', placeholder: 'جست‌وجوی گیرنده', value: f.q, 'aria-label': 'جست‌وجو' });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { f.q = q.value.trim(); refresh(); } });
    return [
      el('div', { class: 'monthbar' },
        el('button', { class: 'btn', 'aria-label': 'ماه بعد', onclick: () => step(1) }, '›'),
        el('strong', {}, `${JALALI_MONTHS[f.jm - 1]} ${fa(f.jy)}`),
        el('button', { class: 'btn', 'aria-label': 'ماه قبل', onclick: () => step(-1) }, '‹')),
      el('div', { class: 'stat', style: 'margin-bottom:10px' }, el('span', {}, `جمع ${fa(r.count)} چک`), el('strong', {}, mil(r.total))),
      el('div', { class: 'filters' }, status, q),
      r.checks.length ? r.checks.map(checkRow) : el('p', { class: 'empty' }, 'چکی برای این ماه ثبت نشده است.'),
      el('button', { class: 'btn primary fab', onclick: () => checkSheet() }, '+ ثبت چک'),
    ];
  },

  async sales() {
    const METHODS = [['', 'همه روش‌ها'], ['cash', 'نقدی'], ['card_reader', 'کارت‌خوان'], ['card_to_card', 'کارت‌به‌کارت'], ['other', 'سایر']];
    const MNAME = Object.fromEntries(METHODS);
    const ui = salesUi;
    const from = dateInput(ui.from), to = dateInput(ui.to), day = dateInput(ui.day);
    const method = el('select', { 'aria-label': 'روش پرداخت' }, METHODS.map(([v, n]) => el('option', { value: v, selected: v === ui.method }, n)));
    const list = el('div', {});
    const modeBtn = (m, t) => el('button', { class: 'btn' + (ui.mode === m ? ' primary' : ''), onclick: () => { ui.mode = m; refresh(); } }, t);
    const detail = (x) => sheet('جزئیات فروش ' + fa(formatJalali(x.date)), (s) => {
      const rows = x.source === 'report' && x.cash != null
        ? METHODS.slice(1).map(([k, n]) => el('div', { class: 'stat' }, el('span', {}, n), el('strong', {}, mil(x[k] || 0))))
        : [el('p', { class: 'hint' }, 'این روز با ثبت دستی وارد شده و تفکیک روش پرداخت ندارد.')];
      s.append(el('div', { class: 'stat' }, el('span', {}, 'مجموع فروش'), el('strong', {}, mil(x.total))), ...rows,
        el('p', { class: 'hint' }, x.source === 'report' ? 'منبع: گزارش شبانهٔ مسئول شیفت' : 'منبع: ثبت دستی'),
        el('button', { class: 'btn', style: 'width:100%;margin-top:8px', onclick: () => { if (x.source === 'report' && !confirm('ثبت دستی، تفکیک روش پرداخت این روز را پاک می‌کند. ادامه می‌دهید؟')) return; salesSheet(x.date, x.total, true); } }, 'ویرایش دستی'));
    });
    const render = (r, f0, t0) => {
      const days = r.days.slice().reverse(), m = ui.method;
      const sumRow = [['total', 'مجموع فروش'], ['cash', 'نقدی'], ['card_reader', 'کارت‌خوان'], ['card_to_card', 'کارت‌به‌کارت'], ['other', 'سایر']]
        .filter(([k]) => !m || k === 'total' || k === m).map(([k, n]) => el('div', { class: 'stat' }, el('span', {}, n), el('strong', {}, mil(r.sums[k]))));
      const span = Math.round((Date.parse(t0) - Date.parse(f0)) / 864e5) + 1 || days.length;
      list.replaceChildren(
        el('div', { class: 'card' }, el('b', {}, `جمع فروش ${fa(days.length)} روز از ${fa(Math.max(span, days.length))} روز بازه`), ...sumRow,
          r.unclassified ? el('small', { class: 'hint' }, `${fa(r.unclassified)} روز با ثبت دستی تفکیک ندارد` + (m ? ' و در فیلتر روش پرداخت نمی‌آید.' : '.')) : null),
        ...(days.length ? days.map((x) => el('button', { class: 'row', onclick: () => detail(x) },
          el('span', { class: 'l' }, el('b', {}, fa(formatJalali(x.date))),
            x.source === 'report' && x.cash != null ? el('small', {}, `نقدی ${short(x.cash)} · کارت‌خوان ${short(x.card_reader)} · کارت‌به‌کارت ${short(x.card_to_card)}`) : el('small', {}, 'ثبت دستی')),
          el('b', {}, mil(m ? x[m] || 0 : x.total)))) : [el('p', { class: 'empty' }, 'فروشی در این بازه یا با این فیلتر ثبت نشده است.')]));
    };
    const run = async () => {
      let f, t;
      if (ui.mode === 'day') { f = t = day.get(); if (!f) return toast('تاریخ نامعتبر است.'); ui.day = f; }
      else { f = from.get(); t = to.get(); if (!f || !t) return toast('تاریخ شروع و پایان را درست وارد کنید.'); if (f > t) return toast('تاریخ شروع بعد از پایان است.'); ui.from = f; ui.to = t; }
      ui.method = method.value;
      render(await api('sales.range', { from: f, to: t, method: ui.method || null }), f, t);
    };
    const go = el('button', { class: 'btn primary', style: 'width:100%;margin-top:10px' }, 'نمایش');
    go.addEventListener('click', guard(go, run));
    const nodes = [
      el('div', { class: 'actions' }, el('button', { class: 'btn primary', onclick: () => salesSheet() }, 'ثبت فروش')),
      el('div', { class: 'card' }, el('div', { class: 'filters' }, modeBtn('range', 'بازه'), modeBtn('day', 'یک روز')),
        ui.mode === 'day' ? field('تاریخ', day.input, day.hint) : [field('از تاریخ', from.input, from.hint), field('تا تاریخ', to.input, to.hint)],
        field('روش پرداخت', method), go),
      el('p', { class: 'hint' }, 'روزهای کاری که فروش ثبت نشده، صفر حساب نمی‌شوند؛ از میانگین استفاده می‌شود. فروش هر روز با ارسال گزارش شبانه خودکار ثبت می‌شود.'),
      list,
    ];
    await run();
    return nodes;
  },

  async forecast() {
    const r = await api('forecast');
    if (!r.ok) return el('p', { class: 'empty' }, 'برای پیش‌بینی، موجودی فعلی و درصد واریزی را وارد کنید (داشبورد و تنظیمات).');
    const n = [];
    if (r.is_estimate) n.push(el('div', { class: 'alert yellow' }, 'داده‌های فروش ناقص است؛ این پیش‌بینی تخمینی است، نه قطعی.'));
    if (r.firstNegative) n.push(el('div', { class: 'alert red' }, `اولین روز کسری: ${fa(formatJalali(r.firstNegative.date))}؛ کسری ${mil(r.firstNegative.shortfall)}`));
    n.push(el('div', { class: 'stat', style: 'margin-bottom:10px' }, el('span', {}, 'میانگین فروش روزانه'), el('strong', {}, mil(r.avg.value))));
    for (const x of r.days) {
      n.push(el('div', { class: 'row', style: 'cursor:default;display:block' },
        el('div', { style: 'display:flex;justify-content:space-between' },
          el('b', {}, WEEKDAYS_FA[new Date(x.date + 'T00:00:00Z').getUTCDay()] + ' ' + fa(formatJalali(x.date))),
          el('b', { style: `color:var(--${x.status === 'green' ? 'ok' : x.status === 'yellow' ? 'warn' : 'bad'})` }, mil(x.closing))),
        el('small', {}, `ورودی ${mil(x.inflow)} • خروجی ${mil(x.outflow)}`, x.salesSource === 'actual' ? ' • فروش واقعی' : '',
          x.recurring && x.recurring.length ? ' • ' + x.recurring.map((r) => `${r.label} ${mil(r.amount)}`).join('، ') : '')));
    }
    return n;
  },

  async settings() {
    const [{ settings: s, monthly_limit_suggest: sug }, holNodes] = await Promise.all([api('settings.get'), holidaysSection()]);
    const num = (v) => el('input', { inputmode: 'numeric', value: v == null ? '' : String(v), dir: 'ltr', style: 'text-align:right' });
    const hor = num(s.horizon_days);
    const margin = amountInput(s.safety_margin || null);
    const limit = amountInput(s.monthly_limit != null ? s.monthly_limit : sug);
    const n = (e) => { const v = normalizeDigits(e.value).trim(); return v === '' ? null : Number(v); };
    const save = el('button', { class: 'btn primary', style: 'width:100%;margin-top:16px' }, 'ذخیره تنظیمات');
    save.addEventListener('click', guard(save, async () => {
      await api('settings.save', { settings: { monthly_limit: limit.get(), safety_margin: margin.get() || 0, horizon_days: n(hor) } });
      toast('تنظیمات ذخیره شد.'); refresh();
    }));
    return [
      el('div', { class: 'card' }, el('b', {}, 'تنظیمات مالی'),
        field('سقف ماهانهٔ چک (تومان؛ برای همهٔ ماه‌ها یکسان)', limit.input, limit.hint,
          el('div', { class: 'hint' }, 'عبور از سقف فقط هشدار می‌دهد و مانع ثبت نیست. خالی = بدون سقف.')),
        field('حاشیهٔ ایمنی موجودی (تومان)', margin.input, margin.hint),
        field('افق پیش‌بینی (روز)', hor),
        save),
      el('details', { class: 'card', ...cardOpen('assumptions') }, el('summary', {}, el('b', {}, 'مفروضات ثابت پیش‌بینی')),
        el('div', { class: 'fix' }, ['واریز کارت‌خوان ۱۰۰٪', 'تأخیر واریز ۱ روز', 'میانگین فروش ۲۵ روز کاری', 'قطع پاس‌شدن چک ساعت ۱۳', 'ضریب فروش روز تعطیل ۰', 'تعطیل هفتگی: جمعه'].map((t) => el('span', {}, t))),
        el('p', { class: 'hint' }, 'این مقادیر ثابت‌اند و فیلد ندارند؛ فقط روزهای تعطیل رسمی یا تعطیلی داروخانه را پایین‌تر ثبت کنید.')),
      ...recurringSection(s.recurring),
      ...holNodes,
      ...backupSection(),
    ];
  },
};

// ---------- پرداخت‌های ماهانه (اجاره و حقوق) ----------
function recurringSection(recurring) {
  const t = isoToJalali(todayIso());
  const curKey = `${t.jy}-${String(t.jm).padStart(2, '0')}`;
  const curLabel = `${JALALI_MONTHS[t.jm - 1]} ${fa(t.jy)}`;
  const rec = recurring && typeof recurring === 'object' ? recurring : {};
  const card = el('div', { class: 'card' }, el('b', {}, 'پرداخت‌های ماهانه (اجاره و حقوق)'),
    el('p', { class: 'hint' }, `تغییرات از ماه ${curLabel} اعمال می‌شود؛ ماه‌های گذشته با مبالغ قبلی حفظ می‌شوند.`));
  for (const [type, label] of [['rent', 'اجاره'], ['salary', 'حقوق']]) {
    const vers = Array.isArray(rec[type]) ? rec[type] : [];
    const cur = vers.filter((v) => v.from <= curKey).pop() || null;
    const amt = amountInput(cur ? cur.amount : null);
    const day = el('input', { inputmode: 'numeric', placeholder: '۱ تا ۳۱', value: cur ? fa(cur.day) : '', dir: 'ltr', style: 'text-align:right', 'aria-label': `روز ${label}` });
    const btn = el('button', { class: 'btn primary', style: 'width:100%;margin-top:8px' }, `ذخیرهٔ ${label}`);
    btn.addEventListener('click', guard(btn, async () => {
      if (amt.get() == null) return toast(`مبلغ ${label} را وارد کنید.`);
      const d = Number(normalizeDigits(day.value).trim());
      if (!Number.isInteger(d) || d < 1 || d > 31) return toast('روز باید عددی بین ۱ تا ۳۱ باشد.');
      await api('recurring.save', { type, amount: amt.get(), day: d });
      toast(`${label} ذخیره شد.`); refresh();
    }));
    const history = vers.length
      ? vers.slice().reverse().map((v) => {
        const [vy, vm] = v.from.split('-').map(Number);
        return el('div', { class: 'hint' }, `از ${JALALI_MONTHS[vm - 1]} ${fa(vy)} • روز ${fa(v.day)} • ${mil(v.amount)}`);
      })
      : [el('div', { class: 'hint' }, 'هنوز ثبت نشده است.')];
    card.append(el('div', { style: 'border-top:1px solid var(--line);margin-top:10px;padding-top:2px' },
      field(label, amt.input, amt.hint),
      field('روز ماه (۱ تا ۳۱)', day, el('div', { class: 'hint' }, `ماه اعمال: ${curLabel}`)),
      btn, el('div', { style: 'margin-top:8px' }, history)));
  }
  return [card];
}

// ---------- تعطیلات ----------
function holidaySheet() {
  sheet('تعطیلی دستی', (s, close) => {
    const dt = dateInput(null); const title = el('input', { placeholder: 'مثلاً تعطیلی داروخانه' });
    const kind = el('select', {}, el('option', { value: 'official' }, 'رسمی (بانک هم بسته است)'), el('option', { value: 'pharmacy' }, 'فقط داروخانه (بانک باز است)'));
    const work = el('input', { type: 'checkbox', style: 'width:auto;min-height:0' });
    const factor = el('input', { inputmode: 'numeric', placeholder: 'خالی = ضریب پیش‌فرض تعطیل', dir: 'ltr', style: 'text-align:right' });
    const btn = el('button', { class: 'btn primary', style: 'width:100%;margin-top:14px' }, 'ذخیرهٔ تعطیلی');
    btn.addEventListener('click', guard(btn, async () => {
      if (!dt.get()) return toast('تاریخ نامعتبر است.');
      const f = normalizeDigits(factor.value).trim();
      await api('holidays.save', { date: dt.get(), title: title.value, kind: kind.value, is_working_day: work.checked, sales_factor: f === '' ? null : Number(f) });
      close(); toast('ذخیره شد.'); refresh();
    }));
    s.append(field('تاریخ', dt.input, dt.hint), field('عنوان', title), field('نوع', kind),
      el('label', { style: 'display:flex;gap:6px;align-items:center' }, work, 'این روز، روز کاری است (تعطیلی را لغو می‌کند)'),
      field('ضریب فروش این روز (٪)', factor, el('div', { class: 'hint' }, 'مثلاً ۳۰ برای تعطیلی با فعالیت محدود')), btn);
  });
}

async function holidaysSection() {
  const st = (state.hol ||= { jy: isoToJalali(todayIso()).jy });
  const { holidays } = await api('holidays.list', { jy: st.jy });
  const preview = el('div');
  const showPreview = (json, pv) => {
    const kids = [el('div', { class: 'alert ' + (pv.ok ? 'green' : 'red') }, pv.ok
      ? `سال ${fa(pv.year)}: ${fa(pv.dayCount)} روز و ${fa(pv.rows.length)} تعطیلی. پیش از ذخیره، با تقویم رسمی (time.ir) مقایسه کنید.`
      : 'داده معتبر نیست و ذخیره نمی‌شود.')];
    pv.problems.slice(0, 6).forEach((p) => kids.push(el('div', { class: 'alert yellow' }, p)));
    if (pv.rows.length) kids.push(el('details', {}, el('summary', {}, 'فهرست تعطیلات'), pv.rows.map((r) => el('div', { class: 'hint' }, fa(formatJalali(r.date)) + ' — ' + r.title))));
    if (pv.ok) {
      const b = el('button', { class: 'btn primary', style: 'width:100%;margin-top:8px' }, 'ذخیرهٔ این تعطیلات');
      b.addEventListener('click', guard(b, async () => { await api('holidays.import', { json, commit: true }); toast('تعطیلات ذخیره شد.'); refresh(); }));
      kids.push(b);
    }
    preview.replaceChildren(...kids);
  };
  const fetchBtn = el('button', { class: 'btn' }, 'دریافت خودکار از سرویس');
  fetchBtn.addEventListener('click', guard(fetchBtn, async () => { const r = await api('holidays.fetch', { year: st.jy }); showPreview(r.json, r.preview); }));
  const paste = el('textarea', { rows: 3, placeholder: 'متن JSON تقویم سال را اینجا بچسبانید', dir: 'ltr' });
  const pasteBtn = el('button', { class: 'btn' }, 'بررسی متن چسبانده‌شده');
  pasteBtn.addEventListener('click', guard(pasteBtn, async () => { const r = await api('holidays.import', { json: paste.value }); showPreview(paste.value, r.preview); }));
  return [
    el('details', { class: 'card', ...cardOpen('holidays') }, el('summary', {}, el('b', {}, 'تعطیلات و روزهای کاری')),
      el('div', { class: 'monthbar' },
        el('button', { class: 'btn', 'aria-label': 'سال بعد', onclick: () => { st.jy++; refresh(); } }, '›'),
        el('strong', {}, 'سال ' + fa(st.jy)),
        el('button', { class: 'btn', 'aria-label': 'سال قبل', onclick: () => { st.jy--; refresh(); } }, '‹')),
      el('div', { class: 'actions' }, fetchBtn, el('button', { class: 'btn', onclick: holidaySheet }, '+ تعطیلی دستی')),
      el('p', { class: 'hint' }, 'اگر دریافت خودکار نشد: آدرس api.persian-calendar.ir/api/v1/calendar/get-year/سال را در مرورگر باز کنید، متن را کپی و اینجا بچسبانید.'),
      paste, pasteBtn, preview,
      holidays.length ? holidays.map((h) => el('button', { class: 'row', onclick: async () => {
        if (!confirm('این تعطیلی حذف شود؟')) return;
        try { await api('holidays.delete', { date: h.date }); toast('حذف شد.'); refresh(); } catch (e) { toast(e.message); }
      } }, el('span', { class: 'l' }, el('b', {}, h.title), el('small', {}, fa(formatJalali(h.date)), h.is_working_day ? ' • روز کاری' : '')),
      el('span', { class: 'chip registered' }, h.source === 'api' ? 'سرویس' : 'دستی'))) : el('p', { class: 'empty' }, 'تعطیلاتی برای این سال ثبت نشده است. بدون آن، فقط جمعه‌ها تعطیل حساب می‌شود.')),
  ];
}

// ---------- پشتیبان ----------
function backupSection() {
  const exp = el('button', { class: 'btn' }, 'دانلود پشتیبان');
  exp.addEventListener('click', guard(exp, async () => {
    const data = await api('backup.export');
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `cheque-backup-${todayIso()}.json` });
    document.body.append(a); a.click(); a.remove();
    toast('فایل پشتیبان دانلود شد.');
  }));
  const file = el('input', { type: 'file', accept: 'application/json,.json', 'aria-label': 'فایل پشتیبان' });
  const imp = el('button', { class: 'btn danger' }, 'بازیابی از فایل');
  imp.addEventListener('click', guard(imp, async () => {
    if (!file.files[0]) return toast('ابتدا فایل پشتیبان را انتخاب کنید.');
    let data;
    try { data = JSON.parse(await file.files[0].text()); } catch { return toast('فایل JSON معتبر نیست.'); }
    if (!confirm('همهٔ اطلاعات فعلی با محتوای این فایل جایگزین می‌شود. ادامه می‌دهید؟')) return;
    const r = await api('backup.import', { data, confirm: true });
    toast(`بازیابی شد (${fa(r.restored.checks)} چک).`); show('dashboard');
  }));
  return [
    el('h2', {}, 'پشتیبان‌گیری'),
    el('p', { class: 'hint' }, 'هفته‌ای یک بار پشتیبان بگیرید و فایل را جای امنی نگه دارید. پلن رایگان فضای ابری پشتیبان خودکار روزانه ندارد.'),
    el('div', { class: 'actions' }, exp), file, el('div', { class: 'actions' }, imp),
  ];
}

const stat = (label, value, sub) => el('div', { class: 'stat' }, el('span', {}, label), el('strong', {}, value), sub ? el('em', {}, sub) : null);

function daySheet(day) {
  sheet(`${WEEKDAYS_FA[day.weekday]} ${fa(formatJalali(day.date))}`, (s, close) => {
    if (day.holiday) s.append(el('div', { class: 'alert info' }, 'تعطیل: ' + day.holiday.title));
    else if (!day.is_bank_day) s.append(el('div', { class: 'alert info' }, 'تعطیل هفتگی (بانک بسته است)'));
    if (day.closing != null) s.append(el('div', { class: 'stat' }, el('span', {}, 'موجودی پایان روز (پیش‌بینی)'), el('strong', {}, mil(day.closing))));
    s.append(el('h2', {}, `چک‌های این روز: ${fa(day.checks_count)} • ${mil(day.checks_total)}`));
    if (day.checks.length) day.checks.forEach((c) => s.append(el('button', { class: 'row', onclick: () => { close(); checkSheet({ ...c, due_date: day.date }); } },
      el('span', { class: 'l' }, el('b', {}, c.payee)), el('span', {}, el('b', {}, mil(c.amount)), ' ', el('span', { class: 'chip ' + c.status }, STATUS_FA[c.status])))));
    else s.append(el('p', { class: 'empty' }, 'چکی ندارد.'));
    if (day.recurring && day.recurring.length) {
      s.append(el('h2', {}, `پرداخت‌های ماهانهٔ این روز: ${fa(day.recurring_count)} • ${mil(day.recurring_total)}`));
      day.recurring.forEach((r) => s.append(el('div', { class: 'row', style: 'cursor:default' },
        el('span', { class: 'l' }, el('b', {}, r.label), el('small', {}, 'پرداخت ماهانه')),
        el('span', {}, el('b', {}, mil(r.amount))))));
    }
    s.append(el('button', { class: 'btn primary', style: 'width:100%;margin-top:8px', onclick: () => { close(); checkSheet(null, day.date); } }, '+ ثبت چک برای این روز'),
      el('div', { class: 'actions' },
        el('button', { class: 'btn', onclick: () => { close(); balanceSheet(day.date); } }, 'ثبت موجودی'),
        el('button', { class: 'btn', onclick: () => { close(); salesSheet(day.date); } }, 'ثبت فروش')));
  });
}

screens.order = createOrder({ el, api, fa, mil, sheet, toast, guard, formatJalali, refresh });

// ---------- شروع ----------
async function boot() {
  renderShell();
  show('dashboard'); // اگر وارد نشده باشید، api() خودش صفحهٔ ورود را نشان می‌دهد
}
boot();
