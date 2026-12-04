// THE STARTER-GEAR POD'S LID (the Broadcast; plugins/prologue openGearCabinet): the pearl pod beside the old television
// (gl/room-decor.js 'gearpod') keeps its lid shut until the attendant points at it, then lifts it on its back hinge on
// a cyan glow, a hazard-orange kit bag stencilled STARTER GEAR in the cradle,
// seen through the lid's window before it opens. Once the bag's been torn the cradle is empty.
//
// freelook-view.js calls `gearPodTick(r, now)` every frame a room is walked in GLASS; it hangs the lid and the bag on
// the room as 'podExtra' (glass/interiors-near.js draws it with the room's other extras). Picture only: the server
// says when it opens (`gear_cabinet`), and the bag is torn by the typed `use` / `gearbag`.
import { facing, GEARPOD } from '../../../shared/room-layout.js';
import { messageSeenAt } from '../../../shared/self-look.js';

const OPEN_MS = 1400, OPEN_DEG = 108;
let mesh = null;
let pod = { open: false, empty: false, t: 0, now: true };   // shut by default: the server opens it

export function gearCabinet(msg) {
  pod = { open: !!msg.open, empty: !!msg.empty, t: performance.now(), now: !!msg.now };
}

export function gearPodTick(r, now) {
  const p = r?.L?.placed?.find((q) => q.form === 'gearpod');
  if (!p) { if (r) r.podExtra = null; return; }
  if (!mesh) { mesh = import('./gl/ballpark-mesh.js').then((m) => { mesh = m; }).catch(() => { mesh = null; }); return; }
  if (mesh instanceof Promise) return;
  const f = pod.now ? 1 : Math.min(1, (now - pod.t) / OPEN_MS);
  // a soft overshoot, so it settles open rather than stopping dead
  const e = 1 - (1 - f) ** 3 + Math.sin(f * Math.PI) * 0.06;
  const ang = pod.open ? Math.max(0, e) * OPEN_DEG : 0;
  const cut = carveAt(r);
  const key = `${ang.toFixed(1)}|${pod.empty}`;
  if (!cut && r.podExtra && r.podExtra.key === key) return;
  const [fu, fv] = facing(p.turn || 0), su = -fv, sv = fu;
  const W = (x, y, z) => r.L.world(p.u + su * x + fu * z, p.v + sv * x + fv * z, y);
  podLamp(r, W, ang);
  const b = mesh.createBatch(cut ? 4096 : 1024);
  drawPod(b, W, ang, !pod.empty);
  if (cut) drawCarve(b, r, W, cut, now);
  r.podExtra = { batch: b, ver: (r.podExtra?.ver || 0) + 1, key: cut ? null : key };
}

// the pod's own light on what it presents: a cyan-white lamp over the cradle, in front of the lifted lid, coming up
// as the lid opens (a glimmer through the window while it's shut). It rides on the room's lamps (lampsNow), so the
// bag, the cradle and the floor round it take it as they take any lamp in the room.
function podLamp(r, W, ang) {
  const room = r.room || r;
  if (!room.lampsNow) return;
  if (!room.lampsNow.__pod) {
    const base = room.lampsNow;
    room.lampsNow = Object.assign(() => { const l = base(); return room.podLamp ? [...l, room.podLamp] : l; }, { __pod: true });
  }
  const { stand: S, h } = GEARPOD, y1 = S + h;
  const k = pod.empty ? 0.15 : 0.25 + 0.9 * Math.min(1, ang / OPEN_DEG);
  room.podLamp = { p: W(0, y1 + 0.32, 0.18), annex: false, k, tint: [0.75, 1.15, 1.45] };
}

function drawPod(b, W, ang, bag) {
  const { quad, lin, MAT } = mesh;
  const { stand: S, w, d, h } = GEARPOD, y1 = S + h, hw = w / 2, hd = d / 2;
  const seam = lin('#5f8f99'), pearl = lin('#e9eef2'), chrome = lin('#d3d9e0'), cyan = lin('#3fe2ff'), canvas = lin('#8a7a56'), ink = lin('#1c1a16');
  // a box from local corners, its points run through `T` first (the lid's hinge); normals from the face itself
  const cross = (a, c, o) => { const u = [a[0] - o[0], a[1] - o[1], a[2] - o[2]], v = [c[0] - o[0], c[1] - o[1], c[2] - o[2]]; const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; return n.map((k) => k / l); };
  const boxT = (x0, x1, ya, yb, z0, z1, col, mat, T = (q) => q) => {
    const c = (x, y, z) => W(...T([x, y, z]));
    const fs = [[[x0, ya, z1], [x1, ya, z1], [x1, yb, z1], [x0, yb, z1]], [[x1, ya, z0], [x0, ya, z0], [x0, yb, z0], [x1, yb, z0]],
      [[x1, ya, z1], [x1, ya, z0], [x1, yb, z0], [x1, yb, z1]], [[x0, ya, z0], [x0, ya, z1], [x0, yb, z1], [x0, yb, z0]],
      [[x0, yb, z1], [x1, yb, z1], [x1, yb, z0], [x0, yb, z0]], [[x0, ya, z0], [x1, ya, z0], [x1, ya, z1], [x0, ya, z1]]];
    for (const f of fs) { const q = f.map((k) => c(...k)); quad(b, q[0], q[1], q[2], q[3], cross(q[1], q[3], q[0]), col, mat); }
  };
  // the underlight: a cyan strip round the underside of the pod's body, and a pool of it on the floor under the
  // stand, brightest in the middle and fading out in three rings
  if (false && S > 0.02) {   // off (2026-12-04): too bright; the pod is moulded plastic now
    const ys = S - 0.012;
    for (const [p, q, r2, t2] of [[-hw + 0.02, hw - 0.02, -hd + 0.02, -hd + 0.03], [-hw + 0.02, hw - 0.02, hd - 0.03, hd - 0.02], [-hw + 0.02, -hw + 0.03, -hd + 0.03, hd - 0.03], [hw - 0.03, hw - 0.02, -hd + 0.03, hd - 0.03]])
      boxT(p, q, ys, ys + 0.008, r2, t2, cyan, MAT.EMISSIVE);
    const rings = [[1.25, '#0a3a44'], [1.0, '#13697a'], [0.7, '#22a9c4']];
    rings.forEach(([k, c], i) => { const y = 0.004 + i * 0.002; boxT(-hw * k, hw * k, y, y + 0.001, -hd * k, hd * k, lin(c), MAT.EMISSIVE); });
  }
  // the pack: a stuffed hazard-orange kit bag in the cradle, seen through the lid's window before it opens. Black
  // end caps and a black strap round its middle with chrome buckles, a carry handle, a chevron band down its front,
  // a lit cyan stencil plate (STARTER GEAR) and the cradle's glow under it
  if (bag) {
    const orange = lin('#ff7a1a'), black = lin('#15161a'), yellow = lin('#ffd21f');
    const x0 = -hw + 0.05, x1 = hw - 0.05, z0 = -hd + 0.06, z1 = hd - 0.06, ya = S + 0.035, yb = y1 + 0.04;
    boxT(x0 + 0.03, x1 - 0.03, ya, yb, z0, z1, orange, MAT.GLOSS);
    for (const [p, q] of [[x0, x0 + 0.03], [x1 - 0.03, x1]]) boxT(p, q, ya + 0.005, yb - 0.008, z0 + 0.008, z1 - 0.008, black, MAT.LEATHER);
    boxT(-0.025, 0.025, ya, yb + 0.004, z0 - 0.004, z1 + 0.004, black, MAT.LEATHER);
    for (const sz of [z1 + 0.004, z0 - 0.012]) boxT(-0.035, 0.035, ya + 0.05, ya + 0.09, sz, sz + 0.008, chrome, MAT.METAL);
    boxT(-0.09, -0.07, yb, yb + 0.03, -0.02, 0.02, black, MAT.LEATHER);
    boxT(0.07, 0.09, yb, yb + 0.03, -0.02, 0.02, black, MAT.LEATHER);
    boxT(-0.09, 0.09, yb + 0.03, yb + 0.045, -0.02, 0.02, black, MAT.LEATHER);
    for (let i = 0; i < 4; i++) { const cx = x0 + 0.05 + i * 0.03; boxT(cx, cx + 0.015, ya + 0.02, yb - 0.02, z1, z1 + 0.003, i % 2 ? black : yellow, MAT.MATTE); }
    boxT(0.04, x1 - 0.05, ya + 0.04, ya + 0.1, z1, z1 + 0.004, ink, MAT.MATTE);
    boxT(0.05, x1 - 0.06, ya + 0.06, ya + 0.08, z1 + 0.004, z1 + 0.006, cyan, MAT.EMISSIVE);
    boxT(0.05, x1 - 0.06, yb - 0.002, yb + 0.002, -0.06, 0.06, cyan, MAT.EMISSIVE);
    boxT(-hw + 0.04, hw - 0.04, S + 0.034, S + 0.04, -hd + 0.04, hd - 0.04, cyan, MAT.EMISSIVE);
  }
  // the lid: a pearl frame hinged along the back of the cradle's top round an open window (so the pack shows while
  // it's shut), a cyan seam round its rim and round the window, and a chrome grip
  const a = -ang * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a), hy = y1, hz = -hd;
  const T = ([x, y, z]) => { const dy = y - hy, dz = z - hz; return [x, hy + dy * cs - dz * sn, hz + dy * sn + dz * cs]; };
  const fw = 0.07, yl = y1 + 0.05;
  boxT(-hw, hw, y1, yl, -hd, -hd + fw, pearl, MAT.MATTE, T);
  boxT(-hw, hw, y1, yl, hd - fw, hd, pearl, MAT.MATTE, T);
  boxT(-hw, -hw + fw, y1, yl, -hd + fw, hd - fw, pearl, MAT.MATTE, T);
  boxT(hw - fw, hw, y1, yl, -hd + fw, hd - fw, pearl, MAT.MATTE, T);
  for (const [p, q, r2, t2] of [[-hw + fw, hw - fw, -hd + fw - 0.006, -hd + fw], [-hw + fw, hw - fw, hd - fw, hd - fw + 0.006], [-hw + fw - 0.006, -hw + fw, -hd + fw, hd - fw], [hw - fw, hw - fw + 0.006, -hd + fw, hd - fw]])
    boxT(p, q, yl - 0.004, yl + 0.002, r2, t2, seam, MAT.MATTE, T);
  boxT(-hw - 0.002, hw + 0.002, y1 + 0.002, y1 + 0.008, -hd - 0.002, hd + 0.002, seam, MAT.MATTE, T);
  boxT(-0.08, 0.08, y1 + 0.01, y1 + 0.03, hd, hd + 0.018, chrome, MAT.METAL, T);
}

// ── the door cut out ─────────────────────────────────────────────────────────
// Once the bag's out (the room's `door_until` message), a beam leaves the open pod and cuts the way north out of the
// wall: up one jamb, across the lintel, down the other, over `spec.door_carve` ms, the cut white-hot where it's fresh
// and cooling to orange behind. When it's round, room-interiors.js doorOpen lets the door open (its own sparks), and
// the cut fades. The doorway's size is gl/room-void.js's opening (CUT_HW, CUT_H).
const CUT_HW = 1.2 * 0.84 + 0.06, CUT_H = 2.38, FADE_MS = 1400;
function carveAt(r) {
  const S = r?.L?.spec, ms = S?.door_carve;
  if (!ms || !S.door_until) return null;
  const t0 = messageSeenAt(S.door_until);
  if (t0 == null) return null;
  const age = Date.now() - t0;
  if (age < 0 || age > ms + FADE_MS) return null;
  return { f: Math.min(1, age / ms), fade: age > ms ? 1 - (age - ms) / FADE_MS : 1 };
}
// the doorway in the room's own (u, v): where the north exit opens (gl/room-mesh.js voidRoom.north) and its run along
// the wall, a hair in off the wall
function doorFrame(L) {
  const S = L.spec, W = S.w || 4, D = S.d || 4, hu = W / 2;
  const nx = (S.openings || []).find((q) => q.dir === 'north' && q.wall && Number.isFinite(q.a) && Number.isFinite(q.b));
  const m = nx ? (nx.a + nx.b) / 2 : 0, wall = nx ? nx.wall : 'back';
  if (wall === 'front') return { c: [m, 0.03], t: [1, 0] };
  if (wall === 'left') return { c: [-hu + 0.03, m], t: [0, 1] };
  if (wall === 'right') return { c: [hu - 0.03, m], t: [0, 1] };
  return { c: [m, D - 0.03], t: [1, 0] };
}
const hex = (r, g, b) => '#' + [r, g, b].map((k) => Math.max(0, Math.min(255, Math.round(k))).toString(16).padStart(2, '0')).join('');
function drawCarve(b, r, W, cut, now) {
  const { rod, lin, MAT } = mesh, E = MAT.EMISSIVE, L = r.L;
  const { c, t } = doorFrame(L), y0 = 0.02;
  // the cut's path: a point `s` (0..1) along jamb, lintel, jamb
  const legs = [CUT_H, 2 * CUT_HW, CUT_H], tot = legs[0] + legs[1] + legs[2];
  const at = (s) => {
    let d = s * tot, x, y;
    if (d <= legs[0]) { x = -CUT_HW; y = d; }
    else if ((d -= legs[0]) <= legs[1]) { x = -CUT_HW + d; y = CUT_H; }
    else { d -= legs[1]; x = CUT_HW; y = CUT_H - d; }
    return L.world(c[0] + t[0] * x, c[1] + t[1] * x, y0 + y);
  };
  // the cut so far, in short runs, hot at the head, cooling to a dull orange, all of it dimming once it's round
  const N = 72;
  for (let i = 0; i < N; i++) {
    const s0 = i / N, s1 = Math.min(cut.f, (i + 1) / N);
    if (s1 <= s0) break;
    const heat = Math.round(Math.max(0, 1 - (cut.f - s1) * 3.5) * cut.fade * 24) / 24, glow = 0.55 * cut.fade + 0.45 * heat;
    const col = lin(hex(255 * glow, (90 + 165 * heat) * glow, (30 + 225 * heat * heat) * glow));
    rod(b, at(s0), at(s1), 0.012 + 0.008 * heat, col, E);
  }
  if (cut.f >= 1) return;
  // the beam: from just over the pod's glowing cradle to the head of the cut, a white-cyan core in a wider cyan sheath
  const src = W(0, GEARPOD.stand + GEARPOD.h + 0.14, 0), hit = at(cut.f);
  const flick = 0.85 + 0.15 * Math.sin(now / 23) * Math.sin(now / 71);
  rod(b, src, hit, 0.007 * flick, lin('#eaffff'), E);
  rod(b, src, hit, 0.02 * flick, lin('#1aa6c8'), E);
  rod(b, [src[0], src[1] - 0.03, src[2]], [src[0], src[1] + 0.03, src[2]], 0.04, lin('#bff6ff'), E);   // the emitter's flare
  // sparks thrown off where it bites, falling
  const sp = lin('#ffd27a');
  for (let k = 0; k < 7; k++) {
    const a = (now / 37 + k * 2.4) % (Math.PI * 2), up = (now / 530 + k * 0.17) % 1, len = 0.06 + 0.14 * up;
    rod(b, hit, [hit[0] + Math.cos(a) * len, hit[1] - 0.04 - up * 0.12, hit[2] + Math.sin(a) * len], 0.004, sp, E);
  }
}
