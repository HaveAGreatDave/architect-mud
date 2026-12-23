// CLIFF ROCK, PER PIXEL (RENDER_TUNE.cliffRock).
//
// The one copy of what a cliff is made of up close. Two layers draw cliffs: the wildlands' are the
// floor's own height (gl/floor.js), and a region's massifs are quads on the ground layer
// (gl/ground.js). Both hand this their colour and get back rock: beds of uneven thickness, joints
// running down through them, grain, and rubble where the face lies back into scree.
//
// Everything is a function of the ABSOLUTE world point, so it holds still as the window recentres
// and carries on across a tile's edge. It's 3-D noise rather than a picture laid on the wall: a
// coordinate measured along a wall jumps wherever the wall turns, a thousand tiles from the origin.
//
// `px` is tiles per pixel. Every octave fades out before it's finer than a pixel, or a far cliff
// shimmers. The relief is an emboss, the height read twice along the light, so it needs no
// derivatives and is safe inside a branch.
// ⚠ ckRelief IS CALLED FROM ONE PLACE, IN A LOOP. Inlined several times over, a function this size
// has taken the D3D compiler down before.
export const CLIFF_ROCK_GLSL = `
float ckH(ivec3 i) {
  uint h = uint(i.x) * 374761393u + uint(i.y) * 668265263u + uint(i.z) * 2246822519u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= h >> 16u;
  return float(h & 0xffffu) / 65535.0;
}
// Value noise, its eight corners hashed four at a time: a third of the program it was one by one.
vec4 ckH4(uvec4 h) {
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= h >> 16u;
  return vec4(h & 0xffffu) / 65535.0;
}
float ckN(vec3 p) {
  vec3 fl = floor(p), f = p - fl;
  uvec3 i = uvec3(ivec3(fl)) * uvec3(374761393u, 668265263u, 2246822519u);
  uvec4 b = uvec4(i.x + i.y + i.z) + uvec4(0u, 374761393u, 668265263u, 1043026656u);
  f = f * f * (3.0 - 2.0 * f);
  vec4 z = mix(ckH4(b), ckH4(b + 2246822519u), f.z);
  vec2 y = mix(z.xy, z.zw, f.y);
  return mix(y.x, y.y, f.x);
}
float ckFade(float freq, float px) { return 1.0 - smoothstep(0.20, 0.55, freq * px); }
// The bed at height q (in beds): its number, and how far q is from its nearer parting. Each parting
// is shoved off its even place by its own number, so no two beds are one thickness.
float ckCut(float n) { return n + (ckH(ivec3(int(n), 7, 3)) - 0.5) * 0.72; }
vec2 ckBed(float q) {
  float n = floor(q), a = ckCut(n), b = ckCut(n + 1.0);
  if (q < a) { b = a; n -= 1.0; a = ckCut(n); }
  else if (q >= b) { a = b; n += 1.0; b = ckCut(n + 1.0); }
  return vec2(n, min(q - a, b - q));
}
// How far p is from the line between two cells of a broken-up plane, 0 on the line. Cut in the
// GROUND plane and carried straight up, those lines are the joints of a wall facing any way at all.
float ckSplit(vec2 p, int salt) {
  // Four cells, not nine: each cell's point keeps to its middle, so the nearest two are among them.
  vec2 fl = floor(p - 0.5), f = p - fl;
  ivec2 i = ivec2(fl);
  float d1 = 8.0, d2 = 8.0;
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    ivec3 c = ivec3(i + o, salt);
    vec2 g = vec2(o) + 0.18 + 0.64 * vec2(ckH(c), ckH(c + ivec3(0, 0, 101))) - f;
    float dd = length(g);
    if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) d2 = dd;
  }
  return d2 - d1;
}
// Loose stones: (how far this point stands up the nearest one, that stone's own shade).
vec2 ckStones(vec3 p) {
  vec3 fl = floor(p - 0.5), f = p - fl;
  ivec3 i = ivec3(fl);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int k = 0; k < 8; k++) {
    ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2), c = i + o;
    float a = ckH(c), b = ckH(c + ivec3(0, 0, 211));
    vec3 g = vec3(o) + 0.2 + 0.6 * vec3(a, b, fract(a * 7.13 + b * 3.7)) - f;
    float dd = length(g);
    if (dd < d1) { d2 = d1; d1 = dd; id = b; } else if (dd < d2) d2 = dd;
  }
  return vec2(smoothstep(0.0, 0.32, d2 - d1), id);
}
const float CK_BEDS = 11.0;   // beds a tile of height
// The rock's height off its own face at P, in arbitrary units. 'info' is (bed number, crack, grain).
float ckRelief(vec3 P, float scree, float px, out vec3 info) {
  float slow = ckN(vec3(P.xy * 0.8, P.z * 1.3));
  float q = P.z * CK_BEDS + (slow - 0.5) * 1.5 + (ckN(P * vec3(5.0, 5.0, 2.0)) - 0.5) * 0.35;
  vec2 bed = ckBed(q);
  float bedW = ckFade(CK_BEDS * 1.6, px);
  // A hard bed stands proud of a soft one, with a thin dark parting between.
  float hard = ckH(ivec3(int(bed.x), 19, 5));
  // ⚠ NOT EVERY PARTING SHOWS, AND NOT ALL THE WAY ALONG. Even ones with a joint to each block read as
  // a brick wall. 'sound' is how massive the rock is here: where it's high the beds run together.
  float sound = ckN(vec3(P.xy * 1.9 + 21.0, P.z * 3.6));
  float open = smoothstep(0.62, 0.36, sound);
  float parting = (1.0 - smoothstep(0.0, 0.05 + 0.14 * hard, bed.y)) * bedW * (0.25 + 0.75 * open);
  // Joints: a few long ones running down through every bed, leaning a little as they go, and short
  // ones that break each bed in its own places. Not every bed is broken as hard as the next.
  vec2 lean = (ckN(vec3(P.xy * 1.5, P.z * 2.6)) - 0.5) * vec2(1.0, -0.8);
  float j1 = ckSplit(P.xy * 2.3 + lean * 0.34, 1);
  float j2 = ckSplit(P.xy * (4.5 + 5.0 * hard) + lean * 2.2, 40 + int(bed.x));
  float crack = max((1.0 - smoothstep(0.0, 0.050, j1)) * ckFade(11.0, px),
                    (1.0 - smoothstep(0.0, 0.075, j2)) * 0.75 * open * step(0.35, hard) * ckFade(24.0, px));
  float g1 = ckN(P * 21.0), g2 = ckN(P * 63.0);
  float grain = (g1 - 0.5) * ckFade(21.0, px) + (g2 - 0.5) * 0.5 * ckFade(63.0, px);
  float wall = hard * 0.55 * bedW - parting * 0.45 - crack * 0.7 + grain * 0.55;
  // Scree: broken blocks, no beds in it.
  // ⚠ MOST OF IT IS GRIT. With a stone in every cell the foot of a cliff was a cobbled wall, so only
  // some cells hold a block, its outline knocked about by the grain.
  vec2 st = ckStones(P * vec3(19.0, 19.0, 27.0) + (g1 - 0.5) * vec3(1.1, -0.9, 0.8));
  float stW = ckFade(20.0, px) * smoothstep(0.52, 0.60, st.y);
  info = vec3(bed.x, mix(crack, (1.0 - st.x) * 0.28 * stW, scree), mix(grain, grain * 1.3 + (st.y - 0.7) * 0.8 * stW + (slow - 0.5) * 0.5, scree));
  return mix(wall, st.x * 0.34 * stW + grain * 0.9, scree);
}
// c: the face's colour with its light already on it. N: outward. L: toward the light, unit. apron: 1 on
// ground known to be scree however steep it stands.
vec3 cliffRock(vec3 c, vec3 P, vec3 N, vec3 L, float px, float amt, float apron) {
  float scree = max(apron, smoothstep(0.30, 0.60, N.z));
  vec3 lt = L - N * dot(L, N);
  float e = max(0.008, px * 1.3), h0 = 0.0, h1 = 0.0;
  vec3 info = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    vec3 inf;
    float h = ckRelief(P + lt * (float(k) * e), scree, px, inf);
    if (k == 0) { h0 = h; info = inf; } else h1 = h;
  }
  // Higher ground toward the light puts this point in shade.
  float em = clamp((h0 - h1) * 0.95, -0.42, 0.42);
  float bedW = ckFade(CK_BEDS * 0.8, px) * (1.0 - scree);
  float tone = ckH(ivec3(int(info.x), 41, 9)) - 0.5, warm = ckH(ivec3(int(info.x), 3, 27)) - 0.5;
  vec3 r = c * (1.0 + tone * 0.42 * bedW) * (1.0 + warm * vec3(0.10, 0.01, -0.14) * bedW);
  r *= (1.0 - 0.42 * info.y) * (1.0 + info.z * 0.28);
  // Rain and rust run down a wall in streaks.
  float streak = smoothstep(0.50, 0.85, ckN(vec3(P.xy * 7.0 + 3.0, P.z * 0.22)) * 0.7 + ckN(vec3(P.xy * 19.0, P.z * 0.6)) * 0.3);
  r *= 1.0 - 0.26 * streak * (1.0 - scree) * ckFade(9.0, px);
  r *= 1.0 + em;
  return mix(c, max(r, 0.0), amt);
}
`;
