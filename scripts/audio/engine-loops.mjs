// ENGINE LOOPS: a recorded engine cut into loops at several revs (kind 'engine' in build-field-recordings.mjs).
//
// A recording of an engine rarely holds a speed for long, and a loop off a rising note is a siren. So each stretch
// is read for its revs (track), played back at a speed that undoes them (flatten), which leaves it at one pitch, and
// looped on a whole number of engine cycles (cycleLoop), so the seam falls between two beats and not across one.
//
// `f` everywhere is the FIRING frequency in Hz, the note you hear, and `cyl` how many firings make a full four-stroke
// cycle (the engine's cylinders). The guide is [seconds, Hz] knots read off a spectrogram; the track only looks near it.

const lerpKnots = (K, t) => {
  if (t <= K[0][0]) return K[0][1];
  for (let i = 1; i < K.length; i++) if (t <= K[i][0]) return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * (t - K[i - 1][0]) / (K[i][0] - K[i - 1][0]);
  return K[K.length - 1][1];
};

// The firing frequency through [t0, t1]: every 20 ms, the candidate near the guide whose harmonics hold the most, then the
// smoothest path through them. Returns [[t, hz]].
export function track(x0, rate0, t0, t1, guide, { within = 0.12, harmonics = 8 } = {}) {
  // the harmonics it reads are all under 2 kHz, so it reads every fourth sample of a smoothed copy
  const D = 4, rate = rate0 / D, x = new Float32Array(Math.floor(x0.length / D));
  for (let i = 0; i < x.length; i++) { let s = 0; for (let k = 0; k < D; k++) s += x0[i * D + k]; x[i] = s / D; }
  const hop = 0.02, N = 41, rows = [];
  for (let t = t0; t <= t1 + 1e-9; t += hop) {
    const g = lerpKnots(guide, t), n = Math.round(Math.max(0.1, Math.min(0.25, 5 / g)) * rate), a = Math.round(t * rate - n / 2);
    const y = new Float32Array(n).map((_, i) => (x[a + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n))), score = [];
    for (let c = 0; c < N; c++) {
      const f = g * (1 + within * (c / (N - 1) * 2 - 1));
      let s = 0;
      for (let h = 1; h <= harmonics; h++) {
        const w = 2 * Math.PI * f * h / rate; if (w > 2.8) break;
        const k = 2 * Math.cos(w); let p = 0, q = 0;
        for (let i = 0; i < n; i++) { const v = y[i] + k * p - q; q = p; p = v; }
        s += Math.sqrt(Math.max(0, p * p + q * q - k * p * q)) / Math.sqrt(h);
      }
      score.push(s);
    }
    const m = Math.max(...score) || 1;
    rows.push({ t, g, score: score.map((v) => v / m) });
  }
  // the smoothest good path (Viterbi): a step of one candidate costs a little, a leap a lot
  const best = [rows[0].score.slice()], from = [];
  for (let r = 1; r < rows.length; r++) {
    const B = [], F = [];
    for (let c = 0; c < N; c++) { let v = -1e9, j = c; for (let k = Math.max(0, c - 5); k <= Math.min(N - 1, c + 5); k++) { const s = best[r - 1][k] - 0.012 * (c - k) ** 2; if (s > v) { v = s; j = k; } } B.push(v + rows[r].score[c]); F.push(j); }
    best.push(B); from.push(F);
  }
  let c = best[best.length - 1].indexOf(Math.max(...best[best.length - 1]));
  const out = [];
  for (let r = rows.length - 1; r >= 0; r--) { out.unshift([rows[r].t, rows[r].g * (1 + within * (c / (N - 1) * 2 - 1))]); if (r) c = from[r - 1][c]; }
  // three-frame mean: the candidates are 0.6% apart and a stair of them would be heard
  return out.map(([t], i) => { let s = 0, n = 0; for (let k = -3; k <= 3; k++) if (out[i + k]) { s += out[i + k][1]; n++; } return [t, s / n]; });
}

// The stretch at one pitch: read through at a speed of mean / f(t). Returns { y, hz }.
export function flatten(x, rate, path) {
  const hz = path.reduce((s, p) => s + p[1], 0) / path.length, y = [];
  const t1 = path[path.length - 1][0];
  for (let t = path[0][0]; t < t1;) {
    const p = t * rate, i = Math.floor(p), f = p - i, a = x[i - 1] ?? 0, b = x[i] ?? 0, c = x[i + 1] ?? 0, d = x[i + 2] ?? 0;
    y.push(b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))));   // cubic
    t += hz / lerpKnots(path, t) / rate;
  }
  return { y: Float32Array.from(y), hz };
}

// A loop on a whole number of engine cycles: the start and length whose ends match best, the end crossfaded into what
// leads up to the start. Returns the loop's own samples.
export function cycleLoop(y, rate, hz, cyl) {
  const T = rate * cyl / hz, xf = Math.round(Math.min(0.12 * rate, y.length * 0.2)), w = Math.round(Math.min(T, 0.05 * rate));
  const maxN = Math.floor((y.length - xf - w - T) / T);
  const fit = (a, L, step) => {
    let xy = 0, xx = 1e-9, yy = 1e-9;
    for (let k = -xf; k < w; k += step) { const p = y[a + k], q = y[a + L + k]; xy += p * q; xx += p * p; yy += q * q; }
    return xy / Math.sqrt(xx * yy);
  };
  // coarse over every whole number of cycles near the longest, then to the sample round the best
  let best = { c: -9 };
  for (let N = maxN; N >= Math.max(1, Math.floor(maxN * 0.8), maxN - 12); N--) for (let s = 0; s < 6; s++) {
    const a = Math.round(xf + s / 6 * T);
    for (let d = -0.06; d <= 0.06; d += 0.01) {
      const L = Math.round((N + d) * T); if (a + L + w > y.length) continue;
      const c = fit(a, L, 7) + 0.6 * N / maxN;
      if (c > best.c) best = { c, a, L };
    }
  }
  const mid = best.L, r = Math.ceil(0.01 * T);
  best.match = -9;
  for (let L = mid - r; L <= mid + r; L++) if (best.a + L + w <= y.length) { const m = fit(best.a, L, 3); if (m > best.match) { best.match = m; best.L = L; } }
  const { a, L } = best, out = y.slice(a, a + L);
  // ends that match add in amplitude and ends that don't add in power: between the two by how well they do
  const m = Math.max(0, Math.min(1, best.match));
  for (let k = 0; k < xf; k++) {
    const t = (k + 1) / (xf + 1), u = 1 - t, g = 1 / Math.sqrt(t * t + u * u + 2 * t * u * m);
    out[L - xf + k] = (y[a + L - xf + k] * u + y[a - xf + k] * t) * g;
  }
  // even the level round the loop (a pull gets louder as it goes), leaving each beat its own shape
  const win = Math.round(Math.max(2 * T, 0.12 * rate)), P = new Float64Array(L * 3 + 1);
  for (let i = 0; i < L * 3; i++) P[i + 1] = P[i] + out[i % L] ** 2;
  const rms = Math.sqrt(P[L] / L), lev = new Float32Array(L);
  for (let i = 0; i < L; i++) { const c = L + i, h = Math.min(L, win) >> 1; lev[i] = Math.sqrt((P[c + h] - P[c - h]) / (2 * h)) || rms; }
  for (let i = 0; i < L; i++) out[i] *= Math.max(0.5, Math.min(2, rms / lev[i]));
  return { loop: out, match: best.match };
}

/** Every loop of an engine source, `x` starting `at` seconds into the recording. `s.revs` is [[t0, t1, [[t, hz], ...]], ...]. */
export function engineLoops(x, rate, s, at = 0) {
  return s.revs.map(([t0, t1, guide]) => {
    const path = track(x, rate, t0 - at, t1 - at, guide.map(([t, f]) => [t - at, f])), { y, hz } = flatten(x, rate, path), { loop, match } = cycleLoop(y, rate, hz, s.cyl);
    return { loop, hz, match, path };
  });
}
