// WHAT EACH BIRD IS DOING, AND WHERE ITS FEET ARE.
//
// birds.js says where a flock is and whether it's down. This says what the birds in it are up to once
// you're close enough to tell: which goose is grazing and which has its head up, when a pigeon bows, when
// the heron strikes. Like a flock, it's worked out from the anchor, the bird's index and the wall clock,
// so nothing is stored or sent and every client sees the same bird do the same thing.
//
// A bird's time is cut into slots a few seconds long. Every `group` slots it walks to a new spot near its
// own station; the slots between are one act each, picked from the species' table for the flock's mood. A
// walk covers real ground at the species' own pace, and the walk clip's phase is that distance over the
// stride, so the feet never slide.
//
// The clips named here are drawn by client/game/js/panels/bird-rig.js, which reads each one's length and
// row count from CLIPS below. ⚠ A clip in a species' tables needs a pose there; scripts/shapes/birdrig.mjs
// checks every one.
import { BIRD_M_PER_TILE } from './birds.js';

const TAU = Math.PI * 2;
const M = (m) => m / BIRD_M_PER_TILE;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

// Integers in, 0..1 out, with murmur3's finaliser: neighbouring slots and neighbouring birds must not
// come out alike.
function roll(a, b, c = 0) {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b) ^ Math.imul((c | 0) + 0x165667b1, 0xc2b2ae35);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const birdSeed = (f, i) => ((Math.round(f.ax) * 73856093) ^ (Math.round(f.ay) * 19349663) ^ ((i + 1) * 83492791)) | 0;

// ── The clips ─────────────────────────────────────────────────────────────────
// s: seconds end to end. loop: runs round; without it the clip plays once and ends back at rest.
// rows: how many poses it's baked at; the GPU blends between them.
export const CLIPS = {
  // on its feet
  stand: { s: 7, loop: 1, rows: 14 }, walk: { s: 1, loop: 1, rows: 16 }, alert: { s: 5, loop: 1, rows: 12 },
  preen: { s: 5, loop: 1, rows: 20 }, sleep: { s: 6, loop: 1, rows: 4 }, sit: { s: 7, loop: 1, rows: 10 },
  flap: { s: 3.2, rows: 34 }, stretch: { s: 4, rows: 14 }, rouse: { s: 1.7, rows: 24 },
  fold: { s: 0.9, rows: 12 }, launch: { s: 0.5, rows: 8 },
  // the goose
  graze: { s: 4.6, loop: 1, rows: 28 }, sentinel: { s: 9, loop: 1, rows: 18 }, hiss: { s: 2.4, loop: 1, rows: 12 },
  pump: { s: 2.2, loop: 1, rows: 14 }, honk: { s: 2.4, rows: 22 },
  // the gull
  longcall: { s: 4.4, rows: 34 }, paddlefoot: { s: 1.2, loop: 1, rows: 12 }, peck: { s: 1.9, loop: 1, rows: 18 },
  // the pigeon
  coo: { s: 3.4, loop: 1, rows: 28 }, sunwing: { s: 6, loop: 1, rows: 6 },
  // the hawk and the peregrine
  scan: { s: 8, loop: 1, rows: 40 }, bob: { s: 1.8, rows: 18 }, feak: { s: 2, rows: 18 }, warble: { s: 3.6, rows: 14 },
  // the vulture
  sun: { s: 8, loop: 1, rows: 8 }, tug: { s: 2.6, loop: 1, rows: 20 }, squabble: { s: 2.2, rows: 20 },
  // the heron
  freeze: { s: 9, loop: 1, rows: 8 }, strike: { s: 5, rows: 44 },
  // the starling
  probe: { s: 1.3, rows: 14 }, sing: { s: 3, loop: 1, rows: 30 },
  // on the water
  float: { s: 5, loop: 1, rows: 10 }, wpreen: { s: 5, loop: 1, rows: 20 }, wsleep: { s: 6, loop: 1, rows: 4 },
  walert: { s: 5, loop: 1, rows: 10 }, wflap: { s: 3.2, rows: 34 }, dabble: { s: 3.4, rows: 20 },
  upend: { s: 5.5, rows: 26 }, drink: { s: 2.6, rows: 16 }, tailwag: { s: 1.3, rows: 18 }, wtailwag: { s: 1.3, rows: 18 }, headtoss: { s: 2.4, rows: 20 },
  // in the air
  fly: { s: 1, loop: 1, rows: 16 }, glide: { s: 4, loop: 1, rows: 4 }, run: { s: 1, loop: 1, rows: 16 },
  land: { s: 1, loop: 1, rows: 16 }, stoop: { s: 1, loop: 1, rows: 2 },
};

// ── The habits ────────────────────────────────────────────────────────────────
// slot: seconds an act lasts. group: slots between walks. gait: metres a second and metres a full stride
// (both feet). roam: how far from its station a bird wanders, metres.
// moods: the flock's, one at a time for MOOD_S; `acts` are weighted per slot, `long` per group (an act
// that lasts the whole group, such as sleeping).
// near: what somebody on foot does to one bird, in metres: `alert` puts its head up, `yield` has it walk
// off, `bold` is the share that stand their ground and use `threat` instead.
const MOOD_S = 95;
export const MOVES = {
  goose: {
    slot: 8, group: 4, gait: { speed: 0.42, stride: 0.44 }, roam: 1.5, rest: 'stand', alert: 'sentinel',
    sentinel: true,
    near: { alert: 8, yield: 2.6, bold: 0.35, threat: 'hiss', threatAt: 4 },
    moods: [
      { w: 5, acts: { graze: 9, stand: 1, honk: 0.5, tailwag: 0.6 }, long: { graze: 4, none: 3 } },
      { w: 3, acts: { preen: 4, stand: 2, flap: 1.2, stretch: 1.2, rouse: 1, honk: 0.5 }, long: { sit: 1, none: 3 } },
      { w: 2, acts: { stand: 2, preen: 1, stretch: 0.6 }, long: { sleep: 3, sit: 4, none: 1 } },
      { w: 1, acts: { pump: 3, honk: 2, flap: 1, stand: 1 }, long: { none: 1 } },
    ],
    water: [
      { w: 3, acts: { float: 3, dabble: 4, upend: 3, drink: 1, wflap: 0.7 }, long: { none: 1 } },
      { w: 2, acts: { float: 3, wpreen: 4, wflap: 1.2, drink: 1 }, long: { wsleep: 1, none: 3 } },
    ],
    flight: { hz: 2.6, flap: 9, glide: 0.6 },
  },
  gull: {
    slot: 6, group: 4, gait: { speed: 0.5, stride: 0.3 }, roam: 1.4, rest: 'stand', alert: 'alert',
    near: { alert: 5, yield: 2.4, bold: 0 },
    moods: [
      { w: 3, acts: { stand: 3, paddlefoot: 3, peck: 2, longcall: 1 }, long: { none: 1 } },
      { w: 3, acts: { stand: 4, preen: 3, stretch: 1, rouse: 1, longcall: 0.7 }, long: { sleep: 1.4, sit: 1, none: 3 } },
      { w: 1, acts: { longcall: 4, stand: 2, flap: 1 }, long: { none: 1 } },
    ],
    perch: [{ w: 1, acts: { stand: 4, preen: 3, longcall: 1.4, stretch: 1, rouse: 1 }, long: { sleep: 1, none: 4 } }],
    water: [{ w: 1, acts: { float: 5, wpreen: 2, drink: 1, dabble: 1, wflap: 0.7 }, long: { wsleep: 0.6, none: 4 } }],
    flight: { hz: 2.7, flap: 2.6, glide: 3.4 },
  },
  pigeon: {
    slot: 5.6, group: 3, gait: { speed: 0.42, stride: 0.17 }, roam: 0.7, rest: 'stand', alert: 'alert',
    near: { alert: 2.6, yield: 1.5, bold: 0 },
    moods: [
      { w: 5, acts: { peck: 7, stand: 2, coo: 1 }, long: { none: 1 } },
      { w: 2, acts: { coo: 5, stand: 2, peck: 2 }, long: { none: 1 } },
      { w: 2, acts: { preen: 4, stand: 2, rouse: 1, stretch: 1 }, long: { sunwing: 1, sit: 1.4, none: 2 } },
    ],
    perch: [{ w: 1, acts: { stand: 4, preen: 4, coo: 3, rouse: 1, stretch: 1 }, long: { sleep: 1.5, sit: 1, none: 3 } }],
    flight: { hz: 5.4, flap: 3, glide: 0.8 },
  },
  hawk: {
    slot: 8, group: 5, gait: { speed: 0.35, stride: 0.34 }, roam: 0.6, rest: 'scan', alert: 'alert',
    near: { alert: 9, yield: 3, bold: 0 },
    moods: [{ w: 1, acts: { scan: 6, preen: 2, rouse: 1, feak: 1, stretch: 1 }, long: { none: 1 } }],
    flight: { hz: 2.8, flap: 1.6, glide: 7 },
  },
  peregrine: {
    slot: 7, group: 5, gait: { speed: 0.35, stride: 0.26 }, roam: 0.4, rest: 'scan', alert: 'alert',
    near: { alert: 9, yield: 3, bold: 0 },
    moods: [{ w: 1, acts: { scan: 5, bob: 2.4, preen: 2, warble: 1, feak: 1, rouse: 1, stretch: 1 }, long: { none: 1 } }],
    flight: { hz: 4.4, flap: 3, glide: 2.6 },
  },
  vulture: {
    slot: 7, group: 4, gait: { speed: 0.5, stride: 0.5 }, roam: 0.5, rest: 'stand', alert: 'alert',
    near: { alert: 6, yield: 2.5, bold: 0 },
    moods: [
      { w: 3, acts: { tug: 6, stand: 2, squabble: 1.6 }, long: { none: 1 } },
      { w: 3, acts: { stand: 4, preen: 2, rouse: 1 }, long: { sun: 5, none: 2 } },
    ],
    perch: [{ w: 1, acts: { stand: 4, preen: 2, rouse: 1 }, long: { sun: 3, sleep: 1, none: 2 } }],
    flight: { hz: 2.1, flap: 1.2, glide: 16, rock: 0.13 },
  },
  heron: {
    slot: 10, group: 3, gait: { speed: 0.2, stride: 0.62 }, roam: 2.2, rest: 'freeze', alert: 'alert',
    near: { alert: 12, yield: 5, bold: 0 },
    moods: [{ w: 5, acts: { freeze: 5, strike: 5 }, long: { none: 1 } },
      { w: 2, acts: { stand: 3, preen: 4, stretch: 1, rouse: 1 }, long: { none: 1 } }],
    flight: { hz: 2.0, flap: 12, glide: 1.2 },
  },
  duck: {
    slot: 7.2, group: 4, gait: { speed: 0.35, stride: 0.22 }, roam: 1.3, rest: 'stand', alert: 'alert',
    near: { alert: 5, yield: 2.6, bold: 0 },
    moods: [
      { w: 2, acts: { stand: 3, preen: 3, tailwag: 2, flap: 0.8, stretch: 1 }, long: { sit: 2, sleep: 2, none: 2 } },
    ],
    water: [
      { w: 4, acts: { dabble: 4, upend: 5, float: 2, wtailwag: 1.4 }, long: { none: 1 } },
      { w: 2, acts: { float: 2, wpreen: 4, wflap: 1, wtailwag: 1.4, drink: 1 }, long: { wsleep: 1.4, none: 2 } },
      { w: 1, acts: { headtoss: 5, wtailwag: 2, float: 2 }, long: { none: 1 } },
    ],
    flight: { hz: 6.2, flap: 8, glide: 0.5 },
  },
  // The starling is drawn off its flock on the GPU (gl/birds-hd.js, starling-feed.js), which picks the clips
  // itself; this row is what it has to have, and what one drawn on its own does.
  songbird: {
    slot: 5.6, group: 3, gait: { speed: 0.3, stride: 0.15 }, roam: 0.8, rest: 'stand', alert: 'alert',
    near: { alert: 5, yield: 2.6, bold: 0 },
    moods: [
      { w: 5, acts: { probe: 8, stand: 1 }, long: { none: 1 } },
      { w: 1, acts: { preen: 3, stand: 2, rouse: 1, stretch: 1, sing: 1 }, long: { none: 1 } },
    ],
    perch: [{ w: 1, acts: { stand: 4, sing: 4, preen: 3, rouse: 1, stretch: 1 }, long: { none: 1 } }],
    flight: { hz: 13, flap: 0.5, glide: 0.2 },
  },
};
export const hasMoves = (sp) => !!MOVES[sp];
/** Every clip a species can be asked for. bird-rig.js bakes exactly these. */
export function clipsOf(sp) {
  const m = MOVES[sp];
  if (!m) return [];
  const out = new Set(['fly', 'glide', 'run', 'land', 'fold', 'launch', 'walk', m.rest, m.alert]);
  if (sp === 'hawk' || sp === 'peregrine') out.add('stoop');
  const table = (t) => { for (const mood of t || []) { for (const k in mood.acts) out.add(k); for (const k in mood.long) if (k !== 'none') out.add(k); } };
  table(m.moods); table(m.perch); table(m.water);
  if (m.water) { out.add('float'); out.add('walert'); }
  if (m.near.threat) out.add(m.near.threat);
  return [...out];
}

function pick(table, r) {
  let tot = 0;
  for (const k in table) tot += table[k];
  let v = r * tot;
  for (const k in table) { v -= table[k]; if (v <= 0) return k; }
  return null;
}
function moodOf(tables, fseed, ms) {
  if (tables.length === 1) return tables[0];
  const e = Math.floor(ms / (MOOD_S * 1000));
  let tot = 0;
  for (const m of tables) tot += m.w;
  let v = roll(fseed, e, 11) * tot;
  for (const m of tables) { v -= m.w; if (v <= 0) return m; }
  return tables[0];
}

const FADE = 0.55;     // seconds one act takes to give way to the next

/** A clip `t` seconds in, as cycles: a looped clip runs off the clock, a one-shot off its own start. */
const at = (clip, sinceStart, sec, h) => {
  const c = CLIPS[clip];
  return { clip, u: c.loop ? sec / c.s + h * 7 : clamp01(sinceStart / c.s) };
};

/**
 * Bird `i` of `n` on the ground, on a ledge or on the water at `now` ms.
 *
 * env: roam a share of the species' own (1);
 * x, y the bird's own station (tiles) and `heading` a ledge's facing; perched, water; foot (is the
 * eye somebody walking) with ex, ey and ev, which way it last moved (a unit [x, y]); alarm 0..1 from anything else; tl seconds since the flock touched
 * down, tt seconds until it lifts.
 *
 * Returns { x, y, heading, a, b, w }: two clips as { clip, u } in cycles, and how much of `b` to draw.
 */
export function birdOnGround(f, i, n, now, env) {
  const mv = MOVES[f.sp || 'goose'];
  const seed = birdSeed(f, i), fseed = birdSeed(f, -1), h = roll(seed, 1);
  const sec = now / 1000, S = mv.slot * (0.85 + 0.3 * h);
  const q = sec / S + h * 97, k = Math.floor(q), inS = (q - k) * S;
  const G = Math.floor(k / mv.group), j = k - G * mv.group;
  const water = !!env.water, perched = !!env.perched;
  const tables = (water && mv.water) || (perched && mv.perch) || mv.moods;
  const rest = water ? 'float' : mv.rest;

  // the spot it walks to for each group of slots, metres from its station
  const spot = (g) => {
    if (perched) return [0, 0];
    const a = roll(seed, g, 3) * TAU, r = Math.sqrt(roll(seed, g, 4)) * mv.roam * (env.roam ?? 1);
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const P0 = spot(G - 1), P1 = spot(G);
  const dist = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]);
  const dir = Math.atan2(P1[1] - P0[1], P1[0] - P0[0]);

  // ⚠ Every bird has its own slots, so anything the flock shares is looked up by the slot's real time.
  const secAt = (kk) => (kk - h * 97) * S;
  // one goose in the flock has its head up at any moment, and the watch changes
  const watch = (kk) => mv.sentinel && !water && n > 2
    && Math.floor(roll(fseed, Math.floor(secAt(kk) / 42), 5) * n) === i;
  const actAt = (kk) => {
    const g = Math.floor(kk / mv.group), jj = kk - g * mv.group;
    if (jj === 0 && !perched) return rest;
    if (watch(kk)) return 'sentinel';
    const mood = moodOf(tables, fseed, secAt(kk) * 1000);
    const long = pick(mood.long, roll(seed, g, 6));
    if (long && long !== 'none') return long;
    return pick(mood.acts, roll(seed, kk, 7));
  };

  let x, y, heading, a, b, w;
  const act = actAt(k), was = actAt(k - 1);
  // a one-shot is over before its slot is, and hands back to rest
  const last = CLIPS[was].loop ? was : rest, len = CLIPS[act].loop ? Infinity : CLIPS[act].s;
  if (inS < len) { a = at(last, 0, sec, h); b = at(act, inS, sec, h); w = last === act ? 1 : smooth(inS / FADE); }
  else { a = at(act, len, sec, h); b = at(rest, 0, sec, h); w = smooth((inS - len) / FADE); }

  if (perched) { x = env.x; y = env.y; heading = env.heading || 0; } else {
    const P9 = spot(G - 2), dir0 = Math.atan2(P0[1] - P9[1], P0[0] - P9[0]);
    let done = 1;
    if (j === 0) {
      // the walk: up to speed, along, and to a stop, starting once the last act has let go
      const T0 = FADE, full = S - T0 - 0.2;
      const T = water ? full : Math.min(full, dist / mv.gait.speed + 0.5);
      const t = clamp01((inS - T0) / T), r = Math.min(0.4, 0.5 / Math.max(0.5, T * (water ? 0.4 : 1)));
      // distance under a trapezoid of speed, 0..1
      const v = 1 / (1 - r);
      done = t < r ? v * t * t / (2 * r) : t < 1 - r ? v * (t - r / 2) : 1 - v * (1 - t) * (1 - t) / (2 * r);
      const going = Math.min(1, t / r, (1 - t) / r);
      if (!water && inS > T0 && t < 1) {
        a = at(rest, inS, sec, h);
        b = { clip: 'walk', u: dist * done / mv.gait.stride + h };
        w = smooth(going * 1.15);
      }
      heading = lerpAngle(dir0, dir, smooth(inS / 1.1));
    } else heading = dir;
    x = env.x + M(P0[0] + (P1[0] - P0[0]) * done);
    y = env.y + M(P0[1] + (P1[1] - P0[1]) * done);
  }

  const over = (c, wo) => {
    if (!(wo > 0.001)) return;
    const base = w > 0.5 ? b : a;
    a = base; b = c; w = clamp01(wo);
  };
  const headUp = water ? 'walert' : mv.alert;

  // somebody walking up to it
  if (env.foot && !perched) {
    const N = mv.near, dx = x - env.ex, dy = y - env.ey, d = Math.hypot(dx, dy) * BIRD_M_PER_TILE;
    if (d < N.alert) {
      over(at(headUp, 0, sec, h), smooth((N.alert - d) / 1.5));
      const bold = !water && N.threat && roll(seed, 9) < N.bold;
      if (bold && d < N.threatAt) {
        over(at(N.threat, 0, sec, h), smooth((N.threatAt - d) / 0.8));
        heading = lerpAngle(heading, Math.atan2(-dy, -dx), smooth((N.threatAt - d) / 1.2));
      }
      const Y = bold ? N.yield * 0.45 : N.yield;
      if (d < Y && d > 1e-4) {
        // ⚠ The step away is a distance, so the walk clip's phase is that distance too and the feet hold.
        const push = Y - d, ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
        x += ux * M(push); y += uy * M(push);
        const k2 = smooth(push / 0.35);
        // whoever it was is going away again, so it turns round and walks back to where it was
        const back = env.ev ? smooth(0.5 - (env.ev[0] * ux + env.ev[1] * uy) * 1.5) : 0;
        if (!bold) heading = lerpAngle(heading, Math.atan2(uy, ux) + Math.PI * back, k2);
        if (!water) over({ clip: 'walk', u: push / mv.gait.stride * (bold || back < 0.5 ? 1 : -1) }, k2);
      }
    }
  } else if (env.alarm > 0.5) over(at(headUp, 0, sec, h), smooth((env.alarm - 0.5 - 0.2 * h) / 0.2));

  // just down: the wings shut. About to go: a crouch and they open.
  if (env.tl != null && env.tl < 1.1) { const f0 = at('fold', env.tl, sec, h); over(f0, 1 - smooth((env.tl - 0.75) / 0.35)); }
  if (env.tt != null && env.tt < 0.6) over(at('launch', 0.5 - env.tt, sec, h), smooth((0.6 - env.tt) / 0.25));
  return { x, y, heading, a, b, w };
}

/**
 * A bird in the air: the wingbeat, the glides between bursts, and the start and end of a flight.
 *
 * env: beat 0..1 its place in the stroke; running (feet still on the ground), climbing, sinking; low 0..1
 * how far into the last of the descent; free 0..1 how far it may stop beating at all; stoop 0..1.
 * Returns { a, b, w, roll } as birdOnGround does; `roll` is radians to add to the bank.
 */
export function birdInAir(f, i, now, env) {
  const fl = MOVES[f.sp || 'goose'].flight, seed = birdSeed(f, i), h = roll(seed, 2), sec = now / 1000;
  const flap = { clip: 'fly', u: env.beat }, glide = { clip: 'glide', u: sec / CLIPS.glide.s + h };
  let a = flap, b = glide, w = 0, bank = 0;
  if (env.running) return { a: { clip: 'run', u: env.beat }, b: flap, w: 0, roll: 0 };
  if (env.climbing) return { a: { clip: 'run', u: env.beat }, b: flap, w: smooth(env.up), roll: 0 };
  // bursts of flapping with a glide between; a sinking bird mostly glides
  const P = fl.flap + fl.glide, on = env.sinking ? Math.min(fl.flap, P * 0.25) : fl.flap;
  const t = ((sec / P + h * 13) % 1) * P;
  w = smooth((t - on) / 0.3) * (1 - smooth((t - (P - 0.3)) / 0.3)) * (env.free ?? 1);
  if (fl.rock) bank = Math.sin(sec * 1.1 + h * TAU) * Math.sin(sec * 0.37 + h * 40) * fl.rock * w;
  if (env.low > 0) { a = w > 0.5 ? glide : flap; b = { clip: 'land', u: env.beat }; w = smooth(env.low); }
  if (env.stoop > 0) { a = w > 0.5 ? b : a; b = { clip: 'stoop', u: 0 }; w = smooth(env.stoop); }
  return { a, b, w, roll: bank };
}
export const flapHzFor = (sp) => MOVES[sp]?.flight.hz ?? null;
