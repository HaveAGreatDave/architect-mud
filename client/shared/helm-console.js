// THE HELM IN A SHIP'S BRIDGE (docs/proposals/echelon-superyacht.md "The helm"): the console you stand at, as one table.
//
// Where its displays, its wheel, its levers and its keys are, what each says and what each does. gl/room-helm.js draws it
// from this, panels/room-helm.js works it from this (a click finds the control under it here), room-layout.js keeps the
// walk out of it, and scripts/client/helm-room.mjs checks one against another. Move a thing here and it moves in all four.
//
// There are three (CONSOLES): the bridge's, form `shiphelm`; `helmwing`, the small one on a bridge wing for coming
// alongside; and `engineboard`, the one in an engine control room (panels/room-engines.js). The other two are the middle of
// the bridge's with no wheel and keys of their own, so everything about them that isn't in their own row is the same table.
//
// They're forms of furniture, so any ship's bridge can have one: which ship it steers is the room's (`flags.room`
// on a vessel), never this file's.
//
// THE FRAME. Metres, as the person at the wheel has it: `a` to their right, `y` up, `c` towards them, with c = 0 the front
// edge of the middle worktop. The console wraps round them: a middle, and a wing each side turned in by TURN degrees.
// Along each part the section is the same (PROFILE, by depth away from you), mitred where they meet.
//
// Pure: no DOM, no clock.
import { leverFor } from './ship-motion.js';
import { KT_MS } from './world-scale.js';
import { MACHINES } from './ship-plant.js';

const RAD = Math.PI / 180;
export const HELM = Object.freeze({
  half: 0.95, wing: 1.0, turn: 28,          // half the middle's front edge, each wing's, and how far a wing turns in
  // the section, [depth, height]: a toe recess, the front, the worktop, the glass, the ledge along the top
  toe: [0.1, 0.1], front: 0.04, work: [0, 0.9], fold: [0.34, 0.935], crest: [0.64, 1.235], back: 0.72,
  dims: Object.freeze([4.34, 1.2, 1.24]),   // its footprint and height, as a piece of furniture
  z0: 0.125,                                // the piece's middle to c = 0
  stand: 0.5,                               // how far back from the front edge you stand
  eye: 1.62,                                // and how high your eyes are
});
const T = HELM.turn * RAD, MITRE = Math.tan(T / 2);
/** How far along a part's own front edge its end is at this depth: the middle widens, a wing starts further in. */
export const mitre = (depth) => depth * MITRE;

// Which way is right, and which way is away from you, on each part: -1 the left wing, 0 the middle, 1 the right wing
const RIGHT = { 0: [1, 0, 0], 1: [Math.cos(T), 0, Math.sin(T)], [-1]: [Math.cos(T), 0, -Math.sin(T)] };
const AWAY = { 0: [0, 0, -1], 1: [Math.sin(T), 0, -Math.cos(T)], [-1]: [-Math.sin(T), 0, -Math.cos(T)] };
const add = (p, d, k) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
/** A point on a part: `s` along its front edge to your right (from the hinge on a wing), `depth` away from you, `y` up. */
export function onHelm(part, s, depth, y) {
  const o = [part * HELM.half, 0, 0], p = add(add(o, RIGHT[part], s), AWAY[part], depth);
  return [p[0], y, p[2]];
}
/** A flat face to put things on: `o` its bottom middle (a wing's: at the hinge), `r` right, `u` up it, `n` out of it. */
export function helmFace(part, which) {
  const [[d0, y0], [d1, y1]] = which === 'glass' ? [HELM.fold, HELM.crest] : [HELM.work, HELM.fold], dd = d1 - d0, dy = y1 - y0, l = Math.hypot(dd, dy), f = AWAY[part];
  return { o: onHelm(part, 0, d0, y0), r: RIGHT[part], u: [f[0] * dd / l, dy / l, f[2] * dd / l], n: [-f[0] * dy / l, dd / l, -f[2] * dy / l], len: l };
}
/** A point on a face: `x` to your right, `up` it, and `lift` off it. */
export const onFace = (F, x, up, lift = 0) => add(add(add(F.o, F.r, x), F.u, up), F.n, lift);

// ── the displays: decals on the glass, left to right ──
const SW = 0.58, SH = 0.34, MID = Math.hypot(HELM.crest[0] - HELM.fold[0], HELM.crest[1] - HELM.fold[1]) / 2;
export const SCREEN = Object.freeze({ w: SW, h: SH });
export const SCREENS = Object.freeze([
  { id: 'depth', part: -1, x: -0.46, label: 'ECHO SOUNDER' },
  { id: 'radar', part: 0, x: -0.64, label: 'RADAR' },
  { id: 'conn', part: 0, x: 0, label: 'CONNING' },
  { id: 'chart', part: 0, x: 0.64, label: 'CHART' },
  { id: 'engines', part: 1, x: 0.46, label: 'ENGINES' },
].map(Object.freeze));
/** A display's corners as you read it: top left, top right, bottom right, bottom left; and which way it faces. */
export function screenQuad(S, lift = 0.004) {
  const F = helmFace(S.part, 'glass'), up = MID;
  return { quad: [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([i, j]) => onFace(F, S.x + i * SW / 2, up + j * SH / 2, lift)), n: F.n, mid: onFace(F, S.x, up, lift) };
}

// ── the bells ──
// A telegraph has four each way and a stop. What each is worth is the lever that holds that speed (ship-motion.js), so
// Slow is six knots on the log and not a sixth of the power.
const BELL = [['stop', 'STOP', 0], ['dead', 'DEAD SLOW', 3.5], ['slow', 'SLOW', 6], ['half', 'HALF', 9.5], ['full', 'FULL', 15.5]];
export const BELLS = Object.freeze(BELL.map(([id, label, kn], i) => Object.freeze({ id, label, kn, n: i, v: kn ? +leverFor(kn * KT_MS).toFixed(3) : 0 })));
export const NOTCHES = BELLS.length - 1;
/** The notch a lever's nearest, -4 (full astern) to 4. */
export function notchOf(v) {
  const m = Math.abs(v); let best = 0;
  BELLS.forEach((b, i) => { if (Math.abs(b.v - m) < Math.abs(BELLS[best].v - m)) best = i; });
  return best && v < 0 ? -best : best;
}
export const valueOf = (notch) => { const n = Math.max(-NOTCHES, Math.min(NOTCHES, Math.round(notch))); return Math.sign(n) * BELLS[Math.abs(n)].v; };
export const ringTo = (v, by) => valueOf(notchOf(v) + by);
export const bellName = (v) => { const n = notchOf(v), b = BELLS[Math.abs(n)]; return n ? `${b.label.toLowerCase()} ${n > 0 ? 'ahead' : 'astern'}` : 'stop'; };
/** 'half ahead', 'dead slow astern', 'full' or 'stop' as a lever; null if it isn't one. */
export function bellFrom(words) {
  const w = String(words || '').toLowerCase().trim(), m = /^(?:(dead)(?: slow)?|(slow)|(half)|(full))(?: (ahead|astern|back))?$/.exec(w);
  if (w === 'stop' || w === 'all stop') return 0;
  if (!m) return null;
  const b = BELLS.find((q) => q.id === (m[1] || m[2] || m[3] || m[4]));
  return m[5] && m[5] !== 'ahead' ? -b.v : b.v;
}

// ── the wheel ──
// `turn` is how far it goes round for each degree of rudder. Held, a key puts it over at `rate`; a click is one `click`.
export const WHEEL = Object.freeze({ at: [0, 1.02, -0.02], r: 0.18, n: [0, 0.6, 0.8], up: [0, 0.8, -0.6], turn: 3, rate: 24, click: 5, max: 35 });
/** A point on the wheel: `ang` degrees clockwise from its top as you look at it, `r` from its middle. */
export const onWheel = (ang, r = WHEEL.r, out = 0) => {
  const a = ang * RAD, x = Math.sin(a) * r, t = Math.cos(a) * r;
  return add(add(add(WHEEL.at, [1, 0, 0], x), WHEEL.up, t), WHEEL.n, out);
};

// ── the levers ──
// A telegraph's swings fore and aft about `at`, SWING degrees at full, with STOP leaning LEAN degrees towards you, so
// you can read every bell on the drum between the two from where you stand (leaned any further, the last one's in the desk). The thruster's swings side to side and springs back
export const LEVER = Object.freeze({ len: 0.21, swing: 38, lean: 26, drum: 0.15 });
export const TELEGRAPHS = Object.freeze([{ id: 'port', label: 'PORT', at: [0.34, 0.86, -0.17] }, { id: 'stbd', label: 'STBD', at: [0.54, 0.86, -0.17] }].map(Object.freeze));
export const THRUSTER = Object.freeze({ id: 'thr', label: 'BOW THRUSTER', at: [-0.46, 0.895, -0.17], len: 0.13, swing: 36 });
/** How far a notch leans towards you from upright, degrees. */
export const bellAngle = (n) => LEVER.lean - (n / NOTCHES) * LEVER.swing;
/** Where a telegraph's knob is for a lever at `v`, and `k` of the way up to it. */
export const leverAt = (t, v, k = 1) => { const a = bellAngle(notchOf(v)) * RAD, l = LEVER.len * k; return [t.at[0], t.at[1] + Math.cos(a) * l, t.at[2] + Math.sin(a) * l]; };
export const thrusterAt = (v, k = 1, t = THRUSTER) => { const a = Math.max(-1, Math.min(1, v)) * t.swing * RAD, l = t.len * k; return [t.at[0] + Math.sin(a) * l, t.at[1] + Math.cos(a) * l, t.at[2]]; };

// ── the keys ──
// Each says what it does in one line for whoever points at it. `w` and `h` are its cap, on the middle worktop.
export const KEYS = Object.freeze([
  { id: 'gangway', label: 'GANGWAY', x: -0.885, up: 0.235, w: 0.112, h: 0.075, tip: 'Put the gangway down, or take it in' },
  { id: 'berth', label: 'BERTH', x: -0.76, up: 0.235, w: 0.112, h: 0.075, tip: 'Go alongside the nearest pier' },
  { id: 'horn', label: 'HORN', x: -0.8225, up: 0.105, w: 0.237, h: 0.1, tip: 'Sound the horn' },
  { id: 'auto', label: 'AUTO', x: 0.76, up: 0.235, w: 0.112, h: 0.075, tip: 'Autopilot: hold this heading and speed' },
  { id: 'chase', label: 'CHASE', x: 0.885, up: 0.235, w: 0.112, h: 0.075, tip: 'See her from astern' },
  { id: 'stop', label: 'ALL STOP', x: 0.8225, up: 0.105, w: 0.237, h: 0.1, tip: 'All stop: take the way off her', red: true },
].map(Object.freeze));
export const KEY_H = 0.014;                  // how proud of the worktop a cap stands

// ── what your hands do ──
// The keyboard, for the strip under the picture and for panels/room-helm.js. `hold` runs while it's down.
export const HANDS = Object.freeze({
  a: { act: 'wheel', by: -1, hold: true }, d: { act: 'wheel', by: 1, hold: true }, arrowleft: { act: 'wheel', by: -1, hold: true }, arrowright: { act: 'wheel', by: 1, hold: true },
  w: { act: 'ring', by: 1 }, s: { act: 'ring', by: -1 }, arrowup: { act: 'ring', by: 1 }, arrowdown: { act: 'ring', by: -1 },
  q: { act: 'thrust', by: -1, hold: true }, e: { act: 'thrust', by: 1, hold: true },
  ' ': { act: 'midships' }, x: { act: 'stop' }, t: { act: 'auto' }, h: { act: 'horn' }, b: { act: 'berth' }, g: { act: 'gangway' }, c: { act: 'chase' },
  f: { act: 'leave' }, 1: { act: 'leave' }, escape: { act: 'leave' },
});
export const HINTS = Object.freeze([['A D', 'wheel'], ['SPACE', 'midships'], ['W S', 'engines'], ['Q E', 'thruster'], ['T', 'autopilot'], ['X', 'all stop'], ['B', 'berth'], ['G', 'gangway'], ['H', 'horn'], ['C', 'chase view'], ['F', 'let go']]);

// ── the consoles ──
// The docking console stands at the forward end of a bridge wing, facing the bow, so right is starboard on either side.
const WING_TELEGRAPHS = Object.freeze(TELEGRAPHS.map((t, i) => Object.freeze({ ...t, at: [i ? 0.44 : 0.24, t.at[1], t.at[2]] })));
const WING_THRUSTER = Object.freeze({ ...THRUSTER, at: [-0.12, THRUSTER.at[1], THRUSTER.at[2]] });
const key = (id, o) => Object.freeze({ ...KEYS.find((k) => k.id === id), ...o });
const WING_KEYS = Object.freeze([key('gangway', { x: -0.52 }), key('berth', { x: -0.395 }), key('horn', { x: -0.52, w: 0.112 }), key('stop', { x: -0.395, w: 0.112 })]);
// THE ENGINE CONTROL BOARD: the same console with nothing to steer by. Four sets of keys, one a machine (ship-plant.js),
// port to starboard as the shaft display reads, each START, STOP, TRIP and RESET.
const BOARD_X = [['port', -0.93], ['one', -0.31], ['two', 0.31], ['stbd', 0.93]];
export const BOARD_KEYS = Object.freeze([['start', 'START', -1, 0.205, 'Start the'], ['stop', 'STOP', 1, 0.205, 'Shut down the'], ['trip', 'TRIP', -1, 0.095, 'Trip the'], ['reset', 'RESET', 1, 0.095, 'Reset the']].map(Object.freeze));
const BOARD_GROUPS = Object.freeze(BOARD_X.map(([m, x]) => Object.freeze({ m, x, w: 0.56, label: MACHINES[m].short })));
const BOARD_ALL = Object.freeze(BOARD_GROUPS.flatMap((G) => BOARD_KEYS.map(([does, label, side, up, tip]) => Object.freeze({ id: does + ':' + G.m, act: 'engine', does, m: G.m, label, x: G.x + side * 0.128, up, w: 0.236, h: 0.082, tip: `${tip} ${MACHINES[G.m].name}`, red: does === 'trip' }))));
const BOARD_HANDS = Object.freeze({
  a: { act: 'pick', by: -1 }, d: { act: 'pick', by: 1 }, arrowleft: { act: 'pick', by: -1 }, arrowright: { act: 'pick', by: 1 },
  w: { act: 'does', by: 'start' }, s: { act: 'does', by: 'stop' }, t: { act: 'does', by: 'trip' }, r: { act: 'does', by: 'reset' }, f: { act: 'leave' }, 1: { act: 'leave' }, escape: { act: 'leave' },
});
const BOARD_HINTS = Object.freeze([['A D', 'pick a machine'], ['W', 'start'], ['S', 'stop'], ['T', 'trip'], ['R', 'reset'], ['F', 'step back']]);
const BOARD_SCREENS = Object.freeze([{ id: 'plant', part: 0, x: -0.72, label: 'MACHINERY' }, { id: 'engines', part: 0, x: 0, label: 'SHAFTS' }, { id: 'load', part: 0, x: 0.72, label: 'POWER' }].map(Object.freeze));
const ofActs = (acts) => Object.freeze(Object.fromEntries(Object.entries(HANDS).filter(([, h]) => acts.includes(h.act))));
export const CONSOLES = Object.freeze({
  shiphelm: Object.freeze({ half: HELM.half, wing: HELM.wing, parts: [-1, 0, 1], dims: HELM.dims, z0: HELM.z0, wheel: true, screens: SCREENS, telegraphs: TELEGRAPHS, thruster: THRUSTER, keys: KEYS, hands: HANDS, hints: HINTS }),
  engineboard: Object.freeze({ half: 1.27, wing: 0, steel: true, parts: [0], dims: Object.freeze([2.54, 0.74, 1.24]), z0: 0.35, wheel: false, screens: BOARD_SCREENS, telegraphs: Object.freeze([]), thruster: null, groups: BOARD_GROUPS, keys: BOARD_ALL, hands: BOARD_HANDS, hints: BOARD_HINTS }),
  helmwing: Object.freeze({ half: 0.6, wing: 0, parts: [0], dims: Object.freeze([1.2, 0.74, 1.24]), z0: 0.35, wheel: false, screens: Object.freeze([Object.freeze({ ...SCREENS[2], x: 0 })]), telegraphs: WING_TELEGRAPHS, thruster: WING_THRUSTER, keys: WING_KEYS,
    hands: ofActs(['ring', 'thrust', 'stop', 'horn', 'berth', 'gangway', 'leave']), hints: Object.freeze(HINTS.filter(([, w]) => ['engines', 'thruster', 'all stop', 'berth', 'gangway', 'horn', 'let go'].includes(w))) }),
});
export const isHelm = (form) => Object.hasOwn(CONSOLES, form || '');
export const consoleOf = (form) => (isHelm(form) ? CONSOLES[form] : CONSOLES.shiphelm);

/** Everything on it a hand can work, and where: what a click is looked for among. A lever has one for each notch. */
export function helmControls(C = CONSOLES.shiphelm) {
  const W = helmFace(0, 'work'), out = [];
  if (C.wheel) for (const by of [-1, 1]) out.push({ id: by < 0 ? 'wheel-port' : 'wheel-stbd', act: 'wheel', by, at: onWheel(by * 80, WHEEL.r * 0.8), r: 0.1, tip: by < 0 ? 'Wheel to port' : 'Wheel to starboard' });
  if (C.wheel) out.push({ id: 'wheel-mid', act: 'midships', at: onWheel(0, 0, 0.03), r: 0.05, tip: 'Wheel amidships' });
  // a lever is worked by where on its scale you press: the notch there
  for (const t of C.telegraphs) for (let n = -NOTCHES; n <= NOTCHES; n++) out.push({ id: t.id + ':' + n, act: 'lever', side: t.id, v: valueOf(n), at: leverAt(t, valueOf(n)), r: 0.03, tip: `${t.id === 'port' ? 'Port' : 'Starboard'} engine ${bellName(valueOf(n))}` });
  if (C.thruster) for (const by of [-1, 1]) out.push({ id: by < 0 ? 'thr-port' : 'thr-stbd', act: 'thrust', by, at: thrusterAt(by, 1, C.thruster), r: 0.07, tip: by < 0 ? 'Push the bow to port' : 'Push the bow to starboard' });
  for (const k of C.keys) out.push({ id: k.id, act: k.act || k.id, does: k.does, m: k.m, at: onFace(W, k.x, k.up, KEY_H), r: Math.min(k.w, k.h) * 0.62, w: k.w, tip: k.tip });
  return out;
}

/** A point on the console as [u, v, y] in the room, for a piece `p` of its layout (at, turn); `dir` for a direction. */
export function helmAt(p, [a, y, c], dir = false) {
  const t = (p.turn || 0) * RAD, fu = Math.sin(t), fv = -Math.cos(t), x = -a, z = c + (dir ? 0 : consoleOf(p.form).z0);
  return [(dir ? 0 : p.u) - fv * x + fu * z, (dir ? 0 : p.v) + fu * x + fv * z, (dir ? 0 : p.y0 || 0) + y];
}

/** What the walk keeps out of, as boxes in the person's frame: [a0, a1, c0, c1]. A wing is three, stepped along it. */
export function helmBoxes(C = CONSOLES.shiphelm) {
  if (!C.wing) return [[-C.half, C.half, -HELM.back, 0.02]];
  const w = HELM.half + mitre(HELM.back), out = [[-w, w, -HELM.back, 0.02]];
  for (const part of [-1, 1]) for (let i = 0; i < 3; i++) {
    const s0 = i * HELM.wing / 3, s1 = (i + 1) * HELM.wing / 3, P = [[s0, 0], [s1, 0], [s0, HELM.back], [s1, HELM.back]].map(([s, d]) => onHelm(part, part * s, d, 0));
    out.push([Math.min(...P.map((p) => p[0])), Math.max(...P.map((p) => p[0])), Math.min(...P.map((p) => p[2])), Math.max(...P.map((p) => p[2]))]);
  }
  return out;
}
