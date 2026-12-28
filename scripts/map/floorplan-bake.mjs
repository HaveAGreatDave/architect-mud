// THE INTERIOR MINIMAP · A BUILDING'S FLOORS SEEN FROM ABOVE.
//
// Outside, the minimap draws the city from a bake (plan-bake.mjs). Inside, it used to draw one square per
// room on the exit graph, each with its own floor marker, so a whole-floor flat of four rooms read as four
// flats. This bakes every planned building (the Building Stage's plan, client/shared/building-graph.js) into
// its floors: each room's rectangle in metres, its doorways, its stairs and lift doors, and one label per
// floor. client/game/js/panels/minimap-floor.js draws it.
//
// Output: client/game/assets/plan/floors.json
//   { v, buildings: { <map id>: { name, floors: [{ y, label, rooms: [[id, name, x0, x1, z0, z1]], doors: [[x, z, kind]] }] } } }
// Plan frame: x east, z north, metres, floor y in metres. A room's zone id maps straight to its floor.
//
// Run:  npm run floorplan:bake        Gate: node scripts/map/floorplan-bake.mjs --check (stale bake fails)

import fs from 'node:fs';
import path from 'node:path';
import { buildingGraph, buildingLayout, stairDoorOn, zoneSpecOf } from '../../client/shared/building-graph.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const OUT = path.join(ROOT, 'client/game/assets/plan/floors.json');
const r1 = (v) => Math.round(v * 100) / 100;

function readDir(dir) {
  const d = path.join(ROOT, 'content', dir);
  return fs.readdirSync(d).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')));
}

export function bakeFloorplans(zones, maps) {
  const byId = new Map(zones.map((z) => [z.id, z]));
  const specOf = (z) => zoneSpecOf(byId, z);
  const out = {};
  const graph = buildingGraph({ zones, maps, specOf });
  for (const id of [...graph.keys()].sort()) {
    const b = graph.get(id);
    if (b.readiness !== 'ready' || !b.walk.length) continue;
    const L = buildingLayout(b, { zones, specOf });
    if (L.problems.length || !Object.keys(L.rooms).length) continue;
    const floors = new Map();
    const floorOf = (y) => { const k = r1(y); if (!floors.has(k)) floors.set(k, { y: k, rooms: [], doors: [], marks: {} }); return floors.get(k); };
    for (const rid of Object.keys(L.rooms).sort()) {
      const R = L.rooms[rid], z = byId.get(rid), F = floorOf(R.floor);
      F.rooms.push([rid, z?.name || '', r1(R.box[0]), r1(R.box[1]), r1(R.box[4]), r1(R.box[5])]);
      const m = z?.marker != null ? String(z.marker).trim() : '';
      if (m) F.marks[m] = (F.marks[m] || 0) + 1;
    }
    // a stairs door (`flags.room.stairwell`) is marked once on each floor it's on, where it stands on the wall
    for (const rid of Object.keys(L.rooms).sort()) { const p = stairDoorOn(L, rid); if (p) floorOf(L.rooms[rid].floor).doors.push([r1(p[0]), r1(p[1]), 'stair']); }
    for (const d of L.doors) {
      if (!Array.isArray(d.at) || d.kind === 'shut') continue;
      if (d.kind === 'stairs' && !d.flight && [d.from, d.to].some((q) => L.rooms[q]?.stairwell)) continue;
      const kind = d.kind === 'front' ? 'front' : d.kind === 'stairs' ? 'stair' : d.kind === 'lift' ? 'lift' : 'door';
      floorOf(d.at[1]).doors.push([r1(d.at[0]), r1(d.at[2]), kind]);
    }
    const list = [...floors.values()].filter((f) => f.rooms.length).sort((a, b) => a.y - b.y);
    list.forEach((f, i) => {
      // one label per floor: the floor's most common authored marker, else its count from the street
      const top = Object.entries(f.marks).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      f.label = top ? top[0] : (f.y === 0 ? 'G' : String(i));
      f.doors.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1));
      delete f.marks;
    });
    out[id] = { name: b.name || '', floors: list };
  }
  return { v: 1, buildings: out };
}

export function bakeFromContent() { return bakeFloorplans(readDir('zones'), readDir('maps')); }

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT, 'scripts/map/floorplan-bake.mjs');
if (isMain) {
  const text = JSON.stringify(bakeFromContent()) + '\n';
  if (process.argv.includes('--check')) {
    const have = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (have !== text) { console.error('✗ floorplan: client/game/assets/plan/floors.json is stale against content/. Run npm run floorplan:bake'); process.exit(1); }
  } else {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, text);
    const B = JSON.parse(text).buildings;
    console.log(`floorplan: ${Object.keys(B).length} buildings, ${Object.values(B).reduce((n, b) => n + b.floors.length, 0)} floors -> ${path.relative(ROOT, OUT)}`);
  }
}
