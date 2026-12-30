// Every region file of building-model arms. drawTypeModelArm (windshield.js) merges these tables
// into one lookup by m.type, so a new region file is one more line here and nothing else.
//
// Re-exports only. A table built here at load would break when a region module is the first thing
// imported (the cycle through windshield.js would reach this file before the region module had
// run), and windshield.js reads these lazily for the same reason. scripts/shapes/armtables.mjs
// fails a region file that isn't listed here.
export { OUTPOST_ARMS } from './outposts.js';
export { THORNWARREN_ARMS } from './thornwarren.js';
export { TWIN_PASS_ARMS } from './twin-pass.js';
export { DOWNTOWN_ARMS } from './downtown.js';
export { REACH_ARMS } from './the-reach.js';
export { YARDS_ARMS } from './yards.js';
export { WATERFRONT_ARMS } from './waterfront.js';
export { OLD_COLDWATER_ARMS } from './old-coldwater.js';
export { HALCYON_ARMS } from './halcyon-fields.js';
export { ASHWAY_ARMS } from './ashway.js';
export { COLISEUM_ARMS } from './coliseum.js';
export { PARKSIDE_ARMS } from './parkside.js';
export { PALAIS_BOWL_ARMS } from './palais-bowl.js';
export { GREENSIDE_ARMS } from './greenside.js';
export { LOT_BUILDING_ARMS } from './lot-buildings.js';
export { DEALERSHIP_ARMS } from './dealership.js';
export { CORVANE_ARMS } from './dealership-corvane.js';
export { CASTELLAN_ARMS } from './dealership-castellan.js';
export { RATION_ARMS } from './ration.js';
export { NOODLE_ARMS } from './noodle-counter.js';
export { WORKS_ARMS } from './the-works.js';
export { CONSERVATORY_ARMS } from './conservatory.js';
export { POUND_ARMS } from './vehicle-pound.js';
export { BLACKDAMP_ARMS } from './blackdamp.js';
