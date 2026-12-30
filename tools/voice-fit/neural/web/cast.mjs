// cast.mjs: pack.py's small voice made into the one the game loads.
//
//   node tools/voice-fit/neural/web/cast.mjs <pack dir> [out file]     writes client/shared/sibyl/voice.bin, or the file named, to try a voice first
//
// Adds to the file's header what audio-engine.js needs to use it:
//   plan   the two voices ORACLE plans in for SIBYL: the settings behind the tracks it was trained
//          on (the 'Vox Rime' roll under data/voice/natural-*.json, as export.mjs renders)
//   cast   each speaker's sex, their accent if ORACLE plans in RP for them, and the gain that sits them level with ORACLE's own voices, since
//          VCTK's volunteers were recorded at whatever loudness they spoke
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from '../../synth.mjs';
import { NeuralVoice } from '../../../../client/shared/sibyl/voice.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..'), dir = process.argv[2];
if (!dir) { console.error('usage: cast.mjs <pack dir>'); process.exit(2); }
const b = readFileSync(join(dir, 'voice-int8.bin')), v = await NeuralVoice.load(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const { render, SR, A } = await setup();
const LINES = ['Three to five business months.', 'I lift with my legs. Then my legs hurt.', 'That might just be the street light. It usually is.'];
// loudness while talking: the pauses would make a slow line look quiet
const loud = (xs, sr) => { let e = 0, n = 0; for (const x of xs) { const w = Math.round(sr * 0.02); const fr = []; for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let k = i; k < i + w; k++) s += x[k] * x[k]; fr.push(s / w); }
  const top = Math.max(...fr); for (const f of fr) if (f > top * 0.003) { e += f; n++; } } return Math.sqrt(e / n); };

const plan = {}, target = {}, lines = {};
for (const sex of ['male', 'female']) {
  const natural = JSON.parse(readFileSync(join(ROOT, `data/voice/natural-${sex}.json`), 'utf8')).voice;
  lines[sex] = LINES.map(t => { const trace = []; render(t, natural, trace, { tracksOnly: true }); return { ...render.last, trace }; });
  // what that voice's lines really sit at, against its own f0: the register SIBYL reads a line's pitch from
  const f0 = [], NP = v.meta.track.length, av = v.meta.track.indexOf('av');
  for (const l of lines[sex]) for (let n = 0; n < l.frames; n++) if (l.tracks[n * NP + av] > 0.05) f0.push(l.tracks[n * NP]);
  f0.sort((x, y) => x - y);
  plan[sex] = { voice: natural, register: +(f0[f0.length >> 1]).toFixed(1) };
  // ORACLE's rolled voices of that sex, as heard: the level to sit at
  const rolled = ['Ada Finch', 'Tomas Reyes', 'Joan Pell', 'Eli Marsh', 'Nora Vance', 'Sam Okoro'].map(seed => loud(LINES.map(t => render(t, { ...A._voiceFor(seed, sex) }, null)), SR));
  lines[sex + 'rp'] = LINES.map(t => { const trace = []; render(t, { ...natural, accent: 'rp' }, trace, { tracksOnly: true }); return { ...render.last, trace }; });
  target[sex] = Math.exp(rolled.reduce((s, x) => s + Math.log(x), 0) / rolled.length);
}
const info = new Map(readFileSync(join(dir, '..', '..', 'speaker-info.txt'), 'utf8').split('\n').map(l => l.trim().split(/\s+/)).map(([id, , s, from]) => [id, { sex: s === 'M' ? 'male' : 'female', ...(from === 'English' ? { accent: 'rp' } : {}) }]));
// the network reads RP's own vowels only once it knows somebody here says them
if (v.speakers.some(id => info.get(id)?.accent)) { delete v.alias.ERR; delete v.alias.OWR; }
// pack.py's --also: readers outside VCTK, only ever cast by name. LibriTTS says who's a man (SPEAKERS.txt). Lombard Grid
// doesn't, and pitch alone got one wrong: g28, at 155 Hz, was called a man, but she has a woman's vocal tract (F2 to F4 add up to
// 8464 Hz, where its men stop at 8179), and she's 25th from the bottom of a corpus with 24 men (2026-12-28). So each is
// written down, off both measures, and a new one has to be.
const ALSO = { male: ['g9', 'g14', 'g22', 'g46', 'g47', 'g48', 'g53', 'l374', 'l4788', 'l4898', 'l8629'], female: ['g28'] };
for (const id of v.speakers) if (!info.has(id)) { const sex = Object.keys(ALSO).find(s => ALSO[s].includes(id)); if (!sex) { console.error(`${id}: a man or a woman? Add them to ALSO`); process.exit(1); } info.set(id, { sex }); }
const cast = v.speakers.map((id, i) => { const { sex, accent } = info.get(id); return { sex, ...(accent ? { accent } : {}), level: +(target[sex] / loud(lines[sex + (accent || '')].map(l => v.speak(l, i)), v.sr)).toFixed(3) }; });

const hl = b.readUInt32LE(0), meta = JSON.parse(b.subarray(4, 4 + hl).toString());
let head = Buffer.from(JSON.stringify({ ...meta, plan, cast }));
head = Buffer.concat([head, Buffer.alloc((4 - head.length % 4) % 4, ' ')]);
const len = Buffer.alloc(4); len.writeUInt32LE(head.length);
const out = process.argv[3] || join(ROOT, 'client/shared/sibyl/voice.bin');
writeFileSync(out, Buffer.concat([len, head, b.subarray(4 + hl)]));
console.log(`${out}\nregisters ${plan.male.register} and ${plan.female.register} Hz; ${cast.map((c, i) => `${v.speakers[i]} ${c.sex[0]} ${c.level}`).join(', ')}`);
process.exit(0);
