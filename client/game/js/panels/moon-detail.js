// THE MOON UP CLOSE, for a telescope (star-chart.js draws it over the view at an observatory vantage).
//
// The face is moon-face.js's bake, the same moon as GLASS's sky disc, at 2048 px with its relief. It's baked in a
// worker (a 256 px one stands in, synchronously, for the first frames), then lit on the GPU in a small WebGL2
// canvas: each pixel's normal from the sphere and the height field, a lunar BRDF (Lommel-Seeliger blended with
// Lambert, so the full moon is flat-lit to the limb as the real one is, with a touch of opposition surge), shadows
// marched along the sun across the height field so craters near the terminator throw long ones, and earthshine on
// the night side, strongest at a crescent. The lit picture is cached and only redrawn when the phase, the limb's
// tilt or the size move. Without WebGL2 it falls back to the albedo under a drawn terminator.
//
// ⚠ THE FACE IS HELD UPRIGHT AND ONLY THE LIGHT TURNS. `tilt` is the direction of the bright limb, which tracks the
// sun round most of a circle in a month; the moon is tidally locked, so its seas stay put (windshield.js drawMoon
// says the same for the sky disc).
import { bakeMoon } from './moon-face.js';
import { layerProgram } from './gl/core/program.js';
import { filterBound } from './gl/core/texture.js';

const FULL = 2048;
let bake = null, pending = false, glr = null, glFailed = false, albedoCv = null;

function face() {
  if (!bake) bake = bakeMoon(256, true);
  if (!pending && bake.N < FULL && typeof Worker === 'function') {
    pending = true;
    try {
      const w = new Worker(new URL('./moon-face-worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => { bake = e.data; albedoCv = null; if (glr) glr.dirty = true; w.terminate(); };
      w.onerror = () => w.terminate();
      w.postMessage({ N: FULL });
    } catch { /* stays at 256 */ }
  }
  return bake;
}

const VS = `#version 300 es
in vec2 aP; out vec2 vP;
void main() { vP = aP; gl_Position = vec4(aP, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
in vec2 vP; out vec4 outColor;
uniform sampler2D uAlb, uH;
uniform vec3 uL;        // the sun, in the face's frame: x right, y down, z toward the viewer
uniform float uCosA;    // cos of the phase angle: 1 full, -1 new
uniform float uN;       // the bake's size in texels
uniform float uPx;      // one output pixel, in disc radii
uniform float uRelief;
float H(vec2 p) {
  // a manual bilinear: R32F isn't filterable everywhere
  vec2 t = (p * 0.5 + 0.5) * uN - 0.5, f = fract(t); ivec2 i = ivec2(floor(t)), m = ivec2(uN) - 1;
  float a = texelFetch(uH, clamp(i, ivec2(0), m), 0).r, b = texelFetch(uH, clamp(i + ivec2(1, 0), ivec2(0), m), 0).r;
  float c = texelFetch(uH, clamp(i + ivec2(0, 1), ivec2(0), m), 0).r, d = texelFetch(uH, clamp(i + ivec2(1, 1), ivec2(0), m), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y) * uRelief;
}
void main() {
  vec2 p = vec2(vP.x, -vP.y);
  float r = length(p);
  if (r > 1.0) { outColor = vec4(0.0); return; }
  vec4 alb = texture(uAlb, p * 0.5 + 0.5);
  float z = sqrt(max(1.0 - r * r, 0.0025));
  vec3 ns = vec3(p, z);
  // the surface as a height field over the screen: the sphere plus the relief, its normal from both slopes
  float e = max(uPx, 2.0 / uN), h0 = H(p);
  float hx = (H(p + vec2(e, 0.0)) - H(p - vec2(e, 0.0))) / (2.0 * e), hy = (H(p + vec2(0.0, e)) - H(p - vec2(0.0, e))) / (2.0 * e);
  vec3 n = normalize(vec3(p.x / z - hx, p.y / z - hy, 1.0));
  float mu0 = dot(n, uL), mu = max(n.z, 0.05);
  // shadows: march toward the sun along the local ground; the light's height over it rises at its elevation
  float shade = 1.0, mus = dot(ns, uL);
  if (mu0 > 0.0 && mus > -0.05) {
    vec3 lt = uL - ns * mus; float lt2 = length(lt);
    if (lt2 > 1e-3) {
      vec2 dir = lt.xy / lt2; float rise = max(mus, 0.0) / lt2, s = 1.5 / uN;
      for (int i = 0; i < 28; i++) {
        s *= 1.22;
        vec2 q = p + dir * s;
        if (dot(q, q) > 1.0) break;
        float over = H(q) - (h0 + s * rise);
        shade = min(shade, 1.0 - smoothstep(0.0, 1.5 / uN, over));
      }
    }
  }
  float lam = max(mu0, 0.0), ls = 2.0 * lam / (lam + mu);
  float brdf = mix(lam, ls, 0.7) * (1.0 + 0.25 * smoothstep(0.985, 1.0, uCosA));
  vec3 col = alb.rgb * brdf * shade * 1.08;
  // earthshine: the earth is full when the moon is new
  col += alb.rgb * vec3(0.55, 0.64, 0.86) * 0.05 * (1.0 - uCosA) * 0.5;
  col = 1.0 - exp(-col * 1.9);
  float a = alb.a * (1.0 - smoothstep(1.0 - 1.5 * uPx, 1.0, r));
  outColor = vec4(col * a, a);
}`;

function makeGL() {
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return null;
  const pr = layerProgram(gl, VS, FS, 'moon detail');   // gl/core/program.js; throws with the log, as before
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const loc = gl.getAttribLocation(pr, 'aP'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(pr, n);
  return { cv, gl, pr, vao, tA: gl.createTexture(), tH: gl.createTexture(), src: null, key: '', dirty: true,
    u: { alb: U('uAlb'), h: U('uH'), L: U('uL'), cosA: U('uCosA'), n: U('uN'), px: U('uPx'), relief: U('uRelief') } };
}

function upload(r, b) {
  const { gl } = r;
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.bindTexture(gl.TEXTURE_2D, r.tA);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, b.N, b.N, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(b.rgba.buffer, b.rgba.byteOffset, b.rgba.length));
  gl.generateMipmap(gl.TEXTURE_2D);
  filterBound(gl, { mip: true, wrap: gl.CLAMP_TO_EDGE });
  gl.bindTexture(gl.TEXTURE_2D, r.tH);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, b.N, b.N, 0, gl.RED, gl.FLOAT, b.height);
  filterBound(gl, { nearest: true });
  r.src = b;
}

// the lit moon as a canvas of side D, or null if there's no WebGL2
function litMoon(D, cosA, sinA, tilt) {
  if (glFailed) return null;
  try { glr ||= makeGL(); } catch (e) { console.warn('[moon] telescope shader failed; flat moon', e); glr = null; }
  if (!glr) { glFailed = true; return null; }
  const b = face(), key = `${D}|${cosA.toFixed(4)}|${tilt.toFixed(3)}|${b.N}`;
  if (key === glr.key && !glr.dirty) return glr.cv;
  const { gl, u } = glr;
  if (glr.src !== b) upload(glr, b);
  if (glr.cv.width !== D) { glr.cv.width = D; glr.cv.height = D; }
  gl.viewport(0, 0, D, D);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(glr.pr); gl.bindVertexArray(glr.vao);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, glr.tA); gl.uniform1i(u.alb, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, glr.tH); gl.uniform1i(u.h, 1);
  gl.uniform3f(u.L, Math.cos(tilt) * sinA, Math.sin(tilt) * sinA, cosA);
  gl.uniform1f(u.cosA, cosA); gl.uniform1f(u.n, b.N); gl.uniform1f(u.px, 2 / D); gl.uniform1f(u.relief, 1.6);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.activeTexture(gl.TEXTURE0);
  glr.key = key; glr.dirty = false;
  return glr.cv;
}

function flatFace(b) {
  if (albedoCv && albedoCv.width === b.N) return albedoCv;
  const c = document.createElement('canvas'); c.width = c.height = b.N;
  const g = c.getContext('2d'), img = g.createImageData(b.N, b.N);
  img.data.set(b.rgba); g.putImageData(img, 0, 0);
  return (albedoCv = c);
}

// The face's albedo as a canvas, the best bake there is so far: GLASS's sky disc is scaled down from this
// (windshield.js moonFaceSprite), so the naked eye and the eyepiece see the same high-res face. The first call
// starts the 2048 bake; until it lands this is the 256 stand-in, and the canvas changes when it does.
export function moonFaceCanvas() { return flatFace(face()); }

// the moon at (x, y), radius R in pixels, `phase` 0..1 (0 new, 0.5 full), its bright limb toward `tilt` radians
export function drawMoonDetail(g, x, y, R, phase, tilt) {
  if (!(R > 1)) return;
  const lit = (1 - Math.cos(phase * Math.PI * 2)) / 2, cosA = 2 * lit - 1, sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  if (lit < 0.02) return;
  g.save();
  g.translate(x, y);
  // a soft glow round it, brighter the fuller it is
  const halo = g.createRadialGradient(0, 0, R * 0.95, 0, 0, R * (1.6 + lit));
  halo.addColorStop(0, `rgba(220,226,240,${0.18 * lit})`); halo.addColorStop(1, 'rgba(220,226,240,0)');
  g.fillStyle = halo; g.beginPath(); g.arc(0, 0, R * (1.6 + lit), 0, Math.PI * 2); g.fill();
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  // a power-of-two-ish size bucket, so a zoom doesn't relight every frame
  const D = Math.min(FULL, Math.max(64, Math.ceil(2 * R / 64) * 64));
  const cv = litMoon(D, cosA, sinA, tilt);
  if (cv) { g.drawImage(cv, -R, -R, 2 * R, 2 * R); g.restore(); return; }
  // no WebGL2: the albedo, upright, under the terminator drawn as a shape
  g.drawImage(flatFace(face()), -R, -R, 2 * R, 2 * R);
  g.rotate(tilt);
  const rx = R * Math.abs(cosA);
  g.beginPath();
  g.moveTo(0, -R);
  g.arc(0, 0, R, -Math.PI / 2, Math.PI / 2, true);
  if (cosA >= 0) g.ellipse(0, 0, rx, R, 0, Math.PI / 2, Math.PI * 1.5, false);
  else g.ellipse(0, 0, rx, R, 0, Math.PI / 2, -Math.PI / 2, true);
  g.closePath();
  g.fillStyle = 'rgba(6,8,14,0.92)';
  g.fill();
  g.restore();
}
