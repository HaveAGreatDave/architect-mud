// BLACKDAMP'S ROOMS, BUILT (docs/proposals/blackdamp.md): all fourteen off content/, with no browser.
//
//   node scripts/gl/blackdamp-smoke.mjs
//
// WHAT IT GUARDS:
//   • every room builds and bakes with no NaN in it, and none is over the vertices that go up a slice a frame: the listening
//     hall was 900,000 once, and took longer to arrive than anybody would stand there
//   • every room has a lamp in it, and a room cut in rock is a cave with its lava where the plan says
//   • what moves (gl/works-live.js) builds at rest, at full speed and with the plant stopped, and moves; the pens draw what
//     they're told and keep what they've drawn
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), im = (p) => import(pathToFileURL(join(ROOT, p)).href);
await im('scripts/shapes/dom-stub.mjs');
const { roomLayout, layRows, roomSpecOf } = await im('client/shared/room-layout.js'), { buildRoom } = await im('client/game/js/panels/gl/room-mesh.js'), { bakeRoomLight } = await im('client/game/js/panels/gl/room-bake.js');
const { worksBatch, hasWorks } = await im('client/game/js/panels/gl/works-live.js'), { createWorks, createPens } = await im('client/game/js/panels/works-live.js');

const MOST = 640_000;   // solid vertices in one room
let bad = 0, n = 0; const check = (what, ok, more = '') => { n++; if (!ok) { bad++; console.error(`FAIL ${what}${more ? ': ' + more : ''}`); } };
const read = (p) => JSON.parse(fs.readFileSync(join(ROOT, p), 'utf8'));
const KEYS = ['lookout', 'mast', 'check', 'upper', 'lower', 'workshop', 'mess', 'hall', 'hangar', 'bunks', 'dark', 'map', 'steam', 'lava'];
const rows = fs.readdirSync(join(ROOT, 'content/furniture')).filter((f) => f.startsWith('furn_blackdamp_')).map((f) => read('content/furniture/' + f));
const nans = (b) => { const d = b.data, m = b.n * 12; let c = 0; for (let i = 0; i < m; i++) if (!Number.isFinite(d[i])) c++; return c; };
const table = [], lit = {};
for (const k of KEYS) {
  const z = read(`content/zones/zone_blackdamp_${k}.json`);
  const spec = roomSpecOf(z.flags), laid = layRows(rows.filter((f) => f.zone_id === z.id), spec), L = roomLayout(spec, Array.isArray(laid) ? laid : laid.pieces || []);
  const m = buildRoom(L, { seed: 1, lampOn: true, doorsIn: true }), all = [m.solid, ...m.textured.values()], b = L.spec.mood && bakeRoomLight(m, L, L.spec.mood);
  check(`${k} has no NaN in it`, all.every((q) => !nans(q)));
  check(`${k} is under ${MOST} vertices`, m.solid.n < MOST, String(m.solid.n));
  check(`${k} bakes, off at least two lamps`, !!b?.light && b.lamps.length >= 2 && b.light.every(Number.isFinite), String(b?.lamps?.length));
  lit[k] = L; table.push(`${k.padEnd(9)} ${String(m.solid.n).padStart(7)} solid  ${String(L.placed.length).padStart(2)} pieces  ${b?.lamps.length} lamps`);
}
check('nine of them are cut in rock', KEYS.filter((k) => lit[k].spec.cave).length === 9, KEYS.filter((k) => lit[k].spec.cave).join(' '));
check('and the gallery is on a lava fall', !!lit.lava.spec.cave?.vents?.some((v) => v.fall));

// with the plant stopped: a room cut in rock is dark but for its lava, and any other room is as the game draws one with its lamps out
const { interiorRoomsOf } = await im('client/game/js/panels/room-interiors.js'), { interiorsFrame } = await im('client/game/js/panels/glass/interiors-near.js');
const inDark = (k) => { const z = read(`content/zones/zone_blackdamp_${k}.json`), r = interiorRoomsOf({ tile: { x: 0, y: 0 }, rooms: [{ zone: z.id + '_dark', spec: roomSpecOf(z.flags), pieces: [], frame: { entry: [0, 0], side: 180, floor: 0, face: 0 } }] }, { lampOn: () => false })[0];
  r.parts(0); return { r, lamps: r.lampsNow(), e: interiorsFrame([{ room: r, lod: 0, dist: 0 }], 0, 0)[0] }; };
const low = inDark('lower'), map = inDark('map');
check('the lamps out, the Lower Gallery is lit by its lava and nothing else', low.lamps.length > 0 && low.lamps.every((l) => l.molten && l.fire) && Array.isArray(low.e?.lamp) && low.e.lamp.every((c) => c === 0), JSON.stringify([low.lamps.length, low.e?.lamp]));
check('…and the room\'s own record still says its lamps are out', !low.r.lamp && low.r.lampLevel === 0 && !low.r.bakeNow());
if (!lit.map.spec.cave) check('…and a room that isn\'t rock is left as it was', !map.lamps.length && !map.e?.lamp);

// ── what moves ──
const W = createWorks(), sum = (b) => { let s = 0; for (let i = 0; i < b.n * 12; i++) s += b.data[i] * (1 + i % 7); return s; };
for (const k of KEYS.filter((q) => hasWorks(lit[q].placed))) {
  const S = { g: 0, run: 1, tape: 0, rotor: 0, down: 0, pens: createPens() }, one = worksBatch(lit[k], lit[k].placed, S);
  S.pens.step(2, true);
  const two = worksBatch(lit[k], lit[k].placed, { ...S, g: 1.1, tape: 0.7, rotor: 0.4 }), off = worksBatch(lit[k], lit[k].placed, { ...S, run: 0, down: 1 });
  check(`${k}'s works build at rest, turning and stopped`, [one, two, off].every((b) => b.n > 100 && !nans(b)), [one.n, two.n, off.n].join(' '));
  check(`${k}'s works move`, sum(one) !== sum(two));
}
const R = { zone: 'x', L: lit.steam }, at = (ms, stopped) => { W.tick([R], { state: { stopped } }, ms); return R.worksExtra?.ver; };
at(1000, false); const v1 = at(1100, false), v2 = at(1200, false);
check('the engine is posed again as it turns', v2 > v1);
for (let t = 1200; t < 9000; t += 100) at(t, true);
const rest = at(9100, true); check('and left alone once it\'s stopped', at(9300, true) === rest && W.state.run === 0 && W.state.down === 1);
const P = createPens(), hi = Array(40).fill([90, 0]), lo = Array(40).fill([0, 0]);
P.said(hi); P.step(6, true); P.said(lo); P.step(6, true);
check('a pen goes where it\'s told', P.trace(3, 0) < 0.03 && Math.abs(P.trace(3, 8) - 90 / 99) < 0.03, [P.trace(3, 0), P.trace(3, 8)].join(' '));
const drawn = P.trace(3, 8); P.step(3, true); check('and what\'s drawn stays drawn', Math.abs(P.trace(3, 11) - drawn) < 1e-6);
P.step(9, false); check('and the paper stops with the plant', Math.abs(P.trace(3, 11) - drawn) < 1e-6);

if (process.argv.includes('--table')) console.log(table.join('\n'));
console.log(bad ? `blackdamp: ${bad} of ${n} FAILED` : `blackdamp: ${n} checks passed`);
process.exit(bad ? 1 : 0);
