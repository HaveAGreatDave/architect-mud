import { drawSky } from './sky.js';
import { stepCloudBank } from './cloudbank.js';
import { drawUnder } from './under.js';
import { drawGrade } from './grade.js';
import { drawAltered } from './altered.js';
import { RETAIN_TUNE } from './retain.js';
import { skyStripFromCanvas } from './sky-strip.js';
// GLASS 2: the city's solid geometry in WebGL2, into a buffer the 2-D frame blits; lights, signage
// and the HUD still paint over it. `MASS_OFF` is the seam (an arm drawn with lights, no mass).
// ⚠ The mesh is cached on the map window's contents and rebuilt only when that changes. A per-frame
// rebuild draws the same picture, so check `glLastFrame().builds` (1 over a turning camera).
import { setHostSource } from './core/host.js';
import { groundHeightAt } from './ground-height.js';   // the scatter's lift, the JS twin of the floor's height
import { createGLView, MAX_LIGHTS } from './context.js';
import { makePackGL, glLimits, handClone, handPlain, handBack, handSpent } from './stream-tape.js';
import { planeHomography, MIRROR_SCALE } from './mirror.js';
import { buildAtlas, atlasJob, growAtlas, faceUVs } from './atlas.js';
import { buildLayers, addLayers } from './atlas-array.js';
import { lightMatrix, eyePos, nearFor, viewProjMatrix, setJitter, projectThrough } from './camera.js';
import { REMOTE_VP } from './remote-vp.js';
import { strokeRuns, bayCasterSplit } from './propshadow.js';
import { tubeCands, tubeLights } from './tube-light.js';
import { LIGHTGRID_TUNE } from './lightgrid.js';
import { cloudShadowFor } from './cloudshadow.js';
import { pickShadowLamps } from './lampshadow.js';
import { jitterFor, reprojMatrix, carMotion, TAA_TUNE } from './taa.js';
import { createSkylineStrip } from './skyline.js';
import { FOG_H_SCALE } from './fog.js';
import { fogDensity, FOG_LEAST } from './fog-vol.js';
import { LIN, linRgb } from './colour.js';
import { rainRGB, rainLit } from '../../../../shared/precip-look.js';
import { SHADOW_BIAS_TILES, SHADOW_SIZE } from './shadow.js';
import { venueState, venueEpoch, serviceNear } from '../world-feed.js';
import { roofsABerth } from '../glass/model-registry.js';
import { cpuMark, timerFor } from './core/timer.js';
import { multiply as mat4Mul } from './core/mat4.js';
import { trimIsLight } from './trim-face.js';   // lit trim (glass/trim.js)
// a pass on a context the view's own names don't cover, timed under `name` (glass-120.md "Naming the GPU passes")
const TIMERS = new WeakMap();
const timedOn = (gl, name, fn) => { let t = TIMERS.get(gl); if (!t) TIMERS.set(gl, t = timerFor(gl)); return t(name, fn); };
import { blueOffset } from './core/bluenoise.js';

const scenes = new Map();

// ⚠ Release with `loseContext()`: it frees everything the scene owns in one call, and the browser
// caps live contexts (16) and force-loses the oldest, usually the live seat.
// See docs/reference/glass-notes.md#releasing-gl-scenes-2026-09-17
function releaseScene(g) {
  if (!g) return;
  // a release we ask for isn't a loss: off the loss log first (core/lost.js)
  try { g.view?.unwatch?.(); } catch { /* an old view */ }
  // on a shared context (SHARE_SCENES): this scene's objects go, and the context only with its last scene
  if (g.host) { dropFromHost(g); g.view = null; g.canvas = null; g.atlas = null; return; }
  if (g.canvas) {
    try { g.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); }
    catch { /* no context on it, or it is already gone */ }
    // Drops the drawing buffer as well, which the lose above doesn't reach.
    try { g.canvas.width = 0; g.canvas.height = 0; } catch { /* detached */ }
  }
  g.view = null; g.canvas = null; g.atlas = null;
}

// Reached from `disposeWindshield` through installGLDispose; windshield.js mustn't import gl/.
export function glDisposeScene(id) {
  const g = scenes.get(id);
  if (!g) return false;
  scenes.delete(id);
  releaseScene(g);
  return true;
}

// A scene under another view's id, for a view that takes over from the last (windshield.js keepWindshield): the city it
// has built, its atlas and its programs go with it. False when there's no live one to move.
export function glRenameScene(from, to) {
  const g = scenes.get(from);
  if (!g || !g.view || (g.view.lost && g.view.lost())) return false;
  glDisposeScene(to);
  scenes.delete(from);
  scenes.set(to, g);
  g.usedAt = Date.now();
  return true;
}

// ⚠ A cap so a missed dispose costs a rebuild, not another seat's context. The game holds at most
// four seats; the browser's ceiling is 16.
const MAX_SCENES = 8;
let warnedEvict = false;
// ⚠ Evict least-recently-painted, never by Map order: the first-inserted scene is the live seat.
function pruneScenes() {
  while (scenes.size >= MAX_SCENES) {
    let oldest = null, at = Infinity;
    for (const [k, s] of scenes) if ((s.usedAt || 0) < at) { at = s.usedAt || 0; oldest = k; }
    if (oldest == null) return;
    const g = scenes.get(oldest);
    scenes.delete(oldest);
    releaseScene(g);
    if (!warnedEvict) {
      warnedEvict = true;
      console.warn(`[glass2] evicted the least-recently-painted GL scene '${oldest}' — more than ${MAX_SCENES} were live at once, which means a view was opened whose teardown never reached glDisposeScene`);
    }
  }
}

// Vertex buffer rebuilds since page load, reported as `glLastFrame().builds`.
let builds = 0;

// ── POINT LIGHTS ON WALLS ───────────────────────────────────────────────────
// Lights come from 'SPRITE_SINK'. See docs/reference/glass-notes.md#point-lights-on-walls and
// #reach-2026-09-17 for the tuning behind these numbers.
// ⚠ Never rank on alpha: 'blinkLight' pulses it, and a blinking beacon re-lit every wall at once.
// ⚠ The mass is in map-window tiles and sprites are camera-relative: p_window = p_camera + (ox, oy).
// ⚠ Don't shrink 'minR'/'span': 'r' is also the wet road's streak length (ground.js, floor.js).
export const LIGHT_TUNE = {
  // Lit decals (tarps, sheets): strength, and share of the road's reach. 0 is off.
  cloth: 1.6, clothR: 0.55,
  minR: 0.8, span: 3.2,  // reach in tiles; the wet road was swept at these
  wallR: 0.32,   // share of the reach the wall's bloom takes (about a tile)
  washR: 0.99,   // share an area source keeps
  focus: 3.0,    // falloff exponent over the bloom
  // ⚠ Wall wash is off at 0; use this, not `RENDER_TUNE.glLights` 0, which also kills road and mirror
  // reflections. 0.18 is the last shipped value. See docs/reference/glass-notes.md#wall-wash-switched-off
  gain: 0,
  // ⚠ Moves with `gain`: washK × gain is the facade glow's 0.18. Parked while gain is 0.
  washK: 0.072,
  wet: 0.45, wrap: 0.35, rise: 0.22, fall: 0.38,
  // Lamps lift the night dim near a light, never past the daytime tone (context.js 'lamp'). 0 is off.
  // ⚠ liftR 0.8 gave a lantern a 2.7-tile lift and lit whole blocks; 0.4 keeps it near the light.
  lift: 1.6, liftR: 0.4,
  // How strong a street lamp is for that lift, whatever its halo looks like from here: the halo fades with distance so a row
  // of them doesn't pile up, and a wall under a lamp at the far end of the street went dark with it. 0 is the halo's own.
  street: 0.62,
  // A sign's light on its own wall (context.js grid loop); needs glCluster 1. 0 is off.
  // ⚠ signR at most liftR, or the grid cuts the reach at a cell edge (scripts/shapes/glcluster.mjs).
  // On since 2026-12-29 at 2 m or so (signR 0.045). At 0.35 it reached 20 m and turned whole buildings pink.
  sign: 14, signR: 0.045,
  // Lamps and signs as highlights on walls, vehicles and the chrome walkways, by what each is made of
  // (gl/core/glsl/lampspec.js); times RENDER_TUNE.glShine. Night only, and only with the grid.
  shine: 22,
  // Which sprites light the road and walls. 1: street lamps (tag 'streetlamp', lit white) and bright
  // saturated neon only; windows, beacons and fittings glow but light nothing. 0 is every sprite.
  srcGate: 1, neonSat: 0.55, neonMax: 180,
};

// Contact occlusion falloff, exp(-z * fall) in inverse tiles. Strength (and off) is `RENDER_TUNE.glAO`.
const AO_TUNE = { fall: 1.6 };

// A challenger must beat a held light by this factor, or near-equal lights swap as the camera creeps.
const LIGHT_HOLD = 1.35;
// ⚠ Slots held for surface washes, as a share so it scales with the slot count. See the splice
// at the end of pickLights.
const WASH_SHARE = 1 / 6;
const washSlots = (slots) => Math.max(1, Math.round(slots * WASH_SHARE));
// Road reflection slots held for washes: the ground shader takes the first `MAX_WET` and washes sort
// last, so without this a wash never reflects in its own puddle.
const ROAD_WASH_SLOTS = 2;
const ROAD_LIGHTS = 6;                 // ⚠ must equal `MAX_WET` in ground.js
function roadLights(list) {
  if (!list || list.length <= ROAD_LIGHTS) return list;
  const wash = [], src = [];
  for (const L of list) (L.wash ? wash : src).push(L);
  if (!wash.length) return list;
  const take = Math.min(ROAD_WASH_SLOTS, wash.length);
  return wash.slice(0, take).concat(src.slice(0, ROAD_LIGHTS - take));
}

// ⚠ A light fades in and out of its slot, never switches: a swap otherwise pops a whole wall wash.
// The ramp is in seconds and dt is clamped. See docs/reference/glass-notes.md#light-slot-fades
const LIGHT_DT_MAX = 0.1;  // clamp on one frame's delta
// Share of slots an outgoing light may borrow while it fades.
const FADE_SHARE = 1 / 4;
const fadeSlots = (slots) => Math.max(1, Math.round(slots * FADE_SHARE));

// ⚠ 'slots' defaults to the ceiling: 'slice(0, undefined)' is empty and fadeLights returned null.
// ⚠ The list is built by day too (a wet road reflects neon in a downpour); only 'rgb', the wall
// wash, is night-weighted. 'rgbRaw' keeps 'wet' for reflecting surfaces; 'lamp' is night-weighted
// without the wash gain, for walls, actors and solids.
// ⚠ Rank on distance from the eye, never view depth, or a turn alone churns the slots
// (see docs/reference/glass-notes.md#light-slot-fades; 'npm run gl:fade').
// ⚠ Light in flight ('s.air') isn't a source: it steals slots and has a new 'key' every frame.
// 'key' is the quantised position, since sprites have no identity between frames.
// Washes get held slots (WASH_SHARE): in one ranking a wash bright enough to win evicts the neon.
// The splice drops the weakest sources, never a wash, and leaves a washless frame unchanged.
// Ranking uses reused parallel arrays; full entries are built only for the top 'slots', swapped-in
// washes and anything 'keep' names. The rest are '{ key, score }' stubs.
const WHITE_RGB = [255, 255, 255];
// The light candidates, packed (glass-120.md phase 5 step 5): what in a sprite list can light, whatever the camera,
// as LC numbers each: x, y, z, alpha, the colour it lights with (0..255), and what it is (1 a wash, 2 a street lamp). A build packs them once and a
// frame that only redraws ranks the build's pack against its own camera, as the render thread will, never reading a
// sprite. Float64 on purpose: the slot key is the position quantised, and a float32 can cross a step.
const LC = 8;
export function lightCands(sprites, prev = null) {
  const n0 = sprites ? sprites.length : 0;
  let d = prev && prev.d && prev.d.length >= n0 * LC ? prev.d : new Float64Array(Math.max(64, n0) * LC);
  let n = 0;
  for (let i = 0; i < n0; i++) {
    const s = sprites[i];
    if (!(s.a > 0.02)) continue;
    if (s.air) continue;
    let c = s.rgb || WHITE_RGB;
    if (LIGHT_TUNE.srcGate) {
      if (s.tag === 'streetlamp') c = WHITE_RGB;
      else {
        const mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
        if (mx < LIGHT_TUNE.neonMax || (mx - mn) / mx < LIGHT_TUNE.neonSat) continue;
      }
    }
    const o = n * LC;
    d[o] = s.x; d[o + 1] = s.y; d[o + 2] = s.z; d[o + 3] = s.a;
    d[o + 4] = c[0]; d[o + 5] = c[1]; d[o + 6] = c[2]; d[o + 7] = s.wash ? 1 : s.tag === 'streetlamp' ? 2 : 0;
    n++;
  }
  return { d, n };
}
// A build's pack with the lamps that move between builds after it (RENDER_TUNE.splitCars), in a buffer the scene keeps.
export function liveCands(g, base, lamps) {
  if (!lamps || !lamps.length) return base;
  const own = g.liveLit = lightCands(lamps, g.liveLit), nb = base ? base.n : 0, n = nb + own.n;
  if (!own.n) return base;
  const m = g.mixLit && g.mixLit.d.length >= n * LC ? g.mixLit : (g.mixLit = { d: new Float64Array((n + 64) * LC), n: 0 });
  if (nb) m.d.set(base.d.subarray(0, nb * LC));
  m.d.set(own.d.subarray(0, own.n * LC), nb * LC);
  m.n = n;
  return m;
}
const PL = { ci: [], r: [], key: [], score: [], idx: [] };
// `src` is a sprite list or its packed candidates (`lightCands`); the answer is the same.
export function pickLights(cam, src, night, held, slots = MAX_LIGHTS, keep = null) {
  if (!src || !cam) return null;
  const C = Array.isArray(src) ? (src.length ? lightCands(src, PL.own) : null) : src;
  if (Array.isArray(src)) PL.own = C;
  if (!C || !C.n) return null;
  const D = C.d;
  const nightK = Math.min(1, Math.max(0, night));
  const nightGain = LIGHT_TUNE.gain * nightK;
  const { sinh, cosh, back, fx = 0, fy = 0 } = cam;
  const tx = back * sinh - fx, ty = -back * cosh - fy;
  const ox = cam.ox || 0, oy = cam.oy || 0;
  const eh = cam.EH || 0;
  const tanH = cam.FL > 0 && cam.W > 0 ? cam.W / 2 / cam.FL : 0;
  let n = 0;
  for (let ci = 0; ci < C.n; ci++) {
    const o = ci * LC, sx = D[o], sy = D[o + 1], sz = D[o + 2];
    const bx = sx + tx, by = sy + ty;
    const f = bx * sinh - by * cosh;
    if (!(f > 0.2)) continue;             // behind the eye, or on it
    const I = Math.min(1, (D[o + 4] * 0.3 + D[o + 5] * 0.6 + D[o + 6] * 0.1) / 255);
    const r = LIGHT_TUNE.minR + LIGHT_TUNE.span * Math.sqrt(I);
    if (tanH > 0 && Math.abs(bx * cosh + by * sinh) > (f + r) * tanH * 1.3 + r) continue;
    const d = Math.max(0.2, Math.hypot(bx, by, sz - eh));
    const key = ((sx * 8) | 0) * 1048576 + ((sy * 8) | 0) * 1024 + ((sz * 8) | 0);
    PL.ci[n] = ci; PL.r[n] = r; PL.key[n] = key;
    PL.score[n] = held && held.has(key) ? I * r / d * LIGHT_HOLD : I * r / d;
    n++;
  }
  if (!n) return null;
  const idx = PL.idx;
  idx.length = n;
  for (let i = 0; i < n; i++) idx[i] = i;
  const sc = PL.score;
  idx.sort((p, q) => sc[q] - sc[p]);
  const make = (i) => {
    const o = PL.ci[i] * LC, r = PL.r[i], isWash = D[o + 7] === 1, sa = D[o + 3];
    const c0 = D[o + 4], c1 = D[o + 5], c2 = D[o + 6];
    const k = sa * nightGain * (isWash ? LIGHT_TUNE.washK : 1);
    // over three times the halo's own only as it fades out for good, past 17 tiles
    const la = (D[o + 7] === 2 && LIGHT_TUNE.street > 0 ? Math.min(LIGHT_TUNE.street, sa * 3) : sa) * nightK;
    return {
      p: [D[o] + ox, D[o + 1] + oy, D[o + 2]],
      rgb: [c0 / 255 * k, c1 / 255 * k, c2 / 255 * k],
      rgbRaw: [c0 / 255 * sa * LIGHT_TUNE.wet, c1 / 255 * sa * LIGHT_TUNE.wet, c2 / 255 * sa * LIGHT_TUNE.wet],
      r,
      rw: r * (isWash ? LIGHT_TUNE.washR : LIGHT_TUNE.wallR),
      rl: r * LIGHT_TUNE.liftR,
      // The sign's own reach on its wall; none for an area wash.
      sr: isWash ? 0 : r * Math.min(LIGHT_TUNE.signR, LIGHT_TUNE.liftR),
      lamp: [c0 / 255 * la, c1 / 255 * la, c2 / 255 * la],
      key: PL.key[i],
      wash: isWash,
      score: sc[i],
    };
  };
  const tail = (from) => {
    const out = [];
    for (let j = from; j < n; j++) {
      const i = idx[j];
      out.push(!keep || keep.has(PL.key[i]) ? make(i) : { key: PL.key[i], score: sc[i] });
    }
    return out;
  };
  const top = [];
  for (let j = 0; j < Math.min(slots, n); j++) top.push(make(idx[j]));
  // The whole list, every entry full, for the light grid (gl/lightgrid.js). Built only when read;
  // read it the same frame, since PL is reused. The wash splice never reorders it.
  const withAll = (res) => Object.defineProperty(res, 'all', { get: () => { const a = new Array(n); for (let j = 0; j < n; j++) a[j] = make(idx[j]); return a; } });
  const WASH = washSlots(slots);
  if (WASH > 0 && n > slots) {
    let have = 0;
    for (const e of top) if (e.wash) have++;
    if (have < WASH) {
      const want = [];
      for (let j = slots; j < n && want.length < WASH - have; j++) if (D[PL.ci[idx[j]] * LC + 7] === 1) want.push(j);
      const rest = tail(slots);
      for (let i = top.length - 1, k = 0; i >= 0 && k < want.length; i--) {
        if (top[i].wash) continue;
        const j = want[k++], e = rest[j - slots];
        top[i] = e.p ? e : make(idx[j]);
      }
      return withAll(top.concat(rest));
    }
  }
  return withAll(n > slots ? top.concat(tail(slots)) : top);
}

// Ramp each light toward its target and return the slots, weighted. `state` is per scene.
const FL_IDEAL = new Set(), FL_IN = new Set(), FL_SEEN = new Set();
export function fadeLights(ranked, state, dt, slots = MAX_LIGHTS) {
  // ⚠ The set is chosen on score alone; weight only sets brightness. Ranking on score * weight makes
  // a newly elected light (weight 0) lose its slot back, and churns worse than no fade.
  const rise = LIGHT_TUNE.rise > 0 ? dt / LIGHT_TUNE.rise : 1;
  const fall = LIGHT_TUNE.fall > 0 ? dt / LIGHT_TUNE.fall : 1;
  // ⚠ A fading light needs a free slot, so the wanted set gives up one per outgoing light (up to
  // fadeSlots), lowest score first; the bumped light then fades out in turn.
  // Scratch sets, reused: this ran every frame and made three new Sets, a filter and a copy of 'state'.
  const nIdeal = Math.min(slots, ranked.length);
  const idealKeys = FL_IDEAL; idealKeys.clear();
  for (let i = 0; i < nIdeal; i++) idealKeys.add(ranked[i].key);
  let fading = 0;
  for (const e of ranked) if (!idealKeys.has(e.key) && (state.get(e.key) ?? 0) > 0) fading++;
  const reserve = Math.min(fading, fadeSlots(slots));
  const nWanted = Math.min(nIdeal, Math.max(1, slots - reserve));
  const inSet = FL_IN; inSet.clear();
  const live = [];
  for (let i = 0; i < nWanted; i++) {
    const e = ranked[i];
    inSet.add(e.key);
    const w = Math.min(1, (state.get(e.key) ?? 0) + rise);
    state.set(e.key, w);
    if (w > 0) live.push({ e, w });
  }
  const seen = FL_SEEN; seen.clear();
  for (const e of ranked) {
    seen.add(e.key);
    if (inSet.has(e.key)) continue;
    const w0 = state.get(e.key);
    if (w0 === undefined) continue;
    const w = w0 - fall;
    if (w <= 0) { state.delete(e.key); continue; }
    state.set(e.key, w);
    if (live.length < slots) live.push({ e, w });
  }
  // ⚠ A light that left the frame isn't in 'ranked'; decay it here or it keeps a stale weight.
  // Deleting the current key in a Map for-of is safe, and set() on a key already there doesn't revisit it.
  for (const [k, w0] of state) {
    if (seen.has(k)) continue;                 // handled above, in one of the two loops
    const w = w0 - fall;
    if (w <= 0) state.delete(k); else state.set(k, w);
  }
  if (!live.length) return null;
  return live.map(({ e, w }) => ({ ...e, rgb: [e.rgb[0] * w, e.rgb[1] * w, e.rgb[2] * w] }));
}

// ⚠ THE FRAME IS HANDED OVER, NOT COPIED (RENDER_TUNE.glTransfer). The sky, the world, the cloud deck
// and the cabin all go through this one canvas, and the 2-D canvas copies each out with drawImage.
// A copy that hasn't been rasterised yet still holds the drawing buffer, so the next pass to write
// into it made Chrome keep the old contents, and the copy after that paid: ~0.9 ms at 1280x720 for
// the cabin, which is drawn after the world was copied out and the 2-D glass and rain went over it
// (docs/proposals/glass-headroom.md, "the cabin's copy"). With the switch on the canvas is an
// OffscreenCanvas and each pass hands back `transferToImageBitmap()`: the bitmap owns that buffer and
// the next pass draws into a fresh one, so there is nothing to keep. The caller draws the bitmap and
// closes it. ⚠ A FRESH BUFFER HAS A FRESH DEPTH BUFFER TOO, so the world is handed over only when its
// depth is in the float target (HDR live), which is where the cloud deck goes back for it.
// ⚠ AND `glLastFrame().canvas` IS BLANK AFTER A HAND-OVER: a bench that reads it back sets the switch to 0.
const newGLCanvas = (off, w, h) => {
  if (off) return new OffscreenCanvas(Math.max(1, w | 0), Math.max(1, h | 0));
  const cv = document.createElement('canvas');
  cv.className = 'ws-gl';
  return cv;
};
// The bitmap a pass hands over, or null for the canvas itself (switch off, or no OffscreenCanvas).
const blitOf = (g) => (g.off ? g.canvas.transferToImageBitmap() : null);
// ⚠ ASKED ONCE, BY MAKING ONE: a browser can have OffscreenCanvas and no WebGL2 in it, and a view
// that fails to build takes the whole frame back to the 2-D renderer for good.
let OFF_GL = null;
function offscreenGL() {
  if (OFF_GL !== null) return OFF_GL;
  OFF_GL = false;
  // ⚠ A REAL WebGL2RenderingContext, NOT ANY TRUTHY ANSWER: the headless DOM stub
  // (scripts/shapes/dom-stub.mjs) has an OffscreenCanvas that hands back a 2-D stub for every type,
  // and taking that for WebGL2 sent every headless GL bench back to the 2-D renderer.
  try {
    const c = new OffscreenCanvas(1, 1), g = c.getContext('webgl2');
    OFF_GL = typeof WebGL2RenderingContext === 'function' && g instanceof WebGL2RenderingContext
      && typeof c.transferToImageBitmap === 'function' && typeof c.addEventListener === 'function';
    if (OFF_GL) g.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* no OffscreenCanvas WebGL2: the plain canvas */ }
  return OFF_GL;
}

// ── ONE CONTEXT FOR THE SCENES (gl-core.md phase 6 step 2) ──
// The street, the window view out of a room (glass/outlook.js, when it paints here) and every other scene each had a
// canvas and a context of their own. With SHARE_SCENES on, scenes that hand their frames over (glTransfer, an
// OffscreenCanvas) and agree on the context's creation attributes (msaa, the atlas array) share one: the canvas is
// sized to each scene's pass in turn, which costs nothing extra since every hand-over takes a fresh buffer anyway,
// and each scene's view records what it made (core/track.js) so releasing one frees only that.
// ⚠ NEVER WITHOUT THE HAND-OVER. A plain canvas is copied out by the caller after the pass, and a second scene drawn
// in between would be what it copied.
export const SHARE_SCENES = { on: 1 };
const hosts = new Map();   // 'msaa|arr' → { canvas, n }
function hostFor(msaa, arr, w, h) {
  const key = msaa + '|' + arr;
  let H = hosts.get(key);
  if (!H || !H.canvas) { H = { key, canvas: newGLCanvas(1, w, h), n: 0, drop: 0 }; hosts.set(key, H); }
  if (H.drop) { clearTimeout(H.drop); H.drop = 0; }   // taken back inside its grace: its compiled programs come with it
  H.n++;
  return H;
}
// ⚠ A CONTEXT OUTLIVES ITS LAST SCENE BY HOST_GRACE_MS. Getting on a bike or into a car closes the street's scene
// a frame before the cockpit's opens (the cockpit holds its first paints for its veil), and losing the context in
// between made the cockpit compile every program again on a new one: seconds of loading screen on every boarding.
// Kept, the next scene takes it warm. Nothing borrows a host with no scene (glHostGL walks the scenes).
const HOST_GRACE_MS = 6000;
function releaseHost(H) {
  H.drop = 0;
  if (H.n > 0) return;
  if (hosts.get(H.key) === H) hosts.delete(H.key);
  try { H.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* already gone */ }
  try { H.canvas.width = 0; H.canvas.height = 0; } catch { /* detached */ }
}
function dropFromHost(g) {
  const H = g.host;
  g.host = null;
  try { g.view?.dispose?.(); } catch { /* the context may be gone */ }
  if (!H || --H.n > 0) return;
  if (H.drop) clearTimeout(H.drop);
  if (typeof setTimeout !== 'function') { releaseHost(H); return; }
  H.drop = setTimeout(() => releaseHost(H), HOST_GRACE_MS);
  H.drop?.unref?.();   // a headless gate isn't held open by it
}

// A later pass of a scene on a shared canvas (the sky, the cards, the clouds) puts back its scene's size first, in
// case another scene's pass ran in between.
const fitScene = (g) => { if (g.host && g.w && (g.canvas.width !== g.w || g.canvas.height !== g.h)) { g.canvas.width = g.w; g.canvas.height = g.h; } };
// A build's half of a hand-over (glass-120.md phase 5 step 5): a scene on a packing GL, which compiles and sends
// nothing. It answers with a real card's limits (`glLimits`), read once off a context made for the purpose.
let PACK_LIM = null;
function packLimits() {
  if (PACK_LIM) return PACK_LIM;
  try {
    const c = newGLCanvas(typeof OffscreenCanvas === 'function' ? 1 : 0, 1, 1), x = c.getContext('webgl2');
    PACK_LIM = x ? glLimits(x) : {};
    try { x?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* nothing to lose */ }
  } catch { PACK_LIM = {}; }
  return PACK_LIM;
}
function packCanvas(w, h) {
  const pg = makePackGL(packLimits());
  return { width: w, height: h, style: {}, getContext: () => pg, addEventListener() {}, removeEventListener() {} };
}
function sceneGL(id, w, h, msaa = 1, transfer = false, arr = 0, pack = false) {
  let g = scenes.get(id);
  if (pack) {
    if (!g) { g = { canvas: packCanvas(w, h), view: null, key: '', atlasKey: '', epoch: '', atlas: null, msaa: 1, pack: true }; scenes.set(id, g); }
    g.usedAt = Date.now();
    if (g.canvas.width !== w || g.canvas.height !== h) { g.canvas.width = w; g.canvas.height = h; }
    g.w = w; g.h = h;
    if (!g.view) g.view = createGLView(g.canvas, { msaa: 1, atlasArray: arr > 0 ? 1 : 0 });
    g.arr = arr > 0 ? 1 : 0;
    return g;
  }
  // ⚠ Prune before inserting, so no more than MAX_SCENES contexts are ever live.
  if (!g) { pruneScenes(); g = { canvas: null, view: null, key: '', atlasKey: '', epoch: '', atlas: null, msaa: msaa !== 0 ? 1 : 0 }; scenes.set(id, g); }
  // Stamped every call: a steady seat paints constantly and rebuilds almost never.
  g.usedAt = Date.now();
  const wantOff = transfer && typeof OffscreenCanvas === 'function' && offscreenGL() ? 1 : 0;
  // ⚠ The GL canvas never joins the page: under the 2-D canvas it's painted over, on top it covers
  // the lights. The caller blits it in at the mass's place in the frame.
  const share = !!(SHARE_SCENES.on && wantOff);
  if (!g.canvas) {
    if (share) { g.host = hostFor(msaa !== 0 ? 1 : 0, arr > 0 ? 1 : 0, w, h); g.canvas = g.host.canvas; }
    else g.canvas = newGLCanvas(wantOff, w, h);
    g.off = wantOff;
  }
  // ⚠ Never rebuild the view on resize: a resize keeps the context and its objects, while a rebuild
  // leaks them, and the resolution dial resizes often enough to get the context force-lost.
  //
  // ⚠ MSAA can't change on a live context (`antialias` is a creation attribute), so it needs a new
  // canvas, and the old context is lost explicitly. So does switching to or from an OffscreenCanvas.
  const wantMsaa = msaa !== 0 ? 1 : 0;
  // RENDER_TUNE.glAtlasArray is in the view's program source, so it takes a new view the same way.
  const wantArr = arr > 0 ? 1 : 0;
  if (g.view && (g.msaa !== wantMsaa || (g.off || 0) !== wantOff || (g.arr || 0) !== wantArr || !!g.host !== share)) {
    if (g.host) dropFromHost(g);
    else { try { g.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* nothing to lose */ } }
    if (share) { g.host = hostFor(wantMsaa, wantArr, w, h); g.canvas = g.host.canvas; }
    else g.canvas = newGLCanvas(wantOff, w, h);
    g.off = wantOff;
    g.view = null; g.key = ''; g.layerJob = null; g.atlasJob = null; g.atlasKey = ''; g.atlas = null; g.layers = null;
  }
  g.msaa = wantMsaa; g.arr = wantArr;
  if (g.canvas.width !== w || g.canvas.height !== h) { g.canvas.width = w; g.canvas.height = h; }
  g.w = w; g.h = h;
  if (!g.view) { g.view = createGLView(g.canvas, { msaa: wantMsaa, atlasArray: wantArr, shared: !!g.host }); g.atlasKey = ''; g.key = ''; g.layerJob = null; g.atlasJob = null; g.atlas = null; }
  return g;
}

// ⚠ windowKeyOf sorts its parts: cells arrive far-to-near, so an unsorted key rebuilds the mesh on
// every turn with no visible sign.
//
// A wall with its feed down needs its own bake (the texture carries the lit window grid).
// ⚠ Roofs and `win == null` never vary, which keeps the atlas unchanged with the lights on.
// ⚠ The separator must not appear in a palette key.
const TEX_WIN_SEP = '|';
// Marks the bare bake of a facade palette (no window grid), on the palette part of the key.
const TEX_BARE = '~';
// A face list's distinct surface keys. Face lists are shared per model and never mutated (tileMesh,
// the Lite bake), so this is worked out once per list. Asking face by face was ~56,000 Set adds on
// every recentre on Marrow, 3-54 ms of the frame (scripts/perf/movecost.mjs).
const TEX_KEYS = new WeakMap();
function texKeysOf(faces) {
  let ks = TEX_KEYS.get(faces);
  if (!ks) {
    const set = new Set();
    for (const f of faces) if (f.texKey) set.add(f.texKey);
    TEX_KEYS.set(faces, ks = [...set]);
  }
  return ks;
}
function texVariant(key, win) {
  return (win == null || key.charCodeAt(0) === 114 /* 'r' — a roof */) ? key : key + TEX_WIN_SEP + win;
}

// The key per cells array: windshield.js hands the same array until the window changes
// (GL_CELL_CACHE, never mutated), so this runs once per window and once per venue push.
const WINDOW_KEYS = new WeakMap();
// wallTexMixed's WALL_MIX_STEPS (windshield.js): the dusk page's step, which the shader takes as q / 64.
const DUSK_STEPS = 64;
const MASS_REANCHOR = 48;   // tiles the window may move from the kept mass's anchor before a full build (massKeep)
// `world` keys a tile on its world tile rather than its place in the window (RENDER_TUNE.massKeep),
// so a recentre that brings no building in or out keeps the key and the buffer.
// The detail rings are in the key too, and the near one's centre moves inside a window (lodEye), so it's kept per ring: a
// few, since two scenes can draw one window with the ring round different eyes.
function windowKey(cells, world = false) {
  const ep = venueEpoch(), ring = LOD_R + '@' + LOD_CX + ',' + LOD_CY + ',' + FAR_R + '@' + FAR_CX + ',' + FAR_CY;
  let k = WINDOW_KEYS.get(cells);
  if (k === undefined || k.ep !== ep || k.world !== world) WINDOW_KEYS.set(cells, k = { keys: new Map(), ep, world });
  let key = k.keys.get(ring);
  if (key === undefined) {
    if (k.keys.size >= 3) k.keys.delete(k.keys.keys().next().value);
    k.keys.set(ring, key = windowKeyOf(cells, world));
  }
  return key;
}
// One tile's part of the key, which with `world` is also its group's key in the kept buffer.
// `tileSameOf` is it without the detail rings: two keys alike in this are one building at two levels of detail (massStep).
const tileKeyOf = (it, world) => tileSameOf(it, world) + (LITE_R && LITE_FRAME && liteTile(it) ? 'L' : '') + (lodTile(it) ? 'D' : '') + (farTile(it) ? 'F' : '');
const tileSameOf = (it, world) => (world ? it.wx + ',' + it.wy : it.gx + ',' + it.gy) + ':' + (it.c.bt || '') + ':' + (it.c.bn || '') + ':' + meshParams(it)
  + ':' + (it.c.pw == null ? '' : it.c.pw) + (it.c.em ? 'e' : '') + (it.c.og ? 'o' : '');
function windowKeyOf(cells, world = false) {
  // bt/bn say which model; meshParams says what it was built as. Both are needed.
  // ⚠ The grid state (pw) is in here so a blackout reaches the vertex buffer now, not at the next corner.
  const parts = cells.map((it) => tileKeyOf(it, world));
  parts.sort();
  return parts.join(';');
}

// Captured meshes, cached per model: `captureModelMesh` runs the arm, and a rebuild must only walk
// faces. The camera is never in the key.
// ⚠ Keyed on the model object's identity: the Modelshop makes a new record per edit.
const meshCache = new WeakMap();
// ── AND IT FORGETS A TILE THE WINDOW LEFT (MESH_TUNE.keep, 2026-12-18) ──
// meshParams carries the tile's x, so the cache held a set of faces for every building tile the session ever built, and a
// walk round the city on Full kept the lot (Lite's baked tiles never come here). Each window build stamps the faces it
// uses with its number (MESH_GEN); after a build, an entry no build has used in MESH_KEEP builds goes, while there are
// more than MESH_SOFT of them. A tile coming back is captured again, within the build's budget (glBakeBudget). 0 keeps all.
// MESH_ALL holds each model's Map (never the model), so the sweep can reach what the WeakMap can't list.
const MESH_ALL = new Set();
let MESH_GEN = 0, MESH_N = 0;
const MESH_KEEP = 3, MESH_SOFT = 200;
export const MESH_TUNE = { keep: 1 };
function meshSweep() {
  if (!(MESH_TUNE.keep > 0) || MESH_N <= MESH_SOFT) return;
  for (const byParam of MESH_ALL) {
    for (const [k, f] of byParam) if (MESH_GEN - (f.meshAt || 0) > MESH_KEEP) { byParam.delete(k); MESH_N--; }
    if (!byParam.size) MESH_ALL.delete(byParam);
  }
}
export const meshCacheStats = () => ({ entries: MESH_N, models: MESH_ALL.size, gen: MESH_GEN });
if (typeof window !== 'undefined') window.__glMeshCache = meshCacheStats;
// Everything a tile's mesh is built from, shared by the mesh cache and 'windowKey'.
// ⚠ Seed matters: many models are seed-variant and seed feeds 'fh'; left out, buildings changed
// size at random in flight.
// __glChurnStart(), fly, __glChurn() lists any building built more than one way. It keys on the
// building's name, so it's only exact on the real map. Free when off.
let CHURN = null;
if (typeof window !== 'undefined') {
  // RENDER_TUNE.glAtlasArray: each scene's arrays (layers, capacity, layer size, bytes, the last fill's ms).
  window.__glAtlasArrays = () => [...scenes].map(([id, g]) => [id, g.view && g.view.atlasArrayStats ? g.view.atlasArrayStats() : null]);
  window.__glChurnStart =() => { CHURN = new Map(); return String.fromCharCode(114) + "ecording — fly for a bit, then call __glChurn()"; };
  window.__glChurn = () => {
    if (!CHURN) return "not recording — call __glChurnStart() first";
    const rows = [];
    for (const [name, set] of CHURN) if (set.size > 1) rows.push({ building: name, builtAs: set.size, saw: [...set] });
    rows.sort((a, b) => b.builtAs - a.builtAs);
    const seen = CHURN.size; CHURN = null;
    const note = "each row is one building that was built more than one way; in the real world a"
      + " name is one tile, so anything above 1 is the bug. On a generated map repeats are normal.";
    return rows.length ? { changed: rows.length, of: seen, note, rows }
      : { changed: 0, of: seen, note: "no building changed its footprint, height, seed or facing" };
  };
}
// ⚠ No RENDER_TUNE flag is in this key, so a flag that changes a mesh needs a reload (set it before
// the first paint). The district is in it because the detail kit varies by district (`_place`).
const meshParams = (it) => it.fh + ':' + it.h + ':' + it.seed + ':' + it.E[0] + ',' + it.E[1]
  + ':' + (it.c && it.c.biome || '') + ':' + (it.wx | 0) + venueKey(it) + serviceKey(it);
// ⚠ A building that roofs a berth is a second mesh while a service bay is open beside it: the
// roof is off (world-feed.js `noteServiceAt`). Only those types, so opening a truck bay doesn't
// recapture the buildings round the shed.
const serviceOpenAt = (it) => !!(it.c && roofsABerth(it.c.bt) && serviceNear(it.wx, it.wy));
const serviceKey = (it) => (serviceOpenAt(it) ? ':svc' : '');
// ⚠ A venue is a different mesh per state (lit, roof shut/open/moving). Read it through
// `venueState`, as the capture does via `placeOf`, or the key and mesh disagree after a push.
const isVenue = (c) => !!c && (c.vl != null || c.vr != null);
function venueKey(it) {
  if (!isVenue(it.c)) return '';
  const s = venueState(it.wx, it.wy, it.c);
  return (s.vl ? ':v' : '') + (s.vr == null ? '' : ':r' + s.vr + (s.vrm ? 'm' : ''));
}

// What the shadow pass gets, or null when the knob is off, nothing casts, or there's no geometry.
// ⚠ Null is a hard gate: the pass is a full re-render, and len 0 makes the ortho box degenerate.
// The moon casts too (`moonCast`), through the same len.
// ⚠ Use `castDir`, never `dir`: `dir` stays the sun for the glint, wall key and hillshade.
function sunShadowFor(g, opts, camAt) {
  const str = opts.glShadow || 0;
  const sun = opts.sun;
  if (!(str > 0) || !sun || !(sun.len > 0) || !(sun.castDir || sun.dir)) return null;
  const b = g.view.bounds;
  if (!b) return null;
  // ⚠ The bias is converted from tiles into this box's own depth range: the box fits the mesh, so a
  // clip-unit constant is a different distance in each seat. Diagonal, since a low sun spans ground.
  const span = Math.max(1, Math.hypot(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0));
  // Toward the sun in 3-D, for the bias slope term only; `len` is cot(elevation) (see lightMatrix).
  const cd = sun.castDir || sun.dir;
  const sx = cd[0] * sun.len, sy = cd[1] * sun.len;
  const sl = Math.hypot(sx, sy, 1) || 1;
  return {
    str, lightVP: lightMatrix(sun, b, SHADOW_SIZE), bias: SHADOW_BIAS_TILES / span,
    sunDir: [sx / sl, sy / sl, 1 / sl],
    near: camAt ? nearShadowBox(b, sun, cd, opts.glShadowNear, eyePos(camAt)) : null,
  };
}

// ── THE NEAR CASCADE (RENDER_TUNE.glShadowNear, docs/proposals/gl-core.md phase 3) ─────────────
// The map above covers the whole window, so close to the eye a texel is a sixtieth of a tile and a
// window ledge's shadow is a smear. A second map covers only the tiles round the eye, `R` each way,
// at the same 2048 texels: from a cab about three times the resolution.
// ⚠ SNAPPED TO WHOLE TILES, so the map holds still while the eye moves inside one and is redrawn
// only when it crosses into the next (context.js keeps it until the matrix moves). A box that slid
// with the eye would shimmer every edge in the city and cost a depth pass a frame.
// ⚠ AND STRETCHED TOWARD THE SUN by the tallest caster's shadow length, or a tower just outside the
// box would cast a shadow into it that the near map doesn't hold, and the wall would come out lit
// inside the box and shaded outside it. Clipped to the whole mesh, which already holds every caster.
function nearShadowBox(b, sun, cd, R, eye) {
  if (!(R > 0)) return null;
  const cx = Math.round(eye[0]), cy = Math.round(eye[1]);
  let x0 = cx - R, x1 = cx + R, y0 = cy - R, y1 = cy + R;
  // the reach in whole tiles, so a mesh a little taller or shorter doesn't resize the box (and move every edge)
  const reach = Math.ceil(Math.max(0, b.z1) * sun.len), dx = cd[0] * reach, dy = cd[1] * reach;
  if (dx > 0) x1 += dx; else x0 += dx;
  if (dy > 0) y1 += dy; else y0 += dy;
  x0 = Math.max(x0, b.x0); x1 = Math.min(x1, b.x1); y0 = Math.max(y0, b.y0); y1 = Math.min(y1, b.y1);
  if (!(x1 > x0 && y1 > y0)) return null;
  const nb = { x0, x1, y0, y1, z0: b.z0, z1: b.z1 };
  const span = Math.max(1, Math.hypot(x1 - x0, y1 - y0, b.z1 - b.z0));
  return { lightVP: lightMatrix(sun, nb, SHADOW_SIZE), bias: SHADOW_BIAS_TILES / span };
}

// What the street-furniture map gets (gl/propshadow.js, RENDER_TUNE.glPropShadow), or null when off.
// The casters are the shed and park solids (`bay`), the people (`fauna`) and the plain strokes: lamp
// posts, signal masts, wires. ⚠ Not the own ship: it lays its own contact shadow (OWN_SHADOWS), and
// would shade the road twice. `wall` is the mass map's own strength, so a post on a wall reads as a
// building on a wall; `ground` is as dark as a hull gets (drawBuildingShadow's sun.alpha, 0.4 at most).
function propShadowFor(cam, camAt, cssH, dpr, opts) {
  const k = opts.glPropShadow || 0;
  const sun = opts.sun;
  if (!(k > 0) || !sun || !(sun.len > 0) || !(sun.castDir || sun.dir) || !(sun.alpha > 0)) return null;
  const e = eyePos(camAt);
  return {
    sun, eye: e, fwd: [camAt.sinh || 0, -(camAt.cosh == null ? 1 : camAt.cosh)],
    casters: propCasters(cam, camAt, cssH, dpr, opts),
    wall: Math.min(1, k * (opts.glShadow > 0 ? opts.glShadow : 0.55)),
    ground: Math.min(1, k * Math.min(0.4, sun.alpha) * (sun.hard ?? 1)),   // less of it under cloud (windshield.js hardSun)
  };
}
// What the people's fine map gets (gl/figshadow.js, RENDER_TUNE.glFigShadow), or null when off: the sun, the eye
// (street-hd.js shadowCasters picks the people round it) and how dark it is on the ground, the prop map's own.
function figShadowFor(camAt, opts) {
  const k = opts.glFigShadow || 0, sun = opts.sun;
  if (!(k > 0) || !sun || !(sun.len > 0) || !(sun.castDir || sun.dir) || !(sun.alpha > 0)) return null;
  return { sun, eye: eyePos(camAt), ground: Math.min(1, k * Math.min(0.4, sun.alpha) * (sun.hard ?? 1)) };
}
// `glPropEvery` N redraws the street-furniture map one frame in N and reuses it in between (sixty-fps.md:
// on Marrow on foot the casters and the map were 0.4 to 2.5 ms of `world:gl` a frame). The reuse is a
// correct map one frame old: context.js keeps the matrix it was drawn with and every lookup reads that, so
// a person's shadow lags them by a frame's walk, about a centimetre. ⚠ Never across a recentre (the map is
// in the window's frame, so a reused one would be a tile out for a frame) nor a resize. 1 or 0 draws every frame.
// How many frames old a kept mirror or prop map a late frame may use (frameLate), and how much further the
// mirror's camera may have moved: four frames' walk is a few centimetres, and a turn still draws it fresh.
const LATE_KEEP = 4, LATE_SLACK = 3;
const propReuse = (g, opts) => mapReuse(g, opts, 'propKeep', opts.glPropEvery, opts.glPropShadow > 0);
// The street lamps' maps the same way (`glLampEvery`, sixty-fps.md): the lamps don't move, the people under
// them do, and building their casters and drawing up to four maps was 1.5 ms of a night paint on Marrow on
// foot. A reused frame hands context.js last frame's maps with last frame's lamps and matrices, so every
// lookup is still a correct map one frame old.
const lampReuse = (g, opts) => mapReuse(g, opts, 'lampKeep', opts.glLampEvery, opts.glLampShadow > 0);
// Whether a map kept in `g[slot]` may stand in for this frame's: drawn at most `every` frames apart (more on a
// late frame), never across a recentre or a resize, and only while the map is on (`on`).
function mapReuse(g, opts, slot, every, on) {
  const N = every | 0, wc = opts.wc || null, w = g.canvas ? g.canvas.width : 0, h = g.canvas ? g.canvas.height : 0;
  const k = g[slot];
  // With frames that only redraw (RENDER_TUNE.splitFrame, glass-120.md phase 5 step 3) a frame that builds draws
  // the map and the redraws after it reuse it, so the map's turn lands on the frame that's slow anyway. Drawn every
  // other frame, it was phase-locked onto the redraws. The map is as old as it was: one frame.
  // ⚠ NOT EXCUSED ON A LATE FRAME: a build is late by nature, and excused it kept the map and left it to the redraw.
  if ((opts.splitFrame === 'build' || opts.handFrame) && on) { g[slot] = { n: 0, w, h, wc: wc ? [wc[0], wc[1]] : null }; return false; }
  // A late frame (gl/install.js frameLate) may reuse a map up to LATE_KEEP frames old, even with N at 1.
  const cap = opts.frameLate ? Math.max(N, LATE_KEEP) : N;
  const fresh = !!(k && k.w === w && k.h === h && (k.wc === wc || (k.wc && wc && k.wc[0] === wc[0] && k.wc[1] === wc[1])));
  if (cap > 1 && fresh && k.n < cap - 1 && on) { k.n++; return true; }
  g[slot] = { n: 0, w, h, wc: wc ? [wc[0], wc[1]] : null };
  return false;
}
// The bay's retained groups go with the street kit's sets as kept arrays (bayCasterSplit).
const propCasters = (cam, camAt, cssH, dpr, opts, bay = bayCasterSplit(opts.bay)) => ({
  solids: [bay.loose, opts.fauna, (opts.bay && opts.bay.fades) || null],
  kept: bay.kept, wc: bay.wc,
  strokes: cam.FL > 0 ? { runs: strokeRuns(opts.strokes, cam.ox || 0, cam.oy || 0), vp: viewProjMatrix(camAt, cssH), FL: cam.FL * (dpr || 1) } : null,
});

// What the street-lamp maps get (gl/lampshadow.js, RENDER_TUNE.glLampShadow), or null when off.
// ⚠ THE LAMPS COME FROM THE LIST THE ROAD'S POOL READS THIS FRAME (the grid's when it's on, else the
// slots), because the shader takes each one's shadow back out of that sum: a lamp picked from any
// other list could take out light that was never put in. Night only, as the pool is.
function lampShadowFor(cam, camAt, cssH, dpr, opts, poolList) {
  const k = opts.glLampShadow || 0;
  if (!(k > 0) || !(opts.glPool > 0) || !((opts.night || 0) > 0.01) || !poolList || !poolList.length) return null;
  const lamps = pickShadowLamps(poolList, eyePos(camAt));
  return lamps.length ? { lamps, k, casters: propCasters(cam, camAt, cssH, dpr, opts) } : null;
}

// Baked per-vertex AO for concave geometry (recesses, sill undersides, inner corners), which the
// height term `RENDER_TUNE.glAO` can't see. Paid once per model inside the tileMesh memo.
// Samples a hemisphere against the same solid CFIT uses (`modelSolid`).
const AO_DIRS = (() => {
  // Fixed angles, never random: the bake must be deterministic for `models:diff`.
  const out = [[0, 0, 1]];
  for (const [tilt, n] of [[0.62, 4], [1.05, 4]]) {
    const st = Math.sin(tilt), ct = Math.cos(tilt);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (tilt > 1 ? Math.PI / 4 : 0);
      out.push([Math.cos(a) * st, Math.sin(a) * st, ct]);
    }
  }
  return out;
})();
// Two reaches in tiles (a wall is 0.88 across), so deep corners read darker than touching ones.
const AO_REACH = [0.05, 0.14];
// Sample start offset off the surface: trim stands proud by only `FACE_EPS`, and without this it bakes black.
const AO_BIAS = 0.006;

export function bakeFaceAO(faces, solid) {
  // A face whose box, grown by the reach, misses every segment box is open and needs no solid() call.
  // ⚠ Segment boxes are conservative (modelSolid); an under-sized one would bake a corner open.
  const REACH = AO_REACH[AO_REACH.length - 1] + AO_BIAS;
  // Samples test only the segments in range. ⚠ Never skip a face's own host: a face inside a larger
  // box really is occluded by it.
  // ⚠ `near` is null, never [], without bounds: an empty list means test nothing, baking all open.
  const near = solid.bounds ? [] : null;
  const bounds = solid.bounds || null;
  const anyNear = (f) => {
    if (!bounds) return true;          // no bounds: `near` is null and the full scan runs
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const q of f.p) {
      if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0];
      if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
      if (q[2] < z0) z0 = q[2]; if (q[2] > z1) z1 = q[2];
    }
    x0 -= REACH; x1 += REACH; y0 -= REACH; y1 += REACH; z0 -= REACH; z1 += REACH;
    near.length = 0;
    for (let i = 0; i < bounds.length; i++) {
      const b = bounds[i];
      if (b.x1 >= x0 && b.x0 <= x1 && b.y1 >= y0 && b.y0 <= y1 && b.z1 >= z0 && b.z0 <= z1) near.push(i);
    }
    return near.length > 0;
  };
  // One face's occlusion off the side `n` looks to, and its mean.
  let mean = 1;
  const aoOff = (f, n) => {
    // ⚠ The seed axis must not be parallel to n, or every sample collapses to a uniform grey.
    const ax = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    let tx = [n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2], n[0] * ax[1] - n[1] * ax[0]];
    const tl = Math.hypot(tx[0], tx[1], tx[2]) || 1;
    tx = [tx[0] / tl, tx[1] / tl, tx[2] / tl];
    const ty = [n[1] * tx[2] - n[2] * tx[1], n[2] * tx[0] - n[0] * tx[2], n[0] * tx[1] - n[1] * tx[0]];
    const ao = fewFloats(f.p.length);
    let sum = 0;
    for (let v = 0; v < f.p.length; v++) {
      const q = f.p[v];
      let hits = 0, taken = 0;
      for (const d of AO_DIRS) {
        const wx = tx[0] * d[0] + ty[0] * d[1] + n[0] * d[2];
        const wy = tx[1] * d[0] + ty[1] * d[1] + n[1] * d[2];
        const wz = tx[2] * d[0] + ty[2] * d[1] + n[2] * d[2];
        for (let r = 0; r < AO_REACH.length; r++) {
          const R = AO_REACH[r];
          taken++;
          if (solid(q[0] + n[0] * AO_BIAS + wx * R, q[1] + n[1] * AO_BIAS + wy * R,
                    q[2] + n[2] * AO_BIAS + wz * R, near)) hits++;
        }
      }
      ao[v] = taken ? 1 - hits / taken : 1;
      sum += ao[v];
    }
    mean = sum / f.p.length;
    return ao;
  };
  for (const f of faces) {
    // ⚠ A CURVED SKIN OVER A STEPPED ENVELOPE IS INSIDE ITS OWN SOLID. The Coliseum's dome is laid
    // over boxes that top out at the highest point under them, so most of it sat inside and baked
    // dark in a grid of the boxes' edges. Its faces say so (`noAO`) and stay open.
    if (f.ownAO) { f.ao = f.ownAO; continue; }               // a statue brings its own, baked with its mesh
    if (f.noAO || !anyNear(f)) { f.ao = null; continue; }   // fills `near` with the segments in range
    const n = f.n && (f.n[0] || f.n[1] || f.n[2]) ? f.n : [0, 0, 1];
    f.ao = aoOff(f, n);
    // ⚠ TRIM'S CORNERS RUN EITHER WAY ROUND (a flat fill never cared), so a third of it looked into its own wall and
    // baked dark. The open side is the outside: look both ways, keep the lighter, and turn the normal to match.
    if (f.trim > 0 && mean < 0.999) {
      const m0 = mean, back = [-n[0], -n[1], -n[2]], ao = aoOff(f, back);
      if (mean > m0 + 1e-6) { f.ao = ao; f.n = back; if (f.edge) f.edge = faceEdges(f); }
    }
  }
}

// A FACE'S FEW FLOATS OUT OF A SHARED BLOCK (2026-12-25). A Float32Array of its own is an ArrayBuffer of its own, and
// the city's faces had 270,000 of them, more bookkeeping than numbers: 150,000 of 16 floats are 63 MB so and 34 MB out
// of blocks, and quicker made. ⚠ Never post one of these to a thread: a clone takes its whole block with it.
let FLOATS = null, floatsAt = 0;
function fewFloats(n) {
  if (!FLOATS || floatsAt + n > FLOATS.length) { FLOATS = new Float32Array(Math.max(n, 16384)); floatsAt = 0; }
  return FLOATS.subarray(floatsAt, floatsAt += n);
}

// Shading bevel as a distance field: normals tilt near a face's edges, no vertex moves, so CFIT,
// the occluder hull and shadows see nothing and the face budget ('gl:mesh') is untouched.
// ⚠ The field is exactly linear, so barycentric interpolation reproduces it; bilinear would crease.
// ⚠ The tangent frame must match the shader's exactly (they're commented as a pair).
// Returns [d(-T), d(+T), d(-B), d(+B)] per vertex, or null for a non-quad (null means no bevel).
export function faceEdges(face) {
  const p = face.p;
  if (!p || p.length !== 4) return null;
  const nn = face.n;
  const n = (nn && (nn[0] || nn[1] || nn[2])) ? nn : [0, 0, 1];
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  const nx = n[0] / nl, ny = n[1] / nl, nz = n[2] / nl;
  // cross([0,0,1], n), normalised, with the shader's fallback for a horizontal face.
  let tx = -ny, ty = nx, tz = 0;
  const tl = Math.hypot(tx, ty, tz);
  if (tl > 0.001) { tx /= tl; ty /= tl; tz /= tl; } else { tx = 1; ty = 0; tz = 0; }
  // cross(n, T)
  const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
  const u = new Array(4), v = new Array(4);
  for (let i = 0; i < 4; i++) {
    const q = p[i];
    u[i] = q[0] * tx + q[1] * ty + q[2] * tz;
    v[i] = q[0] * bx + q[1] * by + q[2] * bz;
  }
  const u0 = Math.min(u[0], u[1], u[2], u[3]), u1 = Math.max(u[0], u[1], u[2], u[3]);
  const v0 = Math.min(v[0], v[1], v[2], v[3]), v1 = Math.max(v[0], v[1], v[2], v[3]);
  // ⚠ A degenerate quad gets no bevel: dividing by zero would hand the shader a NaN normal.
  if (!(u1 - u0 > 1e-6) || !(v1 - v0 > 1e-6)) return null;
  // ⚠ It must be a true rectangle: distances are to the bounding box, which matches the edges only
  // for a rectangle (a diagonal strut's box is far larger). Area equal to width times height rejects
  // everything else.
  let area = 0;
  for (let t = 1; t + 1 < 4; t++) {
    const a = p[0], b = p[t], c = p[t + 1];
    const ax2 = b[0] - a[0], ay2 = b[1] - a[1], az2 = b[2] - a[2];
    const bx2 = c[0] - a[0], by2 = c[1] - a[1], bz2 = c[2] - a[2];
    area += 0.5 * Math.hypot(ay2 * bz2 - az2 * by2, az2 * bx2 - ax2 * bz2, ax2 * by2 - ay2 * bx2);
  }
  const box = (u1 - u0) * (v1 - v0);
  if (!(Math.abs(box - area) <= box * 1e-4)) return null;
  const out = fewFloats(16);
  for (let i = 0; i < 4; i++) {
    out[i * 4] = u[i] - u0;       // toward -T
    out[i * 4 + 1] = u1 - u[i];   // toward +T
    out[i * 4 + 2] = v[i] - v0;   // toward -B
    out[i * 4 + 3] = v1 - v[i];   // toward +B
  }
  return out;
}

// Normal lean across the chamfer. Not a knob: the width is the tuned size.
const BEVEL_TILT = 1.0;

// Bright-pass gain on additive sprites. Not a player knob (bloom strength is).
// ⚠ Keep at 1: scaling a soft glow pushes its whole shoulder past white into a flat disc, and from
// the air overlapping `drawCityBloom` halos became a haze. Measure from the air ('peak()', '__glHdr()').
const EMISSIVE_GAIN = 1;

// Added (not multiplied) past white on quads declared emissive (lit neon faces), so a full one ends
// at 1 + this. Safe here because sign strokes are hard-edged; kept apart from EMISSIVE_GAIN.
// ⚠ Past ~0.9 the lettering's white core blooms into its board and stops reading as words.
const SIGN_EMISSIVE_GAIN = 0.9;

const HDR_TUNE = {
  // Over one is emitting. Lower thresholds picked up road markings, not lights.
  threshold: 1.0,
  // Shoulder width, so a surface crossing the threshold doesn't pop into bloom between frames.
  knee: 0.4,
};

// Screen-space AO, in tiles (view space is metric).
// ⚠ Keep the radius small: it's for the gap between two buildings (a wall is 0.88 tiles). Larger
// turns into a grey vignette that follows the camera.
const SSAO_TUNE = {
  radius: 0.5,
  // Min depth in front, in tiles, before a sample occludes; stops a flat wall banding itself.
  bias: 0.02,
};

// ⚠ There's deliberately no per-vertex emission channel; it was built and moved nothing.
// See docs/reference/glass-notes.md#no-emission-channel

// The district a GL cell stands in, as `setTilePlace` wants it; shared by the day and night captures.
// ⚠ It carries a venue's game night and roof (`vl`, `vr`, `vrm`), or the mesh bakes an unlit,
// roofless park. `mesh` makes the arm draw the keyed state, not a moving roof's position.
const placeOf = (it) => {
  const p = { biome: it.c && it.c.biome, wx: it.wx, wy: it.wy, vl: it.c && it.c.vl };
  if (isVenue(it.c)) Object.assign(p, venueState(it.wx, it.wy, it.c), { mesh: 1 });
  // The service state the key names (windshield.js `berthServiceOpen` reads it during a capture).
  p.svc = serviceOpenAt(it) ? 1 : 0;
  return p;
};

// Per-cells-array cache of tileMesh lookups for the skyline strip, which reads them every frame.
// ⚠ THE LAST FEW CELLS ARRAYS ONLY (2026-12-18). It was a WeakMap on the array, and something keeps old windows' arrays
// alive, so it held 11 windows' faces: 294 tiles and 99 MB in the street's build worker, the meshes the mesh cache had
// already let go of (meshSweep). A frame reads this frame's cells; a scene or two drawn in turn each keep theirs.
const SKY_FACES = new Map(), SKY_KEEP = 3;
function skylineFaces(deps, cells) {
  let m = SKY_FACES.get(cells);
  if (m) { SKY_FACES.delete(cells); SKY_FACES.set(cells, m); }
  else {
    while (SKY_FACES.size >= SKY_KEEP) SKY_FACES.delete(SKY_FACES.keys().next().value);
    m = new Map(); SKY_FACES.set(cells, m);
  }
  // ⚠ A frame that captures a few ms at a time (glBakeBudget) reads only what's captured already: asking for the rest here
  // captured every one of them in this frame. `left` has the strip built again next frame, when more of them are in.
  const of = (it) => {
    let f = m.get(it);
    if (f !== undefined) return f;
    if (BAKE_BUDGET_MS > 0 && !meshReady(deps, it)) { of.left = true; return null; }
    m.set(it, f = tileMesh(deps, it));
    return f;
  };
  of.left = false;
  return of;
}
// Whether this frame is GLASS Lite's, set by glWorldPass before any tileMesh call it makes.
let LITE_FRAME = false;
// GLASS 2 Full's ring (windshield.js liteNear): only tiles further than LITE_R from LITE_C take the bake. 0 is every tile.
let LITE_R = 0, LITE_C = 0;
// RENDER_TUNE.liteLod: a baked tile further than LOD_R tiles from the ring's centre takes the coarse faces (gl/lite.js). 0 is off.
let LOD_R = 0, LOD_CX = 0, LOD_CY = 0;
// ── THE RING'S CENTRE FOLLOWS THE EYE (RENDER_TUNE.lodEye, 2026-12-29) ──
// It was the window's centre, and on foot the window waits until you're 18 tiles off it (freelook-view.js RECENTER_R). From
// 9 tiles out the building beside you was past the ring, and its window frames, sills and arches went. The centre is now
// kept on the scene and moves to the eye's own tile once the eye is more than `step` tiles from it, so walking to and fro
// over a tile's edge moves nothing. A move is a change of detail, which massStep packs a few buildings a frame.
// ⚠ Only a frame that builds moves it (`moves`): a redraw draws the last build's mass, whose key names its ring.
// The far ring (farLod) stays on the window's centre, where it never comes nearer than 8 tiles to the eye.
function ringCentre(g, cam, wcx, wcy, step, moves) {
  if (!(step > 0) || !cam) { g.lodC = null; LOD_CX = Math.round(wcx); LOD_CY = Math.round(wcy); return; }
  if (moves || !g.lodC) {
    const e = eyePos(cam), x = wcx + e[0] + (cam.ox || 0), y = wcy + e[1] + (cam.oy || 0), c = g.lodC;
    if (!c || Math.max(Math.abs(x - c[0]), Math.abs(y - c[1])) > step) g.lodC = [Math.round(x), Math.round(y)];
  }
  LOD_CX = g.lodC[0]; LOD_CY = g.lodC[1];
}
// A model row's `fine` keeps the building out of it, for one whose small faces aren't trim; farLod still has it.
const lodTile = (it) => LOD_R > 0 && LITE_FRAME && !(it.m && it.m.fine) && Math.max(Math.abs(it.wx - LOD_CX), Math.abs(it.wy - LOD_CY)) > LOD_R;
// RENDER_TUNE.farLod: further than FAR_R tiles from the window's centre a building is its simple LOD, the faces of at least
// FAR_A square tiles (farFaces), whether its faces came from the bake or a capture. 0 is off.
let FAR_R = 0, FAR_A = 3e-3, FAR_CX = 0, FAR_CY = 0;
const farTile = (it) => FAR_R > 0 && Math.max(Math.abs(it.wx - FAR_CX), Math.abs(it.wy - FAR_CY)) > FAR_R;
// A face's area in square tiles (its polygon's, by the cross products off its first corner).
function polyArea(p) {
  let x = 0, y = 0, z = 0;
  const a = p[0];
  for (let k = 1; k + 1 < p.length; k++) {
    const b = p[k], c = p[k + 1];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    x += uy * vz - uz * vy; y += uz * vx - ux * vz; z += ux * vy - uy * vx;
  }
  return Math.hypot(x, y, z) / 2;
}
// A building's simple LOD: its faces less the ones under FAR_A, kept per face list (and per area) so a tile shares it
// with every other tile of the same model. A sculpted face (`vn`) is part of a curved surface and always stays, as in
// Lite's coarse set. ⚠ What goes is relief on a wall or a roof still drawn (sills, frames, ledges, small boxes), so a
// building far off keeps its outline and its colour; at the measured 3e-3 it's 2% of the surface and 55% of the triangles.
const FAR_FACES = new WeakMap();
function farFaces(faces) {
  let m = FAR_FACES.get(faces);
  if (m && m.a === FAR_A) return m.f;
  const f = faces.filter((q) => q.vn || !q.p || polyArea(q.p) >= FAR_A);
  const out = f.length < faces.length ? f : faces;
  if (out !== faces) { out.avgRgb = faces.avgRgb; out.topZ = faces.topZ; }
  FAR_FACES.set(faces, { a: FAR_A, f: out });
  return out;
}
const liteTile = (it) => !LITE_R || Math.max(Math.abs(it.wx - Math.floor(LITE_C / 1e5)), Math.abs(it.wy - LITE_C % 1e5)) > LITE_R;
// The GLASS Lite bake (scripts/lite/bake.mjs) builds a tile's faces with this, the function the pass
// uses, and stores them with the tile's meshParams so the pass only takes them for the same build.
export const meshParamsOf = (it) => meshParams(it);
export function captureTileMesh(deps, it) {
  const was = LITE_FRAME;
  LITE_FRAME = false;
  // (every face: the bake stores a building whole, whatever ring the last frame left set)
  try { return tileMeshAll(deps, it); } finally { LITE_FRAME = was; }
}
function tileMesh(deps, it) {
  const faces = tileMeshAll(deps, it);
  return farTile(it) ? farFaces(faces) : faces;
}
// Whether tileMesh has this tile's faces to hand, from the bake or an earlier capture.
function meshReady(deps, it) {
  const k = meshParams(it);
  return !!meshCache.get(it.m)?.has(k) || !!(LITE_FRAME && deps.bakedFaces && liteTile(it) && deps.bakedFaces(it, k, lodTile(it)));
}
function tileMeshAll(deps, it) {
  // GLASS Lite: the bake's faces for this tile, already in the shape this function returns, when the
  // bake holds the tile built exactly this way (its meshParams). Anything else is captured as usual.
  if (LITE_FRAME && deps.bakedFaces && liteTile(it)) { const bf = deps.bakedFaces(it, meshParams(it), lodTile(it)); if (bf) return bf; }
  let byParam = meshCache.get(it.m);
  if (!byParam) { byParam = new Map(); meshCache.set(it.m, byParam); }
  MESH_ALL.add(byParam);
  const k = meshParams(it);
  let faces = byParam.get(k);
  if (faces) faces.meshAt = MESH_GEN;   // (not `at`, which is the array's own method)
  if (!faces) {
    let mesh;
    try { mesh = deps.captureModelMesh(it.m, { fh: it.fh, h: it.h, seed: it.seed, E: it.E, place: placeOf(it) }); } catch { mesh = []; }
    // A second capture at night, colour only: under GLASS 2 the mesh is the only source of trim
    // appearance, so without it lit bays and shopfronts stay at noon. Geometry matches face for face.
    // ⚠ Indexed, not matched: a face count that varies by hour would swap colours, so a length
    // mismatch drops it (and `gl:mesh` fails).
    let night = null;
    try { night = deps.captureModelMesh(it.m, { fh: it.fh, h: it.h, seed: it.seed, E: it.E, night: 1, place: placeOf(it) }); } catch { night = null; }
    if (night && night.length !== mesh.length) night = null;
    faces = mesh.map((f, i) => {
      const day = f.rgbOverride || deps.palette.get(f.pal) || [120, 126, 134];
      const nf = night && night[i];
      const nrgb = nf && (nf.rgbOverride || deps.palette.get(nf.pal) || null);
      // Only a face that changes carries a night colour (see `uploadGroups`).
      const nStore = nrgb && (nrgb[0] !== day[0] || nrgb[1] !== day[1] || nrgb[2] !== day[2]) ? nrgb : null;
      return {
        ...f,
        rgb: day,
        rgbN: nStore,
        uv: faceUVs(f),
        // Edge distances for the shading bevel, paid once per model.
        edge: f.vn ? null : faceEdges(f),   // a sculpture's triangles aren't its edges
        // A lit fill stays a flat one, whatever its part is made of (glass/trim.js).
        trim: f.trim > 0 && !trimIsLight(day, nrgb) ? f.trim : 0,
        // A wall the kit glazed for real samples its palette's bare bake (`markBareWalls`).
        texKey: f.pal ? (f.kind === 'roof' ? 'r:' : 'w:') + f.pal + (f.bare && f.kind !== 'roof' ? TEX_BARE : '') : null,
        // Material family, resolved per model like `texKey`.
        // ⚠ No palette takes 0 (the default facade), never out of range: an out-of-bounds uniform
        // read returns gloss 0 and a mirror-bright specular on all trim. A lit drum names its own (`matId`).
        mat: f.matId != null ? f.matId : f.pal
          ? (f.kind === 'roof'
            ? (deps.roofMaterialId ? deps.roofMaterialId(f.pal) : 0)
            : (deps.wallMaterialId ? deps.wallMaterialId(f.pal) : 0))
          : 0,
      };
    });
    // Height and wall colour for the skyline strip, in the memo since the strip rebuilds every frame.
    // ⚠ Walls only: pale gravel roofs would wash every reflected silhouette grey.
    {
      let r = 0, g2 = 0, b = 0, n = 0, top = -1e9;
      for (const f of faces) {
        for (const p of f.p) if (p[2] > top) top = p[2];
        if (f.kind !== 'wall' || !f.rgb) continue;
        r += f.rgb[0]; g2 += f.rgb[1]; b += f.rgb[2]; n++;
      }
      if (n) faces.avgRgb = [r / n, g2 / n, b / n];
      if (top > -1e8) faces.topZ = top;
    }
    // A model whose shape won't capture gets no AO term rather than a wrong one.
    try {
      const solid = deps.modelSolid && deps.modelSolid(it.m, it.seed, it.fh, it.h);
      if (solid) bakeFaceAO(faces, solid);
    } catch { /* an un-captured shape is not a claim about occlusion */ }
    faces.meshAt = MESH_GEN;
    byParam.set(k, faces); MESH_N++;
  }
  return faces;
}

// `cells` is [{ gx, gy, c, m, fh, h, seed, E }], resolved by drawWorldObjects so the two renderers
// agree. `gx`/`gy` are the tile's place in the map window; the camera's offset is applied below.
//
// Cloud deck: a second pass over the same scene after the world blit. Colour is cleared, depth kept,
// so the cards test against the city (context.drawCloudDeck). Returns null with no scene.
// The sky, drawn before the world pass (gl/sky.js). Null with no scene; the caller paints 2-D.
export function glSkyPass(id, s) {
  const g = scenes.get(id);
  if (!g || !g.view || !g.canvas || !g.view.gl) return null; fitScene(g);
  if (g.view.lost && g.view.lost()) return null;
  // `hold` (windshield.js RENDER_TUNE.skyHold): the sky stays in the canvas, and the world pass draws over it. Only on an
  // offscreen canvas with the float path live, where the world draws into its own target and composites over the canvas.
  const hold = !!(s.hold && g.off && g.view.hdrLive());
  // The far cloud bank's share of the frame first (gl/cloudbank.js, RENDER_TUNE.cloudBank), then the sky that reads it.
  // `s.cloudBank` is the caller's and is written back to: whether it drew, and how much of the sun is showing.
  const bank = s.cloudBank ? timedOn(g.view.gl, 'cloudbank', () => stepCloudBank(g.view.gl, s.cloudBank)) : null;
  const drew = timedOn(g.view.gl, 'sky', () => drawSky(g.view.gl, g.canvas, s, bank));
  if (!drew) return null;
  if (s.cloudBank) { s.cloudBank.drew = drew === 'bank'; s.cloudBank.sunVis = bank ? bank.sunVis : 1; s.cloudBank.hidden = bank ? bank.hidden : null; }
  return hold ? { held: true } : (blitOf(g) || g.canvas);
}

export function glCloudPass(id, cam, cards, opts = {}) {
  const g = scenes.get(id);
  if (!g || !g.view || !g.canvas || !cards || !cards.length) return null; fitScene(g);
  if (g.view.lost && g.view.lost()) return null;
  const dpr = cam && cam.W ? g.canvas.width / cam.W : 1;
  const cssH = opts.cssH || (dpr > 0 ? g.canvas.height / dpr : g.canvas.height);
  // ⚠ The plain camera: cards are camera-relative. Rebind the float target so the city's depth is
  // reachable; a fresh one would put clouds in front of every tower.
  const hdrOn = g.view.beginTarget(opts);
  const n = g.view.drawCloudDeck(cam, cards, cssH, opts);
  if (hdrOn) {
    g.view.composite({
      bloom: opts.glBloom > 0 ? opts.glBloom : 0,
      threshold: HDR_TUNE.threshold, knee: HDR_TUNE.knee,
      tonemap: opts.glTonemap > 0 ? opts.glTonemap : 0,
      exposure: opts.glExposure > 0 ? opts.glExposure : 1,
    });
  }
  return n ? { cards: n, canvas: g.canvas, blit: blitOf(g) } : null;
}

// The deck as a raymarched volume, as glCloudPass. Null means it drew nothing; the caller uses cards.
// A held world's layers over it, and the hand-over (windshield.js overRelease, RENDER_TUNE.overGL): the world pass left
// its picture in the canvas, so this draws what was recorded since on top and hands the canvas over. No fitScene: a
// resize would clear the picture it's here to keep.
// `grade` (windshield.js RENDER_TUNE.gradeGL): the night lift and the region and storm grades as one pass over the canvas
// (gl/grade.js), last, when the frame held is the whole frame from the sky.
export function glOverPass(id, over, grade = null) {
  const g = scenes.get(id);
  if (!g || !g.view || !g.canvas || !g.view.gl) return null;
  if (g.view.lost && g.view.lost()) return null;
  if (over && over.n > 0) timedOn(g.view.gl, 'over', () => drawUnder(g.view.gl, g.canvas, over, true));
  const graded = grade ? timedOn(g.view.gl, 'grade', () => drawGrade(g.view.gl, g.canvas, grade)) : 0;
  return { canvas: g.canvas, blit: blitOf(g), held: true, graded };
}

// The drug effects over the finished frame (gl/altered.js, docs/proposals/altered-states.md). `src` is the view's 2-D
// canvas, everything on it so far; `flat` is a view whose depth isn't the picture's (a seat's cabin, a banked frame).
// Null when it drew nothing, and the picture stands as it was.
export function glAlteredPass(id, src, state, flat = false) {
  const g = scenes.get(id);
  if (!g || !g.view || !g.canvas || !g.view.gl) return null;
  if (g.view.lost && g.view.lost()) return null;
  fitScene(g);
  const depth = !flat && g.alt && g.view.keptDepth ? g.view.keptDepth() : null;
  const drew = timedOn(g.view.gl, 'altered', () => drawAltered(g.view.gl, g.canvas, src, state, depth ? { ...g.alt, depth } : null, id));
  return drew ? { canvas: g.canvas, blit: blitOf(g) } : null;
}

export function glCloudVolPass(id, cam, vol, opts = {}) {
  const g = scenes.get(id);
  if (!g || !g.view || !g.canvas || !g.view.drawCloudVolume || !vol) return null;
  // ⚠ NO fitScene OVER A HELD WORLD: a resize clears the canvas the world is waiting in.
  if (!opts.held) fitScene(g);
  if (g.view.lost && g.view.lost()) return null;
  // a held world (RENDER_TUNE.overGL): what was recorded over it goes on first, the deck composites over both
  if (opts.held && opts.held.n > 0) drawUnder(g.view.gl, g.canvas, opts.held, true);
  // ⚠ A BANKED SEAT'S OVERSCAN, AS worldPassIn TAKES IT. The canvas and the city's depth are the grown frame's, so the deck
  // has to be too: drawn with the plain camera it stopped at the level frame's edges, a straight cut across the sky in a
  // turn, and tested itself against the depth of other pixels (2026-12-29).
  const os = opts.overscan;
  if (os && cam && cam.W > 0) cam = { ...cam, W: cam.W + 2 * os.x, horizonY: cam.horizonY + os.y };
  const dpr = cam && cam.W ? g.canvas.width / cam.W : 1;
  const cssH = opts.cssH ? opts.cssH + (os ? 2 * os.y : 0) : (dpr > 0 ? g.canvas.height / dpr : g.canvas.height);
  const hdrOn = g.view.beginTarget(opts);
  // ⚠ THE CITY'S NEAR PLANE, OR THE DEPTH TEST LIES (2026-12-08). The cloud tests against the depth
  // the world pass wrote, and depth is 1 - 2·near/distance, so a different near plane is a different
  // scale. This camera came without the world's (cam.near), took the 0.06 default against the
  // street's ~0.02, and every cloud read three times nearer than it was: from the street the deck
  // painted over the middle of towers 15 tiles off while one 3 tiles off still stood in front.
  if (g.worldNear > 0 && cam && cam.near !== g.worldNear) cam = { ...cam, near: g.worldNear };
  // opts.blue (RENDER_TUNE.glBlueNoise) reaches the march and the slices through the spread in drawCloudVolume
  const { held, keep, ...volOpts } = opts;   // the volume's own `over` is something else: keeping the target's colour
  const n = g.view.drawCloudVolume(cam, vol, cssH, volOpts);
  if (hdrOn) {
    g.view.composite({
      over: !!held,
      bloom: opts.glBloom > 0 ? opts.glBloom : 0,
      threshold: HDR_TUNE.threshold, knee: HDR_TUNE.knee,
      tonemap: opts.glTonemap > 0 ? opts.glTonemap : 0,
      exposure: opts.glExposure > 0 ? opts.glExposure : 1,
      blue: opts.blue > 0 ? 1 : 0,
    });
  }
  // over a held world the canvas is handed over whatever the deck drew, since the world is in it; `keep` (RENDER_TUNE.gradeGL)
  // leaves it in the canvas for the grades
  if (held && opts.keep) return { cells: n, held: true, kept: true };
  if (held) return { cells: n, canvas: g.canvas, blit: blitOf(g), held: true };
  return n ? { cells: n, canvas: g.canvas, blit: blitOf(g) } : null;
}

// The cabin alone after the world composite (drawInteriorAlone), with the shifted camera.
// Where a point of a room drawn in GLASS is on the scene's picture (gl/interiors.js `project`): frame tiles in, a share
// of the picture out, or null. A page laid on a room's glass in the street view asks (freelook-view.js).
// (the street's worker painting the view, its frame's own matrix: gl/remote-vp.js)
export function glInteriorProject(id, x, y, z) {
  const far = REMOTE_VP.get(id);
  if (far) { const p = projectThrough(far.vp, x - far.o[0], y - far.o[1], z, 1, 1); return { x: p.sx, y: p.sy, f: p.f }; }
  const g = scenes.get(id);
  if (g && (g.paste || g.lean)) { const a = glInteriorVP(id); if (!a || !a.vp) return null; const p = projectThrough(a.vp, x - a.o[0], y - a.o[1], z, 1, 1); return { x: p.sx, y: p.sy, f: p.f }; }
  return g && g.view && g.view.interiorProject ? g.view.interiorProject(x, y, z) : null;
}
// A ROLLED CAMERA'S PICTURE is drawn larger than the frame and turned as it's pasted, so where a point is on the picture
// takes both; and a ship's rooms are tipped for the paint only (freelook-view.js owLean), 'lean' being the map they were
// tipped by, in the window's tiles. Both are matrices, so they go into the one everybody projects through.
export function glInteriorLean(id, map) { const g = scenes.get(id); if (g) g.lean = map || null; }
function pastedVP(g, at) {
  if (!at || !at.vp || !(g.paste || g.lean)) return at;
  let m = Array.from(at.vp);
  if (g.lean) {
    const L = g.lean.slice(), ox = at.o[0], oy = at.o[1];
    L[12] += L[0] * ox + L[4] * oy - ox; L[13] += L[1] * ox + L[5] * oy - oy; L[14] += L[2] * ox + L[6] * oy;
    m = Array.from(mat4Mul(m, L));
  }
  if (g.paste) {
    const { W, H, x, y, roll } = g.paste, c = Math.cos(roll), s = Math.sin(roll), a = 1 + 2 * x / W, b = 1 + 2 * y / H, k = W / H;
    m = Array.from(mat4Mul([c * a, s * a * k, 0, 0, -s * b / k, c * b, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], m));
  }
  return { vp: m, o: at.o };
}
// The matrix the rooms were last drawn with in a street view's context, and the window origin it's about ({ vp, o }), or
// null: a picker over a room walked in GLASS (the kitchen at its hob, freelook-view.js owKitchenMatrices) asks it.
export function glInteriorVP(id) {
  const far = REMOTE_VP.get(id);
  if (far) return far;
  const g = scenes.get(id);
  return g && g.view && g.view.interiorVP ? pastedVP(g, g.view.interiorVP()) : null;
}
// Whether a room's whole mesh is on this view's graphics card and was drawn last frame, not only built (room-interiors.js
// meshReady says that): it goes up in slices over many frames. The street's worker hands a room back on it (freelook-view.js).
export function glInteriorUp(id, key) {
  const g = scenes.get(id);
  return !!(g && g.view && g.view.interiorUp && g.view.interiorUp(key));
}
// The cat layer of a street view's context (gl/cat-layer.js), or null until it's loaded: a room walked in GLASS draws
// its cats into it (freelook-view.js owCatTick).
export function glRoomCats(id) {
  const g = scenes.get(id);
  return g && g.view && g.view.roomCats ? g.view.roomCats() : null;
}
// Whether a street view's close-up figure layer can draw a room's people this frame (gl/street-hd.js roomReady: it loads
// and links in the background, and asking starts it). Until it can, the room keeps the crowd's body for them
// (freelook-view.js owFigTick `figTok`), or a busy room stood empty while the layer linked.
export function glRoomFiguresReady(id) {
  const g = scenes.get(id);
  return !!(g && g.view && g.view.roomFiguresReady && g.view.roomFiguresReady());
}
export function glInteriorPass(id, cam, opts = {}) {
  const g = scenes.get(id);
  if (!g || !g.view || !g.canvas || !g.view.drawInteriorAlone || !cam) return null; fitScene(g);
  if (g.view.lost && g.view.lost()) return null;
  const camAt = (cam.ox || cam.oy) ? { ...cam, fx: (cam.fx || 0) + cam.ox, fy: (cam.fy || 0) + cam.oy } : cam;
  const dpr = cam.W ? g.canvas.width / cam.W : 1;
  const cssH = opts.cssH || (dpr > 0 ? g.canvas.height / dpr : g.canvas.height);
  const n = g.view.drawInteriorAlone(camAt, cssH, opts.under || 0, opts.underD || 0);
  return n ? { faces: n, canvas: g.canvas, blit: blitOf(g) } : null;
}

// glWorldPass's surface-bake budget, ms a frame (0, the default, bakes every surface in the frame it's needed).
// Set by a view that's built where nobody's looking yet (freelook-view.js, the street warmed behind a room).
let BAKE_BUDGET_MS = 0;
const LAYER_CHUNK = 16;   // texture-array layers filled between the budget's clock checks (layerJob)
export function glBakeBudget(ms) { BAKE_BUDGET_MS = ms > 0 ? ms : 0; }

// ── FEEDS ON GLASS'S OWN CONTEXT (gl-core.md phase 6, the TV feed) ─────────────────────────────────────────────
// A feed is another renderer (the ballpark) built on this scene's context and drawn into its own target, so the
// picture is a texture GLASS can sample with no copy through a 2-D canvas. `glSceneGL(id)` hands out the context;
// `glAddFeed(id, fn)` runs `fn(gl, now)` at the start of each of the scene's frames, before GLASS binds anything of
// its own, and returns the call that removes it. A feed that throws is dropped. A feed leaves whatever state it
// likes: GLASS sets what it needs each frame (glparity holds that), which is what this seam is here to find out.
const feeds = new Map();   // scene id -> Set of fn
// Any live scene's context, for a view that stands in front of a paused GLASS (the kitchen, the chem bench) and
// borrows it rather than make its own (core/host.js, core/present.js). Null with no GLASS up.
export function glHostGL() {
  for (const g of scenes.values()) if (g && g.view && g.view.gl && !(g.view.lost && g.view.lost())) return g.view.gl;
  return null;
}
setHostSource(glHostGL);
export function glSceneGL(id) { const g = scenes.get(id); return g && g.view && !(g.view.lost && g.view.lost()) ? g.view.gl : null; }
export function glAddFeed(id, fn) {
  let set = feeds.get(id);
  if (!set) feeds.set(id, (set = new Set()));
  set.add(fn);
  return () => { set.delete(fn); if (!set.size) feeds.delete(id); };
}
export const glFeedStats = { ms: 0, n: 0 };
function runFeeds(id, g) {
  const set = feeds.get(id);
  if (!set || !set.size) return;
  const t0 = performance.now(), gl = g.view.gl;
  for (const fn of [...set]) { try { fn(gl, t0); } catch (e) { console.warn('[glass] a feed failed and was dropped:', e?.message); set.delete(fn); } }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null); gl.useProgram(null);
  glFeedStats.ms = performance.now() - t0; glFeedStats.n = set.size;
}

// RENDER_TUNE.splitHand (glass-120.md phase 5 step 5, on one thread): a frame that builds runs the world pass on a
// scene of its own on a packing GL, and the drawing scene takes its hand and draws the frame as a redraw does. So
// every frame the drawing scene draws is a redraw, and all it has of a build is what a build worker will post it.
// The drawing scene's GPU passes kept between builds (the mirror, the prop and lamp shadow maps) are drawn on the
// frame that takes the hand (`handFrame`), as a build frame draws them. The first frame builds straight, so the
// drawing scene exists.
// (not the atlas or its layers, which only a build reads, or the window key's cache, which holds the build's cells:
// a scene drawn from hands takes the hand's key and never works one out)
const G_HAND = ['wc', 'key', 'epoch', 'matOn', 'surfOn', 'lite', 'liteSig', 'anchor', 'atlasKey', 'atlasEKey', 'faces', 'litCands', 'tubeCands', 'shipSplit'];
export const handStats = { takes: 0, ms: 0, builds: 0, cloned: 0, uncloned: 0, why: {}, drawnBuilds: 0, redrawWould: {} };
// splitHand 3: the drawn scene is also handed empty lists in place of the build's (the cells, the sinks), as a render
// worker would have them, so whatever it still reads of a build draws nothing and shows in a picture.
const HAND_LISTS = ['sprites', 'strokes', 'decals', 'curtain', 'scatter', 'ground', 'bay', 'ship', 'fauna'];
const bare = (opts) => { const o = { ...opts }; for (const k of HAND_LISTS) if (o[k]) o[k] = []; return o; };
// The mirror's cloud cards, built as the mirror is drawn (windshield.js CARDS_LATER, RENDER_TUNE.cardsLazy), once a frame.
// A throw leaves the sink as it stands: a puddle without its clouds for a frame, not a frame without a puddle.
// A camera that sees `g` more of the screen's width and height on each side, about the same middle: its clip x and y are
// those of `cam` times 1 / (1 + g), focal lengths and principal point alike (camera.js projMatrix). For the mirror's guard band.
export function mirrorGuard(cam, H, g) {
  const s = 1 / (1 + g);
  return { ...cam, FL: cam.FL * s, depth: cam.depth * s, horizonY: H * 0.5 * (1 - s * (1 - 2 * cam.horizonY / H)) };
}
function mirrorCards(opts) {
  const f = opts.cloudsLater;
  if (typeof f !== 'function') return;
  opts.cloudsLater = null;
  try { f(); } catch (e) { console.error('[glass] the mirror\'s cloud cards threw', e); }
}
export function glWorldPass(id, host, cells, cam, deps, opts = {}) {
  const D = scenes.get(id);
  // 4, the build worker's (glass/foot-build-worker.js): the build on a packing GL only, made into a hand to post, drawn nowhere
  if (opts.splitHand === 4 && opts.splitFrame === 'build') {
    const pid = id + '#build', t0 = performance.now();
    worldPassIn(pid, host, cells, cam, deps, { ...opts, glPack: 1, skyHeld: false, glTransfer: 0 });
    handStats.builds++;
    const P = scenes.get(pid), t1 = performance.now();
    const plain = P && P.view ? handPlain(handOf(P), handStats.why) : null;
    handStats.buildMs = t1 - t0; handStats.plainMs = performance.now() - t1;
    return { handOnly: true, hand: plain };
  }
  // 5, the drawing side of it (foot-worker.js): every frame a redraw from the posted hand it's given (`remote`), taken
  // when it's new (`handIn`, its images put back), with no lists and no cells of its own
  if (opts.splitHand === 5 && opts.remote) {
    const o = opts.handIn && opts.handIn.length ? { ...opts, handFrame: 1, handIn: opts.handIn.map((x) => handBack(x.hand, x.images || [])), handDone: () => { for (const x of opts.handIn) handSpent(x.hand, x.images, x.stay); } } : { ...opts, handIn: null };
    return worldPassIn(id, host, [], cam, deps, bare(o));
  }
  if (!(opts.splitHand > 0 && opts.splitHand < 4 && opts.splitFrame === 'build' && D?.view)) {
    if (opts.splitHand >= 3 && opts.splitHand < 4 && opts.splitFrame === 'redraw' && D?.handed) return worldPassIn(id, host, [], cam, deps, bare(opts));
    return worldPassIn(id, host, cells, cam, deps, opts);
  }
  const pid = id + '#build';
  worldPassIn(pid, host, cells, cam, deps, { ...opts, glPack: 1, skyHeld: false, glTransfer: 0 });
  handStats.builds++;
  const o = { ...opts, splitFrame: 'redraw', handFrame: 1, takeFrom: pid };
  return opts.splitHand >= 3 ? worldPassIn(id, host, [], cam, deps, bare(o)) : worldPassIn(id, host, cells, cam, deps, o);
}
// The build worker's fresh start (windshield.js handReset): its packing scenes go, so the next hand is a whole one
export function handResetScenes() { for (const k of [...scenes.keys()]) if (k.endsWith('#build')) scenes.delete(k); }
// A build scene's hand: its view's, and the world pass's own state from it (G_HAND)
function handOf(P) {
  const h = { view: P.view.hand(), g: {} };
  for (const k of G_HAND) h.g[k] = P[k];
  // of the ship's split, only what a redraw sends again (the own ship's and the cabin's faces); the rest went
  // into the solids' hand
  if (P.shipSplit) h.g.shipSplit = { own: P.shipSplit.own, room: P.shipSplit.room };
  // the window's key (tens of KB of text) as a number that changes when it does: the drawing side only holds it
  if (P.key !== P.keyWas) { P.keyWas = P.key; P.keyNo = (P.keyNo || 0) + 1; }
  h.g.key = P.keyNo;
  return h;
}
function worldPassIn(id, host, cells, cam, deps, opts = {}) {
  { const g0 = scenes.get(id); if (g0) { const o = opts.overscan; g0.paste = o && o.roll && cam && cam.W > 0 ? { W: cam.W, H: opts.cssH || host.height * cam.W / host.width, x: o.x || 0, y: o.y || 0, roll: o.roll } : null; } }
  // ⚠ A BANKED SEAT'S OVERSCAN (opts.overscan, CSS px each side). The picture is pasted under the
  // seat's bank rotation, so a screen-sized frame leaves the rotated corners bare. The frame grows by
  // the pad with the principal point moved with it, so the middle of it is the same picture and
  // windshield.js pastes it back offset by the pad. Every screen-space number moves together here.
  const os = opts.overscan;
  if (os && cam && cam.W > 0 && (os.x > 0 || os.y > 0)) {
    const k = host.width / cam.W, ox = os.x || 0, oy = os.y || 0;
    host = { id: host.id, width: Math.round(host.width + 2 * ox * k), height: Math.round(host.height + 2 * oy * k) };
    cam = { ...cam, W: cam.W + 2 * ox, horizonY: cam.horizonY + oy };
    const f = opts.floor;
    opts = { ...opts, cssW: (opts.cssW || cam.W - 2 * ox) + 2 * ox, cssH: opts.cssH ? opts.cssH + 2 * oy : opts.cssH,
      floor: f ? { ...f, cx: (f.cx || 0) + ox, horizonY: (f.horizonY || 0) + oy, viewH: host.height } : f };
  }
  const W = host.width, H = host.height;
  // ⚠ The canvas is device pixels and the camera CSS pixels; the projection needs camera units
  // (cssH), the viewport device pixels. Invisible at dpr 1, which is every test canvas.
  const dpr = cam && cam.W ? W / cam.W : 1;
  const cssH = opts.cssH || (dpr > 0 ? H / dpr : H);
  // ⚠ The near plane is resolved once and stamped on `cam`: every pass shares one depth buffer, and
  // two near planes read as z-fighting. See `nearFor`.
  // Underwater (plugins/submersible): the eye goes below the surface; floor, roads and mirror drop,
  // the seabed replaces them, the rest fogs to water. ⚠ Rides FLOOR_STATE, not a new opts key.
  const SUB = opts.floor && opts.floor.sub > 0 ? opts.floor.sub : 0;
  const SUBSCENE = opts.floor ? opts.floor.subScene : null;
  if (opts.floor && opts.floor.camEH != null && cam) cam = { ...cam, EH: opts.floor.camEH };
  if (SUB && cam) {
    // ⚠ Fog to the horizon colour, not the water's base colour, or hulls show as pale ghosts.
    const wc = (SUBSCENE && SUBSCENE.horizon) || [0.03, 0.14, 0.18];
    const far = (SUBSCENE && SUBSCENE.fogFar) || 3.6;
    // Above-surface layers are emptied (not skipped) so each still runs its bookkeeping.
    // ⚠ Eased over the first metre (about 0.14 tiles), never switched; lights go at half-way.
    const fk = Math.min(1, SUB / 0.14);
    opts = { ...opts, fogBand: { col: wc, amt: 0.35 + 0.65 * fk, near: 0.2, far: far + (1 - fk) * 30 }, glMirror: 0, glFogH: 0,
      ...(fk > 0.5 ? { sprites: [], curtain: [], decals: [], strokes: [], scatter: [] } : null) };
  } else if (opts.floor && (opts.floor.dunkFog ?? opts.floor.seaUnder) > 0.01 && cam) {
    // A wave over a low camera (glSeaDunk): fog closes the view so the city isn't seen through water.
    const b = opts.floor.seaBody || [0.05, 0.25, 0.32];
    const wc = [b[0] * 0.6, b[1] * 0.6, b[2] * 0.6];
    // Eased by windshield.js (SUB_FX.fog).
    const fk = Math.min(1, opts.floor.dunkFog ?? 1);
    opts = { ...opts, fogBand: { col: wc, amt: fk, near: 0.2, far: 3.6 + (1 - fk) * 30 }, glMirror: 0, glFogH: 0 };
    if (fk > 0.5) opts = { ...opts, sprites: [], curtain: [], decals: [], strokes: [], scatter: [] };
  }
  // ⚠ No waterline shading with the eye underwater: it painted the hull one teal silhouette. The band
  // fog does the distance; she gets the water tint and caustics (uUnder).
  const SOLID_WATER = SUB ? { under: Math.min(1, SUB / 0.14), underD: SUB * 7 } : { water: opts.ownWater };
  // A view may bring the plane in further (cam.nearMax, makeCam): a walker's eye meets people at arm's length. Or hold it
  // out (cam.nearMin): a telescope sees nothing nearer than it can focus.
  if (cam) { cam.near = nearFor(cam, cssH, opts.nearFit == null ? 1 : opts.nearFit); if (cam.nearMax > 0) cam.near = Math.min(cam.near, cam.nearMax); if (cam.nearMin > 0) cam.near = Math.max(cam.near, cam.nearMin); }
  setJitter(0, 0);
  if (!W || !H) return null;
  // `skyHeld` (windshield.js RENDER_TUNE.skyHold): the sky is waiting in the canvas, and the world composites over it. Where
  // it can't (a resize clears the canvas, and off the float path the world draws straight into it), the sky is handed back
  // first as `skyBack`, and pasted before the world.
  const g0 = opts.skyHeld ? scenes.get(id) : null;
  const skyBack = g0 && g0.canvas && (g0.canvas.width !== W || g0.canvas.height !== H || !(g0.view && g0.view.hdrLive()) || opts.glTaa > 0) ? blitOf(g0) : null;
  const keepSky = !!(g0 && g0.canvas && !skyBack);
  const g = sceneGL(id, W, H, opts.msaa == null ? 1 : opts.msaa, opts.glTransfer > 0, opts.glAtlasArray, opts.glPack > 0);
  // ⚠ THE ARENA'S PAGE SIZE BEFORE ANY HAND IS TAKEN. A change of size drops the arena (gl/solids.js setPage), and set
  // after the take it dropped what the first hand had just filled, its reserved room too. The build's half goes on as if
  // that room were there, so every later write was refused: no vehicle on foot had a hull, only its lamps and fan rings,
  // until the arena was next packed or moved (2026-12-23).
  if (g && g.view && g.view.setArenaPage) g.view.setArenaPage(opts.glArenaPage);
  // The drawing half takes the build's hand before it draws (glWorldPass's splitHand)
  if (g && g.view && opts.takeFrom) {
    const P = scenes.get(opts.takeFrom), t0 = performance.now();
    if (P && P.view) cpuMark('w:take', () => {
      let h = handOf(P);
      // splitHand 2: the hand as a worker would post it, through a structured clone with its images set beside it.
      // What won't clone is counted by where it is (handStats.why), and that frame takes the hand as it stands.
      if (opts.splitHand >= 2) { const c = handClone(h, handStats.why); if (c) { h = c; handStats.cloned++; } else handStats.uncloned++; }
      g.view.take(h.view); for (const k of G_HAND) g[k] = h.g[k];
      g.handed = true;
    });
    handStats.takes++; handStats.ms = performance.now() - t0;
  }
  // a hand posted from the build worker (splitHand 5), plain already and its images back in it
  if (g && g.view && opts.handIn) {
    const t0 = performance.now();
    cpuMark('w:take', () => { for (const h of opts.handIn) { g.view.take(h.view); for (const k of G_HAND) g[k] = h.g[k]; } g.handed = true; opts.handDone?.(); });
    handStats.takes++; handStats.ms = performance.now() - t0;
  }
  // The plane the city's depth was written with, for the passes that test against it later in the
  // frame from a camera object of their own (glCloudVolPass).
  if (g && cam) g.worldNear = cam.near;
  // No WebGL2, or the context was lost: return null (the caller already suppressed the 2-D mass).
  // ⚠ Release the scene, don't just delete it, or recovery runs the page out of contexts.
  if (!g.view) { glDisposeScene(id); return null; }
  if (g.view.lost && g.view.lost()) { glDisposeScene(id); return null; }
  // The wet road's and the sea's sky from the held sky (gl/sky-strip.js, `skyStripGL` in place of the 2-D strip), with the
  // layers under the world on it first, as the 2-D strip has them painted on; they aren't drawn again below.
  let underDone = false, stripGL = null;
  if (keepSky && opts.skyStripGL && opts.glMirrorSky !== 0 && g.view.gl) {
    if (opts.under && opts.under.n > 0 && g.view.hdrLive() && !(opts.glTaa > 0)) { drawUnder(g.view.gl, g.canvas, opts.under, true); underDone = true; }
    stripGL = skyStripFromCanvas(g.view.gl, g.canvas, opts.skyStripGL.band * g.canvas.height / opts.skyStripGL.h);
  }
  const skyStripSrc = stripGL || opts.skyStrip;
  runFeeds(id, g);
  // Bench profiling: with `window.__glPT` set, each view method's CPU time accumulates in it by name.
  if (typeof window !== 'undefined' && window.__glPT && !g.view.__timed) {
    g.view.__timed = true;
    for (const k of Object.keys(g.view)) {
      const fn = g.view[k];
      if (typeof fn !== 'function' || k === 'lost') continue;
      g.view[k] = function (...a) {
        const T = window.__glPT; if (!T) return fn.apply(this, a);
        const t0 = performance.now();
        try { return fn.apply(this, a); } finally { T[k] = (T[k] || 0) + performance.now() - t0; }
      };
    }
  }

  // massKeep (see uploadKept in context.js): positions are world tiles less an anchor (g.anchor);
  // the shader adds anchor less this window's centre. Re-anchored with a full build past MASS_REANCHOR.
  const keepM = opts.massKeep > 0 && !!g.view.uploadKept;
  // (a scene drawn from hands takes the window's centre the build worked out: it may have no cells to read it from)
  const c0 = cells[0], WC = g.handed && opts.splitFrame === 'redraw' && g.wc ? g.wc : c0 ? [c0.wx - c0.gx, c0.wy - c0.gy] : [0, 0];
  const wcx = WC[0], wcy = WC[1];
  g.wc = WC;
  // Set before the key, which says which tiles are coarse (tileKeyOf), so a tile crossing the ring rebuilds its group.
  LITE_FRAME = opts.lite > 0 && !!deps.bakedFaces;
  LOD_R = LITE_FRAME ? Math.max(0, opts.liteLod || 0) : 0; ringCentre(g, cam, wcx, wcy, opts.lodEye || 0, opts.splitFrame !== 'redraw');
  FAR_CX = Math.round(wcx); FAR_CY = Math.round(wcy);
  FAR_R = Math.max(0, opts.farLod || 0); FAR_A = opts.farLodArea > 0 ? opts.farLodArea : 3e-3;
  // A frame that only redraws has the build's own cells, so it takes the key the build worked out from them
  // (`__raw`: the list under scripts/perf/split-reads.mjs's read trap).
  const cellsId = (cells && cells.__raw) || cells;
  // A scene drawn from hands (splitHand) never builds its mass: its key is the last hand's, and it reads no cell.
  const key = g.handed && opts.splitFrame === 'redraw' ? g.key
    : opts.splitFrame === 'redraw' && g.cellsKey && g.cellsKey.cells === cellsId && g.cellsKey.keepM === keepM ? g.cellsKey.key : windowKey(cells, keepM);
  if (!g.handed) g.cellsKey = { cells: cellsId, keepM, key };
  if (!keepM) g.anchor = null;
  if (CHURN) for (const it of cells) {
    const n = it.c.bn || it.c.bt || '?';
    let set = CHURN.get(n); if (!set) CHURN.set(n, set = new Set());
    set.add(meshParams(it));
  }
  // The atlas copies baked textures, which change at dusk steps with no change to the city.
  // ⚠ UNLESS THE SHADER BLENDS THE DUSK (RENDER_TUNE.glDuskGPU): the atlas then holds the day bakes
  // and a night page beside it, the epoch leaves the hour out, and the vertex colours blend by uNB, so
  // the hour through dusk rebuilds nothing. On the old path every one of its 64 steps rebuilt the atlas
  // and the whole mass buffer, a game minute apart for an hour at dusk and again at dawn.
  const duskGPU = opts.glDuskGPU > 0 && !!deps.wallTexMixed;
  const epoch = (deps.texEpoch ? deps.texEpoch(duskGPU ? 0 : (opts.nb || 0)) : '') + (duskGPU ? '#d' : '');
  // The material page (RENDER_TUNE.glMatPage) is baked beside the atlas from the same keys, so
  // turning it on or off is one rebuild like any other change of surfaces.
  const matOn = opts.glMatPage > 0 && !!deps.wallMatMixed;
  // The surface page (RENDER_TUNE.glSurfPage), the same way.
  const surfOn = opts.glSurfPage > 0 && !!deps.wallSurf;
  // GLASS Lite takes a baked building's faces from the bake (see tileMesh). The window key doesn't
  // know which source a tile's faces came from, so turning Lite on or off is a full rebuild.
  const liteF = opts.lite > 0 && !!deps.bakedFaces;
  LITE_FRAME = liteF;
  LITE_R = liteF ? (opts.liteR || 0) : 0; LITE_C = LITE_R ? (opts.liteC || 0) : 0;
  // ⚠ THE RING'S CENTRE IS PART OF THE KEY: a tile crossing it changes source, and its group's key says so (tileKeyOf)
  const liteSig = LITE_R ? LITE_R + '@' + LITE_C : '';
  // RENDER_TUNE.glPackVert: a change of vertex layout drops the buffer, so the window is built again.
  // ⚠ A SCENE DRAWN FROM HANDS NEVER BUILDS ITS OWN MASS ON A REDRAW (glass-120.md phase 5 step 5). The hand's key,
  // epoch and Lite ring are the build's, and this frame's are worked out from its own camera and clock: with the build
  // on another thread a few hundred ms behind, the Lite ring's centre (liteSig) had moved, the test below fired, and the
  // mass was built again from this frame's cells, which a redraw from hands has none of. The render worker's mass sat at
  // 0 vertices after every take, and the whole city went (2026-12-13). The vertex layout comes with the hand too.
  const handRedraw = g.handed && opts.splitFrame === 'redraw';
  if (!handRedraw && g.view.setVertPack && g.view.setVertPack(opts.glPackVert > 0)) g.key = null;
  // the kept mass's buffer hint (context.js setMassHint); on every view, a drawing one included, since it's the GPU's side
  if (g.view.setMassHint) g.view.setMassHint(opts.glMassStatic);
  if (opts.retainMs != null) RETAIN_TUNE.ms = opts.retainMs;
  if (opts.retainReuse != null) RETAIN_TUNE.reuse = opts.retainReuse;
  // ⚠ A FRAME INSIDE ON THE PAINTED FACES (windshield.js panoOnly, `interiors.pano`) KEEPS THE CITY IT ISN'T DRAWING. Its
  // cells are an empty map's, so the test below fired and packed the mass down to nothing, and the step out onto the
  // balcony packed the whole city again and sent it: 70 MB in one frame, every time (2026-12-23). Nothing here draws it
  // meanwhile (PLACE, skipMass), and the first frame that does checks its key as ever, so a window that moved, a
  // blackout or a dusk step missed indoors is still built then. RENDER_TUNE.panoKeep 0 drops it as before.
  const cityHeld = !!(opts.interiors && opts.interiors.pano) && g.key != null;
  // …and so do the street's kept groups: their clock stops for as long as nothing asks for them (gl/retain.js `held`)
  { const t = performance.now(); if ((cityHeld || g.wasHeld) && g.passAt) RETAIN_TUNE.held += t - g.passAt; g.passAt = t; g.wasHeld = cityHeld; }
  RETAIN_TUNE.warm = !!opts.warm;
  if (cityHeld) { /* the last built city stays on the card */ }
  else if (handRedraw) {
    const w = key !== g.key ? 'key' : epoch !== g.epoch ? 'epoch' : matOn !== g.matOn ? 'mat' : surfOn !== g.surfOn ? 'surf' : liteF !== !!g.lite ? 'lite' : liteSig !== (g.liteSig || '') ? 'liteSig' : null;
    if (w) handStats.redrawWould[w] = (handStats.redrawWould[w] || 0) + 1;
  } else if (key !== g.key || epoch !== g.epoch || matOn !== g.matOn || surfOn !== g.surfOn || liteF !== !!g.lite || liteSig !== (g.liteSig || '')) build: {
    if (g.handed) handStats.drawnBuilds++;   // a scene drawn from hands built its own mass: a gap in the hand
    MESH_GEN++;   // this build's stamp on the faces it uses (meshSweep)
    const was = { liteSig: g.liteSig, matOn: g.matOn, surfOn: g.surfOn, lite: g.lite, anchor: g.anchor };
    g.liteSig = liteSig;
    g.matOn = matOn; g.surfOn = surfOn;
    const liteFlip = liteF !== !!g.lite;
    g.lite = liteF;
    // ⚠ THE MESHES CAPTURED A FEW MS A FRAME TOO, WHEN THE CALLER ASKS (glBakeBudget). A tile's faces are cached
    // per model once captured (tileMesh), so a frame that runs out leaves the build for a later one, which finds them
    // all cached; Lite's baked tiles cost nothing here. One clock for the frame's captures, bakes and pack.
    const bt0 = BAKE_BUDGET_MS > 0 ? performance.now() : 0;
    if (BAKE_BUDGET_MS > 0) {
      for (const it of cells) {
        if (performance.now() - bt0 > BAKE_BUDGET_MS) { Object.assign(g, was); break build; }
        tileMesh(deps, it);
      }
    }
    // ⚠ The placed mesh is never materialised: a tile is its shared faces plus an offset.
    const groups = [];
    const need = new Set();
    let nFaces = 0;
    let full = !keepM || liteFlip;
    if (keepM && (!g.anchor || Math.max(Math.abs(wcx - g.anchor.x), Math.abs(wcy - g.anchor.y)) > MASS_REANCHOR)) { g.anchor = { x: wcx, y: wcy }; full = true; }
    const ax = keepM ? g.anchor.x : 0, ay = keepM ? g.anchor.y : 0;
    for (const it of cells) {
      const faces = tileMesh(deps, it);
      // Window grid variant from the power state; null (feed up) is almost always.
      // ⚠ The mesh is shared per model but power isn't, so the variant rides the group, never `texKey`.
      const pwr = deps.glPowerForCell ? deps.glPowerForCell(it.c) : null;
      const win = pwr ? pwr.win : null;
      for (const tk of texKeysOf(faces)) need.add(texVariant(tk, win));
      groups.push({ ox: keepM ? it.wx - ax : it.gx, oy: keepM ? it.wy - ay : it.gy, key: keepM ? tileKeyOf(it, true) + (it.jit < -1 ? '~' + it.jit : '') : undefined,   // a reach kept past FAR rides the vertex data, so it's in the key
        same: keepM && opts.massStep > 0 ? tileSameOf(it, true) + (it.jit < -1 ? '~' + it.jit : '') : undefined,
        jit: it.jit || 0, faces, win, nb: pwr ? pwr.nb : null, wx: it.wx, wy: it.wy });
      nFaces += faces.length;
    }
    meshSweep();   // every tile of this window is stamped now: what no build has used lately goes
    // The atlas is keyed on the set of surfaces, which changes far less often than the buildings.
    const akey = [...need].sort().join('|') + '@' + epoch + (matOn ? '#m' : '') + (surfOn ? '#s' : '');
    const { wallTexMixed, roofTex, wallMatMixed, wallSurf, roofSurf } = deps;
    // One surface key's bake: its colour tile, material and surface pages.
    const memo = g.bakeMemo && g.bakeMemo.ekey === epoch + (matOn ? '#m' : '') + (surfOn ? '#s' : '') ? g.bakeMemo.m : null;
    const bakeTiles = (keys) => {
      const tiles = [];
      for (const tk of keys) {
        if (memo && memo.has(tk)) { const t = memo.get(tk); if (t) tiles.push(t); continue; }
        const roof = tk[0] === 'r';
        const bar = tk.indexOf(TEX_WIN_SEP);
        const pk = bar === -1 ? tk.slice(2) : tk.slice(2, bar);
        const bare = pk.endsWith(TEX_BARE), pal = bare ? pk.slice(0, -TEX_BARE.length) : pk;
        // undefined is the ordinary bake.
        const win = bar === -1 ? undefined : +tk.slice(bar + 1);
        // On the dusk path the two ends: wallTexMixed's day and night bakes, which it blends between,
        // and the material page at full night, whose lit coverage the shader scales by the step. A roof
        // has no hour, so its night is itself.
        const nbBake = duskGPU ? 0 : (opts.nb || 0);
        const canvas = roof ? roofTex(pal, opts.night || 0) : wallTexMixed(pal, nbBake, win, bare);
        const night = !duskGPU ? null : roof ? canvas : wallTexMixed(pal, 1, win, bare);
        const mat = matOn && !roof ? wallMatMixed(pal, duskGPU ? 1 : nbBake, win, bare) : null;
        // Height doesn't vary with hour or grid, so this is keyed on the palette alone.
        const surf = !surfOn ? null : roof ? (roofSurf ? roofSurf(pal) : null) : wallSurf(pal, bare);
        if (canvas && canvas.width) tiles.push({ key: tk, canvas, night, mat, surf });
      }
      return tiles;
    };
    // ⚠ A NEW SURFACE GROWS THE PAGE IN PLACE (opts.atlasGrow, see growAtlas): same dusk epoch and
    // pages, every surface it has already placed kept, the new ones on shelves under them. The rects
    // don't move, so the kept mass needn't be packed again. A surface no longer needed stays on the
    // page until a full rebuild. Anything else is the full rebuild, which moves every rect.
    const ekey = epoch + (matOn ? '#m' : '') + (surfOn ? '#s' : '');
    // ⚠ THE SURFACES BAKED A FEW MS A FRAME, WHEN THE CALLER ASKS (glBakeBudget). A cold city bakes a hundred-odd
    // surfaces for its atlas, 1.4 s in one frame for the street pre-built behind a room (freelook-view.js warm).
    // With a budget, each frame bakes what fits into the scene's memo and leaves the build for a later frame, the
    // old buffer still drawn (nothing, the first time, which is what a hidden warm view wants). The build that
    // follows takes the memo, so it bakes nothing. The memo is dropped once the atlas is built.
    if (BAKE_BUDGET_MS > 0 && akey !== g.atlasKey) {
      if (!g.bakeMemo || g.bakeMemo.ekey !== ekey) g.bakeMemo = { ekey, m: new Map() };
      const m = g.bakeMemo.m, t0 = bt0;
      let left = false;
      for (const tk of need) {
        if (m.has(tk) || (g.atlas && g.atlasEKey === ekey && g.atlas.rect.has(tk))) continue;
        if (performance.now() - t0 > BAKE_BUDGET_MS) { left = true; break; }
        m.set(tk, bakeTiles([tk])[0] || null);
      }
      if (left) { Object.assign(g, was); break build; }
    }
    let grown = false;
    // RENDER_TUNE.glAtlasArray: the atlas is built and uploaded as ever, and g.layers (gl/atlas-array.js)
    // gives each surface a layer, which the view fills by copying its rect out of the uploaded page.
    const arrOn = !!(g.view.setAtlasLayers && opts.glAtlasArray > 0);
    const layerPend = !!(g.layerJob && g.layerJob.key === akey);
    // With the arrays on nothing is drawn from the page, so it needn't hold the new surfaces: only they go up, on a small
    // page of their own that their layers are copied from. Sending the whole page again for one new shop was 50 ms in
    // the frame, and 77 ms with sharp walls on it. The layers don't move either, so a new anchor (`full`) keeps them too.
    // ⚠ Layers the window has left behind are dropped only by a rebuild, so there's one when they'd pass a quarter of
    // what it needs, which is also the headroom an array is made with (context.js setAtlasLayers).
    // ⚠ Never onto layers another key's job is still filling: the ones it hadn't reached would stay empty.
    const append = arrOn && !!g.layers;
    if (akey !== g.atlasKey && !g.layerJob && opts.atlasGrow !== 0 && keepM && (!full || append) && g.atlas && g.atlasEKey === ekey) {
      const fresh = [];
      for (const tk of need) if (!g.atlas.rect.has(tk)) fresh.push(tk);
      const roomy = !append || g.layers.tiles.length + fresh.length <= need.size * 1.25 + 32;
      const ft = roomy && fresh.length ? bakeTiles(fresh) : [];
      let up = append && ft.length ? buildAtlas(ft, g.view.maxTexture || 2048) : g.atlas;
      if (roomy && (!ft.length || (append ? up : growAtlas(g.atlas, ft)))) {
        if (append) for (const t of ft) g.atlas.rect.set(t.key, null);   // had, for the test above; its place is its layer
        if (ft.length) {
          if (g.view.setMatPage && up.matCanvas) g.view.setMatPage(up.matCanvas);
          if (g.view.setSurfPage && up.surfCanvas) g.view.setSurfPage(up.surfCanvas);
          if (g.view.setNightPage && up.nightCanvas) g.view.setNightPage(up.nightCanvas);
          g.view.setAtlas(up.canvas);
        }
        // New layers go on the end, so the kept mass keeps its layer numbers. A device out of layers
        // falls through to the full rebuild below.
        grown = !arrOn || !ft.length || (!!g.layers && g.view.setAtlasLayers(g.layers, addLayers(g.layers, ft), up, g.layers.tiles.length));
        if (grown) g.atlasKey = akey;
      }
    }
    // A repacked atlas moves every rect, so the kept mass is packed again whole.
    if (akey !== g.atlasKey) full = true;
    if (akey !== g.atlasKey && !grown) {
      // ⚠ A PAGE WHOSE LAYERS ARE STILL BEING FILLED (layerJob) IS NOT BUILT AGAIN: g.atlas and g.layers are already
      // the new ones, so the frames after it only go on filling. Filling every layer was 0.39 s in one frame for the
      // street warmed behind a room (one framebuffer switch and blit per layer per page, context.js blitLayers).
      if (!layerPend) {
        const tiles = bakeTiles(need);
        // With a budget the page is painted over frames (atlasJob) and the build waits for it, the old atlas and
        // buffer still drawn meanwhile. The job is kept on the scene for its own key and dropped once used.
        if (BAKE_BUDGET_MS > 0) {
          if (!g.atlasJob || g.atlasJob.key !== akey) g.atlasJob = { key: akey, job: atlasJob(tiles, g.view.maxTexture || 2048) };
          const left = BAKE_BUDGET_MS - (performance.now() - bt0);
          if (g.atlasJob.job && !g.atlasJob.job.step(Math.max(1, left))) { Object.assign(g, was); break build; }
        }
        const job = g.atlasJob && g.atlasJob.key === akey ? g.atlasJob.job : undefined;
        g.atlasJob = null;
        g.atlas = job !== undefined ? (job ? job.atlas : null) : buildAtlas(tiles, g.view.maxTexture || 2048);
        g.atlasEKey = ekey;
        if (g.view.setMatPage) g.view.setMatPage(g.atlas ? g.atlas.matCanvas : null);
        if (g.view.setSurfPage) g.view.setSurfPage(g.atlas ? g.atlas.surfCanvas : null);
        if (g.view.setNightPage) g.view.setNightPage(g.atlas ? g.atlas.nightCanvas : null);
        // A page the device can't hold is refused; the shader falls back to flat colours. Warned once.
        if (!g.atlas && !g.warnedAtlas) { g.warnedAtlas = true; console.warn(`[glass2] the texture atlas for ${tiles.length} surfaces does not fit this device (max ${g.view.maxTexture}) — drawing flat colours`); }
        g.view.setAtlas(g.atlas ? g.atlas.canvas : null);
        g.layers = null;
        if (arrOn) {
          g.layers = g.atlas ? buildLayers(tiles) : null;
          g.layerJob = null;
          // with a budget the layers are filled a few a frame, below; the build waits for the last of them
          if (g.layers && BAKE_BUDGET_MS > 0) g.layerJob = { key: akey, at: 0 };
          else if (g.layers && !g.view.setAtlasLayers(g.layers, 0, g.atlas)) {
            g.layers = null;
            if (!g.warnedAtlas) { g.warnedAtlas = true; console.warn(`[glass2] ${tiles.length} surfaces don't fit this device's texture arrays — drawing flat colours`); }
          }
          if (!g.layers) g.view.setAtlasLayers(null);
        }
      }
      if (g.layerJob && g.layerJob.key === akey) {
        const J = g.layerJob, n = g.layers ? g.layers.tiles.length : 0;
        let ok = true;
        while (ok && J.at < n) {
          const to = Math.min(n, J.at + LAYER_CHUNK);
          ok = g.view.setAtlasLayers(g.layers, J.at, g.atlas, to);
          J.at = to;
          if (BAKE_BUDGET_MS > 0 && performance.now() - bt0 > BAKE_BUDGET_MS) break;
        }
        if (!ok) {
          g.layers = null; g.layerJob = null; g.view.setAtlasLayers(null);
          if (!g.warnedAtlas) { g.warnedAtlas = true; console.warn(`[glass2] ${n} surfaces don't fit this device's texture arrays — drawing flat colours`); }
        } else if (J.at < n) { Object.assign(g, was); break build; }
        g.layerJob = null;
      }
      // every layer is filled, so the page's canvases (16 MB each) aren't read again: what's left is which surfaces it had
      if (arrOn && g.layers) g.atlas = { rect: g.atlas.rect, size: g.atlas.size };
      g.atlasKey = akey;
    }
    // Resolved per face at fill time: faces are shared across tiles and scenes.
    // ⚠ The group is passed because the window variant belongs to the tile, not the shared face.
    // The dusk blend rides `epoch` on the old path, so trim and wall textures cross dusk in one
    // rebuild a step; on glDuskGPU it's null, and the shader blends.
    // With the arrays, the rect is [0, 0, 1, 1, layer] (gl/atlas-array.js).
    const pageOf = arrOn ? g.layers : g.atlas;
    const rectOf = (f, grp) => (pageOf && f.texKey ? pageOf.rect.get(texVariant(f.texKey, grp && grp.win)) : null);
    const nbPack = duskGPU ? null : (opts.nb || 0);
    cpuMark('w:massUpload', () => { if (keepM) g.view.uploadKept(groups, rectOf, nbPack, full, opts.massStep || 0, opts.massClose || 0); else g.view.uploadGroups(groups, rectOf, nbPack); });
    g.bakeMemo = null;
    builds++;
    g.key = key;
    g.epoch = epoch;
    g.faces = nFaces;
  } else if (g.view.massStep && opts.splitFrame !== 'redraw') cpuMark('w:massStep', () => g.view.massStep(opts.massStep || 0, opts.massClose || 0));   // the changes of detail the last build left waiting
  // Every frame, built or not: the window moves under a kept buffer without changing its key.
  if (g.view.setMassShift && !cityHeld) g.view.setMassShift(g.anchor ? g.anchor.x - wcx : 0, g.anchor ? g.anchor.y - wcy : 0);

  // The ground's height for whatever stands on it (RENDER_TUNE.groundZ): the floor's own state, or null.
  const GZ = opts.floor && opts.floor.groundZ && opts.floor.height ? opts.floor : null;
  // ── WHAT STANDS ON THE HILLS (gl/ground-height.js) ─────────────────────────────────────────────
  // People and animals (opts.fauna: 'actor' and 'inst' records, in the map window's frame), the light
  // sprites and the decals (the craft's frame: the window's less the sub-tile offset) are made fresh
  // each frame, so each is lifted here by the ground under it, once ('_gz'). A bird keeps its height
  // over the ground. The own ship's lights are left alone: groundLift already raised her, and every
  // one of them is within a few metres of her. 0 in every region, so the city is untouched.
  // A frame that only redraws has the build's own lists, already lifted (`_gz`), so it walks only what's
  // new to it: the vehicles' lamps, fans and shadows (RENDER_TUNE.splitCars).
  const redrawn = opts.splitFrame === 'redraw', fresh = redrawn ? opts.live : null;
  const liftLamps = redrawn ? fresh && fresh.lamps : opts.sprites, liftDecals = redrawn ? fresh && fresh.shadows : opts.decals;
  if (GZ && (!redrawn || fresh)) {
    const T = GZ.height, k = GZ.gzK, wx = GZ.wcx || 0, wy = GZ.wcy || 0, ox = wx + (cam.ox || 0), oy = wy + (cam.oy || 0);
    const H = (x, y) => groundHeightAt(T, x, y, k.gentle, k.cliff, k.tier);
    if (opts.fauna && !redrawn) for (const q of opts.fauna) if (q && (q.actor || q.inst) && !q._gz && Number.isFinite(q.x)) { q.z = (q.z || 0) + H(q.x + wx, q.y + wy); if (q.limbZ != null) q.limbZ += H(q.x + wx, q.y + wy); q._gz = 1; }
    if (liftLamps) for (const L of liftLamps) if (L && !L._gz && Number.isFinite(L.x) && Math.hypot(L.x, L.y) > 0.15) { L.z = (L.z || 0) + H(L.x + ox, L.y + oy); L._gz = 1; }
    // copied only when the ground under it isn't flat: the city is height 0, and copying every decal's points there
    // anyway was the biggest allocation in this pass off a balcony (2026-12-05). (made once a pass, not once a decal, and
    // its test a loop: the two closures a decal were 9 MB of garbage a second in the street's build worker, 2026-12-18)
    const up = (P) => {
      if (!P) return P;
      for (let i = 0; i < P.length; i++) { const v = P[i]; if (!v || !Number.isFinite(v[2])) return P; }
      let out = null;
      for (let i = 0; i < P.length; i++) {
        const v = P[i], h = H(v[0] + ox, v[1] + oy);
        if (h !== 0 && !out) { out = []; for (let j = 0; j < i; j++) out.push([P[j][0], P[j][1], P[j][2]]); }
        if (out) out.push([v[0], v[1], v[2] + h]);
      }
      return out || P;
    };
    if (liftDecals) for (const d of liftDecals) {
      if (!d || d._gz) continue;
      if (d.p) d.p = up(d.p);
      if (d.rp) { const same = d.rc === d.rp; d.rp = up(d.rp); if (same) d.rc = d.rp; else if (d.rc) d.rc = up(d.rc); }
      d._gz = 1;
    }
    // the fans' points are this frame's own arrays, so they're lifted in place: the film's in the window's frame, the
    // rings' in the camera's
    if (fresh && fresh.film) for (const q of fresh.film) for (const v of q.p) v[2] += H(v[0] + wx, v[1] + wy);
    if (fresh && fresh.strokes) for (const s of fresh.strokes) for (const v of [s.a, s.b]) v[2] += H(v[0] + ox, v[1] + oy);
  }
  // The sub-tile offset the mesh doesn't carry, folded into fx/fy so camera.js (held by gl:parity) is unchanged.
  const camAt = (cam.ox || cam.oy)
    ? { ...cam, fx: (cam.fx || 0) + cam.ox, fy: (cam.fy || 0) + cam.oy }
    : cam;
  // ⚠ Lights are picked from the plain camera (see pickLights). Fade state lives on the scene.
  // ⚠ Use the frame's clock (`opts.now`), never performance.now(): a pass called twice would stall
  // the ramp, and headless tests step `now`.
  if (!g.litW) g.litW = new Map();
  const tNow = (opts.now || 0) / 1000;
  const dt = Math.min(LIGHT_DT_MAX, Math.max(0, tNow - (g.litT ?? tNow)));
  g.litT = tNow;
  let lightList = null;
  // Every light, uncapped and unfaded, for the light grid (glCluster). See docs/proposals/glass-lights-and-taa.md.
  let gridLights = null;
  // ⚠ Clamp to the compiled ceiling here only: slots past MAX_LIGHTS would be dropped silently.
  const SLOTS = Math.max(1, Math.min(MAX_LIGHTS, Math.round(opts.glLightSlots > 0 ? opts.glLightSlots : MAX_LIGHTS)));
  if (opts.glLights !== 0) {
    // Packed once per build; a frame that only redraws ranks the build's pack (its sprite list is the build's own)
    if (opts.splitFrame !== 'redraw' || !g.litCands) g.litCands = opts.sprites && opts.sprites.length ? lightCands(opts.sprites, g.litCands) : null;
    const cands = liveCands(g, g.litCands, opts.live && opts.live.lamps);
    const ranked = cands ? pickLights(cam, cands, opts.night || 0, g.litHeld, SLOTS, g.litW) : null;
    lightList = ranked ? fadeLights(ranked, g.litW, dt, SLOTS) : null;
    if (opts.glCluster === 1 && ranked) gridLights = ranked.all || ranked;
    // ⚠ Held is what was wanted this frame, not what's lit, or a fading light re-elects itself.
    // One Set per scene, refilled: pickLights has already read last frame's.
    if (ranked) {
      const h = (g.litHeldSet ||= new Set()); h.clear();
      for (let i = 0, m = Math.min(SLOTS, ranked.length); i < m; i++) h.add(ranked[i].key);
      g.litHeld = h;
    } else g.litHeld = null;
  } else { g.litHeld = null; g.litW.clear(); }
  // Neon tubes as lights (gl/tube-light.js), on the wall's grid alone: the road's keeps the list it was tuned on.
  let tubes = null;
  if (opts.glCluster === 1) {
    const on = opts.glShine > 0 && opts.glLights !== 0 && (opts.night || 0) > 0.01;
    if (on && (opts.splitFrame !== 'redraw' || !g.tubeCands)) g.tubeCands = tubeCands(opts.strokes, cam, g.tubeCands, g.tubeMem ||= new Map(), opts.wc);
    if (on) tubes = tubeLights(g.tubeCands, cam, opts.night, g.tubePool ||= {});
  }
  const wallGrid = tubes && tubes.length ? (gridLights || []).slice(0, LIGHTGRID_TUNE.maxLights - tubes.length).concat(tubes) : gridLights;
  // Built once so the mirror prepass and main pass share it. null (glCluster 0) clears it.
  if (g.view.setLightGrid) g.view.setLightGrid(wallGrid);
  // The mass shader gets lights only when a term needs them: the wash (night only; a noon wash is
  // the saturation bug), the wet specular (raining), the shaft, the lamp lift. A dry day pays nothing.
  const washOn = LIGHT_TUNE.gain * Math.min(1, Math.max(0, opts.night || 0)) > 0.01;
  const wetOn = (opts.glWet > 0 && opts.glWetWall > 0);
  // In-scattering reads the list too, or a lamp's shaft stops at the kerb. ⚠ Night-scaled: a lamp
  // beam is invisible in daytime fog, and unscaled it blew a foggy noon street to white.
  const scatterNow = (opts.glScatter || 0) * Math.min(1, Math.max(0, opts.night || 0));
  const scatterOn = scatterNow > 0;
  // Lamps lift the night dim near them: only at night, and only when the night dims.
  const lampLift = LIGHT_TUNE.lift * Math.min(1, Math.max(0, opts.night || 0)) / (LIGHT_TUNE.wet || 1);
  const liftOn = lampLift > 0.01 && (opts.glNightDark || 0) > 0;
  // A sign on its own wall: night only, and only with the grid.
  const signLift = LIGHT_TUNE.sign * Math.max(0, opts.glShine || 0) * (opts.night > 0.01 ? 1 : 0);
  const signOn = signLift > 0.01 && opts.glCluster === 1;
  const shine = opts.glCluster === 1 && wallGrid && opts.glShine > 0 && opts.night > 0.01 ? LIGHT_TUNE.shine * opts.glShine : 0;
  const wallLights = (washOn || wetOn || scatterOn || liftOn) ? lightList : null;
  const cloudShadow = cloudShadowFor(g.view.cloudShadowFrame ? g.view.cloudShadowFrame() : null, opts.wc, opts.glCloudShadow, opts.sun, opts.now, opts.glSunShafts);
  // The skyline strip the glass reflects (gl/skyline.js), from the same cells and eye.
  // ⚠ Set before `draw`, which binds it.
  // A frame that only redraws keeps the build's strip: the city in the glass follows the eye at the build's rate, a
  // frame behind at most, and the redraw reads no cell (glass-120.md phase 5 step 5).
  if ((opts.glEnvCity == null ? 1 : opts.glEnvCity) > 0 && g.view.setSkyline && opts.splitFrame !== 'redraw') cpuMark('w:skyline', () => g.view.setSkyline(cells, eyePos(camAt), skylineFaces(deps, cells)));
  // The wall walks the light grid for the lift, wash and wet lobe (not the shaft, which keeps slots).
  const drawOpts = { ...(opts.draw || {}), lights: wallLights, gridWall: washOn || wetOn || liftOn || signOn || shine > 0, shine, signLift: signOn ? signLift : 0, lampLift: liftOn ? lampLift : 0, lightWrap: LIGHT_TUNE.wrap,
    lightFocus: LIGHT_TUNE.focus, cssH,
    ao: opts.glAO || 0, aoFall: AO_TUNE.fall, bakedAo: opts.glBakedAo || 0, sunShadow: sunShadowFor(g, opts, camAt),
    // The weather's shadow, off last frame's cloud bake (gl/cloudshadow.js); the road takes the same one.
    cloudShadow,
    propShadow: propReuse(g, opts) ? { reuse: true } : propShadowFor(cam, camAt, cssH, dpr, opts),
    figShadow: figShadowFor(camAt, opts),
    lampShadow: lampReuse(g, opts) ? { reuse: true } : lampShadowFor(cam, camAt, cssH, dpr, opts, gridLights || lightList),
    // ⚠ The eye comes off `camAt`, the shifted camera; the plain cam slides every highlight.
    eye: eyePos(camAt),
    // ⚠ The city in the glass is rebuilt every frame, not with the mass buffer, or it snaps per tile.
    envCity: opts.glEnvCity == null ? 1 : opts.glEnvCity, envDim: opts.glEnvDim,
    matStr: opts.glMat == null ? 1 : opts.glMat,
    specStr: opts.glSpec == null ? 1 : opts.glSpec,
    // Snow on up-facing surfaces, off the geometric normal (see context.js).
    snow: opts.glSnow > 0 ? opts.glSnow : 0,
    // Wet walls: `glWetWall` 0 hands the shader 0; the wet road reads `opts.glWet` directly.
    wet: (opts.glWet > 0 && opts.glWetWall > 0) ? opts.glWet * opts.glWetWall : 0,
    // Ground fog density, shared by three shaders (gl/fog.js).
    fogH: opts.glFogH || 0, fogHScale: FOG_H_SCALE, scatter: scatterNow,
    bumpStr: opts.glBump == null ? 1 : opts.glBump,
    // The material detail (docs/proposals/material-detail.md): its strength, where it fades in tiles ahead, and the
    // window's centre in world tiles, which lays the grain in the world rather than in the window
    detail: opts.glDetail > 0 ? opts.glDetail : 0, detailFade: opts.glDetailFade || null, detailO: [wcx, wcy],
    // Grime in world space and the detail's hex tiling (glass-modern.md item 6); 0 is off and the old picture
    grime: opts.glGrime > 0 ? opts.glGrime : 0, detailHex: opts.glDetailHex > 0 ? 1 : 0,
    matPage: matOn ? 1 : 0,
    // Curtain glass drawn per pixel (gl/core/glsl/curtain.js); off unless asked, like the bevel.
    pane: opts.glPane > 0 ? 1 : 0,   // ordinary windows, the same way (gl/core/glsl/pane.js)
    trim: opts.glTrim > 0 ? 1 : 0,   // frames, cornices, sills, pipes: lit by the sun with their own material (glass/trim.js)
    curtain: opts.glCurtain > 0 ? opts.glCurtain : 0, curtainNight: Math.min(1, Math.max(0, opts.night || 0)),
    envCube: opts.glEnvCube > 0 ? 1 : 0, envSky: opts.envSky || null, ggx: opts.glGGX > 0 ? 1 : 0, skySH: opts.glSkySH || 0, envPrefilter: opts.glEnvPrefilter > 0 ? 1 : 0,
    surfPage: surfOn ? 1 : 0, heightGain: opts.glHeightGain > 0 ? opts.glHeightGain : 0.33, surfBevel: opts.glSurfBevel > 0 ? opts.glSurfBevel : 0,
    metalRefl: opts.glMetalRefl == null ? 1 : opts.glMetalRefl,
    // The bevel defaults off: benches reach this too and must only get what they ask for.
    // ⚠ This object is built, not spread from opts, so `hdr` must be named here or every layer
    // renders into eight bits.
    hdr: opts.hdr,
    // Linear light (gl/colour.js): 1 is the linear buffer, 2 also shades in linear (uLinIn).
    linear: opts.glLinear > 0 ? opts.glLinear : 0,
    bevel: opts.glBevel || 0, bevelTilt: BEVEL_TILT,
    // Screen-space occlusion, default off like the bevel.
    ssao: opts.glSsao || 0, ssaoRes: opts.glSsaoRes, ssaoRadius: SSAO_TUNE.radius, ssaoBias: SSAO_TUNE.bias,
    // The occlusion readback (gl/occ-readback.js, foot-occlusion.md): off unless asked; its answers are in the frame
    // of this window's centre, `occWc`, in absolute tiles, and kept per view (`occId`)
    gpuOcc: opts.gpuOcc || 0, occWc: [wcx, wcy], occId: id,
    // The cel look (glToon, glInk), default off. Ink width is CSS px, scaled by dpr.
    toon: opts.glToon || 0, toonBands: opts.glToonBands,
    ink: opts.glInk || 0, inkStep: Math.max(1, Math.round((opts.glInkPx > 0 ? opts.glInkPx : 1) * dpr)), inkFar: opts.glInkFar,
    // The far dissolve drawn after the ground rather than with the mass. See drawFade below.
    fadeSplit: (opts.glHazeSplit == null ? 1 : opts.glHazeSplit) > 0,
    // Only the tiles in view (glMassCull), in every mass pass but the sun's. See viewRuns.
    massCull: opts.glMassCull > 0 ? 1 : 0,
    multiDraw: opts.glMultiDraw === 0 ? 0 : 1,
    // The dusk blend in the shader (glDuskGPU): the vertex colours take nb itself, the pages take
    // the step wallTexMixed would have baked (q / 64). 0 on the old path, where both are baked in.
    nb: duskGPU ? (opts.nb || 0) : 0,
    nbTex: duskGPU ? Math.round(Math.min(1, Math.max(0, opts.nb || 0)) * DUSK_STEPS) / DUSK_STEPS : 0,
    mat: deps.matTable || null,
    // a balcony room's spot in its own building, left out of the mass (context.js uCutA)
    cut: opts.cut || null,
    // the model's own door where a street door stands (glass/street-doors.js streetDoorCuts, context.js uDoorA)
    doorCuts: opts.doorCuts || null };
  // Mirror prepass first: the road draws before any neon exists. ⚠ Plain camera, not 'camAt': lights
  // are camera-frame, road quads map-window; they agree on screen, where the ground looks it up.
  // The rig, in map-window tiles (shares camAt), uploaded before both passes and before the mirror.
  // ⚠ 'glShip 0' removes it at collection; gating the upload still pays the transform.
  // ⚠ The room is split out here (inside the near plane, own clip range); splitting it in windshield.js
  // needs an 'installGL' allowlist key ('gl:opts').
  // Own-ship faces in their own frame (`mp`, `shipModel`) go to their own layer; called every frame
  // so a frame with no ship clears it.
  // One pass over the sink: it was four filters, and a cockpit's room is five thousand records a frame.
  // The same arrays in the same order, and the sink itself where nothing was taken out of it.
  const ship = opts.ship, shipModel = ship && ship.shipModel;
  // A frame that only redraws has the build's own list, so it takes the build's split of it.
  const shipId = (ship && ship.__raw) || ship;
  const SS = opts.splitFrame === 'redraw' && g.shipSplit && (g.handed || g.shipSplit.ship === shipId) ? g.shipSplit : null;
  // The cockpit's room as windshield.js kept it (cabRoomPush): one run of this list, and already an array of its own.
  const RM = !SS && ship && ship.room && ship.room.n && !opts.splitFrame ? ship.room : null;
  let room = SS ? SS.room : [];
  let own = SS ? SS.own : null, rest = SS ? SS.rest : ship;
  if (!SS && ship && ship.length) {
    const rig = [], mp = [], flat = [];
    // A kept hull (windshield.js ownGroup) goes over as a group in whichever of `rig` and `flat` it lands in,
    // so its `at` is taken again in each: dropped here, its records were streamed where they were built.
    const G = ship.groups, gR = G ? [] : null, gF = G ? [] : null;
    let gi = 0;
    for (let i = 0; i < ship.length; i++) {
      const f = ship[i];
      while (G && gi < G.length && G[gi].at <= i) {
        const g = G[gi++];
        if (g.at === i) { gR.push({ ...g, at: rig.length }); gF.push({ ...g, at: flat.length }); }
      }
      if (RM && i === RM.at) { i += RM.n - 1; continue; }
      if (f.interior) room.push(f);
      else { rig.push(f); (f.mp ? mp : flat).push(f); }
    }
    // (anything else marked as the room goes with it, in the list's order)
    if (RM) room = room.length ? ship.filter((f) => f.interior) : RM.recs;
    if (G) { rig.groups = gR; flat.groups = gF; }
    own = shipModel ? mp : null;
    rest = own && own.length ? flat : room.length ? rig : ship;
  }
  if (!SS) g.shipSplit = { ship: shipId, room, own, rest };
  if (g.view.uploadShip) g.view.uploadShip(own || [], shipModel || null, (opts.ship && opts.ship.shipState) || null);
  // A redraw (RENDER_TUNE.splitFrame) hands the build's own lists, so the view keeps what that build sent.
  if (g.view.splitFrame) g.view.splitFrame(opts.splitFrame);
  // The night on the ground and the street lamps in it (gl/lamp-ground.js), for the street kit; the floor and the blades
  // have it on the floor's own state, and the road below. ⚠ Rides FLOOR_STATE ('lampGround'), not an opts key.
  if (g.view.setLampGround) g.view.setLampGround(opts.floor ? opts.floor.lampGround : null);
  if (opts.live && opts.live.people && g.view.liveActors) cpuMark('w:live', () => g.view.liveActors(opts.live.people));
  if (opts.live && opts.live.people && g.view.liveMovers) cpuMark('w:movers', () => g.view.liveMovers(opts.live.people));
  if (g.view.liveCars) cpuMark('w:cars', () => g.view.liveCars(opts.live || null, cam.ox || 0, cam.oy || 0));
  if (g.view.uploadSolids) cpuMark('w:uploadSolids', () => g.view.uploadSolids([rest, opts.bay, opts.fauna]));
  if (g.view.uploadInterior) g.view.uploadInterior(room, (opts.ship && opts.ship.interiorModel) || null, (opts.ship && opts.ship.interiorLight) || null, (opts.ship && opts.ship.interiorAtt) || null);
  // A PLACE (docs/proposals/the-inbetween.md): rooms on their own patch of empty ground, with no city, ground, sea or
  // sky round them. gl/room-void.js draws the field behind them instead (gl/interiors.js), so none of those passes run.
  // BLIND (windshield.js apertureBlind): inside under a roof with no pane or street door in view, the same passes go,
  // but nothing else of a place's: no void field, and the city's buffers are kept for the next frame that sees out.
  const PLACE = !!(opts.interiors && (opts.interiors.place || opts.interiors.blind));
  // ⚠ BLIND, THE STREET'S OWN THINGS GO TOO: the kit, the vehicles, the trees, the birds, and the city's depth in the
  // occlusion pass. A build that's blind records none of them, but a redraw plays a hand built with the whole street in it
  // (windshield.js redrawBlind), and drew it all behind the walls: 2 to 6 ms of the GPU's frame.
  const BLIND = !!(opts.interiors && opts.interiors.blind);
  if (BLIND) drawOpts.blind = true;
  // ⚠ INSIDE, NO STREET REFLECTION unless glMirrorInside says so. It's a second draw of the city, 2 to 4 ms a frame
  // on the GPU inside a room (foot-occlusion.md), for puddles seen only through the glass, where nobody can tell
  const inRoom = !!(opts.interiors && opts.interiors.inside);
  const mirrorGain = opts.glMirror > 0 && !PLACE && (!inRoom || opts.glMirrorInside > 0) ? opts.glMirror : 0;
  // the window's box inside a room (interiorCut), for the reflection here and the mass, floor, ground and fade below
  const CUT = !PLACE && !SUB && !(opts.floor && opts.floor.split > 0 && opts.floor.split < 1) && opts.glInteriorCut !== 0 && opts.interiors && opts.interiors.inside && !opts.interiors.open
    ? cpuMark('w:cut', () => interiorCut(opts.interiors, camAt, cssH, g.canvas ? g.canvas.width : 0, g.canvas ? g.canvas.height : 0)) : null;
  // and the same box in NDC, for the mass's cull (context.js cropVP), here and in the reflection, which samples it by
  // screen position, so the same box of its mirrored view is all that's read
  drawOpts.cullBox = CUT && g.canvas ? [2 * CUT[0] / g.canvas.width - 1, 2 * (CUT[0] + CUT[2]) / g.canvas.width - 1,
    2 * CUT[1] / g.canvas.height - 1, 2 * (CUT[1] + CUT[3]) / g.canvas.height - 1] : null;
  // The mirror runs for wet roads and for the sea. ⚠ Only with water in the window (`waterTiles`);
  // inland it re-rendered the city into a buffer nothing read.
  const seaWants = opts.floor && opts.floor.swell > 0 && opts.floor.seaRefl > 0 && opts.floor.seaRoll > 0
    && opts.floor.waterTiles !== 0;
  const mirrorWants = mirrorGain > 0 && (opts.glWet > 0 || seaWants) && !!g.view.drawMirror;
  // The reflection is a second draw of the whole scene, about 8 ms of CPU a frame on Marrow on foot
  // (sixty-fps.md). `glMirrorEvery` N reuses the last one for up to N - 1 frames while the camera
  // has barely moved: walking, the view matrix changes by about 0.01 a frame and the reflection
  // lags by that. Any turn, a resize or a frame with no mirror draws it fresh. 1 draws every frame.
  // A late frame (gl/install.js frameLate) may keep it up to LATE_KEEP frames, at LATE_SLACK times the slack.
  const mEvery = opts.frameLate && mirrorWants ? Math.max(opts.glMirrorEvery || 1, LATE_KEEP) : opts.glMirrorEvery;
  const mSlack = (opts.glMirrorSlack || 0.02) * (opts.frameLate ? LATE_SLACK : 1);
  // RENDER_TUNE.glMirrorReproj: a kept mirror is read where it was drawn (gl/mirror.js planeHomography), so it can be
  // kept while the camera moves, up to glMirrorReprojEvery frames, whatever this frame is. Drawn again when the window's
  // frame moved, the size changed, or part of the street this frame sees falls outside it. A build frame keeps it too: the
  // homography doesn't need the mirror drawn where the scene was built, and those are the frames already late.
  const reproj = mirrorWants && opts.glMirrorReproj > 0;
  const mirrorVP = mirrorWants && (mEvery > 1 || reproj) ? viewProjMatrix(camAt, cssH) : null;
  // RENDER_TUNE.glMirrorGuard: the mirror drawn wider than the screen, so a kept one still covers it a few frames into a
  // turn. Read through the homography always, the frame it's drawn in too; never under the test's plain read (reproj 2).
  const guard = reproj && opts.glMirrorReproj === 1 && opts.glMirrorGuard > 0 ? opts.glMirrorGuard : 0;
  const drawnVP = guard && mirrorVP ? viewProjMatrix(mirrorGuard(camAt, cssH, guard), cssH) : mirrorVP;
  const mk = g.mirrorKeep, mOrg = WC[0] + ',' + WC[1];
  let reflH = null;
  // With RENDER_TUNE.splitFrame a frame that builds draws the mirror and the redraws reuse it (see mapReuse).
  let mirrorStill = !!(mirrorVP && mk && mk.tex && mk.n < mEvery - 1
    && mk.w === g.canvas.width && mk.h === g.canvas.height) && opts.splitFrame !== 'build' && !opts.handFrame;
  for (let i = 0; mirrorStill && i < 16; i++) if (Math.abs(mk.vp[i] - mirrorVP[i]) > mSlack) mirrorStill = false;
  // RENDER_TUNE.glMirrorHandDefer: a frame that takes a hand keeps a mirror that's only due by age one frame more, and
  // the next frame draws it. Taking a hand costs the GPU about 2 ms of uploads and a mirror about 4, and together they
  // made most of the slow frames on the render worker (glass-120.md "The slow frames").
  const mAge = Math.max(1, opts.glMirrorReprojEvery || 3) - 1 + (opts.handFrame && opts.glMirrorHandDefer > 0 ? 1 : 0);
  if (reproj) {
    reflH = mirrorVP && mk && mk.tex && mk.n < mAge && mk.w === g.canvas.width
      && mk.h === g.canvas.height && mk.org === mOrg ? planeHomography(mk.vp, mirrorVP) : null;
    mirrorStill = !!reflH;
    // A test's hold (`globalThis.__mirrorFreeze = {}`, a fresh object per hold): the next frame draws the mirror and every
    // frame after keeps it, whatever the camera does, so a still can read a mirror drawn from another view.
    const FZ = globalThis.__mirrorFreeze;
    if (FZ) { mirrorStill = !!(mk && mk.tex && mk.frozen === FZ && mirrorVP); reflH = mirrorStill ? planeHomography(mk.vp, mirrorVP, Infinity) : null; }
    if (opts.glMirrorReproj === 2) reflH = null;   // a test's control: kept the same, read without the homography
  }
  const reflTex = !mirrorWants ? null : mirrorStill ? (mk.n++, mk.tex)
    : g.view.drawMirror(guard ? mirrorGuard(cam, cssH, guard) : cam, { sprites: opts.sprites, decals: opts.decals, cssH, scale: guard ? (opts.glMirrorRes || MIRROR_SCALE) * (1 + guard) : opts.glMirrorRes,
        // The sky in the puddle: clouds composite over ground.js's flat fallback.
        // the cards are built now, as the mirror is drawn (windshield.js CARDS_LATER, RENDER_TUNE.cardsLazy)
        clouds: (opts.glMirrorSky === 0) ? null : (mirrorCards(opts), opts.clouds), cloudState: opts.cloudState,
        massCam: guard ? mirrorGuard(camAt, cssH, guard) : camAt, mass: opts.glMirrorMass == null ? 1 : opts.glMirrorMass, massOpts: drawOpts, split: opts.glMirrorSplit === 0 ? 0 : 1, cull: opts.glMirrorCull, reach: opts.glMirrorReach,
        // ⚠ The band (`opts.fogBand`), never massOpts' `fog`, which is a colour array and threw.
        fog: opts.fogBand });
  // drawn this frame with a guard band: read through the band's own map, the screen in the middle of it
  if (!mirrorStill && guard && reflTex && drawnVP) reflH = planeHomography(drawnVP, mirrorVP, Infinity);
  if (!mirrorStill) g.mirrorKeep = mirrorVP && reflTex ? { vp: drawnVP, tex: reflTex, n: 0, w: g.canvas.width, h: g.canvas.height, org: mOrg, frozen: reproj ? globalThis.__mirrorFreeze : null } : null;
  // `globalThis.__mirrorWhy = {}` counts, by frame kind, whether the mirror was kept or drawn and why it was drawn
  const MW = globalThis.__mirrorWhy;
  if (MW && mirrorWants) {
    const why = reproj ? (mirrorStill ? 'rp-kept' : !mk || !mk.tex ? 'rp-none' : mk.n >= Math.max(1, opts.glMirrorReprojEvery || 3) - 1 ? 'rp-age'
      : mk.w !== g.canvas.width || mk.h !== g.canvas.height ? 'rp-size' : mk.org !== mOrg ? 'rp-org' : 'rp-out')
      : mirrorStill ? 'kept' : !mirrorVP ? 'every' : !mk ? 'none' : !mk.tex ? 'tex' : mk.n >= mEvery - 1 ? 'age'
      : mk.w !== g.canvas.width || mk.h !== g.canvas.height ? 'size' : opts.splitFrame === 'build' || opts.handFrame ? 'build' : 'moved';
    const k = (opts.splitFrame || 'frame') + ':' + why;
    MW[k] = (MW[k] || 0) + 1;
  }
  if (SUB || PLACE) drawOpts.skipMass = true;   // see skipMass in context.js
  if (cityHeld) drawOpts.cityHeld = true;   // and no occlusion pass over a city that isn't drawn (context.js ssaoPass)
  // TAA (glTaa; gl/taa.js): layers until the split below are jittered. The reprojection matrix is
  // taken unjittered, first. Last frame's float target gates it.
  let taaJit = null, taaVP = null, taaDone = false;
  // RENDER_TUNE.glTaau (glass-120.md "Temporal upscaling"): the scale a side the jittered layers draw at, under 1, and
  // the resolve rebuilds the canvas's size from them. It brings the TAA with it.
  const taau = opts.glTaau > 0 && opts.glTaau < 1 && opts.hdr > 0 && !SUB && !PLACE ? opts.glTaau : 0;
  drawOpts.taauIn = null;
  if ((opts.glTaa > 0 || taau) && g.view.taaSplit && (!g.view.hdrLive || g.view.hdrLive() || !g.taa)) {
    taaVP = viewProjMatrix(camAt, cssH);
    g.taaN = (g.taaN || 0) + 1;
    const iw = taau ? Math.max(1, Math.round(g.canvas.width * taau)) : g.canvas.width, ih = taau ? Math.max(1, Math.round(g.canvas.height * taau)) : g.canvas.height;
    if (taau) drawOpts.taauIn = [iw, ih];
    // the jitter is a fraction of the pixel the scene draws at
    taaJit = jitterFor(g.taaN, iw, ih, taau ? TAA_TUNE.upSamples : TAA_TUNE.samples);
    setJitter(taaJit.x, taaJit.y);
  } else g.taa = null;
  // Blue noise for the stochastic passes (RENDER_TUNE.glBlueNoise; core/bluenoise.js). null is off, and every pass keeps
  // its old hash. The SSAO's pattern walks by the golden ratio only when TAA is there to resolve it.
  const blueOn = opts.glBlueNoise > 0;
  drawOpts.blue = blueOn ? { off: taaJit ? blueOffset(g.taaN) : 0 } : null;
  // CUT: inside a room, the city is drawn only in the box its glazed walls take on screen (interiorCut); the mass here,
  // and the floor, ground and fade below. The rooms are drawn whole over the frame after, so outside the box every
  // pixel is the room's anyway.
  drawOpts.scissorBox = CUT;
  g.view.draw(camAt, drawOpts);
  drawOpts.scissorBox = null;
  g.lastCut = CUT;
  // What the layers are really drawing into: a device that refused the float format renders 8-bit.
  const hdrLive = g.view.hdrLive ? g.view.hdrLive() : opts.hdr > 0;
  // ⚠ The floor goes after the mass: 'draw()' clears colour and depth.
  // ⚠ Wet reflections go on the ground pass, not the floor: GROUND_FULL draws paved tiles over it.
  // ⚠ Solids draw inside the depth-buffered half, so the city can hide them. The count covers the
  // rig and the depot shed. They take the city's lights and night.
  // The street probe's gain for your own vehicle's coat (gl/car-probe.js); 0 is off and the coat reflects the sky.
  const probeGain = opts.glCarProbe > 0 ? (opts.glCarProbeGain > 0 ? opts.glCarProbeGain : 4) : 0;
  const solids = g.view.drawSolids ? g.view.drawSolids(camAt, cssH, { fog: opts.fogBand, blind: BLIND, ...SOLID_WATER, gz: GZ, massCull: drawOpts.massCull, cullBox: drawOpts.cullBox, carProbe: probeGain,
    lights: lightList, lightWrap: LIGHT_TUNE.wrap, lightFocus: LIGHT_TUNE.focus, shine,
    // The cel look for the cloth, and the vehicles (gl/cloth.js, solids.js).
    toon: opts.glToon || 0, toonBands: opts.glToonBands,
    // snow gathering on the park trees' up-facing leaves and boughs (gl/park-trees.js), on the billboards' depth
    treeSnow: opts.snowBB > 0 ? { depth: opts.snowBB, col: opts.snowCol || [0.82, 0.85, 0.9] } : null,
    // the street kit's puddles mirror the street's reflection buffer, as the ground's do (gl/solids.js uKitRefl):
    // only here, in the main pass, since the mirror pass draws the solids into that buffer
    kitRefl: reflTex && mirrorGain > 0 ? { tex: reflTex, gain: mirrorGain / 32, w: drawOpts.taauIn ? drawOpts.taauIn[0] : g.canvas ? g.canvas.width : 1, h: drawOpts.taauIn ? drawOpts.taauIn[1] : g.canvas ? g.canvas.height : 1, rain: opts.glRain > 0 ? opts.glRain : 0, time: tNow, H: reflH } : null,
    nightDim: 1 - (opts.night || 0) * (opts.glNightDark || 0) }) : 0;

  const fl = opts.floor;
  // The floor's wet terms stay off (GROUND_FULL repaints every paved tile they'd touch); its snow is
  // on, because snow on open terrain only the floor can draw.
  if (fl) { fl.wet = 0; fl.wetLights = null; fl.snow = opts.glSnow > 0 ? opts.glSnow : 0; }
  // Mud ponds read the same level as the road puddles.
  if (fl) fl.mud = opts.glPond == null ? (opts.glWet > 0 ? opts.glWet : 0) : opts.glPond;
  // The sea takes the same list as `seaLights`; `wetLights` is off only because GROUND_FULL repaints tarmac.
  if (fl) fl.seaLights = roadLights(lightList);
  // Wheel tracks: ⚠ one buffer for both ground shaders so a track crosses the join; none for the mass.
  if (fl) fl.tracks = opts.tracks || null;
  // The cel look bands the hillshade (gl/floor.js).
  if (fl) { fl.toon = opts.glToon || 0; fl.toonBands = opts.glToonBands; }
  // ⚠ The floor gets the frame's near plane (it doesn't take `cam`; see gl:floorcam). FOG_H_SCALE is
  // folded into a copy here (windshield.js mustn't import gl/; FLOOR_STATE is read after the frame).
  // Underwater the seabed replaces the floor.
  if (SUB && g.view.drawSeabed) g.view.drawSeabed(camAt, SUBSCENE, cssH, dpr, eyePos(camAt), performance.now() / 1000);
  // Waterline split (drawWaterSplit): the sea surface draws only above the hull's waterline, via
  // scissor. The viewport is the canvas size; never read it back with getParameter (a GPU stall).
  const splitF = !SUB && opts.floor && opts.floor.split > 0 && opts.floor.split < 1 ? opts.floor.split : 0;
  const sgl = splitF ? g.view.gl : null;
  if (sgl) {
    const vp = [0, 0, g.canvas.width, g.canvas.height];
    sgl.enable(sgl.SCISSOR_TEST);
    sgl.scissor(vp[0], vp[1] + Math.round(vp[3] * (1 - splitF)), vp[2], Math.round(vp[3] * splitF));
  }
  // The linear level rides in the same copy (gl/floor.js reads it with LIN.out, as the city does).
  const cutOn = () => { if (CUT) { const cg = g.view.gl; cg.enable(cg.SCISSOR_TEST); cg.scissor(CUT[0], CUT[1], CUT[2], CUT[3]); } };
  const cutOff = () => { if (CUT) g.view.gl.disable(g.view.gl.SCISSOR_TEST); };
  cutOn();
  const floor = SUB || PLACE ? 0 : g.view.drawFloor(opts.floor ? { ...opts.floor, fogHScale: FOG_H_SCALE, linear: drawOpts.linear, noiseTex: opts.glNoiseTex !== 0 } : opts.floor, cam.near);
  cutOff();
  // What stands at the water's edge, before the sea so the water lies over its foot. Rides FLOOR_STATE ('shoreKit').
  if (!SUB && !PLACE && opts.floor && opts.floor.shoreKit && g.view.drawShoreKit) g.view.drawShoreKit(camAt, opts.floor.shoreKit, cssH, { fog: opts.fogBand, depth: opts.floor.depth });
  // ⚠ The sea mesh draws after the floor, which writes a flat plane's depth that would hide every
  // trough. Shifted camera: its vertices are map-window tiles.
  const water = opts.floor && !PLACE && g.view.drawWater
    // the rain falling now rides on the floor's state for the drops on the sea (gl/water.js uRain)
    ? g.view.drawWater(camAt, opts.glRain > 0 ? { ...opts.floor, rain: opts.glRain } : opts.floor, cssH, reflTex ? {
        tex: reflTex, sky: skyStripSrc || null, H: reflH,
        w: drawOpts.taauIn ? drawOpts.taauIn[0] : g.canvas ? g.canvas.width : 1, h: drawOpts.taauIn ? drawOpts.taauIn[1] : g.canvas ? g.canvas.height : 1,
      } : null) : 0;
  if (sgl) sgl.disable(sgl.SCISSOR_TEST);
  // Bubbles and suspended matter, after the surface so a bubble is seen against it.
  if (SUBSCENE && g.view.drawSeabedPoints) g.view.drawSeabedPoints(camAt, SUBSCENE, cssH, dpr);
  // The fish under a stopped boat (gl/fish-shadows.js), after the surface they darken: depth-tested,
  // writing none, so the hull hides them. Map-window tiles, so the shifted camera. ⚠ Rides
  // FLOOR_STATE (`fishShadows`), not a new opts key; above water only.
  const fish = !SUB && opts.floor && opts.floor.fishShadows && g.view.drawFishShadows
    ? g.view.drawFishShadows(camAt, opts.floor.fishShadows, cssH) : 0;
  // ⚠ Road quads are map-window tiles, so the shifted camera, after the floor (eps ladder in windshield.js).
  cutOn();
  const ground = SUB || PLACE ? 0 : g.view.drawGround(camAt, opts.ground, cssH, {
    // No haze band: per-quad alpha already fades the road.
    fog: opts.fogBand,
    // The window centre in world tiles, for the road's surface detail to hold still (gl/ground.js roadDetail).
    wcx: opts.floor ? opts.floor.wcx : 0, wcy: opts.floor ? opts.floor.wcy : 0, roadDetail: opts.floor ? opts.floor.roadDetail : 0, rock: opts.floor ? opts.floor.rock : null,
    // The relief's height, for the road and the massifs to stand on (RENDER_TUNE.groundZ): the floor's own state.
    gz: GZ,
    // The sky's two ends, for water where the city doesn't cover it (see `uSkyHor` in ground.js).
    skyBand: opts.skyBand,
    // The sky itself; the pair above is the fallback (see `uSky` in ground.js).
    skyStrip: opts.glMirrorSky === 0 ? null : skyStripSrc,
    // Wet darkening contrast (see `uWetDark` in ground.js).
    wetDark: opts.glWetDark,
    // ⚠ Not gated on there being lights: pickLights returns null by day, which once dried the road in
    // a deluge. The shader skips reflections when `uNWet` is 0.
    wet: opts.glWet > 0 ? opts.glWet : 0,
    // Lamp pools on the road (see 'uPool' in ground.js). ⚠ Not gated on lights, as `wet`.
    pool: opts.glPool > 0 ? opts.glPool : 0, night: opts.night || 0, lampGround: opts.floor ? opts.floor.lampGround || null : null,
    nightDim: 1 - (opts.night || 0) * (opts.glNightDark || 0),
    fogH: opts.glFogH || 0, fogHScale: FOG_H_SCALE, scatter: scatterNow,
    // Standing water (the puddle level), as opposed to surface wetness. See POND_RISE_S in windshield.js.
    pond: opts.glPond == null ? (opts.glWet > 0 ? opts.glWet : 0) : opts.glPond,
    // Snow depth, ungated like `wet`.
    snow: opts.glSnow > 0 ? opts.glSnow : 0,
    // ⚠ Snow colour carries the night (see 'uSnowCol' in ground.js).
    snowCol: opts.snowCol || null,
    // The sun and moon, for a boot print's relief (printLight in ground.js): the floor's own.
    sunDir: opts.floor ? opts.floor.sunDir : null, sunElev: opts.floor ? opts.floor.sunElev : 0,
    moonDir: opts.floor ? opts.floor.moonDir : null, moonElev: opts.floor ? opts.floor.moonElev : 0,
    pudRoad: opts.glPudRoad,
    tracks: opts.tracks || null,
    lids: opts.lids || null,
    // ⚠ The road takes its own six via roadLights: raw, washes sit past `MAX_WET` and never reach it.
    wetLights: roadLights(lightList),
    // With the grid on, streak, glint and pool take every light (gl/lightgrid.js).
    gridLights,
    // Lamp pools take the whole list; the six are only the reflection budget.
    poolLights: lightList,
    // ⚠ The camera's ground point (rig `cam.ox/oy` plus eye offset `cam.ex/ey`), not the rig alone,
    // or external seats solve reflections from the truck. Never a bare `ox`: that's local to pickLights.
    eyeX: (cam.ox || 0) + (cam.ex || 0), eyeY: (cam.oy || 0) + (cam.ey || 0),
    // ⚠ `cam.EH` in capitals (the camera's name); `cam.eh` is undefined and froze the Fresnel gate.
    eyeH: opts.eyeH == null ? (cam.EH == null ? 0.2 : cam.EH) : opts.eyeH,
    // ⚠ The window centre comes from opts, not the floor: `opts.floor` is null with glFloor off.
    wcX: (opts.wc && opts.wc.x) || 0, wcY: (opts.wc && opts.wc.y) || 0,
    // ⚠ The canvas's own size, not the reflection buffer's (see `uReflVP`).
    reflTex, reflH, reflGain: mirrorGain, pudScale: opts.glPuddle, time: tNow, ripple: opts.glRipple, rain: opts.glRain > 0 ? opts.glRain : 0,
    glint: opts.glGlint,
    groundBias: opts.glGroundBias,
    // how dark a building's shadow is (gl/ground-sun.js, next): its hulls stay out of this pass while that draws
    sunGround: opts.floor ? opts.floor.sunGround : 0,
    cloudShadow,
    // RENDER_TUNE.glTaau: the size the ground draws at, which gl_FragCoord counts in
    vpW: drawOpts.taauIn ? drawOpts.taauIn[0] : g.canvas ? g.canvas.width : 0, vpH: drawOpts.taauIn ? drawOpts.taauIn[1] : g.canvas ? g.canvas.height : 0,
    // Linear light (gl/colour.js): at 2 the road shades in linear too, on the float target only.
    linear: drawOpts.linear,
  });
  // ⚠ The far dissolve after floor, sea and roads: a translucent block drawn with the mass claimed
  // its whole silhouette in depth and left a dark cut-out. Before people, lights and signs.
  // Mount Cinder (gl/volcano.js), after the ground it stands on. Rides FLOOR_STATE ('volcano').
  // What the buildings throw on it (gl/ground-sun.js), before the grass, which works out its own shade. Rides FLOOR_STATE ('sunGround').
  if (!SUB && !PLACE && opts.floor && opts.floor.sunGround && g.view.drawGroundSun) g.view.drawGroundSun(camAt, opts.floor, cssH, { eye: eyePos(camAt), gz: GZ, fogHScale: FOG_H_SCALE, cloud: cloudShadow, light: opts.sun, far: drawOpts.hazeFar, near: drawOpts.hazeNear, groundBias: opts.glGroundBias });
  cutOff();
  if (!SUB && !PLACE && opts.floor && opts.floor.groundKit && g.view.drawGroundKit) g.view.drawGroundKit(camAt, opts.floor, cssH, { eye: eyePos(camAt), gz: GZ, fogHScale: FOG_H_SCALE, ink: opts.glInk || 0 });
  if (!SUB && !PLACE && opts.floor && opts.floor.volcano && g.view.drawVolcano) g.view.drawVolcano(camAt, opts.floor.volcano, cssH, { fog: opts.fogBand, gz: GZ, eye: eyePos(camAt) });
  // Tumbleweeds and dust (gl/drift.js). Rides FLOOR_STATE ('drift').
  if (!SUB && !PLACE && opts.floor && opts.floor.drift && g.view.drawDrift) g.view.drawDrift(camAt, opts.floor.drift, cssH, { fog: opts.fogBand, gz: GZ });
  const hazeFade = g.view.drawFade && !PLACE ? g.view.drawFade(camAt, CUT ? { ...drawOpts, scissorBox: CUT } : drawOpts) : 0;
  // People after the ground: the pavement band is translucent paint above road level and would
  // blend over their feet. The mirror draws them with the solids (context.js).
  // their bands are their own key (glPeopleToon): the comic look shades people and not the city
  const actors = g.view.drawActors ? g.view.drawActors(camAt, cssH, { fog: opts.fogBand, lights: lightList, tubes,
    toon: (opts.glPeopleToon ?? opts.glToon) || 0, toonBands: opts.glToonBands,
    nightDim: 1 - (opts.night || 0) * (opts.glNightDark || 0) }) : 0;
  // The translucent half of the solids (rotor blades, blur disc; `film` in solids.js): no depth
  // write, so after floor, sea and road. The mirror draws the solid range only.
  const film = g.view.drawSolids ? g.view.drawSolids(camAt, cssH, { fog: opts.fogBand, blind: BLIND, film: true, carProbe: probeGain, ...SOLID_WATER }) : 0;
  // The rooms inside the buildings near the eye (gl/interiors.js), on this depth buffer, so the city and they hide
  // each other as they stand. After the film, before the lights.
  // the city past the glass from the worker's faces (gl/pano.js), at the far plane under the rooms: fills what nothing
  // above drew, or with `over` everything, the depth cleared, so the rooms stand on the faces alone
  if (opts.pano && opts.pano.faces && g.view.setPanoFace) {
    const seen = g.panoSeq || (g.panoSeq = []);
    opts.pano.faces.forEach((f, i) => { if (f && f.pic && f.seq !== seen[i]) { g.view.setPanoFace(i, f.pic, f.lens, f.eye); seen[i] = f.seq; } });
  }
  if (opts.pano && g.view.drawPano) g.view.drawPano(cam, cssH, opts.pano.room, opts.pano.ground || 0, !!opts.pano.over);
  if (opts.interiors && g.view.drawInteriors) cpuMark('w:interiors', () => g.view.drawInteriors(cam, opts.interiors, cssH, { night: opts.night || 0, sun: opts.sun, detail: opts.glDetail > 0 ? opts.glDetail : 0, figShadow: opts.glFigShadow || 0, roomSun: opts.roomSun || 0 }));
  // ⚠ Lights and the layers after them take the plain camera: they're camera-frame, only the cached
  // mesh is map-window. ⚠ Their gain needs the float target (exactly 1 without it), or glows clip white.
  // TAA split (gl/taa.js): everything above was jittered and resolved; everything below draws
  // unjittered and never enters history. `shift` is how far the window recentred since last frame.
  if (taaJit) {
    setJitter(0, 0);
    const now = opts.now || 0, wc = opts.wc || { x: 0, y: 0 }, p = g.taa;
    const shift = p ? [wc.x - p.wc.x, wc.y - p.wc.y] : [0, 0];
    const reset = !p || p.w !== g.canvas.width || p.h !== g.canvas.height || p.up !== taau || !(Math.abs(now - p.t) < TAA_TUNE.maxGapMs)
      || Math.abs(shift[0]) > TAA_TUNE.maxShift || Math.abs(shift[1]) > TAA_TUNE.maxShift;
    // RENDER_TUNE.glTaaSharpen: the resolve's output sharpened (taa.js RCAS) on its way back to the frame
    // RENDER_TUNE.glTaaCars: each moving car's pixels go back with the car (taa.js carMotion). The poses are the frame's own
    // (windshield.js CAR_POSES), filled as this pass placed the hulls; the last resolve's are kept beside its matrix.
    const cars = opts.glTaaCars > 0 && opts.cars ? opts.cars : null;
    const moves = cars && !reset ? carMotion(cars, p.cars, p.vp, taaVP, g.canvas.width, g.canvas.height, shift) : null;
    taaDone = g.view.taaSplit({ reproj: reset ? null : reprojMatrix(p.vp, taaVP, shift), jit: taaJit, reset, cars: moves, sharpen: opts.glTaaSharpen > 0 ? opts.glTaaSharpen : 0 });
    g.taa = taaDone ? { vp: taaVP, wc: { x: wc.x, y: wc.y }, w: g.canvas.width, h: g.canvas.height, t: now, up: taau, cars: cars && new Map(cars.map((c) => [c.id, c])) } : null;
    if (TAA_TUNE.debug) TAA_TUNE.last = { vp: taaVP, prev: p ? p.vp : null, shift, reset, cars, moves, cam: { fx: camAt.fx, fy: camAt.fy, ox: camAt.ox, oy: camAt.oy, near: camAt.near, back: camAt.back, EH: camAt.EH, sinh: camAt.sinh, cosh: camAt.cosh } };
  }
  const lights = g.view.drawSprites(cam, opts.sprites, cssH, hdrLive ? EMISSIVE_GAIN : 1);
  // ⚠ After the mass: depth-tested, writing none.
  const curtains = g.view.drawCurtain(cam, opts.curtain, cssH, opts.now);
  // ⚠ Signs carry their own per-quad gain (decals.js); never fold it into EMISSIVE_GAIN, which hits
  // every additive sprite. Cloth is the one decal that catches light, from `lightList` raw, night only.
  const clothN = Math.min(1, Math.max(0, opts.night || 0)) * LIGHT_TUNE.cloth;
  const clothLit = clothN > 0.01 && lightList ? {
    gain: clothN, lights: lightList.map((L) => ({ p: L.p, r: (L.r || 1) * LIGHT_TUNE.clothR,
      rgb: (L.rgbRaw || L.rgb).map((v) => v / (LIGHT_TUNE.wet || 1)) })),
  } : null;
  const decals = g.view.drawDecals(cam, opts.decals, cssH, hdrLive ? SIGN_EMISSIVE_GAIN : 0,
    { tube: opts.glNeonTube, flicker: opts.glNeonFlicker, now: opts.now }, clothLit);
  const decalBinds = g.view.decalCost ? g.view.decalCost() : null;
  // One face of the street round your own vehicle (RENDER_TUNE.glCarProbe; gl/car-probe.js), from the lights and
  // signs just drawn: the next frame's coat reads it. The sprites' viewport is the canvas's width through the frame's
  // lens, so a lamp is the size in the cube it is on screen. Never in a place or under the sea.
  const probeFace = probeGain > 0 && g.view.drawCarProbe && !SUB && !PLACE
    ? cpuMark('w:probe', () => g.view.drawCarProbe({ res: opts.glCarProbeRes || 64, mass: opts.glCarProbeMass === 0 ? null : drawOpts,
      spriteV: (2 * cam.FL / Math.max(1, cam.W)) * (g.canvas ? g.canvas.width : cam.W), neon: { tube: opts.glNeonTube, flicker: opts.glNeonFlicker, now: opts.now } }))
    : -1;
  // The wires, after the mass: depth-tested, writing none.
  const strokes = g.view.drawStrokes ? g.view.drawStrokes(cam, opts.strokes, cssH, opts.cut || null) : 0;
  // Scatter carries the renderer's fog curve, matching the 2-D fogTint.
  // Snow on scatter takes `snowBB` (ground depth with the billboard flag folded in), not `glSnow`,
  // so `RENDER_TUNE.glSnowBB = 0` turns off only this layer.
  // The scatter stands on the ground's height (gl/ground-height.js): each card lifted at its anchor, on the CPU,
  // since the cards are made fresh each frame. Their x, y are the craft's frame: the window's plus the offset.
  if (GZ && opts.scatter && opts.scatter.length && opts.splitFrame !== 'redraw') {
    const T = GZ.height, k = GZ.gzK, ox = (GZ.wcx || 0) + (cam.ox || 0), oy = (GZ.wcy || 0) + (cam.oy || 0);
    for (const b of opts.scatter) if (b && !b._gz) { b.z = (b.z || 0) + groundHeightAt(T, b.x + ox, b.y + oy, k.gentle, k.cliff, k.tier); b._gz = 1; }
  }
  // How thick the fog in the air is (gl/fog-vol.js, drawn below).
  const nightK = Math.min(1, Math.max(0, opts.night || 0));
  const fogD = opts.glVolFog > 0 && g.view.drawFog && !SUB && !PLACE ? opts.glVolFog * fogDensity(opts.glFogH || 0, opts.glRain3d || 0, nightK) : 0;
  // With dust or fog in the air the cards lay their shape in the depth (gl/billboards.js `depth`): a cactus writes none
  // otherwise, and the air behind it, marched to the ground there, drew across the front of it.
  if (((opts.floor && opts.floor.dust) || fogD > FOG_LEAST) && opts.scatter) for (const b of opts.scatter) if (b) b.depth = true;
  const scatter = g.view.drawBillboards(cam, opts.scatter, cssH, opts.fogBand,
    { depth: opts.snowBB > 0 ? opts.snowBB : 0, col: opts.snowCol }, lightList, opts.windBB);
  // the redraw's keeping ends with the city's own layers, the scatter included (it re-sent every redraw when this
  // came before it)
  if (g.view.splitFrame) g.view.splitFrame(undefined);
  // The smoke and steam (gl/smoke.js), over the signs and the wires, which write no depth. On the smoke's own clock, so a
  // redraw on the worker and a build on the page put every puff in one place.
  if (g.view.drawSmoke && !SUB && !PLACE) {
    g.view.drawSmoke(cam, cssH, { now: (performance.timeOrigin || 0) + performance.now(), night: opts.night || 0, sun: opts.sun && opts.sun.dir, fog: opts.fogBand });
  }
  // The rain (gl/rain.js), after everything it can fall in front of and before the cabin, which clears the depth. In the
  // map window's frame, where the lights are. Its colour is shared/precip-look.js's, and after dark the
  // lamps and signs light it. None under a roof, over the cloud or off the rain cell (windshield.js rainAirNow).
  const ra = opts.rainAir || {}, rc = rainRGB(1 - nightK, { acid: !!ra.acid }).map((c) => c / 255);
  const rainDrops = opts.glRain3d > 0.01 && g.view.drawRain && !SUB && !PLACE
    ? g.view.drawRain(camAt, cssH, { rate: Math.min(1, opts.glRain3d), now: tNow, col: LIN.out > 0 ? linRgb(rc) : rc,
      alpha: (ra.storm ? 0.62 : 0.5) * rainLit(1 - nightK), wind: ra.wind || [0, 0], world: opts.wc ? [opts.wc.x || 0, opts.wc.y || 0] : [0, 0],
      lights: lightList, lampGain: nightK, dry: opts.dryRooms })
    : 0;
  // The snow in the air (gl/snow.js), lit the colour the snow on the ground is this frame. None under a roof.
  const sc3 = opts.snowCol || [0.82, 0.85, 0.9];
  const snowFlakes = opts.glSnow3d > 0.01 && g.view.drawSnow && !SUB && !PLACE
    ? g.view.drawSnow(cam, cssH, { rate: Math.min(1, opts.glSnow3d), now: tNow, col: [sc3[0] * 0.95, sc3[1] * 0.95, sc3[2] * 0.97], wind: opts.snowWind || [0, 0] })
    : 0;
  // The lightning (gl/bolts.js): the channels in the world, so a building in front of a strike hides it. None under
  // a roof; windshield.js boltSink already leaves them out there.
  const bolts = opts.bolts && opts.bolts.length && g.view.drawBolts && !SUB && !PLACE ? g.view.drawBolts(cam, cssH, opts.bolts) : 0;
  // A fight's blood, smoke, sparks and flashes (gl/fight-fx3d.js, docs/proposals/fight-fx-3d.md): in the world, so a
  // car in front hides them. Matter is darkened by the night as the street is; light isn't.
  if (opts.fightFx && opts.fightFx.length && g.view.drawFightFx && !SUB && !PLACE) {
    g.view.drawFightFx(cam, cssH, opts.fightFx, { lin: LIN.out > 0, amb: 1 - 0.78 * nightK, gain: opts.glFightFx > 0 ? opts.glFightFx : 1 });
  }
  // The shell over a cloaked camp (gl/cloak.js). Rides FLOOR_STATE ('cloak') and keeps its own time.
  if (!SUB && !PLACE && opts.floor && opts.floor.cloak && g.view.drawCloak) g.view.drawCloak(camAt, opts.floor.cloak, cssH);
  // Dust on the wind (gl/dust.js). Rides FLOOR_STATE ('dust'). Over everything standing in it, and under the fog.
  const dst = !SUB && !PLACE && opts.floor && opts.floor.dust;
  if (dst && g.view.drawDust) {
    const L = dst.light, on = LIN.out > 0, code = (c) => c.map((q) => Math.pow(q, 1 / 2.2));
    g.view.drawDust(camAt, dst, cssH, { light: on ? L : { sky: code(L.sky), sun: code(L.sun), dir: L.dir }, lin: on ? 1 : 0, gz: GZ, fog: opts.fogBand, halfSize: dst.half,
      toon: opts.glToon || 0, blue: blueOn ? { off: blueOffset(g.blueN = ((g.blueN || 0) + 1) % 4096) } : null });
  }
  // The fog in the air (gl/fog-vol.js, RENDER_TUNE.glVolFog): as thick as the weather makes it (fogDensity), in the
  // horizon's own colour and brighter toward the sun. At night the horizon is near black, so the old city glow is the
  // least it goes to, and the lamps and the neon carry it. Over everything drawn so far; the cabin comes after.
  let fogVol = 0;
  if (fogD > FOG_LEAST) {
    const hor = (opts.skyBand && opts.skyBand.hor) || (opts.fogBand && opts.fogBand.col) || [0.6, 0.62, 0.65];
    const air = LIN.out > 0 ? linRgb(hor) : hor, sd = opts.sun && opts.sun.dir, sl = sd ? Math.max(0.05, opts.sun.len || 1) : 1;
    const sn = sd ? Math.hypot(sd[0] * sl, sd[1] * sl, 1) : 1, thick = Math.min(1, fogD / 0.2);
    fogVol = g.view.drawFog({ lights: lightList, now: tNow, density: fogD,
      // its hash moved every frame already, so the blue noise does too
      blue: blueOn ? { off: blueOffset(g.blueN = ((g.blueN || 0) + 1) % 4096) } : null,
      amb: [Math.max(air[0], 0.015 * nightK), Math.max(air[1], 0.018 * nightK), Math.max(air[2], 0.024 * nightK)],
      // the thicker the fog, the less of the sun comes through as a direction
      sun: sd ? [sd[0] * sl / sn, sd[1] * sl / sn, 1 / sn] : null, sunK: (1 - nightK) * (0.9 - 0.5 * thick),
      world: opts.wc ? [opts.wc.x || 0, opts.wc.y || 0] : [0, 0], wind: opts.snowWind || [0, 0],
      // the worker's faces (opts.pano) come with their own fog and stand at the far plane
      skyFog: !opts.pano,
      // RENDER_TUNE.glVolFogHalf: marched at half size and upsampled against the depth (gl/fog-vol.js UPFRAG)
      halfSize: opts.glVolFogHalf > 0 });
  }
  // The haze in a club's air (gl/room-haze.js): only where a room with hazers is drawn, under any weather
  const haze = opts.interiors && g.view.drawRoomHaze ? cpuMark('w:haze', () => g.view.drawRoomHaze({ air: opts.roomAir })) : 0;

  // ⚠ The cabin is last of the depth-buffered passes: it clears depth (drawInterior), and anything
  // drawn before it would otherwise paint over it. No fog. Skipped here when the seat draws it later
  // (glInteriorPass); uploaded either way.
  const interior = (!opts.interiorLater && g.view.drawInterior) ? g.view.drawInterior(camAt, cssH, { under: opts.floor ? (opts.floor.dunkFog || 0) : 0, underD: opts.floor ? Math.max(0, opts.floor.seaUnderD || 0) * 7 : 0 }) : 0;
  // The layers under the world (gl/under.js, glass-120.md phase 5 step 2), drawn into the canvas, which the composite then
  // goes over. Only on the float path without the TAA split; otherwise `under` comes back 0 and the windshield paints them.
  const underOn = !!(opts.under && opts.under.n > 0 && g.view.hdrLive() && !(opts.glTaa > 0) && g.view.gl);
  if (underOn && !underDone) drawUnder(g.view.gl, g.canvas, opts.under, keepSky);
  // On something (altered-state.js): the depth and the camera it was drawn with, kept for the pass over the finished frame
  g.alt = opts.altered && g.view.keepDepth && g.view.keepDepth() ? { cam: { ...camAt }, cssH, wc: opts.wc ? { x: opts.wc.x, y: opts.wc.y } : null } : null;
  // ⚠ Composite last, after every layer, so bloom gathers from all of them. A no-op without the float path.
  const graded = g.view.composite({
    over: underOn || keepSky,
    bloom: opts.glBloom > 0 ? opts.glBloom : 0,
    threshold: HDR_TUNE.threshold, knee: HDR_TUNE.knee,
    tonemap: opts.glTonemap > 0 ? opts.glTonemap : 0,
    exposure: opts.glExposure > 0 ? opts.glExposure : 1,
    nightSat: (opts.glNightSat || 0) * Math.min(1, Math.max(0, opts.night || 0)),
    // the eye catching up with a change of light (hdr.js EYE_TUNE); `sky` about how bright the one under the canvas is
    eye: opts.glEyeAdapt > 0 && !SUB ? { k: opts.glEyeAdapt, sky: 0.62 - 0.55 * Math.min(1, Math.max(0, opts.night || 0)) } : null,
    // FXAA on the world composite only; the cloud deck is soft already.
    fxaa: opts.glFxaa > 0 ? 1 : 0,
    // the eight-bit dither (hdr.js); 0 writes what it always did
    blue: blueOn ? 1 : 0,
  });
  // peak and mirrorPeak are closures so only a bench pays for the readback (hdr.js).
  if (graded) graded.peak = () => g.view.hdrPeak();
  const held = !!(opts.hold && graded && g.view.hdrLive() && !(opts.glTaa > 0));
  const mirrorProbe = reflTex && g.view.mirrorPeak ? ((step) => g.view.mirrorPeak(step)) : null;
  // `shadowSize`, `wet`, `hdr` and `mirror` are reported because each can be zero or absent for
  // several reasons that all draw a correct picture; the number says which.
  // `mass` only for a harness that sets globalThis.__massDebug (massKeep's check).
  return { interior, faces: g.faces || 0, coming: g.view.layersComing ? g.view.layersComing() : false, massDrawn: g.view.massDrawn ? g.view.massDrawn() : null, builds, tubes: tubes ? tubes.length : 0, mass: globalThis.__massDebug && g.view.massDebug ? g.view.massDebug() : undefined, lights, lit: lightList || [], taa: taaDone ? (g.taaN % TAA_TUNE.samples) + 1 : 0, lightGrid: g.view.groundGrid ? g.view.groundGrid() : null, wallGrid: g.view.wallGrid ? g.view.wallGrid() : null, curtains, decals, decalBinds, strokes, scatter, solids, film, hazeFade, ship: (opts.ship || []).length, bay: (opts.bay || []).length, fauna: (opts.fauna || []).length, actors, trees: g.view.treeCount ? g.view.treeCount() : 0, bbTex: g.view.billboardTextures ? g.view.billboardTextures() : 0, ground, floor, fishShadows: fish, wet: opts.glWet || 0, rain: rainDrops, flakes: snowFlakes, fogVol, haze, snow: opts.glSnow || 0, tracks: opts.tracks ? opts.tracks.n : 0, mirror: reflTex ? mirrorGain : 0, mirrorKept: mirrorStill, mirrorPeak: mirrorProbe, probeFace, probePeak: probeFace >= 0 && g.view.carProbePeak ? (raw) => g.view.carProbePeak(raw) : null, shadowSize: g.view.shadowSize || 0, propShadow: g.view.propShadow || null, lampShadow: g.view.lampShadow || null, hdr: graded, canvas: g.canvas,
    // Handed over only with the city's depth in the float target: the cloud deck goes back for it (blitOf).
    // `held` (windshield.js RENDER_TUNE.overGL): not handed over; the picture stays in the canvas for the layers over it,
    // and glOverPass or the cloud volume's pass hands it over. Only on the float path, where the depth is in the target.
    blit: held ? null : (graded && g.view.hdrLive() ? blitOf(g) : null), held, under: underOn && graded ? opts.under.n : 0,
    skyBack, skyKept: keepSky };
}

// ── INSIDE, THE CITY ONLY WHERE IT CAN BE SEEN (interiorCut) ──
// The screen box, in the canvas's pixels with GL's origin at the bottom left, that every glazed wall of the rooms in
// the frame takes up (`outWalls`, glass/interiors-near.js roomOutWalls, whole walls for the reason given there), each
// clipped to the near side of the eye first so a wall you stand beside is cut where it passes you, not given up on.
// null when there's nothing to cut: no walls, none in front, or a box over CUT_MAX of the screen, where the scissor
// buys nothing. Padded by CUT_PAD pixels for the TAA jitter and the projection's rounding.
const CUT_PAD = 4, CUT_MAX = 0.85, CUT_W = 1e-3;
// The eye's height (tiles) above which a room has no street door, so no glass in view means nothing outside to draw:
// about 6 m, over a ground floor. `__cutBlind = false` / `__cutPortal = false` in the console turn the two rules off, to compare.
const CUT_HIGH = 0.35;
const RENDER_TUNE_CUT = { get blind() { return globalThis.__cutBlind !== false; }, get portal() { return globalThis.__cutPortal !== false; } };
export function interiorCut(list, cam, cssH, W, H) {
  if (!list || !list.length || !(W > 0) || !(H > 0) || !cam) return null;
  const ox = cam.ox || 0, oy = cam.oy || 0, vp = viewProjMatrix(cam, cssH);
  const clip = (p) => { const x = p[0] - ox, y = p[1] - oy, z = p[2];
    return [vp[0] * x + vp[4] * y + vp[8] * z + vp[12], vp[1] * x + vp[5] * y + vp[9] * z + vp[13], vp[3] * x + vp[7] * y + vp[11] * z + vp[15]]; };
  // The screen box of some quads, clipped to the near plane (Sutherland-Hodgman against w = CUT_W), as [x0, y0, x1, y1],
  // or null when none of them is in front of the eye.
  const boxOf = (quads) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, any = false;
    for (const quad of quads) {
      const c = quad.map(clip), out = [];
      for (let i = 0; i < c.length; i++) {
        const a = c[i], b = c[(i + 1) % c.length], ia = a[2] > CUT_W, ib = b[2] > CUT_W;
        if (ia) out.push(a);
        if (ia !== ib) { const t = (CUT_W - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, CUT_W]); }
      }
      for (const p of out) {
        const sx = (p[0] / p[2] * 0.5 + 0.5) * W, sy = (p[1] / p[2] * 0.5 + 0.5) * H;
        if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy; any = true;
      }
    }
    if (!any) return null;
    // on the screen only: a box off one edge joined to one on screen would stretch the union across it
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
    return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
  };
  const join = (A, B) => (!A ? B : !B ? A : [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[2], B[2]), Math.max(A[3], B[3])]);
  const meet = (A, B) => { if (!A || !B) return null; const r = [Math.max(A[0], B[0]), Math.max(A[1], B[1]), Math.min(A[2], B[2]), Math.min(A[3], B[3])]; return r[2] > r[0] && r[3] > r[1] ? r : null; };
  // ⚠ ANOTHER ROOM'S GLASS ONLY THROUGH ONE OF YOURS. Every room near you is on the list, the flats either side of yours
  // included, and their glass is in front of the eye behind your own wall: counted whole, it spread the box over the
  // screen (CUT_MAX) and facing a solid wall drew the whole city (Residence 24, 2026-12-07). So the room the eye is in
  // keeps its own glass, and the rest is counted only inside the screen box of its doorways (roomDoorQuads). A room
  // whose doorways couldn't be worked out (a stair, or none on the list) counts everything, as before.
  const ex = cam.ex || 0, ey = cam.ey || 0, ez = cam.EH || 0;
  const cur = RENDER_TUNE_CUT.portal ? list.find((r) => r.box && ex >= r.box[0] && ex <= r.box[2] && ey >= r.box[1] && ey <= r.box[3] && ez >= r.box[4] && ez <= r.box[5]) : null;
  // and of those, only the rooms your doorways lead to (glass/interiors-near.js roomsReached, put on the list by
  // windshield.js apertureFrame): the bar next door isn't seen from a hall with no door to it
  const reach = cur && list.reachOf === cur ? list.reach : null;
  let box;
  if (cur && Array.isArray(cur.doorQuads)) {
    let other = null;
    for (const r of list) if (r !== cur && r.outWalls && (!reach || reach.has(r))) other = join(other, boxOf(r.outWalls));
    box = join(cur.outWalls ? boxOf(cur.outWalls) : null, meet(other, cur.doorQuads.length ? boxOf(cur.doorQuads) : null));
  } else {
    const all = [];
    for (const r of list) if (!reach || reach.has(r)) for (const q of r.outWalls || []) all.push(q);
    box = boxOf(all);
  }
  // ⚠ NO GLASS IN VIEW ABOVE THE GROUND FLOOR IS NO CITY, not the whole of it: null drew every building behind a solid
  // wall. Down at the street an open street door shows the city and isn't a glazed wall, so there it stays null. One
  // pixel, never zero: the cull divides by the box's size.
  const high = ez > CUT_HIGH && RENDER_TUNE_CUT.blind;
  if (!box) return high ? [0, 0, 1, 1] : null;
  const a = Math.max(0, Math.floor(box[0]) - CUT_PAD), b = Math.max(0, Math.floor(box[1]) - CUT_PAD);
  const c = Math.min(W, Math.ceil(box[2]) + CUT_PAD), d = Math.min(H, Math.ceil(box[3]) + CUT_PAD);
  if (!(c > a && d > b)) return high ? [0, 0, 1, 1] : null;
  if ((c - a) * (d - b) > CUT_MAX * W * H) return null;
  return [a, b, c - a, d - b];
}
