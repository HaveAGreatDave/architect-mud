// A FLOAT TARGET, SO LIGHT CAN BE BRIGHTER THAN WHITE.
// The default framebuffer is 8 bits a channel, so neon, lit windows, sun highlights and the wall
// wash all CLIP to flat white. This renders the GL frame into RGBA16F and resolves it at the end,
// so additive layers (sprites, curtain, wall wash, all ONE,ONE) stop clipping, and a bright-pass
// has something above 1.0 to find.
// ⚠ THE TONE CURVE IS A SEPARATE KNOB FROM THE BUFFER: a filmic curve re-grades every pixel (the
// palettes, occlusion, materials and wash gain were tuned against linear 8-bit). 'glHdr' buys
// headroom and bloom; 'glTonemap' sets the curve, and at 0 the composite is a clamp, so the frame
// differs only by the added bloom.
// ⚠ MSAA IS RESOLVED, NOT DROPPED: colour and depth are multisampled renderbuffers resolved by
// 'blitFramebuffer', or building edges go aliased.
// ⚠ EVERY EXIT RETURNS null, as in the shadow and occlusion layers: unrenderable float format,
// incomplete framebuffer or unlinked program, and the caller renders to the default framebuffer.

// How far down the chain bloom is gathered. Two octaves: a half-resolution pass for the tight halo
// around a sign, and a quarter-resolution one for the broad wash a lit street throws into the air.
// One octave alone reads as an outline rather than a glow, and it is the cheaper half.
const OCTAVES = [2, 4];

const FULL_VERT = `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// ⚠ THE THRESHOLD IS ON UN-PREMULTIPLIED COLOUR AND THE RESULT IS RE-PREMULTIPLIED. The buffer holds
// premultiplied pixels, so a half-covered sign is stored at half its brightness — threshold that
// directly and a thin neon tube against the sky fails to bloom purely because it is thin. What
// decides whether something is bright is its COLOUR; how much light it contributes is its coverage.
const BRIGHT_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform float uThreshold;
uniform float uKnee;
// 1 when the scene is linear light (RENDER_TUNE.glLinear). The threshold, knee and blur were tuned on
// display values, and in linear light an emitter just over white carries several times the energy
// above the threshold and its blurred tail lifts when encoded: every glow came out larger. So the
// bloom is gathered, blurred and added on display values, exactly as at 0.
uniform float uLinear;
out vec4 outColor;
${LINEAR_GLSL}
void main() {
  vec4 s = texture(uSrc, vUV);
  // ⚠ CLAMPED TO 1, AND THIS ONE LINE IS THE DIFFERENCE BETWEEN A BLOOM AND NO BLOOM AT ALL. The
  // additive layers blend ONE,ONE — which adds the ALPHA as well as the colour — and in an 8-bit
  // buffer that saturated at 1.0 on its own. A float buffer does not saturate, so three overlapping
  // glows leave coverage at 3.0, and un-premultiplying by it divides away precisely the brightness
  // this pass exists to find. Measured before the clamp: 0.0% of the frame moved at every bloom
  // strength, which is the signature of a feature that is wired, correct and pointed at nothing.
  // Coverage is a fraction by definition; energy is what is allowed to exceed one.
  float a = clamp(s.a, 1e-4, 1.0);
  vec3 c = s.rgb / a;
  if (uLinear > 0.5) c = glassSrgb(c);
  float l = max(c.r, max(c.g, c.b));
  // A soft knee, so a surface drifting across the threshold does not pop. The curve is flat below
  // the knee, quadratic through it and linear above.
  float w = l <= uThreshold ? 0.0
          : (l < uThreshold + uKnee
             ? (l - uThreshold) * (l - uThreshold) / max(1e-4, 2.0 * uKnee)
             : l - uThreshold - uKnee * 0.5);
  outColor = vec4(c * (w / max(l, 1e-4)) * s.a, s.a);
}`;

// Separable gaussian. Nine taps, which at two octaves is a wide enough kernel that the second
// octave is doing the reaching rather than this one.
const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  vec4 s = texture(uSrc, vUV) * 0.2270270270;
  s += (texture(uSrc, vUV + uStep * 1.3846153846) + texture(uSrc, vUV - uStep * 1.3846153846)) * 0.3162162162;
  s += (texture(uSrc, vUV + uStep * 3.2307692308) + texture(uSrc, vUV - uStep * 3.2307692308)) * 0.0702702703;
  outColor = s;
}`;

const DOWN_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  vec4 s = texture(uSrc, vUV + uStep * vec2(-1.0, -1.0));
  s += texture(uSrc, vUV + uStep * vec2(1.0, -1.0));
  s += texture(uSrc, vUV + uStep * vec2(-1.0, 1.0));
  s += texture(uSrc, vUV + uStep * vec2(1.0, 1.0));
  outColor = s * 0.25;
}`;

// THE EYE CATCHING UP (RENDER_TUNE.glEyeAdapt, docs/proposals/eye-adaptation.md). Step out of a cellar at noon and the
// street is too bright for a moment; step back in and the cellar is too dark.
// ⚠ IT NEVER CHANGES A SETTLED PICTURE. The game's light was graded by eye with a fixed exposure, so this isn't one worked
// out from the picture: it's how far the picture is from what the eye was last used to, and that goes to nothing. Within
// `slack` it's exactly 1, so a still frame is the frame it always was, to the bit.
// `k` how much of the change is seen, `slack` the change (in natural logs) nobody notices, `up` and `down` how fast the eye
// gets used to brighter and to darker, a second, `quick` how fast the meter itself follows (a strobe or a flash goes by
// under it, or each flash would be made brighter still), `lo` and `hi` the exposure's ends.
export const EYE_TUNE = { k: 0.42, slack: 0.15, up: 1.5, down: 0.9, quick: 6, lo: 0.62, hi: 1.55, gap: 4 };
const eyeStat = { frames: 0, fresh: 0, asked: 0, dt: 0 };   // what the meter has done, for the bench
globalThis.__eyeTune = (o = {}) => ({ ...Object.assign(EYE_TUNE, o), stats: { ...eyeStat } });   // await __glassWorker.call('__eyeTune', { k: 0 })
// One texel: x what the picture's light is now, y what the eye is used to, both the mean of its log over 256 points, the
// middle counting most. The sky may not be in this buffer (it's under the canvas), so what it doesn't cover counts as `uSky`.
const METER_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uSrc, uWas;
uniform float uFresh, uLinear, uSky;
uniform vec3 uStep;   // how far the meter goes this frame, and the eye toward brighter and toward darker
out vec4 outColor;
${LINEAR_GLSL}
void main() {
  float sum = 0.0, all = 0.0;
  for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) {
    vec2 uv = (vec2(x, y) + 0.5) / 16.0, d = uv * 2.0 - 1.0;
    vec4 s = textureLod(uSrc, uv, 0.0);
    float a = clamp(s.a, 0.0, 1.0);
    vec3 c = max(s.rgb, 0.0);
    if (uLinear > 0.5) c = glassSrgb(c / max(a, 1e-3)) * a;
    float w = 1.0 - 0.6 * min(dot(d, d), 1.0);
    sum += w * log(clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)) + (1.0 - a) * uSky, 0.012, 1.5)); all += w;
  }
  float seen = sum / all;
  vec2 was = texelFetch(uWas, ivec2(0), 0).xy;
  if (uFresh > 0.5) { outColor = vec4(seen, seen, 0.0, 1.0); return; }
  float now = mix(was.x, seen, uStep.x);
  outColor = vec4(now, mix(was.y, now, now > was.y ? uStep.y : uStep.z), 0.0, 1.0);
}`;

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uScene;
uniform sampler2D uBloom0;
uniform sampler2D uBloom1;
uniform float uBloom;
uniform float uTonemap;
uniform float uExposure;
uniform sampler2D uEye;    // METER_FRAG's texel
uniform vec4 uEyeK;        // EYE_TUNE's k (0: off), slack, lo and hi
// How much colour the darks lose at night (RENDER_TUNE.glNightSat times night). 0 is a no-op.
uniform float uNightSat;
// 1 when the scene is linear light (RENDER_TUNE.glLinear), which goes back to display values here.
uniform float uLinear;
out vec4 outColor;
${LINEAR_GLSL}
${ACES_GLSL}
${BLUE_NOISE_GLSL}
// ⚠ THE CLAMP KEEPS THE HUE OF WHAT GOES PAST WHITE. Clamping each channel on its own turns any
// colour pushed past 1.0 toward white: a pink tube at 1.9x has its red and blue both pinned at 1,
// and every neon sign in the city came out pale pink-white with a coloured fringe. Past 1.0 the
// colour is scaled down to its brightest channel instead, and white comes in only as the overshoot
// grows, so a tube's walls stay saturated and its axis still blows out. At or under 1.0 this is
// exactly the clamp, and only quads that declare themselves light ever reach past it.
vec3 keepHue(vec3 c) {
  c = max(c, 0.0);
  float m = max(c.r, max(c.g, c.b));
  if (m <= 1.0) return c;
  float k = clamp((m - 1.0) / 1.5, 0.0, 1.0);
  return mix(c / m, vec3(1.0), k * k * 0.7);
}

void main() {
  vec4 s = texture(uScene, vUV);
  // ⚠ A LINEAR SCENE GOES BACK TO DISPLAY VALUES HERE, BEFORE THE BLOOM AND THE CURVE. Both were tuned
  // on display values (see uLinear in the bright-pass), so from this line on the composite is the one
  // that ships at 0. The light was added in linear upstream; this only changes what the curve reads.
  if (uLinear > 0.5) { float sa = max(s.a, 1e-4); s.rgb = glassSrgb(s.rgb / sa) * sa; }
  // Both octaves are premultiplied energy, exactly as the scene is, so they add directly.
  vec3 bloom = (texture(uBloom0, vUV).rgb + texture(uBloom1, vUV).rgb) * uBloom;

  // ⚠ BLOOM HAS TO RAISE THE ALPHA OR IT IS INVISIBLE WHERE IT MATTERS MOST. This buffer is
  // composited onto the 2-D frame, so a pixel with no coverage contributes nothing however bright
  // it is — and the whole point of a glow is that it spreads OFF the sign and onto the sky behind
  // it. So the light a pixel gained becomes coverage it did not have.
  float bl = max(bloom.r, max(bloom.g, bloom.b));
  // ⚠ THE SCENE'S OWN COVERAGE IS CLAMPED FIRST, for the reason the bright-pass is: ONE,ONE
  // accumulates alpha, so an additive pixel arrives claiming coverage of three.
  float a = clamp(min(s.a, 1.0) + bl, 0.0, 1.0);
  if (a <= 0.0) { outColor = vec4(0.0); return; }

  // Un-premultiply against the NEW coverage, grade, and put it back. Tonemapping a premultiplied
  // value is wrong — the curve is not linear, so T(c·a) is not T(c)·a — and at low coverage that
  // error is the whole pixel.
  float seen = uExposure;
  if (uEyeK.x > 0.0) {
    vec2 e = texelFetch(uEye, ivec2(0), 0).xy;
    float off = e.x - e.y;
    seen *= clamp(exp(uEyeK.x * sign(off) * max(abs(off) - uEyeK.y, 0.0)), uEyeK.z, uEyeK.w);
  }
  vec3 c = (s.rgb + bloom) / a * seen;
  // ⚠ A LERP, NOT A SWITCH, AND AT 0 IT IS EXACTLY THE CLAMP AN 8-BIT BUFFER ALREADY DID. The curve
  // touches every pixel in the city, including palettes and three occlusion terms tuned by eye
  // against a linear output; this is what lets the headroom and the bloom ship without also
  // shipping a re-grade nobody asked for.
  vec3 graded = mix(keepHue(c), aces(c), clamp(uTonemap, 0.0, 1.0));
  // Night desaturation on the darks only, weighted off by brightness, so a lit window or a neon tube
  // keeps its colour while the unlit street around it goes toward grey.
  if (uNightSat > 0.0) {
    float y = dot(graded, vec3(0.2126, 0.7152, 0.0722));
    graded = mix(graded, vec3(y), uNightSat * (1.0 - smoothstep(0.25, 0.8, y)));
  }
  // RENDER_TUNE.glBlueNoise: half a step of blue noise either way before the eight-bit write, so a
  // night sky or a fog gradient lands on its steps as a fine grain rather than as bands.
  if (uBlueOn > 0.5) graded = max(graded + (blueNoise(gl_FragCoord.xy) - 0.5) / 255.0, 0.0);
  outColor = vec4(graded * a, a);
}`;

import { declareProgram, takeWarm, compileShader } from './programs.js';
import { LINEAR_GLSL } from './colour.js';
import { blueNoiseLocs, applyBlueNoise } from './core/bluenoise.js';
import { BLUE_NOISE_GLSL } from './core/glsl/bluenoise.js';
import { ACES_GLSL } from './core/glsl/tone.js';
import { createTAA } from './taa.js';
import { target as coreTarget } from './core/target.js';
import { texture2D } from './core/texture.js';


function link(gl, fsrc) {
  // Prewarmed with the context when it can be (programs.js).
  const warm = takeWarm(gl, FULL_VERT, fsrc);
  if (warm) return gl.getProgramParameter(warm, gl.LINK_STATUS) ? warm : null;
  const prog = gl.createProgram();
  let vs, fs;
  try { vs = compileShader(gl, gl.VERTEX_SHADER, FULL_VERT, 'hdr vertex'); fs = compileShader(gl, gl.FRAGMENT_SHADER, fsrc, 'hdr fragment'); }
  catch { return null; }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  return prog;
}

// ⚠ LINEAR, AND THE BLOOM CHAIN DEPENDS ON IT: every stage below samples at a different resolution from the one it
// was written at, and with NEAREST the glow comes back as blocks. CLAMP, or a bright sign at one edge of the frame
// throws a glow off the opposite edge. Both are core/target.js's defaults.
function target(gl, w, h, fmt) { return coreTarget(gl, { w, h, float: fmt === gl.RGBA16F }); }

// ── FXAA, AFTER THE GRADE ────────────────────────────────────────────────────
//
// Lottes' FXAA, the console-quality variant cut down: a luma edge test, a direction from the local
// gradient, and a blend along it. It runs on the GRADED eight-bit frame because that is what the
// eye compares — edge contrast in linear HDR would weight a neon tube a hundred times a wall.
//
// ⚠ THE BUFFER IS PREMULTIPLIED AND GOES ONTO THE 2-D CANVAS, so all four channels are filtered
// together. Luma is taken from the premultiplied colour, which makes an edge against transparent
// sky (no coverage) register as an edge, which is exactly the silhouette that most wants smoothing.
const FXAA_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
out vec4 outColor;
float luma(vec4 c) { return dot(c.rgb, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec4 cM = texture(uSrc, vUV);
  float lM = luma(cM);
  float lNW = luma(texture(uSrc, vUV + vec2(-1.0, -1.0) * uTexel));
  float lNE = luma(texture(uSrc, vUV + vec2( 1.0, -1.0) * uTexel));
  float lSW = luma(texture(uSrc, vUV + vec2(-1.0,  1.0) * uTexel));
  float lSE = luma(texture(uSrc, vUV + vec2( 1.0,  1.0) * uTexel));
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  // Below this contrast the pixel is left alone: flat surfaces and texture grain are not edges, and
  // filtering them is how FXAA earns its reputation for blurring everything.
  if (lMax - lMin < max(0.0312, lMax * 0.125)) { outColor = cM; return; }
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float reduce = max((lNW + lNE + lSW + lSE) * 0.25 * 0.125, 1.0 / 128.0);
  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
  dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * uTexel;
  vec4 a = 0.5 * (texture(uSrc, vUV + dir * (1.0 / 3.0 - 0.5)) + texture(uSrc, vUV + dir * (2.0 / 3.0 - 0.5)));
  vec4 b = a * 0.5 + 0.25 * (texture(uSrc, vUV - dir * 0.5) + texture(uSrc, vUV + dir * 0.5));
  float lB = luma(b);
  // The wide tap can jump across a second edge; if it lands outside the local range, keep the narrow one.
  outColor = (lB < lMin || lB > lMax) ? a : b;
}`;

// The scene's depth stretched to the output's size for the layers after an upscaling split (see `split`): the nearest
// small pixel's, never a blend of two, which would be a surface that isn't there.
const DEPTH_UP_FRAG = `#version 300 es
precision highp float;
uniform highp sampler2D uDepth;
uniform vec2 uScale;
void main() { gl_FragDepth = texelFetch(uDepth, min(ivec2(gl_FragCoord.xy * uScale), textureSize(uDepth, 0) - 1), 0).r; }`;

export function createHDRLayer(gl) {
  // ⚠ WITHOUT THIS EXTENSION RGBA16F IS NOT COLOUR-RENDERABLE, and the framebuffer simply comes
  // back incomplete. It is core-adjacent and near-universal on anything that runs WebGL2 at all,
  // but "near-universal" is exactly the class of assumption every other layer here refuses to make.
  if (!gl.getExtension('EXT_color_buffer_float')) return null;
  const bright = link(gl, BRIGHT_FRAG);
  const blur = link(gl, BLUR_FRAG);
  const down = link(gl, DOWN_FRAG);
  const comp = link(gl, COMPOSITE_FRAG);
  if (!bright || !blur || !down || !comp) return null;
  // Optional: a device that will not link it simply composites without FXAA.
  const fxaa = link(gl, FXAA_FRAG);
  // The eye's meter, built the first time a frame asks for it: two texels, each worked out from the other.
  let eye = null;   // { prog, loc, t: [a, b], i, at }, or false where it won't build
  function meter(o, linear) {
    if (eye === null) {
      const prog = link(gl, METER_FRAG), t = prog ? [target(gl, 1, 1, gl.RGBA16F), target(gl, 1, 1, gl.RGBA16F)] : [];
      eye = prog && t[0] && t[1] ? { prog, t, i: 0, at: -1e9, loc: Object.fromEntries(['uSrc', 'uWas', 'uFresh', 'uLinear', 'uSky', 'uStep'].map((k) => [k, gl.getUniformLocation(prog, k)])) } : false;
    }
    eyeStat.asked++;
    if (!eye) return null;
    const now = performance.now(), dt = (now - eye.at) / 1000, was = eye.t[eye.i], to = eye.t[1 - eye.i], q = (r) => 1 - Math.exp(-Math.min(dt, 0.25) * r);
    use(eye.prog, to.fbo, 1, 1);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, was.tex); gl.uniform1i(eye.loc.uWas, 1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, resolved.tex); gl.uniform1i(eye.loc.uSrc, 0);
    // `gap` seconds without a frame is a hidden tab or another view, and it opens on that already used to it. ⚠ Never as
    // little as one: switching the lamps or going through a door can hold the frame up that long, and starting afresh
    // there took the whole thing away (measured 1.3 to 1.5 s in the Room Lab, 2026-12-29).
    const fresh = dt > EYE_TUNE.gap;
    gl.uniform1f(eye.loc.uFresh, fresh ? 1 : 0); gl.uniform1f(eye.loc.uLinear, linear > 0 ? 1 : 0); gl.uniform1f(eye.loc.uSky, o.sky ?? 0.5);
    gl.uniform3f(eye.loc.uStep, q(EYE_TUNE.quick), q(EYE_TUNE.up), q(EYE_TUNE.down));
    fullscreen();
    eyeStat.frames++; eyeStat.dt = +dt.toFixed(3); if (fresh) eyeStat.fresh++;
    eye.at = now; eye.i = 1 - eye.i;
    return to.tex;
  }

  const u = {
    brightSrc: gl.getUniformLocation(bright, 'uSrc'),
    brightT: gl.getUniformLocation(bright, 'uThreshold'),
    brightK: gl.getUniformLocation(bright, 'uKnee'),
    brightLin: gl.getUniformLocation(bright, 'uLinear'),
    blurSrc: gl.getUniformLocation(blur, 'uSrc'), blurStep: gl.getUniformLocation(blur, 'uStep'),
    downSrc: gl.getUniformLocation(down, 'uSrc'), downStep: gl.getUniformLocation(down, 'uStep'),
    compScene: gl.getUniformLocation(comp, 'uScene'),
    compB0: gl.getUniformLocation(comp, 'uBloom0'), compB1: gl.getUniformLocation(comp, 'uBloom1'),
    compBloom: gl.getUniformLocation(comp, 'uBloom'),
    compTone: gl.getUniformLocation(comp, 'uTonemap'),
    compExp: gl.getUniformLocation(comp, 'uExposure'), compEye: gl.getUniformLocation(comp, 'uEye'), compEyeK: gl.getUniformLocation(comp, 'uEyeK'),
    compLin: gl.getUniformLocation(comp, 'uLinear'),
    compNightSat: gl.getUniformLocation(comp, 'uNightSat'),
    compBlue: blueNoiseLocs(gl, comp),
    fxaaSrc: fxaa ? gl.getUniformLocation(fxaa, 'uSrc') : null,
    fxaaTexel: fxaa ? gl.getUniformLocation(fxaa, 'uTexel') : null,
  };
  // Made the first time a frame upscales.
  let depthUp = null;
  const emptyVao = gl.createVertexArray();

  let W = 0, H = 0, samples = 0, most = 4;
  // ── TEMPORAL UPSCALING (RENDER_TUNE.glTaau, glass-120.md "Temporal upscaling") ──
  // IW x IH is the size the scene is drawn at: W x H, or smaller when `bind` is given an inner size. The multisampled
  // target is IW x IH, and so are `low` (its resolved colour and depth, which the TAA reads). `resolved`, the bloom,
  // the history and the late layers stay W x H: the split rebuilds the full-size picture in the temporal resolve
  // (gl/taa.js upscale), and the signs, sprites and wires drawn after it are drawn at full size.
  let IW = 0, IH = 0, low = null;
  let msFbo = null, msColor = null, msDepth = null, resolved = null;
  let ldr = null;     // the graded eight-bit frame FXAA reads; built on first use
  let chain = [];      // per octave: { bright, a, b }
  let bound = false;
  // The temporal resolve (gl/taa.js) and what the layers after it draw into: the resolved colour
  // with a single-sample depth texture the multisampled depth is blitted into. See `split`.
  let taa = null, taaTried = false, post = null, splitDone = false;
  // A copy of the scene's depth the lights can read (see `depthCopy`). Built on first use.
  let soft = null;

  function dispose() {
    if (msFbo) gl.deleteFramebuffer(msFbo);
    if (msColor) gl.deleteRenderbuffer(msColor);
    if (msDepth) gl.deleteRenderbuffer(msDepth);
    for (const t of [resolved, ldr, ...chain.flatMap((c) => [c.bright, c.a, c.b])]) {
      if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
    }
    if (post) { gl.deleteFramebuffer(post.fbo); gl.deleteTexture(post.depth); }
    if (soft) { gl.deleteFramebuffer(soft.fbo); gl.deleteTexture(soft.tex); }
    if (low) { low.color.dispose(); gl.deleteFramebuffer(low.fbo); gl.deleteTexture(low.depth); }
    msFbo = msColor = msDepth = resolved = ldr = post = soft = low = null; chain = []; W = H = IW = IH = 0;
  }

  function resize(w, h, cap = 4, iw = w, ih = h) {
    if (w === W && h === H && iw === IW && ih === IH && cap === most && msFbo) return true;
    dispose();
    W = w; H = h; IW = iw; IH = ih; most = cap;
    // The device's own best sample count for this format, capped — four is where the returns on a
    // building edge stop being visible and the bandwidth keeps going up. A caller can ask for fewer
    // (`cap`, 0 for none), as the ballpark's tiers do.
    const avail = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
    samples = Math.min(4, cap, (avail && avail.length ? avail[0] : 0) || 0);

    msColor = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, msColor);
    if (samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, iw, ih);
    else gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA16F, iw, ih);
    msDepth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, msDepth);
    if (samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, iw, ih);
    else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, iw, ih);
    msFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msColor);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, msDepth);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) { dispose(); return false; }

    resolved = target(gl, w, h, gl.RGBA16F);
    if (!resolved) { dispose(); return false; }
    if (iw !== w || ih !== h) {
      // the scene resolved at its own size, colour and depth, for the temporal resolve to read (and the late
      // layers' full-size depth to be scaled from)
      const color = coreTarget(gl, { w: iw, h: ih, float: true });
      const depth = texture2D(gl, { w: iw, h: ih, depth: true });
      gl.bindTexture(gl.TEXTURE_2D, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      if (color) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color.tex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
      const okL = !!color && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!okL) { if (color) color.dispose(); gl.deleteFramebuffer(fbo); gl.deleteTexture(depth); dispose(); return false; }
      low = { color, depth, fbo };
    }
    for (const div of OCTAVES) {
      const bw = Math.max(1, Math.floor(w / div)), bh = Math.max(1, Math.floor(h / div));
      const c = { bright: target(gl, bw, bh, gl.RGBA16F), a: target(gl, bw, bh, gl.RGBA16F), b: target(gl, bw, bh, gl.RGBA16F) };
      if (!c.bright || !c.a || !c.b) { dispose(); return false; }
      chain.push(c);
    }
    return true;
  }

  // Bind the float target so everything that follows renders into it. ⚠ DOES NOT CLEAR: the world
  // pass clears colour and depth itself and the cloud pass deliberately clears only colour, and
  // that difference is what lets the deck test against the city's depth. Clearing here would
  // quietly delete the second half of that.
  // `inner` ([w, h], smaller than w x h) draws the scene at that size for the temporal upscale (see IW above); the
  // caller has to split (`split`) before the late layers, or composite scales the scene up plainly.
  function bind(w, h, cap = 4, inner = null) {
    const iw = inner ? Math.max(1, Math.min(w, inner[0] | 0)) : w, ih = inner ? Math.max(1, Math.min(h, inner[1] | 0)) : h;
    if (!resize(w, h, cap, iw, ih)) { bound = false; return false; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
    gl.viewport(0, 0, iw, ih);
    bound = true;
    splitDone = false;
    return true;
  }

  // ⚠ NEVER BLIT A DEPTH BUFFER TO ANOTHER SIZE. On ANGLE's D3D11 (Chrome and Opera on Windows) a stretched depth blit
  // raises no error and doesn't stretch: it copies the small picture unscaled into the bottom left corner and leaves the
  // rest at "nothing there". Every sign, glow and wire was tested against that, so the street's lights shone through a
  // room's walls and the room's lens took the picture for the far distance (2026-12-15, glass-notes.md).
  // Cleared first and drawn with whatever depth test is set (less, or less or equal), so the test needn't be put back.
  function stretchDepth() {
    if (!depthUp) {
      const prog = link(gl, DEPTH_UP_FRAG);
      depthUp = { prog, depth: prog && gl.getUniformLocation(prog, 'uDepth'), scale: prog && gl.getUniformLocation(prog, 'uScale') };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, post.fbo);
    gl.viewport(0, 0, W, H);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    if (depthUp.prog) {
      gl.enable(gl.DEPTH_TEST);
      gl.colorMask(false, false, false, false);
      gl.useProgram(depthUp.prog);
      gl.bindVertexArray(emptyVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, low.depth);
      gl.uniform1i(depthUp.depth, 0);
      gl.uniform2f(depthUp.scale, IW / W, IH / H);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.colorMask(true, true, true, true);
      gl.disable(gl.DEPTH_TEST);
    }
    gl.depthMask(false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ── THE TAA SPLIT (RENDER_TUNE.glTaa) ──────────────────────────────────────────────────────
  //
  // Called between the layers that go through the temporal resolve and the ones that don't (the
  // signs: see gl/taa.js). Resolves the colour as composite would, blits the multisampled depth into
  // a texture, runs the resolve, copies its output back over the resolved colour, and leaves a
  // single-sample framebuffer bound over that colour and depth, so the layers after it test against
  // the city and draw on top of the resolved picture. composite then skips its own resolve.
  //
  // ⚠ THE LAYERS AFTER IT LOSE MSAA, which costs them little: a sprite, a decal and a stroke get
  // their edges from texture filtering and alpha, not from coverage.
  //
  // Returns false, and leaves the frame on the multisampled target untouched, when it can't (no
  // program, no depth texture): the caller then draws on as if there were no TAA.
  function split(o = {}) {
    if (!bound || splitDone) return false;
    if (!taa && !taaTried) { taaTried = true; taa = createTAA(gl, (w, h) => target(gl, w, h, gl.RGBA16F)); }
    if (!taa) return false;
    if (!post) {
      const depth = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, depth);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, W, H);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, resolved.tex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
      if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(depth); taa = null; return false; }
      post = { fbo, depth };
    }
    let out;
    if (low) {
      // upscaling: the scene's colour and depth resolved at their own size, the temporal resolve rebuilding the full
      // size from them, and the late layers' depth scaled up from the scene's (stretchDepth)
      resolveScene();
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, low.fbo);
      gl.blitFramebuffer(0, 0, IW, IH, 0, 0, IW, IH, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      stretchDepth();
      out = taa.run(low.color.tex, low.depth, W, H, { ...o, inW: IW, inH: IH });
    } else {
      resolveScene();
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, post.fbo);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      out = taa.run(resolved.tex, post.depth, W, H, o);
    }
    if (out) {
      // the resolve's output onto the resolved colour: sharpened (taa.js sharpen, `o.sharpen`), or copied as it is
      if (!(o.sharpen > 0 && taa.sharpen(out.tex, resolved.fbo, W, H, o.sharpen))) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, out.fbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resolved.fbo);
        gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      }
    } else if (low) {
      // no resolve this frame: the scene scaled up plainly, so the frame is still whole
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, low.color.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resolved.fbo);
      gl.blitFramebuffer(0, 0, IW, IH, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, post.fbo);
    gl.viewport(0, 0, W, H);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    splitDone = true;
    return true;
  }

  // ── THE DEPTH THE LIGHTS READ (gl/sprites.js) ──────────────────────────────────────────────
  //
  // A glow is a flat disc facing the eye, so where it passes through a wall or a soffit the depth
  // test cuts it on a hard line, and that line crawls as the camera moves: the shimmer under a
  // marquee. The sprite shader fades a glow out as it nears the surface instead, which needs the
  // scene's depth as a texture. The depth attached to the bound framebuffer can't be sampled while
  // it's attached, so this blits a copy. Returns null when the target isn't bound.
  function depthCopy() {
    if (!bound) return null;
    const src = splitDone && post ? post.fbo : msFbo;
    // before an upscaling split the scene is IW x IH; the copy is that size (a multisampled blit can't scale)
    const cw = splitDone ? W : IW, ch = splitDone ? H : IH;
    if (!soft || soft.w !== cw || soft.h !== ch) {
      if (soft) { gl.deleteFramebuffer(soft.fbo); gl.deleteTexture(soft.tex); soft = null; }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, cw, ch);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, src);
      if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return null; }
      if (soft) { gl.deleteFramebuffer(soft.fbo); gl.deleteTexture(soft.tex); }
      soft = { fbo, tex, w: cw, h: ch };
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, soft.fbo);
    gl.blitFramebuffer(0, 0, cw, ch, 0, 0, cw, ch, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, src);
    return soft.tex;
  }

  const fullscreen = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  const use = (prog, fbo, w, h) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog);
  };

  // ⚠ THE STATE THE SCENE LEFT BEHIND HAS TO GO BEFORE ANY OF THIS. A full-screen pass with the
  // depth test still enabled is tested against whatever the city wrote, which on a frame with a
  // building in the middle of it means the composite is drawn everywhere EXCEPT where the city is.
  function resolveScene() {
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(emptyVao);

    // 1. Multisample resolve. ⚠ NEAREST and matching rectangles: a resolve blit is not a scale.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, low ? low.color.fbo : resolved.fbo);
    gl.blitFramebuffer(0, 0, IW, IH, 0, 0, IW, IH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }
  // A scene drawn smaller that never reached a split: scaled up plainly, so the composite still has a whole frame.
  function upscalePlain() {
    if (!low) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, low.color.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resolved.fbo);
    gl.blitFramebuffer(0, 0, IW, IH, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  // 2. Bright-pass into the first octave, then each later octave downsamples the one above it.
  function gatherBloom(opts) {
    for (let i = 0; i < chain.length; i++) {
      const c = chain[i];
      if (i === 0) {
        use(bright, c.bright.fbo, c.bright.w, c.bright.h);
        gl.bindTexture(gl.TEXTURE_2D, resolved.tex);
        gl.uniform1i(u.brightSrc, 0);
        gl.uniform1f(u.brightT, opts.threshold == null ? 1 : opts.threshold);
        gl.uniform1f(u.brightK, opts.knee == null ? 0.5 : opts.knee);
        gl.uniform1f(u.brightLin, opts.linear > 0 ? 1 : 0);
      } else {
        use(down, c.bright.fbo, c.bright.w, c.bright.h);
        gl.bindTexture(gl.TEXTURE_2D, chain[i - 1].b.tex);
        gl.uniform1i(u.downSrc, 0);
        gl.uniform2f(u.downStep, 0.5 / chain[i - 1].b.w, 0.5 / chain[i - 1].b.h);
      }
      fullscreen();
      // 3. Separable blur, horizontal then vertical.
      use(blur, c.a.fbo, c.a.w, c.a.h);
      gl.bindTexture(gl.TEXTURE_2D, c.bright.tex);
      gl.uniform1i(u.blurSrc, 0);
      gl.uniform2f(u.blurStep, 1 / c.a.w, 0);
      fullscreen();
      use(blur, c.b.fbo, c.b.w, c.b.h);
      gl.bindTexture(gl.TEXTURE_2D, c.a.tex);
      gl.uniform1i(u.blurSrc, 0);
      gl.uniform2f(u.blurStep, 0, 1 / c.b.h);
      fullscreen();
    }
  }

  // Resolve, gather the bloom and grade it onto the default framebuffer. Returns what it did, or
  // null if there was nothing bound to resolve.
  function composite(opts = {}) {
    if (!bound) return null;
    // a lens over the frame (gl/glass-dof.js, a room you're inside): its depth copied while the target's still bound
    const dofDepth = opts.dof && opts.dof.apply ? depthCopy() : null;
    bound = false;
    // After a TAA split the resolved colour already holds the frame, with the late layers on it.
    if (splitDone) { splitDone = false; gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.bindVertexArray(emptyVao); }
    else { resolveScene(); upscalePlain(); }
    const bloomOn = opts.bloom > 0;
    gl.activeTexture(gl.TEXTURE0);
    if (bloomOn) gatherBloom(opts);
    // 3a. what the eye makes of it (`opts.eye` { sky }), before the lens, which would blur nothing it cares about
    const eyeTex = opts.eye && EYE_TUNE.k > 0 ? meter(opts.eye, opts.linear) : null;
    // 3b. the lens, off the resolved colour and the depth, read by the grade in the scene's place (the bloom stays sharp)
    let sceneTex = resolved.tex;
    if (dofDepth) { try { sceneTex = opts.dof.apply(resolved.tex, dofDepth, W, H) || resolved.tex; } catch (err) { console.warn('[glass] the lens failed:', err && err.message); } }

    // 4. Grade onto the canvas — or, with FXAA, into an eight-bit target that pass then reads.
    // ⚠ Built lazily and kept, so a frame with FXAA off allocates nothing new.
    let aa = false;
    if (opts.fxaa > 0 && fxaa) {
      if (!ldr) ldr = target(gl, W, H, gl.RGBA8);
      aa = !!ldr;
    }
    use(comp, aa ? ldr.fbo : null, W, H);
    // `over`: the canvas already holds the layers under the world (gl/under.js), and the world, premultiplied with
    // a transparent sky, goes over them, on the write that reaches the canvas (the grade's, or FXAA's below)
    const over = !!opts.over;
    if (over && !aa) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneTex); gl.uniform1i(u.compScene, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bloomOn ? chain[0].b.tex : resolved.tex); gl.uniform1i(u.compB0, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, bloomOn ? chain[1].b.tex : resolved.tex); gl.uniform1i(u.compB1, 2);
    gl.uniform1f(u.compBloom, bloomOn ? opts.bloom : 0);
    gl.uniform1f(u.compTone, opts.tonemap > 0 ? opts.tonemap : 0);
    gl.uniform1f(u.compExp, opts.exposure > 0 ? opts.exposure : 1);
    gl.uniform4f(u.compEyeK, eyeTex ? EYE_TUNE.k * opts.eye.k : 0, EYE_TUNE.slack, EYE_TUNE.lo, EYE_TUNE.hi);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, eyeTex); gl.uniform1i(u.compEye, 3);
    gl.uniform1f(u.compLin, opts.linear > 0 ? 1 : 0);
    gl.uniform1f(u.compNightSat, opts.nightSat > 0 ? opts.nightSat : 0);
    // the dither stays still: nothing after the composite averages frames
    applyBlueNoise(gl, u.compBlue, opts.blue ? { off: 0 } : null);
    fullscreen();
    if (aa) {
      // 5. FXAA onto the canvas. ⚠ The source is NEAREST-agnostic: the taps sit on texel centres or
      // between them on purpose, and the target's LINEAR filter is what the sub-pixel taps need.
      use(fxaa, null, W, H);
      if (over) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ldr.tex); gl.uniform1i(u.fxaaSrc, 0);
      gl.uniform2f(u.fxaaTexel, 1 / W, 1 / H);
      fullscreen();
    }

    if (over) gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    // ⚠ AND THE STATE GOES BACK, which is the mistake the occlusion pass shipped once: leave the
    // depth mask closed and the NEXT pass into this canvas — the cloud deck, on the same depth
    // buffer — writes none of its own.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    return { samples, octaves: chain.length, fxaa: aa };
  }

  // For a renderer that grades its own frame (gl/ballpark.js): resolve the scene and gather the
  // bloom as the composite would, then hand back the textures instead of drawing them. The caller
  // draws its final pass onto the canvas and owns the curve. Null if there was nothing bound.
  // ⚠ The textures are this layer's own and are overwritten by the next frame's resolve.
  function resolve(opts = {}) {
    if (!bound) return null;
    bound = false;
    if (splitDone) { splitDone = false; gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.bindVertexArray(emptyVao); }
    else { resolveScene(); upscalePlain(); }
    const bloomOn = opts.bloom > 0;
    gl.activeTexture(gl.TEXTURE0);
    if (bloomOn) gatherBloom(opts);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.depthMask(true);
    return { scene: resolved.tex, bloom: bloomOn ? chain.map((c) => c.b.tex) : null, w: W, h: H, samples };
  }

  // ── WHAT IS ACTUALLY IN THE BUFFER ─────────────────────────────────────────
  //
  // ⚠ A DIAGNOSTIC, AND IT EXISTS BECAUSE THE BLOOM READ 0.0% AT EVERY STRENGTH AND THERE WAS NO WAY
  // TO TELL WHY. A bright-pass finding nothing is indistinguishable from a bright-pass that is not
  // running, which is indistinguishable from a scene with nothing bright in it — three very
  // different problems with one symptom, and the frame cannot be interrogated afterwards because
  // the drawing buffer is not preserved. This answers the third directly.
  //
  // Reads the RESOLVED float target, so it must be called after a composite. Expensive: a full
  // readPixels and a scan, for a bench rather than for a frame.
  function peak() {
    if (!resolved) return null;
    const buf = new Float32Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, resolved.fbo);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let maxRGB = 0, maxA = 0, maxUn = 0, over = 0;
    for (let i = 0; i < buf.length; i += 4) {
      const m = Math.max(buf[i], buf[i + 1], buf[i + 2]);
      if (m > maxRGB) maxRGB = m;
      if (buf[i + 3] > maxA) maxA = buf[i + 3];
      // What the bright-pass actually thresholds: premultiplied colour over clamped coverage.
      const a = Math.min(1, Math.max(1e-4, buf[i + 3]));
      const un = m / a;
      if (un > maxUn) maxUn = un;
      if (un > 1) over++;
    }
    return { maxRGB: +maxRGB.toFixed(3), maxAlpha: +maxA.toFixed(3), maxUnpremult: +maxUn.toFixed(3),
      overOnePct: +(over / (W * H) * 100).toFixed(2) };
  }

  return { bind, split, depthCopy, composite, resolve, peak, dispose, get softDepth() { return soft ? soft.tex : null; }, get size() { return [W, H]; }, get samples() { return samples; },
    // the size the scene is drawing at: [IW, IH] before an upscaling split, [W, H] after it or without one
    get drawSize() { return bound && !splitDone ? [IW, IH] : [W, H]; },
    // The framebuffer the scene is drawing into while bound, so a pass that has to rebind it after
    // drawing somewhere else can say so without asking the driver (see cloudvol.js). After a TAA
    // split that is the single-sample one the late layers draw into.
    get drawFbo() { return bound ? (splitDone ? post.fbo : msFbo) : null; } };
}

for (const f of [BRIGHT_FRAG, BLUR_FRAG, DOWN_FRAG, COMPOSITE_FRAG, FXAA_FRAG]) declareProgram(FULL_VERT, f, null, { scenes: ['glass', 'park'] });
