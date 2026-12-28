// TRAFFIC AUDIO: what the hover cars on the street and in the sky sound like from where you are
// (docs/proposals/ambient-traffic.md, "Sound").
//
// seat-audio.js gives every contact near a seat or a walker one engine loop placed where it is, and asks
// here which loop and what else to play. Everything is decided from the contacts each frame, the same
// contacts GLASS draws, so nothing is sent:
//
//   voiceFor      a hover car on the road has its fans throttled back and the air under its skirt roaring
//                 on the road; stopped, its fans hunt and idle; in the air it's the fly-over cue
//                 (engine-audio.js flybyCue). The doppler and the pan are SIREN's positioned path.
//   the wash      while its fans beat the ground (`wash`, the same number the dust is drawn from), the
//                 grit, dirt and litter they throw up, as a loop of its own whose level follows `wash`:
//                 dry, wet (rain) or soft (snow)
//   events        touching down, lifting off, a hop over somebody, going past you close (on the road or
//                 overhead, each its own whoosh), a honk while it's held up, a hard stop
//   the street    honking from the cars round you when the street's busy
//
// Pure SIREN cues and a little state per contact id; never load-bearing, so every call is guarded.
import { TILE_M, KT_MS } from '../../../shared/world-scale.js';
// read at call time only: engine-audio.js imports seat-audio.js, which imports this
import { flybyCue, hoverFanOf } from './engine-audio.js';
import { fieldCall, fieldHold, fieldIds } from '../../../shared/field-recordings.js';

// ── THE ROAD VOICE ──────────────────────────────────────────────────────────
// The same four fans as the fly-over, held well down the throttle, and the two things you only hear on
// the road: the cushion of air under the skirt, a low uneven roar where it spills out, and the jet of it
// scouring the road surface, a hiss. Grit ticks off the underside now and then. `idle` is stopped: the
// fans lower still and hunting as they trim, and no road going by under it.
const FADE = { a: 0.8, d: 0, s: 1, r: 0.9 };
const GRIT_TICK = (g) => ({ everyMin: 0.12, everyMax: 0.6, prob: 0.8, gain: g, duration: 0.05, jitter: 0.35, layers: [
  { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq: 3800, q: 2.2 }, adsr: { a: 0.001, d: 0.025, s: 0, r: 0.01 }, gain: 0.5 },
] });
export function roadCue(cls, idle = false, muffled = false) {
  const F = hoverFanOf(cls) || { bpfB: 220, bpfS: 760, beat: [1, 1.006, 0.995, 1.011], motorB: 1500, motorS: 3200, roar: 1 };
  const thr = idle ? 0.12 : 0.36, bpf = F.bpfB + thr * F.bpfS, roar = F.roar || 1;
  const hunt = idle ? { rate: 0.7, depth: 0.25 } : null;
  return [
    ...F.beat.map((k) => ({ waveform: 'sawtooth', freq: bpf * k, filter: { type: 'bandpass', freq: bpf * k * 1.3, q: muffled ? 1.5 : 3 },
      ...(hunt ? { tremolo: hunt } : {}), adsr: FADE, gain: (muffled ? 0.025 : 0.04) * (idle ? 0.8 : 1) })),
    // the cushion: low, and uneven where it spills out from under the skirt
    { waveform: 'noise', noiseMix: 1, noise: 'brown', filter: { type: 'lowpass', freq: idle ? 180 : 240, q: 0.7 }, tremolo: { rate: idle ? 2.1 : 3.3, depth: 0.25 }, adsr: FADE, gain: 0.11 * roar },
    { waveform: 'sine', freq: 31, adsr: FADE, gain: 0.035 },
    ...(muffled ? [] : [
      // the road going by under it, scoured by its own air; stopped, only the downwash
      { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'bandpass', freq: idle ? 1600 : 2400, q: 0.6 }, adsr: FADE, gain: idle ? 0.018 : 0.035 },
      { waveform: 'sine', freq: F.motorB + thr * F.motorS, vibrato: { rate: 6, depth: 6 }, adsr: FADE, gain: 0.008 },
    ]),
  ];
}

// ── THE WASH: what its fans throw up ────────────────────────────────────────
// Buffeting roar, the thump of air on the ground, grit hissing out across the road and, on a dry road,
// pebbles and litter. In the rain it's spray and droplets; on snow a soft hush and nothing that ticks.
export function washCue(surface = 'dry') {
  const A = { a: 0.35, d: 0, s: 1, r: 0.8 };
  if (surface === 'snow') return { layers: [
    { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'lowpass', freq: 900, q: 0.5 }, tremolo: { rate: 6, depth: 0.3 }, adsr: A, gain: 0.16 },
    { waveform: 'noise', noiseMix: 1, noise: 'brown', filter: { type: 'lowpass', freq: 160, q: 0.6 }, tremolo: { rate: 2.1, depth: 0.35 }, adsr: A, gain: 0.12 },
  ] };
  if (surface === 'wet') return { layers: [
    { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq: 5200, q: 0.4 }, tremolo: { rate: 9, depth: 0.3 }, adsr: A, gain: 0.11 },
    { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'bandpass', freq: 900, q: 0.5 }, tremolo: { rate: 7, depth: 0.3 }, adsr: A, gain: 0.12 },
    { waveform: 'noise', noiseMix: 1, noise: 'brown', filter: { type: 'lowpass', freq: 180, q: 0.6 }, tremolo: { rate: 2.1, depth: 0.35 }, adsr: A, gain: 0.12 },
  ], sparkle: [
    // droplets landing back on the road
    { everyMin: 0.05, everyMax: 0.2, prob: 0.9, gain: 0.5, duration: 0.06, jitter: 0.5, layers: [
      { waveform: 'sine', freq: 2300, pitchBend: { to: 3400, time: 0.04 }, adsr: { a: 0.001, d: 0.04, s: 0, r: 0.01 }, gain: 0.05 },
    ] },
  ] };
  return { layers: [
    { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'bandpass', freq: 700, q: 0.5 }, tremolo: { rate: 7, depth: 0.3 }, adsr: A, gain: 0.16 },
    { waveform: 'noise', noiseMix: 1, noise: 'brown', filter: { type: 'lowpass', freq: 160, q: 0.6 }, tremolo: { rate: 2.1, depth: 0.4 }, adsr: A, gain: 0.14 },
    { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'highpass', freq: 4000, q: 0.7 }, adsr: A, gain: 0.04 },
  ], sparkle: [
    GRIT_TICK(0.9),
    // a pebble skittering off: two quick knocks
    { everyMin: 0.15, everyMax: 0.6, prob: 0.7, gain: 0.6, duration: 0.12, jitter: 0.4, layers: [
      { waveform: 'triangle', freq: 1900, adsr: { a: 0.001, d: 0.02, s: 0, r: 0.01 }, gain: 0.05 },
      { waveform: 'triangle', freq: 2300, delay: 0.06, adsr: { a: 0.001, d: 0.015, s: 0, r: 0.01 }, gain: 0.035 },
    ] },
    // litter: a sheet of paper flapping as it goes
    { everyMin: 0.6, everyMax: 1.8, prob: 0.6, gain: 0.6, duration: 0.35, jitter: 0.3, layers: [
      { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq: 1400, q: 3 }, tremolo: { rate: 24, depth: 0.8 }, adsr: { a: 0.03, d: 0.25, s: 0, r: 0.05 }, gain: 0.08 },
    ] },
  ] };
}

// ── ONE-SHOTS ────────────────────────────────────────────────────────────────
// Touching down: the air cushion catching it (a soft low thump) and a burst of grit out from under it.
const TOUCHDOWN = { duration: 0.9, layers: [
  { waveform: 'sine', freq: 58, pitchBend: { to: 36, time: 0.25 }, adsr: { a: 0.006, d: 0.32, s: 0, r: 0.05 }, gain: 0.3 },
  { waveform: 'noise', noiseMix: 1, noise: 'brown', filter: { type: 'lowpass', freq: 320, q: 0.7 }, adsr: { a: 0.01, d: 0.4, s: 0, r: 0.1 }, gain: 0.22 },
  { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq: 2600, q: 0.8, to: 1500, time: 0.6 }, adsr: { a: 0.02, d: 0.6, s: 0, r: 0.1 }, gain: 0.08 },
] };
// Lifting off the road: the fans spooling up, and the roar under it swelling and moving off.
const liftCue = (cls, small = false) => {
  const F = hoverFanOf(cls) || { bpfB: 220, bpfS: 760 }, b0 = F.bpfB + 0.36 * F.bpfS, b1 = F.bpfB + (small ? 0.6 : 0.85) * F.bpfS, d = small ? 0.9 : 1.6;
  return { duration: d + 0.3, layers: [
    { waveform: 'sawtooth', freq: b0, pitchBend: { to: b1, time: d * 0.7 }, filter: { type: 'bandpass', freq: b0 * 1.3, q: 3, to: b1 * 1.3, time: d * 0.7 }, adsr: { a: 0.08, d: d, s: 0, r: 0.2 }, gain: small ? 0.05 : 0.08 },
    { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'bandpass', freq: 500, q: 0.6, to: 1400, time: d * 0.8 }, adsr: { a: 0.1, d: d, s: 0, r: 0.2 }, gain: small ? 0.12 : 0.2 },
    { waveform: 'noise', noiseMix: 1, noise: 'brown', filter: { type: 'lowpass', freq: 200, q: 0.6 }, adsr: { a: 0.03, d: d * 0.6, s: 0, r: 0.1 }, gain: 0.16 },
  ] };
};
// Going past close. On the road it's a low push of air and the road rushing, dropping as it goes; overhead
// it's thinner and higher, chopped by the blades, with the motor's whine falling.
const PASS_ROAD = { duration: 1.1, layers: [
  { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'bandpass', freq: 950, q: 0.7, to: 330, time: 0.75 }, adsr: { a: 0.22, d: 0.6, s: 0, r: 0.2 }, gain: 0.26 },
  { waveform: 'noise', noiseMix: 1, noise: 'brown', filter: { type: 'lowpass', freq: 260, q: 0.6 }, adsr: { a: 0.18, d: 0.7, s: 0, r: 0.2 }, gain: 0.2 },
] };
const PASS_AIR = { duration: 1.2, layers: [
  { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq: 1700, q: 0.8, to: 520, time: 0.85 }, tremolo: { rate: 38, depth: 0.45 }, adsr: { a: 0.3, d: 0.7, s: 0, r: 0.2 }, gain: 0.2 },
  { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'lowpass', freq: 600, q: 0.6 }, adsr: { a: 0.25, d: 0.7, s: 0, r: 0.2 }, gain: 0.12 },
  { waveform: 'sine', freq: 1900, pitchBend: { to: 1450, time: 0.8 }, adsr: { a: 0.2, d: 0.7, s: 0, r: 0.2 }, gain: 0.012 },
] };
// A hard stop: no tyres, so it's the fans thrown into reverse (a roar and a falling whine) and the grit
// under its skirt dragged along the road.
const brakeCue = (cls) => {
  const F = hoverFanOf(cls) || { bpfB: 220, bpfS: 760 }, b = F.bpfB + 0.6 * F.bpfS;
  return { duration: 1.2, layers: [
    { waveform: 'sawtooth', freq: b, pitchBend: { to: b * 0.7, time: 0.9 }, filter: { type: 'bandpass', freq: b * 1.4, q: 2 }, adsr: { a: 0.03, d: 0.9, s: 0, r: 0.2 }, gain: 0.08 },
    { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'bandpass', freq: 1100, q: 0.6 }, adsr: { a: 0.04, d: 0.9, s: 0, r: 0.2 }, gain: 0.22 },
    { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq: 3200, q: 1.4 }, tremolo: { rate: 31, depth: 0.7 }, adsr: { a: 0.02, d: 0.8, s: 0, r: 0.15 }, gain: 0.07 },
  ] };
};

// ── HORNS ────────────────────────────────────────────────────────────────────
// Real car horns (`rec`, CC0 recordings: client/shared/field-recordings.js `horn_*`), each car its own: the Merlin an
// Alfa's two-tone, the Regent a 1930s roadster's brought down, the Wolverine a lorry's, the Hornet and the Hedgehog small
// high ones they tap twice, the Courser a short beep, and everything else one of two saloons'. `rate` is how fast it's
// played, so how high it is. A tap is one of the recording's own short presses; leant on, the blast is held with its
// steady part looped (fieldHold). The `notes` are the old synth horn, which plays only until the recording has decoded.
const HORNS = {
  merlin:    { rec: ['horn_two_tone'], rate: 1.12, notes: [523, 659], wave: 'square', bright: 2.4, len: 0.35, gain: 0.13 },
  regent:    { rec: ['horn_vintage'], rate: 0.72, lu: -2, notes: [311, 392, 466], wave: 'sawtooth', bright: 1.6, len: 0.55, gain: 0.1 },
  wolverine: { rec: ['horn_truck'], rate: 0.82, lu: 2, notes: [185, 233], wave: 'sawtooth', bright: 1.9, len: 0.65, gain: 0.15 },
  hornet:    { rec: ['horn_high'], rate: 1.25, notes: [880], wave: 'square', bright: 2.8, len: 0.18, gain: 0.12, taps: 2 },
  hedgehog:  { rec: ['horn_small'], rate: 1.15, lu: -2, notes: [988], wave: 'square', bright: 2.6, len: 0.14, gain: 0.1, taps: 2 },
  courser:   { rec: ['horn_beep'], hold: 'horn_small', rate: 1, lu: -3, notes: [349, 440], wave: 'sawtooth', bright: 1.7, len: 0.3, gain: 0.1 },
  car:       { rec: ['horn_car', 'horn_car_b'], rate: 1, notes: [440, 554], wave: 'square', bright: 2.2, len: 0.45, gain: 0.13 },
};
const HORN_LUFS = -22;   // a car's length off, before the distance; `lu` is a car's own over or under it
export const HORN_KEYS = [...new Set(Object.values(HORNS).flatMap((H) => [...H.rec, ...(H.hold ? [H.hold] : [])]))];
export const hornOf = (cls) => HORNS[cls] || HORNS.car;
// One press of a car's horn: a tap, or held `len` seconds. `who` (any integer, off its id) picks between recordings and
// puts it up to a third of a semitone off the next one's, so two of a kind aren't one horn twice; `take` picks the press.
export function hornCue(cls, len = 0, who = 0, take = 0) {
  const H = hornOf(cls), key = H.rec[Math.abs(who) % H.rec.length], rate = H.rate * (1 + ((Math.abs(who) * 37) % 41 - 20) / 1000);
  const lufs = HORN_LUFS + (H.lu || 0), rec = len > 0 ? fieldHold(H.hold || key, lufs, { rate }) : fieldCall(key, take, lufs, { rate });
  const on = len > 0 ? len : rec ? rec.length / rate : H.len, n = Math.sqrt(H.notes.length), alt = rec ? { alt: true } : {};
  return { duration: on, layers: [...(rec ? [rec] : []), ...H.notes.flatMap((f) => [
    { waveform: H.wave, freq: f, filter: { type: 'bandpass', freq: f * H.bright, q: 0.8 }, adsr: { a: 0.01, d: 0.05, s: 0.85, r: 0.08 }, gain: H.gain / n, ...alt },
    { waveform: 'sawtooth', freq: f * 2, filter: { type: 'lowpass', freq: f * 5, q: 0.7 }, adsr: { a: 0.01, d: 0.06, s: 0.5, r: 0.08 }, gain: H.gain * 0.3 / n, ...alt },
  ])] };
}
const whoOf = (id) => { let h = 7; for (const ch of String(id ?? '')) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
// `style`: 'tap' (its own, once, or twice for the cars that tap), 'double', or 'lean' (held on it, `len` s). `id` the car's.
// The second press is timed by the engine (playSfx's `at`), not by a timer, so a double is even on a busy page.
export function honk(ae, cls, style, pos, gain = 1, len = 0, id = '') {
  const H = hornOf(cls), lean = style === 'lean', who = whoOf(id), taps = style === 'double' ? 2 : lean ? 1 : H.taps || 1;
  let at = 0;
  for (let t = 0; t < taps; t++) {
    const cue = hornCue(cls, lean ? Math.max(0.8, len) : 0, who, Math.floor(Math.random() * 3));
    play(ae, cue, pos, 1.5, gain, 4, at);
    at += cue.duration + 0.05 + Math.random() * 0.05;
  }
}

// ── PER FRAME ────────────────────────────────────────────────────────────────
const S = { cars: new Map(), wash: new Map(), amb: 0 };
const AMB = { from: 4, per: 0.08, near: 3 };   // honking starts at this many street cars round you, rising with each
const PASS_M = 16, PASS_V = 6;                  // closer than this, faster than this (m/s), and it whooshes
const WASH_MAX = 2, WASH_TILES = 8;
const SHUT_IN = 0.3;                            // less of the street than this gets in, and only a near horn or a landing does

// (`outside`: indoors the engine puts the wall in the way of all of it, and `air` dulls one a long way off)
const play = (ae, config, pos, ref = 1, gain = 1, priority = 3, at = 0) => { try { ae.playSfx?.({ config, priority }, gain, { position: pos, ref, rolloff: 1, maxDistance: 40, outside: true, air: 1, ...(at ? { at } : {}) }); } catch { /* no audio */ } };
const kmps = (c) => (+c.ias || 0) * KT_MS;   // a contact's speed in m/s (sky-feed.js sends knots)

// The loop a contact is voiced with, as a kind (a different kind swaps the loop) and its cue, or null to
// leave it to seat-audio's own voices. A hover car on the road is heard from nearer than it is in the air.
export function voiceFor(c, muffled = false) {
  if (!c || !c.street || !(c.onLane || c.held)) return null;
  const idle = !!c.held || kmps(c) < 1.5;
  return { kind: 'road:' + c.cls + (idle ? ':idle' : '') + (muffled ? ':m' : ''), layers: roadCue(c.cls, idle, muffled), ref: 0.7, hear: 14 };
}

// The one-shots and the wash loops for this frame. `rel(c)` is the contact's position in the listener's
// frame (tiles), `posOf(c)` the one to play at; `vw` says the weather and how much of the street gets to you
// (`open`, 1 out in it). Shut in, the small things aren't asked for at all: no whoosh, no grit, no street honking.
export function trafficFrame(ae, list, posOf, rel, vw, now) {
  const muffled = (vw.open ?? 1) < SHUT_IN, seen = new Set();
  const surface = vw.weather === 'snow' ? 'snow' : vw.weather === 'rain' || vw.weather === 'storm' ? 'wet' : 'dry';
  let streetN = 0, washes = [];
  const street = [];
  for (const c of list) {
    if (!c || c.id == null || !(c.street || c.sky || c.wash > 0)) continue;
    const p = rel(c), r = Math.hypot(p[0], p[1], p[2]) * TILE_M;
    if (r > 40 * TILE_M) continue;
    seen.add(c.id);
    const pos = posOf(c);
    let s = S.cars.get(c.id);
    if (!s) { S.cars.set(c.id, s = { r, dr: 0, arriving: c.arriving, air: c.air || 0, hop: !!c.hop, honk: c.honk || null, brake: c.brake || null, passAt: 0, at: now }); }
    const dt = Math.max(1e-3, (now - s.at) / 1000);
    // touching down, lifting off the road's far end, going up over somebody
    if (c.street && s.arriving && !c.arriving) play(ae, TOUCHDOWN, pos, 0.8);
    if (c.street && !c.arriving && !(s.air > 0) && c.air > 0) play(ae, liftCue(c.cls), pos, 0.8);
    if (c.street && !s.hop && c.hop) play(ae, liftCue(c.cls, true), pos, 0.8);
    // held up: its horn, each honk once
    if (c.honk && c.honk !== s.honk) honk(ae, c.cls, Math.random() < 0.3 ? 'double' : 'tap', pos, 1, 0, c.id);
    // stood on its brakes: the stop, and leaning on its horn
    if (c.brake && c.brake !== s.brake) { play(ae, brakeCue(c.cls), pos, 1); honk(ae, c.cls, 'lean', pos, 1, 1.2, c.id); }
    // the closest it comes: a whoosh if that's near and it's going
    const dr = (r - s.r) / dt;
    if (!muffled && s.dr < -0.5 && dr >= -0.5 && s.r < PASS_M && kmps(c) > PASS_V && now - s.passAt > 2500) {
      s.passAt = now;
      const k = Math.min(1, kmps(c) / 13) * Math.min(1, (PASS_M - s.r) / 10 + 0.2);
      play(ae, c.onLane ? PASS_ROAD : PASS_AIR, pos, 1, k);
    }
    s.dr = dr; s.r = r; s.at = now; s.arriving = c.arriving; s.air = c.air || 0; s.hop = !!c.hop; s.honk = c.honk || null; s.brake = c.brake || null;
    // on at 0.15 and off under 0.06, so one wobbling round the line doesn't stop and start
    if (c.wash > (S.wash.has('tr-wash-' + c.id) ? 0.06 : 0.15) && r < WASH_TILES * TILE_M && !muffled) washes.push([r, c]);
    if (c.street && c.onLane) { streetN++; street.push([r, c]); if (!S.horns) { S.horns = true; try { ae.preloadSamples?.(fieldIds(HORN_KEYS)); } catch { /* no audio */ } } }
  }
  for (const id of [...S.cars.keys()]) if (!seen.has(id)) S.cars.delete(id);

  // The wash loops: the nearest two cars throwing something up, each at its wash.
  washes.sort((a, b) => a[0] - b[0]);
  const want = new Map(washes.slice(0, WASH_MAX).map(([, c]) => ['tr-wash-' + c.id, c]));
  for (const [lid, w] of S.wash) if (!want.has(lid) || w.surface !== surface || !ae.loopState?.(lid)) { try { ae.stopLoop?.(lid); } catch { /* no audio */ } S.wash.delete(lid); }
  for (const [lid, c] of want) {
    const pos = posOf(c), g = Math.min(1, c.wash);
    if (!S.wash.has(lid)) {
      try {
        ae.loopSound({ id: lid, category: 'ambient', priority: 1, config: washCue(surface) }, { position: pos, ref: 0.6, rolloff: 1, maxDistance: 30, whole: true, gain: g, outside: true, air: 1 });
        if (ae.loopState?.(lid)) S.wash.set(lid, { surface });
      } catch { /* no audio */ }
    } else {
      try { ae.moveLoop(lid, pos); ae.setLoopGain?.(lid, g, 0.1); } catch { /* no audio */ }
    }
  }

  // A busy street honks. Somebody somewhere taps their horn, now and then somebody leans on it, and
  // sometimes another answers; more of it the more cars there are, and more again with one held up.
  if (!muffled && streetN >= AMB.from) {
    const held = street.some(([, c]) => c.held);
    const rate = (streetN - AMB.from + 1) * AMB.per * (held ? 2 : 1);   // honks a second
    if (!S.amb) S.amb = now + 1000 * (-Math.log(1 - Math.random()) / rate);
    if (now >= S.amb) {
      S.amb = now + 1000 * (-Math.log(1 - Math.random()) / rate);
      const far = street.filter(([r]) => r > AMB.near * TILE_M);
      const pick = (far.length ? far : street)[Math.floor(Math.random() * (far.length || street.length))];
      if (pick) {
        const [, c] = pick, u = Math.random();
        honk(ae, c.cls, u < 0.5 ? 'tap' : u < 0.8 ? 'double' : 'lean', posOf(c), 0.75, 0.8 + Math.random() * 0.9, c.id);
        // an answer from another car
        const other = street[Math.floor(Math.random() * street.length)];
        if (other && other[1] !== c && Math.random() < 0.25) {
          const oc = other[1];
          setTimeout(() => honk(ae, oc.cls, 'tap', posOf(oc), 0.7, 0, oc.id), 350 + Math.random() * 500);
        }
      }
    }
  } else S.amb = 0;
}

// Everything off (the seat closed).
export function trafficStop(ae) {
  for (const lid of S.wash.keys()) { try { ae?.stopLoop?.(lid); } catch { /* no audio */ } }
  S.wash.clear(); S.cars.clear(); S.amb = 0;
}

export const _trafficAudio = { S, AMB, HORNS };
