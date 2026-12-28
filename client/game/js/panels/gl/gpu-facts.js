// WHAT THIS BROWSER'S GPU IS, ASKED ONCE.
//
// ⚠ ASK BEFORE ANY SHADER IS QUEUED. Opening a context, even a one-pixel one to read the card's name, waits for the
// GPU process, and that works through its queue in order. The login screen queues a couple of hundred programs
// (gl/core/program.js warmScenes), so the same question asked after sign-in froze the page for 3.7 s on a return
// visit (2026-12-27), and nothing else could start meanwhile. The login camera asks first (login-city.js
// preloadLoginCity) and everything after it gets that answer.

let facts = null;

/**
 * { webgl2, offscreen, renderer, reason }: whether there's WebGL2, whether a worker's canvas can have it too, and the
 * card's name as the browser gives it (some mask it). `reason` says what went wrong when there's no WebGL2.
 */
export function gpuFacts() {
  if (facts) return facts;
  const out = { webgl2: false, offscreen: false, renderer: '', reason: 'no WebGL2' };
  try {
    let gl = null;
    // the worker's kind first: where that works, one context answers everything
    try { gl = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1).getContext('webgl2') : null; } catch { gl = null; }
    out.offscreen = !!gl;
    if (!gl) gl = document.createElement('canvas').getContext('webgl2');
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      out.renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      out.webgl2 = true; out.reason = '';
    }
  } catch (e) { out.reason = String(e && e.message || e); }
  return (facts = out);
}
