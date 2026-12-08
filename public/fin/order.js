// بخش «سفارش»: کمبود، مازاد، جست‌وجوی زنده و آپلود فایل اکسل.
// خواندن اکسل و گروه‌بندی در مرورگر انجام می‌شود (سرور فقط نتیجهٔ فشرده را ذخیره می‌کند).
import { readXlsx } from './xlsx-lite.js';
import {
  extractInventory, buildGroups, toCompact, fromCompact, chunkCompact, classify, coverageMonths, searchGroups,
} from './inventory.js';

const PAGE = 60;
const LABEL = { low: 'کمبود', over: 'مازاد', dead: 'راکد', ok: 'متعادل' };
const mem = { groups: null, meta: null, factor: 4, checkedAt: 0 };
const ui = { q: '', seg: 'low', shown: PAGE, sortLow: 'shortage', sortOver: 'val' };

export function createOrder(h) {
  const fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter((x) => x != null && x !== false));
  const { el, api, fa, mil, sheet, toast, guard, formatJalali } = h;
  const qty = (n) => fa(Number.isInteger(n) ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '٬') : n.toFixed(1).replace('.', '٫'));
  const tomanOfRial = (r) => mil(Math.round(r / 10));

  // ----- بارگذاری (با کش در حافظه و localStorage؛ فقط وقتی فایل جدیدی آپلود شده باشد دوباره می‌گیرد) -----
  async function load(force = false) {
    if (!force && mem.groups && Date.now() - mem.checkedAt < 30000) return mem;
    const m = await api('inventory.meta');
    mem.factor = m.overstock_factor; mem.checkedAt = Date.now();
    if (!m.meta) { mem.groups = null; mem.meta = null; return mem; }
    if (mem.groups && mem.meta && mem.meta.upload_id === m.meta.upload_id) { mem.meta = m.meta; return mem; }
    let chunks = null;
    try {
      const c = JSON.parse(localStorage.getItem('inv-cache') || 'null');
      if (c && c.upload_id === m.meta.upload_id) chunks = c.chunks;
    } catch { /* کش خراب: نادیده */ }
    if (!chunks) {
      chunks = (await api('inventory.data')).chunks;
      try { localStorage.setItem('inv-cache', JSON.stringify({ upload_id: m.meta.upload_id, chunks })); } catch { /* فضا کافی نیست */ }
    }
    mem.groups = fromCompact(chunks.flatMap((t) => JSON.parse(t)));
    mem.meta = m.meta;
    return mem;
  }

  const daysAgo = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400000));
  const statusBadge = (s) => el('span', { class: 'badge ' + s }, LABEL[s]);
  const detail = (g) => {
    const cov = coverageMonths(g);
    sheet('جزئیات ژنریک', (s) => {
      s.append(
        el('p', { dir: 'auto', style: 'font-weight:700;word-break:break-word' }, g.key),
        el('div', { class: 'grid' },
          el('div', { class: 'stat' }, el('span', {}, 'موجودی'), el('strong', {}, qty(g.stock))),
          el('div', { class: 'stat' }, el('span', {}, 'فروش ۳ ماهه'), el('strong', {}, qty(g.sales))),
          el('div', { class: 'stat' }, el('span', {}, 'وضعیت'), el('strong', {}, LABEL[classify(g, mem.factor)])),
          el('div', { class: 'stat' }, el('span', {}, 'موجودی برای'), el('strong', {}, cov == null ? 'بدون فروش' : qty(Math.round(cov * 10) / 10) + ' ماه'))),
        el('h2', {}, `برندها / ردیف‌ها (${fa(g.rows.length)})`),
        ...g.rows.map((r) => el('div', { class: 'row', style: 'cursor:default;display:block' },
          el('b', { dir: 'auto', style: 'font-weight:400;word-break:break-word' }, r.n),
          el('small', {}, `موجودی ${qty(r.s)} • فروش ${qty(r.v)}`))));
    });
  };

  const rowOf = (g, extra) => {
    const st = classify(g, mem.factor), gap = st === 'low' ? ` • کمبود ${qty(g.sales - g.stock)}` : '';   // کارت کسری: موجودی، فروش و کمبود
    return el('button', { class: 'row', onclick: () => detail(g) },
      el('span', { class: 'l' }, el('b', { dir: 'auto' }, g.key), el('small', {}, `موجودی ${qty(g.stock)} • فروش ۳ ماهه ${qty(g.sales)}${gap}${extra ? ' • ' + extra : ''}`)),
      statusBadge(st));
  };

  // ----- فهرست‌ها -----
  function lists() {
    const f = mem.factor;
    const all = mem.groups;
    const low = all.filter((g) => classify(g, f) === 'low');
    const over = all.filter((g) => ['over', 'dead'].includes(classify(g, f)));
    return { low, over };
  }
  const sorters = {
    shortage: (a, b) => (b.sales - b.stock) - (a.sales - a.stock),
    ratio: (a, b) => (b.sales - b.stock) / Math.max(b.sales, 1) - (a.sales - a.stock) / Math.max(a.sales, 1),
    val: (a, b) => b.val - a.val,
    cover: (a, b) => (b.sales === 0 ? Infinity : b.stock / b.sales) - (a.sales === 0 ? Infinity : a.stock / a.sales),
    name: (a, b) => a.key.localeCompare(b.key),
  };

  function copyText(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => toast('فهرست کپی شد.'), () => toast('کپی نشد.'));
    toast('مرورگر اجازهٔ کپی نمی‌دهد.');
  }

  // ----- صفحهٔ اصلی -----
  async function screen() {
    await load();
    if (!mem.groups) return emptyState();
    const { low, over } = lists();
    const overVal = over.reduce((a, g) => a + (g.val > 0 ? g.val : 0), 0);
    const dead = over.filter((g) => g.sales === 0);
    const deadVal = dead.reduce((a, g) => a + (g.val > 0 ? g.val : 0), 0);
    const age = daysAgo(mem.meta.uploaded_at);
    const body = el('div');
    const input = el('input', { type: 'search', placeholder: 'جست‌وجوی نام دارو (ژنریک یا برند)…', value: ui.q, 'aria-label': 'جست‌وجو', autocomplete: 'off', dir: 'auto' });
    const segBtn = (id, text) => el('button', { class: 'seg-b', 'aria-pressed': String(ui.seg === id), onclick: () => { ui.seg = id; ui.shown = PAGE; update(); markSeg(); } }, text);
    const seg = el('div', { class: 'seg' }, segBtn('low', `کمبود (${fa(low.length)})`), segBtn('over', `مازاد (${fa(over.length)})`));
    const markSeg = () => seg.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(['low', 'over'][i] === ui.seg)));

    function update() {
      const q = ui.q.trim();
      if (q) { // جست‌وجوی زنده در همهٔ ژنریک‌ها
        const hits = searchGroups(mem.groups, q, 40);
        seg.style.display = 'none';
        fill(body, 
          el('p', { class: 'hint' }, hits.length ? `${fa(hits.length)} نتیجه${hits.length === 40 ? ' (۴۰ مورد اول؛ جست‌وجو را دقیق‌تر کنید)' : ''}` : 'نتیجه‌ای پیدا نشد.'),
          ...hits.map((g) => {
            const cov = coverageMonths(g);
            return rowOf(g, cov == null ? 'بدون فروش' : `کفایت ${qty(Math.round(cov * 10) / 10)} ماه`);
          }));
        return;
      }
      seg.style.display = '';
      const isLow = ui.seg === 'low';
      const list = (isLow ? low : over).slice().sort(sorters[isLow ? ui.sortLow : ui.sortOver]);
      const sortSel = el('select', { 'aria-label': 'مرتب‌سازی', onchange: (e) => { ui[isLow ? 'sortLow' : 'sortOver'] = e.target.value; ui.shown = PAGE; update(); } },
        ...(isLow ? [['shortage', 'بیشترین کمبود (تعداد)'], ['ratio', 'بیشترین نسبت کمبود'], ['name', 'نام']] : [['val', 'بیشترین ارزش خرید'], ['cover', 'بیشترین نسبت به فروش'], ['name', 'نام']])
          .map(([v, t]) => el('option', { value: v, selected: (isLow ? ui.sortLow : ui.sortOver) === v }, t)));
      const tools = el('div', { class: 'filters' }, sortSel,
        isLow ? el('button', { class: 'btn', onclick: () => copyText(list.map((g) => `${g.key} | موجودی ${g.stock} | فروش ۳ ماهه ${g.sales} | کمبود ${g.sales - g.stock}`).join('\n')) }, 'کپی فهرست کمبود') : factorBox());
      const rows = list.slice(0, ui.shown).map((g) => (isLow
        ? rowOf(g, `کمبود ${qty(g.sales - g.stock)}`)
        : rowOf(g, g.sales === 0 ? `ارزش ${tomanOfRial(g.val)}` : `${qty(Math.round((g.stock / g.sales) * 10) / 10)} برابر فروش • ارزش ${tomanOfRial(g.val)}`)));
      fill(body, 
        el('p', { class: 'hint' }, isLow
          ? 'ژنریک‌هایی که موجودی کل‌شان از فروش سه‌ماهه کمتر است.'
          : `ژنریک‌هایی که موجودی‌شان بیشتر از ${fa(mem.factor)} برابر فروش سه‌ماهه است (شامل «راکد»: موجودی دارد ولی فروش ندارد).`),
        tools, ...rows,
        list.length > ui.shown ? el('button', { class: 'btn', style: 'width:100%', onclick: () => { ui.shown += PAGE; update(); } }, `نمایش بیشتر (${fa(list.length - ui.shown)} مورد دیگر)`) : null,
        list.length ? null : el('p', { class: 'empty' }, 'موردی نیست.'));
    }

    function factorBox() {
      const f = el('input', { inputmode: 'numeric', value: String(mem.factor), 'aria-label': 'ضریب مازاد', dir: 'ltr', style: 'text-align:center;max-width:70px' });
      const b = el('button', { class: 'btn' }, 'ثبت ضریب');
      b.addEventListener('click', guard(b, async () => {
        const n = Number(String(f.value).replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
        await api('settings.save', { settings: { overstock_factor: n } });
        mem.factor = n; toast('ضریب مازاد ذخیره شد.'); h.refresh();
      }));
      return el('span', { style: 'display:flex;gap:6px;align-items:center' }, 'ضریب:', f, b);
    }

    input.addEventListener('input', () => { ui.q = input.value; ui.shown = PAGE; update(); });
    update();

    const up = el('button', { class: 'btn', onclick: () => uploadSheet() }, 'به‌روزرسانی فایل اکسل');
    return [
      el('div', { class: 'grid' },
        stat('کمبود', fa(low.length) + ' قلم', 'موجودی < فروش سه‌ماهه'),
        stat('مازاد', fa(over.length) + ' قلم', `موجودی > ${fa(mem.factor)} برابر فروش`),
        stat('ارزش خرید مازاد', tomanOfRial(overVal), 'کل موجودی اقلام مازاد'),
        stat('راکد (بدون فروش)', fa(dead.length) + ' قلم', 'ارزش: ' + tomanOfRial(deadVal))),
      el('div', { class: 'alert ' + (age > 14 ? 'yellow' : 'info'), style: 'margin-top:10px' },
        `آخرین به‌روزرسانی فایل: ${fa(formatJalali(mem.meta.uploaded_at.slice(0, 10)))} (${age === 0 ? 'امروز' : fa(age) + ' روز پیش'}) • ${fa(mem.meta.groups)} ژنریک`,
        age > 14 ? ' — فایل قدیمی است؛ پیشنهاد می‌شود به‌روز کنید.' : ''),
      el('div', { class: 'actions' }, up),
      input, seg, body,
      el('p', { class: 'hint' }, 'ارزش‌ها از ستون «ارزش انبار(خرید)» فایل گرفته شده و به‌صورت ریال فرض شده است (÷۱۰ = تومان).'),
    ];
  }

  const stat = (l, v, s) => el('div', { class: 'stat' }, el('span', {}, l), el('strong', {}, v), el('em', {}, s));

  function emptyState() {
    return [
      el('p', { class: 'empty' }, 'هنوز فایل موجودی و فروش بارگذاری نشده است.'),
      el('p', { class: 'hint' }, 'فایل اکسل باید دو شیت با نام «موجودی» (ستون‌های کالا و موجودی) و «فروش سه ماهه» (ستون‌های نام کالا و تعداد) داشته باشد.'),
      el('div', { class: 'actions' }, el('button', { class: 'btn primary', onclick: () => uploadSheet() }, 'بارگذاری فایل اکسل')),
    ];
  }

  // ----- آپلود -----
  function uploadSheet() {
    sheet('به‌روزرسانی فایل اکسل', (s, close) => {
      const file = el('input', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'aria-label': 'فایل اکسل' });
      const out = el('div'); const act = el('div');
      s.append(el('p', { class: 'hint' }, 'فایل xlsx را انتخاب کنید. خواندن روی دستگاه خودتان انجام می‌شود و فقط نتیجه ذخیره می‌شود. فایل قبلی جایگزین می‌شود.'), file, out, act);
      file.addEventListener('change', async () => {
        fill(act, ); fill(out, el('p', { class: 'hint' }, 'در حال خواندن فایل…'));
        try {
          const f = file.files[0];
          if (!f) return fill(out, );
          if (!/\.xlsx$/i.test(f.name)) throw new Error('فقط فایل با پسوند xlsx پذیرفته می‌شود.');
          if (typeof DecompressionStream === 'undefined') throw new Error('این مرورگر قدیمی است؛ از نسخهٔ جدید Chrome یا Safari استفاده کنید.');
          const x = await readXlsx(await f.arrayBuffer(), { sheets: ['موجودی', 'فروش سه ماهه'], maxCol: 12 });
          for (const n of ['موجودی', 'فروش سه ماهه']) {
            if (!x.sheets[n]) throw new Error(`شیت «${n}» در فایل نیست. شیت‌های موجود: ${x.sheetNames.join('، ')}`);
          }
          const inv = extractInventory(x.sheets['موجودی'], x.sheets['فروش سه ماهه']);
          if (!inv.stock.length) throw new Error('در شیت «موجودی» هیچ ردیفی پیدا نشد.');
          if (!inv.sales.length) throw new Error('در شیت «فروش سه ماهه» هیچ ردیفی پیدا نشد.');
          const groups = buildGroups(inv.stock, inv.sales);
          const cnt = (k) => groups.filter((g) => classify(g, mem.factor) === k).length;
          const shrink = mem.meta && groups.length < mem.meta.groups * 0.5;
          fill(out, 
            el('div', { class: 'alert green' }, `${fa(inv.stock.length)} ردیف موجودی • ${fa(inv.sales.length)} ردیف فروش • ${fa(groups.length)} ژنریک`),
            el('div', { class: 'hint' }, `با این فایل: کمبود ${fa(cnt('low'))} قلم • مازاد ${fa(cnt('over') + cnt('dead'))} قلم`),
            ...inv.warnings.map((w) => el('div', { class: 'alert yellow' }, w)),
            shrink ? el('div', { class: 'alert red' }, `تعداد ژنریک‌ها از فایل قبلی (${fa(mem.meta.groups)}) خیلی کمتر است؛ مطمئن شوید فایل درست را انتخاب کرده‌اید.`) : null);
          const go = el('button', { class: 'btn primary', style: 'width:100%;margin-top:10px' }, 'ذخیرهٔ این فایل');
          go.addEventListener('click', guard(go, async () => {
            const id = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
            const chunks = chunkCompact(toCompact(groups));
            for (let i = 0; i < chunks.length; i++) {
              fill(out, el('p', { class: 'hint' }, `در حال ذخیره… ${fa(i + 1)} از ${fa(chunks.length)}`));
              await api('inventory.chunk', { uploadId: id, idx: i, data: chunks[i] });
            }
            await api('inventory.commit', { uploadId: id, total: chunks.length, stock_rows: inv.stock.length, sales_rows: inv.sales.length, groups: groups.length });
            try { localStorage.removeItem('inv-cache'); } catch { /* ok */ }
            mem.groups = null; mem.checkedAt = 0;
            close(); toast('فایل ذخیره شد.'); h.refresh();
          }));
          fill(act, go);
        } catch (e) {
          fill(out, el('div', { class: 'alert red' }, e.message || 'خواندن فایل ناموفق بود.'));
        }
      });
    });
  }

  return screen;
}
