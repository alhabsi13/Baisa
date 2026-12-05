/* Baisa — pure calculation & date helpers (no DOM, no storage).
   Works in the browser (window.Calc) and in Node (module.exports) for tests. */
(function (root) {
  'use strict';

  // ---------- numbers & currency ----------
  const DECIMALS = { OMR: 3, KWD: 3, BHD: 3, JOD: 3, IQD: 3, LYD: 3, TND: 3, JPY: 0, KRW: 0, IDR: 0, VND: 0 };
  const decimalsFor = (cur) => (cur in DECIMALS ? DECIMALS[cur] : 2);

  function round(n, d) {
    const f = Math.pow(10, d == null ? 3 : d);
    return Math.round((Number(n) + Number.EPSILON) * f) / f;
  }

  // rates: { CUR: <base units per 1 CUR> }, base currency itself is 1
  function rateFor(cur, rates, base) {
    if (!cur || cur === (base || 'OMR')) return 1;
    const r = rates && Number(rates[cur]);
    return r > 0 ? r : null;
  }
  function toBase(amount, cur, rates, base) {
    const r = rateFor(cur, rates, base);
    if (r == null) return null;
    return round(Number(amount) * r, 3);
  }
  function parseAmount(str) {
    if (typeof str === 'number') return str;
    if (str == null) return NaN;
    // accept Arabic-Indic digits and Arabic decimal separators
    const map = { '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9,
                  '۰': 0, '۱': 1, '۲': 2, '۳': 3, '۴': 4, '۵': 5, '۶': 6, '۷': 7, '۸': 8, '۹': 9 };
    let s = String(str).trim().replace(/[٠-٩۰-۹]/g, (c) => map[c]);
    s = s.replace(/٫/g, '.').replace(/٬/g, '');
    // a single comma with no dot is a decimal comma (keypads in some regions); otherwise commas are thousands separators
    if (s.indexOf('.') === -1 && (s.match(/,/g) || []).length === 1) s = s.replace(',', '.');
    s = s.replace(/[^\d.\-]/g, '');
    if (s === '' || s === '-' || s === '.') return NaN;
    return Number(s);
  }

  // ---------- dates (all as local 'YYYY-MM-DD' strings) ----------
  const pad = (n) => String(n).padStart(2, '0');
  function fmtDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDate(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
  function today() { return fmtDate(new Date()); }
  function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return fmtDate(d); }
  function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }
  function monthKey(s) { return String(s).slice(0, 7); }
  function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); } // m: 1-12
  function monthStart(mk) { return mk + '-01'; }
  function monthEnd(mk) { const [y, m] = mk.split('-').map(Number); return mk + '-' + pad(daysInMonth(y, m)); }
  function addMonthsKey(mk, n) {
    const [y, m] = mk.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  // add months keeping the anchor day, clamped to month length (Jan 31 -> Feb 28 -> Mar 31)
  function addMonths(s, n, anchorDay) {
    const d = parseDate(s);
    const day = anchorDay || d.getDate();
    const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
    t.setDate(Math.min(day, daysInMonth(t.getFullYear(), t.getMonth() + 1)));
    return fmtDate(t);
  }
  function weekStart(s, firstDay) {
    const d = parseDate(s);
    const diff = (d.getDay() - (firstDay || 0) + 7) % 7;
    return addDays(s, -diff);
  }
  function nextOccurrence(s, freq, anchorDay) {
    switch (freq) {
      case 'weekly': return addDays(s, 7);
      case 'biweekly': return addDays(s, 14);
      case 'monthly': return addMonths(s, 1, anchorDay);
      case 'quarterly': return addMonths(s, 3, anchorDay);
      case 'yearly': return addMonths(s, 12, anchorDay);
      default: return addMonths(s, 1, anchorDay);
    }
  }
  // all occurrence dates of a rule that are due on or before `upTo`
  function dueDates(rule, upTo, max) {
    const out = [];
    let d = rule.nextDate;
    const limit = max || 400;
    while (d && d <= upTo && out.length < limit) {
      if (rule.endDate && d > rule.endDate) break;
      out.push(d);
      d = nextOccurrence(d, rule.frequency, rule.anchorDay);
    }
    return { dates: out, next: d };
  }
  function monthlyEquivalent(amount, freq) {
    const f = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 }[freq] || 1;
    return amount * f;
  }

  // ---------- aggregates ----------
  const sum = (arr, f) => arr.reduce((a, x) => a + (f ? f(x) : x), 0);
  const inRange = (txs, from, to) => txs.filter((t) => t.date >= from && t.date <= to);
  const ofType = (txs, type) => txs.filter((t) => t.type === type);
  const total = (txs, type) => round(sum(ofType(txs, type), (t) => Number(t.baseAmount) || 0), 3);

  function categoryBreakdown(txs, type) {
    const map = new Map();
    for (const t of ofType(txs, type || 'expense')) map.set(t.categoryId, (map.get(t.categoryId) || 0) + (Number(t.baseAmount) || 0));
    const tot = sum([...map.values()]);
    return [...map.entries()]
      .map(([categoryId, amt]) => ({ categoryId, total: round(amt, 3), pct: tot ? amt / tot : 0 }))
      .sort((a, b) => b.total - a.total);
  }
  function monthlySeries(txs, endMonth, n) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const mk = addMonthsKey(endMonth, -i);
      const m = txs.filter((t) => monthKey(t.date) === mk);
      out.push({ month: mk, income: total(m, 'income'), expense: total(m, 'expense') });
    }
    return out;
  }
  function dailySeries(txs, mk) {
    const [y, m] = mk.split('-').map(Number);
    const arr = new Array(daysInMonth(y, m)).fill(0);
    for (const t of txs) if (t.type === 'expense' && monthKey(t.date) === mk) arr[Number(t.date.slice(8, 10)) - 1] += Number(t.baseAmount) || 0;
    return arr.map((v) => round(v, 3));
  }
  // days elapsed in month mk as of date `asOf` (full month if past, 0 if future)
  function daysElapsed(mk, asOf) {
    const [y, m] = mk.split('-').map(Number);
    const dim = daysInMonth(y, m);
    const am = monthKey(asOf);
    if (am > mk) return dim;
    if (am < mk) return 0;
    return Number(asOf.slice(8, 10));
  }
  function monthStats(txs, mk, asOf) {
    const m = txs.filter((t) => monthKey(t.date) === mk);
    const income = total(m, 'income');
    const expense = total(m, 'expense');
    const [y, mo] = mk.split('-').map(Number);
    const dim = daysInMonth(y, mo);
    const el = daysElapsed(mk, asOf);
    const dailyAvg = el ? round(expense / el, 3) : 0;
    const projected = el ? round((expense / el) * dim, 3) : 0;
    const net = round(income - expense, 3);
    return { income, expense, net, savingsRate: income > 0 ? net / income : null, dailyAvg, projected, daysElapsed: el, daysInMonth: dim };
  }
  // Smarter month-end projection: extrapolate only variable spending, add fixed (recurring) spending as scheduled.
  // rules: recurring items; toBaseFn(rule) -> amount in base currency
  function projectMonth(txs, rules, mk, asOf, toBaseFn) {
    const m = txs.filter((t) => t.type === 'expense' && monthKey(t.date) === mk);
    const [y, mo] = mk.split('-').map(Number);
    const dim = daysInMonth(y, mo), el = daysElapsed(mk, asOf);
    const fixed = sum(m.filter((t) => t.recurringId), (t) => Number(t.baseAmount) || 0);
    const variable = sum(m.filter((t) => !t.recurringId), (t) => Number(t.baseAmount) || 0);
    if (!el) return 0;
    if (el >= dim) return round(fixed + variable, 3);
    const rest = upcoming((rules || []).filter((r) => r.type === 'expense'), addDays(asOf, 1), daysBetween(addDays(asOf, 1), monthEnd(mk)))
      .filter((u) => monthKey(u.date) === mk);
    const scheduled = sum(rest, (u) => Number(toBaseFn ? toBaseFn(u.rule) : u.rule.amount) || 0);
    return round(fixed + (variable / el) * dim + scheduled, 3);
  }
  function pctChange(cur, prev) { if (!prev) return null; return (cur - prev) / Math.abs(prev); }

  function budgetStatus(limit, spent, warnPct) {
    const pct = limit > 0 ? spent / limit : (spent > 0 ? Infinity : 0);
    const w = (warnPct == null ? 80 : warnPct) / 100;
    return { pct, remaining: round(limit - spent, 3), state: pct > 1 ? 'over' : pct >= w ? 'warn' : 'ok' };
  }

  function goalStats(goal, entries, asOf) {
    const es = entries.filter((e) => e.goalId === goal.id).sort((a, b) => (a.date < b.date ? -1 : 1));
    const saved = round(sum(es, (e) => Number(e.amount) || 0), 3);
    const target = Number(goal.target) || 0;
    const remaining = round(Math.max(0, target - saved), 3);
    const pct = target > 0 ? Math.min(1, Math.max(0, saved / target)) : 0;
    const res = { saved, remaining, pct, done: target > 0 && saved >= target, daysLeft: null, perMonthNeeded: null, perWeekNeeded: null, avgMonthly: null, etaDate: null, onTrack: null };
    if (goal.deadline) {
      res.daysLeft = daysBetween(asOf, goal.deadline);
      if (res.daysLeft > 0 && remaining > 0) {
        res.perMonthNeeded = round(remaining / (res.daysLeft / 30.4375), 3);
        res.perWeekNeeded = round(remaining / (res.daysLeft / 7), 3);
      }
    }
    // pace = net saved since the first entry (or goal creation), per month
    const start = es.length ? es[0].date : (goal.createdAt || asOf).slice(0, 10);
    const span = Math.max(1, daysBetween(start, asOf));
    if (saved > 0 && span >= 1) {
      const perDay = saved / Math.max(span, 30); // at least a month of history to avoid silly projections
      res.avgMonthly = round(perDay * 30.4375, 3);
      if (remaining > 0 && perDay > 0) res.etaDate = addDays(asOf, Math.ceil(remaining / perDay));
    }
    if (goal.deadline && remaining > 0) res.onTrack = res.etaDate ? res.etaDate <= goal.deadline : false;
    if (remaining === 0 && target > 0) res.onTrack = true;
    return res;
  }

  function availableBalance(txs, goalEntries, opening) {
    return round((Number(opening) || 0) + total(txs, 'income') - total(txs, 'expense') - sum(goalEntries, (e) => Number(e.amount) || 0), 3);
  }

  function upcoming(rules, asOf, horizonDays) {
    const end = addDays(asOf, horizonDays == null ? 30 : horizonDays);
    const out = [];
    for (const r of rules) {
      if (!r.active) continue;
      let d = r.nextDate, guard = 0;
      while (d && d <= end && guard++ < 60) {
        if (r.endDate && d > r.endDate) break;
        out.push({ rule: r, date: d, inDays: daysBetween(asOf, d) });
        d = nextOccurrence(d, r.frequency, r.anchorDay);
      }
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  function csvCell(v) {
    if (v == null) return '';
    const s = String(v);
    if (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(s)) return s;
    const formula = /^[=+\-@\t]/.test(s);
    return /[",\n\r]/.test(s) || formula ? '"' + (formula ? "'" : '') + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(rows) { return rows.map((r) => r.map(csvCell).join(',')).join('\r\n'); }

  const Calc = {
    DECIMALS, decimalsFor, round, rateFor, toBase, parseAmount,
    fmtDate, parseDate, today, addDays, daysBetween, monthKey, daysInMonth, monthStart, monthEnd, addMonthsKey, addMonths,
    weekStart, nextOccurrence, dueDates, monthlyEquivalent,
    sum, inRange, ofType, total, categoryBreakdown, monthlySeries, dailySeries, daysElapsed, monthStats, projectMonth, pctChange,
    budgetStatus, goalStats, availableBalance, upcoming, csvCell, toCSV
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Calc; else root.Calc = Calc;
})(typeof self !== 'undefined' ? self : this);
