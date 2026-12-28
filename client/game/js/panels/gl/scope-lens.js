// THE TELESCOPE'S GLASS: what the finished frame goes through while your eye is at an eyepiece (freelook-view.js
// owScope and the standing vantages). windshield.js calls it last of all, on whichever thread painted, with the frame's
// own 2-D canvas; star-chart.js puts the moon and the constellations through the same one, so they bend with the sky.
//
// What an eyepiece does to a picture, in the order the light meets it:
//   barrel        the picture bulges: LENS.k1 and k2, so a straight wall bows out toward the rim
//   seeing        warm air between you and a far thing makes it swim, more the longer the lens (`seeing`)
//   colour        red and blue come to slightly different sizes, so an edge near the rim is fringed
//   soft rim      the field is curved, so the rim is out of focus while the middle is sharp
//   focus         the whole of it soft for a moment as the draw-tube slides (`blur`)
//   field stop    a round edge with a thin colour to it, the inside of the tube faintly lit past it, then black
//   your pupil    swing the tube fast and a shadow comes in from the side, because your eye is no longer behind it
//
// The numbers a frame hands over are `v.scopeLens` (plain data, so they reach the street's worker with the view):
//   { open 0..1, blur 0..1, swing [x, y] -1..1, seeing 0..1, t seconds }
//
// ⚠ NOTHING HERE MAY FAIL THE FRAME. With no WebGL2 (or a lost context) the round field is cut in 2-D and the picture in
// it is plain.
import { layerProgram } from './core/program.js';
import { filterBound } from './core/texture.js';

// The field's radius on the screen and the radius of the picture that fills it, as shares of the canvas's short side.
// `src` is the half height exactly, so the rim shows the frame's own edge and nothing past it is ever asked for.
export const LENS = { field: 0.472, src: 0.5, k1: 0.13, k2: 0.17 };
// how much larger the middle of the field is than the frame drew it, for the magnification a view says it has
export const LENS_MID = LENS.field / LENS.src * (1 + LENS.k1 + LENS.k2);

// A point of the frame through the lens, both in px from the middle, for a `short` px short side: where the eye sees the
// thing the frame drew at `r`. The shader goes the other way (screen to frame); this is its inverse, by Newton's method.
export function lensOut(r, short) {
  const R = LENS.field * short, S = LENS.src * short, K = 1 + LENS.k1 + LENS.k2, y = r / S * K;
  let q = Math.min(1.2, r / S);
  for (let i = 0; i < 6; i++) {
    const q2 = q * q, f = q * (1 + LENS.k1 * q2 + LENS.k2 * q2 * q2) - y, d = 1 + 3 * LENS.k1 * q2 + 5 * LENS.k2 * q2 * q2;
    q -= f / d;
  }
  return q * R;
}
// and the shader's own way round: the frame's radius under a radius on the screen
export function lensIn(r, short) {
  const q = r / (LENS.field * short), q2 = q * q;
  return q * (1 + LENS.k1 * q2 + LENS.k2 * q2 * q2) / (1 + LENS.k1 + LENS.k2) * LENS.src * short;
}

const VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uSize;    // the canvas, px
uniform vec4 uGeom;    // field radius px, source radius px, k1, k2
uniform vec4 uEye;     // open, blur, seeing, seconds
uniform vec2 uSwing;
uniform float uOver;   // 1: an overlay (the star chart), its own alpha kept and nothing drawn outside the field
out vec4 outColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec4 at(vec2 px) { return texture(uTex, clamp(px / uSize, 0.0, 1.0)); }
// Catmull-Rom in five taps: the middle is drawn about a fifth larger than the frame painted it, and bilinear softens that
vec4 sharp(vec2 px) {
  vec2 c = floor(px - 0.5) + 0.5, f = px - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = c - 1.0, t3 = c + 2.0, t12 = c + w2 / w12;
  vec4 s = at(vec2(t12.x, t0.y)) * (w12.x * w0.y) + at(vec2(t0.x, t12.y)) * (w0.x * w12.y)
    + at(t12) * (w12.x * w12.y) + at(vec2(t3.x, t12.y)) * (w3.x * w12.y) + at(vec2(t12.x, t3.y)) * (w12.x * w3.y);
  float k = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(s / k, 0.0);
}
void main() {
  vec2 mid = uSize * 0.5, d = gl_FragCoord.xy - mid;
  float R = uGeom.x, S = uGeom.y, q = length(d) / R;
  // past the tube's wall there is only black, and the work stops there
  if (q > 1.09) { outColor = vec4(0.0, 0.0, 0.0, uOver > 0.5 ? 0.0 : 1.0); return; }
  // past the stop, the wall of the tube has the edge of the field on it, turned back on itself
  float qi = q > 1.0 ? 2.0 - q : q, q2 = qi * qi;
  vec2 dir = q > 1e-4 ? d / (q * R) : vec2(0.0);
  float bend = (1.0 + uGeom.z * q2 + uGeom.w * q2 * q2) / (1.0 + uGeom.z + uGeom.w);
  vec2 src = mid + dir * qi * bend * S;
  if (uEye.z > 0.0) {
    // two sizes of swim, both slow, in frame px
    vec2 g = src / S;
    float t = uEye.w;
    vec2 n = vec2(noise(g * 7.0 + vec2(0.0, -t * 0.9)), noise(g * 7.0 + vec2(31.0, -t * 1.1))) - 0.5;
    n += 0.5 * (vec2(noise(g * 19.0 + vec2(5.0, -t * 2.3)), noise(g * 19.0 + vec2(57.0, -t * 2.0))) - 0.5);
    src += n * uEye.z * S * 0.010;
  }
  // how soft it is here, frame px: the curved field at the rim, and the focus while the tube slides
  float px = S / 400.0, rim = smoothstep(0.62, 1.0, qi);
  float blur = px * (3.0 * rim * rim + 9.0 * uEye.y) + (q > 1.0 ? 5.0 * px : 0.0);
  // red and blue at slightly different sizes: nothing in the middle, about two px at the rim
  vec2 fringe = dir * px * (2.1 * q2 * qi + 1.4 * uEye.y * qi);
  vec4 c;
  if (uOver > 0.5) c = blur < 0.6 ? at(src) : vec4(0.0);
  else c = sharp(src);
  if (uOver < 0.5 && q2 > 0.04) { float r = sharp(src + fringe).r, b = sharp(src - fringe).b; c.r = r; c.b = b; }
  if (blur >= 0.35) {
    vec4 s = vec4(0.0);
    float a = hash(gl_FragCoord.xy) * 6.2831853;
    for (int i = 0; i < 14; i++) {
      float k = (float(i) + 0.5) / 14.0, an = a + float(i) * 2.3999632;
      vec2 o = vec2(cos(an), sin(an)) * sqrt(k) * blur;
      // the rim is drawn out along the circle more than across it, which is what a cheap eyepiece does to a light
      vec2 side = vec2(-dir.y, dir.x);
      o += side * dot(o, side) * 0.9 * rim;
      if (uOver > 0.5) s += at(src + o);
      else s += vec4(at(src + o + fringe).r, at(src + o).g, at(src + o - fringe).b, 1.0);
    }
    s /= 14.0;
    c = uOver > 0.5 ? s : mix(c, s, smoothstep(0.35, 1.1, blur));
  }
  // darker toward the rim, as the light there comes through less of the glass
  float vig = 1.0 - 0.42 * smoothstep(0.55, 1.0, qi) * q2;
  // your pupil: the shadow on the side you're swinging toward, and the whole field closing round the middle as you put
  // your eye to it (open 0 is black)
  float off = length(uSwing);
  vec2 pc = (off > 1e-4 ? uSwing / off : vec2(0.0)) * off * -0.34;
  vig *= 1.0 - smoothstep(1.0 - 0.10 * off, 1.32 - 0.12 * off, length(d / R - pc)) * min(1.0, off * 1.6);
  float open = uEye.x, iris = 1.0 - smoothstep(open * 1.25 - 0.22, open * 1.25 + 0.02, qi);
  vig *= open >= 0.999 ? 1.0 : iris;
  float aa = 1.2 / R, inside = 1.0 - smoothstep(1.0 - aa - 0.004, 1.0 + aa, q);
  if (uOver > 0.5) { outColor = c * vig * inside; return; }
  vec3 col = c.rgb * vig;
  // the stop's own edge: a hair of orange inside a hair of blue
  float e1 = exp(-pow((q - 0.990) / 0.0045, 2.0)), e2 = exp(-pow((q - 0.9985) / 0.0035, 2.0));
  float lum = dot(col, vec3(0.3, 0.6, 0.1));
  col += (vec3(0.34, 0.13, -0.05) * e1 + vec3(-0.10, 0.05, 0.34) * e2) * (0.12 + lum) * iris;
  // the inside of the tube, blacked but not perfectly
  float wall = (1.0 - smoothstep(1.0, 1.085, q)) * 0.17;
  col = mix(c.rgb * wall * iris, max(col, 0.0), inside);
  col += (hash(gl_FragCoord.xy + 7.0) - 0.5) / 255.0;
  outColor = vec4(col, 1.0);
}`;

let G = null, tried = false, usedAt = 0, reaper = 0;
const IDLE_MS = 20000;   // a context kept this long after the last look, so stepping back up doesn't make another

function make() {
  const cv = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(4, 4) : document.createElement('canvas');
  const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const pr = layerProgram(gl, VS, FS, 'telescope lens');
  const u = {};
  for (const n of ['uTex', 'uSize', 'uGeom', 'uEye', 'uSwing', 'uOver']) u[n] = gl.getUniformLocation(pr, n);
  const tex = gl.createTexture(), vao = gl.createVertexArray();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  filterBound(gl, { wrap: gl.CLAMP_TO_EDGE });
  return { cv, gl, pr, u, tex, vao };
}
export function scopeLensFree() {
  if (!G) return;
  try { G.gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* gone already */ }
  G = null; tried = false;
}
// let go of the context once nobody has looked for a while (checked on a timer, since the frames stop coming)
function reap() {
  reaper = 0;
  const left = IDLE_MS - (performance.now() - usedAt);
  if (left <= 0) scopeLensFree(); else reaper = setTimeout(reap, left + 50);
}

// The plain round field, for a browser with no WebGL2 to spare: the picture as it is, cut to the circle.
function plain(ctx, W, H, o, over) {
  const R = LENS.field * Math.min(W, H) * Math.max(0.001, o.open ?? 1);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  const g = ctx.createRadialGradient(W / 2, H / 2, R * 0.72, W / 2, H / 2, R);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.9, 'rgba(0,0,0,0.35)'); g.addColorStop(1, '#000');
  ctx.globalCompositeOperation = over ? 'destination-out' : 'source-over';
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** The canvas `src` (W by H px) through the eyepiece and back onto `ctx`, which may be src's own context.
 *  `over`: src is an overlay with alpha (the star chart), so outside the field is clear, not black. */
export function scopeLens(ctx, src, W, H, o, over = false) {
  if (!o || !(W > 8) || !(H > 8)) return false;
  usedAt = performance.now();
  if (!G && !tried) {
    tried = true;
    try { G = make(); } catch (e) { console.warn('[scope] no lens, the plain field:', e && e.message); G = null; }
  }
  if (!G || G.gl.isContextLost()) { if (G) { G = null; } plain(ctx, W, H, o, over); return false; }
  if (!reaper) reaper = setTimeout(reap, IDLE_MS);
  const { cv, gl, pr, u, tex, vao } = G, short = Math.min(W, H);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  gl.viewport(0, 0, W, H);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
  gl.useProgram(pr); gl.bindVertexArray(vao);
  gl.uniform1i(u.uTex, 0);
  gl.uniform2f(u.uSize, W, H);
  gl.uniform4f(u.uGeom, LENS.field * short, LENS.src * short, LENS.k1, LENS.k2);
  gl.uniform4f(u.uEye, o.open ?? 1, o.blur || 0, o.seeing || 0, (o.t || 0) % 1000);
  gl.uniform2f(u.uSwing, o.swing?.[0] || 0, -(o.swing?.[1] || 0));
  gl.uniform1f(u.uOver, over ? 1 : 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(cv, 0, 0);
  ctx.restore();
  return true;
}
