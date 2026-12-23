// The ground palette: what each biome's bare ground reads as from the air. Moved out of
// client/game/js/panels/windshield.js so the world map and the wildlands colouring use the same
// numbers as the flight floor; the comments below are the renderer's own.
export const BIOME_GROUND = {
  badlands: [150, 112, 72], water: [34, 62, 88], docks: [54, 90, 54],
  ruins: [78, 98, 56], oldcoldwater: [56, 94, 52], industrial: [52, 86, 48],
  infra: [54, 92, 50], freight: [54, 90, 50], marquee: [58, 96, 54],
  citycore: [56, 96, 52], parkland: [58, 92, 54], park: [52, 112, 50], uptown: [60, 104, 56], civic: [58, 98, 54],
  // Closed-canopy woodland: darker and bluer than parkland turf, so a forest reads as shade
  // from the air even before the tree stand on top of it resolves out of the fog.
  forest: [34, 66, 38],
  airport: [60, 64, 60],
  // Arid wildlands beyond the Curtain: dry olive scrub, rust-red mesa, burnt ash flats.
  scrub: [126, 120, 78], redrock: [150, 82, 54], ash: [84, 80, 74],
  // Badlands accents: pale cracked lakebed, near-white salt crust, dark canyon rim. Alkali is
  // deliberately the brightest ground in the game — from the air it should look like a hole
  // in the rust, which is exactly what a dry salt pan looks like.
  // cliff/plateau are ONE landform lit two ways: the caprock top takes the sun, the face
  // beneath it does not. Both sit deliberately in the redrock family ([150,82,54]) — the
  // massif rises out of the country around it, so a hue unrelated to that country would
  // read as a fence somebody built rather than as ground.
  // ⚠ AND THE CAPROCK HAD BEEN DARKER THAN THE PLAIN IT STANDS ON, which is the opposite of
  // both sentences above. A mesa top and the flat beside it are the same rock under the same sun
  // — what is dark on a butte is its FACE — and plateau sat at a luminance of 55 against
  // redrock’s 99, so a cliff tile’s cap resolved to 73: every massif in the world read as a dark
  // stain on a bright plain rather than as ground standing up out of it, top, face and apron all
  // at once. The cap is now a shade PALER than the plain, as a hard caprock bed is, and the drop
  // to the face tone below is what carries the landform.
  hardpan: [184, 171, 144], alkali: [217, 213, 200], cliff: [92, 50, 36], plateau: [164, 97, 65],
  // The volcanic set. basalt is the darkest ground in the game on purpose — fresh lava rock eats
  // light, and a volcanic flat that reads as merely "grey" is just ash again. sinter is the pale
  // mineral apron a vent lays down; hotspring is deliberately NOT the bay's blue (it is milky with
  // dissolved mineral, and the difference is the point).
  basalt: [51, 50, 58], deadwood: [74, 64, 52], sinter: [201, 184, 120], hotspring: [63, 139, 132],
  // Painted paved surfaces (flags.terrain): dark tarmac, pale concrete slab, weathered
  // dock planking. Deliberately NOT in GRASS_BIOMES, so they take the concrete-checker
  // material and read as pavement instead of turf.
  asphalt: [58, 60, 66], concrete: [108, 112, 116], pier: [96, 78, 54],
  // Reed and sedge standing in black water: olive, darker than parkland and never the bay's blue.
  marsh: [77, 90, 48],
  // The wildlands (client/shared/wildlands.js). scarlet is the Scarletwastes' own red, deeper than
  // the rust mesa it spreads into; lava is Mount Cinder's crater and live flows, the one ground in
  // the game brighter in red than anything a sign paints.
  scarlet: [168, 70, 48], lava: [214, 92, 34],
  // The grounds the carved relief adds (client/shared/wildlands.js wildGroundAt), which the halo
  // blend never had. prairie is dry grass, gold before green: it is the wet end of a desert, not a
  // lawn, and it must not read as the city's parkland. wash is the pale sand and gravel of a dry
  // channel, a shade under hardpan. scree is broken rock at a cliff's foot, greyer than the face.
  prairie: [138, 132, 80], wash: [172, 154, 120], scree: [124, 96, 80],
  // Packed dirt (flags.terrain 'dirt'): worked earth, a works yard or a camp's hard standing. Browner
  // and darker than the badlands and a little sooty, so a yard between buildings reads as trodden
  // ground and not as desert that walked into town.
  dirt: [90, 77, 64],
};

// How each ground meets the one beside it (the floor's height blend, RENDER_TUNE.glGroundBlend in
// windshield.js). [rise, soft]: rise is how far it climbs over its neighbour, -0.3 to 0.3, so turf
// closes over dirt and blown sand lies in the low places; soft is how gradual its edge is, 0 to 1,
// about half a tile of fade at 1. Loose fines fade, turf and broken rock stop. Row 0 is the unplaced
// wildlands, and a biome with no row takes it. Water and paving aren't here: they keep their own edges.
// The third entry is the ground's texture up close, one of GROUND_LAYERS (RENDER_TUNE.glGroundTex; painted by
// client/game/js/panels/gl/core/detail/families.js, in this order).
// ⚠ At most 21 rows: the shader turns a row's number into the direction it breaks up in, and rows
// 21 apart would break up alike.
export const GROUND_LAYERS = ['turf', 'soil', 'sand', 'clay', 'rock', 'cinder'];
export const GROUND_BLEND = {
  wild: [0, 0.20, 'soil'],
  park: [0.16, 0.08, 'turf'], parkland: [0.12, 0.10, 'turf'], forest: [0.18, 0.12, 'turf'], marsh: [0.06, 0.12, 'turf'], prairie: [0.10, 0.16, 'turf'],
  scrub: [0.05, 0.20, 'soil'], badlands: [-0.05, 0.24, 'soil'], redrock: [0, 0.16, 'soil'], scarlet: [0, 0.16, 'soil'],
  hardpan: [-0.08, 0.20, 'clay'], alkali: [-0.10, 0.28, 'clay'], wash: [-0.12, 0.30, 'sand'], dirt: [-0.06, 0.14, 'soil'],
  ash: [0.03, 0.30, 'cinder'], sinter: [-0.04, 0.24, 'clay'], deadwood: [0.05, 0.16, 'soil'],
  basalt: [0.12, 0.06, 'rock'], lava: [0.02, 0.06, 'rock'], cliff: [0.12, 0.08, 'rock'], plateau: [0.08, 0.12, 'rock'],
};
const BLEND_KEYS = Object.keys(GROUND_BLEND), BLEND_ROWS = Object.values(GROUND_BLEND);
const BLEND_ROW = new Map(BLEND_KEYS.map((k, i) => [k, i]));
export const groundBlendRow = (biome) => BLEND_ROW.get(biome) ?? 0;
// A row as the floor reads it, in bytes: its number, its rise (128 is level), its softness, and 128 plus its texture's
// place in GROUND_LAYERS. That last is under 128 only where a tile isn't natural ground at all.
export const GROUND_BLEND_BYTES = BLEND_ROWS.map(([rise, soft, tex], i) => [i, Math.round(128 + rise * 127), Math.round(soft * 255), 128 + GROUND_LAYERS.indexOf(tex)]);
