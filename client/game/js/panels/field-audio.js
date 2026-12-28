// FIELD AUDIO: the recorded sea and the recorded birds, placed where they are in a GLASS view.
//
// The recordings are client/shared/field-recordings.js (CC0, built by
// scripts/audio/build-field-recordings.mjs). They reach SIREN as `sample` layers inside an ordinary
// cue, so they take the same positioned path as everything else in a seat: seatSpot() turns a world
// tile into the seat's frame, and the panner and doppler do the rest. Free look is the case this is
// for: no vehicle, so the camera is all there is, and the shore and the birds have to be where the
// picture says they are.
//
// THE SHORE. One voice: the nearest stretch of water that touches land within SHORE_R of the eye,
// positioned on that water. What it plays follows the waves the picture draws (SURF_LADDER): a
// blend of recordings from a glassy lap to a storm sea, picked by the wave height there, with each
// breaking wave heard as hard as it is tall. A quay (water against a building or a road) laps, then
// slaps the wall. The loops move with the eye and are let go when there's no shore in range or the
// view stops painting.
//
// THE BIRDS. birdCue() takes the cue procedural-sfx.js makes (still the one the server's seeded
// events agree with) for its timing and placing only, and swaps its layers for a recorded CC0 call
// of the species. Birds never sound through the FM synth: a species with no recording is silent.
//
// ⚠ NEVER LOAD-BEARING. Every call here is wrapped by its caller; a missing engine, a failed fetch
// or a seat that isn't live means silence or the synth, never a thrown frame.

import { FIELD, fieldBed, fieldCall, fieldIds } from '../../../shared/field-recordings.js';
import { seatSpot, seatLive } from './seat-audio.js';
import { seaClock, seaSurfPhaseAt, seaRoll, seaWind, seaHsFor, seaAmpsFor, SEA_ROLL, SEA_TILE_M } from '../../../shared/sea-swell.js';

const AE = () => (typeof window !== 'undefined' ? window.AudioEngine : null);

// Which recordings each species calls with. Several each, so a flock isn't one bird on repeat.
export const BIRD_FIELD = {
  goose: ['goose', 'goose', 'goose_chatter'],
  gull: ['gull', 'gull_single', 'gull_trill', 'gulls'],
  pigeon: ['pigeon'],
  songbird: ['sparrow', 'robin'],
  hawk: ['hawk'],
  vulture: ['vulture'],
  heron: ['heron'],
  duck: ['duck', 'duck_b'],
};
// LUFS a call is levelled to (momentary max)
const CALL_LUFS = -16;

// ⚠ FETCHED WHEN HEARD, NOT ALL AT THE FIRST FRAME. preload() used to ask for every bird call, surf ladder and
// crash at once, the first time any of these ran: about 3 MB of recordings through /api/audio/samples (a database
// read each) 1.7 s after a login, beside the city's own loading, for a player stood indoors in the In Between who
// hears none of them. Now a species' calls load with its first call and the shore's set once a shore is in range.
// A recording that isn't in yet plays its synth stand-in (audio-engine.js loadField), so nothing goes silent.
const _asked = new Set();
function preloadKeys(keys) {
  const ae = AE();
  if (!ae?.preloadSamples) return;
  const want = keys.filter((k) => FIELD[k] && !_asked.has(k));
  if (!want.length) return;
  for (const k of want) _asked.add(k);
  ae.preloadSamples(fieldIds(want));
}
const SHORE_KEYS = () => [...Object.values(SHORE_FIELD).map((s) => s[0]), ...SURF_LADDER.map((s) => s[0]), ...QUAY_LADDER.map((s) => s[0]), ...SURF_CRASH.map((s) => s[0])];
const preloadShore = () => preloadKeys(SHORE_KEYS());

// A bird's cue with its layers replaced by a recorded call of its species. `seed` picks the
// recording and the call, so the same burst picks the same one. Null for a species with no
// recording: there's no synth stand-in.
export function birdCue(cue, sp, seed = 0) {
  preloadKeys(BIRD_FIELD[sp] || []);
  const keys = BIRD_FIELD[sp];
  if (!cue?.config || !keys?.length) return null;
  const h = Math.abs(seed | 0);
  const call = fieldCall(keys[h % keys.length], h >> 3, CALL_LUFS, { rate: 0.94 + ((h >> 7) % 13) / 100 });
  if (!call) return null;
  return { ...cue, config: { ...cue.config, layers: [call], duration: call.length / call.rate } };
}

// ── the shore ──────────────────────────────────────────────────────────────────────────────────
const SHORE_R = 7;           // tiles: about 125 m, past which surf is under the city
const SHORE_ID = 'field:shore';   // each rung of the ladder is its own loop, SHORE_ID + ':' + key
const SHORE_MS = 400;        // how often the nearest shore is looked for
const STALE_MS = 1500;       // no frame for this long and the voice goes
const FADE_S = 2.5;          // how long a step between rungs takes
// kind -> [recording, LUFS]. The ROOM path (room-outdoors.js, room-sound.js) still picks by kind.
const SHORE_FIELD = { quay: ['harbour_lap', -22], calm: ['surf_beach', -20], fresh: ['ocean', -19], rough: ['surf_rocks', -17] };
const SH = { at: 0, last: 0, loops: new Map(), pos: null, dog: null, best: null, fp: null,
  hi: -Infinity, lo: Infinity, since: 0, hw1: null, hw2: null, lastCrash: 0, hs: 0 };

// ── THE SURF LADDER ────────────────────────────────────────────────────────────────────────────
// The surf bed follows the waves the picture draws, not the wind: its input is the significant wave
// height (m) at the shore, the sea state's Hs (sea-swell.js seaAmpsFor, off the wind sea's own
// reservoir, so a squall roughens it in a minute and a lull lets it down over two) times the
// shelter there (land upwind keeps a lee shore flat, as gl/water.js draws it). Each rung is the
// whole sound at its own Hs; between two rungs both play, crossfaded at equal power on a log scale
// of height, so a building storm walks up the ladder with no step anywhere. A rung whose recording
// isn't built is left out and its neighbours close up.
// [recording, Hs (m) at which it's the whole sound, LUFS]
export const SURF_LADDER = [
  ['lap_soft', 0.04, -28],     // glass: water barely moving against the sand
  ['harbour_lap', 0.1, -25],   // lapping
  ['wavelets', 0.25, -23],     // small waves running up a beach
  ['surf_beach', 0.5, -21],    // an ordinary day's surf
  ['ocean', 0.85, -19.5],       // a fresh sea
  ['surf_rocks', 1.3, -18],    // rough, breaking hard
  ['surf_heavy', 1.9, -16.5],  // heavy shore break
  ['surf_storm', 2.5, -15],    // a storm sea pounding in: the top of the scale is Hs 2.6 m (45 kt over glSeaFetch's 50 km)
];
// A quay doesn't break: the water laps, then slaps the wall harder as the chop gets up.
export const QUAY_LADDER = [['lap_soft', 0.04, -28], ['harbour_lap', 0.25, -23], ['quay_slap', 1.2, -20]];

/** Each rung's share for a wave height `hs` (m), as [{ key, lufs, w }] (w the loop's gain, 0..1). */
export function surfMix(hs, ladder = SURF_LADDER) {
  const rungs = ladder.filter((r) => FIELD[r[0]]?.loop);
  if (!rungs.length) return [];
  const x = Math.log(Math.max(hs, 0.005));
  const at = (r, w) => ({ key: r[0], lufs: r[2], w });
  const x0 = Math.log(rungs[0][1]);
  // Under the softest rung it fades toward a dead calm: gone a factor of four lower.
  if (x <= x0) { const f = 1 + (x - x0) / Math.log(4); return f > 0.02 ? [at(rungs[0], f)] : []; }
  for (let i = 0; i + 1 < rungs.length; i++) {
    const a = Math.log(rungs[i][1]), b = Math.log(rungs[i + 1][1]);
    if (x > b) continue;
    const t = (x - a) / (b - a);
    return [at(rungs[i], Math.cos(t * Math.PI / 2)), at(rungs[i + 1], Math.sin(t * Math.PI / 2))].filter((m) => m.w > 0.02);
  }
  return [at(rungs[rungs.length - 1], 1)];
}

// The wave height (m) at a shore from what the caller hands over: a sea object off GLASS's sea
// state, or (an older caller) the wind in kph through the same JONSWAP curve.
function shoreHs(sea, shelter = 1) {
  if (sea && typeof sea === 'object') return (sea.hs || 0) * shelter;
  return seaHsFor((+sea || 0) * 0.54, 50000) * shelter;
}

// ── THE WAVES BREAKING ─────────────────────────────────────────────────────────────────────────
// The bed above is the surf as a whole. On top of it, each wave that breaks on the nearest open shore
// is heard as it goes over: a crash when the lip falls (the swell's phase at that shore crossing
// LIP_PH, where gl/sea-lip.js draws the lip), then the hiss of the wash running up the sand and
// draining back. Timed off the same swell the picture draws, so the sound lands with the wave.
//
// ⚠ EACH CRASH IS AS BIG AS ITS OWN WAVE. The swell is a peak and two sidebands, so its waves come in
// sets: a run of bigger ones every few minutes and smaller ones between. The height at the shore is
// sampled every frame (the roll and the wind sea, exactly what the mesh displaces, times the shelter)
// and the crest-to-trough since the last crash is that wave's height. The wind sea's own crests
// passing the shore are the smaller spills between the swell's breaks.
const LIP_PH = -0.2;
const ROLL_PERIOD_MS = 2 * Math.PI / SEA_ROLL.w * 1000;
// How hard a wave of `m` metres breaks: nothing under 15 cm, all of it at 3.5 m (a storm set's biggest).
const crashK = (m) => Math.max(0, Math.min(1, Math.log(Math.max(m, 0.15) / 0.15) / Math.log(3.5 / 0.15)));
// Recorded breaks by size: [recording, the k it's for, LUFS at that k]. The nearest built one plays.
export const SURF_CRASH = [['crash_small', 0.15, -22], ['crash_big', 0.55, -18], ['crash_storm', 0.9, -14]];
function crashCall(k, seed) {
  let best = null;
  for (const c of SURF_CRASH) if (FIELD[c[0]]?.slices?.length && (!best || Math.abs(c[1] - k) < Math.abs(best[1] - k))) best = c;
  if (!best) return null;
  // a bigger wave than the recording was is a little lower and louder; a smaller one higher and quieter
  const d = k - best[1];
  return fieldCall(best[0], seed, best[2] + 8 * d, { rate: Math.max(0.8, Math.min(1.2, 1 - 0.25 * d + ((seed % 7) - 3) / 100)) });
}
const crashCue = (k, seed, rec) => ({ category: 'ambient', priority: 3, config: { duration: Math.max(3.2 + 1.2 * k, rec ? rec.length / rec.rate : 0), layers: [
  ...(rec ? [rec] : []),
  // The lip landing: a broad noise thump that opens and closes as the water hits.
  { waveform: 'noise', noise: 'pink', noiseMix: 1, filter: { type: 'lowpass', freq: 400 + 500 * k, q: 0.7, to: 2400 + 1800 * k, time: 0.18 },
    adsr: { a: 0.03, d: 0.9 + 0.5 * k, s: 0.25, r: 1.6 }, gain: (0.55 + 0.35 * k) * (rec ? 0.4 : 1) },
  // Its weight: low and short, more of it in a big sea. Kept under a recording: it's the thump you feel.
  { waveform: 'noise', noise: 'brown', noiseMix: 1, filter: { type: 'lowpass', freq: 160 - 50 * k, q: 0.9 }, adsr: { a: 0.02, d: 0.6 + 0.6 * k, s: 0, r: 0.4 + 0.6 * k }, gain: 0.5 * k * k },
  // The white water churning after it: bright noise that tumbles (a slow tremolo) and fades.
  { waveform: 'noise', noise: 'white', noiseMix: 1, filter: { type: 'bandpass', freq: 2600, q: 0.6 }, tremolo: { rate: 7 + (seed % 5), depth: 0.35 },
    adsr: { a: 0.15, d: 1.6 + k, s: 0.1, r: 1.2 }, gain: (0.22 + 0.18 * k) * (rec ? 0.5 : 1) },
] } });
// A wind-sea crest spilling: the white water without the thump.
const spillCue = (k, seed) => ({ category: 'ambient', priority: 2, config: { duration: 2.4 + k, layers: [
  { waveform: 'noise', noise: 'pink', noiseMix: 1, filter: { type: 'bandpass', freq: 900 + 600 * k, q: 0.5, to: 2200, time: 0.6 }, tremolo: { rate: 5 + (seed % 4), depth: 0.3 },
    adsr: { a: 0.25, d: 1.0 + k, s: 0.15, r: 1.0 }, gain: 0.18 + 0.3 * k },
] } });
// The wash running up the beach and draining back: a hiss that swells and falls over a few seconds.
const washCue = (k) => ({ category: 'ambient', priority: 2, config: { duration: 5 + 2 * k, layers: [
  { waveform: 'noise', noise: 'white', noiseMix: 1, filter: { type: 'highpass', freq: 1800 - 600 * k, q: 0.5, to: 3400, time: 2.5 + k },
    adsr: { a: 1.4, d: 1.2 + k, s: 0.45, r: 2.2 + k }, gain: 0.16 + 0.18 * k },
] } });
let _seed = 1;
function surfBreakFrame(wcx, wcy, sea, now) {
  const ae = AE(), b = SH.best;
  if (!ae?.playSfx || !b || b.quay) { SH.fp = null; return; }
  const u = b.x + 0.5 - wcx, v = b.y + 0.5 - wcy, t = seaClock(Date.now());
  // The heights the mesh displaces by, here: from GLASS's sea when it's handed over, else from Hs.
  const obj = sea && typeof sea === 'object';
  const g = obj && sea.shelterAt ? sea.shelterAt(u, v) : 1;
  let rollA, windA;
  if (obj && (sea.roll > 0 || sea.wind > 0)) { rollA = sea.roll * g; windA = sea.wind * g; }
  else { const a = seaAmpsFor((obj ? 0 : +sea || 0) * 0.54, 1, 50000); rollA = a.roll * g; windA = a.wind * g; }
  if (!(rollA + windA > 1e-5)) { SH.fp = null; return; }
  const hr = seaRoll(u, v, t, rollA), hw = seaWind(u, v, t, windA), h = hr + hw;
  if (h > SH.hi) SH.hi = h;
  if (h < SH.lo) SH.lo = h;
  const at = () => { const pos = seatSpot(b.x, b.y, 0); return pos && { position: pos, ref: 1.2, rolloff: 1.1, maxDistance: SHORE_R * 3, outside: true, air: 1 }; };
  // The wind sea's crest passing: a spill, unless a swell wave has just broken here.
  const w1 = SH.hw1, w2 = SH.hw2;
  SH.hw2 = w1; SH.hw1 = hw;
  if (w1 != null && w2 != null && w1 > w2 && w1 >= hw && w1 > 0.55 * windA && now - SH.lastCrash > 5000) {
    const k = 0.8 * crashK(2 * w1 * SEA_TILE_M);
    const pos = k > 0.05 && at();
    if (pos) { try { ae.playSfx(spillCue(k, _seed++), 1, pos); } catch { /* no audio */ } }
  }
  const fp = seaSurfPhaseAt(u, v, t);
  const was = SH.fp;
  SH.fp = fp;
  // The phase rises through the wave at a fixed point; a crossing of LIP_PH from below is a break.
  // A jump of more than a radian (a new shore, a recentre) isn't a crossing.
  if (was == null || !(was < LIP_PH && fp >= LIP_PH) || fp - was > 1) return;
  // This wave's height: crest to trough since the last break, or (watched for less than most of a
  // period) what the amplitudes say a typical one is.
  const waveM = (now - SH.since > 0.6 * ROLL_PERIOD_MS ? SH.hi - SH.lo : 1.6 * (rollA + windA)) * SEA_TILE_M;
  SH.hi = -Infinity; SH.lo = Infinity; SH.since = now;
  const k = crashK(waveM);
  if (k <= 0) return;
  SH.lastCrash = now;
  const pos = at();
  if (!pos) return;
  const seed = _seed++;
  try {
    ae.playSfx(crashCue(k, seed, crashCall(k, seed)), 1, pos);
    setTimeout(() => { try { ae.playSfx(washCue(k), 1, pos); } catch { /* no audio */ } }, 700 + 500 * k);
  } catch { /* no audio */ }
}

const isWater = (c) => !!c && (c.kind === 'water' || c.biome === 'water');
const isQuay = (c) => !!c && (!!c.bt || !!c.road);

// The nearest water tile that touches land within `r` tiles of (ex, ey), as { x, y, d2, quay }, or
// null. `cell(x, y)` reads the map. Shared with the Room Stage (room-outdoors.js).
export function nearestShore(cell, ex, ey, r = SHORE_R) {
  ex = Math.round(ex); ey = Math.round(ey);
  let best = null;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > r * r || (best && d2 >= best.d2)) continue;
      const x = ex + dx, y = ey + dy, c = cell(x, y);
      if (!isWater(c)) continue;
      let land = 0, quay = 0;
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = cell(x + ox, y + oy);
        if (n && !isWater(n)) { land++; if (isQuay(n)) quay++; }
      }
      if (land) best = { x, y, d2, quay: quay > 0 };
    }
  }
  return best;
}
// Which surf a shore makes in a wind (kph): a quay laps, open shore breaks harder as it gets up.
export const shoreKind = (best, wind) => (best.quay ? 'quay' : wind >= 40 ? 'rough' : wind >= 20 ? 'fresh' : 'calm');
// The stand-in while a recording decodes: a slow wash of pink noise.
const SURF_ALT = { waveform: 'noise', noise: 'pink', noiseMix: 1, alt: true, filter: { type: 'lowpass', freq: 900, q: 0.5 }, tremolo: { rate: 0.12, depth: 0.6 }, adsr: { a: 2, d: 0, s: 1, r: 2 }, gain: 0.25 };
// The surf for a kind: the recording and its stand-in, or null.
export function shoreLayers(kind) {
  const s = SHORE_FIELD[kind], bed = s && fieldBed(s[0], s[1]);
  if (!bed) return null;
  preloadShore();
  return [SURF_ALT, bed];
}

function stopShore() {
  try { for (const key of SH.loops.keys()) AE()?.stopLoop?.(SHORE_ID + ':' + key); } catch { /* no audio */ }
  SH.loops.clear(); SH.pos = null; SH.best = null; SH.fp = null;
  SH.hi = -Infinity; SH.lo = Infinity; SH.hw1 = SH.hw2 = null;
  if (SH.dog) { clearInterval(SH.dog); SH.dog = null; }
}

// Bring the running rungs to `mix`: start what's new, glide every gain, let go of what's left.
function shoreMixTo(ae, mix, at, now) {
  const want = new Map(mix.map((m) => [m.key, m]));
  for (const m of mix) {
    const id = SHORE_ID + ':' + m.key, run = SH.loops.get(m.key);
    if (!run || !ae.isLooping?.(id)) {
      const bed = fieldBed(m.key, m.lufs);
      if (!bed) continue;
      try { ae.loopSound({ id, category: 'ambient', priority: 1, config: { gain: 1, layers: [SURF_ALT, bed] } }, at); } catch { continue; }
      ae.setLoopGain?.(id, m.w, FADE_S);
      SH.loops.set(m.key, { w: m.w, off: 0 });
    } else {
      if (Math.abs(run.w - m.w) > 0.02 || run.off) { ae.setLoopGain?.(id, m.w, FADE_S); run.w = m.w; run.off = 0; }
      try { ae.moveLoop?.(id, at.position); } catch { /* no audio */ }
    }
  }
  for (const [key, run] of SH.loops) {
    if (want.has(key)) continue;
    const id = SHORE_ID + ':' + key;
    if (!run.off) { ae.setLoopGain?.(id, 0, FADE_S); run.off = now; run.w = 0; }
    else if (now - run.off > FADE_S * 1000 + 200) { try { ae.stopLoop?.(id); } catch { /* no audio */ } SH.loops.delete(key); continue; }
    try { ae.moveLoop?.(id, at.position); } catch { /* no audio */ }
  }
}

// Once a frame from the GLASS paint, or on foot from the page (foot-sound.js), since the paint may be the worker's,
// where there's no audio. `map` is the view's tile window (rows of cells, centred on
// wcx, wcy, radius R); eyeX/eyeY the eye's world tile. `sea` is GLASS's sea state, { hs, roll,
// wind, shelterAt(u, v) } (windshield.js shoreSea), or a wind in kph from an older caller.
export function shoreAudioFrame(map, R, wcx, wcy, eyeX, eyeY, sea = 0, now = performance.now()) {
  const ae = AE();
  if (!ae?.loopSound || !map || !seatLive()) return;
  SH.last = now;
  if (!SH.dog) SH.dog = setInterval(() => { if (performance.now() - SH.last > STALE_MS) stopShore(); }, 500);
  try { surfBreakFrame(wcx, wcy, sea, now); } catch { /* never load-bearing */ }
  if (now - SH.at < SHORE_MS) return;
  SH.at = now;
  const cell = (x, y) => map[y - wcy + R]?.[x - wcx + R] || null;
  const best = nearestShore(cell, eyeX, eyeY);
  if (!SH.best || !best || best.x !== SH.best.x || best.y !== SH.best.y) {
    SH.fp = null; SH.hi = -Infinity; SH.lo = Infinity; SH.since = now; SH.hw1 = SH.hw2 = null;
  }
  SH.best = best;
  if (!best) { if (SH.loops.size) stopShore(); return; }
  preloadShore();   // a shore within earshot: its recordings (preloadKeys)
  const pos = seatSpot(best.x, best.y, 0);
  if (!pos) return;
  const shel = sea && typeof sea === 'object' && sea.shelterAt ? sea.shelterAt(best.x + 0.5 - wcx, best.y + 0.5 - wcy) : 1;
  SH.hs = shoreHs(sea, shel);
  shoreMixTo(ae, surfMix(SH.hs, best.quay ? QUAY_LADDER : SURF_LADDER), { position: pos, ref: 1.2, rolloff: 1.1, maxDistance: SHORE_R * 3, outside: true, air: 1 }, now);
  SH.pos = pos;
}

export { stopShore as shoreAudioStop };

// ── the marsh: frogs ─────────────────────────────────────────────────────
// One voice, like the shore: the frog chorus on the nearest marsh tile within MARSH_R, loud at night,
// thinner at dusk and dawn, a few voices by day. Over it, now and then, one frog close by. Marsh is
// its own biome (plugins/flight/biomes.js), so this is wherever an author painted reed.
const MARSH_R = 6;
const MARSH_ID = 'field:marsh';
const MS = { at: 0, last: 0, band: null, best: null, next: 0, dog: null };
const isMarsh = (c) => !!c && c.biome === 'marsh' && !c.bt;
// The chorus's level (LUFS) by the hour: [night, dusk/dawn, day].
const frogBand = (h) => (h >= 21 || h < 4 ? 'night' : (h >= 18 || h < 7) ? 'dusk' : 'day');
const FROG_LUFS = { night: -21, dusk: -25, day: -33 };
export function nearestMarsh(cell, ex, ey, r = MARSH_R) {
  ex = Math.round(ex); ey = Math.round(ey);
  let best = null;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const d2 = dx * dx + dy * dy;
    if (d2 > r * r || (best && d2 >= best.d2)) continue;
    if (isMarsh(cell(ex + dx, ey + dy))) best = { x: ex + dx, y: ey + dy, d2 };
  }
  return best;
}
function stopMarsh() {
  try { AE()?.stopLoop?.(MARSH_ID); } catch { /* no audio */ }
  MS.band = null; MS.best = null;
  if (MS.dog) { clearInterval(MS.dog); MS.dog = null; }
}
// Once a frame from wherever shoreAudioFrame is called. `hour` is the view's hour of day.
export function marshAudioFrame(map, R, wcx, wcy, eyeX, eyeY, hour = 12, now = performance.now()) {
  const ae = AE();
  if (!ae?.loopSound || !map || !seatLive()) return;
  MS.last = now;
  if (!MS.dog) MS.dog = setInterval(() => { if (performance.now() - MS.last > STALE_MS) stopMarsh(); }, 500);
  if (now - MS.at < SHORE_MS) return;
  MS.at = now;
  const cell = (x, y) => map[y - wcy + R]?.[x - wcx + R] || null;
  const best = nearestMarsh(cell, eyeX, eyeY);
  MS.best = best;
  if (!best) { if (MS.band) stopMarsh(); return; }
  const pos = seatSpot(best.x, best.y, 0);
  if (!pos) return;
  const band = frogBand(hour);
  const at = { position: pos, ref: 1.2, rolloff: 1.2, maxDistance: MARSH_R * 3, outside: true, air: 1 };
  if (band !== MS.band || !ae.isLooping?.(MARSH_ID)) {
    try { ae.stopLoop?.(MARSH_ID); } catch { /* no audio */ }
    const bed = fieldBed('frogs', FROG_LUFS[band]);
    if (!bed) return;
    try { ae.preloadSamples?.(fieldIds(['frogs', 'frog'])); } catch { /* no audio */ }
    try { ae.loopSound({ id: MARSH_ID, category: 'ambient', priority: 1, config: { gain: 1, layers: [bed] } }, at); } catch { return; }
    MS.band = band;
  } else {
    try { ae.moveLoop?.(MARSH_ID, pos); } catch { /* no audio */ }
  }
  // One frog close by, every 6-20 s at night, rarely by day.
  if (now >= MS.next) {
    const h = (_seed = (_seed * 1103515245 + 12345) >>> 0);
    MS.next = now + (band === 'day' ? 30000 : 6000) + (h % 14000);
    if (band === 'day' && h % 3) return;
    const call = fieldCall('frog', h >> 4, band === 'night' ? -18 : -22, { rate: 0.9 + (h % 20) / 100 });
    if (!call) return;
    try { ae.playSfx({ category: 'ambient', priority: 2, config: { duration: call.length / call.rate, layers: [call] } }, 1, at); } catch { /* no audio */ }
  }
}
export { stopMarsh as marshAudioStop };

// For a console check.
if (typeof window !== 'undefined') window.__fieldAudio = { shore: () => ({ ...SH, dog: !!SH.dog }), BIRD_FIELD, SHORE_FIELD };
