// STAIR WALK: somebody going from one floor to the next by the stair, in every building that has one, in the real street
// view (freelook-view.js) with this script as the server. No DB, no GL, no port, no files.
//
//   node scripts/client/stair-walk.mjs [--only <zone or name>] [--all] [--part <i>/<n>] [--save <file>] [--data <file>] [--v]
//
// The figure is drawn on a few flights of each kind and only the walks are followed on the rest; --all draws every one,
// about five seconds a flight. To do that in parts side by side, --save the content once and give each part it with
// --data, or they all read twenty thousand files at once.
//
// The room you're in and the room at the other end of the flight each hear of it, one that they've gone and one that
// they've come (oneworld-people.js noteMoves, syncWalks). What's asked of the two together, in the building's own frame:
//   one       one body, always: never nobody, never two
//   smooth    they never jump, along or up, and never go faster than a walk
//   climb     they're on the flight a stair's time, and end stood where the server put them
//   drawn     the close-up figure (gl/room-people.js) has a sole on the tread or the floor under it all the way, and no
//             planted foot slides
//   footing   you, on every flight, are on that one and go through at its line, never the one under it in a stairwell
//   cross     you walk up it, and down it, with them on it, going your way or the other, and they carry on from the tread they were on
//             as you change rooms
import { registerHooks } from 'node:module';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { installSeatDom, fakeEl, step as frameStep } from './seat-harness.mjs';

registerHooks({ load(url, ctx, next) {
  const r = next(url, ctx);
  if (!url.endsWith('/panels/windshield.js')) return r;
  const src = String(r.source), at = 'export function paintWindshield(id, view) {';
  if (!src.includes(at)) throw new Error('paintWindshield has moved: stair-walk.mjs skips it by its first line');
  return { ...r, source: src.replace(at, at + ' if (globalThis.__noPaint) return;') };
} });
globalThis.__noPaint = true;
const argv = process.argv.slice(2), arg = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null), ONLY = arg('--only')?.toLowerCase() || null, VERB = argv.includes('--v'), TRACE = argv.includes('--trace'), BASE = argv.includes('--base'), stairE = (c) => stairPlan(c.o, c.up).E, PART = arg('--part')?.split('/').map(Number) || null;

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
const { stairPlan, climbFeet } = await import('../../client/game/js/panels/actor-stairs.js');
const { figurePeople } = await import('../../client/game/js/panels/gl/room-people.js');
const t0 = process.hrtime.bigint(), lap = (n) => { if (VERB) console.log(`  [${(Number(process.hrtime.bigint() - t0) / 1e9).toFixed(1)}s] ${n}`); };
const { FIGURE_BONES, figureSole } = await import('../../client/game/js/panels/figure.js');
W.RENDER_TUNE.gl = 0; W.RENDER_TUNE.glFloor = 0;
await FL.loadWindshield();
if (BASE) globalThis.__stairs.on = false;   // (the walk as it is without the climb, for its own numbers)
lap('view loaded');
const B = {}, REST = {}, SOLE = figureSole();
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; REST[n] = p < 0 ? at : at.map((v, k) => v + REST[FIGURE_BONES[p][0]][k]); });

// ── what the server would send, off content/ (lift-walk.mjs) ─────────────────
const ROOT = new URL('../../', import.meta.url);
// (read a few dozen at a time: one after another they were eleven of the gate's seconds)
async function readDir(d) {
  const names = readdirSync(new URL(`content/${d}/`, ROOT)).filter((f) => f.endsWith('.json')), out = new Array(names.length); let i = 0;
  await Promise.all(Array.from({ length: 48 }, async () => { while (i < names.length) { const k = i++; out[k] = JSON.parse(await readFile(new URL(`content/${d}/${names[k]}`, ROOT), 'utf8')); } }));
  return out;
}
const [zoneRows, maps, itemRows, furnRows] = arg('--data') ? JSON.parse(readFileSync(arg('--data'), 'utf8')) : await Promise.all(['zones', 'maps', 'items', 'furniture'].map(readDir));
if (arg('--save')) { writeFileSync(arg('--save'), JSON.stringify([zoneRows, maps, itemRows, furnRows])); console.log('saved'); process.exit(0); }
const zones = new Map(zoneRows.map((z) => [z.id, z])), items = new Map(itemRows.map((i) => [i.id, i])), mapRow = new Map(maps.map((m) => [m.id, m]));
const rows = new Map(); for (const r of furnRows) if (r.zone_id) (rows.get(r.zone_id) || rows.set(r.zone_id, []).get(r.zone_id)).push(r);
const world = JSON.parse(readFileSync(new URL('client/game/flightsim-world.json', ROOT), 'utf8'));
const specOf = (id) => { const z = zones.get(id); return z ? BG.zoneSpecOf(zones, z) : null; };
const itemOf = (x) => (x.flags?.item_id ? items.get(x.flags.item_id) || null : null);
const BEAR = { north: 0, east: 90, south: 180, west: 270 }, V = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }, M = 0.09 / 1.6;
const facadeOf = (roomId) => {
  const z = zones.get(roomId), own = mapRow.get(z?.map_id)?.parent_zone_id, out = Object.values(z?.exits || {}).flat();
  return (own && out.includes(own) ? [own, ...out.filter((x) => x !== own)] : out).find((id) => zones.get(id)?.map_id === 'map_world') || null;
};
function roomOf(bld, tile, id) {
  const spec = BG.buildingView(bld, id, specOf(id), { specOf, parked: null }).spec, R = bld.plan.rooms[id], e = BG.placeFrom(bld.plan, id, bld.b.entry), along = Number(zones.get(bld.b.entry)?.flags?.room?.street_door?.along) || 0;
  return { zone: id, spec, pieces: [...RL.layRows(rows.get(id) || [], spec, { finish: spec.finish, itemOf }).pieces],
    frame: { entry: e.at, front: bld.plan.rooms[bld.b.entry].face, side: BEAR[tile.flags.entrance.toLowerCase()], floor: R.floor, face: R.face, door: BG.streetDoorAt(bld.plan, bld.b.entry), ...(along ? { along } : {}) } };
}
const RAD = 18, bare = { kind: 'air' };
const windowAt = (gx, gy) => Array.from({ length: 2 * RAD + 1 }, (_, j) => Array.from({ length: 2 * RAD + 1 }, (_, i) => world.cells[(gx + i - RAD) + ',' + (gy + j - RAD)] || bare));
const sky = { hour: 12, weather: 'clear', wind: 4, moon: 0.5, field: null }, mount = fakeEl();
let log = [], onMove = () => {};

const st = () => globalThis.window.__freeLook();
const key = (k, down = true) => { const e = { key: k, code: 'Key' + k.toUpperCase(), type: down ? 'keydown' : 'keyup', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, target: null, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }; for (const fn of [...heard[e.type]]) fn(e); };
const tick = () => { T += 1000 / 60; frameStep(T); };
// a point of a room in the building's metres: east, south and up
const inB = (r, p) => { const m = r.M; return [(r.gx + m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / M, (r.gy + m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / M, (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]) / M]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// somewhere to stand in a room, a few metres of floor from the flight
function spotIn(L, o) {
  const from = RL.openingInside(L, o).at; let best = null;
  for (let u = -L.w / 2 + 0.35; u < L.w / 2 - 0.3; u += 0.25) for (let v = 0.35; v < L.d - 0.3; v += 0.25) {
    const d = Math.hypot(u - from[0], v - from[1]);
    if (d < 0.4 || d > 4 || !RL.roomFree(L, u, v) || L.baseAt(u, v) !== 0) continue;
    const p = RL.roomPath(L, from, [u, v]);
    if (p && (!best || Math.abs(RL.pathLength(p) - 2.4) < best[0])) best = [Math.abs(RL.pathLength(p) - 2.4), [u, v]];
  }
  return best?.[1] || null;
}
const ann = { id: 'ann', name: 'Ann', npc: true, posture: 'standing', sex: 'female' };
// everybody the two rooms have her as, this frame: where her feet are in the building, and the body
function where(a, b) {
  const s = st(), I = s.inside, out = [];
  FL.owStairSync(s, T);
  for (const r of [a, b]) {
    const own = I.zone === r.zone, P = own ? I : s.peek?.get(r.zone);
    if (!P) continue;
    for (const q of OP.roomBodies(r.L, P.people, own ? I.you : null, P.walks, T, own ? I.routes : null)) if (q.id === 'ann') out.push({ r, q, p: inB(r, r.L.world(q.at[0], q.at[1], q.ground ?? (r.L.baseAt(q.at[0], q.at[1]) || 0) + (q.lift || 0))) });
  }
  return out;
}
// the same, but as the view draws them (freelook-view.js owPeople and peekCrowd): the room you're in, and every room you
// can see into, that one included if it's still held as one
function drawnNow(a, b) {
  const s = st(), I = s.inside, out = [];
  FL.owStairSync(s, T);
  const add = (r, people, you, walks, routes) => { for (const q of OP.roomBodies(r.L, people, you, walks, T, routes)) if (q.id === 'ann') out.push({ r, q, p: inB(r, r.L.world(q.at[0], q.at[1], q.ground ?? (r.L.baseAt(q.at[0], q.at[1]) || 0) + (q.lift || 0))) }); };
  for (const r of [a, b]) { if (I.zone === r.zone) add(r, I.people, I.you, I.walks, I.routes); const P = s.peek?.get(r.zone); if (P && s.seenZones?.has(r.zone)) add(r, P.people, null, P.walks, null); }
  return out;
}
const toTiles = (r, uv) => inB(r, r.L.world(uv[0], uv[1], 0)).map((v) => v * M);
const stand = (at) => ({ ...ann, at, face: [0, 1] });

function walk(bld, lowZ, highZ, bad, draw) {
  const tile = zones.get(facadeOf(bld.b.entry)), E = V[tile.flags.entrance.toLowerCase()], gx = tile.grid_x + E[0], gy = tile.grid_y + E[1];
  if (st()) FL.closeFreelook();
  log = []; onMove = (l) => log.push(l);
  FL.openFreelook({ mount, gx, gy, map: windowAt(gx, gy), sky, doors: [], onMove: (l) => onMove(l), onExit() {}, onRecenter() {}, stand: { foot: true, x: 0, y: 0, yaw: 0, leash: 0, label: 'S', step: { gx, gy } },
    interiors: [{ tile: { x: tile.grid_x, y: tile.grid_y }, rooms: [roomOf(bld, tile, lowZ), roomOf(bld, tile, highZ)] }] });
  for (let i = 0; i < 4; i++) tick();
  const room = (z) => st().interiors.find((q) => q.zone === z), low = room(lowZ), high = room(highZ);
  if (!low?.L || !high?.L) return bad('the two rooms were not both stood up');
  const oL = low.L.spec.openings.find((q) => q.kind === 'stair' && q.to === highZ), oH = high.L.spec.openings.find((q) => q.kind === 'stair' && q.to === lowZ);
  if (!oL || !oH) return bad('the flight is not in both rooms');
  const sL = spotIn(low.L, oL), sH = spotIn(high.L, oH);
  if (!sL || !sH) return bad(`nowhere to stand near the flight ${sL ? 'upstairs' : 'downstairs'}`);
  const view = (zone, people) => FL.freelookTakeRoom({ type: 'room_view', zone, world: true, pieces: [], locks: [], people }, null);

  // you're in `own`, she goes `from` -> `to`; `late` is how long after the first message the second one comes
  const go = (own, from, to, late, tag) => {
    const [a, b, sa, sb] = from === low ? [low, high, sL, sH] : [high, low, sH, sL], other = own === from ? to : from, OK = OP.roomBodies;
    if (!view(own.zone, own === from ? [stand(sa)] : [])) return bad(`${tag}: the room was not taken`);
    for (let i = 0; i < 90 && st().inside?.glide; i++) tick();
    FL.freelookSeen([other.zone]);
    FL.freelookPeek({ type: 'room_people', zone: other.zone, people: own === from ? [] : [stand(sa)] });
    if (st().peek?.get(other.zone)) st().peek.get(other.zone).walks.clear();
    st().inside.walks?.clear();
    const gone = { type: 'room_people', zone: from.zone, people: [], gone: [{ id: 'ann', to: to.zone }] }, came = { type: 'room_people', zone: to.zone, people: [stand(sb)], came: [{ id: 'ann', from: from.zone }] };
    const tell = (m) => (m.zone === own.zone ? FL.freelookPeople(m) : FL.freelookPeek(m));
    const first = late < 0 ? came : gone, second = late < 0 ? gone : came;
    tell(first); let sent = false;
    let was = null, wasF = 0, wasFig = null, nobody = 0, two = 0, most = 0, mostAt = 0, on = 0, end = null, off = 0, offAt = '', slide = 0, slideAt = '', done = 0, kick = 0, kickAt = '', near = -99, inRoom = null; const climbed = [];
    for (let f = 0; f < 60 * 45; f++) {
      if (!sent && f >= Math.abs(late) * 60) { tell(second); sent = true; }
      T += 1000 / 60;
      if (!draw && f % 3 && sent) continue;
      const all = where(a, b);
      if (sent) { if (!all.length) nobody++; if (all.length > 1) two++; }
      if (!all.length) { was = null; wasFig = null; continue; }
      const h = all[0];
      if (was) { const d = dist(h.p, was); const v = d / (f - wasF); if (v > most) { most = v; mostAt = f / 60; } }
      if (h.q.climb) on += was ? f - wasF : 1; was = h.p; wasF = f; end = h;
      if (!draw) { if (sent && h.r === to && h.q.clip !== 'walk') break; continue; }
      // drawn: every sole of the figure over the tread or floor it's on
      // (a body come into another room's frame isn't eased from the last one's for a moment: freelook-view.js owFigIn)
      if (inRoom?.r !== h.r) inRoom = { r: h.r, f };
      const rec = figurePeople(h.r.L, [f - inRoom.f < 15 ? { ...h.q, snap: true } : h.q], T / 1000, { level: 'hd' })[0];
      if (!rec?.rows || rec.rows.some((v) => !Number.isFinite(v))) { bad(`${tag}: no body, or a NaN, at ${(f / 60).toFixed(2)} s`); return; }
      const at = (n, p) => { const o = B[n] * 12, m = rec.rows; return inB(h.r, [0, 1, 2].map((k) => m[o + k * 4] * p[0] + m[o + k * 4 + 1] * p[1] + m[o + k * 4 + 2] * p[2] + m[o + k * 4 + 3])); };
      const feet = ['L', 'R'].map((sd) => SOLE.map(([sz, sy]) => at((sz > REST.toeL[2] ? 'toe' : 'foot') + sd, [REST['toe' + sd][0], sy, sz])));
      // (and no foot jumps, planted or in the air, on the flight or coming up to it or away)
      if (h.q.climb || h.q.toClimb < 0.8) near = f; const mid = feet.map((q) => q.reduce((m, p) => m.map((v, k) => v + p[k] / q.length), [0, 0, 0]));
      if (wasFig && wasFig.r === h.r && (f - near < 40 || BASE)) for (const k of [0, 1]) { const v = dist(mid[k], wasFig.mid[k]) * 60; if (v > kick) { kick = v; kickAt = h.q.climb ? 'step ' + h.q.climb.tau.toFixed(2) : `${(f / 60).toFixed(2)} s, on the floor`; } }
      if (TRACE && f % 1 === 0 && (h.q.climb ? h.q.climb.tau < 0.35 || h.q.climb.tau > stairE(h.q.climb) - 0.25 : h.q.toClimb < 0.25)) console.log(`    ${(f / 60).toFixed(2)} ${h.r === low ? 'low' : 'high'} tau ${h.q.climb?.tau.toFixed(2) ?? '-'} to ${h.q.toClimb?.toFixed(2) ?? '-'} yaw ${h.q.yaw.toFixed(2)} at ${h.p.map((v) => v.toFixed(2))} feet ${feet.map((q) => { const c = q.reduce((m, p) => m.map((v, k) => v + p[k] / q.length), [0, 0, 0]); return c.map((v, k) => (v - h.p[k]).toFixed(2)).join(','); }).join(' | ')}`);
      wasFig = { r: h.r, feet, mid };
      if (h.q.climb) climbed.push({ f, r: h.r, c: h.q.climb, feet });
      if (sent && h.r === to && !st().inside.walks?.size && !st().peek?.get(to.zone)?.walks?.size) done++;
      if (sent && h.r === to && h.q.clip !== 'walk' && ++done > 30) break;
    }
    // which foot is on which tread is the planner's to say, for the lead that has them where they are over the whole climb
    const held = ['L', 'R'].map((lead) => climbed.map(({ r, c, feet }) => { const F = climbFeet(c, lead); return ['L', 'R'].map((sd, k) => { if (F[sd].u != null) return null; const A = F[sd].from, W = inB(r, r.L.world(A.at[0], A.at[1], A.y)), m = feet[k].reduce((n, p) => n.map((v, j) => v + p[j] / feet[k].length), [0, 0, 0]); return { a: F[sd].a, k: F[sd].k, y: W[2], d: dist(W, m) }; }); }));
    const sum = held.map((H) => H.flat().reduce((n, q) => n + (q ? q.d : 0), 0)), H = held[sum[0] < sum[1] ? 0 : 1];
    climbed.forEach((w, i) => { for (const k of [0, 1]) {
      const q = H[i][k], b = climbed[i - 1], q0 = b && H[i - 1][k]; if (!q) continue;
      const at = `${w.c.tau.toFixed(2)} (${q.a.toFixed(2)} after landing)`, lowest = Math.min(...w.feet[k].map((p) => p[2])) - q.y;
      if (w.c.tau > 1.5 && w.c.tau < stairE(w.c) - 1 && Math.abs(lowest) > Math.abs(off)) { off = lowest; offAt = at; }
      if (!q0 || q0.k !== q.k || b.r !== w.r || w.f !== b.f + 1) continue;
      const j = w.feet[k].reduce((m, p, n) => (p[2] < w.feet[k][m][2] ? n : m), 0), v = Math.hypot(w.feet[k][j][0] - b.feet[k][j][0], w.feet[k][j][1] - b.feet[k][j][1]) * 60;
      if (v > slide) { slide = v; slideAt = at; }
    } });
    const goal = inB(to, to.L.world(sb[0], sb[1], 0)), F = oL, sec = on / 60, want = [0.4, 1.4].map((k) => k * F.n / (F.form ? 1.5 : 1.9));
    if (VERB) console.log(`  ${tag.padEnd(34)} on it ${sec.toFixed(1)}s for ${F.n}, most ${(most * 60).toFixed(2)} m/s at ${mostAt.toFixed(1)}s, sole ${(off * 1000).toFixed(0)} mm off at ${offAt}, slide ${slide.toFixed(2)} at ${slideAt}, foot ${kick.toFixed(1)} m/s at ${kickAt}, nobody ${nobody}, two ${two}`);
    if (two) bad(`${tag}: in two places at once for ${two} frames`);
    if (nobody > 1) bad(`${tag}: nowhere at all for ${nobody} frames`);
    if (most * 60 > 2.2) bad(`${tag}: jumped, ${(most * 60).toFixed(1)} m/s at ${mostAt.toFixed(2)} s`);
    if (!end || end.r !== to || dist(end.p, goal) > 0.05) bad(`${tag}: did not end stood where the server had them (${end ? dist(end.p, goal).toFixed(2) + ' m off' : 'nobody'})`);
    if (sec < want[0] || sec > want[1]) bad(`${tag}: ${sec.toFixed(1)} s on a flight of ${F.n}`);
    if (Math.abs(off) > 0.02) bad(`${tag}: a planted sole is ${(off * 1000).toFixed(0)} mm off its tread at step ${offAt}`);
    if (kick > 5.5) bad(`${tag}: a foot jumps, ${kick.toFixed(1)} m/s at ${kickAt}`);
    if (slide > 0.3) bad(`${tag}: a planted foot slides at ${slide.toFixed(2)} m/s at step ${slideAt}`);
  };
  for (const R of [low, high]) footing(R.L, (m) => bad(`${R.zone}: ${m}`));
  go(low, low, high, 0.05, 'up, seen from below');
  if (!draw) return go(high, high, low, 0.05, 'down, seen from above');
  go(high, low, high, 0.05, 'up, seen from above');
  go(low, high, low, 0.05, 'down, seen from below'); go(high, high, low, 0.05, 'down, seen from above');
  go(high, low, high, -0.1, 'up, told of her coming first');
  if (!oL.spiral && !oL.form) { cross(low, high, true, 'cross, following her up', 3.5); cross(low, high, true, 'cross, up ahead of her', 0); cross(low, high, false, 'cross, up as she comes down', 0.5); cross(high, low, true, 'cross, following her down', 3); }

  // you walk the flight from `a` to `b` with W held, she's on it too (`same`: going your way), and the server answers
  // your step LAT later
  function cross(a, b, same, tag, wait) {
    const S = st, up = same, from = up ? a : b, to = up ? b : a, spot = (r) => (r === low ? sL : sH), sa = spot(from), sb = spot(to), own = a === low ? oL : oH;
    if (!view(a.zone, up ? [stand(sa)] : [])) return bad(`${tag}: the room was not taken`);
    for (let i = 0; i < 90 && S().inside?.glide; i++) tick();
    FL.freelookSeen([b.zone]);
    FL.freelookPeek({ type: 'room_people', zone: b.zone, people: up ? [] : [stand(sa)] });
    S().peek?.get(b.zone)?.walks.clear(); S().inside.walks?.clear();
    const P = (q) => toTiles(a, q), foot = RL.openingInside(a.L, own).at, on = RL.flightAt(own, a === low ? 0.8 : own.len - 0.8, 0), p0 = P(foot), p1 = P(on), s = S(), v = s.freeCam.view();
    s.freeCam.rebase(p0[0] - (s.gx + v.x), p0[1] - (s.gy + v.y)); s.freeCam.aimAt(Math.atan2(p1[0] - p0[0], -(p1[1] - p0[1])) * 180 / Math.PI, 0);
    s.inside.ground = 0; s.inside.groundOf = a;   // (stood on its floor, as you'd be having walked there: a stairwell has a flight under this one)
    let asked = null, answered = false, crossed = -1, was = null, two = 0, nobody = 0, most = 0, mostAt = '', end = null, tau0 = null, tauJump = 0;
    onMove = (l) => { log.push(l); if (asked == null && [zones.get(a.zone)?.exits?.[l]].flat().includes(b.zone)) asked = T + 120; };
    const gone = { type: 'room_people', zone: from.zone, people: [], gone: [{ id: 'ann', to: to.zone }] }, came = { type: 'room_people', zone: to.zone, people: [stand(sb)], came: [{ id: 'ann', from: from.zone }] };
    const tell = (m) => (m.zone === S().inside.zone ? FL.freelookPeople(m) : FL.freelookPeek(m));
    tell(gone); tell(came);
    for (let f = 0; f < 60 * 40; f++) {
      if (f === Math.round(wait * 60)) key('w');
      tick();
      if (crossed < 0 && S().inside?.zone === b.zone) { crossed = f; key('w', false); }
      if (!answered && asked != null && T >= asked) { answered = true; view(b.zone, up ? [stand(sb)] : []); FL.freelookSeen([a.zone]); FL.freelookPeek({ type: 'room_people', zone: a.zone, people: up ? [] : [stand(sb)] }); }
      const all = drawnNow(a, b);
      if (!all.length) nobody++; if (all.length > 1) two++;
      if (!all.length) { was = null; continue; }
      const h = all[0], c = h.q.climb;
      if (was) { const d = dist(h.p, was) * 60; if (d > most) { most = d; mostAt = `${(f / 60).toFixed(2)} s, ${((f - crossed) / 60).toFixed(2)} s after you crossed`; } }
      if (c && tau0 != null) tauJump = Math.max(tauJump, Math.abs(c.tau - tau0));
      tau0 = c ? c.tau : null; was = h.p; end = h;
      if (f > (crossed + 60) && crossed >= 0 && !c && h.q.clip !== 'walk' && h.r === to) break;
    }
    key('w', false); onMove = (l) => log.push(l);
    if (VERB) console.log(`  ${tag.padEnd(34)} crossed at ${(crossed / 60).toFixed(1)}s, most ${most.toFixed(2)} m/s at ${mostAt}, step ${tauJump.toFixed(2)}, nobody ${nobody}, two ${two}`);
    if (crossed < 0) return bad(`${tag}: W never took you ${a === low ? 'up' : 'down'} the flight (${log.slice(-3).join(' | ')})`);
    if (two) bad(`${tag}: she's in two places at once for ${two} frames`);
    if (nobody > 1) bad(`${tag}: she's nowhere at all for ${nobody} frames`);
    if (most > 2.2) bad(`${tag}: she jumped, ${most.toFixed(1)} m/s at ${mostAt}`);
    if (tauJump > 0.1) bad(`${tag}: she lost her place on the flight, ${tauJump.toFixed(2)} steps`);
    if (!end || end.r !== to || dist(end.p, inB(to, to.L.world(sb[0], sb[1], 0))) > 0.05) bad(`${tag}: she didn't end stood where the server had her`);
  }
}

// You on every flight a room has, by your own height as you go (room-layout.js groundAt, openingCrossed): your feet on
// that flight and through its line, never the one a stairwell has right under it or over it.
function footing(L, bad) {
  for (const o of L.spec.openings) {
    if (o.kind !== 'stair' || !o.dir) continue;
    const up = o.wall === 'ceiling', n = 60;
    let y = 0, gone = null;
    for (let i = 0; i <= n && !gone; i++) {
      const s = up ? o.len * i / n : o.len - (o.len - o.hole) * i / n, at = RL.flightAt(o, s, 0), want = RL.flightY(o, s);
      y = L.groundAt(at[0], at[1], y);
      if (Math.abs(y - want) > 0.02) { bad(`going ${o.dir} you're stood at ${y.toFixed(2)} m, ${s.toFixed(1)} m along a flight that's ${want.toFixed(2)} m up there`); return; }
      if (!RL.roomFree(L, at[0], at[1], y)) { bad(`going ${o.dir} something's in your way ${s.toFixed(1)} m along the flight`); return; }
      gone = RL.openingCrossed(L, at, y);
      if (gone && gone !== o) { bad(`going ${o.dir} takes you ${gone.dir}, ${s.toFixed(1)} m along the flight`); return; }
      if (gone && (up ? s <= o.cross : s >= o.cross)) bad(`going ${o.dir} takes you through ${s.toFixed(1)} m along, before its line`);
    }
    if (!gone) bad(`going ${o.dir} never takes you ${o.dir}`);
  }
}

lap('content read');
const seen = new Set(), flights = [];
for (const bld of new Set(BG.walkPlans({ zones, maps, specOf: (z) => BG.zoneSpecOf(zones, z) }).values())) {
  if (seen.has(bld.b.entry)) continue; seen.add(bld.b.entry);
  if (!facadeOf(bld.b.entry) || !zones.get(facadeOf(bld.b.entry))?.flags?.entrance) continue;
  for (const id of Object.keys(bld.plan.rooms)) {
    let spec; try { spec = BG.buildingView(bld, id, specOf(id), { specOf, parked: null }).spec; } catch { continue; }
    for (const o of spec?.openings || []) if (o.kind === 'stair' && o.wall === 'ceiling' && bld.plan.rooms[o.to]) flights.push({ bld, low: id, high: o.to, o });
  }
}
lap(`${flights.length} flights found`);
const mine = flights.filter((f) => !ONLY || f.low.includes(ONLY) || f.high.includes(ONLY) || f.bld.b.name.toLowerCase().includes(ONLY)).filter((_, i) => !PART || i % PART[1] === PART[0]), fails = [];
// drawn: a straight flight, a spiral and the shortest, or everything asked for by name
const kind = (f) => (f.o.spiral ? 'spiral' : 'straight'), short = [...mine].sort((a, b) => a.o.n - b.o.n)[0];
const DRAW = new Set(ONLY || argv.includes('--all') ? mine : [mine.find((f) => kind(f) === 'straight'), mine.find((f) => kind(f) === 'spiral'), short].filter(Boolean));
for (const f of mine) {
  const n = fails.length, name = `${f.bld.b.name} (${f.low} to ${f.high})`;
  lap(name);
  try { walk(f.bld, f.low, f.high, (m) => fails.push(`${name}: ${m}`), DRAW.has(f)); } catch (e) { fails.push(`${name}: threw ${e.stack.split('\n').slice(0, 4).join(' ')}`); }
  if (VERB) console.log(`${fails.length > n ? '✗' : '✓'} ${name}`);
}
if (flights.length < 5) fails.push(`only ${flights.length} flights found in content/: the list this walks has gone wrong`);
if (fails.length) { console.log(`✗ stair-walk: ${fails.length} failed\n  ` + fails.slice(0, 60).join('\n  ')); process.exit(1); }
console.log(`✓ stair-walk: ${mine.length} of ${flights.length} flights walked up and down, one body on each, ${DRAW.size} of them drawn`);
process.exit(0);
