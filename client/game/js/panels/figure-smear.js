// A STRETCH SMEAR on the close-up figure: a limb drawn long and thin for one drawing, on its way to a blow
// (docs/proposals/clip-lab.md "Smear frames"). Done on the posed bones, as a person's leg length is
// (figure-proportion.js), and read by the same skinning: gl/figure-hd.js boneDQ takes a scale off a bone's first column
// and a stretch along bind Y off its second. So a stretched bone is its length times k and its girth over √k, which
// keeps its volume, and nothing in the shader changes.
//
// Which drawing it's on is clip-layers.js smearsAt's: the one before the blow lands, never the one it lands on.
import { FIGURE_BONES, FIGURE_XBONES } from './figure.js';
import { SMEAR_CHAINS } from '../../../shared/clip-layers.js';

const NAMES = [...FIGURE_BONES.map((b) => b[0]), ...FIGURE_XBONES.map((b) => b.name)];
const INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const JOINT = [], PARENT = [];
FIGURE_BONES.forEach(([, p, o], i) => { PARENT[i] = p; JOINT[i] = p < 0 ? o.slice() : [JOINT[p][0] + o[0], JOINT[p][1] + o[1], JOINT[p][2] + o[2]]; });
FIGURE_XBONES.forEach((x) => { PARENT.push(typeof x.parent === 'number' ? x.parent : INDEX[x.parent] ?? -1); });
const under = (i) => NAMES.map((_, j) => j).filter((j) => { let p = PARENT[j]; while (p >= 0 && p !== i) p = PARENT[p]; return p === i; });
const UNDER = Object.fromEntries(Object.values(SMEAR_CHAINS).flat().map((n) => [n, under(INDEX[n])]));

const place = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// the joint at the far end of a bone, and what a fist or a foot is past it
const endOf = (n) => PARENT.findIndex((p, j) => p === INDEX[n] && j < FIGURE_BONES.length);
const TIP = 0.09;
const copy = (m) => (m instanceof Float32Array ? new Float32Array(m) : Float64Array.from(m));

// `S` (skin matrices, column-major, bind space into the body's frame) with each smear on it. The bones it changes are
// new; the others are S's own. The joint the limb hangs from stays where it is, so the far end goes out along the limb.
// `goal` is the point a blow is on its way to, in the same frame: a limb is never drawn long enough to reach past it.
export function smearBones(S, smears, goal = null) {
  for (const s of smears || []) {
    const chain = SMEAR_CHAINS[s.chain];
    if (!chain || s.kind !== 'stretch' || !S[INDEX[chain[0]]]) continue;
    let k = 1 + (s.amount || 0);
    if (goal) {
      const from = place(S[INDEX[chain[0]]], JOINT[INDEX[chain[0]]]), tip = endOf(chain[1]), to = place(S[INDEX[chain[1]]], JOINT[tip]);
      k = Math.min(k, (dist(from, goal) - TIP) / Math.max(0.05, dist(from, to)));
    }
    if (!(k > 1.01)) continue;
    const w = 1 / Math.sqrt(k);
    for (const n of chain) {
      const i = INDEX[n], m0 = S[i];
      if (!m0) continue;
      const J = JOINT[i], end = JOINT[endOf(n)];
      const m = copy(m0), at = place(m0, J), was = place(m0, end);
      for (let r = 0; r < 3; r++) { m[r] *= w; m[4 + r] *= k; m[8 + r] *= w; }
      const now = place(m, J);
      for (let r = 0; r < 3; r++) m[12 + r] += at[r] - now[r];
      S[i] = m;
      const to = place(m, end);
      for (const j of UNDER[n]) if (S[j]) { S[j] = copy(S[j]); for (let r = 0; r < 3; r++) S[j][12 + r] += to[r] - was[r]; }
    }
  }
  return S;
}
