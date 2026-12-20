// THE LAYERS UNDER THE WORLD, DRAWN IN GL (docs/proposals/glass-120.md, phase 5 step 2).
//
// The 2-D frame paints the sky, then a stack of layers between the sky and the city (the far ridge, the
// ground's gradient and haze, and the rest), then pastes the world's bitmap over them, which the world
// pass clears transparent so they show through. A layer ported here records its shapes in windshield.js
// (UNDER, `underShape`) instead of painting them, already through the 2-D canvas's transform, so
// they're in that canvas's device pixels. The world pass draws them into the canvas before its composite,
// and the composite goes OVER them (hdr.js `over`), so the world's bitmap carries them underneath it, in
// the order the 2-D frame had.
//
// A shape is triangles of [x, y (the 2-D canvas's device pixels), r, g, b, a (0-1, premultiplied)]. The
// canvas the shapes were recorded on may not be this one's size (the resolution scale), so x and y are
// mapped through that canvas's size, handed over with them.
import { layerProgram } from './core/program.js';
import { filterBound } from './core/texture.js';

const VS = `#version 300 es
in vec2 aPos;
in vec4 aCol;
uniform vec2 uSize;
out vec4 vCol;
void main() {
  vCol = aCol;
  gl_Position = vec4(aPos.x / uSize.x * 2.0 - 1.0, 1.0 - aPos.y / uSize.y * 2.0, 0.0, 1.0);
}`;
// ⚠ DITHERED, AS THE 2-D CANVAS DITHERS ITS GRADIENTS. Half a step of noise either way before the eight-bit write.
// Undithered, a wash over the night sky lands on flat steps, and the night lift and the region grade after the world
// (soft-light, then a grade that swings the hue of near-black) blow a one-level step up into hard purple blocks
// where the 2-D canvas's grain gave soft ones. Interleaved gradient noise (Jimenez 2014); still from frame to frame.
const FS = `#version 300 es
precision highp float;
in vec4 vCol;
out vec4 outColor;
// An added layer (windshield.js underShape's 'add') comes with no coverage, and its colour goes on whatever is under it.
void main() {
  if (vCol.a <= 0.0 && max(vCol.r, max(vCol.g, vCol.b)) <= 0.0) { outColor = vec4(0.0); return; }
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  vec3 c = max(vCol.rgb + n / 255.0, 0.0);
  outColor = vec4(vCol.a > 0.0 ? min(c, vec3(vCol.a)) : c, vCol.a);
}`;

// An image (windshield.js underImage): a canvas as a textured quad, premultiplied; `uK` is (alpha, added).
const VS_IMG = `#version 300 es
in vec2 aPos;
in vec2 aUV;
uniform vec2 uSize;
out vec2 vUV;
void main() {
  vUV = aUV;
  gl_Position = vec4(aPos.x / uSize.x * 2.0 - 1.0, 1.0 - aPos.y / uSize.y * 2.0, 0.0, 1.0);
}`;
const FS_IMG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uK;
out vec4 outColor;
void main() {
  vec4 t = texture(uTex, vUV) * uK.x;
  outColor = vec4(t.rgb, uK.y > 0.5 ? 0.0 : t.a);
}`;

const STRIDE = 6;
const layers = new WeakMap();

function layerFor(gl) {
  let L = layers.get(gl);
  if (L) return L;
  const prog = layerProgram(gl, VS, FS, 'under', [[0, 'aPos'], [1, 'aCol']]);
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE * 4, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STRIDE * 4, 8);
  gl.bindVertexArray(null);
  L = { prog, vao, buf, cap: 0, size: gl.getUniformLocation(prog, 'uSize'), img: null };
  layers.set(gl, L);
  return L;
}

function imgFor(gl, L) {
  if (L.img) return L.img;
  const prog = layerProgram(gl, VS_IMG, FS_IMG, 'under image', [[0, 'aPos'], [1, 'aUV']]);
  const vao = gl.createVertexArray(), buf = gl.createBuffer(), tex = gl.createTexture();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, 16 * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
  gl.bindVertexArray(null);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  filterBound(gl, { wrap: gl.CLAMP_TO_EDGE });
  gl.bindTexture(gl.TEXTURE_2D, null);
  L.img = { prog, vao, buf, tex, quad: new Float32Array(16),
    size: gl.getUniformLocation(prog, 'uSize'), k: gl.getUniformLocation(prog, 'uK'), t: gl.getUniformLocation(prog, 'uTex') };
  return L.img;
}
function drawImg(gl, L, u, im) {
  const I = imgFor(gl, L);
  gl.useProgram(I.prog);
  gl.uniform2f(I.size, u.w, u.h);
  gl.uniform2f(I.k, im.k, im.add ? 1 : 0);
  gl.uniform1i(I.t, 0);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, I.tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im.src);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const Q = I.quad;
  Q.set([im.x0, im.y0, im.u0, im.v0, im.x1, im.y0, im.u1, im.v0, im.x0, im.y1, im.u0, im.v1, im.x1, im.y1, im.u1, im.v1]);
  gl.bindVertexArray(I.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, I.buf);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, Q);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

// Clears the canvas's own buffer transparent and draws `u` into it: { data (Float32Array), n (vertices),
// w, h (the 2-D canvas's size) }. The state goes back as the world pass's composite expects it: no blend,
// no depth test, the default framebuffer.
// `keep`: draws over what the canvas holds instead (a held world, windshield.js RENDER_TUNE.overGL).
export function drawUnder(gl, canvas, u, keep = false) {
  const L = layerFor(gl);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
  gl.colorMask(true, true, true, true);
  if (!keep) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  if (!u || !(u.n > 0)) return 0;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(L.prog);
  gl.uniform2f(L.size, u.w, u.h);
  gl.bindVertexArray(L.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, L.buf);
  const bytes = u.n * STRIDE * 4;
  if (bytes > L.cap) { L.cap = Math.max(bytes, L.cap * 2, 1 << 14); gl.bufferData(gl.ARRAY_BUFFER, L.cap, gl.DYNAMIC_DRAW); }
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, u.data, 0, u.n * STRIDE);
  // the images in their places in the order: the triangles before each, then it
  let from = 0;
  for (const im of (u.imgs || [])) {
    if (im.at > from) gl.drawArrays(gl.TRIANGLES, from, im.at - from);
    drawImg(gl, L, u, im);
    gl.useProgram(L.prog);
    gl.bindVertexArray(L.vao);
    from = im.at;
  }
  if (u.n > from) gl.drawArrays(gl.TRIANGLES, from, u.n - from);
  gl.bindVertexArray(null);
  gl.useProgram(null);
  gl.disable(gl.BLEND);
  return u.n / 3;
}
