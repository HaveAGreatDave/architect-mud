// GL CORE · MATERIAL DETAIL ON THE GPU (docs/proposals/material-detail.md).
//
// The layers families.js paints, as one RGBA8 TEXTURE_2D_ARRAY a context (the albedo multiplier, the normal's x and y,
// the height), one layer a family, mipmapped, REPEAT, anisotropic. Painted once a page, in a worker where there is
// one, and shared by every context that asks: each uploads its own copy.
//
//   const D = detailTextures(gl);   // starts the painting the first time it's asked for
//   D.ready()                       // true once this context has its array
//   D.bind(unit)                    // binds it (to nothing until ready, so the sampler never reads a stale texture)
//   D.dispose()
//
// ⚠ A SAMPLER2DARRAY STILL NEEDS ITS UNIT SET WHEN THE FEATURE IS OFF. Every sampler defaults to unit 0, where the
// atlas is a TEXTURE_2D, and two samplers of different types on one unit fail the draw. The caller sets the unit on
// every draw.
import { DETAIL_FAMILIES } from './families.js';

export const DETAIL_N = 256;
// The unit the array is bound on, in GLASS's facades (gl/context.js) and in the rooms walked in GLASS (gl/interiors.js)
// alike: one array a context, so both bind the same texture there. No other layer uses 15.
export const DETAIL_UNIT = 15;
let painted = null, painting = null;

function paint() {
  if (painted || painting) return;
  const done = (p) => { painted = p && !p.error && p.a ? p : null; if (p?.error) console.warn('[detail] painting failed:', p.error); };
  // a family a slice on the page, so a frame loses at most one painter's 20 to 100 ms
  const inPage = () => import('./families.js').then(({ paintFamily }) => new Promise((res) => {
    const N = DETAIL_N, L = DETAIL_FAMILIES.length, a = new Uint8Array(N * N * 4 * L);
    let i = 0;
    const step = () => {
      a.set(paintFamily(DETAIL_FAMILIES[i], N).a, i * N * N * 4);
      if (++i < L) setTimeout(step, 0); else { done({ a, N, layers: L }); res(); }
    };
    setTimeout(step, 0);
  }));
  try {
    if (typeof Worker === 'function') {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      painting = new Promise((res) => {
        w.onmessage = ({ data }) => { done(data); w.terminate(); res(); };
        w.onerror = (e) => { w.terminate(); e.preventDefault?.(); inPage().then(res); };
      });
      w.postMessage({ N: DETAIL_N });
      return;
    }
  } catch { /* no module workers here: paint on the page */ }
  painting = inPage();
}

const byGl = new WeakMap();
export function detailTextures(gl) {
  let D = byGl.get(gl);
  if (D) return D;
  let tex = null, failed = false;
  const upload = () => {
    if (tex || failed || !painted) return;
    const { a, N, layers } = painted;
    try {
      const af = gl.getExtension('EXT_texture_filter_anisotropic');
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, N, N, layers, 0, gl.RGBA, gl.UNSIGNED_BYTE, a);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
      if (af) gl.texParameterf(gl.TEXTURE_2D_ARRAY, af.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    } catch (e) { failed = true; tex = null; console.warn('[detail] upload failed:', e?.message); }
  };
  // ⚠ NO gl.isTexture() IN ready(). It's a round trip to the GPU process and ready() runs in every mass pass: it cost
  // about 4 ms of CPU a frame (docs/reports/glass-bench-2026-12-06.html, "no-detail"), as it did blue noise. Only a
  // lost context loses the array, so a loss drops it, and a restored context makes it again from the painted set.
  const onLost = () => { tex = null; };
  gl.canvas?.addEventListener?.('webglcontextlost', onLost, false);
  D = {
    ready() { if (gl.isContextLost?.()) { tex = null; return false; } if (!tex) { paint(); upload(); } return !!tex; },
    bind(unit) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.activeTexture(gl.TEXTURE0); },
    dispose() { if (tex) gl.deleteTexture(tex); tex = null; byGl.delete(gl); gl.canvas?.removeEventListener?.('webglcontextlost', onLost, false); },
  };
  byGl.set(gl, D);
  return D;
}
