// A holosign's floating panels: `look.holo` rows ({ text, sub, font, subFont, hex }) painted in faces from the
// house library (room-marks.js MARK_FONTS) and hung in the air round the globe gl/room-decor.js draws, as light
// (setDecals 'glow'). The first row is the title, wide and over the globe; the rest stand in an arc at its waist,
// each turned out from the middle, and every panel is painted on both sides so it reads from behind too.
// The words are content (the furniture's file); nothing here knows what a holosign says.
// Its podium's hand panel (gl/room-decor.js draws the podium) is a palm laid on the slope as light, dim until it's
// pressed. The server can change a sign for one player (`holo_set`, setHoloState): press its panel, and swap its rows
// for others (the Lattice's sign turning to tell you to go on once you've touched it).
import { facing, holoPodium } from '../../../shared/room-layout.js';
import { loadFont } from './room-marks.js';

const TITLE_FONT = 'Monoton', HEAD_FONT = 'Audiowide', SUB_FONT = 'Share Tech Mono';

// furniture id -> { rows, press, done }, this player's own (`holo_set`); 'holo:changed' on window tells a room to
// lay its signs again
const STATE = new Map();
// A sign held while you walk up to it (freelook-view.js owWalkStart): what the server sends it waits until your palm
// lands (releaseHolo), so the print lights under your hand and not as you type. The press goes on at once; anything
// else (the turn to its after-rows) once the surge has let go of you, AFTER_MS later.
const HELD = new Map(), AFTER_MS = 3000;
export function holdHolo(id) { if (id != null && !HELD.has(String(id))) HELD.set(String(id), []); }
export function releaseHolo(id) {
  const q = HELD.get(String(id));
  HELD.delete(String(id));
  if (!q) return;
  setHoloState(id, { press: true });
  const rest = q.filter((st) => !st.press);
  if (rest.length) setTimeout(() => { for (const st of rest) setHoloState(id, st); }, AFTER_MS);
}
export function setHoloState(id, st) {
  if (id == null) return;
  const q = HELD.get(String(id));
  // (a hold that's never released, the walk cut short, lets go on its own)
  if (q) { q.push(st); if (q.length === 1) setTimeout(() => { if (HELD.get(String(id)) === q) releaseHolo(id); }, 12000); return; }
  const was = STATE.get(String(id)) || {};
  if (st.press && !was.press) PRESSED.set(String(id), typeof performance !== 'undefined' ? performance.now() : Date.now());
  STATE.set(String(id), { ...was, ...st });
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('holo:changed', { detail: { id: String(id) } }));
}
// when each sign's palm was pressed (performance.now()): the flare in its light and the wave across the floor
const PRESSED = new Map();
const stateOf = (p) => STATE.get(String(p.id)) || STATE.get(String(p.fid || '')) || null;
// each sign's panels as last hung, their lit faces' corners in the room (holoPanelQuads), so the X-90's carve can fold
// them into the globe (freelook-view.js owHeldDraw); a sign whose state says `retract` hangs none, only its hand panel
const QUADS = new Map();
export const holoPanelQuads = (id) => QUADS.get(String(id)) || [];

// the hand panel: a right hand's print in light, drawn as a reader shows it: a lit outline with the knuckle creases,
// the palm's lines and a fingerprint whorl on each tip, inside a bracketed frame with tick marks. Pressed it floods
// white; done it sits dim and steady. The scan bar and the pulse are holoTick's, over this.
function paintPalm(col, mode) {
  const W = 512, H = 384, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), hot = mode === 'press', k = hot ? 1 : mode === 'done' ? 0.45 : 0.85, ink = hot ? '#ffffff' : col;
  if (hot) { const w = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.55); w.addColorStop(0, rgba('#ffffff', 0.6)); w.addColorStop(1, rgba(col, 0.15)); g.fillStyle = w; g.fillRect(0, 0, W, H); }
  // the reticle: a glowing ring with a dashed outer track, an inner hairline and two bright arcs, the print inside it
  const cx0 = W / 2, cy0 = H / 2 - 12, R = 140;
  g.lineCap = 'round'; g.shadowColor = col; g.shadowBlur = 14;
  g.strokeStyle = rgba(col, 0.9 * k); g.lineWidth = 6; g.beginPath(); g.arc(cx0, cy0, R, 0, Math.PI * 2); g.stroke();
  g.shadowBlur = 0;
  g.strokeStyle = rgba(col, 0.35 * k); g.lineWidth = 2; g.beginPath(); g.arc(cx0, cy0, R - 14, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = rgba(col, 0.6 * k); g.lineWidth = 5;
  for (let i = 0; i < 36; i++) { if (i % 9 === 8) continue; const a0 = i * Math.PI / 18; g.beginPath(); g.arc(cx0, cy0, R + 14, a0 + 0.03, a0 + 0.13); g.stroke(); }
  g.strokeStyle = rgba(col, 0.95 * k); g.lineWidth = 3;
  for (const a0 of [-2.6, 0.55]) { g.beginPath(); g.arc(cx0, cy0, R + 26, a0, a0 + 0.9); g.stroke(); }
  // circuit traces off the ring to the panel's edges, each ending in a node
  g.lineWidth = 2; g.strokeStyle = rgba(col, 0.45 * k); g.fillStyle = rgba(col, 0.8 * k);
  for (const [sy, sx] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const ax = cx0 + sx * R * 0.9, ay = cy0 + sy * R * 0.44, ex = sx < 0 ? 14 : W - 14;
    g.beginPath(); g.moveTo(ax + sx * 18, ay); g.lineTo(ax + sx * 40, ay + sy * 22); g.lineTo(ex, ay + sy * 22); g.stroke();
    g.beginPath(); g.arc(ax + sx * 40, ay + sy * 22, 4, 0, Math.PI * 2); g.fill();
  }
  g.save(); g.translate(cx0 + 6, cy0 + 50); g.scale(0.68, 0.68); g.shadowColor = hot ? '#ffffff' : col; g.shadowBlur = hot ? 36 : 22;
  g.lineJoin = g.lineCap = 'round';
  // fingers spread wide: [x at the knuckle, length, lean, width]; the thumb out to the left and down
  const F = [[-52, 108, -0.36, 30], [-18, 136, -0.12, 32], [18, 140, 0.1, 32], [52, 114, 0.32, 29]];
  const hand = new Path2D();
  hand.ellipse(0, 0, 70, 78, 0, 0, Math.PI * 2);
  const tips = [];
  for (const [x, len, a, w] of F) {
    const f = new Path2D(); f.roundRect(-w / 2, -len, w, len + 12, w / 2);
    const m = new DOMMatrix().translate(x, -44).rotate(a * 57.3); hand.addPath(f, m);
    tips.push([x + Math.sin(a) * (len - 20), -44 - Math.cos(a) * (len - 20), a, w, len]);
  }
  { const t = new Path2D(); t.roundRect(-15, -92, 30, 100, 15); hand.addPath(t, new DOMMatrix().translate(-62, 6).rotate(-58)); }
  // the print itself is lit solid, pale toward white, with ridge lines cut through it like a real inked palm
  const pale = hot ? '#ffffff' : '#e8f6ff';
  g.fillStyle = rgba(pale, (hot ? 0.95 : 0.72) * k); g.fill(hand);
  g.shadowBlur = 0;
  g.save(); g.clip(hand);
  g.strokeStyle = rgba(col, 0.55 * k); g.lineWidth = 2.2;
  for (let r = 14; r < 200; r += 7) { g.beginPath(); g.ellipse(-6, 20, r * 1.15, r, 0.2, 0, Math.PI * 2); g.stroke(); }
  g.restore();
  g.strokeStyle = rgba(ink, k); g.lineWidth = 5; g.stroke(hand);
  // the creases: two across each finger, the palm's three lines
  g.strokeStyle = rgba(ink, 0.55 * k); g.lineWidth = 2.5;
  for (const [x, len, a, w] of F) for (const t of [0.38, 0.66]) {
    const d = -44 - len * t * Math.cos(a) * 0 , cx = x + Math.sin(a) * len * t, cy = -44 - Math.cos(a) * len * t;
    g.beginPath(); g.moveTo(cx - Math.cos(a) * w * 0.32, cy - Math.sin(a) * w * 0.32); g.lineTo(cx + Math.cos(a) * w * 0.32, cy + Math.sin(a) * w * 0.32); g.stroke();
  }
  g.beginPath(); g.moveTo(-58, -18); g.quadraticCurveTo(0, -40, 60, -30); g.stroke();
  g.beginPath(); g.moveTo(-60, 4); g.quadraticCurveTo(-5, -8, 40, 14); g.stroke();
  g.beginPath(); g.moveTo(-36, -22); g.quadraticCurveTo(-50, 30, -22, 66); g.stroke();
  // a whorl on every tip
  g.lineWidth = 1.6; g.strokeStyle = rgba(ink, 0.6 * k);
  for (const [x, y, a, w] of tips) for (let r = 3; r < w * 0.42; r += 3.5) { g.beginPath(); g.ellipse(x, y, r, r * 1.3, a, 0.3, Math.PI * 1.85); g.stroke(); }
  // a point of light just past each fingertip, as the reader picks it up
  g.shadowColor = hot ? '#ffffff' : col; g.shadowBlur = 18; g.fillStyle = rgba(hot ? '#ffffff' : pale, k);
  for (const [x, y, a, , len] of tips) { g.beginPath(); g.arc(x + Math.sin(a) * 34, y - Math.cos(a) * 34, 7, 0, Math.PI * 2); g.fill(); }
  g.shadowBlur = 0;
  g.restore();
  // the readout under it
  g.font = '600 22px monospace'; g.textAlign = 'center'; g.fillStyle = rgba(hot ? '#ffffff' : col, 0.85 * k);
  g.fillText(hot ? 'MATCH' : mode === 'done' ? 'LOGGED' : 'PLACE HAND', W / 2, H - 30);
  return cv;
}
// the bar of light that sweeps up the print while it waits
let SCAN = null;
function scanTex() {
  if (SCAN) return SCAN;
  const W = 256, H = 64, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), v = g.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, 'rgba(255,255,255,0)'); v.addColorStop(0.5, 'rgba(255,255,255,1)'); v.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'destination-in';
  const h = g.createLinearGradient(0, 0, W, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(0.15, 'rgba(0,0,0,1)'); h.addColorStop(0.85, 'rgba(0,0,0,1)'); h.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = h; g.fillRect(0, 0, W, H);
  SCAN = cv;
  return cv;
}
// each sign's print, in the room: its middle, for the light it throws (holoLights)
const PALMS = new Map();

const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };

// fit a line of text to a width at the largest size up to `px`
function fit(g, text, font, px, maxW) {
  let s = px;
  for (; s > 10; s -= 2) { g.font = `${s}px "${font}"`; if (g.measureText(text).width <= maxW) break; }
  return s;
}

// where the lasers land on a panel, as fractions across and down it: the four corners and two along the top and the
// bottom edge. The rays (holoSigns hang) end here and the panel paints a hot spot at each, so the sign reads as drawn
// by the beams that reach it.
const LAND = [[0, 0], [1, 0], [1, 1], [0, 1], [0.3, 0], [0.7, 0], [0.3, 1], [0.7, 1]];
const INSET = 10;   // px: the frame's line in from the canvas edge, where the landing spots sit

// a panel as a projector would draw it in haze: a frame traced in laser line, a faint raster of scan lines filling it,
// the words in hot white with the colour bloomed round them. All light (it's added over the room); legibility comes
// from the dark room and a small smoked backing (plate) behind the words alone.
function paint(row, col, title) {
  const W = 1024, H = title ? 300 : row.sub ? 420 : 260, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), hex = row.hex || col, e = INSET;
  // the words alone, solid, for the dark outline behind them (plate): never the frame or the raster
  const mk = document.createElement('canvas'); mk.width = W; mk.height = H;
  const m = mk.getContext('2d');
  g.lineCap = 'round'; g.lineJoin = 'round';
  // a laser line: a soft halo of the colour, then the hot core
  const beam = (path, w = 2.2, a = 1) => {
    g.save(); g.strokeStyle = rgba(hex, 0.35 * a); g.lineWidth = w * 5; g.shadowColor = hex; g.shadowBlur = 14; g.stroke(path);
    g.shadowBlur = 0; g.strokeStyle = rgba(hex, 0.9 * a); g.lineWidth = w * 1.8; g.stroke(path);
    g.strokeStyle = rgba('#f2fbff', a); g.lineWidth = w * 0.7; g.stroke(path); g.restore();
  };
  // the raster: scan lines across, faint, strongest near the top and bottom where the beams come in, with the gaps
  // between them dark so it reads as light swept across the air, not a lit pane
  for (let y = e + 6; y < H - e - 4; y += 7) {
    const t = (y - e) / (H - 2 * e), k = 0.05 + 0.09 * (Math.pow(1 - t, 6) + Math.pow(t, 6));
    const gr = g.createLinearGradient(e, 0, W - e, 0);
    gr.addColorStop(0, rgba(hex, 0)); gr.addColorStop(0.12, rgba(hex, k)); gr.addColorStop(0.88, rgba(hex, k)); gr.addColorStop(1, rgba(hex, 0));
    g.fillStyle = gr; g.fillRect(e, y, W - 2 * e, 1.4);
  }
  // the frame: long brackets at the corners and a broken line along the top and bottom, each run a laser stroke
  const fr = new Path2D(), L = Math.min(150, H * 0.35);
  for (const [x, y, sx, sy] of [[e, e, 1, 1], [W - e, e, -1, 1], [W - e, H - e, -1, -1], [e, H - e, 1, -1]]) { fr.moveTo(x + sx * L, y); fr.lineTo(x, y); fr.lineTo(x, y + sy * L * 0.6); }
  beam(fr, 2.4);
  const runs = new Path2D();
  for (const y of [e, H - e]) for (const [a, b] of [[0.2, 0.26], [0.34, 0.66], [0.74, 0.8]]) { runs.moveTo(W * a, y); runs.lineTo(W * b, y); }
  beam(runs, 1.3, 0.6);
  // where each laser lands: a hot spot with a small cross of flare
  for (const [fx, fy] of LAND) {
    const x = e + fx * (W - 2 * e), y = e + fy * (H - 2 * e), b = g.createRadialGradient(x, y, 0, x, y, 26);
    b.addColorStop(0, 'rgba(255,255,255,1)'); b.addColorStop(0.25, rgba(hex, 0.8)); b.addColorStop(1, rgba(hex, 0));
    g.fillStyle = b; g.fillRect(x - 26, y - 26, 52, 52);
    g.fillStyle = rgba('#ffffff', 0.7); g.fillRect(x - 18, y - 0.75, 36, 1.5); g.fillRect(x - 0.75, y - 10, 1.5, 20);
  }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // the words as a laser projector draws them: each glyph's outline traced by the beam (a bloom of the colour, a
  // line of it, a white-hot core), and inside it the raster the scanner sweeps, fine lines of the colour with dark
  // between. The outline is what reads; the fill makes the letters solid enough to read at a distance.
  const glowText = (text, font, px, y, core, spacing = 0) => {
    const set = (c) => { c.font = `${px}px "${font}"`; c.textAlign = 'center'; c.textBaseline = 'middle'; if ('letterSpacing' in c) c.letterSpacing = `${spacing}px`; };
    // the scanned fill, drawn off to one side so the line mask touches the letters alone
    const fc = document.createElement('canvas'); fc.width = W; fc.height = H;
    const f = fc.getContext('2d'); set(f);
    f.fillStyle = rgba(hex, 0.75); f.fillText(text, W / 2, y);
    f.globalCompositeOperation = 'destination-in'; f.fillStyle = '#000';
    const pitch = Math.max(3, Math.round(px / 22));
    for (let yy = 0; yy < H; yy += pitch) f.fillRect(0, yy, W, Math.max(1, pitch - 1.5));
    g.save(); g.globalCompositeOperation = 'lighter'; g.drawImage(fc, 0, 0); g.restore();
    set(g);
    const lw = Math.max(1.2, px * 0.022);
    g.save(); g.lineJoin = 'round';
    g.shadowColor = hex; g.shadowBlur = px * 0.22; g.strokeStyle = rgba(hex, 0.45); g.lineWidth = lw * 3.2; g.strokeText(text, W / 2, y);
    g.shadowBlur = px * 0.05; g.strokeStyle = hex; g.lineWidth = lw * 1.7; g.strokeText(text, W / 2, y);
    g.shadowBlur = 0; g.strokeStyle = core; g.lineWidth = lw * 0.7; g.strokeText(text, W / 2, y);
    g.restore();
    set(m); m.fillStyle = m.strokeStyle = '#000'; m.lineWidth = lw * 3.2; m.lineJoin = 'round'; m.fillText(text, W / 2, y); m.strokeText(text, W / 2, y);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
  };
  const head = row.font || (title ? TITLE_FONT : HEAD_FONT), sub = row.subFont || SUB_FONT;
  const hy = row.sub ? H * 0.4 : H / 2;
  const hs = title ? 12 : 6;
  glowText(row.text, head, fit(g, row.text, head, title ? 140 : row.sub ? 150 : 180, W - 2 * e - 200), hy, '#fbfeff', hs);
  if (row.sub) {
    // a rule between, drawn as a laser, with a lit diamond at its middle
    const ry = H * 0.62, rl = new Path2D();
    rl.moveTo(W * 0.24, ry); rl.lineTo(W * 0.46, ry); rl.moveTo(W * 0.54, ry); rl.lineTo(W * 0.76, ry);
    beam(rl, 1.1, 0.8);
    g.save(); g.translate(W / 2, ry); g.rotate(Math.PI / 4); g.shadowColor = hex; g.shadowBlur = 12; g.fillStyle = '#f2fbff'; g.fillRect(-6, -6, 12, 12); g.restore();
    glowText(row.sub.toUpperCase(), sub, fit(g, row.sub.toUpperCase(), sub, 46, W - 2 * e - 220), H * 0.79, rgba('#e8f7ff', 0.95), 3);
  }
  return { src: cv, aspect: H / W, mask: mk };
}

// what the light hangs in, painted and lit by the room: added light alone can't show on a white room like the
// Lattice, so under each panel a feathered smoke of the colour, no edge to it, and under a beam or the haze a faint
// tint of it (fade: how strong the copy is)
const VEILS = new Map();
function veil(src, col, fade, feather) {
  const id = src;
  if (VEILS.has(id)) return VEILS.get(id);
  const W = 256, H = Math.max(64, Math.round(256 * src.height / src.width)), cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  if (feather) {
    // a soft field, densest in the middle, darker than the colour so the light over it stands out
    const n = parseInt(col.slice(1), 16), dk = `${(n >> 16 & 255) * 0.18 | 0},${(n >> 8 & 255) * 0.22 | 0},${(n & 255) * 0.3 | 0}`;
    const b = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W * 0.5);
    b.addColorStop(0, `rgba(${dk},${fade})`); b.addColorStop(0.7, `rgba(${dk},${fade * 0.6})`); b.addColorStop(1, `rgba(${dk},0)`);
    g.setTransform(1, 0, 0, H / W, 0, 0); g.fillStyle = b; g.fillRect(0, 0, W, W);
  } else { g.globalAlpha = fade; g.drawImage(src, 0, 0, W, H); }
  VEILS.set(id, cv);
  return cv;
}

// what keeps the words legible: added light can't darken a lit room, so behind each panel a dark, see-through
// outline of the panel's words, painted and not lit: the letters alone grown a few pixels and filled near
// black, so they read against anything behind them without a dark shape of their own round the sign
const PLATES = new Map();
function plate(src, fill = 'rgba(2,7,16,0.5)') {
  const k = PLATES.get(src)?.[fill]; if (k) return k;
  const W = 512, H = Math.round(512 * src.height / src.width), cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), r = 3;
  g.filter = 'blur(4px)';   // a soft feathered shadow, not a hard black rim
  // grow the strokes: the panel stamped round a ring, then everything it covered filled dark
  for (let i = 0; i < 16; i++) { const t = i / 16 * Math.PI * 2; g.drawImage(src, Math.cos(t) * r, Math.sin(t) * r, W, H); }
  g.drawImage(src, 0, 0, W, H);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = fill; g.fillRect(0, 0, W, H);
  PLATES.set(src, { ...PLATES.get(src), [fill]: cv });
  return cv;
}

// a laser ray's face, v 0 at the lens and 1 where it lands: across it a hot white core in a soft fringe of the colour,
// along it bright out of the lens, thinning through the air, flaring again at the hit, with a few motes of dust
// catching it
const LASERS = new Map();
const mixHex = (a, b, k, alpha) => { const A = hexRgb(a), B = hexRgb(b); return `rgba(${A.map((x, i) => Math.round((x + (B[i] - x) * k) * 255)).join(',')},${alpha})`; };
// the spread's face, v 0 at the lens and 1 at the panel's edge: soft across, faint near the lens and fuller at the sign
const FANS = new Map();
function fanTex(col) {
  if (FANS.has(col)) return FANS.get(col);
  const W = 64, H = 128, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const across = g.createLinearGradient(0, 0, W, 0);
  for (let i = 0; i <= 8; i++) { const x = i / 8, d = (x - 0.5) * 2; across.addColorStop(x, rgba(col, 0.55 * (1 - d * d * 0.6))); }
  g.fillStyle = across; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'destination-in';
  const along = g.createLinearGradient(0, 0, 0, H);
  along.addColorStop(0, 'rgba(0,0,0,0.25)'); along.addColorStop(0.5, 'rgba(0,0,0,0.12)'); along.addColorStop(0.92, 'rgba(0,0,0,0.4)'); along.addColorStop(1, 'rgba(0,0,0,0.15)');
  g.fillStyle = along; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  FANS.set(col, cv);
  return cv;
}
function laserTex(col) {
  if (LASERS.has(col)) return LASERS.get(col);
  const W = 32, H = 256, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  // across: a gaussian, a thin white-hot core inside the colour and a long faint skirt of scatter
  const across = g.createLinearGradient(0, 0, W, 0);
  for (let i = 0; i <= 16; i++) {
    // (David 2026-12-03: hard white lines read as wires; light is a soft coloured shaft with a faint core)
    const x = i / 16, d = (x - 0.5) * 2, core = Math.exp(-d * d * 40), skirt = Math.exp(-d * d * 3.5);
    across.addColorStop(x, mixHex(col, '#ffffff', core * 0.45, Math.min(1, core * 0.8 + skirt * 0.4)));
  }
  g.fillStyle = across; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'destination-in';
  const along = g.createLinearGradient(0, 0, 0, H);
  // bright at the lens, spreading thin on its way out, a little brighter again where it lands on the panel
  along.addColorStop(0, 'rgba(0,0,0,1)'); along.addColorStop(0.12, 'rgba(0,0,0,0.6)'); along.addColorStop(0.55, 'rgba(0,0,0,0.25)'); along.addColorStop(0.93, 'rgba(0,0,0,0.3)'); along.addColorStop(1, 'rgba(0,0,0,0.7)');
  g.fillStyle = along; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  // scintillation: haze crossing the beam makes it sparkle in fine grains along its core, never blobs
  let sd = 11;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < H; y += 2) { const k = rnd(); if (k > 0.8) { g.fillStyle = rgba(col, (k - 0.8) * 1.2); g.fillRect(W / 2 - 3 + rnd() * 6, y, 1 + (rnd() * 2 | 0), 1); } }
  g.globalCompositeOperation = 'source-over';
  LASERS.set(col, cv);
  return cv;
}
// a cloud of haze, lit a little by the sign: soft lobes, faded to nothing at every edge
const HAZES = new Map();
function hazeTex(col, k) {
  const id = col + k;
  if (HAZES.has(id)) return HAZES.get(id);
  const W = 256, H = 256, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  let sd = 31 + k * 977;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 22; i++) {
    const x = W * (0.2 + rnd() * 0.6), y = H * (0.25 + rnd() * 0.5), r = 30 + rnd() * 70, b = g.createRadialGradient(x, y, 0, x, y, r);
    b.addColorStop(0, rgba(i % 3 ? col : '#c8e8ff', 0.18)); b.addColorStop(1, rgba(col, 0));
    g.fillStyle = b; g.fillRect(0, 0, W, H);
  }
  HAZES.set(id, cv);
  return cv;
}

// THE GLOBE AS LIGHT. Nothing in it is a thing: every ring is a circle of light painted on a flat quad laid in the
// circle's own plane and added over the room (setDecals 'glow'), so it has no sides and no thickness from any angle,
// only the line of light. The meridians are four upright quads through the middle, the latitudes and halos flat ones,
// the orbits tilted, the core three crossed soft blobs, the projection a cone of crossed quads up from the lens, and
// a pool of the colour on the floor under it. All of it turns with the sign (holoTick) and brightens as you come up.
const LTEX = new Map();
function lightTex(kind, col) {
  const id = kind + col;
  if (LTEX.has(id)) return LTEX.get(id);
  const W = 256, cv = document.createElement('canvas');
  cv.width = cv.height = W;
  const g = cv.getContext('2d'), m = W / 2;
  if (kind === 'ring' || kind === 'dash' || kind === 'faint') {
    // a circle of light at the quad's edge, a hot line in a soft fringe, nothing inside it
    g.lineCap = 'round';
    const arcs = kind === 'dash' ? Array.from({ length: 27 }, (_, k) => [k / 27 * Math.PI * 2, (k + 0.7) / 27 * Math.PI * 2]) : [[0, Math.PI * 2]];
    for (const [w, a, c] of [[9, 0.18, col], [4, 0.5, col], [1.6, 0.95, '#eef9ff']]) {
      g.strokeStyle = rgba(c, a * (kind === 'faint' ? 0.6 : 1)); g.lineWidth = w;
      for (const [a0, a1] of arcs) { g.beginPath(); g.arc(m, m, m - 8, a0, a1); g.stroke(); }
    }
  } else if (kind === 'core') {
    const b = g.createRadialGradient(m, m, 0, m, m, m);
    b.addColorStop(0, rgba('#ffffff', 1)); b.addColorStop(0.12, rgba('#e8f7ff', 0.85)); b.addColorStop(0.35, rgba(col, 0.35)); b.addColorStop(1, rgba(col, 0));
    g.fillStyle = b; g.fillRect(0, 0, W, W);
  } else if (kind === 'cone') {
    // brightest at the lens (the bottom), thinning upward, and soft at both sides, a beam in haze
    const v = g.createLinearGradient(0, W, 0, 0);
    v.addColorStop(0, rgba('#ffffff', 0.9)); v.addColorStop(0.15, rgba(col, 0.55)); v.addColorStop(1, rgba(col, 0));
    g.fillStyle = v; g.fillRect(0, 0, W, W);
    g.globalCompositeOperation = 'destination-in';
    const h = g.createLinearGradient(0, 0, W, 0);
    h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(0.5, 'rgba(0,0,0,1)'); h.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = h; g.fillRect(0, 0, W, W);
    g.globalCompositeOperation = 'source-over';
  } else if (kind === 'pool') {
    // the colour on the floor, densest under the sign, with a faint ring where the light's edge falls
    const b = g.createRadialGradient(m, m, 0, m, m, m);
    b.addColorStop(0, rgba(col, 0.55)); b.addColorStop(0.55, rgba(col, 0.18)); b.addColorStop(0.8, rgba(col, 0.05)); b.addColorStop(1, rgba(col, 0));
    g.fillStyle = b; g.fillRect(0, 0, W, W);
    g.strokeStyle = rgba(col, 0.35); g.lineWidth = 2; g.beginPath(); g.arc(m, m, m * 0.62, 0, Math.PI * 2); g.stroke();
  }
  LTEX.set(id, cv);
  return cv;
}
// a flat quad of light round `c`, in the plane of the unit axes a and b, `r` from the middle to each edge
const discQuad = (c, a, b, r) => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => [c[0] + (a[0] * x + b[0] * y) * r, c[1] + (a[1] * x + b[1] * y) * r, c[2] + (a[2] * x + b[2] * y) * r]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const UP = [0, 1, 0], EW = [1, 0, 0], NS = [0, 0, 1];

function holoLight(out, p, L, G, c, col, st, orb) {
  const R = G.R, base = p.y0 || 0, k0 = `holo:${p.id}:L`;
  // added light alone vanishes on a pale room like the Lattice, so under each line a faint painted copy of its colour
  // (veil), flat and with no edge of its own: it reads as tinted air, and the light over it as the line
  const TINT = { ring: 0.75, faint: 0.5, dash: 0.75, core: 0.35, cone: 0.25, pool: 0.3 };
  const put = (key, kind, glow, n, quad, extra) => {
    const src = lightTex(kind, col), o = { ...orb, light: glow, ...extra };
    if (!extra?.wave) out.push({ key: `${k0}:${key}:tint`, src: veil(src, col, TINT[kind] ?? 0.5, false), n, quad, orb: { ...orb, still: o.still } });
    // a floor decal's tint sits a centimetre under its light, so the two never fight for the same depth
    const flat = extra?.floor, tq = flat ? quad.map((q) => [q[0], q[1] - 0.01, q[2]]) : quad;
    if (flat) { out[out.length - 1].quad = tq; out[out.length - 1].oneSided = true; }
    out.push({ key: `${k0}:${key}`, src, glow, n, quad, orb: o, oneSided: !!flat });
  };
  const disc = (key, cc, a, b, r, kind, glow, extra) => put(key, kind, glow, cross(a, b), discQuad(cc, a, b, r), extra);
  const at = (dy) => [c[0], c[1] + dy, c[2]];
  // the aperture's light (the projector, gl/room-decor.js holosign): a ring of light on its lip and a hot core in its
  // middle, both upright across the front and still; the signs turn round it, the projector doesn't. No globe.
  const [fu, fv] = facing((p.turn || 0) + 180), sub3 = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
  const nrm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const across = nrm(sub3(L.world(p.u - fv, p.v + fu, base + G.cy), c)), ar = R * 0.74;
  const still = { still: true };
  disc('iris', c, across, UP, ar * 0.96, 'ring', 1.1, still);
  disc('irisf', c, across, UP, ar * 0.8, 'faint', 0.6, still);
  disc('core', c, across, UP, ar * 0.55, 'core', 1.2, still);
  disc('coreb', c, across, UP, ar * 0.3, 'core', 1.4, still);
  // the pool on the floor, and the wave the palm sends across it (holoTick grows and fades it from the press)
  // ⚠ lifted clear of the floor and seen from above only: at 0.012 the pool, its tint and their back-face twins were
  // four coplanar quads on the floor and its ring flickered as you moved (David, 2026-12-01)
  const floor = L.world(p.u, p.v, base + 0.03);
  disc('pool', floor, NS, EW, 1.8, 'pool', 0.6, { still: true, floor: true });
  if (st?.press && PRESSED.has(String(p.id))) disc('wave', floor, NS, EW, 0.5, 'ring', 0, { still: true, wave: PRESSED.get(String(p.id)) });
}

// once round in ORBIT_S seconds; the haze turns the other way at a third of that
const ORBIT_S = 12;
const OW_GAIN = 1.4;   // (David 2026-12-03: the dimmer moments were the right brightness; that's the default now)
const frac = (x) => x - Math.floor(x);
const hashKey = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return ((h >>> 0) % 1000) / 100; };
// a volume's slice: the words alone (paint's mask) filled with the colour, nothing else on it
const BODIES = new Map();
function wordBody(mask, hex) {
  const k = BODIES.get(mask)?.[hex]; if (k) return k;
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.round(512 * mask.height / mask.width);
  const g = cv.getContext('2d');
  // blurred, so seen from the side the slices read as a soft glow joining the layers, not a stack of hard copies
  // (David 2026-12-03: "a light blur between layers when viewed from side")
  g.filter = 'blur(6px)';
  g.drawImage(mask, 0, 0, cv.width, cv.height);
  g.filter = 'none';
  g.globalCompositeOperation = 'source-in'; g.fillStyle = hex; g.fillRect(0, 0, cv.width, cv.height);
  BODIES.set(mask, { ...BODIES.get(mask), [hex]: cv });
  return cv;
}
// a volume's layer: the words alone, a hot pale core in the colour, edges sharp (no shadowBlur), like the sandbox's
const CRISP = new Map();
/** A painted panel cut into HOLO_BANDS horizontal strips, top first, each its own canvas (cached per panel). */
const HOLO_BANDS = 7, BANDS = new WeakMap();
function bandsOf(src) {
  let b = BANDS.get(src); if (b) return b;
  b = [];
  for (let i = 0; i < HOLO_BANDS; i++) {
    const y0 = Math.round((src.height * i) / HOLO_BANDS), y1 = Math.round((src.height * (i + 1)) / HOLO_BANDS);
    const cv = document.createElement('canvas'); cv.width = src.width; cv.height = Math.max(1, y1 - y0);
    cv.getContext('2d').drawImage(src, 0, y0, src.width, y1 - y0, 0, 0, src.width, y1 - y0);
    b.push(cv);
  }
  BANDS.set(src, b);
  return b;
}
function wordCrisp(mask, hex) {
  const k = CRISP.get(mask)?.[hex]; if (k) return k;
  const cv = document.createElement('canvas'); cv.width = mask.width; cv.height = mask.height;
  const g = cv.getContext('2d');
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = 'source-in';
  const [r, gg, b] = hexRgb(hex).map((x) => Math.round((x + (1 - x) * 0.45) * 255));
  g.fillStyle = `rgb(${r},${gg},${b})`; g.fillRect(0, 0, cv.width, cv.height);
  CRISP.set(mask, { ...CRISP.get(mask), [hex]: cv });
  return cv;
}
/** `look.holo3d` read and clamped: { depth (m, front face to back), slices (through it), layers (whole copies of the panel, front to back), glitch (0..1), spin (rad/s
 *  round the globe) } -> { depth, slices, glitch, orbitS }, or null when the sign is flat. Any holosign may carry it:
 *  it's how a city advert gets the same words in volume (tools/sandbox/holo-words-3d.html is where to tune it). */
export function holoVolume(v) {
  if (!v || typeof v !== 'object') return null;
  const num = (x, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+x) ? +x : d));
  const spin = num(v.spin, 2 * Math.PI / ORBIT_S, 0.01, 2);
  return { depth: num(v.depth, 0.05, 0.005, 0.4), slices: Math.round(num(v.slices, 24, 3, 48)), layers: Math.round(num(v.layers, 2, 1, 8)), glitch: num(v.glitch, 0.35, 0, 1), orbitS: 2 * Math.PI / spin };
}
// how far off you have to be for a sign to sit dim, and how close for it to be at its brightest, metres
const WAKE_FAR = 5, WAKE_NEAR = 1.3, WAVE_S = 1.6, SCAN_S = 1.8;
// each sign's light this frame (holoLights), from holoTick: its middle, colour and how bright
const LIGHTS = new Map();
// each sign's turn so far, radians, and when it was last stepped: the speed changes as you come up, so the angle is
// summed a frame at a time; time times the speed would whip the whole elapsed turn round each time you moved
const PHASE = new Map();
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hexRgb = (h) => { const n = parseInt(String(h).slice(1, 7), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

/** Each frame: every holosign's panels, beams and globe turned round its middle, its light flickering, brighter and
 *  slower the closer you are (`eye`, a point in the room's frame, when the caller has one), and flaring when its palm
 *  is pressed. Changes the decals in place (each keeps the quad it was hung with); true when any turned. */
export function holoTick(decals, now, eye) {
  let any = false;
  const t = now / 1000, q = new Map(), near = new Map();
  const wakeOf = (c) => {
    const k = c.join();
    if (!near.has(k)) near.set(k, eye ? smooth(WAKE_FAR, WAKE_NEAR, Math.hypot(eye[0] - c[0], eye[2] - c[2])) : 0.5);
    return near.get(k);
  };
  LIGHTS.clear();
  const turned = new Map();
  const turnOf = (o, wake) => {
    if (turned.has(o.id)) return turned.get(o.id);
    const ph = PHASE.get(o.id) || { a: 0, at: t };
    ph.a += Math.min(0.1, Math.max(0, t - ph.at)) * (1 - 0.25 * wake) * (2 * Math.PI / (o.orbitS || ORBIT_S)); ph.at = t;
    PHASE.set(o.id, ph); turned.set(o.id, ph.a);
    return ph.a;
  };
  for (const d of decals) {
    const o = d.orb;
    if (!o) continue;
    any = true;
    if (!d.q0) { d.q0 = d.quad; d.n0 = d.n; d.g0 = d.glow; }
    const c = o.c, wake = wakeOf(c), pt = PRESSED.get(o.id), since = pt != null ? (now - pt) / 1000 : 1e9;
    const flare = since < 2.5 ? Math.exp(-since * 1.8) : 0;
    // a projector's flicker: a steady hum, and now and then a dip
    // (no longer: steady light, never a brightness flicker, which reads as strobing and can trigger photosensitive
    // epilepsy, David 2026-12-03; the glitch is a sideways shift only)
    const flick = 1;
    if (!LIGHTS.has(o.id) && o.light != null) LIGHTS.set(o.id, { c, col: d.col0 || o.col, wake, flare, flick });
    if (o.scan) {
      // the bar: a strip an eighth of the print deep, from its foot to its fingertips every SCAN_S, lifted off the glass
      const u = (t / SCAN_S) % 1, h = 0.14, a0 = Math.max(0, u - h / 2), a1 = Math.min(1, u + h / 2), Q = d.q0;
      const lerp = (p, q, x) => [p[0] + (q[0] - p[0]) * x + d.n0[0] * 0.004, p[1] + (q[1] - p[1]) * x + d.n0[1] * 0.004, p[2] + (q[2] - p[2]) * x + d.n0[2] * 0.004];
      d.quad = [lerp(Q[0], Q[3], a1), lerp(Q[1], Q[2], a1), lerp(Q[1], Q[2], a0), lerp(Q[0], Q[3], a0)];
      d.glow = 1.3 * Math.sin(Math.PI * u) * flick;
      continue;
    }
    if (o.pulse) {
      // the print breathes while it waits, flares when pressed, then settles dim
      const beat = 0.5 + 0.5 * Math.sin(t * 2.6);
      d.glow = o.pulse === 'idle' ? d.g0 * (0.7 + 0.45 * beat) * flick : o.pulse === 'press' ? d.g0 * (1 + 1.5 * flare) : d.g0;
      continue;
    }
    if (o.wave != null) {
      // the press's wave: a ring out across the floor from the podium, fading as it goes
      const w = (now - o.wave) / 1000 / WAVE_S, s = 1 + w * 7;
      d.quad = d.q0.map((p) => [c[0] + (p[0] - c[0]) * s, p[1], c[2] + (p[2] - c[2]) * s]);
      d.glow = w < 1 ? 1.6 * (1 - w) * (1 - w) : 0;
      continue;
    }
    // it turns slower as you come up, as if it's noticed you
    const a = o.still ? 0 : (o.haze ? -t / 3 * (2 * Math.PI / ORBIT_S) : turnOf(o, wake)), ca = Math.cos(a), sa = Math.sin(a);
    const bob = o.haze || o.still ? 0 : Math.sin(t * 0.9) * 0.03;
    d.quad = d.q0.map((p) => { const dx = p[0] - c[0], dz = p[2] - c[2]; return [c[0] + dx * ca - dz * sa, p[1] + bob, c[2] + dx * sa + dz * ca]; });
    d.n = [d.n0[0] * ca - d.n0[2] * sa, d.n0[1], d.n0[0] * sa + d.n0[2] * ca];
    // a volume's glitch: now and then, for a frame or two, some of the word's bands shear off sideways and back,
    // each its own way; the slices and layers behind (no `band`) hold still
    const vk = 1;
    if (o.vol && o.band) {
      const fr = Math.floor(t * 7 + o.vseed * 13), h = frac(Math.sin(fr * 13.1 + o.vseed) * 4375.5);
      const hb = frac(Math.sin(fr * 7.7 + o.band * 31.3 + o.vseed) * 9173.1);
      if (h > 1 - o.vol * 0.08 && hb > 0.4) {
        // along the ring's tangent at the panel, the same way for every slice and both faces of one word
        const Q = d.quad, mx = (Q[0][0] + Q[2][0]) / 2 - c[0], mz = (Q[0][2] + Q[2][2]) / 2 - c[2], ml = Math.hypot(mx, mz) || 1;
        const k = (hb - 0.7) * 0.25 * Math.hypot(Q[0][0] - Q[1][0], Q[0][2] - Q[1][2]), tx = -mz / ml * k, tz = mx / ml * k;
        d.quad = Q.map((p) => [p[0] + tx, p[1], p[2] + tz]);
      }
    }
    // a beam's own flicker: it wavers as the haze it lights drifts, and now and then drops out for a blink
    // (David 2026-12-03: "a little shimmer here and there", not a flicker): mostly steady, a slow small waver, and
    // now and then a brief soft swell on one beam
    const sw = Math.sin(t * 0.9 + o.beam * 7.7), bf = o.beam == null ? 1 : 0.9 + 0.05 * Math.sin(t * 2.1 + o.beam * 5) + 0.03 * Math.sin(t * 7.3 + o.beam * 13) + (sw > 0.96 ? (sw - 0.96) * 6 : 0);
    if (d.g0 != null) d.glow = d.g0 * bf * vk * (o.haze ? 1 : flick) * (o.light != null ? 0.55 + 0.65 * wake + 1.5 * flare : 1);
    if (o.panel && !o.plate) { if (!q.has(o.id)) q.set(o.id, []); q.get(o.id).push(d.quad); }
  }
  for (const [id, list] of q) QUADS.set(id, list);
  return any;
}
/** The room's light off each holosign this frame (setGlows: { p, c, r }), from the last holoTick: the colour at the
 *  globe, brighter as you come up and white-hot for a moment when its palm is pressed. */
export function holoLights() {
  const out = [];
  for (const L of LIGHTS.values()) {
    const rgb = hexRgb(L.col || '#3aa8ff'), k = (0.7 + 0.8 * L.wake) * L.flick;
    // a glow round the globe, not a lamp for the room: the room stays dark so the beams show
    out.push({ p: L.c, c: rgb.map((x) => x * k * 0.45 + 1.2 * L.flare), r: 2.2 + 2 * L.flare });
  }
  // each print's own small light, breathing with it and white for a moment when it's pressed
  const t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
  for (const [id, P] of PALMS) {
    const pt = PRESSED.get(id), since = pt != null ? ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - pt) / 1000 : 1e9, fl = since < 3 ? Math.exp(-since * 1.4) : 0;
    const rgb = hexRgb(P.col || '#3aa8ff'), k = (STATE.get(id)?.done && !fl ? 0.12 : 0.3 + 0.15 * Math.sin(t * 2.6));
    out.push({ p: P.c, c: rgb.map((x) => x * k + 2 * fl), r: 0.9 + 1.2 * fl });
  }
  return out;
}

/** Every holosign's panels in the room as decals ({ key, src, quad, n, glow }), once their faces have loaded. */
export async function holoSigns(L) {
  const signs = (L?.placed || []).filter((p) => p.form === 'holosign' && p.holo?.length);
  if (!signs.length || typeof document === 'undefined') return [];
  const fonts = new Set([TITLE_FONT, HEAD_FONT, SUB_FONT]);
  for (const p of signs) for (const r of p.holo) { if (r.font) fonts.add(r.font); if (r.subFont) fonts.add(r.subFont); }
  await Promise.all([...fonts].map(loadFont));
  const out = [];
  for (const p of signs) {
    const col = p.fluid || '#3aa8ff', base = p.y0 || 0, st = stateOf(p), quads = [];
    // the globe's middle and size, and the podium, as gl/room-decor.js draws them
    const G = holoPodium(p), R = G.R, cy = base + G.cy;
    const [title, ...rest] = st?.rows?.length ? st.rows : p.holo;
    {
      // the hand panel on the reader's slope, a hair proud of its glass (gl/room-decor.js: the glass from 0.08 to 0.92 down it)
      const [fu, fv] = facing((p.turn || 0) + 180), su = -fv, sv = fu, zb = G.pd / 2, zf = G.pd / 2 + G.reach, y1 = G.rTop, y0 = G.rTop - G.rDrop, m = 0.03, lift = 0.006;
      const at = (x, t) => { const z = zb + (zf - zb) * t + lift * 0.5, y = base + y1 + (y0 - y1) * t + lift; return L.world(p.u + su * x + fu * z, p.v + sv * x + fv * z, y); };
      // (its normal: out of the slope, up and toward you)
      const o = L.world(p.u, p.v, 0), q = L.world(p.u + fu * G.rDrop, p.v + fv * G.rDrop, G.reach), n = [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
      const mode = st?.press ? 'press' : st?.done ? 'done' : 'idle', hw = G.rw / 2 - m;
      const pq = [at(hw, 0.1), at(-hw, 0.1), at(-hw, 0.9), at(hw, 0.9)], pc = at(0, 0.5);
      PALMS.set(String(p.id), { c: pc, col });
      const porb = { id: String(p.id), c: pc, col, still: true };
      out.push({ key: `holo:${p.id}:palm:${mode}`, src: paintPalm(col, mode), glow: mode === 'press' ? 1.6 : 0.95, oneSided: true, n, quad: pq, orb: { ...porb, pulse: mode } });
      // waiting, a bar of light sweeps up the print, over and over (holoTick moves it)
      if (mode === 'idle') out.push({ key: `holo:${p.id}:palm:scan`, src: scanTex(), glow: 1.2, oneSided: true, n, quad: pq.map((x) => x.map((y) => y + n[0] * 0 + 0)), orb: { ...porb, scan: true }, col0: col });
    }
    // the globe's middle in the room: the projector every beam comes out of, and what the sign turns round (holoTick)
    // `look.holo3d` (holoVolume): the words as volumes of light, not cards, and the ring's own speed
    const V = holoVolume(p.holo3d);
    const c = L.world(p.u, p.v, cy), orb = { id: String(p.id), c, col, ...(V ? { orbitS: V.orbitS } : {}) };
    const hang = (key0, row, isTitle, turn, dist, y, w, still = false) => {
      const { src, aspect, mask } = paint(row, col, isTitle), h = w * aspect, key = key0 + ':light', lift = V ? V.depth / 2 : 0.012;
      // turned half round so the panels hang on the side the piece faces (checked in the Room Lab on the Lattice)
      const [fu, fv] = facing(turn + 180), su = -fv, sv = fu, cu = p.u + fu * dist, cv = p.v + fv * dist;
      const at = (x, yy, z) => L.world(cu + su * x + fu * z, cv + sv * x + fv * z, yy);
      const o = L.world(cu, cv, y), f = L.world(cu + fu, cv + fv, y);
      const n = [f[0] - o[0], f[1] - o[1], f[2] - o[2]];
      // the front only, facing out from the globe; it shows from its own side (oneSided)
      const quad = [at(w / 2, y + h / 2, lift), at(-w / 2, y + h / 2, lift), at(-w / 2, y - h / 2, lift), at(w / 2, y - h / 2, lift)];
      quads.push(quad);
      // a dark, see-through plate behind the words, painted rather than added light, so it stands in front of what's
      // behind it and the words read against it
      // (a sign in volume has none: its words are light on the dark room, David 2026-12-03)
      if (!V) out.push({ key: `holo:${p.id}:${key}:plate`, src: plate(mask), oneSided: true, n, quad: [at(w / 2, y + h / 2, lift * 0.9), at(-w / 2, y + h / 2, lift * 0.9), at(-w / 2, y - h / 2, lift * 0.9), at(w / 2, y - h / 2, lift * 0.9)], orb: { ...orb, panel: true, plate: true, still, ...(V ? { vol: V.glitch, vseed: hashKey(key) } : {}) } });
      // a volume's bright faces go up as horizontal bands, so its glitch shears slices of the word off sideways and
      // back rather than jumping the whole word (David 2026-12-03)
      const bandQ = (i, z) => { const t0 = y + h / 2 - (h * i) / HOLO_BANDS, t1 = y + h / 2 - (h * (i + 1)) / HOLO_BANDS; return [at(w / 2, t0, z), at(-w / 2, t0, z), at(-w / 2, t1, z), at(w / 2, t1, z)]; };
      if (V) {
        const bs = bandsOf(src), back = (q) => [q[1], q[0], q[3], q[2]], nb = n.map((x) => -x);
        for (let i = 0; i < HOLO_BANDS; i++) {
          const bo = { ...orb, panel: true, still, vol: V.glitch, vseed: hashKey(key), band: i + 1 };
          out.push({ key: `holo:${p.id}:${key}:b${i}`, tex: `holo:${p.id}:${key}:word:b${i}`, src: bs[i], glow: 1.35, oneSided: true, n, quad: bandQ(i, lift), orb: bo });
          out.push({ key: `holo:${p.id}:${key}:b${i}:r`, tex: `holo:${p.id}:${key}:word:b${i}`, src: bs[i], glow: 1.35, oneSided: true, n: nb, quad: back(bandQ(i, -lift)), orb: bo });
        }
      } else out.push({ key: `holo:${p.id}:${key}`, src, glow: 1.35, oneSided: true, n, quad, orb: { ...orb, panel: true, still } });
      // a volume: between the two bright faces, slices of the same words, faint, so side on the word has thickness
      // and from any angle the letters' insides glow through. Each slice is one-sided twice over, the front's way and
      // mirrored the back's, so whichever way you look the words read and the far face doesn't. All share one texture.
      if (V) {
        // the slices carry the letters alone in the sign's colour (not the frame or the raster, which smeared into a slab)
        const back = (q) => [q[1], q[0], q[3], q[2]], nb = n.map((x) => -x), dim = 1.35 * 0.05, body = wordBody(mask, row.hex || col);
        const Q = (z) => [at(w / 2, y + h / 2, z), at(-w / 2, y + h / 2, z), at(-w / 2, y - h / 2, z), at(w / 2, y - h / 2, z)];
        const vo = { ...orb, still, vol: V.glitch, vseed: hashKey(key) };
        for (let i = 1; i < V.slices - 1; i++) {
          const z = -lift + (2 * lift * i) / (V.slices - 1);
          out.push({ key: `holo:${p.id}:${key}:v${i}`, tex: `holo:${p.id}:${key}:body`, src: body, glow: dim, oneSided: true, n, quad: Q(z), orb: vo });
        }
        for (let i = 1; i < V.slices - 1; i++) {
          const z = -lift + (2 * lift * i) / (V.slices - 1);
          out.push({ key: `holo:${p.id}:${key}:v${i}:r`, tex: `holo:${p.id}:${key}:body`, src: body, glow: dim, oneSided: true, n: nb, quad: back(Q(z)), orb: vo });
        }
        // THE LAYERS: the whole panel again, `layers` - 1 times, spaced back through the depth to the far face and
        // dimmer each step, so the words read stacked with depth behind them (David's reference shot, 2026-12-03);
        // each with its twin for the other side
        // (the copies are the letters alone, crisp, with no bloom: the panel's painted halo stacked eight times was a
        // white smear in the game, David 2026-12-03; and dimmer the more there are, so eight add up to what two did)
        // (spaced a fixed step apart behind the front face, not squeezed into the depth: seven in 9 cm read as one
        // word, David 2026-12-03 "not seeing any of the extra layers")
        const crisp = wordCrisp(mask, row.hex || col), per = 0.7 / Math.sqrt(Math.max(1, V.layers - 1)), step = Math.max(0.05, 2 * lift / Math.max(1, V.layers - 1));
        for (let k = 1; k < V.layers; k++) {
          const f = k / (V.layers - 1), z = lift - step * k, g = 1.35 * per * (1 - 0.6 * f);
          out.push({ key: `holo:${p.id}:${key}:L${k}`, tex: `holo:${p.id}:${key}:crisp`, src: crisp, glow: g, oneSided: true, n, quad: Q(z), orb: vo });
          out.push({ key: `holo:${p.id}:${key}:L${k}:r`, tex: `holo:${p.id}:${key}:crisp`, src: crisp, glow: g, oneSided: true, n: nb, quad: back(Q(-z)), orb: vo });
        }
      }
      // every panel is two-sided: the plates sandwiched between two blue faces, so from behind it reads in blue
      // too, not as a black card (David, 2026-12-01, and for the turning ring 2026-12-03); each back face is its
      // quad mirrored, so the words aren't backwards
      {
        const back = (q) => [q[1], q[0], q[3], q[2]], nb = n.map((x) => -x), bq = [at(w / 2, y + h / 2, -lift), at(-w / 2, y + h / 2, -lift), at(-w / 2, y - h / 2, -lift), at(w / 2, y - h / 2, -lift)];
        if (!V) out.push({ key: `holo:${p.id}:${key}:plate:r`, src: plate(mask), oneSided: true, n: nb, quad: back([at(w / 2, y + h / 2, -lift * 0.9), at(-w / 2, y + h / 2, -lift * 0.9), at(-w / 2, y - h / 2, -lift * 0.9), at(w / 2, y - h / 2, -lift * 0.9)]), orb: { ...orb, panel: true, plate: true, still, ...(V ? { vol: V.glitch, vseed: hashKey(key) } : {}) } });
        if (!V) out.push({ key: `holo:${p.id}:${key}:r`, src, glow: 1.35, oneSided: true, n: nb, quad: back(bq), orb: { ...orb, panel: true, still } });
      }
      // the beam that throws it: four faces from the globe to the panel's edges, light only (no painted tint under it,
      // which read as a pane of glass). It
      // leaves the globe on the side toward the panel, so a panel behind the globe isn't lit through the podium
      const mid = [(quad[0][0] + quad[2][0]) / 2, (quad[0][1] + quad[2][1]) / 2, (quad[0][2] + quad[2][2]) / 2];
      const tw = [mid[0] - c[0], mid[1] - c[1], mid[2] - c[2]], len = Math.hypot(...tw) || 1;
      // THE LASERS (David 2026-12-01: "believable backing lasers"): every ray leaves the lens itself, a few
      // centimetres up out of its lip toward the panel, and lands on one of the panel's lit spots (LAND, which paint()
      // draws at the same places), so the frame reads as traced by them. Each is two crossed ribbons, so it shows from
      // any side, a hair at the lens and a little wider where it lands, light only.
      const s0 = [c[0] + tw[0] / len * R * 0.25, c[1] + tw[1] / len * R * 0.25, c[2] + tw[2] / len * R * 0.25];
      const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const unit = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
      const ins = INSET / 1024;
      // the title hangs almost straight over the lens, so its rays stood up out of the ring into the middle of the
      // room like a stray beam (David, 2026-12-01): it carries none
      // THE SPREAD: a faint pyramid of light from the lens to the panel's edges, four faces, widening and gathering
      // brightness toward the sign, so the beams read as the bright lines in a broader throw of light
      if (!isTitle) for (let e = 0; e < 4; e++) {
        const a = quad[e], b = quad[(e + 1) % 4], ab = [(b[0] - a[0]) * 0.02, (b[1] - a[1]) * 0.02, (b[2] - a[2]) * 0.02];
        const fq = [[s0[0] - ab[0], s0[1] - ab[1], s0[2] - ab[2]], [s0[0] + ab[0], s0[1] + ab[1], s0[2] + ab[2]], b, a];
        const fn = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [s0[0] - a[0], s0[1] - a[1], s0[2] - a[2]]);
        out.push({ key: `holo:${p.id}:${key}:fan${e}`, src: fanTex(col), glow: 0.32, n: unit(fn), quad: fq, orb: { ...orb, ...(still ? { still } : {}), beam: 20 + e * 2.3 + (key.length % 7) * 0.31 } });
      }
      if (!isTitle) LAND.forEach(([fx, fy], e) => {
        // the landing spot on the quad: across from its first corner's side to its second's, down from its top
        const x = w / 2 - (ins * w + fx * w * (1 - 2 * ins)), yy = y + h / 2 - (ins * w + fy * (h - 2 * ins * w));
        const a = at(x, yy, lift), d = unit([a[0] - s0[0], a[1] - s0[1], a[2] - s0[2]]);
        let s1 = cross(d, [0, 1, 0]);
        if (Math.hypot(...s1) < 0.1) s1 = cross(d, [1, 0, 0]);
        s1 = unit(s1);
        const s2 = unit(cross(d, s1)), corner = e < 4;
        [s1, s2].forEach((s, j) => {
          const w0 = 0.007, w1 = corner ? 0.045 : 0.035;   // wider than the core: the texture's skirt is the scatter round it
          const bq = [[s0[0] - s[0] * w0, s0[1] - s[1] * w0, s0[2] - s[2] * w0], [s0[0] + s[0] * w0, s0[1] + s[1] * w0, s0[2] + s[2] * w0], [a[0] + s[0] * w1, a[1] + s[1] * w1, a[2] + s[2] * w1], [a[0] - s[0] * w1, a[1] - s[1] * w1, a[2] - s[2] * w1]];
          out.push({ key: `holo:${p.id}:${key}:laser${e}${j}`, src: laserTex(col), glow: corner ? 0.75 : 0.55, n: cross(d, s), quad: bq, orb: { ...orb, ...(still ? { still } : {}), beam: e * 1.7 + (key.length % 7) * 0.31 } });
        });
      });
    };
    holoLight(out, p, L, G, c, col, st, orb);
    if (st?.retract) continue;
    // the haze the light hangs in: soft clouds crossed round the globe, turning slowly the other way
    for (let k = 0; k < 0; k++) { // haze clouds off: up close they were big blobs over the words
      const a = (k / 3) * Math.PI, du = Math.cos(a), dv = Math.sin(a), r = 1.5, ya = cy - 0.9, yb = cy + 0.9;
      const q = [L.world(p.u - du * r, p.v - dv * r, yb), L.world(p.u + du * r, p.v + dv * r, yb), L.world(p.u + du * r, p.v + dv * r, ya), L.world(p.u - du * r, p.v - dv * r, ya)];
      out.push({ key: `holo:${p.id}:haze${k}:tint`, src: veil(hazeTex(col, k), col, 0.4, false), n: [0, 1, 0], quad: q, orb: { ...orb, haze: true } });
      out.push({ key: `holo:${p.id}:haze${k}`, src: hazeTex(col, k), glow: 0.16, n: [0, 1, 0], quad: q, orb: { ...orb, haze: true } });
    }
    // a sign turned to a single message (setHoloState's rows, one of them) hangs it big, across the globe's middle
    // ⚠ every panel hangs clear over a tall player's head (its foot at HEAD_CLEAR at least), so you walk in under the
    // ring to put your hand on the reader and look up at the signs (David, 2026-12-01)
    const HEAD_CLEAR = 2.15, RING_Y = base + HEAD_CLEAR + 0.27, TITLE_Y = base + HEAD_CLEAR + 1.05;
    if (title && st?.rows && !rest.length) hang('t:' + title.text, title, true, p.turn || 0, R + 0.2, base + HEAD_CLEAR + 0.4, 1.7, true);
    else if (title) hang(st?.rows ? 't:' + title.text : 't', title, true, p.turn || 0, R * 0.2, TITLE_Y, 1.4);
    // the rest in an arc round the front at the globe's waist, stepping up and down a little; one dead ahead would
    // hide the globe, and under it is the podium, so it hangs behind the globe, read through it
    // ⚠ far enough out that neighbours 'step' degrees apart clear each other's edges: at R + 0.42 the chord between
    // two 0.8 m panels 40° apart was about 0.6 m, and TYPE hung over CLICK (David, 2026-12-01)
    // (six stats and a pitch: past five rows they go evenly all the way round, so each reads alone as it comes past)
    const n = rest.length, step = n > 5 ? 360 / n : 40, PW = n > 5 ? 1.15 : 0.8, GAP = 0.18;
    const ring = Math.max(R + 0.42, (PW + GAP) / (2 * Math.sin(step / 2 * Math.PI / 180)));
    rest.forEach((row, i) => {
      const off = (i - (n - 1) / 2) * step;
      if (n <= 5 && Math.abs(off) < 1) hang(String(i) + (st?.rows ? ':' + row.text : ''), row, false, p.turn || 0, -(R + 0.3), RING_Y + 0.1, 0.8);
      else hang(String(i) + (st?.rows ? ':' + row.text : ''), row, false, (p.turn || 0) + off, ring, RING_Y + (n > 5 ? 0 : i % 2 ? 0.2 : 0), PW);
    });
    QUADS.set(String(p.id), quads);
  }
  // the renderer culls a quad's back, so a veil, a beam or the haze, seen from either side, needs its other face too
  const twins = out.filter((d) => d.orb && !d.oneSided).map((d) => ({ ...d, key: d.key + ':r', n: d.n.map((x) => -x), quad: [d.quad[1], d.quad[0], d.quad[3], d.quad[2]] }));
  // one-world draws added light a good deal weaker than the Stage (GLASS's tone and the void's haze come after it),
  // so the sign's light carries a gain that only gl/interiors.js reads (David 2026-12-03: flat in the game, 3D in the Lab)
  const all = [...out, ...twins];
  for (const d of all) if (d.glow != null) d.owGain = OW_GAIN;
  return all;
}

/**
 * A room's holosigns, whole: its panels laid (holoSigns), turned and lit every frame (holoTick), laid again when the
 * server changes a sign for you (`holo:changed`), and its light handed to the room (R.setGlows). The Room Stage and a
 * room walked in GLASS (one-world) each hold one; it knows nothing of the room round it, so a city advert in any
 * room is the same piece of furniture and needs nothing more. `R.setGlows` takes the light; a room that has other
 * lights of its own merges them itself.
 *   const holo = createHoloSigns({ R }); holo.load(L); each frame: if (holo.frame(now, eye)) draw(holo.decals());
 */
export function createHoloSigns({ R } = {}) {
  let L = null, decals = [], dirty = false, lit = false, gen = 0;
  const has = () => (L?.placed || []).some((p) => p.form === 'holosign');
  async function lay() {
    const g = ++gen;
    const d = has() ? await holoSigns(L).catch((e) => { console.warn('[room] holosign:', e?.message); return []; }) : [];
    if (g !== gen) return;
    decals = d; dirty = true;
  }
  const onHolo = () => { if (has()) lay(); };
  if (typeof window !== 'undefined') window.addEventListener('holo:changed', onHolo);
  return {
    /** A layout (the room built or rebuilt). */
    load(Lnew) { L = Lnew; lay(); },
    /** Whether this room has any holosign at all. */
    any: has,
    /** Each frame, `eye` where you are in the room's frame when the caller knows it (a sign wakes as you come up).
     *  True when the decals changed. */
    frame(now, eye) {
      if (!decals.length && !dirty) return false;
      const was = holoTick(decals, now ?? (typeof performance !== 'undefined' ? performance.now() : Date.now()), eye) || dirty;
      dirty = false;
      const hl = holoLights();
      if (hl.length || lit) { lit = hl.length > 0; try { R?.setGlows?.(hl.slice(0, 8)); } catch { /* an old renderer */ } }
      return was;
    },
    decals: () => decals,
    dispose() {
      gen++;
      if (typeof window !== 'undefined') window.removeEventListener('holo:changed', onHolo);
      if (lit) try { R?.setGlows?.([]); } catch { /* gone */ }
      decals = []; L = null;
    },
  };
}
