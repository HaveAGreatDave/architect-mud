// Tattoo flash: cards of designs pinned edge to edge, painted onto any 2-D canvas.
//
// One painter for every place flash is seen. GLASS lays it behind a lit window (`flashWindow` in
// authored-detail.js) and ROOM papers a wall with it (`decor.signs` style `flash`, room-signs.js),
// so the stair of No Regerts is the same four hundred pictures from the pavement and from the steps.
//
// paintFlash(g, W, H, { seed, lit, panes, damp, dots, glass })
//   g       a CanvasRenderingContext2D, drawn into from 0,0 to W,H
//   seed    which cards, which designs, which colours. The same seed paints the same wall.
//   lit     backlit glass: bright card, warm light leaking between them. Otherwise daylight on glass.
//   panes   glazing bars across the picture (a window's panes, stacked); 0 for a wall.
//   damp    0..1, how far up the bottom rows have gone yellow and brown. The oldest are at the foot.
//   dots    0..1, the share of cards with a small red dot in the corner. Nobody says why.
//   glass   daylight sheen over the lot, for a window seen from outside
//
// Pure canvas calls, no DOM, no fonts it can't do without: a card's lettering asks for the
// tattoo hand and falls back to a serif. ⚠ Everything is drawn in card pixels, never in a scaled
// unit square, because a font smaller than a pixel under a scale renders at the browser's minimum.

const INK = '#16110f';
const RED = '#c4202a', GREEN = '#2e8a3e', YELLOW = '#e6b51e', BLUE = '#2a58a6', SKIN = '#efc49c', BONE = '#efe8d4', GREY = '#b9bcc2';
const CARD = ['#efe4c6', '#f2e9d2', '#e9dcbc', '#f4ecd8', '#e6d6b2'];

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// ── THE DESIGNS ────────────────────────────────────────────────────────────────────────────────
// Each draws a design into a card `s` pixels square, from its top-left. Fill first, then the black
// line over it: flash is flat colour inside a bold outline, and that order is the whole look.
const line = (g, s, k = 0.045) => { g.lineWidth = Math.max(1, s * k); g.strokeStyle = INK; g.lineJoin = 'round'; g.lineCap = 'round'; };
const fs = (g, fill, s, k) => { if (fill) { g.fillStyle = fill; g.fill(); } line(g, s, k); g.stroke(); };
function words(g, str, x, y, px, fill = INK, script = false) {
  g.font = `${script ? '' : 'bold '}${Math.max(5, Math.round(px))}px ${script ? 'Sacramento,"Brush Script MT",cursive' : '"Rye","Bodoni MT",Georgia,serif'}`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fill; g.fillText(str, x, y);
}
function heartPath(g, cx, cy, r) {
  g.beginPath();
  g.moveTo(cx, cy + r * 0.95);
  g.bezierCurveTo(cx - r * 1.5, cy - r * 0.1, cx - r * 0.7, cy - r * 1.15, cx, cy - r * 0.45);
  g.bezierCurveTo(cx + r * 0.7, cy - r * 1.15, cx + r * 1.5, cy - r * 0.1, cx, cy + r * 0.95);
  g.closePath();
}
function banner(g, s, cy, text) {
  const x0 = s * 0.1, x1 = s * 0.9, h = s * 0.14;
  g.beginPath();
  g.moveTo(x0, cy - h / 2); g.quadraticCurveTo(s / 2, cy - h * 1.1, x1, cy - h / 2);
  g.lineTo(x1 - s * 0.04, cy); g.lineTo(x1, cy + h / 2);
  g.quadraticCurveTo(s / 2, cy - h * 0.1, x0, cy + h / 2); g.lineTo(x0 + s * 0.04, cy); g.closePath();
  fs(g, BONE, s, 0.03);
  words(g, text, s / 2, cy - h * 0.12, h * 0.8);
}
const NAMES = ['MOM', 'MOTHER', 'LOVE', 'TRUE', 'DAD', 'LUCK', 'SAL', 'RITA', 'NO REGRETS', 'FOREVER', 'HOME'];

const DESIGNS = [
  // Heart and banner: the one everybody asks for.
  (g, s, r) => {
    heartPath(g, s / 2, s * 0.48, s * 0.3); fs(g, RED, s);
    g.beginPath(); g.ellipse(s * 0.4, s * 0.36, s * 0.05, s * 0.08, -0.6, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.55)'; g.fill();
    banner(g, s, s * 0.52, NAMES[(r() * NAMES.length) | 0]);
  },
  // Swallow: blue back, red throat, forked tail. One for every five thousand miles.
  (g, s) => {
    g.beginPath();
    g.moveTo(s * 0.12, s * 0.5); g.quadraticCurveTo(s * 0.3, s * 0.34, s * 0.5, s * 0.42);
    g.quadraticCurveTo(s * 0.62, s * 0.16, s * 0.9, s * 0.14); g.quadraticCurveTo(s * 0.7, s * 0.34, s * 0.62, s * 0.5);
    g.lineTo(s * 0.86, s * 0.78); g.lineTo(s * 0.66, s * 0.62); g.lineTo(s * 0.62, s * 0.86); g.lineTo(s * 0.5, s * 0.6);
    g.quadraticCurveTo(s * 0.3, s * 0.64, s * 0.12, s * 0.5); g.closePath(); fs(g, BLUE, s);
    g.beginPath(); g.moveTo(s * 0.14, s * 0.5); g.quadraticCurveTo(s * 0.3, s * 0.6, s * 0.48, s * 0.56); g.quadraticCurveTo(s * 0.32, s * 0.47, s * 0.14, s * 0.5); fs(g, RED, s, 0.03);
    g.beginPath(); g.arc(s * 0.24, s * 0.47, s * 0.02, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
  },
  // Dagger, with blood off the point.
  (g, s) => {
    g.beginPath(); g.moveTo(s * 0.5, s * 0.92); g.lineTo(s * 0.42, s * 0.36); g.lineTo(s * 0.58, s * 0.36); g.closePath(); fs(g, GREY, s);
    g.beginPath(); g.moveTo(s * 0.5, s * 0.9); g.lineTo(s * 0.5, s * 0.4); line(g, s, 0.02); g.stroke();
    g.beginPath(); g.rect(s * 0.26, s * 0.3, s * 0.48, s * 0.07); fs(g, YELLOW, s);
    g.beginPath(); g.rect(s * 0.455, s * 0.1, s * 0.09, s * 0.2); fs(g, '#6a3c22', s);
    g.beginPath(); g.arc(s * 0.5, s * 0.08, s * 0.05, 0, Math.PI * 2); fs(g, YELLOW, s);
    g.beginPath(); g.moveTo(s * 0.5, s * 0.92); g.quadraticCurveTo(s * 0.47, s * 0.98, s * 0.5, s * 0.99); g.quadraticCurveTo(s * 0.53, s * 0.98, s * 0.5, s * 0.92); g.fillStyle = RED; g.fill();
  },
  // Rose: a red head in a spiral, two green leaves.
  (g, s) => {
    for (const [x, y, a] of [[0.26, 0.68, -0.7], [0.74, 0.7, 0.7]]) {
      g.beginPath(); g.ellipse(s * x, s * y, s * 0.16, s * 0.07, a, 0, Math.PI * 2); fs(g, GREEN, s, 0.035);
    }
    g.beginPath(); g.arc(s / 2, s * 0.45, s * 0.27, 0, Math.PI * 2); fs(g, RED, s);
    g.beginPath();
    for (let t = 0; t < 14; t += 0.2) { const rr = s * 0.02 * t * 0.9, x = s / 2 + Math.cos(t) * rr, y = s * 0.45 + Math.sin(t) * rr; t ? g.lineTo(x, y) : g.moveTo(x, y); }
    line(g, s, 0.03); g.stroke();
  },
  // Skull.
  (g, s) => {
    g.beginPath(); g.arc(s / 2, s * 0.42, s * 0.3, Math.PI * 0.85, Math.PI * 0.15);
    g.lineTo(s * 0.66, s * 0.72); g.lineTo(s * 0.34, s * 0.72); g.closePath(); fs(g, BONE, s);
    g.fillStyle = INK;
    for (const x of [0.38, 0.62]) { g.beginPath(); g.ellipse(s * x, s * 0.46, s * 0.08, s * 0.09, 0, 0, Math.PI * 2); g.fill(); }
    g.beginPath(); g.moveTo(s * 0.5, s * 0.54); g.lineTo(s * 0.46, s * 0.62); g.lineTo(s * 0.54, s * 0.62); g.closePath(); g.fill();
    line(g, s, 0.03); for (const x of [0.42, 0.5, 0.58]) { g.beginPath(); g.moveTo(s * x, s * 0.66); g.lineTo(s * x, s * 0.74); g.stroke(); }
  },
  // Anchor, with a rope through the ring.
  (g, s) => {
    line(g, s, 0.075); g.strokeStyle = INK;
    g.beginPath(); g.moveTo(s / 2, s * 0.2); g.lineTo(s / 2, s * 0.84); g.stroke();
    g.beginPath(); g.moveTo(s * 0.32, s * 0.34); g.lineTo(s * 0.68, s * 0.34); g.stroke();
    g.beginPath(); g.arc(s / 2, s * 0.56, s * 0.3, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
    g.beginPath(); g.arc(s / 2, s * 0.14, s * 0.06, 0, Math.PI * 2); g.lineWidth = s * 0.04; g.stroke();
    g.beginPath(); g.moveTo(s * 0.5, s * 0.14); g.bezierCurveTo(s * 0.9, s * 0.2, s * 0.1, s * 0.5, s * 0.6, s * 0.62);
    g.strokeStyle = YELLOW; g.lineWidth = s * 0.035; g.stroke();
  },
  // Snake, coiled in an S.
  (g, s) => {
    g.beginPath(); g.moveTo(s * 0.2, s * 0.86);
    g.bezierCurveTo(s * 0.9, s * 0.86, s * 0.9, s * 0.52, s * 0.5, s * 0.52);
    g.bezierCurveTo(s * 0.1, s * 0.52, s * 0.1, s * 0.2, s * 0.62, s * 0.2);
    line(g, s, 0.14); g.stroke(); g.strokeStyle = GREEN; g.lineWidth = s * 0.09; g.stroke();
    g.beginPath(); g.ellipse(s * 0.7, s * 0.2, s * 0.1, s * 0.07, 0, 0, Math.PI * 2); fs(g, GREEN, s);
    g.beginPath(); g.moveTo(s * 0.8, s * 0.2); g.lineTo(s * 0.92, s * 0.18); g.moveTo(s * 0.86, s * 0.19); g.lineTo(s * 0.92, s * 0.23);
    g.strokeStyle = RED; g.lineWidth = Math.max(1, s * 0.02); g.stroke();
  },
  // Nautical star, half red and half black on each point.
  (g, s) => {
    const cx = s / 2, cy = s * 0.52, R = s * 0.4, ri = R * 0.42;
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + i * Math.PI * 2 / 5, ap = a - Math.PI / 5, an = a + Math.PI / 5;
      const tip = [cx + Math.cos(a) * R, cy + Math.sin(a) * R];
      for (const [b, col] of [[ap, RED], [an, INK]]) {
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(...tip); g.lineTo(cx + Math.cos(b) * ri, cy + Math.sin(b) * ri); g.closePath();
        g.fillStyle = col; g.fill();
      }
    }
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? ri : R; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    g.closePath(); line(g, s, 0.03); g.stroke();
  },
  // The eye, with rays.
  (g, s) => {
    line(g, s, 0.03);
    for (let i = 0; i < 9; i++) { const a = Math.PI + i * Math.PI / 8; g.beginPath(); g.moveTo(s / 2 + Math.cos(a) * s * 0.3, s * 0.5 + Math.sin(a) * s * 0.3); g.lineTo(s / 2 + Math.cos(a) * s * 0.44, s * 0.5 + Math.sin(a) * s * 0.44); g.stroke(); }
    g.beginPath(); g.moveTo(s * 0.12, s * 0.52); g.quadraticCurveTo(s / 2, s * 0.18, s * 0.88, s * 0.52); g.quadraticCurveTo(s / 2, s * 0.84, s * 0.12, s * 0.52); g.closePath(); fs(g, BONE, s);
    g.beginPath(); g.arc(s / 2, s * 0.52, s * 0.14, 0, Math.PI * 2); fs(g, BLUE, s);
    g.beginPath(); g.arc(s / 2, s * 0.52, s * 0.06, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
    g.beginPath(); g.moveTo(s / 2, s * 0.84); g.quadraticCurveTo(s * 0.47, s * 0.93, s / 2, s * 0.95); g.quadraticCurveTo(s * 0.53, s * 0.93, s / 2, s * 0.84); g.fillStyle = BLUE; g.fill();
  },
  // A pair of dice, showing seven.
  (g, s) => {
    const die = (x, y, a, n) => {
      g.save(); g.translate(x, y); g.rotate(a);
      g.beginPath(); g.rect(-s * 0.16, -s * 0.16, s * 0.32, s * 0.32); fs(g, BONE, s, 0.035);
      g.fillStyle = n === 1 ? RED : INK;
      const P = { 1: [[0, 0]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[n];
      for (const [px, py] of P) { g.beginPath(); g.arc(px * s * 0.085, py * s * 0.085, s * 0.03, 0, Math.PI * 2); g.fill(); }
      g.restore();
    };
    die(s * 0.34, s * 0.42, -0.3, 3); die(s * 0.64, s * 0.62, 0.25, 4);
  },
  // Cherries, for the girls next door.
  (g, s) => {
    g.beginPath(); g.moveTo(s * 0.32, s * 0.56); g.quadraticCurveTo(s * 0.4, s * 0.24, s * 0.62, s * 0.14);
    g.moveTo(s * 0.66, s * 0.62); g.quadraticCurveTo(s * 0.62, s * 0.3, s * 0.62, s * 0.14); line(g, s, 0.04); g.stroke();
    g.beginPath(); g.ellipse(s * 0.74, s * 0.16, s * 0.13, s * 0.05, -0.3, 0, Math.PI * 2); fs(g, GREEN, s, 0.03);
    for (const [x, y] of [[0.32, 0.68], [0.66, 0.74]]) { g.beginPath(); g.arc(s * x, s * y, s * 0.15, 0, Math.PI * 2); fs(g, RED, s); g.beginPath(); g.arc(s * (x - 0.05), s * (y - 0.05), s * 0.035, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.6)'; g.fill(); }
  },
  // Horseshoe, open end up, so the luck stays in.
  (g, s) => {
    g.beginPath(); g.arc(s / 2, s * 0.46, s * 0.3, Math.PI * 0.95, Math.PI * 0.05, true); line(g, s, 0.16); g.stroke();
    g.strokeStyle = YELLOW; g.lineWidth = s * 0.11; g.stroke();
    g.fillStyle = INK;
    for (let i = 0; i < 7; i++) { const a = Math.PI * (0.98 - i * 0.16); g.beginPath(); g.arc(s / 2 + Math.cos(a) * s * 0.3, s * 0.46 + Math.sin(a) * s * 0.3, s * 0.016, 0, Math.PI * 2); g.fill(); }
    words(g, '13', s / 2, s * 0.48, s * 0.22, RED);
  },
  // The eight ball, on fire.
  (g, s) => {
    for (const [col, k] of [[RED, 1], [YELLOW, 0.62]]) {
      g.beginPath(); g.moveTo(s * (0.5 - 0.3 * k), s * 0.6);
      for (let i = 0; i <= 4; i++) { const x = s * (0.5 - 0.3 * k + 0.15 * k * i); g.quadraticCurveTo(x - s * 0.05, s * (0.42 - 0.04 * (i % 2)), x, s * (0.12 + 0.18 * (1 - k) + (i % 2) * 0.08)); }
      g.lineTo(s * (0.5 + 0.3 * k), s * 0.6); g.closePath(); fs(g, col, s, 0.03);
    }
    g.beginPath(); g.arc(s / 2, s * 0.66, s * 0.24, 0, Math.PI * 2); fs(g, INK, s);
    g.beginPath(); g.arc(s * 0.44, s * 0.6, s * 0.09, 0, Math.PI * 2); g.fillStyle = BONE; g.fill();
    words(g, '8', s * 0.44, s * 0.61, s * 0.13);
  },
  // Spider web in the corner, with its spider.
  (g, s) => {
    line(g, s, 0.02);
    for (let i = 0; i <= 5; i++) { const a = i * Math.PI / 10; g.beginPath(); g.moveTo(s * 0.08, s * 0.08); g.lineTo(s * 0.08 + Math.cos(a) * s * 0.9, s * 0.08 + Math.sin(a) * s * 0.9); g.stroke(); }
    for (const rr of [0.25, 0.45, 0.65, 0.85]) {
      g.beginPath();
      for (let i = 0; i <= 5; i++) { const a = i * Math.PI / 10, x = s * 0.08 + Math.cos(a) * s * rr, y = s * 0.08 + Math.sin(a) * s * rr; i ? g.quadraticCurveTo(s * 0.08 + Math.cos(a - Math.PI / 20) * s * rr * 0.9, s * 0.08 + Math.sin(a - Math.PI / 20) * s * rr * 0.9, x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.beginPath(); g.arc(s * 0.62, s * 0.66, s * 0.07, 0, Math.PI * 2); fs(g, INK, s);
    g.beginPath(); g.arc(s * 0.62, s * 0.66, s * 0.025, 0, Math.PI * 2); g.fillStyle = RED; g.fill();
  },
  // A pin-up's lips, mid-kiss.
  (g, s) => {
    g.beginPath(); g.moveTo(s * 0.12, s * 0.5);
    g.bezierCurveTo(s * 0.3, s * 0.26, s * 0.44, s * 0.34, s * 0.5, s * 0.4);
    g.bezierCurveTo(s * 0.56, s * 0.34, s * 0.7, s * 0.26, s * 0.88, s * 0.5);
    g.bezierCurveTo(s * 0.7, s * 0.82, s * 0.3, s * 0.82, s * 0.12, s * 0.5); g.closePath(); fs(g, RED, s);
    g.beginPath(); g.moveTo(s * 0.14, s * 0.5); g.quadraticCurveTo(s / 2, s * 0.58, s * 0.86, s * 0.5); line(g, s, 0.03); g.stroke();
    g.beginPath(); g.ellipse(s * 0.38, s * 0.62, s * 0.08, s * 0.03, 0.2, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fill();
  },
  // A sacred heart: flames off the top, thorns round it.
  (g, s) => {
    g.beginPath(); g.moveTo(s * 0.4, s * 0.3); g.quadraticCurveTo(s * 0.42, s * 0.08, s * 0.5, s * 0.04); g.quadraticCurveTo(s * 0.58, s * 0.08, s * 0.6, s * 0.3); g.closePath(); fs(g, YELLOW, s, 0.03);
    heartPath(g, s / 2, s * 0.56, s * 0.3); fs(g, RED, s);
    g.beginPath(); g.ellipse(s / 2, s * 0.5, s * 0.3, s * 0.06, 0, 0, Math.PI * 2); g.strokeStyle = '#4a7a30'; g.lineWidth = s * 0.035; g.stroke();
    g.beginPath(); g.moveTo(s * 0.5, s * 0.6); g.lineTo(s * 0.5, s * 0.8); g.moveTo(s * 0.44, s * 0.66); g.lineTo(s * 0.56, s * 0.66); g.strokeStyle = YELLOW; g.lineWidth = s * 0.03; g.stroke();
  },
  // Lettering only: the card that started it. Spelled the way the sign over the door is.
  (g, s, r) => {
    const word = ['No Regerts', 'Mom', 'Hold Fast', 'Live Fast'][(r() * 4) | 0];
    g.beginPath(); g.rect(s * 0.06, s * 0.3, s * 0.88, s * 0.4); g.fillStyle = r() < 0.5 ? '#f6eedc' : '#efe0be'; g.fill();
    words(g, word, s / 2, s * 0.5, s * (word.length > 6 ? 0.2 : 0.3), r() < 0.5 ? INK : RED, true);
  },
  // A panther's head, snarling. Mostly black, which is why it reads at the far end of a street.
  (g, s) => {
    g.beginPath(); g.moveTo(s * 0.2, s * 0.3); g.lineTo(s * 0.3, s * 0.14); g.lineTo(s * 0.4, s * 0.28);
    g.quadraticCurveTo(s / 2, s * 0.24, s * 0.6, s * 0.28); g.lineTo(s * 0.7, s * 0.14); g.lineTo(s * 0.8, s * 0.3);
    g.quadraticCurveTo(s * 0.86, s * 0.6, s * 0.62, s * 0.82); g.lineTo(s * 0.38, s * 0.82); g.quadraticCurveTo(s * 0.14, s * 0.6, s * 0.2, s * 0.3); g.closePath(); fs(g, INK, s);
    g.fillStyle = YELLOW; for (const x of [0.38, 0.62]) { g.beginPath(); g.ellipse(s * x, s * 0.42, s * 0.06, s * 0.03, x < 0.5 ? 0.4 : -0.4, 0, Math.PI * 2); g.fill(); }
    g.beginPath(); g.moveTo(s * 0.38, s * 0.62); g.quadraticCurveTo(s / 2, s * 0.56, s * 0.62, s * 0.62); g.lineTo(s * 0.56, s * 0.76); g.lineTo(s * 0.44, s * 0.76); g.closePath(); g.fillStyle = RED; g.fill();
    g.fillStyle = BONE; for (const x of [0.42, 0.58]) { g.beginPath(); g.moveTo(s * (x - 0.02), s * 0.62); g.lineTo(s * (x + 0.02), s * 0.62); g.lineTo(s * x, s * 0.72); g.fill(); }
  },
];
export const FLASH_DESIGNS = DESIGNS.length;

// One card: paper, the design, its pins, and maybe the dot.
function card(g, x, y, w, h, r, o) {
  g.save();
  g.translate(x, y);
  g.rotate((r() - 0.5) * 0.05);
  g.fillStyle = CARD[(r() * CARD.length) | 0];
  g.fillRect(0, 0, w, h);
  // A sheet of flash is two or four designs; a small card is one.
  const per = w > h * 1.4 ? 2 : (w > 60 && h > 60 && r() < 0.35 ? 4 : 1);
  const cols = per === 1 ? 1 : 2, rows = per === 4 ? 2 : 1;
  const cw = w / cols, ch = h / rows, s = Math.min(cw, ch) * 0.86;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    g.save(); g.translate(i * cw + (cw - s) / 2, j * ch + (ch - s) / 2);
    DESIGNS[(r() * DESIGNS.length) | 0](g, s, r);
    g.restore();
  }
  // The price, pencilled in the bottom corner.
  if (w > 26) { g.font = `${Math.max(5, Math.round(h * 0.08))}px Georgia,serif`; g.fillStyle = 'rgba(40,30,24,0.65)'; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillText('$' + (4 + ((r() * 16) | 0)) * 10, w - 2, h - 1); }
  if (r() < o.dots) { g.beginPath(); g.arc(w * 0.1, h * 0.1, Math.max(1.5, w * 0.035), 0, Math.PI * 2); g.fillStyle = '#d0141e'; g.fill(); }
  g.strokeStyle = 'rgba(60,44,30,0.35)'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, w - 1, h - 1);
  // Drawing pins, a colour each.
  for (const [px, py] of [[w * 0.08, h * 0.05], [w * 0.92, h * 0.05]]) {
    g.beginPath(); g.arc(px, py, Math.max(1.4, w * 0.03), 0, Math.PI * 2);
    g.fillStyle = ['#d23a2e', '#2f6fd0', '#e8c21e', '#e8e8e8', '#3aa24a'][(r() * 5) | 0]; g.fill();
  }
  g.restore();
}

export function paintFlash(g, W, H, opts = {}) {
  const o = { seed: 1, lit: false, panes: 0, damp: 0.25, dots: 0.12, glass: false, ...opts };
  const r = rng(o.seed * 2654435761 + 17);
  g.save();
  // What shows between the cards: cork on a wall, the light itself through a window.
  g.fillStyle = o.lit ? '#ffd9a0' : (o.glass ? '#2a2420' : '#6a4a30');
  g.fillRect(0, 0, W, H);
  // Rows of cards, edge to edge, each row its own height. Overlap is allowed and expected:
  // nobody has ever taken one down to make room.
  const unit = Math.max(22, Math.min(W, H) / (W < H ? 2.2 : 5.5));
  let y = -unit * 0.1;
  while (y < H) {
    const rh = unit * (0.75 + r() * 0.5);
    let x = -unit * 0.15 * r();
    while (x < W) {
      const wide = r() < 0.28, cw = rh * (wide ? 1.6 + r() * 0.3 : 0.72 + r() * 0.28);
      card(g, x, y + (r() - 0.5) * rh * 0.06, cw * 0.98, rh * 0.96, r, o);
      x += cw * (0.92 + r() * 0.06);
    }
    y += rh * 0.94;
  }
  // Damp: the oldest cards are at the foot, gone yellow, then brown, with a tide line.
  if (o.damp > 0) {
    const top = H * (1 - o.damp);
    const gr = g.createLinearGradient(0, top, 0, H);
    gr.addColorStop(0, 'rgba(150,110,40,0)'); gr.addColorStop(0.35, 'rgba(150,110,40,0.28)'); gr.addColorStop(1, 'rgba(90,58,26,0.62)');
    g.fillStyle = gr; g.fillRect(0, top, W, H - top);
    g.strokeStyle = 'rgba(100,70,30,0.45)'; g.lineWidth = Math.max(1, H * 0.003);
    g.beginPath(); g.moveTo(0, top + H * o.damp * 0.3);
    for (let x = 0; x <= W; x += W / 12) g.lineTo(x, top + H * o.damp * (0.26 + r() * 0.1));
    g.stroke();
  }
  if (o.lit) {
    // Backlit: light through the paper. Warm, brighter at the middle of each pane.
    g.globalCompositeOperation = 'lighter';
    const gr = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.7);
    gr.addColorStop(0, 'rgba(255,200,140,0.22)'); gr.addColorStop(1, 'rgba(255,160,90,0.04)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
  } else if (o.glass) {
    // Daylight on the outside of the glass: the cards go dim and the sky slides across them.
    g.fillStyle = 'rgba(16,20,26,0.42)'; g.fillRect(0, 0, W, H);
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, 'rgba(200,215,230,0.20)'); gr.addColorStop(0.45, 'rgba(200,215,230,0.02)');
    gr.addColorStop(0.6, 'rgba(200,215,230,0.12)'); gr.addColorStop(1, 'rgba(200,215,230,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }
  // Glazing bars, a window's panes stacked up the stair.
  if (o.panes > 1) {
    const t = Math.max(2, Math.min(W, H) * 0.035);
    g.fillStyle = '#1c1614';
    for (let i = 1; i < o.panes; i++) g.fillRect(0, H * i / o.panes - t / 2, W, t);
    g.fillRect(0, 0, W, t * 0.8); g.fillRect(0, H - t * 0.8, W, t * 0.8); g.fillRect(0, 0, t * 0.8, H); g.fillRect(W - t * 0.8, 0, t * 0.8, H);
  }
  g.restore();
}
