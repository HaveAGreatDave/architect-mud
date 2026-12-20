// THE CITY, UPSIDE DOWN, IN A BUFFER OF ITS OWN.
// The wet-road smear (each light drawn out toward the eye) is right for damp tarmac, but standing
// water is a mirror and holds an IMAGE: the sign, legible and upside down. A smear can't be tuned
// into that; it has no lettering. So the two emissive layers (lights and signage) are rendered
// again through a camera flipped about the water plane, into a small texture the ground shader
// reads at its own screen position.
// ⚠ NOTHING IS UPLOADED TWICE: 'sprites.js' and 'decals.js' split 'upload' from 'draw', so this is
// a second 'draw' of this frame's buffers through another matrix.
// ⚠ IT'S A PREPASS: the ground is drawn fourth of ten, before the lights, Curtain, signage and
// wires, so sampling the frame would find no neon. 'draw()' then binds and clears the real target,
// as after the sun and occlusion prepasses.
// ⚠ EIGHT BITS, DELIBERATELY: a reflection is scaled down by water level, Fresnel and headroom, so
// nothing in it gets bloomed and a clamp at 1.0 costs nothing. It also works where the float path
// was refused.

// How much smaller than the canvas the reflection is rendered. Water is not a mirror-smooth surface
// and the ground shader blurs nothing, so the softness a half-resolution buffer brings is the
// softness the surface wants — and it quarters the fill, which is the only cost this pass has.
export const MIRROR_SCALE = 0.5;

export function createMirrorLayer(gl) {
  let tex = null, fbo = null, tw = 0, th = 0, depth = null;
  let prevVP = null;

  // ── AND THE MASS, WHICH IS WHY THERE IS A DEPTH BUFFER NOW ──────────────────
  //
  // This said "NO DEPTH ATTACHMENT, AND THAT IS A STATED LIMIT" and named its own fix: the mass is
  // not re-rendered, so there is nothing for a depth test to test against, every sign reaches the
  // water including one standing behind a tower, and "fixing it is a second mass draw, not a
  // tweak". This is that second mass draw.
  //
  // It was asked for from the other end — a puddle reflecting a white shape rather than a building,
  // because the only things in here were the two EMISSIVE layers and a facade is neither. Both
  // complaints have the same answer, and it turned out to be much cheaper than the note feared:
  //
  // ⚠ THE MESH IS ALREADY UPLOADED AND THE SHADER ALREADY EXISTS. A planar reflection is the same
  // geometry through a different matrix, so this is one more `drawArrays` over a buffer that is
  // filled this frame anyway — no new vertex data, no second idea of what a building looks like.
  // `draw()` takes an `intoTarget` now and skips its own binding and clearing; everything else in
  // its 169 lines is reused exactly, which is the only way the reflection cannot disagree with the
  // city about materials, lighting or fog.
  //
  // ⚠ AND THE WINDING FLIP COSTS NOTHING, which is the part that looked risky. `reflectZ` inverts
  // handedness and `glmirror.mjs` asserts it does — but the mass pass runs with CULL_FACE DISABLED
  // (a building here is not a closed solid: a wall with no back, a soffit, a canopy underside), so
  // there is no front face to get the wrong way round.
  //
  // ⚠ DEPTH16 AND NOT 24. This is a quarter-area buffer read back through water at a few per cent;
  // the ladder that made ground.js need 24 bits is about separating a road from a kerb from a
  // shadow at forty tiles, and none of that is in here. 16 halves the largest new allocation.
  function bind(cw, ch, scale) {
    const s = scale > 0 ? scale : MIRROR_SCALE;
    const w = Math.max(1, Math.round(cw * s)), h = Math.max(1, Math.round(ch * s));
    if (!tex) {
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      // ⚠ LINEAR ON BOTH, UNLIKE EVERY OTHER TEXTURE HERE. The wall atlas and the sign canvases
      // magnify with NEAREST because a smoothed near facade reads as unlit — but this one is
      // ALWAYS magnified (it is rendered at half the canvas and read at full) and it is water, so
      // smoothing is the thing being asked for rather than a thing to be defended against.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      fbo = gl.createFramebuffer();
      depth = gl.createRenderbuffer();
    }
    if (w !== tw || h !== th) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) { tw = th = 0; return false; }
      tw = w; th = h;
    }
    // The caller's viewport is the full canvas it handed over (context.js passes canvas.width and
    // canvas.height). Asked with getParameter it was a synchronous round trip to the GPU process
    // every frame, which drains every command queued so far before it answers.
    prevVP = [0, 0, cw, ch];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    // ⚠ TRANSPARENT, AND THE GROUND ADDS WHAT IT FINDS. The reflection is the city's LIGHT lying on
    // water, not a second picture of the city composited over it — so an empty pixel has to
    // contribute exactly nothing rather than a sky colour, and the buffer is premultiplied like
    // every other surface here.
    // ── ⚠ AND THE READ-BACK HAS TO LET GO OF THIS TEXTURE FIRST ────────────────────────────────
    //
    // `ground.js` samples this buffer as `uRefl` on unit 1 and LEAVES IT BOUND — which was harmless
    // for as long as nothing drew into the buffer afterwards. The mass pass does, so the sampler and
    // the render target became the same texture and every draw call in here failed with
    // GL_INVALID_OPERATION: "Feedback loop formed between Framebuffer and active Texture". 256 of
    // them in a frame, and a failed draw draws NOTHING — so the reflection quietly emptied.
    //
    // ⚠ IT IS CLEARED HERE RATHER THAN AFTER THE SAMPLE, because this is the function that knows the
    // buffer is about to become a target. Unbinding at the end of `drawGround` would work today and
    // would be one more thing for the next pass that renders in here to remember.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // ⚠ DEPTH TEST ON, AND THE ATTACHMENT IS WHY. This read: no depth attachment, so a test here
    // reads undefined state, and the sprite and decal layers both enable it themselves and are both
    // left believing they are testing against the mass. They are testing against it now — a sign
    // behind a reflected tower is behind it in the water, which was the stated limit of this pass.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  // Hand the context back exactly as it was found: unbound, depth testing on, and the viewport the
  // caller had. `draw()` re-establishes all three a moment later, which is belt and braces rather
  // than a reason to skip it — this layer is also reachable from a bench that does not call `draw`.
  // `fb`: the framebuffer the caller draws into, when it isn't the canvas (a view on a shared context, gl-core.md phase 6)
  function release(fb = null) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.enable(gl.DEPTH_TEST);
    if (prevVP) gl.viewport(prevVP[0], prevVP[1], prevVP[2], prevVP[3]);
    prevVP = null;
  }

  // ── WHAT IS ACTUALLY IN IT ──────────────────────────────────────────────────
  //
  // ⚠ AN EMPTY REFLECTION BUFFER AND A DEAD READ-BACK LOOK IDENTICAL FROM THE ROAD, and the whole
  // A/B says so: with nothing in the texture, raising the gain multiplies zero and every row of the
  // sweep comes back the same. That is a feature correctly wired at both ends doing nothing, which
  // is the failure `install.js` keeps a numbered list of — and no gate downstream can see it,
  // because the road still reflects, using the smear.
  //
  // So: read the buffer. `readPixels` stalls the pipeline, which is why it is a probe a bench asks
  // for rather than something the frame reports. Sampled on a grid rather than exhaustively —
  // finding out whether the city is in there at all does not need every pixel.
  function peak(step = 4) {
    if (!tw) return null;
    const px = new Uint8Array(tw * th * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let max = 0, lit = 0, n = 0;
    for (let y = 0; y < th; y += step) {
      for (let x = 0; x < tw; x += step) {
        const i = (y * tw + x) * 4;
        const m = Math.max(px[i], px[i + 1], px[i + 2]);
        if (m > max) max = m;
        if (m >= 4) lit++;
        n++;
      }
    }
    return { max, litPct: n ? +(lit / n * 100).toFixed(2) : 0, w: tw, h: th, sampled: n };
  }

  return {
    bind,
    release,
    peak,
    get texture() { return tw ? tex : null; },
    get size() { return [tw, th]; },
  };
}

// ── A KEPT MIRROR, READ WHERE IT WAS DRAWN (RENDER_TUNE.glMirrorReproj, glass-120.md phase 5) ──
// Every reader samples the reflection at the fragment's own screen position, which is right only for the frame the
// mirror was drawn in; a frame that keeps it while the camera moves reads it out of line. For a point on the mirror's
// plane (z = 0), where it lay in the frame the mirror was drawn from is a projective map of where it lies now: one 3x3
// homography, H = M_old · M_now⁻¹, where M is a view-projection's x, y and w rows at z = 0. A turn is then exact; a
// step is off only by the parallax of what stands off the plane, as the flat mirror already is.
// `planeHomography(vpOld, vpNow)` is H as a column-major mat3 on NDC.
const rows3 = (m) => [m[0], m[4], m[12], m[1], m[5], m[13], m[3], m[7], m[15]];   // row-major 3x3 of a column-major mat4 at z = 0
function inv3(a) {
  const [a0, a1, a2, a3, a4, a5, a6, a7, a8] = a;
  const c0 = a4 * a8 - a5 * a7, c1 = a5 * a6 - a3 * a8, c2 = a3 * a7 - a4 * a6;
  const d = a0 * c0 + a1 * c1 + a2 * c2;
  if (!(Math.abs(d) > 1e-12)) return null;
  const k = 1 / d;
  return [c0 * k, (a2 * a7 - a1 * a8) * k, (a1 * a5 - a2 * a4) * k,
    c1 * k, (a0 * a8 - a2 * a6) * k, (a2 * a3 - a0 * a5) * k,
    c2 * k, (a1 * a6 - a0 * a7) * k, (a0 * a4 - a1 * a3) * k];
}
// H, or null when the kept mirror can't serve this frame: the plane edge-on, or a point of this frame that sees the plane
// (a 7 by 7 grid; one above the horizon sees sky, not the plane, and has nothing to read) landing outside the old frame
// grown by `m` (uv units), where the reader would get the clamped edge.
export function planeHomography(vpOld, vpNow, m = 0.03) {
  const B = inv3(rows3(vpNow));
  if (!B) return null;
  const A = rows3(vpOld), H = new Float32Array(9);
  // H = A · B, written column-major for uniformMatrix3fv
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) H[c * 3 + r] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
    const x = -1 + i / 3, y = -1 + j / 3;
    // the plane's point under this pixel, homogeneous: its w > 0 when it's in front of the eye
    if (!(B[6] * x + B[7] * y + B[8] > 0)) continue;
    const qx = H[0] * x + H[3] * y + H[6], qy = H[1] * x + H[4] * y + H[7], qw = H[2] * x + H[5] * y + H[8];
    if (!(qw > 1e-9)) return null;
    const u = (qx / qw) * 0.5 + 0.5, v = (qy / qw) * 0.5 + 0.5;
    if (u < -m || u > 1 + m || v < -m || v > 1 + m) return null;
  }
  return H;
}
// The readers' side: their screen uv through H when the frame reads a kept mirror (uReflRe 1), else as it was.
export const REFL_REPROJ_GLSL = `
uniform mat3 uReflH;
uniform float uReflRe;
vec2 reflUV(vec2 uv) {
  if (uReflRe < 0.5) return uv;
  vec3 q = uReflH * vec3(uv * 2.0 - 1.0, 1.0);
  return q.xy / q.z * 0.5 + 0.5;
}
`;
const I3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
export function bindReflReproj(gl, locH, locRe, H) {
  if (locH) gl.uniformMatrix3fv(locH, false, H || I3);
  if (locRe) gl.uniform1f(locRe, H ? 1 : 0);
}
