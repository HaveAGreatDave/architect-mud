// WHAT A VEHICLE'S EXTERIOR IS MADE OF: one number per face, read by the GPU's solids layer
// (gl/solids.js) and the 2-D renderer's reflectEnv (windshield.js). Positive is a metal, a tinted
// mirror of the world; negative is a clear coat, untinted and strongest at grazing; 0 is flat.
//
// The engine owns the vocabulary and the rules; the meshes own which part is which. A paint slot in
// a mesh file says what it's made of with `mat`, and a mesh says what its paintwork is with
// `finish` (content/vehicle_models/mesh_*.json, compiled by compileMesh in vehicle-mesh.js).
//
// ⚠ THIS USED TO BE A TABLE OF THE DRAKE'S SLOT NAMES, matched by name on every mesh. `belly` and
// `seam` are slots on the Mule, the Leviathan, the Reaper and the Shrike too, so their bellies came
// out as 0.4 metal mirrors, and the Reaper's guns took the Drake's chrome. Her numbers now live in
// her own file, and a name means nothing here.

// The words a mesh may use for `mat` or `finish`. A number is taken as the value itself.
export const VEHICLE_MATS = {
  chrome: 0.95,      // polished brightwork
  polished: 0.75,    // polished alloy: a spinner, a hub
  blued: 0.6,        // gun steel
  bare: 0.55,        // unpainted aluminium skin
  steel: 0.4,        // dull hardware, fan blades, a grille
  exhaust: 0.3,      // heat-dulled pipe
  metallic: -0.3,    // the coats a livery can choose, at the values the booth's finishes give
  flake: -0.32,      // ⚠ every coat is a distinct number: the own ship's GPU record is cached on it
  chameleon: -0.28,
  candy: -0.26,
  gloss: -0.22,
  pearl: -0.2,
  satin: -0.1,
  matte: 0,          // flat paint, anti-glare panels, fabric
  rubber: -0.08,     // tyres, de-icing boots: a faint sheen and no more
  glass: -0.55,
};
// A livery's finish → its clear coat. Satin, matte, weathered and primer have none.
export const CLEARCOAT = { gloss: 0.22, metallic: 0.3, flake: 0.32, chameleon: 0.28, candy: 0.26, pearl: 0.24 };
// What sits under a coat, for the GPU (gl/solids.js, `paintFinish`). 0 is plain lacquer. It rides on
// a solid record as `fin`, beside the coat's strength, and the shader decodes it from the metal value.
//   1 metallic   fine aluminium flake: a fine sparkle, and a lighter face where it looks at you
//   2 flake      big glitter flake, each one its own little mirror: a bass boat in the sun
//   3 pearl      mica: a soft second colour toward the edge, a milky glow face on
//   4 candy      tinted lacquer over silver: deep at the edge, glowing where the light hits it
//   5 chameleon  colour-shift: the hue turns with the angle you see it from
export const FINISH_CODE = { metallic: 1, flake: 2, pearl: 3, candy: 4, chameleon: 5 };
// One face's finish code: only a lacquered face (metalKOf < 0) that the owner's paint covers. A fixed
// slot (the carbon, a tyre) keeps plain lacquer whatever the booth chose. Factory paint wears the
// livery's finish too, so a set can name its finish and get it.
export function finishCodeOf(face, pal, mk) {
  if (!(mk < 0) || !pal) return 0;
  const code = FINISH_CODE[pal.finish] || 0;
  if (!code || face.role === 'glass' || face.role === 'window') return 0;
  const slot = face.paint && typeof face.paint === 'object' ? face.paint : null;
  if (slot) return slot.livery === 'fixed' && !(pal.parts && pal.parts[slot.name]) ? 0 : code;
  return PAINT_ROLE.has(face.role) ? code : 0;
}
// What a face with no slot is made of, by what it does.
export const METAL_ROLE = { gear: 0.45, strut: 0.4, gun: 0.6, ramp: 0.28, glass: -0.55, window: -0.55 };
// The roles a livery paints, so the roles a mesh's `finish` covers.
export const PAINT_ROLE = new Set(['body', 'wing', 'aileron', 'flap', 'stab', 'elevator', 'fin', 'rudder', 'nacelle', 'deck', 'accent', 'trim']);

// A `mat` or `finish` value → its number, or undefined if it isn't one.
export function matK(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= -1 && v <= 1 ? v : undefined;
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(VEHICLE_MATS, v) ? VEHICLE_MATS[v] : undefined;
}

// The material of one exterior face under one palette (aircraft3d.js liveryPalette).
//
// ⚠ THE OWNER'S PAINT DECIDES ITS OWN FINISH. A fixed slot (a gun, an exhaust, a tyre) keeps what
// the mesh says it is whatever the booth did. A slot the owner can paint keeps the factory finish
// only while the factory paint is on it; repainted, it takes the finish they chose. A metal slot
// that is also paint (the Drake's candy shell) stays metal either way: that is her finish.
export function metalKOf(face, pal) {
  // Truck brightwork. With the chrome switched off it is blacked out, which is paint, not glass:
  // the brightwork is role `window` for the old specular pass, so the role read it as a pane.
  if (face.pk === 'bright') return pal.chrome !== 0 ? VEHICLE_MATS.chrome : VEHICLE_MATS.satin;
  const coat = CLEARCOAT[pal.finish] || 0;
  // A face that says what it's made of (buildBoat's `mk`, a tyre). A boat's gelcoat is paint, so a
  // livery coat replaces it; a fixed fitting or a tyre is not, so nothing does.
  if (face.mk !== undefined) return face.mk < 0 && !face.fixed && coat && PAINT_ROLE.has(face.role) ? -coat : face.mk;
  const slot = face.paint && typeof face.paint === 'object' ? face.paint : null;
  const owned = (s) => !pal.factory && (!s || s.livery !== 'fixed' || !!(pal.parts && pal.parts[s.name]));
  // A metal slot stays metal under an owner's paint, unless it's `plated`: then the metal is the factory's finish, and
  // the booth's goes over it.
  if (slot && slot.mat !== undefined) return (slot.mat <= 0 || slot.plated) && owned(slot) ? -coat : slot.mat;
  // ⚠ A NAMED PAINT SLOT BEATS THE ROLE. `role` says what a face DOES (it retracts with the gear),
  // the slot says what it is MADE of. The Drake's gear doors are role `gear` painted `belly` cream,
  // and as a 0.45 mirror each flat door turned into a bright pale square beside the minigun.
  const m = slot && face.role !== 'glass' && face.role !== 'window' ? 0 : METAL_ROLE[face.role];
  if (m) return m;
  // A mesh that declares its finish (`coat`, stamped by compileMesh from `finish`).
  if (face.coat !== undefined) {
    if (!slot && !PAINT_ROLE.has(face.role)) return 0;
    return owned(slot) ? -coat : face.coat;
  }
  // Everything else: the livery's coat on the painted parts, as it always was.
  if ((face.role === 'body' || face.role === 'accent' || face.role === 'trim' || face.paint) && coat) return -coat;
  return 0;
}

// The surface of a face whose slot names none, from what it's made of (`mk`, metalKOf's number): a MESH_TEX name in
// vehicle-mesh.js, or null for a face with no grain of its own. Every vehicle gets its relief through this
// (faceTexRec in windshield.js), and a slot that says `tex` always wins.
//   glass         none: grain on a pane reads as dirt
//   a mirror      the pressed panel's slow wave under paint, never brush marks: chrome is polished smooth
//   dull metal    exhaust and duct are cast; bare skin, steel and gun metal are brushed
//   rubber        its own number (-0.08), so a tyre with no slot is told from paint
export function skinTexOf(face, mk) {
  if (face.role === 'glass' || face.role === 'window' && face.pk !== 'bright') return null;
  if (mk <= VEHICLE_MATS.glass) return null;
  if (mk >= 0.7) return 'paint';
  if (mk > 0) return mk <= VEHICLE_MATS.exhaust ? 'cast' : 'brushed';
  return mk === VEHICLE_MATS.rubber ? 'rubber' : 'paint';
}
