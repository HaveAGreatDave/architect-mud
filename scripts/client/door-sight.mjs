// DOOR SIGHT: every door you can see from inside a building is drawn, wherever in the building you're standing.
//
//   node scripts/client/door-sight.mjs
//
// It stands in every room of every walkable building in content/, looks through each doorway into the next room and the
// one after, as if any two doors on the way stood open (a door shuts behind whoever opened it), and asks the picking the street view uses (panels/glass/
// interiors-near.js pickInteriors, pickDoorRooms) whether each doorway it can see has its door: some room that lists the
// door is given doors, and that room is drawn whole. No DB, no DOM, no GL.
//
// It exists because only the ten nearest rooms had doors, and the floors over and under you were among the nearest: from
// one end of Tunstall Buildings' halls the doors at the other were empty holes until you walked up (2026-12-27).
//
// It also fails on a doorway with no door at all: 106 had none in the content and stood open in the wall (2026-12-27).
// `node scripts/content/fit-room-doors.mjs --write` fits one. The few that never take a door row, and why, are ownDoor() in
// scripts/content/doorways-lib.mjs: an open wall, a wing, a lift, a ticketed box, the intro's rooms in the void.
import { readdirSync, readFileSync } from 'node:fs';
import { METRE, FOOT_NEAR } from '../../client/game/js/panels/foot-tune.js';
import { buildingGraph, buildingLayout, buildingView, zoneSpecOf } from '../../client/shared/building-graph.js';
import { m2t } from '../../client/shared/world-scale.js';
import { bareDoorways, doorRows, ownDoor } from '../content/doorways-lib.mjs';
import { pickInteriors, pickDoorRooms, interiorTuneFor, joinedKeys, DOOR_CARDS } from '../../client/game/js/panels/glass/interiors-near.js';

const ROOT = new URL('../../', import.meta.url), fails = [];
const check = (name, ok, more = '') => { if (!ok) fails.push(name + (more ? ': ' + more : '')); };
const read = (d) => readdirSync(new URL(`content/${d}/`, ROOT)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(`content/${d}/${f}`, ROOT), 'utf8')));
const zones = read('zones'), maps = read('maps'), byId = new Map(zones.map((z) => [z.id, z]));
const specOf = (z) => zoneSpecOf(byId, z), pair = (a, b) => [a, b].sort().join('|');
const doors = doorRows(read('doors')), rows = new Map([...doors].map(([k, d]) => [k, d.id]));
const EYE = 1.6, DEPTH = 4, OPEN = 2, NARROW = 0.004;   // metres up; doorways deep; doors standing open at once; radians: a sliver nobody would see

const cross = (o, a, c) => (a[0] - o[0]) * (c[1] - o[1]) - (a[1] - o[1]) * (c[0] - o[0]);
const turnTo = (a, ref) => { while (a - ref > Math.PI) a -= 2 * Math.PI; while (a - ref < -Math.PI) a += 2 * Math.PI; return a; };
// every doorway seen from `e` in room `from`, through any others on the way: each one clips what's seen past it
function seenFrom(e, from, ways) {
  const out = new Set();
  const look = (z, via, l, r, depth, opened) => {
    for (const q of ways.get(z) || []) {
      if (q === via) continue;
      const [p0, p1] = cross(e, q.seg[0], q.seg[1]) < 0 ? [q.seg[1], q.seg[0]] : q.seg;
      if (Math.abs(cross(e, p0, p1)) < 1e-6) continue;
      let a = Math.atan2(p0[1] - e[1], p0[0] - e[0]), b = Math.atan2(p1[1] - e[1], p1[0] - e[0]);
      if (l === null) { if (b < a) b += 2 * Math.PI; }
      else { const m = (l + r) / 2; a = turnTo(a, m); b = turnTo(b, m); if (b < a) continue; a = Math.max(a, l); b = Math.min(b, r); }
      if (b - a < NARROW) continue;
      if (q.door) out.add(q);
      if (!q.lift && depth < DEPTH && opened + !!q.door <= OPEN) look(q.from === z ? q.to : q.from, q, a, b, depth + 1, opened + !!q.door);
    }
  };
  look(from, null, null, null, 0, 0);
  return out;
}

const empty = new Map(), bare = [], own = new Map();
let buildings = 0, asked = 0, stills = 0, stripped = 0;
for (const b of buildingGraph({ zones, maps, specOf }).values()) {
  if (b.readiness !== 'ready') continue;
  const plan = buildingLayout(b, { zones, specOf });
  if (plan.problems.length) continue;   // building-stage.mjs fails those
  buildings++;
  const wing = (x, y) => byId.get(x)?.flags?.room?.wing_of === y || byId.get(y)?.flags?.room?.wing_of === x;
  const ways = new Map();
  for (const d of plan.doors) {
    if (d.kind !== 'door' || !plan.rooms[d.from] || !plan.rooms[d.to]) continue;
    const s = d.sides[d.from], B = plan.rooms[d.from].box, half = (s.b - s.a) / 2, x = d.at[0], z = d.at[2];
    const alongX = Math.min(Math.abs(z - B[4]), Math.abs(z - B[5])) < Math.min(Math.abs(x - B[0]), Math.abs(x - B[1]));
    const lift = !!(plan.lifts?.[d.from] || plan.lifts?.[d.to]), open = !!(d.whole || s.whole) || wing(d.from, d.to) || lift, id = rows.get(pair(d.from, d.to)) || null;
    const q = { from: d.from, to: d.to, lift, door: open ? null : id, seg: alongX ? [[x - half, z], [x + half, z]] : [[x, z - half], [x, z + half]] };
    const why = ownDoor(d, plan, byId, specOf);
    if (why) own.set(why, (own.get(why) || 0) + 1);
    for (const k of [d.from, d.to]) ways.set(k, [...(ways.get(k) || []), q]);
  }
  stripped += bareDoorways(plan, new Map(), byId, specOf).length;
  bare.push(...bareDoorways(plan, doors, byId, specOf).map((w) => `${b.name || b.id}: ${w.from} ${w.dir} ${w.to}`));
  // the rooms as the view holds them: a box in tiles, and the openings that join them (a lift car isn't one to stand in)
  const rooms = Object.entries(plan.rooms).filter(([id]) => !plan.lifts?.[id]).map(([id, R]) => ({ key: id, zone: id, gx: 0, gy: 0, box: [m2t(R.box[0]), m2t(R.box[4]), m2t(R.box[1]), m2t(R.box[5]), m2t(R.box[2]), m2t(R.box[3])],
    L: { spec: buildingView({ b, plan }, id, specOf(byId.get(id)), { specOf: (z) => specOf(byId.get(z)) }).spec }, doors: new Set((ways.get(id) || []).map((q) => q.door).filter(Boolean)) }));
  const byKey = new Map(rooms.map((r) => [r.key, r]));
  for (const r of rooms) {
    // what's always drawn whole: two steps out (freelook-view.js interiorHere)
    const one = new Set([r.key, ...joinedKeys(r)]), here = new Set(one);
    for (const k of one) for (const t of joinedKeys(byKey.get(k))) here.add(t);
    const R = plan.rooms[r.key], tune = interiorTuneFor(0, false, '0,0', here);   // the governor at its lowest, and a phone: the fewest whole rooms
    for (const fx of [0.06, 0.35, 0.65, 0.94]) for (const fz of [0.06, 0.35, 0.65, 0.94]) {
      const e = [R.box[0] + (R.box[1] - R.box[0]) * fx, R.box[4] + (R.box[5] - R.box[4]) * fz], eye = [m2t(e[0]), m2t(e[1]), m2t(R.floor + EYE)];
      const seen = [...seenFrom(e, r.key, ways)].filter((q) => q.from !== r.key && q.to !== r.key);   // your own room's are always drawn
      if (!seen.length) continue;
      const whole = new Set(pickInteriors(rooms, eye, tune).filter((p) => p.lod === 0).map((p) => p.room.key));
      const picks = pickDoorRooms(rooms.filter((q) => q !== r && q.doors.size), eye, { here, inside: true });
      for (const q of seen) {
        asked++;
        const p = picks.find((x) => x.room.doors.has(q.door));   // each door is drawn once, by the first room that lists it
        if (p && !p.card) stills++;
        if (!p || !whole.has(p.room.key)) empty.set(`${b.name || b.id}: from ${r.key}, the door ${q.from} to ${q.to} is ${p ? 'in a room not drawn whole' : 'never drawn'}`, true);
      }
    }
  }
}
check(`${empty.size} doorway(s) you can see have no door`, !empty.size, '\n    ' + [...empty.keys()].slice(0, 20).join('\n    '));
check(`${bare.length} doorway(s) have no door (node scripts/content/fit-room-doors.mjs --write fits them)`, !bare.length, '\n    ' + bare.slice(0, 20).join('\n    '));
// that it can fail: a building's doorways with every door row taken away are all bare, and only the ones with a door of their own are let off
check('a doorway with its door row gone is found', stripped > 200, `${stripped} doorways`);
check('the ones let off are the kinds meant', [...own.keys()].every((k) => ['one room', 'a lift', 'a ticket door', 'the void'].includes(k)) && (own.get('a ticket door') || 0) <= 2 && (own.get('the void') || 0) <= 6, JSON.stringify([...own]));
// that it can fail: there are doors in sight past the rooms that get cards, and buildings and sight lines to ask about
check('the walk looked at real buildings', buildings > 20 && asked > 500, `${buildings} buildings, ${asked} doors seen`);

// the picking itself, on a tower of halls: ten rooms on the floors round you are nearer than the end of your own hall
{
  const at = (key, x, z, openings = []) => ({ key, zone: key, gx: 0, gy: 0, box: [x, 0, x + 0.2, 0.2, z, z + 0.16], L: { spec: { openings } } });
  const tower = [...Array.from({ length: 12 }, (_, i) => at('up' + i, (i % 3) * 0.2, 0.2 * (1 + Math.floor(i / 3)))), at('end', 0.85, 0), at('far', 1.5, 0), at('gone', 3, 0), at('shop', 1.8, 0, [{ kind: 'front', dir: 'south' }])];
  const eye = [0.1, 0.1, 0.09], P = pickDoorRooms(tower, eye, { inside: true }), key = (list) => list.map((p) => p.room.key);
  check('the rooms on your own storey come first', key(P)[0] === 'end' && P[0].card);
  check('every room drawn whole has its doors, past the ones with cards', tower.filter((r) => r.key.startsWith('up')).every((r) => key(P).includes(r.key)) && P.filter((p) => p.card).length === DOOR_CARDS.max && P.some((p) => !p.card));
  check('a room out of reach has none', !key(P).includes('gone') && !key(P).includes('shop'));
  check('a room joined to yours has them however far', key(pickDoorRooms(tower, eye, { inside: true, here: new Set(['gone']) }))[0] === 'gone');
  check('from the street, an entry room has them from as far as its street door shows it', key(pickDoorRooms(tower, eye, {})).includes('shop'));
  const whole = pickInteriors(tower, eye, interiorTuneFor(0, false, '0,0')).filter((p) => p.lod === 0);
  check('inside, your own storey is drawn whole before the ones over and under it', whole[0].room.key === 'end', whole.map((p) => p.room.key).join());
}
// and that the view draws them
{
  const fv = readFileSync(new URL('client/game/js/panels/freelook-view.js', ROOT), 'utf8');
  check('the street view picks its doors by it, and draws a room\'s doors standing till its cards are up', /for \(const p of pickDoorRooms\(rooms, /.test(fv) && /if \(!K && \(!job\.card \|\| \(!job\.mine && made\+\+\)\)\) \{ if \(owStillFeed\(/.test(fv) && /lockMod\.m\.stillDoors\(room\.L, locks\)/.test(fv));
}
// and that a street door and the room behind it stay in front of the near plane right up to the step in, whether or not your
// body's drawn. Both are pulled toward the eye, by at most half their distance (gl/interiors.js, windshield.js emitDecoFill).
{
  const fv = readFileSync(new URL('client/game/js/panels/freelook-view.js', ROOT), 'utf8');
  const num = (re) => Number(fv.match(re)?.[1]), seam = num(/DOOR_SEAM_AT = ([\d.]+)/), close = num(/const FP_NEAR_M = ([\d.]+)/) * METRE, reach = num(/const DOOR_EYE = ([\d.]+) \* METRE/) * METRE;
  check('at a street door the near plane comes in', /st\.atDoor \|\|.*\? FP_NEAR_M \* METRE : FOOT_NEAR/.test(fv) && /< DOOR_EYE\) s\.atDoor = true/.test(fv));
  check('the leaves and the room are past the near plane at the step in', close < seam / 2, `near ${close}, they come to ${seam / 2}`);
  check('and past the further one before it comes in', FOOT_NEAR < reach / 2, `near ${FOOT_NEAR}, they come to ${reach / 2}`);
}

if (fails.length) { for (const f of fails) console.error('✗ door-sight: ' + f); process.exit(1); }
console.log(`✓ door-sight: ${asked} doors seen from the rooms of ${buildings} buildings, all drawn (${stills} of them past the rooms with cards)`);
