// THE PIPE'S SHADERS (panels/pipe-slide.js draws the ride with them; pipe-fluid.js moves the goo and the particles).
//
//   PIPE_FS[0]   the pipe: the steel, its windows and their light, the goo as a marched surface, a slug from inside
//   PIPE_FS[1]   the vat: the last of the pipe, the drop into the vat's air, its surface marched, and under it
//   BIT_VS/FS    everything loose: drops, the bubbles on the goo, the bubbles in it, specks. Billboards, over the top
//   FB_FS        a few lines of the same pipe, for as long as the others are compiling
//
// WHAT KEEPS THEM CHEAP, to compile and to draw (measured 2026-12-17, Direct3D, RTX 2070 Super):
//   - noise is one fetch of gl/core/valuenoise.js's texture, never an inlined hash
//   - bubbles and drops are particles; each was once a sphere tested at every pixel, up to 40 of them
//   - the goo's march starts where the ray enters the slab its waves can reach (uAmp), not at your eye
//   - your body's depth is a plane under your eye; it was once a march through a dozen capsules
//
// THE LIGHT. The windows are the only lamps in the pipe: one small porthole every WIN metres, high on one side or the
// other, each throwing a beam (beamOf) down across the tube. Everything reads that one beam: the shaft in the air, the
// patch on the steel or the goo where it lands, the light under the goo's skin, the patch that crosses your body, and the
// drops and bubbles that pass through it. The goo gives off a little of its own, or the pipe between windows is black.
import { VNOISE_N } from './gl/core/valuenoise.js';

export const R_PIPE = 0.9;          // the bore's radius, m
export const WIN = 2.6;             // a window every so many metres
export const C_LEV = 0.6;           // how far under the pipe's axis the goo's surface lies at rest
export const WAVE_N = 128, WAVE_DZ = 0.16;   // the wave texture: cells along the pipe (a power of two), and each one's length
export const JUNC = 5.5;            // a junction in the last fall, every so many metres

const VS = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p; gl_Position = vec4(p, 0., 1.); }`;
export const PIPE_VS = VS;

const num = (x) => (Number.isInteger(x) ? x + '.' : String(x));
// shared by the full-screen shaders and the particles' vertex shader
const COMMON = /* glsl */ `
const float R = ${num(R_PIPE)}, PI = 3.14159265, WIN = ${num(WIN)}, RIB = 0.32;
const vec3 vatG = vec3(0.25, 1.0, 0.38);
float h1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
// the window k's place round the tube: high on one side or the other
float winAng(float k){ return PI * 0.5 + (h1(k) - 0.5) * 1.9; }
// its light: mostly pale daylight, now and then warmer
vec3 winTint(float k){ return mix(vec3(0.82, 0.93, 1.0), vec3(1.0, 0.91, 0.74), smoothstep(0.55, 0.9, h1(k * 3.1 + 2.))); }
// its beam: in at wp, along sd. It leans on down the pipe, and stays inside its own WIN metres, so a point only ever
// has one window to ask about.
void beamOf(float k, out vec3 wp, out vec3 sd){
  float a = winAng(k), b = a + PI + (h1(k + 7.3) - 0.5) * 0.7, z = (k + 0.5) * WIN - uS;
  wp = vec3(cos(a) * R, sin(a) * R, z - 0.4);
  sd = normalize(vec3(cos(b) * R, sin(b) * R, z + 0.4) - wp);
}
// a point against its window's beam: x how far into the beam (1 its middle, 0 out of it), y its wider glow
vec2 beamAt(vec3 p, out float k){
  k = floor((p.z + uS) / WIN);
  vec3 wp, sd; beamOf(k, wp, sd);
  vec3 q = p - wp; float u = dot(q, sd), d2 = dot(q, q) - u * u, r = 0.12 + 0.05 * u;
  float x = d2 / (r * r);
  return vec2(exp(-x * x), exp(-d2 * 5.));
}
`;

const FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform vec2 uRes, uTiltCS; uniform mat3 uM; uniform vec3 uRo;
uniform float uT, uS, uFade, uSpeed, uFoc, uFigOn, uWrap, uVat, uSplat, uOut, uFlash, uSurf, uSlosh, uHeap, uRoll, uAmp;
uniform float uImp, uZs, uFlow, uRush, uJunc, uRushZ, uRushH, uFeetT;
uniform sampler2D uFig;       // your figure (pipe-body.js) on the key colour
uniform sampler2D uWave;      // the goo's waves along the pipe (pipe-fluid.js): lean, level, crown, churn
uniform highp sampler2D uVNoise;
${COMMON}
float n2(vec2 q){ vec2 i = floor(q), f = q - i; f = f * f * (3. - 2. * f); return textureLod(uVNoise, (i + f + 0.5) / ${num(VNOISE_N)}, 0.).r; }
float angd(float a, float b){ return abs(mod(a - b + PI, 2. * PI) - PI); }
// how far along the ray the tube's wall is, from inside it
float wallT(vec3 ro, vec3 rd){ float a = dot(rd.xy, rd.xy), b = dot(ro.xy, rd.xy), c = dot(ro.xy, ro.xy) - R * R; return (-b + sqrt(max(b * b - a * c, 0.))) / max(a, 1e-4); }
// a point on the wall against its window: how far it is from the glass, along the steel
float winD(vec3 p, out float k){
  k = floor((p.z + uS) / WIN);
  return length(vec2(angd(atan(p.y, p.x), winAng(k)) * R, p.z + uS - (k + 0.5) * WIN + 0.4));
}

#if STAGE == 0
// ── THE GOO IN THE PIPE, ONE BODY IN 3-D. Its free surface lies across the tube at gooLev along 'dn' (the way down
// across the tube), so gooF > 0 is inside it. The waves are pipe-fluid.js's, a row of cells along the pipe that slosh
// on their own: how far the surface leans there, its level, how far it's up both walls at once, and how churned it is.
// A slug is a hump in it running down the pipe faster than you: a steep front, a long tail, a crest over your head.
vec2 dn0, tg0;
float hump(float z){ float d = z - uRushZ; return uRushH * (d > 0. ? exp(-d * d * 2.4) : exp(-d * d * 0.16)); }
// three cells blended as a quadratic spline, so the surface has no crease where two cells meet (a filtered fetch has one,
// and the windows' reflections broke up along them)
vec4 waveAt(float z){
  float x = (z + uS) / ${num(WAVE_DZ)}, c = floor(x), f = x - c - 0.5; int j = int(c);
  vec4 a = texelFetch(uWave, ivec2((j - 1) & ${WAVE_N - 1}, 0), 0), b = texelFetch(uWave, ivec2(j & ${WAVE_N - 1}, 0), 0), d = texelFetch(uWave, ivec2((j + 1) & ${WAVE_N - 1}, 0), 0);
  return a * 0.5 * (0.5 - f) * (0.5 - f) + b * (0.75 - f * f) + d * 0.5 * (0.5 + f) * (0.5 + f);
}
float gooF(vec3 p){
  vec4 W = waveAt(p.z);
  float k = inversesqrt(1. + W.x * W.x), d0 = dot(p.xy, dn0), a0 = dot(p.xy, tg0), h = hump(p.z);
  float dep = (d0 + a0 * W.x) * k, ax = (a0 - d0 * W.x) * k;
  // short chop on top, running with the flow and livelier where it's churned
  float chop = (0.006 + 0.022 * W.w) * (sin(p.z * 5.1 - uT * 6.3 + ax * 3.4) + 0.7 * sin(ax * 8.3 + p.z * 3.2 + uT * 4.6) + 0.5 * sin(p.z * 9.7 - ax * 6.1 - uT * 8.9));
  float lump = h * 0.09 * (sin(ax * 5. - uT * 4. + p.z * 2.) + sin(p.z * 3.7 + ax * 3. - uT * 5.2));   // a slug's own lumpy back
  return dep - (${num(C_LEV)} - h - uHeap * clamp(p.z, -1.5, 3.) - W.y - W.z * (ax * ax * 2.4 - 0.25) - chop - lump);
}
vec3 gooGrad(vec3 p){ const vec2 e = vec2(1., -1.); const float s = 0.012;
  return normalize(e.xyy * gooF(p + e.xyy * s) + e.yyx * gooF(p + e.yyx * s) + e.yxy * gooF(p + e.yxy * s) + e.xxx * gooF(p + e.xxx * s) + 1e-6); }
// where a ray first crosses the surface before tmax, or -1; s0 is -1 when it starts in the goo
float gooHit(vec3 ro, vec3 rd, float tmax, float s0){
  float tt = 0.02, g0 = dot(ro.xy, dn0), gd = dot(rd.xy, dn0);
  if (s0 > 0.) {   // from the air: straight to the highest the waves reach
    float top = ${num(C_LEV)} - uAmp - uRushH * 1.2;
    if (g0 < top) { if (gd < 1e-4) return -1.; tt = max(tt, (top - g0) / gd); }
  }
  float tp = tt, gp = -1.;
  for (int i = 0; i < 30; i++) {
    tt = min(tt, tmax);   // (the last look is at the wall itself, or the goo's edge on it comes out in teeth)
    float g = gooF(ro + rd * tt) * s0;
    if (g > 0.) {
      float a = tp, b = tt, ga = min(gp, -1e-4), gb = g;
      for (int k = 0; k < 3; k++) { float m = mix(a, b, clamp(ga / (ga - gb), 0.1, 0.9)), gm = gooF(ro + rd * m) * s0; if (gm > 0.) { b = m; gb = gm; } else { a = m; ga = gm; } }
      return mix(a, b, clamp(ga / (ga - gb), 0., 1.));
    }
    if (tt >= tmax) break;
    tp = tt; gp = g; tt += clamp(-g * 0.8, 0.015 + 0.035 * tt, 0.5);
  }
  return -1.;
}
#endif

// ── THE STEEL: corrugated, worn, dark, and lit by what's near it: the patch its window's beam lands in, the glow off
// that, and the goo. In the last fall it turns to lit glass, with rings of light and the other vats' feeds joining.
vec3 tube(vec3 ro, vec3 dir, float t){
  vec3 hp = ro + dir * t;
  float zw = hp.z + uS, ang = atan(hp.y, hp.x), ph = zw * 2. * PI / RIB;
  float foot = t * t / (R * uFoc * uRes.y * 0.5) * 2. * PI / RIB, aa = exp(-foot * foot * 0.35);   // the ribs let go before they alias
  float rib = sin(ph) * aa, ribN = cos(ph) * aa;
  float grime = n2(vec2(ang * 3., zw * 1.3)) * 0.6 + n2(vec2(ang * 11., zw * 6.)) * 0.4;
  vec3 steel = mix(vec3(0.15, 0.16, 0.16), vec3(0.4, 0.43, 0.41), grime) * (0.6 + 0.4 * rib);
  vec2 dn = vec2(-sin(uRoll + uSlosh), -cos(uRoll + uSlosh));
  float fc = atan(dn.y, dn.x), da = angd(ang, fc);
  float fw = max(acos(${num(C_LEV / R_PIPE)}), mix(0.6, PI + 0.1, uWrap)) + uSplat * 0.2;   // the film it leaves on the walls, half its width
  vec3 col = steel * (vec3(0.065, 0.08, 0.076) + vatG * 0.16 * exp(-max(da - fw, 0.) * 1.9));
#if STAGE == 0
  float on = 1. - smoothstep(0., 0.4, uVat);
  float k; vec2 bm = beamAt(hp, k); vec3 L = winTint(k) * on;
  float near = exp(-abs(zw - (k + 0.5) * WIN) * 1.5);
  // ribs side-lit: the beam leans on down the pipe, so it catches the face turned back toward its window
  col += steel * L * (bm.x * 4.2 * (0.35 + 0.65 * max(0.35 - ribN, 0.)) + bm.y * 0.75 * (0.6 - 0.4 * ribN) + near * 0.13);
  col += L * pow(max(-ribN, 0.), 6.) * (bm.x * 0.9 + bm.y * 0.12 + near * 0.035);
  float dw = winD(hp, k);
  col += L * (exp(-dw * dw * 14.) * 0.55 + exp(-dw * 3.2) * 0.1);                                              // light round the window
  col = mix(col, vec3(0.1, 0.11, 0.11) + L * 0.35 * smoothstep(0.24, 0.15, dw), smoothstep(0.25, 0.235, dw));   // its frame
  col = mix(col, vec3(0.1) + L * (2.6 - 4. * dw), smoothstep(0.145, 0.13, dw));                                 // the glass
#endif
  // the film of goo on the steel, streaked along the flow, running back down
  float inF = smoothstep(fw, fw - 0.1, da);
  if (inF > 0.) {
    float flow = zw * 0.9 - uFlow, st = n2(vec2(ang * 9., flow * 1.8)) * 0.6 + n2(vec2(ang * 23., flow * 4.)) * 0.4;
    vec3 fl = mix(vec3(0.015, 0.13, 0.04), vatG * 0.5, st * st);
    fl += vec3(0.4, 0.8, 0.5) * smoothstep(0.66, 0.9, st) * 0.22;
#if STAGE == 0
    fl += vatG * L * (bm.x * 1.6 + bm.y * 0.5 + near * 0.12);
#endif
    col = mix(col, fl, inF * 0.9);
  }
  // how dark it goes with distance; green at the bottom of the last drop
  vec3 farC = mix(vec3(0.004, 0.012, 0.008), vatG * 0.8, uVat * uVat);
  col = mix(col, farC, 1. - exp(-t * 0.13));
  if (uVat > 0.) {
    float g = uVat, far = exp(-t * 0.08), gz = zw / 1.1, rd = abs(fract(gz) - 0.5), r2 = length(v * vec2(uRes.x / uRes.y, 1.));
    col += vatG * g * g * exp(-r2 * r2 * 10.) * 1.4;
    float pulse = 0.55 + 0.45 * sin(floor(gz) * 1.7 - uT * 10.);
    float hel = smoothstep(0.9, 1., abs(sin(ang * 3. + zw * 1.6 - uT * 5.)));
    vec3 glassC = vec3(0.03, 0.14, 0.09) + vatG * 0.16 * (0.5 + 0.5 * sin(ang * 5. + zw * 0.7 + uT * 2.));
    col = mix(col, glassC, g * 0.7 * far);
    col += (vec3(0.6, 1., 0.85) * smoothstep(0.43, 0.5, rd) * pulse * 1.2 + vec3(0.8, 1., 0.95) * hel * 0.28) * g * far;
    float iris = exp(-pow((r2 - 0.42 * (1. - g) - 0.04) * 14., 2.));
    col += vec3(0.85, 1., 0.92) * iris * g + vec3(0.9, 1., 0.95) * exp(-r2 * r2 * 60.) * g * g * 1.5;
    // the junctions: every JUNC metres another feed joins from the side, a black mouth in the glass with a lit flange and
    // a tongue of goo spilling in, and a heavy collar of steel round the pipe where they meet
    if (uJunc > 0.) {
      float jk = floor(zw / ${num(JUNC)}), jz = zw - (jk + 0.5) * ${num(JUNC)};
      for (int j = 0; j < 2; j++) {
        float ja = h1(jk * 2.3 + float(j) * 5.1) * 2. * PI;
        if (j == 1 && h1(jk * 9.1) < 0.5) continue;
        vec2 jd = vec2(angd(ang, ja) * R, jz);
        float dj = length(jd), hole = smoothstep(0.4, 0.34, dj), flange = smoothstep(0.5, 0.42, dj) * (1. - hole);
        float tongue = smoothstep(0.2, 0., abs(jd.x - 0.05 * sin(jz * 9. + uT * 8.))) * step(0., -jz) * smoothstep(-1.6, -0.2, jz);
        col = mix(col, vec3(0.004, 0.018, 0.01), hole * uJunc * far);
        col += vec3(0.55, 1., 0.7) * flange * uJunc * 1.1 * far;
        col = mix(col, vec3(0.3, 0.85, 0.42), tongue * (1. - hole) * 0.6 * uJunc * far);
      }
      col = mix(col, vec3(0.14, 0.16, 0.15) * (0.6 + 0.4 * sin(ang * 12.)), smoothstep(0.22, 0.12, abs(jz - 0.7)) * 0.8 * uJunc * far);
      col += vec3(1., 0.7, 0.3) * smoothstep(0.04, 0., abs(jz - 0.7)) * uJunc * far * (0.5 + 0.5 * step(0.5, fract(ang * 4. / PI)));
    }
  }
  return col;
}

#if STAGE == 1
// ── THE VAT'S GOO, IN THE FALL'S FRAME: +z the way you're falling, the eye at the origin. vatH is how far below the eye
// its surface lies over a point (uZs: the eye's height over it, under 0 once you're in). From the moment your feet go in
// (uFeetT, ride seconds) a crown of goo rises round you and a pocket opens where you punched through, so you ride down in
// it with the walls round you, and it closes over your head.
float vatH(vec2 q){
  float r = length(q), h = uZs;
  vec2 qd = q / max(r, 0.4);   // round the vat by direction, not angle (an angle has a seam and pinches to a star)
  h += 0.022 * sin(r * 16. - uT * 12.) * exp(-r * 0.9) + 0.012 * n2(q * 5. + uT * 0.7);
  if (uFeetT >= 0.) {
    float tc = uFeetT, rc = 0.4 + 0.95 * tc, w = 0.1 + 0.12 * tc;
    float hc = 0.7 * sin(min(tc / 1.3, 1.) * PI) * exp(-tc * 0.6) * (0.65 + 0.7 * n2(qd * 1.7 + tc * 1.5));
    h -= hc * exp(-pow((r - rc) / w, 2.));
    float open = 1. - smoothstep(0.75, 1.25, tc), rcav = 0.5 * (1. - smoothstep(0.35, 1.2, tc)) + 0.07;
    h += max(-uZs + 0.35, 1.3 * smoothstep(0., 0.2, tc)) * open * exp(-pow(r / rcav, 2.)) * (0.9 + 0.2 * n2(qd * 2. + tc * 4.));
  }
  return h;
}
float vatF(vec3 p){ return p.z - vatH(p.xy); }   // > 0 in the goo
vec3 vatGrad(vec3 p){ vec2 e = vec2(0.015, 0.); return normalize(vec3(vatH(p.xy - e) - vatH(p.xy + e), vatH(p.xy - e.yx) - vatH(p.xy + e.yx), 2. * e.x)); }
float vatHit(vec3 rd, float s0){
  float tt = 0.02, tp = 0.;
  for (int i = 0; i < 40; i++) {
    if (tt > 9.) break;
    float g = vatF(rd * tt) * s0;
    if (g > 0.) {
      float a = tp, b = tt;
      for (int k = 0; k < 4; k++) { float m = 0.5 * (a + b); if (vatF(rd * m) * s0 > 0.) b = m; else a = m; }
      return 0.5 * (a + b);
    }
    tp = tt; tt += clamp(-g * 0.55, 0.015 + 0.02 * tt, 0.5);
  }
  return -1.;
}
#endif

void main(){
  vec2 uv = v * vec2(uRes.x / uRes.y, 1.), duv = vec2(0.);
  // a few beads of fluid on your eyes that bend the picture and slide off
  {
    vec2 g = uv * 5., c = floor(g); float r = h1(dot(c, vec2(1., 57.3))), life = fract(uT * 0.6 + r * 7.);
    vec2 q = g - c - 0.5 - vec2(r - 0.5, -life * 0.8) * 0.6;
    if (r > 0.86 - uSplat * 0.4 && length(q) < (0.2 + uSplat * 0.1) * (1. - life)) duv = q * 0.25;
  }
  uv += duv;
  vec3 d0 = normalize(vec3(uv, uFoc)), dir = uM * d0, ro = uRo;
  float t = wallT(ro, dir);
  // ── You (pipe-body.js, keyed off its magenta). How far off a point of you is, near enough: you lie along the pipe, so
  // it's where the ray meets a plane under your eye. thB is the same for the goo to lap at, floating higher in it.
  float figCov = 0., thF = 1e3, thB = 1e3; vec3 figC = vec3(0.);
  if (uFigOn > 0.) {
    vec3 fg = texture(uFig, v * 0.5 + 0.5 + duv * 0.05).rgb, c8 = fg * 255.;
    figCov = (1. - clamp((min(c8.r, c8.b) - c8.g - abs(c8.r - c8.b) * 1.2 - 45.) / 50., 0., 1.)) * uFigOn;
    figC = fg * vec3(0.92, 1.04, 0.95);
    float by = max(d0.z * uTiltCS.y - d0.y * uTiltCS.x, 0.02);
    thF = clamp(0.4 / by, 0.3, 1.9); thB = clamp(0.185 / by, 0.15, 1.9);
  }
  vec3 col; float tEnd = t;

#if STAGE == 0
  float gooOn = max(uSurf, uRush), ts = -1.; bool inGoo = false;
  dn0 = vec2(-sin(uRoll + uSlosh), -cos(uRoll + uSlosh)); tg0 = vec2(-dn0.y, dn0.x);
  if (gooOn > 0.01) { inGoo = gooF(ro) > 0.; ts = gooHit(ro, dir, min(t, 16.), inGoo ? -1. : 1.); }
  bool top = !inGoo && ts > 0.;
  col = vec3(0.);
  if (!top || gooOn < 0.99) col = tube(ro, dir, t);
  float winOn = 1. - smoothstep(0., 0.4, uVat);
  if (top) {
    // ── ITS TOP. Thick and dark, with a little light of its own, so the windows do the work: the porthole mirrored in
    // every wave that turns the right way, the patch where a beam lands, and the green glow under the skin round it.
    vec3 P = ro + dir * ts, N = -gooGrad(P); vec4 W = waveAt(P.z);
    float flow = P.z * 1.2 - uFlow * 1.05, ax = dot(P.xy, tg0), fine = exp(-ts * 0.35);
    vec2 sq = vec2(ax * 11., flow * 2.6);
    float s1 = n2(sq), st = s1 * 0.6 + n2(sq * vec2(2.3, 2.6)) * 0.4;
    N = normalize(N + (vec3(tg0, 0.) * (n2(sq + vec2(0.35, 0.)) - s1) + vec3(0., 0., 1.) * (n2(sq + vec2(0., 0.35)) - s1)) * 0.28 * fine);
    float hk = uRushH > 0.01 ? hump(P.z) / uRushH : 0., k;
    vec2 bm = beamAt(P, k); vec3 L = winTint(k) * winOn, wp, sd; beamOf(k, wp, sd);
    float near = exp(-abs(P.z + uS - (k + 0.5) * WIN) * 1.3), lam = max(dot(N, -sd), 0.);
    vec3 body = mix(vec3(0.01, 0.085, 0.03), vatG * 0.42, st * st) * (0.7 + 0.5 * hk + 0.5 * W.w);
    vec3 surf = body * (0.5 + 0.35 * max(dot(N, vec3(-dn0, 0.)), 0.));
    surf += body * L * (bm.x * 5. * lam + near * 0.8) + vatG * L * (bm.y * 0.42 + bm.x * 0.5);
    vec3 under = surf;   // what of you is past the surface takes its colour, not its shine
    // the pipe in it: where the mirrored ray meets the wall, and whether there's a window there
    vec3 rr = reflect(dir, N), q = P + rr * wallT(P, rr);
    float kq, dq = winD(q, kq), fres = 0.05 + 0.95 * pow(1. - max(dot(N, -dir), 0.), 5.);
    vec3 env = vec3(0.02, 0.035, 0.03) + winTint(kq) * winOn * (smoothstep(0.17, 0.09, dq) * 18. + exp(-dq * dq * 7.) * 0.9) * exp(-length(q - P) * 0.12);
    surf = mix(surf, env, fres) + env * 0.06;
    // froth: where it's churned, where it climbs the steel, and down a slug's steep front
    float edge = smoothstep(R - 0.07, R, length(P.xy)), steep = smoothstep(0.35, 0.8, 1. - abs(dot(N, vec3(-dn0, 0.))));
    float cell = n2(sq * vec2(3.6, 5.)), froth = smoothstep(0.62, 0.85, st + W.w * 0.22) * 0.5 + edge * 0.45 + steep * hk * 0.7;
    froth = clamp(froth * (0.55 + 0.75 * cell), 0., 0.8);
    surf = mix(surf, vec3(0.5, 0.82, 0.56) * (0.22 + L * (bm.x * 1.7 + bm.y * 0.7 + near * 0.35)), froth);
    surf = mix(surf, vec3(0.004, 0.012, 0.008), 1. - exp(-ts * 0.13));
    col = mix(col, surf, gooOn); tEnd = mix(t, ts, step(0.5, gooOn));
    // it laps over you: what of you is past the surface is in the goo, with a wet line round you where it meets you
    if (figCov > 0.01) {
      float sub = thB - ts;
      figC = mix(figC, under * 1.15, clamp(0.25 + sub * 5., 0., 0.8) * step(0., sub) * gooOn);
      figC = mix(figC, vec3(0.5, 0.95, 0.6) * (0.35 + L * near), smoothstep(0.01, 0., abs(sub)) * 0.5 * gooOn);
    }
  } else if (inGoo) {
    // ── UNDER A SLUG: its body all round you, streaming past, the steel and you seen through it, its skin overhead
    float fl = ts > 0. ? ts : t, murk = 0., lit = 0.;
    for (int i = 0; i < 4; i++) {   // clouds in it, and each window's light coming down through it
      vec3 p = ro + dir * min(0.25 + float(i) * 0.4, fl); float k; vec2 bm = beamAt(p, k);
      murk += n2(vec2(dot(p.xy, tg0) * 4. + p.z * 1.1, p.z * 2.2 - uT * 6. + dot(p.xy, dn0) * 3.)); lit += (bm.x * 0.8 + bm.y * 0.35) * exp(-float(i) * 0.35);
    }
    murk *= 0.25;
    vec3 gin = mix(vec3(0.004, 0.045, 0.016), vatG * 0.4, murk * murk * 1.3) + vatG * lit * 0.3 * winOn;
    col = mix(col, gin, 1. - exp(-fl * 1.5));
    if (ts > 0.) {
      vec3 P = ro + dir * ts; float k; vec2 bm = beamAt(P, k);
      float cosI = abs(dot(gooGrad(P), dir));   // into the air, seen from under: a bright window, and edge on a mirror of the goo
      col = mix(gin, col, smoothstep(0.05, 0.5, cosI));
      col += (vatG * 0.2 + winTint(k) * (bm.y * 0.7 + 0.12)) * (0.35 + 0.65 * smoothstep(0.5, 0.75, cosI)) * exp(-ts * 1.3) * (0.6 + 0.6 * n2(P.xy * 7. + uT * 2.)) * smoothstep(0., 0.3, t - ts);
    }
    if (figCov > 0.01) figC = mix(figC, gin, 1. - exp(-min(thF, fl) * 1.1));
    tEnd = 0.8;
  }
  // you, lit as the pipe is: dim, and a patch of light crossing you as each window goes over
  if (figCov > 0.01) {
    float k; vec2 bm = beamAt(ro + dir * thF, k);
    figC *= 0.5 + winTint(k) * winOn * (bm.x * 1.1 + bm.y * 0.75) * (0.35 + 0.65 * uSurf) + uVat * 0.4;   // (in the shaft they'd strobe)
    tEnd = mix(tEnd, min(tEnd, thF), figCov);
  }
  col = mix(col, figC, figCov);
  // ── THE SHAFTS: light in the air, a beam a window, with dust and mist turning in it
  if (winOn > 0.01) {
    float k0 = floor(uS / WIN);
    for (int i = 0; i < 6; i++) {
      float k = k0 + float(i); vec3 wp, sd; beamOf(k, wp, sd);
      if (wp.z > tEnd + 1.) break;
      vec3 w = ro - wp; float b = dot(dir, sd), den = max(1. - b * b, 0.02), dw = dot(dir, w), ew = dot(sd, w);
      float tr = max((b * ew - dw) / den, 0.), u = clamp((ew - b * dw) / den, 0., 1.95);
      vec3 gap = w + dir * tr - sd * u; float r = 0.11 + 0.055 * u, x = dot(gap, gap) / (r * r);
      if (x > 9.) continue;
      float core = exp(-x * x) * 0.55 + exp(-x) * 0.45, dust = 0.55 + 0.9 * n2(vec2(u * 4.5 - uT * 0.5, dot(gap, vec3(5., 3., 9.)) + k * 7. + uT * 0.3));
      col += winTint(k) * winOn * core * dust * min(inversesqrt(den), 3.) * smoothstep(-r, r, tEnd - tr) * exp(-tr * 0.09) * (0.95 - 0.27 * u) * smoothstep(0.05, 0.5, tr);
    }
  }
  // speed: streaks raking out from the middle, and the edges of your eyes going dark
  float r2 = length(uv);
  col += vec3(0.6, 1., 0.8) * smoothstep(0.78, 1., n2(vec2(atan(uv.y, uv.x) * 38., r2 * 1.5 - uT * (2. + uSpeed * 0.5)))) * smoothstep(0.45, 1.3, r2) * clamp((uSpeed - 6.) / 14., 0., 1.) * 0.2;
  col *= 1. - 0.3 * smoothstep(0.6, 1.5, r2);
#else
  // ── OUT OF THE PIPE AND INTO THE VAT, in 3-D (vatH). Out of the pipe's foot you drop through the air inside the vat's
  // glass, its surface coming up at you lit from under. Your feet go in and the goo comes up your legs; a crown of it
  // rises round you and you go down into the pocket your body punched, till it closes over your head. Then you're in it,
  // with shafts of light coming down through it.
  col = vec3(0.);
  if (uOut < 1.) col = tube(ro, dir, t);
  if (uOut > 0.) {
    vec3 vd = dir, vc; bool under = vatF(vec3(0.)) > 0.; float tv = vatHit(vd, under ? -1. : 1.);
    if (!under) {
      vc = vec3(0.006, 0.02, 0.016) + vatG * 0.03 * (0.5 + 0.5 * vd.y);               // the hall out past the glass
      vec3 cp = vd * 1.6 / max(length(vd.xy), 1e-2); float ca = atan(cp.y, cp.x);   // the vat's glass: lit seams and rim rings
      float seam = smoothstep(0.96, 1., abs(cos(ca * 4.))), hoop = smoothstep(0.05, 0.01, abs(fract((cp.z + uT * 6.) / 1.4) - 0.5));
      vc = mix(vc, vec3(0.015, 0.07, 0.055) + vec3(0.5, 1., 0.85) * (seam * 0.4 + hoop * 0.4) * exp(-max(cp.z, 0.) * 0.16), step(0.001, cp.z) * step(cp.z, max(uZs, 0.)) * 0.8);
      if (tv > 0. && length((vd * tv).xy) < 1.6) {
        vec3 P = vd * tv, N = -vatGrad(P); float r = length(P.xy);
        // ripples on ripples, so the light breaks up on it
        float w0 = n2(P.xy * 9. + uT * 1.3);
        N = normalize(N + vec3(n2(P.xy * 9. + vec2(0.3, 0.) + uT * 1.3) - w0, n2(P.xy * 9. + vec2(0., 0.3) + uT * 1.3) - w0, 0.) * 0.5 * exp(-tv * 0.25));
        float fres = 0.04 + 0.96 * pow(1. - max(dot(N, -vd), 0.), 5.);
        vec3 Lh = normalize(vec3(0.3, 0.2, -1.)), rr = reflect(vd, N);             // the hall's lamps, over you
        float lh = max(dot(rr, Lh), 0.), spec = pow(lh, 60.) * 0.9 + pow(lh, 500.) * 1.8;
        // lit from under: the thin crown and pocket walls glowing through
        float thin = clamp(-(P.z - uZs) * 2.5, 0., 1.) + clamp((P.z - uZs) * 1.2, 0., 1.) * 0.6;
        vec2 pr = P.xy / max(r, 0.4);
        float run = n2(pr * 3.2 + vec2(0., P.z * 3. - uT * 3.5)) * 0.6 + n2(pr * 8. + vec2(P.z * 7. - uT * 6., 0.)) * 0.4;
        run = mix(0.45, run, smoothstep(0.05, 0.4, r));   // goo sliding down the walls round you
        vec3 sc = mix(vec3(0.02, 0.22, 0.07), vec3(0.45, 0.95, 0.42), 0.12 + 0.3 * n2(P.xy * 7. - uT * 1.5) + 0.35 * thin + 0.4 * run * thin);
        sc *= 0.45 + 0.75 * max(dot(N, Lh), 0.);
        sc = mix(sc, vec3(0.75, 1., 0.7), smoothstep(0.7, 0.92, run) * thin * 0.45);
        sc += vec3(0.7, 1., 0.78) * exp(-r * r * 3.) * 0.35 * smoothstep(0.2, 2.5, uZs);
        sc = mix(sc, vec3(0.06, 0.11, 0.09) + vec3(0.6, 0.9, 0.7) * pow(lh, 4.), fres * 0.65) + vec3(0.9, 1., 0.92) * spec;
        sc = mix(sc, vec3(0.75, 1., 0.8), smoothstep(-0.18, -0.4, P.z - uZs) * 0.6);   // froth on the crown's lip
        vc = mix(vc, sc, 1. - smoothstep(1.4, 1.6, r));
        if (figCov > 0.01) {   // your legs going in, with a bright collar of it where they go through
          float sub = thF - tv;
          if (sub > 0.) figC = mix(figC, sc * 0.8, clamp(0.4 + sub * 4., 0., 0.85));
          figC = mix(figC, vec3(0.7, 1., 0.78), smoothstep(0.03, 0., abs(sub)) * 0.8);
        }
      }
    } else {
      float deep = 1. - smoothstep(0.5, 2.6, uImp);
      vc = mix(vec3(0.006, 0.06, 0.022), vec3(0.12, 0.46, 0.2), smoothstep(-0.7, 1., -vd.z)) * mix(1., 0.6, deep * 0.6);
      if (tv > 0.) {
        // the surface overhead: the hall's light through Snell's window, the rest a dim green mirror of the deep
        vec3 P = vd * tv; float win = smoothstep(0.6, 0.72, abs(dot(vd, vatGrad(P))));
        vc = mix(vc, mix(vec3(0.04, 0.24, 0.09), vec3(0.98, 1.3, 1.04), win) * (0.75 + 0.5 * n2(P.xy * 6. + uT)), exp(-tv * 0.6));
      }
      // shafts of light down through the goo, sampled along the ray, so they stand in it and slide past as you turn
      float sh = 0., cl = 0.;
      for (int i = 0; i < 9; i++) {
        vec3 p = vd * (0.2 + float(i) * 0.34); float dep = p.z - uZs;
        if (dep < 0.) break;
        float b = n2((p.xy - vec2(0.25, 0.15) * dep) * 2.6 + vec2(uT * 0.12, -uT * 0.09)); b *= b;
        sh += b * b * b * exp(-dep * 0.6);
        cl += n2(p.xy * 1.6 + vec2(p.z * 0.9, uT * 0.07)) * n2(p.yx * 2.3 - p.z * 0.6 + uT * 0.05);
      }
      vc += vec3(0.55, 1., 0.6) * sh * 0.9 * (1. - deep * 0.5);
      vc *= 0.7 + 0.2 * cl;
      if (figCov > 0.01) figC = mix(figC * vec3(0.6, 0.95, 0.65), vc, 1. - exp(-thF * 0.9));
    }
    col = mix(col, vc, uOut);
  }
  col = mix(col, figC, figCov);
  // gobs of it on your eyes as you go in: on the lens, not in the world, sliding off slowly
  if (uImp >= 0. && uImp < 1.6) {
    float crA = 1. - smoothstep(0.35, 1.5, uImp), dr = 0.;
    for (int i = 0; i < 8; i++) {
      float fi = float(i), sz = 0.05 + 0.09 * h1(fi * 4.3);
      vec2 q = uv - vec2(h1(fi * 3.1) * 3.2 - 1.6, h1(fi * 7.7) * 1.6 - 0.6 - uImp * (0.15 + h1(fi) * 0.25));
      q += (n2(q * 9. + fi * 3.) - 0.5) * 0.05; q.y *= q.y > 0. ? 0.45 : 1.;        // a run above each, where it's slid from
      dr += smoothstep(sz, sz * 0.5, length(q));
    }
    col = mix(col, col * 1.15 + vec3(0.05, 0.13, 0.06), clamp(dr, 0., 1.) * crA * 0.6);
  }
#endif
  col = mix(col, vec3(0.92, 1., 0.95), uFlash) * uFade;   // the white of the hit
  o = vec4(pow(col / (1. + col * 0.35), vec3(0.92)), 1.);
}`;
// ⚠ TWO PROGRAMS OUT OF ONE SOURCE: STAGE 0 is the pipe and STAGE 1 the vat. Through Direct3D a shader's compile grows
// much faster than its length, so each half compiles side by side and the ride swaps to the vat's just before the foot.
export const PIPE_FS = [0, 1].map((n) => FS.replace('precision highp float;', 'precision highp float;\n#define STAGE ' + n));

// ── THE LOOSE BITS: one quad each, faced at you, drawn over the picture far to near. a0: where (the pipe's frame, the eye
// at uRo) and how big; a1: which way it's stretched (its speed, m/s, for a drop; else 0) and kind + how solid (0..0.99).
// Kinds: 0 a drop, 1 a bubble on the goo, 2 a bubble in it, 3 a speck.
export const BIT_VS = /* glsl */ `#version 300 es
precision highp float;
in vec2 p; in vec4 a0, a1;
out vec2 vC; out vec4 vK; out vec3 vL, vUp;
uniform mat3 uM; uniform vec3 uRo; uniform vec2 uRes; uniform float uFoc, uS, uRoll, uWinOn;
${COMMON}
void main(){
  vec3 c = (a0.xyz - uRo) * uM;                 // (the matrix is a turn, so its transpose takes it back)
  float kind = floor(a1.w), al = fract(a1.w), d = length(c), r = a0.w;
  al *= smoothstep(0.16, 0.4, d) * (1. - smoothstep(9., 13., d));
  vec2 sv = (a1.xyz * uM).xy; float sl = length(sv), st = kind < 0.5 ? 1. + min(sl * 0.35, 1.8) : 1.;
  vec2 ex = sl > 1e-3 ? sv / sl : vec2(1., 0.), ey = vec2(-ex.y, ex.x);
  // no smaller than a pixel and a half: it fades instead of flickering
  float px = r * uFoc * uRes.y * 0.5 / max(c.z, 0.05), k = max(1., 1.5 / max(px, 1e-3)); r *= k; al /= k;
  vec3 q = c + vec3(ex * p.x * r * st + ey * p.y * r, 0.);
  gl_Position = c.z < 0.12 || al < 0.004 ? vec4(2., 2., 2., 1.) : vec4(q.x * uFoc * uRes.y / uRes.x, q.y * uFoc, 0., q.z);
  float w; vec2 bm = beamAt(a0.xyz, w);
  vL = winTint(w) * uWinOn * (bm.x * 1.8 + bm.y * 0.7 + exp(-abs(a0.z + uS - (w + 0.5) * WIN) * 1.3) * 0.25) * exp(-d * 0.1);
  vUp = normalize(vec3(sin(uRoll), cos(uRoll), -0.5) * uM);
  // (the billboard's own axes, so the light on it stays put as it turns)
  vUp = vec3(dot(vUp.xy, ex), dot(vUp.xy, ey), -vUp.z);
  vC = p; vK = vec4(kind, al, d, st);
}`;
export const BIT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vC; in vec4 vK; in vec3 vL, vUp; out vec4 o;
uniform sampler2D uFig; uniform vec2 uRes, uTiltCS; uniform float uFoc, uFigOn, uFade, uGlow;
void main(){
  vec2 c = vC;
  if (vK.x < 0.5) c.y /= 1. - 0.3 * clamp(-c.x, 0., 1.) * min(vK.w - 1., 1.);   // a drop: fat in front, drawn out behind
  float r2 = dot(c, c); if (r2 > 1.) discard;
  // behind you: your body's plane, as the pipe's shader has it
  vec2 s = gl_FragCoord.xy / uRes;
  if (uFigOn > 0.5) {
    vec3 c8 = texture(uFig, s).rgb * 255., d0 = normalize(vec3((s * 2. - 1.) * vec2(uRes.x / uRes.y, 1.), uFoc));
    float key = clamp((min(c8.r, c8.b) - c8.g - abs(c8.r - c8.b) * 1.2 - 45.) / 50., 0., 1.);
    if (key < 0.5 && vK.z > clamp(0.4 / max(d0.z * uTiltCS.y - d0.y * uTiltCS.x, 0.02), 0.3, 1.9)) discard;
  }
  float nz = sqrt(1. - r2), e = 1. - nz, soft = smoothstep(1., 0.86, r2), a = 0.; vec3 N = vec3(c, nz), col = vec3(0.), G = vec3(0.25, 1., 0.38);
  float up = dot(N, vUp), hl = max(dot(reflect(vec3(0., 0., -1.), N), normalize(vUp + vec3(0.25, 0.1, 0.35))), 0.);
  vec3 Lt = vL + uGlow * vec3(0.55, 0.9, 0.65);
  if (vK.x < 0.5) {
    // a drop: thick lime goo, lit through from the side away from the light, a wet rim, a hard highlight
    float thr = 0.5 - 0.5 * up;
    col = mix(vec3(0.02, 0.17, 0.05), G * 0.6, thr * thr) * (0.5 + Lt * 1.5) + G * Lt * thr * 0.35;
    col += vec3(0.6, 1., 0.65) * e * e * (0.12 + Lt * 0.5) + (vec3(0.25) + Lt * 1.6) * pow(hl, 34.);
    a = soft;
  } else if (vK.x < 2.5) {
    // a bubble: nothing in the middle, a bright skin at the rim, the light in it twice (off the top, and off the far
    // side from within), a breath of colour in the film. On the goo its foot goes into the surface
    float rim = pow(e, 1.7), ring = smoothstep(0.55, 0.95, r2) * soft, inner = pow(max(-dot(N, vUp), 0.), 3.) * smoothstep(0.25, 0.8, r2);
    rim = pow(e, 1.25); vec3 film = 0.5 + 0.5 * cos(vec3(0., 2.1, 4.2) + e * 7. + c.x * 2.);
    col = G * (0.05 + 0.2 * ring) + mix(vec3(0.6, 1., 0.7), film, 0.25) * rim * (0.5 + Lt * 1.7);
    col += vec3(0.6, 1., 0.65) * inner * (0.25 + Lt * 0.9) + (vec3(0.7) + Lt * 2.6) * (pow(hl, 60.) + 0.25 * pow(hl, 8.) * ring);
    a = clamp(0.06 + 0.75 * rim + 0.3 * inner + pow(hl, 60.), 0., 0.9) * soft;
    if (vK.x < 1.5) { float foot = smoothstep(-0.75, -0.2, up); a *= foot; col = mix(G * 0.25, col, foot); }
  } else { a = exp(-r2 * 4.) * soft; col = vec3(0.6, 1., 0.7) * (0.35 + Lt); }
  col *= uFade; a *= vK.y;
  o = vec4(pow(col / (1. + col * 0.35), vec3(0.92)) * a, vK.x > 2.5 ? a * 0.3 : a);
}`;

// THE STAND-IN TUBE: a few lines of the same pipe (its ribs, its windows, the goo along the bottom, the vat's light at the
// foot of the drop), drawn for as long as the ride's own program is still compiling, so the ride is never a black screen.
export const FB_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform vec2 uRes; uniform mat3 uM; uniform vec3 uRo; uniform float uT, uS, uRoll, uFoc, uVat, uWrap, uFade, uZs;
${COMMON}
void main(){
  vec3 d = uM * normalize(vec3(v * vec2(uRes.x / uRes.y, 1.), uFoc));
  float a = dot(d.xy, d.xy), b = dot(uRo.xy, d.xy), c = dot(uRo.xy, uRo.xy) - R * R;
  float t = (-b + sqrt(max(b * b - a * c, 0.))) / max(a, 1e-4);
  vec3 h = uRo + d * t;
  float z = h.z + uS, ang = atan(h.y, h.x), da = abs(mod(ang - atan(-cos(uRoll), -sin(uRoll)) + PI, 2. * PI) - PI);
  float k; vec2 bm = beamAt(h, k);
  vec3 col = mix(vec3(0.05, 0.06, 0.06), vec3(0.16, 0.18, 0.17), 0.5 + 0.5 * sin(z * 2. * PI / RIB)) * (0.2 + 0.4 * exp(-da * 0.9) + winTint(k) * (bm.x * 5. + bm.y));
  float fw = mix(0.8, PI + 0.1, uWrap);
  col = mix(col, vec3(0.05, 0.28, 0.1) * (0.7 + 0.3 * sin(z * 3. - uT * 9. + ang * 4.) + bm.y * 2.), smoothstep(fw, fw - 0.08, da));
  col = mix(col, mix(vec3(0.004, 0.012, 0.008), vatG * 0.8, uVat * uVat), 1. - exp(-t * 0.13));
  col += vatG * uVat * uVat * exp(-dot(v, v) * 10.) * 1.4;
  if (uZs < 0.) col = mix(col, vec3(0.06, 0.25, 0.1), 0.85);
  o = vec4(pow(col * uFade, vec3(0.92)), 1.);
}`;
