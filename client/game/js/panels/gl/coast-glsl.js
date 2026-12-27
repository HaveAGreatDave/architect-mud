// THE COAST, STATED ONCE (RENDER_TUNE.coastWarp, glSeaCoast; docs/reference/glass-notes.md "One coast").
//
// A coast is a row of square tiles. The floor bends the point it reads them at, so the waterline
// meanders instead of turning 90 degree corners. The sea mesh, its foam and its curling lip read the
// same tiles, and until 2026-12-22 they read them straight: the ground had one coast and the water
// another, up to a tile apart. Everything that asks where the water is includes this.
//
// ⚠ THE BEND MUST NEVER FOLD THE PLANE. Amplitude x frequency has to stay under 1 an octave, or the
// coast comes out as a row of cusps (it shipped that way once). scripts/shapes/coastwarp.mjs reads the
// numbers out of this file and fails if it folds, and if any layer grows its own copy.
//
// 'coastShift' wants WORLD tiles, so the coast is pinned to the world and doesn't jump when the
// window recentres.
export const COAST_GLSL = `
vec2 coastShift(vec2 aw) {
  return vec2(0.78 * sin(aw.y * 0.55 + aw.x * 0.15)       + 0.22 * sin(aw.y * 1.9 + aw.x * 0.5),
              0.78 * sin(aw.x * 0.55 - aw.y * 0.15 + 2.1) + 0.22 * sin(aw.x * 1.9 - aw.y * 0.5 + 2.1));
}
// Where the floor reads its tiles for the ground at w: bent, except beside anything paved, or a kerb
// wobbles. The rule switches from one pixel to the next, so it decides what is water and what is
// land, and never how high a wave stands (that's coastField).
vec2 coastPoint(vec2 w) {
  if (uCwarp <= 0.001 || pavedAt(uR + w.x, uR + w.y) >= 0.5) return w;
  vec2 n = w + uCwarp * coastShift(w + uWc), j = vec2(uR) + n;
  if (pavedAt(j.x, j.y) < 0.5 && pavedAt(j.x + 1.0, j.y) < 0.5
   && pavedAt(j.x, j.y + 1.0) < 0.5 && pavedAt(j.x + 1.0, j.y + 1.0) < 0.5) return n;
  return w;
}
`;

// DRY LAND EASES OUT OF THE BEND BESIDE PAVING, WHERE A COAST CAN'T. coastPoint switches from one pixel to the next, and on
// a lawn there's no waterline to hide it: every tile of turf has a tone of its own, so the switch drew a hard square on the
// grass along every street. Where neither reading touches water this is coastField's point instead (the depth plane's green:
// 1 within a tile of paving, 0 three off). The floor and the grass that stands on it (gl/ground-kit.js) both take it.
// Wants uLut0, uMh, uR, COAST_GLSL and coastPaveAt(p). uLandEase 0 is coastPoint alone.
export const COAST_LAND_GLSL = `
uniform float uLandEase;
bool coastDry(vec2 p) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) s += texelFetch(uLut0, clamp(ivec2(floor(p + uR)) + ivec2(i & 1, i >> 1), ivec2(0), ivec2(uMh - 1)), 0).a;
  return s < 0.004;
}
vec2 landPoint(vec2 w) {
  vec2 c = coastPoint(w);
  if (uLandEase < 0.5 || uCwarp <= 0.001) return c;
  vec2 e = w + uCwarp * (1.0 - coastPaveAt(w)) * coastShift(w + uWc), d = abs(e - c);
  if (d.x + d.y < 0.0005) return c;   // most of the ground: nothing paved near it
  return coastDry(c) && coastDry(e) ? e : c;
}
`;

// coastPoint again in JS, for the CPU to stand things on the same waterline (gl/shore-kit.js).
// scripts/shapes/coastwarp.mjs holds it to the GLSL above. x, y in window tiles, wcx, wcy the window's
// centre, paved(x, y) a tile's own answer.
export function coastPointJS(x, y, wcx, wcy, k, paved) {
  if (k <= 0.001 || paved(Math.floor(x), Math.floor(y))) return [x, y];
  const ax = x + wcx, ay = y + wcy;
  const nx = x + k * (0.78 * Math.sin(ay * 0.55 + ax * 0.15) + 0.22 * Math.sin(ay * 1.9 + ax * 0.5));
  const ny = y + k * (0.78 * Math.sin(ax * 0.55 - ay * 0.15 + 2.1) + 0.22 * Math.sin(ax * 1.9 - ay * 0.5 + 2.1));
  const i = Math.floor(nx), j = Math.floor(ny);
  return paved(i, j) || paved(i + 1, j) || paved(i, j + 1) || paved(i + 1, j + 1) ? [x, y] : [nx, ny];
}

// For the layers of the sea: what the floor already has (pavedAt and its uniforms), and the smooth
// version of the bend. COAST_SEA_GLSL wants uLut1, uMh and uR; COAST_FIELD_GLSL also wants
// coastPaveAt(p), the layer's own bilinear read of the depth plane's green.
//
// 'coastField' is the point to read depth, shelter and waterness at for the WAVES. It eases the bend
// out near paving (the depth plane's green: 1 within a tile of paving, 0 two tiles off,
// windshield.js coastPaveFill) where coastPoint switches, because a jump there is a torn step in the
// sea's surface. J is its Jacobian, for turning a gradient taken there back to the world: g * J.
// uCoast 0 is the straight read that shipped.
export const COAST_SEA_GLSL = `
uniform float uCoast, uCwarp;
uniform vec2  uWc;
float pavedAt(float fx, float fy) {
  return texelFetch(uLut1, clamp(ivec2(floor(vec2(fx, fy))), ivec2(0), ivec2(uMh - 1)), 0).b;
}
${COAST_GLSL}`;

export const COAST_FIELD_GLSL = `
vec2 coastField(vec2 w, out mat2 J) {
  J = mat2(1.0);
  if (uCoast < 0.5 || uCwarp <= 0.001) return w;
  float k = uCwarp * (1.0 - coastPaveAt(w));
  if (k <= 0.001) return w;
  vec2 a = w + uWc;
  float c1 = 0.78 * cos(a.y * 0.55 + a.x * 0.15),       c2 = 0.22 * cos(a.y * 1.9 + a.x * 0.5);
  float c3 = 0.78 * cos(a.x * 0.55 - a.y * 0.15 + 2.1), c4 = 0.22 * cos(a.x * 1.9 - a.y * 0.5 + 2.1);
  J = mat2(1.0 + k * (c1 * 0.15 + c2 * 0.5), k * (c3 * 0.55 + c4 * 1.9),
           k * (c1 * 0.55 + c2 * 1.9),       1.0 - k * (c3 * 0.15 + c4 * 0.5));
  return w + k * coastShift(a);
}
`;

// The uniforms above for one program, off the floor's own state. The bend needs the depth plane's
// green, so with no depth plane the sea reads its tiles straight.
export function bindCoast(gl, loc, s, lut) {
  gl.uniform1f(loc.uCoast, (s.seaCoast || 0) > 0 && lut.tex2 ? 1 : 0);
  gl.uniform1f(loc.uCwarp, s.cwarp || 0);
  gl.uniform2f(loc.uWc, s.wcx || 0, s.wcy || 0);
}
export const COAST_UNIFORMS = ['uCoast', 'uCwarp', 'uWc'];
