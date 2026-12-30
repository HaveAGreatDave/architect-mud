// GLASS 2 · THE STREET'S CLOSE-UP LEVEL: the nearest people on the pavement drawn as the Room Stage draws
// them, with figure.js's close-up figure (gl/figure-hd.js), not the crowd's baked body.
//
// The ladder (docs/proposals/street-people-ladder.md), all off one look (gl/room-people.js streetLook):
//
//   close-up   the Room Stage's own figure, posed on the CPU by figurePeople and skinned on the GPU; `hd`
//              within FIGURE_LOD's few metres and `lite` past them. At most STREET_HD.max people.
//   crowd      the baked body with the street's heads (gl/actors.js), instanced
//   far        the far body, a few hundred vertices on the same clips
//   billboard  the canvas card, in the coat's tone
//
// ROOM and GLASS don't share a frame. A room is metres with Y up; the street is map-window tiles with Z up,
// and the crowd's body is placed in it mirrored (forward F, its left hand on (F.y, -F.x), gl/actors.js VERT).
// So the figures are posed in a room frame laid on the street, metres about an anchor at the eye's foot:
// room X along tile x, room Y up, room Z along tile y. That's a mirror, as the crowd's own placing is, and
// it's what keeps the close-up figure's left hand where the crowd's is. `M` takes that frame into tiles and
// the street's view-projection takes it from there; the figure's shader never knows it's outdoors.
//
// The light is the room's (gl/room-light.js) told about the street: the sun or the moon as a far lamp,
// the nearest street lights as lamps, no panes, no indoors, and `uStreet` to leave out the room's
// vignette and hand GLASS's float target linear light.
//
// The crowd still draws everybody into the mirror; in the main pass and the ink's depth prepass it hides
// whoever this draws (gl/actors.js uHideHD) once this layer's program has linked. Until then the crowd
// draws them, so nobody blinks out while the 114k-character shader compiles.

import { figurePeople, figureLooks } from './room-people.js';
import { eyeInHead } from '../seat-eye.js';
import { cpuMark } from './core/timer.js';
import { FIGURE_CROWN, FIGURE_BONE } from '../figure.js';
import { figureAhead } from '../figure-ahead.js';
import { figureQueue } from './figure-queue.js';
import { viewProjMatrix, multiply, eyePos } from './camera.js';
import { HOUSE, turnInkOf } from './house-style.js';
import { LIN, linRgb } from './colour.js';
import { setRoomLight as roomLight } from './room-light-uniforms.js';
import { createStreetBeasts, streetKit } from './street-beasts.js';   // an enemy's gear, skinned off its pose
import { createBatch } from './ballpark-mesh.js';
import { weaponProps, phoneProps } from './room-held.js';             // a fighter's weapon in the hand (fight-strike.js), and a phone
// the X-ray and the limbs off (gl/street-xray.js), loaded the first time somebody dies or loses one: it brings the
// rink's mesh code with it, which nobody else on the street needs
let XR = null, _xrP = null;
const xrNow = () => { if (!XR && !_xrP) _xrP = import('./street-xray.js').then((m) => { XR = m; }).catch(() => { _xrP = null; }); return XR; };

// `on` 0 is the crowd for everybody, as before. `px` is how tall somebody is on the screen, in device pixels,
// before they're drawn close up, and `off` the share of that they drop back under (so a figure on the line
// doesn't flicker). `max` is how many at once, nearest first. The street's figure is 1.776 m, so 100 px is a
// head about 13 px tall: far enough off that the change from the crowd's body to the close-up figure doesn't
// show (at 260 px, a 34 px head, it did, 2026-11-15). Most are drawn at the lite level out there.
// `nodM`: how near (metres) somebody who knows you has to be before they nod; `nodAgainMs`: and not again for this long
export const STREET_HD = { on: 1, px: 100, off: 0.8, max: 16, hdPx: 0, nodM: 4, nodAgainMs: 45000, idles: 1 };
// Which close-up level, by size on screen rather than the room's metres (FIGURE_LOD): the street's camera zooms, and
// someone 10 m off through a long lens filled the frame at the lite level. `hdPx` up, back to lite under `off` of it.
// A ROOM'S PEOPLE OUT OF VIEW AREN'T DRAWN: the vat hall has eighteen sleepers of the full figure, and all eighteen went
// to the GPU whichever way you looked (9 ms of it, 2026-12-15). `inView` is a ball round the pelvis, big enough for
// anybody laid out flat with their arms over their head and a line of ink on them, against the view's four sides and the
// plane behind you. `VP` is the pass's own, so a mirror's and the probe's are tested against theirs.
export const ROOM_CULL = { on: 1, r: 1.6 };
export function inView(VP, r) {
  const R = r.rows;
  if (!R) return true;
  const o = FIGURE_BONE.pelvis * 12, y = 0.95;
  const p = [R[o + 1] * y + R[o + 3], R[o + 5] * y + R[o + 7], R[o + 9] * y + R[o + 11]];
  const row = (i) => [VP[i], VP[i + 4], VP[i + 8], VP[i + 12]], X = row(0), Y = row(1), W = row(3);
  const clear = (a, b, k) => {
    const A = a[0] + b[0] * k, B = a[1] + b[1] * k, C = a[2] + b[2] * k, D = a[3] + b[3] * k;
    return A * p[0] + B * p[1] + C * p[2] + D > -ROOM_CULL.r * Math.hypot(A, B, C);
  };
  return clear(W, X, 1) && clear(W, X, -1) && clear(W, Y, 1) && clear(W, Y, -1) && clear(W, X, 0);
}
// Phones keep the crowd: GLASS Lite already leaves street life out there (a low setting; 'full' opts out).
const PHONE = (() => {
  try {
    const mm = globalThis.matchMedia, sc = globalThis.screen;
    if (typeof mm !== 'function' || !sc) return false;
    if (globalThis.localStorage?.getItem('architect_gl_tier') === 'full') return false;
    return mm('(pointer: coarse)').matches && Math.min(sc.width || 0, sc.height || 0) < 600;
  } catch { return false; }
})();
// What the last frames did, for a bench: candidates, drawn close up, and the CPU spent posing them.
// YOUR BODY AS IT WAS LAST DRAWN (freelook-view.js owHeldSelfRec): the posed record and the body it was posed from,
// so what's in your hand is hung on the very hand that's drawn, not on a second body posed apart that never quite
// matched it (the X-90 floated off the fingers and shook, David, 2026-12-08). `t` is when it was posed.
export const streetSelf = { rec: null, body: null, t: 0 };
export const streetHdStats = { cand: 0, drawn: 0, poseMs: 0, ready: false, tallest: 0 };
// From the console: __streetHD.tune.px = 120 to bring people close up sooner, .on = 0 for the crowd alone.
globalThis.__streetHD = { tune: STREET_HD, stats: streetHdStats };

// The room frame's world(a, b, h): a along tile x, h up, b along tile y (see above).
const FRAME = { world: (a, b, h) => [a, h, b], r: [1, 0, 0], f: [0, 0, 1], baseAt: () => 0 };
const SUN_M = 200;       // how far off the sun's lamp stands, in metres: far enough that it's a direction
const LAMPS = 14;
// setLight's uniforms, filled again every draw (uniform*fv copies them, so one set does every context)
const LP = new Float32Array(LAMPS * 3), LK = new Float32Array(LAMPS), TINT = new Float32Array(LAMPS * 3), NO_ROOM = new Float32Array(LAMPS);

// ⚠ LOADED THE FIRST TIME SOMEBODY IS CLOSE ENOUGH, NOT WITH GLASS. figure-hd.js declares its programs for every
// new context's prewarm (programs.js), and its lit shader is ~114k characters: imported here statically, every
// GLASS context (the room's window worker included) would compile it at birth whether a person ever came near.
let figMod = null, figLoading = null, figFailed = false;
const loadFigure = () => (figLoading ??= import('./figure-hd.js').then((m) => { figMod = m; }, (e) => { figFailed = true; console.warn('street close-up off:', e && e.message); }));
// for a view that opens on your own body (the In Between, freelook-view.js loadPackMods): start the load now, and
// say whether it's settled (true once it failed too, so nothing waits on a close-up that's off)
export function closeUpWarm() { loadFigure(); return !!figMod || figFailed; }

const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
// A posed body's rows turned about its feet by `lean` [axis x, axis y (tiles, horizontal), angle, pivot height]: the
// tiles' (x, y) is the room frame's (X, Z), and its feet are the body's `at` and `lift` (street-hd.js pose). In place.
export function leanRows(rows, lean, body) {
  const [ax, ay, ang] = lean;
  if (!(Math.abs(ang) > 1e-4) || !body) return;
  // (the room frame is the tiles' mirrored, so the same turn there is the other way: -ang, or he'd lean away from the
  // crowd's body of him, gl/actors.js tumbleV)
  const l = Math.hypot(ax, ay) || 1, kx = ax / l, kz = ay / l, c = Math.cos(ang), sn = Math.sin(-ang), t = 1 - c;
  // Rodrigues about k = (kx, 0, kz), as rows of a 3x3
  const R = [c + kx * kx * t, -kz * sn, kx * kz * t, kz * sn, c, -kx * sn, kz * kx * t, kx * sn, c + kz * kz * t];
  const P = [body.at[0], body.lift || 0, body.at[1]];
  for (let o = 0; o + 12 <= rows.length; o += 12) {
    const m = [rows[o], rows[o + 1], rows[o + 2], rows[o + 4], rows[o + 5], rows[o + 6], rows[o + 8], rows[o + 9], rows[o + 10]];
    const tv = [rows[o + 3] - P[0], rows[o + 7] - P[1], rows[o + 11] - P[2]];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) rows[o + i * 4 + j] = R[i * 3] * m[j] + R[i * 3 + 1] * m[3 + j] + R[i * 3 + 2] * m[6 + j];
      rows[o + i * 4 + 3] = R[i * 3] * tv[0] + R[i * 3 + 1] * tv[1] + R[i * 3 + 2] * tv[2] + P[i];
    }
  }
}
// YOUR HEAD IS THE CAMERA (`pin` on your record, freelook-view.js fpSelf: climbing into the pipe). The posed body,
// after every turn, lean and stature scale, is moved whole so its eyes are at the camera's eye (`eye`, this frame's),
// or `back` metres behind it along the way the body faces; `k` how much of the way (0 leaves it where it was put). So
// however the climb places the body or the clip moves the head, the head can't come away from the camera.
// ⚠ BIND_EYE is the point between the eyes in the figure's bind pose (FIGURE_BONES: the head joint at 1.53).
const BIND_EYE = [0, 1.61, 0.08];
export function pinRows(rows, pin, hd, eye) {
  const k = Math.max(0, Math.min(1, pin.k ?? 1)), o = FIGURE_BONE.head * 12;
  if (!(k > 0) || !(o + 12 <= rows.length)) return;
  const e = [0, 1, 2].map((i) => rows[o + i * 4] * BIND_EYE[0] + rows[o + i * 4 + 1] * BIND_EYE[1] + rows[o + i * 4 + 2] * BIND_EYE[2] + rows[o + i * 4 + 3]);
  // (the crowd's forward is (cos hd, sin hd) in tiles, which this frame lays out as (x, -, z))
  const b = pin.back || 0, T = [eye[0] - Math.cos(hd) * b, eye[1], eye[2] - Math.sin(hd) * b];
  const d = [(T[0] - e[0]) * k, (T[1] - e[1]) * k, (T[2] - e[2]) * k];
  for (let q = 0; q + 12 <= rows.length; q += 12) { rows[q + 3] += d[0]; rows[q + 7] += d[1]; rows[q + 11] += d[2]; }
}
export function createStreetHD(gl) {
  let fig = null;
  // (with the censor's panels: the vat hall's sleepers, drawn through this layer in one-world, are bare, drawRoom)
  const layer = () => fig || (figMod ? (fig = figMod.createFigureLayer(gl, { half: PHONE, panels: true })) : (loadFigure(), null));
  // who's close up, kept a frame to the next so the line has a margin (STREET_HD.off)
  const held = new Set(), hdHeld = new Set();
  let chosen = [], recs = [], stood = [], posedFor = -1, frame = 0;
  // an enemy's gear (gl/bestiary.js `gear`: a blade, a pipe, a gas mask, plates), built on its bones each frame from
  // the posed rows as the bestiary page builds it, and drawn after the bodies (`gear` on the crowd's record is its id)
  let gearL = null, gearList = [], weaponBatch = null;
  // Each recipe's kit is built once and kept (gearMesh), per state its `gearKey` names; only a recipe's `gearLive` part
  // (a Clonejacker's sparks) is built each frame. Each body keeps its batch (gearPool), so a frame makes no buffer.
  // Building the whole kit every frame ran a tab out of memory in a fight with three Clonejackers (2026-12-18).
  const gearMeshes = new Map(), gearPool = [];
  const GEAR_KEEP = 16;
  function gearMesh(X, id, rcp, t, pose) {
    const key = id + '|' + (rcp.gearKey ? rcp.gearKey(t, pose) : '');
    let M = gearMeshes.get(key);
    if (!M) {
      const B = X.beastMesh();
      rcp.gear(B, t, pose, rcp.gearLive ? 'still' : undefined);
      // kept packed: a Clonejacker's kit is about 2 MB so, against 4 MB in the builder's own arrays
      M = { P: Float32Array.from(B.P), N: Float32Array.from(B.N), C: Float32Array.from(B.C), U: Float32Array.from(B.U), M: Float32Array.from(B.M), B: Int16Array.from(B.B) };
      if (gearMeshes.size >= GEAR_KEEP) gearMeshes.delete(gearMeshes.keys().next().value);
    } else gearMeshes.delete(key);
    gearMeshes.set(key, M);   // most recently used last
    return M;
  }
  // A kill seen through, and the limbs it takes off (gl/street-xray.js). `death` on the crowd's record is
  // { at (performance.now() of the fall), part, crit, seed }; for XRAY.ms from it the body is drawn as the rink's X-ray,
  // slowed (XRAY.slow), and a critical kill on a limb takes it off and throws it. The pieces lie where they land as long
  // as their body is still being sent.
  const XRAY = { ms: 1300, lead: 220, slow: 0.35 };
  const RINK_PART = { head: 'head', left_arm: 'armL', right_arm: 'armR', left_leg: 'legL', right_leg: 'legR' };
  let xrayL = null, xrayItems = [], pieceList = [];
  const limbs = new Map();   // body id -> { L (throwLimb, absolute rink frame), part, t0, batch }
  const xrayPool = [];
  const env = { eye: [0, 0, 0], A: [0, 0, 0], s: 1, key: [0, 0, 1], night: 0 };

  // From this frame's actor records: mark who's drawn close up (r.close = 1; `hd` is the heading) before the crowd uploads, so it knows
  // whom to hide. Nearest first by how tall they are on the screen.
  function pick(actorRecs) {
    frame++;
    // (a record can come round again, kept for the redraws, or from a build that marked it on its own thread)
    for (const r of actorRecs) if (r.close) r.close = 0;
    streetHdStats.frames = frame;
    chosen = [];
    streetHdStats.self = true;   // (nobody asked for you, or your look's built: closeUpReady)
    // phones too (at half resolution, createFigureLayer's `half`): nobody near you is the crowd's body
    // YOU (r.self: the Pack and the view from behind, windshield.js drawSelfFigure) are ALWAYS the close-up figure,
    // whatever your size, the far LOD or STREET_HD.on: the crowd's copy of you is hidden even while your figure builds.
    if (!STREET_HD.on) {
      held.clear(); streetHdStats.cand = 0;
      for (const r of actorRecs) if (r.self && r.o && r.o.hd && r.o.hd.id) { r.close = 1; layer(); if ((streetHdStats.self = lookReady(r.o.hd, true))) chosen.push(r); }
      return chosen.length;
    }
    const cand = [];
    let top = 0;
    for (const r of actorRecs) {
      const id = r.o && r.o.hd && r.o.hd.id;
      if (r.px > top) top = r.px;
      // (and the layer's programs start compiling the moment you're in the list, not once your look is built: the two
      // run side by side, so the In Between's wireframe you is there when the arrival looks down at it)
      if (id && r.self) { r.close = 1; cand.push(r); layer(); streetHdStats.self = lookReady(r.o.hd, true); continue; }
      if (!id || r.lod || !(r.px > 0)) continue;
      // somebody knocked flying: limb by limb here whatever their size (street-ragdoll.js), first in the queue;
      // with no bones to bring (the whole-body tumble), the crowd's body draws them
      if (r.limb) { cand.push(r); continue; }
      if (r.rag) continue;
      const need = held.has(id) ? STREET_HD.px * STREET_HD.off : STREET_HD.px;
      if (r.px >= need) cand.push(r);
    }
    streetHdStats.cand = cand.length;
    streetHdStats.people = actorRecs.length;
    streetHdStats.tallest = Math.round(top);
    cand.sort((a, b) => (b.self ? 2e9 : b.limb ? 1e9 : b.px) - (a.self ? 2e9 : a.limb ? 1e9 : a.px));
    held.clear();
    // only somebody whose figure is built: anybody else is asked for (figure-ahead.js) and stays in the crowd meanwhile
    if (cand.length) layer();
    for (let i = 0; i < cand.length && chosen.length < STREET_HD.max; i++) {
      if (!lookReady(cand[i].o.hd)) continue;
      cand[i].close = 1; held.add(cand[i].o.hd.id); chosen.push(cand[i]);
    }
    streetHdStats.waiting = cand.length - chosen.length;
    return chosen.length;
  }
  // Both levels a person is drawn at (gl/room-people.js figureLooks), asked for together, so dropping to the lite
  // level a few metres off doesn't build on the page either. Kept per id: a look is fixed by the id and the feed's
  // `s` and `g`, and a changed `g` is a new object, so it's asked again.
  const readyFor = new Map();
  function lookReady(L, first = false) {
    const was = readyFor.get(L.id);
    if (was && was.L === L && was.ok) return true;
    const keys = figureLooks({ id: L.id, sex: L.sex, figure: L.figure, wear: L.wear || null, sculpt: true });
    let ok = true;
    for (const k of keys) if (!figureAhead(k, first)) ok = false;
    readyFor.set(L.id, { L, ok });
    return ok;
  }
  const ready = () => !!(fig && fig.ready);

  // How somebody minding a spot (a street dealer, server/engine/street-actors.js `r`) takes the viewer. `stare`: eyes on
  // you the whole time you're near, and they don't look away. `nod`: they look at you as anyone would, and the first
  // time you come close a chin-up, quick up and slower down. Anything else, the ordinary noticing.
  const nodded = new Map();
  function regard(r, id, now) {
    if (!r.rg || !env.eye) return {};
    if (r.rg === 'stare') return { watch: env.eye, watchHold: true };
    if (r.rg !== 'nod') return {};
    const d = Math.hypot((r.x - env.A[0]) / env.s, (r.y - env.A[1]) / env.s);
    let at = nodded.get(id);
    if (d < STREET_HD.nodM && (!at || now - at > STREET_HD.nodAgainMs)) nodded.set(id, at = now);
    const k = at ? (now - at) / 1000 : 9;
    const flick = k < 0.16 ? k / 0.16 : k < 0.7 ? 1 - (k - 0.16) / 0.54 : 0;
    return { watch: env.eye, flick: 0.2 * flick * flick * (3 - 2 * flick) };
  }

  // stood with nothing to do and nothing being done to them
  const idles = (r) => STREET_HD.idles && r.idler && r.clip === 'idle' && !r.hdClip && !r.self && !r.strike && !r.impact && !r.arms && !r.aim && !r.holds && !r.fingers && !r.limb && !r.gear && !r.death && !r.lost && !r.stool;
  // The chosen records posed as the room poses people, once a frame, at draw time (it needs the eye).
  function pose(cam, now) {
    if (posedFor === frame) return recs;
    posedFor = frame;
    recs = [];
    if (!chosen.length) return recs;
    const t0 = performance.now();
    const E = eyePos(cam), r0 = chosen[0], s = r0.s0 || r0.s;
    env.s = s;
    env.E = [E[0], E[1]];
    env.A = [E[0], E[1], 0];
    env.eye = [0, E[2] / s, 0];
    const kl = Math.hypot(r0.lx || 0, r0.ly || 0, 0.35) || 1;
    env.key = [(r0.lx || 0) / kl, 0.35 / kl, (r0.ly || 0) / kl];
    env.night = Math.max(0, Math.min(1, (1 - (r0.nl ?? r0.lum ?? 1)) / 0.38));
    // an enemy's recipe (gl/bestiary.js), for the parts of its look that aren't its figure: mood, face, hat, scarf
    const K = chosen.some((r) => r.gear) ? streetKit() : null;
    const bodies = chosen.map((r) => {
      const L = r.o.hd, rcp = K && r.gear ? K.BESTIARY[r.gear] : null;
      // hdPx 0: anybody big enough to come off the crowd's body is the full figure, never the lite one
      // you (the Pack, the view from behind) are always the full figure, however small on the screen
      const level = r.self || r.px >= STREET_HD.hdPx * (hdHeld.has(L.id) ? STREET_HD.off : 1) ? 'hd' : 'lite';
      if (level === 'hd') hdHeld.add(L.id); else hdHeld.delete(L.id);
      return { level, id: L.id, sex: L.sex, figure: L.figure, wear: L.wear || null, sculpt: true, pose: 'stand',
        at: [(r.x - env.A[0]) / s, (r.y - env.A[1]) / s], lift: ((r.limbZ ?? r.z ?? 0) - env.A[2]) / s, ...(r.stool ? { stool: r.stool } : {}),
        // where they are with the camera left out: `at` is off the eye (env.A), so a camera move read as their travel
        // and shook the bust, seat and hair springs (room-people.js bounceOf)
        travel: [r.x / s, r.y / s, (r.limbZ ?? r.z ?? 0) / s],
        // the crowd's forward F = (cos hd, sin hd) in tiles is the room's (sin yaw, cos yaw)
        yaw: Math.PI / 2 - (r.hd || 0),
        // (the crowd's sprawl lies on the ground; the room's of that name is for a bed, so up close it's the floor's)
        // (`idler`: with no clip of their own they idle as people in a room do, off their id and the clock)
        ...(idles(r) ? { manner: 'stand' } : { clip: r.hdClip || (r.clip === 'sprawl' ? 'outFloor' : r.clip) || 'idle', ...(r.walked != null && /^(walk|run$)/.test(r.hdClip || r.clip || '') ? { walked: r.walked } : { phase: r.hdClip ? r.hdPh || 0 : r.ph || 0 }) }), ...(r.fingers ? { fingers: r.fingers } : {}), ...(r.holds ? { holds: r.holds } : {}), ...(r.aim ? { aim: r.aim } : {}),
        // stood still, they stand their own way (actor-stand.js), you as well
        attitude: true,
        // which way their walk goes off the way they face, and their shoulders off their hips (you, walking backwards
        // or sideways: freelook-view.js extSelf)
        ...(r.dir ? { dir: r.dir } : {}), ...(r.twist ? { twist: r.twist } : {}), ...(r.snap ? { snap: true } : {}),
        // (your own legs come round under you by freelook-view.js selfLegs, not by the turn every other body gets: actor-turn.js)
        ...(r.self ? { turn: false } : {}),
        // a hand sent out to something (`reach.local`, in the body's own frame: you taking the X-90)
        ...(r.reach ? { reach: r.reach } : {}),
        // a blow thrown at somebody, and one just taken (fight-strike.js): the point it lands on and the blow's way, from
        // the street's tiles into this frame (x along tile x, up, z along tile y; metres off the anchor)
        ...(r.strike ? { strike: { ...r.strike, w: [(r.strike.w[0] - env.A[0]) / s, (r.strike.w[2] - env.A[2]) / s, (r.strike.w[1] - env.A[1]) / s] } } : {}),
        ...(r.impact ? { impact: { ...r.impact, dir: [r.impact.d[0], 0, r.impact.d[1]] } } : {}),
        // what the hands are doing over whatever the legs are (actor3d.js armsOver): walking while you hold something
        ...(r.arms ? { arms: r.arms } : {}),
        ...regard(r, L.id, now),
        // their free hands are their own at rest (gl/figure-hands.js idleHand, off the id); somebody who stares you
        // down holds them ready, half closed
        ...(r.rg === 'stare' ? { mood: { m: 'stern', i: 0.8 } } : {}),
        ...(rcp ? { mood: { m: rcp.mood || 'angry', i: rcp.moodI ?? 0.8 }, ...(rcp.facial ? { facial: rcp.facial } : {}),
          ...Object.fromEntries(['bottoms', 'hat', 'scarf'].filter((k) => rcp[k]).map((k) => [k, rcp[k]])) } : {}),
        // their own bones, laid out with no turn of their own (street-ragdoll.js works in this frame)
        ...(r.limb ? { skin: r.limb, yaw: 0 } : {}),
        // their height: a settled one, or the crowd's own five per cent either way
        height: L.figure && L.figure.height ? undefined : FIGURE_CROWN * ((r.s / s) || 1) };
    });
    // (the hour only settles how lively or tired they are, so the light's near enough to it)
    recs = figurePeople(FRAME, bodies, now / 1000, { level: 'hd', eye: env.eye, hour: env.night > 0.6 ? 21.5 : 13, now: Date.now() });
    // whose turn it is in a fight (house-style.js turnInkOf): the actor's `turn` onto its figure, and while somebody acts,
    // the enemies in the fight who aren't acting a little washed out (figure-hd.js colOf)
    const acting = chosen.some((r) => r.turn === 'you' || r.turn === 'them');
    for (let i = 0; i < recs.length; i++) {
      const rec = recs[i];
      if (!rec) continue;
      rec.turn = chosen[i].turn || null;
      rec.dim = acting && rec.turn === 'rest';
    }
    stood = bodies.map((b) => [b.at[0], b.at[1], b.lift || 0]);   // where each stands, which a posed record doesn't carry (shadowCasters)
    gearList = [];
    xrayItems = []; pieceList = [];
    const XM = chosen.some((r) => r.death || r.lost) ? xrNow() : null;
    const gore = XM ? XM.xrayGore() : 'off';
    const { severable, sever, jointsOf, xrayBatches, throwLimb, limbAt, limbBatch, rinkToTiles, AM } = XM || {};
    // the lean of somebody short of a leg (windshield.js foeLimp): the whole posed body turned about its feet
    const me = chosen.findIndex((r) => r.self);
    if (me >= 0 && recs[me]?.rows) { streetSelf.rec = recs[me]; streetSelf.body = bodies[me]; streetSelf.t = now; }
    for (let i = 0; i < recs.length; i++) if (chosen[i].lean && recs[i]?.rows) leanRows(recs[i].rows, chosen[i].lean, bodies[i]);
    if (me >= 0 && chosen[me].pin && recs[me]?.rows) pinRows(recs[me].rows, chosen[me].pin, chosen[me].hd || 0, env.eye);
    const k = s / 3.2808, off = [env.A[0] / k, -env.A[1] / k, env.A[2] / k];   // the anchor in the rink frame (street-xray.js rinkToTiles)
    const Mr = XM ? rinkToTiles(env.A, s) : null;
    const seenLimbs = new Set();
    if (gore !== 'off') for (let i = 0; i < recs.length; i++) {
      const D = chosen[i].death, rec = recs[i];
      if ((!D && !chosen[i].lost) || !rec || !rec.rows) continue;
      const id = chosen[i].o.hd.id;
      // limbs off: each lost in the fight (`lost`, [part, when]) and a critical killing blow's, cut from the rows every
      // frame from then on, the piece thrown once
      const cuts = (chosen[i].lost || []).filter(([p, at]) => severable(p) && now >= at).map(([p, at]) => ({ part: p, at }));
      if (D && D.crit && severable(D.part) && !cuts.some((c) => c.part === D.part)) cuts.push({ part: D.part, at: D.at });
      const missing = {};
      for (const c of cuts) {
        const piece = sever(rec.rows, c.part);
        missing[RINK_PART[c.part]] = true;
        const key = id + '|' + c.part;
        if (!limbs.has(key) && piece) {
          const abs = piece.map((p) => [p[0] + off[0], p[1] + off[1], p[2] + off[2]]);
          limbs.set(key, { L: throwLimb(abs, [abs[0][0] - 1, abs[0][1], abs[0][2]], (D?.seed || 7) + c.part.length), part: c.part, t0: c.at, batch: AM.createBatch(2048) });
        }
        const lb = limbs.get(key);
        if (lb) {
          seenLimbs.add(key);
          const P = limbAt(lb.L, (now - lb.t0) / 1000).map((p) => [p[0] - off[0], p[1] - off[1], p[2] - off[2]]);
          pieceList.push({ batch: limbBatch(AM.reset(lb.batch), P, lb.part, gore), M: Mr });
        }
      }
      if (!D) continue;
      const since = now - D.at;
      // the X-ray, for its window: in, held, out, the break played slowed down
      if (since >= 0 && since < XRAY.ms) {
        const q = since / XRAY.ms, kk = Math.min(1, q / 0.12) * Math.min(1, (1 - q) / 0.2);
        const out = xrayPool[xrayItems.length] || (xrayPool[xrayItems.length] = { solid: AM.createBatch(1 << 15), glow: AM.createBatch(1 << 13) });
        try {
          xrayBatches(jointsOf(rec.rows), { seed: D.seed || 1, part: D.part, d: (since - XRAY.lead) / 1000 * XRAY.slow, missing }, gore, out);
          xrayItems.push({ solid: out.solid, glow: out.glow, k: kk, M: Mr });
          rec.xrayed = true;
        } catch { /* a body the X-ray can't read is drawn as it is */ }
      }
    }
    // pieces whose body has gone from the street go with it
    for (const key of limbs.keys()) if (!seenLimbs.has(key) && !chosen.some((r) => r.o?.hd?.id === key.split('|')[0])) limbs.delete(key);
    const X = chosen.some((r) => r.gear) ? streetKit() : null;
    if (X) for (let i = 0; i < recs.length; i++) {
      const rcp = chosen[i].gear && X.BESTIARY[chosen[i].gear], rec = recs[i];
      if (!rcp || !rec || !rec.rows) continue;
      if (rcp.stretch) X.stretchRows(rec.rows, rcp.stretch);
      if (!rcp.gear) continue;
      try {
        // what the body's doing, for gear that answers it (a Clonejacker's sparks at the touch)
        const t = now / 1000, pose = { clip: chosen[i].o.hd.clip, phase: chosen[i].o.hd.phase };
        const b = gearPool[gearList.length] || (gearPool[gearList.length] = { data: new Float32Array(4096 * 12), n: 0 });
        b.n = 0;
        X.toBatchRows(b, gearMesh(X, chosen[i].gear, rcp, t, pose), rec.rows);
        if (rcp.gearLive) { const L = X.beastMesh(); rcp.gear(L, t, pose, 'live'); X.toBatchRows(b, L, rec.rows); }
        gearList.push({ batch: b, M: IDENT, sun: env.key, lum: 1 - 0.38 * env.night });
      } catch { /* a recipe that throws draws its wearer bare */ }
    }
    // a fighter's weapon or a phone, in the hand that holds it (gl/figure-reach.js finishArms reads it off the clip)
    const inHand = (h) => h === 'phone' || h?.startsWith?.('w_');
    if (recs.some((q) => q?.hold && (inHand(q.hold.R) || inHand(q.hold.L)))) {
      weaponBatch = weaponBatch || createBatch(4096); weaponBatch.n = 0;
      if (weaponProps(weaponBatch, recs) + phoneProps(weaponBatch, bodies, recs)) gearList.push({ batch: weaponBatch, M: IDENT, sun: env.key, lum: 1 - 0.38 * env.night });
    }
    // you, under your own eyes, from the neck down (freelook-view.js fpSelf, figure-hd.js uNoHead)
    // (`cutNear`, you seen from behind: only while the camera is that near the head as it's posed, at your height)
    for (let i = 0; i < recs.length; i++) { const nh = chosen[i].o.hd.noHead, cn = chosen[i].o.hd.cutNear; if (nh && recs[i] && (!cn || (recs[i].rows && eyeInHead(recs[i].rows, env.eye, cn * Math.max(1, chosen[i].k || 1))))) recs[i].noHead = nh; if (chosen[i].o.hd.outline && recs[i]) { recs[i].outline = true; recs[i].outlineForm = chosen[i].o.hd.outlineForm ?? 1; recs[i].printAt = chosen[i].o.hd.printAt ?? 99; recs[i].printUp = !!chosen[i].o.hd.printUp; } }
    streetHdStats.poseMs = performance.now() - t0;
    return recs;
  }

  // The street's light as the room's uniforms (gl/room-light.js), in the room frame.
  // `tubes`: the neon near the eye (gl/tube-light.js), `who` who's drawn. With tubes there are more lights than lamps to give
  // them, so they're ranked by what they put on the nearest of these people, and one that drops out was adding next to nothing.
  function setLight(P, lights, cssW, cssH, tubes = null, who = null) {
    const { A, s, key, night, eye } = env;
    gl.uniform3fv(P.u('uEye'), eye);
    const lp = LP.fill(0), lk = LK.fill(0), tint = TINT.fill(1);
    // the sun by day, the moon and the sky's glow by night: one far lamp along the key light
    const sunK = (1 - night) * 0.95 + night * 0.22;
    lp.set([eye[0] + key[0] * SUN_M, eye[1] + key[1] * SUN_M, eye[2] + key[2] * SUN_M], 0);
    lk[0] = sunK * (1 + 1.1 * SUN_M * SUN_M);
    tint.set(night > 0.5 ? [0.62, 0.7, 0.92] : [1.0, 0.95, 0.86], 0);
    // then the street lights nearest the eye, each brought to about the strength the crowd gives it at half its reach
    let n = 1;
    if ((lights && lights.length) || (tubes && tubes.length)) {
      const near = [], all = tubes && tubes.length ? (lights || []).concat(tubes) : lights;
      for (const L of all) {
        const p = L.p, R = (L.rl || (L.rw == null ? L.r : L.rw) || 0) / s;
        if (!p || !(R > 0)) continue;
        const X = (p[0] - A[0]) / s, Y = (p[2] - A[2]) / s, Z = (p[1] - A[1]) / s, d = Math.hypot(X - eye[0], Z - eye[2]);
        if (d < R + 12) near.push({ X, Y, Z, R, d, c: L.lamp || L.rgb || [1, 0.9, 0.7] });
      }
      if (all !== lights && who) {
        const o = FIGURE_BONE.pelvis * 12;
        for (const q of near) {
          let m = 1e9;
          for (const r of who) if (r.rows) m = Math.min(m, (q.X - r.rows[o + 3]) ** 2 + (q.Y - r.rows[o + 7]) ** 2 + (q.Z - r.rows[o + 11]) ** 2);
          q.d = -Math.max(q.c[0], q.c[1], q.c[2]) * (1 + 0.275 * q.R * q.R) / (1 + 1.1 * m);
        }
      }
      near.sort((a, b) => a.d - b.d);
      for (const q of near) {
        if (n >= LAMPS) break;
        lp.set([q.X, q.Y, q.Z], n * 3);
        lk[n] = 0.55 * (1 + 1.1 * (q.R / 2) * (q.R / 2));
        tint.set(q.c, n * 3);
        n++;
      }
    }
    gl.uniform3fv(P.u('uLampP'), lp);
    gl.uniform1fv(P.u('uLampK'), lk);
    gl.uniform1fv(P.u('uLampRoom'), NO_ROOM);
    gl.uniform1i(P.u('uLampN'), n);
    gl.uniform1i(P.u('uLampHome'), n);
    gl.uniform1i(P.u('uNextN'), 0);
    gl.uniform3f(P.u('uLampC'), 1, 1, 1);
    gl.uniform3fv(P.u('uLampTint'), tint);
    gl.uniform1i(P.u('uLampTinted'), 1);
    gl.uniform1i(P.u('uWinCount'), 0);
    gl.uniform3f(P.u('uWinC'), 0.8, 0.85, 0.95);
    gl.uniform4f(P.u('uAnnex'), 0, 0, 0, 0);
    // nowhere is "the balcony": with no ceiling, the lamps light everywhere
    gl.uniform1f(P.u('uOutZ'), 1e9);
    gl.uniform3f(P.u('uOutRing'), -1e9, 1e9, -1e9);
    const amb = 0.34 * (1 - night) + 0.12 * night;
    gl.uniform3f(P.u('uAmb'), amb * 0.92, amb * 0.95, amb * (1.0 + 0.15 * night));
    gl.uniform1f(P.u('uExpo'), 1.15);
    gl.uniform1f(P.u('uComic'), 1);
    gl.uniform2f(P.u('uRes'), cssW, cssH);
    gl.uniform1f(P.u('uStreet'), LIN.out ? 2 : 1);
  }

  // a fighter's line in the output's colour (house-style.js turnInkOf), one array a colour kept, so the ink pass sets
  // its uniform only when the colour changes
  const turnCache = new Map();
  function turnLine(r) {
    const T = turnInkOf(r.turn);
    if (!T) return null;
    const key = r.turn + (LIN.out ? '|lin' : '');
    let c = turnCache.get(key);
    if (!c) { c = { col: LIN.out ? linRgb(T.col) : T.col, k: T.k }; turnCache.set(key, c); }
    return c;
  }

  // A ROOM'S OWN LIGHT for somebody posed in it (drawRoom): gl/room-light-uniforms.js, which a cat in GLASS takes too
  const setRoomLight = (P, env, cssW, cssH) => roomLight(gl, P, env, cssW, cssH);


  return {
    pick,
    // Whether the close-up figure can be drawn this frame (it loads and links in the background; asking starts it).
    roomReady() { layer(); return (streetHdStats.ready = ready()); },
    // People posed in a ROOM's frame (figurePeople off its layout) drawn in the street's pass: the vat hall's sleepers
    // in one-world (gl/interiors.js). `VP` is the street's view-projection times the room's matrix, `env` the room's
    // light (setRoomLight). Their censor's panels are drawn by censorRoom, after whatever goes over them.
    // ⚠ DRAWN BY THE STAND-IN TILL THE LIT FIGURE HAS LINKED (figure-hd.js `drawable`). With an empty shader cache
    // that's most of a minute, and asking for the lit one left a vat hall with nobody in its vats the whole while.
    // Whoever the crowd's body can stand in for isn't sent till then (freelook-view.js owFigTick).
    drawRoom(VP, all, env) {
      layer();
      if (!all?.length || !fig?.drawable) return false;
      const R = ROOM_CULL.on ? all.filter((r) => inView(VP, r)) : all;
      streetHdStats.roomSent = all.length; streetHdStats.roomDrawn = R.length;
      if (!R.length) return true;
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      const ink = LIN.out ? linRgb(HOUSE.ink) : HOUSE.ink;
      gl.activeTexture(gl.TEXTURE1);
      const unit1 = gl.getParameter(gl.TEXTURE_BINDING_2D);
      fig.ink(VP, R, (P) => {
        const k = h / 900;
        gl.uniform2f(P.u('uRes'), w, h);
        gl.uniform4f(P.u('uInk'), 0.01, HOUSE.px[0] * k, HOUSE.px[1] * k, 0);
        gl.uniform3fv(P.u('uEyeI'), env.eye);
        gl.uniform1f(P.u('uBack'), 0.02);
        gl.uniform3fv(P.u('uCol'), ink);
        gl.uniform3f(P.u('uKey'), 0, 1, 0);
        gl.uniform1f(P.u('uWeigh'), HOUSE.weigh);
      }, R.some((r) => r.turn) ? { base: ink, of: turnLine } : null);   // a fight in the room: whose turn (owTurns)
      fig.draw(VP, R, (P) => setRoomLight(P, env, w, h));
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, unit1);
      gl.activeTexture(gl.TEXTURE0);
      return true;
    },
    // A room's people as depth alone, through any matrix: their shadows on its floor (gl/room-figlight.js), which
    // flattens each body onto the floor with the matrix it hands in. False till the depth program has linked.
    depthRoom(VP, R) {
      layer();
      if (!R?.length || !fig?.drawable || !fig.depth) return false;
      const ok = fig.depth(VP, R);
      gl.bindVertexArray(null);
      return ok;
    },
    // the panels over whoever drawRoom drew bare, last (figure-hd.js censor): the picture as it now stands, at its viewport
    censorRoom(VP, R, eye) {
      if (!R?.length || !fig?.drawable) return 0;
      const v = gl.getParameter(gl.VIEWPORT);
      return fig.censor ? fig.censor(VP, R, eye, v[2], v[3]) : 0;
    },
    get ready() { return ready(); },
    get count() { return chosen.length; },
    // The close-up people as sun casters (gl/figshadow.js, and the prop map in place of their slabs): last frame's
    // poses, nearest the eye first, within `T.range` metres and `T.span` tiles. `eye` is this frame's eyePos; a
    // recentre since the pose moves the window under them, so an eye more than half a tile from the posed one
    // gives nothing this frame rather than a shadow a tile out. `box` is in the window's tiles, `ids` whose they are,
    // and draw(vp) puts their bodies' depth into whatever framebuffer is bound, through the light's matrix `vp`.
    shadowCasters(eye, T) {
      if (!ready() || !recs.length || !env.E || !fig.depth) return null;
      if (Math.hypot(eye[0] - env.E[0], eye[1] - env.E[1]) > 0.5) return null;
      const { A, s } = env;
      const near = [];
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i], o = stood[i];
        if (!r || !o || (r.wake ?? 1) < 0.15 || r.xrayed) continue;
        const x = A[0] + o[0] * s, y = A[1] + o[1] * s, z = A[2] + o[2] * s;
        const d = Math.hypot(x - eye[0], y - eye[1]) / s;
        if (d <= T.range) near.push({ r, d, p: [x, y, z] });
      }
      near.sort((a, b) => a.d - b.d);
      const keep = [];
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const q of near) {
        if (keep.length >= T.max) break;
        const nx0 = Math.min(x0, q.p[0]), nx1 = Math.max(x1, q.p[0]), ny0 = Math.min(y0, q.p[1]), ny1 = Math.max(y1, q.p[1]);
        if (keep.length && Math.max(nx1 - nx0, ny1 - ny0) > T.span) continue;
        x0 = nx0; x1 = nx1; y0 = ny0; y1 = ny1; keep.push(q);
      }
      if (!keep.length) return null;
      const R = keep.map((q) => q.r);
      const M = [s, 0, 0, 0, 0, 0, s, 0, 0, s, 0, 0, A[0], A[1], A[2], 1];
      return {
        n: R.length, pts: keep.map((q) => q.p), ids: new Set(R.map((r) => r.id)), s,
        draw(vp) {
          const cull = gl.isEnabled(gl.CULL_FACE);
          gl.disable(gl.CULL_FACE);
          let ok = false;
          try { ok = fig.depth(multiply(vp, M), R); } finally { if (cull) gl.enable(gl.CULL_FACE); }
          gl.bindVertexArray(null);
          return ok;
        },
      };
    },
    // The figures queued for this frame in frames of their own (gl/figure-queue.js: the angler on the skiff), drawn
    // as drawRoom draws a room's people, then the list emptied. Asking makes the layer, so the queuer learns `ready`.
    drawQueued(camAt, cssH, opts = {}) {
      const Q = figureQueue.list;
      layer();
      figureQueue.ready = ready();
      if (!Q.length) return 0;
      let n = 0;
      if (ready()) {
        const vp = opts.vp || viewProjMatrix(camAt, cssH, opts.near, opts.far);
        for (const q of Q) if (q.recs?.length && this.drawRoom(multiply(vp, q.M), q.recs, q.light)) n += q.recs.length;
      }
      Q.length = 0;
      return n;
    },
    // Draws the chosen people in the main pass; false when it drew nothing (the crowd then keeps them).
    draw(camAt, cssH, opts = {}) {
      streetHdStats.ready = ready();
      streetHdStats.drawn = 0;
      if (!chosen.length || !ready()) return false;
      const now = opts.now ?? performance.now();
      let R = cpuMark('hd:pose', () => pose(camAt, now));
      if (!R.length) return false;
      const { A, s } = env;
      // the room frame into tiles: X → x, Y → z, Z → y, scaled by tiles a metre, about the anchor
      const M = [s, 0, 0, 0, 0, 0, s, 0, 0, s, 0, 0, A[0], A[1], A[2], 1];
      const VP0 = opts.vp || viewProjMatrix(camAt, cssH, opts.near, opts.far), VP = multiply(VP0, M);
      // a body being X-rayed isn't drawn: its shell and its bones are (street-xray.js), after everybody else
      if (R.some((r) => r.xrayed)) R = R.filter((r) => !r.xrayed);
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      // whatever the street's passes left on, the figure's own state, as gl/room-renderer.js draws it
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      const ink = LIN.out ? linRgb(HOUSE.ink) : HOUSE.ink;
      // figure-hd.js binds the face atlas on unit 1 and leaves it there; whatever the street had on it goes back
      gl.activeTexture(gl.TEXTURE1);
      const unit1 = gl.getParameter(gl.TEXTURE_BINDING_2D);
      if (R.length) cpuMark('hd:ink', () => fig.ink(VP, R, (P) => {
        const k = h / 900;
        gl.uniform2f(P.u('uRes'), w, h);
        gl.uniform4f(P.u('uInk'), 0.01, HOUSE.px[0] * k, HOUSE.px[1] * k, 0);
        gl.uniform3fv(P.u('uEyeI'), env.eye);
        gl.uniform1f(P.u('uBack'), 0.02);
        gl.uniform3fv(P.u('uCol'), ink);
        gl.uniform3f(P.u('uKey'), 0, 1, 0);
        gl.uniform1f(P.u('uWeigh'), HOUSE.weigh);
      }, R.some((r) => r.turn) ? { base: ink, of: turnLine } : null));
      if (R.length) cpuMark('hd:draw', () => fig.draw(VP, R, (P) => setLight(P, opts.lights, w, h, opts.tubes, R)));
      if (gearList.length) cpuMark('hd:gear', () => (gearL || (gearL = createStreetBeasts(gl))).drawBatches(gearList, VP));
      if (xrayItems.length || pieceList.length) cpuMark('hd:xray', () => (xrayL || (xrayL = XR.createStreetXray(gl))).draw(xrayItems, pieceList, VP0));
      // the censor's panels over anybody drawn bare (you, fresh out of MORPHEX in the In Between): this layer has
      // panels, so once they've linked the skin's own mosaic is off and these are all that covers them
      if (R.length && fig.censor) { const v = gl.getParameter(gl.VIEWPORT); cpuMark('hd:censor', () => fig.censor(VP, R, env.eye, v[2], v[3])); }
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, unit1);
      gl.activeTexture(gl.TEXTURE0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      streetHdStats.drawn = R.length;
      return true;
    },
  };
}
