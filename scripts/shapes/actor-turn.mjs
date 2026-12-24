// TURNING ON THE SPOT (client/game/js/panels/actor-turn.js): somebody stood still and asked to face another way, as
// gl/room-people.js figurePeople turns them. The plan (turnNow) and its feet on a pose (actor3d.js actorTurnFeet) are
// played at 60 frames a second over several standing clips and held to:
//
//   - a small change (under TURN.most) lifts no foot at first: the chest takes it, and the feet shuffle round only
//     after TURN.hold; a big one steps at once, two steps to 70 degrees, three to 140, four to a half turn;
//   - a foot on the floor doesn't slide (SLIDE metres a second, actor-feet.mjs's own limit), one foot or the other is
//     always on the floor, and neither goes through it;
//   - each foot ends pointing where it was asked to, the hips face the new way, the chest is square on them again and
//     the pose is the clip's own to the last bit;
//   - the hips never jump and no leg joint snaps (JUMP, SNAP a frame);
//   - the chest leads: part-way through a long turn it's ahead of the hips, and never more than TURN.twist ahead;
//   - it's a function of the change and the clock: played at 30 frames a second, or with every frame drawn twice, the
//     answer at the same moment is the same;
//   - a walker's heading follows a corner without a step, and stopping, they stand a beat before they turn to face.
//
//   node scripts/shapes/actor-turn.mjs [--report]
import { actorSkinAt, actorTurnFeet } from '../../client/game/js/panels/actor3d.js';
import { TURN, turnState, turnNow } from '../../client/game/js/panels/actor-turn.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const fail = [], B = {}, REST = {}, REPORT = process.argv.includes('--report'), DEG = Math.PI / 180;
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; REST[n] = p < 0 ? at : at.map((v, k) => v + REST[FIGURE_BONES[p][0]][k]); });
const SOLE = figureSole(), SIDES = ['L', 'R'], NB = FIGURE_BONES.length * 3;
const SLIDE = 0.12, DOWN = 0.006, UNDER = 0.004, JUMP = 0.012, SNAP = 0.3;
const TWIST = [['spine', 0.3], ['chest', 0.4], ['neck', 0.3]];
const DUR = { idle: 6, talk: 4, listen: 5, wait: 6, idleMocap: 10 };

// One person on `clip`, asked to face `asks` ([[seconds, radians], …]) over `secs`, at `fps`; `twice` draws every
// frame twice. Returns a row a frame: the plan, each foot's sole in the world, the hips and the pose.
function play(clip, asks, secs, { fps = 60, twice = false, walking = () => false, seed = 0.5 } = {}) {
  const st = turnState(), out = [];
  for (let f = 0; f <= secs * fps; f++) {
    const t = 10 + f / fps, yaw = asks.reduce((y, [at, a]) => (t - 10 >= at ? a : y), 0);
    let tn = null, pose = null, own = null;
    for (let n = 0; n < (twice ? 2 : 1); n++) {
      tn = turnNow(st, yaw, t, { walking: walking(t - 10), seed });
      const S = actorSkinAt(clip, (t / (DUR[clip] || 6)) % 1, { post: (P) => {
        own = { r: P.r.slice(), root: P.root.slice() };
        if (tn.spin) actorTurnFeet(P, tn);
        for (const [b, k] of TWIST) P.r[B[b] * 3 + 1] += tn.tw * k;
        pose = { r: P.r.slice(), root: P.root.slice() };
      } });
      if (S.some((m) => m.some((v) => !Number.isFinite(v))) || !Number.isFinite(tn.h + tn.tw)) { fail.push(`${clip}: a NaN at ${(t - 10).toFixed(2)} s`); return null; }
      // the figure's frame stood in the world at the hips' heading: +x their left, +z ahead
      const c = Math.cos(tn.h), s = Math.sin(tn.h), world = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z];
      const at = (n, b) => { const m = S[B[n]]; return world([0, 1, 2].map((r) => m[r] * b[0] + m[4 + r] * b[1] + m[8 + r] * b[2] + m[12 + r])); };
      const feet = {};
      for (const sd of SIDES) {
        const pts = SOLE.map(([sz, sy]) => at((sz > REST.toeL[2] ? 'toe' : 'foot') + sd, [REST['toe' + sd][0], sy, sz]));
        const heel = at('foot' + sd, [REST['foot' + sd][0], 0, REST['foot' + sd][2] - 0.04]), ball = at('toe' + sd, REST['toe' + sd]);
        feet[sd] = { low: Math.min(...pts.map((p) => p[1])), heel, ball, head: Math.atan2(ball[0] - heel[0], ball[2] - heel[2]) };
      }
      const hips = at('pelvis', REST.pelvis);
      if (n === (twice ? 1 : 0)) out.push({ t: t - 10, tn, feet, hips, pose, own });
    }
  }
  return out;
}
const short = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
// how many times a foot leaves the floor and comes back, over rows `F`
function lifts(F, floor) {
  let n = 0;
  for (const sd of SIDES) { let up = false; for (const q of F) { const u = q.feet[sd].low - floor > 0.012; if (u && !up) n++; up = u; } }
  return n;
}
function held(name, F, { want = null, steps = null, from = 0 } = {}) {
  if (!F) return;
  const floor = Math.min(F[0].feet.L.low, F[0].feet.R.low), dt = F[1].t - F[0].t;
  let slide = 0, under = 0, air = 0, jump = 0, snap = 0, lead = 0, most = 0;
  for (let i = 1; i < F.length; i++) {
    const a = F[i - 1], b = F[i];
    for (const sd of SIDES) {
      const fa = a.feet[sd], fb = b.feet[sd];
      if (fa.low - floor < DOWN && fb.low - floor < DOWN) for (const k of ['heel', 'ball']) slide = Math.max(slide, Math.hypot(fb[k][0] - fa[k][0], fb[k][2] - fa[k][2]) / dt);
      under = Math.max(under, floor - fb.low);
    }
    air = Math.max(air, Math.min(b.feet.L.low, b.feet.R.low) - floor);
    jump = Math.max(jump, Math.hypot(...b.hips.map((v, k) => v - a.hips[k])));
    for (const bn of ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']) for (let k = 0; k < 3; k++) snap = Math.max(snap, Math.abs(short(b.pose.r[B[bn] * 3 + k] - a.pose.r[B[bn] * 3 + k])));
    most = Math.max(most, Math.abs(b.tn.tw));
    if (want != null && b.t > from) lead = Math.max(lead, Math.abs(Math.abs(want) > 179 * DEG ? b.tn.tw : Math.max(0, b.tn.tw * Math.sign(want))));
  }
  const end = F[F.length - 1], n = lifts(F, floor);
  if (slide > SLIDE) fail.push(`${name}: a foot on the floor slides at ${slide.toFixed(3)} m/s (limit ${SLIDE})`);
  if (under > UNDER) fail.push(`${name}: a foot goes ${(under * 1000).toFixed(1)} mm through the floor`);
  if (air > DOWN) fail.push(`${name}: both feet are off the floor (${(air * 1000).toFixed(1)} mm)`);
  if (jump > JUMP) fail.push(`${name}: the hips jump ${(jump * 1000).toFixed(1)} mm in a frame`);
  if (snap > SNAP) fail.push(`${name}: a leg joint turns ${snap.toFixed(2)} rad in a frame`);
  if (most > TURN.twist + 1e-6) fail.push(`${name}: the chest is ${(most / DEG).toFixed(0)} degrees off the hips`);
  if (steps != null && n !== steps) fail.push(`${name}: ${n} steps, not ${steps}`);
  if (want != null) {
    if (Math.abs(short(end.tn.h - want)) > 0.5 * DEG) fail.push(`${name}: the hips end ${(short(end.tn.h - want) / DEG).toFixed(1)} degrees off`);
    if (Math.abs(end.tn.tw) > 1 * DEG) fail.push(`${name}: the chest ends ${(end.tn.tw / DEG).toFixed(1)} degrees off the hips`);
    for (const sd of SIDES) { const off = short(end.feet[sd].head - F[0].feet[sd].head - want); if (Math.abs(off) > 1 * DEG) fail.push(`${name}: the ${sd} foot ends ${(off / DEG).toFixed(1)} degrees off`); }
    const left = Math.max(...end.pose.r.map((v, i) => Math.abs(v - end.own.r[i])), ...end.pose.root.map((v, i) => Math.abs(v - end.own.root[i])));
    if (left > 1e-9) fail.push(`${name}: settled, the pose is ${left.toExponential(1)} off the clip's own`);
  }
  if (REPORT) console.log(`  ${name.padEnd(34)} steps ${n}  slide ${(slide * 1000).toFixed(0).padStart(3)} mm/s  hips ${(jump * 1000).toFixed(1)} mm/frame  joint ${snap.toFixed(2)} rad/frame  chest leads ${(lead / DEG).toFixed(0)}`);
  return { n, lead };
}

// ── a turn of each size, both ways, on several clips ──
const STEPS = [[50, 2], [70, 2], [90, 3], [120, 3], [150, 4], [180, 4]];
for (const clip of ['idle', 'talk', 'listen', 'idleMocap']) {
  for (const [deg, steps] of STEPS) for (const sg of [1, -1]) {
    if (deg === 180 && sg < 0) continue;
    const want = sg * deg * DEG, r = held(`${clip} ${sg * deg}`, play(clip, [[0.5, want]], 4), { want, steps });
    if (r && deg >= 120 && r.lead < 15 * DEG) fail.push(`${clip} ${sg * deg}: the chest never leads the hips (${(r.lead / DEG).toFixed(0)} degrees)`);
  }
}
// ── a small one: the chest alone, then the feet after the wait ──
for (const deg of [20, -30]) {
  const want = deg * DEG, F = play('idle', [[0.5, want]], 7);
  held(`idle ${deg}, shuffled round`, F, { want, steps: 2 });
  const early = F.filter((q) => q.t < 0.5 + TURN.hold[0] - 0.05), floor = Math.min(F[0].feet.L.low, F[0].feet.R.low);
  if (lifts(early, floor)) fail.push(`idle ${deg}: a foot lifted before the wait was up`);
  const at1 = F.find((q) => q.t >= 1.6);
  if (Math.abs(at1.tn.tw - TURN.twist * Math.tanh(want / TURN.twist)) > 1 * DEG) fail.push(`idle ${deg}: a second on, the chest has ${(at1.tn.tw / DEG).toFixed(1)} of it`);
  if (Math.abs(at1.tn.h) > 1e-9) fail.push(`idle ${deg}: the hips moved with the feet still`);
}
// under TURN.settle nothing ever steps
{ const F = play('idle', [[0.5, 10 * DEG]], 7), floor = Math.min(F[0].feet.L.low, F[0].feet.R.low); if (lifts(F, floor)) fail.push('idle 10: a foot lifted for a turn the chest takes'); }

// ── asked again part-way round: on round the same way, back the other way, and followed a little at a time ──
held('idle 90 then 170', play('idle', [[0.5, 90 * DEG], [0.9, 170 * DEG]], 5), { want: 170 * DEG });
held('idle 120 then back', play('idle', [[0.5, 120 * DEG], [1.0, 0]], 5), { want: 0 });
{
  // somebody followed round a quarter turn over two seconds, a little every frame (who they're talking to walking by)
  const asks = []; for (let i = 0; i <= 120; i++) asks.push([0.5 + i / 60, (i / 120) * 90 * DEG]);
  held('idle followed to 90', play('idle', asks, 8), { want: 90 * DEG });
}

// ── the same whatever the frame rate, and drawn twice ──
{
  const asks = [[0.5, 130 * DEG], [1.5, 60 * DEG]], A = play('idle', asks, 4), Bh = play('idle', asks, 4, { fps: 30 }), C = play('idle', asks, 4, { twice: true });
  let worst = 0, twice = 0;
  for (const q of Bh) { const p = A.find((x) => Math.abs(x.t - q.t) < 1e-6); if (p) worst = Math.max(worst, Math.abs(p.tn.h - q.tn.h), Math.abs(p.tn.tw - q.tn.tw), ...q.pose.r.map((v, i) => Math.abs(v - p.pose.r[i]))); }
  A.forEach((p, i) => { twice = Math.max(twice, Math.abs(p.tn.h - C[i].tn.h), Math.abs(p.tn.tw - C[i].tn.tw), ...p.pose.r.map((v, k) => Math.abs(v - C[i].pose.r[k]))); });
  if (worst > 1e-9) fail.push(`at 30 frames a second the turn is ${worst.toExponential(1)} off the one at 60`);
  if (twice > 1e-12) fail.push(`drawn twice in a frame the turn is ${twice.toExponential(1)} off`);
}

// ── walking: a corner is turned through with no step, and stopping they stand a beat and then turn to face ──
{
  const F = play('idle', [[0.5, 90 * DEG]], 2, { walking: () => true });
  if (F.some((q) => q.tn.spin)) fail.push('a walker stepped round a corner');
  const at = (s) => F.find((q) => q.t >= s).tn.h;
  if (Math.abs(at(0.52)) > 30 * DEG) fail.push('a walker snapped round a corner');
  if (Math.abs(at(1.1) - 90 * DEG) > 1 * DEG) fail.push(`a walker is ${((at(1.1) - 90 * DEG) / DEG).toFixed(1)} degrees off its path 0.6 s after a corner`);
  let rate = 0; for (let i = 1; i < F.length; i++) rate = Math.max(rate, Math.abs(F[i].tn.h - F[i - 1].tn.h) * 60);
  if (rate > 9) fail.push(`a walker's heading turns at ${rate.toFixed(1)} rad/s`);
}
{
  const F = play('idle', [[1, 100 * DEG]], 5, { walking: (t) => t < 1 }), floor = Math.min(F[0].feet.L.low, F[0].feet.R.low);
  held('stopped, then faced 100', F, { want: 100 * DEG, steps: 3 });
  if (lifts(F.filter((q) => q.t < 1 + TURN.stop - 0.02), floor)) fail.push('stopping, a foot stepped round before they had stood');
}

if (fail.length) { console.error(`actor-turn: ${fail.length} FAILED`); for (const f of fail.slice(0, 40)) console.error('  ' + f); process.exit(1); }
console.log('actor-turn: turns on the spot step, plant and settle; small ones are the chest\'s; the plan is the clock\'s alone');
