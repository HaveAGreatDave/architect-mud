// A CLUB'S NIGHT: when the house lights are up and who dances where (docs/proposals/cherry-pit-interior.md
// "The rota"). A pure function of the game clock and the dancers' own shifts (`vendor_schedule`), so the
// server's room, its text and every viewer's lights agree without a word passing between them.
//
// Each time a shift starts (any dancer's block opening, the doors at opening time included) the club stops
// for an INTERVAL: the music drops, the house lights come up and nobody's on a pole while the girls coming
// on get changed. After it the night runs in SETs, and at each new set the dancers on shift move round the
// stages one place, so everybody gets her turn on the headline stages.

export const CLUB_ROTA = Object.freeze({ interval: 15, set: 30 });   // game minutes
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// The minutes of the day (0..1439) a shift starts on day `dayIdx` (0 Sunday .. 6 Saturday), from every
// dancer's schedule. A block running past midnight starts on the day it's filed under, as the AI reads it.
export function shiftStarts(schedules, dayIdx) {
  const out = new Set();
  for (const s of schedules) for (const b of (s && s[DAYS[((dayIdx % 7) + 7) % 7]]) || []) {
    const from = Number(b?.from);
    if (Number.isFinite(from) && from >= 0 && from < 24) out.add(Math.round(from * 60));
  }
  return [...out].sort((a, b) => a - b);
}

// Where the night stands at `minutes` past midnight on day `dayIdx`: { house, since, set, left }.
// `house` is true through an interval; `since` is minutes since the last shift started; `set` counts the
// sets since that interval ended (0 the first); `left` is minutes until the interval or set changes.
// With no shift today or yesterday the club's shut, and the house lights are simply up.
export function clubNight(schedules, dayIdx, minutes, rota = CLUB_ROTA) {
  const today = shiftStarts(schedules, dayIdx), yest = shiftStarts(schedules, dayIdx - 1).map((m) => m - 1440);
  const starts = [...yest, ...today].filter((m) => m <= minutes);
  if (!starts.length) return { house: true, since: 0, set: 0, left: 0, shut: true };
  const last = starts[starts.length - 1], since = minutes - last;
  const next = today.find((m) => m > minutes);
  if (since < rota.interval) return { house: true, since, set: 0, left: rota.interval - since };
  const into = since - rota.interval, set = Math.floor(into / rota.set);
  const left = Math.min(rota.set - (into % rota.set), next !== undefined ? next - minutes : Infinity);
  return { house: false, since, set, left };
}

// The dancers on stage this set, each with her post: posts ranked headline first (POLE_RANK), dancers
// in a fixed order (by id) moved round one place a set. Fewer dancers than posts leaves the lowest posts
// empty; more leaves the last ones working the floor. [{ id, post }]
export function rotaPosts(ids, posts, set) {
  const order = [...ids].sort(), n = order.length, out = [];
  if (!n) return out;
  const shift = ((set % n) + n) % n;
  for (let i = 0; i < Math.min(n, posts.length); i++) out.push({ id: order[(i + shift) % n], post: posts[i] });
  return out;
}
