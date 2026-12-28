// WHAT GLASS IS TOLD TO PAINT OUT OF A ROOM'S WINDOW, the one copy. The worker (glass/outlook-worker.js) and the
// main-thread fallback (glass/outlook.js) both build their frame here, so the two can't drift. No imports
// from the renderer: this runs before it has loaded, on either thread.

import { m2t } from '../../../shared/world-scale.js';

// how far along the front wall's bearing the eye sits from the tile's middle, in tiles
const EYE_OUT = 0.42;
// what's drawn in full and how far: from a flat almost all of the city is far off, and through a pane it's small
// farMax: the city past 16 tiles is the skyline backdrop. Through a pane the far towers are a few pixels, and the
// 34-tile sweep was a quarter of a live paint (glass/outlook.js)
// ⚠ perfDS 0 STANDS GLASS'S GOVERNOR DOWN (and the floor's load downscale). Both judge load by the time between
// paints, and a still head is painted every other frame on purpose (glass/outlook.js livePaint): 33 ms read as a
// machine at half rate, and within two seconds the governor had cut every detail ring to 40%, so the city out of
// the window looked a step softer than the room. The view keeps its own cost in hand (half rate, then the faces).
// ⚠ glassLite 1: THE VIEW OUT IS ALWAYS GLASS LITE, whatever the player set for the street. On Full each building ran
// its arm every paint, and off a Solenne balcony that was a 34 ms paint and 5 fps in the room. The bake is the same
// buildings; nothing out of a window is near enough to tell the arm from it.
// massFar: past farMax the city is its mass alone, to 30 tiles (windshield.js RENDER_TUNE.massFar), not a backdrop.
const TUNE = { farMax: 16, massFar: 30, lodNear: 8, lodFar: 14, decoFar: 8, glowFar: 11, shadowFar: 6, signFar: 6, perfDS: 0, glassLite: 1 };
// ⚠ A BALCONY ROOM HAS A FIXED, CHEAPER LOD. Out on the deck there's no pane strip to cull to (room-stage.js lookOut),
// so the whole width of the city is built every paint, with the room's own tower kept as well, and that's where a live
// view got dear enough to give up and drop to the six faces for the rest of the session. The rings are closer in: past
// lodNear a building's arm runs only its CHEAP lights and signs (windshield.js glTier). Keyed on the room, not on
// standing on the deck, so nothing pops as you step through the door. Fixed, like TUNE: the governor stays down.
// farMax 30: a balcony high up sees far past 16 tiles, and there the streets and buildings stopped dead at the
// skyline backdrop. The map window is FLIGHT_RADIUS (36), so 30 stays inside it.
// ⚠ farMax 16 AND massFar 30 SINCE 2026-12-18. Every building out to 30 ran its arm for each of the outlook's ~20 paints
// a second, and its worker held a third copy of the city's signs: about 2,800 canvases and 460 to 690 MB of heap in
// Residence 24 (scripts/perf/mem-probe.mjs). Past 16 tiles a building is its mass now, kept to 30 by the far ring, as
// it is from every room: the view out of the glass was never from the deck in one-world (the pano is drawn only under
// a roof, freelook-view.js owRoofed), so the far signs it bought were seen through a window.
// ⚠ HIGH UP (HIGH_M), NO STREET SHADOW MAPS AND NO STREET LIFE. The prop and lamp shadow maps follow the eye, and 30 m
// up there's nothing near it to shadow, but their casters were rebuilt every paint: off a Solenne balcony that was 30
// ms a paint against 21 without them (perf:move --room 38). People and birds that far down are a pixel or two.
const HIGH_M = 30;
const BALCONY_TUNE = { ...TUNE, farMax: 16, massFar: 30, lodNear: 4, lodFar: 9, decoFar: 4, glowFar: 8, shadowFar: 3, signFar: 4 };
const HIGH = { glPropShadow: 0, glLampShadow: 0, liteLife: 0 };
const TUNE_HIGH = { ...TUNE, ...HIGH }, BALCONY_HIGH = { ...BALCONY_TUNE, ...HIGH };

// How high the eye is, in the renderer's units: the same fraction of the building's height as the
// flat's storey is of its storeys. A building that doesn't say how many it has is taken to stop two
// above the flat, which is what a tower with a crown on it comes to.
// ⚠ THE GROUND FLOOR IS STREET LEVEL, a standing eye (1.6 m) off the pavement, whatever the building's height: as a
// fraction of a tall tower it put a lobby's window a storey up.
export function eyeZ(top, storey, storeys) {
  if (!(storey > 1)) return Math.max(0.03, Math.min(top > 0 ? top * 0.97 : Infinity, m2t(1.6)));
  const n = Math.max(Number(storeys) || 0, storey + 2);
  return Math.max(0.06, top * Math.min(0.97, (storey - 0.5) / n));
}

// The map with the flat's own building taken off its tile, ground only. `self` isn't enough: a cell with a
// `bt` is drawn on its own tile so an aircraft can land on the roof, so left alone the tower stands round
// the eye and shows through the panes as a ghost that slides as you walk.
// ⚠ PAVED, NOT THE DISTRICT'S BARE GROUND. A city biome with no building on it is drawn as turf (windshield.js
// GRASS_BIOMES), and open turf grows trees, so out of a lobby you looked across a lawn, and now and then a tree,
// where your own building stands. Under and round a building is a slab: `concrete`, which is paved and grows nothing.
// ⚠ AND EVERY OTHER TILE OF IT. A building on several tiles (docs/proposals/multi-tile-buildings.md) draws a quarter
// on each, and each quarter's cell says whose it is (`po`, its facade's [x, y]). Left in, the Solenne's other three
// quarters stood round the eye and you looked out of the lobby into the tower's own walls.
function withoutOwnTower(map, gx, gy) {
  const R = (map.length - 1) / 2, c = map[R]?.[R];
  if (!c) return map;
  const ground = c.kind === 'land' && c.biome !== 'water' ? 'concrete' : c.biome;
  const own = (cell, x, y) => (x === R && y === R) || (Array.isArray(cell?.po) && cell.po[0] === gx && cell.po[1] === gy);
  return map.map((row, y) => row.map((cell, x) => (own(cell, x, y) ? { kind: 'land', biome: ground, flr: c.flr, self: 1 } : cell)));
}

// Where the eye starts, from `room_outlook` and the renderer's modelTopZAt, and the map GLASS is given.
// The eye's height is read off the building first, since the map it's painted from no longer has one.
// ⚠ A ROOM WITH A BALCONY KEEPS ITS BUILDING (`msg.cut`, room-stage.js balconyCut): out on the deck you see the
// facade either side of you and the storeys over and under, so the tower stays on its tile and GLASS 2 leaves out
// only the room's own spot in it (roomCut, gl/context.js uCutA). GLASS 1 knows no cut, so it still loses the tower.
export function eyeBase(msg, modelTopZAt) {
  const R = (msg.map.length - 1) / 2, cell = msg.map[R]?.[R] || null, rad = (msg.bearing || 0) * Math.PI / 180;
  const top = cell ? modelTopZAt(msg.gx, msg.gy, cell, msg.gx, msg.gy) || 0 : 0;
  const placed = msg.frame ? onTile(inBuilding(msg.frame, rad, top), rad, Number(msg.cut?.d) || 0) : null;
  const map = withoutOwnTower(msg.map, msg.gx, msg.gy), keep = msg.cut ? msg.map : null;
  if (placed) return { ...placed, rad, map, keep, reach: keep && cell ? reachOf(msg, cell, placed.z - m2t(1.6), modelTopZAt) : 0.5 };
  const z = eyeZ(top, msg.storey || 1, msg.storeys);
  const out = keep && cell ? facadeOut(msg, cell, rad, z - m2t(1.6), modelTopZAt) : EYE_OUT;
  return { x: Math.sin(rad) * out, y: -Math.cos(rad) * out, z, rad, map, keep, reach: keep && cell ? reachOf(msg, cell, z - m2t(1.6), modelTopZAt) : 0.5 };
}

// ⚠ THE CUT REACHES AS FAR AS THE BUILDING DOES AT THIS FLOOR, NOT JUST ITS TILE. The Solenne's crown is wider than
// its tile, so a cut held to the tile left the overhang standing round the balcony, and out on the deck you looked at
// the inside of the crown's glass and the underside of its floors. Walked out from the tile's middle on 16 bearings,
// the furthest the model still stands over the floor, as a half-width in tiles (0.5 at least, 1.5 at most).
function reachOf(msg, cell, floorZ, modelTopZAt) {
  let r = 0.5;
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8, s = Math.sin(a), c = Math.cos(a);
    for (let t = 0.5; t <= 1.5; t += 0.02) {
      if ((modelTopZAt(msg.gx, msg.gy, cell, msg.gx + s * t, msg.gy + c * t) || 0) > floorZ) r = Math.max(r, Math.max(Math.abs(s * t), Math.abs(c * t)) + 0.02);
    }
  }
  return Math.min(1.5, r);
}

// ⚠ A BALCONY HANGS OFF THE MODEL'S OWN FACE. With the building kept in view, a front wall at EYE_OUT stood inside
// most models, so past the cut you looked down into the inside of the tower's walls. So the front wall goes where
// the model's face is at this floor: out along the bearing from the tile's middle, the last point where the model
// still stands a storey over the floor (modelTopZAt, the same per-point roof the sim collides with). EYE_OUT when the
// model doesn't stand there at all.
function facadeOut(msg, cell, rad, floorZ, modelTopZAt) {
  const s = Math.sin(rad), c = -Math.cos(rad), need = floorZ + m2t(2.4);
  let out = null;
  for (let t = 0; t <= 0.5; t += 0.01) if ((modelTopZAt(msg.gx, msg.gy, cell, msg.gx + s * t, msg.gy + c * t) || 0) >= need) out = t;
  return out == null ? EYE_OUT : Math.min(EYE_OUT + 0.05, out + 0.005);
}

// ⚠ A BALCONY SHOWS THE BUILDING'S OUTSIDE, NOT THE ROOM'S INSIDE. Out on the deck the wall round the door and the
// storeys round the flat are the building's face, so they take the paint GLASS gives that face on the room's side at
// the eye's height (windshield.js modelFaceAt): the Embassy is rose from its balconies as it is from the street.
// `base` is eyeBase's; null for a room with no balcony, or a building with no model to ask.
export function facadePaint(msg, base, modelFaceAt) {
  if (!msg?.cut || !base || !Array.isArray(msg.map)) return null;
  const R = (msg.map.length - 1) / 2, cell = msg.map[R]?.[R], rad = (msg.bearing || 0) * Math.PI / 180;
  if (!cell) return null;
  const f = modelFaceAt(msg.gx, msg.gy, cell, Math.sin(rad), -Math.cos(rad), base.z);
  return f ? { rgb: f.rgb, material: f.material, ...(f.pane ? { pane: f.pane } : {}) } : null;
}

// The box a balcony room takes out of its own building, in the window's tiles (the window is centred on the
// building's tile, so the tile's middle is 0, 0): the room's width and the deck's, from a little behind its back
// wall forward to the tile's edge, and from just under its floor to just over its ceiling. `msg.cut` is
// { w, d, h, deck, wrap, sides } in metres; `fit` squeezes a room that isn't placed in its building as viewOf's walk is.
// Null when there's no cut, or when GLASS 1 is painting (`gl` false: it has no cut, so it gets the map without the tower).
const CUT_SIDE = 0.4, CUT_BACK = 0.5, CUT_SLAB = 0.15;
function roomCut(msg, base, cam, fit, gl) {
  const c = msg.cut;
  if (!c || !base.keep || !gl) return null;
  const w = Number(c.w) || 4, d = Number(c.d) || 4, h = Number(c.h) || 2.7, deck = Number(c.deck) || 0;
  let half = m2t(w / 2) * fit(w) + m2t(CUT_SIDE), back = m2t(d) * fit(d) + m2t(CUT_BACK);
  // a deck round the sides (and the back, for 'all') takes its own depth out past each wall
  if (c.wrap) half += m2t(deck + CUT_SIDE);
  if (c.wrap === 'all') back += m2t(deck + CUT_SIDE);
  // glass in a side wall looks across the floor inside the model, so the cut takes the tile's whole width there
  if (c.sides) half = 1;
  // ⚠ A DECK ROUND THE SIDES TAKES THE WHOLE BUILDING. The Solenne's 38-B stands inside its crown's glass, which is
  // wider than its tiles. A band cut one storey high (the room's own floor to ceiling) left the crown's glass over and
  // under it, so out on the deck the city was a slice between two strips of the tower seen from inside. With no cut
  // the view gets the map without the tower (every quarter of it, withoutOwnTower), as an inside room does.
  if (c.wrap || c.sides) return null;
  // ⚠ THE CUT IS AT THE EYE'S FLOOR, NOT THE PLAN'S. The eye is held under the model's roof (viewOf), and the Solenne's
  // rooms stand higher in the plan than its model does, so a cut at base.floor sat over the eye and took nothing from
  // round it: out on 38-B's deck you stood inside the crown.
  const floor = cam.z - m2t(1.6);
  return { x: base.x, y: base.y, rad: base.rad, half, back, z0: floor - m2t(CUT_SLAB), z1: floor + m2t(h + CUT_SLAB), tx: 0, ty: 0, reach: base.reach || 0.5 };
}

// ⚠ A ROOM ON A BUILDING'S WALK STANDS WHERE THE BUILDING PUTS IT (docs/proposals/building-stage.md). The plan has
// every room in one frame, so the street front of the entry room is put on the tile's street edge and each room
// sits where the plan says from there, at its true height. The walk then moves the eye by true metres, so the
// city moves past the glass as you cross a room, and two rooms' windows look out from where they really are.
// `frame` is the roomstage plugin's: `entry`, the entry room's front wall middle as [x, z] in this room's frame
// (the Stage's host frame, this room at the origin facing 0), `front` that room's facing on the compass, `side` the
// tile edge its door is on, `floor` this room's floor in metres above the street, and `door` where the street door is
// in the entry room, [u, v] (building-graph.js streetDoorAt).
const EDGE = 0.47;   // how far from the tile's middle the street front stands, in tiles (inside, or it's the pavement)
// The entry room's front wall middle, in tiles from the tile's middle: the street DOOR on the street edge, and the room
// round it. ⚠ NOT THE FRONT WALL ON THE EDGE: that's the same place only for a door in the middle of the front wall,
// and the Embassy's, in its lobby's left wall, had the building stood seven metres out in the street.
// `along` (`street_door.along` on the entry room) moves the door along the street edge, in tiles, the same way as the
// model's own local +x (facePt: right of the door seen from the street): a building on several tiles whose way in is
// on the block's centre line, not its facade tile's. (The Solenne's was half a tile west at 2 by 2; back on one tile
// it's 0, and left at -0.5 it stood the lobby back off the street behind a strip of lawn.)
function anchorOf(fr) {
  const side = fr.side * Math.PI / 180, d = Array.isArray(fr.door) ? fr.door : [0, 0], al = Number(fr.along) || 0;
  const f = (Number(fr.front) || 0) * Math.PI / 180, s = Math.sin(f), c = Math.cos(f);
  return [Math.sin(side) * EDGE - Math.cos(side) * al - (c * m2t(d[0]) - s * m2t(d[1])), -Math.cos(side) * EDGE - Math.sin(side) * al - (s * m2t(d[0]) + c * m2t(d[1]))];
}
function inBuilding(fr, rad, top) {
  if (!Array.isArray(fr.entry) || !Number.isFinite(fr.side)) return null;
  // the entry room's front middle in this room's own metres: the host frame has x = -u, z = -v
  const u0 = -fr.entry[0], v0 = -fr.entry[1], s = Math.sin(rad), c = Math.cos(rad);
  // this room's origin (its front wall middle) from the anchor, in tiles: GLASS has +x east and +y south
  const ox = -(c * m2t(u0) - s * m2t(v0)), oy = -(s * m2t(u0) + c * m2t(v0));
  const [ax, ay] = anchorOf(fr);
  const z = Math.min(top > 0 ? top * 0.97 : Infinity, m2t((Number(fr.floor) || 0) + 1.6));
  return { x: ax + ox, y: ay + oy, z: Math.max(0.03, z), placed: true, floor: Number(fr.floor) || 0, top };
}

// ⚠ A PLACED ROOM'S MIDDLE STAYS ON ITS TILE. The plan lays a tower's rooms out side by side, not stacked, so
// the Solenne's penthouse stood 38.8 m behind its street door, two tiles back. The eye is clamped to the tile
// (viewOf), so it stood at the back edge outside the spire, and the balcony cut (roomCut, off base.x/y) landed
// two tiles off: out of the glass the tower stood beside you, whole, a twin. A room whose middle is off the tile
// is moved, eye and cut together, so its middle is the tile's.
function onTile(p, rad, d) {
  if (!p) return p;
  const mx = p.x - Math.sin(rad) * m2t(d / 2), my = p.y + Math.cos(rad) * m2t(d / 2);
  if (Math.abs(mx) <= EDGE && Math.abs(my) <= EDGE) return p;
  return { ...p, x: p.x - mx, y: p.y - my };
}

// The multiplier on GLASS's lens that gives the seat's vertical field of view, and the room's lens to match.
// `fxK` is GLASS's lateral focal over half the width, `vfK` its vertical focal over the width.
export function lensOf(fxK, vfK, W, H, fov) {
  const fy = vfK * W / (H / 2), k = 1 / (Math.tan((fov ?? 72) * Math.PI / 360) * fy);
  return { k, lens: [fxK * k, fy * k] };
}

// ⚠ THE HOUR GOES IN STEPS, AS EVERY OTHER SEAT GETS IT FROM THE SERVER. The floor's LUT and other caches key on
// what the hour lights, and a clock that moves every frame rebuilt them every paint (33 ms for the LUT alone).
// ⚠ THE EYE NEVER LEAVES ITS OWN TILE. Only that tile's building is hidden (`self`), and a tile is 17.9 m, so an
// eye moved by the true metres walks out of the back of a big flat and into the building next door. The walk
// is scaled to fit the tile, which keeps a pane's view shifting as you pass and nothing else.
export function viewOf(msg, base, { hour, wx, look, fed, k, gl = true }) {
  const [rw, rd] = look?.room || [1, 1], fit = (m) => (base.placed ? 1 : Math.min(1, 2 * EYE_OUT / m2t(m)));
  // ⚠ THE EYE STANDS WHERE YOU STAND. Pinned to the middle of the room, a ground floor kept the street a room's
  // depth off however close you walked to the glass, a gap where the pavement should be. So `look.at` moves it, in
  // true metres where the building places the room, and the paint follows each step (glass/outlook.js repaints a still
  // head every time the worker's free). With no `at` it's the room's middle, as before.
  const at = look?.at, v = (Number.isFinite(at?.[1]) ? Math.max(0, Math.min(rd, at[1])) : rd / 2) * fit(rd);
  const u = (Number.isFinite(at?.[0]) ? Math.max(-rw / 2, Math.min(rw / 2, at[0])) : 0) * fit(rw);
  const s = Math.sin(base.rad), c = Math.cos(base.rad), sky = msg.sky || {};
  // placed in its building: true metres, the eye's own height, and never off its own tile (only that one's
  // building is taken away, so an eye past its edge would stand inside the next one)
  const keep = (t) => Math.max(-EDGE - 0.02, Math.min(EDGE + 0.02, t));
  const cam = base.placed
    ? { x: keep(base.x - s * m2t(v) + c * m2t(u)), y: keep(base.y + c * m2t(v) + s * m2t(u)), z: Math.min(base.top > 0 ? base.top * 0.97 : Infinity, Math.max(0.03, m2t(base.floor + 1.6))) }
    : { x: base.x - s * m2t(v) + c * m2t(u), y: base.y + c * m2t(v) + s * m2t(u), z: base.z };
  // ⚠ THE BUILDING IS KEPT ONLY OUT ON THE DECK (`look.deck`, room-stage.js lookOut). From inside, the cut room's
  // own glass looked straight into the tower's facade grid, wall to wall, and hid the city.
  const roomCutNow = look?.deck ? roomCut(msg, base, cam, fit, gl) : null;
  return {
    // a balcony room's spot in its own building: the tower kept, less the room (gl/context.js uCutA)
    roomCut: roomCutNow,
    external: true, hideOwnShip: true, bare: true, noWxBadge: true, still: true, phase: 'cruise', worldBlend: 1, resFloor: 1, ...(look?.res ? { resCap: look.res } : {}),
    heading: 0, height: 0, speed: 0, hour: Math.floor(hour * 20) / 20, moon: wx?.moon ?? sky.moon, weather: wx?.weather || sky.weather, wxField: sky.field, wxGround: sky.ground, event: sky.event || null,
    map: roomCutNow ? base.keep : base.map, skyline: msg.skyline, mapCenter: { x: msg.gx, y: msg.gy }, mapOffset: { x: 0, y: 0 },
    acX: msg.gx, acY: msg.gy, airport: 'default', tune: (base.floor || 0) > HIGH_M ? (msg.cut || look?.open ? BALCONY_HIGH : TUNE_HIGH) : msg.cut || look?.open ? BALCONY_TUNE : TUNE, actors: fed?.actors || [], contacts: fed?.contacts || null, roads: msg.roads, regions: msg.regions,
    // the front wall is at v 0, and the room runs back from it; u is along it, to the right
    freeCam: { x: cam.x, y: cam.y, z: cam.z, yaw: look?.yaw ?? 0, pitch: look?.pitch ?? 0, roll: 0, fov: k },
    // the strip of the canvas the panes show (room-stage.js lookOut, live only): nothing off it is built
    cullX: look?.cull || null,
    // the block round the eye kept at a still pose (windshield.js ARM_NEAR_STILL): the eye is in the next building
    nearStill: true,
  };
}

// ⚠ A ROOM IN GLASS'S WORLD (gl/interiors.js, docs/proposals/one-world-interiors.md). The column-major 4x4 that takes a
// point in the room renderer's frame (L from roomLayout: metres, y up, the front wall's middle at L.at) to GLASS's
// tiles about the building's tile centre (+x east, +y south, z up). `origin` is where the room's front wall middle
// stands on the tile, in tiles ([x, y], inBuilding's `ox`/`oy` plus the street edge), `bearing` the way the room
// faces in degrees on the compass, `floorM` its floor in metres above the street. Same sums as viewOf's eye:
// x = ox + c·u − s·v, y = oy + s·u + c·v, so the eye and the walls can't disagree.
export function roomToGlass(L, origin, bearing, floorM = 0) {
  const k = m2t(1), rad = (bearing || 0) * Math.PI / 180, s = Math.sin(rad), c = Math.cos(rad);
  const r = L.r, f = L.f, a = L.at;
  // u = (P − a)·r, v = −(P − a)·f, over P's x and z
  const ux = r[0], uz = r[2], vx = -f[0], vz = -f[2];
  const X = [k * (c * ux - s * vx), 0, k * (c * uz - s * vz)];
  const Y = [k * (s * ux + c * vx), 0, k * (s * uz + c * vz)];
  const ax = a[0], az = a[2];
  const tx = origin[0] - (X[0] * ax + X[2] * az), ty = origin[1] - (Y[0] * ax + Y[2] * az), tz = k * (floorM - L.floor);
  return [X[0], Y[0], 0, 0, X[1], Y[1], k, 0, X[2], Y[2], 0, 0, tx, ty, tz, 1];
}

// Where a room's front wall middle stands on its building's tile, in tiles, from the roomstage plugin's `frame`
// (as inBuilding reads it). Null when the frame doesn't place it.
// `d` is the cut room's depth, metres, as eyeBase takes it (msg.cut.d): the room is moved onto its tile the same way.
// `near` (one-world, room-interiors.js): a building's rooms are drawn together, so a room just past its tile's edge
// (the Cherry Pit's VIP, beside an 11 m floor) stays where the plan puts it, against its neighbours. Pulled onto the
// tile, it stood inside the club floor as a box.
// ⚠ HOWEVER FAR OFF, up to NEAR_TILES. A room over one tile away used to be pulled back all the same, so every far room of
// a building on several tiles (the Coliseum's stands and dugout, the Press's floor, a yard's bunk room) stood on top of
// the lobby (2026-12-26).
const NEAR_TILES = 6;
export function roomOrigin(fr, bearing, d = 0, { near = false } = {}) {
  if (!fr || !Array.isArray(fr.entry) || !Number.isFinite(fr.side)) return null;
  const rad = (bearing || 0) * Math.PI / 180, s = Math.sin(rad), c = Math.cos(rad);
  const u0 = -fr.entry[0], v0 = -fr.entry[1], [ax, ay] = anchorOf(fr);
  const raw = { x: ax - (c * m2t(u0) - s * m2t(v0)), y: ay - (s * m2t(u0) + c * m2t(v0)) };
  const mx = raw.x - Math.sin(rad) * m2t(d / 2), my = raw.y + Math.cos(rad) * m2t(d / 2);
  const p = !near ? onTile(raw, rad, d) : Math.abs(mx) <= NEAR_TILES && Math.abs(my) <= NEAR_TILES ? raw : onTile(raw, rad, 0);
  return [p.x, p.y];
}
