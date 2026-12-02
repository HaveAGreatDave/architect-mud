// The login desk's sounds (login-terminal.js), behind its AUX switch: a key click per character
// typed, the static's hiss, a clunk for each switch, a thump for the power, a SID-style beep for an
// answer. Plain WebAudio and a few nodes; SIREN is the game's synth and isn't loaded before login.
//
// The context is made on the first key or click, since a browser won't start audio before one.

let ctx = null, master = null, noiseBuf = null, hissGain = null;
let muted = false;
const LEVEL = 0.5;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : LEVEL;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // The hiss runs for as long as the desk is up; its gain is the static's level.
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.6;
  hissGain = ctx.createGain(); hissGain.gain.value = 0;
  src.connect(bp).connect(hissGain).connect(master);
  src.start();
  return ctx;
}

export function unlockSound() { const c = ensure(); if (c && c.state === 'suspended') c.resume().catch(() => {}); }
export function setMuted(m) {
  muted = !!m;
  if (master) master.gain.setTargetAtTime(muted ? 0 : LEVEL, ctx.currentTime, 0.02);
}
export function closeSound() { if (ctx) { ctx.close().catch(() => {}); ctx = master = hissGain = null; } }

// A burst of filtered noise: the body of a click or a thump.
function burst(t, dur, { gain = 0.2, type = 'highpass', freq = 2000, q = 0.7 } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.02);
}
function tone(t, freq, dur, { type = 'square', gain = 0.08, to = null } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.setValueAtTime(gain, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

const ready = () => ctx && master && ctx.state === 'running';
let lastTick = 0;
export function tick() {
  if (!ready()) return;
  const t = ctx.currentTime;
  if (t - lastTick < 0.028) return;
  lastTick = t;
  burst(t, 0.018, { gain: 0.09, freq: 2600 + Math.random() * 1200 });
}
export function clunk(on) {
  if (!ready()) return;
  const t = ctx.currentTime;
  burst(t, 0.03, { gain: 0.35, freq: on ? 1800 : 1300 });
  burst(t + 0.012, 0.07, { gain: 0.3, type: 'lowpass', freq: 380 });
}
export function hiss(level) {
  if (hissGain) hissGain.gain.setTargetAtTime(Math.max(0, level) * 0.05, ctx.currentTime, 0.08);
}
export function power(on) {
  if (!ready()) return;
  const t = ctx.currentTime;
  burst(t, 0.12, { gain: 0.4, type: 'lowpass', freq: 160 });
  if (on) tone(t + 0.02, 70, 0.5, { type: 'sine', gain: 0.12, to: 140 });
  else tone(t, 900, 0.25, { type: 'sine', gain: 0.05, to: 60 });
}
// A SID-ish answer: two rising notes for yes, a low buzz for no.
export function beep(ok) {
  if (!ready()) return;
  const t = ctx.currentTime;
  if (ok) { tone(t, 660, 0.07); tone(t + 0.08, 990, 0.1); }
  else tone(t, 140, 0.32, { type: 'sawtooth', gain: 0.07 });
}
