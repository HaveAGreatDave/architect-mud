// pair.mjs: the game's own lines as it says them now and with a new delivery, for rate.mjs.
//
//   node tools/voice-fit/neural/web/pair.mjs <new out dir> --tune <tune.bin> [--voice <voice.bin>] [--audio | --calls]
//   node tools/voice-fit/neural/web/rate.mjs <out dir>               then --score
//
// Both go through the game's speak() by the same made-up character, so the timing and the tune are all that differ, and
// they're as long as each other. --audio leaves the test out and writes wav/<n>-old.wav and <n>-new.wav, for a machine
// to check; the lines are then all of gate-set.json's that aren't read from a book.
// --calls asks about the presenters' big calls: ORACLE's delivery (TUNING.learnedMax 0), the new one, and the new one with ORACLE's held key vowel (TUNING.learnedHold), all through the game's own equaliser.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, randomInt } from 'node:crypto';
import { join } from 'node:path';
import { ROOT, SR, gameVoice, loud, sold, trim, wav } from './game-voice.mjs';

const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a.splice(i, 2)[1]; };
const tune = opt('--tune', join(ROOT, 'client/shared/sibyl/tune.bin')), voice = opt('--voice', join(ROOT, 'client/shared/sibyl/voice.bin')), plain = a.includes('--audio'), calls = a.includes('--calls'), [out] = a.filter(x => !/^--/.test(x));
if (!out) { console.error('usage: pair.mjs <new out dir> --tune <tune.bin> [--audio]'); process.exit(2); }
if (existsSync(join(out, 'answers.json'))) { console.error(`${out} has answers in it; use a new folder`); process.exit(2); }

// Lines a character might say, short and long, asked and told; [name, sex, accent, line].
const LINES = [
  ['Ada Finch', 'female', , 'I lift with my legs. Then my legs hurt.'],
  ['Tomas Reyes', 'male', , "It doesn't have to be. It just has to happen."],
  ['Joan Pell', 'female', , "What's the strangest thing anyone's ordered?"],
  ['Eli Marsh', 'male', , 'He tipped better than the other three combined.'],
  ['Hester Vane', 'female', 'rp', "I remember the smell. Can't remember the taste."],
  ['Sam Okoro', 'male', , 'They say the upper levels still have power. Real light.'],
  ['Nora Vance', 'female', , "I know. My brother-in-law told me they were due."],
  ['Walt Deering', 'male', , "They always buy two. That's the bit that gets me."],
  ['Greta Lund', 'female', , 'Nobody has come out to look at anything in years.'],
  ['Piers Alcott', 'male', 'rp', "Somebody told me the world's got a smallest size. You can't cut past it. Like a grain."],
  ['Mae Collier', 'female', , "Does it not get to you?"],
  ['Owen Tate', 'male', , 'Whoever installed this ran the hot line straight into the cold return. Cross-connected.'],
  ['Ines Duarte', 'female', , 'Disagreements happen. At Halcyon, we believe every one of them can be resolved.'],
  ['Luis Prado', 'male', , 'I thought of something on the way here.'],
];
const CALLS = [
  ['chip vega', 'That ball is gone! A home run to deep left!', 1], ['tug brennan', 'He shoots, he scores! They have tied the game!', 1], ['marisa okoye', 'Ten thousand credits! He has done it!', 1],
  ['dusty merriman', 'Are you kidding me? Nobody makes that catch!', 0.85], ['rennie gault', 'What a save! He had no business getting to that one!', 0.85],
  ['chip vega', 'Strike three! He got him looking, and this place is on its feet!', 0.85], ['tug brennan', 'Oh, what a hit! They felt that one up in the cheap seats!', 0.85],
  ['bijou pace', 'You are not going to believe this, folks, but we have a winner!', 0.85], ['brick hardline', 'They have broken through the gate, and we are live!', 0.85],
  ['chip vega', 'Swung on, a high fly ball, and he is going back, back, back!', 0.6], ['tug brennan', 'Across the line, he drops it back, and here is the shot!', 0.6], ['neil mcmanistan', 'Look at that! That is a perfect crust!', 0.6],
].map(([name, text, excite]) => [name, , , text, excite]);
const WAYS = calls ? { hold: [9, 1], tune: [9, 0], game: [0, 0] } : { tune: null, game: null };
const gate = () => JSON.parse(readFileSync(join(ROOT, 'tools/voice-fit/ddsp/gate-set.json'), 'utf8')).lines.filter(l => l.src !== 'harvard').map((l, i) => [`Person ${i}`, i % 2 ? 'male' : 'female', i % 9 === 4 ? 'rp' : undefined, l.text]);

const g = await gameVoice(voice, tune), dir = join(out, 'wav'); mkdirSync(dir, { recursive: true });
const say = ([name, sex, accent, text], learned) => trim(g.say(g.plan(name, text, { sex, accent, learned, channel: 'npc' })));
const call = ([name, , , text, excite], [max, hold]) => { Object.assign(g.A.voiceTuning, { learnedMax: max, learnedHold: hold }); return trim(sold(g.say(g.plan(name, text, { excite })), excite, g.v.effort)); };
if (plain) {
  const L = gate(); L.forEach((l, i) => { for (const [k, on] of [['old', false], ['new', true]]) wav(join(dir, `${i}-${k}.wav`), say(l, on)); });
  writeFileSync(join(out, 'lines.json'), JSON.stringify(L.map(l => l[3]))); console.log(`${L.length} lines, both ways, in ${dir}`); process.exit(0);
}
const shuffle = (x) => { for (let i = x.length - 1; i > 0; i--) { const j = randomInt(i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; }, sets = [], key = {};
for (const l of shuffle([...(calls ? CALLS : LINES)])) {
  const n = sets.length + 1, x = Object.fromEntries(Object.entries(WAYS).map(([k, w]) => [k, calls ? call(l, w) : say(l, k === 'tune')])), top = (y) => y.reduce((m, q) => Math.max(m, Math.abs(q)), 0);
  const gain = Object.fromEntries(Object.entries(x).map(([k, y]) => [k, 0.09 / loud(y)])), over = Math.max(1, ...Object.keys(x).map(k => top(x[k]) * gain[k] / 0.95));
  const clips = shuffle(Object.keys(x)).map(k => { const id = randomBytes(6).toString('hex'); wav(join(dir, id + '.wav'), x[k], gain[k] / over); return [k, id]; });
  sets.push({ n, text: l[3], clips: clips.map(([, id]) => `wav/${id}.wav`) }); key[n] = { line: l[0], clips: clips.map(([k]) => k) };
  console.log(`${String(n).padStart(2)} ${l[0].padEnd(14)} ${Object.entries(x).map(([k, y]) => `${k} ${(y.length / SR).toFixed(2)} s`).join('  ')}  ${l[3]}`);
}
const put = (f, x) => writeFileSync(join(out, f), JSON.stringify(x, null, 1));
put('sets.json', { ...(calls ? { title: 'How well is the call made?', scale: ['1 a machine', '5 a real announcer'] } : { title: 'How much does it sound like a real person?' }), sets }); put('key.json', key);
put('meta.json', { order: Object.keys(WAYS), names: { hold: 'Learned, with the key vowel held', tune: 'SIBYL on learned pitch and timing', game: "SIBYL on ORACLE's pitch and timing" }, voice, tune });
process.exit(0);
