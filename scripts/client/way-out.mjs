// WAY OUT: from anywhere inside a building, the city is left out of the frame only when none of it could be seen.
//
//   node scripts/client/way-out.mjs
//
// Facing a wall with no window or street door in view, GLASS draws no city at all (windshield.js apertureFrame and
// apertureBlind, gl/world.js BLIND). Wrong one way that costs a frame; wrong the other way a window has nothing behind it.
// So this stands in every room of every walkable building in content/, turns all the way round, traces the sight lines
// itself, out through each doorway as if every door stood open and down each stairwell, and fails if a wall that looks
// out is in the picture when the test says nothing is. No DB, no DOM, no GL.
//
// It exists because a stair in a room, or the bar next door's windows, switched the test off, and every frame drawn again
// from a kept city skipped it: Golden Goose Gardens had the whole of Coldwater behind its walls (2026-12-27).
import { readdirSync, readFileSync } from 'node:fs';
import { buildingGraph, buildingLayout, buildingView, zoneSpecOf } from '../../client/shared/building-graph.js';
import { roomLayout, stairsOf, wellBoxes } from '../../client/shared/room-layout.js';
import { m2t } from '../../client/shared/world-scale.js';
import { roomDoorQuads, roomDoorTo, roomOutWalls, roomPanes, roomsBy, roomsReached } from '../../client/game/js/panels/glass/interiors-near.js';

const ROOT = new URL('../../', import.meta.url), fails = [];
const check = (name, ok, more = '') => { if (!ok) fails.push(name + (more ? ': ' + more : '')); };
const read = (d) => readdirSync(new URL(`content/${d}/`, ROOT)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(`content/${d}/${f}`, ROOT), 'utf8')));

// the test itself, out of the file it's in
const src = readFileSync(new URL('client/game/js/panels/windshield.js', ROOT), 'utf8'), from = src.indexOf('\nconst APER_NEAR = '), last = src.indexOf('\nfunction wedgeOf(', from);
if (from < 0 || last < 0) { console.error('✗ way-out: apertureFrame isn\'t where it was in windshield.js'); process.exit(1); }
const TUNE = { aperturePortal: 1, aperStorey: 1, apertureBlind: 1 };
const apertureFrame = new Function('TUNE', 'interiorUpload', 'streetPortals', 'roomsBy', 'roomsReached', 'let APER_WHY = null;' + src.slice(from, src.indexOf('\n}\n', last) + 3) + 'return apertureFrame;')(TUNE, (v) => v.list, () => null, roomsBy, roomsReached);

const EYE = 1.6, HALF = Math.PI / 4, TURNS = 16, DEPTH = 6, TAU = 2 * Math.PI;
const near = (a, ref) => a - Math.round((a - ref) / TAU) * TAU;
// a wall or a doorway from the eye as [from, to] in radians, or null edge on
function span(e, p, q) {
  const a = Math.atan2(p[1] - e[1], p[0] - e[0]), b = near(Math.atan2(q[1] - e[1], q[0] - e[0]), a);
  return Math.abs(b - a) < 1e-4 || Math.abs(b - a) > Math.PI - 1e-3 ? null : [Math.min(a, b), Math.max(a, b)];
}
const meet = (A, B) => { const m = (B[0] + B[1]) / 2, k = near(m, (A[0] + A[1]) / 2) - m, r = [Math.max(A[0], B[0] + k), Math.min(A[1], B[1] + k)]; return r[1] - r[0] > 0.002 ? r : null; };
// the bearings from \`e\` that a wall looking out is seen along, through any doorways on the way
function outSeen(e, id, R) {
  const out = [];
  const look = (z, via, w, depth) => {
    for (const q of R.get(z).out) { const s = span(e, q[0], q[1]), m = s && (w ? meet(w, s) : s); if (m) out.push(m); }
    if (depth < DEPTH) for (const d of R.get(z).ways) {
      if (d.key === via || !R.has(d.to)) continue;
      // (through the opening on both faces of the wall between them, which is thick)
      let m = w; for (const seg of d.segs) { const s = span(e, seg[0], seg[1]); m = s && (m ? meet(m, s) : s); if (!m) break; }
      if (m) look(d.to, d.key, m, depth + 1);
    }
  };
  look(id, null, null, 0);
  // down or up a stairwell: a line through each part of the hole and on to the walls of the room at its other end
  for (const o of R.get(id).wells) if (R.has(o.to)) for (const b of o.at) {
    const dz = b[2] - e[2], B = R.get(o.to);
    for (const q of B.out) for (const t of [0.05, 0.25, 0.5, 0.75, 0.95]) {
      const x = q[0][0] + (q[1][0] - q[0][0]) * t - e[0], y = q[0][1] + (q[1][1] - q[0][1]) * t - e[1], far = Math.hypot(x, y), hole = Math.hypot(b[0] - e[0], b[1] - e[1]);
      if (Math.abs(near(Math.atan2(y, x), Math.atan2(b[1] - e[1], b[0] - e[0])) - Math.atan2(b[1] - e[1], b[0] - e[0])) > 0.03 || far <= hole) continue;
      const z = e[2] + dz * far / Math.max(hole, 1e-6);
      if (z >= B.box[4] && z <= B.box[5]) { const a = Math.atan2(y, x); out.push([a, a]); }
    }
  }
  return out;
}

const zones = read('zones'), maps = read('maps'), byId = new Map(zones.map((z) => [z.id, z])), specOf = (z) => zoneSpecOf(byId, z);
const wrong = new Map(); let buildings = 0, rooms = 0, views = 0, blind = 0, could = 0, stairs = 0, lost = 0, nulls = [];
for (const b of buildingGraph({ zones, maps, specOf }).values()) {
  if (b.readiness !== 'ready') continue;
  const plan = buildingLayout(b, { zones, specOf });
  if (plan.problems.length) continue;   // building-stage.mjs fails those
  buildings++;
  const R = new Map();
  for (const [id, P] of Object.entries(plan.rooms)) {
    if (plan.lifts?.[id]) continue;
    const spec = buildingView({ b, plan }, id, specOf(byId.get(id)), { specOf: (z) => specOf(byId.get(z)) }).spec, L = roomLayout(spec, []);
    // the room in its building's own frame, in tiles: where the plan puts it, worked back through its layout's frame
    const f = P.face * Math.PI / 180, fv = [Math.sin(f), Math.cos(f)], rv = [Math.cos(f), -Math.sin(f)], o = L.world(0, 0, 0);
    const U = L.world(1, 0, 0).map((v, i) => v - o[i]), V = L.world(0, 1, 0).map((v, i) => v - o[i]), k = m2t(1), M = new Array(16).fill(0);
    for (let c = 0; c < 3; c++) { M[c * 4] = k * (rv[0] * U[c] - fv[0] * V[c]); M[c * 4 + 1] = k * (rv[1] * U[c] - fv[1] * V[c]); M[c * 4 + 2] = c === 1 ? k : 0; }
    const at = [m2t(P.at[0]), m2t(P.at[1]), m2t(P.floor)];
    for (let r = 0; r < 3; r++) M[12 + r] = at[r] - (M[r] * o[0] + M[4 + r] * o[1] + M[8 + r] * o[2]);
    M[15] = 1;
    const pt = (u, v, y) => { const p = L.world(u, v, y); return [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]); };
    const wells = stairsOf(spec).map((s) => ({ to: s.to, at: wellBoxes(s).flatMap(([u0, u1, v0, v1]) => [0.1, 0.5, 0.9].flatMap((i) => [0.1, 0.5, 0.9].map((j) => pt(u0 + (u1 - u0) * i, v0 + (v1 - v0) * j, s.wall === 'floor' ? 0 : L.h)))) }));
    const outWalls = roomOutWalls(spec, L, M), doorQuads = roomDoorQuads(spec, L, M);
    if (wells.length) stairs++;
    if (!doorQuads) nulls.push(id);
    R.set(id, { L, pt, wells, ways: [], out: outWalls.map((q) => [q[3], q[2]]), box: [m2t(P.box[0]), m2t(P.box[1]), m2t(P.box[4]), m2t(P.box[5]), m2t(P.box[2]), m2t(P.box[3])],
      rec: { key: id, at: id, zone: id, tile: '0,0', links: (spec.openings || []).map((q) => q && q.to).filter(Boolean), outWalls: outWalls.length ? outWalls : null, panes: roomPanes(spec, L, M), doorQuads, doorTo: roomDoorTo(spec, L, M),
        box: [m2t(P.box[0]), m2t(P.box[4]), m2t(P.box[1]), m2t(P.box[5]), m2t(P.box[2]), m2t(P.box[3])] } });
  }
  plan.doors.forEach((d, key) => {
    if (d.kind !== 'door' || !R.has(d.from) || !R.has(d.to)) return;
    const segs = [d.from, d.to].map((id) => { const { wall, a, b } = d.sides[id], r = R.get(id), hu = r.L.w / 2; return [a, b].map((q) => r.pt(...(wall === 'front' ? [q, 0] : wall === 'back' ? [q, r.L.d] : [wall === 'left' ? -hu : hu, q]), 0)); });
    R.get(d.from).ways.push({ key, to: d.to, segs }); R.get(d.to).ways.push({ key, to: d.from, segs });
  });
  const list = [...R.values()].map((r) => r.rec);
  for (const [id, r] of R) {
    rooms++;
    for (const [fu, fv] of [[0, 0.5], [-0.4, 0.12], [0.4, 0.12], [-0.4, 0.88], [0.4, 0.88]]) {
      const e = r.pt(r.L.w * fu, r.L.d * fv, EYE), seen = outSeen(e, id, R);
      for (let i = 0; i < TURNS; i++) {
        const h = (i / TURNS) * TAU, cam = { fx: e[0], fy: e[1], back: 0, sinh: Math.sin(h), cosh: Math.cos(h), EH: e[2], pitch: 0, W: 1600, FL: 800 / Math.tan(HALF), depth: 800, horizonY: 425 };
        const A = apertureFrame({ list, mapCenter: { x: 0, y: 0 }, freeCam: { z: e[2] } }, cam), fwd = Math.atan2(-cam.cosh, cam.sinh);
        const shows = seen.some(([a, c]) => Math.abs(near((a + c) / 2, fwd) - fwd) < HALF + (c - a) / 2 - 0.002);
        views++; if (!shows) could++;
        else if (r.out.length && i % 4 === 0 && !A?.blind && apertureFrame({ list: list.map((q) => (q === r.rec ? { ...q, outWalls: null, panes: [] } : q)), mapCenter: { x: 0, y: 0 }, freeCam: { z: e[2] } }, cam)?.blind) lost++;
        if (A?.blind) { blind++; if (shows) wrong.set(`${b.name || b.id}: ${id} facing ${Math.round(h * 180 / Math.PI)}`, 1); }
      }
    }
  }
}
check(`${wrong.size} view(s) with a way out in them are drawn with no city`, !wrong.size, '\n    ' + [...wrong.keys()].slice(0, 20).join('\n    '));
check('every room with a stair knows its ways out', stairs > 10 && !nulls.length, `${stairs} rooms with one; no answer for ${nulls.slice(0, 8).join(', ')}`);
// and that it does its job: most of the views that show nothing outside are found
check('the city is left out of most views that can\'t show it', blind > could * 0.7, `${blind} of ${could}`);
check('the walk looked at real buildings', buildings > 20 && rooms > 200, `${buildings} buildings, ${rooms} rooms`);
// that it can fail: a room with its own way out left off its record is caught facing it
check('a way out left off is found', lost > 50, `${lost} views`);
// and that a frame drawn again from a kept city asks too, with its own camera, and leaves out all of the street when told to
{
  const world = readFileSync(new URL('client/game/js/panels/gl/world.js', ROOT), 'utf8');
  check('a redraw asks for itself', (src.match(/\bredrawBlind\(v, cam, camR\);/g) || []).length === 2);
  check('and the street\'s own things go with the city', (world.match(/drawSolids\(camAt, cssH, \{ fog: opts\.fogBand, blind: BLIND,/g) || []).length === 2 && world.includes('if (BLIND) drawOpts.blind = true;'));
}
if (fails.length) { for (const f of fails) console.error('✗ way-out: ' + f); process.exit(1); }
console.log(`✓ way-out: ${views} views from ${rooms} rooms of ${buildings} buildings, ${could} with nothing outside in them, ${blind} drawn without the city, none wrongly`);
