// THE AUTHORED VEHICLE ROW — what one file under content/vehicle_models/ may hold.
//
// The sibling of building-model-schema.js and, deliberately, a much smaller thing. A building is
// authored as GEOMETRY: segments, adornments, an affine basis, a compile step. A vehicle is not.
// Its mesh is built by code in aircraft3d.js off a row of plain numbers, so what is authored here
// is that row and nothing else — there are no shapes in this format, and adding some would mean
// writing a second mesh builder to disagree with the first.
//
// It lives in client/shared/ for the same reason its sibling does: three processes read it — the
// bake, the shapes smoke and the Modelshop's editor, which validates in the browser before it asks
// the server to write. One rule, three callers.
//
// ⚠ A FIXED-WING FILE IS THE RESOLVED ROW, not a patch over FW_DEFAULT. The code table spread the
// defaults into each class, and a file that kept doing that would be unreadable on its own — you
// could not tell a Warthog's span from its file. FW_DEFAULT stays in aircraft3d.js as the starting
// point for a NEW class and as the fallback for a class with no row, and nothing else reads it.
//
// ⚠ A HAND-DRAWN MESH IS A `mesh` FILE, NEVER A PARAMETER ROW. The Mayfly, the Cub, both
// helicopters and the wreck are meshes somebody drew, not proportions somebody set, so a `fw` row
// naming one would be numbers nothing builds from. They are authored as GEOMETRY instead — a list of
// parts in `kind: 'mesh'` files, compiled by client/shared/vehicle-mesh.js — which is a different
// thing and the only honest way to make them editable. (This comment used to say they must never
// have a file at all; that was right about parameter rows and is superseded for meshes.)
//
// ⚠ A MESH ID IS A BINDING, NOT ALWAYS A CLASS. `heli_armed` is what the `heli` class draws when it
// carries hardpoints; the unarmed file names it in `armedMesh`. Every other mesh id is its class.
//
// ⚠ A BOAT IS A VEHICLE AND NOT A FAMILY OF ITS OWN, which is the opposite call from the one
// fauna-model-schema.js made, and for the reason that file states. It refused the vehicle family
// because a goose filed as a vehicle would arrive at livery palettes, canopy glass, navigation
// lamps and gear retraction — every one of which is nonsense on a bird. A race boat wants ALL of
// them: it is painted like a dragster, it has a bubble canopy, it carries lamps, and it is drawn
// by drawAircraftModel through the same contact feed as everything else on the map. The test is
// not "does it fly", it is "does it want what this family gives you".
import { validateMesh } from './vehicle-mesh.js';

// ⚠ THERE IS NO `truck` KIND. The trucks were proportion rows (`truck_<type>.json`) until they were
// ported to mesh files (`mesh_truck_<type>.json`) and the builder that read the rows was retired
// (docs/proposals/hover-rigs.md). A truck file is a `mesh` now, with a `truck` block.
export const VEHICLE_KINDS = ['fw', 'boat', 'mesh'];

// Which classes, hulls and meshes a file may claim. A row for anything else is a file the renderer
// would never read, so it fails the build rather than sitting there looking authoritative.
export const VEHICLE_IDS = {
  fw: ['prop', 'gunship', 'heavy', 'locust', 'divebomber'],
  boat: ['hydro', 'spur', 'gamecock', 'skiff'],
  mesh: ['merlin', 'hornet', 'wolverine', 'regent', 'hedgehog', 'swift', 'courser', 'heli', 'heli_armed', 'heli_2076', 'heli_armed_2076', 'ultralight', 'ultralight_2076', 'grasshopper', 'grasshopper_2076', 'wreck', 'wreck_2076', 'drake', 'drake_2076', 'prop', 'prop_2076', 'heavy', 'heavy_2076', 'gunship', 'gunship_2076', 'divebomber', 'divebomber_2076', 'locust', 'locust_2076', 'podracer', 'podracer_skitter', 'podracer_sledge', 'column', 'column_runner', 'column_cart', 'column_drum', 'column_hunter', 'column_pole', 'column_polerider', 'column_bike', 'truck_scrapper', 'truck_hauler', 'truck_drayman', 'truck_continental', 'truck_hauler_2076', 'truck_continental_2076', 'truck_drayman_2076', 'truck_scrapper_2076', 'trailer_container', 'trailer_podtrain', 'trailer_cryo'],
};

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Every leaf must be a finite number, a boolean, a string or null. That is not a style rule: the
// row is baked into a module as a JSON literal, so a value JSON cannot carry is a value that
// silently becomes something else — NaN and undefined both land as `null` in the mesh builder,
// where they read as "this field was not set" rather than as an error.
function leafErrors(v, path, out) {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) out.push(path + ' is not a finite number');
    return;
  }
  if (Array.isArray(v)) { v.forEach((x, i) => leafErrors(x, path + '[' + i + ']', out)); return; }
  if (isPlain(v)) { for (const k of Object.keys(v)) leafErrors(v[k], path + '.' + k, out); return; }
  out.push(path + ' is a ' + typeof v + ', which cannot be baked');
}

export function validateVehicleRow(doc, file = '<doc>') {
  const errors = [], warnings = [];
  const at = (m) => file + ': ' + m;
  if (!isPlain(doc)) return { errors: [at('not an object')], warnings };

  for (const k of Object.keys(doc)) {
    if (!['id', 'kind', 'params'].includes(k)) errors.push(at('unknown key ' + JSON.stringify(k)));
  }
  if (!VEHICLE_KINDS.includes(doc.kind)) {
    errors.push(at('kind must be one of ' + VEHICLE_KINDS.join(', ')));
    return { errors, warnings };
  }
  if (!VEHICLE_IDS[doc.kind].includes(doc.id)) {
    errors.push(at('no ' + doc.kind + ' row is called ' + JSON.stringify(doc.id)
      + ' — the renderer reads ' + VEHICLE_IDS[doc.kind].join(', ')));
  }
  if (!isPlain(doc.params)) { errors.push(at('params must be an object')); return { errors, warnings }; }
  if (!Object.keys(doc.params).length) errors.push(at('params is empty'));
  // The leaf pass runs even when the id was rejected, so one bad edit does not hide the next.
  const leaves = [];
  leafErrors(doc.params, 'params', leaves);
  errors.push(...leaves.map(at));
  // A mesh is geometry, so it gets the shape check and an actual compile on top of the leaf pass:
  // a file of perfectly finite numbers can still describe a part with a field missing.
  if (doc.kind === 'mesh' && !leaves.length) {
    const m = validateMesh(doc.params, file);
    errors.push(...m.errors); warnings.push(...m.warnings);
  }
  return { errors, warnings };
}

// The filename a row is authored in. One rule, because the bake, the server's write path and the
// orphan check each need it and a second spelling of it is a file nothing reads.
export const vehicleFileName = (kind, id) => kind + '_' + id + '.json';
