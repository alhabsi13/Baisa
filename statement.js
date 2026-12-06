/* Baisa — bank statement reader (PDF table text, CSV, or pasted statement text).
   Pure functions: no DOM, no network. PDF text comes from pdf.js (loaded on demand by app.js).
   Output rows use the same shape as sms.js: { type, amount, currency, date, merchant, text, hash, hint, flag } */
(function (root) {
  'use strict';
  const DATE_RX = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/;
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const AMT_RX = /^\(?-?[\d,]+\.\d{2,3}\)?(?:\s*(?:CR|DR|Cr|Dr))?$/;
  const H = {
    date: /^(?:post(?:ing)?\s*date|value\s*date|trans(?:action)?\.?\s*date|txn\.?\s*date|date|تاريخ.*|التاريخ)$/i,
    value: /value|trans|txn|العملية|القيمة/i,
    desc: /narration|description|details|particulars|remarks|transaction\s*details|البيان|التفاصيل|الوصف/i,
    debit: /^(?:debit|debits|withdrawals?|withdrawal\s*amount|dr\.?|money\s*out|paid\s*out|مدين|سحب|مسحوبات|خصم)$/i,
    credit: /^(?:credit|credits|deposits?|deposit\s*amount|cr\.?|money\s*in|paid\s*in|دائن|إيداع|ايداع|إيداعات)$/i,
    balance: /^(?:balance|running\s*balance|closing\s*balance|الرصيد)$/i,
    amount: /^(?:amount|المبلغ)$/i,
  };
  const FOOTER_RX = /discrepancy|please inform|page\s*no|statement of account|this is a computer|end of statement|carried forward|brought forward|opening balance|closing balance/i;

  const pad = (n) => String(n).padStart(2, '0');
  function toISO(s) {
    s = String(s).trim();
    let m = DATE_RX.exec(s);
    if (m) { let y = +m[3]; if (y < 100) y += 2000; const mo = +m[2], d = +m[1]; return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(mo)}-${pad(d)}` : null; }
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return `${m[1]}-${m[2]}-${m[3]}`;
    if ((m = /^(\d{1,2})[\s\-]([A-Za-z]{3})[a-z]*[\s\-,]*(\d{2,4})$/.exec(s)) && MON[m[2].toLowerCase()]) { let y = +m[3]; if (y < 100) y += 2000; return `${y}-${pad(MON[m[2].toLowerCase()])}-${pad(+m[1])}`; }
    return null;
  }
  function num(s) {
    if (s == null) return NaN;
    let t = String(s).trim(), neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    if (/\bDR$/i.test(t)) neg = true;
    t = t.replace(/\s*(CR|DR)$/i, '').replace(/,/g, '');
    if (t.startsWith('-')) { neg = !neg; t = t.slice(1); }
    const n = Number(t);
    return isNaN(n) ? NaN : neg ? -n : n;
  }
  const r3 = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000;
  function hash(str) {
    let h = 0x811c9dc5;
    const s = String(str).toLowerCase().replace(/\s+/g, ' ').trim();
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return 'st:' + ('0000000' + (h >>> 0).toString(16)).slice(-8) + ':' + s.length;
  }
  const lettersOnly = (s) => String(s || '').toUpperCase().replace(/[^A-Z؀-ۿ]/g, '');

  // ---------- narration → readable description ----------
  const CITY_TAIL = /\s+(?:AL\s?[A-Z]|MUSC|MCT|QURU|KHOU|KHOUD(?:\s+OMAN)?|SAMA|SAMAD(?:\s+OMAN)?|JARD|MAWA|BIDI|GHAL|MABE|BAHL|AZAI|SOHAR|NIZWA|SALALAH|SEEB|RUWI|BAWSHAR|OMAN|OM)$/i;
  function describe(narr, holder) {
    const n = String(narr || '').replace(/\s+/g, ' ').trim();
    const refs = n.match(/\b(?:POS[0-9A-Z]{10,}|L?FT[0-9A-Z]{8,}|CDM[0-9A-Z]{8,}|BMCT\d{6,}|[A-Z]{4}MMB\d{6,}|[A-Z]{4}\d{8,})\b/g) || [];
    let s = n
      .replace(/\b\d{3}\.[\d,]+\.\d{3}@[\d.]+\b/g, ' ')           // card FX detail "840.299.000@0.00394649"
      .replace(/\b(?:POS[0-9A-Z]{10,}|L?FT[0-9A-Z]{6,}|CDM[0-9A-Z]{8,})\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
    let kind = 'other', merchant = '', hint = null;
    let m;
    if ((m = /^POS\s*\d*\s*-?\s*(.+)$/i.exec(s))) {
      kind = 'pos';
      merchant = m[1].replace(/\s+P\.?\s?O\.?\s*BOX.*$/i, '').replace(/\s+-\s+/g, ' - ').trim();
      for (let i = 0; i < 2; i++) merchant = merchant.replace(CITY_TAIL, '').trim();
      merchant = merchant.replace(/\s+[A-Z]?\d{3,}[A-Z0-9]*$/, '').replace(/[\s\-]+$/, '').trim();
    } else if ((m = /^(?:Mobile|Online|Internet|Mbanking)\s*Payment\s+for\s+(?:[A-Z]{3,5}\d{6,}\s+)?(.+)$/i.exec(s))) {
      kind = 'p2p-out'; merchant = m[1].replace(/\s+[A-Z]{2,4}\d{6,}.*$/, '').trim();
    } else if ((m = /^(?:Mobile|Online|Internet|Mbanking)\s*Payment\s+from\s+(?:[A-Z]{3,5}\w*\d{6,}\s+)?(.*)$/i.exec(s))) {
      kind = 'p2p-in'; merchant = m[1].replace(/^(?:BM|NBO|BD|SIB|HSBC|AHLI)$/i, '').trim();
    } else if (/^(?:Easy\s*Deposit|Cash\s*Deposit|CDM)\b/i.test(s)) {
      kind = 'cash-in'; merchant = '';
    } else if (/\bATM\b|cash\s*withdrawal/i.test(s)) {
      kind = 'atm'; merchant = 'ATM';
    } else if ((m = /^(?:Transfer|Fund\s*Transfer|Own\s*Account\s*Transfer|Internal\s*Transfer)\s+(.*)$/i.exec(s))) {
      kind = 'transfer'; merchant = m[1].trim();
    } else if (/salary|payroll|راتب/i.test(s)) {
      kind = 'salary'; merchant = ''; hint = 'salary';
    } else {
      merchant = s.slice(0, 40);
    }
    if (/salary|payroll|راتب/i.test(s)) hint = 'salary';
    if (/refund|reversal|cashback/i.test(s)) hint = 'refund';
    const own = holder && lettersOnly(holder).length >= 8 && (kind === 'transfer' || kind === 'p2p-out' || kind === 'p2p-in') && lettersOnly(n).includes(lettersOnly(holder));
    return { kind, merchant: merchant.slice(0, 40), hint, own, ref: refs.join(' ') };
  }

  // ---------- PDF (positioned text items) ----------
  // pages: [[{s, x, y, w}]] — x/y in PDF units (y grows upward), as returned by pdf.js getTextContent
  function linesOf(items, tol) {
    const sorted = items.slice().sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of sorted) {
      const L = lines.length && Math.abs(lines[lines.length - 1].y - it.y) <= (tol || 2.5) ? lines[lines.length - 1] : null;
      if (L) L.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    lines.forEach((l) => l.items.sort((a, b) => a.x - b.x));
    return lines;
  }
  function findHeader(items) {
    for (const line of linesOf(items, 3)) {
      const cols = {};
      for (const it of line.items) {
        const s = it.s.trim();
        const c = { x: it.x, r: it.x + it.w, s };
        if (H.balance.test(s)) cols.balance = c;
        else if (H.debit.test(s)) cols.debit = c;
        else if (H.credit.test(s)) cols.credit = c;
        else if (H.amount.test(s)) cols.amount = c;
        else if (H.desc.test(s)) cols.desc = c;
        else if (H.date.test(s)) (cols.dates = cols.dates || []).push(c);
      }
      if (cols.dates && (cols.debit || cols.credit || cols.amount) && (cols.balance || cols.amount)) return { y: line.y, cols };
    }
    return null;
  }
  function meta(allItems) {
    const text = allItems.map((i) => i.s).join('\n');
    const holderM = /^(?:Mr|Mrs|Ms|Miss|Dr|M\/s|السيد|السيدة)\.?\s+(.{4,60})$/im.exec(text);
    const cycle = /(\d{1,2}\/\d{1,2}\/\d{4})\s*(?:to|-|–|إلى)\s*(\d{1,2}\/\d{1,2}\/\d{4})/i.exec(text);
    const bank = /bankmuscat|bank\s*muscat/i.test(text) ? 'Bank Muscat' : /nbo|national bank of oman/i.test(text) ? 'National Bank of Oman' : /bank\s*dhofar/i.test(text) ? 'Bank Dhofar'
      : /sohar\s*international|soharinternational/i.test(text) ? 'Sohar International' : /hsbc/i.test(text) ? 'HSBC' : /ahli\s*bank/i.test(text) ? 'Ahli Bank' : /nizwa/i.test(text) ? 'Bank Nizwa' : /alizz/i.test(text) ? 'Alizz Islamic Bank' : '';
    const cur = /\b(OMR|AED|SAR|USD|EUR|KWD|BHD|QAR|GBP)\b/.exec(text);
    return { holder: holderM ? holderM[1].trim() : '', from: cycle ? toISO(cycle[1]) : null, to: cycle ? toISO(cycle[2]) : null, bank, currency: cur ? cur[1] : null };
  }
  function parsePdfItems(pages, opts) {
    const o = opts || {};
    const all = pages.flat();
    const info = meta(all);
    const currency = o.currency || info.currency || 'OMR';
    const rows = [];
    let header = null;
    for (const items of pages) {
      const h = findHeader(items) || header; // later pages without a header reuse the last one
      if (!h) continue;
      header = h;
      const cols = h.cols;
      const dateCols = cols.dates.slice().sort((a, b) => a.x - b.x);
      const anchorCol = dateCols[0];
      const useCol = dateCols.find((c) => H.value.test(c.s)) || dateCols[0];
      const top = findHeader(items) ? findHeader(items).y - 3 : Infinity;
      const body = items.filter((it) => it.y < top && !FOOTER_RX.test(it.s) && it.w < 420);
      const anchors = body.filter((it) => Math.abs(it.x - anchorCol.x) < 20 && toISO(it.s)).sort((a, b) => b.y - a.y);
      if (!anchors.length) continue;
      const gap = anchors.length > 1 ? Math.min(...anchors.slice(1).map((a, i) => anchors[i].y - a.y)) : 40;
      const reach = Math.max(14, Math.min(28, gap * 0.62));
      const groups = anchors.map((a) => ({ a, items: [] }));
      for (const it of body) {
        if (anchors.includes(it)) continue;
        let best = null, bd = Infinity;
        for (const g of groups) { const d = Math.abs(g.a.y - it.y); if (d < bd) { bd = d; best = g; } }
        if (best && bd <= reach) best.items.push(it);
      }
      const amtCols = ['debit', 'credit', 'balance', 'amount'].filter((k) => cols[k]);
      const narrLeft = cols.desc ? cols.desc.x - 6 : useCol.r + 4;
      const narrRight = Math.min(...amtCols.map((k) => cols[k].x)) - 4;
      for (const g of groups) {
        const row = { postDate: toISO(g.a.s), date: null, narr: [], debit: null, credit: null, balance: null, amount: null };
        const dItem = g.items.find((it) => Math.abs(it.x - useCol.x) < 20 && toISO(it.s));
        row.date = useCol === anchorCol || !dItem ? row.postDate : toISO(dItem.s);
        for (const it of g.items.sort((a, b) => b.y - a.y || a.x - b.x)) {
          if (it === dItem) continue;
          const s = it.s.trim();
          if (AMT_RX.test(s) && it.x > narrRight - 30) {
            const right = it.x + it.w;
            let best = null, bd = Infinity;
            for (const k of amtCols) { const d = Math.min(Math.abs(cols[k].r - right), Math.abs(cols[k].x - it.x)); if (d < bd) { bd = d; best = k; } }
            if (best && bd < 60 && row[best] == null) { row[best] = num(s); continue; }
          }
          if (it.x >= narrLeft - 2 && it.x < narrRight + 2) row.narr.push(s);
        }
        rows.push(row);
      }
    }
    return finish(rows, info, currency);
  }

  // ---------- pasted statement text ----------
  function parseText(text, opts) {
    const o = opts || {};
    const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
    const info = meta(lines.map((s) => ({ s })));
    const rows = [];
    let cur = null;
    const startRx = /^(\d{1,2}\/\d{1,2}\/\d{2,4})(?:\s+(\d{1,2}\/\d{1,2}\/\d{2,4}))?\b\s*(.*)$/;
    for (const l of lines) {
      if (FOOTER_RX.test(l) || /^(?:post date|account type|iban|al mazyona|\d{10,}\s)/i.test(l)) { continue; }
      const m = startRx.exec(l);
      if (m && !/\bto\b/i.test(l)) {
        cur = { postDate: toISO(m[1]), date: toISO(m[2] || m[1]), parts: [m[3]] };
        rows.push(cur);
      } else if (cur) cur.parts.push(l);
    }
    const out = rows.map((r) => {
      const joined = r.parts.join(' ').replace(/\s+/g, ' ').trim();
      const nums = [...joined.matchAll(/(?:^|\s)(\(?-?[\d,]+\.\d{3}\)?)(?=\s|$)/g)].map((x) => ({ s: x[1], i: x.index }));
      const bal = nums.length ? num(nums[nums.length - 1].s) : null;
      const amt = nums.length > 1 ? num(nums[nums.length - 2].s) : null;
      const cut = nums.length > 1 ? nums[nums.length - 2].i : joined.length;
      return { postDate: r.postDate, date: r.date, narr: [joined.slice(0, cut)], debit: null, credit: null, balance: bal, amount: amt != null ? Math.abs(amt) : null, sideUnknown: true };
    }).filter((r) => r.amount != null);
    return finish(out, info, o.currency || info.currency || 'OMR');
  }

  // ---------- CSV ----------
  function csvRows(text) {
    const out = []; let row = [], cell = '', q = false;
    const s = String(text || '').replace(/^﻿/, '');
    const delim = (s.split('\n')[0].match(/;/g) || []).length > (s.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    return out.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
  }
  function parseCSV(text, opts) {
    const o = opts || {};
    const table = csvRows(text);
    let hi = -1, idx = {};
    for (let i = 0; i < Math.min(table.length, 30); i++) {
      const map = {};
      table[i].forEach((h, j) => {
        const s = h.replace(/\s*\(.*\)$/, '').trim();
        if (H.balance.test(s)) map.balance = j; else if (H.debit.test(s)) map.debit = j; else if (H.credit.test(s)) map.credit = j;
        else if (H.amount.test(s)) map.amount = j; else if (H.desc.test(s)) map.desc = j;
        else if (H.date.test(s)) { if (map.date == null || H.value.test(s)) map.date = j; }
      });
      if (map.date != null && (map.debit != null || map.credit != null || map.amount != null)) { hi = i; idx = map; break; }
    }
    if (hi < 0) return { rows: [], info: {}, check: null };
    const info = meta(table.slice(0, hi).flat().map((s) => ({ s })));
    const rows = table.slice(hi + 1).map((r) => {
      const date = toISO(r[idx.date]);
      if (!date) return null;
      const d = idx.debit != null ? Math.abs(num(r[idx.debit])) : NaN, c = idx.credit != null ? Math.abs(num(r[idx.credit])) : NaN;
      const a = idx.amount != null ? num(r[idx.amount]) : NaN;
      return { postDate: date, date, narr: [idx.desc != null ? r[idx.desc] : r.filter((_, j) => ![idx.date, idx.debit, idx.credit, idx.balance, idx.amount].includes(j)).join(' ')],
        debit: d > 0 ? d : (a < 0 ? -a : null), credit: c > 0 ? c : (a > 0 ? a : null), balance: idx.balance != null ? num(r[idx.balance]) : null, amount: null };
    }).filter(Boolean);
    return finish(rows, info, o.currency || info.currency || 'OMR');
  }

  // ---------- common post-processing ----------
  function finish(rows, info, currency) {
    // decide debit/credit where unknown using running balance, then verify continuity
    let prev = null, checked = 0, mismatches = 0;
    rows.forEach((r, i) => {
      if (r.sideUnknown || (r.debit == null && r.credit == null && r.amount != null)) {
        const amt = Math.abs(r.amount);
        let side = null;
        if (prev != null && r.balance != null) {
          if (Math.abs(r3(prev - amt) - r.balance) < 0.0015) side = 'debit';
          else if (Math.abs(r3(prev + amt) - r.balance) < 0.0015) side = 'credit';
        }
        if (!side && i + 1 < rows.length && r.balance != null) {
          // first row: look at what the narration says
          side = /payment\s+from|deposit|credit|received|salary|refund|transfer\s+in|إيداع|راتب/i.test(r.narr.join(' ')) ? 'credit' : 'debit';
        }
        if (!side) side = r.amount < 0 ? 'debit' : 'credit';
        r[side] = amt;
      }
      if (prev != null && r.balance != null && !isNaN(r.balance)) {
        checked++;
        const expect = r3(prev - (r.debit || 0) + (r.credit || 0));
        if (Math.abs(expect - r.balance) > 0.0015) mismatches++;
      }
      if (r.balance != null && !isNaN(r.balance)) prev = r.balance;
    });
    const seen = new Map();
    const out = [];
    for (const r of rows) {
      const narr = r.narr.join(' ').replace(/\s+/g, ' ').trim();
      const amount = r3(r.debit != null ? r.debit : r.credit != null ? r.credit : 0);
      if (!(amount > 0)) continue;
      const type = r.debit != null ? 'expense' : 'income';
      const d = describe(narr, info.holder);
      // identical rows on the same day (two coffees) are kept apart by their order
      const baseKey = [r.date, type, amount, d.ref || narr].join('|');
      const nth = (seen.get(baseKey) || 0) + 1; seen.set(baseKey, nth);
      out.push({
        type, amount, currency, date: r.date || r.postDate, merchant: d.merchant, text: narr, kind: d.kind, hint: d.hint || (d.kind === 'salary' ? 'salary' : null),
        own: !!d.own, balance: r.balance, hash: hash(baseKey + '|' + nth)
      });
    }
    return { rows: out, info, check: checked ? { checked, mismatches } : null };
  }

  const STATEMENT = { parsePdfItems, parseText, parseCSV, csvRows, describe, toISO, num, hash, findHeader, meta,
    looksLikeStatement: (t) => (String(t).match(/^\s*\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}\/\d{1,2}\/\d{4}/gm) || []).length >= 3 };
  if (typeof module !== 'undefined' && module.exports) module.exports = STATEMENT; else root.STATEMENT = STATEMENT;
})(typeof self !== 'undefined' ? self : this);
