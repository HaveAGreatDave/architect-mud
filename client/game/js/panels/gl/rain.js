// GLASS · RAIN IN THE AIR. The drops falling between you and the street, drawn in the world after it, so a building or
// an awning in front of you hides the rain behind it and a lit sign shows through the drops in front of it. The 2-D
// rain over the view (windshield.js drawWeather) is the streaks on the glass and the far curtain; this is the near air.
//
// The ballpark's own (gl/weather.js) is the model: one instanced draw of stateless drops. Each instance is a seed; the
// vertex shader puts it in the air the camera looks through, from a little in front of the eye to some way out, spread
// across the frame at that distance and from the ground to above the top of the frame, and drops it through that at
// its own speed by the clock, wrapping it to the top once it's through. Nothing is stepped on the CPU, so a held clock
// draws the same frame. It isn't that layer reused: the park is y-up in feet, GLASS is z-up in tiles about the camera.
//
// Each drop is a thin streak down its fall facing the eye, brightest down its middle, added as light: rain is only seen
// where it catches some, so it's brighter at night under the signs than against a grey day. `col` is that light.
//
// ⚠ ADDED, DEPTH-TESTED AND NOT WRITTEN, so it never hides anything and the city hides it. Never thinner on the screen
// than MIN_PX, so the far drops don't shimmer in and out between pixels.
import { viewProjMatrix, eyePos } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';

const MIN_PX = 1.1;
import { TILE_M } from '../../../../shared/world-scale.js';
const M = (m) => m / TILE_M;
// The air the drops are drawn in, in tiles: from NEAR to FAR ahead of the eye, `spill` times the frame's width and
// height either side so a turn doesn't show an edge, and how a drop falls and looks.
// ⚠ NEAR IS 2 M, NOT LESS: a drop a metre off is a streak across half the frame, and a downpour of those read as a
// broken screen rather than rain (the first cut started at 0.8 m, with streaks of 0.55 m).
export const RAIN_AIR = Object.freeze({ near: M(2), far: M(28), spill: 1.25, speed: M(9), len: M(0.35), size: M(0.008) });
export const MAX_DROPS = 2600;

const VERT = `#version 300 es
layout(location = 0) in vec4 aSeed;
uniform mat4 uVP;
uniform vec3 uEye; uniform vec2 uFwd;
uniform float uTanX; uniform float uTanY; uniform float uPitch;
uniform float uD0; uniform float uD1; uniform float uT; uniform float uCount;
uniform float uSpeed; uniform float uLen; uniform float uSize; uniform float uMinW; uniform vec2 uWind;
out vec2 vQ; out float vA;
void main() {
  int c = gl_VertexID;
  float along = (c == 1 || c == 4 || c == 5) ? 1.0 : 0.0, side = (c == 2 || c == 3 || c == 5) ? 1.0 : -1.0;
  if (float(gl_InstanceID) >= uCount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = vec2(0.0); vA = 0.0; return; }
  vec4 s = aSeed;
  // how far out along the ground, more of them near the eye than far from it
  float d = mix(uD0, uD1, s.z * s.z);
  vec2 right = vec2(-uFwd.y, uFwd.x);
  float x = (s.x * 2.0 - 1.0) * uTanX * d * ${RAIN_AIR.spill.toFixed(2)};
  // from the ground to above the top of the frame at that distance
  float top = uEye.z + d * tan(min(uPitch + atan(uTanY) * ${RAIN_AIR.spill.toFixed(2)}, 1.35));
  float h = max(top, 0.02);
  float fall = fract(s.y + uT * uSpeed * (0.85 + 0.3 * s.w) / h);
  float z = top - fall * h;
  // the wind leans the fall and carries the drop along with it as it comes down
  vec2 ground = uEye.xy + uFwd * d + right * x + uWind * (fall * h / uSpeed);
  vec3 head = vec3(ground, z);
  vec3 toEye = uEye - head; float de = max(length(toEye), 1e-4); toEye /= de;
  float w = max(uSize, de * uMinW);
  vec3 dir = normalize(vec3(-uWind / max(uSpeed, 1e-4), 1.0));
  vec3 sv = normalize(cross(dir, toEye) + vec3(1e-5, 0.0, 0.0));
  vec3 p = mix(head - dir * w * 0.5, head + dir * (uLen + w * 0.5), along) + sv * side * w * 0.5;
  vQ = vec2(along, side);
  // thinned toward the far end of the air and right in front of the eye, and gone under the ground
  vA = smoothstep(uD0, uD0 * 2.5, d) * (1.0 - smoothstep(uD1 * 0.55, uD1, d)) * step(0.0, z);
  gl_Position = uVP * vec4(p, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 vQ; in float vA; out vec4 o;
uniform vec3 uCol;
void main() {
  // a drop catching the light: brightest down its middle, fading toward its tail
  float core = exp(-3.0 * vQ.y * vQ.y) * (0.45 + 0.55 * vQ.x);
  // ⚠ ALPHA 0: it adds light and nothing else. The GL buffer is left see-through where there's only sky (the sky is
  // behind it), and a drop that added 1 to alpha there made the pixel solid: dark dashes across the sky.
  o = vec4(uCol * vA * core, 0.0);
}`;

// Seeds for the most that ever fall, the same every frame and every client.
function seeds(n) {
  const out = new Float32Array(n * 4);
  let a = 0x2545f491;
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < out.length; i++) out[i] = r();
  return out;
}

export function createRainLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'rain');
  const U = (n) => gl.getUniformLocation(prog, n);
  const loc = { vp: U('uVP'), eye: U('uEye'), fwd: U('uFwd'), tanX: U('uTanX'), tanY: U('uTanY'), pitch: U('uPitch'), d0: U('uD0'), d1: U('uD1'),
    t: U('uT'), count: U('uCount'), speed: U('uSpeed'), len: U('uLen'), size: U('uSize'), minW: U('uMinW'), wind: U('uWind'), col: U('uCol') };
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, seeds(MAX_DROPS), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(0, 1);
  gl.bindVertexArray(null);
  // `cam` the frame's camera (camera-relative, as the curtain's), `aspect` the canvas's width over its height, `H` its
  // height in the pixels the camera's focal length is in (CSS, as the curtain's), `rate` how hard it's
  // raining (0-1), `now` seconds, `col` the light the drops catch (linear, added), `wind` [x, y] tiles a second.
  // Returns the drops drawn.
  function draw(cam, aspect, H, { rate = 0, now = 0, col = [0.05, 0.055, 0.06], wind = [0, 0] } = {}) {
    if (!(rate > 0.01) || !cam || !(cam.depth > 0)) return 0;
    const n = Math.round(MAX_DROPS * Math.min(1, 0.25 + 0.75 * rate));
    const eye = eyePos(cam), tanY = (H / 2) / cam.depth, tanX = tanY * (aspect > 0 ? aspect : 16 / 9);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(loc.vp, false, new Float32Array(viewProjMatrix(cam, H)));
    gl.uniform3f(loc.eye, eye[0], eye[1], eye[2]);
    gl.uniform2f(loc.fwd, cam.sinh, -cam.cosh);
    gl.uniform1f(loc.tanX, tanX); gl.uniform1f(loc.tanY, tanY); gl.uniform1f(loc.pitch, cam.pitch || 0);
    gl.uniform1f(loc.d0, RAIN_AIR.near); gl.uniform1f(loc.d1, RAIN_AIR.far);
    gl.uniform1f(loc.t, now % 3600); gl.uniform1f(loc.count, n);
    gl.uniform1f(loc.speed, RAIN_AIR.speed); gl.uniform1f(loc.len, RAIN_AIR.len); gl.uniform1f(loc.size, RAIN_AIR.size);
    gl.uniform1f(loc.minW, (MIN_PX * 2 * tanY) / Math.max(1, H));
    gl.uniform2f(loc.wind, wind[0] || 0, wind[1] || 0);
    gl.uniform3f(loc.col, col[0], col[1], col[2]);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n); gl.bindVertexArray(null);
    gl.depthMask(true); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return n;
  }
  function dispose() { gl.deleteVertexArray(vao); gl.deleteBuffer(buf); }
  return { draw, dispose };
}

declareProgram(VERT, FRAG);
