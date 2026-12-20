// rainceiling — is the rain where the cloud is, and nowhere else?
//
//   node scripts/shapes/rainceiling.mjs
//   node scripts/shapes/rainceiling.mjs --report    # the full table
//
// Falling weather was once keyed off the day's weather STRING. It knew
// nothing about altitude and nothing about where the cells are, so it fell in clear air on top of
// an overcast and it fell over the half of the map with no cell above it. Both of those look
// exactly like rain working, which is why the report that arrived was not "the weather is wrong" —
// it was "it rains above the clouds".
//
// ⚠ COUNT WHAT FALLS, NOT THE FRAME. Rain is drawn in the world by gl/rain.js, which there's no GL here to run, so it's
// read as what that layer is handed: `lastRainAir().rate`. Snow, ash and dust are a 2-D curtain, which identifies
// itself by its shared colours, so the instrument is a `set` trap on the context. The trap watches the rain's colours
// too: in rain it has to count nothing, or the 2-D rain is back.
//
// ⚠ AND THE MUTATION CONTROL IS THE WHOLE VALUE OF IT. "No rain above the deck" is also what comes
// back when a guard higher up returned early, when the field never reached the renderer, or when
// the weather string was not one that precipitates — three ways to pass while measuring nothing.
// So every ceiling case is run twice, `RENDER_TUNE.rainGate` 1 and 0, and the 0 run has to RAIN.
// A case that is dry both ways is reported as a failure of this file rather than a pass.
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { rainRGB, snowRGB } from '../../client/shared/precip-look.js';

const REPORT = process.argv.includes('--report');

// The packet shape is `weatherFieldForClient` in plugins/flight/state.js. Two fields: one overcast
// day (a high `baseCloud`, grey over the whole map) with a big shower cell in the middle of it, and
// one clear day with a single small shower in the corner. Rain has no floor: on BOTH days it falls
// only under the cell, which is what the second and third halves of the gate are about.
const OVERCAST = {
  tick: 30, bounds: { minX: 80, maxX: 120, minY: 80, maxY: 120 }, wind: { dir: 220, kph: 18 },
  baseCloud: 0.75, falling: true,
  cells: [{ x: 100, y: 100, r: 16, vx: 0, vy: 0, type: 'precip', intensity: 0.8, precip: 'rain' }],
};
const ONE_SHOWER = {
  tick: 30, bounds: { minX: 80, maxX: 120, minY: 80, maxY: 120 }, wind: { dir: 220, kph: 18 },
  baseCloud: 0, falling: true,
  cells: [{ x: 92, y: 92, r: 7, vx: 0, vy: 0, type: 'precip', intensity: 0.9, precip: 'rain' }],
};

// The four weathers that actually put something in the air. `clear`, `cloudy` and `fog` have no
// curtain to gate and would pass this file by drawing nothing at either altitude.
const WET = ['rain', 'storm', 'snow', 'ash'];

const R = 8, N = R * 2 + 1;
const SCENE = Array.from({ length: N }, () => Array.from({ length: N }, () => ({ kind: 'land', biome: 'citycore', flr: 0 })));

// ⚠ A WRAPPER, NEVER A PATCH. The stub's own context is a proxy that synthesises members on `get`
// and silently discards anything written onto it — the trap `floorfallback.mjs` records, and it
// reads exactly like the curtain never drawing.
function watch(el) {
  const real = el.getContext('2d');
  const seen = { drops: 0 };
  // Rain and snow are coloured by the light (shared/precip-look.js), which the windscreen steps in
  // sixteenths, so the curtain is any of those 17 colours of each.
  const PRE = new Set(['rgba(200,140,90,']);
  for (let i = 0; i <= 16; i++) for (const c of [rainRGB(i / 16), rainRGB(i / 16, { acid: true }), snowRGB(i / 16)]) PRE.add(`rgba(${c[0]},${c[1]},${c[2]},`);
  const isPrecip = (v) => typeof v === 'string' && PRE.has(v.slice(0, v.lastIndexOf(',') + 1));
  const wrapped = new Proxy(real, {
    get(o, k) { const v = o[k]; return typeof v === 'function' ? (...a) => v.apply(o, a) : v; },
    set(o, k, v) { if ((k === 'strokeStyle' || k === 'fillStyle') && isPrecip(v)) seen.drops++; o[k] = v; return true; },
  });
  el.getContext = () => wrapped;
  return seen;
}

const ws = await loadWindshield();
const el = stubCanvas('__rain', 1000, 560);
const seen = watch(el);

const clock = globalThis.performance;
globalThis.performance = { ...clock, now: () => 1e6 };
// A coarse floor: this file counts the curtain, not the ground, and at the default of 1 the per-texel
// Mode-7 raster under the DOM stub was most of its CPU (see CLAUDE.md, pretest gates).
const pixelWas = ws.RENDER_TUNE.pixel;
ws.RENDER_TUNE.pixel = 16;

const problems = [], rows = [];
// How much falls in one frame: the curtain's draws, or for rain the rate gl/rain.js is handed. Painted twice — the first warms every lazy cache, and a
// cache miss is canvas work that has nothing to do with the weather.
const curtain = (view) => {
  ws.paintWindshield('__rain', view);
  const before = seen.drops;
  ws.paintWindshield('__rain', view);
  const painted = seen.drops - before, rate = ws.lastRainAir().rate;
  if (!(rate > 0)) return painted;   // the shower's own type decides: these cells rain on a snow or ash day too
  if (painted) problems.push(`${view.weather}: ${painted} of 2-D rain painted over the view — rain is gl/rain.js's alone`);
  return rate;
};

const run = (tag, view, gate) => {
  ws.RENDER_TUNE.rainGate = gate;
  let n = 0;
  try { n = curtain(view); } catch (e) { problems.push(`${tag}: threw — ${e && e.message}`); return null; }
  rows.push({ tag: `${tag} [gate ${gate}]`, n });
  return n;
};

// ── 1. THE CEILING ──────────────────────────────────────────────────────────
// `height` is `min(1, √(alt/3000))`, and the deck's own base is the same curve — `cloudBaseZ`. The
// lowest deck in the table is fog at 150 ft and the highest is clear at 3,200, so 0.06 (≈11 ft) is
// under every one of them and 1.0 (3,000 ft, where the eye stops climbing) is over all but one.
for (const weather of WET) {
  for (const [ax, ay, where] of [[100, 100, 'under the overcast']]) {
    const base = { cls: 'prop', phase: 'cruise', worldBlend: 1, map: SCENE, heading: 0, speed: 0.4, hour: 13,
      weather, wxField: OVERCAST, acX: ax, acY: ay };
    const low = run(`${weather} ${where} on the deck`, { ...base, height: 0.06 }, 1);
    // ⚠ A STEEPER CLIMB, OR THERE IS NO "ABOVE". Since 2026-11-22 the deck never sits lower than the
    // Solenne's crown (48 or 54 storeys, about 10 tiles), and the eye at height 1.0 (3,000 ft) is
    // eh + climbLift = 7.24, so the game can't put an eye over it and the gate rightly rains there.
    // The ceiling term is still the code that stops the curtain at the base, so it's asked with
    // climbLift raised for these frames: the base rises with it (sqrt(ft/3000) of the climb) but the
    // eye rises faster, and at 20 it is clear of the base and its fade band in every weather here.
    const liftWas = ws.RENDER_TUNE.climbLift;
    ws.RENDER_TUNE.climbLift = 20;
    const high = run(`${weather} ${where} at altitude`, { ...base, height: 1.0 }, 1);
    const highOff = run(`${weather} ${where} at altitude`, { ...base, height: 1.0 }, 0);
    ws.RENDER_TUNE.climbLift = liftWas;
    if (low === null || high === null || highOff === null) continue;
    if (!(low > 0)) problems.push(`${weather}: nothing fell at the bottom of an overcast that is raining — the instrument is not seeing the curtain`);
    if (high > 0) problems.push(`${weather}: ${high} of curtain drawn in clear air ABOVE the cloud base`);
    // The control: with the gate off, the same frame has to rain. Dry both ways means this case
    // proves nothing about the ceiling.
    if (!(highOff > 0)) problems.push(`${weather}: the control is dry too — with rainGate 0 the altitude frame drew ${highOff}, so nothing here is measuring the ceiling`);
  }
}

// ── 2. THE COVER ────────────────────────────────────────────────────────────
// One shower, seven tiles across, on an otherwise clear day. Under it, it rains; two dozen tiles
// away on the same map, at the same altitude, in the same weather, it must not.
for (const weather of ['rain', 'storm']) {
  const base = { cls: 'prop', phase: 'cruise', worldBlend: 1, map: SCENE, heading: 0, speed: 0.4, hour: 13,
    weather, wxField: ONE_SHOWER, height: 0.06 };
  const inside = run(`${weather} inside the shower`, { ...base, acX: 92, acY: 92 }, 1);
  const outside = run(`${weather} in the clear`, { ...base, acX: 116, acY: 116 }, 1);
  const outsideOff = run(`${weather} in the clear`, { ...base, acX: 116, acY: 116 }, 0);
  if (inside === null || outside === null || outsideOff === null) continue;
  if (!(inside > 0)) problems.push(`${weather}: nothing fell INSIDE the shower cell`);
  if (outside > 0) problems.push(`${weather}: ${outside} of curtain drawn 24 tiles from the only cloud on the map`);
  if (!(outsideOff > 0)) problems.push(`${weather}: the control is dry too — with rainGate 0 the clear-air frame drew ${outsideOff}, so nothing here is measuring the cover`);
}

// ── 3. CLOUD IS NOT RAIN ────────────────────────────────────────────────────
// The overcast covers the whole map at 0.75, and until 2026-10-03 that cover was the gate, so it
// rained on every tile of a grey day. Rain falls out of a CELL: 25 tiles from the shower, under
// the same grey sky, it must be dry. And under the shower itself, with the server's precip roll
// off (`falling: false`), it must be dry too, because the room text and the sound say so.
const NOT_FALLING = { ...OVERCAST, falling: false };
for (const weather of ['rain', 'storm', 'snow']) {
  const base = { cls: 'prop', phase: 'cruise', worldBlend: 1, map: SCENE, heading: 0, speed: 0.4, hour: 13,
    weather, height: 0.06 };
  const grey = run(`${weather} under the overcast, off the shower`, { ...base, wxField: OVERCAST, acX: 118, acY: 118 }, 1);
  const greyOff = run(`${weather} under the overcast, off the shower`, { ...base, wxField: OVERCAST, acX: 118, acY: 118 }, 0);
  const idle = run(`${weather} under the shower, nothing falling`, { ...base, wxField: NOT_FALLING, acX: 100, acY: 100 }, 1);
  const idleOff = run(`${weather} under the shower, nothing falling`, { ...base, wxField: NOT_FALLING, acX: 100, acY: 100 }, 0);
  if (grey === null || greyOff === null || idle === null || idleOff === null) continue;
  if (grey > 0) problems.push(`${weather}: ${grey} of curtain drawn under a grey sky 25 tiles from the only rain cell — the cloud floor is raining`);
  if (!(greyOff > 0)) problems.push(`${weather}: the control is dry too — with rainGate 0 the overcast frame drew ${greyOff}, so nothing here is measuring the cell`);
  if (idle > 0) problems.push(`${weather}: ${idle} of curtain drawn under a cell while the server says nothing is falling`);
  if (!(idleOff > 0)) problems.push(`${weather}: the control is dry too — with rainGate 0 the not-falling frame drew ${idleOff}, so nothing here is measuring \`falling\``);
}

// ── 4. A SKY WITH NO CELLS ──────────────────────────────────────────────────
// A clear day can seed no cell at all. The word may still say rain (the city's headline), and with no
// sample to ask, it rained everywhere under a clear sky (2026-12-16).
for (const weather of ['rain', 'storm', 'snow']) {
  const view = { cls: 'prop', phase: 'cruise', worldBlend: 1, map: SCENE, heading: 0, speed: 0.4, hour: 13,
    weather, height: 0.06, wxField: { ...ONE_SHOWER, cells: [] }, acX: 100, acY: 100 };
  const none = run(`${weather} with no cells`, view, 1), noneOff = run(`${weather} with no cells`, view, 0);
  if (none === null || noneOff === null) continue;
  if (none > 0) problems.push(`${weather}: ${none} of curtain drawn under a sky with no cells in it`);
  if (!(noneOff > 0)) problems.push(`${weather}: the control is dry too — with rainGate 0 the no-cells frame drew ${noneOff}`);
}

ws.RENDER_TUNE.rainGate = 1;
ws.RENDER_TUNE.pixel = pixelWas;
globalThis.performance = clock;

if (REPORT) {
  console.log('\n  curtain drawn, by case (precip style changes per frame):');
  for (const r of rows) console.log(`    ${String(r.n).padStart(5)}   ${r.tag}`);
}

if (problems.length) {
  console.error(`\n✗ rainceiling — ${problems.length} problem(s):`);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}

const lo = rows.filter((r) => r.n > 0).map((r) => r.n);
console.log(`✓ rainceiling: rain stops at the cloud base and outside the rain cells, across ${WET.length} precipitating weathers `
  + `— ${rows.length} frames, ${Math.min(...lo)}–${Math.max(...lo)} of curtain where it should fall and 0 where it should not.`);
console.log('  Every dry case is mutation-tested with rainGate 0, which rains: the ceiling is what stops it, not a guard higher up.');
