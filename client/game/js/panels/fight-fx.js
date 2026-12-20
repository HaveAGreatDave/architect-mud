// FIGHT FX: how a blow looks when it lands, drawn on the fight overlay's canvas (fight-feel.js draws the frame and
// calls these). Three things, one for each job (docs/proposals/fight-timeline.md "The impact"):
//
//   the hit word     every blow: the sound word slammed on where it landed, extruded in its colour, with a white-hot
//                    core, a shock ring, tapered speed lines and sparks thrown off it (drawHitWord)
//   the impact frame a critical or a kill, yours or theirs: the whole picture goes to a halftone of the blow's colour,
//                    ink focus lines close in on the impact, the view gets an inked border, and a kill is slashed
//                    across (drawImpact; fight-feel.js inks the picture under it with a CSS filter)
//   the caption      the damage: a slanted plate stamped down beside the word with a tab saying where it landed,
//                    a gloss across it, lifted away when it's done (drawCaption)
//
// Yellow is yours and red is theirs, as everywhere in a fight (TURN_INK). Each is a pure function of its record and
// the time since it began, seeded, so nothing here keeps state and a frame can be drawn twice. Reduced motion (`calm`)
// keeps the shapes and drops the flash, the shake and the movement.
const TAU = Math.PI * 2;
export const INK = '#111';
const PAPER = '#f4ecd8';
export const PAL = {
  you: { hot: '#fff6c8', main: '#ffd23a', deep: '#ff8a1c', dark: '#6e2e00' },
  them: { hot: '#ffe0d8', main: '#ff3b2f', deep: '#b3140c', dark: '#3a0503' },
  miss: { hot: '#ffffff', main: '#e8e2d0', deep: '#9aa4ad', dark: '#2a3038' },
};
const WORD = (px) => `${Math.round(px)}px Bungee, "Arial Black", Impact, sans-serif`;
const TAG = (px) => `${Math.round(px)}px "FC Anton", Impact, sans-serif`;
const out = (t) => 1 - (1 - t) ** 3;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
// a seeded roll in [0, 1) for part i of record `seed` (murmur3's finaliser, so neighbouring seeds don't cluster)
function roll(seed, i) {
  let x = Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(i | 0, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
};

// ── the hit word ────────────────────────────────────────────────────────────────────────────────────────────────────
// b: { word, own, miss, size, seed, x, y, ix, iy }: x,y where the word sits and ix,iy where the blow landed, both in
// CSS pixels. Gone at HIT_MS.
export const HIT_MS = 780;
export function drawHitWord(g, b, e, w, h, calm) {
  if (e < 0 || e >= HIT_MS) return;
  const P = b.miss ? PAL.miss : b.own ? PAL.you : PAL.them;
  const U = Math.min(w, h) * 0.085 * b.size, ix = b.ix ?? b.x, iy = b.iy ?? b.y;
  g.save();
  if (!b.miss) {
    // the core: white-hot, into the blow's colour, gone in 220 ms, with a shock ring running out of it
    const f = e / 220;
    if (f < 1) {
      const R = U * (0.5 + 2.6 * out(f));
      const gr = g.createRadialGradient(ix, iy, 0, ix, iy, R);
      gr.addColorStop(0, `rgba(255,255,255,${(0.95 * (1 - f)).toFixed(3)})`);
      gr.addColorStop(0.3, rgba(P.main, 0.85 * (1 - f)));
      gr.addColorStop(1, rgba(P.main, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(ix, iy, R, 0, TAU); g.fill();
      g.beginPath(); g.arc(ix, iy, R * 1.08, 0, TAU);
      g.lineWidth = Math.max(2, U * 0.24 * (1 - f)); g.strokeStyle = INK; g.stroke();
      g.lineWidth *= 0.45; g.strokeStyle = P.hot; g.stroke();
    }
    // the speed lines: tapered wedges thrown out of the impact, ink, the blow's colour and white in turn
    const s = clamp01(e / 320);
    if (s < 1) {
      const n = 28, a0 = roll(b.seed, 99) * TAU;
      g.globalAlpha = 1 - s * s;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * TAU + (roll(b.seed, i) - 0.5) * 0.16;
        const r0 = U * (0.8 + 1.5 * out(s)), r1 = r0 + U * (0.7 + roll(b.seed, i + 50) * 1.6) * (1.3 - 0.5 * s);
        const half = U * (0.04 + 0.1 * roll(b.seed, i + 90)) * (1 - 0.6 * s), c = Math.cos(a), sn = Math.sin(a);
        g.beginPath();
        g.moveTo(ix + c * r1, iy + sn * r1);
        g.lineTo(ix + c * r0 - sn * half, iy + sn * r0 + c * half);
        g.lineTo(ix + c * r0 + sn * half, iy + sn * r0 - c * half);
        g.closePath();
        g.fillStyle = i % 3 === 0 ? P.main : i % 3 === 1 ? INK : P.hot; g.fill();
      }
      g.globalAlpha = 1;
    }
    // the sparks: hot shards flung out and falling, inked
    if (!calm && e < 460) {
      const ts = e / 1000;
      g.lineCap = 'round';
      for (let i = 0; i < 14; i++) {
        const a = roll(b.seed, i + 200) * TAU, v = U * (7 + 9 * roll(b.seed, i + 230)), fall = U * 14 * ts * ts;
        const px = ix + Math.cos(a) * v * ts, py = iy + Math.sin(a) * v * ts + fall;
        const tail = 0.05 * (1 - e / 460), qx = px - Math.cos(a) * v * tail, qy = py - (Math.sin(a) * v + U * 28 * ts) * tail;
        g.beginPath(); g.moveTo(qx, qy); g.lineTo(px, py);
        g.lineWidth = Math.max(3, U * 0.13); g.strokeStyle = INK; g.stroke();
        g.lineWidth = Math.max(1.5, U * 0.06); g.strokeStyle = i & 1 ? P.hot : P.main; g.stroke();
      }
    }
  } else {
    // a miss: the blow's whoosh past, three streaks sliding through where the word is
    const s = clamp01(e / 360);
    g.globalAlpha = 1 - s;
    for (let i = 0; i < 3; i++) {
      const y = b.y + (i - 1) * U * 0.42, x0 = b.x - U * (2.6 - 3.2 * out(s)) - i * U * 0.3, len = U * (2.2 + i * 0.5);
      g.beginPath(); g.moveTo(x0, y - U * 0.05); g.lineTo(x0 + len, y); g.lineTo(x0, y + U * 0.05); g.closePath();
      g.fillStyle = i === 1 ? P.main : P.deep; g.fill();
    }
    g.globalAlpha = 1;
  }
  // the word: slammed in big, squashed on landing, shaken for a beat, then rising and gone
  const t = e / HIT_MS;
  const slam = e < 80 ? 2.4 - 1.5 * out(e / 80) : e < 170 ? 0.9 + 0.1 * out((e - 80) / 90) : 1;
  const sq = !calm && e > 80 && e < 190 ? 0.16 * Math.sin(((e - 80) / 110) * Math.PI) : 0;
  const k = calm ? 1 : slam, j = !calm && e < 150 ? U * 0.1 : 0, step = Math.floor(e / 28);
  const dx = j * (roll(b.seed, step + 300) - 0.5), dy = j * (roll(b.seed, step + 400) - 0.5);
  const rise = b.miss ? 0 : out(t) * h * 0.03;
  g.globalAlpha = t > 0.78 ? 1 - (t - 0.78) / 0.22 : 1;
  g.translate(b.x + dx, b.y - rise + dy);
  g.rotate(-0.12 + (roll(b.seed, 7) - 0.5) * 0.16);
  g.transform(1, 0, -0.16, 1, 0, 0);
  g.scale(k * (1 + sq), k * (1 - sq));
  const fs = U * (b.miss ? 0.72 : 0.95);
  g.font = WORD(fs); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  // the split ghosts, for the first beat: cyan and magenta either side, closing on the word
  if (!calm && !b.miss && e < 130) {
    const d = fs * 0.16 * (1 - e / 130), a = g.globalAlpha;
    g.globalAlpha = a * 0.75 * (1 - e / 130);
    g.fillStyle = '#18e0ff'; g.fillText(b.word, -d, -d * 0.3);
    g.fillStyle = '#ff2bd6'; g.fillText(b.word, d, d * 0.3);
    g.globalAlpha = a;
  }
  // the extrusion: a block of the colour's dark stepping down and right, under an ink shadow
  const depth = b.miss ? 3 : 7, st = Math.max(1, fs * 0.018);
  g.lineWidth = Math.max(5, fs * 0.2); g.strokeStyle = INK;
  g.strokeText(b.word, (depth + 1.5) * st, (depth + 1.5) * st);
  g.fillStyle = INK; g.fillText(b.word, (depth + 1.5) * st, (depth + 1.5) * st);
  g.fillStyle = P.dark;
  for (let i = depth; i >= 1; i--) g.fillText(b.word, i * st, i * st);
  g.lineWidth = Math.max(4, fs * 0.15); g.strokeText(b.word, 0, 0);
  const gr = g.createLinearGradient(0, -fs * 0.5, 0, fs * 0.5);
  gr.addColorStop(0, P.hot); gr.addColorStop(0.42, P.main); gr.addColorStop(1, P.deep);
  g.fillStyle = gr; g.fillText(b.word, 0, 0);
  // the shine: a thin white edge along the top of each letter
  g.save(); g.beginPath(); g.rect(-fs * 8, -fs, fs * 16, fs * 0.62); g.clip();
  g.lineWidth = Math.max(1, fs * 0.035); g.strokeStyle = 'rgba(255,255,255,0.8)'; g.strokeText(b.word, -st * 0.6, -st * 0.6);
  g.restore();
  g.restore();
}

// ── the impact frame ────────────────────────────────────────────────────────────────────────────────────────────────
// f: { own, ko, seed, x, y } x,y where the blow landed, CSS pixels. Gone at impactMs(f). The halftone is drawn once
// into a canvas of its own (impactDots) and laid over, faded, each frame.
export const impactMs = (f) => (f.ko ? 640 : 480);
export function impactDots(w, h, x, y, col) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0);
  const g = c.getContext('2d'), step = Math.max(9, Math.min(w, h) / 64), far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
  // the colour washing in from the edges, the dots growing toward them: clear round the blow, solid at the frame
  const gr = g.createRadialGradient(x, y, far * 0.1, x, y, far);
  gr.addColorStop(0, rgba(col, 0)); gr.addColorStop(0.55, rgba(col, 0.35)); gr.addColorStop(1, rgba(col, 0.7));
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.beginPath();
  for (let row = 0, py = 0; py < h + step; row++, py += step * 0.866) {
    for (let px = row & 1 ? step / 2 : 0; px < w + step; px += step) {
      const r = step * 0.62 * clamp01((Math.hypot(px - x, py - y) / far - 0.16) / 0.7);
      if (r > 0.6) { g.moveTo(px + r, py); g.arc(px, py, r, 0, TAU); }
    }
  }
  g.fillStyle = INK; g.fill();
  return c;
}
export function drawImpact(g, f, e, w, h, calm) {
  const dur = impactMs(f);
  if (e < 0 || e >= dur) return;
  const P = f.own ? PAL.you : PAL.them, a = e < 70 ? 1 : 1 - out((e - 70) / (dur - 70)), diag = Math.hypot(w, h);
  g.save();
  if (f.dots) { g.globalAlpha = a * 0.9; g.drawImage(f.dots, 0, 0, w, h); g.globalAlpha = 1; }
  // the focus lines: thin ink wedges from past the frame closing in on the blow
  const close = calm ? 0.45 : 0.62 - 0.3 * out(clamp01(e / 200));
  g.globalAlpha = a;
  g.fillStyle = INK;
  for (let i = 0; i < 72; i++) {
    const an = (i / 72) * TAU + (roll(f.seed, i) - 0.5) * 0.08, r0 = diag * (close + 0.12 * roll(f.seed, i + 80)), r1 = diag;
    const half = diag * (0.003 + 0.009 * roll(f.seed, i + 160)), c = Math.cos(an), s = Math.sin(an);
    g.beginPath();
    g.moveTo(f.x + c * r0, f.y + s * r0);
    g.lineTo(f.x + c * r1 - s * half, f.y + s * r1 + c * half);
    g.lineTo(f.x + c * r1 + s * half, f.y + s * r1 - c * half);
    g.closePath(); g.fill();
  }
  // a kill: a white slash across the picture through the blow, wiped in and thinning away
  if (f.ko) {
    const s = clamp01(e / 110), th = Math.min(w, h) * 0.055 * (1 - clamp01((e - 110) / (dur - 200))), an = -0.38;
    if (th > 0.5) {
      const L = diag * 1.2 * out(s), c = Math.cos(an), sn = Math.sin(an), x0 = f.x - c * diag * 0.6, y0 = f.y - sn * diag * 0.6;
      g.beginPath();
      g.moveTo(x0 - sn * th * 0.1, y0 + c * th * 0.1);
      g.lineTo(x0 + c * L * 0.5 - sn * th, y0 + sn * L * 0.5 + c * th);
      g.lineTo(x0 + c * L, y0 + sn * L);
      g.lineTo(x0 + c * L * 0.5 + sn * th * 0.4, y0 + sn * L * 0.5 - c * th * 0.4);
      g.closePath();
      g.fillStyle = '#fff'; g.fill();
      g.lineWidth = Math.max(3, th * 0.18); g.strokeStyle = INK; g.stroke();
    }
  }
  // the panel border: thick ink round the picture, in the blow's colour inside it
  const bw = Math.min(w, h) * 0.022;
  g.lineWidth = bw * 2; g.strokeStyle = INK; g.strokeRect(0, 0, w, h);
  g.lineWidth = bw * 0.5; g.strokeStyle = P.main; g.strokeRect(bw * 1.25, bw * 1.25, w - bw * 2.5, h - bw * 2.5);
  // the flash: one white frame, under 70 ms, only once a blow (fight-feel.js spaces them out)
  if (!calm && e < 60) { g.globalAlpha = 0.85 * (1 - e / 60); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
  g.restore();
}

// ── the caption ─────────────────────────────────────────────────────────────────────────────────────────────────────
// c: { kind: 'out' | 'in' | 'miss', n, tag, crit, ko, pow, seed, x, y } x,y in CSS pixels. Gone at captionMs(c).
export const captionMs = (c) => (c.crit || c.ko ? 1500 : 1150);
const PLATE = {
  out: { plate: PAL.you.main, edge: PAL.you.deep, text: INK, stroke: null },
  pow: { plate: PAL.you.deep, edge: PAL.you.main, text: INK, stroke: null },
  crit: { plate: '#d0201a', edge: PAL.you.main, text: PAL.you.main, stroke: INK },
  ko: { plate: INK, edge: PAL.you.main, text: PAL.you.main, stroke: null },
  in: { plate: PAL.them.main, edge: PAL.them.dark, text: '#fff', stroke: INK },
  incrit: { plate: PAL.them.dark, edge: PAL.them.main, text: '#fff', stroke: INK },
  miss: { plate: PAL.miss.main, edge: PAL.miss.deep, text: '#5a6470', stroke: null },
};
function plate(g, pw, ph, sk) {
  g.beginPath();
  g.moveTo(-pw / 2 + sk, -ph / 2); g.lineTo(pw / 2 + sk, -ph / 2); g.lineTo(pw / 2 - sk, ph / 2); g.lineTo(-pw / 2 - sk, ph / 2);
  g.closePath();
}
export function drawCaption(g, c, e, w, h, calm) {
  const dur = captionMs(c);
  if (e < 0 || e >= dur) return;
  const S = PLATE[c.ko ? 'ko' : c.kind === 'in' ? (c.crit ? 'incrit' : 'in') : c.kind === 'miss' ? 'miss' : c.crit ? 'crit' : c.pow ? 'pow' : 'out'];
  const fs = Math.min(w, h) * 0.066 * (c.ko ? 1.4 : c.crit ? 1.3 : c.kind === 'miss' ? 0.75 : 1);
  g.save();
  g.font = TAG(fs);
  const tw = g.measureText(c.n).width, pw = tw + fs * 0.95, ph = fs * 1.18, sk = ph * 0.26;
  const t = e / dur, leave = calm ? 0 : clamp01((t - 0.8) / 0.2);
  // stamped down: from big and turned to its place, squashed on landing; at the end lifted away and skewed off
  const slam = calm ? 1 : e < 90 ? 2.6 - 1.6 * out(e / 90) : 1;
  const sq = !calm && e > 90 && e < 210 ? 0.14 * Math.sin(((e - 90) / 120) * Math.PI) : 0;
  const rot0 = (c.kind === 'in' ? 0.06 : -0.07) + (roll(c.seed, 3) - 0.5) * 0.06, rot = rot0 + (calm ? 0 : e < 90 ? 0.4 * (1 - out(e / 90)) : 0);
  const x = Math.max(pw * 0.6, Math.min(w - pw * 0.6, c.x)), y = Math.max(ph * 1.4, Math.min(h - ph, c.y)) - out(leave) * fs * 0.9;
  g.globalAlpha = 1 - leave;
  g.translate(x, y); g.rotate(rot);
  g.transform(1, 0, -0.1 - leave * 0.5, 1, 0, 0);
  g.scale(slam * (1 + sq), slam * (1 - sq));
  // the stamp's ink ticks, out from the plate as it lands
  if (!calm && e > 80 && e < 300) {
    const s = (e - 80) / 220;
    g.save(); g.globalAlpha *= 1 - s; g.strokeStyle = INK; g.lineCap = 'round'; g.lineWidth = Math.max(2, fs * 0.07);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + roll(c.seed, i + 20) * 0.4, rx = pw * 0.55, ry = ph * 0.75, r0 = 1 + s * 0.25, r1 = r0 + 0.18 + 0.12 * roll(c.seed, i);
      g.beginPath(); g.moveTo(Math.cos(a) * rx * r0, Math.sin(a) * ry * r0); g.lineTo(Math.cos(a) * rx * r1, Math.sin(a) * ry * r1); g.stroke();
    }
    g.restore();
  }
  // the plate: a hard ink shadow, a second plate in the edge colour behind (a two-tone sticker), the plate, ink round it
  const sh = fs * 0.13;
  g.save(); g.translate(sh, sh * 1.1); plate(g, pw, ph, sk); g.fillStyle = INK; g.fill(); g.restore();
  g.save(); g.translate(-sh * 0.55, -sh * 0.55); plate(g, pw, ph, sk); g.fillStyle = S.edge; g.fill(); g.restore();
  plate(g, pw, ph, sk); g.fillStyle = S.plate; g.fill();
  g.lineJoin = 'round'; g.lineWidth = Math.max(3, fs * 0.09); g.strokeStyle = INK; g.stroke();
  // the gloss: one white band swept across the plate after it lands
  if (!calm && e > 110 && e < 420) {
    const s = (e - 110) / 310, bx = -pw * 0.9 + s * pw * 1.8;
    g.save(); plate(g, pw, ph, sk); g.clip();
    g.beginPath(); g.moveTo(bx, -ph); g.lineTo(bx + fs * 0.45, -ph); g.lineTo(bx - fs * 0.25, ph); g.lineTo(bx - fs * 0.7, ph); g.closePath();
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fill();
    g.restore();
  }
  // the number
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (S.stroke) { g.lineWidth = Math.max(3, fs * 0.12); g.strokeStyle = S.stroke; g.strokeText(c.n, 0, fs * 0.04); }
  g.fillStyle = S.text; g.fillText(c.n, 0, fs * 0.04);
  if (c.kind === 'miss') { g.lineWidth = Math.max(2, fs * 0.07); g.strokeStyle = S.text; g.beginPath(); g.moveTo(-tw * 0.55, fs * 0.08); g.lineTo(tw * 0.55, -fs * 0.02); g.stroke(); }
  // the tab: where it landed, or what it was (CRITICAL, POWER, YOU), in ink over the plate's top left
  if (c.tag) {
    const ts = fs * 0.4;
    g.font = TAG(ts);
    const lw = g.measureText(c.tag).width + ts * 0.9, lh = ts * 1.3, lx = -pw / 2 + sk + lw / 2 - ts * 0.2, ly = -ph / 2 - lh * 0.45;
    g.save(); g.translate(lx, ly); g.rotate(-0.05);
    g.fillStyle = c.crit && !c.ko ? PAL.you.main : INK; g.fillRect(-lw / 2, -lh / 2, lw, lh);
    g.lineWidth = Math.max(2, ts * 0.12); g.strokeStyle = INK; g.strokeRect(-lw / 2, -lh / 2, lw, lh);
    g.fillStyle = c.crit && !c.ko ? INK : c.ko ? PAL.you.main : PAPER; g.fillText(c.tag, 0, ts * 0.05);
    g.restore();
  }
  g.restore();
}
