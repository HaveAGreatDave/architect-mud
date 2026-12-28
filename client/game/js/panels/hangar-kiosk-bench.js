// THE SERVICE PAGE ON A HANGAR'S DISPLAY, painted: the jobs along the top, and the open job's rows down the panel beside
// the machine. What's on it is hangar-kiosk-service.js `view`; the canvas and its pens are hangar-kiosk-screen.js's.
// Each kind of row is a pen here (ROWS), so a new job is only rows. Nothing on it moves, as on the rest of the page.

// the panel the rows go down, and the top of the stage under the jobs
export const PANEL = { x: 676, y: 146, w: 364, bottom: 536 }, STAGE_TOP = 138;
const DIM = 'rgba(226,234,242,0.62)', SOFT = 'rgba(226,234,242,0.86)', EDGE = 'rgba(255,255,255,0.28)';

export function paintBench(k, S) {
  const { g, text, font, fitPx, wrap, plate, hit, alpha, acc, INK, WHITE, AMBER, RED, TEXT, NAME } = k, V = S.svc, hot = S.hot;
  const TONE = { bad: RED, warn: AMBER, ok: acc };
  const X = PANEL.x, W = PANEL.w;
  // a plate you can press: lit under the pointer or the keys, filled when it's the one that's on
  function key(id, x, y, w, h, { on = false, off = false, cut = 8 } = {}) {
    const lit = hot === id && !off;
    plate(x, y, w, h, cut);
    g.fillStyle = on ? acc : off ? 'rgba(255,255,255,0.04)' : alpha(acc, lit ? 0.32 : 0.09); g.fill();
    g.strokeStyle = lit ? WHITE : off ? 'rgba(255,255,255,0.14)' : alpha(acc, 0.55); g.lineWidth = lit ? 2.5 : 1.5; g.stroke();
    return on ? INK : off ? 'rgba(255,255,255,0.38)' : WHITE;
  }
  const line = (s, x, y, max, px, col, align = 'left', weight = 600) => { font(fitPx(String(s), px, max, TEXT, weight), TEXT, weight); text(s, x, y, col, align); };
  const chip = (hex, x, y, w, h) => { g.fillStyle = hex; g.fillRect(x, y, w, h); g.strokeStyle = EDGE; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); };
  const band = (list, x, y, w, h) => { const n = list.length || 1; list.forEach((c, i) => { g.fillStyle = c; g.fillRect(x + i * w / n, y, w / n + 0.5, h); }); g.strokeStyle = EDGE; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); };
  const arrow = (x, y, d, col) => { g.beginPath(); g.moveTo(x - d * 5, y - 8); g.lineTo(x + d * 6, y); g.lineTo(x - d * 5, y + 8); g.closePath(); g.fillStyle = col; g.fill(); };

  // each row is painted at `y` and answers with where the next one starts
  const ROWS = {
    say(r, y) { const px = r.px || 19, lead = Math.round(px * 1.32); font(px, TEXT, 500); return wrap(r.text, X, y + px, W, lead, r.lines || 4, r.dim ? DIM : SOFT) - px + 12; },
    head(r, y) { chip(r.hex, X, y + 2, 34, 34); font(24, TEXT, 700); text(r.text, X + 46, y + 28, WHITE); font(18, TEXT, 600); text(r.hex.toUpperCase(), X + W, y + 27, DIM, 'right'); return y + 48; },
    gauge(r, y) {
      const col = TONE[r.tone] || acc;
      font(58, NAME, 400); text(`${Math.round(r.pct)}%`, X, y + 50, col);
      font(19, TEXT, 700); text(r.label, X + W, y + 48, DIM, 'right');
      g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(X, y + 62, W, 14);
      g.fillStyle = col; g.fillRect(X, y + 62, W * Math.max(0, Math.min(100, r.pct)) / 100, 14);
      g.fillStyle = 'rgba(0,0,0,0.55)'; for (const q of [0.25, 0.5, 0.75]) g.fillRect(X + W * q, y + 62, 2, 14);
      return y + 92;
    },
    slider(r, y) {
      const t = (r.value - r.min) / ((r.max - r.min) || 1), lit = hot === r.id;
      font(18, TEXT, 700); text(r.label, X, y + 16, WHITE);
      const lw = g.measureText(r.label).width;
      if (r.lo) line(`${r.lo} to ${r.hi}`, X + lw + 12, y + 16, W - lw - 76, 15, DIM, 'left', 500);
      if (r.text) { font(18, TEXT, 700); text(r.text, X + W, y + 16, acc, 'right'); }
      const ty = y + 25, th = 10;
      if (r.stops) { const q = g.createLinearGradient(X, 0, X + W, 0); r.stops.forEach((c, i) => q.addColorStop(i / (r.stops.length - 1), c)); g.fillStyle = q; } else g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(X, ty, W, th);
      if (r.mid) { g.fillStyle = alpha(acc, 0.85); g.fillRect(X + W * Math.min(0.5, t), ty, W * Math.abs(t - 0.5), th); g.fillStyle = EDGE; g.fillRect(X + W / 2 - 1, ty - 3, 2, th + 6); }
      g.fillStyle = WHITE; g.fillRect(X + W * t - 6, ty - 6, 12, th + 12);
      if (lit) { g.strokeStyle = acc; g.lineWidth = 3; g.strokeRect(X + W * t - 9, ty - 9, 18, th + 18); }
      // (its grip is 16 px wide, so this box's grip runs from one end of the bar to the other)
      hit(r.id, X - 8, y + 14, W + 16, 32, r.label, false, { kind: 'range', min: r.min, max: r.max, step: r.step, value: r.value, says: r.text || '' });
      return y + 47;
    },
    bars(r, y) {
      const bx = X + 92, bw = W - 92 - 46;
      for (const q of r.rows) {
        const lo = Math.min(q.v, q.from), d = Math.round(q.v - q.from);
        font(15, TEXT, 600); text(q.label, X, y + 12, DIM);
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(bx, y + 1, bw, 11);
        g.fillStyle = alpha(acc, 0.42); g.fillRect(bx, y + 1, bw * lo / 100, 11);
        if (d) { g.fillStyle = d > 0 ? acc : RED; g.fillRect(bx + bw * lo / 100, y + 1, bw * Math.abs(q.v - q.from) / 100, 11); }
        font(16, TEXT, 700); text(d ? (d > 0 ? '+' : '') + d : '0', X + W, y + 12, d > 0 ? acc : d < 0 ? RED : DIM, 'right');
        y += 21;
      }
      return y + 6;
    },
    cards(r, y) {
      const gap = 8, cw = (W - gap * (r.cols - 1)) / r.cols, h = r.h;
      r.items.forEach((q, i) => {
        const x = X + (i % r.cols) * (cw + gap), y0 = y + Math.floor(i / r.cols) * (h + gap), w = cw - (q.drop ? h + 6 : 0), col = key(q.id, x, y0, w, h, { on: q.on, off: q.off });
        if (r.cols > 1) {
          band(q.band || [], x + 10, y0 + 10, w - 20, 22);
          line((q.star ? '★ ' : '') + q.label, x + 10, y0 + 51, w - 20, 18, col, 'left', 700); line(q.sub || '', x + 10, y0 + 69, w - 20, 14, q.on ? INK : DIM, 'left', 500);
        } else {
          let tx = x + 14;
          if (q.band) { band(q.band, x + 12, y0 + 10, 64, h - 20); tx = x + 88; }
          let sw = 0;
          if (q.side) { font(17, TEXT, 600); sw = Math.min(w * 0.56, g.measureText(q.side).width); line(q.side, x + w - 14, y0 + h / 2 + 6, w * 0.56, 17, q.on ? INK : q.off ? col : acc, 'right'); }
          line(q.label, tx, y0 + h / 2 + 6, x + w - tx - 24 - sw, 19, col, 'left', 700);
        }
        hit(q.id, x, y0, w, h, [q.label, q.sub, q.side].filter(Boolean).join(', '), q.off);
        if (q.drop) { const c = key(q.drop.id, x + cw - h, y0, h, h); font(20, TEXT, 700); text('✕', x + cw - h / 2, y0 + h / 2 + 7, c, 'center'); hit(q.drop.id, x + cw - h, y0, h, h, q.drop.label); }
      });
      return y + Math.ceil(r.items.length / r.cols) * (h + gap) + 2;
    },
    swatches(r, y) {
      const gap = 8, cw = (W - gap) / 2, h = 44;
      r.items.forEach((q, i) => {
        const x = X + (i % 2) * (cw + gap), y0 = y + Math.floor(i / 2) * (h + gap), col = key(q.id, x, y0, cw, h);
        chip(q.hex, x + 9, y0 + 8, 28, 28);
        if (q.own) { g.fillStyle = acc; g.fillRect(x + cw - 9, y0 + 6, 4, h - 12); }
        line(q.label, x + 46, y0 + 28, cw - 60, 18, col, 'left', 700);
        hit(q.id, x, y0, cw, h, `${q.label}, ${q.hex}`);
      });
      return y + Math.ceil(r.items.length / 2) * (h + gap) + 2;
    },
    shelf(r, y) {
      const gap = 6, cw = (W - gap * (r.cols - 1)) / r.cols, h = 34;
      r.items.forEach((q, i) => {
        const x = X + (i % r.cols) * (cw + gap), y0 = y + Math.floor(i / r.cols) * (h + gap);
        chip(q.hex, x, y0, cw, h);
        if (q.on || hot === q.id) { g.strokeStyle = hot === q.id ? WHITE : acc; g.lineWidth = 3; g.strokeRect(x - 1, y0 - 1, cw + 2, h + 2); }
        hit(q.id, x, y0, cw, h, q.hex);
      });
      return y + Math.ceil(r.items.length / r.cols) * (h + gap) + 6;
    },
    step(r, y) {
      const h = 44, lx = 98, bx = X + lx, bw = W - lx, lit = hot === r.id + ':on' || hot === r.id + ':back';
      line(r.label, X, y + 28, lx - 10, 18, WHITE, 'left', 700);
      plate(bx, y, bw, h, 8); g.fillStyle = alpha(acc, lit ? 0.24 : 0.09); g.fill(); g.strokeStyle = lit ? WHITE : alpha(acc, 0.55); g.lineWidth = lit ? 2.5 : 1.5; g.stroke();
      arrow(bx + 20, y + h / 2, -1, hot === r.id + ':back' ? WHITE : acc); arrow(bx + bw - 20, y + h / 2, 1, hot === r.id + ':on' ? WHITE : acc);
      line(r.value, bx + bw / 2, y + 28, bw - 78, 18, WHITE, 'center');
      hit(r.id + ':back', bx, y, 42, h, `${r.label}: ${r.value}. The one before`); hit(r.id + ':on', bx + 42, y, bw - 42, h, `${r.label}: ${r.value}. The next one`);
      return y + h + 8;
    },
    field(r, y) {
      const h = 44, lx = 128, bx = X + lx, bw = W - lx, lit = hot === r.id, at = S.typing === r.id;
      line(r.label, X, y + 28, lx - 10, 18, WHITE, 'left', 700);
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(bx, y, bw, h); g.strokeStyle = lit || at ? WHITE : alpha(acc, 0.55); g.lineWidth = lit || at ? 2.5 : 1.5; g.strokeRect(bx, y, bw, h);
      font(fitPx(r.value || r.hint || 'type it here', 19, bw - 30, TEXT, 600), TEXT, 600); text(r.value || (at ? '' : r.hint || 'type it here'), bx + 12, y + 28, r.value ? WHITE : DIM);
      if (at) { const w = r.value ? g.measureText(r.value).width : 0; g.fillStyle = acc; g.fillRect(bx + 14 + w, y + 11, 3, 22); }
      hit(r.id, bx, y, bw, h, r.label, false, { kind: 'text', max: r.max || 16, value: r.value || '' });
      return y + h + 8;
    },
    pager(r, y) {
      const h = 32;
      for (const [d, id, x] of [[-1, r.id + ':back', X], [1, r.id + ':on', X + W - 64]]) { const off = d < 0 ? r.i === 0 : r.i === r.n - 1, col = key(id, x, y, 64, h, { off, cut: 7 }); arrow(x + 32, y + h / 2, d, col); hit(id, x, y, 64, h, d < 0 ? 'The page before' : 'The next page', off); }
      font(17, TEXT, 600); text(`${r.i + 1} of ${r.n}`, X + W / 2, y + 22, DIM, 'center');
      return y + h + 10;
    },
  };

  // ── the jobs ──
  const n = V.jobs.length, gap = 8, jw = n ? Math.min(148, (k.W - 48 - gap * (n - 1)) / n) : 0;
  V.jobs.forEach((j, i) => {
    const x = 24 + i * (jw + gap), id = 'job:' + j.id, col = key(id, x, 94, jw, 38, { on: j.on });
    line(j.label, x + jw / 2, 119, jw - 34, 18, col, 'center', 700);
    if (j.tone) { g.fillStyle = j.on ? INK : TONE[j.tone]; g.beginPath(); g.arc(x + jw - 13, 107, 4.5, 0, 7); g.fill(); }
    hit(id, x, 94, jw, 38, j.label);
  });
  // ── the open job ──
  let y = PANEL.y;
  if (V.subs.length) {
    const sw = (W - 6 * (V.subs.length - 1)) / V.subs.length;
    V.subs.forEach((s, i) => { const x = X + i * (sw + 6), col = key(s.id, x, y, sw, 34, { on: s.on, cut: 7 }); line(s.label, x + sw / 2, y + 23, sw - 12, 16, col, 'center', 700); hit(s.id, x, y, sw, 34, s.label); });
    y += 44;
  }
  for (const r of V.rows) y = ROWS[r.t](r, y);
  if (V.reading) { font(30, TEXT, 700); text(V.line && !V.line.busy ? '' : 'Reading her sheet', 336, 320, WHITE, 'center'); }
  return y;
}
