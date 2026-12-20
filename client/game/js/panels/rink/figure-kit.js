// CLUSTER PUCK'S KITS PAINTED FOR THE CLOSE-UP FIGURE.
//
// A skater drawn as the figure (gl/arena-figures.js) wears a game sweater, padded pants and socks cut by figure.js
// (figure-kits.js rink) and painted by gl/figure-hd.js kitCloth in its sweater layout (uKitForm 1). This paints each
// man's kit into a block of one atlas, from his club's identity (club-crest.js) as the arena paints the old body's
// sweater (gl/arena.js paintJersey): the body (woven in the club's sett if it has one), its bands at the hem, the
// same bands at the elbows and round the socks, the yoke, the laced collar, the crest on the chest, the nameplate and
// number on the back and a number on each arm; the pants with a stripe down the outside of each leg.
//
// The cells are laid out as kitCloth reads them: the sweater u round the body (the chest at a quarter, his left side
// at a half, the back at three quarters) and v from the collar (1.462 m) to below the hem (0.812 m); each sleeve in its half
// of the sleeves' cell (his right arm first), the outside of the arm in the middle, from the shoulder (1.45 m) to the
// cuff (0.95 m); the pants and socks round each leg (the front at 0, the outside at a quarter), the pants from the
// waist (1.09 m) to the knee, the socks from 0.68 m to the skate. Sizes are today's pro sweater: the crest about 30
// cm across, the back number 25 cm tall, the arm numbers 9 cm, the name 7 cm (cluster-puck-players-v2.md, section 4).

import { paintCrest, settCanvas, crestPicsIn } from '../club-crest.js';
import { filterBound } from '../gl/core/texture.js';

const ATLAS = 2048, BLOCK = 512, PER = ATLAS / BLOCK, MAX = PER * PER;
// each block's cells, in pixels from its corner
const CELLS = { jersey: [0, 0, 512, 320], sleeves: [0, 320, 512, 96], pants: [0, 416, 256, 96], socks: [256, 416, 256, 96] };
// the cloth's size in metres: round it (girth) and down it (length) for each cell
const SIZE = { jersey: [1.3, 0.65], sleeves: [0.44, 0.5], pants: [0.62, 0.515], socks: [0.36, 0.51] };
const TOP = { jersey: 1.462, sleeves: 1.45, pants: 1.09, socks: 0.68 };
const FACE = '"Saira Condensed", "Arial Narrow", "Roboto Condensed", sans-serif';
const TAU = Math.PI * 2;

// The kit's colour or a fallback
const col = (v, d) => (typeof v === 'string' && v ? v : d);

function newCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

// The atlas on `gl`, and the cells for a man. `kitFor({ kit, num, name })` returns the record's kit
// ({ cell, sleeves, pants, socks, patch, form }) for gl/figure-hd.js, painting his block the first time he's seen;
// the block least recently used is given up for a new man.
export function createRinkKits(gl) {
  const tex = gl.createTexture(), cv = newCanvas(BLOCK, BLOCK), c = cv.getContext('2d');
  const prevUnit = gl.getParameter(gl.ACTIVE_TEXTURE);
  gl.activeTexture(gl.TEXTURE2);
  const prev = gl.getParameter(gl.TEXTURE_BINDING_2D);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ATLAS, ATLAS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  filterBound(gl, { mip: true, wrap: gl.CLAMP_TO_EDGE });
  gl.bindTexture(gl.TEXTURE_2D, prev);
  gl.activeTexture(prevUnit);
  const blocks = new Map();
  let frame = 0;
  const cellOf = (i, name) => {
    const [x, y, w, h] = CELLS[name], bx = (i % PER) * BLOCK, by = Math.floor(i / PER) * BLOCK;
    return Float32Array.from([(bx + x) / ATLAS, (by + y) / ATLAS, w / ATLAS, h / ATLAS]);
  };
  return {
    tex,
    tick() { frame++; },
    kitFor(m) {
      const K = m.kit || {}, key = [K.clubName || '', K.jersey, K.trim, K.pants, K.sock, K.stripes ? 1 : 0, K.crest || '', crestPicsIn(), m.num ?? '', m.name || ''].join('|');
      let e = blocks.get(key);
      if (!e) {
        let i = blocks.size;
        if (i >= MAX) {
          let oldK = null, oldE = null;
          for (const [k, v] of blocks) if (!oldE || v.used < oldE.used) { oldK = k; oldE = v; }
          blocks.delete(oldK); i = oldE.i;
        }
        paintBlock(c, m);
        const prevUnit = gl.getParameter(gl.ACTIVE_TEXTURE);
        gl.activeTexture(gl.TEXTURE2);
        const prev = gl.getParameter(gl.TEXTURE_BINDING_2D);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, (i % PER) * BLOCK, Math.floor(i / PER) * BLOCK, gl.RGBA, gl.UNSIGNED_BYTE, cv);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.bindTexture(gl.TEXTURE_2D, prev);
        gl.activeTexture(prevUnit);
        e = { i, used: frame, kit: { cell: cellOf(i, 'jersey'), sleeves: cellOf(i, 'sleeves'), pants: cellOf(i, 'pants'), socks: cellOf(i, 'socks'), patch: null, form: 1 } };
        blocks.set(key, e);
      }
      e.used = frame;
      return e.kit;
    },
    dispose() { gl.deleteTexture(tex); blocks.clear(); },
  };
}

// ── painting ──────────────────────────────────────────────────────────────────────────────────────
// Work in a cell in metres: x round it from its u 0, y its height on the figure (m). `fn(c, X, Y, k)` draws; X and
// Y take metres to the cell's pixels and k is pixels a metre round it.
function inCell(c, name, fn) {
  const [x0, y0, w, h] = CELLS[name], [G, Lm] = SIZE[name], top = TOP[name];
  c.save();
  c.beginPath(); c.rect(x0, y0, w, h); c.clip();
  fn(c, (u) => x0 + (u / G) * w, (y) => y0 + ((top - y) / Lm) * h, w / G, h / Lm, x0, y0, w, h);
  c.restore();
}
// The bands round the hem, as `[y0, y1, colour, pattern]` from the bottom up, in metres above the hem: the club's
// own (`K.hem`, `at` and `w` from the hem, 0, to the collar, 1) or two in the trim
function hemBands(K) {
  const L = 0.652;
  if (Array.isArray(K.hem) && K.hem.length) return K.hem.map((b) => [(b.at - 0.04) * L, (b.at - 0.04 + b.w) * L, col(b.col, K.trim), b]);
  if (K.stripes) return [];
  return [[0.018, 0.058, col(K.trim, '#e8e8e8')], [0.072, 0.084, col(K.trim, '#e8e8e8')]];
}
const _setts = new WeakMap();
function settFill(c, sett) {
  let p = _setts.get(sett);
  if (p === undefined) { const cv = settCanvas(sett, 0.18); p = cv ? c.createPattern(cv, 'repeat') : null; _setts.set(sett, p); }
  return p;
}
function paintBlock(c, m) {
  const K = m.kit || {}, club = K.club || null, base = col(K.jersey, '#2a4b8d'), trim = col(K.trim, '#e8e8e8');
  // the body, woven in the club's sett if it has one; an official's black stripes 5 cm wide every 12 cm round him
  const fillBody = (x, y, w, h, ku) => {
    c.fillStyle = base; c.fillRect(x, y, w, h);
    if (K.body === 'sett' && club?.sett) { const p = settFill(c, club.sett); if (p) { c.fillStyle = p; c.fillRect(x, y, w, h); } }
    if (K.stripes) { c.fillStyle = '#141414'; for (let i = 0; i < w; i += 0.12 * ku) c.fillRect(x + i, y, 0.05 * ku, h); }
  };
  const bands = hemBands(K);
  const band = (c, X, Y, y0, y1, colour, b, x0, w) => {
    const top = Y(y1), h = Math.max(1, Y(y0) - top);
    if (b?.pattern === 'sett' && club?.sett) c.fillStyle = settFill(c, club.sett) || colour; else c.fillStyle = colour;
    c.fillRect(x0, top, w, h);
    if (b?.pattern === 'dice') { const n = Math.max(1, b.rows | 0 || 2), ch = h / n, pairs = Math.max(1, Math.round(w / (2 * ch))), cw = w / (2 * pairs); c.fillStyle = b.alt || trim; for (let r = 0; r < n; r++) for (let x = (r % 2) * cw; x < w; x += 2 * cw) c.fillRect(x0 + x, top + r * ch, cw, ch); }
    if (b?.pattern === 'gems') { const g = club?.gems || {}, r = Math.max(1, h * 0.3), step = Math.max(4, h * 1.25), y = top + h / 2; for (let x = step / 2; x < w; x += step) { c.fillStyle = g.edge || '#000'; c.beginPath(); c.arc(x0 + x, y, r + 0.7, 0, TAU); c.fill(); c.fillStyle = g.gem || '#fff'; c.beginPath(); c.arc(x0 + x, y, r, 0, TAU); c.fill(); } }
  };
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, BLOCK, BLOCK);

  // the sweater
  inCell(c, 'jersey', (c, X, Y, ku, kv, x0, y0, w, h) => {
    fillBody(x0, y0, w, h, ku);
    for (const [a, b, colour, B] of bands) band(c, X, Y, 0.83 + a, 0.83 + b, colour, B, x0, w);
    // the yoke across the shoulders, front and back
    if (K.yoke || !club) { c.fillStyle = col(K.yoke, trim); const t = Y(1.442), bt = Y(club ? 1.405 : 1.43); c.fillRect(x0, t, w, bt - t); }
    // the collar: a laced V at the throat, in the yoke's colour, its laces crossing it
    const cx = X(0.325), vw = 0.035 * ku, vt = Y(1.462), vb = Y(1.385);
    c.fillStyle = col(K.yoke, trim); c.beginPath(); c.moveTo(cx - vw, vt); c.lineTo(cx, vb); c.lineTo(cx + vw, vt); c.closePath(); c.fill();
    c.fillStyle = base; c.beginPath(); c.moveTo(cx - vw * 0.55, vt); c.lineTo(cx, vb - (vb - vt) * 0.3); c.lineTo(cx + vw * 0.55, vt); c.closePath(); c.fill();
    c.strokeStyle = '#f2f2ee'; c.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) { const y = vt + (vb - vt) * (0.15 + i * 0.18), hw = vw * 0.6 * (1 - (i + 0.5) / 5); c.beginPath(); c.moveTo(cx - hw, y); c.lineTo(cx + hw, y + 3); c.moveTo(cx + hw, y); c.lineTo(cx - hw, y + 3); c.stroke(); }
    // the crest on the chest: the club's, or a roundel with its mark
    const crX = X(0.325), crY = Y(1.18), size = 0.3 * ku;
    c.save(); c.translate(crX, crY); c.scale(1, kv / ku);
    if (!club || !K.badge || !paintCrest(c, club, 0, 0, size)) {
      c.fillStyle = trim; c.beginPath(); c.arc(0, 0, size * 0.42, 0, TAU); c.fill();
      c.lineWidth = size * 0.035; c.strokeStyle = '#141414'; c.stroke();
      c.fillStyle = base; c.beginPath();
      const r = size * 0.3;
      if (K.crest === 'v') { c.moveTo(-r * 0.65, -r * 0.6); c.lineTo(0, r * 0.75); c.lineTo(r * 0.65, -r * 0.6); c.lineTo(r * 0.3, -r * 0.6); c.lineTo(0, r * 0.12); c.lineTo(-r * 0.3, -r * 0.6); }
      else if (K.crest === 'd') { c.moveTo(0, -r * 0.8); c.lineTo(r * 0.62, 0); c.lineTo(0, r * 0.8); c.lineTo(-r * 0.62, 0); }
      else c.arc(0, 0, r * 0.5, 0, TAU);
      c.closePath(); c.fill();
    }
    c.restore();
    // the back: the nameplate across the shoulders and the number under it
    const fill = col(K.number, trim), edge = col(K.numberEdge, 'rgba(0,0,0,0.55)'), num = String(m.num ?? ''), name = String(m.name || '').toUpperCase();
    const bx = X(0.975);
    lettering(c, num, bx, Y(1.16), 0.25, ku, kv, fill, edge, 0.36);
    if (name) lettering(c, name, bx, Y(1.375), 0.065, ku, kv, fill, edge, 0.42, 700);
  });

  // the sleeves: the stripes at the elbow (the hem's bands, closer), the yoke over the shoulder, the arm numbers (each
  // arm is half the cell, so half its pixels a metre)
  inCell(c, 'sleeves', (c, X, Y, ku, kv, x0, y0, w, h) => {
    fillBody(x0, y0, w, h, ku);
    const low = bands.filter(([a]) => a < 0.18), k = 0.75;
    for (const [a, b, colour, B] of low) band(c, X, Y, 1.0 + a * k, 1.0 + b * k, colour, B, x0, w);
    if (K.yoke || !club) { c.fillStyle = col(K.yoke, trim); const t = Y(1.45), bt = Y(club ? 1.41 : 1.435); c.fillRect(x0, t, w, bt - t); }
    const fill = col(K.number, trim), edge = col(K.numberEdge, 'rgba(0,0,0,0.55)'), num = String(m.num ?? '');
    // the outside of each arm is the middle of its half
    for (const half of [0, 1]) lettering(c, num, x0 + w * (half * 0.5 + 0.25), Y(1.29), 0.09, ku / 2, kv, fill, edge, 0.11);
  });

  // the pants: the club's dark colour, a stripe down the outside of each leg, the waistband and a band at the hem
  inCell(c, 'pants', (c, X, Y, ku, kv, x0, y0, w, h) => {
    const pc = col(K.pants, '#16181c');
    c.fillStyle = pc; c.fillRect(x0, y0, w, h);
    c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x0, Y(1.09), w, Y(1.05) - Y(1.09));
    c.fillStyle = trim; const sx = x0 + w * 0.25, sw = 0.035 * ku;
    c.fillRect(sx - sw / 2, y0, sw, h);
    c.fillStyle = col(K.yoke, base); c.fillRect(sx - sw * 0.18, y0, sw * 0.36, h);
    c.fillStyle = trim; c.fillRect(x0, Y(0.605), w, Y(0.585) - Y(0.605));
  });

  // the socks: his sweater's colour, the hem's bands round the calf, the cuff at the top under the pants
  inCell(c, 'socks', (c, X, Y, ku, kv, x0, y0, w, h) => {
    c.fillStyle = col(K.sock, base); c.fillRect(x0, y0, w, h);
    if (K.body === 'sett' && club?.sett) { const p = settFill(c, club.sett); if (p) { c.fillStyle = p; c.fillRect(x0, y0, w, h); } }
    for (const [a, b, colour, B] of bands) band(c, X, Y, 0.33 + a * 1.3, 0.33 + b * 1.3, colour, B, x0, w);
    // clear tape round the shin over the sock, just under the knee: a sheen
    c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(x0, Y(0.47), w, Y(0.42) - Y(0.47));
  });
}

// Lettering centred at (x, y), `tall` metres high in a cell `ku` pixels a metre round it and `kv` down it, no wider
// than `wide` metres: filled, edged, and with a dark outline round the edge as tackle twill is stitched.
function lettering(c, text, x, y, tall, ku, kv, fill, edge, wide, weight = 800) {
  if (!text) return;
  const px = (tall * ku) / 0.72;
  c.save(); c.translate(x, y); c.scale(1, kv / ku);
  c.font = `${weight} ${px}px ${FACE}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  const max = wide * ku;
  c.lineWidth = px * 0.16; c.strokeStyle = '#111214'; c.strokeText(text, 0, 0, max);
  c.lineWidth = px * 0.09; c.strokeStyle = edge; c.strokeText(text, 0, 0, max);
  c.fillStyle = fill; c.fillText(text, 0, 0, max);
  c.restore();
}

// One man's block painted on a 2-D context of 512 by 512 (the Rink Lab shows it)
export { paintBlock as paintRinkKitBlock };
