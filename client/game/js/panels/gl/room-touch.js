// ── Contact with the furniture ─────────────────────────────────────────────────────────────────────────────────────
// Where somebody idling in a room puts a hand or their back on what's round them (docs/proposals/hd-figure.md,
// "Contact with the furniture"): stood at a bar or a counter, the palms flat on its top; sat at a table or a bar, the
// forearms on it; sat in an armchair or at a sofa's end, a hand on the armrest; stood with their back to a wall, leant
// on it. It's worked out from the room's layout (`L.placed`, its walls) and where the body is and faces, nothing else,
// so it's the same every frame and the same for anyone stood there. gl/room-people.js takes it: the wall's lean picks
// the idle list and stands the body off the wall as far as the lean wants, and the hands go to gl/figure-reach.js
// finishArms as `touch`, which lays each palm flat where it says if the clip's own hands are free (TOUCH_FREE).
//
// The room's frame is its layout's: u across, v in, heights up, in the layout's own units (a room laid out in feet is
// in feet). Its world() keeps those units, so what comes back is in the host's world frame.
import { facing, doorwaysOf } from '../../../../shared/room-layout.js';
import { FT_M } from '../../../../shared/world-scale.js';
import { LEAN } from '../actor3d.js';

export const TOUCH = { on: 1 };

// The idle clips that leave a hand free to rest on something: their arms hang, or they only sway, look about or sigh.
// A clip that does something with its hands (a scratch, the watch, a phone, arms folded) keeps them. A man's 'Wide'
// twin of a sitting clip counts as the clip.
const FREE = {
  bar: /^(idle|idleShift|idleLook|idleLookUp|idleSigh|idleRock|idleSway|listen)$/,
  table: /^(sit|sitRest|sitAnkles|sitTuck|sitLean)$/,
  board: /^(sit|sitRest|sitAnkles|sitTuck|sitLean|sitMo\.(look|roll|nod|sigh)\..*)$/,
  arm: /^(sit|sitRest|sitBack|sitAnkles|sitCross|sitCrossR|sitTuck|sitStare)$/,
};
export const touchFree = (kind, clip) => !!clip && !!FREE[kind]?.test(String(clip).replace(/Wide$/, ''));
// How much of an idle plan ({ a, b, k }, two clips and the mix between) is a clip that leaves the hands free: a hand
// comes off as a clip that wants it eases in, and goes back as it eases out
export const touchWeight = (touch, plan) => (touch && plan ? touchFree(touch.kind, plan.a) * (1 - plan.k) + touchFree(touch.kind, plan.b) * plan.k : 0);
// How far forward (radians, at the small of the back and the chest: actor-layers.js `lean`) the hands on it take them
export const TOUCH_LEAN = { table: 0.3, bar: 0.1, arm: 0, wall: 0 };

// What's stood at: a top between these heights (metres), its near edge this far in front of their feet at most
const BAR_TOP = [0.85, 1.25], BAR_NEAR = [0.08, 0.45];
// Sat at: a top this far above the floor and within this of the seat's spot
const SIT_TOP = [0.62, 1.2], SIT_NEAR = 0.6;
// A chessboard's half side, as a share of the table's own (gl/room-chess.js boardFrame): what's left is the rail
const BOARD_HALF = 0.33;
// An armrest: its width and the height of its top (metres), by the form (gl/room-fittings.js armchair, gl/room-hotel.js
// wingback and chesterfield, gl/room-mesh.js sofa). `h` means the piece's own height (a chesterfield's arms are its back's).
const ARM_FAR = 0.55;   // from their middle, past which it's somebody else's
const ARMS = { armchair: [0.14, 0.6], wingback: [0.14, 0.67], sofa: [0.2, 0.64], chesterfield: [0.25, 'h'] };
// A wall behind them, this far from their feet (metres), their back square to it within WALL_COS
const WALL_NEAR = [0.18, 0.6], WALL_COS = Math.cos(28 * Math.PI / 180);

const hashOf = (id, salt) => {
  let h = 2166136261 ^ salt;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
// a piece's frame on the floor: its middle, the way it faces (fu, fv) and its side (su, sv), half its width and depth
function frameOf(p) {
  const [fu, fv] = facing(p.turn || 0);
  return { u: p.u, v: p.v, fu, fv, su: -fv, sv: fu, hw: p.w / 2, hd: p.d / 2 };
}
// the body at (bu, bv) in a piece's frame: across (x) and along its facing (z)
const inPiece = (F, bu, bv) => { const du = bu - F.u, dv = bv - F.v; return [F.su * du + F.sv * dv, F.fu * du + F.fv * dv]; };
const fromPiece = (F, x, z) => [F.u + F.su * x + F.fu * z, F.v + F.sv * x + F.fv * z];

// What `body` (at [u, v], facing `fwd` with `left` on its left, units [u, v] in the layout) is in contact with, given the idle list `kind`
// gl/room-people.js would give them. Gives null, or { kind: 'bar'|'table'|'board'|'arm'|'wall', hands: { L?, R? }, back }:
// each hand { p (world point the middle of the palm goes on), e (on a top, the nearest it may come in to the edge, if
// p is out of their reach), f (world way the fingers point) }, at a chessboard `rest`, its rail, and in a chair with arms `arms`, both for gl/figure-rest.js, in place of any hands; and for the wall
// `back`, how far (layout units) to stand them further from it than they are (negative: nearer).
export function touchOf(L, body, kind, fwd, left) {
  if (!TOUCH.on || !L?.placed || !L.world || !body?.at || !fwd || !left) return null;
  const k = L.spec?.unit === 'ft' ? 1 / FT_M : 1, [bu, bv] = body.at, base = L.baseAt?.(bu, bv) || 0;
  const W = (u, v, y) => L.world(u, v, y);
  const dirW = (du, dv) => { const a = W(0, 0, 0), b = W(du, dv, 0); const d = [b[0] - a[0], 0, b[2] - a[2]], n = Math.hypot(d[0], d[2]) || 1; return [d[0] / n, 0, d[2] / n]; };
  const sat = body.pose === 'sit' && !!body.seat;
  if (!sat && kind === 'stand') {
    // 1. a top in front of them at a standing height: the bar, a counter, a high table
    let best = null;
    for (const p of L.placed) {
      if (p.arche !== 'surface' && p.arche !== 'table') continue;
      const top = ((p.rise || 0) + (p.y0 || 0) + (p.h || 0)) / k;
      if (!(top >= BAR_TOP[0] && top <= BAR_TOP[1])) continue;
      const F = frameOf(p), [x, z] = inPiece(F, bu, bv);
      // the nearest point of its top to them, and how far it is in front of them
      const cx = Math.max(-F.hw, Math.min(F.hw, x)), cz = Math.max(-F.hd, Math.min(F.hd, z));
      const [nu, nv] = fromPiece(F, cx, cz), du = nu - bu, dv = nv - bv, dist = Math.hypot(du, dv) / k;
      if (dist < BAR_NEAR[0] || dist > BAR_NEAR[1]) continue;
      const ahead = (du * fwd[0] + dv * fwd[1]) / (dist * k);
      if (ahead < 0.88) continue;
      if (!best || dist < best.dist) best = { p, F, dist, top };
    }
    if (best) {
      // the palms a hand's width in over the edge, a shoulder's width apart, the fingers forward and turned in a little.
      // Both hands, or one (the other hanging), off who they are.
      const hz = best.dist * k + 0.07 * k, h = hashOf(body.id, 41), sides = h < 0.55 ? ['L', 'R'] : h < 0.775 ? ['L'] : ['R'];
      const hands = {};
      for (const s of sides) {
        const sd = s === 'L' ? 1 : -1, x = sd * (sides.length === 2 ? 0.2 : 0.17) * k;
        const u = bu + fwd[0] * hz + left[0] * x, v = bv + fwd[1] * hz + left[1] * x;
        const ez = best.dist * k + 0.03 * k;
        hands[s] = { p: W(u, v, best.top * k + base), e: W(bu + fwd[0] * ez + left[0] * x, bv + fwd[1] * ez + left[1] * x, best.top * k + base), f: dirW(fwd[0] - left[0] * sd * 0.35, fwd[1] - left[1] * sd * 0.35) };
      }
      return { kind: 'bar', hands };
    }
    // 2. a wall at their back, near enough to lean on
    const S = L.spec || {}, hu = (S.w || 4) / 2, dd = S.d || 5;
    const walls = [[1, 0, bu + hu], [-1, 0, hu - bu], [0, 1, bv], [0, -1, dd - bv]];   // [inward normal, distance]
    for (const [nu, nv, dist] of walls) {
      const m = dist / k;
      if (m < WALL_NEAR[0] || m > WALL_NEAR[1] || fwd[0] * nu + fwd[1] * nv < WALL_COS) continue;
      if (inDoorway(S, nu, nv, bu, bv)) continue;
      return { kind: 'wall', hands: {}, back: (LEAN.wall - m) * k };
    }
    return null;
  }
  if (!sat) return null;
  // 3. sat at a table or a bar, its top in front of them: the forearms on it, before the arms of the chair they're in
  const top = kind === 'sitTable' || kind === 'sitBoard' ? topAhead(L, body, fwd, left, k, base, W, dirW) : null;
  if (top) return top;
  // 4. sat in a chair with arms, or at a sofa's end: that arm on the armrest, if it's near enough to be (`arms`, each
  // the middle of its top beside them, half its width and how far in front of them it goes, in layout units: which arm,
  // how and whether at all is gl/figure-rest.js onArm's)
  const seatP = body.seat.piece != null ? L.placed.find((q) => q.id === body.seat.piece) : null;
  const arm = seatP && ARMS[seatP.form];
  if (arm && (kind === 'sit' || kind === 'sitHome' || kind === 'sitTable')) {
    const F = frameOf(seatP), [x] = inPiece(F, bu, bv), aw = arm[0] * k, top = arm[1] === 'h' ? seatP.h - 0.03 * k : arm[1] * k;
    const arms = {}, z = inPiece(F, bu, bv)[1];
    for (const s of [-1, 1]) {
      const ax = s * (F.hw - aw / 2);
      if (Math.abs(ax - x) > ARM_FAR * k) continue;
      // which of their arms it is: the armrest's side of them
      const [au, av] = fromPiece(F, ax, z), side = (au - bu) * left[0] + (av - bv) * left[1] > 0 ? 'L' : 'R';
      arms[side] = { o: W(au, av, top + (seatP.rise || 0) + base), half: aw / 2, front: F.hd - z };
    }
    // (sat turned across the seat, neither's beside them)
    if ((arms.L || arms.R) && fwd[0] * F.fu + fwd[1] * F.fv > 0.8) return { kind: 'arm', hands: {}, arms, x: dirW(left[0], left[1]), z: dirW(F.fu, F.fv) };
  }
  return topAhead(L, body, fwd, left, k, base, W, dirW);
}
// The table or bar somebody's sat at, and their hands on its top: or null
function topAhead(L, body, fwd, left, k, base, W, dirW) {
  const [bu, bv] = body.at;
  let best = null;
  for (const p of L.placed) {
    if (!(p.arche === 'table' && p.form !== 'coffee') && p.arche !== 'surface') continue;
    const top = ((p.rise || 0) + (p.y0 || 0) + (p.h || 0)) / k;
    if (!(top >= SIT_TOP[0] && top <= SIT_TOP[1])) continue;
    const F = frameOf(p), [x, z] = inPiece(F, bu, bv);
    const cx = Math.max(-F.hw, Math.min(F.hw, x)), cz = Math.max(-F.hd, Math.min(F.hd, z));
    const [nu, nv] = fromPiece(F, cx, cz), du = nu - bu, dv = nv - bv, dist = Math.hypot(du, dv) / k;
    if (dist > SIT_NEAR) continue;
    const ahead = dist < 0.02 ? 1 : (du * fwd[0] + dv * fwd[1]) / (dist * k);
    if (ahead < 0.8) continue;
    if (!best || dist < best.dist) best = { dist, top, p };
  }
  if (!best) return null;
  // a board's set out on it: they rest on its rail, short of the men, one way and then another. `o` is the edge in front of
  // their middle, `x` along it to their left, `z` in over it, `depth` how far in the men start (layout units)
  if (best.p.form === 'games') {
    const z = best.dist * k;
    return { kind: 'board', hands: {}, rest: { o: W(bu + fwd[0] * z, bv + fwd[1] * z, best.top * k + base), x: dirW(left[0], left[1]), z: dirW(fwd[0], fwd[1]), depth: Math.min(best.p.w, best.p.d) * (0.5 - BOARD_HALF) } };
  }
  // the hands a forearm's length past the edge, close together, the fingers in toward each other: the elbows come
  // down on the edge
  const hz = (best.dist + 0.24) * k, ez = (best.dist + 0.05) * k, hands = {};
  for (const s of ['L', 'R']) {
    const sd = s === 'L' ? 1 : -1, x = sd * 0.12 * k;
    hands[s] = { p: W(bu + fwd[0] * hz + left[0] * x, bv + fwd[1] * hz + left[1] * x, best.top * k + base), e: W(bu + fwd[0] * ez + left[0] * x, bv + fwd[1] * ez + left[1] * x, best.top * k + base), f: dirW(fwd[0] - left[0] * sd * 0.8, fwd[1] - left[1] * sd * 0.8) };
  }
  return { kind: 'table', hands };
}
// whether a point by the wall with inward normal (nu, nv) is in one of its doorways (a doorway isn't leant on)
function inDoorway(S, nu, nv, bu, bv) {
  const wall = nu > 0 ? 'left' : nu < 0 ? 'right' : nv > 0 ? 'front' : 'back', x = nu ? bv : bu;
  for (const o of doorwaysOf(S)) if (o.wall === wall && x > o.a && x < o.b) return true;
  const extra = wall === 'back' ? S.annex?.door : wall === 'front' ? S.balcony?.door : null;
  return !!extra && x > extra[0] && x < extra[1];
}
