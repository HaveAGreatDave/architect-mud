// THE LIGHTS, WITH A DEPTH BUFFER UNDER THEM.
//
// Every light in GLASS is the same shape: a WORLD POINT, a radius in SCREEN pixels, a colour and an
// alpha. A window bloom, a ground glow, an aviation beacon — a disc of light at a place, sized by
// how far away that place is. The 2-D renderer draws each one as a gradient or a sprite blit and
// then has to work out, separately and approximately, whether a building is in the way.
//
// ⚠ THAT SECOND PART IS THE BUG THE WHOLE PLAN OPENED WITH. There is no depth buffer, so a light
// behind a wall is hidden by a PROBE — `decoHidden` against a rasterised occluder field, with a
// bias, a shrink and a grow, each of which is a number somebody had to choose. Too generous and the
// lights come through the walls; too timid and signage disappears for reasons nobody will connect
// to an occlusion change months later. Here the question does not arise: the mass is already in a
// depth buffer, so a light is depth-TESTED per pixel and the answer is exact.
//
// ⚠ AND IT WRITES NO DEPTH. A light is not a thing, it is the appearance of one — it must not hide
// what is behind it, or two glows on the same wall would cut holes in each other.
//
// The quad is expanded in the vertex shader from a point and a pixel radius, so a light is six
// vertices and the CPU never has to know which way the camera is facing. That is also what keeps
// the sizes identical to the 2-D renderer's: `r` is the same `clamp(k / f, lo, hi)` the painter
// computes, handed over rather than re-derived.
import { viewProjMatrix, mat4f, zRow, NEAR } from './camera.js';
import { makeVertexStream } from './stream.js';
import { handCaptureId, handCapture } from './stream-tape.js';
import { createArena } from './retain.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';

// The z row of the projection, from the ONE place NEAR and FAR are named. NDC depth is A + B/f,
// which is what lets the shader express its nudge as a distance instead of as a depth-buffer step.
// ⚠ PER FRAME, BECAUSE THE PLANE IS. These two were module constants off NEAR/FAR, which
// was right while the near plane was one — and is a silent half-tile depth error the moment
// a seat fits its own: the matrix would put a light at one depth and this shader would
// compare it at another, on the low seats only.
// How far toward the eye, in world tiles. DECO_PULL caps the 2-D path at 0.05 for the same job and
// this is that number: enough to win a tie against the surface a light is mounted on at any range,
// far less than the ~0.44 tiles to that surface own near face, so it can never clear a wall.
export const LIGHT_PULL = 0.05;   // exported: gl/fauna.js draws murmuration dots at the same nudge
// The soft edge. With the scene's depth to read (hdr.js depthCopy), a glow fades out over the last
// `band` tiles before the surface that would cut it, instead of stopping on a hard line that crawls
// as the camera moves. The band is the pull, so a glow ON its wall (scene depth at the light's own)
// keeps its full strength and only the part going into the surface fades. `on: false` is the old
// hard edge, and so is any frame without the float target.
export const SOFT_LIGHTS = { on: true, band: LIGHT_PULL };
// ⚠ THIS FRAME'S LIGHTS ARE INSTANCED (`inst`, docs/proposals/glass-120.md phase 2, 2026-12-12). A light was six
// vertices of 18 floats written on the CPU every frame, and only its corner changes between them. Now a light is one
// record of 16 floats (ISTRIDE) and the corner comes from a static buffer of six, so the CPU writes a sixth as much.
// The shader is the same one, and instances draw in order, so the pixels are the same. WebGL2 has no base instance,
// so the over and the additive lights are two instance streams. The kept groups (the arenas) stay six vertices a
// light, drawn by ranges. 0 is the old path; scripts/perf/armkeep-check.mjs sets 0, since its fake GL draws no
// instances, and scripts/perf/sprite-inst.mjs checks the two agree vertex by vertex.
export const SPRITE_TUNE = { inst: 1 };

// centre 3, corner 2, radius 1, colour 3, alpha 1, hardness 1
const STRIDE = 18;
// an instance: the same less the corner
const ISTRIDE = 16;

const VERT = `#version 300 es
in vec3 aCenter;
in vec2 aCorner;
in float aRadius;
// A size worked out here rather than on the CPU: radius = clamp(k / max(fmin, depth), lo, hi), in
// device pixels, with depth the light's own clip.w (the CPU's cam.proj f, exactly). k 0 means use
// aRadius. A record that carries it doesn't change as the camera moves (Stage 3 of glass-headroom).
in vec4 aSize;
// A blink done here rather than on the CPU: alpha times (b0 + b1 * |sin(uBlinkT + phase)|), the
// expression blinkLight used. uBlinkT is the clock already reduced mod pi on the CPU, in double
// precision. b1 0 means steady. A blinking record then doesn't change from frame to frame.
in vec3 aBlink;
uniform float uBlinkT;
in vec3 aColor;
in float aAlpha;
in float aHard;
uniform mat4 uViewProj;
uniform vec2 uViewport;
// The projection's own z row, [A, B], so the pull below can be expressed in TILES. Passed rather
// than written out here: NEAR and FAR are named once in camera.js precisely because anything
// reasoning about coplanar surfaces needs the same two numbers the matrix was built with.
uniform vec2 uAB;
// How far toward the eye a light is nudged, in world tiles. See the WARN in main().
uniform float uPull;
out vec2 vCorner;
out float vDist;
out vec3 vColor;
out float vAlpha;
out float vHard;
void main() {
  vec4 clip = uViewProj * vec4(aCenter, 1.0);
  // The corner offset is in PIXELS, applied after the perspective divide — which is what makes a
  // light the same size on screen as the disc the 2-D renderer paints, rather than a world-space
  // sphere that grows and shrinks on its own terms.
  float rad = aSize.x > 0.0 ? clamp(aSize.x / max(aSize.w, clip.w), aSize.y, aSize.z) : aRadius;
  clip.xy += aCorner * (2.0 * rad / uViewport) * clip.w;
  // A HAIR TOWARD THE CAMERA, AND IT HAS TO BE A HAIR AT EVERY DISTANCE. A glow sits ON the roof
  // or wall it belongs to, so at exactly that depth it z-fights the surface into a stipple.
  //
  // WARN THIS WAS 'clip.z -= 0.0012 * clip.w', A CONSTANT IN NDC, AND NDC IS NOT LINEAR IN DISTANCE.
  // Depth here is A + B/f, so a fixed NDC step is a world pull of 0.01*f*f/(1 + 0.01*f) TILES:
  // 0.04 at two tiles, 0.34 at six, 0.91 at ten, 3.3 at twenty and 8.6 at the draw limit. A
  // building's own near wall is 0.44 tiles from its tile centre, so past about SEVEN TILES every
  // light in the city was depth-tested as though it stood in front of the building it is bolted
  // inside. That is the depot lamps showing through its own walls from the street, and it was
  // never a depot bug: it reaches every glow, sign wash and window bloom in GLASS 2.
  //
  // So the nudge is a fixed pull in TILES along the view ray, which is what DECO_PULL does on the
  // 2-D path and for the same reason. x/w and y/w are untouched, so the light lands on the same
  // pixels at the same size and only the depth it is compared at moves.
  vDist = clip.w;
  float fp = max(0.02, clip.w - uPull);
  clip.z = (uAB.x + uAB.y / fp) * clip.w;
  gl_Position = clip;
  vCorner = aCorner;
  vColor = aColor;
  vAlpha = aBlink.y > 0.0 ? aAlpha * (aBlink.x + aBlink.y * abs(sin(uBlinkT + aBlink.z))) : aAlpha;
  vHard = aHard;
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec2 vCorner;
in float vDist;
in vec3 vColor;
in float vAlpha;
in float vHard;
// The scene's depth and the soft band (SOFT_LIGHTS); uSoftBand 0 is the hard edge.
uniform highp sampler2D uDepth;
uniform float uSoftBand;
uniform float uPullF;
uniform vec2 uAB;
// ⚠ HOW FAR PAST WHITE AN EMITTER IS ALLOWED TO GO, AND IT IS THE ONLY THING IN GLASS THAT DOES.
// Every shader here was written against an 8-bit target and saturates by construction — measured on
// the float buffer, the city's brightest pixel is 1.016 at night with 0.01% of the frame over 1.0 —
// so a bright-pass at 1.0 finds nothing and a bright-pass below 1.0 finds the road markings, which
// are the palest thing in a dark street and are not lights. A sign has to actually be brighter than
// a white line before a bloom can tell them apart.
//
// ⚠ AND THE PICTURE DOES NOT CHANGE, WHICH IS WHY THIS IS SAFE. The composite clamps, so a glow
// already at 1.0 still resolves to 1.0; what moves is only what the bright-pass can see. It is
// applied to the ADDITIVE batch alone — those are light, and doubling a lay-over glow would just
// paint a brighter smear.
uniform float uIntensity;
out vec4 outColor;
void main() {
  float d = length(vCorner);
  if (d > 1.0) discard;
  // Two profiles, because GLASS has two kinds of light and they do not look alike. A GLOW is a
  // radial falloff that is nearly gone by its own radius (the 'glowSprite' bitmap, and the bloom's
  // three-stop gradient); a LAMP is a small solid disc with a soft edge (blinkLight's arc). One
  // number picks between them so both can ride the same buffer and the same draw call.
  float soft = pow(max(0.0, 1.0 - d), 1.8);
  float hard = 1.0 - smoothstep(0.72, 1.0, d);
  float a = vAlpha * mix(soft, hard, clamp(vHard, 0.0, 1.0));
  if (uSoftBand > 0.0) {
    // The scene's distance at this pixel, from NDC depth = A + B/f. Sky (depth 1) comes out far.
    float z = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r * 2.0 - 1.0;
    float fs = z < 0.99999 ? uAB.y / (z - uAB.x) : 1e6;
    a *= clamp((fs - (vDist - uPullF)) / uSoftBand, 0.0, 1.0);
  }
  // Premultiplied: the canvas is, and an additive blend wants the colour already scaled anyway.
  outColor = vec4(vColor * a * uIntensity, a);
}`, 'outColor');


// A sprite is `{ x, y, z, r, rgb: [0-255 ×3], a, hard, add }` — the world point, the screen radius
// in pixels, the colour, the alpha, which profile, and whether it adds light or lays it over.
export function createSpriteLayer(gl) {
  const CAP = handCaptureId('sprites', gl);
  const prog = layerProgram(gl, VERT, FRAG, 'sprite');

  const loc = {
    center: gl.getAttribLocation(prog, 'aCenter'),
    corner: gl.getAttribLocation(prog, 'aCorner'),
    radius: gl.getAttribLocation(prog, 'aRadius'),
    size: gl.getAttribLocation(prog, 'aSize'),
    blink: gl.getAttribLocation(prog, 'aBlink'),
    blinkT: gl.getUniformLocation(prog, 'uBlinkT'),
    color: gl.getAttribLocation(prog, 'aColor'),
    alpha: gl.getAttribLocation(prog, 'aAlpha'),
    hard: gl.getAttribLocation(prog, 'aHard'),
    viewProj: gl.getUniformLocation(prog, 'uViewProj'),
    viewport: gl.getUniformLocation(prog, 'uViewport'),
    intensity: gl.getUniformLocation(prog, 'uIntensity'),
    ab: gl.getUniformLocation(prog, 'uAB'),
    pull: gl.getUniformLocation(prog, 'uPull'),
    depth: gl.getUniformLocation(prog, 'uDepth'),
    softBand: gl.getUniformLocation(prog, 'uSoftBand'),
    pullF: gl.getUniformLocation(prog, 'uPullF'),
  };

  const vao = gl.createVertexArray();
  // One stream, set up once: the attribute pointers are recorded into the VAO here and never
  // touched again, and the storage grows by doubling instead of being reallocated every frame.
  // See gl/stream.js.
  const ATTRS = [[loc.center, 3, 0], [loc.corner, 2, 12], [loc.radius, 1, 20], [loc.color, 3, 24], [loc.alpha, 1, 36], [loc.hard, 1, 40], [loc.size, 4, 44], [loc.blink, 3, 60]];
  const stream = makeVertexStream(gl, vao, STRIDE, ATTRS, 4096);
  let data = new Float32Array(0);
  let count = 0, split = 0;
  // the instanced path (SPRITE_TUNE.inst): one corner buffer, and a VAO and stream each for the over and the add lights
  const IATTRS = [[loc.center, 3, 0], [loc.radius, 1, 12], [loc.color, 3, 16], [loc.alpha, 1, 28], [loc.hard, 1, 32], [loc.size, 4, 36], [loc.blink, 3, 52]];
  const cornerBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  const instOf = () => {
    const v = gl.createVertexArray(), st = makeVertexStream(gl, v, ISTRIDE, IATTRS, 1024);
    gl.bindVertexArray(v);
    for (const [l] of IATTRS) if (l >= 0) gl.vertexAttribDivisor(l, 1);
    if (loc.corner >= 0) { gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf); gl.enableVertexAttribArray(loc.corner); gl.vertexAttribPointer(loc.corner, 2, gl.FLOAT, false, 8, 0); }
    gl.bindVertexArray(null);
    return { vao: v, st, data: new Float32Array(0), n: 0 };
  };
  const instO = instOf(), instA = instOf();
  // the lights that move between builds (windshield.js RENDER_TUNE.splitCars): a small pair of streams of their own, sent
  // every frame and drawn after the build's. Made when there's first one to draw.
  let liveO = null, liveA = null;
  function live(list, ox = 0, oy = 0) {
    if (!list || !list.length) { if (liveO) liveO.n = liveA.n = 0; return; }
    if (!liveO) { liveO = instOf(); liveA = instOf(); }
    instWrite(liveO, list.filter((s) => !s.add), ox, oy); instWrite(liveA, list.filter((s) => s.add), ox, oy);
  }
  let inst = false;   // this frame's lights went the instanced way
  function putInst(d, o, s, ox, oy) {
    const C = s.rgb, sz = s.sz, bl = s.bl;
    d[o] = s.x + ox; d[o + 1] = s.y + oy; d[o + 2] = s.z;
    d[o + 3] = s.r;
    d[o + 4] = C ? C[0] / 255 : 1; d[o + 5] = C ? C[1] / 255 : 1; d[o + 6] = C ? C[2] / 255 : 1;
    d[o + 7] = s.a;
    d[o + 8] = +s.hard || 0;
    if (sz) { d[o + 9] = sz[0]; d[o + 10] = sz[1]; d[o + 11] = sz[2]; d[o + 12] = sz[3]; } else { d[o + 9] = 0; d[o + 10] = 0; d[o + 11] = 0; d[o + 12] = 0; }
    if (bl) { d[o + 13] = bl[0]; d[o + 14] = bl[1]; d[o + 15] = bl[2]; } else { d[o + 13] = 0; d[o + 14] = 0; d[o + 15] = 0; }
    return o + ISTRIDE;
  }
  function instWrite(I, list, ox, oy) {
    I.n = list.length;
    if (I.data.length < I.n * ISTRIDE) I.data = new Float32Array(Math.max(I.n * ISTRIDE * 1.5 | 0, 1024));
    let o = 0;
    for (const s of list) o = putInst(I.data, o, s, ox, oy);
    if (I.n) I.st.write(I.data, I.n * ISTRIDE);
  }

  const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];

  // ⚠ THE ADDITIVE ONES ARE PUT AT THE END, not interleaved. Two blend modes is two draw calls
  // whatever happens, and sorting once here is cheaper than binding twice per light — a bloom adds
  // light to what is behind it and a ground glow lays colour over it, and painting one as the other
  // is the difference between a lit window and a grey smear.
  // `ox`/`oy` move the records from the camera's frame into the map window's, for a draw with the
  // shifted camera (Stage 3 phase 2 of glass-headroom). 0 is the old frame.
  //
  // `groups` are retained ones (gl/retain.js): `{ recs, ox, oy }`, the offset being the one the
  // records were collected under. Each keeps its normal-blend lights in one arena and its additive ones
  // in another, drawn before this frame's own.
  const arenaOver = createArena(gl, STRIDE, ATTRS), arenaAdd = createArena(gl, STRIDE, ATTRS);
  const KEYS = new WeakMap();
  let blinkT = 0;
  function upload(sprites, ox = 0, oy = 0, groups = null) {
    if (CAP) handCapture(CAP, 'upload', arguments);
    // The frame clock rides on the list (windshield sets SPRITE_SINK.now): blinkLight's argument,
    // now * 0.004, reduced mod pi here so the shader's float sin stays exact.
    blinkT = sprites && sprites.now != null ? (sprites.now * 0.004) % Math.PI : 0;
    const gOver = [], gAdd = [];
    if (groups) for (const G of groups) {
      // ⚠ KEYED ON THE ARRAY ALONE, NOT ITS OFFSET. A kept set's records are shifted in place by the
      // camera's move each frame (armReplay) and handed back with that frame's offset, so `x + ox`,
      // which is what goes on the GPU, doesn't change. Keying on `ox` too re-wrote every kept group on
      // every frame the camera moved. `write` reads the offset off `k`, so a group the arena re-places
      // later writes this frame's records with this frame's offset, not the ones it was first seen with.
      let k = KEYS.get(G.recs);
      // `w` is the map window the group was sent in: a recentre moves the window frame, so it is sent again.
      if (!k || k.w !== G.w) { k = { ox: G.ox, oy: G.oy, w: G.w, over: {}, add: {} }; KEYS.set(G.recs, k); }
      k.ox = G.ox; k.oy = G.oy;
      const ov = [], ad = [];
      for (const r of G.recs) (r.add ? ad : ov).push(r);
      if (ov.length) gOver.push({ key: k.over, floats: ov.length * 6 * STRIDE, write: (d, o) => { for (const r of ov) o = putSprite(d, o, r, k.ox, k.oy); return o; } });
      if (ad.length) gAdd.push({ key: k.add, floats: ad.length * 6 * STRIDE, write: (d, o) => { for (const r of ad) o = putSprite(d, o, r, k.ox, k.oy); return o; } });
    }
    arenaOver.retain(gOver); arenaAdd.retain(gAdd);
    const over = [], add = [];
    for (const s of sprites) (s.add ? add : over).push(s);
    split = over.length * 6;
    count = (over.length + add.length) * 6;
    inst = SPRITE_TUNE.inst !== 0;
    if (inst) {
      instWrite(instO, over, ox, oy); instWrite(instA, add, ox, oy);
      return count / 6 + (arenaOver.verts + arenaAdd.verts) / 6;
    }
    const all = over.concat(add);
    if (data.length < count * STRIDE) data = new Float32Array(Math.max(count * STRIDE, 4096));
    let o = 0;
    for (const s of all) o = putSprite(data, o, s, ox, oy);
    if (count) stream.write(data, count * STRIDE);
    return count / 6 + (arenaOver.verts + arenaAdd.verts) / 6;
  }
  function putSprite(data, o, s, ox, oy) {
    {
      const C = s.rgb, cr = C ? C[0] / 255 : 1, cg = C ? C[1] / 255 : 1, cb = C ? C[2] / 255 : 1;   // (indexed: see putStroke)
      // ⚠ A NUMBER, NOT A BOOLEAN, AND THE SHADER ALWAYS SAID SO. `vHard` is a MIX between the two
      // profiles and this line was flattening every value to an end of it, so the whole middle of a
      // knob that already existed was unreachable. A beam wants exactly that middle: a plateau
      // across the shaft with a soft rim, because a pure glow chain beads at any spacing worth
      // paying for and a pure lamp chain is a tube with an edge on it.
      // `true` is still 1 and `false`/absent still 0, so every existing caller is bit-identical.
      const hard = +s.hard || 0, sz = s.sz;
      for (const [cx, cy] of CORNERS) {
        data[o] = s.x + ox; data[o + 1] = s.y + oy; data[o + 2] = s.z;
        data[o + 3] = cx; data[o + 4] = cy;
        data[o + 5] = s.r;
        data[o + 6] = cr; data[o + 7] = cg; data[o + 8] = cb;
        data[o + 9] = s.a;
        data[o + 10] = hard;
        if (sz) { data[o + 11] = sz[0]; data[o + 12] = sz[1]; data[o + 13] = sz[2]; data[o + 14] = sz[3]; }
        else { data[o + 11] = 0; data[o + 12] = 0; data[o + 13] = 0; data[o + 14] = 0; }
        const bl = s.bl;
        if (bl) { data[o + 15] = bl[0]; data[o + 16] = bl[1]; data[o + 17] = bl[2]; } else { data[o + 15] = 0; data[o + 16] = 0; data[o + 17] = 0; }
        o += STRIDE;
      }
    }
    return o;
  }

  // `H` is the CANVAS height (device px) and sizes the viewport, because `aRadius` is already in
  // device pixels. `cssH` is the CAMERA's own frame height, which is what the matrix is built from.
  // `depth` is the scene's depth texture for the soft edge, or null for the hard one.
  function draw(cam, W, H, cssH, intensity, depth = null) {
    if (CAP) handCapture(CAP, 'draw', arguments);
    const rO = arenaOver.runs, rA = arenaAdd.runs;
    const lO = liveO ? liveO.n : 0, lA = liveA ? liveA.n : 0;
    if (!count && !rO.length && !rA.length && !lO && !lA) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(loc.viewProj, false, mat4f(viewProjMatrix(cam, cssH || H)));
    gl.uniform2f(loc.viewport, W, H);
    const zr = zRow((cam && cam.near) || NEAR);
    gl.uniform2f(loc.ab, zr[0], zr[1]);
    gl.uniform1f(loc.pull, LIGHT_PULL);
    gl.uniform1f(loc.pullF, LIGHT_PULL);
    // Unit 7, out of the way of the units the layers before bind and leave bound.
    const band = depth && SOFT_LIGHTS.on ? SOFT_LIGHTS.band : 0;
    gl.uniform1f(loc.softBand, band);
    gl.uniform1i(loc.depth, 7);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, band > 0 ? depth : null);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);          // a light is the appearance of a thing, not a thing
    gl.enable(gl.BLEND);
    // ⚠ ONE, AND NOT THE GAIN, FOR THE LAY-OVER BATCH. Those glows are colour laid on a surface
    // rather than light added to it, so scaling them pushes no emitter into the headroom — it
    // paints a brighter smear, and the composite clamp cannot take that back.
    gl.uniform1f(loc.blinkT, blinkT);
    gl.uniform1f(loc.intensity, 1);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (rO.length) { gl.bindVertexArray(arenaOver.vao); for (const [a, n] of rO) gl.drawArrays(gl.TRIANGLES, a, n); }
    if (inst) { if (instO.n) { gl.bindVertexArray(instO.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, instO.n); } }
    else { gl.bindVertexArray(vao); if (split) gl.drawArrays(gl.TRIANGLES, 0, split); }
    if (lO) { gl.bindVertexArray(liveO.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, lO); }
    if (count > split || rA.length || lA) {
      gl.uniform1f(loc.intensity, intensity > 0 ? intensity : 1);
      gl.blendFunc(gl.ONE, gl.ONE);
      if (rA.length) { gl.bindVertexArray(arenaAdd.vao); for (const [a, n] of rA) gl.drawArrays(gl.TRIANGLES, a, n); gl.bindVertexArray(vao); }
      if (count > split) {
        if (inst) { gl.bindVertexArray(instA.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, instA.n); }
        else gl.drawArrays(gl.TRIANGLES, split, count - split);
      }
      if (lA) { gl.bindVertexArray(liveA.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, lA); }
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.depthMask(true);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return count / 6 + (arenaOver.verts + arenaAdd.verts) / 6;
  }

  // The hand-over (glass-120.md phase 5 step 5): a layer made on a packing GL (gl/stream-tape.js makePackGL) uploads as
  // ever and hands its streams' writes, in the order the upload made them, with what the draw reads; the drawing half
  // takes them and draws as if it had uploaded.
  const hand = () => ({ over: arenaOver.hand(), add: arenaAdd.hand(), o: instO.st.drain(), a: instA.st.drain(), s: stream.drain(),
    count, split, inst, blinkT, on: instO.n, an: instA.n });
  function take(h) {
    arenaOver.take(h.over); arenaAdd.take(h.add);
    instO.st.play(h.o); instA.st.play(h.a); stream.play(h.s);
    ({ count, split, inst, blinkT } = h); instO.n = h.on; instA.n = h.an;
  }
  return { upload, draw, live, hand, take, get sprites() { return count / 6; } };
}

declareProgram(VERT, FRAG);
