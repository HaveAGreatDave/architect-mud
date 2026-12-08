// GLASS · FOG IN THE AIR, LIT BY THE STREET (RENDER_TUNE.glVolFog, off by default). The haze between you and the city
// as a volume rather than a tint: each pixel's ray is marched from the eye to the first thing it hits, and every step
// adds the light the air there scatters toward you (the sky's glow, and the street lamps and neon near that step) and
// takes away some of what's behind. So a lamp on a foggy night has a glow hanging round it in the air, a sign throws a
// haze of its own colour into the street, and a building down the road goes soft.
//
// What it reads, and why that's enough:
//   · the depth the SSAO pass already draws (gl/ssao.js `depth`, the city's mass): a ray stops at the first building.
//     The ground isn't in that buffer, so a ray that would pass under it stops at the ground plane (z 0) instead.
//   · the frame's lights (world.js pickLights, their `lamp` colour, night-weighted): the same list the walls, the wet
//     road and the mirror read, in the same frame (the map window's tiles) as the depth's matrix.
//   · how thick the air is: the street haze (fogGround), the rain falling now, and a floor so a clear night still has
//     a little.
//
// ⚠ ONE FULL-SCREEN TRIANGLE, ADDED OVER THE FRAME: out.rgb is the light scattered in, out.a what's let through, and the
// blend is dst·a + src. The destination's alpha is left alone, or the see-through sky behind the GL buffer would go
// solid (the lesson from gl/rain.js).
// ⚠ NO DEPTH, NO PASS. Without the SSAO prepass (glSsao 0, a phone) there's nothing to stop a ray at, and fog marched
// through every building is worse than none, so draw() returns 0.
// ⚠ A STEP IS JITTERED PER PIXEL, so the banding of a short march turns into a fine grain TAA and the bloom smooth out.
import { declareProgram, layerProgram } from './programs.js';
import { invert } from './core/mat4.js';
import { blueNoiseLocs, applyBlueNoise } from './core/bluenoise.js';
import { BLUE_NOISE_GLSL } from './core/glsl/bluenoise.js';

export const FOG_STEPS = 20;
export const FOG_LIGHTS = 16;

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
uniform float uMaxD;      // tiles: no ray goes further
uniform vec3 uAmb;        // the sky's light in the air
uniform float uT;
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
  float d = texture(uDepth, vUv).r;
  // nothing in the depth here: the sky, or something that writes none (the lighthouse beam, the aurora). The air in front
  // of it is the flat fog's job; marching it to uMaxD laid a grey sheet over the sky and washed the beam out.
  bool sky = d >= 0.9999;
  vec4 far = uInvVP * vec4(vUv * 2.0 - 1.0, min(d, 0.99999) * 2.0 - 1.0, 1.0);
  vec3 hit = far.xyz / far.w, ray = hit - uEye;
  float L = length(ray);
  if (!(L > 1e-5)) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 dir = ray / L;
  L = min(L, uMaxD);
  // the ground isn't in the depth: a ray going down stops where it meets it
  if (dir.z < -1e-4) L = min(L, max(0.0, -uEye.z / dir.z));
  else if (sky) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  // RENDER_TUNE.glBlueNoise: the shared blue noise, walked by the golden ratio each frame, in place of the hash
  float dt = L / float(${FOG_STEPS}), j = uBlueOn > 0.5 ? blueNoise(gl_FragCoord.xy) : hash(gl_FragCoord.xy + fract(uT) * 31.0);
  float T = 1.0; vec3 S = vec3(0.0);
  for (int i = 0; i < ${FOG_STEPS}; i++) {
    vec3 x = uEye + dir * ((float(i) + j) * dt);
    // thinner higher up, and drifting in patches with the clock
    float rho = uDensity * exp(-max(x.z, 0.0) / uHeight) * (0.55 + 0.9 * vn(x * 1.7 + vec3(uT * 0.05, uT * 0.03, 0.0)));
    vec3 light = uAmb;
    for (int k = 0; k < ${FOG_LIGHTS}; k++) {
      if (k >= uN) break;
      vec3 v = uLP[k].xyz - x;
      float r = uLP[k].w, q = dot(v, v) / (r * r);
      light += uLC[k] * (2.0 / (1.0 + 12.0 * q)) * step(q, 4.0);
    }
    // a step near several signs summed past white, and the colours with it: cap the brightest channel, keep the hue
    float mx = max(light.r, max(light.g, light.b));
    light *= min(1.0, 0.6 / max(mx, 1e-4));
    float a = exp(-rho * dt);
    S += T * (1.0 - a) * light;
    T *= a;
  }
  // never more than about half the picture hidden, or a thick night turns the street to milk
  float Tf = max(T, 0.45);
  S *= (1.0 - Tf) / max(1.0 - T, 1e-4);
  o = vec4(S, Tf);
}`;

export function createFogVolLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'volumetric fog');
  const U = (n) => gl.getUniformLocation(prog, n);
  const loc = { depth: U('uDepth'), inv: U('uInvVP'), eye: U('uEye'), lp: U('uLP'), lc: U('uLC'), n: U('uN'), density: U('uDensity'),
    height: U('uHeight'), maxD: U('uMaxD'), amb: U('uAmb'), t: U('uT'), blue: blueNoiseLocs(gl, prog) };
  const vao = gl.createVertexArray();
  const inv = new Float32Array(16), LP = new Float32Array(FOG_LIGHTS * 4), LC = new Float32Array(FOG_LIGHTS * 3);
  // `depth` the SSAO prepass ({ tex }), `vp` the matrix it was drawn with (the map window's frame), `eye` in that frame,
  // `lights` world.js pickLights records, `unit` a texture unit to read the depth on. Returns 1 when it drew.
  function draw({ depth, vp, eye, lights, density = 0, height = 1.2, maxD = 9, amb = [0.02, 0.022, 0.026], now = 0, unit = 17, blue = null }) {
    if (!depth || !depth.tex || !vp || !eye || !(density > 0)) return 0;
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
    // `blue` null (RENDER_TUNE.glBlueNoise 0) keeps the hash; { off } the frame's golden-ratio offset
    applyBlueNoise(gl, loc.blue, blue);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    // dst·a + src, and the destination's alpha left as it was
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return 1;
  }
  function dispose() { gl.deleteVertexArray(vao); }
  return { draw, dispose };
}

declareProgram(VERT, FRAG);
