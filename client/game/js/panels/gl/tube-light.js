// NEON TUBES AS LIGHTS (RENDER_TUNE.glShine). A sign's tubes are strokes: they glow, but until 2026-12-29 only a sign
// that also pushed a soft glow (a sprite) was in the light list, so a shopfront edged in green tube lit nobody under it.
// This gathers the glowing strokes near the eye into a few points of light each, for the wall's grid (gl/lightgrid.js) and
// the close-up people (gl/street-hd.js).
//
// ⚠ THEY CARRY `lamp` AND NOTHING ELSE. `rgbRaw` is 0, which is what the wet road, the wall's white lift and the lamp pools
// read, so rain and a dry street stay as they were tuned: the road has the tubes in its mirror already.
// ⚠ THE CELLS ARE THE MAP WINDOW'S, not the camera's (`ox`, `oy` added before the floor), or a tube's points would
// jump from cell to cell as you walk.
export const TUBE_LIGHT = {
  far: 6,        // tiles from the eye
  cell: 0.25,    // tiles: a long run is a point every four metres or so
  len: 0.12,     // tiles of tube for most of a point's strength (about 2 m)
  k: 0.5,        // the strength of a point, of 1
  reach: 0.7,    // tiles a point lights people, vehicles and a wall's polish to
  near: 0.14,    // tiles a point lights the wall it's bolted to (LIGHT_TUNE.sign)
  max: 96,       // points in a frame, nearest first
  keep: 1.6,     // tiles: a tube this near is remembered while it's out of the picture
  sat: 0.55, bright: 180,   // which colours are neon (LIGHT_TUNE.neonSat, neonMax); a white wire is trim, not a light
};
const TC = 8, CELLS = new Map(), FREE = [];

// The points off a stroke list, packed as lightCands packs sprites: x, y, z in the strokes' own frame, strength, colour, 0.
//
// ⚠ A TUBE BEHIND YOU ISN'T IN THE LIST (its building isn't drawn), and it still lights whoever you're talking to: they
// went dark as you turned from the sign. `mem` (a Map the scene keeps) holds the near ones by their place in the world
// (`wc`, the map window's), until you look where one was and it's gone, or walk off.
export function tubeCands(strokes, cam, prev = null, mem = null, wc = null) {
  const T = TUBE_LIGHT, n0 = strokes ? strokes.length : 0, ox = cam.ox || 0, oy = cam.oy || 0;
  const ex = (cam.fx || 0) - (cam.back || 0) * (cam.sinh || 0), ey = (cam.fy || 0) + (cam.back || 0) * (cam.cosh || 0);
  for (const c of CELLS.values()) FREE.push(c);
  CELLS.clear();
  for (let i = 0; i < n0; i++) {
    const s = strokes[i];
    if (!s || !(s.glow > 0) || s.add || s.air || !s.a || !s.b || !(s.alpha > 0.1)) continue;
    const c = s.rgb, mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
    if (mx < T.bright || (mx - mn) / mx < T.sat) continue;
    const a = s.a, b = s.b, mxx = (a[0] + b[0]) / 2 - ex, myy = (a[1] + b[1]) / 2 - ey;
    if (mxx * mxx + myy * myy > (T.far + 1) * (T.far + 1)) continue;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), m = Math.max(1, Math.min(24, Math.ceil(L / T.cell)));
    // red, green and blue tubes in one cell stay apart, so a two-colour sign isn't one muddy light
    const hue = c[0] >= c[1] && c[0] >= c[2] ? 0 : c[1] >= c[2] ? 1 : 2;
    for (let j = 0; j < m; j++) {
      const t = (j + 0.5) / m, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t, w = Math.max(L, 0.004) / m * s.alpha;
      const key = (((Math.floor((x + ox) / T.cell) + 512) * 1024 + Math.floor((y + oy) / T.cell) + 512) * 64 + Math.max(0, Math.min(63, Math.floor(z / T.cell)))) * 3 + hue;
      let q = CELLS.get(key);
      if (!q) { q = FREE.pop() || {}; q.w = q.x = q.y = q.z = q.r = q.g = q.b = 0; CELLS.set(key, q); }
      q.w += w; q.x += x * w; q.y += y * w; q.z += z * w; q.r += c[0] * w; q.g += c[1] * w; q.b += c[2] * w;
    }
  }
  const room = CELLS.size + (mem ? mem.size : 0), d = prev && prev.d && prev.d.length >= room * TC ? prev.d : new Float64Array(Math.max(32, room) * TC);
  let n = 0;
  for (const q of CELLS.values()) {
    const o = n++ * TC;
    d[o] = q.x / q.w; d[o + 1] = q.y / q.w; d[o + 2] = q.z / q.w; d[o + 3] = T.k * (1 - Math.exp(-q.w / T.len));
    d[o + 4] = q.r / q.w; d[o + 5] = q.g / q.w; d[o + 6] = q.b / q.w; d[o + 7] = 0;
  }
  if (mem) {
    const wx = ox + ((wc && wc.x) || 0), wy = oy + ((wc && wc.y) || 0), seen = n;
    const near2 = T.keep * T.keep, fwx = cam.sinh || 0, fwy = -(cam.cosh || 0);
    for (const [key, m] of mem) {
      const x = m[0] - wx, y = m[1] - wy, dx = x - ex, dy = y - ey, r2 = dx * dx + dy * dy, r = Math.sqrt(r2);
      let gone = r2 > near2 || (r > 0.3 && dx * fwx + dy * fwy > 0.8 * r);
      // one seen again this time takes its new reading
      for (let i = 0; i < seen && !gone; i++) { const o = i * TC; if (Math.abs(d[o] - x) + Math.abs(d[o + 1] - y) + Math.abs(d[o + 2] - m[2]) < T.cell * 0.7) gone = true; }
      if (gone) { mem.delete(key); continue; }
      const o = n++ * TC; d[o] = x; d[o + 1] = y; for (let j = 2; j < 7; j++) d[o + j] = m[j]; d[o + 7] = 0;
    }
    for (let i = 0; i < seen; i++) {
      const o = i * TC, dx = d[o] - ex, dy = d[o + 1] - ey;
      if (dx * dx + dy * dy < near2) mem.set((d[o] + wx).toFixed(2) + ',' + (d[o + 1] + wy).toFixed(2) + ',' + d[o + 2].toFixed(2) + ',' + (d[o + 4] >= d[o + 5] ? 1 : 0), [d[o] + wx, d[o + 1] + wy, d[o + 2], d[o + 3], d[o + 4], d[o + 5], d[o + 6]]);
    }
  }
  return { d, n };
}

const ZERO = [0, 0, 0];
// The records for one frame, in the map window's frame as pickLights makes its own, nearest first and faded out at the
// edge of the reach so none pops. `pool` is the scene's, refilled.
export function tubeLights(C, cam, night, pool) {
  const T = TUBE_LIGHT, out = pool.out ||= [], recs = pool.recs ||= [];
  out.length = 0;
  const k = Math.min(1, Math.max(0, night));
  if (!C || !C.n || !(k > 0.01)) return out;
  const { sinh, cosh, back, fx = 0, fy = 0 } = cam, ex = fx - back * sinh, ey = fy + back * cosh, ox = cam.ox || 0, oy = cam.oy || 0;
  for (let i = 0; i < C.n; i++) {
    const o = i * TC, D = C.d, r = Math.hypot(D[o] - ex, D[o + 1] - ey);
    const a = D[o + 3] * k * Math.min(1, (T.far - r) / 1.5);
    if (!(a > 0.01)) continue;
    const L = recs[out.length] ||= { p: [0, 0, 0], rgb: ZERO, rgbRaw: ZERO, lamp: [0, 0, 0], r: 0, rw: 0, rl: 0, sr: 0, tube: 1, wash: false, score: 0, key: 0 };
    L.p[0] = D[o] + ox; L.p[1] = D[o + 1] + oy; L.p[2] = D[o + 2];
    for (let c = 0; c < 3; c++) L.lamp[c] = D[o + 4 + c] / 255 * a;
    L.r = L.rl = T.reach; L.sr = T.near; L.score = -r;
    out.push(L);
  }
  if (out.length > T.max) { out.sort((p, q) => q.score - p.score); out.length = T.max; }
  return out;
}
