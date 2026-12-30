// THE PICTURE SO FAR, AS A TEXTURE: for a layer that shows what's behind it moved a little (gl/room-bent.js's glass,
// gl/heat-air.js's hot air). `grab` copies one box of the target being drawn to, resolving its samples as it goes, so
// it costs what the box is on the screen and not the frame.
import { drawsFloat, texture2D } from './texture.js';

/** Where world points land on a w by h target, as [x0, y0, x1, y1] with `m` pixels round them: the whole of it when one's behind the eye. */
export function screenBox(vp, points, w, h, m = 48) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const P of points) {
    const cw = vp[3] * P[0] + vp[7] * P[1] + vp[11] * P[2] + vp[15];
    if (cw <= 0.01) return [0, 0, w, h];
    const x = ((vp[0] * P[0] + vp[4] * P[1] + vp[8] * P[2] + vp[12]) / cw * 0.5 + 0.5) * w, y = ((vp[1] * P[0] + vp[5] * P[1] + vp[9] * P[2] + vp[13]) / cw * 0.5 + 0.5) * h;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return [Math.max(0, Math.floor(x0 - m)), Math.max(0, Math.floor(y0 - m)), Math.min(w, Math.ceil(x1 + m)), Math.min(h, Math.ceil(y1 + m))];
}

export function createSceneCopy(gl) {
  let copy = null;
  const drop = () => { if (copy) { gl.deleteTexture(copy.t); gl.deleteFramebuffer(copy.fb); } copy = null; };
  /** The box of a w by h target into the texture it returns, which is the target's own size. */
  function grab(w, h, x0, y0, x1, y1) {
    const from = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), fl = drawsFloat(gl, from);
    if (!copy || copy.w !== w || copy.h !== h || copy.fl !== fl) {
      drop();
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
    return copy.t;
  }
  return { grab, dispose: drop };
}
