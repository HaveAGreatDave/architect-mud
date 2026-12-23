// THE GATE FOR THE ROOM YOU ARE SITTING IN.
//
// `client/shared/interior-shell.js` is a pure function returning polygons, so almost everything that
// can go wrong with it is SILENT: a wall on the wrong side of the eye is a black screen, a missing
// floor is the renderer as it shipped, and a pane across the windscreen is a city you cannot see
// with no error anywhere. None of those throws, and no existing gate can see any of them —
// `shapes:smoke` runs building arms, `gl:mesh` compares captured geometry, `client:smoke` parses.
//
// ⚠ THE INSTRUMENT IS A RAY FROM THE EYE, which is the user's own question asked as arithmetic: if
// you look that way, is there something there? It is the only test that cannot be satisfied by a
// shell that is merely well-formed — a floor authored above the roof passes every count, every
// normal check and every bounds check, and fails the one ray that matters.
//
// ⚠ AND IT ASSERTS BOTH DIRECTIONS. Half of these say a ray MUST hit (there is a floor under you)
// and half say a ray MUST NOT (you can see out of the windscreen). A gate with only the first half
// passes a solid block of concrete; a gate with only the second passes an empty room, which is the
// renderer before any of this. Deleting either list has to fail.
import { shellFaces, shellProfileFor, shellBounds, SHELL_PROFILES, EYE_M } from '../../client/shared/interior-shell.js';
// The exterior's own curves. ⚠ IMPORTED SEPARATELY AND ON PURPOSE: the point of the last
// section is to hold the interior against something it did not come from, and reaching for it
// through the profile would be asking the answer to check itself.
import { boatGeom } from '../../client/shared/boat-house.js';
import { BOAT_ROWS } from '../../client/shared/vehicle-models.js';
import { skiffProfile } from '../../client/shared/interior-skiff.js';
import { LEGEND_TRACE } from '../../client/shared/legend-font.js';
import { readFileSync } from 'node:fs';
// ⚠ THE SOURCE IS BLANKED BEFORE IT IS SCANNED, and that is a fix rather than a nicety: the first
// cut of this asserted the call site with a plain `includes`, and commenting the call out left the
// string sitting in the comment and the gate green. Same scanner `imports:smoke` and `gl:opts` use,
// and for the same reason — this repo's comments are mostly prose ABOUT the code beside them, so a
// regex over raw source finds the thing it is looking for in the sentence explaining it.
import { blank } from '../lib/blank-scanner.mjs';

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  FAIL  ' + msg); } };

// ── RAY / CONVEX POLYGON ─────────────────────────────────────────────────────
//
// ⚠ GENERAL, NOT AXIS-ALIGNED, and that is not over-engineering: the backrest leans and a profile
// is free to rake a screen or a bulkhead later. A test that only understands boxes would quietly
// stop seeing the parts somebody adds next, which is a gate that gets weaker as the thing it
// guards gets richer.
function rayHitsPoly(o, d, p) {
  const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
  const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const den = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
  if (Math.abs(den) < 1e-12) return 0;                       // parallel: a grazing hit is not a hit
  const w = [p[0][0] - o[0], p[0][1] - o[1], p[0][2] - o[2]];
  const t = (n[0] * w[0] + n[1] * w[1] + n[2] * w[2]) / den;
  if (t <= 1e-6) return 0;                                   // behind the eye, or at it
  const q = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  // Inside the convex polygon: the cross of each edge with the corner-to-point vector must keep
  // one sign against the face normal, all the way round.
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const ed = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const vp = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
    const c = [ed[1] * vp[2] - ed[2] * vp[1], ed[2] * vp[0] - ed[0] * vp[2], ed[0] * vp[1] - ed[1] * vp[0]];
    const s = c[0] * n[0] + c[1] * n[1] + c[2] * n[2];
    // ⚠ RELATIVE, NOT ABSOLUTE. `s` scales with the face's area times the distance to it, so a
    // fixed 1e-9 treated every millimetre-sized face — a compass lubber line, a rocker's tell-tale
    // — as "on an edge" at every point of its plane, and one of those anywhere ahead of the eye
    // read as the windscreen being blocked.
    const scale = Math.hypot(n[0], n[1], n[2]) * Math.hypot(ed[0], ed[1], ed[2]) * Math.hypot(vp[0], vp[1], vp[2]);
    if (!(scale > 1e-24) || Math.abs(s) <= 1e-9 * scale) continue;   // on an edge, or a collapsed one
    const g = s > 0 ? 1 : -1;
    if (sign === 0) sign = g; else if (g !== sign) return 0;
  }
  return t;
}

// The nearest thing a ray from the eye runs into, or 0 for open air.
const castFrom = (faces, o, d) => {
  let best = 0;
  for (const f of faces) { const t = rayHitsPoly(o, d, f.p); if (t && (!best || t < best)) best = t; }
  return best;
};
const cast = (faces, d) => castFrom(faces, [0, 0, 0], d);

// ── THE PROFILES ─────────────────────────────────────────────────────────────
for (const [key, P] of Object.entries(SHELL_PROFILES)) {
  console.log('\n' + key + ' — ' + P.label);
  const faces = shellFaces(P);
  const B = shellBounds(P);
  ok(faces.length > 0, key + ': builds no geometry at all');
  // A SEAT ON THE MODEL HAS NO ROOM. A hover bike's rider sits on the bike's own mesh, drawn whole from
  // the seat (seatModel 'body'), so the floor, the bulkhead, the door cards and the cushion below are the
  // mesh's and not the shell's. What the shell may not do is block the road ahead or close over you.
  if (P.onModel) {
    ok(!cast(faces, [0, 1, 0]), key + ': something is across the view ahead');
    ok(!cast(faces, [0, 0, 1]), key + ': something is over the rider\'s head');
    continue;
  }

  // 1. THE EYE IS IN A ROOM. Strictly inside, with a real margin rather than a tolerance: a shell
  //    whose wall grazes the origin is one edit away from closing over it.
  const inside = B[0] < -0.05 && B[1] < -0.05 && B[2] < -0.05 && B[3] > 0.05 && B[4] > 0.05 && B[5] > 0.05;
  ok(inside, key + ': the eye is not strictly inside the shell — bounds ' + B.map((n) => n.toFixed(2)).join(' '));

  // 2. YOU CAN SEE OUT OF THE WINDSCREEN. The one ray that decides whether this is a vehicle or a
  //    blindfold, and the reason interior-shell.js has no front face.
  ok(!cast(faces, [0, 1, 0]), key + ': something is across the windscreen — you cannot see out');

  // 3. AND OUT OF THE SIDE WINDOWS, which are holes rather than panes. Aimed at the middle of the
  //    authored aperture on each side, so a window that moves takes its own test with it.
  const wy = (P.winY[0] + P.winY[1]) / 2, wz = (P.winZ[0] + P.winZ[1]) / 2;
  const xL = P.xCentre - P.halfW, xR = P.xCentre + P.halfW;
  ok(!castFrom(faces, [0, 0, 0], [xL, wy, wz]), key + ': the left side window is not a hole');
  ok(!castFrom(faces, [0, 0, 0], [xR, wy, wz]), key + ': the right side window is not a hole');

  // 4. AND THE FOUR SURFACES THAT DID NOT EXIST BEFORE ANY OF THIS. Straight down, straight up,
  //    straight back, and out through each door card below the glass — which is the whole of what
  //    was reported missing.
  // ⚠ NEITHER OF THESE IS CAST FROM THE EYE, AND BOTH WERE BEFORE. Straight down from the eye hits
  //    the cushion you are sitting on and straight back hits your own backrest, so deleting the
  //    floor and deleting the bulkhead both left this gate green. A test aimed at the one thing in
  //    front of the thing it is testing is a test of the wrong surface.
  const footwell = [2 * P.xCentre, (P.seatY[1] + P.dashY) / 2, 0];       // over the passenger's feet: clear of both seat and dash
  const overHead  = [0, 0, (P.backZ + P.roof) / 2];                      // above the backrest, below the lining
  ok(castFrom(faces, footwell, [0, 0, -1]), key + ': NO FLOOR — a ray down the passenger footwell leaves the vehicle');
  // ⚠ A GLAZED ROOF IS THE OTHER DIRECTION OF THE SAME CHECK: under a bubble or a skylight the ray
  //    straight up MUST leave, and a canopy hoop or a switch panel parked over the eye fails it.
  if (P.roofGlass) ok(!cast(faces, [0, 0, 1]), key + ': something is across the canopy glass straight overhead');
  else ok(cast(faces, [0, 0, 1]), key + ': NO ROOF — a ray straight up leaves the vehicle');
  ok(castFrom(faces, overHead, [0, -1, 0]), key + ': NO REAR BULKHEAD — a ray back over the seat leaves the vehicle');
  const low = P.winZ[0] - 0.2;   // under the sill: the door card, not the glass
  ok(castFrom(faces, [0, 0, 0], [xL, 0, low]), key + ': NO LEFT DOOR CARD below the window line');
  ok(castFrom(faces, [0, 0, 0], [xR, 0, low]), key + ': NO RIGHT DOOR CARD below the window line');

  // 5. THERE IS A SEAT UNDER YOU, and it is nearer than the floor. ⚠ THE COMPARISON IS THE CHECK,
  //    not the hit: a floor alone answers a downward ray perfectly well, so the only way to say
  //    "you are sitting on something" is that the first thing under you is not the floor.
  const down = cast(faces, [0, 0, -1]);
  ok(down > 0 && down < Math.abs(P.floor) - 1e-6,
     key + ': the first thing under the eye is the floor — there is nothing to sit on');

  // 6. EVERY FACE STATES WHICH WAY IT FACES. gl/solids.js disables culling, so a normal recovered
  //    from the winding flips in the mirrored pass — see the ⚠ over `quad`.
  let badN = 0, badP = 0;
  for (const f of faces) {
    if (!f.n || f.n.length !== 3 || !Number.isFinite(f.n[0] + f.n[1] + f.n[2])) badN++;
    const L = Math.hypot(f.n[0], f.n[1], f.n[2]);
    if (Math.abs(L - 1) > 1e-6) badN++;
    if (!f.p || f.p.length < 3) badP++;
    for (const q of f.p || []) if (!Number.isFinite(q[0] + q[1] + q[2])) badP++;
  }
  ok(badN === 0, key + ': ' + badN + ' faces with a missing or non-unit normal');
  ok(badP === 0, key + ': ' + badP + ' degenerate or non-finite polygons');

  // 7. NOTHING IS OUTSIDE THE ROOM IT IS IN. A part authored past the wall is a chair sticking out
  //    through the door — invisible from the seat, and the first thing anybody sees from outside.
  let out = 0;
  for (const f of faces) for (const q of f.p) {
    if (q[0] < B[0] - 1e-6 || q[0] > B[3] + 1e-6 || q[1] < B[1] - 1e-6 || q[1] > B[4] + 1e-6
      || q[2] < B[2] - 1e-6 || q[2] > B[5] + 1e-6) out++;
  }
  ok(out === 0, key + ': ' + out + ' vertices outside the shell bounds');

  console.log('    ' + faces.length + ' faces · ' + (down).toFixed(2) + 'm to the seat · '
    + (B[4] - B[1]).toFixed(2) + 'm long, ' + (B[3] - B[0]).toFixed(2) + ' wide, ' + (B[5] - B[2]).toFixed(2) + ' tall');
}

// ── THE FOUR CABS ────────────────────────────────────────────────────────────
//
// ⚠ THE LOOP ABOVE BUILDS THE TRUCK WITH NO LIVE OBJECT, WHICH IS ONE CAB OF FOUR. truckFit fits
// out the Barrow, the Courier, the Drayman and the Continental off `live.tier`, so each is built
// here with everything lit and held to the same three sight lines, the bounds and the normals.
{
  const P = SHELL_PROFILES.truck, B = shellBounds(P);
  const xL = P.xCentre - P.halfW, xR = P.xCentre + P.halfW;
  const wy = (P.winY[0] + P.winY[1]) / 2, wz = (P.winZ[0] + P.winZ[1]) / 2;
  console.log('\nthe four cabs');
  const counts = [];
  for (const tier of [0, 1, 2, 3]) {
    const live = { tier, glow: [255, 200, 40], mph: 44, rpm: 0.6, gear: '7', fuel: 0.1, heads: true, dome: true,
      braking: true, navTurn: 0.4, brakeTemp: 480, fading: true, trailerPhi: -14, rad: 0.3, wipers: 2 };
    const faces = shellFaces(P, live);
    counts.push(faces.length);
    const k = 'truck tier ' + tier;
    ok(!cast(faces, [0, 1, 0]), k + ': something is across the windscreen');
    ok(!castFrom(faces, [0, 0, 0], [xL, wy, wz]), k + ': the left side window is blocked');
    ok(!castFrom(faces, [0, 0, 0], [xR, wy, wz]), k + ': the right side window is blocked');
    const down = cast(faces, [0, 0, -1]);
    ok(down > 0 && down < Math.abs(P.floor) - 1e-6, k + ': nothing to sit on');
    let bad = 0;
    for (const f of faces) {
      if (Math.abs(Math.hypot(f.n[0], f.n[1], f.n[2]) - 1) > 1e-6) bad++;
      for (const q of f.p) if (!Number.isFinite(q[0] + q[1] + q[2]) || q[0] < B[0] - 1e-6 || q[0] > B[3] + 1e-6
        || q[1] < B[1] - 1e-6 || q[1] > B[4] + 1e-6 || q[2] < B[2] - 1e-6 || q[2] > B[5] + 1e-6) bad++;
    }
    ok(bad === 0, k + ': ' + bad + ' bad vertices or normals');
  }
  // ⚠ AND THEY ARE FOUR DIFFERENT CABS. A tier that silently fell through to the default would pass
  // every check above, so the face counts must all differ.
  ok(new Set(counts).size === 4, 'two tiers build the same cab: ' + counts.join(', '));
  console.log('    faces by tier: ' + counts.join(' · '));
}

// ── WHAT THE DRIVER BOUGHT ───────────────────────────────────────────────────
//
// ⚠ A TRINKET IS A PURCHASE, so the modelled cab dropping one is a player's money vanishing. Every
// row in the catalogue is built into the truck at a swing, and each must ADD geometry, stay finite,
// state unit normals and stay inside the cab.
{
  const { TRINKETS } = await import('../../client/shared/cab-trinkets.js');
  const P = SHELL_PROFILES.truck, B = shellBounds(P);
  const bare = shellFaces(P, {}).length;
  const th = { x: 0.35, y: -0.2 };
  let bad = 0, none = [];
  for (const [id, t] of Object.entries(TRINKETS)) {
    const toy = { id, ...t, th };
    const toys = t.slot === 'wheel' ? { wheel: toy } : { [t.slot]: toy };
    const f = shellFaces(P, { toys });
    if (t.slot !== 'wheel' && !(f.length > bare)) none.push(id);
    for (const x of f) {
      if (Math.abs(Math.hypot(x.n[0], x.n[1], x.n[2]) - 1) > 1e-6) bad++;
      for (const q of x.p) if (!Number.isFinite(q[0] + q[1] + q[2]) || q[0] < B[0] - 1e-6 || q[0] > B[3] + 1e-6
        || q[1] < B[1] - 1e-6 || q[1] > B[4] + 1e-6 || q[2] < B[2] - 1e-6 || q[2] > B[5] + 1e-6) bad++;
    }
  }
  console.log('\ntrinkets in the modelled cab');
  ok(none.length === 0, 'these trinkets add nothing to the 3-D cab — bought and invisible: ' + none.join(', '));
  ok(bad === 0, bad + ' bad trinket vertices or normals (non-finite, non-unit, or outside the cab)');
}

// ── WHO GETS ONE ─────────────────────────────────────────────────────────────
//
// ⚠ THE OMISSIONS ARE THE CHECK. A default would give every class a tractor cab and this file would
// still be green, so the named refusals are asserted by name — an open ultralight, a helicopter's
// glass bubble and a wreck are each a shape this profile cannot express, and a wrong room is worse
// than the renderer as it shipped.
console.log('\nclass map');
ok(!!shellProfileFor('truck'), 'a truck gets no interior');
ok(!!shellProfileFor('prop'), 'a light twin gets no interior');
// ⚠ THE BUBBLE IS DERIVED NOW: the Dragonfly's room is the exterior cabin loft (interior-dragonfly.js),
// so what is checked is that it builds its own room, not that it carries the generic `bubble` flag.
ok(!!shellProfileFor('heli') && typeof shellProfileFor('heli').room === 'function', 'a helicopter is not sitting in its own derived bubble');
// And each of these has its own gate, which holds the inside against its exterior (cockpit-<id>.mjs).
// ⚠ EVERY FLYABLE CLASS HAS ITS OWN ROOM NOW (interior-<id>.js), and "its own" is the check:
// two classes resolving to one profile is the shared tub this replaced.
const CRAFT = { prop: 'mule', heavy: 'leviathan', gunship: 'reaper', divebomber: 'shrike', locust: 'locust',
  grasshopper: 'grasshopper', ultralight: 'mayfly', wreck: 'carcass', drake: 'drake', merlin: 'merlin', hornet: 'hornet', wolverine: 'wolverine', wraith: 'wraith' };
for (const [cls, key] of Object.entries(CRAFT)) ok(shellProfileFor(cls) === SHELL_PROFILES[key], cls + ' does not sit in its own cockpit (' + key + ')');
ok(shellProfileFor('heli', true) === SHELL_PROFILES.viper, 'the armed helicopter is sitting in the Dragonfly\'s bubble');
ok(shellProfileFor('heli', false) === SHELL_PROFILES.heli, 'the Dragonfly lost its bubble');
// The Mayfly is a closed Cessna 172 cabin (mesh_ultralight.json, interior-mayfly.js): side by side,
// the pilot left of the centreline, a roof over your head rather than open sky.
ok(SHELL_PROFILES.mayfly.xCentre > 0 && !SHELL_PROFILES.mayfly.roofGlass && (SHELL_PROFILES.mayfly.seats ?? 2) === 2, 'the Mayfly has lost its closed cabin');
ok(!shellProfileFor(null) && !shellProfileFor(undefined) && !shellProfileFor('nonesuch'),
   'an unknown class was given an interior');
ok(EYE_M > 1 && EYE_M < 4, 'EYE_M is not a plausible human eye height: ' + EYE_M);

// ── THE WIRING ───────────────────────────────────────────────────────────────
//
// ⚠ EVERY CLAIM BELOW IS ONE A PERFECT SHELL STILL FAILS. The geometry above can be flawless while
// the renderer anchors it to the camera's heading (a cab that turns with your head, which you can
// never look away from), collects it with the sinks still null (nothing drawn, nothing said), or
// leaves the painted dash over a side window. None of those is visible to a pure-module test, and
// all three are silent in the frame.
console.log('\nwiring');
const ws = blank(readFileSync('client/game/js/panels/windshield.js', 'utf8'));
const cv = blank(readFileSync('client/game/js/panels/cab-view.js', 'utf8'));

ok(/ownHdg != null \? v\.ownHdg : v\.heading[\s\S]{0,400}?pushInteriorShell|pushInteriorShell[\s\S]{0,4000}?ownHdg/.test(ws),
   'the shell is built on the CAMERA heading — it will turn with your head and never leave your view');
ok(ws.includes('RENDER_TUNE.interior'), 'the shell is not behind a tune flag, so there is no A/B and no way off');
ok(ws.includes('pushInteriorShell(cam, v);'), 'nothing calls pushInteriorShell — the shell is never collected');
// The call has to sit AFTER the sinks are armed. Collected before, OWNSHIP_SINK is the null left by
// last frame's finally and every face is silently discarded — the flush-timing trap the Curtain and
// the scatter each hit once.
ok(ws.indexOf('OWNSHIP_SINK = glOn ? [] : null;') < ws.indexOf('pushInteriorShell(cam, v);'),
   'pushInteriorShell runs before OWNSHIP_SINK is armed — every face goes in the bin');
ok(/if \(!ext && !fcam && v\.lookPitch\)/.test(ws), 'nothing moves the horizon, so the head cannot tip');
ok(/lookPitch[\s\S]{0,300}fovMul/.test(ws),
   "the horizon shift leaves out the seat's own lens — the sky/ground split will not agree with the world");
ok(ws.includes('RENDER_TUNE.lookPitchLim'), 'the look pitch is unclamped — past 90 degrees the shift is infinite');
ok(cv.includes('CAB_LOOK_YAW') && cv.includes('CAB_LOOK_PITCH'), 'the cab has no free-look range');
// ⚠ AND IT DOES NOT TAKE A LETTER. Every letter a–z is bound in the cab — the note over N says so
// in as many words — and the first cut of this shipped free look on L, which is the HEADLIGHTS.
// The handler parsed, the mode worked, and a driver who turned their head at night lost the road.
// Nothing in the repo noticed; this line is what noticing looks like.
ok(/k === 'l' && down\) setHeads/.test(cv), 'L is no longer the headlights — a mode has taken a bound key');
ok(/!st\.looking && !st\.freeLook/.test(cv), 'free look still springs back to the windscreen');
// A middle press latches it, as in the aircraft; no modifier (2026-09-29).
ok(/st\.freeLook = true; st\.viewYaw = 0/.test(cv), 'nothing latches free look');
// ⚠ AND THERE IS A WAY OUT. A mode with no exit is the trap O's own note is written about, and
// here it is worse than a trap: the head HOLDS where you left it, so a driver who cannot unlatch
// is driving a truck they are not looking through.
ok(/if \(st\.freeLook\) \{\s*st\.freeLook = false/.test(cv), 'free look cannot be unlatched');


// ── AND IT HAS TO ACTUALLY ARRIVE ─────────────────────────────────
//
// Everything above this line is a pure module and a source scan, and both can be perfect while the
// frame collects nothing. That is the Curtain's own trap — it filled its sink from inside a queued
// closure, so it reached the GPU never, drew nothing and said nothing — and `ownship.mjs` was
// written about the same failure one object over.
//
// ⚠ AND THERE IS A SECOND REASON IT IS HERE NOW. Adding the shell put 72 faces into a buffer two
// other gates census, so both had to learn to filter them out by tag. A filter is the one change
// that can turn a real failure green: with nothing collected at all, `ownship` and `yacht` pass
// perfectly and this feature is simply gone. So the filter and this check ship together — they
// answer the two halves of the same question, and neither is sound alone.
console.log('\nthe frame');
const { loadWindshield, stubCanvas } = await import('./dom-stub.mjs');
const sim = await loadWindshield();
// The built hull, for the sole check in the last section — the one claim that has to ask the mesh
// rather than the geometry module, because both sides of every other one read that module.
const A3 = await import('../../client/game/js/panels/aircraft3d.js');
const W = 640, H = 360;
stubCanvas('__shell', W, H);
const N = 41;
const map = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => (
  { kind: 'land', biome: 'parkland', flr: 0, surf: (x === 20 || y === 20) ? 'road' : null })));
const BASE = {
  cls: 'truck', variant: 'hauler', phase: 'ground', worldBlend: 1, height: 0, eyeH: 0.12, fovMul: 1.22,
  hour: 13, weather: 'clear', speed: 0.3, map, heading: 30, ownHdg: 30,
  mapCenter: { x: 100, y: 100 }, mapOffset: { x: 0.2, y: -0.3 },
  livery: { base: '#8a2b2b', trim: '#d8d8d8' }, gearAnim: 1,
};
const clock = globalThis.performance;
globalThis.performance = { ...clock, now: () => 1e6 };

function frame(view, tune, full = 0) {
  let seen = null;
  sim.RENDER_TUNE.gl = 1;
  sim.RENDER_TUNE.interior = tune;
  sim.RENDER_TUNE.cockpit3d = full;
  sim.installGLWorld((cells, cam, opts) => { seen = opts.ship ? opts.ship.slice() : []; return null; });
  sim.paintWindshield('__shell', view);
  sim.installGLWorld(null);
  return (seen || []).filter((f) => f.interior);
}

// ── THE TWO STATES, AND THE SPLIT BETWEEN THEM ────────────────────────
//
// Looking forward, the painted cab owns the aperture and the shell must NOT draw a second header,
// a second pair of pillars or a second dash a few pixels off the painted ones — which is worse
// than either alone and is not something a screenshot makes obvious. Turned, there is no painted
// anything, and a windscreen with no header round it is a hole rather than a cab.
//
// ⚠ BOTH COUNTS ARE ASSERTED, AND NEITHER ALONE IS WORTH ANYTHING. Checking only the forward
// number passes a shell that has lost its aperture permanently; checking only the turned one
// passes a shell that draws two of everything at the windscreen. It is the DIFFERENCE that is the
// feature, so the difference is what is named.
const ALL = shellFaces(SHELL_PROFILES.truck, null, { rich: false });
const APERTURE = ALL.filter((f) => f.fwd).length;
const inSeat = frame({ ...BASE, external: false }, 1);
ok(inSeat.length > 0, 'the seat collected NO interior at all — the shell reaches the GPU never');
// There is no painted cab any more, so the shell is the whole interior looking forward too.
ok(inSeat.length === ALL.length,
   'looking forward the seat collected ' + inSeat.length + ' of ' + ALL.length + ' — part of the cab is missing');

const turned = frame({ ...BASE, external: false, lookYaw: 90 }, 1);
ok(turned.length === ALL.length,
   'with the head turned the seat collected ' + turned.length + ' of ' + ALL.length
   + ' — the aperture did not come back, so you are looking out of a hole with no cab round it');
ok(APERTURE > 0 && APERTURE < ALL.length,
   'the aperture is ' + APERTURE + ' of ' + ALL.length + ' faces — the split is all-or-nothing');

// ⚠ EVERY VERTEX FINITE. A NaN in this buffer rasterises nothing and throws nothing, which is the
// failure the authored vehicles are already watched for — and a scale term off an eye height is
// exactly where one gets in.
let nan = 0;
for (const f of inSeat) for (const q of f.p) if (!Number.isFinite(q[0] + q[1] + q[2])) nan++;
ok(nan === 0, nan + ' interior vertices are non-finite — that buffer draws nothing and says nothing');

// ⚠ AND IT IS AT THE CAMERA, WHICH IS THE ONE THING THE PURE MODULE CANNOT CHECK. The shell is
// authored about the eye and placed in map-window tiles; get the offset wrong and it is a perfect
// cab sitting in a field a few tiles away, which looks exactly like no cab at all.
let far = 0;
for (const f of inSeat) for (const q of f.p) {
  if (Math.hypot(q[0] - (BASE.mapOffset.x), q[1] - (BASE.mapOffset.y)) > 0.25) far++;
}
ok(far === 0, far + ' interior vertices are more than a quarter tile from the camera — the cab is not where you are');

// The external view has no interior: you are looking AT the truck, not out of it.
ok(frame({ ...BASE, external: true, extPitch: 0.3, extZoom: 1 }, 1).length === 0,
   'the chase camera collected an interior — the cab is drawn around a camera that is outside it');
// And the switch is a switch.
ok(frame({ ...BASE, external: false }, 0).length === 0,
   'RENDER_TUNE.interior 0 still collected an interior — there is no way back to the frame that shipped');
// ── ⚠ AND THE WHOLE SEAT AS GEOMETRY, WHICH IS THE DEFAULT ─────────────────
//
// At `cockpit3d: 1` there is no painted anything — no dash, no panel, no canopy arch — so the
// shell must draw its aperture and its fit-out FACING FORWARD as well as turned, and must draw the
// same room either way. A forward count below the turned count is the gap the painted board used
// to hide, now with nothing over it.
const rich3d = frame({ ...BASE, external: false }, 1, 1);
const rich3dT = frame({ ...BASE, external: false, lookYaw: 90 }, 1, 1);
ok(rich3d.length > ALL.length * 3, 'with cockpit3d on the seat collected only ' + rich3d.length
   + ' faces — the fit-out (gauges, wheel, stick, pedals) is not reaching the depth buffer');
ok(rich3d.length === rich3dT.length, 'with cockpit3d on the forward seat collected ' + rich3d.length
   + ' and the turned one ' + rich3dT.length + ' — part of the room is still being dropped for a painted board that is not there');
ok(sim.RENDER_TUNE.cockpit3d !== undefined, 'RENDER_TUNE.cockpit3d is gone — there is no switch between the modelled seat and the hybrid');
// ⚠ AND THE AEROPLANE IS SCALED BY A HUMAN, NOT BY ITS ALTITUDE. The shell used `cam.EH` as the
// driver's eye, which in a cockpit is the height above the ground: at 2,000 ft the flight deck was
// a room hundreds of metres wide. Every vertex has to be within reach of the eye at any altitude.
{
  const PLANE = { ...BASE, cls: 'prop', phase: 'cruise', height: 0.6, eyeH: undefined, external: false, hud: true };
  const deck = frame(PLANE, 1, 1);
  let tooFar = 0;
  for (const f of deck) for (const q of f.p) if (Math.hypot(q[0] - PLANE.mapOffset.x, q[1] - PLANE.mapOffset.y) > 0.25) tooFar++;
  ok(deck.length > 0, 'an aircraft seat collected no interior at all');
  ok(tooFar === 0, tooFar + ' flight-deck vertices are more than a quarter tile from the pilot — the room is scaled by altitude');
}
// The forward HUD's flight symbols (windshield.js drawRollScale, and the heading tape's turn trend)
// only draw airborne, and nothing else in the gates paints a seat in the air. Banked, slipping and
// with the ← → bank hold rolling, so a throw in any of them fails here.
{
  const AIR = { ...BASE, cls: 'prop', phase: 'cruise', height: 0.6, eyeH: undefined, external: false, hud: true,
    heading: 40, airborne: true, hudBank: 22, turnRate: 2.4, gLoad: 1.3, gLimit: 3.8, hudSlip: 0.3,
    bankHold: { target: 30, lim: 60, rolling: true } };
  for (const v of [AIR, { ...AIR, hudBank: -75, bankHold: { target: 0, lim: 55, rolling: false } }, { ...AIR, rotor: true, bankHold: null }]) frame(v, 1, 1);
}
globalThis.performance = clock;
console.log('    ' + inSeat.length + ' faces at the windscreen + ' + APERTURE + ' more once the head turns = '
  + turned.length + ' reaching the depth buffer; 0 from the chase, 0 with the flag off');


// ── THE INSIDE IS THE INSIDE OF THE OUTSIDE ──────────────────────────────────
//
// ⚠ EVERY CLAIM ABOVE PASSES ON A CABIN THAT IS THE WRONG SIZE FOR ITS OWN BOAT. The eye is in a
// room, the room has a floor, you can see out of the holes — all true of a cabin three times too
// tall, which is what shipped, and none of it says a word about the hull the room is inside. This
// section is the one that does, and it exists because the two were authored independently and
// drifted the whole way apart with nothing able to notice.
//
// The comparison runs in MODEL UNITS: every interior vertex is taken back through the scale bridge
// and held against the exterior's own curves. That direction matters — converting the house into
// metres instead would re-derive the exterior through the interior's arithmetic, and a claim that
// restates one of its sides in terms of the other cannot fail.
console.log('\nthe room is the inside of the house');
// ⚠ EVERY HULL, NOT THE FIRST ONE. A second hull is a second row with its own house, and the
// Gamecock's first fit-out stood a console and a locker through the side of her canopy while every
// line below passed on the Rooster. Each hull's room is held to its own house.
const FLEET_M = boatGeom(BOAT_ROWS.hydro).helm.mPerUnit;
for (const hullId of Object.keys(BOAT_ROWS)) {
  console.log('  ' + hullId);
  const okH = (c, msg) => ok(c, hullId + ': ' + msg);
  const row = BOAT_ROWS[hullId];
  // ⚠ AN OPEN BOAT HAS NO HOUSE, SO NOTHING BELOW APPLIES TO HER. She sits in the open-boat seat
  // (interior-skiff.js), and `openBoat` holds it to its own rays: see the function.
  if (row.open) { openBoat(hullId, row, okH); continue; }
  const G = boatGeom(row);
  const P = hullId === 'hydro' ? SHELL_PROFILES.boat : shellProfileFor(hullId);
  okH(!!P && P.hull === hullId, 'the seat does not sit in its own hull\'s room (' + (P && P.hull) + ')');
  // ONE METRE ACROSS THE FLEET. Each hull's eye is solved from the hydro's metre (`mPerUnit` on the
  // row, boat-house.js); a hull on its own metre is a cabin at the wrong size against the sea.
  okH(Math.abs(G.helm.mPerUnit / FLEET_M - 1) < 1e-3, 'her metre is not the fleet\'s: ' + G.helm.mPerUnit.toFixed(4) + ' m per unit against ' + FLEET_M.toFixed(4));
  const faces = shellFaces(P);
  const m = G.helm.mPerUnit, E = G.helm;
  // Metres about the eye -> model units. The inverse of what `boatProfile` does, stated once.
  const toF = (y) => y / m + E.f;
  const toG = (x) => x / m + E.g;
  const toZ = (z) => z / m + E.z;

  // 1. THE SCALE BRIDGE. `mPerUnit = eyeM / eyeZ` is the whole of why the two are the same size,
  //    and it is one line in boat-house.js — so it is worth one line here. Exact, not near: it is
  //    a definition rather than a measurement.
  okH(Math.abs(G.helm.mPerUnit * E.z - G.helm.eyeM) < 1e-12,
     'the scale bridge does not hold: mPerUnit * eyeZ is ' + (G.helm.mPerUnit * E.z).toFixed(6)
     + ' and eyeM is ' + G.helm.eyeM);

  // 2. THE DRIVER IS IN THE HOUSE. Not in the room — in the HOUSE, which is the exterior's own
  //    envelope. An eye outside it is a camera floating beside a boat with a cabin drawn round it.
  const roofAtHelm = G.roof.rz(E.f);
  okH(E.f > G.hF0 && E.f < G.hF1, 'the helm is not between the bulkhead and the screen');
  okH(E.z > G.soleZ && E.z < roofAtHelm, 'the helm eye is not between the sole and the headlining');
  okH(Math.abs(E.g) < G.hw(E.f, (E.z - G.hz(E.f, 0)) / G.hH),
     'the helm eye is outside the house wall at its own height');

  // 3. THE SURFACES ARE THE SAME SURFACES. Each of these was a separate authored number on each
  //    side, and each pair is now one expression read twice.
  const near = (a, b, tol, what) => okH(Math.abs(a - b) < tol,
    what + ': interior ' + a.toFixed(4) + ' vs exterior ' + b.toFixed(4) + ' (model units)');
  near(toF(P.back), G.roof.rf0, 1e-9, 'the aft face of the room is not the aft edge of the hardtop');
  near(toF(P.front), G.hF1, 1e-9, 'the forward face of the room is not the foot of the screen');
  // ⚠ THE SOLE IS CHECKED AGAINST THE BUILT MESH AND NOT AGAINST `G.soleZ`, and that is the
  // difference between a claim and a tautology. Both sides read `G.soleZ` now, so comparing them
  // to each other passes however wrong the number is — mutation-tested: moving the sole half a
  // deck left this green when it was written the obvious way. What can still go wrong is somebody
  // putting the literal back in `buildBoat`, so the thing to ask is the FACE the exterior emits:
  // the flat floor in the well, which the door in the bulkhead opens onto.
  {
    const ext = A3.aircraftFaces(hullId, 1, false, '');
    const cpF0 = row.cockpitF0 ?? -0.88;
    let wellSole = null;
    for (const f of ext) {
      if (f.p.length < 4) continue;
      const z = f.p[0][2];
      if (!f.p.every((q) => Math.abs(q[2] - z) < 1e-9)) continue;          // horizontal
      if (!f.p.every((q) => q[0] <= G.hF0 + 1e-9 && q[0] >= cpF0 - 1e-9)) continue;  // in the well
      if (!wellSole || z < wellSole) wellSole = z;
    }
    okH(wellSole != null, 'the exterior draws no floor in the well to compare the cabin sole with');
    if (wellSole != null) near(toZ(P.floor), wellSole, 1e-9, 'the cabin sole is not the well sole');
  }
  near(toZ(P.roof), G.roof.rz(G.rF) + G.roof.crownH, 1e-9, 'the top of the room is not the hardtop');
  near(toZ(P.dashZ), G.hz(G.fw, G.sillAt(G.fw)), 1e-9, 'the dash top is not the window sill line');

  // 4. THE DOOR IS ONE DOOR. ⚠ THE OPENING, NOT THE PANEL — the interior's is set inboard by the
  //    lining, so the two are the same door only up to that inset, and asserting they are equal
  //    would be asserting the lining does not exist.
  const dwIn = toG(P.xCentre + P.door.halfW) - toG(P.xCentre);
  okH(dwIn <= G.door.halfW + 1e-9 && dwIn > G.door.halfW * 0.9,
     'the door you walk through is not the door on the back of the house: ' + dwIn.toFixed(4)
     + ' against ' + G.door.halfW.toFixed(4));
  near(toZ(P.door.top), G.hz(G.hF0, G.door.topT), 1e-9, 'the door head is not the exterior door head');

  // 5. AND THE WHOLE ROOM FITS IN THE BOAT. The strongest one, and the one that would have caught
  //    the original on its own: every vertex of every interior face, back in model units, held
  //    against the house's own envelope at its own height. ⚠ THE WALL IS ALLOWED TO BE INBOARD AND
  //    NEVER OUTBOARD — a lining inside the glass is correct and a lining outside it is a cabin
  //    poking through the topside — so the test is one-sided.
  let outside = 0, worst = 0, worstWhy = '';
  for (const f of faces) for (const q of f.p) {
    const ff = toF(q[1]), gg = toG(q[0]), zz = toZ(q[2]);
    const t = Math.max(0, Math.min(1, (zz - G.hz(ff, 0)) / G.hH));
    const lim = G.hw(Math.max(G.hF0, Math.min(G.hF1, ff)), t);
    const over = Math.max(
      Math.abs(gg) - lim,                                    // through the side
      zz - (G.roof.rz(Math.min(ff, G.rF)) + G.roof.crownH),  // through the top
      G.soleZ - zz,                                          // through the bottom
      G.roof.rf0 - ff,                                       // out the back
      ff - G.hF1);                                           // out the front
    if (over > 1e-6) { outside++; if (over > worst) { worst = over; worstWhy = f.tone + ' at ' + q.map((n) => n.toFixed(3)); } }
  }
  okH(outside === 0, outside + ' interior vertices are outside the house they are inside — worst '
     + (worst * m).toFixed(3) + ' m on a ' + worstWhy + ' face');

  // 6. THE SIDE WINDOW IS THE SIDE WINDOW. Aimed along the exterior's own aperture: at each of
  //    these stations a ray from the eye through the middle of the hole has to leave the cabin,
  //    and one aimed a hand's breadth BELOW the sill has to hit the wall under it. ⚠ BOTH HALVES,
  //    because a room with no side wall at all passes the first on its own.
  // ⚠ AND IT IS CAST AT THE SHELL, NOT AT THE FURNITURE. The driver sits to starboard, so a ray
  // aimed aft and outboard through the back of the starboard window goes through their own
  // HEADREST — which is not the aperture failing, it is a seat being where a seat goes, and the
  // first cut of this reported 7 of 8 and meant nothing by it. Same trap as the footwell note
  // above, one surface along: a test aimed through the thing in front of the thing it is testing
  // is a test of the wrong object.
  const walls = faces.filter((f) => f.tone !== 'seat');
  let holes = 0, cards = 0;
  const STN = [0.30, 0.45, 0.60, 0.75];
  for (const u of STN) {
    const ff = G.gAft + (G.sideF1 - G.gAft) * u;
    const mid = (G.sillAt(ff) + Math.min(1, G.headAt(ff))) / 2;
    for (const s of [-1, 1]) {
      const aim = [(s * G.hw(ff, mid) - E.g) * m, (ff - E.f) * m, (G.hz(ff, mid) - E.z) * m];
      if (!castFrom(walls, [0, 0, 0], aim)) holes++;
      const low = [(s * G.hw(ff, 0) - E.g) * m, (ff - E.f) * m, (G.hz(ff, G.sillAt(ff) * 0.4) - E.z) * m];
      if (castFrom(walls, [0, 0, 0], low)) cards++;
    }
  }

  // ── 7. AND EVERY DIRECTION AT ONCE ─────────────────────────────────────────
  //
  // The sampled rays above ask about eight places somebody chose. This asks about all of them: a
  // fan over the whole sphere, and for every direction that LEAVES the room, march on through the
  // exterior house and name what it came out of. It has to be the side aperture, the wrapped
  // screen or the windscreen — and nothing may come out through the roof, the sole, the bulkhead,
  // the topside under the sill or the shoulder over the glass.
  //
  // ⚠ IT IS THE ONLY CHECK HERE THAT WOULD FIND A HOLE NOBODY THOUGHT OF, which is the whole
  // category the original was in: the room and the house were not near each other, and every
  // sampled ray anybody would have written was aimed at somewhere they agreed.
  //
  // ⚠ AND THE MARCH CROSSES THE LINING, NOT THE WALL. The room's surfaces stand INBOARD of the
  // exterior's glass by design, so a ray grazing the edge of the aperture crosses the outer wall
  // a little further along, where the head line has moved — the first cut of this measured against
  // the wall and reported three holes that were all the inset being counted twice.
  const LIN = G.INSET - 0.014;
  const openings = new Map();
  let rays = 0;
  for (let pi = -70; pi <= 70; pi += 5) {
    for (let ya = -180; ya < 180; ya += 5) {
      const a = ya * Math.PI / 180, e = pi * Math.PI / 180;
      const d = [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)];
      if (castFrom(walls, [0, 0, 0], d)) continue;
      rays++;
      const u = [d[0] / m, d[1] / m, d[2] / m];
      const L = Math.hypot(...u) || 1;
      let via = 'never left the house';
      // ⚠ THE SEAM TOLERANCE IS THE MARCH STEP, and that is a statement about the instrument rather
      // than a fudge: a marcher can only say where a ray crossed to within one step, so at the join
      // between the screen's head and the hardtop it will land on either side of `rF` by up to
      // `STEP`. Written as a bare 1e-3 it reported one ray in two thousand as a hole through the
      // roof, 1 mm short of the screen it actually went out of.
      const STEP = 0.001;
      for (let s = STEP; s < 3; s += STEP) {
        const gg = E.g + (u[0] / L) * s, ff = E.f + (u[1] / L) * s, zz = E.z + (u[2] / L) * s;
        const t = Math.max(0, Math.min(1, (zz - G.hz(ff, 0)) / G.hH));
        if (ff > G.hF1) { via = 'the windscreen'; break; }
        if (ff < G.hF0) { via = 'THE AFT BULKHEAD'; break; }
        // ⚠ FORWARD OF `rF` THE TOP OF THE HOUSE IS GLASS, NOT ROOF. The screen is raked, so the
        // wedge between its head and the hardtop's leading edge is windscreen — called roof, it
        // reported forty-two perfectly good rays out of the top of the screen as holes.
        // ⚠ THE ROOF IS CROWNED, so its underside is `rz + cr(u) - THK` and not `rz`. A crown smaller
        // than the slab's own thickness never tells the two apart, which is why the Rooster's never
        // did; a canopy domed more than its thickness puts the headlining itself above `rz` at the
        // centreline, and every ray that reached it read as leaving through the roof.
        const crownAt = G.roof.cr(Math.max(-1, Math.min(1, gg / (G.roof.rw(Math.min(ff, G.rF)) || 1))));
        if (zz > G.roof.rz(Math.min(ff, G.rF)) + Math.max(0, crownAt - G.roof.THK) + 1e-6) { via = ff > G.rF - STEP * 1.5 ? 'the windscreen' : 'THE ROOF'; break; }
        if (zz < G.soleZ - 1e-6) { via = 'THE SOLE'; break; }
        if (Math.abs(gg) > G.hw(ff, t) * LIN) {
          if (ff > G.sideF1) { via = 'the wrapped screen'; break; }
          const sill = G.sillAt(ff), head = Math.min(1, G.headAt(ff));
          via = (t >= sill - 2e-3 && t <= head + 2e-3) ? 'the side aperture'
            : t < sill ? 'THE TOPSIDE UNDER THE SILL' : 'THE SHOULDER OVER THE GLASS';
          break;
        }
      }
      openings.set(via, (openings.get(via) || 0) + 1);
    }
  }
  const leaks = [...openings].filter(([k]) => k === k.toUpperCase());
  okH(leaks.length === 0, 'rays leave the cabin through solid house: '
     + leaks.map(([k, n]) => n + ' via ' + k).join(', '));
  okH(rays > 200, 'only ' + rays + ' rays leave the cabin at all — the sweep is not exercising it');

  // ── 8. AND THE SEAM THE SWEEP CANNOT SEE ───────────────────────────────────
  //
  // ⚠ THE SWEEP FORGIVES A HAIRLINE BETWEEN THE WALL AND THE HEADLINING, and that is not a bug in
  // it — a ray through that slot is inside the roof SLAB, which the exterior draws, so it never
  // leaves the house and the sweep is right to pass it. It is still a gap in the room: this layer
  // is depth-buffered, so from the seat it is a bright line along the top of both walls. Two
  // mutations proved the point by surviving everything above, which is why these two are here.
  const modelZ = (z) => z / m + E.z, modelF = (y) => y / m + E.f;
  let high = 0, reach = Infinity;
  for (const f of faces) {
    if (f.tone !== 'pil') continue;
    for (const q of f.p) {
      const ff = modelF(q[1]), zz = modelZ(q[2]);
      const lining = G.roof.rz(Math.min(Math.max(ff, G.hF0), G.rF)) - G.roof.THK;
      if (zz > lining + 1e-9) high++;
      reach = Math.min(reach, lining - zz);
    }
  }
  okH(high === 0, high + ' wall vertices stand above the headlining — the wall runs past the panel '
     + 'hung under it and leaves a slot the length of the cabin');
  okH(Math.abs(reach) < 1e-9, 'the wall never reaches the headlining — nearest approach '
     + (reach * m).toFixed(4) + ' m');
  // And the lip that closes the same seam at the FRONT, where the lining's leading edge meets the
  // top of the screen. Asked at the outboard corner, because the crown carries the centreline up
  // past the roofline on its own and a check there passes with no lip at all.
  let lipAt = -Infinity;
  for (const f of faces) {
    if (f.tone !== 'hdr') continue;
    for (const q of f.p) {
      if (Math.abs(modelF(q[1]) - G.rF) > 1e-6) continue;
      // Outboard corners only: the outer fifth of the LIP'S OWN span. Against `P.halfW` (the room's
      // widest, at the floor) a tumbled canopy's roof is narrower than the threshold and the check
      // found "no geometry there" on a lip that was there.
      const lipHalf = G.hw(G.rF, 1) * (G.INSET - 0.014) * m;
      if (Math.abs(q[0] - P.xCentre) < lipHalf * 0.8) continue;
      lipAt = Math.max(lipAt, modelZ(q[2]));
    }
  }
  okH(lipAt >= G.roof.rz(G.rF) - 1e-9, 'nothing closes the slot between the headlining and the top '
     + 'of the screen at the outboard corner: ' + (lipAt === -Infinity ? 'no geometry there' : lipAt.toFixed(5))
     + ' against ' + G.roof.rz(G.rF).toFixed(5));
  okH(holes === STN.length * 2, holes + ' of ' + (STN.length * 2)
     + ' rays through the exterior aperture got out — the hole inside is not the hole outside');
  okH(cards === STN.length * 2, cards + ' of ' + (STN.length * 2)
     + ' rays under the sill hit a wall — there is daylight where the house has topside');

  // ⚠ AND ABOVE THE HEAD LINE TOO, which is the half that is easy to leave out — mutation-tested:
  // deleting the whole band of wall over the glass left every check above green, because a bigger
  // hole passes a test that only asks whether you can see out of it. Aft stations only: the
  // aperture runs out at the roof forward, so up there the wall correctly does not exist.
  let shoulders = 0;
  const HIGH = [0.20, 0.35, 0.50];
  for (const u of HIGH) {
    const ff = G.gAft + (G.sideF1 - G.gAft) * u;
    const hi = Math.min(1, G.headAt(ff));
    const t = hi + (1 - hi) * 0.5;
    for (const s of [-1, 1]) {
      const aim = [(s * G.hw(ff, t) - E.g) * m, (ff - E.f) * m, (G.hz(ff, t) - E.z) * m];
      if (castFrom(walls, [0, 0, 0], aim)) shoulders++;
    }
  }
  okH(shoulders === HIGH.length * 2, shoulders + ' of ' + (HIGH.length * 2)
     + ' rays over the head line hit a wall — there is daylight where the house has shoulder');

  console.log('    a ' + (2 * G.LEN * m).toFixed(1) + ' m hull: ' + ((G.hF1 - G.hF0) * m).toFixed(2)
    + ' m of pilothouse, ' + ((G.roof.rz(E.f) - G.soleZ) * m).toFixed(2) + ' m sole to headlining, eye '
    + ((E.z - G.soleZ) * m).toFixed(2) + ' m up with ' + ((roofAtHelm - E.z) * m).toFixed(2) + ' m over it');
}

// ── AN OPEN BOAT ─────────────────────────────────────────────────────────────
//
// The Keel has no room, so the closed-room rays above are the wrong questions: there is no roof, no
// side window and no bulkhead behind your head, and there must not be. These are hers, asked both
// ways like the rest: the sky, the water ahead and abeam and the rod's arc MUST be clear, and the
// thwart under you, the sole, both topsides and the outboard behind you MUST be there. Then the seat
// is held to the hull it is in, and every control to being seen from the thwart and lettered.
function openBoat(hullId, row, okH) {
  const G = boatGeom(row), E = G.helm, m = E.mPerUnit;
  const P = shellProfileFor(hullId);
  okH(!!P && P.open === true && P.hull === hullId && !P.loft, 'an open boat is not in her own open-boat seat (a pilothouse round an open skiff is a closed room)');
  okH(Math.abs(G.helm.mPerUnit / FLEET_M - 1) < 1e-3, 'her metre is not the fleet\'s');
  if (!P) return;
  okH(Math.abs(P.eyeM - E.eyeM) < 1e-9, 'the seat\'s eye (' + P.eyeM + ' m) is not the hull\'s helm eye (' + E.eyeM + ' m): the seat and the sea disagree about a metre');
  const B = shellBounds(P);
  okH(B[0] < -0.05 && B[1] < -0.05 && B[2] < -0.05 && B[3] > 0.05 && B[4] > 0.05 && B[5] > 0.05, 'the eye is not inside her bounds');
  // Every state the seat can show: as she comes, and with everything switched, opened, dropped and
  // swung to both locks.
  const LIVES = [{}, { anchored: true, boxOpen: true, choke: true, lamp: true, prime: 1, throttle: 1, steer: 1, fuel: 0.2 },
    { steer: -1, throttle: 0.5, running: true }];
  const TS = G.STATIONS[G.STATIONS.length - 1], Ms = row.motorScale ?? 1;
  for (const [li, live] of LIVES.entries()) {
    const tag = li ? ' (state ' + li + ')' : '';
    const faces = shellFaces(P, live);
    okH(faces.length > 200, 'builds only ' + faces.length + ' faces' + tag);
    // 1. LOW AND OPEN. Nothing at eye height anywhere, so the rod's arc over your head is clear.
    let top = -Infinity;
    for (const f of faces) for (const q of f.p) top = Math.max(top, q[2]);
    okH(top < -0.05, 'something stands ' + top.toFixed(2) + ' m from eye height: the rod\'s arc is not clear' + tag);
    // 2. THE SKY AND THE WATER. Every ray above 5 degrees under the horizon, ahead and abeam (the
    //    water you cast into), and every ray above the horizon all the way round, leaves the boat.
    let blocked = [];
    for (let pi = -5; pi <= 85; pi += 5) for (let ya = -180; ya < 180; ya += 5) {
      if (pi < 0 && Math.abs(ya) > 100) continue;
      const a = ya * Math.PI / 180, e = pi * Math.PI / 180;
      if (cast(faces, [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)])) blocked.push(ya + '/' + pi);
    }
    okH(!blocked.length, blocked.length + ' rays into the sky or the water ahead are blocked (yaw/pitch ' + blocked.slice(0, 6).join(' ') + ')' + tag);
    // 3. THE THWART UNDER YOU, nearer than the sole; and the sole under the well forward of it.
    const down = cast(faces, [0, 0, -1]), soleD = (E.z - G.soleZ) * m;
    okH(down > 0 && down < soleD - 0.05, 'the first thing under the eye is not the thwart (' + down.toFixed(2) + ' m, sole at ' + soleD.toFixed(2) + ')' + tag);
    const well = castFrom(faces, [P.xCentre, 1.0, 0], [0, 0, -1]);
    okH(well > 0 && Math.abs(well - soleD) < 0.05, 'no sole under the well: a ray down it ' + (well ? 'stops at ' + well.toFixed(2) + ' m' : 'leaves the boat') + tag);
    // 4. THE TOPSIDES ARE THERE AND THE GUNWALE IS THE TOP OF THEM. Aimed a hand under the sheer the
    //    ray hits the hull; aimed a hand over it, it leaves.
    let under = 0, over = 0, n = 0;
    for (const u of [-0.5, -0.2, 0.1, 0.4]) {
      const ff = u * G.LEN, a = G.atF(ff);
      for (const s of [-1, 1]) {
        n++;
        const at = (dz) => [(s * a.sw * 0.97 - E.g) * m, (ff - E.f) * m, (a.sz + dz - E.z) * m];
        if (castFrom(faces, [0, 0, 0], at(-0.012))) under++;
        if (!castFrom(faces, [0, 0, 0], at(0.010))) over++;
      }
    }
    okH(under === n, (n - under) + ' of ' + n + ' rays under the sheer leave the boat: there is no topside there' + tag);
    okH(over === n, (n - over) + ' of ' + n + ' rays over the gunwale are blocked: she is not open' + tag);
    // 5. THE OUTBOARD BEHIND YOU.
    okH(castFrom(faces, [0, 0, 0], [P.xCentre, (TS.f - 0.03 - E.f) * m, (TS.sz + 0.03 - E.z) * m]), 'nothing aft at the transom: there is no outboard behind you' + tag);
    // 6. EVERY FACE STATES WHICH WAY IT FACES, and every point is a number.
    let bad = 0;
    for (const f of faces) {
      if (!f.n || Math.abs(Math.hypot(f.n[0], f.n[1], f.n[2]) - 1) > 1e-6) bad++;
      for (const q of f.p) if (!Number.isFinite(q[0] + q[1] + q[2])) bad++;
    }
    okH(bad === 0, bad + ' bad normals or points' + tag);
    // 7. THE SEAT IS INSIDE THE HULL IT IS IN, in model units against the exterior's own curves:
    //    below the sheer nothing is outboard of the topside or under the sole; over it, a fitting may
    //    stand up but not hang out past the rub rail; nothing is past the stem; and aft of the transom
    //    there is only the outboard.
    let out = 0, why = '';
    for (const f of faces) for (const q of f.p) {
      const ff = q[1] / m + E.f, gg = q[0] / m + E.g, zz = q[2] / m + E.z;
      let w = '';
      if (ff > G.LEN + 1e-6) w = 'past the stem';
      else if (ff < TS.f - 1e-6) {
        if (ff < TS.f - 0.088 * Ms - 0.004 || Math.abs(gg) > 0.021 * Ms + 0.004 || zz > TS.sz + 0.06) w = 'aft of the transom and not the outboard';
      } else {
        const a = G.atF(ff);
        if (zz < a.sz - 1e-6) {
          if (Math.abs(gg) > a.sw + 1e-6) w = 'through the topside';
          else if (zz < G.soleZ - 1e-6) w = 'through the sole';
        } else if (Math.abs(gg) > a.sw + 0.012) w = 'hanging out over the side';
      }
      if (w) { out++; why = w; }
    }
    okH(out === 0, out + ' seat vertices are outside the hull, the last ' + why + tag);
    // 8. EVERY CONTROL CAN BE SEEN FROM THE THWART. A ray from the eye to each hotspot meets nothing
    //    on the way: a control behind a thwart or under the tiller is a control you cannot click.
    //    A control with two hotspots (the cleat and the ANCHOR under it) needs only one in sight: the
    //    fish box lid, standing open, hides the bulkhead and not the cleat.
    const hs = P.hotspots(live);
    const seen = new Set(hs.filter((h) => { const t = castFrom(faces, [0, 0, 0], h.p); return !t || t >= 1 - 0.02 / Math.hypot(...h.p); }).map((h) => h.id));
    const hidden = [...new Set(hs.map((h) => h.id))].filter((id) => !seen.has(id));
    okH(!hidden.length, 'these controls are hidden from the thwart: ' + hidden.join(', ') + tag);
    if (!li) {
      const ids = new Set(hs.map((h) => h.id));
      const want = ['fast', 'slow', 'kill', 'choke', 'prime', 'cleat', 'lamp', 'box', 'rod'];
      const missing = want.filter((id) => !ids.has(id));
      okH(!missing.length, 'these controls have no hotspot: ' + missing.join(', '));
    }
  }
  // 9. AND EVERY CONTROL IS LETTERED. Heard on a fresh build, since a memoised part is not re-lettered.
  const words = new Set();
  LEGEND_TRACE.label = (str) => { for (const w of String(str).split(/\s+/)) words.add(w); };
  shellFaces(skiffProfile(row, hullId), {});
  LEGEND_TRACE.label = null;
  const unlettered = ['KILL', 'CHOKE', 'PRIME', 'FUEL', 'ANCHOR', 'LAMP', 'FISH', 'ROD', 'SLOW', 'FAST'].filter((w) => !words.has(w));
  okH(!unlettered.length, 'these words are not lettered anywhere in the seat: ' + unlettered.join(', '));
  console.log('    open boat: eye ' + E.eyeM.toFixed(2) + ' m over the water, ' + shellFaces(P).length + ' faces, '
    + P.hotspots({}).length + ' hotspots, the thwart ' + cast(shellFaces(P), [0, 0, -1]).toFixed(2) + ' m under the eye');
}

console.log('\n' + (checks - fails) + '/' + checks + ' passed');
if (fails) { console.log('\nINTERIOR SHELL GATE FAILED'); process.exit(1); }
