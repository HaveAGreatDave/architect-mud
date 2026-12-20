// THE WET ROAD'S SKY, TAKEN FROM A SKY HELD IN GL (docs/proposals/glass-120.md, phase 5 step 2).
//
// The puddles and the sea reflect the frame's own sky as a 256x128 strip, the band above the horizon, which windshield.js
// copies off the 2-D canvas (captureSkyStrip). With the sky held in the world's GL canvas (RENDER_TUNE.skyHold) it isn't
// on the 2-D canvas yet, so the world pass takes the strip from the GL canvas instead: the band copied into a texture,
// then scaled into the strip, bilinear, as the canvas's drawImage scales it. Row 0 of the strip is the top of the frame,
// as the canvas upload has it (context.js uploadSkyStrip, no flip).
import { layerProgram } from './core/program.js';
import { texture2D, filterBound } from './core/texture.js';

const SW = 256, SH = 128;
const VS = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
// the band's row 0 is its bottom (the horizon), the strip's is the top of the frame
const FS = `#version 300 es
precision highp float;
uniform sampler2D uBand;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(${SW}.0, ${SH}.0);
  outColor = texture(uBand, vec2(uv.x, 1.0 - uv.y));
}`;

const layers = new WeakMap();
function layerFor(gl) {
  let L = layers.get(gl);
  if (L) return L;
  const prog = layerProgram(gl, VS, FS, 'sky strip');
  // `w` 0: the band's texture, its storage made at its first copy
  const tex = (w, h) => w ? texture2D(gl, { w, h }) : (gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()), filterBound(gl, { wrap: gl.CLAMP_TO_EDGE }), gl.getParameter(gl.TEXTURE_BINDING_2D));
  const strip = tex(SW, SH), fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, strip, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  L = { prog, band: tex(0, 0), bw: 0, bh: 0, strip, fbo, vao: gl.createVertexArray(), uBand: gl.getUniformLocation(prog, 'uBand') };
  layers.set(gl, L);
  return L;
}

// The strip from the top `bandPx` rows of what the canvas holds now. Null with no band (the horizon off the top).
// Leaves the default framebuffer bound, no blend, no depth test.
export function skyStripFromCanvas(gl, canvas, bandPx) {
  const W = canvas.width, B = Math.min(canvas.height, Math.round(bandPx));
  if (!(B > 1) || !(W > 0)) return null;
  const L = layerFor(gl);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  gl.colorMask(true, true, true, true);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, L.band);
  if (L.bw !== W || L.bh !== B) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, B, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); L.bw = W; L.bh = B; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, canvas.height - B, W, B);
  gl.bindFramebuffer(gl.FRAMEBUFFER, L.fbo);
  gl.viewport(0, 0, SW, SH);
  gl.useProgram(L.prog);
  gl.uniform1i(L.uBand, 0);
  gl.bindVertexArray(L.vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.useProgram(null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, canvas.height);
  return L.strip;
}
