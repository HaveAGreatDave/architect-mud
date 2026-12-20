// THE SUN, ON THE PEOPLE NEAR YOU.
// The prop map (gl/propshadow.js) is fitted to the ground round the eye at about 9 texels a metre, and
// a person in it was a slab 0.5 m wide: a grey rectangle, the same from every side, its arms never
// leaving it. This is a third map, fitted tight round the close-up figures nearest the eye (gl/street-hd.js)
// and drawn with their own skinned bodies (figure-hd.js depth), so a shadow has legs that scissor, arms,
// a coat's hem and a head. RENDER_TUNE.glFigShadow; off on phones.
// ⚠ THE PROP MAP STILL GETS THE SAME BODIES (street-hd.js shadowDepth into propshadow.js), in place of
// their slabs, because the walls can't read this one: the facade shader is at WebGL2's 16 samplers.
// The ground, the floor and the street kit read both and take the darker, so nothing shades twice.
// ⚠ ONE FRAME LATE, as glPropEvery's reuse: the pass runs before this frame's close-up people are
// picked, so it draws last frame's poses. A person's shadow lags them by a centimetre or so.
// ⚠ EVERY EXIT RETURNS null, as shadow.js: a map that half-exists samples undefined, a shadow everywhere.
import { texture2D } from './core/texture.js';
import { lightMatrix } from './camera.js';

// `size` texels a side; `range` metres from the eye a figure may be and still cast here; `max` figures at
// most, nearest first; `pad` metres round each one (an arm out, a coat); `head` metres over their feet the
// box goes up to. Past `span` tiles across, the farthest figures are dropped so the texels stay fine.
export const FIG_SHADOW_TUNE = { size: 1024, range: 24, max: 8, pad: 0.6, head: 2.3, span: 2.2 };
export const FIG_BIAS_TILES = 0.0015;

// The read, for any program that wants it: 0 lit, 1 in a figure's shadow. Outside the map's square is lit.
// ⚠ NO FAR-PLANE TEST. A long shadow at a low sun lands deeper along the light than the box's corners,
// past z = 1; clamped, it compares against what the map holds there, which is the figure or the clear 1.0.
// Bilinear PCF, four taps over a texel and a half, as solids.js kitSunMap: the edge is a ramp, not a stair.
// ⚠ THE HOST DECLARES THE UNIFORMS, NOT THIS SNIPPET (glsl-smoke reads each file's own shaders):
//   uniform highp sampler2D uFigMap; uniform mat4 uFigVP; uniform float uFigOn;
//   uniform float uFigTexel; uniform float uFigBias;
export const FIG_SHADOW_GLSL = `
float figPcf(vec2 uv, float r, float t) {
  vec2 st = uv / t - 0.5, f = fract(st), b = (floor(st) + 0.5) * t;
  float a = step(r, textureLod(uFigMap, b, 0.0).r), c = step(r, textureLod(uFigMap, b + vec2(t, 0.0), 0.0).r);
  float d = step(r, textureLod(uFigMap, b + vec2(0.0, t), 0.0).r), e = step(r, textureLod(uFigMap, b + vec2(t, t), 0.0).r);
  return mix(mix(a, c, f.x), mix(d, e, f.x), f.y);
}
float figShadow(vec3 wp) {
  vec3 p = (uFigVP * vec4(wp, 1.0)).xyz * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 0.0;
  float r = clamp(p.z - uFigBias, 0.0, 1.0), t = uFigTexel;
  float s = figPcf(p.xy + vec2(-0.75, -0.75) * t, r, t) + figPcf(p.xy + vec2(0.75, -0.75) * t, r, t)
          + figPcf(p.xy + vec2(-0.75, 0.75) * t, r, t) + figPcf(p.xy + vec2(0.75, 0.75) * t, r, t);
  return clamp(1.0 - s * 0.25, 0.0, 1.0);
}
`;
export const FIG_SHADOW_UNIFORMS = ['uFigMap', 'uFigVP', 'uFigOn', 'uFigTexel', 'uFigBias'];

// Writes the read's uniforms; `F` is what render() returned, or null, the exact off switch. The sampler is
// bound either way, so it never points at a texture another pass is drawing into.
export function bindFigShadow(gl, loc, unit, F) {
  if (!loc.uFigOn) return;
  gl.uniform1f(loc.uFigOn, F ? 1 : 0);
  if (F) {
    gl.uniformMatrix4fv(loc.uFigVP, false, F.vp32);
    gl.uniform1f(loc.uFigTexel, F.texel);
    gl.uniform1f(loc.uFigBias, F.bias);
  }
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, F ? F.tex : null);
  gl.uniform1i(loc.uFigMap, unit);
  gl.activeTexture(gl.TEXTURE0);
}

// The box round the casters: `pts` are [x, y, z] feet in the map window's tiles, `s` tiles a metre.
export function figBox(pts, s, T = FIG_SHADOW_TUNE) {
  if (!pts.length || !(s > 0)) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of pts) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    if (p[2] < z0) z0 = p[2]; if (p[2] > z1) z1 = p[2];
  }
  const pad = T.pad * s;
  return { x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad, z0: z0 - 0.05 * s, z1: z1 + T.head * s };
}

export function createFigShadowLayer(gl, size = FIG_SHADOW_TUNE.size) {
  const dim = Math.min(size, gl.getParameter(gl.MAX_TEXTURE_SIZE) || size);
  // a plain depth read and NEAREST, for the ANGLE reason written in shadow.js
  const tex = texture2D(gl, { w: dim, h: dim, depth: true });
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return null; }
  const vp32 = new Float32Array(16);
  let last = null;

  // `C` is street-hd.js shadowCasters(): { box, n, draw(vp) }. Returns the readers' frame, or null when nothing
  // was drawn. Leaves the default framebuffer bound; the caller sets its own viewport after.
  function render(sun, C) {
    last = null;
    if (!C || !C.box) return null;
    const vp = lightMatrix(sun, C.box, dim);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, dim, dim);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.0, 2.0);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    let drew = false;
    try { drew = C.draw(vp); } finally {
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(0, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    if (!drew) return null;
    for (let i = 0; i < 16; i++) vp32[i] = vp[i];
    const b = C.box, span = Math.max(1, Math.hypot(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0));
    last = { n: C.n, box: b };
    return { tex, vp32, texel: 1 / dim, bias: FIG_BIAS_TILES / span, size: dim, n: C.n };
  }
  return { render, size: dim, get last() { return last; } };
}
