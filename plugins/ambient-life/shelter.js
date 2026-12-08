// Going in out of the weather. Answers the engine's sync `npc.homeward` hook: on a bad day somebody
// off shift stops wandering and goes home, and stays there until it eases.
//
// Who goes is a pure function of the id and the weather, so there's nothing to store and every
// restart agrees. Each person has a nerve (0..1, off the id): the severity they'll put up with is
// FLOOR + SPAN x nerve. A light storm sends the timid in; a bad one clears the street but for a few.
//
// Two readings, the worse one wins:
//   - the day's: baseSeverity, the city-wide floor (a hero event raises it). This is what keeps
//     them in once they're home, since an indoor zone reads 0 on its own.
//   - the tile's: getZoneSeverity under a cell. Somebody caught out in a downpour on a fair day
//     heads in, and comes back out when the cell has passed.
//
// It only moves people. What they say about it is the ordinary home-life pool.

import { getWeatherFieldSnapshot, getZoneSeverity } from '../../server/engine/environment.js';
import { hash } from '../../client/shared/npc-day.js';

export const SHELTER_FLOOR = 0.3;   // below this nobody minds
export const SHELTER_SPAN = 0.55;   // the bravest stay out up to FLOOR + SPAN

/** How much weather this person will put up with before going in (0..1). */
export const shelterNerve = (id) => SHELTER_FLOOR + SHELTER_SPAN * hash(String(id) + ':shelter');

/** The severity this person is under: the day's, or the tile's if that's worse. */
export function severityFor(zoneId) {
  const day = getWeatherFieldSnapshot()?.baseSeverity ?? 0;
  return Math.max(day, zoneId ? getZoneSeverity(zoneId) : 0);
}

/** The `npc.homeward` answer: `{ why: 'weather' }` or null. Sync, no query. */
export function shelterFromWeather({ npc, zoneId }) {
  if (!npc || npc.flags?.animal || npc.flags?.no_shelter) return null;
  return severityFor(zoneId) > shelterNerve(npc.id) ? { why: 'weather' } : null;
}

export const _shelter = { shelterNerve, severityFor, shelterFromWeather };
