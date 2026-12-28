// Arena smoke: the GLASS 2 rink (client/game/js/panels/gl/arena.js) checked without a GPU.
//
// The arena renderer itself needs WebGL2, which node hasn't got, so this checks the three
// things it stands on that can be checked here:
//
//   1. THE MATRICES AGREE WITH THE 2-D CAMERA. `matrices()` in rink/camera.js writes the
//      broadcast camera out as GL matrices by hand. If it drifts from `P`, the GL picture
//      and the 2-D fallback frame a shot differently, and the mirror pass reflects the
//      wrong place. Every camera mode, both views, two screen shapes, a few hundred
//      points each, to a hundredth of a pixel; and the mirror matrix against P(x, y, −z).
//   2. THE MESHES ARE SOUND. Every body the world can show (skaters, goalies, officials,
//      medics; ragdolled, missing an arm, a leg or the head, gloves off, helmet off,
//      jersey over the head, a visor), the severed limbs, debris, the Zamboni, the nets,
//      the puck, the stretcher: built by arena-mesh.js, every float finite, nothing
//      empty, and the frame inside its triangle budget. Each body's head record (the
//      street figures' generator's head, drawn by gl/arena-heads.js) is sound, the helmet
//      clears the skull and every haircut, and so does a keeper's mask.
//   3. THE ICE LISTS WHAT CHANGED. GLASS 2 uploads only the tiles a paint touched, so a
//      mark that forgets to list its tile leaves the GL sheet stale while the 2-D one is
//      right. Each kind of mark is checked against the tile it lands in.
//
//   8. THE STICK STANDS ON THE BLADE'S LINE. A kitted figure's stick (gl/arena-stick.js), every skater through a
//      stretch of play, each level, curve and shot: its blade's bottom edge on the heel-to-toe line, its toe on the
//      toe, the shaft round the line the hands hold, finite and inside its budget.
//
// And with no WebGL2 to be had, `createArenaRenderer` returns null rather than throwing,
// which is how the view knows to draw in 2-D.
//
// Run:  node scripts/shapes/arena-smoke.mjs

import { ROOF_Z } from '../../client/game/js/panels/gl/arena-crowd.js';
import { __install } from './rink-dom-stub.mjs';

__install();
const R = '../../client/game/js/panels/';
const { createRinkCamera, matrices, project, NEAR } = await import(R + 'rink/camera.js');
const { createIce, TPX, ICE_TILE } = await import(R + 'rink/textures.js');
const { createWorld } = await import(R + 'rink/sim.js');
const { createDirector } = await import(R + 'rink/director.js');
const { bodyOpts } = await import(R + 'rink/hud.js');
const { DT } = await import(R + 'rink/rig.js');
const { RW, GOAL_X, MID_Y, NET_HALF, NET_DEPTH, NET_H } = await import(R + 'rink/geo.js');
const M = await import(R + 'gl/arena-mesh.js');
const { createArenaRenderer } = await import(R + 'gl/arena.js');

let failures = 0, passes = 0;
const check = (label, ok, detail) => {
  if (ok) { passes++; return; }
  failures++;
  console.log(`  FAIL ${label}${detail ? ` (${detail})` : ''}`);
};

// ── 1. the matrices ──────────────────────────────────────────────────────────
{
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  for (const mode of ['broadcast', 'fight', 'zoom', 'push', 'zam', 'death']) for (const view of ['broadcast', 'low', 'vertical']) for (const [w, h] of [[1350, 760], [390, 640]]) {
    const W = { t: 3, cam: { mode, focus: [60 + rnd() * 80, 20 + rnd() * 45], cut: 1, since: 1 } };
    const cam = createRinkCamera(W);
    cam.view = view;
    const { C, P } = cam.update(w, h);
    const M0 = matrices(C), MR = matrices(C, true);
    let worst = 0, worstR = 0, sideBad = 0, depthBad = 0;
    for (let i = 0; i < 300; i++) {
      const x = -30 + rnd() * 260, y = -30 + rnd() * 150, z = rnd() * 40;
      const p = P(x, y, z), q = project(M0.viewProj, x, y, z, w, h);
      if (p) {
        if (!q) { sideBad++; continue; }
        worst = Math.max(worst, Math.abs(p.x - q.x), Math.abs(p.y - q.y), Math.abs(p.d - q.d));
        // clip-space depth lands inside the depth range for anything P keeps
        const m = M0.viewProj, cz = m[2] * x + m[6] * y + m[10] * z + m[14], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
        if (p.d < 590 && (cz / cw < -1.0001 || cz / cw > 1.0001)) depthBad++;
      } else if (q && q.d >= NEAR + 1e-9) sideBad++;
      const pr = P(x, y, -z), qr = project(MR.viewProj, x, y, z, w, h);
      if (pr && qr) worstR = Math.max(worstR, Math.abs(pr.x - qr.x), Math.abs(pr.y - qr.y));
      else if (pr ? !qr : qr && qr.d >= NEAR + 1e-9) sideBad++;
    }
    const tag = `${mode}/${view} ${w}x${h}`;
    // the vault is over the roof line, so an eye above it looks through the vault at the ice
    check(`camera ${tag}: the eye is under the roof`, C.z < ROOF_Z, `z ${C.z.toFixed(1)}`);
    if (mode === 'zam' && view !== 'low') for (const [x, y] of [[0, 0], [200, 0], [0, 85], [200, 85]]) { const q = P(x, y, 0); check(`camera ${tag}: the whole sheet is in frame`, q && q.x >= 0 && q.x <= w && q.y >= 0 && q.y <= h, q ? `${q.x.toFixed(0)},${q.y.toFixed(0)}` : 'behind'); }
    check(`camera ${tag}: GL matrix matches P`, worst < 0.01, `worst ${worst.toFixed(4)} px`);
    check(`camera ${tag}: mirror matrix matches P(x, y, -z)`, worstR < 0.01, `worst ${worstR.toFixed(4)} px`);
    check(`camera ${tag}: near-plane agreement`, sideBad === 0, `${sideBad} points`);
    check(`camera ${tag}: depth inside the range`, depthBad === 0, `${depthBad} points`);
  }
}

// ── 2. the meshes ────────────────────────────────────────────────────────────
const ice = createIce(document);
const W = createWorld(ice, 'arena-smoke');
createDirector(W, {});
for (let i = 0; i < 240; i++) W.step(DT);

const finite = (b) => { for (let i = 0, n = b.n * M.STRIDE; i < n; i++) if (!Number.isFinite(b.data[i])) return false; return true; };
const SLOT = [0, 0, 0.125, 0.125];
function body(b, label, mut, budget) {
  const d = M.createBatch(), t = M.createBatch(), tr = M.createBatch();
  for (const det of [0, 1, 2]) {
    M.reset(d); M.reset(t); M.reset(tr);
    const o = { ...bodyOpts(W, b), detail: det, slot: SLOT, ...(mut || {}) };
    M.buildBody(d, t, W.rigOf(b), o);
    M.buildVisor(tr, o);
    const tris = (d.n + t.n) / 3;
    check(`${label} det${det}: finite`, finite(d) && finite(t) && finite(tr));
    check(`${label} det${det}: has a body`, d.n > 300 && t.n > 0, `${d.n} + ${t.n} verts`);
    check(`${label} det${det}: inside budget`, tris <= budget[det], `${tris | 0} tris > ${budget[det]}`);
    if (mut && mut.face === 'visor' && mut.helmet !== false) check(`${label} det${det}: visor built`, tr.n > 0);
  }
}
const skaters = W.bodies().filter((b) => b.kind === 'skater');
// close up (det1) a man has gauntlets, a ridged helmet, ear guards and elbow pads, so his
// budget is higher than a man at broadcast distance (det0)
// (near, a skater is about 3,300 since his legs and arms became one swept surface each, the pants,
// socks and sleeves shaped over their pads; a full frame is held to 60k below). Close up (det2, a
// fight or the winner's head and shoulders, a few men at a time) the same body is refined.
const BUD = [1500, 3600, 12000], BUD_GK = [1700, 3400, 11000];
body(skaters[0], 'skater', null, BUD);
body(W.goalie.a, 'goalie', null, BUD_GK);
body(W.officials[0], 'official', null, BUD);
body(skaters[1], 'skater gloves off, helmet off', { gloves: false, helmet: false }, BUD);
body(skaters[2], 'skater jersey over the head', { jerseyUp: 1 }, BUD);
body(skaters[3], 'skater visor', { face: 'visor' }, BUD);
body(skaters[4], 'skater bloodied', { blood: 1, react: 1 }, BUD);
{
  const medic = W.extras.find((b) => b.kind === 'medic' && !b.crew), crew = W.extras.find((b) => b.crew);
  if (crew) body(crew, 'ice crew', null, BUD);
  check('the ice crew exist to build', !!crew);
  if (medic) body(medic, 'medic', null, BUD);
  check('a medic exists to build', !!medic);
}
// casualties: a ragdoll, and men missing parts (the severed parts become limbs)
W.knock(skaters[5], [14, 2, 6], [6, 0, 2]);
W.sever(skaters[6], 'armL', [6, 2, 4]);
W.sever(skaters[7], 'legR', [4, -3, 3]);
W.sever(skaters[8], 'head', [2, 5, 9]);
for (let i = 0; i < 90; i++) W.step(DT);
check('the knocked man is a ragdoll', !!skaters[5].rag);
body(skaters[5], 'skater ragdoll', null, BUD);
body(skaters[6], 'skater missing an arm', null, BUD);
body(skaters[7], 'skater missing a leg', null, BUD);
body(skaters[8], 'skater missing his head', null, BUD);
{
  const b = M.createBatch();
  for (const l of W.limbs) { const n0 = b.n; M.buildSevered(b, l, bodyOpts(W, l.owner || { side: l.side })); check(`severed ${l.part}: built`, b.n > n0); }
  check('three limbs came off', W.limbs.length === 3, `${W.limbs.length}`);
  check('severed limbs: finite', finite(b));
}
// the loose things and the furniture
{
  const b = M.createBatch(), t = M.createBatch();
  for (const kind of ['stick', 'glove', 'helmet']) W.addDebris(kind, [90, 40, 1], [3, 1, 2], 0.7, 2, 'a');
  for (let i = 0; i < 30; i++) W.step(DT);
  for (const d of W.debris) { const n0 = b.n; M.buildDebris(b, d, W.kits[d.side] || W.kits.a); check(`debris ${d.kind}: built`, b.n > n0); }
  let n0 = b.n; M.buildPuck(b, W.puck); check('puck: built', b.n > n0);
  n0 = b.n; M.buildStretcher(b, { x: 20, y: 2, h: 0.3 }); check('stretcher: built', b.n > n0);
  n0 = b.n; const t0 = t.n;
  M.buildNet(b, t, GOAL_X[0], -1, MID_Y, NET_HALF, NET_DEPTH, NET_H, 0.4);
  check('net: frame and mesh built', b.n > n0 && t.n > t0);
  W.startZamboni(10);   // (half a second of a ten-times time-lapse: in at the gate, short of the limbs)
  for (let i = 0; i < 60; i++) W.step(DT);
  check('the Zamboni is out', !!W.zamboni);
  if (W.zamboni) { n0 = b.n; const t1 = t.n; M.buildZamboni(b, t, W.zamboni, W.t); check('Zamboni: body and lettering built', b.n > n0 && t.n > t1); }
  // (and off again: left out, it drives the pattern and sweeps up the limbs the checks below build)
  W.zamboni = null;
  check('furniture: finite', finite(b) && finite(t));
  // the tail a shot leaves: a ribbon through its last points, faced to the camera
  const tl = M.createBatch();
  M.ribbon(tl, [[100, 40, 0.1], [101.5, 40.2, 0.15], [103, 40.4, 0.3], [104.5, 40.6, 0.5]], [100, -30, 30], 0.04, 0.5, [1, 1, 1, 0], [1, 1, 1, 0.5]);
  check('shot tail: a ribbon of three segments', tl.n === 18 && finite(tl), `${tl.n} verts`);
}
// a whole frame, every man near the camera
{
  const d = M.createBatch(), t = M.createBatch();
  for (const b of W.bodies()) M.buildBody(d, t, W.rigOf(b), { ...bodyOpts(W, b), detail: 1, slot: SLOT });
  const tris = (d.n + t.n) / 3;
  check('a full frame of bodies: finite', finite(d) && finite(t));
  check('a full frame of bodies: inside 60k triangles', tris < 60000, `${tris | 0}`);
}
// quads take an atlas slot's UVs, so a jersey can't bleed into its neighbour's
{
  const t = M.createBatch(), d = M.createBatch();
  M.buildBody(d, t, W.rigOf(skaters[0]), { ...bodyOpts(W, skaters[0]), detail: 1, slot: [0.25, 0.5, 0.375, 0.625] });
  let ok = true;
  for (let i = 0; i < t.n; i++) { const o = i * M.STRIDE, u = t.data[o + 10], v = t.data[o + 11]; if (u < 0.25 - 1e-6 || u > 0.375 + 1e-6 || v < 0.5 - 1e-6 || v > 0.625 + 1e-6) { ok = false; break; } }
  check('jersey UVs stay inside their slot', ok);
}
// The comic look's hatching rides the man (arena-mesh.js hatchBody): his untextured vertices
// carry their place on him in their uv, the same wherever he is on the ice and whichever way he
// faces, and nothing textured is touched.
{
  const J = W.rigOf(skaters[0]).map((p) => p && [...p]);
  const move = (p) => p && [p[0] + 37, p[1] - 11, p[2]];
  const turn = (p) => p && [100 - (p[1] - 40), 40 + (p[0] - 100), p[2]];   // a quarter turn round 100,40
  const build = (J) => { const d = M.createBatch(), t = M.createBatch(); M.buildBody(d, t, J, { ...bodyOpts(W, skaters[0]), detail: 1, slot: SLOT }); M.hatchBody(d, 0, J); return d; };
  const a = build(J), b = build(J.map(move)), c = build(J.map(turn));
  // (vertex by vertex where the builder put the same point on him: a tube's rings start from a
  // world axis, so turned, some of its vertices are other points round the same ring)
  const off = (x, map) => {
    if (x.n !== a.n) return `${x.n} verts, not ${a.n}`;
    let worst = 0, at = -1, n = 0, lit = 0;
    for (let i = 0; i < a.n; i++) {
      const o = i * M.STRIDE;
      if (a.data[o + 12] > 0.5) continue;
      lit++;
      const p = map([a.data[o], a.data[o + 1], a.data[o + 2]]);
      if (Math.hypot(p[0] - x.data[o], p[1] - x.data[o + 1], p[2] - x.data[o + 2]) > 1e-4) continue;
      n++;
      const e = Math.max(Math.abs(x.data[o + 10] - a.data[o + 10]), Math.abs(x.data[o + 11] - a.data[o + 11]));
      if (e > worst) { worst = e; at = i; }
    }
    return worst > 1e-3 ? `off by ${worst.toFixed(4)} ft at vertex ${at}` : n < lit / 2 ? `only ${n} of ${lit} vertices comparable` : '';
  };
  let spread = 0;
  for (let i = 0; i < a.n; i++) if (a.data[i * M.STRIDE + 12] < 0.5) spread = Math.max(spread, Math.abs(a.data[i * M.STRIDE + 11]));
  const moved = off(b, move), turned = off(c, turn);
  check('comic hatching: a vertex keeps its place on him moved', !moved, moved);
  check('comic hatching: ...and turned', !turned, turned);
  check('comic hatching: his place spans his height, in feet', spread > 2 && spread < 8, `${spread.toFixed(2)} ft`);
  check('comic hatching: finite', finite(a));
}

// ── the heads ────────────────────────────────────────────────────────────────
// Handed `heads`, a body leaves its head as a record for gl/arena-heads.js to draw from the
// street figures' generator: one a body that has a head to show, its matrix a rigid map at
// HEAD_S, and a face from a layout without makeup. The helmet is built round it, so the
// skull and every haircut it can wear under one must clear the shell, and the face the cage.
{
  const { headMesh, hairMesh, weightedFace, SCULPT_HEADS, HEAD_FEAT } = await import(R + 'actor-head.js');
  const { FACE_LAYOUTS } = await import(R + 'actor-faces.js');
  const { rinkFace } = await import(R + 'rink/faces.js');
  const near = (a, b, e = 1e-4) => Math.abs(a - b) < e;
  const rigid = (m) => {
    const c = [0, 4, 8].map((k) => [m[k], m[k + 1], m[k + 2]]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const det = dot(c[0], [c[1][1] * c[2][2] - c[1][2] * c[2][1], c[1][2] * c[2][0] - c[1][0] * c[2][2], c[1][0] * c[2][1] - c[1][1] * c[2][0]]);
    return m.every(Number.isFinite) && c.every((v) => near(Math.hypot(...v), M.HEAD_S)) && near(dot(c[0], c[1]), 0) && near(dot(c[1], c[2]), 0) && near(dot(c[0], c[2]), 0) && det > 0;
  };
  const d = M.createBatch(), t = M.createBatch();
  const heads = (b, mut, det = 1) => {
    const out = [];
    M.reset(d); M.reset(t);
    M.buildBody(d, t, W.rigOf(b), { ...bodyOpts(W, b), detail: det, slot: SLOT, heads: out, headLv: det ? 0 : 2, ...(mut || {}) });
    return out;
  };
  for (const [label, b, mut] of [['skater', skaters[0]], ['goalie', W.goalie.a], ['official', W.officials[0]], ['helmet off', skaters[1], { helmet: false }], ['visor', skaters[3], { face: 'visor' }], ['bloodied', skaters[4], { blood: 1, react: 1 }], ['ragdoll', skaters[5]]]) {
    for (const det of [0, 1]) {
      const hs = heads(b, mut, det), h = hs[0];
      check(`head ${label} det${det}: one record`, hs.length === 1, `${hs.length}`);
      if (!h) continue;
      check(`head ${label} det${det}: a rigid map at HEAD_S`, rigid(h.M));
      check(`head ${label} det${det}: its level`, h.lv === (det ? 0 : 2));
      check(`head ${label} det${det}: a face without makeup`, !FACE_LAYOUTS[h.face.layout].makeup);
      check(`head ${label} det${det}: a hair mesh that exists`, Number.isInteger(h.hs) && h.hs >= 0 && h.hs < 5);
      check(`head ${label} det${det}: blood only when he's bleeding`, (h.blood > 0) === (label === 'bloodied'), `${h.blood}`);
    }
  }
  check('no head record for a jersey over the head', heads(skaters[2], { jerseyUp: 1 }).length === 0);
  check('no head record for a man missing his head', heads(skaters[8]).length === 0);
  {
    const o = { ...bodyOpts(W, skaters[0]) }, quiff = (helmet) => M.headRecord([0, 0, 6], [1, 0, 0], [0, 1, 0], [0, 0, 1], { ...o, name: 'Test5' }, 0, 0, helmet);
    check('a quiff is drawn bare-headed', quiff(false).face.style === 4 && quiff(false).hs === 4);
    check('a quiff is cropped under a helmet', quiff(true).hs === 0);
    const long = (goalie) => M.headRecord([0, 0, 6], [1, 0, 0], [0, 1, 0], [0, 0, 1], { ...o, name: 'Test0', goalie }, 0, 0, true);
    check("long hair hangs out of a skater's helmet and is tucked under a keeper's mask", long(false).face.style === 3 && long(false).hs === 3 && long(true).hs === 2);
  }
  {
    const lim = W.limbs.find((l) => l.part === 'head'), b = M.createBatch(), out = [];
    M.buildSevered(b, lim, { ...bodyOpts(W, lim.owner), heads: out });
    check('a severed head leaves one record and a shell', out.length === 1 && rigid(out[0].M) && b.n > 0 && finite(b));
  }
  // The same name is the same face whatever body he's in; no player or official is given makeup.
  {
    const a = rinkFace({ name: 'Lindqvist', seed: 3, skin: '#e0b08c', hair: '#2a1c14' }), z = rinkFace({ name: 'Lindqvist', seed: 41, skin: '#e0b08c', hair: '#2a1c14' });
    check('a face follows the name, not the body', a.layout === z.layout && a.style === z.style);
    let made = 0;
    for (const kind of ['skater', 'goalie', 'official']) for (let i = 0; i < 300; i++) if (FACE_LAYOUTS[rinkFace({ name: `${kind}${i}`, kind }).layout].makeup) made++;
    check('no player or official wears a makeup layout', made === 0, `${made}`);
  }
  // Every head a player can have: the three sculpted shapes at his lightest and heaviest.
  const sculptedHeads = [0, 1, 2].flatMap((h) => [0.3, 0.7].map((w) => weightedFace(SCULPT_HEADS[h], w)));
  // A player's face is the sculpted one, on the same triangles as the head it replaced, and a medic keeps the atlas.
  {
    const nt = (fs) => headMesh(0, fs).I.length / 3;
    check('a sculpted head costs what the comic one did', sculptedHeads.every((fs) => nt(fs) === nt('comic')));
    const p = rinkFace({ name: 'Lindqvist', kind: 'skater' }), d = rinkFace({ name: 'Doc', kind: 'medic' });
    check('a player is painted and a medic is not', p.paint === true && d.paint === false && SCULPT_HEADS.includes(p.shape) && Number.isFinite(p.facial));
  }
  // The fit, in the head's own frame: every skull and hair vertex under the shell is inside its
  // liner (0.95), so no facet of the shell cuts through, and the face is behind the cage.
  const rec = M.headRecord([M.HEAD_AT[0], 0, M.HEAD_AT[1]], [1, 0, 0], [0, 1, 0], [0, 0, 1], { name: 'Fit' }, 0, 0, true), m = rec.M;
  const at = (P, i) => [0, 1, 2].map((k) => m[k] * P[i * 3] + m[4 + k] * P[i * 3 + 1] + m[8 + k] * P[i * 3 + 2] + m[12 + k]);
  for (const [who, R0, brow] of [['skater', 0.46, M.HELM_BROW]]) {
    let worst = 0, worstStyle = -1, cageWorst = -1;
    const scan = (src, style) => {
      for (let i = 0; i < src.P.length / 3; i++) {
        if (src.F[i] === HEAD_FEAT.neck) continue;
        const w = at(src.P, i);
        const x = (w[0] - M.HELM_C[0]) / R0, y = w[1] / R0, z = (w[2] - M.HELM_C[1]) / (R0 * 0.92), r = Math.hypot(x, y, z);
        const shell = !(z / r < -0.6 || (x / r > M.HELM_OPEN && z / r < brow));
        if (shell && r > worst) { worst = r; worstStyle = style; }
        const a = Math.atan2(w[1], w[0]);
        if (style < 0 && Math.abs(a) < 1.05 && w[2] < M.BRIM_U && w[2] > -0.64) cageWorst = Math.max(cageWorst, Math.hypot(w[0], w[1]) - (M.faceRad(R0, w[2]) - 0.018));
      }
    };
    for (const fs of sculptedHeads) scan(headMesh(0, fs), -1);
    for (let s = 0; s < 5; s++) scan(hairMesh(s === 4 ? 0 : s, 0, true), s);
    check(`${who} helmet: the skull and every haircut clear the shell`, worst < 0.95, `r ${worst.toFixed(3)}, style ${worstStyle}`);
    check(`${who} helmet: the face is behind the cage`, cageWorst < 0, `${cageWorst.toFixed(3)} ft through`);
  }
  // A keeper's mask, at both levels. A ray from the mask's middle through every skull and hair
  // vertex either leaves by the opening or meets the shell well outside the vertex; nothing on
  // the face comes within a bar's thickness of the cage, and the nose is behind it.
  for (const lv of [0, 1]) {
    const T = M.maskTemplate(lv), O = M.MASK_O, tris = [];
    const P = (k) => [T.pos[k * 3], T.pos[k * 3 + 1], T.pos[k * 3 + 2]];
    for (let j = 0; j < T.rows; j++) for (let i = 0; i < T.S - 1; i++) {
      if (T.open(i, j)) continue;
      const k00 = j * T.S + i, k10 = k00 + 1, k01 = k00 + T.S, k11 = k01 + 1;
      tris.push([P(k00), P(k01), P(k11)], [P(k00), P(k11), P(k10)]);
    }
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    // the nearest shell crossing along the ray from O toward d (Möller–Trumbore), or Infinity
    const hit = (d) => {
      let best = Infinity;
      for (const [a, b, c] of tris) {
        const e1 = sub(b, a), e2 = sub(c, a), p = cross(d, e2), det = dot(e1, p);
        if (Math.abs(det) < 1e-12) continue;
        const tv = sub(O, a), u = dot(tv, p) / det; if (u < -1e-6 || u > 1 + 1e-6) continue;
        const q = cross(tv, e1), v = dot(d, q) / det; if (v < -1e-6 || u + v > 1 + 1e-6) continue;
        const t = dot(e2, q) / det; if (t > 0 && t < best) best = t;
      }
      return best;
    };
    let tight = Infinity, tightAt = '', through = 0, open = [];
    const scan = (src, label) => {
      for (let i = 0; i < src.P.length / 3; i++) {
        if (src.F[i] === HEAD_FEAT.neck) continue;
        const w = at(src.P, i), v = sub(w, O), r = Math.hypot(...v);
        if (label === 'skull' && w[2] < -0.3 && w[0] < 0.1) continue;   // (the jaw under the backplate's edge, behind the cup)
        const t = hit(v.map((x) => x / r));
        if (t === Infinity) { if (label === 'skull') open.push(w); continue; }
        if (t - r < tight) { tight = t - r; tightAt = label; }
        if (t - r < (lv ? 0.02 : 0.01)) through++;   // (L0's coarser facets cut closer, at under 24 px a foot)
      }
    };
    for (const fs of sculptedHeads) scan(headMesh(0, fs), 'skull');
    // (a keeper's quiff is cropped and his long hair tucked in, so these are all he can wear)
    for (let st = 0; st < 3; st++) scan(hairMesh(st, 0, true), `hair ${st}`);
    check(`mask L${lv}: the skull and every haircut sit inside the shell`, through === 0, `${through} vertices too close, the closest ${tight.toFixed(3)} ft (${tightAt})`);
    const segs = T.bars.flatMap((bar) => bar.slice(1).map((q, k) => [bar[k], q]));
    const near = (p) => Math.min(...segs.map(([a, b]) => { const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab))); return Math.hypot(...sub(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t])); }));
    const gap = Math.min(...open.map(near));
    check(`mask L${lv}: the face is clear of the cage`, open.length > 50 && gap > 0.03, `${open.length} face vertices, ${gap.toFixed(3)} ft from a bar`);
    // the bar up the middle stands in front of everything on the face on the centre line
    const mid = T.bars[0];
    const ahead = open.filter((w) => Math.abs(w[1]) < 0.05).every((w) => {
      const k = mid.findIndex((q, n) => n + 1 < mid.length && (q[2] - w[2]) * (mid[n + 1][2] - w[2]) <= 0);
      if (k < 0) return true;
      const a = mid[k], b = mid[k + 1], f = a[0] + (b[0] - a[0]) * ((w[2] - a[2]) / ((b[2] - a[2]) || 1));
      return f > w[0] + 0.03;
    });
    check(`mask L${lv}: the nose is behind the cage`, ahead);
    // painted from its own cell of the masks' texture, and only from it, into the masks' batch
    const b = M.createBatch(), bt = M.createBatch(), bm = M.createBatch(), slot = [0.25, 0.5, 0.375, 0.625];
    M.buildMask(b, bt, [100, 40, 5], [1, 0, 0], [0, 1, 0], [0, 0, 1], { kit: W.kits.a, maskSlot: slot, maskBatch: bm }, lv);
    let inSlot = bm.n > 0;
    for (let i = 0; i < bm.n; i++) { const o = i * M.STRIDE, u = bm.data[o + 10], v = bm.data[o + 11]; if (u < slot[0] - 1e-6 || u > slot[2] + 1e-6 || v < slot[1] - 1e-6 || v > slot[3] + 1e-6 || bm.data[o + 12] !== 1) { inSlot = false; break; } }
    check(`mask L${lv}: the shell's paint stays in its cell`, inSlot && bt.n === 0 && finite(b) && finite(bm) && b.n > 0, `${bm.n} shell, ${bt.n} in the jerseys' batch`);
  }
  // a keeper wears it on the ice, and his head keeps it when it comes off
  {
    const gk = W.goalie.a, d = M.createBatch(), t = M.createBatch(), m = M.createBatch(), hs = [];
    M.buildBody(d, t, W.rigOf(gk), { ...bodyOpts(W, gk), detail: 1, slot: SLOT, maskSlot: [0.5, 0.5, 0.625, 0.625], maskBatch: m, heads: hs, headLv: 0 });
    check('a keeper with a head record wears the mask', hs.length === 1 && m.n > 0 && finite(m) && (d.n + t.n + m.n) / 3 <= BUD_GK[1], `${((d.n + t.n + m.n) / 3) | 0} tris`);
    W.sever(gk, 'head', [3, 2, 6]);
    for (let i = 0; i < 30; i++) W.step(DT);
    const lim = W.limbs.find((l) => l.owner === gk), b2 = M.createBatch(), t2 = M.createBatch(), m2 = M.createBatch(), out = [];
    M.buildSevered(b2, lim, { ...bodyOpts(W, gk), heads: out, maskSlot: [0.5, 0.5, 0.625, 0.625], maskBatch: m2 }, t2);
    check("a keeper's severed head keeps his mask", out.length === 1 && m2.n > 0 && finite(b2) && finite(m2));
  }
}

// ── the puck is never put on a stick ─────────────────────────────────────────
// It's collected: he skates to it and takes it once it's within reach of his blade, out of
// the net through the mouth, and it never moves farther in a step than a hard shot carries
// it. (No beat is running: the pregame's linesman would otherwise come and pick it up for
// the opening draw while he's on his way.)
{
  const W2 = createWorld(createIce(document), 'collect');
  const D2 = createDirector(W2, {});
  for (let i = 0; i < 60; i++) W2.step(DT);
  D2.reset();
  const pk = W2.puck, m = W2.skaters().find((b) => b.active && b.stick);
  const watch = (secs) => { let worst = 0; for (let i = 0; i < secs / DT && pk.carrier !== m; i++) { const x = pk.x, y = pk.y; W2.step(DT); worst = Math.max(worst, Math.hypot(pk.x - x, pk.y - y)); } return worst; };
  W2.puckScripted = true; W2.frozen = true;
  // from 40 feet: a give becomes a collect, and it arrives
  if (pk.carrier) W2.loose(0, 0);
  pk.x = m.x + 40; pk.y = Math.min(RW - 5, Math.max(5, m.y)); pk.z = 0; pk.vx = pk.vy = 0;
  check('a give from 40 ft is refused', W2.give(m) === false && pk.carrier !== m);
  let worst = watch(4);
  check('a collected puck arrives on his stick', pk.carrier === m);
  check('a collected puck never jumps', worst < 1.6, `${worst.toFixed(2)} ft in a step`);
  // out of the net: through the mouth, not the mesh
  W2.loose(0, 0); pk.x = GOAL_X[1] + 1.6; pk.y = MID_Y; pk.z = 0; pk.inNet = 'h';
  m.x = GOAL_X[1] - 14; m.y = MID_Y; m.vx = m.vy = 0;
  W2.give(m);
  worst = watch(5);
  check('a netted puck comes out through the mouth to him', pk.carrier === m && !pk.inNet, `carrier ${pk.carrier && pk.carrier.name}, inNet ${pk.inNet}`);
  check('coming out of the net it never jumps', worst < 1.6, `${worst.toFixed(2)} ft in a step`);
}

// ── an elbow folds one way, and a wound-up stick is in front of him ───────────
// The pole once leaned forward and ignored his twist, so a hand behind the shoulder bent the
// forearm back. The forearm's swing is measured against the way an elbow flexes for that upper
// arm. A slapper's shaft ran through his back at the top of the wind-up, which hid the stick.
{
  const W3 = createWorld(createIce(document), 'elbow');
  for (let i = 0; i < 30; i++) W3.step(1 / 60);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], unit = (a) => mul(a, 1 / (Math.hypot(...a) || 1)), perp = (a, n) => sub(a, mul(n, dot(a, n)));
  const frame = (J) => { const U = unit(sub(J[2], J[0])), S = unit(perp(sub(J[4], J[7]), U)); return { U, F: [S[1] * U[2] - S[2] * U[1], S[2] * U[0] - S[0] * U[2], S[0] * U[1] - S[1] * U[0]] }; };
  const m = W3.team.h[0];
  m.hand = 'L';                                   // (a righty is mirrored, which flips the frame below)
  const pose = (act, at) => {
    W3.act(m, act, 60);
    for (let i = 0; i < 45; i++) { m.actT = at; W3.step(1 / 60); m.x = 100; m.y = 30; m.h = 0; m.vx = m.vy = 0; }
    m.actT = at;
    const J = W3.rigOf(m); m.act = null; return J;
  };
  let worst = 0, at0 = '';
  for (const [act, ts] of [['slap', [0.3, 0.5, 0.75]], ['onetimer', [0.2, 0.6]], ['wrist', [0.3, 0.6]], ['check', [0.55]]]) {
    for (const t of ts) {
      const J = pose(act, t), { U, F } = frame(J);
      for (const [sh, el, hd] of [[4, 5, 6], [7, 8, 9]]) {
        const h = unit(sub(J[el], J[sh])), p = perp(sub(J[hd], J[el]), h);
        if (Math.hypot(...p) < 0.25) continue;
        const n = perp([F[0] + U[0] * 0.5, F[1] + U[1] * 0.5, F[2] + U[2] * 0.5], h);
        const deg = Math.acos(Math.max(-1, Math.min(1, dot(unit(p), unit(n))))) * 180 / Math.PI;
        if (deg > worst) { worst = deg; at0 = `${act} ${t}`; }
      }
    }
  }
  check('a forearm never folds back past the elbow', worst < 125, `${worst.toFixed(0)} degrees at ${at0}`);
  const J = pose('slap', 0.5), { F } = frame(J), mid = [(J[4][0] + J[7][0]) / 2, (J[4][1] + J[7][1]) / 2, (J[4][2] + J[7][2]) / 2];
  const a = J[18], d = unit(sub(J[19], a)), t = dot(sub(mid, a), d), near = [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
  check('a slapper\'s shaft passes in front of his chest', dot(sub(near, mid), F) > 0.1, `${dot(sub(near, mid), F).toFixed(2)} ft`);
  const { RINK_ACT } = await import(R + 'card-photo.js');
  const { HOCKEY_POSES, _test } = await import('../../plugins/cards/sports-action.js');
  const missing = Object.values(HOCKEY_POSES).flat().filter((p) => !RINK_ACT[p] || !_test.POSES[p]);
  check('every hockey card pose has a camera and a drawing', !missing.length, missing.join(' '));
}

// ── a top hand stays out of the sweater ──────────────────────────────────────
// A stick's length up the shaft from a blade near his feet is inside his chest: 88% of the time
// standing about and 63% with the puck, before the stick fit kept the hand out, and it read as his
// arms going behind him. Sampled over open play. The half-width and half-depth are the sweater's
// through the chest (arena-mesh.js SK_RINGS), which clearChest in rink/rig.js keeps a glove off.
{
  const W2 = createWorld(createIce(document), 'chest');
  const D2 = createDirector(W2, {});
  for (let i = 0; i < 60; i++) W2.step(DT);
  D2.reset();
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  let n = 0, inside = 0;
  for (let i = 0; i < 20 / DT; i++) {
    W2.step(DT);
    if (i % 24) continue;
    for (const b of W2.skaters()) {
      if (b.rag || !b.stick || b.act || b.carrying) continue;
      const J = W2.rigOf(b);
      if (!J[18]) continue;
      const U = unit(sub(J[2], J[0])), s = sub(J[4], J[7]), k = dot(s, U), S = unit([s[0] - U[0] * k, s[1] - U[1] * k, s[2] - U[2] * k]);
      const F = [S[1] * U[2] - S[2] * U[1], S[2] * U[0] - S[0] * U[2], S[0] * U[1] - S[1] * U[0]];
      const d = sub(J[b.hand === 'R' ? 6 : 9], J[0]), up = dot(d, U) / Math.hypot(...sub(J[2], J[0]));
      n++;
      if (up > -0.2 && up < 1 && Math.hypot(dot(d, S) / 0.8, dot(d, F) / 0.55) < 1) inside++;
    }
  }
  check('skaters were sampled for their hands', n > 200, `${n} samples`);
  check('a top hand stays out of the sweater', inside / n < 0.06, `${inside} of ${n} samples inside him`);
}

// ── positions ────────────────────────────────────────────────────────────────
// Between plays the men play their positions. Set a club up with the puck deep in the
// other end and they should be on the points, at the net and in support, with the other
// side's defence in front of their goal; carry it through the neutral zone and the wingers
// are wide in their lanes and onside.
{
  const W3 = createWorld(createIce(document), 'positions');
  createDirector(W3, {});
  W3.script = null; W3.puckScripted = false; W3.frozen = false;
  const atk = 'a', dir = 1, offBlue = W3.offBlue(atk), offGoal = W3.offGoal(atk);
  const fwd = W3.mates(atk).find((m) => m.slot === 0);
  const hold = () => { const pk = W3.puck; if (pk.carrier !== fwd) { pk.x = fwd.x + 2; pk.y = fwd.y; pk.z = 0; pk.vx = pk.vy = 0; W3.give(fwd, true); } W3.amb.nextPass = W3.t + 99; W3.amb.lastTurn = W3.t; };
  // in the zone
  fwd.x = offGoal - 20; fwd.y = 12; hold();
  for (let i = 0; i < 5 / DT; i++) { hold(); W3.step(DT); }
  const ds = W3.mates(atk).filter((m) => m.slot === 3 || m.slot === 4);
  check('in the zone: both D are on the points', ds.length === 2 && ds.every((d) => Math.abs(d.x - offBlue) < 9), ds.map((d) => d.x.toFixed(0)).join(','));
  check('in the zone: a forward is at the net', W3.mates(atk).some((m) => m !== fwd && Math.hypot(m.x - (offGoal - 7), m.y - 42.5) < 8));
  const dd = W3.mates('h').filter((m) => m.slot === 3 || m.slot === 4);
  check('defending: a D is in front of the net', dd.some((d) => Math.hypot(d.x - (W3.ownGoal('h') - 8), d.y - 42.5) < 10), dd.map((d) => `${d.x.toFixed(0)},${d.y.toFixed(0)}`).join(' '));
  // through the neutral zone
  fwd.x = 92; fwd.y = 42; hold();
  for (let i = 0; i < 6 / DT; i++) { hold(); fwd.x = Math.min(fwd.x, 100); W3.step(DT); }
  const wings = W3.mates(atk).filter((m) => (m.slot === 0 || m.slot === 2) && m !== fwd);
  check('on the rush: the winger is wide in his lane', wings.length > 0 && wings.every((m) => Math.abs(m.y - 42.5) > 14), wings.map((m) => m.y.toFixed(0)).join(','));
  check('on the rush: nobody is offside', W3.mates(atk).every((m) => m === fwd || (m.x - offBlue) * dir < 2), W3.mates(atk).map((m) => m.x.toFixed(0)).join(','));
}

// ── 3. the ice lists what changed ────────────────────────────────────────────
{
  const { TX } = ice.tiles;
  const tileOf = (x, y) => Math.floor((RW - y) * TPX / ICE_TILE) * TX + Math.floor(x * TPX / ICE_TILE);
  const fresh = () => { ice.dirtyAll = false; ice.dirty.fill(0); };
  ice.reset(3);
  check('a reset re-uploads the whole sheet', ice.dirtyAll === true);
  const marks = [
    ['blood', () => ice.blood(100, 42, 0.4, 0.8, 7), 100, 42],
    ['cut', () => ice.cut(60, 20, 60.4, 20.1, 0.5), 60, 20],
    ['scrape', () => ice.scrape(140, 60, 1, 0, 2.5, 9), 140, 60],
    ['puck mark', () => ice.puckMark(30, 2, 0, -1), 30, 2],
    ['smear', () => ice.smear(80, 30, 81, 30.5, 0.4, 0.3), 80, 30],
    ['resurface', () => ice.resurface(119, 50, 0, 121, 50, 0, 3.7), 120, 50],
  ];
  for (const [name, fn, x, y] of marks) {
    fresh(); fn(); ice.flush();
    check(`a ${name} lists its tile`, ice.dirty[tileOf(x, y)] === 1);
    check(`a ${name} lists only nearby tiles`, ice.dirty.reduce((a, v) => a + v, 0) <= 6, `${ice.dirty.reduce((a, v) => a + v, 0)} tiles`);
  }
  fresh(); ice.resurface(119, 50, 0, 121, 50, 0, 3.7);
  check('a resurface marks the wet mask for upload', ice.wetDirty === true);
}

// ── 4. no WebGL2, no arena ───────────────────────────────────────────────────
{
  const cv = document.createElement('canvas');
  let r, threw = null;
  try { r = createArenaRenderer(cv, null, W, ice); } catch (e) { threw = e; }
  check('createArenaRenderer without WebGL2: no throw', !threw, threw && threw.message);
  check('createArenaRenderer without WebGL2: null, so the view draws in 2-D', r === null);
}

// ── 6. the crowd and its bowl (gl/arena-crowd.js) ─────────────────────────────
// The fans are drawn instanced on the GPU, so this is the part node can hold: the seats, the
// order they sell in, the groups each view draws, and the bowl's geometry.
{
  const C = await import(R + 'gl/arena-crowd.js');
  const seats = C.rinkSeats();
  check('the bowl seats a two-tier house', seats.length > 9000 && seats.length < 16000, `${seats.length}`);
  // (how far outside the rounded boards: from the rink's inner rectangle, less the corner radius)
  const out = (s) => Math.hypot(s.x - Math.min(172, Math.max(28, s.x)), s.y - Math.min(57, Math.max(28, s.y))) - 28;
  check('every seat is behind the boards and above them', seats.every((s) => out(s) >= C.D0 && s.z >= C.rowZ(0) && Number.isFinite(s.yaw)), `${Math.min(...seats.map(out)).toFixed(2)} ft`);
  // a fan faces the ice: his yaw points back toward the middle of the sheet
  check('every fan faces the ice', seats.every((s) => Math.cos(s.yaw) * (100 - s.x) + Math.sin(s.yaw) * (42.5 - s.y) > 0));
  const rowOf = (s) => Math.round((s.z - C.rowZ(0)) / C.ROW_Z), half = seats.length >> 1;
  const mean = (a) => a.reduce((n, s) => n + rowOf(s), 0) / a.length;
  check('the low rows sell first', mean(seats.slice(0, half)) + 2 < mean(seats.slice(half)), `${mean(seats.slice(0, half)).toFixed(1)} vs ${mean(seats.slice(half)).toFixed(1)}`);
  const fi = C.crowdInstances({ a: { jersey: '#ffffff', trim: '#aa2233' }, h: { jersey: '#112244', trim: '#ddaa22' } });
  const total = fi.count.reduce((a, b) => a + b, 0);
  check('the fans are every seat, in four groups end to end', total === seats.length && fi.data.length === total * C.INST && fi.start.every((st, i) => st === fi.count.slice(0, i).reduce((a, b) => a + b, 0)));
  let inGroup = true, fin = true;
  for (let g = 0; g < 4; g++) for (let k = fi.start[g]; k < fi.start[g] + fi.count[g]; k++) { const o = k * C.INST; if (C.layerOf(fi.data[o], fi.data[o + 1]) !== g) inGroup = false; }
  for (const v of fi.data) if (!Number.isFinite(v)) fin = false;
  check('each fan is in his seat\'s group, and every number is finite', inGroup && fin);
  check('some of them are the visitors\' fans', (() => { let n = 0; for (let k = 0; k < total; k++) if (fi.data[k * C.INST + 7] < 0) n++; return n > total * 0.03 && n < total * 0.2; })());
  // the near stands are hidden from the broadcast cameras; the vertical one sees the whole ring
  // Who's left out of the picture (edgesOf, inEdges): nobody any part of whom is in it, from the seat the split was made for
  // and from anywhere edgesHold says it still stands for, turned, tipped, walked and zoomed a little. Checked by projecting
  // the fan himself, feet to raised hands.
  {
    let sd = 7, seen = 0, missed = 0, let_in = 0, held = 0;
    const rnd = () => ((sd = (sd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff), w = 1896, h = 900, views = 60;
    const E = new Float32Array(19), N = new Float32Array(19), cam = createRinkCamera(W);
    const look = (seat) => { cam.seat = { mode: 'free', ...seat }; const { C: q } = cam.update(w, h, 0); return { vp: matrices(q).viewProj, eye: [q.x, q.y, q.z] }; };
    const some = seats.filter((_, i) => i % 5 === 0);
    for (let k = 0; k < views; k++) {
      const at = { eye: [20 + rnd() * 160, 86 + rnd() * 45, 3 + rnd() * 30], yaw: rnd() * 2 * Math.PI, pitch: rnd() - 0.4, fov: 40 + rnd() * 105 }, V = look(at);
      C.edgesOf(V.vp, V.eye, E);
      for (const s of some) if (C.inEdges(E, s.x, s.y, s.z + C.FAN_CULL.mid)) let_in++;
      for (let j = 0; j < 4; j++) {
        const U = j ? look({ eye: at.eye.map((v) => v + (rnd() - 0.5) * 2), yaw: at.yaw + (rnd() - 0.5) * 0.3, pitch: at.pitch + (rnd() - 0.5) * 0.3, fov: at.fov * (1 + (rnd() - 0.5) * 0.1) }) : V, m = U.vp;
        C.edgesOf(U.vp, U.eye, N);
        if (!C.edgesHold(E, N)) continue;
        held++;
        for (const s of some) {
          const shown = [0, 1.5, 3, 4.5, 6.4].some((z) => [[0, 0], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]].some(([dx, dy]) => {
            const x = s.x + dx, y = s.y + dy, zz = s.z + z, cw = m[3] * x + m[7] * y + m[11] * zz + m[15];
            return cw > 0.05 && Math.abs(m[0] * x + m[4] * y + m[8] * zz + m[12]) <= cw && Math.abs(m[1] * x + m[5] * y + m[9] * zz + m[13]) <= cw;
          }));
          if (!shown) continue;
          seen++; if (!C.inEdges(E, s.x, s.y, s.z + C.FAN_CULL.mid)) missed++;
        }
      }
    }
    check('nobody in the picture is left out of the crowd', seen > 20000 && missed === 0 && held > views, `${missed} of ${seen} missed over ${held} pictures`);
    check('and most of the bowl behind you is', let_in / views / some.length < 0.6, `${(100 * let_in / views / some.length).toFixed(0)}% drawn`);
  }
  const hid = (view, x, y, z) => { const h = C.hideFor(view); return h[0] * x + h[1] * y + h[2] * z + h[3] > 0; };
  check('the broadcast view hides the near stands and not the far', hid('broadcast', 100, -20, 10) && !hid('broadcast', 100, 120, 10) && !hid('broadcast', -20, 40, 10));
  check('the vertical view draws the stands all the way round', !hid('vertical', -20, 40, 10) && !hid('vertical', 220, 40, 10) && !hid('vertical', 100, -20, 10));
  const BB = [0, 1, 2, 3].map(() => M.createBatch(1 << 15));
  C.buildBowl(M, BB);
  check('the bowl builds in all four layers, finite', BB.every((b) => b.n > 0 && finite(b)), BB.map((b) => b.n).join(','));
  // how loud each side is: the side that scored is up, the other sits
  const quiet = C.roarOf({ crowd: 0.15, lamp: 0 }), homeGoal = C.roarOf({ crowd: 1, lamp: 2, lampSide: 'a' }), awayGoal = C.roarOf({ crowd: 1, lamp: 2, lampSide: 'h' });
  check('a quiet building sits, and each side stands for its own goals', quiet[0] === 0 && quiet[1] === 0 && homeGoal[0] > 0.9 && homeGoal[1] < 0.1 && awayGoal[1] > 0.9 && awayGoal[0] < 0.1);
}

// ── 7. the Zamboni's gates ────────────────────────────────────────────────────
// Shut, each pair meets across the doorway in the end wall; open, it swings out off the ice.
{
  const Z = await import(R + 'rink/zamboni.js'), G = await import(R + 'rink/geo.js');
  const ext = (open) => {
    const b = M.createBatch(), t = M.createBatch();
    M.buildDoors(b, t, open, Z.GATE_Y, Z.GATE_HALF, G.RL, G.BOARD_H, G.GLASS_H);
    let minX = Infinity, maxX = -Infinity;
    for (let i = 0; i < b.n; i++) { const x = b.data[i * M.STRIDE]; if (x < 100) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); } }
    return { b, t, minX, maxX };
  };
  const shut = ext([0, 0]), open = ext([1, 1]), half = ext([0.5, 0.5]);
  check('the gates build, shut, half open and open, finite', [shut, open, half].every((e) => e.b.n > 0 && e.t.n > 0 && finite(e.b) && finite(e.t)));
  check('shut, the left gate stays in its wall', shut.minX > -0.4 && shut.maxX < 0.4, `${shut.minX.toFixed(2)}..${shut.maxX.toFixed(2)}`);
  check('open, it swings out off the ice and never onto it', open.minX < -3.5 && open.maxX < 0.4, `${open.minX.toFixed(2)}..${open.maxX.toFixed(2)}`);
}

// ── 8. the stick (gl/arena-stick.js) ────────────────────────────────────────────
// A kitted figure's stick, built from the rig's butt, heel and toe through a stretch of play, every skater, each
// level, each curve and both shots. The play reads only the blade, so its bottom edge lies on the heel-to-toe line
// (off it sideways by no more than the curve's cup), it starts at the heel and its farthest point along the line is
// the toe; nothing of it goes below the line or past either end; the shaft stays round the butt-to-heel line the
// hands close round; every float is finite and each level inside its budget.
{
  const S = await import(R + 'gl/arena-stick.js');
  check('the stick writes the arena\'s vertex layout', S.STICK_STRIDE === M.STRIDE);
  const BUD_STICK = [150, 800, 2600], combos = [];
  for (const curve of Object.keys(S.STICK_CURVES)) for (const hand of ['L', 'R']) combos.push([curve, hand]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const b = M.createBatch();
  const W2 = createWorld(createIce(document), 'arena-smoke-stick');
  createDirector(W2, {});
  let builds = 0, notFinite = 0, overBudget = '', offLine = 0, offLineWorst = 0, heelOff = 0, toeOff = 0, outBox = 0, outBoxWorst = '', shaftOff = 0, shaftWorst = 0, k = 0;
  const shaftMax = Math.hypot(1.4 * 1.2, 1.4 * 0.86) * M.STICK_R + 0.03;
  for (let step = 0; step < 1440; step++) {
    W2.step(DT);
    if (step % 12) continue;
    for (const man of W2.bodies()) {
      if (man.kind !== 'skater') continue;
      const J = W2.rigOf(man);
      if (!J[18] || !J[19] || !J[20]) continue;
      const [curve, hand] = combos[k++ % combos.length], look = S.stickLook({ ...bodyOpts(W2, man), hand }, curve), cv = S.STICK_CURVES[curve];
      const bl = S.stickBlade(J[18], J[19], J[20], look);
      if (!bl) continue;
      // the bottom edge: from the heel, on the line, out to the toe
      if (Math.hypot(...sub(bl.pts.find((p) => Math.abs(dot(sub(p, J[19]), bl.bl)) < 1e-9) || [1e9, 0, 0], J[19])) > 1e-6) heelOff++;
      let far = -1e9;
      for (const p of bl.pts) {
        const d = sub(p, J[19]), s = dot(d, bl.bl), t = dot(d, bl.bu), n = dot(d, bl.nf);
        far = Math.max(far, s);
        if (s >= 0 && s <= 0.8 * bl.L && (Math.abs(t) > 1e-6 || n > 1e-6 || n < -cv.depth - 1e-6)) { offLine++; offLineWorst = Math.max(offLineWorst, Math.abs(t), -n - cv.depth); }
      }
      if (Math.abs(far - bl.L) > 1e-6) toeOff++;
      for (const det of [0, 1, 2]) {
        M.reset(b);
        const r = S.buildStick(b, J[18], J[19], J[20], look, det, { r: M.STICK_R });
        builds++;
        if (!r || !finite(b)) { notFinite++; continue; }
        if (b.n / 3 > BUD_STICK[det]) overBudget = `${curve} det${det}: ${b.n / 3} tris`;
        // the blade's every vertex inside its box: from the heel's back to the toe, on or above the line
        for (let i = r.blade[0]; i < r.blade[1]; i++) {
          const o = i * M.STRIDE, d = sub([b.data[o], b.data[o + 1], b.data[o + 2]], J[19]), s = dot(d, bl.bl), t = dot(d, bl.bu), n = dot(d, bl.nf);
          if (s < bl.sB - 0.01 || s > bl.L + 0.005 || t < -0.005 || t > cv.hT + 0.02 || Math.abs(n) > cv.depth + cv.open * cv.hT + 0.03) { outBox++; outBoxWorst = `s ${s.toFixed(3)} t ${t.toFixed(3)} n ${n.toFixed(3)}`; }
        }
        // the shaft round the line the hands hold (the end cap's middle is on it)
        const ax = sub(J[19], J[18]), Lx = Math.hypot(...ax), u = ax.map((v) => v / Lx);
        for (let i = r.from; i < r.blade[0]; i++) {
          const o = i * M.STRIDE, d = sub([b.data[o], b.data[o + 1], b.data[o + 2]], J[18]), a = dot(d, u), off = Math.hypot(d[0] - u[0] * a, d[1] - u[1] * a, d[2] - u[2] * a);
          if (off > shaftMax) { shaftOff++; shaftWorst = Math.max(shaftWorst, off); }
        }
      }
      // loaded through a shot, bowed through the rig's bend: still sound
      if (J.meta && J.meta.bend) { M.reset(b); builds++; if (!S.buildStick(b, J[18], J[19], J[20], look, 2, { r: M.STICK_R, bend: J.meta.bend }) || !finite(b)) notFinite++; }
    }
  }
  check('the stick: built through a stretch of play', builds > 1500, `${builds}`);
  check('the stick: every float finite', notFinite === 0, `${notFinite} of ${builds}`);
  check('the stick: each level inside its budget', !overBudget, overBudget);
  check('the stick: the blade starts at the heel', heelOff === 0, `${heelOff}`);
  check('the stick: the blade\'s bottom edge is on the heel-to-toe line, cupped no further than its curve', offLine === 0, `${offLine} points, worst ${offLineWorst.toFixed(4)} ft`);
  check('the stick: the blade reaches the toe and no further', toeOff === 0, `${toeOff}`);
  check('the stick: nothing of the blade below the line or past its ends', outBox === 0, `${outBox}: ${outBoxWorst}`);
  check('the stick: the shaft stays round the butt-to-heel line', shaftOff === 0, `${shaftOff}, worst ${shaftWorst.toFixed(3)} ft`);

  // a left shot and a right shot: the same blade cupped the other way, the forehand face the cupped one
  {
    const J = W2.rigOf(W2.bodies().find((x) => x.kind === 'skater' && W2.rigOf(x)[20]));
    const o = bodyOpts(W2, W2.bodies()[0]), lb = S.stickBlade(J[18], J[19], J[20], S.stickLook({ ...o, hand: 'L' }, 'mid')), rb = S.stickBlade(J[18], J[19], J[20], S.stickLook({ ...o, hand: 'R' }, 'mid'));
    const mid = (bl) => bl.pts.reduce((m, p) => (Math.abs(dot(sub(p, J[19]), bl.bl) - bl.L / 2) < Math.abs(dot(sub(m, J[19]), bl.bl) - bl.L / 2) ? p : m));
    const side = (bl, p) => dot(sub(p, J[19]), cross(bl.bl, bl.bu));
    check('the stick: a right shot\'s blade is a left shot\'s mirrored', dot(lb.nf, rb.nf) < -0.999 && side(lb, mid(lb)) < -0.03 && side(rb, mid(rb)) > 0.03, `${side(lb, mid(lb)).toFixed(3)} / ${side(rb, mid(rb)).toFixed(3)}`);
  }
  // points that can't make a stick make none, and a blade stood straight up the shaft still builds
  {
    M.reset(b);
    const h = [100, 40, 0.06];
    check('the stick: no blade (toe on the heel) builds nothing', S.buildStick(b, [101, 41, 4], h, h, S.stickLook({ name: 'x' }), 2) === null && b.n === 0);
    check('the stick: a point that isn\'t a number builds nothing', S.buildStick(b, [NaN, 41, 4], h, [101, 40, 0.06], S.stickLook({ name: 'x' }), 2) === null && b.n === 0);
    const up = S.buildStick(b, [100, 40, 4.8], h, [100.1, 40, 1], S.stickLook({ name: 'x' }), 2);
    check('the stick: a blade along its own shaft builds, finite', !!up && b.n > 0 && finite(b));
  }
  // round a kitted figure the body builds this stick and nothing else of the old one
  {
    const man = skaters[0], J = W.rigOf(man), d = M.createBatch(), t = M.createBatch(), s = M.createBatch();
    for (const det of [0, 1, 2]) {
      M.reset(d); M.reset(t); M.reset(s);
      const o = { ...bodyOpts(W, man), detail: det, slot: SLOT, figure: 'kit' };
      M.buildBody(d, t, J, o);
      S.buildStick(s, J[18], J[19], J[20], S.stickLook(o), det, { r: M.STICK_R, bend: J.meta && J.meta.bend });
      let found = false;
      for (let i = 0; i + s.n <= d.n && !found; i++) if (d.data[i * M.STRIDE] === s.data[0] && d.data[i * M.STRIDE + 1] === s.data[1] && d.data[i * M.STRIDE + 2] === s.data[2]) found = true;
      check(`the stick: a kitted figure carries it, det${det}`, finite(d) && s.n > 0 && found);
    }
  }
}

console.log(`arena smoke: ${passes}/${passes + failures} passed`);
process.exit(failures ? 1 : 0);
