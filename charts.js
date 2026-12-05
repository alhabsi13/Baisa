/* Baisa — tiny dependency-free SVG charts (work offline). */
(function (root) {
  'use strict';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const compact = (v) => {
    const a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
    if (a >= 1e3) return (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k';
    return a >= 10 ? Math.round(v).toString() : (+v.toFixed(1)).toString();
  };
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }

  // segments: [{value, color, label}]
  function donut(segments, opts) {
    const o = Object.assign({ size: 168, thickness: 20, gap: 0.012, top: '', bottom: '' }, opts || {});
    const r = (o.size - o.thickness) / 2, c = o.size / 2, C = 2 * Math.PI * r;
    const tot = segments.reduce((a, s) => a + s.value, 0);
    let paths = `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${o.thickness}"/>`;
    if (tot > 0) {
      let off = 0;
      const gap = segments.length > 1 ? o.gap * C : 0;
      for (const s of segments) {
        const len = (s.value / tot) * C;
        const vis = Math.max(0.5, len - gap);
        paths += `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${o.thickness}" stroke-linecap="butt"
          stroke-dasharray="${vis} ${C - vis}" stroke-dashoffset="${-off}" transform="rotate(-90 ${c} ${c})"><title>${esc(s.label || '')}</title></circle>`;
        off += len;
      }
    }
    return `<svg class="chart donut" viewBox="0 0 ${o.size} ${o.size}" width="${o.size}" height="${o.size}" role="img" dir="ltr">${paths}
      <text x="${c}" y="${c - 4}" text-anchor="middle" class="donut-top">${esc(o.top)}</text>
      <text x="${c}" y="${c + 16}" text-anchor="middle" class="donut-bottom">${esc(o.bottom)}</text></svg>`;
  }

  // groups: [{label, values:[a,b,...]}], colors: [...]
  function bars(groups, colors, opts) {
    const o = Object.assign({ w: 340, h: 170, pad: { t: 10, r: 8, b: 22, l: 34 } }, opts || {});
    const iw = o.w - o.pad.l - o.pad.r, ih = o.h - o.pad.t - o.pad.b;
    const max = niceMax(Math.max(0, ...groups.flatMap((g) => g.values)));
    const gw = iw / Math.max(1, groups.length);
    const k = groups[0] ? groups[0].values.length : 1;
    const bw = Math.min(14, (gw * 0.7) / k);
    let s = '';
    for (let i = 0; i <= 2; i++) {
      const y = o.pad.t + ih - (ih * i) / 2;
      s += `<line x1="${o.pad.l}" x2="${o.w - o.pad.r}" y1="${y}" y2="${y}" class="grid"/><text x="${o.pad.l - 6}" y="${y + 3}" text-anchor="end" class="axis">${compact((max * i) / 2)}</text>`;
    }
    groups.forEach((g, gi) => {
      const cx = o.pad.l + gw * gi + gw / 2;
      g.values.forEach((v, vi) => {
        const h = max ? (v / max) * ih : 0;
        const x = cx - (k * bw + (k - 1) * 3) / 2 + vi * (bw + 3);
        s += `<rect x="${x}" y="${o.pad.t + ih - h}" width="${bw}" height="${Math.max(h, v > 0 ? 1.5 : 0)}" rx="${Math.min(4, bw / 2)}" fill="${colors[vi]}"><title>${esc(g.label)}: ${compact(v)}</title></rect>`;
      });
      s += `<text x="${cx}" y="${o.h - 6}" text-anchor="middle" class="axis">${esc(g.label)}</text>`;
    });
    return `<svg class="chart" viewBox="0 0 ${o.w} ${o.h}" preserveAspectRatio="xMidYMid meet" role="img" dir="ltr">${s}</svg>`;
  }

  // values: [n], labels: [str] (shown sparsely), highlightIndex optional
  function area(values, labels, opts) {
    const o = Object.assign({ w: 340, h: 150, color: 'var(--accent)', pad: { t: 12, r: 8, b: 22, l: 34 }, markLast: -1, avgLine: null }, opts || {});
    const iw = o.w - o.pad.l - o.pad.r, ih = o.h - o.pad.t - o.pad.b;
    const max = niceMax(Math.max(0, ...values, o.avgLine || 0));
    const n = values.length;
    const X = (i) => o.pad.l + (n <= 1 ? iw / 2 : (iw * i) / (n - 1));
    const Y = (v) => o.pad.t + ih - (max ? (v / max) * ih : 0);
    let s = '';
    for (let i = 0; i <= 2; i++) {
      const y = o.pad.t + ih - (ih * i) / 2;
      s += `<line x1="${o.pad.l}" x2="${o.w - o.pad.r}" y1="${y}" y2="${y}" class="grid"/><text x="${o.pad.l - 6}" y="${y + 3}" text-anchor="end" class="axis">${compact((max * i) / 2)}</text>`;
    }
    const last = o.markLast >= 0 ? o.markLast : n - 1;
    const pts = values.slice(0, last + 1).map((v, i) => [X(i), Y(v)]);
    if (pts.length) {
      const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
      const id = 'g' + Math.random().toString(36).slice(2, 7);
      s += `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${o.color}" stop-opacity=".35"/><stop offset="1" stop-color="${o.color}" stop-opacity="0"/></linearGradient></defs>`;
      s += `<path d="${line} L${pts[pts.length - 1][0].toFixed(1)} ${o.pad.t + ih} L${pts[0][0].toFixed(1)} ${o.pad.t + ih} Z" fill="url(#${id})"/>`;
      s += `<path d="${line}" fill="none" stroke="${o.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      const lp = pts[pts.length - 1];
      s += `<circle cx="${lp[0]}" cy="${lp[1]}" r="3.5" fill="${o.color}" stroke="var(--card)" stroke-width="2"/>`;
    }
    if (o.avgLine) s += `<line x1="${o.pad.l}" x2="${o.w - o.pad.r}" y1="${Y(o.avgLine)}" y2="${Y(o.avgLine)}" class="avg"/>`;
    const step = Math.ceil(n / 6);
    labels.forEach((l, i) => { if (i % step === 0 || i === n - 1) s += `<text x="${X(i)}" y="${o.h - 6}" text-anchor="middle" class="axis">${esc(l)}</text>`; });
    return `<svg class="chart" viewBox="0 0 ${o.w} ${o.h}" preserveAspectRatio="xMidYMid meet" role="img" dir="ltr">${s}</svg>`;
  }

  function ring(pct, color, size) {
    const sz = size || 56, th = 6, r = (sz - th) / 2, c = sz / 2, C = 2 * Math.PI * r;
    const p = Math.max(0, Math.min(1, pct || 0));
    return `<svg viewBox="0 0 ${sz} ${sz}" width="${sz}" height="${sz}" class="ring" dir="ltr"><circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${th}"/>
      <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${color}" stroke-width="${th}" stroke-linecap="round" stroke-dasharray="${p * C} ${C}" transform="rotate(-90 ${c} ${c})"/></svg>`;
  }

  root.Charts = { donut, bars, area, ring, compact, niceMax };
})(self);
