// MOUNTAIN SMOKE: Mount Cinder at rest and going off (client/game/js/panels/mountain-audio.js).
//
//   node scripts/audio/mountain-smoke.mjs
//
// WHAT IT GUARDS:
//   • louder as you come, silent past its range, and there at the towns in its shadow
//   • its bursts and rockfalls are off the clock: the same for everybody, none twice and none missed between two looks
//   • the lake's loop is held near it, the roar only in an eruption, a flow only beside one, and all of it stops
//   • stones only come off the mountain, and only near its foot
//   • on foot the page hears it and the paint doesn't, so it's neither silent nor twice
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import '../shapes/dom-stub.mjs';
import { tally, ROOT } from './stub-context.mjs';

const { check, done } = tally('audio:mountain');
const imp = (p) => import(pathToFileURL(join(ROOT, p)).href);
const M = await imp('client/game/js/panels/mountain-audio.js'), seat = await imp('client/game/js/panels/seat-audio.js');
const { landforms, coneAt } = await imp('client/shared/wildlands.js'), { eruptionSlot, eruptionAt } = await imp('client/shared/eruption.js');
const { FIELD } = await imp('client/shared/field-recordings.js'), { thunderDelay } = await imp('client/shared/window-sky.js');
const l = landforms().find((q) => q.eruption);

const lv = [0, 40, 60, 90, 120, 149, 150, 400].map(M.mountainLevel);
check('louder as you come, and gone past its range', lv.every((v, i) => !i || v <= lv[i - 1]) && lv[0] === 1 && lv[6] === 0 && lv[7] === 0, lv.join(' '));
check('heard in the Deadwater, under the wind there', M.mountainLevel(Math.hypot(768 - l.x, 975 - l.y)) > 0.25 && M.mountainLevel(Math.hypot(768 - l.x, 975 - l.y)) < 0.7);

const T = 1.9e12, HOUR = 3600e3;
for (const [name, of, every] of [['bursts', M.burstOf, 24000], ['rockfalls', M.rockOf, 38000]]) {
  const whole = M.dueIn(of, every, T, T + HOUR), bits = [];
  for (let t = T; t < T + HOUR; t += 400) bits.push(...M.dueIn(of, every, t, t + 400));
  check(`${name}: some each hour and not a machine`, whole.length > 25 && whole.length < 130, String(whole.length));
  check(`${name}: looked for in pieces, the same ones once each`, bits.length === whole.length && new Set(bits.map((b) => b.seed)).size === bits.length, `${bits.length} of ${whole.length}`);
  check(`${name}: each has its recording`, whole.every((b) => FIELD[b.key]?.slices?.length));
}

// played, on a stub engine
const log = [], loops = new Set();
globalThis.AudioEngine = { loopSound: (d, o) => { loops.add(d.id); log.push(['on', d.id, o]); }, stopLoop: (id) => { loops.delete(id); log.push(['off', id]); }, moveLoop() {}, setLoopGain() {}, isLooping: (id) => loops.has(id), loopState: () => 'on',
  playSfx: (d, g, o) => log.push(['shot', d.id, o, g, d]), preloadSamples: () => Promise.resolve(), setListenerPose() {}, setOutside() {} };
if (globalThis.window && globalThis.window !== globalThis) globalThis.window.AudioEngine = globalThis.AudioEngine;   // (seat-audio.js reads it off the window)
let now = 1e6;
// `secs` of standing at (x, y) from the clock `ms`
function stand(x, y, ms, secs) {
  log.length = 0;
  for (let t = 0; t < secs * 1000; t += 450) { now += 450; seat.seatAudioFrame('t', { acX: x, acY: y, heading: 0, contacts: [] }, now); M.mountainAudioFrame(x, y, now, ms + t); }
}
const slot = eruptionSlot(l.eruption, Math.floor(T / 1000 / l.eruption.every)), quiet = (() => { for (let t = T; ; t += 5000) if ([0, 60, 120, 180, 240].every((s) => !(eruptionAt(l.eruption, t - 40000 + s * 1000)?.power > 0))) return t; })();
const foot = (() => { for (let y = l.y; y > 900; y--) if (!coneAt(l.x, y)) return [l.x, y - 1]; })();
stand(foot[0], foot[1], quiet, 240);
check('near it, at rest: the lake, and no roar', loops.has('mountain:volcano_lake') && !loops.has('mountain:volcano_roar'), [...loops].join(' '));
const shots = log.filter((e) => e[0] === 'shot');
check('bursts, from the summit', shots.some((e) => /burst|blast/.test(e[1]) && Math.hypot(e[2].position[0] - (l.x - foot[0]), e[2].position[1] - (l.y - foot[1])) < 0.01));
const rocks = shots.filter((e) => /rock/.test(e[1]));
check('stones, and only off the mountain', rocks.length && rocks.every((e) => coneAt(e[2].position[0] + foot[0], e[2].position[1] + foot[1])?.bands > 1), String(rocks.length));
check('every shot has a level and a length', shots.every((e) => e[3] > 0 && e[3] <= 1 && e[4].config.duration > 0.3 && e[4].config.layers.every((q) => Number.isFinite(q.gain))));
check('all of it is outside', log.every((e) => e[0] === 'off' || e[2].outside));
const d = Math.hypot(foot[0] - l.x, foot[1] - l.y);
stand(foot[0], foot[1], slot.start + (30 + thunderDelay(d)) * 1000, 10);
check('in an eruption: the roar, and no idle bursts over it', loops.has('mountain:volcano_roar') && !log.some((e) => e[0] === 'shot' && /burst|blast/.test(e[1])));
const lava = (() => { for (let y = l.y - 60; y < l.y + 60; y++) for (let x = l.x - 60; x < l.x + 60; x++) if (Math.hypot(x - l.x, y - l.y) > 25 && coneAt(x, y)?.part === 'lava') return [x, y]; })();
check('a flow is found beside one and not from the plain', M.nearestLava(lava[0] + 2, lava[1])?.d <= 2 && !M.nearestLava(foot[0], foot[1] - 20));
stand(lava[0] + 2, lava[1], quiet, 2);
check('and heard there', loops.has('mountain:lava_flow'));
stand(l.x + (M.HEAR + M.ROAR_HEAR) / 2, l.y, quiet, 5);   // (past the lake, inside where a roar would carry: they fade)
check('out of earshot, at rest, the loops have let go', !loops.size, [...loops].join(' '));
stand(l.x + 900, l.y, quiet, 2);
check('a long way off, nothing', !loops.size, [...loops].join(' '));
stand(foot[0], foot[1], quiet, 2); M.mountainAudioStop();
check('stopped, it stops', !loops.size);
seat.seatAudioStop();

const src = (p) => readFileSync(join(ROOT, 'client/game/js/panels', p), 'utf8'), ws = src('windshield.js'), fs = src('foot-sound.js');
check('on foot the page hears the mountain and its eruptions', /mountainAudioFrame\(s\.x, s\.y/.test(fs) && /hearEruption\(/.test(fs) && /mountainAudioStop\(\)/.test(fs));
check('and the paint leaves both to it', /if \(!v\.footAudio && !v\.bare\) try \{ mountainAudioFrame\(/.test(ws) && /!framed && !v\.footAudio\) \{[^\n]*\n[^\n]*\n\s*if \(l\) hearEruption/.test(ws));
done();
process.exit(process.exitCode || 0);
