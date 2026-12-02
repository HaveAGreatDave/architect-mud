// WHAT A PIECE IS PAINTED ON: the backing sprayed behind the letters of a throw-up, its colour, and
// the small marks that finish a piece (overspray speckle, shine sparkles). Called by tag-bake.js
// `bakeTagText` between the canvas and the block; the kinds are `TAG_BACKS` in tag-strokes.js.
//
// ⚠ A LEAF, like tag-bake.js: it imports only the shared list, so the spray can's preview can bake
// a piece without pulling in GLASS.
//
// Every kind is drawn round the BOX the letters occupy (`box`, canvas pixels), not round each
// letter, except `cloud` and `stars`, which are overspray and follow the word. A box backing has a
// keyline of its own in the piece's line colour, because on a wall a backing is a shape somebody
// painted, and the outline is what says so.

import { TAG_BACKS } from '../../../shared/tag-strokes.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const A = hexRgb(a), B = hexRgb(b); return hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); };
const dRand = (seed, salt) => { const x = Math.sin((seed + 1) * 12.9898 + salt * 78.233) * 43758.5453; return x - Math.floor(x); };
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));

// Which backing a wall rolls when nobody chose one. Weighted toward the cloud, the commonest
// backing on any real wall, with every other kind turning up often enough that a street of tags
// isn't one look repeated.
const BACK_ROLL = ['cloud', 'cloud', 'cloud', 'cloud', 'bubbles', 'bubbles', 'burst', 'splat', 'panel', 'panel',
  'stripes', 'halftone', 'stars', 'extrude', 'extrude', 'none'];
export const tagBackFor = (v) => BACK_ROLL[Math.floor(dRand(v | 0, 6131) * BACK_ROLL.length) % BACK_ROLL.length];
export const safeBack = (k) => (TAG_BACKS.includes(k) ? k : null);

// The body colour of a player's tag that has no per-letter colours. It used to be the can's own
// acid green on every wall, which is half of why every cloud came out blue. A can of spray paint
// comes in a few dozen colours and a writer brings two or three, so the wall rolls one of these.
const INKS = ['#b8f03a', '#ff4a9a', '#ffb020', '#3ad0ff', '#ff3020', '#9a5cff', '#f4f1ea', '#ffe23a',
  '#ff7a1a', '#2fe0a0', '#e83a5a', '#5a8cff', '#c0c8d0', '#ff9ad0', '#7aff5a', '#1a1a22'];
export const tagInkFor = (v) => INKS[Math.floor(dRand(v | 0, 8209) * INKS.length) % INKS.length];

// ── THE BACKING'S COLOUR ────────────────────────────────────────────────────────────────────
//
// It used to be one rule: the body's hue turned 120° (a channel rotation). That's a fine
// contrast, but it's ONE answer, and the default can is acid green, so nearly every cloud in the
// city came out the same sky blue. Now the wall rolls among the rules a writer actually uses: turned
// either way round the wheel, the complement, a dark of the body, a pale of it, black or white.
// A colour the player picked always wins.
const BACK_RULES = ['turn', 'turnback', 'complement', 'dark', 'pale', 'turn', 'complement', 'black', 'white', 'warm'];
export function tagBackColour(base, variant, chosen) {
  if (isHex(chosen)) return chosen;
  const b = isHex(base) ? base : '#b8f03a';
  const [r, g, bl] = hexRgb(b);
  switch (BACK_RULES[Math.floor(dRand(variant | 0, 7351) * BACK_RULES.length) % BACK_RULES.length]) {
    case 'turn': return hex(bl, r, g);
    case 'turnback': return hex(g, bl, r);
    case 'complement': { const c = hex(255 - r, 255 - g, 255 - bl); return mix(c, '#7f7f7f', 0.1); }
    case 'dark': return mix(b, '#10101a', 0.62);
    case 'pale': return mix(b, '#ffffff', 0.62);
    case 'black': return '#1a1820';
    case 'white': return '#f4f1ea';
    default: return mix(hex(bl, r, g), '#ff7a30', 0.45);
  }
}

// How much room each backing needs round the letters, as a multiple of the bake's own padding.
// [across, up and down]: a burst or a splat throws paint further sideways than it does up.
const PAD = { cloud: [1, 1], bubbles: [2, 1.75], burst: [2.5, 2.1], splat: [2.5, 2.1], panel: [1.6, 1.4], stripes: [2.6, 1.4],
  halftone: [2.4, 1.8], stars: [2.1, 1.8], extrude: [1.7, 1.6], none: [0.75, 0.75] };
export const tagBackPad = (k) => PAD[k] || PAD.cloud;
// How deep the 3-D block goes, as a multiple of the bake's own offset. `extrude` is the piece that
// is all block; the box backings keep a short one so the letters still stand off them.
export const tagBlockDepth = (k) => (k === 'extrude' ? 3.2 : k === 'none' ? 1.4 : 1.6);

// A rough edge: a closed path round an ellipse or a box, with its radius jittered. Seeded, so a
// piece's backing is the same shape on every bake.
function roughPath(g, pts) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

/**
 * Paint the backing.
 * `o`: { kind, col, line, box: {x0,y0,x1,y1}, CELL, HALO, PUFF, R(salt), W, H, glyphs, at, op, dn }
 * `at(q, fn)` and `op(ctx, q, ox, how, layer)` are the bake's own letter helpers, for the kinds
 * that follow the word.
 */
export function tagBacking(g, o) {
  const { kind, col, line, box, CELL, HALO, PUFF, R } = o;
  const cx = (box.x0 + box.x1) * 0.5, cy = (box.y0 + box.y1) * 0.5;
  const rw = (box.x1 - box.x0) * 0.5, rh = (box.y1 - box.y0) * 0.5;
  const KEY = Math.max(2, CELL * 0.07);
  const dark = mix(col, '#000000', 0.35), lite = mix(col, '#ffffff', 0.42);
  const keyed = (path, fill) => {
    g.save();
    path(); g.lineJoin = 'round'; g.strokeStyle = line; g.lineWidth = KEY * 2; g.stroke();
    path(); g.fillStyle = fill; g.fill();
    g.restore();
  };
  switch (kind) {
    case 'cloud': {
      // The loose overspray round the word: the paint that missed. One pass, so overlaps merge.
      g.save();
      g.globalAlpha = 0.5;
      g.strokeStyle = col; g.lineWidth = HALO + PUFF * 2;
      g.shadowColor = col; g.shadowBlur = CELL * 0.3;
      for (const q of o.glyphs) o.at(q, (ox) => o.op(g, q, ox, 'stroke', 'line'));
      g.fillStyle = col;
      for (let i = 0; i < 5; i++) {
        const q = o.glyphs[Math.floor(R(300 + i * 5) * o.glyphs.length) % o.glyphs.length];
        const side = R(310 + i * 7) > 0.5 ? 1 : -1;
        g.beginPath();
        g.ellipse(q.x + side * (CELL * 0.3 + R(320 + i * 3) * CELL * 0.3), q.y + (R(330 + i * 9) - 0.5) * CELL * 0.85,
          CELL * (0.1 + R(340 + i) * 0.12), CELL * (0.08 + R(350 + i) * 0.1), 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
      tagSpeckle(g, col, { x0: box.x0 - CELL * 0.4, y0: box.y0 - CELL * 0.35, x1: box.x1 + CELL * 0.4, y1: box.y1 + CELL * 0.35 }, CELL, R, 0.35);
      break;
    }
    case 'bubbles': {
      // The classic throw-up cloud: a ring of fat circles round the word, one outline round the lot.
      const n = Math.max(6, Math.round((rw * 2) / (CELL * 0.62)));
      const circ = [];
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, x = box.x0 - CELL * 0.1 + t * (rw * 2 + CELL * 0.2);
        circ.push([x, box.y0 + CELL * 0.05, CELL * (0.42 + R(400 + i) * 0.22)]);
        circ.push([x + CELL * 0.2, box.y1 - CELL * 0.05, CELL * (0.42 + R(420 + i) * 0.22)]);
      }
      circ.push([box.x0 - CELL * 0.15, cy, rh + CELL * 0.35], [box.x1 + CELL * 0.15, cy, rh + CELL * 0.35]);
      const body = () => { g.beginPath(); g.rect(box.x0, box.y0, rw * 2, rh * 2); for (const [x, y, r] of circ) { g.moveTo(x + r, y); g.arc(x, y, r, 0, Math.PI * 2); } };
      g.save();
      g.strokeStyle = line; g.lineWidth = KEY * 2;
      for (const [x, y, r] of circ) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); }
      g.fillStyle = col; body(); g.fill('nonzero');
      // a shine on the top-left of a few circles
      g.fillStyle = lite; g.globalAlpha = 0.65;
      circ.forEach(([x, y, r], i) => { if (i % 3) return; g.beginPath(); g.ellipse(x - r * 0.35, y - r * 0.4, r * 0.28, r * 0.16, -0.6, 0, Math.PI * 2); g.fill(); });
      g.restore();
      break;
    }
    case 'burst': {
      // A comic explosion: a jagged star behind the word, a paler one inside it.
      // ⚠ THE POINTS REACH A FIXED DISTANCE PAST THE LETTERS, never a fraction of the word: a
      // fraction of a fourteen-letter tag's width runs off the canvas.
      const pts = (k, reach, jag) => {
        const out = [], n = 18 + Math.floor(R(500 + k) * 6);
        for (let i = 0; i < n * 2; i++) {
          const a = (i / (n * 2)) * Math.PI * 2 + R(510 + k) * 0.3;
          const e = i % 2 ? reach * (1 - jag * (0.7 + R(520 + i + k * 50) * 0.6)) : reach * (1 + R(540 + i + k * 50) * 0.25);
          out.push([cx + Math.cos(a) * (rw + e), cy + Math.sin(a) * (rh + e)]);
        }
        return out;
      };
      const outer = pts(0, CELL * 0.85, 0.9);
      keyed(() => roughPath(g, outer), (() => { const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rw + CELL); gr.addColorStop(0, lite); gr.addColorStop(0.55, col); gr.addColorStop(1, dark); return gr; })());
      g.save(); g.globalAlpha = 0.55; g.fillStyle = lite;
      roughPath(g, pts(1, CELL * 0.35, 0.8)); g.fill(); g.restore();
      break;
    }
    case 'splat': {
      // A dropped tin: a blob with a ragged edge, splash rays off it and droplets past them.
      const blob = [], n = 40;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = 1 + (R(600 + i) - 0.5) * 0.18 + (i % 7 === 0 ? 0.22 : 0);
        blob.push([cx + Math.cos(a) * (rw + CELL * 0.55) * rr, cy + Math.sin(a) * (rh + CELL * 0.5) * rr]);
      }
      g.save();
      g.strokeStyle = line; g.lineCap = 'round';
      const rays = 9;
      const ray = (w, stroke) => {
        for (let i = 0; i < rays; i++) {
          const a = R(620 + i) * Math.PI * 2, L = CELL * (0.75 + R(630 + i) * 0.45);
          const ex = cx + Math.cos(a) * (rw + L), ey = cy + Math.sin(a) * (rh + L);
          g.lineWidth = CELL * (0.08 + R(640 + i) * 0.08) + w;
          g.strokeStyle = stroke; g.beginPath(); g.moveTo(cx + Math.cos(a) * rw * 0.8, cy + Math.sin(a) * rh * 0.8); g.lineTo(ex, ey); g.stroke();
          g.fillStyle = stroke; g.beginPath(); g.arc(ex, ey, g.lineWidth * 0.9 + w * 0.2, 0, Math.PI * 2); g.fill();
        }
      };
      ray(KEY * 2, line);
      g.restore();
      keyed(() => roughPath(g, blob), col);
      g.save(); ray(0, col); g.restore();
      g.save(); g.fillStyle = col;
      for (let i = 0; i < 12; i++) {
        const a = R(660 + i) * Math.PI * 2, L = CELL * (0.75 + R(670 + i) * 0.5), r = CELL * (0.03 + R(680 + i) * 0.07);
        g.beginPath(); g.arc(cx + Math.cos(a) * (rw + L), cy + Math.sin(a) * (rh + L), r, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      break;
    }
    case 'panel': {
      // A rollered patch: somebody buffed the wall first. Rough edges, roller streaks, a drip or two.
      const tilt = (R(700) - 0.5) * 0.08, ex = CELL * 0.45, ey = CELL * 0.35;
      const edge = [];
      const side = (x0, y0, x1, y1, n, salt) => { for (let i = 0; i < n; i++) { const t = i / n; edge.push([x0 + (x1 - x0) * t + (R(salt + i) - 0.5) * CELL * 0.08, y0 + (y1 - y0) * t + (R(salt + 40 + i) - 0.5) * CELL * 0.08]); } };
      const X0 = box.x0 - ex, X1 = box.x1 + ex, Y0 = box.y0 - ey, Y1 = box.y1 + ey;
      side(X0, Y0, X1, Y0, 14, 710); side(X1, Y0, X1, Y1, 6, 760); side(X1, Y1, X0, Y1, 14, 790); side(X0, Y1, X0, Y0, 6, 840);
      g.save();
      g.translate(cx, cy); g.rotate(tilt); g.translate(-cx, -cy);
      keyed(() => roughPath(g, edge), col);
      // the roller's streaks: bands a shade either way of the paint, the width of a roller
      roughPath(g, edge); g.clip();
      const bandH = CELL * 0.34;
      for (let y = Y0, i = 0; y < Y1; y += bandH, i++) {
        g.globalAlpha = 0.18 + R(870 + i) * 0.14;
        g.fillStyle = i % 2 ? lite : dark;
        g.fillRect(X0, y + (R(880 + i) - 0.5) * CELL * 0.06, X1 - X0, bandH * (0.35 + R(890 + i) * 0.3));
      }
      g.restore();
      // drips off the bottom edge
      g.save(); g.strokeStyle = col; g.fillStyle = col; g.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const x = X0 + (X1 - X0) * (0.12 + R(900 + i) * 0.76), L = CELL * (0.2 + R(910 + i) * 0.45);
        g.lineWidth = CELL * 0.07;
        g.beginPath(); g.moveTo(x, Y1 - CELL * 0.05); g.lineTo(x, Y1 + L); g.stroke();
        g.beginPath(); g.arc(x, Y1 + L, CELL * 0.055, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      break;
    }
    case 'stripes': {
      // Speed: a slanted band of stripes behind the word with lines streaming off its tail.
      const sk = CELL * 0.5, X0 = box.x0 - CELL * 0.5, X1 = box.x1 + CELL * 0.4, Y0 = box.y0 - CELL * 0.2, Y1 = box.y1 + CELL * 0.2;
      const band = () => { g.beginPath(); g.moveTo(X0 + sk, Y0); g.lineTo(X1 + sk, Y0); g.lineTo(X1 - sk, Y1); g.lineTo(X0 - sk, Y1); g.closePath(); };
      g.save();
      g.strokeStyle = line; g.lineCap = 'round';
      for (let i = 0; i < 5; i++) {
        const y = Y0 + (Y1 - Y0) * ((i + 0.5) / 5), L = CELL * (0.5 + R(960 + i) * 0.7);
        g.lineWidth = CELL * 0.07 + KEY * 2; g.beginPath(); g.moveTo(X0 - L, y); g.lineTo(X0 + CELL * 0.2, y); g.stroke();
        g.strokeStyle = i % 2 ? col : lite; g.lineWidth = CELL * 0.07; g.beginPath(); g.moveTo(X0 - L, y); g.lineTo(X0 + CELL * 0.2, y); g.stroke();
        g.strokeStyle = line;
      }
      g.restore();
      keyed(band, col);
      g.save(); band(); g.clip();
      g.fillStyle = dark; g.globalAlpha = 0.55;
      for (let x = X0 - (Y1 - Y0); x < X1 + CELL; x += CELL * 0.42) {
        g.beginPath(); g.moveTo(x, Y1); g.lineTo(x + CELL * 0.18, Y1); g.lineTo(x + CELL * 0.18 + (Y1 - Y0), Y0); g.lineTo(x + (Y1 - Y0), Y0); g.closePath(); g.fill();
      }
      g.restore();
      break;
    }
    case 'halftone': {
      // Comic dots, biggest at the middle of the word and shrinking away from it.
      g.save(); g.fillStyle = col;
      const step = CELL * 0.2, ox = rw + CELL * 1.2, oy = rh + CELL * 0.9;
      for (let y = cy - oy, j = 0; y <= cy + oy; y += step * 0.87, j++) {
        for (let x = cx - ox + (j % 2) * step * 0.5; x <= cx + ox; x += step) {
          const d = Math.hypot((x - cx) / ox, (y - cy) / oy);
          if (d > 1) continue;
          const r = step * 0.5 * Math.pow(1 - d, 0.6);
          if (r < 0.6) continue;
          g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        }
      }
      g.restore();
      break;
    }
    case 'stars': {
      // A light cloud with stars and dots thrown round it: the nineties party piece.
      g.save(); g.globalAlpha = 0.3; g.strokeStyle = col; g.lineWidth = HALO * 0.8;
      for (const q of o.glyphs) o.at(q, (ox) => o.op(g, q, ox, 'stroke', 'line'));
      g.restore();
      for (let i = 0; i < 9; i++) {
        const a = R(1000 + i) * Math.PI * 2, L = 0.95 + R(1010 + i) * 0.45;
        const x = cx + Math.cos(a) * (rw + CELL * 0.45) * L, y = cy + Math.sin(a) * (rh + CELL * 0.45) * L;
        const r = CELL * (0.12 + R(1020 + i) * 0.18);
        if (i % 3 === 2) keyed(() => { g.beginPath(); g.arc(x, y, r * 0.5, 0, Math.PI * 2); }, i % 2 ? lite : col);
        else keyed(() => starPath(g, x, y, r, i % 2 ? 4 : 5, R(1030 + i)), i % 2 ? lite : col);
      }
      break;
    }
    default: break;    // extrude and none: nothing behind the letters
  }
}

function starPath(g, x, y, r, n, spin) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = spin * Math.PI + (i / (n * 2)) * Math.PI * 2, rr = i % 2 ? r * (n === 4 ? 0.3 : 0.45) : r;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath();
}

// Fine dots of overspray round a box: what makes paint read as sprayed rather than printed.
export function tagSpeckle(g, col, box, CELL, R, density = 0.4) {
  g.save(); g.fillStyle = col;
  const n = Math.round(((box.x1 - box.x0) * (box.y1 - box.y0)) / (CELL * CELL) * 14 * density);
  for (let i = 0; i < n; i++) {
    const x = box.x0 + R(1100 + i) * (box.x1 - box.x0), y = box.y0 + R(1100 + n + i) * (box.y1 - box.y0);
    g.globalAlpha = 0.25 + R(1100 + 2 * n + i) * 0.5;
    const r = CELL * (0.008 + R(1100 + 3 * n + i) * 0.022);
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

// The shine on a finished piece: a few four-point stars on the top-left of letters, where the
// gloss already is. White, crisp, and few.
export function tagSparkles(g, glyphs, CELL, R, n = 2) {
  if (!glyphs.length) return;
  g.save();
  for (let i = 0; i < n; i++) {
    const q = glyphs[Math.floor(R(1200 + i) * glyphs.length) % glyphs.length];
    const x = q.x - q.uw * q.fat * 0.25, y = q.my - CELL * 0.32, r = CELL * (0.12 + R(1210 + i) * 0.08);
    g.fillStyle = '#ffffff'; g.globalAlpha = 0.95;
    starPath(g, x, y, r, 4, 0.25); g.fill();
    g.globalAlpha = 0.6; g.beginPath(); g.arc(x, y, r * 0.18, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}
