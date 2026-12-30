// LIVING THORN: a vine grown out of the shoulders and down the right arm, with thorns, leaves and flowers.
//
// One part on the horn slot, built from the body's own sections so it lies on whatever build wears it. `stage` is how
// far its flowers are open: 1 buds, 2 half open, 3 open. The stage is in the figure's key (figure.js bodyCode), so
// each is its own mesh, and gl/room-people.js bloomStage picks it from the person's mood.
//
// The helpers come in from figure.js (`K`), since it imports this file.

const TAU = Math.PI * 2;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a, b, w) => [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];

export const VINE = {
  wrist: 0.9,        // where it's trimmed back, so he can work
  turns: 2.35,       // times round the arm, shoulder to wrist
  r0: 0.0175, r1: 0.0075,   // the stem at the shoulder and at the wrist
  thorn: 0.026,      // metres of stem between thorns
  flower: 0.04,      // an open petal's length
};
// how far each stage's petals lean out from the stalk, and how long they are
const OPEN = { 1: { lean: 0.12, len: 0.62, tip: 0 }, 2: { lean: 0.72, len: 0.86, tip: 0.1 }, 3: { lean: 1.2, len: 1, tip: 0.34 } };

// a stem through `pts` ({ p, n, wt }), each ring weighted to its own point's bones
function stem(M, pts, radii, cols, K, aux) {
  const rings = pts.map((q, i) => {
    const T = norm(sub(pts[Math.min(pts.length - 1, i + 1)].p, pts[Math.max(0, i - 1)].p)), U = norm(cross(T, q.n)), V = cross(U, T), ring = [];
    for (let j = 0; j < cols; j++) {
      const a = (j / cols) * TAU, c = Math.cos(a) * radii[i], s = Math.sin(a) * radii[i];
      ring.push(K.addV(M, add(add(q.p, U, c), V, s), q.wt, aux));
    }
    return ring;
  });
  K.stitchRings(M, rings);
  const a = pts[0], b = pts[pts.length - 1];
  K.capFan(M, rings[0], K.addV(M, a.p, a.wt, aux), true);
  K.capFan(M, rings[rings.length - 1], K.addV(M, b.p, b.wt, aux), false);
}

// a flat blade of a thing, a petal or a leaf: out from `p` along `d`, its face to `face`, curling by `tip`
function blade(M, p, d, face, len, wide, tip, cols, wt, K, aux) {
  const at = (t) => add(add(p, d, len * t), face, -len * tip * t * t);
  K.tubeAlong(M, [at(0), at(0.3), at(0.68), at(1)], [wide * 0.3, wide * 0.86, wide, wide * 0.18], cols, wt, norm(cross(face, d)), 0.16, aux);
}

export function vineMesh(PT, Lv, stage, K) {
  const { newPart, partPoint, tubeAlong, armW, torsoW, rng, SLOT, PIECE } = K;
  const M = newPart('vine', SLOT.horn), hd = Lv.name === 'hd', R = rng(0x71e), open = OPEN[stage] || OPEN[1];
  const arm = PT.armR, torso = PT.torso, onArm = armW('R'), top = Math.min(arm.hi ?? 1.4, 1.385);

  // a point standing `out` off a part's surface at a height and an angle, with the way it faces
  const off = (part, y, phi, out, wt) => {
    const S = part.at(y), s = partPoint(part, y, phi), n = norm([s[0] - S.cx, 0, s[2] - S.cz]);
    return { p: add(s, n, out), n, wt };
  };

  // the arm: round it from the point of the shoulder to the wrist, closer turns toward the hand
  const steps = hd ? 64 : 30, main = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, y = top + (VINE.wrist - top) * t, r = VINE.r0 + (VINE.r1 - VINE.r0) * t;
    main.push({ ...off(arm, y, -0.5 * Math.PI + TAU * VINE.turns * Math.pow(t, 1.08), r * 0.55, onArm(y)), r });
  }
  // the root: up out of the back behind the left shoulder and across to the right one, over whatever is worn there
  const back = [], n0 = hd ? 16 : 8, joinTo = main[0];
  for (let i = 0; i < n0; i++) {
    const t = i / n0, x = 0.12 - 0.25 * t, y = 1.36 + 0.03 * Math.sin(Math.PI * t), S = torso.at(y);
    const z = S.cz - S.zb * Math.sqrt(Math.max(0.05, 1 - (x / S.rx) ** 2)) - 0.016;
    const p = mix([x, y, z], joinTo.p, Math.max(0, (t - 0.7) / 0.3) ** 2);
    back.push({ p, n: norm([x * 0.4, 0.35, -1]), wt: torsoW(p[0], p[1], p[2]), r: VINE.r0 * (0.6 + 0.4 * t) });
  }
  const all = [...back, ...main];
  stem(M, all, all.map((q) => q.r), hd ? 8 : 5, K, PIECE.vine);

  // sprigs standing up off both shoulders: the outline that says what he is from across a room
  const tips = [];
  for (const [s, k, lean] of [[-1, 1.75, 0.42], [-1, 1.25, 0.95], [-1, 0.9, 1.5], [1, 1.3, 0.5], [1, 0.85, 1.15]]) {
    const root = [s * (0.115 + 0.03 * lean), 1.425 - 0.02 * lean, -0.045 - 0.02 * R()], wt = torsoW(root[0], 1.4, root[2]), pts = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6, bend = lean * (0.5 + 0.7 * t);
      pts.push({ p: [root[0] + s * 0.115 * k * t * bend, root[1] + 0.135 * k * t * (1 - 0.35 * t * lean), root[2] - 0.05 * k * t + 0.028 * k * Math.sin(t * 5 + lean)], n: [0, 0, 1], wt });
    }
    stem(M, pts, pts.map((_, i) => 0.0098 * Math.sqrt(k) * (1 - i / 8)), hd ? 7 : 4, K, PIECE.vine);
    tips.push({ p: pts[6].p, n: norm(sub(pts[6].p, pts[4].p)), wt, k: 1.15 });
    for (let i = 1; i < 6; i++) {
      const a = i * 2.4 + lean, d = norm([Math.cos(a), 0.25, Math.sin(a)]), q = pts[i].p;
      tubeAlong(M, [q, add(q, d, 0.015), add(add(q, d, 0.03), [0, -1, 0], 0.006)], [0.0058, 0.0031, 0.0003], 4, wt, [0, 1, 0], 1, PIECE.vine);
    }
  }

  // thorns along the stem, each hooked back toward the root
  let run = 0, side = 1;
  const sites = [];
  for (let i = 1; i < all.length - 1; i++) {
    const q = all[i], T = norm(sub(all[i + 1].p, all[i - 1].p));
    run += Math.hypot(...sub(q.p, all[i - 1].p));
    if (run < VINE.thorn * (hd ? 1 : 1.9)) continue;
    run = 0; side = -side;
    const across = cross(T, q.n), d = norm(add(q.n, across, side * 0.55)), len = 0.012 + q.r * (1.3 + 0.8 * R());
    const a = add(q.p, d, q.r * 0.6);
    tubeAlong(M, [a, add(a, d, len * 0.55), add(add(a, d, len), T, -len * 0.45)], [q.r * 0.5, q.r * 0.27, 0.0003], hd ? 5 : 4, q.wt, T, 1, PIECE.vine);
    sites.push({ ...q, T, d });
  }

  // leaves at some of them, dark and small
  sites.forEach((q, i) => {
    if (i % 3 !== 1) return;
    const d = norm(add(add(q.T, q.n, 0.55), cross(q.T, q.n), i % 2 ? 0.7 : -0.7));
    blade(M, add(q.p, q.n, q.r * 0.7), d, q.n, 0.04 + 0.014 * R(), 0.0125, 0.25, hd ? 6 : 4, q.wt, K, PIECE.leaf);
  });

  // flowers: one on each sprig, and down the arm thinning toward the wrist
  const arms = sites.filter((q) => q.p[0] < -0.12), on = [0.02, 0.13, 0.25, 0.38, 0.53, 0.72].map((t) => arms[Math.floor(t * arms.length)]).filter(Boolean);
  for (const f of [...tips, ...on.map((q, i) => ({ p: add(q.p, q.n, q.r * 0.9), n: q.n, wt: q.wt, k: 1 - i * 0.07 }))]) {
    const n = f.n, u = norm(cross(n, Math.abs(n[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0])), v = cross(n, u), turn = R() * TAU, L = VINE.flower * f.k;
    // the cup it sits in, then five petals and three more inside them
    tubeAlong(M, [f.p, add(f.p, n, 0.006 * f.k), add(f.p, n, 0.011 * f.k)], [0.0035 * f.k, 0.0066 * f.k, 0.005 * f.k], hd ? 6 : 4, f.wt, u, 1, PIECE.leaf);
    const c = add(f.p, n, 0.009 * f.k);
    for (const [count, lean, len] of hd ? [[5, open.lean, 1], [3, open.lean * 0.55, 0.72]] : [[5, open.lean, 1]]) {
      for (let i = 0; i < count; i++) {
        const a = turn + (i / count) * TAU + (count === 3 ? 0.5 : 0), out = add([u[0] * Math.cos(a), u[1] * Math.cos(a), u[2] * Math.cos(a)], v, Math.sin(a));
        const d = norm(add([n[0] * Math.cos(lean), n[1] * Math.cos(lean), n[2] * Math.cos(lean)], out, Math.sin(lean)));
        const face = norm(cross(d, cross(n, out)));   // the petal's inside, toward the flower's middle
        const inside = face[0] * n[0] + face[1] * n[1] + face[2] * n[2] < 0 ? face.map((x) => -x) : face;
        blade(M, add(c, out, 0.003 * f.k), d, inside, L * len * open.len, L * 0.36 * len, open.tip, hd ? 6 : 4, f.wt, K, PIECE.petal);
      }
    }
    if (stage > 1) tubeAlong(M, [c, add(c, n, 0.007 * f.k), add(c, n, 0.012 * f.k)], [0.0032 * f.k, 0.0036 * f.k, 0.002 * f.k], hd ? 6 : 4, f.wt, u, 1, PIECE.pistil);
  }
  return M;
}
