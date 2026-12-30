// The Wildblood war party: writes content/vehicle_models/mesh_column*.json, eight files.
//
//   node scripts/shapes/concepts/wildblood-column.mjs
//   then: npm run vehicles:bake
//
// Nine vehicles off seven meshes and a pole, drawn by plugins/column as contacts of class `column`
// (docs/proposals/scarletwastes-rebuild.md, Part 2). The variant picks the mesh, and each has an outline
// of its own at ten tiles, which is the first thing asked of a new one:
//
// - THE HOWL (`column`, variant `howl`): two chassis with a crashed freighter thrown up over them, tusks,
//   a mast. The tallest thing on the road.
// - THE SLAKE CART (`column_cart`): the water, under a hedge of spikes, a gibbet over the back.
// - THE DRUM TRUCK (`column_drum`): a flat face with a fan of horns standing over it.
// - THE HUNTERS (`column_hunter`): low, wide, all points.
// - THE POLE TRUCKS (`column_pole`), and `column_polerider`, the pole and the rider on it, which the
//   renderer stands in the truck's two sockets and sways.
// - THE HOUND-RUNNER (`column_runner`): a V-twin and the dogs' cage.
// - THE SCOUT (`column_bike`): a bike with three whips and rags on them.
//
// ⚠ NO WORDS ANYWHERE. The region carries no lettering (building-styles.md §3.3), and that holds on
// the rigs: hood tallies and ash handprints, never a stencil. A tally counts changes, not kills: a
// stroke is a Gift, a ring is a Lesson. The headlamps in the masks' eyes are the one exception to the
// region's fire-only light, and §3.3 says so.
//
// ⚠ BONES, NEVER BODIES. Skulls, skeletons in cages, masks. Nobody dead who still looks like somebody. The skull and
// the ways a skeleton sits are client/shared/bones-form.js, the same ones the Thornwarren's buildings carry.
//
// ⚠ THIS OVERWRITES THE JSON. Edit this file, not the meshes in the Modelshop. How long each rig is and
// where its stacks, burners and pole sockets stand is client/shared/column-rigs.js, which the smoke and
// flame are drawn from: move one there. A mesh that has drifted off its length fails here.
//
// Frame: f fore, g right, h up. Everything is authored in METRES with the tyres on h = 0, and one
// group at the top scales it to mesh units at 7.2 m a unit, the podracer's (the ground seats' metre),
// so `classFacts` matches hers. Every tyre is on h = 0 because the renderer rests a ground contact by
// its CLASS mesh's lowest point (contactBaseWz), which is the Howl's.
//
// Small things (crews, tallies, bars, chains) are `minDetail: 1`, so the far LOD is the vehicle's mass
// alone. A spike on the outline isn't small.
import { writeFileSync } from 'node:fs';
import { R, group } from '../fw-meshes/lib.mjs';
import { COLUMN_RIGS, POLE_RIDER, RIG_M_PER_UNIT } from '../../../client/shared/column-rigs.js';
import { JAW_FACES, POSES, SKULL_FACES, SKULL_FORMS, SOCKET_RIM } from '../../../client/shared/bones-form.js';
const { compileMesh, formatMesh, meshStats, validateMesh } = await import('../../../client/shared/vehicle-mesh.js');

const M_PER_UNIT = RIG_M_PER_UNIT;
const S = 1 / M_PER_UNIT;
const DEG = Math.PI / 180;

// ── Paint ─────────────────────────────────────────────────────────────────────
// The canvas palette: ink, bone, dust, rust, redrock, rotgas and Halcyon blue, plus the working
// colours of a scrapyard rig. All `fixed`: a livery booth never repaints a Wildblood rig.
const slot = (rgb, mat = 'matte', tex = 'paint') => ({ rgb, livery: 'fixed', mat, tex });
const PAINTS = {
  rust: slot([196, 80, 30]),
  rust2: slot([156, 63, 26], 'matte', 'cast'),
  char: slot([64, 55, 50]),
  iron: slot([97, 88, 79], 'matte', 'cast'),
  grey: slot([134, 125, 108]),
  tank: slot([142, 134, 118], 'satin'),
  blue: slot([62, 143, 176], 'satin'),
  bone: slot([239, 230, 210], 'matte', 'plastic'),
  bone2: slot([217, 205, 178], 'matte', 'plastic'),
  ink: slot([42, 36, 34]),
  ash: slot([42, 34, 32]),
  metal: slot([62, 55, 51], 'matte', 'cast'),
  steel: slot([122, 114, 104], 'satin', 'brushed'),
  exhaust: slot([80, 70, 62], 'exhaust', 'cast'),
  olive: slot([111, 116, 79]),
  rotgas: slot([138, 143, 106], 'matte', 'leather'),
  wood: slot([122, 82, 54], 'matte', 'wood'),
  leather: slot([138, 96, 70], 'matte', 'leather'),
  trouser: slot([58, 46, 42], 'matte', 'fabric'),
  quilt: slot([168, 112, 90], 'matte', 'fabric'),
  skin: slot([217, 162, 122], 'matte', 'leather'),
  tyre: slot([43, 38, 38], 'rubber', 'rubber'),
  glass: slot([30, 42, 49], 'glass', 'plastic'),
  vial: slot([150, 190, 196], 'glass', 'plastic'),
  lamp: slot([255, 214, 150], 'chrome', 'plastic'),
  tooth: slot([214, 192, 142], 'matte', 'plastic'),
};

// ── Geometry helpers, all in metres ───────────────────────────────────────────
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => mul(a, 1 / (len(a) || 1));
const mix = (a, b, t) => add(mul(a, 1 - t), mul(b, t));
const mean = (pts) => mul(pts.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / pts.length);
const flipG = (p) => [p[0], -p[1], p[2]];
// Newell's normal, the one derivedShade reads.
function newell(pts) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [nx, ny, nz];
}
// Roll about f, pitch about g (nose up is positive, so a rider leaning forward is negative), yaw about
// h: applyXf's order, about a centre.
function rotor(rot, c = [0, 0, 0]) {
  const [rr, rp, ry] = (rot || [0, 0, 0]).map((d) => d * DEG);
  const cr = Math.cos(rr), sr = Math.sin(rr), cp = Math.cos(rp), sp = Math.sin(rp), cy = Math.cos(ry), sy = Math.sin(ry);
  return (v) => {
    let f = v[0] - c[0], g = v[1] - c[1], h = v[2] - c[2];
    [g, h] = [g * cr - h * sr, g * sr + h * cr];
    [f, h] = [f * cp - h * sp, f * sp + h * cp];
    [f, g] = [f * cy - g * sy, f * sy + g * cy];
    return [f + c[0], g + c[1], h + c[2]];
  };
}
// The same scrap every run: a seeded generator, so a rebuild with nothing changed is the same bytes.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const extra = (o) => {
  const e = {};
  if (o.paint) e.paint = o.paint;
  if (o.md != null) e.minDetail = o.md;
  return e;
};
// ⚠ PRIMITIVES, NOT FACES. Written out as faces the first three rigs added 915 KB to vehicle-meshes.js,
// which every 3-D seat downloads. A `skin` is a grid of points on one line: a rotated box is 24 numbers
// where six faces were 72 and their keys, so a spike, a plate, a tusk or a torso is about 200 bytes.
//
// `rows` are rings of points. A closed skin is wound away from its own middle, an open one towards `out`;
// both are measured here and never assumed, so no caller has to think about which way round it wrote them.
const quad = (r, i, k, j) => [r[i][k], r[i][j], r[i + 1][j], r[i + 1][k]];
function sk(name, rows, o = {}) {
  const dp = o.fine ? 3 : 2, open = !!o.out;
  let s = 0;
  for (let i = 0; i + 1 < rows.length; i++) {
    const nc = rows[i].length, mid = mean([mean(rows[i]), mean(rows[i + 1])]);
    for (let k = 0; k < (open ? nc - 1 : nc); k++) { const q = quad(rows, i, k, (k + 1) % nc); s += dot(newell(q), open ? o.out : sub(mean(q), mid)); }
  }
  const p = { kind: 'skin', name, rows: rows.map((r) => r.flat().map((x) => R(x, dp))) };
  if (!open) p.closed = 1;
  if (o.caps) p.caps = 1;
  if (s < 0) p.flip = 1;
  if (o.role) p.role = o.role;
  if (o.sh) p.sh = o.sh;
  return { ...p, ...extra(o) };
}
// A box at centre c, [length f, width g, height h]. Upright it's the mesh's own block; turned, a skin.
function box(name, c, [L, W, H], o = {}) {
  if (!o.rot) {
    const b = { kind: 'box', name, f: [R(c[0] - L / 2, 3), R(c[0] + L / 2, 3)], w: R(W / 2, 3), z: [R(c[2] - H / 2, 3), R(c[2] + H / 2, 3)] };
    if (c[1]) b.g = R(c[1], 3);
    if (o.role) b.role = o.role;
    return { ...b, ...extra(o) };
  }
  const X = rotor(o.rot, c), v = (a, b, d) => X([c[0] + a * L / 2, c[1] + b * W / 2, c[2] + d * H / 2]);
  return sk(name, [-1, 1].map((a) => [v(a, -1, -1), v(a, 1, -1), v(a, 1, 1), v(a, -1, 1)]), { ...o, caps: 1 });
}
// A profile of [f, h] corners swept across g0..g1. The corners go round in order, and the caps want it convex.
const prism = (name, prof, g0, g1, o = {}) => sk(name, [g0, g1].map((g) => prof.map(([f, h]) => [f, g, h])), { ...o, caps: 1 });
// A round pipe along two or more points: the mesh's `tube`, closed at each end unless `open`.
function cyl(name, a, b, r, o = {}) { return pipe(name, [a, b], r, o); }
function pipe(name, pts, r, o = {}) {
  const t = { kind: 'tube', name, pts: pts.map((p) => p.map((x) => R(x, 3))), r: R(r, 3), sides: o.n || 6, role: o.role || 'body', sh: o.sh ?? 0.7 };
  if (!o.open && pts.length === 2) t.caps = 1;
  return { ...t, ...extra(o) };
}
// A frame square to `dir`: two unit vectors across it.
function across(dir) {
  const d = unit(dir), u = unit(cross(d, Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  return [u, cross(d, u)];
}
const ringAt = (c, dir, r, n, turn = 0.5) => { const [u, w] = across(dir); return Array.from({ length: n }, (_, i) => { const t = (i + turn) / n * Math.PI * 2; return add(c, add(mul(u, Math.cos(t) * r), mul(w, Math.sin(t) * r))); }); };
// A spike, three-sided unless it's near the eye: a ring and a point.
function spike(name, base, dir, r, l, o = {}) {
  const d = unit(dir), n = o.n || 3, a = add(base, mul(d, l));
  return sk(name, [ringAt(base, d, r, n), Array(n).fill(a)], { ...o, fine: l < 0.5 });
}
// A tapering curve through points: a tusk, a horn, a claw. `rs` is the radius at each point.
function horn(name, pts, rs, o = {}) {
  const n = o.n || 5;
  // Every ring uses the FIRST ring's own sense of across, carried along, so the skin never twists.
  let [u] = across(sub(pts[1], pts[0]));
  const rows = pts.map((p, i) => {
    const d = unit(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]));
    u = unit(sub(u, mul(d, dot(u, d)))); const w = cross(d, u);
    return Array.from({ length: n }, (_, k) => { const t = (k + 0.5) / n * Math.PI * 2; return add(p, add(mul(u, Math.cos(t) * rs[i]), mul(w, Math.sin(t) * rs[i]))); });
  });
  return sk(name, rows, { ...o, fine: rs[0] < 0.1 });
}
// A chain between two points, hanging.
function chain(name, a, b, sag, o = {}) {
  const pts = [], n = o.k || 6;
  for (let i = 0; i <= n; i++) { const t = i / n; const p = mix(a, b, t); pts.push([p[0], p[1], p[2] - sag * 4 * t * (1 - t)]); }
  return { ...pipe(name, pts, o.r || 0.04, { n: 3, sh: 0.5, paint: o.paint || 'metal' }), minDetail: 1 };
}
const both = (name, parts, o = {}) => ({ kind: 'mirror', name, parts, ...extra(o) });
// Flat marks on a surface, one face each, all in one part: tally strokes, handprints, the ash crosses.
// `n` is the way the surface faces ('+g', '-g'); `w` runs along f, `t` up it, `tilt` turns it, degrees.
function marks(name, items, o = {}) {
  const faces = items.map(({ c, n, w, t, tilt = 0 }) => {
    const s = n[0] === '-' ? -1 : 1, ca = Math.cos(tilt * DEG), sa = Math.sin(tilt * DEG);
    const P = (a, b) => [c[0] + a * w / 2 * ca - b * t / 2 * sa, c[1], c[2] + a * w / 2 * sa + b * t / 2 * ca];
    let p = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)];
    if (newell(p)[1] * s < 0) p = p.reverse();
    return { role: 'body', p: p.map((q) => q.map((x) => R(x, 3))) };
  });
  return { kind: 'poly', name, faces, ...extra(o) };
}

// ── Shared props ──────────────────────────────────────────────────────────────
// A skull s metres tall, facing +f turned by `yaw`: the bones of bones-form.js, half of it written out and mirrored.
// Up close (`md: 0`, or over half a metre) the sockets are pits; a small one's are painted on.
function skull(name, c, s = 0.22, yaw = 0, o = {}) {
  const F = SKULL_FORMS.person, S = F.pts, h = s * 0.44, near = o.md === 0 || s > 0.5, r = rng(Math.round((c[0] * 7 + c[1] * 13 + c[2] * 5) * 40));
  const at = ([x, y, z]) => [y * h, x * h, (z - 0.3) * h], core = at([0, 0, 0.6]), dp = s < 0.6 ? 3 : 2;
  // wound away from `from`, so no list of points has to know which way round it goes
  const f = (pts, from = core, out = null) => { const q = pts.map(at), n = newell(q), d = out || sub(mean(q), from); return { role: 'body', p: (dot(n, d) < 0 ? q.reverse() : q).map((p) => p.map((x) => R(x, dp))) }; };
  const by = { bone: [], stain: [], dark: [], tooth: [] }, fwd = [1, 0, 0];
  for (const [tone, ...names] of [...SKULL_FACES, ...JAW_FACES]) by[tone].push(f(names.map((k) => S[k])));
  const rim = SOCKET_RIM.map((k) => S[k]), m = [0, 1, 2].map((a) => rim.reduce((q, v) => q + v[a] / 6, 0)), deep = rim.map((q) => [m[0] + (q[0] - m[0]) * 0.6, m[1] + (q[1] - m[1]) * 0.4 - F.pit, m[2] + (q[2] - m[2]) * 0.6]);
  if (near) { for (let i = 0; i < 6; i++) { const q = (i + 1) % 6, W = [rim[i], rim[q], deep[q], deep[i]], mm = mean(W.map(at)); by.dark.push(f(W, core, sub(at(m), mm))); } by.dark.push(f(deep, core, fwd)); } else by.dark.push(f(rim.map((q) => [q[0], q[1] - 0.08, q[2]]), core, fwd));
  by.dark.push(f(['nc', 'nt', 'no', 'nb'].map((k) => [S[k][0], S[k][1] - 0.05, S[k][2]]), core, fwd));
  const tooth = ([u, v, l, w], g, k) => { const L = (l === 'F' ? F.fang * 1.3 : l) * (0.75 + 0.5 * r()) * k; by.tooth.push(f([[u - w / 2, v + 0.02, g], [u + w / 2, v, g], [u + w * 0.15, v + 0.05, g - L], [u - w * 0.15, v + 0.05, g - L]], core, fwd)); };
  F.upper.slice(0, near ? 4 : 3).forEach((t) => tooth(t, F.gumUp, 1)); F.lower.slice(0, near ? 3 : 2).forEach((t) => tooth(t, F.gumLow, -0.9));
  const [w0, y0, z0, w1, z1] = F.throat, part = (k, paint) => ({ kind: 'poly', name: name + '_' + k, faces: by[k], paint });
  return group(name, [both(name + '_h', [part('bone', 'bone'), part('stain', 'bone2'), part('dark', 'ash'), part('tooth', 'tooth')]),
    { kind: 'poly', name: name + '_th', faces: [f([[-w0, y0, z0], [w0, y0, z0], [w1, y0, z1], [-w1, y0, z1]], core, fwd)], paint: 'ash' }],
  { xf: { t: c.map((x) => R(x, 3)), r: [0, o.nod || 0, yaw] }, minDetail: o.md ?? 1 });
}
// What was in the cage: a skeleton sitting how it stopped, one of the six POSES. `c` is the middle of the floor, `s`
// their size, [L, W, H] the cage, so a hand can still be round a bar. Bones, never a body.
function skeleton(name, c, s, [L, W, H], which, yaw = 0) {
  const Q = POSES[which]({ bar: (side, z) => [side * W / 2 / s, L / 2 / s - 0.06, z], front: L / 2 / s - 0.476, top: H / s }), P3 = (q) => [q[1] * s, q[0] * s, q[2] * s];
  const J = Object.fromEntries(Object.entries(Q).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, P3(v)]));
  const bone = (k, pts, r, paint = 'bone') => ({ ...pipe(name + '_' + k, pts, r * s, { n: 3, paint }), minDetail: 1 }), on = (a, b, l) => add(b, mul(unit(sub(b, a)), l * s));
  const ax = unit(sub(J.nk, J.sp)), g = unit(sub(J.shR, J.shL)), side = unit(sub(g, mul(ax, dot(g, ax)))), fwd = cross(side, ax), rib = (t, o, d, w, dr) => add(add(add(mix(J.sp, J.nk, t), mul(side, o * w * s)), mul(fwd, d * s)), mul(ax, -dr * s));
  const hL = add(J.pel, mul(side, -0.1 * s)), hR = add(J.pel, mul(side, 0.1 * s)), toe = (a) => add(a, mul(Q.toes ? unit(P3(Q.toes)) : fwd, 0.15 * s)), parts = [
    bone('sp', [J.pel, J.sp, J.ch, J.nk], 0.032, 'bone2'), bone('sh', [J.shL, J.ch, J.shR], 0.02), bone('hp', [add(hL, mul(ax, 0.1 * s)), hL, J.pel, hR, add(hR, mul(ax, 0.1 * s))], 0.035, 'bone2'),
    bone('al', [J.shL, J.eL, J.wL, on(J.eL, J.wL, 0.13)], 0.021), bone('ar', [J.shR, J.eR, J.wR, on(J.eR, J.wR, 0.13)], 0.021), bone('ll', [hL, J.kL, J.aL, toe(J.aL)], 0.027), bone('lr', [hR, J.kR, J.aR, toe(J.aR)], 0.027),
  ];
  for (let i = 0; i < 5; i++) { const t = 0.14 + i * 0.17, w = 0.15 - Math.abs(i - 2) * 0.014; parts.push(bone('r' + i, [rib(t, -0.2, 0.185, w, 0.09), rib(t, -1, 0.1, w, 0.05), rib(t, -0.6, 0, w, 0), rib(t, 0.6, 0, w, 0), rib(t, 1, 0.1, w, 0.05), rib(t, 0.2, 0.185, w, 0.09)], 0.013)); }
  parts.push(skull(name + '_s', [J.sk[0], J.sk[1], J.sk[2] + 0.02 * s], 0.32 * s, Q.head[0] * 57, { nod: Q.head[1] * 57 }));
  return { ...group(name, parts, { xf: { t: c.map((x) => R(x, 2)), r: [0, 0, yaw] } }), minDetail: 1 };
}
// A hanging cage of bars, its top at c. `bones` is who's in it: [turned (a quarter at a time), pose, size, how far along f].
function cage(name, c, [L, W, H], o = {}) {
  const z1 = c[2], z0 = z1 - H, parts = [], hoop = (h) => pipe(name + '_h' + R(h, 2), [[-L, -W], [L, -W], [L, W], [-L, W], [-L, -W]].map(([f, g]) => [c[0] + f / 2, c[1] + g / 2, h]), 0.04, { n: 4, paint: 'metal' });
  parts.push(hoop(z1), hoop(z0), box(name + '_fl', [c[0], c[1], z0], [L, W, 0.05], { paint: 'wood' }));
  for (const f of [-1, 1]) for (const g of [-1, 1]) parts.push(cyl(name + '_p' + f + g, [c[0] + f * L / 2, c[1] + g * W / 2, z0], [c[0] + f * L / 2, c[1] + g * W / 2, z1], 0.035, { n: 4, paint: 'metal' }));
  const nf = Math.round(L / 0.22), nw = Math.round(W / 0.22);
  for (const g of [-1, 1]) for (let i = 1; i < nf; i++) { const f = c[0] - L / 2 + i * L / nf; parts.push(cyl(name + '_b' + g + i, [f, c[1] + g * W / 2, z0], [f, c[1] + g * W / 2, z1], 0.018, { n: 3, paint: 'metal', md: 1 })); }
  for (const f of [-1, 1]) for (let i = 1; i < nw; i++) { const g = c[1] - W / 2 + i * W / nw; parts.push(cyl(name + '_e' + f + i, [c[0] + f * L / 2, g, z0], [c[0] + f * L / 2, g, z1], 0.018, { n: 3, paint: 'metal', md: 1 })); }
  (o.bones || []).forEach(([yaw, pose, s = 0.95, df = 0], i) => parts.push(skeleton(name + '_b' + i, [c[0] + df, c[1], z0 + 0.03], s, yaw % 180 ? [W, L, H] : [L, W, H], pose, yaw)));
  return group(name, parts);
}
// An ash handprint on a face pointing along ±g, fingers up.
function handprint(name, f, g, h, side, s = 1, tilt = 0) {
  const n = side > 0 ? '+g' : '-g', ca = Math.cos(tilt * DEG), sa = Math.sin(tilt * DEG);
  const at = (df, dh) => [f + (df * ca - dh * sa) * s, g, h + (df * sa + dh * ca) * s];
  return marks(name, [{ c: at(0, 0), n, w: 0.11 * s, t: 0.11 * s, tilt },
    ...[-0.042, -0.014, 0.014, 0.042].map((df, i) => ({ c: at(df, 0.1 + (i === 1 || i === 2 ? 0.012 : 0)), n, w: 0.024 * s, t: 0.085 * s, tilt })),
    { c: at(side * 0.07, 0.01), n, w: 0.024 * s, t: 0.07 * s, tilt: tilt + side * 50 }], { paint: 'ash', md: 1 });
}
// The hood tally on a face pointing along ±g: strokes for Gifts, rings for Lessons, rings bigger.
function tally(name, f0, g, h, seq, k = 1) {
  const parts = [], strokes = [], n = g > 0 ? '+g' : '-g';
  let f = f0;
  seq.forEach((m, i) => {
    if (m === '|') { strokes.push({ c: [f, g, h], n, w: 0.05 * k, t: 0.3 * k }); f -= 0.13 * k; return; }
    const r = (m === 'O' ? 0.17 : 0.12) * k; f -= r - 0.03 * k;
    parts.push({ ...pipe(name + '_r' + i, Array.from({ length: 11 }, (_, j) => { const t = j / 10 * Math.PI * 2; return [f + Math.cos(t) * r, g, h + Math.sin(t) * r]; }), 0.03 * k, { n: 3, paint: 'bone', sh: 0.85 }), minDetail: 1 });
    f -= r + 0.1 * k;
  });
  if (strokes.length) parts.push(marks(name + '_strokes', strokes, { paint: 'bone', md: 1 }));
  return group(name, parts);
}
// ── THE MASK ON THE FRONT ─────────────────────────────────────────────────────
// Every rig but the bikes drives at you face first. The face is the skull of bones-form.js stretched over the
// radiator, in bone or in plate, with a painted brow. A small headlamp burns at the back of each socket, so after
// dark what comes down the road is a pair of lights with nothing round them.
function mask(name, c, [w, h, d], o = {}) {
  const F = SKULL_FORMS.person, S = F.pts, gap = o.gape ?? 0.16, y0 = c[2] - h * 0.42, r = rng(Math.round(w * 1000 + c[0] * 70)), bone = (o.paint || 'iron').startsWith('bone');
  // The sculpt, stretched to the rig's front: `d` is how far it stands out, and the back of the head is in the bodywork.
  const at = ([x, y, z]) => [c[0] + d * (Math.max(y, -0.3) - 0.3) / 0.75, c[1] + x * w * 0.52, y0 + (z > 0 ? z * 0.56 : z * (gap + 0.05) / 0.7) * h];
  const core = at([0, -0.2, 0.7]), by = { bone: [], stain: [], dark: [], brow: [] };
  const f = (pts, from = core, out = null) => { const q = pts.map(at), dir = out || sub(mean(q), from); return { role: 'body', p: (dot(newell(q), dir) < 0 ? q.reverse() : q).map((p) => p.map((x) => R(x, 3))) }; };
  for (const [tone, ...names] of [...SKULL_FACES, ...JAW_FACES]) by[names.includes('bm') ? 'brow' : tone].push(f(names.map((k) => S[k])));
  const rim = SOCKET_RIM.map((k) => S[k]), m = [0, 1, 2].map((q) => rim.reduce((v, p) => v + p[q] / 6, 0)), deep = rim.map((q) => [m[0] + (q[0] - m[0]) * 0.62, m[1] - 0.4, m[2] + (q[2] - m[2]) * 0.62]);
  for (let i = 0; i < 6; i++) { const q = (i + 1) % 6, W = [rim[i], rim[q], deep[q], deep[i]]; by.dark.push(f(W, core, sub(at(m), mean(W.map(at))))); }
  by.dark.push(f(deep, core, [1, 0, 0]));
  for (const [i, k] of [['nc', 'nt'], ['nt', 'no'], ['no', 'nb']]) by.dark.push(f([S[i], S[k], F.nose], core, [1, 0, 0]));
  const part = (k, paint) => ({ kind: 'poly', name: name + '_' + k, faces: by[k], paint });
  // A headlamp at the back of each socket, small, so it's a light in a hole and never an eye.
  const e = at([m[0] - 0.04, m[1] - 0.34, m[2] + 0.02]), er = 0.062 * w;
  const parts = [both(name + '_h', [part('bone', o.paint || 'iron'), part('stain', bone ? 'bone2' : 'metal'), part('brow', o.brow || 'rust'), part('dark', 'ink'), cyl(name + '_eye', e, add(e, [0.1 * d, 0, 0]), er, { paint: 'lamp', role: 'window', n: 7 })])];
  parts.push({ kind: 'poly', name: name + '_throat', faces: [f([[-0.5, 0.55, 0.1], [0.5, 0.55, 0.1], [0.44, 0.55, -0.8], [-0.44, 0.55, -0.8]], core, [1, 0, 0])], paint: 'ink' });
  // Teeth: steel and bone, whatever was long enough, and no two alike. The second from each end is a fang.
  const nt = o.teeth ?? 7, gum = (u, z) => at([u * 0.44, 1.1 - 0.34 * u * u, z]);
  for (let i = 0; i < nt; i++) {
    const u = nt > 1 ? i / (nt - 1) * 2 - 1 : 0, fang = i === 1 || i === nt - 2, l = h * (fang ? 0.36 : 0.13 + 0.11 * r());
    parts.push(spike(name + '_up' + i, gum(u, 0.04), [0.14, (r() - 0.5) * 0.2, -1], w * (fang ? 0.055 : 0.042), l, { paint: i % 3 === 1 && !bone ? 'steel' : 'tooth' }));
    if (i < nt - 1) { const ul = u + 1 / (nt - 1); parts.push(spike(name + '_dn' + i, gum(ul * 0.92, -0.72), [0.14, (r() - 0.5) * 0.2, 1], w * 0.04, h * (0.1 + 0.1 * r()), { paint: i % 3 === 2 ? 'steel' : 'tooth' })); }
  }
  return { part: group(name, parts), lamps: [-1, 1].map((k) => [e[0] + 0.12 * d, c[1] + k * (e[1] - c[1]), e[2]]) };
}

// ── The riders ────────────────────────────────────────────────────────────────
// Two bones from a to b, bent towards `way`. A hand past the reach pulls the arm straight.
function bend(a, b, l1, l2, way) {
  const d0 = sub(b, a), d = Math.min(len(d0), l1 + l2 - 0.005), u = unit(d0), x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const w = unit(sub(way, mul(u, dot(way, u))));
  return add(a, add(mul(u, x), mul(w, Math.sqrt(Math.max(0, l1 * l1 - x * x)))));
}
// Somebody masked, on or in a rig. `hip` is the hip point, `hands` [left, right], `feet` the same; the
// torso leans (forward, degrees), rolls and yaws about the hip, and the elbows and knees are worked out.
// Skins and tubes only: about 4 KB, where the first riders were 14.
function person(name, o) {
  const { hip, lean = 12, roll = 0, yaw = 0 } = o, look = o.look ?? 0, md = o.md ?? 1, parts = [];
  const X = rotor([roll, -lean, yaw], hip), T = (f, g, h) => X([hip[0] + f, hip[1] + g, hip[2] + h]);
  const Y = rotor([0, 0, yaw]);
  const oval = (h, rf, rg, f = 0) => Array.from({ length: 6 }, (_, i) => { const t = (i + 0.5) / 6 * Math.PI * 2; return T(f + Math.cos(t) * rf, Math.sin(t) * rg, h); });
  const jk = o.jacket || 'leather', q = { fine: 1 };
  parts.push(sk(name + '_legs', [oval(-0.1, 0.12, 0.17), oval(0.1, 0.13, 0.17)], { ...q, paint: 'trouser', caps: 1 }));
  parts.push(sk(name + '_torso', [oval(0.08, 0.12, 0.16), oval(0.34, 0.16, 0.215, 0.01), oval(0.5, 0.13, 0.24), oval(0.6, 0.06, 0.08, 0.01)], { ...q, paint: jk, caps: 1 }));
  // The head on its own turn, so a rider can look somewhere the chest isn't pointing.
  const hc = T(0.03, 0, 0.75), H = rotor([roll * 0.4, -lean * 0.45, yaw + look], hc), at = (f, g, h) => H([hc[0] + f, hc[1] + g, hc[2] + h]);
  const hr = (h, rf, rg, f = 0) => Array.from({ length: 6 }, (_, i) => { const t = (i + 0.5) / 6 * Math.PI * 2; return at(f + Math.cos(t) * rf, Math.sin(t) * rg, h); });
  parts.push(sk(name + '_head', [hr(-0.17, 0.06, 0.06, -0.02), hr(-0.08, 0.1, 0.085), hr(0.04, 0.12, 0.1), hr(0.12, 0.075, 0.065)], { ...q, paint: 'quilt', caps: 1 }));
  const m = o.mask || 'skull', face = m === 'weld' ? 'metal' : m === 'gas' ? 'tyre' : 'bone';
  parts.push(sk(name + '_mask', [[0.115, 0.075, 0.1], [0.03, 0.105, 0.135], [-0.06, 0.09, 0.14], [-0.17, 0.045, 0.12]].map(([h, g, f]) => [at(f - 0.075, -g, h), at(f + 0.01, -g * 0.45, h), at(f + 0.025, 0, h), at(f + 0.01, g * 0.45, h), at(f - 0.075, g, h)]), { ...q, paint: face, out: sub(at(1, 0, 0), hc) }));
  if (m === 'weld') parts.push(sk(name + '_slit', [[at(0.142, -0.07, 0.035), at(0.155, 0.07, 0.035)], [at(0.142, -0.07, 0.0), at(0.155, 0.07, 0.0)]], { ...q, paint: 'ash', out: sub(at(1, 0, 0), hc) }));
  else for (const s of [-1, 1]) parts.push(cyl(name + '_eye' + s, at(0.1, s * 0.045, 0.02), at(0.16, s * 0.047, 0.02), 0.027, { paint: m === 'gas' ? 'blue' : 'ash', n: 5 }));
  if (m === 'gas') parts.push(cyl(name + '_can', at(0.11, 0, -0.07), at(0.23, 0.01, -0.12), 0.045, { paint: 'metal', n: 6 }));
  if (m === 'horn') for (const s of [-1, 1]) parts.push(horn(name + '_horn' + s, [at(0.02, s * 0.08, 0.08), at(0.05, s * 0.2, 0.15), at(0.13, s * 0.24, 0.29), at(0.22, s * 0.19, 0.38)], [0.035, 0.03, 0.018, 0.003], { paint: 'bone2', n: 4 }));
  if (o.crest) for (let i = 0; i < 4; i++) parts.push(spike(name + '_crest' + i, at(0.06 - i * 0.055, 0, 0.1 - i * i * 0.006), sub(at(-0.25 - i * 0.2, 0, 1), hc), 0.025, 0.2 - i * 0.02, { paint: o.crest }));
  // Tyre tread on one shoulder, spikes on it.
  const shS = o.pad ?? 1, sp = T(0, shS * 0.24, 0.56);
  parts.push(box(name + '_pad', sp, [0.24, 0.17, 0.1], { paint: 'tyre', rot: [-shS * 24, -lean, yaw] }));
  parts.push(spike(name + '_padspike', add(sp, [0, shS * 0.03, 0.04]), [0, shS * 0.6, 1], 0.03, 0.18, { paint: 'metal' }));
  for (const s of [-1, 1]) {
    const i = s < 0 ? 0 : 1, sh = T(0, s * 0.21, 0.52), hand = o.hands[i], thorn = o.thorn && s === 1, bare = thorn || o.bare;
    const el = bend(sh, hand, 0.31, 0.31, o.elbow?.[i] || Y([-0.35, s * 0.7, -0.6]));
    const end = len(sub(hand, sh)) > 0.615 ? add(sh, mul(unit(sub(hand, sh)), 0.615)) : hand;
    parts.push(pipe(name + '_arm' + s, [sh, el, end], thorn ? 0.075 : 0.058, { paint: bare ? 'skin' : jk, n: 5 }));
    parts.push(box(name + '_fist' + s, end, [0.1, 0.09, 0.1], { paint: 'ink' }));
    // A Gift: thornhide plates grown in down the arm, filed to points.
    if (thorn) for (let k = 1; k <= 3; k++) { parts.push(spike(name + '_tU' + k, mix(sh, el, k / 4), [0, 1, 0.4], 0.028, 0.14, { paint: 'bone' })); parts.push(spike(name + '_tF' + k, mix(el, end, k / 4), [0, 1, 0.4], 0.028, 0.15, { paint: 'bone' })); }
    const hj = T(0, s * 0.1, -0.02), foot = o.feet[i], kn = bend(hj, foot, 0.46, 0.46, o.knee?.[i] || Y([1, s * 0.35, 0.3]));
    parts.push(pipe(name + '_leg' + s, [hj, kn, foot], 0.075, { paint: 'trouser', n: 5 }));
    const toe = Y([0.07, s * 0.02, 0]);
    parts.push(box(name + '_boot' + s, add(foot, [toe[0], toe[1], -0.02]), [0.29, 0.12, 0.13], { paint: 'ink', rot: [0, 0, yaw] }));
  }
  // A rider's paints are their own by name (`rider_leather`), so a wreck can be drawn with nobody in it: glass/column-fx.js
  // `burnt` leaves out every face whose paint starts that way. The rigs burn; the people got off.
  const own = (p) => ({ ...p, ...(p.paint ? { paint: rider(p.paint) } : null), ...(p.capFore?.paint ? { capFore: { ...p.capFore, paint: rider(p.capFore.paint) } } : null), ...(p.parts ? { parts: p.parts.map(own) } : null) });
  const g = group(name, parts.map(own));
  return md ? { ...g, minDetail: md } : g;
}
function rider(paint) { const k = 'rider_' + paint; PAINTS[k] = PAINTS[paint]; return k; }
// A hooked pole, a spear: what a boarder holds.
const hook = (name, a, b, o = {}) => { const d = unit(sub(b, a)), [u] = across(d); return group(name, [cyl(name + '_s', a, b, 0.028, { paint: 'wood', n: 4 }), horn(name + '_h', [b, add(b, add(mul(d, 0.22), mul(u, 0.05))), add(b, add(mul(d, 0.3), mul(u, 0.2))), add(b, add(mul(d, 0.12), mul(u, 0.3)))], [0.03, 0.03, 0.022, 0.003], { paint: 'steel', n: 4 })]); };
const spear = (name, a, b) => group(name, [cyl(name + '_s', a, b, 0.028, { paint: 'wood', n: 4 }), spike(name + '_t', b, sub(b, a), 0.06, 0.42, { paint: 'bone', n: 4 })]);

// ── Truck parts ───────────────────────────────────────────────────────────────
// A chamfered section across the rig at f: half-width w, z0 to z1, the top corners cut by c.
const sect = (f, w, z0, z1, c = 0.18) => [[f, -w, z0], [f, w, z0], [f, w, z1 - c], [f, w - c, z1], [f, -w + c, z1], [f, -w, z1 - c]];
// A cab and bonnet. Stations in f: `nose` the bonnet's front, `scr` the foot of the windscreen, `back` the
// cab's rear. The screen is behind plate with a slit cut in it and bars across that.
function cab(pre, { nose, scr, back, w, z0, bonnet, roof, paint = 'rust', rake = 0.65 }) {
  const parts = [], hw = w * 0.84, r0 = scr - rake;
  parts.push(sk(pre + '_bonnet', [sect(nose, hw * 0.92, z0, bonnet - 0.28, 0.2), sect((nose + scr) / 2, hw, z0, bonnet - 0.06, 0.22), sect(scr, w * 0.95, z0, bonnet, 0.2)], { paint, caps: 1 }));
  parts.push(sk(pre + '_cab', [sect(scr, w, z0, bonnet, 0.12), sect(r0, w * 0.96, z0, roof, 0.2), sect(back, w * 0.96, z0, roof + 0.06, 0.2)], { paint, caps: 1 }));
  const slope = (t, g, out = 0.03) => [scr - rake * t + out, g, bonnet + (roof - bonnet) * t + out * 0.6];
  parts.push(sk(pre + '_slit', [[slope(0.42, -w * 0.86), slope(0.42, w * 0.86)], [slope(0.74, -w * 0.84), slope(0.74, w * 0.84)]], { out: [1, 0, 0.5], paint: 'glass', role: 'window' }));
  for (const [i, t0, t1] of [[0, 0.02, 0.4], [1, 0.76, 1.06]]) parts.push(sk(pre + '_plate' + i, [[slope(t0, -w * 0.9, 0.02), slope(t0, w * 0.9, 0.02), slope(t0, w * 0.9, 0.12), slope(t0, -w * 0.9, 0.12)], [slope(t1, -w * 0.86, 0.02), slope(t1, w * 0.86, 0.02), slope(t1, w * 0.86, 0.12), slope(t1, -w * 0.86, 0.12)]], { paint: i ? 'rust2' : 'metal', caps: 1 }));
  for (let i = 0; i < 7; i++) { const g = w * (-0.78 + i * 0.26); parts.push(cyl(pre + '_scrbar' + i, slope(0.36, g, 0.12), slope(0.8, g * 0.98, 0.12), 0.03, { paint: 'steel', n: 4, md: 1 })); }
  // The side window, its plate, and the door's seams.
  const wf0 = r0 - 0.05, wf1 = back + 0.35, wh0 = bonnet + 0.18, wh1 = roof - 0.28, gg = w * 0.985 + 0.015;
  parts.push(both(pre + '_side', [
    sk(pre + '_win', [[[wf0 + 0.2, gg, wh0], [wf1, gg, wh0]], [[wf0 - 0.1, gg - 0.01, wh1], [wf1, gg - 0.01, wh1]]], { out: [0, 1, 0], paint: 'glass', role: 'window' }),
    ...[0.25, 0.5, 0.75].map((t, i) => cyl(pre + '_wb' + i, [wf0 + (wf1 - wf0) * t, gg + 0.04, wh0 - 0.1], [wf0 + (wf1 - wf0) * t, gg + 0.04, wh1 + 0.1], 0.03, { paint: 'metal', n: 4, md: 1 })),
    box(pre + '_step', [(scr + back) / 2, w + 0.12, z0 + 0.02], [scr - back, 0.4, 0.07], { paint: 'steel' }),
  ]));
  return parts;
}
// An axle: a beam and a fat wheel each side, hubcapped in rust with a spike on it.
function axle(pre, f, r, hw, track, o = {}) {
  const g = track + hw, side = [{ kind: 'wheel', name: pre + '_w', at: [R(f, 3), R(track, 3), R(r, 3)], r: R(r, 3), hw: R(hw, 3), n: o.n || 16, paint: 'tyre' }, cyl(pre + '_hub', [f, g - 0.04, r], [f, g + 0.07, r], r * 0.5, { paint: 'iron', n: 8 }), cyl(pre + '_nut', [f, g + 0.06, r], [f, g + 0.13, r], r * 0.2, { paint: 'rust2', n: 6 })];
  if (o.spike) side.push(spike(pre + '_sp', [f, g + 0.05, r], [0.05, 1, 0], r * 0.16, o.spike, { paint: 'bone', n: 4 }));
  if (o.dual) side.push({ kind: 'wheel', name: pre + '_wi', at: [R(f, 3), R(track - hw * 2 - 0.08, 3), R(r, 3)], r: R(r, 3), hw: R(hw, 3), n: 12, paint: 'tyre', minDetail: 1 });
  return [cyl(pre + '_beam', [f, -track, r], [f, track, r], 0.13, { paint: 'metal', n: 5 }), both(pre + '_side', side)];
}
const rails = (pre, f0, f1, z, w = 0.7, h = 0.36) => [both(pre + '_rails', [box(pre + '_rail', [(f0 + f1) / 2, w, z], [f0 - f1, 0.24, h], { paint: 'metal' })])];
// An open rotgas stack, no muffler, on purpose: heat-dulled pipe, a crown of torn metal round the top.
function stack(pre, foot, top, r, o = {}) {
  const parts = [pipe(pre + '_p', [foot, top], r, { paint: 'exhaust', n: 8, open: true }), cyl(pre + '_lip', add(top, [0, 0, -r * 1.6]), top, r * 1.28, { paint: 'metal', n: 8, open: true }), cyl(pre + '_soot', add(top, [0, 0, -r * 1.2]), add(top, [0, 0, -r * 0.5]), r * 1.05, { paint: 'ash', n: 8 })];
  if (o.crown !== 0) for (let i = 0; i < 4; i++) { const t = (i + 0.5) / 4 * Math.PI * 2; parts.push(spike(pre + '_cr' + i, add(top, [Math.cos(t) * r * 1.2, Math.sin(t) * r * 1.2, -r]), [Math.cos(t) * 0.5, Math.sin(t) * 0.5, 1], r * 0.35, r * 3, { paint: 'metal', md: 1 })); }
  return parts;
}
// A fungal fuel bladder: a sagging skin bag, rotgas green, strapped down.
function bladder(name, c, l, r) {
  const ring = (f, k) => Array.from({ length: 7 }, (_, i) => { const t = (i + 0.5) / 7 * Math.PI * 2; return [c[0] + f, c[1] + Math.cos(t) * r * k * 1.08, c[2] + Math.sin(t) * r * k * (Math.sin(t) > 0 ? 0.8 : 0.62)]; });
  return group(name, [sk(name + '_bag', [ring(l / 2, 0.25), ring(l * 0.36, 0.85), ring(0, 1.04), ring(-l * 0.34, 0.9), ring(-l / 2, 0.3)], { paint: 'rotgas', caps: 1 }),
    box(name + '_strap', [c[0] + l * 0.12, c[1], c[2] + r * 0.12], [0.07, r * 2.3, r * 1.52], { paint: 'ink', md: 1 })]);
}
// A drone staked on a pole with a skull on its back. Halcyon blue: salvage, never theirs.
function stakedDrone(pre, base, top, s = 1) {
  const parts = [cyl(pre + '_pole', base, top, 0.07, { paint: 'wood', n: 5 }), box(pre + '_body', add(top, [0, 0, 0.08]), [0.6 * s, 0.6 * s, 0.2 * s], { paint: 'blue', rot: [14, 8, 12] })];
  for (let i = 0; i < 4; i++) { const a = (57 + i * 90) * DEG, e = add(top, [Math.cos(a) * 0.75 * s, Math.sin(a) * 0.75 * s, 0.08 + 0.16 * s * Math.sin(a + 1)]); parts.push(cyl(pre + '_arm' + i, add(top, [0, 0, 0.08]), e, 0.03 * s, { paint: 'metal', n: 4 })); if (i !== 2) parts.push(box(pre + '_prop' + i, add(e, [0, 0, 0.07]), [0.6 * s, 0.07, 0.02], { paint: 'grey', rot: [0, 10, i * 37], md: 1 })); }
  return [...parts, skull(pre + '_skull', add(top, [0.05, 0, 0.32 * s]), 0.36 * s, 0)];
}
// Scrap plate hung along a side: doors, bonnets, hull skin, whatever fitted. No two the same size or
// square to each other. `side` is +1 right, -1 left.
function scrap(pre, side, f0, f1, g, z0, z1, n, rand, paints, o = {}) {
  const parts = [], step = (f0 - f1) / n;
  for (let i = 0; i < n; i++) {
    const f = f0 - (i + 0.5) * step + (rand() - 0.5) * 0.25, L = step * (0.92 + rand() * 0.3), H = (z1 - z0) * (0.75 + rand() * 0.5), h = (z0 + z1) / 2 + (rand() - 0.5) * 0.3;
    parts.push(box(pre + '_pl' + i, [f, side * (g + (rand() - 0.3) * 0.12), h], [L, 0.07, H], { paint: paints[Math.floor(rand() * paints.length)], rot: [side * ((o.lean ?? 7) + (rand() - 0.5) * 9), (rand() - 0.5) * 13, (rand() - 0.5) * 7] }));
  }
  return parts;
}
// A torn cloth streamer: narrow, forked, pulled aft. Two sheets back to back, so it's there from both sides.
function rag(name, a, dir, l, w, o = {}) {
  const d = unit(dir), up = [0, 0, 1], rows = [], n = 4;
  for (let i = 0; i <= n; i++) {
    const t = i / n, c = add(add(a, mul(d, l * t)), [0, Math.sin(t * 5 + (o.ph || 0)) * 0.12 * l * t, -0.16 * l * t * t]), hw = w / 2 * (1 - 0.25 * t) * (i % 2 ? 1.12 : 0.92) * (i === n ? 0.35 : 1);
    const T = add(c, mul(up, hw)), B = add(c, mul(up, -hw));
    rows.push([add(T, [0, 0.015, 0]), add(B, [0, 0.015, 0]), add(B, [0, -0.015, 0]), add(T, [0, -0.015, 0])]);
  }
  return sk(name, rows, { paint: o.paint || 'ink', caps: 1, md: o.md });
}

const lampAt = (p, back = false) => ({ at: p.map((x) => R(x * S)), n: [back ? -1 : 1, 0, 0], rgb: back ? '255,60,40' : '255,214,150', kind: 'steady' });

// ── THE HOWL ──────────────────────────────────────────────────────────────────
// Two rigs' chassis end to end with a crashed Mule freighter thrown up over both, nose over the cab. The
// nose is torn open and ringed with teeth, so there are two mouths: the iron skull on the plough, which
// breathes fire, and the aircraft's above it.
function buildHowl() {
  const parts = [], rand = rng(0x4077), rig = COLUMN_RIGS.howl;
  parts.push(...rails('ho', 8.4, -10.2, 1.62, 0.95, 0.5));
  parts.push(box('ho_deck', [-4.0, 0, 2.2], [12.6, 4.2, 0.2], { paint: 'metal' }));
  for (const [i, f, o] of [[0, 6.75, { spike: 1.0 }], [1, 4.35, {}], [2, 0.3, { spike: 0.9 }], [3, -2.1, {}], [4, -6.7, { dual: 1 }], [5, -9.1, { spike: 1.0, dual: 1 }]]) parts.push(...axle('ho_ax' + i, f, 1.1, 0.4, 1.75, o));
  // The V plough: slats out from a prow, a tusk of steel under each end, teeth along the foot of it.
  const prow = (i) => [10.75 - i * 0.42, 0, 0.42 + i * 0.44], wing = (i) => [8.35 - i * 0.06, 3.35 - i * 0.12, 0.5 + i * 0.5];
  const slat = (name, a, b, H, paint) => { const n = [0.75, -0.55, 0]; return sk(name, [a, b].map((p) => [add(p, [0, 0, -H / 2]), add(p, [0, 0, H / 2]), add(add(p, mul(n, -0.16)), [0, 0, H / 2]), add(add(p, mul(n, -0.16)), [0, 0, -H / 2])]), { paint, caps: 1 }); };
  parts.push(both('ho_plough', [
    ...[0, 1, 2].map((i) => slat('ho_sl' + i, prow(i), wing(i), 0.36, ['steel', 'rust2', 'steel'][i])),
    ...[3, 4].map((i) => slat('ho_sl' + i, mix(prow(i), wing(i), 0.5), wing(i), 0.36, i === 3 ? 'rust' : 'metal')),
    ...[0.12, 0.36, 0.6, 0.84].map((t, i) => spike('ho_pt' + i, add(mix(prow(0), wing(0), t), [0, 0, -0.08]), [1, 0.25, 0.03], 0.13, 0.95, { paint: 'bone' })),
    ...[0.35, 0.68, 1].map((t, i) => spike('ho_pu' + i, add(mix(prow(4), wing(4), t), [0, 0, 0.1]), [0.7, 0.2 + t * 0.3, 1], 0.11, 0.9 + (i % 2) * 0.35, { paint: 'steel' })),
    cyl('ho_push', [8.5, 1.0, 1.5], [8.0, 0.95, 1.6], 0.16, { paint: 'metal' }),
    cyl('ho_push2', [8.35, 2.5, 1.4], [6.9, 1.0, 1.7], 0.12, { paint: 'metal' }),
    // Two tusks, a mammoth's or something that got to be one, bolted to the plough's shoulders.
    horn('ho_tusk', [[8.1, 1.95, 2.3], [9.2, 2.75, 2.35], [10.3, 3.05, 2.95], [10.95, 2.75, 3.95], [11.05, 2.3, 4.7]], [0.34, 0.31, 0.24, 0.13, 0.015], { paint: 'bone', n: 6 }),
    ...[[0.3], [0.62]].map(([t], i) => cyl('ho_tb' + i, mix([8.1, 1.95, 2.3], [9.2, 2.75, 2.35], t), mix([8.1, 1.95, 2.3], [9.2, 2.75, 2.35], t + 0.12), 0.37, { paint: 'metal', n: 7 })),
  ]));
  parts.push(spike('ho_prow', add(prow(0), [-0.2, 0, 0]), [1, 0, 0.02], 0.22, 0.75, { paint: 'bone', n: 4 }));
  // The iron skull over the plough, and the burner in its mouth.
  const face = mask('ho_skull', [8.3, 0, 3.5], [3.3, 3.6, 1.3], { paint: 'iron', brow: 'rust2', teeth: 9, gape: 0.17 });
  parts.push(face.part);
  parts.push(cyl('ho_burner', [8.6, 0, 2.05], rig.flames[0].at, 0.2, { paint: 'exhaust', n: 8, open: true }), cyl('ho_burnerlip', [9.45, 0, 2.05], rig.flames[0].at, 0.27, { paint: 'metal', n: 8 }));
  // Horns off the brow of it.
  parts.push(both('ho_brow', [horn('ho_bh', [[7.6, 0.85, 4.3], [8.35, 1.3, 4.7], [8.8, 1.95, 5.05], [9.25, 2.4, 5.7], [9.75, 2.35, 6.45]], [0.3, 0.26, 0.2, 0.12, 0.012], { paint: 'bone2', n: 6 })]));
  // The bonnet, an engine too tall for it, the cab.
  parts.push(...cab('ho', { nose: 8.3, scr: 4.9, back: 2.3, w: 1.6, z0: 1.75, bonnet: 3.55, roof: 5.0, paint: 'char' }));
  parts.push(box('ho_block', [6.55, 0, 3.62], [2.0, 1.15, 0.5], { paint: 'metal' }), box('ho_blower', [6.55, 0, 4.05], [1.5, 0.62, 0.5], { paint: 'steel' }));
  parts.push(both('ho_eng', [...[0, 1, 2, 3].map((i) => pipe('ho_hd' + i, [[7.35 - i * 0.52, 0.55, 3.6], [7.3 - i * 0.52, 1.35, 3.75], [7.0 - i * 0.52, 1.75, 3.35], [6.4 - i * 0.52, 1.85, 3.2]], 0.1, { paint: 'exhaust', n: 6 })), ...[0, 1, 2].map((i) => horn('ho_tr' + i, [[7.0 - i * 0.45, 0.17, 4.25], [7.02 - i * 0.45, 0.2, 4.55], [7.05 - i * 0.45, 0.22, 4.7]], [0.09, 0.1, 0.17], { paint: 'steel', n: 7 }))]));
  // Arches over the front pair, jagged at the back.
  parts.push(both('ho_arch', [sk('ho_ar', [[7.95, 1.75], [7.4, 2.42], [6.7, 2.6], [5.6, 2.66], [4.3, 2.6], [3.4, 2.35], [2.9, 1.8]].map(([f, h]) => [[f, 1.45, h], [f, 2.3, h - 0.03], [f, 2.3, h + 0.07], [f, 1.45, h + 0.1]]), { paint: 'iron', caps: 1 }), ...[7.5, 6.6, 5.6, 4.6, 3.7].map((f, i) => spike('ho_as' + i, [f, 2.25, 2.55], [0.25, 1, 0.45], 0.09, 0.75 + (i % 2) * 0.3, { paint: 'bone' }))]));
  // THE FREIGHTER, nose up over the cab and its tail nearly on the deck, as it came down.
  const A = { t: [-2.0, 0, 5.72], r: [0, 7, 0] }, plane = [];
  const st = [[6.4, 1.02, 0.9, 0.95, 0.05, 0.45], [5.2, 1.36, 1.3, 1.25, 0.02, 0.5], [3.6, 1.56, 1.6, 1.5, 0, 0.55], [-2.8, 1.56, 1.6, 1.5, 0, 0.55], [-5.2, 1.2, 1.28, 0.95, 0.35, 0.45], [-7.3, 0.62, 0.72, 0.42, 0.85, 0.35], [-8.4, 0.24, 0.3, 0.16, 1.15, 0.2]];
  plane.push({ kind: 'loft', name: 'ho_hull', sides: 14, section: 'super', role: 'body', stations: st.map(([f, rg, rvT, rvB, cz, boxy]) => ({ f, rg, rvT, rvB, cz, boxy })), capFore: { kind: 'flat', sh: 0.25, paint: 'ink' }, paint: 'grey' });
  // The mouth: torn frames bent into teeth all the way round, and longer ones across the jaw.
  for (let i = 0; i < 13; i++) { const t = (i + 0.5) / 13 * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); plane.push(spike('ho_mt' + i, [6.36, c * 0.96, 0.05 + s * 0.9], [1, -c * 0.42, -s * (s > 0 ? 0.55 : 0.35)], 0.15, 0.95 + (i * 5 % 4) * 0.16, { paint: i % 3 ? 'bone' : 'steel' })); }
  plane.push(cyl('ho_gullet', [6.38, 0, 0.05], [6.44, 0, 0.05], 0.72, { paint: 'ink', n: 9 }));
  // Its ribs: girders bent round the outside of the hull and hooked off at the spine, so the wreck wears a skeleton.
  plane.push(both('ho_cage', [3.3, 1.9, -1.6, -2.9, -4.3, -5.6].map((f, i) => { const k = i > 3 ? 1.3 - i * 0.09 : 1; return horn('ho_rb' + i, [[f + 0.35, 0.5, -1.62 * k], [f + 0.1, 1.72 * k, -0.95 * k], [f, 1.98 * k, 0.35], [f - 0.15, 1.5 * k, 1.55 * k], [f - 0.5, 0.75, 2.15 * k + 0.1], [f - 1.0, 0.5, 2.9 * k + 0.25]], [0.13, 0.16, 0.16, 0.14, 0.1, 0.01], { paint: i % 3 === 1 ? 'iron' : 'bone', n: 5 }); })));
  // The flight deck's windows for eyes, slanted down to the nose and plated to slits.
  plane.push(both('ho_eyes', [
    sk('ho_eye', [[[5.95, 0.32, 0.93], [5.45, 1.0, 0.66]], [[5.35, 0.26, 1.27], [4.85, 0.98, 1.06]]], { out: [0.5, 0.4, 1], paint: 'ash', role: 'window' }),
    sk('ho_browp', [[[5.45, 0.2, 1.24], [4.8, 1.12, 1.0], [4.8, 1.2, 1.14], [5.45, 0.2, 1.42]], [[4.95, 0.2, 1.44], [4.4, 1.2, 1.22], [4.4, 1.26, 1.34], [4.95, 0.2, 1.56]]], { paint: 'rust', caps: 1 }),
  ]));
  for (const s of [-1, 1]) {
    // The Halcyon stripe, left on, and the ash crosses through it. That's the point of leaving it.
    const n = s > 0 ? '+g' : '-g', cr = [];
    plane.push(box('ho_stripe' + s, [0.3, s * 1.55, -0.42], [7.0, 0.05, 0.3], { paint: 'blue' }));
    for (const f of [2.6, 0.2, -2.3]) for (const k of [-1, 1]) cr.push({ c: [f, s * 1.59, -0.42], n, w: 1.5, t: 0.17, tilt: k * 40 });
    plane.push(marks('ho_cross' + s, cr, { paint: 'ash' }));
    plane.push(marks('ho_port' + s, Array.from({ length: 6 }, (_, i) => ({ c: [3.1 - i * 0.78, s * 1.575, 0.42], n, w: 0.4, t: 0.34 })), { paint: 'ink', md: 1 }));
    plane.push(handprint('ho_hand' + s, -1.6 * s + 0.4, s * 1.6, 0.15, s, 5, 12 * s));
    // The hole the door was cut from, plated over with somebody's bonnet.
    plane.push(box('ho_patch' + s, [-3.3 + s * 0.5, s * 1.52, 0.2], [1.5, 0.09, 1.5], { paint: s > 0 ? 'rust' : 'olive', rot: [0, 9 * s, 0] }));
    // Sawn-off wing roots with the spar ends showing: the platforms the crew ride on.
    plane.push(sk('ho_wing' + s, [[1.6, 1.0, 0.12], [0.6, 1.0, 0.2], [-1.2, 1.0, 0.1]].map(([f, , t]) => [[f, s * 0.6, 1.62], [f - 0.15, s * 3.3, 1.74], [f - 0.15, s * 3.3, 1.74 + t], [f, s * 0.6, 1.62 + t + 0.05]]), { paint: 'grey', caps: 1 }));
    for (const [i, f] of [[0, 1.1], [1, 0.2], [2, -0.8]]) plane.push(spike('ho_spar' + s + i, [f, s * 3.15, 1.8], [0.25 - i * 0.2, s, 0.12], 0.08, 0.36, { paint: 'steel' }));
    plane.push(cyl('ho_strut' + s, [0.4, s * 2.9, 1.7], [0.2, s * 1.45, -0.9], 0.09, { paint: 'metal', n: 5 }));
  }
  // One engine is still on, its prop bent back like a dead hand.
  plane.push(sk('ho_nac', [[2.5, 0.3], [2.1, 0.52], [0.6, 0.55], [-0.8, 0.28]].map(([f, r]) => ringAt([f, -2.5, 1.5], [1, 0, 0], r, 8)), { paint: 'grey', caps: 1 }), spike('ho_spin', [2.45, -2.5, 1.5], [1, 0, 0], 0.28, 0.6, { paint: 'blue', n: 6 }));
  for (let i = 0; i < 3; i++) { const t = (0.35 + i / 3) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); plane.push(horn('ho_prop' + i, [[2.65, -2.5 + c * 0.2, 1.5 + s * 0.2], [2.6, -2.5 + c * 0.6, 1.5 + s * 0.65], [2.05, -2.5 + c * 0.85, 1.5 + s * 1.05]], [0.12, 0.14, 0.05], { paint: 'metal', n: 4 })); }
  // The fin, half its skin gone and the ribs standing, for the skull chain.
  plane.push({ kind: 'blade', name: 'ho_fin', outline: [[-5.9, 1.4], [-8.4, 1.4], [-8.75, 3.7], [-7.95, 4.1]], t: 0.09, role: 'body', sh: [0.72, 0.6], paint: 'grey' }, { kind: 'blade', name: 'ho_finb', outline: [[-7.0, 2.7], [-8.6, 2.7], [-8.66, 3.1], [-7.35, 3.1]], t: 0.11, role: 'body', sh: [0.72, 0.6], paint: 'blue' });
  for (let i = 0; i < 4; i++) plane.push(spike('ho_rib' + i, [-8.0 - i * 0.2, 0, 3.9 - i * 0.62], [-0.55, (i % 2 ? 0.2 : -0.2), 0.9], 0.07, 1.1, { paint: 'steel' }));
  parts.push(group('ho_plane', plane, { xf: A }));
  const P = (() => { const X = rotor(A.r); return (p) => add(A.t, X(p)); })();
  // What holds it up: two trestles and the straps.
  parts.push(both('ho_trestle', [[-0.6, 4.5], [-5.6, 3.7]].flatMap(([f, h], i) => [cyl('ho_t' + i + 'a', [f + 0.9, 1.7, 2.3], [f, 1.05, h], 0.12, { paint: 'metal', n: 5 }), cyl('ho_t' + i + 'b', [f - 0.9, 1.7, 2.3], [f, 1.05, h], 0.12, { paint: 'metal', n: 5 })])));
  // The mast: crossed spars, a black rag, a drone staked on the top with a skull wired to its back.
  const mb = P([-2.2, 0, 1.5]), mt = [mb[0] - 0.25, 0, 9.85];
  parts.push(cyl('ho_mast', mb, [mt[0], 0, 9.6], 0.12, { paint: 'wood', n: 6 }), cyl('ho_yard', [mt[0], -2.1, 8.55], [mt[0] + 0.1, 2.3, 8.75], 0.08, { paint: 'wood', n: 5 }));
  parts.push(...stakedDrone('ho_drone', [mt[0], 0, 9.5], mt, 1.15));
  parts.push(rag('ho_rag0', [mt[0], 0.1, 9.1], [-1, 0.12, -0.1], 3.6, 1.0, { paint: 'ink' }), rag('ho_rag1', [mt[0], -1.8, 8.2], [-1, -0.1, -0.25], 2.3, 0.7, { paint: 'quilt', ph: 1 }), rag('ho_rag2', [mt[0], 1.9, 8.3], [-1, 0.1, -0.3], 1.9, 0.6, { paint: 'rust2', ph: 2 }));
  for (const [i, g, h] of [[0, -1.5, 7.75], [1, -0.7, 7.95], [2, 0.9, 7.9], [3, 1.7, 7.6]]) { parts.push(chain('ho_yc' + i, [mt[0] + 0.05, g, 8.62], [mt[0] + 0.05, g, h + 0.2], 0, { k: 1 }), skull('ho_ys' + i, [mt[0] + 0.1, g, h], 0.34, (i - 1.5) * 25)); }
  // Stacks: three a side, organ pipes, up past the freighter's shoulder. The front two burn.
  parts.push(both('ho_stacks', [...stack('ho_s0', [0.7, 1.95, 2.3], [0.7, 2.15, 8.3], 0.24), ...stack('ho_s1', [0.0, 2.0, 2.3], [0.0, 2.25, 7.4], 0.21), ...stack('ho_s2', [-0.65, 2.05, 2.3], [-0.65, 2.3, 6.5], 0.18), box('ho_sband', [0.05, 2.12, 5.2], [1.9, 0.62, 0.16], { paint: 'metal' })]));
  parts.push(bladder('ho_bl0', [3.9, -0.7, 5.36], 1.3, 0.46), bladder('ho_bl1', [3.2, 0.75, 5.4], 1.5, 0.5), pipe('ho_feed', [[3.6, 0.9, 5.3], [2.2, 1.5, 4.6], [0.9, 1.95, 3.6]], 0.07, { paint: 'rotgas', n: 5 }));
  // The sides: plate hung over the wheels, lances out of it, and cages slung where there was room.
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'l' : 'r';
    parts.push(...scrap('ho_' + k + 'a', s, 2.1, -4.0, 2.3, 2.05, 3.55, 5, rand, ['rust', 'rust2', 'metal', 'olive', 'grey', 'steel']));
    parts.push(...scrap('ho_' + k + 'b', s, -5.0, -10.3, 2.3, 2.0, 3.4, 4, rand, ['rust', 'rust2', 'metal', 'blue', 'steel']));
    parts.push(...scrap('ho_' + k + 'c', s, -3.1, -5.8, 2.2, 0.6, 1.9, 2, rand, ['rust2', 'metal', 'tank'], { lean: -6 }));
    for (let i = 0; i < 7; i++) { const f = 1.6 - i * 1.75; parts.push(spike('ho_' + k + 'l' + i, [f, s * 2.25, 2.5 + rand() * 0.8], [0.85 + rand() * 0.4, s * (0.75 + rand() * 0.2), 0.2 + rand() * 0.35], 0.1, 1.35 + rand() * 0.35, { paint: i % 3 === 1 ? 'steel' : 'bone', n: 4 })); }
    parts.push(chain('ho_' + k + 'ch', [1.6, s * 2.45, 2.6], [-4.6, s * 2.45, 2.4], 0.7, { k: 8 }));
    parts.push(tally('ho_tally' + s, 4.0, s * 1.63, 3.0, ['|', '|', '|', 'O', '|', '|', 'o', '|'], 1.5));
  }
  // The cages: one off each wing, one on the deck behind the cab.
  for (const [i, f, s] of [[0, 0.5, 1], [1, -1.0, -1]]) { const w = P([f, s * 2.75, 1.7]); parts.push(chain('ho_cc' + i, w, [w[0], w[1], w[2] - 0.7], 0, { k: 1, r: 0.05 }), cage('ho_cage' + i, [w[0], w[1], w[2] - 0.75], [1.05, 0.95, 1.55], { bones: [[s * 90, i ? 5 : 2]] })); }
  parts.push(cage('ho_cage2', [-3.1, 1.15, 3.95], [2.2, 1.5, 1.65], { bones: [[90, 1, 0.84, 0.5], [180, 4, 0.95, -0.55]] }));
  // The back: a ladder of ribs, spare wheels, the skull chain off the fin, a row of lances over the road.
  const fin = P([-8.6, 0, 3.4]);
  parts.push(chain('ho_sc', fin, [-10.35, 0.3, 2.9], 0.5, { k: 7, r: 0.05 }));
  [0.3, 0.55, 0.8].forEach((t, i) => { const p = mix(fin, [-10.35, 0.3, 2.9], t); parts.push(skull('ho_cs' + i, [p[0] - 0.05, p[1], p[2] - 2 * t * (1 - t) - 0.1], 0.36, 180 + i * 20)); });
  parts.push(both('ho_rear', [{ kind: 'wheel', name: 'ho_spare', at: [-9.6, 1.35, 3.3], r: 0.95, hw: 0.3, n: 12, paint: 'tyre' }, spike('ho_rl0', [-10.0, 0.7, 2.2], [-0.4, 0.25, 0.9], 0.09, 1.5, { paint: 'steel' }), spike('ho_rl1', [-10.0, 1.7, 2.1], [-0.4, 0.7, 0.7], 0.09, 1.2, { paint: 'bone' }), chain('ho_drag', [-10.2, 1.1, 1.3], [-10.55, 1.2, 0.1], 0, { k: 1, r: 0.06 })]), box('ho_bumper', [-10.2, 0, 1.5], [0.3, 4.0, 0.5], { paint: 'rust2' }));
  // The crew. One at the wheel, one forward on each wing, one up the mast who has a Gift for an arm.
  const wR = P([0.9, 2.3, 1.95]), wL = P([-0.3, -1.7, 1.95]);
  parts.push(person('ho_drv', { hip: [3.35, -0.55, 3.6], hands: [[3.95, -0.8, 4.05], [3.95, -0.3, 4.1]], feet: [[4.1, -0.7, 3.1], [4.1, -0.4, 3.1]], lean: 12, mask: 'horn' }));
  parts.push(person('ho_r1', { hip: add(wR, [0, 0, 0.8]), hands: [add(wR, [0.5, -0.1, 1.5]), add(wR, [0.1, 0.45, 1.05])], feet: [add(wR, [0.42, -0.2, 0.06]), add(wR, [-0.35, 0.15, 0.06])], lean: 24, roll: -6, yaw: 12, look: 14, mask: 'skull', crest: 'rust', jacket: 'leather' }), spear('ho_sp1', add(wR, [-0.8, 0.0, 1.1]), add(wR, [1.6, -0.18, 1.82])));
  parts.push(person('ho_r2', { hip: add(wL, [0, 0, 0.7]), hands: [add(wL, [0.3, -0.45, 1.35]), add(wL, [0.45, 0.15, 0.95])], feet: [add(wL, [0.4, -0.15, 0.06]), add(wL, [-0.4, 0.2, 0.06])], lean: 34, yaw: -16, look: 10, mask: 'weld', jacket: 'quilt', pad: -1 }));
  parts.push(person('ho_r3', { hip: [mt[0] + 0.28, 0.12, 7.95], hands: [[mt[0] + 0.05, -0.3, 8.75], [mt[0] + 0.95, 0.62, 8.8]], feet: [[mt[0] + 0.2, -0.12, 7.12], [mt[0] + 0.05, 0.4, 7.4]], lean: 16, roll: 9, yaw: 10, thorn: true, mask: 'horn', bare: true, crest: 'quilt' }));
  return { parts, lamps: [...face.lamps.map((p) => lampAt(p)), lampAt([-10.36, 0, 1.55], true)] };
}

// ── THE SLAKE CART ────────────────────────────────────────────────────────────
// The water. A riveted tank under a hedge of spikes, and the only rig in the party that everybody else is
// there to protect, so it's the one that's all armour.
function buildCart() {
  const parts = [], rand = rng(0x51a), rig = COLUMN_RIGS.cart;
  parts.push(...rails('ca', 5.3, -5.9, 1.2, 0.75));
  for (const [i, f, o] of [[0, 4.0, { spike: 0.7 }], [1, -0.5, {}], [2, -3.5, { dual: 1 }], [3, -5.0, { spike: 0.8, dual: 1 }]]) parts.push(...axle('ca_ax' + i, f, 0.82, 0.3, 1.38, o));
  parts.push(...cab('ca', { nose: 5.35, scr: 3.7, back: 1.95, w: 1.25, z0: 1.3, bonnet: 2.85, roof: 4.05, paint: 'rust' }));
  // A welder's mask off somebody very large, on the grille, with a battering beam under its chin.
  const face = mask('ca_mask', [5.3, 0, 2.05], [2.1, 1.95, 0.72], { paint: 'iron', brow: 'rust', teeth: 7, gape: 0.1 });
  parts.push(face.part, spike('ca_ram', [5.6, 0, 0.95], [1, 0, 0.03], 0.24, 1.3, { paint: 'steel', n: 5 }), box('ca_beam', [5.75, 0, 0.95], [0.4, 3.3, 0.5], { paint: 'metal' }));
  parts.push(both('ca_front', [spike('ca_fs0', [5.9, 0.7, 0.95], [1, 0.15, 0.05], 0.13, 0.75, { paint: 'bone' }), spike('ca_fs1', [5.9, 1.4, 0.95], [1, 0.4, 0.1], 0.13, 0.7, { paint: 'bone' }), horn('ca_h', [[4.95, 0.55, 2.4], [5.3, 0.95, 2.6], [5.6, 1.55, 2.75], [6.0, 1.85, 3.2], [6.4, 1.75, 3.7]], [0.21, 0.18, 0.14, 0.09, 0.01], { paint: 'bone2' })]));
  // The tank on its cradles, hooped.
  const cz = 2.6, r = 1.18, tank = [[1.7, 0.6], [1.5, 1.05], [1.2, r], [-5.0, r], [-5.35, 1.05], [-5.55, 0.6]];
  parts.push(sk('ca_tank', tank.map(([f, q]) => ringAt([f, 0, cz], [1, 0, 0], q, 14)), { paint: 'tank', caps: 1 }));
  for (const f of [0.9, -1.3, -3.5]) { parts.push(box('ca_cr' + f, [f, 0, 1.5], [0.3, 2.1, 0.4], { paint: 'metal' })); parts.push(pipe('ca_hoop' + f, Array.from({ length: 15 }, (_, k) => { const a = k / 14 * Math.PI * 2; return [f, Math.cos(a) * (r + 0.02), cz + Math.sin(a) * (r + 0.02)]; }), 0.05, { paint: 'metal', n: 4 })); }
  // The hedge: spikes round the whole upper half of the tank, longest at the top, and wire wound through.
  for (let i = 0; i < 9; i++) for (const a of [-62, -34, 34, 62]) {
    const f = 1.0 - i * 0.7 + (Math.abs(a) > 50 ? 0.3 : 0), t = (90 - a + (rand() - 0.5) * 12) * DEG, c = Math.cos(t), s = Math.sin(t);
    parts.push(spike('ca_sp' + i + '_' + a, [f, c * r * 0.98, cz + s * r * 0.98], [(rand() - 0.3) * 0.5, c, s], 0.085, 0.62 + rand() * 0.45, { paint: rand() < 0.3 ? 'steel' : 'bone' }));
  }
  parts.push({ ...pipe('ca_wire', Array.from({ length: 27 }, (_, k) => { const t = k / 26, a = (25 + 130 * (k % 2)) * DEG; return [1.1 - 6.2 * t, Math.cos(a) * (r + 0.3), cz + Math.sin(a) * (r + 0.3)]; }), 0.022, { paint: 'metal', n: 3 }), minDetail: 1 });
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'l' : 'r';
    parts.push(...scrap('ca_' + k + 'sk', s, 1.7, -5.7, 1.85, 0.55, 1.7, 6, rand, ['rust2', 'rust', 'metal', 'steel'], { lean: 5 }));
    parts.push(tally('ca_marks' + s, 0.9, s * (r + 0.02), cz + 0.02, ['|', '|', '|', 'O', '|', 'o', '|', '|'], 1.4));
    // Daubed big, a whole palm's worth of ash, so they read from the road.
    [[-1.9, 0.0, -10], [-2.75, 0.18, 14], [-3.6, -0.12, -4]].forEach(([f, dh, t], i) => parts.push(handprint('ca_hand' + s + i, f, s * (r + 0.02), cz + dh, s, 3.4, t)));
    parts.push(...stack('ca_st' + k, [1.75, s * 1.15, 1.5], [1.55, s * 1.25, 6.2], 0.14));
  }
  parts.push(box('ca_walk', [-1.9, 0, cz + r + 0.05], [5.6, 0.7, 0.06], { paint: 'wood' }), box('ca_hatch', [-2.4, 0, cz + r + 0.14], [0.7, 0.62, 0.14], { paint: 'steel' }));
  // The rack of glass tubes on the near side: how they keep the rule.
  parts.push(box('ca_rack', [2.75, -1.4, 1.5], [0.8, 0.12, 0.06], { paint: 'wood' }), ...[0, 1, 2, 3, 4].map((i) => cyl('ca_vial' + i, [2.45 + i * 0.15, -1.4, 1.52], [2.45 + i * 0.15, -1.4, 1.95], 0.035, { paint: 'vial', role: 'window', n: 5, md: 1 })));
  parts.push(both('ca_rear', [cyl('ca_reel', [-5.75, 0.35, 1.35], [-5.75, 0.95, 1.35], 0.36, { paint: 'rust', n: 9 }), cyl('ca_lad', [-5.85, 0.24, 0.7], [-5.5, 0.24, cz + r + 0.1], 0.03, { paint: 'metal', n: 4 }), spike('ca_rs', [-5.8, 1.3, 1.6], [-0.6, 0.7, 0.4], 0.09, 0.9, { paint: 'bone' })]), ...[0, 1, 2, 3, 4, 5, 6].map((i) => cyl('ca_rung' + i, [-5.83 + 0.05 * i, -0.24, 0.9 + i * 0.4], [-5.83 + 0.05 * i, 0.24, 0.9 + i * 0.4], 0.025, { paint: 'metal', n: 3, md: 1 })), box('ca_bump', [-5.95, 0, 1.0], [0.2, 2.9, 0.3], { paint: 'metal' }));
  // A gibbet over the back with a cage on it: what taking the water got somebody, once.
  parts.push(pipe('ca_gib', [[-5.2, 0, cz + 1.1], [-5.4, 0, 5.75], [-6.1, 0.05, 6.1]], 0.09, { paint: 'wood', n: 5 }), chain('ca_gc', [-6.05, 0.05, 6.05], [-6.05, 0.05, 5.55], 0, { k: 1, r: 0.05 }), cage('ca_gcage', [-6.05, 0.05, 5.5], [0.85, 0.85, 1.4], { bones: [[90, 3, 0.9]] }));
  parts.push(bladder('ca_bl', [2.85, -0.25, 4.42], 1.1, 0.42), rag('ca_rag', [1.55, 1.25, 5.6], [-1, 0.1, -0.2], 1.5, 0.5, { paint: 'rust2' }));
  parts.push(person('ca_drv', { hip: [2.75, -0.5, 2.65], hands: [[3.3, -0.72, 3.1], [3.3, -0.25, 3.15]], feet: [[3.45, -0.6, 2.2], [3.45, -0.35, 2.2]], mask: 'gas', jacket: 'quilt' }));
  const top = cz + r + 0.08;
  parts.push(person('ca_r1', { hip: [-0.4, 0.05, top + 0.46], hands: [[0.12, -0.2, top + 0.72], [-0.05, 0.42, top + 0.95]], feet: [[0.32, -0.2, top + 0.08], [-0.62, 0.3, top + 0.08]], lean: 26, yaw: 14, look: 20, roll: 5, mask: 'horn' }), hook('ca_hk', [-0.75, 0.7, top + 0.75], [1.35, -0.6, top + 1.35]));
  return { parts, lamps: [...face.lamps.map((p) => lampAt(p)), lampAt([-6.1, 0, 1.0], true)], rig };
}

// ── THE DRUM TRUCK ────────────────────────────────────────────────────────────
// You hear this one first. A flat-nosed cab with a face three metres high, a fan of horns standing over
// it like a peacock's tail, and the drums in a wall down both sides with two people whose only job is them.
function buildDrum() {
  const parts = [], rand = rng(0xd12), rig = COLUMN_RIGS.drum;
  parts.push(...rails('dr', 6.0, -6.6, 1.2, 0.78), box('dr_deck', [-2.6, 0, 1.75], [8.2, 3.3, 0.16], { paint: 'wood' }));
  for (const [i, f, o] of [[0, 4.6, { spike: 0.7 }], [1, -3.2, { dual: 1 }], [2, -4.9, { spike: 0.75, dual: 1 }]]) parts.push(...axle('dr_ax' + i, f, 0.88, 0.32, 1.42, o));
  parts.push(...cab('dr', { nose: 6.1, scr: 5.6, back: 2.6, w: 1.5, z0: 1.35, bonnet: 2.95, roof: 4.15, paint: 'char', rake: 0.35 }));
  const face = mask('dr_mask', [5.95, 0, 2.35], [3.0, 2.9, 0.85], { paint: 'bone2', brow: 'bone', teeth: 9, gape: 0.12 });
  parts.push(face.part);
  parts.push(both('dr_side', [horn('dr_ear', [[5.5, 0.8, 2.95], [5.85, 1.35, 3.2], [6.1, 2.1, 3.3], [6.45, 2.65, 3.75], [6.95, 2.7, 4.35]], [0.28, 0.23, 0.18, 0.11, 0.01], { paint: 'bone', n: 6 }), spike('dr_f0', [6.2, 0.55, 0.85], [1, 0.05, 0.05], 0.14, 0.95, { paint: 'steel' }), spike('dr_f1', [6.2, 1.3, 0.85], [1, 0.35, 0.05], 0.14, 0.85, { paint: 'steel' }),
    // The two burners on the cab roof, and the bottles that feed them.
    pipe('dr_noz', [[4.0, 0.55, 4.35], [6.2, 0.55, 4.45], rig.flames[1].at], 0.11, { paint: 'exhaust', n: 7 }), cyl('dr_nozl', [6.72, 0.55, 4.52], rig.flames[1].at, 0.19, { paint: 'metal', n: 8 }), sk('dr_bot', [[4.6, 0.12], [4.4, 0.3], [3.2, 0.3], [3.0, 0.12]].map(([f, r]) => ringAt([f, 0.98, 4.5], [1, 0, 0], r, 8)), { paint: 'rotgas', caps: 1 }),
    ...stack('dr_st', [2.35, 1.35, 1.8], [1.5, 1.5, 5.6], 0.15)]), box('dr_beam', [6.15, 0, 0.85], [0.35, 3.4, 0.5], { paint: 'rust2' }));
  // The fan: eleven horns out of one throat, bell mouths forward, and the plate wall they're bolted to.
  const O = [0.85, 0, 4.1];
  for (let i = 0; i < 11; i++) {
    const a = (-80 + i * 16) * DEG, l = 2.45 + (i % 2) * 0.55 - Math.abs(i - 5) * 0.05, d = [0.12, Math.sin(a), Math.cos(a)], tip = add(O, mul(d, l)), m = add(O, mul(d, l * 0.72)), o = add(tip, [0.62, 0, 0]), rr = 0.36 + (i % 2) * 0.08;
    parts.push(pipe('dr_h' + i, [add(O, mul(d, 0.5)), m, add(tip, [0.05, 0, 0])], 0.085, { paint: i % 2 ? 'steel' : 'exhaust', n: 5 }), horn('dr_b' + i, [add(tip, [0.0, 0, 0]), add(tip, [0.34, 0, 0]), o], [0.09, 0.17, rr], { paint: i % 3 === 1 ? 'rust' : 'steel', n: 8 }), cyl('dr_m' + i, add(o, [-0.1, 0, 0]), add(o, [-0.02, 0, 0]), rr * 0.86, { paint: 'ink', n: 8 }));
  }
  parts.push(sk('dr_wall', [0.62, 0.48].map((f) => [[f, -2.1, 1.85], [f, 2.1, 1.85], [f, 2.35, 4.3], [f, 1.5, 5.7], [f, 0, 6.2], [f, -1.5, 5.7], [f, -2.35, 4.3]]), { paint: 'rust2', caps: 1 }), skull('dr_skull', [1.15, 0, 4.15], 0.95, 0, { md: 0 }));
  // Fire bowls on the wall's shoulders.
  parts.push(both('dr_bowl', [cyl('dr_bp', [0.1, 2.1, 1.85], [0.1, 2.5, 6.9], 0.08, { paint: 'metal', n: 5 }), horn('dr_bw', [[0.1, 2.5, 6.85], [0.1, 2.5, 7.05], [0.1, 2.5, 7.3]], [0.12, 0.34, 0.42], { paint: 'exhaust', n: 8 }), cyl('dr_bc', [0.1, 2.5, 7.1], [0.1, 2.5, 7.24], 0.36, { paint: 'ash', n: 8 }), ...[0, 1, 2, 3].map((i) => { const t = (i + 0.5) * 90 * DEG; return spike('dr_bs' + i, [0.1 + Math.cos(t) * 0.36, 2.5 + Math.sin(t) * 0.36, 7.2], [Math.cos(t) * 0.5, Math.sin(t) * 0.5, 1], 0.05, 0.42, { paint: 'steel' }); })]));
  // The drums. Oil tank ends with hide laced over them, faces out, so the road beside it shakes.
  const drum = (name, c, r, depth, axis) => { const d = axis, a = add(c, mul(d, depth / 2)), b = add(c, mul(d, -depth / 2)); return [horn(name + '_sh', [b, c, a], [r * 0.86, r * 1.02, r * 0.9], { paint: name.endsWith('1') ? 'olive' : 'rust', n: 10 }), cyl(name + '_hd', a, add(a, mul(d, 0.05)), r * 0.93, { paint: 'bone', n: 12 }), cyl(name + '_mk', add(a, mul(d, 0.05)), add(a, mul(d, 0.07)), r * 0.42, { paint: 'ash', n: 7 }), { ...pipe(name + '_lc', Array.from({ length: 13 }, (_, k) => { const t = k / 12 * Math.PI * 2, [u, w] = across(d); return add(k % 2 ? c : a, add(mul(u, Math.cos(t) * r * 1.04), mul(w, Math.sin(t) * r * 1.04))); }), 0.025, { paint: 'wood', n: 3 }), minDetail: 1 }]; };
  for (const s of [-1, 1]) {
    [[-0.75, 1.02, 2.95], [-2.95, 0.92, 2.85], [-4.95, 1.0, 2.95]].forEach(([f, r, h], i) => parts.push(...drum('dr_d' + (s < 0 ? 'l' : 'r') + i, [f, s * 1.45, h], r, 0.9, [0, s, 0.16])));
    parts.push(...scrap('dr_' + (s < 0 ? 'l' : 'r'), s, 1.9, -6.6, 1.78, 0.75, 1.7, 5, rand, ['rust', 'metal', 'rust2', 'olive'], { lean: 6 }));
    for (let i = 0; i < 5; i++) parts.push(spike('dr_sp' + s + i, [0.4 - i * 1.6, s * 1.85, 1.75], [0.5, s, 0.25 + rand() * 0.2], 0.09, 0.95 + rand() * 0.2, { paint: i % 2 ? 'bone' : 'steel' }));
  }
  // The war drum: one hide two and a half metres across, tilted up at the back for the pair to hit.
  parts.push(...drum('dr_big', [-3.35, 0, 3.0], 1.05, 1.5, [0.1, 0, 1]));
  // Lances up off the tail like a hedgehog's back, with skulls spiked on the middle three.
  for (let i = 0; i < 7; i++) { const g = -1.5 + i * 0.5, l = 2.6 - Math.abs(i - 3) * 0.35, d = [-0.2, g * 0.22, 1]; parts.push(spike('dr_tl' + i, [-6.3, g, 1.8], d, 0.08, l, { paint: 'steel', n: 4 })); if (Math.abs(i - 3) < 2) { const p = add([-6.3, g, 1.8], mul(unit(d), l * 0.72)); parts.push(skull('dr_ts' + i, p, 0.36, 180)); } }
  parts.push(rag('dr_rag0', [-6.4, -0.9, 3.3], [-1, -0.1, -0.2], 0.75, 0.55, { paint: 'ink', md: 1 }), rag('dr_rag1', [-6.4, 1.0, 3.2], [-1, 0.1, -0.25], 0.7, 0.5, { paint: 'quilt', ph: 1, md: 1 }), box('dr_bump', [-6.7, 0, 1.15], [0.24, 3.2, 0.4], { paint: 'rust2' }));
  parts.push(person('dr_drv', { hip: [4.3, -0.6, 2.75], hands: [[4.9, -0.85, 3.2], [4.9, -0.3, 3.2]], feet: [[5.0, -0.7, 2.3], [5.0, -0.4, 2.3]], mask: 'gas' }));
  // The drummers: one mid-swing with both sticks up, the other with the blow just landed.
  const stick = (n, a, b) => group(n, [cyl(n + '_s', a, b, 0.035, { paint: 'wood', n: 4 }), sk(n + '_k', [ringAt(b, sub(b, a), 0.05, 5), ringAt(add(b, mul(unit(sub(b, a)), 0.12)), sub(b, a), 0.12, 5), ringAt(add(b, mul(unit(sub(b, a)), 0.24)), sub(b, a), 0.05, 5)], { paint: 'bone', caps: 1, fine: 1 })]);
  parts.push(person('dr_r1', { hip: [-1.75, 0.2, 2.78], hands: [[-1.75, -0.35, 4.0], [-1.95, 0.8, 3.95]], feet: [[-1.3, -0.15, 1.92], [-1.75, 0.62, 1.92]], lean: -14, roll: -5, yaw: 178, bare: true, mask: 'horn', crest: 'rust' }), stick('dr_k0', [-1.75, -0.35, 4.0], [-1.4, -0.75, 4.7]), stick('dr_k1', [-1.95, 0.8, 3.95], [-1.5, 1.1, 4.65]));
  parts.push(person('dr_r2', { hip: [-4.95, -0.15, 2.8], hands: [[-4.4, 0.25, 3.35], [-4.55, -0.5, 3.6]], feet: [[-4.7, 0.3, 1.92], [-5.35, -0.4, 1.92]], lean: 30, roll: 7, yaw: 6, bare: true, mask: 'skull', pad: -1 }), stick('dr_k2', [-4.4, 0.25, 3.35], [-3.8, 0.35, 3.85]), stick('dr_k3', [-4.55, -0.5, 3.6], [-4.05, -0.55, 4.3]));
  return { parts, lamps: [...face.lamps.map((p) => lampAt(p)), lampAt([-6.85, 0, 1.15], true)] };
}

// ── THE HUNTERS ───────────────────────────────────────────────────────────────
// A coupé on truck axles, grown over with spikes until there's no way to touch it. Low, wide, all points.
function buildHunter() {
  const parts = [], rand = rng(0x6a7), rig = COLUMN_RIGS.hunter;
  parts.push(...rails('hu', 2.6, -2.8, 0.98, 0.5, 0.24), ...axle('hu_a0', 2.05, 0.78, 0.3, 1.32, { spike: 0.65 }), ...axle('hu_a1', -2.0, 0.92, 0.42, 1.36, { spike: 0.6 }));
  parts.push(both('hu_susp', [cyl('hu_s0', [2.0, 1.1, 0.85], [1.6, 0.6, 1.6], 0.08, { paint: 'rust', n: 5 }), cyl('hu_s1', [-1.95, 1.1, 1.0], [-1.4, 0.6, 1.75], 0.09, { paint: 'rust', n: 5 })]));
  // The body: a wedge of a coupé, roof chopped, tail kicked up.
  const B = (f, w, z0, z1, c) => sect(f, w, z0, z1, c);
  parts.push(sk('hu_body', [B(3.05, 0.72, 1.05, 1.42, 0.1), B(2.5, 0.92, 1.0, 1.72, 0.14), B(0.95, 1.0, 0.95, 1.92, 0.12), B(-2.3, 1.02, 1.0, 2.05, 0.14), B(-3.0, 0.9, 1.25, 2.12, 0.12)], { paint: 'ink', caps: 1 }));
  parts.push(sk('hu_roof', [B(0.95, 0.88, 1.85, 1.95, 0.05), B(0.15, 0.78, 1.85, 2.52, 0.1), B(-1.05, 0.76, 1.85, 2.55, 0.1), B(-2.2, 0.8, 1.9, 2.1, 0.06)], { paint: 'rust2', caps: 1 }));
  parts.push(sk('hu_scr', [[[0.72, -0.72, 2.12], [0.72, 0.72, 2.12]], [[0.35, -0.68, 2.4], [0.35, 0.68, 2.4]]], { out: [1, 0, 1], paint: 'glass', role: 'window' }), both('hu_swin', [sk('hu_sw', [[[0.1, 0.83, 2.08], [-1.2, 0.83, 2.08]], [[0.0, 0.79, 2.38], [-1.0, 0.79, 2.38]]], { out: [0, 1, 0.1], paint: 'glass', role: 'window' })]));
  for (let i = 0; i < 5; i++) parts.push(cyl('hu_sb' + i, [0.86, -0.56 + i * 0.28, 2.05], [0.32, -0.54 + i * 0.27, 2.5], 0.022, { paint: 'metal', n: 3, md: 1 }));
  // The blower through the bonnet, zoomies out of the sills.
  parts.push(box('hu_blk', [1.7, 0, 1.92], [0.95, 0.5, 0.4], { paint: 'iron' }), sk('hu_blw', [sect(2.05, 0.2, 2.05, 2.36, 0.12), sect(1.35, 0.2, 2.05, 2.36, 0.12)], { paint: 'steel', caps: 1 }),
    sk('hu_scoop', [[[2.2, -0.3, 2.34], [2.2, 0.3, 2.34], [2.12, 0.27, 2.72], [2.12, -0.27, 2.72]], [[1.75, -0.27, 2.32], [1.75, 0.27, 2.32], [1.7, 0.24, 2.76], [1.7, -0.24, 2.76]], [[1.3, -0.17, 2.32], [1.3, 0.17, 2.32], [1.32, 0.14, 2.46], [1.32, -0.14, 2.46]]], { paint: 'rust2', caps: 1 }), sk('hu_sm', [[[2.215, -0.25, 2.39], [2.215, 0.25, 2.39]], [[2.15, -0.22, 2.68], [2.15, 0.22, 2.68]]], { out: [1, 0, 0], paint: 'ink' }), both('hu_vc', [0, 1, 2].map((i) => cyl('hu_vc' + i, [2.0 - i * 0.28, 0.2, 1.95], [1.95 - i * 0.28, 0.5, 2.12], 0.09, { paint: 'metal', n: 6, md: 1 }))));
  parts.push(both('hu_zoom', [0, 1, 2, 3].map((i) => pipe('hu_z' + i, [[1.1 - i * 0.32, 0.9, 1.2], [0.9 - i * 0.32, 1.35, 1.15], i === 3 ? rig.flames[1].at : [0.35 - i * 0.24, 1.72, 1.55]], 0.075, { paint: 'exhaust', n: 6 }))));
  // A skull for a grille: a narrow one, long in the tooth.
  const face = mask('hu_mask', [2.85, 0, 1.46], [1.5, 1.12, 0.52], { paint: 'bone', brow: 'iron', teeth: 6, gape: 0.14, nu: 9, nv: 8 });
  parts.push(face.part, both('hu_ram', [spike('hu_r0', [3.0, 0.42, 0.85], [1, 0.08, 0.02], 0.1, 0.85, { paint: 'bone' }), spike('hu_r1', [2.9, 0.85, 0.9], [1, 0.45, 0.05], 0.1, 0.9, { paint: 'steel' })]), cyl('hu_bar', [2.95, -1.0, 0.88], [2.95, 1.0, 0.88], 0.09, { paint: 'metal' }));
  // The spines. Every panel has them, raked back at the front and splayed at the tail.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) { const f = 2.3 - i * 0.58, low = i % 2; parts.push(spike('hu_fl' + s + i, [f, s * 0.94, low ? 1.3 : 1.75], [0.55 - i * 0.14, s * 1.1, low ? 0.1 : 0.55 + rand() * 0.2], 0.075, 0.95 + rand() * 0.35, { paint: rand() < 0.45 ? 'steel' : 'bone' })); }
    for (let i = 0; i < 6; i++) { const f = 0.05 - i * 0.42; parts.push(spike('hu_rf' + s + i, [f, s * (0.42 + (i % 2) * 0.22), 2.45 - Math.max(0, i - 2) * 0.12], [-0.35 - i * 0.12, s * (0.3 + rand() * 0.3), 1], 0.07, 0.85 + rand() * 0.45, { paint: i % 3 ? 'bone' : 'steel' })); }
    parts.push(handprint('hu_hand' + s, -0.6, s * 1.035, 1.5, s, 3.2, s * 12));
  }
  for (let i = 0; i < 5; i++) parts.push(spike('hu_tl' + i, [-2.75, -0.72 + i * 0.36, 2.0], [-0.75, (i - 2) * 0.16, 1], 0.075, 1.35 + (i % 2) * 0.45, { paint: i % 2 ? 'steel' : 'bone', n: 4 }));
  // The harpoon on the roof, somebody out of the hatch behind it.
  parts.push(cyl('hu_pin', [-0.35, 0, 2.5], [-0.35, 0, 2.95], 0.06, { paint: 'metal' }), cyl('hu_gun', [-0.8, 0, 3.0], [0.75, 0, 3.12], 0.07, { paint: 'metal' }), spike('hu_harp', [0.75, 0, 3.12], [1, 0, 0.08], 0.1, 0.75, { paint: 'bone', n: 4 }), sk('hu_bow', [[0.35, -0.75, 3.1], [0.6, -0.4, 3.1], [0.65, 0, 3.1], [0.6, 0.4, 3.1], [0.35, 0.75, 3.1]].map((p) => ringAt(p, [0, 1, 0], 0.05, 4)), { paint: 'wood', caps: 1, fine: 1 }));
  parts.push(person('hu_gun_r', { hip: [-1.35, 0.03, 2.3], hands: [[-0.78, -0.12, 2.98], [-0.72, 0.15, 3.02]], feet: [[-1.1, -0.2, 1.6], [-1.45, 0.2, 1.6]], lean: 20, roll: -4, yaw: 3, mask: 'gas', crest: 'rust', pad: -1 }));
  parts.push(chain('hu_c0', [-3.0, 0.5, 1.4], [-3.45, 0.55, 0.12], 0, { k: 1, r: 0.045 }), rag('hu_rag', [-3.0, -0.6, 2.9], [-1, -0.05, -0.25], 0.8, 0.32, { paint: 'rust2', md: 1 }));
  return { parts, lamps: [...face.lamps.map((p) => lampAt(p)), lampAt([-3.02, 0, 1.7], true)] };
}

// ── THE POLE TRUCKS ───────────────────────────────────────────────────────────
// Short, open-backed and top-heavy. The poles aren't here: each is a piece of its own (column_polerider)
// the renderer stands in the two sockets, because a mesh part that moves would cost the whole truck its
// kept copy on the GPU and be rebuilt face by face every frame.
function buildPole() {
  const parts = [], rand = rng(0x901e), rig = COLUMN_RIGS.pole;
  parts.push(...rails('po', 4.2, -4.6, 1.2, 0.72));
  for (const [i, f, o] of [[0, 3.05, { spike: 0.6 }], [1, -2.3, {}], [2, -3.9, { spike: 0.65 }]]) parts.push(...axle('po_ax' + i, f, 0.84, 0.32, 1.35, o));
  parts.push(...cab('po', { nose: 4.3, scr: 2.7, back: 1.15, w: 1.2, z0: 1.3, bonnet: 2.7, roof: 3.75, paint: 'olive' }));
  const face = mask('po_mask', [4.25, 0, 2.0], [1.75, 1.5, 0.6], { paint: 'bone', brow: 'iron', teeth: 7, gape: 0.12, nu: 9, nv: 9 });
  parts.push(face.part, box('po_beam', [4.6, 0, 0.9], [0.3, 3.1, 0.42], { paint: 'rust2' }));
  parts.push(both('po_front', [...[0.3, 0.85, 1.4].map((g, i) => spike('po_fs' + i, [4.7, g, 0.9], [1, i * 0.18, 0.05], 0.11, 0.75, { paint: i % 2 ? 'bone' : 'steel' })), horn('po_h', [[4.0, 0.45, 2.25], [4.2, 0.85, 2.5], [4.4, 1.45, 2.8], [4.35, 1.8, 3.4], [4.05, 1.85, 4.0]], [0.2, 0.17, 0.13, 0.08, 0.01], { paint: 'bone2' }), ...stack('po_st', [1.05, 1.2, 1.6], [0.95, 1.35, 5.2], 0.13)]));
  // The bed, a socket of tyres and girder round each pole's foot, and guys to the corners.
  parts.push(box('po_bed', [-1.95, 0, 1.6], [5.9, 2.9, 0.16], { paint: 'wood' }));
  rig.poles.forEach(([f, g, h], i) => {
    parts.push({ kind: 'wheel', name: 'po_t' + i, at: [f, g, h + 0.1], r: 0.62, hw: 0.2, n: 11, paint: 'tyre' }, cyl('po_so' + i, [f, g, h - 0.1], [f, g, h + 0.55], 0.2, { paint: 'metal', n: 8 }), ...[0, 1, 2].map((k) => { const t = (k / 3 + 0.12) * Math.PI * 2; return cyl('po_br' + i + k, [f + Math.cos(t) * 0.85, g + Math.sin(t) * 0.6, h - 0.05], [f, g, h + 0.65], 0.06, { paint: 'rust', n: 4 }); }));
  });
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'l' : 'r';
    parts.push(...scrap('po_' + k, s, 0.9, -4.9, 1.5, 1.5, 2.55, 4, rand, ['olive', 'rust', 'metal', 'rust2', 'grey']));
    for (let i = 0; i < 6; i++) parts.push(spike('po_sp' + s + i, [0.6 - i * 0.95, s * 1.55, 2.0 + rand() * 0.4], [0.35, s, 0.3 + rand() * 0.3], 0.08, 0.7 + rand() * 0.3, { paint: i % 2 ? 'steel' : 'bone' }));
    // Boarding hooks racked down the side, and rope.
    parts.push(hook('po_hk' + s, [-4.4, s * 1.75, 1.75], [0.2, s * 1.8, 2.75]), handprint('po_hand' + s, 2.0, s * 1.215, 2.1, s, 3.6, -8 * s));
  }
  parts.push(...[0, 1, 2, 3].map((i) => spike('po_rf' + i, [1.4 + i * 0.32, i % 2 ? 0.75 : -0.75, 3.75], [0.3, i % 2 ? 0.5 : -0.5, 1], 0.08, 0.7, { paint: 'bone' })), bladder('po_bl', [1.95, 0, 4.05], 1.0, 0.36));
  parts.push(box('po_eng', [-4.45, -0.35, 2.05], [0.85, 0.9, 0.75], { paint: 'metal', rot: [0, 0, 14] }), chain('po_ec', [-4.45, -0.35, 2.4], [-3.3, 0.7, 2.4], 0.3), box('po_bump', [-4.85, 0, 1.15], [0.2, 2.9, 0.34], { paint: 'rust2' }), cage('po_cage', [-1.95, 0.85, 2.75], [1.1, 0.95, 1.05], { bones: [[90, 0]] }));
  parts.push(person('po_drv', { hip: [2.0, -0.45, 2.5], hands: [[2.55, -0.68, 2.95], [2.55, -0.2, 2.95]], feet: [[2.7, -0.55, 2.0], [2.7, -0.3, 2.0]], mask: 'weld' }));
  parts.push(person('po_r1', { hip: [-2.35, -0.95, 2.5], hands: [[-1.95, -1.35, 2.75], [-1.85, -0.55, 3.2]], feet: [[-1.95, -1.15, 1.72], [-2.75, -0.75, 1.72]], lean: 26, roll: 8, yaw: -24, look: -20, mask: 'skull', crest: 'quilt' }), hook('po_hk1', [-2.6, -0.2, 2.75], [-0.75, -1.05, 4.05]));
  return { parts, lamps: [...face.lamps.map((p) => lampAt(p)), lampAt([-4.97, 0, 1.15], true)] };
}
// A pole and its rider, the foot at the origin. The mast bows a little under them; they stand on a stirrup
// with one leg hooked round it and an arm out for the balance and the grab.
function buildPoleRider() {
  const T = POLE_RIDER.tall, at = (h) => [0.34 * (h / T) ** 2, 0, h], top = at(T);
  const parts = [pipe('pr_mast', [at(0), at(2.4), at(4.6), at(6.2), top], 0.075, { paint: 'wood', n: 6 }), box('pr_wt', [-0.05, 0, 0.35], [0.5, 0.5, 0.42], { paint: 'metal', rot: [0, 0, 20] })];
  for (const h of [1.6, 3.2, 4.8]) parts.push(cyl('pr_bd' + h, add(at(h), [0, 0, -0.12]), add(at(h), [0, 0, 0.12]), 0.12, { paint: h > 4 ? 'rust' : 'metal', n: 6 }));
  parts.push(cyl('pr_stir', add(at(5.5), [-0.05, -0.42, 0]), add(at(5.5), [0.05, 0.42, 0]), 0.045, { paint: 'metal', n: 5 }), spike('pr_tip', top, [0.1, 0, 1], 0.1, 0.55, { paint: 'bone', n: 4 }));
  const p = at(6.35);
  parts.push(person('pr', { md: 0, hip: add(p, [0.3, 0.02, 0]), hands: [add(at(6.95), [0, -0.05, 0]), add(p, [1.0, 0.72, 0.9])], feet: [add(at(5.5), [0.1, -0.24, 0.1]), add(at(5.62), [0.12, 0.3, 0.05])], lean: 32, roll: 12, yaw: 16, look: 6, mask: 'horn', crest: 'rust', bare: true, knee: [[0.8, -0.9, 0.3], [1, 0.7, 0.2]] }));
  parts.push(hook('pr_hook', add(p, [0.42, 0.6, 0.45]), add(p, [2.0, 0.88, 1.55])), rag('pr_rag', add(at(7.2), [-0.05, 0, 0]), [-1, 0.05, -0.1], 1.9, 0.45, { paint: 'ink' }));
  return { parts, lamps: [] };
}

// ── THE HOUND-RUNNER ──────────────────────────────────────────────────────────
// Bracken's V-twin and the dogs' cage behind it, empty while they run.
function buildRunner() {
  const parts = [], rig = COLUMN_RIGS.runner;
  parts.push({ kind: 'wheel', name: 'ru_wf', at: [1.15, 0, 0.5], r: 0.5, hw: 0.12, n: 16, paint: 'tyre' }, { kind: 'wheel', name: 'ru_wr', at: [-0.6, 0, 0.5], r: 0.5, hw: 0.18, n: 16, paint: 'tyre' });
  parts.push(both('ru_frame', [cyl('ru_fork', [0.72, 0.13, 1.25], [1.15, 0.13, 0.5], 0.04, { paint: 'steel' }), cyl('ru_swing', [-0.05, 0.2, 0.42], [-0.6, 0.2, 0.5], 0.04, { paint: 'metal' }), cyl('ru_shock', [-0.4, 0.2, 0.92], [-0.55, 0.2, 0.54], 0.045, { paint: 'rust' }), spike('ru_ax', [1.15, 0.12, 0.5], [0.1, 1, 0], 0.07, 0.42, { paint: 'bone' }), spike('ru_ax2', [-0.6, 0.2, 0.5], [0, 1, 0], 0.08, 0.45, { paint: 'bone' })]));
  parts.push(cyl('ru_down', [0.72, 0, 1.08], [0.18, 0, 0.36], 0.05, { paint: 'metal' }), cyl('ru_spine', [0.72, 0, 1.18], [-0.5, 0, 0.92], 0.05, { paint: 'metal' }), box('ru_case', [0.12, 0, 0.44], [0.48, 0.32, 0.28], { paint: 'metal' }));
  for (const [k, a] of [[0, 30], [1, -30]]) { const b = [0.12 + (k ? -0.06 : 0.06), 0, 0.54], t = add(b, [Math.sin(a * DEG) * 0.42, 0, Math.cos(a * DEG) * 0.42]); parts.push(cyl('ru_jug' + k, b, t, 0.1, { paint: 'steel', n: 8 })); for (const q of [0.35, 0.6, 0.85]) parts.push(cyl('ru_fin' + k + q, mix(b, t, q - 0.04), mix(b, t, q + 0.04), 0.145, { paint: 'metal', n: 8, md: 1 })); }
  parts.push(sk('ru_tank', [sect(0.68, 0.1, 1.08, 1.28, 0.05), sect(0.45, 0.2, 1.02, 1.36, 0.08), sect(0.08, 0.15, 1.0, 1.22, 0.06)], { paint: 'rust', caps: 1, fine: 1 }), box('ru_seat', [-0.28, 0, 1.0], [0.66, 0.32, 0.12], { paint: 'leather' }));
  // The bars are antlers. The skull over the lamp had them first.
  parts.push(both('ru_bars', [horn('ru_ant', [[0.72, 0.06, 1.34], [0.58, 0.4, 1.42], [0.72, 0.66, 1.72], [0.9, 0.72, 2.05]], [0.045, 0.045, 0.03, 0.004], { paint: 'bone2' }), horn('ru_ant2', [[0.62, 0.52, 1.55], [0.86, 0.6, 1.62], [1.05, 0.58, 1.82]], [0.03, 0.022, 0.003], { paint: 'bone2', n: 4 })]));
  parts.push(skull('ru_skull', [0.98, 0, 1.42], 0.42, 0, { md: 0 }), cyl('ru_lamp', [0.88, 0, 1.12], [1.02, 0, 1.12], 0.12, { paint: 'metal', n: 9 }), cyl('ru_lens', [1.02, 0, 1.12], [1.035, 0, 1.12], 0.1, { paint: 'lamp', role: 'window', n: 9 }));
  parts.push(both('ru_ram', [spike('ru_r', [1.45, 0.1, 0.92], [1, 0.12, -0.12], 0.05, 0.55, { paint: 'bone' })]), box('ru_fend', [1.15, 0, 1.05], [0.75, 0.24, 0.05], { paint: 'rust2', rot: [0, -7, 0] }), box('ru_rfend', [-0.72, 0, 1.06], [0.66, 0.36, 0.06], { paint: 'rust2', rot: [0, 12, 0] }));
  parts.push(pipe('ru_pipe', [[0.12, 0.18, 0.55], [-0.2, 0.24, 0.62], [-0.5, 0.27, 1.1], rig.stacks[0]], 0.055, { paint: 'exhaust', n: 7 }), cyl('ru_lip', add(rig.stacks[0], [0, 0, -0.14]), rig.stacks[0], 0.075, { paint: 'metal', n: 7 }));
  // The dogs' cage, a row of spikes along the lid to keep other people's off it.
  parts.push(cyl('ru_hitch', [-0.85, 0, 0.52], [-1.6, 0, 0.5], 0.045, { paint: 'metal' }), { ...cage('ru_cage', [-2.6, 0, 1.45], [2.0, 1.3, 1.0]), minDetail: 0 }, box('ru_ax3', [-2.6, 0, 0.4], [0.1, 1.5, 0.1], { paint: 'metal' }));
  parts.push(both('ru_cw', [{ kind: 'wheel', name: 'ru_w', at: [-2.6, 0.78, 0.4], r: 0.4, hw: 0.1, n: 12, paint: 'tyre' }, spike('ru_ws', [-2.6, 0.88, 0.4], [0, 1, 0], 0.06, 0.06, { paint: 'bone' }), ...[0, 1, 2, 3, 4].map((i) => spike('ru_cs' + i, [-1.75 - i * 0.42, 0.62, 1.45], [0.2, 0.35, 1], 0.045, 0.42, { paint: i % 2 ? 'steel' : 'bone' }))]), box('ru_tarp', [-3.05, 0, 1.49], [1.0, 1.36, 0.04], { paint: 'quilt', md: 1 }), chain('ru_rope', [-1.6, 0.4, 1.4], [-0.5, 0.2, 1.0], 0.2, { paint: 'wood', r: 0.02 }), skull('ru_ls', [-3.62, 0.0, 1.0], 0.26, 180));
  parts.push(person('ru_r', { hip: [-0.3, 0, 1.16], hands: [[0.6, -0.38, 1.42], [0.6, 0.38, 1.42]], feet: [[0.32, -0.34, 0.42], [0.18, 0.36, 0.42]], lean: 30, roll: -3, look: -7, mask: 'skull', crest: 'quilt' }));
  return { parts, lamps: [lampAt([1.05, 0, 1.12]), lampAt([-3.64, 0, 0.55], true)] };
}

// ── THE SCOUT ─────────────────────────────────────────────────────────────────
// One rider, a long fork, and three whips off their back with rags on, so the rest of them can see where
// it's got to over a rise. The thing you see before the column.
function buildBike() {
  const parts = [], rig = COLUMN_RIGS.bike;
  parts.push({ kind: 'wheel', name: 'bi_wf', at: [1.2, 0, 0.42], r: 0.42, hw: 0.08, n: 16, paint: 'tyre' }, { kind: 'wheel', name: 'bi_wr', at: [-0.78, 0, 0.46], r: 0.46, hw: 0.16, n: 16, paint: 'tyre' });
  parts.push(both('bi_fr', [cyl('bi_fork', [0.52, 0.1, 1.12], [1.2, 0.1, 0.42], 0.03, { paint: 'steel' }), cyl('bi_sw', [-0.1, 0.18, 0.4], [-0.78, 0.18, 0.46], 0.035, { paint: 'metal' }), spike('bi_ax', [-0.78, 0.18, 0.46], [0, 1, 0], 0.06, 0.55, { paint: 'bone' }), horn('bi_bar', [[0.5, 0.05, 1.18], [0.42, 0.3, 1.36], [0.28, 0.42, 1.34]], [0.022, 0.022, 0.024], { paint: 'metal', n: 4 })]));
  parts.push(cyl('bi_dn', [0.5, 0, 1.0], [0.18, 0, 0.32], 0.04, { paint: 'metal' }), cyl('bi_sp', [0.52, 0, 1.08], [-0.6, 0, 0.78], 0.04, { paint: 'metal' }), box('bi_eng', [0.1, 0, 0.42], [0.5, 0.28, 0.24], { paint: 'metal' }), cyl('bi_j0', [0.16, 0, 0.5], [0.36, 0, 0.84], 0.1, { paint: 'steel', n: 7 }), cyl('bi_j1', [0.04, 0, 0.5], [-0.16, 0, 0.8], 0.1, { paint: 'steel', n: 7 }), sk('bi_tank', [sect(0.5, 0.07, 0.95, 1.14, 0.04), sect(0.28, 0.17, 0.88, 1.2, 0.07), sect(-0.08, 0.11, 0.84, 1.02, 0.05)], { paint: 'rust', caps: 1, fine: 1 }), box('bi_seat', [-0.35, 0, 0.88], [0.6, 0.26, 0.09], { paint: 'leather' }));
  parts.push(pipe('bi_pipe', [[0.15, 0.2, 0.42], [-0.3, 0.26, 0.4], [-0.75, 0.26, 0.72], rig.stacks[0]], 0.045, { paint: 'exhaust', n: 6 }), skull('bi_skull', [0.8, 0, 1.18], 0.32, 0, { md: 0 }), cyl('bi_lens', [0.74, 0, 0.92], [0.86, 0, 0.92], 0.09, { paint: 'lamp', role: 'window', n: 8 }));
  parts.push(both('bi_sp2', [spike('bi_ram', [1.05, 0.13, 0.62], [1, 0.1, 0.1], 0.04, 0.72, { paint: 'bone' })]));
  parts.push(person('bi_r', { hip: [-0.4, 0, 1.02], hands: [[0.28, -0.42, 1.36], [0.28, 0.42, 1.36]], feet: [[0.3, -0.3, 0.42], [0.42, 0.32, 0.5]], lean: 36, roll: 3, look: 6, mask: 'gas', crest: 'rust', md: 0 }));
  [[-0.32, 2.2, 'rust2'], [0, 2.6, 'ink'], [0.32, 2.0, 'quilt']].forEach(([g, l, c], i) => { const a = [-0.62, g * 0.4, 1.1], d = unit([-0.2, g * 0.55, 1]), t = add(a, mul(d, l)); parts.push(cyl('bi_wh' + i, a, t, 0.018, { paint: 'steel', n: 3 }), rag('bi_rg' + i, add(t, mul(d, -0.2)), [-1, g * 0.3, -0.12], 0.72 + i * 0.03, 0.34, { paint: c, ph: i })); });
  return { parts, lamps: [lampAt([0.88, 0, 0.92]), lampAt([-0.95, 0, 0.75], true)] };
}

// ── The files ─────────────────────────────────────────────────────────────────
const classFacts = { contactSize: 0.3333, modelScale: 1, metres: M_PER_UNIT, light: [0.4, 1.15, 0.3] };
// Only the paints a mesh uses, so a bike doesn't carry a freighter's.
function used(parts, out = new Set()) {
  for (const p of parts) { if (p.paint) out.add(p.paint); if (p.capFore?.paint) out.add(p.capFore.paint); if (p.parts) used(p.parts, out); }
  return out;
}
function doc(id, name, note, built, extraParams = {}) {
  const u = used(built.parts);
  return {
    id, kind: 'mesh',
    params: {
      name, note, classFacts, navLamps: null, lamps: built.lamps, finish: 'matte', paints: Object.fromEntries(Object.entries(PAINTS).filter(([k]) => u.has(k))),
      parts: [group(id + '_metres', built.parts, { xf: { s: R(S, 6) } })],
      ...extraParams,
    },
  };
}
const NOTE = 'A Wildblood column rig, drawn by plugins/column as a ground contact of class column. Authored in metres in scripts/shapes/concepts/wildblood-column.mjs and scaled to 7.2 m a unit, the podracer\'s. Tyres on h = 0. No words anywhere on it.';
const files = [
  ['howl', doc('column', 'The Howl', 'The flagship: two chassis under a crashed freighter. ' + NOTE, buildHowl(), { variants: { cart: 'column_cart', drum: 'column_drum', hunter: 'column_hunter', pole: 'column_pole', polerider: 'column_polerider', runner: 'column_runner', bike: 'column_bike' } })],
  ['cart', doc('column_cart', 'The Slake cart', 'The water tanker, up-armoured. ' + NOTE, buildCart())],
  ['drum', doc('column_drum', 'The drum truck', 'Horns, drums and two burners. ' + NOTE, buildDrum())],
  ['hunter', doc('column_hunter', 'A hunter', 'A spiked pursuit car on truck axles. ' + NOTE, buildHunter())],
  ['pole', doc('column_pole', 'A pole truck', 'Its two poles are drawn separately, as column_polerider. ' + NOTE, buildPole())],
  [null, doc('column_polerider', 'A pole and its rider', 'Stood in a pole truck\'s sockets by the renderer and swayed there. Its foot is the origin. ' + NOTE, buildPoleRider())],
  ['runner', doc('column_runner', 'The hound-runner', 'A V-twin towing the dogs\' cage. ' + NOTE, buildRunner())],
  ['bike', doc('column_bike', 'The scout', 'One rider and three whips. ' + NOTE, buildBike())],
];
const OFF = 0.15;   // metres a mesh may stray from its row in column-rigs.js, any way
let bad = false;
for (const [rig, d] of files) {
  const file = 'mesh_' + d.id + '.json';
  const v = validateMesh(d.params, file);
  for (const w of v.warnings) console.warn('warn', w);
  if (v.errors.length) { bad = true; for (const e of v.errors) console.error(e); continue; }
  const faces = compileMesh(d.params, { detail: 1 }).faces, far = compileMesh(d.params, { detail: 0 }).faces, { lo, hi } = meshStats(faces).bounds;
  const [L, W, H] = [0, 1, 2].map((i) => (hi[i] - lo[i]) * M_PER_UNIT), low = lo[2] * M_PER_UNIT;
  if (rig) {
    const q = COLUMN_RIGS[rig];
    for (const [k, got] of [['len', L], ['wide', W], ['tall', H]]) if (Math.abs(got - q[k]) > OFF) { bad = true; console.error(file + ': ' + got.toFixed(2) + ' m ' + k + ', and column-rigs.js says ' + q[k]); }
    const eye = d.params.lamps[1].n[0] > 0 ? d.params.lamps[1].at : d.params.lamps[0].at;
    if (eye.some((x, i) => Math.abs(x * M_PER_UNIT - q.eyes[i]) > 0.05)) { bad = true; console.error(file + ': its lamps are at ' + eye.map((x) => (x * M_PER_UNIT).toFixed(2)) + ', and column-rigs.js says ' + q.eyes); }
    if (Math.abs(low) > 0.02) { bad = true; console.error(file + ': its lowest point is ' + low.toFixed(3) + ' m, not on the road'); }
  }
  const text = formatMesh(d);
  writeFileSync(new URL('../../../content/vehicle_models/' + file, import.meta.url), text);
  console.log(`${file}  ${(text.length / 1024).toFixed(0)} KB  ${faces.length}/${far.length} faces  ${L.toFixed(1)} x ${W.toFixed(1)} x ${H.toFixed(1)} m, f ${(lo[0] * M_PER_UNIT).toFixed(2)}..${(hi[0] * M_PER_UNIT).toFixed(2)}`);
}
if (bad) process.exit(1);
