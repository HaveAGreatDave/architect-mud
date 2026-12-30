// GL CORE · TEXTURE ARRAYS (docs/proposals/gl-core.md phase 4 step 1, glass-modern.md item 5).
//
// A TEXTURE_2D_ARRAY of same-sized layers, each filled from a canvas of any size, mipmapped once when
// the uploads are done. GLASS's city atlas uses it (RENDER_TUNE.glAtlasArray): one layer per surface
// bake, so a mip can't bleed into the neighbour the way it would on a packed page.
//
//   layerArray(gl, { w, h, layers })                     RGBA8, mipmapped, trilinear down, NEAREST up
//   layerArray(gl, { w, h, layers, mips: false })        one level, LINEAR down
//   fillLayers(gl, arr, sources, from, to)               layers from..to-1 from canvases (null clears one)
//   blitLayers(gl, arr, tex, w, h, rects, from, to)      layers copied out of a 2-D texture's rects, on the GPU
//   copyLayers(gl, from, to, n)                          the first n layers of one array into another of the same size
//   finishLayers(gl, arr)                                the mips, once per batch of uploads
//
// ⚠ texStorage3D is immutable: the array can't grow. The caller allocates with headroom and makes a
// new one (and fills every layer again) when it's full. WebGL2 only promises 256 layers
// (MAX_ARRAY_TEXTURE_LAYERS); `maxLayers` says what this device has.

const ANISO = new WeakMap();
function aniso(gl) {
  if (!ANISO.has(gl)) ANISO.set(gl, gl.getExtension('EXT_texture_filter_anisotropic') || null);
  return ANISO.get(gl);
}

// The device's anisotropy limit, asked once a context. ⚠ NOT gl.getParameter EACH TIME: Chrome keeps the core limits
// (MAX_TEXTURE_SIZE and the like) on the page, but an extension's limit is a round trip to the GPU process that waits
// behind everything queued. It took 114 to 234 ms a call while the city's atlas pages were made (glass-120.md, 2026-12-12).
// Kept by canvas, which a context and every tracked proxy of it (core/track.js) share. createGLView asks as it makes the
// context, while nothing is queued yet, so the one round trip is cheap.
const ANISO_TOP = new WeakMap();
export function anisoTop(gl) {
  const k = gl.canvas || gl;
  let v = ANISO_TOP.get(k);
  if (v === undefined) { const ext = aniso(gl); v = ext ? gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1 : 1; ANISO_TOP.set(k, v); }
  return v;
}

export const maxLayers = (gl) => gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) || 256;

// `format` is the sized internal format (RGBA8 unless asked; SRGB8_ALPHA8 for a page that's sRGB).
// `mag` is the magnify filter (NEAREST unless asked). Anisotropy is capped at `maxAniso` (8).
export function layerArray(gl, { w, h, layers, format = null, mips = true, mag = null, maxAniso = 8 } = {}) {
  const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  try { gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, format || gl.RGBA8, w, h, layers); }
  catch { gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); gl.deleteTexture(tex); return null; }
  // ⚠ No getError here: it waits for the GPU (about 100 ms on a cold build), and it reports any error
  // left by somebody else's call, which refused a good array. The caller keeps within maxLayers.
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, mag || gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const ext = mips ? aniso(gl) : null;
  if (ext && maxAniso > 1) {
    const top = anisoTop(gl);
    gl.texParameterf(gl.TEXTURE_2D_ARRAY, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(maxAniso, top));
  }
  // Bytes, mips included, for the caller's accounting (4 a texel for the 8-bit formats used here).
  let bytes = 0;
  for (let l = 0, lw = w, lh = h; l < levels; l++, lw = Math.max(1, lw >> 1), lh = Math.max(1, lh >> 1)) bytes += lw * lh * 4 * layers;
  return { tex, w, h, cap: layers, levels, bytes };
}

// ⚠ THE LAYERS GO UP IN BATCHES, DRAWN DOWN ONE TALL CANVAS. One texSubImage3D per layer from its own
// canvas took 3.7 s for 583 surfaces on four pages (each upload from a canvas costs a readback). The
// layers are stacked into a canvas of up to 16384 rows instead and sent with UNPACK_IMAGE_HEIGHT, a few
// calls a page. A bake of another size is scaled to the layer by drawImage with smoothing off: a 16x16
// roof in a 16x32 layer is each row twice, never a blur.
let stack = null;

// Layers from..to-1 copied on the GPU out of a 2-D texture already uploaded (`src`, `sw` by `sh`):
// rects[i] is [x0, y0, x1, y1] in its texels, scaled to the layer NEAREST, or null to clear the layer.
// This is how GLASS fills its arrays: the packed atlas is still built and uploaded as it always was
// (a few ms), and each surface is blitted out of it into its layer, which never touches a canvas.
// ⚠ Scissor is off for the copy (a blit obeys it) and both framebuffer bindings are left null.
// ⚠ Kept per context: a framebuffer from a lost context (a new view makes a new one) copies nothing.
const BLIT_FB = new WeakMap();
export function blitLayers(gl, arr, src, sw, sh, rects, from = 0, to = rects.length) {
  let blitFb = BLIT_FB.get(gl);
  if (!blitFb) BLIT_FB.set(gl, blitFb = [gl.createFramebuffer(), gl.createFramebuffer()]);
  const scissor = gl.isEnabled(gl.SCISSOR_TEST);
  if (scissor) gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, blitFb[0]);
  gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, src, 0);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, blitFb[1]);
  const clear = new Float32Array(4), end = Math.min(to, arr.cap);
  for (let i = from; i < end; i++) {
    gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, arr.tex, 0, i);
    const r = rects[i];
    if (!r) { gl.clearBufferfv(gl.COLOR, 0, clear); continue; }
    gl.blitFramebuffer(r[0], r[1], r[2], r[3], 0, 0, arr.w, arr.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
  gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
  gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  if (scissor) gl.enable(gl.SCISSOR_TEST);
}

// The first `n` layers of `src` into `dst` (same layer size), top level only: an array that has run out of layers
// is replaced by a bigger one without uploading what it already held.
export function copyLayers(gl, src, dst, n) {
  let blitFb = BLIT_FB.get(gl);
  if (!blitFb) BLIT_FB.set(gl, blitFb = [gl.createFramebuffer(), gl.createFramebuffer()]);
  const scissor = gl.isEnabled(gl.SCISSOR_TEST);
  if (scissor) gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, blitFb[0]);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, blitFb[1]);
  for (let i = 0, end = Math.min(n, src.cap, dst.cap); i < end; i++) {
    gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, src.tex, 0, i);
    gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, dst.tex, 0, i);
    gl.blitFramebuffer(0, 0, src.w, src.h, 0, 0, dst.w, dst.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
  gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
  gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  if (scissor) gl.enable(gl.SCISSOR_TEST);
}

// The mips of layers from..to-1 only, each level blitted LINEAR from the one above it: a 2x2 box, as
// generateMipmap's. For filling an array a few layers a frame (world.js layerJob), where generateMipmap over
// every layer on the last call was 0.2 s in one frame. Levels of one texture, so read and draw never meet.
export function mipLayers(gl, arr, from, to) {
  if (arr.levels < 2) return;
  let blitFb = BLIT_FB.get(gl);
  if (!blitFb) BLIT_FB.set(gl, blitFb = [gl.createFramebuffer(), gl.createFramebuffer()]);
  const scissor = gl.isEnabled(gl.SCISSOR_TEST);
  if (scissor) gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, blitFb[0]);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, blitFb[1]);
  const end = Math.min(to, arr.cap);
  for (let i = from; i < end; i++) {
    for (let l = 1, sw = arr.w, sh = arr.h; l < arr.levels; l++) {
      const dw = Math.max(1, sw >> 1), dh = Math.max(1, sh >> 1);
      gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, arr.tex, l - 1, i);
      gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, arr.tex, l, i);
      gl.blitFramebuffer(0, 0, sw, sh, 0, 0, dw, dh, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      sw = dw; sh = dh;
    }
  }
  gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
  gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  if (scissor) gl.enable(gl.SCISSOR_TEST);
}

// ⚠ Once per batch, never per frame: generateMipmap over a few hundred layers is a stall on ANGLE.
export function finishLayers(gl, arr) {
  if (arr.levels < 2) return;
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, arr.tex);
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
}
