// The shape of somebody's day off, as a pure function of who they are and the game date: blocks of
// several hours at home and trips out, each trip a few stops. Nothing here reads the world or rolls,
// so a restart, a second server and a test all get the same day.
//
// A day runs from DAWN to DAWN, not midnight to midnight, so a night out isn't cut in half. Minutes
// after midnight are counted on (01:30 is 1530) and belong to the day before.

import { hash } from '../../client/shared/npc-day.js';

const H = 60;
export const DAWN = 5 * H, DAY_MIN = 24 * H;
const HOME_BLOCK = [3 * H, 5 * H];
const OUT_BLOCK = [2 * H, 3.5 * H];
const STOP = [35, 80];             // how long at one place, minutes
const SAME_AGAIN = 0.25;           // chance a block is followed by another of its own kind
const OWLS = 0.2;                  // the share of people who keep late hours
const RISE = [7 * H, 10 * H], BED = [21 * H, 24 * H];
const OWL_RISE = [10 * H, 13 * H], OWL_BED = [25.5 * H, 27.5 * H];

const span = ([a, b], r) => Math.round(a + r * (b - a));

export const isOwl = (id) => hash(`${id}:owl`) < OWLS;

// Days since 1970 for a 'YYYY-MM-DD…' game date.
export function dayNumber(date) {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(date || ''));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86_400_000 : 0;
}

function stopsIn(r, from, to) {
  const out = [];
  for (let t = from, i = 0; t < to; i++) {
    let end = t + span(STOP, r(`stop${from}:${i}`));
    if (to - end < STOP[0]) end = to;      // no time for another
    out.push({ from: t, to: end });
    t = end;
  }
  return out;
}

/** [{ what: 'home' | 'out', from, to, stops? }] covering DAWN to DAWN, in minutes from the day's midnight. */
export function dayPlan(id, day) {
  const r = (key) => hash(`${id}|${day}|${key}`), owl = isOwl(id);
  const rise = span(owl ? OWL_RISE : RISE, r('rise')), bed = span(owl ? OWL_BED : BED, r('bed'));
  const blocks = [{ what: 'home', from: DAWN, to: rise }];
  let what = r('first') < 0.5 ? 'home' : 'out';
  for (let t = rise, i = 0; t < bed; i++) {
    const to = Math.min(t + span(what === 'home' ? HOME_BLOCK : OUT_BLOCK, r(`len${i}`)), DAWN + DAY_MIN);
    blocks.push(what === 'out' ? { what, from: t, to, stops: stopsIn(r, t, to) } : { what, from: t, to });
    t = to;
    if (r(`next${i}`) >= SAME_AGAIN) what = what === 'home' ? 'out' : 'home';
  }
  const last = blocks[blocks.length - 1];
  if (last.to < DAWN + DAY_MIN) blocks.push({ what: 'home', from: last.to, to: DAWN + DAY_MIN });
  return blocks;
}

// An authored window (`flags.home_routine`) this minute falls in. `lead` opens each one early, so
// they're back in time for it. Hours are the game clock's; a window may cross midnight.
export function routineAt(list, minutes, lead = 0) {
  if (!Array.isArray(list)) return null;
  const m = minutes % DAY_MIN;
  for (const w of list) {
    const from = Number(w?.from) * H, to = Number(w?.to) * H;
    if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
    const len = (to - from + DAY_MIN) % DAY_MIN, into = (m - (from - lead) + 2 * DAY_MIN) % DAY_MIN;
    if (into < len + lead) return w;
  }
  return null;
}

const plans = new Map();   // id -> { day, blocks }
const ROUTINE_LEAD = 15;

/** Where the plan has them now: { what, key, room?, stop? }. `key` names the stop, or the block at home. */
export function planAt(npc, date, minutes) {
  const w = routineAt(npc.flags?.home_routine, minutes, ROUTINE_LEAD);
  if (w) return { what: 'home', key: `routine:${w.from}`, room: w.zone || null };
  const early = minutes < DAWN, day = dayNumber(date) - (early ? 1 : 0), m = early ? minutes + DAY_MIN : minutes;
  let p = plans.get(npc.id);
  if (!p || p.day !== day) plans.set(npc.id, (p = { day, blocks: dayPlan(npc.id, day) }));
  const b = p.blocks.find((x) => m >= x.from && m < x.to) || p.blocks[p.blocks.length - 1];
  if (b.what === 'home') return { what: 'home', key: `${day}:${b.from}` };
  const stop = b.stops.find((s) => m >= s.from && m < s.to) || b.stops[b.stops.length - 1];
  return { what: 'out', key: `${day}:${stop.from}`, block: `${day}:${b.from}`, left: stop.to - m };
}
