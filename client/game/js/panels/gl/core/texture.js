// GL CORE · TEXTURES (docs/proposals/gl-core.md, phase 1).
//
// One way to make a 2-D texture with its filter and wrap set, in place of the copy each renderer kept.
// `scripts/gl/core-lint.mjs` counts TEXTURE_MIN_FILTER outside this folder, so a new renderer uses this.
//
//   texture2D(gl, { w, h })                                     an RGBA8 colour target, linear, clamped
//   texture2D(gl, { w, h, depth: true })                        a 24-bit depth texture, nearest
//   texture2D(gl, { w: 1, h: 1, data: new Uint8Array([...]) })  a one-texel constant
//
// `filter` is the min and mag filter (LINEAR unless depth), `wrap` both wraps (CLAMP_TO_EDGE). Mipmaps
// aren't made here: a texture that wants them calls generateMipmap after its upload.
export function texture2D(gl, { w, h, depth = false, format = null, type = null, base = null, filter = null, wrap = null, data = null } = {}) {
  const fmt = format || (depth ? gl.DEPTH_COMPONENT24 : gl.RGBA8);
  const ty = type || (depth ? gl.UNSIGNED_INT : gl.UNSIGNED_BYTE);
  const bs = base || (depth ? gl.DEPTH_COMPONENT : gl.RGBA);
  const f = filter || (depth ? gl.NEAREST : gl.LINEAR), wr = wrap || gl.CLAMP_TO_EDGE;
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, bs, ty, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
  return t;
}

// A 3-D one off its cells, smooth between them and held at its edges. Bind it to a unit no 2-D sampler of the program uses.
export function texture3D(gl, { w, h, d, internal, format, type, data }) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage3D(gl.TEXTURE_3D, 0, internal, w, h, d, 0, format, type, data);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}

// A cube `size` texels a face with `levels` levels of immutable storage, trilinear down (linear with one level),
// linear up, clamped: a reflection cube (gl/car-probe.js). Left unbound; the levels are the caller's to fill.
export function textureCube(gl, { size, levels = 1, format = null } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
  gl.texStorage2D(gl.TEXTURE_CUBE_MAP, levels, format || gl.RGBA8, size, size);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
  return t;
}

// A painted picture as a mipmapped texture: `src` is anything texImage2D takes (a canvas, an ImageBitmap). sRGB by
// default, so a sample is linear; REPEAT for a material that tiles; anisotropic filtering where the device has it.
// Null if the upload fails, with the texture deleted. Uploads to whichever unit is active.
// (the extension is per context, and asking for it is what turns it on there, so it's kept by context)
const ANISO = new WeakMap();
// The filter (and wrap) on the texture bound to TEXTURE_2D, or to `kind`, for one whose storage is made elsewhere (an upload, a
// generateMipmap). `mip`: trilinear down, linear up; `nearest`: nearest both ways; else linear both ways.
export function filterBound(gl, { mip = false, nearest = false, wrap = null, kind = gl.TEXTURE_2D } = {}) {
  gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
  if (wrap) { gl.texParameteri(kind, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(kind, gl.TEXTURE_WRAP_T, wrap); }
}

// `rg`: `src` is bytes instead, two a texel for a square that many a side (a relief, gl/room-relief.js), linear.
export function pictureTexture(gl, src, { srgb = true, repeat = true, aniso = 8, rg = 0 } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  try { if (rg) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, rg, rg, 0, gl.RG, gl.UNSIGNED_BYTE, src); else gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src); }
  catch { gl.bindTexture(gl.TEXTURE_2D, null); gl.deleteTexture(t); return null; }
  gl.generateMipmap(gl.TEXTURE_2D);
  const wr = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
  if (!ANISO.has(gl)) ANISO.set(gl, gl.getExtension('EXT_texture_filter_anisotropic') || null);
  const anisoExt = ANISO.get(gl);
  if (anisoExt && aniso > 1) gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
  return t;
}

// Whether what's drawn into `fb` (a framebuffer, or null for the canvas) is float. A copy of its picture taken by blit
// has to be float too: WebGL2 refuses a blit between float and fixed-point colour, and a multisampled source wants the
// same format exactly. GLASS draws into an RGBA16F target where it can (gl/hdr.js); the Room Stage's canvas is 8-bit.
// Asked once per framebuffer object.
const FLOAT_FB = new WeakMap();
export function drawsFloat(gl, fb) {
  if (!fb) return false;
  let f = FLOAT_FB.get(fb);
  if (f === undefined) {
    const was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    f = gl.getFramebufferAttachmentParameter(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE) === gl.FLOAT;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was);
    FLOAT_FB.set(fb, f);
  }
  return f;
}
