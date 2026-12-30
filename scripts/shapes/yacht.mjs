// yacht — the Echelon's model: built once off client/shared/yacht-hull.js (glass/echelon.js), kept on the GPU, placed by a
// matrix a frame. Everything that can go wrong with that is invisible in the code and plain in the picture.
//
//   node scripts/shapes/yacht.mjs
//   node scripts/shapes/yacht.mjs --report
//
// THE MODEL has to be whole (no vertex that isn't a number, a colour on every face), the size she is, and hollow where her
// rooms are: rooms are walked inside her now, so a face of hers through a closed room is a wall in the middle of it.
// THE FRAME has to get every part of her as a kept group, the same records from any seat (a hull culled or clipped before
// it's handed over is a different ship from each side), placed where she is; a room drawn as a room leaves out its own
// glass and decking and nothing else; her lights and lines have to reach the depth-tested layers; and none of her may be
// painted on the canvas, which lands over the finished city.
import fs from 'node:fs';
import { loadWindshield, stubCanvas } from './dom-stub.mjs';

const ws = await loadWindshield();
const E = await import('../../client/game/js/panels/glass/echelon.js');
const H = await import('../../client/shared/yacht-hull.js');
const { TILE_M } = await import('../../client/shared/world-scale.js');
const REPORT = process.argv.includes('--report'), W = 640, HT = 360;
stubCanvas('__yacht', W, HT);
const problems = [];

// ── THE MODEL ──
const P = E.echelonParts(), lists = [['body', P.body], ['trim', P.trim], ['fine', P.fine], ['radar', P.radar], ...Object.entries(P.gate).map(([k, l]) => ['gate ' + k, l]), ...Object.entries(P.rooms).map(([k, l]) => ['room ' + k, l])];
const all = lists.flatMap(([, l]) => l);
{
  const fin = (v) => v.every(Number.isFinite);
  let bad = 0, dull = 0; const through = new Map();
  // a point in her metres [starboard, forward, up] is inside a room's volume, a margin in from its walls
  const inside = (R, [sx, fz, z], m) => {
    if (z < R.z + m || z > R.z + H.DECK_H - m || fz > R.fz[0] - m || fz < R.fz[1] + m) return false;
    if (R.rake && fz > R.fz[0] - R.rake * (z - R.z) / H.DECK_H - m) return false;
    const [a, b] = H.roomSides(R, fz, (z - R.z) / H.DECK_H);
    return sx > a + m && sx < b - m;
  };
  const closed = Object.values(H.YACHT_ROOMS).filter((R) => !R.open);
  for (const [name, l] of lists) for (const q of l) {
    if (!q.p || q.p.length < 3 || !q.p.every(fin) || !fin(q.n)) { bad++; continue; }
    if (!q.rgb || q.rgb.length !== 3 || !fin(q.rgb)) dull++;
    if (name === 'radar') continue;   // (built about its own spindle)
    const m = q.p.map(([x, y, z]) => [x * TILE_M, -y * TILE_M, z * TILE_M]), c = [0, 1, 2].map((i) => m.reduce((s, v) => s + v[i], 0) / m.length), at = [c];
    m.forEach((v, i) => { const w = m[(i + 1) % m.length]; for (const t of [0.1, 0.35, 0.6, 0.9]) for (const k of [0.1, 0.5]) at.push(v.map((x, j) => (x + (w[j] - x) * t) * (1 - k) + c[j] * k)); });
    for (const R of closed) if (name !== 'room ' + R.key && at.some((p) => inside(R, p, 0.03))) through.set(name + ' through ' + R.key, (through.get(name + ' through ' + R.key) || 0) + 1);
  }
  if (bad) problems.push(`${bad} of ${all.length} faces carry a vertex or a normal that isn't a number`);
  if (dull) problems.push(`${dull} of ${all.length} faces have no colour`);
  for (const [k, n] of through) problems.push(`${n} face(s) of her ${k}: a wall in the middle of a room you walk`);
  const ext = (i) => { let a = Infinity, b = -Infinity; for (const q of P.body) for (const v of q.p) { a = Math.min(a, v[i]); b = Math.max(b, v[i]); } return (b - a) * TILE_M; };
  const [beam, long, tall] = [ext(0), ext(1), ext(2)];
  if (Math.abs(long - (H.STEM_FZ - H.TRANSOM_FZ)) > 3) problems.push(`she's ${long.toFixed(1)} m long, and her lines say ${(H.STEM_FZ - H.TRANSOM_FZ).toFixed(1)}`);
  if (!(beam > 9 && beam < 13)) problems.push(`she's ${beam.toFixed(1)} m across`);
  if (!(tall > 14)) problems.push(`she stands ${tall.toFixed(1)} m from keel to roof`);
  for (const [k, R] of Object.entries(H.YACHT_ROOMS)) if (R.zone && !fs.existsSync(new URL(`../../content/zones/${R.zone}.json`, import.meta.url))) problems.push(`her plan has a room (${k}) that content hasn't`);
  if (REPORT) for (const [n, l] of lists) console.log(`  ${n.padEnd(24)}${String(l.length).padStart(6)} faces`);
}

// ── THE FRAME ──
// Open Basin water with her a few tiles ahead: nothing round her but the city behind.
const N = 41, R = 20;
const sea = (her, gw) => Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => (
  her && x === R && y === R - 3 ? { kind: 'land', biome: 'water', road: 0, mark: 'yacht', heading: 30, wake: { spd: 0.2 }, flr: 0, gw } : { kind: 'land', biome: 'water', road: 0, flr: 0 })));
const BASE = {
  cls: 'truck', variant: 'hauler', phase: 'ground', worldBlend: 1, height: 0, eyeH: 0.12, fovMul: 1.22,
  hour: 13, weather: 'clear', speed: 0, map: sea(true), heading: 0, resFloor: 1, mapCenter: { x: 100, y: 100 }, mapOffset: { x: 0.1, y: -0.2 },
};
const clock = globalThis.performance;
globalThis.performance = { ...clock, now: () => 1e6 };
globalThis.window.devicePixelRatio = 1;
const was = { gl: ws.RENDER_TUNE.gl, glFloor: ws.RENDER_TUNE.glFloor };
ws.RENDER_TUNE.gl = 1; ws.RENDER_TUNE.glFloor = 1;
const nameOf = new Map(lists.map(([n, l]) => [l, n]));
function collect(view) {
  let seen = null;
  ws.installGLWorld((cells, cam, o) => {
    const her = new Map();
    for (const g of o.bay?.groups || []) if (nameOf.has(g.recs)) her.set(nameOf.get(g.recs), { xf: g.xf ? [...g.xf] : null, ka: g.ka });
    seen = { her, strokes: (o.strokes || []).length, sprites: (o.sprites || []).length, decals: (o.decals || []).length };
    const c = globalThis.document.createElement('canvas'); c.width = W; c.height = HT;
    return { faces: 1, canvas: c };
  });
  ws.paintWindshield('__yacht', view);        // settle every lazy cache
  globalThis.window.__emitWhoStart();
  ws.paintWindshield('__yacht', view);
  const rows = globalThis.window.__emitWho();
  ws.installGLWorld(null);
  seen.canvas = Array.isArray(rows) ? rows.reduce((n, l) => n + (parseInt(l, 10) || 0), 0) : -1;
  return seen;
}
const on = collect({ ...BASE });
for (const [n] of lists) if (!on.her.has(n)) problems.push(`her ${n} never reaches the frame`);
for (const [n, g] of on.her) if (!g.xf || g.xf.length !== 16 || !g.xf.every(Number.isFinite)) problems.push(`her ${n} has no place in the frame`);
if (on.canvas > 0) problems.push(`${on.canvas} face(s) of her are painted over the composited city`);

// ⚠ THE SAME SHIP FROM ANY SEAT. The records are kept, so it's the groups and their matrix that could differ: the eye has to
// really move for this to mean anything, which turning a ground seat doesn't do, so it's the chase camera, out on her quarter.
{
  const turned = collect({ ...BASE, external: true, extYaw: 1.2, extPitch: 0.3, extZoom: 1.3, hideOwnShip: true });
  for (const [n, g] of on.her) {
    const t = turned.her.get(n);
    if (!t) problems.push(`her ${n} is gone from a second seat`);
    else if (n !== 'radar' && g.xf.some((v, i) => Math.abs(v - t.xf[i]) > 1e-6)) problems.push(`her ${n} is somewhere else from a second seat`);
  }
}
// Nothing in the frame holds her but the scene: with the same sea and no yacht on it, none of her is there.
if (collect({ ...BASE, map: sea(false) }).her.size) problems.push('a sea with no yacht on it still draws her');

// ── A ROOM DRAWN AS A ROOM leaves its own glass and decking out of her, and nothing else ──
{
  const K = { wire() {}, fill() {}, glow() {}, lamp() {} }, o = { x: 0, y: 0, hr: 0, ride: null, now: 0, night: 0, alpha: 1, eye: [1, 0, 0.3], gw: null, heading: 0 };
  const sent = (rooms) => { const got = []; E.drawEchelon({ ...K, bayGroup: (r) => got.push(nameOf.get(r)) }, { ...o, rooms }); return got; };
  const whole = sent(null);
  for (const k of Object.keys(P.rooms)) { const less = sent(new Set([k])), gone = whole.filter((n) => !less.includes(n)); if (gone.length !== 1 || gone[0] !== 'room ' + k) problems.push(`with you in her ${k}, she's missing ${gone.join(', ') || 'nothing'}`); }
}

// ── HER LIGHTS AND LINES, which are drawn afresh each frame ── (night, when they're lit)
{
  const NIGHT = { ...BASE, hour: 2 };
  const bare = collect({ ...NIGHT, map: sea(false) }), her = collect(NIGHT), moored = collect({ ...NIGHT, map: sea(true, 'e') });
  if (!(her.sprites > bare.sprites)) problems.push('at night she shows no lights');
  if (her.canvas > 0) problems.push(`at night ${her.canvas} face(s) of her are painted over the composited city`);
  if (!(moored.strokes > her.strokes)) problems.push(`docked, she has no lines out and no ladder: strokes ${her.strokes} -> ${moored.strokes}`);
  for (const [aboard, ashore] of E.MOORING) if (Math.abs(ashore) > TILE_M / 2 - 1) problems.push(`her line from ${aboard} m ends ${ashore} m along the pier, which is only ${(TILE_M / 2).toFixed(1)} m either way`);
  if (moored.her.has('gate port') === moored.her.has('gate starboard')) problems.push('docked, the gate in her bulwark at the head of the ladder is still shut');
  if (moored.canvas > 0) problems.push(`docked, ${moored.canvas} face(s) of her gangway are painted over the composited city`);
}
ws.RENDER_TUNE.gl = was.gl; ws.RENDER_TUNE.glFloor = was.glFloor;
globalThis.performance = clock;

// ── HER LADDER, AS SHE LIES ALONGSIDE ───────────────────────────────────────
// Docked, she lies starboard-to (plugins/yacht dockTo, STARBOARD_TO), and her accommodation ladder is the one sum the
// model draws and the walker climbs (yachtGangway). On every side it has to leave her rail on her starboard side, come
// down to a foot standing on the pier's tile (past the tile edge, short of the pier's middle), be wide enough to walk,
// and climb no steeper than a ship's accommodation ladder goes (55 degrees).
{
  const { yachtGangway, STARBOARD_TO, QUAY_Z } = await import('../../client/shared/yacht-hull.js');
  for (const [gw, [dx, dy]] of Object.entries({ n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] })) {
    const G = yachtGangway(STARBOARD_TO[gw], gw);
    const reach = (p) => p[0] * dx + p[1] * dy, run = Math.hypot(G.foot[0] - G.top[0], G.foot[1] - G.top[1]);
    const pitch = Math.atan2(G.zTop - QUAY_Z, run) * 180 / Math.PI;
    if (!G.abeam || G.s !== 1) problems.push(`docked to the ${gw}, she isn't starboard-to (s ${G.s}, abeam ${G.abeam})`);
    if (!(reach(G.foot) > 0.5 && reach(G.foot) < 0.9)) problems.push(`docked to the ${gw}, her ladder's foot is ${reach(G.foot).toFixed(2)} tiles out, not on the pier`);
    if (!(reach(G.top) > 0 && reach(G.top) < 0.5)) problems.push(`docked to the ${gw}, her ladder's head is ${reach(G.top).toFixed(2)} tiles out, not at her rail`);
    if (G.half * 2 * TILE_M < 1.0) problems.push(`her ladder is ${(G.half * 2 * TILE_M).toFixed(2)} m wide, too narrow to walk`);
    if (!(pitch > 20 && pitch < 55)) problems.push(`her ladder climbs at ${pitch.toFixed(0)} degrees`);
  }
}

if (problems.length) {
  console.error(`\n✗ yacht — ${problems.length} problem(s):`);
  for (const p of problems) console.error('  · ' + p);
  process.exit(1);
}
console.log(`✓ yacht: ${all.length} faces in ${lists.length} parts, hollow where her ${Object.values(H.YACHT_ROOMS).filter((q) => !q.open).length} closed rooms are; the same ship from a second seat, each room left out alone, her lights and lines on the depth-tested layers`);
process.exit(0);
