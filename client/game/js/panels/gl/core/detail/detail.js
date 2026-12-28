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
//
// groundTextures(gl) is the same thing over GROUND_FAMILIES, the ground's own six (gl/floor.js, RENDER_TUNE.glGroundTex).
// They're 512 a side, twice the walls', because a repeat covers 2.8 m and not 1.5; without a worker they're 256.
// barkTextures(gl) is the same over BARK_FAMILIES, what the grown trees' trunks and boughs are covered in (gl/park-trees.js).
import { DETAIL_FAMILIES, GROUND_FAMILIES } from './families.js';
import { BARK_FAMILIES } from './bark-families.js';

export const DETAIL_N = 256;
// The unit the array is bound on, in GLASS's facades (gl/context.js) and in the rooms walked in GLASS (gl/interiors.js)
// alike: one array a context, so both bind the same texture there. No other layer uses 15.
export const DETAIL_UNIT = 15;
const SETS = {
  detail: { list: DETAIL_FAMILIES, N: DETAIL_N, pageN: DETAIL_N, painted: null, painting: null },
  ground: { list: GROUND_FAMILIES, N: 512, pageN: 256, painted: null, painting: null },
  bark: { list: BARK_FAMILIES, N: 256, pageN: 128, painted: null, painting: null },
};

function paint(set) {
  const S = SETS[set];
  if (S.painted || S.painting) return;
  const done = (p) => { S.painted = p && !p.error && p.a ? p : null; if (p?.error) console.warn('[detail] painting failed:', p.error); };
  // a family a slice on the page, so a frame loses at most one painter's 20 to 100 ms
  const painter = () => (set === 'bark' ? import('./bark-families.js').then((m) => m.paintBark) : import('./families.js').then((m) => m.paintFamily));
  const inPage = () => painter().then((paintFamily) => new Promise((res) => {
    const N = S.pageN, L = S.list.length, a = new Uint8Array(N * N * 4 * L);
    let i = 0;
    const step = () => {
      a.set(paintFamily(S.list[i], N).a, i * N * N * 4);
      if (++i < L) setTimeout(step, 0); else { done({ a, N, layers: L }); res(); }
    };
    setTimeout(step, 0);
  }));
  try {
    if (typeof Worker === 'function') {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      S.painting = new Promise((res) => {
        w.onmessage = ({ data }) => { done(data); w.terminate(); res(); };
        w.onerror = (e) => { w.terminate(); e.preventDefault?.(); inPage().then(res); };
      });
      w.postMessage({ N: S.N, set });
      return;
    }
  } catch { /* no module workers here: paint on the page */ }
  S.painting = inPage();
}

const BY_GL = { detail: new WeakMap(), ground: new WeakMap(), bark: new WeakMap() };
export const detailTextures = (gl) => setTextures(gl, 'detail');
export const groundTextures = (gl) => setTextures(gl, 'ground');
export const barkTextures = (gl) => setTextures(gl, 'bark');
function setTextures(gl, set) {
  const byGl = BY_GL[set];
  let D = byGl.get(gl);
  if (D) return D;
  let tex = null, failed = false;
  const upload = () => {
    if (tex || failed || !SETS[set].painted) return;
    const { a, N, layers } = SETS[set].painted;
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
    ready() { if (gl.isContextLost?.()) { tex = null; return false; } if (!tex) { paint(set); upload(); } return !!tex; },
    bind(unit) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.activeTexture(gl.TEXTURE0); },
    dispose() { if (tex) gl.deleteTexture(tex); tex = null; byGl.delete(gl); gl.canvas?.removeEventListener?.('webglcontextlost', onLost, false); },
  };
  byGl.set(gl, D);
  return D;
}
