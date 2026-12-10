// ROOM'S DEPTH OF FIELD IN GLASS (docs/proposals/one-world-interiors.md). The Room Stage's lens (gl/room-dof.js: the
// autofocus on the middle of the picture, racked over a fraction of a second, and the golden-angle gather sized by the
// circle of confusion) run on GLASS's own frame inside the float composite (gl/hdr.js composite `dof`), only while
// you're inside a room. GLASS's depth is in tiles; the lens works in metres, so near and far come in metres, and the
// linearised depth is the same sum either way.
import { FULL_VS, FOCUS_FS, LENS_FS } from './room-dof.js';
import { layerProgram } from './programs.js';
import { texture2D } from './core/texture.js';
import { target } from './core/target.js';

// a distance in metres the lens holds instead of autofocusing on the middle of the picture (0: autofocus). Set by
// whatever is the subject of the shot, the X-90 in your hand (freelook-view.js owHeldPodium), and cleared when it's gone.
let fixM = 0, fixW = 1;
// `look` 0..1: how squarely you're looking at the subject. The lens is strong on it only while you look at it, and lets
// go as you look away, so the rest of the room never goes soft just because the subject is in the corner of your eye.
export function setGlassFocus(m, look = 1) { fixM = m > 0 ? m : 0; fixW = fixM ? Math.max(0, Math.min(1, look)) : 1; }
// Photo mode's lens (client/game/js/photo-mode.js): on anywhere in GLASS, street included, with the focus distance in
// metres (0: autofocus) and the blur set by hand. It outranks the subject's hold above. `at` is the point of the
// picture the autofocus reads, [u, v] from the bottom left (null: the middle), set by right-clicking in photo mode.
const photo = { on: false, m: 0, k: 1, at: null };
export function setPhotoLens(on, m = 0, k = 1, at = null) { photo.on = !!on; photo.m = m > 0 ? m : 0; photo.k = Math.max(0, k); photo.at = on && at ? at : null; }
export function photoLensOn() { return photo.on; }
export function createGlassDof(gl, { phone = false } = {}) {
  let FOCUS, LENS;
  try {
    const prog = (fs, label) => { const p = layerProgram(gl, FULL_VS, fs, label), u = {}; return { p, u: (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))) }; };
    FOCUS = prog(FOCUS_FS, 'glass dof focus'); LENS = prog(LENS_FS, 'glass dof lens');
  } catch (err) { console.warn('[glass] no depth of field:', err && err.message); return null; }
  const vao = gl.createVertexArray();
  const tex = (format, type, base, w, h) => texture2D(gl, { w, h, format, type, base });
  // the focus in a pair of 1x1 textures (16 bits packed in r and g), read one, written the other, swapped
  const ft = [], ff = [];
  for (let i = 0; i < 2; i++) {
    const t = tex(gl.RGBA8, gl.UNSIGNED_BYTE, gl.RGBA, 1, 1), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    ft.push(t); ff.push(fb);
  }
  let out = null, W = 0, H = 0, last = 0, broken = false;
  function size(w, h) {
    if (out && w === W && h === H) return true;
    // a half-float colour target (core/target.js); null where the device can't draw into one
    if (!out) out = target(gl, { w, h, float: true });
    if (!out || !out.resize(w, h)) { out?.dispose(); out = null; broken = true; console.warn('[glass] no depth of field: the target would not build'); return false; }
    W = w; H = h;
    return true;
  }
  return {
    // `scene` the resolved colour, `depth` its depth (GLASS's clip depth), W by H; `near`, `far` the projection's planes
    // in metres. Hands back the picture through the lens, or null (the caller keeps its own). Leaves the framebuffer unbound.
    apply(scene, depth, w, h, { near, far, strength = 1 } = {}) {
      if (broken || !scene || !depth || !size(w, h)) return null;
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(vao);
      const now = performance.now(), dt = last ? Math.min(0.25, (now - last) / 1000) : 1;
      last = now;
      gl.bindFramebuffer(gl.FRAMEBUFFER, ff[1]); gl.viewport(0, 0, 1, 1);
      gl.useProgram(FOCUS.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, depth);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, ft[0]);
      gl.uniform1i(FOCUS.u('uDepth'), 0); gl.uniform1i(FOCUS.u('uPrev'), 1);
      gl.uniform1f(FOCUS.u('uNear'), near); gl.uniform1f(FOCUS.u('uFar'), far);
      gl.uniform1f(FOCUS.u('uRate'), photo.on && photo.m ? 1 : 1 - Math.exp(-dt * 5));
      gl.uniform1f(FOCUS.u('uFix'), photo.on ? photo.m : fixM); gl.uniform2f(FOCUS.u('uAt'), photo.at ? photo.at[0] : 0.5, photo.at ? photo.at[1] : 0.5);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      ft.reverse(); ff.reverse();
      out.bind();
      gl.useProgram(LENS.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, scene);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, depth);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, ft[0]);
      gl.uniform1i(LENS.u('uScene'), 0); gl.uniform1i(LENS.u('uDepth'), 1); gl.uniform1i(LENS.u('uFocus'), 2);
      gl.uniform1f(LENS.u('uNear'), near); gl.uniform1f(LENS.u('uFar'), far);
      const k = H / 900;
      // held on a subject the blur is capped low: the background eases off, it doesn't smear
      const cap = photo.on ? 24 : fixM ? 5 * fixW : 18;
      if (photo.on) { gl.uniform1f(LENS.u('uK'), 20 * k * photo.k); gl.uniform1f(LENS.u('uMax'), Math.min(24 * k, cap)); }
      else { gl.uniform1f(LENS.u('uK'), 20 * k * strength * fixW); gl.uniform1f(LENS.u('uMax'), Math.min(phone ? 10 : cap, 16 * k, cap)); }
      gl.uniform1i(LENS.u('uTaps'), phone ? 20 : 40);
      gl.uniform2f(LENS.u('uTx'), 1 / W, 1 / H);
      // (nothing within arm's reach blurs: your own hand and what's in it are always sharp)
      gl.uniform2f(LENS.u('uBand'), 0, 0); gl.uniform1f(LENS.u('uSharp'), photo.on ? 0 : 0.85);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      for (const u of [2, 1, 0]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, null); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return out.tex;
    },
    dispose() {
      if (out) { out.dispose(); out = null; }
      for (const f of ff) gl.deleteFramebuffer(f); for (const t of ft) gl.deleteTexture(t);
      gl.deleteVertexArray(vao); gl.deleteProgram(FOCUS.p); gl.deleteProgram(LENS.p);
    },
  };
}
