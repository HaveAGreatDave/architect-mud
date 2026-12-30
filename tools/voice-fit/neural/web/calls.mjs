// calls.mjs: the presenters' big calls and calm lines through the game's own speak(), as samples for calls.py to measure
// and for calls-test.mjs to ask somebody about.
//
//   node tools/voice-fit/neural/web/calls.mjs <voice.bin> <out dir> [--top 7] [--wide]      then calls.py <out dir> ...
//
// Writes <n>.f32 (24 kHz, before any equaliser), its pitch and sounds a frame (<n>.f0, <n>.ph) and rows.json. --top sets how
// many semitones over their own a call may go. --wide has all eight say the same eight calls and three calm lines, which is
// enough to tell two voices apart by; without it, it's the 18 a listener can sit through. For how the game sounded at another time, run that checkout's copy of this.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, gameVoice } from './game-voice.mjs';

const a = process.argv.slice(2), wide = a.includes('--wide') && a.splice(a.indexOf('--wide'), 1), at = a.indexOf('--top'), top = at < 0 ? null : +a.splice(at, 2)[1], [file, out] = a;
if (!out) { console.error('usage: calls.mjs <voice.bin> <out dir> [--top n] [--wide]'); process.exit(2); }
const FEW = [
  ['chip vega', 'That ball is gone! A home run to deep left!', 1], ['chip vega', 'Swung on, a high fly ball, and he is going back, back, back!', 0.6], ['chip vega', 'Two on, one out, and the count is two and one.', 0],
  ['tug brennan', 'He shoots, he scores! They have tied the game!', 1], ['tug brennan', 'Oh, what a hit! They felt that one up in the cheap seats!', 0.85], ['tug brennan', 'Loose puck in the corner, and the home side comes away with it.', 0],
  ['dusty merriman', 'Are you kidding me? Nobody makes that catch!', 0.85], ['dusty merriman', 'He has not seen a good pitch since Tuesday.', 0],
  ['rennie gault', 'What a save! He had no business getting to that one!', 0.85], ['rennie gault', 'That is a tired line out there, and they know it.', 0],
  ['brick hardline', 'They have broken through the gate, and we are live!', 0.85], ['brick hardline', 'Officials say the water is safe to look at.', 0],
  ['bijou pace', 'You are not going to believe this, folks, but we have a winner!', 0.85], ['bijou pace', 'Good morning, Coldwater. It is raining again.', 0],
  ['marisa okoye', 'Ten thousand credits! He has done it!', 1], ['marisa okoye', 'The board is set, and the first question is an easy one.', 0],
  ['dex rime', 'It is all coming down, people, and I have front row seats!', 0.85], ['dex rime', 'Read the small print. Then read the smaller print.', 0],
];
const CALLS = ['Oh, what a hit!', 'It is all coming down!', 'Unbelievable! He has done it again!', 'He shoots, he scores!', 'And that is the game!', 'Are you kidding me?', 'Goal! They have tied it!', 'What a save, and we are live!'];
const CALM = ['The crowd is still finding its seats.', 'That brings up the bottom of the fourth.', 'We will be right back after this.'];
const LINES = wide ? [...new Set(FEW.map(l => l[0]))].flatMap(w => [...CALLS.map((t, i) => [w, t, i % 2 ? 0.85 : 1]), ...CALM.map(t => [w, t, 0])]) : FEW;
const g = await gameVoice(file, join(ROOT, 'client/shared/sibyl/tune.bin')), bytes = (x) => Buffer.from(x.buffer, x.byteOffset, x.length * 4);
if (top) g.v.top = top;
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'rows.json'), JSON.stringify(LINES.map(([who, text, excite], i) => {
  const j = g.plan(who, text, { excite }), y = g.say(j), inp = g.v.inputs(j.line, j.mix, j.pitch, j.register);
  for (const [k, x] of [['f32', y], ['f0', inp.f0], ['ph', inp.phone]]) writeFileSync(join(out, `${i}.${k}`), bytes(x));
  return { who, text, excite, own: g.v.register(j.mix) * j.pitch, sex: g.cast[j.mix[0][0]].sex };
})));
process.exit(0);
