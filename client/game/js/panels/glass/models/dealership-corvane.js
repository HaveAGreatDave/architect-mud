// An arms maker's hover car showroom: one black plate that climbs out of the ground to a point over the corner
// (docs/proposals/corvane-dealership.md).
//
// Every arm takes drawTypeModelArm's arguments and its prologue locals, in this order:
//   (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis)
//
// TWO TILES, ONE BUILDING. `vtol_salon` is the facade's tile (the show floor, the door, the roof pad and the point)
// and `vtol_salon_wing` the tile beside it on the -x side (the low end, where the warplane hangs). Each runs this one
// arm, which works in the BLOCK's frame, the facade tile's own (client/shared/dealer-corvane.js), and draws what falls
// on its side of the join at x -0.5. `at` on the registry row is how far this tile's middle is from the facade's.
//
// ⚠ IN TILE UNITS, NEVER fh AND h, for the `car_park` arm's reason: the cars and the aeroplane are a real size.
// ⚠ THE ROOF PAD IS AT THE FACADE TILE'S CENTRE, ON THE ROOF, and nothing taller stands over it: the cockpit catches
//    a pad at `modelTopZAt` of the tile's middle (windshield.js drawRoofPadCatch). The point rises round it.
// ⚠ THE PLATE IS FLATS, LIT AS A MATERIAL (`mat`, emitFlat's `lit`), which is what gives a folded black plate its
//    edges: each facet takes the sun and the sky at its own angle. A flat has no mass, so what you collide with and
//    what throws the shadow are boxes stood inside the skin, some of them only in the shape (SHAPE_SINK).
// ⚠ NO FACE EXISTS BY NIGHT ONLY, and a flat is lit after dark only if its night colour says so (dealership.js).
// ⚠ NOTHING MOVES. The aeroplane is held still in its dive, and that's the whole of the show.
import {
  DETAIL_LIFT, FACE_EPS, SHAPE_SINK, SIGN_WORD, bakeSignText, clamp, draw3DBoxAt, emitFlat, emitPane, emitSurfaceText,
  emitWire, faceYaw, flatsDropped, helideck, markDoorway, massDropped, nearOrMesh, reserveSignBand, rgb,
} from '../../windshield.js';
import { displayCar, normalOf } from './dealership.js';
import { dealership, dealerEmblem, carOf, hungOf } from '../../../../../shared/dealer-display.js';
import { corvaneShell } from '../../../../../shared/dealer-corvane.js';

const JOIN = -0.5;
const GLASS_FILM = 0;
const CORE = 'ty_sdeck_black';
const mix = (a, b, k) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k);
const cl = (c) => c.map((v) => Math.round(clamp(v, 0, 255)));

// A polygon cut to one side of the join: `s` 1 keeps x over it, -1 under.
function cutAt(pts, s) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], ga = (a[0] - JOIN) * s, gb = (b[0] - JOIN) * s;
    if (ga >= 0) out.push(a);
    if ((ga > 0 && gb < 0) || (ga < 0 && gb > 0)) { const t = ga / (ga - gb); out.push([0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t)); }
  }
  return out;
}

function salon(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
  const dl = dealership(m.dealer), P = dl.plan, S = P.shell, off = m.at || 0, side = off ? -1 : 1;
  const dn = night ? clamp(+night, 0, 1) : 0, dusk = 1 - 0.55 * dn, yaw = faceYaw(E);
  const V = dl.style.line, Vcss = V.join(',');
  const { edgeAt, roofZ, roofA } = corvaneShell, { toe: TOE, tip: TIP, tb: TB, kf: KF, kb: KB, xk: XK, roof: ROOF, t: T } = S;
  const { x0, x1, yFront: yF, yBack: yB, floor: Z0, ceil: Z1 } = P;
  const XE = 0.44, YB = -0.425, HEAD = Z1 + 0.003;                  // the outer face on the side street, the back wall, the head of the glass
  const B3 = (x, y, z) => W3(x + off, y, z), FB = (x, y) => F(x + off, y);
  const owns = (x) => (side > 0 ? x >= JOIN : x < JOIN);

  // ── HELPERS ──
  // a box over block x0..x1, y0..y1, cut to this tile
  const box = (bx0, bx1, by0, by1, z0, z1, roof = true, s = 0, p = CORE) => {
    if (massDropped()) return;
    if (side > 0) bx0 = Math.max(bx0, JOIN); else bx1 = Math.min(bx1, JOIN);
    if (bx1 - bx0 < 1e-4 || z1 - z0 < 1e-4) return;
    const [wx, wy] = FB((bx0 + bx1) / 2, (by0 + by1) / 2);
    draw3DBoxAt(ctx, cam, wx, wy, (bx1 - bx0) / 2, z0, z1, p, seed + s, night, alpha, roof, yaw, (by1 - by0) / 2);
  };
  const O = W3(0, 0, 0);
  // a flat facing block direction `out`. `mat` makes it a lit surface of that family in `day`; without it, it holds
  // `day` by day and goes to `lit` after dark.
  const flat = (pts, out, day, lit, { a = 1, lift = 1, mat = null } = {}) => {
    if (SHAPE_SINK || flatsDropped()) return;
    const c = cutAt(pts, side);
    if (c.length < 3) return;
    const Dw = W3(out[0], out[1], out[2]), o = [Dw[0] - O[0], Dw[1] - O[1], Dw[2] - O[2]];
    let q = c.map((p) => B3(p[0], p[1], p[2]));
    const n = normalOf(q);
    if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) q = q.reverse();
    emitFlat(ctx, cam, q, rgb(cl(mat ? day : lit ? mix(day, lit, dn) : day.map((v) => v * dusk))), alpha * a,
      { lift: DETAIL_LIFT * lift, cullN: Math.abs(o[2]) < 0.8 ? [o[0], o[1]] : undefined, ...(mat ? { lit: mat, albedo: day } : {}) });
  };
  const OUTS = { f: [0, 1, 0], b: [0, -1, 0], w: [-1, 0, 0], e: [1, 0, 0] };
  const pane = (sd, d, u0, u1, z0, z1, day, lit, o) => {
    const Q = sd === 'f' || sd === 'b' ? (u, z) => [u, d, z] : (u, z) => [d, u, z];
    flat([Q(u0, z1), Q(u1, z1), Q(u1, z0), Q(u0, z0)], OUTS[sd], day, lit, o);
  };
  // a line of the maker's light: a thin strip of face (so it's in the mesh and the Lite bake) and a glowing wire on it
  const LINE = (a, b, w = 1.8, glow = 6) => {
    if (SHAPE_SINK) return;
    const c = cutAt([a, b, b], side);
    if (c.length < 2) return;
    const p = c[0], q = c.reduce((m2, v) => (Math.hypot(v[0] - p[0], v[1] - p[1], v[2] - p[2]) > Math.hypot(m2[0] - p[0], m2[1] - p[1], m2[2] - p[2]) ? v : m2), p);
    emitWire(ctx, cam, B3(...p), B3(...q), w, `rgba(${Vcss},${night ? 0.95 : 0.7})`, alpha, { pull: 0.02, glow: night ? glow : 0, glowCss: `rgb(${Vcss})` });
  };
  const pieces = (list) => {
    if (SHAPE_SINK || flatsDropped()) return;
    for (const g of list) {
      const n = g.n, s = g.glow ? 1 : 0.74 + 0.22 * n[2] + 0.14 * n[1] - 0.06 * n[0], day = g.c.map((v) => v * s), lit = g.lit ? g.lit.map((v) => v * (g.glow ? 1 : 0.5 + s * 0.5)) : null;
      for (let j = 1; j + 1 < g.p.length; j += 2) flat([g.p[0], g.p[j], g.p[j + 1], ...(g.p[j + 2] ? [g.p[j + 2]] : [])], n, day, lit, { lift: 1.2 });
    }
  };
  // the plate's own paints. Black, but each family gives the sky back differently.
  const SKIN = [21, 21, 25], UNDER = [15, 15, 18], WALL = [25, 25, 29], SEAM = [9, 9, 11];
  const VD = V.map((v) => v * 0.86), VN = dl.style.lit;

  // ── 1. THE MASS, all of it inside the skin ──
  box(TB[0] + 0.05, XE - 0.006, YB + 0.004, yF - 0.004, 0, Z0, false, 0);                             // the floor slab (its top is the halls' own floors; with a roof the kit would put a coping round it)
  box(XK + 0.006, XE - 0.004, YB + 0.004, yB - 0.004, Z0, ROOF - 0.002, false, 1);                     // the core behind the show floor
  box(XK + 0.006, XE - 0.004, yB - 0.004, yF, Z1 + 0.001, ROOF - 0.002, false, 2);                     // the roof slab
  box(x1 + 0.004, XE - 0.004, yB - 0.004, P.sideGlass, Z0, Z1 + 0.001, false, 3);                      // the side wall
  for (let i = 0; i < 5; i++) { const a = -1.16 + i * 0.186, b = a + 0.186, z = roofZ(a, YB) - 0.004; if (z > Z0 + 0.01) box(a, Math.min(b, XK), YB + 0.004, S.yBackWall - 0.004, Z0, z, false, 5 + i); }   // the back wall of the low end
  { const z = roofZ(-0.562, 0) - 0.004; box(-0.562, -0.556, 0, 0.012, z - 0.012, z, false, 11); }          // a rib inside the plate, so the low end's mesh is as tall as its shape (glmesh.mjs)
  box(0.436, 0.448, 0.424, 0.440, ROOF - 0.02, 0.560, false, 12);                                      // the spine of the point
  if (SHAPE_SINK) {
    // the plate as steps, and the blade round two sides of the pad
    for (let i = 0; i < 6; i++) { const a = -1.30 + i * 0.177, b = a + 0.177, z = roofZ(a + 0.03, 0) - 0.004; if (z > 0.02) box(a, Math.min(b, XK), YB + 0.004, 0.40, 0, z, true, 20 + i); }
    for (const [a, b, z] of [[0.02, 0.18, 0.47], [0.18, 0.32, 0.52], [0.32, 0.44, 0.556]]) box(a, b, 0.41, 0.45, ROOF - 0.01, z, true, 30);
    for (const [a, b, z] of [[0.18, 0.40, 0.54], [-0.10, 0.18, 0.48]]) box(0.436, 0.452, a, b, ROOF - 0.01, z, true, 31);
  }

  // ── 2. THE PLATE ──
  { const H0 = [XK, yF + 0.002, HEAD], H1 = [XE, yF + 0.002, HEAD], C1 = [0.468, 0.452, 0.478], SB = [XE, YB, HEAD], S1 = [0.452, YB, ROOF + 0.004];
    const up = [0, 0, 1], gloss = { mat: 'glass' }, sat = { mat: 'tile' }, face = { mat: 'metal' };   // (glass standing up is a curtain wall, with offices lit in it)
    // the two facets of the roof, and the fold between them
    flat([TOE, KF, TB], up, SKIN, null, gloss); flat([TB, KF, KB], up, SKIN, null, gloss);
    // under the edge, from the knife back to the glass
    const uA = (x) => roofA(x, yF) - T, fx = TOE[0] + 0.075;
    flat([TOE, KF, [XK, yF, uA(XK)], [fx, yF, Math.max(0.001, uA(fx))]], [0, 0.3, -1], UNDER, null, sat);
    // the riser from the plate to the deck
    flat([[XK, YB, KB[2]], [XK, yF, roofZ(XK, yF)], [XK, KF[1], ROOF], [XK, YB, ROOF]], [-1, 0, 0], UNDER, null, sat);
    // the front over the glass: a soffit going out, a face going up, and the blade
    flat([H0, H1, KF], [0, 0.3, -1], UNDER, null, sat);
    flat([H1, C1, KF], [0, 1, -0.4], SKIN, null, face);
    flat([KF, C1, TIP], [0, 1, 0.1], [27, 27, 32], null, face);
    // the same on the side street, falling away from the point
    flat([H1, SB, S1, C1], [1, 0, -0.4], UNDER, null, sat); flat([C1, S1, TIP], [1, 0, 0.1], SKIN, null, face);
    // the backs of the two blades, toward the pad, and the deck between
    const kd = ROOF / TIP[2], D0 = [TOE[0] + (TIP[0] - TOE[0]) * kd, TOE[1] + (TIP[1] - TOE[1]) * kd, ROOF], DC = [XE - 0.006, 0.395, ROOF];
    flat([D0, TIP, DC], [0, -1, 0.3], WALL, null, sat); flat([TIP, S1, [XE - 0.006, YB, ROOF], DC], [-1, 0, 0.3], WALL, null, sat);
    flat([[XK, YB, ROOF], [XE - 0.006, YB, ROOF], DC, D0, [XK, KF[1], ROOF]], up, [30, 31, 36], null, { mat: 'metal' });
    flat([KF, D0, [XK, KF[1], ROOF]], [0, 1, 0], SKIN, null, face);
    // THE LINE. One edge, lit end to end, from the ground to the point and back down the side street.
    const strip = (a, b, out) => flat([a, b, [b[0], b[1], b[2] - 0.0042], [a[0], a[1], a[2] - 0.0042]], out, VD, VN, { lift: 2 });
    const o = 0.0012, Af = [TOE[0] + 0.02, edgeAt(TOE[0] + 0.02)[1] + o, edgeAt(TOE[0] + 0.02)[2] + 0.001];
    strip(Af, [TIP[0], TIP[1] + o, TIP[2] + 0.001], [0, 1, 0]); strip([TIP[0] + o, TIP[1], TIP[2] + 0.001], [S1[0] + o, S1[1], S1[2]], [1, 0, 0]);
    LINE(Af, [TIP[0], TIP[1] + o, TIP[2]], 2, 8); LINE([TIP[0] + o, TIP[1], TIP[2]], [S1[0] + o, S1[1], S1[2]], 2, 8);
    // THE EMBLEM on the plate, black on black, ten metres across: it's read from the air, where the customers come from.
    if (!SHAPE_SINK) { const cx = -0.735, cy = 0.115, k = 0.235, z = (x, y) => roofA(x, y) + 0.0016;
      dealerEmblem(dl.maker.split(' ')[0]).forEach((g, i) => {
        if (g.tone === 'field' && i < 12) return;   // the quill lines are finer than the plate's own seams
        const e = 0.0004 * i / 16;
        flat(g.p.map(([u, v]) => { const x = cx + v * k, y = cy + u * k; return [x, y, z(x, y) + e]; }), up, g.tone === 'field' ? SKIN : [112, 112, 128], g.tone === 'field' ? null : [84, 74, 160], { lift: 1.5 });
      });
    }
  }

  // ── 3. THE BACK, on the lane: a blank black wall with one slot of light running up it at the plate's own slope ──
  { const y = YB - 0.004, r = roofZ, sl = (KB[2] - TB[2]) / (KB[0] - TB[0]), z = (x) => (x - TB[0]) * sl;
    flat([[TB[0], y, 0], [XK, y, 0], [XK, y, KB[2]]], OUTS.b, WALL, null, { mat: 'metal' });
    pane('b', y, XK, XE, 0, ROOF, WALL, null, { mat: 'metal' });
    void r;
    const za = (x) => z(x) - 0.055, xa = -1.02, xb = 0.20;
    flat([[xa, y - FACE_EPS, za(xa) - 0.004], [xb, y - FACE_EPS, za(xb) - 0.004], [xb, y - FACE_EPS, za(xb) + 0.004], [xa, y - FACE_EPS, za(xa) + 0.004]], OUTS.b, VD, VN, { lift: 1.6 });
    // the workshop's roller door and a staff door, let in flush
    pane('b', y - FACE_EPS, -0.150, 0.045, 0.004, 0.160, [38, 38, 44], null, { mat: 'metal', lift: 1.3 });
    if (!SHAPE_SINK && nearOrMesh()) for (let i = 1; i < 8; i++) pane('b', y - FACE_EPS * 2, -0.150, 0.045, 0.004 + i * 0.0195, 0.0052 + i * 0.0195, SEAM, null, { lift: 1.5 });
    pane('b', y - FACE_EPS, 0.130, 0.182, 0.004, 0.118, [38, 38, 44], null, { mat: 'metal', lift: 1.3 });
    pane('b', y - FACE_EPS, 0.194, 0.200, 0.070, 0.078, VD, VN, { lift: 1.5 });                        // its reader
  }

  // ── 4. THE SIDE STREET past the corner glass, with the trade on it in small letters ──
  if (!off) {
    pane('e', XE, YB, P.sideGlass, 0, HEAD, SKIN, null, { mat: 'metal' });
    pane('e', XE + FACE_EPS, YB, P.sideGlass, 0.0, 0.006, VD, VN, { lift: 1.4 });
    for (const y of [-0.235, -0.045]) pane('e', XE + FACE_EPS, y - 0.0008, y + 0.0008, 0.006, HEAD, SEAM, null, { lift: 1.3 });
  }
  const word = (sd, d, u0, u1, z0, z1, label, ink, font = 'condensed') => {
    if (SHAPE_SINK || !label) return;
    const tex = bakeSignText(label, ink, night ? 1 : 0, false, true, true, { font, fit: (u1 - u0) / (z1 - z0), sub: false });
    if (!tex) return;
    // left to right from outside: the front's viewer has +x on the right, the +x side's has -y
    const Q = sd === 'f' ? (u, z) => [...FB(u, d), z] : (u, z) => [...FB(d, u0 + u1 - u), z];
    const q = [[u0, z1], [u1, z1], [u1, z0], [u0, z0]].map(([u, z]) => cam.proj(...Q(u, z)));
    if (q.every((p) => p.f > 0.12)) emitSurfaceText(ctx, cam, q, tex, false, alpha, DETAIL_LIFT * 2, false, DETAIL_LIFT * 2.5);
  };
  if (!off) {
    const [ax, ay] = FB(XE, 0), [bx, by] = FB(XE + 1, 0);
    if (((cam.ex || 0) - ax) * (bx - ax) + ((cam.ey || 0) - ay) * (by - ay) > 0) word('e', XE + FACE_EPS * 3, -0.215, -0.065, 0.148, 0.178, SIGN_WORD[m.type] || '', '#c8c2ff');
  }

  // ── 5. THE HALLS BEHIND THE GLASS ──
  { const ink = [23, 23, 27], inkN = [26, 25, 33];
    if (!off) {
      flat([[x0, yB, Z1 - 0.001], [x1, yB, Z1 - 0.001], [x1, yF, Z1 - 0.001], [x0, yF, Z1 - 0.001]], [0, 0, -1], [18, 18, 21], [20, 19, 26]);
      flat([[x0, yB, Z0 + 0.0006], [x1, yB, Z0 + 0.0006], [x1, yF, Z0 + 0.0006], [x0, yF, Z0 + 0.0006]], [0, 0, 1], [40, 40, 46], [48, 46, 60]);
      pane('f', yB, x0, x1, Z0, Z1, ink, inkN);
      pane('w', x1, yB, P.sideGlass, Z0, Z1, ink, inkN);
    }
    pieces(dl.set());
    if (!off) for (const [where, t] of Object.entries(P.tables)) {
      displayCar(ctx, cam, B3, carOf(dl, where), t.at[0], t.at[1], Z0 + t.h + 0.0005, t.nose, 0, alpha, dn);
    }
    // (kept dark after dark: it's seen against the lit wall behind it, as a shape)
    for (const H of hungOf(dl)) displayCar(ctx, cam, B3, carOf(dl, H.bay), H.at[0], H.at[1], H.z, H.nose, H.pitch, alpha, dn * 0.3, true, H.roll, (x) => owns(x));
  }

  // ── 6. THE GLASS: frameless sheets, round the corner with no post in it ──
  { const DAY = [70, 76, 92], LIT = [120, 118, 150], yG = yF + FACE_EPS, xG = XE;
    const head = (x) => roofA(x, yF) - T;
    // ⚠ NO SHEET IN THE MESH. A see-through flat writes depth, so one tile's glass hides whatever the other tile draws
    //    after it: half the dive hall was a hole onto the sky. `GLASS_FILM` 1 lays the live film on instead (emitPane).
    const sheet = (pts) => { if (!GLASS_FILM || SHAPE_SINK || dn > 0.35) return; const c = cutAt(pts, side); if (c.length >= 3) emitPane(cam, c.map((p) => B3(p[0], p[1], p[2])), [92, 96, 122], 0.045 * alpha); };
    // the long triangle, cut at the mullions
    let fx = TOE[0]; while (head(fx) < Z0 + 0.004) fx += 0.004;
    const xs = [fx, ...S.frames.filter((x) => x > fx + 0.02), XK];
    for (let i = 0; i + 1 < xs.length; i++) { const a = xs[i], b = xs[i + 1]; sheet([[a, yG, Z0], [b, yG, Z0], [b, yG, head(b)], [a, yG, Math.max(Z0, head(a))]], OUTS.f); }
    if (!off) {
      const dA = P.doorX - P.doorHalf, dB = P.doorX + P.doorHalf, top = 0.142, plate = 0.030;
      sheet([[XK, yG, Z0], [dA, yG, Z0], [dA, yG, HEAD], [XK, yG, HEAD]], OUTS.f);
      sheet([[dA, yG, top + plate], [dB, yG, top + plate], [dB, yG, HEAD], [dA, yG, HEAD]], OUTS.f);
      sheet([[dB, yG, Z0], [xG, yG, Z0], [xG, yG, HEAD], [dB, yG, HEAD]], OUTS.f);
      sheet([[xG, yF, Z0], [xG, P.sideGlass, Z0], [xG, P.sideGlass, HEAD], [xG, yF, HEAD]], OUTS.e);
      // ── 7. THE DOOR: two leaves in the glass, and over them the one plate with the building's name on it ──
      markDoorway((x, y) => FB(x, y), P.doorX, yF, P.doorHalf, Z0, top, yF + 0.008);
      const yD = yF + FACE_EPS * 1.5;
      for (const [a, b] of [[dA, P.doorX - 0.0008], [P.doorX + 0.0008, dB]]) {
        pane('f', yD, a, b, Z0, top, DAY, LIT, { a: 0.10, lift: 1.3 });
        pane('f', yD + FACE_EPS, a, b, Z0, Z0 + 0.005, [16, 16, 19], [18, 18, 24], { lift: 1.5 });
      }
      for (const x of [dA, dB]) pane('f', yD + FACE_EPS, x - 0.0018, x + 0.0018, Z0, top, [16, 16, 19], [18, 18, 24], { lift: 1.5 });
      const px0 = 0.176, px1 = 0.430, yP = yF + 0.007;
      flat([[px0, yP, top], [px1, yP, top], [px1, yP, top + plate], [px0, yP, top + plate]], OUTS.f, [16, 16, 19], null, { mat: 'tile', lift: 1.4 });
      flat([[px0, yF, top], [px1, yF, top], [px1, yP, top], [px0, yP, top]], [0, 0, -1], VD, VN, { lift: 1.4 });
      flat([[px0, yF, top + plate], [px1, yF, top + plate], [px1, yP, top + plate], [px0, yP, top + plate]], [0, 0, 1], [20, 20, 24], null, { mat: 'tile', lift: 1.4 });
      const zc = top + plate / 2;
      reserveSignBand(0.127, zc, { floor: top, wallTop: top + plate, wall: 0.127 });
      if (frontVis) word('f', yP + FACE_EPS * 2, px0 + 0.012, px1 - 0.012, top + 0.004, top + plate - 0.004, sign || '', m.neon || '#dcd8ff');
    }
    // a black foot rail, floor to pavement, the whole front
    flat([[fx - 0.02, yG + FACE_EPS, 0], [xG, yG + FACE_EPS, 0], [xG, yG + FACE_EPS, Z0], [fx, yG + FACE_EPS, Z0]], OUTS.f, [16, 16, 19], null, { mat: 'tile', lift: 1.3 });
  }

  // ── 8. THE ROOF: the pad in the lee of the point, and the lift head over the showroom's shaft ──
  if (!off) {
    helideck(ctx, cam, dx, dy, ROOF + 0.001, 0.17, Vcss, '214,210,255', night, alpha, now, seed, yaw);
    const lx = P.liftX, ly = -0.290, hx = 0.062, hy = 0.066, top = ROOF + 0.138, yL = ly + hy;
    box(lx - hx + 0.002, lx + hx - 0.002, ly - hy + 0.002, yL - 0.002, ROOF - 0.002, ROOF + 0.110, true, 40);
    // its skin is the building again, small: a plate falling away from the doors
    const zb = ROOF + 0.114, q = { mat: 'glass' };
    flat([[lx - hx, yL, top], [lx + hx, yL, top], [lx + hx, ly - hy, zb], [lx - hx, ly - hy, zb]], [0, 0, 1], SKIN, null, q);
    for (const [s, sd] of [[-1, 'w'], [1, 'e']]) flat([[lx + s * hx, yL, ROOF], [lx + s * hx, ly - hy, ROOF], [lx + s * hx, ly - hy, zb], [lx + s * hx, yL, top]], OUTS[sd], WALL, null, { mat: 'tile' });
    pane('b', ly - hy, lx - hx, lx + hx, ROOF, zb, WALL, null, { mat: 'tile' }); pane('f', yL, lx - hx, lx + hx, ROOF, top, WALL, null, { mat: 'tile' });
    pane('f', yL + FACE_EPS, lx - 0.036, lx + 0.036, ROOF + 0.002, ROOF + 0.118, [46, 48, 58], [206, 202, 236], { lift: 1.3 });
    pane('f', yL + FACE_EPS * 2, lx - 0.0008, lx + 0.0008, ROOF + 0.002, ROOF + 0.118, SEAM, null, { lift: 1.5 });
    pane('f', yL + FACE_EPS * 2, lx - hx, lx + hx, top - 0.006, top - 0.002, VD, VN, { lift: 1.5 });
    // one line on the deck round the foot of the blades, so a pilot sees where it stops (laid, never a wire: a wire is
    // pulled at the eye and showed through the plate from the street)
    { const z = ROOF + 0.0015, A2 = [-0.16, 0.440], B2 = [XE - 0.012, 0.386], C2 = [XE - 0.012, YB + 0.012], w = 0.0022;
      flat([[A2[0], A2[1], z], [B2[0], B2[1], z], [B2[0], B2[1] - w * 2, z], [A2[0], A2[1] - w * 2, z]], [0, 0, 1], VD, VN, { lift: 1.6 });
      flat([[B2[0], B2[1], z], [C2[0], C2[1], z], [C2[0] - w * 2, C2[1], z], [B2[0] - w * 2, B2[1], z]], [0, 0, 1], VD, VN, { lift: 1.6 }); }
    pane('b', YB - 0.004 - FACE_EPS, XK, XE, ROOF - 0.0042, ROOF, VD, VN, { lift: 1.6 });
  }
}

export const CORVANE_ARMS = {
  vtol_salon(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
    salon(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis);
  },
};
