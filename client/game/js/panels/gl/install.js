// WIRING THE GL WORLD PASS INTO GLASS.
//
// windshield.js deliberately does not import any of this. Two things load that file where a GPU
// does not exist or must not be touched — the cold open, and the headless smoke suite against a DOM
// stub — so the world pass is INSTALLED from outside rather than imported in. Until something calls
// `install()`, `RENDER_TUNE.gl` does nothing whatever.
//
// This module is that call, and it is the only place that knows both halves: it hands the GL pass
// the renderer's own mesh capture, its own baked textures and its own palette, so nothing here has
// an opinion about what a building is made of.
import { installGLWorld, installGLLite, installGLFaunaInstancing, installGLActorMesh, installGLParkTrees, installGLCloth, installGLClouds, installGLCloudVol, installGLAltered, installGLOver, installGLInterior, installGLDispose, installGLSky, captureModelMesh, modelSolid, wallTexMixed, wallMatMixed, wallSurf, roofSurf, roofTex, texEpoch, glPowerForCell, wallPaletteInfo, wallMaterialId, roofMaterialId, wallMaterialTable, glLightState, glGpuFrame, RENDER_TUNE } from '../windshield.js';
import { glSceneGL, glWorldPass, glCloudPass, glCloudVolPass, glOverPass, glInteriorPass, glAlteredPass, glDisposeScene, glRenameScene, glSkyPass } from './world.js';
import { liteView, liteFacesFor } from './lite.js';
import { gpuFacts } from './gpu-facts.js';
import { NEAR, FAR } from './camera.js';
import { timing } from './core/timer.js';
import { MAX_LIGHTS, MAX_MATERIALS } from './context.js';   // the uniform budgets the light pass and the material table ask for   // the clip range the matrix is built with — see the depth-buffer note in glCapabilities

// What the last GL frame actually drew. A diagnostic rather than state: reading pixels back off a
// composited canvas is unreliable (the drawing buffer is not preserved by default), so the pass
// says what it did instead of being interrogated afterwards.
let lastStats = null;
export function glLastFrame() { return lastStats; }

// ── WHAT IS THIS MACHINE? ───────────────────────────────────────────────────
//
// GLASS 2 fails safe everywhere it can fail — no WebGL2, a lost context, a shader that will not
// compile and a texture page the device cannot hold each hand the world back to the 2-D renderer.
// What none of that tells you is WHY a particular machine went quiet, and "it turned itself off"
// is not a bug report. This answers that in one call, from a throwaway context that is released
// immediately: nothing here touches the pass or its canvas.
//
// ⚠ The atlas line is the one that matters. WebGL2 guarantees MAX_TEXTURE_SIZE ≥ 2048 and every
// surface in the city at `texRes: 2` wants 2048×4096, so a device at the floor draws flat colours
// in the worst view rather than textures — correct, deliberate, and worth being able to confirm.
export function glCapabilities() {
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2');
  if (!gl) return { webgl2: false, reason: 'no WebGL2 context — GLASS 2 will stay on the 2-D renderer' };
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const out = {
    webgl2: true,
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxAttribs: gl.getParameter(gl.MAX_VERTEX_ATTRIBS),
    maxVarying: gl.getParameter(gl.MAX_VARYING_COMPONENTS),
    // ⚠ THE ONE BUDGET THAT SCALES WITH A KNOB SOMEBODY WOULD WANT TO TURN, and it was the one not
    // being asked for. `needs.fragUniformVectors` has always been COMPUTED — 3·MAX_LIGHTS + 1 +
    // 2·MAX_MATERIALS + 6 — and `out.ok` tested only attribs and varyings, so the number was
    // reported and never compared against anything. Raising MAX_LIGHTS past what a device can hold
    // would have come out as a shader that fails to LINK, which this file's own note says looks
    // exactly like a shader that draws badly.
    maxFragUniform: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
    // ⚠ THE DEPTH BUFFER, AND WHAT THE GROUND LADDER IS WORTH ON IT. Everything on the ground
    // layer is held off the floor by a lift in WORLD z — 0.0008 to 0.004 tiles — and a depth
    // buffer stores 1/distance, so what those lifts are worth collapses as 1/f². On this machine
    // it is 24 bits and the road survives to about forty tiles unaided; at 16 it would not reach
    // ten, and the whole diagnosis that produced ground.js’s polygon offset was arithmetic
    // against 24. Reported rather than assumed, because every performance and precision number
    // in this renderer was measured on ONE discrete card.
    depthBits: gl.getParameter(gl.DEPTH_BITS),
  };
  // Priced in the device’s own depth-buffer steps: under about 1 the test cannot separate a
  // road, a kerb or a shadow from the floor it lies on, and the polygon offset in ground.js is
  // what has to carry it. That offset asks for 4 steps.
  {
    const A = (FAR + NEAR) / (FAR - NEAR), B = -2 * FAR * NEAR / (FAR - NEAR);
    const winZ = (f) => ((A + B / f) + 1) / 2;
    const lsb = 1 / (Math.pow(2, out.depthBits || 24) - 1);
    const worth = (eps, f) => +(Math.abs(winZ(f) - winZ(f + eps)) / lsb).toFixed(2);
    out.groundLadderSteps = {};
    for (const f of [10, 20, 40, 80]) {
      out.groundLadderSteps[f + ' tiles'] = { surface: worth(0.0008, f), road: worth(0.002, f), shadow: worth(0.004, f) };
    }
    out.polygonOffsetSteps = 4;
  }
  // ⚠ THESE ARE COUNTED BY HAND AND HAVE TO BE RECOUNTED WHEN A SHADER GAINS A VARYING. The mass
  // pass carries vNormal 3 + vColor 3 + vUV 2 + vRamp 1 + vDepth 1 + vAlpha 1 + vFlat 1 + vJit 1 +
  // vBakedAo 1 + vMat 1 + vWorld 3 + vEdge 4 = 22, against a WebGL2 guarantee of 60. It is
  // not close, which is exactly why the number is easy to leave stale — nothing fails when it is
  // wrong, the report just stops being the answer to "will this machine run it". ⚠ AND IT HAD GONE
  // STALE: it read 16 and 8 with vBakedAo already in the shader, so the baked occlusion term had
  // been uncounted since it landed. Recount when you add one; there is nothing here that can do it
  // for you. ⚠ THE ATTRIBUTE COUNT IS THE ONE THAT COULD ACTUALLY BITE — 11 against a guarantee of
  // 16, where the varyings have 38 to spare. The bevel took one slot for four numbers by carrying
  // them as a vec4; four floats would have been four slots and three quarters of the headroom.
  // Uniforms rather than varyings: the point lights are 3 arrays of MAX_LIGHTS plus a count and a
  // wrap, and the material table is 2 arrays of MAX_MATERIALS plus the eye, two environment colours,
  // a texel size and two strengths.
  //
  // ⚠ THE COMMENT HERE SAID "~91 VECTORS" AND THE FORMULA HAS BEEN SAYING 151 — 3·32 + 1 + 2·24 + 6
  // — since the material table landed. Stale in exactly the way the varying note one paragraph up
  // warns about, and on the one line where it matters: this is the budget that moves when somebody
  // turns MAX_LIGHTS up, and the headroom it claimed was 60% larger than the real one.
  //
  // Against the WebGL2 floor of 224 that leaves room for MAX_LIGHTS up to 48 (199 vectors). 64
  // would want 247 and put every floor-spec device off the GL path entirely — which is now a clean
  // refusal and a 2-D fallback rather than a link error, because `ok` finally reads this.
  out.needs = { attribs: 12, varyingComponents: 22,
    fragUniformVectors: 3 * MAX_LIGHTS + 1 + 2 * MAX_MATERIALS + 6 + 3 + 3 };   // + 3: a balcony's cut (uCutA, uCutB, uCutTile); + 3: a pad lift's hole (gl/pad-well.js)
  out.ok = out.maxAttribs >= out.needs.attribs && out.maxVarying >= out.needs.varyingComponents
    && (!out.maxFragUniform || out.maxFragUniform >= out.needs.fragUniformVectors);
  out.atlasWorstCase = out.maxTexture >= 4096
    ? 'every surface fits, textured'
    : 'the worst view falls back to flat colours';
  const lose = gl.getExtension('WEBGL_lose_context');
  if (lose) lose.loseContext();
  return out;
}

let palette = null;
// ── THE FRAME'S DEADLINE (sixty-fps.md, the frame budget) ───────────────────
// A paint that misses a refresh by a millisecond waits a whole one, so a frame that will end at 18 ms costs
// what one at 33 does. `frameAt` is when paintWindshield began this frame and `frameBudget` the ms it should
// be done in (RENDER_TUNE.frameBudget; 0 is off). The GL pass's own cost is a running average per view; if
// the time already spent plus that average would cross the budget, the frame is late, and gl/world.js lets
// the passes that can stand in for themselves (the mirror, the prop map) take their kept copies this frame.
// It decides only what is reused, never what is drawn, so a late frame looks like an earlier frame's, never
// like a hole. `globalThis.__frameLate = {}` counts late frames and frames, per view.
const GL_COST = new Map();
function frameLate(opts, now) {
  const B = opts.frameBudget, at = opts.frameAt;
  if (!(B > 0) || !(at > 0)) return false;
  const id = opts.id || 'ws', c = GL_COST.get(id) || 0;
  const late = now - at + c > B;
  const T = globalThis.__frameLate;
  if (T) { const r = T[id] || (T[id] = { late: 0, frames: 0 }); r.frames++; if (late) r.late++; }
  return late;
}
function glDone(opts, t0) {
  const id = opts.id || 'ws', dt = performance.now() - t0, c = GL_COST.get(id);
  // An average over about ten frames; a first frame or a stall of half a second isn't a cost to plan on.
  if (dt < 500) GL_COST.set(id, c == null ? dt : c * 0.9 + dt * 0.1);
}
// ── THE WORLD PASS'S GPU TIME, FOR THE RESOLUTION DIAL ──────────────────────
// One TIME_ELAPSED query round the world pass, read when it's ready (a few frames late, never waited on) and
// handed to windshield.js as a running average (glGpuFrame). The dial reads it to tell a frame the GPU holds up
// from one the CPU does. ⚠ Only one TIME_ELAPSED query may be open at a time, so none while a bench times its
// passes (gl/core/timer.js). ⚠ The context is asked for only after the pass has made it, never first, or this
// would create it with the default attributes (glSceneGL hands over the scene's own). No extension (Firefox) and the dial behaves as it did.
const GPU_Q = new Map();   // view id -> { gl, ext, ms, pend }
function gpuFrameBegin(id) {
  const s = GPU_Q.get(id);
  if (!s || !s.ext || timing()) return null;
  const gl = s.gl;
  if (glSceneGL(id) !== gl) { GPU_Q.delete(id); return null; }   // the context was lost or the view rebuilt
  if (s.pend) {
    if (!gl.getQueryParameter(s.pend, gl.QUERY_RESULT_AVAILABLE)) return null;   // last one not back yet: skip a frame
    const disjoint = gl.getParameter(s.ext.GPU_DISJOINT_EXT);
    const ms = gl.getQueryParameter(s.pend, gl.QUERY_RESULT) / 1e6;
    gl.deleteQuery(s.pend); s.pend = null;
    if (!disjoint && ms > 0 && ms < 500) { s.ms = s.ms ? s.ms * 0.85 + ms * 0.15 : ms; glGpuFrame(id, s.ms); }
  }
  const q = gl.createQuery();
  gl.beginQuery(s.ext.TIME_ELAPSED_EXT, q);
  return q;
}
function gpuFrameEnd(id, q) {
  const s = GPU_Q.get(id);
  if (q) { if (s) { s.gl.endQuery(s.ext.TIME_ELAPSED_EXT); s.pend = q; } return; }
  if (s) return;
  const gl = glSceneGL(id);
  if (!gl) return;
  let ext = null;
  try { ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); } catch { ext = null; }
  GPU_Q.set(id, { gl, ext, ms: 0, pend: null });
}
function paletteMap() {
  if (!palette) palette = new Map(wallPaletteInfo().map((p) => [p.key, p.rgb]));
  return palette;
}

// The pass is handed the canvas this frame belongs to, so installing it is a call with no
// arguments and no knowledge of which view is painting — four seats share one installation.
// ── WHETHER THE CLOUD VOLUME RUNS ON "AUTO" ───────────────────────────────────────────────────
// Auto runs it on every real GPU, integrated and mobile included, and leaves the judging to the
// frame-time probe in windshield.js (cloudVolProbe), which hands the deck back to the cards for the
// session when the volume is measured to cost frames. Only a software renderer is refused here: a
// raymarch on the CPU is never going to pass, so there's no point spending four slow seconds proving it.
// ⚠ The renderer string is what the browser chooses to report, and some browsers mask it
// ("ANGLE (Unknown…)", "WebKit WebGL"). A masked string gets the volume and the probe decides.
const SOFTWARE_GPU = /swiftshader|llvmpipe|software|microsoft basic|mesa offscreen/i;
function volumeAutoVerdict() {
  const { webgl2, renderer, reason } = gpuFacts();   // asked at the login, never here: see gl/gpu-facts.js
  if (!webgl2) return { ok: false, reason };
  if (SOFTWARE_GPU.test(renderer)) return { ok: false, renderer, reason: 'software renderer' };
  return { ok: true, renderer, reason: 'GPU (the frame-time probe decides)' };
}

export function installGL(hostFor) {
  installGLFaunaInstancing(true);   // the real pass draws birds as instances — see gl/fauna.js
  installGLParkTrees(true);         // and the park trees near the eye grown and in the wind: see gl/park-trees.js
  installGLActorMesh(true);         // …and close pavement figures as meshes — see gl/actors.js
  installGLCloth(true);             // …and socks, flags and tents as baked cloth — see gl/cloth.js
  installGLLite(liteView);          // …and GLASS Lite's baked city, asked only with glassLite on — see gl/lite.js
  installGLWorld((cells, cam, opts) => {
    const host = (hostFor && hostFor()) || opts.host;
    if (!host) return;
    // ⚠ THE FRAME'S OWN LIGHT, NOT A SECOND DERIVATION OF IT. `glLightState` is the standalone
    // answer the Modelshop spike needs, and it has no sun to ask — so it falls back to a fixed
    // north-west fill. Used in the game that put the whole city under a key light pointing
    // somewhere the 2-D renderer's sun was not, which by day reads as every facade being in
    // shadow. `LIGHT_STATE` is what the arms are shading against this very frame; take that.
    const L = opts.light || glLightState(opts.night || 0);
    const dir = L.dir || [L.sx, L.sy];
    const u = (c) => [c[0] / 255, c[1] / 255, c[2] / 255];
    const t0 = performance.now(), late = frameLate(opts, t0);
    let gq = null;
    try { gq = RENDER_TUNE.resGpu !== 0 ? gpuFrameBegin(opts.id || host.id || 'ws') : null; } catch { gq = null; }
    try {
    lastStats = glWorldPass(opts.id || host.id || 'ws', host, cells, cam, {
      captureModelMesh, modelSolid, wallTexMixed, wallMatMixed, wallSurf, roofSurf, roofTex, texEpoch, palette: paletteMap(),
      // What the grid is doing to a tile's building, ANSWERED BY WINDSHIELD.JS. The mapping from
      // the wire's `pw`/`em` to a wall bake is declared there and read there by the 2-D painter;
      // handing the function over rather than the codes is what stops the two renderers growing
      // two opinions about which buildings in a blackout are lit.
      glPowerForCell,
      // Which of the nineteen families a surface belongs to, and how each of them answers the
      // light. Both come from windshield.js because that is where the families are DECLARED — a
      // second table here would be a second opinion about what brick is, and the one thing this
      // module is for is not having one.
      wallMaterialId, roofMaterialId, matTable: wallMaterialTable(),
      // GLASS Lite's baked faces for a tile, or null (gl/lite.js). Asked only when the frame is Lite.
      bakedFaces: liteFacesFor,
    }, {
      // ⚠ THIS LIST IS AN ALLOWLIST, NOT A SPREAD, so a new option added at the windshield end and
      // not added here is silently dropped one hop before the shader that reads it. Contact
      // occlusion shipped that way for an afternoon: the flag was set, the slider moved, the
      // uniform existed, and __glAO() reported 0.0% of wall pixels moved at every strength up to
      // 0.7 — which is what a correctly wired feature doing nothing looks like too. ⚠ AND IT
      // CAUGHT THE NEXT ONE: the baked per-vertex term was added at both ends, gated, measured and
      // swept before anybody read this paragraph, and reported exactly the same 0.0% at every
      // strength. The note is the only reason that took minutes instead of an afternoon.
      sprites: opts.sprites, glLights: opts.glLights, glAO: opts.glAO, glBakedAo: opts.glBakedAo, msaa: opts.msaa, glTransfer: opts.glTransfer,
      // FXAA — allowlisted, per the note above, or it is inert.
      glFxaa: opts.glFxaa, cssW: opts.cssW, cssH: opts.cssH,
      // A banked seat's overscan (see glWorldPass): the frame grows to cover the rotated corners.
      overscan: opts.overscan,
      // The material page (RENDER_TUNE.glMatPage), allowlisted like everything else here or it is inert.
      glMatPage: opts.glMatPage,
      // The mass buffer kept tile by tile across a recentre (RENDER_TUNE.massKeep; world.js, context.js uploadKept).
      massKeep: opts.massKeep, massStep: opts.massStep, massClose: opts.massClose, atlasGrow: opts.atlasGrow,
      // The surface pages as texture arrays, mipmapped (RENDER_TUNE.glAtlasArray; gl/atlas-array.js).
      glAtlasArray: opts.glAtlasArray,
      // Stage 3: the reflection cube and the GGX highlight, and the sky the cube renders.
      glEnvCube: opts.glEnvCube, glGGX: opts.glGGX, glSkySH: opts.glSkySH, glEnvPrefilter: opts.glEnvPrefilter, glPackVert: opts.glPackVert, envSky: opts.envSky,
      // The street round your own vehicle, in its paint (gl/car-probe.js).
      glCarProbe: opts.glCarProbe, glCarProbeRes: opts.glCarProbeRes, glCarProbeMass: opts.glCarProbeMass, glCarProbeGain: opts.glCarProbeGain,
      // Stage 4: the surface page and its gain.
      glSurfPage: opts.glSurfPage, glHeightGain: opts.glHeightGain, glSurfBevel: opts.glSurfBevel,
      // ⚠ AND `glWet` HAS TO BE HERE. This object is an ALLOWLIST, not a spread — two features have
      // shipped inert by being wired at both ends and dropped in the middle, which is exactly what
      // a missing line here produces: the tune key exists, the shader is correct, nothing happens.
      glWet: opts.glWet,
      glPond: opts.glPond,
      // Neon tube shading and flicker on lit signage (gl/decals.js). Allowlisted, per the note above.
      glNeonTube: opts.glNeonTube, glNeonFlicker: opts.glNeonFlicker,
      // ⚠ AND WHETHER THE CABIN IS DRAWN HERE OR LATER, ON ITS OWN — see glInteriorPass. Dropped
      // here the world pass draws the room inside the banked blit AND the late pass draws it again.
      interiorLater: opts.interiorLater,
      // GLASS Lite: a baked building's faces come from the bake (deps.bakedFaces, gl/lite.js).
      lite: opts.lite, liteR: opts.liteR, liteC: opts.liteC, liteLod: opts.liteLod,
      // a building's simple LOD past the far ring (world.js farFaces)
      farLod: opts.farLod, farLodArea: opts.farLodArea, lodEye: opts.lodEye,
      // ⚠ AND THE SNOW, WHICH REACHES THREE SHADERS AND WOULD GO QUIET IN ALL THREE. Eleventh
      // entry on the list this file keeps: the depth is integrated in windshield.js, the floor,
      // the ground and the mass each declare a uniform for it and each branch on it — and with
      // this line missing all three take 0, every branch is skipped on a uniform, and the world
      // stays green through a blizzard with the slider at 1 and `snowForce` pinned to 1.
      glSnow: opts.glSnow, glSnow3d: opts.glSnow3d, snowWind: opts.snowWind,
      // The lightning's channels, laid out in windshield.js boltSink; dropped here no bolt is drawn in the world.
      bolts: opts.bolts,
      // A fight's effects in the world (panels/fight-fx3d.js fx3dSink), and the tune's share of their particles.
      // Allowlisted, per the note above, or no blow throws anything.
      fightFx: opts.fightFx, glFightFx: opts.glFightFx,
      // ⚠ AND THIS ONE HAS TO BE HERE TOO — see the ⚠ on `glWet` above and `npm run gl:opts`. The
      // rain reaching the buildings is worth nothing if it is dropped one hop short of the shader.
      glWetWall: opts.glWetWall,
      // ⚠ AND THIS ONE — see gl:opts. The density is resolved in windshield.js (it rides WX_HAZE,
      // the one statement of how much a given sky hazes), and dropped here it reaches none of the
      // three shaders that declare a uniform for it.
      glFogH: opts.glFogH,
      glScatter: opts.glScatter,
      // AND THE POOL A LAMP LAYS ON THE ROAD - see the WARN on 'glWet' above and 'npm run gl:opts'.
      // Thirteenth entry on this file's list.
      glPool: opts.glPool,
      // How much darker the night is outside its lights; the ground shader's share of `nightDark`.
      glNightDark: opts.glNightDark,
      // ⚠ AND THE TRACKS IN IT, WHICH REACH BOTH GROUND SHADERS. Twelfth entry on this file own
      // list: the store records, the buffer uploads, both shaders declare the array and both
      // branch on the count — and dropped here every frame hands over `undefined`, `uNTrack`
      // stays 0, and a feature with a slider and a gate leaves no mark on the snow.
      tracks: opts.tracks,
      lids: opts.lids,
      glPudRoad: opts.glPudRoad,
      glPuddle: opts.glPuddle,
      glGroundBias: opts.glGroundBias,
      glRipple: opts.glRipple,
      glRain: opts.glRain,
      glRain3d: opts.glRain3d, rainAir: opts.rainAir, dryRooms: opts.dryRooms,
      glVolFog: opts.glVolFog, glVolFogHalf: opts.glVolFogHalf, roomAir: opts.roomAir, roomSun: opts.roomSun, glEyeAdapt: opts.glEyeAdapt, glShine: opts.glShine,
      // ⚠ AND THIS ONE, which is the same paragraph again. The glint is the one term that makes a
      // wet road at night BRIGHTER anywhere; dropped here it reports 0.00% brighter at every
      // strength, which is indistinguishable from the road it was written to fix.
      glGlint: opts.glGlint,
      glMirrorMass: opts.glMirrorMass,
      glHazeSplit: opts.glHazeSplit,
      glMassCull: opts.glMassCull,
      glMultiDraw: opts.glMultiDraw,
      glNoiseTex: opts.glNoiseTex,
      glDuskGPU: opts.glDuskGPU,
      // ⚠ AND THESE TWO. The puddle reflection is the loudest possible version of this failure,
      // because it fails in a way that looks deliberate: `drawMirror` is never called, `reflTex`
      // stays null, the ground shader's `uReflOn` goes to 0 — and the road still reflects, using
      // the smear it has always used. So there is no missing picture to notice, only a feature that
      // appears to have been a no-op. `glLastFrame().mirror` reading 0 with the tune at 1 is the
      // tell, and it is reported for exactly this reason.
      glMirror: opts.glMirror, glMirrorRes: opts.glMirrorRes, glMirrorEvery: opts.glMirrorEvery, glMirrorInside: opts.glMirrorInside, glMirrorSlack: opts.glMirrorSlack, glMirrorReproj: opts.glMirrorReproj, glMirrorReprojEvery: opts.glMirrorReprojEvery, glMirrorGuard: opts.glMirrorGuard, glMirrorHandDefer: opts.glMirrorHandDefer, glMirrorCull: opts.glMirrorCull, glMirrorReach: opts.glMirrorReach, glMassStatic: opts.glMassStatic, glArenaPage: opts.glArenaPage, retainMs: opts.retainMs, warm: opts.warm, retainReuse: opts.retainReuse, glMirrorSplit: opts.glMirrorSplit, glInteriorCut: opts.glInteriorCut,
      glMetalRefl: opts.glMetalRefl,
      // ⚠ AND SO DO THESE TWO, for the same reason and with the same failure. A material response
      // wired at the windshield end and dropped here reports 0.0% of wall pixels moved at every
      // strength — which is the third time that sentence has had to be written in this file.
      glMat: opts.glMat, glSpec: opts.glSpec, glBump: opts.glBump, glDetail: opts.glDetail, glDetailFade: opts.glDetailFade, glDetailHex: opts.glDetailHex, glGrime: opts.glGrime, glCurtain: opts.glCurtain, glPane: opts.glPane, glTrim: opts.glTrim,
      // The city in the glass — see gl/skyline.js and RENDER_TUNE.glEnvCity.
      glEnvCity: opts.glEnvCity, glEnvDim: opts.glEnvDim,
      // ⚠ AND SO DOES THIS ONE. Fourth entry in the list this paragraph keeps having to be written
      // on: the shading bevel is wired at the windshield end, gated and measurable — and a missing
      // line HERE is what makes __glBevel() report 0.0% of wall pixels moved at every width, which
      // looks exactly like a term that does nothing.
      glBevel: opts.glBevel,
      // ⚠ AND THIS ONE. Fifth. The screen-space occlusion pass renders a depth prepass and two
      // full-screen passes, all of which work perfectly with this line missing — and then the mass
      // shader multiplies by a strength that never left the windshield, so __glSsao() reports 0.0%
      // moved at every radius and every strength.
      glSsao: opts.glSsao, glSsaoRes: opts.glSsaoRes,
      // Sixth: the occlusion readback off that prepass (gl/occ-readback.js, RENDER_TUNE.gpuOcc).
      gpuOcc: opts.gpuOcc,
      // The cel look, banded light and ink lines (RENDER_TUNE.glToon, glInk).
      glToon: opts.glToon, glPeopleToon: opts.glPeopleToon, glToonBands: opts.glToonBands, glInk: opts.glInk, glInkPx: opts.glInkPx, glInkFar: opts.glInkFar,
      // ⚠ AND THIS ONE. Sixth. Dropped here, the working light count silently falls back to the
      // compiled ceiling — which is not "nothing happens", it is the OPPOSITE of nothing: every
      // frame runs the full thirty-two slots and the knob that exists to hold that down does not.
      glLightSlots: opts.glLightSlots,
      // The light grid (gl/lightgrid.js). Dropped here, the road silently stays on its six.
      glCluster: opts.glCluster,
      // Temporal anti-aliasing (gl/taa.js). Dropped here, the split never happens and nothing says so.
      glTaa: opts.glTaa, glTaau: opts.glTaau, glTaaSharpen: opts.glTaaSharpen, glTaaCars: opts.glTaaCars, cars: opts.cars || null,
      // Blue noise for SSAO, the fog, the clouds and the dither (gl/core/bluenoise.js). Dropped here, it's silently off.
      glBlueNoise: opts.glBlueNoise,
      // ⚠ AND THIS ONE. It fails in the quietest way on the whole list: the near plane falls back
      // to the fixed 0.06 for every seat, which is the picture that already ships, so the tune key
      // exists, the slider moves, `gl:nearfit` passes against `nearFor` in isolation, and a camera
      // flat on the road still shows grass under it.
      nearFit: opts.nearFit,
      // ⚠ AND THESE FOUR. Seventh through tenth, and `hdr` is the one whose absence is loudest:
      // dropped here, `beginTarget` never binds a float buffer, every layer renders into the eight-
      // bit canvas exactly as before, and the bloom and the tone curve are computed against a
      // picture that has already clipped. Which is to say the feature reports numbers, moves pixels,
      // and is not the feature.
      hdr: opts.glHdr, glLinear: opts.glLinear, glBloom: opts.glBloom, glTonemap: opts.glTonemap, glExposure: opts.glExposure, glNightSat: opts.glNightSat,
      // And the map window's centre, for the same reason — the ground shader phases its puddles on
      // absolute world tiles off it, and dropped here they would silently crawl along the road.
      wc: opts.wc,
      // The sun's own depth pass. Both halves are needed and neither is derivable from the other:
      // `glShadow` is the strength the player set, `sun` is the frame's own light — the same two
      // numbers (`dir`, `len`) the ground hulls have always cast with, so the shadow on a wall and
      // the shadow on the pavement come from one source rather than two.
      glShadow: opts.glShadow, glShadowNear: opts.glShadowNear, sun: opts.sun,
      // What stands in the street, on its own near map (gl/propshadow.js). Dropped here it is off.
      glPropShadow: opts.glPropShadow, glFigShadow: opts.glFigShadow, glPropEvery: opts.glPropEvery, glLampEvery: opts.glLampEvery,
      glCloudShadow: opts.glCloudShadow,
      glSunShafts: opts.glSunShafts,
      // ...and under the street lamps (gl/lampshadow.js). Dropped here it is off.
      glLampShadow: opts.glLampShadow,
      curtain: opts.curtain, decals: opts.decals, strokes: opts.strokes, scatter: opts.scatter, ground: opts.ground,
      // the rooms inside the buildings near the eye (gl/interiors.js). Dropped here, no room is ever in the world.
      interiors: opts.interiors,
      // the city from the worker's faces (gl/pano.js): the view's v.pano, { room, ground, over }
      pano: opts.pano,
      // a balcony room's spot in its own building (room-view.js roomCut). Dropped here, the facade fills the balcony.
      cut: opts.cut,
      // ⚠ AND THE SHED BESIDE IT. Dropped here it is the gl:opts failure exactly: the sink fills,
      // the tune key exists, the slider moves, and the shed is collected into a list one hop short
      // of the layer that draws it — so the depot simply is not in the frame at all.
      ship: opts.ship, bay: opts.bay, fauna: opts.fauna,
      // ⚠ AND THE CLOUD DECK, WHICH THE WORLD PASS ONLY WANTS FOR THE WATER. The deck is drawn by
      // the SECOND hook, after the world is blitted; this copy goes into the reflection prepass, so
      // that a puddle is handed a sky with clouds in it instead of the flat two-stop fallback.
      // Dropped here it is this file's numbered failure again, and a quiet one: the collect pass
      // still runs, the cards still reach the GPU, the sky over your head is unchanged — and the
      // water goes on showing one constant colour, which is the bug the whole thing is for.
      clouds: opts.clouds, cloudsLater: opts.cloudsLater, cloudState: opts.cloudState, glMirrorSky: opts.glMirrorSky,
      // ⚠ AND THE WET-ROAD DARKNESS. Dropped here the shader falls back to its own 0.45 and the
      // slider moves nothing — the numbered failure this file keeps a list of, in its quietest
      // form, because 0.45 IS the old picture and a dead knob looks exactly like a knob at rest.
      glWetDark: opts.glWetDark,
      // ⚠ AND THE SKY STRIP. Dropped here, `uSkyOn` stays 0, the shader takes its two-colour
      // fallback, and the water goes on showing one flat colour with every uniform correct and the
      // capture running every frame for nobody — the numbered failure this file keeps a list of.
      skyStrip: opts.skyStrip,
      // The layers under the world (gl/under.js). Dropped here, `under` comes back 0 and the windshield paints them in
      // 2-D, the picture as it was: a quiet failure, and `under` on glLastFrame() is the number that says so.
      under: opts.under || null,
      // the picture kept in the canvas for the layers over it (windshield.js RENDER_TUNE.overGL); dropped, it's pasted at once
      hold: !!opts.hold,
      skyHeld: !!opts.skyHeld,
      // the strip taken in GL from that sky (gl/sky-strip.js): { band, h } in the 2-D canvas's device rows
      skyStripGL: opts.skyStripGL || null,
      floor: opts.floor, now: opts.now,
      // ⚠ AND THE SNOW ON THE SCATTER, WHICH IS THIS FILE'S NUMBERED FAILURE WAITING TO HAPPEN
      // AGAIN. Dropped here, `uSnow` on the billboard layer stays 0 for ever: the tune key exists,
      // the slider moves, the shader declares the uniform, the species all carry their hold — and
      // every tree in a blizzard stays green, which reads as the deposition term not working
      // rather than as a line missing from an allowlist. `gl:opts` is the gate.
      snowBB: opts.snowBB, snowCol: opts.snowCol ? u(opts.snowCol) : null, windBB: opts.windBB || null,
      fogBand: opts.fog ? { col: u(opts.fog.col), amt: opts.fog.amt, near: opts.fogNear, far: opts.fogFar } : null,
      // ⚠ AND THE SKY BESIDE IT, WHICH IS THIS FILE'S OWN NUMBERED FAILURE AGAIN. Dropped here the
      // water goes on reflecting one flat colour: the uniform is declared, the shader reads it, the
      // windshield builds it, and the only thing missing is this line — a feature wired at both ends
      // and inert in the middle, which measures as 0.0% at every strength. `gl:opts` is the gate.
      skyBand: opts.skyBand ? { hor: u(opts.skyBand.hor), top: u(opts.skyBand.top) } : null,
      // The waterline on a hull sitting in the sea (the Drake afloat): world z, or null.
      ownWater: opts.ownWater,
      night: opts.night, nb: opts.nb,
      draw: {
        // Transparent, because this buffer is BLITTED onto the 2-D frame rather than shown: every
        // pixel the skyline does not cover has to leave the sky and ground already painted there
        // alone. An opaque clear would blank the whole world and draw the city on the hole.
        clearAlpha: 0,
        worldBlend: opts.worldBlend,
        key: u(L.key), shadow: u(L.shadow), skyTint: u(L.sky), str: L.str, nightDim: L.dim,
        keyDir: [dir[0], dir[1], 0.35],
        // GLASS's own N64 fog — the colour it mixes toward, the amount its slider sets, over the
        // same 6..34 band (see fogWeight) — and its own far dissolve, which is a property of the
        // WINDOW rather than a constant: a truck asks for 15 tiles and an aeroplane for 34.
        fog: opts.fog ? u(opts.fog.col) : null,
        fogAmt: opts.fog ? opts.fog.amt : 0,
        // ── WHAT A REFLECTION FINDS, AS TWO COLOURS ─────────────────────────────────────────
        //
        // An environment term needs somewhere for the reflected ray to land, and this renderer has
        // no cube map, no probe and no reason to grow one: the sky in GLASS is a vertical gradient,
        // so two colours and the ray's own elevation reproduce it. Up is the fog colour, which by
        // contract tracks the sky (pale by day, dark blue at night); down is the vertex light's own
        // base shadow, which is already the colour this renderer paints ground-side darkness.
        //
        // ⚠ WALLS ARE VERTICAL, SO THE GRADIENT HAS TO COME FROM THE REFLECTED RAY AND NOT FROM THE
        // NORMAL. Every facade in the city has the same normal elevation — zero — so a sky/ground
        // blend taken off `n` would be one flat colour on every wall and would look like a tint. It
        // is the REFLECTION that swings: the top of a tower bounces the ground into your eye and the
        // bottom bounces the sky, which is the gradient that makes a glass building read as glass
        // and which moves as you drive past it.
        envUp: opts.fog ? u(opts.fog.col) : u(L.sky),
        envDn: u(L.shadow),
        // the mass dissolves at the far ring (windshield.js MASS_FAR, RENDER_TUNE.massFar), which is `far` unless a tune keeps it
        hazeFar: opts.massFar || opts.far, hazeNear: (opts.massFar || opts.far) == null ? null : (opts.massFar || opts.far) - (opts.haze || 0),
      },
      frameLate: late,
      // 'build' or 'redraw' with RENDER_TUNE.splitFrame, else undefined (world.js mapReuse, context.js splitFrame)
      splitFrame: opts.splitFrame,
      // and a build done on a packing scene and handed to the drawn one (RENDER_TUNE.splitHand, world.js glWorldPass)
      splitHand: opts.splitHand,
      // the drawing side of a build worker (splitHand 5): a frame drawn from posted hands, and the hands it takes. ⚠ Left
      // off this list on 2026-12-12, the render worker drew every frame as a scene of its own with no cells and took no
      // hand, so the city was missing from it whole while the build worker's hands said it was all there
      remote: opts.remote, handIn: opts.handIn,
      // who's moved since the hand was built, and your own body this frame (context.js liveActors)
      live: opts.live || null,
      // you're on something (altered-state.js): keep this frame's depth for the pass over the finished frame (gl/altered.js)
      altered: opts.altered,
      // the model's own door left out where a street door stands (glass/street-doors.js streetDoorCuts)
      doorCuts: opts.doorCuts || null,
    });
    } finally {
      try { if (RENDER_TUNE.resGpu !== 0) gpuFrameEnd(opts.id || host.id || 'ws', gq); } catch { /* the timer is advisory */ }
    }
    glDone(opts, t0);
    return lastStats;
  }, { bayOut: true });   // its uploadSolids and bayCasterSplit read bayGroup's out-of-line groups
  // The deck, on the same scene and the same depth buffer, from where the 2-D queue has always
  // drawn it. Its own installation because it is called at a different MOMENT — after the world
  // blit — and a moment is not something one hook can express twice.
  installGLClouds((cam, cards, opts) => {
    const out = glCloudPass(opts.id || (hostFor && hostFor() || {}).id || 'ws', cam, cards, opts);
    // Recorded on the world pass own stats rather than in a second place, so glLastFrame() stays the
    // one answer to what the GPU drew this frame — and so a deck that quietly stopped drawing shows
    // up as a zero next to the faces rather than not at all.
    if (lastStats) lastStats.cloudCards = out ? out.cards : 0;
    return out;
  });
  // The deck as a raymarched volume, at the same moment as the cards. `auto` is the device verdict
  // the RENDER_TUNE.glCloudVol auto setting (-1) reads; see volumeAutoVerdict.
  installGLCloudVol((cam, vol, opts) => {
    const out = glCloudVolPass(opts.id || (hostFor && hostFor() || {}).id || 'ws', cam, vol, opts);
    if (lastStats) lastStats.cloudVolCells = out ? out.cells : 0;
    return out;
  }, volumeAutoVerdict());
  // ⚠ AND THE WAY BACK OUT. A seat closing calls `disposeWindshield`, which has no way to reach the
  // GL scene on its own — this is the hop that gives it one. Without this line the pass works
  // perfectly and every context it opens is held until the page is closed; see the note on
  // disposeWindshield for what that costs and how it was measured.
  installGLDispose((id) => glDisposeScene(id), glRenameScene);
  // A held world handed over with what was recorded over it (windshield.js overRelease, RENDER_TUNE.overGL).
  installGLOver((id, over, grade) => glOverPass(id || (hostFor && hostFor() || {}).id || 'ws', over, grade));
  // What a substance does to the finished frame (gl/altered.js).
  installGLAltered((id, src, state, flat) => glAlteredPass(id || (hostFor && hostFor() || {}).id || 'ws', src, state, flat));
  // The sky, at the FIRST moment of the frame — before the world pass, into the same canvas.
  installGLSky((s) => { try { return glSkyPass(s.id || (hostFor && hostFor() || {}).id || 'ws', s); } catch (e) { console.warn('[glSky]', e); RENDER_TUNE.glSky = 0; return null; } });
  // The cabin, at the third moment: after the world and the deck are blitted and the bank undone.
  installGLInterior((cam, opts) => glInteriorPass(opts.id || (hostFor && hostFor() || {}).id || 'ws', cam, opts));
  return () => { installGLWorld(null); installGLFaunaInstancing(false); installGLParkTrees(false); installGLActorMesh(false); installGLCloth(false); installGLClouds(null); installGLCloudVol(null); installGLOver(null); installGLAltered(null);installGLInterior(null); installGLDispose(null); installGLSky(null); };
}

export { RENDER_TUNE };
