// THE PIPE: the slide out of the Collapse and into the Clone Facility's vat (plugins/prologue sends
// `pipe_slide` on that step and holds the wake for msg.ms). First person down a corrugated steel
// tube in a rush of green vat fluid: a shove off the lip, a long fall straight down a shaft, ten seconds of banked
// twists and a corkscrew with goo slopping up over you in the bends, then over into the last drop and a splash into the
// vat. You go feet first and see yourself: legs out ahead, swung to the outer wall in a bend with the hands thrown out to
// brace, arms up over your head in the falls. Click or Esc skips it.
// Nothing here decides anything: the server has already moved you.
//
// One full-screen fragment shader draws it all. The tube is a cylinder solved per pixel from a
// camera that rides low in it; the turns are the view swinging and banking off the axis, so the
// far end of the tube runs away round the bend. The fluid is a surface marched per pixel (gooF): a band along the
// bottom that climbs the outer wall in a bank, wraps the whole tube in the drop, and humps into slugs that come down
// the pipe and over you (uRushZ, uRushH). Drops thrown off the wall in each bend are spheres on ballistic arcs. The
// vat is a marched surface too: your feet go in, the crown of the splash rises round you and the pocket of air you
// drove down closes over your head, and under it the light comes down in shafts through Snell's window with bubbles
// rising past. The ride's clock is smoothed (a hitch is caught up a little at a time), and while it covers the screen
// it sets data-cover on its overlay so GLASS underneath draws rarely or not at all (freelook-view.js).
import { loadCss } from '../../../shared/dom.js';
import { createPipeBody } from './pipe-body.js';
import { declareProgram, warmScenes, startProgram as coreStart, programsSettled } from './gl/programs.js';
import { texture2D } from './gl/core/texture.js';
import { watchLoss } from './gl/core/lost.js';

const PS_CSS = await loadCss(new URL('./pipe-slide.css', import.meta.url));

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// The ride's clock, in seconds of a 24 s ride (msg.ms stretches or squeezes it all alike):
//   0     run      on forward along the level bore out of the mouth, picking up speed
//   2.0   tip      the tube kinks over under you
//   2.4   SHAFT    a long straight fall, the fluid all round you, nothing below but dark
//   4.8   catch    the tube curves out of the fall and you hit the first bend hard (a big splash)
//   5.5   TURNS    ten seconds of banked twists and corkscrews while the Clone Facility loads under the ride; slugs of
//                  goo come down the pipe behind you and surge past (RUSH), as the hall sees them fill the vat ahead of you
//   15.6  pitch    over into the last drop: the FINAL FALL, straight down through the facility's pipework. The steel turns
//                  to lit glass, collars and junctions (the other vats' feeds) whip past, it gets faster and faster: the
//                  lens widens, the view shakes and slowly spins, the roar climbs to a whistle, the vat's light swells below
//   18.3  FOOT     the pipe's foot: a hollow pop and you're out into the vat's air, its surface rushing up at you
//   19.6  HIT      the surface sweeps up the lens, a crown of spray round you, a white hit; then driven deep in the churn
//   21    under    easing back up toward the surface's light, floating, muffled, till the vat takes the camera (and the
//                  goo lens, vat-goo-lens.js, carries the same fluid on over the room)
const RIDE_S = 24;
const S_GO = 2.0, S_SHAFT = 2.4, S_CATCH = 4.8, S_TURNS = 5.5, S_DROP = 15.6, S_FOOT = 18.3, S_SPLASH = 19.6, S_OUT = 23.2;
// your feet going in: the eye's 1.7 m over the surface (uZs's fall, 9 (1 - k)^1.5 + 0.05, solved for it)
const S_FEET = S_FOOT + (1 - Math.pow(1.65 / 9, 2 / 3)) * (S_SPLASH - S_FOOT);
// a junction in the last fall: another feed joining the pipe, every JUNC metres
const JUNC = 5.5;
// the slugs of goo that overtake you in the bends: when each one passes, in ride seconds
const RUSH = [6.3, 7.6, 13.4, 14.9];
// THE GLASS RUN: out of the building in a glass pipe and over the city, in ride seconds (in, out). The slugs keep off it.
const S_GLASS = [9.3, 12.9];
// the lens: one focal length for the tube's shader and the figure's camera (pipe-body.js), so the two line up. 62° is
// close enough that your body fills the bottom of the view, legs running away down the pipe
const FOV = 62, FOC = 1 / Math.tan(FOV * Math.PI / 360);
// how far your head's tipped down from along the pipe: a little, so you look on down the bore past your feet
const TILT = 0.2;
// as fractions
const T_IN = 0.03, T_DROP = S_DROP / RIDE_S, T_SPLASH = S_SPLASH / RIDE_S, T_OUT = S_OUT / RIDE_S;

const VS = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p; gl_Position = vec4(p, 0., 1.); }`;

const FS = /* glsl */ `#version 300 es
precision highp float;
#ifndef STAGE
#define STAGE 0
#endif
in vec2 v; out vec4 o;
uniform vec2 uRes; uniform float uT, uS, uYaw, uPitch, uRoll, uBank, uDrop, uSplash, uFade, uSpeed, uLite;
uniform float uSway, uBrace, uKnee, uArmsUp, uTilt, uFigOn, uWrap, uVat, uSplat, uOut, uFlash, uSurf, uSlosh, uHeap, uLevel, uImp, uZs, uFoc, uFlow, uRush, uJunc;
uniform float uRushZ, uRushH, uSplatT, uSplatSide, uSplatN, uFeetT, uGlass, uHead;
uniform sampler2D uFig;   // your figure (pipe-body.js) on the key colour, or nothing yet
// the real city round the Clone Facility (cityPano): six faces side by side, front right back left then down and up
// pitched 1.45 (glass/outlook.js, read as gl/pano.js reads them), their lens, and how far they're in (0: night() alone)
uniform sampler2D uCity; uniform vec2 uCityLens; uniform float uCityOn;
const float R = 0.9, PI = 3.14159265, WIN = 3.4, RIB = 0.32, RING = 7.;
// ── YOU, feet first: lying back in the tube, the eye at the origin, the tube's way on along +z. Capsules in the head's
// own frame (it doesn't roll or swing with the view: you do). uSway carries the legs to the outer wall in a bend, uBrace
// throws the hands out to the walls, uKnee bends the knees, uArmsUp lifts the arms over the head for the drop.
float cap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.); return length(pa - ba * h) - r; }
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }
float body(vec3 p){
  float sx = uSway * 0.16, wob = sin(uT * 11.) * 0.01;
  vec3 hip = vec3(sx * 0.4, -0.56, 0.86);
  float d = cap(p, vec3(0., -0.5, 0.26), vec3(sx * 0.3, -0.55, 0.68), 0.15);       // chest to belly
  d = smin(d, cap(p, vec3(sx * 0.3, -0.55, 0.64), hip, 0.14), 0.06);                // the pelvis
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1. : 1.;
    vec3 h = hip + vec3(s * 0.095, 0., 0.);
    vec3 k = vec3(s * 0.11 + sx * 0.75, -0.53 + uKnee * 0.18 + wob, 1.34);
    vec3 a = vec3(s * (0.1 + uKnee * 0.02) + sx * 1.1, -0.58, 1.82 - uKnee * 0.12);
    vec3 t = a + vec3(s * 0.025, 0.13, 0.07);                                      // the foot, toes up
    d = smin(d, cap(p, h, k, 0.088), 0.04);
    d = smin(d, cap(p, k, a, 0.062), 0.03);
    d = smin(d, cap(p, a, t, 0.045), 0.03);
    // the arm: down at your side, out to the wall in a bend, up past your head in the drop
    vec3 sh = vec3(s * 0.2, -0.46, 0.08);
    float out_ = uBrace * (s * uSway < 0. ? 0.6 : 1.);                              // the outside hand reaches furthest
    vec3 el = mix(vec3(s * (0.27 + out_ * 0.14), -0.52 + out_ * 0.08, 0.4), vec3(s * 0.24, 0.05, -0.1), uArmsUp);
    vec3 hd = mix(vec3(s * (0.27 + out_ * 0.3), -0.58 + out_ * 0.12, 0.7 - out_ * 0.08), vec3(s * 0.16, 0.35, -0.25), uArmsUp);
    d = smin(d, cap(p, sh, el, 0.047), 0.03);
    d = smin(d, cap(p, el, hd, 0.042), 0.02);
    vec3 fd = normalize(hd - el);                                                    // the hand: a flat paddle on from the wrist, fingers together
    vec3 q = p - hd; q.y *= 1.9;
    d = smin(d, cap(q, vec3(0.), vec3(fd.x, fd.y * 1.9, fd.z) * 0.1, 0.038), 0.02);
  }
  return d;
}
// how far along a ray (in your body's frame) it meets the stand-in body, or -1: the figure's depth, near enough
float bodyHit(vec3 bd, int N){
  float bt = 0.05;
  for (int i = 0; i < 48; i++) {
    if (i >= N) break;
    float dd = body(bd * bt - vec3(0., 0.47, 0.2));
    if (dd < 0.0015) return bt;
    bt += dd;
    if (bt > 2.4) break;
  }
  return -1.;
}
vec3 bodyN(vec3 p){ vec2 e = vec2(0.004, 0.); return normalize(vec3(body(p + e.xyy) - body(p - e.xyy), body(p + e.yxy) - body(p - e.yxy), body(p + e.yyx) - body(p - e.yyx))); }
float h1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
float h2(vec2 q){ return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// The window k: its place along the tube and its angle round it (high on one side or the other).
float winAng(float k){ return PI * 0.5 + (h1(k) - 0.5) * 1.5; }
// ── THE GOO IN THE PIPE, ONE BODY IN 3-D. Its free surface lies across the tube at gooLev along dnG (the way down
// across the tube), so gooF > 0 is inside it. A slug is a hump in that surface running down the pipe faster than you
// (uRushZ its middle, uRushH its height): a steep front, a long tail, high enough at its crest to go over your head.
// The surface is marched, so it has a real shape, a lit top, a steep foaming front and an underside seen from in it.
float cLevG; vec2 dnG;
float hump(float z){ float d = z - uRushZ; return uRushH * (d > 0. ? exp(-d * d * 2.4) : exp(-d * d * 0.16)); }
float gooLev(vec3 p){
  vec2 tg = vec2(-dnG.y, dnG.x);
  float ax = dot(p.xy, tg), flow = (p.z + uS) * 1.2 - uFlow * 1.05, h = hump(p.z);
  float wav = 0.016 * sin(p.z * 2.6 - uT * 5.5 + ax * 2.) + 0.01 * sin(ax * 7. + uT * 3. + uSlosh * 9.) + 0.008 * n2(vec2(ax * 5., flow * 2.));
  wav *= max(uSurf, uRush);
  wav += h * (0.1 * n2(vec2(ax * 3. + uT * 0.7, flow * 1.3)) + 0.05 * sin(ax * 5. - uT * 4.));   // the slug's own lumpy back
  return cLevG - h - uHeap * clamp(p.z, -1.5, 3.) - wav;
}
float gooF(vec3 p){ return dot(p.xy, dnG) - gooLev(p); }
vec3 gooGrad(vec3 p){ vec2 e = vec2(0.008, 0.); return normalize(vec3(gooF(p + e.xyy) - gooF(p - e.xyy), gooF(p + e.yxy) - gooF(p - e.yxy), gooF(p + e.yyx) - gooF(p - e.yyx)) + 1e-6); }
// where a ray from ro first crosses the pipe's goo surface before tmax, or -1. s0 is -1 when ro is in the goo
float gooHit(vec3 ro, vec3 rd, float tmax, float s0, int N){
  float tt = 0.02, tp = 0.;
  for (int i = 0; i < 48; i++) {
    if (i >= N || tt > tmax) break;
    float g = gooF(ro + rd * tt) * s0;
    if (g > 0.) {
      float a = tp, b = tt;
      for (int k = 0; k < 5; k++) { float m = 0.5 * (a + b); if (gooF(ro + rd * m) * s0 > 0.) b = m; else a = m; }
      return 0.5 * (a + b);
    }
    tp = tt; tt += clamp(-g * 0.6, 0.012, 0.3);
  }
  return -1.;
}
// ── THE VAT'S GOO, IN THE FALL'S FRAME: +z the way you're falling, the eye at the origin. vatH is how far below the eye
// its surface lies over a point (uZs: the eye's height over it, under 0 once you're in). From the moment your feet go in
// (uFeetT, ride seconds) a crown of goo rises round you and a pocket opens where you punched through, so you ride down in
// it with the walls round you, and it closes over your head.
float vatH(vec2 q){
  float r = length(q), h = uZs;
  vec2 qd = q / max(r, 0.05);   // round the vat by direction, not angle (an angle has a seam and pinches to a star)
  h += 0.022 * sin(r * 16. - uT * 12.) * exp(-r * 0.9) + 0.012 * n2(q * 5. + uT * 0.7);
  if (uFeetT >= 0.) {
    float tc = uFeetT;
    float rc = 0.4 + 0.95 * tc, w = 0.1 + 0.12 * tc;
    float hc = 0.7 * sin(min(tc / 1.3, 1.) * PI) * exp(-tc * 0.6) * (0.65 + 0.7 * n2(qd * 1.7 + tc * 1.5));
    h -= hc * exp(-pow((r - rc) / w, 2.));
    float open = 1. - smoothstep(0.75, 1.25, tc), rcav = 0.5 * (1. - smoothstep(0.35, 1.2, tc)) + 0.07;
    h += max(-uZs + 0.35, 1.3 * smoothstep(0., 0.2, tc)) * open * exp(-pow(r / rcav, 2.)) * (0.9 + 0.2 * n2(qd * 2. + tc * 4.));
  }
  return h;
}
float vatF(vec3 p){ return p.z - vatH(p.xy); }   // > 0 in the goo
vec3 vatGrad(vec3 p){ vec2 e = vec2(0.01, 0.); return normalize(vec3(vatF(p + e.xyy) - vatF(p - e.xyy), vatF(p + e.yxy) - vatF(p - e.yxy), vatF(p + e.yyx) - vatF(p - e.yyx)) + 1e-6); }
float vatHit(vec3 rd, float s0, int N){
  float tt = 0.02, tp = 0.;
  for (int i = 0; i < 56; i++) {
    if (i >= N || tt > 9.) break;
    float g = vatF(rd * tt) * s0;
    if (g > 0.) {
      float a = tp, b = tt;
      for (int k = 0; k < 5; k++) { float m = 0.5 * (a + b); if (vatF(rd * m) * s0 > 0.) b = m; else a = m; }
      return 0.5 * (a + b);
    }
    tp = tt; tt += clamp(-g * 0.5, 0.01, 0.35);
  }
  return -1.;
}
// a ray against a sphere at c (radius r), from the origin ro: the near hit, or -1
float sph(vec3 ro, vec3 rd, vec3 c, float r){ vec3 oc = c - ro; float b = dot(oc, rd), d = b * b - dot(oc, oc) + r * r; if (d < 0.) return -1.; float t = b - sqrt(d); return t > 0.01 ? t : -1.; }
// ── COLDWATER AT NIGHT, seen from the glass run: 'd' a direction in the world (x right, y up, z on ahead), already
// turned by the bends. The sky's haze lit from under by the city, stars and a moon over it; round the horizon two rows
// of towers (the far row hazed, the near one darker, taller and sliding past as you go), their windows lit, a sign
// here and there, red lights on the tallest; and seventy metres down, the streets in their grid with the lamps along
// them and the traffic going by, giving onto the black of the Basin with the city's lights laid on it.
#if STAGE == 0
// a direction (x right, y up, z on) in the city's faces, as gl/pano.js panoNdc/panoUV without the step correction
vec3 cityNdc(int i, vec3 d){
  float a = i < 4 ? float(i) * 1.5707963 : 0., p = i == 4 ? -1.45 : (i == 5 ? 1.45 : 0.);
  float ca = cos(a), sa = sin(a), cp = cos(p), sp = sin(p), dh = d.z * ca + d.x * sa, fw = cp * dh + sp * d.y;
  return vec3(vec2(d.x * ca - d.z * sa, cp * d.y - sp * dh) / max(fw, 0.05) * uCityLens / (i >= 4 ? 1.4 : 1.), fw);
}
vec3 cityAt(vec3 d){
  int b = 0; float e = 1e9;
  for (int i = 0; i < 6; i++) { vec3 n = cityNdc(i, d); float k = n.z < 0.05 ? 99. : max(abs(n.x), abs(n.y)); if (k < e) { e = k; b = i; } }
  vec2 n = cityNdc(b, d).xy;
  return textureLod(uCity, vec2((float(b) + clamp(n.x * 0.5 + 0.5, 0.002, 0.998)) / 6., clamp(0.5 - n.y * 0.5, 0., 1.)), 0.).rgb;
}
#endif
vec3 night(vec3 d){
  float e = d.y, az = atan(d.x, d.z);
  float down = smoothstep(-1.2, 0.6, sin(az - 0.5));   // downtown one way, the Basin the other
  vec3 haze = vec3(0.36, 0.17, 0.22);
  vec3 c = mix(haze, vec3(0.012, 0.016, 0.05), smoothstep(-0.02, 0.5, e));
  c += vec3(0.55, 0.26, 0.3) * exp(-max(e, 0.) * 14.) * (0.2 + 0.25 * down);
  vec2 sg = vec2(az * 260., e * 260.); float sh = h2(floor(sg));
  c += vec3(0.85, 0.9, 1.) * step(0.993, sh) * smoothstep(0.22, 0.04, length(fract(sg) - 0.5)) * smoothstep(0.12, 0.4, e) * (0.6 + 0.4 * sin(uT * 3. + sh * 50.)) * 0.9;
  vec3 md = normalize(vec3(-0.62, 0.34, 0.71)); float mc = dot(d, md);
  c += vec3(1., 0.95, 0.82) * smoothstep(0.99935, 0.99965, mc) + vec3(0.35, 0.36, 0.45) * pow(max(mc, 0.), 220.) * 0.5;
  if (e > 0.01) {
    vec2 cp = d.xz / (e + 0.06) * 0.7 + vec2(uT * 0.03, 0.);
    float cl = smoothstep(0.5, 0.85, n2(cp) * 0.6 + n2(cp * 2.7 + 3.) * 0.4);
    c = mix(c, vec3(0.16, 0.08, 0.12) + vec3(0.32, 0.15, 0.12) * exp(-e * 5.) * (0.4 + 0.6 * down), cl * 0.6 * smoothstep(0.01, 0.12, e));
  }
  // the streets, seventy metres down, for whatever's below the towers' feet
  if (e < -0.06) {
    float tg = 70. / -e;
    vec2 P = d.xz * tg + vec2(0., uS * 1.6);
    float far = smoothstep(140., 650., tg), wet = smoothstep(-40., 40., -(P.x + 90. * sin(P.y * 0.004)) - 160. * (1. - down));
    vec2 B = P / 42., f = fract(B), id = floor(B);
    float st = min(min(f.x, 1. - f.x), min(f.y, 1. - f.y));
    vec3 g = vec3(0.012, 0.012, 0.018) + vec3(0.05, 0.03, 0.015) * smoothstep(0.08, 0.02, st);   // the roofs dark, the streets with the lamps' warmth on them
    vec2 r8 = fract(B * 7.), i8 = floor(B * 7.);
    g += mix(vec3(1., 0.72, 0.4), vec3(0.6, 0.8, 1.), step(0.5, h2(i8 + 3.))) * step(0.8, h2(i8)) * smoothstep(0.14, 0.05, length(r8 - 0.5)) * 0.55 * step(0.1, st);
    float lampX = smoothstep(0.02, 0.0, abs(abs(f.y - 0.5) - 0.44)) * smoothstep(0.06, 0.0, abs(fract(B.x * 4.) - 0.5));
    float lampY = smoothstep(0.02, 0.0, abs(abs(f.x - 0.5) - 0.44)) * smoothstep(0.06, 0.0, abs(fract(B.y * 4.) - 0.5));
    g += vec3(1., 0.6, 0.22) * max(lampX, lampY) * 1.1;
    float carA = smoothstep(0.012, 0.0, abs(f.y - 0.03)) * smoothstep(0.03, 0.0, abs(fract(B.x * 1.5 + uT * 0.35 + id.y * 0.37) - 0.5) - 0.02);
    float carB = smoothstep(0.012, 0.0, abs(f.x - 0.97)) * smoothstep(0.03, 0.0, abs(fract(B.y * 1.5 - uT * 0.3 + id.x * 0.61) - 0.5) - 0.02);
    g += vec3(1., 0.95, 0.85) * carA * 0.9 + vec3(1., 0.15, 0.1) * carB * 0.8;
    g = mix(g, vec3(0.1, 0.06, 0.07) + vec3(0.18, 0.1, 0.06) * (0.3 + 0.7 * down), far);   // too far for detail: their glow
    vec3 wc = vec3(0.01, 0.015, 0.03) + haze * 0.25 * exp(-(-e) * 9.);
    wc += mix(vec3(1., 0.65, 0.35), vec3(0.45, 0.8, 1.), step(0.5, h1(floor(az * 160.)))) * smoothstep(0.6, 0.95, n2(vec2(az * 160., e * 9. + uT * 0.8))) * 0.5 * exp(-(-e) * 6.);
    wc += vec3(0.9, 0.88, 0.75) * smoothstep(0.92, 1., n2(vec2(az * 40., e * 60. - uT * 1.5))) * smoothstep(0.35, 0.0, abs(az - atan(md.x, md.z))) * 0.8;
    c = mix(mix(g, wc, wet), haze * 0.55, 1. - exp(-tg / 1700.));
  }
  // the towers, the far row and then the near one over it
  for (int L = 0; L < 2; L++) {
    float fl = float(L), w = mix(0.028, 0.06, fl), a = az + fl * 1.37 - fl * uS / 380.;
    float cell = floor(a / w), x = fract(a / w), hc = h1(cell * 7.31 + fl * 31.7);
    float top = (mix(0.02, 0.085, hc * hc) + step(0.9, hc) * mix(0.06, 0.12, fl)) * mix(0.35, 1.1, down) * mix(1., 1.35, fl);
    float base = -mix(0.07, 0.12, fl), inset = 0.06 + 0.1 * h1(cell * 3.3 + fl);
    if (e < top && e > base && x > inset && x < 1. - inset * 0.5) {
      vec3 fa = mix(vec3(0.05, 0.045, 0.07), vec3(0.012, 0.012, 0.02), fl);
      float cx = (x - inset) / (1. - 1.5 * inset), rows = mix(620., 380., fl), cols = mix(6., 9., fl);
      vec2 wi = vec2(floor(cx * cols), floor(e * rows));
      float occ = mix(0.55, 0.93, h1(cell * 5.1 + fl * 2.)), fw2 = floor(e * rows / mix(3., 7., h1(cell * 8.3)));   // how full the tower is, a floor at a time
      float lit = step(occ, h2(wi + cell * 13.7 + fl * 5.)) * step(0.25, fract(cx * cols)) * step(0.4, fract(e * rows)) * step(0.15, h2(vec2(fw2, cell)));
      fa += mix(vec3(1., 0.74, 0.42), vec3(0.62, 0.82, 1.), step(0.72, h2(wi.yx + cell))) * lit * mix(0.35, 0.7, fl);
      float sg = h1(cell * 2.9 + fl * 7.);
      if (sg > 0.82 && cx > 0.12 && cx < 0.26 && e > top * 0.3 && e < top * 0.75) {
        vec3 nc = sg > 0.94 ? vec3(0.2, 1., 0.95) : sg > 0.88 ? vec3(1., 0.25, 0.7) : vec3(1., 0.7, 0.2);
        fa = nc * (1.4 + 0.3 * step(0.15, n2(vec2(uT * 9., cell))));
      }
      c = mix(fa, haze * 0.6, (1. - fl) * 0.45);
    }
    if (hc > 0.92) c += vec3(1., 0.1, 0.08) * smoothstep(0.004, 0.0, length(vec2((x - 0.5) * w, e - top))) * step(0.5, fract(uT * 0.7 + cell * 0.3)) * 2.;
  }
  return c;
}
void main(){
  vec2 uv = v * vec2(uRes.x / uRes.y, 1.);
  // Lens drops: a few beads of fluid on your eyes that bend the picture and slide off.
  vec2 duv = vec2(0.);
  if (uLite < 0.5) {
    vec2 g = uv * 5.; vec2 c = floor(g); float r = h2(c);
    float life = fract(uT * 0.6 + r * 7.);
    vec2 ctr = c + 0.5 + vec2(r - 0.5, -life * 0.8) * 0.6;
    float d = length(g - ctr);
    if (r > 0.82 - uSplat * 0.5 && d < (0.22 + uSplat * 0.12) * (1. - life)) duv = (g - ctr) * 0.25;
  }
  uv += duv;
  vec3 dir = normalize(vec3(uv, uFoc));
  dir.yz = rot(-uTilt) * dir.yz;          // your head tipped forward to look down yourself at your feet
  vec3 bdir = dir;                        // the ray in your body's frame, before the view swings and banks
  dir.xy = rot(uRoll) * dir.xy;
  dir.yz = rot(uPitch) * dir.yz;
  dir.xz = rot(uYaw) * dir.xz;
  // The bend: the tube's axis curves away with distance, so bend the ray the other way as it goes.
  vec3 ro = vec3(0., -R * 0.5, 0.);    // your eye up off your chest, head raised to look on down the tube past your feet
  ro.xy = rot(uRoll) * ro.xy;             // you ride up the wall in a bank, the fluid with you
  float a2 = dot(dir.xy, dir.xy), b2 = dot(ro.xy, dir.xy), c2 = dot(ro.xy, ro.xy) - R * R;
  float t = (-b2 + sqrt(max(b2 * b2 - a2 * c2, 0.))) / max(a2, 1e-4);
  vec3 hp = ro + dir * t;
  float z = hp.z, zw = z + uS;
  float ang = atan(hp.y, hp.x);           // -PI/2 is the bottom
  // ── The steel: corrugated ribs, worn, lit by what's near it.
  float rib = sin(zw * 2. * PI / RIB);
  float ribN = cos(zw * 2. * PI / RIB);
  float grime = n2(vec2(ang * 3., zw * 1.3)) * 0.6 + n2(vec2(ang * 11., zw * 6.)) * 0.4;
  vec3 steel = mix(vec3(0.16, 0.18, 0.17), vec3(0.34, 0.36, 0.33), grime) * (0.55 + 0.45 * (0.5 + 0.5 * rib));
  steel += vec3(0.25) * pow(max(ribN, 0.), 8.) * 0.35;            // the lit lip of each rib
  // The fluid's light on the walls: brightest just above its surface.
  // ONE BODY OF GOO: a surface across the tube (cLev deep along dn, tilted by the slosh and heaped fore and aft), and
  // the band on the walls is just where that surface meets them, so the two can't disagree. In a fall it's all round you.
  float cLev = R * 0.5 + 0.075 - uLevel + 0.15 * uGlass;   // (out on the glass run it thins to a stream under you)
  vec2 dn = rot(uRoll + uSlosh) * vec2(0., -1.);
  cLevG = cLev; dnG = dn;
  // (a slug passing climbs the walls with its hump, up to all the way round)
  float fw = max(acos(clamp((cLev - hump(z)) / R, -1., 1.)), mix(0.72, PI + 0.1, uWrap)) + uSplat * 0.35;   // half-width of the band, radians
  float fc = atan(dn.y, dn.x);                                      // its middle: under you, wherever the bank has carried you
  float da = abs(mod(ang - fc + PI, 2. * PI) - PI);
  vec3 vatG = vec3(0.25, 1.0, 0.38);
  vec3 col = steel * (0.18 + 0.9 * exp(-max(da - fw, 0.) * 1.6)) * vec3(0.7, 1.0, 0.75);
  // ── The windows: a small porthole every WIN metres, and the patch of daylight it throws.
  float k0 = floor(zw / WIN);
  float shaft = 0.;
  for (int i = -1; i < 7; i++) {
    float k = k0 + float(i), zk = k * WIN + WIN * 0.5, ak = winAng(k);
    vec2 wd = vec2(abs(mod(ang - ak + PI, 2. * PI) - PI) * R, zw - zk);
    float dw = length(wd);
    col = mix(col, vec3(0.95, 0.98, 1.0) * 1.6, smoothstep(0.17, 0.14, dw));            // the glass
    col += vec3(0.6, 0.65, 0.7) * smoothstep(0.22, 0.17, dw) * (1. - smoothstep(0.17, 0.15, dw)) * 0.8;  // its ring
    // The patch it throws on the far wall, below and opposite it.
    float pa = ak + PI;
    vec2 pd = vec2(abs(mod(ang - pa + PI, 2. * PI) - PI) * R * 0.8, (zw - zk) * 1.3);
    col += vec3(0.75, 0.82, 0.9) * exp(-dot(pd, pd) * 5.) * 0.7;
    // The shaft through the air: the ray's nearest pass to the line from the window across the tube.
    vec3 wp = vec3(cos(ak) * R, sin(ak) * R, zk - uS);
    vec3 wq = vec3(cos(pa) * R, sin(pa) * R, zk - uS + 0.35);
    vec3 sd = normalize(wq - wp);
    vec3 n = cross(dir, sd); float nl = length(n);
    if (nl > 1e-3) {
      float dd = abs(dot(wp - ro, n / nl));
      vec3 n2v = cross(sd, n);
      float tr = dot(wp - ro, n2v) / dot(dir, n2v);
      if (tr > 0. && tr < t) shaft += exp(-dd * dd * 40.) * exp(-tr * 0.12);
    }
  }
  col += vec3(0.7, 0.8, 0.85) * shaft * (0.55 + 0.12 * sin(uT * 9.)) * (1. - uGlass);
  // ── THE GLASS RUN (uGlass): the pipe goes out of the building in glass for a few seconds, and you see where you're
  // going to be born into: Coldwater at night, all round you (night). The glass between has its frames every metre
  // and a half, four thin mullions, the goo's light and the lamps on its inside, and beads of wet on it.
#if STAGE == 0
  if (uGlass > 0.) {
    vec3 U = vec3(rot(uRoll) * vec2(0., 1.), 0.), Fw = vec3(0., 0., 1.), X = cross(U, Fw);   // the world's up, as the goo has it
    vec3 dW = vec3(dot(dir, X), dot(dir, U), dot(dir, Fw));
    dW.xz = rot(uHead) * dW.xz;
    vec3 gc = night(normalize(dW));
    if (uCityOn > 0.) gc = mix(gc, cityAt(normalize(dW)) * 1.15, uCityOn);   // the real city, once its faces are in
    float fr = smoothstep(0.07, 0.03, abs(fract(zw / 1.5) - 0.5) * 1.5);
    float mu = smoothstep(0.035, 0.012, abs(mod(ang + PI * 0.25, PI * 0.5) - PI * 0.25) * R);
    vec3 nW = vec3(-hp.xy / R, 0.);
    float fres = pow(1. - abs(dot(dir, nW)), 4.);
    vec2 bq = vec2(ang * R * 60., zw * 60.);   // beads of wet on the glass
    gc += vec3(0.2, 0.55, 0.32) * fres * 0.45 + vec3(0.6, 0.85, 0.7) * step(0.975, h2(floor(bq))) * smoothstep(0.3, 0.1, length(fract(bq) - 0.5)) * 0.07;
    gc = mix(gc, vec3(0.07, 0.08, 0.08) + vec3(0.3, 0.45, 0.35) * pow(max(ribN, 0.), 4.) * 0.4, max(fr, mu) * 0.92);
    col = mix(col, gc, uGlass);
  }
#endif
  // ── The fluid: a fast green sheet, faster than you, with foam combed along it.
  float inF = smoothstep(fw, fw - 0.06, da);
  if (inF > 0.) {
    float flow = zw * 0.9 - uFlow;
    float streak = n2(vec2(ang * 9., flow * 1.8)) * 0.6 + n2(vec2(ang * 23., flow * 4.)) * 0.4;
    float foam = smoothstep(0.62, 0.85, streak) + smoothstep(fw - 0.18, fw - 0.02, da) * 0.6;
    vec3 fl = mix(vec3(0.05, 0.55, 0.16), vatG, streak) * 1.15;
    fl = mix(fl, vec3(0.75, 1.0, 0.8), clamp(foam, 0., 1.) * 0.55);
    fl += vatG * 0.25 * sin(flow * 6. + ang * 4.) * 0.5;
    col = mix(col, fl, inF * 0.92);
  }
  // ── The light rings: a strip of lamp round the tube every RING metres, lit in the vat's green or a work-light amber,
  // some flickering and one in a while dead. They come at you and strobe past; the glow they throw lies on the walls.
  {
    float kr = floor(zw / RING), dz = zw - (kr + 0.5) * RING, hr = h1(kr * 3.7 + 1.);
    float on = hr < 0.1 ? 0. : (hr < 0.25 ? step(0.4, n2(vec2(uT * 14., kr))) : 1.);
    vec3 rc = hr > 0.7 ? vec3(1.0, 0.62, 0.2) : vec3(0.35, 1.0, 0.75);
    float band = smoothstep(0.09, 0.03, abs(dz)) * (0.6 + 0.4 * step(0.5, fract(ang * 6. / PI)));   // the strip's segments
    float gK = 1. - 0.7 * uGlass;   // (fewer and dimmer out on the glass, so they don't stand in front of the city)
    col = mix(col, rc * 2.2, band * on * gK);
    col += rc * exp(-abs(dz) * 1.6) * 0.32 * on * gK * gK;
  }
  // ── Caustics: the fluid's surface throwing moving light on the steel above it
  if (uLite < 0.5) {
    float cs = n2(vec2(ang * 7. + uT * 1.3, zw * 2.2 - uT * 3.)) * n2(vec2(ang * 5. - uT, zw * 3.1 + uT * 2.));
    col += vatG * pow(cs, 2.) * 0.55 * exp(-max(da - fw, 0.) * 1.2) * (1. - inF) * (1. - 0.8 * uGlass);
  }
  // ── Motes: glowing bits carried in the fluid and the spray, streaming past you, smeared along the tube at speed
  {
    float glow = 0.;
    int NM = uLite > 0.5 ? 8 : 18;
    for (int i = 0; i < 18; i++) {
      if (i >= NM) break;
      float fi = float(i), hm = h1(fi * 13.1 + 2.);
      float zz = mod(fi * 2.3 - uS * (0.35 + hm * 0.4) + uT * 2., 14.) + 0.3;
      float am = fc + (h1(fi * 5.3) - 0.5) * 2. * fw, rr = R * (0.55 + 0.4 * h1(fi * 9.7));
      vec3 mp = vec3(cos(am) * rr, sin(am) * rr, zz);
      vec3 w = mp - ro; float tm = dot(w, dir);
      if (tm <= 0. || tm > t) continue;
      float dm = length(w - dir * tm) / (1. + uSpeed * 0.02);
      glow += exp(-dm * dm * 900. / (1. + tm * 0.3)) * (1.2 / (1. + tm * 0.25));
    }
    col += vec3(0.6, 1., 0.75) * glow;
  }
  // ── Depth: the far tube goes dark, then green as the vat comes up under you in the drop.
  float fog = (1. - exp(-t * 0.16)) * (1. - 0.85 * uGlass);
  vec3 farC = mix(vec3(0.01, 0.025, 0.015), vatG * 0.9, uVat * uVat);
  col = mix(col, farC, fog);
  float r2 = length(uv);
  col += vatG * uVat * uVat * exp(-r2 * r2 * 10.) * 1.6;         // the vat's light at the bottom
  // ── THE LAST STRETCH, into the Clone Facility: the steel gives way to lit glass, rings of light race up past you, a
  // seam of light spirals down the tube, and ahead the vat's iris opens, a bright ring widening to let you through
  if (uVat > 0.) {
    float g = uVat;
    float gz = zw / 1.1, rd = abs(fract(gz) - 0.5);
    float pulse = 0.55 + 0.45 * sin(floor(gz) * 1.7 - uT * 10.);
    float ringL = smoothstep(0.43, 0.5, rd) * pulse;
    float hel = smoothstep(0.9, 1., abs(sin(ang * 3. + zw * 1.6 - uT * 5.)));
    vec3 glassC = vec3(0.12, 0.42, 0.3) + vatG * 0.35 * (0.5 + 0.5 * sin(ang * 5. + zw * 0.7 + uT * 2.));
    float far = exp(-t * 0.08);
    col = mix(col, glassC, g * 0.65 * far);
    col += (vec3(0.6, 1., 0.85) * ringL * 1.4 + vec3(0.8, 1., 0.95) * hel * 0.5) * g * far;
    float iris = exp(-pow((r2 - 0.42 * (1. - g) - 0.04) * 14., 2.));
    col += vec3(0.85, 1., 0.92) * iris * g * 1.1;
    col += vec3(0.9, 1., 0.95) * exp(-r2 * r2 * 60.) * g * g * 1.5;   // the hall's light through it
    // the junctions: every JUNC metres another feed joins from the side, a black mouth in the glass with a lit flange,
    // a tongue of goo spilling in from it, and a heavy collar of steel round the pipe where they meet
    if (uJunc > 0.) {
      float jk = floor(zw / ${JUNC.toFixed(1)}), jz = zw - (jk + 0.5) * ${JUNC.toFixed(1)};
      for (int j = 0; j < 2; j++) {
        float ja = h1(jk * 2.3 + float(j) * 5.1) * 2. * PI;
        if (j == 1 && h1(jk * 9.1) < 0.5) continue;
        vec2 jd = vec2(abs(mod(ang - ja + PI, 2. * PI) - PI) * R, jz);
        float dj = length(jd), hole = smoothstep(0.4, 0.34, dj);
        float flange = smoothstep(0.5, 0.42, dj) * (1. - hole);
        float tongue = smoothstep(0.2, 0., abs(jd.x - 0.05 * sin(jz * 9. + uT * 8.))) * step(0., -jz) * smoothstep(-1.6, -0.2, jz) * step(0.2, jd.x + 0.3);
        col = mix(col, vec3(0.004, 0.018, 0.01), hole * uJunc * far);
        col += vec3(0.55, 1., 0.7) * flange * uJunc * 1.3 * far;
        col = mix(col, vec3(0.35, 0.95, 0.5), tongue * (1. - hole) * 0.6 * uJunc * far);
      }
      float collar = smoothstep(0.22, 0.12, abs(jz - 0.7)) ;
      col = mix(col, vec3(0.2, 0.22, 0.2) * (0.6 + 0.4 * sin(ang * 12.)), collar * 0.8 * uJunc * far);
      col += vec3(1., 0.7, 0.3) * smoothstep(0.04, 0., abs(jz - 0.7)) * uJunc * far * (0.5 + 0.5 * step(0.5, fract(ang * 4. / PI)));
    }
  }
  // Speed lines: streaks raking out from the middle of the view, the faster the more
  float sa = atan(uv.y, uv.x);
  float sl = smoothstep(0.75, 1., n2(vec2(sa * 38., r2 * 1.5 - uT * (2. + uSpeed * 0.5))));
  col += vec3(0.7, 1., 0.85) * sl * smoothstep(0.45, 1.3, r2) * clamp((uSpeed - 6.) / 14., 0., 1.) * 0.35;
  // Speed: a blur of the ribs toward the edge of your eyes.
  col *= 1. - 0.35 * smoothstep(0.6, 1.5, r2) * (0.6 + 0.4 * sin(zw * 2. * PI / RIB * 2.));
  // ── You. The real figure once it's drawn (pipe-body.js, keyed off its magenta); till then a stand-in of capsules.
  // Not laid over yet: the goo in front of you, round you and over you is worked out first (figC, figCov, thF its depth).
  float figCov = 0.;   // how much of this pixel is you
  vec3 figC = vec3(0.);
  float thS = -1.;
  if (uFigOn > 0.) {
    vec4 fg = texture(uFig, (v * 0.5 + 0.5) + duv * 0.05);
    vec3 c8 = fg.rgb * 255.;
    float key = clamp((min(c8.r, c8.b) - c8.g - abs(c8.r - c8.b) * 1.2 - 45.) / 50., 0., 1.);
    figCov = (1. - key) * uFigOn;
    figC = fg.rgb * vec3(0.92, 1.04, 0.95);
  } else if (uFigOn < -0.5)
  // ── The stand-in: marched through a body of capsules, lit green from the fluid under you and by each window as you pass it.
  {
    float bt = 0.05, hit = -1.;
    int N = uLite > 0.5 ? 28 : 48;
    for (int i = 0; i < 48; i++) {
      if (i >= N) break;
      float dd = body(bdir * bt - vec3(0., 0.27 + 0.2, 0.2));
      if (dd < 0.0015) { hit = bt; break; }
      bt += dd;
      if (bt > 2.4) break;
    }
    if (hit > 0.) {
      vec3 bp = bdir * hit - vec3(0., 0.27 + 0.2, 0.2), bn = bodyN(bp);
      vec3 skin = vec3(0.62, 0.46, 0.38);
      float fromFluid = clamp(-bn.y * 0.7 + 0.35, 0., 1.);                 // the green from underneath
      float winL = pow(0.5 + 0.5 * sin(uS / WIN * 2. * PI + 1.3), 6.);   // a window passing over
      float rim = pow(1. - max(dot(bn, -bdir), 0.), 3.);
      vec3 bc = skin * (0.4 + vatG * fromFluid * (0.7 + uDrop) + vec3(0.8, 0.85, 0.9) * winL * max(bn.y, 0.) * 0.7);
      bc += vatG * rim * 0.35 + vec3(0.9) * pow(max(dot(reflect(bdir, bn), normalize(vec3(0.3, 1., 0.6))), 0.), 40.) * 0.18;   // wet
      figC = mix(bc, farC, 1. - exp(-hit * 0.05));
      figCov = 1.; thS = hit;
    }
  }
  // how far along this ray you are (the capsules stand in for the drawn figure's depth). Where they miss the drawn body,
  // it's read off the screen: you run from your chest at the bottom of the view out to your feet near its middle
  float thF = 1e3;
  bool needDepth = uSurf > 0.01 || uRush > 0.01 || uSplat > 0.01 || uOut > 0.;
  if (figCov > 0.01 && needDepth) { thF = thS > 0. ? thS : bodyHit(bdir, uLite > 0.5 ? 24 : 40); if (thF < 0.) thF = mix(0.35, 1.8, smoothstep(-1., 0.1, v.y)); }
  // ── IN THE GOO: the pipe's goo as a body (gooF), lit, marched. Above it you see its top: streaked, foaming at the
  // steel, its rolls catching the ring lights, a slug's back running away down the bore with froth on its crest. When a
  // slug goes over you you're in it: everything is seen through the goo, its underside a bright skin overhead.
  float gooOn = max(uSurf, uRush), inGooT = 0.;
#if STAGE == 0
  if (gooOn > 0.01) {
    float g0 = gooF(ro);
    bool inGoo = g0 > 0.;
    float tsG = gooHit(ro, dir, min(t, 14.), inGoo ? -1. : 1., uLite > 0.5 ? 26 : 44);
    vec3 Lk = normalize(vec3(-dn * 0.8, 0.6));   // the light the tube gives it: the rings ahead and the windows over you
    if (!inGoo && tsG > 0.) {
      vec3 P = ro + dir * tsG, N = -gooGrad(P);
      float flow = P.z * 1.2 - uFlow * 1.05, ax = dot(P.xy, vec2(-dn.y, dn.x));
      float st = n2(vec2(ax * 12., flow * 3.)) * 0.6 + n2(vec2(ax * 27., flow * 7.)) * 0.4;
      float hk = uRushH > 0.01 ? hump(P.z) / uRushH : 0.;
      vec3 bodyC = mix(vec3(0.03, 0.32, 0.11), vatG * 0.95, st) * (0.8 + 0.5 * hk);     // thicker where the slug is, and lit through
      float fres = 0.04 + 0.96 * pow(1. - max(dot(N, -dir), 0.), 5.);
      vec3 rr = reflect(dir, N);
      vec3 env = mix(vec3(0.06, 0.1, 0.08), vec3(0.55, 1., 0.75), pow(max(dot(rr, Lk), 0.), 3.));
      float spec = pow(max(dot(rr, Lk), 0.), 48.) * 0.7 + pow(max(dot(rr, Lk), 0.), 400.) * 1.6;
      vec3 surf = bodyC * (0.55 + 0.6 * max(dot(N, Lk), 0.)) + vatG * 0.18;
      vec3 tintC = surf;   // what of you is under it takes its colour, not its highlights
      surf = mix(surf, env, fres * 0.7) + vec3(0.85, 1., 0.9) * spec;
      // froth: combed streaks on top, where it climbs the steel, and on a slug's steep front and crest
      float steep = 1. - abs(dot(N, vec3(-dn, 0.)));
      float froth = smoothstep(0.66, 0.9, st) * 0.45 + smoothstep(R - 0.08, R, length(P.xy)) * 0.5 + smoothstep(0.35, 0.8, steep) * hk * (0.5 + 0.5 * n2(vec2(ax * 9., flow * 4.)));
      surf = mix(surf, vec3(0.72, 1., 0.8), clamp(froth, 0., 0.85));
      surf = mix(surf, farC, 1. - exp(-tsG * 0.16));
      col = mix(col, surf, 0.95 * gooOn);
      // you, lying in it: what of you is past the surface is in the goo, with a wet line round you where it meets you
      if (figCov > 0.01) {
        float under = thF - tsG;
        if (under > 0.) figC = mix(figC, tintC * 0.85, clamp(0.32 + under * 7., 0., 0.72) * gooOn);
        figC = mix(figC, vec3(0.75, 1., 0.82), smoothstep(0.018, 0., abs(under)) * 0.7 * gooOn);
      }
    }
    if (inGoo) {
      // under a slug: its body all round you, streaming past, the steel and you seen through it, its skin overhead
      float sa2 = atan(uv.y, uv.x);
      vec3 gin = mix(vec3(0.03, 0.34, 0.12), vatG * 0.75, 0.5 + 0.5 * n2(vec2(sa2 * 5., length(uv) * 2. - uT * 9.)));
      float fl = tsG > 0. ? tsG : t;
      col = mix(col, gin, 1. - exp(-fl * 0.95));
      inGooT = 1.;
      if (tsG > 0.) {
        vec3 P = ro + dir * tsG, N = gooGrad(P);   // into the air, seen from under
        float cosI = abs(dot(N, dir));
        col += vec3(0.6, 1., 0.7) * (0.25 + 0.5 * smoothstep(0.5, 0.15, cosI)) * exp(-tsG * 1.5) * (0.6 + 0.4 * n2(P.xy * 7. + uT * 2.));
      }
      if (figCov > 0.01) figC = mix(figC, gin, 1. - exp(-min(thF, fl) * 0.95));
    }
  }
#endif
  // ── OUT OF THE PIPE AND INTO THE VAT, in 3-D (vatH). Out of the pipe's foot you drop through the air inside the vat's
  // glass, its surface coming up at you lit from under. Your feet go in and the goo comes up your legs; a crown of it
  // rises round you and you go down into the pocket your body punched, its walls round you, till it closes over your
  // head. Then you're in it: bubbles and specks in the goo all round, rising past you, shafts of light coming down
  // through it from a surface you can see overhead if the hit's turned you that way.
  float vatIn = 0.;   // how much of the picture is the vat's goo from inside (the bubbles and specks go over you then)
#if STAGE == 1
  if (uOut > 0.) {
    vec3 vd = dir;
    bool under = vatF(vec3(0.)) > 0.;
    vec3 vc;
    float tv = vatHit(vd, under ? -1. : 1., uLite > 0.5 ? 32 : 56);
    if (!under) {
      vc = vec3(0.01, 0.03, 0.025) + vatG * 0.05 * (0.5 + 0.5 * vd.y);               // the hall out past the glass
      // the vat's glass: a cylinder round you, lit seams and rim rings running up it as you fall
      float a3 = dot(vd.xy, vd.xy), tc = 1.6 / sqrt(max(a3, 1e-4));
      vec3 cp = vd * tc; float ca = atan(cp.y, cp.x);
      float seam = smoothstep(0.96, 1., abs(cos(ca * 4.)));
      float hoop = smoothstep(0.08, 0., abs(fract((cp.z + uT * 6.) / 1.4) - 0.5) - 0.4);
      vec3 glassW = vec3(0.05, 0.2, 0.17) + vec3(0.5, 1., 0.85) * (seam * 0.6 + hoop * 0.5);
      vc = mix(vc, glassW, step(0.001, cp.z) * step(cp.z, max(uZs, 0.)) * 0.8);
      if (tv > 0. && length((vd * tv).xy) < 1.6) {
        vec3 P = vd * tv, N = -vatGrad(P);   // out of the goo, toward you
        float r = length(P.xy);
        float fres = 0.04 + 0.96 * pow(1. - max(dot(N, -vd), 0.), 5.);
        vec3 Lh = normalize(vec3(0.3, 0.2, -1.));                                  // the hall's lamps, over you
        vec3 rr = reflect(vd, N);
        float spec = pow(max(dot(rr, Lh), 0.), 60.) * 0.9 + pow(max(dot(rr, Lh), 0.), 500.) * 1.8;
        // lit from under: brightest in the middle under you, the thin crown and pocket walls glowing through
        float thin = clamp(-(P.z - uZs) * 2.5, 0., 1.) + clamp((P.z - uZs) * 1.2, 0., 1.) * 0.6;
        // (round the wall by its direction, not its angle: an angle has a seam, and pinches to a star in the middle)
        vec2 pr = P.xy / max(length(P.xy), 0.05);
        float run = n2(pr * 3.2 + vec2(0., P.z * 3. - uT * 3.5)) * 0.6 + n2(pr * 8. + vec2(P.z * 7. - uT * 6., 0.)) * 0.4;   // goo sliding down the walls round you
        vec3 sc = mix(vec3(0.05, 0.42, 0.14), vec3(0.6, 1., 0.55), 0.2 + 0.3 * n2(P.xy * 7. - uT * 1.5) + 0.35 * thin + 0.35 * run * thin);
        sc *= 0.55 + 0.65 * max(dot(N, Lh), 0.);
        sc = mix(sc, vec3(0.8, 1., 0.75), smoothstep(0.7, 0.92, run) * thin * 0.5);
        sc += vec3(0.8, 1., 0.85) * exp(-r * r * 3.) * 0.35 * smoothstep(0.2, 2.5, uZs);
        sc = mix(sc, vec3(0.1, 0.16, 0.13) + vec3(0.6, 0.9, 0.7) * pow(max(dot(rr, Lh), 0.), 4.), fres * 0.6) + vec3(0.9, 1., 0.92) * spec;
        sc = mix(sc, vec3(0.75, 1., 0.8), smoothstep(-0.18, -0.4, P.z - uZs) * 0.6);   // froth on the crown's lip
        vc = mix(vc, sc * (0.75 + 0.35 * uOut), 1. - smoothstep(1.4, 1.6, r));
        // your legs going in: what's past the surface is in the goo, with a bright collar of it where they go through
        if (figCov > 0.01) {
          float sub = thF - tv;
          if (sub > 0.) figC = mix(figC, sc * 0.8, clamp(0.4 + sub * 4., 0., 0.85));
          figC = mix(figC, vec3(0.78, 1., 0.84), smoothstep(0.03, 0., abs(sub)) * 0.8);
        }
      }
    } else {
      // in it
      float deep = 1. - smoothstep(0.5, 2.6, uImp);
      float up = -vd.z;
      vc = mix(vec3(0.012, 0.11, 0.04), vec3(0.2, 0.68, 0.3), smoothstep(-0.7, 1., up));
      vc *= mix(1., 0.6, deep * 0.6);
      if (tv > 0.) {
        // the surface overhead: the hall's light through Snell's window, the rest a dim green mirror of the deep
        vec3 P = vd * tv, Ns = vatGrad(P);
        float win = smoothstep(0.6, 0.72, abs(dot(vd, Ns)));
        vec3 sc = mix(vec3(0.06, 0.36, 0.14), vec3(0.75, 1., 0.8) * 1.3, win) * (0.75 + 0.5 * n2(P.xy * 6. + uT));
        vc = mix(vc, sc, exp(-tv * 0.6));
      }
      // shafts of light down through the goo, sampled along the ray, so they stand in it and slide past as you turn
      float sh = 0.;
      int NSH = uLite > 0.5 ? 5 : 9;
      for (int i = 0; i < 9; i++) {
        if (i >= NSH) break;
        vec3 p = vd * (0.2 + float(i) * 0.34);
        float dep = p.z - uZs;
        if (dep < 0.) break;
        sh += pow(n2((p.xy - vec2(0.25, 0.15) * dep) * 1.8 + vec2(uT * 0.12, -uT * 0.09)), 5.) * exp(-dep * 0.7);
      }
      vc += vec3(0.55, 1., 0.6) * sh * 0.55 * (1. - deep * 0.5);
      float cl = 0.;
      for (int i = 0; i < 4; i++) { vec3 p = vd * (0.5 + float(i) * 0.7); cl += n2(p.xy * 1.6 + vec2(p.z * 0.9, uT * 0.07)) * n2(p.yx * 2.3 - p.z * 0.6 + uT * 0.05); }
      vc *= 0.7 + 0.45 * cl;
      if (figCov > 0.01) figC = mix(figC * vec3(0.7, 1.05, 0.75), vc, 1. - exp(-thF * 0.9));
      vatIn = 1.;
    }
    col = mix(col, vc, uOut);
  }
#endif
  // ── You, over what's behind you
  col = mix(col, figC, figCov);
  float near = figCov > 0.5 ? thF : uOut > 0.5 ? 1e3 : t;   // (out of the pipe its walls are behind you)   // the nearest solid thing along this ray: anything in the goo in front of it shows
  // ── A SPLASH THROUGH A BEND: drops of goo thrown up off the outer wall, over you and back down the pipe. Real drops:
  // each a fat bead with a smaller one stretched behind it, lit and glossy, flung on an arc and pulled back down.
#if STAGE == 0
  if (uSplat > 0.01 && uSplatT >= 0.) {
    vec3 dc = vec3(0.); float best = near, got = 0.;
    int ND = uLite > 0.5 ? 6 : 12;
    for (int i = 0; i < 12; i++) {
      if (i >= ND) break;
      float fi = float(i), hs = h1(fi * 7.13 + uSplatN * 3.1);
      float tau = uSplatT - hs * 0.18;
      if (tau < 0. || tau > 1.4) continue;
      float a0 = fc + uSplatSide * (0.5 + 0.9 * h1(fi * 3.7 + uSplatN));
      vec3 p0 = vec3(cos(a0) * R * 0.86, sin(a0) * R * 0.86, 0.4 + 2.6 * h1(fi * 5.9 + uSplatN));
      vec3 vel = vec3(-p0.xy * (1.6 + 1.4 * h1(fi * 2.2 + uSplatN)), -(1.2 + 2.2 * h1(fi * 8.3 + uSplatN)));
      vec3 c = p0 + vel * tau + vec3(dn, 0.) * 2.5 * tau * tau;
      float r = (0.02 + 0.05 * h1(fi * 4.4 + uSplatN)) * (1. - smoothstep(0.9, 1.4, tau));
      for (int k = 0; k < 2; k++) {
        vec3 ck = k == 0 ? c : c - normalize(vel + vec3(dn, 0.) * 5. * tau) * r * 1.6;
        float rk = k == 0 ? r : r * 0.6;
        float th = sph(ro, dir, ck, rk);
        if (th > 0. && th < best) {
          best = th; got = 1.;
          vec3 N = normalize(ro + dir * th - ck);
          float fres = pow(1. - max(dot(N, -dir), 0.), 3.);
          vec3 L = normalize(vec3(-dn * 0.8, 0.6));
          // thick lime goo, not glass: lit through from the side away from you, a wet rim and a hard highlight
          float through = 0.5 + 0.5 * dot(N, vec3(dn, 0.));
          dc = mix(vec3(0.1, 0.55, 0.12), vec3(0.62, 1., 0.35), through * 0.8 + 0.2 * n2(N.xy * 6. + uT));
          dc += vec3(0.8, 1., 0.6) * fres * 0.35 + vec3(1.) * pow(max(dot(reflect(dir, N), L), 0.), 40.) * 0.9;
          dc = mix(dc, farC, 1. - exp(-th * 0.16));
        }
      }
    }
    col = mix(col, dc, got);
  }
#endif
  // ── IN THE VAT: bubbles rising past you, round, with a bright rim and a fleck of the light on top, thick in the
  // churn after the hit and thinning; and specks of whatever's in the goo, hung in it all round, so it has depth
#if STAGE == 1
  if (vatIn > 0.) {
    float deep = 1. - smoothstep(0.5, 2.6, uImp);
    vec3 bc = vec3(0.); float best = near, got = 0., ga = 0.;
    int NB = uLite > 0.5 ? 20 : 40;
    for (int i = 0; i < 40; i++) {
      if (i >= NB) break;
      float fi = float(i), hb = h1(fi * 7.31 + 3.);
      if (hb > 0.55 + deep * 0.45) continue;                               // fewer once the churn settles
      float rise = 0.35 + h1(fi * 2.9) * 0.4 + deep * 0.9;
      float wz = 3.2 - mod(h1(fi * 5.7) * 3.2 + uT * rise, 3.2);          // depth in the vat, rising to the surface
      float an = h1(fi * 11.3) * 6.2832 + sin(uT * 1.7 + fi) * 0.25, rad = 0.12 + 1.2 * h1(fi * 13.7);
      vec3 c = vec3(cos(an) * rad, sin(an) * rad, wz + uZs);
      float r = (0.01 + 0.035 * h1(fi * 17.1)) * (1. + 0.4 * deep) * (1. + 0.12 * sin(uT * 9. + fi));
      float th = sph(vec3(0.), dir, c, r);
      if (th > 0. && th < best) {
        best = th; got = 1.;
        vec3 N = normalize(dir * th - c);
        float rim = pow(1. - abs(dot(N, -dir)), 2.2);
        float hl = pow(max(dot(reflect(dir, N), vec3(0., 0., -1.)), 0.), 30.);
        bc = col * 1.15 + vec3(0.7, 1., 0.75) * rim * 0.9 + vec3(1.) * hl * 0.9;
        ga = 0.3 + 0.65 * rim;
      }
    }
    col = mix(col, bc, got * ga);
    float sp = 0.;
    int NM = uLite > 0.5 ? 16 : 40;
    for (int i = 0; i < 40; i++) {
      if (i >= NM) break;
      float fi = float(i);
      vec3 c = vec3((h1(fi * 3.3) - 0.5) * 2.4, (h1(fi * 4.9) - 0.5) * 2.4, 0.15 + h1(fi * 6.1) * 2.6);
      c += vec3(sin(uT * 0.5 + fi), cos(uT * 0.4 + fi * 1.3), -uT * 0.08) * 0.08;
      float tm = dot(c, dir);
      if (tm <= 0.05 || tm > near) continue;
      float dm = length(c - dir * tm);
      sp += exp(-dm * dm * 60000. / (1. + tm * 4.)) * 1.1 / (1. + tm * 0.5);
    }
    col += vec3(0.75, 1., 0.7) * sp;
  }
#endif
  // ── INSIDE A SLUG: bubbles and specks carried in it, streaming past you on down the pipe faster than you go
#if STAGE == 0
  if (inGooT > 0.) {
    vec3 bc = vec3(0.); float best = near, got = 0., ga = 0.;
    int NB = uLite > 0.5 ? 14 : 28;
    for (int i = 0; i < 28; i++) {
      if (i >= NB) break;
      float fi = float(i);
      float an = h1(fi * 11.3) * 6.2832, rad = R * (0.15 + 0.7 * h1(fi * 13.7));
      vec3 c = vec3(cos(an) * rad, sin(an) * rad, mod(h1(fi * 5.7) * 6. + uT * (2.5 + 2. * h1(fi * 2.9)), 6.) - 1.);
      if (gooF(c) < 0.) continue;                                        // only where the goo is
      float r = 0.006 + 0.022 * h1(fi * 17.1);
      float th = sph(ro, dir, c, r);
      if (th > 0. && th < best) {
        best = th; got = 1.;
        vec3 N = normalize(ro + dir * th - c);
        float rim = pow(1. - abs(dot(N, -dir)), 2.2);
        bc = col * 1.15 + vec3(0.7, 1., 0.75) * rim * 0.9 + vec3(1.) * pow(max(dot(reflect(dir, N), vec3(-dn, 0.)), 0.), 30.) * 0.8;
        ga = 0.3 + 0.65 * rim;
      }
    }
    col = mix(col, bc, got * ga);
  }
#endif
  // gobs of it on your eyes as you go in: on the lens, not in the world, sliding off slowly
#if STAGE == 1
  if (uImp >= 0. && uImp < 1.6) {
    float crA = 1. - smoothstep(0.35, 1.5, uImp), dr = 0.;
    for (int i = 0; i < 10; i++) { float fi = float(i); vec2 c = vec2(h1(fi * 3.1) * 3.2 - 1.6, h1(fi * 7.7) * 1.6 - 0.6 - uImp * (0.15 + h1(fi) * 0.25)); dr += smoothstep(0.11, 0.05, length((uv - c) * vec2(1., 0.7))); }
    col = mix(col, col * 1.1 + vec3(0.08, 0.16, 0.08), clamp(dr, 0., 1.) * crA * 0.5);
  }
#endif
  col = mix(col, vec3(0.92, 1., 0.95), uFlash);   // the white of the hit
  col *= uFade;
  col = col / (1. + col * 0.35);
  o = vec4(pow(col, vec3(0.92)), 1.);
}`;

// THE STAND-IN TUBE: a few lines of the same pipe (its ribs, its lamps, the goo along the bottom, the vat's light at the
// foot of the drop), drawn on the same uniforms for as long as the ride's own program is still compiling. It compiles
// in a moment where the ride's takes seconds through Direct3D with a cold cache, so the ride is never a black screen.
const FB_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform vec2 uRes; uniform float uT, uS, uYaw, uPitch, uRoll, uFoc, uVat, uWrap, uFade, uSpeed, uZs;
const float R = 0.9, PI = 3.14159265, RIB = 0.32, RING = 7.;
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
void main(){
  vec3 d = normalize(vec3(v * vec2(uRes.x / uRes.y, 1.), uFoc));
  d.xy = rot(uRoll) * d.xy; d.yz = rot(uPitch) * d.yz; d.xz = rot(uYaw) * d.xz;
  vec2 ro = rot(uRoll) * vec2(0., -R * 0.5);
  float a = dot(d.xy, d.xy), b = dot(ro, d.xy), c = dot(ro, ro) - R * R;
  float t = (-b + sqrt(max(b * b - a * c, 0.))) / max(a, 1e-4);
  vec3 h = vec3(ro, 0.) + d * t;
  vec2 dn = rot(uRoll) * vec2(0., -1.);   // the goo stays under you as you bank
  float z = h.z + uS, ang = atan(h.y, h.x), da = abs(mod(ang - atan(dn.y, dn.x) + PI, 2. * PI) - PI);
  float rib = 0.5 + 0.5 * sin(z * 2. * PI / RIB);
  vec3 col = mix(vec3(0.05, 0.07, 0.06), vec3(0.2, 0.23, 0.2), rib) * (0.35 + 0.65 * exp(-da * 0.9));
  float fw = mix(0.75, PI + 0.1, uWrap);
  col = mix(col, vec3(0.12, 0.55, 0.2) * (0.7 + 0.3 * sin(z * 3. - uT * 9. + ang * 4.)), smoothstep(fw, fw - 0.08, da));
  float rg = abs(fract(z / RING) - 0.5) * RING;
  col += vec3(0.35, 1., 0.5) * exp(-rg * rg * 30.) * 0.9;
  col = mix(col, mix(vec3(0.01, 0.025, 0.015), vec3(0.25, 1., 0.38) * 0.9, uVat * uVat), 1. - exp(-t * 0.16));
  col += vec3(0.25, 1., 0.38) * uVat * uVat * exp(-dot(v, v) * 10.) * 1.6;
  if (uZs < 0.) col = mix(col, vec3(0.1, 0.4, 0.16), 0.85);
  o = vec4(pow(col * uFade, vec3(0.92)), 1.);
}`;
// attribute 0 is the full-screen triangle's corner, bound before the link (and so part of the program's key)
const BIND = [[0, 'p']];
// ⚠ TWO PROGRAMS OUT OF ONE SOURCE: STAGE 0 is the pipe (the glass run, the goo marched, the splashes, a slug's insides)
// and STAGE 1 the vat (the drop into it, its surface marched, its bubbles, the gobs on your eyes). Through Direct3D a
// shader's compile grows much faster than its length: all of it in one was 38 s cold on a fast card, and the vat's part
// alone was most of that. Each half is compiled side by side, and the ride swaps to the vat's just before the pipe's foot.
const stageFs = (n) => FS.replace('precision highp float;', 'precision highp float;\n#define STAGE ' + n);
const FS_STAGE = [stageFs(0), stageFs(1)];
const S_VAT_PROG = S_FOOT - 0.25;   // ride seconds: the vat's program from here (outK is 0 till S_FOOT - 0.15)
// The ride's programs belong to their own scene, 'pipe', compiled long before you climb in (warmPipeShaders), so when
// the ride builds them the browser has them in its cache.
for (const fs of [...FS_STAGE, FB_FS]) declareProgram(VS, fs, BIND, { scenes: ['pipe'] });

let _live = null;

function injectCss() {
  if (document.getElementById('pipe-slide-css')) return;
  const s = document.createElement('style');
  s.id = 'pipe-slide-css';
  s.textContent = PS_CSS;
  document.head.appendChild(s);
}

// linked but not asked whether it worked: asking blocks till the driver's done, so a warm-up (warmPipeSlide) leaves it
// to compile in the background (KHR_parallel_shader_compile) and the ride asks when it starts
function startProgram(gl, fs) {
  gl.getExtension('KHR_parallel_shader_compile');
  return coreStart(gl, VS, fs, BIND);
}
// ⚠ NEVER WAIT ON THE DRIVER. A status query waits for the compile, and through Direct3D with a cold cache the ride's
// program is 7 to 12 s on a fast card: the ride once asked as it set off, and froze the page through the start of the
// ride. This only asks once the driver says it's done (KHR_parallel_shader_compile): the program, null while it's still
// compiling, false if it failed.
function programNow(gl, p) {
  if (!p || gl.isContextLost()) return false;
  if (!programsSettled(gl, [p])) return null;
  if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
  console.error('[pipe-slide] link:', gl.getProgramInfoLog(p));
  return false;
}
// THE SHADERS, MINUTES AHEAD: a room with the pipe's mouth in it (freelook-view.js, on the way in) compiles the ride's
// programs and the vat hall's (gl/room-vat.js) off to the side, so neither is compiled cold as the ride starts or as you
// land. Once a page.
let _shaders = null;
export function warmPipeShaders() {
  _shaders ||= import('./gl/room-vat.js').catch(() => null).then(() => warmScenes(['pipe', 'vat']));
  return _shaders;
}

// THE WARM-UP. The ride used to build its shader and your figure's whole renderer on its first frame, and hitched as it
// set off. The climb into the mouth (freelook-view.js owPipeEnter) calls this nearly five seconds ahead, so both are
// ready when the ride starts; a warm-up nobody takes is thrown away after a minute.
let _warm = null;
const isLite = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
export function warmPipeSlide(o = {}) {
  if (_warm) return;
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false });
  let prog = null;
  try { if (gl) prog = FS_STAGE.map((fs) => startProgram(gl, fs)); } catch { prog = null; }
  const sc = isLite() ? 0.4 : 0.5, sex = o.sex === 'female' ? 'female' : 'male';
  const W = { cv, gl, prog, sex, body: null, timer: 0 };
  W.body = createPipeBody({ look: o.look, sex, you: o.you, width: Math.round(innerWidth * sc), height: Math.round(innerHeight * sc), gl })
    .then((b) => {
      // drawn a few times off screen so its programs compile now, not on the ride's first frames
      if (b) { const t1 = performance.now() + 4000; let drew = false; const kick = () => { if (_warm !== W || drew || performance.now() > t1) return; drew = b.drawable; try { b.frame({ sway: 0, brace: 0, knee: 0.1, up: 0, tilt: TILT, lift: 0, fov: FOV, window: 0, green: 0.5 }); } catch { return; } requestAnimationFrame(kick); }; kick(); }
      return b;
    }).catch(() => null);
  W.timer = setTimeout(() => { if (_warm !== W) return; _warm = null; W.body.then((b) => b?.dispose()); gl?.getExtension('WEBGL_lose_context')?.loseContext(); }, 60000);
  _warm = W;
}
function takeWarm(sex) {
  const W = _warm;
  _warm = null;
  if (!W) return null;
  clearTimeout(W.timer);
  if (!W.gl || W.gl.isContextLost() || !W.prog || W.sex !== (sex === 'female' ? 'female' : 'male')) { W.body.then((b) => b?.dispose()); W.gl?.getExtension('WEBGL_lose_context')?.loseContext(); return null; }
  return W;
}

// ── Sound: SIREN one-shots (audio-engine.js `playSfx`). ──
const NZ = (type, hz, q, a, d, s, r, gain, delay = 0) => ({ waveform: 'noise', noiseMix: 1, filter: { type, freq: hz, q }, adsr: { a, d, s, r }, gain, ...(delay ? { delay } : {}) });
function sfx(id, duration, layers, gain = 1) {
  const A = window.AudioEngine;
  if (!A?.playSfx) return;
  try { A.playSfx({ id, category: 'sfx', priority: 6, config: { duration, layers } }, gain); } catch { /* no audio */ }
}
function rideSound(sec) {
  const k = sec / RIDE_S, slide = sec * T_DROP, drop = sec * (T_SPLASH - T_DROP);
  // The shaft: a falling roar that climbs as you pick up speed, cut off as the bend catches you.
  const fall = (S_CATCH - S_GO) * k;
  sfx('pipe-shaft', fall, [NZ('highpass', 900, 0.5, fall * 0.7, 0, 1, 0.15, 0.09, S_GO * k), NZ('lowpass', 500, 0.7, 0.4, 0, 1, 0.15, 0.1, S_GO * k),
    { waveform: 'sawtooth', freq: 55, pitchBend: { to: 150, time: fall }, filter: { type: 'lowpass', freq: 380, q: 1 }, adsr: { a: 0.4, d: 0, s: 1, r: 0.15 }, gain: 0.025, delay: S_GO * k }]);
  // The rush of fluid round you, and the tube's low roar.
  sfx('pipe-rush', slide, [NZ('lowpass', 900, 0.7, 0.5, 0, 1, 0.6, 0.09), NZ('bandpass', 2400, 0.6, 0.8, 0, 1, 0.6, 0.025),
    { waveform: 'sine', freq: 46, adsr: { a: 0.6, d: 0, s: 1, r: 0.6 }, gain: 0.04 }]);
  // The drop: the roar opens up and climbs.
  sfx('pipe-drop', drop, [NZ('highpass', 1200, 0.5, drop * 0.8, 0, 1, 0.2, 0.08, slide - 0.3), NZ('lowpass', 600, 0.7, 0.3, 0, 1, 0.2, 0.09, slide - 0.3),
    { waveform: 'sawtooth', freq: 70, pitchBend: { to: 160, time: drop }, filter: { type: 'lowpass', freq: 400, q: 1 }, adsr: { a: 0.3, d: 0, s: 1, r: 0.2 }, gain: 0.02, delay: slide - 0.3 }]);
}
// The final fall's own sounds, on top of the drop's roar: a whistle climbing as you go faster, and the muffled bed you
// hear once the goo's shut over your head
function fallSound(sec) {
  const k = sec / RIDE_S, d = (S_FOOT - S_DROP) * k;
  sfx('pipe-whistle', d + 0.2, [{ waveform: 'sine', freq: 420, pitchBend: { to: 1500, time: d }, filter: { type: 'bandpass', freq: 1200, q: 2 }, adsr: { a: d * 0.6, d: 0, s: 1, r: 0.12 }, gain: 0.03, delay: S_DROP * k },
    NZ('bandpass', 2600, 3, d * 0.8, 0, 1, 0.1, 0.05, S_DROP * k)]);
  const u = (RIDE_S - S_SPLASH) * k + 1;
  sfx('pipe-under', u, [NZ('lowpass', 240, 1.2, 0.5, 0, 1, 0.8, 0.12, S_SPLASH * k + 0.25),
    { waveform: 'sine', freq: 38, adsr: { a: 0.6, d: 0, s: 1, r: 0.8 }, gain: 0.07, delay: S_SPLASH * k + 0.25 }]);
}
// The glass run: the wind outside the glass, and a chord that swells as the city opens out round you and dies away as
// the pipe goes back in
function glassSound(sec) {
  const k = sec / RIDE_S, at = S_GLASS[0] * k, d = (S_GLASS[1] - S_GLASS[0]) * k;
  const tone = (f, g, w = 'sine') => ({ waveform: w, freq: f, filter: { type: 'lowpass', freq: 1800, q: 0.5 }, adsr: { a: d * 0.35, d: 0, s: 1, r: d * 0.45 }, gain: g, delay: at });
  sfx('pipe-glass', d * 1.5, [NZ('bandpass', 700, 0.6, d * 0.3, 0, 1, d * 0.4, 0.05, at), NZ('highpass', 4200, 0.5, d * 0.4, 0, 1, d * 0.3, 0.012, at),
    tone(73.4, 0.05), tone(146.8, 0.025, 'triangle'), tone(220, 0.018, 'triangle'), tone(277.2, 0.012), tone(329.6, 0.012), tone(440, 0.008)]);
}
// a junction whipping past: a hollow steel thunk and the gush of the feed coming in
function junction() {
  sfx('pipe-junction', 0.4, [{ waveform: 'sine', freq: 140 + Math.random() * 40, pitchBend: { to: 90, time: 0.2 }, adsr: { a: 0.002, d: 0.22, s: 0, r: 0.08 }, gain: 0.09 },
    NZ('bandpass', 900, 1.5, 0.003, 0.18, 0, 0.1, 0.08), NZ('highpass', 3000, 0.7, 0.01, 0.25, 0, 0.1, 0.04, 0.05)]);
}
// out of the pipe's foot: the tube's roar cut off into the open air of the vat with a hollow pop
function footPop() {
  sfx('pipe-foot', 0.7, [{ waveform: 'sine', freq: 110, pitchBend: { to: 55, time: 0.3 }, adsr: { a: 0.002, d: 0.35, s: 0, r: 0.1 }, gain: 0.12 },
    NZ('lowpass', 1400, 0.8, 0.002, 0.25, 0, 0.15, 0.1), NZ('highpass', 1800, 0.6, 0.05, 0.5, 0, 0.3, 0.05, 0.05)]);
}
// a bubble blip under the goo, dull and low
function gulp() {
  const f = 110 + Math.random() * 140;
  sfx('pipe-gulp', 0.3, [{ waveform: 'sine', freq: f, pitchBend: { to: f * 2.2, time: 0.09 }, filter: { type: 'lowpass', freq: 600, q: 2 }, adsr: { a: 0.004, d: 0.1, s: 0, r: 0.05 }, gain: 0.08 }]);
}
function clack(g) {
  sfx('pipe-clack', 0.05, [NZ('bandpass', 1500 + Math.random() * 900, 3, 0.001, 0.05, 0, 0.03, 0.05 * g),
    { waveform: 'sine', freq: 260 + Math.random() * 80, adsr: { a: 0.001, d: 0.08, s: 0, r: 0.04 }, gain: 0.03 * g }]);
}
function slosh() {
  sfx('pipe-slosh', 0.3, [NZ('bandpass', 700 + Math.random() * 500, 1.2, 0.04, 0.35, 0, 0.2, 0.06)]);
}
function splash() {
  sfx('pipe-splash', 0.8, [NZ('lowpass', 2600, 0.6, 0.004, 0.9, 0, 0.6, 0.16), NZ('bandpass', 5200, 0.8, 0.002, 0.3, 0, 0.2, 0.06),
    { waveform: 'sine', freq: 70, pitchBend: { to: 38, time: 0.4 }, adsr: { a: 0.003, d: 0.5, s: 0, r: 0.2 }, gain: 0.12 },
    NZ('lowpass', 420, 0.8, 0.3, 1.0, 0, 0.6, 0.05, 0.35),
    // thick: a deep gulp as it takes you, and the goo shutting over your head a beat later
    { waveform: 'sine', freq: 150, pitchBend: { to: 45, time: 0.35 }, filter: { type: 'lowpass', freq: 500, q: 4 }, adsr: { a: 0.01, d: 0.4, s: 0, r: 0.15 }, gain: 0.1, delay: 0.05 },
    NZ('lowpass', 300, 3, 0.02, 0.5, 0, 0.3, 0.08, 0.3),
    { waveform: 'sine', freq: 90, pitchBend: { to: 180, time: 0.12 }, adsr: { a: 0.005, d: 0.12, s: 0, r: 0.05 }, gain: 0.05, delay: 0.45 }]);
}

// The turns: the tube's heading off the straight, radians, at fraction f of the ten seconds of bends. Long sweeps one
// way and another, tightening, with an S near the middle; then it straightens to pitch over.
function heading(f) {
  return 0.36 * Math.sin(f * 15.5) + 0.24 * Math.sin(f * 26.3 + 1.1) + 0.13 * Math.sin(f * 41.7 + 0.4);
}
// a big splash: a wall of goo over you and its slap
function slap() {
  sfx('pipe-slap', 0.5, [NZ('lowpass', 1800, 0.7, 0.004, 0.45, 0, 0.3, 0.13), NZ('bandpass', 3800, 1, 0.002, 0.18, 0, 0.12, 0.05),
    { waveform: 'sine', freq: 95, pitchBend: { to: 55, time: 0.25 }, adsr: { a: 0.003, d: 0.25, s: 0, r: 0.1 }, gain: 0.06 }]);
}

export function playPipeSlide(msg) {
  if (_live) _live.close();
  const ms = Math.max(2000, Number(msg?.ms) || RIDE_S * 1000), sec = ms / 1000;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lite = isLite();
  injectCss();
  const root = document.createElement('div');
  root.className = 'ps-overlay ps-in';   // faded up over the climb, no black between (freelook-view.js owPipeTick)
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('ps-in')));
  const warm = takeWarm(msg?.sex);
  const cv = warm ? warm.cv : document.createElement('canvas');
  const skip = document.createElement('div');
  skip.className = 'ps-skip'; skip.textContent = 'A / D to lean into the bends · Esc to skip';
  root.append(cv, skip);
  document.body.appendChild(root);
  const gl = warm ? warm.gl : cv.getContext('webgl2', { antialias: false, alpha: false });
  let progP = null;   // [the pipe's, the vat's], compiling
  try { if (gl) progP = warm ? warm.prog : FS_STAGE.map((fs) => startProgram(gl, fs)); } catch (e) { console.error('[pipe-slide]', e?.message); }
  let raf = 0, done = false, lastRib = 0, nextSlosh = 0.4, splashed = false;
  const close = () => {
    if (done) return; done = true;
    cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey, true);
    removeEventListener('keyup', onUp, true);
    root.classList.add('ps-out'); root.dataset.cover = '';
    try { cityStop(); } catch { /* closed before the city was set up */ }
    setTimeout(() => { root.remove(); gl?.getExtension('WEBGL_lose_context')?.loseContext(); fig?.dispose(); fig = null; }, 550);
    if (_live === live) _live = null;
  };
  // LEANING: A/D or the arrows shift you across the tube. Up the outer wall of a bend is the fast line; the inside of
  // one drags; on a straight, rocking side to side pumps you along a little. Picture and sound only: the clock is fixed.
  const keys = { l: false, r: false };
  const side = (e) => (e.code === 'KeyA' || e.key === 'ArrowLeft' ? 'l' : e.code === 'KeyD' || e.key === 'ArrowRight' ? 'r' : null);
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    const k = side(e); if (k) { keys[k] = true; e.preventDefault(); e.stopPropagation(); }
  };
  const onUp = (e) => { const k = side(e); if (k) { keys[k] = false; e.stopPropagation(); } };
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', onUp, true);
  let mouseLean = 0;
  root.addEventListener('pointermove', (e) => { mouseLean = Math.max(-1, Math.min(1, (e.clientX / innerWidth - 0.5) * 2.4)); });
  const live = { close };
  _live = live;
  if (!progP) { setTimeout(close, 300); return; }
  // the full-screen triangle (made again if the context is given back after a loss)
  const quad = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  };
  quad();
  const NAMES = ['uFoc', 'uFlow', 'uRush', 'uRes', 'uT', 'uS', 'uYaw', 'uPitch', 'uRoll', 'uBank', 'uDrop', 'uSplash', 'uFade', 'uSpeed', 'uLite', 'uSway', 'uBrace', 'uKnee', 'uArmsUp', 'uTilt', 'uFigOn', 'uFig', 'uWrap', 'uVat', 'uSplat', 'uOut', 'uFlash', 'uSurf', 'uSlosh', 'uHeap', 'uLevel', 'uImp', 'uZs', 'uJunc', 'uRushZ', 'uRushH', 'uSplatT', 'uSplatSide', 'uSplatN', 'uFeetT', 'uGlass', 'uHead', 'uCity', 'uCityLens', 'uCityOn'];
  const locs = (p) => { const u = {}; for (const n of NAMES) u[n] = gl.getUniformLocation(p, n); return u; };
  // which program draws: this stage's once the driver has it, else the other stage's, else the stand-in tube (FB_FS);
  // null while none is in (nothing drawn: the overlay's own dark), false once every one has failed
  const ready = [null, null], ULOC = new Map();
  let fbProg = null, fbLive = null, U = {}, cur = null;
  const pick = (p) => { if (p !== cur) { cur = p; if (!ULOC.has(p)) ULOC.set(p, locs(p)); U = ULOC.get(p); gl.useProgram(p); } return p; };
  const useNow = (stage) => {
    for (const i of [0, 1]) if (ready[i] === null) ready[i] = programNow(gl, progP[i]);
    if (ready[stage]) return pick(ready[stage]);
    if (ready[1 - stage]) return pick(ready[1 - stage]);
    if (fbProg === null) { try { fbProg = startProgram(gl, FB_FS); } catch { fbProg = false; } }
    if (!fbLive && fbProg) { const f = programNow(gl, fbProg); if (f) fbLive = f; else if (f === false) fbProg = false; }
    if (fbLive) return pick(fbLive);
    return ready[0] === false && ready[1] === false && fbProg === false ? false : null;
  };
  // your own figure, drawn by ROOM's renderer off screen and handed over as a texture each frame (pipe-body.js)
  let fig = null, figN = 0, figUp = false;
  let figTex = texture2D(gl, { w: 1, h: 1 });   // linear, clamped; the figure is uploaded over it each frame
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const figScale = lite ? 0.4 : 0.5;
  const newBody = () => createPipeBody({ look: msg?.look, sex: msg?.sex, you: msg?.you, width: Math.round(innerWidth * figScale), height: Math.round(innerHeight * figScale), gl });
  let bodyGen = 0;
  const takeBody = (p, g) => p.then((b) => { if (done || g !== bodyGen) b?.dispose(); else fig = b; }).catch((e) => { console.error('[pipe-slide] body', e?.message); });
  takeBody(warm ? warm.body : newBody(), bodyGen);
  // THE REAL CITY ON THE GLASS RUN. GLASS opens the Clone Facility under the ride (plugins/prologue, roomstage.open), and
  // with it the map round the building; from there glass/outlook.js paints six faces of the city in its worker, off this
  // thread, from `storey` up over the roofs at the hour and weather the street has, as it does for a high floor's
  // windows. They're laid in one texture here and the glass run looks them up (cityAt); till all six are in, and if
  // anything fails, it's night() alone. Asked for from a second in, every half second till the building's there; the
  // worker's let go once the glass run is behind you.
  const city = { o: null, msg: null, tex: null, fw: 0, fh: 0, have: 0, lens: [1, 1], next: 1, dead: !!reduced, on: 0 };
  if (typeof window !== 'undefined') window.__pipeCity = city;   // for a harness: the faces in, the outlook's stats
  const cityStop = () => { try { city.o?.stop(); } catch { /* gone */ } city.o = null; city.host?.remove(); city.host = null; };
  const cityFace = (i, pic, lens) => {
    if (done || i > 5 || !pic || gl.isContextLost()) return;
    const fw = pic.width, fh = pic.height;
    if (!city.tex || city.fw !== fw || city.fh !== fh) { if (city.tex) gl.deleteTexture(city.tex); city.tex = texture2D(gl, { w: fw * 6, h: fh }); city.fw = fw; city.fh = fh; city.have = 0; }
    gl.bindTexture(gl.TEXTURE_2D, city.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, i * fw, 0, gl.RGBA, gl.UNSIGNED_BYTE, pic);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    city.lens = lens || city.lens; city.have |= 1 << i;
  };
  const cityTick = (R) => {
    if (city.dead) return;
    if (R > S_GLASS[1] + 0.5) { city.dead = true; cityStop(); return; }
    if (city.o) { try { city.o.tick(city.msg.sky.hour, city.msg.sky.weather, null); } catch { city.dead = true; cityStop(); } return; }
    if (R < city.next) return;
    city.next = R + 0.5;
    if (city.pending) return;
    city.pending = Promise.all([import('./freelook-view.js'), import('./glass/outlook.js')]).then(([FL, OL]) => {
      city.pending = null;
      if (done || city.dead || city.o) return;
      const m = FL.freelookCityMsg?.({ storey: 14 });
      if (!m) return;
      city.msg = m;
      city.host = document.createElement('div');
      city.host.style.cssText = 'position:fixed;left:-5000px;top:0;width:8px;height:8px;pointer-events:none';
      city.host.setAttribute('aria-hidden', 'true');
      document.body.append(city.host);
      city.o = OL.createOutlook(m, { host: city.host, onFail: () => { city.dead = true; cityStop(); }, feed: () => ({ actors: [], contacts: [] }), onPano: (i, pic, lens) => cityFace(i, pic, lens) });
    }).catch((e) => { city.pending = null; city.dead = true; console.warn('[pipe-slide] no city for the glass run:', e?.message); });
  };
  // ⚠ A LOST CONTEXT IS NOT THE END OF THE RIDE. The Clone Facility builds GLASS's rooms, the vats and their figures
  // under the ride, and the browser can drop the oldest contexts to make room: the ride used to read that as every
  // program failed and close at once, cutting straight to the hall. Now it asks for the context back, holds on the dark
  // overlay meanwhile (its clock keeps running), and builds its programs, triangle, texture and your body again.
  watchLoss(cv, { name: 'pipe-slide', gl, onLost: () => console.warn('[pipe-slide] context lost; holding'), onRestored: () => {
    if (done) return;
    try { progP = FS_STAGE.map((fs) => startProgram(gl, fs)); } catch (e) { console.error('[pipe-slide]', e?.message); }
    ready[0] = ready[1] = null; ULOC.clear(); fbProg = null; fbLive = null; cur = null;
    quad(); figTex = texture2D(gl, { w: 1, h: 1 }); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    fig = null; figN = 0; figUp = false; takeBody(newBody(), ++bodyGen);
    city.tex = null; city.have = 0;   // the faces come again as the worker repaints them; night() meanwhile
  } });
  const scale = lite ? 0.5 : Math.min(1, (window.devicePixelRatio || 1));
  // No holding card: the ride starts the moment it arrives, on the server's clock (plugins/prologue wakes you in the vat
  // PIPE_SLIDE_MS after it sent this), and your figure fades in over the stand-in when its renderer is ready. A wait here
  // once ate the ride: up to 10 s of black, then the vat's wake came in under it.
  const t0 = performance.now();
  const pin = msg?.pin == null ? -1 : Number(msg.pin);
  if (!reduced && pin < 0) { rideSound(sec); fallSound(sec); glassSound(sec); }
  // THE RIDE'S OWN CLOCK. The vat hall builds under the ride, and a long frame there used to jump the ride ahead by the
  // whole of it. Each frame now moves the ride on by at most 1/24 s, and it catches up by running up to 30% fast; a ride
  // more than 2 s behind the server's clock jumps the rest. The vat's soak waits long enough to cover the lag.
  let clock = 0, splatAt = -1, splatN = 0;
  let s = 0, last = t0, nextSplat = 0, splat = 0, twist = 0, caught = false, rushHit = false, flowPh = 0, lastJunc = -1, popped = false, nextGulp = 0, spin = 0;
  // where you are across the tube (-1 left wall, 1 right), how fast you're really going (it lags the line you take:
  // the goo holds you back), and the drag you feel from it
  let lat = 0, latV = 0, vel = 0.6, drag = 0, nextGloop = 0.6, usedMouse = false;
  // your body's answer to the ride, lagged behind it so it's thrown and then catches up
  const B = { sway: 0, brace: 0, knee: 0.2 };
  // the goo's springs, under-damped so it overshoots and slops back: slosh (leaning out round a bend), heap (piling up
  // ahead as you slow, running back as you're thrown on), level (the surge at a splash)
  const G = { sl: 0, slV: 0, hp: 0, hpV: 0, lv: 0, lvV: 0, v0: 0.6, sp: 0 };
  const frame = (now) => {
    if (done) return;
    // msg.pin (ride seconds, for a still to look at while tuning): the ride held at that moment
    const real = (now - t0) / 1000, step = Math.min(1 / 24, Math.max(0, (now - last) / 1000)); last = now;
    clock += step + Math.min(Math.max(0, real - clock - step), step * 0.3);
    if (real - clock > 2) clock = real - 2;
    const T = pin >= 0 ? pin * sec / RIDE_S : clock, f = T / sec, dt = pin >= 0 ? 1 / 60 : step;
    // GLASS under the ride (freelook-view.js frame): frozen on its last frame while the ride fades up over the climb, then
    // drawn only a few times a second while the ride covers it, and given back for its last 3.5 s so the vat is ready
    root.dataset.cover = T < 0.7 ? 'freeze' : T < sec - 3.5 ? 'thin' : '';
    if (f >= 1) { close(); return; }
    const R = f * RIDE_S;   // ride seconds, whatever msg.ms stretched it to
    const W = Math.max(1, Math.round(innerWidth * scale)), H = Math.max(1, Math.round(innerHeight * scale));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    gl.viewport(0, 0, W, H);
    // The phases, each 0..1
    const go = smooth(0, S_GO, R);                                        // the shove off
    const shaft = smooth(S_GO, S_SHAFT, R) * (1 - smooth(S_CATCH, S_TURNS, R));   // in the fall
    const turns = smooth(S_CATCH, S_TURNS + 0.4, R) * (1 - smooth(S_DROP - 0.2, S_DROP + 0.2, R));
    const drop = smooth(S_DROP, S_DROP + 0.5, R);                          // the last fall, into the vat
    // Speed, m/s: a crawl as you push off, the shaft's fall winding up to its top, the bends' steady run, then the drop
    // the final fall: faster and faster all the way down to the foot (rush), then the vat's air
    const footK = smooth(S_FOOT - 0.15, S_FOOT + 0.15, R), rushDown = smooth(S_DROP + 0.2, S_FOOT, R) * (1 - footK);
    const line = 0.5 + 1.6 * go + 9 * shaft * smooth(S_GO, S_CATCH, R) + 3.6 * turns + drop * (6 + 12 * rushDown);
    s += vel * dt;
    // Turns: look along the bend ahead and bank into it; a reduced-motion player gets the gentlest version of the ride
    const glass = smooth(S_GLASS[0], S_GLASS[0] + 0.6, R) * (1 - smooth(S_GLASS[1] - 0.6, S_GLASS[1], R));
    const level = smooth(S_GLASS[0] - 1.3, S_GLASS[0] + 0.1, R) * (1 - smooth(S_GLASS[1] - 0.2, S_GLASS[1] + 0.8, R));   // the bends easing either side of it
    const sf = clamp01((R - S_CATCH) / (S_DROP - S_CATCH)), amp = (reduced ? 0.35 : 1) * turns * (1 - 0.6 * level);
    const look = (heading(Math.min(1, sf + 0.04)) - heading(sf)) * 8 * amp;
    const rate = (heading(Math.min(1, sf + 0.006)) - heading(Math.max(0, sf - 0.006))) * 60;
    const bank = Math.max(-0.9, Math.min(0.9, rate * 0.45)) * amp * 0.75;
    // your lean: keys first, else the mouse once it's moved; you slide across slowly, through the goo
    const want = keys.l !== keys.r ? (keys.r ? 1 : -1) : (usedMouse || mouseLean !== 0 ? (usedMouse = true, mouseLean) : 0);
    const lat0 = lat;
    latV += ((want * 0.85 - lat) * 40 - latV * 12) * dt * turns + (-lat * 6 - latV * 3) * dt * (1 - turns);
    lat = Math.max(-1, Math.min(1, lat + latV * dt));
    // the line: the outer wall of a bend is fast, the inside slow; a rock across on a straight pumps you a little
    const outer = -Math.sign(bank) || 0, high = lat * outer;
    const gain = turns * (Math.abs(bank) > 0.1 ? 0.45 * high * Math.min(1, Math.abs(bank) / 0.4) : 0.18 * Math.min(1, Math.abs(lat - lat0) / dt / 2));
    const speed = line * (1 + gain);
    // the goo: thick, so you never quite get the speed you're after, and it pulls at you as you shift across
    drag = Math.min(1, 0.35 + Math.abs(latV) * 0.35 + Math.max(0, line - vel) * 0.08) * (1 - drop * 0.6);
    vel += (speed - vel) * Math.min(1, dt * (speed > vel ? 0.9 : 2.2));
    if (!reduced && turns > 0.3 && T > nextGloop) { slosh(); nextGloop = T + 0.25 + (1 - drag) * 0.9 + Math.random() * 0.4; }
    // a corkscrew through the middle: the whole tube rolls round you once, slowly, and back
    twist = (reduced ? 0.3 : 1) * turns * 0.9 * Math.sin(Math.PI * smooth(0.35, 0.65, sf)) * Math.sin(sf * 11);
    // The kinks: over into the shaft (the view goes down with the tube, then it's straight along it again: down); out
    // of it into the first bend with a jolt; over into the last drop.
    const k1 = smooth(S_GO - 0.25, S_SHAFT, R) * (1 - smooth(S_SHAFT, S_SHAFT + 0.5, R));
    const k2 = smooth(S_CATCH - 0.15, S_CATCH + 0.15, R) * (1 - smooth(S_CATCH + 0.15, S_TURNS, R));
    const k3 = smooth(S_DROP - 0.3, S_DROP + 0.1, R) * (1 - smooth(S_DROP + 0.1, S_DROP + 0.6, R));
    const jolt = k2 * Math.sin(R * 40) * 0.05;
    const splashA = smooth(S_SPLASH + 0.2, S_SPLASH + 0.6, R);   // the waterline gone past the top of the lens
    if (!splashed && R >= S_SPLASH) { splashed = true; if (!reduced) { splash(); slap(); setTimeout(slap, 260); } }
    // junctions whipping past in the final fall, and the pop out of its foot
    if (drop > 0.5 && !footK) { const j = Math.floor(s / JUNC); if (j !== lastJunc) { if (lastJunc >= 0 && !reduced) junction(); lastJunc = j; } }
    if (!popped && R >= S_FOOT) { popped = true; if (!reduced) footPop(); }
    // under the goo: the odd gulp of a bubble past your ear
    if (!reduced && R > S_SPLASH + 0.6 && T > nextGulp) { gulp(); nextGulp = T + 0.3 + Math.random() * 0.9 + (R - S_SPLASH) * 0.1; }
    spin += dt * rushDown * (reduced ? 0.25 : 1.1) * (1 + rushDown);   // the slow spin as it runs away with you
    if (footK > 0) spin -= spin * Math.min(1, dt * 1.6 * footK);   // and righted as you drop out of the foot
    // Splashes through the bends: goo thrown up over you, more in the tight ones; the first, as the bend catches you
    // out of the shaft, is the biggest
    if (!caught && R >= S_CATCH) { caught = true; splat = 1; splatAt = R; splatN++; if (!reduced) slap(); }
    if (turns > 0.5 && R > nextSplat && R < S_DROP - 0.4 && level < 0.2) {
      splat = Math.max(splat, 0.45 + Math.min(0.5, Math.abs(bank)));
      if (!reduced) slap();
      if (R - splatAt > 0.5) { splatAt = R; splatN++; }
      nextSplat = R + 0.7 + Math.random() * 1.1 - Math.abs(bank) * 0.4;
    }
    splat = Math.max(0, splat - dt * 1.4);
    {
      const acc = dt > 0 ? (vel - G.v0) / dt : 0; G.v0 = vel;
      if (splat > G.sp + 0.2) G.lvV += 0.5 * splat;            // a splash: the goo jumps up round you
      G.sp = splat;
      const sT = (bank * 1.1 + lat * 0.35) * turns * (1 - 0.85 * level), hT = Math.max(-0.45, Math.min(0.45, -acc * 0.05)) * turns;
      G.slV += ((sT - G.sl) * 16 - G.slV * 1.8) * dt; G.sl += G.slV * dt;
      G.hpV += ((hT - G.hp) * 12 - G.hpV * 1.6) * dt; G.hp += G.hpV * dt;
      G.lvV += ((0.012 * Math.sin(T * 1.7) - G.lv) * 18 - G.lvV * 2.4) * dt; G.lv += G.lvV * dt;
      G.lv = Math.max(-0.08, Math.min(0.16, G.lv));
    }
    // Rib clacks, one every few ribs, thinning out to a rattle at speed; and the slosh in the bends.
    if (!reduced && f < T_SPLASH) {
      const ribs = Math.floor(s / (0.32 * 4));
      if (ribs !== lastRib) { lastRib = ribs; clack(0.6 + Math.abs(bank) * 0.5); }
      if (T > nextSlosh && turns > 0.3) { slosh(); nextSlosh = T + 0.4 + Math.random() * 0.6 - Math.abs(bank) * 0.2; }
    }
    // The body: hands back on the walls shoving you off; arms up over your head and legs straight in the falls; legs
    // swung to the outer wall and the hands out to brace in a bend, knees up over the bumps. Eased, so it lags.
    const lag = (k, want, rate) => { B[k] += (want - B[k]) * Math.min(1, dt * rate); };
    const fallUp = Math.max(shaft, drop);
    const push = (1 - go) * (0.6 + 0.4 * Math.sin(R * 9));
    lag('sway', Math.max(-1, Math.min(1, (-bank / 0.9) * 0.5 + lat * 0.9)) * turns, 9);
    lag('brace', Math.max(push, Math.min(1, Math.abs(bank) / 0.5) * turns, splat * 0.6), 6);
    lag('knee', (0.06 + 0.3 * Math.abs(bank) + 0.05 * Math.sin(T * 5.3)) * turns + 0.35 * (1 - go) + 0.05 * fallUp, 5);
    const armsUp = fallUp;
    // a slug overtaking you: it heaps up behind, goes over and past in a second and a half, and shoves you on
    let rush = 0;
    for (const r0 of RUSH) { const d = R - r0; if (d > -0.5 && d < 1.6) rush = Math.max(rush, smooth(-0.5, 0, d) * (1 - smooth(0.4, 1.6, d))); }
    rush *= reduced ? 0.4 : 1;
    if (rush > 0.6 && !rushHit) { rushHit = true; G.lvV += 0.35; vel += 1.2; if (!reduced) { slap(); slosh(); } }
    if (rush < 0.05) rushHit = false;
    flowPh += dt * (2.6 + vel * 0.25 + rush * 7);
    // the slug itself (the shader's hump): from 2.5 m behind you, up over you and away down the bore, high at its
    // crest enough to fill most of the tube, and lower as it runs off ahead
    let rushZ = -9, rushH = 0;
    for (const r0 of RUSH) { const p = (R - r0 + 0.5) / 2.1; if (p > 0 && p < 1) { rushZ = -2.5 + 11 * p; rushH = (reduced ? 0.5 : 0.95) * smooth(0, 0.15, p) * (1 - smooth(0.55, 1, p)); } }
    if (gl.isContextLost()) { raf = requestAnimationFrame(frame); return; }   // waiting for it back (webglcontextrestored)
    const live = useNow(R >= S_VAT_PROG ? 1 : 0);
    if (live === false) { close(); return; }
    if (!live) { raf = requestAnimationFrame(frame); return; }
    gl.uniform1f(U.uRushZ, rushZ); gl.uniform1f(U.uRushH, rushH);
    gl.uniform1f(U.uSplatT, splatAt >= 0 ? R - splatAt : -1); gl.uniform1f(U.uSplatN, splatN); gl.uniform1f(U.uSplatSide, Math.sign(G.sl || bank) || 1);
    gl.uniform1f(U.uRush, rush);
    gl.uniform1f(U.uFlow, flowPh);
    // the lens: wider and wider as the fall runs away with you, back as you're out into the air
    const foc = FOC * (1 - (reduced ? 0.08 : 0.24) * rushDown);
    gl.uniform1f(U.uFoc, foc);
    gl.uniform1f(U.uJunc, smooth(S_DROP + 0.3, S_DROP + 0.8, R) * (1 - footK));
    gl.uniform1f(U.uSway, B.sway);
    gl.uniform1f(U.uBrace, B.brace);
    gl.uniform1f(U.uKnee, B.knee);
    gl.uniform1f(U.uArmsUp, armsUp);
    gl.uniform1f(U.uTilt, TILT + 0.1 * fallUp);   // the same tip as the figure's camera (pipe-body.js)
    // the figure: drawn every other frame once its lit programs are ready (the copy across contexts is the ride's dearest
    // step, and the texture holds between); the stand-in only if it never got built
    let figOn = 0;
    figN++;
    if (fig && (fig.drawable ? (figN & 1) === 0 || !figUp : true)) {
      const winL = Math.pow(0.5 + 0.5 * Math.sin(s / 3.4 * 2 * Math.PI + 1.3), 6);
      fig.frame({ sway: B.sway, brace: B.brace, knee: B.knee, up: armsUp, tilt: TILT + 0.1 * fallUp, lift: 0, fov: 2 * Math.atan(1 / foc) * 180 / Math.PI, window: winL * (1 - shaft), green: 0.5 + drop + splat * 0.5 });
      if (fig.handed) {
        // drawn on this context (pipe-body.js): what the room left bound goes back to the slide's, and its target is the texture
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
        gl.bindVertexArray(null); gl.useProgram(live);
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
        gl.depthMask(true); gl.colorMask(true, true, true, true);
        figUp = fig.drawable && !!fig.tex;
      } else if (fig.drawable) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, figTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fig.canvas);
        figUp = true;
      }
    }
    if (fig?.drawable && figUp) figOn = smooth(0.35, 0.9, R);
    if (fig?.handed) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fig.tex || figTex); }
    gl.uniform1i(U.uFig, 0);
    gl.uniform1f(U.uFigOn, fig?.drawable || R < 1.5 ? figOn : -1);
    gl.uniform2f(U.uRes, W, H);
    gl.uniform1f(U.uT, T);
    gl.uniform1f(U.uS, s);
    // Held to a glance round the bend: any further and you're staring into the near wall.
    // (out on the glass run you turn your head to the city, and it holds you a moment)
    gl.uniform1f(U.uYaw, Math.max(-0.3, Math.min(0.3, look * 0.6)) * (1 - glass) + glass * (0.62 + 0.12 * Math.sin((R - S_GLASS[0]) * 0.9)));
    gl.uniform1f(U.uGlass, glass);
    gl.uniform1f(U.uHead, heading(sf) * 1.6);
    cityTick(R);
    city.on += ((city.have === 63 ? 1 : 0) - city.on) * Math.min(1, dt * 3);   // faded in as the last face lands
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, city.tex && city.have === 63 ? city.tex : figTex); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(U.uCity, 1); gl.uniform2f(U.uCityLens, city.lens[0], city.lens[1]); gl.uniform1f(U.uCityOn, city.have === 63 ? city.on : 0);
    const shake = (reduced ? 0.2 : 1) * rushDown * rushDown * 0.028;
    gl.uniform1f(U.uPitch, -k1 * 0.6 + k2 * 0.45 - k3 * 0.5 + jolt + Math.sin(T * 13) * 0.008 * turns + shake * (Math.sin(T * 41) + 0.6 * Math.sin(T * 67 + 1)));
    const hitT = R >= S_SPLASH ? R - S_SPLASH : -1, tumble = hitT >= 0 ? Math.sin(hitT * 4.5) * 0.45 * Math.exp(-hitT * 1.3) : 0;   // knocked round by the hit
    // (out on the glass run the bends ease and you come upright, so the city stands the right way up)
    gl.uniform1f(U.uRoll, (spin + shake * Math.sin(T * 53 + 2) + tumble - bank * 0.9 - lat * 0.55 + twist * 2.2 + Math.sin(T * 7.3) * 0.02 + shaft * Math.sin(T * 2.1) * 0.25) * (1 - 0.8 * level));
    gl.uniform1f(U.uBank, -bank);
    gl.uniform1f(U.uDrop, fallUp);
    gl.uniform1f(U.uWrap, Math.max(shaft, drop, splat * 0.35, 0.1 * drag * turns, rush * 0.6));   // the goo up round you, thicker as it drags   // in a fall the fluid's all round you
    gl.uniform1f(U.uVat, drop * (0.55 + 0.45 * smooth(S_DROP + 0.4, S_FOOT, R)));   // only the last one has the vat's light at its foot, swelling as it nears
    gl.uniform1f(U.uSplat, (reduced ? 0.4 : 1) * Math.max(splat, 0.22 * drag * turns));
    gl.uniform1f(U.uSplash, 0);
    // out of the pipe's foot into the vat's air, then the hit; you're in the goo till the drop pours you out of it
    const outK = footK, fallK = clamp01((R - S_FOOT) / (S_SPLASH - S_FOOT));
    gl.uniform1f(U.uOut, outK);
    // your eye's height over the vat's surface: rushing up at you, then under it, driven down and easing back up
    const inT = R - S_SPLASH;
    gl.uniform1f(U.uZs, inT < 0 ? 9 * Math.pow(1 - fallK, 1.5) + 0.05 : -(1.5 * smooth(0, 1.6, inT) - 0.28 * Math.max(0, inT - 1.6)));
    gl.uniform1f(U.uFeetT, R >= S_FEET ? R - S_FEET : -1);   // the crown and the pocket (vatH) from when your feet go in
    gl.uniform1f(U.uImp, inT >= 0 ? inT : -1);
    // the white of it, small, as the pocket shuts over your head
    const shut = R - S_FEET - 1.05;
    gl.uniform1f(U.uFlash, shut > 0 ? Math.exp(-shut * 7) * 0.22 : 0);
    gl.uniform1f(U.uSurf, smooth(0, 0.6, R) * (1 - smooth(S_DROP - 0.1, S_DROP + 0.25, R)) * (1 - shaft));
    gl.uniform1f(U.uSlosh, G.sl); gl.uniform1f(U.uHeap, G.hp); gl.uniform1f(U.uLevel, G.lv);
    gl.uniform1f(U.uFade, 1 * (1 - smooth(T_OUT, 1, f) * 0.3) * (1 - 0.35 * shaft * (1 - smooth(S_GO, S_CATCH, R))));
    gl.uniform1f(U.uSpeed, vel);
    gl.uniform1f(U.uLite, lite ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}
