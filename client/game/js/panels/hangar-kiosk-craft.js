// THE MACHINE ON A HANGAR'S DISPLAY, as one flat-coloured mesh (room-hangar-kiosk.js): its faces off the class's own
// model, thinned (vehicle-lite.js), in its own paint. It's made once a look and handed to GLASS, which turns it
// (gl/kiosk-craft.js); nothing here runs per frame.
//
// - A colour is worked out a face at a time (a corner at a time on a smooth part) by the painter's own `faceBaseRgb`,
//   so a livery reads here as it does on the floor. A painted canopy is plain dark glass and a jazz splatter is one colour a face: it's a picture a metre wide.
// - The shape is kept apart from the paint: trying a colour on costs the colours, not the model.
import { standFaces, liveryPalette, faceBaseRgb, groundPitchFor, pushParkedRotorFaces, jazzTex, jazzUV, JAZZ_ROLE } from './aircraft3d-lazy.js';
import { liteFaces } from './vehicle-lite.js';
import { CRAFT_STRIDE, CRAFT_KIND, CRAFT_UNDER } from './gl/kiosk-craft.js';
import { metalKOf } from '../../../shared/vehicle-materials.js';

// how many triangles a picture this size is worth, and how finely one over it is thinned, as a part of its reach: the first
// of these that fits. Thin no more than it takes: a stripe laid on a skin sinks into it and comes through in patches
const BUDGET = 5600, CELLS = [1 / 60, 1 / 46, 1 / 34];
// the model's box on the page, px, and how far from its middle the machine may reach as it turns: clear of the arrows
export const CRAFT_BOX = { cx: 336, cy: 335, w: 600, h: 390 };
const REACH_PX = 256, MAX_ZOOM = 1.95, LENS = 1.75, DIST = 3.5, ELEV = 0.26, LOW = 0.04;
const LIT = new Set(['led', 'taillight', 'redlight', 'glow', 'jet', 'jetcore', 'amber', 'lcd', 'headlight', 'lamp', 'bulb', 'neon', 'strobe']);
const METAL = new Set(['chrome', 'alloy', 'metal', 'gold', 'brass', 'mirror', 'cast', 'can', 'pipe']);
const UNDER = new Set(['seam', 'interior', 'under']);   // what's built just inside the skin
const GLASSY = new Set(['glass', 'window', 'canopy']);
const kindOf = (f) => {
  const n = f.paint && typeof f.paint === 'object' ? f.paint.name : null;
  if (GLASSY.has(f.role) || n === 'visor') return CRAFT_KIND.glass;
  if (f.pk === 'glow' || (n && LIT.has(n) && f.paint.livery === 'fixed')) return CRAFT_KIND.light;
  return (n && METAL.has(n)) || f.pk === 'bright' ? CRAFT_KIND.metal : CRAFT_KIND.paint;
};

const SHAPES = new Map(), KEEP = 16;
const variantOf = (look) => (look.livery?.variant && look.livery.variant !== 'stock' ? look.livery.variant : (look.variant || ''));
const shapeKey = (look) => look.cls + (look.armed ? '!' : '') + '|' + variantOf(look);

// the shape: every corner and normal in a buffer with the colours left out, and which face each run of corners is
function shapeOf(look) {
  const key = shapeKey(look);
  let s = SHAPES.get(key);
  if (s) { SHAPES.delete(key); SHAPES.set(key, s); return s; }
  const cls = look.cls, armed = !!look.armed, variant = variantOf(look);
  const whole = standFaces(cls, armed, variant) || [];
  let r = 0.1;
  for (const f of whole) for (const v of f.p) r = Math.max(r, Math.hypot(v[0], v[1]));
  const tris = (F) => F.reduce((n, f) => n + f.p.length - 2, 0);
  let faces = [...whole];
  for (const c of CELLS) { if (tris(faces) <= BUDGET) break; faces = liteFaces(whole, r * c); }
  // a rotor, stopped, as the painter's own flat blades
  const blades = [];
  try { pushParkedRotorFaces(blades, cls, armed, 2.3, (v) => ({ z: 9, at: v }), 0.2, variant); } catch { /* a class with none */ }
  for (const b of blades) faces.push({ p: b.P.map((q) => q.at), role: 'rotor', rv: b.rv });
  // a taildragger sits nose high
  const gp = groundPitchFor(cls, armed) * Math.PI / 180, cg = Math.cos(gp), sg = Math.sin(gp);
  const stood = (v) => (gp ? [v[0] * cg - v[2] * sg, v[1], v[0] * sg + v[2] * cg] : v);
  const poly = [];
  let n = 0;
  for (const f of faces) {
    const p = f.p.map(stood);
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < p.length; i++) { const c = p[i], d = p[(i + 1) % p.length]; nx += (c[1] - d[1]) * (c[2] + d[2]); ny += (c[2] - d[2]) * (c[0] + d[0]); nz += (c[0] - d[0]) * (c[1] + d[1]); }
    const l = Math.hypot(nx, ny, nz);
    if (p.length < 3 || !(l > 1e-9)) continue;
    poly.push({ f, p, nor: [nx / l, ny / l, nz / l], vn: f.vn ? f.vn.map(stood) : null }); n += (p.length - 2) * 3;
  }
  const data = new Float32Array(Math.max(1, n) * CRAFT_STRIDE), runs = [];
  let at = 0, R = 0.1, zoom = MAX_ZOOM;
  const cosE = Math.cos(ELEV), sinE = Math.sin(ELEV);
  for (const { f, p, nor, vn } of poly) {
    runs.push([f, at, (p.length - 2) * 3]);
    for (let i = 1; i < p.length - 1; i++) for (const j of [0, i, i + 1]) { data.set(p[j], at * CRAFT_STRIDE); data.set(vn ? vn[j] : nor, at * CRAFT_STRIDE + 3); at++; }
    for (const v of p) {
      const q = Math.min(2.9, Math.hypot(v[0], v[1]));
      R = Math.max(R, Math.hypot(q, v[2]));
      // the most it can be zoomed and still have this corner on the stage, wherever the table has turned it to
      const px = q * CRAFT_BOX.h * LENS / Math.sqrt(DIST * DIST - q * q);
      if (px > 0) zoom = Math.min(zoom, REACH_PX / px);
      const hi = (v[2] * cosE + q * sinE) / (DIST + q * cosE - v[2] * sinE), lo = (v[2] * cosE - q * sinE) / (DIST - q * cosE - v[2] * sinE);
      if (hi > 0) zoom = Math.min(zoom, 1.2 / (hi * LENS * 2)); if (lo < 0) zoom = Math.min(zoom, 0.98 / (-lo * LENS * 2));
    }
  }
  s = { key, data, n: at, runs, R: Math.min(R + 0.02, 3), zoom };
  SHAPES.set(key, s);
  if (SHAPES.size > KEEP) SHAPES.delete(SHAPES.keys().next().value);
  return s;
}

// a jazz splatter read back small, so a face takes the one colour nearest its middle
const JAZZ = new Map();
function jazzAt(lv) {
  const cv = jazzTex(lv?.base, lv?.trim, lv?.accent, lv?.ground), had = JAZZ.get(cv);
  if (had) return had;
  const W = 160, H = 88, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(cv, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data, sx = W / cv.width, sy = H / cv.height;
  const at = (f) => {
    let u = 0, v = 0;
    for (const p of f.p) { const q = jazzUV(p, f.role); u += q[0]; v += q[1]; }
    const i = (Math.min(H - 1, Math.floor(v / f.p.length * sy)) * W + Math.min(W - 1, Math.floor(u / f.p.length * sx))) * 4;
    return [px[i], px[i + 1], px[i + 2]];
  };
  if (JAZZ.size > 6) JAZZ.clear();
  JAZZ.set(cv, at);
  return at;
}

const cap = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
/** The mesh of a look, painted: { batch: { data, n }, R, k } for `craftLive`. */
export function craftMesh(look) {
  const s = shapeOf(look), pal = liveryPalette(look.livery || {}, look.cls, !!look.armed);
  const data = s.data.slice(), b = new Uint8Array(data.buffer), step = CRAFT_STRIDE * 4;
  let jazz = null;
  if (pal.pat === 'jazz') { try { jazz = jazzAt(look.livery); } catch { /* the plain undercoat */ } }
  for (const [f, at, n] of s.runs) {
    let c = f.rv || faceBaseRgb(f, pal) || [120, 120, 120];
    if (jazz && JAZZ_ROLE.has(f.role)) { const j = jazz(f); c = [c[0] * j[0] / 255, c[1] * j[1] / 255, c[2] * j[2] / 255]; }
    const kind = f.rv || (f.vn && metalKOf(f, pal) > 0) ? CRAFT_KIND.metal : kindOf(f), k = kind === CRAFT_KIND.light ? 1 : (f.sh ?? 1) * (pal.fmul || 1);
    const mark = kind + (kind !== CRAFT_KIND.light && UNDER.has(f.paint?.name) ? CRAFT_UNDER : 0);
    // a smooth part's paint and shade are each corner's own, in the order shapeOf laid the corners
    const cc = f.vn && kind !== CRAFT_KIND.light && !(jazz && JAZZ_ROLE.has(f.role)) ? f.vn.map((_, i) => faceBaseRgb(f, pal, i).map((v) => cap(v * f.vsh[i] * (pal.fmul || 1)))) : null;
    const one = [cap(c[0] * k), cap(c[1] * k), cap(c[2] * k)];
    for (let i = at; i < at + n; i++) {
      const o = i * step + 24, t = i - at, q = cc ? cc[t % 3 ? (t / 3 | 0) + t % 3 : 0] : one;
      b[o] = q[0]; b[o + 1] = q[1]; b[o + 2] = q[2]; b[o + 3] = mark;
    }
  }
  const f = CRAFT_BOX.h * LENS * s.zoom;
  return { batch: { data, n: s.n }, R: s.R, k: [f / (CRAFT_BOX.w / 2), f / (CRAFT_BOX.h / 2), -LOW] };
}
/** Whether this look's shape is made already, so showing it costs only its paint. */
export const craftReady = (look) => SHAPES.has(shapeKey(look));
/** Make one look's shape ahead of time. */
export function craftWarm(look) { if (!craftReady(look)) shapeOf(look); }
