// A STREET FIGHT SEEN FROM BEHIND: who faces whom, the ring at the lock's feet and the edge of the tile you're held on.
//
//   node scripts/shapes/street-fight.mjs
//
// In third person the camera stands metres behind your body. Enemies used to square up to the camera and swing at it, and
// the marks were placed from your eyes, so nothing lined up (2026-12-16). This paints the street on foot with one enemy
// (windshield.js drawStreetFoes, drawFightHold) and reads the records handed to the GL pass; no browser, no GL.
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { m2t } from '../../client/shared/world-scale.js';
import { actorBake } from '../../client/game/js/panels/actor3d.js';

actorBake();   // whole, now: the game bakes it over many frames
const problems = [];
const ok = (what, pass, why = '') => { if (!pass) problems.push(what + (why ? ` (${why})` : '')); };
const ws = await loadWindshield();
stubCanvas('__sf', 640, 360);
const N = 41, R = 20, C = { x: 100, y: 100 };
const map = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => (x === R
  ? { kind: 'land', biome: 'city', flr: 0, road: 1, rd: 'ns', pw: 1 } : { kind: 'land', biome: 'city', flr: 0 })));
const clock = globalThis.performance;
let T = 1e6, got = null;
globalThis.performance = { timeOrigin: clock.timeOrigin, now: () => T };
ws.installGLActorMesh(true);   // as gl/install.js does: without it a person is a flat card, never a record in `fauna`
Object.assign(ws.RENDER_TUNE, { gl: 1, glFloor: 1, actorLife: 0, pixel: 16 });
ws.installGLWorld((cells, cam, o) => { got = { actors: (o.fauna || []).filter((q) => q.actor), bay: [...(o.bay || [])] }; return { faces: 1, canvas: globalThis.document.createElement('canvas') }; });

// you, at the middle of your tile facing north; the enemy two metres off to your right; the camera five metres behind you
const me = { x: 100, y: 100 }, foe = { x: 100 + m2t(2), y: 100 };
const foes = () => [{ t: 'fsmoke1', x: 100, y: 100, b: { k: 'foe', tp: 'enemy_clonejacker', px: foe.x, py: foe.y, st: 'engaged', c: null, at: 0, n: 'x', hp: 5, hm: 9, tg: 1, id: 'a', to: clock.timeOrigin } }];
const view = (o = {}) => ({ hour: 13, weather: 'clear', map, mapCenter: C, mapOffset: { x: 0, y: 0 }, heading: 0, worldBlend: 1, external: true,
  hideOwnShip: true, phase: 'cruise', height: 0, speed: 0, nearMax: m2t(0.3), actors: [], foes: foes(),
  freeCam: { x: 0, y: m2t(5), z: m2t(2.4), yaw: 0, roll: 0, pitch: -0.2 }, self: null, ...o });
// the recipes load on the first paint, then everybody fades in
async function shot(o) {
  for (let i = 0; i < 4; i++) { ws.paintWindshield('__sf', view(o)); T += 600; await new Promise((r) => setTimeout(r, 30)); }
  return got;
}
const near = (p, q, m) => Math.hypot(p[0] - q[0], p[1] - q[1]) < m2t(m);
const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const body = { ...me, z: 0, hd: -Math.PI / 2, k: 1, clip: 'idle', gd: 0, o: {} };

const behind = await shot({ self: body, fightLock: { t: 'fsmoke1', p: 0.5 }, fightHold: { gx: 100, gy: 100, a: 1, push: 0, free: false } });
const f = behind?.actors.find((q) => Math.abs(q.x + 0 - (foe.x - C.x)) < m2t(1) && Math.abs(q.y - (foe.y - C.y)) < m2t(1));
ok('the enemy is drawn', !!f, JSON.stringify(behind?.actors.map((q) => [q.x, q.y])));
if (f) ok('from behind you, the enemy faces your body and not the camera', off(f.hd, Math.PI) < 0.35, `it faces ${f.hd?.toFixed(2)}, you're at 3.14`);
const centre = (q) => [q.p.reduce((a, v) => a + v[0], 0) / q.p.length, q.p.reduce((a, v) => a + v[1], 0) / q.p.length];
const ring = behind.bay.filter((q) => near(centre(q), [foe.x - C.x, foe.y - C.y], 1) && q.p.every((v) => v[2] < m2t(0.1)));
ok('the lock has a ring at its feet', ring.length >= 32, `${ring.length} faces`);
const edge = behind.bay.filter((q) => q.p.every((v) => Math.abs(Math.max(Math.abs(v[0]), Math.abs(v[1])) - 0.5) < 1e-6));
ok('the held tile has its edge, on all four sides', [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].every(([x, y]) => edge.some((q) => { const c = centre(q); return x ? Math.abs(c[0] - x) < 0.01 : Math.abs(c[1] - y) < 0.01; })), `${edge.length} faces`);

const own = await shot({ freeCam: { x: 0, y: 0, z: m2t(1.6), yaw: 90, roll: 0, pitch: 0 } });
ok('with nothing held and no lock there is no ring and no edge', !own.bay.some((q) => (q.rgb || []).join() === '255,59,47'));

// marks: street-tags.js places a tag by the camera's own tilt
globalThis.performance = clock;
if (problems.length) { console.log(`street-fight: ${problems.length} problem(s)`); for (const p of problems) console.log('  ✗ ' + p); process.exit(1); }
console.log('street-fight: the enemy faces you, ringed, inside the edge of the tile you are held on');
process.exit(0);
