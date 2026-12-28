// THE PICTURE ON A HANGAR'S DISPLAY (room-hangar-kiosk.js): the whole page painted on one canvas, which GLASS lays on the
// glass as part of the room. It draws what it's told and says where each button landed (`hits`); it knows no verb.
//
// The colour is the light line of the make on show (client/shared/hover-cars.js `acc`), with that maker's own emblem in
// the corner, so a one-maker showroom is in that maker's colour throughout. Anything with no maker is the hangars' cyan.
//
// ⚠ NOTHING ON THE PAGE MOVES, so it's painted, and sent to the GPU, only when what it says changes. The machine on the
// turntable isn't on it: GLASS turns that itself, over the space left for it here (hangar-kiosk-craft.js, gl/kiosk-craft.js).
// Anything that has to move belongs there, or every frame of it is a 1072 by 700 picture copied to the GPU again.
import { hoverCraft } from '../../../shared/hover-bikes.js';
import { HOVER_EMBLEMS } from '../../../shared/hover-car-emblems.js';
import { paintBench } from './hangar-kiosk-bench.js';

export const SCREEN_W = 1072, SCREEN_H = 700;
const CYAN = '#29e6ff', INK = '#05080b', WHITE = '#f2f6fa', AMBER = '#ffb030', RED = '#ff6a5a';
// where the turntable stands across the page
const CX = 336;
// the bars, in the order they're drawn
const BARS = [['speed', 'SPEED'], ['handling', 'HANDLING'], ['range', 'RANGE'], ['hull', 'HULL'], ['cargo', 'CARGO']];

// the faces: Chakra Petch for the words, Black Ops One for a name (docs/reference/fonts.md)
const TEXT = '"HK Chakra", "Segoe UI", sans-serif', NAME = '"HK Ops", "Arial Black", Impact, sans-serif';
let asked = false, faces = 0;   // `faces`: how many have arrived, since a page painted before then is in the wrong one
function askFonts() {
  if (asked || typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  asked = true;
  for (const [fam, file] of [['HK Chakra', 'chakra-petch.woff2'], ['HK Ops', 'black-ops-one.woff2']]) {
    try { const f = new FontFace(fam, `url(${new URL('../../../shared/fonts/' + file, import.meta.url)})`); document.fonts.add(f); f.load().then(() => { faces++; }).catch(() => {}); } catch { /* the fallback face */ }
  }
}
const alpha = (hex, a) => hex + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0');
const makerKey = (it) => { const k = hoverCraft(it?.look?.cls)?.maker || String(it?.maker || '').split(/\s+/)[0].toLowerCase(); return HOVER_EMBLEMS[k] ? k : null; };

export function createKioskScreen() {
  askFonts();
  const canvas = document.createElement('canvas'); canvas.width = SCREEN_W; canvas.height = SCREEN_H;
  // ⚠ KEPT IN MEMORY, NOT ON THE GPU (willReadFrequently). It's painted once and left, and a GPU canvas is wiped when the
  // GPU is short of room, as it was while the city loaded: a black page till the next key (2026-12-27)
  const g = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  let sig = null;
  const W = SCREEN_W, H = SCREEN_H;
  const P = { canvas, hits: [], painted: false };
  canvas.addEventListener?.('contextrestored', () => { sig = null; });
  let acc = CYAN;

  const font = (px, face = TEXT, weight = 600) => { g.font = `${weight} ${px}px ${face}`; };
  const text = (s, x, y, col = WHITE, align = 'left') => { g.fillStyle = col; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(s, x, y); };
  // a line cut to a width, and one shrunk to it
  const fitPx = (s, px, max, face, weight) => { font(px, face, weight); const w = g.measureText(s).width; return w > max ? Math.max(12, Math.floor(px * max / w)) : px; };
  function wrap(s, x, y, max, lead, lines, col) {
    const words = String(s).split(/\s+/), out = [];
    let line = '';
    for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; }
    if (line) out.push(line);
    if (out.length > lines) { out.length = lines; out[lines - 1] = out[lines - 1].replace(/[\s,.]*$/, '') + '…'; }
    out.forEach((l, i) => text(l, x, y + i * lead, col));
    return y + out.length * lead;
  }
  // a plate with its corners cut, as pressed steel has
  function plate(x, y, w, h, c = 12) {
    g.beginPath(); g.moveTo(x + c, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h - c); g.lineTo(x + w - c, y + h); g.lineTo(x, y + h); g.lineTo(x, y + c); g.closePath();
  }
  function emblem(key, x, y, r) {
    for (const f of HOVER_EMBLEMS[key]) {
      g.beginPath(); f.p.forEach(([a, b], i) => (i ? g.lineTo(x + a * r, y - b * r) : g.moveTo(x + a * r, y - b * r))); g.closePath();
      g.fillStyle = f.tone === 'field' ? '#11161c' : acc; g.fill();
      g.strokeStyle = g.fillStyle; g.lineWidth = 0.6; g.stroke();
    }
  }
  // (`extra`: one that isn't a button, a bar you drag or a line you type in: room-hangar-kiosk.js syncKeys)
  const hit = (id, x, y, w, h, label, off = false, extra = null) => P.hits.push({ id, x, y, w, h, label, ...(off ? { off: true } : {}), ...extra });
  function button(a, x, y, w, h, hot) {
    // (`pick`: one of two answers, filled when it's the one the next press gives)
    const lit = hot === a.id && !a.off, main = a.pick ? lit : a.main;
    plate(x, y, w, h);
    if (a.off) { g.fillStyle = 'rgba(255,255,255,0.05)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,0.16)'; }
    else if (main) { g.fillStyle = lit && !a.pick ? '#ffffff' : acc; g.fill(); g.strokeStyle = '#ffffff'; }
    else { g.fillStyle = alpha(acc, lit ? 0.3 : 0.1); g.fill(); g.strokeStyle = alpha(acc, 0.7); }
    g.lineWidth = 2; g.stroke();
    const col = a.off ? 'rgba(255,255,255,0.4)' : main ? INK : WHITE;
    if (a.price) {
      const sub = a.off ? `${a.price} · ${a.why || 'NOT ENOUGH CREDITS'}` : a.price;
      font(30, TEXT, 700); text(a.label, x + w / 2, y + h * 0.46, col, 'center');
      font(fitPx(sub, 22, w - 28, TEXT, 600), TEXT, 600); text(sub, x + w / 2, y + h * 0.82, col, 'center');
    } else { font(fitPx(a.label, 28, w - 32, TEXT, 700), TEXT, 700); text(a.label, x + w / 2, y + h / 2 + 10, col, 'center'); }
    hit(a.id, x, y, w, h, a.price ? `${a.label} ${a.price}` : a.label, a.off);
  }

  // the pens the service page is drawn with (hangar-kiosk-bench.js)
  const KIT = { g, W, H, font, text, fitPx, wrap, plate, hit, alpha, INK, WHITE, AMBER, RED, TEXT, NAME };

  /** The page as it stands: `S` is room-hangar-kiosk.js paint's. True when it was painted again. */
  P.paint = (S) => {
    const dots = S.busy || S.svc?.line?.busy ? 1 + Math.floor(S.now / 500) % 3 : 0, says = JSON.stringify([{ ...S, now: 0 }, dots, faces]);
    if (says === sig) return false;
    sig = says; page(S, dots);
    return (P.painted = true);
  };
  /** The light line of the page as it stands, 0 to 1 a channel. */
  P.accent = () => [1, 3, 5].map((i) => parseInt(acc.slice(i, i + 2), 16) / 255);

  // the page a sale ends on: what you bought and for how much, then where it is and the way to it
  function receipt(R, x0, w0) {
    const buy = R.kind === 'buy', nm = R.name.toUpperCase(), word = buy ? 'SOLD' : 'HIRED';
    font(25, TEXT, 700);
    const tag = g.measureText(word).width + 36;
    plate(x0, 104, tag, 40, 9); g.fillStyle = acc; g.fill(); text(word, x0 + tag / 2, 133, INK, 'center');
    font(fitPx(nm, 52, w0, NAME, 400), NAME, 400); text(nm, x0, 200, WHITE);
    const facts = [R.tail, buy ? `${R.paid} paid` : R.paid?.toLowerCase()].filter(Boolean).join(' · ');
    font(fitPx(facts, 21, w0, TEXT, 600), TEXT, 600); text(facts, x0, 232, acc);
    g.fillStyle = alpha(acc, 0.12); g.fillRect(x0, 262, w0, 250); g.fillStyle = acc; g.fillRect(x0, 262, 4, 250);
    font(17, TEXT, 600); text('WHERE TO FIND IT', x0 + 22, 294, 'rgba(226,234,242,0.7)');
    font(30, TEXT, 700); const y = wrap(R.where, x0 + 22, 334, w0 - 40, 36, 3, WHITE);
    if (R.how) { font(21, TEXT, 500); wrap(R.how, x0 + 22, y + 6, w0 - 40, 28, 4, 'rgba(226,234,242,0.9)'); }
  }

  function page(S, dots) {
    const it = S.item, key = makerKey(it || S.shop[0]), V = S.svc || null, sold = !V && S.sold || null;
    acc = hoverCraft((it || S.shop[0])?.look?.cls)?.acc || CYAN;
    P.hits = [];
    g.fillStyle = INK; g.fillRect(0, 0, W, H);

    // ── the stage: a floor of light under the one on show, and its name very large behind it ──
    const cx = CX, cy = 330;
    let r = g.createRadialGradient(cx, cy, 20, cx, cy, 430);
    r.addColorStop(0, alpha(acc, 0.24)); r.addColorStop(1, alpha(acc, 0));
    g.fillStyle = r; g.fillRect(0, 84, 680, H - 84);
    g.save(); g.beginPath(); g.rect(0, 84, 664, 450); g.clip();
    const ghost = (sold?.name || it?.name || '').toUpperCase();
    if (ghost) { font(fitPx(ghost, 210, 640, NAME, 400), NAME, 400); text(ghost, cx, 268, alpha(acc, 0.09), 'center'); }
    g.translate(cx, 446); g.scale(1, 0.27);
    for (const [rad, a, lw] of [[290, 0.55, 5], [262, 0.2, 2], [205, 0.14, 2]]) { g.beginPath(); g.arc(0, 0, rad, 0, 7); g.strokeStyle = alpha(acc, a); g.lineWidth = lw; g.stroke(); }
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * 268, Math.sin(a) * 268); g.lineTo(Math.cos(a) * 284, Math.sin(a) * 284); g.strokeStyle = alpha(acc, 0.8); g.lineWidth = 6; g.stroke(); }
    // its shadow on the table
    r = g.createRadialGradient(0, 0, 30, 0, 0, 230); r.addColorStop(0, 'rgba(0,0,0,0.75)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    if (it) { g.fillStyle = r; g.beginPath(); g.arc(0, 0, 230, 0, 7); g.fill(); }
    g.restore();

    // ── the head: whose screen it is, and the two lists ──
    g.fillStyle = '#0c1116'; g.fillRect(0, 0, W, 84);
    g.fillStyle = acc; g.fillRect(0, 82, W, 3);
    let hx = 32;
    if (key) { emblem(key, 58, 42, 29); hx = 104; }
    // at the service desk it's her name and what she is; what you have to spend is by the way back
    const maker = (V ? V.tail || S.label : it?.maker || S.shop[0]?.maker || '').toUpperCase(), under = V ? V.type || 'SERVICE' : S.label;
    font(fitPx(maker || S.label, 30, V ? 470 : 600, NAME, 400), NAME, 400); text(maker || S.label, hx, maker ? 44 : 53, WHITE);
    if (maker) { font(17, TEXT, 600); text(under, hx, 67, alpha(acc, 0.8)); }
    if (V) {
      if (V.cash) { font(24, TEXT, 700); text(V.cash, W - 208, 51, WHITE, 'right'); }
      plate(W - 186, 20, 154, 46, 9); g.fillStyle = alpha(acc, S.hot === 'back' ? 0.32 : 0.08); g.fill(); g.strokeStyle = S.hot === 'back' ? WHITE : alpha(acc, 0.6); g.lineWidth = 1.5; g.stroke();
      font(21, TEXT, 700); text('BACK', W - 109, 50, WHITE, 'center'); hit('back', W - 186, 20, 154, 46, V.mixing ? 'Back to the page' : 'Back to the list');
    }
    const tabs = V ? [] : [...(S.shop.length ? [['shop', 'FOR SALE', S.shop.length]] : []), ['mine', 'YOURS', S.mine]];
    let tx = W - 32 - tabs.length * 176 + 10;
    for (const [id, label, n] of tabs) {
      const on = S.tab === id;
      plate(tx, 20, 166, 46, 9);
      g.fillStyle = on ? acc : alpha(acc, S.hot === 'tab:' + id ? 0.28 : 0.08); g.fill();
      g.strokeStyle = alpha(acc, 0.6); g.lineWidth = 1.5; g.stroke();
      font(21, TEXT, 700); text(`${label}  ${n}`, tx + 83, 50, on ? INK : WHITE, 'center');
      hit('tab:' + id, tx, 20, 166, 46, `${label}, ${n}`);
      tx += 176;
    }

    // ── which of them, and the way to the next ──
    if (V ? V.many : S.list.length > 1 && !sold) {
      for (const [id, x, d] of [['prev', 24, -1], ['next', 600, 1]]) {
        plate(x, 268, 52, 84, 10); g.fillStyle = alpha(acc, S.hot === id ? 0.34 : 0.1); g.fill(); g.strokeStyle = alpha(acc, 0.6); g.lineWidth = 2; g.stroke();
        g.beginPath(); g.moveTo(x + 26 - d * 9, 292); g.lineTo(x + 26 + d * 11, 310); g.lineTo(x + 26 - d * 9, 328); g.closePath(); g.fillStyle = WHITE; g.fill();
        hit(id, x, 268, 52, 84, id === 'prev' ? 'Previous' : 'Next');
      }
      if (!V && S.list.length <= 12) S.list.forEach((_, i) => {
        const x = cx + (i - (S.list.length - 1) / 2) * 34;
        g.fillStyle = i === S.idx ? acc : alpha(acc, 0.28); g.fillRect(x - 12, 520, 24, 5);
        hit('at:' + i, x - 16, 508, 32, 28, `Number ${i + 1}`);
      });
    }

    // ── what it is ──
    const x0 = 684, w0 = W - 32 - x0;
    P.bottom = 0;
    if (V) P.bottom = paintBench({ ...KIT, acc }, S);
    else if (sold) receipt(sold, x0, w0);
    else if (it) {
      const nm = it.name.toUpperCase(), px = fitPx(nm, 52, w0, NAME, 400);
      font(px, NAME, 400); text(nm, x0, 152, WHITE);
      const facts = S.where ? S.where : [it.seats ? `${it.seats} seat${it.seats > 1 ? 's' : ''}` : '', it.fuel ? (it.fuel === 'charge' ? 'runs on charge' : String(it.fuel).replace(/_/g, ' ')) : ''].filter(Boolean).join(' · ');
      font(fitPx(facts, 21, w0, TEXT, 600), TEXT, 600); text(facts, x0, 184, acc);
      let y = 222;
      if (it.feel) { font(20, TEXT, 500); y = wrap(it.feel, x0, y, w0, 26, 6, 'rgba(226,234,242,0.86)'); }
      // each bar against the best on this dealer's list
      if (it.stats) {
        y = Math.max(y + 12, 372);
        for (const [k, label] of BARS) {
          const best = Math.max(...S.shop.map((q) => Number(q.stats?.[k]) || 0)), v = Number(it.stats[k]) || 0;
          if (best <= 0) continue;
          font(17, TEXT, 600); text(label, x0, y + 13, 'rgba(226,234,242,0.7)');
          const bx = x0 + 112, bw = w0 - 112, n = 16, on = Math.round(Math.max(0, v) / best * n);
          for (let i = 0; i < n; i++) { g.fillStyle = i < on ? acc : alpha(acc, 0.15); g.fillRect(bx + i * bw / n, y, bw / n - 4, 14); }
          y += 29;
        }
      }
    } else {
      font(34, TEXT, 700);
      text(S.reading ? 'Reading the field' : S.tab === 'shop' ? 'Nothing for sale here' : 'Nothing of yours here', cx, 320, WHITE, 'center');
    }

    // ── what you can do about it ──
    const by = 560, bh = 78;
    g.fillStyle = 'rgba(12,17,22,0.92)'; g.fillRect(0, 542, W, H - 542);
    g.fillStyle = alpha(acc, 0.45); g.fillRect(0, 542, W, 2);
    const said = V ? V.line : S.ask ? { text: S.ask.text, ask: true } : S.note, asking = V ? V.ask : !!S.ask;
    const line = S.busy ? S.busy + '.'.repeat(dots) : said ? said.text + (said.busy ? '.'.repeat(dots) : '') : '';
    const A = S.acts;
    let bx = W - 32;
    const widths = A.map((a) => (a.id === 'no' ? 150 : a.id === 'yes' || a.main ? (asking || !a.price ? 300 : V ? 290 : 330) : a.price ? (V ? 250 : 280) : V ? 200 : 220));
    for (let i = A.length - 1; i >= 0; i--) { bx -= widths[i]; button(A[i], bx, by, widths[i], bh, S.hot); bx -= 16; }
    if (line) {
      const col = said?.bad ? RED : asking ? AMBER : WHITE, px = fitPx(line, 28, bx - 40, TEXT, 700);
      // one that would be too small to read on one line goes on three
      if (px >= 21) { font(px, TEXT, 700); text(line, 32, by + 48, col); } else { font(20, TEXT, 600); wrap(line, 32, by + 22, bx - 40, 25, 3, col); }
    } else if (it && !S.busy && !A.length && S.where) { font(24, TEXT, 600); text(S.where, 32, by + 47, 'rgba(226,234,242,0.8)'); }

    // ── the keys ──
    font(18, TEXT, 600);
    const lead = A.find((a) => a.main && !a.off), hint = !S.using ? 'Walk up and press F to use the screen'
      : V ? (asking ? 'A D  choose   ·   ENTER  press' : 'Q E  jobs   ·   W S  move   ·   A D  change   ·   ENTER  press')
      : S.ask ? 'ENTER yes  ·  ESC no'
        : [S.list.length > 1 && !sold ? 'A D  look through them' : '', tabs.length > 1 ? 'Q E  switch list' : '', lead ? `ENTER  ${lead.label.toLowerCase()}` : '', A.some((a) => a.id === 'rent' && !a.off) ? 'H  hire' : ''].filter(Boolean).join('   ·   ');
    text(hint, 32, 676, 'rgba(226,234,242,0.6)');
    if (S.using) {
      const lit = S.hot === 'leave';
      if (V) text(asking ? 'ESC  no' : 'ESC  back', W - 32, 676, 'rgba(226,234,242,0.75)', 'right');
      else {   // the way out, a key you can see is one: it was a line of small print till 2026-12-28
        const w = 214, x = W - 32 - w;
        plate(x, 649, w, 42, 9); g.fillStyle = alpha(acc, lit ? 0.34 : 0.1); g.fill(); g.strokeStyle = lit ? WHITE : alpha(acc, 0.7); g.lineWidth = 1.5; g.stroke();
        font(20, TEXT, 700); text(S.ask ? 'STEP BACK' : 'STEP BACK  ·  ESC', x + w / 2, 677, WHITE, 'center');
        hit('leave', x, 649, w, 42, 'Step back from the screen');
      }
    }
    // the glass: a sheen across it, and its lines
    r = g.createLinearGradient(0, 0, W, H);
    r.addColorStop(0, 'rgba(255,255,255,0.05)'); r.addColorStop(0.35, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,0.1)'; for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
  }
  return P;
}
