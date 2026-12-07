// The two glasshouses on Yarrow Lane in Halcyon Fields: where they stand and which tile is which.
//
// Each is one building on a block of 2 by 2 tiles, drawn by one arm (`palm_house` in
// client/game/js/panels/glass/models/conservatory.js) in block coordinates: u east and v south of
// the block's north-west corner, in tiles. Every tile carries its own building type,
// `<key>_<column>_<row>`, and the model registry reads `bc`, `br`, `facing` and `variant` off it.
// Pure: no DOM and no GL, so the registry, the content scripts and the gates all load it.
//
// ⚠ ALL FOUR TILES FACE EAST, onto Yarrow Lane, where the door is. The River Road tiles used to face
// west; a block's slices must share one frame or the arm turns them apart.

export const GLASSHOUSES = Object.freeze({
  palm_house: { x: 887, y: 913, name: 'The Tropical House', door: [1, 1] },
  fern_house: { x: 887, y: 916, name: 'The Fern House', door: [1, 1] },
});
export const GLASSHOUSE_FACING = 'east';

export function glasshouseTiles() {
  const out = [];
  for (const [key, b] of Object.entries(GLASSHOUSES)) {
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
      out.push({ key, type: `${key}_${c}_${r}`, gx: b.x + c, gy: b.y + r, bc: c, br: r,
        door: c === b.door[0] && r === b.door[1], facing: GLASSHOUSE_FACING });
    }
  }
  return out;
}
