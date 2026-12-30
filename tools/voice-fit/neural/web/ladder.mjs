// ladder.mjs: one sentence four ways, to find where SIBYL stops sounding like a person.
//
//   <venv python> -I tools/voice-fit/neural/ladder.py <vctk> <vctk>/neural/data5 <out dir>
//   node tools/voice-fit/neural/web/ladder.mjs <out dir> [--voice <voice.bin>]
//   node tools/voice-fit/neural/web/rate.mjs <out dir>               then --score
//
// To try a learned tune (tune.py) in the vocoder's place: ladder.mjs <out dir> --plans writes plans.json for tune.py say,
// and ladder.mjs <out dir> --tune <said.json> builds the test with what it says.
//
//   real      the recording
//   vocoder   the recording's own spectrum through SIBYL's vocoder
//   person    both halves, on the person's own pitch and timing
//   tune      both halves, on tune.py's pitch and timing for the game's plan of the line
//   game      both halves, on ORACLE's pitch and timing, through the game's speak()
//
// Each step down adds one thing that isn't the person's, so the biggest drop says what to work on: the vocoder, the
// acoustic half, or ORACLE's tune and timing. All three of SIBYL's come out of the game's voice.bin and runtime, as the
// same speaker, and all four are cut to the same quiet at each end and set to the same loudness.
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { randomBytes, randomInt } from 'node:crypto';
import { join } from 'node:path';
import { ROOT, SR, gameVoice, loud, trim, wav } from './game-voice.mjs';
import { features, retime } from '../tune-plan.mjs';

const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a.splice(i, 2)[1]; };
const file = opt('--voice', join(ROOT, 'client/shared/sibyl/voice.bin')), said = opt('--tune', ''), plansOnly = a.includes('--plans'), [out] = a.filter(x => x !== '--plans');
if (!out) { console.error('usage: ladder.mjs <out dir> [--voice voice.bin] [--plans | --tune said.json]'); process.exit(2); }
if (existsSync(join(out, 'answers.json'))) { console.error(`${out} has answers in it; use a new folder`); process.exit(2); }

const NAMES = { real: 'The recording', vocoder: 'Its spectrum through the vocoder', person: "SIBYL on the person's pitch and timing", tune: 'SIBYL on learned pitch and timing', game: "SIBYL on ORACLE's pitch and timing" };
// Ordinary characters, one to a speaker: the name rolls the pace and the tune, as it does in the game.
const SEEDS = { p334: 'Tomas Reyes', p345: 'Eli Marsh', p360: 'Sam Okoro', p301: 'Ada Finch', p333: 'Joan Pell', p361: 'Nora Vance',
  p311: 'Walt Deering', p302: 'Owen Tate', p363: 'Luis Prado', p297: 'Greta Lund', p318: 'Mae Collier', p339: 'Ines Duarte' };
const KEYS = said ? ['real', 'person', 'tune', 'game'] : ['real', 'vocoder', 'person', 'game'];

const H = JSON.parse(readFileSync(join(out, 'human.json'), 'utf8')), raw = readFileSync(join(out, 'human.bin'));
const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), arr = ([at, n]) => new Float32Array(buf, at, n);
const g = await gameVoice(file), { v } = g;
if (JSON.stringify(H.phones) !== JSON.stringify(v.meta.phones)) throw new Error("the voice file's phones aren't feats.py's");

// effort 0, as a calm line has in the game, and the speaker at their own pitch: the plan is all that differs
function planned(l) {
  const who = v.speakers.indexOf(l.speaker); if (who < 0) throw new Error(`${l.speaker} isn't in ${file}`);
  const p = g.plan(SEEDS[l.speaker], l.text, { sex: g.cast[who].sex }); p.mix = [[who, 1]]; p.pitch = 1; p.line.effort = 0; return p;
}
const NP = v.meta.track.length;
if (plansOnly) {
  const ix = (p) => Math.max(0, H.phones.indexOf(p));
  writeFileSync(join(out, 'plans.json'), JSON.stringify(H.lines.map(l => ({ name: l.name, speaker: l.speaker, x: features(planned(l).line, NP, v.meta.track.indexOf('av'), ix) }))));
  console.log(`${H.lines.length} plans in ${join(out, 'plans.json')}`); process.exit(0);
}
const T = said && new Map(JSON.parse(readFileSync(said, 'utf8')).map((t, i) => [H.lines[i].name, t]));

const dir = join(out, 'wav'); mkdirSync(dir, { recursive: true });
for (const f of readdirSync(dir)) if (/^[0-9a-f]{12}\.wav$/.test(f)) unlinkSync(join(dir, f));      // an earlier build of this test
const shuffle = (x) => { for (let i = x.length - 1; i > 0; i--) { const j = randomInt(i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const sets = [], key = {}, info = [];
for (const l of shuffle([...H.lines])) {
  const F = l.frames, who = v.speakers.indexOf(l.speaker), f0 = arr(l.f0), n = sets.length + 1, plan = planned(l);
  const say = {
    real: () => arr(l.audio),
    vocoder: () => v.vocoder(arr(l.mel), f0, F),
    person: () => v.vocoder(v.acoustic({ T: F, cond: arr(l.cond), phone: Int32Array.from(arr(l.phone)), f0, effort: 0 }, who), f0, F),
    tune: () => { const t = T.get(l.name); return g.say({ ...plan, line: retime(plan.line, NP, t.sec, t.st, t.hz), register: v.register(who) }); },
    game: () => g.say(plan),
  };
  const x = Object.fromEntries(KEYS.map(k => [k, trim(say[k]())])), top = (y) => y.reduce((m, q) => Math.max(m, Math.abs(q)), 0);
  const gain = Object.fromEntries(Object.entries(x).map(([k, y]) => [k, 0.09 / loud(y)])), over = Math.max(1, ...Object.keys(x).map(k => top(x[k]) * gain[k] / 0.95));
  const clips = shuffle(Object.keys(x)).map(k => { const id = randomBytes(6).toString('hex'); wav(join(dir, id + '.wav'), x[k], gain[k] / over); return [k, id]; });
  sets.push({ n, text: l.text, clips: clips.map(([, id]) => `wav/${id}.wav`) }); key[n] = { line: l.name, clips: clips.map(([k]) => k) };
  info.push(`${String(n).padStart(2)} ${l.name}  ${Object.entries(x).map(([k, y]) => `${k} ${(y.length / SR).toFixed(1)} s`).join('  ')}`);
}
const put = (f, x) => writeFileSync(join(out, f), JSON.stringify(x, null, 1));
put('sets.json', { title: 'How much does it sound like a real person?', sets }); put('key.json', key);
put('meta.json', { order: KEYS, names: Object.fromEntries(KEYS.map(k => [k, NAMES[k]])), voice: file });
console.log(info.join('\n') + `\n${sets.length} sentences, ${sets.length * KEYS.length} clips, in ${out}`);
process.exit(0);
