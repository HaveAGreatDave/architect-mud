// THE TRAIL TO BLACKDAMP, and what's on the ground of the camp (docs/proposals/blackdamp.md). One table for the tiles you walk
// (scripts/content/blackdamp-ground.mjs writes them, and fails if its own list differs) and for what GLASS draws on them
// (client/game/js/panels/glass/camp-trail.js). Nothing here is on a map or a list: you find it by looking at the ground.
//
// World tiles, y south. A distance ending in _M is metres.

export const TRAIL = [
  [786, 1002], [786, 1003], [786, 1004], [787, 1004], [787, 1005], [787, 1006], [787, 1007], [787, 1008], [788, 1008], [788, 1009], [788, 1010],
  [788, 1011], [787, 1011], [786, 1011], [785, 1011], [785, 1012], [785, 1013], [785, 1014], [785, 1015], [785, 1016], [786, 1016], [786, 1017],
  [786, 1018], [786, 1019], [787, 1019], [787, 1020], [787, 1021], [787, 1022], [786, 1022], [786, 1023], [786, 1024], [786, 1025], [786, 1026],
];
// How deep the prints are on a tile of it, 0 to 1, by its row: the wind has been at some, somebody's broom at others, and rock takes none
export const DEPTH_BY_ROW = { 1007: 0.35, 1008: 0.45, 1013: 0, 1014: 0, 1015: 0, 1017: 0.75, 1018: 0.5, 1021: 0.6, 1025: 0, 1026: 0 };
// Whoever has been along it: which way, how far off the middle and the length of a step, metres, and the tile of the trail they join at
export const WALKERS = [
  { way: 1, off_M: 0.32, step_M: 0.78, deep: 1, from: 0 },
  { way: -1, off_M: -0.36, step_M: 0.74, deep: 0.85, from: 0 },
  { way: 1, off_M: 1.05, step_M: 0.62, deep: 0.8, from: 13, limp: true },      // beside the first from here on, on a bad left leg
];
export const HURRY = [[786, 1016], [785, 1016]];      // where they run
export const SOFT = [786, 1004];                      // two steps into it, and back
export const CAIRN = { x: 788.15, y: 1011.14 };
export const STONES = [[786.94, 1006.35], [787.06, 1007.1], [786.93, 1007.85]];      // on edge, where the wind fills the prints in
export const CABLE = { x: 785.09, y0: 1012.55, y1: 1015.75, pins: 13, h_M: 0.98, axle: 9, rags: [3, 6, 8, 11] };
// The worn ways inside the ring, each a run of points, for as long as you can see in
export const PATHS = [
  [[786, 1023.3], [785.1, 1024.9], [784.55, 1027.4], [784.85, 1029.7], [785.9, 1030.12]],
  [[786.05, 1030.12], [787, 1030.05], [787.5, 1029.5], [787.92, 1029.06]],
  [[786.2, 1023.4], [787, 1025.6], [787.25, 1028.2], [787, 1029.9], [787.1, 1030.7], [787.32, 1031.02]],
  [[786.9, 1030.1], [785.9, 1030.75], [784.95, 1031.12]],
];
export const KNEE_STONE = { x: 787.43, y: 1031.02 };   // by the pad's switches
