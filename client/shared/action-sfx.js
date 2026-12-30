// THE ACTION BANK: gunfire, blasts, glass, doors and the rooms they happen in, for the Broadcast
// Studio's action films. Data in SIREN's layer schema (client/shared/audio-engine.js buildLayer).
//
// Every cue is a transient, a body and a tail (docs/reference/sfx-craft.md). They're on the TV bus,
// so the TV slider and a set's mute button reach them. It joins SFXCatalog when it loads, as
// deadball-sfx.js does; a page without the catalogue reads BUILTINS itself.
//
// LEVELS. `trim` is each cue's level, measured: the design's balance is in its layers, and `trim`
// scales the lot. A one-shot sits near the TV target of -19 LUFS (loudness-lib.mjs), the big ones up
// to 4 LU over it and the small ones as far under, and none peaks over -1.5 dBFS. A bed sits near
// -35, several LU under a spoken line. Change a layer and the trim wants measuring again:
//   node scripts/audio/sfx-lint.mjs --module client/shared/action-sfx.js --why
//
// THE BEDS run two ways. AudioEngine.loopSound holds one for as long as it's wanted. Fired as a
// one-shot, a bed plays for its period and fades; start it again every ACTION_LOOPS[id] seconds and
// the fades cross with no dip. A bed has no `vary`, which would move its length off its period.

// ── seeded, so a cue is the same cue on every machine ─────────────────────────
function rngFrom(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const idHash = (id) => [...id].reduce((h, c) => (Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0), 2166136261) % 1000003;

// ── layers ────────────────────────────────────────────────────────────────────
// `at` is seconds into the cue. The envelope is exponential (26 dB down after `d`) unless `lin`.
// ⚠ DRIVE NORMALISES: a driven layer comes out near full scale whatever its gain, so its level is
// `post`, a gain after the clipper (laid on in `finish`), and its `gain` is how hard it's pushed.
const env = (o, d) => ({ a: o.a ?? 0.0006, d, s: o.s ?? 0, r: o.r ?? Math.max(0.012, d * 0.5), ...(o.lin ? {} : { curve: 'exp' }) });
const KEEP = ['drive', 'driveType', 'post', 'pan', 'width', 'tremolo', 'vibrato', 'formants', 'mods', 'echo'];
const extras = (L, o) => { if (o.at) L.delay = +o.at.toFixed(4); for (const k of KEEP) if (o[k] != null) L[k] = o[k]; return L; };
const filterOf = (o, type) => ({ type: o.type || type, freq: o.cut ?? o.hz, q: o.q ?? 0.8, ...(o.sweepTo ? { to: o.sweepTo, time: o.sweep ?? o.d } : {}), ...(o.slope ? { slope: o.slope } : {}) });

// a band of noise at `hz`, sweeping to `sweepTo` over `sweep`
const noise = (o) => extras({ waveform: 'noise', noiseMix: 1, noise: o.colour || 'white', gain: o.gain ?? 0.3, adsr: env(o, o.d ?? 0.03), ...(o.formants ? {} : { filter: filterOf(o, 'bandpass') }) }, o);
// a note at `hz`, bending to `to` over `bend`; `fm` is [ratio, index, index at the end, over]; `cut` filters it
const tone = (o) => extras({
  waveform: o.wave || 'sine', freq: +o.hz.toFixed(2), gain: o.gain ?? 0.2, adsr: env(o, o.d ?? 0.1),
  ...(o.to ? { pitchBend: { to: +o.to.toFixed(2), time: o.bend ?? (o.d ?? 0.1) * 0.6 } } : {}),
  ...(o.fm ? { fm: { ratio: o.fm[0], index: o.fm[1], indexEnd: o.fm[2] ?? 0.1, time: o.fm[3] ?? (o.d ?? 0.1) * 0.6 } } : {}),
  ...(o.cut ? { filter: filterOf(o, 'lowpass') } : {}),
}, o);
// a struck thing ringing at its own partials, the high ones dying first
const RATIOS = { bar: [1, 2.76, 5.4, 8.93], glass: [1, 2.32, 4.25, 6.63], plate: [1, 1.59, 2.14, 2.65, 3.16, 3.5, 4.21], wood: [1, 2.57, 4.64] };
const struck = ({ at = 0, base, of = 'bar', d = 0.4, gain = 0.2, hard = 0.85, strike = 0.15, tilt = 0.7, pan }) => ({
  waveform: 'sine', gain, ...(at ? { delay: +at.toFixed(4) } : {}), ...(pan ? { pan } : {}), adsr: { a: 0.001, d: 0.01, s: 0, r: 0.08 }, _modal: true,
  modes: { hardness: hard, strike, partials: RATIOS[of].map((r, i) => ({ freq: +(base * r).toFixed(1), decay: +(d / Math.pow(1 + r, 0.55) * 1.46).toFixed(4), gain: +Math.pow(tilt, i).toFixed(3) })) },
});

// a body: a sine dropping onto its pitch, and the half of it a laptop plays
const thump = (o) => tone({ a: 0.0008, d: 0.2, bend: 0.035, ...o, hz: o.hz * (o.from ?? 3), to: o.hz });
const knock = ({ at = 0, hz, d = 0.07, gain = 0.3 }) => [
  tone({ at, wave: 'triangle', hz: hz * 1.6, to: hz, bend: 0.012, d, gain: gain * 0.7 }),
  noise({ at, hz: hz * 2.2, q: 1.8, d: d * 0.6, gain: gain * 0.5 }),
];
const click = (o) => noise({ a: 0.0003, hz: 3000, q: 1.6, d: 0.006, r: 0.012, ...o });
// the room answering: dark noise dying away, wider than what made it
const room = (o) => noise({ at: 0.012, type: 'lowpass', hz: 1800, q: 0.6, a: 0.004, colour: 'pink', width: 0.8, ...o });
// noise broken into grains: `density` of `rate` steps a second sound. Debris, splinters, sparks
const grains = ({ rate = 60, density = 0.3, ...o }) => noise({ width: 0.7, ...o, mods: [{ id: 'gr', type: 'rand', rate, density, to: [{ param: 'amp', amount: 1 }] }, ...(o.mods || [])] });
// a slow or a rough wander on one thing
const wander = (param, amount, rate, smooth = true) => ({ id: `w${param[0]}${rate}`, type: 'rand', rate, smooth, to: [{ param, amount }] });
// `n` pieces landing between two times, most of them early
const scatter = (seed, n, from, to, make, bunch = 1.6) => {
  const r = rngFrom(seed);
  return Array.from({ length: n }, (_, i) => make(from + (to - from) * Math.pow((i + r() * 0.8) / n, bunch), r, i));
};
const shard = (lo, hi, g, d = 0.3) => (at, r, i) => struck({ at, base: lo * Math.pow(hi / lo, r()), of: 'glass', d: d * (0.5 + r()), gain: g * (0.55 + r() * 0.6) * (1 - i * 0.03), hard: 0.97, strike: 0.2, tilt: 0.62, pan: +(r() * 1.4 - 0.7).toFixed(2) });

// ── cues ──────────────────────────────────────────────────────────────────────
// Seeds come from the cue's own id, so changing one cue never moves another's noise.
function finish(id, trim, layers) {
  const base = idHash(id), g4 = (v) => +v.toPrecision(4);
  return layers.flat(Infinity).map((l, k) => {
    const { post, _modal, ...o } = l;
    if (_modal) { delete o.waveform; o.noiseSeed = base + k * 7919; o.gain = g4(o.gain * trim); return o; }
    if (o.noiseMix) o.noiseSeed = base + k * 7919;
    if (o.mods) o.mods = o.mods.map((m, j) => (m.type === 'rand' ? { seed: base + k * 31 + j + 1, ...m } : m));
    if (post == null) o.gain = g4(o.gain * trim);
    else {
      const lv = post * trim;
      o.mods = [...(o.mods || []).map((m) => ({ ...m, to: m.to.map((c) => (c.param === 'amp' ? { ...c, amount: g4(c.amount * lv) } : c)) })),
        { id: 'lv', type: 'seq', rate: 0.05, steps: [g4(lv - 1)], to: [{ param: 'amp', amount: 1 }] }];
    }
    return o;
  });
}
// How far a play may wander (audio-engine.js varyConfig: cents, a fraction, cents, dB). What's heard
// again and again in a scene moves the most; a signal (a beep, a chime) doesn't move at all.
const HIT = { pitch: 80, time: 0.08, filter: 180, gain: 1 };
const THING = { pitch: 45, time: 0.05, filter: 110, gain: 0.8 };
const shot = (id, name, priority, trim, duration, vary, layers) => ({ id, name: `Action: ${name}`, group: 'action', category: 'tv', priority, config: { duration, layers: finish(id, trim, layers), ...(vary ? { vary } : {}) } });

// A bed's layers all fade in and out over `fade`. The next one starts 0.42 of a fade before this one
// lets go, where two straight ramps of unlike sound add up to a level within a decibel.
export const ACTION_LOOPS = {};
const bed = (id, name, trim, period, fade, layers, sparkle) => {
  ACTION_LOOPS[id] = period;
  const held = layers.flat(Infinity).map((l) => (l._modal ? l : { ...l, adsr: { a: fade, d: 0.1, s: 1, r: fade } }));
  return { id, name: `Action bed: ${name}`, group: 'action', category: 'tv', priority: 3, loop: true,
    config: { duration: +(period - 0.58 * fade - 0.1).toFixed(3), layers: finish(id, trim, held), ...(sparkle ? { sparkle: sparkle.map((s, i) => ({ ...s, layers: finish(`${id}:${i}`, trim, s.layers) })) } : {}) } };
};

// ═══ GUNS ═════════════════════════════════════════════════════════════════════
// A round is the blast (noise clipped hard, gone in tens of ms), a snap over it, a bark in the
// middle, a drop under it, the action cycling, the walls answering one at a time, then the room.
const walls = (g, hz, times) => times.map((at, i) => noise({ at, type: 'lowpass', hz: hz * (1 - i * 0.16), q: 0.6, colour: 'pink', d: 0.05 + i * 0.012, gain: g * (1 - i * 0.2), pan: i % 2 ? 0.6 : -0.6 }));
const rifleRound = (at, k, j) => [
  noise({ at, hz: 3600 * j, q: 0.5, d: 0.034, gain: 0.5, drive: 0.5, post: 0.5 * k }),
  noise({ at, type: 'highpass', hz: 6200, q: 0.6, d: 0.011, gain: 0.22 * k }),
  noise({ at, hz: 900 * j, q: 0.7, colour: 'pink', d: 0.07, gain: 0.5, drive: 0.3, post: 0.34 * k }),
  thump({ at, hz: 82 * j, from: 4, bend: 0.018, d: 0.14, gain: 0.36 * k }),
];

const GUNS = [
  shot('action_pistol', 'pistol, indoors', 7, 0.646, 0.12, HIT, [
    noise({ hz: 2300, q: 0.45, d: 0.045, gain: 0.55, drive: 0.6, post: 0.52 }),
    noise({ type: 'highpass', hz: 5600, q: 0.6, d: 0.01, gain: 0.2 }),
    noise({ hz: 620, q: 0.7, colour: 'pink', d: 0.11, gain: 0.55, drive: 0.35, post: 0.42 }),
    thump({ hz: 74, from: 4.2, bend: 0.024, d: 0.24, gain: 0.46 }),
    walls(0.3, 2600, [0.021, 0.038, 0.061, 0.092]),
    struck({ at: 0.052, base: 1650, d: 0.09, gain: 0.05, hard: 0.95, strike: 0.5 }),
    room({ hz: 2300, sweepTo: 480, sweep: 0.8, d: 0.9, gain: 0.52 }),
    room({ at: 0.03, type: 'bandpass', hz: 520, q: 0.7, d: 0.65, gain: 0.46 }),
    // the case, landing after the noise of it has gone
    struck({ at: 0.46, base: 3350, d: 0.12, gain: 0.022, hard: 0.98, strike: 0.2, pan: 0.5 }), struck({ at: 0.55, base: 3510, d: 0.09, gain: 0.013, hard: 0.98, strike: 0.2, pan: 0.55 }),
  ]),
  shot('action_rifle', 'rifle, one round', 7, 0.684, 0.1, HIT, [
    rifleRound(0, 1, 1),
    // the round itself, faster than its own sound: a second, thinner crack
    noise({ at: 0.009, type: 'highpass', hz: 3800, q: 0.9, d: 0.022, gain: 0.26 }),
    walls(0.26, 3600, [0.026, 0.057, 0.104]),
    struck({ at: 0.045, base: 1150, d: 0.12, gain: 0.05, hard: 0.95, strike: 0.5 }),
    room({ hz: 3400, sweepTo: 650, sweep: 0.7, d: 0.75, gain: 0.44 }),
    room({ at: 0.13, type: 'bandpass', hz: 900, q: 0.6, a: 0.02, d: 0.55, gain: 0.42 }),
  ]),
  shot('action_burst', 'rifle, four rounds', 8, 0.776, 0.12, HIT, [
    [[0, 1, 1], [0.118, 0.9, 0.95], [0.241, 0.96, 1.04], [0.357, 0.92, 0.98]].map((r) => rifleRound(...r)),
    [0.05, 0.168, 0.291, 0.407].map((at, i) => struck({ at, base: 1080 + i * 45, d: 0.07, gain: 0.04, hard: 0.95, strike: 0.5 })),
    room({ hz: 2600, a: 0.05, d: 0.5, gain: 0.2 }),
    room({ at: 0.37, hz: 3000, sweepTo: 600, sweep: 0.8, d: 0.8, gain: 0.28 }),
  ]),
  shot('action_empty', 'empty chamber', 6, 1.83, 0.02, THING, [
    // the hammer on nothing, its spring, and the trigger coming back
    click({ hz: 3400, d: 0.006, gain: 0.3 }), noise({ hz: 1700, q: 1.3, d: 0.026, gain: 0.5, drive: 0.5, post: 0.42 }),
    knock({ hz: 520, d: 0.045, gain: 0.34 }),
    struck({ at: 0.001, base: 2450, d: 0.14, gain: 0.1, hard: 0.98, strike: 0 }),
    click({ at: 0.085, hz: 2500, q: 2, d: 0.005, gain: 0.16 }), struck({ at: 0.086, base: 3100, d: 0.05, gain: 0.03, strike: 0 }),
  ]),
  shot('action_reload', 'magazine and slide', 6, 1.32, 0.06, THING, [
    // out: the catch, the magazine dragging clear
    click({ hz: 2600, q: 2, d: 0.008, gain: 0.35 }), knock({ hz: 430, d: 0.03, gain: 0.18 }),
    noise({ at: 0.02, hz: 1700, q: 2.2, sweepTo: 2900, sweep: 0.12, a: 0.04, d: 0.09, gain: 0.16 }),
    // in: up the well, home, and the heel of a hand behind it
    noise({ at: 0.36, hz: 2800, q: 2, sweepTo: 1600, sweep: 0.09, a: 0.05, d: 0.05, gain: 0.16 }),
    noise({ at: 0.46, hz: 1700, q: 1, d: 0.026, gain: 0.5, drive: 0.45, post: 0.42 }), knock({ at: 0.46, hz: 290, d: 0.07, gain: 0.42 }), struck({ at: 0.461, base: 1320, d: 0.09, gain: 0.08, strike: 0.3 }),
    // the slide: back, and slammed forward
    noise({ at: 0.74, hz: 2100, q: 2.6, sweepTo: 3600, sweep: 0.07, a: 0.03, d: 0.05, gain: 0.24 }), click({ at: 0.81, hz: 2300, q: 1.6, d: 0.01, gain: 0.35 }),
    noise({ at: 0.9, hz: 2500, q: 0.8, d: 0.03, gain: 0.5, drive: 0.5, post: 0.42 }), knock({ at: 0.9, hz: 250, d: 0.085, gain: 0.42 }), struck({ at: 0.901, base: 1780, d: 0.2, gain: 0.13, hard: 0.95, strike: 0.4 }),
    room({ at: 0.905, hz: 2600, d: 0.25, gain: 0.18 }),
  ]),
  shot('action_ricochet', 'ricochet', 6, 1.09, 0.08, { pitch: 220, time: 0.12, filter: 200, gain: 1.2 }, [
    // the strike, then the round tumbling away: a whine that falls and flutters as it turns over
    click({ hz: 3800, q: 0.8, d: 0.012, gain: 0.55 }), struck({ base: 1420, d: 0.22, gain: 0.2, hard: 0.98, strike: 0.4 }), knock({ hz: 380, d: 0.04, gain: 0.3 }),
    tone({ at: 0.012, wave: 'triangle', hz: 2950, to: 980, bend: 0.85, a: 0.012, d: 0.62, gain: 0.2, fm: [2.41, 0.7, 0.2, 0.6], vibrato: { rate: 31, depth: 55 }, tremolo: { rate: 31, depth: 0.45 } }),
    noise({ at: 0.012, hz: 3300, q: 7, sweepTo: 1100, sweep: 0.85, a: 0.012, d: 0.6, gain: 0.5, tremolo: { rate: 31, depth: 0.5 } }),
    room({ hz: 3400, d: 0.4, gain: 0.08 }),
    scatter(31, 3, 0.05, 0.3, (at, r) => click({ at, hz: 1800 + r() * 1500, gain: 0.09 })),
  ]),
];

// ═══ BODIES ═══════════════════════════════════════════════════════════════════
const BODIES = [
  shot('action_bodyhit', 'round into a coat', 6, 0.861, 0.03, HIT, [
    // cloth, then what's under it: nothing bright, nothing that rings
    noise({ hz: 1150, q: 0.7, d: 0.028, gain: 0.34 }),
    noise({ type: 'lowpass', hz: 720, q: 0.8, colour: 'pink', d: 0.075, gain: 0.6, drive: 0.3, post: 0.62 }),
    thump({ hz: 78, from: 2.4, bend: 0.025, d: 0.14, gain: 0.42 }), knock({ hz: 210, d: 0.08, gain: 0.35 }),
    noise({ at: 0.012, hz: 640, q: 3, sweepTo: 290, sweep: 0.07, a: 0.004, d: 0.08, gain: 0.4 }),
    noise({ at: 0.03, hz: 1900, q: 0.8, colour: 'pink', a: 0.012, d: 0.08, gain: 0.09 }),
  ]),
  shot('action_punch', 'punch to the face', 7, 0.832, 0.05, HIT, [
    // a film punch: the arm coming, a slap, a crack a few ms behind it, and weight
    noise({ hz: 480, q: 1.2, colour: 'pink', sweepTo: 1500, sweep: 0.06, a: 0.045, d: 0.03, gain: 0.2 }),
    noise({ at: 0.055, hz: 1250, q: 0.8, d: 0.045, gain: 0.55, drive: 0.5, post: 0.5 }),
    noise({ at: 0.063, hz: 2700, q: 1, d: 0.02, gain: 0.42 }), grains({ at: 0.06, hz: 1800, q: 1.2, rate: 190, density: 0.5, d: 0.05, gain: 0.25 }),
    thump({ at: 0.055, hz: 62, from: 3, bend: 0.03, d: 0.26, gain: 0.44 }), knock({ at: 0.055, hz: 235, d: 0.13, gain: 0.42 }),
    noise({ at: 0.056, type: 'lowpass', hz: 950, q: 0.8, colour: 'pink', d: 0.2, gain: 0.5, drive: 0.3, post: 0.42 }),
    room({ at: 0.07, hz: 1500, d: 0.35, gain: 0.3 }),
  ]),
  shot('action_bodyfall', 'body on a hard floor', 6, 0.859, 0.08, THING, [
    // the knees, the weight of it, then an arm
    noise({ hz: 900, q: 0.7, colour: 'pink', a: 0.03, d: 0.08, gain: 0.14 }),
    thump({ at: 0.05, hz: 92, from: 2.2, d: 0.1, gain: 0.3 }), knock({ at: 0.05, hz: 270, d: 0.045, gain: 0.28 }),
    noise({ at: 0.19, type: 'lowpass', hz: 1100, q: 0.7, d: 0.07, gain: 0.5, drive: 0.35, post: 0.5 }),
    thump({ at: 0.19, hz: 54, from: 2.8, bend: 0.045, d: 0.32, gain: 0.62 }), knock({ at: 0.19, hz: 165, d: 0.1, gain: 0.5 }), knock({ at: 0.205, hz: 330, d: 0.05, gain: 0.25 }),
    knock({ at: 0.35, hz: 300, d: 0.05, gain: 0.3 }), click({ at: 0.35, hz: 1700, d: 0.012, gain: 0.2 }), thump({ at: 0.35, hz: 105, d: 0.07, gain: 0.16 }),
    noise({ at: 0.2, hz: 1500, q: 0.7, colour: 'pink', a: 0.03, d: 0.26, gain: 0.12 }),
    room({ at: 0.2, hz: 1100, d: 0.5, gain: 0.16 }),
  ]),
];

// ═══ GLASS ════════════════════════════════════════════════════════════════════
const GLASS = [
  shot('action_glass', 'a plate window going', 8, 0.656, 0.12, HIT, [
    // the blow, the pane letting go all at once, then sheets and splinters coming down for a second and a half
    noise({ type: 'highpass', hz: 2600, q: 0.7, d: 0.03, gain: 0.5, drive: 0.4, post: 0.36 }), thump({ hz: 96, from: 2.6, d: 0.16, gain: 0.42 }), knock({ hz: 340, d: 0.08, gain: 0.42 }),
    grains({ at: 0.012, type: 'highpass', hz: 3200, q: 0.7, rate: 170, density: 0.5, d: 0.5, gain: 0.26 }),
    grains({ at: 0.03, hz: 5200, q: 0.9, rate: 80, density: 0.3, a: 0.02, d: 1.5, gain: 0.26 }),
    grains({ at: 0.16, hz: 2300, q: 1.1, rate: 42, density: 0.3, a: 0.02, d: 1.2, gain: 0.28 }),
    scatter(211, 9, 0.004, 0.55, shard(1350, 3600, 0.11, 0.45)),
    scatter(223, 11, 0.45, 1.9, shard(2300, 5200, 0.1, 0.26), 1.15),
    // three pieces big enough to hit the floor
    [[0.27, 820, 0.2], [0.44, 1040, 0.16], [0.71, 930, 0.1]].map(([at, base, g]) => [struck({ at, base, of: 'glass', d: 0.32, gain: g, hard: 0.95, strike: 0.4 }), knock({ at, hz: 420, d: 0.04, gain: g * 0.9 }), click({ at, hz: 4200, q: 0.9, d: 0.018, gain: g * 1.1 })]),
    room({ at: 0.02, hz: 5200, d: 0.6, gain: 0.1 }),
  ]),
  shot('action_glass_small', 'a bottle', 6, 0.969, 0.08, HIT, [
    knock({ hz: 560, d: 0.035, gain: 0.36 }), noise({ type: 'highpass', hz: 3000, q: 0.8, d: 0.03, gain: 0.5, drive: 0.35, post: 0.26 }),
    struck({ base: 1980, of: 'glass', d: 0.24, gain: 0.17, hard: 0.97, strike: 0.2 }), struck({ at: 0.006, base: 2870, of: 'glass', d: 0.2, gain: 0.12, hard: 0.97, strike: 0.1 }),
    grains({ at: 0.006, hz: 5000, q: 0.8, rate: 150, density: 0.4, d: 0.22, gain: 0.3 }),
    scatter(97, 7, 0.05, 0.62, shard(2500, 5200, 0.11, 0.17)),
    room({ hz: 4500, d: 0.25, gain: 0.06 }),
  ]),
];

// ═══ BLASTS ═══════════════════════════════════════════════════════════════════
const BLASTS = [
  shot('action_blast', 'explosion, close', 9, 0.562, 0.5, { pitch: 50, time: 0.05, filter: 120, gain: 0.8 }, [
    noise({ hz: 1900, q: 0.4, d: 0.075, gain: 0.6, drive: 0.7, post: 0.44 }), noise({ type: 'highpass', hz: 5200, q: 0.6, d: 0.014, gain: 0.28 }),
    // the body: a drop you feel, a clipped roar over it that closes as the fireball does
    thump({ hz: 33, from: 4, bend: 0.12, d: 0.85, gain: 0.6 }),
    noise({ hz: 460, q: 0.5, colour: 'pink', sweepTo: 170, sweep: 0.9, a: 0.004, d: 0.75, gain: 0.7, drive: 0.4, post: 0.5 }),
    noise({ type: 'lowpass', hz: 1500, sweepTo: 260, sweep: 0.7, colour: 'pink', a: 0.008, d: 0.6, gain: 0.42 }),
    knock({ hz: 150, d: 0.18, gain: 0.35 }),
    // rolling on
    noise({ at: 0.1, type: 'lowpass', hz: 210, q: 0.7, colour: 'brown', a: 0.12, d: 2.1, r: 0.6, gain: 0.55, width: 0.8, mods: [wander('amp', 0.5, 7)] }),
    room({ at: 0.09, hz: 900, sweepTo: 300, sweep: 1.5, a: 0.05, d: 1.5, gain: 0.24 }),
    // and what it threw up coming back down
    grains({ at: 0.35, hz: 1700, q: 0.8, rate: 48, density: 0.28, a: 0.1, d: 1.7, gain: 0.2 }),
    grains({ at: 0.5, hz: 3600, q: 0.9, rate: 75, density: 0.2, a: 0.2, d: 1.5, gain: 0.14 }),
    scatter(409, 7, 0.55, 2.35, (at, r, i) => [knock({ at, hz: 190 + r() * 260, d: 0.05, gain: 0.2 * (1 - i * 0.09) }), click({ at, hz: 1300 + r() * 1400, d: 0.014, gain: 0.15 * (1 - i * 0.09), pan: +(r() * 1.2 - 0.6).toFixed(2) })], 1.1),
    struck({ at: 1.18, base: 640, of: 'plate', d: 0.4, gain: 0.05, pan: -0.5 }), struck({ at: 1.74, base: 910, d: 0.3, gain: 0.035, pan: 0.4 }),
  ]),
  shot('action_blast_far', 'explosion, from outside', 7, 0.636, 0.4, { pitch: 50, time: 0.05, filter: 120, gain: 0.8 }, [
    // no crack left in it: the thud through the walls, the street rolling it round, the windows answering
    thump({ hz: 41, from: 1.9, bend: 0.1, a: 0.012, d: 0.65, gain: 0.36 }),
    noise({ hz: 330, q: 0.6, colour: 'pink', a: 0.02, d: 0.55, gain: 0.5, drive: 0.15, post: 0.55 }), noise({ type: 'lowpass', hz: 240, q: 0.7, colour: 'brown', a: 0.03, d: 1.1, gain: 0.42 }),
    knock({ at: 0.006, hz: 175, d: 0.16, gain: 0.35 }),
    noise({ at: 0.3, hz: 310, q: 0.6, colour: 'pink', a: 0.09, d: 0.8, gain: 0.5, width: 0.9 }), noise({ at: 0.85, hz: 260, q: 0.6, colour: 'pink', a: 0.2, d: 1.2, gain: 0.34, width: 0.9 }),
    grains({ at: 0.07, hz: 1250, q: 3, rate: 36, density: 0.6, a: 0.02, d: 0.42, gain: 0.32 }), struck({ at: 0.09, base: 690, of: 'glass', d: 0.25, gain: 0.035, hard: 0.7 }),
    grains({ at: 0.75, hz: 2300, q: 1, rate: 40, density: 0.2, a: 0.1, d: 0.85, gain: 0.06 }),
  ]),
  shot('action_rocket', 'rocket launch', 8, 0.786, 0.05, THING, [
    noise({ hz: 1500, q: 0.6, d: 0.04, gain: 0.5, drive: 0.5, post: 0.34 }), thump({ hz: 70, from: 3, d: 0.16, gain: 0.4 }), knock({ hz: 260, d: 0.06, gain: 0.3 }),
    // the motor: opening up as it leaves the tube, closing as it goes
    noise({ at: 0.015, hz: 620, q: 0.6, a: 0.05, d: 0.62, gain: 0.5, drive: 0.25, post: 0.42, tremolo: { rate: 47, depth: 0.22 }, mods: [{ id: 'up', type: 'env', a: 0.16, d: 0.5, s: 0, r: 0.1, to: [{ param: 'filter.cutoff', amount: 2000 }] }] }),
    noise({ at: 0.02, type: 'highpass', hz: 3600, q: 0.6, a: 0.07, d: 0.42, gain: 0.2 }),
    noise({ at: 0.01, type: 'lowpass', hz: 420, colour: 'pink', a: 0.04, d: 0.6, gain: 0.4 }),
    tone({ at: 0.02, wave: 'sawtooth', hz: 175, to: 88, bend: 0.7, a: 0.05, d: 0.55, gain: 0.1, cut: 1300, q: 1.4, mods: [wander('pitch', 160, 40)] }),
  ]),
];

// ═══ POWER ════════════════════════════════════════════════════════════════════
const breaker = (at, k, base = 295) => [struck({ at, base, d: 0.24, gain: 0.24 * k, hard: 0.8, strike: 0.4 }), thump({ at, hz: 66, d: 0.14, gain: 0.42 * k }), knock({ at, hz: 240, d: 0.06, gain: 0.4 * k }), click({ at, hz: 2300, q: 1.1, d: 0.014, gain: 0.35 * k })];
const spit = (at, hz, d, g) => tone({ at, wave: 'square', hz, d, r: 0.02, gain: g, fm: [2.37, 5, 2, d], type: 'highpass', cut: 420, q: 0.7, mods: [wander('pitch', 420, 140, false)] });
const POWER = [
  shot('action_sparks', 'electrical spit', 5, 0.647, 0.04, HIT, [
    click({ hz: 3400, q: 0.8, d: 0.008, gain: 0.5 }), spit(0, 560, 0.08, 0.16), spit(0.13, 720, 0.05, 0.12), spit(0.215, 480, 0.09, 0.13),
    tone({ wave: 'sawtooth', hz: 120, d: 0.3, gain: 0.3, type: 'bandpass', cut: 1700, q: 1.2, mods: [wander('amp', 0.7, 60, false)] }),
    grains({ type: 'highpass', hz: 4200, q: 0.7, rate: 130, density: 0.36, d: 0.4, gain: 0.34 }),
    knock({ hz: 230, d: 0.05, gain: 0.25 }),
    scatter(53, 6, 0.24, 0.62, (at, r) => click({ at, hz: 3800 + r() * 2600, q: 2, gain: 0.13, pan: +(r() - 0.5).toFixed(2) })),
  ]),
  shot('action_powerdown', 'the power dying', 6, 0.572, 0.06, null, [
    // the main breaker, everything that hummed running down, and two more boards letting go further off
    breaker(0, 1),
    tone({ wave: 'sawtooth', hz: 120, to: 21, bend: 2.1, lin: true, a: 0.01, d: 1.5, gain: 0.34, cut: 1500, sweepTo: 170, sweep: 1.7, q: 1.6 }),
    tone({ wave: 'triangle', hz: 242, to: 40, bend: 2, lin: true, a: 0.01, d: 1.35, gain: 0.2 }),
    tone({ hz: 1460, to: 95, bend: 1.7, lin: true, a: 0.01, d: 1.25, gain: 0.06, fm: [2.01, 0.8, 0.2, 1] }),
    noise({ type: 'lowpass', hz: 2600, sweepTo: 190, sweep: 1.6, q: 0.7, colour: 'pink', lin: true, a: 0.01, d: 1.4, gain: 0.26, width: 0.7 }),
    breaker(0.41, 0.36, 250), breaker(0.86, 0.22, 220),
    click({ at: 1.5, hz: 2100, q: 2, d: 0.007, gain: 0.12 }), struck({ at: 1.501, base: 1900, d: 0.1, gain: 0.025 }),
  ]),
  shot('action_powerup', 'the power coming back', 6, 0.633, 0.3, null, [
    breaker(0, 1), spit(0.012, 520, 0.07, 0.1),
    tone({ at: 0.03, wave: 'sawtooth', hz: 27, to: 120, bend: 1, lin: true, a: 0.7, d: 0.25, s: 0.45, r: 0.45, gain: 0.3, cut: 220, sweepTo: 1300, sweep: 1.1, q: 1.4 }),
    tone({ at: 0.03, wave: 'triangle', hz: 55, to: 241, bend: 1, lin: true, a: 0.65, d: 0.3, s: 0.4, r: 0.45, gain: 0.17 }),
    tone({ at: 0.05, hz: 110, to: 1470, bend: 1.4, lin: true, a: 0.6, d: 0.4, s: 0.2, r: 0.4, gain: 0.055, fm: [2.01, 0.3, 0.8, 1] }),
    noise({ at: 0.05, type: 'lowpass', hz: 240, sweepTo: 2300, sweep: 1.2, q: 0.7, colour: 'pink', lin: true, a: 0.7, d: 0.3, s: 0.4, r: 0.45, gain: 0.22, width: 0.7 }),
    // the tubes catching, one after another
    [[0.42, 3150], [0.5, 3150], [0.69, 2700], [0.93, 3480]].map(([at, base], i) => [struck({ at, base, of: 'glass', d: 0.12, gain: 0.07, pan: i % 2 ? 0.45 : -0.45 }), tone({ at, wave: 'sawtooth', hz: 120, d: 0.06, gain: 0.16, type: 'bandpass', cut: 1900, q: 1.3 })]),
  ]),
];

// ═══ DOORS, METAL AND ROPE ════════════════════════════════════════════════════
const clunk = (at, k, base) => [struck({ at, base, of: 'plate', d: 1.1, gain: 0.16 * k, hard: 0.72, strike: 0.2 }), thump({ at, hz: 48, from: 2.6, d: 0.34, gain: 0.42 * k }), knock({ at, hz: 195, d: 0.12, gain: 0.4 * k }), noise({ at, hz: 1050, q: 0.7, d: 0.05, gain: 0.5, drive: 0.35, post: 0.34 * k })];
const chime = (at, hz, g) => [tone({ at, hz, a: 0.002, d: 0.95, gain: g, fm: [3.5, 0.9, 0.05, 0.4] }), tone({ at, hz: hz * 2.76, a: 0.001, d: 0.32, gain: g * 0.22 }), tone({ at, hz: hz * 1.003, a: 0.004, d: 0.8, gain: g * 0.4 }), click({ at, hz: 3600, d: 0.004, gain: g * 0.35 })];
const THINGS = [
  shot('action_doorkick', 'a door kicked in', 7, 0.861, 0.06, HIT, [
    // the boot, the frame splitting, the latch, then the leaf hitting the wall behind it
    noise({ hz: 760, q: 0.6, d: 0.05, gain: 0.55, drive: 0.4, post: 0.46 }), thump({ hz: 76, d: 0.2, gain: 0.42 }), knock({ hz: 185, d: 0.12, gain: 0.4 }),
    struck({ base: 235, of: 'wood', d: 0.2, gain: 0.2, hard: 0.7 }),
    grains({ at: 0.01, hz: 2300, q: 0.8, rate: 125, density: 0.5, d: 0.15, gain: 0.4 }), struck({ at: 0.016, base: 1240, d: 0.17, gain: 0.12, hard: 0.95, strike: 0.4 }),
    noise({ at: 0.05, hz: 420, q: 1, colour: 'pink', a: 0.08, d: 0.08, gain: 0.2 }),
    noise({ at: 0.235, hz: 900, q: 0.6, d: 0.035, gain: 0.45 }), thump({ at: 0.235, hz: 88, from: 2.4, d: 0.13, gain: 0.36 }), knock({ at: 0.235, hz: 255, d: 0.07, gain: 0.36 }),
    scatter(71, 5, 0.29, 0.66, (at, r, i) => click({ at, hz: 1400 + r() * 1800, q: 1.8, d: 0.01, gain: 0.13 * (1 - i * 0.13) })),
    room({ at: 0.03, hz: 1700, d: 0.6, gain: 0.34 }),
  ]),
  shot('action_vault', 'a vault door', 7, 0.813, 0.12, null, [
    clunk(0, 0.8, 152),
    // the wheel: a pawl over its teeth, slowing
    [0.2, 0.262, 0.326, 0.394, 0.467, 0.546, 0.634, 0.735].map((at, i) => [click({ at, hz: 2300 + (i % 3) * 180, q: 2.4, d: 0.009, gain: 0.3 }), struck({ at, base: 720 + (i % 2) * 60, d: 0.07, gain: 0.05, strike: 0 })]),
    // the bolts drawing, and the seal letting the air in
    clunk(0.9, 0.7, 208), clunk(1.03, 0.62, 181), noise({ at: 1.08, type: 'highpass', hz: 3200, q: 0.6, colour: 'pink', a: 0.03, d: 0.5, gain: 0.2, width: 0.6 }),
    // tons of it on its hinges
    tone({ at: 1.16, wave: 'sawtooth', hz: 61, to: 50, bend: 1.3, lin: true, a: 0.3, d: 1, gain: 0.55, formants: [{ freq: 210, q: 5, gain: 1 }, { freq: 540, q: 7, gain: 0.8 }, { freq: 1130, q: 9, gain: 0.45 }], tremolo: { rate: 13, depth: 0.3 }, mods: [wander('pitch', 170, 8)] }),
    tone({ at: 1.3, wave: 'triangle', hz: 322, to: 236, bend: 1.1, lin: true, a: 0.25, d: 0.8, gain: 0.05, fm: [1.41, 2, 1.2, 1], mods: [wander('pitch', 120, 11), wander('amp', 0.6, 9)] }),
    noise({ at: 1.16, type: 'lowpass', hz: 340, colour: 'brown', lin: true, a: 0.35, d: 1, gain: 0.3 }),
    clunk(2.42, 1, 101), room({ at: 2.44, hz: 1100, sweepTo: 320, sweep: 0.7, d: 0.7, gain: 0.42 }),
  ]),
  shot('action_lift', 'a lift arriving', 5, 0.714, 0.1, null, [
    // the motor running down, the brake, and the bell
    tone({ wave: 'sawtooth', hz: 104, to: 43, bend: 1.3, lin: true, a: 0.12, d: 0.95, gain: 0.26, cut: 640, sweepTo: 260, sweep: 1, q: 1.4 }),
    tone({ wave: 'triangle', hz: 311, to: 131, bend: 1.3, lin: true, a: 0.12, d: 0.9, gain: 0.07, vibrato: { rate: 9, depth: 14 } }),
    noise({ type: 'lowpass', hz: 1100, sweepTo: 320, sweep: 1, colour: 'pink', lin: true, a: 0.12, d: 0.9, gain: 0.16, width: 0.6 }),
    thump({ at: 0.98, hz: 64, from: 2, d: 0.14, gain: 0.3 }), knock({ at: 0.98, hz: 220, d: 0.06, gain: 0.26 }), click({ at: 0.985, hz: 1900, d: 0.01, gain: 0.16 }),
    chime(1.14, 659.3, 0.24), chime(1.5, 523.3, 0.26),
  ]),
  shot('action_duct', 'a knee on ducting', 5, 1.02, 0.06, HIT, [
    // the knee, the sheet bowing under it, and popping back
    noise({ type: 'lowpass', hz: 620, colour: 'pink', d: 0.04, gain: 0.4 }), knock({ hz: 245, d: 0.06, gain: 0.35 }),
    tone({ hz: 178, to: 118, bend: 0.12, a: 0.001, d: 0.34, gain: 0.32, fm: [1.41, 2.6, 0.3, 0.25] }),
    struck({ base: 112, of: 'plate', d: 1, gain: 0.17, hard: 0.6 }), struck({ at: 0.002, base: 405, of: 'plate', d: 0.5, gain: 0.08, hard: 0.8 }),
    tone({ at: 0.125, hz: 131, to: 203, bend: 0.04, a: 0.001, d: 0.14, gain: 0.2, fm: [2.31, 1.8, 0.2, 0.08] }), click({ at: 0.125, hz: 1300, q: 1.2, d: 0.013, gain: 0.26 }),
    grains({ at: 0.02, hz: 860, q: 2.4, rate: 58, density: 0.5, d: 0.26, gain: 0.16 }),
    room({ type: 'bandpass', hz: 520, q: 1.6, d: 0.55, gain: 0.14 }),
  ]),
  shot('action_cable', 'a rope snapping taut', 6, 0.977, 0.05, HIT, [
    // the slack running out, the snap, the line singing with a weight on it, and one bounce
    noise({ hz: 700, q: 1.2, sweepTo: 2600, sweep: 0.07, a: 0.06, d: 0.02, gain: 0.18 }),
    noise({ at: 0.07, type: 'highpass', hz: 2600, q: 0.7, d: 0.014, gain: 0.5 }), noise({ at: 0.07, hz: 1300, q: 0.8, d: 0.04, gain: 0.42 }),
    tone({ at: 0.07, wave: 'sawtooth', hz: 71, to: 104, bend: 0.06, a: 0.001, d: 0.5, gain: 0.36, cut: 2400, sweepTo: 340, sweep: 0.3, q: 2.2, vibrato: { rate: 14, depth: 26 } }),
    thump({ at: 0.07, hz: 62, d: 0.2, gain: 0.42 }), knock({ at: 0.07, hz: 215, d: 0.08, gain: 0.35 }), struck({ at: 0.074, base: 1560, d: 0.2, gain: 0.09, strike: 0.3 }),
    grains({ at: 0.1, hz: 980, q: 2, rate: 44, density: 0.45, a: 0.02, d: 0.42, gain: 0.26 }),
    tone({ at: 0.31, wave: 'sawtooth', hz: 88, to: 101, bend: 0.05, a: 0.004, d: 0.26, gain: 0.16, cut: 1300, sweepTo: 300, sweep: 0.2, q: 2 }), knock({ at: 0.31, hz: 190, d: 0.05, gain: 0.14 }),
    room({ at: 0.08, hz: 2000, d: 0.35, gain: 0.08 }),
  ]),
  shot('action_tape', 'duct tape off the roll', 5, 0.507, 0.02, THING, [
    // glue letting go a strip at a time: noise torn fast enough to be a note, rising as it's pulled
    click({ hz: 2400, q: 1, d: 0.01, gain: 0.35 }),
    noise({ hz: 1350, q: 0.8, sweepTo: 2900, sweep: 0.42, lin: true, a: 0.014, d: 0.4, s: 0.7, r: 0.03, gain: 0.4, mods: [wander('amp', 0.75, 105, false)] }),
    noise({ type: 'highpass', hz: 4300, q: 0.6, lin: true, a: 0.02, d: 0.4, s: 0.8, r: 0.03, gain: 0.2, mods: [wander('amp', 0.8, 165, false)] }),
    noise({ colour: 'pink', formants: [{ freq: 520, q: 4, gain: 1 }, { freq: 1180, q: 5, gain: 0.7 }], lin: true, a: 0.014, d: 0.4, s: 0.6, r: 0.03, gain: 0.55, mods: [wander('amp', 0.75, 82, false)] }),
    noise({ at: 0.45, hz: 2600, q: 0.8, d: 0.016, gain: 0.55 }), knock({ at: 0.45, hz: 420, d: 0.03, gain: 0.25 }), room({ at: 0.455, hz: 3600, d: 0.12, gain: 0.07 }),
  ]),
  shot('action_beep', 'detonator', 6, 0.769, 0.03, null, [
    // a piezo in a plastic box: the edge, the note, and the case it's screwed to
    click({ hz: 4600, d: 0.003, gain: 0.2 }),
    tone({ wave: 'square', hz: 2340, lin: true, a: 0.0015, d: 0.05, s: 0.85, r: 0.022, gain: 0.16, type: 'bandpass', cut: 2700, q: 1.1 }),
    tone({ wave: 'triangle', hz: 2340, lin: true, a: 0.002, d: 0.05, s: 0.8, r: 0.03, gain: 0.2, fm: [3.5, 0.35, 0.1, 0.05] }),
    tone({ wave: 'triangle', hz: 585, d: 0.03, gain: 0.06 }),
  ]),
  shot('action_radio', 'walkie-talkie squelch', 5, 1.31, 0.02, THING, [
    click({ hz: 2200, q: 0.9, d: 0.006, gain: 0.5 }), knock({ hz: 480, d: 0.018, gain: 0.25 }),
    noise({ formants: [{ freq: 950, q: 2.4, gain: 1 }, { freq: 2150, q: 3, gain: 0.9 }], lin: true, a: 0.004, d: 0.13, s: 0.75, r: 0.03, gain: 0.5, mods: [wander('amp', 0.35, 95, false)] }),
    noise({ hz: 2900, q: 1.1, lin: true, a: 0.004, d: 0.15, s: 0.6, r: 0.025, gain: 0.22 }),
    tone({ at: 0.004, wave: 'square', hz: 1190, d: 0.02, gain: 0.08, cut: 3200 }),
    click({ at: 0.19, hz: 1500, q: 1.2, d: 0.012, gain: 0.45 }), tone({ at: 0.19, wave: 'triangle', hz: 420, to: 260, d: 0.025, gain: 0.16 }),
  ]),
];

// ═══ CARS, CROWDS AND THE CUT ═════════════════════════════════════════════════
const gasp = (at, f, g, d, pan) => noise({ at, colour: 'pink', a: 0.055, d, gain: g, width: 0.7, pan, formants: f.map((freq, i) => ({ freq, q: 5 + i * 2, gain: [1, 0.8, 0.5, 0.3][i] })), mods: [wander('amp', 0.35, 13)] });
const FILM = [
  shot('action_crash', 'a car into something', 9, 0.716, 0.12, { pitch: 60, time: 0.06, filter: 140, gain: 0.8 }, [
    noise({ hz: 520, q: 0.5, d: 0.17, gain: 0.6, drive: 0.5, post: 0.46 }), noise({ hz: 1900, q: 0.5, d: 0.06, gain: 0.5, drive: 0.4, post: 0.3 }),
    thump({ hz: 46, from: 3, bend: 0.06, d: 0.42, gain: 0.44 }), knock({ hz: 170, d: 0.15, gain: 0.34 }),
    // the panels, then the rest of the car arriving behind them
    struck({ base: 168, of: 'plate', d: 0.8, gain: 0.15, hard: 0.75, strike: 0.2 }), struck({ at: 0.012, base: 287, of: 'plate', d: 0.6, gain: 0.11, hard: 0.85, strike: 0.2 }),
    grains({ at: 0.01, hz: 950, q: 0.8, rate: 58, density: 0.55, d: 0.7, gain: 0.5, drive: 0.15, post: 0.42 }), grains({ at: 0.02, hz: 2700, q: 0.8, rate: 110, density: 0.4, d: 0.6, gain: 0.32 }),
    noise({ at: 0.115, hz: 640, q: 0.6, d: 0.16, gain: 0.5, drive: 0.3, post: 0.44 }), knock({ at: 0.115, hz: 205, d: 0.09, gain: 0.34 }),
    scatter(131, 9, 0.06, 1.15, shard(2100, 4800, 0.09, 0.22)),
    noise({ at: 0.28, hz: 1450, q: 2.2, a: 0.08, d: 0.4, gain: 0.16, mods: [wander('filter.cutoff', 500, 14)] }),
    struck({ at: 0.86, base: 540, of: 'plate', d: 0.45, gain: 0.09, pan: 0.5 }), knock({ at: 0.86, hz: 330, d: 0.04, gain: 0.12 }), struck({ at: 1.04, base: 566, of: 'plate', d: 0.35, gain: 0.05, pan: 0.5 }),
    room({ at: 0.02, hz: 1500, sweepTo: 420, sweep: 0.8, d: 0.95, gain: 0.36 }),
  ]),
  shot('action_skid', 'tyres', 6, 0.662, 0.1, { pitch: 90, time: 0.1, filter: 120, gain: 0.8 }, [
    // four tyres that don't agree on the note, and the rubber going under them
    click({ hz: 1300, q: 0.8, d: 0.02, gain: 0.2 }),
    tone({ wave: 'sawtooth', hz: 935, to: 770, bend: 1.4, lin: true, a: 0.05, d: 0.85, s: 0.45, r: 0.2, gain: 0.34, type: 'bandpass', cut: 1450, q: 1.3, pan: -0.3, mods: [wander('pitch', 75, 24), wander('amp', 0.35, 17)] }),
    tone({ wave: 'triangle', hz: 1185, to: 1010, bend: 1.4, lin: true, a: 0.07, d: 0.8, s: 0.35, r: 0.2, gain: 0.24, pan: 0.3, mods: [wander('pitch', 95, 19), wander('amp', 0.4, 21)] }),
    tone({ wave: 'triangle', hz: 1742, to: 1480, bend: 1.4, lin: true, a: 0.09, d: 0.7, s: 0.25, r: 0.18, gain: 0.07, mods: [wander('pitch', 120, 27)] }),
    noise({ hz: 1080, q: 0.9, lin: true, a: 0.03, d: 0.85, s: 0.5, r: 0.22, gain: 0.18, width: 0.6, mods: [wander('amp', 0.45, 38)] }),
    noise({ type: 'lowpass', hz: 360, colour: 'pink', lin: true, a: 0.03, d: 0.8, s: 0.4, r: 0.22, gain: 0.14 }),
  ]),
  shot('action_scream', 'a crowd gasping', 6, 1.39, 0.05, { pitch: 60, time: 0.06, filter: 110, gain: 0.8 }, [
    // breath through a few dozen mouths, the voices that got out with it, and the drop after
    gasp(0, [760, 1180, 2500, 3500], 0.62, 0.52, -0.3), gasp(0.05, [640, 1420, 2650, 3700], 0.5, 0.62, 0.35), gasp(0.12, [560, 1000, 2350, 3300], 0.42, 0.72, 0),
    noise({ at: 0.01, hz: 3900, q: 0.7, a: 0.05, d: 0.26, gain: 0.12, width: 0.9 }),
    [[262, 0.02, 0.62], [318, 0.05, 0.7], [392, 0.03, 0.55], [447, 0.09, 0.66], [523, 0.06, 0.5], [611, 0.13, 0.46]].map(([hz, at, d], i) => tone({
      at, wave: 'sawtooth', hz: hz * 0.88, to: hz * 1.1, bend: 0.14, a: 0.06, d, gain: 0.1, pan: +(((i * 5) % 6) / 3 - 0.83).toFixed(2),
      formants: [{ freq: 820 + i * 22, q: 6, gain: 1 }, { freq: 1240 + i * 40, q: 7, gain: 0.7 }, { freq: 2700 + i * 60, q: 8, gain: 0.35 }], mods: [wander('pitch', 70, 7 + i), wander('amp', 0.3, 9 + i)],
    })),
    room({ at: 0.05, hz: 1900, a: 0.05, d: 0.55, gain: 0.12 }),
  ]),
  shot('action_whoosh', 'past the camera', 5, 1.23, 0.03, HIT, [
    // up to the lens, across it and gone
    noise({ hz: 420, q: 1.1, colour: 'pink', a: 0.17, d: 0.24, gain: 0.6, pan: -0.7, mods: [{ id: 'by', type: 'env', a: 0.18, d: 0.26, s: 0, r: 0.1, to: [{ param: 'filter.cutoff', amount: 2100 }] }, { id: 'pn', type: 'env', a: 0.36, d: 0.2, s: 1, r: 0.2, to: [{ param: 'pan', amount: 1.4 }] }] }),
    noise({ at: 0.03, hz: 1700, q: 0.8, a: 0.14, d: 0.16, gain: 0.2, width: 0.5 }),
    noise({ type: 'lowpass', hz: 330, colour: 'pink', a: 0.15, d: 0.26, gain: 0.34 }),
    noise({ at: 0.09, hz: 860, q: 1.6, a: 0.07, d: 0.16, gain: 0.24, mods: [wander('amp', 0.8, 34)] }),
  ]),
  shot('action_slow', 'into slow motion', 7, 0.508, 0.08, null, [
    // the world's pitch falling away, over a drop you feel
    thump({ hz: 52, from: 2.4, d: 0.24, gain: 0.36 }), noise({ hz: 1500, q: 0.7, d: 0.03, gain: 0.2 }),
    tone({ hz: 196, to: 31, bend: 1.1, a: 0.012, d: 1.15, gain: 0.55 }),
    tone({ wave: 'sawtooth', hz: 392, to: 62, bend: 1.1, a: 0.012, d: 0.95, gain: 0.3, cut: 2300, sweepTo: 170, sweep: 1, q: 1.8 }),
    tone({ wave: 'triangle', hz: 590, to: 90, bend: 1.15, a: 0.02, d: 0.85, gain: 0.14, vibrato: { rate: 5, depth: 25 } }),
    noise({ hz: 3400, q: 1, sweepTo: 190, sweep: 1, colour: 'pink', a: 0.03, d: 0.9, gain: 0.42, width: 0.8 }),
  ]),
  shot('action_sting', 'title card hit', 8, 0.776, 0.3, null, [
    // a drum, low brass a semitone from agreeing (D, A, D, E flat), and something metal behind it
    noise({ hz: 950, q: 0.6, d: 0.045, gain: 0.3 }), thump({ hz: 49, from: 2.4, bend: 0.05, d: 0.7, gain: 0.36 }), knock({ hz: 147, d: 0.18, gain: 0.3 }),
    [[73.42, 0.2, -0.3], [73.8, 0.16, 0.3], [110, 0.15, 0.2], [146.83, 0.13, -0.2], [155.56, 0.12, 0.1]].map(([hz, gain, pan]) => tone({ wave: 'sawtooth', hz, a: 0.02, d: 1.7, gain, pan, cut: 420, q: 0.9,
      mods: [{ id: 'op', type: 'env', a: 0.035, d: 0.9, s: 0, r: 0.3, curve: 'exp', to: [{ param: 'filter.cutoff', amount: 3000 }] }] })),
    tone({ wave: 'sawtooth', hz: 622.25, a: 0.03, d: 0.8, gain: 0.03, cut: 2600, tremolo: { rate: 11, depth: 0.5 } }), tone({ wave: 'sawtooth', hz: 587.33, a: 0.03, d: 0.8, gain: 0.03, cut: 2600, tremolo: { rate: 12.5, depth: 0.5 } }),
    struck({ base: 207, of: 'plate', d: 1.3, gain: 0.08, hard: 0.85, strike: 0.2 }),
    room({ hz: 1700, sweepTo: 380, sweep: 1.1, d: 1.1, gain: 0.16 }),
  ]),
];

// ═══ BEDS ═════════════════════════════════════════════════════════════════════
// A pulse at `rate`: up at once, then falling away (a sawtooth upside down on the level). A bed's
// period is a whole number of pulses, so one started again lands in step with the last.
const pulse = (rate, amount = 1) => ({ id: 'pl', type: 'lfo', wave: 'sawtooth', rate, to: [{ param: 'amp', amount: -amount }] });
const voiceIn = (hz, f1, f2, g, rate, pan) => tone({ wave: 'sawtooth', hz, gain: g, pan, formants: [{ freq: f1, q: 4, gain: 1 }, { freq: f2, q: 5, gain: 0.45 }], mods: [wander('pitch', 260, rate * 0.7), wander('amp', 1, rate)] });
const clink = (at, base, gain, pan) => struck({ at, base, of: 'glass', d: 0.3, gain, hard: 0.55, strike: 0.05, tilt: 0.35, pan });
const BEDS = [
  bed('action_fire_bed', 'fire', 0.078, 11, 1.5, [
    noise({ type: 'lowpass', hz: 480, q: 0.7, colour: 'brown', gain: 0.4, width: 0.8, mods: [wander('filter.cutoff', 500, 0.9), wander('amp', 0.35, 2.3)] }),
    noise({ hz: 760, q: 0.7, colour: 'pink', gain: 0.24, width: 0.8, mods: [wander('amp', 0.6, 5.5), wander('filter.cutoff', 500, 1.7)] }),
    grains({ hz: 2900, q: 0.8, rate: 64, density: 0.08, gain: 0.34 }), grains({ hz: 1200, q: 1.2, colour: 'pink', rate: 23, density: 0.1, gain: 0.3 }),
  ], [{ everyMin: 1.2, everyMax: 5, gain: 0.8, duration: 0.1, jitter: 0.2, layers: [click({ hz: 1900, q: 0.9, d: 0.026, gain: 0.5 }), knock({ hz: 310, d: 0.04, gain: 0.3 })] }]),
  bed('action_rotor_bed', 'helicopter, close by', 0.102, 12, 1.2, [
    // two blades at 11 beats a second: the slap, the air it throws down, the turbine and the tail rotor
    noise({ hz: 340, q: 0.8, colour: 'pink', gain: 0.55, mods: [pulse(11)] }),
    noise({ hz: 1150, q: 0.7, gain: 0.16, mods: [pulse(11), wander('filter.cutoff', 200, 0.6)] }),
    tone({ wave: 'triangle', hz: 66, gain: 0.3, mods: [pulse(11, 0.9)] }),
    noise({ type: 'lowpass', hz: 1700, q: 0.6, colour: 'pink', gain: 0.17, width: 0.9, mods: [wander('amp', 0.25, 0.7)] }),
    tone({ wave: 'sawtooth', hz: 121, gain: 0.05, type: 'bandpass', cut: 900, q: 1, mods: [wander('pitch', 14, 1.1)] }),
    tone({ hz: 2210, gain: 0.01, fm: [2.01, 0.5, 0.5], mods: [wander('pitch', 18, 0.7), wander('amp', 0.4, 0.9)] }),
  ]),
  bed('action_siren_bed', 'two-tone siren, streets away', 0.137, 12, 1, [
    // 435 and 580 Hz, half a second each, off the fronts of buildings
    [[502.3, 0.2, -0.25], [500.9, 0.14, 0.3], [1006.2, 0.05, 0]].map(([hz, gain, pan], i) => tone({ wave: i < 2 ? 'sawtooth' : 'triangle', hz, gain, pan, cut: 1250, q: 0.8, echo: { mix: 0.3, delay: 0.29 + i * 0.06, feedback: 0.34 },
      mods: [{ id: 'two', type: 'seq', rate: 2, steps: [1, -1], to: [{ param: 'pitch', amount: 249 }] }, wander('amp', 0.35, 0.45), wander('pitch', 9, 1.3), wander('filter.cutoff', 450, 0.4)] })),
    noise({ type: 'lowpass', hz: 420, colour: 'pink', gain: 0.1, width: 0.9, mods: [wander('amp', 0.3, 0.3)] }),
  ]),
  bed('action_alarm_bed', 'fire bell, next room', 0.072, 12, 0.6, [
    // a gong and its clapper, twelve a second, with a wall between
    [[612, 0.2, 1], [1537, 0.17, 0.9], [2466, 0.07, 1]].map(([hz, gain, k]) => tone({ hz, gain, fm: [1.41, 0.45, 0.45], cut: 1700, q: 0.7, mods: [pulse(12, 0.75 * k), wander('pitch', 5, 2)] })),
    tone({ hz: 623, gain: 0.08, cut: 1700, q: 0.7, mods: [wander('pitch', 6, 1.5)] }),
    noise({ hz: 1300, q: 1.2, gain: 0.12, mods: [pulse(12)] }),
    noise({ type: 'lowpass', hz: 300, colour: 'pink', gain: 0.1, width: 0.6 }),
  ]),
  bed('action_drill_bed', 'drill into steel', 0.137, 11, 1, [
    // the motor and its gears labouring, the bit chattering, swarf coming off it
    tone({ wave: 'sawtooth', hz: 183, gain: 0.2, cut: 1500, q: 1.5, mods: [wander('pitch', 85, 0.9), wander('amp', 0.2, 6)] }),
    tone({ wave: 'square', hz: 411, gain: 0.07, type: 'bandpass', cut: 1700, q: 1.2, mods: [wander('pitch', 85, 0.9)] }),
    noise({ hz: 2500, q: 1.3, gain: 0.28, tremolo: { rate: 43, depth: 0.55 }, mods: [wander('amp', 0.45, 3.1), wander('filter.cutoff', 350, 1.3)] }),
    tone({ wave: 'triangle', hz: 1630, gain: 0.035, fm: [2.76, 1.2, 1.2], mods: [wander('pitch', 110, 2.2), wander('amp', 0.9, 1.4)] }),
    noise({ hz: 520, q: 0.9, colour: 'pink', gain: 0.2, tremolo: { rate: 43, depth: 0.4 } }),
  ]),
  bed('action_wind_bed', 'wind on a high roof', 0.073, 13, 2, [
    noise({ hz: 460, q: 0.9, colour: 'pink', gain: 0.5, width: 0.8, mods: [wander('filter.cutoff', 1300, 0.23), wander('amp', 0.55, 0.31)] }),
    noise({ type: 'lowpass', hz: 260, q: 0.7, colour: 'brown', gain: 0.34, width: 0.8, mods: [wander('amp', 0.45, 0.5), wander('filter.cutoff', 350, 0.27)] }),
    // round the masts and wires
    noise({ hz: 1180, q: 13, gain: 0.26, pan: 0.35, mods: [wander('filter.cutoff', 700, 0.29), wander('amp', 0.9, 0.37)] }),
    noise({ hz: 780, q: 1, colour: 'pink', gain: 0.18, width: 0.6, mods: [wander('amp', 0.9, 7.5)] }),
  ]),
  bed('action_party_bed', 'a party through a wall', 0.0927, 13, 1.6, [
    // talk with its consonants gone, a laugh or two riding over it, and glasses
    noise({ hz: 480, q: 1.2, colour: 'pink', gain: 0.24, width: 0.9, mods: [wander('amp', 0.8, 4.7), wander('filter.cutoff', 500, 3.9)] }),
    noise({ hz: 820, q: 1.4, colour: 'pink', gain: 0.15, width: 0.9, mods: [wander('amp', 0.9, 5.9), wander('filter.cutoff', 450, 4.3)] }),
    voiceIn(118, 460, 950, 0.5, 4.1, -0.5), voiceIn(134, 520, 880, 0.44, 4.8, 0.4), voiceIn(196, 560, 1150, 0.4, 5.3, 0.1), voiceIn(221, 600, 1080, 0.36, 4.4, -0.2), voiceIn(97, 420, 820, 0.42, 3.7, 0.6),
    noise({ type: 'lowpass', hz: 220, colour: 'brown', gain: 0.09, width: 0.6 }),
    clink(2.35, 1720, 0.15, -0.4), clink(2.47, 1960, 0.1, -0.35), clink(5.9, 1840, 0.13, 0.5), clink(8.62, 1610, 0.15, 0.1), clink(8.71, 2080, 0.1, 0.15), clink(11.2, 1900, 0.12, -0.6),
  ], [{ everyMin: 2, everyMax: 7, gain: 1, duration: 0.3, jitter: 0.12, layers: [clink(0, 1780, 0.15), clink(0.1, 2010, 0.09)] }]),
];

export const BUILTINS = [...GUNS, ...BODIES, ...GLASS, ...BLASTS, ...POWER, ...THINGS, ...FILM, ...BEDS];

globalThis.SFXCatalog?.addBank?.(BUILTINS, 'action', 'Action (Broadcast Studio)');
