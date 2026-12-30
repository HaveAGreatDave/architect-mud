// THE HOVER BIKES' ENGINES: recorded motorcycles, played by the throttle (docs/proposals/hover-bikes.md, Engine sound).
//
// Each bike is a real one (CC0, client/shared/field-recordings.js `bike_*`): the Swift a Hayabusa, the Hedgehog a BMW
// parallel twin, the Courser a Harley Sportster. A recording is cut into loops at several revs, each one steady note
// (scripts/audio/engine-loops.mjs). All of them run at once, each sped up or slowed so they sound the SAME note, and the
// two either side of the revs are the ones you hear. So the engine climbs smoothly and its tone changes as a real one's does.
//
// THE REVS (stepRevs, pure) come from the grip and the speed. Pulling, the engine is in a gear, so the revs climb with
// the speed and drop at each change; standing, the clutch is in and the grip revs it freely. Off the grip it runs down
// and the exhaust pops. ⚠ The gears are only heard: nothing here touches how a bike flies.
//
// BOOST is the nitrous: the hit as it goes in, the hiss while it flows, the flame lighting and roaring as hard as the one
// that's drawn (merlin-modes.js M.flame), the revs pushed past the top, and the lines venting when you let go.
//
// ⚠ NEVER LOAD-BEARING. Until the recording has decoded, or if it never does, `ready` is false and engine-audio.js's synth
// is the engine.

import { FIELD, fieldIds } from '../../../shared/field-recordings.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const db = (d) => Math.pow(10, d / 20);

// rec      its recording                       cyl/idle/red  firing Hz at idle and at the top of the revs
// up/down  how fast it revs and runs down, a second (free; in gear it's held to the wheels)
// gain     its level over the others, dB       pops  the most pops lifting off gives; popDb their level
// nitro    the gas, dB                         flame the afterburner, dB
export const BIKE_ENGINE = {
  // the four: smooth, high and quick
  swift:    { rec: 'bike_four',  idle: 37, red: 330, up: 5.5, down: 1.7, gears: 6, gain: 0, pops: 2, popDb: -5, nitro: 0, flame: 0 },
  // the parallel twin: a hard, even bark
  hedgehog: { rec: 'bike_twin',  idle: 23, red: 138, up: 4.6, down: 2.0, gears: 5, gain: 0.5, pops: 4, popDb: 0, nitro: -1, flame: -5 },
  // the big V-twin: slow, uneven, and in no hurry
  courser:  { rec: 'bike_vtwin', idle: 16.5, red: 82, up: 3.0, down: 1.3, gears: 5, gain: 0.5, pops: 3, popDb: -2, nitro: -3, flame: -6 },
};
export const isBikeEngine = (cls) => Object.prototype.hasOwnProperty.call(BIKE_ENGINE, cls);
const FX = ['bike_pops', 'nitro_hit', 'nitro_hiss', 'nitro_vent', 'burner_light', 'burner_roar'];
export const bikeKeys = (cls) => (isBikeEngine(cls) ? [BIKE_ENGINE[cls].rec, ...FX] : []);

// ── the revs ────────────────────────────────────────────────────────────────
export const newRevs = () => ({ rev: 0, gear: 0, shift: 0, load: 0, grip: 0, hi: 0, boost: false, popWait: 0, pop: 0, hit: false, vent: false });

// The speed (0..1 of the top) at which gear `g` of `n` reaches the top of the revs: the low gears are short.
export const gearTop = (g, n) => 0.13 + 0.92 * Math.pow((g + 1) / n, 1.35) * (1 - 0.13 / 1.05);
const SHIFT_S = 0.11;      // an ignition cut, as a quickshifter's
const IN_GEAR = 0.02;      // of the top speed: slower than this the clutch is in

// One step. `i` = { on, grip 0..1, v 0..1 of the top speed, boost }. Sets this step's events: `pop` (how many), `hit`, `vent`.
export function stepRevs(R, i, dt, B) {
  const v = clamp(Math.abs(i.v || 0), 0, 2), boost = !!i.boost && !!i.on;
  const grip = boost ? 1 : clamp(i.grip || 0, 0, 1);
  R.pop = 0; R.hit = boost && !R.boost; R.vent = !boost && R.boost;
  R.shift = Math.max(0, R.shift - dt); R.popWait = Math.max(0, R.popWait - dt);
  if (!i.on) { R.rev = Math.max(0, R.rev - dt * B.down * 1.1); R.gear = 0; R.load += (0 - R.load) * Math.min(1, dt * 8); R.grip = 0; R.hi = 0; R.boost = false; R.vent = false; return R; }

  const free = 0.94 * Math.pow(grip, 0.8);
  let want = free, held = false;
  if (v > IN_GEAR) {
    const n = B.gears, at = (g) => v / gearTop(g, n);
    if (!R.shift) {
      // up near the top when it's being pulled hard, sooner when it isn't; down when it's lugging. The gap between the
      // two is what stops it hunting: a change up lands well over where it would change down.
      if (R.gear < n - 1 && at(R.gear) > 0.6 + 0.36 * grip) { R.gear++; R.shift = SHIFT_S; }
      else if (R.gear > 0 && at(R.gear - 1) < 0.42 + 0.3 * grip) { R.gear--; R.shift = SHIFT_S * 0.7; R.rev = Math.min(1, R.rev + 0.08); }   // the blip
    }
    // pulling away, the clutch slips: the revs sit over what the road asks till it catches up
    want = Math.min(1, Math.max(at(R.gear), R.gear === 0 ? free * 0.55 : 0));
    held = true;
  } else R.gear = 0;
  if (boost) want = Math.min(1.12, Math.max(want, 0.55) + 0.12);
  const rate = want > R.rev ? (held ? B.up * 1.2 : B.up * (0.35 + 0.65 * grip)) : held ? B.down * 2.4 : B.down;
  // quick at first, easing in: an engine doesn't stop dead on a number
  const d = want - R.rev;
  R.rev += Math.sign(d) * Math.min(Math.abs(d) * Math.min(1, dt * 14), rate * dt);
  const load = R.shift > 0 ? 0.1 : grip;
  R.load += (load - R.load) * Math.min(1, dt * (load > R.load ? 22 : 12));

  // POPS: the grip shut hard at speed, or the gas let go
  R.hi = Math.max(grip, R.hi - dt * 2.2);
  if ((R.vent || R.hi - grip > 0.45) && R.rev > 0.42 && !R.popWait) { R.pop = 1 + Math.round((B.pops - 1) * clamp((R.rev - 0.4) / 0.5, 0, 1)); R.popWait = 1.3; R.hi = grip; }
  R.grip = grip; R.boost = boost;
  return R;
}

// Each loop's share and speed at `hz`: the two either side crossfade at equal power on a log scale of revs.
export function loopMix(revs, hz) {
  const x = Math.log(hz), L = revs.map((r) => Math.log(r[2])), w = revs.map(() => 0);
  let k = 0; while (k < L.length - 1 && x > L[k + 1]) k++;
  if (k >= L.length - 1) w[L.length - 1] = 1;
  else {
    // each loop has the middle of its own stretch to itself: two recordings of one engine blur when they're both half up
    const t = clamp(((x - L[k]) / (L[k + 1] - L[k]) - 0.25) / 0.5, 0, 1);
    w[k] = Math.cos(t * Math.PI / 2); w[k + 1] = Math.sin(t * Math.PI / 2);
  }
  return revs.map((r, i) => ({ w: w[i], rate: clamp(hz / r[2], 0.25, 4) }));
}

// ── the sound ───────────────────────────────────────────────────────────────
const LUFS = -15.5;         // a loop flat out, before the bus
const TICK = 1 / 45;       // s between writes to the graph

// `eng` is AudioEngine.engineNodes(), `buf(key)` a decoded recording or null. Null until every loop it needs is in.
export function createBikeEngine(cls, eng, buf) {
  const B = BIKE_ENGINE[cls], f = B && FIELD[B.rec], b = f && buf(B.rec);
  if (!b || !eng?.ctx || !eng.bus) return null;
  const { ctx, bus } = eng, src = [], now = ctx.currentTime;
  const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filt = (type, hz, q) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = hz; n.Q.value = q; return n; };
  const loopOf = (buffer, a, z, to, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.loopStart = a; s.loopEnd = z; s.playbackRate.value = rate; s.connect(to); s.start(now, a); src.push(s); return s; };
  const out = gain(0), tone = filt('lowpass', 12000, 0.5);
  // a soft ceiling: an engine flat out with the flame lit and a pop on top leans on it, and nothing gets past 0.96
  const pre = gain(0.5), lid = ctx.createWaveShaper(), C = new Float32Array(1025);
  for (let k = 0; k < C.length; k++) C[k] = Math.tanh((k / 512 - 1) * 2);
  lid.curve = C; tone.connect(pre).connect(lid).connect(out).connect(bus);
  // the throttle opens the engine up: shut, the top is off it and it's quieter
  const body = filt('lowpass', 1500, 0.4), eg = gain(0); body.connect(eg).connect(tone);
  const loops = f.revs.map(([a, z, hz, lu]) => { const g = gain(0); g.connect(body); return { g, s: loopOf(b, a, z, g, clamp(B.idle / hz, 0.25, 4)), k: db(LUFS - lu) }; });
  const fx = gain(db(4)); fx.connect(tone);
  out.gain.setValueAtTime(0, now);
  return { cls, B, f, ctx, out, tone, body, eg, loops, fx, src, R: newRevs(), acc: 0, hiss: null, roar: null, buf, live: new Set(), last: 0 };
}

// One cut of a recording, once. `lufs` is what it's levelled to.
function shot(E, key, lufs, { pick = 0, rate = 1, at = 0 } = {}) {
  const f = FIELD[key], b = E.buf(key), s = f?.slices?.[pick % (f.slices.length || 1)];
  if (!b || !s) return null;
  const { ctx } = E, g = ctx.createGain(), n = ctx.createBufferSource();
  g.gain.value = db(lufs - s[2]); n.buffer = b; n.playbackRate.value = rate; n.connect(g).connect(E.fx);
  n.start(ctx.currentTime + at, s[0], s[1]);
  const o = { n, g }; E.live.add(o); n.onended = () => { E.live.delete(o); try { g.disconnect(); } catch { /* gone */ } };
  return o;
}
// A bed that's only there while it's wanted: built the first time, then ridden by its gain.
function bed(E, slot, key, lufs) {
  if (E[slot]) return E[slot];
  const f = FIELD[key], b = E.buf(key); if (!b || !f?.loop) return null;
  const g = E.ctx.createGain(), s = E.ctx.createBufferSource(); g.gain.value = 0;
  s.buffer = b; s.loop = true; s.loopStart = f.loop[0]; s.loopEnd = f.loop[1]; s.connect(g).connect(E.fx); s.start(E.ctx.currentTime, f.loop[0]); E.src.push(s);
  return (E[slot] = { g, s, k: db(lufs - f.lufs) });
}

// Every frame from the seat. `i` = { on, grip, v, boost, flame 0..1.6, ext, doppler, underwater }.
export function driveBike(E, i, dt) {
  const { B, R, ctx } = E; if (!(dt > 0)) return;
  stepRevs(R, i, Math.min(dt, 0.1), B);
  // events belong to the frame they happen on, so they're never held for the next write
  if (R.hit) { E.hitShot = shot(E, 'nitro_hit', -20 + B.nitro); shot(E, 'burner_light', -20 + B.flame); }
  if (R.vent) { shot(E, 'nitro_vent', -23 + B.nitro); if (E.hitShot) { try { E.hitShot.g.gain.setTargetAtTime(0, ctx.currentTime, 0.08); } catch { /* ended */ } E.hitShot = null; } }
  if (R.pop) for (let k = 0, at = 0.03; k < R.pop; k++) { shot(E, 'bike_pops', -20 + B.popDb - Math.random() * 5, { pick: Math.floor(Math.random() * 3), rate: 0.85 + Math.random() * 0.4, at }); at += 0.07 + Math.random() * 0.13; }
  E.acc += dt; if (E.acc < TICK) return; E.acc = 0;

  const now = ctx.currentTime, set = (p, v, tau) => { try { p.setTargetAtTime(v, now, tau); } catch { /* closing */ } };
  // a beat of an idling engine is never quite the last one's length
  const hunt = R.rev < 0.12 ? 1 + 0.012 * Math.sin(now * 2.1) + 0.008 * Math.sin(now * 5.3) : 1;
  const hz = (B.idle + (B.red - B.idle) * clamp(R.rev, 0, 1.12)) * hunt * (i.doppler || 1);
  const mix = loopMix(E.f.revs, hz);
  E.loops.forEach((l, k) => { set(l.s.playbackRate, mix[k].rate, 0.025); set(l.g.gain, mix[k].w * l.k, 0.04); });
  const r = clamp(R.rev, 0, 1.1);
  set(E.eg.gain, db(B.gain) * (0.42 + 0.26 * r + 0.42 * R.load * (0.45 + 0.55 * r)), 0.035);
  set(E.body.frequency, 900 + 2200 * r + 7500 * R.load * (0.35 + 0.65 * r), 0.04);
  const uw = clamp(i.underwater || 0, 0, 1);
  set(E.tone.frequency, 12000 * (1 - uw) + 260 * uw, 0.15);
  // (the recorded start-up plays first, and the loops come in under the end of it)
  if (now < (i.quiet || 0)) set(E.out.gain, 0, 0.02);
  else set(E.out.gain, i.on || R.rev > 0.02 ? (i.ext ? 1 : 0.95) * (i.on ? 1 : clamp(R.rev * 3, 0, 1)) : 0, i.on ? 0.12 : 0.25);

  const burn = i.on ? clamp(i.flame || 0, 0, 1.6) : 0;
  if (R.boost || E.hiss) { const h = bed(E, 'hiss', 'nitro_hiss', -28 + B.nitro); if (h) set(h.g.gain, R.boost ? h.k : 0, R.boost ? 0.05 : 0.07); }
  if (burn > 0 || E.roar) { const h = bed(E, 'roar', 'burner_roar', -21 + B.flame); if (h) { set(h.g.gain, h.k * burn, 0.05); set(h.s.playbackRate, 0.8 + 0.25 * burn, 0.1); } }
}

export function stopBike(E, fast) {
  if (!E) return;
  const r = fast ? 0.12 : 0.5;
  try {
    const now = E.ctx.currentTime; E.out.gain.cancelScheduledValues(now); E.out.gain.setTargetAtTime(0, now, r / 4);
    setTimeout(() => { for (const s of [...E.src, ...[...E.live].map((o) => o.n)]) { try { s.stop(); } catch { /* ended */ } } try { E.out.disconnect(); } catch { /* gone */ } }, (r + 0.1) * 1000);
  } catch { /* a context closing under us */ }
}

// ── the one bike you're on ──────────────────────────────────────────────────
let _bike = null, _asked = '', _idle = 0, _quiet = 0;
const AE = () => (typeof window !== 'undefined' ? window.AudioEngine : null);
const bufOf = (key) => AE()?.fieldBuffer?.(FIELD[key]?.id) || null;

/** Is the recorded engine the one sounding for this class? engine-audio.js takes its synth's piston layers out when so. */
export const bikeReady = (cls) => !!_bike && _bike.cls === cls;

/** Every frame from the seat, engine on or off. Fetches the recordings when you get on. */
export function tickBikeEngine(cls, i, dt) {
  try {
    const ae = AE(); if (!ae?.engineNodes || !isBikeEngine(cls)) { stopBikeEngine(); return; }
    if (_asked !== cls) { _asked = cls; ae.preloadSamples?.(fieldIds(bikeKeys(cls))); }
    if (_bike && _bike.cls !== cls) stopBikeEngine(true);
    if (!_bike) { if (!i.on || !bufOf(BIKE_ENGINE[cls].rec)) return; _bike = createBikeEngine(cls, ae.engineNodes(), bufOf); if (!_bike) return; }
    driveBike(_bike, { ...i, quiet: _quiet }, dt);
    // shut down and run out: let the graph go
    _idle = i.on || _bike.R.rev > 0 ? 0 : _idle + dt;
    if (_idle > 1.5) stopBikeEngine();
  } catch { /* sound never breaks a frame */ }
}
export function stopBikeEngine(fast) { const b = _bike; _bike = null; _idle = 0; _quiet = 0; stopBike(b, fast); }

/** The recording's own start-up, for a bike that has one. True if it played. */
export function bikeStart(cls) {
  const ae = AE(), f = isBikeEngine(cls) && FIELD[BIKE_ENGINE[cls].rec], s = f?.slices?.[0];
  if (!s || !ae?.playSfx || !bufOf(BIKE_ENGINE[cls].rec)) return false;
  ae.playSfx({ id: 'bike-start', category: 'ambient', config: { duration: s[1], layers: [{ sample: f.id, offset: s[0], length: s[1], gain: +db(-20 - s[2]).toFixed(3), adsr: { a: 0.004, d: 0, s: 1, r: 0.3 } }] } });
  _quiet = (ae.engineNodes?.()?.ctx?.currentTime || 0) + s[1] * 0.6;
  return true;
}
