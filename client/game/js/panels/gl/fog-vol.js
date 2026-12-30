// GLASS · FOG IN THE AIR, LIT BY THE SKY AND THE STREET (RENDER_TUNE.glVolFog). Each pixel's ray is marched from the
// eye to the first thing it hits, and every step takes away some of what's behind and puts back the light the air there
// scatters toward you. So a fog bank is pale by day and brightest toward the sun, a lamp on a foggy night has a glow
// hanging round it, and a building down the road goes soft.
//
// What it reads, and why that's enough:
//   · the frame's own depth (hdr.js depthCopy), so a person or a car near you keeps clear of the fog behind them. The
//     SSAO prepass's depth, which is the buildings alone, stands in where there's no float target.
//   · the frame's lights (world.js pickLights, their `lamp` colour, night-weighted).
//   · the horizon's colour this frame (the sky band), as the light in the air. ⚠ NEVER A FIXED COLOUR: until 2026-12-15
//     it was 0.05 grey, so fog took the picture away and put nothing back, a dim mask over the city.
//   · how thick the air is: fogDensity, off the street haze (fogGround) and the rain falling now.
//
// ⚠ ONE FULL-SCREEN TRIANGLE, LAID OVER THE FRAME AS PREMULTIPLIED COLOUR: out.rgb is the light scattered in, out.a what's
// hidden. The alpha is written with the colour's own blend, so over the see-through sky behind the GL buffer the fog is
// as solid as it is thick and no more.
// ⚠ NO DEPTH, NO PASS: fog marched through every building is worse than none, so draw() returns 0.
// ⚠ A STEP IS JITTERED PER PIXEL, so the banding of a short march turns into a fine grain.
import { declareProgram, layerProgram } from './programs.js';
import { invert } from './core/mat4.js';
import { target } from './core/target.js';
import { blueNoiseLocs, applyBlueNoise } from './core/bluenoise.js';
import { BLUE_NOISE_GLSL } from './core/glsl/bluenoise.js';

export const FOG_STEPS = 20;
export const FOG_LIGHTS = 16;
// the least of the picture that ever shows through
export const FOG_MIN_T = 0.1;

// How thick the air is, as extinction a tile at the ground. `fogH` is windshield.js fogGround (glFogH 0.07 times
// WX_HAZE), `rain` the rate falling now, `night` 0-1.
// ⚠ THE WEATHER HAS TO DECIDE THIS, NOT THE FLOOR. It was 0.08 plus a little weather, which hid half the picture seven
// tiles off under any sky, with heavy rain thicker than fog. Squared over the clear sky's haze, fog is about 0.21, ash
// 0.1, a storm 0.08 with its rain, rain 0.05 and a clear day nothing (under FOG_LEAST, so the pass doesn't run). A clear
// night keeps a little, for the glow round the lamps.
// ⚠ ONLY A LITTLE. It was 0.018: lit by every lamp in the city, that hung a flat grey veil over a clear night street,
// lifting it from 38 to 61 of 255 (2026-12-22, "why is there a haze over the night"). 0.006 keeps a faint glow round a
// lamp and leaves the dark dark; a foggy or rainy night still gets its fog from the terms before it.
export const FOG_LEAST = 0.004;
export function fogDensity(fogH = 0, rain = 0, night = 0) {
  const over = Math.max(0, fogH - 0.0084);
  return 108 * over * over + 0.03 * Math.min(1, Math.max(0, rain)) + 0.006 * night;
}

const VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform highp sampler2D uDepth;
uniform mat4 uInvVP;
uniform vec3 uEye;
uniform vec4 uLP[${FOG_LIGHTS}];   // xyz the light, w its reach in tiles
uniform vec3 uLC[${FOG_LIGHTS}];
uniform int uN;
uniform float uDensity;   // extinction per tile at the ground
uniform float uHeight;    // tiles: the haze thins by e every this far up
uniform float uMaxD;      // tiles: no ray is marched further through the fog
uniform vec3 uAmb;        // the sky's light in the air
uniform vec3 uSun;        // toward the sun
uniform float uSunK;      // how much brighter the air is looking straight at it
uniform float uBank;      // 0 an even haze, 1 banks with clear air between
uniform vec2 uWorld;      // the window's tile, so a bank stays where it is when the window moves
uniform vec2 uDrift;      // how far the wind has carried the banks, in tiles
uniform float uT;
uniform float uSkyFog;    // 0 leaves the open sky alone
${BLUE_NOISE_GLSL}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash(i.xy + i.z * 17.0), b = hash(i.xy + vec2(1.0, 0.0) + i.z * 17.0);
  float c = hash(i.xy + vec2(0.0, 1.0) + i.z * 17.0), d = hash(i.xy + vec2(1.0, 1.0) + i.z * 17.0);
  float e = hash(i.xy + (i.z + 1.0) * 17.0), g = hash(i.xy + vec2(1.0, 0.0) + (i.z + 1.0) * 17.0);
  float h = hash(i.xy + vec2(0.0, 1.0) + (i.z + 1.0) * 17.0), k = hash(i.xy + vec2(1.0, 1.0) + (i.z + 1.0) * 17.0);
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);
}
void main() {
  float d = texture(uDepth, vUv - 0.25 / vec2(textureSize(uDepth, 0))).r;   // off the texel corner: see UPFRAG
  bool sky = d >= 0.9999;
  if (sky && uSkyFog < 0.5) { o = vec4(0.0); return; }
  vec4 far = uInvVP * vec4(vUv * 2.0 - 1.0, min(d, 0.99999) * 2.0 - 1.0, 1.0);
  vec3 ray = far.xyz / far.w - uEye;
  float L = length(ray);
  if (!(L > 1e-5)) { o = vec4(0.0); return; }
  vec3 dir = ray / L;
  // what writes no depth on the ground: a ray going down stops where it meets it
  if (dir.z < -1e-4) L = min(L, max(0.0, -uEye.z / dir.z));
  // the march covers only the layer the fog is in, so the steps aren't spent on clear air seen from above or looking up
  float top = uHeight * 5.0, t0 = 0.0;
  if (uEye.z > top) { if (dir.z > -1e-4) { o = vec4(0.0); return; } t0 = (top - uEye.z) / dir.z; }
  else if (dir.z > 1e-4) L = min(L, (top - uEye.z) / dir.z);
  L = min(L - t0, uMaxD);
  if (!(L > 0.0)) { o = vec4(0.0); return; }
  float j = uBlueOn > 0.5 ? blueNoise(gl_FragCoord.xy) : hash(gl_FragCoord.xy + fract(uT) * 31.0);
  // brighter toward the sun: droplets throw light mostly forward
  float s = max(dot(dir, uSun), 0.0);
  vec3 air = uAmb * (1.0 + uSunK * (0.35 * s * s + 0.65 * pow(s, 12.0)));
  float T = 1.0; vec3 S = vec3(0.0);
  for (int i = 0; i < ${FOG_STEPS}; i++) {
    // short steps near the eye and long ones far off
    float u0 = float(i) / float(${FOG_STEPS}), u1 = float(i + 1) / float(${FOG_STEPS});
    float a0 = u0 * u0 * L, dt = u1 * u1 * L - a0;
    vec3 x = uEye + dir * (t0 + a0 + j * dt);
    vec3 w = vec3(x.xy + uWorld - uDrift, x.z);
    // big slow banks with smaller tatters in them, and the top of a bank rising and falling with it
    float n = 0.68 * vn(vec3(w.xy * 0.45, uT * 0.02)) + 0.32 * vn(vec3(w.xy * 1.5, w.z * 2.0 - uT * 0.05));
    float b = smoothstep(0.38, 0.62, n);
    float rho = uDensity * exp(-max(x.z, 0.0) / (uHeight * mix(1.0, 0.35 + 1.1 * b, uBank))) * mix(1.0, 0.12 + 1.9 * b, uBank);
    vec3 lamp = vec3(0.0);
    for (int k = 0; k < ${FOG_LIGHTS}; k++) {
      if (k >= uN) break;
      vec3 v = uLP[k].xyz - x;
      float r = uLP[k].w, q = dot(v, v) / (r * r);
      lamp += uLC[k] * (2.0 / (1.0 + 12.0 * q)) * step(q, 4.0);
    }
    // a step near several signs summed past white, and the colours with it: cap the brightest channel, keep the hue
    float mx = max(lamp.r, max(lamp.g, lamp.b));
    lamp *= min(1.0, 0.6 / max(mx, 1e-4));
    float a = exp(-rho * dt);
    S += T * (1.0 - a) * (air + lamp);
    T *= a;
  }
  // a shape always shows through, so a street in the thickest fog can still be walked
  float Tf = max(T, ${FOG_MIN_T.toFixed(2)});
  S *= (1.0 - Tf) / max(1.0 - T, 1e-4);
  o = vec4(S, 1.0 - Tf);
}`;

// ── AT HALF SIZE (RENDER_TUNE.glVolFogHalf, glass-120.md "The fog at half size") ──
// The march above into a target half the canvas each way, then this pass over the canvas: each pixel takes the four
// half-size texels round it, weighted as bilinear and by how near each one's own surface is to this pixel's, so the
// fog in front of a building's edge doesn't bleed onto the sky behind it or the other way. The distances are the eye's
// to the surface each depth sample hits, so the weight is the same near and far. A pixel whose four all disagree takes
// the nearest in distance.
const UPFRAG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform highp sampler2D uDepth;
uniform highp sampler2D uFog;
uniform mat4 uInvVP;
uniform vec3 uEye;
uniform vec2 uLow;
float distAt(vec2 uv) {
  // ⚠ A QUARTER TEXEL OFF, HERE AND IN THE MARCH. A half-size texel's centre is a corner of four depth texels, and the
  // two passes rounded it to different ones, which left bright specks along every near edge against the fog.
  float d = texture(uDepth, uv - 0.25 / vec2(textureSize(uDepth, 0))).r;
  if (d >= 0.9999) return 1e4;
  vec4 p = uInvVP * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return length(p.xyz / p.w - uEye);
}
void main() {
  float d0 = distAt(vUv);
  vec2 p = vUv * uLow - 0.5, b = floor(p), f = p - b;
  vec4 acc = vec4(0.0); float ws = 0.0, best = 1e9; vec4 bestF = vec4(0.0);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec2 t = clamp(b + vec2(float(i), float(j)), vec2(0.0), uLow - 1.0);
    vec4 F = texelFetch(uFog, ivec2(t), 0);
    float rel = abs(d0 - distAt((t + 0.5) / uLow)) / max(min(d0, 1e3), 0.05);
    float w = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y) * exp(-rel * rel * 400.0);
    acc += F * w; ws += w;
    if (rel < best) { best = rel; bestF = F; }
  }
  o = ws > 1e-4 ? acc / ws : bestF;
}`;

export function createFogVolLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'volumetric fog');
  const U = (n) => gl.getUniformLocation(prog, n);
  const loc = { depth: U('uDepth'), inv: U('uInvVP'), eye: U('uEye'), lp: U('uLP'), lc: U('uLC'), n: U('uN'), density: U('uDensity'),
    height: U('uHeight'), maxD: U('uMaxD'), amb: U('uAmb'), t: U('uT'), sun: U('uSun'), sunK: U('uSunK'), bank: U('uBank'), world: U('uWorld'), drift: U('uDrift'), skyFog: U('uSkyFog'), blue: blueNoiseLocs(gl, prog) };
  const vao = gl.createVertexArray();
  // the half-size target and its pass, made the first time a frame asks for them (RGBA16F, or RGBA8 where it can't)
  let up = null, upLoc = null, half = null;
  function halfTarget(w, h) {
    if (!half) half = target(gl, { w, h, float: 'fallback', filter: gl.NEAREST });
    else if (!half.resize(w, h)) return null;
    return half;
  }
  const inv = new Float32Array(16), LP = new Float32Array(FOG_LIGHTS * 4), LC = new Float32Array(FOG_LIGHTS * 3);
  // `depth` the scene's depth ({ tex }), `vp` the matrix it was drawn with (the map window's frame), `eye` in that frame,
  // `lights` world.js pickLights records, `unit` a texture unit to read the depth on. Returns 1 when it drew.
  function draw({ depth, vp, eye, lights, density = 0, height = 0.8, maxD = 16, amb = [0.02, 0.022, 0.026], sun = null, sunK = 0, bank = 1, world = [0, 0], wind = [0, 0], skyFog = true, now = 0, unit = 17, blue = null, halfSize = false }) {
    if (!depth || !depth.tex || !vp || !eye || !(density > FOG_LEAST)) return 0;
    if (!invert(vp, inv)) return 0;
    let n = 0;
    if (lights) for (const Lr of lights) {
      if (n >= FOG_LIGHTS) break;
      const c = Lr.lamp || Lr.rgbRaw;
      if (!c || !(c[0] + c[1] + c[2] > 0.01)) continue;
      LP.set([Lr.p[0], Lr.p[1], Lr.p[2], Math.max(0.05, (Lr.r || 0.3) * 0.6)], n * 4);
      LC.set([c[0], c[1], c[2]], n * 3);
      n++;
    }
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, depth.tex); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(loc.depth, unit);
    gl.uniformMatrix4fv(loc.inv, false, inv);
    gl.uniform3f(loc.eye, eye[0], eye[1], eye[2]);
    gl.uniform4fv(loc.lp, LP); gl.uniform3fv(loc.lc, LC); gl.uniform1i(loc.n, n);
    gl.uniform1f(loc.density, density); gl.uniform1f(loc.height, height); gl.uniform1f(loc.maxD, maxD);
    gl.uniform3f(loc.amb, amb[0], amb[1], amb[2]); gl.uniform1f(loc.t, now % 3600);
    gl.uniform3fv(loc.sun, sun || [0, 0, 1]); gl.uniform1f(loc.sunK, sun ? sunK : 0); gl.uniform1f(loc.bank, bank);
    gl.uniform2f(loc.world, world[0], world[1]); gl.uniform2f(loc.drift, wind[0] * (now % 3600), wind[1] * (now % 3600));
    gl.uniform1f(loc.skyFog, skyFog ? 1 : 0);
    // `blue` null (RENDER_TUNE.glBlueNoise 0) keeps the hash; { off } the frame's golden-ratio offset
    applyBlueNoise(gl, loc.blue, blue);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    // the march into the half-size target, then the upsample over the frame (UPFRAG)
    // ⚠ READ THE FRAME'S TARGET BEFORE halfTarget: core/target.js leaves FRAMEBUFFER at null when it (re)builds.
    const fb = halfSize ? gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) : null, vpt = halfSize ? gl.getParameter(gl.VIEWPORT) : null;
    const H = halfSize ? halfTarget(Math.max(1, Math.ceil(vpt[2] / 2)), Math.max(1, Math.ceil(vpt[3] / 2))) : null;
    if (halfSize && !H) { halfSize = false; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(vpt[0], vpt[1], vpt[2], vpt[3]); }
    if (halfSize) {
      H.bind();
      gl.disable(gl.BLEND);
      gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(vpt[0], vpt[1], vpt[2], vpt[3]);
      if (!up) { up = layerProgram(gl, VERT, UPFRAG, 'volumetric fog upsample'); const V = (n) => gl.getUniformLocation(up, n); upLoc = { depth: V('uDepth'), fog: V('uFog'), inv: V('uInvVP'), eye: V('uEye'), low: V('uLow') }; }
      gl.useProgram(up);
      gl.activeTexture(gl.TEXTURE0 + unit + 1); gl.bindTexture(gl.TEXTURE_2D, H.tex); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(upLoc.depth, unit); gl.uniform1i(upLoc.fog, unit + 1);
      gl.uniformMatrix4fv(upLoc.inv, false, inv);
      gl.uniform3f(upLoc.eye, eye[0], eye[1], eye[2]);
      gl.uniform2f(upLoc.low, H.w, H.h);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE0 + unit + 1); gl.bindTexture(gl.TEXTURE_2D, null);
    } else {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    }
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return 1;
  }
  function dispose() { gl.deleteVertexArray(vao); if (half) { half.dispose(); half = null; } }
  return { draw, dispose };
}

// gl/dust.js marches the same way and upsamples with the same pass.
export { VERT as SCREEN_VERT, UPFRAG };

declareProgram(VERT, FRAG);
declareProgram(VERT, UPFRAG);
