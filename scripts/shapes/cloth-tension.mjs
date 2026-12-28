// CLOTH PULLED TIGHT BY A POSE (gl/cloth-tension.js, docs/proposals/hd-figure.md "Cloth tension").
//
//   node scripts/shapes/cloth-tension.mjs            # gate
//   node scripts/shapes/cloth-tension.mjs --report   # the numbers behind it
//
// Poses people through gl/room-people.js figurePeople, as a room does, and checks the numbers the shader is sent:
// nothing pulls standing at rest; reaching pulls the back, arms up the sleeves, hands behind the back the buttons and
// not the back, sitting and squatting the seat (and more than the thighs, so the seat's strokes are the ones drawn),
// a walk's long step and a run's the thighs about half, and a kick fully; a loose cut pulls less than a fitted one; every number is finite and in
// 0 to 1; and the switch off sends zeros.
import { figurePeople } from '../../client/game/js/panels/gl/room-people.js';
import { clothTensionOf, clothFit, CLOTH_TENSION } from '../../client/game/js/panels/gl/cloth-tension.js';
import { FIGURE_CUTS, FIGURE_CUT_NAMES } from '../../client/game/js/panels/figure.js';
import { ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';

const REPORT = process.argv.includes('--report');
const problems = [];
const L = { world: (u, v, y) => [u, y, v], r: [1, 0, 0], f: [0, 0, 1] };
const once = (clip) => ACTOR_ROOM_CLIPS.find((c) => c.name === clip && c.once);
// one person in a pose at time t, settled over a second of frames first (the springs and the clip's blend)
// (a one-shot clip at its middle unless told; some looping clips read a phase too, the pole's among them)
function posed({ clip = '', pose = 'stand', cut = 'tee', phase, t = 4 }) {
  const ph = phase ?? (clip && once(clip) ? 0.5 : undefined);
  const body = { id: 'tension-gate', at: [0, 0], yaw: 0, pose, sculpt: true, sex: 'female', ...(clip ? { clip } : {}), ...(ph !== undefined ? { phase: ph } : {}) };
  let r = null;
  for (let k = 30; k >= 0; k--) r = figurePeople(L, [body], t - k / 30, { level: 'hd' })[0];
  return clothTensionOf({ ...r, key: { ...r.key, cut } });
}
const names = ['reachL', 'reachR', 'raiseL', 'raiseR', 'thighL', 'thighR', 'seat', 'pull'];
const show = (label, v) => { if (REPORT) console.log(label.padEnd(22), names.map((n, i) => `${n} ${v[i].toFixed(2)}`).join('  ')); };
function want(label, v, test, says) {
  show(label, v);
  for (let i = 0; i < 16; i++) if (!Number.isFinite(v[i])) { problems.push(`${label}: uTens[${i >> 2}] is not finite`); return; }
  for (let i = 0; i < 8; i++) if (v[i] < 0 || v[i] > 1.0001) problems.push(`${label}: ${names[i]} ${v[i].toFixed(3)} is outside 0 to 1`);
  if (!test(v)) problems.push(`${label}: ${says} (${names.map((n, i) => `${n} ${v[i].toFixed(2)}`).join(', ')})`);
}
const most = (v) => Math.max(...v.slice(0, 8));

// (a clip named: with none, figurePeople picks an idle by the id, and this one folds her arms; 'wait' folds them too)
for (const clip of ['idle', 'idleShift', 'idlePockets', 'idleClasp']) want(`standing (${clip})`, posed({ clip }), (v) => most(v) < 0.1, 'standing at rest should pull nowhere');
want('reaching (handsOut)', posed({ clip: 'handsOut' }), (v) => Math.min(v[0], v[1]) > 0.6, 'both arms out front should pull across the back');
want('arms crossed', posed({ clip: 'idleArms' }), (v) => Math.max(v[0], v[1]) > 0.4, 'folded arms should pull the back');
want('arms up (cheer)', posed({ clip: 'cheer' }), (v) => Math.min(v[2], v[3]) > 0.6 && v[6] < 0.1, 'both arms up should pull both sleeves over the shoulder');
want('hands behind (jacket)', posed({ clip: 'idleBehind', cut: 'jacket' }), (v) => Math.max(v[0], v[1]) < 0.15 && v[7] > 0.3, 'hands clasped behind should pull a jacket at its buttons and not its back');
want('hands behind (tee)', posed({ clip: 'idleBehind' }), (v) => v[7] === 0, "a tee has no buttons to pull at");
want('sitting', posed({ pose: 'sit' }), (v) => v[6] > 0.6 && v[6] > Math.max(v[4], v[5]), 'a sitter should pull at the seat, more than at the thighs');
want('squatting', posed({ clip: 'squatStir' }), (v) => v[6] > 0.6, 'a squat should pull at the seat');
// over a cycle: a walk and a run pull each thigh about half at the long step and never the seat (a captured run opens the
// thighs less than a brisk walk: what's longer about its step is the flight, and with the weight over the feet
// (balance.mjs) the back leg doesn't trail as it did), and a kick pulls the kicking thigh
// (a walk and a run at the paces a player goes, since a gait's step grows with its speed: two seconds of it, drawn on end)
const cycle = (clip, speed = 0) => {
  const st = [0, 0];
  let seat = 0;
  const strides = (i) => { let r = null; const body = { id: 'tension-gate', at: [0, 0], yaw: 0, pose: 'stand', sculpt: true, sex: 'female', clip }; for (const j of i ? [i] : Array.from({ length: 61 }, (_, q) => q - 60)) r = figurePeople(L, [{ ...body, walked: 50 + (speed * j) / 30 }], 20 + j / 30, { level: 'hd' })[0]; return clothTensionOf({ ...r, key: { ...r.key, cut: 'tee' } }); };
  for (let i = 0; i < 60; i++) { const v = speed ? strides(i) : posed({ clip, t: 4 + i * 0.05, phase: i / 60 }); st[0] = Math.max(st[0], v[4]); st[1] = Math.max(st[1], v[5]); seat = Math.max(seat, v[6]); }
  if (REPORT) console.log(clip.padEnd(22), `thighL max ${st[0].toFixed(2)}  thighR max ${st[1].toFixed(2)}  seat max ${seat.toFixed(2)}`);
  return { st, seat };
};
{
  const w = cycle('walk', 1.68), r = cycle('run', 3.7), k = cycle('poleKick');
  if (Math.min(...w.st) < 0.2 || Math.max(...w.st) > 0.75) problems.push(`walking: each thigh should pull about half at its long step (max L ${w.st[0].toFixed(2)}, R ${w.st[1].toFixed(2)})`);
  if (w.seat > 0.1) problems.push(`walking: the seat pulled ${w.seat.toFixed(2)}; only sitting and squatting should`);
  if (Math.min(...r.st) < 0.12) problems.push(`running: each thigh should pull at its long step (max L ${r.st[0].toFixed(2)}, R ${r.st[1].toFixed(2)})`);
  if (Math.max(...k.st) < 0.8) problems.push(`kicking: the kicking thigh should pull (max L ${k.st[0].toFixed(2)}, R ${k.st[1].toFixed(2)})`);
}
// a loose cut takes up the slack: a hoodie and a coat pull less than a tee in the same pose
{
  const tee = posed({ clip: 'handsOut' }), hoodie = posed({ clip: 'handsOut', cut: 'hoodie' }), coat = posed({ clip: 'handsOut', cut: 'coat' });
  if (!(hoodie[0] < tee[0] && coat[0] < tee[0])) problems.push(`fit: a hoodie (${hoodie[0].toFixed(2)}) and a coat (${coat[0].toFixed(2)}) should pull less than a tee (${tee[0].toFixed(2)})`);
  for (const c of FIGURE_CUT_NAMES) { const f = clothFit(FIGURE_CUTS[c].top); if (!(f >= 0.45 && f <= 1)) problems.push(`fit: ${c}'s fit ${f} is outside 0.45 to 1`); }
}
// the switch
{
  const was = CLOTH_TENSION.on;
  CLOTH_TENSION.on = false;
  const v = posed({ clip: 'handsOut' });
  CLOTH_TENSION.on = was;
  if (v.some((x) => x !== 0)) problems.push('CLOTH_TENSION.on false should send zeros, or the shader draws pulls');
}

if (problems.length) { console.error(`cloth-tension: ${problems.length} problem(s)\n  ` + problems.join('\n  ')); process.exit(1); }
if (REPORT) console.log('cloth-tension: ok');
