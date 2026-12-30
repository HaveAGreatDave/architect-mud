// The Layover: the motel's one plan, read by its GLASS arm (glass/models/reach-layover.js) and by the script that
// fits its rooms (scripts/content/layover-rooms.mjs). Change a wall, a door or the stair here and run that script.
//
// Tiles about the building's own middle: +x east, +y south (the street), heights from the street. A tile is
// 17.857 m. The rooms stand on the street's level, as every building's do, so `F2` is also the ground floor's height.
export const LAYOVER = {
  T: { x0: -0.42, x1: -0.13, y0: -0.13, y1: 0.27 },   // the office tower, three storeys; only the ground floor is rooms
  W: { x0: -0.42, x1: 0.44, y0: -0.42, y1: -0.13 },   // the cabin wing, two storeys, Amos's room in its west end
  F2: 0.218, F3: 0.414, EAVE: 0.61,
  WALK: 0.080,                                         // how far out the walk and the gallery over it come
  RAIL: 0.0695,                                        // the inside of their posts, which the rooms stop short of
  DOOR: -0.275, FRONT: 0.290,                          // the street door's middle, and the front of the office: the tower's
                                                       // wall and doorway-measure.js BAY_BACK, where every street door's room starts
  SIDE: -0.055,                                        // the office's door onto the walk, on the tower's east side
  BAY: [-0.035, 0.155, 0.345],                         // the middle of each cabin
  CABIN: { door: -0.052, win: 0.036, winHalf: 0.034, back: 0.030, backHalf: 0.030 },   // about its bay's middle
  // The stair up to the gallery: its foot and head, its middle line, half its width, and where the deck over it opens.
  STAIR: { x0: 0.083, x1: 0.363, y: 0.0266, w: 0.028, well: 0.150 },
};
