// ROOM · A LOCKED DOORWAY (docs/proposals/room-hololock.md). The door in a doorway whose lock the server
// sent (`room_view.locks`), and the reader on the wall beside it that the hololock is projected from.
//
// A building's doorway is a hole in the room's mesh (gl/room-mesh.js), and it stays one: the door is built
// here, apart, as two steel leaves that slide into the wall either side, so a lock giving costs no rebuild of
// the room. Each leaf is the shape `liftDoorBatch` slides (a lift's doors and the street's glass ones are the
// same), and the stage puts the batch on the renderer's lock layer (gl/room-renderer.js `setLocks`). A room whose decor
// says so (`decor.leaves`, panelDoorOf) has a hinged wooden door instead, which liftDoorBatch swings.
//
// Pure: vertices and points, no GL and no DOM. `at` and the panel corners are in the host frame (L.world).

import { roomKit } from './room-kit.js';
import { MAT, STRIDE } from './ballpark-mesh.js';
import { hallOf, annexWay, readerSpot, READER } from '../../../../shared/room-layout.js';

// gl/room-renderer.js draws a face with this code unlit: the strip down a leaf's edge and the reader's lens
const GLOW = 40;
const STEEL = '#343a44', STEEL_DARK = '#1c2026', PLATE = '#4a525e', HAZARD = '#e0a020';
// what the lock's own light says: shut to you, or not. A locked door that knows you is green too: it's
// unlocked as far as you're concerned.
export const LOCK_HUE = Object.freeze({ shut: '#ff2a4f', open: '#2ff3c0' });
export const lockHue = (k) => (!k.locked ? LOCK_HUE.open : LOCK_HUE.shut);
// a door with no lock on it has a plain pull where the light would be
const PULL = '#b9bec6';

// How far the hologram stands off the wall, metres. A keypad's face is on the wall itself.
const HOLO_OFF = 0.17, PAD_OFF = 0.012;

// The doorway's own frame: `along` the wall, `p` out of the room past the wall's inner face (negative is
// into the room), `y` up. A flat's front door on a corridor is in its hall's far wall (room-layout.js hallOf).
// The en-suite's doorway seen from inside it (room-layout.js annexWay) has its own frame: `p` runs back towards
// the flat from the en-suite's front wall, so "into the room" is into the en-suite.
function frameOf(L, o) {
  if (o.wall === 'annex' && L.annex) {
    const A = L.annex, uv = (a, p) => [a, A.v0 - p];
    const span = (a, b, p0, p1) => { const q = uv(a, p0), r = uv(b, p1); return [Math.min(q[0], r[0]), Math.max(q[0], r[0]), Math.min(q[1], r[1]), Math.max(q[1], r[1])]; };
    return { uv, span, lo: A.u0, hi: A.u1, local: (u, v) => [u, A.v0 - v], world: (a, p, y) => { const q = uv(a, p); return L.world(q[0], q[1], y); } };
  }
  const S = L.spec, hu = L.w / 2, hall = hallOf(S, o), DB = hall ? hall.v1 : L.d;
  const uv = (a, p) => (o.wall === 'front' ? [a, -p] : o.wall === 'back' ? [a, DB + p] : o.wall === 'left' ? [-hu - p, a] : [hu + p, a]);
  // [u0, u1, v0, v1] of a slab across [a, b] from depth p0 to p1
  const span = (a, b, p0, p1) => { const q = uv(a, p0), r = uv(b, p1); return [Math.min(q[0], r[0]), Math.max(q[0], r[0]), Math.min(q[1], r[1]), Math.max(q[1], r[1])]; };
  const lo = hall ? hall.a : o.wall === 'front' || o.wall === 'back' ? -hu : 0, hi = hall ? hall.b : o.wall === 'front' || o.wall === 'back' ? hu : L.d;
  // uv's inverse: a spot [u, v] in the room as [along, p]
  const local = (u, v) => (o.wall === 'front' ? [u, -v] : o.wall === 'back' ? [u, v - DB] : o.wall === 'left' ? [v, -hu - u] : [v, u - hu]);
  return { uv, span, lo, hi, local, world: (a, p, y) => { const q = uv(a, p); return L.world(q[0], q[1], y); } };
}

// Where along its wall a doorway's reader stands: on whichever side has the wall for it. The room's mesh
// reads this too (gl/room-decor.js), to put the unit's plaque over the reader.
// `busy`: whether anything tall stands within 0.7 m of the wall across [a0, a1] (L.placed), so a card isn't
// hung behind a wardrobe or a bar's end
function busyOn(L, F) {
  const tall = (L.placed || []).filter((p) => p.h > 1.2);
  return (a0, a1) => {
    const [u0, u1, v0, v1] = F.span(a0 - 0.05, a1 + 0.05, -0.7, 0);
    return tall.some((p) => {
      const q = Math.round((((p.turn || 0) % 180) + 180) % 180) === 90, hw = (q ? p.d : p.w) / 2, hd = (q ? p.w : p.d) / 2;
      return p.u - hw < u1 && p.u + hw > u0 && p.v - hd < v1 && p.v + hd > v0;
    });
  };
}
function readerOn(L, F, o) { return readerSpot(o, F.lo, F.hi, busyOn(L, F)); }
export const readerAlong = (L, o) => readerOn(L, frameOf(L, o), o).c;

// Where the reader and its card hang: { R, c }, R a frame like frameOf's and c the reader's place along it.
// ⚠ A FLAT'S HALL IS 1.5 m WIDE, so beside its door there's no room for the 0.45 m card, which straddled the
// hall's corner, half on each wall. There it goes on the hall's side wall, just short of the door.
function readerFrame(L, o, F) {
  const fits = (s) => (s > 0 ? o.b + READER.off + READER.half <= F.hi + 1e-6 : o.a - READER.off - READER.half >= F.lo - 1e-6);
  const hall = hallOf(L.spec, o);
  if (!hall || fits(1) || fits(-1)) { const { c, pad } = readerOn(L, F, o); return { R: F, c, pad }; }
  const right = hall.b - o.b >= o.a - hall.a;
  const uv = (a, p) => (right ? [hall.b + p, a] : [hall.a - p, a]);
  const span = (a, b, p0, p1) => { const q = uv(a, p0), r = uv(b, p1); return [Math.min(q[0], r[0]), Math.max(q[0], r[0]), Math.min(q[1], r[1]), Math.max(q[1], r[1])]; };
  const c = Math.max(hall.v0 + 0.3, hall.v1 - 0.42);
  return { R: { uv, span, lo: hall.v0, hi: hall.v1, world: (a, p, y) => { const q = uv(a, p); return L.world(q[0], q[1], y); } }, c };
}
// the top of the hologram's card off the floor, metres: a plaque goes over this
export const CARD_TOP = 1.68;

// A kit that bakes nothing: the door is steel, lit by the room's lamps in the shader.
const kitFor = (L) => roomKit(L, (lp, nl, col) => col, { glow: GLOW });
const take = (K) => K.solid.data.slice(0, K.solid.n * STRIDE);

// A HOTEL'S DOORS (`spec.decor.leaves`: { kind: 'panel', wood, metal, flush }). In place of the steel pair, one
// wooden leaf hung on the side away from the reader, so its lever is by the card. Four fielded panels a face, or
// none on a `flush` one; a lever and a kick plate in `metal` on both faces. It swings toward the private side,
// as a hotel's do: into a flat's hall from the landing, into the en-suite from the flat. Null for the steel pair.
const HEX = /^#[0-9a-f]{6}$/i;
export function panelDoorOf(spec) {
  const v = spec?.decor?.leaves;
  if (v?.kind !== 'panel') return null;
  return { wood: HEX.test(v.wood || '') ? v.wood : '#4a2c1c', metal: HEX.test(v.metal || '') ? v.metal : '#c9a24a', flush: !!v.flush };
}
// THE SECURE PAIR (`decor.leaves: { kind: 'vault' }`, every locked door in the room): the steel pair dressed up for a
// bank or the Cherry Pit, with three bolts that lock it as one piece. The street sees it from street_door kind
// 'vault' (glass/street-doors.js vaultPair); the Stage's spec doesn't carry street_door, so a room says both.
export const isVaultWay = (spec) => spec?.decor?.leaves?.kind === 'vault';
const GUN = '#262b33', GUN_LIT = '#3a414c', BRASS = '#c9a24a', BOLT = '#9aa2ac';
// where the bolts run, metres off the floor, and how far each draws back: its tip 4 cm short of the seam
const BOLT_Y = [0.42, 1.02, 1.62], BOLT_TIP = 0.13, BOLT_THROW = BOLT_TIP + 0.04;
// Two leaves and their bolts, for buildLocks: `leaves` gets each leaf and each bolt. A bolt rides the left leaf and
// carries `bolt`, how far it draws back; liftDoorBatch shoots it by the stage's `bolts` (1 shot, 0 drawn back).
function vaultLeaves(L, F, o, { DH, hue, k, way, leaves }) {
  const m = (o.a + o.b) / 2, half = (o.b - o.a) / 2;
  const dirOf = (side) => { const p0 = F.world(m, 0, 0), p1 = F.world(m + side, 0, 0); return [p1[0] - p0[0], p1[2] - p0[2]]; };
  const mid = F.world(m, 0, 0);
  for (const side of [-1, 1]) {
    const K = kitFor(L), a0 = side < 0 ? o.a - 0.01 : m + 0.003, a1 = side < 0 ? m - 0.003 : o.b + 0.01;
    const box = (b0, b1, p0, p1, y0, y1, hex, kk = 1, surf = MAT.MATTE) => K.box(...F.span(b0, b1, p0, p1), y0, y1, hex, kk, null, surf);
    // the slab, matte for the reason the plain pair's is; a brass border proud of it and a gunmetal field
    box(a0, a1, 0.05, 0.1, 0.004, DH, GUN);
    box(a0, a1, 0.04, 0.05, DH - 0.07, DH, BRASS, 1.05, MAT.SATIN);
    box(a0, a1, 0.04, 0.05, 0.004, 0.12, BRASS, 1.05, MAT.SATIN);
    const out = side < 0 ? a0 : a1, edge = side < 0 ? a1 : a0;
    box(Math.min(out, out - side * 0.06), Math.max(out, out - side * 0.06), 0.04, 0.05, 0.12, DH - 0.07, BRASS, 1.05, MAT.SATIN);
    // two raised panels between the bolt rows, each in a brass bead
    const p0 = Math.min(a0, a1) + 0.12, p1 = Math.max(a0, a1) - 0.12;
    for (const [y0, y1] of [[0.55, 0.9], [1.14, 1.5]]) {
      box(p0, p1, 0.036, 0.05, y0, y1, BRASS, 1, MAT.SATIN);
      box(p0 + 0.025, p1 - 0.025, 0.03, 0.05, y0 + 0.025, y1 - 0.025, GUN_LIT);
    }
    // the meeting edge: a dark seam, and the lock's light down a brass stile beside it
    box(edge - 0.004, edge + 0.004, 0.03, 0.05, 0.004, DH, STEEL_DARK, 1, MAT.METAL);
    const st0 = side < 0 ? edge - 0.07 : edge + 0.01, st1 = st0 + 0.06;
    box(st0, st1, 0.036, 0.05, 0.12, DH - 0.07, BRASS, 1.1, MAT.SATIN);
    if (k.lock === false) box(st0 + 0.015, st1 - 0.015, 0.02, 0.036, 0.95, 1.25, PULL, 1, MAT.METAL);
    else box(st0 + 0.018, st1 - 0.018, 0.03, 0.036, 0.3, DH - 0.3, hue, 1.6, MAT.EMISSIVE);
    // the right leaf's keepers: a brass collar at each bolt's height, by the meeting edge
    if (side > 0) for (const y of BOLT_Y) box(edge + 0.02, edge + 0.16, 0.012, 0.036, y - 0.05, y + 0.05, BRASS, 1.1, MAT.METAL);
    leaves.push({ rest: take(K), out: null, dir: dirOf(side), slide: half - 0.02, at: [mid[0], mid[2]], way, to: k.to });
  }
  // the bolts, shot: each from its guide on the left leaf across the seam into its keeper
  const B = kitFor(L);
  const bb = (b0, b1, p0, p1, y0, y1, hex, kk = 1) => B.box(...F.span(b0, b1, p0, p1), y0, y1, hex, kk, null, MAT.METAL);
  for (const y of BOLT_Y) {
    bb(m - half * 0.5, m + BOLT_TIP, 0.016, 0.034, y - 0.022, y + 0.022, BOLT, 1.15);
    bb(m - half * 0.5, m - half * 0.46, 0.008, 0.034, y - 0.045, y + 0.045, BRASS, 1.15);   // the throw knob
  }
  leaves.push({ rest: take(B), out: null, dir: dirOf(-1), slide: half - 0.02, at: [mid[0], mid[2]], way, to: k.to, bolt: BOLT_THROW });
  // the guides the bolts run in, fixed to the left leaf
  const G = kitFor(L);
  for (const y of BOLT_Y) for (const u of [m - half * 0.36, m - 0.1]) G.box(...F.span(u, u + 0.06, 0.01, 0.036), y - 0.035, y + 0.035, BRASS, 1.05, null, MAT.METAL);
  leaves.push({ rest: take(G), out: null, dir: dirOf(-1), slide: half - 0.02, at: [mid[0], mid[2]], way, to: k.to });
}

// how far a hinged leaf opens, radians
const SWING = 1.52;
function panelLeaf(L, F, o, { DH, look, hingeAt, inward, way, to }) {
  const K = kitFor(L), { wood, metal, flush } = look;
  // the leaf in the wall's thickness, p from P0 (the room's face) to P1, hinged at `hingeAt` (o.a or o.b)
  const P0 = 0.035, P1 = 0.08, a0 = o.a + 0.004, a1 = o.b - 0.004, side = hingeAt === o.a ? 1 : -1;
  const box = (b0, b1, p0, p1, y0, y1, hex, kk = 1, surf = MAT.SATIN) => K.box(...F.span(b0, b1, p0, p1), y0, y1, hex, kk, null, surf);
  box(a0, a1, P0, P1, 0.008, DH - 0.005, wood, 0.92);
  // both faces alike: a moulded frame round each panel and its field proud of the leaf
  for (const [f0, dir] of [[P0, -1], [P1, 1]]) {
    const at = (d0, d1) => (dir < 0 ? [f0 - d1, f0 - d0] : [f0 + d0, f0 + d1]);
    if (!flush) {
      const m = (a0 + a1) / 2, top = DH - 0.18, mid = Math.min(1.12, top * 0.48);
      for (const [b0, b1] of [[a0 + 0.09, m - 0.035], [m + 0.035, a1 - 0.09]]) for (const [y0, y1] of [[0.32, mid - 0.06], [mid + 0.06, top]]) {
        box(b0, b1, ...at(0, 0.01), y0, y1, wood, 0.82);
        box(b0 + 0.035, b1 - 0.035, ...at(0, 0.016), y0 + 0.035, y1 - 0.035, wood, 1.02);
      }
    }
    // the kick plate, and the lever: a rose on the face, a stem off it and the handle turned back toward the hinge
    box(a0 + 0.04, a1 - 0.04, ...at(0, 0.004), 0.03, 0.24, metal, 1.05, MAT.METAL);
    const free = side > 0 ? a1 : a0, ku = free - side * 0.075;
    box(ku - 0.028, ku + 0.028, ...at(0, 0.012), 0.96, 1.07, metal, 1.08, MAT.METAL);
    box(ku - 0.009, ku + 0.009, ...at(0.012, 0.05), 1.005, 1.025, metal, 1.08, MAT.METAL);
    const l0 = side > 0 ? ku - 0.13 : ku - 0.009, l1 = side > 0 ? ku + 0.009 : ku + 0.13;
    box(l0, l1, ...at(0.045, 0.062), 1.0, 1.03, metal, 1.12, MAT.METAL);
  }
  // hung on its edge at the face it opens from, turning whichever way carries its free edge to the swing side
  const pH = inward ? P0 : P1, hp = F.world(hingeAt, pH, 0), fp = F.world((a0 + a1) / 2, pH, 0), c = F.world((a0 + a1) / 2, 0, 0), n = F.world((a0 + a1) / 2, inward ? -1 : 1, 0);
  const nx = n[0] - c[0], nz = n[2] - c[2], ex = fp[0] - hp[0], ez = fp[2] - hp[2];
  const reach = (t) => (ex * Math.cos(t) - ez * Math.sin(t)) * nx + (ex * Math.sin(t) + ez * Math.cos(t)) * nz;
  return { rest: take(K), out: null, dir: [0, 0], slide: 0, at: [c[0], c[2]], way, to, hinge: [hp[0], hp[2]], turn: reach(SWING) > reach(-SWING) ? SWING : -SWING };
}

/**
 * The doors and readers for a room's locks. `locks` is the server's list; each needs a doorway in `ways`
 * (room-layout.js doorwaysOf) with the same `to`.
 * Returns { leaves, fixed, panels }: `leaves` for liftDoorBatch, each with `way` (its lock's index);
 * `fixed` the vertices that don't move; `panels[i]` where lock i's hologram hangs.
 */
// THE PROMPT'S RING ROUND A DOORWAY (panels/oneworld-prompt.js, gl/interiors.js drawOutlines 'ring'): opening `o` of
// layout `L` traced up one jamb, across the head and down the other, a hair proud of the wall and its architrave on this
// room's side. A zero-width loop: each edge's inner vertices carry no normal and its outer ones the way out of the
// doorway in the wall's plane, so the ink shader widens it to the line's own pixel width, the furniture's. One batch in
// the room's frame.
// ⚠ A STREET DOOR'S RING STANDS PROUD OF ITS FRAME. A front doorway (`kind: 'front'`, gl/room-mesh.js) is dressed out
// from the wall: lacquer jambs, a bronze surround, an automatic pair's operator box 16 cm deep over the opening. A ring
// on the wall ran behind all of them and showed only in pieces, so on a front it's laid just in front of the deepest: the operator box's on an automatic pair, the jambs' on any other.
export function doorRing(L, o) {
  const F = frameOf(L, o), DH = Math.min(2.05, L.h - 0.3), P = o.kind !== 'front' ? -0.035 : o.slide && o.door !== 'single' ? -0.175 : -0.07;
  const pt = (a, y) => F.world(a, P, y);
  const sub = (p, q) => { const x = p[0] - q[0], y = p[1] - q[1], z = p[2] - q[2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const outA = sub(pt(o.a - 1, 0), pt(o.a, 0)), outB = sub(pt(o.b + 1, 0), pt(o.b, 0)), up = [0, 1, 0];
  const diag = (n) => { const x = n[0] + up[0], y = n[1] + up[1], z = n[2] + up[2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const Z = [0, 0, 0], data = [];
  const v = (p, n) => data.push(p[0], p[1], p[2], n[0], n[1], n[2], 0, 0, 1, 1, 1, 0);
  // a strip from p to q pushed out along n, and a corner's wedge at c between n0 and n1
  const strip = (p, q, n) => { v(p, Z); v(q, Z); v(q, n); v(p, Z); v(q, n); v(p, n); };
  const wedge = (c, n0, n1) => { const d = diag(n0); v(c, Z); v(c, n0); v(c, d); v(c, Z); v(c, d); v(c, n1); };
  const a0 = pt(o.a, 0), a1 = pt(o.a, DH), b1 = pt(o.b, DH), b0 = pt(o.b, 0);
  strip(a0, a1, outA); strip(a1, b1, up); strip(b1, b0, outB);
  wedge(a1, outA, up); wedge(b1, outB, up);
  return { data: new Float32Array(data), n: data.length / STRIDE };
}

export function buildLocks(L, ways, locks) {
  const DH = Math.min(2.05, L.h - 0.3); // the doorway's height in room-mesh.js; the two must agree
  const leaves = [], panels = [], fixedK = kitFor(L), look = panelDoorOf(L.spec);
  locks.forEach((k, way) => {
    const o = k.annex ? annexWay(L.spec, k.inside, k.to) : ways.find((x) => x.to === k.to && !x.annex);
    if (!o) { panels.push(null); return; }
    const F = frameOf(L, o), m = (o.a + o.b) / 2, half = (o.b - o.a) / 2, hue = lockHue(k);
    const { R, c: c0, pad } = readerFrame(L, o, F);
    // CLEAR OF THE ROOM'S DRESSING. On a panelled wall (`decor.walls.y1`, the dado's rail) the reader and its card go
    // up onto the plain wall over the rail, not across the panels; and beside a glass street door (`glass`) they stand a
    // little further out, clear of its broad jamb (the Embassy's bronze, the glass hololock's steel stile)
    const rail = +L.spec?.decor?.walls?.y1 || 0, ry = pad || rail > 1.4 ? 0 : Math.max(0, rail + 0.12 - 1.08);   // a rail up near the ceiling isn't a dado: the reader stays at hand height
    const c = k.glass && R === F && !pad ? c0 + (c0 > m ? 0.12 : -0.12) : c0;
    // a hand-opened glass pair (`glass`, room-stage.js): the street door draws its own leaves, so this is the reader alone
    if (k.glass) { /* no leaves */ } else if (isVaultWay(L.spec)) vaultLeaves(L, F, o, { DH, hue, k, way, leaves });
    else if (look) {
      // hinged on the end of the doorway further from the reader, and an architrave round it on this side
      // An en-suite's door is the same doorway seen from both sides, and each side puts its reader on its own
      // right, so a hinge picked by this side's reader changed ends as you walked through. Pick it from the
      // outside's reader on both sides: annexWay keeps a and b the same either way.
      const ho = k.annex && k.inside ? annexWay(L.spec, false, k.to) : o, HF = ho === o ? F : frameOf(L, ho), HR = ho === o ? { R, c } : readerFrame(L, ho, HF);
      const rd = HR.R.world(HR.c, 0, 0), dist = (a) => { const q = HF.world(a, 0, 0); return Math.hypot(q[0] - rd[0], q[2] - rd[2]); };
      const inward = !!hallOf(L.spec, o) || (!!k.annex && !!k.inside);
      leaves.push(panelLeaf(L, F, o, { DH, look, hingeAt: dist(o.a) > dist(o.b) ? o.a : o.b, inward, way, to: k.to }));
      const cas = (b0, b1, y0, y1) => fixedK.box(...F.span(b0, b1, -0.022, 0), y0, y1, look.wood, 0.85, null, MAT.SATIN);
      cas(o.a - 0.08, o.a, 0, DH + 0.08); cas(o.b, o.b + 0.08, 0, DH + 0.08); cas(o.a - 0.08, o.b + 0.08, DH, DH + 0.08);
    } else for (const side of [-1, 1]) {
      const K = kitFor(L), a0 = side < 0 ? o.a - 0.01 : m + 0.003, a1 = side < 0 ? m - 0.003 : o.b + 0.01;
      const box = (b0, b1, p0, p1, y0, y1, hex, kk = 1, surf = MAT.METAL) => K.box(...F.span(b0, b1, p0, p1), y0, y1, hex, kk, null, surf);
      // the slab, inside the wall's thickness; a raised plate on the room's side and a kick plate under it
      // ⚠ MATTE, NOT METAL. A metal leaf is a big flat mirror for the lamps' highlight, which showed as a round
      // spot sliding across the door as you walked up to it.
      box(a0, a1, 0.05, 0.095, 0.004, DH, STEEL, 1, MAT.MATTE);
      box(a0 + 0.07, a1 - 0.07, 0.036, 0.05, 0.36, DH - 0.14, PLATE, 1, MAT.MATTE);
      box(a0 + 0.03, a1 - 0.03, 0.04, 0.05, 0.03, 0.26, STEEL_DARK, 1, MAT.MATTE);
      // a hazard band at hand height, cut by the plate's edges so it reads as painted on
      box(a0 + 0.07, a1 - 0.07, 0.032, 0.036, 1.0, 1.1, HAZARD, 1, MAT.SATIN);
      // the meeting edge: a dark seam, and the lock's light down it
      const edge = side < 0 ? a1 : a0, in0 = side < 0 ? edge - 0.05 : edge + 0.02, in1 = in0 + 0.03;
      box(edge - 0.004, edge + 0.004, 0.03, 0.05, 0.004, DH, STEEL_DARK);
      if (k.lock === false) box(in0, in1, 0.02, 0.036, 0.95, 1.25, PULL);
      else box(in0, in1, 0.028, 0.036, 0.5, DH - 0.3, hue, 1.6, MAT.EMISSIVE);
      const p0 = F.world(m, 0, 0), p1 = F.world(m + side, 0, 0), mid = F.world(m, 0, 0);
      leaves.push({ rest: take(K), out: null, dir: [p1[0] - p0[0], p1[2] - p0[2]], slide: half - 0.02, at: [mid[0], mid[2]], way, to: k.to });
    }
    // the reader, on whichever side of the doorway has the wall for it
    const fb = (b0, b1, p0, p1, y0, y1, hex, kk = 1, surf = MAT.METAL) => fixedK.box(...R.span(b0, b1, p0, p1), y0, y1, hex, kk, null, surf);
    // a keypad where there's no wall for the card: a steel housing whose face is the page (room-lock.js keypad)
    if (pad) {
      fb(c - 0.08, c + 0.08, -0.01, 0, 1.08, 1.5, STEEL_DARK, 1, MAT.MATTE);
      fb(c - 0.085, c + 0.085, -0.03, -0.01, 1.47, 1.5, STEEL);
      fb(c - 0.02, c + 0.02, -0.032, -0.03, 1.48, 1.49, k.lock === false ? '#37d6ff' : hue, 1.7, MAT.EMISSIVE);
    } else {
    fb(c - 0.075, c + 0.075, -0.035, 0, 1.14 + ry, 1.5 + ry, STEEL_DARK);
    fb(c - 0.06, c + 0.06, -0.042, -0.035, 1.2 + ry, 1.44 + ry, PLATE);
    fb(c - 0.035, c + 0.035, -0.047, -0.042, 1.3 + ry, 1.37 + ry, k.lock === false ? '#37d6ff' : hue, 1.7, MAT.EMISSIVE);
    // the two emitters the hologram hangs between
    fb(c - 0.085, c + 0.085, -0.075, -0.03, 1.5 + ry, 1.525 + ry, STEEL);
    fb(c - 0.085, c + 0.085, -0.075, -0.03, 1.115 + ry, 1.14 + ry, STEEL);
    }
    // [top left, top right, bottom right, bottom left] of a panel `w` wide and `h` tall, its middle at
    // (along, y), `off` into the room
    const quad = (Q, along, y, w, h, off) => [Q.world(along - w / 2, -off, y + h / 2), Q.world(along + w / 2, -off, y + h / 2), Q.world(along + w / 2, -off, y - h / 2), Q.world(along - w / 2, -off, y - h / 2)];
    // on a hall's side wall, across the hall is only 1.5 m
    const stand = R.uv(c, R === F ? -0.9 : -0.6), door = F.uv(m, -0.2);
    panels.push({
      to: k.to,
      // the reader's card, and the wider board the bypass is played on, hung in front of the door itself
      card: pad ? quad(R, c, 1.27, 0.15, 0.36, PAD_OFF) : quad(R, c, 1.38 + ry, 0.45, 0.6, HOLO_OFF),
      pad: !!pad,
      board: quad(F, m, 1.42, Math.min(1.1, (o.b - o.a) + 0.24), 0.66, 0.3),
      at: stand,          // where you'd stand to use it, [u, v]
      door,               // just inside the doorway, [u, v]
      span: [o.a, o.b],   // the doorway along its wall, and `local` puts a spot [u, v] in its frame as [along, p]
      local: F.local,
      mid: pad ? R.world(c, -PAD_OFF, 1.27) : R.world(c, -HOLO_OFF, 1.38 + ry),
      // the way the card faces: off the wall, into the room. It's read from that side only.
      face: (() => { const a = R.world(c, 0, 0), b = R.world(c, -1, 0); return [b[0] - a[0], b[2] - a[2]]; })(),
    });
  });
  for (const l of leaves) l.out = new Float32Array(l.rest.length);
  return { leaves, fixed: take(fixedK), panels };
}
