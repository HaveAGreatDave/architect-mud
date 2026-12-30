// What every hover car's exterior script shares (docs/proposals/hover-cars.md).
//
// A hover car is a body with four ducted fans at its corners, a pusher in the tail, four yaw jets and
// three feet. The body, the trim and the lamps are each car's own, in its own script; the fans, jets,
// feet, glass frame and doors are built here off the car's cabin (client/shared/cabin-<id>.js, made by
// cabin-hovercar.js), so they are the same machinery on every car and sit where that car says.
//
// The Merlin's script (merlin.mjs) is older than this file: it takes its doorways, its doors and its legs
// from here and keeps its own copies of the rest.
//
// Frame: f fore, g right, h up, in the cabin's model units.
import { writeFileSync } from 'node:fs';
import { R, P3, skin, loft, pod, tube, mirror, group, poly as rawPoly, quad, DEG } from '../fw-meshes/lib.mjs';
const { formatMesh, validateMesh, compileMesh, animFacePoints } = await import('../../../client/shared/vehicle-mesh.js');
const { HOVER_EMBLEMS } = await import('../../../client/shared/hover-car-emblems.js');
const { subtractConvex, intersectConvex } = await import('../../../client/shared/cabin-hovercar.js');

export { R, P3, pod, tube, mirror, group, quad, DEG };
export const FINE = { minDetail: 1 }, COARSE = { maxDetail: 0 };
export const poly = (name, faces, extra) => rawPoly(name, faces.map((f) => ({ role: 'nacelle', ...f })), extra);
export const lerp = (a, b, t) => a + (b - a) * t;
export const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
export const P3s = (a) => a.map(P3);

// A face wound so its normal points along `out` (Newell's normal), so culling means what it says.
export function faceOut(pts, out, extra = {}) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const p = nx * out[0] + ny * out[1] + nz * out[2] < 0 ? pts.slice().reverse() : pts;
  return { p: p.map(P3), ...extra };
}
// A box as six outward faces, centred at c with size [f, g, h].
export function boxAt(c, [sf, sg, sh], extra = {}) {
  const f = sf / 2, g = sg / 2, h = sh / 2, P = (a, b, d) => [c[0] + a, c[1] + b, c[2] + d];
  return [
    faceOut([P(-f, -g, h), P(f, -g, h), P(f, g, h), P(-f, g, h)], [0, 0, 1], { sh: 0.86, ...extra }),
    faceOut([P(-f, -g, -h), P(f, -g, -h), P(f, g, -h), P(-f, g, -h)], [0, 0, -1], { sh: 0.4, ...extra }),
    faceOut([P(f, -g, -h), P(f, g, -h), P(f, g, h), P(f, -g, h)], [1, 0, 0], { sh: 0.74, ...extra }),
    faceOut([P(-f, -g, -h), P(-f, g, -h), P(-f, g, h), P(-f, -g, h)], [-1, 0, 0], { sh: 0.55, ...extra }),
    faceOut([P(-f, g, -h), P(f, g, -h), P(f, g, h), P(-f, g, h)], [0, 1, 0], { sh: 0.66, ...extra }),
    faceOut([P(-f, -g, -h), P(f, -g, -h), P(f, -g, h), P(-f, -g, h)], [0, -1, 0], { sh: 0.62, ...extra }),
  ];
}
// A flat disc facing `out`, as a fan of triangles' worth of one polygon.
export function discAt(c, r, out, n = 12, extra = {}) {
  const ax = Math.abs(out[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(out, ax)), v = cross(out, u);
  return faceOut(Array.from({ length: n }, (_, k) => { const a = k / n * Math.PI * 2; return [c[0] + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * r, c[1] + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * r, c[2] + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * r]; }), out, extra);
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// A maker's emblem (client/shared/hover-car-emblems.js) as faces looking forward: centred at
// (f, g, h), `s` half its size, its field and its mark each in the paint named. The mark stands a
// hair proud of the field.
export function emblem(maker, [f, g, h], s, paints) {
  return HOVER_EMBLEMS[maker].map((pc) => faceOut(pc.p.map(([x, y]) => [f + (pc.tone === 'mark' ? 0.0008 : 0), g + x * s, h + y * s]), [1, 0, 0], { paint: paints[pc.tone], sh: 1 }));
}

// A car's three legs, each with a mag-lock puck on its foot: `groundH` is where they stand, and
// `legs` how far they telescope up in the air (0 a fixed leg).
export function legs({ groundH: GZ, feet, legs: up = 0 }) {
  // The outer pair lean out, so the car is seen to stand on something: from the pavement a leg straight down
  // from under the cabin is behind the sill.
  const g0 = -0.08, fold = GZ + up, SPLAY = 1.55;
  return feet.flatMap(([f, gTop], i) => {
    const g = R(gTop * SPLAY), k = (fold + 0.018 - g0) / (GZ + 0.016 - g0), dg = up ? (gTop - g) * up / (g0 - GZ - 0.016) : 0;
    const anim = up ? { anim: { ch: 'legs', slide: [0, R(dg), up], def: 0 } } : null;
    return [
    tube('foot sleeve ' + (i + 1), [[f, gTop, g0], [f, lerp(gTop, g, k), fold + 0.018]], 0.0125, { role: 'gear', paint: 'metal', sides: 8, ...FINE }),
    tube('foot leg ' + (i + 1), [[f, gTop, g0 - 0.004], [f, g, GZ + 0.016]], 0.0085, { role: 'gear', paint: 'metal', sides: 6, ...FINE, ...anim }),
    { kind: 'drum', name: 'mag-lock puck ' + (i + 1), f, g, r: 0.026, n: 14, z: [R(GZ), R(GZ + 0.016)], role: 'gear', paint: 'puck', sh: { base: 0.5, alt: 0.1 }, top: { sh: 0.75 }, bottom: { sh: 0.2 }, ...FINE, ...anim },
    { kind: 'drum', name: 'puck ring ' + (i + 1), f, g, r: 0.028, n: 14, z: [R(GZ + 0.004), R(GZ + 0.008)], role: 'gear', paint: 'led', sh: { base: 1 }, ...FINE, ...anim },
    ];
  });
}

// The tint every hover car's glass takes unless its script says otherwise.
export const SMOKED = [12, 14, 18];

// `doorPaint(a)`: the paint a door's skin takes at `a` degrees round the body, where the roof is another colour.
export function hoverCarKit(C, { glassTint = SMOKED, doorPaint = () => 'hull' } = {}) {
  const ST = C.stations, D = C.ducts, DR = C.door, W = C.glass.windscreen, SG = C.glass.side, RW = C.glass.rear;
  // The hole the door leaves (cabin-hovercar.js doorwayOf): the body is cut to it and the door laps it.
  const WAY = C.doorway;
  const at = (f, a, out = 0) => skin(ST, f, a * DEG, out);
  // The stations a run of faces starts at: a loft region's `at` names the band from that station aft.
  const bandsIn = (f0, f1) => ST.map((s) => s.f).filter((f) => f <= f1 + 1e-9 && f > f0 + 1e-9);
  // A curved patch of skin as a grid of quads, `o` proud of the hull.
  function patch(fs, as, extra, o = 0.0022) {
    const out = [];
    for (let i = 0; i < fs.length - 1; i++) for (let j = 0; j < as.length - 1; j++) {
      out.push(quad(at(fs[i + 1], as[j], o), at(fs[i], as[j], o), at(fs[i], as[j + 1], o), at(fs[i + 1], as[j + 1], o), extra));
    }
    return out;
  }
  // A convex outline in (f, a) laid on the skin as small faces, `o` proud of it: a window that isn't in a door.
  function patchIn(outline, A, extra, o = 0.003) {
    const fs = outline.map((q) => q[0]), as = outline.map((q) => q[1]), f0 = Math.min(...fs), f1 = Math.max(...fs), a0 = Math.min(...as), a1 = Math.max(...as), out = [];
    const nf = Math.ceil((f1 - f0) / 0.04), na = Math.ceil((a1 - a0) / 6), F = (i) => lerp(f0, f1, i / nf), Q = (j) => lerp(a0, a1, j / na);
    for (let i = 0; i < nf; i++) for (let j = 0; j < na; j++) {
      const P = intersectConvex([[F(i), Q(j)], [F(i + 1), Q(j)], [F(i + 1), Q(j + 1)], [F(i), Q(j + 1)]], outline);
      if (P) out.push({ p: P3s(P.map(([f, a]) => at(f, A(a), o))), ...extra });
    }
    return out;
  }
  const alongF = (fs, a, o = 0.004) => fs.map((f) => at(f, a, o));
  const roundF = (f, as, o = 0.004) => as.map((a) => at(f, a, o));
  // Both sides: fn(A, side, sg) with A mirroring an angle for the left.
  const LR = (fn) => [0, 1].flatMap((s) => fn((a) => (s ? 180 - a : a), s ? 'left' : 'right', s ? -1 : 1));
  const FR = (name, pts, r = 0.005, paint = 'frame') => tube(name, pts, r, { role: 'nacelle', paint, sh: 0.5, sides: 5, ...FINE });

  // ── The body: the loft, with the glass as its own faces ────────────────────────
  // `low` is the carbon band along the sills, as { f: [aft, fore], a: [low, high] } on the keel side;
  // `regions` are the car's own extra panels.
  function body({ low, regions = [], capFore, capAft, shade = { base: 0.6, amp: 0.38 }, note } = {}) {
    const reg = [];
    if (low) reg.push({ at: ST.map((s) => s.f).filter((f) => f < low.f[1] && f > low.f[0]), k: C.faceKs(low.a[0], low.a[1]), paint: 'carbon' });
    reg.push({ at: bandsIn(W.f[0], W.f[1]), k: C.faceKs(W.a[0], W.a[1]), role: 'glass', tint: glassTint });
    // Glass with an outline is all on the door, which the body is cut away for.
    if (!SG.outline) reg.push({ at: bandsIn(SG.f[0], SG.f[1]), k: [...C.faceKs(SG.a[0], SG.a[1]), ...C.faceKs(180 - SG.a[1], 180 - SG.a[0])], role: 'glass', tint: glassTint });
    if (RW) reg.push({ at: bandsIn(RW.f[0], RW.f[1]), k: C.faceKs(RW.a[0], RW.a[1]), role: 'glass', tint: glassTint });
    const cut = cutDoorways([...reg, ...regions]);
    return loft('body', C.sides, cut.stations, { ...FINE, paint: 'hull', note, capFore, capAft, regions: cut.regions, shade });
  }
  // The doorways cut out of the shell: a station at each edge of the hole (the section there is the
  // loft's own, so the shape doesn't change), every other panel carried across the new stations, and
  // the faces inside the hole left out.
  function cutDoorways(regions) {
    const edges = [...WAY.f, ...(WAY.roof ? WAY.roof.f : [])].filter((f) => !ST.some((s) => Math.abs(s.f - f) < 1e-6)).map((f) => R(f));
    const stations = [...ST, ...edges.map((f) => { const s = C.section(f); return { f, rg: R(s.rg), rvT: R(s.rvT), rvB: R(s.rvB), cz: R(s.cz), boxy: R(s.boxy) }; })].sort((a, b) => b.f - a.f);
    const bandOf = (f) => ST.filter((s) => s.f >= f - 1e-9).pop().f;
    const at = (list) => [...list, ...edges.filter((f) => list.includes(bandOf(f)))].sort((a, b) => b - a);
    const hole = (f, a) => {
      const bands = stations.map((s) => s.f).filter((q) => q <= f[1] + 1e-6 && q > f[0] + 1e-6);
      return { at: bands, k: [...C.faceKs(a[0], a[1]), ...C.faceKs(180 - a[1], 180 - a[0])], omit: true };
    };
    return { stations, regions: [hole(WAY.f, WAY.a), ...(WAY.roof ? [hole(WAY.roof.f, [WAY.a[1], WAY.roof.a])] : []), ...regions.map((r) => ({ ...r, at: at(r.at) }))] };
  }

  // ── The glasshouse frame: the screen's surround, the pillars, the waist line ───
  function glassFrame({ wiper = true, r = 0.0055 } = {}) {
    const out = [
      FR('screen header', roundF(W.f[0] - 0.003, range(W.a[0], W.a[1], 14)), r),
      FR('screen foot', roundF(W.f[1] + 0.003, range(W.a[0], W.a[1], 14)), r + 0.0005),
    ];
    if (wiper) out.push(FR('wiper', [at(W.f[1] - 0.006, 72, 0.004), at(lerp(W.f[1], W.f[0], 0.3), 96, 0.004)], 0.0028));
    out.push(...LR((A, side) => [
      FR('A-pillar (' + side + ')', alongF(range(W.f[0], W.f[1], 6), A(W.a[0]), 0.004), r + 0.001),
      // Round the door glass: whatever of it is on the door goes with the door.
      ...(SG.outline ? onDoor('window frame', side, [...SG.outline, SG.outline[0]], r, 'frame') : [
      ...onDoor('roof rail', side, range(SG.f[0] - 0.006, Math.min(SG.f[1], W.f[0]), 10).map((f) => [f, SG.a[1] - 0.01]), r, 'frame'),
      ...onDoor('waist line', side, range(SG.f[0] - 0.006, SG.f[1] + 0.004, 10).map((f) => [f, SG.a[0]]), r - 0.0005, 'frame'),
      ...onDoor('B-pillar', side, range(SG.a[0], SG.a[1] - 0.01, 4).map((a) => [SG.f[0] - 0.005, a]), r + 0.0015, 'frame'),
      ]),
    ]));
    if (RW) out.push(FR('rear screen header', roundF(RW.f[1] - 0.003, range(RW.a[0], RW.a[1], 10)), r), FR('rear screen foot', roundF(RW.f[0] + 0.003, range(RW.a[0], RW.a[1], 10)), r),
      ...LR((A, side) => [FR('C-pillar (' + side + ')', alongF(range(RW.f[0], RW.f[1], 4), A(RW.a[0]), 0.004), r)]));
    return out;
  }
  // A door mirror: a blade on a stalk at (f, a), in the hull's colour with a glass face.
  const mirrors = (f, a = 10, paint = 'hull') => LR((A, side, sg) => {
    const c = at(f - 0.015, A(a), 0.05);
    return [
      tube('mirror stalk (' + side + ')', [at(f, A(a), 0.004), at(f - 0.015, A(a), 0.045)], 0.004, { role: 'nacelle', paint: 'carbon', sides: 5, ...FINE }),
      poly('mirror (' + side + ')', [
        ...boxAt([c[0], c[1] + sg * 0.012, c[2] + 0.004], [0.022, 0.05, 0.026], { paint }),
        faceOut([[c[0] - 0.0115, c[1] - 0.012, c[2] - 0.006], [c[0] - 0.0115, c[1] + 0.036 * sg, c[2] - 0.006], [c[0] - 0.0115, c[1] + 0.036 * sg, c[2] + 0.014], [c[0] - 0.0115, c[1] - 0.012, c[2] + 0.014]], [-1, 0, 0], { role: 'glass', tint: [150, 170, 190], sh: 0.9 }),
      ], FINE),
    ];
  });

  // ── The doors ──────────────────────────────────────────────────────────────────
  // Each door's seam round its edge, its hinge knuckles, a dark aperture behind it and the leaf itself
  // (skin below the waist, glass above), swung on the `door` channel about the hinge the cabin names.
  // `finish` checks that it opens outward.
  function doorHinge(A, sg) {
    const mid = (DR.f[0] + DR.f[1]) / 2;
    if (DR.hinge === 'roof') { const a = at(DR.f[0], A(DR.aHi)), b = at(DR.f[1], A(DR.aHi)); return { pivot: a, axis: [b[0] - a[0], b[1] - a[1], b[2] - a[2]], knuckles: [DR.f[0] + 0.08, DR.f[1] - 0.08].map((f) => [f, DR.aHi]) }; }
    if (DR.hinge === 'scissor') { const a = at(DR.f[1] - 0.01, A(DR.aLo + 14)); return { pivot: a, axis: [0, sg, 0], knuckles: [[DR.f[1] - 0.012, DR.aLo + 14]] }; }
    const fH = DR.hinge === 'rear' ? DR.f[0] : DR.f[1], a = at(fH, A(DR.aLo + 8)), b = at(fH, A(SG.a[0]));
    return { pivot: a, axis: [b[0] - a[0], b[1] - a[1], b[2] - a[2]], knuckles: [[fH, DR.aLo + 14], [fH, SG.a[0] - 5]], mid };
  }
  // How a door's parts move, by side ('right', 'left'): on its own channel about its hinge, or on `door`, which is
  // both of them. Somebody getting in opens the one they use (ride-shot.js).
  // Which way round the axis opens it is tried and seen: a gull wing and a scissor door go up, the others out.
  const doorAnim = (side) => {
    const sg = side === 'left' ? -1 : 1, H = doorHinge((a) => (sg < 0 ? 180 - a : a), sg), up = DR.hinge === 'scissor' || DR.hinge === 'roof';
    const ch = sg < 0 ? 'doorL' : 'doorR', anim = (k) => ({ ch, or: 'door', pivot: P3(H.pivot), axis: P3(H.axis), ang: [0, R(k * DR.swing, 1)], def: 0 });
    const from = at(DR.hinge === 'front' || DR.hinge === 'scissor' ? DR.f[0] : DR.f[1], sg < 0 ? 180 : 0), [to] = animFacePoints({ p: [from], anim: anim(1) }, { [ch]: 0.3 });
    return anim((up ? to[2] - from[2] : (to[1] - from[1]) * sg) > 0 ? 1 : -1);
  };
  // A line laid along the skin through `fas` ([f, right-side angle] each), cut where it crosses the
  // doorway's edge: what's on the door swings with it, and the rest stays on the body.
  function onDoor(name, side, fas, r, paint, { o = 0.004, sides = 5, sh = 0.5, role = 'nacelle' } = {}) {
    const A = (a) => (side === 'left' ? 180 - a : a), dense = [];
    fas.forEach((p, i) => {
      if (!i) { dense.push(p); return; }
      const q = fas[i - 1], n = Math.max(1, Math.ceil(Math.hypot((p[0] - q[0]) / 0.004, (p[1] - q[1]) / 1)));
      for (let k = 1; k <= n; k++) dense.push([lerp(q[0], p[0], k / n), lerp(q[1], p[1], k / n)]);
    });
    const runs = [];
    for (const p of dense) {
      const on = WAY.has(p[0], p[1]), L = runs[runs.length - 1];
      if (L && L.on === on) L.pts.push(p); else runs.push({ on, pts: [p] });
    }
    // Back to about as many points as were asked for: straight runs of a curve need no more.
    const thin = (pts) => { const k = Math.max(1, Math.round(pts.length / Math.max(2, Math.ceil(pts.length / dense.length * fas.length)))); return pts.filter((_, i) => i % k === 0 || i === pts.length - 1); };
    return runs.filter((L) => L.pts.length > 2).map((L) => tube(name + (L.on ? ' on the door (' : ' (') + side + ')', thin(L.pts).map(([f, a]) => at(f, A(a), o)), r,
      { role, paint, sh, sides, ...FINE, ...(L.on ? { anim: doorAnim(side) } : null) }));
  }
  function doors({ handleF, extras } = {}) {
    return LR((A, side, sg) => {
      const seam = (name, pts) => tube(name + ' (' + side + ')', pts, 0.0026, { role: 'nacelle', paint: 'seam', sh: 0.4, sides: 4, ...FINE });
      const H = doorHinge(A, sg);
      // The pull: at the edge away from the hinge, where your hand finds it.
      const hf = handleF ?? (DR.hinge === 'rear' ? DR.f[1] - 0.05 : DR.hinge === 'roof' || DR.hinge === 'scissor' ? DR.f[1] - 0.045 : DR.f[0] + 0.05);
      return [
        seam('door seam', WAY.outline(0.005).map(([f, a]) => at(f, A(a), 0.0026))),
        ...H.knuckles.map(([f, a]) => tube('door hinge (' + side + ')', [at(f, A(a - 3), 0.003), at(f, A(a + 3), 0.006)], 0.007, { role: 'nacelle', paint: 'metal', sh: 0.8, sides: 6, ...FINE })),
        // The edge of the hole: the thickness of the body between its skin and the cabin's lining.
        poly('door jamb (' + side + ')', rim(WAY.outline(), A, 0.0004, -WALL, { paint: 'seam', sh: 0.75 }), FINE),
        // Far off the cabin isn't drawn (windshield.js carCabin puts the real one in near you), so a dark
        // board stands in the hole in its place.
        poly('door aperture (' + side + ')', holeCells().map(([f0, f1, a0, a1]) => quad(at(f1, A(a0), -0.003), at(f0, A(a0), -0.003), at(f0, A(a1), -0.003), at(f1, A(a1), -0.003), { paint: 'interior', sh: 0.12 })),
          { ...FINE, whenNot: 'cabin' }),
        poly('door leaf (' + side + ')', [
          ...leaf(A),
          ...rim(WAY.outline(0.003), A, 0.0034, -WALL, { paint: 'hull', sh: 0.5 }),
          ...patch([hf - 0.02, hf + 0.02], range(A(SG.a[0] - 9), A(SG.a[0] - 5), 1), { paint: 'metal', sh: 0.9 }, 0.0052),
          ...(extras ? extras(A, side, sg) : []),
        ], { ...FINE, anim: doorAnim(side) }),
      ];
    });
  }
  // How thick the body is at the doorway: the cockpit's lining stands this far in (interior-hovercar-kit.js WALL_M).
  const WALL = 0.03 * modelLength() / C.lengthM;
  function modelLength() { return ST[0].f - ST[ST.length - 1].f; }
  // A strip round an outline, from `o0` off the skin to `o1`.
  const rim = (fas, A, o0, o1, extra) => fas.slice(1).map(([f, a], i) => { const [g, b] = fas[i]; return quad(at(g, A(b), o0), at(f, A(a), o0), at(f, A(a), o1), at(g, A(b), o1), extra); });
  // The doorway as a grid of [f0, f1, a0, a1], cut on every line that matters: its own edges (grown by
  // `by`), the loft's stations, its faces and the edges of the glass.
  function holeCells(by = 0) {
    const g = by * 60, out = [];
    const cell = (F, Aa) => {
      const fs = [F[0], ...ST.map((s) => s.f).concat(C.panes().flatMap((p) => p.f)).filter((f) => f > F[0] + 0.004 && f < F[1] - 0.004), F[1]].sort((x, y) => x - y).filter((f, i, l) => !i || f - l[i - 1] > 1e-6);
      const as = [Aa[0]], st = 360 / C.sides;
      for (let a = Math.ceil((Aa[0] + 0.5) / st) * st; a < Aa[1] - 0.5; a += st) as.push(a);
      as.push(Aa[1]);
      for (let i = 0; i < fs.length - 1; i++) for (let j = 0; j < as.length - 1; j++) out.push([fs[i], fs[i + 1], as[j], as[j + 1]]);
    };
    cell([WAY.f[0] - by, WAY.f[1] + by], [WAY.a[0] - g, WAY.a[1] + (WAY.roof ? 0 : g)]);
    if (WAY.roof) cell([WAY.roof.f[0] - by, WAY.roof.f[1] + by], [WAY.a[1], WAY.roof.a + g]);
    return out;
  }
  // The door's own skin: the piece of body cut out of the hole, glazed where the body was glazed.
  function leaf(A, o = 0.0034) {
    if (SG.outline) return holeCells(0.003).flatMap(([f0, f1, a0, a1]) => {
      const c = [[f0, a0], [f1, a0], [f1, a1], [f0, a1]], G = intersectConvex(c, SG.outline), am = (a0 + a1) / 2;
      const face = (P, extra) => ({ p: P3s(P.map(([f, a]) => at(f, A(a), o))), ...extra });
      const hull = { paint: doorPaint(am), sh: R(0.6 + 0.38 * Math.max(0, Math.sin(am * DEG)), 2) };
      return [...(G ? subtractConvex(c, SG.outline) : [c]).map((P) => face(P, hull)), ...(G ? [face(G, { role: 'glass', tint: glassTint, sh: 0.9 })] : [])];
    });
    return holeCells(0.003).map(([f0, f1, a0, a1]) => {
      const am = (a0 + a1) / 2, glass = C.glassAt((f0 + f1) / 2, Math.min(am, WAY.a[1] - 0.5)) && !(WAY.roof && am > WAY.a[1]);
      const extra = glass ? { role: 'glass', tint: glassTint, sh: 0.9 } : { paint: doorPaint(am), sh: R(0.6 + 0.38 * Math.max(0, Math.sin(am * DEG)), 2) };
      return quad(at(f1, A(a0), o), at(f0, A(a0), o), at(f0, A(a1), o), at(f1, A(a1), o), extra);
    });
  }

  // ── The ducts: the wheel arches ────────────────────────────────────────────────
  // Each duct is a ring: an outer wall in the body colour, a dark throat, lips top and bottom, four
  // stator vanes and a motor pod in the middle. The fan itself is a rotor the renderer spins.
  function ductRing(cf, cg, n = 24, wall = 'hull', lip = 'trim') {
    const faces = [];
    const P = (r, a, h) => [cf + Math.cos(a) * r, cg + Math.sin(a) * r, h];
    const lipH = 0.006;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, am = (a0 + a1) / 2;
      const out = [Math.cos(am), Math.sin(am), 0];
      faces.push(faceOut([P(D.rOut, a0, D.h0), P(D.rOut, a1, D.h0), P(D.rOut, a1, D.h1), P(D.rOut, a0, D.h1)], out, { paint: wall, sh: 0.62 + 0.3 * Math.max(0, out[0] * 0.5 + out[1] * 0.3) }));
      faces.push(faceOut([P(D.rIn, a0, D.h0), P(D.rIn, a1, D.h0), P(D.rIn, a1, D.h1), P(D.rIn, a0, D.h1)], [-out[0], -out[1], 0], { paint: 'duct', sh: 0.35 }));
      faces.push(faceOut([P(D.rIn, a0, D.h1), P(D.rIn, a1, D.h1), P(D.rOut, a1, D.h1 + lipH), P(D.rOut, a0, D.h1 + lipH)], [0, 0, 1], { paint: lip, sh: 0.9 }));
      faces.push(faceOut([P(D.rIn, a0, D.h0), P(D.rIn, a1, D.h0), P(D.rOut, a1, D.h0), P(D.rOut, a0, D.h0)], [0, 0, -1], { paint: 'carbon', sh: 0.3 }));
    }
    for (let k = 0; k < 4; k++) {
      const a = (k + 0.5) * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), hv = D.fanH - 0.022;
      const p0 = [cf + ca * 0.03, cg + sa * 0.03], p1 = [cf + ca * D.rIn, cg + sa * D.rIn];
      for (const s of [1, -1]) faces.push(faceOut([[p0[0], p0[1], hv - 0.012], [p1[0], p1[1], hv - 0.012], [p1[0], p1[1], hv + 0.004], [p0[0], p0[1], hv + 0.004]], [-sa * s, ca * s, 0], { paint: 'carbon', sh: 0.45 }));
    }
    return faces;
  }
  // ── The cowl: a faceted collar that stands each duct up off the body ───────────
  // An eight-sided (or `sides`) armoured collar round the ring, chamfered top and bottom, rising
  // `rise` above the duct's own lip, with the throat carried up inside it. It's what gives the fans
  // height and the car its chunk: flat faces and hard edges where the ring alone was a thin round
  // disc. Flats face fore, aft and out (rotated half a side). `th` is how far it stands off the ring.
  function cowlFaces(cf, cg, { rise = 0.05, sides = 8, th = 0.018, bev = 0.012, paint = 'hull', lid = 'trim', under = 'carbon' } = {}) {
    const faces = [], k = 1 / Math.cos(Math.PI / sides);
    const hB = D.h0 - 0.004, hT = D.h1 + rise, rO = (D.rOut + th) * k, rTop = (D.rOut + 0.003) * k;
    const P = (r, a, h) => [cf + Math.cos(a) * r, cg + Math.sin(a) * r, h];
    const ang = (i) => (i + 0.5) / sides * Math.PI * 2;
    for (let i = 0; i < sides; i++) {
      const a0 = ang(i), a1 = ang(i + 1), am = (a0 + a1) / 2, c = Math.cos(am), s = Math.sin(am);
      const lit = 0.6 + 0.32 * Math.max(0, c * 0.5 + s * 0.3);
      faces.push(faceOut([P(rO, a0, hB + bev), P(rO, a1, hB + bev), P(rO, a1, hT - bev), P(rO, a0, hT - bev)], [c, s, 0], { paint, sh: lit }));
      faces.push(faceOut([P(rO, a0, hT - bev), P(rO, a1, hT - bev), P(rTop, a1, hT), P(rTop, a0, hT)], [c * 0.7, s * 0.7, 0.7], { paint, sh: Math.min(1, lit + 0.14) }));
      faces.push(faceOut([P(rO, a0, hB + bev), P(rO, a1, hB + bev), P(rTop, a1, hB), P(rTop, a0, hB)], [c * 0.7, s * 0.7, -0.7], { paint: under, sh: 0.32 }));
      // The lid: a flat ring from the chamfer's edge in to the throat, and the throat carried up.
      faces.push(faceOut([P(rTop, a0, hT), P(rTop, a1, hT), P(D.rIn, a1, hT), P(D.rIn, a0, hT)], [0, 0, 1], { paint: lid, sh: 0.9 }));
      faces.push(faceOut([P(D.rIn, a0, D.h1), P(D.rIn, a1, D.h1), P(D.rIn, a1, hT), P(D.rIn, a0, hT)], [-c, -s, 0], { paint: 'duct', sh: 0.3 }));
      faces.push(faceOut([P(rTop, a0, hB), P(rTop, a1, hB), P(D.rIn, a1, hB), P(D.rIn, a0, hB)], [0, 0, -1], { paint: under, sh: 0.28 }));
    }
    // Four bolt heads on the lid, at the flats fore, aft and either side.
    for (let q = 0; q < 4; q++) {
      const a = q * Math.PI / 2, rb = (D.rIn + rTop) / 2, b = P(rb, a, hT + 0.0015), e = 0.0055;
      faces.push(faceOut([[b[0] - e, b[1] - e, b[2]], [b[0] + e, b[1] - e, b[2]], [b[0] + e, b[1] + e, b[2]], [b[0] - e, b[1] + e, b[2]]], [0, 0, 1], { paint: 'metal', sh: 0.95 }));
    }
    return faces;
  }
  // `archLight`: the LED round each arch's outer edge. `arms`: the faired arm that carries each duct
  // off the body, from `armG` on the flank.
  // `cowl`: options for cowlFaces, or false for the bare ring.
  function ducts({ wall = 'hull', lip = 'trim', archLight = true, arms = true, armG = 0.17, armChord = 0.17, cowl = {} } = {}) {
    const lift = cowl ? (cowl.rise ?? 0.05) : 0, lr = cowl ? (D.rOut + (cowl.th ?? 0.018)) * 1.085 : D.rOut + 0.002;
    return mirror('ducts', D.at.flatMap(([f, g], i) => {
      const nm = i ? 'rear' : 'front';
      const out = [
        poly(nm + ' duct', ductRing(f, g, 24, wall, lip), FINE),
        ...(cowl ? [poly(nm + ' cowl', cowlFaces(f, g, { paint: wall, lid: lip, ...cowl }), FINE)] : []),
        { kind: 'drum', name: nm + ' fan motor', f, g, r: 0.03, n: 14, z: [R(D.fanH - 0.03), R(D.fanH - 0.004)], role: 'nacelle', paint: 'metal', sh: { base: 0.6, alt: 0.12 }, bottom: { sh: 0.35 }, ...FINE },
        { kind: 'drum', name: nm + ' spinner', f, g, r: 0.018, n: 12, z: [R(D.fanH - 0.004), R(D.fanH + 0.008)], role: 'nacelle', paint: lip, sh: { base: 0.85 }, top: { sh: 1 }, ...FINE },
      ];
      if (archLight) out.push(tube(nm + ' arch light', range(-70, 70, 10).map((d) => [f + Math.cos((d + (i ? 180 : 0)) * DEG) * lr, g + Math.sin((d + (i ? 180 : 0)) * DEG) * lr, D.h1 + lift - 0.022]), 0.004, { role: 'nacelle', paint: 'led', sh: 1, sides: 5, ...FINE }));
      if (arms) out.push({ kind: 'faired', name: nm + ' arch arm', pts: P3s([[f, armG, -0.07], [f, g - D.rIn + 0.004, -0.072]]), chord: armChord, th: 0.05, role: 'strut', sh: 0.72, paint: wall, ...FINE });
      return out;
    }));
  }
  // Four fans, diagonal pairs turning the same way, and the pusher on its own axis: it turns with
  // forward drive (the cockpit integrates `pushAng` and `push`), not with the lift fans.
  function rotors({ blades = 7, pusherBlades = 9, ring = true } = {}) {
    const out = [];
    for (const [f, g] of D.at) for (const s of [1, -1]) {
      const r = { at: [f, R(s * g), D.fanH], plane: 'h', r: D.fanR, blades, lead: 0.6, spinMul: 2.6, phase: R((f + s * g) * 3.1) };
      if (s * (f > 0 ? 1 : -1) < 0) r.dir = -1;
      if (!ring) r.ring = false;   // a fan with bodywork over it
      out.push(r);
    }
    out.push({ at: [R(C.pusher.f - 0.02), 0, C.pusher.h], plane: 'fore', r: C.pusher.r, blades: pusherBlades, lead: 0.5, run: 'push', angle: 'pushAng' });
    return out;
  }
  // The pusher's ring, faced aft.
  function pusherDuct(paint = 'carbon') {
    const PU = C.pusher;
    return poly('pusher duct', range(0, 340, 17).flatMap((d) => {
      const a0 = d * DEG, a1 = (d + 20) * DEG, Pp = (r, a, f) => [f, Math.cos(a) * r, PU.h + Math.sin(a) * r];
      return [
        faceOut([Pp(PU.r + 0.012, a0, PU.f + 0.01), Pp(PU.r + 0.012, a1, PU.f + 0.01), Pp(PU.r + 0.012, a1, PU.f - 0.035), Pp(PU.r + 0.012, a0, PU.f - 0.035)], [0, Math.cos((d + 10) * DEG), Math.sin((d + 10) * DEG)], { paint, sh: 0.6 }),
        faceOut([Pp(PU.r, a0, PU.f - 0.035), Pp(PU.r, a1, PU.f - 0.035), Pp(PU.r + 0.012, a1, PU.f - 0.035), Pp(PU.r + 0.012, a0, PU.f - 0.035)], [-1, 0, 0], { paint: 'metal', sh: 0.7 }),
      ];
    }), FINE);
  }

  // ── The yaw thrusters ──────────────────────────────────────────────────────────
  // Four small jets on the flanks, a pair at the nose and a pair at the tail. Yawing left fires the
  // front-right and the rear-left (`yawL`), right the other two (`yawR`). A nozzle is a dark-throated
  // ring on the skin; its plume is a hot cone parked inside the body that slides out of the nozzle as
  // its channel rises (cockpit.js classAnim), so a still model shows none.
  const JET_L = 0.12, JET_N = 12;
  // `skinAt(f, side)` is [f, g, h] on whatever skin the jet stands in, for a car whose flank isn't the body's.
  function jet(name, fj, side, ch, skinAt, JET_R = 0.016) {
    const sg = side, sk = skinAt ? skinAt(fj, side) : at(fj, side > 0 ? 0 : 180), g0 = sk[1], h0 = sk[2];
    const ringAt = (g, r) => Array.from({ length: JET_N }, (_, k) => { const a = k / JET_N * Math.PI * 2; return [fj + Math.cos(a) * r, g, h0 + Math.sin(a) * r]; });
    const out = [0, sg, 0];
    const inner = ringAt(g0 - sg * 0.004, JET_R * 1.15), outer = ringAt(g0 + sg * 0.008, JET_R * 1.15), lip = ringAt(g0 + sg * 0.008, JET_R * 0.75);
    const nozzle = [];
    for (let k = 0; k < JET_N; k++) {
      const j = (k + 1) % JET_N, mid = [Math.cos((k + 0.5) / JET_N * Math.PI * 2), 0, Math.sin((k + 0.5) / JET_N * Math.PI * 2)];
      nozzle.push(faceOut([inner[k], inner[j], outer[j], outer[k]], mid, { paint: 'metal', sh: 0.7 }));
      nozzle.push(faceOut([outer[k], outer[j], lip[j], lip[k]], out, { paint: 'carbon', sh: 0.3 }));
    }
    nozzle.push(faceOut(lip.slice(), out, { paint: 'duct', sh: 0.15 }));
    const travel = JET_L + 0.012, root = ringAt(g0 - sg * travel, JET_R * 0.85), tip = [fj, g0 - sg * travel + sg * JET_L, h0];
    const plume = [];
    for (let k = 0; k < JET_N; k++) {
      const j = (k + 1) % JET_N, mid = [Math.cos((k + 0.5) / JET_N * Math.PI * 2), sg * 0.2, Math.sin((k + 0.5) / JET_N * Math.PI * 2)];
      plume.push(faceOut([root[k], root[j], tip], mid, { paint: 'jet', sh: 1 }));
    }
    return [poly(name + ' nozzle', nozzle, FINE), poly(name + ' plume', plume, { ...FINE, anim: { ch, slide: [0, R(sg * travel), 0], def: 0 } })];
  }
  const jets = (fFront, fRear, skinAt, r) => [
    ...jet('front right jet', fFront, 1, 'yawL', skinAt, r), ...jet('rear left jet', fRear, -1, 'yawL', skinAt, r),
    ...jet('front left jet', fFront, -1, 'yawR', skinAt, r), ...jet('rear right jet', fRear, 1, 'yawR', skinAt, r),
  ];

  // ── The feet: three legs with mag-lock pucks ───────────────────────────────────
  // A leg is two tubes, a sleeve and the rod in it. In the air the rod slides up into the sleeve
  // (`legs`, 0 stood on them and 1 folded: cockpit.js classAnim, windshield.js for a parked car).
  function feet() { return legs(C); }

  // ── The cabin seen through the glass: two seats, a dash, the wheel, the tunnel ──
  // Near you the car's own cockpit is drawn in their place (windshield.js carCabin, the `cabin` channel).
  function cabinInside({ dashF, dashH, wheelR = 0.05 } = {}) {
    const I = C.inside, out = [], FINE = { minDetail: 1, whenNot: 'cabin' };
    for (const g of [I.seatG, -I.seatG]) out.push(poly('seat', [...boxAt([I.eyeF + 0.06, g, I.floorH + 0.05], [0.13, 0.11, 0.03], { paint: 'seat' }), ...boxAt([I.eyeF - 0.03, g, I.floorH + 0.14], [0.03, 0.11, 0.18], { paint: 'seat' })], FINE));
    out.push(poly('dash', boxAt([dashF, 0, dashH], [0.06, 0.38, 0.04], { paint: 'interior' }), FINE));
    out.push(poly('wheel', [discAt([dashF - 0.05, I.seatG, dashH + 0.025], wheelR, [-0.9, 0, 0.44], 12, { paint: 'carbon' })], FINE));
    out.push(poly('tunnel', boxAt([(dashF + I.eyeF) / 2, 0, I.floorH + 0.03], [dashF - I.eyeF + 0.1, 0.06, 0.06], { paint: 'interior' }), FINE));
    return out;
  }

  // ── The coarse body, for range ─────────────────────────────────────────────────
  function coarse({ idx, glassAt = [], glassK = [2, 3, 4], capFore, capAft = { kind: 'flat' }, farDucts = true }) {
    return [
      { kind: 'loft', name: 'body (far)', role: 'body', section: 'super', sides: 14, paint: 'hull', ...COARSE,
        stations: idx.map((i) => ST[i]).map((s) => ({ f: s.f, rg: s.rg, rvT: s.rvT, rvB: s.rvB, cz: s.cz, boxy: s.boxy })),
        capFore, capAft, regions: glassAt.length ? [{ at: glassAt, k: glassK, role: 'glass', tint: glassTint }] : [] },
      ...(!farDucts ? [] : [mirror('ducts (far)', D.at.map(([f, g], i) => ({ kind: 'drum', name: (i ? 'rear' : 'front') + ' duct (far)', f, g, r: D.rOut + 0.018, n: 8, z: [D.h0, R(D.h1 + 0.05)], role: 'nacelle', paint: 'hull', sh: { base: 0.62, alt: 0.12 }, top: { sh: 0.3 }, ...COARSE })))]),
    ];
  }

  // The nav lamps every car carries: red left, green right on the front arches, and a white strobe.
  const navLamps = (strobeAt) => [
    { at: [D.at[0][0] + D.rOut * 0.6, -(D.at[0][1] + D.rOut * 0.8), D.h1 - 0.01], n: [0, -1, 0], rgb: '255,55,55', kind: 'steady' },
    { at: [D.at[0][0] + D.rOut * 0.6, D.at[0][1] + D.rOut * 0.8, D.h1 - 0.01], n: [0, 1, 0], rgb: '60,255,95', kind: 'steady' },
    { at: strobeAt, n: [-1, 0, 0], rgb: '255,255,255', kind: 'strobe' },
  ];

  // Validate, check the doors open outward, write the file and say how big it is.
  function finish(doc) {
    const v = validateMesh(doc.params, doc.id);
    if (v.errors.length) { console.log('ERRORS', v.errors.slice(0, 12)); process.exit(1); }
    if (v.warnings?.length) console.log('warnings', v.warnings.slice(0, 8));
    const near = compileMesh(doc.params, { detail: 1 }).faces, far = compileMesh(doc.params, { detail: 0 }).faces;
    for (const sg of [1, -1]) {
      const leaf = near.filter((f) => f.anim && f.anim.or === 'door' && f.anim.ang && f.p.every((q) => q[1] * sg > 0));
      let dg = 0, dh = 0, n = 0;
      for (const f of leaf) { const q = animFacePoints(f, { door: 1 }); f.p.forEach((p, i) => { dg += (q[i][1] - p[1]) * sg; dh += q[i][2] - p[2]; n++; }); }
      const good = DR.hinge === 'scissor' || DR.hinge === 'roof' ? dh > 0 : dg > 0;
      if (!n || !good) { console.log('ERROR: the ' + (sg > 0 ? 'right' : 'left') + ' door opens into the car (' + n + ' points, out ' + (dg / (n || 1)).toFixed(3) + ', up ' + (dh / (n || 1)).toFixed(3) + ')'); process.exit(1); }
    }
    let f0 = Infinity, f1 = -Infinity, g1 = 0, h0 = Infinity, h1 = -Infinity;
    for (const f of near) { if (f.role === 'rotor') continue; for (const q of f.p) { f0 = Math.min(f0, q[0]); f1 = Math.max(f1, q[0]); g1 = Math.max(g1, Math.abs(q[1])); h0 = Math.min(h0, q[2]); h1 = Math.max(h1, q[2]); } }
    const m = C.lengthM / (f1 - f0);
    writeFileSync(new URL('../../../content/vehicle_models/mesh_' + doc.id + '.json', import.meta.url), formatMesh(doc));
    console.log('mesh_' + doc.id + '.json:', near.length, 'faces near,', far.length, 'far;', C.lengthM.toFixed(2) + ' m long, ' + (2 * g1 * m).toFixed(2) + ' wide, ' + ((h1 - h0) * m).toFixed(2) + ' tall');
  }

  return { onDoor, doorAnim, cutDoorways, at, bandsIn, patch, patchIn, alongF, roundF, LR, FR, body, glassFrame, mirrors, doors, ductRing, ducts, rotors, pusherDuct, jets, feet, cabinInside, coarse, navLamps, finish };
}
