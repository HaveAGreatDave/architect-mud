// street-doors: the door a building with a Stage has in its street doorway (docs/reference/street-doors.md). Four
// checks, no DB, no GL:
//
//   1. Every doorway a model records (windshield.js markDoorway, from windowBay doors, drawEntrance and the arms that
//      draw their own) is a real opening: finite, wider than nothing, a head over its sill, on its own tile.
//   2. Every Stage street door in content/ is a kind client/shared/street-door.js knows, and its doorway resolves on
//      its facade's model (glass/doorway-measure.js): leaves somewhere, a door's width and a person's height. A door
//      fitted to the model's own doorway is the clean case; one that falls back to the room's width is listed.
//   3. Every kind draws (glass/street-doors.js), shut, half open and open, by day and night, with the room drawn
//      through it and without, dark and not: no throw, something on screen, no corner that isn't a number.
//   4. From inside, nothing of a tall door is drawn past the head of the room's own doorway.
//
// `node scripts/shapes/street-doors.mjs [--list]`  (--list prints every Stage door's fit)
import fs from 'node:fs';
import path from 'node:path';
import { loadWindshield, stubCanvas } from './dom-stub.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const LIST = process.argv.includes('--list');
const fails = [];
const fail = (m) => fails.push(m);
const W = await loadWindshield();
const { measureDoorway } = await import('../../client/game/js/panels/glass/doorway-measure.js');
const { drawStreetDoors } = await import('../../client/game/js/panels/glass/street-doors.js');
const { DOOR_KINDS, streetDoorKind, streetDoorLook, doorForType } = await import('../../client/shared/street-door.js');
const fin = (...v) => v.every(Number.isFinite);

// ── 1. every model's recorded doorways ──────────────────────────────────────────────────────────────
let recorded = 0;
for (const { key, m } of W.shapeModelRegistry()) {
  let bays;
  try { bays = W.captureDoorways(m, { fh: 0.4, h: 1, seed: 3, E: [0, 1] }); }
  catch (e) { fail(`${key}: the door capture threw: ${e.message}`); continue; }
  for (const b of bays) {
    recorded++;
    if (!fin(b.lx, b.half, b.wall, b.front, b.sill, b.head)) fail(`${key}: a doorway with a corner that isn't a number ${JSON.stringify(b)}`);
    else if (!(b.half > 0.002) || !(b.head > b.sill)) fail(`${key}: a doorway with no opening (half ${b.half.toFixed(4)}, sill ${b.sill.toFixed(3)}, head ${b.head.toFixed(3)})`);
  }
}
if (!recorded) fail('no model recorded a doorway: markDoorway is not reached from windowBay or drawEntrance');

// ── 2. every Stage street door in content/ ──────────────────────────────────────────────────────────
const zdir = path.join(ROOT, 'content', 'zones'), zones = new Map();
const zone = (id) => {
  if (zones.has(id)) return zones.get(id);
  let z = null; try { z = JSON.parse(fs.readFileSync(path.join(zdir, id + '.json'), 'utf8')); } catch { /* not a file of that name */ }
  zones.set(id, z); return z;
};
const rooms = [];
for (const f of fs.readdirSync(zdir)) {
  if (!f.endsWith('.json')) continue;
  const txt = fs.readFileSync(path.join(zdir, f), 'utf8');
  if (!txt.includes('"street_door"')) continue;
  const z = JSON.parse(txt);
  if (z.flags?.room?.street_door) { rooms.push(z); zones.set(z.id, z); }
}
const facadeOf = new Map();
for (const f of fs.readdirSync(path.join(ROOT, 'content', 'maps'))) {
  if (!f.endsWith('.json')) continue;
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'maps', f), 'utf8'));
  if (m.entry_zone_id && m.parent_zone_id) facadeOf.set(m.entry_zone_id, m.parent_zone_id);
}
const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'client', 'game', 'flightsim-world.json'), 'utf8'));
const EDGE = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
const METRE = 0.09 / 1.6;   // freelook-view.js METRE: FPS_EYE is 1.6 m
const fits = [];
// A door that falls back to the room's width (fit 'room') is drawn on a guessed opening and can float or clip, so it
// fails unless it's listed here with the reason the model can't record its doorway yet. Shrink this list; never grow it.
const ROOM_FIT_OK = {
  // `vtol_park` has no GLASS arm at all (no TYPE_MODEL row, so doorBayAt's modelFor is null): there is no model to
  // record a doorway in. Take these off when the parking deck gets its arm.
  zone_apark_lobby: 'Airport Parking Plaza is a vtol_park, which has no GLASS model yet',
  zone_sdeck_lobby: 'Marrow Street Parking is a vtol_park, which has no GLASS model yet',
  // Added 2026-11-25 when its Stage room landed: the facade draws through the generic shopArm,
  // which records no doorway. Take it off once shopArm calls markDoorway.
  zone_otoole_interior: "Rusty O'Toole's is a shop facade, and shopArm doesn't record its doorway yet",
};
for (const r of rooms) {
  const sd = r.flags.room.street_door, kind = streetDoorKind(sd);
  if (!DOOR_KINDS[kind]) { fail(`${r.id}: street_door kind '${sd.kind}' isn't one of ${Object.keys(DOOR_KINDS).join(', ')}`); continue; }
  if (sd.kind && !DOOR_KINDS[sd.kind]) fail(`${r.id}: street_door kind '${sd.kind}' isn't one of ${Object.keys(DOOR_KINDS).join(', ')}`);
  // up to the world map: the facade is the building map's parent, or the room's own parent
  let f = zone(facadeOf.get(r.id) || r.parent_zone_id || '');
  for (let hop = 0; hop < 4 && f && f.map_id !== 'map_world'; hop++) f = zone(f.parent_zone_id || '');
  if (!f) { fits.push(`${r.id}: no facade on the world map (not a building's entry room)`); continue; }
  const E = EDGE[String(f.flags?.entrance || '').toLowerCase()], cell = world.cells[f.grid_x + ',' + f.grid_y];
  if (!E || !cell) { fits.push(`${r.id}: facade ${f.id} has no entrance or no snapshot cell (npm run snapshot:flight)`); continue; }
  const look = streetDoorLook(sd), cx = look?.cx || 0;
  const bay = W.doorBayAt(f.grid_x, f.grid_y, cell, cx);
  const g = measureDoorway(f.grid_x, f.grid_y, cell, E, Number(sd.w) || 1.2, W.groundObstructionAt, METRE, cx, bay, look?.h || 0);
  const wide = (2 * g.half) / METRE, high = (g.top - g.sill) / METRE;
  fits.push(`${r.id.padEnd(28)} ${kind.padEnd(9)} ${g.fit.padEnd(5)} ${wide.toFixed(2)} m wide, ${high.toFixed(2)} m high, ${g.cx.toFixed(3)} along`);
  if (g.fit === 'room' && !ROOM_FIT_OK[r.id]) fail(`${r.id}: its door falls back to the room's width; record the doorway in its model (markDoorway or a windowBay door)`);
  if (!g.leaves) fail(`${r.id}: its doorway at ${f.grid_x},${f.grid_y} found no wall, so its door is drawn nowhere`);
  else if (!(wide > 0.7 && wide < 8)) fail(`${r.id}: its doorway is ${wide.toFixed(2)} m wide`);
  else if (!(high > 1.6 && high < 9)) fail(`${r.id}: its doorway is ${high.toFixed(2)} m high`);
}
if (!rooms.length) fail('no room in content/ has flags.room.street_door');

// ── 2b. and the buildings whose entry room says nothing about its street door ────────────────────────
// The server gives those a door too (plugins/roomstage streetDoorsNear: 'hololock', or by the room's own opening), so one
// whose doorway finds no wall is a door nobody can see.
const all = new Map();
for (const f of fs.readdirSync(zdir)) if (f.endsWith('.json')) { const z = JSON.parse(fs.readFileSync(path.join(zdir, f), 'utf8')); all.set(z.id, z); }
const maps = fs.readdirSync(path.join(ROOT, 'content', 'maps')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'maps', f), 'utf8')));
const { walkPlans, zoneSpecOf } = await import('../../client/shared/building-graph.js');
for (const b of new Set(walkPlans({ zones: all, maps, specOf: (z) => zoneSpecOf(all, z) }).values())) {
  const e = all.get(b.b.entry), f = all.get(facadeOf.get(e?.id) || '');
  if (!e || e.flags?.room?.street_door || f?.map_id !== 'map_world') continue;
  const E = EDGE[String(f.flags?.entrance || '').toLowerCase()], cell = world.cells[f.grid_x + ',' + f.grid_y];
  if (!E || !cell) { fits.push(`${e.id}: facade ${f.id} has no entrance or no snapshot cell (npm run snapshot:flight)`); continue; }
  if (cell.mark === 'bay') { fits.push(`${e.id}: a depot's shed, whose own roller door is the door (freelook-view.js bayWalk)`); continue; }
  const g = measureDoorway(f.grid_x, f.grid_y, cell, E, 1.2, W.groundObstructionAt, METRE, 0, W.doorBayAt(f.grid_x, f.grid_y, cell, 0), 0);
  fits.push(`${e.id.padEnd(28)} undeclared ${g.fit.padEnd(5)} ${((2 * g.half) / METRE).toFixed(2)} m wide, ${((g.top - g.sill) / METRE).toFixed(2)} m high`);
  if (!g.leaves) fail(`${e.id}: says nothing of its street door, and its doorway at ${f.grid_x},${f.grid_y} found no wall, so the door is drawn nowhere`);
}

// ── 2c. no street door swings (2026-12-28) ──
// whatever a flag names, a kind there's no row for included, and whatever the building's trade
{
  for (const kind of [...Object.keys(DOOR_KINDS), 'plain', undefined]) { const k = streetDoorKind({ kind }); if (DOOR_KINDS[k]?.move === 'hinge') fail(`a street_door of kind '${kind}' is drawn as '${k}', which swings`); }
  for (const bt of new Set(Object.values(world.cells).map((c) => c && c.bt).filter(Boolean))) { const { kind } = doorForType(bt); if (!DOOR_KINDS[kind] || DOOR_KINDS[kind].move === 'hinge') fail(`${bt}'s door is '${kind}', which swings or isn't a kind`); }
}

// ── 3. every kind draws ─────────────────────────────────────────────────────────────────────────────
const ctx = stubCanvas('street-doors').getContext('2d');
let bad = 0, drawn = 0;
const cam = { fx: 0, fy: 0.9, back: 0, sinh: 0, cosh: 1, EH: 0.09, nearMax: 0.02,
  proj: (x, y, z) => { if (!fin(x, y, z)) bad++; drawn++; return { sx: x * 400, sy: -z * 400, f: 1 }; } };
const door = (kind, extra) => ({ x: 0, y: 0, E: [0, 1], plane: 0.46, wall: 0.44, back: 0.459, half: 0.06, sill: 0.002, top: 0.14, cx: 0.05, kind,
  glass: DOOR_KINDS[kind].glass, ...(DOOR_KINDS[kind].glass ? {} : { bars: true }), ...(kind === 'swing' || kind === 'single' ? { swing: true } : {}), ...extra });
for (const kind of Object.keys(DOOR_KINDS)) {
  for (const open of [0, 0.5, 1]) for (const night of [0, 1]) for (const portal of [false, true]) for (const dark of [false, true]) {
    const look = { glass: '#7f97a0', trim: '#5a4430', monogram: 'E', fanlight: true, runner: '#7a1e2a', ...(dark ? { crest: 'solenne' } : {}), ...(dark ? { dark: true } : {}), ...(kind === 'grille' ? { bars: true } : {}) };
    const v = { mapCenter: { x: 0, y: 0 }, streetDoors: [door(kind, { open, look, fit: portal ? 'model' : 'room' })] };
    const before = drawn;
    try { drawStreetDoors(ctx, cam, v, 1000 + open * 500, night, portal ? new Set(['0,0']) : null); }
    catch (e) { fail(`${kind} (open ${open}, night ${night}, portal ${portal}, dark ${dark}) threw: ${e.message}`); continue; }
    if (drawn === before) fail(`${kind} (open ${open}, night ${night}, portal ${portal}, dark ${dark}) drew nothing`);
  }
}
// ...and every style of a place's own (client/shared/door-styles.js), glazed and not, with a fanlight and without
const { DOOR_STYLES, doorLeaves, slid } = await import('../../client/shared/door-styles.js');
for (const style of Object.keys(DOOR_STYLES)) for (const kind of ['hololock', 'glasslock']) for (const open of [0, 0.5, 1]) for (const night of [0, 1]) for (const fan of [false, true]) {
  const v = { mapCenter: { x: 0, y: 0 }, streetDoors: [door(kind, { open, look: { style, ...(fan ? { fanlight: true, trim: '#5a4430' } : {}) }, fit: fan ? 'model' : 'room', locked: !!night })] }, before = drawn;
  try { drawStreetDoors(ctx, cam, v, 1000, night, null); } catch (e) { fail(`${style} ${kind} (open ${open}, night ${night}) threw: ${e.message}`); continue; }
  if (drawn === before) fail(`${style} ${kind} (open ${open}, night ${night}) drew nothing`);
}
// a leaf never leaves its doorway: not past the jambs, the head or the floor, at any width a street door is
for (const style of Object.keys(DOOR_STYLES)) for (const [half, H] of [[0.45, 2.05], [0.6, 2.5], [1.6, 4]]) for (const glass of [false, true]) for (const l of doorLeaves(style, { half, H, glass }) || []) {
  if (Math.hypot(...l.way) !== 1 || !(l.dist > 0)) fail(`${style}: a leaf goes nowhere`);
  for (const p of l.parts) {
    if (!(p.d >= 0 && p.d < 0.04)) fail(`${style}: a part stands ${p.d} m proud, which comes out through the wall`);
    for (const [x, y] of p.poly || [[p.x0, p.y0], [p.x1, p.y1]]) for (const open of [0, 0.5, 1]) { const [X, Y] = slid(l, x, y, open, half, H); if (!(Math.abs(X) <= half + (open ? 0.09 : 0.001) + (p.poly ? 0.09 : 0)) || !(Y >= -1e-6 && Y <= H + 1e-6)) fail(`${style} ${half}x${H}: a leaf's corner is at ${X.toFixed(3)}, ${Y.toFixed(3)} with the door ${open} open`); }
  }
}
if (bad) fail(`the door kinds projected ${bad} corner(s) that aren't numbers`);

// ── 4. a door taller than its room's doorway, from inside ───────────────────────────────────────────
// The leaves fill the opening the model drew, which can be three times the height of the room's. From inside, what's past
// the room's own jambs and head is behind plaster, and the decal pass lets thin bars out through it, so nothing over the
// line of sight past the head may be drawn (street-doors.js sightHead), and with a lower head less of the door is.
{
  const eyeY = 0.25, back = 0.459, headZ = 0.115, slope = (headZ - 0.09) / (back - eyeY);
  let over = 0, seen = 0;
  const inCam = { ...cam, fy: eyeY, proj: (x, y, z) => { seen++; if ((z - 0.09) / (y - eyeY) > slope + 1e-3) over++; return { sx: x * 400, sy: -z * 400, f: 1 }; } };
  for (const kind of Object.keys(DOOR_KINDS)) for (const open of [0, 0.5, 1]) {
    const draw = (extra) => { over = seen = 0; drawStreetDoors(ctx, inCam, { mapCenter: { x: 0, y: 0 }, streetDoors: [door(kind, { open, top: 0.4, w: 2.1, cx: 0, look: { glass: '#7f97a0', trim: '#5a4430' }, ...extra })] }, 1000, 0, new Set(['0,0'])); return [over, seen]; };
    const [bare] = draw({}), [cut, n] = draw({ headZ });
    if (!bare) fail(`${kind} (open ${open}): a 7 m door drew nothing over a 2 m doorway, so this check sees nothing`);
    if (cut) fail(`${kind} (open ${open}): ${cut} corners drawn past the head of the room's own doorway`);
    if (!n) fail(`${kind} (open ${open}): cut to the room's doorway, it drew nothing`);
  }
  const { frontHeadOf } = await import('../../client/game/js/panels/gl/room-mesh.js'), o = { kind: 'front', wall: 'front', a: -1, b: 1 };
  const pane = (kind, a, b) => ({ wall: 'front', kind, a, b, y0: 0.1, y1: 3.4 });
  for (const [what, got, want] of [
    ['a plain door', frontHeadOf({ h: 5.2 }, o), 2.05],
    ['a hotel pair with a fanlight', frontHeadOf({ h: 4 }, { ...o, swing: true }), 2.7],
    ['a door in a glass wall', frontHeadOf({ h: 4, windows: [pane('curtain', -4, 4)] }, o), 3.4],
    ['a door beside a window', frontHeadOf({ h: 4, windows: [pane('sash', 2, 4)] }, o), 2.05],
  ]) if (Math.abs(got - want) > 1e-6) fail(`${what}: its head is ${got} m, not ${want}`);
}

if (LIST) for (const s of fits) console.log('  ' + s);
if (fails.length) {
  console.log(`street-doors: ${fails.length} failure(s)`);
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
}
