// ── WORLD FEED: WHAT EVERY 3D VIEW DRAWS, WHICHEVER VIEW IT IS ────────────────────────────────
//
// GLASS is drawn from five seats: the cockpit, the truck cab, the powerboat, the Echelon's helm
// and the free camera. Each has its own panel, its own server payload and its own message, and
// the world events below used to ride whichever one needed them first. A fireworks shell went to
// airborne aircraft only, so somebody standing under the show in a 3D view saw the sky flash and
// no shell; an AA battery's turret was drawn for the pilot seat and nobody else.
//
// So these are kept here by WORLD TILE, fed by the dispatcher whatever view is open, and read by
// the renderer, which resolves them against the view's own position each frame. A view written
// next year gets them for nothing.
//
// ⚠ NO IMPORTS BUT THE RULER, AND THAT IS A RULE. windshield.js imports this file, and the cold open
// and every `scripts/shapes/*` gate load windshield.js against a DOM stub with no session.
// world-scale.js is pure numbers, so it's the one exception.

import { KT_MS, MPH_MS, tileMph } from '../../../shared/world-scale.js';

const now0 = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ── FIREWORKS ────────────────────────────────────────────────────────────────
// One burst's life on screen: the shell's climb and the flower, the same 1.7 s the cockpit used.
export const FIREWORK_MS = 1700;
const BURSTS = [];
export function noteFirework(msg) {
  if (!msg || !Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
  BURSTS.push({ x: msg.x, y: msg.y, t0: now0(), rgb: Array.isArray(msg.rgb) ? msg.rgb : [255, 220, 120], seed: Math.random() * 100 });
  if (BURSTS.length > 24) BURSTS.splice(0, BURSTS.length - 24);
}
// The live bursts as offsets from (x, y), the view's own position, each with its 0..1 life. Null
// when there are none, which is every frame but a few seconds a show.
export function fireworksAround(x, y, now = now0()) {
  if (!BURSTS.length) return null;
  while (BURSTS.length && now - BURSTS[0].t0 >= FIREWORK_MS) BURSTS.shift();
  if (!BURSTS.length) return null;
  return BURSTS.map((b) => ({ dx: b.x - x, dy: b.y - y, t: (now - b.t0) / FIREWORK_MS, rgb: b.rgb, seed: b.seed }));
}

// ── AA BATTERIES ─────────────────────────────────────────────────────────────
// The map cell says what a battery was when the window was sent (`aa.s`); these say what it has
// done since. `s` is 1 manned, 2 under repair, 0 a ruin. `fire` is the last time it opened up and
// the contact id it was shooting at (the aircraft row id), which is how the barrels find their mark
// in a view that can see that aircraft.
const AA = new Map();
export const AA_FIRE_MS = 2600;
export function noteAAState(msg) {
  if (!msg || !Number.isFinite(msg.x) || !Number.isFinite(msg.y) || !Number.isFinite(msg.s)) return;
  const k = msg.x + ',' + msg.y, e = AA.get(k) || {};
  e.s = msg.s;
  if (msg.s !== 1) e.fireAt = 0;
  AA.set(k, e);
}
export function noteAAFire(msg) {
  if (!msg || !Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
  const k = msg.x + ',' + msg.y, e = AA.get(k) || {};
  e.fireAt = now0(); e.target = msg.t ?? null;
  // A battery that fires is manned, whatever the window said when it was sent.
  e.s = 1;
  AA.set(k, e);
}
// What has happened at the battery on tile (x, y) since its cell was sent, or undefined.
export function aaLive(x, y) { return AA.size ? AA.get(x + ',' + y) : undefined; }

// ── CONTACTS IN A VIEW'S OWN FRAME ───────────────────────────────────────────
// Every producer sends contacts in absolute world tiles; the renderer wants them as offsets from
// the view's own position. Between pushes (a second or two) they are dead-reckoned on a velocity
// DIFFERENCED FROM THE PUSHES, never from `ias`: the wire's speed is the instrument's (m/s, since
// world-scale.md phase 2), and a vehicle's ground rate is its pace times that, which differs by
// mode and by height, so a speed read off the dial walked every contact the wrong distance and
// snapped it back at the next push.
const DR_MAX_S = 2.5;   // seconds of dead reckoning before a stale contact is left where it was
export function makeContactTrack() {
  let list = [], at = 0;
  const vel = new Map();   // id → { x, y, t, vx, vy }
  return {
    // A fresh list from the server. An empty list is a real answer and clears the picture.
    update(next) {
      const t = now0();
      list = Array.isArray(next) ? next : [];
      at = t;
      const seen = new Set();
      for (const c of list) {
        if (!c || c.id == null || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
        seen.add(c.id);
        const p = vel.get(c.id), dt = p ? (t - p.t) / 1000 : 0;
        // A gap too short is noise and too long is a different flight; either way, no velocity.
        const ok = p && dt > 0.25 && dt < 6;
        vel.set(c.id, { x: c.x, y: c.y, t, vx: ok ? (c.x - p.x) / dt : 0, vy: ok ? (c.y - p.y) / dt : 0 });
      }
      for (const id of vel.keys()) if (!seen.has(id)) vel.delete(id);
    },
    // The list as offsets from (ax, ay). `roadRig` scales a truck to the road the way the cab does
    // (a rig drawn at its from-the-air size is a toy beside lane markings a metre across). `trueSize(cls)` is the
    // same for a hover craft seen by somebody on foot (hover-bikes.js hoverStreetMul).
    frame(ax, ay, opts = {}) {
      if (!list.length) return [];
      const age = Math.min(DR_MAX_S, Math.max(0, (now0() - at) / 1000));
      const out = [];
      for (const c of list) {
        if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
        const v = c.id != null ? vel.get(c.id) : null;
        // something rolling on with nobody at the wheel says how it's slowing (server/engine/vehicle-runon.js `rate`)
        const R = c.rate, q = R ? Math.min(age, R[3]) : 0, on = R ? q - q * q / (2 * R[2]) : 0;
        const x = c.x + (R ? R[0] * on : v ? v.vx * age : 0), y = c.y + (R ? R[1] * on : v ? v.vy * age : 0);
        const dx = x - ax, dy = y - ay;
        const ground = c.onGround || c.band === 'ground';
        const rig = opts.roadRig && c.cls === 'truck' ? opts.roadRig : opts.trueSize ? opts.trueSize(c.cls) : 1;
        // `ias` is m/s on the wire; the renderer's contact readers (the wake, the bay door) are in knots.
        out.push({ ...c, dx, dy, rng: Math.hypot(dx, dy), sizeMul: (c.sizeMul || 1) * rig, ias: (c.ias || 0) / KT_MS,
          ...(ground ? { groundZ: 0, altDiff: 0 } : { altDiff: c.alt || 0 }),
          // somebody falling (plugins/flight/skydive.js) comes down fast enough to need carrying on between feeds
          ...(c.diver ? { alt: Math.max(0, (c.alt || 0) + (c.vs || 0) / 60 * age) } : null) });
      }
      return out;
    },
    get size() { return list.length; },
    // The list as it arrived, absolute tiles: for a reader that wants positions, not offsets (boat audio).
    get raw() { return list; },
  };
}

// ── THE WAR PARTY OVER THE HORIZON ───────────────────────────────────────────
// Past a seat's range, and inside 70 tiles, the server sends the Howl alone with `far: 1` (plugins/column/convoy.js). It
// isn't a contact: it's a column of smoke. ⚠ SO IT COMES OUT OF THE MESSAGE HERE, BEFORE ANY SEAT READS IT. Radars, the
// moving map, the gun's pick, the engine voices and the audio all go through a seat's own list, and there are a dozen of
// them; this is the one place they all come from (dispatch.js handleServerMsg). glass/column-fx.js draws what's kept.
const FAR_HOLD_MS = 20000;   // the smoke stays this long after the last word of it, then it's gone
const FAR_FEEDS = /^(flight|freelook|helm|truck|boat|podracer|skydive|yacht)_/;
let FAR_COLUMN = null;
export function takeFarColumn(msg) {
  if (!msg || typeof msg.type !== 'string' || !FAR_FEEDS.test(msg.type)) return;
  for (const o of [msg, msg.ctx, msg.plot, msg.world]) {
    const list = o && o.contacts;
    if (!Array.isArray(list)) continue;
    const f = list.find((c) => c && c.far);
    if (!f) { if (FAR_COLUMN && (list.some((c) => c && c.cls === 'column'))) FAR_COLUMN = null; continue; }
    o.contacts = list.filter((c) => !(c && c.far));
    if (!Number.isFinite(f.x) || !Number.isFinite(f.y)) continue;
    const v = f.mode === 'wreck' ? 0 : columnPace(f.ias), h = (f.hdg || 0) * Math.PI / 180;
    FAR_COLUMN = { x: f.x, y: f.y, vx: Math.sin(h) * v, vy: -Math.cos(h) * v, at: Date.now(), mode: f.mode || 'convoy', flame: !!f.flame };
  }
}
/** The Howl's smoke past the seat's range, in world tiles and tiles a second, or null. */
export function farColumn(now = Date.now()) { return FAR_COLUMN && now - FAR_COLUMN.at < FAR_HOLD_MS ? FAR_COLUMN : null; }
/** How fast one of the column's rigs crosses the map, tiles a second, off its `ias` on the wire (m/s): always the road's pace. */
export function columnPace(ias) { return (+ias || 0) / MPH_MS / tileMph('road'); }

// ── VENUE LIGHTS ─────────────────────────────────────────────────────────────
// The cell says whether a venue's light towers were on when the window was sent (`vl`, the
// Hughson Coliseum's game nights); these say what changed since, by tile. A view left open over the
// park through first pitch sees the towers come on without waiting for its window to move.
const VENUE = new Map();
export function noteVenueLit(msg) {
  for (const [list, on] of [[msg && msg.on, 1], [msg && msg.off, 0]]) {
    if (!Array.isArray(list)) continue;
    for (const p of list) if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) VENUE.set(p[0] + ',' + p[1], on);
  }
  _venueEpoch++;
}
// ── THE GAME ON A VENUE'S FIELD ──────────────────────────────────────────────
// The last `venue_play` push for each venue, by every tile of its block: { home, away, top, outs,
// bases, final }. Kept until the next one; whether a game is on at all is still the venue's light.
const PLAY = new Map();
export function noteVenuePlay(msg) {
  const b = msg && msg.block;
  if (!Array.isArray(b) || !b.every(Number.isFinite)) return;
  const play = { home: String(msg.home || ''), away: String(msg.away || ''), top: msg.top ? 1 : 0, outs: msg.outs | 0,
    bases: [0, 1, 2].map((i) => (Array.isArray(msg.bases) && msg.bases[i] ? 1 : 0)), final: msg.final ? 1 : 0 };
  for (let x = b[0]; x <= b[2]; x++) for (let y = b[1]; y <= b[3]; y++) PLAY.set(x + ',' + y, play);
  LAST_PLAY = { ...play, x: b[0], y: b[1] };
}
// The game on now, if any: the last play pushed, unless it was final or its venue has since gone dark.
let LAST_PLAY = null;
export function venueGame() {
  const g = LAST_PLAY;
  if (!g || g.final || venueLive(g.x, g.y) === 0) return null;
  return g;
}
export function venuePlay(x, y) { return PLAY.size ? PLAY.get(x + ',' + y) || null : null; }

// 1 or 0 if the venue on tile (x, y) has changed since its cell was sent, or undefined.
export function venueLive(x, y) { return VENUE.size ? VENUE.get(x + ',' + y) : undefined; }

// ── VENUE ROOFS ──────────────────────────────────────────────────────────────
// The cell says whether a venue's roof was shut when the window was sent (`vr`, 1 shut); a
// `venue_roof` push says it has started to move since, and these remember when. The roof travels
// for ROOF_MS from where it was, so a view open over the Coliseum when the rain comes watches the
// shells roll south and close, and one opened afterwards finds it shut.
// ⚠ THE MESH IS KEYED ON THE STATE, NOT THE POSITION. GLASS 2 caches a building's mesh per key
// (gl/world.js `meshParams`), so a roof at rest is mesh and a moving one can't be: while it moves the
// key says so and the arm draws the shells as decals. `venueEpoch` is what tells the GL pass to
// rebuild its window, once when a move starts and once when it ends.
export const ROOF_MS = 5 * 60 * 1000;   // five minutes end to end
const ROOF = new Map();       // "x,y" → { to, from, t0, done }
let _venueEpoch = 0;
const roofAt = (e, now) => {
  const u = Math.min(1, Math.max(0, (now - e.t0) / ROOF_MS));
  const s = u * u * (3 - 2 * u);   // the drive eases out of rest and back into it
  return e.from + (e.to - e.from) * s;
};
export function noteVenueRoof(msg) {
  const now = Date.now();
  for (const [list, to] of [[msg && msg.shut, 1], [msg && msg.open, 0]]) {
    if (!Array.isArray(list)) continue;
    for (const p of list) {
      if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      const k = p[0] + ',' + p[1], cur = ROOF.get(k);
      if (cur && cur.to === to) continue;
      // From wherever it is now; a roof this view never saw move starts from the other end.
      ROOF.set(k, { to, from: cur ? roofAt(cur, now) : 1 - to, t0: now, done: false });
    }
  }
  _venueEpoch++;
}
// The roof on tile (x, y) since its cell was sent: `p` how shut it is now (0 open, 1 shut), `to` where
// it is going, `moving` until it gets there. Undefined if it hasn't moved in this view.
export function venueRoof(x, y, now = Date.now()) {
  if (!ROOF.size) return undefined;
  const e = ROOF.get(x + ',' + y);
  if (!e) return undefined;
  return { p: roofAt(e, now), to: e.to, moving: now - e.t0 < ROOF_MS };
}
// ── THE LIFT PADS ────────────────────────────────────────────────────────────
// A rooftop pad that's also a lift (docs/proposals/pad-lifts.md): the Solenne's garage, the dealers' sky pads, the Stacked
// Deck. A `pad_lift` push says one has started to move, with whose aircraft is on it; where everything is on it at any
// moment is client/shared/pad-lift.js, and glass/pad-lifts.js draws it for every seat. At rest it's the building's own
// painted deck, and none of this is ever mesh.
//   { zone, x, y   the pad's room, and its middle in absolute tiles      dir, ms, t0   which way, how long, since when
//     r            the opening's radius, metres                           hdg           the way she faces, degrees
//     id, look     the aircraft }
const PAD = new Map();
// An aircraft brought up stays drawn on the pad until the seat's own feed has her: a cockpit is never sent what's parked, so
// without this she'd vanish as the roof shut under her. One put away is kept out of a feed that hasn't caught up.
const PAD_STAND_MS = 10 * 60 * 1000, PAD_GONE_MS = 3000;
export function notePadLift(msg) {
  if (!msg || !Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
  const x = Number.isFinite(msg.px) ? msg.px : msg.x, y = Number.isFinite(msg.py) ? msg.py : msg.y;
  PAD.set(msg.x + ',' + msg.y, { zone: msg.zone || null, x, y, dir: msg.dir === 'up' ? 'up' : 'down', ms: Math.max(1000, +msg.ms || 14000), t0: Date.now(),
    r: +msg.r || 0, hdg: +msg.hdg || 0, id: msg.id ?? null, look: msg.look || null, paint: /^#[0-9a-f]{6}$/i.test(msg.paint || '') ? msg.paint : null });
}
// A VEHICLE POUND FETCHING SOMEBODY'S OUT OF ITS PIT (plugins/towing; glass/car-carousel.js draws it): which pound, whose, and
// how long till it starts, since one waits for the one before. Kept by the vehicle, so two in a row are both here.
const RUNS = new Map();
export function notePoundRun(msg) {
  if (!msg || !Number.isFinite(msg.x) || !Number.isFinite(msg.y) || !msg.look?.cls) return;
  RUNS.set(String(msg.id), { id: String(msg.id), x: msg.x, y: msg.y, look: { cls: String(msg.look.cls), livery: msg.look.livery || null }, t0: Date.now() + Math.max(0, Math.min(600000, +msg.wait || 0)) });
}
/** The runs under way or waiting, or null: [{ id, x, y, look, t0 }]. */
export function poundRuns(now = Date.now()) {
  if (!RUNS.size) return null;
  for (const [k, r] of RUNS) if (now - r.t0 > 60000) RUNS.delete(k);   // (a run is 38 s, and carouselAt knows when it's over)
  return RUNS.size ? [...RUNS.values()] : null;
}
/** The pads with something to draw, or null. `contacts` is the seat's own feed: once it has her, she's its to draw. */
export function padLifts(now = Date.now(), contacts = null) {
  if (!PAD.size) return null;
  for (const [k, e] of PAD) {
    const over = now - e.t0 - e.ms;
    if (over >= 0 && (over > (e.dir === 'up' && e.look ? PAD_STAND_MS : PAD_GONE_MS) || (e.dir === 'up' && contacts?.some((c) => c && c.id === e.id && !c.noShade)))) PAD.delete(k);
  }
  return PAD.size ? [...PAD.values()] : null;
}
// Bumped whenever a venue's lights or roof change state, including a roof arriving where it was
// going, which no message announces. The GL pass keys its window on it.
export function venueEpoch(now = Date.now()) {
  for (const e of ROOF.values()) if (!e.done && now - e.t0 >= ROOF_MS) { e.done = true; _venueEpoch++; }
  return _venueEpoch;
}
// ── THE OPEN BAY ─────────────────────────────────────────────────────────────
// While a depot's service bay is open on the glass, the tile its vehicle stands on. A building that
// roofs a berth (the marinas' covered docks, `berthRoof` in glass/model-registry.js) takes that
// roof off for the service cutaway when the bay is open beside it, and GLASS 2 keys its mesh on it
// (gl/world.js `serviceKey`), so a change bumps the epoch the way a venue push does. windshield.js
// sets it once a frame from the seat's own view; null is no bay open.
let _svcK = null, _svcX = 0, _svcY = 0;
export function noteServiceAt(x, y) {
  const on = Number.isFinite(x) && Number.isFinite(y);
  const k = on ? Math.round(x) + ',' + Math.round(y) : null;
  if (k === _svcK) return;
  _svcK = k; _svcX = on ? Math.round(x) : 0; _svcY = on ? Math.round(y) : 0;
  _venueEpoch++;
}
// Whether the open bay's vehicle is within `reach` tiles of (x, y), either way.
export function serviceNear(x, y, reach = 1) {
  return _svcK !== null && Math.abs(x - _svcX) <= reach && Math.abs(y - _svcY) <= reach;
}

// What a venue tile's mesh is built as: `vl` its game night, `vr` its roof (1 shut, 0 open, null
// none) and `vrm` whether that roof is moving. `cell` is the map window's cell for the tile.
export function venueState(x, y, cell, now = Date.now()) {
  const lit = venueLive(x, y), r = venueRoof(x, y, now);
  return {
    vl: lit !== undefined ? lit : (cell && cell.vl ? 1 : 0),
    vr: r ? r.to : (cell && cell.vr != null ? cell.vr : null),
    vrm: r && r.moving ? 1 : 0,
  };
}
