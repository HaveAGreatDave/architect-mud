// render-nw.mjs: the lexical-set frame ("Say ___ again.") and a passage in a given accent,
// so analyze.py can measure the voice the way it measured James's North West reading.
//
//   node tools/voice-fit/render-nw.mjs <out dir> <accent> [voice.json]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setup } from './synth.mjs';
const [, , OUTDIR, ACCENT = 'nw', VOICE] = process.argv;
const voice = VOICE ? JSON.parse(readFileSync(VOICE, 'utf8')).voice : undefined;
const WORDS = ['heed','hid','head','hard','hot','hoard','hood','hoot','heard','hate','hide','hoid','how','here','hair','tour',
  'bath','path','trap','last','back','cough','talk','what','home','rude','food','cold','car','father','north','no','bird','first',
  'thought','call','near','square','strut','love','blood','butter','put','good','pass'];
const PASSAGE = ['The north wind had been blowing for three days when Martha finally walked down to the harbour.',
  'You will not get out today, he said, without looking up. Nobody will.',
  'She bought a cup of tea and a bacon roll from the van by the car park, and sat on a wall to think.'];
const { render, wav, SR } = await setup();
const gap = Math.round(0.4 * SR);
const say = (list, file, frame) => {
  const parts = [], meta = []; let at = gap;
  list.forEach((w, n) => {
    const text = frame ? `Say ${w} again.` : w;
    const x = render(text, voice, null, { accent: ACCENT });
    parts.push([at, x]);
    meta.push({ part: 'part1', n, text, heard: w, t0: +(at / SR - 0.05).toFixed(3), t1: +((at + x.length) / SR).toFixed(3) });
    at += x.length + gap;
  });
  const out = new Float32Array(at);
  for (const [o, x] of parts) out.set(x, o);
  wav(join(OUTDIR, file), out, 44100);
  return meta;
};
mkdirSync(OUTDIR, { recursive: true });
writeFileSync(join(OUTDIR, 'lines.json'), JSON.stringify(say(WORDS, 'part1.wav', true)));
say(PASSAGE, 'passage.wav', false);
console.log(`${WORDS.length} words, ${PASSAGE.length} sentences, accent ${ACCENT}`);
