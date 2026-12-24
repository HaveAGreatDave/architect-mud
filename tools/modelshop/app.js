// MODELSHOP — the client.
//
// It imports the REAL renderer. Nothing here draws a building, computes a camera, or
// knows what a segment is — every picture on the page comes out of renderModelPreview(),
// a named entry into windshield.js's own drawTypeModel. That is the whole reason the tool
// is worth trusting: there is no second renderer to disagree with the sim.
//
// ⚠ Quoting rule, from CLAUDE.md: inside a template literal, quote identifiers with
// 'single quotes', never backticks. Most markup here is built through the DOM instead.
import { initToolbox, toggleToolbox } from './toolbox.js';
import { glDraw, glHide, glShown, glAvailable } from './glview.js';
// The viewport through the game's own GLASS 2 frame, as an overlay on the 2-D pass. See glass2.js.
import { g2Draw, g2Hide, g2Invalidate } from './glass2.js';
// The cost half of the spike. It registers window.__glBench and nothing else — a benchmark with
// a button is a benchmark somebody runs by accident.
import './glbench.js';
// __street() — the real city at a grid coordinate, from a cab or a cockpit. See street.js.
import './street.js';
// __glWhere() / __glWheres() — where the frame goes in a REAL district. See districtcost.js.
import './districtcost.js';
// __benchRoute() / __benchRoutes(): fixed drives through the real city, for per-device baselines. See route.js.
import './route.js';
import './roombench.js';
// __glAtlasHash() — every baked wall and roof surface, hashed, to prove a painter change left the albedo alone.
import './atlashash.js';
// __glRefShots() — real districts at four times of day, saved and diffed across a code change.
import './refshots.js';
import {
  shapeModelRegistry, renderModelPreview, shapeForModel, shapeWireList,
  shapeConstantWarnings, shapeAdornCost, shapeLinearityError, shapeIsSeedVariant,
  ADORN_RICH, ADORN_NEAR, buildingScaleFor,
  renderVehiclePreview, VEHICLE_CLASSES, TRUCK_VARIANTS, vehicleBounds, previewFit,
  VEHICLE_PARAM_TABLE, vehicleParamBase, setVehicleParams, clearVehicleParams,
} from '/client/game/js/panels/windshield.js';
import { MESH_ROWS } from '/client/shared/vehicle-meshes.js';
import { LIVERIES } from '/client/shared/liveries.js';
import {
  renderFaunaPreview, renderFaunaSheet, faunaBounds, faunaParamBase, setFaunaParams,
  clearFaunaParams, faunaParamIds, faunaEl, faunaPosesFor,
} from '/client/game/js/panels/fauna3d.js';
import {
  initEditor, renderEditor, editorRecordFor, editorDocFor, markDirty, renderPalette,
  pushUndoFor, undo, redo, openToolPicker, refreshToolbox,
} from './editor.js';
// A vehicle drawn from a mesh file (content/vehicle_models/mesh_*.json) is edited as parts by this
// module; everything else about a vehicle — the camera, the framing, the renderer — stays here.
import {
  initMeshEditor, meshIdOfSubject, drawMeshRail, meshPickList, meshPickAt, meshPaintOverlay, meshKeyDown, meshLivery,
  meshAnim, meshGearAnim,
} from './mesh-editor.js';

const $ = (id) => document.getElementById(id);

// The AUTHORING BASIS — the pair captureRawPass uses, so a number an author types is the
// number the capture solves at.
const BASIS = { fh: 0.4, h: 1 };
const SCALES = [[1, 1], [2, 1], [1, 2], [2, 3]];

// Buildings AND vehicles. They are two different renderers — a building is a drawTypeModel
// arm, a vehicle is a face list from aircraft3d — so an entry carries which one it is and
// the viewport branches once. A vehicle is not authored as mass: it has no capture, and what
// there is to change is the PARAMETER ROW its mesh is generated from (see the tuner below).
const VEHICLES = [
  ...VEHICLE_CLASSES.filter((c) => c !== 'truck').map((cls) => ({ key: 'vehicle:' + cls, vehicle: { cls, variant: '' }, m: { type: cls } })),
  ...TRUCK_VARIANTS.map((v) => ({ key: 'vehicle:truck/' + v, vehicle: { cls: 'truck', variant: v }, m: { type: 'truck ' + v } })),
  // A truck's editions (mesh_truck_<type>.json `variants`), drawn hitched: `~e<name>` on the variant.
  ...TRUCK_VARIANTS.flatMap((v) => Object.keys(MESH_ROWS['truck_' + v]?.variants || {})
    .map((e) => ({ key: 'vehicle:truck/' + v + '~e' + e, vehicle: { cls: 'truck', variant: v + '+t~e' + e }, m: { type: 'truck ' + v + ' ' + e } }))),
  // The trailer bodies (mesh_trailer_<id>.json): keyed on the trailer, drawn here behind the Drayman.
  ...Object.keys(MESH_ROWS).filter((id) => MESH_ROWS[id]?.trailer).map((id) => id.replace(/^trailer_/, ''))
    .map((b) => ({ key: 'vehicle:trailer/' + b, vehicle: { cls: 'truck', variant: 'drayman+t~t' + b }, m: { type: 'trailer ' + b } })),
  // ⚠ THE VIPER IS NOT A CLASS. `aircraftFaces` takes `armed` as a channel of its own, so the
  // attack helicopter is 'heli' with a flag rather than a tenth entry in VEHICLE_CLASSES — and
  // it was missing from this list entirely, which is how the one airframe with a bespoke mesh
  // ended up being the one you could not look at.
  { key: 'vehicle:heli/viper', vehicle: { cls: 'heli', variant: '', armed: true }, m: { type: 'viper' } },
  // The Drake's factory paint jobs (mesh_drake.json 'schemes'). The variant IS the scheme name, so
  // without these the special editions could only be seen by buying one in the game.
  ...['noir', 'midnight', 'neon', 'ivory', 'quackhawk'].map((s) => ({ key: 'vehicle:drake/' + s, vehicle: { cls: 'drake', variant: s }, m: { type: 'drake ' + s } })),
  // The Merlin's, the same way (mesh_merlin.json 'schemes'); Rosso is the class itself.
  ...['nero', 'giallo', 'bianco'].map((s) => ({ key: 'vehicle:merlin/' + s, vehicle: { cls: 'merlin', variant: s }, m: { type: 'merlin ' + s } })),
  ...['custard', 'coral', 'slate'].map((s) => ({ key: 'vehicle:hornet/' + s, vehicle: { cls: 'hornet', variant: s }, m: { type: 'hornet ' + s } })),
  ...['black', 'primer', 'plum'].map((s) => ({ key: 'vehicle:wolverine/' + s, vehicle: { cls: 'wolverine', variant: s }, m: { type: 'wolverine ' + s } })),
  ...['claret', 'ivory', 'midnight'].map((s) => ({ key: 'vehicle:regent/' + s, vehicle: { cls: 'regent', variant: s }, m: { type: 'regent ' + s } })),
  ...['claret', 'ivory', 'midnight'].map((s) => ({ key: 'vehicle:courser/' + s, vehicle: { cls: 'courser', variant: s }, m: { type: 'courser ' + s } })),
  // Every authored livery that paints by part (content/liveries/, `parts`): no mesh scheme draws it.
  ...LIVERIES.filter((l) => l.kind === 'aircraft' && l.exterior.parts).map((l) => ({ key: 'vehicle:' + l.model + '/' + l.id,
    vehicle: { cls: l.model === 'viper' ? 'heli' : l.model, variant: l.exterior.variant || '', armed: l.model === 'viper', livery: l.exterior }, m: { type: l.model + ' ' + l.id } })),
  // Every body variant a class's mesh file names in `variants`: the eleven 2076 editions and the
  // podracer's types. Each is a different model, but it's still its class with a variant, so
  // without these the list drew only the stock bodies. The Viper's variants are on its own file
  // (mesh_heli_armed.json), so they go on the armed heli.
  ...VEHICLE_CLASSES.filter((c) => c !== 'truck').flatMap((cls) => Object.keys(MESH_ROWS[cls]?.variants || {})
    .map((v) => ({ key: 'vehicle:' + cls + '/' + v, vehicle: { cls, variant: v }, m: { type: cls + ' ' + v } }))),
  ...Object.keys(MESH_ROWS.heli_armed?.variants || {})
    .map((v) => ({ key: 'vehicle:heli/viper-' + v, vehicle: { cls: 'heli', variant: v, armed: true }, m: { type: 'viper ' + v } })),
];
// The animals. A third renderer, and the shortest of the three: fauna3d.js has no camera at all,
// so a subject is a pose and a bearing rather than a seat.
const FAUNA = ['bird', 'quadruped'].flatMap((kind) => faunaParamIds(kind).map((id) => ({ key: 'fauna:' + kind + '/' + id, fauna: { kind, id }, m: { type: id } })));

const MODELS = [...shapeModelRegistry(), ...VEHICLES, ...FAUNA];
const entryOf = (key) => MODELS.find((r) => r.key === key) || null;

// ⚠ ONE FUNCTION ANSWERS WHICH RENDERER A SUBJECT BELONGS TO, and every branch switches on it.
// This was a pair of booleans (`isVehicle`, and nothing else) and a third renderer is exactly when
// that stops working: `isVehicle(key) ? vehicle : building` sends every goose to drawTypeModel,
// which finds no arm for its type and falls through to the default shop — the same failure the ⚠
// on paintViewport records for the spin loop, one renderer later. A string forces the third case
// to be written down rather than falling out of an else.
const kindOf = (key) => { const e = entryOf(key); return e?.fauna ? 'fauna' : e?.vehicle ? 'vehicle' : 'building'; };
const isVehicle = (key) => kindOf(key) === 'vehicle';
const isFauna = (key) => kindOf(key) === 'fauna';
// Neither a vehicle nor an animal is authored as mass: no capture, no cage, no scale strip, no
// diff. Several call sites only care about that, and asking it directly is clearer than asking
// twice and remembering to OR them.
const isAuthoredMass = (key) => kindOf(key) === 'building';
let selectedSeg = -1;
let glNote = '';   // what the GL spike drew, if it is on — see paintViewport
let lastCam = null;

const state = {
  key: MODELS[0]?.key || null,
  heading: 0, dist: 9, eye: 1.4, pitch: 0, panX: 0, panY: 0, vehSizeMul: 1,
  floors: 6, seed: 3, night: 0,
  E: [0, 1], tier: ADORN_RICH, wire: false, spin: false, gl: false, preset: 'cockpit',
  // A plain grey backdrop in place of the sky (the Grey button, B). Remembered per browser.
  grey: (() => { try { return localStorage.getItem('ms_grey') === '1'; } catch { return false; } })(),
  mode: 'move',
  // The animal viewport. `faunaEl` is an OFFSET on the pose's own baked elevation rather than an
  // absolute, so releasing it returns you to the viewpoint the game actually bakes from — which is
  // the one the silhouette has to work at. `faunaUnit` is the pixels-per-model-unit the bake sheet
  // renders at, and it is the number the renderer's own size constant will end up being.
  faunaState: 'walk', faunaWing: 0, faunaEl: 0, faunaUnit: 13,
};

const editCache = new Map();
export function invalidateEdit(key) { editCache.delete(key); g2Invalidate(); }
const modelOf = (key) => {
  if (!editCache.has(key)) editCache.set(key, editorRecordFor(key));
  return editCache.get(key) || MODELS.find((r) => r.key === key)?.m || null;
};
const bare = (key) => (key || '').replace(/^(named|type|vehicle):/, '');

// ⚠ fh AND h ARE DERIVED, NEVER SET. They used to be two sliders, which meant the preview
// could show a footprint and a storey stack the game never produces. The sim computes both
// from the tile — BUILDING_FOOT plus a per-seed jitter, and floors x FLOOR_Z — so the tool
// asks for that pair instead of inventing one. Floors is the control because floors is the
// thing the world actually authors (flags.floors).
const scale = () => buildingScaleFor(state.floors, state.seed);

// ── BROWSING FAMILIES ───────────────────────────────────────────────────────
// ⚠ A DISPLAY HEURISTIC, AND NOTHING ELSE READS IT. Everything in this registry is a
// BUILDING — aircraft and vehicles are a different renderer (aircraft3d.js) and are not
// in shapeModelRegistry at all, so "buildings vs aeroplanes" is not a split this tool can
// make yet. What it can do is stop 173 models being one flat alphabetical wall.
//
// Keyed off the arm's own type name, which is why it is a heuristic: an unmatched model
// lands in Other and nothing breaks. It must never become a table anything depends on —
// that would be Coldwater's content leaking into a THOMAS tool.
//
// Two signals, in order, and the FIRST one is the codebase's own rather than mine.
//
//   1. THE TYPE PREFIX. `asc_spire`, `trm_still`, `sw_kiln`, `dw_forge` — the arms are
//      already namespaced by the place that owns them, and that is 52 models sorted for
//      free. A prefix EARNS a group by having members (>= MIN_PREFIX below), derived at
//      load, so a new region groups itself and a compound name like `fuel_yard` or
//      `cold_storage` is not mistaken for one.
//   2. A KEYWORD FAMILY, for the unprefixed rest.
//
// The prefix names below are verified from the world, not guessed: a `dw_` building sits
// on region_deadwater, `sw_`/`trm_` on region_scarletwastes. An unknown prefix is shown
// raw rather than invented.
const PREFIX_NAMES = { asc: 'Ascendant', trm: 'Thornwarren', sw: 'Scarletwastes', dw: 'Deadwater' };
const MIN_PREFIX = 4;
const FAMILIES = [
  ['Towers & spires', /tower|spire|lux|high|solenne|halcyon|penthouse|aerie/],
  ['Industry & freight', /foundry|forge|works|fab|slag|refin|industr|dynamo|mill|yard|freight|warehouse|depot|storage|dock|wharf|container|chem|vats|truck|fuel|cold/],
  ['Shops & nightlife', /shop|store|bodega|bar|diner|noodle|cafe|coffee|bakery|butcher|market|casino|honky|club|comic|hardware|outfitter|laundr|salon|pawn|strip|boutique|showroom|atelier|stall|ration/],
  ['Civic & law', /police|precinct|civic|court|church|clinic|hospital|records|hall|school|library|bank|jail|gov|permits|embassy|sentinel/],
  ['Homes', /apartment|unit|tenement|house|home|residence|hab|motel|hotel|creche|dorm|inn/],
  ['Transport', /hangar|airfield|terminal|station|garage|rail|bus|tram|port/],
  ['Walls & infrastructure', /wall|gate|dam|bridge|pylon|infra|tunnel|mast|antenna|power|cistern|water/],
];

// Which prefixes are real, counted from the registry rather than listed.
const LIVE_PREFIXES = (() => {
  const n = {};
  for (const r of MODELS) {
    const p = /^([a-z]{2,6})_/.exec(r.m?.type || '');
    if (p) n[p[1]] = (n[p[1]] || 0) + 1;
  }
  return new Set(Object.entries(n).filter(([, c]) => c >= MIN_PREFIX).map(([p]) => p));
})();

function familyOf(key, m) {
  if (key && key.startsWith('fauna:')) return 'Fauna';
  if (key && key.startsWith('vehicle:')) return key.startsWith('vehicle:truck') ? 'Road vehicles' : 'Aircraft';
  const t = (m && m.type) || '';
  if (t === 'authored') return 'Authored';
  const p = /^([a-z]{2,6})_/.exec(t);
  if (p && LIVE_PREFIXES.has(p[1])) return PREFIX_NAMES[p[1]] || p[1] + '_';
  for (const [name, re] of FAMILIES) if (re.test(t)) return name;
  // A named model with a bespoke arm and no other signal is, definitionally, a one-off
  // building somebody drew on purpose. "Landmarks" is a truer label for it than "Other".
  return key && key.startsWith('named:') ? 'Landmarks' : 'Other';
}
const FAMILY_ORDER = ['Authored', 'Aircraft', 'Road vehicles', 'Fauna', ...Object.values(PREFIX_NAMES), ...FAMILIES.map((f) => f[0]), 'Landmarks', 'Other'];

// ── FRAMING IS DERIVED FROM THE MODEL ───────────────────────────────────────
// A shopfront is 0.8 tiles tall and Halcyon is 2.9, so one fixed distance either buries
// the shop or walks the tower out of frame, and an author spends the session dragging two
// sliders back to sensible. The roof comes out of the capture already running for the
// readouts, so this costs nothing.
function roofOf(m, fh, h) {
  const segs = shapeForModel(m, state.seed);
  if (!segs || !segs.length) return h;
  let top = 0;
  for (const s of segs) top = Math.max(top, s.z1[0] * fh + s.z1[1] * h + s.z1[2]);
  return Math.max(0.2, top);
}
// ── FRAMING IS SOLVED, NOT GUESSED ──────────────────────────────────────────
// It used to be a formula off the roof height (top * 1.25 + 2). That is a guess which
// happens to suit a mid-rise, and it leaves a shed tiny and a spire cropped — so the tool
// needed a Frame button to rescue it. Now the model's real bounds go to previewFit(),
// which solves the distance that fills the frame on whichever axis is tight, and framing
// happens on every selection and every change. Frame is a convenience, not a repair.
function buildingBounds(m) {
  const sc = scale();
  const segs = shapeForModel(m, state.seed);
  if (!segs || !segs.length) return { halfW: sc.fh, height: sc.h, baseH: 0 };
  const V = (p) => (p ? p[0] * sc.fh + p[1] * sc.h + p[2] : 0);
  let top = 0, halfW = 0;
  for (const s of segs) {
    top = Math.max(top, V(s.z1));
    // The RADIUS from the model axis, not the larger of the two offsets — the viewport
    // orbits, so the widest this can ever project is its distance out plus the piece's own
    // half-diagonal. Measuring per-axis frames a rotated building against the edges.
    const r = s.kind === 'drum' ? Math.max(V(s.rb), V(s.rt))
      : Math.min(V(s.hwRaw), 0.44) * Math.SQRT2;
    halfW = Math.max(halfW, Math.hypot(V(s.cx), V(s.cy)) + r);
  }
  // Spars sit outside the mass list but are part of the silhouette you are looking at.
  for (const sp of segs.spars || []) top = Math.max(top, V(sp.z1 ?? sp.wz1));
  return { halfW: Math.max(0.05, halfW), height: Math.max(0.05, top), baseH: 0 };
}

// The bounds of whatever is on screen, building or vehicle, in the units the camera works
// in. One place, so the fit and the locked orbit cannot disagree about where the model is.
function currentBounds() {
  if (isFauna(state.key)) {
    // Only the orbit grab asks, and an animal's orbit ignores the sphere entirely — but it must
    // still get a finite subject back rather than a building's stub.
    const f = entryOf(state.key).fauna;
    const b = faunaBounds(f.kind, f.id, state.faunaState, state.faunaWing, state.heading * Math.PI / 180);
    return { halfW: Math.max(0.05, b.w / 2), height: Math.max(0.05, b.h), baseH: 0 };
  }
  if (isVehicle(state.key)) {
    const v = entryOf(state.key).vehicle;
    const b = vehicleBounds(v.cls, !!v.armed, v.variant);
    const sm = state.vehSizeMul || 1;
    return { halfW: b.halfW * sm, height: b.height * sm, baseH: b.baseH * sm };
  }
  return buildingBounds(modelOf(state.key));
}

// ── THE CAMERA LOOKS AT THE MODEL ───────────────────────────────────────────
// GLASS has a pitch term now (see `makeCam`), so this is what it always should have been: the
// camera is AIMED at the subject, rather than the picture being slid back into frame under it.
//
// What it replaces is worth keeping, because the whole viewport was shaped by the lack of it.
// With a fixed horizontal optical axis — `sy = horizonY + depth · (EH − wz) / f` — the only way
// to look down was to raise the eye and then shift the horizon by hand, so this function used to
// solve that shift for "put the subject's mid-height at the centre of the canvas". It kept the
// model in frame and it never actually tilted the view, which is why a high arc SHEARED the model
// instead of turning it. Now the pitch is solved instead, `panY` stays 0, and the arc is free:
// over the roof, under the belly, the whole way round.
//
//   pitch = atan2(eye − zMid, dist)      positive tips the view down, which is what rising needs
function aimAtModel() {
  const b = currentBounds();
  const zMid = (b.baseH || 0) + b.height / 2;
  state.pitch = Math.atan2(state.eye - zMid, Math.max(0.05, state.dist));
  state.panY = 0;
}

// ── WHAT STOPS THE CAMERA ENTERING THE MODEL ────────────────────────────────
// The RADIUS, and nothing else. An orbit holds its distance from the subject in three dimensions,
// so a camera that starts outside the model stays outside it however far round or over the top it
// goes — the depth distance `dist` shrinking to nothing at the pole is the camera being directly
// ABOVE the subject, not inside it.
//
// ⚠ Two clamps used to live here and both are gone, because both were working around the missing
// pitch term rather than around a real limit: a ceiling on the arc (a high eye sheared the model
// instead of turning it) and a floor under `dist` (which read as the camera being inside a long
// rig). With the view able to tilt, the arc is free and the only floor left is numerical.
const MIN_DEPTH = 0.05;

// Just short of the poles. At exactly straight up or straight down every heading projects the same
// picture, so a drag through the pole spins the model end for end under the mouse. A degree short
// costs nothing and removes the flip.
const POLE = Math.PI / 2 - 0.02;

// The cab stays a deliberate close crop rather than a fit — being too close to see all of
// it is the whole point of that seat.
function frameAt(bounds, which) {
  const view = $('view');
  const W = Math.max(1, view.width), H = Math.max(1, view.height);
  if (which === 'cab') {
    const f = previewFit(bounds, W, H, 1.35);
    return { dist: f.dist, eye: Math.max(0.06, bounds.height * 0.12), tier: ADORN_NEAR };
  }
  const f = previewFit(bounds, W, H, 0.72);
  return { dist: f.dist, eye: f.eyeH, tier: ADORN_RICH };
}

// ── the browser dialog ──────────────────────────────────────────────────────
// ⚠ OFF THE MAP IS HIDDEN, NOT GONE. A building model the live map doesn't draw is either a stored
// building's (on map_set_aside, kept to be judged later) or a type default no unnamed tile reaches,
// which is still what a new building of that type gets. Both stay one tick away. Vehicles, animals
// and a model made this session always show, and so does everything until /api/bindables answers.
const madeHere = new Set();
function placementOf(key) {
  if (!DRAWN || !(key.startsWith('named:') || key.startsWith('type:')) || madeHere.has(key)) return 'world';
  if (!DRAWN.byKey) {
    const has = new Set(MODELS.map((r) => r.key));
    const resolve = (pair) => { const [bt, s] = pair.split('|'); return s && has.has('named:' + s) ? 'named:' + s : 'type:' + bt; };
    DRAWN.byKey = new Map(DRAWN.aside.map((p) => [resolve(p), 'aside']));
    for (const p of DRAWN.world) DRAWN.byKey.set(resolve(p), 'world');
  }
  return DRAWN.byKey.get(key) || 'unused';
}
function renderBrowser(filter) {
  const q = (filter || '').trim().toLowerCase();
  const showOff = $('offmap').checked;
  const hits = MODELS.filter((r) => !q || r.key.toLowerCase().includes(q) || String(r.m?.type || '').toLowerCase().includes(q));
  const rows = hits.filter((r) => showOff || r.key === state.key || placementOf(r.key) === 'world');
  const hidden = hits.length - rows.length;
  $('count').textContent = (rows.length === MODELS.length ? MODELS.length + ' models' : rows.length + ' of ' + MODELS.length)
    + (hidden ? ' · ' + hidden + ' off the map' : '');

  const groups = new Map();
  for (const r of rows) {
    const fam = familyOf(r.key, r.m);
    if (!groups.has(fam)) groups.set(fam, []);
    groups.get(fam).push(r);
  }
  const order = [...FAMILY_ORDER, ...[...groups.keys()].filter((g) => !FAMILY_ORDER.includes(g))];

  const host = $('blist');
  host.textContent = '';
  for (const fam of order) {
    const list = groups.get(fam);
    if (!list || !list.length) continue;
    const h = document.createElement('div');
    h.className = 'grp';
    h.textContent = fam + '  (' + list.length + ')';
    host.append(h);
    for (const r of list.sort((a, b) => a.key.localeCompare(b.key))) {
      const it = document.createElement('div');
      it.className = 'item' + (r.key === state.key ? ' on' : '');
      const n = document.createElement('span'); n.textContent = bare(r.key);
      it.append(n);
      if (r.m?.type === 'authored') { const b = document.createElement('span'); b.className = 'badge'; b.textContent = '✎ editable'; it.append(b); }
      const where = placementOf(r.key);
      if (where !== 'world') { const b = document.createElement('span'); b.className = 'badge off'; b.textContent = where === 'aside' ? 'stored' : 'unused'; it.append(b); }
      const k = document.createElement('span'); k.className = 'k';
      k.textContent = (r.key.startsWith('named:') ? 'named · ' : 'type · ') + (r.m?.type || '?');
      it.append(k);
      it.onclick = () => { select(r.key); $('browserdlg').close(); };
      host.append(it);
    }
  }
}

// ── THE STOREY HEIGHT THE GAME USES ─────────────────────────────────────────
// `h` is floors x FLOOR_Z, and the preview used to sit at a fixed six floors whatever the model.
// A one-storey deck previewed at six was six times too tall: a fuel canopy two metres over the
// water looked like a roof on stilts. So selecting a model sets floors to what the world draws it
// at — the commonest resolved `floorsFor` over the tiles it reaches (/api/bindables, counted by the
// server from content/zones) — falling back to the type's own default. The slider still overrides.
import { floorsFor } from '/client/shared/skyline-scale.js';
let WORLD_FLOORS = null;
let DRAWN = null;   // the (type, name-slug) pairs the live and holding maps stand; see placementOf
fetch('/api/bindables').then((r) => r.json()).then((b) => {
  if (b.drawn) DRAWN = { world: b.drawn.world || [], aside: b.drawn.aside || [] };
  WORLD_FLOORS = { named: new Map(), type: new Map() };
  for (const n of b.names || []) if (n.slug && n.floors) WORLD_FLOORS.named.set(n.slug, n.floors);
  for (const t of b.types || []) if (t.floors) WORLD_FLOORS.type.set(t.key, t.floors);
  if (state.key) select(state.key);
}).catch(() => {});
function worldFloors(key) {
  if (!key || !(key.startsWith('named:') || key.startsWith('type:'))) return null;
  const bareKey = key.slice(key.indexOf(':') + 1);
  const hit = key.startsWith('named:') ? WORLD_FLOORS?.named.get(bareKey) : WORLD_FLOORS?.type.get(bareKey);
  if (hit) return hit;
  const m = modelOf(key);
  const type = key.startsWith('type:') ? bareKey : m?.type;
  return type && type !== 'authored' ? floorsFor(type, 0) : null;
}

function select(key) {
  state.key = key;
  { const fl = worldFloors(key);
    if (fl) { state.floors = fl; const el = $('floors'); if (el) el.value = fl; } }
  vehSaveMsg = '';
  refreshToolbox();
  selectedSeg = -1;
  invalidateEdit(key);
  $('modelname').textContent = bare(key);
  cabLink();
  fillCompare();
  preset(state.preset);
}

// The cab from the driver's seat with the driver's things in it (cabtrinkets.html), offered on a
// truck's page only: a truck is the one vehicle with a cab anything hangs in (client/shared/cab-trinkets.js).
function cabLink() {
  const v = entryOf(state.key)?.vehicle, a = $('cablink');
  const on = v?.cls === 'truck' && !!v.variant;
  a.hidden = !on;
  if (on) a.href = '/cabtrinkets.html?truck=' + encodeURIComponent(v.variant);
}

// ── the viewport ────────────────────────────────────────────────────────────
function sizeCanvas(c) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(c.clientWidth * dpr));
  const h = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
}

function previewOpts(over) {
  return {
    m: modelOf(state.key), name: bare(state.key).toUpperCase(),
    seed: state.seed, fh: scale().fh, h: scale().h, night: state.night, E: state.E,
    heading: state.heading, dist: state.dist, eyeH: state.eye, camPitch: state.pitch,
    panX: state.panX, panY: state.panY,
    tier: state.tier, wire: state.wire, backdrop: backdrop(),
    ...over,
  };
}
const GREY = [118, 120, 124];
const backdrop = () => (state.grey ? GREY : null);

// ⚠ THE ONE PLACE THE TWO RENDERERS ARE CHOSEN BETWEEN. Everything that paints the
// viewport goes through here, and that is not tidiness — the spin loop used to call
// renderModelPreview directly, so spinning while looking at an aircraft drew a BUILDING:
// modelOf() hands back a stub record for a vehicle key, drawTypeModel finds no arm for its
// type, and the switch falls through to the default shop arm. A second call site is a
// second chance to forget the branch.
function paintViewport() {
  const view = $('view');
  sizeCanvas(view);
  try {
    // ── THE GL SPIKE ────────────────────────────────────────────────────────
    // Drawn from the camera the 2-D pass just solved, over the top of it, so the comparison is
    // the same model at the same seat rather than two pictures taken at different times. It is
    // off unless asked for, and a vehicle has no captured mesh, so it falls through to the
    // renderer that can draw one.
    if (state.gl && isAuthoredMass(state.key)) {
      lastCam = renderModelPreview(view, previewOpts());
      const r = glDraw(view.parentElement, modelOf(state.key), lastCam, { mesh: { fh: scale().fh, h: scale().h, seed: state.seed } });
      // Kept rather than written straight to the HUD, because drawHud runs after this and would
      // overwrite it — which reads as the GL pass having silently done nothing.
      glNote = r.error ? ('GL: ' + r.error)
        : 'GL — ' + r.faces + ' faces, ' + Math.round(r.triangles) + ' triangles, ' + r.tiles + ' textures in a ' + r.atlas + ' atlas (depth-buffered, no sort, no adornments)';
      return;
    }
    glHide();
    glNote = '';
    const kind = kindOf(state.key);
    if (kind === 'vehicle') {
      const v = entryOf(state.key).vehicle;
      // A mesh subject asks the renderer for every face it drew and where, which is what a click is
      // tested against and what the selection is outlined from — the picture's own polygons.
      const meshed = !!meshIdOfSubject(v);
      lastCam = renderVehiclePreview(view, {
        ...v, night: state.night, heading: state.heading, dist: state.dist, camPitch: state.pitch,
        eyeH: state.eye, panX: state.panX, panY: state.panY, sizeMul: state.vehSizeMul || 1, backdrop: backdrop(),
        ...(meshed ? { pick: meshPickList(), livery: meshLivery() || v.livery, anim: meshAnim(), gearAnim: meshGearAnim() } : {}),
        // A posed `boost` (__mesh.pose({ boost })) lights the Merlin's boost flame and heat blur.
        ...(meshed && meshAnim()?.boost ? { boost: meshAnim().boost, now: performance.now() } : {}),
      });
      if (meshed) meshPaintOverlay(view.getContext('2d'));
    } else if (kind === 'fauna') {
      const f = entryOf(state.key).fauna;
      // No camera: an animal is drawn straight, so the orbit's heading IS the bearing and the eye
      // height is the elevation. `lastCam` stays null, which is what keeps the cage, the selection
      // overlay and the pick test from trying to project a subject none of them understands.
      // ⚠ `state.heading` is DEGREES — the building camera's own unit, shared by the orbit drag —
      // and every bearing in fauna3d.js is radians. A bearing handed over unconverted is 57 times
      // round the compass per drag, which reads as the bird spinning rather than as a unit slip.
      // …and heading 0 shows the animal BROADSIDE rather than tail-on, because side-on is the
      // angle a silhouette is judged at and an editor that opens at the least informative view is
      // an editor you begin every session by dragging.
      renderFaunaPreview(view, {
        ...f, state: state.faunaState, wing: state.faunaWing, night: state.night,
        bearing: (state.heading + 90) * Math.PI / 180, el: faunaEl(state.faunaState) + state.faunaEl,
      });
      lastCam = null;
    } else {
      lastCam = renderModelPreview(view, previewOpts());
      paintSelection();
    }
    paintGlass2(view);
  } catch (e) {
    const ctx = view.getContext('2d');
    ctx.fillStyle = '#2a0f10'; ctx.fillRect(0, 0, view.width, view.height);
    ctx.fillStyle = '#ff7b72'; ctx.font = '16px monospace';
    ctx.fillText('threw: ' + e.message, 20, 40);
  }
}

// ── GLASS 2 OVER THE VIEWPORT ───────────────────────────────────────────────
// The 2-D pass above stays: the cage, the selection, the pick test and the HUD read its camera, and
// the overlay takes no pointer events, so editing works exactly as it did. What changes is what you
// look at: the subject drawn by the game's own GLASS 2 frame, from the same orbit. Fauna has no
// GLASS 2 path of its own and keeps the 2-D picture.
const ENTRANCE_OF = { '0,1': 'south', '0,-1': 'north', '1,0': 'east', '-1,0': 'west' };
function paintGlass2(view) {
  const kind = kindOf(state.key);
  if (kind === 'fauna') { g2Hide(); return; }
  // GLASS is the only renderer for buildings and vehicles. With no WebGL2 there is nothing to show.
  if (!glAvailable()) { blankForNoGL(view); glNote = 'This browser has no WebGL2, and GLASS needs it: the viewport has nothing to draw with.'; return; }
  const orbit = { heading: state.heading, dist: state.dist, eye: state.eye, pitch: state.pitch, panY: state.panY, night: state.night };
  let subject;
  if (kind === 'vehicle') {
    const v = entryOf(state.key).vehicle;
    const meshed = !!meshIdOfSubject(v);
    subject = { kind: 'vehicle', ...v, sizeMul: state.vehSizeMul || 1,
      ...(meshed ? { livery: meshLivery() || v.livery, anim: meshAnim(), gearAnim: meshGearAnim() } : {}) };
  } else {
    subject = { kind: 'building', m: modelOf(state.key), floors: state.floors, seed: state.seed,
      entrance: ENTRANCE_OF[state.E.join(',')] || 'south' };
  }
  const r = g2Draw(view, subject, orbit, { backdrop: backdrop() });
  glNote = r.gl ? 'GLASS 2: ' + r.faces + ' faces, ' + r.lights + ' lights (the game\'s own frame; edits draw as you make them)'
    : 'GLASS 2 drew nothing this frame (no WebGL2, or the pass switched itself off: see __glass2() in the console)';
}
// The 2-D pass under the overlay only solves the camera for the cage, selection and pick test; where
// GLASS can't draw, it is covered rather than shown as if it were the game's picture.
function blankForNoGL(view) {
  const ctx = view.getContext('2d');
  ctx.fillStyle = '#14171c'; ctx.fillRect(0, 0, view.width, view.height);
}

function draw() {
  paintViewport();
  // ⚠ The same switch as paintViewport, and for the same reason. Two forks on one question.
  if (isVehicle(state.key)) return drawVehicleRail();
  if (isFauna(state.key)) return drawFaunaRail();
  drawHud();
  drawScales();
  renderSidebar();
  renderDiff();
  renderEditor($('editor'), state.key, () => { invalidateEdit(state.key); draw(); });
}

// A vehicle: the same camera controls, and either the mesh editor (a vehicle drawn from a mesh
// file) or the parameter tuner (one generated from a row).
function drawVehicleRail() {
  const v = entryOf(state.key).vehicle;
  if (meshIdOfSubject(v)) {
    $('hud').textContent = 'click a part to select it · Alt+click for the one behind · middle-drag to orbit · Ctrl+S saves';
    for (const id of ['scales', 'bake', 'checks', 'diffimgs', 'diffnum', 'scaleread']) $(id).textContent = '';
    const ed = $('editor'); ed.textContent = '';
    drawMeshRail(ed, $('meta'));
    return;
  }
  $('hud').textContent = 'middle-drag to orbit · shift+middle or right-drag to pan · wheel to zoom — a vehicle is tuned as parameters';
  const meta = $('meta'); meta.textContent = '';
  row(meta, 'key', state.key);
  row(meta, 'class', v.cls);
  if (v.variant) row(meta, 'variant', v.variant);
  row(meta, 'family', familyOf(state.key, null));
  const ref = vehRowOf(v);
  row(meta, 'mesh', ref ? 'aircraft3d.js ' + ref.kind + '/' + ref.id : 'aircraft3d.js (hand-authored)');
  for (const id of ['scales', 'bake', 'checks', 'diffimgs', 'diffnum']) $(id).textContent = '';
  const ed = $('editor'); ed.textContent = '';
  drawVehicleTuner(ed, v);
  $('scaleread').textContent = '';
}

// An animal: no camera, no capture, no cage — a pose, a bearing, and the bake sheet.
function drawFaunaRail() {
  const f = entryOf(state.key).fauna;
  $('hud').textContent = 'drag to turn the animal · drag up and down to lift the viewpoint off the one it bakes from · pick a pose in the rail';
  const meta = $('meta'); meta.textContent = '';
  row(meta, 'key', state.key);
  row(meta, 'kind', f.kind);
  row(meta, 'pose', state.faunaState + (state.faunaState === 'air' ? ' · wing ' + state.faunaWing : state.faunaState === 'run' ? ' · stride ' + state.faunaWing : ''));
  row(meta, 'bearing', Math.round(state.heading) + '°');
  row(meta, 'viewpoint', (state.faunaEl ? (state.faunaEl > 0 ? '+' : '') + state.faunaEl.toFixed(2) + ' off the baked ' : 'as baked, ')
    + faunaEl(state.faunaState).toFixed(2) + ' rad');
  row(meta, 'mesh', 'fauna3d.js ' + f.kind + '/' + f.id);
  for (const id of ['bake', 'checks', 'diffimgs', 'diffnum'] ) $(id).textContent = '';
  drawFaunaSheet(f);
  const ed = $('editor'); ed.textContent = '';
  drawFaunaTuner(ed, f);
  $('scaleread').textContent = '';
}

// THE BAKE SHEET — every texture the game will hold, at the size it will hold it. It goes in the
// scales strip because that is where the Modelshop already puts "the same subject at sizes you do
// not choose", and because a rail with the real-size strip in it is the only honest way to judge a
// silhouette that draws at a dozen pixels.
function drawFaunaSheet(f) {
  const host = $('scales'); host.textContent = '';
  const fig = document.createElement('figure');
  const c = document.createElement('canvas');
  const cap = document.createElement('figcaption');
  cap.textContent = 'the bake sheet — every pose × bearing at ' + state.faunaUnit + ' px per model unit, and magnified ×4 beneath';
  fig.append(c, cap);
  host.append(fig);
  try { renderFaunaSheet(c, { ...f, unit: state.faunaUnit, night: state.night }); } catch (e) { cap.textContent = 'sheet threw: ' + e.message; }
  c.style.width = c.width + 'px';
}

function drawHud() {
  if (glNote) { $('hud').textContent = glNote; return; }
  const doc = editorDocFor(state.key);
  const sel = selectedSeg >= 0 && doc && doc.segs[selectedSeg];
  $('hud').textContent = sel
    ? 'seg #' + selectedSeg + ' ' + doc.segs[selectedSeg].kind + ' · ' + state.mode
      + ' — drag to ' + state.mode + ', Shift for height · Del removes · Esc deselects'
    : 'middle-drag to orbit · shift+middle or right-drag to pan · wheel to zoom' + (doc ? ' · click a piece to select it' : ' · read-only (a code arm)');
}

function drawScales() {
  const host = $('scales');
  if (host.childElementCount !== SCALES.length) {
    host.textContent = '';
    for (const [sf, sh] of SCALES) {
      const fig = document.createElement('figure');
      const c = document.createElement('canvas');
      c.width = 280; c.height = 180;
      const cap = document.createElement('figcaption');
      cap.textContent = 'fh x' + sf + '  h x' + sh + (sf === 2 && sh === 3 ? '  (verify)' : '');
      fig.append(c, cap);
      host.append(fig);
    }
  }
  SCALES.forEach(([sf, sh], i) => {
    const c = host.children[i].querySelector('canvas');
    try {
      const top = roofOf(modelOf(state.key), BASIS.fh * sf, BASIS.h * sh);
      // Each thumbnail solves its own fit, so the strip compares SHAPES rather than sizes.
      const f = previewFit({ halfW: BASIS.fh * sf * 1.3, height: top, baseH: 0 }, c.width, c.height, 0.74);
      renderModelPreview(c, previewOpts({ fh: BASIS.fh * sf, h: BASIS.h * sh, dist: f.dist, eyeH: f.eyeH, panX: 0, panY: 0, wire: false }));
    } catch { /* the main viewport already reports the throw, in full */ }
  });
}

// ── THE VEHICLE TUNER ────────────────────────────────────────────
// Five airframes and the hulls are generated from a row of plain numbers, so those can be reshaped
// here. The trucks were rows too until their builder retired; they're mesh files in the mesh editor. The rest — the Mayfly, the Cub, both helis, the wreck — are hand-authored
// meshes with no row, and the panel says so rather than showing an empty form.
//
// A change is live at once and SAVED on request. setVehicleParams writes into the running module
// so the viewport answers immediately; Save writes content/vehicle_models/<kind>_<id>.json and
// re-bakes, which is the same two steps a building model takes and for the same reason — the
// module the renderer imports must never disagree with the file the repo holds.
//
// ⚠ THE FILE IS THE WHOLE ROW, never the patch. A row is small and complete, and a file that said
// only what differs would need a base to differ FROM, which is the FW_DEFAULT spread the format
// deliberately resolved away.
//
// Only the SCALARS are exposed. A row also carries lists and sub-objects — engine stations, the
// glazing spec, the canopy — and a text box over a nested object is a way to paste in something
// that throws inside the mesh builder three frames later.
const vehPatch = new Map();          // '<kind>/<id>' -> the fields changed from the shipping row
// What the last save said. It is state rather than a line appended to the panel because saving
// redraws the panel, and a message appended to the old one is gone before it can be read.
let vehSaveMsg = '';
const vehRowOf = (v) => (VEHICLE_PARAM_TABLE[v.cls] ? { kind: VEHICLE_PARAM_TABLE[v.cls], id: v.cls } : null);

function applyVehPatch(ref) {
  const key = ref.kind + '/' + ref.id;
  const patch = vehPatch.get(key);
  setVehicleParams(ref.kind, ref.id, patch && Object.keys(patch).length ? patch : null);
  draw();
}

// ⚠ ONLY THE SCALARS ARE EXPOSED, and that rule is shared rather than restated. A row may also
// carry lists and sub-objects — engine stations, a canopy spec — and a text box over a nested
// object is a way to paste in something that throws inside a mesh builder three frames later. The
// COLOURS are the one string that gets a real widget, because a colour typed as text is the
// #rrggbb trap the fauna schema exists to close.
const isHex = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

function scalarFields(host, base, patch, commit) {
  const keys = Object.keys(base)
    .filter((k) => typeof base[k] === 'number' || typeof base[k] === 'boolean' || isHex(base[k]))
    .sort();
  for (const k of keys) {
    const cur = k in patch ? patch[k] : base[k];
    const d = document.createElement('div'); d.className = 'fld';
    const lab = document.createElement('label'); lab.textContent = k; lab.style.flex = '0 0 74px';
    lab.title = 'ships as ' + base[k];
    const inp = document.createElement('input');
    if (typeof base[k] === 'boolean') {
      inp.type = 'checkbox'; inp.checked = !!cur; inp.style.flex = '0 0 auto';
    } else if (isHex(base[k])) {
      inp.type = 'color'; inp.value = String(cur); inp.style.flex = '0 0 auto';
    } else {
      inp.type = 'number'; inp.step = '0.005'; inp.value = String(cur);
    }
    if (k in patch) inp.classList.add('warn');
    inp.onchange = () => {
      const val = inp.type === 'checkbox' ? inp.checked : inp.type === 'color' ? inp.value : Number(inp.value);
      if (inp.type === 'number' && !Number.isFinite(val)) return;
      commit(k, val);
    };
    // A colour picker fires continuously while it is open, and waiting for `change` means dragging
    // a hue slider against a preview that does not move.
    if (inp.type === 'color') inp.oninput = inp.onchange;
    d.append(lab, inp); host.append(d);
  }
}

function drawVehicleTuner(host, v) {
  const ref = vehRowOf(v);
  const note = document.createElement('div'); note.className = 'dim';
  if (!ref) {
    note.textContent = 'This mesh is hand-authored in aircraft3d.js rather than generated from a parameter row, so there is nothing here to tune. The five fixed-wing classes and the hulls are.';
    host.append(note); return;
  }
  const base = vehicleParamBase(ref.kind, ref.id) || {};
  const patch = vehPatch.get(ref.kind + '/' + ref.id) || {};
  note.textContent = 'Tuning ' + ref.kind + '/' + ref.id + ' — Save writes content/vehicle_models/' + ref.kind + '_' + ref.id + '.json and re-bakes.';
  host.append(note);

  scalarFields(host, base, patch, (k, val) => {
    const p = { ...(vehPatch.get(ref.kind + '/' + ref.id) || {}) };
    // Back to the shipping value is a DELETION, not a patch that happens to match — otherwise
    // the field stays flagged as changed and Reset has something to undo that is not a change.
    if (val === base[k]) delete p[k]; else p[k] = val;
    vehPatch.set(ref.kind + '/' + ref.id, p);
    applyVehPatch(ref);
  });

  const changed = Object.keys(patch).length;
  const bar = document.createElement('div'); bar.className = 'row'; bar.style.marginTop = '6px';
  const b = document.createElement('button'); b.textContent = 'Reset this row';
  b.disabled = !changed;
  b.onclick = () => { vehPatch.delete(ref.kind + '/' + ref.id); applyVehPatch(ref); };
  const all = document.createElement('button'); all.textContent = 'Reset all vehicles';
  all.onclick = () => { vehPatch.clear(); clearVehicleParams(); draw(); };
  const save = document.createElement('button'); save.textContent = 'Save row';
  save.disabled = !changed;
  save.onclick = () => saveVehicleRow(ref);
  bar.append(b, save, all); host.append(bar);
  const n = document.createElement('div'); n.className = 'dim';
  n.textContent = changed ? changed + ' field(s) changed from the shipping row' : 'unchanged';
  host.append(n);
  if (vehSaveMsg) {
    const m = document.createElement('div'); m.className = 'dim'; m.textContent = vehSaveMsg; host.append(m);
  }
}

// ── THE FAUNA TUNER ──────────────────────────────────────────────────────────
// The same shape as the vehicle tuner above and for the same reasons — live on edit, saved on
// request, the whole row posted rather than the patch — with the pose controls in front of it,
// because which pose you are looking at is the first thing you want to change and the last thing
// that should require a trip to the viewport.
const faunaPatch = new Map();        // '<kind>/<id>' -> the fields changed from the shipping row
let faunaSaveMsg = '';

function applyFaunaPatch(ref) {
  const patch = faunaPatch.get(ref.kind + '/' + ref.id);
  setFaunaParams(ref.kind, ref.id, patch && Object.keys(patch).length ? patch : null);
  draw();
}

function drawFaunaTuner(host, f) {
  const ref = { kind: f.kind, id: f.id };

  const poses = document.createElement('div'); poses.className = 'row'; poses.style.flexWrap = 'wrap';
  // A hound's poses are not a bird's (standing, lying, four gallop shapes), so a pose left over from
  // the last subject that this one hasn't got is put back to standing.
  const kindPoses = faunaPosesFor(f.kind);
  if (!kindPoses.some((p) => p.state === state.faunaState)) { state.faunaState = 'walk'; state.faunaWing = 0; }
  for (const p of kindPoses) {
    const b = document.createElement('button');
    b.textContent = p.state === 'air' || p.state === 'run' ? p.state + ' ' + p.wing : p.state;
    b.classList.toggle('on', state.faunaState === p.state && ((p.state !== 'air' && p.state !== 'run') || state.faunaWing === p.wing));
    b.onclick = () => { state.faunaState = p.state; state.faunaWing = p.wing; draw(); };
    poses.append(b);
  }
  host.append(poses);

  const uRow = document.createElement('div'); uRow.className = 'fld';
  const uLab = document.createElement('label'); uLab.textContent = 'bake px/unit'; uLab.style.flex = '0 0 74px';
  uLab.title = 'the renderer\'s own size constant — this is the number the goose will actually draw at';
  const u = document.createElement('input');
  u.type = 'range'; u.min = '4'; u.max = '40'; u.step = '1'; u.value = String(state.faunaUnit);
  u.oninput = () => { state.faunaUnit = Number(u.value); draw(); };
  uRow.append(uLab, u); host.append(uRow);

  const base = faunaParamBase(ref.kind, ref.id) || {};
  const patch = faunaPatch.get(ref.kind + '/' + ref.id) || {};
  const note = document.createElement('div'); note.className = 'dim';
  note.textContent = 'Tuning ' + ref.kind + '/' + ref.id + ' — Save writes content/fauna_models/' + ref.kind + '_' + ref.id + '.json and re-bakes.';
  host.append(note);

  scalarFields(host, base, patch, (k, val) => {
    const p = { ...(faunaPatch.get(ref.kind + '/' + ref.id) || {}) };
    if (val === base[k]) delete p[k]; else p[k] = val;
    faunaPatch.set(ref.kind + '/' + ref.id, p);
    applyFaunaPatch(ref);
  });

  const changed = Object.keys(patch).length;
  const bar = document.createElement('div'); bar.className = 'row'; bar.style.marginTop = '6px';
  const reset = document.createElement('button'); reset.textContent = 'Reset this row';
  reset.disabled = !changed;
  reset.onclick = () => { faunaPatch.delete(ref.kind + '/' + ref.id); applyFaunaPatch(ref); };
  const all = document.createElement('button'); all.textContent = 'Reset all fauna';
  all.onclick = () => { faunaPatch.clear(); clearFaunaParams(); draw(); };
  const save = document.createElement('button'); save.textContent = 'Save row';
  save.disabled = !changed;
  save.onclick = () => saveFaunaRow(ref);
  bar.append(reset, save, all); host.append(bar);
  const n = document.createElement('div'); n.className = 'dim';
  n.textContent = changed ? changed + ' field(s) changed from the shipping row' : 'unchanged';
  host.append(n);
  if (faunaSaveMsg) { const m = document.createElement('div'); m.className = 'dim'; m.textContent = faunaSaveMsg; host.append(m); }
}

async function saveFaunaRow(ref) {
  const base = faunaParamBase(ref.kind, ref.id) || {};
  const patch = faunaPatch.get(ref.kind + '/' + ref.id) || {};
  const doc = { id: ref.id, kind: ref.kind, params: { ...base, ...patch } };
  faunaSaveMsg = 'saving…'; draw();
  try {
    const r = await fetch('/api/fauna', {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ doc }),
    });
    const j = await r.json();
    if (!r.ok) { faunaSaveMsg = (j.errors || [r.statusText]).join(' · '); draw(); return; }
    // ⚠ THE PATCH IS KEPT, NOT CLEARED — the same trap the vehicle save records. This page
    // imported the baked module once, so faunaParamBase still hands back what was baked at load.
    faunaSaveMsg = 'saved to content/fauna_models/' + j.file + ' and re-baked — reload to make it the baseline';
    draw();
  } catch (e) {
    faunaSaveMsg = 'save failed: ' + e.message; draw();
  }
}

// The row as it stands, posted whole. The server derives the filename from it, validates with the
// same validator the bake runs, and rolls the write back if the re-bake refuses it — so a refusal
// here is a message, never a half-written content directory.
async function saveVehicleRow(ref) {
  const base = vehicleParamBase(ref.kind, ref.id) || {};
  const patch = vehPatch.get(ref.kind + '/' + ref.id) || {};
  const doc = { id: ref.id, kind: ref.kind, params: { ...base, ...patch } };
  vehSaveMsg = 'saving…'; draw();
  try {
    const r = await fetch('/api/vehicles', {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ doc }),
    });
    const j = await r.json();
    if (!r.ok) { vehSaveMsg = (j.errors || [r.statusText]).join(' · '); draw(); return; }
    // ⚠ THE PATCH IS KEPT, NOT CLEARED. This page imported the baked module once, so
    // vehicleParamBase still hands back the values that were baked when it loaded. Clearing the
    // patch would show those old numbers under a mesh built from the new ones, which is the tool
    // disagreeing with itself; the fields stay flagged until a reload makes the file the baseline.
    vehSaveMsg = 'saved to content/vehicle_models/' + j.file + ' and re-baked — reload to make it the baseline';
    draw();
  } catch (e) {
    vehSaveMsg = 'save failed: ' + e.message; draw();
  }
}

// ── the readouts ────────────────────────────────────────────────────────────
function row(host, label, value, cls) {
  const d = document.createElement('div');
  d.className = 'row';
  const b = document.createElement('b'); b.textContent = label;
  const v = document.createElement('span'); v.textContent = value; if (cls) v.className = cls;
  d.append(b, v); host.append(d);
}

function fmtErr(m) {
  try {
    const e = shapeLinearityError(m, state.seed);
    if (e == null) return { ok: true, text: 'clean' };
    return { ok: false, text: typeof e === 'number' ? e.toExponential(1) : JSON.stringify(e).slice(0, 120) };
  } catch (err) { return { ok: false, text: err.message }; }
}

function renderSidebar() {
  const m = modelOf(state.key);
  const meta = $('meta'); meta.textContent = '';
  const segs = shapeForModel(m, state.seed);
  row(meta, 'key', state.key);
  row(meta, 'type', m?.type || '?');
  row(meta, 'family', familyOf(state.key, m));
  row(meta, 'palette', m?.pal || '—');
  row(meta, 'segments', segs ? String(segs.length) : 'capture failed', segs ? '' : 'err');
  row(meta, 'spars', segs?.spars ? String(segs.spars.length) : '0');
  if (segs?.length) {
    let top = 0;
    const sc = scale();
    for (const s of segs) top = Math.max(top, s.z1[0] * sc.fh + s.z1[1] * sc.h + s.z1[2]);
    row(meta, 'roof', (top / Math.max(1e-6, sc.h)).toFixed(2) + ' x h');
  }
  const cost = shapeAdornCost(m, state.tier, state.night);
  row(meta, 'adorn cost', cost.grads + ' grads · ' + cost.blurs + ' blurs', cost.grads + cost.blurs > 30 ? 'warn' : '');

  const bake = $('bake'); bake.textContent = '';
  const kept = shapeWireList(m, 9);
  const spars = segs?.spars?.length ?? 0;
  row(bake, 'kept', kept.length + ' of ' + (segs?.length ?? 0) + (spars ? ' mass + ' + spars + ' spar' : ''));
  const ol = document.createElement('ol');
  for (const s of kept) {
    const li = document.createElement('li');
    li.textContent = (s.kind || 'box') + (s.tall ? ' · tall' : '') + (s.front ? ' · front' : '');
    ol.append(li);
  }
  bake.append(ol);

  const checks = $('checks'); checks.textContent = '';
  const warns = shapeConstantWarnings(m, state.seed) || [];
  const lin = fmtErr(m);
  row(checks, 'affine', lin.ok ? 'clean' : lin.text, lin.ok ? '' : 'err');
  row(checks, 'seed variant', shapeIsSeedVariant(m) ? 'yes' : 'no');
  row(checks, 'constant terms', warns.length ? String(warns.length) : 'none', warns.length ? 'warn' : '');
  for (const w of warns.slice(0, 8)) {
    const d = document.createElement('div');
    d.className = 'warn';
    d.textContent = '· ' + (typeof w === 'string' ? w : JSON.stringify(w));
    checks.append(d);
  }
}

// ── selection, and the transform gizmo ──────────────────────────────────────
const HIT_PX = 34;
const AUTH_ZERO = [0, 0, 0];

function segScreenPoints() {
  // Neither a vehicle nor an animal has a capture, so neither has a piece to pick.
  if (!isAuthoredMass(state.key)) return [];
  const doc = editorDocFor(state.key);
  const m = modelOf(state.key);
  if (!doc || !m || !lastCam) return [];
  const { cam, dx, dy } = lastCam;
  const th = Math.atan2(-state.E[0], state.E[1]), ct = Math.cos(th), st = Math.sin(th);
  const sc = scale();
  const V = (p) => (p ? p[0] * sc.fh + p[1] * sc.h + p[2] : 0);
  return m.segs.map((s, i) => {
    const lx = V(s.cx || AUTH_ZERO), ly = V(s.cy || AUTH_ZERO);
    const wx = dx + lx * ct - ly * st, wy = dy + lx * st + ly * ct;
    const p = cam.proj(wx, wy, (V(s.z0) + V(s.z1)) / 2);
    return { i, p };
  }).filter((r) => r.p.f > 0.2);
}

// Screen delta → model-local delta at the depth of the piece you grabbed. Lateral is a
// real perspective divide; forward reuses the same scale, which is an approximation and
// the right one — it makes the drag feel linear, and the field beside it shows the truth.
//
// ⚠ It must undo the ENTRANCE ROTATION. Segment coordinates are model-local and the model
// is turned to face its entrance, so a screen-right drag is only world-right when the
// facing is north. Without the inverse the piece walks off at an angle to the mouse.
function dragToLocal(dsx, dsy, f) {
  const per = f / lastCam.cam.FL;
  const worldSide = dsx * per, worldFwd = dsy * per;
  const hd = state.heading * Math.PI / 180, sh = Math.sin(hd), ch = Math.cos(hd);
  const wx = worldSide * ch + worldFwd * sh, wy = worldSide * sh - worldFwd * ch;
  const th = Math.atan2(-state.E[0], state.E[1]), ct = Math.cos(th), st = Math.sin(th);
  const lx = wx * ct + wy * st, ly = -wx * st + wy * ct;
  const k = BASIS.fh / Math.max(1e-6, scale().fh);
  return [lx * k, ly * k];
}

const snap = (v) => Math.round(v * 100) / 100;

// The three transforms, on the fields the schema actually has. Shift is the vertical
// modifier throughout, which is the one convention worth being consistent about: there is
// no depth cue in this projection, so height can never be a free drag.
function applyTransform(seg, start, dsx, dsy, f, shift) {
  const [dlx, dly] = dragToLocal(dsx, dsy, f);
  const vScale = (BASIS.h / Math.max(1e-6, scale().h)) * (f / lastCam.cam.FL);
  if (state.mode === 'move') {
    if (shift) {
      // Move the piece bodily up or down: both ends together, so its height is unchanged.
      const dz = snap(-dsy * vScale);
      seg.z0 = snap(start.z0 + dz);
      seg.z1 = snap(start.z1 + dz);
    } else {
      seg.cx = snap(start.cx + dlx);
      seg.cy = snap(start.cy + dly);
    }
  } else if (state.mode === 'scale') {
    if (shift) {
      // Grow from the base, which is what a building does.
      seg.z1 = snap(Math.max(start.z0 + 0.02, start.z1 - dsy * vScale));
    } else {
      const k = Math.max(0.05, 1 + dsx / 220);
      if (seg.kind === 'drum') {
        seg.rb = snap(Math.max(0.01, start.rb * k));
        if (start.rt != null) seg.rt = snap(Math.max(0.005, start.rt * k));
      } else {
        seg.hw = snap(Math.max(0.02, start.hw * k));
        if (start.fd != null) seg.fd = snap(Math.max(0.02, start.fd * k));
      }
    }
  } else if (state.mode === 'rotate') {
    // Radians, because that is what draw3DBoxAt's yaw argument is. A drum has no yaw —
    // it is a solid of revolution, so the field would be authored and never read.
    if (seg.kind !== 'drum') seg.yaw = Number((((start.yaw || 0) + dsx / 160)).toFixed(3));
  }
}

function initViewport() {
  const view = $('view');
  let act = null;   // { kind:'orbit'|'pan'|'edit', ... }

  // Where the camera is in SPHERICAL terms about the subject, captured at grab time. An orbit
  // moves on this sphere; a drag that changed eye and distance separately is a crane, not an
  // orbit. See the note on orbitTo below.
  const orbitGrab = (sx, sy, k, locked) => {
    const b = currentBounds();
    const zMid = (b.baseH || 0) + b.height / 2;
    const dz = state.eye - zMid;
    return {
      kind: 'orbit', locked, sx, sy, k, heading: state.heading, zMid,
      radius: Math.max(0.2, Math.hypot(state.dist, dz)),
      elev: Math.atan2(dz, Math.max(0.05, state.dist)),
      faunaEl: state.faunaEl,
      // Solved once per grab rather than per frame: the subject does not change size mid-drag,
      // and re-solving it under the mouse would make the floor itself move.
      minDist: MIN_DEPTH,
    };
  };

  const local = (ev) => {
    const r = view.getBoundingClientRect();
    const k = view.width / Math.max(1, r.width);
    return [(ev.clientX - r.left) * k, (ev.clientY - r.top) * k, k];
  };

  view.addEventListener('contextmenu', (ev) => ev.preventDefault());

  view.addEventListener('mousedown', (ev) => {
    const [sx, sy, k] = local(ev);
    // MIDDLE BUTTON ORBITS, which is the convention every 3-D editor has trained people in,
    // and it orbits LOCKED: the model stays pinned at the centre of the picture however far
    // round or up you go. Shift+middle pans, as it does in Blender; the right button pans
    // too, because muscle memory differs and it costs nothing.
    if (ev.button === 1 && !ev.shiftKey) {
      ev.preventDefault();
      act = orbitGrab(sx, sy, k, true);
      view.classList.add('grabbing');
      return;
    }
    if (ev.button === 1 || ev.button === 2) {
      ev.preventDefault();
      act = { kind: 'pan', sx, sy, k, panX: state.panX, panY: state.panY };
      view.classList.add('grabbing');
      return;
    }
    if (ev.button !== 0) return;

    // A mesh subject: a click on a part selects it; anywhere else orbits.
    if (isVehicle(state.key) && meshIdOfSubject(entryOf(state.key).vehicle)) {
      if (meshPickAt(sx, sy, ev.altKey)) { draw(); return; }
      act = orbitGrab(sx, sy, k, true);
      view.classList.add('grabbing');
      return;
    }
    // A hit on a piece begins a transform; empty space begins an orbit. That is the one
    // rule that makes a single mouse button enough for both.
    let best = null;
    for (const { i, p } of segScreenPoints()) {
      const d = Math.hypot(p.sx - sx, p.sy - sy);
      if (d < HIT_PX * k && (!best || d < best.d)) best = { i, d, f: p.f };
    }
    const doc = editorDocFor(state.key);
    if (best && doc) {
      selectedSeg = best.i;
      // One snapshot taken at grab time; the drag's own writes coalesce into that single
      // step, so Ctrl+Z puts the piece back where you picked it up rather than a pixel left.
      pushUndoFor(state.key, 'gizmo');
      const s = doc.segs[best.i];
      act = {
        kind: 'edit', i: best.i, f: best.f, sx, sy, k,
        start: { cx: s.cx || 0, cy: s.cy || 0, z0: s.z0 || 0, z1: s.z1 || 0, hw: s.hw || 0.2, fd: s.fd, rb: s.rb || 0.1, rt: s.rt, yaw: s.yaw || 0 },
      };
      draw();
      return;
    }
    if (best) { selectedSeg = best.i; draw(); return; }   // a code arm: select, cannot edit
    // An empty-space drag orbits the same way the middle button does, locked included. It used
    // to be the unlocked version, which with a real orbit would slide the model off the frame
    // as the camera rose — the thing locking exists to stop.
    act = orbitGrab(sx, sy, k, true);
    view.classList.add('grabbing');
  });

  addEventListener('mousemove', (ev) => {
    if (!act) return;
    const r = view.getBoundingClientRect();
    const sx = (ev.clientX - r.left) * act.k, sy = (ev.clientY - r.top) * act.k;
    const dsx = sx - act.sx, dsy = sy - act.sy;

    if (act.kind === 'orbit') {
      state.heading = (act.heading + dsx * 0.35 + 360000) % 360;
      // An animal has no camera to orbit — it is painted straight — so the same drag means the
      // same two things by the shortest route: sideways turns the subject, vertically it lifts the
      // viewpoint off the one the pose bakes from. Clamped well short of overhead, because a plan
      // view of a bird is not a picture any seat in this game can produce.
      if (isFauna(state.key)) {
        state.faunaEl = Math.max(-0.7, Math.min(0.9, (act.faunaEl ?? 0) - dsy * 0.004));
        draw();
        return;
      }
      // ⚠ VERTICAL DRAG MOVES ON THE SPHERE, never up a line. Raising the eye while holding the
      // distance is a CRANE: the camera climbs and the subject stays as far away in plan, so it
      // flattens and slides rather than turning under you. The orbit holds the RADIUS about the
      // subject's own mid-height, and the camera is AIMED with the pitch term — so the arc is
      // free, over the roof and down under the belly, and nothing shears on the way.
      //
      // It stops just short of the poles rather than at them: straight down is a fine picture, but
      // at the pole every heading projects the same one, so a drag through it flips the model end
      // for end under the mouse.
      const elev = Math.max(-POLE, Math.min(POLE, act.elev - dsy * 0.004));
      state.dist = Math.max(act.minDist, Math.abs(act.radius * Math.cos(elev)));
      // ⚠ The eye may go BELOW the ground here, and that is right for a model viewer — you look up
      // at a building from under the pavement. It is the one place this camera is deliberately not
      // the sim's, where the floor under the eye height is what stops the terrain collapsing.
      state.eye = act.zMid + act.radius * Math.sin(elev);
      aimAtModel();
      draw();
      return;
    }
    if (act.kind === 'pan') {
      state.panX = act.panX - dsx * 0.006 * state.dist;
      state.panY = act.panY + dsy;
      draw();
      return;
    }
    const doc = editorDocFor(state.key);
    if (!doc) return;
    applyTransform(doc.segs[act.i], act.start, dsx, dsy, act.f, ev.shiftKey);
    markDirty();
    invalidateEdit(state.key);
    draw();
  });

  addEventListener('mouseup', () => { act = null; view.classList.remove('grabbing'); });
  // The projected pieces and the live drag, for driving this viewport from a console or a
  // test. It is also the thing that explains a hit test which "does not work": in a hidden
  // or zero-sized pane the canvas collapses to 1x1 and every point projects to the origin,
  // which looks exactly like broken selection code and is not.
  window.__msDebug = () => ({
    mode: state.mode,
    // The camera as three numbers, so an orbit can be checked as arithmetic rather than
    // by eye: a drag that holds the radius is an orbit, one that does not is a crane.
    cam: { heading: state.heading, dist: state.dist, eye: state.eye, pitch: state.pitch, panY: state.panY },
    act: act && { kind: act.kind, i: act.i },
    hasDoc: !!editorDocFor(state.key),
    hasCam: !!lastCam,
    canvas: [view.width, view.height],
    pts: segScreenPoints().map((r) => ({ i: r.i, sx: Math.round(r.p.sx), sy: Math.round(r.p.sy) })),
  });

  view.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    // Multiplicative, so a step feels the same close up and far away.
    state.dist = Math.max(1.2, Math.min(90, state.dist * (ev.deltaY > 0 ? 1.12 : 1 / 1.12)));
    draw();
  }, { passive: false });
}

function paintSelection() {
  if (selectedSeg < 0 || !lastCam) return;
  const hit = segScreenPoints().find((r) => r.i === selectedSeg);
  if (!hit) return;
  const ctx = $('view').getContext('2d');
  ctx.save();
  ctx.strokeStyle = '#6fd3ff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(hit.p.sx, hit.p.sy, 14, 0, 7); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(hit.p.sx - 22, hit.p.sy); ctx.lineTo(hit.p.sx - 16, hit.p.sy);
  ctx.moveTo(hit.p.sx + 16, hit.p.sy); ctx.lineTo(hit.p.sx + 22, hit.p.sy);
  ctx.stroke();
  ctx.restore();
}

// ── the difference view ─────────────────────────────────────────────────────
// modeldiff.mjs compares DRAWING OPERATIONS, because a pixel diff in node needs a native
// canvas. That over-reports by construction — two paths in a different order make the same
// picture and a different trace — so this is where the question is actually settled, in
// real pixels, amplified because an unamplified delta of four levels is invisible on a
// dark building and that is exactly the size of mistake a port makes.
const DIFF_GAIN = 6, DIFF_W = 300, DIFF_H = 200;

function diffCanvases() {
  const host = $('diffimgs');
  if (host.childElementCount !== 3) {
    host.textContent = '';
    for (const cap of ['this', 'that', 'diff x' + DIFF_GAIN]) {
      const fig = document.createElement('figure');
      const c = document.createElement('canvas'); c.width = DIFF_W; c.height = DIFF_H;
      const f = document.createElement('figcaption'); f.textContent = cap;
      fig.append(c, f); host.append(fig);
    }
  }
  return [...host.querySelectorAll('canvas')];
}

function renderDiff() {
  const num = $('diffnum'); num.textContent = '';
  const other = modelOf($('cmp').value);
  if (!other) { $('diffimgs').textContent = ''; return; }
  const [ca, cb, cd] = diffCanvases();
  const opts = { ...previewOpts(), wire: false };
  renderModelPreview(ca, opts);
  renderModelPreview(cb, { ...opts, m: other });
  const A = ca.getContext('2d').getImageData(0, 0, DIFF_W, DIFF_H);
  const B = cb.getContext('2d').getImageData(0, 0, DIFF_W, DIFF_H);
  const D = cd.getContext('2d').createImageData(DIFF_W, DIFF_H);
  let differing = 0, worst = 0, total = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    let m = 0;
    for (let k = 0; k < 3; k++) {
      const d = Math.abs(A.data[i + k] - B.data[i + k]);
      if (d > m) m = d;
      D.data[i + k] = Math.min(255, d * DIFF_GAIN);
      total += d;
    }
    D.data[i + 3] = 255;
    if (m) { differing++; if (m > worst) worst = m; }
  }
  cd.getContext('2d').putImageData(D, 0, 0);
  const px = DIFF_W * DIFF_H;
  row(num, 'pixels differing', (100 * differing / px).toFixed(2) + '%', differing ? 'warn' : '');
  row(num, 'worst channel', String(worst), worst > 24 ? 'warn' : '');
  row(num, 'mean delta', (total / (px * 3)).toFixed(3));
  if (!differing) num.append(Object.assign(document.createElement('div'), { textContent: 'identical at this camera' }));
}

function fillCompare() {
  const sel = $('cmp'), keep = sel.value;
  sel.textContent = '';
  const none = document.createElement('option'); none.value = ''; none.textContent = '— compare with —';
  sel.append(none);
  for (const r of MODELS) {
    if (r.key === state.key) continue;
    const o = document.createElement('option'); o.value = r.key; o.textContent = r.key;
    sel.append(o);
  }
  sel.value = keep;
}

// ── controls ────────────────────────────────────────────────────────────────
const bindRange = (id, key) => {
  const el = $(id);
  if (!el) return;
  el.value = state[key];
  el.oninput = () => { state[key] = Number(el.value); draw(); };
};
bindRange('seed', 'seed'); bindRange('night', 'night');
{
  const el = $('floors'); el.value = state.floors;
  el.oninput = () => { state.floors = Number(el.value); preset(state.preset); };
}
$('facing').onchange = () => { state.E = $('facing').value.split(',').map(Number); draw(); };
$('cmp').onchange = () => renderDiff();
$('wire').onclick = () => { state.wire = !state.wire; $('wire').classList.toggle('on', state.wire); draw(); };
// The spike, behind a switch that says what it is. Absent entirely where WebGL2 is not there,
// rather than present and broken.
function setGl(on) {
  state.gl = !!on && glAvailable();
  $('gl').classList.toggle('on', state.gl);
  if (!state.gl) glHide();
  draw();
}
$('gl').onclick = () => setGl(!state.gl);
function setGrey(on) {
  state.grey = !!on;
  try { localStorage.setItem('ms_grey', state.grey ? '1' : '0'); } catch { /* per-browser convenience */ }
  $('grey').classList.toggle('on', state.grey);
  draw();
}
$('grey').onclick = () => setGrey(!state.grey);
$('grey').classList.toggle('on', state.grey);
if (!glAvailable()) { $('gl').disabled = true; $('gl').title = 'this browser has no WebGL2'; }

function setMode(mode) {
  state.mode = mode;
  refreshToolbox();
  for (const m of ['move', 'scale', 'rotate']) $('mode-' + m).classList.toggle('on', m === mode);
  draw();
}
$('mode-move').onclick = () => setMode('move');
$('mode-scale').onclick = () => setMode('scale');
$('mode-rotate').onclick = () => setMode('rotate');

// THE TWO PRESETS, and why the second is not a nicety. ADORN_NEAR exists for a truck cab
// at eye height 0 and a cockpit almost never sees it — so authoring only from a cockpit is
// exactly how near-tier detail ships broken. The cab preset is the only way to look at it.
function preset(which) {
  if (isFauna(state.key)) {
    // There is no camera to place. Framing an animal means going back to the viewpoint its pose
    // is actually baked from, which is the only one a player ever sees it at.
    state.faunaEl = 0;
    draw();
    return;
  }
  if (isVehicle(state.key)) {
    // ⚠ A VEHICLE IS SCALED UP, NOT APPROACHED. These meshes are authored to read as a
    // contact seen from an aeroplane — a rig stands about 0.05 tiles tall — so no camera
    // distance makes one fill a screen; the projection's own near clamp stops you first.
    // The preview therefore picks a sizeMul that gives the model a sensible world size and
    // frames THAT. Its real size is still what the sim uses; only the preview is scaled.
    const v = entryOf(state.key).vehicle;
    const b = vehicleBounds(v.cls, !!v.armed, v.variant);
    state.vehSizeMul = 1.2 / b.height;
    // ⚠ Padded, because the PAINTED craft is bigger than its face list: the prop disc, the
    // lamp glows and the ground shadow are all drawn outside the vertices vehicleBounds can
    // see. Measured rather than guessed — at an unpadded fit six of ten classes spilled past
    // the frame while the three smallest sat correctly at ~0.7.
    const VEH_PAINT_PAD = 1.45;
    const f = frameAt({ halfW: b.halfW * state.vehSizeMul * VEH_PAINT_PAD, height: 1.2 * VEH_PAINT_PAD, baseH: b.baseH * state.vehSizeMul }, which);
    state.dist = f.dist; state.eye = f.eye; state.tier = f.tier;
    state.preset = which; state.panX = 0; state.panY = 0;
    aimAtModel();
    $('preset-cab').classList.toggle('on', which === 'cab');
    $('preset-cockpit').classList.toggle('on', which !== 'cab');
    draw();
    return;
  }
  const sc = scale();
  const f = frameAt(buildingBounds(modelOf(state.key)), which);
  $('scaleread').textContent = 'fh ' + sc.fh.toFixed(3) + ' · h ' + sc.h.toFixed(3);
  state.dist = Math.round(f.dist * 2) / 2;
  state.eye = Math.round(f.eye * 10) / 10;
  state.tier = f.tier;
  state.preset = which;
  state.panX = 0; state.panY = 0;
  aimAtModel();
  $('preset-cab').classList.toggle('on', which === 'cab');
  $('preset-cockpit').classList.toggle('on', which !== 'cab');
  draw();
}
$('preset-cockpit').onclick = () => preset('cockpit');
$('preset-cab').onclick = () => preset('cab');
$('frame').onclick = () => preset(state.preset);

$('open').onclick = () => { renderBrowser($('search').value); $('browserdlg').showModal(); $('search').select(); };
$('bclose').onclick = () => $('browserdlg').close();
$('search').oninput = () => renderBrowser($('search').value);
try { $('offmap').checked = localStorage.getItem('ms_offmap') === '1'; } catch { /* per-browser convenience */ }
$('offmap').onchange = () => {
  try { localStorage.setItem('ms_offmap', $('offmap').checked ? '1' : '0'); } catch { /* per-browser convenience */ }
  renderBrowser($('search').value);
};
$('tools-open').onclick = () => openToolPicker();
// The palette is a live panel, so it has to be told when the thing it describes changes: a
// different model can make the add-mass tools legal or not, and a mode change lights a button.
initToolbox(() => {});
// The picker reaches back for these three rather than importing app state, which would be
// a module cycle: it needs the live mode, a way to set it, and a way to repaint after adding.
window.__msMode = () => state.mode;
window.__msSetMode = (m) => setMode(m);
window.__msRedraw = () => { invalidateEdit(state.key); draw(); };
$('palclose').onclick = () => $('paldlg').close();
$('palsearch').oninput = () => renderPalette($('palsearch').value);

// ── SPIN ────────────────────────────────────────────────────────────────────
// Two rules, both learned the hard way.
//
// ⚠ THE HEADING COMES FROM THE CLOCK, NOT FROM A COUNTER. `heading += 0.6` per frame means the
// turntable's speed is whatever frame rate the model happens to render at — a shopfront spins
// several times faster than Halcyon, and a heavy model creeps. Derived from elapsed time it turns
// at 36°/s whatever the machine is doing, and a dropped frame is a skipped step rather than a slow
// one.
//
// ⚠ AND IT DOES NOT RIDE requestAnimationFrame ALONE. rAF stops being delivered whenever the page
// is not being composited — a background tab, an occluded window, a headless check — and the spin
// then stops dead with the button still lit, which is indistinguishable from it being broken. So a
// timer runs beside it and whichever arrives first advances the frame; `busy` keeps them from
// painting the same model twice over.
let spinTimer = 0, spinRaf = 0, spinBusy = false, spinFrom = 0, spinAt = 0;
const SPIN_DPS = 36;
function spinStep() {
  if (!state.spin || spinBusy) return;
  spinBusy = true;
  try {
    state.heading = (spinFrom + (performance.now() - spinAt) / 1000 * SPIN_DPS) % 360;
    paintViewport();
  } finally {
    spinBusy = false;
  }
  spinRaf = requestAnimationFrame(spinStep);
}
$('spin').onclick = () => {
  state.spin = !state.spin;
  $('spin').classList.toggle('on', state.spin);
  cancelAnimationFrame(spinRaf);
  clearInterval(spinTimer);
  if (!state.spin) return;
  spinFrom = state.heading; spinAt = performance.now();
  spinTimer = setInterval(spinStep, 33);
  spinRaf = requestAnimationFrame(spinStep);
};

// Keyboard, on the conventions a 3-D editor already trained everyone in. Ignored while a
// field has focus, or typing a palette name would rotate the building.
addEventListener('keydown', (ev) => {
  const t = ev.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
  // A mesh subject has its own undo, save and part keys; the camera keys below still apply.
  if (isVehicle(state.key) && meshIdOfSubject(entryOf(state.key).vehicle) && meshKeyDown(ev)) return;
  const doc = editorDocFor(state.key);
  const k = ev.key.toLowerCase();
  // Undo / redo, on the shortcuts everyone already has in their fingers.
  if ((ev.ctrlKey || ev.metaKey) && k === 'z') {
    ev.preventDefault();
    if (ev.shiftKey ? redo() : undo()) { invalidateEdit(state.key); draw(); }
    return;
  }
  if ((ev.ctrlKey || ev.metaKey) && k === 'y') {
    ev.preventDefault();
    if (redo()) { invalidateEdit(state.key); draw(); }
    return;
  }
  if (ev.ctrlKey || ev.metaKey) return;   // leave every other browser shortcut alone
  if (k === 'g') setMode('move');
  else if (k === 's') setMode('scale');
  else if (k === 'r') setMode('rotate');
  else if (k === 'f') preset(state.preset);
  else if (k === 'o') { ev.preventDefault(); $('open').click(); }
  else if (k === 't') { ev.preventDefault(); toggleToolbox(); }
  else if (k === 'g' && !ev.shiftKey) { ev.preventDefault(); setGl(!state.gl); }
  else if (k === 'b') { ev.preventDefault(); setGrey(!state.grey); }
  else if (k === 'escape') { selectedSeg = -1; draw(); }
  else if ((k === 'delete' || k === 'backspace') && doc && selectedSeg >= 0) {
    ev.preventDefault();
    pushUndoFor(state.key, 'delete');
    doc.segs.splice(selectedSeg, 1);
    selectedSeg = -1; markDirty(); invalidateEdit(state.key); draw();
  } else if (k === 'd' && doc && selectedSeg >= 0) {
    pushUndoFor(state.key, 'duplicate');
    doc.segs.splice(selectedSeg + 1, 0, JSON.parse(JSON.stringify(doc.segs[selectedSeg])));
    selectedSeg += 1; markDirty(); invalidateEdit(state.key); draw();
  } else return;
});

// MODELS is a snapshot taken at load, so a model created since then is editable and
// previewable but absent from the browser — which reads as it having vanished.
window.__msRegister = (key) => {
  if (MODELS.some((r) => r.key === key)) return;
  madeHere.add(key);
  if (DRAWN) DRAWN.byKey = null;   // a new named key can take a tile from its type
  MODELS.push({ key, m: editorRecordFor(key) });
  MODELS.sort((a, b) => a.key.localeCompare(b.key));
};
window.__msReselect = (key) => { window.__msRegister(key); select(key); };
// The seed the viewport is showing, so a fork captures the arm at the shape you are looking at
// rather than at a default the tool never draws.
window.__msSeed = () => state.seed;
window.__msUnregister = (key) => {
  const i = MODELS.findIndex((r) => r.key === key);
  if (i >= 0) MODELS.splice(i, 1);
  if (DRAWN) DRAWN.byKey = null;
  invalidateEdit(key);
  if (state.key === key) select(MODELS[0]?.key || null);
  else draw();
};
window.__msSelect = (i) => { selectedSeg = i; draw(); };
window.__msSelected = () => selectedSeg;
window.__msModel = (key) => MODELS.find((r) => r.key === key)?.m || null;

addEventListener('resize', () => { if (!state.spin) draw(); });

initViewport();
$('modelname').textContent = bare(state.key);
cabLink();
fillCompare();
preset('cockpit');
// The editor loads its documents after the first paint, so the inspector is usable
// immediately and a server that is not answering degrades to read-only rather than blank.
initEditor({ state, onChange: draw }).then(() => { invalidateEdit(state.key); draw(); })
  .catch((e) => { $('esave').className = 'err'; $('esave').textContent = 'no write path: ' + e.message; });
// The mesh files are read from disk rather than from the bake the page imported, so an edit made by
// hand (or by Claude) since the last bake is what the editor opens.
initMeshEditor({
  state, draw,
  entry: () => entryOf(state.key),
  subjectKeyFor: (id) => VEHICLES.find((e) => meshIdOfSubject(e.vehicle) === id)?.key || null,
}).then(() => draw()).catch((e) => console.warn('mesh editor:', e.message));

// The palette is filled LAST, after the window hooks it reads (__msMode) are assigned above.
// Rendering it earlier leaves the active tool unlit until the first mode change.
refreshToolbox();
