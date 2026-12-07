// GL CORE · RENDER TARGETS (docs/proposals/gl-core.md phase 1, `core/target.js`).
//
// One way to make something to draw into, in place of the framebuffer each pass built by hand:
//
//   target(gl, { w, h })                          an RGBA8 colour texture in a framebuffer, linear, clamped
//   target(gl, { w, h, float: true })             RGBA16F, or null where the device can't draw into it
//   target(gl, { w, h, float: 'fallback' })       RGBA16F, or RGBA8 where it can't (`t.float` says which)
//   target(gl, { w, h, depth: true })             with a 24-bit depth texture as well (`t.depth`)
//   msaaTarget(gl, { w, h, samples: 4, float })   multisampled renderbuffers; `resolve(into)` blits them out
//
// Every target has `fbo`, `w`, `h`, `bind()` (binds it and sets the viewport), `resize(w, h)` (rebuilds only on a
// change; false if the new size won't build) and `dispose()`. Nothing here is left bound: each call puts
// FRAMEBUFFER (and RENDERBUFFER) back to null, so a target can be made in the middle of another pass's setup.
//
// On a shared host (phase 6) every view's targets come from here, so a loss (core/lost.js) has one list to rebuild.
import { texture2D } from './texture.js';

const FLOAT_OK = new WeakMap();
// Whether RGBA16F is colour-renderable here (EXT_color_buffer_float; asking turns it on, so ask once per context).
export function canDrawFloat(gl) {
  if (!FLOAT_OK.has(gl)) FLOAT_OK.set(gl, !!gl.getExtension('EXT_color_buffer_float'));
  return FLOAT_OK.get(gl);
}

function complete(gl) { return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; }

function build(gl, w, h, float, depth, filter, wrap) {
  const fmt = float ? gl.RGBA16F : gl.RGBA8, type = float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  const tex = texture2D(gl, { w, h, format: fmt, type, base: gl.RGBA, filter, wrap });
  const dtex = depth ? texture2D(gl, { w, h, depth: true }) : null;
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  if (dtex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dtex, 0);
  const ok = complete(gl);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); if (dtex) gl.deleteTexture(dtex); return null; }
  return { tex, depth: dtex, fbo };
}

export function target(gl, { w, h, float = false, depth = false, filter = null, wrap = null } = {}) {
  const wantFloat = !!float, fallback = float === 'fallback';
  const t = { tex: null, depth: null, fbo: null, w: 0, h: 0, float: false };
  function make(nw, nh) {
    let f = wantFloat && canDrawFloat(gl), b = build(gl, nw, nh, f, depth, filter, wrap);
    if (!b && f && fallback) { f = false; b = build(gl, nw, nh, false, depth, filter, wrap); }
    if (!b) return false;
    t.dispose(); Object.assign(t, b, { w: nw, h: nh, float: f });
    return true;
  }
  t.dispose = () => {
    if (t.fbo) gl.deleteFramebuffer(t.fbo);
    if (t.tex) gl.deleteTexture(t.tex);
    if (t.depth) gl.deleteTexture(t.depth);
    t.fbo = t.tex = t.depth = null; t.w = t.h = 0;
  };
  t.resize = (nw, nh) => (t.fbo && nw === t.w && nh === t.h) || make(nw, nh);
  t.bind = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.w, t.h); };
  if (wantFloat && !fallback && !canDrawFloat(gl)) return null;
  return make(w, h) ? t : null;
}

// Multisampled colour (and depth) renderbuffers. `samples` is capped at what the format allows here; 0 samples is
// an ordinary renderbuffer. `resolve(into, { depth })` blits colour (and depth) into another target, or the canvas
// when `into` is null, and leaves both read and draw framebuffers unbound.
export function msaaTarget(gl, { w, h, samples = 4, float = false, depth = true } = {}) {
  if (float && !canDrawFloat(gl)) return null;
  const fmt = float ? gl.RGBA16F : gl.RGBA8;
  const max = (() => { try { const a = gl.getInternalformatParameter(gl.RENDERBUFFER, fmt, gl.SAMPLES); return a && a.length ? a[0] : 0; } catch { return 0; } })();
  const t = { fbo: null, color: null, depthRb: null, w: 0, h: 0, samples: Math.max(0, Math.min(samples, max)), float: !!float };
  const store = (rb, f, nw, nh) => {
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    if (t.samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, t.samples, f, nw, nh);
    else gl.renderbufferStorage(gl.RENDERBUFFER, f, nw, nh);
  };
  t.dispose = () => {
    if (t.fbo) gl.deleteFramebuffer(t.fbo);
    if (t.color) gl.deleteRenderbuffer(t.color);
    if (t.depthRb) gl.deleteRenderbuffer(t.depthRb);
    t.fbo = t.color = t.depthRb = null; t.w = t.h = 0;
  };
  function make(nw, nh) {
    t.dispose();
    t.color = gl.createRenderbuffer(); store(t.color, fmt, nw, nh);
    if (depth) { t.depthRb = gl.createRenderbuffer(); store(t.depthRb, gl.DEPTH_COMPONENT24, nw, nh); }
    t.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, t.color);
    if (t.depthRb) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.depthRb);
    const ok = complete(gl);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    if (!ok) { t.dispose(); return false; }
    t.w = nw; t.h = nh;
    return true;
  }
  t.resize = (nw, nh) => (t.fbo && nw === t.w && nh === t.h) || make(nw, nh);
  t.bind = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.w, t.h); };
  t.resolve = (into, { depth: withDepth = false } = {}) => {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, into ? into.fbo : null);
    const ow = into ? into.w : t.w, oh = into ? into.h : t.h;
    gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, ow, oh, gl.COLOR_BUFFER_BIT | (withDepth && t.depthRb ? gl.DEPTH_BUFFER_BIT : 0), gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  };
  return make(w, h) ? t : null;
}
