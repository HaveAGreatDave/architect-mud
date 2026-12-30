// THE WILDBLOOD WAR PARTY'S FIRE, SMOKE, DUST AND POLE RIDERS: everything on the nine rigs that isn't mesh.
//
// The rigs come in as contacts (plugins/column/convoy.js) and are drawn as any contact is. This is the rest, off three
// fields the server adds to them, and it's all worked out from the clock, so nothing is stepped or kept:
//   mode 'wreck'   she's rolled over, burnt, on fire and under a black column. No lamps, no engine, no dust.
//   hullPct        under 50 she smokes from the bonnet, thicker as it falls; under 25 there's fire in it
//   flame          the jets are lit: long tongues you can see by day, and a light on the ground after dark
// and `far`, which is no rig at all: the Howl past the seat's range, 26 to 70 tiles off. Its pall of smoke and its dust
// stand over the skyline and nothing else is drawn. world-feed.js takes that record out of every feed as it lands, so no
// radar, gun or engine voice ever sees one.
//
// Three calls, all from windshield.js:
//   columnOnto(v)      top of a paint. Lays the wrecks over, stands the poles up on their trucks, finds the far smoke.
//   columnSmoke(...)   once a build. The smoke is sources (gl/smoke.js), each with the rig's own speed in it, so between
//                      builds the source moves on and the puffs it has left stay put over the road.
//   columnLive(...)    every frame, builds and redraws both: the flames and the lamps in the masks' eyes.
//
// ⚠ A POLE AND ITS RIDER IS A CONTACT OF ITS OWN, NOT A MOVING PART. A mesh part with an `anim` takes the whole vehicle off
// its kept copy on the GPU, so a swaying pole would have cost its truck a rebuild a frame. As a small mesh of its own
// (column_polerider, its foot at the origin) it's kept like any other and the sway is its matrix. It's marked `carried`, so
// nothing counts it as traffic, voices it or points an arrow at it.
//
// Where the stacks, jets and poles are is client/shared/column-rigs.js, which the meshes are built to.
import { COLUMN_RIGS, POLE_RIDER, RIG_M_PER_TILE, RIG_M_PER_UNIT, WRECK_POSE, rigOf } from '../../../../shared/column-rigs.js';
import { MPH_MS } from '../../../../shared/world-scale.js';
import { TILE_MPH } from '../../../../shared/column-route.js';
import { farColumn } from '../world-feed.js';

const M = 1 / RIG_M_PER_TILE, KT_MS = 0.514444, DEG = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const frac = (x) => x - Math.floor(x);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hash = (s) => { let h = 7; for (const ch of String(s)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };

export const isColumn = (c) => !!c && c.cls === 'column';
const isWreck = (c) => c.mode === 'wreck';
// tiles a second: `ias` is in knots by the time a view has it, and the column always drives at road pace
const paceOf = (c) => (isWreck(c) ? 0 : (+c.ias || 0) * KT_MS / MPH_MS / TILE_MPH);

const POLE_NEAR = 16;          // tiles: past this a rider on a pole is a couple of pixels
const PALL = [34, 30, 28], PALE = [96, 87, 80], SOOT = [22, 20, 19];

// A wreck on her side, her roof or down on her rims: which way is her id's, so everybody sees the same.
function wrecked(c) {
  const P = WRECK_POSE[c.variant] || WRECK_POSE.howl, s = hash(c.id) < 0.5 ? -1 : 1;
  return { ...c, bank: P.bank * s, pitch: P.pitch, hdg: ((c.hdg || 0) + P.turn * s + 360) % 360, sinkM: P.sink, ias: 0, vs: 0, lights: false, flame: false, way: null };
}
function poleRiders(c, now, out) {
  const R = rigOf(c.variant), h = (c.hdg || 0) * DEG, F = [Math.sin(h), -Math.cos(h)], G = [Math.cos(h), Math.sin(h)], k = M * (c.sizeMul || 1);
  const v = paceOf(c), loose = 0.22 + 0.78 * clamp(v / 0.7, 0, 1), t = now / 1000, seed = hash(c.id) * 40;
  R.poles.forEach(([f, g, z], i) => {
    // Two swings on top of each other, side to side slower than fore and aft, and the pair never in step.
    const w = t * 1.35 + seed + i * 2.4, amp = POLE_RIDER.sway * loose;
    out.push({
      id: c.id + '#pole' + i, cls: 'column', variant: 'polerider', carried: 1, noShade: true, lights: false, band: 'carried', onGround: false, groundZ: c.groundZ ?? 0, altDiff: c.altDiff || 0,
      dx: c.dx + (F[0] * f + G[0] * g) * k, dy: c.dy + (F[1] * f + G[1] * g) * k, rng: c.rng, sizeMul: c.sizeMul || 1, rideH: z / RIG_M_PER_UNIT,
      hdg: ((c.hdg || 0) + (i ? -14 : 12) + 360) % 360, bank: amp * (Math.sin(w) + 0.35 * Math.sin(w * 2.3 + 1)), pitch: amp * 0.6 * Math.sin(w * 0.77 + 0.8) - 3 * clamp(v, 0, 1), ias: 0, vs: 0, reg: c.reg,
    });
  });
}

/** The view with the war party ready to draw: no far record in it, its wrecks laid over and its poles stood up. */
export function columnOnto(v, now = Date.now()) {
  if (!v) return v;
  const far = v.columnFar !== undefined ? v.columnFar : farColumn(now), list = v.contacts;
  if (!list || !list.some(isColumn)) return far ? { ...v, columnFar: far } : v;
  const out = [];
  let seen = far;
  for (const c of list) {
    if (!isColumn(c)) { out.push(c); continue; }
    if (c.far) { seen = seen || { dx: c.dx, dy: c.dy, vx: 0, vy: 0, mode: c.mode, flame: c.flame }; continue; }
    if (isWreck(c)) { out.push(c.sinkM == null ? wrecked(c) : c); continue; }
    out.push(c);
    if (c.variant === 'pole' && Math.hypot(c.dx, c.dy) < POLE_NEAR) poleRiders(c, now, out);
  }
  return { ...v, contacts: out, columnFar: seen || null };
}

// ── The smoke ─────────────────────────────────────────────────────────────────
// `H`: { smoke(x, y, z, seed, record), at(c, baseWz) → (point in metres) → world, wind, wet, snow, ground(dx, dy) → rgb }.
//
// ⚠ A PUFF BELONGS TO THE ROAD, NOT THE RIG. gl/smoke.js lays a source's puffs out from where the source is, so one bolted to
// a rig doing 60 dragged its whole column along like a flag. `wx, wy` is how far a puff drifts over its life measured from
// the source, so the rig's own speed comes off it, and `vx, vy` moves the source on between two builds.
function source(H, c, p, seed, o, now) {
  const W = H.wind, V = c.V, L = o.life / 1000, drift = (0.013 + W.fly * 0.12) * (o.drift ?? 1);
  H.smoke(p[0], p[1], p[2], seed, { far: o.far || PALE, wisp: 0, rim: 0.3, glow: null, lamp: 0, wander: o.spread * 0.35, bend: V[0] || V[1] ? 1.05 : 1.6, vx: V[0] / 1000, vy: V[1] / 1000, t0: now, ...o,
    rise: o.rise * (1 - W.fly * 0.3), wx: (W.dx * drift - V[0]) * L, wy: (W.dy * drift - V[1]) * L });
}
// The Howl's pall: what you see of it from the next region. The same source near and far, so nothing changes when the rig
// itself comes into range under it, and past there it's drawn bigger than it is, or at sixty tiles it's a smudge.
function pall(H, c, at, seed, now, k, foot) {
  const big = 1 + 1.5 * clamp((Math.hypot(at[0], at[1]) - 26) / 44, 0, 1);
  source(H, c, at, seed, { col: PALL, far: PALE, rise: 8.5 * big, spread: 2.1 * big, r0: 0.16 * big, n: 30, life: 15000, a: 0.66 * k, drift: 1.6, jet: 0.04, glow: [255, 118, 40], lamp: 0.08 + 0.5 * H.night, fogK: foot ? 0.2 : 1, whole: true }, now);
}

export function columnSmoke(H, v, now) {
  const at0 = Date.now();
  const stamp = (performance.timeOrigin || 0) + performance.now();
  for (const c of v.contacts || []) {
    if (!isColumn(c) || c.carried || c.far) continue;
    const R = rigOf(c.variant), P = H.at(c), seed = hash(c.id) * 900, big = c.variant === 'howl' || !COLUMN_RIGS[c.variant];
    const h = (c.hdg || 0) * DEG, pace = paceOf(c), q = { V: [Math.sin(h) * pace, -Math.cos(h) * pace] };
    if (isWreck(c)) {
      const s = big ? 1 : c.variant === 'bike' || c.variant === 'runner' ? 0.35 : 0.62;
      source(H, q, P(R.fires[0]), seed, { col: SOOT, far: PALE, rise: 5.2 * s, spread: 1.05 * s, r0: 0.07 * s + 0.01, n: 28, life: 11000, a: 0.88, drift: 1.4, jet: 0.03, glow: [255, 110, 34], lamp: 0.35 + 0.5 * H.night }, stamp);
      continue;
    }
    const hurt = clamp(1 - (c.hullPct ?? 100) / 50, 0, 1), run = clamp(pace / 0.6, 0, 1.4), jets = c.flame ? 0.9 : 0;
    // exhaust: one source a side on the Howl, one for the lot on an escort
    const st = R.stacks, out = big ? [st[0], st[1]] : [[0, 1, 2].map((i) => st.reduce((s, p) => s + p[i], 0) / st.length)];
    const e = big ? 1 : c.variant === 'bike' || c.variant === 'runner' ? 0.3 : 0.6;
    out.forEach((p, i) => source(H, q, P(p), seed + i * 31, { col: [44, 40, 37], far: [128, 118, 106], rise: 0.9 * e, spread: 0.22 * e, r0: 0.034 * e + 0.004, n: 24, life: 3600, a: 0.6, jet: 0.12, glow: jets ? [255, 130, 50] : null, lamp: jets * (0.15 + 0.7 * H.night) }, stamp));
    if (big) pall(H, q, P([st[0][0] - 0.5, 0, st[0][2]]), seed + 77, stamp, 0.7, false);
    // dust off the back wheels, the colour of the ground it came from, and hardly any of it in the rain
    if (run > 0.05) {
      const [f, t] = R.dust, g = H.ground(c.dx, c.dy), col = H.snow ? [226, 232, 240] : mix(g, [214, 190, 160], 0.3), a = (H.wet ? 0.12 : H.snow ? 0.4 : 0.6) * Math.min(1, run);
      source(H, q, P([f, 0, 0.3]), seed + 11, { col, far: mix(col, [222, 206, 184], 0.4), rise: (big ? 0.62 : 0.3) * (0.6 + run * 0.4), spread: (big ? 0.62 : 0.34) * (0.7 + run * 0.3), r0: t * M * 0.9 + 0.01, n: big ? 16 : 11, life: big ? 5200 : 3600, a, drift: 0.6 }, stamp);
    }
    if (hurt > 0) source(H, q, P(R.hood), seed + 5, { col: SOOT, far: [84, 77, 72], rise: (0.7 + 1.3 * hurt) * e, spread: (0.2 + 0.26 * hurt) * e, r0: 0.045 * e, n: 26, life: 4200, a: 0.42 + 0.4 * hurt, jet: 0.06, glow: hurt > 0.5 ? [255, 110, 34] : null, lamp: hurt > 0.5 ? 0.25 + 0.5 * H.night : 0 }, stamp);
  }
  const F = v.columnFar;
  if (F) {
    const age = F.at ? clamp((at0 - F.at) / 1000, 0, 8) : 0, dx = F.x != null ? F.x + F.vx * age - H.ox : F.dx, dy = F.y != null ? F.y + F.vy * age - H.oy : F.dy, q = { V: [F.vx || 0, F.vy || 0] }, on = Math.hypot(F.vx || 0, F.vy || 0) > 0.05;
    pall(H, q, [dx, dy, 0.36], 77, stamp, 1, true);
    if (on && !H.wet) source(H, q, [dx, dy, 0.1], 19, { col: [172, 122, 88], far: [206, 176, 142], rise: 1.3, spread: 2.0, r0: 0.4, n: 18, life: 12000, a: 0.42, fogK: 0.5, whole: true }, stamp);
  }
}

// ── The fire ──────────────────────────────────────────────────────────────────
// A jet is a chain of soft discs running out along it, each with an opaque orange body and a white-hot core added over it:
// added alone, fire over a pale desert sky is a slightly paler sky.
const HOT = [255, 236, 168], MID = [255, 148, 40], END = [178, 46, 14];
function tongue(H, at, dir, len, r, t, seed, near, k) {
  const N = near ? Math.min(26, 9 + Math.round(len / r * 1.1)) : 7, F = 0.86 + 0.14 * Math.sin(t * 23 + seed * 7);
  for (let i = N - 1; i >= 0; i--) {
    const u = frac(i / N + t * 2.1 + seed), j = frac(seed * 13.7 + i * 1.618), s = Math.pow(u, 0.85), wob = r * 0.55 * s;
    const p = [at[0] + dir[0] * len * F * s + Math.sin(t * 17 + i * 2.2) * wob, at[1] + dir[1] * len * F * s + Math.cos(t * 15 + i * 1.9) * wob, at[2] + (dir[2] * len + 0.22 * len * s) * F * s];
    const rad = r * (0.75 + 2.1 * s) * (1 - 0.35 * s * s) * (0.85 + 0.3 * j), a = k * Math.min(1, 0.35 + u * 9) * Math.pow(1 - s, 0.6);
    const col = s < 0.4 ? mix(HOT, MID, s / 0.4) : mix(MID, END, (s - 0.4) / 0.6);
    H.light(p, rad, col, a * 0.95, 0.45, false);
    if (s < 0.7) H.light(p, rad * 0.55, HOT, a * 0.6 * (1 - s), false, true);
  }
}

/** The jets, the eyes and what they light, for one contact of the column. `H.light(point, radius in tiles, rgb, alpha, hard, add)`; `H.lamp(point, rgb, alpha)` is what it throws on the road and the rigs. */
export function columnLive(H, c, now) {
  if (c.carried || c.far) return;
  const R = rigOf(c.variant), P = H.at(c), t = now / 1000, seed = hash(c.id), near = H.dist(c) < 8, night = H.night;
  const pace = paceOf(c), lit = night * night;
  const O = P([0, 0, 0]), way = (d) => { const a = P(d), l = Math.hypot(a[0] - O[0], a[1] - O[1], a[2] - O[2]) || 1; return [(a[0] - O[0]) / l, (a[1] - O[1]) / l, (a[2] - O[2]) / l]; };
  if (isWreck(c)) {
    R.fires.forEach((p, i) => tongue(H, P(p), [0.06, 0.04, 1], (i ? 1.7 : 2.6) * M * (R.len > 12 ? 1.35 : 0.8), 0.42 * M * (R.len > 12 ? 1.4 : 0.8), t * 0.75, seed + i * 0.31, near, 0.95));
    if (night > 0.05) { const p = P(R.fires[0]); H.lamp([p[0], p[1], p[2] + 0.12], [255, 120, 40], (0.5 + 0.07 * Math.sin(t * 9) + 0.05 * Math.sin(t * 23)) * lit); }
    return;
  }
  const fwd = way([1, 0, 0]);
  if (c.flame) {
    R.flames.forEach((J, i) => {
      // the stack fires in bursts, never all of them together; the big jets out in front hold, and roar
      const long = J.len > 4, puff = long ? 1 : clamp(1.5 * Math.sin(t * 3.1 + i * 1.9 + seed * 9) + 0.75, 0, 1);
      if (puff < 0.05) return;
      const d = way(J.dir), lean = long ? 0 : pace * 0.8;
      tongue(H, P(J.at), [d[0] - fwd[0] * lean, d[1] - fwd[1] * lean, d[2]], J.len * M * (0.6 + 0.4 * puff), J.r * M, t, seed + i * 0.37, near, puff);
      if (night > 0.05 && (long || i < 2)) { const p = P(J.at), l = J.len * M * 0.6; H.lamp([p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l], [255, 132, 48], (long ? 0.36 : 0.2) * lit * puff * (0.9 + 0.1 * Math.sin(t * 19 + i))); }
    });
  }
  if ((c.hullPct ?? 100) < 25) tongue(H, P(R.hood), [-fwd[0] * pace, -fwd[1] * pace, 1], 1.5 * M, 0.3 * M, t, seed + 0.7, near, 0.8);
  // the lamps burning in the mask's sockets
  const [f, g, z] = R.eyes;
  for (const s of g ? [-1, 1] : [0]) {
    const p = P([f + 0.12, s * g, z]);
    H.light(p, R.eyeR * M * (0.8 + 0.25 * night), [255, 168, 80], 0.42 + 0.12 * night, false, true);
    H.light(p, R.eyeR * M * 0.36, [255, 240, 206], 0.9, 0.5, false);
  }
}

/** What one of them throws on the ground after dark: [x, y, radius in tiles, rgb, alpha]. */
export function columnGround(H, c, now) {
  const R = rigOf(c.variant), P = H.at(c), t = now / 1000, lit = H.night * H.night, seed = hash(c.id) * 9, out = [], flick = 0.86 + 0.09 * Math.sin(t * 9 + seed) + 0.05 * Math.sin(t * 23 + seed);
  const put = (p, r, rgb, a) => { const q = P(p); out.push([q[0], q[1], r, rgb, a * lit]); };
  if (isWreck(c)) { put(R.fires[0], 0.3 + R.len * M * 0.8, [255, 124, 44], 0.2 * flick); return out; }
  if (c.flame) for (const J of R.flames) if (J.len > 4) put([J.at[0] + J.dir[0] * J.len * 0.6, J.at[1] + J.dir[1] * J.len * 0.6, 0], 0.7, [255, 132, 48], 0.17 * flick);
  if (c.flame) put([0, 0, 0], 0.2 + R.len * M * 0.7, [255, 132, 48], (R.len > 12 ? 0.08 : 0.05) * flick);
  const n = R.len * 0.5;
  put([n + 3.2, 0, 0], 0.16 + R.eyeR * 0.2, [255, 196, 122], 0.11); put([n + 8.5, 0, 0], 0.24 + R.eyeR * 0.32, [255, 196, 122], 0.05);
  return out;
}

// What a burnt hull looks like: every face the mesh made, taken most of the way to soot, with no shine left on it, and
// nobody aboard (a rider's paints start `rider_`, scripts/shapes/concepts/wildblood-column.mjs person).
export function burnt(recs) {
  let n = 0;
  for (const r of recs) {
    const pt = r.src && r.src.paint, name = typeof pt === 'string' ? pt : pt && pt.name;
    if (name && name.startsWith('rider_')) continue;
    recs[n++] = r;
    const c = r.rgb, l = Array.isArray(c) ? (c[0] + c[1] + c[2]) / 3 : 0;
    if (Array.isArray(c)) r.rgb = [16 + l * 0.17 + c[0] * 0.09, 14 + l * 0.15 + c[1] * 0.06, 13 + l * 0.14 + c[2] * 0.05];
    r.m = 0; r.env = null;
  }
  recs.length = n;
}
