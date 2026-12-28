// SURFACE NETS, one mesher for anything carved as a signed distance field (gl/cat-kit.js's cats, gl/bronze-statue.js).
// Pure: numbers in, vertices and quads out.
//
// Surface nets over `field` in the box lo..hi on grid H, only in a band round the surface, into the shared vertex
// and quad lists; `keep(centre)` drops a quad by where its centre is, so two boxes on two grids can share an edge.
// ⚠ A field may read short but never long: the band is found by the distance at a block's middle, and a field that
// overstates how far off the surface is leaves a hole in it.
export function netsInto(field, lo, hi, H, verts, quads, keep) {
  const O = lo, NX = Math.ceil((hi[0] - lo[0]) / H), NY = Math.ceil((hi[1] - lo[1]) / H), NZ = Math.ceil((hi[2] - lo[2]) / H), C = 4;
  const BX = Math.ceil(NX / C) + 2, BY = Math.ceil(NY / C) + 2, BZ = Math.ceil(NZ / C) + 2, blocks = new Array(BX * BY * BZ);
  const S = (i, j, k) => {
    const bi = (i / C) | 0, bj = (j / C) | 0, bk = (k / C) | 0, b = (bi * BY + bj) * BZ + bk;
    let blk = blocks[b];
    if (!blk) { blk = new Float32Array(C * C * C).fill(NaN); blocks[b] = blk; }
    const ofs = ((i - bi * C) * C + (j - bj * C)) * C + (k - bk * C);
    let d = blk[ofs];
    if (d !== d) { d = field(O[0] + i * H, O[1] + j * H, O[2] + k * H); blk[ofs] = d; }
    return d;
  };
  const CO = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cells = new Map();
  const key = (i, j, k) => (i * 2048 + j) * 2048 + k;
  const cellVertex = (i, j, k) => {
    const kk = key(i, j, k);
    let v = cells.get(kk);
    if (v !== undefined) return v;
    const c = CO.map(([a, b, e]) => S(i + a, j + b, k + e));
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) if ((c[a] < 0) !== (c[b] < 0)) { const t = c[a] / (c[a] - c[b]); sx += CO[a][0] + (CO[b][0] - CO[a][0]) * t; sy += CO[a][1] + (CO[b][1] - CO[a][1]) * t; sz += CO[a][2] + (CO[b][2] - CO[a][2]) * t; n++; }
    n = Math.max(1, n);
    v = verts.length; verts.push([O[0] + (i + sx / n) * H, O[1] + (j + sy / n) * H, O[2] + (k + sz / n) * H]); cells.set(kk, v);
    return v;
  };
  const band = C * H * 1.25;
  const push = (q) => {
    if (keep) { const c = [0, 1, 2].map((k) => (verts[q[0]][k] + verts[q[1]][k] + verts[q[2]][k] + verts[q[3]][k]) / 4); if (!keep(c)) return; }
    quads.push(q);
  };
  for (let ci = 0; ci * C < NX; ci++) for (let cj = 0; cj * C < NY; cj++) for (let ck = 0; ck * C < NZ; ck++) {
    if (Math.abs(field(O[0] + (ci + 0.5) * C * H, O[1] + (cj + 0.5) * C * H, O[2] + (ck + 0.5) * C * H)) > band) continue;
    for (let si = ci * C; si < ci * C + C; si += 2) for (let sj = cj * C; sj < cj * C + C; sj += 2) for (let sk = ck * C; sk < ck * C + C; sk += 2) {
      if (Math.abs(field(O[0] + (si + 1) * H, O[1] + (sj + 1) * H, O[2] + (sk + 1) * H)) > H * 2.2) continue;
      for (let i = si; i < si + 2; i++) for (let j = sj; j < sj + 2; j++) for (let k = sk; k < sk + 2; k++) {
        const d0 = S(i, j, k) < 0;
        if ((S(i + 1, j, k) < 0) !== d0 && j > 0 && k > 0) { const q = [cellVertex(i, j - 1, k - 1), cellVertex(i, j, k - 1), cellVertex(i, j, k), cellVertex(i, j - 1, k)]; push(d0 ? q : q.reverse()); }
        if ((S(i, j + 1, k) < 0) !== d0 && i > 0 && k > 0) { const q = [cellVertex(i - 1, j, k - 1), cellVertex(i - 1, j, k), cellVertex(i, j, k), cellVertex(i, j, k - 1)]; push(d0 ? q : q.reverse()); }
        if ((S(i, j, k + 1) < 0) !== d0 && i > 0 && j > 0) { const q = [cellVertex(i - 1, j - 1, k), cellVertex(i, j - 1, k), cellVertex(i, j, k), cellVertex(i - 1, j, k)]; push(d0 ? q : q.reverse()); }
      }
    }
  }
}
