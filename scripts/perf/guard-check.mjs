// The guard band (RENDER_TUNE.splitGuard, glass-120.md phase 5 step 4), checked headless on GLASS Lite.
//
// A redraw draws the last build's records from where the eye is now. The GPU culls what's off the screen, but it can't
// draw what the build never made: a tile the build's view culled (off the side, behind the eye, past the dressing ring)
// that the new eye would see. This builds at an eye (A), then builds fresh at the eye turned or stepped a little (B), and
// counts the tiles on B's screen whose arms or Lite records ran in B and not in A, by why A dropped them. Without the
// guard that's the redraw's gap; with it (A built with splitGuard 2) every change inside SPLIT_BAND must miss nothing.
// The far edge isn't counted: a record's haze fade is baked at its build's eye, so the fade steps at the build's rate
// whatever the cull did.
//
//   node scripts/perf/guard-check.mjs            the gate: two eyes, the band's edges, guarded; exit 1 on a miss
//   node scripts/perf/guard-check.mjs --table    four eyes, every change, without the guard and with it
//   --who                                        and the tiles missed, with A's reason
//   --full                                       every building from its arm instead of Lite
import { openScene } from './scene.mjs';
import { stubCanvas } from '../shapes/dom-stub.mjs';
import { FPS_EYE, FOOT_NEAR, FOOT_TUNE } from '../../client/game/js/panels/foot-tune.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const WHO = args.includes('--who'), TABLE = args.includes('--table'), LITE = !args.includes('--full');
// gl/lite.js fetches its chunks relative to its own URL, a file URL in Node
if (LITE) globalThis.fetch = async (u) => {
  try {
    const b = readFileSync(fileURLToPath(String(u)));
    return { ok: true, status: 200, json: async () => JSON.parse(b.toString('utf8')), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  } catch { return { ok: false, status: 404 }; }
};

const scene = await openScene({ record: false });
const { ws } = scene;
const glCanvas = stubCanvas('__guardgl', 640, 360);
let last = null;
ws.installGLWorld((cells, cam, o) => { last = { cells, cam, o }; return { canvas: glCanvas, faces: 0 }; });
ws.RENDER_TUNE.glassLite = LITE ? 1 : 0;
ws.RENDER_TUNE.splitFrame = 0;
const liteMod = LITE ? await import(new URL('../../client/game/js/panels/gl/lite.js', import.meta.url).href) : null;
if (LITE) ws.installGLLite(liteMod.liteView);

// the eye at `off` in its tile and the heading `yaw` in degrees, as the street view's free camera takes it
const foot = (off, yaw) => scene.view('marrow', 'foot', {
  external: true, hideOwnShip: true, deckOverhead: true, airport: 'default', tune: { ...FOOT_TUNE }, nearMax: FOOT_NEAR,
  mapOffset: { x: off[0], y: off[1] }, heading: yaw,
  freeCam: { x: 0.3, y: 0.1, z: FPS_EYE, yaw, pitch: 0, roll: 0, fov: 1 },
});
// a build on a held clock, with windshield's run log (`__runLog`): the tiles that ran, those off the side or behind
// fronts, and why the sweep skipped the rest
const T0 = performance.now(), D0 = Date.now();
const pn = performance.now.bind(performance), dn = Date.now;
function paint(v, guard) {
  performance.now = () => T0; Date.now = () => D0;
  ws.RENDER_TUNE.splitGuard = guard;
  const log = globalThis.__runLog = { ran: new Set(), off: new Set(), occ: new Set(), why: new Map() };
  try { last = null; scene.paint(v); }
  finally { performance.now = pn; Date.now = dn; globalThis.__runLog = null; ws.RENDER_TUNE.splitGuard = 0; }
  if (!last) throw new Error('the world pass was never reached');
  last.log = log;
  return last;
}
// some of the tile, grown 1.5 tiles about its centre and a storey up, is on B's screen
function onScreen(B, wx, wy) {
  const cam = B.cam, wc = B.o.wc || { x: 0, y: 0 }, W = B.o.cssW;
  const dx = wx - wc.x - cam.ox, dy = wy - wc.y - cam.oy;
  let lo = Infinity, hi = -Infinity, ahead = false;
  for (const z of [0, 0.6]) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const q = cam.proj(dx + a * 1.5, dy + b * 1.5, z);
    if (!(q.f > 0.05)) continue;
    ahead = true;
    if (q.sx < lo) lo = q.sx;
    if (q.sx > hi) hi = q.sx;
  }
  return ahead && hi >= 0 && lo <= W;
}
// far, faded and a Lite chunk not in yet are the haze edge and loading, which no cull widens
const EDGE = new Set(['far', 'faded', 'litewait']);
function tilesMissed(A, B) {
  const out = { off: 0, occ: 0, behind: 0, dress: 0, edge: 0, other: 0, ran: B.log.ran.size, where: [] };
  for (const t of B.log.ran) {
    if (A.log.ran.has(t)) continue;
    const [wx, wy] = t.split(',').map(Number);
    if (!onScreen(B, wx, wy)) continue;
    const w = A.log.off.has(t) ? 'off' : A.log.occ.has(t) ? 'occ' : A.log.why.get(t) || 'other';
    const k = EDGE.has(w) ? 'edge' : w in out ? w : 'other';
    out[k]++;
    if (WHO && out.where.length < 8) out.where.push(t + ':' + w);
  }
  return out;
}

const base = [0.2, -0.1];
paint(foot(base, 20), 0);
if (LITE) {
  // Lite answers null till the chunks under the window have loaded, which needs the event loop
  for (let k = 0; k < 150 && !(liteMod.liteStats().chunks >= 4); k++) { paint(foot(base, 20), 0); await new Promise((r) => setTimeout(r, 20)); }
  if (!(liteMod.liteStats().chunks > 0)) { console.error('guard-check: the Lite bake never loaded', JSON.stringify(liteMod.liteStats())); process.exit(1); }
}

// eyes whose steps below stay inside the tile (the server recentres past half a tile)
const EYES = TABLE ? [[[0.2, -0.1], 20], [[-0.1, 0.15], 110], [[-0.15, -0.05], 200], [[0.05, 0.1], 290]] : [[[0.2, -0.1], 20], [[-0.15, -0.05], 200]];
const D = Math.PI / 180, BAND = { turn: 0.35 / D, move: 0.4 };   // SPLIT_BAND, in degrees and tiles
// [label, turn in degrees, ahead, to the right]
const CHANGES = TABLE ? [
  ['turn 5°', 5, 0, 0], ['turn 10°', 10, 0, 0], ['turn 20°', 20, 0, 0], ['turn -20°', -20, 0, 0], ['turn 30°', 30, 0, 0],
  ['ahead 0.1', 0, 0.1, 0], ['ahead 0.4', 0, 0.4, 0], ['side 0.25', 0, 0, 0.25], ['back 0.4', 0, -0.4, 0],
  ['turn 15°, ahead 0.3', 15, 0.3, 0], ['turn -15°, side -0.3', -15, 0, -0.3],
] : [['turn 20°', 20, 0, 0], ['turn -20°', -20, 0, 0], ['ahead 0.4', 0, 0.4, 0], ['back 0.4', 0, -0.4, 0], ['turn 15°, side 0.3', 15, 0, 0.3]];
const inBand = (t, a, s) => Math.abs(t) <= BAND.turn + 1e-9 && Math.hypot(a, s) <= BAND.move + 1e-9;

const KEYS = ['off', 'occ', 'behind', 'dress', 'other', 'edge'];
let fails = 0;
for (const guard of TABLE ? [0, 2] : [2]) {
  console.log(`\n${guard ? 'with the guard band' : 'without the guard band'}: tiles on the later screen that ran in the later build and not the earlier, over ${EYES.length} eyes on Marrow on foot (${LITE ? 'Lite' : 'Full'})`);
  console.log(['change'.padEnd(24), ...['off side', 'behind fronts', 'behind eye', 'dressing', 'other', 'haze edge'].map((h) => h.padStart(14)), 'ran'.padStart(8)].join(''));
  for (const [label, dYaw, fwd, side] of CHANGES) {
    const sum = { off: 0, occ: 0, behind: 0, dress: 0, edge: 0, other: 0, ran: 0, where: [] };
    for (const [off, yaw] of EYES) {
      const h = yaw * D, sh = Math.sin(h), ch = Math.cos(h);
      // GLASS's heading: forward is (sin, -cos), right is (cos, sin)
      const off2 = [off[0] + fwd * sh + side * ch, off[1] - fwd * ch + side * sh];
      const A = paint(foot(off, yaw), guard), B = paint(foot(off2, yaw + dYaw), 0);
      const m = tilesMissed(A, B);
      for (const k of [...KEYS, 'ran']) sum[k] += m[k];
      if (sum.where.length < 8) sum.where.push(...m.where.slice(0, 8 - sum.where.length));
    }
    const inside = inBand(dYaw, fwd, side), missed = KEYS.filter((k) => k !== 'edge').reduce((a, k) => a + sum[k], 0);
    const bad = guard && inside && missed > 0;
    if (bad) fails++;
    console.log([(label + (inside ? '' : ' (past)')).padEnd(24), ...KEYS.map((k) => String(sum[k]).padStart(14)), String(sum.ran).padStart(8), bad ? '   ✗' : ''].join(''));
    if (WHO && sum.where.length) console.log('    ' + sum.where.join('  '));
  }
}
// The band following the eye (splitGuard 3): builds at one heading till the last builds' turns are all 0, then one turned
// TURN to the right. Its band reaches 2.5 times that to the right and GUARD_MIN (4°) to the left, and the step.
const TURN = 6, RIGHT = 2.5 * TURN + 4, LEFT = 4;
console.log(`\nthe band following the eye: built after a ${TURN}° turn right, so ${RIGHT}° right and ${LEFT}° left`);
for (const [label, dYaw, fwd, side, inside] of [
  [`turn ${RIGHT - 1}°`, RIGHT - 1, 0, 0, true], [`turn -${LEFT - 0.5}°`, -(LEFT - 0.5), 0, 0, true], [`turn ${RIGHT - 3}°, ahead 0.4`, RIGHT - 3, 0.4, 0, true],
  [`turn -12° (past)`, -12, 0, 0, false],
]) {
  const sum = { off: 0, occ: 0, behind: 0, dress: 0, edge: 0, other: 0, ran: 0, where: [] };
  for (const [off, yaw] of EYES) {
    for (let i = 0; i < 4; i++) paint(foot(off, yaw - TURN), 3);
    const A = paint(foot(off, yaw), 3);
    const h = yaw * D, sh = Math.sin(h), ch = Math.cos(h);
    const B = paint(foot([off[0] + fwd * sh + side * ch, off[1] - fwd * ch + side * sh], yaw + dYaw), 0);
    const m = tilesMissed(A, B);
    for (const k of [...KEYS, 'ran']) sum[k] += m[k];
    if (sum.where.length < 8) sum.where.push(...m.where.slice(0, 8 - sum.where.length));
  }
  const missed = KEYS.filter((k) => k !== 'edge').reduce((a, k) => a + sum[k], 0), bad = inside && missed > 0;
  if (bad) fails++;
  if (!inside && !missed && TABLE) console.log('    (past the band and nothing missed: the check may not be seeing the band)');
  console.log([label.padEnd(24), ...KEYS.map((k) => String(sum[k]).padStart(14)), String(sum.ran).padStart(8), bad ? '   ✗' : ''].join(''));
  if (WHO && sum.where.length) console.log('    ' + sum.where.join('  '));
}
if (fails) { console.error(`\nguard-check: ${fails} change(s) inside the band missed tiles a fresh build would draw`); process.exit(1); }
console.log('\nguard-check: nothing inside the band is missed');
