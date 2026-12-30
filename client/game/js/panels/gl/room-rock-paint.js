// THE PICTURES OF ROCK AND HAND-MADE PLATE, for gl/room-mesh.js paintRoomTexture. Each is one tile that repeats, painted from
// that file's seeded `r`, with the height of what's drawn laid in `relief` by the same numbers (gl/room-relief.js).
//   roomBasalt     a drained lava tube's wall: the tide lines run along it (across the canvas), drips hang down it
//   roomRopy       pahoehoe: skin that wrinkled into ropes as it stopped
//   roomHandPlate  steel cut and lapped by hand and painted black over red lead; tinted by the room, so it's a pale grey here
//   roomLava       crust in plates with the melt between them: red is how hot, green which plate, for the shader's
//                  material 54 (gl/interiors.js), so it isn't a colour picture and nothing else can use it
export const ROCK_PICTURES = Object.freeze(['roomBasalt', 'roomRopy', 'roomHandPlate', 'roomLava']);

export function paintRock(g, N, r, key, relief) {
  const TAU = Math.PI * 2, rgb = (c, k = 1, a = 1) => `rgba(${c.map((x) => Math.round(Math.min(255, x * k))).join(',')},${a})`;
  // draw something at (x, y) and again across every edge it hangs over
  const wrap = (x, y, rad, f) => { for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) if (x + ox + rad > 0 && x + ox - rad < N && y + oy + rad > 0 && y + oy - rad < N) f(x + ox, y + oy); };
  const blot = (x, y, rad, c, a) => wrap(x, y, rad, (X, Y) => { const q = g.createRadialGradient(X, Y, 0, X, Y, rad); q.addColorStop(0, rgb(c, 1, a)); q.addColorStop(1, rgb(c, 1, 0)); g.fillStyle = q; g.fillRect(X - rad, Y - rad, rad * 2, rad * 2); });
  const specks = (n, size, cols, a) => { for (let i = 0; i < n; i++) { g.fillStyle = rgb(cols[(r() * cols.length) | 0], 1, a * (0.4 + r() * 0.6)); g.fillRect(r() * N, r() * N, size * (0.5 + r()), size * (0.5 + r())); } };
  // ink: a run of short strokes, as somebody would hatch a shadow with a brush pen
  const hatch = (x, y, n, len, gap, ang, a) => { g.strokeStyle = `rgba(14,12,14,${a})`; for (let i = 0; i < n; i++) { const o = (i - n / 2) * gap, l = len * (0.55 + r() * 0.5) * (1 - Math.abs(i - n / 2) / n), cx = x + Math.cos(ang) * o, cy = y + Math.sin(ang) * o; g.lineWidth = 1 + r() * 1.4; wrap(cx, cy, len, (X, Y) => { g.beginPath(); g.moveTo(X, Y); g.lineTo(X - Math.sin(ang + 0.5) * l, Y + Math.cos(ang + 0.5) * l); g.stroke(); }); } };
  if (key === 'roomBasalt') {
    g.fillStyle = 'rgb(88,83,86)'; g.fillRect(0, 0, N, N);
    for (let i = 0; i < 46; i++) blot(r() * N, r() * N, 40 + r() * 110, r() < 0.55 ? [52, 48, 54] : [118, 110, 106], 0.22);
    specks(20000, 1.6, [[66, 62, 66], [104, 98, 98], [58, 54, 60], [120, 112, 108]], 0.5);
    // the tide lines: a dark undercut and a pale lip, wandering, whole turns across the tile so they meet
    for (let i = 0; i < 26; i++) {
      const y = r() * N, w = 1.5 + r() * r() * 9, a1 = 3 + r() * 9, p1 = r() * TAU, a2 = 1 + r() * 4, p2 = r() * TAU, k2 = 2 + (r() * 3 | 0), at = (x) => y + Math.sin(x / N * TAU + p1) * a1 + Math.sin(x / N * TAU * k2 + p2) * a2;
      for (const oy of [-N, 0, N]) {
        const line = (d, lw, c, a) => { g.strokeStyle = rgb(c, 1, a); g.lineWidth = lw; g.beginPath(); for (let x = 0; x <= N; x += 8) { const Y = at(x) + d + oy; if (x) g.lineTo(x, Y); else g.moveTo(x, Y); } g.stroke(); };
        line(0, w, [36, 33, 38], 0.5); line(-w * 0.5 - 1, Math.max(1, w * 0.34), [150, 142, 136], 0.36); line(w * 0.5 + 0.5, 1.4, [16, 14, 17], 0.7);
        for (let x = 0; x < N; x += 8) { relief.rect(x, at(x) + oy - w * 0.4, 8, w * 0.8, -Math.min(4, 1 + w * 0.4)); relief.rect(x, at(x) + oy - w * 0.5 - 3, 8, 3, 2); }
      }
    }
    // drips off a line, each a tongue with a lit edge and a bead at its end
    for (let i = 0; i < 24; i++) { const x = r() * N, y = r() * N, l = 16 + r() * 44, w = 3 + r() * 5; wrap(x, y, l + 12, (X, Y) => { g.strokeStyle = 'rgba(20,18,21,0.75)'; g.lineWidth = w + 2.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(X, Y); g.lineTo(X + 1, Y - l); g.stroke(); g.strokeStyle = 'rgba(104,97,98,0.95)'; g.lineWidth = w; g.stroke(); g.strokeStyle = 'rgba(166,156,148,0.5)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(X - w * 0.25, Y); g.lineTo(X - w * 0.25, Y - l); g.stroke(); relief.rect(X - w / 2, Y - l, w, l, 5); }); }
    g.lineCap = 'butt';
    // gas bubbles, and cracks
    for (let i = 0; i < 420; i++) { const x = r() * N, y = r() * N, q = 0.8 + r() * r() * 4.2; wrap(x, y, q + 2, (X, Y) => { g.fillStyle = 'rgba(20,17,20,0.75)'; g.beginPath(); g.arc(X, Y, q, 0, TAU); g.fill(); g.strokeStyle = 'rgba(150,140,134,0.35)'; g.lineWidth = 0.8; g.beginPath(); g.arc(X, Y + 0.6, q, 0.4, 2.6); g.stroke(); if (q > 1.8) relief.disc(X, Y, q, -3); }); }
    for (let i = 0; i < 9; i++) { let x = r() * N, y = r() * N, a = r() * TAU; for (let j = 0; j < 9; j++) { const X = x + Math.cos(a) * 15, Y = y + Math.sin(a) * 15; g.strokeStyle = 'rgba(12,10,13,0.85)'; g.lineWidth = 2.2 - j * 0.18; for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(X + ox, Y + oy); g.stroke(); } x = X; y = Y; a += (r() - 0.5) * 1.5; } }
    for (let i = 0; i < 16; i++) hatch(r() * N, r() * N, 5 + (r() * 6 | 0), 12 + r() * 16, 5, r() * 0.6 - 0.3, 0.42);
    for (let i = 0; i < 7; i++) blot(r() * N, r() * N, 14 + r() * 34, [138, 78, 48], 0.2);
  } else if (key === 'roomRopy') {
    g.fillStyle = 'rgb(76,72,76)'; g.fillRect(0, 0, N, N);
    for (let i = 0; i < 30; i++) blot(r() * N, r() * N, 40 + r() * 90, r() < 0.5 ? [46, 43, 48] : [104, 98, 96], 0.25);
    specks(12000, 1.6, [[56, 53, 58], [96, 90, 90], [112, 105, 100]], 0.45);
    // ropes: one skin over the whole tile, dragged into festoons by what still ran under it. A rope swells where the skin
    // bunched and dies away to smooth rock where it didn't, so no patch of them has an edge. Whole turns, so the tile meets
    const w3 = [0, 1, 2].map(() => [1 + (r() * 2 | 0), 1 + (r() * 3 | 0), r() * TAU]), wave = (x, y) => w3.reduce((q, [a, b, p]) => q + Math.sin((x * a + y * b) / N * TAU + p), 0) / 3;
    const m3 = [0, 1, 2, 3].map(() => [(r() * 5 | 0) - 2, (r() * 5 | 0) - 2, r() * TAU]), bunch = (x, y) => { const q = m3.reduce((z, [a, b, p]) => z + Math.sin((x * a + y * b) / N * TAU + p), 0) / 2.2 + 0.32; return Math.max(0, Math.min(1, q * 1.5)); };
    const ph = r() * TAU, sag = (x, y) => { const u = x / N * 3 + 0.22 * wave(x, y) + ph, f = u - Math.floor(u); return 78 * 4 * f * (1 - f) * (0.7 + 0.3 * wave(y, x)) + 12 * wave(x, y); };
    const rows = 34, gap = N / rows;
    for (let j = 0; j < rows; j++) {
      const y0 = j * gap + (r() - 0.5) * gap * 0.35, thick = 0.8 + r() * 0.4;
      for (let x = 0; x < N; x += 4) {
        const at = (X) => y0 + sag(X, y0), ya = at(x), yb = at(x + 4.5), k = bunch(x, ya % N); if (k < 0.04) continue;
        const stroke = (d, lw, c, al) => { g.strokeStyle = rgb(c, 1, al * k); g.lineWidth = Math.max(0.5, lw * (0.35 + 0.65 * k)); g.beginPath(); for (const oy of [-N, 0]) { g.moveTo(x, ya + d + oy); g.lineTo(x + 4.5, yb + d + oy); } g.stroke(); };
        stroke(gap * 0.42, gap * 0.34 * thick, [26, 23, 27], 0.9); stroke(0, gap * 0.52 * thick, [84, 79, 82], 0.8); stroke(-gap * 0.16, gap * 0.26 * thick, [120, 113, 111], 0.75); stroke(-gap * 0.26, 1.2, [176, 166, 158], 0.55);
        for (const oy of [-N, 0]) { relief.rect(x, ya + oy - gap * 0.3, 4, gap * 0.55, 7 * k); relief.rect(x, ya + oy + gap * 0.3, 4, gap * 0.25, -3 * k); }
      }
    }
    // grit and clinker lying on it
    for (let i = 0; i < 44; i++) { const x = r() * N, y = r() * N, q = 1.4 + r() * r() * 4.4, k = 62 + r() * 34, a = r() * TAU; wrap(x, y, q + 3, (X, Y) => { g.fillStyle = 'rgba(14,12,15,0.6)'; g.beginPath(); g.ellipse(X + 1, Y + 1.2, q, q * 0.75, a, 0, TAU); g.fill(); g.fillStyle = `rgb(${k | 0},${k * 0.95 | 0},${k * 0.98 | 0})`; g.beginPath(); g.ellipse(X, Y, q, q * 0.7, a, 0, TAU); g.fill(); relief.disc(X, Y, q, 4, true); }); }
    for (let i = 0; i < 10; i++) hatch(r() * N, r() * N, 6 + (r() * 5 | 0), 12 + r() * 12, 5, r() * TAU, 0.4);
  } else if (key === 'roomLava') {
    // a grid of points pushed about, each cell of it a plate with crooked sides, laid in from the melt in steps
    const M = 7, cell = N / M, pt = Array.from({ length: M * M }, () => [(r() - 0.5) * 0.72, (r() - 0.5) * 0.72]), mid = Array.from({ length: M * M * 2 }, () => [(r() - 0.5) * 0.3, (r() - 0.5) * 0.3]), id = Array.from({ length: M * M }, () => [r(), r()]);
    const wr = (i) => ((i % M) + M) % M, P = (i, j) => { const q = pt[wr(j) * M + wr(i)]; return [(i + q[0]) * cell, (j + q[1]) * cell]; };
    const H = (i, j, k) => { const a = P(i, j), b = k ? P(i, j + 1) : P(i + 1, j), q = mid[(wr(j) * M + wr(i)) * 2 + k]; return [(a[0] + b[0]) / 2 + q[0] * cell, (a[1] + b[1]) / 2 + q[1] * cell]; };
    g.fillStyle = 'rgb(255,128,0)'; g.fillRect(0, 0, N, N);
    for (let j = -1; j <= M; j++) for (let i = -1; i <= M; i++) {
      const v = [P(i, j), H(i, j, 0), P(i + 1, j), H(i + 1, j, 1), P(i + 1, j + 1), H(i, j + 1, 0), P(i, j + 1), H(i, j, 1)], c = v.reduce((q, w) => [q[0] + w[0] / 8, q[1] + w[1] / 8], [0, 0]), [a, b] = id[wr(j) * M + wr(i)];
      for (const [k, hot] of [[0.965, 205], [0.9, 150], [0.82, 108], [0.68, 78], [0.45, 56]]) {
        g.fillStyle = `rgb(${Math.round(hot * (0.62 + 0.6 * a))},${Math.round(40 + 190 * b)},0)`; g.beginPath();
        v.forEach((w, q) => { const X = c[0] + (w[0] - c[0]) * k, Y = c[1] + (w[1] - c[1]) * k; if (q) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); g.fill();
      }
      for (let q = 0; q < 3; q++) { const t = r() * TAU, l = cell * (0.12 + r() * 0.24); g.strokeStyle = `rgba(200,${Math.round(40 + 190 * b)},0,0.7)`; g.lineWidth = 1 + r() * 2; g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(c[0] + Math.cos(t) * l, c[1] + Math.sin(t) * l); g.stroke(); }
    }
  } else {
    g.fillStyle = 'rgb(150,152,154)'; g.fillRect(0, 0, N, N);
    // three courses of sheets, their joints staggered, each its own shade
    const H = N / 3;
    for (let j = 0; j < 3; j++) {
      const off = (0.18 + 0.31 * j) * N, w = N / 2;
      for (let i = 0; i < 2; i++) { const x = off + i * w, k = 0.86 + r() * 0.24; for (const ox of [-N, 0]) { g.fillStyle = rgb([150, 152, 155], k, 1); g.fillRect(x + ox, j * H, w, H); } }
      // dished by the hammer, brushed on, and worn through to red lead where hands go
      for (let i = 0; i < 26; i++) blot(r() * N, j * H + r() * H, 12 + r() * 24, r() < 0.5 ? [118, 120, 124] : [186, 187, 188], 0.22);
      for (let i = 0; i < 70; i++) { const y = j * H + r() * H, x = r() * N, l = 40 + r() * 130; g.fillStyle = r() < 0.5 ? 'rgba(96,98,102,0.13)' : 'rgba(208,208,208,0.11)'; for (const ox of [-N, 0]) g.fillRect(x + ox, y, l, 1 + r() * 2.6); }
      for (const ox of [-N, 0, N]) for (const x of [off, off + w]) {
        g.fillStyle = 'rgba(28,28,31,0.9)'; g.fillRect(x + ox - 1.6, j * H, 3.2, H); g.fillStyle = 'rgba(226,226,224,0.4)'; g.fillRect(x + ox + 1.6, j * H, 1.4, H); relief.rect(x + ox - 1.6, j * H, 3.2, H, -3);
        for (let q = 0; q < 6; q++) for (const d of [-11, 11]) { const X = x + ox + d, Y = j * H + (q + 0.5) * H / 6; g.fillStyle = 'rgba(30,30,33,0.7)'; g.beginPath(); g.arc(X + 1, Y + 1.2, 4.4, 0, TAU); g.fill(); g.fillStyle = 'rgb(168,169,170)'; g.beginPath(); g.arc(X, Y, 3.8, 0, TAU); g.fill(); g.fillStyle = 'rgba(236,236,232,0.7)'; g.beginPath(); g.arc(X - 1, Y - 1.2, 1.4, 0, TAU); g.fill(); relief.disc(X, Y, 4.2, 4, true); }
      }
      g.fillStyle = 'rgba(28,28,31,0.9)'; g.fillRect(0, j * H - 1.6, N, 3.2); g.fillStyle = 'rgba(226,226,224,0.4)'; g.fillRect(0, j * H + 1.6, N, 1.4); relief.rect(0, j * H - 1.6, N, 3.2, -3);
      for (let q = 0; q < 14; q++) { const X = (q + 0.5) * N / 14, Y = j * H + 12; g.fillStyle = 'rgba(30,30,33,0.7)'; g.beginPath(); g.arc(X + 1, Y + 1.2, 4.4, 0, TAU); g.fill(); g.fillStyle = 'rgb(168,169,170)'; g.beginPath(); g.arc(X, Y, 3.8, 0, TAU); g.fill(); relief.disc(X, Y, 4.2, 4, true); }
    }
    for (let i = 0; i < 8; i++) blot(r() * N, r() * N, 8 + r() * 22, [176, 104, 84], 0.4);
    for (let i = 0; i < 26; i++) { const x = r() * N, y = r() * N, a = r() * TAU, l = 6 + r() * 26; g.strokeStyle = 'rgba(232,232,228,0.45)'; g.lineWidth = 0.8 + r(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    for (let i = 0; i < 6; i++) hatch(r() * N, r() * N, 6, 14, 5, r() * 0.5, 0.3);
  }
}
