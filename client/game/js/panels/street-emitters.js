// WHAT THE BUILDINGS ROUND YOU SOUND LIKE, on foot: a substation's hum, a laundry turning over, music through a bar's
// wall, a kitchen's fan, a gutter in the rain, the trees in a wind (foot-sound.js, a few times a second, on the page).
//
// The zone's bed (plugins/audio/soundscape.js) is the whole street at once and the same wherever you stand on it. These
// are places in it: each is one quiet loop on the wall of one building, so it comes up as you walk to it, moves round
// you as you go by and is gone at the corner. They're chosen from the same map cells GLASS draws, by the kind of
// building it is and never by which one, so nothing's sent and a new building of a kind already sounds.
//
// ⚠ QUIET, AND FEW. MAX of them at once, the nearest that count, each well under the bed: it's what you notice when you
// stop. One has a voice of its own off its tile (`hum`), so a row of shopfronts isn't one fridge six times.
import { fieldBed, fieldCall, FIELD } from '../../../shared/field-recordings.js';
import { seatSpot } from './seat-audio.js';

const AE = () => globalThis.AudioEngine;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// ── the parts ────────────────────────────────────────────────────────────────
const ON = { a: 0.9, d: 0, s: 1, r: 0.9 };
const air = (seed, colour, type, freq, q, gain, extra = {}) => ({ waveform: 'noise', noiseMix: 1, noise: colour, noiseSeed: seed, filter: { type, freq, q }, adsr: ON, gain, ...extra });
const hum = (freq, gain, waveform = 'sine', extra = {}) => ({ waveform, freq, adsr: ON, gain, ...extra });
const tick = (freq, d, gain, extra = {}) => ({ waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq, q: 3 }, adsr: { a: 0.001, d, s: 0, r: d }, gain, ...extra });
const ring = (freq, d, gain, extra = {}) => ({ waveform: 'triangle', freq, adsr: { a: 0.001, d, s: 0, r: d }, gain, ...extra });
const takes = (key, lufs, extra) => (FIELD[key]?.slices || []).map((_, i) => fieldCall(key, i, lufs, extra));
const wander = (seed, rate, amount) => [{ id: 'w', type: 'rand', rate, smooth: true, seed, to: [{ param: 'amp', amount }] }];
const dull = (freq) => ({ filter: { type: 'lowpass', freq, q: 0.6 } });

// ── the kinds ────────────────────────────────────────────────────────────────
// `types`: the building types that have it. `cue(k, seed)`: its loop, `k` its own pitch (0.92 to 1.08). `at(hour)`: how
// much of it there is by the hour, 0 to 1. `few`: only one building in so many has one, by its tile. `lev`: what brings
// its loop, then each of its one-shots, to about -22 LUFS beside it (measured in a browser), so `gain` alone says which
// kind is louder than which.
const day = (from, to, off = 0) => (h) => ((from < to ? h >= from && h < to : h >= from || h < to) ? 1 : off);
export const KINDS = {
  mains: { types: 'power substation dynamo infra cooling_plant', gain: 1, lev: [0.63, 1.6], at: () => 1, cue: (k) => ({
    layers: [hum(100, 0.13, 'sine'), hum(200, 0.05, 'sawtooth', { filter: { type: 'lowpass', freq: 700, q: 0.7 } }), hum(300.6, 0.025), air(8101, 'white', 'bandpass', 4200, 2, 0.012, { tremolo: { rate: 100, depth: 0.7 } })],
    sparkle: [{ everyMin: 9, everyMax: 40, prob: 0.6, gain: 0.7, jitter: 0, duration: 0.6, pick: true, layers: takes('spark_weld', -24, { rate: 1.05 * k }) }] }) },
  works: { types: 'foundry fabrication slagworks slagworks_1_1 slagworks_0_1 press press_1_1 press_1_0 industrial incinerator hangar assay', gain: 1.1, lev: [0.6, 1.3, 1, 1.4], at: day(6, 21, 0.35), cue: (k, s) => ({
    layers: [air(8111, 'brown', 'lowpass', 190, 0.8, 0.3, { tremolo: { rate: 1.1 * k, depth: 0.35 } }), hum(47 * k, 0.07, 'sawtooth', { filter: { type: 'lowpass', freq: 170, q: 0.8 } }), air(8113, 'pink', 'bandpass', 1500, 1.2, 0.02, { mods: wander(s, 0.4, 0.8) })],
    sparkle: [
      { everyMin: 4, everyMax: 15, prob: 0.7, gain: 0.9, jitter: 0.12, duration: 0.7, layers: [ring(410 * k, 0.4, 0.16), ring(1130 * k, 0.28, 0.07), tick(2100, 0.05, 0.4)] },
      { everyMin: 12, everyMax: 40, prob: 0.6, gain: 0.8, jitter: 0, duration: 1, pick: true, layers: takes('spark_weld', -22) },
      { everyMin: 9, everyMax: 30, prob: 0.6, gain: 0.7, jitter: 0.2, duration: 0.6, layers: [{ ...air(8115, 'white', 'bandpass', 3800, 0.8, 0.25), adsr: { a: 0.01, d: 0.4, s: 0.1, r: 0.3 } }] },
    ] }) },
  cold: { types: 'cold_storage frosthouse frosthouse_1_1 ice_rink_plant_e ice_rink_plant_w fish_works butcher grocery bodega store off_licence dept_store', gain: 0.8, lev: [1.26, 1.6], at: () => 1, cue: (k, s) => ({
    layers: [hum(58 * k, 0.11, 'triangle', { mods: wander(s, 0.08, 0.35) }), hum(116 * k, 0.05, 'sawtooth', { filter: { type: 'lowpass', freq: 420, q: 0.8 } }), air(8121, 'pink', 'bandpass', 620, 0.8, 0.07, { mods: wander(s + 1, 0.08, 0.35) })],
    sparkle: [{ everyMin: 18, everyMax: 60, prob: 0.6, gain: 0.8, jitter: 0.15, duration: 0.5, layers: [tick(900, 0.06, 0.4), { ...hum(74 * k, 0.2), adsr: { a: 0.01, d: 0.3, s: 0, r: 0.2 } }] }] }) },
  laundry: { types: 'laundromat bathhouse', gain: 1, lev: [0.42, 12, 1], at: day(6, 23, 0.1), cue: (k) => ({
    layers: [air(8131, 'brown', 'lowpass', 420, 0.7, 0.26, { tremolo: { rate: 0.85 * k, depth: 0.7 } }), hum(88 * k, 0.05, 'triangle'), air(8133, 'pink', 'bandpass', 1500, 0.7, 0.05)],
    sparkle: [
      { everyMin: 0.9, everyMax: 1.5, prob: 0.55, gain: 0.6, jitter: 0.2, duration: 0.15, layers: [tick(1700, 0.03, 0.2), ring(2300 * k, 0.05, 0.03)] },
      { everyMin: 10, everyMax: 30, prob: 0.6, gain: 0.8, jitter: 0.2, duration: 1.4, layers: [{ ...air(8135, 'white', 'highpass', 2600, 0.6, 0.14), adsr: { a: 0.08, d: 0.8, s: 0.2, r: 0.6 } }] },
    ] }) },
  // music and a crowd with a wall in front of them: the kick and the bass get through, the rest is a murmur
  venue: { types: 'bar sports_bar honkytonk nightclub club casino shebeen members_club pool_hall concert_hall', gain: 1.1, lev: [0.6, 2], at: (h) => (h >= 20 || h < 2 ? 1 : h >= 16 || h < 4 ? 0.55 : 0.12), cue: (k, s) => { const bpm = 96 + (s % 5) * 8, beat = bpm / 60; return {
    layers: [
      hum(52 * k, 0.24, 'sine', { mods: [{ id: 'k', type: 'seq', rate: beat * 4, steps: [1, -0.4, -1, -1], glide: true, to: [{ param: 'amp', amount: 1 }] }] }),
      hum(78 * k, 0.12, 'sawtooth', { filter: { type: 'lowpass', freq: 210, q: 1 }, mods: [{ id: 'p', type: 'seq', rate: beat, steps: [0, 0, 3, 3, -2, -2, 5, 3].map((n) => n / 12), to: [{ param: 'pitch', amount: 1200 }] }, { id: 'g', type: 'seq', rate: beat * 2, steps: [1, -0.6, 0.6, -1, 0.8, -0.2], glide: true, to: [{ param: 'amp', amount: 0.9 }] }] }),
      fieldBed('street_people', -27, { ...dull(760), adsr: ON }) ],
    sparkle: [{ everyMin: 14, everyMax: 45, prob: 0.6, gain: 0.8, jitter: 0, duration: 3, pick: true, layers: [...takes('studio_laugh_small', -26, dull(900)), ...takes('studio_laugh_soft', -26, dull(900)), ...takes('studio_ooh', -28, dull(800))] }] }; } },
  kitchen: { types: 'diner chip_shop noodle_bar coffee_shop soup_kitchen frank_stand peanut_roaster', gain: 0.9, lev: [1.45, 4, 3.2], at: day(6, 23, 0.12), cue: (k, s) => ({
    layers: [air(8151, 'pink', 'bandpass', 480, 0.7, 0.13), hum(147 * k, 0.03, 'triangle'), air(8153, 'white', 'highpass', 4300, 0.6, 0.018, { mods: [{ id: 'f', type: 'rand', rate: 40, density: 0.5, seed: s, to: [{ param: 'amp', amount: 0.9 }] }] })],
    sparkle: [
      { everyMin: 5, everyMax: 18, prob: 0.7, gain: 0.7, jitter: 0.25, duration: 0.3, layers: [ring(2900 * k, 0.12, 0.08), ring(4700 * k, 0.07, 0.04), tick(5200, 0.012, 0.18)] },
      { everyMin: 11, everyMax: 35, prob: 0.6, gain: 0.7, jitter: 0.2, duration: 0.4, layers: [ring(820 * k, 0.22, 0.12), tick(1500, 0.03, 0.3), { ...tick(1700, 0.03, 0.2), delay: 0.16 }] },
    ] }) },
  bench: { types: 'truck_depot fuel_yard hardware blade_shop cobbler vehicle_pound junkyard container_yard freight_office warehouse gun_shop', gain: 0.9, lev: [3.35, 2.2, 6.5], at: day(7, 19, 0.08), cue: (k, s) => ({
    layers: [hum(43 * k, 0.05, 'sawtooth', { filter: { type: 'lowpass', freq: 200, q: 0.8 }, mods: wander(s, 0.12, 0.5) }), air(8161, 'pink', 'bandpass', 720, 0.8, 0.045)],
    sparkle: [
      // a hammer, two to four of them
      { everyMin: 6, everyMax: 24, prob: 0.7, gain: 0.9, jitter: 0.1, duration: 0.3, layers: [0, 0.42, 0.85].flatMap((at) => [{ ...ring(690 * k, 0.16, 0.16), delay: at }, { ...tick(2300, 0.02, 0.4), delay: at }]) },
      // a ratchet
      { everyMin: 13, everyMax: 40, prob: 0.6, gain: 0.7, jitter: 0.15, duration: 0.05, layers: Array.from({ length: 8 }, (_, i) => ({ ...tick(3400, 0.008, 0.28), delay: i * 0.055 })) },
    ] }) },
  glasshouse: { types: 'greenhouse vertical_farm winter_garden palm_house_0_0 palm_house_1_1 fern_house_0_0 fern_house_1_1', gain: 0.8, lev: [1.4], at: () => 1, cue: (k) => ({
    layers: [air(8171, 'pink', 'bandpass', 340, 0.8, 0.13, { tremolo: { rate: 5.3 * k, depth: 0.2 } }), fieldBed('pipe_water', -31, { filter: { type: 'highpass', freq: 500, q: 0.6 }, adsr: ON })] }) },
  pumps: { types: 'pumping_station water_tower hydro water_seller', gain: 0.9, lev: [0.64], at: () => 1, cue: (k) => ({
    layers: [hum(64 * k, 0.12, 'triangle', { tremolo: { rate: 2.2 * k, depth: 0.5 } }), air(8181, 'brown', 'lowpass', 300, 0.8, 0.12, { tremolo: { rate: 2.2 * k, depth: 0.5 } }), fieldBed('pipe_flow', -28, { ...dull(1800), adsr: ON })] }) },
  // ropes and rigging: nothing till there's a wind on it
  quay: { types: 'wharf pier boathouse boatshed harbour_yard landing_stage pontoon fish_quay fuel_dock quay_crane', gain: 1, lev: [1.1, 3, 3.4], at: () => 1, wind: true, cue: (k) => ({
    layers: [fieldBed('lap_soft', -27, { adsr: ON })],
    sparkle: [
      { everyMin: 3, everyMax: 11, prob: 0.7, gain: 0.9, jitter: 0.12, duration: 0.9, layers: [{ waveform: 'sawtooth', freq: 38 * k, filter: { type: 'bandpass', freq: 760, q: 6 }, pitchBend: { to: 55 * k, time: 0.8 }, adsr: { a: 0.12, d: 0.4, s: 0.5, r: 0.25 }, gain: 0.7 }] },
      { everyMin: 2, everyMax: 9, prob: 0.6, gain: 0.7, jitter: 0.06, duration: 0.3, layers: [ring(1870 * k, 0.22, 0.07), { ...ring(1870 * k, 0.2, 0.05), delay: 0.21 }, { ...ring(1870 * k, 0.2, 0.06), delay: 0.38 }] },
    ] }) },
  // a flat's air handling on the wall, and a television in the evening through somebody's window
  homes: { types: 'apartment residential hostel hotel flophouse cascade_block chrome_slab chrome_tower bead_tower torque_tower shell_tower glass_prism lens_hall office corporate_office civic', gain: 0.75, lev: [1.32], few: 3, at: () => 1, cue: (k) => ({
    layers: [air(8191, 'pink', 'bandpass', 390, 0.9, 0.12), hum(119 * k, 0.035, 'triangle'), hum(238 * k, 0.012, 'sine', { vibrato: { rate: 0.4, depth: 3 } })] }) },
  telly: { types: 'apartment residential hostel hotel flophouse', gain: 0.8, lev: [2, 3], few: 4, second: true, at: (h) => (h >= 18 && h < 24 ? 1 : 0), cue: () => ({
    layers: [fieldBed('street_people', -33, { filter: { type: 'bandpass', freq: 620, q: 1.2 }, adsr: ON })],
    sparkle: [{ everyMin: 7, everyMax: 22, prob: 0.8, gain: 0.9, jitter: 0, duration: 3, pick: true, layers: ['studio_laugh_small', 'studio_laugh_soft', 'studio_laugh_brief', 'studio_clap_small', 'studio_ooh'].flatMap((key) => takes(key, -27, { filter: { type: 'bandpass', freq: 700, q: 0.9 } })) }] }) },
  // a lit sign: the transformer's buzz and a tube that catches now and then
  neon: { types: 'shop bookmaker tattooist souvenir_shop cinema bar sports_bar honkytonk nightclub casino comic_shop off_licence box_office amusements exchange', gain: 0.7, lev: [5.3, 5], second: true, few: 2, at: day(18, 6), cue: (k) => ({
    layers: [hum(120, 0.05, 'sawtooth', { filter: { type: 'bandpass', freq: 2300 * k, q: 1.6 } }), hum(240, 0.012, 'square', { filter: { type: 'bandpass', freq: 3900 * k, q: 3 } })],
    sparkle: [{ everyMin: 5, everyMax: 26, prob: 0.6, gain: 0.8, jitter: 0.1, duration: 0.2, layers: [0, 0.07, 0.19].map((at) => ({ ...tick(4200, 0.012, 0.3), delay: at })) }] }) },
};
// And two that aren't a building's trade: a downpipe running, on any wall when it's raining, and the trees in a wind.
const LEV = { gutter: [1.25], trees: [0.85] };
const GUTTER = (k, s) => ({ layers: [fieldBed('pipe_water', -25, { filter: { type: 'bandpass', freq: 900 * k, q: 0.7 }, adsr: ON }), air(8201, 'white', 'highpass', 2400, 0.6, 0.03, { mods: [{ id: 'f', type: 'rand', rate: 24, density: 0.45, seed: s, to: [{ param: 'amp', amount: 0.9 }] }] })] });
const TREES = () => ({ layers: [fieldBed('leaves', -21, { wide: 0.6, adsr: ON })] });
const GREEN = new Set(['parkland', 'park', 'forest', 'woods', 'garden']), WET = /rain|storm|drizzle/;

const BY_TYPE = new Map();
for (const [kind, K] of Object.entries(KINDS)) for (const t of K.types.split(' ')) { const e = BY_TYPE.get(t) || []; e.push(kind); BY_TYPE.set(t, e); }
export const kindsOf = (type) => BY_TYPE.get(type) || [];

// ── which of them, and how loud ──────────────────────────────────────────────
const REACH = 3.6, KEEP = 0.8, MAX = 6, MAX_SMALL = 3, WALL = 0.33;   // tiles, tiles, loops, loops on a phone, tiles
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };
// Everything worth hearing round [x, y] (absolute tiles), loudest first. `cell(x, y)` a map cell by absolute tile.
export function emittersNear(cell, x, y, { hour = 12, weather = 'clear', windKph = 0, max = MAX, had = null, own = null } = {}) {
  const cx = Math.round(x), cy = Math.round(y), r = Math.ceil(REACH + KEEP), found = [], wet = WET.test(weather), blow = clamp01((windKph - 6) / 40);
  const add = (kind, ix, iy, level, at) => {
    const d = Math.hypot(at[0] - x, at[1] - y), id = kind + ':' + ix + ',' + iy;
    if (level > 0.02 && d < REACH + (had?.has(id) ? KEEP : 0)) found.push({ id, kind, seed: hash(ix, iy, 9) & 0xffff, level, at, d, w: level / (0.25 + d) });
  };
  for (let iy = cy - r; iy <= cy + r; iy++) for (let ix = cx - r; ix <= cx + r; ix++) {
    const c = cell(ix, iy);
    if (!c || (own && own[0] === ix && own[1] === iy)) continue;   // (`own`: the building you're in, whose rooms have their own sound)
    // on the wall of it nearest you, so it slides along the front as you walk past
    const wall = [Math.max(ix - WALL, Math.min(ix + WALL, x)), Math.max(iy - WALL, Math.min(iy + WALL, y))];
    if (c.bt && !c.mark) {
      for (const kind of kindsOf(c.bt)) {
        const K = KINDS[kind];
        if (K.few && hash(ix, iy, kind.length) % K.few) continue;
        add(kind, ix, iy, K.gain * K.at(hour) * (K.wind ? 0.3 + 0.7 * blow : 1), wall);
      }
      if (wet) add('gutter', ix, iy, 0.8, [ix + (hash(ix, iy, 3) & 1 ? WALL : -WALL), iy + (hash(ix, iy, 4) & 1 ? WALL : -WALL)]);
    } else if (GREEN.has(c.biome) && blow > 0) add('trees', ix, iy, blow, [Math.max(ix - 0.45, Math.min(ix + 0.45, x)), Math.max(iy - 0.45, Math.min(iy + 0.45, y))]);
  }
  found.sort((a, b) => b.w - a.w);
  // two of a kind at most, and never two from tiles that touch: a works over nine tiles is one works
  const out = [];
  for (const e of found) {
    const same = out.filter((o) => o.kind === e.kind);
    if (same.length >= 2 || same.some((o) => Math.hypot(o.at[0] - e.at[0], o.at[1] - e.at[1]) < 1.6)) continue;
    out.push(e);
    if (out.length >= max) break;
  }
  return out;
}
export function emitterCue(kind, seed) {
  const k = 0.92 + (seed % 17) / 100, q = kind === 'gutter' ? GUTTER(k, seed) : kind === 'trees' ? TREES() : KINDS[kind].cue(k, seed);
  const [loop, ...shots] = KINDS[kind]?.lev || LEV[kind];
  return { gain: 1, whole: true, layers: q.layers.filter(Boolean).map((l) => ({ ...l, gain: (l.gain ?? 1) * loop })),
    ...(q.sparkle ? { sparkle: q.sparkle.map((s, i) => ({ ...s, gain: (s.gain ?? 1) * (shots[i] ?? 1) })).filter((s) => s.layers.length) } : {}) };
}

// ── playing them ─────────────────────────────────────────────────────────────
const LOOK_MS = 450, MOVE_MS = 90, SHUT_IN = 0.12;
export function createStreetEmitters() {
  const on = new Map();   // id -> { level, at }
  let looked = 0, moved = 0;
  const lid = (id) => 'near-' + id;
  function stop() { for (const id of on.keys()) try { AE()?.stopLoop?.(lid(id)); } catch { /* no audio */ } on.clear(); looked = 0; }
  // `s`: { cell, x, y, own, hour, weather, windKph, open, blocked(at) }, `at` [x, y, z] in tiles; `open` as whereYouAre has it
  function frame(s, now = performance.now()) {
    const A = AE();
    if (!A?.loopSound) return;
    if (!(s.open > SHUT_IN) || !s.cell) { if (on.size) stop(); return; }
    if (now - looked >= LOOK_MS) {
      looked = now;
      const small = globalThis.matchMedia?.('(pointer: coarse)')?.matches, list = emittersNear(s.cell, s.x, s.y, { ...s, max: small ? MAX_SMALL : MAX, had: on }), want = new Map(list.map((e) => [e.id, e]));
      for (const id of [...on.keys()]) if (!want.has(id)) { try { A.stopLoop?.(lid(id)); } catch { /* no audio */ } on.delete(id); }
      for (const e of list) {
        const had = on.get(e.id), pos = seatSpot(e.at[0], e.at[1], 0.12);
        if (!pos) continue;
        if (!had) {
          const config = emitterCue(e.kind, e.seed), ids = config.layers.map((l) => l.sample).filter(Boolean);
          try {
            if (ids.length) A.preloadSamples?.(ids);
            A.loopSound({ id: lid(e.id), category: 'ambient', priority: 1, config }, { position: pos, ref: 0.16, rolloff: 1.15, maxDistance: 8, whole: true, gain: e.level, outside: true, air: 1, doppler: false, occlusion: s.blocked?.([...e.at, 0.12]) || 0 });
          } catch { continue; }
          on.set(e.id, { level: e.level, at: e.at });
        } else {
          had.at = e.at;
          if (Math.abs(had.level - e.level) > 0.03) { had.level = e.level; try { A.setLoopGain?.(lid(e.id), e.level, 2); } catch { /* no audio */ } }
        }
      }
    }
    if (now - moved < MOVE_MS) return;
    moved = now;
    for (const [id, e] of on) {
      const pos = seatSpot(e.at[0], e.at[1], 0.12);
      if (pos) try { A.moveLoop?.(lid(id), pos, null, s.blocked?.([...e.at, 0.12]) || 0); } catch { /* no audio */ }
    }
  }
  return { frame, stop, on };
}
