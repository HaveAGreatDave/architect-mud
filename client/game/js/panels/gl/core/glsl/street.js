// GL CORE · THE STREET KIT'S SURFACES, AS GLSL (RENDER_TUNE.kitTex; docs/reference/glass-notes.md "The street kit up close").
//
// The kit's lane and walkway panels were one flat colour each. Here they take the walls' own detail layers
// (gl/core/detail/families.js): broken stone in tar for the lane, brushed steel, pitted plate or cast concrete for a
// panel. What's too big for a layer that repeats every metre comes off the world instead: the two bands the tyres have
// polished, oil down the middle, dust in the gutters, scuffs, and dirt worked into the joints.
//
// The kit says what a face is in its local point (glass/street-kit.js SURF): z is the kind, x and y where the corner is
// on its own piece. Nothing else on the marks' codes has a z that high, so a face without one is left alone.
//
// ⚠ EVERY REPEAT IS A WHOLE NUMBER A TILE, laid on the map window's own point, so the stones stay put when the window
// recentres and the numbers stay small enough for a float. Only the broad noise reads the world's.
// ⚠ textureGrad, off derivatives taken at the top of main: this runs inside a branch the whole quad may not take.
// ⚠ ONE CALL SITE. It's two taps and a noise; called twice, Direct3D inlines it twice.
import { DETAIL_FAMILIES, detailRepeats } from '../detail/families.js';
import { TILE_M } from '../../../../../../shared/world-scale.js';

const layer = (f) => DETAIL_FAMILIES.indexOf(f).toFixed(1), rep = (f) => detailRepeats(f, TILE_M).toFixed(1);
const lay = (f) => 'vec2(' + layer(f) + ', ' + rep(f) + ')';

// L the face's local point, p the point in the window's tiles, w the same in the world's, dx and dy p's screen
// derivatives, K the strength. Bends 'n', colours 'c', and hands back in 'g': x how much of a metal's mirror is left,
// y how much of the sky a lane shows at a low angle, z how far a stone stands up to catch the sun.
// Needs vnoise(vec2) and 'uniform highp sampler2DArray uDet' above it.
export const STREET_GLSL = `
void streetSurface(vec3 L, vec2 p, vec2 w, vec2 dx, vec2 dy, float K, inout vec3 c, inout vec3 n, out vec3 g) {
  bool lane = L.z < 1999.0;
  float cls = 0.0, id = 0.0;
  vec2 f = ${lay('asphalt')}, q = p, qx = dx, qy = dy;
  if (!lane) {
    cls = floor(mod(L.z, 1000.0) / 100.0 + 0.005); id = floor(mod(L.z, 100.0) + 0.5);
    f = cls < 0.5 ? ${lay('metal')} : cls < 1.5 ? ${lay('plate')} : ${lay('concrete')};
    // every other sheet laid the other way, and each cut from its own part of the roll
    if (mod(id, 2.0) > 0.5) { q = q.yx; qx = qx.yx; qy = qy.yx; }
  }
  vec4 d = textureGrad(uDet, vec3(q * f.y + vec2(0.618, 0.382) * id, f.x), qx * f.y, qy * f.y);
  // the broad mottle: the stone layer blown up to six metres, and the world's own noise under it to hide the repeat
  float S = clamp(0.5 + (textureGrad(uDet, vec3(p * 3.0, ${layer('stone')}), dx * 3.0, dy * 3.0).r * 2.0 - 1.0) * 3.2 + (vnoise(w * 1.7) - 0.5) * 0.5, 0.0, 1.0);
  float m = d.r * 2.0;
  vec2 bend = d.gb * 2.0 - 1.0;
  if (mod(id, 2.0) > 0.5) bend = bend.yx;
  vec3 a = c;
  float joint = 0.0;
  g = vec3(1.0, 0.0, 0.0);
  if (lane) {
    // L.x is metres from the junction's box, where every band stops: nobody drives one line across it
    float off = abs(L.y), run = smoothstep(0.2, 2.6, L.x), t = (off - 0.86) / 0.30;
    float track = exp(-t * t) * run, oil = (1.0 - smoothstep(0.08, 0.50, off)) * smoothstep(0.52, 0.80, S) * run;
    float dust = smoothstep(1.20, 1.85, off) * run * (0.35 + 0.65 * S);
    a = c * 0.55 + vec3(0.062, 0.063, 0.066) * m * (0.55 + 0.90 * S);
    a *= (1.0 + 0.55 * track) * (1.0 - 0.62 * oil);
    a = mix(a, vec3(0.150, 0.138, 0.120) * (0.55 + 0.45 * m), 0.62 * dust);
    bend *= 0.85 - 0.45 * track;
    g.y = 0.10 + 0.10 * track + 0.10 * oil;
    g.z = clamp(d.a * 1.6 - 0.6, 0.0, 1.0) * (1.0 - 0.7 * oil);
  } else {
    // how near the joint, in metres; a walkway drawn without its panels takes what they come to on average
    vec2 e = min(L.xy, 1.0 - L.xy) * vec2(1.4, 2.0);
    float dirt = L.z > 2999.0 ? 0.20 : 1.0 - smoothstep(0.0, 0.05 + 0.30 * S, min(e.x, e.y));
    float scuff = smoothstep(0.42, 0.88, S), own = fract(id * 0.7549) - 0.5;
    if (cls < 0.5) {
      a *= (1.0 + (m - 1.0) * 1.7) * (1.0 + 0.10 * own) * (1.0 - 0.12 * scuff);
      bend = bend * 0.45 + (vec2(fract(id * 0.569), fract(id * 0.321)) - 0.5) * 0.05;   // no two lie dead flat
      g.x = (1.0 - 0.55 * scuff) * (1.0 + 0.4 * own);
    } else if (cls < 1.5) {
      float rust = smoothstep(0.56, 0.36, d.a) * smoothstep(0.30, 0.75, S);
      a *= (1.0 + (m - 1.0) * 1.4) * (1.0 + 0.12 * own) * (1.0 - 0.18 * scuff);
      a = mix(a, vec3(0.34, 0.21, 0.13) * m, 0.55 * rust);
      bend *= 0.8;
      g.x = (0.55 - 0.35 * scuff) * (1.0 - rust);
    } else {
      a *= (1.0 + (m - 1.0) * 1.3) * (1.0 + 0.10 * own) * (0.86 + 0.24 * S);
      bend *= 0.55;   // cast smooth: at full depth it read as stucco
    }
    a = mix(a, a * vec3(0.56, 0.53, 0.49), 0.75 * dirt);
    g.x *= 1.0 - 0.8 * dirt;
    joint = dirt;
  }
  // Mud carried in off the end of the paving (SURF.MUD in glass/street-kit.js): solid at the edge, then blotches down the
  // wheel tracks, in the joints and the low spots of the stone, then none.
  float mud = lane ? (L.z - 1000.0) / 900.0 : fract(L.z) / 0.4;
  if (mud > 0.004 && mud < 1.05) {
    float in_ = lane ? exp(-pow((abs(L.y) - 0.86) / 0.42, 2.0)) : joint;
    float lie = mud * 1.12 - 0.10 + (S - 0.5) * 0.50 + (vnoise(w * 23.0) - 0.5) * 0.44 + (0.30 * in_ - 0.10) * min(1.0, mud * 4.0) - (m - 1.0) * 0.16;
    float mk = smoothstep(0.44, 0.58, lie), film = smoothstep(0.06, 0.50, lie) * 0.45;
    vec3 soil = vec3(0.353, 0.302, 0.251) * (0.62 + 0.42 * S) * (0.80 + 0.20 * m);
    a = mix(a, a * vec3(0.80, 0.70, 0.58) + soil * 0.12, film);
    a = mix(a, soil * (0.80 + 0.20 * smoothstep(0.58, 0.74, lie)), mk);   // darker at its rim, where it's thin and wet
    bend *= 1.0 - 0.6 * mk;
    g *= 1.0 - max(mk, film);
  }
  c = mix(c, a, K);
  n = normalize(vec3(n.xy + bend * K, n.z));
  g = vec3(mix(1.0, g.x, K), g.yz * K);
}
`;
