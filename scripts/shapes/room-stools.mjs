// GETTING ON AND OFF A BAR STOOL (client/game/js/panels/room-stools.js and actor-stool.js), played through a room as the
// game plays it (oneworld-people.js roomBodies, then gl/room-people.js figurePeople) at a bar, in a row of three, on a run
// of stools, at a stage's rail and with nothing in front: told they're sat, somebody walks to beside it, puts their back to
// it, sits up onto it and swivels round to the bar; told they're up, it's the same backwards. Held to:
//
//   - every part of it is seen, in order, and at the end of each way they're where the server says;
//   - it's one body all through: no jump of the hips, no planted foot sliding, nobody through the floor, and the turn on
//     the seat never goes back on itself;
//   - sat on it, the hips are at the seat, one foot's flat on the floor and the other's on the ring, and neither knee is in
//     the bar, whichever way they're sat and whoever they are;
//   - while they swivel at a bar, the hand is on its edge (GRIP);
//   - nobody stands in the bar or in the next stool, and a stool with nowhere to stand is just sat on;
//   - somebody told the other thing half way carries on from where they are.
//
//   node scripts/shapes/room-stools.mjs [--report]
//
// No DOM, no GL.
import { figurePeople } from '../../client/game/js/panels/gl/room-people.js';
import { roomBodies } from '../../client/game/js/panels/oneworld-people.js';
import { stoolOf, stoolPlan } from '../../client/game/js/panels/room-stools.js';
import { STOOL, STOOL_SITS, stoolSit, spinAt } from '../../client/game/js/panels/actor-stool.js';
import { pinchOf } from '../../client/game/js/panels/gl/figure-hands.js';
import { roomLayout, roomYaw } from '../../client/shared/room-layout.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const fail = [], REPORT = process.argv.includes('--report');
const B = {}, REST = {};
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; REST[n] = p < 0 ? at : at.map((v, k) => v + REST[FIGURE_BONES[p][0]][k]); });
const SOLE = figureSole(), SIDES = ['L', 'R'], FPS = 30;
const HIP = 0.07, SLIDE = 0.6, GRIP = 0.09, DOWN = 0.006, FLAT = 0.03, RING = 0.09, KNEE = 0.03, SEATED = 0.06;
const of = (m, n, b) => { const o = B[n] * 12; return [0, 1, 2].map((r) => m[o + r * 4] * b[0] + m[o + r * 4 + 1] * b[1] + m[o + r * 4 + 2] * b[2] + m[o + r * 4 + 3]); };
const len = (v) => Math.hypot(...v), sub = (a, b) => a.map((x, i) => x - b[i]), short = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const feetOf = (m) => Object.fromEntries(SIDES.map((s) => [s, { ball: of(m, 'toe' + s, REST['toe' + s]), arch: of(m, 'foot' + s, [REST['foot' + s][0], 0.02, REST['foot' + s][2] - 0.015]), low: Math.min(...SOLE.map(([z, y]) => of(m, (z > REST.toeL[2] ? 'toe' : 'foot') + s, [REST['toe' + s][0], y, z])[1])) }]));

const piece = (id, arche, form, u, v, turn, dims, more = {}) => ({ id, name: id, arche, form, dims, spot: { at: [u, v], turn }, ...more });
const bar = (gap, w = 3.2) => piece('bar', 'surface', 'bar', 0, 3 + 0.4 + gap, 0, [w, 0.8, 1.12]), stool = (id, u) => piece(id, 'seat', 'stool', u, 3, 180, [0.4, 0.4, 0.74]);
const room = (ps) => roomLayout({ w: 8, d: 8, h: 2.8, face: 0 }, ps);
const ROOMS = {
  'a bar': () => [room([bar(0.32), stool('s1', 0)]), ['s1:0']],
  'a tight bar': () => [room([bar(0.24), stool('s1', 0)]), ['s1:0']],
  'a row of three': () => [room([bar(0.36), stool('s1', -1), stool('s2', 0), stool('s3', 1)]), ['s2:0', 's1:0', 's3:0']],
  'a run of stools': () => [room([bar(0.34, 4), piece('run', 'seat', 'stools', 0, 3, 180, [3.2, 0.45, 0.76])]), ['run:1', 'run:2']],
  "a stage's rail": () => [room([piece('stage', 'surface', 'roundstage', 0, 4, 0, [2.7, 2.7, 1], { stools: 7 })]), ['stage:2', 'stage:4']],
  'nothing in front': () => [room([piece('s1', 'seat', 'artiststool', 0, 3, 180, [0.42, 0.42, 0.6])]), ['s1:0']],
};
const ORDER = ['stood', 'walk', 'face', 'sit', 'on', 'sat', 'off', 'rise', 'away'];

function run(name, L, seats) {
  const T1 = 0.5, T2 = 14, T3 = 27;
  const cast = seats.map((q, i) => { const [on, n] = q.split(':'); return { on, n: +n, si: L.seats.findIndex((s, j) => s.piece === on && !s.lie && L.seats.slice(0, j).filter((z) => z.piece === on && !z.lie).length === +n), who: { id: 'npc_' + name + i, name: 'N' + i, npc: true, sex: i % 2 ? 'male' : 'female' }, stand: { at: [3 - 5.6 * (i % 2), 0.9 + 0.9 * (i >> 1)], yaw: 0.4 }, seen: [], was: null, hip: [0, 0], slide: [0, 0, ''], grip: 0, low: 0, walked: 0, knee: Infinity, ring: 0, flat: 0, seat: 0, back: 0 }; });
  for (const c of cast) {
    if (c.si < 0) { fail.push(`${name}: no seat ${c.n} on ${c.on}`); return; }
    c.S = stoolOf(L, L.seats[c.si]); c.plan = stoolPlan(L, L.seats[c.si], c.stand.at);
    if (!c.S || !c.plan) { fail.push(`${name}: ${c.on} isn't ${c.S ? 'got onto' : 'a stool'}`); return; }
  }
  for (let f = 0; f <= T3 * FPS; f++) {
    const t = f / FPS, now = 1e5 + t * 1000, up = t >= T2;
    const bodies = roomBodies(L, cast.map((c) => (t < T1 || up ? { ...c.who, ...c.stand } : { ...c.who, posture: 'sitting', on: c.on, seat: c.si })), null, null, now, null, null);
    const recs = figurePeople(L, bodies, now / 1000, { level: 'hd' });
    for (const c of cast) {
      const i = bodies.findIndex((b) => b.id === c.who.id), b = bodies[i], m = recs[i]?.rows, seat = L.seats[c.si];
      if (!m || m.some((v) => !Number.isFinite(v))) { fail.push(`${name}: no body, or a NaN, at ${t.toFixed(2)} s`); return; }
      const ph = b.settle ? (b.settle.up ? 'rise' : 'sit') : b.spin ? (up ? 'off' : 'on') : b.clip === 'walk' ? (up ? 'away' : 'walk') : b.square ? 'face' : b.pose === 'sit' ? 'sat' : 'stood';
      if (c.seen[c.seen.length - 1] !== ph) c.seen.push(ph);
      const hips = of(m, 'pelvis', REST.pelvis), feet = feetOf(m), fl = Math.min(feet.L.low, feet.R.low), on = (q) => q < DOWN + (b.spin ? L.world(seat.u, seat.v, 0)[1] + 0.003 : fl);   // (on the turn the one foot that's down lifts for its step, so it's off the floor itself)
      if (b.clip === 'walk') c.walked = t;
      if (c.was) {
        const d = len(sub(hips, c.was.hips)); if (d > c.hip[0]) c.hip = [d, t, ph];
        if (t - c.walked > 0.7) for (const s of SIDES) if (on(feet[s].low) && c.was.on[s]) { const v = Math.hypot(feet[s].ball[0] - c.was.feet[s].ball[0], feet[s].ball[2] - c.was.feet[s].ball[2]) * FPS; if (v > c.slide[0]) c.slide = [v, t, ph]; }
        if (b.spin && c.was.spin) c.back = Math.max(c.back, -Math.sign(b.spin.d) * short((b.yaw || 0) - c.was.yaw));
      }
      if (fl < c.low) c.low = fl;
      c.was = { hips, feet, fl, on: { L: on(feet.L.low), R: on(feet.R.low) }, yaw: b.yaw || 0, spin: !!b.spin };
      if (b.reach?.k > 0.98) c.grip = Math.max(c.grip, len(sub(of(m, 'hand' + b.reach.side, pinchOf(b.reach.side === 'L' ? 1 : -1, 'pinch', 1)), b.reach.w)));
      // settled on it: a foot on the floor, a foot on the ring, the knees out of the bar
      if (ph === 'sat' && t > T2 - 3 && !up) sitsRight(L, seat, c.S, m, feet, (q, v) => { c[q] = q === 'knee' ? Math.min(c[q], v) : Math.max(c[q], v); });
      if (b.pose === 'stand' && t > T1) for (const pc of L.placed) {
        if (pc.arche === 'seat' && pc.form !== 'stools' ? Math.hypot(b.at[0] - pc.u, b.at[1] - pc.v) < 0.24 : pc.form === 'roundstage' ? Math.hypot(b.at[0] - pc.u, b.at[1] - pc.v) < pc.w / 2 : pc.form === 'bar' && Math.max(Math.abs(b.at[0] - pc.u) - pc.w / 2, Math.abs(b.at[1] - pc.v) - pc.d / 2) < 0.02) fail.push(`${name}: stood in ${pc.id} at ${t.toFixed(2)} s (${ph})`);
      }
      if (Math.abs(t - (T2 - 0.1)) < 1e-6 && (b.pose !== 'sit' || b.settle || b.spin || Math.hypot(b.at[0] - seat.u, b.at[1] - seat.v) > 1e-6 || Math.abs(short(b.yaw - roomYaw(L, ...seat.dir))) > 1e-6)) fail.push(`${name}: ${(T2 - T1).toFixed(0)} s after being told they aren't sat facing the way the seat does (${ph})`);
      if (f === T3 * FPS && (b.pose !== 'stand' || b.settle || b.spin || Math.hypot(b.at[0] - c.stand.at[0], b.at[1] - c.stand.at[1]) > 1e-6)) fail.push(`${name}: at the end they aren't back where they were told to be (${ph})`);
    }
  }
  for (const c of cast) {
    const want = ORDER.filter((p) => p !== 'face' && (c.plan.d || (p !== 'on' && p !== 'off')));
    let j = -1; for (const p of want) { const n = c.seen.indexOf(p, j + 1); if (n < 0) fail.push(`${name}: '${p}' isn't seen where it should be (${c.seen.join(' ')})`); else j = n; }
    if (c.hip[0] > HIP) fail.push(`${name}: the hips jump ${(c.hip[0] * 100).toFixed(1)} cm in a frame at ${c.hip[1].toFixed(2)} s (${c.hip[2]})`);
    if (c.slide[0] > SLIDE) fail.push(`${name}: a planted foot slides at ${c.slide[0].toFixed(2)} m/s at ${c.slide[1].toFixed(2)} s (${c.slide[2]})`);
    if (c.back > 1e-3) fail.push(`${name}: the turn goes back on itself by ${c.back.toFixed(3)}`);
    if (c.grip > GRIP) fail.push(`${name}: the hand is ${(c.grip * 100).toFixed(1)} cm off the bar's edge`);
    if (c.low < -0.03) fail.push(`${name}: a foot is ${(-c.low * 1000).toFixed(0)} mm under the floor`);
    judge(name, c);
    if (REPORT) console.log(`  ${name.padEnd(18)} from ${(c.plan.d * 57.3).toFixed(0).padStart(4)}°  hips ${(c.hip[0] * 100).toFixed(1)} (${c.hip[1].toFixed(2)} ${c.hip[2]})  slide ${c.slide[0].toFixed(2)} (${c.slide[1].toFixed(2)} ${c.slide[2]})  grip ${(c.grip * 100).toFixed(1)}  low ${(c.low * 1000).toFixed(0)} mm  seat ${(c.seat * 100).toFixed(1)}  flat ${(c.flat * 100).toFixed(1)}  ring ${(c.ring * 100).toFixed(1)}  knee ${(c.knee * 100).toFixed(1)}`);
  }
}
// the four things that make it a stool they're on: `put(what, metres)`
function sitsRight(L, seat, S, m, feet, put) {
  const at = L.world(seat.u, seat.v, 0), fwd = (() => { const q = L.world(seat.u + seat.dir[0], seat.v + seat.dir[1], 0), d = [q[0] - at[0], q[2] - at[2]], n = Math.hypot(...d); return [d[0] / n, d[1] / n]; })();
  const ahead = (p) => (p[0] - at[0]) * fwd[0] + (p[2] - at[2]) * fwd[1], [down, on] = feet.L.low < feet.R.low ? ['L', 'R'] : ['R', 'L'];
  put('flat', Math.abs(feet[down].low - at[1]));
  put('ring', Math.hypot(Math.max(0, Math.abs(Math.hypot(feet[on].arch[0] - at[0], feet[on].arch[2] - at[2]) - S.ring.r)), feet[on].arch[1] - at[1] - S.ring.y));
  // (the knee's skin is 6 cm ahead of the joint)
  put('knee', S.near - Math.max(ahead(of(m, 'shinL', REST.shinL)), ahead(of(m, 'shinR', REST.shinR))) - 0.06);
  // the hips are 0.10 above the seat of a chair 0.46 high, and a stool's the same above its own
  put('seat', Math.abs(of(m, 'pelvis', REST.pelvis)[1] - at[1] - (HIPS + S.lift)));
}
function judge(name, c) {
  if (c.flat > FLAT) fail.push(`${name}: the foot on the floor is ${(c.flat * 100).toFixed(1)} cm off it`);
  if (c.ring > RING) fail.push(`${name}: the other foot is ${(c.ring * 100).toFixed(1)} cm off the ring`);
  if (c.knee < -KNEE) fail.push(`${name}: a knee is ${(-c.knee * 100).toFixed(1)} cm into what's in front`);
  if (c.seat > SEATED) fail.push(`${name}: the hips are ${(c.seat * 100).toFixed(1)} cm off the seat`);
}
// the hips over the floor on a plain chair, drawn the same way
const HIPS = (() => { const L = room([piece('c', 'seat', 'chair', 0, 3, 180, [0.5, 0.5, 0.9])]), s = L.seats[0], b = roomBodies(L, [{ id: 'npc_c', name: 'C', npc: true, sex: 'male', posture: 'sitting', on: 'c', seat: 0 }], null, null, 1e5, null, null), m = figurePeople(L, b, 100, { level: 'hd' })[0].rows; return of(m, 'pelvis', REST.pelvis)[1] - L.world(s.u, s.v, 0)[1]; })();

for (const [name, make] of Object.entries(ROOMS)) run(name, ...make());

// every way of sitting on one, by thirty people, up against a bar and away from it, all through the day
{
  const seen = new Set();
  for (const gap of [0.26, 0.32, 0.45, 1.2]) for (const sex of ['male', 'female']) {
    const L = room([bar(gap), stool('s1', 0)]), s = L.seats.findIndex((q) => q.piece === 's1'), S = stoolOf(L, L.seats[s]), c = { knee: Infinity, ring: 0, flat: 0, seat: 0 };
    for (let n = 0; n < 15; n++) for (const t of [100, 700, 1900]) {
      const who = { id: 'npc_sat' + n, name: 'S', npc: true, sex, figure: { height: 1.55 + 0.03 * n }, posture: 'sitting', on: 's1', seat: s }, K = room([bar(gap), stool('s1', 0)]);
      seen.add(stoolSit(who.id, t, S.near).name);
      const m = figurePeople(K, roomBodies(K, [who], null, null, t * 1000, null, null), t, { level: 'hd' })[0].rows, one = { knee: Infinity, ring: 0, flat: 0, seat: 0 };
      sitsRight(K, K.seats[s], S, m, feetOf(m), (q, v) => { one[q] = v; });
      for (const q of ['ring', 'flat', 'seat']) c[q] = Math.max(c[q], one[q]);
      c.knee = Math.min(c.knee, one.knee);
    }
    judge(`sat ${(gap * 100).toFixed(0)} cm from a bar, ${sex}`, c);
    if (REPORT) console.log(`  sat ${gap} ${sex.padEnd(6)} seat ${(c.seat * 100).toFixed(1)}  flat ${(c.flat * 100).toFixed(1)}  ring ${(c.ring * 100).toFixed(1)}  knee ${(c.knee * 100).toFixed(1)}`);
  }
  for (const n of Object.keys(STOOL_SITS)) if (!seen.has(n)) fail.push(`nobody ever sits '${n}'`);
}
// told the other thing at any point in it, either way: on from where they are, and they end up where the server says
{
  const who = { id: 'npc_cut', name: 'Q', npc: true, sex: 'male' }, up = { ...who, at: [2.4, 1], yaw: 0 };
  for (const way of ['sit', 'rise']) for (let cut = 0.2; cut < 9; cut += 0.35) {
    const [L] = ROOMS['a bar'](), si = L.seats.findIndex((s) => s.piece === 's1'), sat = { ...who, posture: 'sitting', on: 's1', seat: si }, [A, C] = way === 'sit' ? [up, sat] : [sat, up], tag = `told to ${way === 'sit' ? 'get up' : 'sit'} ${cut.toFixed(2)} s into ${way === 'sit' ? 'sitting' : 'getting up'}`;
    let was = null, now = 5e5;
    const step = (told) => {
      now += 1000 / FPS;
      const q = roomBodies(L, [told], null, null, now, null, null)[0];
      if (was && was.pose === q.pose && Math.hypot(q.at[0] - was.at[0], q.at[1] - was.at[1]) > 0.09) fail.push(`${tag}: they jump ${Math.hypot(q.at[0] - was.at[0], q.at[1] - was.at[1]).toFixed(2)} m`);
      if (was && was.pose === 'sit' && q.pose === 'sit' && Math.abs(short(q.yaw - was.yaw)) > 0.15) fail.push(`${tag}: they jump round ${(Math.abs(short(q.yaw - was.yaw)) * 57.3).toFixed(0)}°`);
      was = q; return q;
    };
    step(A);
    for (let f = 0; f < cut * FPS; f++) step(C);
    let q; for (let f = 0; f < 15 * FPS; f++) q = step(A);
    const at = way === 'sit' ? up.at : [L.seats[si].u, L.seats[si].v];
    if (q.reach || q.settle || q.spin || q.pose !== (way === 'sit' ? 'stand' : 'sit') || Math.hypot(q.at[0] - at[0], q.at[1] - at[1]) > 1e-6) fail.push(`${tag}: fifteen seconds on they are not where they were told to be`);
  }
}
// boxed in on every side, there's nowhere to get on from and they're just sat on it
{
  const wall = (id, u, v, w, d) => piece(id, 'surface', 'counter', u, v, 0, [w, d, 1]);
  const L = room([bar(0.3), stool('s1', 0), wall('l', -0.6, 3, 0.6, 1.4), wall('r', 0.6, 3, 0.6, 1.4), wall('b', 0, 2.1, 2, 0.8)]), s = L.seats.find((q) => q.piece === 's1');
  if (!s) fail.push('the boxed-in room has no stool'); else if (stoolPlan(L, s, [2, 1])) fail.push('a stool boxed in on every side is got onto through a counter');
}
// the turn: all of it, one way, and the foot on the floor goes as far as the seat does
for (const d of [1.2, -1.6, Math.PI]) {
  let e = 0, g = 0;
  for (let p = 0; p <= 1.0001; p += 0.01) { const q = spinAt(Math.min(1, p), d); if (q.e < e - 1e-9 || q.g < g - 1e-9) fail.push(`a turn of ${d.toFixed(1)} goes back on itself`); e = q.e; g = q.g; }
  if (Math.abs(e - 1) > 1e-6 || Math.abs(g - 1) > 1e-6) fail.push(`a turn of ${d.toFixed(1)} doesn't go all the way`);
}
STOOL.on = false;
{ const [L] = ROOMS['a bar'](); if (stoolPlan(L, L.seats.find((s) => s.piece === 's1'), [2, 1])) fail.push('STOOL.on false: still got onto'); }
STOOL.on = true;

if (fail.length) { const f = [...new Set(fail)]; console.error(`room-stools: ${f.length} FAILED`); for (const x of f.slice(0, 40)) console.error('  ' + x); process.exit(1); }
console.log('room-stools: got onto from beside it, swivelled round on, and got off the same way');
