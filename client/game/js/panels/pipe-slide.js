// THE PIPE: the slide out of the Collapse and into the Clone Facility's vat (plugins/prologue sends
// `pipe_slide` on that step and holds the wake for msg.ms). First person down a corrugated steel
// tube in a rush of green vat fluid, light coming in at small portholes, banked twists and turns,
// then a pitch over into a straight drop and a splash into the vat. You go feet first and see yourself: legs out
// ahead, swung to the outer wall in a bend with the hands thrown out to brace, arms up over your head for the drop. Click or Esc skips it.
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

// The ride's clock, as fractions of msg.ms (9.6 s by default).
const T_IN = 0.06, T_DROP = 0.72, T_SPLASH = 0.89, T_OUT = 0.95;

const VS = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p; gl_Position = vec4(p, 0., 1.); }`;

const FS = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform vec2 uRes; uniform float uT, uS, uYaw, uPitch, uRoll, uBank, uDrop, uSplash, uFade, uSpeed, uLite;
uniform float uSway, uBrace, uKnee, uArmsUp, uTilt, uFigOn;
uniform sampler2D uFig;   // your figure (pipe-body.js) on the key colour, or nothing yet
const float R = 0.9, PI = 3.14159265, WIN = 3.4, RIB = 0.32;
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
    if (r > 0.82 && d < 0.22 * (1. - life)) duv = (g - ctr) * 0.25;
  }
  uv += duv;
  vec3 dir = normalize(vec3(uv, 1.25));
  dir.yz = rot(-uTilt) * dir.yz;          // your head tipped forward to look down yourself at your feet
  vec3 bdir = dir;                        // the ray in your body's frame, before the view swings and banks
  dir.xy = rot(uRoll) * dir.xy;
  dir.yz = rot(uPitch) * dir.yz;
  dir.xz = rot(uYaw) * dir.xz;
  // The bend: the tube's axis curves away with distance, so bend the ray the other way as it goes.
  vec3 ro = vec3(0., -R * 0.76, 0.);   // your eye a hand above your shoulders, lying back in the stream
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
  float fw = mix(0.72, PI + 0.1, uDrop);                         // half-width of the fluid band, radians
  vec2 dn = rot(uRoll) * vec2(0., -1.);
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
    float flow = zw * 0.9 - uT * (2.6 + uSpeed * 0.25);
    float streak = n2(vec2(ang * 9., flow * 1.8)) * 0.6 + n2(vec2(ang * 23., flow * 4.)) * 0.4;
    float foam = smoothstep(0.62, 0.85, streak) + smoothstep(fw - 0.18, fw - 0.02, da) * 0.6;
    vec3 fl = mix(vec3(0.05, 0.55, 0.16), vatG, streak) * 1.15;
    fl = mix(fl, vec3(0.75, 1.0, 0.8), clamp(foam, 0., 1.) * 0.55);
    fl += vatG * 0.25 * sin(flow * 6. + ang * 4.) * 0.5;
    col = mix(col, fl, inF * 0.92);
  }
  // ── Depth: the far tube goes dark, then green as the vat comes up under you in the drop.
  float fog = 1. - exp(-t * 0.16);
  vec3 farC = mix(vec3(0.01, 0.025, 0.015), vatG * 0.9, uDrop * uDrop);
  col = mix(col, farC, fog);
  float r2 = length(uv);
  col += vatG * uDrop * uDrop * exp(-r2 * r2 * 10.) * 1.6;         // the vat's light at the bottom
  // Speed: a blur of the ribs toward the edge of your eyes.
  col *= 1. - 0.35 * smoothstep(0.6, 1.5, r2) * (0.6 + 0.4 * sin(zw * 2. * PI / RIB * 2.));
  // ── You. The real figure once it's drawn (pipe-body.js, keyed off its magenta); till then a stand-in of capsules.
  if (uFigOn > 0.5) {
    vec4 fg = texture(uFig, (v * 0.5 + 0.5) + duv * 0.05);
    vec3 c8 = fg.rgb * 255.;
    float key = clamp((min(c8.r, c8.b) - c8.g - abs(c8.r - c8.b) * 1.2 - 45.) / 50., 0., 1.);
    col = mix(fg.rgb * vec3(0.92, 1.04, 0.95), col, key);
  } else
  // ── The stand-in: marched through a body of capsules, lit green from the fluid under you and by each window as you pass it.
  {
    float bt = 0.05, hit = -1.;
    int N = uLite > 0.5 ? 28 : 48;
    for (int i = 0; i < 48; i++) {
      if (i >= N) break;
      float dd = body(bdir * bt - vec3(0., 0.27, 0.));
      if (dd < 0.0015) { hit = bt; break; }
      bt += dd;
      if (bt > 2.4) break;
    }
    if (hit > 0.) {
      vec3 bp = bdir * hit - vec3(0., 0.27, 0.), bn = bodyN(bp);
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
  // ── The splash: a green wall, bubbles running up through it.
  if (uSplash > 0.) {
    float bub = 0.;
    for (int L = 0; L < 3; L++) {
      float sc = 5. + float(L) * 4.;
      vec2 bq = uv * sc;
      float col0 = floor(bq.x); float rs = h1(col0 + float(L) * 17.);
      bq.y += uT * (3. + rs * 5.) + rs * 9.;             // each column rises at its own pace
      vec2 bc = floor(bq); float br = h2(bc + float(L) * 3.1);
      vec2 off = vec2(h2(bc + 7.) - 0.5, h2(bc + 13.) - 0.5) * 0.5 + vec2(sin(uT * 6. + br * 20.) * 0.08, 0.);
      float rad = 0.08 + 0.2 * h2(bc + 29.);
      float d = length(fract(bq) - 0.5 - off);
      bub += (smoothstep(rad, rad * 0.7, d) - smoothstep(rad * 0.6, rad * 0.3, d) * 0.6) * step(0.8, br);
    }
    vec3 sp = mix(vec3(0.08, 0.6, 0.22), vec3(0.6, 1.0, 0.7), bub * 0.7);
    sp += vatG * 0.4 * n2(uv * 3. + uT);
    col = mix(col, sp, uSplash);
  }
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

function program(gl) {
  const sh = (type, src) => compileShader(gl, type, src, 'pipe-slide');
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
  gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

// ── Sound: SIREN one-shots (audio-engine.js `playSfx`). ──
const NZ = (type, hz, q, a, d, s, r, gain, delay = 0) => ({ waveform: 'noise', noiseMix: 1, filter: { type, freq: hz, q }, adsr: { a, d, s, r }, gain, ...(delay ? { delay } : {}) });
function sfx(id, duration, layers, gain = 1) {
  const A = window.AudioEngine;
  if (!A?.playSfx) return;
  try { A.playSfx({ id, category: 'sfx', priority: 6, config: { duration, layers } }, gain); } catch { /* no audio */ }
}
function rideSound(sec) {
  const slide = sec * T_DROP, drop = sec * (T_SPLASH - T_DROP);
  // The rush of fluid round you, and the tube's low roar.
  sfx('pipe-rush', slide, [NZ('lowpass', 900, 0.7, 0.5, 0, 1, 0.6, 0.09), NZ('bandpass', 2400, 0.6, 0.8, 0, 1, 0.6, 0.025),
    { waveform: 'sine', freq: 46, adsr: { a: 0.6, d: 0, s: 1, r: 0.6 }, gain: 0.04 }]);
  // The drop: the roar opens up and climbs.
  sfx('pipe-drop', drop, [NZ('highpass', 1200, 0.5, drop * 0.8, 0, 1, 0.2, 0.08, slide - 0.3), NZ('lowpass', 600, 0.7, 0.3, 0, 1, 0.2, 0.09, slide - 0.3),
    { waveform: 'sawtooth', freq: 70, pitchBend: { to: 160, time: drop }, filter: { type: 'lowpass', freq: 400, q: 1 }, adsr: { a: 0.3, d: 0, s: 1, r: 0.2 }, gain: 0.02, delay: slide - 0.3 }]);
}
function clack(g) {
  sfx('pipe-clack', 0.05, [NZ('bandpass', 1500 + Math.random() * 900, 3, 0.001, 0.05, 0, 0.03, 0.05 * g),
    { waveform: 'sine', freq: 260 + Math.random() * 80, adsr: { a: 0.001, d: 0.08, s: 0, r: 0.04 }, gain: 0.03 * g }]);
}
function slosh() {
  sfx('pipe-slosh', 0.3, [NZ('bandpass', 700 + Math.random() * 500, 1.2, 0.04, 0.35, 0, 0.2, 0.06)]);
}
function splash() {
  sfx('pipe-splash', 0.4, [NZ('lowpass', 2600, 0.6, 0.004, 0.9, 0, 0.6, 0.16), NZ('bandpass', 5200, 0.8, 0.002, 0.3, 0, 0.2, 0.06),
    { waveform: 'sine', freq: 70, pitchBend: { to: 38, time: 0.4 }, adsr: { a: 0.003, d: 0.5, s: 0, r: 0.2 }, gain: 0.12 },
    NZ('lowpass', 420, 0.8, 0.3, 1.0, 0, 0.6, 0.05, 0.35)]);
}

// The turns: the tube's heading off the straight, radians, at fraction f of the slide. Three bends
// one way and another, getting tighter, then it straightens to pitch over.
function heading(f) {
  return 0.34 * Math.sin(f * 9.4) + 0.22 * Math.sin(f * 15.3 + 1.1) + 0.12 * Math.sin(f * 23.7 + 0.4);
}

export function playPipeSlide(msg) {
  if (_live) _live.close();
  const ms = Math.max(2000, Number(msg?.ms) || 9600), sec = ms / 1000;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lite = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  injectCss();
  const root = document.createElement('div');
  root.className = 'ps-overlay';
  const cv = document.createElement('canvas');
  const skip = document.createElement('div');
  skip.className = 'ps-skip'; skip.textContent = 'click to skip';
  root.append(cv, skip);
  document.body.appendChild(root);
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false });
  let prog = null;
  try { if (gl) prog = program(gl); } catch (e) { console.error('[pipe-slide]', e?.message); }
  let raf = 0, done = false, lastRib = 0, nextSlosh = 0.4, splashed = false;
  const close = () => {
    if (done) return; done = true;
    cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey, true);
    root.classList.add('ps-out');
    setTimeout(() => { root.remove(); gl?.getExtension('WEBGL_lose_context')?.loseContext(); fig?.dispose(); fig = null; }, 550);
    if (_live === live) _live = null;
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  addEventListener('keydown', onKey, true);
  root.addEventListener('click', close);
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
  for (const n of ['uRes', 'uT', 'uS', 'uYaw', 'uPitch', 'uRoll', 'uBank', 'uDrop', 'uSplash', 'uFade', 'uSpeed', 'uLite', 'uSway', 'uBrace', 'uKnee', 'uArmsUp', 'uTilt', 'uFigOn', 'uFig']) U[n] = gl.getUniformLocation(prog, n);
  // your own figure, drawn by ROOM's renderer off screen and handed over as a texture each frame (pipe-body.js)
  let fig = null;
  const figTex = texture2D(gl, { w: 1, h: 1 });   // linear, clamped; the figure is uploaded over it each frame
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const figScale = lite ? 0.45 : 0.6;
  createPipeBody({ look: msg?.look, sex: msg?.sex, you: msg?.you, width: Math.round(innerWidth * figScale), height: Math.round(innerHeight * figScale) })
    .then((b) => { if (done) b?.dispose(); else fig = b; }).catch((e) => console.error('[pipe-slide] body', e?.message));
  const scale = lite ? 0.5 : Math.min(1, (window.devicePixelRatio || 1)) * 0.85;
  if (!reduced) rideSound(sec);
  const t0 = performance.now();
  let s = 0, last = t0;
  // your body's answer to the ride, lagged behind it so it's thrown and then catches up
  const B = { sway: 0, brace: 0, knee: 0.2 };
  const frame = (now) => {
    if (done) return;
    const T = (now - t0) / 1000, f = T / sec, dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (f >= 1) { close(); return; }
    const W = Math.max(1, Math.round(innerWidth * scale)), H = Math.max(1, Math.round(innerHeight * scale));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    gl.viewport(0, 0, W, H);
    // Speed, m/s: away from the mouth, steady through the turns, then the drop.
    const drop = smooth(T_DROP, T_DROP + 0.1, f);
    const speed = 3 + 5 * smooth(0, 0.15, f) + 1.5 * smooth(0.3, T_DROP, f) + 9 * drop;
    s += speed * dt;
    // Turns: look along the bend ahead (the heading a little ahead of now, less the heading now),
    // and bank into it; a reduced-motion player gets the gentlest version of the same ride.
    const sf = clamp01(f / T_DROP), amp = (reduced ? 0.35 : 1) * (1 - drop);
    const look = (heading(Math.min(1, sf + 0.06)) - heading(sf)) * 6 * amp;
    const rate = (heading(Math.min(1, sf + 0.01)) - heading(Math.max(0, sf - 0.01))) * 50;
    const bank = Math.max(-0.75, Math.min(0.75, rate * 0.4)) * amp;
    // The pitch over: the tube kinks down and you go with it, then you're looking straight along
    // it again, which is now straight down.
    const kink = smooth(T_DROP - 0.04, T_DROP + 0.02, f) * (1 - smooth(T_DROP + 0.02, T_DROP + 0.08, f));
    const splashA = smooth(T_SPLASH - 0.01, T_SPLASH + 0.02, f);
    if (!splashed && f >= T_SPLASH) { splashed = true; if (!reduced) splash(); }
    // Rib clacks, one every few ribs, thinning out to a rattle at speed; and the slosh in the turns.
    if (!reduced && f < T_SPLASH) {
      const ribs = Math.floor(s / (0.32 * 4));
      if (ribs !== lastRib) { lastRib = ribs; clack(0.6 + Math.abs(bank) * 0.5); }
      if (T > nextSlosh && f < T_DROP) { slosh(); nextSlosh = T + 0.5 + Math.random() * 0.7 - Math.abs(bank) * 0.25; }
    }
    // The body: legs swung to the outer wall and the hands out to brace in a bend, knees up over the bumps,
    // straight and arms up over your head for the drop. Eased, so it lags and overshoots a little.
    const lag = (k, want, rate) => { B[k] += (want - B[k]) * Math.min(1, dt * rate); };
    lag('sway', (-bank / 0.75) * (1 - drop), 4.5);
    lag('brace', Math.min(1, Math.abs(bank) / 0.5) * (1 - drop), 6);
    lag('knee', (0.22 + 0.35 * Math.abs(bank) + 0.08 * Math.sin(T * 5.3)) * (1 - drop) + 0.05 * drop, 5);
    gl.uniform1f(U.uSway, B.sway);
    gl.uniform1f(U.uBrace, B.brace);
    gl.uniform1f(U.uKnee, B.knee);
    gl.uniform1f(U.uArmsUp, drop);
    gl.uniform1f(U.uTilt, 0.6 + 0.08 * drop);   // the same tip as the figure's camera (pipe-body.js)
    // the figure: drawn every frame once its lit programs are ready; the stand-in until then
    let figOn = 0;
    if (fig) {
      const winL = Math.pow(0.5 + 0.5 * Math.sin(s / 3.4 * 2 * Math.PI + 1.3), 6);
      fig.frame({ sway: B.sway, brace: B.brace, knee: B.knee, up: drop, tilt: 0.6 + 0.08 * drop, fov: 77, window: winL, green: 0.5 + drop });
      if (fig.finished) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, figTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fig.canvas);
        figOn = 1;
      }
    }
    gl.uniform1i(U.uFig, 0);
    gl.uniform1f(U.uFigOn, figOn);
    gl.uniform2f(U.uRes, W, H);
    gl.uniform1f(U.uT, T);
    gl.uniform1f(U.uS, s);
    // Held to a glance round the bend: any further and you're staring into the near wall.
    gl.uniform1f(U.uYaw, Math.max(-0.28, Math.min(0.28, look * 0.6)));
    gl.uniform1f(U.uPitch, -kink * 0.5 + Math.sin(T * 13) * 0.008 * (1 - drop));
    gl.uniform1f(U.uRoll, -bank * 0.9 + Math.sin(T * 7.3) * 0.02);
    gl.uniform1f(U.uBank, -bank);
    gl.uniform1f(U.uDrop, drop);
    gl.uniform1f(U.uSplash, splashA);
    gl.uniform1f(U.uFade, smooth(0, T_IN, f) * (1 - smooth(T_OUT, 1, f) * 0.3));
    gl.uniform1f(U.uSpeed, speed);
    gl.uniform1f(U.uLite, lite ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}
