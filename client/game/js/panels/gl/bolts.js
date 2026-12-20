// GLASS · LIGHTNING IN THE WORLD. Each bolt's tree (client/shared/lightning.js growBolt) drawn as ribbons standing in
// the city, after it and on its depth buffer, so a tower between you and a strike hides the part of the channel behind
// it. The canvas used to paint the channel over the finished frame and could only clip the whole bolt at the depth of
// the point it struck; this is the channel itself, in the world.
//
// windshield.js boltSink lays each branch out in the camera's tiles (the frame `cam.proj` takes and gl/rain.js draws
// in) with how bright it burns now; this turns each segment into a quad facing the eye. Three widths per channel, the
// ladder paintBolt used: a hard core, a halo round it and, on the trunk, a wide faint bloom. Never thinner on the screen
// than MIN_PX, so a strike across the Basin still reads as a line and not a flicker between pixels.
//
// ⚠ ADDED, DEPTH-TESTED AND NOT WRITTEN, so it never hides anything and the city hides it. But NOT alpha 0, as the
// rain is: the sky behind the world is see-through on this canvas, and light added at alpha 0 there never reaches the
// screen, so a bolt in open sky drew nothing. It writes its own brightness as coverage, which over the premultiplied
// blit is the same light added on top of the sky.
import { viewProjMatrix, eyePos } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';

const MIN_PX = 1.4;
// Per pass: width as a multiple of the core's, and how much of the channel's brightness it carries, and its colour.
const PASSES = [
  { w: 1,  a: 1.6,   col: [1.0, 1.0, 1.0],    gens: 9 },
  { w: 4,  a: 0.30,  col: [0.62, 0.74, 1.0],  gens: 2 },
  { w: 13, a: 0.075, col: [0.48, 0.60, 1.0],  gens: 0 },
];
// The core's width in tiles before the pixel floor, per generation (the trunk is a few metres of lit air).
const GEN_W = [0.012, 0.007, 0.005, 0.004];
const FLOATS = 7;   // pos3, side, rgb

const VERT = `#version 300 es
layout(location = 0) in vec3 aPos; layout(location = 1) in float aSide; layout(location = 2) in vec3 aCol;
uniform mat4 uVP;
out float vSide; out vec3 vCol;
void main() { vSide = aSide; vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
in float vSide; in vec3 vCol; out vec4 o;
void main() { vec3 c = vCol * exp(-3.0 * vSide * vSide); o = vec4(c, min(1.0, max(c.r, max(c.g, c.b)))); }`;

export function createBoltLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'bolts');
  const uVP = gl.getUniformLocation(prog, 'uVP');
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, FLOATS * 4, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, FLOATS * 4, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, FLOATS * 4, 16);
  gl.bindVertexArray(null);
  let data = new Float32Array(FLOATS * 6 * 2048);

  // `list`: [{ gen, glow, run: Float32Array of x,y,z per node }], camera-relative tiles. `H` the canvas height in the
  // pixels the camera's focal length is in. Returns the quads drawn.
  function draw(cam, H, list) {
    if (!list || !list.length || !cam || !(cam.depth > 0)) return 0;
    const eye = eyePos(cam), minW = (MIN_PX * 2 * ((H / 2) / cam.depth)) / Math.max(1, H);
    let k = 0;
    const need = (n) => { if (k + n > data.length) { const g = new Float32Array(Math.max(k + n, data.length * 2)); g.set(data.subarray(0, k)); data = g; } };
    for (const P of PASSES) {
      for (const b of list) {
        if (b.gen > P.gens) continue;
        const glow = b.glow * P.a;
        if (!(glow > 0.004)) continue;
        const r = P.col[0] * glow, gC = P.col[1] * glow, bl = P.col[2] * glow;
        const p = b.run, n = p.length / 3;
        need((n - 1) * 6 * FLOATS);
        const w0 = GEN_W[Math.min(b.gen, GEN_W.length - 1)];
        for (let i = 0; i + 1 < n; i++) {
          const ax = p[i * 3], ay = p[i * 3 + 1], az = p[i * 3 + 2];
          const bx = p[i * 3 + 3], by = p[i * 3 + 4], bz = p[i * 3 + 5];
          const dx = bx - ax, dy = by - ay, dz = bz - az;
          const ex = eye[0] - ax, ey = eye[1] - ay, ez = eye[2] - az, de = Math.hypot(ex, ey, ez);
          let sx = dy * ez - dz * ey, sy = dz * ex - dx * ez, sz = dx * ey - dy * ex;
          const l = Math.hypot(sx, sy, sz) || 1, w = Math.max(w0, de * minW) * P.w * 0.5;
          sx *= w / l; sy *= w / l; sz *= w / l;
          const put = (x, y, z, s) => { data[k++] = x + sx * s; data[k++] = y + sy * s; data[k++] = z + sz * s; data[k++] = s; data[k++] = r; data[k++] = gC; data[k++] = bl; };
          put(ax, ay, az, -1); put(bx, by, bz, -1); put(ax, ay, az, 1);
          put(ax, ay, az, 1); put(bx, by, bz, -1); put(bx, by, bz, 1);
        }
      }
    }
    if (!k) return 0;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uVP, false, new Float32Array(viewProjMatrix(cam, H)));
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, k), gl.STREAM_DRAW);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, k / FLOATS); gl.bindVertexArray(null);
    gl.depthMask(true); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return k / (FLOATS * 6);
  }
  function dispose() { gl.deleteVertexArray(vao); gl.deleteBuffer(buf); }
  return { draw, dispose };
}

declareProgram(VERT, FRAG);
