// A ROOM CUT IN ROCK, drawn (client/shared/room-cave.js has its shape and says what each field does): the shell, the rough
// floor, the plated deck with its track, the steel ribs, the portal round a side doorway, and the lava behind bars. Called by
// gl/room-mesh.js buildRoom in place of the side walls, floor and ceiling it would have built. The front and back walls are
// still buildRoom's, cut round their doors, and the rock closes on them. Pure: batches, no GL.
//
// ⚠ NOTHING HERE KNOWS WHOSE TUNNEL IT IS. Colours come from the room's `tone`; the pictures are gl/room-rock-paint.js.
import { cavePoint, caveArch, caveAt, caveNoise, caveT, caveClear, caveRock, ventDepth, CAVE_DOOR, DROP } from '../../../../shared/room-cave.js';
import { MAT } from './ballpark-mesh.js';

const { METAL, SATIN, MATTE, CLOTH } = MAT, GLOW = 40, LAVA = 54, FALL = 55, TAU = Math.PI * 2;
const STEEL = '#4a4b4e', BRIGHT = '#a4a7a9', TIMBER = '#6a5238';
const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ── bars, tubes and rivets in the room's own frame ([u, v, y]), for whatever hangs on rock (gl/room-works.js too) ──
export function rockKit(K) {
  const N = K.nrmOf;
  const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nrm = (d) => N(d[0], d[2], d[1]);
  const basis = (a, b) => { const t = unit([0, 1, 2].map((i) => b[i] - a[i])), e = unit(cross(t, Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])); return [t, e, cross(t, e)]; };
  // a round bar from a to b; `raw` for one that glows
  const rod = (a, b, r, hex, k = 1, surf = METAL, n = 6, raw = false) => {
    const [, e, w] = basis(a, b), col = K.C(hex, k), at = (o, g) => [0, 1, 2].map((i) => o[i] + (e[i] * Math.cos(g) + w[i] * Math.sin(g)) * r), dir = (g) => nrm([0, 1, 2].map((i) => e[i] * Math.cos(g) + w[i] * Math.sin(g)));
    for (let i = 0; i < n; i++) { const g = i / n * TAU, h = (i + 1) / n * TAU, p = dir(g), q = dir(h); K.quad(K.solid, [at(a, g), at(a, h), at(b, h), at(b, g)], [p, q, q, p], col, raw ? GLOW : surf, null, raw, true); }
  };
  const tube = (pts, r, hex, k = 1, surf = METAL, n = 6, raw = false) => { for (let i = 0; i + 1 < pts.length; i++) rod(pts[i], pts[i + 1], r, hex, k, surf, n, raw); };
  // a disc at p looking along d, and a collar: a short thick ring from p along d
  const disc = (p, d, r, hex, k = 1, surf = METAL, n = 10, raw = false) => {
    const [, e, w] = basis(p, [0, 1, 2].map((i) => p[i] + d[i])), nn = nrm(unit(d)), col = K.C(hex, k), at = (g) => [0, 1, 2].map((i) => p[i] + (e[i] * Math.cos(g) + w[i] * Math.sin(g)) * r);
    for (let i = 0; i < n; i += 2) K.quad(K.solid, [p, at(i / n * TAU), at((i + 1) / n * TAU), at((i + 2) / n * TAU)], nn, col, raw ? GLOW : surf, null, raw, true);
  };
  const collar = (p, d, len, r, hex, k = 1, surf = METAL, n = 10) => { const u = unit(d), q = [0, 1, 2].map((i) => p[i] + u[i] * len); rod(p, q, r, hex, k, surf, n); disc(p, u.map((x) => -x), r, hex, k * 0.9, surf, n); disc(q, u, r, hex, k, surf, n); };
  // a rivet's head on a face looking along d
  const stud = (p, d, r = 0.013, hex = STEEL, k = 1.15) => {
    const [t, e, w] = basis(p, [0, 1, 2].map((i) => p[i] + d[i])), col = K.C(hex, k), n = 6, at = (g, s, z) => [0, 1, 2].map((i) => p[i] + (e[i] * Math.cos(g) + w[i] * Math.sin(g)) * r * s + t[i] * z);
    for (let i = 0; i < n; i++) {
      const g = i / n * TAU, h = (i + 1) / n * TAU, m = (g + h) / 2;
      K.quad(K.solid, [at(g, 1, 0), at(h, 1, 0), at(h, 0.5, r * 0.7), at(g, 0.5, r * 0.7)], nrm(unit([0, 1, 2].map((q) => (e[q] * Math.cos(m) + w[q] * Math.sin(m)) * 0.75 + t[q] * 0.65))), col, METAL, null, false, true);
    }
    disc([0, 1, 2].map((i) => p[i] + t[i] * r * 0.7), t, r * 0.5, hex, k, METAL, 6);
  };
  return { rod, tube, disc, collar, stud, nrm, unit, cross };
}

// Where to cut a run of `lo` to `hi`: every `step`, at each of `must`, and finer inside the `dense` stretches [[a, b, step]].
function cutLine(lo, hi, step, must = [], dense = []) {
  const at = [...new Set([lo, hi, ...must, ...dense.flatMap((q) => [q[0], q[1]])].map((x) => +clamp(x, lo, hi).toFixed(4)))].sort((a, b) => a - b), out = [at[0]];
  for (let i = 0; i + 1 < at.length; i++) {
    const a = at[i], b = at[i + 1], m = (a + b) / 2, s = dense.reduce((k, q) => (m > q[0] && m < q[1] ? Math.min(k, q[2]) : k), step), n = Math.max(1, Math.ceil((b - a) / s - 1e-6));
    for (let j = 1; j <= n; j++) out.push(a + (b - a) * j / n);
  }
  return out;
}

// What the rock is made of: its two pictures and how many metres each covers (gl/room-mesh.js ROOM_TEXTURES).
const PIC = { lava: ['roomLava', 1.7], wall: ['roomBasalt', 2.6], floor: ['roomRopy', 2.2], plate: 'roomHandPlate', deck: ['roomChequer', 1.2], wood: ['roomWood', 1.1] };

/** Everything of the cave that belongs to the room. `holes` is what buildRoom cuts in each wall, `lamps` its live lights. */
export function drawCave(K, L, { D, DH, holes, lamps, lampOn }) {
  const C = L.spec.cave, doors = ['left', 'right'].flatMap((wall) => (holes[wall] || []).map((o) => ({ wall, a: o.a, b: o.b })));
  const G = { K, L, C, D, DH, doors, R: rockKit(K), tone: L.spec.tone || {}, soot: (L.spec.decor?.works?.lamps || []).filter((q) => q.kind === 'oil' && q.side) };
  // a room draws itself with lava whether its lamps are on or not
  shell(G); rockFloor(G);
  if (C.deck) deck(G);
  if (C.ribAt || C.ribs) for (const v of C.ribAt || ribsAt(C, D, doors)) rib(G, v);
  // each end's bulkhead stands on a sill let into the rock, which is lower than the deck
  for (const [v0, v1] of [[0, 0.05], [D - 0.05, D]]) { K.box(-C.hu, C.hu, v0, v1, -0.3, 0, STEEL, 0.6, null, METAL); const h = (C.deck?.half ?? 0.7) + 0.06; for (const s of [-1, 1]) K.box(s < 0 ? -C.hu : h, s < 0 ? -h : C.hu, v0 ? D - 0.09 : 0, v0 ? D : 0.09, 0, 0.07, G.tone.trim || STEEL, 0.9, null, METAL); }
  for (const o of doors) portal(G, o);
  for (const q of C.vents || []) vent(G, q, lamps, lampOn);
}

// ── the rock ──
function shell({ K, C, D, DH, doors, tone, soot }) {
  const J = CAVE_DOOR.jamb / 2, top = DH + CAVE_DOOR.head / 2, vents = C.vents || [];
  const vs = cutLine(0, D, 0.34, doors.flatMap((o) => [o.a - J, o.b + J]), vents.map((q) => [q.v - q.w * 0.75, q.v + q.w * 0.75, 0.085]));
  const ts = cutLine(0, 1, 1 / 40, [], vents.map((q) => { const a = caveT(C, q.side, q.v, Math.max(0.05, q.y - q.h * 0.95)), b = caveT(C, q.side, q.v, q.y + q.h * 0.95); return [Math.min(a, b), Math.max(a, b), 0.0075]; }));
  const P = vs.map((v) => ts.map((t) => { const [u, y] = cavePoint(C, v, t); return [u, v, y]; }));
  const n = vs.length, m = ts.length, base = K.C(tone.wall || '#ffffff', 1);
  // smooth normals off the grid's own neighbours, turned to look into the tube
  const NR = P.map((row, i) => row.map((p, j) => {
    const a = P[Math.max(0, i - 1)][j], b = P[Math.min(n - 1, i + 1)][j], c = P[i][Math.max(0, j - 1)], e = P[i][Math.min(m - 1, j + 1)];
    const x = [0, 1, 2].map((k) => b[k] - a[k]), y = [0, 1, 2].map((k) => e[k] - c[k]);
    let q = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]; const l = Math.hypot(...q) || 1; q = q.map((z) => z / l);
    const { shift, crown } = caveAt(C, p[1]);
    return (shift - p[0]) * q[0] + (crown * 0.42 - p[2]) * q[2] < 0 ? q.map((z) => -z) : q;
  }));
  const heat = (p) => { let k = 0; for (const q of vents) if (p[0] < 0 === (q.side === 'left')) k = Math.max(k, 1 - sstep(0.7, 1.9, Math.hypot((p[1] - q.v) / (q.w / 2), (p[2] - q.y) / (q.h * 0.8)))); return k; };
  const colAt = (p, q, t) => {
    const [u, v, y] = p, { crown, half } = caveAt(C, v), s = C.seed;
    // how far this stands in from the plain arch: hollows are darker and what juts is paler
    const [au, ay] = caveArch(C, v, t), jut = Math.hypot(au, ay - crown * 0.4) - Math.hypot(u, y - crown * 0.4);
    let c = base.map((x) => x * (0.9 + 0.16 * caveNoise(v * 0.6, y * 0.8 + u, s + 40) + clamp(jut * 1.6, -0.3, 0.4)));
    c = mix(c, c.map((x, i) => x * [1.42, 1.34, 1.2][i]), sstep(0.3, 0.85, q[2]) * 0.8);   // ash settled on the ledges
    const rust = sstep(0.28, 0.7, caveNoise(v * 0.75, u * 0.9 + y * 0.35, s + 41)); c = mix(c, c.map((x, i) => x * [1.4, 0.92, 0.66][i]), rust * 0.65);
    c = c.map((x) => x * (0.74 + 0.26 * sstep(0, 0.35, y)) * (1 - 0.24 * sstep(crown * 0.7, crown, y)));
    for (const l of soot) if (u < 0 === (l.side === 'left')) { const k = Math.exp(-(((v - l.v) / 0.24) ** 2)) * sstep(l.y, l.y + 0.35, y) * (1 - sstep(l.y + 0.5, l.y + 2, y)); c = c.map((x) => x * (1 - 0.72 * k)); }
    const h = heat(p); return h ? mix(c, c.map((x, i) => x * [1.05, 0.5, 0.36][i]), h).map((x) => x * (1 - 0.86 * sstep(0.5, 0.94, h + 0.1 * caveNoise(p[1] * 3.1, p[2] * 3.7, s + 43)))) : c;
  };
  const CO = P.map((row, i) => row.map((p, j) => colAt(p, NR[i][j], ts[j])));
  const VK = vents.length ? P.map((row) => row.map((p) => { const [u, v, y] = p; return ventDepth(C, u < 0 ? 'left' : 'right', v, y); })) : null;
  // the rock round the split is burnt black, which is what the crust starts as
  if (VK) CO.forEach((row, i) => row.forEach((c, j) => { const k = sstep(0, 0.16, VK[i][j]); if (k > 0) row[j] = c.map((x) => x * (1 - 0.94 * k)); }));
  const [key, tm] = PIC.wall, B = K.TB(key), run = (j, v) => ts[j] * (caveAt(C, v).half + caveAt(C, v).crown) * 1.45 / tm, uv = (i, j) => [vs[i] / tm, run(j, vs[i])];
  const wn = (q) => K.nrmOf(q[0], q[2], q[1]);
  for (let i = 0; i + 1 < n; i++) {
    const vm = (vs[i] + vs[i + 1]) / 2;
    for (let j = 0; j + 1 < m; j++) {
      const left = ts[j] + ts[j + 1] < 1, hole = doors.find((o) => (o.wall === 'left') === left && vm > o.a - J && vm < o.b + J);
      const ij = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], ps = ij.map(([a, b]) => P[a][b]);
      if (hole) {
        // the doorway: rock under the portal's head goes, and what crosses that line is cut back to it
        const lo = left ? [0, 1] : [3, 2], hi = left ? [3, 2] : [0, 1];
        if (hi.every((k) => ps[k][2] <= top)) continue;
        for (const k of [0, 1]) if (ps[lo[k]][2] < top) { const v = vs[i + (lo[k] === 1 || lo[k] === 2 ? 1 : 0)], [u, y] = cavePoint(C, v, caveT(C, left ? 'left' : 'right', v, top)); ps[lo[k]] = [u, v, y]; }
      }
      const kk = VK ? ij.map(([a, b]) => VK[a][b]) : [0, 0, 0, 0], ns = ij.map(([a, b]) => wn(NR[a][b]));
      // (lava only where all four corners are in the split: a cell on its rim is burnt rock, shading from one to the other)
      if (Math.min(...kk) > 0.16) {
        // the lava (gl/interiors.js material 54 draws its crust and its cracks): red says how deep in the split this is
        const cs = kk.map((k) => { const q = sstep(0.2, 0.9, k); return [q, q * 0.16, q * 0.02]; });
        K.quad(K.TB(PIC.lava[0]), ps, ns, cs, vents.some((q) => q.fall && (q.side === 'left') === left && Math.abs(ps[0][1] - q.v) < q.w) ? FALL : LAVA, ps.map((p) => [p[1] / PIC.lava[1], p[2] / PIC.lava[1]]), true, true);
      } else K.quad(B, ps, ns, ij.map(([a, b]) => CO[a][b]), MATTE, ij.map(([a, b]) => uv(a, b)), false, true);
    }
  }
}

function rockFloor({ K, C, D, doors, tone }) {
  const vs = cutLine(0, D, 0.3), M = 22, [key, tm] = PIC.floor, B = K.TB(key), base = K.C(tone.floor || '#ffffff', 1), h = C.deck ? C.deck.half - 0.12 : 0;
  const uAt = (v, j) => { const a = cavePoint(C, v, 0)[0], b = cavePoint(C, v, 1)[0]; return a - 0.02 + (b - a + 0.04) * j / M; };
  const y = (u, v) => caveRock(C, u, v), e = 0.05;
  const nr = (u, v) => { const du = (y(u + e, v) - y(u - e, v)) / (2 * e), dv = (y(u, v + e) - y(u, v - e)) / (2 * e), l = Math.hypot(du, dv, 1); return K.nrmOf(-du / l, 1 / l, -dv / l); };
  const col = (u, v) => {
    let c = base.map((x) => x * (0.92 + 0.2 * caveNoise(u * 0.9, v * 0.7, C.seed + 50) + clamp(y(u, v) + 0.12, -0.05, 0.12) * 1.2));
    const ash = sstep(0.1, 0.6, caveNoise(u * 0.7, v * 0.5, C.seed + 51)); c = mix(c, c.map((x, i) => x * [1.6, 1.5, 1.34][i]), ash * 0.5);
    return C.deck ? c.map((x) => x * (0.62 + 0.38 * sstep(C.deck.half - 0.1, C.deck.half + 0.4, Math.abs(u)))) : c;
  };
  for (let i = 0; i + 1 < vs.length; i++) for (let j = 0; j < M; j++) {
    const q = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]].map(([a, b]) => [uAt(vs[a], b), vs[a]]);
    if (h && q.every(([u]) => Math.abs(u) < h)) continue;
    K.quad(B, q.map(([u, v]) => [u, v, y(u, v)]), q.map(([u, v]) => nr(u, v)), q.map(([u, v]) => col(u, v)), MATTE, q.map(([u, v]) => [u / tm, v / tm]), false, true);
  }
  void doors;
}

// ── the deck: plate on timber, a kerb of angle iron, and the track let into it ──
const PLATES = ['#8b8d8e', '#7b7a76', '#94938e', '#6f7376', '#857a6c'];
function plate({ K, C }, u0, u1, v0, v1, i) {
  const [key, tm] = PIC.deck, g = 0.004, k = 0.62 + 0.16 * (caveNoise(i * 1.7, 2.3, C.seed + 60) + 1) / 2, o = i * 0.37;
  const ps = [[u0 + g, v0 + g, 0], [u1 - g, v0 + g, 0], [u1 - g, v1 - g, 0], [u0 + g, v1 - g, 0]];
  K.quad(K.TB(key), ps, [0, 1, 0], K.C(PLATES[i % PLATES.length], k), METAL, ps.map(([u, v]) => (i % 2 ? [u / tm + o, v / tm] : [v / tm + o, u / tm])));
}
function deck(G) {
  const { K, C, D, doors, R } = G, h = C.deck.half, kerb = (u0, u1, v0, v1) => K.box(u0, u1, v0, v1, -0.07, 0.006, STEEL, 0.85, null, METAL);
  const pads = C.pads || [], gaps = (s) => [...doors.filter((o) => (o.wall === 'left') === (s < 0)).map((o) => [o.a - 0.1, o.b + 0.1]), ...pads.filter((q) => (s < 0 ? q[1] < 0 && q[1] >= -h - 0.02 : q[0] > 0 && q[0] <= h + 0.02)).map((q) => [q[2], q[3]])].sort((a, b) => a[0] - b[0]);
  // what shows down a joint: the dark under it (the rock isn't laid there, and without this it was the ground outside)
  K.quad(K.solid, [[-h - 0.02, 0, -0.16], [h + 0.02, 0, -0.16], [h + 0.02, D, -0.16], [-h - 0.02, D, -0.16]], [0, 1, 0], K.C('#0b0a0a', 1), MATTE, null, false, true);
  // the plates, cut a little differently each length: nobody had a stack of the same ones
  let i = 0;
  for (let v = 0; v < D - 0.01;) {
    const l = Math.min(D - v, 1.05 + 0.4 * (caveNoise(v, 7.7, C.seed + 61) + 1) / 2), e = D - v - l < 0.4 ? D : v + l;
    const cut = C.rail ? [-h, -0.37, -0.23, 0.23, 0.37, h] : [-h, 0.12 * caveNoise(v, 1, C.seed), h];
    for (let q = 0; q + 1 < cut.length; q++) { if (C.rail && (q === 1 || q === 3)) continue; plate(G, cut[q], cut[q + 1], v, e, i++); for (const s of [cut[q] + 0.07, cut[q + 1] - 0.07]) for (const w of [v + 0.08, e - 0.08]) R.disc([s, w, 0.003], [0, 0, 1], 0.014, '#55585a', 0.8, METAL, 6); }
    v = e;
  }
  if (C.rail) for (const s of [-0.3, 0.3]) {
    // a channel either side of the head, and the head worn bright by wheels
    K.box(s - 0.07, s + 0.07, 0, D, -0.05, -0.028, '#191a1b', 0.9, null, MATTE);
    for (const q of [-1, 1]) K.box(s + q * 0.07 - 0.006, s + q * 0.07 + 0.006, 0, D, -0.03, 0.002, STEEL, 1, null, METAL);
    K.box(s - 0.022, s + 0.022, 0, D, -0.03, 0.009, BRIGHT, 1.1, null, METAL);
    for (let v = 0.45; v < D; v += 0.9) for (const q of [-1, 1]) R.stud([s + q * 0.045, v, -0.028], [0, 0, 1], 0.011, STEEL, 0.9);
  }
  // the timber under it, its ends showing past the kerb, and the kerb itself
  for (let v = 0.3; v < D; v += 0.62) K.box(-h - 0.09, h + 0.09, v - 0.05, v + 0.05, -0.15, -0.013, '#ffffff', 0.8, { t: PIC.wood[0], c: TIMBER }, MATTE);
  for (const s of [-1, 1]) {
    let v0 = 0; for (const [a, b] of [...gaps(s), [D, D]]) { if (a > v0 + 0.05) { kerb(s < 0 ? -h - 0.012 : h, s < 0 ? -h : h + 0.012, v0, a); } v0 = Math.max(v0, b); }
  }
  // the way out to a side doorway, plated the same
  for (const o of doors) {
    const s = o.wall === 'left' ? -1 : 1, a = o.a - 0.1, b = o.b + 0.1, n = Math.max(1, Math.round((C.hu - h) / 0.9));
    K.quad(K.solid, [[s * h, a, -0.16], [s * (C.hu + 0.14), a, -0.16], [s * (C.hu + 0.14), b, -0.16], [s * h, b, -0.16]], [0, 1, 0], K.C('#0b0a0a', 1), MATTE, null, false, true);
    for (let q = 0; q < n; q++) { const x = h + (C.hu - h) * q / n, z = h + (C.hu - h) * (q + 1) / n; plate(G, s < 0 ? -z : x, s < 0 ? -x : z, a, b, 40 + q + i); }
    for (const v of [a - 0.012, b]) kerb(s < 0 ? -C.hu : h, s < 0 ? -h : C.hu, v, v + 0.012);
    for (const v of [a + 0.15, b - 0.15]) K.box(s < 0 ? -C.hu : h, s < 0 ? -h : C.hu, v - 0.05, v + 0.05, -0.15, -0.013, '#ffffff', 0.7, { t: PIC.wood[0], c: TIMBER }, MATTE);
  }
  // the pads: boards, laid across, no two the same shade
  for (const [u0, u1, v0, v1] of pads) {
    const n = Math.max(2, Math.round((v1 - v0) / 0.19)), w = (v1 - v0) / n;
    for (let q = 0; q < n; q++) { const k = 0.72 + 0.3 * (caveNoise(q * 3.1, u0 + v0, C.seed + 62) + 1) / 2, j = 0.03 * caveNoise(q * 2.3, v0, C.seed + 63); K.box(u0 + (u0 < 0 ? j : 0), u1 + (u0 < 0 ? 0 : j), v0 + q * w + 0.005, v0 + (q + 1) * w - 0.005, -0.035, 0, '#ffffff', k, { t: PIC.wood[0], c: TIMBER }, MATTE); }
    for (const u of [u0 + 0.12, u1 - 0.12]) K.box(u - 0.05, u + 0.05, v0 + 0.03, v1 - 0.03, -DROP - 0.03, -0.035, '#ffffff', 0.6, { t: PIC.wood[0], c: TIMBER }, MATTE);
  }
}

// ── the ribs: rolled joists bent to the tube, bolted at the crown and wedged off the rock ──
/** Where the ribs stand: every `ribs` metres, moved off a doorway's portal. */
export function ribsAt(C, D, doors = []) {
  const n = Math.max(1, Math.round(D / C.ribs)), out = [];
  for (let i = 0; i < n; i++) {
    let v = (i + 0.5) * D / n;
    for (const o of doors) if (v > o.a - 0.5 && v < o.b + 0.5) v = v < (o.a + o.b) / 2 ? o.a - 0.5 : o.b + 0.5;
    if (!(C.vents || []).some((q) => Math.abs(v - q.v) < q.w / 2 + 0.25)) out.push(v); else out.push(v < C.vents[0].v ? C.vents[0].v - C.vents[0].w / 2 - 0.4 : C.vents[0].v + C.vents[0].w / 2 + 0.4);
  }
  return [...new Set(out.map((v) => +v.toFixed(3)))].filter((v) => v > 0.25 && v < D - 0.25);
}
const RIB = Object.freeze({ in0: 0.05, in1: 0.23, half: 0.07 });
function rib({ K, C, R, tone }, v) {
  const N = 30, hex = tone.trim || STEEL, pt = (t, inset, dv) => { const [u, y] = caveArch(C, v, t, inset); return [u, v + dv, y]; }, tAt = (i) => i / N;
  const face = (a, b, c, d, dir, k) => K.quad(K.solid, [a, b, c, d], dir, K.C(hex, k), METAL, null, false, true);
  for (let i = 0; i < N; i++) {
    const a = tAt(i), b = tAt(i + 1), A = pt(a, RIB.in1, 0), B = pt(b, RIB.in1, 0), e = R.unit([0, 1, 2].map((q) => B[q] - A[q])), { shift, crown } = caveAt(C, v);
    let inw = [-e[2], 0, e[0]]; if ((shift - A[0]) * inw[0] + (crown * 0.4 - A[2]) * inw[2] < 0) inw = inw.map((x) => -x);
    const n = R.nrm(inw), h = RIB.half, th = 0.016;
    face(pt(a, RIB.in1, -h), pt(b, RIB.in1, -h), pt(b, RIB.in1, h), pt(a, RIB.in1, h), n, 1.05);
    for (const s of [-1, 1]) {
      face(pt(a, RIB.in1, s * h), pt(b, RIB.in1, s * h), pt(b, RIB.in1 - th, s * h), pt(a, RIB.in1 - th, s * h), K.nrmOf(0, 0, s), 1.2);
      face(pt(a, RIB.in1 - th, s * h), pt(b, RIB.in1 - th, s * h), pt(b, RIB.in1 - th, s * 0.008), pt(a, RIB.in1 - th, s * 0.008), n.map((x) => -x), 0.55);
      face(pt(a, RIB.in1 - th, s * 0.008), pt(b, RIB.in1 - th, s * 0.008), pt(b, RIB.in0, s * 0.008), pt(a, RIB.in0, s * 0.008), K.nrmOf(0, 0, s), 0.8);
      if (i % 2 === 0) R.stud(pt((a + b) / 2, RIB.in1, s * 0.045), inw, 0.012, hex, 1.3);
    }
  }
  // the joint at the crown and one each side: fishplates with six bolts
  for (const t of [0.5, 0.24, 0.76]) for (const s of [-1, 1]) {
    const c = pt(t, 0.14, s * 0.02), a = pt(t - 0.028, 0.14, s * 0.02), e = R.unit([0, 1, 2].map((q) => c[q] - a[q])), w = [-e[2], 0, e[0]], at = (x, y) => [c[0] + e[0] * x + w[0] * y, c[1], c[2] + e[2] * x + w[2] * y];
    face(at(-0.22, -0.055), at(0.22, -0.055), at(0.22, 0.055), at(-0.22, 0.055), K.nrmOf(0, 0, s), 1.25);
    for (const x of [-0.16, 0, 0.16]) for (const y of [-0.028, 0.028]) R.stud([at(x, y)[0], c[1] + s * 0.001, at(x, y)[2]], [0, s, 0], 0.013, BRIGHT, 0.8);
  }
  // hardwood wedges driven in behind it, and its feet on plates
  for (const t of [0.13, 0.33, 0.45, 0.62, 0.71, 0.86]) { const [u, y] = caveArch(C, v, t, -0.02), j = 0.03 * caveNoise(t * 40, v, C.seed); K.box(u - 0.09, u + 0.09, v - 0.05 + j, v + 0.05 + j, y - 0.06, y + 0.06, '#ffffff', 0.85, { t: PIC.wood[0], c: '#8a6a44' }, MATTE); }
  for (const s of [0, 1]) { const [u] = caveArch(C, v, s, 0.14); K.box(u - 0.16, u + 0.16, v - 0.13, v + 0.13, -0.02, 0.025, hex, 0.9, null, METAL); for (const a of [-0.12, 0.12]) for (const b of [-0.095, 0.095]) R.stud([u + a, v + b, 0.025], [0, 0, 1], 0.015, BRIGHT, 0.8); }
}

// ── a doorway in the side: a riveted portal from the wall out past the rock, and the weight its door hangs against ──
function portal({ K, C, DH, R, tone }, o) {
  const s = o.wall === 'left' ? -1 : 1, J = CAVE_DOOR.jamb, top = DH + CAVE_DOOR.head, hex = tone.trim || STEEL;
  const near = caveClear(C, o.wall, o.a - J - 0.1, o.b + J + 0.1, [0.4, 0.9, 1.5, DH, top]) - 0.07, u = (x) => s * x, tex = { t: PIC.plate, c: hex };
  const slab = (x0, x1, v0, v1, y0, y1, k = 1) => K.box(Math.min(u(x0), u(x1)), Math.max(u(x0), u(x1)), v0, v1, y0, y1, '#ffffff', k, tex, METAL);
  const far = C.hu + 0.14;   // (through the wall's own depth, to meet the next room's)
  slab(near, far, o.a - J, o.a, -0.2, top); slab(near, far, o.b, o.b + J, -0.2, top); slab(near, far, o.a, o.b, DH, top);
  // an angle round its edge and rivets down it
  const f = near - 0.012, edge = (v0, v1, y0, y1) => K.box(Math.min(u(f), u(near)), Math.max(u(f), u(near)), v0, v1, y0, y1, hex, 1.35, null, METAL);
  edge(o.a - 0.05, o.a, 0, DH + 0.05); edge(o.b, o.b + 0.05, 0, DH + 0.05); edge(o.a - 0.05, o.b + 0.05, DH, DH + 0.05);
  edge(o.a - J, o.a - J + 0.03, 0, top); edge(o.b + J - 0.03, o.b + J, 0, top); edge(o.a - J, o.b + J, top - 0.03, top);
  for (let y = 0.14; y < top - 0.1; y += 0.2) for (const v of [o.a - J / 2 - 0.02, o.b + J / 2 + 0.02]) R.stud([u(near), v, y], [-s, 0, 0], 0.014, hex, 1.5);
  for (let v = o.a + 0.1; v < o.b; v += 0.2) R.stud([u(near), v, top - 0.085], [-s, 0, 0], 0.014, hex, 1.5);
  // the counterweight: a chain over a pulley on the head, and an iron slug on two guide rods
  const w = o.b + J + 0.17, x = u(near - 0.06), wy = 1.05;
  K.box(Math.min(x, u(near + 0.5)), Math.max(x, u(near + 0.5)), w - 0.03, w + 0.03, top - 0.05, top, hex, 1, null, METAL);
  R.collar([x, w - 0.022, top - 0.11], [0, 1, 0], 0.044, 0.085, '#7d6a3a', 1, METAL, 12);
  for (const q of [-0.09, 0.09]) R.rod([x, w + q, 0.05], [x, w + q, top - 0.05], 0.009, BRIGHT, 0.8);
  R.rod([x, w, wy + 0.2], [x, w, top - 0.11], 0.007, '#8a8c8c', 0.9);
  K.lathe(x, w, [[0, wy - 0.2], [0.075, wy - 0.2], [0.08, wy - 0.18], [0.08, wy + 0.16], [0.06, wy + 0.2], [0, wy + 0.2]], '#2c2d2f', 1, 14, SATIN);
  K.lathe(x, w, [[0.0815, wy - 0.06], [0.0815, wy + 0.02]], '#b8a25a', 1, 14, METAL);
}

// ── a fall of it: no bars, only its light, in a stack down the middle of the opening ──
function fall({ K, C, L }, q, s, lamps, lampOn) {
  const burn = lampOn ? { molten: true } : { molten: true, fire: true };   // (with the lamps out it's all there is, and burns on: room-interiors.js `dusk`)
  const hot = [2.3, 0.66, 0.17], x = s * (caveClear(C, q.side, q.v - q.w / 3, q.v + q.w / 3, [q.y]) - 0.35);
  for (const [dv, dy, k] of [[0, 0, 2.0], [-0.33, 0.25, 1.2], [0.33, 0.25, 1.2], [0, -0.35, 1.2]]) { const l = { k, r: 1.7, shape: 'globe', tint: hot }, at = [x, q.v + dv * q.w, Math.max(0.3, q.y + dy * q.h)]; if (!dv && !dy) lamps.push({ p: L.world(...at), annex: false, ...l, ...burn }); else if (K.fit && lampOn) K.fit(...at, l); }
}

// ── the lava's bars: an iron grille bolted to the rock, and what people hang on it ──
function vent({ K, C, R, L }, q, lamps, lampOn) {
  const s = q.side === 'left' ? -1 : 1, v0 = q.v - q.w / 2 - 0.16, v1 = q.v + q.w / 2 + 0.16, y0 = Math.max(0.22, q.y - q.h / 2 - 0.2), y1 = q.y + q.h / 2 + 0.24, x = s * (caveClear(C, q.side, v0, v1, [y0, q.y, y1]) - 0.05);
  if (q.fall) return fall({ K, C, L }, q, s, lamps, lampOn);
  const flat = (a, b, w, k = 1) => { const up = Math.abs(a[2] - b[2]) > Math.abs(a[1] - b[1]); K.box(x - 0.008, x + 0.008, Math.min(a[1], b[1]) - (up ? w : 0), Math.max(a[1], b[1]) + (up ? w : 0), Math.min(a[2], b[2]) - (up ? 0 : w), Math.max(a[2], b[2]) + (up ? 0 : w), '#3a3231', k, null, METAL); };
  for (const y of [y0, y1]) flat([x, v0, y], [x, v1, y], 0.026); for (const v of [v0, v1]) flat([x, v, y0], [x, v, y1], 0.026);
  const n = Math.max(2, Math.round((v1 - v0) / 0.19));
  for (let i = 1; i < n; i++) { const v = v0 + (v1 - v0) * i / n; R.rod([x, v, y0], [x, v, y1], 0.011, '#4a3f3c', 1, METAL, 6); }
  for (const v of [v0, (v0 + v1) / 2, v1]) for (const y of [y0, y1]) { R.rod([x, v, y], [s * C.hu, v, y], 0.014, '#3a3231', 1); R.stud([x - s * 0.008, v, y], [-s, 0, 0], 0.018, '#6a625c', 1.1); }
  // its light: the split is long, so it's three, and one of them lights whoever walks past
  const hot = [2.1, 0.62, 0.17], fx = x - s * 0.22;
  for (const k of [-0.32, 0, 0.32]) { const l = { k: 0.95, r: 1.15, shape: 'globe', tint: hot }; if (k === 0) lamps.push({ p: L.world(fx, q.v, q.y), annex: false, ...l, molten: true, ...(lampOn ? {} : { fire: true }) }); else if (K.fit && lampOn) K.fit(fx, q.v + k * q.w, q.y + 0.05, l); }
  if (!q.dry) return;
  // the washing: socks over the top bar, a shirt, and a kettle on a hook where it'll boil by itself
  const cloth = (v, w, len, hex, foot = 0) => {
    const X = x - s * 0.02, back = x + s * 0.02, dip = 0.012 * caveNoise(v * 9, 1, 5), nn = K.nrmOf(-s, 0.1, 0);
    const P = [[X, v - w / 2, y1 + 0.03], [X, v + w / 2, y1 + 0.03], [X - s * 0.012, v + w / 2 + dip, y1 - len], [X - s * 0.012, v - w / 2 + dip, y1 - len]];
    K.quad(K.solid, P, nn, K.C(hex, 1), CLOTH, null, false, true); K.quad(K.solid, P.map((p) => [back, p[1], Math.max(p[2], y1 - len * 0.55)]), K.nrmOf(s, 0, 0), K.C(hex, 0.8), CLOTH, null, false, true);
    K.quad(K.solid, [P[0], P[1], [back, v + w / 2, y1 + 0.03], [back, v - w / 2, y1 + 0.03]], [0, 1, 0], K.C(hex, 1.1), CLOTH, null, false, true);
    if (foot) K.quad(K.solid, [P[3], P[2], [P[2][0] - s * 0.004, P[2][1] + foot, P[2][2] - 0.035], [P[3][0] - s * 0.004, P[3][1] + foot * 0.5, P[3][2] - 0.07]], nn, K.C(hex, 0.92), CLOTH, null, false, true);
  };
  cloth(v0 + 0.3, 0.085, 0.24, '#8a8f7c', 0.1); cloth(v0 + 0.43, 0.085, 0.22, '#8a8f7c', 0.1); cloth(v0 + 0.62, 0.09, 0.25, '#a4553c', 0.1); cloth(v0 + 0.78, 0.085, 0.23, '#c9bfa4', 0.1);
  // the shirt, hung by its tail: pleats down it, and its sleeves
  const shirt = (v, w, len, hex) => {
    const n = 9, X = (i) => x - s * (0.022 + 0.014 * Math.sin(i * 2.1) * 1), at = (i, f) => [X(i) - s * 0.01 * f, v - w / 2 + w * i / n + 0.012 * f * Math.sin(i * 1.7), y1 + 0.03 - len * f - (f === 1 ? 0.018 * Math.cos(i * 1.4) : 0)];
    for (let i = 0; i < n; i++) for (const [a, b] of [[0, 0.5], [0.5, 1]]) K.quad(K.solid, [at(i, a), at(i + 1, a), at(i + 1, b), at(i, b)], K.nrmOf(-s, 0.1, 0.8 * Math.cos(i * 2.1 + 1)), K.C(hex, (0.84 + 0.22 * (i % 2)) * (b === 1 ? 0.92 : 1)), CLOTH, null, false, true);
    K.quad(K.solid, [at(0, 0), at(n, 0), [x + s * 0.02, v + w / 2, y1 + 0.03], [x + s * 0.02, v - w / 2, y1 + 0.03]], [0, 1, 0], K.C(hex, 1.1), CLOTH, null, false, true);
    for (const e of [-1, 1]) { const a = v + e * w * 0.42, L = [[a, y1 + 0.03 - len * 0.72], [a + e * 0.075, y1 + 0.03 - len * 0.8], [a + e * 0.1, y1 - len * 1.28], [a + e * 0.02, y1 - len * 1.3]]; K.quad(K.solid, L.map(([V, Y], i) => [x - s * (0.036 + (i > 1 ? 0.012 : 0)), V, Y]), K.nrmOf(-s, 0.05, e * 0.4), K.C(hex, 0.98), CLOTH, null, false, true); }
    // its buttons and the band of the collar, upside down at the bottom
    K.quad(K.solid, [[-0.07, 0.0], [0.07, 0.0], [0.055, -0.045], [-0.055, -0.045]].map(([V, Y]) => [x - s * 0.04, v + V, y1 + 0.03 - len + Y]), K.nrmOf(-s, 0, 0), K.C(hex, 1.2), CLOTH, null, false, true);
    for (let i = 1; i < 5; i++) R.disc([x - s * 0.046, v, y1 + 0.03 - len * i * 0.21], [-s, 0, 0], 0.007, '#d8cfb8', 1, SATIN, 6);
  };
  shirt(v1 - 0.55, 0.42, 0.5, '#55657c');
  const kv = q.v + 0.2, ky = y1 - 0.34, kx = x - s * 0.13;
  R.tube([[x, kv, y1], [kx, kv, y1 + 0.02], [kx, kv, ky + 0.2]], 0.006, '#6a625c', 1);
  K.lathe(kx, kv, [[0, ky], [0.085, ky], [0.1, ky + 0.03], [0.092, ky + 0.1], [0.05, ky + 0.135], [0.045, ky + 0.145], [0.012, ky + 0.15], [0.014, ky + 0.17], [0, ky + 0.175]], '#6b4a34', 1, 16, METAL);
  R.tube([[kx, kv - 0.08, ky + 0.11], [kx, kv - 0.06, ky + 0.19], [kx, kv + 0.06, ky + 0.19], [kx, kv + 0.08, ky + 0.11]], 0.006, '#2a2523', 1); R.tube([[kx, kv + 0.09, ky + 0.05], [kx, kv + 0.17, ky + 0.12]], 0.013, '#6b4a34', 1.1);
}
