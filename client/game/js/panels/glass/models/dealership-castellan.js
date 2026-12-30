// A coachbuilder's hover car showroom: a stone carriage house with arches on two streets and a keep on the corner
// (docs/proposals/carriage-house.md).
//
// Every arm takes drawTypeModelArm's arguments and its prologue locals, in this order:
//   (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis)
//
// ⚠ IN TILE UNITS, NEVER fh AND h, for the `car_park` arm's reason: the cars are a real size, and the hall is laid out
//    from the plan the rooms use (client/shared/dealer-castellan.js).
// ⚠ THE ROOF PAD IS AT THE TILE'S CENTRE, ON THE ROOF, and nothing taller stands over it: the cockpit catches a pad at
//    `modelTopZAt` of the tile's middle (windshield.js drawRoofPadCatch). The keep is on the corner, clear of it.
// ⚠ THE HALL'S STREET WALLS ARE THIN, from 0.40 out: near the building the walked room is drawn 0.02 of a tile in
//    front of the plan's own front line and its wall is 0.016 thick. The arches' reveals run on back to the joinery
//    (`back`): stopped at the wall, they left a gap of 60 cm round every window that you saw the hall through.
// ⚠ THE DOOR'S SURROUND STANDS LEVEL WITH THE LEAVES (DOOR_Y), not out in front of them. The leaves and the room behind
//    them are drawn pulled toward the eye (glass/street-doors.js), so from an angle they'd paint over a jamb in front.
// ⚠ NO FACE EXISTS BY NIGHT ONLY, and a flat is lit after dark only if its night colour says so (dealership.js).
// ⚠ NOTHING MOVES, as on any small building.
import {
  DETAIL_LIFT, FACE_EPS, SHAPE_SINK, SIGN_WORD, bakeSignText, clamp, draw3DBoxAt, emitFlat, emitSurfaceTextAt, emitWire,
  faceYaw, flatsDropped, glowPool, helideck, markDoorway, massDropped, nearOrMesh, reserveSignBand, rgb,
} from '../../windshield.js';
import { displayCar, normalOf } from './dealership.js';
import { dealership, dealerEmblem, carOf } from '../../../../../shared/dealer-display.js';
import { archSpandrel, archBand } from '../../../../../shared/dealer-castellan.js';

const STONE = 'ty_palais_stone', TRIM = 'ty_marble_col';
const D = { XW: -0.44, XE: 0.44, YF: 0.412, YB: -0.44, ROOF: 0.415, WALL: 0.310, TOP: 0.715, PAD_R: 0.17,
  LIFT: [0.300, -0.264], LIFT_HX: 0.060, LIFT_HY: 0.064, YARD: { c: -0.322, h: 0.078, spring: 0.150 }, DOOR_Y: 0.3835 };
const FIELD_C = [178, 152, 114], TRIM_C = [206, 200, 186], GREEN = [24, 62, 44], GREEN_N = [30, 78, 56], BRASS = [198, 158, 84], GILT_N = [246, 204, 122];
const mix = (a, b, k) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k);
const cl = (c) => c.map((v) => Math.round(clamp(v, 0, 255)));

export const CASTELLAN_ARMS = {
  vtol_coachhouse(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
    const dl = dealership(m.dealer), P = dl.plan, { XW, XE, YF, YB, ROOF, WALL, TOP } = D;
    const { x0, x1, yFront: yG, yBack: yC, floor: Z0, ceil: Z1 } = P, [kx, ky] = P.keep.at, kr = P.keep.r;
    const dn = night ? clamp(+night, 0, 1) : 0, dusk = 1 - 0.55 * dn, yaw = faceYaw(E), GLOW = dl.style.line, tcss = GLOW.join(',');
    // a box over x0..x1, y0..y1
    const box = (a, b, c, d, z0, z1, p, roof = true, s = 0) => {
      if (massDropped() || b - a < 1e-4 || d - c < 1e-4) return;
      const [x, y] = F((a + b) / 2, (c + d) / 2);
      draw3DBoxAt(ctx, cam, x, y, (b - a) / 2, z0, z1, p, seed + s, night, alpha, roof, yaw, (d - c) / 2);
    };
    const O = W3(0, 0, 0);
    // a flat facing local `out`. `mat` makes it a lit surface of that family; without it, it goes from `day` to `lit`.
    const flat = (pts, out, day, lit, { lift = 1, mat = null } = {}) => {
      if (SHAPE_SINK || flatsDropped()) return;
      const Dw = W3(out[0], out[1], out[2]), o = [Dw[0] - O[0], Dw[1] - O[1], Dw[2] - O[2]];
      let q = pts.map((p) => W3(p[0], p[1], p[2]));
      const n = normalOf(q);
      if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) q = q.reverse();
      emitFlat(ctx, cam, q, rgb(cl(mat ? day.map((v) => v * dusk) : lit ? mix(day, lit, dn) : day.map((v) => v * dusk))), alpha,
        { lift: DETAIL_LIFT * lift, cullN: Math.abs(o[2]) < 0.8 ? [o[0], o[1]] : undefined, ...(mat ? { lit: mat, albedo: day } : {}) });
    };
    // a drawing on a wall, in (u, z): 'f' the front at y = d, 'w' the side street at x = d, 'b' and 'e' the other two
    const OUTS = { f: [0, 1, 0], b: [0, -1, 0], w: [-1, 0, 0], e: [1, 0, 0] };
    const on = (sd, d, pts, day, lit, o) => flat(pts.map(([u, z]) => (sd === 'f' || sd === 'b' ? [u, d, z] : [d, u, z])), OUTS[sd], day, lit, o);
    const pane = (sd, d, a, b, z0, z1, day, lit, o) => on(sd, d, [[a, z1], [b, z1], [b, z0], [a, z0]], day, lit, o);
    const out = (sd, d, k) => d + (sd === 'f' || sd === 'e' ? 1 : -1) * FACE_EPS * k;
    const word = (sd, d, a, b, z0, z1, label, ink, font = 'deco') => {
      if (SHAPE_SINK || !label) return;
      const [ax, ay] = sd === 'f' ? F(0, d) : F(d, 0), [bx, by] = sd === 'f' ? F(0, d + 1) : F(d - 1, 0);
      if (((cam.ex || 0) - ax) * (bx - ax) + ((cam.ey || 0) - ay) * (by - ay) <= 0) return;   // the eye's behind it
      const tex = bakeSignText(label, ink, night ? 1 : 0, false, true, true, { font, fit: (b - a) / (z1 - z0), sub: false });
      if (!tex) return;
      const Q = sd === 'f' ? (u, z) => [...F(u, d), z] : (u, z) => [...F(d, u), z];
      const q = [[a, z1], [b, z1], [b, z0], [a, z0]].map(([u, z]) => Q(u, z));
      emitSurfaceTextAt(ctx, cam, q, tex, alpha, DETAIL_LIFT * 2, DETAIL_LIFT * 2.5);
    };
    const LINE = (a, b, w = 1.4, glow = 5) => {
      if (!SHAPE_SINK && night) emitWire(ctx, cam, W3(...a), W3(...b), w, 'rgba(255,214,148,0.9)', alpha, { pull: 0.02, glow, glowCss: 'rgb(255,200,120)' });
    };
    const near = !SHAPE_SINK && nearOrMesh();

    // ── 1. THE MASS ──
    box(XW, XE, YB, YF, 0, Z0, TRIM, false, 0);                                      // the floor slab
    box(XW, XE, YB, yC - 0.005, Z0, Z1 + 0.002, STONE, false, 1);                    // the workshop and the lift shaft behind the hall
    box(x1 + 0.005, XE, yC - 0.005, YF - 0.010, Z0, Z1 + 0.002, STONE, false, 2);    // the party wall
    box(XW + 0.03, XE, YB, YF - 0.010, Z1 + 0.002, ROOF, STONE, true, 3);            // the roof slab
    // The two street walls: piers between the arches up to each arch's own spring, and solid wall over them. The corners
    // round each curve are flats (section 2).
    const wall = (sd, u0, u1, list) => {
      const put = (a, b, z0, z1, s) => (sd === 'f' ? box(a, b, YF - 0.010, YF, z0, z1, STONE, false, s) : box(XW, XW + 0.030, a, b, z0, z1, STONE, false, s));
      const A = list.slice().sort((p, q) => p.c - q.c), w = sd === 'f' ? 0.0155 : 0.0120;
      let u = u0;
      A.forEach((a, i) => { put(u, a.c - a.h - w, Z0, WALL, 50 + i); put(a.c - a.h - w, a.c - a.h, Z0, a.spring, 60 + i); put(a.c + a.h, a.c + a.h + w, Z0, a.spring, 70 + i); u = a.c + a.h + w; });
      put(u, u1, Z0, WALL, 58); put(u0, u1, WALL, ROOF, 59);
      if (SHAPE_SINK) return;
      for (const a of A) {
        const d = sd === 'f' ? YF : XW, back = sd === 'f' ? yG : x0, day = FIELD_C;
        for (const q of archSpandrel(a, WALL, a.h + w)) on(sd, d, q, day, null, { mat: 'stone' });
        // the ring of stones over it, the keystone standing up out of it, and the deep reveal
        archBand(a, a.h, a.h + 0.0125, 13).forEach((q, k) => on(sd, out(sd, d, 1), q, k % 2 ? TRIM_C : TRIM_C.map((v) => v * 0.94), null, { mat: 'stone', lift: 1.2 }));
        const t = (u2, dd, z) => (sd === 'f' ? [u2, dd, z] : [dd, u2, z]);
        on(sd, out(sd, d, 3), [[a.c - 0.0065, a.crown - 0.004], [a.c + 0.0065, a.crown - 0.004], [a.c + 0.0100, WALL + 0.004], [a.c - 0.0100, WALL + 0.004]], TRIM_C, null, { mat: 'stone', lift: 1.5 });
        for (const s of [-1, 1]) flat([t(a.c + s * a.h, d, Z0), t(a.c + s * a.h, back, Z0), t(a.c + s * a.h, back, a.spring), t(a.c + s * a.h, d, a.spring)], sd === 'f' ? [-s, 0, 0] : [0, -s, 0], TRIM_C.map((v) => v * 0.86), null, { mat: 'stone' });
        for (let i = 0; i < 12; i++) { const p = (k) => { const g = k / 12 * Math.PI; return [a.c + Math.cos(g) * a.h, a.spring + Math.sin(g) * a.h]; }, g = (i + 0.5) / 12 * Math.PI, A0 = p(i), A1 = p(i + 1);
          flat([t(A0[0], d, A0[1]), t(A0[0], back, A0[1]), t(A1[0], back, A1[1]), t(A1[0], d, A1[1])], sd === 'f' ? [-Math.cos(g), 0, -Math.sin(g)] : [0, -Math.cos(g), -Math.sin(g)], TRIM_C.map((v) => v * 0.80), null, { mat: 'stone' }); }
        // imposts, where the ring lands on the piers
        for (const s of [-1, 1]) { const b0 = a.c + s * (a.h - 0.001), b1 = a.c + s * (a.h + w); pane(sd, out(sd, d, 2), Math.min(b0, b1), Math.max(b0, b1), a.spring - 0.007, a.spring, TRIM_C, null, { mat: 'stone', lift: 1.4 }); }
      }
    };
    wall('f', kx + kr, XE, P.arches.f); wall('w', yC, ky - kr, P.arches.w);
    box(XW, XW + 0.03, YB, yC, Z1 + 0.002, ROOF, STONE, false, 57);
    // plinth, cornice and parapet, in the paler stone
    for (const [sd, list, u0, u1] of [['f', P.arches.f, kx + kr, XE], ['w', P.arches.w, YB, ky - kr]]) {
      let u = u0; const lay = (a, b) => (sd === 'f' ? box(a, b, YF, YF + 0.006, 0, 0.034, TRIM, true, 80) : box(XW - 0.006, XW, a, b, 0, 0.034, TRIM, true, 81));
      const skip = [...list.map((a) => [a.c - a.h, a.c + a.h]), ...(sd === 'w' ? [[D.YARD.c - D.YARD.h, D.YARD.c + D.YARD.h]] : [])].sort((p, q) => p[0] - q[0]);
      for (const [a, b] of skip) { lay(u, a); u = b; } lay(u, u1);
    }
    box(kx + kr, XE + 0.006, YF - 0.004, YF + 0.016, ROOF - 0.012, ROOF + 0.004, TRIM, true, 82); box(XW - 0.016, XW + 0.004, YB - 0.006, ky - kr, ROOF - 0.012, ROOF + 0.004, TRIM, true, 83);
    box(kx + kr, XE, YF - 0.012, YF, ROOF, ROOF + 0.050, STONE, false, 84); box(XW, XW + 0.012, YB, ky - kr, ROOF, ROOF + 0.050, STONE, false, 85);
    box(kx + kr, XE + 0.003, YF - 0.016, YF + 0.004, ROOF + 0.050, ROOF + 0.057, TRIM, true, 86); box(XW - 0.004, XW + 0.016, YB, ky - kr, ROOF + 0.050, ROOF + 0.057, TRIM, true, 87);
    box(XE - 0.012, XE, YB, YF - 0.012, ROOF, ROOF + 0.036, STONE, true, 88); box(XW + 0.012, XE - 0.012, YB, YB + 0.012, ROOF, ROOF + 0.036, STONE, true, 89);

    // ── 2. THE KEEP. Two thin walls at the foot, because the hall's corner is behind them, and solid from the roof up.
    { const a = kx - kr, b = kx + kr, c = ky - kr, d = ky + kr, zt = TOP;
      box(a, b, YF - 0.010, d, 0, ROOF, STONE, false, 90); box(a, XW + 0.030, c, YF - 0.010, 0, ROOF, STONE, false, 91);
      box(a, b, c, d, ROOF, zt, STONE, false, 92);
      box(a - 0.007, b + 0.007, d, d + 0.007, 0, 0.044, TRIM, true, 93); box(a - 0.007, a, c, d, 0, 0.044, TRIM, true, 94);
      box(a - 0.005, b + 0.005, c - 0.005, d + 0.005, ROOF + 0.028, ROOF + 0.040, TRIM, true, 95);          // the string course, at the parapet's line
      box(a - 0.013, b + 0.013, c - 0.013, d + 0.013, zt, zt + 0.024, TRIM, true, 96);                      // the band the battlements stand on
      const G = kr + 0.013, n = 5, mw = 0.0165, zz = zt + 0.024, step = (2 * G - 2 * mw) / (n - 1);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (i && j && i < n - 1 && j < n - 1) continue;
        const x = kx - G + mw + i * step, y = ky - G + mw + j * step;
        box(x - mw, x + mw, y - mw, y + mw, zz, zz + 0.040, STONE, true, 100 + i * n + j);
      }
      if (near) for (const [sd, dd, u] of [['f', d + 0.013, kx], ['w', a - 0.013, ky], ['b', c - 0.013, kx], ['e', b + 0.013, ky]]) {
        // corbels under the band
        for (let i = 0; i < 7; i++) { const x = u - 0.099 + i * 0.033; pane(sd, dd - (sd === 'f' || sd === 'e' ? 1 : -1) * 0.0075, x - 0.0065, x + 0.0065, zt - 0.017, zt, TRIM_C.map((v) => v * 0.9), null, { mat: 'stone', lift: 1.2 }); }
      }
      // a warm light under the band, on every side
      for (const [sd, dd, u] of [['f', d, kx], ['w', a, ky], ['b', c, kx], ['e', b, ky]]) pane(sd, out(sd, dd, 2), u - kr, u + kr, zt - 0.0230, zt - 0.0195, BRASS, [255, 214, 148], { lift: 1.6 });
      for (const [p, q] of [[[a, d], [b, d]], [[a, c], [a, d]], [[b, c], [b, d]]]) LINE([...p, zt - 0.021], [...q, zt - 0.021]);
      // on the two street faces: the shield in brass, the maker's name under it, and an arrow slit at the foot
      const art = dealerEmblem(dl.maker.split(' ')[0]), ek = 0.072, ez = 0.598;
      for (const [sd, dd, u] of [['f', d, kx], ['w', a, ky]]) {
        art.forEach((g, i) => { const mark = g.tone !== 'field', pts = g.p.map(([p, v]) => [u + p * ek, ez + v * ek]);
          for (let j = 1; j + 1 < pts.length; j += 2) on(sd, out(sd, dd, 1.5 + 2.5 * i / art.length), [pts[0], pts[j], pts[j + 1], ...(pts[j + 2] ? [pts[j + 2]] : [])], mark ? BRASS : GREEN, mark ? GILT_N : GREEN_N, { lift: mark ? 1.8 : 1.6 }); });
        pane(sd, out(sd, dd, 1), u - 0.099, u + 0.099, 0.474, 0.516, BRASS, BRASS.map((v) => v * 0.8), { lift: 1.2 }); pane(sd, out(sd, dd, 2), u - 0.097, u + 0.097, 0.476, 0.514, GREEN, GREEN_N, { lift: 1.4 });
        word(sd, out(sd, dd, 4), u - 0.090, u + 0.090, 0.482, 0.508, dl.maker.split(' ')[0].toUpperCase(), m.neon || '#f2d08a');
        const slit = { c: u, h: 0.019, spring: 0.250, crown: 0.269 }, zb = 0.110, warm = [58, 50, 40], lit = [255, 214, 148];
        pane(sd, out(sd, dd, 1), u - slit.h - 0.007, u + slit.h + 0.007, zb - 0.007, slit.spring, TRIM_C, null, { mat: 'stone', lift: 1.2 });
        for (const q of archBand(slit, 0.0001, slit.h + 0.007, 8)) on(sd, out(sd, dd, 1), q, TRIM_C, null, { mat: 'stone', lift: 1.2 });
        pane(sd, out(sd, dd, 2), u - slit.h, u + slit.h, zb, slit.spring, warm, lit, { lift: 1.5 });
        for (const q of archBand(slit, 0.0001, slit.h, 8)) on(sd, out(sd, dd, 2), q, warm, lit, { lift: 1.5 });
        if (near) { pane(sd, out(sd, dd, 3), u - 0.0012, u + 0.0012, zb, slit.spring + slit.h, GREEN, GREEN_N, { lift: 1.7 }); for (const z of [0.150, 0.200, 0.250]) pane(sd, out(sd, dd, 3), u - slit.h, u + slit.h, z - 0.0011, z + 0.0011, GREEN, GREEN_N, { lift: 1.7 }); }
      }
    }

    // ── 3. THE FASCIA on both streets: green board, gilt letters. The house's name once, and the trade round the corner. ──
    { const za = 0.324, zb = 0.386;
      for (const [sd, d, a, b] of [['f', YF, kx + kr + 0.012, XE - 0.012], ['w', XW, YB + 0.012, ky - kr - 0.012]]) {
        pane(sd, out(sd, d, 1), a, b, za, zb, BRASS, BRASS.map((v) => v * 0.8), { lift: 1.2 });
        pane(sd, out(sd, d, 2), a + 0.0025, b - 0.0025, za + 0.0025, zb - 0.0025, GREEN, GREEN_N, { lift: 1.4 });
      }
      const mid = (kx + kr + XE) / 2, zc = (za + zb) / 2;
      reserveSignBand((XE - kx - kr) / 2 - 0.02, zc, { floor: za, wallTop: zb, wall: (XE - kx - kr) / 2 });
      if (frontVis) word('f', YF + FACE_EPS * 4, mid - 0.290, mid + 0.290, za + 0.012, zb - 0.012, sign || '', m.neon || '#f2d08a');
      word('w', XW - FACE_EPS * 4, -0.270, 0.050, za + 0.014, zb - 0.014, SIGN_WORD[m.type] || '', m.neon || '#f2d08a');
    }

    // ── 4. THE HALL BEHIND THE GLASS ──
    { const cream = [214, 204, 180], creamN = [240, 226, 194];
      flat([[x0, yC, Z1 - 0.001], [x1, yC, Z1 - 0.001], [x1, yG, Z1 - 0.001], [x0, yG, Z1 - 0.001]], [0, 0, -1], [196, 186, 162], [226, 210, 178]);
      flat([[x0, yC, Z0 + 0.0006], [x1, yC, Z0 + 0.0006], [x1, yG, Z0 + 0.0006], [x0, yG, Z0 + 0.0006]], [0, 0, 1], [186, 178, 162], [232, 220, 196]);
      pane('f', yC, x0, x1, Z0, Z1, cream, creamN); pane('w', x1, yC, yG, Z0, Z1, cream, creamN);
      if (!SHAPE_SINK && !flatsDropped()) for (const g of dl.set()) {
        const n = g.n, s = g.glow ? 1 : 0.76 + 0.20 * n[2] + 0.14 * n[1] - 0.06 * n[0], day = g.c.map((v) => v * s), lit = g.lit ? g.lit.map((v) => v * (g.glow ? 1 : 0.5 + s * 0.5)) : null;
        for (let j = 1; j + 1 < g.p.length; j += 2) flat([g.p[0], g.p[j], g.p[j + 1], ...(g.p[j + 2] ? [g.p[j + 2]] : [])], n, day, lit, { lift: 1.2 });
      }
      for (const [where, t] of Object.entries(P.tables)) {
        displayCar(ctx, cam, W3, carOf(dl, where), t.at[0], t.at[1], Z0 + t.h + 0.0005, t.nose, 0, alpha, dn);
        if (night) { const [gx, gy] = F(...t.at); glowPool(ctx, cam, gx, gy, Z0 + 0.05, '255,226,176', 14, alpha * 0.22 * dn); }
      }
    }

    // ── 5. THE DOOR: a pair of green leaves with glass over a panel, and a brass lantern either side. The rest of its arch
    // is filled: a riveted steel post either side, a steel panel over the head with the maker's shield on it, and
    // frosted glass behind bars in the fan. ──
    { const c = P.doorX, w = P.doorHalf, top = P.doorTop, y = yG + FACE_EPS * 1.5;
      markDoorway(F, c, yG, w, Z0, top, yG + 0.008);
      for (const s of [-1, 1]) {
        const a = Math.min(c + s * 0.0008, c + s * w), b = Math.max(c + s * 0.0008, c + s * w);
        pane('f', y, a, b, Z0, Z0 + 0.044, GREEN, GREEN_N, { lift: 1.3 });
        pane('f', y + FACE_EPS, a + 0.006, b - 0.006, Z0 + 0.010, Z0 + 0.038, GREEN.map((v) => v * 1.35), GREEN_N.map((v) => v * 1.3), { lift: 1.5 });
        for (const [u, v] of [[a, a + 0.005], [b - 0.005, b]]) pane('f', y, u, v, Z0 + 0.044, top, GREEN, GREEN_N, { lift: 1.3 });
        pane('f', y, a, b, top - 0.006, top, GREEN, GREEN_N, { lift: 1.3 });
        pane('f', y + FACE_EPS, c + s * 0.0045 - 0.0010, c + s * 0.0045 + 0.0010, Z0 + 0.052, Z0 + 0.082, BRASS, GILT_N, { lift: 1.6 });
      }
      { const a = P.arches.f.find((q) => q.door), ys = D.DOOR_Y, ha = a.h, zs = a.spring, z1 = top + 0.018, deep = GREEN.map((v) => v * 0.72), deepN = GREEN_N.map((v) => v * 0.72), pale = GREEN.map((v) => v * 1.3), paleN = GREEN_N.map((v) => v * 1.2);
        const at = (k, u0, u1, za, zb, day, lit, o) => pane('f', ys + k * 0.0006, u0, u1, za, zb, day, lit, { lift: 1.2 + k * 0.1, ...o });
        const band = (k, r0, r1, day, lit, n) => { for (const q of archBand(a, r0, r1, n)) on('f', ys + k * 0.0006, q, day, lit, { lift: 1.2 + k * 0.1 }); };
        for (const s of [-1, 1]) {
          const u0 = Math.min(c + s * w, c + s * ha), u1 = Math.max(c + s * w, c + s * ha), um = (u0 + u1) / 2;
          at(0, u0, u1, Z0, z1, GREEN, GREEN_N);
          at(1, u0 + 0.0022, u1 - 0.0022, Z0 + 0.006, z1 - 0.004, pale, paleN);
          if (near) for (let i = 0; i < 7; i++) { const z = Z0 + 0.015 + i * 0.0205; at(2, um - 0.0013, um + 0.0013, z - 0.0013, z + 0.0013, BRASS, GILT_N); }
        }
        at(0, c - w, c + w, top, z1, GREEN, GREEN_N); at(1, c - ha, c + ha, z1 - 0.0030, z1, BRASS, GILT_N);
        // the panel over the head, a raised field in it, and the shield
        at(0, c - ha, c + ha, z1, zs, GREEN, GREEN_N); at(1, c - ha + 0.006, c + ha - 0.006, z1 + 0.005, zs - 0.007, deep, deepN); at(2, c - ha + 0.009, c + ha - 0.009, z1 + 0.008, zs - 0.010, pale, paleN);
        const art = dealerEmblem(dl.maker.split(' ')[0]), ek = 0.024, ez = (z1 + zs) / 2 - 0.001;
        art.forEach((g, i) => { const mark = g.tone !== 'field', pts = g.p.map(([p, v]) => [c + p * ek, ez + v * ek]);
          for (let j = 1; j + 1 < pts.length; j += 2) on('f', ys + 0.0019 + 0.0012 * i / art.length, [pts[0], pts[j], pts[j + 1], ...(pts[j + 2] ? [pts[j + 2]] : [])], mark ? BRASS : deep, mark ? GILT_N : deepN, { lift: 1.6 }); });
        // the fan: frosted glass, and the bars across it
        band(0, 0.0001, ha, [150, 158, 146], [250, 226, 176], 12);
        band(1, ha - 0.0065, ha, GREEN, GREEN_N, 12); band(1, ha * 0.34, ha * 0.34 + 0.0040, GREEN, GREEN_N, 10);
        at(1, c - ha, c + ha, zs - 0.0035, zs + 0.0035, GREEN, GREEN_N);
        for (let i = 1; i < 8; i++) { const g = i / 8 * Math.PI, C = Math.cos(g), S = Math.sin(g), t = 0.0013, r0 = ha * 0.34, r1 = ha - 0.004;
          on('f', ys + 0.0009, [[c + C * r0 - S * t, zs + S * r0 + C * t], [c + C * r0 + S * t, zs + S * r0 - C * t], [c + C * r1 + S * t, zs + S * r1 - C * t], [c + C * r1 - S * t, zs + S * r1 + C * t]], GREEN, GREEN_N, { lift: 1.35 }); }
      }
      const lamp = (sd, u, z) => {
        const at = (o, hu, hd, z0, z1, day, lit) => { const d0 = (sd === 'f' ? YF : -XW) + o, s = sd === 'f' ? 1 : -1;
          const B = sd === 'f' ? [[u - hu, u + hu], [d0 - hd, d0 + hd]] : [[s * (d0 + hd), s * (d0 - hd)], [u - hu, u + hu]], [X, Y] = B;
          flat([[X[0], Y[1], z0], [X[1], Y[1], z0], [X[1], Y[1], z1], [X[0], Y[1], z1]], [0, 1, 0], day, lit, { lift: 1.6 }); flat([[X[0], Y[0], z0], [X[1], Y[0], z0], [X[1], Y[0], z1], [X[0], Y[0], z1]], [0, -1, 0], day, lit, { lift: 1.6 });
          flat([[X[0], Y[0], z0], [X[0], Y[1], z0], [X[0], Y[1], z1], [X[0], Y[0], z1]], [-1, 0, 0], day, lit, { lift: 1.6 }); flat([[X[1], Y[0], z0], [X[1], Y[1], z0], [X[1], Y[1], z1], [X[1], Y[0], z1]], [1, 0, 0], day, lit, { lift: 1.6 });
          flat([[X[0], Y[0], z1], [X[1], Y[0], z1], [X[1], Y[1], z1], [X[0], Y[1], z1]], [0, 0, 1], day, lit, { lift: 1.6 }); };
        at(0.012, 0.0060, 0.0060, z, z + 0.020, [250, 226, 176], [255, 226, 166]); at(0.012, 0.0078, 0.0078, z + 0.020, z + 0.0245, BRASS, BRASS.map((v) => v * 0.8)); at(0.012, 0.0070, 0.0070, z - 0.003, z, BRASS, BRASS.map((v) => v * 0.8)); at(0.006, 0.0014, 0.0065, z + 0.024, z + 0.0265, BRASS, BRASS.map((v) => v * 0.8));
        if (night) { const [gx, gy] = sd === 'f' ? F(u, YF + 0.02) : F(XW - 0.02, u); glowPool(ctx, cam, gx, gy, z + 0.01, '255,206,136', 9, alpha * 0.4 * dn); }
      };
      lamp('f', c - 0.081, 0.128); lamp('f', c + 0.091, 0.128); lamp('w', 0.008, 0.128); lamp('w', D.YARD.c + D.YARD.h + 0.020, 0.128);
    }

    // ── 6. THE WORKSHOP'S COACH DOORS on the side street, shut: green boards on brass straps under a round head ──
    if (!SHAPE_SINK) { const Y = D.YARD, a = { c: Y.c, h: Y.h, spring: Y.spring }, d = XW, L = Y.c - Y.h, R = Y.c + Y.h;
      for (const q of archBand(a, 0.0001, Y.h, 14)) on('w', out('w', d, 1), q, GREEN, null, { mat: 'timber', lift: 1.2 });
      pane('w', out('w', d, 1), L, R, 0.004, Y.spring, GREEN, null, { mat: 'timber', lift: 1.2 });
      archBand(a, Y.h, Y.h + 0.0125, 13).forEach((q, k) => on('w', out('w', d, 1), q, k % 2 ? TRIM_C : TRIM_C.map((v) => v * 0.94), null, { mat: 'stone', lift: 1.2 }));
      if (near) {
        for (let i = 1; i < 10; i++) { const u = L + 2 * Y.h * i / 10, t = Math.sqrt(Math.max(0, Y.h * Y.h - (u - Y.c) ** 2)); pane('w', out('w', d, 2), u - (i === 5 ? 0.0016 : 0.0006), u + (i === 5 ? 0.0016 : 0.0006), 0.006, Y.spring + t - 0.002, [12, 34, 24], null, { lift: 1.4 }); }
        for (const z of [0.040, 0.128]) for (const s of [-1, 1]) { const u0 = Y.c + s * Y.h * 0.98, u1 = Y.c + s * 0.018; pane('w', out('w', d, 3), Math.min(u0, u1), Math.max(u0, u1), z - 0.0028, z + 0.0028, BRASS, BRASS.map((v) => v * 0.7), { lift: 1.6 }); }
        for (const s of [-1, 1]) pane('w', out('w', d, 3), Y.c + s * 0.0065 - 0.002, Y.c + s * 0.0065 + 0.002, 0.066, 0.078, BRASS, BRASS.map((v) => v * 0.7), { lift: 1.6 });
      }
      // the back: a goods door, a staff door, and two small windows with somebody still at the bench
      pane('b', YB - FACE_EPS, -0.300, -0.130, 0.004, 0.150, GREEN, null, { mat: 'timber', lift: 1.2 }); pane('b', YB - FACE_EPS, 0.080, 0.132, 0.004, 0.120, GREEN, null, { mat: 'timber', lift: 1.2 });
      for (const u of [-0.32, -0.21, -0.10, 0.10, 0.21, 0.32]) { pane('b', YB - FACE_EPS, u - 0.026, u + 0.026, 0.232, 0.312, TRIM_C, null, { mat: 'stone', lift: 1.2 }); pane('b', YB - FACE_EPS * 2, u - 0.020, u + 0.020, 0.238, 0.306, [52, 58, 60], u < 0 ? [250, 208, 140] : [30, 34, 38], { lift: 1.4 }); }
    }

    // ── 7. THE ROOF: a flat deck with the landing pad, and the lift head, a small stone lodge with a lead cap ──
    helideck(ctx, cam, dx, dy, ROOF + 0.001, D.PAD_R, tcss, '236,226,204', night, alpha, now, seed, yaw);
    { const [lx, ly] = D.LIFT, hx = D.LIFT_HX, hy = D.LIFT_HY, zt = ROOF + 0.140, y = ly + hy;
      box(lx - hx, lx + hx, ly - hy, ly + hy, ROOF, zt, STONE, false, 130); box(lx - hx - 0.006, lx + hx + 0.006, ly - hy - 0.006, ly + hy + 0.006, zt, zt + 0.009, TRIM, true, 131);
      const apex = [lx, ly, zt + 0.052], q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [lx + a * hx, ly + b * hy, zt + 0.009]);
      [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach((n, i) => flat([q[i], q[(i + 1) % 4], apex], [n[0], n[1], 1], [88, 96, 98], null, { mat: 'metal' }));
      pane('f', y + FACE_EPS, lx - 0.040, lx + 0.040, ROOF + 0.002, ROOF + 0.126, GREEN, GREEN_N, { lift: 1.2 });
      pane('f', y + FACE_EPS * 2, lx - 0.034, lx + 0.034, ROOF + 0.002, ROOF + 0.120, [70, 74, 70], [250, 226, 176], { lift: 1.4 });
      pane('f', y + FACE_EPS * 3, lx - 0.001, lx + 0.001, ROOF + 0.002, ROOF + 0.120, GREEN, GREEN_N, { lift: 1.6 });
      pane('f', y + FACE_EPS * 2, lx - 0.040, lx + 0.040, ROOF + 0.130, ROOF + 0.133, GLOW.map((v) => v * 0.8), GLOW, { lift: 1.6 });
    }
    // two chimney stacks at the back, over the hall's fire and the workshop's stove
    for (const [x, y, s] of [[P.hearth, -0.300, 140], [-0.380, -0.380, 144]]) { box(x - 0.030, x + 0.030, y - 0.018, y + 0.018, ROOF, ROOF + 0.150, STONE, false, s); box(x - 0.035, x + 0.035, y - 0.023, y + 0.023, ROOF + 0.150, ROOF + 0.160, TRIM, true, s + 1); for (const u of [-0.014, 0.014]) box(x + u - 0.008, x + u + 0.008, y - 0.008, y + 0.008, ROOF + 0.160, ROOF + 0.182, 'ty_px_brick', true, s + 2); }
  },
};
