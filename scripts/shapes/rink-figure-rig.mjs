// GATE · CLUSTER PUCK'S PLAYERS AS THE CLOSE-UP FIGURE (rink/figure-rig.js, docs/proposals/cluster-puck-players-v2.md
// phase 0). The rink's rig is run through a game and through every action it knows, forced one at a time, and each
// pose is turned into the figure's bone rows. Every row must be finite, a turn and one scale with no mirror in it
// (gl/figure-hd.js skins with dual quaternions, which can take nothing else), and the figure must land where the rig
// put the man: the knees, ankles and elbows on the rig's, each limb joined to the next, a hand on the stick closed
// round the shaft, the head where the arena's head goes (so its helmets fit), and the skates' soles off the ice by a
// skate's height. A ragdoll's points go through the same sums. A hand on the stick mustn't flicker between its two
// ways round. Phase 2's gear (figure-kits.js rink): every piece built at every level, the pads under the cloth, the
// helmet clear of every head and close to it, and the arena leaving his skates, gloves and shell to the figure.
//
// No GL: node scripts/shapes/rink-figure-rig.mjs

import { __install } from './rink-dom-stub.mjs';

__install();
const R = '../../client/game/js/panels/';
const { createIce } = await import(R + 'rink/textures.js');
const { createWorld } = await import(R + 'rink/sim.js');
const { createDirector } = await import(R + 'rink/director.js');
const { bodyOpts } = await import(R + 'rink/hud.js');
const { DT, SHOTS } = await import(R + 'rink/rig.js');
const { headRecord } = await import(R + 'gl/arena-mesh.js');
const { FIGURE_BONE, FIGURE_BONES, handScaleOf } = await import(R + 'figure.js');
const { FIG_JOINT, forearmTwist } = await import(R + 'diamond/figure-rig.js');
const FR = await import(R + 'rink/figure-rig.js');
const { FT_M } = await import('../../client/shared/world-scale.js');

const FT = 1 / FT_M;
// his hands' scale in the rink's gloves, as the arena gives it (gl/arena-figures.js)
const HK = handScaleOf({ kit: 'rink' });
let failures = 0, passes = 0;
const fails = new Map();
const check = (label, ok, detail) => {
  if (ok) { passes++; return; }
  failures++;
  const n = (fails.get(label) || 0) + 1;
  fails.set(label, n);
  if (n <= 3) console.log(`  FAIL ${label}${detail ? ` (${detail})` : ''}`);
};
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const fmt = (x) => x.toFixed(4);

// One bone's row: its three columns (the turn times the scale), the scale and whether it's a clean turn.
function rowShape(rows, b) {
  const r = b * 12, c = [0, 1, 2].map((j) => [rows[r + j], rows[r + 4 + j], rows[r + 8 + j]]);
  const n = c.map((v) => Math.hypot(v[0], v[1], v[2]));
  const s = (n[0] + n[1] + n[2]) / 3;
  const u = c.map((v, i) => v.map((x) => x / (n[i] || 1)));
  const dot = (a, b2) => a[0] * b2[0] + a[1] * b2[1] + a[2] * b2[2];
  const det = u[0][0] * (u[1][1] * u[2][2] - u[1][2] * u[2][1]) - u[1][0] * (u[0][1] * u[2][2] - u[0][2] * u[2][1]) + u[2][0] * (u[0][1] * u[1][2] - u[0][2] * u[1][1]);
  const skew = Math.max(Math.abs(dot(u[0], u[1])), Math.abs(dot(u[1], u[2])), Math.abs(dot(u[0], u[2])));
  const spread = (Math.max(...n) - Math.min(...n)) / (s || 1);
  return { s, det, skew, spread };
}

const SOLE = [0, 0.0, 0.03];   // a point on the sole under the ball of the foot, bind metres (figure.js feet stand on y 0)
let frames = 0, ragFrames = 0, stickHands = 0, flooredPoses = 0;
// A stick arm past a comfortable reach (a forearm's turn, a shoulder's roll, a wrist's bend: radians past) by more
// than PAST_EASE is counted, and may be at most PAST_SHARE of the poses; none goes past by FAR_PAST.
const PAST_EASE = 0.06, PAST_SHARE = 0.005, FAR_PAST = 0.25;
const reach = { n: 0, past: [] }, actReach = { n: 0, past: [], bad: [] };
// In the forced actions, the share of stick arms far past a comfortable reach or through his sweater, an arm
// stretched past the figure's, or the stick through his legs, at most: what phase 2 left them at on 2026-12-18 (about
// a quarter, nearly all the shots' wind-ups and follow-throughs). Lower it as the shots get their own arms.
const ACT_SHARE = 0.27;
const grips = new Map();

// Every check on one man's pose. `what` names him for a failure; `o` is his body options (for the head).
function judge(W, b, what) {
  const J = W.rigOf(b);
  if (!J || J.length < 18) return;
  for (let i = 0; i < 18; i++) if (!J[i] || !J[i].every(Number.isFinite)) return;
  frames++;
  if (b.rag) ragFrames++;
  const g = grips.get(b) || { L: false, R: false, flips: 0, n: 0, hops: [] };
  const was = { L: g.L, R: g.R, elL: g.elL && g.elL.rel, elR: g.elR && g.elR.rel };
  const rows = FR.rinkFigureRows(J, undefined, g, HK);
  if (FR.onStick(J, 'L') || FR.onStick(J, 'R')) g.n++;
  const floored = new Set();
  if (was.L !== g.L) g.flips++;
  if (was.R !== g.R) g.flips++;
  for (const S of ['L', 'R']) { const a = was['el' + S], c = g['el' + S] && g['el' + S].rel; if (a && c) g.hops.push(Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2])); }
  // the stick clear of his legs (the shaft short of the blade, against his pants and shin pads)
  if (!b.rag && b.kind === 'skater' && FR.onStick(J, 'L') && FR.onStick(J, 'R')) {
    const legIn = FR.stickInLegs(J);
    if (b.act || what.startsWith('act ')) { if (legIn >= 0.05) actReach.bad.push(`${what} stick ${legIn.toFixed(2)} ft into his legs`); }
    else check(`${what}: stick clear of his legs`, legIn < 0.05, `${legIn.toFixed(2)} ft in`);
  }
  grips.set(b, g);

  check(`${what}: rows finite`, rows.every(Number.isFinite));
  const k = FT * FR.RINK_BODY;
  for (let bn = 0; bn < FIGURE_BONES.length; bn++) {
    const name = FIGURE_BONES[bn][0], sh = rowShape(rows, bn);
    check(`${what}: ${name} is a turn and one scale`, sh.skew < 2e-3 && sh.spread < 2e-3, `skew ${sh.skew.toExponential(1)} spread ${sh.spread.toExponential(1)}`);
    check(`${what}: ${name} not mirrored`, sh.det > 0.999, `det ${sh.det.toFixed(3)}`);
    // scale as feet a bind metre: the torso at RINK_BODY, a limb within reach of it, the head the arena's
    const rel = (sh.s * FT) / k;
    if (/^(thigh|shin|uarm|farm)/.test(name)) {
      // (an action can put the rig's hand past the figure's reach, a pull: counted with the actions' arms)
      const ok = rel > FR.LIMB_MIN - 1e-4 && rel < 1.6;
      if (!ok && !b.rag && (b.act || what.startsWith('act ')) && rel >= 1.6) actReach.bad.push(`${what} ${name} ${rel.toFixed(2)}x`);
      else check(`${what}: ${name} scaled within reason`, ok, `${rel.toFixed(2)}x`);
      if (rel < FR.LIMB_MIN + 1e-4) { floored.add(name); flooredPoses++; }
    }
  }

  // the joints the rig owns: the knees, ankles and elbows land on its
  const fj = FR.figureJoints(rows);
  for (const S of ['L', 'R']) {
    // (a limb held at LIMB_MIN reaches past its joint on purpose: only the ones scaled to reach must land)
    if (!floored.has('thigh' + S)) check(`${what}: knee ${S} on the rig's`, d3(fj['kn' + S], J[FR.RJ['kn' + S]]) < 1e-3, fmt(d3(fj['kn' + S], J[FR.RJ['kn' + S]])));
    // a free arm's elbow is the rig's; a hand on the stick picks its own (FR.stickElbow), which stays near it
    const onIt = FR.onStick(J, S);
    if (!onIt && !floored.has('uarm' + S)) check(`${what}: elbow ${S} on the rig's`, d3(fj['el' + S], J[FR.RJ['el' + S]]) < 1e-3, fmt(d3(fj['el' + S], J[FR.RJ['el' + S]])));
    if (onIt) check(`${what}: elbow ${S} near the rig's`, d3(fj['el' + S], J[FR.RJ['el' + S]]) < 1.8, fmt(d3(fj['el' + S], J[FR.RJ['el' + S]])));
    const an = FR.atRow(rows, FIGURE_BONE['foot' + S], FIG_JOINT['foot' + S]);
    check(`${what}: ankle ${S} on the rig's`, d3(an, J[FR.RJ['an' + S]]) < 1e-3, fmt(d3(an, J[FR.RJ['an' + S]])));
    // the shin always reaches the ankle (one held at LIMB_MIN is pinned there and overlaps at the knee)
    check(`${what}: shin ${S} reaches the ankle`, d3(fj['an' + S], J[FR.RJ['an' + S]]) < 1e-3, fmt(d3(fj['an' + S], J[FR.RJ['an' + S]])));
    // each limb joined to the next: the thigh's root on the pelvis, the arm's on the chest, the hand on the forearm
    // (the shoulder rides its collarbone, which comes forward when that arm reaches across him)
    const hipP = FR.atRow(rows, FIGURE_BONE.pelvis, FIG_JOINT['thigh' + S]), shC = FR.atRow(rows, FIGURE_BONE['clav' + S], FIG_JOINT['uarm' + S]);
    check(`${what}: hip ${S} joined`, d3(hipP, fj['hip' + S]) < 1e-3, fmt(d3(hipP, fj['hip' + S])));
    check(`${what}: shoulder ${S} joined`, d3(shC, fj['sh' + S]) < 1e-3, fmt(d3(shC, fj['sh' + S])));
    const wH = FR.atRow(rows, FIGURE_BONE['hand' + S], FIG_JOINT['hand' + S]);
    check(`${what}: wrist ${S} joined`, d3(wH, fj['wr' + S]) < 1e-3, fmt(d3(wH, fj['wr' + S])));
    // the figure's own shoulder and hip stay near the rig's (they're the figure's, but a man mustn't come apart)
    // (where the chest puts it, before it comes forward; the chest turns toward the hands on the stick, CHEST_TURN)
    const shChest = FR.atRow(rows, FIGURE_BONE.chest, FIG_JOINT['uarm' + S]);
    check(`${what}: shoulder ${S} near the rig's`, d3(shChest, J[FR.RJ['sh' + S]]) < 0.75, fmt(d3(shChest, J[FR.RJ['sh' + S]])));
    check(`${what}: shoulder ${S} forward no further than it reaches`, d3(fj['sh' + S], shChest) < FR.ELBOW_TUNE.reach[FR.ELBOW_TUNE.reach.length - 1] * 1.05 + 1e-3, fmt(d3(fj['sh' + S], shChest)));
    check(`${what}: hip ${S} near the rig's`, d3(fj['hip' + S], J[FR.RJ['hip' + S]]) < 0.3, fmt(d3(fj['hip' + S], J[FR.RJ['hip' + S]])));
    // a hand on the stick closes round the shaft: the grip's hole on the shaft's line
    const st = FR.onStick(J, S);
    if (st) {
      stickHands++;
      // the hole the fingers close round, carried by the hand's row, against the shaft's line through the hand
      const G = FR.gripBind(S, HK, g['el' + S] ? g['el' + S].tilt : FR.GRIP_TILT);
      const hole = FR.atRow(rows, FIGURE_BONE['hand' + S], G.hole);
      const off = [hole[0] - st.at[0], hole[1] - st.at[1], hole[2] - st.at[2]];
      const along = off[0] * st.d[0] + off[1] * st.d[1] + off[2] * st.d[2];
      const perp = Math.hypot(off[0] - st.d[0] * along, off[1] - st.d[1] * along, off[2] - st.d[2] * along);
      check(`${what}: hand ${S} round the shaft`, perp < 2e-3, fmt(perp));
      // held as a player holds it (David's references, 2026-12-18): the thumb down the shaft toward the blade (up it,
      // on the top hand of a stick stood up: FR.STICK_TURN), the wrist not bent back or far to the side, the forearm
      // turned no further than a forearm turns, the elbow pointing where a shoulder can put it, and the arm not
      // through his sweater
      const thumb = FR.atRow(rows, FIGURE_BONE['hand' + S], G.hole.map((v, i) => v + G.yf[i] * 0.05));
      const down = (thumb[0] - hole[0]) * st.d[0] + (thumb[1] - hole[1]) * st.d[1] + (thumb[2] - hole[2]) * st.d[2] > 0;
      check(`${what}: thumb ${S} ${g[S] ? 'up the shaft' : 'toward the blade'}`, down !== !!g[S]);
      const e = g['el' + S];
      // (a goalie's grip is phase 4's)
      if (!b.rag && b.kind === 'skater') {
        const tw = forearmTwist(rows)[S], ro = FR.armRoll(rows)[S], cl = FR.armClip(rows)[S];
        // how far past a comfortable reach this arm is, the worst of its joints (radians; 0 inside them all)
        const past = Math.max(0, Math.abs(tw) - FR.ELBOW_TUNE.turnMax, FR.ELBOW_TUNE.roll[0] - ro, ro - FR.ELBOW_TUNE.roll[1], e ? e.ext - FR.WRIST.back : 0, e ? Math.abs(e.dev) - FR.WRIST.side : 0);
        const note = `${what} ${S}: twist ${(tw * 57.3).toFixed(0)} roll ${(ro * 57.3).toFixed(0)} wrist ${e ? (e.ext * 57.3).toFixed(0) + '/' + (e.dev * 57.3).toFixed(0) : '-'}`;
        // (a shot, a check or a punch forced on him swings the rig's hands where a carry never puts them, and the
        // arms don't always follow yet: those are counted, and held to what they are, ACT_SHARE)
        const acting = !!b.act || what.startsWith('act ');
        const tally = acting ? actReach : reach;
        tally.n++;
        if (past > PAST_EASE) tally.past.push(note);
        if (acting) { if (past >= FAR_PAST || cl >= FR.ELBOW_TUNE.clip) actReach.bad.push(note + ` in ${(cl * 100).toFixed(1)} cm`); }
        else check(`${what}: arm ${S} within a man's reach`, past < FAR_PAST, note);
        if (!acting) check(`${what}: arm ${S} outside his sweater`, cl < FR.ELBOW_TUNE.clip, `${(cl * 100).toFixed(1)} cm in`);
      }
    }
    // a skate's sole off the ice by about a skate's height when it's on the ice (the ankle low and the man up)
    if (!b.rag && J[FR.RJ['an' + S]][2] < 0.62 && b.kind !== 'goalie') {
      const z = FR.atRow(rows, FIGURE_BONE['foot' + S], SOLE)[2];
      check(`${what}: sole ${S} a skate's height off the ice`, z > 0.1 && z < 0.45, `${z.toFixed(2)} ft`);
    }
  }
  // the neck reaches the head, and the head is where the arena's goes
  const nH = FR.atRow(rows, FIGURE_BONE.neck, FIG_JOINT.head), hH = FR.atRow(rows, FIGURE_BONE.head, FIG_JOINT.head);
  check(`${what}: neck reaches the head`, d3(nH, hH) < 0.12, fmt(d3(nH, hH)));
  if (b.kind === 'skater' || b.kind === 'goalie') {
    const T = FR.torsoOf(J), [Sd, Uh, Fh] = T.head.F;
    const rec = headRecord(T.head.at, Fh, Sd, Uh, bodyOpts(W, b));
    if (rec.face.paint) {
      let worst = 0;
      for (const p of [[0, 1.6, 0.08], [0.07, 1.66, 0], [0, 1.75, -0.05], [-0.06, 1.55, 0.02]]) {
        const a = FR.atRow(rows, FIGURE_BONE.head, p), M = rec.M;
        const q = [0, 1, 2].map((i) => M[i] * p[0] + M[4 + i] * p[1] + M[8 + i] * p[2] + M[12 + i]);
        worst = Math.max(worst, d3(a, q));
      }
      check(`${what}: head where the arena's goes`, worst < 1e-3, fmt(worst));
    }
  }
}

// ── 1. a game, every man as he plays it ─────────────────────────────────────────────────────────────
{
  const W = createWorld(createIce(document), 'rink-figure-rig');
  createDirector(W, {});
  for (let i = 0; i < 120; i++) W.step(DT);
  for (let s = 0; s < 45 / DT; s++) {
    W.step(DT);
    if (s % 12) continue;
    for (const b of W.bodies()) judge(W, b, `game ${b.kind}`);
  }
}

// ── the grip doesn't flicker, through the game. (Measured here: the forced actions below jump from one pose
// straight into the next, and a hand that turns over across a jump is right to.)
{
  let worst = 0, flips = 0, n = 0;
  for (const g of grips.values()) { flips += g.flips; n += g.n; if (g.n > 30) worst = Math.max(worst, g.flips / g.n); }
  // (the top hand turns thumb up on a stick stood up and back, with room between so it doesn't flicker)
  check('a hand on the stick turns over rarely', flips <= 0.01 * n, `${flips} in ${n}`);
  check('a stick arm past a comfortable reach rarely', reach.past.length <= PAST_SHARE * reach.n, `${reach.past.length} of ${reach.n}: ${reach.past.slice(0, 3).join('; ')}`);
  // and a hand on the stick's elbow doesn't hop round from one frame to the next
  const hops = [...grips.values()].flatMap((g) => g.hops).sort((a, b) => a - b), p99 = hops[Math.floor(0.99 * (hops.length - 1))] || 0;
  check('an elbow on the stick moves smoothly', p99 < 0.25, `${p99.toFixed(2)} ft a frame at the 99th`);
  grips.clear();
}

// ── 2. every action the rig knows, forced on a man standing still ───────────────────────────────────
const ACTS = [...Object.keys(SHOTS), 'faceoff', 'celebrate', 'yank', 'sweep', 'stop', 'slump', 'shove', 'pull', 'crosscheck',
  'checkHip', 'checkElbow', 'block', 'receive', 'poke', 'hug', 'drink', 'break', 'brace', 'taunt', 'tap', 'stretch', 'stagger',
  'slash', 'rue', 'recover', 'punchL', 'punchR', 'jab', 'uppercut', 'hook'];
const GOALIE_ACTS = ['stack', 'bslide', 'rvh', 'cover', 'dive', 'stretch', 'block', 'drink', 'receive'];
{
  const W = createWorld(createIce(document), 'rink-figure-acts');
  for (let i = 0; i < 30; i++) W.step(1 / 60);
  const all = [...W.bodies()], m = all.find((b) => b.kind === 'skater'), gk = all.find((b) => b.kind === 'goalie');
  const foe = all.find((b) => b.kind === 'skater' && b !== m && b.side !== m.side);
  const run = (who, name, at, label) => {
    W.act(who, name, 0.8, null);
    for (let i = 0; i < 48; i++) {
      who.actT = at + i / 60;
      try { W.step(1 / 60); } catch { return; }
      who.x = at < 0 ? who.x : 100; who.y = 30; who.h = 0; who.vx = who.vy = 0;
      if (i % 4 === 0) { try { judge(W, who, label); } catch (e) { check(`${label}: rows built`, false, e.message); } }
    }
    who.act = null;
  };
  for (const a of ACTS) run(m, a, 0, `act ${a}`);
  // the fight: gloves and helmet off, the jersey over his head, punches at a man
  m.foe = foe; foe.foe = m;
  W.dropGloves(m, true);
  m.jerseyUp = 1;
  for (const a of ['punchR', 'punchL', 'jab', 'uppercut', 'hook']) run(m, a, 0, `fight ${a}`);
  m.jerseyUp = 0;
  if (gk) for (const a of GOALIE_ACTS) run(gk, a, 0, `goalie ${a}`);
  // knocked flat: a ragdoll, then getting up
  W.knock(m, [14, 2, 6], [6, 0, 2]);
  for (let i = 0; i < 240; i++) { W.step(DT); if (i % 6 === 0) judge(W, m, 'ragdoll'); }
  check('the knocked man was a ragdoll', ragFrames > 0, `${ragFrames} frames`);
}

// ── the forced actions' stick arms, counted through section 2
check('in the actions, a stick arm far past reach or through him no more than it was', actReach.bad.length <= ACT_SHARE * actReach.n, `${actReach.bad.length} of ${actReach.n}: ${actReach.bad.slice(0, 3).join('; ')}`);
console.log(`  stick arms: in play ${reach.past.length} of ${reach.n} past a comfortable reach; in the actions ${actReach.past.length} of ${actReach.n} past it, ${actReach.bad.length} far past or through him`);

// ── 3. hands were on sticks at all ─────────────────────────────────────────────────────────────────
check('hands were on sticks', stickHands > 100, `${stickHands}`);

// ── 4. his build off his weight ────────────────────────────────────────────────────────────────────
{
  const light = FR.rinkFigureFit({ mass: 0.86 }), heavy = FR.rinkFigureFit({ mass: 1.17 });
  check('a heavy man is heavier as the figure', heavy.weight > light.weight, `${light.weight} vs ${heavy.weight}`);
}

// ── 5. the arena: which men the figure takes, and the gear built round one (gl/arena-figures.js, arena-mesh.js
// buildBody with `o.figure`): his skates, gloves, helmet and stick, and none of his body or his sweater ────────────
{
  const M = await import(R + 'gl/arena-mesh.js');
  const { figureTakes } = await import(R + 'gl/arena-figures.js');
  const W = createWorld(createIce(document), 'arena-figures');
  createDirector(W, {});
  for (let i = 0; i < 400; i++) W.step(DT);
  const all = [...W.bodies()], sk = all.find((b) => b.kind === 'skater'), gk = all.find((b) => b.kind === 'goalie'), off = all.find((b) => b.kind !== 'skater' && b.kind !== 'goalie');
  const o = bodyOpts(W, sk);
  check('the figure takes a skater', figureTakes(o));
  check('not a goalie (phase 4)', !figureTakes(bodyOpts(W, gk)));
  if (off) check(`not an official or crew (${off.kind})`, !figureTakes(bodyOpts(W, off)));
  check('not a man with a limb off (phase 5)', !figureTakes({ ...o, missing: { armL: true } }));
  check('not a man with his jersey over his head (phase 5)', !figureTakes({ ...o, jerseyUp: 0.6 }));
  check('a man with his jersey only tugged', figureTakes({ ...o, jerseyUp: 0.2 }));
  check('not a man with his gloves dropped (phase 5)', !figureTakes({ ...o, gloves: false }));
  // (one rigOf a man: the rig eases against the last time it was asked)
  const J = W.rigOf(sk);
  for (const det of [0, 1, 2]) for (const face of ['visor', 'cage']) for (const helmet of [true, false]) for (const gloves of [true, false]) {
    const what = `gear round the figure, detail ${det}, ${face}, helmet ${helmet ? 'on' : 'off'}, gloves ${gloves ? 'on' : 'off'}`;
    const build = (figure) => {
      const d = M.createBatch(), t = M.createBatch(), oo = { ...o, detail: det, face, helmet, gloves, figure, heads: [] };
      M.buildBody(d, t, J, oo);
      return { d: d.n, t: t.n, heads: oo.heads.length, visor: !!oo._visor };
    };
    const old = build(false), fig = build(true);
    check(`${what}: no sweater`, fig.t === 0 && old.t > 0, `${fig.t} vs ${old.t}`);
    check(`${what}: no old head`, fig.heads === 0 && old.heads === 1, `${fig.heads}`);
    check(`${what}: the gear is built`, fig.d > 0 && fig.d < old.d, `${fig.d} of ${old.d}`);
    check(`${what}: the same visor`, fig.visor === old.visor);
    // in his kit the figure wears his skates, gloves and shell, so only the cage or visor and the stick are left here
    if (gloves) { const kit = build('kit'); check(`${what}: less built round a kitted figure`, kit.d > 0 && kit.d < fig.d, `${kit.d} of ${fig.d}`); check(`${what}: a kitted figure's visor`, kit.visor === old.visor); }
  }
}

// ── 6. the gear (figure-kits.js rink): built at every level with every head, nothing in it not a number, the pads
// standing the cloth off the body, the skate's steel on the ice, the helmet clear of the skull and close round it ──
{
  const { buildFigure, FIGURE_HATS } = await import(R + 'figure.js');
  const { FIGURE_KITS } = await import(R + 'figure-kits.js');
  const KIT = FIGURE_KITS.rink, H = FIGURE_HATS.shell.shell;
  const box = (F, name, test = () => true) => {
    const p = F.parts.find((q) => q.name === name);
    if (!p) return null;
    const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 };
    for (let v = p.v0; v < p.v0 + p.nv; v++) { const x = F.P[v * 3], y = F.P[v * 3 + 1], z = F.P[v * 3 + 2]; if (!test(x, y, z)) continue; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); b.z0 = Math.min(b.z0, z); b.z1 = Math.max(b.z1, z); }
    return b;
  };
  for (const level of ['hd', 'lite', 'crowd', 'far']) for (const head of [0, 1, 2, 3]) for (const build of ['lean', 'athletic', 'heavy']) {
    const F = buildFigure({ kit: 'rink', cut: 'padded', hat: 'shell', level, sculpt: true, head, build, weight: 0.5 });
    const plain = buildFigure({ cut: 'longsleeve', level, sculpt: true, head, build, weight: 0.5 });
    const what = `kit at ${level}, head ${head}, ${build}`;
    let bad = 0; for (const v of F.P) if (!Number.isFinite(v)) bad++;
    check(`${what}: every point a number`, bad === 0, `${bad}`);
    const names = new Set(F.parts.map((p) => p.name));
    for (const n of ['sockL', 'sockR', 'trouserL', 'top', 'sleeveL', 'skateL', 'shaftR', 'holderL', 'steelR', 'tongueL', 'cuffL', 'cuffRimR']) check(`${what}: has ${n}`, names.has(n));
    if (level === 'hd' || level === 'lite') for (const n of ['hat', 'lacesL', 'eyeletsR', 'gloveBackL', 'hatTrim']) check(`${what}: has ${n}`, names.has(n));
    // the pads square the shoulders and broaden the pants: wider than the same man in a long sleeve
    const sh = box(F, 'top', (x, y) => y > 1.36 && y < 1.42), sh0 = box(plain, 'top', (x, y) => y > 1.36 && y < 1.42);
    if (sh && sh0) check(`${what}: shoulder pads under the sweater`, sh.x1 - sh.x0 > sh0.x1 - sh0.x0 + 0.03, `${(sh.x1 - sh.x0).toFixed(3)} vs ${(sh0.x1 - sh0.x0).toFixed(3)}`);
    // the knee cup stands the sock out in front of the knee, past the shin guard below it
    const kn = box(F, 'sockL', (x, y) => y > 0.47 && y < 0.53), kn0 = box(F, 'sockL', (x, y) => y > 0.36 && y < 0.4);
    if (kn && kn0) check(`${what}: the knee cup under the sock`, kn.z1 > kn0.z1 + 0.015, `${kn.z1.toFixed(3)} vs ${kn0.z1.toFixed(3)}`);
    // the steel's edge at the ice, the boot's sole above it by the holder
    const st = box(F, 'steelL'), bt = box(F, 'skateL');
    if (st && bt) { check(`${what}: steel on the ice`, Math.abs(st.y0 - KIT.skate.ice) < 0.004, st.y0.toFixed(4)); check(`${what}: the holder under the boot`, bt.y0 - st.y0 > 0.07, (bt.y0 - st.y0).toFixed(3)); }
    // the shell clears the head and hair by at least a centimetre over the crown, and stands no more than 3 cm off it
    if (level === 'hd') {
      let worst = 0, gap = 1;
      const hat = box(F, 'hat'), sk = box(F, 'head', (x, y) => y > 1.6), hr = box(F, 'hair', (x, y) => y > 1.6);
      for (const p of F.parts) if (p.name === 'head' || p.name === 'hair') for (let v = p.v0; v < p.v0 + p.nv; v++) {
        const x = F.P[v * 3], y = F.P[v * 3 + 1], z = F.P[v * 3 + 2];
        if (y < 1.665) continue;
        worst = Math.max(worst, Math.hypot(x / H.r[0], (y - H.c[1]) / H.r[1], (z - H.c[2]) / H.r[2]));
      }
      check(`${what}: the shell clears the head`, worst < 0.93, worst.toFixed(3));
      const top = Math.max(sk.y1, hr?.y1 ?? 0), side = Math.max(sk.x1, hr?.x1 ?? 0);
      check(`${what}: the shell close over the crown`, hat.y1 - top < 0.032, (hat.y1 - top).toFixed(3));
      check(`${what}: the shell close at the sides`, hat.x1 - side < 0.032, (hat.x1 - side).toFixed(3));
      void gap;
    }
  }
}

if (fails.size) for (const [label, n] of fails) if (n > 3) console.log(`  … ${label}: ${n} in all`);
console.log(`rink-figure-rig: ${passes}/${passes + failures} passed · ${frames} poses (${ragFrames} ragdoll), ${stickHands} hands on sticks, ${flooredPoses} limbs held at LIMB_MIN`);
process.exit(failures ? 1 : 0);
