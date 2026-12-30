// HOT AIR OVER THE LAVA (RENDER_TUNE.heatAir): what's behind it wavers, over the crater's lake and up each live flow.
//
// It draws nothing of its own. The picture so far is copied (gl/core/scene-copy.js) over the hot places' box on the screen,
// and cards standing on the lava read the copy a pixel or two out, by a noise that climbs. Where the mountain's edge is
// against an empty sky the canvas behind shows through, so nothing is moved there.
import { viewProjMatrix, mat4f } from './camera.js';
import { declareProgram, layerProgramAsync } from './programs.js';
import { createSceneCopy, screenBox } from './core/scene-copy.js';
import { bindValueNoise, VNOISE_N } from './core/valuenoise.js';

const STRIDE = 10, SCENE_UNIT = 5;
const AT = [[0, 'aPos'], [1, 'aNormal'], [2, 'aMat']];
const EVERY = 2.6;   // tiles down a flow between two cards

const VERT = `#version 300 es
precision highp float;
in vec3 aPos;      // where it stands
in vec3 aNormal;   // how wide each side, how tall, how hot
in vec4 aMat;      // its number, its corner, 1 on the lake
uniform mat4 uViewProj;
uniform vec2 uWc, uCam;
uniform float uLift;
uniform vec3 uEye;
out vec2 vUv, vAt;
out float vHot;
void main() {
  float c = aMat.y, k = distance(uEye, aPos);
  vUv = vec2(c == 1.0 || c == 2.0 ? 1.0 : -1.0, c > 1.5 ? 1.0 : 0.0);
  vec3 p = aPos + vec3(uCam.y, uCam.x, 0.0) * vUv.x * aNormal.x; p.z += vUv.y * aNormal.y - 0.15 + uLift * aMat.z;
  // The ripples are a size on the ground close to, and a size on the screen from far off, or they'd be finer than a pixel.
  float cell = max(0.32, k * 0.006);
  vAt = vec2(vUv.x * aNormal.x, vUv.y * aNormal.y) / cell + aMat.x * 7.0; vHot = aNormal.z;
  gl_Position = uViewProj * vec4(p.xy - uWc, p.z, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 vUv, vAt;
in float vHot;
uniform highp sampler2D uVNoise;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uTime, uHeat;
out vec4 outColor;
float vn(vec2 q) { vec2 i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f); return textureLod(uVNoise, (i + f + 0.5) / ${VNOISE_N}.0, 0.0).r; }
void main() {
  float k = smoothstep(1.0, 0.45, abs(vUv.x)) * smoothstep(0.0, 0.12, vUv.y) * pow(1.0 - vUv.y, 0.8) * vHot * uHeat;
  if (k < 0.01) discard;
  vec2 a = vec2(vAt.x, vAt.y * 0.55 - uTime * 1.7);
  vec2 off = vec2(vn(a) + 0.5 * vn(a * 2.3 + 11.0), vn(a + 37.0) + 0.5 * vn(a * 2.3 + 53.0)) - 0.75;
  vec2 uv = gl_FragCoord.xy / uRes, to = off * vec2(1.0, 0.7) * k * 11.0 / 1080.0;
  to.x *= uRes.y / uRes.x;
  vec4 c = textureLod(uScene, uv + to, 0.0);
  if (c.a < 0.99 || textureLod(uScene, uv, 0.0).a < 0.99) discard;
  outColor = vec4(c.rgb, smoothstep(0.0, 0.22, k));
}`;

/** The cards, off where the live flows run (`flowAt`). The lake's stand over the crater. A generator, like the meshes. */
export function* buildHeatAir(l, coneAt, tier, flowAt) {
  const out = [], box = [], SR = l.solidRadius || l.radius, span = SR - l.crater, lake = l.peakTiers * tier * (l.craterFloor ?? 0.7);
  let s = 0;
  const card = (x, y, z, wide, tall, hot, onLake) => {
    s++; for (const c of [0, 1, 2, 0, 2, 3]) out.push(x, y, z, wide, tall, hot, s, c, onLake, 0);
    for (const a of [-wide, wide]) for (const u of [0, tall]) box.push([x + a, y - wide, z + u], [x + a, y + wide, z + u]);
  };
  for (const run of l.runs || []) {
    if (run.cold) continue;
    const r0 = l.crater + run.from * span, r1 = l.crater + run.reach * span;
    for (let r = r0 + 0.6; r < r1; r += EVERY) {
      const f = flowAt(l, run, r), k = (r - r0) / (r1 - r0), c = coneAt(f.x, f.y);
      if (!c || c.id !== l.id) continue;   // the range has buried it there
      card(f.x, f.y, c.bands * tier, 1.5 + f.w * 1.1, 2.0 + 1.6 * (1 - k), 1 - 0.55 * k, 0);
    }
    yield;
  }
  card(l.x, l.y, lake, l.crater * 1.05, 7.5, 1, 1);
  return { verts: new Float32Array(out), n: out.length / STRIDE, box };
}

export function createHeatAir(gl) {
  const P = layerProgramAsync(gl, VERT, FRAG, 'heat air', AT), copy = createSceneCopy(gl);
  let U = null, vao = null, of = null;
  /** `v` is volcanoFrame's, with `heat` { mesh, k }. Last of the mountain, so its smoke wavers too. */
  return function draw(cam, v, cssH) {
    const q = v.heat, eye = v.eye;
    if (!q || !P.ready()) return 0;
    const prog = P.p, vp = mat4f(viewProjMatrix(cam, cssH)), size = gl.getParameter(gl.VIEWPORT), w = size[2], h = size[3];
    const at = screenBox(vp, q.mesh.box.map((p) => [p[0] - v.wcx, p[1] - v.wcy, p[2]]), w, h, 12);
    if (at[2] - at[0] < 24 || at[3] - at[1] < 12) return 0;   // out of the picture, or a speck
    U ||= Object.fromEntries(['uViewProj', 'uWc', 'uCam', 'uLift', 'uEye', 'uVNoise', 'uScene', 'uRes', 'uTime', 'uHeat'].map((k) => [k, gl.getUniformLocation(prog, k)]));
    if (of !== q.mesh) {
      of = q.mesh; vao ||= gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, of.verts, gl.STATIC_DRAW);
      for (const [i, n, o] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, o); }
    }
    const t = copy.grab(w, h, ...at);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(U.uViewProj, false, vp); gl.uniform2f(U.uWc, v.wcx, v.wcy); gl.uniform2f(U.uCam, cam.sinh || 0, cam.cosh || 1);
    gl.uniform1f(U.uLift, v.erupt ? v.erupt.lake : 0); gl.uniform3f(U.uEye, eye[0], eye[1], eye[2]);
    gl.uniform2f(U.uRes, w, h); gl.uniform1f(U.uTime, (v.now || 0) % 3600); gl.uniform1f(U.uHeat, q.k);
    gl.activeTexture(gl.TEXTURE0 + SCENE_UNIT); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(U.uScene, SCENE_UNIT); gl.activeTexture(gl.TEXTURE0);
    bindValueNoise(gl, U.uVNoise);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, of.n); gl.bindVertexArray(null);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return of.n / 3;
  };
}
declareProgram(VERT, FRAG, AT, { late: true });
