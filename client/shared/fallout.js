// WHAT AN ERUPTION DOES TO SOMEBODY: the ash that comes down on the wind, and the bombs that land near the summit.
//
// Like the eruption itself (eruption.js) it's a function of the wall clock, and of one thing more: the day's wind, which the
// server has and every view is sent (`wxField.wind`). So the server that chokes an engine and the page that draws the cloud
// work out the same ash, and a bomb that hits somebody is one they could see coming. Nothing here is stored or sent.
//
// ⚠ THE DAY'S WIND, NEVER THE GUST. A gust swings and a storm cell raises it on one tile, and two readers would put the
// cloud in two places.
import { BUILD, KINDS, eruptionSlot, eruptionShape } from './eruption.js';
import { TILE_M } from './world-scale.js';

const ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const h = (n) => { const v = Math.sin(n * 47.3) * 43758.5453; return v - Math.floor(v); };

// ── THE ASH ──
export const ASH_WORD = 0.15;    // as much as this and the weather on a tile is ash
export const ASH_CHOKE = 0.4;    // ...and as much as this and you can't breathe it
const ALOFT = 1.8;               // it blows harder up where the column is than it does on the ground

/** Which way the ash goes and how fast: x, y a unit bearing, u in tiles a second, lean how far over the column stands. */
export function driftOf(wind, l) {
  const kph = wind ? wind.kph || 0 : 15, a = wind ? wind.dir * Math.PI / 180 : 0;
  return { x: wind ? Math.sin(a) : l?.ux ?? 1, y: wind ? -Math.cos(a) : l?.uy ?? 0, u: Math.max(0.2, kph / 3.6 / TILE_M * ALOFT), lean: clamp(kph / 32, 0.12, 1) };
}
/** How far down the wind a blast's ash is still falling, in tiles: a great one's gets to Coldwater, thin. */
export const ashReach = (size) => 130 + 130 * clamp((size - 0.65) / 0.35, 0, 1);
// The cloud spreads along the wind as it goes, so ash falls for longer the further off you are: about five minutes at the
// mountain, and three times that at the far end.
const SPREAD = 90;
/** How far to either side of the wind it falls, `a` tiles down it. */
export const ashWide = (a) => 7 + 0.17 * a;
/** The blasts whose ash could still be in the air: { t (seconds since it started), size, reach }. */
export function cloudsOf(l, ms, u) {
  const e = l?.eruption, out = [];
  if (!e) return out;
  const n = Math.floor(ms / 1000 / e.every);
  for (let i = n; i > n - 6; i--) {
    const s = eruptionSlot(e, i), t = (ms - s.start) / 1000, reach = ashReach(s.size);
    if (KINDS[s.kind].ash > 0 && t > BUILD && t < BUILD + (s.last + 80 - BUILD) * (1 + reach / SPREAD) + reach / u) out.push({ t, size: s.size, reach });
  }
  return out;
}
let memo = null;   // the clouds of this second: most calls are a tile apart in the same tick, and nearly always there are none
/** How thick the ash is falling at (x, y), 0 to 1. */
export function ashAt(l, x, y, ms, wind) {
  const D = driftOf(wind, l), sec = Math.floor(ms / 1000);
  if (!memo || memo.l !== l || memo.sec !== sec || memo.u !== D.u) memo = { l, sec, u: D.u, clouds: cloudsOf(l, ms, D.u) };
  return ashFrom(l, memo.clouds, x, y, D);
}
/** The same off a list of clouds and a drift, for a caller that asks a lot at once or holds an eruption still. */
export function ashFrom(l, clouds, x, y, D) {
  let k = 0;
  for (const c of clouds) {
    const dx = x - l.x, dy = y - l.y, a = Math.max(0, dx * D.x + dy * D.y);
    if (a >= c.reach) continue;
    const off = a > 0 ? Math.abs(dx * D.y - dy * D.x) : Math.hypot(dx, dy), w = ashWide(a);
    if (off > w * 2.2) continue;
    const left = BUILD + (c.t - a / D.u - BUILD) / (1 + a / SPREAD);   // when what's falling here left the crater
    k = Math.max(k, eruptionShape(l.eruption, left, c.size, 'blast').ash * (1 - a / c.reach) * Math.exp(-(off * off) / (w * w)));
  }
  return k;
}
/** The quickest way out of the ash from (x, y), as a unit bearing: across the wind, on the side you're already nearer. */
export function clearOf(l, x, y, wind) {
  const D = driftOf(wind, l), side = (x - l.x) * -D.y + (y - l.y) * D.x < 0 ? -1 : 1;
  return { x: -D.y * side, y: D.x * side };
}
/** The ash that's on its way to (x, y): { in (seconds), peak }, or null when none of what's in the air will get there. */
export function ashDue(l, x, y, ms, wind) {
  let at = null, peak = 0;
  for (let s = 0; s <= 1700; s += 20) {
    const k = ashAt(l, x, y, ms + s * 1000, wind);
    if (k >= ASH_WORD) { at ??= s; peak = Math.max(peak, k); } else if (at != null) break;
  }
  return at == null ? null : { in: at, peak };
}

// ── THE BOMBS ── big enough to trail smoke. There are BOMBS of them, each with a place it always comes down, and in each
// ROUND of an eruption some of them fly.
export const BOMBS = 26, ROUND = 27, BOMBS_FOR = 130;
export const BOMB_HIT = 1.4;     // tiles from a bomb that it hurts you, in the air or where it lands
/** Bomb i: where it lands (on the mountain, never past its foot, where there's a camp), how high it's thrown, how long it's up and how far into a round it leaves. */
export function bombOf(l, i) {
  const s = 300 + i * 1.7, a = h(s) * Math.PI * 2, SR = l.solidRadius || l.radius, r = l.crater * 1.3 + (SR * 0.97 - l.crater * 1.3) * Math.sqrt(h(s + 0.4));
  return { s, x: l.x + Math.cos(a) * r, y: l.y + Math.sin(a) * r, apex: 9 + 15 * h(s + 0.6), T: 4.6 + 2.6 * h(s + 0.8), late: 26 * h(s + 0.9) };
}
/** How hard an eruption bursts, for the shock and the bombs. */
export const shockOf = (e) => (e && e.t >= BUILD ? (e.kind === 'blast' ? 1 : e.kind === 'fountain' ? 0.35 : 0) * e.size : 0);
/** The bombs of the round an eruption `e` (eruptionAt) is in, each with `up`, the seconds since it left. */
export function bombsUp(l, e) {
  const out = [], hard = shockOf(e);
  if (!(hard > 0)) return out;
  for (let i = 0; i < BOMBS; i++) {
    const b = bombOf(l, i), t = e.t - BUILD - b.late, k = Math.floor(t / ROUND);
    if (t < 0 || e.t - BUILD > BOMBS_FOR) continue;
    if (h(i * 3.31 + k * 17.13 + ((e.n || 0) % 997) * 0.713) < hard * (1.1 - (e.t - BUILD) / 160)) out.push({ ...b, i, up: t - k * ROUND });
  }
  return out;
}
/** Where bomb `b` is `up` seconds after it left. `z0` is the height it leaves at and `z1` the ground it comes down on. */
export function bombPath(l, b, up, z0, z1) {
  const k = clamp(up / b.T, 0, 1);
  return { x: l.x + (b.x - l.x) * k, y: l.y + (b.y - l.y) * k, z: z0 + (z1 - z0) * k + b.apex * 4 * k * (1 - k) };
}
