// A CACHET GOING ROUND (plugins/concealment): the turntable's half turn, or in a false wall the bar folding away and
// the lab coming up out of its recess (gl/room-mesh.js assembly), with the mechanism's noises. One stepper for the Room
// Stage (room-stage.js watchSpin) and for a room walked in GLASS (freelook-view.js owCachetTick), so both play the same.
// It decides nothing: the server has already turned the piece, and this only shows it going.
import { assembleBatch, spinBatch } from './gl/room-mesh.js';

export const SPIN_MS = 3000;   // a Cachet's turntable, half a turn
export const ASSEMBLE_MS = 12000;   // a Cachet in a false wall: the bar turning away and the lab coming up out of its recess

export function cachetSfx(id, duration, layers, vol = 0.5) {
  try { window.AudioEngine?.playSfx({ id, name: id, category: 'sfx', priority: 3, config: { duration, layers } }, vol); } catch { /* silent is still a reveal */ }
}
// a heavy part seating home: a low thump, a short knock of metal, a little grit
function chunk(i) {
  const f = 1 + ((i * 37) % 7 - 3) * 0.04;
  cachetSfx('sfx_cachet_chunk', 0.35, [
    { waveform: 'sine', freq: 70 * f, pitchBend: { to: 44 * f, time: 0.12 }, adsr: { a: 0.002, d: 0.16, s: 0, r: 0.08 }, gain: 0.45 },
    { waveform: 'square', freq: 210 * f, filter: { type: 'lowpass', freq: 900, q: 1.2 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.04 }, gain: 0.08 },
    { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1400 * f, q: 1.6 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.04 }, gain: 0.07 },
  ], 0.5);
}
// the mechanism's own noises: the latch letting go and dropping home, and the motor under it
const latch = (home) => cachetSfx(home ? 'sfx_cachet_lock' : 'sfx_cachet_unlatch', 0.3, [
  { waveform: 'square', freq: home ? 1800 : 2400, filter: { type: 'bandpass', freq: home ? 2200 : 3000, q: 4 }, adsr: { a: 0.001, d: 0.025, s: 0, r: 0.02 }, gain: 0.12 },
  { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 3500, q: 0.8 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.08 },
  { waveform: 'sine', freq: home ? 90 : 140, pitchBend: { to: home ? 52 : 110, time: 0.1 }, adsr: { a: 0.002, d: 0.14, s: 0, r: 0.06 }, gain: home ? 0.5 : 0.22 },
]);
const motor = (ms) => cachetSfx('sfx_cachet_motor', ms / 1000, [
  { waveform: 'sawtooth', freq: 62, pitchBend: { to: 78, time: ms / 2000 }, filter: { type: 'lowpass', freq: 420, q: 2 }, adsr: { a: 0.35, d: 0.2, s: 0.7, r: 0.5 }, gain: 0.07 },
  { waveform: 'sine', freq: 124, adsr: { a: 0.4, d: 0.2, s: 0.6, r: 0.5 }, gain: 0.05 },
  { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 700, q: 1.4 }, adsr: { a: 0.5, d: 0.2, s: 0.5, r: 0.5 }, gain: 0.03 },
], 0.4);
// A turntable's half turn, from 0 to 1 over the move: a little kick back as the latch lets go, a slow
// start for the weight of it, a run, then past home by a few degrees and back as it drops on the latch
export function turnProfile(k) {
  const KICK = 0.08, RUN = 0.86;
  if (k < KICK) return -0.012 * Math.sin(Math.PI * k / KICK);
  if (k < RUN) { const x = (k - KICK) / (RUN - KICK); return 1.025 * (x * x * x * (x * (x * 6 - 15) + 10)); }
  const x = (k - RUN) / (1 - RUN);
  return 1 + 0.025 * Math.cos(1.5 * Math.PI * x) * (1 - x);
}

// One frame of `sp` ({ mesh: buildRoom's `spin`, t0 }, kept by the caller and marked as it plays): the moving batch in
// the room's frame, its glass (an assembly's flasks; null for a turntable), and whether it's home.
export function cachetStep(sp, now) {
  const asm = !!sp.mesh.asm, ms = asm ? ASSEMBLE_MS : SPIN_MS, k = Math.min(1, Math.max(0, (now - sp.t0) / ms));
  if (!sp.started) { sp.started = true; latch(false); motor(ms * (asm ? 0.9 : 0.82)); }
  if (!asm && !sp.locked && k >= 0.86) { sp.locked = true; latch(true); }
  if (!asm) return { batch: spinBatch(sp.mesh, turnProfile(k) * Math.PI), glass: null, done: k >= 1 };
  const b = assembleBatch(sp.mesh, k);
  // each part that arrives lands with a chunk; parts that land together chunk once
  sp.landed ||= new Set();
  for (const m of sp.mesh.moves) {
    const at = m.land, key = at?.toFixed(2);   // the k each unit locks home at (gl/room-mesh.js assembly)
    if (at == null || k < at || sp.landed.has(key)) continue;
    sp.landed.add(key);
    chunk(sp.landed.size);
  }
  return { batch: b, glass: b.glass, done: k >= 1 };
}
