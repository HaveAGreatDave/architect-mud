// THE STREET ROUND YOUR OWN VEHICLE, AS A CUBE, FOR ITS PAINT (RENDER_TUNE.glCarProbe).
//
// A show coat (metallic, flake, pearl, candy, chameleon, gloss) reflects the world through its clear coat, and
// until this the world it had was the sky: the sky cube (gl/envcube.js) or a gradient. At night in a neon street
// a candy coat had nothing in it, where a real one carries every sign, lamp and lit front sliding over it as it
// moves. This is that street: a small cube round your own vehicle holding the near city's buildings, signs and
// lights, which gl/solids.js reads along the reflected ray over the sky cube (probeAt), for the own ship's draw
// alone. Everybody else's vehicle keeps the sky.
//
// ⚠ ONE FACE A FRAME, ROUND ROBIN, AFTER THE MAIN PASS. The faces are drawn from the buffers the frame has just
// uploaded and drawn (the mass, the signage, the lights), a second draw of each through the face's matrix, as
// gl/mirror.js draws the puddle: nothing is uploaded twice. Drawn after the frame's own signs, a face is read by
// the next frame's coat, so the cube is one to six frames old, face by face. It holds directions, not places, so
// a window recentre between faces moves nothing in it.
// ⚠ THE DOWN FACE IS NEVER DRAWN. Nothing that lights a coat is under the road (the road isn't drawn into this),
// so it stays clear and the sky cube's ground shows there, and the other five come round every fifth frame.
// ⚠ EIGHT BITS OF DISPLAY VALUES, as the mirror and the sky cube are. The coat scales what it reads
// (glCarProbeGain), which puts a sign's reflection into the bloom's range without a float target.
// ⚠ A FACE IS A MIRROR IMAGE OF A GLASS CAMERA'S. The GLES cube table's faces have s × t = −major, while GLASS's
// camera (z up, y south) has right × up = +forward, so every face flips winding, as the puddle's camera does:
// the signage is told (`flipWinding`), or it draws the backs of the signs.
import { zRow } from './camera.js';
import { texture2D, textureCube } from './core/texture.js';

// What a face sees, in the envcube.js convention (its `faceDir`, the GLES 3.0 cube table read backwards): the
// direction at NDC (x, y) is M + x·U + y·V, world axes, z up.
const FACES = [
  { M: [1, 0, 0], U: [0, 0, -1], V: [0, -1, 0] },
  { M: [-1, 0, 0], U: [0, 0, 1], V: [0, -1, 0] },
  { M: [0, 1, 0], U: [1, 0, 0], V: [0, 0, 1] },
  { M: [0, -1, 0], U: [1, 0, 0], V: [0, 0, -1] },
  { M: [0, 0, 1], U: [1, 0, 0], V: [0, -1, 0] },
  { M: [0, 0, -1], U: [-1, 0, 0], V: [0, -1, 0] },
];
// The order they're drawn in: the four round the horizon, where the signs are, then up. Never down (see above).
const ORDER = [0, 2, 1, 3, 4];
// The clip range, in tiles. A vehicle is about a tenth of a tile and nothing of it is drawn in here, so the near
// plane can sit just outside it; the far one is the frame's, so the sprites' own z row (zRow) agrees with it.
export const PROBE_NEAR = 0.04;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// The matrix for face `f` from the point `c`, column-major: clip = (d·U, d·V, A·(d·M) + B, d·M), d = P − c.
export function probeFaceVP(f, c, near = PROBE_NEAR) {
  const { M, U, V } = FACES[f], [A, B] = zRow(near);
  const u0 = -dot(U, c), v0 = -dot(V, c), m0 = -dot(M, c);
  return new Float32Array([
    U[0], V[0], A * M[0], M[0],
    U[1], V[1], A * M[1], M[1],
    U[2], V[2], A * M[2], M[2],
    u0, v0, A * m0 + B, m0,
  ]);
}
// The direction a face's texel (s, t) in 0..1 holds: what a lookup along it reads back. For the gate.
export function probeFaceDir(f, s, t) {
  const { M, U, V } = FACES[f], x = s * 2 - 1, y = t * 2 - 1;
  return [M[0] + x * U[0] + y * V[0], M[1] + x * U[1] + y * V[1], M[2] + x * U[2] + y * V[2]];
}

// One per GL context. `face(size)` binds the next face to draw into and returns what the layers need to draw
// it, or null when the cube can't be built; `done(target)` makes its levels and hands the frame back.
export function createCarProbe(gl) {
  let tex = null, depth = null, fbo = null, size = 0, levels = 0, broken = false, next = 0, drawn = 0;
  function build(s) {
    dispose();
    size = s; levels = Math.floor(Math.log2(s)) + 1;
    tex = textureCube(gl, { size: s, levels });
    // 24 bits, not the mirror's 16: the clip range runs from a hand's breadth to the frame's far plane, and a sign a
    // few tiles off at 16 bits fights the wall it's on.
    depth = texture2D(gl, { w: s, h: s, depth: true });
    fbo = gl.createFramebuffer();
    // Every face starts clear, so a face not drawn yet (and the down face, ever) shows the sky.
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.clearColor(0, 0, 0, 0);
    for (let f = 0; f < 6; f++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, tex, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) { dispose(); return false; }
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    drawn = 0;
    return true;
  }
  function dispose() {
    if (fbo) gl.deleteFramebuffer(fbo);
    if (tex) gl.deleteTexture(tex);
    if (depth) gl.deleteTexture(depth);
    fbo = tex = depth = null; size = 0;
  }
  // The next face, bound, cleared and ready; `c` is the vehicle's middle in the frame the buffers are in.
  function face(s, c) {
    if (broken) return null;
    s = Math.max(8, Math.min(256, 1 << Math.round(Math.log2(s || 64))));
    if (s !== size) {
      try { if (!build(s)) { broken = true; console.warn('[glass] the street probe could not be built; paint reflects the sky'); return null; } }
      catch (e) { broken = true; console.warn('[glass] the street probe could not be built; paint reflects the sky', e); return null; }
    }
    const f = ORDER[next];
    next = (next + 1) % ORDER.length;
    // ⚠ Let go of the cube on the coat's unit first: this face is about to be a target, and a sampler on a unit
    // holding the frame's own target is a feedback loop that refuses the draw (gl/mirror.js says how).
    gl.activeTexture(gl.TEXTURE21);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, tex, 0);
    gl.viewport(0, 0, s, s);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return { f, vp: probeFaceVP(f, c), size: s };
  }
  // The face's levels, and the frame's own target and viewport back.
  function done(fb, w, h) {
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb || null);
    gl.viewport(0, 0, w, h);
    gl.enable(gl.DEPTH_TEST);
    drawn++;
  }
  // What it holds, for a bench: per face, the brightest texel and the share lit. readPixels stalls, so only on ask.
  // `raw` hands back each face's pixels too, for a debug picture of the cube.
  function peak(raw = false) {
    if (!tex) return null;
    const px = new Uint8Array(size * size * 4), out = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    for (let f = 0; f < 6; f++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, tex, 0);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let max = 0, lit = 0, cover = 0;
      for (let i = 0; i < px.length; i += 4) {
        const m = Math.max(px[i], px[i + 1], px[i + 2]);
        if (m > max) max = m;
        if (m >= 8) lit++;
        if (px[i + 3] >= 128) cover++;
      }
      out.push({ face: f, ...(raw ? { px: px.slice() } : {}), max, litPct: +(lit / (size * size) * 100).toFixed(1), coverPct: +(cover / (size * size) * 100).toFixed(1) });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }
  return {
    face, done, peak, dispose,
    get texture() { return tex && drawn > 0 ? tex : null; },
    get maxLod() { return Math.max(0, levels - 1); },
    get size() { return size; },
  };
}
