// THE MOON'S FACE, ONE BAKE FOR EVERY VIEW OF IT. GLASS's sky disc (windshield.js moonFaceSprite, sampled by
// gl/sky.js) and the telescope's close-up (moon-detail.js) both come from here, so the moon you see with the naked
// eye and the one in the eyepiece are the same moon at two resolutions.
//
// The face is the real near side. Every sea and named crater is placed by its selenographic latitude and longitude
// and projected onto the disc (x right, y down, radius 1, the moon as seen from the northern hemisphere), so Tycho's
// rays cross the south, Copernicus sits on the edge of Procellarum and Plato is a dark oval north of Imbrium. Around
// them is a random field of craters with a power-law size spread (the real one's slope), so the count scales with
// the resolution on its own: a 60 px sky moon gets a few dozen, the 2048 px telescope bake tens of thousands.
//
// `bakeMoon(N, relief)` returns { N, rgba, height }: an RGBA albedo with the disc in its alpha, and with `relief` a
// Float32 height field in disc radii (crater bowls, rims, central peaks, ejecta, the seas sunk and smoothed) that
// the telescope lights and casts shadows from. Pure: no DOM, so it runs in a worker (moon-face-worker.js). Seeded,
// so the same moon every time.

const DEG = Math.PI / 180, MOON_KM = 1737.4;

// The seas, as blobs: [lat, lon, radius in degrees, darkness 0..1]. Procellarum and Frigoris are irregular, so
// they're several blobs each.
const MARIA = [
  [33, -16, 17, 0.9], [40, -25, 9, 0.9],                                      // Imbrium
  [28, 17.5, 10, 0.85],                                                       // Serenitatis
  [8.5, 31, 11, 0.95], [3, 24, 7, 0.95], [14, 36, 6, 0.95],                  // Tranquillitatis
  [17, 59, 8, 1],                                                             // Crisium
  [-8, 51, 9, 0.85], [-3, 55, 6, 0.85],                                       // Fecunditatis
  [-15, 35, 5.5, 0.8],                                                        // Nectaris
  [-21, -17, 9, 0.8],                                                         // Nubium
  [-24, -39, 6.5, 0.85],                                                      // Humorum
  [-10, -23, 5, 0.75],                                                        // Cognitum
  [8, -31, 7, 0.75],                                                          // Insularum
  [13, 4, 4, 0.8], [2, 1, 3, 0.7], [11, -9, 3, 0.7], [26, 0, 3, 0.6],        // Vaporum, Medii, Aestuum, Putredinis
  [12, -55, 13, 0.9], [25, -52, 11, 0.9], [-2, -46, 10, 0.85], [35, -45, 8, 0.85], [0, -62, 9, 0.85],   // Procellarum
  [56, -35, 8, 0.7], [57, -15, 8, 0.7], [56, 5, 8, 0.7], [57, 25, 7, 0.7], [60, 40, 6, 0.65],       // Frigoris
  [45, -31, 4, 0.85],                                                         // Sinus Iridum
  [38, 29, 3, 0.6],                                                           // Lacus Somniorum
  [13, 86, 5, 0.7], [-1, 87, 5, 0.7], [-40, 88, 6, 0.55], [56, 81, 4, 0.6], [-20, -93, 5, 0.6],        // the limb seas
  [1, 65, 2.5, 0.8], [7, 69, 2.5, 0.8], [22, 67, 2, 0.7],                     // Spumans, Undarum, Anguis
];

// Named craters: [lat, lon, diameter km, kind]. r = young and rayed, b = bright, d = dark lava floor, f = flooded flat.
const CRATERS = [
  [-43.3, -11.2, 85, 'r'], [9.6, -20.1, 93, 'r'], [8.1, -38, 31, 'r'], [23.7, -47.4, 40, 'r'], [16.1, 46.8, 28, 'r'],
  [73.4, -10.1, 51, 'r'], [-32.5, 54.2, 74, 'r'],
  [51.6, -9.4, 101, 'd'], [-5.2, -68.6, 172, 'd'], [-3, -74.6, 146, 'd'], [53.9, 57, 123, 'd'],
  [29.7, -4, 81, 'f'], [-9.3, -1.9, 153, 'f'], [-49.6, -60.2, 84, 'f'], [-21.5, 33.2, 124, 'f'],
  [14.5, 9.1, 39, 'b'], [16.3, 16, 26, 'b'],
  [-58.4, -14.4, 225], [-13.4, -3.2, 108], [-18.2, -1.9, 96], [-11.4, 26.4, 100], [-13.2, 24, 98], [-18, 23.6, 100],
  [-8.9, 61, 132], [-25.1, 60.4, 184], [31.8, 29.9, 95], [14.5, -11.3, 58], [-50, -6.2, 194], [-17.6, -40.1, 110],
  [-44.4, -55, 227], [-49.5, -21.7, 157], [-11.2, 4.1, 136], [-5.1, 5.2, 138], [-33, 0.7, 132], [-42, 14, 114],
  [-41.1, 6, 126], [-45, 40, 190], [46.7, 39.1, 69], [46.7, 44.4, 87], [50.2, 17.4, 87], [44.3, 16.3, 67],
  [40.2, 4.6, 57], [-20.7, -22.2, 61], [-29.9, -13.5, 106], [-25.5, -2.3, 118], [-28.4, -1, 126], [-29.7, 32.2, 88],
  [2.2, -67.6, 115], [26.7, -13.1, 33], [25.8, -21, 30], [23.3, -29.2, 27], [-21.5, -49.2, 84], [-16.4, 61.6, 147],
  [-66.5, -69.1, 303], [-70.6, -5.5, 114], [-32.5, -5.2, 256], [-51.8, -40, 180],
];

// How far the rays of each rayed crater reach, in disc radii, in CRATERS order.
const RAY_REACH = [0.95, 0.5, 0.3, 0.22, 0.3, 0.3, 0.18];

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash2(x, y, s) { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const toDisc = (lat, lon) => [Math.cos(lat * DEG) * Math.sin(lon * DEG), -Math.sin(lat * DEG), Math.cos(lat * DEG) * Math.cos(lon * DEG)];

export function bakeMoon(N, relief = false) {
  const px = 2 / N, n2 = N * N;
  const sx = new Float32Array(n2), sy = new Float32Array(n2), sz = new Float32Array(n2), inD = new Uint8Array(n2);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, x = (i + 0.5) * px - 1, y = (j + 0.5) * px - 1, r2 = x * x + y * y;
    sx[k] = x; sy[k] = y;
    if (r2 < 1.0) { sz[k] = Math.sqrt(1 - r2); inD[k] = 1; }
  }
  const alb = new Float32Array(n2), mare = new Float32Array(n2), h = relief ? new Float32Array(n2) : null;

  // Visit every pixel within `ext` (a chord distance) of a point on the sphere, with its chord distance.
  const stamp = (c, ext, fn) => {
    if (c[2] < -0.05) return;
    const i0 = Math.max(0, Math.floor((c[0] - ext + 1) / px)), i1 = Math.min(N - 1, Math.ceil((c[0] + ext + 1) / px));
    const j0 = Math.max(0, Math.floor((c[1] - ext + 1) / px)), j1 = Math.min(N - 1, Math.ceil((c[1] + ext + 1) / px));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * N + i; if (!inD[k]) continue;
      const dx = sx[k] - c[0], dy = sy[k] - c[1], dz = sz[k] - c[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < ext) fn(k, d, dx, dy);
    }
  };

  // The highlands: pale and finely mottled, rolling where there's relief to see.
  const oct = Math.max(2, Math.min(7, Math.floor(Math.log2(N / 4))));
  for (let k = 0; k < n2; k++) {
    if (!inD[k]) continue;
    let a = 0, amp = 0.5, f = 3, hh = 0;
    for (let o = 0; o < oct; o++) { const v = vnoise(sx[k] * f + 11, sy[k] * f + 7, o + 1) - 0.5; a += v * amp; if (h) hh += v * amp / f; amp *= 0.55; f *= 2.1; }
    alb[k] = 0.86 + a * 0.16;
    if (h) h[k] = hh * 0.012;
  }

  // The seas: a soft shore, roughened by noise so no sea is an ellipse.
  for (const [lat, lon, rd, dark] of MARIA) {
    const c = toDisc(lat, lon), a = rd * DEG;
    stamp(c, a * 1.5, (k, d) => {
      const x = sx[k], y = sy[k];
      const wob = (vnoise(x * 5, y * 5, 91) - 0.5) * 0.5 + (vnoise(x * 13, y * 13, 92) - 0.5) * 0.25 + (vnoise(x * 31, y * 31, 93) - 0.5) * 0.12;
      const t = d / a + wob;
      const m = (1 - smooth(0.45, 1.2, t)) * dark;
      if (m > mare[k]) mare[k] = m;
    });
  }
  for (let k = 0; k < n2; k++) {
    if (!inD[k]) continue;
    const m = Math.min(1, mare[k] * 1.15), v = vnoise(sx[k] * 6 + 3, sy[k] * 6 + 5, 17) + 0.5 * vnoise(sx[k] * 17, sy[k] * 17, 18);
    alb[k] = alb[k] * (1 - m) + (0.46 + 0.06 * v) * m;
    if (h) h[k] = h[k] * (1 - 0.8 * m) - 0.004 * m;
  }

  // One crater: bowl or flat floor and terraced wall, raised rim, ejecta falling off as 1/t³, a central peak in
  // the big ones; and on the albedo a darker or lighter floor and a bright fresh halo.
  const crater = (c, a, kind, fresh) => {
    const Dkm = a * MOON_KM * 2, complex = Dkm > 20;
    const dep = a * (Dkm < 15 ? 0.4 : 0.4 * Math.sqrt(15 / Dkm)) * (kind === 'f' ? 0.25 : 1), rim = dep * 0.3;
    stamp(c, a * 3, (k, d) => {
      const t = d / a;
      if (h) {
        let p;
        if (t < 1) {
          if (kind === 'f') p = -dep + (dep + rim) * Math.pow(smooth(0.82, 1, t), 1.2);
          else if (complex) p = -dep + (dep + rim) * Math.pow(smooth(0.4, 1, t), 1.5) + (Dkm > 26 ? dep * 0.45 * Math.exp(-((t / 0.13) ** 2)) : 0);
          else p = -dep + (dep + rim) * t * t;
          h[k] = h[k] * (0.25 + 0.75 * smooth(0.5, 1.1, t)) + p;
        } else h[k] += rim * (1 / (t * t * t) - 1 / 27);
      }
      const fl = 1 - smooth(0.6, 0.95, t);
      if (kind === 'd') alb[k] += (0.36 - alb[k]) * fl;
      else if (kind === 'f') alb[k] += (0.55 - alb[k]) * fl * 0.6;
      if (fresh > 0) alb[k] += fresh * (t < 1 ? 0.14 * (1 - 0.5 * t) : 0.10 * Math.max(0, 1 - (t - 1) / 1.5));
    });
  };

  // The rays: bright streaks out of the young craters, each cell of angle its own ray at its own length and
  // strength, laid on before the craters so later craters break them.
  CRATERS.forEach(([lat, lon, D, kind], ci) => {
    if (kind !== 'r') return;
    const c = toDisc(lat, lon), a = D / 2 / MOON_KM, reach = RAY_REACH[ci] ?? 0.2, cells = 44, seed = ci * 31 + 5;
    stamp(c, reach, (k, d, dx, dy) => {
      const ang = (Math.atan2(dy, dx) / (Math.PI * 2) + 1) % 1 * cells, cell = Math.floor(ang), f = ang - cell;
      let ray = 0;
      for (let q = -1; q <= 1; q++) {
        const cc = (cell + q + cells) % cells, s = hash2(cc, 1, seed);
        if (s < 0.25) continue;
        const ctr = hash2(cc, 2, seed), w = 0.04 + 0.08 * hash2(cc, 3, seed), len = reach * (0.35 + 0.65 * hash2(cc, 4, seed));
        const off = f - q - ctr, along = d / len;
        if (along < 1) ray += s * Math.exp(-((off / w) ** 2)) * Math.pow(1 - along, 1.3);
      }
      const blanket = Math.max(0, 1 - (d / a - 1) / 2.5);
      alb[k] += (Math.min(1, ray) * 0.32 + blanket * 0.12) * smooth(a * 0.9, a * 1.6, d);
    });
  });

  // The random field: N(>r) ∝ r⁻², from what one pixel can show up to a fifth of a degree short of a basin,
  // spread evenly over the near hemisphere. Fewer in the seas: they're younger than the highlands.
  const rnd = rng(1969), rmin = 1.3 * px, rmax = 0.05, count = Math.min(60000, Math.round(0.035 / (rmin * rmin)));
  for (let n = 0; n < count; n++) {
    const z = rnd(), phi = rnd() * Math.PI * 2, s = Math.sqrt(1 - z * z), c = [s * Math.cos(phi), s * Math.sin(phi), z];
    const a = Math.min(rmax, rmin / Math.sqrt(1 - rnd() * (1 - (rmin / rmax) ** 2)));
    const i = Math.min(N - 1, Math.max(0, Math.floor((c[0] + 1) / px))), j = Math.min(N - 1, Math.max(0, Math.floor((c[1] + 1) / px)));
    if (mare[j * N + i] > 0.4 && rnd() < 0.75) continue;
    crater(c, a, '', rnd() < 0.04 ? 0.4 + rnd() * 0.5 : 0);
  }
  // The named craters last, so they're whole.
  for (const [lat, lon, D, kind] of CRATERS) {
    const a = D / 2 / MOON_KM;
    crater(toDisc(lat, lon), a, kind || '', kind === 'r' ? (lat > 20 && lon < -40 ? 1.6 : 1) : kind === 'b' ? 0.8 : 0);
  }

  // Out: warm grey highlands, the seas a shade cooler, the disc's rim antialiased into the alpha.
  const rgba = new Uint8ClampedArray(n2 * 4);
  for (let k = 0; k < n2; k++) {
    const x = sx[k], y = sy[k], r = Math.sqrt(x * x + y * y), edge = 1 - smooth(1 - px * 1.5, 1, r);
    if (edge <= 0) continue;
    const a = Math.min(1, Math.max(0.05, alb[k])) * 255, m = mare[k];
    rgba[k * 4] = a * (1.0 - 0.06 * m); rgba[k * 4 + 1] = a * (0.975 - 0.02 * m); rgba[k * 4 + 2] = a * (0.94 + 0.03 * m); rgba[k * 4 + 3] = edge * 255;
  }
  return { N, rgba, height: h };
}
