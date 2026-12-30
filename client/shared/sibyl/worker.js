// worker.js: SIBYL off the main thread. audio-engine.js starts it the first time a line wants it.
//
//   out  { type: 'ready', plan, speakers: [{ id, sex, accent, f0 }], lead, rate, effort }    once the voice is loaded and timed
//        { type: 'failed', message }
//   in   { type: 'line', id, line, mix, pitch, register, mods, whisper, due }  due: ms until its sound is wanted
//        { type: 'cancel', id }
//        { type: 'time' }                                              time it again: it was too slow, or late too often, and has had a rest
//   out  { type: 'piece', id, at, audio, last }                          at: samples from the line's start
//
// Lines share the thread a piece at a time, whichever is wanted soonest first, so somebody starting
// to talk doesn't wait for a long speech on the TV to be finished.
import { NeuralVoice } from './voice.js';

let voice = null, running = false;
const jobs = new Map();
const breathe = new MessageChannel();
const turn = () => new Promise((ok) => { breathe.port1.onmessage = ok; breathe.port2.postMessage(0); });

async function run() {
  if (running) return;
  running = true;
  while (jobs.size) {
    let job = null;
    for (const j of jobs.values()) if (!job || j.due < job.due) job = j;
    try {
      const { value: p, done } = job.pieces.next();
      if (done) jobs.delete(job.id);
      else {
        for (let i = 0; i < p.audio.length; i++) p.audio[i] *= job.gain;
        job.due += (p.audio.length / voice.sr) * 1000;
        postMessage({ type: 'piece', id: job.id, ...p }, [p.audio.buffer]);
        if (p.last) jobs.delete(job.id);
      }
    } catch (e) { jobs.delete(job.id); console.error('[sibyl]', e); }
    await turn();          // lets a cancel or a new line in
  }
  running = false;
}

// How long the first piece of a line takes here, and how many seconds of speech a second makes:
// two seconds of a held vowel, three times over, the first to warm the code up.
function time() {
  const F = 400, NP = voice.meta.track.length, tracks = new Float32Array(F * NP), set = (k, v) => { const c = voice.meta.track.indexOf(k); for (let n = 0; n < F; n++) tracks[n * NP + c] = v; };
  for (const [k, v] of Object.entries({ f0: 120, av: 0.5, f1: 600, f2: 1400, f3: 2500, f4: 3500, q1: 8, q2: 14, q3: 16, q4: 14, tilt: 5000, rd: 1 })) set(k, v);
  const line = { tracks, frames: F, frame: 0.005, trace: [{ p: 'AH', at: 0 }] };
  let first = Infinity, whole = Infinity;
  for (let i = 0; i < 3; i++) {
    const t = performance.now(); let n = 0;
    for (const p of voice.stream(line, 0)) if (p && !n++) first = Math.min(first, performance.now() - t);
    whole = Math.min(whole, performance.now() - t);
  }
  return { first, rate: 2000 / whole };
}

async function load() {
  const r = await fetch(new URL('voice.bin', import.meta.url));
  if (!r.ok) throw new Error(`voice.bin: ${r.status}`);
  voice = await NeuralVoice.load(await r.arrayBuffer());
  ready();
}
function ready() {
  const { cast, plan, f0med } = voice.meta, { first, rate } = time();
  postMessage({ type: 'ready', plan, speakers: cast.map((c, i) => ({ id: voice.speakers[i], sex: c.sex, accent: c.accent, f0: f0med[i] })), lead: first / 1000, rate, effort: voice.effort });
}

onmessage = ({ data: m }) => {
  if (m.type === 'line' && voice) {
    const cast = voice.meta.cast, w = m.mix.reduce((s, x) => s + x[1], 0);
    const gain = Math.exp(m.mix.reduce((s, [i, k]) => s + k * Math.log(cast[i].level), 0) / w);
    jobs.set(m.id, { id: m.id, due: performance.now() + m.due, gain, pieces: voice.stream(m.line, m.mix, { pitch: m.pitch, register: m.register, mods: m.mods, whisper: m.whisper }) });
    run();
  } else if (m.type === 'cancel') jobs.delete(m.id);
  else if (m.type === 'time' && voice) ready();
};
load().catch((e) => postMessage({ type: 'failed', message: String(e?.message || e) }));
