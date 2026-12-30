// GLASS · THE SHELL OF A CLOAK (docs/proposals/blackdamp.md; what's under it is glass/cloak.js, the sums client/shared/cloak.js).
//
// A shallow dome over the ring of posts, drawn over everything standing in the world and against its depth. Whole, it's
// nearly nothing: hexagonal cells whose seams catch the light here and there as something crawls over them, and a thin rim
// of sky where you look along it. An eruption shakes it: the cells flash all over as it goes, holes open in it from the
// ground up with a bright edge to them, and it knits back cell by cell.
//
// Nothing is stored: one dome's grid of vertices is made in the vertex shader off gl_VertexID, and how torn it is is worked
// out off the clock as it's drawn, so a frame redrawn between two builds is at the right moment.
//
// ⚠ IT NEVER HIDES ANYTHING BY ITSELF. What's under it isn't in the picture at all unless you're let see it (cloakOnto), so
// the flash at the start of a tear and at the end has one job: to be on the screen as the huts arrive and go.
import { viewProjMatrix, eyePos, mat4f } from './camera.js';
import { declareProgram, layerProgramAsync } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { tearAt, tearShape } from '../../../../shared/cloak.js';
import { BUILD } from '../../../../shared/eruption.js';

const AROUND = 56, UP = 14, VERTS = AROUND * UP * 6;
const VERT = `#version 300 es
precision highp float; precision highp int;
uniform mat4 uVP;
uniform vec4 uDome;      // its middle (x, y), its radius and how high it stands, tiles
out vec3 vP;             // on the unit half-sphere
out vec3 vW;
void main() {
  int q = gl_VertexID / 6, c = gl_VertexID - q * 6, i = q % ${AROUND}, j = q / ${AROUND};
  int di = (c == 1 || c == 2 || c == 4) ? 1 : 0, dj = (c == 2 || c == 4 || c == 5) ? 1 : 0;
  float a = float(i + di) / ${AROUND}.0 * 6.2831853, e = float(j + dj) / ${UP}.0 * 1.5707963;
  vP = vec3(cos(a) * cos(e), sin(a) * cos(e), sin(e));
  vW = vec3(uDome.xy + vP.xy * uDome.z, vP.z * uDome.w);
  gl_Position = uVP * vec4(vW, 1.0);
}`;
const FRAG = linearOut(`#version 300 es
precision highp float; precision highp int;
uniform vec4 uDome;
uniform vec3 uEye, uSky;
uniform float uTime, uDay, uTear, uSince, uA, uInside;
in vec3 vP; in vec3 vW;
out vec4 outColor;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  // the cells, laid over it from the crown down, so they're even where you look at them and only stretch at the foot
  vec2 d = normalize(vP.xy + vec2(1e-6));
  vec2 p = d * acos(clamp(vP.z, 0.0, 1.0)) * uDome.z * 0.92 * 2.6;
  const vec2 s = vec2(1.0, 1.7320508);
  vec4 hc = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
  vec4 h = vec4(p - hc.xy * s, p - (hc.zw + 0.5) * s);
  bool one = dot(h.xy, h.xy) < dot(h.zw, h.zw);
  vec2 g = one ? h.xy : h.zw, id = one ? hc.xy : hc.zw + 7.3;
  vec2 ag = abs(g);
  float edge = 0.5 - max(dot(ag, s * 0.5), ag.x);
  float px = max(fwidth(edge), 1e-4), seam = 1.0 - smoothstep(0.006, 0.006 + px * 1.3 + 0.008, edge);
  float fine = clamp(1.0 - px * 3.5, 0.0, 1.0);   // too far off to have seams, it's a sheen
  float rnd = hash(id), rnd2 = hash(id + 19.7);
  // something crawling over it: two patterns sliding through each other, and only where they meet does a seam show
  float crawl = vnoise(p * 0.33 + vec2(uTime * 0.21, -uTime * 0.13)) * vnoise(p * 0.21 - vec2(uTime * 0.09, uTime * 0.17) + 31.0);
  crawl = smoothstep(0.30, 0.62, crawl);
  float glint = smoothstep(0.985, 1.0, sin(uTime * (0.5 + rnd) + rnd2 * 40.0));
  vec3 n = normalize(vec3(vP.xy / uDome.z, vP.z / uDome.w)), view = normalize(uEye - vW);
  float graze = pow(1.0 - abs(dot(n, view)), 3.0);
  float near = smoothstep(0.25, 1.6, distance(uEye, vW));   // it's not there when you put your hand to it
  float gone = 0.0, rim = 0.0, flash = 0.0;
  if (uTear > 0.0) {
    // which cells have let go: the low ones first, in clumps
    float when = clamp(0.62 * vnoise(p * 0.45 + 5.0) + 0.24 * rnd + 0.30 * vP.z, 0.0, 1.0);
    float cut = uTear * 1.12;
    gone = step(when, cut);
    rim = (1.0 - gone) * smoothstep(0.16, 0.0, when - cut) + gone * smoothstep(0.10, 0.0, cut - when);
    float flick = step(0.55, hash(id + floor(uTime * 23.0)));
    float hit = smoothstep(0.0, 0.10, uSince) * exp(-max(0.0, uSince - 0.12) * 3.2);
    flash = flick * (hit * 1.0 + 0.35 * rim) + rim * 0.25;
  }
  float held = 1.0 - gone;
  vec3 cyan = vec3(0.30, 0.86, 1.0);
  float body = (0.004 + 0.05 * graze) * held * mix(1.0, 0.5, uInside) * mix(0.35, 1.0, uDay);
  float line = seam * fine * held * (0.012 + 0.20 * crawl + 0.05 * graze) + glint * 0.055 * held * crawl;
  float lit = line * mix(1.0, 0.6, uInside) * mix(0.26, 1.0, uDay) + flash * (0.42 + 0.58 * seam);
  // it bends a little of the sky into itself, which is all there is of it by day
  vec3 col = mix(uSky, vec3(1.0), 0.12) * body + cyan * lit * mix(1.0, 0.72, uDay);
  float a = clamp(body + lit * 0.75, 0.0, 0.92) * near * uA;
  outColor = vec4(col * near * uA, a);
}`);

const NAMES = ['uVP', 'uDome', 'uEye', 'uSky', 'uTime', 'uDay', 'uTear', 'uSince', 'uA', 'uInside'];

/** The program, polled and never waited on: `ready()`, then hand `p` to createCloakLayer. */
export const cloakProgram = (gl) => layerProgramAsync(gl, VERT, FRAG, 'cloak');

export function createCloakLayer(gl, prog) {
  const U = {};
  for (const n of NAMES) U[n] = gl.getUniformLocation(prog, n);
  const vao = gl.createVertexArray();
  /** `f`: glass/cloak.js cloakFrame. Returns the domes drawn. */
  function draw(cam, H, f) {
    if (!f || !f.list || !f.list.length) return 0;
    const now = Date.now(), eye = eyePos(cam), sky = f.sky || [0.6, 0.62, 0.66];
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(U.uVP, false, mat4f(viewProjMatrix(cam, H)));
    gl.uniform3f(U.uEye, eye[0], eye[1], eye[2]);
    gl.uniform3f(U.uSky, sky[0], sky[1], sky[2]);
    gl.uniform1f(U.uTime, (now % 3600000) / 1000); gl.uniform1f(U.uDay, f.day);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao);
    for (const d of f.list) {
      const T = f.hold != null ? { k: tearShape(f.hold - BUILD), t: f.hold - BUILD } : tearAt(d.c, now);
      gl.uniform4f(U.uDome, d.x, d.y, d.r, d.top);
      gl.uniform1f(U.uTear, T.k); gl.uniform1f(U.uSince, T.t == null ? 99 : Math.max(0, T.t));
      gl.uniform1f(U.uA, d.a); gl.uniform1f(U.uInside, d.inside ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, VERTS);
    }
    gl.bindVertexArray(null); gl.depthMask(true);
    return f.list.length;
  }
  function dispose() { gl.deleteVertexArray(vao); gl.deleteProgram(prog); }
  return { draw, dispose };
}

declareProgram(VERT, FRAG, null, { late: true });
