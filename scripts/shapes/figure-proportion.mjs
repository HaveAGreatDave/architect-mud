// PROPORTIONS: a person's own leg and torso length (client/game/js/panels/figure-proportion.js), laid on the posed
// bones by gl/room-people.js stance. Held to:
//
//   - every bone row is a turn, one scale and a stretch along bind Y, and nothing else: gl/figure-hd.js skins with
//     dual quaternions and reads the scale off the first column and the stretch off the second, so a sheared row
//     comes out bent on screen however right it is here (diamond/figure-rig.js says how that went once)
//   - the joints still meet: the thigh's knee is the shin's, the shin's ankle the foot's
//   - standing or walking, the feet are where they were at 1 and 1, so a stride and a planted foot don't move;
//     longer legs only raise the hips and the crown
//   - sitting, the hips stay on the seat
//   - lying, the head stays on the pillow
//   - 1 and 1 is the figure as it was, and a roll, a build's legLen and flags.figure all reach the key
//
//   node scripts/shapes/figure-proportion.mjs
//
// No DOM, no GL: it poses people with figurePeople, as the room does.
import { figurePeople } from '../../client/game/js/panels/gl/room-people.js';
import { proportionOf, PROPORTION } from '../../client/game/js/panels/figure-proportion.js';
import { FIGURE_BONES, SCULPT_BUILDS } from '../../client/game/js/panels/figure.js';

let fails = 0, checks = 0;
const check = (ok, what) => { checks++; if (!ok) { fails++; console.log('  FAIL ' + what); } };
const L = { world: (u, v, y) => [u, y, v], r: [1, 0, 0], f: [0, 0, 1] };
const BI = Object.fromEntries(FIGURE_BONES.map((b, i) => [b[0], i]));
const JNT = [];
FIGURE_BONES.forEach(([, p, o], i) => { JNT[i] = p < 0 ? o.slice() : [JNT[p][0] + o[0], JNT[p][1] + o[1], JNT[p][2] + o[2]]; });
// a bind point through bone b's row
const at = (R, b, p) => [0, 1, 2].map((r) => { const o = b * 12 + r * 4; return R[o] * p[0] + R[o + 1] * p[1] + R[o + 2] * p[2] + R[o + 3]; });
const col = (R, b, c) => [R[b * 12 + c], R[b * 12 + 4 + c], R[b * 12 + 8 + c]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const pose = (body, legLen, torsoLen, t = 0.4) => figurePeople(L, [{ id: 'prop-' + body.id, at: [0, 0], yaw: 0, sculpt: true, ...body, legLen, torsoLen }], t, { level: 'hd' })[0];

const PEOPLE = [{ id: 1, sex: 'male' }, { id: 2, sex: 'female' }, { id: 3, sex: 'male', build: 'stocky' }];
const STANDING = [{ pose: 'stand' }, { pose: 'stand', clip: 'walk', phase: 0.3 }, { pose: 'stand', clip: 'walk', phase: 0.8 }, { pose: 'stand', clip: 'tpose' }];
const SIDES = ['L', 'R'];

for (const who of PEOPLE) {
  for (const how of STANDING) {
    const tag = `${who.sex}${who.build ? ' ' + who.build : ''} ${how.clip || how.pose}${how.phase != null ? '@' + how.phase : ''}`;
    const a = pose({ ...who, ...how }, 1, 1), b = pose({ ...who, ...how }, 1.18, 0.9);
    for (const R of [a.rows, b.rows]) {
      // every row a turn, one scale and a stretch along Y
      let worst = 0;
      for (let k = 0; k < FIGURE_BONES.length; k++) {
        const c0 = col(R, k, 0), c1 = col(R, k, 1), c2 = col(R, k, 2), s0 = Math.hypot(...c0), s1 = Math.hypot(...c1), s2 = Math.hypot(...c2);
        worst = Math.max(worst, Math.abs(dot(c0, c1)) / (s0 * s1), Math.abs(dot(c0, c2)) / (s0 * s2), Math.abs(dot(c1, c2)) / (s1 * s2), Math.abs(s2 / s0 - 1));
      }
      check(worst < 1e-3, `${tag}: a bone row isn't a turn, a scale and a stretch along Y (off by ${worst.toFixed(5)})`);
    }
    for (const s of SIDES) {
      const R = b.rows, th = BI['thigh' + s], sh = BI['shin' + s], ft = BI['foot' + s];
      check(dist(at(R, th, JNT[sh]), at(R, sh, JNT[sh])) < 0.002, `${tag}: the ${s} knee comes apart (${(dist(at(R, th, JNT[sh]), at(R, sh, JNT[sh])) * 1000).toFixed(1)} mm)`);
      check(dist(at(R, sh, JNT[ft]), at(R, ft, JNT[ft])) < 0.002, `${tag}: the ${s} ankle comes apart (${(dist(at(R, sh, JNT[ft]), at(R, ft, JNT[ft])) * 1000).toFixed(1)} mm)`);
      // the foot where it was: its ankle and its toe
      for (const [bone, j] of [[ft, JNT[ft]], [BI['toe' + s], JNT[BI['toe' + s]]]]) {
        const d = dist(at(a.rows, bone, j), at(R, bone, j));
        check(d < 0.004, `${tag}: the ${s} foot moved ${(d * 1000).toFixed(1)} mm with longer legs`);
      }
    }
    const up = at(b.rows, BI.head, JNT[BI.head])[1] - at(a.rows, BI.head, JNT[BI.head])[1];
    check(up > 0.05, `${tag}: longer legs and a shorter waist should raise the head (it went ${(up * 100).toFixed(1)} cm)`);
  }
  // sitting: the hips on the seat
  {
    const a = pose({ ...who, pose: 'sit' }, 1, 1), b = pose({ ...who, pose: 'sit' }, 1.18, 0.9);
    const d = dist(at(a.rows, BI.pelvis, JNT[BI.pelvis]), at(b.rows, BI.pelvis, JNT[BI.pelvis]));
    check(d < 0.004, `${who.sex} sitting: the hips moved ${(d * 1000).toFixed(1)} mm with longer legs`);
  }
  // lying: the head on the pillow (somebody who was never sat: the one above is still easing out of the chair)
  {
    const bed = { ...who, id: who.id + '-lying', pose: 'lie', at: [0, 0], head: [1, 0] }, a = pose(bed, 1, 1), b = pose(bed, 1.18, 1);
    const d = dist(at(a.rows, BI.head, JNT[BI.head]), at(b.rows, BI.head, JNT[BI.head]));
    check(d < 0.01, `${who.sex} lying: the head moved ${(d * 1000).toFixed(1)} mm with longer legs`);
  }
}

// 1 and 1 is the old figure: the key's lengths change the pose and nothing else, and at 1 they change nothing
{
  const a = pose({ id: 9, sex: 'male', pose: 'stand', clip: 'walk', phase: 0.5 }, 1, 1);
  check(a.key.legLen === 1 && a.key.torsoLen === 1, 'a body\'s legLen and torsoLen reach the key');
}
// the roll
{
  const R = (n) => ((n * 2654435761) % 1000) / 1000;
  const p = proportionOf(R, null, SCULPT_BUILDS.average), q = proportionOf(R, null, SCULPT_BUILDS.stocky);
  check(Math.abs(p.legLen - PROPORTION.legs) <= PROPORTION.legsSpread + 1e-9 && Math.abs(p.torsoLen - PROPORTION.torso) <= PROPORTION.torsoSpread + 1e-9, 'a roll is within its spread');
  check(q.legLen < p.legLen, 'a stocky build has shorter legs than an average one, on the same roll');
  const f = proportionOf(R, { leg_length: 1.2, torso_length: '0.9' }, SCULPT_BUILDS.average);
  check(f.legLen === 1.2 && f.torsoLen === 0.9, 'flags.figure.leg_length and .torso_length set the lengths');
  check(proportionOf(R, { leg_length: 9 }).legLen <= 1.25, 'a length out of range is held in it');
  const was = PROPORTION.on; PROPORTION.on = 0;
  const o = proportionOf(R, { leg_length: 1.2 });
  PROPORTION.on = was;
  check(o.legLen === 1 && o.torsoLen === 1, 'PROPORTION.on 0 is the figure as it was');
}

// ── A height that's told ────────────────────────────────────────────────────────────────────────────
// flags.figure.height, or a player's own (client/shared/player-figure.js): met to the crown stood straight whatever
// the legs are, the hips still on the seat and the feet on the floor sat down, the head still on the pillow lying.
{
  const { playerFigure } = await import('../../client/shared/player-figure.js');
  const { FIGURE_CROWN } = await import('../../client/game/js/panels/figure.js');
  let n = 0;
  const one = (body) => figurePeople(L, [{ id: 'tall-' + n++, at: [0, 0], yaw: 0, sculpt: true, snap: true, ...body }], 0.4, { level: 'hd' })[0];
  const SEAT = [0, JNT[BI.pelvis][1] - 0.165, 0], HEAD = [0, 1.65, 0.01];
  for (const sex of ['male', 'female']) {
    for (const height of [1.5, 2.05]) for (const leg_length of [1.0, 1.1, 1.2]) {
      const r = one({ sex, figure: { height, leg_length }, pose: 'stand', clip: 'tpose', phase: 0.25 });
      const crown = at(r.rows, BI.head, [0, FIGURE_CROWN, 0])[1];
      check(Math.abs(crown - height) < 0.02, `${sex} told ${height} m with legs ${leg_length} stands ${crown.toFixed(3)} m to the crown`);
    }
    const sat = [1.5, 1.776, 2.05].map((height) => one({ sex, figure: { height, leg_length: 1.1, torso_length: 0.97 }, pose: 'sit', clip: 'sit', phase: 0 }));
    const seatY = sat.map((r) => at(r.rows, BI.pelvis, SEAT)[1]);
    check(Math.max(...seatY) - Math.min(...seatY) < 0.005, `${sex} sat down: the seat of the body is at ${seatY.map((y) => y.toFixed(3)).join(', ')} m at 1.5, 1.78 and 2.05 m`);
    for (const s of SIDES) {
      const ankles = sat.map((r) => at(r.rows, BI['foot' + s], JNT[BI['foot' + s]])[1]);
      // (the sole stays on the floor; the ankle is over it by the foot's own size)
      check(Math.max(...ankles) - Math.min(...ankles) < 0.03, `${sex} sat down: the ${s} ankle is at ${ankles.map((y) => y.toFixed(3)).join(', ')} m at 1.5, 1.78 and 2.05 m`);
      sat.forEach((r, i) => {
        const th = BI['thigh' + s], sh = BI['shin' + s];
        check(dist(at(r.rows, th, JNT[sh]), at(r.rows, sh, JNT[sh])) < 0.004, `${sex} sat down at height ${i}: the ${s} knee comes apart`);
      });
    }
    const laid = [1.5, 2.05].map((height) => one({ sex, figure: { height, leg_length: 1.1, torso_length: 0.97 }, pose: 'lie', clip: 'lieBack', phase: 0, at: [0, 0], head: [1, 0] }));
    // (along the bed: a bigger body's head rests higher off it, as its back is deeper)
    const ha = at(laid[0].rows, BI.head, HEAD), hb = at(laid[1].rows, BI.head, HEAD), d = Math.hypot(ha[0] - hb[0], ha[2] - hb[2]);
    check(d < 0.01, `${sex} lying: the head is ${(d * 1000).toFixed(1)} mm apart along the bed at 1.5 and 2.05 m`);
    const fa = at(laid[0].rows, BI.footL, JNT[BI.footL]), fb = at(laid[1].rows, BI.footL, JNT[BI.footL]);
    check(Math.hypot(fa[0] - fb[0], fa[2] - fb[2]) > 0.3, `${sex} lying: the taller body's feet reach further down the bed`);
  }
  // a player's height reaches the figure, and one with none told keeps the build's own
  check(playerFigure({ height_cm: 150 }).height === 1.5 && playerFigure({ height_cm: 205 }).height === 2.05, 'a player\'s height_cm reaches their figure as `height`, in metres');
  check(playerFigure({ sex: 'female' }).height === undefined, 'a draft with no height keeps the build\'s own');
  const pl = one({ sex: 'female', figure: playerFigure({ height_cm: 205, weight_kg: 90, sex: 'female' }), pose: 'stand', clip: 'tpose', phase: 0.25 });
  check(Math.abs(at(pl.rows, BI.head, [0, FIGURE_CROWN, 0])[1] - 2.05) < 0.02, 'a 205 cm player stands 2.05 m to the crown');
}

console.log(`figure-proportion: ${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
