// WHERE THE WEIGHT IS. The figure's centre of mass, and where under the feet the floor pushes back.
//
// Over a whole cycle of a steady walk or run, and over any few seconds of standing, the average centre of mass is over
// the average point the floor pushes at, or the person is falling. It holds at any speed (the push of the legs, forward
// and back, cancels over a cycle), so how far ahead of its feet a clip's weight averages is a plain measure of a body
// that looks about to topple. bake.mjs stands each captured clip over its feet with it, and scripts/shapes/balance.mjs
// is the gate.
//
// The shares are de Leva's (1996, "Adjustments to Zatsiorsky-Seluyanov's segment inertia parameters", J. Biomechanics
// 29:1223). Each part's middle is given from its own joint, metres, in the figure's rest pose.
import { FIGURE_BONES } from '../../client/game/js/panels/figure.js';

const B = {}, REST = [];
FIGURE_BONES.forEach(([n, p, o], i) => { B[n] = i; REST[i] = p < 0 ? o.slice() : REST[p].map((v, k) => v + o[k]); });
const along = (child, k) => FIGURE_BONES[B[child]][2].map((v) => v * k), over = (bone, y, z = 0) => [0, y - REST[B[bone]][1], z - REST[B[bone]][2]];
const PARTS = [['head', over('head', 1.62, 0.012), 0.0694], ['chest', over('chest', 1.33), 0.1596], ['spine', over('spine', 1.13), 0.1633], ['pelvis', over('pelvis', 0.95), 0.1117]];
for (const s of ['L', 'R']) PARTS.push(['uarm' + s, along('farm' + s, 0.577), 0.0271], ['farm' + s, along('hand' + s, 0.457), 0.0162], ['hand' + s, [0, -0.08, 0], 0.0061],
  ['thigh' + s, along('shin' + s, 0.41), 0.1416], ['shin' + s, along('foot' + s, 0.446), 0.0433], ['foot' + s, [0, -0.04, 0.05], 0.0137]);
const ALL = PARTS.reduce((a, q) => a + q[2], 0);

// `at(bone, offset)`: where a point `offset` from that bone's joint is, posed. Returns the centre of mass.
export function massAt(at) {
  const c = [0, 0, 0];
  for (const [b, o, m] of PARTS) { const p = at(b, o); for (let k = 0; k < 3; k++) c[k] += (p[k] * m) / ALL; }
  return c;
}
// The same from each bone's turn in the world (row-major 3x3, by name), the pelvis at `hip`.
export function massOf(G, hip) {
  const J = {}, ap = (R, v) => [0, 1, 2].map((i) => R[i * 3] * v[0] + R[i * 3 + 1] * v[1] + R[i * 3 + 2] * v[2]);
  for (const [n, p, o] of FIGURE_BONES) J[n] = p < 0 ? hip : ap(G[FIGURE_BONES[p][0]], o).map((v, k) => v + J[FIGURE_BONES[p][0]][k]);
  return massAt((b, o) => ap(G[b], o).map((v, k) => v + J[b][k]));
}
// How far ahead of the ankle the floor pushes: standing, a little in front of the shin; through a step it goes from the
// heel to the toes, and this is the middle of the way.
const BALL = FIGURE_BONES[B.toeL][2][2];
export const PUSH = { stand: 0.045, from: -0.04, to: BALL + 0.01, step: (BALL - 0.03) / 2 };
