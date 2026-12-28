// THE WRIST, JOINED: the forearm and the hand made one surface where they meet.
//
// The hand is a mesh of its own (figure.js handSculpt), built about the wrist at one size, and the forearm is a loft
// that ends inside it. A thin man's forearm ended 2 cm smaller round than his hand began, and nobody's matched, so
// every bare arm had a ring round it at the wrist, like a cuff. Here both are eased onto one outline halfway between
// them: the forearm over its last 4 cm and the hand over its first 3, above anything a grip touches. Each one's own
// end goes a hair under the other, so there's no edge to see.
//
// No vertex is added or taken away: the street's bodies pair builds vertex for vertex (actor3d.js).
// docs/proposals/hd-figure.md "The arms". Gate: scripts/shapes/figure-arm.mjs.

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// `x`, `z` the wrist's centre (of the left arm); `y` where the two meet; the forearm eases from `arm` down and the hand
// from `hand` up; `share` how much of the hand's own size the outline keeps; `sink` how far each end goes under (metres)
export const WRIST_JOIN = { on: 1, x: 0.193, z: -0.004, y: 0.864, arm: 0.906, hand: 0.834, share: 0.5, sink: 0.0007 };

// A part's outline round the wrist's axis at a height: its radius at each of N angles, off its rings nearest that height.
const N = 48, TAU = Math.PI * 2;
function outline(P, pick, cx, cz, y) {
  // (the ring above and the ring below, each its own polar line, mixed by height)
  const hs = [...new Set(pick.map((i) => Math.round(P[i + 1] * 1e5)))].sort((a, b) => a - b).map((v) => v / 1e5);
  let lo = hs[0], hi = hs[hs.length - 1];
  for (const h of hs) { if (h <= y) lo = Math.max(lo, h); if (h >= y) { hi = h; break; } }
  const at = (h) => {
    const q = pick.filter((i) => Math.abs(P[i + 1] - h) < 2e-5).map((i) => [Math.atan2(P[i + 2] - cz, P[i] - cx), Math.hypot(P[i] - cx, P[i + 2] - cz)]).sort((a, b) => a[0] - b[0]);
    const n = q.length, r = new Float64Array(N);
    for (let k = 0, j = 0; k < N; k++) {
      const a = -Math.PI + (k / N) * TAU;
      while (j < n && q[j][0] < a) j++;
      const A = q[(j + n - 1) % n], B = q[j % n], a0 = j === 0 ? A[0] - TAU : A[0], a1 = j === n ? B[0] + TAU : B[0];
      r[k] = A[1] + (B[1] - A[1]) * (a1 > a0 ? (a - a0) / (a1 - a0) : 0);
    }
    return r;
  };
  const A = at(lo), B = at(hi), t = hi > lo ? Math.max(0, Math.min(1, (y - lo) / (hi - lo))) : 0;
  return A.map((v, k) => v + (B[k] - v) * t);
}
const read = (r, a) => { const f = (((a + Math.PI) / TAU) % 1) * N, i = Math.floor(f) % N; return r[i] + (r[(i + 1) % N] - r[i]) * (f - Math.floor(f)); };

// Join an arm's skin `A` and its hand `H`, in place: `side` 1 for the left. A hand's fingers and thumb are tagged in its
// aux below -0.5, and left alone; so is a hand with no fingers modelled, which has no rings to ease.
export function joinWrist(A, H, side) {
  const K = WRIST_JOIN, cx = side * K.x, cz = K.z;
  if (!K.on) return;
  const arm = [], hand = [];
  for (let i = 0; i < A.P.length; i += 3) if (A.P[i + 1] < K.arm + 0.012) arm.push(i);
  for (let i = 0; i < H.P.length; i += 3) if (H.A[i / 3] > -0.5 && H.P[i + 1] > 0.8 && Math.hypot(H.P[i] - cx, H.P[i + 2] - cz) > 0.008) hand.push(i);
  if (arm.length < 12 || hand.length < 12) return;
  const ra = outline(A.P, arm, cx, cz, K.y), rh = outline(H.P, hand, cx, cz, K.y), top = Math.max(...hand.map((i) => H.P[i + 1])), end = Math.min(...arm.map((i) => A.P[i + 1]));
  for (const [P, pick, own, y0] of [[A.P, arm, ra, K.arm], [H.P, hand, rh, K.hand]]) for (const i of pick) {
    const dx = P[i] - cx, dz = P[i + 2] - cz, r = Math.hypot(dx, dz), a = Math.atan2(dz, dx), o = read(own, a), want = read(ra, a) + (read(rh, a) - read(ra, a)) * K.share;
    // (each one's own end: the forearm's last ring, the hand's first)
    const under = P === A.P ? P[i + 1] < end + 1e-4 : P[i + 1] > top - 1e-4;
    const k = (1 + (want / o - 1) * smooth(y0, K.y, P[i + 1])) * (1 - (under ? K.sink / r : 0));
    P[i] = cx + dx * k; P[i + 2] = cz + dz * k;
  }
}
