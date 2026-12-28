// Getting on a hover bike and into a hover car (client/game/js/panels/actor-rides.js), held to the machines.
//
// The moves are laid out from numbers on the machines' own rows (hover-bikes.js `rider`, hover-cars.js `inside`), which
// are read off the meshes and the cabins. Change a mesh and nothing else says so: the hands close on air over the bars,
// or his head comes through the roof. No browser, no database.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileMesh } from '../../client/shared/vehicle-mesh.js';
import { HOVER_BIKES, hoverCraft, hoverStreetMul } from '../../client/shared/hover-bikes.js';
import { HOVER_CARS, HOVER_UNIT_M } from '../../client/shared/hover-cars.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { actorSkinAt } from '../../client/game/js/panels/actor3d.js';
import { FIGURE_BONES } from '../../client/game/js/panels/figure.js';
import { doorwayOf } from '../../client/shared/cabin-hovercar.js';
import { saddleM, RIDE_SECS } from '../../client/game/js/panels/actor-rides.js';

const M = HOVER_UNIT_M, bad = [], ok = (c, m) => { n++; if (!c) bad.push(m); }, near = (a, b, e) => Math.abs(a - b) <= e, f2 = (x) => x.toFixed(2);
let n = 0;
const B = {}, REST = [];
FIGURE_BONES.forEach((b, i) => { B[b[0]] = i; });
FIGURE_BONES.forEach(([, p, o], i) => { REST[i] = p < 0 ? o.slice() : [0, 1, 2].map((k) => REST[p][k] + o[k]); });
const xf = (T, q) => [0, 1, 2].map((r) => T[r] * q[0] + T[4 + r] * q[1] + T[8 + r] * q[2] + T[12 + r]);
const EYE = [0, 1.655, 0.09], CROWN = [0, 1.776, 0];
const joint = (S, b) => xf(S[B[b]], REST[B[b]]);

// the top of some triangles over a point, or null
const topAt = (T, x, z) => {
  let h = null;
  for (const [a, b, c] of T) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, w = 1 - u - v;
    if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) h = Math.max(h ?? -9, u * a[1] + v * b[1] + w * c[1]);
  }
  return h;
};

for (const id of [...Object.keys(HOVER_BIKES), ...Object.keys(HOVER_CARS)]) {
  const row = hoverCraft(id), P = JSON.parse(fs.readFileSync(fileURLToPath(new URL(`../../content/vehicle_models/mesh_${id}.json`, import.meta.url)), 'utf8')).params;
  const r = compileMesh(P, { detail: 1 }), faces = (Array.isArray(r) ? r : r.faces).filter((q) => q.when !== 'rider');
  let lo = 9, f0 = 9, f1 = -9;
  for (const q of faces) for (const v of q.p) { lo = Math.min(lo, v[2]); f0 = Math.min(f0, v[0]); f1 = Math.max(f1, v[0]); }
  ok(near(row.tiles, P.classFacts.contactSize, 1e-6), `${id}: \`tiles\` ${row.tiles}, the mesh is drawn at ${P.classFacts.contactSize}`);
  ok(near((f1 - f0) * row.tiles * TILE_M * hoverStreetMul(id), row.lengthM, 0.12), `${id}: ${f2((f1 - f0) * row.tiles * TILE_M * hoverStreetMul(id))} m long on the street, ${row.lengthM} by its row`);
  if (row.bike) {
    const R = row.rider, S = saddleM(row), at = (q) => [q.g * M, S + (q.h - R.top) * M, (q.f - R.f) * M];
    ok(near(R.feet, -lo, 0.003), `${id}: \`feet\` ${R.feet}, the mesh stands on ${(-lo).toFixed(3)}`);
    const tris = faces.flatMap((q) => { const p = q.p.map((v) => [v[1] * M, S + (v[2] - R.top) * M, (v[0] - R.f) * M]); return p.slice(2).map((v, i) => [p[0], p[i + 1], v]); });
    const tail = Math.max(...[-0.5, -0.6, -0.7, -0.8, -0.9, -1].map((z) => topAt(tris, 1e-4, z) ?? 0));
    ok(near(S + R.tail * M, tail, 0.03), `${id}: the tail is ${f2(tail)} up behind him, \`tail\` ${R.tail} says ${f2(S + R.tail * M)}`);
    for (const [side, sg] of [['L', 1], ['R', -1]]) {
      // the leg going over: the shoe clears what's under it and no more than it needs to, with the knee about level
      // with the hip. A thigh turned the wrong way carries the knee up by his ribs (David, 2026-12-26).
      const far = side === 'L' ? 'R' : 'L', A = REST[B['foot' + far]], shoe = [[A[0], 0, A[2] - 0.06], [A[0], 0, A[2] + 0.06], [A[0], 0.02, A[2] + 0.18]];
      let low = [9, 0], knee = [-9, 0], high = -9;
      for (let i = 0; i <= 45; i++) {
        const p = i / 45 * 0.8, K = actorSkinAt(`bikeOn.${id}.${side}`, p), pts = shoe.map((q) => xf(K[B['foot' + far]], q));
        for (const q of pts) { const h = q[1] > 0.3 ? topAt(tris, q[0], q[2]) : null; if (h != null && q[1] - h < low[0]) low = [q[1] - h, p]; }
        high = Math.max(high, Math.min(...pts.map((q) => q[1])));
        const k = joint(K, 'shin' + far)[1] - joint(K, 'thigh' + far)[1]; if (k > knee[0]) knee = [k, p];
      }
      ok(low[0] > 0.03, `bikeOn.${id}.${side}: his shoe is ${f2(low[0])} m off the bike at ${f2(low[1])}`);
      ok(high < tail + 0.14, `bikeOn.${id}.${side}: his foot goes ${f2(high - tail)} m over the tail`);
      ok(knee[0] < 0.12, `bikeOn.${id}.${side}: his knee goes ${f2(knee[0])} m over his hip at ${f2(knee[1])}`);
      const last = actorSkinAt(`bikeOn.${id}.${side}`, 0.999), g = at(R.grips), pg = at(R.pegs);
      for (const [s, x] of [['L', 1], ['R', -1]]) {
        const h = joint(last, 'hand' + s), d = Math.hypot(h[0] - x * g[0], h[1] - g[1], h[2] - g[2]), a = joint(last, 'foot' + s);
        ok(d < 0.13, `bikeOn.${id}.${side}: the ${s} wrist is ${f2(d)} m off its grip`);
        ok(Math.hypot(a[0] - x * pg[0], a[1] - pg[1] - 0.1, a[2] - pg[2] + 0.1) < 0.08, `bikeOn.${id}.${side}: the ${s} foot is off its peg`);
      }
      // stood on the ground beside her to start, the near foot down till he's going over
      const near0 = joint(actorSkinAt(`bikeOn.${id}.${side}`, 0), 'foot' + side);
      ok(near0[0] * sg > 0.4 && near(near0[1], 0.09, 0.05), `bikeOn.${id}.${side}: doesn't start stood beside her (${near0.map(f2)})`);
    }
  } else {
    const C = row.inside, cab = await import(`../../client/shared/cabin-${id}.js`),
      K = Object.values(cab).find((v) => v?.inside), I = cab.MERLIN_INSIDE ? { ...cab.MERLIN_INSIDE, eyeF: -0.04, eyeM: 0.8 } : K.inside;
    const fl = (I.floorH - lo) * M;
    ok(near(C.f, I.eyeF * M, 0.02) && near(C.g, I.seatG * M, 0.02) && near(C.floor, fl, 0.02) && near(C.eye, fl + I.eyeM, 0.02),
      `${id}: \`inside\` says ${JSON.stringify(C)}, the cabin f ${f2(I.eyeF * M)} g ${f2(I.seatG * M)} floor ${f2(fl)} eye ${f2(fl + I.eyeM)}`);
    // the open doorway: its top edge beside him, and the front corner his hand takes
    const way = doorwayOf({ sides: cab.MERLIN_SIDES ?? K.sides, door: cab.MERLIN_DOOR ?? K.door }), skin = cab.merlinPoint ?? K.point;
    const spot = (z, a) => { const q = skin((z + C.f) / M, a, 0); return [q[1] * M, (q[2] - lo) * M]; };
    const edge = spot(0, way.roof ? way.roof.a : way.a[1]), hold = spot(C.hold[2], way.a[1]), crown = spot(0, 90);
    ok(near(C.rail, edge[1], 0.02) && near(C.railG, edge[0], 0.02), `${id}: the doorway's edge is ${f2(edge[1])} up and ${f2(edge[0])} out, the row says ${C.rail} and ${C.railG}`);
    ok(near(C.hold[0], hold[0], 0.02) && near(C.hold[1], hold[1], 0.02), `${id}: the front of the doorway is ${f2(hold[0])} out and ${f2(hold[1])} up, \`hold\` says ${C.hold}`);
    ok(C.top < crown[1] && C.top > crown[1] - 0.06, `${id}: the roof is ${f2(crown[1])} up, its lining can't be ${C.top}`);
    // the lining over a point, off the body's own section: 3 cm in from its skin
    const roofAt = (out, z) => {
      if (out > C.railG) return 9;
      let a = 90, b = way.roof ? way.roof.a : way.a[1];
      for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (skin((z + C.f) / M, m, -0.03 / M)[1] * M < out) a = m; else b = m; }
      return (skin((z + C.f) / M, a, -0.03 / M)[2] - lo) * M;
    };
    const top = Math.max(...faces.filter((q) => q.role !== 'glass').flatMap((q) => q.p).filter((v) => Math.abs(v[1]) < 0.16 && Math.abs(v[0] - I.eyeF) < 0.12).map((v) => v[2]));
    for (const [side, sg] of [['L', 1], ['R', -1]]) {
      const name = `carIn.${id}.${side}`, last = actorSkinAt(name, 0.999), e = xf(last[B.head], EYE), c = xf(last[B.head], CROWN);
      ok(Math.hypot(e[0], e[1] - C.eye, e[2]) < 0.09, `${name}: his eye ends ${e.map(f2)}, the seat's is 0,${C.eye},0`);
      ok(c[1] < (top - lo) * M + 0.02, `${name}: his head ends ${f2(c[1])} up, the roof ${f2((top - lo) * M)}`);
      for (let i = 0; i <= 60; i++) {
        const S = actorSkinAt(name, i / 60 * 0.999), h = xf(S[B.head], CROWN), out = h[0] * sg + C.g;
        ok(h[1] < roofAt(out, h[2]) + 0.035, `${name} at ${f2(i / 60)}: his head goes through the roof (${f2(h[1])} up, ${f2(out)} out; the lining there is ${f2(roofAt(out, h[2]))})`);
      }
      // each foot over the sill: clear of it, and no higher than somebody would bother to lift it
      for (const s of ['L', 'R']) {
        const A = REST[B['foot' + s]], shoe = [[A[0], 0, A[2] - 0.06], [A[0], 0, A[2] + 0.06], [A[0], 0.02, A[2] + 0.18]];
        let low = 9;
        for (let i = 0; i <= 60; i++) for (const q of shoe.map((v) => xf(actorSkinAt(name, i / 60 * 0.999)[B['foot' + s]], v))) {
          const sill = spot(q[2], way.a[0]); if (Math.abs(q[0] * sg + C.g - sill[0]) < 0.05) low = Math.min(low, q[1] - sill[1]);
        }
        ok(low > 0.02 && low < 0.16, `${name}: the ${s} shoe goes over the sill by ${f2(low)} m`);
      }
      const near0 = joint(actorSkinAt(name, 0), 'foot' + side);
      ok(near0[0] * sg > 0.85 && near(near0[1], 0.09, 0.05), `${name}: doesn't start stood beside her (${near0.map(f2)})`);
    }
  }
}
// nothing on him moves faster than somebody can move it: a snap is a joint that jumps in one frame
for (const [names, dur] of [[Object.keys(HOVER_CARS).map((c) => `carIn.${c}.L`), RIDE_SECS.carIn], [Object.keys(HOVER_BIKES).map((c) => `bikeOn.${c}.L`), RIDE_SECS.bikeOn]]) for (const name of names) {
  const N = Math.round(dur * 60); let was = null, top = ['', 0, 0];
  for (let i = 0; i <= N; i++) {
    const S = actorSkinAt(name, Math.min(0.999, i / N)), J = {};
    for (const b of ['head', 'handL', 'handR', 'footL', 'footR', 'pelvis']) J[b] = joint(S, b);
    if (was) for (const b in J) { const v = Math.hypot(...J[b].map((x, k) => x - was[b][k])) * 60; if (v > top[1]) top = [b, v, i / N]; }
    was = J;
  }
  ok(top[1] < 12, `${name}: ${top[0]} moves at ${top[1].toFixed(1)} m/s at ${f2(top[2])}`);
}
for (const b of bad) console.log('  ✗ ' + b);
console.log(`${n - bad.length}/${n} ride seat checks passed`);
process.exit(bad.length ? 1 : 0);
