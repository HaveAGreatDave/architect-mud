// A STREET LAMP OR A SIGN SEEN IN A SURFACE: one light's highlight, for the walls (context.js), vehicles and the
// chrome walkways (solids.js). See "Lamps and signs as highlights" in docs/reference/glass-notes.md.
//
// ⚠ IT'S A HIGHLIGHT, NEVER A WASH. The wall wash was cut six times for drowning the lettering and is off
// (LIGHT_TUNE.gain). This is the lamp's own image in the surface, so it's as wide as the surface is rough, moves as
// you walk, and on brick or render comes to next to nothing.
//
// The lobe is GGX with its peak held at 1, then scaled down as it widens, so a rough surface spreads the same light
// thinner instead of glowing. A lamp has a size (LS_SIZE, tiles): near it the image widens and dims, or a tube a
// hand's breadth off a wall would be a white pinhole.
export const LAMP_SPEC = { size: 0.04, spread: 0.02 };
const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
export const LAMP_SPEC_GLSL = `
float lampSpec(vec3 L, float dist, vec3 n, vec3 V, float a, float f0) {
  float nl = dot(n, L);
  if (nl <= 0.0) return 0.0;
  vec3 H = normalize(L + V);
  float w = min(1.0, a + ${f(LAMP_SPEC.size)} / (2.0 * dist + ${f(LAMP_SPEC.size)})), w2 = w * w;
  float nh = dot(n, H), k = w2 / (nh * nh * (w2 - 1.0) + 1.0);
  float e = 1.0 - max(0.0, dot(V, H)), e2 = e * e;
  return k * k * min(1.0, ${f(LAMP_SPEC.spread)} / w2) * (f0 + (1.0 - f0) * e2 * e2 * e) * smoothstep(0.0, 0.12, nl);
}
// Many lamps' worth, brought under 'top' without losing its colour; 'hard' 1 is the comic look's flat shape.
vec3 lampSpecSum(vec3 s, float top, float hard) {
  float m = max(max(s.r, s.g), max(s.b, 1e-4));
  return s / m * mix(top * m / (m + top), top * 0.6 * smoothstep(0.16, 0.2, m), hard);
}
`;

// The same sums in JS, for the gate (scripts/shapes/lampspec.mjs).
export function lampSpec(L, dist, n, V, a, f0) {
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], nl = dot(n, L);
  if (nl <= 0) return 0;
  const S = [L[0] + V[0], L[1] + V[1], L[2] + V[2]], q = Math.hypot(...S) || 1, H = S.map((v) => v / q);
  const w = Math.min(1, a + LAMP_SPEC.size / (2 * dist + LAMP_SPEC.size)), w2 = w * w;
  const nh = dot(n, H), k = w2 / (nh * nh * (w2 - 1) + 1), e = 1 - Math.max(0, dot(V, H));
  const t = Math.min(1, nl / 0.12);
  return k * k * Math.min(1, LAMP_SPEC.spread / w2) * (f0 + (1 - f0) * e ** 5) * t * t * (3 - 2 * t);
}
