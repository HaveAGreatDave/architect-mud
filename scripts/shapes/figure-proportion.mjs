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
  // lying: the head on the pillow
  {
    const a = pose({ ...who, pose: 'lie', at: [0, 0], head: [1, 0] }, 1, 1), b = pose({ ...who, pose: 'lie', at: [0, 0], head: [1, 0] }, 1.18, 1);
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

console.log(`figure-proportion: ${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
