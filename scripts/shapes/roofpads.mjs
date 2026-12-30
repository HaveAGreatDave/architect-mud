// roofpads: the pad the city draws, the pad you land on and the deck you walk are one place.
//
//   node scripts/shapes/roofpads.mjs
//
// A roof pad is said in three files: the building's model draws it, the field's tile says where it is
// (`flags.pad_at`, or the tile's middle), and the room on the roof stands the aircraft on it (`flags.room.stand`). When
// they part, you land inside the lift house, or climb out of an aircraft that's standing somewhere else. For every open
// pad this checks that the model's top under the pad is the room's floor, that nothing in the model stands up inside
// the circle an aircraft takes, and, for the Solenne, that all three agree with its one table (solenne-plates.js).
// It also holds the Solenne's drawn faces under what's cut away for somebody on foot (freelook-view.js insideCut): the
// mesh pass gives a roofed box a parapet of its own, and the lift house's stood over the cut as an empty frame in the sky.
import fs from 'node:fs';
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { m2t, TILE_M } from '../../client/shared/world-scale.js';
import * as SP from '../../client/shared/solenne-plates.js';

const ws = await loadWindshield();
stubCanvas('__roofpads', 320, 180);
const zones = new Map();
for (const f of fs.readdirSync('content/zones')) {
  if (!f.endsWith('.json')) continue;
  const t = fs.readFileSync('content/zones/' + f, 'utf8');
  if (/"(hangar_ramp|pad_at|hangar_interior_zone)"/.test(t)) { const z = JSON.parse(t); zones.set(z.id, z); }
}
const { captureTileMesh } = await import('../../client/game/js/panels/gl/world.js');
const CUT_OVER_M = 0.15;   // freelook-view.js CUT_SLAB_M
const problems = [], near = (a, b, e) => Math.abs(a - b) <= e;
let n = 0;
for (const room of zones.values()) {
  const r = room.flags?.room, st = r?.stand;
  if (!(room.flags?.hangar_ramp && r?.open && st?.kind === 'aircraft')) continue;
  const f = zones.get(room.flags.hangar_ramp) || JSON.parse(fs.readFileSync(`content/zones/${room.flags.hangar_ramp}.json`, 'utf8'));
  if (f.flags.yacht) continue;   // the Echelon's deck: a ship, not a roof (scripts/content/echelon-fit.mjs has hers)
  const cell = { kind: 'field', biome: 'citycore', bt: f.flags.building_type, bn: f.flags.building_name, ent: f.flags.entrance || 'south', flr: f.flags.floors };
  const x = f.grid_x, y = f.grid_y, p = f.flags.pad_at || { e: 0, n: 0 };
  const topM = (e, nn) => ws.modelTopZAt(x, y, cell, x + e / TILE_M, y - nn / TILE_M) / m2t(1);
  const deck = topM(p.e, p.n);
  n++;
  if (!(deck > 0)) { problems.push(`${f.id}: the model has no roof under its pad`); continue; }
  if (Number.isFinite(r.floor_m) && !near(deck, r.floor_m, 0.4)) problems.push(`${room.id}: its floor is ${r.floor_m} m and the model's roof under the pad is ${deck.toFixed(2)} m`);
  // what an aircraft stands in: half the stand's width, all the way round
  const rad = Math.min(st.wid || 3, st.len || 3) / 2;
  let worst = 0;
  for (let a = 0; a < 360; a += 15) for (const k of [0.5, 1]) worst = Math.max(worst, topM(p.e + Math.cos(a * Math.PI / 180) * rad * k, p.n + Math.sin(a * Math.PI / 180) * rad * k) - deck);
  if (worst > 0.5) problems.push(`${f.id}: something in the model stands ${worst.toFixed(2)} m up inside the pad`);
}
const sky = zones.get('zone_solenne_helipad'), tile = zones.get('zone_district_914_908');
if (!sky || !tile) problems.push("the Solenne's sky pad or its tile is missing");
else {
  const world = JSON.parse(fs.readFileSync('client/game/flightsim-world.json', 'utf8')), c0 = world.cells[tile.grid_x + ',' + tile.grid_y];
  const lc = ws.liteCellOf(c0, tile.grid_x, tile.grid_y), deps = { captureModelMesh: ws.captureModelMesh, modelSolid: ws.modelSolid,
    palette: new Map(ws.wallPaletteInfo().map((q) => [q.key, q.rgb])), wallMaterialId: ws.wallMaterialId, roofMaterialId: ws.roofMaterialId };
  const faces = lc ? captureTileMesh(deps, { ...lc, gx: 0, gy: 0 }) || [] : [];
  const high = Math.max(0, ...faces.map((q) => Math.max(...q.p.map((v) => v[2])))) / m2t(1) - SP.ROOF_M, most = sky.flags.room.h + CUT_OVER_M;
  if (!faces.length) problems.push("the Solenne's tile drew nothing to measure");
  else if (high > most) problems.push(`the Solenne's model stands ${high.toFixed(2)} m over its deck, and only ${most.toFixed(2)} m is cut away for somebody walking on it`);
  const [e, nn] = SP.PAD, at = sky.flags.room.stand.at, c = sky.flags.room.decor?.pad?.at || [NaN, NaN];
  if (!near(tile.flags.pad_at?.e, e, 0.01) || !near(tile.flags.pad_at?.n, nn, 0.01)) problems.push(`the Solenne's tile says its pad is at ${JSON.stringify(tile.flags.pad_at)}, and its table says ${e}, ${nn}`);
  for (const [what, q] of [['aircraft stands', at], ['painted circle is', c]]) if (!near(q[0], e, 0.02) || !near(SP.DECK.n1 - q[1], nn, 0.02)) problems.push(`on the Solenne's sky pad the ${what} at ${q}, off the pad its table draws`);
}
if (!n) problems.push('no open pads found');
if (problems.length) { console.log(problems.map((q) => '✗ ' + q).join('\n')); console.log(`✗ roofpads: ${problems.length} problem(s)`); process.exit(1); }
console.log(`✓ roofpads: ${n} roof pads, each drawn, landed on and walked in one place`);
