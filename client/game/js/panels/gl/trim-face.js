// LIT TRIM ON A MESH FACE: the parts of glass/trim.js the mesh, the Lite file and the shader share.
//
// `face.trim` is one number: the gain that takes the painter's light out of the fill, plus TRIM_SOFT when that
// light isn't known, which halves the new light laid over it. No `trim` is a flat fill, as it always was.
//
// Pure: no DOM, no WebGL and nothing from windshield.js, so the Lite bake's format reads it in Node.

export const TRIM_SOFT = 8;
export const TRIM_GAIN_MAX = 3.9;

// One byte of the Lite face: 5 bits of fraction, 2 of whole, and the top bit for TRIM_SOFT. 0 is no trim.
export const trimByte = (t) => (t > 0 ? ((t >= TRIM_SOFT ? 128 : 0) | Math.max(1, Math.min(127, Math.round((t % TRIM_SOFT) * 32)))) : 0);
export const trimOfByte = (b) => (b ? (b & 127) / 32 + (b & 128 ? TRIM_SOFT : 0) : 0);

// A colour that is its own light: brighter after dark than by day, or a strong bright colour that doesn't
// change (a sign's fill, which the shader keeps lit at night by the same test). Neither is trim.
export function trimIsLight(day, night) {
  const n = night || day, lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  if (lum(n) > lum(day) * 1.06 + 3) return true;
  const mx = Math.max(n[0], n[1], n[2]), mn = Math.min(n[0], n[1], n[2]);
  return mx > 140 && (mx - mn) / mx > 0.55;
}
