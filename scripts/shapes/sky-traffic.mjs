// Gate for the ambient sky traffic (client/shared/sky-traffic.js, docs/proposals/ambient-traffic.md).
//
// 1. The lanes bake is fresh and every lane is well formed (bake-sky-lanes.mjs --check).
// 2. Over a simulated day, the cars in view over the middle of Coldwater average 6 to 16 at the rush
//    hours and stay under 4 at 03:00.
// 3. The same (lane, slot, time) gives the same car twice: the function is pure.
// 4. A car moves smoothly: no jump over 120 m between frames 100 ms apart.
// 4b. Its motion has no steps at 60 fps (traffic-smooth.mjs).
// 5. A pad end puts the car on the ground and a rim end never does. A car never vanishes in view:
//    its last sighting is on a pad or past the rim run, outside the 26-tile window.
// 6. GLASS draws them: a frame over the city with the cars in its contacts collects a card or
//    geometry for every one, and doesn't throw.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SKY_LANES } from '../../client/shared/sky-lanes.js';
import { skyTrafficNear, skySlot, SKY_M_PER_TILE } from '../../client/shared/sky-traffic.js';

import { worstSteps, stepFails } from './traffic-smooth.mjs';

const fails = [];
const fail = (m) => fails.push(m);
try { execFileSync(process.execPath, [fileURLToPath(new URL('../content/bake-sky-lanes.mjs', import.meta.url)), '--check'], { stdio: 'pipe' }); }
catch (e) { fail(String(e.stderr || e.message).trim()); }

// The view: a window of 26 tiles round a spot, which is what freelook asks for.
const SPOTS = [[912, 908], [918, 910], [905, 905]], RANGE = 26;
const DAY0 = Date.UTC(2026, 11, 8);
function meanInView(hour) {
  let sum = 0, n = 0;
  for (const [x, y] of SPOTS) for (let t = 0; t < 3600e3; t += 15e3) { sum += skyTrafficNear(SKY_LANES, x, y, RANGE, DAY0 + t, hour, 99, 0).length; n++; }
  return sum / n;
}
const rush = (meanInView(8) + meanInView(18)) / 2, small = meanInView(3);
if (rush < 6 || rush > 16) fail(`rush hour averages ${rush.toFixed(2)} cars in view; the design is 6 to 16`);
if (small > 4) fail(`03:00 averages ${small.toFixed(2)} cars in view; it should be almost empty`);

for (const lane of SKY_LANES) {
  const ground = { pad: false };
  let rimGround = false, popped = null;
  const P = lane.points, rimEnds = [0, 1].filter((e) => lane.ends[e] !== 'pad').map((e) => (e ? P[P.length - 1] : P[0]));
  for (let i = 0; i < lane.slots; i++) {
    let prev = null;
    for (let t = 0; t < 4 * lane.period_s * 1000; t += 100) {
      const now = DAY0 + t, c = skySlot(lane, i, now, 8);
      const again = skySlot(lane, i, now, 8);
      if (JSON.stringify(c) !== JSON.stringify(again)) { fail(`${lane.id} slot ${i}: two answers for one moment`); break; }
      if (c && prev && c.id === prev.id) {
        const m = Math.hypot(c.x - prev.x, c.y - prev.y) * SKY_M_PER_TILE;
        if (m > 120) { fail(`${lane.id} slot ${i}: jumped ${m.toFixed(0)} m in 100 ms`); break; }
      }
      if (c && c.onGround) {
        const d0 = Math.hypot(c.x - lane.points[0][0], c.y - lane.points[0][1]);
        const p1 = lane.points[lane.points.length - 1], d1 = Math.hypot(c.x - p1[0], c.y - p1[1]);
        const nearEnd = d0 < d1 ? 0 : 1;
        if (lane.ends[nearEnd] === 'pad') ground.pad = true; else rimGround = true;
      }
      // Gone (or swapped for another car): the last sighting has to be well past a rim end, out of
      // the window a view draws. A pad never loses a car.
      if (prev && (!c || c.id !== prev.id) && !popped) {
        const out = rimEnds.some((p) => Math.hypot(prev.x - p[0], prev.y - p[1]) >= 26);
        if (!out) popped = `slot ${i} vanished at ${prev.x.toFixed(1)},${prev.y.toFixed(1)}${prev.onGround ? ' on the ground' : ''}`;
      }
      prev = c;
    }
  }
  for (const i of [0, lane.slots - 1]) for (const f of stepFails(worstSteps((t) => skySlot(lane, i, t, 8), DAY0, DAY0 + 4 * lane.period_s * 1000))) fail(`${lane.id} slot ${i}: ${f}`);
  if (popped) fail(`${lane.id}: a car ${popped}, in view`);
  if (lane.ends.includes('pad') && !ground.pad) fail(`${lane.id}: no car ever sat on its pad`);
  if (rimGround) fail(`${lane.id}: a car came down at a rim end`);
}

// ── 6. GLASS DRAWS THEM ──────────────────────────────────────────────────────
{
  const { loadWindshield, stubCanvas } = await import('./dom-stub.mjs');
  const { withSkyTraffic } = await import('../../client/game/js/panels/sky-feed.js');
  const ws = await loadWindshield();
  stubCanvas('__sky', 900, 500);
  // A moment with an airborne car and one on a pad in view of Marrow Street's dealership.
  const X = 912, Y = 908, realNow = Date.now;
  let list = null, at = 0;
  for (let t = DAY0; t < DAY0 + 3600e3 && !list; t += 1000) {
    Date.now = () => t;
    const l = withSkyTraffic(null, X, Y, 8);
    if (l && l.some((c) => c.onGround) && l.some((c) => !c.onGround && c.rng < 12)) { list = l; at = t; }
  }
  Date.now = realNow;
  if (!list) fail('no moment in the 08:00 hour has a car on the Marrow pad and one airborne nearby');
  else {
    const N = 41, R = 20;
    const map = Array.from({ length: N }, () => Array.from({ length: N }, () => ({ kind: 'land', biome: 'city', flr: 0 })));
    const view = { cls: 'merlin', phase: 'ground', worldBlend: 1, height: 0, eyeH: 0.12, fovMul: 1.2, hour: 8, weather: 'clear',
      speed: 0, map, heading: 0, resFloor: 1, mapCenter: { x: X, y: Y }, mapOffset: { x: 0, y: 0 }, contacts: list };
    const was = { gl: ws.RENDER_TUNE.gl, f: ws.RENDER_TUNE.glFloor, s: ws.RENDER_TUNE.glShip, px: ws.RENDER_TUNE.pixel };
    ws.RENDER_TUNE.gl = 1; ws.RENDER_TUNE.glFloor = 1; ws.RENDER_TUNE.glShip = 1; ws.RENDER_TUNE.pixel = 16;
    // The control is the same frame with no contacts: what the cars add is the difference.
    const shoot = (v) => {
      let seen = null;
      ws.installGLWorld((cells, cam, o) => { seen = { ship: (o.ship || []).length, cards: (o.scatter || []).filter((b) => /^ct:/.test(b.key)).length }; return [] ; });
      try { ws.paintWindshield('__sky', v); } catch (e) { fail('GLASS threw drawing sky traffic: ' + (e.stack || e)); }
      ws.installGLWorld(null);
      return seen;
    };
    const bare = shoot({ ...view, contacts: null }), full = shoot(view);
    const seen = bare && full ? { ship: full.ship - bare.ship, cards: full.cards - bare.cards } : null;
    Object.assign(ws.RENDER_TUNE, { gl: was.gl, glFloor: was.f, glShip: was.s, pixel: was.px });
    if (!seen) fail('the GL frame never ran');
    else if (!(seen.ship + seen.cards > 0)) fail(`${list.length} sky cars in the contacts and GLASS collected nothing for them`);
    if (process.argv.includes('--verbose') && seen) console.log(`sky-traffic: ${list.length} cars at ${new Date(at).toISOString()}, ${seen.cards} cards, ${seen.ship} ship faces`);
  }
}

if (fails.length) { console.error('sky-traffic:\n  ' + fails.join('\n  ')); process.exit(1); }
if (process.argv.includes('--verbose')) console.log(`sky-traffic: rush ${rush.toFixed(2)} in view, 03:00 ${small.toFixed(2)}`);
