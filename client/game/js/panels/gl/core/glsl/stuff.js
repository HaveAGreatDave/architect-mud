// GL CORE · WHAT THE SLUM'S CLUTTER IS MADE OF, AS GLSL (glass/slum-kit.js; docs/reference/glass-notes.md "The slum's clutter").
//
// A crate's boards, a drum's rust and a blanket's weave, off the walls' own detail layers (gl/core/detail/families.js) and
// the world's noise. A face says what it is in its local point (STUFF in slum-kit.js): z is the material and which piece,
// x and y where the corner is on that piece in metres, with the grain along y. The street kit's own surfaces stop short of
// STUFF.BASE, so one z can't be read as both.
//
// Everything that stands in the mud is muddy at the foot, whatever it's made of.
//
// ⚠ textureGrad, off derivatives taken at the top of main: this runs inside a branch the whole quad may not take.
// ⚠ ONE CALL SITE, one tap.
import { DETAIL_FAMILIES, DETAIL_METRES } from '../detail/families.js';
import { TILE_M } from '../../../../../../shared/world-scale.js';

// a layer of the detail array, how many times it repeats in a metre, and how deep its relief is cut
const row = (f, bend, per = 1) => 'vec3(' + DETAIL_FAMILIES.indexOf(f).toFixed(1) + ', ' + (per / DETAIL_METRES[f]).toFixed(3) + ', ' + bend.toFixed(2) + ')';

// L the face's local point, w the point in the world's tiles, h its height in tiles, tx and ty the point's screen
// derivatives, lx and ly L's, K the strength. Bends 'n', colours 'c', and hands back in 'g': x how much of a metal's
// mirror is left, the rest nothing. Needs vnoise(vec2) and 'uniform highp sampler2DArray uDet' above it.
export const STUFF_GLSL = `
void stuffSurface(vec3 L, vec2 w, float h, vec3 tx, vec3 ty, vec2 lx, vec2 ly, float K, inout vec3 c, inout vec3 n, out vec3 g) {
  float kd = floor((L.z - 4000.0) / 100.0 + 0.005), id = floor(mod(L.z, 100.0) + 0.5);
  vec3 f = kd < 0.5 ? ${row('timber', 0.9, 1.3)} : kd < 1.5 ? ${row('plate', 0.9, 1.2)} : kd < 2.5 ? ${row('metal', 0.7)} : kd < 3.5 ? ${row('render', 0.8, 2.2)}
    : kd < 4.5 ? ${row('render', 0.18, 0.7)} : kd < 5.5 ? ${row('render', 0.35, 1.2)} : kd < 6.5 ? ${row('concrete', 0.8, 1.4)} : ${row('render', 0.2)};
  vec2 off = vec2(0.618, 0.382) * id, p = L.xy + off * 3.7;
  vec4 d = textureGrad(uDet, vec3(L.xy * f.y + off, f.x), lx * f.y, ly * f.y);
  float m = d.r * 2.0, own = fract(id * 0.7549) - 0.5, broad = vnoise(p * 5.0), px = max(length(lx), length(ly));
  float fine = 1.0 - smoothstep(0.004, 0.020, px);   // what's under a pixel is left out rather than shimmering
  vec2 bend = d.gb * 2.0 - 1.0;
  vec3 a = c * (1.0 + (m - 1.0) * 1.35) * (1.0 + 0.14 * own);
  float mir = 0.0;
  if (kd < 0.5) {
    // a board: gone grey where the weather gets at it, the grain drawn long, dark at the sawn ends
    float grain = vnoise(vec2(p.x * 95.0, p.y * 5.0)) - 0.5, grey = smoothstep(0.35, 0.80, broad);
    a = mix(a, vec3(dot(a, vec3(0.333))) * vec3(1.04, 1.02, 0.98), 0.45 * grey) * (1.0 + 0.40 * grain * fine);
  } else if (kd < 2.5) {
    // steel: rust in blooms, running down from the seams; on paint it comes through where it's chipped
    float bloom = broad * 0.62 + vnoise(p * vec2(23.0, 9.0)) * 0.38, lim = kd < 1.5 ? 0.30 : 0.60;
    float rust = smoothstep(lim, lim + 0.10, bloom), rim = smoothstep(lim - 0.07, lim, bloom) - rust;
    vec3 rc = mix(vec3(0.33, 0.17, 0.09), vec3(0.50, 0.27, 0.13), vnoise(p * 41.0)) * m;
    a = mix(a, rc, (kd < 1.5 ? 0.55 : 0.86) * rust);
    a *= 1.0 - 0.45 * rim * (kd < 1.5 ? 0.3 : 1.0);
    mir = (kd < 1.5 ? 0.12 : 0.34) * (1.0 - rust);
  } else if (kd < 3.5) {
    // cloth: creased, worn thin on the folds, stained
    float fold = 1.0 - abs(vnoise(p * vec2(3.2, 6.5)) * 2.0 - 1.0);
    a *= (0.90 + 0.22 * vnoise(p * vec2(9.0, 4.0))) * (1.0 - 0.13 * smoothstep(0.90, 1.0, fold)) * (1.0 - 0.20 * smoothstep(0.62, 0.80, broad));
    a *= 1.0 + 0.10 * fine * (step(0.5, fract(p.x * 14.0)) - 0.5);
  } else if (kd < 4.5 || kd > 8.5) {
    // a tyre: dusty, and on the tread two grooves round it and blocks cut across (L.x runs round, L.y across)
    a = mix(a * 0.9, vec3(0.30, 0.27, 0.23), 0.30 * smoothstep(0.40, 0.75, broad));
    if (kd > 8.5) {
      float y = fract(L.y * 32.0), side = step(0.5, fract(L.y * 16.0));
      float cut = max(1.0 - smoothstep(0.06, 0.14, abs(y - 0.5)), 1.0 - smoothstep(0.10, 0.18, abs(fract(L.x * 26.0 + side * 0.5 + y * 0.35) - 0.5)));
      a *= 1.0 - 0.55 * cut * fine;
    }
  } else if (kd < 5.5) {
    // cardboard: the flutes, and a tide mark where it's been wet
    a *= 1.0 + 0.10 * fine * sin(L.x * 900.0);
    a *= 1.0 - 0.34 * smoothstep(0.56, 0.62, broad);
  } else if (kd > 6.5 && kd < 7.5) {
    // plastic: bleached by the sun, scuffed, and grubby
    a = mix(a * 0.90, vec3(dot(a, vec3(0.333))) * 1.10, 0.38 * smoothstep(0.35, 0.8, broad));
    a = mix(a, vec3(0.24, 0.21, 0.17), 0.42 * smoothstep(0.52, 0.80, vnoise(p * vec2(17.0, 6.0) + 9.0)));
  }
  // the mud: solid at the foot, spattered above it, and dust on whatever faces up
  float up = h * ${TILE_M.toFixed(3)}, spat = vnoise(w * 97.0 + p * 3.0);
  float foot = (1.0 - smoothstep(0.02, 0.15 + 0.22 * spat, up)) * (kd > 7.5 && kd < 8.5 ? 0.35 : 0.72), dust = smoothstep(0.75, 0.95, abs(n.z)) * smoothstep(0.35, 0.75, spat) * (kd > 7.5 && kd < 8.5 ? 0.0 : 0.30);
  a = mix(a, vec3(0.300, 0.255, 0.208) * (0.75 + 0.35 * m * 0.7), max(foot, dust));
  mir *= 1.0 - max(foot, dust);
  // the relief, in the face's own plane: which way x and y of its local point run across the screen
  vec3 q1 = cross(ty, n), q2 = cross(n, tx), T = q1 * lx.x + q2 * ly.x, B = q1 * lx.y + q2 * ly.y;
  float s = max(dot(T, T), dot(B, B));
  if (s > 0.0) n = normalize(n + (T * bend.x + B * bend.y) * inversesqrt(s) * f.z * K * (1.0 - 0.7 * foot));
  c = mix(c, a, K);
  g = vec3(mix(1.0, mir, K), 0.0, 0.0);
}
`;
