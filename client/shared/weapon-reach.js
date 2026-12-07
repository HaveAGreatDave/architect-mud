// WEAPON REACH: how far a swing lands, in metres, and the range bands a fight is told in. One table for the server's
// ring (plugins/ring, text fighters), streetfoes (walkers in GLASS) and any view that wants to draw it. A weapon may
// state its own `reach_m`; otherwise its skill decides. Pure and sync.

export const REACH_BY_SKILL = { unarmed: 1.8, blades: 2.0, clubs: 2.6, science: 2.4, firearms: 30, thrown: 30 };
export const MELEE_REACH_M = 2.4;   // a melee weapon of a skill not listed

export function reachOf(weaponStats) {
  const own = Number(weaponStats?.reach_m);
  if (own > 0) return own;
  if (!weaponStats) return REACH_BY_SKILL.unarmed;
  return REACH_BY_SKILL[weaponStats.weapon_skill] ?? MELEE_REACH_M;
}

// The bands, nearest first, and how far apart two fighters stand in each.
export const BANDS = ['close', 'reach', 'short', 'far'];
export const BAND_M = { close: 1.5, reach: 3, short: 8, far: 20 };
export const BAND_WORDS = {
  close: 'up close',
  reach: 'at arm\'s length',
  short: 'a few strides off',
  far: 'well back',
};

// The band a fighter with this reach has to be in to land a blow: the furthest one it covers.
export function bandFor(reachM) {
  let b = BANDS[0];
  for (const k of BANDS) if (BAND_M[k] <= reachM) b = k;
  return b;
}
