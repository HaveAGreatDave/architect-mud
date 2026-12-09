// Whether the city is dressed for the holidays: lights strung over the streets, the big tree in the
// park tile flagged `festive_tree`, and snowmen in the parks. Staff switch it with `sysop festive on|off`
// (plugins/admin/festive.js), which sends `{ type: 'festive', on }` to every client; GLASS reads it
// each frame (windshield.js drawFestoons and parkGeom's festive pass). Nothing here names a place.
export const FESTIVE = { on: false };
export function setFestive(on) { FESTIVE.on = !!on; }
export const isFestive = () => FESTIVE.on;
// The bulbs' colours, in turn along a string: red, green, gold, blue, warm white.
export const FESTIVE_BULBS = [[255, 58, 46], [52, 220, 92], [255, 196, 54], [70, 130, 255], [255, 236, 200]];
