// Rinkside's punches and shoves land on the man they're thrown at (rink/rig.js partOf, fistAt, hitOn; the street's
// strike IK in the rink's terms, fight-strike.js). Two men squared up at the grapple's 3.4 ft and the 4.6 ft apart
// they stand before it: every punch that lands puts its fist on his head (an uppercut under his chin) at the moment
// the director lands it, and every miss goes past. A blow knocks his head along its line and it springs back, and a
// shove on a man with his stick moves his head only, never his hands: they carry the blade, the blade carries the
// puck, and a shove that turned his shoulders changed the play (rink-smoke 289).
import { makeBody } from '../../client/game/js/panels/rink/sim.js';
import { skaterRig, hitKick } from '../../client/game/js/panels/rink/rig.js';
import { blowOn } from '../../client/game/js/panels/rink/director.js';
import { rinkExpr } from '../../client/game/js/panels/rink/faces.js';

const fails = [], fail = (m) => fails.push(m);
const REPORT = process.argv.includes('--report');
// when the director lands each (director.js punch: dur times this), and the hand that throws it
const CONTACT = { punchR: 0.42, jab: 0.36, punchL: 0.36, hook: 0.62, uppercut: 0.6 };
const DUR = { punchR: 0.44, jab: 0.36, punchL: 0.36, hook: 0.55, uppercut: 0.55 };
const LEFT = new Set(['jab', 'punchL']);
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dt = 1 / 120;
function pair(sep) {
  const A = makeBody('skater', 'a', 1, 11), B = makeBody('skater', 'h', 1, 23);
  for (const b of [A, B]) { b.stick = false; b.gloves = false; b.guard = true; b.stance = 0.75; b.crouch = 0.18; }
  A.x = 100; A.y = 40; A.h = 0; B.x = 100 + sep; B.y = 40; B.h = Math.PI; A.foe = B; B.foe = A;
  let T = 0;
  for (let i = 0; i < 30; i++) { skaterRig(B, T); skaterRig(A, T); T += dt; }
  return { A, B, T };
}
for (const sep of [3.4, 4.6]) for (const act of Object.keys(CONTACT)) for (const miss of [false, true]) {
  const P = pair(sep), { A, B } = P;
  let T = P.T, best = 1e9;
  A.punchMiss = miss; A.act = act; A.actT = 0; A.actDur = DUR[act];
  while (A.actT < 1) {
    const JB = skaterRig(B, T), JA = skaterRig(A, T);
    if (Math.abs(A.actT - CONTACT[act]) < 0.03) {
      const aim = act === 'uppercut' ? [JB[3][0], JB[3][1], JB[3][2] - 0.4] : JB[3];
      best = Math.min(best, d3(LEFT.has(act) ? JA[6] : JA[9], miss ? JB[3] : aim));
    }
    A.actT += dt / A.actDur; T += dt;
  }
  if (!miss && !(best < 0.35)) fail(`${act} at ${sep} ft: the fist is ${best.toFixed(2)} ft off his head when it lands`);
  if (miss && !(best > 0.5)) fail(`${act} at ${sep} ft: a miss is ${best.toFixed(2)} ft from his head, which is a hit`);
  if (REPORT) console.log(`${act} ${sep} ft ${miss ? 'miss' : 'land'}: ${best.toFixed(2)} ft`);
}
// the blow on him: along its line, then back
{
  const P = pair(3.4), { A, B } = P;
  let T = P.T;
  const h0 = skaterRig(B, T)[3];
  blowOn(A, B, 'hook', T, 1);
  const at = (tau) => skaterRig(B, T + tau)[3];
  const d = B.hit.d, along = (p) => (p[0] - h0[0]) * d[0] + (p[1] - h0[1]) * d[1] + (p[2] - h0[2]) * d[2];
  const k1 = along(at(0.05)), k2 = d3(at(0.7), h0);
  if (!(k1 > 0.3)) fail(`a hook moves his head ${k1.toFixed(2)} ft along the blow`);
  if (!(Math.abs(d[2]) < 0.2 && Math.abs(d[0] * 1 + d[1] * 0) < 0.6)) fail('a hook is thrown across him, not along the line between them');
  if (!(k2 < 0.06)) fail(`his head is still ${k2.toFixed(2)} ft out 0.7 s after the blow`);
  if (!(hitKick(0.05) > 0.99 && hitKick(-0.01) === 0 && hitKick(0.61) === 0 && hitKick(0.3) < 0)) fail('hitKick: not up at 50 ms, back through rest, and gone by 0.6 s');
  if (REPORT) console.log(`hook: ${k1.toFixed(2)} ft along it, ${k2.toFixed(3)} ft left at 0.7 s`);
}
// a shove on a man with his stick: the head goes, the hands don't
{
  const A = makeBody('skater', 'a', 1, 11), B = makeBody('skater', 'h', 1, 23);
  A.x = 100; A.y = 40; A.h = 0; B.x = 103; B.y = 40; B.h = 0;
  let T = 0;
  for (let i = 0; i < 30; i++) { skaterRig(B, T); T += dt; }
  const J0 = skaterRig(B, T);
  B.hit = { at: T - 0.05, d: [1, 0, 0], k: 0.6 };
  const J1 = skaterRig(B, T);
  if (!(d3(J1[3], J0[3]) > 0.15)) fail(`a shove moves his head ${d3(J1[3], J0[3]).toFixed(2)} ft`);
  for (const i of [6, 9, 19, 20]) if (J0[i] && J1[i] && d3(J1[i], J0[i]) > 1e-6) fail(`a shove on a man with his stick moves joint ${i}: it carries the blade`);
}
// his face (rink/faces.js rinkExpr: knit, lift, lid, down, open, grin, shut): set in a fight, screwed up under a blow,
// a grin when he scores, and nothing in it out of range
{
  const W = { t: 10 }, b = makeBody('skater', 'a', 1, 11);
  const e0 = rinkExpr(W, b);
  b.stick = false; b.guard = true; b.foe = makeBody('skater', 'h', 1, 23); b.act = 'punchR'; b.actT = 0.3;
  const eF = rinkExpr(W, b);
  if (!(eF[0] > 0.8 && eF[5] < -0.5)) fail(`throwing a punch his brows aren't knit and his teeth aren't set: ${eF}`);
  b.hit = { at: 9.95, d: [1, 0, 0], k: 1 };
  const eH = rinkExpr(W, b);
  if (!(eH[6] > 0.5 && eH[4] > 0.3)) fail(`taking a punch his eyes aren't shut and his mouth isn't open: ${eH}`);
  const c = makeBody('skater', 'a', 2, 31); c.act = 'celebrate'; c.actT = 0.5;
  const eC = rinkExpr(W, c);
  if (!(eC[5] > 0.8 && eC[0] === 0)) fail(`scoring he doesn't grin: ${eC}`);
  for (const e of [e0, eF, eH, eC]) if (e.length !== 7 || !e.every((v) => Number.isFinite(v) && v >= -1 && v <= 1.5)) fail(`rinkExpr out of range: ${e}`);
}
if (fails.length) { console.error(`rink-strike: ${fails.length} failed\n  ` + fails.join('\n  ')); process.exit(1); }
if (REPORT) console.log('rink-strike: punches land, misses go past, blows knock and settle');
