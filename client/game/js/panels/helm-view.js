// Helm chase view — a spectator camera locked behind the Echelon's REAL flight-sim 3D
// model, watching her make way with a wake astern. It reuses the flight renderer wholesale
// (paintWindshield) rather than re-drawing anything: we hand it a map window centred on the
// yacht (open Basin water + the `mark:'yacht'` cell at the centre, carrying a live `wake`),
// flip on the external orbit camera, and suppress the own-ship aircraft with `hideOwnShip`.
// The yacht cell at window-centre becomes the framed subject; the chase arc gives behind-and-
// above for free. Where she is, how she lies and how fast she's going aren't this view's: they come
// from her knots (glass/ships.js), as they do in every other view of her, and the camera follows.
// What this keeps is the wheel: the heading the helm is asking for, until an order carries it.
//
// Public: openHelmChase(containerEl, opts) → controller. opts: { gx, gy, heading, hour, weather }.

import { keyFor } from '../../../shared/keybinds.js';
import { paintWindshield, windshieldHTML, ensureWindshieldStyles, disposeWindshield, surfaceBreakup, normalizeWx, navMarks, setYachtWay } from './windshield.js';
import { YACHT_SCALE } from '../../../shared/yacht-hull.js';
import { TILE_M } from '../../../shared/world-scale.js';
import { SHIP, knotSpeed, turnTo } from '../../../shared/ship-motion.js';
import { sailShips, shipPose, shipUnderway } from './glass/ships.js';
import { createFreeCam, freeCamHint, bindFreeCamPointer, bindFreeCamIdle } from './freecam.js';
import { makeContactTrack } from './world-feed.js';

// Live world clock/weather via the shared (non-flight) env system — loaded OPTIONALLY so a
// standalone/embed context that can't provide it (or fails to load it) still runs on opts
// rather than hard-failing the whole module at import time.
let _getEnvSnapshot = null;
import('./environment.js').then(m => { _getEnvSnapshot = m.getEnvSnapshot; }).catch(() => {});

const RAD = 10;                                   // half-width of the ocean window (tiles)
const oceanCell = () => ({ kind: 'land', biome: 'water', road: 0 });   // open sea — flat, no buildings

// The wider environment taxonomy is folded onto the windshield's own tokens by the windshield
// itself now (normalizeWx, imported above) — this file kept the only copy for months while every
// other caller passed raw. Still called here so `liveEnv().weather` reads normalised to anything
// downstream of it, not just to paintWindshield.

// Live time + weather straight from the shared world clock/weather (environment.js) — the SAME
// systems the rest of the client uses, nothing flight-specific. Returns null before the first
// server sync (e.g. the standalone test rig), so callers fall back to their opts.
function liveEnv() {
  if (!_getEnvSnapshot) return null;
  try {
    const s = _getEnvSnapshot();
    if (!s || !s.time) return null;
    const [h, m] = s.time.split(':').map(Number);
    // fractional hour → smooth dawn/dusk sky; `moonPhase` rides the same snapshot, so the yacht
    // shows the same moon as a cockpit over her mast without a channel of its own.
    return { hour: (h || 0) + (m || 0) / 60, weather: normalizeWx(s.weatherType), moon: s.moonPhase };
  } catch { return null; }
}

const CARDINAL = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
const LOCK_TOL = 6;   // deg — how close to one of the eight points the wheel's course must be to click onto it
const STEADY = 3;     // deg — how near her head has to be to the ordered course to call her steady on it
const KN = 1 / 0.5144;
// Resting chase pose. The yacht is the SUBJECT, so she's pinned near screen-centre horizontally — a
// yaw twist shows her flank (the "quarter" view) but can't slide her off the centred wheel. The
// strong yaw gives the rear-quarter flank angle; the pitch tips the eye DOWN over her stern so the
// whole hull drops clear of the top edge into the water band — foreground sea in front of her — and
// is never clipped by the console/HUD along the bottom. zoom pulls back so the full hull reads.
const REST = { yaw: 34, pitch: 0.58, zoom: 0.7 };   // high elevated chase — the eye rides well up-and-over her stern looking DOWN onto the deck, so the hull sits in the water band off the horizon, clear of the wheel; the windshield still clamps it above the water so the eye never goes under

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const norm = (d) => ((d % 360) + 360) % 360;
const lerp = (a, b, t) => a + (b - a) * t;
// The chase ANGLE follows the dolly: the closer the camera gets to the water (zooming IN, a smaller
// extZoom), the flatter it tips toward a near SIDE-ON view of the hull skimming the sea; pulling back
// (out past the resting frame) lifts the eye for a higher, more top-down chase. The Echelon stays
// screen-centred through all of it — the windshield's hideOwnShip horizon compensation re-solves the
// framing for whatever pitch we hand it, so flattening never slides her out of frame.
const FLAT_PITCH = 0.06;   // rad — camera almost level with the waterline: a broadside "side view" of the ship

const HIGH_PITCH = 0.72;   // rad — the most top-down we lift to when the wheel dollies the camera all the way back
// The chase distance was tuned before the Echelon was shrunk to 0.4 of her size (YACHT_SCALE in
// windshield.js), and the camera never came in with her: at the resting distance she was a speck.
// The helm's own zoom numbers (the dolly, the console's fit, the pitch curve) stay as they were, and
// this brings the camera in by about her shrink when the view is painted.
const CHASE_K = 0.42 * YACHT_SCALE / 0.4;
const ZOOM_MIN = 0.35, ZOOM_MAX = 2.4;   // matches the zoom() clamp — the dolly's near (close to water) / far bounds
function pitchForZoom(z) {
  // Below the resting frame ⇒ dollying IN toward the water: ease pitch FLAT for the side view.
  // Above it ⇒ pulling back: lift the eye toward top-down. Rest zoom keeps exactly the tuned REST pose.
  return z <= REST.zoom
    ? lerp(FLAT_PITCH, REST.pitch, clamp((z - ZOOM_MIN) / (REST.zoom - ZOOM_MIN), 0, 1))
    : lerp(REST.pitch, HIGH_PITCH, clamp((z - REST.zoom) / (ZOOM_MAX - REST.zoom), 0, 1));
}

// A proper (not flat) cloud field, synthesised from the live headline weather so the windshield's
// fly-through volumetric deck has cells to render — clear skies pass null (its procedural fair-
// weather deck stands in). Cells scatter around the yacht within ±R tiles and drift on their own
// velocities (windshield.stepWeatherCells advects them), mirroring the server's field shape.
function buildWxField(weather, cx, cy) {
  const S = {
    cloudy:   { n: 8,  r: [12, 20], i: [0.50, 0.80], type: 'cloud' },
    overcast: { n: 10, r: [16, 26], i: [0.70, 0.95], type: 'cloud' },
    fog:      { n: 6,  r: [14, 22], i: [0.50, 0.78], type: 'cloud' },
    rain:     { n: 8,  r: [14, 22], i: [0.70, 0.95], type: 'cloud', precip: 'rain' },
    storm:    { n: 7,  r: [16, 24], i: [0.85, 1.00], type: 'storm', precip: 'rain' },
    snow:     { n: 8,  r: [14, 22], i: [0.60, 0.90], type: 'cloud', precip: 'snow' },
  }[weather];
  if (!S) return null;
  const R = 70, rand = (a, b) => a + Math.random() * (b - a), cells = [];
  for (let k = 0; k < S.n; k++) cells.push({
    x: cx + rand(-R * 0.8, R * 0.8), y: cy + rand(-R * 0.8, R * 0.8),
    r: rand(S.r[0], S.r[1]), intensity: rand(S.i[0], S.i[1]), type: S.type,
    ...(S.precip ? { precip: S.precip } : {}), vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5),
  });
  return { tick: 30, bounds: { minX: cx - R, maxX: cx + R, minY: cy - R, maxY: cy + R }, cells };
}

// Self-contained boat soundscape — a low diesel rumble (two detuned saws + a sub, through a
// lowpass, pitch + gain riding the throttle) and a filtered-noise water wash that rises as she
// makes way. Its own AudioContext so it needs no game-audio API; lazily created + resumed on the
// first frame after a user gesture, silent at a dead stop.
function makeBoatAudio() {
  let actx = null, master, engGain, washGain, oscs = [], failed = false;
  function ensure() {
    if (actx || failed) return !!actx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { failed = true; return false; }
    try {
      actx = new AC();
      master = actx.createGain(); master.gain.value = 0; master.connect(actx.destination);
      const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 150; lp.Q.value = 0.7; lp.connect(master);
      engGain = actx.createGain(); engGain.gain.value = 0; engGain.connect(lp);
      for (const [base, g] of [[46, 0.5], [47.6, 0.5], [92, 0.14]]) {
        const o = actx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = base;
        const gn = actx.createGain(); gn.gain.value = g; o.connect(gn); gn.connect(engGain); o.start();
        oscs.push({ o, base });
      }
      const buf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const ns = actx.createBufferSource(); ns.buffer = buf; ns.loop = true;
      const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 850; bp.Q.value = 0.5;
      washGain = actx.createGain(); washGain.gain.value = 0; ns.connect(bp); bp.connect(washGain); washGain.connect(master); ns.start();
    } catch { failed = true; actx = null; return false; }
    return true;
  }
  return {
    update(spd) {
      if (!ensure()) return;
      if (actx.state === 'suspended') actx.resume().catch(() => {});
      const t = actx.currentTime;
      master.gain.setTargetAtTime(0.5, t, 0.3);
      engGain.gain.setTargetAtTime(0.03 + spd * 0.5, t, 0.15);      // faint idle → throaty under way
      washGain.gain.setTargetAtTime(spd * 0.5, t, 0.15);           // water wash rises with way
      for (const { o, base } of oscs) o.frequency.setTargetAtTime(base * (1 + spd * 0.32), t, 0.25);
    },
    stop() { if (actx) { try { actx.close(); } catch {} actx = null; } },
  };
}

export function openHelmChase(container, opts = {}) {
  ensureWindshieldStyles();
  // GLASS 2 is installed by the lazy loader, not by importing the renderer. A helm opened before any
  // other 3-D seat had nothing to draw with.
  // It's the same module instance, so this only installs the GPU passes (once); the frames before it
  // lands draw on the painter as they always did.
  import('./windshield-lazy.js').then((m) => m.loadWindshield()).catch(() => {});
  // ⚠ PER HELM, not module-scoped like the cab's and the sim's. A wheelhouse can be opened and
  // destroyed repeatedly in one session and each one owns its own listeners, so a shared camera
  // would be stowed by whichever view closed first.
  const freeCam = createFreeCam();
  const id = 'helm-chase-' + Math.random().toString(36).slice(2, 8);
  container.innerHTML = windshieldHTML(id, 'ECHELON · AFT');

  // Fallback window: a static open-water grid with the Echelon at its centre (for the standalone
  // rig / before the server streams the real basin). In game, setWorld swaps in the REAL world
  // window — piers, shoreline, the city skyline — so she's framed against the actual basin. Either
  // way the centre cell carries a live `wake` + `heading`, written each frame from her knots.
  const map = [];
  for (let y = -RAD; y <= RAD; y++) {
    const row = [];
    for (let x = -RAD; x <= RAD; x++) row.push(oceanCell());
    map.push(row);
  }
  const yacht = { kind: 'land', biome: 'water', road: 0, mark: 'yacht', wake: { spd: 0 }, heading: opts.heading ?? 0 };
  map[RAD][RAD] = yacht;

  const st = {
    gx: opts.gx ?? 0, gy: opts.gy ?? 0,
    map, center: yacht, serverWorld: false,   // center = the yacht cell we overlay wake/heading onto
    hour: opts.hour ?? 19, weather: (opts.weather || 'clear').toLowerCase(),
    // How she is this frame, off her knots: her head, her speed through the water (m/s) and how her engines and rudder stand
    heading: norm(opts.heading ?? 0), u: 0, spd: 0, turn: 0, rud: 0, power: 0,
    // The wheel steers by DIRECTION (relative), so `demand` accumulates the course it's asking for, unbounded, and clicks
    // onto a point within LOCK_TOL. Under way the console sends it as an order once the wheel's still.
    demand: opts.heading ?? 0,
    way: null, wayAt: 0,   // what she's been told, from the server (plugins/yacht wayNow): { to, course, hdg, bell, left }
    plannedPath: null,     // a course laid out on the chart and not ordered yet

    mapOffset: { x: 0, y: 0 },   // how far she is off the middle of the window: the world pans under her
    serverField: null,   // the REAL weather field from the sim (setSky) — preferred over the synth
    serverGround: null,  // how wet/snowed the ground already is, so the renderer starts where the world is
    contacts: makeContactTrack(),   // everything moving near the Echelon (absolute x,y), streamed ~2 s, dead-reckoned between
    // The far view and the quay (setFar): the towers and the highway past the window, the region's
    // colour grade and the people standing on the quay.
    skyline: null, roads: null, regions: null, actors: [],
    // Camera: extYaw/extPitch are the orbit (drag), extZoom the dolly (wheel). The windshield
    // clamps extPitch above the terrain, so the orbit can never dip the eye below the water.
    // Resting pose is a QUARTER-DOWN chase — offset off her stern quarter (extYaw) so she frames
    // clear of the dead-centre wheel, looking down-and-over (extPitch) so the whole hull reads on
    // the water rather than silhouetted on the horizon behind the binnacle.
    extYaw: opts.extYaw ?? REST.yaw, extPitch: opts.extPitch ?? REST.pitch, extZoom: opts.extZoom ?? REST.zoom,
    restPitch: opts.extPitch ?? REST.pitch,   // resting elevation — the console re-tunes this by panel size (setRestPitch)
    restZoom: opts.extZoom ?? REST.zoom,       // resting chase distance — the console re-tunes this by panel size (setRestZoom): a short pane pulls the camera back so the whole hull stays in the water band above the dash
    frameY: opts.frameY ?? null,               // screen-y fraction her visual centre is pinned to (null ⇒ renderer default). The console sets this per pane so she always sits ABOVE the dash, not behind it.
    wx: { key: null, field: null },
    alive: true, raf: 0, last: performance.now(),
  };
  const audio = makeBoatAudio();

  function frame(now) {
    if (!st.alive) return;
    const dt = Math.min(0.05, (now - st.last) / 1000); st.last = now;
    st.lastDt = dt;   // the camera flies on the same clock she does
    // The whole per-frame body is guarded. This loop reschedules itself only at the very END, and the
    // renderer (paintWindshield) has no internal try/catch — so a SINGLE throw anywhere in here (e.g. a
    // transient non-finite coord reaching a canvas gradient, which throws) would never reach the
    // reschedule and would PERMANENTLY freeze the 3D scene, while the separate status poll kept ticking
    // (the "MAKING WAY, ETA counting down, boat frozen at SPEED 0.0" bug — most visible right at
    // throttle-up, when the wake first draws). Catch, log ONCE, and keep animating so the next frame
    // recovers instead of the view bricking.
    try {

    // WHERE SHE IS. The sums are the same ones every page and the server run, so there's nothing to ease or to correct here.
    sailShips(st.map, st.gx, st.gy);
    const p = st.center.kn ? shipPose(st.center.kn.id) : null;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      st.mapOffset.x = p.x - st.gx; st.mapOffset.y = p.y - st.gy;
      st.heading = p.hdg; st.u = p.u; st.spd = knotSpeed(p); st.turn = p.r * 180 / Math.PI;
      st.rud = p.rud / SHIP.rudderMax; st.power = Math.max(Math.abs(p.port), Math.abs(p.stbd));
    }
    const hdgN = norm(st.heading);
    audio.update(Math.max(st.spd, st.power * 0.7));

    // Live time + weather from the shared world (falls back to opts before first sync).
    const env = liveEnv();
    const hour = env ? env.hour : st.hour;
    const weather = env ? env.weather : st.weather;
    const moon = env ? env.moon : undefined;
    // Prefer the REAL sim weather field (setSky), so the helm renders the same moving clouds/rain
    // at their true bearings as the flight sim does. Only synth a field when none was streamed
    // (e.g. the standalone rig), so it never falls back to a flat sky.
    let field;
    if (st.serverField) field = st.serverField;
    else { if (st.wx.key !== weather) { st.wx.key = weather; st.wx.field = buildWxField(weather, st.gx, st.gy); } field = st.wx.field; }

    // Planes over the Basin: convert each contact's absolute tile to an offset from the yacht (the
    // same dx/dy the flight sim hands the windshield) so drawContacts frames them around her.
    // ⚠ FROM HER, NOT FROM THE WINDOW'S CENTRE: across a passage she is `mapOffset` off it.
    const contacts = st.contacts.size
      ? st.contacts.frame(st.gx + st.mapOffset.x, st.gy + st.mapOffset.y).map((c) => (c.surfaces ? { ...c, breakup: surfaceBreakup(c.surfaces) } : c))
      : null;

    // Tie the chase ANGLE to the dolly every frame: close to the water (small extZoom) flattens to a
    // near side-on view; pulled back lifts toward top-down. The ship holds screen-centre regardless
    // (windshield hideOwnShip compensation). Resting/console framing still drives extZoom via setRestZoom.
    st.extPitch = pitchForZoom(st.extZoom);
    freeCam.step(st.lastDt || 0.016);

    paintWindshield(id, {
      external: true, hideOwnShip: true, phase: 'cruise', worldBlend: 1, frameY: st.frameY,
      heading: hdgN, extYaw: st.extYaw, extPitch: st.extPitch, extZoom: st.extZoom * CHASE_K,
      height: 0,
      speed: st.spd, hour, moon, weather, wxField: field, wxGround: st.serverGround, contacts,
      map: st.map, mapCenter: { x: st.gx, y: st.gy }, mapOffset: st.mapOffset,
      acX: st.gx, acY: st.gy, biomeBelow: 'water', airport: 'default',
      skyline: st.skyline, roads: st.roads, regions: st.regions, actors: st.actors,
      freeCam: freeCam.view(),
    });

    } catch (e) {
      if (!st._frameErrLogged) { console.error('[helm] frame render error (view kept alive — report this stack):', e); st._frameErrLogged = true; }
    }
    st.raf = requestAnimationFrame(frame);
  }
  st.raf = requestAnimationFrame(frame);

  // Per helm as well, and for the same reason: it listens on the window and must not outlive this
  // wheelhouse — see the ⚠ on freeCam above.
  const freeIdle = bindFreeCamIdle(freeCam);

  // ── THE CAMERA OFF ITS MOUNT ──────────────────────────────────────────────
  // The wheelhouse had no keyboard at all — she is steered with the wheel widget and the verbs —
  // so this is the one panel of the three where the listener is new rather than borrowed. It is
  // deliberately the ONLY thing it listens for: everything that is not the camera's is left to fall
  // through to whatever the page would have done with it.
  //
  // ⚠ AND SHE HOLDS HER COURSE, which costs nothing here — a yacht under way already holds heading
  // and speed until somebody tells her otherwise, so unlike the cab and the cockpit there is no
  // input to release. That asymmetry is the reason the hold lives in the panels and not in the
  // shared module: three vehicles, three genuinely different sentences.
  function onHelmKey(e) {
    const k = keyFor(e, 'camera');   // the free camera's keys, as the player set them (Settings → Controls)
    const down = e.type === 'keydown';
    // ⚠ A PRESS ONLY COUNTS WHILE THIS VIEW HAS THE KEYBOARD, AND A RELEASE COUNTS WHEREVER IT IS
    // DELIVERED. Right for a keydown — somebody writing a message must not be flying the camera —
    // and catastrophic for a keyup: with W down, anything that moves the caret into the command box
    // (a click, or input.js's auto-focus) addresses the release to an INPUT, it is dropped here, and
    // the key is never taken out of the camera's held set. The camera then flies on its own with
    // nothing held down and nothing on screen to say why. See freelook-view.js, where it was found.
    if (/^(INPUT|TEXTAREA)$/.test(e.target?.tagName) || e.target?.isContentEditable) {
      if (!down) freeCam.onKey(k, false);
      return;
    }
    if (k === 'o' && down && !e.repeat) {
      const on = freeCam.toggle({ yaw: st.heading || 0, z: 0.6 });
      const hint = container.querySelector('.helm-freecam-hint');
      if (on && !hint) {
        const el = document.createElement('div');
        el.className = 'helm-freecam-hint'; el.textContent = freeCamHint(false);
        el.style.cssText = 'position:absolute;left:50%;bottom:12px;transform:translateX(-50%);z-index:8;'
          + 'font-size:11px;letter-spacing:0.6px;color:#dfe6ef;background:rgba(8,11,15,0.62);padding:4px 12px;'
          + 'border-radius:11px;border:1px solid rgba(255,255,255,0.16);pointer-events:none;white-space:nowrap';
        container.appendChild(el);
      } else if (!on) hint?.remove();
      // THE CONSOLE OUT OF THE SHOT. A body class, because the console is not in this container —
      // it is helm-mode's `.helm-dash`, wrapped round this chase view — and a class on the body is
      // how every other layout state here already crosses that line (`seat-fullscreen` is one).
      // ⚠ NOT the same argument as the cab's and the cockpit's, and worth not conflating: she is
      // steered from that console with a pointer, so hiding it while the camera is out does take a
      // control away rather than tidying an inert one. That is the right trade for a mode you hold
      // her course in and leave with one key — but it is the reason the wheel is behind a class
      // that clears on the same keypress, not behind anything with a state of its own.
      document.body.classList.toggle('helm-freecam', on);
      // Entering arms the fade on the chips and the hint, leaving clears it — see bindFreeCamIdle.
      freeIdle.wake();
      e.preventDefault();
      return;
    }
    // The nav marks (windshield.js NAV_MARKS) — the chevrons pinned to the edge of the frame for a
    // contact out of shot. Same key as the cab and the cockpit, because the switch it throws is the
    // same module flag and a wheelhouse that disagreed about the letter would be a third map to
    // learn. Ahead of the camera's claim for the reason written out in cab-view.js.
    if (k === 'n' && down && !e.repeat) { navMarks(); e.preventDefault(); return; }
    if (freeCam.onKey(k, down)) e.preventDefault();
  }
  window.addEventListener('keydown', onHelmKey);
  window.addEventListener('keyup', onHelmKey);
  const unbindFreeCamPointer = bindFreeCamPointer(container.querySelector('.ws-wrap') || container, freeCam, { toggleKey: 'o' });

  // the notch the wheel's course is clicked onto, or null between two
  const notchOf = () => { const n = Math.round(st.demand / 45) * 45; return Math.abs(st.demand - n) <= LOCK_TOL ? n : null; };
  const underway = () => !!st.way || (st.center.kn ? shipUnderway(st.center.kn.id) : false);
  const coming = () => Math.abs(turnTo(st.heading, st.demand)) > STEADY;

  return {
    // The point the wheel is clicked onto ('NE'), or null; the course it's asking for; and whether her head has come round to it
    lockedDir() { const n = notchOf(); return n == null ? null : CARDINAL[norm(n)]; },
    demand() { const n = notchOf(); return Math.round(norm(n ?? st.demand)) % 360; },
    steady() { return !coming(); },
    turning() { return Math.abs(st.turn || 0) > 0.3; },
    // What she's been told, from the server: under way on it, or null at rest. The wheel takes up the ordered heading, so
    // the next turn of it is from there and not from wherever it was left.
    setWay(way) {
      const was = st.way; st.way = way || null; st.wayAt = performance.now();
      if (way) st.plannedPath = null;
      if (way?.hdg != null) st.demand += turnTo(st.demand, way.hdg);
      else if (!way && was) st.demand = st.heading;
    },
    way() { return st.way; },
    // A course laid out on the chart and not ordered yet, for the scope and the chart to draw. Null for none.
    setPlannedCourse(path) { st.plannedPath = (Array.isArray(path) && path.length >= 2) ? path : null; },
    plannedCourse() { return st.plannedPath; },
    transitLeft() { return st.way?.left ? Math.max(0, st.way.left - (performance.now() - st.wayAt)) : 0; },
    knots() { return Math.abs(st.u) * KN; },
    heading() { return st.heading; },
    // Top-down chart snapshot for the console's NAV map — the live world window (piers/shoreline/
    // open water) centred on the yacht, plus her tile, heading and passage lead so the blip glides.
    mapSnapshot() { return { rows: st.map, gx: st.gx, gy: st.gy, heading: st.heading, sub: st.center && st.center.sub || null, sailing: underway(), plannedPath: st.plannedPath, path: st.way?.course || null }; },
    isBusy: () => underway() || coming(),
    isSailing: underway,
    // Adopt the live sim sky (setSky): the REAL weather field + optional time/weather headline, so
    // the helm shows the same weather the flight sim does. Streamed by the server while open.
    setSky(sky) {
      if (!sky) return;
      st.serverField = sky.field || null;
      st.serverGround = sky.ground || st.serverGround || null;
      if (typeof sky.hour === 'number') st.hour = sky.hour;
      if (sky.weather) st.weather = String(sky.weather).toLowerCase();
    },
    // Airborne craft near the Echelon (absolute tiles), streamed ~2s; the frame reprojects them.
    setContacts(list) { st.contacts.update(Array.isArray(list) ? list : []); },
    setFar(msg) {
      if (!msg) return;
      if (msg.skyline) st.skyline = msg.skyline;
      if (msg.roads !== undefined) st.roads = msg.roads || null;
      if (msg.regions) st.regions = msg.regions;
      // An empty list is a real answer (everybody went indoors), so only an absent key keeps the last.
      if (msg.actors !== undefined) st.actors = msg.actors || [];
    },
    // Swap in the REAL world window (piers/city/shoreline) centred on her tile (cx,cy), streamed by
    // the server. The centre cell becomes the yacht we overlay wake/heading on; `self` cleared so
    // her 3D model draws. Marks us server-driven, so arrivals re-centre from the server, not locally.
    setWorld(rows, cx, cy) {
      if (!Array.isArray(rows) || !rows.length) return;
      const r = (rows.length - 1) >> 1;
      const c = rows[r] && rows[r][r];
      if (!c) return;
      c.self = undefined; if (!c.mark) c.mark = 'yacht';
      st.map = rows; st.center = c; st.serverWorld = true;
      if (cx != null) st.gx = cx; if (cy != null) st.gy = cy;
    },
    centre() { return [st.gx, st.gy]; },   // the tile the window is about: she may be a few off it
    env() { return liveEnv(); },   // live world time/weather (or null) for the console chips
    // Orbit the chase camera (drag): azimuth ONLY — a fixed-elevation turntable that sweeps around her
    // in a dome at the lowest sea-level angle, holding her centred and high on screen. Elevation is
    // pinned (no vertical lift), so you can spin all the way around but never tilt the eye up or down.
    orbit(dYaw) { st.extYaw = (st.extYaw + dYaw + 360) % 360; },
    zoom(dz) { st.extZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, st.extZoom * (1 + dz))); },
    resetView() { st.extYaw = opts.extYaw ?? REST.yaw; st.extPitch = st.restPitch; st.extZoom = st.restZoom; },
    // Resting elevation, driven by the console from the visible water band: a cramped view (panel up)
    // pitches DOWN (top-down) so the whole hull reads in the short band; a roomy view (fullscreen)
    // eases toward a level near-horizon chase. The ship is kept centred by the canvas itself sizing to
    // the band, so this only sets the ANGLE, not her screen position. Adopts it live unless mid-orbit.
    setRestPitch(p) { const was = st.restPitch; st.restPitch = p; if (Math.abs(st.extPitch - was) < 1e-3) st.extPitch = p; },
    // Resting chase DISTANCE, driven by the console from the pane geometry: a short pane (console riding
    // high, little clear water above it) pulls the camera back (bigger extZoom) so the whole hull shrinks
    // to fit the band; a roomy/fullscreen pane eases back toward the resting frame. Adopts it live unless
    // the player has manually wheel-zoomed (extZoom drifted off the last resting value) — mirrors setRestPitch.
    setRestZoom(z) { const was = st.restZoom; st.restZoom = z; if (Math.abs(st.extZoom - was) < 1e-3) st.extZoom = z; },
    // Screen-y fraction her visual centre is pinned to (lower ⇒ higher in frame). The console drives this
    // from the visible water band so she always sits clear ABOVE the dash; null hands framing back to the renderer.
    setFrameY(fy) { st.frameY = (fy == null ? null : Math.max(0.15, Math.min(0.8, fy))); },
    // Steer by the wheel's spin (RELATIVE): `deg` is the signed change in the course it's asking for (+ = right/CW).
    // Unbounded, so it climbs or falls the way the wheel turned. Being incremental, the wheel never re-asserts a stale
    // absolute bearing after a passage.
    steerBy(deg) { st.demand += deg; },
    setHour(h) { st.hour = h; },
    setWeather(w) { st.weather = (w || 'clear').toLowerCase(); st.wx.key = null; },
    setTrim(pitch, zoom) { if (pitch != null) st.extPitch = pitch; if (zoom != null) st.extZoom = zoom; },
    // Live camera tuning handle (dev): read / set the whole resting chase pose at once, so the
    // framing can be dialled in from the console and the winning numbers baked into REST.
    pose() { return { yaw: +st.extYaw.toFixed(1), pitch: +st.extPitch.toFixed(3), zoom: +st.extZoom.toFixed(3), frameY: st.frameY == null ? null : +st.frameY.toFixed(3) }; },
    setPose(p = {}) { if (p.yaw != null) st.extYaw = ((p.yaw % 360) + 360) % 360; if (p.pitch != null) st.extPitch = p.pitch; if (p.zoom != null) st.extZoom = p.zoom; if (p.frameY !== undefined) st.frameY = (p.frameY == null ? null : Math.max(0.15, Math.min(0.8, p.frameY))); return this.pose(); },
    destroy() {
      st.alive = false; cancelAnimationFrame(st.raf); audio.stop(); disposeWindshield(id); setYachtWay(0);
      // The camera is stowed with the view, and its keys with it — see the same note in closeCab.
      // The chrome class goes too: it outlives this container, and a helm closed with the camera
      // out would leave the next one's console hidden by a mode nothing is in.
      freeCam.close();
      document.body.classList.remove('helm-freecam');
      window.removeEventListener('keydown', onHelmKey); window.removeEventListener('keyup', onHelmKey);
      unbindFreeCamPointer?.();
      freeIdle.unbind();
      container.innerHTML = '';
    },
  };
}
