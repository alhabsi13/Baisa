/* Baisa — private, offline personal finance for iPhone.
   Plain JavaScript, no frameworks, no network required. */
(function () {
  'use strict';
  const APP_VERSION = '1.3.0';
  const C = self.Calc, DB = self.DB, Charts = self.Charts, I18N = self.I18N, SMS = self.SMS, STATEMENT = self.STATEMENT;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- defaults ----------
  // OMR per 1 unit. GCC rates follow the USD pegs; others are approximate — edit them or tap “Update rates online”.
  const DEFAULT_RATES = {
    USD: 0.3845, AED: 0.104697, SAR: 0.102533, QAR: 0.105632, BHD: 1.022606, KWD: 1.2504, JOD: 0.54231,
    EUR: 0.4430, GBP: 0.5100, INR: 0.004380, PKR: 0.001370, EGP: 0.007750, TRY: 0.009200, JPY: 0.002550,
    CNY: 0.053500, CHF: 0.4750, CAD: 0.2780, AUD: 0.2530, MYR: 0.0905, THB: 0.01170, IDR: 0.0000235,
    PHP: 0.006700, LKR: 0.001300, BDT: 0.003150, SGD: 0.2960, ZAR: 0.02150, MAD: 0.04150, KRW: 0.000275, SEK: 0.04050
  };
  const defaults = () => ({
    lang: null, theme: 'dark', base: 'OMR', currencies: ['OMR', 'AED', 'SAR', 'KWD', 'BHD', 'QAR', 'USD', 'EUR', 'GBP', 'INR'],
    rates: Object.assign({}, DEFAULT_RATES), ratesUpdated: null, ratesSource: 'default', weekStart: 0, warnPct: 80,
    budgetAlerts: true, billReminders: true, autoCarry: true, lockEnabled: false, pinHash: null, pinSalt: null, pinLen: 0,
    credId: null, autoLockMin: 1, lastBackup: null, currentSpace: 'personal', notified: {}, includeReceipts: true
  });
  const DEFAULT_CATS = [
    ['food', 'expense', '🍽️', '#F4A261'], ['groceries', 'expense', '🛒', '#8AC926'], ['transport', 'expense', '🚗', '#4CC9F0'],
    ['fuel', 'expense', '⛽', '#3A86FF'], ['shopping', 'expense', '🛍️', '#F72585'], ['bills', 'expense', '🧾', '#FFBE0B'],
    ['housing', 'expense', '🏠', '#9D8DF1'], ['health', 'expense', '💊', '#06D6A0'], ['education', 'expense', '🎓', '#118AB2'],
    ['entertainment', 'expense', '🎬', '#EF476F'], ['travel', 'expense', '✈️', '#00B4D8'], ['family', 'expense', '👨‍👩‍👧', '#E07A5F'],
    ['gifts', 'expense', '🎁', '#C77DFF'], ['charity', 'expense', '🤲', '#2EC4B6'], ['subs', 'expense', '🔁', '#B5838D'], ['other', 'expense', '📦', '#8D99AE'],
    ['salary', 'income', '💼', '#34C38F'], ['allowance', 'income', '💵', '#52B788'], ['freelance', 'income', '💻', '#4ECDC4'],
    ['business', 'income', '🏪', '#95D5B2'], ['investment', 'income', '📈', '#74C69D'], ['giftIn', 'income', '🎁', '#B7E4C7'],
    ['refund', 'income', '↩️', '#80ED99'], ['otherIn', 'income', '➕', '#A3B18A']
  ];
  const PALETTE = ['#E3B867', '#34C38F', '#4CC9F0', '#F72585', '#9D8DF1', '#F4A261', '#06D6A0', '#EF476F', '#FFBE0B', '#3A86FF', '#C77DFF', '#8D99AE'];
  const GOAL_EMOJI = ['🎯', '🏠', '🚗', '✈️', '💍', '🎓', '💻', '📱', '🕋', '🏖️', '🛟', '👶', '💰', '🎁'];

  // ---------- state ----------
  const S = {
    settings: defaults(), spaces: [], space: null, categories: [], catMap: new Map(), txs: [], budgets: [], goals: [], goalEntries: [], recurring: [],
    tab: 'home',
    ui: { month: C.monthKey(C.today()), period: 'month', txSeg: 'history', bMonth: C.monthKey(C.today()),
      tx: { q: '', type: 'all', cat: 'all', period: 'all', from: '', to: '', limit: 150 } },
    locked: false
  };
  let F = {}; // current form state

  // ---------- i18n & formatting ----------
  const dict = () => I18N[S.settings.lang || 'en'] || I18N.en;
  function t(key, vars) {
    let s = dict()[key];
    if (s == null) s = I18N.en[key];
    if (s == null) s = key;
    if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }
  const locale = () => (S.settings.lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB');
  const fmtCache = {};
  function money(v, cur, short) {
    cur = cur || S.settings.base;
    const d = C.decimalsFor(cur);
    const big = short && Math.abs(v) >= 1000;
    const key = locale() + cur + (big ? 's' : '');
    if (!fmtCache[key]) {
      try { fmtCache[key] = new Intl.NumberFormat(locale(), { style: 'currency', currency: cur, minimumFractionDigits: big ? 0 : d, maximumFractionDigits: big ? 0 : d }); }
      catch (e) { fmtCache[key] = { format: (n) => cur + ' ' + Number(n).toFixed(d) }; }
    }
    return fmtCache[key].format(Number(v) || 0);
  }
  const moneyH = (v, cur, short) => `<bdi>${esc(money(v, cur, short))}</bdi>`;
  const signed = (tx) => `<bdi class="amt ${tx.type}">${tx.type === 'expense' ? '−' : '+'}${esc(money(Math.abs(tx.baseAmount)))}</bdi>`;
  const num = (v, d) => new Intl.NumberFormat(locale(), { maximumFractionDigits: d == null ? 0 : d }).format(v);
  const pct = (v, d) => (v == null || !isFinite(v) ? '—' : num(v * 100, d || 0) + '%');
  const dfmt = (s, o) => new Intl.DateTimeFormat(locale(), o).format(C.parseDate(s));
  const monthLabel = (mk, short) => dfmt(mk + '-01', short ? { month: 'short' } : { month: 'long', year: 'numeric' });
  function dayLabel(s) {
    const td = C.today();
    if (s === td) return t('today');
    if (s === C.addDays(td, -1)) return S.settings.lang === 'ar' ? 'أمس' : 'Yesterday';
    return dfmt(s, { weekday: 'long', day: 'numeric', month: 'short', year: s.slice(0, 4) === td.slice(0, 4) ? undefined : 'numeric' });
  }
  function dueLabel(n) {
    if (n < 0) return t('overdue');
    if (n === 0) return t('dueToday');
    if (n === 1) return t('tomorrow');
    return t('inDays', { n: num(n) });
  }
  const catLabel = (c) => (!c ? t('other') : c.key ? (dict().cat[c.key] || I18N.en.cat[c.key] || c.name) : c.name);
  const catOf = (id) => S.catMap.get(id);
  const freqLabel = (f) => t(f);

  // ---------- icons ----------
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    pie: '<path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 3.4A9 9 0 0 1 20.6 9H15z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 6 6 6-6 6"/>', chevD: '<path d="m6 9 6 6 6-6"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    face: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 9.5v1.5M15 9.5v1.5M12 9.5v4h-1M9 16c2 1.5 4 1.5 6 0"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
    repeat: '<path d="m17 2 3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m5 12 5 5L20 7"/>', receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>', tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
    sms: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>', shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>'
  };
  const ic = (n, cls) => `<svg class="ic ${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

  // ---------- persistence helpers ----------
  const saveSettings = () => DB.setMeta('settings', S.settings);
  async function createSpace(id, name) {
    const sp = { id, name, opening: 0, createdAt: new Date().toISOString() };
    const cats = DEFAULT_CATS.map(([key, type, icon, color], i) => ({ id: id + ':' + key, spaceId: id, key, name: I18N.en.cat[key], type, icon, color, order: i, archived: false }));
    await DB.batch([{ store: 'spaces', put: sp }, ...cats.map((c) => ({ store: 'categories', put: c }))]);
    return sp;
  }
  async function loadSpace() {
    const id = S.settings.currentSpace;
    S.space = S.spaces.find((s) => s.id === id);
    const [cats, txs, budgets, goals, entries, rec] = await Promise.all([
      DB.byIndex('categories', 'spaceId', id), DB.byIndex('transactions', 'spaceId', id), DB.byIndex('budgets', 'spaceId', id),
      DB.byIndex('goals', 'spaceId', id), DB.byIndex('goalEntries', 'spaceId', id), DB.byIndex('recurring', 'spaceId', id)]);
    S.categories = cats.sort((a, b) => (a.order || 0) - (b.order || 0));
    S.catMap = new Map(cats.map((c) => [c.id, c]));
    S.txs = txs; S.budgets = budgets; S.goals = goals; S.goalEntries = entries; S.recurring = rec;
  }
  const spaceName = (sp) => (sp ? sp.name || t('personal') : '');
  const rateOf = (cur) => C.rateFor(cur, S.settings.rates, S.settings.base);

  // ---------- UI primitives: toast, dialog, sheets ----------
  let toastTimer;
  function toast(msg, action) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="toast-btn">${esc(action.label)}</button>` : ''}`;
    el.classList.add('show');
    if (action) $('.toast-btn', el).onclick = () => { el.classList.remove('show'); action.run(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), action ? 6000 : 2600);
  }
  function dialog(o) {
    return new Promise((resolve) => {
      const w = document.createElement('div');
      w.className = 'dialog-wrap';
      w.innerHTML = `<div class="dialog" role="alertdialog"><h3>${esc(o.title || '')}</h3>${o.msg ? `<p>${esc(o.msg)}</p>` : ''}
        ${o.input ? `<input class="dlg-input" ${o.input.type ? `type="${o.input.type}"` : ''} inputmode="${o.input.mode || 'text'}" placeholder="${esc(o.input.placeholder || '')}" value="${esc(o.input.value || '')}">` : ''}
        <div class="dialog-actions ${o.choices ? 'stack' : ''}">${(o.choices || []).map((c, i) => `<button data-i="${i}" class="${c.danger ? 'danger' : ''}">${esc(c.label)}</button>`).join('')}
        ${o.cancel === false ? '' : `<button data-i="cancel">${esc(t('cancel'))}</button>`}
        ${o.choices ? '' : `<button data-i="ok" class="${o.danger ? 'danger' : 'strong'}">${esc(o.ok || t('ok'))}</button>`}</div></div>`;
      document.body.appendChild(w);
      requestAnimationFrame(() => w.classList.add('open'));
      const inp = $('.dlg-input', w);
      if (inp) setTimeout(() => inp.focus(), 50);
      const finish = (v) => { w.classList.remove('open'); setTimeout(() => w.remove(), 200); resolve(v); };
      w.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-i]'); if (!b) return;
        const i = b.dataset.i;
        if (i === 'cancel') return finish(o.input ? null : false);
        if (i === 'ok') return finish(o.input ? inp.value : true);
        finish(o.choices[Number(i)].value);
      });
    });
  }
  const confirmDelete = (title, msg) => dialog({ title, msg, ok: t('delete'), danger: true });

  const sheets = [];
  function openSheet(html, opts) {
    const o = opts || {};
    const w = document.createElement('div');
    w.className = 'sheet-wrap';
    w.innerHTML = `<div class="backdrop" data-act="closeSheet"></div><div class="sheet ${o.tall ? 'tall' : ''}" role="dialog" aria-modal="true"><div class="grabber"></div><div class="sheet-body">${html}</div></div>`;
    document.body.appendChild(w);
    sheets.push({ el: w, onClose: o.onClose });
    requestAnimationFrame(() => requestAnimationFrame(() => w.classList.add('open')));
    enableSheetDrag(w);
    return w;
  }
  function closeSheet() {
    const s = sheets.pop(); if (!s) return;
    s.el.classList.remove('open');
    setTimeout(() => s.el.remove(), 300);
    if (s.onClose) s.onClose();
  }
  const topSheet = () => (sheets.length ? sheets[sheets.length - 1].el : null);
  function setSheetBody(html) { const w = topSheet(); if (w) $('.sheet-body', w).innerHTML = html; }
  function enableSheetDrag(w) {
    const sheet = $('.sheet', w); let y0 = null, dy = 0;
    sheet.addEventListener('touchstart', (e) => {
      const body = $('.sheet-body', w);
      if (!e.target.closest('.grabber, .sheet-head') && body.scrollTop > 0) return;
      if (e.target.closest('input, textarea, select, button')) return;
      y0 = e.touches[0].clientY; dy = 0; sheet.style.transition = 'none';
    }, { passive: true });
    sheet.addEventListener('touchmove', (e) => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); sheet.style.transform = `translateY(${dy}px)`; }, { passive: true });
    sheet.addEventListener('touchend', () => {
      if (y0 == null) return; y0 = null; sheet.style.transition = ''; sheet.style.transform = '';
      if (dy > 110) closeSheet();
    });
  }
  const sheetHead = (title, saveLabel) => `<div class="sheet-head"><button type="button" class="link" data-act="closeSheet">${esc(t('cancel'))}</button><h3>${esc(title)}</h3>${saveLabel ? `<button type="submit" class="link strong">${esc(saveLabel)}</button>` : '<span class="link-ph"></span>'}</div>`;

  // ---------- file save / share ----------
  async function saveFile(blob, filename) {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return true; }
      catch (e) {
        if (e.name === 'AbortError') return false;
        // Lost the tap “gesture” while preparing the file — ask for one more tap.
        return new Promise((res) => {
          openSheet(`${sheetHead(filename)}<div class="pad center"><p class="muted">${esc(filename)}</p>
            <button class="btn primary wide" id="shareNow">${ic('download')} ${esc(t('share'))}</button></div>`);
          $('#shareNow').onclick = async () => { try { await navigator.share({ files: [file] }); res(true); } catch (er) { anchorDownload(blob, filename); res(true); } closeSheet(); };
        });
      }
    }
    anchorDownload(blob, filename);
    return true;
  }
  function anchorDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const bufToB64 = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const b64ToBuf = (b64) => { const s = atob(b64); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; };
  const b64url = (buf) => bufToB64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64url = (s) => b64ToBuf(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

  // ---------- notifications ----------
  async function notify(title, body, tag) {
    if (!('Notification' in self) || Notification.permission !== 'granted') return;
    try {
      const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
      if (reg) await reg.showNotification(title, { body, tag, icon: 'icon-192.png', badge: 'icon-192.png' });
      else new Notification(title, { body, tag });
    } catch (e) { /* ignore */ }
  }
  function onceKey(key) {
    const n = S.settings.notified || (S.settings.notified = {});
    if (n[key]) return false;
    n[key] = C.today();
    // prune keys older than 60 days
    const cutoff = C.addDays(C.today(), -60);
    for (const k in n) if (n[k] < cutoff) delete n[k];
    saveSettings();
    return true;
  }

  // ---------- derived data ----------
  const txsOfMonth = (mk) => S.txs.filter((x) => x.date.slice(0, 7) === mk);
  function spentIn(catId, mk, excludeId) {
    return C.round(S.txs.reduce((a, x) => a + (x.type === 'expense' && x.categoryId === catId && x.date.slice(0, 7) === mk && x.id !== excludeId ? x.baseAmount : 0), 0), 3);
  }
  const budgetsOf = (mk) => S.budgets.filter((b) => b.month === mk);
  function alertsNow() {
    const td = C.today(), mk = C.monthKey(td), out = [];
    if (S.settings.budgetAlerts) for (const b of budgetsOf(mk)) {
      const st = C.budgetStatus(b.limit, spentIn(b.categoryId, mk), S.settings.warnPct);
      if (st.state !== 'ok') out.push({ kind: 'budget', level: st.state, b, st, key: `b:${b.id}:${mk}:${st.state}` });
    }
    if (S.settings.billReminders) for (const u of C.upcoming(S.recurring.filter((r) => r.type === 'expense'), td, 14)) {
      const rd = u.rule.remindDays == null ? 1 : u.rule.remindDays;
      if (u.inDays <= rd && !(u.rule.autoRecord && u.inDays < 0)) out.push({ kind: 'bill', u, key: `r:${u.rule.id}:${u.date}` });
    }
    return out;
  }
  function alertText(a) {
    if (a.kind === 'budget') {
      const name = catLabel(catOf(a.b.categoryId));
      return a.level === 'over' ? t('budgetOver', { cat: name, amt: money(-a.st.remaining) }) : t('budgetWarn', { cat: name, pct: num(a.st.pct * 100) });
    }
    return `${a.u.rule.name} · ${money(a.u.rule.amount, a.u.rule.currency)} · ${dueLabel(a.u.inDays)}`;
  }
  function runSystemAlerts() { for (const a of alertsNow()) if (onceKey(a.key)) notify(a.kind === 'budget' ? t('budgets') : t('upcomingPayments'), alertText(a), a.key); }
  function checkBudgetAfterSave(tx, old) {
    if (tx.type !== 'expense' || !S.settings.budgetAlerts) return;
    const mk = tx.date.slice(0, 7);
    const b = S.budgets.find((x) => x.month === mk && x.categoryId === tx.categoryId);
    if (!b) return;
    const after = C.budgetStatus(b.limit, spentIn(b.categoryId, mk), S.settings.warnPct);
    const beforeSpent = spentIn(b.categoryId, mk, tx.id) + (old && old.type === 'expense' && old.categoryId === b.categoryId && old.date.slice(0, 7) === mk ? old.baseAmount : 0);
    const before = C.budgetStatus(b.limit, beforeSpent, S.settings.warnPct);
    const rank = { ok: 0, warn: 1, over: 2 };
    if (rank[after.state] > rank[before.state]) {
      const a = { kind: 'budget', level: after.state, b, st: after, key: `b:${b.id}:${mk}:${after.state}` };
      setTimeout(() => toast('⚠️ ' + alertText(a)), 900);
      if (onceKey(a.key)) notify(t('budgets'), alertText(a), a.key);
    }
  }

  // ---------- recurring processing ----------
  function makeTxFromRule(r, date) {
    const rate = r.currency === S.settings.base ? 1 : rateOf(r.currency);
    if (!rate) return null;
    const now = new Date().toISOString();
    return { id: DB.uid(), spaceId: r.spaceId, type: r.type, amount: r.amount, currency: r.currency, rate, baseAmount: C.round(r.amount * rate, 3),
      categoryId: r.categoryId, description: r.name, note: '', date, recurringId: r.id, receiptId: null, createdAt: now, updatedAt: now };
  }
  async function processRecurring() {
    const td = C.today(); const ops = []; const newTx = [];
    for (const r of S.recurring) {
      if (!r.active || !r.autoRecord) continue;
      const { dates, next } = C.dueDates(r, td);
      if (!dates.length) continue;
      const created = dates.map((d) => makeTxFromRule(r, d));
      if (created.some((x) => !x)) continue; // missing exchange rate — leave it due
      created.forEach((x) => { ops.push({ store: 'transactions', put: x }); newTx.push(x); });
      r.nextDate = next;
      if (r.endDate && next > r.endDate) r.active = false;
      ops.push({ store: 'recurring', put: r });
    }
    if (ops.length) { await DB.batch(ops); S.txs.push(...newTx); }
    return newTx.length;
  }
  async function autoCarryBudgets() {
    if (!S.settings.autoCarry) return;
    const mk = C.monthKey(C.today());
    if (budgetsOf(mk).length) return;
    // carry from the most recent month that has budgets (up to 12 months back)
    for (let i = 1; i <= 12; i++) {
      const src = budgetsOf(C.addMonthsKey(mk, -i));
      if (src.length) { await copyBudgets(src, mk); return; }
    }
  }
  async function copyBudgets(src, mk) {
    const have = new Set(budgetsOf(mk).map((b) => b.categoryId));
    const add = src.filter((b) => !have.has(b.categoryId)).map((b) => ({ id: DB.uid(), spaceId: S.space.id, categoryId: b.categoryId, month: mk, limit: b.limit, createdAt: new Date().toISOString() }));
    if (add.length) { await DB.putMany('budgets', add); S.budgets.push(...add); }
    return add.length;
  }

  // =====================================================================
  // VIEWS
  // =====================================================================
  const VIEWS = {};
  const header = (title, right) => `<header class="top"><h1>${esc(title)}</h1><div class="top-right">${right || ''}</div></header>`;
  const monthNav = (mk, act) => `<div class="month-nav"><button class="icon-btn" data-act="${act}" data-d="-1" aria-label="previous">${ic('chevL', 'flip')}</button>
    <span>${esc(monthLabel(mk))}</span><button class="icon-btn" data-act="${act}" data-d="1" aria-label="next">${ic('chevR', 'flip')}</button></div>`;
  const catBubble = (c, size) => `<span class="bubble ${size || ''}" style="--c:${esc((c && c.color) || '#8D99AE')}">${esc((c && c.icon) || '•')}</span>`;
  const empty = (msg, icon) => `<div class="empty">${ic(icon || 'list')}<p>${esc(msg)}</p></div>`;
  const bar = (p, state) => `<div class="bar ${state || ''}"><i style="width:${Math.max(0, Math.min(100, (p || 0) * 100)).toFixed(1)}%"></i></div>`;

  // ---------- Home ----------
  VIEWS.home = function () {
    const td = C.today(), mk = S.ui.month, cur = mk === C.monthKey(td);
    const ms = C.monthStats(S.txs, mk, td);
    const prevMk = C.addMonthsKey(mk, -1);
    const bal = C.availableBalance(S.txs, S.goalEntries, S.space.opening);
    const mtx = txsOfMonth(mk);
    // like-for-like comparison with last month (same number of days when viewing the current month)
    const el = ms.daysElapsed;
    const prevSame = C.round(S.txs.reduce((a, x) => a + (x.type === 'expense' && x.date.slice(0, 7) === prevMk && (!cur || Number(x.date.slice(8)) <= el) ? x.baseAmount : 0), 0), 3);
    const change = C.pctChange(ms.expense, prevSame);
    const breakdown = C.categoryBreakdown(mtx, 'expense');
    const biggest = mtx.filter((x) => x.type === 'expense').sort((a, b) => b.baseAmount - a.baseAmount)[0];
    let out = header(t('appName'), `<button class="chip" data-act="openSpaces">${ic('layers')} ${esc(spaceName(S.space))}</button>`);
    out += monthNav(mk, 'homeMonth');

    // backup nudge
    const lb = S.settings.lastBackup;
    if (S.txs.length > 5 && (!lb || C.daysBetween(lb.slice(0, 10), td) > 14)) out += `<button class="notice" data-act="backup">${ic('download')}<span>${esc(t('backupNudge'))}</span></button>`;

    // alerts
    if (cur) {
      const al = alertsNow();
      if (al.length) out += `<section class="card alerts">${al.slice(0, 4).map((a) => `<div class="alert-row ${a.kind === 'budget' ? a.level : 'bill'}" data-act="${a.kind === 'budget' ? 'goTab" data-tab="budgets' : 'goRecurring'}">${ic(a.kind === 'budget' ? 'alert' : 'bell')}<span>${esc(alertText(a))}</span></div>`).join('')}</section>`;
    }

    out += `<section class="card hero">
      <div class="label">${esc(t('availableBalance'))}</div>
      <div class="big ${bal < 0 ? 'neg' : ''}">${moneyH(bal)}</div>
      <div class="hero-row">
        <div><span class="dot inc"></span><small>${esc(t('income'))}</small><b>${moneyH(ms.income, null, true)}</b></div>
        <div><span class="dot exp"></span><small>${esc(t('expenses'))}</small><b>${moneyH(ms.expense, null, true)}</b></div>
        <div><span class="dot sav"></span><small>${esc(t('monthlySavings'))}</small><b class="${ms.net < 0 ? 'neg' : ''}">${moneyH(ms.net, null, true)}</b></div>
      </div></section>`;
    const ls = S.settings.lastSmsImport;
    out += `<div class="sync-row"><label class="sync-btn">${ic('sms')}<span class="grow"><b>${esc(t('syncSms'))}</b><small>${ls ? esc(t('lastSync', { when: dfmt(ls.slice(0, 10), { day: 'numeric', month: 'short' }) + ' ' + new Intl.DateTimeFormat(locale(), { hour: 'numeric', minute: '2-digit' }).format(new Date(ls)) })) : esc(t('syncHint'))}</small></span>${ic('chevR', 'flip muted')}
      <input type="file" accept=".txt,text/plain" data-chg="smsFile" hidden></label>
      <button class="sync-more" data-act="openSms" aria-label="${esc(t('importSms'))}">${ic('receipt')}</button></div>`;

    if (cur) {
      const ws = C.weekStart(td, S.settings.weekStart);
      const per = { today: [td, td], week: [ws, td], month: [C.monthStart(mk), td] };
      const [f, to] = per[S.ui.period];
      const list = S.txs.filter((x) => x.type === 'expense' && x.date >= f && x.date <= to);
      out += `<section class="card"><div class="seg small">${['today', 'week', 'month'].map((p) => `<button class="${S.ui.period === p ? 'on' : ''}" data-act="homePeriod" data-p="${p}">${esc(t(p))}</button>`).join('')}</div>
        <div class="period-row"><div><div class="label">${esc(t(p2k(S.ui.period)))}</div><div class="mid">${moneyH(C.total(list, 'expense'))}</div></div>
        <div class="muted small">${esc(t('results', { n: num(list.length) }))}</div></div></section>`;
    }

    out += `<section class="grid2">
      ${stat(t('dailyAverage'), moneyH(ms.dailyAvg), cur ? `${num(el)}/${num(ms.daysInMonth)} ${esc(t('days'))}` : '')}
      ${stat(t('projected'), moneyH(cur ? C.projectMonth(S.txs, S.recurring, mk, td, (r) => r.amount * (rateOf(r.currency) || 0)) : ms.expense, null, true), '')}
      ${stat(t('savingsRate'), pct(ms.savingsRate), moneyH(ms.net, null, true))}
      ${stat(t('vsLastMonth'), change == null ? '—' : `<span class="${change > 0 ? 'neg' : 'pos'}">${change > 0 ? '▲' : '▼'} ${pct(Math.abs(change))}</span>`, moneyH(prevSame, null, true))}
    </section>`;

    // budget utilization
    const bs = budgetsOf(mk);
    if (bs.length) {
      const lim = C.sum(bs, (b) => b.limit), sp = C.sum(bs, (b) => spentIn(b.categoryId, mk));
      const st = C.budgetStatus(lim, sp, S.settings.warnPct);
      const top = bs.map((b) => ({ b, s: C.budgetStatus(b.limit, spentIn(b.categoryId, mk), S.settings.warnPct) })).sort((a, b) => b.s.pct - a.s.pct).slice(0, 3);
      out += `<section class="card tap" data-act="goTab" data-tab="budgets"><div class="card-h"><h2>${esc(t('budgetUtilization'))}</h2><span class="muted">${pct(st.pct)}</span></div>
        ${bar(st.pct, st.state)}<div class="row-sb small muted"><span>${moneyH(sp, null, true)} / ${moneyH(lim, null, true)}</span><span>${st.remaining >= 0 ? esc(t('left', { amt: money(st.remaining, null, true) })) : esc(t('overBy', { amt: money(-st.remaining, null, true) }))}</span></div>
        <div class="mini-budgets">${top.map(({ b, s }) => `<div>${catBubble(catOf(b.categoryId), 'xs')}<span class="grow">${esc(catLabel(catOf(b.categoryId)))}</span><span class="muted small">${pct(s.pct)}</span></div>${bar(s.pct, s.state)}`).join('')}</div></section>`;
    }

    // upcoming
    const up = C.upcoming(S.recurring, td, 30).filter((u) => !(u.rule.autoRecord && u.inDays < 0)).slice(0, 5);
    out += `<section class="card"><div class="card-h"><h2>${esc(t('upcomingPayments'))}</h2><button class="link" data-act="goRecurring">${esc(t('seeAll'))}</button></div>
      ${up.length ? up.map((u) => `<div class="li compact">${catBubble(catOf(u.rule.categoryId), 'sm')}<div class="li-main"><b>${esc(u.rule.name)}</b><small class="${u.inDays < 0 ? 'neg' : ''}">${esc(dfmt(u.date, { day: 'numeric', month: 'short' }))} · ${esc(dueLabel(u.inDays))}</small></div>
      <bdi class="amt ${u.rule.type}">${u.rule.type === 'expense' ? '−' : '+'}${esc(money(u.rule.amount, u.rule.currency))}</bdi></div>`).join('') : `<p class="muted small">${esc(t('noUpcoming'))}</p>`}</section>`;

    // category donut
    out += `<section class="card"><div class="card-h"><h2>${esc(t('spendingByCategory'))}</h2></div>`;
    if (breakdown.length) {
      const top = breakdown.slice(0, 6);
      const rest = breakdown.slice(6);
      const segs = top.map((b) => ({ value: b.total, color: (catOf(b.categoryId) || {}).color || '#8D99AE', label: catLabel(catOf(b.categoryId)), pct: b.pct, b }));
      if (rest.length) segs.push({ value: C.sum(rest, (r) => r.total), color: '#5C6370', label: t('other'), pct: C.sum(rest, (r) => r.pct) });
      out += `<div class="donut-wrap">${Charts.donut(segs, { top: money(ms.expense, null, true), bottom: t('expenses') })}
        <ul class="legend">${segs.map((s) => `<li><i style="background:${s.color}"></i><span class="grow">${esc(s.label)}</span><span class="muted">${pct(s.pct)}</span></li>`).join('')}</ul></div>`;
      out += `<div class="kv"><span>${esc(t('topCategory'))}</span><b>${esc(catLabel(catOf(breakdown[0].categoryId)))} · ${moneyH(breakdown[0].total)}</b></div>`;
      if (biggest) out += `<div class="kv"><span>${esc(t('biggestExpense'))}</span><b>${esc(biggest.description || catLabel(catOf(biggest.categoryId)))} · ${moneyH(biggest.baseAmount)}</b></div>`;
    } else out += `<p class="muted small">${esc(t('noData'))}</p>`;
    out += `</section>`;

    // daily spending
    const daily = C.dailySeries(S.txs, mk);
    out += `<section class="card"><div class="card-h"><h2>${esc(t('dailySpending'))}</h2><span class="legend-inline"><i class="avg-key"></i>${esc(t('dailyAverage'))}</span></div>
      ${Charts.area(daily, daily.map((_, i) => String(i + 1)), { color: 'var(--exp)', markLast: cur ? el - 1 : daily.length - 1, avgLine: ms.dailyAvg || null })}</section>`;

    // income vs expenses (6 months)
    const series6 = C.monthlySeries(S.txs, mk, 6);
    out += `<section class="card"><div class="card-h"><h2>${esc(t('incomeVsExpenses'))}</h2><span class="legend-inline"><i style="background:var(--inc)"></i>${esc(t('income'))}<i style="background:var(--exp)"></i>${esc(t('expenses'))}</span></div>
      ${Charts.bars(series6.map((m) => ({ label: monthLabel(m.month, true), values: [m.income, m.expense] })), ['var(--inc)', 'var(--exp)'])}</section>`;

    // 12 month trend
    const series12 = C.monthlySeries(S.txs, mk, 12);
    const avg12 = C.sum(series12, (m) => m.expense) / Math.max(1, series12.filter((m) => m.expense > 0).length);
    out += `<section class="card"><div class="card-h"><h2>${esc(t('monthlyTrend'))}</h2></div>
      ${Charts.area(series12.map((m) => m.expense), series12.map((m) => monthLabel(m.month, true)), { color: 'var(--accent)', avgLine: avg12 || null })}
      <table class="hist"><thead><tr><th></th><th>${esc(t('income'))}</th><th>${esc(t('expenses'))}</th><th>${esc(t('net'))}</th></tr></thead><tbody>
      ${series6.slice().reverse().map((m) => `<tr><td>${esc(monthLabel(m.month, true))}</td><td>${moneyH(m.income, null, true)}</td><td>${moneyH(m.expense, null, true)}</td><td class="${m.income - m.expense < 0 ? 'neg' : 'pos'}">${moneyH(m.income - m.expense, null, true)}</td></tr>`).join('')}
      </tbody></table></section>`;
    return out;
  };
  const p2k = (p) => ({ today: 'spentToday', week: 'spentWeek', month: 'spentMonth' }[p]);
  const stat = (label, value, sub) => `<div class="card stat"><div class="label">${esc(label)}</div><div class="mid">${value}</div>${sub ? `<div class="muted small">${sub}</div>` : ''}</div>`;

  // ---------- Transactions ----------
  function periodRange(p) {
    const td = C.today(), mk = C.monthKey(td);
    switch (p) {
      case 'thisMonth': return [C.monthStart(mk), C.monthEnd(mk)];
      case 'lastMonth': { const m = C.addMonthsKey(mk, -1); return [C.monthStart(m), C.monthEnd(m)]; }
      case 'last3Months': return [C.monthStart(C.addMonthsKey(mk, -2)), C.monthEnd(mk)];
      case 'thisYear': return [td.slice(0, 4) + '-01-01', td.slice(0, 4) + '-12-31'];
      case 'custom': return [S.ui.tx.from || '0000-01-01', S.ui.tx.to || '9999-12-31'];
      default: return ['0000-01-01', '9999-12-31'];
    }
  }
  function filteredTxs() {
    const f = S.ui.tx, [from, to] = periodRange(f.period);
    const q = f.q.trim().toLowerCase();
    return S.txs.filter((x) => {
      if (f.type !== 'all' && x.type !== f.type) return false;
      if (f.cat !== 'all' && x.categoryId !== f.cat) return false;
      if (x.date < from || x.date > to) return false;
      if (q) {
        const hay = [x.description, x.note, x.merchant, catLabel(catOf(x.categoryId)), String(x.amount), x.currency].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (a.createdAt < b.createdAt ? 1 : -1)));
  }
  function txRow(x) {
    const c = catOf(x.categoryId);
    const sub = [x.description ? catLabel(c) : '', x.note, x.recurringId ? '↻' : '', x.source === 'sms' ? 'SMS' : x.source === 'statement' ? t('statement') : ''].filter(Boolean).join(' · ');
    return `<div class="li tap" data-act="editTx" data-id="${x.id}">${catBubble(c)}<div class="li-main"><b>${esc(x.description || catLabel(c))}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
      <div class="li-end">${signed(x)}${x.currency !== S.settings.base ? `<small><bdi>${esc(money(x.amount, x.currency))}</bdi></small>` : ''}${x.receiptId ? `<small>${ic('receipt', 'tiny')}</small>` : ''}</div></div>`;
  }
  function txListHTML() {
    if (!S.txs.length) return empty(t('noTransactions'));
    const list = filteredTxs();
    if (!list.length) return empty(t('noResults'), 'search');
    const inc = C.total(list, 'income'), exp = C.total(list, 'expense');
    let out = `<div class="sum-line"><span>${esc(t('results', { n: num(list.length) }))}</span><span><bdi class="amt income">+${esc(money(inc, null, true))}</bdi> <bdi class="amt expense">−${esc(money(exp, null, true))}</bdi></span></div>`;
    let lastDate = null, group = [];
    const flush = () => {
      if (!group.length) return;
      const dayNet = C.total(group, 'income') - C.total(group, 'expense');
      out += `<div class="day-h"><span>${esc(dayLabel(lastDate))}</span><bdi class="muted">${esc(money(dayNet))}</bdi></div><div class="card list">${group.map(txRow).join('')}</div>`;
      group = [];
    };
    for (const x of list.slice(0, S.ui.tx.limit)) { if (x.date !== lastDate) { flush(); lastDate = x.date; } group.push(x); }
    flush();
    if (list.length > S.ui.tx.limit) out += `<button class="btn ghost wide" data-act="moreTx">${esc(t('seeAll'))} (${num(list.length - S.ui.tx.limit)})</button>`;
    return out;
  }
  VIEWS.transactions = function () {
    const f = S.ui.tx;
    let out = header(t('transactions'), `<button class="chip accent-chip" data-act="openSms">${ic('sms')} ${esc(t('importSmsShort'))}</button>`);
    out += `<div class="seg">${['history', 'recurring'].map((s) => `<button class="${S.ui.txSeg === s ? 'on' : ''}" data-act="txSeg" data-s="${s}">${esc(t(s))}</button>`).join('')}</div>`;
    if (S.ui.txSeg === 'recurring') return out + recurringHTML();
    const cats = S.categories.filter((c) => f.type === 'all' || c.type === f.type);
    out += `<div class="search">${ic('search')}<input type="search" placeholder="${esc(t('search'))}" value="${esc(f.q)}" data-inp="txSearch" enterkeyhint="search"></div>
      <div class="filters">
        <div class="seg small">${['all', 'expense', 'income'].map((ty) => `<button class="${f.type === ty ? 'on' : ''}" data-act="txType2" data-t="${ty}">${esc(ty === 'all' ? t('all') : ty === 'expense' ? t('expenses') : t('income'))}</button>`).join('')}</div>
        <label class="chip select">${ic('calendar')}<select data-chg="txPeriod">${['all', 'thisMonth', 'lastMonth', 'last3Months', 'thisYear', 'custom'].map((p) => `<option value="${p}" ${f.period === p ? 'selected' : ''}>${esc(p === 'all' ? t('allTime') : t(p))}</option>`).join('')}</select></label>
        <label class="chip select">${ic('tag')}<select data-chg="txCat"><option value="all">${esc(t('category'))}: ${esc(t('all'))}</option>${cats.map((c) => `<option value="${c.id}" ${f.cat === c.id ? 'selected' : ''}>${esc(c.icon + ' ' + catLabel(c))}</option>`).join('')}</select></label>
        ${f.q || f.type !== 'all' || f.cat !== 'all' || f.period !== 'all' ? `<button class="chip" data-act="txClear">${ic('x')} ${esc(t('clear'))}</button>` : ''}
      </div>
      ${f.period === 'custom' ? `<div class="row2 pad-x"><label class="field"><span>${esc(t('from'))}</span><input type="date" value="${f.from}" data-chg="txFrom"></label><label class="field"><span>${esc(t('to'))}</span><input type="date" value="${f.to}" data-chg="txTo"></label></div>` : ''}
      <div id="txList">${txListHTML()}</div>`;
    return out;
  };
  function recurringHTML() {
    const td = C.today();
    const rs = S.recurring.slice().sort((a, b) => (a.active === b.active ? (a.nextDate < b.nextDate ? -1 : 1) : a.active ? -1 : 1));
    const exp = rs.filter((r) => r.type === 'expense'), inc = rs.filter((r) => r.type === 'income');
    const mc = (list) => C.sum(list.filter((r) => r.active), (r) => C.monthlyEquivalent((r.amount || 0) * (r.currency === S.settings.base ? 1 : rateOf(r.currency) || 0), r.frequency));
    const subsMonthly = mc(exp);
    let out = `<section class="grid2">${stat(t('monthlyCost'), moneyH(subsMonthly), `${t('yearlyCost')}: ${moneyH(subsMonthly * 12, null, true)}`)}${stat(t('recurringIncome'), moneyH(mc(inc)), esc(t('monthly')))}</section>`;
    if (!rs.length) return out + empty(t('noRecurring'), 'repeat') + `<button class="btn primary wide" data-act="addRecurring">${ic('plus')} ${esc(t('addRecurring'))}</button>`;
    const row = (r) => {
      const n = C.daysBetween(td, r.nextDate);
      const c = catOf(r.categoryId);
      return `<div class="li tap ${r.active ? '' : 'dim'}" data-act="editRecurring" data-id="${r.id}">${catBubble(c)}
        <div class="li-main"><b>${esc(r.name)}</b><small>${esc(freqLabel(r.frequency))} · ${r.active ? `<span class="${n < 0 ? 'neg' : ''}">${esc(dfmt(r.nextDate, { day: 'numeric', month: 'short' }))} (${esc(dueLabel(n))})</span>` : esc(t('paused'))}${r.autoRecord ? ' · ↻' : ''}</small></div>
        <div class="li-end"><bdi class="amt ${r.type}">${esc(money(r.amount, r.currency))}</bdi>
        ${r.active && !r.autoRecord && n <= 3 ? `<button class="mini-btn" data-act="markPaid" data-id="${r.id}">${esc(r.type === 'income' ? t('markReceived') : t('markPaid'))}</button>` : ''}</div></div>`;
    };
    if (exp.length) out += `<div class="day-h"><span>${esc(t('subscriptions'))} & ${esc(t('expenses'))}</span></div><div class="card list">${exp.map(row).join('')}</div>`;
    if (inc.length) out += `<div class="day-h"><span>${esc(t('recurringIncome'))}</span></div><div class="card list">${inc.map(row).join('')}</div>`;
    if (exp.some((r) => r.active)) out += `<button class="btn ghost wide" data-act="exportICS">${ic('calendar')} ${esc(t('exportCalendar'))}</button><p class="hint">${esc(t('exportCalendarHint'))}</p>`;
    return out;
  }

  // ---------- Budgets ----------
  VIEWS.budgets = function () {
    const mk = S.ui.bMonth, td = C.today();
    const bs = budgetsOf(mk).map((b) => ({ b, c: catOf(b.categoryId), spent: spentIn(b.categoryId, mk) }))
      .map((x) => Object.assign(x, { st: C.budgetStatus(x.b.limit, x.spent, S.settings.warnPct) })).sort((a, b) => b.st.pct - a.st.pct);
    const ms = C.monthStats(S.txs, mk, td);
    const allocated = C.round(C.sum(bs, (x) => x.b.limit), 3);
    const unalloc = C.round(ms.income - allocated, 3);
    const budgetedCats = new Set(bs.map((x) => x.b.categoryId));
    const unbudgeted = C.round(C.sum(txsOfMonth(mk).filter((x) => x.type === 'expense' && !budgetedCats.has(x.categoryId)), (x) => x.baseAmount), 3);
    const isCur = mk === C.monthKey(td);
    const daysLeft = isCur ? ms.daysInMonth - ms.daysElapsed + 1 : 0;
    let out = header(t('budgets')) + monthNav(mk, 'bMonth');
    out += `<section class="card"><div class="alloc">
      <div><small>${esc(t('income'))}</small><b>${moneyH(ms.income, null, true)}</b></div>
      <div><small>${esc(t('allocated'))}</small><b>${moneyH(allocated, null, true)}</b></div>
      <div><small>${esc(unalloc < 0 ? t('overAllocated') : t('unallocated'))}</small><b class="${unalloc < 0 ? 'neg' : 'pos'}">${moneyH(Math.abs(unalloc), null, true)}</b></div></div>
      ${bar(ms.income > 0 ? allocated / ms.income : allocated > 0 ? 1 : 0, unalloc < 0 ? 'over' : '')}
      <p class="hint">${esc(t('allocationHint'))}</p></section>`;
    if (bs.length) {
      const spentAll = C.sum(bs, (x) => x.spent);
      const st = C.budgetStatus(allocated, spentAll, S.settings.warnPct);
      out += `<section class="card"><div class="card-h"><h2>${esc(t('totalBudget'))}</h2><span class="muted">${pct(st.pct)}</span></div>${bar(st.pct, st.state)}
        <div class="row-sb small muted"><span>${esc(t('spent'))}: ${moneyH(spentAll, null, true)}</span><span>${st.remaining >= 0 ? esc(t('left', { amt: money(st.remaining, null, true) })) : esc(t('overBy', { amt: money(-st.remaining, null, true) }))}</span></div></section>`;
      out += `<div class="card list">${bs.map(({ b, c, spent, st }) => `<div class="li tap budget" data-act="editBudget" data-id="${b.id}">
        ${catBubble(c)}<div class="li-main"><div class="row-sb"><b>${esc(catLabel(c))}</b><span class="small nowrap"><bdi>${esc(num(spent, 3))}</bdi> <span class="muted">/ <bdi>${esc(num(b.limit, 3))}</bdi></span></span></div>
        ${bar(st.pct, st.state)}<div class="row-sb small"><span class="${st.state === 'over' ? 'neg' : 'muted'}">${st.remaining >= 0 ? esc(t('left', { amt: money(st.remaining) })) : esc(t('overBy', { amt: money(-st.remaining) }))}</span>
        <span class="muted">${isCur && st.remaining > 0 && daysLeft > 0 ? `≈ <bdi>${esc(money(st.remaining / daysLeft))}</bdi>${esc(t('perDay'))}` : pct(st.pct)}</span></div></div></div>`).join('')}</div>`;
      if (unbudgeted > 0) out += `<div class="kv card"><span>${esc(t('unbudgeted'))}</span><b>${moneyH(unbudgeted)}</b></div>`;
    } else {
      out += empty(t('noBudgets'), 'pie');
    }
    const prevHas = budgetsOf(C.addMonthsKey(mk, -1)).length;
    if (prevHas) out += `<button class="btn ghost wide" data-act="copyBudgets">${ic('repeat')} ${esc(t('copyLastMonth'))}</button>`;
    out += `<button class="btn primary wide" data-act="addBudget">${ic('plus')} ${esc(t('addBudget'))}</button>`;
    return out;
  };

  // ---------- Savings ----------
  VIEWS.savings = function () {
    const td = C.today();
    const goals = S.goals.slice().sort((a, b) => (a.archived === b.archived ? (a.createdAt < b.createdAt ? -1 : 1) : a.archived ? 1 : -1));
    const totalSaved = C.round(C.sum(S.goalEntries, (e) => e.amount), 3);
    const totalTarget = C.sum(goals.filter((g) => !g.archived), (g) => g.target);
    let out = header(t('savings'));
    out += `<section class="card hero"><div class="label">${esc(t('totalSaved'))}</div><div class="big">${moneyH(totalSaved)}</div>
      ${totalTarget ? `${bar(totalSaved / totalTarget, '')}<div class="muted small">${esc(t('ofTarget', { amt: money(totalTarget) }))}</div>` : ''}
      <p class="hint">${esc(t('savingsFromBalance'))}</p></section>`;
    if (!goals.length) return out + empty(t('noGoals'), 'target') + `<button class="btn primary wide" data-act="addGoal">${ic('plus')} ${esc(t('addGoal'))}</button>`;
    out += `<div class="goal-grid">${goals.map((g) => {
      const s = C.goalStats(g, S.goalEntries, td);
      return `<div class="card goal tap ${g.archived ? 'dim' : ''}" data-act="openGoal" data-id="${g.id}">
        <div class="goal-ring">${Charts.ring(s.pct, g.color || 'var(--accent)', 64)}<span>${esc(g.icon || '🎯')}</span></div>
        <div class="goal-main"><b>${esc(g.name)}</b><div class="small"><bdi>${esc(money(s.saved))}</bdi> <span class="muted">${esc(t('ofTarget', { amt: money(g.target) }))}</span></div>
        <div class="small ${s.done ? 'pos' : 'muted'}">${s.done ? esc(t('goalDone')) : `${pct(s.pct)} · ${g.deadline ? (s.daysLeft >= 0 ? esc(t('daysLeft', { n: num(s.daysLeft) })) : esc(t('pastDeadline'))) : esc(t('remaining')) + ' ' + esc(money(s.remaining, null, true))}`}</div>
        ${!s.done && s.perMonthNeeded ? `<div class="small accent">${esc(t('needPerMonth', { amt: money(s.perMonthNeeded) }))}</div>` : ''}</div></div>`;
    }).join('')}</div>`;
    out += `<button class="btn primary wide" data-act="addGoal">${ic('plus')} ${esc(t('addGoal'))}</button>`;
    return out;
  };

  // ---------- Settings ----------
  VIEWS.settings = function () {
    const s = S.settings;
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
    const row = (icon, label, control, sub) => `<div class="set-row">${ic(icon)}<div class="grow"><span>${esc(label)}</span>${sub ? `<small>${sub}</small>` : ''}</div>${control || ''}</div>`;
    const sel = (chg, options) => `<label class="select-inline"><select data-chg="${chg}">${options}</select>${ic('chevD')}</label>`;
    const tog = (chg, on) => `<label class="switch"><input type="checkbox" data-chg="${chg}" ${on ? 'checked' : ''}><i></i></label>`;
    const notif = !('Notification' in self) ? t('notifUnsupported') : Notification.permission === 'granted' ? t('notifGranted') : Notification.permission === 'denied' ? t('notifDenied') : '';
    const webauthn = !!(self.PublicKeyCredential && navigator.credentials);
    let out = header(t('settings'));
    out += `<h4 class="sec">${esc(t('general'))}</h4><div class="card list">
      ${row('globe', t('language'), sel('lang', opt('en', 'English', s.lang) + opt('ar', 'العربية', s.lang)))}
      ${row('layers', t('theme'), sel('theme', opt('dark', t('dark'), s.theme) + opt('light', t('light'), s.theme) + opt('system', t('system'), s.theme)))}
      ${row('calendar', t('weekStartsOn'), sel('weekStart', opt(6, t('saturday'), s.weekStart) + opt(0, t('sunday'), s.weekStart) + opt(1, t('monday'), s.weekStart)))}
      <div class="set-row tap" data-act="editOpening">${ic('download')}<div class="grow"><span>${esc(t('openingBalance'))}</span><small>${esc(t('openingBalanceHint'))}</small></div><bdi class="muted">${esc(money(S.space.opening || 0))}</bdi></div>
      <div class="set-row tap" data-act="openSpaces">${ic('layers')}<div class="grow"><span>${esc(t('spaces'))}</span><small>${esc(spaceName(S.space))}</small></div>${ic('chevR', 'flip muted')}</div>
      <div class="set-row tap" data-act="openCategories">${ic('tag')}<div class="grow"><span>${esc(t('manageCategories'))}</span></div>${ic('chevR', 'flip muted')}</div></div>`;

    out += `<h4 class="sec">${esc(t('currencies'))}</h4><div class="card list">
      ${row('swap', t('baseCurrency'), `<b>OMR</b>`)}
      ${s.currencies.filter((c) => c !== s.base).map((c) => `<div class="set-row rate"><span class="cur-code">${esc(c)}</span><div class="grow"><small>${esc(t('rateHint', { cur: c }))}</small></div>
        <input class="rate-input" inputmode="decimal" value="${esc(s.rates[c] != null ? s.rates[c] : '')}" data-chg="rate" data-cur="${c}" aria-label="${c} rate">
        <button class="icon-btn muted" data-act="rmCur" data-cur="${c}" aria-label="remove">${ic('x')}</button></div>`).join('')}
      <div class="set-row">${ic('plus')}<label class="grow select-full"><select data-chg="addCur"><option value="">${esc(t('addCurrency'))}…</option>${Object.keys(I18N.CURRENCY_NAMES).filter((c) => !s.currencies.includes(c)).map((c) => `<option value="${c}">${c} — ${esc(I18N.CURRENCY_NAMES[c][s.lang === 'ar' ? 1 : 0])}</option>`).join('')}</select></label></div>
      <div class="set-row tap" data-act="updateRates">${ic('repeat')}<div class="grow"><span>${esc(t('updateRates'))}</span><small>${s.ratesUpdated ? esc(t('lastUpdated', { date: dfmt(s.ratesUpdated.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }) })) + ' · ' + esc(s.ratesSource) : esc(t('manual'))}</small></div></div></div>`;

    out += `<h4 class="sec">${esc(t('security'))}</h4><div class="card list">
      ${row('lock', t('appLock'), tog('lock', s.lockEnabled))}
      ${s.lockEnabled ? `<div class="set-row tap" data-act="changePin">${ic('lock')}<div class="grow"><span>${esc(t('changePin'))}</span></div>${ic('chevR', 'flip muted')}</div>
      ${row('face', t('faceId'), webauthn ? tog('faceid', !!s.credId) : '', webauthn ? '' : esc(t('faceIdUnsupported')))}
      ${row('shield', t('autoLock'), sel('autoLock', [0, 1, 5, 15].map((m) => opt(m, m ? t('minutes', { n: m }) : t('immediately'), s.autoLockMin)).join('')))}` : ''}</div>`;

    out += `<h4 class="sec">${esc(t('notifications'))}</h4><div class="card list">
      ${'Notification' in self && Notification.permission === 'default' ? `<div class="set-row tap" data-act="askNotif">${ic('bell')}<div class="grow"><span>${esc(t('enableNotifications'))}</span></div>${ic('chevR', 'flip muted')}</div>` : row('bell', t('notifications'), '', esc(notif))}
      ${row('pie', t('budgetAlerts'), tog('budgetAlerts', s.budgetAlerts))}
      ${row('alert', t('warnAt'), sel('warnPct', [50, 70, 80, 90, 100].map((p) => opt(p, p + '%', s.warnPct)).join('')))}
      ${row('calendar', t('billReminders'), tog('billReminders', s.billReminders))}
      ${row('repeat', t('autoCarry'), tog('autoCarry', s.autoCarry))}</div>`;

    out += `<h4 class="sec">${esc(t('data'))}</h4><div class="card list">
      <div class="set-row tap" data-act="backup">${ic('download')}<div class="grow"><span>${esc(t('backupNow'))}</span><small>${s.lastBackup ? esc(t('lastBackup', { date: dfmt(s.lastBackup.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }) })) : esc(t('neverBackedUp'))}</small></div></div>
      ${row('camera', t('includeReceipts'), tog('includeReceipts', s.includeReceipts))}
      <label class="set-row tap">${ic('upload')}<div class="grow"><span>${esc(t('restore'))}</span></div><input type="file" accept="application/json,.json" data-chg="restoreFile" hidden></label>
      <div class="set-row tap" data-act="openSms">${ic('sms')}<div class="grow"><span>${esc(t('importSms'))}</span><small>${s.lastSmsImport ? esc(t('lastImport', { date: dfmt(s.lastSmsImport.slice(0, 10), { day: 'numeric', month: 'short' }) })) : ''}</small></div>${ic('chevR', 'flip muted')}</div>
      <div class="set-row tap" data-act="exportCSV">${ic('list')}<div class="grow"><span>${esc(t('exportCsv'))}</span></div></div>
      <div class="set-row" id="storageRow">${ic('shield')}<div class="grow"><span>${esc(t('storage'))}</span><small id="storageInfo">…</small></div></div>
      <div class="set-row tap danger" data-act="eraseAll">${ic('trash')}<div class="grow"><span>${esc(t('eraseAll'))}</span></div></div></div>`;

    out += `<h4 class="sec">${esc(t('about'))}</h4><div class="card pad"><p class="small muted">${esc(t('aboutText'))}</p><p class="small muted">${esc(t('version'))} ${APP_VERSION}</p>
      ${!(navigator.standalone || matchMedia('(display-mode: standalone)').matches) ? `<p class="small accent">${esc(t('installHint'))}</p>` : ''}</div>`;
    setTimeout(fillStorageInfo, 0);
    return out;
  };
  async function fillStorageInfo() {
    const el = $('#storageInfo'); if (!el) return;
    let txt = '';
    try {
      const persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
      txt = persisted ? t('storagePersisted') : t('storageNotPersisted');
      if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); txt += ` · ${(e.usage / 1048576).toFixed(1)} MB`; }
    } catch (e) { /* ignore */ }
    el.textContent = txt;
  }

  // ---------- render ----------
  function render(keepScroll) {
    const v = $('#view');
    const st = keepScroll ? v.scrollTop : 0;
    v.innerHTML = `<div class="view-inner fade">${VIEWS[S.tab]()}</div>`;
    v.scrollTop = st;
    $$('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
    const fab = $('#fab');
    fab.hidden = S.tab === 'settings';
  }
  const rerender = () => render(true);
  function renderTabbar() {
    $('#tabbar').innerHTML = [['home', 'home'], ['transactions', 'list'], ['budgets', 'pie'], ['savings', 'target'], ['settings', 'gear']]
      .map(([k, icon]) => `<button class="tab" data-act="goTab" data-tab="${k}">${ic(icon)}<span>${esc(t(k))}</span></button>`).join('');
  }

  // =====================================================================
  // FORMS
  // =====================================================================
  const curOptions = (sel) => S.settings.currencies.map((c) => `<option value="${c}" ${c === sel ? 'selected' : ''}>${c}</option>`).join('');
  function catGrid(type, selected) {
    return S.categories.filter((c) => c.type === type && (!c.archived || c.id === selected))
      .map((c) => `<button type="button" class="cat-pick ${c.id === selected ? 'sel' : ''}" data-act="pickCat" data-id="${c.id}" style="--c:${esc(c.color)}"><span>${esc(c.icon)}</span><small>${esc(catLabel(c))}</small></button>`).join('');
  }

  // ---------- transaction form ----------
  function openTxForm(tx, preset) {
    const isNew = !tx;
    const type = tx ? tx.type : (preset && preset.type) || 'expense';
    const cur = tx ? tx.currency : S.settings.base;
    F = { kind: 'tx', id: tx && tx.id, type, cat: tx ? tx.categoryId : null, receiptId: tx ? tx.receiptId : null, receiptNew: null, receiptRemoved: false };
    const rate = tx && tx.currency !== S.settings.base ? tx.rate : rateOf(cur);
    const html = `<form data-form="tx" class="form" autocomplete="off">${sheetHead(isNew ? t('addTransaction') : t('editTransaction'), t('save'))}
      <div class="seg type-seg">${['expense', 'income'].map((ty) => `<button type="button" class="${type === ty ? 'on ' + ty : ''}" data-act="formType" data-t="${ty}">${esc(ty === 'expense' ? t('expense') : t('income'))}</button>`).join('')}</div>
      <div class="amount-row"><input name="amount" class="amount" inputmode="decimal" placeholder="0.000" value="${tx ? esc(tx.amount) : ''}" data-inp="conv" ${isNew ? 'autofocus' : ''} aria-label="${esc(t('amount'))}">
        <label class="cur-select"><select name="currency" data-chg="formCur">${curOptions(cur)}</select>${ic('chevD')}</label></div>
      <div class="conv muted small" id="conv"></div>
      <div class="field"><span>${esc(t('category'))}</span><div class="cat-grid" id="catGrid">${catGrid(type, F.cat)}</div></div>
      <label class="field"><span>${esc(t('description'))}</span><input name="description" maxlength="120" placeholder="${esc(t('descriptionPh'))}" value="${tx ? esc(tx.description) : ''}"></label>
      <div class="row2"><label class="field"><span>${esc(t('date'))}</span><input type="date" name="date" value="${tx ? tx.date : C.today()}" required></label>
        <label class="field" id="rateField" ${cur === S.settings.base ? 'hidden' : ''}><span>1 <b id="rateCur">${esc(cur)}</b> = OMR</span><input name="rate" inputmode="decimal" value="${rate != null ? esc(rate) : ''}" data-inp="conv"></label></div>
      <label class="field"><span>${esc(t('note'))}</span><textarea name="note" rows="2" maxlength="500" placeholder="${esc(t('notePh'))}">${tx ? esc(tx.note || '') : ''}</textarea></label>
      <div class="field"><span>${esc(t('receipt'))}</span><div id="rcpt"></div></div>
      ${isNew ? `<label class="field"><span>${esc(t('repeat'))}</span><label class="select-full boxed"><select name="repeat">${['never', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'].map((f) => `<option value="${f}">${esc(t(f))}</option>`).join('')}</select></label></label>` : ''}
      ${!isNew ? `<button type="button" class="btn danger wide" data-act="deleteTx" data-id="${tx.id}">${ic('trash')} ${esc(t('delete'))}</button>` : ''}
      <button type="submit" class="btn primary wide">${esc(t('save'))}</button></form>`;
    openSheet(html, { tall: true });
    renderReceiptBox(); updateConv();
    if (isNew) setTimeout(() => { const a = $('.sheet input[name=amount]'); if (a) a.focus(); }, 350);
  }
  async function renderReceiptBox() {
    const box = $('#rcpt'); if (!box) return;
    const has = F.receiptNew || (F.receiptId && !F.receiptRemoved);
    if (!has) { box.innerHTML = `<label class="btn ghost">${ic('camera')} ${esc(t('addReceipt'))}<input type="file" accept="image/*" data-chg="receiptFile" hidden></label>`; return; }
    let blob = F.receiptNew;
    if (!blob) { const r = await DB.get('receipts', F.receiptId); blob = r ? new Blob([r.data], { type: r.type }) : null; }
    if (!blob) { box.innerHTML = ''; return; }
    const url = URL.createObjectURL(blob);
    box.innerHTML = `<div class="rcpt-row"><img src="${url}" alt="" class="rcpt-thumb" data-act="viewReceipt"><button type="button" class="btn ghost" data-act="removeReceipt">${ic('trash')} ${esc(t('removeReceipt'))}</button></div>`;
  }
  function updateConv() {
    const form = $('form[data-form=tx]') || $('form[data-form=rec]'); if (!form) return;
    const cur = form.currency.value, amt = C.parseAmount(form.amount.value);
    const conv = $('#conv', form);
    const rf = $('#rateField', form);
    if (rf) rf.hidden = cur === S.settings.base;
    if (!conv) return;
    if (cur === S.settings.base) { conv.textContent = ''; return; }
    const rate = form.rate ? C.parseAmount(form.rate.value) : rateOf(cur);
    if (!(rate > 0)) { conv.textContent = t('rateMissing', { cur }); return; }
    conv.textContent = amt > 0 ? t('convertedAt', { amt: money(amt * rate), rate: `1 ${cur} = ${rate} OMR` }) : '';
  }
  async function compressImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const max = 1600, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      return await new Promise((res) => cv.toBlob((b) => res(b || file), 'image/jpeg', 0.75));
    } catch (e) { return file; } finally { URL.revokeObjectURL(url); }
  }

  const FORMS = {};
  FORMS.tx = async function (form) {
    const base = S.settings.base;
    const amount = C.parseAmount(form.amount.value);
    if (!(amount > 0)) return toast(t('invalidAmount'));
    if (!F.cat) return toast(t('chooseCategory'));
    const cur = form.currency.value;
    const rate = cur === base ? 1 : C.parseAmount(form.rate.value);
    if (!(rate > 0)) return toast(t('rateMissing', { cur }));
    const now = new Date().toISOString();
    const old = F.id ? S.txs.find((x) => x.id === F.id) : null;
    const amt = C.round(amount, C.decimalsFor(cur));
    const tx = Object.assign({}, old || {}, {
      id: F.id || DB.uid(), spaceId: S.space.id, type: F.type, amount: amt, currency: cur, rate, baseAmount: C.round(amt * rate, 3),
      categoryId: F.cat, description: form.description.value.trim(), note: form.note.value.trim(), date: form.date.value || C.today(),
      createdAt: old ? old.createdAt : now, updatedAt: now, receiptId: old ? old.receiptId || null : null
    });
    const ops = [];
    if (F.receiptNew) {
      if (tx.receiptId) ops.push({ store: 'receipts', del: tx.receiptId });
      tx.receiptId = DB.uid();
      ops.push({ store: 'receipts', put: { id: tx.receiptId, type: F.receiptNew.type || 'image/jpeg', data: await F.receiptNew.arrayBuffer() } });
    } else if (F.receiptRemoved && tx.receiptId) { ops.push({ store: 'receipts', del: tx.receiptId }); tx.receiptId = null; }
    let rule = null;
    const rep = form.repeat ? form.repeat.value : 'never';
    if (!old && rep !== 'never') {
      const day = Number(tx.date.slice(8));
      rule = { id: DB.uid(), spaceId: S.space.id, type: tx.type, name: tx.description || catLabel(catOf(tx.categoryId)), amount: amt, currency: cur, categoryId: tx.categoryId,
        frequency: rep, anchorDay: day, nextDate: C.nextOccurrence(tx.date, rep, day), endDate: null, autoRecord: true, isSubscription: tx.type === 'expense',
        remindDays: 1, active: true, note: '', createdAt: now };
      tx.recurringId = rule.id;
      ops.push({ store: 'recurring', put: rule });
    }
    ops.push({ store: 'transactions', put: tx });
    await DB.batch(ops);
    if (old) S.txs[S.txs.indexOf(old)] = tx; else S.txs.push(tx);
    if (rule) { S.recurring.push(rule); await processRecurring(); }
    closeSheet(); rerender(); toast(t('saved'));
    checkBudgetAfterSave(tx, old);
  };

  // ---------- recurring form ----------
  function openRecurringForm(r) {
    const isNew = !r;
    const type = r ? r.type : 'expense';
    F = { kind: 'rec', id: r && r.id, type, cat: r ? r.categoryId : (S.catMap.get(S.space.id + ':subs') || {}).id || null };
    const html = `<form data-form="rec" class="form" autocomplete="off">${sheetHead(isNew ? t('addRecurring') : t('editRecurring'), t('save'))}
      <div class="seg type-seg">${['expense', 'income'].map((ty) => `<button type="button" class="${type === ty ? 'on ' + ty : ''}" data-act="formType" data-t="${ty}">${esc(ty === 'expense' ? t('expense') : t('income'))}</button>`).join('')}</div>
      <label class="field"><span>${esc(t('name'))}</span><input name="name" required maxlength="80" placeholder="${esc(t('namePh'))}" value="${r ? esc(r.name) : ''}"></label>
      <div class="amount-row"><input name="amount" class="amount" inputmode="decimal" placeholder="0.000" value="${r ? esc(r.amount) : ''}" data-inp="conv">
        <label class="cur-select"><select name="currency" data-chg="formCur">${curOptions(r ? r.currency : S.settings.base)}</select>${ic('chevD')}</label></div>
      <div class="conv muted small" id="conv"></div>
      <div class="field"><span>${esc(t('category'))}</span><div class="cat-grid" id="catGrid">${catGrid(type, F.cat)}</div></div>
      <div class="row2"><label class="field"><span>${esc(t('frequency'))}</span><label class="select-full boxed"><select name="frequency">${['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'].map((f) => `<option value="${f}" ${(r ? r.frequency : 'monthly') === f ? 'selected' : ''}>${esc(t(f))}</option>`).join('')}</select></label></label>
        <label class="field"><span>${esc(t('nextDate'))}</span><input type="date" name="nextDate" required value="${r ? r.nextDate : C.today()}"></label></div>
      <div class="row2"><label class="field"><span>${esc(t('endDate'))}</span><input type="date" name="endDate" value="${r && r.endDate ? r.endDate : ''}"></label>
        <label class="field"><span>${esc(t('remindDays'))}</span><label class="select-full boxed"><select name="remindDays">${[0, 1, 2, 3, 5, 7].map((d) => `<option value="${d}" ${(r ? r.remindDays : 1) === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label></label></div>
      <div class="card list flat">
        <div class="set-row"><div class="grow"><span>${esc(t('autoRecord'))}</span><small>${esc(t('autoRecordHint'))}</small></div><label class="switch"><input type="checkbox" name="autoRecord" ${!r || r.autoRecord ? 'checked' : ''}><i></i></label></div>
        <div class="set-row"><div class="grow"><span>${esc(t('active'))}</span></div><label class="switch"><input type="checkbox" name="active" ${!r || r.active ? 'checked' : ''}><i></i></label></div></div>
      ${!isNew ? `<button type="button" class="btn ghost wide" data-act="markPaid" data-id="${r.id}">${ic('check')} ${esc(r.type === 'income' ? t('markReceived') : t('markPaid'))} (${esc(dfmt(r.nextDate, { day: 'numeric', month: 'short' }))})</button>
        <button type="button" class="btn danger wide" data-act="deleteRecurring" data-id="${r.id}">${ic('trash')} ${esc(t('delete'))}</button>` : ''}
      <button type="submit" class="btn primary wide">${esc(t('save'))}</button></form>`;
    openSheet(html, { tall: true });
    updateConv();
  }
  FORMS.rec = async function (form) {
    const amount = C.parseAmount(form.amount.value);
    if (!(amount > 0)) return toast(t('invalidAmount'));
    if (!F.cat) return toast(t('chooseCategory'));
    const old = F.id ? S.recurring.find((x) => x.id === F.id) : null;
    const nextDate = form.nextDate.value;
    const r = Object.assign({}, old || {}, {
      id: F.id || DB.uid(), spaceId: S.space.id, type: F.type, name: form.name.value.trim() || catLabel(catOf(F.cat)), amount: C.round(amount, C.decimalsFor(form.currency.value)),
      currency: form.currency.value, categoryId: F.cat, frequency: form.frequency.value, nextDate, anchorDay: Number(nextDate.slice(8)), endDate: form.endDate.value || null,
      remindDays: Number(form.remindDays.value), autoRecord: form.autoRecord.checked, active: form.active.checked, isSubscription: F.type === 'expense',
      createdAt: old ? old.createdAt : new Date().toISOString()
    });
    if (r.currency !== S.settings.base && !rateOf(r.currency)) return toast(t('rateMissing', { cur: r.currency }));
    await DB.put('recurring', r);
    if (old) S.recurring[S.recurring.indexOf(old)] = r; else S.recurring.push(r);
    const n = await processRecurring();
    closeSheet(); rerender(); toast(n ? `${t('saved')} · ${t('recorded')} ${n}` : t('saved'));
  };
  async function markPaid(id) {
    const r = S.recurring.find((x) => x.id === id); if (!r) return;
    const tx = makeTxFromRule(r, r.nextDate > C.today() ? C.today() : r.nextDate);
    if (!tx) return toast(t('rateMissing', { cur: r.currency }));
    const prevNext = r.nextDate;
    r.nextDate = C.nextOccurrence(r.nextDate, r.frequency, r.anchorDay);
    if (r.endDate && r.nextDate > r.endDate) r.active = false;
    await DB.batch([{ store: 'transactions', put: tx }, { store: 'recurring', put: r }]);
    S.txs.push(tx);
    if (sheets.length) closeSheet();
    rerender();
    toast(t('recorded'), { label: t('undo'), run: async () => {
      r.nextDate = prevNext; r.active = true;
      await DB.batch([{ store: 'transactions', del: tx.id }, { store: 'recurring', put: r }]);
      S.txs = S.txs.filter((x) => x.id !== tx.id); rerender();
    } });
    checkBudgetAfterSave(tx, null);
  }
  function exportICS() {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const escI = (s) => String(s).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Baisa//Personal Finance//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + escI(t('subscriptions'))];
    for (const r of S.recurring.filter((x) => x.active && x.type === 'expense')) {
      const map = { weekly: 'FREQ=WEEKLY', biweekly: 'FREQ=WEEKLY;INTERVAL=2', monthly: 'FREQ=MONTHLY', quarterly: 'FREQ=MONTHLY;INTERVAL=3', yearly: 'FREQ=YEARLY' };
      const d = r.nextDate.replace(/-/g, ''), end = C.addDays(r.nextDate, 1).replace(/-/g, '');
      const rd = r.remindDays == null ? 1 : r.remindDays;
      let rule = map[r.frequency] || 'FREQ=MONTHLY';
      if (r.endDate) rule += ';UNTIL=' + r.endDate.replace(/-/g, '');
      lines.push('BEGIN:VEVENT', `UID:${r.id}@baisa.local`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${end}`, `RRULE:${rule}`,
        `SUMMARY:${escI(r.name + ' — ' + money(r.amount, r.currency))}`, `DESCRIPTION:${escI(catLabel(catOf(r.categoryId)))}`, 'TRANSP:TRANSPARENT',
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escI(r.name)}`, `TRIGGER:${rd === 0 ? 'PT9H' : `-P${rd > 1 ? rd - 1 + 'D' : ''}T15H`}`, 'END:VALARM', 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    const folded = lines.map((l) => (l.length > 74 ? l.match(/.{1,74}/g).join('\r\n ') : l)).join('\r\n');
    saveFile(new Blob([folded], { type: 'text/calendar' }), `baisa-payments-${C.today()}.ics`);
  }

  // ---------- budget form ----------
  function openBudgetForm(b) {
    const mk = S.ui.bMonth;
    const used = new Set(budgetsOf(mk).map((x) => x.categoryId));
    const cats = S.categories.filter((c) => c.type === 'expense' && !c.archived && (!used.has(c.id) || (b && b.categoryId === c.id)));
    F = { kind: 'budget', id: b && b.id, cat: b ? b.categoryId : null };
    const avg3 = (catId) => C.round(C.sum([1, 2, 3].map((i) => spentIn(catId, C.addMonthsKey(mk, -i)))) / 3, 3);
    const html = `<form data-form="budget" class="form">${sheetHead(b ? t('editBudget') : t('addBudget'), t('save'))}
      <p class="muted small center">${esc(monthLabel(mk))}</p>
      <div class="field"><span>${esc(t('category'))}</span><div class="cat-grid" id="catGrid">${cats.map((c) => `<button type="button" class="cat-pick ${F.cat === c.id ? 'sel' : ''}" data-act="pickCat" data-id="${c.id}" data-avg="${avg3(c.id)}" style="--c:${esc(c.color)}"><span>${esc(c.icon)}</span><small>${esc(catLabel(c))}</small></button>`).join('')}</div></div>
      <label class="field"><span>${esc(t('limit'))} (OMR)</span><input name="limit" class="amount" inputmode="decimal" placeholder="0.000" value="${b ? esc(b.limit) : ''}" required></label>
      <p class="muted small" id="avgHint"></p>
      ${b ? `<button type="button" class="btn danger wide" data-act="deleteBudget" data-id="${b.id}">${ic('trash')} ${esc(t('delete'))}</button>` : ''}
      <button type="submit" class="btn primary wide">${esc(t('save'))}</button></form>`;
    openSheet(html, { tall: true });
  }
  FORMS.budget = async function (form) {
    const limit = C.parseAmount(form.limit.value);
    if (!(limit > 0)) return toast(t('invalidAmount'));
    if (!F.cat) return toast(t('chooseCategory'));
    const mk = S.ui.bMonth;
    if (S.budgets.some((x) => x.month === mk && x.categoryId === F.cat && x.id !== F.id)) return toast(t('budgetExists'));
    const old = F.id ? S.budgets.find((x) => x.id === F.id) : null;
    const b = Object.assign({}, old || {}, { id: F.id || DB.uid(), spaceId: S.space.id, categoryId: F.cat, month: mk, limit: C.round(limit, 3), createdAt: old ? old.createdAt : new Date().toISOString() });
    await DB.put('budgets', b);
    if (old) S.budgets[S.budgets.indexOf(old)] = b; else S.budgets.push(b);
    closeSheet(); rerender(); toast(t('saved'));
  };

  // ---------- goals ----------
  function openGoalForm(g) {
    F = { kind: 'goal', id: g && g.id, icon: g ? g.icon : '🎯', color: g ? g.color : PALETTE[S.goals.length % PALETTE.length] };
    const html = `<form data-form="goal" class="form">${sheetHead(g ? t('editGoal') : t('addGoal'), t('save'))}
      <label class="field"><span>${esc(t('name'))}</span><input name="name" required maxlength="60" value="${g ? esc(g.name) : ''}"></label>
      <div class="field"><span>${esc(t('icon'))}</span><div class="emoji-row">${GOAL_EMOJI.map((e) => `<button type="button" class="emo ${F.icon === e ? 'sel' : ''}" data-act="pickEmoji" data-v="${e}">${e}</button>`).join('')}</div></div>
      <div class="field"><span>${esc(t('color'))}</span><div class="color-row">${PALETTE.map((c) => `<button type="button" class="sw ${F.color === c ? 'sel' : ''}" data-act="pickColor" data-v="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>
      <label class="field"><span>${esc(t('target'))} (OMR)</span><input name="target" class="amount" inputmode="decimal" required placeholder="0.000" value="${g ? esc(g.target) : ''}"></label>
      <label class="field"><span>${esc(t('deadline'))}</span><input type="date" name="deadline" value="${g && g.deadline ? g.deadline : ''}"></label>
      ${!g ? `<label class="field"><span>${esc(t('contribute'))} (${esc(t('today'))})</span><input name="initial" inputmode="decimal" placeholder="0.000"></label>` : ''}
      ${g ? `<div class="card list flat"><div class="set-row"><div class="grow"><span>${esc(t('archived'))}</span></div><label class="switch"><input type="checkbox" name="archived" ${g.archived ? 'checked' : ''}><i></i></label></div></div>
        <button type="button" class="btn danger wide" data-act="deleteGoal" data-id="${g.id}">${ic('trash')} ${esc(t('delete'))}</button>` : ''}
      <button type="submit" class="btn primary wide">${esc(t('save'))}</button></form>`;
    openSheet(html, { tall: true });
  }
  FORMS.goal = async function (form) {
    const target = C.parseAmount(form.target.value);
    if (!(target > 0)) return toast(t('invalidAmount'));
    const old = F.id ? S.goals.find((x) => x.id === F.id) : null;
    const g = Object.assign({}, old || {}, { id: F.id || DB.uid(), spaceId: S.space.id, name: form.name.value.trim(), icon: F.icon, color: F.color, target: C.round(target, 3),
      deadline: form.deadline.value || null, archived: form.archived ? form.archived.checked : false, createdAt: old ? old.createdAt : new Date().toISOString() });
    const ops = [{ store: 'goals', put: g }];
    let entry = null;
    if (!old && form.initial) {
      const ini = C.parseAmount(form.initial.value);
      if (ini > 0) { entry = { id: DB.uid(), spaceId: S.space.id, goalId: g.id, amount: C.round(ini, 3), kind: 'contribution', date: C.today(), note: '', createdAt: new Date().toISOString() }; ops.push({ store: 'goalEntries', put: entry }); }
    }
    await DB.batch(ops);
    if (old) S.goals[S.goals.indexOf(old)] = g; else S.goals.push(g);
    if (entry) S.goalEntries.push(entry);
    closeSheet();
    if (old) refreshGoalDetail(g.id);
    rerender(); toast(t('saved'));
  };
  function goalDetailHTML(g) {
    const td = C.today();
    const s = C.goalStats(g, S.goalEntries, td);
    const es = S.goalEntries.filter((e) => e.goalId === g.id).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.createdAt < b.createdAt ? 1 : -1));
    return `${sheetHead(g.name)}<div class="goal-detail">
      <div class="goal-big">${Charts.ring(s.pct, g.color || 'var(--accent)', 132)}<div><span class="emo-big">${esc(g.icon || '🎯')}</span><b>${pct(s.pct)}</b></div></div>
      <div class="center"><div class="big">${moneyH(s.saved)}</div><div class="muted">${esc(t('ofTarget', { amt: money(g.target) }))}</div></div>
      <div class="grid2">
        ${stat(t('remaining'), moneyH(s.remaining), '')}
        ${stat(t('deadline').replace(/\s*\(.*\)/, ''), g.deadline ? esc(dfmt(g.deadline, { day: 'numeric', month: 'short', year: 'numeric' })) : '—', g.deadline ? (s.daysLeft >= 0 ? esc(t('daysLeft', { n: num(s.daysLeft) })) : esc(t('pastDeadline'))) : '')}
      </div>
      ${s.done ? `<div class="notice pos">${esc(t('goalDone'))}</div>` : `<div class="card pad small">
        ${s.perMonthNeeded ? `<div>${esc(t('needPerMonth', { amt: money(s.perMonthNeeded) }))} <span class="muted">${esc(t('needPerWeek', { amt: money(s.perWeekNeeded) }))}</span></div>` : ''}
        ${s.etaDate ? `<div class="muted">${esc(t('eta', { date: dfmt(s.etaDate, { month: 'long', year: 'numeric' }) }))}</div>` : ''}
        ${s.onTrack != null ? `<div class="${s.onTrack ? 'pos' : 'neg'}">${esc(s.onTrack ? t('onTrack') : t('behind'))}</div>` : ''}</div>`}
      <div class="btn-row">
        <button class="btn primary" data-act="goalEntry" data-k="contribution" data-id="${g.id}">${esc(t('contribute'))}</button>
        <button class="btn ghost" data-act="goalEntry" data-k="withdrawal" data-id="${g.id}">${esc(t('withdraw'))}</button>
        <button class="btn ghost" data-act="goalEntry" data-k="adjustment" data-id="${g.id}">${esc(t('adjust'))}</button></div>
      <h4 class="sec">${esc(t('entries'))}</h4>
      <div class="card list">${es.length ? es.map((e) => `<div class="li tap" data-act="delEntry" data-id="${e.id}"><div class="li-main"><b>${esc(t(e.kind))}</b><small>${esc(dfmt(e.date, { day: 'numeric', month: 'short', year: 'numeric' }))}${e.note ? ' · ' + esc(e.note) : ''}</small></div>
        <bdi class="amt ${e.amount >= 0 ? 'income' : 'expense'}">${e.amount >= 0 ? '+' : '−'}${esc(money(Math.abs(e.amount)))}</bdi></div>`).join('') : `<p class="pad muted small">${esc(t('noData'))}</p>`}</div>
      <button class="btn ghost wide" data-act="editGoal" data-id="${g.id}">${esc(t('edit'))}</button></div>`;
  }
  function openGoalDetail(id) { const g = S.goals.find((x) => x.id === id); if (g) openSheet(goalDetailHTML(g), { tall: true }); }
  function refreshGoalDetail(id) { const g = S.goals.find((x) => x.id === id); if (g && sheets.length) setSheetBody(goalDetailHTML(g)); }
  function openEntryForm(goalId, kind) {
    const g = S.goals.find((x) => x.id === goalId);
    const s = C.goalStats(g, S.goalEntries, C.today());
    F = { kind: 'entry', goalId, ek: kind, saved: s.saved };
    const label = kind === 'adjustment' ? t('newBalance') : t('amount');
    openSheet(`<form data-form="entry" class="form">${sheetHead(t(kind === 'contribution' ? 'contribute' : kind === 'withdrawal' ? 'withdraw' : 'adjust'), t('save'))}
      <p class="center muted small">${esc(g.name)} · ${moneyH(s.saved)}</p>
      <label class="field"><span>${esc(label)} (OMR)</span><input name="amount" class="amount" inputmode="decimal" placeholder="0.000" required value="${kind === 'adjustment' ? esc(s.saved) : ''}"></label>
      <label class="field"><span>${esc(t('date'))}</span><input type="date" name="date" value="${C.today()}"></label>
      <label class="field"><span>${esc(t('note'))}</span><input name="note" maxlength="120"></label>
      <button type="submit" class="btn primary wide">${esc(t('save'))}</button></form>`);
    setTimeout(() => { const a = $('.sheet-wrap:last-child input[name=amount]'); if (a) a.focus(); }, 350);
  }
  FORMS.entry = async function (form) {
    const v = C.parseAmount(form.amount.value);
    let amount;
    if (F.ek === 'adjustment') { if (!(v >= 0)) return toast(t('invalidAmount')); amount = C.round(v - F.saved, 3); if (amount === 0) return closeSheet(); }
    else { if (!(v > 0)) return toast(t('invalidAmount')); amount = F.ek === 'withdrawal' ? -C.round(v, 3) : C.round(v, 3); if (F.ek === 'withdrawal' && v > F.saved + 1e-9) return toast(t('withdrawTooMuch')); }
    const e = { id: DB.uid(), spaceId: S.space.id, goalId: F.goalId, amount, kind: F.ek, date: form.date.value || C.today(), note: form.note.value.trim(), createdAt: new Date().toISOString() };
    await DB.put('goalEntries', e);
    S.goalEntries.push(e);
    closeSheet(); refreshGoalDetail(F.goalId); rerender(); toast(t('saved'));
    const g = S.goals.find((x) => x.id === F.goalId);
    if (C.goalStats(g, S.goalEntries, C.today()).done && amount > 0) setTimeout(() => toast('🎉 ' + t('goalDone')), 700);
  };

  // ---------- categories ----------
  function categoriesHTML() {
    const sect = (type) => `<h4 class="sec">${esc(t(type === 'expense' ? 'expenseCategories' : 'incomeCategories'))}</h4><div class="card list">${S.categories.filter((c) => c.type === type).map((c) =>
      `<div class="li tap ${c.archived ? 'dim' : ''}" data-act="editCategory" data-id="${c.id}">${catBubble(c)}<div class="li-main"><b>${esc(catLabel(c))}</b>${c.archived ? `<small>${esc(t('archived'))}</small>` : ''}</div>${ic('chevR', 'flip muted')}</div>`).join('')}
      <button class="li tap add-row" data-act="editCategory" data-type="${type}">${ic('plus')}<span>${esc(t('addCategory'))}</span></button></div>`;
    return `${sheetHead(t('categories'))}${sect('expense')}${sect('income')}`;
  }
  function openCategoryForm(c, type) {
    F = { kind: 'cat', id: c && c.id, type: c ? c.type : type, color: c ? c.color : PALETTE[0] };
    openSheet(`<form data-form="cat" class="form">${sheetHead(c ? t('edit') : t('addCategory'), t('save'))}
      <div class="row2"><label class="field narrow"><span>${esc(t('icon'))}</span><input name="icon" maxlength="8" class="emoji-input" value="${c ? esc(c.icon) : '🏷️'}"></label>
      <label class="field"><span>${esc(t('name'))}</span><input name="name" required maxlength="40" value="${c ? esc(catLabel(c)) : ''}"></label></div>
      <div class="field"><span>${esc(t('color'))}</span><div class="color-row">${PALETTE.concat(['#F4A261', '#8AC926', '#B5838D']).map((col) => `<button type="button" class="sw ${F.color === col ? 'sel' : ''}" data-act="pickColor" data-v="${col}" style="background:${col}"></button>`).join('')}</div></div>
      ${c ? `<button type="button" class="btn ghost wide" data-act="archiveCategory" data-id="${c.id}">${esc(c.archived ? t('unarchive') : t('archive'))}</button>
        ${c.key === 'other' || c.key === 'otherIn' ? '' : `<button type="button" class="btn danger wide" data-act="deleteCategory" data-id="${c.id}">${ic('trash')} ${esc(t('delete'))}</button>`}` : ''}
      <button type="submit" class="btn primary wide">${esc(t('save'))}</button></form>`);
  }
  FORMS.cat = async function (form) {
    const old = F.id ? S.catMap.get(F.id) : null;
    const name = form.name.value.trim(); if (!name) return;
    const c = Object.assign({}, old || {}, { id: F.id || S.space.id + ':' + DB.uid(), spaceId: S.space.id, type: F.type, icon: form.icon.value.trim() || '🏷️', color: F.color,
      order: old ? old.order : 100 + S.categories.length, archived: old ? old.archived : false });
    if (!old || name !== catLabel(old)) { c.key = null; c.name = name; }
    await DB.put('categories', c);
    await loadSpace(); closeSheet(); setSheetBody(categoriesHTML()); toast(t('saved'));
  };

  // ---------- spaces ----------
  function spacesHTML() {
    return `${sheetHead(t('spaces'))}<p class="hint pad-x">${esc(t('spacesHint'))}</p><div class="card list">${S.spaces.map((sp) => `<div class="li"><span class="bubble" style="--c:var(--accent)">${ic('layers')}</span>
      <div class="li-main"><b>${esc(spaceName(sp))}</b>${sp.id === S.space.id ? `<small class="accent">${esc(t('currentSpace'))}</small>` : ''}</div>
      ${sp.id !== S.space.id ? `<button class="mini-btn" data-act="switchSpace" data-id="${sp.id}">${esc(t('switchTo'))}</button><button class="icon-btn muted" data-act="deleteSpace" data-id="${sp.id}">${ic('trash')}</button>` : `<button class="icon-btn muted" data-act="renameSpace" data-id="${sp.id}">${ic('tag')}</button>`}</div>`).join('')}
      <button class="li tap add-row" data-act="newSpace">${ic('plus')}<span>${esc(t('newSpace'))}</span></button></div>
      <button class="btn ghost wide" data-act="exportSpace">${ic('download')} ${esc(t('exportSpace'))}</button>`;
  }

  // =====================================================================
  // BANK SMS IMPORT
  // =====================================================================
  function learnedCategories() {
    const map = new Map();
    S.txs.slice().sort((a, b) => (a.updatedAt < b.updatedAt ? -1 : 1)).forEach((x) => {
      const key = x.merchant ? SMS.merchantKey(x.merchant) : null;
      if (key && S.catMap.has(x.categoryId)) map.set(x.type + '|' + key, x.categoryId);
    });
    return map;
  }
  function smsInputHTML() {
    const steps = t('shortcutSteps').split('\n');
    return `${sheetHead(t('importSms'))}<p class="hint">${esc(t('importSmsHint'))}</p>
      <label class="btn primary wide stmt-btn">${ic('receipt')} ${esc(t('openStatement'))}<input type="file" accept=".pdf,.csv,application/pdf,text/csv,text/comma-separated-values" data-chg="stmtFile" hidden></label>
      <p class="hint">${esc(t('statementHint'))}</p>
      <h4 class="sec">${esc(t('smsSection'))}</h4>
      <div class="btn-row"><button class="btn ghost" data-act="smsPaste">${ic('list')} ${esc(t('pasteClipboard'))}</button>
        <label class="btn ghost">${ic('upload')} ${esc(t('openInbox'))}<input type="file" accept=".txt,text/plain" data-chg="smsFile" hidden></label></div>
      <textarea id="smsText" class="sms-text" rows="7" placeholder="${esc(t('smsPh'))}"></textarea>
      <button class="btn primary wide" data-act="smsRead">${esc(t('readMessages'))}</button>
      <details class="card pad how"><summary>${ic('repeat')} ${esc(t('setupShortcut'))}</summary><ol>${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><p class="hint">${esc(t('shortcutNote'))}</p></details>`;
  }
  function smsReviewHTML() {
    const items = F.sms;
    const n = items.filter((x) => x.include).length;
    const row = (x, i) => {
      const p = x.p, cats = S.categories.filter((c) => c.type === p.type && !c.archived);
      return `<div class="li sms-item ${x.dup ? 'dim' : ''}">
        <label class="tick"><input type="checkbox" data-chg="smsInc" data-i="${i}" ${x.include ? 'checked' : ''} ${x.dup ? 'disabled' : ''}><i></i></label>
        <div class="li-main"><b>${esc(p.label || p.merchant || (p.type === 'income' ? t('income') : t('expense')))}</b>
          <small>${esc(dfmt(p.date, { day: 'numeric', month: 'short', year: 'numeric' }))}${x.dup ? ' · ' + esc(t('alreadyImported')) : ''}${x.noRate ? ' · ' + esc(t('rateMissing', { cur: p.currency })) : ''}</small>
          ${x.flag ? `<small class="flag">${esc(x.flag)}</small>` : ''}
          <label class="select-inline left"><select data-chg="smsCat" data-i="${i}" ${x.dup ? 'disabled' : ''}>${cats.map((c) => `<option value="${c.id}" ${c.id === x.cat ? 'selected' : ''}>${esc(c.icon + ' ' + catLabel(c))}</option>`).join('')}</select>${ic('chevD')}</label></div>
        <button class="amt-btn" data-act="smsFlip" data-i="${i}" ${x.dup ? 'disabled' : ''}><bdi class="amt ${p.type}">${p.type === 'expense' ? '−' : '+'}${esc(money(p.amount, p.currency))}</bdi><small>${ic('swap', 'tiny')}</small></button></div>`;
    };
    const st = F.stmt;
    const fresh = items.filter((x) => !x.dup && !x.noRate);
    const summary = st ? `<div class="card pad small stmt-sum"><b>${esc(st.info.bank || t('statement'))}</b>${st.info.from ? ` · <bdi>${esc(dfmt(st.info.from, { day: 'numeric', month: 'short' }))} – ${esc(dfmt(st.info.to, { day: 'numeric', month: 'short', year: 'numeric' }))}</bdi>` : ''}
        <div class="muted">${esc(t('stmtCounts', { n: num(items.length), i: num(items.filter((x) => x.p.type === 'income').length), e: num(items.filter((x) => x.p.type === 'expense').length) }))}</div>
        ${st.check ? `<div class="${st.check.mismatches ? 'neg' : 'pos'}">${esc(st.check.mismatches ? t('balanceMismatch', { n: num(st.check.mismatches) }) : t('balanceOk', { n: num(st.check.checked) }))}</div>` : ''}</div>` : '';
    return `${sheetHead(t('importSms'))}${summary}<div class="row-sb small"><span class="muted">${esc(t('foundN', { n: num(items.length) }))}</span>
      ${fresh.length > 1 ? `<button class="link small" data-act="smsAll">${esc(fresh.every((x) => x.include) ? t('selectNone') : t('selectAll'))}</button>` : ''}</div>
      <div class="card list">${items.map(row).join('')}</div>
      <p class="hint">${esc(t('smsReviewHint'))}</p>
      <button class="btn primary wide" data-act="smsImport" ${n ? '' : 'disabled'}>${esc(t('importN', { n: num(n) }))}</button>
      <button class="btn ghost wide" data-act="smsBack">${esc(t('cancel'))}</button>`;
  }
  function smsRead(text) {
    if (STATEMENT.looksLikeStatement(text)) return reviewStatement(STATEMENT.parseText(text, { currency: S.settings.base }), text);
    const parsed = SMS.parseMany(text, { today: C.today(), defaultCurrency: S.settings.base });
    if (!parsed.length) return toast(t('noneFound'));
    reviewParsed(parsed, { source: 'sms', text });
  }
  function reviewStatement(res, text) {
    if (!res.rows.length) return toast(t('noStatementRows'));
    reviewParsed(res.rows, { source: 'statement', text: text || '', stmt: res });
  }
  function reviewParsed(parsed, ctx) {
    const have = new Set(S.txs.flatMap((x) => [x.smsHash, x.importHash]).filter(Boolean));
    const learned = learnedCategories();
    const used = new Set();
    const findSimilar = (p, rate) => S.txs.find((x) => !used.has(x.id) && x.type === p.type && x.source !== ctx.source && Math.abs(x.baseAmount - C.round(p.amount * rate, 3)) < 0.0015 && Math.abs(C.daysBetween(x.date, p.date)) <= 2);
    $('#toast').classList.remove('show');
    const kindLabel = (p) => p.merchant || (p.kind === 'p2p-in' ? t('transferIn') : p.kind === 'cash-in' ? t('cashDeposit') : p.kind === 'atm' ? t('atmCash') : p.hint === 'salary' ? (dict().cat.salary) : '');
    parsed.forEach((p) => { p.label = kindLabel(p); });
    F = { kind: 'sms', source: ctx.source, text: ctx.text, stmt: ctx.stmt || null, sms: parsed.map((p) => {
      const learnedId = p.merchant ? learned.get(p.type + '|' + SMS.merchantKey(p.merchant)) : null;
      const guessId = S.space.id + ':' + SMS.guessCategory(p);
      const cat = learnedId || (S.catMap.has(guessId) ? guessId : S.space.id + ':' + (p.type === 'income' ? 'otherIn' : 'other'));
      const rate = p.currency === S.settings.base ? 1 : rateOf(p.currency) || DEFAULT_RATES[p.currency] || null;
      const dup = have.has(p.hash);
      let flag = '', include = !dup && !!rate;
      if (!dup && p.own) { flag = t('ownTransfer'); include = false; }
      const sim = !dup && rate ? findSimilar(p, rate) : null;
      if (sim) { used.add(sim.id); flag = t('maybeDup', { what: sim.description || catLabel(catOf(sim.categoryId)) }); include = false; }
      return { p, cat, rate, dup, noRate: !rate, include, flag };
    }).sort((a, b) => (a.p.date < b.p.date ? 1 : a.p.date > b.p.date ? -1 : 0)) };
    if (!sheets.length) openSheet(smsReviewHTML(), { tall: true }); else setSheetBody(smsReviewHTML());
    $('.sheet-body', topSheet()).scrollTop = 0;
  }
  let pdfjsLib = null;
  async function readPdf(file, password) {
    if (!pdfjsLib) { pdfjsLib = await import('./pdf.min.mjs'); pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', location.href).href; }
    const task = pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
    const doc = await task.promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      pages.push(tc.items.filter((it) => it.str && it.str.trim()).map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width })));
    }
    try { await task.destroy(); } catch (e) { /* ignore */ }
    return pages;
  }
  async function importStatementFile(file) {
    toast(t('readingStatement'));
    try {
      if (/\.csv$/i.test(file.name) || /csv/.test(file.type)) return reviewStatement(STATEMENT.parseCSV(await file.text(), { currency: S.settings.base }));
      let pages, password;
      for (let attempt = 0; attempt < 4; attempt++) {
        try { pages = await readPdf(file, password); break; }
        catch (e) {
          if (e && e.name === 'PasswordException') { password = await dialog({ title: t('pdfPassword'), msg: t('pdfPasswordHint'), input: { type: 'password' } }); if (password == null) return; continue; }
          throw e;
        }
      }
      if (!pages) return;
      if (!pages.some((p) => p.length)) return toast(t('scannedPdf'));
      reviewStatement(STATEMENT.parsePdfItems(pages, { currency: null }));
    } catch (e) { console.error(e); toast(t('statementFailed')); }
  }
  async function smsImport() {
    const now = new Date().toISOString();
    const chosen = F.sms.filter((x) => x.include && x.rate);
    const txs = chosen.map((x) => ({
      id: DB.uid(), spaceId: S.space.id, type: x.p.type, amount: C.round(x.p.amount, C.decimalsFor(x.p.currency)), currency: x.p.currency, rate: x.rate,
      baseAmount: C.round(x.p.amount * x.rate, 3), categoryId: x.cat, description: x.p.label || x.p.merchant || '', merchant: x.p.merchant || '', note: '',
      date: x.p.date, receiptId: null, source: F.source || 'sms', createdAt: now, updatedAt: now,
      [F.source === 'statement' ? 'importHash' : 'smsHash']: x.p.hash
    }));
    if (!txs.length) return;
    for (const x of chosen) if (!S.settings.currencies.includes(x.p.currency)) { S.settings.currencies.push(x.p.currency); if (!S.settings.rates[x.p.currency]) S.settings.rates[x.p.currency] = x.rate; }
    S.settings.lastSmsImport = now; await saveSettings();
    await DB.putMany('transactions', txs);
    S.txs.push(...txs);
    closeSheet(); S.tab = 'transactions'; S.ui.txSeg = 'history'; render();
    toast(t('imported', { n: num(txs.length) }), { label: t('undo'), run: async () => {
      await DB.batch(txs.map((x) => ({ store: 'transactions', del: x.id }))); const ids = new Set(txs.map((x) => x.id)); S.txs = S.txs.filter((x) => !ids.has(x.id)); rerender();
    } });
    const last = {}; txs.forEach((x) => { if (x.type === 'expense') last[x.categoryId + x.date.slice(0, 7)] = x; });
    Object.values(last).forEach((x) => checkBudgetAfterSave(x, null));
  }

  // =====================================================================
  // BACKUP / RESTORE / CSV
  // =====================================================================
  async function buildBackup(onlySpace) {
    const all = await DB.dumpAll();
    const keep = (arr) => (onlySpace ? arr.filter((x) => x.spaceId === onlySpace) : arr);
    const data = {};
    for (const s of DB.DATA_STORES) if (s !== 'receipts') data[s] = s === 'spaces' ? (onlySpace ? all.spaces.filter((x) => x.id === onlySpace) : all.spaces) : keep(all[s]);
    if (S.settings.includeReceipts) {
      const used = new Set(data.transactions.map((x) => x.receiptId).filter(Boolean));
      data.receipts = all.receipts.filter((r) => used.has(r.id)).map((r) => ({ id: r.id, type: r.type, data: bufToB64(r.data) }));
    } else data.receipts = [];
    const settings = Object.assign({}, S.settings);
    ['lockEnabled', 'pinHash', 'pinSalt', 'pinLen', 'credId', 'notified', 'lastBackup'].forEach((k) => delete settings[k]);
    return { app: 'baisa', format: 1, version: APP_VERSION, exportedAt: new Date().toISOString(), scope: onlySpace ? 'space' : 'all', settings, data };
  }
  async function doBackup(onlySpace) {
    const b = await buildBackup(onlySpace);
    const name = onlySpace ? `baisa-space-${(spaceName(S.space) || 'space').replace(/[^\w؀-ۿ-]+/g, '-')}-${C.today()}.json` : `baisa-backup-${C.today()}.json`;
    const ok = await saveFile(new Blob([JSON.stringify(b)], { type: 'application/json' }), name);
    if (ok && !onlySpace) { S.settings.lastBackup = new Date().toISOString(); await saveSettings(); rerender(); }
  }
  function validBackup(b) {
    if (!b || b.app !== 'baisa' || !b.data || typeof b.data !== 'object') return false;
    for (const s of ['transactions', 'categories', 'spaces']) if (!Array.isArray(b.data[s])) return false;
    return b.data.transactions.every((x) => x && x.id && x.date && typeof x.baseAmount === 'number');
  }
  function decodeBackup(b) {
    const d = {};
    for (const s of DB.DATA_STORES) d[s] = Array.isArray(b.data[s]) ? b.data[s] : [];
    d.receipts = d.receipts.map((r) => ({ id: r.id, type: r.type, data: typeof r.data === 'string' ? b64ToBuf(r.data) : r.data }));
    return d;
  }
  async function restoreFrom(file) {
    let b;
    try { b = JSON.parse(await file.text()); } catch (e) { return toast(t('restoreInvalid')); }
    if (!validBackup(b)) return toast(t('restoreInvalid'));
    const mode = await dialog({ title: t('restoreMode'), msg: `${b.data.transactions.length} ${t('transactions')} · ${(b.exportedAt || '').slice(0, 10)}`,
      choices: [{ label: t('restoreMerge'), value: 'merge' }, { label: t('restoreReplace'), value: 'replace', danger: true }] });
    if (!mode) return;
    const data = decodeBackup(b);
    if (mode === 'replace') {
      if (!(await dialog({ title: t('restoreReplace'), msg: t('replaceWarn'), ok: t('confirm'), danger: true }))) return;
      const snapshot = await DB.dumpAll();
      const keepSec = {}; ['lockEnabled', 'pinHash', 'pinSalt', 'pinLen', 'credId', 'lastBackup'].forEach((k) => (keepSec[k] = S.settings[k]));
      const newSettings = Object.assign(defaults(), b.settings || {}, keepSec);
      if (!data.spaces.some((s) => s.id === newSettings.currentSpace)) newSettings.currentSpace = data.spaces[0] ? data.spaces[0].id : 'personal';
      data.meta = [{ key: 'settings', value: newSettings }];
      await DB.replaceAll(data);
      await reloadAll();
      toast(t('restoreDone'), { label: t('undo'), run: async () => { await DB.replaceAll(snapshot); await reloadAll(); } });
    } else {
      await DB.mergeAll(data);
      await reloadAll();
      toast(t('restoreDone'));
    }
  }
  async function reloadAll() {
    S.settings = Object.assign(defaults(), await DB.getMeta('settings', {}));
    S.spaces = await DB.all('spaces');
    if (!S.spaces.length) { await createSpace('personal', null); S.spaces = await DB.all('spaces'); }
    if (!S.spaces.some((s) => s.id === S.settings.currentSpace)) { S.settings.currentSpace = S.spaces[0].id; await saveSettings(); }
    await loadSpace(); applyLang(); applyTheme(); renderTabbar(); render();
  }
  function exportCSV() {
    const rows = [['Date', 'Type', 'Category', 'Description', 'Note', 'Amount', 'Currency', 'Rate to OMR', 'Amount (OMR)', 'Space', 'Recurring', 'Source']];
    S.txs.slice().sort((a, b) => (a.date < b.date ? -1 : 1)).forEach((x) => rows.push([x.date, x.type, catLabel(catOf(x.categoryId)), x.description, x.note, x.amount, x.currency, x.rate, x.baseAmount, spaceName(S.space), x.recurringId ? 'yes' : '', x.source || 'manual']));
    saveFile(new Blob(['﻿' + C.toCSV(rows)], { type: 'text/csv;charset=utf-8' }), `baisa-transactions-${C.today()}.csv`);
  }

  // =====================================================================
  // SECURITY: passcode + Face ID (WebAuthn platform authenticator)
  // =====================================================================
  async function hashPin(pin, saltB64) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: b64ToBuf(saltB64), iterations: 150000, hash: 'SHA-256' }, key, 256);
    return bufToB64(bits);
  }
  // mode: 'unlock' | 'set' | 'verify'
  function pinPad(mode) {
    return new Promise((resolve) => {
      const w = document.createElement('div');
      w.className = 'lock';
      let entry = '', stage = mode === 'set' ? 'new' : 'enter', first = '', fails = 0, blockedUntil = 0;
      const maxLen = mode === 'set' ? 6 : S.settings.pinLen || 6;
      const canBio = mode === 'unlock' && S.settings.credId;
      const title = () => (stage === 'new' ? t('newPin') : stage === 'confirm' ? t('confirmPin') : t('enterPin'));
      const draw = (msg, shake) => {
        w.innerHTML = `<div class="lock-inner ${shake ? 'shake' : ''}"><img src="icon-192.png" class="lock-logo" alt=""><h2>${esc(title())}</h2>
          <div class="dots">${Array.from({ length: maxLen }, (_, i) => `<i class="${i < entry.length ? 'on' : ''}"></i>`).join('')}</div><p class="lock-msg">${esc(msg || '')}</p>
          <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}
          ${canBio ? `<button data-k="bio" aria-label="${esc(t('useFaceId'))}">${ic('face')}</button>` : mode === 'unlock' ? '<span></span>' : `<button data-k="cancel" class="txt">${esc(t('cancel'))}</button>`}
          <button data-k="0">0</button><button data-k="del" aria-label="delete">⌫</button></div>
          ${stage === 'new' && entry.length >= 4 ? `<button class="btn primary" data-k="next">${esc(t('done'))}</button>` : ''}</div>`;
      };
      const finish = (v) => { w.classList.add('out'); setTimeout(() => w.remove(), 250); resolve(v); };
      const submit = async () => {
        if (stage === 'new') { first = entry; entry = ''; stage = 'confirm'; return draw(); }
        if (stage === 'confirm') { if (entry === first) return finish(entry); entry = ''; first = ''; stage = 'new'; return draw(t('pinMismatch'), true); }
        if (Date.now() < blockedUntil) { entry = ''; return draw(`${t('wrongPin')} · ${Math.ceil((blockedUntil - Date.now()) / 1000)}s`, true); }
        const ok = (await hashPin(entry, S.settings.pinSalt)) === S.settings.pinHash;
        if (ok) return finish(true);
        fails++; entry = ''; if (fails >= 5) blockedUntil = Date.now() + 30000 * (fails - 4);
        draw(t('wrongPin'), true);
      };
      w.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-k]'); if (!b) return;
        const k = b.dataset.k;
        if (k === 'del') entry = entry.slice(0, -1);
        else if (k === 'cancel') return finish(null);
        else if (k === 'bio') { if (await bioVerify()) return finish(true); return draw(); }
        else if (k === 'next') return submit();
        else if (/^\d$/.test(k) && entry.length < maxLen) entry += k;
        draw();
        if (stage !== 'new' && entry.length === (stage === 'confirm' ? first.length : maxLen)) setTimeout(submit, 120);
        else if (stage === 'new' && entry.length === 6) setTimeout(submit, 120);
      });
      draw();
      document.body.appendChild(w);
      if (canBio) setTimeout(async () => { if (await bioVerify()) finish(true); }, 400);
    });
  }
  async function bioRegister() {
    try {
      const cred = await navigator.credentials.create({ publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'Baisa' },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'baisa-owner', displayName: 'Baisa' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000, attestation: 'none' } });
      return cred ? b64url(cred.rawId) : null;
    } catch (e) { toast(e.message || t('faceIdUnsupported')); return null; }
  }
  async function bioVerify() {
    try {
      const a = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: fromB64url(S.settings.credId), transports: ['internal'] }], userVerification: 'required', timeout: 60000 } });
      return !!a;
    } catch (e) { return false; }
  }
  async function lockNow() {
    if (S.locked || !S.settings.lockEnabled) return;
    S.locked = true;
    document.body.classList.add('is-locked');
    while (sheets.length) closeSheet();
    await pinPad('unlock');
    S.locked = false;
    document.body.classList.remove('is-locked');
  }

  // =====================================================================
  // ACTIONS (event delegation)
  // =====================================================================
  const A = {
    closeSheet: () => closeSheet(),
    goTab: (el) => { S.tab = el.dataset.tab; render(); },
    goRecurring: () => { S.tab = 'transactions'; S.ui.txSeg = 'recurring'; render(); },
    homeMonth: (el) => { S.ui.month = C.addMonthsKey(S.ui.month, Number(el.dataset.d)); rerender(); },
    homePeriod: (el) => { S.ui.period = el.dataset.p; rerender(); },
    bMonth: (el) => { S.ui.bMonth = C.addMonthsKey(S.ui.bMonth, Number(el.dataset.d)); rerender(); },
    fab: () => {
      if (S.tab === 'budgets') return openBudgetForm();
      if (S.tab === 'savings') return openGoalForm();
      if (S.tab === 'transactions' && S.ui.txSeg === 'recurring') return openRecurringForm();
      openTxForm();
    },
    txSeg: (el) => { S.ui.txSeg = el.dataset.s; rerender(); },
    txType2: (el) => { S.ui.tx.type = el.dataset.t; S.ui.tx.cat = 'all'; rerender(); },
    txClear: () => { S.ui.tx = { q: '', type: 'all', cat: 'all', period: 'all', from: '', to: '', limit: 150 }; rerender(); },
    moreTx: () => { S.ui.tx.limit += 300; $('#txList').innerHTML = txListHTML(); },
    editTx: (el) => openTxForm(S.txs.find((x) => x.id === el.dataset.id)),
    formType: (el) => {
      F.type = el.dataset.t; F.cat = null;
      $$('.type-seg button', topSheet()).forEach((b) => { b.className = b.dataset.t === F.type ? 'on ' + F.type : ''; });
      $('#catGrid', topSheet()).innerHTML = catGrid(F.type, null);
    },
    pickCat: (el) => {
      F.cat = el.dataset.id;
      $$('.cat-pick', topSheet()).forEach((b) => b.classList.toggle('sel', b === el));
      const h = $('#avgHint', topSheet());
      if (h && el.dataset.avg != null) h.textContent = Number(el.dataset.avg) > 0 ? `${t('avg3m')}: ${money(Number(el.dataset.avg))}` : '';
    },
    pickEmoji: (el) => { F.icon = el.dataset.v; $$('.emo', topSheet()).forEach((b) => b.classList.toggle('sel', b === el)); },
    pickColor: (el) => { F.color = el.dataset.v; $$('.sw', topSheet()).forEach((b) => b.classList.toggle('sel', b === el)); },
    removeReceipt: () => { F.receiptNew = null; F.receiptRemoved = true; renderReceiptBox(); },
    viewReceipt: (el) => {
      const v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = `<img src="${el.src}" alt=""><button class="icon-btn close">${ic('x')}</button>`;
      v.onclick = () => v.remove(); document.body.appendChild(v);
    },
    deleteTx: async (el) => {
      const tx = S.txs.find((x) => x.id === el.dataset.id); if (!tx) return;
      if (!(await confirmDelete(t('deleteTxQ'), t('deleteTxMsg')))) return;
      const rc = tx.receiptId ? await DB.get('receipts', tx.receiptId) : null;
      await DB.batch([{ store: 'transactions', del: tx.id }].concat(rc ? [{ store: 'receipts', del: rc.id }] : []));
      S.txs = S.txs.filter((x) => x.id !== tx.id);
      closeSheet(); rerender();
      toast(t('deleted'), { label: t('undo'), run: async () => { await DB.batch([{ store: 'transactions', put: tx }].concat(rc ? [{ store: 'receipts', put: rc }] : [])); S.txs.push(tx); rerender(); } });
    },
    addRecurring: () => openRecurringForm(),
    editRecurring: (el, e) => { if (e.target.closest('[data-act=markPaid]')) return; openRecurringForm(S.recurring.find((x) => x.id === el.dataset.id)); },
    markPaid: (el, e) => { e.stopPropagation(); markPaid(el.dataset.id); },
    deleteRecurring: async (el) => {
      const r = S.recurring.find((x) => x.id === el.dataset.id);
      if (!(await confirmDelete(t('deleteRecurringQ'), t('deleteRecurringMsg')))) return;
      await DB.del('recurring', r.id); S.recurring = S.recurring.filter((x) => x !== r);
      closeSheet(); rerender();
      toast(t('deleted'), { label: t('undo'), run: async () => { await DB.put('recurring', r); S.recurring.push(r); rerender(); } });
    },
    exportICS: () => exportICS(),
    openSms: () => openSheet(smsInputHTML(), { tall: true }),
    smsPaste: async () => {
      try { const txt = await navigator.clipboard.readText(); const ta = $('#smsText'); ta.value = (ta.value ? ta.value + '\n-----\n' : '') + txt; }
      catch (e) { toast(t('clipboardDenied')); $('#smsText').focus(); }
    },
    smsRead: () => smsRead($('#smsText').value),
    smsBack: () => { setSheetBody(smsInputHTML()); const ta = $('#smsText'); if (ta && F.text) ta.value = F.text; },
    smsFlip: (el) => {
      const x = F.sms[Number(el.dataset.i)]; x.p.type = x.p.type === 'expense' ? 'income' : 'expense';
      x.cat = S.space.id + ':' + SMS.guessCategory(x.p); if (!S.catMap.has(x.cat)) x.cat = S.space.id + ':' + (x.p.type === 'income' ? 'otherIn' : 'other');
      setSheetBody(smsReviewHTML());
    },
    smsImport: () => smsImport(),
    smsAll: () => { const fresh = F.sms.filter((x) => !x.dup && !x.noRate); const on = !fresh.every((x) => x.include); fresh.forEach((x) => (x.include = on)); const st = $('.sheet-body', topSheet()).scrollTop; setSheetBody(smsReviewHTML()); $('.sheet-body', topSheet()).scrollTop = st; },
    addBudget: () => openBudgetForm(),
    editBudget: (el) => openBudgetForm(S.budgets.find((x) => x.id === el.dataset.id)),
    deleteBudget: async (el) => {
      const b = S.budgets.find((x) => x.id === el.dataset.id);
      if (!(await confirmDelete(t('deleteBudgetQ')))) return;
      await DB.del('budgets', b.id); S.budgets = S.budgets.filter((x) => x !== b); closeSheet(); rerender();
      toast(t('deleted'), { label: t('undo'), run: async () => { await DB.put('budgets', b); S.budgets.push(b); rerender(); } });
    },
    copyBudgets: async () => { const n = await copyBudgets(budgetsOf(C.addMonthsKey(S.ui.bMonth, -1)), S.ui.bMonth); rerender(); toast(t('copied', { n })); },
    addGoal: () => openGoalForm(),
    openGoal: (el) => openGoalDetail(el.dataset.id),
    editGoal: (el) => openGoalForm(S.goals.find((x) => x.id === el.dataset.id)),
    goalEntry: (el) => openEntryForm(el.dataset.id, el.dataset.k),
    delEntry: async (el) => {
      const e = S.goalEntries.find((x) => x.id === el.dataset.id);
      if (!(await confirmDelete(t('delete') + '?', `${t(e.kind)} · ${money(Math.abs(e.amount))}`))) return;
      await DB.del('goalEntries', e.id); S.goalEntries = S.goalEntries.filter((x) => x !== e); refreshGoalDetail(e.goalId); rerender();
    },
    deleteGoal: async (el) => {
      const g = S.goals.find((x) => x.id === el.dataset.id);
      if (!(await confirmDelete(t('deleteGoalQ'), t('deleteGoalMsg')))) return;
      const es = S.goalEntries.filter((x) => x.goalId === g.id);
      await DB.batch([{ store: 'goals', del: g.id }, ...es.map((x) => ({ store: 'goalEntries', del: x.id }))]);
      S.goals = S.goals.filter((x) => x !== g); S.goalEntries = S.goalEntries.filter((x) => x.goalId !== g.id);
      while (sheets.length) closeSheet(); rerender();
      toast(t('deleted'), { label: t('undo'), run: async () => { await DB.batch([{ store: 'goals', put: g }, ...es.map((x) => ({ store: 'goalEntries', put: x }))]); S.goals.push(g); S.goalEntries.push(...es); rerender(); } });
    },
    // settings
    editOpening: async () => {
      const v = await dialog({ title: t('openingBalance'), msg: t('openingBalanceHint'), input: { mode: 'decimal', value: S.space.opening || 0 } });
      if (v == null) return;
      const n = C.parseAmount(v); if (isNaN(n)) return toast(t('invalidAmount'));
      S.space.opening = C.round(n, 3); await DB.put('spaces', S.space); rerender();
    },
    openCategories: () => openSheet(categoriesHTML(), { tall: true }),
    editCategory: (el) => openCategoryForm(el.dataset.id ? S.catMap.get(el.dataset.id) : null, el.dataset.type),
    archiveCategory: async (el) => { const c = S.catMap.get(el.dataset.id); c.archived = !c.archived; await DB.put('categories', c); closeSheet(); setSheetBody(categoriesHTML()); },
    deleteCategory: async (el) => {
      const c = S.catMap.get(el.dataset.id);
      if (!(await confirmDelete(t('deleteCategoryQ'), t('deleteCategoryMsg')))) return;
      const fallback = S.space.id + ':' + (c.type === 'income' ? 'otherIn' : 'other');
      const ops = [{ store: 'categories', del: c.id }];
      S.txs.filter((x) => x.categoryId === c.id).forEach((x) => { x.categoryId = fallback; ops.push({ store: 'transactions', put: x }); });
      S.recurring.filter((x) => x.categoryId === c.id).forEach((x) => { x.categoryId = fallback; ops.push({ store: 'recurring', put: x }); });
      S.budgets.filter((x) => x.categoryId === c.id).forEach((x) => ops.push({ store: 'budgets', del: x.id }));
      await DB.batch(ops); await loadSpace(); closeSheet(); setSheetBody(categoriesHTML()); toast(t('deleted'));
    },
    openSpaces: () => openSheet(spacesHTML(), { tall: true }),
    newSpace: async () => {
      const name = await dialog({ title: t('newSpace'), input: { placeholder: t('name') } });
      if (!name || !name.trim()) return;
      const sp = await createSpace(DB.uid(), name.trim()); S.spaces.push(sp); setSheetBody(spacesHTML());
    },
    renameSpace: async () => {
      const name = await dialog({ title: t('edit'), input: { value: spaceName(S.space) } });
      if (!name || !name.trim()) return;
      S.space.name = name.trim(); await DB.put('spaces', S.space); setSheetBody(spacesHTML()); rerender();
    },
    switchSpace: async (el) => { S.settings.currentSpace = el.dataset.id; await saveSettings(); await loadSpace(); await processRecurring(); closeSheet(); S.ui.tx.cat = 'all'; render(); },
    deleteSpace: async (el) => {
      const sp = S.spaces.find((x) => x.id === el.dataset.id);
      const typed = await dialog({ title: t('deleteSpaceQ'), msg: `${spaceName(sp)} — ${t('typeErase')}`, input: { placeholder: 'ERASE' } });
      if (typed !== 'ERASE') return;
      const ops = [{ store: 'spaces', del: sp.id }];
      for (const s of ['categories', 'transactions', 'budgets', 'goals', 'goalEntries', 'recurring']) {
        const items = await DB.byIndex(s, 'spaceId', sp.id);
        items.forEach((x) => { ops.push({ store: s, del: x.id }); if (s === 'transactions' && x.receiptId) ops.push({ store: 'receipts', del: x.receiptId }); });
      }
      await DB.batch(ops); S.spaces = S.spaces.filter((x) => x !== sp); setSheetBody(spacesHTML()); toast(t('deleted'));
    },
    exportSpace: () => doBackup(S.space.id),
    rmCur: async (el) => { S.settings.currencies = S.settings.currencies.filter((c) => c !== el.dataset.cur); await saveSettings(); rerender(); },
    updateRates: async () => {
      toast(t('loading'));
      const wanted = S.settings.currencies.filter((c) => c !== 'OMR');
      const sources = [
        ['open.er-api.com', 'https://open.er-api.com/v6/latest/OMR', (j) => j && j.rates],
        ['fawazahmed0/currency-api', 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/omr.json', (j) => j && j.omr && Object.fromEntries(Object.entries(j.omr).map(([k, v]) => [k.toUpperCase(), v]))]
      ];
      for (const [name, url, pick] of sources) {
        try {
          const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
          const res = await fetch(url, { cache: 'no-store', signal: ctl.signal }); clearTimeout(to);
          if (!res.ok) continue;
          const perOmr = pick(await res.json()); if (!perOmr) continue;
          let n = 0;
          for (const c of wanted) if (perOmr[c] > 0) { S.settings.rates[c] = +(1 / perOmr[c]).toPrecision(6); n++; }
          // also refresh every other known currency so newly-added ones are current
          for (const c of Object.keys(I18N.CURRENCY_NAMES)) if (c !== 'OMR' && perOmr[c] > 0) S.settings.rates[c] = +(1 / perOmr[c]).toPrecision(6);
          if (!n) continue;
          S.settings.ratesUpdated = new Date().toISOString(); S.settings.ratesSource = name; await saveSettings(); rerender(); return toast(t('ratesUpdated'));
        } catch (e) { /* try next */ }
      }
      toast(t('ratesFailed'));
    },
    changePin: async () => {
      if (!(await pinPad('verify'))) return;
      const pin = await pinPad('set'); if (!pin) return;
      await setPin(pin); toast(t('saved'));
    },
    askNotif: async () => { try { await Notification.requestPermission(); } catch (e) { /* ignore */ } rerender(); runSystemAlerts(); },
    backup: () => doBackup(),
    exportCSV: () => exportCSV(),
    eraseAll: async () => {
      const typed = await dialog({ title: t('eraseQ'), msg: t('eraseMsg'), input: { placeholder: 'ERASE' }, danger: true });
      if (typed !== 'ERASE') return;
      await DB.wipe(); toast(t('erased')); setTimeout(() => location.reload(), 600);
    }
  };
  async function setPin(pin) {
    const salt = bufToB64(crypto.getRandomValues(new Uint8Array(16)));
    S.settings.pinSalt = salt; S.settings.pinHash = await hashPin(pin, salt); S.settings.pinLen = pin.length;
    await saveSettings();
  }

  const CHG = {
    lang: async (el) => { S.settings.lang = el.value; await saveSettings(); applyLang(); renderTabbar(); render(); },
    theme: async (el) => { S.settings.theme = el.value; await saveSettings(); applyTheme(); },
    weekStart: async (el) => { S.settings.weekStart = Number(el.value); await saveSettings(); },
    autoLock: async (el) => { S.settings.autoLockMin = Number(el.value); await saveSettings(); },
    warnPct: async (el) => { S.settings.warnPct = Number(el.value); await saveSettings(); },
    budgetAlerts: async (el) => { S.settings.budgetAlerts = el.checked; await saveSettings(); },
    billReminders: async (el) => { S.settings.billReminders = el.checked; await saveSettings(); },
    autoCarry: async (el) => { S.settings.autoCarry = el.checked; await saveSettings(); },
    includeReceipts: async (el) => { S.settings.includeReceipts = el.checked; await saveSettings(); },
    rate: async (el) => {
      const v = C.parseAmount(el.value);
      if (!(v > 0)) { el.value = S.settings.rates[el.dataset.cur] || ''; return toast(t('invalidAmount')); }
      S.settings.rates[el.dataset.cur] = v; S.settings.ratesSource = t('manual'); S.settings.ratesUpdated = new Date().toISOString(); await saveSettings(); toast(t('saved'));
    },
    addCur: async (el) => { if (!el.value) return; S.settings.currencies.push(el.value); if (!S.settings.rates[el.value]) S.settings.rates[el.value] = DEFAULT_RATES[el.value] || null; await saveSettings(); rerender(); },
    lock: async (el) => {
      if (el.checked) {
        const pin = await pinPad('set');
        if (!pin) { el.checked = false; return; }
        await setPin(pin); S.settings.lockEnabled = true; await saveSettings(); rerender();
      } else {
        if (!(await pinPad('verify'))) { el.checked = true; return; }
        Object.assign(S.settings, { lockEnabled: false, pinHash: null, pinSalt: null, pinLen: 0, credId: null }); await saveSettings(); rerender();
      }
    },
    faceid: async (el) => {
      if (el.checked) { const id = await bioRegister(); if (!id) { el.checked = false; return; } S.settings.credId = id; }
      else S.settings.credId = null;
      await saveSettings();
    },
    smsFile: async (el) => {
      const f = el.files && el.files[0]; el.value = ''; if (!f) return;
      const txt = await f.text();
      const fresh = SMS.parseMany(txt, { today: C.today() }).filter((p) => !S.txs.some((x) => x.smsHash === p.hash));
      if (!STATEMENT.looksLikeStatement(txt) && SMS.parseMany(txt, { today: C.today() }).length && !fresh.length) {
        S.settings.lastSmsImport = new Date().toISOString(); await saveSettings(); rerender(); return toast(t('upToDate'));
      }
      smsRead(txt);
    },
    smsInc: (el) => { F.sms[Number(el.dataset.i)].include = el.checked; const b = $('[data-act=smsImport]', topSheet()); const n = F.sms.filter((x) => x.include).length; b.disabled = !n; b.textContent = t('importN', { n: num(n) }); },
    smsCat: (el) => {
      const x = F.sms[Number(el.dataset.i)]; x.cat = el.value; x.picked = true;
      const key = x.p.merchant ? SMS.merchantKey(x.p.merchant) : null;
      if (!key) return;
      let n = 0;
      F.sms.forEach((y, j) => { if (y !== x && !y.picked && !y.dup && y.p.type === x.p.type && y.p.merchant && SMS.merchantKey(y.p.merchant) === key) { y.cat = el.value; n++; const sel = $(`select[data-chg=smsCat][data-i="${j}"]`, topSheet()); if (sel) sel.value = el.value; } });
      if (n) toast(t('appliedSame', { n: num(n) }));
    },
    stmtFile: async (el) => { const f = el.files && el.files[0]; el.value = ''; if (f) importStatementFile(f); },
    restoreFile: async (el) => { const f = el.files && el.files[0]; el.value = ''; if (f) restoreFrom(f); },
    txPeriod: (el) => { S.ui.tx.period = el.value; rerender(); },
    txCat: (el) => { S.ui.tx.cat = el.value; $('#txList').innerHTML = txListHTML(); },
    txFrom: (el) => { S.ui.tx.from = el.value; $('#txList').innerHTML = txListHTML(); },
    txTo: (el) => { S.ui.tx.to = el.value; $('#txList').innerHTML = txListHTML(); },
    formCur: (el) => {
      const form = el.form; const cur = el.value;
      if (form.rate) { form.rate.value = rateOf(cur) || ''; const rc = $('#rateCur', form); if (rc) rc.textContent = cur; }
      const a = form.amount; const v = C.parseAmount(a.value); if (v > 0) a.value = C.round(v, C.decimalsFor(cur));
      updateConv();
    },
    receiptFile: async (el) => {
      const f = el.files && el.files[0]; if (!f) return;
      F.receiptNew = await compressImage(f); F.receiptRemoved = false; renderReceiptBox();
    }
  };
  const INP = {
    txSearch: (el) => { S.ui.tx.q = el.value; S.ui.tx.limit = 150; $('#txList').innerHTML = txListHTML(); },
    conv: () => updateConv()
  };

  function bindEvents() {
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]'); if (!el) return;
      const fn = A[el.dataset.act]; if (!fn) return;
      if (el.tagName === 'A') e.preventDefault();
      fn(el, e);
    });
    document.addEventListener('change', (e) => { const el = e.target.closest('[data-chg]'); if (el && CHG[el.dataset.chg]) CHG[el.dataset.chg](el, e); });
    document.addEventListener('input', (e) => { const el = e.target.closest('[data-inp]'); if (el && INP[el.dataset.inp]) INP[el.dataset.inp](el, e); });
    document.addEventListener('submit', async (e) => {
      const form = e.target.closest('form[data-form]'); if (!form) return;
      e.preventDefault();
      const btns = $$('button[type=submit]', form); btns.forEach((b) => (b.disabled = true));
      try { await FORMS[form.dataset.form](form); } catch (err) { console.error(err); toast(String(err.message || err)); }
      finally { btns.forEach((b) => (b.disabled = false)); }
    });
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', async () => {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      if (S.settings.lockEnabled && Date.now() - hiddenAt >= S.settings.autoLockMin * 60000 && hiddenAt) await lockNow();
      if (!S.space) return;
      const td = C.today();
      if (S.ui.lastDay !== td) { S.ui.lastDay = td; S.ui.month = C.monthKey(td); S.ui.bMonth = C.monthKey(td); await autoCarryBudgets(); }
      const n = await processRecurring(); if (n || !sheets.length) rerender();
      runSystemAlerts();
    });
    $('#fab').addEventListener('click', A.fab);
  }

  // ---------- theme & language ----------
  function applyTheme() {
    const th = S.settings.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : S.settings.theme;
    document.documentElement.dataset.theme = th;
    const m = $('meta[name=theme-color]'); if (m) m.content = th === 'light' ? '#F2F2F7' : '#000000';
  }
  function applyLang() {
    const l = S.settings.lang || 'en';
    document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
    for (const k in fmtCache) delete fmtCache[k];
    document.title = t('appName');
  }

  // ---------- onboarding & sample data ----------
  function showWelcome() {
    const w = document.createElement('div'); w.className = 'welcome';
    w.innerHTML = `<div class="welcome-inner"><img src="icon-192.png" class="lock-logo big" alt="">
      <h1>Baisa <span class="ar">بيسة</span></h1><p>${esc(I18N.en.welcomeText)}</p><p dir="rtl">${esc(I18N.ar.welcomeText)}</p>
      <div class="btn-col"><button class="btn primary" data-l="en">English</button><button class="btn primary" data-l="ar">العربية</button></div>
      <label class="check"><input type="checkbox" id="wSample"> <span>${esc(I18N.en.sampleData)} · ${esc(I18N.ar.sampleData)}</span></label></div>`;
    document.body.appendChild(w);
    w.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-l]'); if (!b) return;
      S.settings.lang = b.dataset.l; await saveSettings();
      applyLang(); renderTabbar();
      if ($('#wSample').checked) await addSampleData();
      await processRecurring(); await autoCarryBudgets();
      w.classList.add('out'); setTimeout(() => w.remove(), 300);
      render();
    });
  }
  async function addSampleData() {
    let seed = 42; const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    const sp = S.space.id, cid = (k) => sp + ':' + k, td = C.today(), mk = C.monthKey(td), now = new Date().toISOString();
    const start = C.monthStart(C.addMonthsKey(mk, -3));
    const txs = [];
    const add = (type, k, amt, date, desc, cur) => {
      const c = cur || 'OMR', rate = c === 'OMR' ? 1 : S.settings.rates[c];
      txs.push({ id: DB.uid(), spaceId: sp, type, amount: amt, currency: c, rate, baseAmount: C.round(amt * rate, 3), categoryId: cid(k), description: desc, note: '', date, receiptId: null, createdAt: now, updatedAt: now });
    };
    for (let d = start; d <= td; d = C.addDays(d, 1)) {
      if (rnd() < 0.75) add('expense', 'food', C.round(1 + rnd() * 4.5, 3), d, ['Karak & sandwich', 'Lunch', 'Coffee', 'Shawarma', 'Dinner out'][Math.floor(rnd() * 5)]);
      if (C.parseDate(d).getDay() === 5) add('expense', 'groceries', C.round(14 + rnd() * 18, 3), d, 'Weekly groceries');
      if (C.parseDate(d).getDay() === 2) add('expense', 'fuel', C.round(6 + rnd() * 4, 3), d, 'Petrol');
      if (rnd() < 0.08) add('expense', 'shopping', C.round(8 + rnd() * 35, 3), d, 'Mall');
      if (rnd() < 0.05) add('expense', 'entertainment', C.round(3 + rnd() * 10, 3), d, 'Cinema');
      if (d.slice(8) === '10') add('expense', 'bills', C.round(18 + rnd() * 14, 3), d, 'Electricity & water');
    }
    add('expense', 'travel', 450, C.addDays(td, -40), 'Dubai hotel', 'AED');
    add('income', 'freelance', 120, C.addDays(td, -25), 'Design project');
    const rules = [
      ['income', 'salary', 'Salary', 950, 'OMR', 'monthly', 1, true],
      ['expense', 'housing', 'Rent', 250, 'OMR', 'monthly', 3, true],
      ['expense', 'subs', 'Streaming service', 3.5, 'OMR', 'monthly', 12, true],
      ['expense', 'bills', 'Phone plan', 10, 'OMR', 'monthly', 20, false],
      ['expense', 'health', 'Gym membership', 25, 'OMR', 'monthly', 5, true],
      ['expense', 'subs', 'Cloud storage', 2.99, 'USD', 'monthly', 15, true]
    ].map(([type, k, name, amount, currency, frequency, day, auto]) => {
      const first = C.addMonths(start, 0, day);
      return { id: DB.uid(), spaceId: sp, type, name, amount, currency, categoryId: cid(k), frequency, anchorDay: day, nextDate: auto ? first : C.addMonths(C.monthStart(mk), 0, day),
        endDate: null, autoRecord: auto, isSubscription: type === 'expense', remindDays: 2, active: true, note: '', createdAt: now };
    });
    const budgets = [];
    for (const m of [C.addMonthsKey(mk, -1), mk]) for (const [k, lim] of [['food', 90], ['groceries', 100], ['fuel', 40], ['shopping', 60], ['entertainment', 25], ['bills', 70]])
      budgets.push({ id: DB.uid(), spaceId: sp, categoryId: cid(k), month: m, limit: lim, createdAt: now });
    const g1 = { id: DB.uid(), spaceId: sp, name: 'Emergency fund', icon: '🛟', color: '#34C38F', target: 3000, deadline: null, archived: false, createdAt: start + 'T00:00:00Z' };
    const g2 = { id: DB.uid(), spaceId: sp, name: 'New laptop', icon: '💻', color: '#4CC9F0', target: 450, deadline: C.addMonths(td, 5), archived: false, createdAt: start + 'T00:00:00Z' };
    const entries = [];
    for (let i = 3; i >= 0; i--) {
      const d = C.addMonths(C.monthStart(C.addMonthsKey(mk, -i)), 0, 2); if (d > td) continue;
      entries.push({ id: DB.uid(), spaceId: sp, goalId: g1.id, amount: 150, kind: 'contribution', date: d, note: '', createdAt: now });
      entries.push({ id: DB.uid(), spaceId: sp, goalId: g2.id, amount: 40, kind: 'contribution', date: d, note: '', createdAt: now });
    }
    await DB.batch([...txs.map((x) => ({ store: 'transactions', put: x })), ...rules.map((x) => ({ store: 'recurring', put: x })), ...budgets.map((x) => ({ store: 'budgets', put: x })),
      { store: 'goals', put: g1 }, { store: 'goals', put: g2 }, ...entries.map((x) => ({ store: 'goalEntries', put: x }))]);
    S.space.opening = 600; await DB.put('spaces', S.space);
    await loadSpace();
  }

  // ---------- boot ----------
  async function boot() {
    try {
      await DB.open();
    } catch (e) {
      document.body.innerHTML = `<p style="padding:40px;color:#fff">Storage is unavailable (${esc(e.message)}). Private Browsing blocks saving data — open the app normally.</p>`;
      return;
    }
    S.settings = Object.assign(defaults(), await DB.getMeta('settings', {}));
    S.settings.rates = Object.assign({}, DEFAULT_RATES, S.settings.rates);
    applyTheme(); applyLang();
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
    S.spaces = await DB.all('spaces');
    if (!S.spaces.length) { await createSpace('personal', null); S.spaces = await DB.all('spaces'); await saveSettings(); }
    if (!S.spaces.some((s) => s.id === S.settings.currentSpace)) S.settings.currentSpace = S.spaces[0].id;
    await loadSpace();
    S.ui.lastDay = C.today();
    renderTabbar(); bindEvents();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    $('#splash') && $('#splash').remove();
    if (!S.settings.lang) return showWelcome();
    if (S.settings.lockEnabled) { S.locked = false; await lockNow(); }
    await processRecurring(); await autoCarryBudgets();
    render();
    runSystemAlerts();
  }
  // expose a tiny hook for automated tests
  self.__baisa = { S, C, t, reloadAll, buildBackup, decodeBackup, validBackup, DB };
  boot();
})();
