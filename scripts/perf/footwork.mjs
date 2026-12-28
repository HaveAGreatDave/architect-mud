// footwork: how much work one frame of the street on foot does, and has it gone up?
//
//   node scripts/perf/footwork.mjs            # measure, compare against scripts/perf/footwork.json (the gate)
//   node scripts/perf/footwork.mjs --write    # accept the current numbers as the new baseline
//   node scripts/perf/footwork.mjs --show     # print every count, pass or fail
//   node scripts/perf/footwork.mjs --rows     # and every frame's counts, to find the frame that changed
//
// The frame on foot is CPU-bound JavaScript (docs/proposals/sixty-fps.md, "How each step is measured"),
// and its milliseconds swing too much from run to run to hold in CI. So this holds the work instead:
// records streamed, floats written, arms run, groups packed into the retained arena. Under the headless
// scene with the clock stepped 16 ms a frame those are the same on every run, so a rise means the code
// does more, not that the machine was busy.
//
// Three cases, two of them on Marrow (917,909), on foot, on GLASS Lite, through the real GL pass under a fake WebGL2,
// as `movecost.mjs marrow foot --gl --lite` paints them: walking north at 0.02 tiles a frame, and turning
// in place a degree a frame for a full turn and a bit. The first 30 frames of each are settling and not
// counted. The cases run in one process, walk first, so the turn starts with what the walk left kept.
//
// The third is Halcyon Fields (899,916), which has what Marrow doesn't: parks, and fountains whose water moves every
// frame. It's crossed at a cab's speed so the parks pass through the haze. Until 2026-12-25 it wrote the water into the
// retained arena every frame and rebuilt a park's paint at each step of its fade, and neither showed on Marrow.
//
// A count may rise 10% (or by its floor, for counts near zero) before the gate fails. To find what rose:
// `movecost.mjs marrow foot --gl --lite --tally` splits the floats by layer and the loose records by kind
// and distance, and `--why` says why kept arms went live.
//
// ⚠ THE BASELINE IS CI'S NUMBERS IF THEY DIFFER FROM THIS MACHINE'S. These are counts, not bytes or
// milliseconds, so a Node version shouldn't move them, but if CI reads differently, take the figures from
// the red run's output and write them into footwork.json by hand.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openScene, PLACES } from './scene.mjs';
import { FPS_EYE, FOOT_NEAR, FOOT_TUNE } from '../../client/game/js/panels/foot-tune.js';

const BASELINE = new URL('./footwork.json', import.meta.url);
const TOL = 0.10;
const SETTLE = 30;
const CASES = [
  { key: 'marrow walk', frames: 120, speed: 0.02, turn: 0 },
  { key: 'marrow turn', frames: 400, speed: 0, turn: 1 },
  { key: 'halcyon ride', place: 'halcyon', frames: 110, speed: 0.1, turn: 0 },
];
// How far a count may rise before the gate fails: TOL of the baseline, or this many, whichever is more.
// A rebuild of the retained arena is rare and each one is a long frame, so one more fails; so does a
// rise in tiles Lite couldn't serve, which the arms then draw live.
const FLOOR = { arenaRebuilds: 0, liteMisses: 0 };
const FLOOR_DEFAULT = 2;

const args = process.argv.slice(2);
const WRITE = args.includes('--write'), SHOW = args.includes('--show'), ROWS = args.includes('--rows');

// gl/lite.js fetches its chunks relative to its own URL, which in Node is a file URL.
globalThis.fetch = async (u) => {
  try {
    const b = readFileSync(fileURLToPath(String(u)));
    return { ok: true, status: 200, json: async () => JSON.parse(b.toString('utf8')), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  } catch { return { ok: false, status: 404 }; }
};

// Seeded, so a draw that calls Math.random (windshield.js and street-kit-walk.js both do) can't make the
// counts differ between runs. On 2026-12-07 the two cases read the same unseeded too.
let seed = 0x9e3779b9;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// The scene prints warnings (surfaces that don't fit the fake texture arrays); a passing gate prints one line.
const quiet = { log: console.log, warn: console.warn, info: console.info };
console.log = console.warn = console.info = () => {};

const clock = globalThis.performance;   // the real one: openScene freezes it
const scene = await openScene({ record: false });

// The fake WebGL2, as movecost --gl builds it, counting floats written and draw calls.
let floats = 0, draws = 0;
const draw = () => { draws++; };
const fns = {
  createBuffer: () => ({}), createVertexArray: () => ({}), createTexture: () => ({}), createFramebuffer: () => ({}), createRenderbuffer: () => ({}),
  createShader: () => ({}), createProgram: () => ({}),
  bufferData: (t, size) => { if (typeof size !== 'number' && size && size.length) floats += size.length; },
  bufferSubData: (t, off, data, src = 0, len) => { floats += len ?? (data.length - src); },
  drawArrays: draw, drawElements: draw, drawArraysInstanced: draw, drawElementsInstanced: draw,
  getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
  getUniformLocation: () => ({}), getAttribLocation: () => 1,
  // the proxy hands constants back as their names, so FRAMEBUFFER_COMPLETE is this string (see movecost.mjs)
  checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
  getParameter: (q) => (q === 'MAX_TEXTURE_SIZE' ? 8192 : 16), getContextAttributes: () => ({ antialias: true }),
  getShaderInfoLog: () => '', getProgramInfoLog: () => '', getSupportedExtensions: () => [],
  getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
  fenceSync: () => ({}), clientWaitSync: () => 0x911A, getSyncParameter: () => 0x9119,
};
const host = { id: 'footwork', width: 640, height: 360, clientWidth: 640, clientHeight: 360, style: {}, addEventListener() {}, removeEventListener() {},
  getBoundingClientRect: () => ({ width: 640, height: 360, left: 0, top: 0 }) };
const gl = new Proxy({}, { get: (o, k) => (k in fns ? fns[k] : k === '__raw' ? undefined : k === 'canvas' ? host : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
host.getContext = (t) => (t === 'webgl2' ? gl : null);
const ce = document.createElement.bind(document);
document.createElement = (t, ...a) => {
  const el = ce(t, ...a);
  if (String(t).toLowerCase() === 'canvas') { const g0 = el.getContext; el.getContext = (type, ...b) => (type === 'webgl2' ? gl : g0.call(el, type, ...b)); }
  return el;
};
const { installGL } = await import(new URL('../../client/game/js/panels/gl/install.js', import.meta.url).href);
installGL(() => host);
scene.ws.RENDER_TUNE.glassLite = 1;
const { liteStats } = await import(new URL('../../client/game/js/panels/gl/lite.js', import.meta.url).href);

// The street view on foot (freelook-view.js): a free camera at standing height, FOOT_TUNE's rings, the near plane in.
const viewAt = (place) => scene.view(place, 'foot', { hour: 13, heading: 0, external: true, hideOwnShip: true, deckOverhead: true, airport: 'default',
  tune: { ...FOOT_TUNE }, nearMax: FOOT_NEAR, freeCam: { x: 0.3, y: 0, z: FPS_EYE, yaw: 0, pitch: 0, roll: 0, fov: 1 } });
let place = 'marrow', v0 = viewAt(place);
const frameView = (y, yaw) => ({ ...v0, mapCenter: { x: PLACES[place][0], y: PLACES[place][1] }, heading: yaw, mapOffset: { x: 0, y: 0 }, freeCam: { ...v0.freeCam, y, yaw } });

// ⚠ A FIXED START, NOT clock.now(): smoke and steam take their phase from the clock, and a real start
// moved their sprites and the floats written from run to run (movecost.mjs starts from the real clock).
let tNow = 1e6;
globalThis.performance = { ...clock, now: () => tNow };
// Lite answers null for a tile until its chunk has loaded, which needs the event loop, and the frames below
// never yield to it. It loads the chunks round the window's centre, which no case moves, so each place's
// start is painted until two tries in a row load nothing new.
const loadLite = async () => {
  let lastChunks = -1, steady = 0;
  for (let k = 0; k < 40 && steady < 2; k++) {
    scene.ws.paintWindshield('__perf', frameView(0, 0));
    await new Promise((r) => setTimeout(r, 20));
    const c = liteStats().chunks;
    steady = c === lastChunks && liteStats().faceHits > 0 ? steady + 1 : 0;
    lastChunks = c;
  }
};
await loadLite();
if (!(liteStats().faceHits > 0)) { Object.assign(console, quiet); console.error('footwork: the Lite bake never loaded', JSON.stringify(liteStats())); process.exit(1); }

const st = scene.ws.armKeepStats;
const ARMS = ['replayed', 'probing', 'live', 'liveRun', 'gap', 'near'];
globalThis.__solidsTally = {};
globalThis.__retainTally = {};
const t0 = tNow;
const results = {};
for (const c of CASES) {
  const rows = [];
  if (c.place && c.place !== place) { place = c.place; v0 = viewAt(place); await loadLite(); }
  for (let i = 0; i < c.frames; i++) {
    tNow = t0 + i * 16;
    const T = globalThis.__solidsTally, R = globalThis.__retainTally;
    const a0 = { ...st }, l0 = liteStats().faceMisses;
    const s0 = { loose: T.loose || 0, groupRecs: T.groupRecs || 0 };
    const r0 = { floats: R.floats || 0, miss: R.miss || 0, rebuild: R.rebuild || 0 };
    floats = 0; draws = 0;
    scene.ws.paintWindshield('__perf', frameView(-i * c.speed, i * c.turn));
    const row = { floats, draws, loose: (T.loose || 0) - s0.loose, groupRecs: (T.groupRecs || 0) - s0.groupRecs,
      arenaFloats: (R.floats || 0) - r0.floats, arenaMiss: (R.miss || 0) - r0.miss, arenaRebuilds: (R.rebuild || 0) - r0.rebuild,
      liteMisses: liteStats().faceMisses - l0 };
    for (const k of ARMS) row[k] = st[k] - a0[k];
    rows.push(row);
    if (ROWS) quiet.log(c.key + ' ' + i + ' ' + JSON.stringify(row));
  }
  const s = rows.slice(SETTLE);
  const sorted = (k) => s.map((r) => r[k]).sort((x, y) => x - y);
  const med = (k) => sorted(k)[s.length >> 1];
  const p95 = (k) => sorted(k)[Math.floor(0.95 * (s.length - 1))];
  const sum = (k) => s.reduce((n, r) => n + r[k], 0);
  // medians and p95s are per frame; the rest are totals over the settled frames
  results[c.key] = {
    looseMedian: med('loose'), looseP95: p95('loose'),
    floatsMedian: med('floats'), floatsP95: p95('floats'),
    drawsMedian: med('draws'), groupRecsMedian: med('groupRecs'),
    arenaFloats: sum('arenaFloats'), arenaMiss: sum('arenaMiss'), arenaRebuilds: sum('arenaRebuilds'),
    ...Object.fromEntries(ARMS.map((k) => [k, sum(k)])),
    liteMisses: sum('liteMisses'),
  };
}
globalThis.performance = clock;
scene.close();
Object.assign(console, quiet);

const brief = (r) => `loose ${r.looseMedian}/${r.looseP95}, floats ${r.floatsMedian}/${r.floatsP95}, liveRun ${r.liveRun}, arena ${r.arenaFloats} in ${r.arenaRebuilds} rebuilds`;
if (SHOW) for (const [k, r] of Object.entries(results)) console.log(k + ' ' + JSON.stringify(r));
if (WRITE) {
  writeFileSync(BASELINE, JSON.stringify({ cases: results }, null, 1) + '\n');
  console.log('footwork: baseline written: ' + Object.entries(results).map(([k, r]) => `${k}: ${brief(r)}`).join('; ') + '.');
  process.exit(0);
}
if (!existsSync(BASELINE)) { console.error('footwork: no baseline at scripts/perf/footwork.json (run with --write)'); process.exit(1); }
const base = JSON.parse(readFileSync(BASELINE, 'utf8')).cases;
const problems = [], fell = [];
for (const [key, r] of Object.entries(results)) {
  const b = base[key];
  if (!b) { problems.push(`${key} has no baseline (run with --write)`); continue; }
  for (const [k, v] of Object.entries(r)) {
    if (b[k] == null) { problems.push(`${key}: ${k} has no baseline (run with --write)`); continue; }
    const allow = Math.max(b[k] * TOL, FLOOR[k] ?? FLOOR_DEFAULT);
    const pct = b[k] ? ` (${v > b[k] ? '+' : ''}${((v - b[k]) / b[k] * 100).toFixed(1)}%)` : '';
    if (v - b[k] > allow) problems.push(`${key}: ${k} ${b[k]} → ${v}${pct}`);
    else if (b[k] - v > Math.max(b[k] * 0.25, FLOOR[k] ?? FLOOR_DEFAULT)) fell.push(`${key}: ${k} ${b[k]} → ${v}${pct}`);
  }
}
if (problems.length) {
  for (const p of problems) console.error(`  ✗ ${p}`);
  console.error(`footwork: a frame does more work than scripts/perf/footwork.json allows (${TOL * 100}%, or a floor for small counts). `
    + 'Find the cause with movecost.mjs <marrow|halcyon> foot --gl --lite --tally (or --why); run footwork.mjs --write only if the rise is intended.');
  process.exit(1);
}
console.log('✓ footwork: ' + Object.entries(results).map(([k, r]) => `${k}: ${brief(r)}`).join('; ')
  + (fell.length ? `. Fell by over a quarter, so run with --write to hold the gain: ${fell.join(', ')}` : '') + '.');
