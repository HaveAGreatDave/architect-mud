// A BLOW LANDS WHERE IT'S THROWN (client/game/js/panels/fight-strike.js, gl/figure-reach.js strikeArms, impactBones).
//
//   node scripts/shapes/strike-ik.mjs            # gate
//   node scripts/shapes/strike-ik.mjs --report   # every clip's numbers
//
// Every attack clip in fight-strike.js STRIKES, posed by actor3d.js at its main blow's height and solved by finishArms
// onto a target stood in front of the thrower at fighting distance, its step in taken off the distance:
// - every clip in STRIKES is a clip actor3d.js has, and every blow's a < p < b inside 0..1, its load before its first
//   blow rises;
// - a blow that lands puts what it lands with (the knuckles, the palm, the claws, a blade's point or a club's head, as
//   gl/room-held.js draws the weapon weaponOfClip puts in the hand) within LAND_M (6 cm) of the target, at the
//   head and at the middle, 1.2 m and 2.4 m away;
// - a miss ends further from the target than the hit did;
// - a gun is put on the target: its drawn barrel within GUN_DEG of it (or, with none drawn, the line from the shoulder
//   through the wrist);
// - out of a blow's window the arm is the clip's own, untouched;
// - an impact moves the part hit along the blow's way, then settles (impactKick 0 past IMPACT_S), and every bone stays
//   finite.
import { actorSkinAt, ACTOR_CLIPS } from '../../client/game/js/panels/actor3d.js';
import { FIGURE_BONE as BN } from '../../client/game/js/panels/figure.js';
import { finishArms, impactBones, handPoint, heldFrame, barrelOf } from '../../client/game/js/panels/gl/figure-reach.js';
import { STRIKES, strikeStepM, strikePoint, contactPh, impactKick, IMPACT_S, weaponOfClip, recoilAt } from '../../client/game/js/panels/fight-strike.js';

const REPORT = process.argv.includes('--report');
const LAND_M = 0.06, GUN_DEG = 6;   // (6 cm: a maul's two claws at a head is the widest)
const fails = [];
const fail = (m) => fails.push(m);
const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(...a);
const KNUCKLES = [0.012, 0.095, 0], CLAW_TIPS = [0.025, 0.165, 0.005], PALM = [0.035, 0.07, 0.005];
const handPt = (s, p) => handPoint(s, p, 1);

const names = new Set(ACTOR_CLIPS.map((c) => c.name));
for (const [clip, S] of Object.entries(STRIKES)) {
  if (!names.has(clip)) fail(`${clip}: no such clip in actor3d.js`);
  for (const b of S.blows) if (!(b.a >= 0 && b.a < b.p && b.p < b.b && b.b <= 1)) fail(`${clip}: blow ${JSON.stringify(b)} isn't a < p < b in 0..1`);
  if (!(S.load <= S.blows[0].a)) fail(`${clip}: load ${S.load} is after its first blow rises (${S.blows[0].a})`);
}

const rows = [];
for (const [clip, S] of Object.entries(STRIKES)) {
  if (!names.has(clip)) continue;
  const cp = contactPh(clip), main = S.blows[S.blows.length - 1];
  for (const distM of [1.2, 2.4]) for (const part of ['head', 'torso']) {
    // the target ahead of the thrower (+z in its own frame), its middle distM off less the step in
    const step = strikeStepM(clip, cp, distM, part), d = distM - step;
    const goal = strikePoint([0, 0], [0, d, 0], 1.75, part, 1).map((v, i) => v);   // [x, y(ahead), z(up)]
    const g = [goal[0], goal[2], goal[1]];   // into the body's frame: x, up, ahead
    const P = actorSkinAt(clip, cp);
    const solved = finishArms(P, { clip, strike: { goal: g, clip, ph: cp } }), out = solved.S;
    const w = weaponOfClip(clip);
    if (w && solved.hold?.R !== w) fail(`${clip}: the right hand holds ${solved.hold?.R}, not its ${w}`);
    const miss = finishArms(P, { clip, strike: { goal: g, clip, ph: cp, miss: true } }).S;
    if (S.gun) {
      // a drawn gun: its barrel (gl/room-held.js weaponProp) at the target from its muzzle's root; else the arm's line
      const br = w ? barrelOf(w, 1) : null, mc = br ? at(out[BN.handR], br.c) : null;
      const Sh = br ? mc : at(out[BN.uarmR], [-0.195, 1.39, -0.01]), W = br ? at(out[BN.handR], br.c.map((v, i) => v + br.u[i])) : at(out[BN.handR], [-0.195, 0.85, -0.01]);
      const a = sub(W, Sh), b = sub(g, Sh), deg = Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b)))) * 180 / Math.PI;
      // (gunWeight is 0.9 of the way on at most, so the line is within a tenth of where it started)
      const P0 = sub(at(P[BN.handR], [-0.195, 0.85, -0.01]), at(P[BN.uarmR], [-0.195, 1.39, -0.01]));
      const deg0 = Math.acos(Math.min(1, (P0[0] * b[0] + P0[1] * b[1] + P0[2] * b[2]) / (len(P0) * len(b)))) * 180 / Math.PI;
      rows.push({ clip, distM, part, step: +step.toFixed(2), gunDeg: +deg.toFixed(1), from: +deg0.toFixed(1) });
      if (deg > Math.max(GUN_DEG, deg0 * 0.15)) fail(`${clip} at ${distM} m (${part}): the gun is ${deg.toFixed(1)}° off the target`);
      continue;
    }
    for (const L of main.side === 'LR' ? ['L', 'R'] : [main.side]) {
      const s = L === 'L' ? 1 : -1, head = main.end === 'weapon' && L === 'R' && w && !/pistol|rifle/.test(w) ? heldFrame(w, s, 1)?.tip : null;
      const pt = head || handPt(s, main.end === 'palm' ? PALM : main.end === 'claw' ? CLAW_TIPS : KNUCKLES);
      let want = g;
      if (main.side === 'LR' && main.end !== 'weapon') want = [g[0] + s * 0.11, g[1] - 0.03, g[2]];
      const e = len(sub(at(out[BN['hand' + L]], pt), want));
      const eMiss = len(sub(at(miss[BN['hand' + L]], pt), want));
      rows.push({ clip, distM, part, L, step: +step.toFixed(2), landM: +e.toFixed(3), missM: +eMiss.toFixed(3) });
      if (main.side === 'LR' && main.end === 'weapon' && L === 'L') continue;   // the second hand on a handle sits above the first
      if (!(e <= LAND_M)) fail(`${clip} at ${distM} m (${part}, ${L}): lands ${(e * 100).toFixed(1)} cm off the target`);
      if (!(eMiss > e)) fail(`${clip} at ${distM} m (${part}, ${L}): a miss ends no further off (${eMiss.toFixed(3)} m)`);
    }
    // out of every blow's window (the very start), the clip's own arm
    const P0 = actorSkinAt(clip, 0.001), o0 = finishArms(P0, { clip, strike: { goal: g, clip, ph: 0.001 } }).S, o1 = finishArms(P0, { clip }).S;
    if (!S.gun) for (const b of [BN.handL, BN.handR]) if (len(sub(at(o0[b], [0, 0.85, 0]), at(o1[b], [0, 0.85, 0]))) > 1e-6) fail(`${clip}: the arm moves before any blow rises`);
  }
}

// firing from one knee (actor3d.js kneelShots): every kneeling clip has its standing twin, its hips at least 30 cm
// lower, and its shots on the target as above; a shot's kick lifts the barrel after it fires and is all but gone (a tenth) by the next
for (const [clip] of Object.entries(STRIKES).filter(([c]) => c.endsWith('Kneel'))) {
  const up = clip.replace(/Kneel$/, ''), cp = contactPh(clip);
  if (!STRIKES[up]) { fail(`${clip}: no standing ${up}`); continue; }
  const hip = (c) => at(actorSkinAt(c, cp)[BN.pelvis], [0, 0.95, 0])[1];
  if (!(hip(up) - hip(clip) > 0.3)) fail(`${clip}: hips only ${((hip(up) - hip(clip)) * 100).toFixed(0)} cm lower than ${up}`);
}
for (const clip of ['guardPistolKneel', 'guardRifleKneel']) if (!names.has(clip)) fail(`${clip}: no such clip in actor3d.js`);
for (const [clip, S] of Object.entries(STRIKES).filter(([, S]) => S.gun)) {
  for (const b of S.blows) {
    if (recoilAt(clip, b.p) > 0.1) fail(`${clip}: still kicking from the last as the shot at ${b.p} fires`);
    if (!(recoilAt(clip, b.p + 0.03) > 0.5)) fail(`${clip}: no kick after the shot at ${b.p}`);
  }
  const g = [0, 1.3, 3], cp = contactPh(clip), a0 = finishArms(actorSkinAt(clip, cp), { clip, strike: { goal: g, clip, ph: cp } });
  const a1 = finishArms(actorSkinAt(clip, cp + 0.03), { clip, strike: { goal: g, clip, ph: cp + 0.03 } });
  if (!(a1.hold.flash > 0) || a0.hold.flash) fail(`${clip}: the muzzle flash isn't just after the shot`);
}

// impacts: a blow from in front of the body (it travels -z, into its face), then settled
for (const part of ['head', 'torso', 'left_arm', 'right_leg']) {
  const P = actorSkinAt('threat', 0.3), pick = part === 'head' ? BN.head : part === 'left_arm' ? BN.handL : BN.chest, q = part === 'left_arm' ? [0.195, 0.85, 0] : [0, 1.5, 0];
  const p0 = at(P[pick], q);
  const hit = impactBones(P, { dir: [0, 0, -1], part, k: 1, tau: 0.045 }), p1 = at(hit[pick], q);
  const dz = p0[2] - p1[2];
  if (part === 'head' && !(dz > 0.03)) fail(`impact on the head: it moves ${(dz * 100).toFixed(1)} cm along the blow`);
  if (part === 'left_arm' && !(dz > 0.05)) fail(`impact on the left arm: the hand moves ${(dz * 100).toFixed(1)} cm along the blow`);
  for (const m of hit) if (m && ![...m].every(Number.isFinite)) fail(`impact on ${part}: a bone isn't finite`);
  if (impactBones(P, { dir: [0, 0, -1], part, k: 1, tau: IMPACT_S + 0.01 }) !== P) fail(`impact on ${part}: still moving past IMPACT_S`);
  if (REPORT) console.log(`impact ${part}: ${(dz * 100).toFixed(1)} cm`);
}
if (!(impactKick(0.045) > 0.99 && impactKick(-0.1) === 0 && impactKick(IMPACT_S + 0.1) === 0)) fail('impactKick: not 1 at its peak and 0 outside it');

// An enemy with a gun in its hand (gl/bestiary.js `arms`) stands in that gun's guard and fires its shots, standing and
// knelt (windshield.js drawStreetFoes): each is a clip, and each shot is a gun blow that puts that gun in its hand.
{
  const { BESTIARY } = await import('../../client/game/js/panels/gl/bestiary.js');
  const { fightGuard, fightAttack } = await import('../../client/game/js/panels/fight-clips.js');
  const has = (c) => names.has(c);
  let armed = 0;
  for (const [tp, look] of Object.entries(BESTIARY)) {
    if (!look.arms) continue;
    armed++;
    for (const low of [false, true]) {
      const g = fightGuard('normal', look.arms, has, low);
      if (!has(g)) fail(`${tp}: its guard ${g} isn't a clip`);
      for (let n = 0; n < 4; n++) {
        const c = fightAttack('normal', look.arms, n, low), S = STRIKES[c];
        if (!has(c)) fail(`${tp}: shot ${c} isn't a clip`);
        else if (!S || !S.gun) fail(`${tp}: shot ${c} isn't a gun blow`);
        else if (weaponOfClip(c) !== weaponOfClip(g)) fail(`${tp}: ${c} holds ${weaponOfClip(c)}, its guard ${weaponOfClip(g)}`);
      }
    }
  }
  if (armed < 2) fail(`only ${armed} bestiary looks carry a gun (the officer and the trooper should)`);
}

if (REPORT) console.table(rows);
if (fails.length) { console.error(`strike-ik: ${fails.length} failed\n  ` + fails.join('\n  ')); process.exit(1); }
if (REPORT) console.log(`strike-ik: ${rows.length} blows land`);
