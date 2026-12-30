// WHAT MOUNT CINDER SOUNDS LIKE BETWEEN ERUPTIONS, and the recorded roar of one: real recordings, nearly all of Mount Yasur
// from its rim (client/shared/field-recordings.js), placed where the mountain is.
//
//   the lake    a low boil off the crater, from HEAR tiles, up as you come
//   bursts      the lake throwing lava up, now and then, late by the distance as thunder is
//   quakes      a few an hour as it gets restless before a great blast (client/shared/eruption.js quakesIn)
//   the roar    under an eruption, as hard as the eruption is (eruption-sound.js has its shake and its blasts)
//   rockfall    stones coming down the flank, once you're near its foot
//   lava        the nearest live flow, close to
//
// ⚠ WHEN A BURST OR A ROCKFALL COMES IS OFF THE WALL CLOCK, as the eruptions are, so everybody near hears the same one.
// Nothing here knows which mountain it is: it's any landform with an `eruption` (content/map/wildlands.json).
//
// ⚠ ONE EAR. On foot it's called from foot-sound.js on the page, since the paint may be the worker's, where there's no
// audio; every other seat's paint calls it (windshield.js, beside the shore).
import { fieldBed, fieldCall, fieldIds } from '../../../shared/field-recordings.js';
import { landforms, coneAt } from '../../../shared/wildlands.js';
import { eruptionAt, quakesIn } from '../../../shared/eruption.js';
import { eruptionCues } from '../eruption-sound.js';
import { thunderDelay } from '../../../shared/window-sky.js';
import { seatSpot, seatLive } from './seat-audio.js';

const AE = () => globalThis.AudioEngine;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const frac = (n, salt) => { let h = Math.imul((n | 0) ^ (salt * 0x9e3779b1), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

export const HEAR = 150, ROAR_HEAR = 340;   // tiles from the summit
const FULL = 40;                            // inside this it's at its own level
const LAVA_R = 6, FOOT = 24;                // tiles: a flow is heard from, and past the solid cone stones are
const LOOK_MS = 400, STALE_MS = 1500, FADE_S = 2;
const BURST_MS = 24000, ROCK_MS = 38000;

/** How much of the mountain gets to you `d` tiles from its summit, 0 to 1. */
export const mountainLevel = (d) => Math.pow(clamp01((HEAR - d) / (HEAR - FULL)), 1.5);
const roarLevel = (d) => Math.pow(clamp01((ROAR_HEAR - d) / (ROAR_HEAR - FULL)), 1.8);
// Far off, the air has taken the top of it.
const dull = (d) => ({ filter: { type: 'lowpass', freq: Math.round(6000 / (1 + d / 25)), q: 0.5 } });

// The nth burst: when (ms), which recording, how big. Null for a turn it skips.
export function burstOf(n) {
  if (frac(n, 11) > 0.62) return null;
  return { at: (n + 0.1 + 0.8 * frac(n, 12)) * BURST_MS, big: 0.45 + 0.55 * frac(n, 13), key: frac(n, 14) < 0.3 ? 'volcano_blast' : 'volcano_burst', seed: n, rate: 0.82 + 0.3 * frac(n, 15) };
}
// The nth fall of stones: when, and which way and how far from you it is.
export function rockOf(n) {
  if (frac(n, 21) > 0.55) return null;
  return { at: (n + 0.1 + 0.8 * frac(n, 22)) * ROCK_MS, key: frac(n, 23) < 0.25 ? 'rockslide' : 'rockfall', seed: n, rate: 0.85 + 0.25 * frac(n, 24), turn: (frac(n, 25) - 0.5) * 1.8, off: 7 + 12 * frac(n, 26) };
}
/** Which of `of` fall in (from, to] of the clock. */
export function dueIn(of, every, from, to) {
  const out = [];
  for (let n = Math.floor(from / every) - 1; n <= Math.floor(to / every); n++) { const e = of(n); if (e && e.at > from && e.at <= to) out.push(e); }
  return out;
}
// The nearest live lava within LAVA_R of (x, y), or null. `flow` says how far the nearest is, so most places ask once.
export function nearestLava(x, y) {
  const here = coneAt(x, y);
  if (here && here.part !== 'lava' && here.part !== 'crater' && here.flow > LAVA_R + 2) return null;
  let best = null;
  for (let iy = Math.ceil(y - LAVA_R); iy <= y + LAVA_R; iy++) for (let ix = Math.ceil(x - LAVA_R); ix <= x + LAVA_R; ix++) {
    const d = Math.hypot(ix - x, iy - y);
    if (d <= LAVA_R && (!best || d < best.d) && coneAt(ix, iy)?.part === 'lava') best = { x: ix, y: iy, d };
  }
  return best;
}

const M = { on: new Map(), looked: 0, last: 0, clock: 0, dog: null, asked: false, d: Infinity };
const lid = (key) => 'mountain:' + key;
function drop(key) { try { AE()?.stopLoop?.(lid(key)); } catch { /* no audio */ } M.on.delete(key); }
export function mountainAudioStop() {
  for (const key of [...M.on.keys()]) drop(key);
  if (M.dog) { clearInterval(M.dog); M.dog = null; }
  M.clock = 0; M.d = Infinity;
}
// A loop at `level`: started, glided to it, moved, and let go once it has faded.
function hold(ae, key, level, lufs, extra, at, now) {
  const had = M.on.get(key);
  if (!(level > 0.015)) {
    if (!had) return;
    if (!had.off) { had.off = now; ae.setLoopGain?.(lid(key), 0, FADE_S); } else if (now - had.off > FADE_S * 1000 + 200) drop(key);
    return;
  }
  if (!had || ae.isLooping?.(lid(key)) === false) {
    const bed = fieldBed(key, lufs, extra);
    if (!bed) return;
    ae.loopSound({ id: lid(key), category: 'ambient', priority: 2, config: { gain: 1, layers: [bed] } }, at);
    ae.setLoopGain?.(lid(key), level, FADE_S);
    M.on.set(key, { level, off: 0 });
    return;
  }
  if (had.off || Math.abs(had.level - level) > 0.02) { had.level = level; had.off = 0; ae.setLoopGain?.(lid(key), level, FADE_S); }
  ae.moveLoop?.(lid(key), at.position);
}
function shot(ae, key, seed, lufs, gain, extra, at) {
  const call = fieldCall(key, seed, lufs, extra);
  if (call && gain > 0.015) ae.playSfx({ id: 'mountain_' + key, category: 'ambient', priority: 3, config: { duration: call.length / (call.rate || 1), layers: [call] } }, gain, at);
}

/** Once a frame, from where the eye is (absolute tiles). `ms` is the wall clock. */
export function mountainAudioFrame(x, y, now = performance.now(), ms = Date.now()) {
  const ae = AE();
  if (!ae?.loopSound || !seatLive()) return;
  M.last = now;
  if (now - M.looked < LOOK_MS) return;
  M.looked = now;
  let l = null, d = Infinity;
  for (const q of landforms()) if (q.eruption) { const r = Math.hypot(q.x - x, q.y - y); if (r < d) { d = r; l = q; } }
  M.d = d;
  if (!l || d >= ROAR_HEAR) { if (M.on.size || M.clock) mountainAudioStop(); return; }
  if (!M.dog) M.dog = setInterval(() => { if (performance.now() - M.last > STALE_MS) mountainAudioStop(); }, 500);
  const pos = seatSpot(l.x, l.y, 1);
  if (!pos) return;
  if (!M.asked && d < HEAR) { M.asked = true; try { ae.preloadSamples?.(fieldIds(['volcano_lake', 'volcano_burst', 'volcano_blast', 'rockfall', 'rockslide'])); } catch { /* no audio */ } }
  const heard = ms - thunderDelay(d) * 1000;   // what's reaching you now left it then
  const near = mountainLevel(d), power = eruptionAt(l.eruption, heard)?.power || 0;
  const far = { position: pos, rolloff: 0, doppler: false, outside: 'loud' };   // (its level is worked out here)
  hold(ae, 'volcano_lake', near * (1 - 0.6 * power), -21, { ...dull(d), wide: 0.4 }, far, now);
  hold(ae, 'volcano_roar', power > 0.24 ? power * roarLevel(d) : 0, -15, { ...dull(d), wide: 0.4 }, far, now);
  const lava = near > 0 ? nearestLava(x, y) : null, spot = lava && seatSpot(lava.x, lava.y, 0);
  if (spot) hold(ae, 'lava_flow', 1, -23, {}, { position: spot, ref: 1.5, rolloff: 1.2, maxDistance: LAVA_R * 3, outside: true, air: 1 }, now);
  else hold(ae, 'lava_flow', 0, -23, {}, far, now);
  // The one-shots since the last look. A tab that slept doesn't catch up on what it missed.
  const from = M.clock && ms - M.clock < 3000 && ms > M.clock ? M.clock : ms - LOOK_MS;
  M.clock = ms;
  if (!(near > 0)) return;
  const late = thunderDelay(d) * 1000;
  // A quake comes through the ground, so it isn't late. None in an eruption, which has its own shaking.
  if (power < 0.05) for (const q of quakesIn(l.eruption, from, ms)) ae.playSfx({ id: 'mountain_quake', category: 'ambient', priority: 3, config: eruptionCues.shake }, near * (0.35 + 0.5 * q.size), far);
  if (power < 0.05) for (const b of dueIn(burstOf, BURST_MS, from - late, ms - late)) shot(ae, b.key, b.seed, -15, near * b.big, { rate: b.rate, ...dull(d) }, far);
  if (d < (l.solidRadius || l.radius) + FOOT) for (const r of dueIn(rockOf, ROCK_MS, from, ms)) {
    const a = Math.atan2(l.y - y, l.x - x) + r.turn, rx = x + Math.cos(a) * r.off, ry = y + Math.sin(a) * r.off;
    const p = (coneAt(rx, ry)?.bands || 0) > 1.5 ? seatSpot(rx, ry, 1) : null;   // (only off the mountain itself)
    if (p) shot(ae, r.key, r.seed, -17, 1, { rate: r.rate }, { position: p, ref: 6, rolloff: 1, maxDistance: 60, outside: true, air: 1 });
  }
}
// For a console check.
if (typeof window !== 'undefined') window.__mountainAudio = M;
