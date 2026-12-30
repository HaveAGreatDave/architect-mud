// A HOVER CAR'S BODY AS A SURFACE: the arithmetic every cabin-<id>.js shares.
//
// Each hover car after the Merlin (docs/proposals/hover-cars.md) states its body once, in its own
// cabin-<id>.js: the loft's stations, where the glass is, where the doors are and how they hinge,
// where the fans stand. `makeCabin` turns that statement into the surface both its exterior script
// (scripts/shapes/concepts/<id>.mjs) and its cockpit (interior-<id>.js) read, so the inside of the
// windscreen is the windscreen you see from outside. cabin-merlin.js is the same idea written out by
// hand for the first car, and is left as it is.
//
// Frame: f fore, g right, h up, in model units. An angle on a section is in degrees, 0 = the right
// waterline, +90 = the crown, -90 = the keel (scripts/shapes/fw-meshes/lib.mjs).
//
// What a cabin states:
//   stations   [f, rg, rvT, rvB, cz, boxy] nose to tail: a super-ellipse section, as emitLoft's
//   sides      the loft's side count. The glass is whole faces of the loft, so this fixes every pane
//   glass      { windscreen, side, rear? }: each { f: [aft, fore], a: [low, high] }. `f` ends on
//              stations and `a` on face edges. The side glass is mirrored for the left. Side glass wholly on
//              the door can give `outline` too, its true shape inside `f` and `a`: a CONVEX run of [f, a], anticlockwise
//              (along the waist going forward, then up and back along the top)
//   door       { f: [aft, fore], aLo, aHi, hinge, swing, roof? }: hinge is 'front' (a car door), 'rear'
//              (a coach door), 'scissor' (lifts on its front edge) or 'roof' (a gull wing). `roof` is
//              { f: [aft, fore], a }: the piece of roof that goes with the door, from its top edge up to
//              `a` degrees, so there's room over a low car's seat for a head (doorwayOf below)
//   inside     { floorH, bulkheadF, seatG, eyeF, eyeM }: the tub floor, the wall behind the seats,
//              the seats' offset, and the driver's eye (station, and metres over the floor)
//   ducts      { at: [[f, g], [f, g]], rOut, rIn, h0, h1, fanH, fanR }: the right-hand pair
//   groundH, legs, feet, pusher { f, h, r }, lengthM: `groundH` is where the feet stand, and `legs`
//              how far they telescope up in the air. A car stands high enough on them to step into:
//              its floor half a metre off the street, as a real one's sill is
//
// Pure data and arithmetic: no imports, so the bake, the gates and the browser all read it.

const lerp = (a, b, t) => a + (b - a) * t;

// ── THE DOORWAY ──────────────────────────────────────────────────────────────
// The hole a door leaves when it opens, on the right-hand side: in f, in whole faces of the loft in
// angle, and the piece of roof that goes with the door. The body is cut to it, the door laps it, the
// cockpit's lining is cut along it, and you step in through it, so it's worked out once.
//   f, a    the hole's extent, a hair inside the door's own edges
//   roof    { f, a } or null
//   has(f, aDeg)   is this point of the skin in the hole, on either side
//   outline(by)    the hole's edge as a closed run of [f, a]; `by` grows it (in f; angles by 60 times that)
const WAY_IN = 0.006;
export function doorwayOf({ sides, door: D }) {
  const step = 360 / sides, f = [D.f[0] + WAY_IN, D.f[1] - WAY_IN];
  const a = [Math.ceil(D.aLo / step) * step, Math.floor(D.aHi / step) * step], roof = D.roof || null;
  const has = (q, aDeg) => {
    let s = ((aDeg % 360) + 540) % 360 - 180;
    if (s > 90) s = 180 - s; else if (s < -90) s = -180 - s;
    return (q > f[0] && q < f[1] && s > a[0] && s < a[1]) || !!(roof && q > roof.f[0] && q < roof.f[1] && s >= a[1] && s < roof.a);
  };
  const outline = (by = 0) => {
    const g = by * 60, F0 = f[0] - by, F1 = f[1] + by, A0 = a[0] - g, A1 = a[1] + g;
    const c = roof ? [[F1, A0], [F1, A1], [roof.f[1] + by, A1], [roof.f[1] + by, roof.a + g], [roof.f[0] - by, roof.a + g], [roof.f[0] - by, A1], [F0, A1], [F0, A0]]
      : [[F1, A0], [F1, A1], [F0, A1], [F0, A0]];
    const out = [];
    c.forEach((p, i) => {
      const q = c[(i + 1) % c.length], n = Math.max(1, Math.ceil(Math.max(Math.abs(q[0] - p[0]) / 0.05, Math.abs(q[1] - p[1]) / 9)));
      if (Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) < 1e-9) return;
      for (let k = 0; k < n; k++) out.push([lerp(p[0], q[0], k / n), lerp(p[1], q[1], k / n)]);
    });
    out.push(out[0].slice());
    return out;
  };
  return { f, a, roof, has, outline };
}

// ── POLYGONS IN (f, angle) ───────────────────────────────────────────────────
// A convex cell cut by a half plane (`s` >= 0 is kept), and a convex cell less a convex anticlockwise hole, as
// convex pieces. The cockpit cuts its panes out of its walls with these, and the exterior its glass out of a door.
const area2 = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
export function clipHalf(poly, s) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], sa = s(a), sb = s(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) {
      const t = sa / (sa - sb);
      out.push(a.map((v, k) => v + (b[k] - v) * t));
    }
  }
  return out;
}
const sideOf = (a, b) => (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
export function subtractConvex(cell, hole) {
  const pieces = [];
  let rest = cell;
  for (let i = 0; i < hole.length && rest.length >= 3; i++) {
    const side = sideOf(hole[i], hole[(i + 1) % hole.length]);
    const out = clipHalf(rest, (p) => -side(p));
    if (out.length >= 3 && Math.abs(area2(out)) > 1e-12) pieces.push(out);
    rest = clipHalf(rest, side);
  }
  return pieces;
}
export function intersectConvex(cell, hole) {
  let rest = cell;
  for (let i = 0; i < hole.length && rest.length >= 3; i++) rest = clipHalf(rest, sideOf(hole[i], hole[(i + 1) % hole.length]));
  return rest.length >= 3 && Math.abs(area2(rest)) > 1e-12 ? rest : null;
}

export function makeCabin(C) {
  const stations = C.stations.map(([f, rg, rvT, rvB, cz, boxy]) => ({ f, rg, rvT, rvB, cz, boxy }));
  const sides = C.sides;
  // The section at any station, interpolated linearly between stations (exact at the stations,
  // which is where emitLoft puts its vertices).
  function section(f) {
    const st = stations;
    if (f >= st[0].f) return { ...st[0], f };
    for (let i = 0; i < st.length - 1; i++) {
      const A = st[i], B = st[i + 1];
      if (f <= A.f && f >= B.f) {
        const t = (A.f - f) / (A.f - B.f || 1);
        return { f, rg: lerp(A.rg, B.rg, t), rvT: lerp(A.rvT, B.rvT, t), rvB: lerp(A.rvB, B.rvB, t), cz: lerp(A.cz, B.cz, t), boxy: lerp(A.boxy, B.boxy, t) };
      }
    }
    return { ...st[st.length - 1], f };
  }
  // A point on the section at angle `aDeg`, grown by `out` (negative goes in). lib.mjs secPt exactly.
  function point(f, aDeg, out = 0) {
    const s = section(f), a = aDeg * Math.PI / 180;
    const e = 1 - s.boxy * 0.55, cs = Math.cos(a), sn = Math.sin(a);
    const rg = s.rg + out, rvT = s.rvT + out, rvB = s.rvB + out;
    const g = Math.sign(cs) * Math.pow(Math.abs(cs), e) * rg;
    const h = sn >= 0 ? Math.pow(sn, e) * rvT : -Math.pow(-sn, e) * rvB;
    return [f, g, s.cz + h];
  }
  // Whether a point in model units is inside the skin (the ring's own identity, with a hair of slack).
  function within(f, g, h) {
    if (f > stations[0].f || f < stations[stations.length - 1].f) return false;
    const s = section(f), e = 1 - s.boxy * 0.55, dh = h - s.cz, rv = dh >= 0 ? s.rvT : s.rvB;
    return Math.pow(Math.abs(g) / s.rg, 2 / e) + Math.pow(Math.abs(dh) / rv, 2 / e) <= 1.0005;
  }
  // The angle on the section a point at (f, g, h) lies at, in degrees.
  function angleAt(f, g, h) {
    const s = section(f), e = 1 - s.boxy * 0.55, dh = h - s.cz;
    return Math.atan2(Math.sign(dh) * Math.pow(Math.abs(dh) / (dh >= 0 ? s.rvT : s.rvB), 1 / e), Math.sign(g) * Math.pow(Math.abs(g) / s.rg, 1 / e)) * 180 / Math.PI;
  }
  // The glass as rectangles in (f, angle), both sides: what the cockpit cuts out of its walls.
  function panes() {
    const G = C.glass, out = [{ id: 'windscreen', f: G.windscreen.f, a: G.windscreen.a }];
    const O = G.side.outline;
    out.push({ id: 'side', f: G.side.f, a: G.side.a, ...(O && { outline: O }) }, { id: 'side', f: G.side.f, a: [180 - G.side.a[1], 180 - G.side.a[0]], ...(O && { outline: O.map(([f, a]) => [f, 180 - a]).reverse() }) });
    if (G.rear) out.push({ id: 'rear', f: G.rear.f, a: G.rear.a });
    return out;
  }
  function glassAt(f, aDeg) {
    const a = ((aDeg % 360) + 540) % 360 - 180;
    for (const p of panes()) if (f >= p.f[0] && f <= p.f[1] && a >= p.a[0] && a <= p.a[1] && (!p.outline || p.outline.every((q, i, l) => sideOf(q, l[(i + 1) % l.length])([f, a]) >= -1e-9))) return p.id;
    return null;
  }
  // The loft's face indices k (k spans k*step to (k+1)*step degrees) covering [a0, a1].
  const faceKs = (a0, a1) => {
    const step = 360 / sides, out = [];
    for (let k = Math.round(a0 / step); k < Math.round(a1 / step); k++) out.push(((k % sides) + sides) % sides);
    return out;
  };
  return { ...C, stations, section, point, within, angleAt, panes, glassAt, faceKs, doorway: doorwayOf(C) };
}
