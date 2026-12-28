// THE SHOULDER, JOINED: the torso and the arm made one surface where they meet.
//
// The torso and each arm are lofts of their own (figure.js), and the arm goes in through the torso's side. Left like
// that they met in a crease all the way round, the arm's round stood up over the slope from the neck, and a pose
// opened the crease: an arm on a peg. Clothes hull the body, so every sleeve did the same, and read as a pad.
//
// Here each vertex near the seam, of either part, is moved onto the SMOOTH UNION of the two surfaces: where they're
// more than `k` apart nothing moves, and in between the crease is filled by a fillet up to a quarter of `k` deep. Both
// parts then run along the same surface for a few centimetres either side of the seam, the one that's inside sunk a
// little under the other, so there's no edge between them. figure.js skins both by one function of where a point is
// (shoulderShare), so what's together at rest stays together in every pose.
//
// No vertex is added or taken away: the street's bodies pair builds vertex for vertex (actor3d.js).
// docs/proposals/hd-figure.md "The shoulder, joined". Gate: scripts/shapes/figure-shoulder.mjs.

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// `k` the fillet's reach and `h` how far a surface is smoothed as it's read (metres); below `y0` the arm and the side
// are two surfaces with the armpit between them, above `y1` they're one; `sink` how far the inside one goes under
// (`kEdge` is `k` where the arm comes out of a sleeveless top: hardly any, so the armhole stays an edge)
export const SHOULDER = { on: 1, k: 0.04, kEdge: 0.014, end0: -0.9, end1: -0.5, h: 0.013, y0: 1.24, y1: 1.32, s0: 1.27, s1: 1.36, x: 0.085, top: 1.5, sink: 0.004, in0: 0.125, in1: 0.16, out: 0.215, jx: 0.195, jy: 1.39, jz: -0.01, tilt: 0.3, up0: 0, up1: 2.3 };
// how much of the join is on at a height, and how much of the skin the two parts share there. The skin parts a little
// higher than the surface does: shared any lower, the arm's underside stayed on the ribs when the arm came up, and hung
// from it like a bat's wing.
export const joinedAt = (y) => smooth(SHOULDER.y0, SHOULDER.y1, y);
export const sharedAt = (y) => smooth(SHOULDER.s0, SHOULDER.s1, y);
// The upper arm's share of a point at a joined shoulder, by where it is: one rule for the torso, the arm and what's worn
// over either. With a rule each, a point on the seam went to two places as soon as the arm moved. Over the top the arm
// has it from well in, as the deltoid and the collarbone's end go up with it. Down at the armpit the side's its own
// nearly all the way out, or a raised arm drew the ribs out after it in a web.
// And right over the joint it's the collarbone's, whatever side of the joint it's on: the point of a real shoulder is
// the end of the shoulder blade, which stays where it is while the arm turns under it. Given to the arm, it turned in
// toward the neck and down as the arm came up, and left a notch with the deltoid standing up past it. The share grows
// evenly round the joint from there to the outside (up0 to up1, radians from a line up and a little in): any quicker,
// and with the arm out level the skin between turns further than the skin beside it and folds under.
export const shoulderShare = (x, y, z = 0.05) => {
  const K = SHOULDER, ax = Math.abs(x), dx = ax - K.jx, dy = y - K.jy, dz = z - K.jz;
  const from = Math.acos(Math.min(1, (dy * Math.cos(K.tilt) - dx * Math.sin(K.tilt)) / (Math.hypot(dx, dy, dz) + 1e-6)));
  return smooth(K.in0 + (K.in1 - K.in0) * smooth(1.4, 1.3, y), K.out, ax) * smooth(K.up0, K.up1, from);
};

// where in `q`, rows of `n` in order of their value `k`, the first one at or over `v` is
function firstOver(q, n, k, v) {
  let a = 0, b = q.length / n;
  while (a < b) { const c = (a + b) >> 1; if (q[c * n + k] < v) a = c + 1; else b = c; }
  return a;
}

// A part's vertices round one shoulder, with their normals, as a surface that can be asked how far off a point is:
// the vertices' tangent planes averaged by nearness (an implicit moving least squares), so it's smooth across faces.
function surfaceOf(M, side) {
  const n = M.P.length / 3, N = new Float64Array(n * 3), P = M.P;
  for (let t = 0; t < M.I.length; t += 3) {
    const a = M.I[t] * 3, b = M.I[t + 1] * 3, c = M.I[t + 2] * 3;
    if (side * P[a] < 0.03 && side * P[b] < 0.03) continue;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const j of [a, b, c]) { N[j] += nx; N[j + 1] += ny; N[j + 2] += nz; }
  }
  const Q = [];
  for (let i = 0; i < n * 3; i += 3) {
    if (side * P[i] < SHOULDER.x - 0.05 || P[i + 1] < SHOULDER.y0 - 0.06 || P[i + 1] > SHOULDER.top + 0.03) continue;
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]);
    if (l > 1e-12) Q.push([P[i], P[i + 1], P[i + 2], N[i] / l, N[i + 1] / l, N[i + 2] / l]);
  }
  // in order of height, so a question only looks at the points near its own (a build asks tens of thousands)
  Q.sort((a, b) => a[1] - b[1]);
  const q = Float64Array.from(Q.flat()), D = new Float64Array(Q.length), hh = SHOULDER.h ** 2, end = q.length;
  // the signed distance at a point (inside is negative), and the way out in `g`
  return (x, y, z, g) => {
    let m = Infinity, lo = firstOver(q, 6, 1, y) * 6, hi = lo;
    // (out from its own height both ways, until the height alone is too far)
    for (; hi < end; hi += 6) { const e = y - q[hi + 1]; if (e * e > m + 7 * hh) break; const d = (x - q[hi]) ** 2 + e * e + (z - q[hi + 2]) ** 2; D[hi / 6] = d; if (d < m) m = d; }
    for (lo -= 6; lo >= 0; lo -= 6) { const e = y - q[lo + 1]; if (e * e > m + 7 * hh) break; const d = (x - q[lo]) ** 2 + e * e + (z - q[lo + 2]) ** 2; D[lo / 6] = d; if (d < m) m = d; }
    let w = 0, s = 0, a = 0, b = 0, c = 0;
    const far = m + 7 * hh;
    for (let i = lo + 6, j = i / 6; i < hi; i += 6, j++) {
      if (D[j] > far) continue;
      const e = Math.exp((m - D[j]) / hh);
      w += e; s += e * ((x - q[i]) * q[i + 3] + (y - q[i + 1]) * q[i + 4] + (z - q[i + 2]) * q[i + 5]);
      a += e * q[i + 3]; b += e * q[i + 4]; c += e * q[i + 5];
    }
    const l = Math.hypot(a, b, c) || 1;
    g[0] = a / l; g[1] = b / l; g[2] = c / l;
    return w ? s / w : Infinity;
  };
}

// THE CHEST'S CORNER, turned back toward the arm. The torso stops at the shoulder joint's plane in a corner that stands
// 5 cm in front of the arm's own front, further than any fillet reaches, so the chest is first eased back as it nears
// the arm, from further in the higher up: the hollow under the collarbone's end, and the groove running down and out
// from it between the pectoral and the deltoid. The back's the same, by less, over the shoulder blade's edge.
// (`over` for what's worn on the chest, a strap or an apron or a shirt under a jacket: it goes back with the chest, and
// a mantle's or a hood's edge out over the arm stays where it is)
export const CHEST_TUCK = { front: 0.62, back: 0.34, in0: 0.128, in1: 0.1, out: 0.185, z: -0.01 };
export function tuck(T, side, over = false) {
  const K = CHEST_TUCK;
  for (let i = 0; i < T.P.length; i += 3) {
    const x = side * T.P[i], y = T.P[i + 1], z = T.P[i + 2] - K.z;
    if (x < K.in1 || y < 1.2 || y > 1.47) continue;
    const w = smooth(1.22, 1.32, y) * smooth(1.47, 1.41, y) * smooth(K.in0 + (K.in1 - K.in0) * smooth(1.27, 1.41, y), K.out, x) * (over ? 1 - smooth(0.19, 0.235, x) : 1);
    T.P[i + 2] -= z * w * (z > 0 ? K.front : K.back);
  }
}

// Join two parts at one shoulder, in place: `T` the torso (or a top) and `A` the arm (or its sleeve), `side` 1 for the
// left, and `wT` and `wA` the weights each is skinned by, read again where a vertex ends up. Cloth on cloth of one
// garment, or skin on skin, runs into one surface; anything else keeps its edge.
export function joinShoulder(T, A, side, wT, wA) {
  tuck(T, side);
  const k = T.slot === A.slot ? SHOULDER.k : SHOULDER.kEdge, fT = surfaceOf(T, side), fA = surfaceOf(A, side), ga = [0, 0, 0], gb = [0, 0, 0], moves = [];
  for (const [M, other, w] of [[T, fA, wT], [A, fT, wA]]) for (let i = 0; i < M.P.length; i += 3) {
    const x0 = M.P[i], y0 = M.P[i + 1], z0 = M.P[i + 2], on = joinedAt(y0) * smooth(SHOULDER.x, SHOULDER.x + 0.03, side * x0);
    if (on <= 0 || y0 > SHOULDER.top) continue;
    // (well inside the other surface it's hidden, and stays where it is)
    const d0 = other(x0, y0, z0, ga), m = on * smooth(-1.7 * k, -0.6 * k, d0);
    if (d0 >= k || m <= 0) continue;
    const under = SHOULDER.sink * smooth(0, -0.5 * k, d0);
    let x = x0, y = y0, z = z0, kk = k;
    // (no fillet for the arm's own inner end, which faces the neck under the chest's skin: two surfaces that close
    // together swell by a quarter of `k` with no crease there to fill, and a stocky man's sleeve came up through his
    // collar. The chest's side of it keeps the fillet, which is what fills a thin man's hollow)
    if (M === A) { fA(x0, y0, z0, gb); kk = Math.max(1e-4, k * smooth(SHOULDER.end0, SHOULDER.end1, side * gb[0])); }
    for (let n = 0; n < 4; n++) {
      const a = fT(x, y, z, ga), b = fA(x, y, z, gb), h = Math.max(0, kk - Math.abs(a - b)) / kk, f = Math.min(a, b) - (h * h * kk) / 4 + under;
      const wa = a < b ? 1 - h / 2 : h / 2, wb = 1 - wa, gx = wa * ga[0] + wb * gb[0], gy = wa * ga[1] + wb * gb[1], gz = wa * ga[2] + wb * gb[2];
      const s = Math.max(-0.008, Math.min(0.008, f)) / Math.max(0.35, gx * gx + gy * gy + gz * gz);
      x -= gx * s; y -= gy * s; z -= gz * s;
      if (Math.abs(f) < 2e-4) break;
    }
    moves.push([M, i, x0 + (x - x0) * m, y0 + (y - y0) * m, z0 + (z - z0) * m, w]);
  }
  for (const [M, i, x, y, z, w] of moves) { M.P[i] = x; M.P[i + 1] = y; M.P[i + 2] = z; M.Wt[i / 3] = w(x, y, z); }
}

// AN ARM HELD STRAIGHT OUT. Round the joint, a hanging arm's skin stands out from it at the top (the trapezius's end) and
// at the side (the deltoid), and cuts straight across between them, close by the joint. Bring the arm up level and the
// side becomes the top, so that cut was a notch with the deltoid a knob beside it. How deep is the figure's own, 12 mm
// from the joint on one and 34 on another, so it's measured here, on the outermost skin or cloth in the joint's own plane:
// [how far the skin over the joint has to come out to run on from both, how much of that the deltoid comes in]. The
// vertex shader does it as the arm rises (gl/figure-hd.js capRound). Of the left arm; the right is its mirror.
const JOINT = [0.195, 1.39, -0.01], CAP_AT = [-15, 58, 105].map((d) => [Math.sin(d * Math.PI / 180), Math.cos(d * Math.PI / 180)]);
export function levelCap(F) {
  const far = [0, 0, 0], P = F.P, I = F.I, hit = [0, 0, 0, 0];
  for (const p of F.parts) {
    if (!/^(torso|top|arm|sleeve)/.test(p.name) || /R$/.test(p.name)) continue;
    for (let t = p.start; t < p.start + p.count; t += 3) {
      let n = 0;
      for (let k = 0; k < 3 && n < 4; k++) {
        const a = I[t + k] * 3, b = I[t + (k + 1) % 3] * 3, za = P[a + 2] - JOINT[2], zb = P[b + 2] - JOINT[2];
        if ((za < 0) === (zb < 0)) continue;
        const u = za / (za - zb);
        hit[n++] = P[a] + (P[b] - P[a]) * u - JOINT[0]; hit[n++] = P[a + 1] + (P[b + 1] - P[a + 1]) * u - JOINT[1];
      }
      if (n < 4) continue;
      // where that slice of the triangle crosses each of the three lines out from the joint
      for (let k = 0; k < 3; k++) {
        const [x, y] = CAP_AT[k], ca = hit[0] * y - hit[1] * x, cb = hit[2] * y - hit[3] * x;
        if ((ca < 0) === (cb < 0)) continue;
        const u = ca / (ca - cb), l = (hit[0] + (hit[2] - hit[0]) * u) * x + (hit[1] + (hit[3] - hit[1]) * u) * y;
        if (l > far[k] && l < 0.13) far[k] = l;
      }
    }
  }
  const [top, cut, side] = far, over = Math.max(0, side - top);
  if (!top || !cut || !side) return [0, 0];
  // (1.3 of the way out the top stands, which is where the two sides' line passes once the arm has swung, and more the
  // further the deltoid stands out past it; 0.82 is how much of the push the shader's curve gives at the cut. Past 28 mm
  // it stood up as a peak of its own.)
  const out = Math.min(0.028, Math.max(0, 1.3 * top - cut) / 0.82 + 0.3 * over);
  return out < 0.001 ? [0, 0] : [out, Math.min(0.8, 0.6 * over / out)];
}

// The light runs over the seam too: round a joined shoulder each vertex's normal in `N` (a built figure's N or NF) is
// the average of both parts' near it, or the two parts' own smoothing lights them a shade apart along a hard line.
export function joinNormals(F, N, torso, arm, side) {
  const pick = [], pair = [torso, arm].map((name) => F.parts.find((q) => q.name === name));
  if (!pair[0] || !pair[1] || F.S[pair[0].v0] !== F.S[pair[1].v0]) return;
  for (const p of pair) {
    for (let v = p.v0; v < p.v0 + p.nv; v++) if (side * F.P[v * 3] > SHOULDER.x && F.P[v * 3 + 1] > SHOULDER.y0 - 0.02 && F.P[v * 3 + 1] < SHOULDER.top) pick.push(v);
  }
  pick.sort((a, b) => F.P[a * 3 + 1] - F.P[b * 3 + 1]);
  const hh = 0.02 ** 2, reach = Math.sqrt(5 * hh), out = [], q = new Float64Array(pick.length * 6);
  pick.forEach((v, i) => { for (let k = 0; k < 3; k++) { q[i * 6 + k] = F.P[v * 3 + k]; q[i * 6 + 3 + k] = N[v * 3 + k]; } });
  for (const v of pick) {
    const x = F.P[v * 3], y = F.P[v * 3 + 1], z = F.P[v * 3 + 2], on = joinedAt(y) * smooth(SHOULDER.x, SHOULDER.x + 0.04, side * x) * (1 - smooth(0.225, 0.25, side * x));
    if (on <= 0) continue;
    let a = 0, b = 0, c = 0;
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    for (let i = firstOver(q, 6, 1, y - reach) * 6; i < q.length && q[i + 1] <= y + reach; i += 6) {
      const d = (q[i] - x) ** 2 + (q[i + 1] - y) ** 2 + (q[i + 2] - z) ** 2;
      if (d > 5 * hh) continue;
      // (a hidden vertex, facing away from this one, is another surface)
      if (q[i + 3] * nx + q[i + 4] * ny + q[i + 5] * nz < -0.2) continue;
      const e = Math.exp(-d / hh);
      a += e * q[i + 3]; b += e * q[i + 4]; c += e * q[i + 5];
    }
    const l = Math.hypot(a, b, c);
    if (l > 1e-6) out.push([v, N[v * 3] + (a / l - N[v * 3]) * on, N[v * 3 + 1] + (b / l - N[v * 3 + 1]) * on, N[v * 3 + 2] + (c / l - N[v * 3 + 2]) * on]);
  }
  for (const [v, a, b, c] of out) { const l = Math.hypot(a, b, c) || 1; N[v * 3] = a / l; N[v * 3 + 1] = b / l; N[v * 3 + 2] = c / l; }
}
