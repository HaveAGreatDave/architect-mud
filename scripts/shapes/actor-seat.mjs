// SITTING DOWN AND STANDING UP (client/game/js/panels/actor-seat.js): the move laid on a seated pose, played at 60
// frames a second both ways over several seated clips, a seat with a back and a raised one, and then through
// gl/room-people.js figurePeople as a room plays it, from stood in front of the seat to sat and back. Held to:
//
//   - sat is the seated pose to the last bit, and stood is a standing body: the hips over the feet at standing height,
//     the feet on a standing idle's footholds in front of the seat;
//   - the hips go one way: down and back sitting, up and forward standing, never more than HIP a frame, and they
//     never bob the other way by more than BOB;
//   - a foot on the floor doesn't slide (SLIDE metres a second), one foot or the other is always on the floor, and
//     neither goes through it; each foot leaves the floor once at most;
//   - the trunk leans over the feet through the middle of it, and no joint snaps (SNAP a frame);
//   - a seat's back (`fwd`) doesn't move where they stand, and a raised seat is climbed onto without a jump;
//   - through figurePeople, the body is one body: across the change of frame at either end the hips don't jump and the
//     planted feet don't slide.
//
// And how they're sat (ATTITUDES, sitAttitude):
//
//   - each person has three ways of sitting at most, off their id, keeps one for minutes and never the same one twice
//     running; a table or a plain chair only gets the ones that suit it; across people there's plenty of variety;
//   - every attitude, either way round, for a man and a woman, on several clips: the hips are as high over the floor as
//     on the plain seat (nobody rides up or sinks as they shift), every foot that's meant to be down is on the floor,
//     and the two legs aren't each other's mirror image;
//   - four people sat in a row through figurePeople don't share a pose, nor a pose and its mirror image.
//
//   node scripts/shapes/actor-seat.mjs [--report]
import { actorSkinAt, actorSeatMove, actorSitAttitude } from '../../client/game/js/panels/actor3d.js';
import { SEAT, seatCurves, seatLift, ATTITUDES, sitAttitude, SHIFT_S } from '../../client/game/js/panels/actor-seat.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const fail = [], B = {}, REST = {}, REPORT = process.argv.includes('--report');
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; REST[n] = p < 0 ? at : at.map((v, k) => v + REST[FIGURE_BONES[p][0]][k]); });
const SOLE = figureSole(), SIDES = ['L', 'R'];
const SLIDE = 0.12, DOWN = 0.006, UNDER = 0.004, HIP = 0.025, BOB = 0.012, SNAP = 0.3, FPS = 60;
// a joint's turn from its angles (local R = Rz·Rx·Ry, as actor3d.js fk builds it)
function rotOf(r, j) {
  const cx = Math.cos(r[j]), sx = Math.sin(r[j]), cy = Math.cos(r[j + 1]), sy = Math.sin(r[j + 1]), cz = Math.cos(r[j + 2]), sz = Math.sin(r[j + 2]);
  return [cz * cy - sz * sx * sy, -sz * cx, cz * sy + sz * sx * cy, sz * cy + cz * sx * sy, cz * cx, sz * sy - cz * sx * cy, -cx * sy, sx, cx * cy];
}

// what a skin says of the body: the hips, the head, and each foot's heel, ball and lowest point
function read(S) {
  const at = (n, b) => { const m = S[B[n]]; return [0, 1, 2].map((r) => m[r] * b[0] + m[4 + r] * b[1] + m[8 + r] * b[2] + m[12 + r]); };
  const feet = {};
  for (const sd of SIDES) {
    const pts = SOLE.map(([sz, sy]) => at((sz > REST.toeL[2] ? 'toe' : 'foot') + sd, [REST['toe' + sd][0], sy, sz]));
    feet[sd] = { low: Math.min(...pts.map((p) => p[1])), heel: at('foot' + sd, [REST['foot' + sd][0], 0, REST['foot' + sd][2] - 0.04]), ball: at('toe' + sd, REST['toe' + sd]) };
  }
  return { hips: at('pelvis', REST.pelvis), head: at('head', REST.head), feet };
}
// the move over `clip`, `up` or down, a row a frame; the floor is the lowest sole, as the host stands them
function play(clip, up, o = {}) {
  const out = [], n = Math.round((up ? SEAT.rise : SEAT.sit) * FPS);
  for (let f = 0; f <= n; f++) {
    const p = f / n;
    let pose = null;
    const S = actorSkinAt(clip, 0.3, { post: (P) => { actorSeatMove(P, p, { up, ...o }); pose = { r: P.r.slice(), root: P.root.slice() }; } });
    if (S.some((m) => m.some((v) => !Number.isFinite(v)))) { fail.push(`${clip}: a NaN at ${p.toFixed(2)}`); return null; }
    const q = read(S), floor = Math.min(q.feet.L.low, q.feet.R.low), rise = (o.lift || 0) * seatLift(p, up);
    out.push({ p, pose, floor, hips: [q.hips[0], q.hips[1] - floor + rise, q.hips[2] + (o.fwd || 0)], head: q.head, feet: Object.fromEntries(SIDES.map((s) => [s, { low: q.feet[s].low - floor + rise, heel: q.feet[s].heel, ball: q.feet[s].ball }])) });
  }
  return out;
}
function held(name, F, up, { stool = false } = {}) {
  if (!F) return;
  let slide = 0, air = 0, hip = 0, snap = 0, bob = 0, lean = 0;
  const lifts = { L: 0, R: 0 }, was = { L: false, R: false }, dt = (up ? SEAT.rise : SEAT.sit) / (F.length - 1);
  let best = up ? -Infinity : Infinity;
  for (let i = 1; i < F.length; i++) {
    const a = F[i - 1], b = F[i];
    for (const sd of SIDES) {
      if (a.feet[sd].low < DOWN && b.feet[sd].low < DOWN) for (const k of ['heel', 'ball']) slide = Math.max(slide, Math.hypot(b.feet[sd][k][0] - a.feet[sd][k][0], b.feet[sd][k][2] - a.feet[sd][k][2]) / dt);
      const upNow = b.feet[sd].low > 0.012;
      if (upNow && !was[sd]) lifts[sd]++;
      was[sd] = upNow;
    }
    if (!stool) air = Math.max(air, Math.min(b.feet.L.low, b.feet.R.low));
    hip = Math.max(hip, Math.hypot(...b.hips.map((v, k) => v - a.hips[k])));
    // the hips' height goes one way
    if (up) { bob = Math.max(bob, best - b.hips[1]); best = Math.max(best, b.hips[1]); } else { bob = Math.max(bob, b.hips[1] - best); best = Math.min(best, b.hips[1]); }
    for (const bn of ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'pelvis', 'spine', 'chest', 'uarmL', 'uarmR', 'farmL', 'farmR']) {
      // (the turn as a whole, not its angles: a seated thigh's angles swing about near gimbal lock while the thigh hardly
      // moves, and a knee bent past a right angle has two sets of angles)
      const j = B[bn] * 3, Ra = rotOf(a.pose.r, j), Rb = rotOf(b.pose.r, j);
      let tr = 0; for (let k = 0; k < 9; k++) tr += Ra[k] * Rb[k];
      snap = Math.max(snap, Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))));
    }
    lean = Math.max(lean, b.head[2] - b.hips[2]);
  }
  const stood = up ? F[F.length - 1] : F[0], sat = up ? F[0] : F[F.length - 1];
  const mid = [(stood.feet.L.heel[0] + stood.feet.R.heel[0] + stood.feet.L.ball[0] + stood.feet.R.ball[0]) / 4, (stood.feet.L.heel[2] + stood.feet.R.heel[2] + stood.feet.L.ball[2] + stood.feet.R.ball[2]) / 4];
  if (!stool && slide > SLIDE) fail.push(`${name}: a foot on the floor slides at ${slide.toFixed(3)} m/s (limit ${SLIDE})`);
  if (air > DOWN) fail.push(`${name}: both feet are off the floor (${(air * 1000).toFixed(1)} mm)`);
  // (onto a raised seat the feet leave the floor as the legs fold to it, and the hips ride that: looser)
  if (stool) bob = Math.max(0, bob - 0.06);
  if (hip > HIP) fail.push(`${name}: the hips move ${(hip * 1000).toFixed(1)} mm in a frame`);
  if (bob > BOB) fail.push(`${name}: the hips bob ${(bob * 1000).toFixed(1)} mm the wrong way`);
  if (snap > SNAP) fail.push(`${name}: a joint turns ${snap.toFixed(2)} rad in a frame`);
  if (lean < 0.18) fail.push(`${name}: the trunk never leans over the feet (head ${(lean * 100).toFixed(0)} cm ahead of the hips at most)`);
  for (const sd of SIDES) if (lifts[sd] > 1) fail.push(`${name}: the ${sd} foot leaves the floor ${lifts[sd]} times`);
  if (Math.hypot(stood.hips[0] - mid[0], stood.hips[2] - mid[1]) > 0.09) fail.push(`${name}: stood, the hips are ${(Math.hypot(stood.hips[0] - mid[0], stood.hips[2] - mid[1]) * 100).toFixed(0)} cm off the feet`);
  if (stood.hips[1] < 0.88) fail.push(`${name}: stood, the hips are only ${stood.hips[1].toFixed(2)} m up`);
  if (!stool && sat.hips[1] > stood.hips[1] - 0.2) fail.push(`${name}: sat is no lower than stood`);
  if (REPORT) console.log(`  ${name.padEnd(30)} slide ${(slide * 1000).toFixed(0).padStart(3)} mm/s  hips ${(hip * 1000).toFixed(1)} mm/frame, bob ${(bob * 1000).toFixed(1)} mm  joint ${snap.toFixed(2)} rad/frame  lean ${(lean * 100).toFixed(0)} cm  stood ${stood.hips[1].toFixed(3)} m, sat ${sat.hips[1].toFixed(3)} m`);
}

// ── the ends: sat is the clip's own, stood is where a standing body stands ──
const idle = read(actorSkinAt('idle', 0.3));
for (const clip of ['sitRest', 'sitRestWide', 'sitClasp', 'sitBack', 'sitCross', 'sitLeanWide']) {
  // (a leg crossed over is in the air sat: it comes down for the move and goes back up at the end, which isn't held to
  // the floor's rules. The move is played on the plain seat; this only has to end right.)
  const plain = clip !== 'sitCross';
  for (const up of [false, true]) {
    let own = null, got = null;
    actorSkinAt(clip, 0.3, { post: (P) => { own = { r: P.r.slice(), root: P.root.slice() }; actorSeatMove(P, up ? 0 : 1, { up }); got = { r: P.r.slice(), root: P.root.slice() }; } });
    const left = Math.max(...got.r.map((v, i) => Math.abs(v - own.r[i])), ...got.root.map((v, i) => Math.abs(v - own.root[i])));
    if (left > 1e-12) fail.push(`${clip}: sat, the pose is ${left.toExponential(1)} off the clip's own`);
    const F = play(clip, up);
    if (plain) held(`${clip} ${up ? 'up' : 'down'}`, F, up);
    if (!F || !plain) continue;
    // stood, each foot within a couple of centimetres of where a standing idle has it, SEAT.z in front of the seat
    const stood = up ? F[F.length - 1] : F[0], io = Math.min(idle.feet.L.low, idle.feet.R.low);
    for (const sd of SIDES) {
      const d = Math.hypot(stood.feet[sd].ball[0] - idle.feet[sd].ball[0] - actorSeatMove.stand[0], stood.feet[sd].ball[2] - idle.feet[sd].ball[2] - actorSeatMove.stand[1]);
      if (d > 0.025) fail.push(`${clip} ${up ? 'up' : 'down'}: stood, the ${sd} foot is ${(d * 100).toFixed(1)} cm off a standing idle's`);
    }
    if (Math.abs(stood.hips[1] - (idle.hips[1] - io)) > 0.04) fail.push(`${clip}: stood, the hips are ${((stood.hips[1] - idle.hips[1] + io) * 100).toFixed(1)} cm off a standing idle's`);
  }
}
// ── a seat with a back: stood, they're in the same place whatever it brings the frame forward by ──
{
  const A = play('sitRest', false), Bk = play('sitRest', false, { fwd: 0.12 });
  if (A && Bk) {
    const d = Math.hypot(A[0].hips[0] - Bk[0].hips[0], A[0].hips[2] - Bk[0].hips[2]);
    if (d > 1e-6) fail.push(`a seat's back moves where they stand by ${(d * 100).toFixed(1)} cm`);
    const e = Math.abs(Bk[Bk.length - 1].hips[2] - A[A.length - 1].hips[2] - 0.12);
    if (e > 1e-6) fail.push('sat, a seat with a back has them somewhere else');
  }
}
// ── a raised seat: up onto it with no jump, the feet coming up last ──
for (const up of [false, true]) held(`sitRest ${up ? 'up' : 'down'}, a stool`, play('sitRest', up, { lift: 0.3 }), up, { stool: true });
// ── the curves: stood at one end and sat at the other, and the frame's rise only at the seat's end ──
for (const up of [false, true]) {
  const a = seatCurves(up ? 1 : 0, up), b = seatCurves(up ? 0 : 1, up);
  if (a.e !== 0 || b.e !== 1 || Math.abs(a.lean) > 1e-3 || Math.abs(b.lean) > 0.01) fail.push(`the ${up ? 'stand-up' : 'sit-down'}'s curves don't end stood and sat`);
  if (seatLift(up ? 1 : 0, up) !== 0 || seatLift(up ? 0 : 1, up) !== 1) fail.push('a raised seat is not all the way up sat, or not on the floor stood');
}

// ── through figurePeople: stood in front of the seat, sat down, sat a while, got up and stood, as one body ──
{
  const { figurePeople } = await import('../../client/game/js/panels/gl/room-people.js');
  const L = { world: (u, v, y) => [u, y, v], r: [1, 0, 0], f: [0, 0, 1] }, by = [0, SEAT.z];
  for (const [sex, back] of [['female', null], ['male', 0.22]]) {
    const id = 'seat-gate-' + sex, base = { id, sculpt: true, sex, yaw: 0 }, T = [1, 1 + SEAT.sit, 2.2 + SEAT.sit, 2.2 + SEAT.sit + SEAT.rise, 3.4 + SEAT.sit + SEAT.rise], clip = sex === 'male' ? 'sitRestWide' : 'sitRest';
    const seat = { pose: 'sit', at: [0, 0], ...(back != null ? { back } : {}) };
    let was = null, hip = 0, slide = 0, under = 0, worstAt = 0;
    for (let f = 0; f <= T[4] * FPS; f++) {
      const t = f / FPS;
      const body = t < T[0] ? { ...base, pose: 'stand', at: by, square: true } : t < T[1] ? { ...base, ...seat, clip, settle: { p: (t - T[0]) / SEAT.sit, up: false } } : t < T[2] ? { ...base, ...seat, clip }
        : t < T[3] ? { ...base, ...seat, clip, settle: { p: (t - T[2]) / SEAT.rise, up: true } } : { ...base, pose: 'stand', at: by };
      const rec = figurePeople(L, [body], 100 + t, { level: 'hd' })[0];
      if (!rec?.rows || rec.rows.some((v) => !Number.isFinite(v))) { fail.push(`figurePeople, ${sex}: no body, or a NaN, at ${t.toFixed(2)} s`); break; }
      const at = (n, b) => { const o = B[n] * 12, m = rec.rows; return [0, 1, 2].map((r) => m[o + r * 4] * b[0] + m[o + r * 4 + 1] * b[1] + m[o + r * 4 + 2] * b[2] + m[o + r * 4 + 3]); };
      const now = { hips: at('pelvis', REST.pelvis), feet: Object.fromEntries(SIDES.map((sd) => [sd, { ball: at('toe' + sd, REST['toe' + sd]), low: Math.min(...SOLE.map(([sz, sy]) => at((sz > REST.toeL[2] ? 'toe' : 'foot') + sd, [REST['toe' + sd][0], sy, sz])[1])) }])) };
      if (was) {
        const d = Math.hypot(...now.hips.map((v, k) => v - was.hips[k]));
        if (d > hip) { hip = d; worstAt = t; }
        for (const sd of SIDES) {
          if (was.feet[sd].low < DOWN && now.feet[sd].low < DOWN) slide = Math.max(slide, Math.hypot(now.feet[sd].ball[0] - was.feet[sd].ball[0], now.feet[sd].ball[2] - was.feet[sd].ball[2]) * FPS);
          under = Math.max(under, -now.feet[sd].low);
        }
      }
      was = now;
    }
    if (hip > HIP) fail.push(`figurePeople, ${sex}: the hips jump ${(hip * 1000).toFixed(1)} mm in a frame at ${worstAt.toFixed(2)} s`);
    // (looser than a clip's own limit: a standing idle's relaxed foot is up on its ball, and comes down flat over the
    // first few frames of the move, a centimetre or so)
    if (slide > 0.45) fail.push(`figurePeople, ${sex}: a planted foot slides at ${slide.toFixed(3)} m/s`);
    if (under > 0.006) fail.push(`figurePeople, ${sex}: a foot goes ${(under * 1000).toFixed(1)} mm through the floor`);
    if (REPORT) console.log(`  figurePeople, ${sex.padEnd(18)} hips ${(hip * 1000).toFixed(1)} mm/frame (at ${worstAt.toFixed(2)} s)  slide ${(slide * 1000).toFixed(0)} mm/s  under ${(under * 1000).toFixed(1)} mm`);
  }
}

// ── how they're sat: who gets which ──
{
  const ids = Array.from({ length: 80 }, (_, i) => 'npc_gate_' + i * 37);
  const seenNames = new Set(), sides = new Set();
  for (const [j, id] of ids.entries()) {
    const male = j % 2 === 1, o = { home: j % 3 === 0, table: j % 5 === 0 && j % 3 !== 0, male }, mine = new Set();
    let last = null, since = 0, shortest = Infinity;
    for (let t = 0; t < 7200; t += 10) {
      const a = sitAttitude(id, 50000 + t, o), b = sitAttitude(id, 50000 + t, o), k = a.name + a.side;
      if (a.name !== b.name || a.side !== b.side) { fail.push(`${id}: asked twice at one moment, sat two ways`); break; }
      const A = ATTITUDES[a.name];
      if (!A) { fail.push(`${id}: sat as '${a.name}', which isn't one`); break; }
      if (o.table && !A.table) fail.push(`${id}: at a table, sat as ${a.name}`);
      if (A.home && !o.home) fail.push(`${id}: on a plain seat, sat as ${a.name}`);
      mine.add(a.name); seenNames.add(a.name); sides.add(a.side);
      if (last !== null && k !== last) { if (since > 0) shortest = Math.min(shortest, t - since); since = t; }
      last = k;
    }
    if (mine.size > 3) fail.push(`${id}: ${mine.size} ways of sitting, more than three`);
    if (shortest < SHIFT_S[0] - 10) fail.push(`${id}: shifted after ${shortest} s, sooner than ${SHIFT_S[0]}`);
    // their next and the one after are others of their own, for a host that won't have two alike
    const own = [0, 1, 2].map((bump) => sitAttitude(id, 50000, { ...o, bump }).name);
    if (!o.table && new Set(own).size < 3) fail.push(`${id}: bumped twice, still sat as ${own.join(', ')}`);
  }
  if (seenNames.size < Object.keys(ATTITUDES).length) fail.push(`only ${[...seenNames].join(', ')} of the attitudes are ever sat`);
  if (sides.size < 2) fail.push('everybody leads with the same side');
}
// ── how they're sat: each attitude as a pose ──
{
  const plain = read(actorSkinAt('sitRest', 0.3)), plainHips = plain.hips[1] - Math.min(plain.feet.L.low, plain.feet.R.low);
  for (const [name, A] of Object.entries(ATTITUDES)) for (const side of ['L', 'R']) for (const male of [false, true]) for (const clip of ['sitRest', 'sitPhone', 'sitLean']) {
    const who = `${name} ${side}${male ? ', a man' : ''}, ${clip}`;
    const S = actorSkinAt(male ? clip + 'Wide' : clip, 0.3, { post: (P) => actorSitAttitude(P, name, side, { male, arms: clip === 'sitRest' }) });
    if (S.some((m) => m.some((v) => !Number.isFinite(v)))) { fail.push(`${who}: a NaN`); continue; }
    const q = read(S), floor = Math.min(q.feet.L.low, q.feet.R.low), legs = (male && A.wide) || A.legs, lead = side, other = side === 'L' ? 'R' : 'L';
    if (Math.abs(q.hips[1] - floor - plainHips) > 0.008) fail.push(`${who}: the hips are ${((q.hips[1] - floor - plainHips) * 1000).toFixed(0)} mm off the plain seat's height`);
    for (const [sd, leg] of [[lead, legs[0]], [other, legs[1]]]) {
      const h = q.feet[sd].low - floor;
      if (!leg.up && h > DOWN) fail.push(`${who}: the ${sd} foot hangs ${(h * 1000).toFixed(0)} mm over the floor`);
      if (leg.up && h < 0.05) fail.push(`${who}: the ${sd} leg is crossed over, and its foot is on the floor`);
    }
    // lopsided: the left foot isn't the right one seen in a mirror
    const lop = Math.abs(q.feet.L.ball[0] + q.feet.R.ball[0]) + Math.abs(q.feet.L.ball[2] - q.feet.R.ball[2]) + Math.abs(q.feet.L.low - q.feet.R.low);
    if (lop < 0.03) fail.push(`${who}: the legs are mirror images of each other (${(lop * 100).toFixed(1)} cm)`);
  }
}
// ── how they're sat: four in a row don't share a pose, or a pose and its mirror ──
{
  const { figurePeople } = await import('../../client/game/js/panels/gl/room-people.js');
  const L = { world: (u, v, y) => [u, y, v], r: [1, 0, 0], f: [0, 0, 1] };
  for (const [row, home] of [[['npc_row_a', 'npc_row_b', 'npc_row_c', 'npc_row_d'], true], [['lab-7-0', 'lab-7-1', 'lab-7-2', 'lab-7-3'], false]]) {
    const bodies = row.map((id, i) => ({ id, sculpt: true, sex: i % 2 ? 'male' : 'female', pose: 'sit', at: [i * 0.9, 0], yaw: 0, attitude: true, clip: 'sitRest', ...(home ? { seat: { kind: 'sofa' } } : {}) }));
    let recs = null;
    for (let f = 0; f < 4; f++) recs = figurePeople(L, bodies, 300 + f / 60, { level: 'hd', now: 9e8 + f * 16 });
    const sig = recs.map((rec, i) => {
      const at = (n, b) => { const o = B[n] * 12, m = rec.rows; return [0, 1, 2].map((r) => m[o + r * 4] * b[0] + m[o + r * 4 + 1] * b[1] + m[o + r * 4 + 2] * b[2] + m[o + r * 4 + 3]); };
      const hips = at('pelvis', REST.pelvis), rel = (n) => at(n, REST[n]).map((v, k) => v - hips[k]);
      return { L: [rel('shinL'), rel('footL')], R: [rel('shinR'), rel('footR')], head: rel('head') };
    });
    const far = (a, b, flip) => { let d = 0; const pt = (p) => (flip ? [-p[0], p[1], p[2]] : p), A = flip ? { L: b.R, R: b.L, head: b.head } : b; for (const s of SIDES) for (let j = 0; j < 2; j++) d = Math.max(d, Math.hypot(...a[s][j].map((v, k) => v - pt(A[s][j])[k]))); return Math.max(d, Math.hypot(...a.head.map((v, k) => v - pt(A.head)[k]))); };
    for (let i = 0; i < sig.length; i++) for (let j = i + 1; j < sig.length; j++) {
      if (REPORT && !i && j === 1) console.log(`  a row of four: ${recs.map((r, k) => row[k]).join(', ')}`);
      if (far(sig[i], sig[j], false) < 0.08) fail.push(`${row[i]} and ${row[j]} are sat the same way`);
      if (far(sig[i], sig[j], true) < 0.08) fail.push(`${row[i]} and ${row[j]} are sat as each other's mirror image`);
    }
  }
}

// ── through a room: told they're sat, they walk to the seat, turn their back to it and sit; told they're up, they stand
// up and walk off (oneworld-people.js roomBodies), and it's one body all the way ──
{
  const { figurePeople } = await import('../../client/game/js/panels/gl/room-people.js');
  const { roomBodies, standBy } = await import('../../client/game/js/panels/oneworld-people.js');
  const { roomLayout } = await import('../../client/shared/room-layout.js');
  const sofa = { id: 'sofa1', name: 'a couch', arche: 'sofa', form: 'sofa', u: 0, v: 3, w: 2, d: 0.9, h: 0.85, turn: 0 };
  const L = roomLayout({ w: 5, d: 6, h: 2.6, face: 0 }, [sofa, { id: 'tbl', name: 'a table', arche: 'table', form: 'dining', u: -1.6, v: 1.2, w: 1, d: 1, h: 0.75, turn: 0 }]);
  const si = L.seats.findIndex((s) => s.piece === 'sofa1' && !s.lie), seat = L.seats[si];
  if (si < 0) fail.push('the test room has no seat on its sofa');
  else {
    if (!standBy(L, seat)) fail.push('the floor in front of a sofa in an open room counts as blocked');
    // (a seat with a table's edge where they'd stand has no room for it)
    const tb = L.placed.find((q) => q.id === 'tbl'), blocked = { ...seat, piece: 'x', u: tb.u, v: tb.v - tb.d / 2 - 0.3, dir: [0, 1] };
    if (standBy(L, { ...blocked, u: tb.u, v: tb.v - tb.d / 2 - 0.3 }) && tb.h > 0.5) fail.push('a chair pulled up to a table is stood in front of, in the table');
    // (something tall in the way: a counter where they'd stand)
    const Lc = roomLayout({ w: 5, d: 6, h: 2.6, face: 0 }, [sofa, { id: 'ctr', name: 'counter', form: 'tradecounter', arche: 'surface', u: seat.u + seat.dir[0] * 0.9, v: seat.v + seat.dir[1] * 0.9, w: 3, d: 0.8, h: 1.05, turn: 0 }]);
    const sc = Lc.seats.find((q) => q.piece === 'sofa1' && !q.lie), ctr = Lc.placed.find((q) => q.id === 'ctr');
    if (sc && ctr && Math.hypot(ctr.u - (sc.u + sc.dir[0] * 0.5), ctr.v - (sc.v + sc.dir[1] * 0.5)) < 0.5 && standBy(Lc, sc)) fail.push('a seat with a counter where they would stand is stood in front of, in the counter');
    const who = { id: 'npc_sitter', name: 'Sitter', npc: true, sex: 'female' }, stood = { ...who, at: [1.6, 1.4], yaw: 0.6 }, sat = { ...who, posture: 'sitting', on: 'sofa1', seat: si };
    const T1 = 0.8, T2 = 9, T3 = 15.5, seen = new Set(), FPSr = 60;
    let was = null, hip = 0, hipAt = 0, slide = 0, last = null, walked = -9;
    for (let f = 0; f <= T3 * FPSr; f++) {
      const t = f / FPSr, now = 50000 + t * 1000, people = [t < T1 || t >= T2 ? stood : sat];
      const body = roomBodies(L, people, null, null, now, null, null)[0];
      if (!body) { fail.push(`a room: nobody at ${t.toFixed(2)} s`); break; }
      seen.add(body.settle ? (body.settle.up ? 'rise' : 'sit') : body.clip === 'walk' ? (t < T2 ? 'walk to' : 'walk off') : body.square ? 'turn' : body.pose === 'sit' ? 'sat' : 'stood');
      last = body;
      const rec = figurePeople(L, [body], now / 1000, { level: 'hd' })[0];
      if (!rec?.rows || rec.rows.some((v) => !Number.isFinite(v))) { fail.push(`a room: no body, or a NaN, at ${t.toFixed(2)} s`); break; }
      const at = (n, b) => { const o = B[n] * 12, m = rec.rows; return [0, 1, 2].map((r) => m[o + r * 4] * b[0] + m[o + r * 4 + 1] * b[1] + m[o + r * 4 + 2] * b[2] + m[o + r * 4 + 3]); };
      const cur = { hips: at('pelvis', REST.pelvis), walk: body.clip === 'walk', feet: Object.fromEntries(SIDES.map((sd) => [sd, { ball: at('toe' + sd, REST['toe' + sd]), low: Math.min(...SOLE.map(([sz, sy]) => at((sz > REST.toeL[2] ? 'toe' : 'foot') + sd, [REST['toe' + sd][0], sy, sz])[1])) }])) };
      if (was) {
        const d = Math.hypot(...cur.hips.map((v, k) => v - was.hips[k]));
        if (d > hip) { hip = d; hipAt = t; }
        // (a walker's feet are the gait's, held by gaits.mjs, and a stop's are foot-lock.mjs's: here it's the standing,
        // turning and sitting that's watched)
        if (cur.walk) walked = t;
        if (!cur.walk && !was.walk && t - walked > 0.7) for (const sd of SIDES) if (was.feet[sd].low < DOWN && cur.feet[sd].low < DOWN) slide = Math.max(slide, Math.hypot(cur.feet[sd].ball[0] - was.feet[sd].ball[0], cur.feet[sd].ball[2] - was.feet[sd].ball[2]) * FPSr);
      }
      was = cur;
      if (Math.abs(t - (T2 - 0.05)) < 1e-6 && (body.pose !== 'sit' || body.settle || body.at[0] !== seat.u || body.at[1] !== seat.v)) fail.push('a room: eight seconds after being told, they are not sat on the seat');
    }
    for (const k of ['stood', 'walk to', 'turn', 'sit', 'sat', 'rise', 'walk off']) if (!seen.has(k)) fail.push(`a room: sitting down and getting up never showed '${k}'`);
    if (last && (last.pose !== 'stand' || last.settle || Math.hypot(last.at[0] - stood.at[0], last.at[1] - stood.at[1]) > 1e-6)) fail.push('a room: at the end they are not stood back where they were told to be');
    if (hip > 0.03) fail.push(`a room: the hips jump ${(hip * 1000).toFixed(1)} mm in a frame at ${hipAt.toFixed(2)} s`);
    if (slide > 0.25) fail.push(`a room: a planted foot slides at ${slide.toFixed(3)} m/s`);
    if (REPORT) console.log(`  a room, told to sit and to stand    hips ${(hip * 1000).toFixed(1)} mm/frame (at ${hipAt.toFixed(2)} s)  slide ${(slide * 1000).toFixed(0)} mm/s  saw ${[...seen].join(', ')}`);
    // a route given to somebody getting up waits for them to be on their feet, and starts in front of the seat
    const sb0 = standBy(L, seat);
    if (!(sb0.z >= SEAT.z && sb0.z <= 0.7)) fail.push(`a sofa is stood ${sb0.z} m in front of`);
    const r = { path: [[1.2, 1.6], [2, 1]], len: 1, ms: 900, t0: 80000 }, routes = new Map([[who.id, r]]);
    // (sat down, frame by frame: somebody still on their way to the seat has nothing to get up from)
    for (let ms = 66000; ms <= 79000; ms += 500) roomBodies(L, [sat], null, null, ms, null, null);
    const b0 = roomBodies(L, [{ ...who, at: [1.2, 1.6], yaw: 0, route: { path: r.path, ms: 900 } }], null, null, 80000, routes, null)[0];
    if (!b0?.settle?.up) fail.push('a room: sent somewhere while sat, they walk off without getting up');
    if (r.t0 < 80000 + SEAT.rise * 1000 - 1 || r.path.length !== 3) fail.push('a room: a route did not wait for them to stand, or does not start in front of the seat');
  }
}

if (fail.length) { console.error(`actor-seat: ${fail.length} FAILED`); for (const f of fail.slice(0, 40)) console.error('  ' + f); process.exit(1); }
console.log('actor-seat: sitting down and standing up are one path, feet planted, and sat is the seated pose itself');
