// WHAT ONE VIEW MADE ON A SHARED CONTEXT (docs/proposals/gl-core.md, phase 6 step 2).
//
// A GLASS scene was released by losing its whole context (world.js releaseScene), which freed everything it made in
// one call. Two scenes on one context can't do that. `trackGl(gl)` hands back a view of `gl` that records every object
// made through it, and `dispose()` deletes exactly those, leaving the context and the other scene's objects alone.
//
// ⚠ `__raw` IS THE CONTEXT ITSELF, as core/redirect.js's: core/program.js keys its warm pool on it.
// ⚠ A PROGRAM TAKEN FROM THE WARM POOL was made by the prewarm on the raw context, so it isn't recorded; it's one
// program per declared shader per context, and the next scene on the context takes it again.

import { WRAP_EPOCH } from './callcount.js';

const MAKES = {
  createBuffer: 'deleteBuffer', createTexture: 'deleteTexture', createFramebuffer: 'deleteFramebuffer',
  createRenderbuffer: 'deleteRenderbuffer', createVertexArray: 'deleteVertexArray', createProgram: 'deleteProgram',
  createShader: 'deleteShader', createQuery: 'deleteQuery', createSampler: 'deleteSampler', createTransformFeedback: 'deleteTransformFeedback',
};

export function trackGl(gl) {
  const made = new Map();   // object → delete method
  const bound = new Map();
  let epoch = WRAP_EPOCH;
  const proxy = new Proxy(gl, {
    get(t, k) {
      if (k === '__raw') return t;
      if (epoch !== WRAP_EPOCH) { bound.clear(); epoch = WRAP_EPOCH; }   // a bench wrapped the methods (callcount.js)
      let f = bound.get(k);
      if (f) return f;
      const v = t[k];
      if (typeof v !== 'function') return v;
      const del = MAKES[k];
      if (del) f = (...a) => { const o = v.apply(t, a); if (o) made.set(o, del); return o; };
      else if (typeof k === 'string' && k.startsWith('delete')) f = (o) => { made.delete(o); return v.call(t, o); };
      else f = v.bind(t);
      bound.set(k, f);
      return f;
    },
  });
  return {
    gl: proxy,
    get count() { return made.size; },
    dispose() {
      if (gl.isContextLost()) { made.clear(); return; }
      for (const [o, del] of made) { try { gl[del](o); } catch { /* gone */ } }
      made.clear();
    },
  };
}
