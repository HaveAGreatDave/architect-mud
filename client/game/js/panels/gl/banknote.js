// ROOM · A BANKNOTE. One sheet of paper money as cloth: a grid that bends, with the print drawn by the room's shader
// (BANKNOTE_GLSL below, spliced into gl/interiors.js, material NOTE_MAT), so the engraving, the numerals and the thread are sharp at any
// distance and cost no texture. Used by the notes thrown at a dancer (gl/room-tips.js) and by a note or a wad in
// somebody's hand (gl/room-held.js), so they're the same money.
//
// What the shader needs rides on the picture coordinates: u is 0 to 1 along the note plus twice the denomination's
// place in BILLS, v is 0 to 1 across it plus twice (the side, 0 the face and 1 the back, plus twice the note's own
// wear, 0 to 7). The vertex colour is the ink; the paper is worked out from it.

import { vtx, lin } from './ballpark-mesh.js';
import { BILLS } from '../../../../shared/tip-bills.js';

export const NOTE_MAT = 53;
export const NOTE_HL = 0.078, NOTE_HW = 0.033;   // half the length and the width (a real one is 156 by 66 mm)
const NX = 10, NY = 3;                           // cells along and across

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// a denomination as the sheet wants it: `k` its place in BILLS, `ink` in linear light, `wear` 0 to 7
export const noteOf = (bill, wear = 0) => ({ k: Math.max(0, BILLS.indexOf(bill)), ink: lin(bill.ink), wear: wear & 7 });

// Into `b`: a note with its middle at O, X along it, N out of its face. `bend(s, r)` is how far each point is pushed
// off the face (s -1 to 1 along, r -1 to 1 across), in metres. `box` [s0, s1, r0, r1] is the part of it that shows:
// a tucked note's hidden end, or one folded in the hand.
const FULL = [-1, 1, -1, 1];
export function noteSheet(b, O, X, N, bend, note, box = FULL) {
  const [s0, s1, r0, r1] = box;
  if (!(s1 - s0 > 1e-3 && r1 - r0 > 1e-3)) return;
  const Y = unit(cross(N, X)), Z = unit(cross(Y, N));
  const nx = Math.max(1, Math.ceil(NX * (s1 - s0) / 2)), P = [], n = [], uv = [];
  const e = 0.02;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= NY; j++) {
    const s = s0 + (s1 - s0) * i / nx, r = r0 + (r1 - r0) * j / NY, h = bend(s, r);
    P.push([0, 1, 2].map((c) => O[c] + Z[c] * s * NOTE_HL + Y[c] * r * NOTE_HW + N[c] * h));
    // the way the bent paper faces, off the bend's own slope, so it shades as a curve and not as flat cells
    const ds = (bend(s + e, r) - bend(s - e, r)) / (2 * e * NOTE_HL), dr = (bend(s, r + e) - bend(s, r - e)) / (2 * e * NOTE_HW);
    n.push(unit([0, 1, 2].map((c) => N[c] - Z[c] * ds - Y[c] * dr)));
    uv.push([(s + 1) / 2, (r + 1) / 2]);
  }
  const at = (i, j) => i * (NY + 1) + j, U = 2 * note.k, V = 4 * note.wear;
  // ⚠ u runs backward on the face: a room's matrix in GLASS has a reflection in it (its map's y runs south), so a print
  // laid the right way round here came out as a mirror image on screen
  const put = (q, back) => vtx(b, P[q], back ? [-n[q][0], -n[q][1], -n[q][2]] : n[q],
    back ? [uv[q][0] + U, uv[q][1] + 2 + V] : [1 - uv[q][0] + U, uv[q][1] + V], note.ink, NOTE_MAT);
  for (let i = 0; i < nx; i++) for (let j = 0; j < NY; j++) {
    const p00 = at(i, j), p10 = at(i + 1, j), p11 = at(i + 1, j + 1), p01 = at(i, j + 1);
    // both faces: a note is seen from either side as it turns over
    for (const q of [p00, p10, p11, p00, p11, p01]) put(q, false);
    for (const q of [p00, p11, p10, p00, p01, p11]) put(q, true);
  }
}

// The print, for gl/interiors.js (its material NOTE_MAT). Worked out in millimetres from the note's middle: `q` is the
// picture coordinates noteSheet lays, `fw` how many millimetres a pixel covers, so the fine lines thin to their average
// tone as they get smaller than a pixel. `a` is how much ink is on the paper. In order: the ground of waved lines, the
// woven border, the oval (a head and shoulders on the face, a skyline on the back), the value small in every corner and
// big over a rosette (digits of 3 by 5 cells, held as bits), the red serial number, the thread, and the dirt and folds.
// ⚠ Kept small on purpose: it's in the room's own program, which gl:shader-size budgets.
export const BANKNOTE_GLSL = `
vec3 banknote(vec3 ink, vec2 q, float fw) {
  float k = floor(q.x * 0.5), sd = floor(q.y * 0.5), back = mod(sd, 2.0), wear = floor(sd * 0.5);
  vec2 p = (q - 2.0 * vec2(k, sd) - 0.5) * vec2(156.0, 66.0);
  float fine = 1.0 - smoothstep(0.4, 1.2, fw), aa = max(fw, 0.2);
  #define UPTO(e, d) (1.0 - smoothstep(e, e + aa, d))
  vec3 paper = vec3(0.86, 0.82, 0.68) * mix(vec3(1.0), ink / max(max(ink.r, max(ink.g, ink.b)), 1e-3), 0.24);
  float a = mix(0.16, 0.42 * smoothstep(0.3, 0.9, sin(p.y * 3.4 + 2.4 * sin(p.x * 0.15 + back * 1.7))), fine);
  float rim = min(74.0 - abs(p.x), 29.0 - abs(p.y));
  a = mix(a, 0.6 + 0.3 * fine * sin((p.x + p.y) * 2.1) * sin((p.x - p.y) * 2.1), UPTO(4.0, rim));
  vec2 o = p + vec2(16.0 * (1.0 - back), 0.0);
  float ov = (length(o / vec2(mix(15.0, 27.0, back), 19.0)) - 1.0) * 16.0, cut = 0.5 + 0.5 * fine * sin((o.y + 0.35 * abs(o.x)) * 4.2), pic;
  if (back < 0.5) {
    float hair = length((o - vec2(0.8, 7.5)) / vec2(7.4, 7.6)) - 1.0, coat = (o.y + 7.0 + 0.045 * o.x * o.x) * 0.12;
    pic = mix(0.3 + 0.16 * cut, 0.7 + 0.25 * cut, 1.0 - smoothstep(0.0, 0.1, min(hair, coat)));
    pic = mix(pic, 0.08 + (0.2 + 0.4 * smoothstep(-2.0, 5.0, o.x)) * cut, 1.0 - smoothstep(0.0, 0.08, length((o - vec2(0.0, 4.5)) / vec2(6.0, 8.0)) - 1.0));
  } else pic = mix(0.12 + 0.14 * cut, 0.62 + 0.2 * cut, UPTO(-6.0 + 17.0 * fract(sin(floor(o.x / 4.5) * 12.9898 + k) * 43758.5453) - 0.012 * o.x * o.x, o.y));
  a = max(mix(a, pic, UPTO(0.0, ov)), 0.9 * UPTO(0.5, abs(ov)));
  bool corner = abs(p.y) > 12.0;
  vec2 at = p - (corner ? sign(p) * vec2(58.0, 18.5) : vec2(mix(38.0, 50.0, back), 0.0)), c = at / (corner ? 1.55 : 3.4);
  a = mix(a, corner ? 0.05 : 0.2, UPTO(0.0, corner ? max(abs(at.x) - 11.0, abs(at.y) - 5.2) : length(at) - 16.0));
  float nd = k < 0.5 ? 3.0 : k > 3.5 ? 1.0 : 2.0;
  c += vec2(nd * 2.0 - 0.5, 2.5);
  float di = floor(c.x / 4.0), cx = floor(c.x - di * 4.0);
  if (di >= 0.0 && di < nd && cx < 3.0 && c.y >= 0.0 && c.y < 5.0) {
    int bits = di > 0.5 ? 31599 : k < 0.5 || k == 3.0 ? 11415 : k == 2.0 ? 29671 : 31183;
    if (((bits >> int(floor(c.y) * 3.0 + 2.0 - cx)) & 1) == 1) a = 0.95;
  }
  vec3 col = mix(paper, ink * 1.2 + 0.006, clamp(a, 0.0, 1.0));
  vec2 g = floor((p - vec2(2.0, 18.2)) / vec2(0.8, 0.72));
  if (back < 0.5 && g.x >= 0.0 && g.x < 45.0 && g.y >= 0.0 && g.y < 5.0)
    col = mix(col, vec3(0.42, 0.03, 0.03), mix(0.4, step(mod(g.x, 4.0), 2.5) * step(0.42, fract(sin(dot(g, vec2(12.9898, 78.233)) + wear * 3.1 + k) * 43758.5453)), fine));
  col = mix(col, vec3(0.62, 0.7, 0.64), 0.6 * UPTO(0.7, abs(p.x - 17.0 * (1.0 - 2.0 * back))));
  float dirt = grainNoise(vec3(p * 0.09, wear * 5.3)), used = 0.35 + 0.09 * wear;
  col *= 1.0 - used * (0.34 * dirt + 0.3 * (1.0 - smoothstep(0.0, 9.0, rim + 5.0 * dirt)));
  return mix(col, paper * 0.9, used * 0.4 * UPTO(0.3, min(abs(abs(abs(p.x + 1.5) - 19.5) - 19.5), abs(p.y - 0.8))));
}`;
