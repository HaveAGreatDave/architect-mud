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
// The modems agreeing a speed, built sample by sample from the real V.8/V.34 signals and cut to
// about four seconds:
//   ANSam      the answerer's 2100 Hz, wobbled at 15 Hz, its phase flipped every 450 ms (the click)
//   CM / JM    V.21 FSK at 300 baud: the caller on 980/1180 Hz, the answerer on 1650/1850 over it
//   tones A/B  2400 and 1200 Hz together, with a phase reversal: the "bong"
//   line probe a comb of cosines every 150 Hz across the band: the "pshh"
//   training   random QAM symbols at 3200 baud on both carriers, a step mid-way, then dead silence
// All of it goes down a phone line: 300 to 3400 Hz and a little clipping. Returns its length.
const ANS = 1.35;                 // ANSam's length: three reversals
const D = ANS - 0.9;              // everything after it moves this much later
const TRAIN_END = 3.3 + D + 0.3;  // and the training runs a little longer
const HS_LEN = TRAIN_END + 0.05;
function handshakeBuffer() {
  const sr = ctx.sampleRate, n = Math.ceil(sr * HS_LEN);
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const TAU = Math.PI * 2;
  const seg = (a, b, fn) => { for (let i = Math.floor(a * sr); i < Math.min(n, b * sr); i++) d[i] += fn(i / sr, i / sr - a); };
  // ANSam
  seg(0, ANS, (t) => Math.sin(TAU * 2100 * t + (Math.floor(t / 0.45) % 2 ? Math.PI : 0)) * (0.8 + 0.2 * Math.sin(TAU * 15 * t)) * 0.45);
  // FSK: continuous phase, a fresh random bit every 1/300 s
  const fsk = (a, b, lo, hi, amp) => {
    let ph = 0, bit = 1, next = 0;
    seg(a, b, (t, u) => {
      if (u >= next) { bit = Math.random() < 0.5 ? 0 : 1; next += 1 / 300; }
      ph += TAU * (bit ? hi : lo) / sr;
      return Math.sin(ph) * amp;
    });
  };
  fsk(0.95 + D, 1.4 + D, 980, 1180, 0.32);
  fsk(1.05 + D, 1.4 + D, 1650, 1850, 0.22);
  // tones A and B with a reversal
  seg(1.47 + D, 1.86 + D, (t) => {
    const flip = t >= 1.66 + D ? Math.PI : 0;
    return (Math.sin(TAU * 2400 * t + flip) * 0.22 + Math.sin(TAU * 1200 * t + flip) * 0.26);
  });
  // line probe: Schroeder phases keep the comb from peaking
  const K = 25;
  seg(1.9 + D, 2.22 + D, (t) => { let s = 0; for (let k = 1; k <= K; k++) s += Math.cos(TAU * 150 * k * t + Math.PI * k * k / K); return s * 0.075; });
  seg(2.26 + D, 2.36 + D, (t) => Math.sin(TAU * 2400 * t) * 0.25);
  // training: both ends talking at once, the answerer's carrier shifting at the rate change
  const qam = (a, b, carrier, amp, step) => {
    let I = 0, Q = 0, sI = 0, sQ = 0, next = 0;
    const lv = [-3, -1, 1, 3];
    seg(a, b, (t, u) => {
      if (u >= next) { I = lv[Math.random() * 4 | 0]; Q = lv[Math.random() * 4 | 0]; next += 1 / 3200; }
      sI += (I - sI) * 0.45; sQ += (Q - sQ) * 0.45;
      const f = step && t > step ? carrier * 1.016 : carrier;
      const g = step && t > step ? amp * 1.25 : amp;
      return (sI * Math.cos(TAU * f * t) - sQ * Math.sin(TAU * f * t)) * g / 3;
    });
  };
  qam(2.4 + D, TRAIN_END, 1800, 0.3, 3.0 + D);
  qam(2.46 + D, TRAIN_END, 1920, 0.18, 0);
  // 3 ms ramps on every edge so nothing pops except the reversals, which should
  for (const [a, b] of [[0, ANS], [0.95 + D, 1.4 + D], [1.47 + D, 1.86 + D], [1.9 + D, 2.22 + D], [2.26 + D, 2.36 + D], [2.4 + D, TRAIN_END]]) {
    const r = Math.floor(0.003 * sr), i0 = Math.floor(a * sr), i1 = Math.min(n, Math.floor(b * sr));
    for (let k = 0; k < r; k++) { d[i0 + k] *= k / r; if (i1 - 1 - k >= 0) d[i1 - 1 - k] *= k / r; }
  }
  return buf;
}
let hsBuf = null, lineCurve = null;
// The phone line every modem sound goes down: 300 to 3400 Hz and a little clipping. Returns its input.
function line(gain) {
  if (!lineCurve) {
    lineCurve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; lineCurve[i] = Math.tanh(x * 1.6) / Math.tanh(1.6); }
  }
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300; hp.Q.value = 0.8;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400; lp.Q.value = 0.9;
  const sh = ctx.createWaveShaper(); sh.curve = lineCurve;
  const g = ctx.createGain(); g.gain.value = gain;
  hp.connect(lp).connect(sh).connect(g).connect(master);
  return hp;
}
// Two sines into the line from t to t + dur, with 4 ms edges.
function pair(into, t, f1, f2, dur, amp) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(amp, t + 0.004);
  g.gain.setValueAtTime(amp, t + dur - 0.004);
  g.gain.linearRampToValueAtTime(0, t + dur);
  g.connect(into);
  for (const f of [f1, f2]) { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + dur + 0.01); }
}
// Off hook: the dial tone (350 + 440 Hz, the North American one), then the number in touch tones,
// each key 90 ms with 70 ms between. Returns how long it all takes, in seconds.
const DTMF_ROW = { 1: 697, 2: 697, 3: 697, 4: 770, 5: 770, 6: 770, 7: 852, 8: 852, 9: 852, '*': 941, 0: 941, '#': 941 };
const DTMF_COL = { 1: 1209, 4: 1209, 7: 1209, '*': 1209, 2: 1336, 5: 1336, 8: 1336, 0: 1336, 3: 1477, 6: 1477, 9: 1477, '#': 1477 };
const DIAL_TONE = 1.1, KEY = 0.09, GAP = 0.07;
export function dial(number) {
  if (!ready()) return 0;
  const t = ctx.currentTime + 0.05, into = line(0.3);
  // The receiver lifts: a click, then the tone.
  burst(t - 0.04, 0.03, { gain: 0.2, freq: 1500 });
  pair(into, t, 350, 440, DIAL_TONE, 0.32);
  const keys = [...String(number)].filter((c) => c in DTMF_ROW);
  let at = t + DIAL_TONE + 0.05;
  for (const k of keys) { pair(into, at, DTMF_ROW[k], DTMF_COL[k], KEY, 0.3); at += KEY + GAP; }
  return at - ctx.currentTime + 0.25;
}
export function handshake() {
  if (!ready()) return 0;
  const t = ctx.currentTime;
  if (!hsBuf) hsBuf = handshakeBuffer();
  const src = ctx.createBufferSource(); src.buffer = hsBuf;
  src.connect(line(0.32));
  src.start(t);
  return HS_LEN;
}

// A SID-ish answer: two rising notes for yes, a low buzz for no.
export function beep(ok) {
  if (!ready()) return;
  const t = ctx.currentTime;
  if (ok) { tone(t, 660, 0.07); tone(t + 0.08, 990, 0.1); }
  else tone(t, 140, 0.32, { type: 'sawtooth', gain: 0.07 });
}
