// Rinkside · the world. Bodies, the puck, the loose things and the building, stepped at
// 120 Hz. Nothing in here decides anything the broadcast reports: the sim on the server
// already decided every shot, goal, hit and fight, and the director (director.js) stages
// those. What this file does on its own is the hockey BETWEEN them.
//
// THE ICE IS NEVER STILL. A beat lands every ten to forty seconds, so between beats the
// world plays cosmetic hockey: the side with the puck carries it up, moves it around and
// cycles it down low; the other side forechecks, marks men and takes it back; pucks get
// dumped in and chased, rimmed round the boards and fought for along the wall. It NEVER
// shoots on goal and nobody scores from it, because shots are facts and only the sim has
// them. The director takes actors and the puck away from this when a beat needs them and
// hands them back when it's done.

import { TAU, V, clamp, lerp, angWrap, rng, hash, hyp, hyp3 } from './util.js';
import {
  RL, RW, RC, MID_Y, BOARD_H, GLASS_H, GOAL_X, BLUE_X, NET_HALF, NET_DEPTH, NET_H,
  insideRink, attackDir, panelAt, PANELS, PANEL_X0, PANEL_W,
} from './geo.js';
import { PLAN as ZPLAN, planAt, ZW, COND, AXLE, GATE_Y, GATE_OUT } from './zamboni.js';
import { moveGoalie } from './goalie.js';
import { flyPuck, goalieParts, skaterParts, setOf, GOALIE_PARTS, SKATER_PARTS } from './puck.js';
import { shotPlanner, diceAt } from './shot.js';
import { DT, G, skaterRig, skaterFeet, goalieRig, bladeWorld, bladeLocal, keepOut, makeRag, stepRag, makeLimb, stepLimb, SEVER, SHOTS, sweeps, cadence, releaseAt } from './rig.js';

// ── stickhandling ─────────────────────────────────────────────────────────────
// THE PUCK IS ITS OWN OBJECT. Welded to the blade it read as part of the man; a real
// carrier never holds it, he keeps TOUCHING it. Every so often his blade taps it toward
// where his hands want it next, and between touches it slides on its own with ice
// friction, so it runs ahead, drifts, and gets gathered back. The rig aims the blade at
// the puck (not the other way round), so the stick visibly chases and cups it.
//
// The touch rate is the style: quick little taps protecting it, rapid touches through a
// deke, long pushes and a chase flat out. Through a shot's wind-up there are no touches:
// the puck rides on at his speed and the blade comes through and strikes it.
// Returns true on a touch, so the caller can make the tick of it.
// `pocket(c)`, when given, is where the blade that's DRAWN has the puck (the rig's blade,
// which reaches for the puck): through a wind-up or a deke the puck rides that, so it's on
// the stick the viewer sees and not on a pattern a foot away from it.
// A shove landing on him (rig.js `hit`): pushed along the line from the man shoving, at `t`, chest high
function shoveOn(by, on, t, k) {
  const dx = on.x - by.x, dy = on.y - by.y, d = Math.hypot(dx, dy) || 1;
  on.hit = { at: t, d: [dx / d, dy / d, 0], k };
}

export function dribble(c, pk, T, dt, rand = Math.random, pocket = null) {
  const sp = hyp(c.vx || 0, c.vy || 0);
  const shooting = !!SHOTS[c.act];
  c.touchT = (c.touchT ?? 0) - dt;
  // never through his own skates: in his frame, push it back outside them
  {
    const ch = Math.cos(c.h), sn = Math.sin(c.h), dx = pk.x - c.x, dy = pk.y - c.y;
    const lu = dx * ch + dy * sn, lv = -dx * sn + dy * ch, [ku, kv] = keepOut(lu, lv, 0.15);
    if (ku !== lu || kv !== lv) {
      // eased out, a few inches a step, rather than jumped clear
      const tx = c.x + ku * ch - kv * sn, ty = c.y + ku * sn + kv * ch, dd = hyp(tx - pk.x, ty - pk.y), m = Math.min(1, 30 * dt / (dd || 1));
      pk.x += (tx - pk.x) * m; pk.y += (ty - pk.y) * m; pk.vx = lerp(pk.vx, c.vx || 0, 0.5); pk.vy = lerp(pk.vy, c.vy || 0, 0.5);
    }
  }
  const bw = bladeWorld(c, T, true);
  const d = hyp(pk.x - bw[0], pk.y - bw[1]);
  // THE LEASH. A carrier does not lose the puck on his own: it is only ever taken off him
  // (a poke, a rub-out, a hit) or let go (a pass, a shot). So however a touch lands, the
  // puck is drawn back softly if it strays past a short gap from where his blade is.
  // (a slapshot's puck sits right where the blade comes down; a sweep carries it, below)
  // THE CONTROL BUDGET. In the between-plays game (`c.ctl` set, 0 to 1: see `control` in
  // the sim) the leash is only as long as his hands are good, and a puck that gets past it
  // is gone: he's lost it (`c.lost`), and the play turns it loose. A play the director is
  // staging leaves `ctl` null and keeps the leash, because its puck goes where the facts say.
  const free = c.ctl != null && !shooting;
  const gap = shooting ? (sweeps(SHOTS[c.act]) ? 1.0 : 0.3) : (sp > 18 ? 1.9 : 1.2) * (free ? 0.8 + 0.5 * c.ctl : 1);
  if (free && d > gap + 0.6 + 1.6 * c.ctl) { c.lost = true; return false; }
  if (d > gap) {
    // (eased, and never faster than a hard pass: the puck slides back, it doesn't jump)
    const k = Math.min((1 - Math.exp(-dt * 14)) * (d - gap), 45 * dt) / d;
    pk.x += (bw[0] - pk.x) * k; pk.y += (bw[1] - pk.y) * k;
    pk.vx = lerp(pk.vx, c.vx || 0, k); pk.vy = lerp(pk.vy, c.vy || 0, k);
  }
  // cradled in the pocket and dragged with the blade
  const cradle = () => {
    // once it's in the pocket it rides exactly on the blade; from farther it's drawn in
    const on = (pocket && pocket(c)) || bw, dp = hyp(pk.x - on[0], pk.y - on[1]);
    const k = dp < 0.6 ? 1 : 1 - Math.exp(-dt * 40), nx = lerp(pk.x, on[0], k), ny = lerp(pk.y, on[1], k);
    pk.vx = (nx - pk.x) / dt + (c.vx || 0) * (1 - k); pk.vy = (ny - pk.y) / dt + (c.vy || 0) * (1 - k);
    pk.x = nx - pk.vx * dt; pk.y = ny - pk.vy * dt;          // the caller's integration step lands it on nx, ny
    c.touchT = 0.08;
    return false;
  };
  if (shooting) {
    // a wrist shot, a backhand or a pass carries it on the blade, back and through; a
    // slapshot leaves it on the ice, going on at his pace, where the blade will come down
    if (sweeps(SHOTS[c.act]) && d < 3) return cradle();
    pk.vx = lerp(pk.vx, c.vx || 0, 1 - Math.exp(-dt * 6)); pk.vy = lerp(pk.vy, c.vy || 0, 1 - Math.exp(-dt * 6));
    return false;
  }
  const deke = c.act === 'toedrag' || c.act === 'deke' || c.act === 'drag' || c.act === 'fake';
  if (deke && d < 3) {
    // through a deke it never leaves the blade
    return cradle();
  }
  const iv = deke ? 0.1 : c.protect ? 0.17 : sp > 21 ? 0.36 + rand() * 0.08 : 0.22 + rand() * 0.12;
  const reach = sp > 18 ? 3.2 : 2.4;
  if (c.touchT > 0 || d > reach) {
    // out of reach between touches: a carrier who has lost touch reaches for it
    if (d > reach && d < 6) { const k = 1 - Math.exp(-dt * 4); pk.vx += ((bw[0] - pk.x) * 2.5 + (c.vx || 0) - pk.vx) * k; pk.vy += ((bw[1] - pk.y) * 2.5 + (c.vy || 0) - pk.vy) * k; }
    return false;
  }
  // a touch: send it where the blade will be one interval from now. Predicted along the arc
  // he is skating, not a straight line, or a man carrying it round a curve at speed loses it.
  const tr = c.turnRate || 0, hF = c.h + tr * iv, hM = c.h + tr * iv * 0.5;
  const px = c.x + Math.cos(hM) * sp * iv, py = c.y + Math.sin(hM) * sp * iv;
  const [bu, bv] = bladeLocal(c, T + iv, true);
  let tx = px + bu * Math.cos(hF) - bv * Math.sin(hF), ty = py + bu * Math.sin(hF) + bv * Math.cos(hF);
  // (a touch is only as true as his control: off by more at speed, and more the less he has)
  if (free) { const err = (1 - c.ctl) * (0.35 + sp * 0.05); tx += (rand() - 0.5) * 2 * err; ty += (rand() - 0.5) * 2 * err; }
  pk.vx = (tx - pk.x) / iv; pk.vy = (ty - pk.y) / iv;
  if (sp > 21 && rand() < 0.3) pk.vz = 1.2;                // a push at speed lifts it a little
  pk.spin = (pk.spin || 0) + (rand() - 0.5) * 30;
  c.touchT = iv;
  return true;
}

// ── the passes ────────────────────────────────────────────────────────────────
// WHAT KIND OF PASS, AND HOW IT'S PLAYED. A pass is called one of these, by the booth for a
// staged rush (the kind rides on the touch's cue) or by the between-plays game:
//   short     the plain one, along the ice
//   drop      left for a man right behind him, soft, as he skates on
//   give      straight back to the man who just gave it to him (a give-and-go)
//   stretch   long up the ice, hard, led into the space ahead of a man going
//   slot      hard into the slot, from the wall, the corner or the point, for the shot
//   backhand  off the backhand, to his off side
//   saucer    lifted over a stick, to land flat
//   back, cross   back to the point, across the ice
// `passPlay` turns the call into the pose it's played with (a rig.js SHOTS key) and how hard
// it goes. Where the man is still decides what can be done: a drop called on a man who's got
// ahead of him is played as the pass that fits. A called backhand is always off the backhand
// (the director turns him to put the man on that side first). With no call, it's the pass that
// fits where the man is. `over` lifts a stretch or a
// slot pass over a stick in its lane (the booth's saucer is a call of its own).
// (which side of him a point is on, as his stick has it: + his forehand, - his backhand. A
// left shot carries his stick on his left, so a right shot's forehand is his right.)
export const stickSide = (b, x, y) => (-(x - b.x) * Math.sin(b.h) + (y - b.y) * Math.cos(b.h)) * (b.hand === 'R' ? -1 : 1);
export function passPlay(from, to, call, rand = Math.random, over = false) {
  const dx = to.x - from.x, dy = to.y - from.y, d = hyp(dx, dy);
  const lu = dx * Math.cos(from.h) + dy * Math.sin(from.h), fs = stickSide(from, to.x, to.y);
  // (a called drop goes to a man level with him as well as one behind: he's left it, not passed it)
  const behind = lu < (call === 'drop' ? 1 : -3);
  const pose = call === 'saucer' || (over && call !== 'drop') ? 'saucer'
    : call === 'backhand' ? 'backpass'
    : behind && d < (call === 'drop' ? 26 : 14) ? 'drop'
    : (fs < -4 && lu < 8) || behind ? 'backpass'
    : 'pass';
  // how hard, off how far it has to go (asked for as it's released, so the dice are thrown then)
  const spd = (dd = d) => pose === 'drop' ? clamp(dd * 1.8, 16, 28)
    : call === 'give' ? clamp(dd * 1.6 + 10, 28, 50)
    : call === 'stretch' ? 80 + rand() * 12
    : call === 'slot' ? 70 + rand() * 10
    : pose === 'saucer' ? 60 + rand() * 10
    : pose === 'backpass' ? 56 + rand() * 12
    : 64 + rand() * 14;
  return { pose, spd, lift: pose === 'saucer' ? 7 : 0 };
}

const SKINS = ['#e0b08c', '#c48d68', '#8f5e40', '#f0c9a8', '#a87454', '#6a4330', '#d9a27e'];
const HAIRS = ['#2a1c14', '#5a3a22', '#141210', '#8a6a3a', '#3b2a1e', '#c9b48a', '#6b2d16'];
const ROLE = ['LW', 'C', 'RW', 'LD', 'RD', 'F'];
// A MAN'S RATINGS COME OFF HIS NAME, as his hand does, so he plays the same way all season:
// skating (his legs), hands (keeping the puck), passing and checking, each 0 to 1 and
// bunched round the middle. A man with no name yet takes his body's. They shape only the
// between-plays game; what the broadcast reports is the server's.
export function ratingsFor(key) {
  const r = rng(hash('rt:' + key)), g = () => (r() + r() + r()) / 3;
  return { skate: g(), hands: g(), pass: g(), check: g() };
}

export function makeBody(kind, side, slot, seed) {
  const r = rng(seed);
  return {
    kind, side, slot, seed: seed % 997, role: ROLE[slot] || 'F',
    // which way he shoots: a named man's is his own (the director sets it with the name)
    hand: seed % 5 < 2 ? 'R' : 'L',
    x: 100, y: MID_Y, vx: 0, vy: 0, h: 0, phase: r(), amp: 0, effort: 0.4, crouch: 0.12,
    tx: 100, ty: MID_Y, maxV: 20, acc: 26, face: null,
    act: null, actT: 0, actDur: 1, actData: null,
    stick: kind === 'skater', gloves: kind !== 'official' && kind !== 'medic', helmet: kind !== 'medic',
    jerseyUp: 0, react: 0, reactSide: 0, duck: 0, rag: null, blend: null, stance: 0, guard: false, grab: null, foe: null, target: null,
    bleeding: 0, blood: 0, missing: {}, active: true, scripted: false, carrying: false,
    name: '', num: 0, skin: SKINS[(r() * SKINS.length) | 0], hair: HAIRS[(r() * HAIRS.length) | 0],
    // (today's league: about 85% in a visor, 10% veterans bare-faced, 5% in a cage; one draw, as it always was, so the
    // random sequence after it doesn't move)
    faceGear: ((q) => (q < 0.85 ? 'visor' : q < 0.95 ? 'bare' : 'cage'))(r()), cutAt: 0, lastFoot: null, sprayAt: 0, dark: 0,
    // goalies only
    bfly: 0, gloveW: 0, gloveTarget: null, netSide: side,
    // EVERY FIELD A BODY GETS LATER, DECLARED HERE IN ONE ORDER. The sim, the director and the
    // rig hang state on a man as they go (where he was a step ago, his eased blade, what he's
    // after); added as they came up, each man collected them in an order of his own and had a
    // hidden class of his own, so every hot function saw a dozen shapes and the optimiser kept
    // compiling them again (the rink smoke took about a third less CPU once they were declared).
    // Undefined until used, which reads exactly as a missing field does.
    x0: undefined, y0: undefined, idle: undefined, avoidAt: undefined, avoid: undefined, carve: undefined,
    accel: undefined, ampRate: undefined, hRate: undefined, turnRate: undefined, _va: undefined,
    bladeE: undefined, bladeM: undefined, bladeT: undefined, handE: undefined, handM: undefined, handT: undefined, lookE: undefined, lookT: undefined, feet: undefined, charging: undefined,
    protect: undefined, keep: undefined, defend: undefined, look: undefined, stopH: undefined, reachTo: undefined,
    touchT: undefined, puckAt: undefined, puckV: undefined, turnSfxAt: undefined, inReachAt: undefined, bladeOnAt: undefined,
    simFace: undefined, through: undefined, ring: undefined, fetchPrev: undefined, outAt: undefined,
    meetPass: undefined, chkAt: undefined, chkN: undefined, tussle: null, hold: undefined, down: undefined,
    fountain: undefined, shatterNext: undefined, holdOff: undefined, plant: undefined, track: undefined,
    gloveHold: undefined, actHold: undefined, bfE: undefined, bfT: undefined, backing: false, bumpAt: undefined,
    // (a goalie's answer to a shot, goalie.js, and his gear as the puck meets it, puck.js)
    cues: undefined, reach: undefined, block: undefined, blockW: 0, blockTarget: undefined, soft: undefined, parts0: undefined, parts: undefined, partsN: undefined,
    // (how he takes a shot, rig.js: his own way of it: `W.shotStyle`)
    shotVar: undefined,
    rt: ratingsFor(seed), ctl: null, shaky: 0, lost: false, bobbleAt: undefined, tryAt: undefined, beaten: undefined, escAt: undefined, stam: 1,
    // HOW HEAVY HE IS, against a league-average man of 1: about 175 to 235 lb, heavier the
    // more of a hitter he is. Contact trades momentum by it (`separate`, `battles`), and a big
    // man gets going and carves a little slower. From the seed, so no roll is moved.
    mass: 0.86 + 0.2 * ratingsFor(seed).check + ((seed * 37) % 11) / 100, pinAt: undefined, hitAt: undefined,
    hit: undefined, run: undefined, boxed: undefined, crew: undefined, punchMiss: undefined, _hd: undefined, _ch: undefined, _jT: undefined, _still: undefined,
  };
}

export function createWorld(ice, seedKey) {
  // THE SAME DICE ON EVERY SCREEN. Each beat of a broadcast carries `sync`, from the game's
  // seed and the beat's number, and the view reseeds this stream with it as the beat lands
  // (`W.reseed`), so everyone watching plays the same hockey after it. Where the men stood
  // when it landed is still each screen's own, so two pictures converge rather than match.
  let dice = rng(hash(seedKey || 'rink'));
  const rand = () => dice();
  // ⚠ COSMETICS DRAW FROM THEIR OWN DICE. Every rand() call moves the world's stream along, so
  // snow thrown off a skate from `rand` would reshuffle everything after it. The snow is in
  // W.spray, off `fxRand`, and nothing in the sim reads it.
  const fxRand = rng(hash('fx:' + (seedKey || 'rink')));
  // how a loose puck comes off what it hits: its own dice too, thrown again with each beat, so
  // a bounce is the same on every screen and moves nothing else
  let hops = rng(hash('hop:' + (seedKey || 'rink')));
  const W = {
    t: 0, rand, ice,
    reseed(n) { dice = rng(n >>> 0); hops = rng((n ^ 0x5bd1e995) >>> 0); },
    // (steps taken; and what the shots needed, for the gate: see shot.js)
    n: 0, advice: { shots: 0, missed: 0, cleared: 0, again: 0, ghosts: 0, guards: 0, late: 0 },
    team: { a: [], h: [] }, goalie: { a: null, h: null }, officials: [], extras: [],
    puck: { x: 100, y: MID_Y, z: 0, vx: 0, vy: 0, vz: 0, carrier: null, target: null, held: null, passT0: 0, inNet: null, owner: null, home: null, tail: null, drawn: null, drawn0: null, played: null,
      // (its turning, puck.js, and the shot it's on, if it's on one: `shoot`)
      rot: 0, spin: 0, tilt: 0, tum: 0, ax: 0, drag: 0, flight: null, from: null, fromT: -9 },
    parts: [], spray: [], debris: [], limbs: [], stretcher: null, zamboni: null, dryLapse: 0,
    flex: new Float32Array(PANELS), cracks: [], glassBlood: [], broken: new Set(),
    crowd: 0.15, gate: 0.7, doors: [0, 0], shake: 0, boardShake: 0, hitstop: 0, lamp: 0, lampSide: null, mourning: 0, dim: 0,
    banner: null, fight: null,
    // (what the live picture shows, as a renderer last drew it: the director asks whether a hit
    // was in it)
    view: null,
    cam: { mode: 'broadcast', focus: [100, MID_Y], zoom: 1, net: null },
    ev: [], script: null, puckScripted: false, allowGoal: false, frozen: false,
    amb: { poss: 'a', nextPass: 1.5, lastTurn: 0, holdUntil: 0, fore: { a: null, h: null }, heldBy: null, heldAt: 0, passTry: -9, gg: null },
    emit: () => {},
    kits: { a: null, h: null },
    pulled: { a: false, h: false },
  };

  // ── cast ────────────────────────────────────────────────────────────────────
  for (const side of ['a', 'h']) {
    // (six for the ice, five on and one for a pulled goalie, and two more bodies for the
    // penalty box: a man sat there keeps slot 6 or 7, director.js `sitInBox`)
    for (let i = 0; i < 8; i++) { const b = makeBody('skater', side, i, hash(`${side}${i}${seedKey}`)); b.active = i < 5; W.team[side].push(b); }
    const g = makeBody('goalie', side, 9, hash(`${side}g${seedKey}`));
    g.x = (side === 'a' ? GOAL_X[0] : GOAL_X[1]) + attackDir(side) * 3; g.y = MID_Y; g.h = side === 'a' ? 0 : Math.PI; g.stick = true;
    W.goalie[side] = g;
  }
  for (let i = 0; i < 2; i++) { const o = makeBody('official', 'o', i, hash(`off${i}${seedKey}`)); o.stick = false; o.maxV = 18; W.officials.push(o); }

  const skaters = () => [...W.team.a, ...W.team.h].filter((b) => b.active);
  // (a new list each time, since callers keep one; one pass, as it's asked for several times a step)
  const bodies = () => {
    const out = [], add = (b) => { if (b && b.active) out.push(b); };
    for (const b of W.team.a) add(b);
    for (const b of W.team.h) add(b);
    add(W.goalie.a); add(W.goalie.h);
    for (const b of W.officials) add(b);
    for (const b of W.extras) add(b);
    return out;
  };
  W.skaters = skaters;
  W.bodies = bodies;
  // (a man sat in the penalty box is drawn but isn't one of the men on the ice: director.js)
  W.mates = (side) => W.team[side].filter((b) => b.active && !b.boxed);

  // ── scheduling ──────────────────────────────────────────────────────────────
  W.schedule = (dt, fn) => { W.ev.push({ t: W.t + dt, fn }); W.ev.sort((a, b) => a.t - b.t); };
  W.clearSchedule = () => { W.ev = []; };
  W.act = (b, name, dur, data) => { b.act = name; b.actT = 0; b.actDur = dur; b.actData = data ?? null; };
  W.sfx = (key, opts) => W.emit('sfx', { key, ...(opts || {}) });

  // ── the puck ───────────────────────────────────────────────────────────────
  // ⚠ THE PUCK NEVER JUMPS TO A STICK, AND IT NEVER STEERS ITSELF TO ONE. Possession is
  // only ever taken within reach of the blade. Asked to hand it to a man it's farther from
  // than that, `give` collects instead: he goes and gets it (`pursue`), and possession passes
  // when his stick gets to it. A caller that knows the puck is at the stick already (the
  // shot's release, a tip, a catch) passes `force`; the carry leash is speed-capped, so even
  // then the puck slides the last inch rather than jumping.
  const REACH = 3.0;
  W.give = (b, force) => {
    const pk = W.puck;
    if (b && !force && !pk.hidden) {
      // nobody fishes a puck out of the net through the mesh: it's collected, out the mouth
      if (pk.inNet) { W.collect(b); return false; }
      const bw = bladeWorld(b, W.t, true);
      if (hyp(bw[0] - pk.x, bw[1] - pk.y) > REACH || pk.z > 1.2) { W.collect(b); return false; }
    }
    if (pk.carrier) pk.carrier.carrying = false;
    // (a man who was on his way to get it, and someone else got there first, goes back to
    // whatever he was doing)
    if (pk.home && pk.home !== b) endFetch(pk.home);
    pk.carrier = b; pk.target = null; pk.held = null; pk.inNet = null; pk.home = null; pk.played = null; pk.flight = null;
    if (b) {
      unface(b);
      b.touchT = 0.06; b.puckAt = [pk.x, pk.y]; b.puckV = [pk.vx - (b.vx || 0), pk.vy - (b.vy || 0)]; b.reachTo = null; endFetch(b);
      // the blade cushions it: whatever it came in at, it's going at his speed now
      if (!pk.hidden) { pk.vx = b.vx || 0; pk.vy = b.vy || 0; pk.vz = Math.min(pk.vz, 0); }
    }
    // Taken: his reception pose winds down now (its own ease-out, over about a tenth of a
    // second), so his blade goes with the puck rather than holding the pose a foot or two off it.
    if (b && b.act === 'receive' && b.actT < 0.82) { b.actT = 0.82; b.actDur = 0.12 / 0.18; }
    if (b) { b.carrying = true; pk.owner = b.side; if (b.kind === 'skater') W.amb.poss = b.side; }
    return true;
  };
  // A PUCK COMING TO A STICK CAN BE BOBBLED. In the between-plays game, a man taking a pass or
  // a loose puck cushions it only as well as his hands allow: it's harder the faster it comes
  // at him, from behind him or onto his backhand, off the ice, or with a man on him. Bobbled,
  // it kicks off his blade and he's a moment getting back to it. A staged play always takes it.
  W.take = (b) => {
    const pk = W.puck;
    if (W.puckScripted || W.frozen || b.scripted || b.kind !== 'skater' || pk.hidden || !b.rt) return W.give(b, true);
    if (W.t - (b.bobbleAt ?? -9) < 0.35) return false;
    const rx = pk.vx - (b.vx || 0), ry = pk.vy - (b.vy || 0), rel = hyp(rx, ry);
    const ch = Math.cos(b.h), sn = Math.sin(b.h);
    // (coming the way he faces is from behind him; across to the side his stick isn't on is
    // his backhand)
    const behind = rel > 1 ? clamp((rx * ch + ry * sn) / rel, 0, 1) : 0;
    const lat = rel > 1 ? (-rx * sn + ry * ch) / rel : 0, back = (b.hand === 'R' ? lat < -0.4 : lat > 0.4) ? 1 : 0;
    const opp = W.team[b.side === 'a' ? 'h' : 'a'];
    let near = 99; for (const o of opp) if (o.active && !o.rag) near = Math.min(near, hyp(o.x - b.x, o.y - b.y));
    const hard = clamp((rel - 22) / 60, 0, 0.6) + behind * 0.2 + back * 0.12 + (pk.z > 0.3 ? 0.12 : 0) + clamp((5 - near) / 5, 0, 1) * 0.15;
    const p = clamp(hard * (1.25 - b.rt.hands) - 0.04, 0, 0.6);
    if (rand() >= p) { const ok = W.give(b, true); if (ok) b.shaky = Math.max(b.shaky || 0, p * 0.6); return ok; }
    // off the blade: some of what it came in at, turned off to one side
    b.bobbleAt = W.t; b.shaky = Math.max(b.shaky || 0, 0.25);
    const k = 0.35 + rand() * 0.2, s = rand() < 0.5 ? -1 : 1;
    W.loose((b.vx || 0) * 0.7 + rx * k - ry * 0.3 * s, (b.vy || 0) * 0.7 + ry * k + rx * 0.3 * s, rand() < 0.3 ? 2 : 0);
    W.sfx('stick', { x: b.x });
    return false;
  };
  // A man goes and gets the puck. It goes on sliding however it was sliding: nothing pulls
  // it to him. He skates to where he'll meet it, whatever his script or his position asked
  // of him (see `pursue`), and has it when it's within reach of his stick. (The old second
  // argument, which let the puck slide to a man who stayed put, is gone: a puck that came
  // to a stick nobody had touched it with read as a magnet.)
  W.collect = (b) => {
    const pk = W.puck;
    if (!b) return;
    if (pk.carrier && pk.carrier !== b) { pk.carrier.carrying = false; pk.carrier.puckAt = null; pk.carrier = null; }
    if (pk.carrier === b) return;
    pk.target = null; pk.held = null;
    if (pk.home && pk.home !== b) endFetch(pk.home);
    pk.home = b; pk.homeT0 = W.t; b.bladeOnAt = null;
    if (b.scripted && !b.fetchPrev) b.fetchPrev = { tx: b.tx, ty: b.ty, maxV: b.maxV };
  };
  // THE SIM'S FACINGS ARE LENT. A man closing on a loose puck turns to it, and one waiting on
  // a pass opens up to it; once it's his, or he's stopped going for it, he faces his own way
  // again. (A facing somebody else has given him since is theirs to keep.)
  function lendFace(b, f) { b.face = f; b.simFace = f; }
  function unface(b) { if (b.simFace != null) { if (b.face === b.simFace) b.face = null; b.simFace = null; } }
  // nobody's going for it any more (the puck slides on as it was; a pass on its way to a man
  // still gets to him)
  W.uncollect = () => { const pk = W.puck; if (pk.home) { endFetch(pk.home); pk.home.inReachAt = null; pk.home = null; } };
  function endFetch(b) {
    if (b.fetchPrev) { b.tx = b.fetchPrev.tx; b.ty = b.fetchPrev.ty; b.maxV = b.fetchPrev.maxV; b.fetchPrev = null; }
    b.reachTo = null; unface(b);
  }
  W.loose = (vx, vy, vz = 0) => {
    const pk = W.puck;
    if (pk.carrier) { pk.carrier.carrying = false; pk.carrier.puckAt = null; }
    if (pk.home) { endFetch(pk.home); pk.home = null; }
    if (pk.target) unface(pk.target);
    // (whoever had it has just let it go: it leaves his stick, or his glove, it doesn't hit them)
    pk.from = pk.carrier || pk.held; pk.fromT = W.t;
    pk.carrier = null; pk.target = null; pk.held = null; pk.vx = vx; pk.vy = vy; pk.vz = vz; pk.drag = 0; pk.played = null; pk.flight = null;
  };
  // WHO PLAYED IT, for icing (the linesman, below): set by a pass or a dump in the
  // between-plays game and cleared by anything that touches it (W.loose, W.give). A play the
  // director is staging is the sim's, and is never iced.
  const playedBy = (b, kind) => (W.puckScripted || W.frozen || !b ? null : { side: b.side, x: W.puck.x, y: W.puck.y, kind, t: W.t });
  // Only a man with the puck on his stick can pass it. Asked to pass it from out of reach,
  // he collects it instead and the pass isn't made.
  W.pass = (from, to, spd = 70) => {
    const pk = W.puck;
    // (a goalie plays it out of his glove as well as off his stick)
    if (from && from.kind !== 'goalie' && pk.carrier !== from) { const bw = bladeWorld(from, W.t, true); if (hyp(bw[0] - pk.x, bw[1] - pk.y) > REACH) { W.collect(from); return false; } }
    // A short pass is a soft one, and one out of a goalie's glove is tossed down to the ice
    // in front of the man it's for: neither is fired at a man a stride away.
    const z0 = pk.z, d0 = hyp(to.x - pk.x, to.y - pk.y);
    spd = Math.min(spd, 16 + d0 * 3);
    if (z0 > 1) spd = Math.min(spd, Math.max(10, d0 * 2.5));
    W.loose(0, 0);
    // (to a man beside him, the goalie drops it at his feet, and he takes it off the ice)
    if (z0 > 1 && d0 < 4) { pk.vz = -2; W.collect(to); return true; }
    let tx = to.x, ty = to.y, hAt = to.h, slow = false;
    // (until it settles: for a man turning, each look moves the spot a good way)
    for (let i = 0; i < 8; i++) {
      const tx0 = tx, ty0 = ty;
      // led to where he'll be when it gets there: a man skating to a spot is going there,
      // speeding up as he goes, not on along the line he happens to be on now; and it gets
      // there a little later than its speed says, slowing on the ice the whole way
      const d = hyp(tx - pk.x, ty - pk.y), tt = flightT(d, spd), p = whereIn(to, tt);
      // to his stick, the way he'll be facing then: along his line if he's skating, or, nearly
      // stopped, toward the pass (he opens up to it), not however a stop or a turn has him
      // facing this instant
      const q = whereIn(to, Math.max(0, tt - 0.1)), v = hyp(p[0] - q[0], p[1] - q[1]) / 0.1;
      slow = to.face == null && v < 6;
      hAt = to.face != null ? to.face : !slow ? Math.atan2(p[1] - q[1], p[0] - q[0]) : Math.atan2(pk.y - p[1], pk.x - p[0]);
      // (and has to turn to it first: one there before he's round goes by his side, so it's
      // played no sooner than he can be facing it, as stepBody turns him, near enough)
      if (slow) {
        const turn = Math.abs(angWrap(hAt - to.h));
        const tTurn = turn > 0.73 ? (turn - 0.73) / 7 + 0.09 : turn > 0.3 ? Math.log(turn / 0.3) / 10 : 0;
        if (tt < tTurn) spd = Math.max(8, 0.35 * d / (1 - Math.exp(-0.35 * tTurn)));
      }
      const b = bladeLocal(to, W.t + tt, true), ch = Math.cos(hAt), sn = Math.sin(hAt);
      tx = p[0] + b[0] * ch - b[1] * sn; ty = p[1] + b[0] * sn + b[1] * ch;
      if (i > 2 && hyp(tx - tx0, ty - ty0) < 0.1) break;
    }
    const c = insideRink(tx, ty, 1.5); if (c) { tx = c.x; ty = c.y; }
    // Two men side by side: where his stick will be is about where the puck is, or the puck
    // is at his feet. It's handed over if his stick is at it already, or nudged across to his
    // stick where it is now.
    let d = hyp(tx - pk.x, ty - pk.y) || 1;
    if ((d < 1.5 || d0 < 2) && z0 < 1) {
      const bw = bladeWorld(to, W.t, true), db = hyp(bw[0] - pk.x, bw[1] - pk.y);
      if (to.stick && !to.rag && !to.blend && (db < 2.6 || inReach(to, pk.x, pk.y))) { W.give(to, true); W.sfx('receive'); return true; }
      tx = bw[0]; ty = bw[1]; d = db || 1; spd = Math.max(6, d * 3); slow = false;
    }
    if (slow) lendFace(to, hAt);
    pk.vx = (tx - pk.x) / d * spd; pk.vy = (ty - pk.y) / d * spd; pk.vz = z0 > 1 ? -6 : 0;
    pk.target = to; pk.passT0 = W.t; pk.passMin = Infinity; pk.played = playedBy(from, 'pass');
    W.sfx('pass');
    return true;
  };
  // How long a puck played at `spd` takes to go `d` along the ice, slowing as it goes
  // (stepPuck's friction). Barely getting there, it's a long time.
  const flightT = (d, spd, k = 0.35) => { const x = k * d / Math.max(1, spd); return x < 0.9 ? -Math.log(1 - x) / k : d / Math.max(1, spd) + 2; };
  // Where a man will be in `t` seconds: heading for his spot (`tx, ty`) at up to `maxV`,
  // getting there from the speed he has at his acceleration, and easing up over the last
  // stretch as stepBody has him do (his speed 1.8 times what's left), unless he's going
  // through it. (A man with no spot to go to goes on as he's going.)
  // (his way there a sixtieth at a time, kept while he and his spot are as they were: a pass asks
  // for a couple of seconds of it at once)
  const WALK = { m: null, k: new Float64Array(8), n: 0, xy: new Float64Array(2 * 181), vx: 0, vy: 0, carve: 0 };
  function walkOut(m, t) {
    const w = WALK, k = w.k, thr = m.through > W.t ? m.through - W.t : 0, h = 1 / 60;
    if (w.m !== m || k[0] !== m.x || k[1] !== m.y || k[2] !== m.vx || k[3] !== m.vy || k[4] !== m.tx || k[5] !== m.ty || k[6] !== m.maxV || k[7] !== thr) {
      w.m = m; k[0] = m.x; k[1] = m.y; k[2] = m.vx; k[3] = m.vy; k[4] = m.tx; k[5] = m.ty; k[6] = m.maxV; k[7] = thr;
      w.n = 0; w.xy[0] = m.x; w.xy[1] = m.y; w.vx = m.vx || 0; w.vy = m.vy || 0; w.carve = m.carve || 0;
    }
    const f = clamp(t / h, 0, 180), last = Math.min(180, Math.ceil(f)), vm = m.maxV || 20;
    while (w.n < last) {
      const i = w.n * 2, x = w.xy[i], y = w.xy[i + 1], dx = m.tx - x, dy = m.ty - y, d = hyp(dx, dy);
      skate(w.vx, w.vy, d > 0.01 ? dx / d : 0, d > 0.01 ? dy / d : 0, thr > 0 ? vm : Math.min(vm, d * 1.8), m.acc || 26, h, 1, 1, w.carve);
      w.vx = SK[0]; w.vy = SK[1]; w.carve = SK[2]; w.xy[i + 2] = x + w.vx * h; w.xy[i + 3] = y + w.vy * h; w.n++;
    }
    const a = Math.floor(f), b = Math.min(last, a + 1), u = f - a;
    return [lerp(w.xy[a * 2], w.xy[b * 2], u), lerp(w.xy[a * 2 + 1], w.xy[b * 2 + 1], u)];
  }
  function whereIn(m, t) {
    const dx = m.tx - m.x, dy = m.ty - m.y, d = hyp(dx, dy);
    if (!Number.isFinite(d) || d < 0.5) return [m.x + (m.vx || 0) * t * 0.3, m.y + (m.vy || 0) * t * 0.3];
    const vp = ((m.vx || 0) * dx + (m.vy || 0) * dy) / d, v0 = Math.max(0, vp), vm = Math.max(v0, m.maxV || 20), a = m.acc || 26;
    // Turning, slowing, going the other way or drifting across, he's walked there as stepBody skates him:
    // reckoned as if he'd spin on the spot, he was up to seven feet from where a pass was led.
    const lat = (-(m.vx || 0) * dy + (m.vy || 0) * dx) / d;
    if (vp < -1 || lat > 2 || lat < -2 || vp > (m.maxV || 20) + 1) return walkOut(m, t);
    const rB = m.through > W.t ? 0 : Math.min(d, vm / 1.8), run = d - rB;
    const tUp = (vm - v0) / a, sUp = (v0 + vm) / 2 * tUp;
    // (the part at speed: up to his top speed and on at it, or not even that far)
    const tRun = sUp >= run ? (-v0 + Math.sqrt(v0 * v0 + 2 * a * run)) / a : tUp + (run - sUp) / vm;
    const s = t > tRun ? d - rB * Math.exp(-1.8 * (t - tRun)) : t <= tUp ? v0 * t + a * t * t / 2 : sUp + vm * (t - tUp);
    const k = Math.min(1, s / d);
    return [m.x + dx * k, m.y + dy * k];
  }
  // How soon a man flat out can be at (x, y), from the speed he has toward it (going the other
  // way, he has to stop first).
  function reachIn(m, x, y) {
    const dx = x - m.x, dy = y - m.y, d = hyp(dx, dy);
    if (d < 0.01) return 0;
    const a = m.acc || 26, vm = 24, v0 = clamp(((m.vx || 0) * dx + (m.vy || 0) * dy) / d, -vm, vm), v = Math.max(0, v0);
    const tUp = (vm - v) / a, sUp = (v + vm) / 2 * tUp;
    return (v0 < 0 ? -v0 / a : 0) + (sUp >= d ? (-v + Math.sqrt(v * v + 2 * a * d)) / a : tUp + (d - sUp) / vm);
  }
  // A shot leaves a light tail behind it, brightest on a snap shot.
  const TAIL = { snap: 1, slap: 0.75, onetimer: 0.7, wrist: 0.5, tip: 0.45, backhand: 0.4, wrap: 0.35 };
  // A SHOT IS A RELEASE, AND THAT'S ALL IT IS: which way, how hard, how much lift and how it's
  // spinning as it leaves the blade. `plan` (shot.js) is a release that was tried first in the
  // same physics, and the goalie's answer to it (`cues`), set going on him here; without one it's
  // struck at `tgt` and whatever's in the way is in the way. Returns how long it should take.
  W.shoot = (from, tgt, spd, type, plan = null) => {
    const pk = W.puck;
    W.loose(0, 0);
    pk.from = from; pk.z = Math.max(pk.z, 0.05);
    pk.tail = { t0: W.t, k: TAIL[type] ?? 0.5, pts: [] };
    // (off the heel to the toe: it leaves flat and spinning hard, and a slapshot flutters)
    pk.spin = (from && from.hand === 'R' ? -1 : 1) * (type === 'tip' ? 12 : type === 'backhand' ? -45 : 70); pk.tilt = 0; pk.tum = 0;
    let tt;
    if (plan) {
      pk.vx = plan.v[0]; pk.vy = plan.v[1]; pk.vz = plan.v[2]; pk.tum = plan.tum || 0; tt = plan.tt;
      const g = W.goalie[plan.def];
      if (g && g.active && !g.rag) { g.scripted = true; g.tx = g.x; g.ty = g.y; g.cues = plan.cues.map((c) => ({ ...c })).sort((a, b) => a.t - b.t); g.soft = plan.soft; if (!g.cues.length) g.cues = null; }
      pk.flight = { t0: W.t, by: from, type, def: plan.def, kind: plan.kind, seed: plan.seed, dice: diceAt(plan.seed), plan, contacts: plan.contacts, n: 0, ghosts: plan.ghosts || null, tries: 0, decided: false };
    } else {
      const d = hyp(tgt[0] - pk.x, tgt[1] - pk.y) || 1; tt = d / spd;
      // (lifted no higher than a shot is: from a long way out, slowly, it would have to be lobbed
      // over the glass to come down on its spot, so it comes in low and slides the rest)
      pk.vx = (tgt[0] - pk.x) / d * spd; pk.vy = (tgt[1] - pk.y) / d * spd; pk.vz = Math.min(16, (tgt[2] - pk.z) / tt + (G / 2) * tt);
      pk.flight = { t0: W.t, by: from, type, def: null, kind: null, seed: 0, dice: hops, plan: null, contacts: null, n: 0, ghosts: null, tries: 0, decided: false };
    }
    // the ice it takes with it, and the bang of it
    const sp = hyp(pk.vx, pk.vy), hard = clamp((sp - 60) / 60, 0, 1);
    W.burst('spray', pk.x, pk.y, 0.2, 8, 5, [0, 0, 2]);
    if (type === 'slap' || type === 'onetimer') W.chips(pk.x, pk.y, pk.vx / sp, pk.vy / sp, 10 + Math.round(hard * 12));
    W.crowd = Math.max(W.crowd, 0.5 + 0.2 * hard);
    return tt;
  };
  // A loose puck that should come to rest near (x, y): more drag on it until it does.
  W.settleAt = (x, y) => { const pk = W.puck, d = hyp(x - pk.x, y - pk.y), v = hyp(pk.vx, pk.vy); pk.drag = clamp(v / Math.max(3, d), 0.35, 4); };
  W.dumpTo = (from, x, y, spd = 62) => {
    const pk = W.puck;
    W.loose(0, 0);
    const d = hyp(x - pk.x, y - pk.y) || 1;
    pk.vx = (x - pk.x) / d * spd; pk.vy = (y - pk.y) / d * spd; pk.vz = 3;
    // it's put in to a spot, not down the length of the rink: the boards and the snow bleed
    // its speed so it settles about where it was aimed, where the man chasing it can get it.
    // (Only on the ice: it's lifted, and the 10 ft or so it flies first has no drag on it.
    // Settled as if it slid the whole way, every dump came to rest 10 ft past its spot, and a
    // dump the sim put in to the slot went round the back of the net, three seconds of chase.)
    const tAir = (pk.vz + Math.sqrt(pk.vz * pk.vz + 2 * G * Math.max(0, pk.z))) / G;
    pk.drag = clamp(spd / Math.max(3, d - spd * tAir), 0.35, 4);
    pk.played = playedBy(from, 'dump');
    W.sfx('shot', { soft: true });
  };

  // HOW HE TAKES IT. Every man has his own way of shooting (his seed) and no two shots are the
  // same: how far he takes it back, how hard he leans on it, whether he goes down on a knee,
  // kicks his back leg up or falls away from it (rig.js reads it off `shotVar`).
  W.shotStyle = (b, T, r) => {
    const own = ((b.seed >>> 3) % 97) / 97, q = r(), sp = hyp(b.vx, b.vy);
    const big = T === 'slap' || T === 'onetimer';
    b.shotVar = {
      act: T, strike: null, load: 0.8 + 0.4 * own + 0.15 * (q - 0.5), drive: 0.75 + 0.5 * r(),
      knee: T === 'onetimer' ? (q < 0.6 ? 1 : 0) : T === 'slap' ? (q < 0.22 ? 1 : 0) : 0,
      kick: !big && sp > 5 && q < 0.6 ? 0.6 + 0.4 * r() : 0,
      fade: !big && q > 0.8 ? 1 : 0, high: r(),
    };
  };

  // ── nets, for a puck on somebody's stick: a box behind each goal line it's kept out of, or
  //    drawn out of. A puck nobody has meets the posts and the twine themselves (puck.js), and
  //    only goes in when the director has opened the net for a goal the sim scored. ─────────
  const NETS = [{ side: 'a', gx: GOAL_X[0], dir: -1 }, { side: 'h', gx: GOAL_X[1], dir: 1 }];
  W.netBulge = { a: 0, h: 0 };
  // where the twine was last hit, how hard, and from which side (gl/arena-mesh.js buildNet)
  W.netDent = { a: { k: 0, x: 0, y: 0, z: 1, s: 1, t: 0, gx: GOAL_X[0] }, h: { k: 0, x: 0, y: 0, z: 1, s: 1, t: 0, gx: GOAL_X[1] } };
  function puckNets(pk) {
    for (const n of NETS) {
      const x0 = Math.min(n.gx, n.gx + n.dir * NET_DEPTH), x1 = Math.max(n.gx, n.gx + n.dir * NET_DEPTH);
      const y0 = MID_Y - NET_HALF, y1 = MID_Y + NET_HALF;
      if (pk.inNet === n.side) {
        // being collected, it comes back out through the mouth, and is out once it's past it
        if (pk.home && (pk.x - n.gx) * n.dir < 0) { pk.inNet = null; continue; }
        let lo = x0 + 0.15, hi = x1 - 0.15;
        if (pk.home) { if (n.dir > 0) lo = -Infinity; else hi = Infinity; }
        // inside: stop against the mesh
        const bx = clamp(pk.x, lo, hi), by = clamp(pk.y, y0 + 0.15, y1 - 0.15);
        if (bx !== pk.x || by !== pk.y) { pk.x = bx; pk.y = by; pk.vx *= -0.15; pk.vy *= -0.15; W.netBulge[n.side] = 1; }
        pk.z = Math.min(pk.z, NET_H - 0.3);
        continue;
      }
      const inside = pk.x > x0 - 0.2 && pk.x < x1 + 0.2 && pk.y > y0 - 0.2 && pk.y < y1 + 0.2;
      if (!inside) continue;
      // a puck coming down on the net bounces off the roof rather than dropping inside it
      if ((pk.lz ?? pk.z) > NET_H + 0.2) { if (pk.z < NET_H + 0.2 && pk.vz < 0) { pk.z = NET_H + 0.2; pk.vz = -pk.vz * 0.3; W.netBulge[n.side] = 0.4; } continue; }
      // it came in through the mouth if, a step ago, it was still on the ice side of the line
      const fromMouth = ((pk.lx ?? pk.x) - n.gx) * n.dir < 0.3 && pk.vx * n.dir > 0;
      if (fromMouth && W.allowGoal === n.side) { pk.inNet = n.side; W.netBulge[n.side] = 1; W.emit('goalIn', { side: n.side }); continue; }
      // the frame and the mesh push it back out the way it came
      // (out through whichever face it's nearest, so a puck nudged in at the front comes
      // back out the front rather than appearing behind the net)
      const back = n.dir > 0 ? x1 : x0, lx = pk.lx ?? pk.x, ly = pk.ly ?? pk.y;
      let dF = Math.abs(pk.x - n.gx), dB = Math.abs(pk.x - back), dS = NET_HALF - Math.abs(pk.y - MID_Y);
      // the face it came through, judged from where it was a step ago, wins
      if ((lx - n.gx) * n.dir < 0) dF = -1; else if ((lx - back) * n.dir > 0) dB = -1; else if (Math.abs(ly - MID_Y) > NET_HALF) dS = -1;
      if (fromMouth || (dF <= dB && dF <= dS)) { pk.vx = -pk.vx * 0.35; pk.x = n.gx - n.dir * 0.3; }
      else if (dS <= dB) { pk.vy = -pk.vy * 0.5; pk.y = pk.y > MID_Y ? y1 + 0.3 : y0 - 0.3; }
      else { pk.vx = -pk.vx * 0.5; pk.x = n.dir > 0 ? x1 + 0.3 : x0 - 0.3; }
    }
  }
  // The pocket of the blade that's drawn: the rig's heel, a puck's width out from him. (The
  // rig keeps its eased blade on the body against the instant, so asking here and drawing
  // the same instant later agree.)
  function pocketOf(c) {
    const J = skaterRig(c, W.t), h = J && J[19];
    if (!h) return null;
    const dx = h[0] - c.x, dy = h[1] - c.y, d = hyp(dx, dy) || 1;
    return [h[0] + dx / d * 0.12, h[1] + dy / d * 0.12];
  }
  // ── a puck nobody has ─────────────────────────────────────────────────────
  // What's near enough to it to be hit, as shapes, and one step of its flight through them.
  // Goalies always are. Skaters are when it's a shot, or when it's going at them fast enough that
  // they aren't playing it: one sliding by a man's skates, or on its way to his stick, is his to
  // play, and a pass the director called has to get there (it went between them).
  const E = { sets: [], nets: null, open: false, dice: null, hit: puckHit, meet: puckMeets, catches: (s) => { const F = W.puck.flight; return F ? !!(F.plan && F.plan.catches) : W.puck.z > 0.6 && !W.puckScripted && hyp(W.puck.vx, W.puck.vy) > 20; } };
  W.partsOf = (g) => {
    if (g.partsN !== W.n) {
      const J = goalieRig(g, W.t), next = g.partsN === W.n - 1 ? g.parts0 : null;
      if (next) g.parts0 = g.parts;
      g.parts = goalieParts(J, next || undefined);
      if (!next) g.parts0 = g.parts.slice();
      g.partsN = W.n;
    }
    return g;
  };
  // In his net and minding it: on his feet or his knees, stick or no stick, and not in a fight.
  W.minding = (g) => !!g && g.active && !g.rag && !(g.foe && !g.stick);
  function flyLoose(dt) {
    const pk = W.puck, F = pk.flight, sp = hyp(pk.vx, pk.vy);
    E.sets.length = 0; E.nets = W.nets; E.open = W.allowGoal || false; E.dice = F ? F.dice : hops;
    if (!pk.hidden) {
      for (const side of ['a', 'h']) {
        const g = W.goalie[side];
        if (!W.minding(g) || (pk.from === g && W.t - pk.fromT < 0.6) || pk.home === g || pk.target === g) continue;
        // (a shot's goalie is worked out from the moment it's struck, as shot.js did)
        if (!(F && F.def === side) && hyp(pk.x - g.x, pk.y - g.y) > 8) continue;
        // (nor a pass, which is somebody's: it goes by him)
        if (!F && pk.target) continue;
        W.partsOf(g);
        const s = setOf(g, GOALIE_PARTS, g.parts0, g.parts, g.x, g.y, 5); s.soft = g.soft; E.sets.push(s);
      }
      if (F && F.thru) { /* (a shot meant for a stick in front: it goes between them) */ }
      else if ((F && sp > 12) || (sp > 16 && !(W.puckScripted && pk.target))) for (const m of onIce || bodies()) {
        if (m.kind !== 'skater' || m === pk.home || m === pk.target || (m === pk.from && W.t - pk.fromT < 0.45) || hyp(pk.x - m.x, pk.y - m.y) > 4 + sp * dt) continue;
        const P = skaterParts(skaterRig(m, W.t)), s = setOf(m, SKATER_PARTS, P, P, m.x, m.y, 4);
        s.ox0 = (m.x0 ?? m.x) - m.x; s.oy0 = (m.y0 ?? m.y) - m.y; E.sets.push(s);
      }
    }
    // LODGED. One come to rest up on somebody, against the goalie's back on the line, slips down off
    // him in under half a second. (It was held there on his shoulders, three feet up, until the next
    // play took it.)
    if (pk.z < 0.25 || sp > 12) pk.perch = 0;
    else if (hyp(sp, pk.vz) < 5) pk.perch = (pk.perch || 0) + dt;
    // (or balanced on the bar, it tips off it, out in front)
    if (pk.perch > 0.4) { E.sets.length = 0; if (sp < 0.5) pk.vx += pk.x < RL / 2 ? 1 : -1; }
    flyPuck(pk, dt, E);
    // (a shot's a shot until somebody has it or it's run out of go)
    if (pk.flight && pk.flight === F && W.t - F.t0 > 0.6 && hyp(pk.vx, pk.vy) < 10 && pk.z < 0.3) pk.flight = null;
  }
  // A shot about to hit somebody: is it the hit it was picked for? If not, shot.js looks at how
  // it could come off him, and at worst it gets by.
  function puckMeets(set, part, p, come) {
    const F = W.puck.flight;
    if (!F || !F.plan) return true;
    const ok = W.shotMeets(F, set.who, part, come);
    // (the way it's to come off him was picked with dice of its own, and it's those it comes off with)
    E.dice = F.dice;
    return ok;
  }
  function hitSound(h) {
    const pk = W.puck, o = { x: h.x, y: h.y, speed: h.speed };
    if (h.cls === 'boards' || h.cls === 'glass') {
      if (h.speed > 18) { W.sfx(h.cls, { puck: true, ...o }); W.boardShake = Math.max(W.boardShake, Math.min(0.6, h.speed / 110)); }
      if (h.speed > 30 && h.z < 0.5) W.ice.puckMark(h.x, h.y, -h.nx, -h.ny);
      if (h.cls === 'glass' && h.speed > 45) { const i = panelAt(h.x); if (h.y > RW / 2) W.flex[i] = Math.max(W.flex[i], Math.min(1, h.speed / 130)); }
      return;
    }
    if (h.speed < 9) return;
    if (h.cls === 'post' || h.cls === 'bar') { W.sfx(h.speed > 20 ? 'post' : 'stick', o); if (h.speed > 30) { W.chips(h.x, h.y, h.nx, h.ny, 6, h.z); W.shake = Math.max(W.shake, Math.min(0.35, h.speed / 260)); } }
    else if (h.cls === 'mesh') W.sfx('net', { ...o, soft: true });
    else if (h.cls === 'glove') W.sfx('glove', o);
    else if (h.cls === 'pad' || h.cls === 'blocker') W.sfx('pad', o);
    else if (h.cls === 'chest' || h.cls === 'arm' || h.cls === 'thigh') W.sfx('chest', o);
    else if (h.cls === 'mask') { W.sfx('mask', o); W.crowd = Math.max(W.crowd, 0.8); }
    else if (h.cls === 'leg' || h.cls === 'body' || h.cls === 'head') W.sfx('block', o);
    else W.sfx('stick', o);
  }
  function puckHit(h) {
    const pk = W.puck, F = pk.flight;
    h.flight = F;
    if (h.cls === 'goal') { W.netBulge[h.part] = 1; W.emit('goalIn', { side: h.part }); W.emit('puckHit', h); return; }
    if (h.cls === 'guard') W.advice.guards++;
    // (a blade laid on a puck sliding by knocks it along the ice: only a shot is tipped up. Off the
    // curve of it a loose one went twelve feet up and came down at the other end.)
    if (h.cls === 'blade' && !(F && F.plan) && pk.vz > 0) pk.vz = Math.min(3, pk.vz * 0.25);
    // (off the iron or the boards, how it ends is settled: what it does next is its own affair)
    if (F && !h.who && h.cls !== 'guard') F.decided = true;
    if (h.cls === 'net' || h.cls === 'mesh') {
      // the twine gives where it was hit
      const k = clamp(h.speed / 70, 0.1, 1), D = W.netDent[h.part];
      if (k >= D.k * 0.8) { D.k = k; D.t = W.t; D.gx = h.part === 'a' ? GOAL_X[0] : GOAL_X[1]; D.y = h.y - MID_Y; D.z = h.z; D.x = h.x; D.s = h.cls === 'net' ? 1 : -1; }
      W.netBulge[h.part] = Math.max(W.netBulge[h.part], h.cls === 'net' ? k : k * 0.4);
    }
    // (carried along on a pad or a blocker that's still moving, it's one hit, not one a look)
    const last = pk.lastHit, again = h.who && last && last.who === h.who && last.part === h.part && W.t - last.t < 0.06 && !h.caught;
    pk.lastHit = h.who ? { who: h.who, part: h.part, t: W.t } : null;
    if (again) return;
    hitSound(h);
    if (h.who && h.who.kind === 'skater' && h.speed > 45) { h.who.react = Math.max(h.who.react || 0, Math.min(0.7, h.speed / 160)); }
    if (h.caught) { const g = h.who; pk.held = g; pk.flight = null; pk.tilt = pk.tum = 0; g.gloveW = 1; g.gloveHold = true; g.reach = null; g.gloveTarget = g.gloveTarget || [h.x, h.y, h.z]; if (!W.puckScripted) W.amb.holdUntil = W.t + 1.2; }
    W.emit('puckHit', h);
  }
  // chips of ice (or paint off the iron) thrown the way it went: a picture, off its own dice
  W.chips = (x, y, nx, ny, n, z = 0.1) => {
    // (small, quick and heavy: a crackle of bits, not the snow a stop throws up)
    for (let i = 0; i < n * 2; i++) {
      const v = 8 + fxRand() * 24, a = (fxRand() - 0.5) * 1.6, c = Math.cos(a), s = Math.sin(a);
      W.spray.push({ type: 'spray', chip: true, x, y, z, vx: (nx * c - ny * s) * v, vy: (nx * s + ny * c) * v, vz: (fxRand() - 0.25) * 11, life: 0, max: 0.2 + fxRand() * 0.35, size: 0.02 + fxRand() * 0.04 });
    }
  };

  function stepPuck(dt) {
    const pk = W.puck;
    if (pk.held) {
      // In a hand: the goalie's glove, or a linesman's right hand while he carries it to a
      // dot. Glided there if it isn't already, then held. A linesman who has left the ice
      // has it in his pocket.
      const hb = pk.held, J = hb.kind === 'goalie' ? goalieRig(hb, W.t) : skaterRig(hb, W.t), hnd = hb.kind === 'goalie' ? J[6] : J[9];
      const d = hyp3(hnd[0] - pk.x, hnd[1] - pk.y, hnd[2] - pk.z), pocket = pk.hidden;
      // (out of sight it's simply where his hand is, so he comes back on with it in his hand)
      const k = d > 0.5 && !pocket ? Math.min(1 - Math.exp(-dt * 10), 70 * dt / d) : 1;
      pk.x += (hnd[0] - pk.x) * k; pk.y += (hnd[1] - pk.y) * k; pk.z += (hnd[2] - pk.z) * k; pk.vx = pk.vy = pk.vz = 0;
      pk.tail = null;
      if (hb.kind === 'official') pk.hidden = !hb.active;
      if (pk.home) { endFetch(pk.home); pk.home = null; }
      return;
    }
    if (pk.home && !pk.carrier) {
      const h = pk.home;
      if (!h.active || h.rag || !h.stick) { endFetch(h); pk.home = null; }
      else if (pk.inNet) {
        // in the net, his stick reaches in through the mouth and draws it out, once he's
        // standing at it (the blade is on it the whole way: it's the stick moving it)
        const net = NETS.find((q) => q.side === pk.inNet), mx = net.gx - net.dir * 1.2;
        if (hyp(h.x - mx, h.y - MID_Y) < 6) {
          h.reachTo = [pk.x, pk.y];
          const dx = mx - net.dir * 1.5 - pk.x, dy = MID_Y - pk.y, d = hyp(dx, dy) || 1e-6, k = 1 - Math.exp(-dt * 8);
          pk.vx += (dx / d * Math.min(9, d * 3) - pk.vx) * k; pk.vy += (dy / d * Math.min(9, d * 3) - pk.vy) * k;
        }
      } else if (pk.z < 0.8 && (inReach(h, pk.x, pk.y) || hyp(pk.x - h.x, pk.y - h.y) < 1.4)) {
        // within reach of his stick: the blade goes out to it, and once it's had a moment to
        // get there he has it (one going by him quickly he takes as it comes, as he would a
        // pass: it's through his reach before a moment's gone)
        // (or at his skates, kicked up to his stick as a pass into his feet is: a man who'd
        // skated onto it turned to it, swung his blade round, and the blade's drag walked it
        // round his feet for seconds)
        if (h.inReachAt == null) h.inReachAt = W.t;
        h.outAt = null;
        h.reachTo = [pk.x, pk.y];
        // (not while he's still digging for it with a man on him: `holdOff`, a battle)
        const rel = hyp(pk.vx - (h.vx || 0), pk.vy - (h.vy || 0));
        if ((W.t - h.inReachAt > 0.08 || rel > 12) && !(h.holdOff > W.t)) { h.inReachAt = null; if (W.take(h)) W.sfx('receive'); }
      } else {
        // (his moment starts over only once it's been out of reach a little while: a puck
        // riding the near edge of the box goes in and out of it step to step, and one that
        // started it over every time was skated the length of the ice an inch off his stick)
        if (h.inReachAt != null) {
          if (h.outAt == null) h.outAt = W.t;
          else if (W.t - h.outAt > 0.1) h.inReachAt = h.outAt = null;
        }
        // a stick's length off but not in front of him (beside him, or tight to the boards
        // he's skating along): his blade goes out to it and drags it in, at the speed a stick
        // moves a puck, not the speed of a pass
        const bw = bladeWorld(h, W.t, true), dx = bw[0] - pk.x, dy = bw[1] - pk.y, db = hyp(dx, dy) || 1e-6;
        if (db < 4.2 && pk.z < 0.8) {
          h.reachTo = [pk.x, pk.y];
          const sp = Math.min(10, db * 4), k = 1 - Math.exp(-dt * 6);
          pk.vx += (dx / db * sp + (h.vx || 0) - pk.vx) * k; pk.vy += (dy / db * sp + (h.vy || 0) - pk.vy) * k;
          // (and once the blade's been on it a moment, it's his: along the boards he pushed it round
          // two corners a hand's width past the end of his reach)
          if (db < 0.9) { if (h.bladeOnAt == null) h.bladeOnAt = W.t; else if (W.t - h.bladeOnAt > 0.15 && !(h.holdOff > W.t)) { h.bladeOnAt = null; if (W.take(h)) W.sfx('receive'); } }
          else h.bladeOnAt = null;
        } else { h.reachTo = null; h.bladeOnAt = null; }
      }
    }
    if (pk.carrier) {
      const c = pk.carrier;
      if (!c.active || c.rag || !c.stick) { W.loose(c.vx * 0.6, c.vy * 0.6); }
      else if ((() => { const bw = bladeWorld(c, W.t, true); return hyp(bw[0] - pk.x, bw[1] - pk.y) > 6; })()) {
        // moved off it (a change, a man put somewhere): it's his to collect, not to yank.
        // (He lets go of it first; `collect` does nothing for the man already carrying it.)
        c.carrying = false; c.puckAt = null; pk.carrier = null;
        W.collect(c);
      } else {
        if (dribble(c, pk, W.t, dt, rand, pocketOf) && W.t - (W.tickAt || 0) > 0.12) { W.tickAt = W.t; W.sfx('tick', { quiet: true }); }

      }
    }
    pk.rot = (pk.rot || 0) + (pk.spin || 0) * dt; pk.spin = (pk.spin || 0) * Math.exp(-dt * 0.8);
    pk.lz = pk.z; pk.lx = pk.x; pk.ly = pk.y;
    if (pk.carrier || (pk.inNet && pk.home)) {
      // on a stick (or being dug out of the net by one): it goes where it's taken
      pk.vz -= G * dt; pk.z += pk.vz * dt; pk.tilt = 0; pk.tum = 0;
      if (pk.z < 0) { pk.z = 0; pk.vz = pk.vz < -6 ? -pk.vz * 0.3 : 0; }
      if (pk.z === 0) { const f = Math.exp(-(pk.inNet ? 3 : pk.drag || 0.35) * dt); pk.vx *= f; pk.vy *= f; }
      pk.x += pk.vx * dt; pk.y += pk.vy * dt;
      const c = insideRink(pk.x, pk.y, 0.3);
      if (c && pk.z < GLASS_H) {
        const vn = pk.vx * c.nx + pk.vy * c.ny;
        pk.x = c.x; pk.y = c.y;
        if (vn < 0) { pk.vx -= 1.55 * vn * c.nx; pk.vy -= 1.55 * vn * c.ny; if (-vn > 18) hitSound({ cls: 'boards', speed: -vn, x: pk.x, y: pk.y, z: pk.z, nx: c.nx, ny: c.ny }); }
      }
      puckNets(pk);
    } else flyLoose(dt);
    // (gloved: it's in his hand from here)
    if (pk.held) return;
    // where the carrier's blade should be: on the puck, and going the way it's going (rig.js)
    if (pk.carrier) { const c = pk.carrier; c.puckAt = [pk.x, pk.y]; c.puckV = [pk.vx - (c.vx || 0), pk.vy - (c.vy || 0)]; }
    if (pk.tail) {
      // the tail: the last fifth of a second of flight, while it's flying
      const T = pk.tail, sp = hyp3(pk.vx, pk.vy, pk.vz);
      if (pk.carrier || pk.inNet || W.t - T.t0 > 2 || (sp < 20 && !T.pts.length)) pk.tail = null;
      else {
        if (!T.at || W.t - T.at >= 1 / 60) { T.at = W.t; T.pts.push([pk.x, pk.y, pk.z + 0.06]); if (T.pts.length > 12) T.pts.shift(); }
        T.fade = Math.min(1, Math.max(0, (sp - 20) / 45));
        if (T.fade <= 0 && T.pts.length) T.pts.shift();
      }
    }
    for (const d of W.limbs) {
      // the puck can hit what's lying on the ice
      for (const p of d.pts) {
        const dx = pk.x - p.x, dy = pk.y - p.y, dd = hyp(dx, dy);
        if (dd < p.r + 0.3 && pk.z < 0.8 && dd > 0.01) { const vn = (pk.vx * dx + pk.vy * dy) / dd; if (vn < 0) { pk.vx -= 1.6 * vn * dx / dd; pk.vy -= 1.6 * vn * dy / dd; p.px -= vn * dx / dd * DT * 0.3; p.py -= vn * dy / dd * DT * 0.3; } }
      }
    }
    if (pk.target) {
      const tg = pk.target, b = bladeWorld(tg, W.t, true);
      const d = hyp(b[0] - pk.x, b[1] - pk.y);
      if (d < 4.5) tg.reachTo = [pk.x, pk.y];
      // Taken on his stick anywhere it can reach, or stopped with a skate and kicked up to it
      // (a pass into his feet). One that's gone by him, or that he can't play, he goes after:
      // it isn't put on his stick.
      const able = tg.active && !tg.rag && tg.stick;
      const dm = hyp(pk.x - tg.x, pk.y - tg.y), feet = dm < 1.4;
      if (able && pk.z < 1.2 && (d < 2.6 || inReach(tg, pk.x, pk.y) || feet)) { if (W.take(tg)) W.sfx('receive'); }
      else if (!able) { tg.reachTo = null; unface(tg); pk.target = null; }
      else {
        // (gone by him: going away from him, and well past the nearest it came, which a pass
        // led into space ahead of him never was)
        const sp = hyp(pk.vx, pk.vy), away = ((pk.x - tg.x) * pk.vx + (pk.y - tg.y) * pk.vy) > 0;
        pk.passMin = Math.min(pk.passMin ?? Infinity, dm);
        // (a man the director has busy with something else, a hit or a draw, lets it go by
        // rather than breaking off after it; anybody else goes and gets it)
        if ((away && dm > 4 && dm > pk.passMin + 3) || sp < 3 || W.t - pk.passT0 > 4) {
          if (tg.scripted && !(tg.meetPass > W.t)) { tg.reachTo = null; unface(tg); pk.target = null; } else W.collect(tg);
        }
      }
    }
  }

  // ── particles, debris, limbs ───────────────────────────────────────────────
  W.burst = (type, x, y, z, n, spread, base) => {
    for (let i = 0; i < n; i++) {
      const p = { type, x, y, z, vx: base[0] + (rand() - 0.5) * spread, vy: base[1] + (rand() - 0.5) * spread, vz: base[2] + rand() * spread * 0.6, life: 0, max: 1.2 };
      if (type === 'blood') { p.size = 0.035 + rand() * 0.07; p.max = 3; p.col = rand() < 0.5 ? '#8c0f14' : '#b0151b'; }
      else if (type === 'spray') { p.size = 0.12 + rand() * 0.2; p.max = 0.45 + rand() * 0.3; }
      else if (type === 'tooth') { p.size = 0.09; p.max = 40; }
      else if (type === 'shard') { p.size = 0.08 + rand() * 0.12; p.max = 6; }
      else if (type === 'sweat') { p.size = 0.03; p.max = 0.6; }
      W.parts.push(p);
    }
    if (W.parts.length > 800) W.parts.splice(0, W.parts.length - 800);
  };
  // the Cup's confetti, let go from the rafters over centre ice, where the champions are, in the given colours
  W.confetti = (n, cols) => {
    for (let i = 0; i < n; i++) {
      W.parts.push({ type: 'confetti', x: RL / 2 + (fxRand() - 0.5) * 90, y: MID_Y + (fxRand() - 0.5) * 60, z: 10 + fxRand() * 22, vx: (fxRand() - 0.5) * 2, vy: (fxRand() - 0.5) * 2, vz: 0,
        life: 0, max: 22 + fxRand() * 8, size: 0.4 + fxRand() * 0.3, col: cols[i % cols.length], spin: 4 + fxRand() * 8, seed: fxRand() * 6.3 });
    }
    if (W.parts.length > 800) W.parts.splice(0, W.parts.length - 800);
  };
  // The Cup's pyro, in the club's colours (`cols`): `bursts`, shells going off up under the roof over
  // the ice, and `fountains`, sparks thrown up off the top of the boards in the four corners. Each
  // spark is a glow that slows, sinks and goes out (stepParts). `rnd` is the beat's own dice.
  W.pyro = (kind, cols, rnd = fxRand) => {
    const C = cols && cols.length ? cols : ['#ffd23e'];
    const spark = (x, y, z, vx, vy, vz, col, max) => W.parts.push({ type: 'spark', x, y, z, vx, vy, vz, life: 0, max, size: 0.5 + rnd() * 0.35, col });
    if (kind === 'bursts') {
      for (let b = 0; b < 4; b++) {
        const x = RL / 2 + (rnd() - 0.5) * 120, y = MID_Y + (rnd() - 0.5) * 44, z = 55 + rnd() * 35, col = C[b % C.length];
        for (let i = 0; i < 48; i++) {
          const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u), v = 26 + rnd() * 10;
          spark(x, y, z, Math.cos(a) * s * v, Math.sin(a) * s * v, u * v, i % 5 === 0 ? '#fff6d8' : col, 1.3 + rnd() * 0.6);
        }
      }
    } else {
      for (const [x, y] of [[14, 6], [RL - 14, 6], [14, RW - 6], [RL - 14, RW - 6]]) {
        for (let i = 0; i < 26; i++) spark(x, y, GLASS_H + 0.5, (rnd() - 0.5) * 6, (rnd() - 0.5) * 6, 30 + rnd() * 16, C[i % C.length], 1.1 + rnd() * 0.5);
      }
    }
    if (W.parts.length > 800) W.parts.splice(0, W.parts.length - 800);
  };
  // snow off a skate: thrown out along the slide, low and fast, and gone when it lands
  W.snow = (x, y, n, vx, vy) => {
    for (let i = 0; i < n; i++) {
      const r1 = fxRand(), r2 = fxRand(), r3 = fxRand();
      W.spray.push({ type: 'spray', x: x + (r1 - 0.5) * 0.5, y: y + (r2 - 0.5) * 0.5, z: 0.1, vx: vx * (0.45 + r3 * 0.35) + (r2 - 0.5) * 3, vy: vy * (0.45 + r1 * 0.35) + (r3 - 0.5) * 3, vz: 1.2 + r2 * 2.2, life: 0, max: 0.3 + r3 * 0.3, size: 0.05 + r1 * 0.09 });
    }
    if (W.spray.length > 300) W.spray.splice(0, W.spray.length - 300);
  };
  function stepSpray(dt) {
    const S = W.spray;
    for (let i = S.length - 1; i >= 0; i--) {
      const p = S[i]; p.life += dt; const dr = p.chip ? 0.985 : 0.93; p.vx *= dr; p.vy *= dr; p.vz -= (p.chip ? G : 10) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.z <= 0 || p.life > p.max) { const last = S.pop(); if (i < S.length) S[i] = last; }
    }
  }
  function stepParts(dt) {
    // removal swaps the last particle into the hole: order doesn't matter, and a splice
    // per landed drop was quadratic in a burst
    const kill = (i) => { const last = W.parts.pop(); if (i < W.parts.length) W.parts[i] = last; };
    for (let i = W.parts.length - 1; i >= 0; i--) {
      const p = W.parts[i]; p.life += dt;
      // confetti flutters down slowly, swaying, and lies where it lands till it's gone
      if (p.type === 'confetti') {
        if (p.z > 0) { p.x += (p.vx + Math.sin(p.life * 2.3 + p.seed) * 1.4) * dt; p.y += (p.vy + Math.cos(p.life * 1.9 + p.seed) * 1.4) * dt; p.z = Math.max(0, p.z - (2.2 + Math.sin(p.life * p.spin) * 0.8) * dt); }
        if (p.life > p.max) kill(i);
        continue;
      }
      // a spark of the Cup's pyro: slowed by the air, sinking, out at its end or on the ice
      if (p.type === 'spark') {
        const k = Math.exp(-1.6 * dt);
        p.vx *= k; p.vy *= k; p.vz = p.vz * k - 12 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.life > p.max || p.z <= 0) kill(i);
        continue;
      }
      const g = p.type === 'spray' ? 10 : G;
      if (p.type === 'spray') { p.vx *= 0.94; p.vy *= 0.94; }
      p.vz -= g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const c = insideRink(p.x, p.y, 0.05);
      if (c && p.z < GLASS_H) { p.x = c.x; p.y = c.y; p.vx *= -0.2; p.vy *= -0.2; }
      if (p.z <= 0) {
        if (p.type === 'blood') { W.ice.blood(p.x, p.y, p.size * (2.4 + rand() * 1.5), 0.8, (p.x * 1e3 + p.y * 7) | 0); kill(i); continue; }
        if (p.type === 'spray' || p.type === 'sweat') { kill(i); continue; }
        p.z = 0; p.vz = -p.vz * 0.3; p.vx *= 0.6; p.vy *= 0.6;
      }
      if (p.life > p.max) kill(i);
    }
  }
  W.addDebris = (kind, pos, vel, rot, spin, side, extra) => {
    W.debris.push({ kind, x: pos[0], y: pos[1], z: Math.max(0.2, pos[2]), vx: vel[0], vy: vel[1], vz: vel[2], rot, spin, side, ...(extra || {}) });
    if (W.debris.length > 40) W.debris.shift();
  };
  function stepDebris(dt) {
    for (const d of W.debris) {
      d.vz -= G * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.rot += d.spin * dt;
      const floor = d.kind === 'stick' ? 0.06 : 0.25;
      if (d.z < floor) { d.z = floor; d.vz = d.vz < -4 ? -d.vz * 0.35 : 0; d.vx *= Math.exp(-2.2 * dt); d.vy *= Math.exp(-2.2 * dt); d.spin *= Math.exp(-3 * dt); }
      const c = insideRink(d.x, d.y, 0.5);
      if (c && d.z < GLASS_H) { const vn = d.vx * c.nx + d.vy * c.ny; d.x = c.x; d.y = c.y; if (vn < 0) { d.vx -= 1.5 * vn * c.nx; d.vy -= 1.5 * vn * c.ny; } }
    }
  }
  W.sever = (b, part, vel) => {
    if (b.missing[part]) return;
    const J = b.kind === 'goalie' ? goalieRig(b, W.t) : skaterRig(b, W.t);
    b.missing[part] = true;
    const l = makeLimb(part, J, vel);
    l.side = b.side; l.owner = b;
    W.limbs.push(l);
    const at = J[part === 'head' ? 2 : SEVER[part][0]];
    W.burst('blood', at[0], at[1], at[2], 34, 9, [vel[0] * 0.3, vel[1] * 0.3, 6]);
    b.bleeding = Math.max(b.bleeding, part === 'head' ? 9 : 6);
    b.fountain = { part, until: W.t + (part === 'head' ? 4 : 2.2) };
    W.sfx('sever');
  };
  function stepLimbs(dt) {
    for (const l of W.limbs) {
      const ox = l.pts[0].x, oy = l.pts[0].y;
      const onIce = stepLimb(l, dt);
      if (onIce && l.age < 6 && hyp(l.pts[0].x - ox, l.pts[0].y - oy) > 0.004) W.ice.smear(ox, oy, l.pts[0].x, l.pts[0].y, 0.22, 0.35);
    }
  }

  // ── the glass ─────────────────────────────────────────────────────────────
  W.glassHit = (x, z, speed, shatter) => {
    W.shake = Math.max(W.shake, Math.min(1.2, speed / 25));
    W.boardShake = Math.max(W.boardShake, Math.min(1, speed / 25));
    W.crowd = 1;
    const onFar = x > PANEL_X0 && x < RL - PANEL_X0;
    if (onFar && z > BOARD_H - 0.8) {
      const i = panelAt(x);
      W.flex[i] = Math.max(W.flex[i], Math.min(1, speed / 22));
      if (shatter && !W.broken.has(i)) {
        W.broken.add(i);
        W.burst('shard', x, RW - 0.4, (BOARD_H + GLASS_H) / 2, 60, 9, [0, -2, 3]);
        W.sfx('shatter', { x });
      } else if (speed > 14 && W.cracks.length < 8) W.cracks.push({ x, z: clamp(z, BOARD_H + 0.8, GLASS_H - 0.8), seed: (x * 997) | 0 });
      W.sfx('glass', { speed, x });
    } else W.sfx('boards', { speed, x });
    W.burst('spray', x, Math.min(RW - 1, Math.max(1, 0)), 0.3, 6, 6, [0, 0, 3]);
  };
  W.bloodOnGlass = (x, z, r) => { if (x > PANEL_X0 && x < RL - PANEL_X0) W.glassBlood.push({ x, z: clamp(z, BOARD_H + 0.5, GLASS_H - 0.4), r, seed: (x * 31 + z * 7) | 0 }); if (W.glassBlood.length > 30) W.glassBlood.shift(); };

  // ── bodies ─────────────────────────────────────────────────────────────────
  // A dropped stick starts where his was: the debris is drawn about its middle, along its
  // heading, so it's the middle of the shaft (butt J[18] to heel J[19]) aimed down the shaft.
  // Not a hand: J[9] is the top hand on a left shot and the free one on a right shot.
  const stickAt = (J, b, turn) => J[18] && J[19]
    ? [V.lerp(J[18], J[19], 0.5), Math.atan2(J[19][1] - J[18][1], J[19][0] - J[18][0])]
    : [J[9] || J[6], b.h + turn];
  W.knock = (b, impU, impL) => {
    const J = b.kind === 'goalie' ? goalieRig(b, W.t) : skaterRig(b, W.t);
    if (b.stick && b.kind !== 'goalie') {
      const [at, rot] = stickAt(J, b, 1.3);
      W.addDebris('stick', at, [b.vx * 0.5 + impU[0] * 0.2, b.vy * 0.5 + impU[1] * 0.2, 9], rot, 11, b.side);
      b.stick = false;
    }
    if (W.puck.carrier === b) W.loose(b.vx * 0.5 + impU[0] * 0.3, b.vy * 0.5 + impU[1] * 0.3);
    b.rag = makeRag(b, J, impU, impL);
    // From here he's where his hips are (the ragdoll's root), which can be most of a foot
    // from where he was skating. The step's start moves with him, so neither the renderers'
    // between-steps drawing nor anything measuring his step sees a jump.
    const p0 = b.rag.pts[0];
    b.x0 = (b.x0 ?? b.x) + p0.x - b.x; b.y0 = (b.y0 ?? b.y) + p0.y - b.y; b.x = p0.x; b.y = p0.y;
    b.blend = null; b.act = null; b.guard = false; b.grab = null; b.carrying = false;
    W.sfx('fall');
  };
  W.getUp = (b, dur = 1.1) => {
    if (!b.rag) return;
    const pts = b.rag.pts.map((p) => [p.x, p.y, p.z]);
    b.x = b.rag.pts[0].x; b.y = b.rag.pts[0].y; b.vx = b.vy = 0;
    // He gets up a skater's width off the boards, where a man on his feet is kept: from hips
    // lying against them that's a step in from where he lay. The pose blends up from the one
    // on the ice (b.blend), so nothing jumps, and the step's start moves with him (as in
    // W.knock), so the between-steps drawing doesn't show one either.
    const c = insideRink(b.x, b.y, 1.6);
    if (c) { b.x0 = (b.x0 ?? b.x) + c.x - b.x; b.y0 = (b.y0 ?? b.y) + c.y - b.y; b.x = c.x; b.y = c.y; }
    const hd = b.rag.pts[3]; b.h = Math.atan2(hd.y - b.y, hd.x - b.x);
    b.rag = null; b.blend = { from: pts, t: 0, dur };
    b.tx = b.x; b.ty = b.y;
  };
  W.dropGloves = (b, helmetToo) => {
    const J = skaterRig(b, W.t);
    if (b.stick) { const [at, rot] = stickAt(J, b, 1.2); W.addDebris('stick', at, [Math.cos(b.h + 2) * 4, Math.sin(b.h + 2) * 4, 3], rot, 4, b.side); }
    W.addDebris('glove', J[6], [Math.cos(b.h + 1) * 3, Math.sin(b.h + 1) * 3, 2], b.h, 5, b.side);
    W.addDebris('glove', J[9], [Math.cos(b.h - 1) * 3, Math.sin(b.h - 1) * 3, 2], b.h + 2, -5, b.side);
    if (helmetToo) { b.helmet = false; W.addDebris('helmet', J[3], [Math.cos(b.h + 2.5) * 5, Math.sin(b.h + 2.5) * 5, 6], 0, 7, b.side); }
    b.stick = false; b.gloves = false; b.carrying = false;
    if (W.puck.carrier === b) W.loose(0, 0);
    W.sfx('gloves');
  };
  W.reequip = (b) => { b.stick = b.kind === 'skater' || b.kind === 'goalie'; b.gloves = true; b.helmet = true; b.jerseyUp = 0; b.guard = false; b.grab = null; b.foe = null; };
  W.bleed = (b, sec) => { b.bleeding = Math.max(b.bleeding, sec); };

  // (the men on the ice this step, for stepBody to see who's in a man's way)
  let onIce = null;
  // One step of skating: from (vx, vy), wanting to go along (ux, uy) at `want`. The new speed and the
  // side he's carving to, in SK (and the change of speed, how much he wanted and how much he
  // could have). The one rule for a man on the ice (stepBody) and for where he's
  // going to be (walkOut).
  function skate(vx, vy, ux, uy, want, acc, dt, heavy, push, carve) {
    // A SKATER CARVES. At speed he can't stop dead and go back the way he came: a spot behind
    // him is turned toward round an arc, at most so far off his line at once, and only a man
    // nearly stopped pivots on the spot. (Straight-line reversals read as a man bouncing.)
    const sp0 = hyp(vx, vy);
    let cv = 0;
    if (sp0 > 6 && want > 0) {
      const va0 = Math.atan2(vy, vx), ang = angWrap(Math.atan2(uy, ux) - va0);
      const lim = lerp(Math.PI, 1.35, clamp((sp0 - 6) / 12, 0, 1));
      if (Math.abs(ang) > lim) {
        // (nearly straight behind him, he keeps turning the way he started)
        cv = Math.abs(ang) > 2.8 && carve ? carve : Math.sign(ang) || 1;
        ux = Math.cos(va0 + cv * lim); uy = Math.sin(va0 + cv * lim);
      }
    }
    let dvx = ux * want - vx, dvy = uy * want - vy;
    const dv = hyp(dvx, dvy), maxdv = acc * dt * heavy;
    // speeding up and braking along his line take what they take; turning across it can take
    // more (a skater leans into a tight turn at better than a g), so at speed the part of the
    // change that's across his line is allowed half again as much and more
    if (sp0 > 5 && dv > maxdv) {
      const ux0 = vx / sp0, uy0 = vy / sp0;
      let at = dvx * ux0 + dvy * uy0, an = -dvx * uy0 + dvy * ux0;
      // (the edge holds less the faster he goes: flat out, a turn is a wider arc)
      const grip = 1.6 * (1 - 0.25 * clamp((sp0 - 18) / 10, 0, 1));
      at = clamp(at, -acc * dt, maxdv * push); an = clamp(an, -maxdv * grip, maxdv * grip);
      dvx = at * ux0 - an * uy0; dvy = at * uy0 + an * ux0;
    } else if (dv > maxdv) { dvx *= maxdv / dv; dvy *= maxdv / dv; }
    SK[0] = vx + dvx; SK[1] = vy + dvy; SK[2] = cv; SK[3] = dvx; SK[4] = dvy; SK[5] = dv; SK[6] = maxdv;
  }
  const SK = [0, 0, 0, 0, 0, 0, 0];
  function stepBody(b, dt) {
    // something else owns him for now (a stretcher): no physics, no skating
    if (b.hold) { b.hold(b, dt); return; }
    if (b.rag) {
      const hit = stepRag(b.rag, dt);
      const r = b.rag, p0 = r.pts[0];
      b.vx = (p0.x - p0.px) / dt; b.vy = (p0.y - p0.py) / dt; b.x = p0.x; b.y = p0.y;
      if (hit) {
        W.glassHit(hit.x, hit.z, hit.speed, b.shatterNext && hit.speed > 12 && hit.y > RW - 3);
        if (b.shatterNext && hit.y > RW - 3) b.shatterNext = false;
        if (b.bleeding > 0 && hit.z > BOARD_H) W.bloodOnGlass(hit.x, hit.z + 0.3, 0.5 + rand() * 0.5);
      }
      const hd = r.pts[3];
      if (b.bleeding > 0 && rand() < 0.3) W.burst('blood', hd.x, hd.y, hd.z, 1, 1.2, [0, 0, 0.5]);
      if (b.down && r.age > 1.0 && r.age < 7 && r.age - r.poolAt > 0.25 && hd.z < 0.9) { r.poolAt = r.age; W.ice.blood(hd.x, hd.y, 0.45 + Math.min(2.4, (r.age - 1) * 0.3), 0.2, (r.age * 1000) | 0); }
      if (r.age - r.smearAt > 0.06 && hyp(p0.x - p0.px, p0.y - p0.py) / dt > 4 && b.bleeding > 0) { r.smearAt = r.age; W.ice.smear(p0.px, p0.py, p0.x, p0.y, 0.4, 0.25); }
    } else {
      if (b.blend) { b.blend.t += dt / b.blend.dur; if (b.blend.t >= 1) b.blend = null; }
      // (a skater or an official goes round a net in his way, not into it: see `aroundNets`)
      const [gx, gy, left] = b.kind === 'skater' || b.kind === 'official' ? W.aroundNets(b, b.tx, b.ty) : [b.tx, b.ty];
      const dx = gx - b.x, dy = gy - b.y, dist = hyp(dx, dy);
      // (easing up as he arrives, unless he's going through the spot: after a puck, into a man;
      // and for the spot, not for a corner of a net he's going round)
      const want = b.blend ? 0 : b.through > W.t ? b.maxV : Math.min(b.maxV, (left ?? dist) * 1.8);
      let ux = dist > 0.01 ? dx / dist : 0, uy = dist > 0.01 ? dy / dist : 0;
      // ROUND A MAN IN HIS WAY. One square in his road a few feet ahead that he's closing on
      // (across his line by less than a body, and nearer than where he's going) he goes
      // round, to the side he's already a little toward, rather than shoving him along in
      // front of him. Not the man he means to hit, or to take the puck off (`charging`), and
      // not a man lying down.
      // (looked for thirty times a second, which is plenty for men a few feet apart, and
      // steered by every step)
      if (want > 4 && (b.kind === 'skater' || b.kind === 'official') && onIce) {
        if (!(W.t - (b.avoidAt ?? -1) < 1 / 30)) {
          b.avoidAt = W.t; b.avoid = 0;
          let ou = 99, ov = 0;
          const s0 = hyp(b.vx || 0, b.vy || 0);
          for (const o of onIce) {
            const ox = o.x - b.x, oy = o.y - b.y;
            if (ox > 4.5 || ox < -4.5 || oy > 4.5 || oy < -4.5 || o === b) continue;
            if (o.rag || o.kind === 'goalie' || o === b.charging || o === b.target || o === b.foe) continue;
            const u = ox * ux + oy * uy;
            if (u <= 0.5 || u > 4 || u > dist) continue;
            const v = -ox * uy + oy * ux;
            // (closing on him: from a stop, at the speed he means to go, or a man stood in
            // front of a carrier wanting to go held him there leaning on him)
            const close = s0 < 3 ? want - ((o.vx || 0) * ux + (o.vy || 0) * uy) : ((b.vx || 0) - (o.vx || 0)) * ux + ((b.vy || 0) - (o.vy || 0)) * uy;
            if (Math.abs(v) < 2.3 && u < ou && close > 1.5) { ou = u; ov = v; }
          }
          if (ou < 99) b.avoid = (ov > 0.05 ? -1 : ov < -0.05 ? 1 : (b.seed & 1 ? 1 : -1)) * (1 - Math.abs(ov) / 2.3) * (1 - ou / 4) * 0.9;
        }
        if (b.avoid) {
          const nx = ux - uy * b.avoid, ny = uy + ux * b.avoid, nl = hyp(nx, ny) || 1;
          ux = nx / nl; uy = ny / nl;
        }
      } else b.avoid = 0;
      // THE STRIDE DRIVES HIM. Speeding up comes in pushes: each skate's drive gives more
      // than the glide between them (twice a stride cycle, averaging out to the same), and a
      // heavier man is slower to get going and to carve. Braking and the director's staged
      // men are left as they were, so a play's timing is the booth's.
      const free = b.kind === 'skater' && !b.scripted && b.mass;
      const heavy = free ? 1 / Math.sqrt(b.mass) : 1;
      const push = free && b.amp > 0.15 ? 0.7 + 0.6 * Math.sin(b.phase * Math.PI * 2) ** 2 : 1;
      skate(b.vx, b.vy, ux, uy, want, b.acc, dt, heavy, push, b.carve);
      const dvx = SK[3], dvy = SK[4], dv = SK[5], maxdv = SK[6];
      b.vx = SK[0]; b.vy = SK[1]; b.carve = SK[2]; b.x += b.vx * dt; b.y += b.vy * dt;
      const sp = hyp(b.vx, b.vy);
      // how hard he's speeding up or braking along his line, smoothed, for the lean
      const along = sp > 0.5 ? (dvx * b.vx + dvy * b.vy) / (sp * dt) : 0;
      b.accel = lerp(b.accel || 0, along, 1 - Math.exp(-dt * 6));
      const pushing = dv > maxdv * 0.6 && want > sp - 0.5;
      b.effort = lerp(b.effort, pushing ? 1 : 0.3, 1 - Math.exp(-dt * 3));
      const ampWant = b.kind === 'official' || b.kind === 'medic' ? clamp(sp / 18, 0, 0.8) : clamp(sp / 22, 0, 1) * b.effort;
      // (how fast the stride is widening or settling, and how fast he's turning, are kept for
      // the rig, which turns each skate along its real track over the ice)
      const amp0 = b.amp;
      b.amp = lerp(b.amp, b.guard ? 0 : ampWant, 1 - Math.exp(-dt * 5));
      b.ampRate = (b.amp - amp0) / dt;
      // a skater's cadence is slow and long next to a runner's: about one stride a second
      // cruising, quicker only on the first few pushes from a stop
      b.phase += dt * cadence(sp, b.effort);
      // in a hockey stop he's turned side-on to where he was going, skidding on both edges
      let wantH = b.act === 'stop' && b.stopH != null ? b.stopH : b.face != null ? b.face : (sp > 1.5 ? Math.atan2(b.vy, b.vx) : b.h);
      // FRONT OR BACK, NEVER CRABBING. A facing square across his line at speed had him
      // sliding sideways on a forward stride. A skater skates his line or skates backwards
      // down it: past about 100 degrees off it he pivots and goes backwards, under about 70
      // he turns forward again (the gap keeps him from flipping), and either way his
      // shoulders turn at most 35 degrees off his line toward what he's watching.
      // (Not under about 9 ft/s, where a man shuffling across facing the play is right, and
      // not the carrier, who walks the line facing the net, and not while the director is
      // staging a play, whose timing reads where men are facing.)
      if (b.face != null && b.kind === 'skater' && !b.scripted && !b.carrying && !W.puckScripted && b.face !== b.simFace && W.puck.target !== b && b.act !== 'stop' && sp > 9) {
        const va = Math.atan2(b.vy, b.vx), off = angWrap(b.face - va);
        b.backing = Math.abs(off) > (b.backing ? 1.2 : 1.75);
        const base = b.backing ? va + Math.PI : va, dev = angWrap(b.face - base);
        wantH = base + clamp(dev, -0.6, 0.6);
      } else if (b.face == null || sp < 6) b.backing = false;
      // turned toward where he's going, easing into the new heading rather than stopping dead on it
      const dh = clamp(angWrap(wantH - b.h) * (1 - Math.exp(-dt * 10)), -7 * dt, 7 * dt);
      b.h += dh; b.hRate = dh / dt;
      // how hard he is turning: drives the lean and the crossovers in the rig
      const va = sp > 2 ? Math.atan2(b.vy, b.vx) : null;
      const tr = va != null && b._va != null ? angWrap(va - b._va) / dt : 0;
      b.turnRate = lerp(b.turnRate || 0, tr, 1 - Math.exp(-dt * 6)); b._va = va;
      const c = insideRink(b.x, b.y, 1.6);
      if (c) { b.x = c.x; b.y = c.y; const vn = b.vx * c.nx + b.vy * c.ny; if (vn < 0) { b.vx -= vn * c.nx; b.vy -= vn * c.ny; } }
      // a hard stop throws snow, and shaves a fan of it off the sheet
      if (dv / dt > 20 && sp > 7 && !pushing && W.t - b.sprayAt > 0.25 && b.kind !== 'medic') {
        b.sprayAt = W.t;
        // a real stop, not just a slowing: side-on, knees bent, on the edges (not by a man a
        // pass is coming to, who keeps his stick to it rather than turning it away)
        if (!b.act && !b.carrying && b.kind === 'skater' && sp > 11 && W.puck.target !== b) {
          const side = Math.sign(angWrap(Math.atan2(b.ty - b.y, b.tx - b.x) - Math.atan2(b.vy, b.vx))) || 1;
          b.stopH = Math.atan2(b.vy, b.vx) + side * 1.25;
          W.act(b, 'stop', 0.5, side);
        } W.burst('spray', b.x + b.vx * 0.05, b.y + b.vy * 0.05, 0.2, 7, 5, [b.vx * 0.4, b.vy * 0.4, 2.5]);
        W.ice.scrape(b.x - Math.sin(b.h) * 0.4, b.y + Math.cos(b.h) * 0.4, b.vx, b.vy, clamp(sp * 0.22, 1.6, 4.5), (W.t * 977) | 0);
        if (sp > 14 && rand() < 0.4) W.sfx('stop', { x: b.x, y: b.y });
      }
      // a hard turn at speed scrapes: now and then, not every man every step (three seconds
      // between one man's, and the rink spaces them all out; no dice, so the play's own rolls
      // aren't moved)
      if (sp > 12 && Math.abs(b.turnRate) > 2.6 && W.t - (b.turnSfxAt || -9) > 3 && b.kind === 'skater') { b.turnSfxAt = W.t; W.sfx('turn', { x: b.x, y: b.y }); }
      // THE BLADES SCORE THE ICE, from where the blades actually are. Each skate's runner is
      // traced while it is down, so the marks are the real push arcs and crossovers the
      // stride makes, and a lifted skate leaves a gap. A man missing a leg drags the stump.
      if (sp > 3 && W.t - b.cutAt > 0.07 && b.kind !== 'medic') {
        b.cutAt = W.t;
        // (the skates alone: the arms and the stick are most of a rig's work, see skaterFeet)
        const J = skaterFeet(b, W.t), a = b.missing.legL || b.missing.legR ? 0.3 : 0.11;
        b.feet = b.feet || [null, null];
        for (const [k, an, to] of [[0, 12, 16], [1, 15, 17]]) {
          const A = J[an], T = J[to];
          if (!A || !T || T[2] > 0.27) { b.feet[k] = null; continue; }
          const f = [(A[0] + T[0]) / 2, (A[1] + T[1]) / 2], prev = b.feet[k];
          // a hockey stop throws snow off both blades for as long as he's sliding
          if (b.act === 'stop' && sp > 5) W.snow(f[0], f[1], sp > 12 ? 5 : 3, b.vx, b.vy);
          if (prev && hyp(f[0] - prev[0], f[1] - prev[1]) < 4) W.ice.cut(prev[0], prev[1], f[0], f[1], a);
          b.feet[k] = f;
        }
      }
      if (b.bleeding > 0 && rand() < 0.15) W.burst('blood', b.x, b.y, 4.8, 1, 1, [b.vx * 0.5, b.vy * 0.5, 0]);
    }
    if (b.act) { b.actT += dt / b.actDur; if (b.actT >= 1) { b.act = null; b.actT = 0; } }
    b.react = Math.max(0, b.react - dt * 2.6);
    b.duck = Math.max(0, b.duck - dt * 2.2);
    if (b.bleeding > 0) b.bleeding -= dt;
    if (b.fountain && W.t < b.fountain.until) {
      const J = b.rag ? b.rag.pts : null;
      const src = b.fountain.part === 'head' ? (J ? J[2] : { x: b.x, y: b.y, z: 4.8 }) : J ? J[b.fountain.part === 'armL' ? 5 : b.fountain.part === 'armR' ? 8 : b.fountain.part === 'legL' ? 11 : 14] : { x: b.x, y: b.y, z: 3 };
      if (rand() < 0.7) W.burst('blood', src.x, src.y, src.z, 2, 3, [0, 0, 4 + rand() * 3]);
    }
  }
  function stepGoalie(g, dt) {
    if (!g.active) return;
    if (g.rag) { stepBody(g, dt); return; }
    moveGoalie(g, dt, W.t, W.puck, rand);
  }
  // An official (or a medic) steps round a player rather than moving him, so a centre set on
  // the dot stays on it; and he's slimmer than a man in pads, so he can step between two.
  const yields = (q) => q.kind === 'official' || q.kind === 'medic';
  // how much of a wall he is in contact: his weight, more braced low on his edges, more still
  // as a defender boxing out in front of his own net, a little more with his body over a puck
  const heft = (q) => q.mass
    * (q.act === 'brace' || q.stance > 0.3 ? 1.25 : 1)
    * (Math.abs(q.x - ownGoal(q.side)) < 22 && Math.abs(q.y - MID_Y) < 14 && q !== W.puck.carrier ? 1.3 : 1)
    * (q.protect && q === W.puck.carrier ? 1.1 : 1);
  // WHAT A BUMP DOES TO EACH. `vn` is how fast they closed along n (a to b), and wa, wb each
  // one's share of it. A hard one jars the man who took more than his edges hold (rated
  // skating, and braced or not) and staggers him; a soft one is a shoulder, a lean and a
  // flinch. And a man put against the boards by one leaning in is pinned there: held along
  // them, braced, the other with his weight on him. (No dice: the rolls the play makes stay
  // where they were.)
  function contact(a, b, nx, ny, vn, wa, wb) {
    const car = W.puck.carrier;
    for (const [m, o, s, sg] of [[a, b, wa, -1], [b, a, wb, 1]]) {
      const jolt = -vn * s;
      if (jolt > 2) {
        m.react = Math.max(m.react || 0, Math.min(0.55, jolt / 22));
        m.reactSide = Math.sign(-(o.x - m.x) * Math.sin(m.h) + (o.y - m.y) * Math.cos(m.h)) || 1;
      }
      const hold = 7.5 * (0.7 + 0.6 * (m.rt || RT0).skate) * (m.act === 'brace' ? 1.3 : 1);
      if (jolt > hold && !m.act && W.t - (m.hitAt ?? -9) > 1.2) {
        m.hitAt = W.t; m.shaky = Math.max(m.shaky || 0, 0.2);
        W.act(m, 'stagger', 0.5 + Math.min(0.4, (jolt - hold) / 20));
        W.sfx('check', { soft: true, x: m.x, y: m.y });
      }
      // pinned: on the boards, the other pressing him into them
      const w = insideRink(m.x, m.y, 4.5);
      if (!w) continue;
      const into = -(sg * nx * w.nx + sg * ny * w.ny);   // (his push on m, against the boards' inward normal)
      if (into < 0.55) continue;
      const tx = -w.ny, ty = w.nx, vt = m.vx * tx + m.vy * ty;
      m.vx -= vt * tx * 0.08; m.vy -= vt * ty * 0.08;
      const vin = m.vx * w.nx + m.vy * w.ny; if (vin < 0) { m.vx -= vin * w.nx; m.vy -= vin * w.ny; }
      if (W.t - (m.pinAt ?? -9) > 1.5) { W.boardShake = Math.max(W.boardShake, 0.12); W.sfx('boards', { x: m.x, y: m.y, speed: Math.max(4, -vn) }); }
      m.pinAt = W.t;
      if (!m.act && m !== car) W.act(m, 'brace', 0.45);
      if (!o.act && o !== car && W.t - (o.hitAt ?? -9) > 0.9) { o.hitAt = W.t; W.act(o, 'shove', 0.5); }
    }
  }
  function separate(on) {
    const sk = on.filter((b) => b.kind !== 'goalie');
    for (let i = 0; i < sk.length; i++) for (let j = i + 1; j < sk.length; j++) {
      const a = sk[i], b = sk[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      if (dx > 2.4 || dx < -2.4 || dy > 2.4 || dy < -2.4) continue;
      if (a.rag || b.rag || a.foe === b || a.target === b || b.target === a) continue;
      const d = hyp(dx, dy);
      // eased apart over a few steps, and their closing speed taken off, rather than shoved
      // clear in one: two men bumping shouldn't twitch
      // (a man planted where he has to be, a linesman about to drop the puck, isn't moved:
      // whoever comes by goes round him)
      // (and the man with the puck isn't held up by his own teammate: the other gets out of
      // his road, to the side of it, rather than being shoved on up it ahead of him; nor is
      // the man a pass is going to shoved off its line by one skating through, nor a man the
      // play has going somewhere held up by one of his side just playing his position)
      const pa = a.plant > W.t, pb = b.plant > W.t, car = W.puck.carrier || W.puck.target;
      const rank = (q) => (q === car ? 2 : q.scripted ? 1 : 0);
      const own = a.side === b.side && rank(a) !== rank(b) && !pa && !pb, lead = own ? (rank(a) > rank(b) ? a : b) : null;
      // BODY ON BODY. Two skaters of opposite sides, neither one the director's, give way by
      // their weight: the heavier man, or the one braced low, or a defender planted in front
      // of his own net, moves the other more than he's moved (the shares below are each one's
      // part of the closing speed, which is momentum traded by mass).
      const body = a.side !== b.side && a.kind === 'skater' && b.kind === 'skater' && !a.scripted && !b.scripted && !pa && !pb && a.mass && b.mass;
      const wa = own ? (a === lead ? 0 : 1) : pa !== pb ? (pa ? 0 : 1) : yields(a) && !yields(b) ? 1 : yields(b) && !yields(a) ? 0 : body ? heft(b) / (heft(a) + heft(b)) : 0.5, wb = 1 - wa, R = yields(a) === yields(b) ? 2.4 : 1.5;
      if (d < R && d > 0.01) {
        // pushed apart through their velocities, a stiff spring with the closing speed taken
        // off, so each goes on along a smooth path; only a man pressed deep into another is
        // moved, and then a little a step
        let nx = dx / d, ny = dy / d;
        const cv = own ? hyp(lead.vx, lead.vy) : 0;
        if (cv > 3) {
          // (n runs from a to b; the push on the other man is sideways off the leading man's line)
          const ux = lead.vx / cv, uy = lead.vy / cv, o = a === lead ? b : a, sg = a === lead ? 1 : -1;
          const s = Math.sign(-(o.x - lead.x) * uy + (o.y - lead.y) * ux) || 1;
          nx = -uy * s * sg * 0.8 + nx * 0.2; ny = ux * s * sg * 0.8 + ny * 0.2;
          const nl = hyp(nx, ny) || 1; nx /= nl; ny /= nl;
        }
        const over = R - d, kv = Math.min(over * 140, 90) * DT;
        a.vx -= nx * kv * wa * 2; a.vy -= ny * kv * wa * 2; b.vx += nx * kv * wb * 2; b.vy += ny * kv * wb * 2;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (vn < 0) { a.vx += vn * nx * wa; a.vy += vn * ny * wa; b.vx -= vn * nx * wb; b.vy -= vn * ny * wb; }
        if (body) contact(a, b, nx, ny, vn, wa, wb);
        if (over > 1.1) { const k = (over - 1.1) * 0.25; a.x -= nx * k * wa * 2; a.y -= ny * k * wa * 2; b.x += nx * k * wb * 2; b.y += ny * k * wb * 2; }
      }
    }
    // nobody skates through a net or stands in it
    for (const b of sk) {
      if (b.rag) continue;
      for (const n of NETS) {
        const cx = n.gx + n.dir * NET_DEPTH / 2, hx = NET_DEPTH / 2 + 1.2, hy = NET_HALF + 1.2;
        const dx = b.x - cx, dy = b.y - MID_Y;
        if (Math.abs(dx) < hx && Math.abs(dy) < hy) {
          // turned away along the face he's nearest, through his velocity (his inward speed
          // taken off and a push out), so he slides round the frame rather than stepping
          const alongX = hx - Math.abs(dx) < hy - Math.abs(dy), sg = alongX ? Math.sign(dx || 1) : Math.sign(dy || 1);
          const pen = alongX ? hx - Math.abs(dx) : hy - Math.abs(dy), push = Math.min(pen * 60, 40) * DT;
          if (alongX) { if (b.vx * sg < 0) b.vx = 0; b.vx += sg * push; if (pen > 0.8) b.x += sg * (pen - 0.8) * 0.3; }
          else { if (b.vy * sg < 0) b.vy = 0; b.vy += sg * push; if (pen > 0.8) b.y += sg * (pen - 0.8) * 0.3; }
        }
      }
    }
  }

  // ── ambient hockey ─────────────────────────────────────────────────────────
  const offGoal = (side) => (side === 'a' ? GOAL_X[1] : GOAL_X[0]);
  const ownGoal = (side) => (side === 'a' ? GOAL_X[0] : GOAL_X[1]);
  const offBlue = (side) => (side === 'a' ? BLUE_X[1] : BLUE_X[0]);
  const laneY = (side, slot) => { const s = side === 'a' ? 1 : -1; return [MID_Y + 24 * s, MID_Y, MID_Y - 24 * s, MID_Y + 13 * s, MID_Y - 13 * s, MID_Y + 6 * s][slot]; };
  function nearestOf(list, x, y, except) {
    let best = null, bd = 1e9;
    for (const b of list) { if (b === except || b.rag || b.scripted || !b.active) continue; const d = hyp(b.x - x, b.y - y); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  // ── positions ─────────────────────────────────────────────────────────────
  // Hockey is played in positions, and the between-plays game plays them: wingers in their
  // lanes, a centre, two defencemen, each with a job that depends on who has the puck and
  // where it is. `assignRoles` hands out the jobs that go to whoever's best placed (the
  // forward nearest the puck supports it, the next goes to the net), and `systemSpot` says
  // where a man with a given job stands.
  const isDef = (m) => m.slot === 3 || m.slot === 4;
  // THE SYSTEMS A CLUB PLAYS without the puck, as data. Each club gets one off its name
  // (`W.setSystem`); a style record can name one outright later.
  // - 1-2-2: one man in, two forwards hold the middle, the D give a fair gap. The default.
  // - 2-1-2: two in. The second takes away the D-to-D, the D stand up close and pinch
  //   often. More turnovers forced, more odd-man rushes given up.
  // - trap: nobody chases into their end; the first man waits at our blue line to steer
  //   the carrier wide, the D sit back. Little pressure, little risk.
  // `gap` is how far off the puck the D play in the neutral zone (more against a man coming
  // at speed); `pinch` how often the strong-side D steps up on a puck on the wall at the line.
  const SYSTEMS = {
    '1-2-2': { f2: false, trap: false, gap: 26, pinch: 0.25 },
    '2-1-2': { f2: true, trap: false, gap: 19, pinch: 0.55 },
    trap: { f2: false, trap: true, gap: 34, pinch: 0.05 },
  };
  W.system = { a: '1-2-2', h: '1-2-2' };
  W.setSystem = (side, name) => { W.system[side] = SYSTEMS[name] ? name : Object.keys(SYSTEMS)[hash('sys:' + (name || '')) % 3]; };
  const sysOf = (side) => SYSTEMS[W.system[side]] || SYSTEMS['1-2-2'];
  const pinchFor = { a: null, h: null };
  const laneSign = (side, slot) => Math.sign(laneY(side, slot) - MID_Y) || 0;
  function assignRoles(team, side, carrier) {
    const pk = W.puck, fw = team.filter((m) => !isDef(m) && m !== carrier && !m.rag);
    // HE KEEPS HIS JOB UNTIL ANOTHER MAN IS CLEARLY BETTER PLACED. Start from the order they
    // had and swap two only when the lower one is 5 ft nearer the puck: sorted fresh five times
    // a second, two men level with it traded jobs and crossed each other's paths all shift.
    const prev = roles[side], rank = { support: 0, net: 1, high: 2 }, dOf = (m) => hyp(m.x - pk.x, m.y - pk.y);
    fw.sort((a, b) => (rank[prev.get(a)] ?? 3) - (rank[prev.get(b)] ?? 3) || dOf(a) - dOf(b));
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i + 1 < fw.length; i++) if (dOf(fw[i]) > dOf(fw[i + 1]) + 5) [fw[i], fw[i + 1]] = [fw[i + 1], fw[i]];
    const r = new Map();
    fw.forEach((m, i) => r.set(m, ['support', 'net', 'high'][Math.min(i, 2)]));
    // the defenceman on the puck's side of the ice is the one who steps up to it
    const ds = team.filter(isDef);
    const strong = ds.reduce((best, d) => (!best || Math.abs(laneY(side, d.slot) - pk.y) < Math.abs(laneY(side, best.slot) - pk.y) ? d : best), null);
    for (const d of ds) r.set(d, d === strong ? 'strongD' : 'weakD');
    return r;
  }
  function systemSpot(m, side, phase, carrier, roles) {
    const pk = W.puck, dir = attackDir(side), px = pk.x, py = pk.y;
    const gOff = offGoal(side), gOwn = ownGoal(side), bOff = offBlue(side), bOwn = offBlue(side === 'a' ? 'h' : 'a');
    const role = roles.get(m) || 'high', ls = laneSign(side, m.slot), pSide = Math.sign(py - MID_Y) || 1;
    const inOffZone = (px - bOff) * dir > 0, inOwnZone = (bOwn - px) * dir > 0;
    if (phase === 'attack') {
      if (inOffZone) {
        // set up in the zone: the D on the points, a man at the net, one low in support,
        // one in the high slot; the point men slide toward the puck's side, and walk the line
        // a few feet either way and in and out as it moves round (standing on their spots they
        // stood still opposite the men covering them for seconds at a time)
        // (two sways, so that the puck moving one way as he sways the other doesn't stand him
        // still: on one, he and the man on him stood for six seconds)
        if (isDef(m)) return { tx: bOff + dir * (3 + 1.5 * Math.sin(W.t * 0.5 + m.seed * 1.7) + 0.8 * Math.sin(W.t * 1.3 + m.seed)), ty: MID_Y + ls * 17 + (py - MID_Y) * 0.22 + Math.sin(W.t * 0.7 + m.seed) * 5 + Math.sin(W.t * 1.9 + m.seed * 2.3) * 1.5, mv: 16, face: dir > 0 ? 0 : Math.PI };
        // (the man at the net works for his ground in front of the goalie, never still on it)
        if (role === 'net') return { tx: gOff - dir * (7 + 1.5 * Math.sin(W.t * 0.8 + m.seed)), ty: MID_Y - pSide * 3 + 3 * Math.sin(W.t * 0.65 + m.seed * 1.3), mv: 18 };
        if (role === 'support') return { tx: lerp(px, gOff - dir * 18, 0.45), ty: lerp(py, MID_Y, 0.35), mv: 20 };
        // ONE FORWARD ABOVE THE PUCK. The high man stays a few strides higher than it (but in
        // the zone), so a turnover low doesn't leave nobody between it and his own net.
        const hx = (gOff - dir * 27 - (px - dir * 6)) * dir > 0 ? px - dir * 6 : gOff - dir * 27;
        return { tx: (hx - bOff) * dir < 4 ? bOff + dir * 4 : hx, ty: MID_Y - (py - MID_Y) * 0.3, mv: 18 };
      }
      // the rush: wingers wide in their lanes and ahead of the puck, but onside (not into
      // the zone before it); the centre in support through the middle; the D trailing
      const onside = (x) => ((x - bOff) * dir > -1 ? bOff - dir * 1.5 : x);
      if (isDef(m)) return { tx: clamp(px - dir * 20, Math.min(gOwn, gOff) + 12, Math.max(gOwn, gOff) - 12), ty: MID_Y + ls * 11, mv: 20 };
      if (m.slot === 1 || role === 'high') return { tx: onside(px + dir * 6), ty: lerp(MID_Y, py, 0.25) + (m.slot === 1 ? 0 : ls * 8), mv: 22 };
      return { tx: onside(px + dir * 17), ty: MID_Y + ls * 23, mv: 23 };
    }
    // defending
    if (inOwnZone) {
      // in our end: the strong-side D takes the puck carrier in the corner, the other holds
      // the front of the net; the centre covers low; the wingers take the points
      const corner = Math.abs(px - gOwn) < 26 && Math.abs(py - MID_Y) > 11;
      if (isDef(m)) {
        if (role === 'strongD' && corner) return { tx: px + dir * 2, ty: py - pSide * 2, mv: 20, face: Math.atan2(py - m.y, px - m.x) };
        const nx = gOwn + dir * 8, ny = MID_Y + (role === 'strongD' ? pSide : -pSide) * 4;
        // A man of theirs parked in front of the net gets boxed out: he takes the ice on the
        // goal side of him and leans on him, a cross-check every second or so. The two of them
        // stood still against each other in front of the goalie for up to twenty seconds.
        let fx = null;
        for (const o of W.team[side === 'a' ? 'h' : 'a']) if (o.active && !o.rag && o !== carrier && hyp(o.x - nx, o.y - ny) < 8) { fx = o; break; }
        if (fx) {
          const gx = gOwn - fx.x, gy = MID_Y - fx.y, gl = hyp(gx, gy) || 1;
          if (hyp(fx.x - m.x, fx.y - m.y) < 3.6 && W.t > (m.chkAt || 0)) { m.chkAt = W.t + 1.1 + (m.seed % 4) * 0.15; W.act(m, 'shove', 0.5); fx.react = Math.max(fx.react || 0, 0.3); shoveOn(m, fx, W.t + 0.22, 0.5); }
          return { tx: fx.x + gx / gl * 2.6, ty: fx.y + gy / gl * 2.6, mv: 16, face: Math.atan2(fx.y - m.y, fx.x - m.x) };
        }
        return { tx: nx, ty: ny, mv: 18, face: Math.atan2(py - m.y, px - m.x) };
      }
      if (m.slot === 1) return { tx: gOwn + dir * 17, ty: lerp(MID_Y, py, 0.3), mv: 19, face: Math.atan2(py - m.y, px - m.x) };
      // a winger takes the point: on the man there, a stride inside him toward the net, and
      // with him as he walks the line
      const sx = bOwn - dir * 7, sy = MID_Y + ls * 16;
      let pm = null, pd = 22;
      for (const o of W.team[side === 'a' ? 'h' : 'a']) { if (!o.active || o.rag || !isDef(o)) continue; const d0 = hyp(o.x - sx, o.y - sy); if (d0 < pd) { pd = d0; pm = o; } }
      if (pm) {
        const gx = gOwn - pm.x, gy = MID_Y - pm.y, gl = hyp(gx, gy) || 1;
        return { tx: pm.x + gx / gl * 5, ty: pm.y + gy / gl * 5, mv: 19, face: Math.atan2(pm.y - m.y, pm.x - m.x) };
      }
      return { tx: sx, ty: sy, mv: 19, face: Math.atan2(py - m.y, px - m.x) };
    }
    // The neutral zone and theirs, by the club's system (`SYSTEMS`). One man goes (the
    // forechecker, handled in `ambient`); the rest play as below.
    const S = sysOf(side), opp = W.team[side === 'a' ? 'h' : 'a'];
    if (isDef(m)) {
      // THE PINCH: their man has it on the wall at our line in their end, and the strong-side
      // D steps up on him rather than backing off. Decided once a carrier, by the system and
      // his own checking; a pinch that's beaten leaves an odd-man rush the other way.
      if (role === 'strongD' && inOffZone && carrier && Math.abs(py - MID_Y) > 14 && (px - bOff) * dir < 22) {
        const P = pinchFor[side];
        if (!P || P.c !== carrier) pinchFor[side] = { c: carrier, go: rand() < S.pinch * (0.6 + 0.8 * (m.rt || RT0).check) };
        if (pinchFor[side].go) return { tx: px - dir * 1.5, ty: py, mv: 23, face: Math.atan2(py - m.y, px - m.x) };
      }
      // GAP, AS COACHES TEACH IT: three sticks off him at their blue line, two at the red, one
      // at ours (about 15 ft closing to 5), so the D meets him at our line rather than backing
      // in. The system scales it (a 2-1-2 tighter, a trap looser), and a man coming at speed
      // gets a few feet more. The strong-side D takes him inside-out, between him and the
      // middle; the other holds his lane, drawn in a little.
      // (docs/reference/bibliography.md: Hockey Canada's defence overview, gap control)
      const vIn = carrier ? clamp(-((carrier.vx || 0) * dir), 0, 24) : 0;
      const prog = clamp((px - bOff) / ((bOwn - bOff) || 1), 0, 1);
      // (not through a play the booth is staging: a D that close gets into the passes it called)
      const gap = W.puckScripted || (carrier && carrier.scripted) ? S.gap + vIn * 0.5 : lerp(15, 5, prog) * (S.gap / 26) + vIn * 0.3;
      const ty = role === 'strongD' && carrier ? lerp(py, MID_Y, 0.3) : MID_Y + ls * 11 + (py - MID_Y) * 0.2;
      return { tx: (inOffZone ? bOff - dir * (S.trap ? 34 : 22) : clamp(px - dir * gap, Math.min(bOwn, bOff) - 30, Math.max(bOwn, bOff) + 30)), ty, mv: 19, face: dir > 0 ? Math.PI : 0 };
    }
    // THE SECOND FORECHECKER (a 2-1-2, in their end): on their other D, shading the pass
    // across to him
    if (S.f2 && inOffZone && carrier && role !== 'high') {
      let oD = null, bd = 1e9;
      for (const o of opp) { if (!o.active || o.rag || o === carrier || !isDef(o)) continue; const d0 = hyp(o.x - px, o.y - py); if (d0 < bd) { bd = d0; oD = o; } }
      if (oD) return { tx: lerp(oD.x, px, 0.3) - dir * 1.5, ty: lerp(oD.y, py, 0.3), mv: 23 };
    }
    // THE BACKCHECK: the high man comes back goal-side of their most dangerous man without the
    // puck, the one nearest our net, rather than holding his lane
    if (role === 'high' && !inOffZone) {
      let th = null, bd = 1e9;
      for (const o of opp) { if (!o.active || o.rag || o === carrier || isDef(o)) continue; const d0 = Math.abs(o.x - gOwn); if (d0 < bd) { bd = d0; th = o; } }
      if (th) return { tx: th.x - dir * 4, ty: th.y + (MID_Y - th.y) * 0.15, mv: 23, face: Math.atan2(py - m.y, px - m.x) };
    }
    // the rest hold the middle lanes a stride back (deeper in a trap)
    return { tx: px - dir * (S.trap ? 24 : 14), ty: MID_Y + ls * 14 + (py - MID_Y) * 0.3, mv: 21 };
  }
  const roles = { a: new Map(), h: new Map() }, roleAt = {};

  // ── keeping it and taking it ──────────────────────────────────────────────
  const RT0 = { skate: 0.5, hands: 0.5, pass: 0.5, check: 0.5 };
  // HOW MUCH CONTROL HE HAS, 0 to 1: his hands, less what he's asking of them (speed, a hard
  // turn), less the man on him (a man on the side he's shielding it from counts for less), less
  // what his last touch left him (`shaky`: a bobble, a check he rode out), less how long he's
  // had it (`held`, seconds: past a second and a half he's playing with it in front of them,
  // and every second more is a little more of it to take). dribble reads it.
  function control(m, opp, held = 0) {
    const rt = m.rt || RT0, sp = hyp(m.vx || 0, m.vy || 0);
    let press = 0;
    for (const o of opp) {
      if (!o.active || o.rag) continue;
      const d = hyp(o.x - m.x, o.y - m.y);
      if (d > 7) continue;
      const lv = -(o.x - m.x) * Math.sin(m.h) + (o.y - m.y) * Math.cos(m.h), shielded = m.protect && Math.sign(lv) === m.protect;
      press = Math.max(press, (7 - d) / 7 * (0.7 + 0.6 * (o.rt || RT0).check) * (shielded ? 0.55 : 1));
    }
    return clamp(0.5 + 0.45 * rt.hands - 0.22 * clamp(sp / 24, 0, 1) - 0.2 * clamp(Math.abs(m.turnRate || 0) / 3, 0, 1) - 0.3 * press - (m.shaky || 0) - 0.2 * (1 - (m.stam ?? 1)) - 0.07 * clamp(held - 1.5, 0, 4), 0.05, 1);
  }
  // HOW OPEN A PASSING LANE IS: along the line from the carrier to the man, how much sooner
  // the puck gets to each point than the quickest of theirs can get his stick there (a stick
  // reaches a couple of feet, so he needs to be that much less far). Negative: he gets there
  // first. Judged on the line as it is now, at the speed the pass would go.
  const STICK_T = 0.1;
  function laneMargin(c, to, spd, opp) {
    const dx = to.x - c.x, dy = to.y - c.y, L = hyp(dx, dy) || 1;
    let margin = 9, who = null;
    for (const o of opp) {
      if (!o.active || o.rag || o.scripted || o.kind !== 'skater') continue;
      // (nowhere near the line: skip the sampling)
      const t0 = clamp(((o.x - c.x) * dx + (o.y - c.y) * dy) / (L * L), 0, 1);
      if (hyp(c.x + dx * t0 - o.x, c.y + dy * t0 - o.y) > 18) continue;
      for (let f = 0.15; f < 0.96; f += 0.1) {
        const m = reachIn(o, c.x + dx * f, c.y + dy * f) - STICK_T - flightT(L * f, spd);
        if (m < margin) { margin = m; who = o; }
      }
    }
    return { margin, o: who };
  }
  // The same for a pass already on its way, along the line it's really on.
  function pathMargin(pk, to, opp) {
    const k = 0.35, f = (t) => (1 - Math.exp(-k * t)) / k, tt = flightT(hyp(to.x - pk.x, to.y - pk.y), hyp(pk.vx, pk.vy));
    let margin = 9, who = null;
    for (const o of opp) {
      if (!o.active || o.rag || o.scripted || o.kind !== 'skater') continue;
      for (let t = 0.06; t < tt; t += 0.06) {
        const s = f(t), m = reachIn(o, pk.x + pk.vx * s, pk.y + pk.vy * s) - STICK_T - t;
        if (m < margin) { margin = m; who = o; }
      }
    }
    return { margin, o: who };
  }
  // A DEFENDER GOES AT THE CARRIER, by stick or by body, and what he gets depends on where he
  // is, not on a roll alone. Each man tries at most every so often.
  // - A stick check needs his blade near the puck: better the closer it is, worse if the
  //   carrier is shielding it from his side, better the shakier the carrier. A miss costs
  //   little but a moment.
  // - A body check needs closing speed: harder in, against the boards, on a man off balance,
  //   the better. It knocks the puck loose rather than winning it. A miss takes him out of the
  //   play: he goes by, and is a while getting back.
  // Returns true when the puck came off the carrier.
  function checkOn(m, c) {
    if (m.scripted || m.rag || m.blend || !m.stick || m.act || W.t < (m.tryAt ?? 0)) return false;
    const dx = c.x - m.x, dy = c.y - m.y, d = hyp(dx, dy);
    if (d > 4 || d < 0.01) return false;
    const pk = W.puck, rt = m.rt || RT0, crt = c.rt || RT0, ctl = c.ctl ?? 0.7;
    const close = ((m.vx || 0) - (c.vx || 0)) * dx / d + ((m.vy || 0) - (c.vy || 0)) * dy / d;
    const wall = c.y < 9 || c.y > RW - 9 || c.x < 16 || c.x > RL - 16;
    const bw = bladeWorld(m, W.t, true), toPuck = hyp(bw[0] - pk.x, bw[1] - pk.y);
    const lv = -(m.x - c.x) * Math.sin(c.h) + (m.y - c.y) * Math.cos(c.h), shielded = c.protect && Math.sign(lv) === c.protect;
    // (he picks the one that's on: a man coming in hard with the shoulder, otherwise the stick)
    if (close > 7 && d < 3.2 && rt.check > 0.35) {
      const balance = 0.5 * crt.skate + 0.5 * ctl;
      const p = clamp(close / 22, 0, 1) * (0.45 + 0.55 * rt.check) * (1.15 - balance) * (wall ? 1.35 : 1);
      m.tryAt = W.t + 1.6;
      W.act(m, 'shove', 0.5);
      if (rand() < p) {
        W.act(c, 'stagger', 0.6); c.react = 0.5; c.shaky = 0.4;
        W.loose((c.vx || 0) * 0.5 + (rand() - 0.5) * 14, (c.vy || 0) * 0.5 + (wall ? (MID_Y - c.y) * 0.3 : (rand() - 0.5) * 14), 0);
        W.sfx('check', { soft: !wall, x: c.x, y: c.y }); if (wall) W.boardShake = Math.max(W.boardShake, 0.3);
        return true;
      }
      // missed him: carried on past where he was, and a while turning back
      m.tx = m.x + (m.vx || 0) * 0.7; m.ty = m.y + (m.vy || 0) * 0.7; m.beaten = W.t + 0.7; m.tryAt = W.t + 2.4;
      c.shaky = Math.max(c.shaky || 0, 0.1);
      return false;
    }
    if (toPuck > 3.2) return false;
    const p = clamp(1 - toPuck / 3.2, 0, 1) * (shielded ? 0.35 : 1) * (1.2 - ctl) * (0.5 + 0.5 * rt.hands) * 0.55;
    m.tryAt = W.t + 0.7 + rand() * 0.4;
    W.act(m, rand() < 0.5 ? 'poke' : 'lift', 0.35);
    W.sfx('stick', { x: m.x });
    if (rand() >= p) { c.shaky = Math.max(c.shaky || 0, 0.08); return false; }
    // knocked off his stick: the checker has it if it's on his blade, otherwise it squirts away
    if (toPuck < 1.6 && W.armUp !== m.side) { W.loose(0, 0); W.give(m, true); }
    // (his stick was last on it, so it's his side's puck for offside: poked into his own end,
    // nobody of theirs in there is offside)
    else { const a = Math.atan2(pk.y - m.y, pk.x - m.x) + (rand() - 0.5) * 1.2; W.loose(Math.cos(a) * 12 + (c.vx || 0) * 0.3, Math.sin(a) * 12 + (c.vy || 0) * 0.3, 0); pk.owner = m.side; }
    c.shaky = 0.25;
    return true;
  }

  function ambient(dt) {
    const pk = W.puck, A = W.amb;
    const carrier = pk.carrier;
    // how long the man with it has had it: the longer, the less control he has (`control`), the
    // more of them come at him, and the sooner he moves it
    if (carrier !== A.heldBy) { A.heldBy = carrier; A.heldAt = W.t; }
    const held = carrier && carrier.kind === 'skater' ? W.t - A.heldAt : 0;
    const free = !W.puckScripted && !W.frozen;
    // a goalie with it plays it up to a defenceman
    if (free && pk.held && pk.held.kind === 'goalie' && W.t > A.holdUntil) {
      const g = pk.held; const d = nearestOf(W.mates(g.side).filter((b) => b.slot >= 3), g.x, g.y);
      if (d) { pk.held = null; g.gloveW = 0; g.gloveHold = false; W.pass(g, d, 50); pk.from = g; pk.fromT = W.t; }
    }
    if (free && carrier && carrier.kind === 'skater') A.poss = carrier.side;
    const poss = A.poss;
    for (const side of ['a', 'h']) {
      const dir = attackDir(side), team = W.mates(side), opp = W.mates(side === 'a' ? 'h' : 'a');
      const attacking = poss === side && (carrier || pk.target);
      const loose = !carrier && !pk.target && !pk.held;
      // one man chases a loose puck or forechecks the carrier, sticky so it doesn't flicker
      // A DEFENCEMAN ISN'T THE FORECHECKER OUT OF HIS OWN END. Picked from all five, a D went
      // after it at their line and left his post, with the strong-side D in the corner too.
      // Re-picked every 2.5 s, the new man has to be 6 ft nearer than the old to take over.
      const ownEnd = (offBlue(side === 'a' ? 'h' : 'a') - pk.x) * dir > 0;
      const chasers = ownEnd ? team : team.filter((m) => !isDef(m));
      let fore = A.fore[side];
      if (!fore || !fore.active || fore.rag || fore.scripted || (!ownEnd && isDef(fore)) || W.t - (A.foreAt?.[side] || 0) > 2.5) {
        const near = nearestOf(chasers.length ? chasers : team, pk.x, pk.y);
        const keep = fore && fore.active && !fore.rag && !fore.scripted && (ownEnd || !isDef(fore)) && near
          && hyp(fore.x - pk.x, fore.y - pk.y) < hyp(near.x - pk.x, near.y - pk.y) + 6;
        if (!keep) fore = near;
        A.fore[side] = fore; A.foreAt = A.foreAt || {}; A.foreAt[side] = W.t;
      }
      // a loose puck gets one more man, the nearest forward if he's within 6 ft of it: the rest
      // keep their spots (anyone within 10 ft going for it was the swarm on every loose puck)
      const help = !carrier && !pk.target && !pk.held ? nearestOf(chasers, pk.x, pk.y, fore) : null;
      const helper = help && hyp(help.x - pk.x, help.y - pk.y) < 6 ? help : null;
      // A MAN WHO HOLDS IT GETS A SECOND MAN ON HIM. Past two and a half seconds their next
      // nearest comes at him too, from the goal side, to take it or take his time away.
      const fore2 = carrier && carrier.side !== side && carrier.kind === 'skater' && !carrier.scripted && held > 2.5 ? nearestOf(team, carrier.x, carrier.y, fore) : null;
      // the jobs are handed out five times a second, not every step: nobody changes role faster
      if (W.t - (roleAt[side] ?? -9) > 0.2) { roleAt[side] = W.t; roles[side] = assignRoles(team, side, carrier); }
      // (one of his side the play has going at the man with the puck already: a second man on
      // him only got in his road, along the boards for seconds once)
      const onHim = carrier && team.some((o) => o.scripted && o.charging === carrier);
      for (const m of team) {
        if (m.scripted || m.rag || m.blend || !W.frozen) m.idle = null;
        // (control is the between-plays game's: anyone else's puck is on the leash)
        m.ctl = null;
        if (m.shaky) m.shaky = Math.max(0, m.shaky - dt * 0.6);
        // STAMINA. The same five play all night: flat out drains a man (a good skater less),
        // easy skating gives a little back, and a whistle gives most. A tired man is slower to
        // his spot and off the mark, and has less control of the puck.
        m.stam = clamp((m.stam ?? 1) + dt * (W.frozen ? 0.05 : m.effort > 0.7 ? -0.006 * (1.3 - (m.rt || RT0).skate) : 0.004), 0.4, 1);
        if (m.run && (W.t >= m.run.until || m === carrier || W.frozen)) m.run = null;
        if (m.scripted || m.rag || m.blend) continue;
        const isD = m.slot === 3 || m.slot === 4;
        let tx, ty, mv = 19, snap = false;
        // (a man a pass is coming to keeps the facing he opened up to it with)
        m.face = pk.target === m && m.simFace != null ? m.simFace : null;
        if (W.frozen) {
          // Whistle: he coasts to a stop, then keeps moving while play's stopped, a slow loop
          // round where he pulled up, drifting a stride clear of any man of theirs by him.
          // (Coasted to a stop and left there, two of them stood face to face for a quarter of
          // a minute while a man hurt on the boards was seen to.)
          const I = m.idle || (m.idle = { x: m.x + m.vx * 0.5, y: m.y + m.vy * 0.5, t: W.t });
          if (W.t - I.t < 1.2) { tx = m.x + m.vx * 0.5; ty = m.y + m.vy * 0.5; mv = 6; }
          else {
            for (const o of opp) {
              if (o.kind !== 'skater' || o.rag) continue;
              const ox = I.x - o.x, oy = I.y - o.y, od = hyp(ox, oy);
              if (od < 10 && od > 0.01) { const k = (10 - od) * dt * 0.8 / od; I.x += ox * k; I.y += oy * k; }
            }
            const c0 = insideRink(I.x, I.y, 8); if (c0) { I.x = c0.x; I.y = c0.y; }
            const a = W.t * 0.8 + m.seed * 2.1;
            tx = I.x + Math.cos(a) * 3.5; ty = I.y + Math.sin(a) * 2.6; mv = 4.5;
          }
        } else if (m === carrier) {
          // (in the zone is where the PUCK is: a man over the line with it just out is out, and
          // carrying it back in would put any man of his still in there offside)
          const inZone = W.calls.zone[side] && (m.x - offBlue(side)) * dir > -3;
          // HE DOESN'T TAKE IT IN WITH A MAN OF HIS OFFSIDE. Coming up on their line with one
          // of his still in the zone, he holds up short of it, cutting across, until the man's
          // back out to the line; then he goes.
          const toLine = (offBlue(side) - m.x) * dir;
          const holdUp = !inZone && toLine < 24 && team.some((o) => o !== m && o.kind === 'skater' && !o.rag && W.overLine(o));
          if (holdUp) {
            const across = m.y > MID_Y + 8 ? -1 : m.y < MID_Y - 8 ? 1 : Math.sign(Math.sin(W.t * 0.6 + m.seed)) || 1;
            tx = offBlue(side) - dir * 9; ty = m.y + across * 12; mv = 13; snap = true;
          } else if (!inZone) { tx = m.x + dir * 30; ty = laneY(side, m.slot) * 0.6 + MID_Y * 0.4 + Math.sin(W.t * 0.9 + m.seed) * 9; mv = 23; }
          else if (isD) {
            // a defenceman with it in the zone walks the line, looking for a lane
            // (a stride inside it, so a bobble at the line doesn't put it out and his forwards offside)
            tx = offBlue(side) + dir * 6; ty = MID_Y + Math.sin(W.t * 0.7 + m.seed) * 17; mv = 12;
            m.face = dir > 0 ? 0 : Math.PI;
          } else {
            // cycle: down the wall to below the dots, behind the net line, back up the half-wall
            const ph = (W.t * 0.18 + m.seed * 0.1) % 1;
            const wall = m.y > MID_Y ? RW - 9 : 9;
            const gx = offGoal(side);
            if (ph < 0.4) { tx = gx - dir * 22; ty = wall; } else if (ph < 0.7) { tx = gx - dir * 6; ty = lerp(wall, MID_Y, 0.4); } else { tx = gx - dir * 34; ty = lerp(wall, MID_Y, 0.25); }
            mv = 17;
          }
        } else if (loose && (m === fore || m === helper)) {
          // after it flat out, to where he'll meet it, and through it rather than creeping up;
          // close to it he turns to it so his stick comes round to it, as a man the director
          // sends for it does (`pursue`). (Run onto it, two of them stood on a puck dead in the
          // corner for ten seconds, neither with it in front of his stick.)
          const p = W.intercept(m, 24); [tx, ty] = p; mv = 24; m.through = W.t + 0.1;
          const dp = hyp(pk.x - m.x, pk.y - m.y);
          if (dp < 5) { m.face = Math.atan2(pk.y - m.y, pk.x - m.x); if (dp < 1.5) { tx = pk.x - (pk.x - m.x) / (dp || 1) * 1.8; ty = pk.y - (pk.y - m.y) / (dp || 1) * 1.8; mv = 8; } }
        } else if (m.run && attacking) {
          // a man a pass play has sent somewhere goes there flat out: into the space for a
          // give-and-go's return, to the net after his drop pass, on through for a stretch
          tx = m.run.x; ty = m.run.y; mv = m.run.v; m.through = W.t + 0.1;
        } else if (m === fore && !attacking && !onHim) {
          // the forechecker: on the man with the puck
          const c2 = carrier || pk;
          if (carrier && carrier.scripted && W.puckScripted) {
            // A play the director is staging isn't his to win, so he works for it: on the man,
            // shoulder to shoulder, round toward the puck and back with him as he moves (the
            // battle pass has his stick at it). Aimed through the man he leaned on him, and the
            // two of them stood locked together for seconds.
            const dd = hyp(m.x - carrier.x, m.y - carrier.y), a0 = Math.atan2(m.y - carrier.y, m.x - carrier.x) + Math.sin(W.t * 1.3 + m.seed) * 0.35;
            tx = carrier.x + Math.cos(a0) * 2.6 + carrier.vx * 0.25; ty = carrier.y + Math.sin(a0) * 2.6 + carrier.vy * 0.25; mv = dd > 6 ? 24 : 15;
          } else if (sysOf(side).trap && carrier && (c2.x - offBlue(side)) * dir > 0) {
            // (a trap doesn't chase into their end: he waits at our line, on the middle side
            // of the man, to turn him to the wall)
            tx = offBlue(side) - dir * 6; ty = lerp(MID_Y, c2.y, 0.5); mv = 20;
          } else { tx = c2.x - dir * 1.5; ty = c2.y + (MID_Y - c2.y) * 0.12; mv = 24; }
        } else if (m === fore2 && !onHim) {
          tx = carrier.x - dir * 2.5 + carrier.vx * 0.3; ty = carrier.y + (MID_Y - carrier.y) * 0.1 + carrier.vy * 0.3; mv = 23;
        } else {
          // everyone else plays his position (see `systemSpot`)
          const sp = systemSpot(m, side, attacking ? 'attack' : 'defend', carrier, roles[side]);
          tx = sp.tx; ty = sp.ty; mv = sp.mv; if (sp.face != null) m.face = sp.face;
        }
        // Out of the road of his own man with the puck: a spot in the lane ahead of him moves
        // to the side of it, or he'd skate a stride in front of him and hold him up.
        // (not a man a pass play sent into that lane: he's there to have it)
        if (carrier && carrier !== m && carrier.side === side && !(m.run && attacking)) {
          const cv = hyp(carrier.vx, carrier.vy), hx = cv > 4 ? carrier.vx / cv : Math.cos(carrier.h), hy = cv > 4 ? carrier.vy / cv : Math.sin(carrier.h);
          const ax = tx - carrier.x, ay = ty - carrier.y, along = ax * hx + ay * hy, lat = -ax * hy + ay * hx;
          if (along > -4 && along < 30 && Math.abs(lat) < 9) {
            const nl = (Math.sign(lat) || Math.sign(-(m.x - carrier.x) * hy + (m.y - carrier.y) * hx) || 1) * 9;
            tx = carrier.x + hx * along - hy * nl; ty = carrier.y + hy * along + hx * nl;
          }
        }
        // ONSIDE. With the puck outside their zone nobody of ours goes over the line ahead of
        // it: whatever his spot, he holds at the line (a man left in the zone comes back out
        // to it) and goes in once it's in. Under a delayed offside every one of ours goes back
        // out to the line to tag up, and doesn't touch it until they all have. (Not through a
        // play the director is staging: where its men go is the sim's, and held at the line
        // the man a pass was coming to started from too far back, and the shot came late.)
        if (!W.frozen && !W.puckScripted && m !== carrier) {
          const C = W.calls, bl = offBlue(side);
          // (a man still in there when it comes out hurries: his side can't go back in until he's out)
          if ((!C.zone[side] || (C.delayed && C.delayed.side === side)) && (tx - bl) * dir > -3) { tx = bl - dir * 3; if (C.delayed || pastLine(m, side, 0)) mv = Math.max(mv, 23); }
        }
        const c = insideRink(tx, ty, 2.5); if (c) { tx = c.x; ty = c.y; }
        // HE DOESN'T SNAP TO A NEW IDEA. Where he should be changes as the play does (a pass
        // turns the carrier into a support man, a turnover turns attack into defence), and a
        // man who went there at once braked and reversed on the spot. The spot is followed
        // with a short lag instead, so he carries on a moment and swings round. A man after a
        // loose puck goes straight where it's going.
        // (a man who missed his check goes on by before he can turn back to it)
        if (m.beaten > W.t) { tx = m.tx; ty = m.ty; }
        const kT = snap || m.through > W.t || !Number.isFinite(m.tx) ? 1 : 1 - Math.exp(-dt * 4);
        // (his legs: a quick man is a little quicker to his spot and off the mark, and a man
        // with the puck gives up a stride for it, more the poorer his hands)
        const rt = m.rt || RT0;
        m.tx += (tx - m.tx) * kT; m.ty += (ty - m.ty) * kT;
        const st = m.stam ?? 1;
        m.maxV = mv * (0.93 + 0.14 * rt.skate) * (0.88 + 0.12 * st) * (m === carrier ? 0.97 - 0.05 * (1 - rt.hands) : 1); m.acc = 26 * (0.88 + 0.24 * rt.skate) * (0.9 + 0.1 * st);
        if (m === carrier && free) m.ctl = control(m, opp, held);
        // what he does with his stick and his eyes
        m.protect = 0; m.keep = 0; m.defend = null; m.look = null;
        if (m === carrier) {
          // (shielding it with a man on him; with one coming, carrying it on the side away from him)
          const th = nearestOf(opp, m.x, m.y), dth = th ? hyp(th.x - m.x, th.y - m.y) : 99;
          if (dth < 11) {
            const lv = -(th.x - m.x) * Math.sin(m.h) + (th.y - m.y) * Math.cos(m.h);
            if (dth < 5.5) m.protect = lv >= 0 ? 1 : -1; else if (!m.scripted && free) m.keep = lv >= 0 ? 1 : -1;
          }
        } else if (carrier && carrier.side !== side && hyp(m.x - pk.x, m.y - pk.y) < 13) {
          m.defend = [pk.x, pk.y];
        } else if (pk.target === m || (carrier && carrier.side === side && hyp(m.x - pk.x, m.y - pk.y) < 40)) {
          m.look = [pk.x, pk.y, 0.2];
        }
      }
      if (!free) continue;
      // possession: pick up a loose puck once it's within reach of his stick and his blade
      // has had a moment to get to it (rig.js reaches it out to `reachTo`)
      // (not by a side under a delayed offside: touched before they've tagged up, it's called)
      // (nor by the side a delayed penalty is on: their touch is the whistle, and the play the
      // booth calls decides when that comes, so here they go after it and never quite have it)
      if (loose && pk.z < 1 && !pk.inNet && !(W.calls.delayed && W.calls.delayed.side === side) && W.armUp !== side) {
        for (const m of team) {
          if (m.scripted || m.rag || m.blend || !m.stick || pk.home === m) continue;
          // (in front of his stick, or at his skates, as the man sent for it has it: see `pursue`)
          if ((inReach(m, pk.x, pk.y) || hyp(pk.x - m.x, pk.y - m.y) < 1.4) && hyp(pk.vx, pk.vy) < 45) {
            if (m.inReachAt == null) m.inReachAt = W.t;
            m.reachTo = [pk.x, pk.y];
            if (W.t - m.inReachAt > 0.08 && W.t - (m.bobbleAt ?? -9) > 0.35) { m.inReachAt = null; if (W.take(m)) { W.sfx('receive'); break; } }
          } else { m.inReachAt = null; if (m.reachTo && pk.target !== m) m.reachTo = null; }
        }
      }
      // a carrier whose touch got away from him has lost it: it goes on as it was going
      if (carrier && carrier.side === side && carrier.lost) {
        carrier.lost = false; carrier.shaky = Math.max(carrier.shaky || 0, 0.3);
        W.loose(pk.vx, pk.vy, 0);
        continue;
      }
      // the men of theirs on him go at it (a turnover just made gets a moment's grace)
      if (carrier && carrier.side !== side && carrier.kind === 'skater' && W.t - A.lastTurn > 0.8) {
        for (const m of team) if (checkOn(m, carrier)) { A.lastTurn = W.t; break; }
      }
    }
    // (a give-and-go that's come apart: the passer's been taken out of it, or they have it)
    {
      const G = A.gg;
      if (G && (W.t - G.t0 > 3.5 || G.passer.rag || G.passer.scripted || G.mate.rag || G.mate.scripted || (pk.carrier && pk.carrier.side !== G.passer.side) || (pk.carrier && pk.carrier !== G.mate && pk.carrier !== G.passer))) { G.passer.run = null; A.gg = null; }
    }
    if (!free || !carrier || carrier.kind !== 'skater' || pk.carrier !== carrier) return;
    // the carrier moves it
    const side = carrier.side, dir = attackDir(side);
    // THE GIVE-AND-GO COMES BACK. The man it was given to has it a moment, still moving, and
    // plays it straight back to the passer in the space he skated into, if there's a lane to
    // him; if not, he keeps it and the play goes on from him.
    if (A.gg && carrier === A.gg.mate && W.t - A.heldAt > 0.3) {
      const G = A.gg, opp = W.mates(side === 'a' ? 'h' : 'a');
      A.gg = null;
      // (into a tight lane too: that it might be picked off is the risk of the play)
      const back = laneMargin(carrier, G.passer, 50, opp).margin > -0.3 && hyp(G.passer.x - carrier.x, G.passer.y - carrier.y) < 60;
      if (back) {
        A.passTry = W.t; A.nextPass = W.t + 1 + rand() * 1.2;
        makePass(carrier, G.passer, 'give', opp);
        return;
      }
      G.passer.run = null;
    }
    // (held a second with a man of theirs on him, he moves it now rather than at his next look)
    // (and in a battle, a man on him and sticks going, sooner: a quick bump to a man close by
    // beats waiting to have it taken)
    const pressed = held > (carrier.tussle ? 0.5 : 1) && W.t - (A.passTry ?? -9) > 0.6 && W.mates(side === 'a' ? 'h' : 'a').some((o) => !o.rag && hyp(o.x - carrier.x, o.y - carrier.y) < 6);
    if (W.t > A.nextPass || pressed) {
      A.passTry = W.t;
      // in the zone it moves quicker, man to man; through the neutral zone a carrier skates more
      const zone = (carrier.x - offBlue(side)) * dir > 0;
      // (an NHL touch is a second or two: tracking has forwards on it ~27 s a game in the zone,
      // spread over dozens of touches)
      A.nextPass = W.t + (zone ? 0.8 + rand() * 1.2 : 1.1 + rand() * 1.8);
      const team = W.mates(side).filter((m) => m !== carrier && !m.scripted && !m.rag && !m.blend && m.stick);
      const opp = W.mates(side === 'a' ? 'h' : 'a');
      const neutral = Math.abs(carrier.x - RL / 2) < 18;
      const press = opp.some((o) => hyp(o.x - carrier.x, o.y - carrier.y) < 7);
      // (put in from his own side of the red line, it's icing: he gets over it first)
      const overRed = (carrier.x - RL / 2) * dir > 1.5;
      const cy = carrier.y > MID_Y ? RW - 6 : 6;
      // CARRY IT IN IF HE CAN. A carried entry makes two to five times the shots a dump does
      // (zone-entry tracking), so with room in front he keeps it; stood up at their line, he
      // dumps it more often than not.
      const upFront = opp.some((o) => !o.rag && hyp(o.x - carrier.x, o.y - carrier.y) < 10 && (o.x - carrier.x) * dir > 1);
      if (neutral && press && overRed && rand() < (upFront ? 0.55 : 0.12)) {
        // dump it in and go get it
        // released at contact, as every shot is, so it leaves the blade
        W.act(carrier, 'dump', SHOTS.dump.dur);
        W.schedule(releaseAt('dump'), () => { if (W.puck.carrier === carrier) W.dumpTo(carrier, offGoal(side) + dir * 4, cy, 64); });
        return;
      }
      // HE SHOOTS. In their zone, in shooting range and not off at a bad angle, a man puts it on
      // net rather than move it again. Only the sim's shots are on goal, so this one misses: wide
      // of a post, or into a man of theirs in the lane. It's an attempt, not a shot on goal, so
      // the booth's count stays true. A side behind (W.down) or with the numbers shoots more.
      {
        const gx = offGoal(side), dGoal = hyp(gx - carrier.x, MID_Y - carrier.y);
        const angle = Math.abs(carrier.y - MID_Y) / Math.max(1, Math.abs(gx - carrier.x));
        const behindDown = (W.down?.[side] ?? 0) > 0;
        if (zone && dGoal < (isDef(carrier) ? 62 : 42) && dGoal > 12 && angle < 0.6 && Math.abs(carrier.y - MID_Y) < 20 && (gx - carrier.x) * dir > 10 && !W.puckScripted && !W.script && !carrier.scripted
          && rand() < (isDef(carrier) ? 0.3 : 0.45) + (behindDown ? 0.2 : 0)) {
          const T = isDef(carrier) ? (rand() < 0.5 ? 'slap' : 'wrist') : (rand() < 0.6 ? 'wrist' : 'snap');
          const sd = rand() < 0.5 ? 1 : -1, ty = MID_Y + sd * (NET_HALF + 2.2 + rand() * 3.5);
          W.act(carrier, T, SHOTS[T].dur); W.shotStyle(carrier, T, fxRand);
          W.schedule(releaseAt(T), () => {
            if (W.puck.carrier !== carrier || W.allowGoal || W.puckScripted || W.script || carrier.scripted) return;
            // (looked for the same way as the sim's are, once: a lane to miss through. With no
            // lane he shoots anyway, and somebody wears it)
            const tz = 0.3 + rand() * 1.2, q = rand() < 0.7 ? W.shotPlan({ kind: 'wide', type: T, by: carrier, def: side === 'a' ? 'h' : 'a', seed: hash(`miss${W.n}${carrier.seed}`), easy: true }).pick() : null;
            W.shoot(carrier, q ? q.tgt : [gx + dir * 2, ty, tz], q ? q.spd : T === 'slap' ? 104 : 82, T, q);
            W.sfx('shot', { type: T });
            W.emit('attempt', { from: carrier, staged: false });
          });
          return;
        }
      }
      // A SIDE A MAN SHORT CLEARS IT. Icing isn't called on them, so pressed in his own end a
      // man on the kill fires it the length of the ice and they get a change of shape.
      const short = W.mates(side).length < W.mates(side === 'a' ? 'h' : 'a').length;
      if (short && press && (carrier.x - RL / 2) * dir < -25 && rand() < 0.5) {
        W.act(carrier, 'dump', SHOTS.dump.dur);
        W.schedule(releaseAt('dump'), () => { if (W.puck.carrier === carrier) W.dumpTo(carrier, offGoal(side) + dir * 6, MID_Y + (cy - MID_Y) * 0.6, 82); });
        return;
      }
      // THE PLAYS. Each man of his is weighed as somewhere to put it, and the pass is called for
      // what it is (passPlay):
      // - in the zone: back to the points, D to D, low to high, and the slot pass, to a forward
      //   open in front of their net with a clean lane to him (the pass the play's been working for)
      // - through the neutral zone: ahead to a winger in his lane, and the drop. Coming on to
      //   their line with a man in front of him, he leaves it for the forward trailing him and
      //   takes his man to the net with him.
      // - out of his own end: the stretch, long, to a forward already over our blue line, if the
      //   lane's clean at the speed a stretch goes
      // (and only through a lane they can't get a stick into first: the worse it is for the
      // poorer passer, who can't thread it)
      const prt = (carrier.rt || RT0).pass;
      const ownEnd = (carrier.x - RL / 2) * dir < -10;
      const atLine = !zone && (offBlue(side) - carrier.x) * dir < 28 && (carrier.vx || 0) * dir > 6;
      const stoodUp = opp.some((o) => !o.rag && hyp(o.x - carrier.x, o.y - carrier.y) < 16 && (o.x - carrier.x) * dir > 2);
      // A SIDE BEHIND PUSHES, and so does a side with the numbers going the other way. Behind on
      // the scoreboard (W.down, from the director) or on an odd-man rush (more of ours than theirs
      // between him and their net), nothing goes back the way he came outside his own end: no
      // drop, no regroup to the red line. They go to the net.
      const ahead = (q) => (q.x - carrier.x) * dir > -2 && (offGoal(side) - q.x) * dir > 0;
      const oddMan = !ownEnd && team.filter((m) => !m.rag && ahead(m)).length + 1 > opp.filter((o) => !o.rag && o.kind === 'skater' && ahead(o)).length;
      const urgent = !W.script && !W.puckScripted && ((W.down?.[side] ?? 0) > 0 || oddMan);
      let best = null, bs = -1e9, bcall = null;
      for (const m of team) {
        const open = Math.min(20, ...opp.map((o) => hyp(o.x - m.x, o.y - m.y)));
        const fwd = (m.x - carrier.x) * dir;
        const d = hyp(m.x - carrier.x, m.y - carrier.y);
        const trail = !isDef(m) && fwd < -3 && d < 18;
        const stretch = ownEnd && !isDef(m) && fwd > 35 && d > 50 && (m.x - RL / 2) * dir > -(RL / 2 - BLUE_X[0]) + 2;
        if (d < (trail ? 5 : 8) || d > (stretch ? 110 : 70)) continue;
        // (never to a man over their line, or going over it, with the puck outside it: offside)
        if (!W.calls.zone[side] && (W.overLine(m) || (m.run && (m.run.x - offBlue(side)) * dir > 1))) continue;
        // (and in their zone, never back out over the line: the play works toward their net)
        if (zone && (m.x - offBlue(side)) * dir < 2) continue;
        // (nor, moving up the ice, a long one back the way he came unless he's pressed)
        if (!zone && !press && fwd < -12 && (carrier.vx || 0) * dir > 4) continue;
        if (urgent && !ownEnd && fwd < -8) continue;
        const call = stretch ? 'stretch' : trail && atLine && stoodUp ? 'drop'
          : zone && !isDef(m) && hyp(m.x - offGoal(side), m.y - MID_Y) < 30 && (offGoal(side) - m.x) * dir > 3 ? 'slot' : null;
        const lm = laneMargin(carrier, m, call === 'stretch' ? 86 : 70, opp).margin;
        let sc = open * 1.2 + rand() * 4 - (lm < 0 ? 22 : lm < 0.3 ? (0.3 - lm) * 45 : 0) * (1.2 - 0.4 * prt);
        // (in the zone the puck goes toward the net: low and to the slot, the point only as an outlet)
        if (zone) sc += (isDef(m) && !isDef(carrier) ? 2 : 0) + (isDef(m) && isDef(carrier) ? 2 : 0) + (!isDef(m) && Math.abs(m.x - offGoal(side)) < 30 ? 7 : 0)
          + clamp(fwd, -15, 20) * 0.35 + (call === 'slot' && lm > 0.3 && open > 8 ? 16 : 0);
        else sc += clamp(fwd, -20, 25) * (fwd < 0 ? 0.9 : 0.4) + (m.slot === 0 || m.slot === 2 ? 4 : 0)
          // (a stretch springs a man, and a good passer looks for it first)
          + (call === 'stretch' && lm > 0.2 && open > 8 ? 10 + 8 * prt : 0)
          + (call === 'drop' ? 14 : 0) + (urgent ? clamp(fwd, 0, 30) * 0.5 : 0);
        if (sc > bs) { bs = sc; best = m; bcall = call; }
      }
      // HEMMED IN, HE GETS IT OUT. In his own end with two of theirs on him (or one, and he's
      // spent), he often just clears it, more often with nobody open: off the boards and out
      // to the neutral zone, which is legal and what he means. Now and then, pinned or tired,
      // he fires it the length of the ice, and unless one of his wins the race to it, that's
      // icing. (Played only with a man open, it hardly ever happened: about 1 in 16 looks.)
      const ownZone = (carrier.x - offBlue(side === 'a' ? 'h' : 'a')) * dir < 0;
      const onHim = opp.filter((o) => !o.rag && hyp(o.x - carrier.x, o.y - carrier.y) < 9).length;
      if (ownZone && (onHim >= 2 || (onHim && (carrier.stam ?? 1) < 0.6)) && rand() < (!best || bs < 8 ? 0.8 : 0.4)) {
        const length = rand() < 0.32 + 0.25 * (1 - (carrier.stam ?? 1));
        const [x, y, spd] = length ? [offGoal(side) + dir * 6, MID_Y + (cy - MID_Y) * 0.6, 84] : [RL / 2 + dir * 12, cy, 66];
        W.act(carrier, 'dump', SHOTS.dump.dur);
        W.schedule(releaseAt('dump'), () => { if (W.puck.carrier === carrier) W.dumpTo(carrier, x, y, spd); });
        return;
      }
      // a man standing him up in front: beat him with the hands instead of moving it
      const front = opp.find((o) => !o.rag && hyp(o.x - carrier.x, o.y - carrier.y) < 7 && ((o.x - carrier.x) * Math.cos(carrier.h) + (o.y - carrier.y) * Math.sin(carrier.h)) > 1.5);
      if (front && bcall !== 'drop' && rand() < 0.45) {
        const mv = ['toedrag', 'deke', 'drag'][(rand() * 3) | 0];
        W.act(carrier, mv, 0.7);
        const sd2 = rand() < 0.5 ? 1 : -1;
        carrier.tx = carrier.x + Math.cos(carrier.h) * 12 - Math.sin(carrier.h) * 7 * sd2; carrier.ty = carrier.y + Math.sin(carrier.h) * 12 + Math.cos(carrier.h) * 7 * sd2;
        if (rand() < 0.35) W.schedule(0.35, () => { if (!front.scripted && !front.rag) { W.act(front, 'stagger', 0.6); front.react = 0.4; } });
        return;
      }
      if (best) {
        const to = best;
        // (a lane with a stick in it is played over the stick: a saucer, unless it's a drop,
        // which is left on the ice for a man right behind him)
        let call = bcall, over = false;
        if (call !== 'drop' && laneMargin(carrier, to, call === 'stretch' ? 86 : 70, opp).margin < 0.1) { if (call) over = true; else call = 'saucer'; }
        // THE GIVE-AND-GO. A forward gives it to the open man and goes: into the space ahead of
        // him, toward the middle, where it comes straight back to him. Likelier with a man of
        // theirs standing him up in front (it's how he beats him), and the better the passer.
        const gg = !call && !isDef(carrier) && !isDef(to) && !ownEnd && hyp(to.x - carrier.x, to.y - carrier.y) < 40 && rand() < (stoodUp ? 0.4 : 0.12) + 0.25 * prt;
        if (gg) {
          let rx = carrier.x + dir * 18, ry = carrier.y + (MID_Y - carrier.y) * 0.35;
          if ((offGoal(side) - rx) * dir < 10) rx = offGoal(side) - dir * 10;
          const c = insideRink(rx, ry, 8); if (c) { rx = c.x; ry = c.y; }
          A.gg = { passer: carrier, mate: to, t0: W.t };
          carrier.run = { x: rx, y: ry, v: 23, until: W.t + 3.5 };
        }
        // after a drop he drives the net and takes his man with him; a stretch's man is sent
        // on through, so the pass is led into the ice ahead of him and he takes it going
        if (call === 'drop') {
          const c = insideRink(offGoal(side) - dir * 16, MID_Y + (carrier.y - MID_Y) * 0.4, 8) || { x: offGoal(side) - dir * 16, y: MID_Y + (carrier.y - MID_Y) * 0.4 };
          carrier.run = { x: c.x, y: c.y, v: 24, until: W.t + 2.5 };
        }
        if (call === 'stretch') {
          const c = insideRink(to.x + dir * 24, to.y, 8) || { x: to.x + dir * 24, y: to.y };
          // (led into the neutral zone, not over their line ahead of it)
          if (!W.calls.zone[side] && (c.x - offBlue(side)) * dir > -1.5) c.x = offBlue(side) - dir * 1.5;
          to.run = { x: c.x, y: c.y, v: 24, until: W.t + 2.5 };
          to.tx = c.x; to.ty = c.y; to.through = W.t + 0.5;
        }
        makePass(carrier, to, call, opp, over);
      }
    }
  }
  // A PASS IS PLAYED: the pose for the kind it is, released at contact, as hard as that kind
  // goes, as true as his passing, and picked off by a man of theirs who can get his stick to
  // its line before it gets there.
  function makePass(carrier, to, call, opp, over = false) {
    const play = passPlay(carrier, to, call, rand, over), kind = play.pose;
    W.act(carrier, kind, SHOTS[kind].dur);
    carrier.look = [to.x, to.y, 1];
    W.emit('pass', { call, pose: kind, from: carrier, to, staged: false });
    W.schedule(releaseAt(kind), () => {
      if (W.puck.carrier !== carrier) return;
      const spd = play.spd(hyp(to.x - carrier.x, to.y - carrier.y));
      W.pass(carrier, to, spd);
      // (only as true as his passing: a poorer passer's is off line by a degree or two, and
      // more when they're on him; tape to tape otherwise)
      const hurried = opp.some((o) => !o.rag && hyp(o.x - carrier.x, o.y - carrier.y) < 4.5) ? 1.8 : 1;
      { const p0 = W.puck, err = (1 - (carrier.rt || RT0).pass) * 0.035 * hurried * (rand() - 0.5) * 2, c0 = Math.cos(err), s0 = Math.sin(err), vx = p0.vx; p0.vx = vx * c0 - p0.vy * s0; p0.vy = vx * s0 + p0.vy * c0; }
      if (play.lift) W.puck.vz = play.lift;
      const tt = hyp(to.x - carrier.x, to.y - carrier.y) / spd;
      if (!to.scripted) W.act(to, 'receive', tt + 0.25, [carrier.x, carrier.y]);
      // A pass through traffic is picked off by the man who can get his stick to its line
      // before it gets there: certainly if he's well ahead of it, a coin on a close one
      // (his hands), and a saucer goes over all but the plainest.
      const pk2 = W.puck;
      if (pk2.target === to) {
        const { margin, o } = pathMargin(pk2, to, opp);
        const need = play.lift ? -0.3 : -0.06;
        if (o && o.side !== W.armUp && (margin < need || (!play.lift && margin < 0.06 && rand() < 0.5 * (0.6 + 0.8 * (o.rt || RT0).hands) * (0.06 - margin) / 0.12))) pk2.target = o;
      }
    });
  }

  // ── battles for the puck ──────────────────────────────────────────────────
  // TWO MEN AFTER ONE PUCK FIGHT FOR IT. The man with it and the nearest man of theirs on
  // him, or the nearest of each side at a loose puck, are a battle, whoever is moving them
  // (a play the director is staging or the between-plays game). The man after it gets down,
  // his shoulder into him and his free hand on him (`tussle`, rig.js), and goes at it with
  // his stick: a lift, a poke, a sweep, a cross-check, one every half second or so; the man
  // with it shields it. A cross-check against the boards pins him there and the boards take
  // it. Pose, gesture and sound, and in the between-plays game a chance of jarring it loose:
  // where they skate is the play's business. (The man with it and the man on him stood a stick apart,
  // upright, until it came loose.)
  const BATTLE = ['lift', 'poke', 'shove', 'sweep', 'lift', 'poke', 'lift', 'shove'];
  let bat = null;
  const onFeet = (m) => m.active && m.kind === 'skater' && !m.rag && !m.hold && !m.blend;
  // m's leverage over foe in a battle for the puck, 0 to 1 with 0.5 level: how much nearer
  // the puck his body is than the other man's (inside position), and how much more of him
  // there is to move (`heft`)
  function edge(m, foe) {
    const pk = W.puck;
    const ins = (hyp(foe.x - pk.x, foe.y - pk.y) - hyp(m.x - pk.x, m.y - pk.y)) / 3;
    const hm = heft(m), hf = heft(foe);
    return clamp(0.5 + 0.22 * clamp(ins, -1, 1) + 0.6 * (hm - hf) / (hm + hf), 0.12, 0.88);
  }
  function battles() {
    const pk = W.puck, c = pk.carrier;
    let a = null, b = null;
    if (c && onFeet(c)) {
      let bd = 4.2;
      for (const o of W.team[c.side === 'a' ? 'h' : 'a']) { if (!onFeet(o)) continue; const d = hyp(o.x - c.x, o.y - c.y); if (d < bd) { bd = d; a = o; } }
      if (a) b = c;
    } else if (!c && !pk.held && !pk.inNet && pk.z < 1) {
      let da = 4, dh = 4, na = null, nh = null;
      for (const o of W.team.a) { if (!onFeet(o)) continue; const d = hyp(o.x - pk.x, o.y - pk.y); if (d < da) { da = d; na = o; } }
      for (const o of W.team.h) { if (!onFeet(o)) continue; const d = hyp(o.x - pk.x, o.y - pk.y); if (d < dh) { dh = d; nh = o; } }
      if (na && nh) { a = na; b = nh; }
    }
    // (two centres over a draw are taking a faceoff, which has its own business)
    if (a && (a.act === 'faceoff' || b.act === 'faceoff')) a = b = null;
    if (bat && (bat.a !== a || bat.b !== b)) {
      for (const m of bat.both) { m.tussle = null; if (m !== pk.carrier) m.defend = null; }
      if (bat.shield && bat.b.protect === bat.shield) bat.b.protect = 0;
      bat = null;
    }
    if (!a) return;
    if (!bat) bat = { a, b, both: [a, b], shield: 0 };
    a.tussle = b; b.tussle = a;
    const after = (m, foe) => {
      if (m.defend) { m.defend[0] = pk.x; m.defend[1] = pk.y; } else m.defend = [pk.x, pk.y];
      if (!m.scripted) m.face = Math.atan2(pk.y - m.y, pk.x - m.x);
      // LEANING ON HIM. Two men after one puck are shoulder to shoulder and working: every
      // half second or so one leans his weight in, the other gives a few inches and leans
      // back, so the pair rocks against each other instead of standing locked. (Timed off
      // the seed, not the dice, so the play's own rolls aren't moved.)
      // WON BY BODY POSITION. Whoever has his body between the other man and the puck, and
      // the weight behind it, has the leverage: his lean moves the other more, his stick gets
      // to it more often, and a puck knocked loose between them comes back his way. (Even
      // when they're level, it's the dice as it always was.)
      const lev = edge(m, foe);
      if (!m.scripted && !m.rag && W.t >= (m.bumpAt ?? 0)) {
        m.bumpAt = W.t + 0.45 + ((m.seed * 13 + ((W.t * 7) | 0)) % 7) * 0.06;
        const dx = foe.x - m.x, dy = foe.y - m.y, d = hyp(dx, dy);
        if (d > 0.01 && d < 3.4) {
          const k = (foe.protect ? 2.2 : 3.2) * (0.7 + 0.6 * (m.rt || RT0).check) * (0.6 + 0.8 * lev);
          m.vx += dx / d * k; m.vy += dy / d * k;
          if (!foe.scripted) { foe.vx += dx / d * k * 0.5; foe.vy += dy / d * k * 0.5; }
          foe.react = Math.max(foe.react || 0, 0.18);
          foe.reactSide = Math.sign(-dx * Math.sin(foe.h) + dy * Math.cos(foe.h)) || 1;
        }
      }
      if (m.act || !m.stick || W.t < (m.chkAt || 0)) return;
      const n = m.chkN = (m.chkN || 0) + 1, k = BATTLE[(n + m.seed) % BATTLE.length];
      m.chkAt = W.t + 0.45 + ((m.seed + n * 7) % 5) * 0.08;
      if (k === 'shove') {
        m.target = foe; foe.react = Math.max(foe.react || 0, 0.35); shoveOn(m, foe, W.t + 0.22, 0.6);
        if (foe.y < 7 || foe.y > RW - 7 || foe.x < 14 || foe.x > RL - 14) { W.boardShake = Math.max(W.boardShake, 0.25); W.sfx('boards', { x: foe.x, y: foe.y, speed: 8 }); }
      } else W.sfx(k === 'sweep' ? 'sweep' : 'stick', { x: m.x });
      W.act(m, k, k === 'shove' ? 0.5 : 0.4);
      // IN THE BETWEEN-PLAYS GAME IT CAN WORK. A man leaning on the carrier and going at the
      // puck sometimes jars it loose, more off a shaky man and less off one shielding it from
      // him, and it's anybody's: the loose-puck race decides who comes out with it. (A play
      // the director is staging keeps its result; it's the booth's.)
      const freePlay = !m.scripted && !foe.scripted && !W.puckScripted && !W.frozen;
      // STICK ON PUCK AT A LOOSE ONE. Two blades in on it knock it about between them: each
      // stab moves it, mostly back toward the man who made it, so it squirts and skitters
      // rather than sitting still while two men lean on each other over it.
      if (freePlay && !pk.carrier && !pk.held && !pk.inNet && pk.z < 1 && k !== 'shove') {
        const bw = bladeWorld(m, W.t, true);
        if (hyp(bw[0] - pk.x, bw[1] - pk.y) < 2.6) {
          const a0 = Math.atan2(m.y - pk.y, m.x - pk.x) + (rand() - 0.5) * (3 - 1.6 * lev), v = (3 + rand() * 5) * (0.6 + 0.8 * lev);
          pk.vx += Math.cos(a0) * v; pk.vy += Math.sin(a0) * v;
          foe.holdOff = Math.max(foe.holdOff || 0, W.t + 0.15);
        }
      }
      if (foe === pk.carrier && freePlay && W.t - W.amb.lastTurn > 0.8) {
        const sh = foe.protect && Math.sign(-(m.x - foe.x) * Math.sin(foe.h) + (m.y - foe.y) * Math.cos(foe.h)) === foe.protect;
        // THE STICK LIFT. His blade under the carrier's shaft with the puck at it: lifted, the
        // puck's left on the ice at his own blade and he has it clean (not the side a delayed
        // call is on: theirs only knocks it off him).
        if (k === 'lift') {
          const bw = bladeWorld(m, W.t, true);
          if (hyp(bw[0] - pk.x, bw[1] - pk.y) < 2.4) {
            const pl = 0.2 * (1.25 - (foe.ctl ?? 0.7)) * (sh ? 0.4 : 1) * (0.6 + 0.8 * (m.rt || RT0).hands) * 2 * lev;
            if (rand() < pl) {
              foe.shaky = Math.max(foe.shaky || 0, 0.3); foe.react = Math.max(foe.react || 0, 0.3); W.amb.lastTurn = W.t;
              W.loose((m.vx || 0) * 0.6, (m.vy || 0) * 0.6, 0);
              if (W.armUp !== m.side) W.take(m);
              return;
            }
          }
        }
        const p = (k === 'shove' ? 0.1 : 0.16) * (1.25 - (foe.ctl ?? 0.7)) * (sh ? 0.5 : 1) * (0.7 + 0.6 * (m.rt || RT0).check) * 2 * lev;
        if (rand() < p) {
          const a0 = Math.atan2(pk.y - m.y, pk.x - m.x) + (rand() - 0.5) * 1.6;
          W.loose(Math.cos(a0) * 9 + (foe.vx || 0) * 0.4, Math.sin(a0) * 9 + (foe.vy || 0) * 0.4, 0);
          foe.shaky = Math.max(foe.shaky || 0, 0.25); W.amb.lastTurn = W.t;
        }
      }
    };
    after(a, b);
    // THE CARRIER WORKS HIS WAY OUT. Every second or so with a man on him he does something
    // with it besides stand there: pulls it across to his other side and cuts back away from
    // the man (the puck moves forehand to backhand with him), or curls off. The quick pass out
    // of trouble is the ambient game's (`pressed`).
    if (b === pk.carrier && !b.scripted && !W.puckScripted && !W.frozen && !b.act && W.t >= (b.escAt ?? 0)) {
      b.escAt = W.t + 0.9 + rand() * 0.6;
      if (rand() < 0.55) {
        const dx = b.x - a.x, dy = b.y - a.y, d = hyp(dx, dy) || 1;
        const s = rand() < 0.5 ? 1 : -1, ux = dx / d, uy = dy / d;
        // (away from him and round: a cutback or a curl, never straight back into him)
        let tx = b.x + ux * 9 - uy * 7 * s, ty = b.y + uy * 9 + ux * 7 * s;
        const c = insideRink(tx, ty, 6); if (c) { tx = c.x; ty = c.y; }
        b.tx = tx; b.ty = ty; b.beaten = W.t + 0.6;   // (held: see `beaten` in ambient)
        W.act(b, rand() < 0.5 ? 'drag' : 'toedrag', 0.6);
        b.protect = -(b.protect || 1);
      }
    }
    if (b === pk.carrier) {
      // (shielding it: his body between the man and the puck, the side the man is on)
      if (!b.protect) { const lv = -(a.x - b.x) * Math.sin(b.h) + (a.y - b.y) * Math.cos(b.h); bat.shield = b.protect = lv >= 0 ? 1 : -1; }
    } else after(b, a);
  }

  function officials(dt) {
    const pk = W.puck, C = W.calls;
    // (the blue line the play is at: the one the puck is past, or nearest it in the neutral zone)
    const bl = pk.x < BLUE_X[0] + 30 ? BLUE_X[0] : pk.x > BLUE_X[1] - 30 ? BLUE_X[1] : null;
    W.officials.forEach((o, i) => {
      if (o.scripted || o.rag) return;
      // a linesman with the puck in his hand is waiting for a draw, not following it
      if (pk.held === o) { o.tx = o.x; o.ty = o.y; return; }
      const far = i === 0;
      // The far-side linesman works the blue line the play is at, on it, so he's looking
      // down it when the puck comes in or out; the other follows the play.
      const tx = far && bl != null ? bl : clamp(pk.x + (far ? -14 : 16), 30, RL - 30), ty = far ? RW - 6 : 6.5;
      o.tx = tx; o.ty = ty; o.maxV = 18; o.face = Math.atan2(pk.y - o.y, pk.x - o.x);
      if (hyp(o.x - pk.x, o.y - pk.y) < 8) { o.ty = o.y > MID_Y ? RW - 4 : 4; }
    });
    // a delayed offside: the arm of the official nearest that line stays up until it's
    // called or waved off
    if (C.delayed) {
      const line = offBlue(C.delayed.side), o = nearestOf(W.officials, line, MID_Y);
      if (o && !o.scripted && (!o.act || o.act === 'point')) { if (o.act !== 'point' || o.actT > 0.85) W.act(o, 'point', 0.8); }
    }
  }

  // ── the linesman: offside and icing ───────────────────────────────────────
  // THE BETWEEN-PLAYS GAME PLAYS TO THE RULES, as the NHL has them now. The linesman watches
  // it (never a play the director is staging: those are the sim's facts) and blows for two
  // things. Neither is a penalty: play stops, and the draw is moved back.
  // - OFFSIDE: the puck goes into their zone with a man of ours already over the line, both
  //   skates past it. The man carrying it in can't be offside. Carried in with a man over
  //   the line, it's called at once. Dumped or passed in, it's DELAYED: the linesman's arm
  //   goes up, and it's called if one of ours touches the puck before every one of ours has
  //   been back out to the line (the tag-up). It's waved off once they have, or once the puck
  //   comes back out. The draw is at the neutral-zone dot outside the zone, on the side it
  //   happened.
  // - ICING: played from our side of the red line, it crosses their goal line untouched.
  //   Hybrid icing: it's called unless a man of ours will get to it first (a tie is icing),
  //   and a side a man short may ice it. The draw is in our end, on the dot the other side
  //   picks (their centre's forehand).
  // The director stages the stoppage (`W.onCall`, which may decline: a beat is on). With no
  // director nothing is called, and the men still play to stay onside and off icing.
  // A DELAYED PENALTY'S ARM: the side it's on (set by the director while the arm is up, null
  // otherwise). Their touch would be the whistle, so in the between-plays game they never get
  // possession: they chase, poke and lean, and it comes loose, but it's never theirs.
  W.armUp = null;
  W.calls = { zone: { a: false, h: false }, delayed: null, n: { offside: 0, icing: 0, delayed: 0, tagged: 0, waved: 0, short: 0 } };
  // (the puck is in once it's wholly past the line, a man once both skates are)
  const PUCK_IN = 0.65, SKATES_IN = 1.2, TAGGED = 0.5;
  const pastLine = (m, side, by) => (m.x - offBlue(side)) * attackDir(side) > by;
  const skatersOf = (side) => W.mates(side).filter((m) => m.kind === 'skater' && !m.rag);
  W.overLine = (m) => pastLine(m, m.side, SKATES_IN);
  function blow(call, side) {
    const C = W.calls, pk = W.puck, opp = side === 'a' ? 'h' : 'a';
    C.delayed = null; pk.played = null;
    let dot;
    if (call === 'offside') dot = `${opp}N${pk.y < MID_Y ? 'L' : 'R'}`;
    else {
      const c = skatersOf(opp).find((m) => m.slot === 1) || skatersOf(opp)[0];
      const s = (c && c.hand === 'R' ? -1 : 1) * attackDir(opp);
      dot = `${side}Z${s > 0 ? 'R' : 'L'}`;
    }
    const wins = rand() < 0.5 ? side : opp;
    if (!W.onCall || !W.onCall({ call, side, dot, wins, x: pk.x, y: pk.y })) return false;
    C.n[call]++;
    W.emit('call', { call, side, dot, x: pk.x, y: pk.y });
    return true;
  }
  function linesman() {
    const C = W.calls, pk = W.puck, free = !W.puckScripted && !W.frozen;
    for (const side of ['a', 'h']) {
      const into = (pk.x - offBlue(side)) * attackDir(side);
      if (!C.zone[side] && into > PUCK_IN) {
        C.zone[side] = true;
        // (only when it's ours going in: carried or played back into their own end by them, or
        // knocked in off one of theirs, nobody of ours is offside)
        if (!free || (pk.carrier ? pk.carrier.side : pk.owner) !== side) continue;
        const c = pk.carrier, offs = skatersOf(side).filter((m) => m !== c && pastLine(m, side, SKATES_IN));
        if (!offs.length) continue;
        if (c && c.side === side && c.kind === 'skater') { blow('offside', side); return; }
        C.delayed = { side, at: W.t }; C.n.delayed++;
        W.emit('call', { call: 'delayed', side });
      } else if (C.zone[side] && into < -PUCK_IN) {
        C.zone[side] = false;
        if (C.delayed && C.delayed.side === side) C.delayed = null;
      }
    }
    if (!free) { C.delayed = null; return; }
    const Dl = C.delayed;
    if (Dl) {
      const c = pk.carrier;
      if (c && c.side === Dl.side && c.kind === 'skater') { blow('offside', Dl.side); return; }
      if (!skatersOf(Dl.side).some((m) => pastLine(m, Dl.side, TAGGED))) {
        C.delayed = null; C.n.tagged++;
        const o = nearestOf(W.officials, offBlue(Dl.side), MID_Y);
        if (o && o.act === 'point') o.act = null;
        W.emit('call', { call: 'tagged', side: Dl.side });
      }
    }
    const P = pk.played;
    if (!P || pk.carrier || pk.held || pk.inNet) return;
    const side = P.side, dir = attackDir(side), opp = side === 'a' ? 'h' : 'a';
    // (from over the red line it's a dump-in, never icing)
    if ((P.x - RL / 2) * dir >= 0) { pk.played = null; return; }
    if ((pk.x - offGoal(side)) * dir < 0.3) return;
    pk.played = null;
    if (skatersOf(side).length < skatersOf(opp).length) { C.n.short++; return; }
    // the race: to the puck, theirs against ours (the goalie isn't in it)
    const race = (list) => Math.min(99, ...list.map((m) => reachIn(m, pk.x, pk.y)));
    if (race(skatersOf(side)) + 0.15 < race(skatersOf(opp))) {
      C.n.waved++;
      const o = nearestOf(W.officials, offGoal(side), pk.y);
      if (o && !o.scripted) W.act(o, 'washout', 1.1);
      W.emit('call', { call: 'waved', side });
      return;
    }
    blow('icing', side);
  }

  // THE ZAMBONI drives the pattern in zamboni.js: in through the gate, the middle in ovals,
  // the two laps along the boards, and out the way it came. It keeps its own clock, machine
  // time, at a driver's pace; the broadcast shows it as a time-lapse, `z.lapse` machine
  // seconds to every second on air, which the director sets so the sheet is done inside the
  // break. A seat in the stands watches it at 1, with no lapse at all. The path is for the rear axle and the machine points along it, so it turns like a
  // wheeled machine; its origin, which the renderers draw round, is `AXLE` ahead of that.
  // The conditioner behind lays the clean sheet back over the strip it sweeps.
  W.zamboniTime = () => ZPLAN.T;

  // THE NETS COME OFF FOR IT, as at any rink, or the Zamboni couldn't do the creases or the
  // ice behind them. Two of the ice crew come in through the gates in the end walls, each
  // slides his end's net off its pegs and out through the gate (`W.netsOff`), and once the
  // Zamboni has gone they push them back on (`W.netsOn`, which the Zamboni leaving asks for
  // itself). `W.nets[side]` is how far a net is off its pegs and whether it's out through
  // the gate; the renderers draw it there. A crewman's moves are in feet from his own end
  // wall (`u`) and across (`y`): skate in, set against the mouth, push it back and round to
  // the gate and out; and the same backwards, from behind it, to put it on.
  W.nets = { a: { dx: 0, dy: 0, out: false }, h: { dx: 0, dy: 0, out: false }, state: 'on', want: 'on' };
  const crew = [0, 1].map((i) => { const m = makeBody('medic', 'o', i, 6161 + i); m.crew = true; m.active = false; m.stick = false; m.helmet = false; W.extras.push(m); return m; });
  const NET_U = GOAL_X[0];
  const CREW = {
    off: [[[-3, GATE_Y], [13.5, 50], 10, null], [[13.5, 50], [12.9, MID_Y], 5, null], [[12.9, MID_Y], [10.4, GATE_Y], 6, 1.9], [[10.4, GATE_Y], [-2.6, GATE_Y], 7, 1.9]],
    on: [[[-9.4, GATE_Y], [3.6, GATE_Y], 7, -4.9], [[3.6, GATE_Y], [6.1, MID_Y], 6, -4.9], [[6.1, MID_Y], [4, GATE_Y], 8, null], [[4, GATE_Y], [-3, GATE_Y], 10, null]],
  };
  W.netsOff = () => { W.nets.want = 'off'; };
  W.netsOn = () => { W.nets.want = 'on'; };
  W.netsOut = () => W.nets.state === 'off' && !W.nets.job;
  // (for a viewer joining a break partway: they went before he sat down)
  W.netsGone = () => { Object.assign(W.nets, { state: 'off', want: 'off', job: null }); for (const side of ['a', 'h']) W.nets[side].out = true; };
  function stepNets(dt) {
    const N = W.nets;
    if (!N.job) {
      if (N.want === N.state) return;
      N.job = { kind: N.want, leg: 0, d: 0 };
      crew.forEach((m) => { m.active = true; m.hold = holdCrew; m.x0 = null; });
    }
    const J = N.job, legs = CREW[J.kind];
    J.d += legs[J.leg][2] * dt;
    while (J.leg < legs.length && J.d >= hyp(legs[J.leg][1][0] - legs[J.leg][0][0], legs[J.leg][1][1] - legs[J.leg][0][1])) {
      J.d -= hyp(legs[J.leg][1][0] - legs[J.leg][0][0], legs[J.leg][1][1] - legs[J.leg][0][1]); J.leg++;
    }
    if (J.leg >= legs.length) {
      N.state = J.kind; N.job = null;
      for (const side of ['a', 'h']) Object.assign(N[side], J.kind === 'off' ? { out: true } : { dx: 0, dy: 0, out: false });
      crew.forEach((m) => { m.active = false; m.hold = null; });
      return;
    }
    const [a, b, , off] = legs[J.leg], L = hyp(b[0] - a[0], b[1] - a[1]), k = Math.min(1, J.d / L);
    const u = lerp(a[0], b[0], k), y = lerp(a[1], b[1], k);
    crew.forEach((m, i) => {
      const side = i ? 'h' : 'a', sx = (q) => (i ? RL - q : q);
      const px = m.x, py = m.y;
      m.x = sx(u); m.y = y;
      // (set against the net he faces it; otherwise he faces where he's going)
      m.h = off != null ? (off > 0 === !i ? Math.PI : 0) : Math.atan2(b[1] - a[1], sx(b[0]) - sx(a[0]));
      m.vx = m.x0 == null ? 0 : (m.x - px) / dt; m.vy = m.x0 == null ? 0 : (m.y - py) / dt;
      m.amp = clamp(hyp(m.vx, m.vy) / 18, 0, 0.8);
      if (m.x0 == null) { m.x0 = m.x; m.y0 = m.y; }
      if (off != null) { const n = N[side]; n.out = false; n.dx = sx(u - off) - sx(NET_U); n.dy = y - MID_Y; }
    });
  }
  // the crew are moved by their job, not by skating physics
  function holdCrew() {}
  W.startZamboni = (lapse = 10, mt = 0) => {
    W.zamboni = { mt, i: 0, lapse, x: 0, y: 0, h: 0, v: 0, ax: 0, ay: 0, down: false, cond: null, done: false, leaving: null };
    placeZamboni(W.zamboni, planAt(mt));
  };
  function placeZamboni(z, q) {
    z.ax = q.x; z.ay = q.y; z.h = q.h; z.v = q.v; z.i = q.i; z.down = q.down;
    z.x = q.x + Math.cos(q.h) * AXLE; z.y = q.y + Math.sin(q.h) * AXLE;
  }
  // Called off before it's done (the period back sooner than the break said), it lifts the
  // conditioner and drives to the nearer gate and out, still on the time-lapse.
  W.zamboniOff = () => {
    const z = W.zamboni; if (!z || z.leaving) return;
    const gx = z.x < RL / 2 ? 0 : RL, out = gx ? 1 : -1;
    z.leaving = { route: [[z.x, z.y], [gx - out * 14, GATE_Y], [gx - out * 4, GATE_Y], [gx + out * GATE_OUT, GATE_Y]], i: 0 };
    z.down = false; z.cond = null;
  };
  function stepZamboni(dt) {
    const z = W.zamboni; if (!z) return;
    const md = dt * z.lapse;
    if (z.leaving) {
      const L = z.leaving;
      let move = 9 * md;
      while (move > 0 && L.i < L.route.length - 1) {
        const [tx, ty] = L.route[L.i + 1], d = hyp(tx - z.x, ty - z.y);
        if (d <= move) { z.x = tx; z.y = ty; L.i++; move -= d; } else { z.x += (tx - z.x) / d * move; z.y += (ty - z.y) / d * move; move = 0; }
      }
      if (L.i >= L.route.length - 1) { W.zamboni = null; W.netsOn(); return; }
      const [tx, ty] = L.route[L.i + 1];
      z.h += angWrap(Math.atan2(ty - z.y, tx - z.x) - z.h) * (1 - Math.exp(-md * 2));
      return;
    }
    z.mt += md;
    const q = planAt(z.mt, z.i);
    if (q.end) { W.zamboni = null; W.dryLapse = z.lapse; W.netsOn(); return; }
    placeZamboni(z, q);
    if (!z.down) { z.cond = null; return; }
    // the strip the conditioner swept since it was last laid, once it's gone far enough to lay
    const cx = z.ax - Math.cos(z.h) * COND, cy = z.ay - Math.sin(z.h) * COND, c0 = z.cond;
    if (!c0) { z.cond = [cx, cy, z.h]; return; }
    if (hyp(cx - c0[0], cy - c0[1]) < 0.6) return;
    W.ice.resurface(c0[0], c0[1], c0[2], cx, cy, z.h, ZW / 2);
    z.cond = [cx, cy, z.h];
    // what's left lying on the ice goes in under the front of it: sticks, gloves, and the rest
    const fx = z.x + Math.cos(z.h) * 4, fy = z.y + Math.sin(z.h) * 4, under = (x, y) => hyp(x - fx, y - fy) < ZW * 0.6;
    if (W.debris.some((d) => under(d.x, d.y))) W.debris = W.debris.filter((d) => !under(d.x, d.y));
    if (W.limbs.some((l) => under(l.pts[0].x, l.pts[0].y))) W.limbs = W.limbs.filter((l) => !under(l.pts[0].x, l.pts[0].y));
  }

  // ── what the renderers draw ───────────────────────────────────────────────
  // THE PUCK AS DRAWN NEVER JUMPS. It is the sim's puck, except that it can't move farther in
  // a step than the hardest shot carries it (a slapshot is 108 ft/s): a puck put somewhere
  // instead of carried there is flown to it over a few frames, never cut to. And the world
  // is drawn between its last two steps (`W.alpha`, set by the view each frame), so a 120 Hz
  // world on a screen at any other rate moves evenly rather than in uneven hops: the puck
  // from `drawn0` to `drawn`, a man from `x0, y0` to `x, y`.
  const FASTEST = 185;
  function stepDrawn(dt) {
    const pk = W.puck, d = pk.drawn;
    if (!d || pk.hidden) { pk.drawn = [pk.x, pk.y, pk.z]; pk.drawn0 = [pk.x, pk.y, pk.z]; pk.trail = []; return; }
    pk.drawn0[0] = d[0]; pk.drawn0[1] = d[1]; pk.drawn0[2] = d[2];
    const ex = pk.x - d[0], ey = pk.y - d[1], ez = pk.z - d[2], e = hyp3(ex, ey, ez), lim = FASTEST * dt;
    if (e <= lim) { d[0] = pk.x; d[1] = pk.y; d[2] = pk.z; }
    else {
      // closed at the limit plus a share of what's left, so even a long way is flown in a
      // fraction of a second
      const k = Math.min(1, (lim + e * (1 - Math.exp(-dt * 10))) / e);
      d[0] += ex * k; d[1] += ey * k; d[2] += ez * k;
    }
    // where it was drawn over the last quarter second, and how fast it was going: the
    // glowing puck's comet tail (hud.js)
    if (W.t - (pk.trailAt ?? -1) >= 1 / 60) {
      pk.trailAt = W.t;
      const tr = pk.trail || (pk.trail = []);
      tr.push([d[0], d[1], d[2] + 0.08, hyp3(d[0] - pk.drawn0[0], d[1] - pk.drawn0[1], d[2] - pk.drawn0[2]) / dt]);
      if (tr.length > 15) tr.shift();
    }
  }
  W.alpha = 1;
  // ── going to the puck ─────────────────────────────────────────────────────
  // Where a man skating flat out meets the puck: it slows on its friction (or settles where a
  // dump was aimed), so this looks ahead along that, not along a straight line.
  W.intercept = (m, vmax = 24) => {
    const pk = W.puck, k = pk.z > 0.3 ? 0.05 : (pk.drag || 0.35);
    const at = (t) => { const f = (1 - Math.exp(-k * t)) / k; return [pk.x + pk.vx * f, pk.y + pk.vy * f]; };
    let p = [pk.x, pk.y];
    for (let i = 0; i < 5; i++) p = at(hyp(p[0] - m.x, p[1] - m.y) / vmax);
    const c = insideRink(p[0], p[1], 2); return c ? [c.x, c.y] : p;
  };
  // Can his stick get to it from where he's standing? The box his blade reaches in (rig.js
  // aims it at the puck there): ahead of him, out to the side either way, not behind.
  function inReach(m, x, y) {
    const ch = Math.cos(m.h), sn = Math.sin(m.h), dx = x - m.x, dy = y - m.y;
    const u = dx * ch + dy * sn, v = -dx * sn + dy * ch;
    return u > 0.6 && u < 3.4 && Math.abs(v) < 2.1;
  }
  W.inReach = inReach;
  // ROUND THE NET, NOT THROUGH IT. A man whose straight line to where he's going crosses a net
  // (with room for his body) goes round it: by its nearer corner, or by two when it's behind
  // it from where he is, whichever way is shorter. Returns the point to head for now and how
  // far it is to where he's going that way, so he eases up for the spot, not for a corner.
  // (the answer when no net is in the way, which is nearly always: kept, not made afresh
  // every step for every man, and read straight off by the caller)
  const STRAIGHT = [0, 0, 0];
  W.aroundNets = (m, tx, ty) => {
    for (const n of NETS) {
      const nx0 = Math.min(n.gx, n.gx + n.dir * NET_DEPTH), nx1 = Math.max(n.gx, n.gx + n.dir * NET_DEPTH);
      // (nowhere near this one)
      if (Math.max(m.x, tx) < nx0 - 4 || Math.min(m.x, tx) > nx1 + 4 || Math.max(m.y, ty) < MID_Y - NET_HALF - 4 || Math.min(m.y, ty) > MID_Y + NET_HALF + 4) continue;
      // (going to the net itself, its mouth or a post, he only goes round the frame, a foot
      // off it; otherwise round it with room for his body, or a foot off it if he's already
      // closer than that)
      const inside = (x, y, p) => x > nx0 - p && x < nx1 + p && y > MID_Y - NET_HALF - p && y < MID_Y + NET_HALF + p;
      let pad = inside(tx, ty, 2.6) ? 1.0 : 2.6;
      if (inside(m.x, m.y, pad)) pad = 1.0;
      if (inside(m.x, m.y, pad)) continue;
      const x0 = nx0 - pad, x1 = nx1 + pad, y0 = MID_Y - NET_HALF - pad, y1 = MID_Y + NET_HALF + pad;
      // (a spot inside the box, a puck tight to the back of the frame, is gone to by the
      // nearest point of the box's edge: there's no way round to a point inside it, and he
      // skated straight at the frame and stayed there)
      let gx = tx, gy = ty;
      if (gx > x0 && gx < x1 && gy > y0 && gy < y1) {
        const dl = gx - x0, dr = x1 - gx, dd = gy - y0, du = y1 - gy, mn = Math.min(dl, dr, dd, du);
        if (mn === dl) gx = x0 - 0.05; else if (mn === dr) gx = x1 + 0.05; else if (mn === dd) gy = y0 - 0.05; else gy = y1 + 0.05;
      }
      // does the segment cross the box? (clipped against it, Liang-Barsky)
      const crosses = (ax, ay, bx, by) => {
        const dx = bx - ax, dy = by - ay;
        let t0 = 0, t1 = 1;
        for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
          if (Math.abs(p) < 1e-9) { if (q < 0) return false; continue; }
          const r = q / p;
          if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
        }
        return t0 < t1;
      };
      if (!crosses(m.x, m.y, gx, gy)) continue;
      // the corners, half a foot out, in order round the box; the way round by one corner or
      // by two neighbouring ones, the shortest that's clear
      const C = [[x0 - 0.5, y0 - 0.5], [x1 + 0.5, y0 - 0.5], [x1 + 0.5, y1 + 0.5], [x0 - 0.5, y1 + 0.5]];
      const L = (a, b) => hyp(b[0] - a[0], b[1] - a[1]), me = [m.x, m.y], to = [gx, gy];
      let best = null, bl = Infinity;
      for (let i = 0; i < 4; i++) {
        if (crosses(m.x, m.y, C[i][0], C[i][1])) continue;
        if (!crosses(C[i][0], C[i][1], gx, gy)) { const l = L(me, C[i]) + L(C[i], to); if (l < bl) { bl = l; best = C[i]; } }
        for (const j of [(i + 1) % 4, (i + 3) % 4]) {
          if (crosses(C[j][0], C[j][1], gx, gy)) continue;
          const l = L(me, C[i]) + L(C[i], C[j]) + L(C[j], to);
          if (l < bl) { bl = l; best = C[i]; }
        }
      }
      if (best) return [best[0], best[1], bl];
    }
    STRAIGHT[0] = tx; STRAIGHT[1] = ty; STRAIGHT[2] = hyp(tx - m.x, ty - m.y);
    return STRAIGHT;
  };
  // THE MAN GOES TO THE PUCK. Whoever is collecting it skates to where he'll meet it at full
  // speed and keeps his speed through it (`through`: no easing up as he gets there, which
  // read as a man creeping up on a puck), aiming so it comes onto his stick, not his skates.
  // A NET IN THE WAY. The frame, and a body's width round it, is what a man can't skate
  // through. If the line from (x0, y0) to (x1, y1) crosses it, where to go first: the corner, a
  // stride clear of it, that makes the shorter way round. A spot tight against the frame (a puck
  // dead behind the net) is gone for from the nearest clear side of it. Null when the way is clear.
  const NET_BODY = 1.4, NET_CORNER = 3.2;
  function crossesBox(x0, y0, x1, y1, xa, xb, ya, yb) {
    // (Liang-Barsky: does the segment pass through the box?)
    let t0 = 0, t1 = 1;
    const ddx = x1 - x0, ddy = y1 - y0;
    const clip = (p, q) => { if (p === 0) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } return true; };
    return clip(-ddx, x0 - xa) && clip(ddx, xb - x0) && clip(-ddy, y0 - ya) && clip(ddy, yb - y0) && t0 < t1;
  }
  function roundNet(x0, y0, x1, y1) {
    for (const n of NETS) {
      const xa = Math.min(n.gx, n.gx + n.dir * NET_DEPTH) - NET_BODY, xb = Math.max(n.gx, n.gx + n.dir * NET_DEPTH) + NET_BODY;
      const ya = MID_Y - NET_HALF - NET_BODY, yb = MID_Y + NET_HALF + NET_BODY;
      const inside = (x, y) => x > xa && x < xb && y > ya && y < yb;
      // (a man already up against it just goes)
      if (inside(x0, y0)) continue;
      let tx = x1, ty = y1;
      if (inside(tx, ty)) {
        const dl = tx - xa, dr = xb - tx, dd = ty - ya, du = yb - ty, m = Math.min(dl, dr, dd, du);
        if (m === dl) tx = xa - 0.1; else if (m === dr) tx = xb + 0.1; else if (m === dd) ty = ya - 0.1; else ty = yb + 0.1;
      }
      if (!crossesBox(x0, y0, tx, ty, xa, xb, ya, yb)) { if (tx !== x1 || ty !== y1) return [tx, ty]; continue; }
      const g = NET_CORNER - NET_BODY;
      let best = null, bl = Infinity;
      for (const c of [[xa - g, ya - g], [xa - g, yb + g], [xb + g, ya - g], [xb + g, yb + g]]) {
        if (crossesBox(x0, y0, c[0], c[1], xa, xb, ya, yb)) continue;
        const l = hyp(c[0] - x0, c[1] - y0) + hyp(tx - c[0], ty - c[1]) + (crossesBox(c[0], c[1], tx, ty, xa, xb, ya, yb) ? 40 : 0);
        if (l < bl) { bl = l; best = c; }
      }
      return best || [tx, ty];
    }
    return null;
  }
  function pursue() {
    const pk = W.puck, h = pk.home;
    if (!h || pk.carrier || pk.held || !h.active || h.rag || h.blend || h.hold) return;
    if (pk.inNet) {
      const net = NETS.find((q) => q.side === pk.inNet);
      h.tx = net.gx - net.dir * 3.4; h.ty = MID_Y; h.maxV = 22; lendFace(h, net.dir > 0 ? 0 : Math.PI);
      return;
    }
    const p = W.intercept(h, 24), dx = p[0] - h.x, dy = p[1] - h.y, d = hyp(dx, dy) || 1e-6;
    // the blade is two feet ahead of him and a little to his forehand: aim his body short of it
    const back = Math.min(1.6, d * 0.5);
    h.tx = p[0] - dx / d * back; h.ty = p[1] - dy / d * back;
    // (round a net that's in his way, by its nearer corner: sent straight at a puck on the far
    // side of it, he slid along the frame for two seconds and more getting to it)
    const via = roundNet(h.x, h.y, h.tx, h.ty);
    if (via) { h.tx = via[0]; h.ty = via[1]; }
    // Flat out from far; close in, he comes onto it at its own speed and a bit (never under
    // 8 ft/s quicker than it), so he takes it in stride rather than creeping up on it or
    // flying past it and having to come round again.
    const pv = hyp(pk.vx, pk.vy);
    h.maxV = Math.min(24, pv + Math.max(8, d * 2.2));
    // (digging for it with a man on him, he stays on it rather than skating through)
    if (h.holdOff > W.t) h.maxV = Math.min(h.maxV, pv + 5);
    // close to it, he turns to face it, so his stick comes round to it (a puck dead against the
    // boards is beside a man skating along them, and he'd never get it in front of him)
    const dp = hyp(pk.x - h.x, pk.y - h.y);
    if (dp < 5) lendFace(h, Math.atan2(pk.y - h.y, pk.x - h.x)); else unface(h);
    h.through = W.t + 0.1;
  }
  // A PASS IS MET. A pass is played to where the man it's for is going to be, and if it'll
  // get to him there he skates on as he was. If it won't (he's changed course, or it was off),
  // he goes to the first point of its path he can be at before it is, flat out only if he
  // has to be, so he's on its line as it comes rather than skating across it and watching it
  // go by behind him.
  // (a man the director has scripted only does this when the play set him up to take it,
  // `meetPass`: a man skating to a hit or a box doesn't break off for a pass in the air)
  function meetPass() {
    const pk = W.puck, m = pk.target;
    if (!m || pk.carrier || pk.held || !m.active || m.rag || m.blend || m.hold) return;
    if (m.scripted && !(m.meetPass > W.t)) return;
    if (hyp(pk.vx, pk.vy) < 4) return;
    const k = pk.z > 0.3 ? 0.05 : (pk.drag || 0.35), f = (t) => (1 - Math.exp(-k * t)) / k;
    // (to his blade, where it was led, or into his skates; his blade the way he'll be facing,
    // as W.pass reckoned it)
    const hh = m.face != null ? m.face : hyp(m.vx, m.vy) > 6 ? Math.atan2(m.vy, m.vx) : m.h, ch = Math.cos(hh), sn = Math.sin(hh);
    for (let t = 0; t <= 2; t += 1 / 30) {
      const s = f(t), w = whereIn(m, t), px = pk.x + pk.vx * s, py = pk.y + pk.vy * s, b = bladeLocal(m, W.t + t, true);
      if (hyp(px - w[0], py - w[1]) < 1.2 || hyp(px - w[0] - b[0] * ch + b[1] * sn, py - w[1] - b[0] * sn - b[1] * ch) < 1.5) return;
    }
    for (let t = 0.05; t <= 2.5; t += 0.05) {
      const s = f(t), px = pk.x + pk.vx * s, py = pk.y + pk.vy * s, need = reachIn(m, px, py);
      if (need <= t) {
        m.tx = px; m.ty = py; m.maxV = Math.max(m.maxV || 0, 22);
        if (need > t - 0.12) m.through = W.t + 0.1;
        else {
          // (there's time to be there, but not to coast up to it: easing in from eleven feet off, he
          // was still a stick's length short as it went by)
          const w = whereIn(m, t), d = hyp(px - m.x, py - m.y);
          if (hyp(w[0] - px, w[1] - py) > 0.7) { m.through = W.t + 0.1; m.maxV = clamp(d / Math.max(0.1, t - 0.15) * 1.2, 7, 22); }
        }
        return;
      }
    }
    // nowhere he can beat it to: as near its line as he can get, in front of it
    const sp = hyp(pk.vx, pk.vy), ux = pk.vx / sp, uy = pk.vy / sp;
    const along = Math.max(0, (m.x - pk.x) * ux + (m.y - pk.y) * uy);
    m.tx = pk.x + ux * along; m.ty = pk.y + uy * along; m.maxV = Math.max(m.maxV || 0, 22);
    // (flat out: he's late for it already, and easing in to the spot he was a stride short as it went by)
    if (hyp(m.tx - m.x, m.ty - m.y) > 1) m.through = W.t + 0.1;
  }
  // where to draw the puck this frame
  W.puckAt = () => {
    const pk = W.puck, d = pk.drawn, d0 = pk.drawn0, a = clamp(W.alpha ?? 1, 0, 1);
    return d && d0 ? [lerp(d0[0], d[0], a), lerp(d0[1], d[1], a), lerp(d0[2], d[2], a)] : [pk.x, pk.y, pk.z];
  };

  // THE GATES' DOORS, the pair in each end wall (left, right), 0 shut to 1 open: they swing open
  // for the Zamboni or a crewman near the gate and shut behind them, a little under a second
  // each way, on the Zamboni's time-lapse while it's out, so they keep up with it.
  function stepDoors(dt) {
    const z = W.zamboni, k = dt * (z ? Math.max(1, z.lapse || 1) : 1);
    [0, RL].forEach((gx, i) => {
      const near = (x, y, r) => hyp(x - gx, y - GATE_Y) < r;
      const want = (z && near(z.x, z.y, 26)) || crew.some((m) => m.active && near(m.x, m.y, 14));
      W.doors[i] = clamp(W.doors[i] + (want ? 1.4 : -0.9) * k, 0, 1);
    });
  }
  W.step = (dt) => {
    W.t += dt; W.n++;
    for (const b of bodies()) { b.x0 = b.x; b.y0 = b.y; }
    while (W.ev.length && W.ev[0].t <= W.t) W.ev.shift().fn();
    if (W.script) W.script(dt);
    ambient(dt);
    officials(dt);
    linesman();
    battles();
    // a man getting the puck skates to it, whatever his script or his position asked of him,
    // and a man a pass is for moves onto its line
    pursue();
    meetPass();
    // (the men on the ice don't change between here and the end of the step: listed once)
    const on = bodies();
    onIce = on;
    for (const b of on) if (b.kind !== 'goalie') stepBody(b, dt);
    onIce = null;
    separate(on);
    stepGoalie(W.goalie.a, dt); stepGoalie(W.goalie.h, dt);
    stepPuck(dt);
    stepDrawn(dt);
    stepDebris(dt);
    stepLimbs(dt);
    stepParts(dt); stepSpray(dt);
    stepZamboni(dt);
    stepNets(dt);
    stepDoors(dt);
    // (the water freezes on the machine's time-lapse while it's out, and goes on freezing on
    // it once it's gone, until the last strip has set: the period starts on dry ice)
    W.ice.dry(dt * (W.zamboni ? W.zamboni.lapse : W.dryLapse || 1));
    if (W.dryLapse && W.ice.wetness <= 0) W.dryLapse = 0;
    for (let i = 0; i < PANELS; i++) W.flex[i] *= Math.exp(-dt * 7);
    W.netBulge.a *= Math.exp(-dt * 4); W.netBulge.h *= Math.exp(-dt * 4);
    W.netDent.a.k *= Math.exp(-dt * 3); W.netDent.h.k *= Math.exp(-dt * 3);
    W.shake *= Math.exp(-dt * 6); W.boardShake *= Math.exp(-dt * 5);
    W.crowd = lerp(W.crowd, 0.15, 1 - Math.exp(-dt * 0.4));
    W.lamp = Math.max(0, W.lamp - dt);
    if (W.fight) for (const k of Object.keys(W.fight.pipShow)) W.fight.pipShow[k] = lerp(W.fight.pipShow[k], W.fight.pip[k], 1 - Math.exp(-dt * 10));
    if (W.stretcher) {
      const s = W.stretcher;
      s.x = (s.a.x + s.b.x) / 2; s.y = (s.a.y + s.b.y) / 2; s.h = Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x);
    }
  };

  W.rigOf = (b) => (b.kind === 'goalie' ? goalieRig(b, W.t) : skaterRig(b, W.t));
  shotPlanner(W);
  W.offGoal = offGoal; W.ownGoal = ownGoal; W.offBlue = offBlue; W.laneY = laneY; W.nearestOf = nearestOf;
  return W;
}
