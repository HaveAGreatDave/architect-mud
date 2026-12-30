// calls-test.mjs: a blind test of big calls out of folders calls.mjs made, for rate.mjs.
//
//   node tools/voice-fit/neural/web/calls-test.mjs <new out dir> <name>=<calls dir> <name>=<calls dir> ... [--calm 2]
//   node tools/voice-fit/neural/web/rate.mjs <out dir>               then --score
//
// The same line in every version, as loud as each other, in an order nobody is told.
// --calm adds that many calm lines, since what helps a call can spoil small talk. How loud a call is beside small talk
// can't be asked this way: that one is for the game.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, randomInt } from 'node:crypto';
import { join } from 'node:path';
import { loud, sold, trim, wav } from './game-voice.mjs';

const a = process.argv.slice(2), at = a.indexOf('--calm'), calm = at < 0 ? 0 : +a.splice(at, 2)[1], [out, ...ways] = a;
if (!out || ways.length < 2 || !ways.every(w => w.includes('='))) { console.error('usage: calls-test.mjs <new out dir> name=dir name=dir ... [--calm n]'); process.exit(2); }
if (existsSync(join(out, 'key.json'))) { console.error(`${out} has a test in it; use a new folder`); process.exit(2); }
const W = ways.map(w => [w.slice(0, w.indexOf('=')), w.slice(w.indexOf('=') + 1)]), rows = JSON.parse(readFileSync(join(W[0][1], 'rows.json'), 'utf8'));
for (const [k, d] of W) if (JSON.parse(readFileSync(join(d, 'rows.json'), 'utf8')).some((r, i) => r.text !== rows[i]?.text)) { console.error(`${k} has other lines`); process.exit(2); }
const shuffle = (x) => { for (let i = x.length - 1; i > 0; i--) { const j = randomInt(i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const clip = (d, i) => { const b = readFileSync(join(d, `${i}.f32`)); return trim(sold(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), rows[i].excite, true)); };
const big = rows.map((_, i) => i).filter(i => rows[i].excite), plain = shuffle(rows.map((_, i) => i).filter(i => !rows[i].excite)).slice(0, calm), sets = [], key = {};
mkdirSync(join(out, 'wav'), { recursive: true });
for (const i of shuffle([...big, ...plain])) {
  const n = sets.length + 1, x = Object.fromEntries(W.map(([k, d]) => [k, clip(d, i)])), top = (y) => y.reduce((m, q) => Math.max(m, Math.abs(q)), 0);
  const gain = Object.fromEntries(Object.entries(x).map(([k, y]) => [k, 0.09 / loud(y)])), over = Math.max(1, ...Object.keys(x).map(k => top(x[k]) * gain[k] / 0.95));
  const clips = shuffle(Object.keys(x)).map((k) => { const id = randomBytes(6).toString('hex'); wav(join(out, 'wav', id + '.wav'), x[k], gain[k] / over); return [k, id]; });
  sets.push({ n, text: rows[i].text, clips: clips.map(([, id]) => `wav/${id}.wav`) }); key[n] = { line: `${rows[i].who}, ${rows[i].excite || 'calm'}`, clips: clips.map(([k]) => k) };
}
const put = (f, x) => writeFileSync(join(out, f), JSON.stringify(x, null, 1));
put('sets.json', { title: 'How well is it said?', scale: ['1 a machine', '5 a real announcer'], sets }); put('key.json', key);
put('meta.json', { order: W.map(w => w[0]), names: Object.fromEntries(W.map(([k]) => [k, k])) });
console.log(`${sets.length} lines, ${W.length} ways, in ${out}`);
process.exit(0);
