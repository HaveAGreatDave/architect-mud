// ROOM · A SHOWROOM'S SHOW FLOOR (`flags.room.display`, room-layout.js displaysOf): the cars on their plinths, the
// one on the crane's hook, and every fixed piece round them. The pieces, and which car is on which bay, are
// client/shared/dealer-display.js, the table the dealership's GLASS arm reads, so the street and the room show the
// same floor. They're scenery: nothing here is for sale, and the counter says what is.
//
// `flags.room.display` says where the plinths are, which is what keeps people and furniture off them; it has to
// agree with the plan's `tables` (scripts/content/vtol-dealership.mjs writes it from there). A row's `dealer` says whose
// floor it is, one of dealer-display.js DEALERSHIPS; every row of a room has the same one.
//
// ⚠ PART OF THE ROOM, NOT OF THE STAND. They used to be drawn by room-hoist.js, which runs only while you stand in
// the room, so from the street the showroom's glass looked onto bare plinths: the GLASS arm's own cars are cut away
// where the walked room is drawn in their place. Here they're a batch hung on the room itself (`fixed`, drawn by
// gl/interiors.js as an extra), seen from outside and in alike.
//
// The meshes are GLASS's (aircraftFaces' standFaces, liveryPalette, faceBaseRgb), loaded once on the first room that
// shows one; until then the floor stands without them, and the batch is made again when the cars arrive.
import { loadAircraft3d, standFaces, faceBaseRgb, liveryPalette } from './aircraft3d-lazy.js';
import { createBatch, vtx, lin, MAT } from './gl/ballpark-mesh.js';
import { dealership, bayOf, carOf, hungOf } from '../../../shared/dealer-display.js';

const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const GLOW = 40;   // room-mesh's code for a lamp's own face
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

let ready = false, loading = null, gen = 0;
function want() {
  if (ready || loading) return;
  loading = loadAircraft3d().then(() => { ready = true; gen++; }).catch(() => {}).finally(() => { loading = null; });
}

// one car's faces in model units (f fore, g right, h up) with their colours and extent
const _model = new Map();
function modelOf(car) {
  const key = car.cls + '|' + JSON.stringify(car.livery || {}) + (car.clean ? '|clean' : '') + '|' + (car.indoor || 1);
  if (_model.has(key)) return _model.get(key);
  const lv = car.livery || {}, variant = lv.variant && lv.variant !== 'stock' ? lv.variant : '';
  const all = standFaces(car.cls, false, variant) || [], faces = car.clean ? all.filter((fc) => fc.role !== 'gear' && fc.role !== 'strut') : all, pal = liveryPalette(lv, car.cls, false);
  // `indoor`: how much light is on it in the room, over its paint, for a dark car in a dark hall
  const lamp = (c) => (car.indoor ? c.map((v) => Math.min(1, v * car.indoor)) : c);
  let f0 = Infinity, f1 = -Infinity, g0 = Infinity, g1 = -Infinity, h0 = Infinity, h1 = -Infinity;
  for (const fc of faces) for (const p of fc.p) { f0 = Math.min(f0, p[0]); f1 = Math.max(f1, p[0]); g0 = Math.min(g0, p[1]); g1 = Math.max(g1, p[1]); h0 = Math.min(h0, p[2]); h1 = Math.max(h1, p[2]); }
  const m = faces.length ? { faces: faces.map((fc) => ({ p: fc.p, col: lamp(lin(hex(faceBaseRgb(fc, pal) || [120, 120, 120]))), glass: fc.role === 'glass' || fc.role === 'window' || fc.role === 'canopy' })),
    f0, f1, h0, c: [(f0 + f1) / 2, (g0 + g1) / 2, (h0 + h1) / 2] } : null;
  _model.set(key, m);
  return m;
}

// The set's materials (dealerPaints' `m`) as the room's shader has them. A glow is a light's own face.
const MATS = { plate: MAT.PLATE, steel: MAT.METAL, satin: MAT.SATIN, matte: MAT.MATTE, gloss: MAT.GLOSS, glow: GLOW };

// A place in the arm's frame (tile units) on this room's floor: the plan's middle is the room's, its front glass v 0.
const uvhOf = (P) => { const M = P.tileM, mid = (P.x0 + P.x1) / 2; return ([x, y, z]) => [(mid - x) * M, (P.yFront - y) * M, (z - P.floor) * M]; };

// The fixed pieces, laid into the room.
function drawSet(b, L, D) {
  const uv = [0, 0], O = L.world(0, 0, 0), uvh = uvhOf(D.plan);
  for (const g of D.set()) {
    const q = g.p.map((p) => L.world(...uvh(p))), w = L.world(-g.n[0], -g.n[1], g.n[2]), n = [w[0] - O[0], w[1] - O[1], w[2] - O[2]];
    const col = lin(hex(g.glow && g.lit ? g.lit : g.c)), mat = MATS[g.m] ?? MAT.SATIN;
    for (let j = 1; j + 1 < q.length; j++) for (const p of [q[0], q[j], q[j + 1]]) vtx(b, p, n, uv, col, mat);
  }
}

// One car with its middle over (u, v), its lowest point `y` up, its nose along F, a unit vector on the floor. `pitch`
// (nose up) and `roll` (right side down) are radians about its middle, for one that hangs.
function standCar(b, L, car, u, v, y, F, pitch = 0, roll = 0) {
  const m = modelOf(car);
  if (!m) return;
  const uv = [0, 0], s = (car.metres || 4.6) / Math.max(1e-6, m.f1 - m.f0), Rr = [-F[1], F[0]];
  const WF = sub(L.world(u + F[0], v + F[1], 0), L.world(u, v, 0)), WR = sub(L.world(u + Rr[0], v + Rr[1], 0), L.world(u, v, 0));
  const O = L.world(u, v, y);
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const place = (p) => { let f = (p[0] - m.c[0]) * s, g = (p[1] - m.c[1]) * s, h = (p[2] - m.h0) * s; if (pitch || roll) { const g2 = g * cr + h * sr, h2 = h * cr - g * sr; g = g2; h = f * sp + h2 * cp; f = f * cp - h2 * sp; } return [O[0] + WF[0] * f + WR[0] * g, O[1] + h, O[2] + WF[2] * f + WR[2] * g]; };
  const C = place(m.c);
  for (const fc of m.faces) {
    const q = fc.p.map(place);
    if (q.length < 3) continue;
    const a = sub(q[1], q[0]), e = sub(q[2], q[0]);
    let n = [a[1] * e[2] - a[2] * e[1], a[2] * e[0] - a[0] * e[2], a[0] * e[1] - a[1] * e[0]];
    const nl = Math.hypot(n[0], n[1], n[2]) || 1; n = [n[0] / nl, n[1] / nl, n[2] / nl];
    const mid = q.reduce((acc, p) => [acc[0] + p[0] / q.length, acc[1] + p[1] / q.length, acc[2] + p[2] / q.length], [0, 0, 0]);
    if ((mid[0] - C[0]) * n[0] + (mid[1] - C[1]) * n[1] + (mid[2] - C[2]) * n[2] < 0) n = [-n[0], -n[1], -n[2]];
    const mat = fc.glass ? MAT.GLOSS : MAT.SATIN;
    for (let j = 1; j + 1 < q.length; j++) for (const p of [q[0], q[j], q[j + 1]]) vtx(b, p, n, uv, fc.col, mat);
  }
}

// The show floor of room layout `L` into batch `b`: the pieces always, the cars once their meshes are loaded.
export function drawDisplays(b, L) {
  const list = L?.spec?.display;
  if (!list?.length) return;
  want();
  const D = dealership(list[0].dealer), P = D.plan;
  drawSet(b, L, D);
  if (!ready) return;
  for (const d of list) {
    const t = d.turn * Math.PI / 180, table = P.tables[d.bay];
    if (!bayOf(D, d.bay)) continue;   // a floor with pieces and no cars
    // the nose's way on the floor: 0 is toward the front wall (v = 0), turning clockwise seen from above
    standCar(b, L, carOf(D, d.bay), d.at[0], d.at[1], (table ? table.h * P.tileM : d.h) + 0.005, [Math.sin(t), -Math.cos(t)]);
  }
  for (const H of hungOf(D)) {
    const [u, v, y] = uvhOf(P)([...H.at, H.z]);
    standCar(b, L, carOf(D, H.bay || 'hung'), u, v, y, [-H.nose[0], -H.nose[1]], H.pitch || 0, H.roll || 0);
  }
}

// The room's display as a fixed extra for gl/interiors.js ([{ batch, ver }]), or null for a room with none. Made once
// per layout, and again once the cars' meshes have loaded (`ver` moves, so the layer uploads it again).
const _made = new WeakMap();   // L -> { gen, x }
export function displayExtra(L) {
  if (!L?.spec?.display?.length) return null;
  const had = _made.get(L);
  if (had && had.gen === gen) return had.x;
  const b = createBatch(8192);   // (it grows: the cars are a few thousand faces each)
  drawDisplays(b, L);
  const x = [{ batch: b, ver: (had?.x?.[0]?.ver || 0) + 1 }];
  _made.set(L, { gen, x });
  return x;
}
