// CLOTH AS INSTANCED MESHES, ITS FLUTTER BAKED INTO A TEXTURE.
//
// Windsocks, the pier flag and the Pitch's tents (cloth3d.js holds the meshes and the bake).
// windshield.js hands each one over as a record in the solids list with `cloth: 1`; context.js splits
// them out to here, and they are drawn by the same two calls the birds are (the mirror prepass and the
// main pass). One instanced draw per kind.
//
// It is gl/fauna.js's scheme: per-vertex frames in an RGBA16F texture, read by gl_VertexID, with a
// small record per instance. The instance picks the two wind bands either side of its wind strength
// and the two frames either side of its phase, and blends all four.
//
// The shading is the walls' (context.js's mass shader): a key-light term off the frame's own light,
// the sky colour on the lit top and the shadow colour pooling toward the foot, times the night dim,
// so a tent stands in the same light as the building beside it. On top of that a record carries its
// own `warm`: light from the lamps and braziers near it, worked out on the CPU because it is fixed
// per pitch. The weathering is `clothTex`'s, done in the fragment shader: grain, a bleached head,
// dirt rising from the foot. A record can carry a patch (a rectangle of its second colour on face 0)
// and a piece of paint out of the atlas windshield.js bakes (graffiti, or the flag's device).
import { viewProjMatrix } from './camera.js';
import { makeVertexStream } from './stream.js';
import { handCaptureId, handCapture, playTex, texOf } from './stream-tape.js';
import { TOON_GLSL } from './toon.js';
import { clothBake, CLOTH_KINDS, CLOTH_BANDS, CLOTH_FRAMES } from '../cloth3d.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { LIGHTGRID_GLSL, LIGHTGRID_UNIFORMS, bindNoLightGrid } from './lightgrid.js';

// Per instance: x, y, z, heading | sx, sy, sz, wind | phase, seed, alpha, lum | colour A rgb |
// colour B rgb | warm rgb | patch u0 v0 u1 v1 | paint cell, u0, v0, width | weathering | paint height
const STRIDE = 31;
// Units no other layer binds: 0-5 the world pass, 7 fauna.js, 8-17 the murmuration, 20-21 actors.js.
const POS_UNIT = 24, TAG_UNIT = 25, INK_UNIT = 26;

const VERT = `#version 300 es
precision highp float;
precision highp int;
in vec2 aUV;
in float aFace;
in float aMat;
in vec4 iPos;
in vec4 iDim;
in vec4 iAnim;
in vec3 iColA;
in vec3 iColB;
in vec3 iWarm;
in vec4 iPatch;
in vec4 iTag;
in float iWeather;
in float iTagH;
uniform highp sampler2D uPosT;
uniform int uW;
uniform float uBands;
uniform float uFrames;
uniform mat4 uViewProj;
uniform float uFogNear;
uniform float uFogFar;
uniform float uFogAmt;
out vec3 vW;
out vec2 vUV;
out float vFace;
out float vMat;
out float vFog;
out float vAlpha;
out float vLum;
out float vSeed;
out vec3 vColA;
out vec3 vColB;
out vec3 vWarm;
out vec4 vPatch;
out vec4 vTag;
out float vWeather;
out float vTagH;
out float vDepth;
vec3 at(float band, float fr) {
  return texelFetch(uPosT, ivec2(gl_VertexID, int(band) * int(uFrames) + int(fr)), 0).xyz;
}
void main() {
  // Wind picks two bands, phase picks two frames; four texels, blended.
  float wb = clamp(iDim.w, 0.0, 1.0) * (uBands - 1.0);
  float b0 = min(floor(wb), uBands - 2.0);
  float tb = wb - b0;
  float fr = fract(iAnim.x) * uFrames;
  float f0 = floor(fr);
  float f1 = mod(f0 + 1.0, uFrames);
  float tf = fr - f0;
  vec3 p = mix(mix(at(b0, f0), at(b0, f1), tf), mix(at(b0 + 1.0, f0), at(b0 + 1.0, f1), tf), tb);
  // Model x is to the right of the heading, y along it, z up.
  vec2 F = vec2(cos(iPos.w), sin(iPos.w));
  vec2 R = vec2(F.y, -F.x);
  vec3 w = iPos.xyz + vec3(R * (p.x * iDim.x) + F * (p.y * iDim.y), p.z * iDim.z);
  vW = w;
  vUV = aUV;
  vFace = aFace;
  vMat = aMat;
  vSeed = iAnim.y;
  vAlpha = iAnim.z;
  vLum = iAnim.w;
  vColA = iColA;
  vColB = iColB;
  vWarm = iWarm;
  vPatch = iPatch;
  vTag = iTag;
  vWeather = iWeather;
  vTagH = iTagH;
  vec4 clip = uViewProj * vec4(w, 1.0);
  gl_Position = clip;
  vDepth = clip.w;
  float ff = clamp((clip.w - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  vFog = ff * ff * uFogAmt;
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec3 vW;
in vec2 vUV;
in float vFace;
in float vMat;
in float vFog;
in float vAlpha;
in float vLum;
in float vSeed;
in vec3 vColA;
in vec3 vColB;
in vec3 vWarm;
in vec4 vPatch;
in vec4 vTag;
in float vWeather;
in float vTagH;
in float vDepth;
uniform vec3 uFog;
uniform vec3 uEye;
uniform vec2 uKeyDir;
uniform vec3 uKey;
uniform vec3 uSky;
uniform vec3 uShadow;
uniform float uStr;
uniform sampler2D uTagT;
uniform vec2 uTagGrid;
// The city's lights (world.js pickLights), in the tile frame vW is in. 0 lights: nothing added.
uniform int uWLN;
uniform vec3 uWLP[12];
uniform vec3 uWLC[12];
uniform float uWLR[12];
// The light grid (gl/lightgrid.js, RENDER_TUNE.glCluster), the wall's, bound by context.js on
// units 8 to 10. Declared here rather than in the chunk: glsl-smoke can't see into an imported one.
uniform highp sampler2D  uLGLight;
uniform highp usampler2D uLGCell;
uniform highp usampler2D uLGIdx;
uniform int   uLGOn;
uniform vec2  uLGOrigin;
uniform float uLGInv;
uniform ivec2 uLGDim;
${LIGHTGRID_GLSL}
// The cel look (RENDER_TUNE.glToon), the walls' (context.js): the key light in uToonBands flat steps,
// one tone per face and a shade side. 0 skips every branch it guards.
uniform float uToon;
uniform float uToonBands;
// The cel look's ink lines, the walls' texture (context.js): r detail, g outline, faded by distance
// as the walls fade them. The tents' depth went into the pass that drew them ('drawDepth').
uniform highp sampler2D uInk;
uniform float uInkStr;
uniform vec4 uInkFade;
uniform vec3 uInkCol;
uniform vec2 uViewport;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float smoothGrain(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
// gl/toon.js's toonBands: n even steps, each edge about a pixel wide. Only behind the uToon branch.
${TOON_GLSL}
const float TOON_SHADE = 0.7;
void main() {
  if (vAlpha <= 0.002) discard;
  // Flat normal off the surface itself, turned toward the eye: a sheet is seen from both sides.
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  if (dot(n, uEye - vW) < 0.0) n = -n;
  vec2 uv = vUV;
  vec3 base = vMat > 0.5 ? vColB : vColA;
  bool f0 = vFace < 0.5;
  if (f0 && vPatch.z > vPatch.x && uv.x > vPatch.x && uv.x < vPatch.z && uv.y > vPatch.y && uv.y < vPatch.w) base = vColB;
  // Weathering: a bleached head, dirt rising from the foot to a ragged line, and the sheet itself, worn in patches,
  // creased where it was folded, stitched together out of widths, with a tide mark or two. ⚠ Smooth noise, never a hash a
  // cell: that was a mosaic of hand-sized squares from the tent's own porch.
  float upx = max(length(dFdx(uv)), length(dFdy(uv)));   // here, in uniform flow: what's finer than a pixel is left out
  if (vWeather > 0.0) {
    vec2 sd = vec2(vSeed * 1.37, vSeed * 0.71 + vFace * 5.3);
    float wear = smoothGrain(uv * vec2(4.0, 3.0) + sd), mott = smoothGrain(uv * vec2(17.0, 13.0) + sd), fine = 1.0 - smoothstep(0.004, 0.012, upx);
    float m = 1.0 + (wear - 0.5) * 0.24 + (mott - 0.5) * 0.12;
    float r1 = 1.0 - abs(2.0 * smoothGrain(uv * vec2(5.0, 3.6) + sd * 1.9) - 1.0), r2 = 1.0 - abs(2.0 * smoothGrain(uv * vec2(9.0, 4.0) - sd) - 1.0);
    m *= 1.0 - 0.10 * smoothstep(0.93, 1.0, r1) + 0.05 * smoothstep(0.80, 0.90, r1) * (1.0 - smoothstep(0.90, 0.94, r1));   // a crease, and the light on its near side
    m *= 1.0 - 0.07 * smoothstep(0.92, 1.0, r2);
    float su = abs(fract(uv.x * 4.0 + 0.5) - 0.5) / 4.0, sw = max(0.0035, upx);   // the seams between widths, and their stitches
    m *= 1.0 - 0.24 * (1.0 - smoothstep(sw * 0.6, sw * 1.6, su));
    m *= 1.0 - 0.30 * fine * step(0.5, fract(uv.y * 60.0)) * (1.0 - smoothstep(0.0015, 0.0030, abs(su - 0.0075)));
    m *= 1.0 + 0.09 * fine * (hash(floor(uv * vec2(420.0, 300.0))) - 0.5) + 0.05 * fine * sin(uv.x * 900.0) * sin(uv.y * 700.0);
    float tide = smoothGrain(uv * vec2(3.1, 2.3) - sd * 2.3);
    m *= 1.0 - 0.13 * smoothstep(0.66, 0.69, tide) - 0.10 * smoothstep(0.62, 0.665, tide) * (1.0 - smoothstep(0.665, 0.70, tide));
    m *= 1.0 + 0.07 * (1.0 - uv.y);
    float edge = 0.56 + 0.13 * sin(uv.x * 8.2 + vSeed) + 0.07 * sin(uv.x * 19.1 + vSeed * 1.7) + (mott - 0.5) * 0.22;
    float dirt = clamp((uv.y - edge) / (1.0 - edge), 0.0, 1.0);
    dirt = clamp(dirt * (0.7 + 0.6 * wear), 0.0, 1.0);
    m *= 1.0 - 0.46 * dirt;
    base = mix(base, base * m * vec3(1.0 + 0.04 * dirt, 1.0, 1.0 - 0.12 * dirt), vWeather);
  }
  // Paint out of the atlas: a cell placed on face 0, or the whole face when the width is negative.
  // The height in v comes with the record (upload), worked out from the face's real size, so a
  // slogan keeps its letters' shape on a long tunnel and a short lean-to alike.
  // ⚠ THE GRADIENTS ARE TAKEN HERE, BEFORE THE BRANCH. The atlas is mipmapped (or it shimmers at a
  // cab's range), and an implicit LOD inside a per-fragment branch is undefined.
  vec2 q = vTag.w < 0.0 ? uv : (uv - vTag.yz) / vec2(vTag.w, max(vTagH, 1e-3));
  vec2 qx = dFdx(q) / uTagGrid, qy = dFdy(q) / uTagGrid;
  if (vTag.x >= 0.0 && (f0 || vTag.w < 0.0)) {
    if (q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0) {
      float cell = vTag.x;
      vec2 cxy = vec2(mod(cell, uTagGrid.x), floor(cell / uTagGrid.x));
      // Premultiplied (atlasFrom), so filtering the paint's edge against the clear round it gives
      // a thinner coat of the same colour, not the dark fringe a straight-alpha filter makes.
      vec4 t = textureGrad(uTagT, (cxy + q) / uTagGrid, qx, qy);
      vec3 ink = t.rgb / max(t.a, 1e-3);
      // Paint soaks into cloth: it takes the weave's grain and never reads brighter than a dye.
      base = mix(base, ink * (0.82 + 0.18 * smoothGrain(uv * 40.0)), t.a * 0.92);
    }
  }
  // The walls' light: the key's lit side, the sky on top, the shadow pooling toward the foot.
  float up = max(n.z, 0.0);
  float litC = clamp(0.5 + dot(n.xy, uKeyDir) * 0.5, 0.0, 1.0);
  float lit = litC * (1.0 - up) + 0.86 * up;
  // The cel look: the key in flat steps, and the foot's shadow ramp held at one tone per face (the
  // middle on a wall, the top on a roof), as context.js does the walls'.
  float ramp = clamp(uv.y, 0.0, 1.0);
  if (uToon > 0.0) {
    lit = mix(lit, toonBands(lit, uToonBands), uToon);
    ramp = mix(ramp, 0.5 * (1.0 - abs(n.z)), uToon);
  }
  vec3 surf = base * (0.50 + 0.48 * lit);
  vec3 topCol = mix(uSky, uKey, lit);
  // Half the walls' top wash: a tarp is matt and dark, and the full wash lifted it past the old flat fill.
  float aTop = uStr * (0.03 + 0.07 * lit);
  float aBot = uStr * (0.30 + 0.22 * (1.0 - lit));
  vec3 shaded = mix(mix(surf, topCol, aTop), mix(surf, uShadow, aBot), ramp);
  // And the cel look's shade side: a face turned from the key is a whole step darker.
  if (uToon > 0.0) shaded *= mix(1.0, mix(TOON_SHADE, 1.0, lit), uToon);
  // Firelight is coloured by the cloth it lands on, the way a lamp's is.
  vec3 c = shaded * vLum + vWarm * (0.35 + 0.65 * base / max(0.2, max(base.r, max(base.g, base.b)))) * (0.5 + 0.5 * lit);
  // The city's lamps as well as the camp's fires: wrapped and two-sided, as decals.js lights a tarp,
  // because a lamp on the far side of a sheet still shows through it.
  vec3 dye = 0.35 + 0.65 * base / max(0.2, max(base.r, max(base.g, base.b)));
  if (uLGOn == 1) {
    // Every light whose reach covers this cell (gl/lightgrid.js, the wall's grid), not the twelve.
    uvec2 hc = lgCell(vW.xy);
    for (uint k = 0u; k < hc.y; k++) {
      int li = lgAt(hc.x + k);
      vec3 P = lgP(li).xyz, LC = lgX(li).rgb;
      float LR = lgX(li).w;
      vec3 d = P - vW;
      float dist = length(d);
      float att = clamp(1.0 - dist / max(0.001, LR), 0.0, 1.0);
      if (att <= 0.0) continue;
      float diff = (abs(dot(n, d / max(0.001, dist))) + 0.5) / 1.5;
      c += LC * dye * (att * att * diff);
    }
  } else {
    for (int i = 0; i < 12; i++) {
      if (i >= uWLN) break;
      vec3 d = uWLP[i] - vW;
      float dist = length(d);
      float att = clamp(1.0 - dist / max(0.001, uWLR[i]), 0.0, 1.0);
      if (att <= 0.0) continue;
      float diff = (abs(dot(n, d / max(0.001, dist))) + 0.5) / 1.5;
      c += uWLC[i] * dye * (att * att * diff);
    }
  }
  // The ink, after the lights and before the fog, where the walls take it.
  if (uInkStr > 0.0) {
    vec2 e = textureLod(uInk, gl_FragCoord.xy / uViewport, 0.0).rg;
    e = (e.x >= 0.0 && e.x <= 1.0 && e.y >= 0.0 && e.y <= 1.0) ? e : vec2(0.0);
    float ink = max(e.x * (1.0 - smoothstep(uInkFade.x, uInkFade.y, vDepth)),
                    e.y * (1.0 - smoothstep(uInkFade.z, uInkFade.w, vDepth))) * uInkStr;
    c = mix(c, uInkCol, ink);
  }
  // Cloth is paint, not light: over 1 the bloom takes it for an emitter (as in actors.js).
  c /= max(1.0, max(c.r, max(c.g, c.b)));
  c = mix(c, uFog, vFog);
  outColor = vec4(c * vAlpha, vAlpha);
}`, 'outColor');


export function createClothLayer(gl) {
  const CAP = handCaptureId('cloth', gl), PACKER = gl.__packer === true;
  const prog = layerProgram(gl, VERT, FRAG, 'cloth');
  const A = (n) => gl.getAttribLocation(prog, n);
  const U = (n) => gl.getUniformLocation(prog, n);
  let lgLoc = null;
  const loc = {
    uv: A('aUV'), face: A('aFace'), mat: A('aMat'),
    pos: A('iPos'), dim: A('iDim'), anim: A('iAnim'), colA: A('iColA'), colB: A('iColB'), warm: A('iWarm'),
    patch: A('iPatch'), tag: A('iTag'), weather: A('iWeather'), tagH: A('iTagH'),
    posT: U('uPosT'), w: U('uW'), bands: U('uBands'), frames: U('uFrames'), viewProj: U('uViewProj'),
    fog: U('uFog'), fogNear: U('uFogNear'), fogFar: U('uFogFar'), fogAmt: U('uFogAmt'),
    wlN: U('uWLN'), wlP: U('uWLP'), wlC: U('uWLC'), wlR: U('uWLR'),
    eye: U('uEye'), keyDir: U('uKeyDir'), key: U('uKey'), sky: U('uSky'), shadow: U('uShadow'), str: U('uStr'),
    tagT: U('uTagT'), tagGrid: U('uTagGrid'), toon: U('uToon'), toonBands: U('uToonBands'),
    ink: U('uInk'), inkStr: U('uInkStr'), inkFade: U('uInkFade'), inkCol: U('uInkCol'), viewport: U('uViewport'),
  };
  const INST = [loc.pos, loc.dim, loc.anim, loc.colA, loc.colB, loc.warm, loc.patch, loc.tag, loc.weather, loc.tagH];

  // One mesh per kind, made the first time that kind is drawn.
  const meshes = {};
  function meshFor(kind) {
    if (meshes[kind]) return meshes[kind];
    const bk = clothBake(kind);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vb = (data, l, n) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, n * 4, 0); }
    };
    vb(bk.uv, loc.uv, 2); vb(bk.face, loc.face, 1); vb(bk.mat, loc.mat, 1);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, bk.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const at = (l, n, off) => [l, n, off * 4];
    const stream = makeVertexStream(gl, vao, STRIDE, [
      at(loc.pos, 4, 0), at(loc.dim, 4, 4), at(loc.anim, 4, 8), at(loc.colA, 3, 12), at(loc.colB, 3, 15),
      at(loc.warm, 3, 18), at(loc.patch, 4, 21), at(loc.tag, 4, 25), at(loc.weather, 1, 29), at(loc.tagH, 1, 30),
    ], STRIDE * 64);
    gl.bindVertexArray(vao);
    for (const l of INST) if (l >= 0) gl.vertexAttribDivisor(l, 1);
    gl.bindVertexArray(null);
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + POS_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, bk.W, bk.H, 0, gl.RGBA, gl.HALF_FLOAT, bk.pos);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    meshes[kind] = { vao, stream, count: bk.idx.length, posT: t, bk, f0: face0Steps(bk), data: new Float32Array(STRIDE * 16), n: 0 };
    return meshes[kind];
  }

  // Face 0's grid lines in the unit shape, as steps: one line per row of the grid (along u) and one
  // per column (along v). A record's own scale turns them into the face's real width and height,
  // which is what the paint needs to keep its shape: the faces run from a squat lean-to roof to a
  // tunnel side three times as long as it is tall, and one fixed ratio stretched a slogan on all of them.
  function face0Steps(bk) {
    const rows = new Map(), cols = new Map();
    const add = (m, k, t, p) => { if (!m.has(k)) m.set(k, []); m.get(k).push([t, p]); };
    for (let i = 0; i < bk.nv; i++) {
      if (bk.face[i] !== 0) continue;
      const u = bk.uv[i * 2], v = bk.uv[i * 2 + 1], p = [bk.rest[i * 3], bk.rest[i * 3 + 1], bk.rest[i * 3 + 2]];
      add(rows, v, u, p); add(cols, u, v, p);
    }
    const steps = (m) => {
      const d = [];
      for (const pts of m.values()) {
        pts.sort((a, b) => a[0] - b[0]);
        for (let k = 1; k < pts.length; k++) d.push(pts[k][1].map((c, j) => c - pts[k - 1][1][j]));
      }
      return { d, n: Math.max(1, m.size) };
    };
    return { u: steps(rows), v: steps(cols) };
  }
  // The mean length of those lines under a record's scale.
  // (Math.sqrt, not Math.hypot: hypot boxes its arguments, and this runs for every slogan every frame. It was the
// biggest allocator off a balcony over the camp, 2026-12-05.)
  const lineLen = (L, sx, sy, sz) => { let s = 0; for (const d of L.d) { const a = d[0] * sx, b = d[1] * sy, c = d[2] * sz; s += Math.sqrt(a * a + b * b + c * c); } return s / L.n; };

  // The paint atlas: a canvas windshield.js bakes once, re-uploaded only when its `ver` changes.
  // ⚠ PREMULTIPLIED, AND MIPMAPPED TO LEVEL 4. Straight alpha filtered the clear round each letter
  // as black, which outlined every slogan in a dark fringe; the shader divides it back out. Without
  // mips a 2048-wide atlas squeezed onto a tent at range shimmered. Past level 4 (512 px cells) a
  // texel spans two cells and the next slogan bleeds in.
  let tagTex = null, tagVer = -1, tagGrid = [1, 1], tagAspect = 2;
  function atlasFrom(a) {
    if (!a || !a.canvas || a.ver === tagVer) return;
    if (!tagTex) tagTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + TAG_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, tagTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, a.canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    tagVer = a.ver; tagGrid = [a.cols, a.rows];
    tagAspect = (a.canvas.width / a.cols) / (a.canvas.height / a.rows) || 2;
  }

  let n = 0;
  let light = null;

  /**
   * Take this frame's records. Each is { kind, x, y, z, hd, sx, sy, sz, wind, ph, seed, a, lum,
   * colA, colB (0..255 rgb), warm (0..1 rgb), patch [u0,v0,u1,v1] | null, tag { cell, u, v, size } |
   * null, weather, light, atlas }. `light` (the frame's key, sky and shadow) and `atlas` are read off
   * whichever record carries them.
   */
  function upload(recs) {
    if (CAP) handCapture(CAP, 'upload', arguments);
    n = 0;
    for (const k in meshes) meshes[k].n = 0;
    if (!recs || !recs.length) return 0;
    // the frame's atlas is sent once, after the meshes (the last record's to carry one: it's one atlas a frame), so
    // the drawing half (`take`) builds the meshes and then plays the atlas in the order a straight upload sent them
    let atlas = null;
    for (const r of recs) { if (CLOTH_KINDS.includes(r.kind)) meshFor(r.kind).n++; if (r.light) light = r.light; if (r.atlas) atlas = r.atlas; }
    if (atlas) { if (PACKER) gl.__packRec(1); try { atlasFrom(atlas); } finally { if (PACKER) gl.__packRec(0); } }
    for (const k in meshes) {
      const M = meshes[k];
      if (M.data.length < M.n * STRIDE) M.data = new Float32Array(Math.max(M.n * STRIDE, M.data.length * 2));
      M.n = 0;
    }
    for (const r of recs) {
      const M = meshes[r.kind];
      if (!M) continue;
      const d = M.data, o = M.n * STRIDE;
      d[o] = r.x; d[o + 1] = r.y; d[o + 2] = r.z || 0; d[o + 3] = r.hd || 0;
      d[o + 4] = r.sx ?? 1; d[o + 5] = r.sy ?? 1; d[o + 6] = r.sz ?? 1; d[o + 7] = r.wind || 0;
      d[o + 8] = r.ph || 0; d[o + 9] = r.seed || 0; d[o + 10] = r.a == null ? 1 : r.a; d[o + 11] = r.lum == null ? 1 : r.lum;
      const A = r.colA || [128, 128, 128], Bc = r.colB || A, Wm = r.warm || [0, 0, 0];
      d[o + 12] = A[0] / 255; d[o + 13] = A[1] / 255; d[o + 14] = A[2] / 255;
      d[o + 15] = Bc[0] / 255; d[o + 16] = Bc[1] / 255; d[o + 17] = Bc[2] / 255;
      d[o + 18] = Wm[0]; d[o + 19] = Wm[1]; d[o + 20] = Wm[2];
      const P = r.patch || [0, 0, 0, 0];
      d[o + 21] = P[0]; d[o + 22] = P[1]; d[o + 23] = P[2]; d[o + 24] = P[3];
      const T = r.tag;
      let tu = T ? T.u || 0 : 0, tv = T ? T.v || 0 : 0, tw = T ? T.size : 0, th = tw * 0.5;
      if (T && tw > 0) {
        // The width is the record's; the height is what keeps the cell's aspect on this face at this
        // scale. Shrunk to fit, then slid back inside a margin, so no slogan runs off a seam.
        const sx = r.sx ?? 1, sy = r.sy ?? 1, sz = r.sz ?? 1;
        const Lu = lineLen(M.f0.u, sx, sy, sz), Lv = lineLen(M.f0.v, sx, sy, sz);
        th = Lv > 1e-6 ? tw * Lu / (Lv * tagAspect) : tw * 0.5;
        const fit = Math.min(1, 0.9 / tw, 0.8 / th);
        tw *= fit; th *= fit;
        tu = Math.min(Math.max(tu, 0.05), 0.95 - tw);
        tv = Math.min(Math.max(tv, 0.06), 0.9 - th);
      }
      d[o + 25] = T && tagTex ? T.cell : -1; d[o + 26] = tu; d[o + 27] = tv; d[o + 28] = tw;
      d[o + 29] = r.weather || 0;
      d[o + 30] = th;
      M.n++; n++;
    }
    for (const k in meshes) { const M = meshes[k]; if (M.n) M.stream.write(M.data, M.n * STRIDE); }
    return n;
  }

  const wlP = new Float32Array(36), wlC = new Float32Array(36), wlR = new Float32Array(12);
  function draw(cam, cssH, opts = {}) {
    if (CAP) handCapture(CAP, 'draw', arguments);
    if (!n) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(loc.viewProj, false, opts.vp || viewProjMatrix(cam, cssH, opts.near, opts.far));
    const f = opts.fog;
    gl.uniform3f(loc.fog, f ? f.col[0] : 0, f ? f.col[1] : 0, f ? f.col[2] : 0);
    gl.uniform1f(loc.fogNear, f ? f.near : 1e9);
    gl.uniform1f(loc.fogFar, f ? f.far : 1e9 + 1);
    gl.uniform1f(loc.fogAmt, f ? f.amt : 0);
    gl.uniform3f(loc.eye, (cam.ex || 0) + (cam.ox || 0), (cam.ey || 0) + (cam.oy || 0), cam.EH || 0);
    const L = light || { sx: -0.707, sy: -0.707, key: [255, 244, 224], sky: [180, 200, 230], shadow: [60, 64, 80], str: 1 };
    gl.uniform2f(loc.keyDir, L.sx, L.sy);
    gl.uniform3f(loc.key, L.key[0] / 255, L.key[1] / 255, L.key[2] / 255);
    gl.uniform3f(loc.sky, L.sky[0] / 255, L.sky[1] / 255, L.sky[2] / 255);
    gl.uniform3f(loc.shadow, L.shadow[0] / 255, L.shadow[1] / 255, L.shadow[2] / 255);
    gl.uniform1f(loc.str, L.str ?? 1);
    // Set on every draw: the mirror prepass draws cloth with no list.
    const WL = opts.lights || [], nW = Math.min(12, WL.length);
    for (let i = 0; i < nW; i++) { const Q = WL[i]; wlP.set(Q.p, i * 3); wlC.set(Q.rgb, i * 3); wlR[i] = Q.rw == null ? Q.r : Q.rw; }
    gl.uniform1i(loc.wlN, nW);
    if (nW) { gl.uniform3fv(loc.wlP, wlP); gl.uniform3fv(loc.wlC, wlC); gl.uniform1fv(loc.wlR, wlR); }
    // The wall's light grid (RENDER_TUNE.glCluster), bound through opts.lightGrid from context.js.
    // Bound on every draw, grid or not: the samplers need units of their own either way.
    if (!lgLoc) { lgLoc = {}; for (const n of LIGHTGRID_UNIFORMS) lgLoc[n] = U(n); }
    if (opts.lightGrid) opts.lightGrid(lgLoc, 8); else bindNoLightGrid(gl, lgLoc, 8);
    gl.uniform1i(loc.posT, POS_UNIT);
    gl.uniform1i(loc.tagT, TAG_UNIT);
    gl.uniform2f(loc.tagGrid, tagGrid[0], tagGrid[1]);
    // The cel look, as the walls take it (world.js hands the same two numbers to both).
    gl.uniform1f(loc.toon, opts.toon > 0 ? Math.min(1, opts.toon) : 0);
    gl.uniform1f(loc.toonBands, opts.toonBands > 0 ? opts.toonBands : 3);
    gl.uniform1f(loc.bands, CLOTH_BANDS.length);
    gl.uniform1f(loc.frames, CLOTH_FRAMES);
    // The ink, bound on every draw to the lines or to nothing (context.js's rule for its unit 7).
    const K = opts.ink;
    gl.uniform1f(loc.inkStr, K && K.tex ? K.str : 0);
    gl.activeTexture(gl.TEXTURE0 + INK_UNIT); gl.bindTexture(gl.TEXTURE_2D, K ? K.tex : null); gl.uniform1i(loc.ink, INK_UNIT);
    if (K) { gl.uniform4f(loc.inkFade, K.fade[0], K.fade[1], K.fade[2], K.fade[3]); gl.uniform3f(loc.inkCol, K.col[0], K.col[1], K.col[2]); gl.uniform2f(loc.viewport, K.W, K.H); }
    gl.activeTexture(gl.TEXTURE0 + TAG_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, tagTex);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    if (opts.depthOnly) { gl.disable(gl.BLEND); gl.colorMask(false, false, false, false); }
    else { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
    let tris = 0;
    for (const k in meshes) {
      const M = meshes[k];
      if (!M.n) continue;
      gl.uniform1i(loc.w, M.bk.W);
      gl.activeTexture(gl.TEXTURE0 + POS_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, M.posT);
      gl.bindVertexArray(M.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, M.count, gl.UNSIGNED_SHORT, 0, M.n);
      tris += (M.count / 3) * M.n;
    }
    gl.bindVertexArray(null);
    if (opts.depthOnly) gl.colorMask(true, true, true, true);
    gl.activeTexture(gl.TEXTURE0 + INK_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + POS_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + TAG_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    return tris;
  }

  // The tents into the ink lines' depth prepass (gl/ssao.js), with that pass's own matrix.
  const drawDepth = (vp, cam) => draw(cam, 0, { vp, depthOnly: true });

  // The hand-over (glass-120.md phase 5 step 5): a mesh is built from its kind alone, so the drawing half builds its
  // own (in the build's order) and is handed each kind's instances, the frame's light and the tag atlas's texture work.
  const hand = () => ({ n, light, kinds: Object.keys(meshes).map((k) => [k, meshes[k].n, meshes[k].stream.drain()]),
    tx: PACKER ? gl.__texDrain() : null, tag: [tagVer, tagGrid, tagAspect, tagTex ? tagTex.id : null] });
  function take(h) {
    for (const [k] of h.kinds) meshFor(k);
    playTex(gl, h.tx);
    for (const [k, cnt, ops] of h.kinds) { const M = meshes[k]; M.stream.play(ops); M.n = cnt; }
    n = h.n; light = h.light;
    [tagVer, tagGrid, tagAspect] = h.tag;
    if (h.tag[3] != null) tagTex = texOf(gl, h.tag[3]);
  }
  return { upload, draw, drawDepth, hand, take, get instances() { return n; } };
}

declareProgram(VERT, FRAG);
