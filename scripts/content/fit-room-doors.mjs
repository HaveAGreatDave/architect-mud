// Fit a door in every doorway between two walked rooms that has none.
//
//   node scripts/content/fit-room-doors.mjs [--write]      (scripts/client/door-sight.mjs is the gate: red if one is bare)
//
// A doorway with no door row was drawn as an open hole in the wall. There were 106 of them on 2026-12-27: a bar's back room,
// a ballpark's toilets, the bedrooms at the Solenne, the hall doors in every tenement.
//
// The door has no lock, so nothing about who can go where changes: anybody walks through it, it opens for them and shuts
// behind them, and `open door <dir>` and `close door <dir>` work it. It goes on the pair's connection file, and on a new
// one where the step came from the grid alone (an unblocked connection over a grid edge claims that edge and changes no
// exit).
//
// It's the steel pair every flat's door has, like every other door between two rooms (client/game/js/panels/gl/room-lock.js).
// Until 2026-12-28 a table here gave most of them a wooden or painted door on a hinge.
//
// A new building's doorways get their doors by running this again. A door that's there already is never touched.
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, canonicalJson } from './lib.mjs';
import { bareDoorways, doorRows, pairOf } from './doorways-lib.mjs';
import { buildingGraph, buildingLayout, zoneSpecOf } from '../../client/shared/building-graph.js';

const WRITE = process.argv.includes('--write');

const readDir = (t) => fs.readdirSync(path.join(CONTENT_DIR, t)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(CONTENT_DIR, t, f), 'utf8')));
const zones = readDir('zones'), maps = readDir('maps'), conns = readDir('connections'), doors = readDir('doors');
const byId = new Map(zones.map((z) => [z.id, z])), specOf = (z) => zoneSpecOf(byId, z), rows = doorRows(doors);
const taken = { connections: new Set(conns.map((c) => c.id)), doors: new Set(doors.map((d) => d.id)) };
const fresh = (t, base) => { let id = base, n = 2; while (taken[t].has(id)) id = `${base}_${n++}`; taken[t].add(id); return id; };
const slug = (id) => id.replace(/^zone_/, ''), out = [];

let fitted = 0, linked = 0;
for (const b of buildingGraph({ zones, maps, specOf }).values()) {
  if (b.readiness !== 'ready') continue;
  const plan = buildingLayout(b, { zones, specOf });
  if (plan.problems.length) continue;   // building-stage.mjs fails those
  for (const w of bareDoorways(plan, rows, byId, specOf)) {
    let c = conns.find((q) => !q.blocked && pairOf(q.a, q.b) === pairOf(w.from, w.to));
    if (!c) { c = { a: w.from, b: w.to, blocked: false, dir: w.dir, id: fresh('connections', `conn_${slug(w.from)}_${w.dir}_door`), lockable: true, one_way: false }; conns.push(c); out.push(['connections', c]); linked++; }
    else if (!c.lockable) { c.lockable = true; out.push(['connections', c]); }
    // the pair is (c.a, c.b) and the direction c.dir, which runs from c.a
    const row = { connection_id: c.id, door_type: 'basic', exit_dir: c.dir, flags: {}, hololock_difficulty: 5, hp: 1000, hp_max: 1000,
      id: fresh('doors', `door_room_${slug(w.from)}_${w.dir}`), is_locked: 0, is_open: 0, lock_state: null, name: null, tags: {}, target_zone: c.b, zone_id: c.a };
    rows.set(pairOf(w.from, w.to), row); out.push(['doors', row]); fitted++;
    console.log(`${(b.name || b.id).slice(0, 34).padEnd(35)} ${slug(w.from)} ${w.dir} ${slug(w.to)}  ${w.w} m`);
  }
}
if (WRITE) for (const [t, r] of out) fs.writeFileSync(path.join(CONTENT_DIR, t, r.id + '.json'), canonicalJson(r));
console.log(`${fitted} doors ${WRITE ? 'fitted' : 'to fit (run with --write)'}, ${linked} new connection files`);
