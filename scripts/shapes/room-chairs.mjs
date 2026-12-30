// A CHAIR PULLED UP TO A TABLE (client/game/js/panels/room-chairs.js), played through a room as the game plays it
// (oneworld-people.js roomBodies, then gl/room-people.js figurePeople) from both sides of several tables and chairs: told
// they're sat, somebody walks up beside the chair, draws it out, steps into the gap, sits and hitches it in; told they're
// up, it's the same backwards and the chair goes back. Held to:
//
//   - every part of it is seen, in order, and at the end of each way they're where the server says, with the chair put back;
//   - the chair never jumps: no more than CHAIR_V metres a second, and it doesn't move but in somebody's hands or under them;
//   - while it's drawn out or put back, the hand is on the back of it (GRIP), and while it's hitched in, the other hand is
//     on the table's edge;
//   - it's one body all through: no jump of the hips, no planted foot sliding, nobody through the floor;
//   - nobody stands in the table, or in the chair, and a chair with no room behind it isn't drawn out at all;
//   - two people sit down at one table at once, each with their own chair;
//   - somebody sent off half way leaves the chair to go back, and nobody's left holding it;
//   - the shader's rows (gl/slide-glsl.js) carry the piece's own number, and are null when every chair's home.
//
//   node scripts/shapes/room-chairs.mjs [--report]
//
// No DOM, no GL.
import { figurePeople } from '../../client/game/js/panels/gl/room-people.js';
import { roomBodies, chairsOut, standBy } from '../../client/game/js/panels/oneworld-people.js';
import { CHAIR, chairPlan, chairRows, hitch, pullAt } from '../../client/game/js/panels/room-chairs.js';
import { slideRows } from '../../client/game/js/panels/gl/slide-glsl.js';
import { pieceNo } from '../../client/game/js/panels/gl/room-chunk.js';
import { pinchOf } from '../../client/game/js/panels/gl/figure-hands.js';
import { roomLayout } from '../../client/shared/room-layout.js';
import { FT_M } from '../../client/shared/world-scale.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const fail = [], REPORT = process.argv.includes('--report');
const B = {}, REST = {};
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; REST[n] = p < 0 ? at : at.map((v, k) => v + REST[FIGURE_BONES[p][0]][k]); });
const SOLE = figureSole(), SIDES = ['L', 'R'], FPS = 30;
const HIP = 0.07, SLIDE = 0.5, GRIP = 0.09, CHAIR_V = 1.2, DOWN = 0.006;
const of = (m, n, b) => { const o = B[n] * 12; return [0, 1, 2].map((r) => m[o + r * 4] * b[0] + m[o + r * 4 + 1] * b[1] + m[o + r * 4 + 2] * b[2] + m[o + r * 4 + 3]); };
const len = (v) => Math.hypot(...v), sub = (a, b) => a.map((x, i) => x - b[i]);

const piece = (id, arche, u, v, turn, { form, w, d, h }) => ({ id, name: id, arche, form, dims: [w, d, h], spot: { at: [u, v], turn } });
const TABLES = { chess: { form: 'games', w: 0.9, d: 0.9, h: 0.64 }, dining: { form: 'dining', w: 1.8, d: 0.95, h: 0.75 } };
const CHAIRS = { plain: { form: 'chair', w: 0.55, d: 0.55, h: 0.9 }, narrow: { form: 'chair', w: 0.44, d: 0.48, h: 0.95 }, armchair: { form: 'armchair', w: 0.74, d: 0.72, h: 0.88 } };
const roomOf = (T, C, gap = 0.02) => { const o = T.d / 2 + C.d / 2 + gap - 0.06; return roomLayout({ w: 7, d: 7, h: 2.7, face: 0 }, [
  piece('tbl', 'table', 0, 3.5, 0, T), piece('near', 'seat', 0, 3.5 - o, 180, C), piece('far', 'seat', 0, 3.5 + o, 0, C)]); };
const ORDER = ['stood', 'walk', 'face', 'pull', 'round', 'square', 'sit', 'in', 'sat', 'out', 'rise', 'back', 'turn', 'put', 'off'];
const seatIn = (L, id) => L.seats.findIndex((s) => s.piece === id && !s.lie);

function run(name, L, ids, { quiet = false } = {}) {
  const T1 = 0.5, T2 = 13, T3 = 25, k = L.spec?.unit === 'ft' ? 1 / FT_M : 1;
  const cast = ids.map((id, i) => ({ piece: id, si: seatIn(L, id), who: { id: 'npc_' + name + i, name: 'N' + i, npc: true, sex: i ? 'male' : 'female' }, stand: { at: [2.4 - 4.8 * i, 1 + i], yaw: 0.4 }, seen: [], was: null, hip: [0, 0], slide: [0, 0, ''], grip: 0, edge: 0, low: 0, walked: -9 }));
  const chairs = new Map();
  for (const c of cast) {
    if (c.si < 0) { fail.push(`${name}: no seat on ${c.piece}`); return; }
    if (standBy(L, L.seats[c.si])) fail.push(`${name}: there's floor to stand in front of ${c.piece}, so this tests nothing`);
    if (!chairPlan(L, L.seats[c.si], c.stand.at)) { fail.push(`${name}: ${c.piece} can't be drawn out`); return; }
  }
  for (let f = 0; f <= T3 * FPS; f++) {
    const t = f / FPS, now = 1e5 + t * 1000;
    const bodies = roomBodies(L, cast.map((c) => (t < T1 || t >= T2 ? { ...c.who, ...c.stand } : { ...c.who, posture: 'sitting', on: c.piece, seat: c.si })), null, null, now, null, null);
    const out = chairsOut(L, now), rows = chairRows(L, out, pieceNo), recs = figurePeople(L, bodies, now / 1000, { level: 'hd' });
    for (const c of cast) {
      const i = bodies.findIndex((b) => b.id === c.who.id), b = bodies[i], m = recs[i]?.rows, seat = L.seats[c.si], own = L.placed.find((p) => p.id === c.piece);
      if (!m || m.some((v) => !Number.isFinite(v))) { fail.push(`${name}: no body, or a NaN, at ${t.toFixed(2)} s`); return; }
      const row = rows.find((q) => q.no === pieceNo(L, own)), e = row ? Math.hypot(row.dx, row.dz) : 0, was = chairs.get(c.piece) || 0;
      if (Math.abs(e - was) * FPS > CHAIR_V) fail.push(`${name}: the chair goes ${(Math.abs(e - was) * FPS).toFixed(2)} m/s at ${t.toFixed(2)} s`);
      if (Math.abs(e - was) > 1e-4 && !(b.reach?.k > 0.5) && !b.scoot) fail.push(`${name}: the chair moves on its own at ${t.toFixed(2)} s`);
      chairs.set(c.piece, e);
      const up = t >= T2;
      const ph = b.settle ? (b.settle.up ? 'rise' : 'sit') : b.scoot ? (b.scoot.up ? 'out' : 'in') : b.reach ? (up ? 'put' : 'pull') : b.clip === 'walk' ? (up ? (e > 0.05 ? 'back' : 'off') : e > 0.05 ? 'round' : 'walk') : b.square ? (up ? 'turn' : e > 0.05 ? 'square' : 'face') : b.pose === 'sit' ? 'sat' : 'stood';
      if (c.seen[c.seen.length - 1] !== ph) c.seen.push(ph);
      const hips = of(m, 'pelvis', REST.pelvis), feet = Object.fromEntries(SIDES.map((s) => [s, { ball: of(m, 'toe' + s, REST['toe' + s]), low: Math.min(...SOLE.map(([z, y]) => of(m, (z > REST.toeL[2] ? 'toe' : 'foot') + s, [REST['toe' + s][0], y, z])[1])) }]));
      // (off whichever foot is lower: a heel's sole isn't at nought sat down, and one foot's always on the floor)
      const fl = Math.min(feet.L.low, feet.R.low);
      if (b.clip === 'walk') c.walked = t;
      if (c.was) {
        const d = len(sub(hips, c.was.hips)); if (d > c.hip[0]) c.hip = [d, t, ph];
        if (t - c.walked > 0.7) for (const s of SIDES) if (feet[s].low < fl + DOWN && c.was.feet[s].low < c.was.fl + DOWN) { const v = Math.hypot(feet[s].ball[0] - c.was.feet[s].ball[0], feet[s].ball[2] - c.was.feet[s].ball[2]) * FPS; if (v > c.slide[0]) c.slide = [v, t, ph + ' ' + s]; }
      }
      for (const s of SIDES) if (feet[s].low < c.low) c.low = feet[s].low;
      c.was = { hips, feet, fl };
      // the hand that has hold of something, on it
      if (b.reach?.k > 0.98) {
        const sd = b.reach.side, P = of(m, 'hand' + sd, pinchOf(sd === 'L' ? 1 : -1, 'pinch', 1)), off = len(sub(P, b.reach.w));
        if (b.scoot) c.edge = Math.max(c.edge, off); else c.grip = Math.max(c.grip, off);
      }
      // nobody stood in the table, or in their own chair where it is now
      if (b.pose === 'stand' && t - T1 > 0) {
        const tb = L.placed.find((p) => p.id === 'tbl'), du = Math.abs(b.at[0] - tb.u) - tb.w / 2, dv = Math.abs(b.at[1] - tb.v) - tb.d / 2;
        if (Math.max(du, dv) < 0.02 * k) fail.push(`${name}: stood in the table at ${t.toFixed(2)} s (${ph})`);
      }
      if (Math.abs(t - (T2 - 0.1)) < 1e-6 && (b.pose !== 'sit' || b.settle || b.scoot || Math.hypot(b.at[0] - seat.u, b.at[1] - seat.v) > 1e-6 || e > 1e-6)) fail.push(`${name}: ${(T2 - T1).toFixed(0)} s after being told they aren't sat up to the table (${ph}, the chair ${e.toFixed(2)} m out)`);
      if (f === T3 * FPS && (b.pose !== 'stand' || b.settle || e > 1e-6 || Math.hypot(b.at[0] - c.stand.at[0], b.at[1] - c.stand.at[1]) > 1e-6)) fail.push(`${name}: at the end they aren't back where they were told to be, or the chair isn't home (${ph}, ${e.toFixed(2)} m out)`);
    }
    if (!out.length !== !slideRows(rows)) fail.push(`${name}: the shader's rows and the chairs disagree`);
  }
  for (const c of cast) {
    const seen = c.seen.filter((p) => ORDER.includes(p)), want = ORDER.filter((p) => p !== 'square' && p !== 'face' && p !== 'turn');
    for (const p of want) if (!seen.includes(p)) fail.push(`${name}: never saw '${p}' (${seen.join(' ')})`);
    if (c.hip[0] > HIP) fail.push(`${name}: the hips jump ${(c.hip[0] * 100).toFixed(1)} cm in a frame at ${c.hip[1].toFixed(2)} s (${c.hip[2]})`);
    if (c.slide[0] > SLIDE) fail.push(`${name}: a planted foot slides at ${c.slide[0].toFixed(2)} m/s at ${c.slide[1].toFixed(2)} s (${c.slide[2]})`);
    if (c.grip > GRIP) fail.push(`${name}: the hand is ${(c.grip * 100).toFixed(1)} cm off the chair's back`);
    if (c.edge > GRIP) fail.push(`${name}: the hand is ${(c.edge * 100).toFixed(1)} cm off the table's edge`);
    // (this outline is a plain shoe's; the body itself is stood on its own mesh's lowest point)
    if (c.low < -0.03) fail.push(`${name}: a foot is ${(-c.low * 1000).toFixed(0)} mm under the floor`);
    if (REPORT) console.log(`  ${name.padEnd(18)} hips ${(c.hip[0] * 100).toFixed(1)} cm (${c.hip[1].toFixed(2)} ${c.hip[2]})  slide ${c.slide[0].toFixed(2)} (${c.slide[1].toFixed(2)} ${c.slide[2]})  grip ${(c.grip * 100).toFixed(1)}  edge ${(c.edge * 100).toFixed(1)}  low ${(c.low * 1000).toFixed(0)} mm\n    ${c.seen.join(' ')}`);
  }
}
for (const [tn, T] of Object.entries(TABLES)) for (const [cn, C] of Object.entries(CHAIRS)) run(`${tn}/${cn}`, roomOf(T, C), tn === 'chess' && cn === 'plain' ? ['near', 'far'] : [cn === 'narrow' ? 'far' : 'near']);

// a chair backed against a wall has nowhere to go
{
  const L = roomLayout({ w: 5, d: 4, h: 2.7, face: 0 }, [piece('tbl', 'table', 0, 0.97, 0, { form: 'dining', w: 1.2, d: 0.9, h: 0.75 }), piece('near', 'seat', 0, 0.27, 180, { form: 'chair', w: 0.5, d: 0.5, h: 0.9 })]);
  const s = L.seats[seatIn(L, 'near')], p = L.placed.find((q) => q.id === 'near');
  if (!s || !p || p.v - p.d / 2 > 0.12) fail.push('the test room has no chair against its wall');
  else if (chairPlan(L, s, [2, 1])) fail.push('a chair with its back to the wall is drawn out through it');
}
// told the other thing at any point in it, either way: they carry on from where they are, the chair never jumps or is left
// out, nobody's thrown across the floor, and they end up where the server says
{
  const T = TABLES.chess, who = { id: 'npc_cut', name: 'Q', npc: true, sex: 'male' }, up = { ...who, at: [2.4, 1], yaw: 0 };
  for (const way of ['sit', 'rise']) for (let cut = 0.2; cut < 9; cut += 0.35) {
    const L = roomOf(T, CHAIRS.plain), si = seatIn(L, 'near'), sat = { ...who, posture: 'sitting', on: 'near', seat: si }, [A, C] = way === 'sit' ? [up, sat] : [sat, up], tag = `told to ${way === 'sit' ? 'get up' : 'sit'} ${cut.toFixed(2)} s into ${way === 'sit' ? 'sitting down' : 'getting up'}`;
    let e = 0, was = null, now = 5e5;
    const step = (told) => {
      now += 1000 / FPS;
      const q = roomBodies(L, [told], null, null, now, null, null)[0], o = chairsOut(L, now)[0], n = o ? o.e * o.plan.d : 0;
      if (Math.abs(n - e) * FPS > CHAIR_V) fail.push(`${tag}: the chair jumps ${(Math.abs(n - e) * 100).toFixed(0)} cm`);
      if (was && was.pose === q.pose && Math.hypot(q.at[0] - was.at[0], q.at[1] - was.at[1]) > 0.09) fail.push(`${tag}: they jump ${Math.hypot(q.at[0] - was.at[0], q.at[1] - was.at[1]).toFixed(2)} m`);
      e = n; was = q; return q;
    };
    step(A);
    for (let f = 0; f < cut * FPS; f++) step(C);
    let q; for (let f = 0; f < 15 * FPS; f++) q = step(A);
    const at = way === 'sit' ? up.at : [L.seats[si].u, L.seats[si].v];
    if (e > 0 || q.reach || q.settle || q.scoot || q.pose !== (way === 'sit' ? 'stand' : 'sit') || Math.hypot(q.at[0] - at[0], q.at[1] - at[1]) > 1e-6) fail.push(`${tag}: fifteen seconds on, ${e > 0 ? 'the chair is still out' : 'they are not where they were told to be'}`);
  }
  // and gone from the room with it out: it goes back by itself
  const L = roomOf(T, CHAIRS.plain), si = seatIn(L, 'near'); let now = 9e5, most = 0;
  for (let f = 0; f < 6 * FPS; f++) { now += 1000 / FPS; roomBodies(L, [f < 3 ? up : { ...who, posture: 'sitting', on: 'near', seat: si }], null, null, now, null, null); most = Math.max(most, chairsOut(L, now)[0]?.e || 0); if (most > 0.9) break; }
  if (!(most > 0.9)) fail.push('gone half way: the chair never came out');
  for (let f = 0; f < 2 * FPS; f++) { now += 1000 / FPS; roomBodies(L, [], null, null, now, null, null); chairsOut(L, now); }
  if (chairsOut(L, now).length) fail.push('gone half way: the chair is left out');
}
// the curves: out and home exactly, one way only
for (const [n, at] of [['pull', (p) => pullAt(p).e], ['put', (p) => 1 - pullAt(p, true).e], ['hitch', (p) => hitch(p).e]]) {
  let was = 0; if (Math.abs(at(0)) > 1e-9 || Math.abs(at(1) - 1) > 1e-9) fail.push(`${n}: doesn't go all the way`);
  for (let p = 0; p <= 1; p += 0.01) { if (at(p) < was - 1e-9) fail.push(`${n}: goes back on itself`); was = at(p); }
}
CHAIR.on = false;
{ const L = roomOf(TABLES.chess, CHAIRS.plain); if (chairPlan(L, L.seats[seatIn(L, 'near')], [2, 1])) fail.push('CHAIR.on false: still drawn out'); }
CHAIR.on = true;

if (fail.length) { const f = [...new Set(fail)]; console.error(`room-chairs: ${f.length} FAILED`); for (const x of f.slice(0, 40)) console.error('  ' + x); process.exit(1); }
console.log('room-chairs: drawn out, sat in and hitched up to the table, and put back after');
