// GL CORE · THE COCKPIT'S MATERIALS ON THE GPU (docs/proposals/cockpit-materials.md): the layers cabin-families.js paints,
// as one RGBA8 TEXTURE_2D_ARRAY a context, mipmapped, REPEAT, anisotropic. The city's array has its own in detail.js.
//
//   const T = cabinTextures(gl, 512);  // starts the painting the first time it's asked for
//   T.ready()                          // true once this context has every layer
//   T.bind(unit)
//
// Painted once a page at each size, by two workers side by side (about 3 s of a core each at 512), or on the page a
// layer a slice where there are no workers. Until it's ready the cabin draws its old grain, so nothing waits for it.
import { CABIN_FAMILIES } from './cabin-families.js';

const sets = new Map();   // size -> { layers: [Uint8Array], got }
function paintSet(N) {
  let S = sets.get(N);
  if (S) return S;
  S = { layers: new Array(CABIN_FAMILIES.length).fill(null), got: 0 };
  sets.set(N, S);
  const put = (name, a) => { const i = CABIN_FAMILIES.indexOf(name); if (i >= 0 && !S.layers[i]) { S.layers[i] = a; S.got++; } };
  const inPage = (names) => import('./cabin-families.js').then(({ paintCabin }) => {
    const left = names.filter((n) => !S.layers[CABIN_FAMILIES.indexOf(n)]);
    const step = () => { const n = left.shift(); if (!n) return; put(n, paintCabin(n, N).a); setTimeout(step, 0); };
    setTimeout(step, 0);
  });
  // the hides together, since they share one grain (cabin-families.js hide)
  const hides = ['leather', 'perf', 'quilt', 'wear', 'wood'], rest = CABIN_FAMILIES.filter((f) => !hides.includes(f));
  for (const names of [hides, rest]) {
    try {
      if (typeof Worker !== 'function') throw new Error('no workers');
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      let n = 0;
      w.onmessage = ({ data }) => {
        if (data.error) { console.warn('[cabin detail] painting failed:', data.error); w.terminate(); return; }
        put(data.name, data.a);
        if (++n === names.length) w.terminate();
      };
      w.onerror = (e) => { w.terminate(); e.preventDefault?.(); inPage(names); };
      w.postMessage({ N, cabin: names });
    } catch { inPage(names); }
  }
  return S;
}

const byGl = new WeakMap();
export function cabinTextures(gl, N = 512) {
  let T = byGl.get(gl);
  if (T && T.N === N) return T;
  let tex = null, failed = false;
  const upload = (S) => {
    if (tex || failed || S.got < CABIN_FAMILIES.length) return;
    try {
      const af = gl.getExtension('EXT_texture_filter_anisotropic'), A = gl.TEXTURE_2D_ARRAY;
      tex = gl.createTexture();
      gl.bindTexture(A, tex);
      gl.texStorage3D(A, Math.log2(N) + 1, gl.RGBA8, N, N, CABIN_FAMILIES.length);
      S.layers.forEach((a, i) => gl.texSubImage3D(A, 0, 0, 0, i, N, N, 1, gl.RGBA, gl.UNSIGNED_BYTE, a));
      gl.generateMipmap(A);
      gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(A, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(A, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(A, gl.TEXTURE_WRAP_T, gl.REPEAT);
      if (af) gl.texParameterf(A, af.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      gl.bindTexture(A, null);
    } catch (e) { failed = true; tex = null; console.warn('[cabin detail] upload failed:', e?.message); }
  };
  const onLost = () => { tex = null; };
  gl.canvas?.addEventListener?.('webglcontextlost', onLost, false);
  T = {
    N,
    // ⚠ no gl.isTexture() here: it's a round trip to the GPU process (detail.js says what that cost)
    ready() { if (gl.isContextLost?.()) { tex = null; return false; } if (!tex) upload(paintSet(N)); return !!tex; },
    bind(unit) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.activeTexture(gl.TEXTURE0); },
  };
  byGl.set(gl, T);
  return T;
}
// Starts the painting if it hasn't, and says whether it's done: for a page that wants the picture finished before it
// takes one (tools/modelshop/seat-survey.js), and to have the layers ready before anybody sits down.
export const cabinPainted = (N = 512) => paintSet(N).got === CABIN_FAMILIES.length;
