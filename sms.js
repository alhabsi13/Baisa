/* Baisa — bank SMS parser. Runs entirely on the device; nothing is sent anywhere.
   Understands common English and Arabic bank-message wording (debits, purchases, withdrawals, transfers, credits, salary, refunds). */
(function (root) {
  'use strict';
  const AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '٫': '.', '٬': ',' };
  const CUR_ALIASES = [
    [/^(?:omr|ro|r\.o\.?|rial|riyal omani|ر\.?\s?ع\.?|ريال(?:\s*عماني)?)$/i, 'OMR'],
    [/^(?:aed|dhs?|درهم(?:\s*إماراتي)?)$/i, 'AED'], [/^(?:sar|sr|ريال\s*سعودي)$/i, 'SAR'], [/^(?:kwd|kd|دينار\s*كويتي)$/i, 'KWD'],
    [/^(?:bhd|bd|دينار\s*بحريني)$/i, 'BHD'], [/^(?:qar|qr|ريال\s*قطري)$/i, 'QAR'], [/^(?:usd|us\$|\$|دولار)$/i, 'USD'],
    [/^(?:eur|€|يورو)$/i, 'EUR'], [/^(?:gbp|£)$/i, 'GBP'], [/^(?:inr|rs\.?|₹)$/i, 'INR'], [/^(?:egp)$/i, 'EGP'], [/^(?:jod)$/i, 'JOD'],
    [/^(?:try)$/i, 'TRY'], [/^(?:pkr)$/i, 'PKR'], [/^(?:thb)$/i, 'THB'], [/^(?:myr|rm)$/i, 'MYR'], [/^(?:jpy|¥)$/i, 'JPY'],
  ];
  const CUR_RX = '(?:OMR|R\\.O\\.?|RO|ر\\.?\\s?ع\\.?|ريال(?:\\s*(?:عماني|سعودي|قطري))?|AED|DHS?|درهم|SAR|SR|KWD|KD|BHD|BD|QAR|QR|USD|US\\$|\\$|EUR|€|GBP|£|INR|Rs\\.?|₹|EGP|JOD|TRY|PKR|THB|MYR|JPY|دينار(?:\\s*(?:كويتي|بحريني))?|دولار|يورو)';
  const NUM_RX = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
  const BAL_RX = /(?:bal(?:ance)?|avl|avail(?:able)?|ledger|limit|outstanding|due|min(?:imum)?\s*amt|الرصيد|رصيد|المتاح|الحد|المستحق)[^0-9]{0,22}$/i;
  const OTP_RX = /\b(?:otp|one[\s-]?time|passcode|verification|activation code|pin)\b|رمز\s*(?:التحقق|التفعيل|المرور)|كلمة\s*المرور/i;
  const DECLINE_RX = /\b(?:declined|failed|unsuccessful|rejected|reversed?\s+failed|insufficient)\b|مرفوض|فشل|لم\s*تتم|غير\s*ناجح/i;
  const CREDIT_RX = /\b(?:credited|credit(?:ed)?\s+to|deposit(?:ed)?|received|salary|refund(?:ed)?|reversal|cashback|incoming|inward)\b|إيداع|ايداع|أودع|اضافة|إضافة|أضيف|وارد|استلام|راتب|استرداد|مسترد/i;
  const DEBIT_RX = /\b(?:debited|debit|purchase[ds]?|spent|paid|payment|withdrawn|withdrawal|atm|pos|transfer(?:red)?|charged|txn|transaction)\b|خصم|شراء|سحب|دفع|مدفوع|تحويل\s*صادر|حوالة\s*صادرة/i;
  const REFUND_RX = /\b(?:refund(?:ed)?|reversal|reversed|cashback)\b|استرداد|مسترد|عكس/i;
  const SALARY_RX = /\bsalary\b|راتب/i;
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

  function normalize(text) {
    return String(text || '').replace(/[٠-٩٫٬]/g, (c) => AR_DIGITS[c]).replace(/ |‏|‎|؜/g, ' ').replace(/[ \t]+/g, ' ').trim();
  }
  function curCode(raw) {
    const s = raw.trim();
    for (const [rx, code] of CUR_ALIASES) if (rx.test(s)) return code;
    return null;
  }
  function hash(str) { // FNV-1a, enough to recognise the same message twice
    let h = 0x811c9dc5;
    const s = normalize(str).toLowerCase().replace(/\s+/g, ' ');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return ('0000000' + (h >>> 0).toString(16)).slice(-8) + ':' + s.length;
  }

  function findAmounts(t) {
    const out = [];
    const rxs = [new RegExp(CUR_RX + '\\s*' + NUM_RX, 'gi'), new RegExp(NUM_RX + '\\s*' + CUR_RX, 'gi')];
    rxs.forEach((rx, kind) => {
      let m;
      while ((m = rx.exec(t))) {
        const numStr = kind === 0 ? m[1] : m[1];
        const curStr = kind === 0 ? m[0].slice(0, m[0].length - numStr.length) : m[0].slice(numStr.length);
        const code = curCode(curStr);
        if (!code) continue;
        const before = t.slice(Math.max(0, m.index - 30), m.index);
        out.push({ index: m.index, amount: Number(numStr.replace(/,/g, '')), currency: code, balance: BAL_RX.test(before) });
      }
    });
    // "amount 12.500" / "مبلغ 12.500" without a currency next to it
    if (!out.length) {
      const m = /(?:amount|amt|مبلغ|بمبلغ|قيمة)\s*(?:of|:)?\s*(\d+(?:\.\d+)?)/i.exec(t);
      if (m) out.push({ index: m.index, amount: Number(m[1]), currency: null, balance: false });
    }
    // de-duplicate overlapping matches (both patterns can hit "OMR 5 ... 5 OMR")
    out.sort((a, b) => a.index - b.index);
    return out.filter((a, i) => !(i && Math.abs(a.index - out[i - 1].index) < 3 && a.amount === out[i - 1].amount));
  }

  function findDate(t, fallback) {
    let m;
    const y4 = (y) => (y < 100 ? 2000 + y : y);
    const ok = (y, mo, d) => (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
    if ((m = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(t))) return ok(+m[1], +m[2], +m[3]) || fallback;
    if ((m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(t))) return ok(y4(+m[3]), +m[2], +m[1]) || fallback; // day first (GCC style)
    if ((m = /\b(\d{1,2})[\s-]?(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s,-]*(\d{2,4})?\b/i.exec(t))) {
      const y = m[3] ? y4(+m[3]) : Number((fallback || '').slice(0, 4)) || new Date().getFullYear();
      return ok(y, MONTHS[m[2].toLowerCase()], +m[1]) || fallback;
    }
    if ((m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\s+(\d{1,2}),?\s*(\d{4})?\b/i.exec(t))) {
      const y = m[3] ? +m[3] : Number((fallback || '').slice(0, 4)) || new Date().getFullYear();
      return ok(y, MONTHS[m[1].toLowerCase()], +m[2]) || fallback;
    }
    return fallback;
  }

  const STOP = '(?=\\s+(?:on|dated|date|using|with|via|card|ref|reference|from|for|at|avl|available|bal|balance|is|has|was|txn|\\d{1,2}[-/.]\\d)\\b|\\s*[.,;:|\\n]|\\s+-|$)';
  function cleanMerchant(s) {
    if (!s) return '';
    s = s.replace(/\b(?:x{2,}|\*{2,})\d*\b/gi, '').replace(/\s{2,}/g, ' ').replace(/^[\s:-]+|[\s:-]+$/g, '');
    if (/^(?:your|the|a\/c|account|card|ac|acc)\b/i.test(s) || s.length < 2) return '';
    return s.length > 40 ? s.slice(0, 40).trim() : s;
  }
  function findMerchant(t, type) {
    const tries = type === 'income'
      ? [new RegExp('\\bfrom\\s+([^\\n]{2,60}?)' + STOP, 'i'), /(?:من|المرسل)\s*:?\s*([^\n.،,]{2,40})/]
      : [new RegExp('\\b(?:at|@)\\s+([^\\n]{2,60}?)' + STOP, 'i'), new RegExp('\\b(?:merchant|to|towards|for)\\s*:?\\s+([^\\n]{2,60}?)' + STOP, 'i'),
         /(?:لدى|عند|التاجر|إلى|الى|لصالح)\s*:?\s*([^\n.،,]{2,40}?)(?=\s+(?:بتاريخ|في\s+\d|يوم|بطاقة|الرصيد|رقم)|[.،,\n]|$)/];
    for (const rx of tries) { const m = rx.exec(t); if (m) { const c = cleanMerchant(m[1]); if (c && !/^\d+(?:\.\d+)?$/.test(c)) return c; } }
    return '';
  }

  // Returns null when the text isn't a money movement (OTP, promo, failed transaction, …)
  function parseOne(raw, opts) {
    const o = opts || {};
    const t = normalize(raw);
    if (!t || OTP_RX.test(t) && !/debited|credited|خصم|إيداع/i.test(t)) return null;
    if (DECLINE_RX.test(t)) return null;
    const amounts = findAmounts(t);
    const pick = amounts.find((a) => !a.balance) || null;
    if (!pick || !(pick.amount > 0)) return null;
    const isCredit = CREDIT_RX.test(t), isDebit = DEBIT_RX.test(t);
    if (!isCredit && !isDebit) return null; // e.g. "your balance is …" or marketing
    let type = isCredit && !isDebit ? 'income' : 'expense';
    if (isCredit && isDebit) {
      // both words present: whichever appears first usually wins ("credited ... from debit card")
      const c = t.search(CREDIT_RX), d = t.search(DEBIT_RX);
      type = c < d ? 'income' : 'expense';
    }
    const strongCredit = /\b(?:received|incoming|inward|credited)\b|وارد|إيداع|ايداع/i.test(t);
    const strongDebit = /\b(?:debited|purchase[ds]?|spent|withdrawn|withdrawal|paid|charged)\b|خصم|شراء|سحب|صادر/i.test(t);
    if (strongCredit && !strongDebit) type = 'income';
    if (strongDebit && !strongCredit) type = 'expense';
    if (REFUND_RX.test(t)) type = 'income';
    const merchant = findMerchant(t, type);
    return {
      type, amount: pick.amount, currency: pick.currency || o.defaultCurrency || 'OMR', date: findDate(t, o.today), merchant,
      hint: type === 'income' ? (SALARY_RX.test(t) ? 'salary' : REFUND_RX.test(t) ? 'refund' : null) : null,
      hash: hash(raw), text: t
    };
  }

  // Split a pasted block or an inbox file into separate messages
  function split(text) {
    const s = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (!s) return [];
    if (/\n\s*(?:-{3,}|={3,}|#{3,})\s*\n/.test(s)) return s.split(/\n\s*(?:-{3,}|={3,}|#{3,})\s*\n/).map((x) => x.trim()).filter(Boolean);
    return s.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  }
  function parseMany(text, opts) {
    const out = [], seen = new Set();
    for (const chunk of split(text)) {
      const p = parseOne(chunk, opts);
      if (p && !seen.has(p.hash)) { seen.add(p.hash); out.push(p); }
    }
    return out;
  }

  // keyword → category key (default categories). Learned merchant rules take priority in the app.
  const CATEGORY_HINTS = [
    ['fuel', /shell|al\s*maha|oman\s*oil|omanoil|ahlain|petrol|fuel|adnoc|enoc|شل|المها|نفط\s*عمان|وقود|بترول/i],
    ['subs', /netflix|spotify|apple\.com\/bill|itunes|icloud|youtube|osn|shahid|disney|prime\s*video|google\s*\*|subscription|اشتراك/i],
    ['bills', /omantel|ooredoo|vodafone|nama|electric|water|bill\b|utility|awasr|منتل|عمانتل|أوريدو|اوريدو|نماء|كهرباء|مياه|فاتورة/i],
    ['groceries', /lulu|carrefour|hypermarket|supermarket|al\s*fair|nesto|safeer|spar|grocery|\bmart\b|shopping\s*cent|market|هايبر|سوبر\s*ماركت|لولو|كارفور|ميرا/i],
    ['food', /talabat|kfc|mcdonald|burger|pizza|cafe|caf[eé]|coffee|coff|starbucks|costa|tim\s*horton|restaurant|restau|shawarma|karak|\btea\b|chai|juice|broast|falafel|luqaim|luqimat|mashawi|fatayer|smasher|bakery|grill|kitchen|sweets|deliveroo|careem\s*food|hungerstation|طلبات|مطعم|مقهى|كوفي|كرك|شاي/i],
    ['transport', /otaxi|uber|careem|mwasalat|taxi|parking|car\s*wash|\bwash\b|مواصلات|تاكسي|مواقف/i],
    ['health', /pharmac|hospital|clinic|medical|dental|صيدلية|مستشفى|عيادة/i],
    ['education', /school|university|college|course|udemy|coursera|tuition|book\s*shop|bookshop|library|مدرسة|جامعة|كلية|مكتبة/i],
    ['shopping', /amazon|noon|shein|temu|aliexpress|ikea|centrepoint|max\s*fashion|h&m|zara|mall|nike|adidas|apple\.com|gadget|tech\b|zoom\s*tech|zoomtech|comput|electronic|mobile\s*shop|store|shop|أمازون|نون|متجر/i],
    ['travel', /hotel|airbnb|booking\.com|agoda|oman\s*air|salam\s*air|emirates|qatar\s*airways|flydubai|airline|طيران|فندق/i],
    ['entertainment', /cinema|vox|novo|playstation|steam|xbox|game|سينما/i],
    ['charity', /charity|zakat|donation|خيرية|زكاة|تبرع/i],
    ['housing', /rent\b|landlord|building\s*material|hardware|إيجار|ايجار/i],
  ];
  function guessCategory(p) {
    if (p.type === 'income') return p.hint === 'salary' ? 'salary' : p.hint === 'refund' ? 'refund' : 'otherIn';
    if (p.kind === 'p2p-out' || p.kind === 'transfer' || p.kind === 'atm') return 'other';
    const hay = (p.merchant || '') + ' ' + p.text;
    for (const [key, rx] of CATEGORY_HINTS) if (rx.test(p.merchant || '')) return key;
    for (const [key, rx] of CATEGORY_HINTS) if (rx.test(hay)) return key;
    if (/\batm\b|cash\s*withdrawal|سحب\s*نقدي/i.test(p.text)) return 'other';
    return 'other';
  }
  const merchantKey = (m) => normalize(m).toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

  const SMS = { normalize, parseOne, parseMany, split, hash, guessCategory, merchantKey, findAmounts, findDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = SMS; else root.SMS = SMS;
})(typeof self !== 'undefined' ? self : this);
