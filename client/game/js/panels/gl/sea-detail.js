// THE SEA'S FINE SURFACE: a baked slope texture under the chop.
//
// The chop in sea-glsl.js is three sine trains, and two of them are nearly the same size and
// wavelength crossing at about 60 degrees. Two equal crossing sines make an egg crate, which is
// what read as "blobs". A real sea has dozens of wavelengths and headings at once, and that is what
// breaks the surface into streaks.
//
// This bakes one tileable slope field from a wind-sea spectrum (a few hundred waves on integer wave
// vectors, so it wraps exactly) and the shader reads it twice, at two scales and headings, scrolling
// at two speeds. It's lighting only: it never moves a vertex, so the hull, the helideck, the server
// and scripts/shapes/sea.mjs never see it. That's why it may be a texture when the swell may not.
//
// Its other two channels are patterns made once from the same waves: blue is a net of foam, the bubbles
// round clear holes, and alpha the light those waves focus on the sand under them.
//
// The CPU raster (glFloor 0) doesn't get it. Foam still keys off seaChop, so the whitecap
// coverage is unchanged.

const N = 256;          // texels a side; power of two so it mipmaps and repeats
const M = N - 1;        // so '& M' wraps a texel
const WAVES = 320;
export const SEA_DETAIL_UNIT = 11;   // a texture unit neither floor.js nor water.js uses

// Deterministic, so every client draws the same sea.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// The foam net, 0-1 and tileable: how near a point is to the wall between two cells of scattered
// points, at two sizes, the small ones filling in the walls of the large. Foam that's thinning opens
// into holes, so thresholding this from the walls down is what a patch does as it dies.
function bakeFoamNet(rnd, cosT) {
  const layer = (C, jit) => {
    const px = new Float32Array(C * C), py = new Float32Array(C * C), out = new Float32Array(N * N);
    for (let i = 0; i < C * C; i++) { px[i] = 0.5 + (rnd() - 0.5) * jit; py[i] = 0.5 + (rnd() - 0.5) * jit; }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      // Pulled about by a slow wave, or the walls are straight lines.
      const u = (x / N + 0.012 * cosT[(3 * y) & M] + 0.008 * cosT[(7 * y + 2 * x) & M]) * C;
      const v = (y / N + 0.012 * cosT[(2 * x + 77) & M] + 0.008 * cosT[(6 * x - 3 * y) & M]) * C;
      const cx = Math.floor(u), cy = Math.floor(v);
      let a = 81, b = 81;   // squared until the end
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const k = ((cy + j + C) % C) * C + (cx + i + C) % C;
        const dx = cx + i + px[k] - u, dy = cy + j + py[k] - v, d = dx * dx + dy * dy;
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
      out[y * N + x] = Math.max(0, 1 - (Math.sqrt(b) - Math.sqrt(a)) * 1.6);
    }
    return out;
  };
  const big = layer(9, 0.95), small = layer(26, 0.95), out = new Uint8Array(N * N);
  const f = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) f[i] = big[i] * 0.62 + small[i] * (0.18 + 0.30 * big[i]);
  // Ranked, so the share of the net over a level is one minus that level: a patch at half strength
  // covers half of what it stands on, whatever shape the net is.
  const B = 4096, cum = new Uint32Array(B + 1), bin = (v) => Math.min(B - 1, (v / 1.1 * B) | 0);
  for (let i = 0; i < N * N; i++) cum[bin(f[i]) + 1]++;
  for (let b = 0; b < B; b++) cum[b + 1] += cum[b];
  for (let i = 0; i < N * N; i++) { const b = bin(f[i]); out[i] = Math.round(255 * (cum[b] + cum[b + 1]) / (2 * N * N)); }
  return out;
}

// The caustic net, 0-1 with 0.25 as even light: a sheet of rays falls straight through the surface,
// each is bent by the slope where it crosses, and the brightness is how many land together. The slope
// is smoothed first, since the smallest ripples focus nothing at the depth the sand is.
function bakeCaustic(su, sv, sd) {
  const blur = (s) => {
    let a = s;
    for (let pass = 0; pass < 3; pass++) {
      const b = new Float32Array(N * N);
      for (let y = 0; y < N; y++) {
        const r0 = ((y - 1) & M) * N, r1 = y * N, r2 = ((y + 1) & M) * N;
        for (let x = 0; x < N; x++) {
          const l = (x - 1) & M, r = (x + 1) & M;
          b[r1 + x] = (a[r0 + l] + a[r0 + x] + a[r0 + r] + a[r1 + l] + a[r1 + x] + a[r1 + r] + a[r2 + l] + a[r2 + x] + a[r2 + r]) / 9;
        }
      }
      a = b;
    }
    return a;
  };
  const gu = blur(su), gv = blur(sv), acc = new Float32Array(N * N), S = 2, throwPx = 5.5 / sd;
  for (let y = 0; y < N * S; y++) for (let x = 0; x < N * S; x++) {
    const fx = x / S, fy = y / S, i = Math.floor(fy) * N + Math.floor(fx);
    const X = fx - gu[i] * throwPx, Y = fy - gv[i] * throwPx;
    const x0 = Math.floor(X), y0 = Math.floor(Y), tx = X - x0, ty = Y - y0;
    const xa = x0 & M, xb = (xa + 1) & M, ya = y0 & M, yb = (ya + 1) & M, q = 1 / (S * S);
    acc[ya * N + xa] += (1 - tx) * (1 - ty) * q; acc[ya * N + xb] += tx * (1 - ty) * q;
    acc[yb * N + xa] += (1 - tx) * ty * q; acc[yb * N + xb] += tx * ty * q;
  }
  const out = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) out[i] = Math.min(255, Math.round(acc[i] * 64));
  return out;
}

// Returns RGBA8: slope (du, dv) per texel, 0.5 = flat, then the foam net and the caustics. Exported for the gate.
export function bakeSeaDetail() {
  const rnd = rng(0x5ea5eed);
  const cosT = new Float32Array(N);
  for (let i = 0; i < N; i++) cosT[i] = Math.cos(2 * Math.PI * i / N);
  const su = new Float32Array(N * N), sv = new Float32Array(N * N);
  const seen = new Set();
  let placed = 0, tries = 0;
  while (placed < WAVES && tries++ < WAVES * 50) {
    // Log-uniform wavenumber from 3 to 48 cycles per repeat, heading spread round +u (the sea
    // frame's downwind axis) as cos^2, with a fifth of the energy running against it.
    const kmag = 3 * Math.pow(16, rnd());
    let th = (rnd() - 0.5) * Math.PI;
    if (Math.abs(Math.cos(th)) ** 2 < rnd()) continue;
    if (rnd() < 0.2) th += Math.PI;
    const m = Math.round(kmag * Math.cos(th)), n = Math.round(kmag * Math.sin(th));
    if (!m && !n) continue;
    const key = m * 1000 + n;
    if (seen.has(key)) continue;
    seen.add(key);
    // Phillips: height amplitude goes as k^-2, so slope (k times that) goes as k^-1.
    const k = Math.hypot(m, n);
    const a = 1 / k;
    const ph = Math.floor(rnd() * N);
    const mm = ((m % N) + N) % N, nn = ((n % N) + N) % N;
    // d/dx of a*sin(2pi(mx+ny)/N + ph) is a*(2pi m/N)*cos(...); the 2pi/N is a constant the
    // normalisation below removes, so only a*m and a*n are kept.
    const am = a * m, an = a * n;
    for (let y = 0; y < N; y++) {
      const row = y * N, base = (nn * y + ph) % N;
      for (let x = 0; x < N; x++) {
        const c = cosT[(mm * x + base) % N];
        su[row + x] += am * c; sv[row + x] += an * c;
      }
    }
    placed++;
  }
  // Scale so 3 standard deviations fill the byte; the rare peak past that clips.
  let ss = 0;
  for (let i = 0; i < N * N; i++) ss += su[i] * su[i] + sv[i] * sv[i];
  const sd = Math.sqrt(ss / (2 * N * N)) || 1;
  const foam = bakeFoamNet(rnd, cosT), caus = bakeCaustic(su, sv, sd);
  const out = new Uint8Array(N * N * 4);
  const enc = (s) => Math.max(0, Math.min(255, Math.round(127.5 + 127.5 * s / (3 * sd))));
  for (let i = 0; i < N * N; i++) { out[i * 4] = enc(su[i]); out[i * 4 + 1] = enc(sv[i]); out[i * 4 + 2] = foam[i]; out[i * 4 + 3] = caus[i]; }
  return out;
}

const cache = new WeakMap();
// The bake itself is the same bytes for every context, so it's done once a page: about a tenth of a
// second of 320 waves over 65,536 texels, which every new GL context (a seat, a view, the mirror) paid
// again on its first frame over water. The gate calls bakeSeaDetail for a fresh copy.
let baked = null;
export function seaDetailTexture(gl) {
  let t = cache.get(gl);
  if (t) return t;
  if (!baked) baked = bakeSeaDetail();
  t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + SEA_DETAIL_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, baked);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.activeTexture(gl.TEXTURE0);
  cache.set(gl, t);
  return t;
}

// Bind every frame: a uniform keeps its unit, but another pass may have rebound the unit.
export function bindSeaDetail(gl, locTex, locAmt, amt) {
  gl.activeTexture(gl.TEXTURE0 + SEA_DETAIL_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, seaDetailTexture(gl));
  gl.uniform1i(locTex, SEA_DETAIL_UNIT);
  gl.uniform1f(locAmt, amt);
  gl.activeTexture(gl.TEXTURE0);
}

// The slope it adds, in the sea's own frame (sample with the same p seaSlope gets, before
// seaUnframe). The sea's frame carries SEA_K, so a unit here is seven metres, not a tile. Layer A
// repeats every 3.2 units and drifts downwind; layer B repeats every 1.9 units
// on a heading turned 37 degrees and runs faster, as shorter waves would if they were longer. The
// rotation is undone on B's slope (grad_p = R^T grad_q), or its streaks light the wrong way.
// 'amt' is in tiles of chop amplitude, so a calm, which shrinks uSeaAmp, calms this too.
export const SEA_DETAIL_GLSL = `
uniform sampler2D uSeaDetail;
uniform float uSeaDetailAmt;
vec2 seaDetail(vec2 p, float t, float amp) {
  if (uSeaDetailAmt <= 0.0) return vec2(0.0);
  vec2 a = texture(uSeaDetail, p * 0.31 + vec2(t * 0.018, t * 0.004)).rg * 2.0 - 1.0;
  vec2 q = vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 0.53 + vec2(t * 0.031, -t * 0.009);
  vec2 b = texture(uSeaDetail, q).rg * 2.0 - 1.0;
  b = vec2(0.8 * b.x + 0.6 * b.y, -0.6 * b.x + 0.8 * b.y);
  return (a * 0.31 + b * 0.53 * 0.7) * amp * uSeaDetailAmt;
}
// The foam net at p, in WORLD tiles: 0-1, evenly spread, so 'net > 1 - cover' covers just that share.
// gx and gy are p's own screen derivatives, so it can be read inside a branch.
float seaFoamNet(vec2 p, float t, vec2 gx, vec2 gy) {
  const mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  float a = textureGrad(uSeaDetail, p * 2.7 + vec2(t * 0.006, -t * 0.004), gx * 2.7, gy * 2.7).b;
  float b = textureGrad(uSeaDetail, r * p * 0.93 + 0.37, r * gx * 0.93, r * gy * 0.93).b;
  return a * 0.68 + b * 0.32;
}
// Sunlight on the bed at p, 1 for even light. Two nets sliding over each other, and where both are
// bright is where the light is: one alone slides about like a printed sheet.
float seaCaustic(vec2 p, float t, vec2 gx, vec2 gy) {
  const mat2 r = mat2(0.6, 0.8, -0.8, 0.6);
  float a = textureGrad(uSeaDetail, p * 0.83 + vec2(t * 0.012, t * 0.007), gx * 0.83, gy * 0.83).a;
  float b = textureGrad(uSeaDetail, r * p * 0.97 + vec2(-t * 0.010, t * 0.009), r * gx * 0.97, r * gy * 0.97).a;
  return min(a, b) * 4.6;
}
`;

// How strong the fine surface is against the chop; 0 turns it off and gives the old sea back.
// At 20 its slope is about the chop's own: weaker (12) left the lattice showing in the Modelshop sea shot.
export const SEA_DETAIL_AMT = 20;
