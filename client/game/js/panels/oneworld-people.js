// ONE WORLD · A ROOM'S PEOPLE (docs/proposals/one-world-interiors.md, phase C). Walking a building's rooms in GLASS, the
// people in the room you're in are stood where the Room Stage would stand them and drawn as it draws them, the close-up
// figure (roomBodies, freelook-view.js owFigTick); roomPeopleRecords is the street's crowd body for the same spots
// (windshield.js drawRoomPeople, dressed by client/shared/person-token.js), which stands in for anybody whose figure
// isn't built yet and places their speech.
//
// Where somebody is, from what the server sent on `room_view` and `room_people` (plugins/roomstage peopleIn): on a
// seat of the piece they sit or lie on, at the post the server gave them (`at`, `face`, `lift`), or on clear floor
// (room-layout.js crowdSpot), the cases room-stage.js placeOf takes, less its walks in and out and the counter lines.
// Pure but for the spots it keeps, so nobody shuffles when somebody comes in.
// Walking in and out (`came` and `gone` on `room_people`) is noteMoves: from the doorway to their spot, or their spot
// to the doorway, at the Stage's pace (room-stage.js noteMoves, MOVE_SPEED) on the street body's walk.
// Lying down is lyingBodies': the street's body has no lying clip, so roomPeopleRecords leaves them out.
import { crowdSpot, crowdSeed, lineSpots, linePoints, roomYaw, seatsClash, roomPath, roomNearFree, dancersWay, pathAt, pathLength, openingInside, facing } from '../../../shared/room-layout.js';
import { SEAT } from './actor-seat.js';
import { turnTime } from './actor-turn.js';
import { FT_M } from '../../../shared/world-scale.js';
import { token } from '../../../shared/person-token.js';
import { playerFigure } from '../../../shared/player-figure.js';
import { figureWorn } from '../../../shared/paper-doll.js';

// layout -> { spots: Map id -> { at, yaw }, lines: [{ spots, ids }] }, held while they're in the room
const spotsOf = new WeakMap();
// the Stage's own seed (room-layout.js crowdSeed), so somebody stands on the same spot in GLASS as on the Stage
const seedOf = (id) => crowdSeed(id);
// about half the NPCs in a room with a counter to queue at join its line, up to LINE_MAX (room-stage.js crowdPlace)
const LINE_SHARE = 0.5, LINE_MAX = 5;

// WHEN YOU'VE STOPPED SOMEWHERE NEW. The server only knows where in a room you're standing if it's told (`room_pos`,
// plugins/roomstage), and that's what stands you there for everybody else and what tells a verb which cell you're in.
// Told when you stop, never as you walk: each one sends the room's people again to everybody watching it. `q` is kept by
// the caller; `me` is { zone, at: [u, v], yaw, seat }. True when this is worth sending.
const SETTLE_MS = 350, SETTLE_GAP_MS = 700, SETTLE_M = 0.25, SETTLE_YAW = 0.6;
const turned = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
export function settledAt(q, me, now) {
  if (!q.now || q.now.zone !== me.zone || Math.hypot(me.at[0] - q.now.at[0], me.at[1] - q.now.at[1]) > 0.03 || turned(me.yaw, q.now.yaw) > 0.05) { q.now = me; q.since = now; return false; }
  if (now - q.since < SETTLE_MS || (q.t && now - q.t < SETTLE_GAP_MS)) return false;
  const s = q.sent;
  if (s && s.zone === me.zone && s.seat === me.seat && Math.hypot(me.at[0] - s.at[0], me.at[1] - s.at[1]) < SETTLE_M && turned(me.yaw, s.yaw) < SETTLE_YAW) return false;
  q.sent = me; q.t = now;
  return true;
}

// DOWN ON THE FLOOR: somebody out cold, asleep or away in their head (plugins/roomstage `out`, `asleep`, `away`) with
// nothing under them to be on. They go down where they stood, the way that has clear floor for the length of them nearest
// the way they were facing (the head ends up behind them), and stay that way until they're up. `how` is which.
const HEAD_M = 0.95, FEET_M = 0.8, DOWN_HALF = 0.22;
const downHow = (p) => (p.out ? 'out' : p.npc ? null : p.away ? 'away' : p.asleep ? 'sleep' : null);
function downSpot(L, at, yaw) {
  const k = perMetre(L), [u0, u1, v0, v1] = L.bounds || [-1e9, 1e9, -1e9, 1e9], h = DOWN_HALF * k;
  const shut = (u, v) => u < u0 + h || u > u1 - h || v < v0 + h || v > v1 - h || (L.solid || []).some((q) => u > q[0] - h && u < q[1] + h && v > q[2] - h && v < q[3] + h);
  let best = null;
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8, du = Math.cos(a), dv = Math.sin(a), y = roomYaw(L, du, dv);   // facing (du, dv), the head goes back along it
    let off = Math.abs(Math.atan2(Math.sin(y - yaw), Math.cos(y - yaw))) * 0.35;
    for (let m = -HEAD_M; m <= FEET_M; m += 0.25) if (shut(at[0] + du * m * k, at[1] + dv * m * k)) off += Math.abs(m) < 0.3 ? 0.2 : 1;
    if (!best || off < best.off) best = { off, yaw: y };
  }
  return best.yaw;
}
// Where each person in a room stands: [{ p, at: [u, v], yaw, pose: 'stand' | 'sit' | 'lie' | 'down', lift }] in the room's frame.
// `you` is left out (you're the camera), and so is anybody in the en-suite.
export function placePeople(L, people, you = null) {
  if (!L) return [];
  const out = [], used = [], here = (people || []).filter((p) => p && p.id !== you && !p.annex && !p._gone);
  let C = spotsOf.get(L);
  if (!C) spotsOf.set(L, (C = { spots: new Map(), down: new Map(), lines: linePoints(L).map((q) => ({ spots: lineSpots(L, q, LINE_MAX), ids: [] })).filter((ln) => ln.spots.length) }));
  const spots = C.spots, ids = new Set(here.map((p) => p.id));
  for (const id of [...spots.keys()]) if (!ids.has(id)) spots.delete(id);
  for (const ln of C.lines) ln.ids = ln.ids.filter((id) => ids.has(id));
  const rest = [];
  for (const p of here) {
    if ((p.posture === 'sitting' || p.posture === 'lying') && p.on) {
      const lie = p.posture === 'lying', mine = (L.seats || []).filter((s) => String(s.piece) === String(p.on) && !!s.lie === lie);
      const pick = (Number.isInteger(p.seat) && L.seats[p.seat]?.piece === p.on && L.seats[p.seat]) || mine.find((s) => !used.some((o) => seatsClash(o, s))) || mine[0];
      if (pick) { used.push(pick); out.push({ p, at: [pick.u, pick.v], yaw: pick.yaw || 0, pose: pick.lie ? 'lie' : 'sit', lift: (!pick.lie && pick.lift) || 0, seat: pick }); continue; }
    }
    if (p.at) { out.push({ p, at: p.at, yaw: p.face ? roomYaw(L, p.face[0], p.face[1]) : p.yaw || 0, pose: 'stand', lift: p.lift || 0 }); continue; }
    rest.push(p);
  }
  // nobody's said where: in line at a counter (the line moves up as the front leaves), or a spot on clear floor
  for (const p of rest) {
    let inLine = null;
    for (const ln of C.lines) { const k = ln.ids.indexOf(p.id); if (k >= 0) inLine = ln.spots[k]; }
    if (!inLine && p.npc && !spots.has(p.id) && C.lines.length && (seedOf(p.id) & 0xffff) / 0x10000 < LINE_SHARE) {
      const ln = C.lines.reduce((a, b) => (b.ids.length < a.ids.length ? b : a));
      if (ln.ids.length < ln.spots.length) { ln.ids.push(p.id); inLine = ln.spots[ln.ids.length - 1]; }
    }
    if (inLine) { out.push({ p, at: [...inLine.at], yaw: inLine.yaw, pose: 'stand', lift: 0 }); continue; }
    let s = spots.get(p.id);
    if (!s) {
      // (a line keeps the place behind its last one free, so the next to join isn't stood in somebody)
      const taken = [...out.map((q) => q.at), ...[...spots.values()].map((q) => q.at), ...C.lines.flatMap((ln) => ln.spots.slice(0, ln.ids.length + 1).map((q) => q.at))];
      const at = crowdSpot(L, taken, seedOf(p.id));
      if (!at) continue;
      const [u0, u1, v0, v1] = L.bounds, turn = ((seedOf(p.id) >>> 16) / 0x10000 - 0.5) * 2.2;
      s = { at, yaw: roomYaw(L, (u0 + u1) / 2 - at[0], (v0 + v1) / 2 - at[1]) + turn };
      spots.set(p.id, s);
    }
    out.push({ p, at: s.at, yaw: s.yaw, pose: 'stand', lift: 0 });
  }
  for (const q of out) {
    const how = q.pose === 'stand' ? downHow(q.p) : null, was = C.down.get(q.p.id);
    if (!how) { if (was) C.down.delete(q.p.id); continue; }
    const near = was && Math.hypot(was.at[0] - q.at[0], was.at[1] - q.at[1]) < 0.3 * perMetre(L), d = near ? was : { at: q.at, yaw: downSpot(L, q.at, q.yaw) };
    if (!near) C.down.set(q.p.id, d);
    q.pose = 'down'; q.how = how; q.yaw0 = q.yaw; q.at = d.at; q.yaw = d.yaw; q.lift = 0;
  }
  for (const id of [...C.down.keys()]) if (!ids.has(id)) C.down.delete(id);
  return out;
}

const roomPt = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
// The clip the street's body plays for somebody placed: sat, its sit; stood, a clip the server gave them where the body
// has it (`p.clip`, eating and the like map to sitting), else idle.
const STREET_CLIPS = new Set(['idle', 'talk', 'listen', 'wait', 'phone', 'smoke', 'sit', 'cheer', 'leanSmoke', 'leanWall', 'wave']);
const clipOf = (q) => (q.pose === 'down' ? 'sprawl' : q.pose === 'sit' ? 'sit' : STREET_CLIPS.has(q.p.clip) ? q.p.clip : q.p.manner === 'talk' ? 'talk' : 'idle');

// ── WALKING IN AND OUT (room-stage.js noteMoves) ──
const MOVE_SPEED = 1.3, PAST = 1.0;
// the way through to zone `to`: just inside it, and a step out past it (none for a stair)
function wayTo(L, to) {
  const o = (L.spec?.openings || []).find((x) => x.to === to);
  if (!o) return null;
  const inside = openingInside(L, o).at;
  if (o.kind === 'stair') return { inside, outside: null };
  const n = o.wall === 'front' ? [0, -1] : o.wall === 'back' ? [0, 1] : o.wall === 'left' ? [-1, 0] : [1, 0];
  return { inside, outside: [inside[0] + n[0] * PAST, inside[1] + n[1] * PAST], stairs: o.kind === 'stairwell' };   // `stairs`: its leaf opens for them (freelook-view.js owStairsOpen)
}
// never a straight line through a wall: no way round, and there's no walk (they just go, or are just there).
// `others` are where everybody else in the room is ([u, v]): the way goes round them as it goes round the furniture,
// as plugins/roomstage npc-life.js crowded() has the server's walks, and only when they shut every way off is it
// planned past them.
const BODY_HALF = 0.25;
function crowdedBy(L, others) {
  const boxes = (others || []).map(([u, v]) => [u - BODY_HALF, u + BODY_HALF, v - BODY_HALF, v + BODY_HALF]);
  return boxes.length ? { ...L, solid: [...L.solid, ...boxes] } : L;
}
function safePath(L, a, b, others = null) {
  if (others?.length) {
    const C = crowdedBy(L, others.filter(([u, v]) => Math.hypot(u - a[0], v - a[1]) > 0.4 && Math.hypot(u - b[0], v - b[1]) > 0.4));
    const q = C !== L && (roomPath(C, a, b) || (() => { const a2 = roomNearFree(C, a[0], a[1], 1.2), b2 = roomNearFree(C, b[0], b[1], 1.2); return a2 && b2 ? roomPath(C, a2, b2) : null; })());
    if (q) return q;
  }
  const q = roomPath(L, a, b);
  if (q) return q;
  const a2 = roomNearFree(L, a[0], a[1], 1.2), b2 = roomNearFree(L, b[0], b[1], 1.2);
  return a2 && b2 ? roomPath(L, a2, b2) : null;
}
const walkOf = (path, now) => { const len = pathLength(path); return { path, len, ms: Math.max(500, len / MOVE_SPEED * 1000), t0: now }; };
// `walks` is the caller's Map, kept with the room: id -> { out, p, path, len, ms, t0 }. `before` is who was in the room.
// `routes` is what they were on before this message (routesOf): a route's own `at` is where it began, so whoever has come
// to the end of one would otherwise be walked the whole of it a second time.
export function noteMoves(walks, L, msg, before, people, you, now, routes = null) {
  if (!L) return;
  const was = placePeople(L, before, you), nowAt = placePeople(L, people, you);
  // everybody else where they're stood now, or going to: what a walk goes round
  const othersOf = (id) => nowAt.filter((q) => q.p.id !== id && q.p.id !== you && q.at).map((q) => q.at);
  for (const g of msg.gone || []) {
    if (g.id === you || people.some((q) => q.id === g.id)) continue;
    const from = was.find((q) => q.p.id === g.id), w = from && wayTo(L, g.to), path = w && safePath(L, from.at, w.inside, othersOf(g.id));
    if (!path) continue;
    if (w.outside) path.push(w.outside);
    walks.set(g.id, { out: true, stairs: !!w.stairs, p: { ...from.p, posture: 'standing', on: null }, ...walkOf(path, now) });
  }
  for (const c of msg.came || []) {
    if (c.id === you || before.some((q) => q.id === c.id)) continue;
    const end = nowAt.find((q) => q.p.id === c.id), w = end && wayTo(L, c.from);
    if (!w || end.pose !== 'stand') continue;
    const inPath = safePath(L, w.inside, end.at, othersOf(c.id));
    if (!inPath) continue;
    walks.set(c.id, { out: false, stairs: !!w.stairs, p: end.p, ...walkOf([...(w.outside ? [w.outside] : []), ...inPath], now) });
  }
  for (const [id, q] of walks) if (q.out && people.some((x) => x.id === id)) walks.delete(id);   // back before they were through
  // somebody who stays but whose place has moved (a dancer off her pole to the curtain at an interval, round to the next
  // pole at a new set) walks there from where they were, or from wherever their walk had got to: before, they were simply
  // somewhere else on the next frame. Standing at both ends only: a sit or a lie settles where it is.
  for (const end of nowAt) {
    const id = end.p.id;
    if (id === you || end.pose !== 'stand' || end.p.route || msg.came?.some((c) => c.id === id)) continue;
    const from = was.find((q) => q.p.id === id);
    if (!from || from.pose !== 'stand') continue;
    const cur = walks.get(id), k = cur ? Math.min(1, (now - cur.t0) / cur.ms) : 1, rt = routes?.get(id),
      start = cur && k < 1 ? pathAt(cur.path, k * cur.len).at : rt ? pathAt(rt.path, Math.min(1, (now - rt.t0) / rt.ms) * rt.len).at : from.at;
    if (Math.hypot(end.at[0] - start[0], end.at[1] - start[1]) < MOVED) continue;
    // a dancer to or from her pole walks over the stages to it
    const dancer = /^pole/.test(end.p.manner || '') || /^pole/.test(from.p.manner || '');
    const path = safePath(dancer ? dancersWay(L) : L, start, end.at, othersOf(id));
    if (path) walks.set(id, { out: false, p: end.p, ...walkOf(path, now) });
  }
}
const MOVED = 0.5;   // metres: closer than this, a new place is a shuffle, not a walk
// A route the server gave somebody crossing the room (`route`: { path, ms }, plugins/roomstage/npc-life.js), timed
// from when it came and no faster than a brisk walk, as room-stage.js noteRoutes has it. Returns id -> route.
const WALK_MAX = 1.6;   // metres a second, room-stage.js's
export function routesOf(people, now) {
  const out = new Map();
  for (const p of people || []) if (p.route?.path?.length > 1) {
    const len = pathLength(p.route.path);
    out.set(p.id, { path: p.route.path, len, ms: Math.max(p.route.ms || 0, len / WALK_MAX * 1000), t0: now });
  }
  return out;
}
// Whether anybody's still walking, so the caller works the records out again each frame until they've stopped.
export const walking = (walks, now) => [...walks.values()].some((q) => now - q.t0 < q.ms);

// The room's people as the street's figure takes them: { t, x, y, z, hd, clip, ph, s, g } in absolute tiles, `hd` the
// way they face as atan2 of the tile step (windshield.js streetActorPose's sense). `room` is a room-interiors.js entry.
export function roomPeopleRecords(room, people, you = null, walks = null, now = 0, routes = null) {
  if (!room?.L || !room.M) return [];
  const L = room.L, out = [];
  // whoever's walking in or out is where their walk has them, on the walk clip, facing along it
  const moving = new Map();
  if (walks) for (const [id, w] of walks) {
    const k = Math.min(1, (now - w.t0) / w.ms);
    if (k >= 1) { walks.delete(id); continue; }
    const at = pathAt(w.path, k * w.len);
    moving.set(id, { p: w.p, at: at.at, yaw: roomYaw(L, at.du, at.dv), pose: 'stand', lift: 0, walk: true, gone: k * w.len });
  }
  // and whoever's on a route is along it, and stood at its end once they're there, till the server says what they did
  if (routes) for (const [id, r] of routes) {
    const who = (people || []).find((x) => x.id === id);
    if (!who || moving.has(id) || id === you || who.annex) continue;
    const k = Math.min(1, (now - r.t0) / r.ms), at = pathAt(r.path, k * r.len);
    moving.set(id, { p: who, at: at.at, yaw: roomYaw(L, at.du, at.dv), pose: 'stand', lift: 0, walk: k < 1, gone: k * r.len });
  }
  const placed = placePeople(L, people, you).filter((q) => !moving.has(q.p.id));
  for (const q of [...placed, ...moving.values()]) {
    if (q.pose === 'lie') continue;
    // somebody drawn close up even standing (flags.figure.closeup: the In Between's attendant) is closeupBodies'
    // (an escort never, walking or not: he's printed into each room, and drawn whole on his way in he flashed first)
    if (((q.p.figure?.closeup || closeupAlso.has(q.p.id)) && !q.walk) || q.p.escort) continue;
    // where their feet go (`baseAt`: the floor, a stair's tread, a pit), as the Room Stage's placeOf has it; never
    // groundAt, which is a walker's floor and takes the top of a piece's climb, so somebody sat on a sofa or a chair (their
    // seat spot is inside it) was raised by the whole seat and sat at standing height. A stool's raise is `lift`
    const g0 = (L.baseAt || L.groundAt) ? (L.baseAt || L.groundAt)(q.at[0], q.at[1]) || 0 : 0;
    const W = L.world(q.at[0], q.at[1], g0 + (q.lift || 0)), P = roomPt(room.M, W);
    const Q = roomPt(room.M, [W[0] + Math.sin(q.yaw), W[1], W[2] + Math.cos(q.yaw)]);
    const p = q.p, g = figOf(p) || null;
    const t = token(p.id);
    out.push({ t, x: room.gx + P[0], y: room.gy + P[1], z: P[2], hd: Math.atan2(Q[1] - P[1], Q[0] - P[0]), clip: q.walk ? 'walk' : clipOf(q), ...(q.walk ? { gd: q.gone * Math.abs(room.M[6] || 1) } : {}), ph: (parseInt(t, 36) % 1000) / 1000, s: p.sex === 'female' ? 1 : 0, ...(g ? { g } : {}) });
  }
  return out;
}

const restOf = (p) => (p.asleep ? 'sleep' : p.out ? 'out' : p.away ? 'away' : undefined);
// THE ROOM'S PEOPLE LYING DOWN, as the Room Stage poses them (room-stage.js bodiesNow): on the bed's own seat, its head
// and its top, asleep or out cold, as close-up bodies for figurePeople in the room's frame. The street's crowd body can't
// lie down, so roomPeopleRecords leaves them out and the room draws them close up instead (gl/interiors.js liveDraw).
export function lyingBodies(L, people, you = null) {
  if (!L) return [];
  return placePeople(L, people, you).filter((q) => q.pose === 'lie' && q.seat).map((q) => {
    const p = q.p, s = q.seat;
    return { id: p.id, seat: s, at: q.at, yaw: q.yaw, pose: 'lie', head: s.head, top: s.top, sculpt: true, sex: p.sex,
      figure: figOf(p), wear: p.wear, feel: p.feel,
      rest: restOf(p), manner: p.manner, mood: p.mood, ...(p.clip ? { clip: p.clip } : {}), ...(p.bar ? { bar: p.bar } : {}) };
  });
}

// THE ROOM'S PEOPLE DRAWN CLOSE UP STANDING (flags.figure.closeup, docs/proposals/the-inbetween.md): a figure the
// street's crowd body can't be, a 2.3 m attendant in mirror chrome, posed by figurePeople in the room's frame like the
// people lying down. Somebody walking a route stays in the crowd till they've stopped.
// Who else is drawn close up for now, by id, whatever their figure says: somebody playing at a chessboard in the room,
// whose hands move the men (freelook-view.js owChessTick fills it).
export const closeupAlso = new Set();
export function closeupBodies(L, people, you = null) {
  if (!L) return [];
  return placePeople(L, people, you).filter((q) => (q.p.figure?.closeup || closeupAlso.has(q.p.id)) && q.pose !== 'lie' && q.pose !== 'down').map((q) => {
    const p = q.p;
    return { id: p.id, at: q.at, yaw: q.yaw, pose: q.pose === 'sit' ? 'sit' : 'stand', attitude: true, sculpt: true, sex: p.sex, figure: p.figure, wear: p.wear, feel: p.feel,
      manner: p.manner, mood: p.mood, ...(q.seat ? { seat: q.seat } : {}), ...(p.clip ? { clip: p.clip } : {}) };
  });
}

// EVERYBODY IN THE ROOM CLOSE UP (feedback: no low-detail people in a room). The street's crowd body has no face to
// speak with and stood in every room walked in GLASS; now whoever's standing, sitting or walking is a close-up body for
// figurePeople, as the Stage's bodiesNow makes them, and the crowd keeps only whoever's figure isn't built yet
// (freelook-view.js owFigTick, `figTok`). `ROOM_FIGURES.on` false (`__roomFigures(false)`) puts the crowd back.
// Lying down and flags.figure.closeup stay with lyingBodies and closeupBodies, so nobody is drawn twice.
export const ROOM_FIGURES = { on: true };
// THE FRIDGE A RESIDENT HAS OPEN (freelook-view.js owFridgeTick): whose it is (`by`) and the door that swings for them
// (`part`, gl/room-mesh.js swingParts: `pt` its hinge in the room's frame). fridgeOpen and fridgeLook hold the door in
// the left hand, so they take the 'R' mirror when the hinge is on the body's right. With no door swung for them (a lid,
// a form that doesn't swing, yours already open) they reach in or rummage instead, as the Stage had it.
export const FRIDGE_OPEN = { by: null, part: null };
function fridgeHand(L, p, at, yaw, clip) {
  if (!clip || !clip.startsWith('fridge')) return clip;
  const q = FRIDGE_OPEN.by != null && String(FRIDGE_OPEN.by) === String(p.id) ? FRIDGE_OPEN.part : null;
  if (!q || !L.world || !at) return clip === 'fridgeOpen' ? 'reach' : 'rummage';
  const w = L.world(at[0], at[1], 0), F = [Math.sin(yaw || 0), Math.cos(yaw || 0)];
  // the body's right, the way the room's r is right of its f
  const c = L.r[0] * L.f[2] - L.r[2] * L.f[0], R = c > 0 ? [F[1], -F[0]] : [-F[1], F[0]];
  return (q.pt[0] - w[0]) * R[0] + (q.pt[2] - w[2]) * R[1] > 0 ? clip + 'R' : clip;
}
if (typeof window !== 'undefined') window.__roomFigures = (on = !ROOM_FIGURES.on) => (ROOM_FIGURES.on = !!on);
// a player's settled look from their MORPHEX columns, one object per look, so the figure's key stays put between frames
const figs = new Map();
function figOf(p) {
  if (p.figure || !p.look) return p.figure;
  // in what they have on (the server's 'worn', rebuilt on every wear and remove), as your own Pack dresses you
  const worn = Array.isArray(p.worn) ? p.worn : null, k = JSON.stringify(p.look) + '|' + (worn ? JSON.stringify(worn) : '') + '|' + p.sex;
  let f = figs.get(k);
  if (!f) {
    if (figs.size > 64) figs.clear();
    f = playerFigure(p.look) || {};
    if (worn) f = { ...f, ...figureWorn(worn, { sex: p.sex === 'female' ? 'female' : 'male', skin: f.skin || null }) };
    figs.set(k, f);
  }
  return f;
}
// ── SITTING DOWN AND GETTING UP (actor-seat.js, docs/proposals/animation-blending.md step 7) ──
// The server says somebody's sat, or that they're on their feet again; what's drawn between the two is worked out here,
// from where they were and the clock since the change:
//   sitting    the few steps from where they stood to the floor in front of the seat (standBy), the turn to put their
//              back to it (actor-turn.js, feet and all: `square`), then the sit-down itself, the seated body's `settle`
//   getting up the stand-up on the seat, then on their feet in front of it; a route the server gave them waits until
//              they're up and starts from there, and with no route they walk to where they're stood
// A seat with something in the way of the floor in front of it (a chair pulled up to a table, a stool at a bar) has no
// room for it and they settle where they are, as before. Kept by layout, like the spots: id -> what they were last
// asked to be and where they were last drawn, and id -> the sequence they're in.
const settles = new WeakMap();
const SEAT_WALK = 1.1, FT = FT_M;   // metres a second for the steps to a seat
const perMetre = (L) => (L.spec?.unit === 'ft' ? 1 / FT : 1);
// The floor in front of a seat where somebody stands to sit on it: { at: [u, v], z: metres in front of the seat's spot },
// or null when there's no room there. They stand with the backs of their legs at the front edge of the piece (STAND_OFF
// past it), which on a deep sofa is further from the seat's spot than on a chair. Something tall in the way (a dining
// table, a counter) leaves no room; something low (a coffee table, STEP_OVER and under) doesn't count, since shins in
// the edge of one for a couple of seconds is less wrong than being on the sofa between one frame and the next.
const STAND_OFF = 0.13, STEP_OVER = 0.5;
export function standBy(L, s) {
  if (!s?.dir || s.lie) return null;
  const k = perMetre(L), own = (L.placed || []).find((pc) => String(pc.id) === String(s.piece));
  let z = SEAT.z;
  if (own) {
    // how far the piece's own edge is from the seat's spot, the way the seat faces
    const [fu, fv] = facing(own.turn || 0), su = s.u - own.u, sv = s.v - own.v, lx = -fv * su + fu * sv, lz = fu * su + fv * sv, dx = -fv * s.dir[0] + fu * s.dir[1], dz = fu * s.dir[0] + fv * s.dir[1];
    const tx = Math.abs(dx) > 1e-6 ? ((dx > 0 ? own.w / 2 : -own.w / 2) - lx) / dx : Infinity, tz = Math.abs(dz) > 1e-6 ? ((dz > 0 ? own.d / 2 : -own.d / 2) - lz) / dz : Infinity, edge = Math.min(tx, tz) / k;
    if (edge > 0 && Number.isFinite(edge)) z = Math.max(SEAT.z, Math.min(0.7, edge + STAND_OFF));
  }
  const at = [s.u + s.dir[0] * z * k, s.v + s.dir[1] * z * k], m = 0.1 * k;
  if (L.bounds && (at[0] < L.bounds[0] + m || at[0] > L.bounds[1] - m || at[1] < L.bounds[2] + m || at[1] > L.bounds[3] - m)) return null;
  for (const pc of L.placed || []) {
    if (pc === own || !(pc.h > STEP_OVER * k) || pc.arche === 'rug') continue;
    const [fu, fv] = facing(pc.turn || 0), du = at[0] - pc.u, dv = at[1] - pc.v;
    if (Math.abs(-fv * du + fu * dv) < pc.w / 2 + m && Math.abs(fu * du + fv * dv) < pc.d / 2 + m) return null;
  }
  return { at, z };
}
// the way from `a` to `b` round the furniture, ending on `b` itself (which may be closer to a piece than a walker's way
// goes), or straight there when there's no way round
function seatPath(L, a, b) {
  const far = Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.7 * perMetre(L), p = far ? safePath(L, a, b) : null;
  if (!p || p.length < 2) return [a, b];
  const e = p[p.length - 1];
  return Math.hypot(e[0] - b[0], e[1] - b[1]) > 1e-4 ? [...p, b] : p;
}
// `q` is how placePeople (or a walk or a route) has somebody now. Returns what to draw of them instead while they're
// sitting down or getting up, or null. `routes` is the caller's, whose entry for somebody getting up is held back.
function settleOf(ST, L, q, now, routes) {
  const id = q.p.id, prev = ST.last.get(id), sitting = q.pose === 'sit' && !!q.seat, k = perMetre(L);
  let s = ST.seq.get(id);
  if (s && ((s.kind === 'sit') !== sitting || (sitting && s.seat !== q.seat))) { ST.seq.delete(id); s = null; }
  if (!s && prev && SEAT.on) {
    if (sitting && prev.pose === 'stand' && prev.at) {
      const sb = standBy(L, q.seat);
      if (sb) {
        const by = sb.at, far = Math.hypot(by[0] - prev.at[0], by[1] - prev.at[1]) > 0.06 * k, path = far ? seatPath(L, prev.at, by) : null, len = path ? pathLength(path) : 0;
        const end = path ? pathAt(path, len) : null, walkYaw = end ? roomYaw(L, end.du, end.dv) : prev.yaw ?? q.yaw;
        s = { kind: 'sit', seat: q.seat, t0: now, by, z: sb.z, path, len, walk: far ? Math.max(0.3, len / k / SEAT_WALK) : 0, turn: turnTime(q.yaw - walkYaw, { stopped: far, square: true }) + 0.12 };
      }
    } else if (!sitting && q.pose === 'stand' && prev.pose === 'sit' && prev.seat) {
      const sb = standBy(L, prev.seat);
      if (sb) s = { kind: 'rise', seat: prev.seat, t0: now, by: sb.at, z: sb.z, yaw: prev.seat.yaw || 0, lift: prev.lift || 0 };
    }
    if (s) ST.seq.set(id, s);
  }
  if (!s) return null;
  const t = (now - s.t0) / 1000;
  if (s.kind === 'sit') {
    if (t < s.walk) { const gone = (t / s.walk) * s.len, a = pathAt(s.path, gone); return { pose: 'stand', at: a.at, yaw: roomYaw(L, a.du, a.dv), walk: true, gone, seat: undefined, lift: 0 }; }
    if (t < s.walk + s.turn) return { pose: 'stand', at: s.by, yaw: q.yaw, square: true, seat: undefined, lift: 0 };
    const p = (t - s.walk - s.turn) / SEAT.sit;
    if (p < 1) return { settle: { p, up: false, z: s.z } };
    ST.seq.delete(id);
    return null;
  }
  // getting up: their route waits for them to be on their feet, and starts in front of the seat
  const r = routes?.get(id), upMs = SEAT.rise * 1000;
  if (r && !r.rose && r.path?.length) {
    r.rose = true; r.path = [s.by, ...r.path]; r.len = pathLength(r.path);
    const end = r.t0 + r.ms; r.t0 = Math.max(r.t0, s.t0 + upMs); r.ms = Math.max(end - r.t0, r.len / k / WALK_MAX * 1000);
  }
  if (t < SEAT.rise) return { pose: 'sit', at: [s.seat.u, s.seat.v], yaw: s.yaw, seat: s.seat, lift: s.lift, walk: false, settle: { p: t / SEAT.rise, up: true, z: s.z } };
  if (!r && !q.walk) {
    // nowhere they were sent: the steps from in front of the seat to where they're stood
    if (!s.off) { const far = Math.hypot(q.at[0] - s.by[0], q.at[1] - s.by[1]) > 0.06 * k, path = far ? seatPath(L, s.by, q.at) : null, len = path ? pathLength(path) : 0; s.off = { path, len, walk: far ? Math.max(0.3, len / k / SEAT_WALK) : 0 }; }
    const u = s.off.walk ? (t - SEAT.rise) / s.off.walk : 1;
    if (u < 1) { const gone = u * s.off.len, a = pathAt(s.off.path, gone); return { pose: 'stand', at: a.at, yaw: roomYaw(L, a.du, a.dv), walk: true, gone }; }
  }
  ST.seq.delete(id);
  return null;
}
// `walks` and `routes` as roomPeopleRecords takes them; a walker's `walked` is how far they've come, for their step.
// `face` ({ name, at: [u, v] }): who you're talking to turns to face you where you stand, stood still, as the Stage's
// room-talk.js faceYou has them
// how far through a clip that plays once somebody is, seconds: what the server said (`clipAge` ms, as of when it sent it)
// and the clock since it reached us, a new message being a new object
const clipSeen = new WeakMap();
function clipAgeOf(p, now) {
  if (!clipSeen.has(p)) clipSeen.set(p, now);
  return (p.clipAge + now - clipSeen.get(p)) / 1000;
}
// GOING DOWN, LYING THERE, GETTING UP (actor3d.js slumpDown, the floor clips, getUp). Somebody seen on their feet goes
// down in front of you; somebody already down when you came in is just there. Out cold they were hit, and the blow's own
// clips have thrown them, so only the last of the fall is played. Getting up plays once, from where they lay.
const DOWN_S = 2.6, UP_S = 3.6, DOWN_CLIP = { away: 'goneFloor', out: 'outFloor', sleep: 'sleepFloor' };
const angMix = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
function downNow(ST, q, now) {
  const id = q.p.id, d = ST.down.get(id);
  if (q.pose === 'down') {
    let e = d && !d.up ? d : null;
    if (!e) { const was = ST.last.get(id); ST.down.set(id, (e = { t0: was && was.pose === 'stand' ? now - (q.how === 'out' ? 0.45 * DOWN_S * 1000 : 0) : -1e9, from: was?.yaw ?? q.yaw, at: q.at, yaw: q.yaw })); }
    const k = (now - e.t0) / 1000 / DOWN_S;
    if (k >= 1) return { at: q.at, yaw: q.yaw, clip: DOWN_CLIP[q.how] };
    // (turned onto the clear way while the knees go, so nobody's feet swivel under them stood up)
    const t = Math.max(0, Math.min(1, (k - 0.1) / 0.4));
    return { at: q.at, yaw: angMix(e.from, q.yaw, t * t * (3 - 2 * t)), clip: 'slumpDown', phase: Math.min(0.999, k) };
  }
  if (!d) return null;
  if (q.pose !== 'stand' || q.walk) { ST.down.delete(id); return null; }
  if (!d.up) d.up = now;
  const k = (now - d.up) / 1000 / UP_S;
  if (k >= 1) { ST.down.delete(id); return null; }
  return { at: d.at, yaw: d.yaw, clip: 'getUp', phase: k };
}
export function roomBodies(L, people, you = null, walks = null, now = 0, routes = null, face = null) {
  if (!L) return [];
  const moving = new Map();
  if (walks) for (const [id, w] of walks) {
    const k = Math.min(1, (now - w.t0) / w.ms);
    if (k >= 1) continue;
    const at = pathAt(w.path, k * w.len);
    moving.set(id, { p: w.p, at: at.at, yaw: roomYaw(L, at.du, at.dv), pose: 'stand', walk: true, gone: k * w.len });
  }
  if (routes) for (const [id, r] of routes) {
    const who = (people || []).find((x) => x.id === id);
    if (!who || moving.has(id) || id === you || who.annex) continue;
    const k = Math.min(1, (now - r.t0) / r.ms), at = pathAt(r.path, k * r.len);
    moving.set(id, { p: who, at: at.at, yaw: roomYaw(L, at.du, at.dv), pose: 'stand', walk: k < 1, gone: k * r.len });
  }
  const out = [];
  let ST = settles.get(L);
  if (!ST) settles.set(L, (ST = { last: new Map(), seq: new Map(), down: new Map() }));
  const seen = new Set();
  for (const q0 of [...placePeople(L, people, you).filter((x) => !moving.has(x.p.id)), ...moving.values()]) {
    const p = q0.p;
    if (!p || q0.pose === 'lie' || p.escort || ((p.figure?.closeup || closeupAlso.has(p.id)) && !q0.walk && q0.pose !== 'down')) continue;
    // on the floor, on the way down to it, or getting up off it
    const dn = downNow(ST, q0, now);
    if (dn) {
      seen.add(p.id); ST.last.set(p.id, { pose: 'down', seat: null, lift: 0, at: q0.at, yaw: q0.yaw });
      out.push({ id: p.id, name: p.name, pose: 'stand', turn: false, sculpt: true, sex: p.sex, figure: figOf(p), wear: p.wear, feel: p.feel, rest: restOf(p) || 'away', ...dn });
      continue;
    }
    // sitting down or getting up, they're drawn where that has them (settleOf)
    const sq = settleOf(ST, L, q0, now, routes), q = sq ? { ...q0, ...sq } : q0;
    seen.add(p.id);
    ST.last.set(p.id, { pose: q0.pose, seat: q0.seat || null, lift: q0.lift || 0, at: q.at, yaw: q.yaw });
    const turn = face?.at && !sq && !q.walk && q.pose !== 'sit' && String(p.name || '').toLowerCase() === String(face.name || '').toLowerCase();
    // (on their way to a seat, or getting up off one, what they'll do sat or did sat isn't played stood)
    const told = sq ? {} : p.clip ? { clip: fridgeHand(L, p, q.at, turn ? null : q.yaw, p.clip), ...(p.clipAge != null ? { clipAge: clipAgeOf(p, now) } : {}), ...(Array.isArray(p.toss) ? { toss: L.world(p.toss[0], p.toss[1], p.toss[2]) } : {}) } : {};
    out.push({ id: p.id, name: p.name, at: q.at, yaw: turn ? roomYaw(L, face.at[0] - q.at[0], face.at[1] - q.at[1]) : q.yaw, pose: q.pose === 'sit' ? 'sit' : 'stand', ...(q.seat ? { seat: q.seat } : {}), ...(q.lift ? { lift: q.lift } : {}),
      ...(q.settle ? { settle: q.settle } : {}), ...(q.square ? { square: true } : {}), attitude: true,
      ...(q.walk ? { clip: 'walk', walked: q.gone } : told), sculpt: true, sex: p.sex, figure: figOf(p), wear: p.wear, feel: p.feel,
      ...(p.gait ? { gait: p.gait } : {}), rest: restOf(p), manner: p.manner, mood: p.mood, meal: p.meal, order: p.order, ...(p.bar ? { bar: p.bar } : {}),
      // a dancer's clothes as the tips have them (plugins/roomstage `undress`), and who she's looking at (`watch`, [u, v, h])
      ...(p.undress ? { undress: p.undress } : {}), ...(p.fav ? { fav: p.fav } : {}), ...(p.tipBy ? { tipBy: p.tipBy } : {}), ...(Array.isArray(p.watch) ? { watch: L.world(p.watch[0], p.watch[1], p.watch[2]) } : {}) });
  }
  // (whoever's gone is forgotten, so coming back sat they aren't sat down again from where they stood an hour ago)
  for (const id of [...ST.last.keys()]) if (!seen.has(id)) { ST.last.delete(id); ST.seq.delete(id); ST.down.delete(id); }
  return out;
}

// The person you're facing and near enough to talk to, as the Room Stage's personAimed has it (room-walk.js `sight`:
// within 8 ft, squarely ahead, nearer and squarer winning): somebody the server runs (`npc`), not in the en-suite. `at`
// and `ahead` are [u, v] in the room's frame, `ahead` a step in front of you. Pure but for placePeople's kept spots.
const SIGHT_FT = 8, SIGHT_FACING = 0.7;
export function facedPerson(L, people, you, at, ahead) {
  if (!L || !at || !ahead) return null;
  const du = ahead[0] - at[0], dv = ahead[1] - at[1], n = Math.hypot(du, dv);
  if (!n) return null;
  const reach = SIGHT_FT * (L.ft || 1);
  let best = null, score = Infinity;
  for (const q of placePeople(L, people, you)) {
    if (!q.p.npc) continue;
    const pu = q.at[0] - at[0], pv = q.at[1] - at[1], d = Math.hypot(pu, pv), facing = d ? (pu * du + pv * dv) / (d * n) : 1;
    if (d > reach || facing < SIGHT_FACING) continue;
    const s = d * (2 - facing);
    if (s < score) { score = s; best = q.p; }
  }
  return best;
}
