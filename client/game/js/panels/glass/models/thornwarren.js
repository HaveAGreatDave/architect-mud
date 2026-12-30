// The Thornwarren: building-model arms for the Wildblood's town in the Scarletwastes, the wall round it, and the
// wrecks out in the open country (docs/proposals/scarletwastes-rebuild.md).
//
// Every arm is wreckage, built with glass/scrap-kit.js in metres from the tile's middle: x along the front, y out
// of the door, z up. The rules, all of them David's or story's:
//   · It's frightening everywhere, inside the wall too. The people are kind; the place isn't.
//   · Bones, cages, hooks, chains and masks. No bodies.
//   · Fire is the only light, and nothing carries a word.
//   · Told apart by outline: an organ of exhausts, a ship upside down, a wheel of buckets, a locomotive.
// An arm is `arm(fires, build, smoke)`: the fires first, since everything built after them is baked in their light.
// ⚠ Nothing here reads `fh` or `h` (see the kit's header).
import { MAT, PAINTS, TILE, scrapKit } from '../scrap-kit.js';

const arm = (fires, build, smoke) => (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F) => {
  const K = scrapKit({ ctx, cam, F, E, seed, night, alpha, now, dx, dy });
  K.fires(typeof fires === 'function' ? fires(K.R, m) : fires);
  if (K.drawing) build(K, m);
  else if (smoke) smoke(K, m);
  K.done();
};
const PI = Math.PI, TAU = PI * 2, HALF = 8.95;

// ── THE WALL ─────────────────────────────────────────────────────────────────────────────────────────────────
// One tile of it. `flags.entrance` on a wall tile is the way OUT, so +y is the desert and x runs along the wall.
// Bales of crushed cars at the foot, two courses of wrecks laid on them, a crest of whatever would stand up, and
// the thorn grown up through all of it from outside. Every course overhangs the tile's ends, so no joint shows.
const COURSES = [
  // a bus lengthways and a container end-on
  (K, z, s) => { const f = K.R(s) < 0.5; K.bus(K.at(f ? -3 : 3, 0.5, z - 0.45, (K.R(s + 1) - 0.5) * 0.12 + (f ? 0 : PI)), s, { face: f ? 1 : -1 }); K.container(K.at(f ? 6.1 : -6.1, 1.1, z, PI / 2 + (K.R(s + 2) - 0.5) * 0.2), s + 3, { open: 1 }); },
  // two containers end to end and a lorry's face
  (K, z, s) => { K.container(K.at(-5.8, 0.4, z, (K.R(s) - 0.5) * 0.16), s, { face: 1 }); K.container(K.at(0.7, 0.1, z + 0.1, (K.R(s + 1) - 0.5) * 0.2), s + 5, { face: 1 }); K.cab(K.at(6.4, 1.5, z - 0.5, PI / 2 + (K.R(s + 2) - 0.5) * 0.3), s + 2, { lite: 1 }); },
  // a length of airliner
  (K, z, s) => { K.fuselage(K.at(0, 0.3, z, (K.R(s) - 0.5) * 0.08), 17, 1.62, s, { n: 10, segs: 4, torn: 0, face: 1 }); },
  // a road tanker, a stack of slabs and a car's face
  (K, z, s) => { K.tanker(K.at(-3.6, 0.4, z, (K.R(s) - 0.5) * 0.12), 9.6, 1.34, s, { face: 1 }); K.slabs(3.5, 0.4, PI / 2, 3, s, z); K.car(K.at(6.9, 1.1, z, PI / 2 + 0.1), s + 4); K.slab(K.at(6.9, 0.6, z + 1.5, 0.2), s + 6); },
  // lorries' faces, side by side
  (K, z, s) => { K.cab(K.at(-6.2, 1.4, z - 0.5, PI / 2 + 0.12), s, { lite: 1 }); K.container(K.at(-2.4, 0.9, z, PI / 2 - 0.08), s + 1, { open: 1 }); K.cab(K.at(1.6, 1.6, z - 0.4, PI / 2 - 0.1), s + 2, { lite: 1 }); K.container(K.at(6, 0.3, z, 0.1), s + 3, { face: 1 }); },
];
const wallFires = (R) => { const x = (R(8) - 0.5) * 12, F = [[-x * 0.7, 4.7, 1.05, 0.9]]; if (R(7) < 0.4) F.push([x, 0.4, 14.6, 1.3]); else if (R(7) < 0.7) F.push([x, 3.6, 12.4, 1.2, 1]); return F; };
function wall(K) {
  const R = K.R, A = K.at(0, 0);
  K.solid(A, -HALF, HALF, -1.5, 1.5, 0, 13.2, MAT.scorch, { skip: 'bxX', dark: 0.42 });
  for (let i = 0; i < 4; i++) { const h = 1.9 + R(20 + i) * 0.9; K.solid(K.at(-6.8 + i * 4.5, (R(30 + i) - 0.5) * 0.7, 0, (R(40 + i) - 0.5) * 0.2), -2.4, 2.4, -2.2, 2.4, 0, h, MAT.crush, { skip: 'b' }); }
  // three courses, no two alike in a tile, and sheets bolted over what still shows between them
  const p = Math.floor(R(1) * 5), q = (p + 1 + Math.floor(R(2) * 2)) % 5, r = (q + 1 + Math.floor(R(3) * 2)) % 5;
  COURSES[p](K, 2.4, 100); COURSES[q](K, 6, 200); COURSES[r](K, 9.6, 300);
  K.patch(A, -HALF, HALF, 1.9, 5, 12.6, 9, 400);
  // the crest: three things that would stand up, one of them now and then a whole bus on its end
  for (let i = 0; i < 3; i++) {
    const x = -6 + i * 6 + (R(50 + i) - 0.5) * 2.4, k = R(60 + i), z = 13;
    if (i === 1 && k < 0.3) K.bus(K.tip(K.at(x, 0.2, z + 2.2, 0.4 + k * 3), 'Y', -1.38), 70, { len: 9 });
    else if (k < 0.4) K.car(K.tip(K.at(x, 0.4, z + 1.9, R(63 + i) * 6), 'Y', -1.2), 73 + i);
    else if (k < 0.62) K.slabs(x, 0, R(66 + i) * 3, 2, 76 + i, z);
    else if (k < 0.84) { K.bar([x - 1.6, 0.4, z - 0.6], [x + 0.9, 0.9, z + 5.6], 0.24, MAT.iron, 3); K.bar([x + 1.7, 0.2, z - 0.6], [x - 0.7, 0.8, z + 4.4], 0.22, MAT.rust, 3); K.face([[x - 1.5, 0.6, z], [x + 1.6, 0.5, z], [x + 0.9, 0.9, z + 2.8], [x - 0.5, 0.7, z + 3.4]], PAINTS[i + 1]); }
    else K.container(K.at(x, 0.2, z, R(69 + i) * 3), 80 + i, { len: 4.6 });
  }
  K.spikes([-HALF, 2.4, 5.2], [HALF, 2.4, 8.6], 4, [0, 1, 0.35], 3, 0.17, 90);
  K.spikes([-HALF, 0.9, 13.1], [HALF, 0.9, 13.1], 6, [0, 0.55, 1], 3.4, 0.17, 95);
  // the thorn, rooted outside, through the gaps and over the top
  for (let i = 0; i < 3; i++) {
    const x = -6.4 + i * 6.4 + (R(110 + i) - 0.5) * 3, w = (R(112 + i) - 0.5) * 6;
    K.thorn([[x, 4.4, -0.3], [x + w * 0.4, 3.3, 4], [x - w * 0.5, 2.9, 8], [x + w * 0.6, 2.4, 12], [x + w * 0.2, 0.6, 15.2 + R(114 + i) * 1.8], [x + w, -2.2, 12.6]], 0.6, 0.1, 2, 116 + i * 40);
  }
  // what's hung out for whoever comes up the road
  if (R(4) < 0.4) { const x = (R(5) - 0.5) * 12; K.bar([x, 0, 13.6], [x, 4.8, 14.6], 0.16, MAT.iron); K.hung([x, 4.6, 14.5], 6.6, 1.7, 2.8, { bones: R(6) < 0.85 }); }
  else if (R(4) < 0.75) for (let i = 0; i < 2; i++) { const x = -4 + i * 7 + R(9 + i) * 2; K.bar([x, 0.8, 12.8], [x, 1.8, 16.4], 0.12, MAT.wood, 3); K.skull(K.at(x, 1.9, 16.4, (R(12 + i) - 0.5) * 0.8), 1.7, i ? 1 : 0); }
  // the watch's walk, inside, and what's been bolted over the back of it
  K.patch(A, -HALF, HALF, -1.6, 3.4, 9.6, 6, 460);
  K.deck(K.at(0, 0, 12), -HALF, HALF, -3, -1.5, {}); for (const x of [-6, 0, 6]) K.strip([x, -2.9, 11.9], [x, -1.6, 8.6], 0.24, MAT.wood, [1, 0, 0]);
}

// ── THE TOWERS ───────────────────────────────────────────────────────────────────────────────────────────────
// The shaft every tower shares: bales, two containers stood on end back to back, a scaffold round them.
function shaft(K, top) {
  K.solid(K.at(0, 0), -4.2, 4.2, -4.2, 4.2, 0, 2.6, MAT.crush, { skip: 'b' });
  K.solid(K.at(0, 0, 0, 0.14), -3.4, 3.4, -3.4, 3.4, 2.6, 5, MAT.crush, { skip: 'b' });
  for (const k of [-1, 1]) K.container(K.tip(K.at(k * 1.32, 0, 5 + 5.6, PI / 2), 'Y', -PI / 2), 300 + k, { len: 11.2 });
  K.solid(K.at(0, 0), -1.6, 1.6, -1.6, 1.6, 5, top - 0.2, MAT.scorch, { skip: 'b', dark: 0.5 });
  for (const x of [-1, 1]) for (const y of [-1, 1]) K.bar([x * 3.5, y * 3.5, 2.6], [x * 2.7, y * 2.7, top], 0.2, x * y > 0 ? MAT.iron : MAT.rust, 4, 0.16);
  for (const z of [7.4, 10.8, 14]) for (const y of [-1, 1]) { K.strip([-3.2, y * 3.2, z], [3, y * 3, z + 2.6], 0.24, MAT.iron, [0, 1, 0]); K.strip([y * 3.2, 3.2, z], [y * 3, -3, z + 2.6], 0.24, MAT.rust, [1, 0, 0]); }
}
// The head: a deck, a ring of plates with slits cut in them, a pilot's bubble for a roof, spikes all round.
function head(K, z) {
  K.solid(K.at(0, 0), -3.6, 3.6, -3.6, 3.6, z, z + 0.4, MAT.scorch);
  for (let i = 0; i < 8; i++) { const w = i / 8 * TAU + 0.2, B = K.at(Math.sin(w) * 3.5, -Math.cos(w) * 3.5, z + 0.4, w); K.box(B, -1.3, 1.2, -0.08, 0.08, 0, 1.3 + K.R(320 + i) * 0.8, PAINTS[Math.floor(K.R(330 + i) * 7)], { skip: 'b' }); K.spike(K.P(B, 0.4, 0, 0.6), K.P({ ...B, o: [0, 0, 0] }, 0, -1, 0.5), 2 + K.R(340 + i), 0.16); }
  for (const x of [-1, 1]) for (const y of [-1, 1]) K.bar([x * 2.4, y * 2.4, z + 0.4], [x * 2, y * 2, z + 3.4], 0.14, MAT.iron);
  K.lathe(K.at(0, 0, z + 3.3), [[3.4, 0], [2.7, 0.8], [1.2, 1.5], [0.4, 1.7]], 8, (j, i) => (K.R(350 + j * 8 + i) < 0.4 ? MAT.rust : MAT.skinDk), { mass: true, cap: MAT.iron, foot: MAT.black });
}
const TOWER_H = 17, TOWER_FIRES = [[0, 0, TOWER_H + 5.4, 1.6, 1], [0, 3.2, TOWER_H + 1.8, 1], [0, 5, 1.05, 1]];
function tower(K) {
  shaft(K, TOWER_H); head(K, TOWER_H);
  K.lathe(K.at(0, 0, TOWER_H + 4.8), [[0.5, 0], [0.7, 0.4]], 8, MAT.rust, { cap: MAT.ember });
  // looking both ways out over the country: a skull on each outer face, and what it's hung with
  for (const k of [-1, 0, 1]) K.skull(K.at(k * 2.3, 3.5 - Math.abs(k), 14 - Math.abs(k) * 1.4, -k * 0.6), k ? 1.3 : 2.4, k ? 0 : 1);
  for (const k of [-1, 1]) { K.bar([k * 2.6, 2.6, 16.6], [k * 5.6, 5.4, 17.2], 0.16, MAT.iron); K.hung([k * 5.4, 5.2, 17.1], 8 + k, 1.3, 2.2, { pose: k > 0 ? 7 : 5 }); K.thorn([[k * 6.4, 5.4, 0], [k * 5, 4.4, 3.4], [k * 3.8, 4, 7.4], [k * 2.4, 3.6, 10.6], [k * 0.6, 3.4, 13.2]], 0.55, 0.14, 2, 360 + k * 9); }
  K.solid(K.at(-6.3, -0.6, 0, 0.1), -2.8, 2.4, -1.9, 1.9, 0, 11, MAT.crush, { skip: 'b' }); K.solid(K.at(6.3, -0.6, 0, -0.1), -2.4, 2.8, -1.9, 1.9, 0, 11, MAT.crush, { skip: 'b' });
  K.spikes([-HALF, 2, 5], [HALF, 2, 5], 6, [0, 1, 0.5], 2.6, 0.16, 380);
}

// ── THE GATES ────────────────────────────────────────────────────────────────────────────────────────────────
// Two towers either side of a road tile, each drawing its half of the face over it: `m.side` is which way along
// local x the road lies. Nothing in the face is mass, so nothing in it can stop a lorry, and nothing hangs
// lower than 5.6 m. `u` counts metres from the face's middle, toward this tower.
const gateFires = (R, m) => { const s = m.side || 1; return [[s * TILE - s * 3.7, 2.2, 12.1, 1.15, 0, 0], [0, 0, TOWER_H + 5.4, 1.5, 1], [s * 5.6, 3.9, 1.1, 1]]; };
function gateTower(K, m) {
  const s = m.side || 1, cx = s * TILE, X = (u) => cx - s * u, out = [0, 1, 0];
  shaft(K, TOWER_H); head(K, TOWER_H);
  K.lathe(K.at(0, 0, TOWER_H + 4.8), [[0.5, 0], [0.7, 0.4]], 8, MAT.rust, { cap: MAT.ember });
  // the shoulder that carries it, out to the tile's edge
  K.solid(K.at(s * 5.4, 0), -3.55, 3.55, -2, 2, 0, 2.8, MAT.crush, { skip: 'b' }); K.solid(K.at(s * 5.8, 0, 0, s * 0.05), -3, 3, -1.7, 1.7, 2.8, 8, MAT.scorch, { skip: 'b' });
  K.container(K.at(s * 5.4, 0.3, 8, 0), 400); K.solid(K.at(-s * 6.2, -0.4, 0, 0.08), -2.6, 2.6, -2, 2, 0, 12, MAT.crush, { skip: 'b' });
  for (const y of [-1.3, 1.3]) { K.girder([s * 8, y, 9], [X(0.12), y, 8.9], 1.5, MAT.iron, 6); K.girder([s * 7, y, 16], [X(0.12), y, 15.4], 1.1, MAT.rust, 6); }
  const at = (pts, mat, o) => K.face(pts.map(([u, y, z]) => [X(u), y, z]), mat, { n: out, ...o });
  // the upper jaw: ploughshares for teeth
  for (const [i, u] of [0.95, 2.75, 4.55, 6.35, 8.1].entries()) { const L = i === 1 ? 3.1 : 2.2 + K.R(410 + i) * 0.5, y = 2.6 - u * 0.16; at([[u - 0.85, y, 8.9], [u + 0.85, y, 8.9], [u + 0.12, y + 0.5, 8.9 - L], [u - 0.12, y + 0.5, 8.9 - L]], i % 2 ? MAT.bone : MAT.chrome); at([[u - 0.85, y - 0.5, 8.9], [u + 0.85, y - 0.5, 8.9], [u + 0.12, y + 0.45, 8.9 - L], [u - 0.12, y + 0.45, 8.9 - L]], MAT.iron, { n: [0, -1, 0] }); }
  // the lip, the cheek, the snout, the brow: bonnets, doors and a digger's blade
  at([[0, 3.2, 9.9], [8.8, 1.6, 10.3], [8.8, 1.7, 8.7], [0, 3.3, 8.5]], MAT.oxide);
  at([[2.4, 2.9, 11.2], [7.6, 1.5, 12.4], [8.2, 1.7, 9.9], [1.5, 3.1, 9.7]], MAT.rust);
  at([[5.8, 2, 14.6], [8.4, 1.2, 14], [8.2, 1.5, 11.6], [6.2, 1.9, 11.4]], MAT.deep);
  at([[0, 4.6, 13.6], [0.95, 3.6, 13.4], [1.75, 3.5, 9.9], [0, 5, 9.7]], MAT.ochre, { n: [-s * 0.5, 0.86, 0] });
  at([[0.25, 5, 10.9], [1.2, 4, 10.9], [1.4, 3.9, 10.1], [0.3, 5.05, 10]], MAT.socket, { n: [-s * 0.4, 0.9, 0] });
  K.hex({ o: [X(0), 0, 0], X: [-s, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }, [[0.4, 2.2, 13.3], [7.9, 1, 15], [7.9, 2.6, 15], [0.4, 4.4, 13.3], [0.2, 2.2, 14.9], [8.3, 1, 17], [8.3, 2.4, 17], [0.2, 4.2, 14.9]], { _: MAT.deep, Y: MAT.oxide, t: MAT.rust, b: MAT.black });
  at([[0, 3.4, 18.6], [2.6, 2.7, 18], [3, 3, 15.2], [0, 3.9, 14.8]], MAT.blue); at([[2.6, 2.6, 18.2], [6, 1.9, 18.4], [6.6, 2.1, 16.3], [2.9, 2.9, 15.4]], MAT.rust);
  // the eye: a burning rim down a dark hole
  at([[1.7, 2.6, 13.2], [5.9, 1.8, 14.5], [6, 1.9, 11.6], [2.2, 2.7, 11.1]], MAT.socket);
  const eye = { o: [X(3.75), 2.35, 12.7], X: [1, 0, 0], Y: [0, 0, 1], Z: [0, 1, 0] };
  K.lathe(eye, [[1.35, -0.3], [1.5, 0.1], [1.05, 0.35], [0.85, 0]], 10, [MAT.rubber, MAT.iron, MAT.coal]); K.lathe(K.by(eye, 0, 0, -0.1), [[0.95, 0], [0.9, 0.05]], 8, MAT.ember, { cap: MAT.slag });
  // horns, a crown, and what hangs from them
  K.bar([X(6.4), 1.8, 17], [X(9.6), 2.6, 19.2], 0.75, MAT.boneDk, 6, 0.55); K.bar([X(9.6), 2.6, 19.2], [X(11.2), 3.4, 22.4], 0.55, MAT.bone, 6, 0.32); K.bar([X(11.2), 3.4, 22.4], [X(10.6), 4, 25.2], 0.32, MAT.bone, 5, 0.04);
  K.spikes([X(0.4), 2.6, 18.2], [X(6), 2, 18], 4, [-s * 0.1, 0.1, 1], 2.6, 0.2, 430);
  K.chain([X(8.6), 2.6, 9], [X(4.4), 2.8, 8.9], 0.9); K.hung([s * 7.6, 3.4, 12.4], 6.4, 1.3, 2.2, { pose: s > 0 ? 1 : 6 }); K.bar([s * 7.2, 1.6, 12.3], [s * 7.7, 3.7, 12.5], 0.14, MAT.iron);
  for (const k of [0, 1, 2]) { K.bar([s * (3.2 + k * 1.7), 4.6, 0], [s * (3.2 + k * 1.7), 4.7, 3.6 + k * 0.7], 0.08, MAT.wood); K.skull(K.at(s * (3.2 + k * 1.7), 4.8, 3.6 + k * 0.7, s * 0.2), 0.8, k === 1 ? 1 : 0); }
  K.thorn([[-s * 5, 4.6, 0], [-s * 4, 4, 3.4], [-s * 2, 3.9, 7.4], [s * 1.4, 3.6, 10.8], [s * 5, 2.8, 12.6], [s * 8.6, 2.2, 15.4]], 0.6, 0.16, 2, 440);
  K.spikes([-HALF, 1.8, 6], [-3, 2.2, 6], 3, [0, 1, 0.5], 2.6, 0.16, 460);
}

// ── THE LANDMARK ─────────────────────────────────────────────────────────────────────────────────────────────
// An airliner that came down nose first and was never moved: the tail is a crown of fire you can see from the
// Reach road, the wings are gallows, and the town is guyed to it.
const PLANE_LEAN = 0.1, PLANE_L = 44;
const PLANE_FIRES = [[4.1, 0, 43.4, 2.6], [3, -2, 42.4, 1.7, 1], [5, 2.2, 42.4, 1.7, 1], [-9.4, 0.6, 15.6, 1.5, 0, 0], [5.6, 5.4, 1.1, 1.2], [-6, 5, 1.1, 1], [0.4, 7.4, 10.4, 1.5]];
function airliner(K) {
  const R = K.R, A = K.at(0, 0), S = K.tip(K.at(1, 0, 20), 'Y', -(PI / 2 - PLANE_LEAN));   // S.X climbs the hull
  const lie = { o: K.P(S, 0, 0, 0), X: [0, 1, 0], Y: S.Z, Z: S.X }, up = S.X, onHull = (t) => K.P(S, t, 0, 0);
  // the ground it opened, and the nose folded up in it
  K.lathe(A, [[8.6, 0], [6.8, 1], [4.8, 2.6], [3.6, 3.1]], 14, (j, i) => (R(j * 14 + i) < 0.3 ? MAT.deep : MAT.earth), { mass: true });
  for (let i = 0; i < 12; i++) { const w = i / 12 * TAU, B = K.at(Math.cos(w) * 3.6, Math.sin(w) * 3.6, 1.8, w - PI / 2), l = 2.6 + R(i + 40) * 2.8; K.quad(B, [[-0.9, 0, 0], [0.9, 0, 0], [0.5 + R(i) * 0.4, 1.4 + R(i + 9), l], [-0.6, 1.7, l * 0.8]], i % 3 ? MAT.skinDk : MAT.rust); }
  // the barrel, full to three quarters of the way up and drawn in to the tail
  K.fuselage(S, PLANE_L, 3, 500, { n: 14, segs: 9, r1: 1.1, keep: 0.66, up: 0, band: MAT.oxide, torn: 0 });
  // wings: x the span, y up the hull, z through the wing. Nose down, so they sweep at the sky
  const W = (t, k, root = 2.4) => { const o = onHull(t); return { o: [o[0] + k * root, o[1], o[2]], X: [k, 0, 0.1], Y: up, Z: [0, 1, 0] }; };
  const skin = { _: MAT.skin, t: MAT.skin, b: MAT.skinDk, y: MAT.deep, Y: MAT.rust };
  K.wing(W(-2, -1), 14.6, 8, 3, 0.9, skin, 7, { mass: true }); K.wing(W(-3, 1), 7, 8, 5.6, 0.9, skin, 3.4, { mass: true });
  for (let i = 0; i < 6; i++) { const B = W(-3, 1), y = 0.8 + i * 1; K.strip(K.P(B, 6.8, y, 0), K.P(B, 8 + R(i + 60) * 3.4, y + 0.5, (R(i + 70) - 0.5) * 2), 0.5, i % 2 ? MAT.iron : MAT.skinDk, [0, 1, 0]); }
  for (let i = 0; i < 5; i++) { const B = W(-2, -1); K.face([K.P(B, 2 + i * 2.4, 2 + i * 1.1, 0.6), K.P(B, 4 + i * 2.4, 3 + i * 1.1, 0.55), K.P(B, 3.8 + i * 2.4, 1 + i * 1.1, 0.6), K.P(B, 2.2 + i * 2.4, 0.2 + i * 1.1, 0.7)], i % 2 ? MAT.rust : MAT.oxide, { n: [0, 1, 0] }); }
  // the tail: both stabilisers and the fin, the cross you see from the road
  K.wing(W(15.4, -1, 1), 7.4, 5, 2.4, 0.6, skin, 3.2, { mass: true }); K.wing(W(15.4, 1, 1), 5, 5, 3.4, 0.6, skin, 2.2, { mass: true });
  { const o = onHull(14.6); K.wing({ o: [o[0], o[1] - 1.2, o[2]], X: [0, -1, 0.06], Y: up, Z: [1, 0, 0] }, 8.6, 7, 3.4, 0.6, { _: MAT.oxide, t: MAT.oxide, b: MAT.rust }, 4, { mass: true }); }
  // an engine slung off the long wing with a fire in it, and the cages down the rest of it
  K.engine(K.at(-9.4, 0.6, 11.2), 1.7, 4.4, { lit: 1 }); for (const k of [-1, 1]) K.chain([-9.4 + k, 0.6 + k, 15.4], [-9.2 + k * 0.5, 0.3, 21.6], 0, MAT.black);
  for (const [i, x, z, d] of [[0, -5.6, 18, 7], [1, -13, 23, 9], [2, -15.2, 25, 6]]) K.hung([x, 0.7, z], d, 1.7, 2.7, { pose: [6, 7, 1][i], turn: 0 });
  K.hung([6, 0.8, 16], 6, 1.6, 2.6, { pose: 3, turn: 0 }); K.hung([8.4, 0.6, 17], 10, 1.5, 2.5, { pose: 0, turn: 5 });
  // two lookouts bolted round the hull, and the way up to them
  for (const [z, r] of [[11, 5], [30, 4.8]]) { const B = K.by(A, 1 + (z - 20) * PLANE_LEAN, 0, z); K.lathe(B, [[r, 0], [r, 0.35]], 10, MAT.rust, { cap: MAT.wood, foot: MAT.char, mass: true }); for (let i = 0; i < 10; i++) { const w = (i + 0.5) / 10 * TAU, v = (i + 1.5) / 10 * TAU, p = (q, h) => K.P(B, Math.cos(q) * r, Math.sin(q) * r, h); K.strip(p(w, 0.3), p(w, 1.7), 0.14, MAT.iron, [Math.cos(w), Math.sin(w), 0]); if (i % 3) K.face([p(w, 1.7), p(v, 1.4), p(v, 0.4), p(w, 0.3)], i % 2 ? MAT.rust : MAT.blue); if (i % 2) K.spike(p(w, 1), [Math.cos(w), Math.sin(w), 0.4], 2.2, 0.2, MAT.iron, 3); } }
  K.ladder([0.6, 3.5, 2.2], [0.8, 3.5, 11], 0.9, MAT.iron); K.ladder([0.4, 3.3, 11.4], [2, 3.3, 30], 0.9, MAT.iron);
  // the guys, and the hides and rags strung down them
  for (let i = 0; i < 6; i++) { const w = i / 6 * TAU + 0.5, p = [1.9 + Math.cos(w) * 3, Math.sin(w) * 3, 29.6], q = [Math.cos(w) * 9.4, Math.sin(w) * 9.4, 0.2], on = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]; K.bar(p, q, 0.08, MAT.black, 3); K.rag(on(0.45), on(0.8), 2, 90 + i, i % 2 ? MAT.rag : MAT.hide, 4); K.spike([q[0], q[1], 0], [Math.cos(w) * 0.5, Math.sin(w) * 0.5, 1], 2, 0.24); }
  // a face front and back, where the road and the Commons see them
  K.girder([0.4, 1.4, 8.4], [0.4, 7.4, 9.4], 0.7, MAT.iron, 5); K.skull(K.at(0.4, 3, 14.6, 0), 5.4, 1, MAT.ember); K.skull(K.at(1.4, -3, 19, PI), 4.6, 2);
  K.thorn([[5.4, 4.6, 0], [4.2, 3.4, 4.6], [1.8, 3.6, 9.4], [-1.6, 3.4, 13.6], [-2.4, 1.6, 19], [-0.8, 3, 24.6], [2.4, 2.8, 28.4]], 0.75, 0.14, 3, 540); K.thorn([[-6, -4, 0], [-3.6, -3.4, 5], [-0.4, -3.6, 10], [3.2, -2.8, 16], [4.6, 0, 22], [3.4, 2.4, 27]], 0.66, 0.12, 3, 580);
  // the crown
  const C = K.by(A, 1 + 22.4 * PLANE_LEAN + 0.8, 0, 40.4); K.lathe(C, [[1.3, 0], [2.4, 1.2], [2.2, 1.6]], 10, (j, i) => (i % 2 ? MAT.rust : MAT.coal), { cap: MAT.ember });
  for (let i = 0; i < 9; i++) { const w = i / 9 * TAU; K.spike(K.P(C, Math.cos(w) * 2.2, Math.sin(w) * 2.2, 1), [Math.cos(w) * 0.7, Math.sin(w) * 0.7, 1], 3.4 + R(i + 80) * 2, 0.32, i % 2 ? MAT.iron : MAT.rust); }
}

// ── THE SIXTEEN ──────────────────────────────────────────────────────────────────────────────────────────────

// The Thorn Gate's guardhouse: a tank on a blockhouse, its gun laid down the gateway.
function gatehouse(K) {
  K.solid(K.at(0, 0), -6.4, 6.4, -4, 4, 0, 1.1, MAT.crush, { skip: 'b' });
  for (const y of [-2.4, 0, 2.4]) K.container(K.at(-0.3 + y * 0.2, y, 1, y * 0.01), 10 + y, { len: 12 });
  K.solid(K.at(0, 0), -5.8, 5.4, -3.4, 3.4, 3.4, 3.9, MAT.scorch);
  const T = K.at(0.4, -0.2, 3.9, 0.06);
  K.hex(T, [[-3.6, -1.7, 0.5], [3.2, -1.7, 0.5], [3.2, 1.7, 0.5], [-3.6, 1.7, 0.5], [-3.8, -1.7, 1.7], [2, -1.7, 1.8], [2, 1.7, 1.8], [-3.8, 1.7, 1.7]], { _: MAT.olive, t: MAT.rust }, { mass: true });
  for (const k of [-1, 1]) { K.box(T, -3.9, 3.7, k * 1.75 - 0.35, k * 1.75 + 0.35, 0.05, 1.25, MAT.black); for (let i = 0; i < 5; i++) K.lathe({ ...T, o: K.P(T, -2.9 + i * 1.45, k * 2.12, 0.62), X: T.X, Y: T.Z, Z: T.Y }, [[0.5, -0.06], [0.5, 0.06]], 7, MAT.rust, { cap: MAT.iron, foot: MAT.iron }); }
  K.lathe(K.by(T, -0.5, 0, 1.75), [[1.75, 0], [1.5, 0.9], [0.9, 1.15]], 8, MAT.olive, { cap: MAT.deep, mass: true });
  K.bar(K.P(T, 0.8, 0, 2.3), K.P(T, 7.4, 0, 3.1), 0.17, MAT.iron, 6); K.bar(K.P(T, 6.6, 0, 3), K.P(T, 7.5, 0, 3.12), 0.3, MAT.rust, 6);
  K.skull(K.by(T, 0.6, 1.1, 2.4), 1.1, 1);
  // the rack of masks by the door
  K.door(-1.6, 3.98); K.bar([0.2, 4.4, 3], [5.6, 4.4, 3.1], 0.08, MAT.iron);
  for (let i = 0; i < 4; i++) K.skull(K.at(0.9 + i * 1.35, 4.5, 2 + (i % 2) * 0.12, 0), 0.75, i % 2);
  K.spikes([-6, 3.9, 3.6], [5.6, 3.9, 3.6], 7, [0, 1, 0.6], 1.7, 0.13, 20); K.spikes([-6, -3.9, 3.6], [5.6, -3.9, 3.6], 5, [0, -1, 0.6], 1.6, 0.13, 30);
  K.girder([-5.4, -2.6, 3.8], [-4.6, -2.4, 12.4], 0.9, MAT.iron, 7); K.hung([-4.2, -1.2, 11.6], 4.4, 1.2, 2.1, {}); K.bar([-4.7, -2.4, 11.8], [-4.1, -0.9, 11.7], 0.1, MAT.iron); K.rag([-4.6, -2.4, 12.2], [-1.6, -3, 11], 2, 40, MAT.rag);
  K.thorn([[-6.8, 3.4, 0], [-6.4, 3, 2.6], [-5.4, 2.4, 5], [-4.8, 0.6, 7.6]], 0.45, 0.12, 3, 50);
}

// The Chorus' Den: an organ. Forty lorries' exhausts stood in an arc behind the biggest face in the town.
const DEN_FIRES = [[-5.6, 6, 1.1, 0.9], [5.6, 6, 1.1, 0.9], [-2.75, 7.1, 3.1, 0.7], [2.75, 7.1, 3.1, 0.7], [0, -4.2, 20.6, 1.1, 1], [-3.6, -3.2, 17.6, 0.8, 1], [3.6, -3.2, 17.6, 0.8, 1]];
function den(K) {
  const R = K.R;
  K.lathe(K.at(0, -0.6), [[7.2, 0], [6.2, 0.8], [5.5, 3.4], [3.8, 4.7]], 12, (j, i) => [MAT.earth, i % 3 ? MAT.rust : MAT.blue, MAT.deep][j], { mass: true, cap: MAT.scorch });
  // the pipes, fanned like a hand held up behind it
  for (let i = 0; i < 15; i++) {
    const w = (i / 14 - 0.5) * 2.3, x = Math.sin(w) * 4.6, y = -0.8 - Math.cos(w) * 3.4, h = 18.4 - Math.abs(i - 7) * 1.15 + (R(i) - 0.5) * 1.4, q = 0.4 + (i % 3) * 0.1;
    K.lathe(K.tip(K.at(x, y, 2), 'Y', w * 0.34), [[q, 0], [q, h - 1.2], [q * 1.7, h]], 6, [i % 4 ? MAT.chrome : MAT.rust, MAT.iron], { cap: MAT.socket });
  }
  K.solid(K.at(0, -3.6), -2.8, 2.8, -1, 1, 3.6, 13.4, MAT.scorch, { skip: 'b', dark: 0.5 });
  for (const z of [6, 9]) { K.bar([-4.6, -2.6, z - 1], [0, -4.8, z], 0.2, MAT.iron); K.bar([0, -4.8, z], [4.6, -2.6, z - 1], 0.2, MAT.iron); }
  // the mouth is the door
  K.skull(K.at(0, 5.1, 3.8, 0), 5, 1, MAT.ember, { jaw: 0 }); K.solid(K.at(0, 4.6), -1.9, 1.9, -1.4, 1.2, 0, 3, MAT.crush, { skip: 'b' }); K.door(0, 5.82, 1.6, 2.4, { jamb: MAT.bone });
  for (const k of [-1, 1]) { K.bar([k * 2.4, 6.2, 0], [k * 2.75, 7.1, 2.3], 0.18, MAT.boneDk, 5, 0.12); K.bar([k * 3, 5.4, 0], [k * 3.7, 6, 5.4], 0.2, MAT.boneDk, 5, 0.06); K.lathe(K.at(k * 5, 4.4), [[0.7, 0], [0.85, 0.5], [0.7, 1]], 8, MAT.hideDk, { cap: MAT.hide }); K.lathe(K.at(k * 6.3, 3.4), [[0.5, 0], [0.62, 0.6], [0.5, 1.2]], 8, MAT.rust, { cap: MAT.hide }); }
  K.chain([-4.4, 2, 4.6], [4.4, 2, 4.6], 0.4); K.thorn([[-7, 1, 0], [-5.9, 1.2, 3], [-4.4, 0.6, 5.6], [-3.8, -1.6, 8]], 0.45, 0.1, 3, 60);
}

// The Roofwalk: a scaffold nobody would climb twice, with a crow's nest at the top of it.
const WALK_FIRES = [[2.6, 2.2, 9.5, 0.85], [0, 0, 18.6, 1, 1], [-6.2, 4, 1.05, 0.85]];
function roofwalk(K) {
  const R = K.R;
  K.container(K.at(-1.4, 0.9, 0, 0), 1, { len: 7 }); K.container(K.at(1.8, -1.6, 0, 0.05), 2, { len: 7 }); K.solid(K.at(0, 0), -4.6, 4.6, -2.6, 2.1, 0, 2.5, MAT.scorch, { skip: 'b', dark: 0.5 });
  K.door(-1.6, 2.13);
  for (const x of [-1, 1]) for (const y of [-1, 1]) K.girder([x * 5.4, y * 4, 0], [x * 2.6, y * 2.2, 16], 0.7, (x * y) > 0 ? MAT.iron : MAT.rust, 10, [y, x, 0]);
  for (const [i, z, w, d] of [[0, 4.6, 6, 4.4], [1, 8.6, 5, 4], [2, 12.8, 4.4, 3.4]]) {
    const B = K.at((R(i) - 0.5) * 1.4, (R(i + 3) - 0.5), z, (R(i + 6) - 0.5) * 0.24);
    K.solid(B, -w, w, -d, d, -0.18, 0.06, { _: MAT.wood, b: MAT.char, t: MAT.char }); K.deck(B, -w, w, -d, d, { rail: 2 });
    K.ladder(K.P(B, -w * 0.6 + i * 2, d + 0.5, -4.4), K.P(B, -w * 0.5 + i * 2, d - 0.1, 0.9), 0.7); K.rag(K.P(B, -w, d, 0), K.P(B, w, d, 0), 1.6, 20 + i * 9, i === 1 ? MAT.hide : MAT.rag, 5);
  }
  for (const [i, p] of [[0, [5.6, 3.4, 8.7]], [1, [-5.4, -3.2, 12.8]], [2, [5.2, -3.2, 12.9]], [3, [-5.6, 3.6, 8.7]]]) { K.bar([p[0] * 0.7, p[1] * 0.7, p[2]], [p[0] * 1.15, p[1] * 1.15, p[2] + 0.3], 0.1, MAT.iron); K.hung([p[0] * 1.12, p[1] * 1.12, p[2] + 0.3], 3.6 + i * 0.7, 1.2, 2, { pose: [1, 4, 7, 2][i] }); }
  // the nest, off a warship's mast, and the sail that shades it
  K.bar([0, 0, 12.8], [0, 0, 18], 0.24, MAT.iron, 6, 0.16); K.lathe(K.at(0, 0, 16.4), [[1.1, 0], [1.6, 0.2], [1.7, 1.4]], 8, (j, i) => (i % 3 ? MAT.rust : MAT.iron)); K.lathe(K.at(0, 0, 17.8), [[0.4, 0], [0.6, 0.4]], 8, MAT.rust, { cap: MAT.ember });
  K.face([[-3.8, -2.8, 15.6], [3.6, -3, 16.4], [4.2, 2.6, 15], [-3.6, 3, 14.6]], MAT.hide); for (const x of [-1, 1]) for (const y of [-1, 1]) K.bar([x * 3.7, y * 2.8, 12.8], [x * 3.8, y * 2.8, 15.6], 0.09, MAT.wood, 3);
  K.skull(K.at(0, 3.9, 9.6, 0), 2, 1); K.spikes([-4.4, 0, 12.9], [4.4, 0, 12.9], 5, [0, 1, 0.6], 2.4, 0.14, 40);
}

// The Whelping Room: a gas sphere held in a ribcage.
const WHELP_FIRES = [[-3.2, 5.6, 1.05, 0.8], [3.2, 5.6, 1.05, 0.8]];
function whelp(K) {
  const R = K.R, ball = Array.from({ length: 8 }, (_, j) => { const t = -PI / 2 + 0.35 + j / 7 * (PI - 0.6); return [Math.cos(t) * 4.5, Math.sin(t) * 4.5]; });
  K.lathe(K.at(0, -0.4), [[6.4, 0], [5.6, 0.8], [4.4, 1.7]], 12, MAT.crush, { mass: true });
  K.lathe(K.at(0, -0.4, 6.2), ball, 14, (j, i) => { const q = R(j * 14 + i); return q < 0.3 ? MAT.rust : q < 0.42 ? MAT.deep : j === 3 ? MAT.iron : MAT.cream; }, { mass: true, cap: MAT.iron });
  // the ribs, out of the hull of something that never lived
  for (let i = 0; i < 6; i++) for (const k of [-1, 1]) { const y = -4.6 + i * 1.7, g = 1 - Math.abs(i - 2.5) * 0.07, Q = [[k * 6.6, y, 0], [k * 6.9 * g, y - 0.2, 4.6], [k * 5.4 * g, y - 0.5, 9], [k * 2.4, y - 0.7, 11.8 * g], [k * 0.5, y - 0.8, 12.2 * g]]; for (let j = 0; j < 4; j++) K.bar(Q[j], Q[j + 1], 0.42 - j * 0.07, i % 2 ? MAT.bone : MAT.boneDk, 5, 0.34 - j * 0.07); }
  K.bar([0, -6, 11], [0, 4, 11.6], 0.5, MAT.boneDk, 6); for (let i = 0; i < 6; i++) K.spike([0, -5 + i * 1.7, 11.5], [0, -0.2, 1], 1.8, 0.34, MAT.bone);
  // in through a length of tube
  K.solid(K.at(0, 4.2), -1.7, 1.7, -2.4, 2.4, 0, 3, MAT.boxY, { skip: 'b' }); K.door(0, 6.62); K.skull(K.at(0, 6.4, 3.55, 0), 1.9, 1); K.ribs(K.at(0, 2.6), 4, 1.2, 4.4, 4.4, 0.16);
  K.ladder([5, 2.6, 1], [3.9, 2, 6.4], 0.7); K.chain([-5, 3.4, 8], [5, 3.4, 8], 1.6); for (const x of [-2.4, 0, 2.4]) K.hung([x, 3.4, 6.7 + Math.abs(x) * 0.2], 1.6, 0.7, 0.9, {});
}

// The Physic: a gunship that came down on the healers' tents and stayed for the roof.
const PHYSIC_FIRES = [[-5.6, 5, 1.05, 0.85], [5.4, 4.6, 1.05, 0.75]];
function physic(K) {
  // hide stretched over a frame, black with smoke
  for (const [x, w, z] of [[-3.4, 3.2, 4.4], [3.2, 3.4, 4]]) K.hex(K.at(x, 0.2), [[-w, -4, 0], [w, -4, 0], [w, 4.2, 0], [-w, 4.2, 0], [-0.4, -3.4, z], [0.4, -3.4, z], [0.4, 3.6, z], [-0.4, 3.6, z]], { _: MAT.hideDk, x: MAT.hide, X: MAT.hide, Y: MAT.hide }, { mass: true });
  K.solid(K.at(0, 0.6), -1.6, 1.6, -4, 4.2, 0, 3, MAT.boxG, { skip: 'b' }); K.door(0, 4.82);
  // the machine, canted across them
  const C = K.tip(K.at(0.2, -0.6, 5.2, 0.32), 'Y', 0.08);
  K.fuselage(C, 11, 1.55, 60, { n: 10, segs: 4, torn: 0, r1: 1.2, keep: 0.5, up: 0, band: MAT.olive });
  K.lathe({ o: K.P(C, -5.5, 0, 0), X: C.Y, Y: C.Z, Z: C.X.map((v) => -v) }, [[1.5, 0], [1.3, 1.1], [0.6, 2.1]], 10, (j, i) => (i % 2 ? MAT.glass : MAT.olive), { cap: MAT.iron });
  K.wing(K.by(C, 5.4, 0, 0.4), 4.4, 1.2, 0.8, 0.8, MAT.olive); K.wing(K.tip(K.by(C, 9.4, 0, 0.6), 'Y', -1.3), 2.6, 1.4, 0.8, 0.2, MAT.oxide);
  const hub = K.by(C, -0.6, 0, 1.9); K.lathe(hub, [[0.6, -0.5], [0.7, 0.3], [0.3, 0.7]], 8, MAT.iron, { cap: MAT.rust });
  for (let i = 0; i < 5; i++) { const w = i / 5 * TAU + 0.3, d = [Math.cos(w), Math.sin(w)], p = K.P(hub, 0, 0, 0.2), a = [p[0] + d[0] * 4.4, p[1] + d[1] * 4.4, p[2] - 0.5], b = [p[0] + d[0] * 7.4, p[1] + d[1] * 7.4, p[2] - 2.6 - K.R(i) * 1.8]; K.strip(p, a, 0.6, MAT.black, [0, 0, 1]); K.strip(a, b, 0.55, i % 2 ? MAT.iron : MAT.rust, [0, 0, 1]); if (i % 2) K.rag(a, b, 1.6, 70 + i, MAT.hide, 3); }
  // the rail of hooks at the front
  K.bar([-6.6, 5.4, 3.4], [6.6, 5.4, 3.6], 0.1, MAT.iron); for (const x of [-6.6, 6.6]) K.bar([x, 5.4, 0], [x, 5.4, 4.4], 0.14, MAT.wood);
  for (let i = 0; i < 8; i++) { const x = -5.8 + i * 1.65; if (Math.abs(x) < 1.4) continue; K.chain([x, 5.4, 3.5], [x, 5.4, 2.4 - (i % 3) * 0.4], 0, MAT.black, 0.4); K.bar([x, 5.4, 2.4 - (i % 3) * 0.4], [x + 0.3, 5.5, 2 - (i % 3) * 0.4], 0.06, MAT.chrome, 3, 0.02); }
  K.skull(K.at(0, 5, 3.45, 0), 1.7, 2); K.hung([-3.6, 1.6, 6.8], 3, 1.1, 1.9, {}); K.spikes([-4, -4.4, 3], [4, -4.4, 3], 5, [0, -1, 0.8], 2, 0.14, 80);
}

// The Kept: the school. Two school buses, one stood on its nose in the ground and one laid across it.
const KEPT_FIRES = [[-5.6, 4.6, 1.05, 0.8], [3.9, -0.2, 11.3, 0.8]];
function kept(K) {
  const y = MAT.ochre;
  K.solid(K.at(0, -0.4), -6.6, 6.6, -3.2, 3.4, 0, 1.2, MAT.crush, { skip: 'b' }); K.container(K.at(-2.6, 0.9, 1.1, 0), 3, { len: 8, skin: MAT.boxY }); K.container(K.at(-2.4, -1.7, 1.1, 0.04), 4, { len: 8 }); K.solid(K.at(-2.6, 0), -3.6, 3.6, -2, 2.6, 0, 3.2, MAT.boxY, { skip: 'b' });
  K.door(-2.8, 3.42);
  K.bus(K.tip(K.at(4.6, -0.2, 4.4, 0.2), 'Y', 1.22), 5, { paint: y, len: 12 });
  K.bus(K.tip(K.at(-1, -0.2, 3.7, 0.12), 'Y', -0.2), 6, { paint: y, len: 11, eyes: MAT.ember });
  K.lathe(K.at(4.6, 0), [[4, 0], [3, 0.8], [1.8, 1.2]], 9, MAT.earth);
  K.ribs(K.at(-6, 4.2, 0, -PI / 2), 6, 1.5, 3, 3.2, 0.13); K.skull(K.at(-2.8, 3.6, 4, 0), 2.2, 1);
  K.chain([4.2, 1, 10], [-5.6, 1, 6.4], 1.2); for (let i = 0; i < 5; i++) K.hung([3 - i * 1.7, 1, 9 - i * 0.75 - Math.sin(i / 4 * PI)], 1.6, 0.6, 0.8, {});
  K.spikes([-6, 1.2, 6.4], [3, 1.2, 7.4], 7, [0, 0.4, 1], 1.7, 0.14, 90); K.thorn([[6.8, 3.4, 0], [6, 2.4, 3], [5.4, 1.8, 6.4], [3.6, 1.6, 9.6]], 0.45, 0.1, 3, 95);
}

// The Fleshery: vats, pipes, and a gantry of hooks over the lot.
const FLESH_FIRES = [[-4.6, -1, 1, 1.1, 0, 0], [0, -1.6, 1, 1.1, 0, 0], [4.6, -1, 1, 1.1, 0, 0], [6.8, 4.6, 1.05, 0.8]];
function flesh(K) {
  const R = K.R;
  K.solid(K.at(0, 2.3), -6.4, 6.4, -1.6, 1.6, 0, 3.4, MAT.boxR, { skip: 'b' }); K.solid(K.at(0, 2.2, 0, 0.02), -6.9, 6.9, -2.1, 2.1, 3.4, 3.7, MAT.scorch); K.door(0.6, 3.92);
  for (const [i, x] of [-4.6, 0, 4.6].entries()) { const y = i === 1 ? -2.6 : -2; for (let k = 0; k < 4; k++) { const w = k / 4 * TAU + 0.8; K.bar([x + Math.cos(w) * 1.6, y + Math.sin(w) * 1.6, 0], [x + Math.cos(w) * 1.6, y + Math.sin(w) * 1.6, 2.4], 0.16, MAT.iron); }
    K.lathe(K.at(x, y, 1.6), [[1.2, 0], [2, 0.8], [2.1, 4.4 + i % 2], [1.9, 4.8 + i % 2]], 12, (j, q) => (R(i * 40 + j * 12 + q) < 0.35 ? MAT.rust : j === 2 ? MAT.iron : MAT.oxide), { mass: true, cap: i === 1 ? MAT.coal : MAT.ember, foot: MAT.coal });
    K.bar([x + 1, y - 1.4, 6], [x + 1, y - 1.6, 11 - i], 0.34, MAT.iron, 6); K.lathe(K.at(x + 1, y - 1.6, 11 - i), [[0.34, 0], [0.55, 0.5]], 6, MAT.rust, { cap: MAT.socket }); }
  K.bar([-4.6, -3, 6.6], [4.6, -3, 7], 0.3, MAT.rust, 6);
  // the gantry
  for (const x of [-7, 7]) { K.girder([x, -3.4, 0], [x, -0.6, 10], 0.8, MAT.iron, 7, [1, 0, 0]); K.girder([x, 5.4, 0], [x, 3.2, 10], 0.8, MAT.iron, 7, [1, 0, 0]); } K.girder([-7.4, 1.4, 10.4], [7.4, 1.4, 10.4], 1.1, MAT.rust, 11);
  for (let i = 0; i < 8; i++) { const x = -6.2 + i * 1.75, z = 6.4 - (i % 3) * 0.8; K.chain([x, 1.4, 10], [x, 1.4, z], 0, MAT.black, 0.55); K.bar([x, 1.4, z], [x + 0.1, 1.9, z - 0.6], 0.1, MAT.chrome, 4); K.bar([x + 0.1, 1.9, z - 0.6], [x + 0.1, 2.3, z - 0.1], 0.1, MAT.chrome, 3, 0.02); }
  for (const k of [-1, 1]) K.skull(K.at(k * 3.6, 4.2, 3.9, 0), 1.6, k > 0 ? 1 : 2); K.rag([-6.6, 4.4, 3.5], [-1, 4.4, 3.5], 1.4, 60, MAT.rag, 6); K.spikes([-6.8, 4.2, 3.7], [6.8, 4.2, 3.7], 8, [0, 0.8, 0.8], 1.5, 0.12, 70);
}

// The Milkhouse: three road tankers stood on their ends, collared in spikes.
const MILK_FIRES = [[-5.8, 4.6, 1.05, 0.8], [0, -1, 13.4, 0.9]];
function milk(K) {
  K.solid(K.at(0, 0), -6.8, 6.8, -3, 3.4, 0, 1, MAT.crush, { skip: 'b' }); K.solid(K.at(0, 1.4), -5.6, 5.6, -1.6, 2.2, 1, 3.4, MAT.boxB, { skip: 'b' }); K.solid(K.at(-1.8, 3), -1.2, 1.2, -0.6, 0.7, 0, 3, MAT.boxB, { skip: 'b' }); K.door(-1.8, 3.72);
  for (const [i, x, y, h, lean] of [[0, -4.6, -0.8, 9.4, 0.06], [1, 0, -1, 11.8, -0.03], [2, 4.6, -0.7, 8.6, -0.09]]) {
    const C = K.tip(K.at(x, y, 0.8), 'Y', lean);
    K.lathe(C, [[1.7, 0], [1.95, 0.5], [1.95, h - 0.7], [1.2, h]], 12, (j, q) => (K.R(i * 50 + j * 12 + q) < 0.3 ? MAT.rust : q % 5 === 0 ? MAT.deep : MAT.cream), { mass: true, cap: MAT.iron, pal: 'ty_sw_tank' });
    for (const z of [h * 0.36, h * 0.8]) { K.lathe(K.by(C, 0, 0, z), [[2.05, 0], [2.05, 0.4]], 12, MAT.iron); for (let k = 0; k < 9; k++) { const w = k / 9 * TAU + i; K.spike(K.P(C, Math.cos(w) * 2, Math.sin(w) * 2, z + 0.2), [Math.cos(w), Math.sin(w), 0.25], 1.3, 0.16); } }
  }
  K.lathe(K.at(0, -1, 12.4), [[0.5, 0], [0.7, 0.5]], 8, MAT.rust, { cap: MAT.ember });
  for (const x of [-2.4, 2.4]) { K.bar([x - 1.2, 0.4, 4.6], [x + 1.4, 0.4, 5.6], 0.24, MAT.iron, 6); K.bar([x, 0.4, 5], [x, 2.6, 3.2], 0.18, MAT.rust, 5); }
  K.ladder([2.2, 1.6, 3.4], [1.4, 1, 11.4], 0.7, MAT.iron); K.chain([-4.6, 1.2, 8.8], [0, 1, 10.6], 1.4); K.chain([0, 1, 10.6], [4.6, 1.2, 8], 1.4); K.hung([2.4, 1, 8.4], 2.6, 1.1, 1.8, {});
  K.skull(K.at(3, 3.7, 2.4, 0), 1.7, 1); K.rag([-5.4, 3.7, 3.4], [-3, 3.7, 3.4], 1.6, 80, MAT.hide, 3); K.rag([0, 3.7, 3.4], [5.4, 3.7, 3.4], 1.3, 85, MAT.hide, 4);
}

// The Long Fire: the town cooks on a locomotive. It ran in off the old line and was built round where it stopped.
const LONG_FIRES = [[-5.4, 0.5, 4.6, 1.5, 0, 0], [5.6, -0.4, 9.7, 1.1, 1], [-6.8, 5, 1.1, 1], [6.6, 5, 1.1, 1]];
function longfire(K) {
  K.solid(K.at(0, 0), -7.6, 7.6, -2.6, 2.6, 0, 2.6, MAT.crush, { skip: 'b' }); K.solid(K.at(0.4, 2.9), -2.4, 2.4, -0.8, 0.9, 0, 3.1, MAT.boxG, { skip: 'b' }); K.door(0.4, 3.82);
  const L = K.at(0.8, -0.2, 2.6);
  for (const k of [-1, 1]) for (let i = 0; i < 5; i++) { const big = i < 3; K.lathe({ ...L, o: K.P(L, -2.6 + i * 1.9, k * 1.35, big ? 1 : 0.6), X: L.X, Y: L.Z, Z: [0, k, 0] }, [[big ? 1 : 0.6, -0.12], [big ? 1 : 0.6, 0.12], [big ? 0.78 : 0.4, 0.14]], 10, [MAT.iron, MAT.rust], { cap: MAT.black }); }
  for (const k of [-1, 1]) K.box(L, -3, 2, k * 1.62 - 0.08, k * 1.62 + 0.08, 0.9, 1.2, MAT.chrome);
  K.solid(L, -5.8, 5.6, -1.1, 1.1, 0.7, 1.5, MAT.scorch, { skip: 'b' });
  const lie = { o: K.P(L, -3, 0, 2.9), X: L.Y, Y: L.Z, Z: L.X };
  K.lathe(lie, [[1.55, 0], [1.55, 7.6], [1.3, 8]], 12, (j, i) => (K.R(j * 12 + i) < 0.35 ? MAT.rust : MAT.black), { mass: true, cap: MAT.deep, foot: MAT.black, pal: 'ty_sw_scorch' });
  for (const t of [1.6, 4, 6.4]) K.lathe(K.by(lie, 0, 0, t), [[1.6, 0], [1.6, 0.24]], 12, MAT.rust);
  // the funnel, the domes, the face
  K.lathe(K.by(L, 4.8, -0.2, 4.2), [[0.6, 0], [0.5, 1.4], [1.05, 2.5], [0.8, 2.9]], 10, [MAT.black, MAT.iron, MAT.rust], { cap: MAT.ember }); K.lathe(K.by(L, 1.6, 0, 4.3), [[0.6, 0], [0.55, 0.7], [0.1, 1.1]], 8, MAT.chrome);
  K.skull({ ...L, o: K.P(L, 5.2, 0, 2.6), X: [0, 1, 0], Y: [1, 0, 0], Z: [0, 0, 1] }, 2.8, 2, MAT.ember);
  for (let i = -3; i <= 3; i++) K.spike(K.P(L, 5.4, i * 0.4, 0.8), [1, i * 0.12, -0.32], 2.6, 0.18, i % 2 ? MAT.iron : MAT.rust);
  // the cab and its firebox, both doors open
  K.solid(L, -6.6, -3, -1.6, 1.6, 0.8, 4.6, { _: MAT.deep, t: MAT.rust, b: MAT.black }); K.box(L, -7, -2.6, -1.9, 1.9, 4.6, 4.9, MAT.rust);
  for (const k of [-1, 1]) { K.quad(L, [[-6.2, k * 1.64, 3.2], [-4, k * 1.64, 3.2], [-4, k * 1.64, 1.2], [-6.2, k * 1.64, 1.2]], MAT.ember, { n: [0, k, 0] }); K.quad(L, [[-5.9, k * 1.66, 2.8], [-4.3, k * 1.66, 2.8], [-4.4, k * 1.66, 1.3], [-5.8, k * 1.66, 1.3]], MAT.slag, { n: [0, k, 0] }); for (const u of [-6.2, -5.1, -4]) K.bar(K.P(L, u, k * 1.7, 1.2), K.P(L, u, k * 1.7, 3.3), 0.09, MAT.black); }
  // spits and pans, and a row of hooks for them
  for (const x of [-4, 4.4]) { K.bar([x - 1.3, 4.8, 0], [x - 1.3, 4.8, 2.4], 0.1, MAT.iron); K.bar([x + 1.3, 4.8, 0], [x + 1.3, 4.8, 2.4], 0.1, MAT.iron); K.bar([x - 1.6, 4.8, 2.3], [x + 1.6, 4.8, 2.3], 0.08, MAT.iron); for (let i = -1; i < 2; i++) { K.strip([x + i * 0.7, 4.8, 2.3], [x + i * 0.7, 4.8, 1.5], 0.08, MAT.black, [0, 1, 0]); K.lathe(K.at(x + i * 0.7, 4.8, 0.9), [[0.24, 0], [0.34, 0.6]], 7, MAT.black, { cap: MAT.coal }); } }
  K.spikes([-6, 2.4, 2.7], [7, 2.4, 2.7], 7, [0, 1, 0.5], 1.5, 0.13, 60);
}

// The Foundry: the wheel off an open-cast digger on the roof, and a ladle that never quite stops pouring.
const FOUNDRY_FIRES = [[4.8, 4.6, 0.7, 1.3, 0, 0], [-5, -2, 13.2, 1.3, 1], [-6.4, 5, 1.05, 0.8]];
function foundry(K) {
  const R = K.R;
  K.solid(K.at(-0.6, -0.4), -6.6, 6, -3.6, 3.4, 0, 5.4, MAT.hull, { skip: 'b' }); K.solid(K.at(-0.4, -0.4, 5.4, 0.03), -6.8, 6.4, -3.9, 3.7, 0, 0.5, MAT.scorch); K.door(-2.8, 3.02);
  for (let i = 0; i < 6; i++) K.box(K.at(-6.4 + i * 2.4, 3.1, 0), -0.12, 0.12, 0, 0.3, 0, 5.4, MAT.iron);
  // the wheel
  const H = { o: [1.4, -0.4, 10.4], X: [0.98, 0, 0.17], Y: [-0.17, 0, 0.98], Z: [0, 1, 0] }, r = 5;
  K.lathe(K.by(H, 0, 0, -0.5), [[r - 0.6, 0], [r, 0], [r, 1], [r - 0.6, 1]], 18, (j, i) => (R(j * 18 + i) < 0.4 ? MAT.ochre : MAT.rust), { mass: true, pal: 'ty_sw_scorch' });
  for (let i = 0; i < 9; i++) {
    const w = i / 9 * TAU, B = K.tip(K.by(H, Math.cos(w) * r, Math.sin(w) * r, 0), 'Z', w);
    K.strip(H.o, K.P(H, Math.cos(w) * (r - 0.4), Math.sin(w) * (r - 0.4), 0.4), 0.5, i % 2 ? MAT.iron : MAT.ochre, [0, 1, 0]);
    K.hex(B, [[0, -0.8, -0.8], [1.5, -0.5, -0.7], [1.5, 0.9, -0.7], [0, 0.8, -0.8], [0, -0.8, 0.8], [1.5, -0.5, 0.7], [1.5, 0.9, 0.7], [0, 0.8, 0.8]], { _: MAT.rust, Y: MAT.socket }); for (const z of [-0.5, 0, 0.5]) K.spike(K.P(B, 1.5, 0.7, z), K.P({ ...B, o: [0, 0, 0] }, 0.6, 1, 0), 0.8, 0.12, MAT.chrome);
  }
  K.lathe(K.by(H, 0, 0, -1.1), [[1, 0], [1, 2.2]], 10, MAT.iron, { cap: MAT.rust, foot: MAT.rust }); for (const y of [-1.4, 1]) { K.girder([-3.4, y, 5.8], [1.4, y, 10.4], 0.9, MAT.iron, 5, [0, 1, 0]); K.girder([5, y, 5.8], [1.4, y, 10.4], 0.9, MAT.iron, 5, [0, 1, 0]); }
  // the ladle, the pour, the mould
  K.bar([3, 3, 7], [5.2, 4.8, 7.2], 0.16, MAT.iron); for (const k of [-1, 1]) K.chain([5, 4.7 + k * 0.3, 7.1], [4.8 + k * 0.6, 4.6, 5.2], 0, MAT.black); const Ld = K.tip(K.at(4.8, 4.6, 3.8), 'Y', 0.5); K.lathe(Ld, [[0.7, 0], [1.05, 1.7]], 10, MAT.black, { cap: MAT.slag, foot: MAT.iron });
  K.lathe(K.at(5.9, 4.6, 0.5), [[0.2, 0], [0.12, 4.2]], 5, MAT.slag); K.solid(K.at(5.6, 4.6), -1.5, 1.5, -1.1, 1.1, 0, 0.5, { _: MAT.iron, t: MAT.ember, b: MAT.black });
  // the stack
  K.lathe(K.at(-5, -2, 5.6), [[1.1, 0], [0.9, 6.4], [1.2, 7]], 10, (j, i) => (i % 4 ? MAT.brick : MAT.char), { mass: true, cap: MAT.ember }); K.skull(K.at(-2.8, 3.4, 3.7, 0), 2, 1); K.spikes([-6.6, 3.4, 5.8], [5.8, 3.4, 5.8], 7, [0, 0.8, 0.8], 1.8, 0.14, 90);
}

// The Kiln: a jet engine stood on its end over the fire, blowing it out of the top.
const KILN_FIRES = [[0, -0.6, 13, 2.2, 1], [-5.4, 4.8, 1.05, 0.9], [0.1, -0.6, 12.8, 1.4, 0, 0]];
function kiln(K) {
  const R = K.R;
  K.lathe(K.at(0, -0.6), [[5.6, 0], [5.4, 1.6], [4.4, 3.4], [2.6, 4.4]], 12, (j, i) => (R(j * 12 + i) < 0.25 ? MAT.char : MAT.brick), { mass: true, cap: MAT.coal });
  K.engine(K.at(0, -0.6, 3.8), 2.7, 8.6, { lit: 1 });
  for (let i = 0; i < 5; i++) K.lathe(K.at(0, -0.6, 4.6 + i * 1.5), [[2.9, 0], [2.9, 0.26]], 12, i % 2 ? MAT.iron : MAT.rust);
  for (let i = 0; i < 7; i++) { const w = i / 7 * TAU + 0.4; K.bar([Math.cos(w) * 6, Math.sin(w) * 5.4 - 0.6, 0], [Math.cos(w) * 2.9, Math.sin(w) * 2.9 - 0.6, 9.4], 0.2, i % 2 ? MAT.iron : MAT.rust); K.spike([Math.cos(w) * 2.9, Math.sin(w) * 2.9 - 0.6, 11.4], [Math.cos(w), Math.sin(w), 0.7], 2.4, 0.2); }
  K.solid(K.at(0, 4.2), -1.8, 1.8, -1.6, 1.6, 0, 3, MAT.boxR, { skip: 'b' }); K.door(0, 5.82); K.skull(K.at(0, 5.4, 3.6, 0), 2, 2, MAT.ember);
  for (let i = 0; i < 5; i++) { const w = 0.7 + i * 0.5; K.quad(K.at(Math.cos(w - 2.8) * 5.2, Math.sin(w - 2.8) * 5 - 0.6, 0.6, w - 2.8 + PI / 2), [[-0.5, -0.1, 1.2], [0.5, -0.1, 1.2], [0.5, 0, 0], [-0.5, 0, 0]], MAT.coal); }
  // a second engine lying where it fell, and the pots in rows
  K.engine(K.tip(K.at(5.4, 3.6, 1.2, 0.4), 'Y', -PI / 2 + 0.1), 1.15, 3, {}); for (let i = 0; i < 6; i++) K.lathe(K.at(-6.8 + (i % 3) * 1.1, 1.4 - Math.floor(i / 3) * 1.2), [[0.26, 0], [0.42, 0.4], [0.24, 0.9]], 7, i % 2 ? MAT.brick : MAT.deep, { cap: MAT.socket });
  K.chain([-2.6, 1.6, 10.4], [-6.4, 4.4, 2.6], 0.6); K.hung([4.4, 1.6, 8.6], 2.8, 1.2, 1.9, {}); K.bar([2.4, 0.6, 8.4], [4.6, 1.7, 8.7], 0.13, MAT.iron);
}

// The Sweetwater: a rail tanker up on a derrick's legs, with the town's wind wheel over it.
const WATER_FIRES = [[-5.6, 4.4, 1.05, 0.85], [5.4, -3.6, 1.05, 0.7]];
function water(K) {
  const R = K.R;
  for (const x of [-1, 1]) for (const y of [-1, 1]) K.girder([x * 5.4, y * 3.8, 0], [x * 3.4, y * 1.3, 8.2], 0.8, x > 0 ? MAT.iron : MAT.rust, 7, [y, x, 0]);
  for (const y of [-1, 1]) { K.strip([-4.8, y * 3, 2.6], [4, y * 2, 6.2], 0.28, MAT.rust, [0, 1, 0]); K.strip([4.8, y * 3, 2.6], [-4, y * 2, 6.2], 0.28, MAT.iron, [0, 1, 0]); }
  K.solid(K.at(0, 0.6), -2.8, 2.8, -2.4, 2.4, 0, 3, MAT.boxB, { skip: 'b' }); K.solid(K.at(0, 0.5, 3), -3.1, 3.1, -2.7, 2.7, 0, 0.3, MAT.scorch); K.door(0, 3.02);
  K.solid(K.at(0, 0, 7.9), -4.6, 4.6, -1.9, 1.9, 0, 0.4, MAT.scorch); K.tanker(K.at(0, 0, 8.2), 11.4, 1.8, 7, { skin: MAT.blue });
  K.lathe(K.at(0.6, 0, 11.7), [[0.7, 0], [0.7, 0.7], [0.3, 0.9]], 8, MAT.iron, { cap: MAT.rust }); K.bar([0, 0.3, 3], [0, 0.3, 8.4], 0.3, MAT.iron, 6);
  for (const k of [-1, 1]) for (let i = 0; i < 6; i++) { const w = i / 6 * TAU; K.spike([k * 5.7, Math.cos(w) * 1.3, 10 + Math.sin(w) * 1.3], [k, Math.cos(w) * 0.6, Math.sin(w) * 0.6], 1.8, 0.18); }
  // the wheel, bladed with car doors
  const H = { o: [-2.8, 1.2, 14.8], X: [1, 0, 0], Y: [0, 0, 1], Z: [0, 1, 0] }; K.girder([-2.8, 0, 11.6], [-2.8, 0.6, 14.8], 0.8, MAT.iron, 3); K.lathe(K.by(H, 0, 0, -0.5), [[0.4, 0], [0.4, 0.9]], 7, MAT.rust, { cap: MAT.iron });
  for (let i = 0; i < 9; i++) { if (i === 4) continue; const w = i / 9 * TAU, v = w + 0.42; K.quad(H, [[Math.cos(w) * 0.8, Math.sin(w) * 0.8, 0], [Math.cos(w) * 3, Math.sin(w) * 3, 0.1], [Math.cos(v) * 3, Math.sin(v) * 3, 0.5], [Math.cos(v) * 0.8, Math.sin(v) * 0.8, 0.2]], PAINTS[Math.floor(R(i) * 7)]); }
  K.skull(K.at(0, 3.3, 3.65, 0), 2, 1); K.ladder([3.6, 2.6, 0], [3, 1.9, 8.2], 0.7, MAT.iron); K.hung([4.6, 1.8, 7.9], 4, 1.2, 2, { pose: 2, turn: 0 }); K.hung([-4.6, 1.9, 7.9], 3, 1.1, 1.9, {}); K.thorn([[-6.6, -3, 0], [-5.4, -2.8, 3], [-4.2, -1.8, 6.4], [-3, -1.9, 9.6]], 0.45, 0.1, 3, 70);
}

// The Houndyard: runs of mesh between stacks of cars, under the skull of the biggest dog there ever was.
const HOUND_FIRES = [[-3.4, 4.8, 1.05, 0.9], [3.4, 4.8, 1.05, 0.9]];
function hound(K) {
  const R = K.R;
  for (const [i, x, y, n] of [[0, -6.4, 1.4, 6], [1, 6.4, 1.4, 5], [2, -6.2, -4.4, 4], [3, 6.2, -4.4, 7], [4, 0, -5, 5]]) { const z = K.slabs(x, y, i % 2 ? 0.2 : 1.4, n, i * 20); if (i !== 4) K.car(K.at(x, y, z, i), 90 + i); else K.spikes([x - 1.6, y, z], [x + 1.6, y, z], 4, [0, 0, 1], 2, 0.14, 95); }
  K.solid(K.at(0, 0.6), -2.8, 2.8, -2.2, 2.4, 0, 3, MAT.boxG, { skip: 'b' }); K.solid(K.at(0, 0.6, 3), -3.2, 3.2, -2.6, 2.8, 0, 0.3, MAT.scorch); K.door(0, 3.02);
  // the runs
  const mesh = (p, q, h) => { const n = 6; for (let i = 0; i <= n; i++) { const a = [p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n, 0]; K.strip(a, [a[0], a[1], h], 0.09, MAT.iron, [q[1] - p[1], p[0] - q[0], 0]); } for (const z of [0.1, h * 0.5, h]) K.strip([p[0], p[1], z], [q[0], q[1], z], 0.12, MAT.rust); K.spikes([p[0], p[1], h], [q[0], q[1], h], 4, [0, 0, 1], 0.9, 0.08, p[0] * 3); };
  mesh([-5, 1.4, 0], [-2.8, 1.4, 0], 2.6); mesh([5, 1.4, 0], [2.8, 1.4, 0], 2.6); mesh([-5.6, -0.4, 0], [-5.6, -3.4, 0], 2.8); mesh([5.6, -0.4, 0], [5.6, -3.4, 0], 2.8); mesh([-4, -4.6, 0], [-1.6, -4.8, 0], 2.8); mesh([4, -4.6, 0], [1.6, -4.8, 0], 2.8); mesh([-2.9, -1.8, 0], [-5.4, -2.6, 0], 2.4); mesh([2.9, -1.8, 0], [5.4, -2.6, 0], 2.4);
  // the head, on a post of its own so it has a place in the shape: 3.8 m across the cheeks and its muzzle out over the door
  const D = K.at(0, 0.9, 5.4); K.hex(D, [[-0.9, -1.5, -1], [0.9, -1.5, -1], [0.9, 0.3, -1], [-0.9, 0.3, -1], [-0.7, -1.2, 2], [0.7, -1.2, 2], [0.7, 0.2, 2], [-0.7, 0.2, 2]], MAT.black, { mass: true });
  K.skull(D, 3.8, 3, MAT.ember, { form: 'dog' });
  K.chain([-6, 1.4, 6.4], [-1.4, 1, 6.4], 1); K.chain([6, 1.4, 5.6], [1.4, 1, 6.4], 1);
}

// Rindle's: a double-decker with its side cut off, and everything Rindle has hung in the hole.
const MERC_FIRES = [[-6.4, 4.2, 1.05, 0.85], [6.4, 4.2, 1.05, 0.7]];
function merc(K) {
  const R = K.R;
  K.solid(K.at(0, -0.6), -6, 6, -1.7, 1.5, 0.5, 5.4, { _: MAT.oxide, Y: MAT.socket, t: MAT.deep, b: MAT.black }); for (const x of [-4, 3.8]) K.lathe({ o: [x, 0.9, 0.7], X: [1, 0, 0], Y: [0, 0, 1], Z: [0, 1, 0] }, [[0.7, -0.2], [0.7, 0.2]], 9, MAT.rubber, { cap: MAT.iron });
  for (const z of [0.5, 2.9, 5.2]) K.box(K.at(0, 0.9, z), -6.1, 6.1, 0, 0.9, 0, 0.18, z === 2.9 ? MAT.wood : MAT.rust); for (let i = 0; i <= 5; i++) K.box(K.at(-6 + i * 2.4, 0.95), -0.1, 0.1, 0, 0.16, 0.5, 5.3, MAT.oxide);
  // what's for sale
  for (let i = 0; i < 15; i++) { const x = -5.4 + (i % 8) * 1.5, z = i < 8 ? 4.9 : 2.6, k = R(i + 10), L = 0.5 + R(i + 30) * 0.9; if (i > 8 && Math.abs(x) < 1.4) continue; K.strip([x, 1.5, z + 0.3], [x, 1.5, z - 0.3], 0.06, MAT.black, [0, 1, 0]); if (k < 0.25) K.skull(K.at(x, 1.4, z - 0.7), 0.6, R(i) < 0.4 ? 1 : 0); else if (k < 0.5) K.lathe(K.at(x, 1.5, z - 0.3 - L), [[0.2, 0], [0.34, L * 0.5], [0.12, L]], 6, k < 0.4 ? MAT.chrome : MAT.rust); else if (k < 0.75) K.tyre({ o: [x, 1.5, z - 0.9], X: [1, 0, 0], Y: [0, 0, 1], Z: [0, 1, 0] }, 0.5, 0.2); else K.box(K.at(x, 1.5, z - 0.3 - L, R(i) * 2), -0.22, 0.22, -0.1, 0.1, 0, L, PAINTS[Math.floor(R(i + 50) * 7)]); }
  K.solid(K.at(0, 1.6), -1.4, 1.4, -0.8, 1, 0, 2.8, MAT.boxR, { skip: 'b' }); K.door(0, 2.62);
  // the awning: bonnets on chains
  for (let i = 0; i < 5; i++) { const x = -5 + i * 2.5; if (i === 2) continue; K.quad(K.at(x, 0), [[-1.1, 1.4, 5.3], [1.1, 1.4, 5.3], [1, 4, 4.3 - R(i + 60) * 0.5], [-1, 4, 4.2]], PAINTS[Math.floor(R(i + 70) * 7)]); K.chain([x, 3.9, 4.3], [x, 0.9, 7.2], 0, MAT.black); }
  // the top deck's rail, the driver's face, the load on the roof
  K.quad(K.at(0, 0), [[6.04, -2, 2.6], [6.04, 0.6, 2.6], [6.04, 0.7, 1.4], [6.04, -2.1, 1.4]], MAT.socket, { n: [1, 0, 0] }); K.slabs(-3, -0.8, 0.1, 3, 80, 5.4); K.car(K.tip(K.at(2.8, -0.6, 6.4, 0.5), 'Y', -0.5), 85); K.girder([0, -0.8, 5.4], [0.6, -0.4, 12.6], 0.8, MAT.iron, 6); K.bar([0.6, -0.4, 12], [4.6, 1.8, 11.4], 0.14, MAT.iron); K.hung([4.4, 1.7, 11.4], 4.2, 1.2, 2, { pose: 1 }); K.bar([0.5, -0.4, 11.4], [-3.6, 2, 11], 0.14, MAT.iron); K.hung([-3.4, 1.9, 11], 3, 1.1, 1.9, {});
  K.skull(K.at(0, 1.7, 6.2, 0), 2.6, 1); K.spikes([-6, 0.8, 5.5], [6, 0.8, 5.5], 7, [0, 0.8, 0.8], 1.5, 0.12, 90); K.tyres(-7.4, 1.6, 6, 5); K.tyres(7.4, 1.4, 5, 9);
}

// The Bathhouse: a ship upside down, two hundred miles from any water, with steam coming off her keel.
const BATH_FIRES = [[-3, 5.4, 1.05, 0.85], [3, 5.4, 1.05, 0.85]];
function bath(K) {
  const R = K.R, N = 9, B = [0.25, 1.9, 3, 3.5, 3.6, 3.6, 3.5, 3.1, 2.4], D = [4.4, 5.6, 6.3, 6.6, 6.7, 6.7, 6.6, 6.3, 5.6];
  K.solid(K.at(0, 0), -5.6, 7, -2.6, 2.6, 0, 4.9, MAT.scorch, { skip: 'b', dark: 0.5 }); K.solid(K.at(1, 0), -5.4, 6, -0.7, 0.7, 4.9, 6.5, MAT.scorch, { skip: 'b', dark: 0.5 });
  const st = (i, w) => { const x = -8 + i * 2, b = B[i], d = D[i], t = w * PI; return [x, Math.cos(t) * b * (1 + 0.12 * Math.sin(t)), Math.sin(t) ** 0.7 * d]; };
  for (let i = 0; i + 1 < N; i++) for (let j = 0; j < 10; j++) { const a = j / 10, b = (j + 1) / 10, q = R(i * 10 + j); K.face([st(i, b), st(i + 1, b), st(i + 1, a), st(i, a)], q < 0.05 ? MAT.socket : j === 4 || j === 5 ? MAT.oxide : q < 0.4 ? MAT.rust : j < 2 || j > 7 ? MAT.blue : MAT.deep, { from: [st(i, 0)[0] + 1, 0, 1.5] }); }
  K.face(Array.from({ length: 11 }, (_, j) => st(N - 1, j / 10)), MAT.rust, { n: [1, 0, 0] });
  // the keel, the screw and the rudder
  K.box(K.at(0, 0), -6, 8, -0.16, 0.16, 5.4, 7.6, MAT.iron); const S = { o: [8.4, 0, 4.4], X: [0, 1, 0], Y: [0, 0, 1], Z: [1, 0, 0] }; K.lathe(S, [[0.5, -0.8], [0.45, 0.2], [0.1, 0.7]], 7, MAT.chrome);
  for (let i = 0; i < 4; i++) { const w = i / 4 * TAU + 0.4, p = (r, a, z) => [Math.cos(w + a) * r, Math.sin(w + a) * r, z]; K.quad(S, [p(0.4, -0.3, -0.2), p(1.8, -0.36, -0.3), p(2.1, 0.1, 0), p(1.6, 0.45, 0.3), p(0.4, 0.3, 0.2)], MAT.ochre); } K.face([[7.4, 0, 6.4], [9.2, 0, 6.8], [9.3, 0, 9.2], [7.8, 0, 9.4]], MAT.deep);
  // the way in, cut through her side, and the stacks through her bottom
  K.solid(K.at(0, 3.2), -1.7, 1.7, -1.4, 1.4, 0, 3, MAT.boxB, { skip: 'b' }); K.door(0, 4.62); K.skull(K.at(0, 4.2, 3.5, 0), 1.8, 0); for (const [i, x] of [-3.6, 0.6, 4.4].entries()) K.lathe(K.at(x, 0.9 - i * 0.7, 5.6), [[0.6, 0], [0.5, 4.4 + i], [0.85, 5 + i]], 8, (j, q) => (q % 3 ? MAT.rust : MAT.iron), { cap: MAT.socket, mass: true });
  K.spikes([-6.6, 1.8, 5], [7, 2, 5.6], 8, [0, 0.9, 0.7], 1.7, 0.14, 90); for (const x of [-5.4, 5.4]) { K.bar([x, 3.4, 0], [x * 0.94, 2.9, 4.4], 0.26, MAT.wood); K.bar([x, -3.6, 0], [x * 0.94, -2.9, 4.4], 0.26, MAT.wood); } K.chain([-7.6, 0, 5], [-8.6, 2.4, 0.3], 0.3); K.hung([-6.6, 1.6, 6.4], 3.2, 1.1, 1.9, {}); K.bar([-5.6, 0.6, 6], [-6.8, 1.7, 6.5], 0.12, MAT.iron);
}

// The Deadleg's office end, for wherever the depot is drawn as a building and not as its own open bay.
function depot(K) {
  K.solid(K.at(0, -5.4), -7.4, 7.4, -1.6, 1.4, 0, 3.6, MAT.crush, { skip: 'b' }); K.container(K.at(-4.2, -4.6, 3.6, 0.05), 1); K.container(K.at(3, -5, 3.6, -0.06), 2); K.door(-4, -3.96);
  for (const x of [-7.4, 7.4]) { K.girder([x, -4, 0], [x, -3.4, 9], 0.9, MAT.iron, 7, [1, 0, 0]); K.girder([x, -3.4, 9], [x * 0.9, 5.6, 7.4 - (x > 0 ? 2.6 : 0)], 0.9, MAT.rust, 7); }
  K.face([[-7.4, -4, 9.2], [7.4, -4, 9.2], [6.6, 5.4, 5], [-6.6, 5.4, 7.6]], MAT.rust); K.cab(K.tip(K.at(-3, 1.6, 4.4, PI / 2), 'Y', 0.9), 4, { lite: 1 });
}

// The Cages: a crane's mast, and seven of them hung off it at different heights over the lock-up. Six are
// taken. The lowest is empty.
const CAGE_FIRES = [[-4.4, 4.6, 1.05, 0.9], [4.4, 4.6, 1.05, 0.9], [-0.6, -2, 20.4, 1, 1]];
function cages(K) {
  K.solid(K.at(0, 0), -6, 6, -3.2, 3, 0, 0.9, MAT.crush, { skip: 'b' }); for (const y of [-1.4, 1.4]) K.container(K.at(0, y, 0.7, y * 0.02), 10 + y, { len: 11, skin: MAT.boxG }); K.solid(K.at(0, 2.2), -1.6, 1.6, -1, 1, 0, 3.2, MAT.boxG, { skip: 'b' }); K.door(0, 3.22);
  for (const [x, y] of [[-1.6, -3], [0.4, -3], [-1.6, -1], [0.4, -1]]) K.bar([x, y, 3.2], [x * 0.7 - 0.2, y + 0.2, 19.6], 0.17, MAT.iron); for (let i = 0; i < 9; i++) { const z = 3.4 + i * 1.8, k = i % 2 ? 1 : -1; K.strip([-0.6 - k, -1, z], [-0.6 + k, -1, z + 1.8], 0.2, MAT.rust, [0, 1, 0]); K.strip([-0.6 + k, -3, z], [-0.6 - k, -3, z + 1.8], 0.2, MAT.iron, [0, 1, 0]); K.strip([0.35, -3, z], [0.35, -1, z + 1.8], 0.2, MAT.rust, [1, 0, 0]); K.strip([-1.5, -1, z], [-1.5, -3, z + 1.8], 0.2, MAT.iron, [1, 0, 0]); }
  K.solid(K.at(-0.6, -2), -0.5, 0.5, -0.5, 0.5, 3.2, 19, MAT.scorch, { skip: 'b', dark: 0.5 }); K.lathe(K.at(-0.6, -2, 19.6), [[0.5, 0], [0.8, 0.5]], 8, MAT.rust, { cap: MAT.ember });
  const arms = [[0.5, 7.6, 17.4, 6, 1.5, 1], [2.3, 6.6, 16.2, 8.6, 1.3, 1], [4, 6, 18, 7.4, 1.4, 1], [5.5, 6.4, 14.4, 5.2, 1.3, 1], [1.4, 4.4, 12.4, 5, 1.2, 1], [-0.4, 5, 13.4, 3.6, 1.2, 1], [2.9, 3.8, 10.4, 3.4, 1.1, 0]];
  for (const [i, [w, r, z, d, s, b]] of arms.entries()) { const p = [-0.6 + Math.cos(w) * r, -2 + Math.sin(w) * r, z]; K.girder([-0.6, -2, z - 0.4], p, 0.6, i % 2 ? MAT.rust : MAT.iron, 5); K.hung(p, d, s, 2.2, { bones: b, pose: [7, 1, 6, 2, 3, 5, 0][i], turn: [0, 5, 1, 0, 0, 0, 0][i] }); }
  K.skull(K.at(0, 3.3, 3.8, 0), 2.4, 1); K.spikes([-5.6, 2.7, 3.4], [5.6, 2.7, 3.4], 7, [0, 0.7, 0.8], 1.7, 0.13, 60); K.chain([-5.4, 2.8, 2.8], [-1.8, 3.2, 2.8], 0.6); K.chain([5.4, 2.8, 2.8], [1.8, 3.2, 2.8], 0.6);
}

// ── THE SHANTIES ─────────────────────────────────────────────────────────────────────────────────────────────
// Eight ways of living in a wreck, off the seed. Two of them to a tile, at an angle, and something between.
const SHACKS = [
  (K, x, y, r, s) => { K.container(K.at(x, y, 0, r), s); K.container(K.at(x + 0.4, y, 2.6, r + 0.24), s + 2, { open: 1 }); if (K.R(s + 5) < 0.6) K.container(K.at(x - 0.3, y + 0.2, 5.2, r - 0.4), s + 4, { len: 4.6 }); return 7.8; },
  (K, x, y, r, s) => { K.bus(K.tip(K.at(x, y, 5, r), 'Y', -1.44), s, { len: 10.4 }); K.lathe(K.at(x, y), [[2.8, 0], [2, 0.9]], 8, MAT.earth); K.strip([x, y, 6], [x + 3, y + 2.4, 0], 0.3, MAT.wood); return 10; },
  (K, x, y, r, s) => { const z = K.slabs(x, y, r, 7 + Math.floor(K.R(s + 7) * 4), s); K.car(K.at(x, y, z, r + 0.8), s + 9); return z + 1.4; },
  (K, x, y, r, s) => { K.tanker(K.at(x, y, 0, r), 7.6, 1.6, s); K.slab(K.at(x, y, 3.1, r + 1.2), s); K.lathe(K.at(x + 0.6, y, 3), [[0.3, 0], [0.3, 3], [0.6, 3.2]], 6, MAT.rust, { cap: MAT.socket }); return 6; },
  (K, x, y, r, s) => { const F = K.tip(K.at(x, y, 0, r), 'Y', -0.5); K.fuselage(F, 8.4, 1.9, s, { n: 10, segs: 3, up: 1.4 }); K.slabs(x - Math.cos(r) * 3, y - Math.sin(r) * 3, r + 1.5, 2, s + 30); return 6; },
  (K, x, y, r, s) => { const A = K.at(x, y, 0, r); K.solid(A, -3.4, 3.4, -1.3, 1.3, 0.8, 1.2, MAT.scorch); for (const u of [-2.4, 2.4]) for (const v of [-1.3, 1.3]) K.lathe({ o: K.P(A, u, v, 0.6), X: A.X, Y: A.Z, Z: A.Y }, [[0.6, -0.15], [0.6, 0.15]], 8, MAT.rubber, { cap: MAT.iron, foot: MAT.iron }); K.hex(A, [[-3.4, -1.9, 1.2], [2.2, -1.9, 1.2], [2.2, 1.9, 1.2], [-3.4, 1.9, 1.2], [-3, -0.2, 4.6], [1.8, -0.2, 4.2], [1.8, 0.2, 4.2], [-3, 0.2, 4.6]], { _: MAT.hide, X: MAT.socket, y: MAT.hideDk }, { mass: true }); K.cab(K.by(A, 4.6, 0, 0.2), s, { lite: 1 }); return 4.6; },
  (K, x, y, r, s) => { const A = K.at(x, y, 0, r); K.container(A, s, { len: 4.6 }); for (const u of [-1, 1]) for (const v of [-1, 1]) K.bar(K.P(A, u * 2.6, v * 1.7, 0), K.P(A, u * 1.8, v * 1.4, 9.4), 0.13, MAT.wood); for (const z of [5, 8]) { K.solid(K.by(A, 0, 0, z), -2.4, 2.4, -1.7, 1.7, 0, 0.14, { _: MAT.wood, b: MAT.char }); K.rag(K.P(A, -2.4, 1.7, z), K.P(A, 2.4, 1.7, z), 1.7, s + z, z > 6 ? MAT.rag : MAT.hide, 4); } K.hung(K.P(A, 2.9, 1.9, 8), 3.8, 1.1, 1.9, { bones: K.R(s) < 0.8 }); K.bar(K.P(A, 1.8, 1.4, 8), K.P(A, 3, 2, 8.1), 0.1, MAT.iron); return 9.4; },
  (K, x, y, r, s) => { const A = K.at(x, y, 0, r); for (let i = 0; i < 3; i++) K.lathe({ o: K.P(A, -2.6, i === 2 ? 0 : (i - 0.5) * 2.6, i === 2 ? 3.4 : 1.25), X: A.Y, Y: A.Z, Z: A.X }, [[1.25, 0], [1.25, 5.2]], 9, (j, q) => (K.R(s + i * 9 + q) < 0.4 ? MAT.rust : MAT.brick), { mass: true, cap: MAT.socket, foot: MAT.socket, pal: 'ty_sw_scorch' }); K.tyres(K.P(A, 3.8, 1.2, 0)[0], K.P(A, 3.8, 1.2, 0)[1], 6, s); return 4.7; },
];
const shantyFires = (R) => { const F = [[(R(401) - 0.5) * 5, 7.2, 1.05, 0.95]]; if (R(400) < 0.3) F.push([-1, -6.8, 1.05, 0.8]); if (R(403) < 0.24) F.push([4.6, 8.6, 9.4, 0.7, 0, 0]); return F; };
function shanty(K) {
  const R = K.R, a = Math.floor(R(1) * 8), b = (a + 1 + Math.floor(R(2) * 7)) % 8, turn = (k) => (R(k) - 0.5) * 1.1 + (R(k + 1) < 0.5 ? PI / 2 : 0);
  const za = SHACKS[a](K, -4.1 + (R(3) - 0.5), 1.4 + (R(4) - 0.5) * 2, turn(5), 10), zb = SHACKS[b](K, 4.2 + (R(7) - 0.5), -0.6 + (R(8) - 0.5) * 2.4, turn(9), 60);
  // the third wall of the yard, behind: cars in a pile, or a box with a box on it
  if (R(20) < 0.5) { const z = K.slabs(-1 + R(21) * 2, -5.8, R(22), 5 + Math.floor(R(23) * 6), 240); K.spikes([-2.4, -5.8, z], [2.4, -5.8, z], 3, [0, 0, 1], 2.2, 0.15, 245); } else { K.container(K.at(-0.6, -5.8, 0, (R(24) - 0.5) * 0.4), 250); K.container(K.at(0.6, -5.6, 2.6, (R(25) - 0.5) * 0.8), 252, { open: 1, len: 5 }); }
  if (R(11) < 0.6) { K.girder([-3, 0, Math.min(za, 6)], [3.4, 0.6, Math.min(zb, 6.4)], 0.7, MAT.iron, 5); K.rag([-2.6, 0.3, 5], [2.8, 0.6, 5.2], 1.8, 200, R(12) < 0.5 ? MAT.rag : MAT.hide, 5); } else K.chain([-3.4, 1, za - 1], [3.6, 1.4, zb - 1], 1.6);
  // what it hangs out over the lane: +y is the way to the nearest one
  const x0 = -5.6 + R(30), x1 = 4.4 + R(31), z0 = 7.6 + R(32) * 2.6, z1 = 8 + R(33) * 3; K.bar([x0, 6.4, 0], [x0 + 0.6, 10.4, z0], 0.17, MAT.wood, 4); K.bar([x1, 6.4, 0], [x1 - 0.4, 10.8, z1], 0.17, MAT.iron, 4);
  if (R(34) < 0.45) K.hung([x0 + 0.6, 10.3, z0], 3.4 + R(35) * 1.4, 1.3, 2.1, { bones: R(36) < 0.8 }); else K.skull(K.at(x0 + 0.6, 10.4, z0, 0), 1.5, 1);
  K.rag([x0 + 0.7, 10.4, z0 - 0.4], [x1 - 0.4, 10.8, z1 - 0.4], 2, 260, R(37) < 0.4 ? MAT.rag : R(37) < 0.7 ? MAT.hide : MAT.hideDk, 6);
  if (R(16) < 0.55) K.thorn([[7.8, -5, 0], [6.4, -3.4, 2.8], [5.4, -1, 5.4], [3.4, 1.4, 7.6]], 0.42, 0.09, 2, 210); K.tyres(0.4 + R(17), 4.6, 3 + Math.floor(R(18) * 4), 220);
  K.spikes([-6, R(19) * 3 - 1, za - 0.6], [-2, R(19) * 3 - 1, za - 0.6], 3, [0, 0.3, 1], 2.2, 0.14, 230);
}

// ── THE OPEN COUNTRY ─────────────────────────────────────────────────────────────────────────────────────────
// What stands beside the road and out on the red: `m.v` picks one, or the seed does.
const wreckFires = (R, m) => { const v = m.v == null ? Math.floor(R(1) * 5) : m.v; return v === 1 ? [[-3.4, 2, 1.05, 1.1], [3.4, 2, 1.05, 1.1]] : v === 3 ? [[0, 0, 7.6, 1.3]] : []; };
const COUNTRY = [
  // a ribcage the size of a hall, and the skull it came with
  (K) => { K.lathe(K.at(0, 0), [[5.4, 0], [3, 0.7]], 9, MAT.earth, { mass: true }); K.ribs(K.at(0.6, -5), 7, 1.6, 6.4, 7.4, 0.34); K.skull(K.at(0.4, 5.6, 1.7, 0.2), 3.4, 1); K.bar([0.6, -6, 6.4], [0.6, 5, 7.2], 0.3, MAT.boneDk, 5); K.thorn([[-4.4, 2, 0], [-3.6, 1.4, 3], [-2, 0.6, 5.6], [0.6, 0, 7.6]], 0.4, 0.1, 3, 20); K.solid(K.at(0.6, -0.6), -0.7, 0.7, -4, 4, 0.5, 1.1, MAT.scorch); },
  // two gibbets, and the road's warning between them
  (K) => { for (const k of [-1, 1]) { K.solid(K.at(k * 5, 0), -0.4, 0.4, -0.4, 0.4, 0, 9.2, MAT.scorch); K.girder([k * 5, 0, 8.4], [k * 1.6, 1, 9.6], 0.6, MAT.iron, 4); K.hung([k * 1.8, 1, 9.4], 5 - k, 1.4, 2.3, { pose: k > 0 ? 7 : 3, turn: 0 }); K.skull(K.at(k * 5, 0.3, 9.3), 1.4, 1); K.spikes([k * 5, 0.4, 3], [k * 5, 0.4, 7], 4, [k * 0.3, 1, 0.3], 1.6, 0.14, 30 + k); } K.slabs(0, -2, 0.3, 3, 40); },
  // a lorry gone in nose first, sand to the windscreen
  (K) => { K.cab(K.tip(K.at(-1, 1.4, 1.6, 0.5), 'Y', 0.6), 1); K.container(K.tip(K.at(-3.6, -1.4, 2, 0.5), 'Y', 0.42), 2, { len: 9, open: 1 }); K.lathe(K.at(0, 1.6), [[4.6, 0], [2.6, 1]], 9, MAT.earth); K.tyres(4.4, -2, 4, 3); K.ribs(K.at(5, 2, 0, 0.6), 4, 0.9, 2, 2.2, 0.1); K.skull(K.at(3.4, 3.6, 0.44, 0.7), 0.9, 1); },
  // a totem: engine blocks, skulls and a fire on top
  (K) => { const R = K.R; K.solid(K.at(0, 0), -2.2, 2.2, -2.2, 2.2, 0, 1.4, MAT.crush, { skip: 'b' }); K.solid(K.at(0, 0, 1.4, 0.4), -1.1, 1.1, -1.1, 1.1, 0, 5, MAT.scorch, { skip: 'b' }); for (let i = 0; i < 3; i++) K.skull(K.at(0, 1.1, 1.7 + i * 1.6, (R(i) - 0.5) * 0.4), 2 - i * 0.2, i === 2 ? 1 : 0); for (let i = 0; i < 8; i++) { const w = i / 8 * TAU; K.spike([Math.cos(w) * 1.2, Math.sin(w) * 1.2, 2 + (i % 4) * 1.2], [Math.cos(w), Math.sin(w), 0.5], 2.2, 0.16); } K.lathe(K.at(0, 0, 6.4), [[0.7, 0], [1.1, 0.6]], 8, MAT.rust, { cap: MAT.ember }); K.chain([1.4, 0, 5.4], [4.6, 1, 0.2], 0.4); K.chain([-1.4, 0, 5.4], [-4.4, -1, 0.2], 0.4); },
  // a wing, stood up, with cars leant on it
  (K) => { K.wing(K.tip(K.at(0, 0, 0, 0.4), 'Y', -PI / 2 + 0.16), 13, 5, 2.4, 0.7, { _: MAT.skin, t: MAT.skinDk }, 0.6, { mass: true }); K.engine(K.tip(K.at(3.6, 2, 1.1, 1), 'Y', -1.4), 1.2, 3.2, {}); K.car(K.tip(K.at(-3, 1.4, 1.2, 0.5), 'Y', -0.8), 4); K.slabs(-3.8, -2, 0.4, 2, 9); K.skull(K.at(0.6, 1.6, 6, 0.3), 2, 2); K.lathe(K.at(0, 0), [[3.6, 0], [2, 0.8]], 8, MAT.earth); },
];
const country = (K, m) => COUNTRY[m.v == null ? Math.floor(K.R(1) * 5) : m.v](K);

const oily = { col: [24, 20, 19], far: [66, 54, 48], n: 16, rise: 2.6, spread: 0.5, r0: 0.05, life: 14000, a: 0.62 };
const steam = { col: [150, 140, 130], far: [176, 160, 146], n: 10, rise: 1, spread: 0.2, r0: 0.03, life: 8000, a: 0.3, glow: null };

const DRAW = {
  thornwall: arm(wallFires, wall),
  sw_tower: arm(TOWER_FIRES, tower, (K) => K.smoke(0, 0, TOWER_H + 6, { a: 0.4 })),
  sw_gatetower: arm(gateFires, gateTower, (K) => K.smoke(0, 0, TOWER_H + 6, { a: 0.4 })),
  sw_plane: arm(PLANE_FIRES, airliner, (K) => { K.smoke(4.1, 0, 43.4, oily); }),
  sw_gate: arm([[4.8, 5, 1.05, 0.85], [-4.4, 5, 1.05, 0.8]], gatehouse),
  sw_den: arm(DEN_FIRES, den, (K) => { for (const x of [-4, -1.4, 2]) K.smoke(x, -3.6, 13, { a: 0.4, rise: 1.2 }, x); }),
  sw_roofwalk: arm(WALK_FIRES, roofwalk),
  sw_whelp: arm(WHELP_FIRES, whelp),
  sw_physic: arm(PHYSIC_FIRES, physic),
  sw_kept: arm(KEPT_FIRES, kept),
  sw_flesh: arm(FLESH_FIRES, flesh, (K) => { for (const [x, z] of [[-3.6, 11.5], [1, 10.5], [5.6, 9.5]]) K.smoke(x, -3.8, z, { a: 0.55 }, x); }),
  sw_milk: arm(MILK_FIRES, milk),
  sw_fire: arm(LONG_FIRES, longfire, (K) => K.smoke(5.6, -0.4, 9.8, oily)),
  sw_foundry: arm(FOUNDRY_FIRES, foundry, (K) => K.smoke(-5, -2, 13, oily)),
  sw_kiln: arm(KILN_FIRES, kiln, (K) => K.smoke(0, -0.6, 14, { a: 0.5, rise: 2 })),
  sw_water: arm(WATER_FIRES, water),
  sw_hound: arm(HOUND_FIRES, hound),
  sw_merc: arm(MERC_FIRES, merc),
  sw_bath: arm(BATH_FIRES, bath, (K) => { for (const [i, x] of [-3.6, 0.6, 4.4].entries()) K.smoke(x, 0.9 - i * 0.7, 10.8 + i, steam, i); }),
  sw_depot: arm([[5.4, 3, 1.05, 0.9]], depot),
  sw_cages: arm(CAGE_FIRES, cages),
  sw_shanty: arm(shantyFires, shanty),
  sw_wreck: arm(wreckFires, country),
};

// (the heads are written out because the arm-table gate reads them from the source)
export const THORNWARREN_ARMS = {
  thornwall(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.thornwall(...arguments); },
  sw_tower(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_tower(...arguments); },
  sw_gatetower(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_gatetower(...arguments); },
  sw_plane(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_plane(...arguments); },
  sw_gate(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_gate(...arguments); },
  sw_den(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_den(...arguments); },
  sw_roofwalk(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_roofwalk(...arguments); },
  sw_whelp(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_whelp(...arguments); },
  sw_physic(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_physic(...arguments); },
  sw_kept(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_kept(...arguments); },
  sw_flesh(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_flesh(...arguments); },
  sw_milk(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_milk(...arguments); },
  sw_fire(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_fire(...arguments); },
  sw_foundry(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_foundry(...arguments); },
  sw_kiln(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_kiln(...arguments); },
  sw_water(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_water(...arguments); },
  sw_hound(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_hound(...arguments); },
  sw_merc(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_merc(...arguments); },
  sw_bath(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_bath(...arguments); },
  sw_depot(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_depot(...arguments); },
  sw_cages(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_cages(...arguments); },
  sw_shanty(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_shanty(...arguments); },
  sw_wreck(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.sw_wreck(...arguments); },
};
