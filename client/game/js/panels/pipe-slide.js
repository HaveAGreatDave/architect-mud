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
// far end of the tube runs away round the bend. The fluid is a band along the bottom that climbs
// the outer wall in a bank and wraps the whole tube in the drop.
import { loadCss } from '../../../shared/dom.js';
import { createPipeBody } from './pipe-body.js';
import { compileShader } from './gl/programs.js';
import { texture2D } from './gl/core/texture.js';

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
// a junction in the last fall: another feed joining the pipe, every JUNC metres
const JUNC = 5.5;
// the slugs of goo that overtake you in the bends: when each one passes, in ride seconds
const RUSH = [7.2, 10.1, 12.6, 14.6];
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
in vec2 v; out vec4 o;
uniform vec2 uRes; uniform float uT, uS, uYaw, uPitch, uRoll, uBank, uDrop, uSplash, uFade, uSpeed, uLite;
uniform float uSway, uBrace, uKnee, uArmsUp, uTilt, uFigOn, uWrap, uVat, uSplat, uOut, uFlash, uSurf, uSlosh, uHeap, uLevel, uImp, uZs, uFoc, uFlow, uRush, uJunc;
uniform sampler2D uFig;   // your figure (pipe-body.js) on the key colour, or nothing yet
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
  float cLev = R * 0.5 + 0.075 - uLevel;
  float fw = max(acos(clamp(cLev / R, -1., 1.)), mix(0.72, PI + 0.1, uWrap)) + uSplat * 0.35;   // half-width of the band, radians
  vec2 dn = rot(uRoll + uSlosh) * vec2(0., -1.);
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
  col += vec3(0.7, 0.8, 0.85) * shaft * (0.55 + 0.12 * sin(uT * 9.));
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
    col = mix(col, rc * 2.2, band * on);
    col += rc * exp(-abs(dz) * 1.6) * 0.32 * on;
  }
  // ── Caustics: the fluid's surface throwing moving light on the steel above it
  if (uLite < 0.5) {
    float cs = n2(vec2(ang * 7. + uT * 1.3, zw * 2.2 - uT * 3.)) * n2(vec2(ang * 5. - uT, zw * 3.1 + uT * 2.));
    col += vatG * pow(cs, 2.) * 0.55 * exp(-max(da - fw, 0.) * 1.2) * (1. - inF);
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
  float fog = 1. - exp(-t * 0.16);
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
  float figCov = 0.;   // how much of this pixel is you, so the splash can leave you readable
  if (uFigOn > 0.) {
    vec4 fg = texture(uFig, (v * 0.5 + 0.5) + duv * 0.05);
    vec3 c8 = fg.rgb * 255.;
    float key = clamp((min(c8.r, c8.b) - c8.g - abs(c8.r - c8.b) * 1.2 - 45.) / 50., 0., 1.);
    figCov = (1. - key) * uFigOn;
    col = mix(col, fg.rgb * vec3(0.92, 1.04, 0.95), figCov);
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
      // the fluid round your legs: a foam line where the body meets it
      float wetLine = smoothstep(0.05, 0., abs(bp.y + 0.6 + 0.03 * sin(bp.z * 30. - uT * 20.)));
      bc = mix(bc, vec3(0.6, 1., 0.7), wetLine * 0.5 * (1. - uDrop));
      col = mix(bc, farC, 1. - exp(-hit * 0.05));
    }
  }
  // ── IN THE GOO: the surface of that one body of fluid, a little under your eye, so you lie in it to the chest with
  // your shins and feet out of it. It runs on down the tube to the walls; it leans out to the outside of a bend and
  // slops back, heaps up ahead of you when you slow and surges at a splash (uSlosh, uHeap, uLevel, sprung in JS).
  if (uSurf > 0.) {
    vec3 n3 = normalize(vec3(dn, uHeap));
    float den = dot(dir, n3), e0 = dot(ro, n3);
    if (den > 0.002) {
      float ts0 = (cLev - e0) / den;
      vec3 P0 = ro + dir * ts0;
      float flow = P0.z * 1.2 - uFlow * 1.05;
      vec2 tg = vec2(-n3.y, n3.x);                                    // across the tube, along the surface
      float ax = dot(P0.xy, tg);
      // rolls of goo travelling down it, and the slop thrown back off the walls
      float wav = 0.016 * sin(P0.z * 2.6 - uT * 5.5 + ax * 2.) + 0.01 * sin(ax * 7. + uT * 3. + uSlosh * 9.) + 0.008 * n2(vec2(ax * 5., flow * 2.));
      float ts = (cLev - wav * uSurf - e0) / den;
      vec3 P = ro + dir * ts;
      float th = -1.;
      if (figCov > 0.01) { th = bodyHit(bdir, uLite > 0.5 ? 24 : 40); if (th < 0.) th = ts + 0.03; }
      float st = n2(vec2(ax * 12., flow * 3.)) * 0.6 + n2(vec2(ax * 27., flow * 7.)) * 0.4;
      vec3 surf = mix(vec3(0.03, 0.32, 0.11), vatG * 0.95, st);
      surf += vec3(0.7, 1., 0.8) * smoothstep(0.66, 0.9, st) * 0.45;                       // foam combed along it
      surf += vec3(0.55, 0.85, 0.65) * pow(clamp(1. - den, 0., 1.), 5.) * 0.4;             // the sheen at a glance
      surf += vec3(0.6, 1., 0.75) * smoothstep(0.012, 0.03, wav) * 0.25;                   // light on the crests
      // where it meets the steel it climbs it a little and froths
      float rim = smoothstep(R - 0.08, R, length(P.xy));
      surf = mix(surf, vec3(0.7, 1., 0.8), rim * 0.5);
      surf = mix(surf, farC, 1. - exp(-ts * 0.16));
      if (figCov > 0.01) {
        float under = th - ts;
        if (under > 0.) col = mix(col, surf * 0.85, figCov * clamp(0.32 + under * 7., 0., 0.72) * uSurf);
        col = mix(col, vec3(0.75, 1., 0.82), figCov * smoothstep(0.018, 0., abs(under)) * 0.7 * uSurf);   // the wet line round you
      }
      if (ts > 0. && ts < t) col = mix(col, surf, (1. - figCov) * 0.92 * uSurf);
    }
  }
  // ── A splash through a bend: goo thrown up over you, a ragged green sheet up from the bottom of the view, streaked
  if (uSplat > 0.01) {
    float edge = -0.55 + uSplat * 0.9 + 0.18 * n2(vec2(uv.x * 4., uT * 3.)) + 0.1 * sin(uv.x * 9. + uT * 14.);
    float sheet = smoothstep(edge + 0.06, edge - 0.06, uv.y);
    float str = n2(vec2(uv.x * 30., uv.y * 3. - uT * 9.));
    vec3 gc = mix(vec3(0.06, 0.5, 0.2), vec3(0.7, 1., 0.78), str * 0.6);
    col = mix(col, gc, sheet * 0.22 * (1. - 0.8 * figCov));
    float blob = 0.;
    for (int i = 0; i < 6; i++) { float fi = float(i); vec2 c = vec2(h1(fi + floor(uT * 2.)) * 3. - 1.5, -0.8 + fract(uT * 1.3 + h1(fi * 7.)) * 1.8); blob += smoothstep(0.09, 0.05, length(uv - c)); }
    col = mix(col, vec3(0.3, 0.95, 0.5), clamp(blob, 0., 1.) * uSplat * 0.25 * (1. - 0.8 * figCov));
  }
  // ── A SLUG GOING PAST: goo from behind you, faster than you, piling over your shoulders and on down the pipe ahead,
  // its front a bright frothing wall that runs away from you down the bore
  if (uRush > 0.01) {
    float fr = 0.25 + (1. - uRush) * 1.6;                                  // its front, running away down the view
    float wall = smoothstep(0.12, 0., abs(r2 - fr * 0.55)) * (0.6 + 0.4 * n2(vec2(atan(uv.y, uv.x) * 8., uT * 6.)));
    float over = smoothstep(0.2, 1.2, r2) * uRush;                         // the goo up round the edge of your eyes
    float st2 = n2(vec2(atan(uv.y, uv.x) * 14., r2 * 3. - uT * 14.));
    vec3 gc2 = mix(vec3(0.05, 0.5, 0.18), vec3(0.65, 1., 0.75), st2);
    col = mix(col, gc2, over * 0.55 * (1. - 0.7 * figCov));
    col += vec3(0.7, 1., 0.8) * wall * uRush * 0.6;
  }
  // ── OUT OF THE PIPE: the tube's foot opens and you drop the last few metres through the air of the vat's glass,
  // its surface coming up at you, lit from under, rippling out from where you'll hit it
  if (uOut > 0.) {
    vec3 od = dir;
    float zs = uZs;
    vec3 oc = vec3(0.01, 0.03, 0.025) + vatG * 0.05 * (0.5 + 0.5 * od.y);               // the hall out past the glass
    // the vat's glass: a cylinder round you, lit seams and rim rings running up it as you fall
    float a3 = dot(od.xy, od.xy), tc = 1.6 / sqrt(max(a3, 1e-4));
    vec3 cp = od * tc; float ca = atan(cp.y, cp.x);
    float seam = smoothstep(0.96, 1., abs(cos(ca * 4.)));
    float hoop = smoothstep(0.08, 0., abs(fract((cp.z + uT * 6.) / 1.4) - 0.5) - 0.4);
    vec3 glassW = vec3(0.05, 0.2, 0.17) + vec3(0.5, 1., 0.85) * (seam * 0.6 + hoop * 0.5);
    float onWall = step(0.001, cp.z) * step(cp.z, zs);
    oc = mix(oc, glassW, onWall * 0.8);
    // the surface: a disc across the vat at zs, rings spreading from the middle, brighter as it comes
    if (od.z > 0.01) {
      float tz = zs / od.z; vec3 sp2 = od * tz; float rr = length(sp2.xy);
      if (rr < 1.6) {
        float ring = 0.5 + 0.5 * sin(rr * 18. - uT * 14.);
        vec3 sc = mix(vec3(0.06, 0.55, 0.2), vec3(0.6, 1., 0.75), ring * 0.5 + 0.3 * n2(sp2.xy * 6. + uT));
        // the glow under it fades as it comes up at you, so the last instant is the goo itself, lumpy and lit, not a white-out
        float nearS = smoothstep(0.15, 2.5, zs);
        sc += vec3(0.9, 1., 0.95) * exp(-rr * rr * 4.) * (0.4 + uOut) * nearS * 0.8;
        sc = mix(sc, mix(vec3(0.1, 0.62, 0.22), vec3(0.55, 1., 0.62), n2(sp2.xy * 9. - uT * 1.5)), (1. - nearS) * 0.7);
        oc = mix(oc, sc * (0.7 + 0.35 * uOut), 1. - smoothstep(1.4, 1.6, rr));
      }
    }
    // you stay drawn over it: only where the figure isn't
    col = mix(col, oc, uOut * (1. - figCov * 0.9));
  }
  // ── THE HIT: feet first into the vat. The surface sweeps up the lens as you go through it, a crown of spray thrown
  // up round you above it; then you're driven deep, the churn of bubbles thick and the light far off, and it eases
  // back up to the surface's light coming down in shafts.
  if (uImp >= 0.) {
    // ⚠ IN YOUR FRAME, NOT THE SCREEN'S: everything here is laid out about the way down (the ray's +z, past your feet),
    // so the goo closes in round the middle of where you're falling and the bubbles come up at you from straight below,
    // however the hit has knocked the view round. q is the ray seen down that axis; rq how far off it, ga round it.
    vec3 gd = dir;
    vec2 q = gd.xy / max(gd.z, 0.04) * uFoc;
    float rq = length(q), ga = atan(q.y, q.x);
    // the engulf: thick goo, so the surface doesn't sweep past, it closes over you: from your feet out, a slow lumpy
    // ring that wobbles like set jelly, and then it's over your head
    float wob = 0.22 * n2(vec2(ga * 2.2 + 3., uT * 1.3)) + 0.1 * sin(ga * 5. + uT * 3.);
    float Rw = uImp * uImp * 16. * (1. + wob);
    float uw = max(smoothstep(Rw + 0.12, Rw - 0.12, rq) * step(0.0, gd.z), smoothstep(0.45, 0.7, uImp));
    // the meniscus: a thick bright lip of goo at the ring's edge, bulging as it rolls in over you
    float lip = smoothstep(0.35, 0., abs(rq - Rw)) * (1. - smoothstep(0.4, 0.7, uImp));
    col = mix(col, vec3(0.55, 1., 0.66), lip * 0.75);
    // the crown: fat ropes of goo flung up round you outside the ring, stretching and sagging back slowly
    float crA = 1. - smoothstep(0.35, 1.3, uImp);
    float cr = n2(vec2(ga * 4.5, rq * 0.6 - uImp * 2.2)) * smoothstep(Rw, Rw + 0.4, rq) * smoothstep(Rw + 3.5, Rw + 0.6, rq);
    col = mix(col, vec3(0.42, 0.95, 0.58), smoothstep(0.5, 0.72, cr) * crA * 0.9);
    // drops thrown across the lens
    float dr = 0.;
    // (gobs on the lens, not in the world: they're on your eyes, and they slide off slowly)
    for (int i = 0; i < 10; i++) { float fi = float(i); vec2 c = vec2(h1(fi * 3.1) * 3.2 - 1.6, h1(fi * 7.7) * 1.6 - 0.6 - uImp * (0.15 + h1(fi) * 0.25)); dr += smoothstep(0.11, 0.05, length((uv - c) * vec2(1., 0.7))); }
    col = mix(col, vec3(0.6, 1., 0.75), clamp(dr, 0., 1.) * crA);
    if (uw > 0.) {
      float deep = 1. - smoothstep(0.5, 2.2, uImp);                 // how far under the hit drove you
      // You went in head up, feet down, looking down past your feet, so the bubbles rising out of the deep come straight
      // up at you: each one starts small near the middle of the view, swells and spreads out to the edge, and goes past
      // your face. Faster and thicker in the churn just after the hit.
      float bub = 0.;
      int NB = uLite > 0.5 ? 24 : 48;
      for (int i = 0; i < 48; i++) {
        if (i >= NB) break;
        float fi = float(i), hb = h1(fi * 7.31 + 3.);
        if (hb > 0.45 + deep * 0.55) continue;                             // fewer of them once the churn settles
        float z = 1. - fract(uT * (0.16 + h1(fi * 2.9) * 0.14 + deep * 0.3) + h1(fi * 5.7));   // slow: it's thick   // 1 deep below you, 0 at your face
        float an = h1(fi * 11.3) * 6.2832 + sin(uT * 1.7 + fi) * 0.15;       // a little wobble as it rises
        vec2 p0 = vec2(cos(an), sin(an)) * (0.08 + 0.5 * h1(fi * 13.7));
        vec2 c = p0 / max(z, 0.06) * 0.55;                                  // seen in perspective: out from the middle as it nears
        float rad = (0.008 + 0.018 * h1(fi * 17.1)) / max(z, 0.06);
        vec2 bq = q;                                                       // in your frame about the way down (q above)
        float d = length(bq - c);
        float fade = smoothstep(1., 0.8, z) * smoothstep(0.03, 0.15, z);
        bub += (smoothstep(rad, rad * 0.7, d) - smoothstep(rad * 0.6, rad * 0.3, d) * 0.6 + smoothstep(rad * 0.45, 0., length(bq - c + rad * 0.3)) * 0.5) * fade;
      }
      bub = clamp(bub, 0., 1.2);
      vec3 sp = mix(vec3(0.08, 0.6, 0.22), vec3(0.6, 1.0, 0.7), bub * 0.7);
      sp += vatG * 0.4 * n2(uv * 3. + uT);
      float rays = pow(n2(vec2(uv.x * 3. + uv.y * 0.6 + sin(uT * 0.7) * 0.4, uT * 0.3)), 3.) * smoothstep(-0.9, 0.9, uv.y);
      sp += vec3(0.7, 1., 0.8) * rays * 0.8 * (1. - deep * 0.7);
      sp += vec3(0.6, 1., 0.75) * smoothstep(0.55, 0.95, uv.y) * (0.4 + 0.6 * n2(vec2(uv.x * 7., uT * 1.5))) * 0.5 * (1. - deep);
      sp *= mix(0.85 + 0.25 * (1. - length(uv) * 0.6), 0.5, deep * 0.6);
      sp = mix(sp, vec3(0.75, 1., 0.82), bub * deep * 0.4);
      col = mix(col, sp, uw * (1. - 0.45 * figCov * (1. - deep)));
    }
  }
  col = mix(col, vec3(0.92, 1., 0.95), uFlash);   // the white of the hit
  col *= uFade;
  col = col / (1. + col * 0.35);
  o = vec4(pow(col, vec3(0.92)), 1.);
}`;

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
function startProgram(gl) {
  gl.getExtension('KHR_parallel_shader_compile');
  const sh = (type, src) => compileShader(gl, type, src, 'pipe-slide');
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
  gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
  return p;
}
function program(gl, p = startProgram(gl)) {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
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
  try { if (gl) prog = startProgram(gl); } catch { prog = null; }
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
  if (!W.gl || !W.prog || W.sex !== (sex === 'female' ? 'female' : 'male')) { W.body.then((b) => b?.dispose()); W.gl?.getExtension('WEBGL_lose_context')?.loseContext(); return null; }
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
  let prog = null;
  try { if (gl) prog = warm ? program(gl, warm.prog) : program(gl); } catch (e) { console.error('[pipe-slide]', e?.message); }
  let raf = 0, done = false, lastRib = 0, nextSlosh = 0.4, splashed = false;
  const close = () => {
    if (done) return; done = true;
    cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey, true);
    removeEventListener('keyup', onUp, true);
    root.classList.add('ps-out');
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
  if (!prog) { setTimeout(close, 300); return; }
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(prog);
  const U = {};
  for (const n of ['uFoc', 'uFlow', 'uRush', 'uRes', 'uT', 'uS', 'uYaw', 'uPitch', 'uRoll', 'uBank', 'uDrop', 'uSplash', 'uFade', 'uSpeed', 'uLite', 'uSway', 'uBrace', 'uKnee', 'uArmsUp', 'uTilt', 'uFigOn', 'uFig', 'uWrap', 'uVat', 'uSplat', 'uOut', 'uFlash', 'uSurf', 'uSlosh', 'uHeap', 'uLevel', 'uImp', 'uZs', 'uJunc']) U[n] = gl.getUniformLocation(prog, n);
  // your own figure, drawn by ROOM's renderer off screen and handed over as a texture each frame (pipe-body.js)
  let fig = null, figN = 0, figUp = false;
  const figTex = texture2D(gl, { w: 1, h: 1 });   // linear, clamped; the figure is uploaded over it each frame
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const figScale = lite ? 0.4 : 0.5;
  (warm ? warm.body : createPipeBody({ look: msg?.look, sex: msg?.sex, you: msg?.you, width: Math.round(innerWidth * figScale), height: Math.round(innerHeight * figScale), gl }))
    .then((b) => { if (done) b?.dispose(); else fig = b; }).catch((e) => { console.error('[pipe-slide] body', e?.message); });
  const scale = lite ? 0.5 : Math.min(1, (window.devicePixelRatio || 1)) * 0.85;
  // No holding card: the ride starts the moment it arrives, on the server's clock (plugins/prologue wakes you in the vat
  // PIPE_SLIDE_MS after it sent this), and your figure fades in over the stand-in when its renderer is ready. A wait here
  // once ate the ride: up to 10 s of black, then the vat's wake came in under it.
  const t0 = performance.now();
  const pin = msg?.pin == null ? -1 : Number(msg.pin);
  if (!reduced && pin < 0) { rideSound(sec); fallSound(sec); }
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
    const T = pin >= 0 ? pin * sec / RIDE_S : (now - t0) / 1000, f = T / sec, dt = Math.min(0.05, (now - last) / 1000); last = now;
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
    const sf = clamp01((R - S_CATCH) / (S_DROP - S_CATCH)), amp = (reduced ? 0.35 : 1) * turns;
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
    if (!caught && R >= S_CATCH) { caught = true; splat = 1; if (!reduced) slap(); }
    if (turns > 0.5 && R > nextSplat && R < S_DROP - 0.4) {
      splat = Math.max(splat, 0.45 + Math.min(0.5, Math.abs(bank)));
      if (!reduced) slap();
      nextSplat = R + 0.7 + Math.random() * 1.1 - Math.abs(bank) * 0.4;
    }
    splat = Math.max(0, splat - dt * 1.4);
    {
      const acc = dt > 0 ? (vel - G.v0) / dt : 0; G.v0 = vel;
      if (splat > G.sp + 0.2) G.lvV += 0.5 * splat;            // a splash: the goo jumps up round you
      G.sp = splat;
      const sT = (bank * 1.1 + lat * 0.35) * turns, hT = Math.max(-0.45, Math.min(0.45, -acc * 0.05)) * turns;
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
        gl.bindVertexArray(null); gl.useProgram(prog);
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
    gl.uniform1f(U.uYaw, Math.max(-0.3, Math.min(0.3, look * 0.6)));
    const shake = (reduced ? 0.2 : 1) * rushDown * rushDown * 0.028;
    gl.uniform1f(U.uPitch, -k1 * 0.6 + k2 * 0.45 - k3 * 0.5 + jolt + Math.sin(T * 13) * 0.008 * turns + shake * (Math.sin(T * 41) + 0.6 * Math.sin(T * 67 + 1)));
    const hitT = R >= S_SPLASH ? R - S_SPLASH : -1, tumble = hitT >= 0 ? Math.sin(hitT * 4.5) * 0.45 * Math.exp(-hitT * 1.3) : 0;   // knocked round by the hit
    gl.uniform1f(U.uRoll, spin + shake * Math.sin(T * 53 + 2) + tumble - bank * 0.9 - lat * 0.55 + twist * 2.2 + Math.sin(T * 7.3) * 0.02 + shaft * Math.sin(T * 2.1) * 0.25);
    gl.uniform1f(U.uBank, -bank);
    gl.uniform1f(U.uDrop, fallUp);
    gl.uniform1f(U.uWrap, Math.max(shaft, drop, splat * 0.35, 0.1 * drag * turns, rush * 0.6));   // the goo up round you, thicker as it drags   // in a fall the fluid's all round you
    gl.uniform1f(U.uVat, drop * (0.55 + 0.45 * smooth(S_DROP + 0.4, S_FOOT, R)));   // only the last one has the vat's light at its foot, swelling as it nears
    gl.uniform1f(U.uSplat, (reduced ? 0.4 : 1) * Math.max(splat, 0.22 * drag * turns));
    gl.uniform1f(U.uSplash, 0);
    // out of the pipe's foot into the vat's air, then the hit; you're in the goo till the drop pours you out of it
    const outK = footK, fallK = clamp01((R - S_FOOT) / (S_SPLASH - S_FOOT));
    gl.uniform1f(U.uOut, outK * (1 - splashA));
    gl.uniform1f(U.uZs, 9 * Math.pow(1 - fallK, 1.5) + 0.05);   // the vat's surface below you, rushing up
    gl.uniform1f(U.uImp, R >= S_SPLASH ? R - S_SPLASH : -1);
    gl.uniform1f(U.uFlash, R > S_SPLASH ? Math.exp(-(R - S_SPLASH) * 9) * 0.4 : 0);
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
