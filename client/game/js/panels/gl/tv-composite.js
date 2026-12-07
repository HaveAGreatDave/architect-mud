// A TV's picture put together on the GPU (gl-core.md phase 6, the TV feed). The set's page (room-tv.js: the strip,
// the captions, the score bug) is a 2-D canvas with a hole where the park goes; the park is a texture on the same
// context (gl/ballpark.js drawing into a core/target.js target). This draws the park into the hole and the page over
// it, into a target of its own whose texture a room screen samples as it is (interiors.js `r.screen.tex`): no copy
// of the park off the GPU, which painter.grab was.
//
// The output's top row is row 0, as an uploaded canvas's is, so the screen reads it the same way.
import { buildProgram } from './core/program.js';
import { target } from './core/target.js';
import { texture2D } from './core/texture.js';

const VS = `#version 300 es
in vec2 aP; uniform vec4 uRect; out vec2 vUV;
void main() { vUV = aP; vec2 p = uRect.xy + aP * uRect.zw; gl_Position = vec4(p.x * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0); }`;
// uFlip: the park's target has its top row last (a framebuffer), the page's first (an upload)
const FS = `#version 300 es
precision mediump float; in vec2 vUV; uniform sampler2D uTex; uniform float uFlip; out vec4 o;
void main() { o = texture(uTex, vec2(vUV.x, uFlip > 0.5 ? 1.0 - vUV.y : vUV.y)); }`;

export function createTvComposite(gl) {
  const P = buildProgram(gl, VS, FS, { shader: (t, log) => 'tv composite shader: ' + log, link: (log) => 'tv composite link: ' + log });
  const uRect = gl.getUniformLocation(P, 'uRect'), uTex = gl.getUniformLocation(P, 'uTex'), uFlip = gl.getUniformLocation(P, 'uFlip');
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
  const aP = gl.getAttribLocation(P, 'aP');
  gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
  let out = null, pageTex = null, pageVer = -1;

  return {
    // `page` the set's canvas (W by H), `pageVer` bumped when it was painted again; `park` a texture and `rect`
    // ({ x, y, w, h } in page pixels, top-left origin) where it goes. Returns the composite's texture, or null.
    draw(page, ver, park, rect) {
      const W = page.width, H = page.height;
      if (!W || !H) return null;
      if (!out) out = target(gl, { w: W, h: H });
      if (!out || !out.resize(W, H)) return null;
      gl.activeTexture(gl.TEXTURE0);
      if (!pageTex) pageTex = texture2D(gl, { w: 1, h: 1 });
      gl.bindTexture(gl.TEXTURE_2D, pageTex);
      if (ver !== pageVer) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, page);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        pageVer = ver;
      }
      out.bind();
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.depthMask(false);
      gl.colorMask(true, true, true, true);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(P); gl.bindVertexArray(vao); gl.uniform1i(uTex, 0);
      // rows run top-down in the output (its row 0 is the page's top), so a page rect maps straight across
      if (park && rect && rect.w > 0 && rect.h > 0) {
        gl.disable(gl.BLEND);
        gl.bindTexture(gl.TEXTURE_2D, park);
        gl.uniform1f(uFlip, 1);
        gl.uniform4f(uRect, rect.x / W, rect.y / H, rect.w / W, rect.h / H);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindTexture(gl.TEXTURE_2D, pageTex);
      gl.uniform1f(uFlip, 0);
      gl.uniform4f(uRect, 0, 0, 1, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disable(gl.BLEND); gl.depthMask(true);
      gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
      return out.tex;
    },
    dispose() {
      out?.dispose(); out = null;
      if (pageTex) gl.deleteTexture(pageTex); pageTex = null;
      gl.deleteVertexArray(vao); gl.deleteBuffer(buf);
    },
  };
}
