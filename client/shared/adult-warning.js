// The 18+ warning at the front door: what it says, and the age sum behind it
// (docs/systems-adult-warning.md). The game client draws it (client/game/js/adult-gate.js)
// and the server refuses a sign-in that hasn't been through it (server/index.js), so the
// version lives here where both read it.
//
// Pure: no DOM and no storage, so scripts/client/adult-gate-smoke.mjs runs it in Node.

export const ADULT_AGE = 18;

// Raise this when WARNING_ITEMS gains something a player hasn't been told about. Everybody
// is then asked again, once.
export const WARNING_VERSION = 1;

// Wide on purpose, and never trimmed to match a setting: it lists what the game holds,
// whatever a player has switched off. Plain words. A warning that's a joke isn't a warning.
export const WARNING_ITEMS = [
  'Graphic violence and gore, dismemberment, torture and cannibalism',
  'Sexual content and nudity, and mentions of sexual violence',
  'Drugs, alcohol, smoking, addiction and overdose',
  'Suicide, self-harm and mental illness',
  'Strong language, and old books that contain racism and slavery',
  'Body horror, bodily fluids and harm to animals',
  'Gambling with in-game money',
  'Flashing lights and sudden loud sounds',
  'Other players, in text and voice. We don\'t control what they say',
];

/** True when a sign-in message carries the current warning's version. */
export const warningAccepted = (stamp) => stamp === WARNING_VERSION;

const whole = (v) => (/^\d+$/.test(String(v ?? '').trim()) ? Number(v) : NaN);

/**
 * How old is somebody, from as little as will settle it. The year alone is enough unless
 * this is the year they turn 18, and then the month and day are asked for too.
 *
 * Returns { state }, one of:
 *   'bad'    not a year or a date somebody could have been born on
 *   'date'   the year isn't enough: ask for the month and day
 *   'adult'
 *   'young'  with `year`, the year they turn 18
 */
export function ageCheck({ year, month, day }, now = new Date()) {
  const y = whole(year), thisYear = now.getFullYear();
  if (!(y >= thisYear - 120 && y <= thisYear)) return { state: 'bad' };
  const turns = y + ADULT_AGE;
  if (turns < thisYear) return { state: 'adult' };
  if (turns > thisYear) return { state: 'young', year: turns };
  if (month == null && day == null) return { state: 'date' };
  const m = whole(month), d = whole(day);
  const born = new Date(y, m - 1, d);
  if (!(born.getMonth() === m - 1 && born.getDate() === d)) return { state: 'bad' };
  // a 29 February birthday comes round on 1 March in a year without one, which is what Date does
  return new Date(turns, m - 1, d) <= now ? { state: 'adult' } : { state: 'young', year: turns };
}
