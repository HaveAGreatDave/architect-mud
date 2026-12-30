// VEHICLES ARE SOLID TO SOMEBODY ON FOOT (freelook-view.js footBlockAt and footShove). Parked, driven by or flying past,
// whatever is drawn standing between your shins and your head stops you, and you slide along it.
//
// The shape is the vehicle's own drawn mesh (windshield.js vehicleSolidFaces), never a box somebody wrote down: the part of
// it at the height of your body, seen from above, on a small grid of how far each spot is from its bodywork. So you walk
// under a wing and up to the door beneath it, and a new vehicle is solid the day it's drawn. Anything it closes in, a
// cabin or a truck's bed, is filled.
//
// ⚠ A VEHICLE MOVES, SO YOU CAN END UP INSIDE ONE, which a wall never does to you. A step is only ever refused for taking you
// deeper, and `shove` walks you out of the nearest side, so nobody's stuck in a car that pulled up on top of them.
//
// Whether a car hurts you is the server's (plugins/streettraffic). This is only where you can stand.
import { FT_M } from '../../../shared/world-scale.js';
import { METRE } from './foot-tune.js';

export const VEH_BODY = 0.27;                      // metres: how near the bodywork your middle gets
const SHIN = 0.35, HEAD = 1.75;                    // metres off your feet: what's lower is stepped over, what's higher is over you
const CELL = 0.08, MOST = 360, MARGIN = 0.9;       // metres a cell, cells a side at most, and the open ground kept round it
const STEP_Z = 0.25;                               // how finely a height is told apart, for the plans kept
const SHOVE_MPS = 5, SHOVE_EASE = 8;               // how fast you're put out of one at most, and slower the less there is to go
const KEEP = 48;                                   // plans kept
const FAR = 1e9;
// ⚠ A PLAN IS 5 TO 30 ms OF WORK the first time, so one's made in an idle moment while the vehicle's still coming (LOOK metres
// off), and only on the spot if it's already beside you (NOW).
const LOOK = 60, NOW = 15;
const idle = (fn) => (globalThis.requestIdleCallback ? globalThis.requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(fn, 50));

// The part of a face between two heights, as points seen from above
function slice(p, lo, hi) {
  let a = p;
  for (const [at, sgn] of [[lo, 1], [hi, -1]]) {
    const b = [];
    for (let i = 0; i < a.length; i++) {
      const u = a[i], v = a[(i + 1) % a.length], du = (u[2] - at) * sgn, dv = (v[2] - at) * sgn;
      if (du >= 0) b.push(u);
      if ((du >= 0) !== (dv >= 0)) { const k = du / (du - dv); b.push([u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k, at]); }
    }
    a = b;
    if (!a.length) return a;
  }
  return a;
}
// How far every cell is from the nearest one marked `on`, in cells (Felzenszwalb and Huttenlocher's transform)
function distances(mark, on, nx, ny) {
  const d = new Float64Array(nx * ny), n = Math.max(nx, ny), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let i = 0; i < d.length; i++) d[i] = mark[i] === on ? 0 : FAR;
  const line = (at, step, len) => {
    for (let i = 0; i < len; i++) f[i] = d[at + i * step];
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[at + q * step] = (q - v[k]) ** 2 + f[v[k]]; }
  };
  for (let x = 0; x < nx; x++) line(x, nx, ny);
  for (let y = 0; y < ny; y++) line(y * nx, 1, nx);
  return d;
}
/** The plan of `faces` ([[f, g, h]…], metres: ahead, to the right, up) between two heights: { at(f, g) } is how many metres
 *  a spot is from the bodywork, below nought inside it. Null when nothing of it is at those heights. */
export function vehiclePlan(faces, lo, hi) {
  const cut = [];
  let f0 = Infinity, g0 = Infinity, f1 = -Infinity, g1 = -Infinity;
  for (const p of faces) {
    const q = slice(p, lo, hi);
    if (!q.length) continue;
    cut.push(q);
    for (const [f, g] of q) { if (f < f0) f0 = f; if (f > f1) f1 = f; if (g < g0) g0 = g; if (g > g1) g1 = g; }
  }
  if (!cut.length) return null;
  f0 -= MARGIN; g0 -= MARGIN; f1 += MARGIN; g1 += MARGIN;
  const c = Math.max(CELL, (f1 - f0) / MOST, (g1 - g0) / MOST), nx = Math.ceil((f1 - f0) / c) + 1, ny = Math.ceil((g1 - g0) / c) + 1;
  const m = new Uint8Array(nx * ny), put = (x, y) => { m[Math.round(y) * nx + Math.round(x)] = 1; };
  for (const q of cut) {
    const P = q.map(([f, g]) => [(f - f0) / c, (g - g0) / c]);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 1.5) || 1;
      for (let k = 0; k <= n; k++) put(ax + (bx - ax) * k / n, ay + (by - ay) * k / n);
      if (ay < lo) lo = ay; if (ay > hi) hi = ay;
    }
    for (let y = Math.ceil(lo); y <= hi; y++) {
      const xs = [];
      for (let i = 0; i < P.length; i++) { const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length]; if ((ay <= y) !== (by <= y)) xs.push(ax + (bx - ax) * (y - ay) / (by - ay)); }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.ceil(xs[i]); x <= xs[i + 1]; x++) m[y * nx + x] = 1;
    }
  }
  // the open ground, from the edge in; whatever that doesn't reach is inside it
  const todo = [0]; m[0] = 2;
  while (todo.length) {
    const i = todo.pop(), x = i % nx, y = (i / nx) | 0;
    for (const [j, ok] of [[i - 1, x > 0], [i + 1, x < nx - 1], [i - nx, y > 0], [i + nx, y < ny - 1]]) if (ok && !m[j]) { m[j] = 2; todo.push(j); }
  }
  for (let i = 0; i < m.length; i++) if (m[i] !== 2) m[i] = 1;
  const out = distances(m, 1, nx, ny), into = distances(m, 2, nx, ny), d = new Float32Array(nx * ny);
  for (let i = 0; i < d.length; i++) d[i] = (Math.sqrt(out[i]) - Math.sqrt(into[i]) + (m[i] === 1 ? 0.5 : -0.5)) * c;
  return {
    f0, g0, f1, g1, reach: Math.max(Math.hypot(f0, g0), Math.hypot(f1, g1), Math.hypot(f0, g1), Math.hypot(f1, g0)),
    at(f, g) {
      const x = (f - f0) / c, y = (g - g0) / c;
      if (!(x >= 0 && y >= 0 && x < nx - 1 && y < ny - 1)) return Infinity;
      const i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * nx + i;
      return (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + nx] * (1 - u) + d[k + nx + 1] * u) * v;
    },
  };
}

// How high a contact's lowest point is off the road, metres, or null for one that isn't yours to bump into: somebody
// falling, or a craft stood on a roof pad, whose height only the picture knows (glass/pad-lifts.js)
function baseOf(c) {
  if (!c || !c.cls || c.diver || c.pad || c.carried || !Number.isFinite(c.dx) || !Number.isFinite(c.dy)) return null;
  return (c.groundZ || 0) / METRE + (c.sky ? c.alt || 0 : c.altDiff || 0) * FT_M;
}

/** The vehicles round one walker. `facesOf(contact)` is windshield.js vehicleSolidFaces. */
export function footVehicles(facesOf) {
  let list = [], ox = 0, oy = 0;
  const plans = new Map();
  let making = false;
  const planOf = (c, rise, away) => {
    const at = Math.round(rise / STEP_Z) * STEP_Z;
    if (at > HEAD) return null;
    const racer = c.podracer && (c.parked || c.podracer.docked) ? c.id : '';   // a parked one's turbines stay where they were left
    const key = `${c.cls}|${c.variant || ''}|${c.armed ? 1 : 0}|${(c.sizeMul || 1).toFixed(3)}|${racer}|${at}`;
    let p = plans.get(key);
    if (p === undefined && away > NOW) {
      if (!making) { making = true; idle(() => { making = false; planOf(c, rise, 0); }); }
      return null;
    }
    if (p === undefined) {
      if (plans.size >= KEEP) plans.delete(plans.keys().next().value);
      try { p = vehiclePlan(facesOf(c), SHIN - at, HEAD - at); } catch { p = null; }
    } else plans.delete(key);
    plans.set(key, p);
    return p;
  };
  // how far world spot (ax, ay) is from one vehicle's bodywork, metres
  const off = (c, ax, ay, feet) => {
    const base = baseOf(c);
    if (base == null) return Infinity;
    const x = (ax - ox - c.dx) / METRE, y = (ay - oy - c.dy) / METRE;
    const away = Math.hypot(x, y);
    if (away > LOOK || base - feet > HEAD) return Infinity;
    const p = planOf(c, base - feet, away);
    if (!p || away > p.reach) return Infinity;
    const h = (c.hdg || 0) * Math.PI / 180, s = Math.sin(h), k = Math.cos(h);
    return p.at(x * s - y * k, x * k + y * s);
  };
  // the nearest, and which way is out of it (a unit vector on the map)
  const near = (ax, ay, feet) => {
    let d = Infinity, c = null;
    for (const q of list) { const e = off(q, ax, ay, feet); if (e < d) { d = e; c = q; } }
    if (!c) return null;
    const e = 0.1 * METRE, on = (x, y) => { const v = off(c, x, y, feet); return v < Infinity ? v : d; };
    let nx = on(ax + e, ay) - on(ax - e, ay), ny = on(ax, ay + e) - on(ax, ay - e), n = Math.hypot(nx, ny);
    if (!(n > 1e-6)) { nx = ax - ox - c.dx; ny = ay - oy - c.dy; n = Math.hypot(nx, ny); if (!(n > 1e-9)) { nx = 1; ny = 0; n = 1; } }
    return { c, d, nx: nx / n, ny: ny / n };
  };
  // refused for taking you deeper into any one of them, and never for bringing you out
  const holds = (ax, ay, bx, by, feet) => {
    for (const q of list) { const d = off(q, bx, by, feet); if (d < VEH_BODY && d < off(q, ax, ay, feet) - 1e-5) return true; }
    return false;
  };
  return {
    /** This frame's contacts, as offsets from world tile (x, y): what's drawn is what you bump into. */
    sync(contacts, x, y) { list = contacts || []; ox = x; oy = y; },
    /** Whether the step from (ax, ay) to (bx, by), world tiles, is into one. `feet`: metres off the road. */
    holds,
    /** The same step along its side instead, [x, y]. */
    slide(ax, ay, bx, by, feet) {
      const q = near(bx, by, feet);
      if (!q) return [ax, ay];
      const dx = bx - ax, dy = by - ay, into = Math.min(0, dx * q.nx + dy * q.ny), len = Math.hypot(dx, dy);
      const x = ax + dx - into * q.nx, y = ay + dy - into * q.ny, d = off(q.c, x, y, feet);
      // round the outside of a curve the straight way along is a little into it, and out again is less than the step was
      const out = d < VEH_BODY ? Math.min(len, (VEH_BODY - d + 0.002) * METRE) : 0;
      return [x + q.nx * out, y + q.ny * out];
    },
    /** How far out of one to be moved this frame, [dx, dy] tiles, or null when you're clear of them all. */
    shove(ax, ay, feet, dt) {
      const q = list.length ? near(ax, ay, feet) : null;
      if (!q || q.d > VEH_BODY - 0.02) return null;
      const gap = VEH_BODY - q.d, m = Math.min(gap, Math.min(SHOVE_MPS, Math.max(0.4, gap * SHOVE_EASE)) * Math.min(dt, 0.1)) * METRE;
      return [q.nx * m, q.ny * m];
    },
    /** Metres from (ax, ay) to the bodywork of the vehicle called `id`, or Infinity. */
    off(id, ax, ay, feet) { const c = list.find((q) => q && q.id === id); return c ? off(c, ax, ay, feet) : Infinity; },
  };
}
