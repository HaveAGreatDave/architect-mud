// THE OUTSIDE, LAYERED. The weather beds and the city bed the audio plugin sends to a player standing
// outdoors (or hearing outdoors through a door). Each is a field recording (client/shared/
// field-recordings.js) with SIREN layers on top that are always on, not stand-ins: patter and run-off
// over the rain, gusts and a whistle in the wind, and one-shots (`sparkle`) for the drips, the clanks
// and the trains. The old filtered-noise bed is kept as each recording's `alt` stand-in, which plays
// until the recording has decoded.
//
// ⚠ EVERY BED HERE IS `whole`. Its level is the server's audio_loop_gain on one gain node, and its
// sparkles go through that node too, so a bed heard through a wall drips through the wall as well. A
// whole bed starts silent: always send the loop gain after the ambience.
// And every bed is `outside`, so the client's walls dull it when you're in (audio-engine.js setOutside).
// WIDE, AND ALL ROUND YOU. A recording is mono, and one on its own sits in the middle of your head, so a bed's are played
// `wide` (two stretches of it, one each side). A one-shot with `scatter` lands somewhere round you, `near` to `far`
// metres off, dulled by the air on the way: a clank is down a street, not in your ear. `pick` plays one of a sparkle's
// layers at a time, so a list of takes is a different take each time.
//
// THE LAND HAS ONE TOO (LAND_BEDS): the waste, the woods, open ground and the coast, by day, at dusk and at night. Only the
// city had a bed till 2026-12-27, so in still weather everywhere else was silent.
// ⚠ NO HORNS. The city bed is traffic as a wash, the mains, the plant on the roofs, a train a long way
// off, the odd clank and a pigeon. Sirens and car horns stay out (David, 2026-11-10).

import { fieldBed, fieldCall } from '../../client/shared/field-recordings.js';

const noise = (seed, colour, filter, gain, mods, adsr = { a: 2, d: 0, s: 1, r: 2 }) =>
  ({ waveform: 'noise', noise: colour, noiseMix: 1, noiseSeed: seed, filter, adsr, gain, ...(mods ? { mods } : {}) });
// a slow smooth wander on the cutoff (cents) and the level
const sway = (seed, rate, cents, amp) => [{ id: 'mv', type: 'rand', rate, smooth: true, seed, to: [{ param: 'filter.cutoff', amount: cents }, { param: 'amp', amount: amp }] }];
// sparse bursts: `density` of `rate` steps a second sound, each at its own pitch
const bursts = (seed, rate, density, cents) => [{ id: 'gt', type: 'rand', rate, density, seed, to: [{ param: 'amp', amount: 1 }] }, { id: 'pr', type: 'rand', rate, seed: seed + 1, to: [{ param: 'filter.cutoff', amount: cents }] }];
const tone = (waveform, freq, gain, filter, adsr = { a: 2, d: 0, s: 1, r: 2 }, extra = {}) => ({ waveform, freq, gain, adsr, ...(filter ? { filter } : {}), ...extra });
const hit = (a, d, r = d) => ({ a, d, s: 0, r });

// `trim` levels the whole bed, one-shots included: measured at the master in the game's own mix, the
// weather sits about -34 to -28 dBFS (rain to storm) and the city under it near -36. A one-shot's `gain` is set so that
// in the middle of its `scatter` it's 3 to 9 dB under its bed: there when you listen for it.
const trimL = (layers, t) => layers.map((l) => ({ ...l, gain: (l.gain ?? 1) * t }));
const bed = (id, layers, sparkle, trim = 1) => ({ id, name: id, category: 'ambient', priority: 2, config: { gain: 1, whole: true, outside: true, layers: trimL(layers, trim), ...(sparkle ? { sparkle: sparkle.map((sp) => ({ ...sp, gain: (sp.gain ?? 1) * trim })) } : {}) } });
const broad = (layer) => ({ ...layer, width: 1 });   // noise that's a different noise on each side
const stand = (layers) => layers.map((l) => ({ ...l, alt: true }));
const rec = (key, lufs, extra) => fieldBed(key, lufs, { wide: 0.75, ...extra });
// so many of a recording's calls, as a list to `pick` from
const takes = (key, n, lufs, extra) => Array.from({ length: n }, (_, i) => fieldCall(key, i, lufs, extra)).filter(Boolean);
const all = (...xs) => xs.flat().filter(Boolean);

// ── the one-shots ────────────────────────────────────────────────────────────────────────────────
// A drop off a gutter onto something hollow: a sine plink that falls, and its tick.
const DRIP = { everyMin: 0.5, everyMax: 1.9, prob: 0.85, gain: 2.5, scatter: { near: 2, far: 9, up: 3 }, duration: 0.25, jitter: 0.3, layers: [
  tone('sine', 1500, 0.16, null, hit(0.002, 0.09, 0.12), { pitchBend: { to: 900, time: 0.08 } }),
  noise(7101, 'white', { type: 'bandpass', freq: 4200, q: 3 }, 0.25, null, hit(0.001, 0.03, 0.05)),
] };
// A downspout coughing: a short gurgle low in the run-off.
const GURGLE = { everyMin: 3, everyMax: 9, prob: 0.7, gain: 0.9, scatter: { near: 3, far: 10 }, duration: 0.9, jitter: 0.2, layers: [
  noise(7111, 'pink', { type: 'bandpass', freq: 520, q: 4 }, 0.6, bursts(7112, 14, 0.5, 600), hit(0.05, 0.5, 0.4)),
] };
// A gust coming through: a swell of air that peaks and goes.
const GUST = { everyMin: 4, everyMax: 12, prob: 0.8, gain: 1.05, scatter: { near: 9, far: 24, up: 6 }, duration: 2.6, jitter: 0.25, layers: [
  noise(7121, 'pink', { type: 'bandpass', freq: 650, q: 1.4 }, 0.6, sway(7122, 0.9, 900, 0.4), { a: 1.1, d: 0.6, s: 0.5, r: 1.4 }),
  noise(7123, 'white', { type: 'highpass', freq: 3000, q: 0.5 }, 0.08, null, { a: 1, d: 0.5, s: 0.4, r: 1.2 }),
] };
// A real gust off a recording, picked by seed so two sparkles aren't the same one; the stand-in is GUST's swell.
const GUST_REC = (seed, gain = 0.6, every = [6, 16]) => ({ everyMin: every[0], everyMax: every[1], prob: 0.75, gain: gain * 1.5, scatter: { near: 9, far: 24, up: 6 }, duration: 4, jitter: 0, layers: all(
  stand(GUST.layers), fieldCall('gusts', seed, -20),
) });
// Something loose in the wind: a sign or a shutter knocking twice.
const RATTLE = { everyMin: 6, everyMax: 18, prob: 0.6, gain: 1, scatter: { near: 5, far: 26, up: 4 }, duration: 0.5, jitter: 0.2, layers: [
  noise(7131, 'brown', { type: 'bandpass', freq: 380, q: 2 }, 0.9, null, hit(0.002, 0.09, 0.1)),
  { ...noise(7133, 'brown', { type: 'bandpass', freq: 400, q: 2 }, 0.5, null, hit(0.002, 0.08, 0.1)), delay: 0.17 },
  tone('triangle', 240, 0.12, null, hit(0.002, 0.12, 0.1)),
] };
// Hail and sleet finding metal.
const TICK = { everyMin: 0.12, everyMax: 0.6, prob: 0.9, gain: 0.55, scatter: { near: 1.5, far: 7, up: 2 }, duration: 0.12, jitter: 0.4, layers: [
  noise(7141, 'white', { type: 'bandpass', freq: 5200, q: 6 }, 0.6, null, hit(0.001, 0.025, 0.04)),
  tone('square', 2400, 0.04, { type: 'bandpass', freq: 2400, q: 8 }, hit(0.001, 0.02, 0.03)),
] };

// ── the weather beds ─────────────────────────────────────────────────────────────────────────────
const RAIN_STAND = [
  noise(7001, 'white', { type: 'lowpass', freq: 4200, q: 0.6 }, 0.55),
  noise(7002, 'white', { type: 'highpass', freq: 600, q: 0.5 }, 0.18),
];
// the patter: sparse bright bursts, close drops on the pavement
const PATTER = (seed, gain) => noise(seed, 'white', { type: 'bandpass', freq: 3400, q: 0.9 }, gain, bursts(seed + 1, 90, 0.28, 900), { a: 1, d: 0, s: 1, r: 1 });
// the run-off: water moving in the gutters, low and wandering
const RUNOFF = (seed, gain) => noise(seed, 'pink', { type: 'bandpass', freq: 700, q: 1.2 }, gain, sway(seed + 1, 0.18, 500, 0.4));
const ROAR = (seed, gain) => noise(seed, 'brown', { type: 'lowpass', freq: 260, q: 0.7 }, gain, sway(seed + 1, 0.1, 300, 0.3));
const WIND_STAND = [
  noise(7051, 'pink', { type: 'bandpass', freq: 500, q: 1.2 }, 0.5, null, { a: 2.5, d: 0, s: 1, r: 2.5 }),
  noise(7052, 'white', { type: 'lowpass', freq: 1500, q: 0.4 }, 0.2, null, { a: 2.5, d: 0, s: 0.5, r: 2.5 }),
];
// the howl round corners: a narrow band that wanders in pitch and level
const WHISTLE = (seed, gain, freq = 1400) => noise(seed, 'white', { type: 'bandpass', freq, q: 9 }, gain, sway(seed + 1, 0.2, 900, 0.85));
const BODY = (seed, gain) => noise(seed, 'pink', { type: 'bandpass', freq: 420, q: 1.1 }, gain, sway(seed + 1, 0.15, 1100, 0.7));

const half = (layers) => layers.map((l) => ({ ...l, gain: l.gain * 0.5 }));
export const WEATHER_BEDS = {
  // drizzle: a fine wet hiss and the odd drop off an awning
  drizzle: bed('wx_amb_drizzle', all(stand(half(RAIN_STAND)), rec('rain_drizzle', -20), rec('rain_awning', -30), RUNOFF(7005, 0.03)), [DRIP], 2.2),
  // a shower on the street, and the canvas over a shop front
  rain: bed('wx_amb_rain', all(stand(RAIN_STAND), rec('rain_light', -19), rec('rain_street', -23), rec('rain_awning', -29), PATTER(7011, 0.05), RUNOFF(7013, 0.06)), [DRIP], 2.4),
  rain_heavy: bed('wx_amb_rain_heavy', all(stand(RAIN_STAND), rec('rain_heavy', -17), rec('rain_yards', -21), PATTER(7021, 0.07), RUNOFF(7023, 0.1), ROAR(7025, 0.12)), [DRIP, GURGLE], 2.2),
  // a storm is the downpour with the wind in it
  storm: bed('wx_amb_storm', all(stand(RAIN_STAND), rec('rain_heavy', -18), rec('rain_windy', -20), rec('wind', -25), ROAR(7031, 0.16), BODY(7033, 0.1), WHISTLE(7035, 0.03)), [GURGLE, GUST_REC(1)], 3.6),
  sleet: bed('wx_amb_sleet', all(stand([
    noise(7041, 'white', { type: 'bandpass', freq: 5200, q: 0.8 }, 0.5, null, { a: 1, d: 0, s: 1, r: 1 }),
    noise(7042, 'white', { type: 'highpass', freq: 3000, q: 0.6 }, 0.22, null, { a: 1, d: 0, s: 0.6, r: 1 }),
  ]), rec('hail', -18), RUNOFF(7043, 0.04)), [TICK], 2.4),
  // Snow has no recording of its own: falling snow is near silent. A hush and a little wind.
  snow: bed('wx_amb_snow', all(noise(7061, 'pink', { type: 'lowpass', freq: 1100, q: 0.5 }, 0.12, sway(7062, 0.07, 300, 0.3)), rec('wind', -30)), undefined, 1.8),
  blizzard: bed('wx_amb_blizzard', all(stand([
    noise(7071, 'brown', { type: 'lowpass', freq: 1800, q: 0.8 }, 0.6),
    noise(7072, 'pink', { type: 'bandpass', freq: 750, q: 1.5 }, 0.3),
  ]), rec('blizzard', -17), WHISTLE(7073, 0.04, 1800), BODY(7075, 0.12)), [GUST], 1.75),
  // The wind by strength (windTierFor picks one). Each step up adds to the one below rather than
  // swapping it out: air and leaves, then the gusts, then the howl, then the gale on top of that.
  wind_breeze: bed('wx_amb_wind_breeze', all(stand(half(WIND_STAND)), rec('wind_breeze', -24), rec('leaves', -27), BODY(7077, 0.05)), undefined, 2.0),
  wind: bed('wx_amb_wind', all(stand(WIND_STAND), rec('wind', -21), rec('wind_gusty', -24), BODY(7081, 0.1), WHISTLE(7083, 0.025)), [GUST_REC(0, 0.5, [8, 20]), RATTLE], 2.2),
  wind_strong: bed('wx_amb_wind_strong', all(stand(WIND_STAND), rec('wind_strong', -19), rec('wind_gusty', -22), BODY(7085, 0.12), WHISTLE(7087, 0.035)), [GUST_REC(1), GUST_REC(2, 0.5, [9, 22]), RATTLE], 2.3),
  wind_gale: bed('wx_amb_wind_gale', all(stand(WIND_STAND), rec('wind_gale', -17), rec('wind_strong', -21), BODY(7091, 0.15), WHISTLE(7093, 0.045, 1700), WHISTLE(7095, 0.03, 900)), [GUST_REC(3, 0.7, [4, 10]), GUST_REC(0, 0.6, [5, 12]), RATTLE, { ...RATTLE, everyMin: 4, everyMax: 12 }], 2.4),
};

// The wind bed for a speed in kph, null under the breeze. The step it's on now (prevId) holds
// until the wind drops 4 kph under it, so a wind on the line doesn't swap beds every tick.
export const WIND_TIERS = [['wind_breeze', 25], ['wind', 40], ['wind_strong', 60], ['wind_gale', 80]];
export function windTierFor(kph, prevId = null) {
  let tier = null;
  for (const [key, min] of WIND_TIERS) if (kph >= (WEATHER_BEDS[key].id === prevId ? min - 4 : min)) tier = key;
  return tier;
}

// ── the city ─────────────────────────────────────────────────────────────────────────────────────
// A train on the elevated line, a long way off: a rumble that comes up and goes.
const TRAIN = { everyMin: 45, everyMax: 110, prob: 0.8, gain: 0.5, scatter: { near: 110, far: 240, up: 10 }, duration: 9, jitter: 0.1, layers: [
  noise(7201, 'brown', { type: 'lowpass', freq: 240, q: 0.8 }, 0.9, sway(7202, 3, 250, 0.35), { a: 3.5, d: 1.5, s: 0.6, r: 3.5 }),
  noise(7203, 'pink', { type: 'bandpass', freq: 1300, q: 3 }, 0.08, bursts(7204, 6, 0.6, 300), { a: 3.5, d: 1.5, s: 0.5, r: 3.5 }),
  tone('sawtooth', 43, 0.05, { type: 'lowpass', freq: 140, q: 0.7 }, { a: 3.5, d: 1.5, s: 0.6, r: 3.5 }),
] };
// Metal on metal somewhere down the street: a dropped bar, a gate, a skip lid.
const CLANK = { everyMin: 9, everyMax: 26, prob: 0.6, gain: 4, scatter: { near: 18, far: 80 }, duration: 0.7, jitter: 0.25, layers: [
  noise(7211, 'white', { type: 'bandpass', freq: 1900, q: 7 }, 0.5, null, hit(0.002, 0.3, 0.35)),
  tone('triangle', 640, 0.07, null, hit(0.002, 0.35, 0.4), { pitchBend: { to: 610, time: 0.3 } }),
  tone('sine', 1717, 0.03, null, hit(0.002, 0.25, 0.3)),
] };
// A door or a shutter going down: a dull low thump.
const THUMP = { everyMin: 14, everyMax: 40, prob: 0.6, gain: 1.1, scatter: { near: 18, far: 70 }, duration: 0.4, jitter: 0.2, layers: [
  noise(7221, 'brown', { type: 'lowpass', freq: 320, q: 1 }, 1, null, hit(0.003, 0.14, 0.18)),
  tone('sine', 85, 0.18, null, hit(0.003, 0.12, 0.16), { pitchBend: { to: 55, time: 0.12 } }),
] };
// A pigeon on a ledge. The call is a recording; its stand-in is a soft coo.
const PIGEON = (seed) => ({ everyMin: 18, everyMax: 50, prob: 0.5, gain: 1.8, scatter: { near: 6, far: 22, up: 9 }, duration: 1.6, jitter: 0, layers: all(
  tone('sine', 420, 0.05, null, { a: 0.08, d: 0.3, s: 0.2, r: 0.3 }, { alt: true, pitchBend: { to: 360, time: 0.4 } }),
  fieldCall('pigeon', seed, -22),
) });

// Pipework knocking somewhere down the block: the recordings, one at a time.
const PIPES = { everyMin: 16, everyMax: 48, prob: 0.6, gain: 1.8, pick: true, jitter: 0.1, scatter: { near: 14, far: 60, up: 6 }, duration: 1.2,
  layers: [...takes('pipe_bang', 8, -21, { filter: { type: 'lowpass', freq: 2600, q: 0.6 } }), ...takes('pipe_thud', 6, -20, { filter: { type: 'lowpass', freq: 1800, q: 0.6 } })] };
// A steam trap or a street vent letting go: a hiss that opens and falls away.
const STEAM = { everyMin: 14, everyMax: 42, prob: 0.6, gain: 1.2, scatter: { near: 8, far: 34 }, duration: 1.9, jitter: 0.3, layers: [
  noise(7231, 'white', { type: 'bandpass', freq: 3600, q: 0.7 }, 0.3, sway(7232, 7, 300, 0.2), { a: 0.12, d: 0.9, s: 0.25, r: 0.9 }),
  noise(7233, 'pink', { type: 'bandpass', freq: 900, q: 0.8 }, 0.2, null, { a: 0.2, d: 0.8, s: 0.2, r: 0.9 }),
] };
// Somebody walking, a street over: six or seven steps that you hear and don't see.
const STEP_AT = [0, 0.53, 1.05, 1.59, 2.1, 2.64, 3.16];
const WALKER = { everyMin: 12, everyMax: 40, prob: 0.6, gain: 4.5, scatter: { near: 13, far: 34 }, duration: 0.09, jitter: 0.06, layers: STEP_AT.flatMap((at, i) => [
  { ...noise(7241 + i, 'white', { type: 'bandpass', freq: i % 2 ? 1500 : 1650, q: 1.6 }, 0.32, null, hit(0.001, 0.03, 0.05)), delay: at },
  { ...tone('sine', i % 2 ? 118 : 126, 0.12, null, hit(0.002, 0.04, 0.05)), delay: at },
]) };

const CITY_LAYERS = [
  // the traffic, as a wash: tyres and engines blurred together a few streets away
  broad(noise(7301, 'brown', { type: 'lowpass', freq: 340, q: 0.7 }, 0.068, sway(7302, 0.06, 500, 0.45))),
  broad(noise(7303, 'pink', { type: 'bandpass', freq: 950, q: 0.7 }, 0.085, sway(7304, 0.11, 600, 0.6))),
  // the plant on the roofs: fans and compressors, and the mains under it
  noise(7305, 'pink', { type: 'bandpass', freq: 165, q: 3 }, 0.11, sway(7306, 0.04, 120, 0.2)),
  tone('sawtooth', 50, 0.016, { type: 'lowpass', freq: 200, q: 0.7 }),
  tone('sine', 238, 0.0034),
];
// ⚠ THE RECORDINGS CARRY IT. The low wash was authored at 0.5, which measured -15 LUFS with every recording at -31 to -38
// under it: the dawn, the day and the night were the same brown noise, and nobody heard the street (measured in a browser,
// 2026-12-27). It's 10 dB under them now. The whole bed comes to about -19 LUFS, rain to about -9 and the land to -23.
// The recordings over the synth, one set for each part of the day. The morning is the dawn chorus
// over the first cars and a market putting its stalls up; the day is a busy street and people on
// it; at night the people go home and the far city and the elevated line take over.
const CITY_MORNING = [rec('city_dawn', -23), rec('city_morning', -24), rec('city_day', -27), rec('market_setup', -28)];
const CITY_DAY = [rec('city_busy', -21), rec('street_busy', -23), rec('street_people', -25)];
const CITY_NIGHT = [rec('city_night', -22), rec('city_roof', -25), rec('street_quiet', -25)];
// Shutters going up first thing: a THUMP more often than through the day.
const SHUTTER = { ...THUMP, everyMin: 8, everyMax: 22, prob: 0.7 };
export const CITY_BEDS = {
  city_morning: bed('amb_city_morning', all(CITY_LAYERS, CITY_MORNING), [TRAIN, CLANK, SHUTTER, STEAM, WALKER, PIGEON(5)]),
  city: bed('amb_city', all(CITY_LAYERS, CITY_DAY), [TRAIN, CLANK, THUMP, STEAM, WALKER, PIGEON(3)]),
  city_night: bed('amb_city_night', all(CITY_LAYERS, CITY_NIGHT), [TRAIN, CLANK, THUMP, PIPES, STEAM, WALKER]),
  // the same streets in the wet: tyres hiss on the road, and cars go by through it
  city_wet: bed('amb_city_wet', all(CITY_LAYERS, noise(7311, 'white', { type: 'highpass', freq: 2600, q: 0.5 }, 0.033, sway(7312, 0.09, 700, 0.75)), rec('wet_traffic', -21), rec('city_night', -27)), [TRAIN, CLANK, THUMP, DRIP]),
};

// ── the land ───────────────────────────────────────────────────────────────────
// Air moving over open ground, low and wandering, which is what you hear where there's nothing else.
const AIR = (seed, gain, freq = 300) => broad(noise(seed, 'pink', { type: 'bandpass', freq, q: 0.8 }, gain, sway(seed + 1, 0.09, 900, 0.65)));
// A cricket: a pure high note shaken about 30 times a second (`tremolo`) and let through a chirp at a time (`seq`), each at
// its own pitch, pace and side. Several of them never fall into step, as a field of them doesn't.
const CRICKET = (freq, rate, pan, gain, steps = [1, -1, -1, -1, 1, -1, -1, -1, -1, 1, -1, -1]) => ({ waveform: 'sine', freq, gain, pan, tremolo: { rate: 27 + freq / 900, depth: 1 }, adsr: { a: 3, d: 0, s: 1, r: 3 },
  mods: [{ id: 'ch', type: 'seq', rate, steps, glide: true, to: [{ param: 'amp', amount: 1 }] }] });
const CRICKETS = (gain, low = false) => [
  CRICKET(low ? 3150 : 4350, 6.1, -0.7, gain), CRICKET(low ? 3420 : 4720, 5.3, 0.55, gain * 0.8, [1, -1, -1, 1, -1, -1, -1, -1, -1, -1]), CRICKET(low ? 2980 : 4060, 7.4, 0.15, gain * 0.55, [1, -1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]),
];
// Grasshoppers in the heat of the day: a dry rasp that comes up, holds and stops.
const RASP = { everyMin: 5, everyMax: 16, prob: 0.7, gain: 1.3, scatter: { near: 4, far: 16 }, duration: 2.2, jitter: 0.12, layers: [
  { ...noise(7411, 'white', { type: 'bandpass', freq: 6200, q: 5 }, 0.34, null, { a: 0.7, d: 0.2, s: 0.8, r: 0.5 }), tremolo: { rate: 46, depth: 0.85 } },
] };
// A fly or a bee going by.
const BUZZ = { everyMin: 12, everyMax: 38, prob: 0.6, gain: 6, scatter: { near: 1.5, far: 5, up: 1 }, duration: 1.3, jitter: 0.12, layers: [
  tone('sawtooth', 196, 0.1, { type: 'bandpass', freq: 760, q: 1.4 }, { a: 0.4, d: 0.2, s: 0.7, r: 0.5 }, { vibrato: { rate: 9, depth: 6 }, pitchBend: { to: 172, time: 1.2 } }),
] };
// Something small in the undergrowth, or grit going down a slope: a few dry ticks close together.
const RUSTLE = (gain = 0.8, freq = 2600) => ({ everyMin: 7, everyMax: 24, prob: 0.65, gain: gain * 1.5, scatter: { near: 3, far: 16 }, duration: 0.9, jitter: 0.25, layers: [
  noise(7421, 'white', { type: 'bandpass', freq, q: 1 }, 0.4, bursts(7422, 26, 0.45, 700), { a: 0.03, d: 0.5, s: 0.3, r: 0.25 }),
] });
// A bough working in the wind: wood sticking and slipping, low.
const CREAK = { everyMin: 16, everyMax: 50, prob: 0.6, gain: 7, scatter: { near: 6, far: 24, up: 6 }, duration: 1.1, jitter: 0.2, layers: [
  tone('sawtooth', 31, 0.3, { type: 'bandpass', freq: 640, q: 5 }, { a: 0.15, d: 0.4, s: 0.6, r: 0.3 }, { pitchBend: { to: 47, time: 0.9 } }),
  noise(7431, 'pink', { type: 'bandpass', freq: 900, q: 4 }, 0.08, bursts(7432, 38, 0.5, 300), { a: 0.15, d: 0.4, s: 0.5, r: 0.3 }),
] };
// An owl a long way into the trees: a long hoot, a gap, and three together.
const hoot = (at, len, f, g) => ({ ...tone('sine', f, g, null, { a: len * 0.25, d: len, s: 0, r: 0.1 }, { pitchBend: { to: f * 0.95, time: len } }), delay: at });
const OWL = { everyMin: 35, everyMax: 110, prob: 0.7, gain: 1, scatter: { near: 28, far: 90, up: 9 }, duration: 0.65, jitter: 0.05, layers: [
  hoot(0, 0.5, 372, 0.32), hoot(1.5, 0.12, 366, 0.24), hoot(1.95, 0.12, 370, 0.26), hoot(2.4, 0.5, 372, 0.32),
] };
// Old metal out in the waste taking the wind: a long low groan, bent, with a beat in it.
const GROAN = { everyMin: 40, everyMax: 130, prob: 0.7, gain: 1.2, scatter: { near: 45, far: 160, up: 8 }, duration: 3.4, jitter: 0.18, layers: [
  tone('sine', 92, 0.32, null, { a: 1.1, d: 0.8, s: 0.6, r: 1.6 }, { pitchBend: { to: 71, time: 3 }, fm: { ratio: 1.41, index: 1.6 } }),
  tone('triangle', 186, 0.07, null, { a: 1.3, d: 0.6, s: 0.5, r: 1.4 }, { pitchBend: { to: 149, time: 3.2 }, vibrato: { rate: 3.1, depth: 4 } }),
  noise(7441, 'brown', { type: 'bandpass', freq: 420, q: 6 }, 0.35, sway(7442, 2.2, 500, 0.5), { a: 1, d: 0.8, s: 0.5, r: 1.4 }),
] };
// Something settling in the ruins, far off: one dull fall and a little after it.
const SETTLE = { everyMin: 50, everyMax: 150, prob: 0.7, gain: 0.65, scatter: { near: 60, far: 200 }, duration: 0.5, jitter: 0.25, layers: [
  noise(7451, 'brown', { type: 'lowpass', freq: 240, q: 0.8 }, 1, null, hit(0.01, 0.4, 0.5)),
  { ...noise(7453, 'brown', { type: 'lowpass', freq: 420, q: 0.8 }, 0.5, null, hit(0.01, 0.2, 0.3)), delay: 0.42 },
  { ...noise(7455, 'pink', { type: 'bandpass', freq: 1300, q: 1 }, 0.12, null, hit(0.05, 0.6, 0.6)), delay: 0.5 },
] };
// Sand and grit lifted and let go.
const SIFT = { everyMin: 9, everyMax: 28, prob: 0.7, gain: 1.3, scatter: { near: 5, far: 22 }, duration: 2.4, jitter: 0.25, layers: [
  noise(7461, 'white', { type: 'bandpass', freq: 5200, q: 0.8 }, 0.2, sway(7462, 5, 500, 0.5), { a: 0.9, d: 0.7, s: 0.4, r: 1 }),
] };
const CALLER = (key, n, lufs, every, scatter, gain = 1) => ({ everyMin: every[0], everyMax: every[1], prob: 0.6, gain, pick: true, jitter: 0, scatter, duration: 3, layers: takes(key, n, lufs) });
const HAWK = CALLER('hawk', 4, -20, [50, 160], { near: 40, far: 130, up: 50 }, 1.6);
const SONG = CALLER('robin', 8, -22, [7, 24], { near: 10, far: 42, up: 9 }, 2.2);
const SPARROWS = CALLER('sparrow', 10, -23, [9, 30], { near: 7, far: 26, up: 5 }, 1.8);
const GULLS = CALLER('gull', 4, -21, [16, 55], { near: 24, far: 90, up: 25 }, 1.6);
// The wildlands' own: a raven going over, coyotes after dark, near ones answering and a pack a long way off.
const RAVEN = CALLER('raven', 5, -21, [40, 130], { near: 25, far: 90, up: 30 }, 1.2);
const COYOTE = CALLER('coyote', 5, -22, [45, 150], { near: 70, far: 200, up: 4 }, 1.3);
const PACK = { ...CALLER('coyote_pack', 4, -23, [100, 280], { near: 160, far: 320, up: 6 }, 1), duration: 10 };
// A camp built of scrap: a hung sign, sheeting pulling at its ropes, bits of metal strung up to ring.
const SIGN = CALLER('sign_creak', 5, -24, [9, 30], { near: 6, far: 26, up: 4 }, 1.4);
const SHEET = { ...CALLER('sheet_flap', 5, -25, [10, 32], { near: 7, far: 28, up: 4 }, 1.4), duration: 3.5 };
const CHIME = { ...CALLER('scrap_chime', 3, -26, [18, 60], { near: 9, far: 34, up: 4 }, 1.3), duration: 5 };
const GULLS_LATE = { ...GULLS, everyMin: 50, everyMax: 160 };   // most of them have gone to roost

// Each kind of ground by day, in the hours the light goes (and before it comes), and at night. `insects: false` is the same
// ground without them, for a winter.
const LAND = {
  waste: { layers: [AIR(7401, 0.07, 260), rec('wind_breeze', -27), rec('wind_tunnel', -31), broad(noise(7403, 'brown', { type: 'lowpass', freq: 120, q: 0.7 }, 0.04, sway(7404, 0.05, 300, 0.5)))],
    day: [SIFT, GROAN, SETTLE, RUSTLE(0.6, 3400), HAWK, RAVEN], dusk: [SIFT, GROAN, SETTLE, RUSTLE(0.6, 3400), COYOTE], night: [SIFT, GROAN, SETTLE, RUSTLE(0.7, 3400), COYOTE, PACK], insects: { night: CRICKETS(0.0135, true).slice(0, 2) } },
  // ⚠ ASH IS NEARLY EMPTY, as its rooms say: wind with nothing to blow against, grit, and once in a while a bird. No insects
  // and nothing that howls. The mountain over it is the page's (client/game/js/panels/mountain-audio.js).
  ash: { layers: [AIR(7413, 0.06, 220), rec('wind_tunnel', -27), rec('wind_breeze', -31), broad(noise(7415, 'brown', { type: 'lowpass', freq: 110, q: 0.7 }, 0.045, sway(7416, 0.05, 300, 0.5)))],
    day: [SIFT, SETTLE, { ...RAVEN, everyMin: 90, everyMax: 260 }], dusk: [SIFT, SETTLE, RUSTLE(0.4, 3800)], night: [SIFT, SETTLE], insects: {} },
  // the white flats round hot water: mud working, and steam. (The water itself doesn't stir, so it's `ash`.)
  vents: { layers: [AIR(7417, 0.05, 260), rec('mud_pots', -26), rec('wind_breeze', -31)],
    day: [STEAM, SIFT, SETTLE], dusk: [STEAM, SIFT], night: [STEAM], insects: {} },
  // people living in scrap out in the waste. ⚠ No dogs: the Houndyard's are silent, and say so.
  camp: { layers: [AIR(7419, 0.05, 280), rec('bonfire', -27), rec('wind_breeze', -29)],
    day: [SIGN, SHEET, CHIME, CLANK, RAVEN], dusk: [SIGN, SHEET, CHIME, CLANK, COYOTE], night: [SIGN, SHEET, CHIME, COYOTE, PACK], insects: {} },
  woods: { layers: [AIR(7405, 0.085, 380), rec('leaves', -25), rec('wind_breeze', -31)],
    day: [SONG, SPARROWS, RUSTLE(), CREAK], dusk: [SONG, RUSTLE(), CREAK, OWL], night: [OWL, CREAK, RUSTLE()], insects: { dusk: CRICKETS(0.015), night: CRICKETS(0.022), dayOne: [BUZZ] } },
  open: { layers: [AIR(7407, 0.06, 340), rec('wind_breeze', -26), rec('leaves', -32)],
    day: [SPARROWS, RUSTLE(0.6, 3000), HAWK], dusk: [RUSTLE(0.6, 3000), OWL], night: [RUSTLE(0.7, 3000), OWL], insects: { dusk: CRICKETS(0.017), night: CRICKETS(0.024), dayOne: [RASP, BUZZ] } },
  coast: { layers: [AIR(7409, 0.115, 420), rec('ocean', -25), rec('wind_breeze', -29)],
    day: [GULLS, SIFT], dusk: [GULLS_LATE, SIFT], night: [SIFT], insects: { night: CRICKETS(0.0095).slice(0, 2) } },
};
export const LAND_BEDS = {};
for (const [kind, L] of Object.entries(LAND)) for (const part of ['day', 'dusk', 'night']) for (const bugs of [true, false]) {
  const id = `amb_land_${kind}_${part}${bugs ? '' : '_cold'}`, I = bugs ? L.insects : {};
  LAND_BEDS[`${kind}_${part}${bugs ? '' : '_cold'}`] = bed(id, all(L.layers, I[part] || []), [...L[part], ...(part === 'day' ? I.dayOne || [] : [])]);
}
// Which land a zone's ambient theme is.
export const LAND_THEMES = new Map([['wasteland', 'waste'], ['forest', 'woods'], ['outdoors', 'open'], ['coast', 'coast']]);
// And the waste is several places: what's underfoot says which, and a pool of room lines that's somebody's town.
const WASTE_GROUND = new Map([['ash', 'ash'], ['basalt', 'ash'], ['deadwood', 'ash'], ['hotspring', 'ash'], ['sinter', 'vents']]);
const CAMP_POOLS = new Set(['scarletwastes_tank_row']);
export function landKindFor(theme, flags = null) {
  const kind = LAND_THEMES.get(theme) || null;
  if (kind !== 'waste' || !flags) return kind;
  return CAMP_POOLS.has(flags.ambient_pool) ? 'camp' : WASTE_GROUND.get(flags.terrain) || kind;
}
export function landPartFor(hour) {
  const h = ((hour % 24) + 24) % 24;
  return h >= 7.5 && h < 18.5 ? 'day' : h >= 20.5 || h < 5 ? 'night' : 'dusk';
}
export function landBedKeyFor(theme, hour, season = 'summer', flags = null) {
  const kind = landKindFor(theme, flags);
  return kind ? `${kind}_${landPartFor(hour)}${season === 'winter' ? '_cold' : ''}` : null;
}

// The ambient themes that are a city's streets (zones.ambient_theme).
export const CITY_THEMES = new Set(['city', 'urban', 'residential', 'waterfront']);
// The city by the hour: quietest at four in the morning, full in the day.
// Which bed the hour gets: night from 22:00, morning from 05:00 (the dawn chorus starts before
// sunrise), day from 09:00.
export function cityPeriodFor(hour) {
  const h = ((hour % 24) + 24) % 24;
  return h >= 22 || h < 5 ? 'night' : h < 9 ? 'morning' : 'day';
}
const PERIOD_BED = { night: 'city_night', morning: 'city_morning', day: 'city' };
export const cityBedKeyFor = (hour) => PERIOD_BED[cityPeriodFor(hour)];
export function cityGainFor(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 7 && h < 20) return 1;
  if (h >= 1 && h < 5) return 0.4;
  return 0.65;
}
