// Glass that bends what's behind it: a balcony's premium rail panes (gl/room-mesh.js drawBalcony records them on the
// mesh as `bent`). The same trick as the clone vats' glass (gl/room-vat.js, GEAR_FS mode 2): the room as drawn so far
// is copied just before, over the panes' box on the screen, and each pane reads that copy shifted, a little more at
// a glancing angle, with a slow waviness in it as rolled glass has, red and blue pulled apart a hair at the edges, a
// blue tint and a bright rim. Opaque: it writes the room behind it itself, so the panes are left out of the blended glass.
//
// Each pane is { p: [4 world points, bottom-left, bottom-right, top-right, top-left], n: world normal, tint: [r, g, b] }.
import { layerProgram } from './core/program.js';
import { drawsFloat, texture2D } from './core/texture.js';

const VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aP;
layout(location = 1) in vec3 aN;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec3 aTint;
uniform mat4 uVP;
out vec3 vW; out vec3 vN; out vec2 vUV; out vec3 vTint;
void main() { vW = aP; vN = aN; vUV = aUV; vTint = aTint; gl_Position = uVP * vec4(aP, 1.0); }`;

const FS = `#version 300 es
precision highp float;
in vec3 vW; in vec3 vN; in vec2 vUV; in vec3 vTint;
uniform sampler2D uScene; uniform vec2 uRes; uniform mat4 uVP; uniform vec3 uEye; uniform float uLight;
out vec4 o;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vW);
  if (dot(n, v) < 0.0) n = -n;
  float gz = 1.0 - abs(dot(n, v)), fr = 0.04 + 0.96 * pow(gz, 4.0);
  // the shift: the pane's thickness pushed back along its normal, onto the screen, more at a glancing look
  vec4 a0 = uVP * vec4(vW, 1.0), a1 = uVP * vec4(vW - n * 0.08, 1.0);
  vec2 off = (a1.xy / a1.w - a0.xy / a0.w) * 0.5 * (0.6 + 2.0 * gz);
  // rolled glass: long slow waves along the pane and a finer ripple up it
  vec2 wav = vec2(sin(vUV.x * 4.1 + sin(vUV.y * 2.1) * 1.6) * 0.009 + sin(vUV.x * 19.0 + vUV.y * 7.0) * 0.0025,
                  sin(vUV.y * 8.0 + vUV.x * 3.1) * 0.006);
  vec2 uv = gl_FragCoord.xy / uRes + off + wav;
  vec2 ca = (off + wav) * 0.9 + vec2(0.0015);
  vec3 bg = vec3(texture(uScene, uv + ca).r, texture(uScene, uv).g, texture(uScene, uv - ca).b);
  // a polished edge: brighter in a band at each end and along the top and bottom of the pane
  float edge = max(smoothstep(0.04, 0.0, vUV.y), smoothstep(0.96, 1.0, vUV.y));
  // a long soft highlight that slides as you move, as off a pane in the sun
  float hl = pow(max(dot(reflect(-v, n), normalize(vec3(0.3, 0.8, 0.5))), 0.0), 40.0);
  // deeper blue toward the foot, as thick glass seen through more of itself
  vec3 tint = vTint * mix(0.78, 1.0, vUV.y);
  vec3 c = bg * tint * (1.0 - fr * 0.35) + vec3(0.75, 0.88, 1.0) * (fr * 0.35 + hl * 0.6) * uLight + vTint * edge * 0.25 * uLight;
  // where nothing was drawn behind (a page under a see-through canvas), stay see-through, as plain glass, not black
  float a = texture(uScene, uv).a;
  o = vec4(c, mix(0.3, 1.0, a));
}`;

export function createBentLayer(gl) {
  const p = layerProgram(gl, VS, FS, 'room bent glass'), U = {};
  const u = (name) => (name in U ? U[name] : (U[name] = gl.getUniformLocation(p, name)));
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  let n = 0, box = null;   // box: the panes' world corners, for their rect on the screen
  const STRIDE = 11;

  function setPanes(panes) {
    n = 0; box = null;
    if (!panes || !panes.length) return;
    const out = new Float32Array(panes.length * 6 * STRIDE), pts = [];
    let k = 0;
    for (const q of panes) {
      const [A, B, C, D] = q.p, len = Math.hypot(B[0] - A[0], B[2] - A[2]);
      // uv in metres along (x) and as a fraction up (y), so the waves keep their size on any pane
      const vs = [[A, 0, 0], [B, len, 0], [C, len, 1], [A, 0, 0], [C, len, 1], [D, 0, 1]];
      for (const [P, ux, uy] of vs) { out.set([P[0], P[1], P[2], q.n[0], q.n[1], q.n[2], ux, uy, ...(q.tint || [0.62, 0.8, 1.0])], k); k += STRIDE; }
      pts.push(A, B, C, D);
    }
    n = panes.length * 6; box = pts;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW);
    const F = 4 * STRIDE;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, F, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, F, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, F, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, F, 32);
    gl.bindVertexArray(null);
  }

  // the picture as drawn so far, copied over the panes' rect (with a margin for the shift)
  let copy = null;
  function grab(w, h, x0, y0, x1, y1) {
    const from = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), fl = drawsFloat(gl, from);
    if (!copy || copy.w !== w || copy.h !== h || copy.fl !== fl) {
      if (copy) { gl.deleteTexture(copy.t); gl.deleteFramebuffer(copy.fb); }
      const t = texture2D(gl, fl ? { w, h, format: gl.RGBA16F, type: gl.HALF_FLOAT } : { w, h });
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, from);
      copy = { t, fb, w, h, fl };
      x0 = 0; y0 = 0; x1 = w; y1 = h;
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copy.fb);
    gl.blitFramebuffer(x0, y0, x1, y1, x0, y0, x1, y1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, from);
  }
  function rectOf(vp, w, h) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const P of box) {
      const cw = vp[3] * P[0] + vp[7] * P[1] + vp[11] * P[2] + vp[15];
      if (cw <= 0.01) return [0, 0, w, h];
      const x = ((vp[0] * P[0] + vp[4] * P[1] + vp[8] * P[2] + vp[12]) / cw * 0.5 + 0.5) * w, y = ((vp[1] * P[0] + vp[5] * P[1] + vp[9] * P[2] + vp[13]) / cw * 0.5 + 0.5) * h;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const m = 48;
    return [Math.max(0, Math.floor(x0 - m)), Math.max(0, Math.floor(y0 - m)), Math.min(w, Math.ceil(x1 + m)), Math.min(h, Math.ceil(y1 + m))];
  }

  // drawn after the room's opaque pass and before the blended glass: depth tested, writing none
  function draw(vp, eye, w, h, light = 1) {
    if (!n) return;
    const r = rectOf(vp, w, h);
    if (r[2] <= r[0] || r[3] <= r[1]) return;
    grab(w, h, ...r);
    gl.useProgram(p);
    gl.uniformMatrix4fv(u('uVP'), false, vp);
    gl.uniform3fv(u('uEye'), eye);
    gl.uniform2f(u('uRes'), w, h);
    gl.uniform1f(u('uLight'), light);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, copy.t); gl.uniform1i(u('uScene'), 5);
    gl.activeTexture(gl.TEXTURE0);
    gl.depthMask(false);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, n);
    gl.bindVertexArray(null);
    gl.depthMask(true);
  }
  function dispose() { gl.deleteProgram(p); gl.deleteBuffer(buf); gl.deleteVertexArray(vao); if (copy) { gl.deleteTexture(copy.t); gl.deleteFramebuffer(copy.fb); } copy = null; }
  return { setPanes, draw, dispose, get count() { return n / 6; } };
}
