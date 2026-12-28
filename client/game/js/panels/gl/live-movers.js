// THE BIRDS, THE HOUNDS, THE BEASTS AND MACHINES, BETWEEN HANDS (RENDER_TUNE.splitLive, glass-120.md "Moving between
// hands"). The street on foot is built on one thread, 8 to 30 times a second, and drawn on another at 60 or more. The
// people (gl/context.js liveActors) and the vehicles (liveCars) were moved on in between; everything here stood where the
// last build put it, so birds flew in steps and SPECTER's drones and K9s jumped along their beat (2026-12-26).
//
// Each is followed by its key from hand to hand:
//   - its place and heading go on at the rate they were going, and a miss is eased away when the next hand lands;
//   - a bird's wingbeat and clip go on at their own known rate, never at one measured between two hands: a wing beats
//     more than once in that time, and the measured rate could come out backwards;
//   - a beast's pose (its placement `p` and its bones) can't be guessed ahead, so it's eased from the last hand's to
//     this one's over the time between them, and runs that far behind;
//   - a starling flock is stepped on the GPU from its record, so the record's clocks go on (cloudAt).
// No GL here: scripts/client/live-movers.mjs runs it as it is.
import { CLIPS, flapHzFor } from '../../../../shared/bird-moves.js';

const TAU = Math.PI * 2;
const wrapPi = (a) => a - Math.round(a / TAU) * TAU, frac = (x) => x - Math.floor(x);
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const BEATS = 16;            // a wingbeat's or a gallop's rows (fauna3d.js FAUNA_BEAT_STEPS)

export const MOVERS = {
  most: 800,                 // ms past its hand anything is carried, however slow the builds are
  lost: 1500,                // two hands further apart than this say nothing about how fast it's going
  ease: 90,                  // ms a miss is eased over
  fast: 0.006,               // tiles a millisecond (about 100 m/s, a stoop): quicker than that it was put somewhere else
  snap: 0.35,                // tiles: a miss bigger than this isn't eased
};

// How far past its own hand something may be carried: a hand lands up to two gaps after the one before it was built.
export const aheadFor = (ahead, gap) => Math.min(MOVERS.most, Math.max(ahead, 2 * gap));

// Where `q` is at `now`, the ease of its last miss with it: [x, y, z, heading], x and y in absolute tiles.
function whereAt(q, now) {
  const a = clamp(now - q.at, 0, q.cap), e = q.miss ? Math.exp(-Math.max(0, now - q.t0) / MOVERS.ease) : 0;
  let vx = q.vx, vy = q.vy;
  // flying, it goes round on the circle it was on: the speed is the last gap's chord, turned to this one's
  if (q.arc && q.vh) {
    const t = q.vh * (q.gap + a) / 2, c = Math.cos(t), s = Math.sin(t);
    vx = q.vx * c - q.vy * s; vy = q.vx * s + q.vy * c;
  }
  const m = q.miss || ZERO;
  return [q.x + vx * a + m[0] * e, q.y + vy * a + m[1] * e, q.z + q.vz * a + m[2] * e, q.h + q.vh * a + m[3] * e];
}
const ZERO = [0, 0, 0, 0];

// A new hand's records against the last one's. `hk` is what the record calls its heading.
function follow(was, recs, keyOf, hk, S) {
  const seen = new Set();
  for (const r of recs) {
    const key = keyOf(r);
    if (key == null || seen.has(key)) continue;
    seen.add(key);
    // (a bird's own time where it has one: windshield.js FAUNA_AT)
    const at = r.at || S.at, w = was.get(key), gap = w ? at - w.at : 0;
    const q = { r, at, t0: S.now, gap: 0, cap: S.ahead, x: r.x + S.wc[0], y: r.y + S.wc[1], z: r.z || 0, h: r[hk] || 0, vx: 0, vy: 0, vz: 0, vh: 0, arc: r.state === 'air', miss: null, was: null };
    if (gap > 4 && gap < MOVERS.lost && Math.hypot(q.x - w.x, q.y - w.y) < MOVERS.fast * gap) {
      q.gap = gap; q.cap = aheadFor(S.ahead, gap); q.was = w;
      q.vx = (q.x - w.x) / gap; q.vy = (q.y - w.y) / gap; q.vz = (q.z - w.z) / gap; q.vh = wrapPi(q.h - w.h) / gap;
      const on = whereAt(w, S.now), to = whereAt(q, S.now), m = [on[0] - to[0], on[1] - to[1], on[2] - to[2], wrapPi(on[3] - to[3])];
      if (Math.hypot(m[0], m[1]) < MOVERS.snap) q.miss = m;
    }
    was.set(key, q);
  }
  for (const k of was.keys()) if (!seen.has(k)) was.delete(k);
}

// ── A bird's body ──
// Turns a millisecond of a clip: the beat's own for a wing stroke, the clock's for the rest. A walk's is ground covered,
// so it's measured (its `u` runs on unwrapped).
const BEAT_CLIPS = new Set(['fly', 'run', 'land']);
function clipRate(sp, c, w, gap) {
  if (!c) return 0;
  if (BEAT_CLIPS.has(c.clip)) return (flapHzFor(sp) || 0) / 1000;
  if (c.clip === 'stoop') return 0;
  if (c.clip === 'walk') { const d = w && w.clip === 'walk' && gap ? c.u - w.u : 0; return Math.abs(d) < 3 ? d / gap || 0 : 0; }
  return CLIPS[c.clip] ? 1 / (CLIPS[c.clip].s * 1000) : 0;
}
const sameClips = (a, b) => a && b && a.a.clip === b.a.clip && a.b.clip === b.b.clip;
function bodyOf(q) {
  const r = q.r, w = q.was, H = r.hd;
  q.beat = r.beat || 0;
  q.hz = (r.hz || 0) / 1000;   // wingbeats, or a hound's strides, a millisecond
  if (!H) { q.H = null; return; }
  const W = w && w.H, near = sameClips(H, W);
  // (its own copies: the record's are written over every frame)
  q.H = { a: { ...H.a }, b: { ...H.b }, w: H.w, pitch: H.pitch || 0, roll: H.roll || 0,
    ra: clipRate(r.sp, H.a, W && W.a, q.gap), rb: clipRate(r.sp, H.b, W && W.b, q.gap),
    vw: near ? (H.w - W.w) / q.gap : 0, vp: W ? (( H.pitch || 0) - W.pitch) / q.gap : 0, vr: W ? wrapPi((H.roll || 0) - W.roll) / q.gap : 0 };
}
function bodyNow(q, now) {
  const r = q.r, a = clamp(now - q.at, 0, q.cap), H = q.H;
  if (q.hz) r.beat = Math.floor(q.beat + 0.5 + q.hz * BEATS * a) % BEATS;
  if (!H || !r.hd) return;
  // a pose's lean goes on for one gap at the most: it's a flutter, not a course
  const b = Math.min(a, q.gap);
  r.hd.a = { clip: H.a.clip, u: H.a.u + H.ra * a }; r.hd.b = { clip: H.b.clip, u: H.b.u + H.rb * a };
  r.hd.w = clamp(H.w + H.vw * b, 0, 1); r.hd.pitch = H.pitch + H.vp * b; r.hd.roll = H.roll + H.vr * b;
}

// ── A beast's pose ──
const mixP = (a, b, k) => { const o = {}; for (const i in b) o[i] = (a[i] ?? b[i]) + (b[i] - (a[i] ?? b[i])) * k; for (const i in a) if (!(i in b)) o[i] = a[i] * (1 - k); return o; };
function mixBones(a, b, k) {
  if (!a || !b || a.length !== b.length || k >= 1) return b;
  const o = new Float32Array(b.length);
  for (let i = 0; i < o.length; i++) o[i] = a[i] + (b[i] - a[i]) * k;
  return o;
}
function poseOf(q) {
  const w = q.was, r = q.r;
  q.p = r.p || {}; q.bones = r.bones || null;
  // from what's on the screen as this hand lands
  q.p0 = w ? w.pOn || w.p : null; q.b0 = w ? w.bOn || w.bones : null;
}
function poseNow(q, now) {
  const r = q.r, k = q.p0 ? clamp((now - q.t0) / clamp(q.gap, 30, 400), 0, 1) : 1;
  r.p = q.pOn = k < 1 ? mixP(q.p0, q.p, k) : q.p;
  if (q.bones) r.bones = q.bOn = mixBones(q.b0, q.bones, k);
}

export function createLiveMovers() {
  const birds = new Map(), beasts = new Map();
  /**
   * The hand's records moved on to `now`, in place. `fresh` is true for the first frame drawn from a new hand, `at` when
   * that hand was built and `now` this frame, by the one clock, and `wc` the middle tile of the window they're placed in.
   */
  function step({ insts, beasts: beastList, fresh, at, now, wc = [0, 0], ahead = 300 }) {
    if (fresh) {
      const S = { at, now, wc, ahead };
      follow(birds, insts, (r) => r.id, 'heading', S); for (const q of birds.values()) { bodyOf(q); q.was = null; }
      follow(beasts, beastList, (r) => r.who, 'hd', S); for (const q of beasts.values()) { poseOf(q); q.was = null; }
    }
    for (const q of birds.values()) { const p = whereAt(q, now), r = q.r; r.x = p[0] - wc[0]; r.y = p[1] - wc[1]; r.z = p[2]; r.heading = p[3]; bodyNow(q, now); }
    for (const q of beasts.values()) { const p = whereAt(q, now), r = q.r; r.x = p[0] - wc[0]; r.y = p[1] - wc[1]; r.z = p[2]; r.hd = p[3]; poseNow(q, now); }
  }
  return { step };
}

// ── A starling flock ──
// The flock's record `a` ms on. It's stepped on the GPU by its own clock (`now`), and with that held between hands a
// flock moved only as a build landed, and slower than life with it: a step is capped at 50 ms however long the gap.
// `dt` is this frame's length in ms. What the record says of the day (how many, which perch) is the next build's to change.
function courseAt(T, t) {
  const n = T.p.length / 3, f = clamp((t - T.t0) / T.dt, 0, n - 1), i = Math.min(n - 2, Math.floor(f)), k = f - i, j = i * 3;
  return [0, 1, 2].map((c) => T.p[j + c] + (T.p[j + 3 + c] - T.p[j + c]) * k);
}
const turn = (x) => x - Math.floor(x / TAU) * TAU;
function patchAt(G, a) {
  if (!G) return G;
  const s = a / 1000, v = G.millV || 0, o = { ...G, landLeft: Math.max(0, (G.landLeft || 0) - s) };
  if (G.millA) o.millA = [turn(G.millA[0] + v * a), turn(G.millA[1] + v * 0.61 * a)];
  if (G.bob) o.bob = [turn(G.bob[0] + 0.004 * a), G.bob[1]];
  if (G.feed) o.feed = { ...G.feed, t: G.feed.t + s };
  if (G.fright && G.fright.since != null) o.fright = { ...G.fright, since: G.fright.since + s };
  if (G.perch) o.perch = { ...G.perch, wob: turn((G.perch.wob || 0) + (G.perch.wobV || 0) * a) };
  return o;
}
export function cloudAt(r, a, dt = 16) {
  if (!(a > 0)) return r;
  const o = { ...r, now: r.now + a, ground: patchAt(r.ground, a), hold: patchAt(r.hold, a) }, s = a / 1000;
  if (r.course && r.course.p && !r.ground) {
    const p = courseAt(r.course, r.now), q = courseAt(r.course, r.now + a);
    o.cx = r.cx + q[0] - p[0]; o.cy = r.cy + q[1] - p[1]; o.cz = r.cz + q[2] - p[2];
  }
  if (r.flapHz) { o.beatBase = frac(r.beatBase + r.flapHz * s); o.beatAdv = r.flapHz * clamp(dt, 1, 50) / 1000; }
  if (r.glide && r.glideHz) o.glide = [frac(r.glide[0] + r.glideHz * s), r.glide[1]];
  if (r.wave) o.wave = { ...r.wave, t: r.wave.t + s };
  if (r.hd) o.hd = { ...r.hd, t: r.hd.t + s };
  return o;
}
