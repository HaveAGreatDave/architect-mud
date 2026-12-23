// worker.js: the whole voice off the page's thread. ORACLE plans the line, then either the network
// or ORACLE's own worklet code makes the sound.
//
//   in   { type: 'load', size }                                 'int8' or 'f16'
//        { type: 'speak', id, text, speaker, pitch, how }       how: 'neural' or 'oracle'
//        { type: 'drone', on }                                  speak without stopping, for the city test
//   out  { type: 'ready', speakers, f0med, loadMs, bytes }
//        { type: 'sound', id, audio, sr, planMs, soundMs, secs }
//        { type: 'drone', busyMs, wallMs, secs, worstMs }
//        { type: 'error', id, message }
//
// synth.mjs is the same file Node's tools use; serve.mjs hands it over with its `node:` imports
// pointed at a small shim that reads over HTTP.
import { NeuralVoice } from '/voice/voice.js';
import { setup } from '/voice/synth.mjs';

const LINES = ['Good evening, Coldwater. The Curtain is holding, the rain is not, and the trams are running late.',
  "I lift with my legs. Then my legs hurt.", 'Three to five business months.', 'That might just be the street light. It usually is.'];
let voice = null, synth = null, nets = null, droning = false;
const natural = {};

// The game's ORACLE has these two controllers on. The network learned from tracks without them, so
// they're put in for ORACLE's own sound and taken out when planning for the network.
function controllers(on) {
  synth.A._setSourceNet(on ? nets.source : null);
  synth.A._setConsonantNet(on ? nets.consonant : null);
}

function speak(text, speaker, pitch, how) {
  const sex = voice.meta.f0med[speaker] > 145 ? 'female' : 'male', trace = [];
  controllers(how === 'oracle');
  const t0 = performance.now();
  const plain = synth.render(text, natural[sex], trace, { tracksOnly: how === 'neural' });
  const t1 = performance.now();
  if (how === 'oracle') return { audio: plain, sr: synth.SR, planMs: 0, soundMs: t1 - t0 };
  const audio = voice.speak({ ...synth.render.last, trace }, speaker, pitch);
  return { audio, sr: voice.sr, planMs: t1 - t0, soundMs: performance.now() - t1 };
}

// Speaks one line after another at the pace a listener would hear them, back to back.
async function drone() {
  const from = performance.now(); let busy = 0, secs = 0, worst = 0;
  for (let i = 0; droning; i++) {
    const r = speak(LINES[i % LINES.length], i % voice.speakers.length, 1, 'neural'), ms = r.planMs + r.soundMs;
    busy += ms; secs += r.audio.length / r.sr; worst = Math.max(worst, ms);
    const wait = secs * 1000 - (performance.now() - from);
    await new Promise(ok => setTimeout(ok, Math.max(0, wait)));
  }
  postMessage({ type: 'drone', busyMs: busy, wallMs: performance.now() - from, secs, worstMs: worst });
}

onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'load') {
      const t = performance.now();
      const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r; };
      const buf = await (await get(`/voice/pack/voice-${m.size}.bin`)).arrayBuffer();
      voice = await NeuralVoice.load(buf);
      if (!synth) {
        const [male, female, source, consonant] = await Promise.all(['/voice/natural-male.json', '/voice/natural-female.json', '/voice/oracle-source.json', '/voice/oracle-consonant.json'].map(async u => (await get(u)).json()));
        natural.male = male.voice; natural.female = female.voice; nets = { source, consonant };
        synth = await setup();
      }
      postMessage({ type: 'ready', speakers: voice.speakers, f0med: voice.meta.f0med, loadMs: performance.now() - t, bytes: buf.byteLength });
    } else if (m.type === 'speak') {
      const r = speak(m.text, m.speaker, m.pitch, m.how);
      postMessage({ type: 'sound', id: m.id, secs: r.audio.length / r.sr, ...r }, [r.audio.buffer]);
    } else if (m.type === 'drone') {
      if (m.on && !droning) { droning = true; drone(); } else if (!m.on) droning = false;
    }
  } catch (e) { postMessage({ type: 'error', id: m.id, message: String(e?.stack || e) }); }
};
