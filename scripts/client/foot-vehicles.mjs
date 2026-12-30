// WALKING INTO VEHICLES: the real street view (freelook-view.js) on open ground off the world file, with vehicles stood in
// front of you and this script as the clock (panels/foot-vehicles.js). No DB, no GL, no port, no files.
//
//   every vehicle   has a shape at body height, and can be got on from the ground beside it
//   walked at       from eight sides: you stop at the bodywork, and never get into it
//   at a slant      you go along its side instead of sticking
//   round it        under a wing, past a car in the air over you, along the road behind it, all as before
//   it moves        one that pulls up on top of you puts you out of its side
//
//   node scripts/client/foot-vehicles.mjs [--v]
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { installSeatDom, fakeEl, step as frameStep } from './seat-harness.mjs';

registerHooks({ load(url, ctx, next) {
  if (url.endsWith('/js/net.js')) return { format: 'module', shortCircuit: true, source: 'export const sendRaw = () => {}; export const sendCmd = () => {};' };
  const r = next(url, ctx);
  if (!url.endsWith('/panels/windshield.js')) return r;
  const src = String(r.source), at = 'export function paintWindshield(id, view) {';
  if (!src.includes(at)) throw new Error('paintWindshield has moved: foot-vehicles.mjs skips it by its first line');
  return { ...r, source: src.replace(at, at + ' return;') };
} });

const VERB = process.argv.includes('--v'), fails = [];
let n = 0;
const check = (name, ok, said = '') => { n++; if (!ok) fails.push(`${name}${said ? ': ' + said : ''}`); if (VERB) console.log(`${ok ? '✓' : '✗'} ${name}${said ? '  (' + said + ')' : ''}`); };

await installSeatDom(['freelook-']);
const makeEl = globalThis.document.createElement.bind(globalThis.document), none = () => null, no = () => false;
globalThis.document.createElement = (t) => (String(t).toLowerCase() === 'canvas' ? makeEl(t)
  : Object.assign(fakeEl(String(t).toUpperCase()), { remove() {}, append() {}, prepend() {}, insertBefore() {}, replaceWith() {}, contains: no, closest: none, matches: no, toggleAttribute() {}, removeAttribute() {}, hasAttribute: no }));
let T = 1000;
Object.defineProperty(globalThis, 'performance', { value: { now: () => T, timeOrigin: 0, mark() {}, measure() {} }, configurable: true, writable: true });
const heard = { keydown: new Set(), keyup: new Set() };
globalThis.window.addEventListener = (t, fn) => heard[t]?.add(fn);
globalThis.window.removeEventListener = (t, fn) => heard[t]?.delete(fn);
console.warn = () => {};

const W = await import('../../client/game/js/panels/windshield.js');
const FL = await import('../../client/game/js/panels/freelook-view.js');
const { vehiclePlan, footVehicles, VEH_BODY } = await import('../../client/game/js/panels/foot-vehicles.js');
const { setSkyTraffic } = await import('../../client/game/js/panels/sky-feed.js');
const { isHoverBike, isHoverCraft, hoverStreetMul } = await import('../../client/shared/hover-bikes.js');
const { rideShot } = await import('../../client/game/js/panels/ride-shot.js');
const { METRE } = await import('../../client/game/js/panels/foot-tune.js');
W.RENDER_TUNE.gl = 0; W.RENDER_TUNE.glFloor = 0;
await FL.loadWindshield();
setSkyTraffic(false);

// ── every vehicle there is ───────────────────────────────────────────────────
const HOVER = ['courser', 'hedgehog', 'swift', 'merlin', 'regent', 'wolverine', 'hornet'];
const REST = ['ultralight', 'heli', 'prop', 'heavy', 'gunship', 'grasshopper', 'locust', 'divebomber', 'drake', 'wreck', 'podracer'];
const stood = (cls, x, y, hdg = 0, o = {}) => ({ id: 'v_' + cls, cls, x, y, hdg, alt: 0, ias: 0, bank: 0, pitch: 0, vs: 0, band: 'ground', onGround: true, empty: true, parked: true, ...o });
const framed = (c) => ({ ...c, dx: c.x, dy: c.y, groundZ: 0, altDiff: 0, sizeMul: c.cls === 'truck' ? W.ROAD_RIG_MUL : hoverStreetMul(c.cls) });
for (const [cls, o] of [...HOVER, ...REST].map((c) => [c, {}]).concat([['truck', { variant: 'hauler' }], ['truck', { variant: 'hauler+t' }]], ['howl', 'bike', 'hunter', 'drum', 'cart', 'pole', 'runner'].map((variant) => ['column', { variant }]))) {
  const name = cls + (o.variant ? ' ' + o.variant : ''), c = framed(stood(cls, 0, 0, 0, o)), V = footVehicles(W.vehicleSolidFaces);
  V.sync([c], 0, 0);
  // the nearest you can stand to its middle, all round
  let near = Infinity, solid = false;
  for (let a = 0; a < 360; a += 5) for (let r = 0; r < 14; r += 0.1) {
    const d = V.off(c.id, Math.sin(a * Math.PI / 180) * r * METRE, -Math.cos(a * Math.PI / 180) * r * METRE, 0);
    if (d < 0) solid = true; else if (d >= VEH_BODY) near = Math.min(near, r);
  }
  check(`${name} is solid at body height`, solid);
  if (cls !== 'column') check(`${name} can still be got into from beside it`, near < (isHoverBike(cls) ? 3.2 : isHoverCraft(cls) ? 4 : 5.5) - 0.3, near.toFixed(2) + ' m');
  if (HOVER.includes(cls)) for (const side of [1, -1]) {
    const S = rideShot(c, [-side * 1.5 * METRE, 0], 'off', 0), d = V.off(c.id, S.stand[0], S.stand[1], 0);
    check(`${name}: where you're put down getting off isn't in it`, d > 0.05, d.toFixed(2) + ' m');
  }
}

// ── the sums, on a box ───────────────────────────────────────────────────────
{
  const box = (f, g, lo, hi) => [[[f, g], [f, -g]], [[f, -g], [-f, -g]], [[-f, -g], [-f, g]], [[-f, g], [f, g]]].map(([a, b]) => [[...a, lo], [...b, lo], [...b, hi], [...a, hi]]);
  const P = vehiclePlan(box(2, 1, 0, 1.4), 0.35, 1.75);
  check('a hollow box is filled', P.at(0, 0) < -0.85, P.at(0, 0).toFixed(2));
  check('and measured from its side', Math.abs(P.at(0, 1.5) - 0.5) < 0.08 && Math.abs(P.at(2.4, 0) - 0.4) < 0.08, `${P.at(0, 1.5).toFixed(2)} ${P.at(2.4, 0).toFixed(2)}`);
  check('one over your head is nothing', vehiclePlan(box(2, 1, 2, 3), 0.35, 1.75) === null);
  check('and one under your shin', vehiclePlan(box(2, 1, 0, 0.3), 0.35, 1.75) === null);
}

// ── the view ─────────────────────────────────────────────────────────────────
const ROOT = new URL('../../', import.meta.url), RAD = 18, bare = { kind: 'air' };
const world = JSON.parse(readFileSync(new URL('client/game/flightsim-world.json', ROOT), 'utf8'));
const cell = (x, y) => world.cells[x + ',' + y];
const windowAt = (gx, gy) => Array.from({ length: 2 * RAD + 1 }, (_, j) => Array.from({ length: 2 * RAD + 1 }, (_, i) => cell(gx + i - RAD, gy + j - RAD) || bare));
const sky = { hour: 12, weather: 'clear', wind: 4, moon: 0.5, field: null }, mount = fakeEl();
const st = () => globalThis.window.__freeLook();
const eye = () => { const s = st(), v = s.freeCam.view(); return [s.gx + v.x, s.gy + v.y]; };
const key = (k, down = true) => { const e = { key: k, code: 'Key' + k.toUpperCase(), type: down ? 'keydown' : 'keyup', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, target: null, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }; for (const fn of [...heard[e.type]]) fn(e); };
const tick = (k = 1) => { for (let i = 0; i < k; i++) { T += 1000 / 60; frameStep(T); } };
const open = (gx, gy) => { if (st()) FL.closeFreelook(); FL.openFreelook({ mount, gx, gy, map: windowAt(gx, gy), sky, doors: [], onMove() {}, onExit() {}, onRecenter() {}, stand: { foot: true, x: 0, y: 0, yaw: 0, leash: 0, label: 'S', step: { gx, gy } } }); tick(4); };
const put = (p, yaw) => { const s = st(), v = s.freeCam.view(); s.freeCam.rebase(p[0] - (s.gx + v.x), p[1] - (s.gy + v.y)); s.freeCam.aimAt(yaw, 0); s.freeCam.releaseAll(); Object.assign(s.foot, { air: null, perch: 0, landed: null, lift: 0, shift: false, pending: null }); s.foot.tile = { gx: Math.round(p[0]), gy: Math.round(p[1]) }; s.foot.server = { ...s.foot.tile }; };
const m = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / METRE;
const cars = (...list) => { FL.freelookSetContacts(list); tick(2); };
const walk = (frames, each) => { key('w'); for (let i = 0; i < frames; i++) { tick(); each?.(eye()); } key('w', false); };

// grass with nothing built on it or round it
const grass = Object.entries(world.cells).filter(([, c]) => c && !c.bt && !c.mark && /grass|plain|scrub|dirt|waste/.test(`${c.kind} ${c.biome || ''}`)).map(([k]) => k.split(',').map(Number));
const spot = grass.find(([x, y], i) => i % 7 === 0 && [-1, 0, 1].every((j) => [-1, 0, 1].every((k) => { const c = cell(x + k, y + j); return c && !c.bt && !c.mark && !/water|road|street/.test(`${c.kind} ${c.biome || ''}`); })));
if (!spot) { console.log('✗ foot-vehicles: no open ground found in the world file'); process.exit(1); }
open(...spot);
if (VERB) console.log('walking at', spot);
const at = (yaw, r, side = 0) => { const a = yaw * Math.PI / 180, f = [Math.sin(a), -Math.cos(a)]; return [spot[0] + (-f[0] * r - f[1] * side) * METRE, spot[1] + (-f[1] * r + f[0] * side) * METRE]; };
const ruler = (c) => { const V = footVehicles(W.vehicleSolidFaces), f = { ...framed(c), dx: c.x - spot[0], dy: c.y - spot[1] }; V.sync([f], spot[0], spot[1]); return (p) => V.off(c.id, p[0], p[1], 0); };

cars(); put(at(0, 6), 0); walk(180);
check('with nothing there you walk straight across', m(eye(), at(0, 6)) > 3.5, m(eye(), at(0, 6)).toFixed(1) + ' m');
const clearWalk = m(eye(), at(0, 6));

for (const [cls, hdg] of [['courser', 0], ['regent', 35], ['truck', 80]]) {
  const c = stood(cls, ...spot, hdg, cls === 'truck' ? { variant: 'hauler' } : {}), off = ruler(c);
  cars(c);
  let least = Infinity, held = 0, most = 0, was = null;
  for (let yaw = 0; yaw < 360; yaw += 45) {
    put(at(yaw, 5), yaw); was = eye();
    walk(260, (p) => { least = Math.min(least, off(p)); most = Math.max(most, m(p, was)); was = p; });
    if (off(eye()) < VEH_BODY + 0.1) held++;
  }
  check(`${cls}: you never get into it`, least > VEH_BODY - 0.03, least.toFixed(3) + ' m');
  check(`${cls}: walked at from eight sides, it stops you or you round it`, held >= 5, `${held} of 8 held`);
  check(`${cls}: and nothing throws you`, most < 0.12, most.toFixed(3) + ' m in a frame');
}
{
  // along a car's side at a slant: you keep going, along it
  const c = stood('regent', ...spot, 0), off = ruler(c); cars(c);
  put([spot[0] + 1.6 * METRE, spot[1] + 2 * METRE], -20);
  const a = eye(); let least = Infinity; walk(150, (p) => { least = Math.min(least, off(p)); });
  check('at a slant you slide along its side', (a[1] - eye()[1]) / METRE > 2 && least > VEH_BODY - 0.03, `${((a[1] - eye()[1]) / METRE).toFixed(1)} m along, ${least.toFixed(2)} m off`);
}
{
  // off the ground
  cars(stood('regent', ...spot, 0, { band: 'low', onGround: false, alt: 20 })); put(at(90, 6), 90); walk(180);
  check('one flying over you isn\'t in your way', m(eye(), at(90, 6)) > clearWalk - 0.2, m(eye(), at(90, 6)).toFixed(1) + ' m');
  cars(stood('regent', ...spot, 0, { pad: 6 })); put(at(90, 6), 90); walk(180);
  check('nor one on a roof pad above', m(eye(), at(90, 6)) > clearWalk - 0.2);
}
{
  // it pulls up on top of you
  const c = stood('regent', ...spot, 0), off = ruler(c); cars(); put([spot[0] + 0.3 * METRE, spot[1]], 0);
  cars(c); const a = off(eye()); let most = 0, was = eye(); for (let i = 0; i < 60; i++) { tick(); most = Math.max(most, m(eye(), was)); was = eye(); }
  check('one that stops on top of you puts you out of its side', a < 0.1 && off(eye()) > VEH_BODY - 0.03, `${a.toFixed(2)} to ${off(eye()).toFixed(2)} m`);
  check('at a shove, not a jump', most < 0.1, most.toFixed(3) + ' m in a frame');
  const s = eye(); tick(30); check('and then leaves you be', m(s, eye()) < 0.01);
}
FL.closeFreelook();
console.log(fails.length ? `✗ foot-vehicles: ${fails.length} of ${n} failed\n  ${fails.join('\n  ')}` : `✓ foot-vehicles: ${n} checks`);
process.exit(fails.length ? 1 : 0);
