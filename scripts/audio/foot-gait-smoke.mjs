// FOOT GAIT SMOKE: a footstep sounds as the foot you can see comes down (client/game/js/panels/foot-gait.js), and how
// much of the street gets to you where you're stood (foot-sound.js).
//
//   node scripts/audio/foot-gait-smoke.mjs
//
// The clock is driven at 60, 30 and an uneven 20 to 60 frames a second, over the real gaits, and every strike it gives is
// held to the drawn pose: the body is posed at that very phase, and the sole that's named has to be arriving at the
// floor there. No browser, DB or network.
//
// WHAT IT GUARDS:
//   • each gait you walk in: the named foot is off the floor just before its strike and on it just after, walking ahead,
//     back and sideways; the clock's phase is the drawn one's (the same strideOf on the same distance)
//   • left and right take turns, two steps a cycle, none missed and none twice, through a change of speed and of gait
//   • the rhythm: asked for ahead of the frame, steps are even to a few milliseconds whatever the frame rate
//   • stopping puts the raised foot down once; a jump's landing isn't doubled; standing still is silent
//   • openIn and whereYouAre: 1 on a balcony and a roof deck, under a third at a shut window, next to nothing across the
//     room, most of it at an open street door; blockedOn: a building in the way counts, the sky doesn't
import '../shapes/dom-stub.mjs';
const A = await import("../../client/game/js/panels/actor3d.js");
const { strideOf, walkClipOf } = await import('../../client/game/js/panels/gl/room-people.js');
const { createGaitClock } = await import('../../client/game/js/panels/foot-gait.js');
const { FIGURE_BONES, figureSole } = await import('../../client/game/js/panels/figure.js');
const F = await import('../../client/game/js/panels/foot-sound.js');

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`); } };

// ── the drawn feet ──
const B = {};
FIGURE_BONES.forEach((b, i) => { B[b[0]] = i; });
const SOLE = figureSole(), BALL = FIGURE_BONES[B.toeL][2][2];
const lowest = (clip, p, foot, dir, sk) => {
  const S = A.actorSkinAt(clip, ((p % 1) + 1) % 1, dir || sk !== 1 ? { dir, stride: sk } : null), x = foot === 'L' ? 0.095 : -0.095;
  return Math.min(...SOLE.map(([z, y]) => { const m = S[z > BALL ? B['toe' + foot] : B['foot' + foot]]; return m[1] * x + m[5] * y + m[9] * z + m[13]; }));
};
const strikes = A.actorStrikes;
const walk = (clip, { ms, secs = 6, dir = 0, dt = () => 1 / 60, id }) => {
  const G = createGaitClock({ strideOf, strikes }, id), got = [];
  let t = 1, w = 0;
  G.walk(clip, w, dir, t);
  for (let i = 0; t < 1 + secs; i++) {
    const h = dt(i); t += h; w += (typeof ms === 'function' ? ms(t) : ms) * h;
    for (const q of G.walk(typeof clip === 'function' ? clip(t) : clip, w, dir, t)) got.push({ ...q, at: t + q.in });
  }
  return { G, got, t, w };
};
let n = 0;
const DIRS = [0, Math.PI / 2, -Math.PI / 2, Math.PI];
for (const [clip, ms] of [['walkMocap', 1.4], ['walkRushedMocap', 1.4], ['walkEasy', 1.4], ['walkRunMocap', 3.2], ['walkCrouchedMocap', 0.8], ['walkProudMocap', 1.4], ['walkElatedMocap', 1.4]]) {
  for (const dir of DIRS) {
    const sk = A.actorStrideFor(clip, ms), S = strikes(clip, dir, sk);
    for (const foot of ['L', 'R']) {
      // the height over a tenth of a cycle either side of the strike: up before, down after
      const before = lowest(clip, S[foot] - 0.07, foot, dir, sk), on = lowest(clip, S[foot] + 0.015, foot, dir, sk);
      check(`${clip} ${Math.round(dir * 57.3)}°: the ${foot} foot comes down at its strike`, before > on + 0.004 && on < 0.03, `${(before * 1000).toFixed(0)} mm then ${(on * 1000).toFixed(0)} mm`);
    }
  }
  const { got } = walk(clip, { ms, id: '@t' + n++ }), stride = A.actorStrideM(clip, 0, A.actorStrideFor(clip, ms));
  check(`${clip}: left and right by turns`, got.every((q, i) => !i || q.foot !== got[i - 1].foot), got.map((q) => q.foot).join(''));
  check(`${clip}: two steps a stride`, Math.abs(got.length - 2 * 6 * ms / stride) <= 3, `${got.length} for ${(2 * 6 * ms / stride).toFixed(1)}`);
}
{
  // even, whatever the frames do: the time from one left strike to the next
  const uneven = (i) => 1 / (20 + 40 * (((i * 7919) % 97) / 97));
  for (const [name, dt] of [['60 fps', () => 1 / 60], ['30 fps', () => 1 / 30], ['20 to 60 fps', uneven]]) {
    const { got } = walk('walkMocap', { ms: 1.4, secs: 12, dt, id: '@e' + name }), L = got.filter((q) => q.foot === 'L').slice(3).map((q) => q.at);
    const gaps = L.slice(1).map((x, i) => x - L[i]), mean = gaps.reduce((a, b) => a + b, 0) / gaps.length, worst = Math.max(...gaps.map((g) => Math.abs(g - mean)));
    check(`even steps at ${name}`, worst < 0.008, `${(worst * 1000).toFixed(1)} ms off ${(mean * 1000).toFixed(0)}`);
  }
  // a walk that quickens and breaks into a run and back
  const { got } = walk((t) => (t > 4 && t < 7 ? 'walkRunMocap' : 'walkMocap'), { ms: (t) => (t > 4 && t < 7 ? 3.3 : 1 + 0.1 * t), secs: 10, id: '@mix' });
  check('no foot twice through a change of gait', got.every((q, i) => !i || q.at - got[i - 1].at > 0.12), got.map((q, i) => (i ? (q.at - got[i - 1].at).toFixed(2) : '')).join(' '));
  check('and hardly a foot missed', got.filter((q, i) => i && q.foot === got[i - 1].foot).length <= 1, got.map((q) => q.foot).join(''));
}
{
  const { G, got } = walk('walkMocap', { ms: 1.4, secs: 3.31, id: '@stop' }), q = G.stop();
  check('stopped mid-step, the other foot comes down', !q || q.foot !== got.at(-1).foot);
  check('…once', G.stop() === null);
  let stops = 0;
  for (let k = 0; k < 20; k++) if (walk('walkMocap', { ms: 1.4, secs: 2 + k * 0.05, id: '@s' + k }).G.stop()) stops++;
  check('…and most stops are mid-step', stops >= 10 && stops < 20, `${stops} of 20`);
  const still = createGaitClock({ strideOf, strikes }, '@still');
  let any = 0;
  for (let t = 1; t < 4; t += 1 / 60) any += still.walk('walkMocap', 3, 0, t).length;
  check('no steps without going anywhere', any === 0, String(any));
  // landed at every point of a cycle: nothing for the next tenth of a second, whichever foot was about to come down
  let due = 0;
  for (let k = 0; k < 60; k++) {
    const J = createGaitClock({ strideOf, strikes }, '@jump' + k);
    let w = 0, t = 1;
    for (let i = 0; i < 40 + k; i++) { t += 1 / 60; w += 1.4 / 60; J.walk('walkMocap', w, 0, t); }
    J.landed();
    for (let i = 0; i < 6; i++) { t += 1 / 60; w += 1.4 / 60; due += J.walk('walkMocap', w, 0, t).length; }
  }
  check('nothing on top of a landing', due === 0, String(due));
  // stopped just as a foot has come down: both are down, so there's no step to finish
  let late = 0, tries = 0;
  for (let k = 0; k < 90; k++) {
    const Q = createGaitClock({ strideOf, strikes }, '@just' + k);
    let w = 0, t = 1, just = 9;
    for (let i = 0; i < 60 + k; i++) { t += 1 / 60; w += 1.4 / 60; just++; if (Q.walk('walkMocap', w, 0, t).length) just = 0; }
    if (just > 2 || just < 1) continue;
    tries++; if (Q.stop()) late++;
  }
  check('stopped with both feet down, no step', tries > 3 && late === 0, `${late} of ${tries}`);
  // swinging round from ahead to sideways moves where in the cycle each foot lands: still no foot twice
  const Z = createGaitClock({ strideOf, strikes }, '@swing'), hits = [];
  // (a run's, whose sideways strikes are furthest off its strikes ahead)
  for (let i = 0, w = 0, t = 1; i < 1800; i++) { t += 1 / 60; w += 1.2 / 60; for (const q of Z.walk('walkRunMocap', w, Math.sin(t * 3.1) * Math.PI, t)) hits.push({ foot: q.foot, at: t + q.in }); }
  const again = hits.filter((q, i) => { const b = hits.slice(0, i).reverse().find((x) => x.foot === q.foot); return b && q.at - b.at < 0.17; });
  check('no foot twice as you swing round', hits.length > 20 && !again.length, `${again.length} of ${hits.length}`);
}
{
  // the gait it steps in is the one the figure's drawn in: the same rule, by the same id
  const a = walkClipOf({ id: 'somebody', sex: 'female' }), b = walkClipOf({ id: 'somebody', sex: 'female' });
  check('your gait is yours', a === b && /^walk/.test(a), `${a} ${b}`);
  check('a run and a creep are the captured ones', walkClipOf(null, 'walkRun') === 'walkRunMocap' && walkClipOf(null, 'walkSneak') === 'walkCrouchedMocap');
}

// ── how much of the street gets in ──
{
  const o = F.openIn;
  check('outside is all of it', o({ out: true }) === 1);
  check('at a shut window, under a third', o({ near: 0 }) > 0.2 && o({ near: 0 }) < 0.34, String(o({ near: 0 })));
  check('across the room, next to nothing', o({ near: 9 }) < 0.03);
  check('no window, nothing', o({}) < 1e-6);
  check('in an open street door, most of it', o({ doors: [{ open: 1, m: 0.3 }] }) > 0.7 && o({ doors: [{ open: 0, m: 0.3 }] }) < 0.01);
  check('and less as it shuts and further in', o({ doors: [{ open: 0.4, m: 1 }] }) < o({ doors: [{ open: 1, m: 1 }] }) && o({ doors: [{ open: 1, m: 8 }] }) < 0.2);
  check('an en-suite is shut off from it', o({ near: 1, annex: true }) < 0.06);
  const spec = { w: 5, d: 6, h: 2.8, balcony: { d: 2 }, windows: [{ wall: 'front', a: -2, b: 2 }] }, room = { L: { spec, placed: new Array(12) } };
  const W = (at, sp = spec) => F.whereYouAre({ L: { ...room.L, spec: sp } }, at);
  check('a balcony is outside', W([0, -1]).open === 1 && W([0, -1]).out);
  check('the room behind it is not', W([0, 4]).open < 0.1 && !W([0, 4]).out, String(W([0, 4]).open));
  check('a wrap balcony round the side is', W([4, 3], { ...spec, balcony: { d: 2, wrap: 8 } }).open === 1);
  check('a roof deck is', W([0, 3], { ...spec, open: true }).open === 1);
  check('a room with no plan is walls all round', F.whereYouAre(null, null, [], true).open === 0 && F.whereYouAre(null, null).open === 1);
  check('a tiled hall soaks up less than a furnished, carpeted flat', F.roomSoak('tile', 0, 60) < 0.1 && F.roomSoak('carpet', 14, 30) > 0.4);
  const city = (x, y) => (x === 2 ? { bt: 'shop' } : { road: 1 });
  check('a building in the way is heard', F.blockedOn(city, [0, 0, 0.1], [4, 0, 0]) > 0.35 && F.blockedOn(city, [0, 0, 0.1], [0, 4, 0]) === 0);
  check('nothing is in the way of the sky', F.blockedOn(city, [0, 0, 0.1], [4, 0, 6]) < 0.1, String(F.blockedOn(city, [0, 0, 0.1], [4, 0, 6])));
  check("nor your own building's wall, or the thing's own", F.blockedOn((x) => (x === 0 || x === 1 ? { bt: 'shop' } : null), [0, 0, 0.1], [1.4, 0, 0]) === 0);
}
console.log(fail ? `${fail} of ${pass + fail} failed` : `✓ audio:foot-gait, ${pass} checks.`);
process.exit(fail ? 1 : 0);
