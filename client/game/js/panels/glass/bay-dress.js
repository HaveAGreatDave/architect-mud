// What a depot wears. Every truck depot is the same shed (drawVehicleBay, windshield.js), because a rig drives into
// it and the door, the lift and the cutaway have to be the same everywhere. A building that should look like its own
// place from the road gets a DRESS here, by its slug: colours for the shed's own steel, and `build`, which adds
// to the outside of it. With no row a depot is the plain steel shed.
//
//   steel, roof, fascia   [r,g,b] for the walls from outside, the roof and the canopy's edge
//   out                   how far the staff door stands off the front, for a dress that builds a wall over it
//   build(o)              called twice: `o.mass` true for the solids, kept with the shed's own faces, then false
//                         every frame for the lettering, tube and lights
import { bldgSlug } from './model-registry.js';
import { LASTLOAD_DRESS } from './models/reach-lastload.js';

const DRESS = () => ({ thelastload: LASTLOAD_DRESS });   // (built on call: the import cycle through windshield.js)
export const bayDressOf = (cell) => (cell && cell.bn && cell.bt === 'truck_depot' && DRESS()[bldgSlug(cell.bn)]) || null;
