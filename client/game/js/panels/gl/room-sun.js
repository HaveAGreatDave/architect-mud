// GLASS · THE SUN THROUGH A ROOM'S WINDOWS (docs/proposals/room-sun.md, RENDER_TUNE.roomSun).
//
// The day came into a room as a soft glow off each pane (gl/room-light.js uWin*) and never as the sun itself, so no
// window ever laid a bright patch on a floor. Here a point of the room is in the sun when three things hold:
//
//   · THE WAY TO THE SUN GOES OUT THROUGH ONE OF THE ROOM'S OWN PANES (a rectangle test a pane, in the shader). It's
//     what keeps the sun from coming in by an inside doorway, whose far side isn't in this room's mesh to stop it.
//   · NOTHING OF THE ROOM STANDS IN IT: a small depth map of the room's mesh drawn from the sun. The glazing bars, a
//     pair of drapes, the wall's own thickness and the furniture all come out of it, whatever they're shaped like.
//   · AND NOTHING IN THE CITY DOES: the city's own sun map (gl/shadow.js) read just outside the glass, so a window
//     across from a tower is dark while the tower's in the way.
//
// ⚠ THE MAP COVERS THE WINDOWS, NOT THE ROOM. The sun's light is parallel, so all it can reach is what's behind the
// panes as the sun sees them. Fitted to them, a sash gets the whole map to itself and its bars are sharp in 1024 texels.
// ⚠ IT'S DRAWN ONLY WHEN SOMETHING MOVES: the sun by `step` degrees, the room's mesh, a chair drawn out. Every look-up
// uses the direction the map was drawn with (`to` on the map), never the frame's, or the patch slides off its window.
// ⚠ A DEPTH TEXTURE IS READ NEAREST AND COMPARED BY HAND, for the reason in gl/shadow.js.
import { texture2D } from './core/texture.js';
import { multiply } from './core/mat4.js';

// `on` the whole thing; `k` how bright the sun is on a floor square to it, in the lamps' own units; `unlit` the same in a
// room with its lamps off; `size` the map's texels a side; `maps` rooms that hold one at
// once, nearest first; `step` degrees the sun turns before a map is drawn again, and `every` the fewest ms between two
// (a ship under way turns her rooms all the time); `soft` the sun's own width, 1 its half a degree; `grow` metres a
// pane's rectangle is let out by, the map drawing the true edge; `out` metres past the glass the city's map is read;
// `near` metres outside the panes that still cast (a balcony's rail), `reach` metres in that take it;
// `city` and `people` whether the city's buildings and the room's people stand in it; `fig` how much of it somebody
// standing in it takes, and `shaft` how much the air in a room with a `mood` throws back (gl/room-air.js)
export const ROOM_SUN = { on: 1, fig: 0.42, shaft: 10, k: 2.2, unlit: 2.2, size: 1024, maps: 6, step: 0.08, every: 200, soft: 1, grow: 0.05, out: 0.6, near: 4, reach: 70, city: 1, people: 1 };
// what the last frame did: the rooms with the sun on a pane, how many maps it drew, how many since the page loaded, how
// many people were drawn into one (-1: their shader is still linking), and
// why there was no sun at all
export const ROOM_SUN_STATS = { rooms: 0, drawn: 0, total: 0, people: 0, why: '' };
// `await __glassWorker.call('__roomSun', { k: 0 })` tunes it in the game, and answers with the numbers above
globalThis.__roomSun = (o = {}) => ({ ...Object.assign(ROOM_SUN, o), stats: { ...ROOM_SUN_STATS } });
export const SUN_PANES = 6;
export const SUN_MAP_UNIT = 18, SUN_CITY_UNIT = 19;   // neither is used by the rooms' program for anything else; whoever else has them binds them every draw
// ⚠ THE PEOPLE AND THE AIR READ THEM ON TWO MORE. A portrait face is on 18 (gl/figure-hd.js PORTRAIT_UNIT), so one person
// with one would hand their face to everybody after them as the sun's map; and the air has the way of the light on 19.
export const SUN_LIVE_UNITS = [12, 13];
const BLIND_PITCH = 0.05;   // the slats' spacing (gl/room-shutters.js blindAt)

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// THE FRAME'S SUN AS A ROOM TAKES IT: { to, k, c }, toward it in GLASS's axes (x east, y south, z up), how strong
// (cloud, dusk and the horizon) and its colour, or null when there's none to let in. `sun` is windshield.js sunFx.
// ⚠ `len` AND `dir`, AS THE CITY'S SHADOWS HAVE THEM (camera.js lightMatrix), never `elev`, which is another angle: by it
// the patch on the floor and the shadow on the street outside would disagree about where the sun is.
// ⚠ NEVER `castDir`: after dark that's the moon.
export function sunThrough(sun, night = 0) {
  if (!ROOM_SUN.on || !sun || !sun.dir || !(sun.len > 0) || !(sun.elev > 0)) return null;
  const k = (1 - clamp01(night)) * clamp01(((sun.hard ?? 1) - 0.15) / 0.85) * sstep(0, 0.18, sun.elev);
  if (!(k > 0.02)) return null;
  const low = 1 - sstep(0.1, 0.8, sun.elev), a = [1, 0.95, 0.85], b = [1, 0.68, 0.38];
  return { to: unit([sun.dir[0] * sun.len, sun.dir[1] * sun.len, 1]), k, c: a.map((v, i) => v + (b[i] - v) * low) };
}

// A direction of GLASS's axes in a room's own frame, by its matrix (turned and scaled evenly, so its transpose undoes it)
export const intoRoom = (M, d) => unit([M[0] * d[0] + M[1] * d[1] + M[2] * d[2], M[4] * d[0] + M[5] * d[1] + M[6] * d[2], M[8] * d[0] + M[9] * d[1] + M[10] * d[2]]);

// A BALCONY'S GLASS DOOR, as one more pane for the sun alone: { p, n, a, b } in the room's frame, or null with no balcony.
// The room's own list leaves it out (gl/room-mesh.js `windows`), and so does the soft day off each pane, which was tuned
// without it. Its head is the front glass's, as the mesh cuts the opening (`glassTop`), or an ordinary door's.
export function balconyPane(L) {
  const S = L?.spec, B = S?.balcony;
  if (!B || !Array.isArray(B.door)) return null;
  const [d0, d1] = B.door, top = (S.windows || []).find((q) => q.kind === 'curtain' && q.wall === 'front')?.y1 || Math.min(2.05, (+S.h || 3) - 0.3);   // (its carDoorH)
  const p = L.world((d0 + d1) / 2, 0.02, top / 2), a = L.world(d0, 0, 0), b = L.world(d1, 0, 0), i = L.world(0, 1, 0), o = L.world(0, 0, 0);
  return { p, n: unit([i[0] - o[0], 0, i[2] - o[2]]), a: [b[0] - a[0], 0, b[2] - a[2]], b: [0, top, 0] };
}
// every pane of a room's row the sun could use
const panesOf = (r) => (r.sunDoor ? [...(r.wins || []), r.sunDoor] : r.wins);

// THE PANES THE SUN COMES IN BY: [{ p, n, a, b }] of `wins` (gl/room-mesh.js drawPane's rows: the glass's middle, the way
// into the room, its two spans), those that face it, the ones that let in most first, up to SUN_PANES
export function sunPanes(wins, to) {
  const out = [];
  for (const w of wins || []) {
    if (!w || !w.p || !w.n || !w.a || !w.b) continue;
    const d = -dot(w.n, to);
    if (d > 0.05) out.push({ p: w.p, n: w.n, a: w.a, b: w.b, fan: !!w.fan, w: d * Math.hypot(...w.a) * Math.hypot(...w.b) });
  }
  return out.sort((x, y) => y.w - x.w).slice(0, SUN_PANES);
}

// How much of the sun a pane lets by, from the cosine it meets the glass at: nearly all of it square on, and next to none
// along it, where glass is a mirror. Nothing at the 0.05 sunPanes drops a pane at, so none ever comes or goes in one step.
export const glassLets = (c) => sstep(0.05, 0.5, c);

// The room's frame to the map: x and y across the panes as the sun sees them, z along its light. Returns { vp
// (column-major), w, h, d }, the metres the map spans each way, or null with no panes.
export function beamMatrix(panes, to, out = new Float32Array(16)) {
  if (!panes.length) return null;
  const L = [-to[0], -to[1], -to[2]], R = unit(cross(Math.abs(L[1]) > 0.98 ? [1, 0, 0] : [0, 1, 0], L)), U = cross(L, R);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const q of panes) {
    for (const [i, j] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      const c = [0, 1, 2].map((k) => q.p[k] + q.a[k] * i + q.b[k] * j), x = dot(R, c), y = dot(U, c), z = dot(L, c);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
  }
  const pad = 0.15; x0 -= pad; x1 += pad; y0 -= pad; y1 += pad; z0 -= ROOM_SUN.near; z1 += ROOM_SUN.reach;
  const w = x1 - x0, h = y1 - y0, d = z1 - z0;
  for (let k = 0; k < 3; k++) { out[k * 4] = R[k] * 2 / w; out[k * 4 + 1] = U[k] * 2 / h; out[k * 4 + 2] = L[k] * 2 / d; out[k * 4 + 3] = 0; }
  out[12] = -(x1 + x0) / w; out[13] = -(y1 + y0) / h; out[14] = -(z1 + z0) / d; out[15] = 1;
  return { vp: out, w, h, d };
}

// The city's map for a room's panes: the first of `maps` (the near cascade, then the whole city's) that holds every one of
// them. ⚠ The near one is a box round the eye, and a point outside a map reads as lit: a high flat's panes can be over it.
export function cityMapFor(maps, panes, M) {
  for (const m of maps || []) {
    if (!m || !m.tex || !m.vp) continue;
    const v = m.vp;
    if (panes.every(({ p }) => {
      const x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], y = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], z = M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14];
      return [0, 1, 2].every((k) => Math.abs(v[k] * x + v[4 + k] * y + v[8 + k] * z + v[12 + k]) < 0.97);
    })) return m;
  }
  return null;
}

// How much of a pane's height is clear under a room's shutters (from its foot up), and its blinds' cover (0 none, 1 shut)
export const clearOf = (sh) => ({ up: sh ? 1 - clamp01(sh.drop || 0) : 1, vane: sh ? clamp01(sh.vane || 0) : 0 });

// The shader's half, in pieces so each program takes no more of it than it needs. `sunPane` is the pane the way to the sun
// leaves by, and `sunPast` what stands in it after that. A room asks both at every pixel (`sunIn`), and its air works out
// each pane's whole beam for itself (gl/room-air.js).
// ⚠ A PERSON ASKS `sunPane` AT EACH VERTEX. All it does for them is keep the sun out of an inside doorway, since the map
// draws every true edge, so its loop stays out of their four big programs, which take most of a minute to compile cold
// (what's left adds 2 to 4 percent, timed side by side with the old source, 2026-12-29).
// ⚠ `sunIn` HAS ONE CALL SITE in a program (a big function inlined over and over is what crashed Direct3D's compiler:
// gl/room-shutters.js). Everything's in the room's frame, and in explicit levels, so it can sit in any branch.
//   uSunTo     toward the sun, and how many panes it comes in by (0: none, or the pass is off)
//   uSunBlind  the panes' clear height (0 to 1 from the foot), the blinds' cover, one over their pitch, the sun's half width a metre
//   uSunPN     the way into the room, and how much of the sun that glass lets by at this angle
//   uSunPA, PB each span over its length squared, and half of it let out by 'grow'
//   uSunK      a texel, one over the metres the map spans each way, and the bias
//   uSunCityK  on, a texel, the bias, metres past the glass
export const SUN_HEAD_GLSL = `
uniform highp vec4 uSunTo, uSunBlind;
`;
// x how much of the sun the pane lets by (0: it leaves by none), y the metres up it, z the metres to it
export const SUN_PANE_GLSL = `
uniform vec3 uSunPP[${SUN_PANES}];
uniform vec4 uSunPN[${SUN_PANES}], uSunPA[${SUN_PANES}], uSunPB[${SUN_PANES}];
vec3 sunPane(vec3 p) {
  vec3 s = uSunTo.xyz;
  for (int i = 0; i < ${SUN_PANES}; i++) {
    if (float(i) >= uSunTo.w) break;
    float t = dot(uSunPP[i] - p, uSunPN[i].xyz) / min(dot(s, uSunPN[i].xyz), -1e-4);
    if (t < -0.3) continue;   // (a hand past the glass, for the reveal and the sill)
    vec3 q = p + s * t - uSunPP[i];
    float a = dot(q, uSunPA[i].xyz), b = dot(q, uSunPB[i].xyz);
    if (abs(a) > uSunPA[i].w || abs(b) > uSunPB[i].w || b + 0.5 > uSunBlind.x) continue;
    return vec3(uSunPN[i].w, (b + 0.5) / max(length(uSunPB[i].xyz), 1e-4), max(t, 0.0));
  }
  return vec3(0.0);
}
`;
export const SUN_MAPS_GLSL = `
uniform highp sampler2D uSunMap;    // the room from the sun, depth
uniform highp sampler2D uSunCity;   // the city from the sun, depth
uniform mat4 uSunVP, uSunCityVP;    // the room's frame to each
uniform vec3 uSunC;                 // its colour and strength
uniform vec4 uSunK, uSunCityK;
`;
// `slatRun`: the share of a run of slats 'c' of their pitch wide, as a window 'w' pitches wide at 'x' sees them.
// ⚠ 'taps' ARE ITS PRICE: twelve for a floor, four for a person. They lie in a disc the width of the sun from here, turned a little at each pixel, so a soft edge has no rings in it.
const pastGLSL = (taps, cityTaps) => `
float slatRun(float x, float c) { float i = floor(x + 0.5); return i * c + clamp(x - i, -0.5 * c, 0.5 * c); }
float sunPast(vec3 p, vec3 w) {
  if (w.x <= 0.0) return 0.0;
  vec3 s = uSunTo.xyz;
  float lit = w.x, wide = w.z * uSunBlind.w;
  if (uSunBlind.y > 0.0) {
    float x = w.y * uSunBlind.z, b = max(2.0 * wide * uSunBlind.z, 0.06);
    lit *= 1.0 - (slatRun(x + 0.5 * b, uSunBlind.y) - slatRun(x - 0.5 * b, uSunBlind.y)) / b;
    if (lit <= 0.0) return 0.0;
  }
  if (uSunCityK.x > 0.5) {
    vec3 c = (uSunCityVP * vec4(p + s * (w.z + uSunCityK.w), 1.0)).xyz * 0.5 + 0.5;
    if (all(greaterThan(c, vec3(0.001))) && all(lessThan(c, vec3(0.999)))) {
      float r = c.z - uSunCityK.z, t = uSunCityK.y * 0.75;
      ${cityTaps > 1 ? `lit *= 0.25 * (step(r, textureLod(uSunCity, c.xy + vec2(-t, -t), 0.0).r) + step(r, textureLod(uSunCity, c.xy + vec2(t, -t), 0.0).r)
        + step(r, textureLod(uSunCity, c.xy + vec2(-t, t), 0.0).r) + step(r, textureLod(uSunCity, c.xy + vec2(t, t), 0.0).r));` : 'lit *= step(r, textureLod(uSunCity, c.xy, 0.0).r);'}
      if (lit <= 0.0) return 0.0;
    }
  }
  vec3 m = (uSunVP * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (m.z >= 1.0) return 0.0;
  float r = m.z - uSunK.w, turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), sum = 0.0;
  vec2 reach = max(vec2(wide) * uSunK.yz, vec2(uSunK.x));
  for (int i = 0; i < ${taps}; i++) {
    float k = sqrt((float(i) + 0.5) / ${taps}.0), a = turn + float(i) * 2.3999632;
    sum += step(r, textureLod(uSunMap, m.xy + vec2(cos(a), sin(a)) * k * reach, 0.0).r);
  }
  return lit * sum / ${taps}.0;
}
`;
export const FIG_SUN_GLSL = pastGLSL(4, 1);
// how much of the sun falls at a point of the room, 0 to 1; `face` the surface's own normal
export const ROOM_SUN_GLSL = pastGLSL(12, 4) + `
float sunIn(vec3 p, vec3 face) {
  if (uSunTo.w < 0.5 || dot(face, uSunTo.xyz) <= 0.0) return 0.0;
  p += face * 0.012;
  return sunPast(p, sunPane(p));
}
`;

// THE MAPS, one a room, up to ROOM_SUN.maps. `cast(e, vp)` draws a room's solid parts, depth only, through a matrix
// (gl/interiors.js sunCast). Null if the target won't complete, and then no room has any sun.
export function createRoomSun(gl, cast) {
  const pool = [];   // { tex, fb, key, h, to, sig, vp, w, h2, d, at, seen }
  let frameNo = 0, failed = false, crowdMap = null, liveOf = null;   // `crowdMap` a copy of one room's map with its people drawn in, `liveOf` whose this frame
  const city = new Float32Array(16), M4 = new Float32Array(16);
  const PP = new Float32Array(SUN_PANES * 3), PN = new Float32Array(SUN_PANES * 4), PA = new Float32Array(SUN_PANES * 4), PB = new Float32Array(SUN_PANES * 4);
  function target() {
    const n = Math.min(ROOM_SUN.size, gl.getParameter(gl.MAX_TEXTURE_SIZE) || ROOM_SUN.size);
    const tex = texture2D(gl, { w: n, h: n, depth: true });
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.deleteFramebuffer(fb); gl.deleteTexture(tex); return null; }
    return { tex, fb, size: n, key: null, h: null, to: null, sig: '', vp: new Float32Array(16), seen: 0, at: -1e9 };
  }
  const drop = (m) => { gl.deleteTexture(m.tex); gl.deleteFramebuffer(m.fb); };
  // a chair drawn out from its table is somewhere else in the light
  const sigOf = (r) => { const S = r.slide; let k = Number.isFinite(r.top) ? r.top.toFixed(3) : ''; if (S && S.n > 0) for (let i = 0; i < S.n * 4; i++) k += ',' + S.A[i].toFixed(3); return k; };
  // PEOPLE STAND IN THE LIGHT TOO. The nearest room with somebody in it has its kept map copied, and them drawn into the
  // copy, every frame: the furniture isn't drawn again for it. One room, since it's the one you're looking at them in.
  function crowd(list, people) {
    liveOf = null; ROOM_SUN_STATS.people = 0;
    if (!people || !ROOM_SUN.people) return false;
    for (const e of list) {
      const m = pool.find((q) => q.key === e.r.key && q.seen === frameNo), recs = m && e.r.figLive && e.r.figLive.recs;
      if (!recs || !recs.length) continue;
      if (crowdMap && crowdMap.size !== m.size) { drop(crowdMap); crowdMap = null; }
      crowdMap ||= target();
      if (!crowdMap) return false;
      gl.activeTexture(gl.TEXTURE0 + SUN_MAP_UNIT); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, m.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, crowdMap.fb);
      gl.blitFramebuffer(0, 0, m.size, m.size, 0, 0, m.size, m.size, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, crowdMap.fb); gl.viewport(0, 0, m.size, m.size);
      gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      if (people(m.vp, recs)) { liveOf = m; ROOM_SUN_STATS.people = recs.length; } else ROOM_SUN_STATS.people = -1;
      return true;
    }
    return false;
  }
  const usable = () => ROOM_SUN.on && !failed;
  return {
    // Before the rooms are drawn: which of `list` ({ r, h }, nearest the eye first) have the sun in them, and their maps
    // drawn again where something's moved. The first may always be drawn; past it, one a frame. `people(vp, recs)` draws a
    // room's people's depth (gl/figure-hd.js depth). It binds targets of its own, so call it before the frame's, and put
    // that back after. True if it bound one.
    prepare(list, sun, people = null) {
      liveOf = null;
      const S = ROOM_SUN_STATS; S.rooms = 0; S.drawn = 0; S.why = !sun ? 'no sun' : !usable() ? 'off' : '';
      if (S.why) return false;
      frameNo++;
      const now = performance.now(), near = Math.cos(ROOM_SUN.step * Math.PI / 180);
      let more = 1, first = true;
      for (const e of list) {
        if (S.rooms >= ROOM_SUN.maps) break;
        const { r, h } = e, to = intoRoom(r.M, sun.to), panes = sunPanes(panesOf(r), to);
        if (!panes.length) continue;
        S.rooms++;
        let m = pool.find((q) => q.key === r.key);
        const own = first; first = false;
        const sig = sigOf(r), kept = m && m.h === h && m.sig === sig;
        if (kept) m.seen = frameNo;
        if (kept && (dot(m.to, to) >= near || now - m.at < ROOM_SUN.every)) continue;
        if (!own && more <= 0) continue;
        if (!m) {
          if (pool.length < ROOM_SUN.maps) { m = target(); if (!m) { failed = true; console.warn('[interiors] no sun through the windows: its map would not build'); return true; } pool.push(m); }
          else m = pool.reduce((a, q) => (q.seen < a.seen ? q : a));
        }
        if (!own) more--;
        const B = beamMatrix(panes, to, m.vp);
        Object.assign(m, { key: r.key, h, to, sig, w: B.w, hh: B.h, d: B.d, at: now, seen: frameNo });
        gl.activeTexture(gl.TEXTURE0 + SUN_MAP_UNIT); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.fb); gl.viewport(0, 0, m.size, m.size);
        gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
        gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
        // (slope-scaled, as gl/shadow.js: a floor under a low sun spans many texels' depth in one)
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 2);
        cast(e, m.vp);
        gl.polygonOffset(0, 0); gl.disable(gl.POLYGON_OFFSET_FILL);
        S.drawn++; S.total++;
      }
      return crowd(list, people) || S.drawn > 0;
    },
    // A room's uniforms, whatever pass it's being drawn in. `M0` is its matrix about the window, never the mirror's
    // reflection of it (the sun and the city don't turn over in a glass). `cityMaps` is gl/shadow.js's, the near one first, or null.
    // `lit` false for a room with its lamps off. True if the sun's in it. For its people and its air, `live`: on their own
    // units, and off the map without the people, who would shade themselves in it.
    set(u, r, M0, sun, cityMaps, lit = true, live = false) {
      const m = sun && usable() ? pool.find((q) => q.key === r.key && q.seen === frameNo) : null, panes = m ? sunPanes(panesOf(r), m.to) : [];
      const sh = clearOf(r.shutLive);
      if (!panes.length || sh.up <= 0) { gl.uniform4f(u('uSunTo'), 0, 0, 0, 0); return false; }
      const k = sun.k * (lit ? ROOM_SUN.k : ROOM_SUN.unlit) * (r.dayK ?? 1);
      gl.uniform4f(u('uSunTo'), m.to[0], m.to[1], m.to[2], panes.length);
      gl.uniform3f(u('uSunC'), sun.c[0] * k, sun.c[1] * k, sun.c[2] * k);
      gl.uniform4f(u('uSunK'), 1 / m.size, 1 / m.w, 1 / m.hh, 0.006 / m.d);
      gl.uniform4f(u('uSunBlind'), sh.up >= 1 ? 9 : sh.up, sh.vane, 1 / BLIND_PITCH, 0.00465 * ROOM_SUN.soft);
      gl.uniformMatrix4fv(u('uSunVP'), false, m.vp);
      panes.forEach((q, i) => {
        const la = Math.max(1e-3, dot(q.a, q.a)), lb = Math.max(1e-3, dot(q.b, q.b)), g = ROOM_SUN.grow;
        PP.set(q.p, i * 3); PN.set([q.n[0], q.n[1], q.n[2], glassLets(-dot(q.n, m.to))], i * 4);
        PA.set([q.a[0] / la, q.a[1] / la, q.a[2] / la, 0.5 + g / Math.sqrt(la)], i * 4);
        PB.set([q.b[0] / lb, q.b[1] / lb, q.b[2] / lb, 0.5 + g / Math.sqrt(lb)], i * 4);
      });
      gl.uniform3fv(u('uSunPP'), PP); gl.uniform4fv(u('uSunPN'), PN); gl.uniform4fv(u('uSunPA'), PA); gl.uniform4fv(u('uSunPB'), PB);
      const C = ROOM_SUN.city ? cityMapFor(cityMaps, panes, M0) : null;
      gl.uniform4f(u('uSunCityK'), C ? 1 : 0, C ? C.texel : 0, C ? C.bias : 0, ROOM_SUN.out);
      if (C) { M4.set(M0); multiply(C.vp, M4, city); gl.uniformMatrix4fv(u('uSunCityVP'), false, city); }
      const [a, b] = live ? SUN_LIVE_UNITS : [SUN_MAP_UNIT, SUN_CITY_UNIT];
      gl.activeTexture(gl.TEXTURE0 + a); gl.bindTexture(gl.TEXTURE_2D, !live && liveOf === m ? crowdMap.tex : m.tex);
      gl.activeTexture(gl.TEXTURE0 + b); gl.bindTexture(gl.TEXTURE_2D, C ? C.tex : null); gl.activeTexture(gl.TEXTURE0);
      return true;
    },
    // both off their units once the rooms are drawn, or the next map drawn would be read while it's written
    release() {
      for (const k of [SUN_MAP_UNIT, SUN_CITY_UNIT, ...SUN_LIVE_UNITS]) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, null); }
      gl.activeTexture(gl.TEXTURE0);
    },
    dispose() { for (const m of pool) drop(m); pool.length = 0; if (crowdMap) drop(crowdMap); crowdMap = liveOf = null; },
  };
}
