// GL CORE · A COCKPIT'S MATERIALS, AS GLSL (docs/proposals/cockpit-materials.md): the layers cabin-families.js paints,
// read in the cab's own frame in metres and bent into the normal the cabin is lit by. For the cabin half of
// gl/solids.js, which has the varyings and uniforms this reads (vLocal, vRP, vED, vTex, uKey, uUp, uOutK, uSunC...).
//
//   cabMaterial(n, base, gloss)  the normal to light by; base comes back coloured, gloss as painted (0.5 the plain)
//   cabKnee(f)                   the room's light on a surface, bent over so it never passes about 1.1
//   cabTop(c)                    the last guard on white
//   cabGloss(lit, ...)           what the surface reflects, and the bloom of a pile
//
// ⚠ NO TANGENTS ARE SENT. The relief comes back as a slope in the material's frame (vRP, the part at rest), its change
// across a pixel is that slope against vRP's derivatives, and the normal is bent by it (Mikkelsen, "Bump Mapping
// Unparametrized Surfaces on the GPU"). So one path serves a flat panel, a rounded rim and a wheel turned a half turn.
// ⚠ EVERY DERIVATIVE IS TAKEN IN main, OUTSIDE ANY BRANCH (cdPx and the rest), and the layers are read with textureGrad: a
// derivative taken inside a branch some of the quad skipped is undefined, and picks a wrong mip along every edge.
// ⚠ TWO TAP SITES IN ONE LOOP. Direct3D pastes a function in at each call (scripts/gl/shader-inline.mjs).
import { CABIN_FAMILIES, CABIN_MATS, CABIN_KINDS, WEAR_LAYER, WEAR_METRES } from '../detail/cabin-families.js';
import { TEX_KINDS } from '../../../../../../shared/interior-kit.js';

// CABIN_MATS as the shader's three rows a kind. Rebuilt when a number in it changes, so a page can tune it live.
let table = null, spelt = '';
export function cabinMatTable() {
  const now = table && !globalThis.__cabinMatsLive ? spelt : JSON.stringify(CABIN_MATS);
  if (table && now === spelt) return table;
  spelt = now;
  const a = new Float32Array(CABIN_KINDS * 4), b = new Float32Array(CABIN_KINDS * 4), c = new Float32Array(CABIN_KINDS * 4);
  for (let k = 0; k < CABIN_KINDS; k++) {
    const M = CABIN_MATS[TEX_KINDS[k]] || null;
    if (!M) { a.set([-1, 1, 1, 0], k * 4); b.set([0.6, 0.3, 0, 0], k * 4); continue; }
    a.set([CABIN_FAMILIES.indexOf(M.layer || TEX_KINDS[k]), 1 / M.m[0], 1 / M.m[1], M.bump], k * 4);
    b.set([M.rough, M.spec, M.fuzz, M.wear], k * 4);
    c.set([M.seam || 0, M.edge || 0, 0, 0], k * 4);
  }
  return (table = { a, b, c });
}

export const CABIN_MAT_GLSL = `
uniform float uCMat;              // 0 off, 1 the phone's one tap, 2 all of it
uniform highp sampler2DArray uCDet;
uniform vec4 uCMa[${CABIN_KINDS}];   // layer (below 0 none), repeats a metre along the grain and across it, relief
uniform vec4 uCMb[${CABIN_KINDS}];   // rough, spec, fuzz, wear
uniform vec4 uCMc[${CABIN_KINDS}];   // seam, edge wear
vec3 cdPx, cdPy, cdMx, cdMy; vec4 cdEx, cdEy; float cdMul;
vec3 cabMaterial(vec3 n, inout vec3 base, out float gloss) {
  vec4 A = uCMa[vTex], B = uCMb[vTex], C = uCMc[vTex];
  gloss = 0.5;
  if (A.x < 0.0) return n;
  bool full = uCMat > 1.5;
  // Laid on from the three sides and blended where a surface turns from one to the next, so a curved roof or a rim has
  // no seam. Most faces take one side: the weights are sharpened and a side under a twentieth isn't read.
  vec3 mn = cross(cdMx, cdMy);
  vec3 w = pow(abs(mn) / max(max(abs(mn.x), max(abs(mn.y), abs(mn.z))), 1e-20), vec3(9.0));
  if (!full) w = mn.x * mn.x > max(mn.y * mn.y, mn.z * mn.z) ? vec3(1, 0, 0) : mn.y * mn.y > mn.z * mn.z ? vec3(0, 1, 0) : vec3(0, 0, 1);
  w = max(w / (w.x + w.y + w.z) - 0.05, 0.0);
  w /= w.x + w.y + w.z;
  vec3 g = vec3(0.0);
  float mul = 0.0, gl0 = 0.0;
  for (int i = 0; i < 3; i++) {
    if (w[i] <= 0.0) continue;
    // u runs along the grain: along the cab on a side wall, across it on a dash and a roof
    vec2 p = i == 0 ? vRP.yz : i == 1 ? vRP.xz : vRP.xy;
    vec2 px = i == 0 ? cdMx.yz : i == 1 ? cdMx.xz : cdMx.xy, py = i == 0 ? cdMy.yz : i == 1 ? cdMy.xz : cdMy.xy;
    vec4 t = textureGrad(uCDet, vec3(p * A.yz, A.x), px * A.yz, py * A.yz);
    vec2 s = (t.gb * 2.0 - 1.0) * A.w;
    float m = t.r * 2.0, q = t.a;
    if (full && B.w > 0.0) {
      const float R = ${(1 / WEAR_METRES).toFixed(4)};
      vec4 e = textureGrad(uCDet, vec3(p * R + 0.37, ${WEAR_LAYER}.0), px * R, py * R);
      s += (e.gb * 2.0 - 1.0) * B.w;
      m *= mix(1.0, e.r * 2.0, B.w);
      q += (e.a - 0.5) * B.w;
    }
    s *= -w[i];                                  // the normal leans away from the way up, so the slope is its negative
    g += i == 0 ? vec3(0.0, s) : i == 1 ? vec3(s.x, 0.0, s.y) : vec3(s, 0.0);
    mul += m * w[i]; gl0 += q * w[i];
  }
  vec2 dh = vec2(dot(g, cdMx), dot(g, cdMy));    // how far the surface rises across this pixel, each way
  // ── THE EDGES OF A BOX: rounded, worn bright, and stitched where it's trimmed ──
  vec4 E = vED;
  float d = min(min(E.x, E.y), min(E.z, E.w));
  if (d < 0.05 && full) {
    bool ax = min(E.x, E.y) < min(E.z, E.w);
    bool lo = ax ? E.x < E.y : E.z < E.w;
    vec2 dd = ax ? (lo ? vec2(cdEx.x, cdEy.x) : vec2(cdEx.y, cdEy.y)) : (lo ? vec2(cdEx.z, cdEy.z) : vec2(cdEx.w, cdEy.w));
    vec2 da = ax ? vec2(cdEx.z, cdEy.z) : vec2(cdEx.x, cdEy.x);
    float along = ax ? E.z : E.x, small = min(E.x + E.y, E.z + E.w), px = max(length(vec2(length(cdPx), length(cdPy))) * 0.7071, 1e-6);
    float r = min(C.x > 0.5 ? 0.006 : 0.0028, small * 0.2);
    float t = clamp(1.0 - d / max(r, 1e-5), 0.0, 1.0), k = clamp(r / px, 0.0, 1.0);
    dh += dd * t * k;                            // up away from the edge: the corner turns over
    mul *= 1.0 + C.y * 0.9 * t * k * smoothstep(0.1, 0.75, gl0);
    gl0 += C.y * 0.25 * t * k;
    if (C.x > 0.5 && small > 0.07) {
      // the seam 9 mm in: a groove with the thread standing in it, 5 mm on and 2 off
      float x = (d - 0.009) / 0.0014, f = clamp(1.7 - px / 0.0016, 0.0, 1.0), gr = exp(-x * x);
      float st = smoothstep(0.12, 0.2, abs(fract(along / 0.007) - 0.5) * -1.0 + 0.5) , th = st * smoothstep(1.0, 0.5, abs(x));
      dh += dd * (x * gr * 1.1) * f;
      mul *= mix(1.0, mix(1.0 - 0.5 * gr, 1.75, th), f);
      base = mix(base, base + 0.05, th * f);
      gl0 = mix(gl0, 0.35, gr * f);
    }
  }
  base *= mul; cdMul = mul;
  gloss = clamp(gl0, 0.0, 1.0);
  // the normal, bent by that rise
  vec3 r1 = cross(cdPy, n), r2 = cross(n, cdPx);
  float det = dot(cdPx, r1);
  return normalize(max(abs(det), 1e-12) * n - sign(det) * (dh.x * r1 + dh.y * r2));
}
// The room's light as a surface takes it: straight up to 0.7, then over a knee that levels off at 1.1. What was here ran a
// bright face on toward the sky's own colour, which is why a hide, a carpet and a walnut top all went white in the sun.
float cabKnee(float f) { return f < 0.7 ? f : 0.7 + 0.4 * (1.0 - exp(-(f - 0.7) / 0.4)); }
// Past 0.66 the brightest channel is eased toward 0.93 and the others keep their share of it, so a sunlit tan is a bright
// tan and polished metal keeps its grain.
vec3 cabTop(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  return m > 0.66 ? c * ((0.66 + 0.27 * (1.0 - exp(-(m - 0.66) / 0.6))) / m) : c;
}
vec3 cabGloss(vec3 lit, vec3 base, vec3 n, vec3 vv, float gloss, vec4 MB, float sunVis, float day) {
  float rough = clamp(MB.x + (0.5 - gloss) * 0.7, 0.08, 1.0), nv = clamp(abs(dot(n, vv)), 0.0, 1.0);
  // a pile or a nap: bright where you look along it
  lit += base * MB.z * pow(1.0 - nv, 3.0) * (0.25 + 0.75 * day) * uAmb * 2.0;
  // the window, as a soft light ahead and above, and the sun through it where it lands
  float pw = exp2(9.5 * (1.0 - rough)), sp = MB.y * (0.03 + 0.4 * (1.0 - rough) * (1.0 - rough));
  float fr = pow(1.0 - nv, 5.0);
  vec3 hw = normalize(vv + normalize(vec3(0.10, 0.62, 0.10) + 0.68 * uUp));
  vec3 rr = reflect(-vv, n);
  float win = smoothstep(-0.1 - 0.5 * rough, 0.15 + 0.6 * rough, rr.y) * smoothstep(-0.35 - 0.4 * rough, 0.1 + 0.4 * rough, rr.z);
  vec3 add = uKey * (sp * pow(max(0.0, dot(n, hw)), pw) * 0.9 + MB.y * win * (0.035 + 0.5 * fr) * (1.0 - rough)) * uOutK;
  if (uSunCOn > 0.5) add += vec3(1.0, 0.95, 0.86) * sp * 1.6 * pow(max(0.0, dot(n, normalize(vv + uSunC))), pw) * sunVis * uSunCK;
  lit += add * (1.0 - vCA.y);
  return cabTop(lit);
}
`;
