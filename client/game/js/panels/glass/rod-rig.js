// ROD MODE ON THE WATER: the angler, the rod, the line, the lure, the landing ring and the splash.
//
// A boat seat in rod mode hands the frame `v.rod` (boat-view.js `rodView`), and this draws it in
// whichever view is up. Nothing here decides anything: which clip plays, where the lure is and how
// taut the line is all come from the seat, which reads them off the reel (boatfish.js).
//
//   · THE ANGLER is you: your close-up figure (angler.js anglerFigure), queued for the street's
//     close-up layer (gl/figure-queue.js) through one matrix off the hull's map. Until it's built,
//     Deadball's ballplayer (angler.js anglerBody) stands in, skinned on the CPU into the clip's pose and
//     handed to the depth buffer as solids. In the chase view he sits on the aft thwart of the hull
//     the frame draws, through the hull's own model-to-world map (windshield.js `ownHullFrame`, the
//     map drawAircraftModel's `Wp` builds), so he heaves and rolls with her, cel-shaded and inked to
//     gl/cel-figure.js like the ballpark's players. From the seat there's no body, only the rod,
//     posed by the same clip, so it moves as the one in the chase view does.
//   · THE ROD in the chase view is a stroke; from the seat it's a ribbon of solids in the cabin
//     pass, since the world pass clips anything nearer than about a metre.
//   · THE LINE, the lure, the ring, the rings on the water and the splash are strokes on the water,
//     in the world pass, depth-tested against everything (berth-marks.js's arrangement).
//   · THE FISH is a solid (client/shared/fish-look.js fishMesh), in the two bands the figures are lit
//     in: leaping on the line, rolling alongside, and coming aboard in the net.
//
// GLASS 1 has no solids sink, so it gets the strokes and no angler; GLASS 2 is the view this is for.
//
// Units: world tiles relative to the camera's ground point, the frame `emitWire` and drawAircraftModel's
// `Wp` both use. The seat's positions are absolute tiles in the boat's convention (a tile's centre on
// the integer), the same frame as `v.mapCenter + v.mapOffset`, so taking one off the other is all the
// conversion there is.
import { emitWire } from '../windshield.js';
import { boatGeom } from '../../../../shared/boat-house.js';
import { BOAT_ROWS } from '../../../../shared/vehicle-models.js';
import { FT_M } from '../../../../shared/world-scale.js';
import { SEA_TILE_M } from '../../../../shared/sea-swell.js';
import { CEL, CEL_TUNE, celLightJS, celToneJS, celRimJS } from '../gl/cel-figure.js';
import { inkOf, figureLightOf } from '../gl/house-style.js';
import { fishMesh } from '../../../../shared/fish-look.js';
import { figureQueue } from '../gl/figure-queue.js';

let AN = null, anP = null;
const loadAngler = () => anP || (anP = import('../angler.js').then((m) => { AN = m; return m; }).catch(() => null));

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const LINE_RGB = 'rgba(226,232,236,1)';
const RING_RGB = '255,226,150';
const PULL = 0.05;             // strokes on the water are pulled toward the eye by about a crest's height
const KEY = (() => { const l = Math.hypot(0.32, -0.42, 0.85); return [0.32 / l, -0.42 / l, 0.85 / l]; })();

// Record pools: the same objects go into the sink every frame, their points rewritten in place.
const POOL = { body: [], ink: [], rod: [], fish: [], fishFP: [] };
let fishK = 0, fishFPK = 0;
const tri = () => ({ p: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], rgb: [0, 0, 0], a: 1 });
const triFP = () => ({ p: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], mp: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], rgb: [0, 0, 0], a: 1, interior: 1, mv: 0 });

/**
 * `env`: { sink: OWNSHIP_SINK or null, hull: { SIZE, VS, hdg, pitch, bank, baseWz, ox?, oy? } in the chase view,
 *   pool? }. `ox`/`oy` put the hull somewhere other than the camera's ground point (another boat);
 *   `pool` is a record pool of the caller's own, so a second figure in a frame doesn't overwrite the first.
 */
export function drawRodRig(ctx, cam, v, now, env = {}) {
  const R = v.rod;
  if (!R || !v.mapCenter) return;
  fishK = 0; fishFPK = 0;
  if (!AN) loadAngler();
  const cx = v.mapCenter.x + ((v.mapOffset && v.mapOffset.x) || 0);
  const cy = v.mapCenter.y + ((v.mapOffset && v.mapOffset.y) || 0);
  const W = (x, y, z) => [x - cx, y - cy, z];
  // `R.geom` seats him on something that isn't a boat: a hover bike's saddle (hover-bikes.js `rider`).
  const G = R.geom || boatGeom(BOAT_ROWS[R.typeId] || BOAT_ROWS[v.cls] || BOAT_ROWS.skiff || BOAT_ROWS.hydro);
  const mpu = G.helm.mPerUnit;
  const b = (R.bearing || 0) * Math.PI / 180, cb = Math.cos(b), sb = Math.sin(b);
  const chase = !!(v.external && env.hull);
  const H = env.hull;

  // ── rig feet → this view's world ──────────────────────────────────────────────────────────────
  let toWorld, toLocal = null, figM = null;
  if (chase) {
    const hr = (H.hdg || 0) * Math.PI / 180, roll = (H.bank || 0) * Math.PI / 180, pitch = (H.pitch || 0) * Math.PI / 180;
    const cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fwdX = Math.sin(hr), fwdY = -Math.cos(hr), rgtX = Math.cos(hr), rgtY = Math.sin(hr);
    const S = H.SIZE, VS = H.VS || 1, FT = AN ? AN.FT_M : FT_M, SEAT = AN ? AN.SEAT_FT : 1.15;
    // The hull's height is drawn VS times its plan, and the man sits in it: below the seat he takes
    // the same stretch (his shins reach the sole), above it none (a stretched man reads as a giant).
    const h0 = G.thwartTop ? G.thwartTop(G.helm.f) : G.helm.z - 0.78 / mpu;
    // `into`: an array to write the point into and hand back, in place of a new one (pushBody's, per vertex)
    toWorld = (p, _local, into) => {
      const y = p[1] <= SEAT ? p[1] : SEAT + (p[1] - SEAT) / VS;
      const f = G.helm.f + (p[2] * cb + p[0] * sb) * FT / mpu;
      const g = G.helm.g + (p[2] * sb - p[0] * cb) * FT / mpu;
      const h = h0 + (y - SEAT) * FT / mpu;
      const f1 = f * cp - h * sp, h1 = f * sp + h * cp;
      const g2 = g * cr + h1 * sr, h2 = -g * sr + h1 * cr;
      const o = into || [0, 0, 0];
      o[0] = (H.ox || 0) + S * (f1 * fwdX + g2 * rgtX); o[1] = (H.oy || 0) + S * (f1 * fwdY + g2 * rgtY); o[2] = H.baseWz + S * VS * h2;
      return H.seatMap ? H.seatMap(o) : o;   // (from your own saddle: windshield.js bodySeatMap)
    };
    // The same map as one matrix from the rig's METRES, for your own figure (angler.js anglerFigure): a matrix can't
    // stretch below the seat and not above it, so the whole of you takes the above-the-seat map (unstretched).
    figM = () => {
      const A = (x, y, z) => toWorld([x, y, z]);
      // sampled at the seat and above, where toWorld is that map, and carried down to the rig's origin
      const Q = A(0, SEAT, 0), X = A(1, SEAT, 0), Y = A(0, SEAT + 1, 0), Z = A(0, SEAT, 1), k = 1 / FT;
      const y = [Y[0] - Q[0], Y[1] - Q[1], Y[2] - Q[2]], O = [Q[0] - y[0] * SEAT, Q[1] - y[1] * SEAT, Q[2] - y[2] * SEAT];
      return [(X[0] - Q[0]) * k, (X[1] - Q[1]) * k, (X[2] - Q[2]) * k, 0, y[0] * k, y[1] * k, y[2] * k, 0,
        (Z[0] - Q[0]) * k, (Z[1] - Q[1]) * k, (Z[2] - Q[2]) * k, 0, O[0], O[1], O[2], 1];
    };
  } else {
    // From the seat: eye-relative metres (x right, y forward, z up), the cabin's own frame, with your
    // eye where the seated rig's eye is.
    const S = v.metreTiles > 0 ? v.metreTiles : 1 / SEA_TILE_M;
    const hd = ((v.ownHdg != null ? v.ownHdg : v.heading) || 0) * Math.PI / 180, sh = Math.sin(hd), ch = Math.cos(hd), ez = cam.EH;
    const FT = AN ? AN.FT_M : FT_M, E = AN ? AN.EYE_FT : [0, 3.62, -0.15];
    toLocal = (p, out) => {
      const x = p[0] - E[0], y = p[1] - E[1], z = p[2] - E[2];
      out[0] = (z * sb - x * cb) * FT; out[1] = (z * cb + x * sb) * FT; out[2] = y * FT;
      return out;
    };
    const L = [0, 0, 0];
    toWorld = (p, local, into) => {
      const q = local || toLocal(p, L), o = into || [0, 0, 0];
      o[0] = q[0] * S * ch + q[1] * S * sh; o[1] = q[0] * S * sh - q[1] * S * ch; o[2] = ez + q[2] * S;
      return o;
    };
  }

  // ── the angler and his rod ───────────────────────────────────────────────────────────────────
  let tip = null, butt = null;
  if (AN && R.anim) {
    // A bike's rider rides (bikeRidePose); a boat's man sits his clip, with the skiff pilot's hands on the tiller.
    const ride = R.pilot && G.grips && G.pegs;
    const P = ride ? bikeRidePose(G, AN, now, R) : onGrips(AN.anglerPose(R.anim, now), R.pilot && G.grips, G, AN);
    let sol = null, B = null;
    // From the seat you see the rod and line and no body: David found the arms on their own weird
    // (2026-10-27). The pose still drives the rod, so it casts and bends as the chase view's man does.
    // In the chase view it's you, your own figure (angler.js anglerFigure), once it's built and the street's
    // close-up layer has linked; the ballplayer body stands in until then.
    let me = null;
    if (env.sink && chase && R.self && figM) {
      sol = AN.solveAngler(P);
      // On the bars both fists are closed round the grips (the hand shapes read J.grip*).
      // Each grip runs inboard from its hand (the left hand is +x in the rig), so the knuckles face forward, thumbs in;
      // without a direction rig.js boneFrames threw here every frame and you were never drawn.
      if (ride) { sol.J.gripL = true; sol.J.gripR = true; sol.J.gdirL = [-1, 0, 0]; sol.J.gdirR = [1, 0, 0]; }
      figureQueue.want = true;
      me = AN.anglerFigure(R.self, sol, now);
      // From your own saddle the eye is in your head: the figure is cut at the neck, as on foot (freelook FP_BODY).
      if (me && R.fp) me = { ...me, noHead: FP_HEAD_CUT };
      if (me && figureQueue.ready) {
        // figM is camera-relative, as toWorld is; the people pass draws in map-window tiles, which are
        // that plus the window's sub-tile offset (the hull's ship matrix and pushBody add it too).
        // Without it he stayed where the window was while the boat sailed on, and jumped at each recentre.
        // The light is worked in the camera-relative frame, where cam.ex/ey are.
        const M = figM(), light = figLight(M, cam, v);
        M[12] += cam.ox || 0; M[13] += cam.oy || 0;
        figureQueue.list.push({ M, recs: [me], light });
      }
      else me = null;
    }
    if (me && R.fp) env.drewFigure = true;
    // From the seat with no figure yet, the bike's own mesh arms (riderArms) stand in, not a whole stand-in body.
    if (R.fp && !me) return;
    if (!me && env.sink && chase) { B = AN.anglerBody(R.look || {}, 2); sol = AN.skinAngler(B, P, false); }
    else if (!sol) sol = AN.solveAngler(P);
    // The line pulls the rod toward the water out in front of him, and to the side the fish runs.
    const pull = [-(R.pull || 0) * 0.7, -0.45, 1];
    // The skiff's pilot (boat-view.js pilotView) is the man without the rod.
    const rod = !R.pilot && sol.J && AN.rodPoints(sol.J, pull, R.bend || 0, 10);
    if (rod) {
      butt = toWorld(rod[0]); tip = toWorld(rod[rod.length - 1]);
      if (chase) drawRodStrokes(ctx, cam, rod.map((p) => toWorld(p)), v);
      else if (env.sink) pushRodFP(env.sink, rod, toLocal, toWorld, now, cam);
    }
    if (B && env.sink && chase) pushBody(env.sink, B, chase, toWorld, toLocal, cam, v, now, env.pool || POOL);
  }
  // Without the angler (still loading, or GLASS 1 from the seat): the line leaves from where his
  // rod tip would be, out in front of the seat.
  if (R.pilot) return;
  if (!tip) tip = chase ? toWorld([0, 6.2, 5.5]) : toWorld([0, 4.6, 6.4]);

  // ── the landing ring ─────────────────────────────────────────────────────────────────────────
  if (R.ring) {
    const g = R.ring, c = W(g.x, g.y, 0.01), n = 28;
    const a = clamp(g.a ?? 0.85, 0, 1);
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
      emitWire(ctx, cam, [c[0] + Math.cos(a0) * g.r, c[1] + Math.sin(a0) * g.r, c[2]], [c[0] + Math.cos(a1) * g.r, c[1] + Math.sin(a1) * g.r, c[2]],
        2.2, `rgba(${RING_RGB},1)`, a, { pull: PULL, glow: 4, tag: 'rodring' });
    }
    const k = g.r * 0.3;
    emitWire(ctx, cam, [c[0] - k, c[1], c[2]], [c[0] + k, c[1], c[2]], 1.6, `rgba(${RING_RGB},1)`, a * 0.8, { pull: PULL, tag: 'rodring' });
    emitWire(ctx, cam, [c[0], c[1] - k, c[2]], [c[0], c[1] + k, c[2]], 1.6, `rgba(${RING_RGB},1)`, a * 0.8, { pull: PULL, tag: 'rodring' });
  }

  // ── the lure: in the air, or on the water ───────────────────────────────────────────────────
  let end = null;
  if (R.fly) {
    const f = R.fly, L = W(f.x, f.y, f.z), s = clamp(f.s, 0, 1);
    end = [tip[0] + (L[0] - tip[0]) * s, tip[1] + (L[1] - tip[1]) * s, tip[2] + (L[2] - tip[2]) * s + (f.apex || 0) * 4 * s * (1 - s)];
  } else if (R.lure) end = W(R.lure.x, R.lure.y, R.lure.z - (R.lure.dip || 0));
  else if (R.hook) end = W(R.hook.x, R.hook.y, R.hook.z);
  // A fish in the air takes the line with it.
  if (R.jump) {
    const j = R.jump, s = clamp(j.s, 0, 1), up = (0.5 + j.lenM * 0.9) / SEA_TILE_M;
    const P = W(j.x, j.y, j.z + 4 * s * (1 - s) * up);
    end = P;
    drawLeap(ctx, cam, W(j.x, j.y, j.z), s);
    pushFishMesh(env.sink, cam, v, P, j.hdg, (0.5 - s) * 2.3, Math.sin(s * 19) * 0.5, j.lenM / SEA_TILE_M, j.species, j.shape, !chase, now);
  }
  // Rolling alongside, half out of the water.
  if (R.alongside) {
    const a = R.alongside, P = W(a.x, a.y, a.z + 0.015);
    end = P;
    pushFishMesh(env.sink, cam, v, P, a.hdg, 0, a.roll, a.lenM / SEA_TILE_M, a.species, a.shape, !chase, now);
  }
  if (R.fish) {
    // Landed: up out of the water on the line, then swung in over the gunwale into the box.
    const F = R.fish, s = clamp(F.s, 0, 1), from = W(F.x, F.y, F.z);
    const hang = [tip[0], tip[1], tip[2] - (chase ? 0.012 : 0.07)];
    const box = chase ? hullPoint(G, env.hull, (G.S.fishBox ? (G.S.fishBox[0] + G.S.fishBox[1]) / 2 : 0.2) * G.LEN, 0, G.soleZ + 0.02) : toWorld(null, [0.25, 0.9, -0.85]);
    const e = (u) => u * u * (3 - 2 * u);
    end = s < 0.55 ? lerp3(from, hang, e(s / 0.55)) : lerp3(hang, box, e((s - 0.55) / 0.45));
    if (s < 0.55) end[2] += 0.04 * Math.sin(Math.PI * s / 0.55) * (chase ? 0.3 : 1);
  }
  if (end) {
    drawLine(ctx, cam, tip, end, R, now);
    if (R.fish) {
      if (env.sink) pushFishMesh(env.sink, cam, v, end, 0.6, 1.45, 0, (R.fish.lenM || 0.4) / SEA_TILE_M, R.fish.species, R.fish.shape || 'round', !chase, now);
      else drawFish(ctx, cam, end, R.fish);
    } else if (R.lure) drawFloat(ctx, cam, end, R.lure.tilt || 0);
  }
  if (R.net) drawNet(ctx, cam, R.fish && end ? end : W(R.net.x, R.net.y, R.net.z), tip);
  if (R.ripples) for (const r of R.ripples) drawRipple(ctx, cam, W(r.x, r.y, r.z), r.age, r.k);

  // ── the splash where it went in ─────────────────────────────────────────────────────────────
  if (R.splash) drawSplash(ctx, cam, W(R.splash.x, R.splash.y, R.splash.z || 0), R.splash.age || 0);
}

// The light on your figure, in its own frame (metres, the rig's axes): the key light as a far lamp, the sky as the
// ambient, dimmed at night as pushBody dims the ballplayer (gl/room-light-uniforms.js).
function figLight(M, cam, v) {
  const a = [M[0], M[1], M[2]], b = [M[4], M[5], M[6]], c = [M[8], M[9], M[10]];
  // the inverse of the linear part (columns a, b, c), by cofactors
  const cr = (u, w) => [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const bc = cr(b, c), ca = cr(c, a), ab = cr(a, b), det = a[0] * bc[0] + a[1] * bc[1] + a[2] * bc[2] || 1;
  const inv = (p) => [(bc[0] * p[0] + bc[1] * p[1] + bc[2] * p[2]) / det, (ca[0] * p[0] + ca[1] * p[1] + ca[2] * p[2]) / det, (ab[0] * p[0] + ab[1] * p[1] + ab[2] * p[2]) / det];
  const eye = inv([(cam.ex || 0) - M[12], (cam.ey || 0) - M[13], (cam.EH || 0) - M[14]]);
  const k0 = inv(KEY), kl = Math.hypot(k0[0], k0[1], k0[2]) || 1, key = k0.map((q) => q / kl);
  const hr = v.hour == null ? 12 : v.hour;
  const night = clamp(hr < 5.5 || hr > 20 ? 1 : hr < 7 ? (7 - hr) / 1.5 : hr > 18.5 ? (hr - 18.5) / 1.5 : 0, 0, 1);
  const sunK = (1 - night) * 0.95 + night * 0.22, D = 200;
  const amb = 0.34 * (1 - night) + 0.12 * night;
  return { eye, amb: [amb * 0.92, amb * 0.95, amb * (1 + 0.15 * night)],
    lamps: [{ p: [eye[0] + key[0] * D, eye[1] + key[1] * D, eye[2] + key[2] * D], k: sunK * (1 + 1.1 * D * D) / (1 + 1.1 * 2.5 * 2.5), c: night > 0.5 ? [0.62, 0.7, 0.92] : [1, 0.95, 0.86] }] };
}

function lerp3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

// A point on the hull, in the chase view (model units in, camera-relative tiles out).
function hullPoint(G, H, f, g, h) {
  const hr = (H.hdg || 0) * Math.PI / 180, roll = (H.bank || 0) * Math.PI / 180, pitch = (H.pitch || 0) * Math.PI / 180;
  const cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f1 = f * cp - h * sp, h1 = f * sp + h * cp, g2 = g * cr + h1 * sr, h2 = -g * sr + h1 * cr;
  return [(H.ox || 0) + H.SIZE * (f1 * Math.sin(hr) + g2 * Math.cos(hr)), (H.oy || 0) + H.SIZE * (-f1 * Math.cos(hr) + g2 * Math.sin(hr)), H.baseWz + H.SIZE * (H.VS || 1) * h2];
}

// ── the line ───────────────────────────────────────────────────────────────────────────────────
// Out in the air it trails in a curve; at rest it sags to the water; under tension it's straight.
function drawLine(ctx, cam, A, B, R, now = 0) {
  const n = 16, d = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
  const t = clamp(R.tension || 0, 0, 1);
  const sag = R.fly ? d * 0.10 * (1 - clamp(R.fly.s, 0, 1) * 0.6) : R.fish ? d * 0.02 : d * 0.16 * (1 - t) * (1 - t);
  // A line near its limit sings: it shivers across its length.
  const sing = t > 0.68 ? d * 0.012 * (t - 0.68) / 0.32 * Math.sin(now * 0.09) : 0;
  const C = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2 - sag * 2 + sing];
  const floor = Math.min(A[2], B[2], 0.002);
  let p = A;
  const alpha = 0.55 + 0.35 * t;
  for (let i = 1; i <= n; i++) {
    const u = i / n, w = 1 - u;
    const q = [w * w * A[0] + 2 * w * u * C[0] + u * u * B[0], w * w * A[1] + 2 * w * u * C[1] + u * u * B[1], Math.max(floor, w * w * A[2] + 2 * w * u * C[2] + u * u * B[2])];
    emitWire(ctx, cam, p, q, 1, LINE_RGB, alpha, { pull: 0.01, tag: 'rodline' });
    p = q;
  }
}

// The float: red under white, a few pixels whatever the range, so you can find it. A lifted float
// lies over on its side.
function drawFloat(ctx, cam, P, tilt = 0) {
  const f = cam.proj ? cam.proj(P[0], P[1], P[2]).f : 1;
  const w = clamp(0.012 * (cam.FL || 600) / Math.max(0.2, f), 3, 9);
  const h = 0.004 + 0.004 * clamp(f / 4, 0, 2);
  const sx = Math.sin(tilt), cz = Math.cos(tilt);
  const at = (k) => [P[0] + sx * h * k * 1.6, P[1], P[2] + cz * h * k];
  emitWire(ctx, cam, at(-0.3), at(0.6), w, 'rgba(214,52,34,1)', 1, { pull: PULL, tag: 'rodfloat' });
  emitWire(ctx, cam, at(0.6), at(1.2), w * 0.8, 'rgba(244,240,230,1)', 1, { pull: PULL, glow: 2, tag: 'rodfloat' });
}

// One ring going out from a touch on the water.
function drawRipple(ctx, cam, P, age, k) {
  if (!(age >= 0) || age > 1.7) return;
  const r = (0.008 + 0.06 * Math.sqrt(age)) * k, al = clamp(1 - age / 1.7, 0, 1) * Math.min(1, 0.45 + k * 0.5), n = 16;
  for (let i = 0; i < n; i++) {
    const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
    emitWire(ctx, cam, [P[0] + Math.cos(a0) * r, P[1] + Math.sin(a0) * r, P[2] + 0.004], [P[0] + Math.cos(a1) * r, P[1] + Math.sin(a1) * r, P[2] + 0.004],
      1.4, 'rgba(232,244,246,1)', al * 0.75, { pull: PULL, tag: 'rodripple' });
  }
}

// The water thrown off a fish as it leaves and comes back.
function drawLeap(ctx, cam, P, s) {
  const fade = s < 0.35 ? 1 - s / 0.35 : s > 0.8 ? (s - 0.8) / 0.2 : 0;
  if (fade <= 0) return;
  for (let i = 0; i < 12; i++) {
    const th = i * 2.399, u = s < 0.35 ? s / 0.35 : 1 - (s - 0.8) / 0.2, sp = 0.012 + 0.012 * (i % 3), up = 0.03 + 0.012 * (i % 4);
    const q0 = [P[0] + Math.cos(th) * sp * u, P[1] + Math.sin(th) * sp * u, P[2] + up * u * (1 - u * 0.5)];
    const q1 = [q0[0] * 0.98 + P[0] * 0.02, q0[1] * 0.98 + P[1] * 0.02, q0[2] - 0.006];
    emitWire(ctx, cam, q1, q0, 2.4, 'rgba(244,250,252,1)', fade, { pull: PULL, tag: 'rodsplash' });
  }
}

// The landing net: its hoop on the water, or lifted with the fish in it, and the handle back to her.
function drawNet(ctx, cam, P, tip) {
  const r = 0.28 / SEA_TILE_M, n = 18, z = P[2] + 0.002, hoop = 'rgba(214,218,210,1)', mesh = 'rgba(214,218,210,1)';
  for (let i = 0; i < n; i++) {
    const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
    emitWire(ctx, cam, [P[0] + Math.cos(a0) * r, P[1] + Math.sin(a0) * r, z], [P[0] + Math.cos(a1) * r, P[1] + Math.sin(a1) * r, z], 2, hoop, 1, { pull: PULL, tag: 'rodnet' });
  }
  for (let i = -2; i <= 2; i++) {
    const c = (i / 3) * r, w = Math.sqrt(Math.max(0, r * r - c * c));
    emitWire(ctx, cam, [P[0] + c, P[1] - w, z], [P[0] + c, P[1] + w, z], 1, mesh, 0.5, { pull: PULL, tag: 'rodnet' });
    emitWire(ctx, cam, [P[0] - w, P[1] + c, z], [P[0] + w, P[1] + c, z], 1, mesh, 0.5, { pull: PULL, tag: 'rodnet' });
  }
  // The handle runs from the hoop toward the rod's butt end, along the boat's side of the line.
  const h = [P[0] + (tip[0] - P[0]) * 0.7, P[1] + (tip[1] - P[1]) * 0.7, P[2] + (tip[2] - P[2]) * 0.55];
  emitWire(ctx, cam, [P[0], P[1], z], h, 3, 'rgba(120,128,134,1)', 1, { pull: 0.01, tag: 'rodnet' });
}

// ── the fish, as a solid ───────────────────────────────────────────────────────────────────────
// `P` is where its middle is, in the camera-relative frame. Lit in the figures' flat bands. From the
// seat a fish close enough to the eye goes in the cabin pass, as the rod does, since the world pass
// clips anything nearer than about a metre.
function pushFishMesh(sink, cam, v, P, yaw, pitch, roll, len, id, shape, seat, now) {
  if (!sink || !id) return;
  const ox = cam.ox || 0, oy = cam.oy || 0, ez = cam.EH || 0;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const T = (q, o) => {
    const x = q[0] * len, y = q[1] * len, z = q[2] * len;
    const y1 = y * cr - z * sr, z1 = y * sr + z * cr;
    const x2 = x * cp - z1 * sp, z2 = x * sp + z1 * cp;
    o[0] = P[0] + x2 * cy - y1 * sy; o[1] = P[1] + x2 * sy + y1 * cy; o[2] = P[2] + z2;
    return o;
  };
  const near = seat && Math.hypot(P[0], P[1], P[2] - ez) < 1.8 / SEA_TILE_M;
  const S = v.metreTiles > 0 ? v.metreTiles : 1 / SEA_TILE_M;
  const hd = ((v.ownHdg != null ? v.ownHdg : v.heading) || 0) * Math.PI / 180, sh = Math.sin(hd), ch = Math.cos(hd);
  const hr = v.hour == null ? 12 : v.hour;
  const dim = 1 - 0.5 * (hr < 5.5 || hr > 20 ? 1 : 0);
  const A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0];
  for (const f of fishMesh(id, shape)) {
    T(f.a, A); T(f.b, B); T(f.c, C);
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], wx = C[0] - A[0], wy = C[1] - A[1], wz = C[2] - A[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const nl = Math.hypot(nx, ny, nz);
    if (!(nl > 1e-14)) continue;
    nx /= nl; ny /= nl; nz /= nl;
    if (nx * (cam.ex || 0) + ny * (cam.ey || 0) + nz * (ez - A[2]) - nx * A[0] - ny * A[1] < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const d = Math.max(0, nx * KEY[0] + ny * KEY[1] + nz * KEY[2]);
    const lit = (d < 0.3 ? 0.66 : d < 0.7 ? 0.88 : 1.08) * dim;
    let r;
    if (near) {
      r = POOL.fishFP[fishFPK] || (POOL.fishFP[fishFPK] = triFP());
      fishFPK++;
      const Q = [A, B, C];
      for (let j = 0; j < 3; j++) {
        const q = Q[j];
        r.p[j][0] = q[0] + ox; r.p[j][1] = q[1] + oy; r.p[j][2] = q[2];
        r.mp[j][0] = (q[0] * ch + q[1] * sh) / S; r.mp[j][1] = (q[0] * sh - q[1] * ch) / S; r.mp[j][2] = (q[2] - ez) / S;
      }
      r.mv = now;
    } else {
      r = POOL.fish[fishK] || (POOL.fish[fishK] = tri());
      fishK++;
      r.p[0][0] = A[0] + ox; r.p[0][1] = A[1] + oy; r.p[0][2] = A[2];
      r.p[1][0] = B[0] + ox; r.p[1][1] = B[1] + oy; r.p[1][2] = B[2];
      r.p[2][0] = C[0] + ox; r.p[2][1] = C[1] + oy; r.p[2][2] = C[2];
    }
    r.rgb[0] = clamp(f.rgb[0] * lit, 0, 255) | 0; r.rgb[1] = clamp(f.rgb[1] * lit, 0, 255) | 0; r.rgb[2] = clamp(f.rgb[2] * lit, 0, 255) | 0;
    sink.push(r);
  }
}

// The catch, hanging off the line by its mouth.
function drawFish(ctx, cam, P, F) {
  const lenM = 0.12 + 0.24 * Math.cbrt(Math.max(0.05, F.kg || 1));
  const len = lenM / SEA_TILE_M;   // she's true size in both views, so the catch is too
  const f = cam.proj ? cam.proj(P[0], P[1], P[2]).f : 1;
  const w = clamp(len * 0.3 * (cam.FL || 600) / Math.max(0.15, f), 2, 40);
  const tail = [P[0], P[1], P[2] - len];
  emitWire(ctx, cam, P, tail, w, 'rgba(176,188,192,1)', 1, { pull: 0.02, tag: 'rodfish' });
  emitWire(ctx, cam, [P[0], P[1], P[2] - len * 0.15], [P[0], P[1], P[2] - len * 0.7], w * 0.45, 'rgba(70,82,88,1)', 0.8, { pull: 0.025, tag: 'rodfish' });
  emitWire(ctx, cam, tail, [tail[0], tail[1], tail[2] - len * 0.22], w * 1.3, 'rgba(120,132,138,1)', 1, { pull: 0.02, tag: 'rodfish' });
}

// Rings going out from where it went in, and a few drops thrown up and coming down.
function drawSplash(ctx, cam, P, age) {
  if (!(age >= 0) || age > 1.6) return;
  for (const [delay, k] of [[0, 1], [0.22, 0.7]]) {
    const a = age - delay;
    if (a <= 0) continue;
    const r = 0.012 + 0.11 * Math.sqrt(a), al = clamp(1 - a / 1.3, 0, 1) * k, n = 20;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
      emitWire(ctx, cam, [P[0] + Math.cos(a0) * r, P[1] + Math.sin(a0) * r, P[2] + 0.004], [P[0] + Math.cos(a1) * r, P[1] + Math.sin(a1) * r, P[2] + 0.004],
        1.6, 'rgba(236,244,246,1)', al * 0.8, { pull: PULL, tag: 'rodsplash' });
    }
  }
  if (age < 0.6) {
    for (let i = 0; i < 7; i++) {
      const th = i * 2.4, sp = 0.05 + 0.02 * (i % 3), up = 0.10 + 0.03 * (i % 2);
      const at = (t) => [P[0] + Math.cos(th) * sp * t, P[1] + Math.sin(th) * sp * t, P[2] + up * t - 0.45 * t * t];
      const q0 = at(age), q1 = at(Math.max(0, age - 0.05));
      if (q0[2] < P[2]) continue;
      emitWire(ctx, cam, q1, q0, 2, 'rgba(244,250,252,1)', clamp(1 - age / 0.6, 0, 1), { pull: PULL, tag: 'rodsplash' });
    }
  }
}

// ── the rod, in the chase view: graphite past a cork handle ─────────────────────────────────────
function drawRodStrokes(ctx, cam, pts, v) {
  const handle = Math.max(1, Math.round((pts.length - 1) * ((AN ? AN.HANDLE_FT : 1.25) / (AN ? AN.ROD_FT : 7))));
  for (let i = 1; i < pts.length; i++) {
    const cork = i <= handle;
    // Wider than the rod is at this scale, and lighter than graphite: drawn true it's lost on dark water.
    emitWire(ctx, cam, pts[i - 1], pts[i], cork ? 3 : i > pts.length - 4 ? 1.6 : 2.2, cork ? 'rgba(178,136,90,1)' : 'rgba(70,76,86,1)', 1, { pull: 0.004, tag: 'rod' });
  }
}

// ── the rod from the seat: a ribbon facing the eye, in the cabin pass ───────────────────────────
function pushRodFP(sink, rod, toLocal, toWorld, now, cam) {
  const ox = cam.ox || 0, oy = cam.oy || 0;
  const L = rod.map((p) => toLocal(p, [0, 0, 0]));
  const handle = Math.round((L.length - 1) * ((AN ? AN.HANDLE_FT : 1.25) / (AN ? AN.ROD_FT : 7)));
  let k = 0;
  const quad = (a, b, c, d, rgb) => {
    for (const T of [[a, b, c], [a, c, d]]) {
      const r = POOL.rod[k] || (POOL.rod[k] = triFP());
      k++;
      for (let j = 0; j < 3; j++) {
        const m = T[j], w = toWorld(null, m);
        r.mp[j][0] = m[0]; r.mp[j][1] = m[1]; r.mp[j][2] = m[2];
        r.p[j][0] = w[0] + ox; r.p[j][1] = w[1] + oy; r.p[j][2] = w[2];
      }
      r.rgb[0] = rgb[0]; r.rgb[1] = rgb[1]; r.rgb[2] = rgb[2]; r.mv = now;
      sink.push(r);
    }
  };
  for (let i = 1; i < L.length; i++) {
    const A = L[i - 1], B = L[i];
    const s0 = (i - 1) / (L.length - 1), s1 = i / (L.length - 1);
    const cork = i <= handle;
    const r0 = cork ? 0.013 : 0.0055 * (1 - s0) + 0.0016, r1 = cork ? 0.013 : 0.0055 * (1 - s1) + 0.0016;
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
    // across the segment and square to the eye, which is the origin of this frame
    let s = [d[1] * m[2] - d[2] * m[1], d[2] * m[0] - d[0] * m[2], d[0] * m[1] - d[1] * m[0]];
    const sl = Math.hypot(s[0], s[1], s[2]) || 1;
    s = [s[0] / sl, s[1] / sl, s[2] / sl];
    const P = (q, r, sg) => [q[0] + s[0] * r * sg, q[1] + s[1] * r * sg, q[2] + s[2] * r * sg];
    const col = cork ? [150, 112, 72] : [30, 33, 38];
    quad(P(A, r0, -1), P(A, r0, 1), P(B, r1, 1), P(B, r1, -1), col);
  }
  // The reel, under the rod a hand above the butt: a small drum and its foot.
  if (L.length > 3) {
    const A = L[1], B = L[2], d = norm([B[0] - A[0], B[1] - A[1], B[2] - A[2]]);
    const down = norm(cross(cross(d, [0, 0, 1]), d));
    const c = [A[0] - down[0] * 0.05, A[1] - down[1] * 0.05, A[2] - down[2] * 0.05];
    const side = norm(cross(d, down)), r = 0.028;
    const P = (u, w) => [c[0] + d[0] * u + side[0] * w - down[0] * 0, c[1] + d[1] * u + side[1] * w, c[2] + d[2] * u + side[2] * w];
    const D = (u, w, h) => { const q = P(u, w); return [q[0] - down[0] * h, q[1] - down[1] * h, q[2] - down[2] * h]; };
    quad(D(-r, -r, 0), D(r, -r, 0), D(r, -r, r * 1.6), D(-r, -r, r * 1.6), [128, 134, 140]);
    quad(D(-r, r, 0), D(r, r, 0), D(r, r, r * 1.6), D(-r, r, r * 1.6), [128, 134, 140]);
    quad(D(-r, -r, r * 1.6), D(r, -r, r * 1.6), D(r, r, r * 1.6), D(-r, r, r * 1.6), [96, 100, 106]);
  }
}
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// ── the body, as solids, cel-shaded and inked ─────────────────────────────────────────────────
//
// Only the chase view draws him: from the seat you see the rod and no body. He's cel-shaded to
// gl/cel-figure.js, the ballpark's players' look: each face's light rounded to CEL.bands steps, the
// cool shadow tone, the hard rim. Then the ink: every face again, each vertex pushed out along its
// skinned normal by a width held to CEL.inkPx on screen, and back along its own view ray. Moving a
// point along the ray doesn't move it on the screen, so the hull lies behind the body everywhere
// the body covers it and shows only past his edge, as the rink's clip-depth bias does on the GPU.
const BODY_WV = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], BODY_IN = [0, 0, 0], BODY_Q = [0, 0, 0];
function pushBody(sink, B, chase, toWorld, toLocal, cam, v, now, pool = POOL) {
  if (!chase) return;
  const ox = cam.ox || 0, oy = cam.oy || 0;
  const hr = v.hour == null ? 12 : v.hour;
  const night = hr < 5.5 || hr > 20 ? 1 : hr < 7 ? (7 - hr) / 1.5 : hr > 18.5 ? (hr - 18.5) / 1.5 : 0;
  const dim = 1 - 0.55 * clamp(night, 0, 1);
  const out = B.out, nout = B.nout, col = B.col;
  const ex = cam.ex || 0, ey = cam.ey || 0, ez = cam.EH || 0;
  const cel = !!CEL_TUNE.on;
  // How big a foot of him is on the screen, once, at his middle: the ink's width is held in pixels.
  let inkFt = 0, pushT = 0;
  // the house style's line when the comic look is on (gl/house-style.js), else the park's own
  const ink = inkOf({ ft: CEL.inkFt, px: CEL.inkPx, col: CEL.ink });
  // and its light: the comic look's two bands and painted shade, no rim (gl/house-style.js)
  const fl = figureLightOf({ bands: CEL.bands, shade: CEL.shade });
  if (cel && CEL_TUNE.ink && nout && cam.proj && cam.FL) {
    const m = B.n >> 1, P0 = toWorld([out[m * 3], out[m * 3 + 1], out[m * 3 + 2]]);
    const P1 = toWorld([out[m * 3] + 1, out[m * 3 + 1], out[m * 3 + 2]]);
    const tilesPerFt = Math.hypot(P1[0] - P0[0], P1[1] - P0[1], P1[2] - P0[2]);
    const f = cam.proj(P0[0], P0[1], P0[2]).f;
    const pxPerFt = tilesPerFt * cam.FL / Math.max(f, 0.06);
    const u = (cam.W || 900) / 900;
    if (pxPerFt > 1e-6) {
      inkFt = clamp(ink.ft, ink.px[0] * u / pxPerFt, ink.px[1] * u / pxPerFt);
      pushT = Math.max(inkFt * 4, 0.3) * tilesPerFt;
    }
  }
  // ⚠ SCRATCH POINTS, NOT AN ARRAY A VERTEX (2026-12-18): a rider seen from the street (somebody else's boat or bike) is
  // drawn every frame, and two arrays a vertex of him were 24 MB of garbage a second in the street's build worker.
  const Wv = BODY_WV, IN = BODY_IN, Q = BODY_Q;
  const inkRGB = ink.col.map((c) => Math.round(c * 255));
  let k = 0, ki = 0;
  for (let t = 0; t < B.tris; t++) {
    const v0 = t * 3;
    for (let j = 0; j < 3; j++) {
      const i = (v0 + j) * 3;
      IN[0] = out[i]; IN[1] = out[i + 1]; IN[2] = out[i + 2];
      toWorld(IN, null, Wv[j]);
    }
    // A folded bone (an open hand while it grips, a fist while it doesn't) is a point: skip it.
    const a = Wv[0], b = Wv[1], c = Wv[2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const nl = Math.hypot(nx, ny, nz);
    if (!(nl > 1e-12)) continue;
    nx /= nl; ny /= nl; nz /= nl;
    // Turned to face the eye: the winding isn't trusted to face out once the limbs are bent.
    const mx = (a[0] + b[0] + c[0]) / 3, my = (a[1] + b[1] + c[1]) / 3, mz = (a[2] + b[2] + c[2]) / 3;
    let vx = ex - mx, vy = ey - my, vz = ez - mz;
    const vl = Math.hypot(vx, vy, vz) || 1; vx /= vl; vy /= vl; vz /= vl;
    if (nx * vx + ny * vy + nz * vz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const d = Math.max(0, nx * KEY[0] + ny * KEY[1] + nz * KEY[2]);
    const r = pool.body[k] || (pool.body[k] = tri());
    k++;
    for (let j = 0; j < 3; j++) { r.p[j][0] = Wv[j][0] + ox; r.p[j][1] = Wv[j][1] + oy; r.p[j][2] = Wv[j][2]; }
    const ci = v0 * 3;
    if (cel) {
      const lit = celLightJS(d, fl.bands), rim = fl.comic ? 0 : celRimJS(1 - (nx * vx + ny * vy + nz * vz), lit);
      for (let ch = 0; ch < 3; ch++) {
        const base = (col[ci + ch] + col[ci + 3 + ch] + col[ci + 6 + ch]) / 3;
        r.rgb[ch] = clamp(celToneJS(base, ch, lit, rim, fl.shade) * dim, 0, 255) | 0;
      }
    } else {
      const sh = (0.58 + 0.42 * d + 0.06 * Math.abs(nz)) * dim;
      for (let ch = 0; ch < 3; ch++) r.rgb[ch] = clamp((col[ci + ch] + col[ci + 3 + ch] + col[ci + 6 + ch]) / 3 * sh, 0, 255) | 0;
    }
    sink.push(r);
    if (!inkFt) continue;
    const q = pool.ink[ki] || (pool.ink[ki] = tri());
    let ok = true;
    for (let j = 0; j < 3; j++) {
      const i = (v0 + j) * 3, n0 = nout[i], n1 = nout[i + 1], n2 = nout[i + 2];
      if (!(n0 || n1 || n2)) { ok = false; break; }   // a folded bone's vertex has no normal, and no ink
      IN[0] = out[i] + n0 * inkFt; IN[1] = out[i + 1] + n1 * inkFt; IN[2] = out[i + 2] + n2 * inkFt;
      toWorld(IN, null, Q);
      let rx = Q[0] - ex, ry = Q[1] - ey, rz = Q[2] - ez;
      const rl = Math.hypot(rx, ry, rz) || 1;
      q.p[j][0] = Q[0] + rx / rl * pushT + ox; q.p[j][1] = Q[1] + ry / rl * pushT + oy; q.p[j][2] = Q[2] + rz / rl * pushT;
    }
    if (!ok) continue;
    ki++;
    q.rgb[0] = inkRGB[0]; q.rgb[1] = inkRGB[1]; q.rgb[2] = inkRGB[2];
    sink.push(q);
  }
}

// ── SOMEBODY ELSE'S OPEN BOAT ────────────────────────────────────────────────────────────────────
// A contact afloat in an open hull (`open: 1` on her row, the Keel) has her driver in plain sight,
// so he's drawn as your own pilot is: the seated angler on her aft thwart, no rod. The windscreen
// hands each one's hull frame (`hulls`: { id, cls, SIZE, VS, hdg, pitch, bank, baseWz, ox, oy }),
// placed exactly as drawAircraftModel places her. He wears one of four looks off her id (anglerBody
// keeps a built body per look, so a look per boat would build one per boat). Each has its own sitting clip, started on a
// clock of its own so a pair of boats don't breathe in step, and its own record pool.
// A pilothouse hides whoever's at the wheel, so a covered boat never reaches here. A hull that
// carries `self` (your own hover bike) seats YOUR figure (angler.js anglerFigure) instead of a crew look.
const CREWS = new Map();   // contact id -> { anim, pool, seen }
// A bike's rider holds the bars, not the seated angler's rod: each wrist goes just behind its grip,
// the hand forward along it and the palm down. The grip is in the bike's mesh units (hover-bikes.js
// `grips`); the rig is in feet, x his left, y up from the sole with the saddle at SEAT_FT, z his front,
// which is toWorld above run backwards.
// Where the neck is cut from your own saddle, metres up the standing figure (freelook-view.js FP_BODY.cut).
const FP_HEAD_CUT = 1.5;
// ── RIDING A HOVER BIKE ─────────────────────────────────────────────────────────────────────────
// Astride the saddle, not sat on a thwart: hips square on the cushion and tipped forward, back bent
// over the tank, head up to see past the bars, knees out round the hull, the balls of the feet on the
// pegs and both fists closed on the grips with the elbows out and soft. The grips and pegs are the
// bike's own (hover-bikes.js `rider`), in mesh units; the rig is in feet, x his left, y up from the
// sole with the saddle top at SEAT_FT, z his front. It breathes, and the head turns a little into the
// bars' steer and holds itself nearer level than the bike when it leans.
export function bikeRidePose(G, A, now, R = {}) {
  const k = G.helm.mPerUnit / A.FT_M, top = G.thwartTop ? G.thwartTop(G.helm.f) : G.helm.z;
  const at = (q) => [Math.abs(q.g) * k, A.SEAT_FT + (q.h - top) * k, (q.f - G.helm.f) * k];
  const gr = at(G.grips), pg = at(G.pegs);
  const t = now / 1000, br = Math.sin(t * 1.7), steer = Math.max(-1, Math.min(1, R.steer || 0));
  // How far he has to reach decides how far he folds: a long reach takes the back down toward the tank.
  const reach = Math.max(0, Math.min(1, (gr[2] - 1.0) / 1.4));
  const P = {
    pelvis: [0, A.SEAT_FT + 0.36, -0.08], pitch: 10 + 10 * reach, twist: 0, roll: 0,
    spine: [10 + 8 * reach + 0.6 * br, steer * 3, 0], chest: [8 + 6 * reach + 0.8 * br, steer * 4, 0],
    neck: [-12 - 8 * reach, steer * 6, 0], head: [-10 - 6 * reach, steer * 10, 0],
  };
  for (const [S, sg] of [['L', 1], ['R', -1]]) {
    // the ball of the foot on the peg: the ankle a little up and back of it, the toe forward, down and out
    P['ank' + S] = [sg * (pg[0] + 0.05), pg[1] + 0.32, pg[2] - 0.34];
    P['toe' + S] = [sg * 0.22, -0.3, 0.93];
    P['knee' + S] = [sg * 0.42, 0.28, 0.86];
    P['plant' + S] = false;
    // the fist round the grip: the wrist just behind and above it, the hand along the grip's line
    P['wr' + S] = [sg * (gr[0] - 0.06), gr[1] + 0.06, gr[2] - 0.2];
    P['hand' + S] = [sg * 0.25, -0.28, 0.93];
    P['palm' + S] = [sg * -0.15, -0.98, 0.1];
    P['elb' + S] = [sg * 0.85, -0.42, -0.3];
    P['clear' + S] = 0;
  }
  return P;
}
export function onGrips(P, grips, G, A) {
  if (!grips) return P;
  const k = G.helm.mPerUnit / A.FT_M, top = G.thwartTop ? G.thwartTop(G.helm.f) : G.helm.z;
  const z = (grips.f - G.helm.f) * k, y = A.SEAT_FT + (grips.h - top) * k, x = Math.abs(grips.g) * k;
  const Q = { ...P };
  delete Q.bat;
  for (const [S, sg] of [['L', 1], ['R', -1]]) {
    Q['wr' + S] = [sg * (x - 0.05), y + 0.04, z - 0.16];
    Q['hand' + S] = [sg * 0.15, -0.2, 1];
    Q['palm' + S] = [0, -1, 0];
    Q['elb' + S] = [sg * 0.8, -0.5, -0.3];
    Q['clear' + S] = 0;
  }
  return Q;
}
// Returns true when it drew YOUR figure from your own saddle (`fp`), so the bike's mesh arms stand down.
export function drawBoatCrews(ctx, cam, v, now, sink, hulls) {
  if (!hulls || !hulls.length) { if (CREWS.size) CREWS.clear(); return false; }
  if (!AN) { loadAngler(); return false; }
  let drewOwn = false;
  for (const h of hulls) {
    let C = CREWS.get(h.id);
    if (!C) {
      let k = 0; for (const ch of String(h.id)) k = (k * 31 + ch.charCodeAt(0)) >>> 0;
      C = { anim: AN.newAnim(now - (k % 4000)), pool: { body: [], ink: [] }, look: { id: 'crew' + (k % 4) } };
      CREWS.set(h.id, C);
    }
    C.seen = now;
    const vv = { external: true, mapCenter: v.mapCenter || { x: 0, y: 0 }, mapOffset: v.mapOffset, cls: h.cls, hour: v.hour,
      rod: { typeId: h.cls, bearing: 0, anim: C.anim, look: C.look, pilot: true, geom: h.geom || null, self: h.self || null, fp: !!h.fp, steer: h.steer || 0 } };
    const env = { sink, hull: h, pool: C.pool, drewFigure: false };
    const mark = sink.length;
    drawRodRig(ctx, cam, vv, now, env);
    if (h.carry && sink.length > mark) h.carry(sink.splice(mark));   // whoever's on it goes with it between builds (windshield.js crewCarry)
    if (h.fp && env.drewFigure) drewOwn = true;
  }
  // A boat that's gone keeps nothing.
  for (const [id, C] of CREWS) if (C.seen !== now) CREWS.delete(id);
  return drewOwn;
}
