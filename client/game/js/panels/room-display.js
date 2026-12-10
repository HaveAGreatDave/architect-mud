// ROOM · A SHOWROOM'S DISPLAY CARS (`flags.room.display`, room-layout.js displaysOf): each a round plinth with a
// ring in its maker's colour and the car stood on it. Which car is on which bay is client/shared/dealer-display.js,
// the table the dealership's GLASS arm reads, so the street and the room show the same cars. They're scenery: nothing
// here is for sale, and the counter says what is.
//
// ⚠ PART OF THE ROOM, NOT OF THE STAND. They used to be drawn by room-hoist.js, which runs only while you stand in
// the room, so from the street the showroom's glass looked onto bare plinths: the GLASS arm's own cars are cut away
// where the walked room is drawn in their place. Here they're a batch hung on the room itself (`fixed`, drawn by
// gl/interiors.js as an extra), seen from outside and in alike.
//
// The meshes are GLASS's (aircraftFaces' standFaces, liveryPalette, faceBaseRgb), loaded once on the first room that
// shows one; until then the plinths stand empty, and the batch is made again when the cars arrive.
import { loadAircraft3d, standFaces, faceBaseRgb, liveryPalette } from './aircraft3d-lazy.js';
import { createBatch, vtx, lin, MAT } from './gl/ballpark-mesh.js';
import { dealerBay, dealerCar } from '../../../shared/dealer-display.js';

const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

let ready = false, loading = null, gen = 0;
function want() {
  if (ready || loading) return;
  loading = loadAircraft3d().then(() => { ready = true; gen++; }).catch(() => {}).finally(() => { loading = null; });
}

// one car's faces in model units (f fore, g right, h up) with their colours and extent
const _model = new Map();
function modelOf(car) {
  const key = car.cls + '|' + JSON.stringify(car.livery || {});
  if (_model.has(key)) return _model.get(key);
  const lv = car.livery || {}, variant = lv.variant && lv.variant !== 'stock' ? lv.variant : '';
  const faces = standFaces(car.cls, false, variant) || [], pal = liveryPalette(lv, car.cls, false);
  let f0 = Infinity, f1 = -Infinity, g0 = Infinity, g1 = -Infinity, h0 = Infinity, h1 = -Infinity;
  for (const fc of faces) for (const p of fc.p) { f0 = Math.min(f0, p[0]); f1 = Math.max(f1, p[0]); g0 = Math.min(g0, p[1]); g1 = Math.max(g1, p[1]); h0 = Math.min(h0, p[2]); h1 = Math.max(h1, p[2]); }
  const m = faces.length ? { faces: faces.map((fc) => ({ p: fc.p, col: lin(hex(faceBaseRgb(fc, pal) || [120, 120, 120])), glass: fc.role === 'glass' || fc.role === 'window' || fc.role === 'canopy' })),
    f0, f1, h0, c: [(f0 + f1) / 2, (g0 + g1) / 2, (h0 + h1) / 2] } : null;
  _model.set(key, m);
  return m;
}

// Every display in room layout `L` into batch `b`: the plinths always, the cars once their meshes are loaded.
export function drawDisplays(b, L) {
  const list = L?.spec?.display;
  if (!list?.length) return;
  want();
  const up = [0, 1, 0], uv = [0, 0], N = 20, steel = lin('#aeb6be'), top = lin('#e6e4de');
  for (const d of list) {
    const bay = dealerBay(d.bay), car = dealerCar(bay), [u, v] = d.at, r = d.r, ph = d.h;
    const ring = lin(hex(bay ? bay.line : [200, 210, 220]));
    const at = (a, rr, y) => L.world(u + Math.cos(a) * rr, v + Math.sin(a) * rr, y);
    for (let i = 0; i < N; i++) {
      const a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2, am = (a0 + a1) / 2;
      // the plinth's top, the ring let into it, and its steel edge
      for (const p of [L.world(u, v, ph), at(a0, r * 0.84, ph), at(a1, r * 0.84, ph)]) vtx(b, p, up, uv, top, MAT.SATIN);
      for (const [ra, rb, col, mat] of [[0.84, 0.9, ring, MAT.GLOSS], [0.9, 1, steel, MAT.SATIN]]) {
        const q = [at(a0, r * ra, ph), at(a0, r * rb, ph), at(a1, r * rb, ph), at(a1, r * ra, ph)];
        for (const k of [0, 1, 2, 0, 2, 3]) vtx(b, q[k], up, uv, col, mat);
      }
      const o = L.world(0, 0, 0), w = L.world(Math.cos(am), Math.sin(am), 0), n = [w[0] - o[0], 0, w[2] - o[2]];
      const q = [at(a0, r, 0), at(a1, r, 0), at(a1, r, ph), at(a0, r, ph)];
      for (const k of [0, 1, 2, 0, 2, 3]) vtx(b, q[k], n, uv, steel, MAT.PLATE);
    }
    if (!ready) continue;
    const m = modelOf(car);
    if (!m) continue;
    const s = (car.metres || 4.6) / Math.max(1e-6, m.f1 - m.f0), t = d.turn * Math.PI / 180;
    // the nose's way on the floor: 0 is toward the front wall (v = 0), turning clockwise seen from above
    const F = [Math.sin(t), -Math.cos(t)], Rr = [-F[1], F[0]];
    const WF = sub(L.world(u + F[0], v + F[1], 0), L.world(u, v, 0)), WR = sub(L.world(u + Rr[0], v + Rr[1], 0), L.world(u, v, 0));
    const O = L.world(u, v, ph + 0.005);
    const place = (p) => { const f = (p[0] - m.c[0]) * s, g = (p[1] - m.c[1]) * s, h = (p[2] - m.h0) * s; return [O[0] + WF[0] * f + WR[0] * g, O[1] + h, O[2] + WF[2] * f + WR[2] * g]; };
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
