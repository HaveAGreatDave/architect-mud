// HORN SMOKE: the cars' horns are recordings (client/game/js/panels/traffic-audio.js HORNS).
//
//   node scripts/audio/horn-smoke.mjs
//
// WHAT IT GUARDS:
//   • every car has a recorded horn that exists, and its synth horn is only the stand-in for it
//   • a held blast: its loop is inside the file with the pad after it, has no seam and no throb in it, wherever a
//     browser's decoder puts the sound (up to 40 ms either way of ours)
//   • a tap is over in a tap's time; leant on, it lasts as long as it was asked for
//   • two of the same car aren't one horn twice, and the same car always has the same one
//   • a double's second press is timed by the engine, after the first is over and inside what `at` can hold
//   • all of it goes through the outside path, and the horns are fetched when there's first a car to honk
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tally, ROOT } from './stub-context.mjs';

const { check, done } = tally('audio:horn');
const imp = (p) => import(pathToFileURL(join(ROOT, p)).href);
const { FIELD, fieldHold } = await imp('client/shared/field-recordings.js');
const T = await imp('client/game/js/panels/traffic-audio.js'), { HORNS } = T._trafficAudio;

for (const key of T.HORN_KEYS) {
  const f = FIELD[key];
  if (!check(`${key}: is a recording`, !!f && f.kind === 'horn')) continue;
  check(`${key}: its presses have levels`, f.slices.length > 0 && f.slices.every((s) => s[1] > 0.1 && s[1] < 0.6 && Number.isFinite(s[2])));
  if (!f.hold) continue;
  const [o, a, b, lu] = f.hold;
  check(`${key}: attack, loop and pad in order`, o < a && a < b && b + 0.2 <= f.dur && b - a > 0.05 && Number.isFinite(lu), f.hold.join(' '));
  const { MPEGDecoder } = await import('mpg123-decoder'), dec = new MPEGDecoder();
  await dec.ready;
  const r = dec.decode(new Uint8Array(Buffer.from(JSON.parse(readFileSync(join(ROOT, `content/audio_samples/${f.id}.json`), 'utf8')).data, 'base64'))), x = r.channelData[0], fs = r.sampleRate;
  dec.free();
  for (const shift of [0, -0.04, 0.04]) {
    const A = Math.round((a + shift) * fs), B = Math.round((b + shift) * fs), steps = [];
    for (let i = A; i < B - 1; i++) steps.push(Math.abs(x[i + 1] - x[i]));
    steps.sort((p, q) => p - q);
    const jump = Math.abs(x[A] - x[B - 1]), most = steps[Math.floor(steps.length * 0.99)];
    check(`${key}: no click in the loop, ${shift * 1000} ms out`, jump <= most * 2, `${jump.toFixed(3)} against ${most.toFixed(3)}`);
    // held a second and a half: how its level moves over 20 ms windows
    const out = new Float32Array(Math.round(1.5 * fs)).map((_, i) => x[A + (i % (B - A))]), H = Math.round(fs * 0.02), lev = [];
    for (let i = 0; i + H < out.length; i += H) { let e = 0; for (let j = 0; j < H; j++) e += out[i + j] ** 2; lev.push(10 * Math.log10(e / H + 1e-12)); }
    const m = lev.reduce((p, v) => p + v, 0) / lev.length, sd = Math.sqrt(lev.reduce((p, v) => p + (v - m) ** 2, 0) / lev.length);
    check(`${key}: it holds without throbbing, ${shift * 1000} ms out`, sd < 2.6, `${sd.toFixed(1)} dB`);
  }
}
check('no hold, no held horn', fieldHold('horn_beep') === null && fieldHold('nothing') === null);

const played = [];
const AE = { playSfx: (def, gain, opts) => { played.push({ def, gain, opts }); return {}; }, loopSound() {}, stopLoop() {}, loopState: () => null, moveLoop() {}, setLoopGain() {}, preloadSamples: (ids) => { AE.fetched = ids; } };
for (const cls of [...Object.keys(HORNS), 'something new']) {
  const tap = T.hornCue(cls, 0, 12, 1), lean = T.hornCue(cls, 1.4, 12), rec = (q) => q.layers.filter((l) => l.sample);
  check(`${cls}: a tap is a recording`, rec(tap).length === 1 && tap.layers.every((l) => l.sample || l.alt));
  check(`${cls}: and short`, tap.duration > 0.1 && tap.duration < 0.75, String(tap.duration));
  check(`${cls}: leant on, it's held off the loop`, rec(lean).length === 1 && Array.isArray(rec(lean)[0].loop) && lean.duration === 1.4);
  played.length = 0;
  T.honk(AE, cls, 'double', [1, 0, 0], 1, 0, 'car-7');
  const [p, q] = played;
  check(`${cls}: a double is two presses, the second after the first`, played.length === 2 && !p.opts.at && q.opts.at > p.def.config.duration && q.opts.at < p.def.config.duration + 0.15, `${p?.def.config.duration} then ${q?.opts.at}`);
  check(`${cls}: outside, in the air`, played.every((s) => s.opts.outside === true && s.opts.air === 1 && s.opts.position));
}
const sig = (id) => { played.length = 0; T.honk(AE, 'car', 'lean', [1, 0, 0], 1, 1.2, id); const l = played[0].def.config.layers[0]; return l.sample + l.rate; };
check('the same car has the same horn', sig('a1') === sig('a1'));
check('a street of cars has a street of horns', new Set(Array.from({ length: 24 }, (_, i) => sig('lane3:' + i))).size > 12);
T.trafficFrame(AE, [{ id: 'z', street: true, onLane: true, cls: 'car', ias: 10 }], () => [1, 0, 0], () => [1, 0, 0], { open: 1, weather: 'clear' }, 1000);
check('the horns are fetched when there is a car', AE.fetched?.length === T.HORN_KEYS.length);
done();
