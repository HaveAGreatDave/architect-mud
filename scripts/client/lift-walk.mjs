// LIFT WALK: every lift in the game, called, waited for, ridden and got out of in the real street view
// (freelook-view.js), with this script as the server. No DB, no GL, no port, no files.
//
//   node scripts/client/lift-walk.mjs [--only <zone or name>] [--v]
//
// A lift is one car shared by its whole building (plugins/elevator car.js), so its doors are open because it's there and
// not because you walked up to them, and it comes because somebody pressed the button. What that asks of the view:
//   wait      from across the landing with the car upstairs and W down: you stop at shut doors, press nothing and never
//             send the step, however long you lean on them
//   button    the card offers the call, facing the doors or the button, and not with your back to them. F presses it
//             once, its ring lights at once and stays lit while the car's on its way, with the doors still shut
//   board     the car comes, the doors open, the light goes out and W takes you in
//   ride      the doors are shut on you till it stops, and it lets you out on the floor it stopped at
//   missed    the car goes as you step in (`elevator_wait`): you're put back on the landing
//   folk      somebody in the car, seen from the landing, stands where the car has them and is there till its doors
//             have shut; somebody walking in is on one side of the doors at a time, and never jumps
import { registerHooks } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { installSeatDom, fakeEl, step as frameStep } from './seat-harness.mjs';

// the painter is skipped: the walk is the view's own code, and what it looks like isn't what's asked here
registerHooks({ load(url, ctx, next) {
  const r = next(url, ctx);
  if (!url.endsWith('/panels/windshield.js')) return r;
  const src = String(r.source), at = 'export function paintWindshield(id, view) {';
  if (!src.includes(at)) throw new Error('paintWindshield has moved: lift-walk.mjs skips it by its first line');
  return { ...r, source: src.replace(at, at + ' if (globalThis.__noPaint) return;') };
} });
globalThis.__noPaint = true;

const argv = process.argv.slice(2), ONLY = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].toLowerCase() : null, VERB = argv.includes('--v');
const LAT = 120, COMES = 1500, RIDE = 2000;   // ms: the server's answer, how long the car takes to come, and a ride

await installSeatDom(['freelook-']);
const makeEl = globalThis.document.createElement.bind(globalThis.document), none = () => null, no = () => false;
globalThis.document.createElement = (t) => (String(t).toLowerCase() === 'canvas' ? makeEl(t)
  : Object.assign(fakeEl(String(t).toUpperCase()), { remove() {}, append() {}, prepend() {}, insertBefore() {}, replaceWith() {}, contains: no, closest: none, matches: no, toggleAttribute() {}, removeAttribute() {}, hasAttribute: no }));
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
const OP = await import('../../client/game/js/panels/oneworld-people.js');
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
const BEAR = { north: 0, east: 90, south: 180, west: 270 }, V = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }, M = 0.09 / 1.6;
const facadeOf = (roomId) => {
  const z = zones.get(roomId), own = mapRow.get(z?.map_id)?.parent_zone_id, out = Object.values(z?.exits || {}).flat();
  return (own && out.includes(own) ? [own, ...out.filter((x) => x !== own)] : out).find((id) => zones.get(id)?.map_id === 'map_world') || null;
};
// one room, or a car's copy at `stop`, as plugins/roomstage buildingRoomsNear sends it
function roomOf(bld, tile, id, stop = null, up = null) {
  const spec = BG.buildingView(bld, id, specOf(id), { specOf, parked: up ? stop : null }).spec, R = bld.plan.rooms[id], e = BG.placeFrom(bld.plan, id, bld.b.entry);
  const along = Number(zones.get(bld.b.entry)?.flags?.room?.street_door?.along) || 0;
  const floors = stop ? [{ n: 1, label: 'Lobby' }, ...(zones.get(id).flags.elevator_floors || []).map(({ n, label }) => ({ n, label }))] : null;
  return { zone: id, ...(stop ? { key: id + '@' + stop, stop, lift: { floors, at: 1, parked: up ? stop : null } } : {}), spec, pieces: [...RL.layRows(rows.get(id) || [], spec, { finish: spec.finish, itemOf }).pieces],
    frame: { entry: e.at, front: bld.plan.rooms[bld.b.entry].face, side: BEAR[tile.flags.entrance.toLowerCase()], floor: up ? up.y : R.floor, face: R.face, door: BG.streetDoorAt(bld.plan, bld.b.entry), ...(along ? { along } : {}) } };
}
const RAD = 18, bare = { kind: 'air' };
const windowAt = (gx, gy) => Array.from({ length: 2 * RAD + 1 }, (_, j) => Array.from({ length: 2 * RAD + 1 }, (_, i) => world.cells[(gx + i - RAD) + ',' + (gy + j - RAD)] || bare));

// ── the server: one car, a landing at each end of its shaft ──────────────────
const sky = { hour: 12, weather: 'clear', wind: 4, moon: 0.5, field: null }, mount = fakeEl();
let inbox = [], srv = null, log = [];
const send = (fn, d = LAT) => inbox.push({ t: T + d, fn });
const news = () => FL.freelookLift({ type: 'lift_state', car: srv.car, ts: T, lit: srv.lit ? [srv.lit] : [], ...srv.state });
const goes = (to, ms) => { srv.state = { at: srv.state.at, zone: srv.state.zone, open: false, to: to.n, toZone: to.zone, ms, t: 0 }; news(); inbox.push({ t: T + ms, fn: () => { srv.state = { at: to.n, zone: to.zone, open: true }; srv.lit = null; news(); srv.then?.(); srv.then = null; } }); };
const view = (zone, extra = {}) => FL.freelookTakeRoom({ type: 'room_view', zone, pieces: [], locks: [], people: [], ...(zone === srv.car ? { lift: { floors: srv.floors, at: srv.state.at, parked: srv.state.zone === srv.ground ? null : srv.state.zone } } : {}), ...extra }, { zone: srv.zone, car: srv.zone === srv.car });
function onMove(line) {
  log.push(line);
  if (line === 'call lift') { if (srv.state.to == null && !srv.state.open && srv.comes) { srv.comes = false; const here = srv.stops.find((s) => s.zone === srv.zone); send(() => { srv.lit = srv.zone; goes(here, COMES); }); } return; }
  const to = [zones.get(srv.zone)?.exits?.[line]].flat().find((q) => q === srv.car || srv.zone === srv.car);
  if (!to) return;
  if (srv.zone === srv.car) { srv.was = srv.zone; const z = srv.state.zone; send(() => { view(z); srv.zone = z; }); return; }
  if (srv.miss) { srv.miss = false; srv.state = { ...srv.state, open: false }; send(() => { news(); FL.freelookLiftWait({ type: 'elevator_wait', car: srv.car, zone: srv.zone }); }); return; }
  if (srv.state.open && srv.state.zone === srv.zone) send(() => { view(srv.car); srv.zone = srv.car; });
}

// ── the walker ───────────────────────────────────────────────────────────────
const st = () => globalThis.window.__freeLook();
const eye = () => { const s = st(), v = s.freeCam.view(); return [s.gx + v.x, s.gy + v.y]; };
const key = (k, down = true) => { const e = { key: k, code: 'Key' + k.toUpperCase(), type: down ? 'keydown' : 'keyup', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, target: null, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }; for (const fn of [...heard[e.type]]) fn(e); };
const yawTo = (a, b) => Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI, gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / M;
let jump = 0, prev = null;
function tick() {
  T += 1000 / 60;
  const due = inbox.filter((q) => q.t <= T).sort((a, b) => a.t - b.t); inbox = inbox.filter((q) => q.t > T);
  for (const q of due) q.fn();
  frameStep(T);
  const e = eye();
  if (prev) jump = Math.max(jump, gap(e, prev));
  prev = e;
}
const until = (fn, ms) => { const t0 = T; while (T - t0 < ms) { tick(); if (fn()) return true; } return false; };
const place = (p, yaw) => { const s = st(), v = s.freeCam.view(); s.freeCam.rebase(p[0] - (s.gx + v.x), p[1] - (s.gy + v.y)); s.freeCam.aimAt(yaw, 0); prev = null; };
const toWorld = (r, u, v) => { const w = r.L.world(u, v, 0), m = r.M; return [r.gx + m[0] * w[0] + m[4] * w[1] + m[8] * w[2] + m[12], r.gy + m[1] * w[0] + m[5] * w[1] + m[9] * w[2] + m[13]]; };
// `d` metres into the room from the middle of an opening
const inFrom = (L, o, d) => { const c = (o.a + o.b) / 2; return o.wall === 'front' ? [c, d] : o.wall === 'back' ? [c, L.d - d] : o.wall === 'left' ? [d - L.w / 2, c] : [L.w / 2 - d, c]; };

function walk(bld, carId, bad) {
  const tile = zones.get(facadeOf(bld.b.entry)), E = V[tile.flags.entrance.toLowerCase()], lift = bld.plan.lifts[carId], floors = zones.get(carId).flags.elevator_floors;
  const all = [...(lift.ground ? [{ zone: lift.ground, n: 1, y: null }] : []), ...lift.stops.map((s) => ({ zone: s.zone, n: floors.find((f) => f.zone === s.zone)?.n ?? 1, y: s.y, up: s }))];
  const low = all[0], high = all.at(-1), car = (z) => st().interiors.find((q) => q.zone === carId && q.stop === z), room = (z) => st().interiors.find((q) => q.zone === z && !q.stop);
  if (st()) FL.closeFreelook();
  inbox = []; log = [];
  srv = { car: carId, ground: lift.ground, stops: all, floors: [{ n: 1, label: 'Lobby' }, ...floors.map(({ n, label }) => ({ n, label }))], zone: low.zone, state: { at: high.n, zone: high.zone, open: false }, comes: false, miss: false };
  const gx = tile.grid_x + E[0], gy = tile.grid_y + E[1];
  FL.openFreelook({ mount, gx, gy, map: windowAt(gx, gy), sky, doors: [], onMove, onExit() {}, onRecenter() {}, stand: { foot: true, x: 0, y: 0, yaw: 0, leash: 0, label: 'S', step: { gx, gy } },
    interiors: [{ tile: { x: tile.grid_x, y: tile.grid_y }, rooms: [low, high].flatMap((s) => [roomOf(bld, tile, s.zone), roomOf(bld, tile, carId, s.zone, s.up)]) }] });
  for (let i = 0; i < 4; i++) tick();
  news();
  if (!FL.freelookTakeRoom({ type: 'room_view', zone: low.zone, world: true, pieces: [], locks: [], people: [] }, null)) return bad('the landing was not taken');
  until(() => st().inside && !st().inside.glide, 2000);
  const r = room(low.zone), L = r.L, o = L.spec.openings.find((q) => q.to === carId && q.lift);
  if (!o) return bad('no lift doors on its first landing');
  const far = [3.4, 3, 2.6, 2.2, 1.8, 1.4].find((d) => RL.roomFree(L, ...inFrom(L, o, d)));
  const start = toWorld(r, ...inFrom(L, o, far)), doors = toWorld(r, ...inFrom(L, o, 0)), at = () => st().inside?.room, off = () => gap(eye(), doors).toFixed(2) + ' m off the doors';
  const calls = () => log.filter((q) => q === 'call lift').length, wait = (n) => { for (let i = 0; i < n; i++) tick(); };
  const card = () => st().owCard?.target()?.piece?.liftCall?.to === carId, coming = () => st().owCard?.up() && !st().owCard.target(), ring = () => FL.liftLit(st(), carId);

  // button: what the card offers, and which way you have to be looking
  const plate = RL.liftCallAt(L, o), near = inFrom(L, o, Math.min(far, 1.8)), side = toWorld(r, ...inFrom(L, { wall: o.wall, a: plate.a, b: plate.a }, 0));
  place(toWorld(r, ...near), yawTo(doors, start)); log = []; wait(30);
  if (card()) bad('button: offered with your back to the doors');
  place(toWorld(r, ...near), yawTo(toWorld(r, ...near), doors)); wait(30);
  if (!card()) bad(`button: not offered facing the doors (the card has ${st().owCard?.target()?.piece?.id})`);
  place(toWorld(r, ...near), yawTo(toWorld(r, ...near), side)); wait(30);
  if (!card()) bad(`button: not offered facing the button itself (the card has ${st().owCard?.target()?.piece?.id})`);
  if (ring()) bad('button: lit before anybody pressed it');
  if (Math.abs(plate.a - (o.a + o.b) / 2) - plate.hw < (o.b - o.a) / 2) bad('button: in the doorway');

  // wait
  place(start, yawTo(start, doors)); log = []; jump = 0;
  key('w'); wait(60 * 6);
  if (calls()) bad('wait: walking up to the doors pressed the button');
  if (at() !== r) bad(`wait: walked into a car that isn't there (${at()?.key || 'outside'})`);
  if (log.some((q) => BEAR.hasOwnProperty(q) || q === o.dir)) bad(`wait: sent the step at shut doors (${log.join(' | ')})`);
  if (gap(eye(), doors) > 0.8) bad(`wait: stopped short of the doors, ${off()}`);

  // F, still leaning on them
  if (!card()) bad(`button: not offered up against the doors (the card has ${st().owCard?.target()?.piece?.id})`);
  srv.comes = true;
  key('f'); key('f', false); tick();
  if (calls() !== 1) { key('w', false); return bad(`button: F sent ${calls()} calls`); }
  if (!ring()) bad('button: not lit the moment it was pressed');
  wait(10);
  if (!coming()) bad('button: the card doesn\'t say it\'s on its way');
  key('f'); key('f', false); wait(30);
  if (!ring() || !srv.lit) bad('button: went out before the car came');
  if (srv.state.open || at() !== r) bad('button: the doors opened before the car was there');

  // board
  const got = until(() => at()?.zone === carId, 9000);
  if (!got) { key('w', false); return bad(`board: the car came and W never took you in (stood ${off()}, ${log.slice(-3).join(' | ')})`); }
  if (at() !== car(low.zone)) bad(`board: stood in the car's copy at ${at().stop}`);
  until(() => srv.zone === carId, 1000); for (let i = 0; i < 30; i++) tick();
  key('w', false);
  if (at() !== car(low.zone)) return bad('board: did not stay in the car');
  if (calls() !== 1) bad(`board: the button was pressed ${calls()} times in all`);
  if (srv.state.lit?.length || card()) bad('board: a call button offered in the car');
  if (jump > 0.25) bad(`board: the eye jumped ${jump.toFixed(2)} m`);

  // ride: lean on the doors all the way up, then out of them
  const c1 = car(low.zone), oc = c1.L.spec.openings.find((q) => q.to === low.zone), face = (c, z) => { const q = c.L.spec.openings.find((x) => x.to === z); return [toWorld(c, ...inFrom(c.L, q, 1.1)), toWorld(c, ...inFrom(c.L, q, 0))]; };
  if (!oc) return bad('ride: the car has no doors onto the landing');
  const [p1, q1] = face(c1, low.zone); place(p1, yawTo(p1, q1)); log = [];
  FL.freelookRide({ type: 'elevator_ride', car: carId, from: low.n, to: high.n, zone: high.zone, ms: RIDE });
  srv.then = () => view(carId, { ride: true });
  goes(high, RIDE); key('w');
  until(() => srv.state.to == null, RIDE + 500);
  if (log.some((q) => q === 'out' || BEAR.hasOwnProperty(q))) bad('ride: walked out of a moving car');
  if (!until(() => at() === car(high.zone), 1000)) { key('w', false); return bad(`ride: the car stopped and you were in ${at()?.key || at()?.zone}`); }
  const [p2, q2] = face(car(high.zone), high.zone); place(p2, yawTo(p2, q2));
  if (!until(() => at()?.zone === high.zone, 5000)) bad(`ride: never got out at the top (${log.slice(-3).join(' | ')})`);
  key('w', false); until(() => srv.zone === high.zone, 1000);

  // missed: it goes as you step in, from the landing you're now on
  const r2 = room(high.zone), o2 = r2.L.spec.openings.find((q) => q.to === carId && q.lift);
  if (o2 && at() === r2) {
    const p = toWorld(r2, ...inFrom(r2.L, o2, 1)), d = toWorld(r2, ...inFrom(r2.L, o2, 0));
    place(p, yawTo(p, d)); srv.miss = true; log = [];
    key('w'); const went = until(() => at()?.zone === carId, 5000); key('w', false);
    if (!went) bad('missed: never stepped at the open doors');
    else if (!until(() => at() === r2, 1000)) bad(`missed: left standing in ${at()?.key || at()?.zone} with the car gone`);
    else { for (let i = 0; i < 180; i++) tick(); if (at() !== r2) bad('missed: put back and then moved again'); }
  }

  // folk: from the landing at the top, doors open. (The gate has no close-up layer, so it asks the view who it would draw)
  if (!o2 || at() !== r2) return;
  const cc = car(high.zone), folk = () => FL.owLiftFolk(st(), r2, T), ann = { id: 'ann', name: 'Ann', npc: true, posture: 'standing' };
  srv.state = { at: high.n, zone: high.zone, open: true }; news();
  for (let i = 0; i < 90; i++) tick();
  FL.freelookSeen([carId]);
  const doorIn = inFrom(cc.L, cc.L.spec.openings.find((q) => q.to === high.zone), 1.1), aboard = { ...ann, at: doorIn, face: [0, -1] };
  if (!FL.freelookPeek({ type: 'room_people', zone: carId, people: [aboard] })) bad('folk: the people in the car were not taken');
  const f1 = folk().bodies[0];
  if (!f1) bad('folk: nobody seen in the open car');
  else {
    const is = toWorld(r2, ...f1.at), should = toWorld(cc, ...OP.roomBodies(cc.L, [aboard])[0].at);
    if (gap(is, should) > 0.03) bad(`folk: drawn ${gap(is, should).toFixed(2)} m from where the car has them`);
    const W = r2.L.world(...f1.at, 0), ahead = r2.L.local([W[0] + Math.sin(f1.yaw) * 0.5, W[1], W[2] + Math.cos(f1.yaw) * 0.5]), C = OP.roomBodies(cc.L, [aboard])[0], CW = cc.L.world(...C.at, 0), cAhead = cc.L.local([CW[0] + Math.sin(C.yaw) * 0.5, CW[1], CW[2] + Math.cos(C.yaw) * 0.5]);
    if (gap(toWorld(r2, ahead[0], ahead[1]), toWorld(cc, cAhead[0], cAhead[1])) > 0.05) bad('folk: facing another way than the car has them');
  }
  srv.state = { ...srv.state, open: false }; news(); FL.freelookSeen([]);
  for (let i = 0; i < 20; i++) tick();
  if (!folk().bodies.length) bad('folk: gone from the car before its doors had shut');
  for (let i = 0; i < 90; i++) tick();
  FL.freelookSeen([]);
  if (folk().bodies.length) bad('folk: still in the car with its doors shut');
  // walking in, from beside the doors
  srv.state = { ...srv.state, open: true }; news();
  for (let i = 0; i < 90; i++) tick();
  FL.freelookSeen([carId]); FL.freelookPeek({ type: 'room_people', zone: carId, people: [] });
  const spot = [1.6, 1.3, 1].map((d) => inFrom(r2.L, o2, d)).find((p) => RL.roomFree(r2.L, ...p));
  if (!spot) return;
  FL.freelookPeople({ type: 'room_people', zone: high.zone, people: [{ ...ann, at: spot, face: [0, 1] }] });
  tick();
  FL.freelookPeople({ type: 'room_people', zone: high.zone, people: [], gone: [{ id: 'ann', to: carId }] });
  FL.freelookPeek({ type: 'room_people', zone: carId, people: [aboard], came: [{ id: 'ann', from: high.zone }] });
  let was = null, most = 0, none = 0, two = 0;
  for (let i = 0; i < 300; i++) {
    tick();
    const I = st().inside, F = folk(), all = [...OP.roomBodies(r2.L, I.people, I.you, I.walks, T, I.routes).filter((b) => !F.first.has(b.id)), ...F.bodies].filter((b) => b.id === 'ann');
    if (!all.length) none++; else if (all.length > 1) two++;
    if (all.length) { const p = toWorld(r2, ...all[0].at); if (was) most = Math.max(most, gap(p, was)); was = p; }
  }
  if (two) bad(`folk: in two places at once for ${two} frames, walking in`);
  if (none > 2) bad(`folk: nowhere at all for ${none} frames, walking in`);
  if (most > 0.6) bad(`folk: jumped ${most.toFixed(2)} m walking in`);
  if (was && gap(was, toWorld(cc, ...OP.roomBodies(cc.L, [aboard])[0].at)) > 0.1) bad('folk: never got to their place in the car');
}

const plans = new Set(BG.walkPlans({ zones, maps, specOf: (z) => BG.zoneSpecOf(zones, z) }).values()), cars = [...plans].flatMap((bld) => Object.keys(bld.plan.lifts || {}).map((id) => ({ bld, id })));
const mine = cars.filter(({ bld, id }) => !ONLY || id.includes(ONLY) || bld.b.name.toLowerCase().includes(ONLY)), fails = [];
for (const { bld, id } of mine) {
  const n = fails.length;
  try { walk(bld, id, (m) => fails.push(`${bld.b.name} (${id}): ${m}`)); } catch (e) { fails.push(`${bld.b.name} (${id}): threw ${e.stack.split('\n').slice(0, 3).join(' ')}`); }
  if (VERB) console.log(`${fails.length > n ? '✗' : '✓'} ${bld.b.name} (${id})`);
}
if (cars.length < 6) fails.push(`only ${cars.length} lifts found in content/: the list this walks has gone wrong`);
if (fails.length) { console.log('✗ lift-walk:\n  ' + fails.join('\n  ')); process.exit(1); }
console.log(`✓ lift-walk: ${mine.length} of ${cars.length} lifts called, waited for, ridden and got out of`);
process.exit(0);
