// WHAT BLACKDAMP SOUNDS LIKE (docs/proposals/blackdamp.md), played off the pieces works-live.js moves: the steam engine a stroke
// at a time in step with its crank, the boiler, the receivers, forty pens on paper, the cloak set and the lava, each from where
// it stands. Under them, in rock, the tunnel's own air with water dripping in it.
//
// Everything is placed in the street's frame, so you hear the engine from the gallery through the rock, duller for every room
// between, and it comes up as you walk to it. Nothing here is sent. The one thing the server says is that the plant has stopped
// or that you're in a copper box with its door shut, and then there's only what a wall of rock lets through.
import { seatSpot } from './seat-audio.js';

const AE = () => globalThis.AudioEngine;
const ON = { a: 1.2, d: 0, s: 1, r: 1.1 };
const air = (seed, colour, type, freq, q, gain, extra = {}) => ({ waveform: 'noise', noiseMix: 1, noise: colour, noiseSeed: seed, filter: { type, freq, q }, adsr: ON, gain, ...extra });
const hum = (freq, gain, waveform = 'sine', extra = {}) => ({ waveform, freq, adsr: ON, gain, ...extra });
const hit = (freq, d, gain, extra = {}) => ({ waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq, q: 3 }, adsr: { a: 0.001, d, s: 0, r: d }, gain, ...extra });
const ring = (freq, d, gain, extra = {}) => ({ waveform: 'triangle', freq, adsr: { a: 0.001, d, s: 0, r: d }, gain, ...extra });
const wander = (seed, rate, amount, param = 'amp') => [{ id: 'w', type: 'rand', rate, smooth: true, seed, to: [{ param, amount }] }];
const shot = (every, layers, o = {}) => ({ everyMin: every[0], everyMax: every[1], prob: 0.7, gain: 0.8, jitter: 0.12, duration: 0.6, layers, ...o });

// a loop for each form that has one: `ref` in tiles is how far off it's as loud as it's written, `need` whether it wants the plant
export const LOOPS = {
  // the leaks round the glands, the belt going over, and the dynamo
  steamengine: { gain: 0.5, ref: 0.12, need: true, layers: [air(9101, 'pink', 'highpass', 2600, 0.5, 0.05, { mods: wander(3, 1.9, 0.5) }), air(9102, 'brown', 'lowpass', 240, 0.8, 0.22, { tremolo: { rate: 1.85, depth: 0.5 } }),
    hum(116, 0.035, 'sawtooth', { filter: { type: 'lowpass', freq: 520, q: 0.8 } }), hum(232.7, 0.012), air(9103, 'white', 'bandpass', 900, 1.4, 0.03, { tremolo: { rate: 3.7, depth: 0.9 } })],
    sparkle: [shot([5, 16], [{ ...air(9104, 'white', 'highpass', 3000, 0.6, 0.2), adsr: { a: 0.02, d: 0.5, s: 0.15, r: 0.5 } }], { duration: 0.9 }), shot([7, 22], [ring(1240, 0.16, 0.06), ring(2710, 0.09, 0.03), hit(2200, 0.02, 0.14)])] },
  // water on the boil in a riveted drum
  steamdrum: { gain: 0.6, ref: 0.1, need: false, layers: [air(9111, 'brown', 'lowpass', 170, 0.8, 0.16, { mods: wander(5, 0.6, 0.35) }), air(9112, 'pink', 'bandpass', 620, 1.1, 0.06, { mods: wander(6, 5, 0.8) })],
    sparkle: [shot([6, 20], [ring(310, 0.3, 0.09), hit(900, 0.04, 0.2)], { prob: 0.6 })] },
  // forty sets left on: mains, a wash of sky between stations, a whistle that wanders, relays, and one hand on a key a long way off
  receivers: { gain: 1, ref: 0.11, need: true, layers: [hum(100, 0.05), hum(200, 0.02, 'triangle'), air(9121, 'pink', 'bandpass', 1500, 0.9, 0.075, { mods: wander(11, 0.35, 0.55) }), air(9122, 'white', 'bandpass', 3400, 2.4, 0.02, { mods: wander(12, 0.9, 0.8) }),
    hum(940, 0.006, 'sine', { mods: [{ id: 'p', type: 'rand', rate: 0.13, smooth: true, seed: 21, to: [{ param: 'pitch', amount: 1100 }, { param: 'amp', amount: 0.7 }] }] })],
    sparkle: [shot([0.7, 3.4], [hit(2700, 0.006, 0.22), ring(1650, 0.012, 0.04)], { gain: 2.6, duration: 0.05 }), shot([9, 30], [0, 0.11, 0.33, 0.44, 0.55].map((at) => ({ waveform: 'sine', freq: 690, delay: at, adsr: { a: 0.004, d: 0.055, s: 0, r: 0.02 }, gain: 0.05 })), { duration: 0.8, jitter: 0 }),
      shot([12, 40], [{ ...air(9123, 'white', 'bandpass', 2100, 0.7, 0.12), adsr: { a: 0.05, d: 0.25, s: 0.3, r: 0.4 } }], { prob: 0.5 })] },
  // steel on paper, a great many of them
  penboard: { gain: 0.7, ref: 0.09, need: true, layers: [air(9131, 'white', 'highpass', 5200, 0.6, 0.05, { mods: [{ id: 'a', type: 'rand', rate: 17, smooth: false, seed: 31, to: [{ param: 'amp', amount: 0.9 }] }] }), air(9132, 'pink', 'bandpass', 2300, 1.3, 0.05, { mods: [{ id: 'a', type: 'rand', rate: 9, smooth: true, seed: 32, to: [{ param: 'amp', amount: 0.9 }] }] }), hum(74, 0.02, 'triangle')],
    sparkle: [shot([4, 14], [{ ...air(9133, 'white', 'bandpass', 3800, 1, 0.16), adsr: { a: 0.01, d: 0.12, s: 0.2, r: 0.12 } }], { gain: 0.6 })] },
  // a copper wheel in a frame of coils
  cloakset: { gain: 0.8, ref: 0.1, need: true, layers: [hum(196, 0.06, 'sine', { tremolo: { rate: 6.4, depth: 0.25 } }), hum(294.6, 0.03), hum(1180, 0.006, 'sine', { mods: wander(41, 0.5, 0.5) }), air(9141, 'pink', 'bandpass', 760, 1.6, 0.06, { tremolo: { rate: 6.4, depth: 0.4 } }), hum(49, 0.09)],
    sparkle: [shot([8, 26], [hit(4600, 0.012, 0.2), hit(1900, 0.03, 0.12)], { gain: 2.2, duration: 0.1 })] },
  // the lava behind its glass: a very low, slow roar, and it turning over
  lavaglass: { gain: 0.9, ref: 0.16, need: false, layers: [air(9151, 'brown', 'lowpass', 150, 0.9, 0.34, { mods: wander(51, 0.4, 0.4) }), air(9152, 'pink', 'bandpass', 480, 0.7, 0.14, { mods: wander(52, 1.3, 0.7) }), air(9153, 'white', 'highpass', 4200, 0.6, 0.008, { mods: wander(53, 6, 0.9) })],
    sparkle: [shot([1.6, 6], [{ ...ring(96, 0.22, 0.3, { waveform: 'sine' }), mods: [{ id: 'd', type: 'env', a: 0.001, d: 0.18, s: 0, to: [{ param: 'pitch', amount: -900 }] }] }, hit(520, 0.09, 0.7), hit(1100, 0.03, 0.3)], { duration: 0.4 }), shot([9, 30], [hit(3000, 0.02, 0.2), ring(1900, 0.12, 0.03)], { prob: 0.6 })] },
};
// the tunnel itself, all round you: air moving a long way off, and water
export const TUNNEL = { gain: 1, layers: [air(9161, 'brown', 'lowpass', 130, 0.8, 0.08, { mods: wander(61, 0.12, 0.5) }), air(9162, 'pink', 'bandpass', 330, 1.4, 0.07, { mods: wander(62, 0.16, 0.8) })],
  sparkle: [shot([3, 13], [{ ...ring(1480, 0.07, 0.07, { waveform: 'sine' }), mods: [{ id: 'd', type: 'env', a: 0.001, d: 0.05, s: 0, to: [{ param: 'pitch', amount: 700 }] }] }, hit(5200, 0.008, 0.05)], { gain: 1.3, duration: 0.2, jitter: 0.25, scatter: { near: 2, far: 9, up: 1 } }), shot([18, 60], [ring(430, 0.5, 0.05), ring(1165, 0.3, 0.02), hit(800, 0.03, 0.06)], { prob: 0.6, scatter: { near: 8, far: 20, up: 0 } })] };

/** One stroke of the engine: a thump in the cylinder and the steam let go up the pipe after it. `even` is the other end of the piston. */
export const chuff = (even = false) => ({ id: 'works_chuff_' + (even ? 'b' : 'a'), category: 'ambient', priority: 2, config: { duration: 0.5, vary: { pitch: 30, time: 0.04, filter: 120, gain: 0.8 }, layers: [
  { waveform: 'sine', freq: even ? 66 : 58, adsr: { a: 0.004, d: 0.13, s: 0, r: 0.08 }, gain: 0.5, mods: [{ id: 'd', type: 'env', a: 0.001, d: 0.09, s: 0, to: [{ param: 'pitch', amount: 900 }] }] },
  { waveform: 'noise', noiseMix: 1, noise: 'pink', noiseSeed: even ? 9172 : 9171, filter: { type: 'bandpass', freq: even ? 640 : 560, q: 0.7 }, adsr: { a: 0.012, d: 0.2, s: 0, r: 0.16 }, gain: 0.42 },
  { waveform: 'noise', noiseMix: 1, noise: 'white', noiseSeed: 9173, filter: { type: 'highpass', freq: 2400, q: 0.5 }, delay: 0.02, adsr: { a: 0.02, d: 0.26, s: 0, r: 0.2 }, gain: 0.07 },
  hit(1300, 0.012, 0.1),
] } });

// the stop lever going over, and the steam let out of the engine after it; then the valve opened again
export const LEVER = (stop) => ({ id: 'works_lever_' + (stop ? 'stop' : 'go'), category: 'ambient', priority: 4, config: { duration: stop ? 2.6 : 1.6, layers: [
  hit(420, 0.05, 0.7), ring(188, 0.34, 0.3), ring(503, 0.2, 0.12), { ...hit(1500, 0.03, 0.4), delay: 0.16 }, { ...ring(240, 0.3, 0.2), delay: 0.16 },
  { ...air(9181, 'white', 'highpass', stop ? 1700 : 2600, 0.5, stop ? 0.3 : 0.12), delay: 0.24, adsr: { a: stop ? 0.04 : 0.5, d: stop ? 1.5 : 0.5, s: 0.06, r: 0.5 } },
  { ...air(9182, 'pink', 'bandpass', 520, 0.8, stop ? 0.3 : 0.16), delay: 0.24, adsr: { a: 0.05, d: 1, s: 0, r: 0.4 } },
] } });

const LOOK_MS = 300, STALE_MS = 700, MOVE_MS = 90, FAR = 4.2, MAX = 6;   // tiles off nothing's heard, and how many at once
const at3 = (r, p, y, gx, gy) => { const q = r.L.world(p.u, p.v, y), M = r.M; return [M[0] * q[0] + M[4] * q[1] + M[8] * q[2] + M[12] + gx, M[1] * q[0] + M[5] * q[1] + M[9] * q[2] + M[13] + gy, M[2] * q[0] + M[6] * q[1] + M[10] * q[2] + M[14]]; };
/** How many doorways there are between two rooms of one building, off its own links (3 for further, or no way through). */
export function roomsApart(rooms, a, b) {
  if (a === b) return 0;
  const by = new Map(rooms.map((r) => [r.zone, r])), near = (r) => r?.links || [];
  let edge = [a.zone]; const seen = new Set(edge);
  for (let n = 1; n < 3; n++) { edge = edge.flatMap((z) => near(by.get(z))).filter((z) => !seen.has(z) && seen.add(z)); if (edge.includes(b.zone)) return n; }
  return 3;
}
const WALL = [0, 0.35, 0.62, 0.8];   // how much of it the rock keeps, by how many doorways off it is

export function createWorksSound() {
  const on = new Map(); let looked = 0, moved = 0, half = null, engine = null, tunnel = false, last = 0, dog = null, was = null;
  const lid = (id) => 'works-' + id;
  function stop() { if (dog) { clearInterval(dog); dog = null; } for (const id of on.keys()) try { AE()?.stopLoop?.(lid(id)); } catch { /* no audio */ } on.clear(); if (tunnel) try { AE()?.stopLoop?.(lid('tunnel')); } catch { /* no audio */ } tunnel = false; half = null; engine = null; was = null; looked = 0; }
  return {
    stop, on,
    // `s`: { rooms, room (yours), gx, gy where their matrices are measured from, eye [x, y, z] in absolute tiles, g the crank's angle, run 0..1, stopped, dead (a copper room, shut) }.
    // Nobody calls to say you've left, so it stops itself when the frames do.
    frame(s, now = performance.now()) {
      const A = AE(); if (!A?.loopSound || !s.room) return;
      last = now; dog ||= setInterval(() => { if (performance.now() - last > STALE_MS) stop(); }, 250);
      if (now - looked >= LOOK_MS) {
        looked = now; engine = null;
        const found = [];
        for (const r of s.rooms) for (const p of r.L?.placed || []) {
          const K = LOOPS[p.form]; if (!K || !r.M) continue;
          const at = at3(r, p, (p.y0 || 0) + 1, s.gx, s.gy), d = Math.hypot(at[0] - s.eye[0], at[1] - s.eye[1], (at[2] - s.eye[2]) * 2), wall = WALL[roomsApart(s.rooms, s.room, r)] || 0;
          if (d > FAR) continue;
          const level = K.gain * (K.need ? s.run : 1) * (s.dead ? (p.form === 'steamengine' ? 0.25 : 0) : 1);
          if (p.form === 'steamengine') engine = { at, wall };
          found.push({ id: r.zone + '/' + (p.id || p.form + p.u), form: p.form, at, wall, level, w: level / (0.2 + d) * (1 - wall) });
        }
        // two banks of receivers at most, and the loudest of the rest
        found.sort((a, b) => b.w - a.w);
        const keep = new Map(); let banks = 0;
        for (const e of found) { if (keep.size >= MAX || e.level <= 0.01 || (e.form === 'receivers' && ++banks > 2)) continue; keep.set(e.id, e); }
        for (const id of [...on.keys()]) if (!keep.has(id)) { try { A.stopLoop?.(lid(id)); } catch { /* no audio */ } on.delete(id); }
        for (const e of keep.values()) {
          const had = on.get(e.id), pos = seatSpot(...e.at); if (!pos) continue;
          if (!had) { const K = LOOPS[e.form]; try { A.loopSound({ id: lid(e.id), category: 'ambient', priority: 2, config: { gain: 1, whole: true, layers: K.layers, ...(K.sparkle ? { sparkle: K.sparkle } : {}) } }, { position: pos, ref: K.ref, rolloff: 1.1, maxDistance: FAR, whole: true, gain: e.level, doppler: false, occlusion: e.wall }); } catch { continue; } on.set(e.id, { ...e }); }
          else { Object.assign(had, { at: e.at, wall: e.wall }); if (Math.abs(had.level - e.level) > 0.03) { had.level = e.level; try { A.setLoopGain?.(lid(e.id), e.level, 0.6); } catch { /* no audio */ } } }
        }
        const want = !!s.room?.L?.spec?.cave && !s.dead;
        if (want !== tunnel) { tunnel = want; try { if (want) A.loopSound({ id: lid('tunnel'), category: 'ambient', priority: 1, config: TUNNEL }, { gain: 0.8 }); else A.stopLoop?.(lid('tunnel')); } catch { /* no audio */ } }
      }
      if (now - moved >= MOVE_MS) { moved = now; for (const [id, e] of on) { const pos = seatSpot(...e.at); if (pos) try { A.moveLoop?.(lid(id), pos, null, e.wall); } catch { /* no audio */ } } }
      if (was !== null && was !== s.stopped && engine) { const pos = seatSpot(...engine.at); if (pos) try { A.playSfx?.(LEVER(s.stopped), s.dead ? 0.15 : 0.55, { position: pos, ref: 0.2, rolloff: 1, maxDistance: FAR, occlusion: s.dead ? 0.95 : engine.wall }); } catch { /* no audio */ } }
      was = s.stopped;
      // the strokes: two to a turn, as the crank goes over each end
      const h = Math.floor(s.g / Math.PI);
      if (half != null && h !== half && engine && s.run > 0.05) { const pos = seatSpot(...engine.at); if (pos) try { A.playSfx?.(chuff(!!(h & 1)), (0.5 + 0.5 * s.run) * (s.dead ? 0.3 : 1), { position: pos, ref: 0.14, rolloff: 1.05, maxDistance: FAR, occlusion: s.dead ? 0.95 : engine.wall }); } catch { /* no audio */ } }
      half = h;
    },
  };
}
