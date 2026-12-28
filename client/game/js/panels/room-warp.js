// WHICH FURNITURE CHANGES, INTO WHAT, AND WHEN (docs/proposals/altered-states.md "The furniture"). While you're on
// something strong enough, a few pieces of the room you're in take a turn at being wrong: one bends or grows (a shape),
// one grows a surface that isn't its own (a skin), one goes down into the floor and comes back up as something else (a
// stand-in, gl/room-oddments.js), then each goes back and another has its turn. The drawing is gl/warp-glsl.js, on the
// GPU; this only decides, and hangs the answer on the room as `warpLive` (a few rows of numbers a frame) and
// `warpExtra` (the stand-ins' mesh, only when one comes or goes), which the street's worker is sent like any other part.
//
// ⚠ IT'S ALL IN YOUR HEAD. Nothing here touches the room: a sofa that's a mushroom is still the sofa, you still sit on
// it, everybody else sees a sofa, and the server is never told. So it comes off the same channels as the rest of what
// you see (altered-state.js), and a drug the player mustn't be told about (a `phantom`) moves nothing here either.
// ⚠ NEVER A PIECE SOMEBODY'S USING: one with a person on it or against it is left alone, and one you walk up to and sit
// on goes back to itself.
// Loaded the first time it's wanted (freelook-view.js owWarpTick), so nobody sober downloads it.
import { CHANNELS } from './altered-state.js';
import { STRIDE } from './gl/ballpark-mesh.js';
import { pieceOutline } from './gl/room-mesh.js';
import { pieceNo } from './gl/room-chunk.js';
import { facing } from '../../../shared/room-layout.js';
import { oddment, joinBatches, ODDMENTS, ROOM_FORMS } from './gl/room-oddments.js';
import { WARP_MAX, shapeNo, skinNo } from './gl/warp-glsl.js';

const AT = Object.fromEntries(CHANNELS.map((n, i) => [n, i]));

// What each kind of high does to a room. `on` is how much of it there is, off the channels; `shapes`, `skins` and `odds`
// what it draws from; `skin` and `odd` how often a turn has one; `turn` [seconds coming, staying, going]; `unseen`: it
// only ever changes behind your back.
export const MOODS = Object.freeze({
  // everything alive, growing, patterned
  psychedelic: { on: { lattice: 1, fractal: 1, hue: 0.85, melt: 0.8, breathe: 0.5 }, skin: 0.75, odd: 0.34, turn: [5, 16, 5],
    shapes: ['breathe', 'jelly', 'twist', 'balloon', 'weed', 'melt', 'topheavy', 'spire', 'curl', 'slices', 'float', 'mouth', 'tower', 'hop', 'stilts', 'apart', 'giant', 'thorns'],
    skins: ['paisley', 'scales', 'moss', 'space', 'water', 'jelly', 'gold', 'mercury', 'fur', 'candy', 'eyes', 'bark', 'pixels', 'porcelain', 'embers'],
    odds: ['mushrooms', 'eyeball', 'tree', 'jellyfish', 'snail', 'teapot', 'fish', 'hand', 'cake', 'tentacles', 'city', 'balloondog', 'flower', 'icecream', 'moon', 'lips', 'cactus', 'chessman', 'hookah', 'organ', 'duck'] },
  // the room a long way off, and flat, and hung wrong
  dissociative: { on: { far: 1, tunnel: 0.75, drift: 0.8 }, skin: 0.4, odd: 0.3, turn: [7, 18, 7],
    shapes: ['recede', 'toy', 'cutout', 'long', 'float', 'upturned', 'ceiling', 'flat', 'tower', 'slices', 'apart', 'giant', 'blocks', 'fold'],
    skins: ['space', 'frost', 'mercury', 'sketch', 'porcelain', 'water', 'circuit', 'pixels'],
    odds: ['door', 'ladder', 'egg', 'city', 'telephone', 'hourglass', 'chairs', 'moon', 'chessman', 'piano', 'telescope', 'bath', 'tank', 'jellyfish', 'like', 'like', 'like'] },
  // only behind your back
  deliriant: { on: { spiders: 1, murk: 1, corner: 1 }, skin: 0.5, odd: 0.42, turn: [0, 14, 0], unseen: true,
    shapes: ['face', 'walk', 'tremble', 'shy', 'crooked', 'mouth', 'stilts', 'lean', 'upturned', 'thorns', 'giant', 'ceiling'],
    skins: ['ants', 'mould', 'flesh', 'eyes', 'fur', 'embers', 'scales'],
    odds: ['sheeted', 'coffin', 'tentacles', 'tooth', 'eyeball', 'telephone', 'chairs', 'door', 'hand', 'skull', 'candle', 'mopbucket', 'bunk', 'sheeted', 'like', 'like'] },
  // sharp, quick, too much of it
  stimulant: { on: { sharp: 1, pulse: 0.9, glitter: 0.7, jitter: 0.5 }, skin: 0.35, odd: 0.14, turn: [1.6, 8, 1.8],
    shapes: ['tremble', 'thorns', 'spire', 'tower', 'crooked', 'blocks', 'hop', 'lean', 'long', 'slices'],
    skins: ['circuit', 'pixels', 'mercury', 'gold', 'ants', 'candy', 'frost'],
    odds: ['clock', 'cactus', 'city', 'slots', 'jukebox', 'hourglass', 'treadmill', 'boombox'] },
  // nothing stands up straight
  drunk: { on: { double: 0.9, sway: 0.85, swim: 0.6, smear: 0.6 }, skin: 0.03, odd: 0.10, turn: [4, 13, 4],
    shapes: ['lean', 'droop', 'crooked', 'jelly', 'walk', 'shy', 'curl', 'flat', 'hop', 'long', 'upturned'],
    skins: ['jelly', 'water'],
    odds: ['duck', 'balloondog', 'lips', 'jukebox', 'like'] },
  // warm, soft, going down slowly
  opiate: { on: { lids: 0.95, veins: 0.9, warm: 0.7, bloom: 0.5 }, skin: 0.42, odd: 0.12, turn: [9, 20, 8],
    shapes: ['melt', 'balloon', 'droop', 'breathe', 'jelly', 'topheavy', 'flat', 'weed', 'recede'],
    skins: ['moss', 'fur', 'jelly', 'water', 'gold', 'frost', 'flesh'],
    odds: ['egg', 'flower', 'candle', 'lips', 'moon', 'wingback', 'bath', 'jellyfish'] },
});
// the shapes that are a movement, left out with reduced motion, where the rest stand still in their new shape
const MOTION = new Set(['breathe', 'jelly', 'walk', 'tremble', 'hop', 'weed', 'face']);
// how a stand-in holds itself once it's up, for the ones that would look dead stood still
const ALIVE = { jellyfish: 'float', moon: 'float', tentacles: 'weed', tree: 'weed', flower: 'weed', mushrooms: 'breathe', eyeball: 'face', sheeted: 'face', skull: 'face', hand: 'weed', cake: 'jelly', lips: 'mouth', clock: 'tremble', snail: 'walk', duck: 'hop', fish: 'jelly' };

// what's built in, part of a machine, or a place somebody stands: left alone
const FIXED = new Set(['counter', 'corner', 'module', 'cooktop', 'induction', 'slab', 'barwall', 'chemwall', 'seam', 'column', 'rail', 'balustrade', 'stage', 'runway', 'platform', 'stagesteps', 'pool', 'vat', 'vatrack', 'gantry',
  'manifold', 'morphex', 'cashcage', 'boxoffice', 'seatdoor', 'turnstile', 'scoreboard', 'resurfacer', 'banner', 'celldoor', 'cellwall', 'cubicle', 'draingrate', 'awning', 'gearpod', 'pipe_mouth', 'reception', 'poker', 'rug',
  'catstatue', 'bronze', 'champion', 'dutydesk', 'vendor', 'shower', 'wetroom', 'gang']);
const FIXED_ARCHE = new Set(['surface', 'hob', 'sink', 'toilet', 'shower', 'deck', 'stall', 'urinal']);
export function warpable(p) {
  return !!p && !p.annex && !p.model && !FIXED.has(p.form) && !FIXED_ARCHE.has(p.arche) && !p.on && p.w * p.d > 0.05 && p.w * p.d < 5.5 && p.h > 0.12 && p.h < 2.7;
}

const lerp = (a, b, k) => a + (b - a) * k, ease = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; h = Math.imul(h, 3266489917); return (h ^ (h >>> 16)) >>> 0; };

// hung on a wall: it only does what a thing with nothing under it can, and never turns into something stood on the floor
export const hung = (p) => (p.y0 || 0) > 0.3;
const HUNG_SHAPES = ['breathe', 'melt', 'twist', 'jelly', 'droop', 'balloon', 'crooked', 'slices', 'apart', 'mouth', 'tremble', 'toy', 'spire', 'cutout'];

// How much of each mood there is in what you're seeing, 0 to 1, off the eased channels (altered-state.js alteredNow().k).
export function moodsOf(k) {
  const out = {};
  for (const [name, m] of Object.entries(MOODS)) { let v = 0; for (const c in m.on) v = Math.max(v, m.on[c] * k[AT[c]]); if (v > 0.02) out[name] = Math.min(1, v); }
  // colour washes and soft light come with half the list, so a mood has to have something of its own beside the strongest
  const top = Math.max(0, ...Object.values(out));
  for (const n in out) if (out[n] < top * 0.45) delete out[n];
  return out;
}

// A piece's box, off its own mesh: its middle on the floor and its half sizes, in its own frame turned to face its front,
// as gl/warp-glsl.js wants a row. Kept on the layout, so a piece is measured once.
export function boxOf(L, p, batch) {
  if (!batch?.n) return null;
  const [fu, fv] = facing(p.turn), o = L.world(p.u, p.v, 0), q = L.world(p.u + fu, p.v + fv, 0), a = Math.atan2(q[0] - o[0], q[2] - o[2]), c = Math.cos(a), s = Math.sin(a);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
  const d = batch.data;
  for (let i = 0; i < batch.n * STRIDE; i += STRIDE) {
    const dx = d[i] - o[0], dz = d[i + 2] - o[2], x = dx * c - dz * s, z = dx * s + dz * c, y = d[i + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  return { at: [o[0] + mx * c + mz * s, y0, o[2] - mx * s + mz * c], a, hw: (x1 - x0) / 2, h: y1 - y0, hd: (z1 - z0) / 2 };
}

// ── the room's turns ──
// one a room; { L, turns: Map(id -> turn), boxes, next, n, ver, sig }
const STATE = new WeakMap();
let forced = null;
// The lab's and the harness's way in: { shape, skin, odd } on every piece it can (or `forms`, or `max` of them), held at
// `k` of the way, until it's called with null.
export function forceWarp(o) { forced = o ? { ...o } : null; }
globalThis.__warp = forceWarp;

function pick(list, r) { return list[Math.min(list.length - 1, Math.floor(r() * list.length))]; }
// What a turn is: drawn off the mood's lists. Pure but for `r`.
export function rollTurn(mood, r, { reduced = false, others = [], hung = false } = {}) {
  const m = MOODS[mood], all = hung ? HUNG_SHAPES : m.shapes, shapes = reduced ? all.filter((s) => !MOTION.has(s)) : all;
  let odd = r() < m.odd && !hung ? pick(m.odds, r) : null;
  if (odd === 'like') odd = others.length ? 'like:' + pick(others, r) : 'chairs';
  const skin = r() < m.skin * (odd ? 0.35 : 1) ? pick(m.skins, r) : null;
  // a skin on its own is enough about one time in three, and a stand-in only moves if it's the sort that does
  const shape = odd ? (reduced ? null : ALIVE[odd] || (r() < 0.3 ? pick(['breathe', 'jelly', 'lean', 'face'], r) : null)) : skin && r() < 0.32 ? null : pick(shapes, r);
  return { mood, odd, skin, shape, hue: r(), seed: r(), pace: 0.75 + r() * 0.6, away: r() < 0.6 ? 'sink' : 'fold' };
}

const rowsOf = () => ({ n: 0, A: new Float32Array(WARP_MAX * 4), B: new Float32Array(WARP_MAX * 4), C: new Float32Array(WARP_MAX * 4), D: new Float32Array(WARP_MAX * 4), eye: [0, 1.6, 0], t: 0 });
// `no`: whose vertices it bends (gl/room-chunk.js pieceNo), or 0 for a stand-in's
function row(out, b, top, shape, k, t, seed, skin, sk, hue, cap, no) {
  if (out.n >= WARP_MAX) return;
  const i = out.n++ * 4;
  out.A.set([b.at[0], b.at[1], b.at[2], b.a], i); out.B.set([b.hw, b.h, b.hd, top], i);
  out.C.set([shapeNo(shape || 'none') + (no ? 128 * no : 64), shape ? k : 0, t, seed], i); out.D.set([skinNo(skin || 'none'), skin ? sk : 0, hue, cap], i);
}

// Whether a piece is in front of you: `view` the camera's { yaw, pitch } in degrees, about 62 degrees either side.
export const seenFrom = (r, eye, view) => (p) => {
  const c = r.L.world(p.u, p.v, (p.y0 || 0) + p.h / 2), M = r.M, d = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]];
  const x = M[0] * d[0] + M[4] * d[1] + M[8] * d[2], y = M[1] * d[0] + M[5] * d[1] + M[9] * d[2], l = Math.hypot(x, y) || 1, w = (view?.yaw || 0) * Math.PI / 180;
  return (x * Math.sin(w) - y * Math.cos(w)) / l > 0.47;
};
// One frame of room `r` (room-interiors.js). `a` is alteredNow() (its clock stands still with reduced motion), `eye` yours
// in the room's metres, `view` the camera's { yaw }, `taken` where people are ([[u, v]]), you among them, and `sat` the id
// of what you're sat on. Clears the room and returns 0 when there's nothing to do.
export function warpTick(r, { a, now, eye, view = null, taken = [], sat = null, reduced = false }) {
  const L = r?.L;
  if (!L || L.spec?.unit === 'ft' || r.voidNow || (!a && !forced && !STATE.get(r)?.forced)) { warpClear(r); return 0; }
  let S = STATE.get(r);
  if (!S || S.L !== L) { S = { L, turns: new Map(), boxes: new Map(), next: 0, n: 0, ver: S?.ver || 0, sig: '', last: now }; STATE.set(r, S); }
  const dt = Math.min(0.1, Math.max(0, (now - S.last) / 1000)); S.last = now;
  const moods = a ? moodsOf(a.k) : {}, list = Object.entries(moods), power = Math.max(0, ...Object.values(moods));
  const pieces = S.pieces || (S.pieces = L.placed.filter(warpable));
  const box = (p) => { let b = S.boxes.get(p.id); if (b === undefined) { b = null; try { b = boxOf(L, p, pieceOutline(L, p.id)); } catch { /* it stays as it is */ } S.boxes.set(p.id, b); } return b; };
  const sees = seenFrom(r, eye, view), busy = (p) => (sat != null && String(sat) === String(p.id)) || taken.some(([u, v]) => Math.abs(u - p.u) < p.w / 2 + 0.35 && Math.abs(v - p.v) < Math.max(p.w, p.d) / 2 + 0.35 && Math.hypot(u - p.u, v - p.v) < Math.hypot(p.w, p.d) / 2 + 0.3);

  if (forced || S.forced) {
    if (S.forced !== forced) {
      S.turns.clear(); S.forced = forced;
      const want = pieces.filter((p) => forced && (!forced.forms || forced.forms.includes(p.form))).slice(0, forced?.max || 4);
      for (const p of want) S.turns.set(p.id, { p, mood: 'psychedelic', odd: null, skin: null, shape: null, hue: 0.6, seed: 0.37, pace: 1, away: 'sink', ...forced, k: forced.k ?? 1, stage: 'stay', left: 1e9 });
    }
  } else {
    // a new turn, when there's room for one: more at once the harder you're on it
    const most = power < 0.18 ? 0 : Math.min(4, 1 + Math.floor(power * 3.6));
    if (S.turns.size < most && now >= S.next && list.length) {
      const roll = () => ((hash(r.key + '|' + (S.n++) + '|' + Math.floor(now)) & 0xffffff) / 0x1000000);
      let x = roll() * list.reduce((s, [, v]) => s + v, 0), mood = list[0][0];
      for (const [name, v] of list) { mood = name; if ((x -= v) <= 0) break; }
      const m = MOODS[mood], odds = [...S.turns.values()].filter((q) => q.odd).length;
      const free = pieces.filter((p) => !S.turns.has(p.id) && p.id !== S.lastId && !busy(p) && (!m.unseen || !sees(p)));
      // mostly what you're looking at, or near
      free.sort((p, q) => near(p) - near(q));
      function near(p) { const c = L.world(p.u, p.v, 0); return Math.hypot(c[0] - eye[0], c[2] - eye[2]) + (sees(p) ? 0 : 4); }
      const p = free.length ? free[Math.floor(roll() * roll() * free.length)] : null, b = p && box(p);
      if (b) {
        const others = L.placed.filter((q) => q.id !== p.id && warpable(q) && q.form !== p.form && !hung(q)).map((q) => q.id);
        const T = rollTurn(mood, roll, { reduced, others, hung: hung(p) });
        if (T.odd && odds >= 2) T.odd = null, T.shape ||= pick(m.shapes.filter((s) => !reduced || !MOTION.has(s)), roll);
        const [inS, stay, outS] = m.turn;
        S.turns.set(p.id, { p, ...T, k: 0, stage: 'in', inS: inS * lerp(0.8, 1.3, roll()) * (reduced ? 1.8 : 1), outS, left: stay * lerp(0.6, 1.5, roll()), unseen: !!m.unseen });
      }
      S.next = now + lerp(3500, 700, power) * lerp(0.6, 1.4, roll());
    }
    for (const [id, T] of S.turns) {
      const seen = sees(T.p);
      if (T.stage !== 'out' && (busy(T.p) || !list.length)) { T.stage = 'out'; T.outS = busy(T.p) ? 1.1 : 3; T.unseen = false; }
      if (T.stage === 'in') { T.k = T.unseen ? (seen ? T.k : 1) : Math.min(1, T.k + dt / Math.max(0.2, T.inS)); if (T.k >= 1) T.stage = 'stay'; }
      else if (T.stage === 'stay') { if ((T.left -= dt) <= 0) T.stage = 'out'; }
      else { T.k = T.unseen ? (seen ? T.k : 0) : Math.max(0, T.k - dt / Math.max(0.2, T.outS)); if (T.k <= 0) { S.turns.delete(id); S.lastId = id; } }
    }
  }

  // the rows, and the stand-ins' one mesh, made again only when who's in it changes
  const out = rowsOf(), odds = [...S.turns.values()].filter((T) => T.odd), sig = odds.map((T) => T.p.id + ':' + T.odd).join('|');
  if (sig !== S.sig) {
    S.sig = sig;
    for (const T of odds) if (T.made === undefined) {
      try { T.made = oddment(L, T.p, T.odd, hash(T.odd + T.seed)); } catch (e) { T.made = null; console.warn('[room-warp]', T.odd, e?.message); }
      if (T.made) T.madeBox = boxOf(L, T.p, T.made.batch);
    }
    const batch = joinBatches(odds.map((T) => T.made?.batch).filter(Boolean));
    r.warpExtra = batch ? { batch, ink: batch, ver: ++S.ver, warp: 1 } : null;
  }
  const cap = (L.floor || 0) + L.h, how = forced ? 1 : lerp(0.5, 1, Math.min(1, power * 1.25));
  for (const T of S.turns.values()) {
    const b = box(T.p); if (!b) continue;
    const no = pieceNo(L, T.p);   // (and what's standing on it goes with it)
    const t = (a ? a.t : now / 1000) * T.pace + T.seed * 40, e = ease(T.k);
    if (T.odd && T.madeBox) {
      // down with the one over the first half, up with the other over the second
      const go = ease(T.k * 2), come = ease(T.k * 2 - 1);
      row(out, b, 9, T.away, go, t, T.seed, null, 0, T.hue, cap, no);
      if (come > 0) {
        if (T.shape) row(out, T.madeBox, 9, T.shape, come * how, t, T.seed, T.skin, come, T.hue, cap, 0);
        row(out, T.madeBox, 9, T.away, 1 - come, t, T.seed, T.shape ? null : T.skin, come, T.hue, cap, 0);
      } else row(out, T.madeBox, 9, 'sink', 1, t, T.seed, null, 0, T.hue, cap, 0);
    } else row(out, b, 9, T.shape, e * how, t, T.seed, T.skin, e, T.hue, cap, no);
  }
  out.eye = [eye[0], eye[1], eye[2]]; out.t = a ? a.t : now / 1000;
  // (hung with no rows too: the layer starts on the program that draws them the first frame it sees one, gl/interiors.js warpWanted)
  r.warpLive = out;
  return S.turns.size + 1;
}

export function warpClear(r) {
  if (!r) return;
  if (r.warpLive) r.warpLive = null;
  if (r.warpExtra) r.warpExtra = null;
  STATE.delete(r);
}
// what's having a turn, for a harness: [piece id, form, shape, skin, stand-in, how far]
export const warpTurns = (r) => [...(STATE.get(r)?.turns.values() || [])].map((T) => [T.p.id, T.p.form, T.shape, T.skin, T.odd, +T.k.toFixed(2), T.stage]);
export const ODD_NAMES = Object.freeze([...Object.keys(ODDMENTS), ...Object.keys(ROOM_FORMS)]);
