// excite.mjs: a blind test of big calls and calm lines, the voice in the game against a new one.
//
//   node tools/voice-fit/neural/web/excite.mjs <new voice.bin> <out dir> [--old <voice.bin>] [--measure]
//   node tools/voice-fit/ddsp/listen.mjs <out dir>               then --score
//
// --gain scales the effort. --lift <speaker>:<weight> adds a second candidate, 'lift': as a man's line gets more excited, that much
// of a naturally higher speaker is blended in, so the call goes up without asking anybody for a pitch they never spoke at.
// --big asks the calls at 0.85 and over only.
//
// The lines go through the game's own speak(), as the presenters below, so the plan, casting, pitch and effort are the
// game's. A voice with no effort input gets sibylEffort's equaliser, as it does in the game. --measure writes nothing
// and prints, for each line, how far the voice's balance and pitch rise from its calm lines to its big ones.
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { ROOT, SR, gameVoice, sold, wav } from './game-voice.mjs';

const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a.splice(i, 2)[1]; };
const gain = +opt('--gain', 1), lift = opt('--lift', ''), big = a.includes('--big') && !!a.splice(a.indexOf('--big'), 1);
const oldFile = opt('--old', join(ROOT, 'client/shared/sibyl/voice.bin')), measure = a.includes('--measure'), [newFile, out] = a.filter(x => x !== '--measure');
if (!newFile || (!out && !measure)) { console.error('usage: excite.mjs <new voice.bin> <out dir> [--old voice.bin] | --measure'); process.exit(2); }

const LINES = [
  ['chip vega', 'That ball is gone! A home run to deep left!', 1], ['chip vega', 'Swung on, a high fly ball, and he is going back, back, back!', 0.6], ['chip vega', 'Two on, one out, and the count is two and one.', 0],
  ['tug brennan', 'He shoots, he scores! They have tied the game!', 1], ['tug brennan', 'Across the line, he drops it back, and here is the shot!', 0.6], ['tug brennan', 'Loose puck in the corner, and the home side comes away with it.', 0],
  ['dusty merriman', 'Are you kidding me? Nobody makes that catch!', 0.85], ['dusty merriman', 'He has not seen a good pitch since Tuesday.', 0],
  ['rennie gault', 'What a save! He had no business getting to that one!', 0.85], ['rennie gault', 'That is a tired line out there, and they know it.', 0],
  ['brick hardline', 'We have breaking news tonight, and it is not good!', 0.6], ['bijou pace', 'You are not going to believe this, folks, but we have a winner!', 0.85], ['bijou pace', 'Good morning, Coldwater. It is raining again.', 0],
  ['marisa okoye', 'Ten thousand credits! He has done it!', 1],
  ['chip vega', 'Strike three! He got him looking, and this place is on its feet!', 0.85], ['tug brennan', 'Oh, what a hit! They felt that one up in the cheap seats!', 0.85], ['brick hardline', 'They have broken through the gate, and we are live!', 0.85],
  ['john akerson', 'Please welcome my next guest! You are going to love this one!', 0.6], ['neil mcmanistan', 'Look at that! That is a perfect crust!', 0.6],
];

async function speaker(file, lift) {
  const { v, cast, plan, say } = await gameVoice(file);
  return (seed, text, excite) => {
    const j = plan(seed, text, { excite });
    j.line.effort = (j.line.effort || 0) * gain;
    if (lift && excite > 0 && cast[j.mix[0][0]].sex[0] === 'm') {
      const [who, w] = lift.split(':'), q = w * excite, all = j.mix.reduce((t, x) => t + x[1], 0);
      j.mix = [...j.mix.map(([i, k]) => [i, k / all * (1 - q)]), [v.speakers.indexOf(who), q]];
    }
    return { y: sold(say(j), excite, v.effort), f0: v.inputs(j.line, j.mix, j.pitch, j.register).f0 };
  };
}
// dB of 1 to 4 kHz over what's under it
function balance(x) {
  const N = 1024; let hi = 0, lo = 0;
  for (let at = 0; at + N < x.length; at += 1024) for (let k = 4; k < 171; k += 2) { let re = 0, im = 0; for (let n = 0; n < N; n++) { const w = (0.5 - 0.5 * Math.cos(2 * Math.PI * n / N)) * x[at + n], p = 2 * Math.PI * k * n / N; re += w * Math.cos(p); im += w * Math.sin(p); } (k < 43 ? lo += re * re + im * im : hi += re * re + im * im); }
  return 10 * Math.log10(hi / lo);
}

const said = {};
const KEYS = ['before', 'neural', ...(lift ? ['lift'] : [])];
for (const [k, f] of [['before', oldFile], ['neural', newFile], ['lift', newFile]].slice(0, KEYS.length)) { const say = await speaker(f, k === 'lift' && lift); said[k] = LINES.map(([who, t, e]) => say(who, t, e)); }
if (measure) {
  for (const [i, [who, t, e]] of LINES.entries()) console.log(`${who.padEnd(15)} ${String(e).padEnd(5)}`, KEYS.map(k => { const { y, f0 } = said[k][i], s = f0.slice().sort(); return `${k} ${balance(y).toFixed(1).padStart(6)} dB ${s[s.length >> 1].toFixed(0).padStart(4)} Hz`; }).join('   '), t.slice(0, 40));
  process.exit(0);
}
mkdirSync(join(out, 'wav'), { recursive: true });
const pairs = LINES.flatMap((l, i) => (big && l[2] < 0.85 ? [] : KEYS.slice(1)).filter(c => c !== 'lift' || (l[2] > 0 && !/bijou|marisa/.test(l[0]))).map(c => [...l, i, c])).map(([who, t, e, i, c]) => {
  const name = { before: randomBytes(6).toString('hex'), [c]: randomBytes(6).toString('hex') };
  for (const k in name) { wav(join(out, 'wav', name[k] + '.wav'), said[k][i].y); }
  const [x, y] = Math.random() < 0.5 ? ['before', c] : [c, 'before'];
  return [{ text: t, ask: `${who.replace(/\b\w/g, x => x.toUpperCase())}: ${e ? 'which is the better excited call?' : 'which is the better calm line?'}`, a: `wav/${name[x]}.wav`, b: `wav/${name[y]}.wav` }, { a: x, b: y, who, excite: e }];
}).map(p => [Math.random(), p]).sort((p, q) => p[0] - q[0]).map(p => p[1]);
writeFileSync(join(out, 'pairs.json'), JSON.stringify(pairs.map(([p], i) => ({ n: i + 1, ...p })), null, 1));
writeFileSync(join(out, 'key.json'), JSON.stringify(Object.fromEntries(pairs.map(([, k], i) => [i + 1, k])), null, 1));
writeFileSync(join(out, 'meta.json'), JSON.stringify({ base: 'before', candidates: KEYS.slice(1) }));
console.log(`${pairs.length} pairs in ${out}`);
process.exit(0);
