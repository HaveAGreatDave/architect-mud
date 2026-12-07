// GL CORE · GRIME, AS GLSL (docs/proposals/glass-modern.md item 6, gl-core.md phase 4 step 4). Weathering on the city's
// walls, worked out per pixel from where the pixel is in the world. No texture and no sampler: the noise is a hash, so
// it costs no download and no unit (the facade shader is at 16). One call site a program.
//
//   grimeAt(p, n0, T, ao, edge, gx, gy, k) -> how dirty this pixel is, 0 to 1. p is the point in tiles with the window's
//   origin folded in (world-stable, like the detail's), n0 the face normal, T its across direction, ao the baked AO
//   (1 open sky, 0 a corner), edge the face's distances to its edges in tiles (x left, y right, z bottom, w top; past
//   1e5 when the face isn't a rectangle), gx and gy the screen derivatives of p, k the strength (0 takes no work).
//
// What collects dirt: corners (the AO), the first couple of metres off the street (splash and soot), streaks running
// down from the top edge of a face (a sill or a parapet), and anything facing up. A low noise breaks all of it up so it
// reads as weather and not as a gradient. Fine noise fades to its mean as a pixel grows past it, so nothing shimmers.
//
// The caller darkens and greys the albedo by it, before any light, the way the wet term does.
export function grimeGlsl(tileM) {
  const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
  return `
const float GRIME_TM = ${f(tileM)};
float grimeHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float grimeNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(grimeHash(i), grimeHash(i + vec3(1, 0, 0)), f.x), mix(grimeHash(i + vec3(0, 1, 0)), grimeHash(i + vec3(1, 1, 0)), f.x), f.y);
  float b = mix(mix(grimeHash(i + vec3(0, 0, 1)), grimeHash(i + vec3(1, 0, 1)), f.x), mix(grimeHash(i + vec3(0, 1, 1)), grimeHash(i + vec3(1, 1, 1)), f.x), f.y);
  return mix(a, b, f.z);
}
float grimeAt(vec3 p, vec3 n0, vec3 T, float ao, vec4 edge, vec3 gx, vec3 gy, float k) {
  if (k <= 0.0) return 0.0;
  vec3 m = p * GRIME_TM;                       // metres
  // metres a pixel, for fading the fine noise to its mean before it aliases
  float px = max(length(gx), length(gy)) * GRIME_TM;
  float fine = 1.0 - smoothstep(0.08, 0.6, px);
  // the blotches: two octaves, broad, so a wall is patchy rather than evenly grey
  float blot = grimeNoise(m * 0.22) * 0.65 + mix(0.5, grimeNoise(m * 0.9 + 17.0), fine) * 0.35;
  float wall = 1.0 - abs(n0.z);
  // corners: the baked AO, pushed so only the real contact shows
  float corner = smoothstep(0.92, 0.45, ao);
  // the foot of the wall: splash and soot up to about 1.5 m, its top edge ragged
  float foot = (1.0 - smoothstep(0.3, 1.6 + blot * 1.4, m.z)) * wall;
  // streaks down from the top edge: columns across the face, longer in some places than others
  float streak = 0.0;
  if (edge.x < 1e5) {
    float below = edge.w * GRIME_TM;
    float across = dot(m, T);
    float col = grimeNoise(vec3(across * 1.7, m.z * 0.06, floor(across * 0.25)));
    float run = 1.2 + 4.0 * grimeNoise(vec3(across * 0.35, 3.0, 5.0));
    streak = mix(0.35, smoothstep(0.5, 0.85, col), fine) * (1.0 - smoothstep(0.0, run, below)) * wall;
  }
  // anything facing up holds what lands on it
  float up = smoothstep(0.55, 0.95, n0.z) * 0.6;
  float g = max(max(corner * 0.8, foot * 0.75), max(streak * 0.7, up)) * (0.55 + 0.9 * blot) + 0.12 * blot;
  return clamp(g, 0.0, 1.0) * k;
}
`;
}
