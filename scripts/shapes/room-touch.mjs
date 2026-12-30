// CONTACT WITH THE FURNITURE: client/game/js/panels/gl/room-touch.js and finishArms' `touch` (gl/figure-reach.js), as
// gl/room-people.js lays a hand on a bar, a table or an armrest (docs/proposals/hd-figure.md "Contact with the
// furniture"). Held to:
//
//   - the geometry: stood facing a bar at arm's length gives both or one palm on its top, at its height, over it and in
//     front of them; sat at a table, both forearms on it; sat in an armchair, the middle of each armrest, for that side's
//     own arm, and none when they face across it (how an arm goes on one is arm-rest.mjs); sat at a chessboard, the strip
//     of table in front of the men and no hand anywhere else (board-rest.mjs);
//     back to a wall, a lean, stood LEAN.wall off it, but not in a doorway; turned away from the bar, or too far from
//     it, nothing; a sitter's coffee table, nothing;
//   - the same body in the same room gives the same answer, and TOUCH.on 0 gives none;
//   - the free clips: an idle that leaves the hands free is free, a man's Wide twin is its clip, one that holds or
//     scratches isn't;
//   - the hand goes on: finishArms puts the palm over the point (within 5 cm across, its middle 0 to 3.5 cm above),
//     face down, the fingers within 10° of the way asked, on both sides, and a hand holding something is left alone;
//   - somebody sat down leans in to what they reach for (room-people.js leanToReach): from every seated clip a chessman on
//     any square of the near half is within 10 cm of the pinch and half of them within 3 (the worst is the corner across
//     the body, 9.3 when this was written), a goal at hand leans nobody, and half a reach is half a lean.
//
//   node scripts/shapes/room-touch.mjs
//
// No DOM, no GL.
import { touchOf, touchFree, touchWeight, TOUCH } from '../../client/game/js/panels/gl/room-touch.js';
import { LEAN, actorSkinAt } from '../../client/game/js/panels/actor3d.js';
import { finishArms } from '../../client/game/js/panels/gl/figure-reach.js';
import { FIGURE_BONE as BN } from '../../client/game/js/panels/figure.js';
import { leanToReach } from '../../client/game/js/panels/gl/room-people.js';
import { pinchOf } from '../../client/game/js/panels/gl/figure-hands.js';

const fail = [];
// a room laid out in metres, as room-layout.js's world() has it: u across, v in, the front wall at v 0
const room = (placed, spec = { w: 8, d: 6 }) => ({ placed, spec, world: (u, v, y) => [-u, y, -v], r: [-1, 0, 0], f: [0, 0, 1] });
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const bar = { id: 'bar', arche: 'surface', form: 'bar', u: 0, v: 3, w: 2.4, d: 0.7, h: 1.05, turn: 0 };
const facingBar = { id: 'p1', at: [0, 2.3], pose: 'stand' };   // the bar's near edge (v 2.65) 0.35 m in front

// 1. a bar in front of them
{
  const L = room([bar]);
  const t = touchOf(L, facingBar, 'stand', [0, 1], [-1, 0]);
  if (t?.kind !== 'bar') fail.push(`bar: stood 0.35 m from it, facing it, gave ${t?.kind}`);
  else {
    const hs = Object.entries(t.hands);
    if (!hs.length) fail.push('bar: no hand on it');
    for (const [s, h] of hs) {
      if (!near(h.p[1], 1.05)) fail.push(`bar: the ${s} palm at ${h.p[1].toFixed(3)} m, not the top's 1.05`);
      const v = -h.p[2];
      if (!(v > 2.65 && v < 2.65 + 0.7)) fail.push(`bar: the ${s} palm at v ${v.toFixed(3)}, not over the top`);
      if (!(Math.hypot(...h.f) > 0.99 && -h.f[2] > 0.9)) fail.push(`bar: the ${s} fingers don't point at the bar`);
      if (Math.sign(-h.p[0]) !== (s === 'L' ? -1 : 1)) fail.push(`bar: the ${s} hand on the wrong side of them`);
    }
    const again = touchOf(L, facingBar, 'stand', [0, 1], [-1, 0]);
    if (JSON.stringify(again) !== JSON.stringify(t)) fail.push('bar: the same body gave two answers');
  }
  if (touchOf(L, facingBar, 'stand', [0, -1], [1, 0])) fail.push('bar: turned away from it, still touching it');
  if (touchOf(L, { ...facingBar, at: [0, 1.9] }, 'stand', [0, 1], [-1, 0])?.kind === 'bar') fail.push('bar: 0.75 m from it, still touching it');
  if (touchOf(L, facingBar, 'shop', [0, 1], [-1, 0])) fail.push('bar: somebody at work (a shop\'s manner) took the idler\'s contact');
  TOUCH.on = 0;
  if (touchOf(L, facingBar, 'stand', [0, 1], [-1, 0])) fail.push('TOUCH.on 0: still touching');
  TOUCH.on = 1;
}
// 2. sat at a table, and at a coffee table
{
  const tbl = { id: 't', arche: 'table', form: 'dining', u: 0, v: 3, w: 1.2, d: 0.8, h: 0.75, turn: 0 };
  const sitter = { id: 'p2', at: [0, 2.35], pose: 'sit', seat: { piece: 'c', kind: 'chair' } };
  const t = touchOf(room([tbl]), sitter, 'sitTable', [0, 1], [-1, 0]);
  if (t?.kind !== 'table' || !t.hands.L || !t.hands.R) fail.push(`table: sat at it gave ${t?.kind} with ${Object.keys(t?.hands || {})}`);
  else if (!near(t.hands.L.p[1], 0.75) || !(-t.hands.L.p[2] > 2.6)) fail.push('table: the forearms not on its top');
  if (touchOf(room([{ ...tbl, form: 'coffee', h: 0.45 }]), sitter, 'sit', [0, 1], [-1, 0])) fail.push('table: a coffee table taken for a table');
}
// 3. an armchair
{
  const chair = { id: 'a', arche: 'seat', form: 'armchair', u: 2, v: 2, w: 0.82, d: 0.84, h: 0.92, turn: 180 };
  const t = touchOf(room([chair]), { id: 'p3', at: [2, 2], pose: 'sit', seat: { piece: 'a', kind: 'chair' } }, 'sit', [0, 1], [-1, 0]);
  if (t?.kind !== 'arm' || !t.arms.L || !t.arms.R) fail.push(`armchair: gave ${t?.kind} with ${Object.keys(t?.arms || {})}`);
  else {
    if (Object.keys(t.hands).length) fail.push('armchair: a palm laid on an armrest by itself, which leaves the elbow behind them');
    if (!near(t.arms.L.o[1], 0.6) || !near(t.arms.R.o[1], 0.6)) fail.push('armchair: an armrest not at its height');
    // their left (+x of the body) is -u here, which world() puts at +x
    if (!(t.arms.L.o[0] > t.arms.R.o[0])) fail.push('armchair: the left arm given the right armrest');
    if (!near(Math.abs(t.arms.L.o[0] - t.arms.R.o[0]), 0.82 - 0.14, 0.03)) fail.push('armchair: the armrests aren\'t as far apart as the chair draws them');
  }
  if (touchOf(room([chair]), { id: 'p3', at: [2, 2], pose: 'sit', seat: { piece: 'a', kind: 'chair' } }, 'sit', [1, 0], [0, 1])?.kind === 'arm') fail.push('armchair: sat across it, and given its armrests');
}
// 3b. an armchair pulled up to a chessboard: the rail in front of the men, and not the chair's arms
{
  const tbl = { id: 't', arche: 'table', form: 'games', u: 0, v: 3, w: 0.84, d: 0.84, h: 0.64, turn: 0 }, half = 0.84 * 0.33;
  const chair = { id: 'a', arche: 'seat', form: 'armchair', u: 0, v: 2.22, w: 0.74, d: 0.72, h: 0.88, turn: 180 };
  const t = touchOf(room([tbl, chair]), { id: 'p5', at: [0, 2.23], pose: 'sit', seat: { piece: 'a', kind: 'sofa' } }, 'sitTable', [0, 1], [-1, 0]);
  if (t?.kind !== 'board' || !t.rest || Object.keys(t.hands).length) fail.push(`board: sat at it in an armchair gave ${t?.kind} with ${Object.keys(t?.hands || {})}`);
  else {
    const v = -t.rest.o[2];
    if (!near(t.rest.o[1], 0.64) || !near(v, 3 - 0.42, 0.01)) fail.push(`board: the near edge at v ${v.toFixed(3)} and ${t.rest.o[1].toFixed(2)} m up, not the table's`);
    if (!(t.rest.depth > 0.08 && v + t.rest.depth <= 3 - half + 0.001)) fail.push(`board: ${t.rest.depth.toFixed(3)} m of rail, which reaches the men or is none`);
  }
}
// 4. a wall at their back
{
  const L = room([]);
  const t = touchOf(L, { id: 'p4', at: [2, 0.45], pose: 'stand' }, 'stand', [0, 1], [-1, 0]);
  if (t?.kind !== 'wall') fail.push(`wall: 0.45 m off it, back to it, gave ${t?.kind}`);
  else if (!near(t.back, LEAN.wall - 0.45)) fail.push(`wall: stood ${t.back} further off, not ${LEAN.wall - 0.45}`);
  const door = { ...L, spec: { w: 8, d: 6, openings: [{ kind: 'door', dir: 'south', wall: 'front', a: 1.5, b: 2.5 }] } };
  if (touchOf(door, { id: 'p4', at: [2, 0.45], pose: 'stand' }, 'stand', [0, 1], [-1, 0])) fail.push('wall: leaning on a doorway');
  if (touchOf(L, { id: 'p4', at: [2, 0.45], pose: 'stand' }, 'stand', [1, 0], [0, 1])) fail.push('wall: side on to it, leaning on it');
}
// 5. the free clips
{
  if (!touchFree('bar', 'idle') || !touchFree('table', 'sitRestWide') || !touchFree('arm', 'sitBack')) fail.push('free: a hands-free idle not free');
  if (touchFree('bar', 'idleScratch') || touchFree('table', 'sitPhone') || touchFree('arm', 'mo.look.R2')) fail.push('free: a clip with its hands busy counted free');
  if (!near(touchWeight({ kind: 'bar' }, { a: 'idle', b: 'idleScratch', k: 0.25 }), 0.75)) fail.push('free: the weight isn\'t the idle\'s own blend');
}
// 6. the hand goes on
{
  const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
  const P = actorSkinAt('idle', 0.2);
  const want = { L: { p: [0.2, 1.05, 0.42], f: [-0.33, 0, 0.94], w: 1 }, R: { p: [-0.2, 1.05, 0.42], f: [0.33, 0, 0.94], w: 1 } };
  const r = finishArms(P, { clip: 'idle', touch: want });
  for (const [L, sd] of [['L', 1], ['R', -1]]) {
    const m = r.S[BN['hand' + L]], palm = at(m, [sd * 0.195, 0.8, 0.01]), fing = [-m[4], -m[5], -m[6]], n = Math.hypot(...fing);
    // (the palm's middle inside the hand is about 2 cm over its face, which is what's put on the point)
    const off = Math.hypot(palm[0] - want[L].p[0], palm[2] - want[L].p[2]);
    if (off > 0.05 || palm[1] - want[L].p[1] < 0 || palm[1] - want[L].p[1] > 0.035) fail.push(`hand ${L}: the palm ${off.toFixed(3)} m off the point, ${(palm[1] - want[L].p[1]).toFixed(3)} over it`);
    const f = want[L].f, fl = Math.hypot(...f), cos = (fing[0] * f[0] + fing[1] * f[1] + fing[2] * f[2]) / (n * fl);
    if (!(cos > Math.cos(10 * Math.PI / 180))) fail.push(`hand ${L}: the fingers ${(Math.acos(Math.min(1, cos)) * 180 / Math.PI).toFixed(1)}° off the way asked`);
    // palm face down: the hand's own x is its palm's normal, out of the palm on the left and into it on the right
    const nx = [m[0], m[1], m[2]], down = sd * nx[1] / Math.hypot(...nx);
    if (!(down > 0.95)) fail.push(`hand ${L}: the palm not face down (${down.toFixed(3)})`);
  }
  // a hand holding something keeps it
  const held = finishArms(P, { clip: 'idle', holds: { R: 'bottle' }, touch: want }), free = finishArms(P, { clip: 'idle', holds: { R: 'bottle' } });
  if (held.S[BN.handR].some((v, i) => Math.abs(v - free.S[BN.handR][i]) > 1e-6)) fail.push('hand: a hand holding a bottle was put on the bar');
}
// 7. leaning in to a reach: the salon's board, 0.77 m from the seat to its middle
{
  const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]), sq = 0.84 * 0.66 / 8;
  const offs = [];
  for (const clip of ['sitRest', 'sitAnkles', 'sitTuck', 'sitLean', 'sitClasp', 'sitFold']) for (let rank = 0; rank < 4; rank++) for (let file = 0; file < 8; file++) {
    const goal = [(3.5 - file) * sq, 0.7, 0.77 - (3.5 - rank) * sq], S = Array.from(actorSkinAt(clip, 0.3));
    leanToReach(S, { side: 'R', goal, k: 1 });
    const r = finishArms(S, { clip, reach: { side: 'R', goal, k: 1 } }), P = at(r.S[BN.handR], pinchOf(-1, 'pinch', 1));
    const off = Math.hypot(...P.map((v, i) => v - goal[i]));
    offs.push(off);
    if (off > 0.1) fail.push(`lean: ${clip}, the pinch ${(off * 100).toFixed(1)} cm off ${'abcdefgh'[file]}${rank + 1}`);
  }
  offs.sort((a, b) => a - b);
  if (offs[offs.length >> 1] > 0.03) fail.push(`lean: half the near squares over ${(offs[offs.length >> 1] * 100).toFixed(1)} cm off`);
  const S = () => Array.from(actorSkinAt('sitRest', 0.3)), far = [-0.1, 0.7, 0.8];
  if (leanToReach(S(), { side: 'R', goal: [-0.2, 0.7, 0.3], k: 1 }) !== 0) fail.push('lean: leant in for something already at hand');
  const one = leanToReach(S(), { side: 'R', goal: far, k: 1 }), half = leanToReach(S(), { side: 'R', goal: far, k: 0.5 });
  if (!(one > 0.2) || !near(half, one / 2)) fail.push(`lean: half a reach leant ${half.toFixed(3)} of ${one.toFixed(3)}`);
}

if (fail.length) { console.error(`room-touch: ${fail.length} failed\n  ` + [...new Set(fail)].slice(0, 30).join('\n  ')); process.exit(1); }
console.log('room-touch: ok');
