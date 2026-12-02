// WHAT AN ENEMY STANDS ON, AND WHAT IT HAS LEFT. One answer for the server (plugins/streetfoes: how fast it can still
// come at you) and the view (windshield.js: how far it leans and wobbles over what's missing). A part that comes off in
// a fight is one of its body parts by the name the combat engine rolls (content/enemies body_parts): an arm, a leg, a
// side's legs, a tail, a wing.
//
// The body's kind is by its bestiary group (client/game/js/panels/gl/bestiary.js GROUPS), listed here for the few kinds
// that don't stand on two legs; everything else is a person, or what used to be one.

// four legs (the 'four' group): its "arms" are its forelegs
export const FOUR_LEGGED = new Set(['enemy_gutter_hound', 'enemy_feral_dog', 'enemy_wire_jackal', 'enemy_gutter_cat',
  'enemy_sewer_rat', 'enemy_slag_rat', 'enemy_rust_bull', 'enemy_thorn_harrow']);
// fliers: their arms are wings, and what they stand on is the air
export const WINGED = new Set(['enemy_sewer_bat', 'enemy_ashfall_drifter']);
// no legs at all: long things, heaps, and the machines that roll or hover
export const LEGLESS = new Set(['enemy_drain_snake', 'enemy_cable_eel', 'enemy_meltwater_lamprey', 'enemy_sump_leech',
  'enemy_harbor_lurker', 'enemy_bay_leviathan', 'enemy_sewer_slime', 'enemy_tar_horror', 'enemy_under_midden',
  'enemy_choke_swarm', 'enemy_sump_gulper', 'enemy_architect_drone', 'enemy_maint_drone', 'enemy_wanted_patrol_drone']);

// Parts that can come off in a fight without killing it (the head only comes off a killing blow)
export const LOSABLE = new Set(['left_arm', 'right_arm', 'left_leg', 'right_leg', 'left_legs', 'right_legs', 'tail']);

// What carries its weight, part by part: { part: [legs it is, side (+1 its left, -1 its right), end (+1 front, -1 back)] }
export function supportOf(tp, parts = []) {
  const has = (p) => parts.includes(p);
  if (LEGLESS.has(tp)) return { total: 0, legs: {} };
  if (WINGED.has(tp)) return { total: 2, wings: true, legs: { left_arm: [1, 1, 0], right_arm: [1, -1, 0] } };
  if (has('left_legs') || has('right_legs')) return { total: 6, legs: { left_legs: [3, 1, 0], right_legs: [3, -1, 0] } };
  if (FOUR_LEGGED.has(tp)) return { total: 4, legs: { left_arm: [1, 1, 1], right_arm: [1, -1, 1], left_leg: [1, 1, -1], right_leg: [1, -1, -1] } };
  return { total: 2, biped: true, legs: { left_leg: [1, 1, 0], right_leg: [1, -1, 0] } };
}

// How it can still move with `missing` ({ part: true }) gone: its speed as a share of whole, and where its weight now
// falls off its support ([across, along], +1 toward the missing side or end). The speed is the share of legs left,
// raised to a power for the fewer-legged (a biped on one leg hops; a dog on three trots): (left / total) ^ (4 / total),
// and never under CRAWL, which is dragging itself. A flier missing a wing can't fly, so it crawls.
export const CRAWL = 0.12;
export function mobility(tp, parts, missing = {}) {
  const S = supportOf(tp, parts);
  if (!S.total) return { speed: missing.tail ? 0.85 : 1, lean: [0, 0], down: false };
  let left = S.total, ax = 0, az = 0;
  for (const [part, [n, side, end]] of Object.entries(S.legs)) {
    if (!missing[part]) continue;
    left -= n; ax += side * n; az += end * n;
  }
  const share = Math.max(0, left / S.total);
  const down = (S.biped && left === 0) || (S.wings && left < S.total) || share < 0.34;
  const speed = down ? CRAWL : Math.max(CRAWL, Math.pow(share, 4 / S.total));
  return { speed, lean: [Math.max(-1, Math.min(1, ax / S.total * 2)), Math.max(-1, Math.min(1, az / S.total * 2))], down };
}
