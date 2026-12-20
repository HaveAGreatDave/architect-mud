// A CONTEXT WHOSE DEFAULT FRAMEBUFFER IS A TARGET (docs/proposals/gl-core.md, phase 6).
//
// A renderer written for a canvas of its own binds `null` to mean "the screen" in many places (ROOM binds it in
// room-renderer.js, room-post.js, room-dof.js and the mirror). Drawn on GLASS's context instead, the screen is a target
// (core/target.js) the host composites. `redirectGl(gl, out)` hands back a view of `gl` where binding null binds
// `out().fbo` and the drawing-buffer size is the target's; every other call goes straight to the context.
//
// ⚠ `__raw` IS THE CONTEXT ITSELF. Anything that keys a WeakMap on a context (core/program.js's warm pool) unwraps
// with `rawGl`, or the redirected view would compile its scene's programs a second time on the same context.
// ⚠ NEVER LOSE THE CONTEXT FROM HERE. It belongs to the host; the renderer drops only what it made.

import { WRAP_EPOCH } from './callcount.js';

export const rawGl = (gl) => (gl && gl.__raw) || gl;

export function redirectGl(gl, out) {
  const bound = new Map();
  let epoch = WRAP_EPOCH;
  const bind = (target, fb) => gl.bindFramebuffer(target, fb === null ? (out()?.fbo ?? null) : fb);
  return new Proxy(gl, {
    get(t, k) {
      if (k === '__raw') return t;
      if (k === 'bindFramebuffer') return bind;
      if (k === 'drawingBufferWidth') return out()?.w ?? t.drawingBufferWidth;
      if (k === 'drawingBufferHeight') return out()?.h ?? t.drawingBufferHeight;
      const v = t[k];
      if (typeof v !== 'function') return v;
      if (epoch !== WRAP_EPOCH) { bound.clear(); epoch = WRAP_EPOCH; }   // a bench wrapped the methods (callcount.js)
      let f = bound.get(k);
      if (!f) bound.set(k, (f = v.bind(t)));
      return f;
    },
  });
}
