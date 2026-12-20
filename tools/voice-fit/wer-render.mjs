// wer-render.mjs: say the 200-line gate set (ddsp/gate-set.json) in one or more voices, as
// 16 kHz float32 files for wer-local.py. No recording, no GPU, no Python here.
//
//   node tools/voice-fit/wer-render.mjs <out dir> <voice...>
//
// A voice is `fitted` (data/voice/fitted-voice.json with its pitch controller), `seed:<name>`
// (the voice voiceFromName rolls for that name, as an NPC gets) or `file:<voice.json>`.
// Each goes to <out dir>/<voice>/<line id>.raw, peak-normalised to -6 dBFS.
//
// Environment, for an A/B on one setting without editing the engine:
//   TUNE='{"lenite":0}'   laid over the engine's TUNING (the Voice Lab's knobs)
//   VOV='{"speed":1.3}'   laid over every voice
//   STEP=2                every second line only
//   NONETS=1              the rules alone, without the formant, source and consonant controllers
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [, , OUT, ...specs] = process.argv;
if (!OUT || !specs.length) { console.error('usage: node tools/voice-fit/wer-render.mjs <out dir> <fitted | seed:<name> | file:<voice.json>>...'); process.exit(2); }
const STEP = +(process.env.STEP || 1);
const TUNE = process.env.TUNE ? JSON.parse(process.env.TUNE) : null;
const VOV = process.env.VOV ? JSON.parse(process.env.VOV) : null;
const json = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const lines = json('tools/voice-fit/ddsp/gate-set.json').lines.filter((l, i) => i % STEP === 0);

// 48 kHz to 16 kHz: a Blackman-windowed sinc low-pass at 7.2 kHz, then every third sample.
// (Low-pass first: unfiltered, the hiss of /s/ folds into the vowels.)
const H = 48, TAPS = [];
for (let i = -H; i <= H; i++) {
  const t = (i / 3) * 0.9, s = i ? Math.sin(Math.PI * t) / (Math.PI * t) : 1;
  TAPS.push(s * (0.42 + 0.5 * Math.cos(Math.PI * i / H) + 0.08 * Math.cos(2 * Math.PI * i / H)));
}
const TSUM = TAPS.reduce((a, b) => a + b, 0);
function down3(x) {
  const y = new Float32Array(Math.floor(x.length / 3));
  for (let k = 0; k < y.length; k++) {
    let v = 0;
    for (let i = -H; i <= H; i++) { const j = 3 * k + i; if (j >= 0 && j < x.length) v += x[j] * TAPS[i + H]; }
    y[k] = v / TSUM;
  }
  return y;
}

for (const spec of specs) {
  const [kind, arg] = spec.split(/:(.*)/);
  const { render, A } = await setup({ seed: kind === 'seed' ? arg : 'Vox Rime' });
  if (!process.env.NONETS) {
    A._setFormantNet(json('client/shared/oracle-formant.json'));
    A._setSourceNet(json('client/shared/oracle-source.json'));
    A._setConsonantNet(json('client/shared/oracle-consonant.json'));
  }
  if (TUNE) Object.assign(A.voiceTuning, TUNE);
  let voice = kind === 'fitted' ? json('data/voice/fitted-voice.json').voice
    : kind === 'file' ? JSON.parse(readFileSync(arg, 'utf8')).voice
    : kind === 'seed' ? null : (() => { throw new Error('unknown voice: ' + spec); })();
  if (kind === 'fitted' && !process.env.NONETS) voice.pitchNet = json('data/voice/fitted-voice.pitch.json');
  if (VOV) voice = Object.assign(voice || {}, VOV);
  const dir = join(OUT, spec.replace(/[^a-z0-9]+/gi, '_'));
  mkdirSync(dir, { recursive: true });
  for (const l of lines) {
    const x = render(l.text, voice);
    let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
    const y = down3(x);
    for (let i = 0; i < y.length; i++) y[i] *= 0.5 / (pk || 1);
    writeFileSync(join(dir, l.id + '.raw'), Buffer.from(y.buffer));
  }
  console.log(`${spec}: ${lines.length} lines in ${dir}`);
}
