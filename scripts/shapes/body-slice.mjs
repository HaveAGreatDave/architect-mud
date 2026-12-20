// Slicing a triangle mesh: the cut of a plane through it as segments, and rays from a point in that
// plane out to the first segment they cross. The body fit (body-fit.mjs) measures a reference body
// with these. Points are [x, y, z]; a mesh is a flat list of points, three to a triangle.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Triangles bucketed along one axis so a slice only looks at the ones that can cross it.
export function bucketed(tris, axis = 1, n = 512) {
  let lo = Infinity, hi = -Infinity;
  for (const p of tris) { lo = Math.min(lo, p[axis]); hi = Math.max(hi, p[axis]); }
  const B = Array.from({ length: n }, () => []), k = n / (hi - lo + 1e-9);
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i][axis], b = tris[i + 1][axis], c = tris[i + 2][axis];
    const i0 = Math.floor((Math.min(a, b, c) - lo) * k), i1 = Math.floor((Math.max(a, b, c) - lo) * k);
    for (let j = Math.max(0, i0); j <= Math.min(n - 1, i1); j++) B[j].push(i);
  }
  return { tris, axis, lo, hi, k, B, n };
}

// The segments where the plane through `o` with normal `nrm` cuts the mesh, each as two points.
// With a bucketed mesh and an axis-aligned normal only the one bucket is read.
export function slice(mesh, o, nrm) {
  const T = mesh.tris ? mesh.tris : mesh, segs = [];
  let idx = null;
  if (mesh.B && Math.abs(nrm[mesh.axis]) > 0.999) {
    const j = Math.floor((o[mesh.axis] - mesh.lo) * mesh.k);
    idx = j >= 0 && j < mesh.n ? mesh.B[j] : [];
  }
  const each = (i) => {
    const P = [T[i], T[i + 1], T[i + 2]], d = P.map((p) => dot(sub(p, o), nrm));
    const pts = [];
    for (let e = 0; e < 3; e++) {
      const a = e, b = (e + 1) % 3;
      if ((d[a] < 0) !== (d[b] < 0)) {
        const t = d[a] / (d[a] - d[b]);
        pts.push([P[a][0] + (P[b][0] - P[a][0]) * t, P[a][1] + (P[b][1] - P[a][1]) * t, P[a][2] + (P[b][2] - P[a][2]) * t]);
      }
    }
    if (pts.length === 2) segs.push(pts);
  };
  if (idx) for (const i of idx) each(i); else for (let i = 0; i < T.length; i += 3) each(i);
  return segs;
}

// Segments as 2-D, in the plane's own frame (u, v) about `o`.
export function flat(segs, o, u, v) {
  return segs.map(([a, b]) => { const A = sub(a, o), C = sub(b, o); return [[dot(A, u), dot(A, v)], [dot(C, u), dot(C, v)]]; });
}

// How far a ray from the origin along direction (dx, dy) goes before crossing a segment; Infinity if none.
export function ray2(segs2, dx, dy, near = 0) {
  let best = Infinity;
  for (const [a, b] of segs2) {
    const ex = b[0] - a[0], ey = b[1] - a[1], den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (a[0] * ey - a[1] * ex) / den, s = (a[0] * dy - a[1] * dx) / den;
    if (s >= 0 && s <= 1 && t > near && t < best) best = t;
  }
  return best;
}

// The x extent and the number of separate runs along the line z = zc through a horizontal cut:
// how many pieces of body the cut crosses (one torso, or two legs, or a torso and two arms).
export function runs(segs2, along = 0, at = 0) {
  const hits = [];
  const other = 1 - along;
  for (const [a, b] of segs2) {
    if ((a[other] - at < 0) !== (b[other] - at < 0)) { const t = (at - a[other]) / (b[other] - a[other]); hits.push(a[along] + (b[along] - a[along]) * t); }
  }
  hits.sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < hits.length; i += 2) out.push([hits[i], hits[i + 1]]);
  return out;
}

// A slice's segments in pieces: the segments joined end to end (by their ends, to a tenth of a micron), so
// each piece is one closed outline (one leg, one arm, the torso).
export function pieces(segs2) {
  const key = (p) => Math.round(p[0] * 1e7) + ',' + Math.round(p[1] * 1e7);
  const parent = segs2.map((_, i) => i), find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const at = new Map();
  segs2.forEach(([a, b], i) => { for (const p of [a, b]) { const k = key(p); if (at.has(k)) parent[find(i)] = find(at.get(k)); else at.set(k, i); } });
  const groups = new Map();
  segs2.forEach((s, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); });
  return [...groups.values()].filter((g) => g.length >= 6);
}
// Whether a point is inside an outline (an even-odd count of crossings to its right).
export function inside(segs2, p) {
  let n = 0;
  for (const [a, b] of segs2) if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) n++;
  return n % 2 === 1;
}
// The piece holding a point, or failing that the nearest one.
export function pieceAt(segs2, p) {
  const P = pieces(segs2);
  const hold = P.filter((g) => inside(g, p));
  if (hold.length) return hold.reduce((m, g) => (span(g) < span(m) ? g : m));
  let best = null, bd = Infinity;
  for (const g of P) for (const [a] of g) { const d = Math.hypot(a[0] - p[0], a[1] - p[1]); if (d < bd) { bd = d; best = g; } }
  return best;
}
// An outline's size: the longer side of its box.
export function span(g) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [a, b] of g) for (const p of [a, b]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  return Math.max(x1 - x0, y1 - y0);
}
// The middle of an outline's box.
export function middle(g) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [a, b] of g) for (const p of [a, b]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}
