// The Works: three heavy works on the old South Gate ground behind Golden Goose Gardens, and the
// one table the content script, the GLASS arms and the map read (docs/proposals/the-works.md).
//
// Every building is a block of whole tiles. A block's own coordinates are TILES: u east and v south
// of its north-west corner, so the tile in column c and row r covers u c..c+1, v r..r+1. Heights are
// in tiles too, the arms' units. Every model is authored facing north; a tile whose entrance faces
// another way (the Press's door, west onto Ladle Lane) says so in `facing`, and the arm turns block
// coordinates into the tile's frame by it (glass/block-kit.js).
//
// ⚠ NOTHING STANDS ON ROW 923. The Curtain runs through the middle of every tile on it (the snapshot's
// `cur`), so the works stop at row 922 and row 923 is ground under the wall.
//
// ⚠ GRID COORDINATES, NOT ZONE IDS. East of column 914 a zone's id is one less than its grid x
// (zone_district_916_910 is at 917,910), and column 914 is zone_seam_914_*. Look a tile up by
// grid_x and grid_y, never by building an id from these numbers.
//
// ⚠ A TILE'S TYPE IS ITS PLACE IN THE BLOCK. The door tile is `<key>`, every other tile
// `<key>_<c>_<r>`, and the registry row for each says which column and row it is (`bc`, `br`).
// The shape and Lite bakes key by type, so each slice gets its own capture.

export const WORKS = {
  // The foundry: a stepped deco block of poured concrete with riveted steel wings, three fluted
  // stacks, arched furnace windows down the wings. Between the slums and the arena.
  slagworks: {
    name: 'The Slagworks', marker: 'SX', x: 917, y: 919, w: 3, d: 2, door: [1, 0], floors: 6,
    wingFloors: 3,   // the steel wings either side of the stepped middle column
  },
  // Coolant works: a windowless block of stained concrete, frosted mains, spherical tanks, a wall
  // of condenser fans. Right behind the arena, its mains run over the yard to the rink's ice plant.
  frosthouse: {
    name: 'The Frosthouse', marker: 'FH', x: 913, y: 919, w: 3, d: 2, door: [1, 0], floors: 4,
  },
  // Stamping and munitions: a long sawtooth shed of brick and corrugated steel, the drop hammers,
  // the scrap hoppers on the slum fence to the east. Straight behind the Slagworks, across the
  // narrow service gap the gantry spans (a gap inside the two blocks, not a tile of its own). Its
  // door is on the west end, onto Ladle Lane.
  press: {
    name: 'The Press', marker: 'PX', x: 917, y: 921, w: 3, d: 2, door: [0, 0], floors: 3, doorFacing: 'west',
  },
};

// Every tile of every works: { key, type, gx, gy, bc, br, door, floors, facing }. `facing` is the
// tile's flags.entrance: north for all but a door that opens another way. `floors` is what the
// skyline and collision read (skyline-scale.js) and what the tile's flags.floors says.
export function worksTiles() {
  const out = [];
  for (const [key, b] of Object.entries(WORKS)) {
    for (let r = 0; r < b.d; r++) for (let c = 0; c < b.w; c++) {
      const door = c === b.door[0] && r === b.door[1];
      const floors = b.wingFloors && c !== b.door[0] ? b.wingFloors : b.floors;
      const facing = door && b.doorFacing ? b.doorFacing : 'north';
      out.push({ key, type: door ? key : `${key}_${c}_${r}`, gx: b.x + c, gy: b.y + r, bc: c, br: r, door, floors, facing });
    }
  }
  return out;
}

// The pieces that cross the ground between buildings, in WORLD tiles (grid x, grid y, both at the
// north-west corner of a tile). Each is drawn by the arm of the building it belongs to, past its
// own block, so the street under it stays a street.
//
// The Slagworks' gantry: a crane bridge on lattice legs over the service gap between the Slagworks'
// back wall (y0) and the Press's north wall (y1), a hoist hanging off it with a glowing billet. The
// two walls stand here, and both arms read them from this line.
export const GANTRY = { x0: 917.55, x1: 919.45, y0: 920.72, y1: 921.3, z: 0.62 };
// The Frosthouse's coolant mains: two lagged pipes on trestles from its north wall across the
// arena's yard (row 918) into the back of the rink's west stand (915,917, the ice plant).
export const MAINS = { x: 915.62, y0: 919.0, y1: 918.0, z: 0.30 };

// The ground round them (grid coordinates), which the content script names and paints.
export const STREET = { name: 'Clinker Street', y: 918, x0: 912, x1: 914 };   // 915..918 stay the arena's Yard
export const LANE = { name: 'Ladle Lane', x: 916, y0: 919, y1: 923 };
// Under the wall: row 923, ground only (see the ⚠ at the top).
export const UNDER_WALL_Y = 923;
