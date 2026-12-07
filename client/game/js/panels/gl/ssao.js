// THE OCCLUSION THE OTHER TWO TERMS CANNOT SEE.
// 'uAo' is a height term and 'vBakedAo' is baked against the model's own volume (recessed doors,
// sills, setbacks); neither sees past its own building. A gap between two buildings, a canopy over
// a neighbour, an alley: the depth buffer already holds the neighbours, so a screen-space pass gets
// them free (a baked pass would have to sample every building in the window, breaking its memo).
// ⚠ IT NEEDS A DEPTH TEXTURE THE MAIN PASS CAN'T GIVE: GLASS 2 draws to the default framebuffer,
// whose depth can't be sampled. A depth-only PREPASS of the resident buffer, as the sun's shadow
// pass does, measures at 0 ms.
// ⚠ NO MATRIX INVERSE (hence no invert4 in camera.js). From 'projMatrix':
//     clip.x = fxn·v.x        clip.y = fyn·v.y + cy0·v.z        clip.z = A·v.z + B        clip.w = v.z
// so 'clip.w' is camera-forward distance and w = B / (ndcZ − A). Five scalars read off the same
// function the parity gate holds still, so nothing can drift from the vertices' matrix.
// ⚠ VIEW SPACE IS METRIC ('viewMatrix' has no scale), so the radius is in TILES.
// ⚠ EVERY EXIT RETURNS null. An incomplete framebuffer, unallocated texture or unlinked program
// leaves the shader sampling undefined, which is a BLACK CITY; the caller then runs strength 0,
// a multiply by exactly 1.0.

// How many taps the hemisphere is sampled with. Twelve is where the noise stops being structured
// enough for the blur to leave streaks, and it is a per-fragment loop bound so it is stamped into
// the source the way MAX_LIGHTS is rather than being a uniform.
export const SSAO_TAPS = 12;

// The kernel, generated once and shared by every view. ⚠ FIXED, NOT RANDOM PER RUN: an unseeded
// kernel makes two runs of the same bench disagree, and every measurement in this renderer is a
// before/after on one scene. The per-pixel rotation below is what turns twelve fixed directions
// into something the blur can average; the kernel itself must not move.
function buildKernel(n) {
  const out = new Float32Array(n * 3);
  // A deterministic low-discrepancy-ish spread rather than Math.random, for the reason above.
  for (let i = 0; i < n; i++) {
    const a = i * 2.399963229728653;              // the golden angle, in radians
    const z = (i + 0.5) / n;                      // 0..1 up the hemisphere
    const r = Math.sqrt(1 - z * z);
    // ⚠ THE LENGTH IS SCALED SO SAMPLES CLUSTER NEAR THE ORIGIN. A uniform hemisphere puts most of
    // its points near the rim, where they answer "is there something a whole radius away" — which
    // is a question about the scene rather than about this corner, and it reads as a grey wash over
    // everything instead of a darkening in the crease.
    const L = 0.35 + 0.65 * ((i + 1) / n) * ((i + 1) / n);
    out[i * 3] = Math.cos(a) * r * L;
    out[i * 3 + 1] = Math.sin(a) * r * L;
    out[i * 3 + 2] = z * L;
  }
  return out;
}
const KERNEL = buildKernel(SSAO_TAPS);

// ── THE RECONSTRUCTION, IN JS, SO SOMETHING CAN CHECK IT ──────────────────────────────────────
//
// The two lines below are the whole of what this pass depends on being right, and they live inside
// a fragment shader where nothing without a GPU can reach them. A wrong constant here does not
// throw and does not draw nothing: it draws occlusion in the wrong places, which looks like the
// radius being badly tuned. So this is the same arithmetic as a plain function, and
// `npm run gl:ssao` round-trips it against camera.js's own `projMatrix` — the matrix the vertices
// actually go through — so a change to the projection fails a gate instead of quietly moving the
// occlusion off the geometry.
//
// ⚠ THIS IS A TRANSCRIPTION PAIR AND THE TWO MUST BE EDITED TOGETHER. The GLSL below is the copy
// that runs; this is the copy that is tested. Nothing enforces that they say the same thing, which
// is exactly the same deliberate duplication as the tangent frame shared by `faceEdges` and the
// mass shader, and it is flagged here for the same reason.
export const RECONSTRUCT = {
  // A depth-buffer sample back to the camera-forward distance, in tiles.
  dist(dz, A, B) {
    if (dz >= 0.999999) return Infinity;
    const den = dz * 2 - 1 - A;
    return den < -1e-6 ? B / den : Infinity;
  },
  // And a pixel plus that distance back to the view-space point behind it.
  view(ndcX, ndcY, w, fxn, fyn, cy0) {
    return [ndcX * w / fxn, (ndcY - cy0) * w / fyn, w];
  },
};

const DEPTH_VERT = `#version 300 es
in vec3 aPos;
uniform mat4 uViewProj;
void main() { gl_Position = uViewProj * vec4(aPos, 1.0); }`;

const DEPTH_FRAG = `#version 300 es
precision mediump float;
void main() { }`;

// One screen-filling triangle from gl_VertexID, so the pass owns no vertex buffer at all.
const FULL_VERT = `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const AO_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUV;
uniform sampler2D uDepth;
uniform vec3 uKernel[SSAO_TAPS];
// The five projection constants — see the header. fxn, fyn, cy0 place a point on the screen; A and
// B are the depth mapping, and they are what makes a depth sample a distance in tiles.
// ⚠ ONE PER LINE, NEVER 'uniform float uFxn, uFyn, ...'. The GLSL name gate reads declarations with
// a regex and takes the FIRST name off a multi-declarator, so four of these five would be invisible
// to it — the same miss imports:smoke records for a multi-declarator export. The gate caught this
// one, which is the argument for spelling them out rather than for loosening the gate.
uniform float uFxn;
uniform float uFyn;
uniform float uCy0;
uniform float uA;
uniform float uB;
uniform float uRadius;    // in tiles, because view space here is metric
uniform float uBias;      // how far a sample must be in front before it counts, in tiles
// And how much further for each unit the depth changes across one pixel here. 0, the default, for
// the city; the ballpark's long flat field at a grazing angle needs it, because there one pixel
// spans feet of ground and a sample just above the grass reads the texel beside it as in front.
uniform float uSlopeBias;
uniform vec2 uTexel;
out vec4 outColor;
${BLUE_NOISE_GLSL}
// A depth sample, as the camera-forward distance in tiles. Returns a huge number for the far plane
// so the sky never occludes anything.
float distAt(vec2 uv) {
  float dz = texture(uDepth, uv).r;
  if (dz >= 0.999999) return 1e6;
  float ndc = dz * 2.0 - 1.0;
  float den = ndc - uA;
  // ⚠ A COMPARISON, NOT A CLAMP. den is zero exactly at the far plane and the divide is an
  // infinity, which propagates into every term downstream; the same argument as the shadow's NaN
  // guard, where one bad value painted 10% of the city black.
  return den < -1e-6 ? uB / den : 1e6;
}

// The view-space point behind a pixel. See the header for the three lines this inverts.
vec3 viewAt(vec2 uv, float w) {
  vec2 ndc = uv * 2.0 - 1.0;
  return vec3(ndc.x * w / uFxn, (ndc.y - uCy0) * w / uFyn, w);
}

void main() {
  float w = distAt(vUV);
  // Sky, or beyond the far plane. Nothing to occlude, and writing 1.0 is what makes the blur below
  // average toward "open" at the silhouette instead of dragging a dark rim off the building.
  if (w > 9e5) { outColor = vec4(1.0); return; }
  vec3 P = viewAt(vUV, w);

  // ⚠ THE NORMAL COMES FROM THE DEPTH BUFFER'S OWN DERIVATIVES, NOT FROM A G-BUFFER. Writing normals
  // would mean a second attachment, a float format to hold them and a fallback for the devices that
  // cannot render to one. The cross product of the screen-space derivatives of the reconstructed
  // position is the same normal to within a pixel, and it costs two subtractions.
  vec3 N = normalize(cross(dFdx(P), dFdy(P)));
  // The eye is at the origin of view space, so a normal facing away from it is facing the wrong
  // way — which happens on the far side of a silhouette where the derivative straddles an edge.
  if (dot(N, P) > 0.0) N = -N;

  // A per-pixel rotation of the kernel, so twelve fixed directions do not print twelve fixed bands
  // across every wall. The blur afterwards is what turns this back into a smooth term.
  // RENDER_TUNE.glBlueNoise: the shared blue noise, whose even grain the 4x4 blur takes out more cleanly.
  float h = uBlueOn > 0.5 ? blueNoise(gl_FragCoord.xy) : fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float ca = cos(h * 6.2831853), sa = sin(h * 6.2831853);

  // An orthonormal frame about N. ⚠ The seed axis must not be parallel to N, or the cross product
  // is zero and every sample direction collapses onto the normal — a model-wide uniform grey, which
  // reads as a strength setting rather than as a bug. Same trap as the baked bake's frame.
  vec3 up = abs(N.z) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
  vec3 T = normalize(cross(up, N));
  vec3 B2 = cross(N, T);

  float bias = uBias + uSlopeBias * max(abs(dFdx(P.z)), abs(dFdy(P.z)));
  float occ = 0.0;
  for (int i = 0; i < SSAO_TAPS; i++) {
    vec3 k = uKernel[i];
    vec2 kr = vec2(k.x * ca - k.y * sa, k.x * sa + k.y * ca);
    vec3 q = P + (T * kr.x + B2 * kr.y + N * k.z) * uRadius;
    if (q.z < 0.05) continue;                     // behind the eye; nothing to project to
    // Project the sample back to the screen with the same three lines the vertex shader uses.
    vec2 sUV = vec2(uFxn * q.x / q.z, uFyn * q.y / q.z + uCy0) * 0.5 + 0.5;
    if (sUV.x < 0.0 || sUV.x > 1.0 || sUV.y < 0.0 || sUV.y > 1.0) continue;
    float sceneW = distAt(sUV);
    // Occluded when the scene at that pixel is NEARER than the sample point we placed there.
    if (sceneW < q.z - bias) {
      // ⚠ AND RANGE-CHECKED, WHICH IS WHAT STOPS THE HALO. Without this, a tower a hundred tiles
      // behind a lamp post counts as occluding it, and every silhouette in the city wears a dark
      // outline against whatever is far away behind it — the single most recognisable way a
      // screen-space pass announces itself.
      occ += smoothstep(0.0, 1.0, uRadius / max(1e-4, abs(P.z - sceneW)));
    }
  }
  outColor = vec4(1.0 - occ / float(SSAO_TAPS));
}`;

// ── THE INK LINES OF THE CEL LOOK, FROM THE SAME DEPTH ──────────────────────────────────────
//
// RENDER_TUNE.glInk. The outline is Saito and Takahashi's (1990): profile and crease lines from the
// depth buffer's differences, so no normal buffer is needed, for the reason the occlusion above
// reconstructs its normal. Each side of a pixel gives a one-sided slope of the surface, turned into
// the angle that surface makes in the plane through the eye and the screen row (or column). A plane
// has the same angle on both sides at any tilt, so a grazing wall draws nothing; a crease is the
// angle between the two sides; a silhouette is a near-90° fold against whatever is behind it.
//
// ⚠ THE FAR SIDE OF A STEP IS LEFT TO THE NEAR SIDE. Both pixels of a depth step see the fold, so
// without this every building over a farther one wore a two-pixel line and every one over the sky
// a one-pixel line. A pixel with a neighbour across a step in front of it draws nothing.
// ⚠ A STEP IS A SIDE STEEPER THAN uSteep, OR ONE WHOSE SLOPE IS ALL IN THE FIRST TAP, never a fixed
// fraction of the depth. A curtain wall's mullions stand a few hundredths of a tile proud, 0.2% of
// the distance at ten tiles: over one tap that reads as a 45° slope and over THIN_REACH taps as
// almost nothing, where a real slope reads the same over both. A 4% test let both sides of every
// mullion draw, and the glass towers came out cross-hatched black.
// ⚠ AND A FEATURE A FEW TAPS ACROSS GETS NONE: one that stands in front of what's THIN_REACH taps
// out on both sides of an axis. A mullion or a pole is already a line on screen.
// ⚠ TWO KINDS OF LINE, IN TWO CHANNELS, AT TWO WIDTHS. g is an outline: the near side of a step
// bigger than OUTLINE_JUMP of the distance (a building against the sky, the street or a farther
// building), at the full uStep. r is detail (a crease, a sill, a rail) at half the width. The mass
// shader keeps outlines out to glInkFar and lets detail go much sooner. With one width for both, a
// balcony rail four pixels tall took a two-pixel line on each edge and a curtain wall of them read
// as a black grille.
// ⚠ ONLY THE MASS IS IN THIS DEPTH, so the ground reads as the far plane and a building's foot gets
// its line against the street. Vehicles, people and the ground itself get none.
const INK_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUV;
uniform sampler2D uDepth;
uniform float uFxn;
uniform float uFyn;
uniform float uCy0;
uniform float uA;
uniform float uB;
uniform vec2 uTexel;      // one depth texel
uniform float uStep;      // how far out an outline's taps sit, in texels; the line is about this wide
uniform float uCrease;    // the fold, in radians, where a line starts
uniform float uSteep;     // the tan of the angle off the screen plane past which a side is a step
out vec4 outColor;
// How far out, in taps, the second ring looks: for a step's slope fading, and for a thin feature.
const float THIN_REACH = 2.5;
// The step, as a fraction of the distance, that makes a line an outline rather than detail.
const float OUTLINE_JUMP = 0.03;
// How far a thin feature stands in front of what's around it, as a slope over THIN_REACH taps.
const float THIN_PROUD = 0.5;

float distAt(vec2 uv) {
  float dz = texture(uDepth, uv).r;
  if (dz >= 0.999999) return 1e6;
  float den = dz * 2.0 - 1.0 - uA;
  return den < -1e-6 ? uB / den : 1e6;
}

// The fold between the two sides of this pixel along one axis. 'rl' and 'rr' are dw/du over w on
// the left and the right, in the direction u grows, and 'u' is this pixel's ray offset (x/z or y/z).
// (1 + u·r, r) is the direction of the surface's trace in that plane, so atan of it is the trace's
// angle, with no divide by zero.
float fold(float rl, float rr, float u) {
  float d = abs(atan(rr, 1.0 + u * rr) - atan(rl, 1.0 + u * rl));
  return min(d, 6.2831853 - d);
}

// The line at this pixel with its taps 'st' texels apart. 'w' is this pixel's distance and 'u' its
// ray offsets (x/z, y/z). Returns the line, and how far behind this pixel its furthest tap is as a
// fraction of w (what decides an outline).
vec2 lineAt(float st, float w, vec2 u) {
  vec2 ox = vec2(uTexel.x * st, 0.0), oy = vec2(0.0, uTexel.y * st);
  vec4 n = vec4(distAt(vUV - ox), distAt(vUV + ox), distAt(vUV - oy), distAt(vUV + oy)) / w;
  vec4 m = vec4(distAt(vUV - ox * THIN_REACH), distAt(vUV + ox * THIN_REACH),
                distAt(vUV - oy * THIN_REACH), distAt(vUV + oy * THIN_REACH)) / w;
  // Focal length in texels is fxn·width/2. s is the slope from this pixel to each tap, about the
  // tan of the angle off the screen plane, positive where the tap is further away; sf the same to
  // the outer ring.
  vec4 k = vec4(vec2(uFxn * 0.5 / (uTexel.x * st)), vec2(uFyn * 0.5 / (uTexel.y * st)));
  vec4 s = (n - 1.0) * k;
  vec4 sf = (m - 1.0) * k / THIN_REACH;
  float e = smoothstep(uCrease, uCrease * 1.5, max(fold(-s.x, s.y, u.x), fold(-s.z, s.w, u.y)));
  // How much each side is a step: steep, or lumped into the first tap (sf/s near 1/THIN_REACH
  // rather than 1). The ratio is written without a divide, so s = 0 is 0 and not NaN.
  vec4 lumped = smoothstep(vec4(0.3), vec4(0.6), abs(s))
              * (1.0 - smoothstep(vec4(0.5), vec4(0.8), sf * s / max(s * s, vec4(1e-6))));
  vec4 isStep = max(smoothstep(vec4(uSteep), vec4(2.0 * uSteep), abs(s)), lumped);
  // The far side of a step draws nothing.
  vec4 nearer = isStep * step(s, vec4(0.0));
  e *= 1.0 - max(max(nearer.x, nearer.y), max(nearer.z, nearer.w));
  // Nor does a thin feature: the outer ring steeply behind on both sides of an axis (a pole), or
  // further behind than the inner ring's slope carries on to (a mullion standing off its glass).
  vec4 behind = max(smoothstep(vec4(uSteep), vec4(2.0 * uSteep), sf),
                    smoothstep(vec4(THIN_PROUD), vec4(2.0 * THIN_PROUD), (sf - s) * THIN_REACH));
  e *= 1.0 - max(behind.x * behind.y, behind.z * behind.w);
  return vec2(e, max(max(n.x, n.y), max(n.z, n.w)) - 1.0);
}

void main() {
  float w = distAt(vUV);
  if (w > 9e5) { outColor = vec4(0.0); return; }
  vec2 ndc = vUV * 2.0 - 1.0;
  vec2 u = vec2(ndc.x / uFxn, (ndc.y - uCy0) / uFyn);
  // Detail at half the outline's reach, and never under a texel.
  float detail = lineAt(max(1.0, floor(uStep * 0.5 + 0.5)), w, u).x;
  vec2 o = lineAt(uStep, w, u);
  outColor = vec4(detail, o.x * smoothstep(OUTLINE_JUMP, 2.0 * OUTLINE_JUMP, o.y), 0.0, 1.0);
}`;

// A separable-ish box over the noise. Four by four, one pass, because the kernel rotation is
// per pixel and uncorrelated — there is no structure left for a wider or a two-pass blur to find.
const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
out vec4 outColor;
void main() {
  float s = 0.0;
  for (int y = -2; y < 2; y++) {
    for (int x = -2; x < 2; x++) {
      s += texture(uSrc, vUV + vec2(float(x) + 0.5, float(y) + 0.5) * uTexel).r;
    }
  }
  outColor = vec4(s / 16.0);
}`;

import { declareProgram, takeWarm, compileShader } from './programs.js';
import { blueNoiseLocs, applyBlueNoise } from './core/bluenoise.js';
import { BLUE_NOISE_GLSL } from './core/glsl/bluenoise.js';


function link(gl, vsrc, fsrc, bindPos) {
  // Prewarmed with the context when it can be (programs.js). The depth program binds the mass
  // program's aPos, which is only known here, so it always builds cold.
  const warm = bindPos == null ? takeWarm(gl, vsrc, fsrc) : null;
  if (warm) return gl.getProgramParameter(warm, gl.LINK_STATUS) ? warm : null;
  const prog = gl.createProgram();
  let vs, fs;
  try { vs = compileShader(gl, gl.VERTEX_SHADER, vsrc, 'ssao vertex'); fs = compileShader(gl, gl.FRAGMENT_SHADER, fsrc, 'ssao fragment'); }
  catch { return null; }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  if (bindPos != null) gl.bindAttribLocation(prog, bindPos, 'aPos');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  return prog;
}

// One channel, or two for the ink's detail and outline lines.
function colorTarget(gl, w, h, two = false) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, two ? gl.RG8 : gl.R8, w, h, 0, two ? gl.RG : gl.RED, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return null; }
  return { tex, fbo };
}

// `posLoc` is the attribute location the MASS program uses for aPos, forced to match for exactly
// the reason shadow.js gives: a VAO records its pointers against LOCATIONS, and this layer draws
// the mass program's own VAO rather than building a second copy of the city.
export function createSSAOLayer(gl, posLoc) {
  const depthProg = link(gl, DEPTH_VERT, DEPTH_FRAG, posLoc);
  const aoProg = link(gl, FULL_VERT, AO_FRAG_TAPS);
  const blurProg = link(gl, FULL_VERT, BLUR_FRAG);
  if (!depthProg || !aoProg || !blurProg) return null;

  const uDepthVP = gl.getUniformLocation(depthProg, 'uViewProj');
  const ao = {
    depth: gl.getUniformLocation(aoProg, 'uDepth'),
    kernel: gl.getUniformLocation(aoProg, 'uKernel'),
    fxn: gl.getUniformLocation(aoProg, 'uFxn'), fyn: gl.getUniformLocation(aoProg, 'uFyn'),
    cy0: gl.getUniformLocation(aoProg, 'uCy0'), A: gl.getUniformLocation(aoProg, 'uA'),
    B: gl.getUniformLocation(aoProg, 'uB'), radius: gl.getUniformLocation(aoProg, 'uRadius'),
    bias: gl.getUniformLocation(aoProg, 'uBias'), texel: gl.getUniformLocation(aoProg, 'uTexel'),
    blue: blueNoiseLocs(gl, aoProg),
  };
  const bl = { src: gl.getUniformLocation(blurProg, 'uSrc'), texel: gl.getUniformLocation(blurProg, 'uTexel') };
  if (!uDepthVP || !ao.depth || !ao.kernel) return null;
  // The ink program is linked the first time a frame asks for lines, and a device that won't link
  // it still gets its occlusion.
  let inkProg, ik = null;
  function inkProgram() {
    if (inkProg !== undefined) return ik;
    inkProg = link(gl, FULL_VERT, INK_FRAG);
    ik = inkProg ? {
      depth: gl.getUniformLocation(inkProg, 'uDepth'),
      fxn: gl.getUniformLocation(inkProg, 'uFxn'), fyn: gl.getUniformLocation(inkProg, 'uFyn'),
      cy0: gl.getUniformLocation(inkProg, 'uCy0'), A: gl.getUniformLocation(inkProg, 'uA'),
      B: gl.getUniformLocation(inkProg, 'uB'), texel: gl.getUniformLocation(inkProg, 'uTexel'),
      step: gl.getUniformLocation(inkProg, 'uStep'), crease: gl.getUniformLocation(inkProg, 'uCrease'),
      steep: gl.getUniformLocation(inkProg, 'uSteep'),
    } : null;
    return ik;
  }

  // An empty VAO for the screen-filling triangle. It has no attributes — the vertices come from
  // gl_VertexID — but a bound VAO is what keeps the mass program's own array state out of it.
  const emptyVao = gl.createVertexArray();

  // The depth is DW×DH, the occlusion W×H, the ink IW×IH. With no ink asked for, the depth is drawn
  // at the occlusion's own size, as it was before the ink existed.
  let DW = 0, DH = 0, depthTex = null, depthFbo = null;
  let W = 0, H = 0, raw = null, blurred = null;
  let IW = 0, IH = 0, inkT = null;

  function depthAt(w, h) {
    if (w === DW && h === DH && depthTex) return true;
    freeDepth();
    DW = w; DH = h;
    depthTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    depthFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, depthFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    // ⚠ NO COLOUR ATTACHMENT, SO BOTH BUFFERS HAVE TO BE SAID TO BE NONE — a framebuffer pointing
    // at a colour attachment that is not there is INCOMPLETE, and an incomplete one fails the pass
    // with no error anybody sees. Same note as shadow.js.
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) { freeDepth(); return false; }
    return true;
  }

  function aoAt(w, h) {
    if (w === W && h === H && raw) return true;
    freeAo();
    W = w; H = h;
    raw = colorTarget(gl, w, h);
    blurred = colorTarget(gl, w, h);
    if (!raw || !blurred) { freeAo(); return false; }
    return true;
  }

  function inkAt(w, h) {
    if (w === IW && h === IH && inkT) return true;
    freeInk();
    IW = w; IH = h;
    inkT = colorTarget(gl, w, h, true);
    if (!inkT) { freeInk(); return false; }
    return true;
  }

  const freeTarget = (t) => { if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); } };
  function freeDepth() {
    if (depthFbo) gl.deleteFramebuffer(depthFbo);
    if (depthTex) gl.deleteTexture(depthTex);
    depthFbo = depthTex = null; DW = DH = 0;
  }
  function freeAo() { freeTarget(raw); freeTarget(blurred); raw = blurred = null; W = H = 0; }
  function freeInk() { freeTarget(inkT); inkT = null; IW = IH = 0; }
  function dispose() { freeDepth(); freeAo(); freeInk(); }

  // The occlusion alone, as every caller before the ink asked for it. Returns the texture to sample,
  // or null, and null is a full answer: the caller sets the strength to 0.
  function render(vao, count, viewProj, cam, w, h, opts) {
    const r = pass(vao, count, viewProj, cam, [w, h], null, opts);
    return r ? r.ao : null;
  }

  // Draws the mass into depth from the camera, then resolves what it was asked for. `aoWH` and
  // `inkWH` are each [w, h] or null. Returns { ao, ink }, each a texture or null (a null term is a
  // strength of 0 to the caller), or null when there was no depth to draw at all.
  function pass(vao, count, viewProj, cam, aoWH, inkWH, opts) {
    if (!count || !vao || !cam || (!aoWH && !inkWH)) return null;
    // ⚠ THE INK SETS THE DEPTH'S SIZE WHEN IT'S ON. A line is a pixel wide, so it needs every pixel;
    // the occlusion is blurred anyway and reads a full-size depth at its own spacing.
    const wantInk = !!(inkWH && inkProgram());
    const dWH = wantInk ? inkWH : aoWH;
    if (!dWH || !depthAt(dWH[0], dWH[1])) return null;

    // ── 1. DEPTH, FROM THE CAMERA ──────────────────────────────────────────
    gl.bindFramebuffer(gl.FRAMEBUFFER, depthFbo);
    gl.viewport(0, 0, DW, DH);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    // ⚠ NO CULL, for shadow.js's reason: GLASS's buildings are not closed solids, so culling drops
    // exactly the soffits and canopy undersides a cab looks up at.
    gl.disable(gl.CULL_FACE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depthProg);
    // `massVP` is the mass's own matrix when its buffer is kept in another frame (context.js
    // uploadKept); the extra depth below takes the camera's.
    gl.uniformMatrix4fv(uDepthVP, false, opts.massVP || viewProj);
    gl.bindVertexArray(vao);
    // `massDraw` is context.js's view cull (glMassCull); without it, the whole buffer.
    if (opts.massDraw) opts.massDraw(); else gl.drawArrays(gl.TRIANGLES, 0, count);
    gl.bindVertexArray(null);
    // The mass's depth alone, for the occlusion readback (gl/occ-readback.js), before anything that moves goes in.
    // It binds its own target, so this pass's is put back.
    // the rooms you're inside, into the same depth before it's read (context.js occRooms); their own program, so ours
    // goes back after. They take the lines and the occlusion too, as the room's walls should, readback or not.
    if (opts.occRooms) {
      try { opts.occRooms(); } catch { /* without them the readback just sees further */ }
      gl.bindFramebuffer(gl.FRAMEBUFFER, depthFbo); gl.viewport(0, 0, DW, DH);
      gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.CULL_FACE);
      gl.useProgram(depthProg);
    }
    if (opts.onMassDepth) {
      try { opts.onMassDepth(depthTex, DW, DH); } catch { /* no answer this frame is a full answer */ }
      gl.bindFramebuffer(gl.FRAMEBUFFER, depthFbo);
      gl.viewport(0, 0, DW, DH);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.useProgram(depthProg);
    }
    // Anything else that should take the lines (the Pitch's tents, gl/cloth.js) draws its depth here,
    // with this matrix, so it outlines against the city. It may change state; the blend goes back off.
    if (opts.extraDepth) { try { opts.extraDepth(viewProj); } catch { /* a layer that can't draw just takes no lines */ } gl.disable(gl.BLEND); }

    const fxn = 2 * cam.FL / cam.W;
    const fyn = 2 * cam.depth / cam.H;
    const cy0 = 1 - 2 * cam.horizonY / cam.H;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(emptyVao);
    let aoTex = null, inkTex = null;

    if (aoWH && aoAt(aoWH[0], aoWH[1])) {
      // ── 2. OCCLUSION ─────────────────────────────────────────────────────
      gl.bindFramebuffer(gl.FRAMEBUFFER, raw.fbo);
      gl.viewport(0, 0, W, H);
      gl.useProgram(aoProg);
      gl.bindTexture(gl.TEXTURE_2D, depthTex);
      gl.uniform1i(ao.depth, 0);
      gl.uniform3fv(ao.kernel, KERNEL);
      gl.uniform1f(ao.fxn, fxn); gl.uniform1f(ao.fyn, fyn); gl.uniform1f(ao.cy0, cy0);
      gl.uniform1f(ao.A, opts.A); gl.uniform1f(ao.B, opts.B);
      gl.uniform1f(ao.radius, opts.radius);
      gl.uniform1f(ao.bias, opts.bias);
      gl.uniform2f(ao.texel, 1 / W, 1 / H);
      // null (RENDER_TUNE.glBlueNoise 0) keeps the old hash; { off } carries the frame's offset
      applyBlueNoise(gl, ao.blue, opts.blue || null);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ── 3. AND THE NOISE OFF IT ──────────────────────────────────────────
      gl.bindFramebuffer(gl.FRAMEBUFFER, blurred.fbo);
      gl.useProgram(blurProg);
      gl.bindTexture(gl.TEXTURE_2D, raw.tex);
      gl.uniform1i(bl.src, 0);
      gl.uniform2f(bl.texel, 1 / W, 1 / H);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      aoTex = blurred.tex;
    }

    if (wantInk && inkAt(DW, DH)) {
      // ── 4. THE INK LINES ─────────────────────────────────────────────────
      gl.bindFramebuffer(gl.FRAMEBUFFER, inkT.fbo);
      gl.viewport(0, 0, IW, IH);
      gl.useProgram(inkProg);
      gl.bindTexture(gl.TEXTURE_2D, depthTex);
      gl.uniform1i(ik.depth, 0);
      gl.uniform1f(ik.fxn, fxn); gl.uniform1f(ik.fyn, fyn); gl.uniform1f(ik.cy0, cy0);
      gl.uniform1f(ik.A, opts.A); gl.uniform1f(ik.B, opts.B);
      gl.uniform2f(ik.texel, 1 / DW, 1 / DH);
      gl.uniform1f(ik.step, opts.inkStep > 0 ? opts.inkStep : 1);
      gl.uniform1f(ik.crease, opts.inkCrease > 0 ? opts.inkCrease : 0.6);
      // tan 76°: steeper than any wall a pixel's line should be drawn along.
      gl.uniform1f(ik.steep, opts.inkSteep > 0 ? opts.inkSteep : 4);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      inkTex = inkT.tex;
    }
    gl.bindVertexArray(null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // ⚠ AND THE STATE THIS PASS CHANGED GOES BACK, WHICH IS NOT TIDINESS. The two full-screen draws
    // above need the depth test off and the depth mask closed; leave the MASK closed and the pass
    // that follows — the whole city, then the ground, then every sprite and decal — writes no depth
    // at all. What that looks like is not a missing occlusion term: the ground draws over the
    // buildings, the sort collapses, and pixels come back BRIGHTER than they were.
    //
    // It was measured before it was found. `__glSsao()` reported 55% of moved pixels going darker
    // where occlusion can only ever be 100%, and 16% of the OFF-BUILDING frame moving in a term
    // that may only touch mass. Both are impossible for an occlusion multiply and neither points
    // anywhere near this line, which is the argument for the bench carrying those two columns.
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    // Unit 0 is the atlas's, and this pass borrowed it. A caller drawing untextured leaves uAtlas
    // pointing at whatever is bound, and that would be the occlusion buffer.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { ao: aoTex, ink: inkTex };
  }

  // the depth prepass as it was last drawn, and its size, for a pass that reads it after (gl/fog-vol.js); null before one
  return { render, pass, dispose, get size() { return [W, H]; }, get depth() { return depthTex ? { tex: depthTex, w: DW, h: DH } : null; } };
}

// ── THE SAME OCCLUSION FROM A DEPTH TEXTURE AND A PLAIN PERSPECTIVE MATRIX ────────────────────
//
// The ballpark (gl/ballpark.js) has its depth already: it resolves the multisampled depth it drew
// the frame with into a texture its lens reads too. And it projects through an ordinary GL
// perspective matrix, not the city's camera. So it hands over the texture and the five constants,
// and the same two programs above give the occlusion back.
//
// For a column-major GL perspective, clip.x = P[0]·x, clip.y = P[5]·y, clip.z = P[10]·z + P[14] and
// clip.w = −z, the distance in front of the eye. Written in the city's form that's fxn = P[0],
// fyn = P[5], cy0 = 0, and ndcZ = A + B/w with A = −P[10] and B = P[14]. ballpark-smoke holds
// these to RECONSTRUCT through camera.js's own matrices.
export function ssaoConstants(proj) {
  return { fxn: proj[0], fyn: proj[5], cy0: 0, A: -proj[10], B: proj[14] };
}

export function createDepthSSAO(gl) {
  const aoProg = link(gl, FULL_VERT, AO_FRAG_TAPS);
  const blurProg = link(gl, FULL_VERT, BLUR_FRAG);
  if (!aoProg || !blurProg) return null;
  const ao = {
    depth: gl.getUniformLocation(aoProg, 'uDepth'), kernel: gl.getUniformLocation(aoProg, 'uKernel'),
    fxn: gl.getUniformLocation(aoProg, 'uFxn'), fyn: gl.getUniformLocation(aoProg, 'uFyn'),
    cy0: gl.getUniformLocation(aoProg, 'uCy0'), A: gl.getUniformLocation(aoProg, 'uA'),
    B: gl.getUniformLocation(aoProg, 'uB'), radius: gl.getUniformLocation(aoProg, 'uRadius'),
    bias: gl.getUniformLocation(aoProg, 'uBias'), slope: gl.getUniformLocation(aoProg, 'uSlopeBias'), texel: gl.getUniformLocation(aoProg, 'uTexel'),
  };
  const bl = { src: gl.getUniformLocation(blurProg, 'uSrc'), texel: gl.getUniformLocation(blurProg, 'uTexel') };
  if (!ao.depth || !ao.kernel) return null;
  const emptyVao = gl.createVertexArray();
  let W = 0, H = 0, raw = null, blurred = null;
  // The comic look's lines (docs/proposals/comic-ink.md, step 4), the city's INK_FRAG over this
  // depth: linked the first time they're asked for, at the depth's own size, two channels as the
  // city's (r detail, g outline). A device that won't link it gets no lines and nothing else changes.
  let inkProg, ik = null, inkT = null, IW = 0, IH = 0;
  function inkProgram() {
    if (inkProg !== undefined) return ik;
    inkProg = link(gl, FULL_VERT, INK_FRAG);
    ik = inkProg ? Object.fromEntries(['uDepth', 'uFxn', 'uFyn', 'uCy0', 'uA', 'uB', 'uTexel', 'uStep', 'uCrease', 'uSteep'].map((n) => [n, gl.getUniformLocation(inkProg, n)])) : null;
    return ik;
  }
  function dispose() {
    for (const t of [raw, blurred, inkT]) if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
    raw = blurred = inkT = null; W = H = IW = IH = 0;
  }
  function resize(w, h) {
    if (w === W && h === H && raw) return true;
    dispose();
    W = w; H = h;
    raw = colorTarget(gl, w, h);
    blurred = colorTarget(gl, w, h);
    if (!raw || !blurred) { dispose(); return false; }
    return true;
  }
  // `depthTex` is the scene's depth at any size; the occlusion is worked at w×h (half the frame's
  // is plenty) from the constants `k` (ssaoConstants), `radius` and `bias` in the scene's units.
  // Returns the blurred texture, or null.
  function render(depthTex, w, h, k, { radius, bias, slope = 0 }) {
    if (!depthTex || !resize(w, h)) return null;
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, raw.fbo);
    gl.viewport(0, 0, W, H);
    gl.useProgram(aoProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.uniform1i(ao.depth, 0);
    gl.uniform3fv(ao.kernel, KERNEL);
    gl.uniform1f(ao.fxn, k.fxn); gl.uniform1f(ao.fyn, k.fyn); gl.uniform1f(ao.cy0, k.cy0);
    gl.uniform1f(ao.A, k.A); gl.uniform1f(ao.B, k.B);
    gl.uniform1f(ao.radius, radius); gl.uniform1f(ao.bias, bias); gl.uniform1f(ao.slope, slope);
    gl.uniform2f(ao.texel, 1 / W, 1 / H);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, blurred.fbo);
    gl.useProgram(blurProg);
    gl.bindTexture(gl.TEXTURE_2D, raw.tex);
    gl.uniform1i(bl.src, 0);
    gl.uniform2f(bl.texel, 1 / W, 1 / H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // the state goes back, for the reason render() above gives
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return blurred.tex;
  }
  // The lines over `depthTex`, worked at w×h (the depth's own size: a line is a pixel wide) with the
  // constants `k` (ssaoConstants). `step` is how far out an outline's taps sit, in texels, so about
  // the line's width. Returns the two-channel texture, or null.
  function ink(depthTex, w, h, k, { step = 1, crease = 0.6, steep = 4 } = {}) {
    if (!depthTex || !inkProgram()) return null;
    if (!(w === IW && h === IH && inkT)) {
      if (inkT) { gl.deleteFramebuffer(inkT.fbo); gl.deleteTexture(inkT.tex); }
      inkT = colorTarget(gl, w, h, true); IW = w; IH = h;
      if (!inkT) { IW = IH = 0; return null; }
    }
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, inkT.fbo);
    gl.viewport(0, 0, IW, IH);
    gl.useProgram(inkProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.uniform1i(ik.uDepth, 0);
    gl.uniform1f(ik.uFxn, k.fxn); gl.uniform1f(ik.uFyn, k.fyn); gl.uniform1f(ik.uCy0, k.cy0);
    gl.uniform1f(ik.uA, k.A); gl.uniform1f(ik.uB, k.B);
    gl.uniform2f(ik.uTexel, 1 / IW, 1 / IH);
    gl.uniform1f(ik.uStep, step); gl.uniform1f(ik.uCrease, crease); gl.uniform1f(ik.uSteep, steep);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return inkT.tex;
  }
  return { render, ink, dispose, get size() { return [W, H]; } };
}

// The tap count stamped once, so the prewarm and the layer hand over the same source.
const AO_FRAG_TAPS = AO_FRAG.split('SSAO_TAPS').join(String(SSAO_TAPS));
declareProgram(FULL_VERT, AO_FRAG_TAPS, null, { scenes: ['glass', 'park', 'rink', 'room'] });
declareProgram(FULL_VERT, BLUR_FRAG, null, { scenes: ['glass', 'park', 'rink', 'room'] });
declareProgram(FULL_VERT, INK_FRAG, null, { scenes: ['glass', 'park', 'rink'] });
