// GLASS · SNOW IN THE AIR. The flakes falling between you and the street, drawn in the world after it, so a building
// in front of you hides the snow behind it. gl/rain.js is the model and this is its twin for flakes: one instanced draw
// of stateless seeds, each put in the air the camera looks through by the vertex shader and dropped through it by the
// clock, wrapped to the top once it's through. Nothing is stepped on the CPU, so a held clock draws the same frame.
//
// What makes it snow rather than white rain: a flake falls slowly (about a metre a second), each at its own speed and
// size, and tumbles on two slow sways of its own rather than one, so no two drift alike; the wind carries it a long way
// sideways on the way down; the near ones are big soft discs a little out of focus and the far ones small sharp points.
// It is lit, not added: `col` is the flake's colour in the frame's light (paler by day, blue under a night sky), drawn
// over what's behind it with alpha, so a flake reads against a bright sky as well as a dark wall.
//
// ⚠ DEPTH-TESTED AND NOT WRITTEN, so it never hides anything and the city hides it. Never smaller on the screen than
// MIN_PX, so the far flakes don't shimmer in and out between pixels.
import { viewProjMatrix, eyePos } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { TILE_M } from '../../../../shared/world-scale.js';

const MIN_PX = 1.4;
const M = (m) => m / TILE_M;
// The air the flakes are drawn in, in tiles: NEAR to FAR ahead of the eye, `spill` times the frame either side; how fast
// a flake falls, how big it is, how far it sways.
export const SNOW_AIR = Object.freeze({ near: M(0.9), far: M(34), spill: 1.3, speed: M(1.1), size: M(0.022), sway: M(0.35) });
export const MAX_FLAKES = 5200;

const VERT = `#version 300 es
layout(location = 0) in vec4 aSeed;
uniform mat4 uVP;
uniform vec3 uEye; uniform vec2 uFwd;
uniform float uTanX; uniform float uTanY; uniform float uPitch;
uniform float uD0; uniform float uD1; uniform float uT; uniform float uCount;
uniform float uSpeed; uniform float uSize; uniform float uSway; uniform float uMinW; uniform vec2 uWind;
out vec2 vQ; out float vA; out float vSoft;
void main() {
  int c = gl_VertexID;
  float qx = (c == 1 || c == 4 || c == 5) ? 1.0 : -1.0, qy = (c == 2 || c == 3 || c == 5) ? 1.0 : -1.0;
  if (float(gl_InstanceID) >= uCount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = vec2(0.0); vA = 0.0; vSoft = 0.0; return; }
  vec4 s = aSeed;
  float d = mix(uD0, uD1, s.z * s.z);
  vec2 right = vec2(-uFwd.y, uFwd.x);
  float x = (s.x * 2.0 - 1.0) * uTanX * d * ${SNOW_AIR.spill.toFixed(2)};
  float top = uEye.z + d * tan(min(uPitch + atan(uTanY) * ${SNOW_AIR.spill.toFixed(2)}, 1.35));
  float h = max(top, 0.02);
  // each flake its own speed: the big wet ones fall faster than the dust
  float sp = uSpeed * (0.6 + 0.8 * s.w);
  float fall = fract(s.y + uT * sp / h);
  float z = top - fall * h;
  float tf = fall * h / sp;   // seconds it has been falling
  // two sways of its own, a slow drift and a quicker flutter, across and along the view
  float p1 = s.x * 37.0 + s.w * 11.0, p2 = s.y * 53.0;
  vec2 sway = right * (sin(uT * (0.5 + 0.6 * s.w) + p1) + 0.35 * sin(uT * (1.7 + 1.3 * s.z) + p2))
            + uFwd * (0.6 * cos(uT * (0.4 + 0.5 * s.z) + p2));
  vec2 ground = uEye.xy + uFwd * d + right * x + sway * uSway + uWind * tf;
  vec3 head = vec3(ground, z);
  vec3 toEye = uEye - head; float de = max(length(toEye), 1e-4); toEye /= de;
  float size = uSize * (0.55 + 0.9 * fract(s.w * 7.13));
  float w = max(size, de * uMinW);
  vec3 r = normalize(cross(vec3(0.0, 0.0, 1.0), toEye) + vec3(1e-5, 0.0, 0.0)), u = cross(toEye, r);
  vec3 p = head + (r * qx + u * qy) * w * 0.5;
  vQ = vec2(qx, qy);
  // soft and faint right in front of the eye (out of focus), thinned toward the far end, gone under the ground; a flake
  // pinned to its minimum size is drawn fainter by the area it would have had, so far snow is a haze, not a sparkle
  float near = smoothstep(uD0, uD0 * 3.0, d);
  vA = (0.35 + 0.65 * near) * (1.0 - smoothstep(uD1 * 0.5, uD1, d)) * step(0.0, z) * min(1.0, size / w + 0.25);
  vSoft = 1.0 - near;
  gl_Position = uVP * vec4(p, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 vQ; in float vA; in float vSoft; out vec4 o;
uniform vec3 uCol;
void main() {
  float r = length(vQ);
  // a sharp little disc far off, a wide soft one close up
  float edge = mix(0.55, 0.05, vSoft);
  float disc = 1.0 - smoothstep(edge, 1.0, r);
  float a = vA * disc * mix(0.95, 0.45, vSoft);
  if (a < 0.003) discard;
  o = vec4(uCol * a, a);
}`;

function seeds(n) {
  const out = new Float32Array(n * 4);
  let a = 0x5eed5a0f;
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < out.length; i++) out[i] = r();
  return out;
}

export function createSnowLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'snow');
  const U = (n) => gl.getUniformLocation(prog, n);
  const loc = { vp: U('uVP'), eye: U('uEye'), fwd: U('uFwd'), tanX: U('uTanX'), tanY: U('uTanY'), pitch: U('uPitch'), d0: U('uD0'), d1: U('uD1'),
    t: U('uT'), count: U('uCount'), speed: U('uSpeed'), size: U('uSize'), sway: U('uSway'), minW: U('uMinW'), wind: U('uWind'), col: U('uCol') };
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, seeds(MAX_FLAKES), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(0, 1);
  gl.bindVertexArray(null);
  // As rain.js's draw: `rate` how hard it's snowing (0-1), `now` seconds, `col` the flake's lit colour (linear),
  // `wind` [x, y] tiles a second. Returns the flakes drawn.
  function draw(cam, aspect, H, { rate = 0, now = 0, col = [0.8, 0.82, 0.86], wind = [0, 0] } = {}) {
    if (!(rate > 0.01) || !cam || !(cam.depth > 0)) return 0;
    const n = Math.round(MAX_FLAKES * Math.min(1, 0.2 + 0.8 * rate));
    const eye = eyePos(cam), tanY = (H / 2) / cam.depth, tanX = tanY * (aspect > 0 ? aspect : 16 / 9);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(loc.vp, false, new Float32Array(viewProjMatrix(cam, H)));
    gl.uniform3f(loc.eye, eye[0], eye[1], eye[2]);
    gl.uniform2f(loc.fwd, cam.sinh, -cam.cosh);
    gl.uniform1f(loc.tanX, tanX); gl.uniform1f(loc.tanY, tanY); gl.uniform1f(loc.pitch, cam.pitch || 0);
    gl.uniform1f(loc.d0, SNOW_AIR.near); gl.uniform1f(loc.d1, SNOW_AIR.far);
    gl.uniform1f(loc.t, now % 3600); gl.uniform1f(loc.count, n);
    gl.uniform1f(loc.speed, SNOW_AIR.speed); gl.uniform1f(loc.size, SNOW_AIR.size); gl.uniform1f(loc.sway, SNOW_AIR.sway);
    gl.uniform1f(loc.minW, (MIN_PX * 2 * tanY) / Math.max(1, H));
    gl.uniform2f(loc.wind, wind[0] || 0, wind[1] || 0);
    gl.uniform3f(loc.col, col[0], col[1], col[2]);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    // premultiplied: the flake over what's behind it
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n); gl.bindVertexArray(null);
    gl.depthMask(true);
    return n;
  }
  function dispose() { gl.deleteVertexArray(vao); gl.deleteBuffer(buf); }
  return { draw, dispose };
}

declareProgram(VERT, FRAG);
