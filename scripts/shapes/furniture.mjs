// BLENDER FURNITURE BAKES, IMPORTS AND DRAWS (docs/proposals/blender-furniture.md). No database, no browser, nothing written.
//   1. every file in content/furniture_models/ is valid and named for its id, and both baked modules are what a fresh
//      bake writes (client/shared/furniture-models.js, furniture-meshes.js)
//   2. every `flags.look.model` on a furniture row or an item names a baked model
//   3. the import, end to end, on a GLB written as Blender writes one: x turned over (Blender's +X is the piece's own
//      left, -x), the footprint centred and the feet on the floor, slots, fixed colours and a glow read off the
//      materials, and every triangle wound out along its normal
//   4. each model drawn in a room through buildRoom: its triangles all there, its size the piece's, every vertex finite,
//      and a stretched one (`look.dims`) stretched; an unknown id draws the form as ever
import './dom-stub.mjs';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bakeFurniture, renderModules, OUT_INDEX, OUT_MESHES } from '../furniture/bake.mjs';
import { writeGLB, block, leg } from '../furniture/glb-write.mjs';
import { parseGLBScene } from '../../client/shared/glb.js';
import { furnitureFromScene, decodeFurniture, validateFurniture } from '../../client/shared/furniture-model.js';
import { furnitureModel } from '../../client/shared/furniture-models.js';
import { roomLayout, rowLook } from '../../client/shared/room-layout.js';
import { buildRoom } from '../../client/game/js/panels/gl/room-mesh.js';
import { STRIDE } from '../../client/game/js/panels/gl/ballpark-mesh.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); };
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : '');

// 1
const res = bakeFurniture();
fails.push(...res.errors);
const mods = renderModules(res);
check(read(OUT_INDEX) === mods.index, 'client/shared/furniture-models.js is stale: run `npm run furniture:bake`');
check(read(OUT_MESHES) === mods.meshes, 'client/shared/furniture-meshes.js is stale: run `npm run furniture:bake`');

// 2
for (const dir of ['furniture', 'items']) {
  const d = join(ROOT, 'content', dir);
  if (!existsSync(d)) continue;
  for (const f of readdirSync(d)) {
    if (!f.endsWith('.json')) continue;
    const txt = readFileSync(join(d, f), 'utf8');
    if (!txt.includes('"model"')) continue;
    const id = JSON.parse(txt).flags?.look?.model;
    if (id != null) check(!!furnitureModel(id), `content/${dir}/${f}: flags.look.model "${id}" isn't a baked furniture model`);
  }
}

// 3: a stool with a pocket on Blender's +X, a brass foot, a lamp, and one part in a node scaled through itself
{
  const parts = [
    block('Seat', 0, [0.2, 0.04, 0.2], [0.5, 0.5, 0.3]),
    leg('Leg', 0, [0.5, 0, 0.3], 0.46, 0.02, 0.02),
    block('Pocket', 1, [0.02, 0.06, 0.06], [0.75, 0.4, 0.3]),
    leg('Foot', 2, [0.5, 0, 0.3], 0.02, 0.05, 0.05),
    block('Bulb', 3, [0.03, 0.03, 0.03], [0.5, 0.6, 0.3]),
  ];
  const mats = [
    { name: 'Fabric.001', rgb: [0.3, 0.2, 0.1], roughness: 0.9 },
    { name: 'leather_pocket', rgb: [0.1, 0.05, 0.02], roughness: 0.5 },
    { name: 'Brass', rgb: [0.56, 0.37, 0.12], metallic: 1, roughness: 0.3 },
    { name: 'Bulb glass', rgb: [1, 1, 1], roughness: 0.2, emissive: [1, 0.8, 0.5] },
  ];
  const buf = writeGLB(parts, mats);
  const prims = parseGLBScene(buf);
  check(prims.length === 5 && prims[0].node === 'Seat' && prims[0].N, `the reader gave ${prims.length} parts, names and normals ${prims.map((p) => p.node + (p.N ? '' : ' (no normals)'))}`);
  const { doc, errors } = furnitureFromScene(prims, { id: 'gate_stool', name: 'Gate stool' });
  check(!errors.length, 'the import refused the gate stool: ' + errors.join('; '));
  if (!errors.length) {
    check(!validateFurniture(doc, 'gate_stool').errors.length, 'the gate stool fails its own validation');
    const want = [{ slot: 'fabric' }, { slot: 'leather' }, { rgb: '#c5a461', surf: 'metal' }, { lamp: '#ffe7bc' }];
    check(JSON.stringify(doc.slots) === JSON.stringify(want), 'slots ' + JSON.stringify(doc.slots) + ', wanted ' + JSON.stringify(want));
    const g = decodeFurniture(doc);
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], pocketX = 0, pocketN = 0, bad = 0;
    for (let i = 0; i < g.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], g.pos[i + k]); hi[k] = Math.max(hi[k], g.pos[i + k]); }
    for (let t = 0; t < g.tri.length; t += 3) {
      const [a, b, c] = [g.tri[t], g.tri[t + 1], g.tri[t + 2]].map((v) => [g.pos[v * 3], g.pos[v * 3 + 1], g.pos[v * 3 + 2]]);
      const n = [0, 1, 2].map((k) => g.nor[g.tri[t] * 3 + k] + g.nor[g.tri[t + 1] * 3 + k] + g.nor[g.tri[t + 2] * 3 + k]);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (x[0] * n[0] + x[1] * n[1] + x[2] * n[2] < 0) bad++;
      if (g.mat[t / 3] === 1) { pocketX += a[0] + b[0] + c[0]; pocketN += 3; }
    }
    check(bad === 0, `${bad} triangles are wound against their normals`);
    check(Math.abs(lo[1]) < 1e-3, `the stool's feet are at ${lo[1].toFixed(3)}, not on the floor`);
    check(Math.abs(lo[0] + hi[0]) < 2e-3 && Math.abs(lo[2] + hi[2]) < 2e-3, 'the stool isn\'t centred on its footprint');
    check(pocketN && pocketX / pocketN < -0.15, `the pocket on Blender's +X came in at x ${(pocketX / pocketN).toFixed(3)}; the piece's own left is -x`);
  }
}

// 4
const row = (look) => ({ id: 'f1', name: 'Gate piece', object_type: 'furniture', flags: { interactions: ['sit'], item_id: 'gate', look } });
const meshOf = (look, spec = { w: 4, d: 4, h: 2.6 }) => {
  const L = roomLayout(spec, look ? [{ id: 'f1', name: 'Gate piece', ...rowLook(row(look)), spot: { at: [0, 2], turn: 90 }, verbs: ['sit'] }] : []);
  const m = buildRoom(L, { seed: 3 });
  const bs = [m.solid, ...m.textured.values()];
  let n = 0, finite = true;
  for (const b of bs) { n += b.n; for (let i = 0; i < b.n * STRIDE; i++) if (!Number.isFinite(b.data[i])) { finite = false; break; } }
  return { n, finite, p: L.placed.find((q) => q.id === 'f1') };
};
const empty = meshOf(null), plain = meshOf({});
for (const id of Object.keys(res.models)) {
  const doc = res.models[id];
  let a, s;
  try { a = meshOf({ model: id }); s = meshOf({ model: id, dims: doc.dims.map((x) => x * 1.5) }); } catch (e) { fails.push(`${id}: buildRoom throws: ${e.message}`); continue; }
  check(a.finite, `${id}: a vertex isn't finite`);
  check(a.n - empty.n === doc.tris * 3, `${id}: it adds ${a.n - empty.n} vertices to an empty room; the model has ${doc.tris * 3}`);
  check(a.p && Math.abs(a.p.w - doc.dims[0]) < 1e-6 && Math.abs(a.p.h - doc.dims[2]) < 1e-6, `${id}: the piece isn't the model's size`);
  check(s.p && Math.abs(s.p.w - doc.dims[0] * 1.5) < 1e-6, `${id}: look.dims didn't stretch it`);
}
const unknown = meshOf({ model: 'no_such_model' });
check(unknown.n === plain.n && !unknown.p.model, 'an unknown look.model drew something other than the form');

if (fails.length) { for (const f of fails) console.error('furniture:', f); process.exit(1); }
