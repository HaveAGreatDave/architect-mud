// peoplecost: what posing people costs, in milliseconds a person a frame.
//
//   node scripts/perf/peoplecost.mjs                 # this tree
//   node scripts/perf/peoplecost.mjs --against <dir>  # this tree and another copy of it (a worktree), frame about
//
// Everybody close up is posed on the CPU by gl/room-people.js figurePeople every frame: in a room walked in GLASS, on the
// street within a few metres, on TV. movecost and __benchRoute draw nobody, so neither says what a change to the
// animation costs. This plays crowds of the kinds the game has at 60 frames a second and times the call. It's the CPU's
// share only: the GPU skins the same meshes whatever the pose.
//
// ⚠ Milliseconds, so no gate. Two runs one after the other differ by half on a busy machine, so `--against` plays both trees in
// one process, a frame of one and then the same frame of the other, and `ratio` is the middle of the frame by frame ratios.
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const args = process.argv.slice(2), at = args.indexOf('--against'), HERE = path.resolve(import.meta.dirname, '../..');
const TREES = { now: HERE, ...(at >= 0 ? { other: path.resolve(args[at + 1]) } : {}) };
await import(pathToFileURL(path.join(HERE, 'scripts/shapes/dom-stub.mjs')));
const pose = {};
for (const [k, root] of Object.entries(TREES)) pose[k] = (await import(pathToFileURL(path.join(root, 'client/game/js/panels/gl/room-people.js')))).figurePeople;
const L = { room: {}, pieces: [], world: (u, v, h) => [u, h, v] };
const N = 12, who = (i) => ({ id: 'cost-' + i, sculpt: true, sex: i % 2 ? 'female' : 'male', figure: { height: 0.92 + 0.02 * (i % 8) }, at: [(i % 4) * 1.2 - 2, Math.floor(i / 4) * 1.2 - 1], yaw: i, pose: 'stand' });
const CROWDS = {
  walking: (i, t) => ({ ...who(i), clip: 'walk', walked: (0.9 + 0.06 * i) * t, at: [(i % 4) * 1.2, (0.9 + 0.06 * i) * t], yaw: 0 }),
  standing: (i) => who(i),
  sitting: (i) => ({ ...who(i), pose: 'sit' }),
  dancing: (i) => ({ ...who(i), manner: 'floorwork' }),
};
const out = {}, mid = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1], keys = Object.keys(TREES);
for (const [name, body] of Object.entries(CROWDS)) {
  const ms = Object.fromEntries(keys.map((k) => [k, []]));
  for (let f = 0; f < 720; f++) {
    const t = 500 + f / 60;
    for (const k of f % 2 ? keys : keys.slice().reverse()) {
      const B = Array.from({ length: N }, (_, i) => body(i, t)), a = performance.now();
      pose[k](L, B, t, { level: 'hd', hour: 14, now: 1.8e12 + t * 1000, eye: [0, 1.6, 3] });
      if (f >= 180) ms[k].push((performance.now() - a) / N);
    }
  }
  out[name] = Object.fromEntries(keys.map((k) => [k, +mid(ms[k]).toFixed(3)]));
  if (ms.other) out[name].ratio = +mid(ms.now.map((v, i) => v / ms.other[i])).toFixed(3);
}
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(10), JSON.stringify(v));
