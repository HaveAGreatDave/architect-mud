// THE LIGHT A PERSON STANDS IN AND THE SHADOW THEY THROW (gl/room-figlight.js, docs/proposals/hd-figure.md
// "Light and shadow in a room").
//
//   node scripts/shapes/room-figlight.mjs            # gate
//   node scripts/shapes/room-figlight.mjs --report   # the numbers behind it
//
// Checks the sums, with no GL: a person's key light is the lamp where there's one, moves smoothly between two and
// never jumps, leaves out a lamp that's off and a pane seen from behind; a shadow falls away from the light, never
// lower than the set angle, and straight down under a lamp; the floor's matrix leaves a point on the floor where it
// is and lays a head down along the shadow; and a room's records say where their floor is, a vat's sleeper excepted.
import { FIG_LIGHT, PELVIS, chestOf, keyLight, shadowDir, shadowMatrix, lightPeople } from '../../client/game/js/panels/gl/room-figlight.js';
import { FIGURE_BONE } from '../../client/game/js/panels/figure.js';
import { figurePeople, roomFigRecs } from '../../client/game/js/panels/gl/room-people.js';

const REPORT = process.argv.includes('--report');
const problems = [];
const ok = (cond, says) => { if (!cond) problems.push(says); };
const near = (a, b, e = 1e-4) => Math.abs(a - b) <= e;
const f3 = (p) => '[' + p.map((x) => x.toFixed(3)).join(', ') + ']';

ok(PELVIS === FIGURE_BONE.pelvis, `PELVIS is ${PELVIS} and figure.js FIGURE_BONE.pelvis is ${FIGURE_BONE.pelvis}: chestOf reads the wrong bone`);

// ── the key ──
const chest = [0, 1.25, 0];
const A = { p: [-2, 2.6, 0], k: 0.6 }, B = { p: [2, 2.6, 0], k: 0.6 };
ok(keyLight([], null, chest) === null, 'no lamps and no panes should give no key');
ok(keyLight([{ ...A, k: 0 }], null, chest) === null, 'a lamp that is off should give no key');
{
  const K = keyLight([A], null, chest);
  ok(K && near(K.p[0], A.p[0]) && near(K.p[1], A.p[1]) && near(K.p[2], A.p[2]), `one lamp: the key should be the lamp, got ${K && f3(K.p)}`);
  ok(K && near(K.top, K.sum, 1e-9), 'one lamp: the key is all the light there');
}
{
  const K = keyLight([A, B], null, chest);
  ok(K && near(K.p[0], 0, 1e-6), `midway between two alike, the key should be midway, got x ${K && K.p[0].toFixed(4)}`);
  ok(K && K.top < K.sum * 0.6, 'midway between two alike, neither is most of the light');
  const N = keyLight([A, B], null, [-1.5, 1.25, 0]);
  ok(N && N.p[0] < -1.5, `stood by the first lamp, the key should be nearly that lamp, got x ${N && N.p[0].toFixed(3)}`);
  const O = keyLight([A, { ...B, k: 0 }], null, [1.5, 1.25, 0]);
  ok(O && near(O.p[0], A.p[0]), 'with the near lamp off, the far one is the key');
}
// walked from one lamp to the other a centimetre at a time, the key never jumps
{
  let last = null, worst = 0;
  for (let x = -2; x <= 2.0001; x += 0.01) {
    const K = keyLight([A, B], null, [x, 1.25, 0]);
    if (last) worst = Math.max(worst, Math.abs(K.p[0] - last));
    last = K.p[0];
  }
  if (REPORT) console.log('the key moves at most', (worst * 100).toFixed(1), 'cm for a centimetre walked');
  ok(worst < 0.08, `the key jumped ${(worst * 100).toFixed(1)} cm in one centimetre's walk between two lamps`);
}
// a coloured lamp counts by how bright its colour is
{
  const red = keyLight([{ ...A, c: [1, 0.05, 0.05] }, B], null, chest), same = keyLight([A, B], null, chest);
  ok(red.p[0] > same.p[0] + 0.5, 'a deep red lamp beside a warm white one should pull the key less');
}
// a pane lights the room side only
{
  const pane = { n: 1, P: new Float32Array([0, 1.5, -3, 0, 0, 0, 0, 0, 0]), N: new Float32Array([0, 0, 1, 0, 0, 0, 0, 0, 0]), K: new Float32Array([1, 0, 0]), c: [3, 3.2, 3.6] };
  const inside = keyLight([], pane, [0, 1.25, 0]), behind = keyLight([], pane, [0, 1.25, -5]);
  ok(inside && near(inside.p[2], -3), 'in front of a pane by day, the pane is the key');
  ok(behind === null, 'behind a pane, it lights nothing');
  const both = keyLight([{ p: [0, 2.6, 3], k: 0.05 }], pane, [0, 1.25, -1.5]);
  ok(both && both.p[2] < -2, 'by a bright pane under a dim lamp, the pane is the key');
}

// ── the shadow's way ──
{
  const lim = FIG_LIGHT.elev * Math.PI / 180;
  for (const key of [[-2, 2.6, 0], [3, 1.4, -2], [0.3, 3.3, 0.2], [-6, 2.4, 5]]) {
    const d = shadowDir(key, chest), len = Math.hypot(d[0], d[1], d[2]);
    ok(near(len, 1, 1e-6), `shadowDir from ${f3(key)} isn't a unit: ${len}`);
    ok(d[1] < 0, `a shadow from ${f3(key)} doesn't go down`);
    ok(Math.asin(-d[1]) >= lim - 1e-6, `a shadow from ${f3(key)} lies lower than ${FIG_LIGHT.elev} degrees`);
    ok(d[0] * (chest[0] - key[0]) + d[2] * (chest[2] - key[2]) >= -1e-9, `a shadow from ${f3(key)} falls toward the light`);
    if (REPORT) console.log('light at', f3(key), 'shadow goes', f3(d), (Math.asin(-d[1]) * 180 / Math.PI).toFixed(0) + '°');
  }
  const d = shadowDir([0, 3, 0], chest);
  ok(near(d[0], 0) && near(d[1], -1) && near(d[2], 0), 'straight under a lamp the shadow goes straight down');
}

// ── the floor's matrix ──
{
  const d = shadowDir([-2, 2.6, 1], chest), box = [-3, -3, 3, 3], f = 0.2, s = 0.7, M = shadowMatrix(d, f, box, s);
  const map = (p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14], M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]];
  const uv = (p) => { const c = map(p); return [box[0] + (c[0] / c[3] * 0.5 + 0.5) * (box[2] - box[0]), box[1] + (c[1] / c[3] * 0.5 + 0.5) * (box[3] - box[1])]; };
  const foot = uv([0.4, f, -0.6]);
  ok(near(foot[0], 0.4, 1e-5) && near(foot[1], -0.6, 1e-5), `a point on the floor should stay where it is, got ${f3(foot)}`);
  const h = 1.7, head = uv([0, f + h, 0]), t = h / -d[1];
  ok(near(head[0], d[0] * t, 1e-4) && near(head[1], d[2] * t, 1e-4), `a head should land along the shadow, got ${f3(head)} for ${f3([d[0] * t, d[2] * t])}`);
  const c = map([1, 1, 1]);
  ok(near(c[3], 1) && near(c[2] * 0.5 + 0.5, 1 - 0.98 * s, 1e-6), 'every point of a shadow should sit at the depth that says its strength');
  ok(Math.hypot(head[0], head[1]) < 1.9 / Math.tan(FIG_LIGHT.elev * Math.PI / 180) + 1e-6, 'a head\'s shadow lands outside the reach the map allows for');
}

// ── on real records ──
{
  const L = { world: (u, v, y) => [u, 1 + y, v], r: [1, 0, 0], f: [0, 0, 1], floor: 1, groundAt: (u) => (u > 2 ? 0.4 : 0) };
  const bodies = [{ id: 'figlight-a', at: [0, 0], yaw: 0, pose: 'stand', sculpt: true, sex: 'male', clip: 'idle' },
    { id: 'figlight-b', at: [3, 1], yaw: 0, pose: 'stand', sculpt: true, sex: 'female', clip: 'idle' },
    { id: 'figlight-c', at: [1, 2], yaw: 0, pose: 'stand', sculpt: true, sex: 'male', clip: 'idle', vat: 4 }];
  const recs = roomFigRecs(L, bodies, 3);
  ok(recs.length === 3 && recs.every(Boolean), 'three bodies should pose as three records');
  ok(near(recs[0].floorY, 1), `somebody on the floor should have it at 1, got ${recs[0].floorY}`);
  ok(near(recs[1].floorY, 1.4), `somebody on a stage should have its top, 1.4, got ${recs[1].floorY}`);
  ok(recs[2].floorY === undefined, 'a vat\'s sleeper has no floor');
  const c = chestOf(recs[0].rows);
  ok(c && Math.abs(c[0]) < 0.3 && c[1] > 1.9 && c[1] < 2.6 && Math.abs(c[2]) < 0.3, `a standing man's chest should be over his feet at chest height, got ${c && f3(c)}`);
  const lamps = [{ p: [-1.5, 3.6, 0.5], k: 0.9 }], amb = [0.13, 0.13, 0.14];
  const cast = lightPeople(recs, lamps, null, amb);
  ok(recs[0].keyP && recs[0].keyP[3] === 1 && near(recs[0].keyP[0], -1.5), 'each record should carry its key light');
  ok(cast.length === 2 && cast.every((q) => q.r !== recs[2]), `the two with a floor should cast, and not the sleeper: ${cast.length} cast`);
  for (const q of cast) ok(q.s > 0.3 && q.s <= 1, `a shadow under one lamp should be strong, got ${q.s.toFixed(2)}`);
  if (REPORT) for (const q of cast) console.log(q.r === recs[0] ? 'on the floor' : 'on the stage', 'strength', q.s.toFixed(2), 'way', f3(q.d), 'floor', q.f);
  // two alike either side and a bright room: a weaker shadow
  const two = lightPeople([recs[0]], [{ p: [-1.5, 3.6, 0], k: 0.9 }, { p: [1.5, 3.6, 0], k: 0.9 }], null, [0.4, 0.4, 0.4]);
  ok(two.length === 1 && two[0].s < cast[0].s * 0.75, 'between two lamps in a bright room the shadow should be weaker than under one');
  // an outline of light casts nothing, and neither does anybody in the dark
  ok(lightPeople([{ ...recs[0], outline: true }], lamps, null, amb).length === 0, 'an outline of light casts no shadow');
  ok(lightPeople([{ ...recs[0] }], [], null, amb).length === 0, 'nobody casts a shadow in the dark');
  // the switches
  FIG_LIGHT.shadow = 0;
  ok(lightPeople(recs, lamps, null, amb).length === 0, 'FIG_LIGHT.shadow 0 should cast nothing');
  FIG_LIGHT.shadow = 1; FIG_LIGHT.key = 0;
  lightPeople(recs, lamps, null, amb);
  ok(recs[0].keyP === null, 'FIG_LIGHT.key 0 should leave the key to the room\'s first lamp');
  FIG_LIGHT.key = 1;
  // figurePeople on its own (the Figure Lab, the street) gives nobody a floor, so they keep what they had
  ok(figurePeople(L, [bodies[0]], 3, { level: 'hd' })[0].floorY === undefined, 'only a room\'s records say where their floor is');
}

if (problems.length) { console.error('room-figlight: ' + problems.length + ' problem(s)\n  ' + problems.join('\n  ')); process.exit(1); }
if (REPORT) console.log('room-figlight: ok');
