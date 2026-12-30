// ERUPTIONS: when a volcano goes off, how, and what it's like between, worked out from the wall clock and nothing else.
//
// Like the birds and the sky lanes, an eruption is a pure function of its landform and Date.now(), so
// every player sees the same one at the same moment and the server says nothing. `eruption` on the
// landform (content/map/wildlands.json) is { every, last, cycle }: one eruption in each `every` seconds,
// at a different time in it, about `last` seconds long, and one great blast in each `cycle` of them.
// gl/volcano.js and gl/eruption-fx.js draw it and eruption-sound.js is heard.
//
// The run of one: the mountain shakes for BUILD seconds while the lake climbs, then it bursts, holds
// with a throb in it, and dies away. The lava that comes over the lip runs down the flows as a surge.
//
// THE KINDS (`KINDS`): a lava fountain; an ash blast, whose column climbs several times as high and falls back down the
// flanks in avalanches; an overflow, which is quiet and long and sends the most lava down; and a burst of steam.
//
// THE MOOD (`moodAt`): the mountain gets restless over the hours before its great blast, and is quiet after it, with the
// ash lying on the snow and the flows cooling. A spec with no `cycle` has fountains only and no moods.
export const BUILD = 18;
const LAKE_RISE = 3;      // tiles the lake climbs in the biggest one
const SURGE_LASTS = 95;   // seconds a surge takes to run off the foot of the longest flow
// last: of the spec's; loud: how violent; fire: the fountain and its light; ash and steam: the column; lake: how far it
// climbs; tail: how long a surge stays hot behind its head; hot: what it leaves in the flows.
export const KINDS = {
  fountain: { last: 1, loud: 1, fire: 1, ash: 0, steam: 0, lake: 1, tail: 14, hot: 0.8 },
  blast: { last: 1.7, loud: 1, fire: 1, ash: 1, steam: 0, lake: 0.6, tail: 14, hot: 0.9 },
  overflow: { last: 1.9, loud: 0.5, fire: 0.3, ash: 0, steam: 0.35, lake: 1, tail: 55, hot: 1 },
  steam: { last: 0.4, loud: 0.6, fire: 0.05, ash: 0, steam: 1, lake: 0, tail: 14, hot: 0 },
};
export const SLIDES = [22, 80, 145];   // seconds after a blast's burst that part of its column falls back down the mountain
export const SLIDE_RUN = 38;           // ...and how long one takes to reach the foot
const ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const roll = (n, salt) => { let h = Math.imul((n | 0) ^ (salt * 0x9e3779b1), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

const startOf = (spec, n, kind) => (n * spec.every + roll(n, 1) * Math.max(0, spec.every - spec.last * KINDS[kind].last - SURGE_LASTS)) * 1000;
// Which slot of cycle `c` is the great one: late in it, and never the same place twice running that you'd notice.
const greatOf = (spec, c) => c * spec.cycle + Math.floor(spec.cycle * (0.70 + 0.25 * roll(c, 5)));
const greatAt = (spec, c) => startOf(spec, greatOf(spec, c), 'blast') + BUILD * 1000;
// The great blasts either side of a moment: seconds since the last and until the next.
function greats(spec, ms) {
  const c = Math.floor(ms / 1000 / spec.every / spec.cycle), here = greatAt(spec, c);
  return ms >= here ? [(ms - here) / 1000, (greatAt(spec, c + 1) - ms) / 1000] : [(ms - greatAt(spec, c - 1)) / 1000, (here - ms) / 1000];
}
// How restless it is, 0 to 1: it climbs over the hours before the great blast and goes in the minutes after it.
function unrestAt(spec, ms) {
  if (!(spec.cycle > 0)) return 0;
  const [since, until] = greats(spec, ms);
  return Math.max(Math.pow(Math.max(0, 1 - until / (spec.every * spec.cycle * 0.55)), 1.4), Math.exp(-since / 500));
}
const MEMO = new WeakMap();
// The eruption of slot `n`: when it starts (ms), its kind, how big it is (0.65 to 1), and how many seconds it lasts.
export function eruptionSlot(spec, n) {
  let m = MEMO.get(spec);
  if (!m || m.size > 200) MEMO.set(spec, (m = new Map()));
  let s = m.get(n);
  if (!s) {
    let kind = 'fountain', size = 0.65 + 0.35 * roll(n, 2);
    if (spec.cycle > 0) {
      if (n === greatOf(spec, Math.floor(n / spec.cycle))) { kind = 'blast'; size = 1; } else {
        const u = unrestAt(spec, n * spec.every * 1000), r = roll(n, 3), blast = 0.22 * ss(0.3, 0.7, u), fountain = 0.27 + 0.3 * u, over = 0.31 * (1 - 0.6 * u);
        kind = r < blast ? 'blast' : r < blast + fountain ? 'fountain' : r < blast + fountain + over ? 'overflow' : 'steam';
        if (kind === 'blast') size = 0.65 + 0.12 * roll(n, 2);   // the great one is the great one
      }
    }
    m.set(n, (s = { n, start: startOf(spec, n, kind), kind, size, last: spec.last * KINDS[kind].last }));
  }
  return s;
}
// `t` seconds into one of `size` and `kind`:
//   power  how violent it is, 0..1: what you hear
//   fire   the fountain and the light it throws, 0..1: what you see at night, and what burns
//   ash, steam   how much of either is in the column, 0..1
//   surge  the seconds since the lava came over the lip, or -1 before it does (and in one that sends none)
//   lake   how far the lake has risen, in tiles. It's at its highest as it bursts, and drops as it pours out.
export function eruptionShape(spec, t, size = 1, kind = 'fountain') {
  const K = KINDS[kind], last = spec.last * K.last;
  if (!(t >= 0) || t > last + SURGE_LASTS) return { t: -1, power: 0, fire: 0, ash: 0, steam: 0, surge: -1, size: 0, lake: 0, kind, tail: K.tail };
  const hold = last * 0.55, over = 1 - ss(hold, last, t);
  const throb = 0.86 + 0.09 * Math.sin(t * 0.9) + 0.05 * Math.sin(t * 2.3 + 1);
  const p = t < BUILD ? 0.22 * ss(0, BUILD, t) : (0.22 + 0.78 * ss(BUILD, BUILD + (kind === 'blast' ? 0.8 : 3), t)) * throb;
  const spent = kind === 'overflow' ? 0 : 0.45 * ss(BUILD + 1, BUILD + 14, t);
  const fire = K.fire * (kind === 'blast' ? 1 - 0.55 * ss(BUILD + 6, BUILD + 40, t) : 1);   // a blast's fire goes into its ash
  return { t, kind, size, tail: K.tail,
    power: size * p * K.loud * over, fire: size * p * fire * over,
    ash: size * K.ash * ss(BUILD, BUILD + 45, t) * (1 - ss(last * 0.7, last + 80, t)),
    steam: size * K.steam * ss(BUILD - 9, BUILD + 2, t) * (1 - ss(hold, last + 30, t)),
    lake: LAKE_RISE * size * K.lake * ss(0, BUILD, t) * (1 - spent) * over,
    surge: K.hot > 0 && t >= BUILD + 1 ? t - BUILD - 1 : -1 };
}
export function eruptionAt(spec, ms) {
  if (!spec || !(spec.every > 0)) return null;
  const s = eruptionSlot(spec, Math.floor(ms / 1000 / spec.every));
  return { n: s.n, ...eruptionShape(spec, (ms - s.start) / 1000, s.size, s.kind) };
}

/**
 * What the mountain's like at a moment, whether or not it's erupting:
 *   unrest  how near its great blast is, 0..1: the steam, the glow of the crater, the quakes
 *   fall    how much of the last one's ash still lies on the snow, 0..1
 *   heat    how hot the flows are, 0..1: up as a surge runs down them, and dull over the hour or two after
 */
export const CALM = { unrest: 0, fall: 0, heat: 0.6 };   // the mountain with no moods, and as it was before it had them
export function moodAt(spec, ms) {
  if (!spec || !(spec.cycle > 0)) return CALM;
  const [since] = greats(spec, ms), P = spec.every * spec.cycle;
  let heat = 0.12;
  const now = Math.floor(ms / 1000 / spec.every);
  for (let n = now - 12; n <= now; n++) {
    const s = eruptionSlot(spec, n), a = (ms - s.start) / 1000 - BUILD - 1;
    if (a > 0) heat = Math.max(heat, KINDS[s.kind].hot * s.size * ss(0, 60, a) * Math.exp(-Math.max(0, a - 60) / 3000));
  }
  return { unrest: unrestAt(spec, ms), fall: ss(0, 200, since) * Math.exp(-since / (P * 0.24)) * (1 - ss(P * 0.42, P * 0.68, since)), heat };
}

// ── QUAKES ── a few an hour as it gets restless, off the same clock.
const QUAKE_S = 150;
/** The quake of the nth QUAKE_S seconds, or null: { at (ms), size 0..1, seed }. */
export function quakeOf(spec, n) {
  const at = (n + 0.1 + 0.8 * roll(n, 31)) * QUAKE_S * 1000, u = unrestAt(spec, at);
  return u > 0.12 && roll(n, 32) < 0.8 * u ? { at, size: 0.25 + 0.75 * u * roll(n, 33), seed: n } : null;
}
export function quakesIn(spec, from, to) {
  const out = [];
  if (spec?.cycle > 0) for (let n = Math.floor(from / 1000 / QUAKE_S); n <= Math.floor(to / 1000 / QUAKE_S); n++) { const q = quakeOf(spec, n); if (q && q.at > from && q.at <= to) out.push(q); }
  return out;
}
