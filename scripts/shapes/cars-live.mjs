// cars:live: the vehicles move on every frame the street's worker draws, not only when the street is rebuilt
// (RENDER_TUNE.splitCars, docs/proposals/glass-120.md "Moving between hands").
//
// On foot one thread builds the street about ten times a second and another draws it at 60 or more. A hover car's path
// is smooth (sky-traffic.mjs and street-traffic.mjs hold that), but drawn where the last build put it, it stepped. Here
// a build is made as the build worker makes one, then redrawn from its posted hand at later moments:
//   - each car's matrix carries its own build pose through a structured clone, as a postMessage sends it;
//   - on a redraw that matrix puts the car's faces where a build at that moment would, to a few thousandths of a tile;
//   - a redraw's poses take each point of a car back to where it stood the frame before (gl/taa.js carMotion);
//   - its lamps, its fans (blades and blur as film, a ring of strokes round each) and its shadow are the redraw's own, at
//     the car, and the build's hand carries none of them. The fans left in the hand hung in the air behind the hull;
//   - a car whose hull isn't in the hand gets no lamps or fans either;
//   - solids.js moveGroups writes the matrix where the draw reads it, and leaves a group with no car alone;
//   - solids.js and strokes.js draw what `live` is handed after the build's own, and stop when it's handed nothing;
//   - a frame built and drawn on one thread has a kept car's lamps and fans on every frame, not only when its hull is built.
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { readFileSync } from 'node:fs';
import { TILE_M } from '../../client/shared/world-scale.js';
import { handPlain } from '../../client/game/js/panels/gl/stream-tape.js';
import { carMotion } from '../../client/game/js/panels/gl/taa.js';

const fails = [];
const check = (name, ok, why = '') => { if (!ok) fails.push(name + (why ? ' (' + why + ')' : '')); };
const ws = await loadWindshield();
const ID = '__cars';
stubCanvas(ID, 900, 500);
const T = ws.RENDER_TUNE;
Object.assign(T, { gl: 1, glFloor: 1, glShip: 1, pixel: 16, footSplit: 0 });

const N = 41, R = 20, X = 900, Y = 909;
const map = Array.from({ length: N }, () => Array.from({ length: N }, () => ({ kind: 'land', biome: 'city', flr: 0 })));
// a street car going east at 13 m/s past the eye, pitching and rocking a little, and a bike with somebody on it
const V = 13 / TILE_M;
const car = (id, cls, t, y, extra) => {
  const dx = -0.6 + V * t, dy = y;
  return { id, cls, dx, dy, rng: Math.hypot(dx, dy), sizeMul: 1, alt: 3, altDiff: 3, groundZ: 0, hdg: 90 + 3 * Math.sin(t), pitch: 1.5 * Math.sin(3 * t), bank: 1.5 * Math.cos(2 * t), ias: 13, ...extra };
};
const contacts = (t) => [car('a', 'hornet', t, -1.2, { street: 1 }), car('b', 'swift', t, -1.6, { street: 1 }), car('s', 'regent', t, -2, { sky: 1, groundZ: undefined, alt: 40, altDiff: 40 })];
const view = (t) => ({ cls: 'merlin', phase: 'cruise', external: true, hideOwnShip: true, worldBlend: 1, height: 0, eyeH: 0.12, hour, weather: 'clear', speed: 0,
  map, heading: 0, resFloor: 1, mapCenter: { x: X, y: Y }, mapOffset: { x: 0, y: 0 }, acX: X, acY: Y,
  freeCam: { x: 0, y: 0, z: 0.12, yaw: 0, pitch: 0, fov: 1 }, contacts: contacts(t) });

let hour = 21;   // lamps at night; the shadows are looked at by day, since the sun lays them
let seen = null;
const host = { width: 900, height: 500 };
ws.installGLWorld((cells, cam, o) => { seen = { cam, o, bay: o.bay, sprites: (o.sprites || []).slice(), decals: (o.decals || []).slice(), film: (o.ship || []).filter((q) => q.film), strokes: (o.strokes || []).slice() }; return o.splitHand === 4 ? { handOnly: true, hand: { view: {} } } : { canvas: host, faces: 1 }; });
const paint = (t) => { seen = null; ws.paintWindshield(ID, view(t)); return seen; };
const isShadow = (d) => d.ride === true;
// how many of a car's fan pieces lie further than `r` tiles from where it is, and how many there are. A film point is in the
// window's frame and a stroke's in the eye's; both are the same here, with the eye at the window's middle.
const fans = (F, S, c, r = 0.35) => {
  const near = (p) => Math.hypot(p[0] - c.dx, p[1] - c.dy) < r, own = (p) => Math.abs(p[1] - c.dy) < 0.19;
  const film = (F || []).filter((q) => own(q.p[0])), ring = (S || []).filter((s) => own(s.a) && own(s.b));
  return { film: film.length, ring: ring.length, off: film.filter((q) => !q.p.every(near)).length + ring.filter((s) => !near(s.a) || !near(s.b)).length };
};
const at = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);

// ── 1. ON ONE THREAD ──
paint(0);
const lit = [0.05, 0.1, 0.15].map((t) => (paint(t)?.sprites || []).filter((s) => Math.abs(s.y + 1.2) < 0.35 && s.x > -1.2 && s.x < 0.8).length);
check('a kept car has its lamps on every frame', lit.every((n) => n > 0), lit.join(', '));
for (const t of [0.2, 0.25, 0.3]) {
  const r = paint(t), a = contacts(t)[0], q = fans(r?.film, r?.strokes, a);
  check('a kept car has its fans on every frame, at it', q.film > 0 && q.ring > 0 && q.off === 0, JSON.stringify(q));
}

// ── 2. BUILT FOR ANOTHER THREAD ──
Object.assign(T, { splitFrame: 1, splitHand: 4 });
const b = paint(0);
const out = ws.handOut();
const tagged = (s) => ((s && s.bay && s.bay.groups) || []).filter((g) => g.xf && g.xf.car);
check('the build keeps a frame to redraw', !!(out && out.L), JSON.stringify(globalThis.__split?.why || {}));
const G = structuredClone(tagged(b).map((g) => ({ p: g.recs.map((r) => r.p), xf: g.xf })));
check('every car goes over with its build pose on its matrix', new Set(G.map((g) => g.xf.car?.id)).size === 3, G.map((g) => g.xf.car?.id).join(' '));
check('the build leaves their shadows to the redraws', b && !b.decals.some(isShadow));
check('and their fans', b && contacts(0).every((c) => { const q = fans(b.film, b.strokes, c, 9); return q.film === 0 && q.ring === 0; }), b && JSON.stringify(contacts(0).map((c) => fans(b.film, b.strokes, c, 9))));
check('and their lamps', b && !b.sprites.some((s) => Math.abs(s.y + 1.2) < 0.25 && s.x > -1.2 && s.x < 0));

// ── 3. REDRAWN FROM THE HAND, AGAINST A BUILD AT THE SAME MOMENT ──
if (out && out.L) {
  const times = [1, 2, 3, 4, 5, 6].map((k) => k / 60), drawn = [];
  let was = null;   // the last redraw's poses and where each car's points stood in it
  const K = 0.1, FLAT = [K, 0, 0, 0, 0, K, 0, 0, 0, 0, K, 0, 0, 0, 0, 1];   // a view with no perspective, a tenth size
  for (const t of times) {
    T.splitHand = 5; ws.handIn({ hand: {}, L: out.L, images: [], seq: 1 });
    const r = paint(t), C = r && r.o.live;
    check('a redraw hands the cars over', !!(C && C.carAt)); if (!C || !C.carAt) break;
    const now = contacts(t), stood = new Map();
    for (const g of G) { const M = C.carAt(g.xf.car); if (M) stood.set(g.xf.car.id, g.p.flatMap((f) => f.map((q) => at(M, q)))); }
    // what the temporal resolve is given (gl/taa.js carMotion): under a plain view, a point of a car goes back to where
    // that point stood last frame, and lies in the car's own box
    const poses = r.o.cars.map((c) => ({ ...c }));
    check('a redraw says where every car stands', poses.length === 3 && poses.every((c) => c.box), poses.map((c) => c.id).join(' '));
    if (was) {
      const mv = carMotion(poses, new Map(was.poses.map((c) => [c.id, c])), FLAT, FLAT, 900, 500) || [];
      check('and which way it moved', mv.some((m) => m.id === 'a'), mv.map((m) => m.id).join(' '));
      for (const m of mv) {
        let off = 0, out = 0; const P = stood.get(m.id), Q = was.stood.get(m.id);
        P.forEach((q, i) => { const n = q.map((v) => v * K), b = at(m.prev, n).map((v) => v / K), l = at(m.to, n); off = Math.max(off, Math.hypot(b[0] - Q[i][0], b[1] - Q[i][1], b[2] - Q[i][2])); if (l.some((v, k) => v < m.lo[k] || v > m.hi[k])) out++; });
        check(`${m.id}'s points go back to where they stood`, off < 1e-6, off.toExponential(1) + ' tiles');
        check(`${m.id}'s points are in its box`, out === 0, `${out} of ${P.length} outside`);
      }
    }
    was = { poses, stood };
    T.splitHand = 4; const f = tagged(paint(t)); ws.handOut();
    for (const c of now) {
      const g = G.find((q) => q.xf.car.id === c.id), M = C.carAt(g.xf.car), h = f.find((q) => q.xf.car.id === c.id);
      // the worst corner, against the hull a build puts there
      const fp = h.recs.map((q) => q.p);
      let worst = 0;
      if (fp.length === g.p.length) for (let i = 0; i < fp.length; i++) for (let j = 0; j < fp[i].length; j++) {
        const p = at(M, g.p[i][j]), q = at(h.xf, fp[i][j]); worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
      } else worst = Infinity;
      check(`${c.id} stands where a build would put it`, worst < 0.004, worst.toFixed(4) + ' tiles at ' + t.toFixed(3) + ' s');
    }
    const g = G.find((q) => q.xf.car.id === 'a'), o = at(C.carAt(g.xf.car), [g.xf.car.x, g.xf.car.y, g.xf.car.z]);
    drawn.push(o[0]);
    const x = now[0].dx, lamps = (C.lamps || []).filter((s) => Math.abs(s.y + 1.2) < 0.4);
    check('its lamps are at it', lamps.length > 0 && lamps.every((s) => Math.abs(s.x - x) < 0.5), lamps.map((s) => (s.x - x).toFixed(2)).join(' '));
    for (const c of now) {
      if (c.cls === 'swift') continue;   // a bike has none
      const q = fans(C.film, C.strokes, c);
      // a regent's have no ring round them
      check(`${c.id}'s fans are at it, blades and rings`, q.film > 0 && (q.ring > 0 || c.cls === 'regent') && q.off === 0, JSON.stringify(q) + ' at ' + t.toFixed(3) + ' s');
    }
    check('somebody gone since the build is left where they were', C.carAt({ ...g.xf.car, id: 'nobody' }) === null);
  }
  // a car the hand hasn't got waits for its hull
  T.splitHand = 5; ws.handIn({ hand: {}, L: { ...out.L, cars: (out.L.cars || []).filter((id) => id !== 'a') }, images: [], seq: 1 });
  const C = paint(0.1)?.o.live, a = contacts(0.1)[0], q = fans(C?.film, C?.strokes, a);
  check('the hand says whose hulls it holds', (out.L.cars || []).length === 3, (out.L.cars || []).join(' '));
  check('a car whose hull isn\'t in the hand has no fans or lamps', !!C && q.film === 0 && q.ring === 0 && !(C.lamps || []).some((s) => Math.abs(s.y + 1.2) < 0.19), JSON.stringify(q));
  const steps = drawn.slice(1).map((x, i) => (x - drawn[i]) * TILE_M * 60);
  check('it goes the same way every frame', steps.length === 5 && steps.every((v) => Math.abs(v - 13) < 0.2), steps.map((v) => v.toFixed(2)).join(' ') + ' m/s');
}

// ── AND BY DAY, ITS SHADOW ──
hour = 13;
{
  T.splitHand = 4; const d = paint(0), day = ws.handOut(), mid = [];
  check('a build by day leaves the cars\' shadows to the redraws', d && !d.decals.some(isShadow));
  for (const t of [1 / 60, 2 / 60, 3 / 60]) {
    if (!day || !day.L) { check('a day build keeps a frame to redraw', false); break; }
    T.splitHand = 5; ws.handIn({ hand: {}, L: day.L, images: [], seq: 1 });
    const sh = paint(t)?.o.live?.shadows || [];
    check('a redraw lays a shadow for each street car', sh.length >= 2, String(sh.length));
    if (sh.length) mid.push(sh[0].p.reduce((a, p) => a + p[0], 0) / 4);
  }
  check('and it moves with the car', mid.length === 3 && Math.abs((mid[2] - mid[0]) * TILE_M * 30 - 13) < 0.5, mid.map((x) => x.toFixed(4)).join(' '));
}
ws.installGLWorld(null);

// ── 4. THE DRAW READS WHAT'S WRITTEN ──
{
  const src = readFileSync(new URL('../../client/game/js/panels/gl/solids.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const i = src.indexOf('  function moveGroups('), body = src.slice(i, src.indexOf('\n  }\n', i) + 5);
  const xf = Array(16).fill(1), still = Array(16).fill(1); xf.car = { id: 'a' };
  const ret = { spans: [{ gx: xf }, { gx: still }, { gx: null }], runs: [[0, 3, false, 1, xf]] };
  const n = new Function('ret', body + 'return moveGroups;')(structuredClone(ret) && ret)(() => Array(16).fill(7));
  check('moveGroups moves the car the draw holds, and nothing else', n === 1 && ret.runs[0][4][0] === 7 && still[0] === 1);
  // ⚠ AS THE BUILD WORKER POSTS IT: handPlain, then the clone. The clone alone kept the tag while handPlain dropped it.
  const c = structuredClone(handPlain(ret).plain);
  check('a posted hand\'s runs and spans still share a matrix', c.runs[0][4] === c.spans[0].gx);
  check('and it still says whose it is', c.spans[0].gx.car?.id === 'a');
}

// The fans' own streams: drawn after the build's film and cores, from what they're handed, and nothing once it's handed none
{
  const calls = [];
  const gl = new Proxy({}, { get: (o, k) => k in o ? o[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k
    : k === 'getShaderParameter' || k === 'getProgramParameter' ? () => true
      : k === 'getParameter' ? () => 16 : k === 'getExtension' ? () => null : k === 'getAttribLocation' ? () => 0
        : k === 'drawArrays' || k === 'drawArraysInstanced' ? (...a) => { calls.push([k, ...a]); } : () => ({}) });
  const { createStrokeLayer } = await import('../../client/game/js/panels/gl/strokes.js');
  const S = createStrokeLayer(gl), one = { a: [0, 1, 0], b: [0, 1, 1], w: 1, rgb: [255, 255, 255], alpha: 1, glow: 0 };
  const cam = { FL: 700, W: 900, H: 500, near: 0.02, ex: 0, ey: 0, EH: 0.12, right: [1, 0], fwd: [0, -1], proj: () => ({ sx: 0, sy: 0, f: 1 }) };
  const go = () => { calls.length = 0; S.draw(cam, 900, 500); return calls.filter((c) => c[0] === 'drawArraysInstanced').map((c) => c[4]); };
  S.live([one, one, one]); check('the rings are drawn with no stroke in the build', go().includes(3), JSON.stringify(calls));
  S.live(null); check('and not once there are none', go().length === 0, JSON.stringify(calls));
}

// ── 5. THE HULLS LAND ──
// The arena's page size is set before a hand is taken, never after: setPage drops the arena, and the room the first hand
// reserved with it, so every hull after it was refused and a car was its lamps alone.
{
  const src = readFileSync(new URL('../../client/game/js/panels/gl/world.js', import.meta.url), 'utf8');
  const i = src.indexOf('function worldPassIn('), page = src.indexOf('setArenaPage(', i), take = src.indexOf('.take(', i);
  check('the arena\'s page size is set before the hand is taken', i > 0 && page > 0 && take > 0 && page < take);
  const { makePagedStream } = await import('../../client/game/js/panels/gl/stream.js');
  const { makePackStream } = await import('../../client/game/js/panels/gl/stream-tape.js');
  // the same writes, played into the stream that took the reservation and into one made after it
  const gl = new Proxy({}, { get: (o, k) => (typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
  const P = makePackStream(4096), kept = makePagedStream(gl, 15, [], 3000), late = makePagedStream(gl, 15, [], 3000);
  P.reserve(200000); kept.play(P.drain());
  P.writeAt(new Float32Array(90000), 0, 90000, 90000);
  const ops = P.drain(); kept.play(ops); late.play(ops);
  check('a stream with the reservation takes the hull', kept.pages > 2, String(kept.pages));
  check('one that lost it refuses it, which is what the order is for', late.pages === 0, String(late.pages));
}

if (fails.length) { console.error('cars-live: ' + fails.length + ' failure(s)\n  ' + [...new Set(fails)].slice(0, 20).join('\n  ')); process.exit(1); }
if (process.argv.includes('--verbose')) console.log('cars-live: every car moves on every redraw, with its lamps, fans and shadow');
