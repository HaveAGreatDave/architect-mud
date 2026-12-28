// FOOTSTEPS: the walker's own steps on the street on foot in GLASS (freelook-view.js).
//
// One SIREN patch per surface (buildLayer's layer schema, client/shared/audio-engine.js), and two
// for water on top of it: a wet slap in rain and a puddle now and then. A step is a heel and a
// lighter toe after it, each surface with its own body: concrete is a dull tap, the lane's
// asphalt darker with grit, the kit's chrome walkway rings, a bridge deck's grating rings hollow
// and rattles, planking knocks, dirt crunches and grass brushes.
//
// Your own steps on foot in GLASS come off the feet you see (step(), from client/game/js/panels/foot-gait.js). With no
// body to go by the stepper counts stride, not time (tick()): a step plays each time the walker has covered one stride,
// so the rate follows the speed. A run's stride is longer, and its steps are louder and brighter
// (variant()'s intensity); a sneak's are short, quiet and dull. Every take is seeded from the
// step count, so no two neighbouring steps sound the same and a seed is the same take in a test.
//
// The surface is read from the map cell GLASS already holds (surfaceOf): the street kit's lane and
// walkways, the cell's biome and its dirt flag, and whether you're up on a bridge deck. Nothing is
// asked of the server. scripts/audio/footstep-smoke.mjs renders every patch and drives the stepper.

function rngFrom(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function tone(o) {
  const L = { waveform: o.wave || 'sine', freq: o.hz, gain: o.gain ?? 0.1,
    adsr: { a: o.a ?? 0.003, d: o.d ?? 0.04, s: 0, r: o.r ?? 0.02, curve: 'exp' } };
  if (o.mod) L.fm = { ratio: o.mod, index: o.index ?? 1, time: (o.d ?? 0.04) * 0.5, indexEnd: o.indexEnd ?? 0.1 };
  if (o.to) L.pitchBend = { to: o.to, time: (o.d ?? 0.04) * 0.7 };
  if (o.filter) L.filter = o.filter;
  if (o.delay) L.delay = o.delay;
  return L;
}
function noise(o) {
  const L = { waveform: 'noise', noiseMix: 1, gain: o.gain ?? 0.08,
    filter: { type: o.type || 'bandpass', freq: o.hz ?? 2000, q: o.q ?? 0.8 },
    adsr: { a: o.a ?? 0.002, d: o.d ?? 0.02, s: 0, r: o.r ?? 0.015, curve: 'exp' } };
  if (o.to) { L.filter.to = o.to; L.filter.time = o.d ?? 0.02; }
  if (o.colour) L.noise = o.colour;
  if (o.delay) L.delay = o.delay;
  return L;
}
// the toe after the heel: the same body, quieter, a little later
const TOE = 0.034;
const toe = (layers, g = 0.45) => layers.map((l) => ({ ...l, gain: +(l.gain * g).toFixed(4), delay: +((l.delay || 0) + TOE).toFixed(4) }));
const step = (heel, extra = []) => [...heel, ...toe(heel), ...extra];

const STEP = { pitch: 0.1, gain: 0.25, env: 0.2 };
function def(id, name, layers) {
  layers.forEach((l, k) => { if (l.noiseMix > 0) l.noiseSeed = 307 + k * 41; });
  const reach = Math.max(...layers.map((l) => (l.delay ?? 0) + l.adsr.a + l.adsr.d));
  return { id, name, group: 'footsteps', category: 'sfx', priority: 2, vary: STEP,
    config: { duration: +(reach * 0.25).toFixed(4), layers } };
}

export const SURFACES = Object.freeze(['pave', 'road', 'chrome', 'grate', 'wood', 'dirt', 'grass', 'carpet', 'void']);

// THE MIX: LOW AND SOFT. A step is mostly its thump, 70 to 155 Hz, with the contact dull over it (240 to 900 Hz) and
// only a trace of grit above that, so it sits under the street instead of ticking on top of it. The contact is what a
// laptop plays of it, so it stays in every one. Nothing here is brighter than it has to be to tell one floor from another.
export const BUILTINS = [
  def('fs-pave', 'Footstep: concrete', step([
    noise({ hz: 380, q: 0.8, d: 0.026, r: 0.018, gain: 0.38 }),
    tone({ hz: 150, to: 105, d: 0.036, r: 0.022, gain: 0.085 }),
  ], [noise({ hz: 1900, q: 0.9, d: 0.012, r: 0.01, gain: 0.018, delay: 0.05 })])),
  def('fs-road', 'Footstep: asphalt', step([
    noise({ hz: 290, q: 0.8, d: 0.03, r: 0.02, gain: 0.4 }),
    tone({ hz: 128, to: 92, d: 0.038, r: 0.024, gain: 0.085 }),
    noise({ hz: 2300, q: 1.6, d: 0.008, r: 0.008, gain: 0.02, delay: 0.004 }),
  ])),
  def('fs-chrome', 'Footstep: chrome walkway', step([
    noise({ hz: 680, q: 0.8, d: 0.022, r: 0.016, gain: 0.25 }),
    tone({ hz: 320, mod: 2.76, index: 0.8, d: 0.085, r: 0.05, gain: 0.026 }),
    tone({ hz: 935, d: 0.055, r: 0.03, gain: 0.009 }),
    tone({ hz: 155, to: 112, d: 0.034, r: 0.02, gain: 0.08 }),
  ], [])),
  def('fs-grate', 'Footstep: bridge grating', step([
    noise({ hz: 760, q: 1.2, d: 0.03, r: 0.018, gain: 0.18 }),
    tone({ hz: 262, mod: 1.41, index: 1.2, d: 0.13, r: 0.07, gain: 0.034 }),
    tone({ hz: 88, to: 70, d: 0.05, r: 0.03, gain: 0.07 }),
  ], [noise({ hz: 1500, q: 2.5, d: 0.012, r: 0.01, gain: 0.03, delay: 0.019 }), noise({ hz: 1300, q: 2.5, d: 0.01, r: 0.01, gain: 0.02, delay: 0.061 })])),
  def('fs-wood', 'Footstep: planking', step([
    noise({ hz: 460, q: 0.8, d: 0.024, r: 0.016, gain: 0.19 }),
    tone({ hz: 148, to: 116, d: 0.044, r: 0.024, gain: 0.08 }),
    tone({ hz: 310, d: 0.03, r: 0.016, gain: 0.035 }),
  ])),
  def('fs-dirt', 'Footstep: dirt', step([
    noise({ hz: 900, q: 0.8, d: 0.034, r: 0.018, gain: 0.17 }),
    noise({ type: 'lowpass', hz: 420, q: 0.5, d: 0.03, r: 0.018, gain: 0.26 }),
    tone({ hz: 92, to: 72, d: 0.036, r: 0.02, gain: 0.055 }),
    noise({ hz: 2100, q: 1.4, d: 0.008, r: 0.006, gain: 0.035, delay: 0.018 }),
  ], [])),
  def('fs-grass', 'Footstep: grass', step([
    noise({ hz: 520, q: 0.6, d: 0.06, r: 0.03, gain: 0.15, colour: 'pink' }),
    noise({ type: 'lowpass', hz: 280, q: 0.5, d: 0.036, r: 0.02, gain: 0.24 }),
  ], [noise({ hz: 2400, q: 0.5, d: 0.04, r: 0.02, gain: 0.012, delay: 0.02 })])),
  def('fs-carpet', 'Footstep: carpet', step([
    noise({ hz: 240, q: 0.8, d: 0.034, r: 0.022, gain: 0.2 }),
    tone({ hz: 84, to: 68, d: 0.036, r: 0.022, gain: 0.045 }),
    noise({ hz: 1100, q: 0.6, d: 0.05, r: 0.02, gain: 0.012, colour: 'pink' }),
  ], [])),
  // a void room's wireframe floor (flags.room.void, the In Between): nothing to strike, so the foot lands on the grid
  // as a soft glassy note with a faint shimmer after it, the same family as the room's own print light
  def('fs-void', 'Footstep: void grid', step([
    tone({ hz: 440, mod: 3.01, index: 0.45, indexEnd: 0.05, d: 0.08, r: 0.06, gain: 0.05 }),
    tone({ hz: 660, d: 0.055, r: 0.05, gain: 0.018, delay: 0.012 }),
    noise({ hz: 2400, q: 0.5, d: 0.02, r: 0.02, gain: 0.01 }),
  ], [tone({ hz: 1320, d: 0.12, r: 0.1, gain: 0.005, delay: 0.06 })])),
  // wet ground in rain: a low slap of water over the step
  def('fs-wet', 'Footstep: wet', [
    noise({ hz: 1700, q: 0.6, d: 0.035, r: 0.02, gain: 0.06 }),
    noise({ hz: 620, to: 1250, q: 1.2, d: 0.055, r: 0.026, gain: 0.17, delay: 0.004 }),
  ]),
  // a foot in a puddle: a splash with a plip in it
  def('fs-puddle', 'Footstep: puddle', [
    noise({ hz: 480, to: 1400, q: 1.2, d: 0.09, r: 0.05, gain: 0.16 }),
    noise({ hz: 2100, q: 0.6, d: 0.06, r: 0.04, gain: 0.035, delay: 0.012 }),
    tone({ hz: 360, to: 720, d: 0.045, r: 0.022, gain: 0.03, delay: 0.02 }),
  ]),
];
const BY_ID = new Map(BUILTINS.map((d) => [d.id, d]));
// ⚠ IN THE CATALOGUE, OR NOBODY HEARS A STEP. patch() asks the catalogue first, and gets null for an id it hasn't got. These
// weren't joined to it until 2026-12-27, so in the game every step ever taken was silent, with the gate green: it ran with no
// catalogue. It loads the real one now.
globalThis.SFXCatalog?.addBank?.(BUILTINS, 'footsteps', 'Footsteps (on foot, by surface)');
// A patch as the dev panel has it (an override saved there wins; null when muted there), else the default.
export const patch = (id) => (globalThis.SFXCatalog?.get ? globalThis.SFXCatalog.get(id) : BY_ID.get(id)) ?? null;

// A take: the whole cue moved by one pitch factor, its level and envelope, inside `vary`, with its
// noise from another place. `intensity` 0..1.2: a sneak (0.3) is quiet and dull, a run (1.15)
// loud, bright and tight.
export function variant(d, seed, intensity = 1) {
  if (!d) return null;
  const r = rngFrom(seed), v = d.vary || STEP;
  const jit = (s) => 1 + (r() * 2 - 1) * s;
  const inten = Math.max(0, Math.min(1.2, intensity));
  const pf = jit(v.pitch), gf = jit(v.gain) * (0.1 + 0.9 * inten), ef = jit(v.env) * (1.15 - 0.2 * inten);
  const bright = 0.55 + 0.45 * inten;
  const nb = (seed * 2654435761) >>> 0;
  return { ...d, config: { ...d.config, layers: d.config.layers.map((L, n) => {
    const o = { ...L, gain: (L.gain ?? 0.1) * gf };
    if (o.freq) o.freq = L.freq * pf;
    if (L.pitchBend?.to) o.pitchBend = { ...L.pitchBend, to: L.pitchBend.to * pf };
    if (L.fm?.index != null) o.fm = { ...L.fm, index: L.fm.index * bright };
    if (L.filter?.freq) o.filter = { ...L.filter, freq: Math.min(16000, L.filter.freq * pf * bright), ...(L.filter.to ? { to: Math.min(16000, L.filter.to * pf * bright) } : {}) };
    if (L.adsr) o.adsr = { ...L.adsr, d: L.adsr.d * ef, r: L.adsr.r * ef };
    if (L.noiseMix > 0) o.noiseSeed = (nb + n * 7919) % 100003;
    return o;
  }) } };
}

// ── the ground underfoot ─────────────────────────────────────────────────────
// `c` is the map cell (plugins/flight/state.js's window cell), (lx, ly) where you stand on it in
// tiles from its centre, `laneHalf` the street lane's half width in tiles, `deck` true up on a
// footbridge. Generic: biomes and flags, never a place.
const BIOME = {
  park: 'grass', parkland: 'grass', forest: 'grass', marsh: 'grass', deadwood: 'dirt',
  badlands: 'dirt', scrub: 'dirt', redrock: 'dirt', ash: 'dirt', hardpan: 'dirt', alkali: 'dirt', plateau: 'dirt',
  basalt: 'dirt', sinter: 'dirt', ruins: 'dirt', oldcoldwater: 'dirt', dirt: 'dirt',
  asphalt: 'road', airport: 'road', pier: 'wood', docks: 'wood',
};
export function surfaceOf(c, lx = 0, ly = 0, { laneHalf = 0.12, deck = false } = {}) {
  if (deck) return 'grate';
  if (!c) return 'pave';
  if (c.ft === 'dust') return 'dirt';
  if (c.road && !c.bt && !c.mark) {
    const rd = String(c.rd || 'nesw'), ns = /[ns]/.test(rd), ew = /[ew]/.test(rd);
    const inLane = (ns && Math.abs(lx) < laneHalf) || (ew && Math.abs(ly) < laneHalf);
    if (inLane) return 'road';
    return c.sc ? 'chrome' : 'pave';   // the street kit's raised chrome walkways, else a plain pavement
  }
  if (c.bt) return 'pave';             // a building's own forecourt
  return BIOME[c.biome] || 'pave';
}
// Indoors: a room's `flags.floor` (sent as `ground` on room_view) to a step. Wood unless the room says otherwise.
const FLOOR = { boards: 'wood', concrete: 'pave', stone: 'pave', tile: 'pave', linoleum: 'pave', carpet: 'carpet', metal: 'chrome', dirt: 'dirt' };
export const floorSurface = (floor) => FLOOR[floor] || 'wood';
export const wetWeather = (wx) => /rain|storm|drizzle|shower|acid|sleet/.test(String(wx || '').toLowerCase());

// How much plays at each Sound Detail (client/shared/settings.js sfxDetail): nothing at off, the
// steps and the water at limited (the default) and full.
export const DETAIL = Object.freeze({ step: 'limited', wet: 'limited' });
export const tierAllows = (detail, what) => {
  const rank = { off: 0, limited: 1, full: 2 };
  return (rank[detail] ?? 1) >= (rank[DETAIL[what]] ?? 1);
};

// gait: metres a step, and how hard it lands
// HOW LOUD. Under the street, not over it: a walk is about -39 LUFS and a run 5 or 6 over that. It was 2.6 for a day and
// too much, and at 0.55 nobody heard a step at all (both 2026-12-27), so move it by a decibel or two, not by half.
export const GAIT = Object.freeze({
  sneak: { stride: 0.55, intensity: 0.3, gain: 1.25 },
  walk: { stride: 0.75, intensity: 0.7, gain: 1.9 },
  run: { stride: 1.15, intensity: 1.15, gain: 2.35 },
  // both feet at once, off a jump: no stride of its own (land)
  land: { stride: 1, intensity: 1.35, gain: 2.75 },
});
const FOOT_PAN = 0.12, FOOT_PITCH = 0.025;   // how far a foot sits off the middle, and its pitch off the other's
export const RUN_MS = 2.6;     // over this many metres a second you're running
const PUDDLE = 0.18;           // of wet steps on hard ground, how many find a puddle

// The stepper. `play(def, gain, opts)` sounds a take (AudioEngine.playSfx in the client). Call
// tick(dt, metres, ctx) every frame with the ground distance walked this frame and
// ctx = { surface, wet, crouched, detail }. Standing still (or a jump) resets the stride, so the
// first step after a stop lands at once.
export function createFootsteps({ play, seed = 1 } = {}) {
  let acc = 0, n = 0, still = 0, speed = 0;
  const log = [];
  function tick(dt, metres, ctx = {}) {
    if (!(dt > 0)) return null;
    if (!(metres > 0.0005) || metres > 3) { still += dt; if (still > 0.25) acc = 0; speed *= 0.5; return null; }
    still = 0;
    speed += (metres / dt - speed) * Math.min(1, dt * 8);
    const gait = ctx.crouched ? 'sneak' : speed > RUN_MS ? 'run' : 'walk', G = GAIT[gait];
    // a stopped walker's first step lands as soon as they move
    if (acc === 0) acc = G.stride;
    acc += metres;
    if (acc < G.stride) return null;
    acc -= G.stride;
    if (acc > G.stride) acc = 0;
    return fire(gait, ctx);
  }
  // `how`: { in: seconds from now, k: how hard against the gait's own, foot: 'L' | 'R' }. The two feet are a hair apart in
  // pitch and side, as two shoes are, so a walk has a left and a right to it.
  function fire(gait, ctx, how = null) {
    if (!tierAllows(ctx.detail, 'step')) return null;
    const G0 = GAIT[gait], k = how?.k ?? 1, G = k === 1 ? G0 : { ...G0, intensity: G0.intensity * (0.6 + 0.4 * k), gain: G0.gain * k }, s = (seed * 7919 + (++n) * 104729) >>> 0;
    const side = how?.foot === 'L' ? -1 : how?.foot === 'R' ? 1 : 0, at = how ? { at: how.in || 0, ...(side ? { pan: side * FOOT_PAN } : {}) } : undefined;
    const voice = (d, sd) => { const v = variant(d, sd, G.intensity); return side ? { ...v, config: { ...v.config, layers: v.config.layers.map((L) => (L.freq ? { ...L, freq: L.freq * (1 + side * FOOT_PITCH) } : L)) } } : v; };
    const surface = SURFACES.includes(ctx.surface) ? ctx.surface : 'pave';
    const out = { gait, surface, water: null, ...(how?.foot ? { foot: how.foot } : {}) };
    const d = patch(`fs-${surface}`);
    if (d) play(voice(d, s), G.gain, at);
    if (ctx.wet && tierAllows(ctx.detail, 'wet')) {
      const soft = surface === 'grass' || surface === 'dirt';
      const puddle = !soft && surface !== 'grate' && rngFrom(s ^ 0x9e37)() < PUDDLE;
      out.water = puddle ? 'puddle' : 'wet';
      const w = patch(puddle ? 'fs-puddle' : 'fs-wet');
      if (w) play(voice(w, s ^ 0x51ed), G.gain * (soft ? 0.6 : 1), at);
    }
    log.push(out);
    if (log.length > 64) log.shift();
    return out;
  }
  // A foot of the drawn body coming down (foot-gait.js): `gait` as GAIT has it, `how` as fire's.
  function step(gait, ctx = {}, how = {}) { acc = 0.0001; still = 0; return fire(gait, ctx, how); }
  // Coming down off a jump: one heavy step now, a second a moment after if both feet come down together (`two`), and the
  // stride starts again from here so a run's next step isn't on top of it.
  function land(ctx = {}, two = false) {
    acc = 0.0001; still = 0;
    const a = fire('land', ctx);
    if (two) fire('walk', ctx);
    return a;
  }
  return { tick, step, land, log, get speed() { return speed; } };
}
