// A ROOM'S LIGHT, BAKED (docs/proposals/room-mood.md). The light every fitting in a room throws, with the shadows of what
// stands in it and one bounce off its walls, worked out once on a grid through the room's air when its mesh is built and
// read back by gl/interiors.js as two 3-D textures. The shader's own lamps (gl/room-light.js) are six at most, light
// through everything and cost the same again for each; here a sconce, a cove and a picture light cost nothing to draw.
//
// Pure sums over the built mesh: no GL, no DOM, so it runs in the mesh worker (room-mesh-worker.js) and in Node.
//
// THE GRID is in the room's plan: x is u, y is v, z is the height, each from the room's own walls and floor, so a cell's
// middle is never inside a wall. THE LIGHT is in the units gl/room-light.js's lamps are, at the dimmer's full: the
// shader scales it (its `expo`, the room's `gain` and the dimmer), so the dimmer and the switch need no new bake.
import { STRIDE } from './ballpark-mesh.js';

// 'cell' the finest grid (metres) and 'cells' the most of them, a bigger room taking bigger cells; 'near' how far round a
// lamp its own fitting is left out of its shadows (metres); 'bounce' what comes back off the walls; 'least' the light
// below which a lamp isn't followed any further; 'warm' a plain lamp's colour over its own tint; 'expo' the least and the
// most a room's light is turned up to bring its middle to one (below)
export const BAKE_TUNE = { cell: 0.18, cells: 90000, near: 0.42, bounce: 0.5, least: 0.006, warm: [1.22, 0.9, 0.56], expo: [0.6, 14] };

// materials that are lights themselves (gl/room-mesh.js GLOW, LAMP, a fire) and let no shadow fall: a silk shade is lit through
const GLOWS = new Set([40, 42, 43, 54]);
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// HOW A FITTING THROWS ITS LIGHT, by its `shape`, along a way out of it (`up` the height of that unit vector):
//   none    a bulb in a shade or a ceiling fitting, most of it down (gl/room-light.js's own)
//   globe   the same all round
//   drum    an open silk shade: a cone up, a cone down, and a little through the silk
//   shade   a shade on a ceiling's flex: down and out over the room, with a soft spill on the ceiling round it
//   down    a trough or a hood: a pool under it
//   up      a cove or a half shell: up the wall and over the ceiling
const SHAPES = {
  lamp: (up) => 0.35 + 0.65 * sstep(-0.15, 0.35, -up),
  globe: () => 0.85,
  drum: (up) => 0.24 + 0.95 * sstep(0.5, 0.78, up) + 1.05 * sstep(0.42, 0.72, -up),
  shade: (up) => 0.2 + 0.16 * sstep(0.1, 0.9, up) + 0.95 * sstep(0.05, 0.7, -up),
  down: (up) => 0.05 + 1.1 * sstep(0.22, 0.62, -up),
  up: (up) => 0.07 + 1.0 * sstep(-0.05, 0.5, up),
};
// how strong each is against its own `k`: those were picked for a room with six lamps and a white fill, where a standard
// lamp only had to show as lit and a cove wasn't a light at all
const WEIGHT = { lamp: 1, globe: 0.8, drum: 2.1, shade: 1.5, down: 2.2, up: 0.5 };
const falloff = (d2, r) => 1 / (1 + 1.1 * d2 / (r * r));

// THREE FLOATS IN 32 BITS, as WebGL2's RGB9_E5 takes them (UNSIGNED_INT_5_9_9_9_REV): it filters everywhere, and eight
// bits a channel stepped in a dark corner.
export function rgb9e5(r, g, b) {
  const m = Math.max(r, g, b);
  if (!(m > 1e-7)) return 0;
  let e = Math.max(-16, Math.floor(Math.log2(m))) + 1, k = Math.pow(2, 9 - e);
  if (Math.round(m * k) > 511) { e++; k /= 2; }
  const c = (v) => Math.max(0, Math.min(511, Math.round(v * k)));
  return ((e + 15) << 27 | c(b) << 18 | c(g) << 9 | c(r)) >>> 0;
}

// How much of each cell is filled, 0 to 1, off the built mesh: every triangle inside the shell, sampled about twice a cell.
// The walls, the floor and the ceiling aren't in it: they're the grid's own edges.
function fill(m, G) {
  const { nu, nv, ny, cu, cv, cy, w, d, h, inv } = G, occ = new Float32Array(nu * nv * ny);
  const shell = 0.03, p = [0, 0, 0], q = [0, 0, 0], s = [0, 0, 0];
  for (const b of [m.solid, ...(m.textured ? m.textured.values() : [])]) {
    if (!b?.data) continue;
    const D = b.data, end = b.n * STRIDE, least = Math.min(cu, cv, cy) * 0.55, face = cu * cv;
    for (let o = 0; o < end; o += STRIDE * 3) {
      if (GLOWS.has(D[o + 11])) continue;
      inv(D, o, p); inv(D, o + STRIDE, q); inv(D, o + STRIDE * 2, s);
      // wholly outside the room, or lying on one of its faces
      if (Math.max(p[0], q[0], s[0]) < shell || Math.min(p[0], q[0], s[0]) > w - shell || Math.max(p[1], q[1], s[1]) < shell || Math.min(p[1], q[1], s[1]) > d - shell
        || Math.max(p[2], q[2], s[2]) < shell || Math.min(p[2], q[2], s[2]) > h - shell) continue;
      const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = s[0] - p[0], by = s[1] - p[1], bz = s[2] - p[2];
      const area = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
      if (!(area > 1e-7)) continue;
      const na = Math.max(1, Math.min(160, Math.ceil(Math.hypot(ax, ay, az) / least))), nb = Math.max(1, Math.min(160, Math.ceil(Math.hypot(bx, by, bz) / least)));
      const each = area / (na * nb) / face;
      for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
        let a = (i + 0.5) / na, c = (j + 0.5) / nb;
        if (a + c > 1) { a = 1 - a; c = 1 - c; }
        const x = Math.floor((p[0] + ax * a + bx * c) / cu), y = Math.floor((p[1] + ay * a + by * c) / cv), z = Math.floor((p[2] + az * a + bz * c) / cy);
        if (x < 0 || y < 0 || z < 0 || x >= nu || y >= nv || z >= ny) continue;
        occ[x + nu * (y + nv * z)] += each;
      }
    }
  }
  // (a face right across a cell fills it; a baluster or a chair leg only thins the light)
  for (let i = 0; i < occ.length; i++) occ[i] = Math.min(1, occ[i] * 0.85);
  return occ;
}

// How much light gets from a cell to a point (both in cells), through what's between: `skip` cells at the far end are the
// fitting's own.
function clear(occ, nu, nv, ny, x, y, z, tx, ty, tz, skip) {
  const dx = tx - x, dy = ty - y, dz = tz - z, n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)));
  if (n < 2) return 1;
  const sx = dx / n, sy = dy / n, sz = dz / n, end = n - skip;
  let T = 1, px = x + sx, py = y + sy, pz = z + sz;
  for (let i = 1; i < end; i++, px += sx, py += sy, pz += sz) {
    const a = (px + 0.5) | 0, b = (py + 0.5) | 0, c = (pz + 0.5) | 0;
    if (px < -0.5 || py < -0.5 || pz < -0.5 || a >= nu || b >= nv || c >= ny) continue;
    const o = occ[a + nu * (b + nv * c)];
    if (o > 0.02) { T *= 1 - o; if (T < 0.03) return 0; }
  }
  return T;
}

// a running-mean blur along each axis in turn, `r` cells either way, the room's edges holding their own value
function blur(src, n, rs) {
  const [nu, nv, ny] = n, stride = [1, nu, nu * nv];
  let a = src;
  for (let ax = 0; ax < 3; ax++) {
    const r = rs[ax], N = n[ax], S = stride[ax], out = new Float32Array(a.length), k = 1 / (2 * r + 1);
    if (r < 1) continue;
    const [A, B] = ax === 0 ? [nv, ny] : ax === 1 ? [nu, ny] : [nu, nv], sA = ax === 0 ? nu : 1, sB = ax === 2 ? nu : nu * nv;
    for (let j = 0; j < B; j++) for (let i = 0; i < A; i++) {
      const o = i * sA + j * sB, at = (q) => a[o + S * (q < 0 ? 0 : q >= N ? N - 1 : q)];
      let s = 0;
      for (let q = -r; q <= r; q++) s += at(q);
      for (let q = 0; q < N; q++) { out[o + S * q] = s * k; s += at(q + r + 1) - at(q - r); }
    }
    a = out;
  }
  return a;
}

// `m` is buildRoom's (its batches, `bakeLamps`, `windows`), `L` its layout, `mood` its spec's ({ bounce }). Returns
// { n: [nu, nv, ny], light: Uint32Array (RGB9_E5), way: Uint8Array (RGBA8: which way most of it comes from, signed, its
// length how much of it does; alpha how much of the panes a point sees), mean (the light in the middle of the room's air),
// lamps (the strongest fittings as gl/room-light.js takes them, for the people), plan }, or null with no lamp on.
export function bakeRoomLight(m, L, mood = {}) {
  const lamps = (m.bakeLamps || []).filter((l) => l && l.p && l.k > 0);
  if (!lamps.length || !(L.w > 0) || !(L.d > 0) || !(L.h > 0)) return null;
  const T = BAKE_TUNE, w = L.w, d = L.d, h = L.h, at = L.at, r = L.r, f = L.f, floor = L.floor || 0;
  const c = Math.max(T.cell, Math.cbrt(w * d * h / T.cells));
  const nu = Math.max(4, Math.round(w / c)), nv = Math.max(4, Math.round(d / c)), ny = Math.max(4, Math.round(h / c)), n = [nu, nv, ny], N = nu * nv * ny;
  const cu = w / nu, cv = d / nv, cy = h / ny;
  // the mesh's frame to the plan's, off the corner at the front wall's left end (room-layout.js world: at + r·u − f·v)
  const inv = (D, o, out) => { const x = D[o] - at[0], z = D[o + 2] - at[2]; out[0] = x * r[0] + z * r[2] + w / 2; out[1] = -(x * f[0] + z * f[2]); out[2] = D[o + 1] - floor; };
  const occ = fill(m, { nu, nv, ny, cu, cv, cy, w, d, h, inv });
  const R = new Float32Array(N), Gr = new Float32Array(N), B = new Float32Array(N), X = new Float32Array(N), Y = new Float32Array(N), Z = new Float32Array(N), q = [0, 0, 0];
  for (const l of lamps) {
    inv(l.p, 0, q);
    const [lx, ly, lz] = q, tint = colourOf(l), shape = SHAPES[l.shape] || SHAPES.lamp, rr = l.r || 1, k = l.k * weightOf(l), lum = (tint[0] + tint[1] + tint[2]) / 3;
    const tx = lx / cu - 0.5, ty = ly / cv - 0.5, tz = lz / cy - 0.5, skip = Math.ceil((l.near ?? T.near) / c);
    // past this far off it's under `least` whatever it hits
    // (and never past a few times its own size: forty small ones followed right across the lobby were half the bake)
    const reach = Math.min(rr < 1 ? 5 * rr : 99, rr * Math.sqrt(Math.max(0, (k * lum * 1.3 / T.least - 1) / 1.1)));
    const x0 = Math.max(0, Math.floor((lx - reach) / cu)), x1 = Math.min(nu - 1, Math.ceil((lx + reach) / cu));
    const y0 = Math.max(0, Math.floor((ly - reach) / cv)), y1 = Math.min(nv - 1, Math.ceil((ly + reach) / cv));
    const z0 = Math.max(0, Math.floor((lz - reach) / cy)), z1 = Math.min(ny - 1, Math.ceil((lz + reach) / cy));
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = lx - (x + 0.5) * cu, dy = ly - (y + 0.5) * cv, dz = lz - (z + 0.5) * cy, d2 = dx * dx + dy * dy + dz * dz, len = Math.sqrt(d2) || 1e-4;
      let e = k * falloff(d2, rr) * shape(-dz / len);
      // (out to nothing at its reach, or the box it's followed in would show as an edge)
      const far = len / Math.max(reach, 1e-3); e *= Math.max(0, 1 - far * far);
      if (e * lum < T.least * 0.25) continue;
      e *= clear(occ, nu, nv, ny, x, y, z, tx, ty, tz, skip);
      if (!(e > 0)) continue;
      const i = x + nu * (y + nv * z), g = e * lum / len;
      R[i] += e * tint[0]; Gr[i] += e * tint[1]; B[i] += e * tint[2];
      X[i] += dx * g; Y[i] += dy * g; Z[i] += dz * g;
    }
  }
  // A CELL INSIDE SOMETHING takes what's round it, or the face it's behind would read its dark
  const solid = (i) => occ[i] > 0.6;
  for (const A of [R, Gr, B, X, Y, Z]) {
    const was = A.slice();
    for (let z = 0; z < ny; z++) for (let y = 0; y < nv; y++) for (let x = 0; x < nu; x++) {
      const i = x + nu * (y + nv * z);
      if (!solid(i)) continue;
      let s = 0, k = 0;
      for (const [a, b, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const p = x + a, t = y + b, v = z + e;
        if (p < 0 || t < 0 || v < 0 || p >= nu || t >= nv || v >= ny) continue;
        const j = p + nu * (t + nv * v);
        if (!solid(j)) { s += was[j]; k++; }
      }
      if (k) A[i] = s / k;
    }
  }
  // THE BOUNCE: what falls on the walls and the furniture comes back spread over a metre and a half, and again over three,
  // in the walls' colour. It's from all round, so it adds to the light and not to the way it comes from.
  const bk = T.bounce * (Number.isFinite(mood?.bounce) ? mood.bounce : 1), wall = hexLin(L.spec?.tone?.wall) || [0.7, 0.66, 0.6], top = Math.max(...wall, 0.05);
  const hue = wall.map((v) => 0.45 + 0.55 * v / top), wide = (k) => [Math.max(1, Math.round(k / cu)), Math.max(1, Math.round(k / cv)), Math.max(1, Math.round(k / cy))];
  const meanB = [0, 0, 0];
  [R, Gr, B].forEach((A, k) => {
    const near = blur(blur(A, n, wide(0.55)), n, wide(0.8)), far = blur(near, n, wide(1.9));
    let s = 0;
    for (let i = 0; i < N; i++) { const b = bk * hue[k] * (0.6 * near[i] + 0.55 * far[i]); s += b; A[i] += b; }
    meanB[k] = s / N;
  });
  // ITS EXPOSURE: what brings the light half the room has, up to head height, to one. A landing with two lamps and a lobby
  // with sixty are then as bright as their dimmers and their mood say, and not as they happen to be fitted out
  const mid = [];
  for (let i = 0, end = nu * nv * Math.min(ny, Math.ceil(2.2 / cy)); i < end; i += 3) if (!solid(i)) mid.push((R[i] + Gr[i] + B[i]) / 3);
  mid.sort((a, b) => a - b);
  const expo = Math.max(T.expo[0], Math.min(T.expo[1], 1 / Math.max(1e-4, mid[mid.length >> 1] || 0)));
  // the panes a point sees, off the four points a pane's light comes from (gl/room-light.js), 1 with no panes
  const panes = (m.windows || []).filter((o) => o && o.p && o.a && o.b).slice(0, 3), pts = [];
  for (const o of panes) for (const [a, b] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) {
    inv([o.p[0] + o.a[0] * a + o.b[0] * b, o.p[1] + o.a[1] * a + o.b[1] * b, o.p[2] + o.a[2] * a + o.b[2] * b], 0, q);
    pts.push([q[0] / cu - 0.5, q[1] / cv - 0.5, q[2] / cy - 0.5, o.k ?? 1]);
  }
  const light = new Uint32Array(N), way = new Uint8Array(N * 4);
  // (on every other cell each way and spread between: a pane is a wide light, and at every cell it was most of the bake)
  const hu2 = (nu + 1) >> 1, hv2 = (nv + 1) >> 1, hy2 = (ny + 1) >> 1, seen = pts.length ? new Uint8Array(hu2 * hv2 * hy2) : null;
  if (seen) for (let c2 = 0, i = 0; c2 < hy2; c2++) for (let b2 = 0; b2 < hv2; b2++) for (let a2 = 0; a2 < hu2; a2++, i++) {
    const x = Math.min(nu - 1, a2 * 2 + 0.5), y = Math.min(nv - 1, b2 * 2 + 0.5), z = Math.min(ny - 1, c2 * 2 + 0.5);
    let see = 0, all = 0;
    for (const o of pts) { const e = o[3] / (1 + 0.2 * ((o[0] - x) ** 2 * cu * cu + (o[1] - y) ** 2 * cv * cv + (o[2] - z) ** 2 * cy * cy)); all += e; see += e * clear(occ, nu, nv, ny, x, y, z, o[0], o[1], o[2], 1); }
    seen[i] = Math.round(255 * see / Math.max(all, 1e-6));
  }
  const seenAt = (x, y, z) => {
    const a = Math.max(0, (x - 0.5) / 2), b = Math.max(0, (y - 0.5) / 2), e = Math.max(0, (z - 0.5) / 2), a0 = Math.floor(a), b0 = Math.floor(b), e0 = Math.floor(e), fa = a - a0, fb = b - b0, fe = e - e0;
    const at2 = (i, j, k) => seen[Math.min(hu2 - 1, i) + hu2 * (Math.min(hv2 - 1, j) + hv2 * Math.min(hy2 - 1, k))], row = (j, k) => at2(a0, j, k) * (1 - fa) + at2(a0 + 1, j, k) * fa;
    return (row(b0, e0) * (1 - fb) + row(b0 + 1, e0) * fb) * (1 - fe) + (row(b0, e0 + 1) * (1 - fb) + row(b0 + 1, e0 + 1) * fb) * fe;
  };
  for (let z = 0, i = 0; z < ny; z++) for (let y = 0; y < nv; y++) for (let x = 0; x < nu; x++, i++) {
    light[i] = rgb9e5(R[i], Gr[i], B[i]);
    const lum = Math.max(1e-6, (R[i] + Gr[i] + B[i]) / 3), t = (v) => Math.max(0, Math.min(255, Math.round((v / lum * 0.5 + 0.5) * 255)));
    way[i * 4] = t(X[i]); way[i * 4 + 1] = t(Y[i]); way[i * 4 + 2] = t(Z[i]);
    way[i * 4 + 3] = seen ? Math.round(seenAt(x, y, z)) : 255;
  }
  return { n, light, way, mood, expo, cell: Math.min(cu, cv, cy), mean: meanB, lamps: strongest(lamps), plan: { r, f, at, floor, w, d, h } };
}

// The fittings as plain lamps for the people in the room, who are lit by gl/room-light.js's own loop: thirteen at most
// (an en-suite's is the fourteenth), a small one by what it gives at a metre.
function strongest(lamps) {
  return lamps.map((l) => ({ p: l.p, c: colourOf(l), k: l.k * weightOf(l) * (l.shape ? 0.75 : 1) * falloff(1, l.r || 1) / falloff(1, 1) }))
    .sort((a, b) => b.k - a.k).slice(0, 13);
}
function weightOf(l) { return WEIGHT[l.shape] ?? 1; }
// A plain lamp in a room with a `mood` is the colour of a filament: the tints the fittings carry were picked for six lamps
// under a flat white fill, and come out as cream. One that means its colour (neon, a jukebox) keeps it.
function colourOf(l) {
  const t = l.tint || l.c || [1, 0.92, 0.8], plain = t[0] >= t[1] && t[1] >= t[2] && t[2] > 0.45 * t[0];
  return plain ? [t[0] * BAKE_TUNE.warm[0], t[1] * BAKE_TUNE.warm[1], t[2] * BAKE_TUNE.warm[2]] : t;
}
function hexLin(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [v >> 16, (v >> 8) & 255, v & 255].map((x) => Math.pow(x / 255, 2.2));
}
