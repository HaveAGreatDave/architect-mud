// A VIEW ON A BORROWED CONTEXT, PUT ON ITS OWN CANVAS (docs/proposals/gl-core.md, phase 6).
//
// A view that draws on GLASS's context (the kitchen and the chem bench while GLASS is paused behind them) draws into a
// target (core/target.js). `presentTarget(gl, out, dest)` draws that target into the context's own drawing buffer and
// hands the buffer to `dest`: as a bitmap when the context's canvas is an OffscreenCanvas (gl/world.js, glTransfer),
// so nothing is copied off the GPU, or by drawImage when it's a plain canvas.
//
// ⚠ IT LEAVES THE HOST'S CANVAS ITS SIZE when that's at least the view's (GLASS's full-window buffer, under any panel):
// the target is drawn stretched over the whole buffer and `dest` scales the bitmap back to its own size, so GLASS can
// keep drawing every frame beside the view (gl-core.md phase 6 step 5) and nothing is reallocated. Only a buffer
// smaller than the view is resized, and GLASS's next pass puts it back. Never present from inside GLASS's own pass.
// `sizeDest` (default true) sets `dest` to the target's size; a view that sizes its own canvas passes false.
// ⚠ `dest` TAKES ONE KIND OF CONTEXT FOR LIFE, so the first present picks it and the canvas is never asked for
// WebGL afterwards.

import { layerProgram } from './program.js';

const COPY_VS = `#version 300 es
out vec2 vUV;
void main() { vec2 q = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUV = q; gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0); }`;
const COPY_FS = `#version 300 es
precision mediump float;
in vec2 vUV;
uniform sampler2D uT;
out vec4 o;
void main() { o = texture(uT, vUV); }`;

const KIND = new WeakMap();   // dest → { kind, ctx }

// one full-screen triangle sampling the target, made once per context
const COPY = new WeakMap();
function copier(gl) {
  let P = COPY.get(gl);
  if (P !== undefined) return P;
  P = null;
  try {
    const p = layerProgram(gl, COPY_VS, COPY_FS, 'present');
    P = { p, u: gl.getUniformLocation(p, 'uT'), vao: gl.createVertexArray() };
  } catch { P = null; }
  COPY.set(gl, P);
  return P;
}

export function presentTarget(gl, out, dest, { sizeDest = true } = {}) {
  if (!gl || !out || !dest || gl.isContextLost()) return false;
  const c = gl.canvas, { w, h } = out;
  if (c.width < w || c.height < h) { c.width = Math.max(c.width, w); c.height = Math.max(c.height, h); }
  if (sizeDest && (dest.width !== w || dest.height !== h)) { dest.width = w; dest.height = h; }
  const bw = c.width, bh = c.height;
  // ⚠ DRAWN, NOT BLITTED: GLASS's drawing buffer is antialiased, and WebGL2 refuses a blit into a multisampled buffer
  const P = copier(gl);
  if (!P) return false;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, bw, bh);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
  gl.colorMask(true, true, true, true);
  gl.useProgram(P.p); gl.bindVertexArray(P.vao);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, out.tex); gl.uniform1i(P.u, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null); gl.useProgram(null);
  let k = KIND.get(dest);
  if (!k) {
    const bitmap = typeof c.transferToImageBitmap === 'function';
    k = { bitmap, ctx: dest.getContext(bitmap ? 'bitmaprenderer' : '2d') };
    KIND.set(dest, k);
  }
  if (!k.ctx) return false;
  if (k.bitmap) k.ctx.transferFromImageBitmap(c.transferToImageBitmap());
  else { k.ctx.clearRect(0, 0, dest.width, dest.height); k.ctx.drawImage(c, 0, 0, bw, bh, 0, 0, dest.width, dest.height); }
  return true;
}

// A target read back into a 2-D canvas (`dest`, sized to it), top row first. For a still (a trading card's photo)
// taken on a borrowed context, where a copy off the GPU once is cheap and the host's canvas mustn't be touched.
export function readTarget(gl, out, dest) {
  if (!gl || !out || !dest || gl.isContextLost()) return false;
  const { w, h } = out;
  if (dest.width !== w || dest.height !== h) { dest.width = w; dest.height = h; }
  const buf = new Uint8Array(w * h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const img = new ImageData(w, h), row = w * 4;
  for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);   // row 0 at the bottom
  const ctx = dest.getContext('2d');
  if (!ctx) return false;
  ctx.putImageData(img, 0, 0);
  return true;
}
