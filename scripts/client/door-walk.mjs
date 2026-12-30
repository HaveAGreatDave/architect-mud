// DOOR WALK: every street door in the game, walked in at and out of again in the real street view (freelook-view.js),
// with this script as the server. No DB, no GL, no port, no files.
//
//   node scripts/client/door-walk.mjs [i/n] [--only <zone or name>] [--v]
//
// The other door gates look at a door's numbers (scripts/shapes/street-doors.mjs) or its lock (plugins/roomstage). This
// one holds W and presses F. It exists because on 2026-12-25 nine of the 53 doors couldn't be walked in at or out of,
// with every other gate green: a porch post in front of one, a step too tall to climb at two, a door that hung in the
// air, one 14 m wide that only opened at its middle, and one that put you out by the other door.
//
// Three runs a door:
//   middle          straight at it, with the room behind it not built for the first 1.5 s: the door waits for it
//                   (roomOwed) and the loading cover never comes up
//   from the left   from 2.2 m along the front, aimed at the door, one step back and round if something stops you
//   from the right  the same
// and in each: F opens it, you're stood in its own room, on clear floor, you can walk on in, turn round, F, and be 4 m
// clear of it again, with no jump of the eye, along or up, and no standstill in the doorway.
import { registerHooks } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { installSeatDom, fakeEl, step as frameStep } from './seat-harness.mjs';

// the painter is skipped: the walk is the view's own code, and what it looks like isn't what's asked here
registerHooks({ load(url, ctx, next) {
  const r = next(url, ctx);
  if (!url.endsWith('/panels/windshield.js')) return r;
  const src = String(r.source), at = 'export function paintWindshield(id, view) {';
  if (!src.includes(at)) throw new Error('paintWindshield has moved: door-walk.mjs skips it by its first line');
  return { ...r, source: src.replace(at, at + ' if (globalThis.__noPaint) return;') };
} });
globalThis.__noPaint = true;

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf('--' + k); return i < 0 ? null : argv[i + 1]; };
const [PART, PARTS] = (/^\d+\/\d+$/.test(argv[0] || '') ? argv[0] : '1/1').split('/').map(Number);
const ONLY = opt('only')?.toLowerCase() || null, VERB = argv.includes('--v');
const LAT = 120, LATE = 1500;   // ms: the server's answer, and how late the room is on the first run

await installSeatDom(['freelook-']);
const makeEl = globalThis.document.createElement.bind(globalThis.document), none = () => null, no = () => false;
globalThis.document.createElement = (t) => (String(t).toLowerCase() === 'canvas' ? makeEl(t)
  : Object.assign(fakeEl(String(t).toUpperCase()), { remove() {}, append() {}, prepend() {}, insertBefore() {}, replaceWith() {}, contains: no, closest: none, matches: no, toggleAttribute() {}, removeAttribute() {}, hasAttribute: no }));
// the clock is this script's: a frame is 16.7 ms whatever it took
let T = 1000;
Object.defineProperty(globalThis, 'performance', { value: { now: () => T, mark() {}, measure() {} }, configurable: true, writable: true });
const heard = { keydown: new Set(), keyup: new Set() };
globalThis.window.addEventListener = (t, fn) => heard[t]?.add(fn);
globalThis.window.removeEventListener = (t, fn) => heard[t]?.delete(fn);
console.warn = () => {};

const W = await import('../../client/game/js/panels/windshield.js');
const FL = await import('../../client/game/js/panels/freelook-view.js');
const RL = await import('../../client/shared/room-layout.js');
const BG = await import('../../client/shared/building-graph.js');
const { streetDoorKind, streetDoorLook } = await import('../../client/shared/street-door.js');
const { CLOAKS, campCell } = await import('../../client/shared/cloak.js');
W.RENDER_TUNE.gl = 0; W.RENDER_TUNE.glFloor = 0;
await FL.loadWindshield();

// ── what the server would send, off content/ ─────────────────────────────────
const ROOT = new URL('../../', import.meta.url);
const readDir = (d) => readdirSync(new URL(`content/${d}/`, ROOT)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(`content/${d}/${f}`, ROOT), 'utf8')));
const zones = new Map(readDir('zones').map((z) => [z.id, z])), maps = readDir('maps'), items = new Map(readDir('items').map((i) => [i.id, i]));
const rows = new Map(); for (const r of readDir('furniture')) if (r.zone_id) (rows.get(r.zone_id) || rows.set(r.zone_id, []).get(r.zone_id)).push(r);
const world = JSON.parse(readFileSync(new URL('client/game/flightsim-world.json', ROOT), 'utf8'));
const specOf = (id) => { const z = zones.get(id); return z ? BG.zoneSpecOf(zones, z) : null; };
const itemOf = (x) => (x.flags?.item_id ? items.get(x.flags.item_id) || null : null), mapRow = new Map(maps.map((m) => [m.id, m]));
const targets = (z, dir) => [z?.exits?.[dir]].flat().filter((q) => typeof q === 'string');
const BEAR = { north: 0, east: 90, south: 180, west: 270 }, V = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }, M = 0.09 / 1.6;
// plugins/roomstage streetDoorOf and frameOf
const facadeOf = (roomId) => {
  const z = zones.get(roomId), own = mapRow.get(z?.map_id)?.parent_zone_id, out = Object.values(z?.exits || {}).flat();
  return (own && out.includes(own) ? [own, ...out.filter((x) => x !== own)] : out).find((id) => zones.get(id)?.map_id === 'map_world') || null;
};
const doors = [];
for (const bld of new Set(BG.walkPlans({ zones, maps, specOf: (z) => BG.zoneSpecOf(zones, z) }).values())) {
  const entry = bld.b.entry, f = zones.get(facadeOf(entry)), edge = String(f?.flags?.entrance || '').toLowerCase();
  if (!f || !V[edge] || !Number.isFinite(f.grid_x)) continue;
  const o = (BG.buildingView(bld, entry, specOf(entry), { specOf }).spec.openings || []).find((x) => x.kind === 'front' && x.to === f.id);
  if (!o) continue;
  const sd = zones.get(entry)?.flags?.room?.street_door, look = streetDoorLook(sd);
  doors.push({ bld, entry, fid: f.id, name: bld.b.name, row: { gx: f.grid_x, gy: f.grid_y, edge, w: +Math.abs(o.b - o.a).toFixed(2), kind: sd ? streetDoorKind(sd) : o.slide ? (o.swing ? 'swing' : 'sliding') : 'hololock', slide: !!o.slide, ...(o.swing ? { swing: true } : {}), ...(look ? { look } : {}), place: { name: f.name } } });
}
// the entry room alone: the walk never goes past it
function interiorOf(D) {
  const { bld, entry } = D, spec = BG.buildingView(bld, entry, specOf(entry), { specOf }).spec, R = bld.plan.rooms[entry], e = BG.placeFrom(bld.plan, entry, entry);
  const pieces = [...RL.layRows(rows.get(entry) || [], spec, { finish: spec.finish, itemOf }).pieces], along = Number(zones.get(entry)?.flags?.room?.street_door?.along) || 0;
  return { tile: { x: D.row.gx, y: D.row.gy }, rooms: [{ zone: entry, spec, pieces, frame: { entry: e.at, front: R.face, side: BEAR[D.row.edge], floor: R.floor, face: R.face, door: BG.streetDoorAt(bld.plan, entry), ...(along ? { along } : {}) } }] };
}
const RAD = 18, bare = { kind: 'air' };
// a camp under a cloak is on no map, the baked one included: its tiles are off the cloak's own table
for (const c of CLOAKS) for (const t of c.tiles) world.cells[t[0] + ',' + t[1]] ||= campCell(t);
const windowAt = (gx, gy) => Array.from({ length: 2 * RAD + 1 }, (_, j) => Array.from({ length: 2 * RAD + 1 }, (_, i) => world.cells[(gx + i - RAD) + ',' + (gy + j - RAD)] || bare));
const doorsNear = (gx, gy) => doors.filter((d) => Math.abs(d.row.gx - gx) <= RAD && Math.abs(d.row.gy - gy) <= RAD).map((d) => ({ ...d.row }));

// ── the server ───────────────────────────────────────────────────────────────
const sky = { hour: 12, weather: 'clear', wind: 4, moon: 0.5, field: null }, mount = fakeEl();
let inbox = [], srv = null, log = [], shown = null;
const send = (fn, d = LAT) => inbox.push({ t: T + d, fn });
const openAt = (D, first) => { const E = V[D.row.edge], gx = D.row.gx + E[0], gy = D.row.gy + E[1];
  FL.openFreelook({ mount, gx, gy, map: windowAt(gx, gy), sky, doors: doorsNear(gx, gy), interiors: first ? [interiorOf(D)] : undefined, onMove, onExit() {}, onRecenter() {},
    stand: { foot: true, x: -E[0] * 0.36, y: -E[1] * 0.36, yaw: BEAR[D.row.edge], leash: 0, label: 'S', step: { gx, gy } } }); };
function onMove(line) {
  log.push(line);
  const D = srv.D, m = /^footstep (-?\d+) (-?\d+)$/.exec(line);
  if (m) {
    const gx = +m[1], gy = +m[2];
    if (gx === D.row.gx && gy === D.row.gy && !srv.zone) {
      srv.zone = D.entry;
      send(() => { if (!FL.freelookInside?.()) FL.parkFreelook(); });
      send(() => { const was = shown; shown = { zone: D.entry, car: false }; FL.freelookTakeRoom({ type: 'room_view', zone: D.entry, via: D.fid, pieces: [], locks: [], people: [] }, was); }, LAT + 5);
    } else if (!srv.zone) send(() => FL.freelookStep({ gx, gy, here: [] }));
    return;
  }
  if (!BEAR.hasOwnProperty(line) || !srv.zone) return;
  if (!targets(zones.get(srv.zone), line).some((t) => zones.get(t)?.map_id === 'map_world')) return;
  const E = V[D.row.edge]; srv.zone = null;
  send(() => openAt(D, false));
  send(() => FL.freelookStep({ gx: D.row.gx + E[0], gy: D.row.gy + E[1], here: [], moved: true, zone: 'street' }), LAT + 1);
}

// ── the walker ───────────────────────────────────────────────────────────────
const st = () => globalThis.window.__freeLook();
const eye = () => { const s = st(), v = s.freeCam.view(); return [s.gx + v.x, s.gy + v.y, v.z]; };
const key = (k, down = true) => { const e = { key: k, code: 'Key' + k.toUpperCase(), type: down ? 'keydown' : 'keyup', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, target: null, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }; for (const fn of [...heard[e.type]]) fn(e); };
const yawTo = (a, b) => Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI, gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / M;
let jump = 0, lift = 0, prev = null, still = 0;
const reset = () => { jump = 0; lift = 0; prev = null; still = 0; log = []; };
function tick() {
  T += 1000 / 60;
  const due = inbox.filter((q) => q.t <= T).sort((a, b) => a.t - b.t); inbox = inbox.filter((q) => q.t > T);
  for (const q of due) q.fn();
  frameStep(T);
  const e = eye();
  if (prev) { const j = gap(e, prev); jump = Math.max(jump, j); lift = Math.max(lift, Math.abs(e[2] - prev[2]) / M); still = j < 0.004 ? still + 1 : 0; }
  return (prev = e);
}
const place = (p, yaw) => { const s = st(), v = s.freeCam.view(); s.freeCam.rebase(p[0] - (s.gx + v.x), p[1] - (s.gy + v.y)); s.freeCam.aimAt(yaw, 0); prev = null; };
// a point of a room's floor in the world, and a world point in the room's own metres
const toWorld = (r, u, v) => { const w = r.L.world(u, v, 0), m = r.M; return [r.gx + m[0] * w[0] + m[4] * w[1] + m[8] * w[2] + m[12], r.gy + m[1] * w[0] + m[5] * w[1] + m[9] * w[2] + m[13]]; };
const toRoom = (r, p) => { const o = toWorld(r, 0, 0), a = toWorld(r, 1, 0), b = toWorld(r, 0, 1), dx = p[0] - o[0], dy = p[1] - o[1], ax = a[0] - o[0], ay = a[1] - o[1], bx = b[0] - o[0], by = b[1] - o[1], det = ax * by - ay * bx; return [(dx * by - dy * bx) / det, (ax * dy - ay * dx) / det]; };
// a footbridge's lift standing in the way: walk into its car and it takes you up, which is no fault of the door's
const liftBy = (at, a) => { const s = st(); for (let k = 0; k <= 32; k++) { const q = at(a * k / 32, 3.2 * M * k / 32); for (const [i, j] of [[0, 0], [0.016, 0], [-0.016, 0], [0, 0.016], [0, -0.016]]) if (W.streetKitDeckAt(s.map, s.gx, s.gy, q[0] + i, q[1] + j, 0, T, true)?.lift != null) return true; } return false; };

function walk(D, bad) {
  const { row, entry } = D, E = V[row.edge], k0 = row.gx + ',' + row.gy;
  if (st()) FL.closeFreelook();
  inbox = []; srv = { D, zone: null }; shown = null;
  openAt(D, true);
  for (let i = 0; i < 4; i++) tick();
  const mine = () => st().foot.doors.find((q) => q.gx === row.gx && q.gy === row.gy), g = mine()?.g;
  if (!g) { bad('no doorway measured'); return; }
  const at = (across, off) => [row.gx + E[0] * (g.plane + off) + E[1] * ((g.cx || 0) + across), row.gy + E[1] * (g.plane + off) - E[0] * ((g.cx || 0) + across)];
  const outOf = (e) => ((e[0] - row.gx) * E[0] + (e[1] - row.gy) * E[1] - g.plane) / M, acrossOf = (e) => ((e[0] - row.gx) * E[1] - (e[1] - row.gy) * E[0] - (g.cx || 0)) / M;
  const held = () => mine().hold > T || st().foot.bays?.get(k0)?.hold > T, where = () => `${outOf(eye()).toFixed(2)} m out, ${acrossOf(eye()).toFixed(2)} across`;
  for (const [name, across, late] of [['middle', 0, LATE], ['from the left', -2.2 * M, 0], ['from the right', 2.2 * M, 0]]) {
    const say = (m) => bad(`${name}: ${m}`), s = st(), f = s.foot;
    if (across && !g.bay && liftBy(at, across)) continue;
    // ── in ──
    s.inside = null; srv.zone = null; inbox = [];
    Object.assign(f, { pending: null, walkIn: null, outOf: null, sent: null, tile: { gx: row.gx + E[0], gy: row.gy + E[1] }, server: { gx: row.gx + E[0], gy: row.gy + E[1] } });
    for (const q of f.doors) { q.hold = 0; q.open = 0; q.owed = 0; } for (const b of f.bays?.values() || []) { b.hold = 0; b.open = 0; }
    const room = s.interiors.find((q) => q.zone === entry), until = T + late;
    if (room) room.meshReady = () => T >= until;
    const from = at(across, g.bay ? 0.25 : 3.2 * M); place(from, across ? yawTo(from, at(0, 0)) : BEAR[row.edge] + 180);
    for (let i = 0; i < 3; i++) tick();
    reset(); key('w');
    let took = false, opened = false, sent = false, stood = 0, side = 0, tF = 0, inside = false;
    const t0 = T;
    while (T - t0 < 9000 && !inside) {
      const e = tick(), n = st(), d = mine();
      if (!n.inside && !n.foot.pending && T - tF > 700 && !held()) { tF = T; key('f'); key('f', false); took ||= held(); }
      opened ||= took && (d.open || 0) >= 0.97;
      if (!sent && log.includes(`footstep ${row.gx} ${row.gy}`)) { sent = true; if (!n.foot.walkIn) say('the loading cover came up'); }
      if (sent) stood = Math.max(stood, still);
      // something stops you with the door open: a person takes a step back and round it
      if (across && opened && !sent && still > 20 && !side) { side = T; n.freeCam.aimAt(yawTo(e, at(acrossOf(e) * 1.6 * M, (outOf(e) + 1.5) * M)), 0); }
      if (side > 0 && T - side > 800) n.freeCam.aimAt(yawTo(e, T - side < 1900 ? at(0, 3.6 * M) : at(0, 0)), 0);
      if (side > 0 && T - side >= 1900) side = -1;
      inside = !!n.inside && !n.inside.glide;
    }
    if (!took) say(`F never took the door (stood ${where()})`);
    else if (!sent) say(`the door opened and you never went in (stood ${where()})`);
    else if (!inside) say(`went in and was never stood in the room (${log.slice(-3).join(' | ')})`);
    if (jump > 0.25) say(`the eye jumped ${jump.toFixed(2)} m going in`);
    if (lift > 0.12) say(`the eye jumped ${lift.toFixed(2)} m up or down going in`);
    if (stood > 15) say(`stood still ${Math.round(stood * 16.7)} ms in the doorway`);
    if (!inside) { key('w', false); continue; }
    if (st().inside.zone !== entry) say('stood in ' + st().inside.zone);
    // ── on in ──
    const a = eye(); reset();
    for (let i = 0; i < 60; i++) tick();
    if (!st().inside) { say('put out again walking on in'); key('w', false); continue; }
    const uv = toRoom(st().inside.room, eye()), on = gap(a, eye());
    if (!RL.roomFree(st().inside.room.L, uv[0], uv[1])) say(`stood in something at ${uv.map((q) => q.toFixed(2))}`);
    if (on < 0.6) say(`walked on in only ${on.toFixed(2)} m`);
    // ── out: turn round, back to just inside the door, F, and 4 m clear ──
    const L = st().inside.room.L, o = L.spec.openings.find((q) => q.kind === 'front' && q.to === D.fid), P = toWorld(st().inside.room, ...RL.openingInside(L, o).at), aim = at(0, 0.6 * M);
    let atDoor = false, out = false, clear = false; const t1 = T; tF = 0; stood = 0;
    while (T - t1 < 12000 && !clear) {
      const n = st(), e = eye();
      if (n.inside) { atDoor ||= gap(e, P) < 0.5; n.freeCam.aimAt(yawTo(e, atDoor ? aim : P), 0); } else n.freeCam.aimAt(BEAR[row.edge], 0);
      const e2 = tick();
      if (st().inside && T - tF > 700 && !held()) { tF = T; key('f'); key('f', false); }
      if (!out && !st().inside) { out = true; still = 0; }
      if (out) stood = Math.max(stood, still);
      clear = out && outOf(e2) > 4;
    }
    key('w', false);
    if (!out) say(`never got back out (stood ${where()})`);
    else if (!clear) say(`out of the door and never clear of it (stood ${where()}, ${st().inside ? 'back inside' : 'outside'})`);
    if (jump > 0.25) say(`the eye jumped ${jump.toFixed(2)} m going out`);
    if (lift > 0.12) say(`the eye jumped ${lift.toFixed(2)} m up or down going out`);
    if (stood > 15) say(`stood still ${Math.round(stood * 16.7)} ms on the way out`);
  }
}

const mine = doors.filter((d) => !ONLY || d.entry.includes(ONLY) || d.name.toLowerCase().includes(ONLY)).filter((_, i) => i % PARTS === PART - 1), fails = [];
for (const D of mine) {
  const n = fails.length;
  try { walk(D, (m) => fails.push(`${D.name} (${D.entry}): ${m}`)); } catch (e) { fails.push(`${D.name} (${D.entry}): threw ${e.stack.split('\n').slice(0, 3).join(' ')}`); }
  if (VERB) console.log(`${fails.length > n ? '✗' : '✓'} ${D.name} (${D.entry})`);
}
if (doors.length < 40) fails.push(`only ${doors.length} street doors found in content/: the list this walks has gone wrong`);
if (fails.length) { console.log(`✗ door-walk ${PART}/${PARTS}:\n  ` + fails.join('\n  ')); process.exit(1); }
console.log(`✓ door-walk ${PART}/${PARTS}: ${mine.length} of ${doors.length} street doors walked in at and out of, three ways each`);
process.exit(0);
