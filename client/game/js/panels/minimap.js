// Sidebar minimap (9×9 BFS/grid) and the full-screen map popup.
import { sendCmd, sendCmdSilent, sendRaw } from '../net.js';
import { appendMsg } from '../render.js';
import { state } from '../state.js';
import { loadSettings } from '/shared/settings.js';
// Cyclic by design: the canvas renderer draws from this module's layout/glyph
// helpers. Safe because neither module reads the other's bindings during
// evaluation — see the note at the top of minimap-canvas.js.
import { renderMinimapCanvas, hideCanvas, setAerial, setAerialPeers as canvasPeers } from './minimap-canvas.js';
import { gridOk } from './minimap-cache.js';
import { floorplanSvg, floorplanReady } from './minimap-floor.js';
import { escapeHtml } from '../../../shared/dom.js';

// Shared map state that outlives the retired full-screen popup: the overlay label
// mode (read by the sidebar minimap), the door render style, and the active GPS
// route — tracePath/traceDirs, set by the `gps` command or the tablet map's
// "Route here", walked by auto-walk, and mirrored onto both the sidebar minimap
// and the tablet map.
//
// DECLARED HERE, AT THE TOP, AND IT HAS TO BE. This module wires its buttons
// during evaluation (`wireMinimap()` runs immediately when the DOM is already
// parsed), and that wiring reads `mapState` to seed its buttons.
// While this was declared at the BOTTOM of the file it sat in the temporal dead
// zone at that moment, so the whole module threw
//   ReferenceError: Cannot access 'mapState' before initialization
// and, because one dead module takes the client's boot chain with it, the game
// rendered its shell and then never connected. It only reproduced when the
// script ran after DOMContentLoaded — a warm cache — which is why it passed
// local testing and broke on a live load. `const` before use, not after.
let _savedOverlay = 'labels';
let _savedColor = false;
try {
  const _s = loadSettings();
  _savedOverlay = _s.mapOverlay || 'labels';
  _savedColor = (_s.mapColor || 'off') === 'on';
} catch {}
const mapState = { avenueOverlay: _savedOverlay, poiColor: _savedColor, tracePath: null, traceDirs: null };
// Seeded here as well as in setMapColor, because the first paint happens before
// applySettings runs its hook and the DOM half is a class on the root element.
try { document.documentElement.classList.toggle('map-poi-color', _savedColor); } catch {}

// (Avenue View — a toggle that stripped room symbols down to "does a named artery
// run through here" — is gone, button and all. Its wiring outlived the button by
// months, reading a `#mm-avenue-toggle` that index.html no longer contains.)
//
// The last node payload, cached so an overlay/zoom/route change can re-render in
// place without a move. Read by auto-walk and isOnCrossing for `is_current`.
let _lastMinimapNodes = null;

// The city map lives in the tablet Map app now (the standalone popup is retired).
// tablet-os.js injects its opener here via setMapOpener so the minimap double-click
// can open it without minimap.js importing the tablet (which would be a cycle). The
// fallback still opens the tablet map, just without the skip-boot fast-path.
let _mapOpener = () => sendCmdSilent('tabletnav map');
export function setMapOpener(fn) { if (typeof fn === 'function') _mapOpener = fn; }

// Minimap zoom: three levels sharing the same render, differing only in the BFS
// window radius R (fewer tiles = closer) and a matching tile size so each minimap's
// footprint stays ~constant as you zoom. Level 0 (R=4, 9×9) reproduces the CSS
// defaults exactly, so nothing changes at the default zoom. Applies to all three
// minimaps (sidebar / HUD / mobile) since they share one rendered html string.
const MM_ZOOM_KEY = 'mm_zoom';
const MM_ZOOM = [{ R: 4 }, { R: 3 }, { R: 2 }]; // far → near (9×9, 7×7, 5×5)
const MM_GRIDS = [
  { id: 'minimap-grid', base: 1.7 },
  { id: 'minimap-grid-hud', base: 1.4 },
  { id: 'minimap-grid-mob', base: 1.75 },
];
let mmZoom = 0;
try { const z = parseInt(localStorage.getItem(MM_ZOOM_KEY), 10); if (z >= 0 && z < MM_ZOOM.length) mmZoom = z; } catch {}

// Grey out the end of the ladder you're standing on. SEPARATE from the grid sizing
// below, and it has to be: this used to live inside applyMinimapZoom, which only the
// DOM renderer calls. When the canvas renderer took over it sized its own canvases
// and never called it, so both buttons froze at their boot state — zoom OUT was
// disabled from the first paint and never came back, and zoom IN never disabled, so
// at max zoom it stayed lit while doing nothing. Every render path must call this.
export function updateZoomButtons() {
  const zin = document.getElementById('mm-zoom-in');
  const zout = document.getElementById('mm-zoom-out');
  if (zin) zin.disabled = mmZoom >= MM_ZOOM.length - 1;
  if (zout) zout.disabled = mmZoom <= 0;
}

// Size the grid tracks to the current zoom's window and scale the tile size so the
// grid keeps roughly the same overall footprint. At level 0 scale is 1, so the
// inline values match the CSS and there's no visual change from default.
// It takes no radius argument: the window is the zoom level, always (see zoomRadius).
// DOM renderer only — the canvas path sizes canvases instead (see sizeView).
function applyMinimapZoom() {
  const n = 2 * zoomRadius() + 1;
  const scale = 9 / n;
  for (const { id, base } of MM_GRIDS) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.style.setProperty('--mm-room', (base * scale).toFixed(3) + 'em');
    el.style.gridTemplateColumns = `repeat(${n}, var(--mm-room))`;
    el.style.gridTemplateRows = `repeat(${n}, var(--mm-room))`;
  }
  updateZoomButtons();
}

// +1 = zoom in (closer, smaller R), −1 = zoom out. Clamped; re-renders in place.
function stepMinimapZoom(delta) {
  const next = Math.min(MM_ZOOM.length - 1, Math.max(0, mmZoom + delta));
  if (next === mmZoom) return;
  mmZoom = next;
  try { localStorage.setItem(MM_ZOOM_KEY, String(mmZoom)); } catch {}
  if (_lastMinimapNodes) renderMinimap(_lastMinimapNodes);
  else applyMinimapZoom();
}

// Run mode mirrors the server's player.running (source of truth). The Run toggle
// and the `run` command both round-trip through the server, which echoes a
// `run_state` message back into setRunState() to light the button and re-pace
// auto-walk. Kept in sync with the client's cached stamina so auto-walk can tell
// when a runner has gone too winded to keep the pace.
let runMode = false;
const RUN_STEP_STAMINA = 4;        // must match movement.js RUN_STEP_STAMINA
const WALK_STEP_MS = 940;          // walking, off-road (server 900)
const WALK_ROAD_MS = 480;          // walking on a road (server 450)
const RUN_OFFROAD_MS = 740;        // running off-road (server 700)
const RUN_STEP_MS  = 380;          // running on a road (server 350)
// Delay before the next auto-walk step: run cadence only while running AND with
// stamina left to spend — otherwise a winded runner auto-drops to the walk pace.
// The server's pacing plugin honours player.running too (RUN_COOLDOWN_MS, road-halved),
// so our send-rate must stay just above the server's cooldown or a too-fast step gets
// silently QUEUED — which the stuck-detector below would misread as no-progress. On-road
// the server cooldown is ~350ms, so the brisk RUN_STEP_MS (480) clears it with margin.
// Off-road we conservatively floor to the walk pace (server cooldown ~700ms there).
// Each pace sits just above the server's step cooldown for that gear and ground (pacing:
// walk 900, run 700, both halved on a road), so auto-walk goes as fast as the server lets it.
// On the street the server holds each step for its transit (plugins/pacing, docs/proposals/foot-transit.md) and the walk
// is confirmation-driven, so the next hop goes out as soon as the last one lands.
function autoWalkDelay() {
  const here = (_lastMinimapNodes || []).find(n => n.is_current);
  if (here && here.map_id === 'map_world' && !(here.grid_z > 0 || here.grid_z < 0)) return 60;
  const sta = state.player?.stamina ?? 100;
  const cur = (_lastMinimapNodes || []).find(n => n.is_current);
  const onRoad = cur?.terrain === 'road' || (Array.isArray(cur?.artery) && cur.artery.length > 0);
  if (!runMode || sta < RUN_STEP_STAMINA) return onRoad ? WALK_ROAD_MS : WALK_STEP_MS;
  return onRoad ? RUN_STEP_MS : RUN_OFFROAD_MS;
}
function runBtn() { return document.getElementById('mm-run-toggle'); }
// Run-state subscribers outside this module (e.g. the Tablet Map app's Run button)
// so they can light up in step with the sidebar toggle when a `run_state` arrives.
const _runListeners = [];
export function isRunning() { return runMode; }
export function onRunStateChange(fn) { _runListeners.push(fn); }
// Called from dispatch on a `run_state` message (the server's answer to `run`).
export function setRunState(running) {
  runMode = !!running;
  runBtn()?.classList.toggle('active', runMode);
  for (const fn of _runListeners) { try { fn(runMode); } catch {} }
}

// Auto-walk: steps the player toward the plotted GPS route (mapState.tracePath,
// set by the `gps` command or a clicked map route) one hop at a time, until
// arrival, the route runs out, or the user stops it. Cadence follows run/walk mode.
const DIR_CMDS = ['north', 'south', 'east', 'west', 'up', 'down', 'in', 'out'];
let autoWalkTimer = null;
// Watchdog for a sent-but-unconfirmed hop. Auto-walk is CONFIRMATION-DRIVEN: after
// sending a step we don't blind-fire the next one on a timer (that races the server —
// a slow move reply meant we'd re-send the same hop, double-step, overshoot a turn and
// wander off the plotted corridor → the "bouncing / off-path" bug). Instead we wait for
// the server's move reply to confirm we reached the next tile (notifyAutoWalkArrival),
// then pace the following hop. The watchdog only fires if that confirmation never comes
// (a swallowed move, a stall), re-evaluating from our real position.
let autoWalkWatchdog = null;
const AUTO_WATCHDOG_MS = 3000;
// An elevator hop is a ride, not a step, and the car takes up to 5s to climb (see
// travelMs in plugins/elevator). The ordinary watchdog would fire mid-flight and
// re-press the button on a moving car, so a ride gets its own generous window.
const AUTO_RIDE_WATCHDOG_MS = 25000;
// The car is shared (plugins/elevator), so it may be on another floor, or stop for somebody on the way. The server says
// so ('elevator_wait': the button's pressed, you'll be stepped in when it comes), and the hop waits this long for it.
const AUTO_LIFT_WAIT_MS = 45000;
// The elevator hop currently in flight: we've pressed `floor <n>` and are waiting
// for the server's `elevator_doors` before sending `out`. Null whenever we're
// walking normally.
let autoElevatorRide = null;
// The player's standing intent to auto-walk. Distinct from autoWalkTimer (the
// "currently stepping" state): it SURVIVES arriving at a waypoint, so when a quest
// advances a phase and re-plots the route (gps_route resumeAuto), we can pick the
// next leg up without another Auto click. Cleared only by an explicit stop
// (toggle off), a hard error, or the route being cleared.
let autoWalkArmed = false;
// Does the current route want auto-walk to STAY armed after arriving? Set from the
// server's `continueOnArrival` flag on the gps_route (see setAutoWalkPersist). Quest
// legs set it true so a multi-leg journey resumes at the next waypoint without another
// Auto click; a plain `gps` destination leaves it false, so arriving fully turns
// auto-walk off (button unlit, intent cleared) instead of lingering armed.
let autoWalkPersist = false;
// Stuck detection: a step that leaves us in the same room made no progress. The
// only non-erroring way that happens mid-walk is an ambiguous exit throwing a SIFT
// picker (which auto-walk can't answer, so it just re-prompts). Two in a row → stop.
let autoNoProgress = 0;
let autoLastZone = null;
let autoPendingTarget = null; // the zone id the last auto-walk step is trying to reach
// Off-course recovery: if a step lands us off the plotted corridor, we ask the server
// to re-plot from here and resume. Bounded so a destination the server can't reach
// from our new spot doesn't spin forever.
let autoRerouteTries = 0;
// Blocked-entrance recovery: tiles whose entrance turned out to be blocked (a locked
// door, a gated apartment) — a route that isn't visible to the road planner. On a
// blocked step we add the tile here and re-plot AROUND it (server-side avoid set)
// instead of dead-stopping, so the walk problem-solves its way past obstacles. Bounded
// so a genuinely walled-off destination stops cleanly rather than thrashing.
const autoAvoid = new Set();
const AUTO_AVOID_MAX = 8;
// Consecutive blocks from the SAME standing tile. A tile-specific obstacle (locked
// door) is passed by rerouting and we move on, resetting this; a GLOBAL block
// (encumbrance fails every direction) keeps failing from the same spot — cap it so we
// stop cleanly after a few instead of spamming a reroute per direction.
let autoBlockAnchor = null;
let autoBlockTries = 0;
const AUTO_BLOCK_MAX = 3;

function autoWalkBtn() { return document.getElementById('mm-auto-toggle'); }

function clearAutoWalkWatchdog() {
  if (autoWalkWatchdog) { clearTimeout(autoWalkWatchdog); autoWalkWatchdog = null; }
}
// Arm the safety net for a hop we just sent: if the server never confirms arrival,
// re-run the step from our real position (which either retries, reroutes, or stops).
function armAutoWalkWatchdog(ms = AUTO_WATCHDOG_MS) {
  clearAutoWalkWatchdog();
  autoHopSentAt = Date.now();
  autoWalkWatchdog = setTimeout(onAutoWalkWatchdog, ms);
}
// A slow reply isn't a lost one. The server queues a step it isn't ready for, so
// while we're still standing where we sent the hop from, keep waiting rather than
// re-sending (a re-send under lag double-steps us off the route) or counting it as
// no progress (two laggy hops used to stop the walk as "ambiguous"). Only once the
// hop has gone unanswered for AUTO_LAG_PATIENCE_MS do we re-evaluate and resend.
const AUTO_LAG_PATIENCE_MS = 15000;
let autoHopSentAt = 0;
let autoHopFrom = null;
function onAutoWalkWatchdog() {
  autoWalkWatchdog = null;
  const here = (_lastMinimapNodes || []).find(n => n.is_current)?.id;
  if (!autoElevatorRide && autoPendingTarget != null && here === autoHopFrom
      && Date.now() - autoHopSentAt < AUTO_LAG_PATIENCE_MS) {
    autoWalkWatchdog = setTimeout(onAutoWalkWatchdog, AUTO_WATCHDOG_MS);
    return;
  }
  autoElevatorRide = null;
  autoWalkStep();
}

// Ask the server to re-plot to `destId` from wherever we are now, routing around any
// tiles we've learned are blocked, and quietly resume the armed walk (no y/n prompt).
// Shared by off-course recovery and blocked-entrance recovery.
function requestReroute(destId) {
  const avoid = autoAvoid.size ? ` !avoid ${[...autoAvoid].join(',')}` : '';
  sendCmdSilent(`gps ${destId}${avoid} !resume`);
}

// An ambiguous-direction move threw a numbered exit picker. Because auto-walk
// already knows the exact next zone id on the route, match it against the picker's
// candidates and answer the matching number ourselves — so the walk flows straight
// through multi-exit junctions instead of stalling. Returns true if we answered
// (the caller then suppresses the picker text). `picker.candidates` is [{n,id}] in
// the same order the [1]/[2] options are rendered.
export function resolveAutoWalkPicker(picker) {
  if (!isAutoWalking() || autoPendingTarget == null) return false;
  const hit = (picker?.candidates || []).find((c) => c.id === autoPendingTarget);
  // The picker only accepts a number on the visible page (SIFT PAGE_SIZE = 5); if
  // our target sits deeper, let it fall through to the stall-and-stop path.
  if (!hit || hit.n == null || hit.n > 5) return false;
  sendCmdSilent(String(hit.n)); // resolves the pending selection → the move completes
  return true;
}

// keepArmed:true is the "arrived at this leg's end but still want to auto-walk the
// next one" case — the timer stops but the intent persists for a resume.
function stopAutoWalk(message, { keepArmed = false } = {}) {
  if (autoWalkTimer) { clearTimeout(autoWalkTimer); autoWalkTimer = null; }
  clearAutoWalkWatchdog();
  if (!keepArmed) { autoWalkArmed = false; autoWalkBtn()?.classList.remove('active'); autoAvoid.clear(); }
  autoNoProgress = 0; autoLastZone = null; autoPendingTarget = null; autoRerouteTries = 0;
  autoBlockAnchor = null; autoBlockTries = 0; autoElevatorRide = null;
  if (message) appendMsg(message, 'system');
}

// Actively walking = either pacing the gap to the next hop (autoWalkTimer) or waiting
// for the server to confirm a hop we already sent (autoWalkWatchdog). Both count so a
// blocked move / exit picker arriving during the confirmation wait is still handled.
export function isAutoWalking() { return autoWalkTimer !== null || autoWalkWatchdog !== null; }

// A manual `gps` walk is a one-shot to a chosen destination (autoWalkPersist false),
// as opposed to a continuing quest walk (persist true). Dispatch uses this to keep a
// background quest re-plot from hijacking the route mid manual-walk — the player picked
// where they're going; let them arrive and stop there.
export function isManualAutoWalkInProgress() { return isAutoWalking() && !autoWalkPersist; }

// A quest re-plotted the GPS route for a new phase (gps_route resumeAuto). If the
// player had auto-walk engaged for the prior leg — even if it "arrived" and paused
// between legs — resume walking the fresh route automatically.
export function resumeAutoWalkIfArmed() {
  if (autoWalkArmed && !isAutoWalking()) startAutoWalk();
}

// Called from dispatch for any gps_route that declares `continueOnArrival` (quest legs
// true, plain `gps` false). Reroute re-plots during an in-progress walk omit the flag,
// so they leave the current setting untouched — a quest walk stays "continuing" across
// an off-course reroute.
export function setAutoWalkPersist(v) { autoWalkPersist = !!v; }

function autoWalkStep() {
  autoWalkTimer = null;
  const current = (_lastMinimapNodes || []).find(n => n.is_current);
  if (!current) { stopAutoWalk('Auto-walk stopped: lost track of where you are.'); return; }
  const path = effectiveTracePath(current.id);
  // Arrived at this leg's end. Keep the intent armed only for a continuing route (a
  // quest leg — autoWalkPersist) so a quest advancing to a new waypoint (gps_route
  // resumeAuto) picks up without another Auto click. A plain `gps` destination isn't
  // continuing, so fully stop: unlight the Auto button and clear the armed intent.
  if (!path || path.length < 2) { stopAutoWalk('Auto-walk: arrived.', { keepArmed: autoWalkPersist }); return; }

  // Off course: a forced move / wrong turn / mismatched exit dropped us off the
  // plotted corridor. Rather than stall trying to step to a tile we can't reach, ask
  // the server to re-plot from here to the same destination and resume (armed).
  if (!mapState.tracePath.includes(current.id)) {
    const destId = mapState.tracePath[mapState.tracePath.length - 1];
    if (destId && current.id !== destId && ++autoRerouteTries <= 5) {
      autoLastZone = null; autoPendingTarget = null;
      requestReroute(destId); // gps_route resumeAuto re-arms the step from our new spot
      return;
    }
    stopAutoWalk("Auto-walk stopped: off course and can't find a way back to the route.");
    return;
  }
  autoRerouteTries = 0;

  // Still in the same room as last step = the move didn't take (an ambiguous exit
  // threw a SIFT picker). Tolerate one hiccup; on the second, stop and dismiss the
  // pending picker so it doesn't swallow the player's next input.
  if (autoLastZone === current.id) {
    if (++autoNoProgress >= 2) {
      sendCmdSilent('cancel');
      stopAutoWalk('Auto-walk stopped: the way ahead is ambiguous. Pick an exit yourself.');
      return;
    }
  } else {
    autoNoProgress = 0;
  }
  autoLastZone = current.id;

  const nextId = path[1];
  // Prefer the server's authoritative per-hop direction (mapState.traceDirs, aligned
  // to the full tracePath): the minimap node only knows the FIRST target per direction
  // (primaryExits), so it can't resolve a second same-direction exit on its own. When
  // the server didn't supply dirs (a client-side map-click route), fall back to reading
  // the direction off the current node's exits.
  const idx = mapState.tracePath.indexOf(current.id);
  let dir = (mapState.traceDirs && idx >= 0) ? mapState.traceDirs[idx] : null;

  // An elevator hop: the server handed us a button press rather than a direction,
  // because the car doesn't answer to `up`. Press it and stop stepping — the ride
  // finishes on the server's clock, and `elevator_doors` is what tells us to get
  // out (notifyElevatorDoors below). The ordinary confirmation path picks straight
  // back up from there, since `out` is a real move onto nextId.
  const ride = typeof dir === 'string' && dir.match(/^floor\s+(-?\d+)$/);
  if (ride) {
    autoPendingTarget = nextId;
    autoElevatorRide = { zone: nextId, n: Number(ride[1]) };
    sendCmd(dir);
    armAutoWalkWatchdog(AUTO_RIDE_WATCHDOG_MS);
    return;
  }

  if (!dir) dir = Object.entries(current.exits || {}).find(([, id]) => id === nextId)?.[0];
  if (!dir || !DIR_CMDS.includes(dir)) { stopAutoWalk("Auto-walk stopped: can't step off the route from here."); return; }
  autoPendingTarget = nextId; // so an exit picker can be answered toward this zone
  autoHopFrom = current.id;
  sendCmd(dir);
  // Confirmation-driven: wait for the server to report we've reached nextId
  // (notifyAutoWalkArrival) before pacing the next hop — don't blind-fire a timer that
  // could outrun the server and walk us off the plotted path. The watchdog re-evaluates
  // only if that confirmation never lands.
  armAutoWalkWatchdog();
}

// renderMinimap calls this on every confirmed position update. When the tile we were
// stepping toward becomes our current room, the hop is done — pace the next one. Cosmetic
// re-renders (avenue toggle, overlay changes) pass our unchanged standing tile, which can
// never equal the pending NEXT tile, so they never false-advance the walk.
export function notifyAutoWalkArrival(currentId) {
  if (!autoWalkArmed || autoPendingTarget == null) return;
  if (currentId !== autoPendingTarget) {
    // A late reply plus a queued step can land us past the hop we were waiting on.
    // Anywhere further along the route counts; anything else isn't our hop.
    const path = mapState.tracePath || [];
    const at = path.indexOf(currentId);
    if (at < 0 || at <= path.indexOf(autoPendingTarget)) return;
  }
  autoPendingTarget = null;
  autoElevatorRide = null;
  clearAutoWalkWatchdog();
  if (autoWalkTimer) clearTimeout(autoWalkTimer);
  autoWalkTimer = setTimeout(autoWalkStep, autoWalkDelay());
}

// The car we're riding has settled and its doors are standing open. Riding does not
// move you — you're still in the car — so the hop isn't done until we step out. Only
// act when the doors opened on the floor we actually pressed for: a car settling on
// somebody else's floor (or a stray signal) must not walk us out of it.
export function notifyElevatorDoors({ floor, zone } = {}) {
  if (!autoElevatorRide) return;
  if (zone ? zone !== autoElevatorRide.zone : floor !== autoElevatorRide.n) return;
  autoElevatorRide = null;
  sendCmd('out');
  // Back on the ordinary confirmation path: `out` is a real move onto the floor,
  // so notifyAutoWalkArrival paces the hop after it.
  armAutoWalkWatchdog();
}

// The lift we're about to step into isn't here yet: the hop stands, and the server takes it when the doors open.
export function notifyElevatorWait({ car } = {}) {
  if (!isAutoWalking() || autoPendingTarget == null || car !== autoPendingTarget) return;
  armAutoWalkWatchdog(AUTO_LIFT_WAIT_MS);
}
// The car has set off with us in it. It may be stopping for somebody else first, so each leg of the ride gets its own time.
export function notifyElevatorRide({ ms } = {}) {
  if (autoElevatorRide) armAutoWalkWatchdog(AUTO_RIDE_WATCHDOG_MS + (Number(ms) || 0));
}

export function startAutoWalk() {
  // Idempotent — clear any walk already in flight so a fresh route (e.g. the
  // Tablet's Auto button re-plotting) never leaves two step-timers racing.
  if (autoWalkTimer) { clearTimeout(autoWalkTimer); autoWalkTimer = null; }
  clearAutoWalkWatchdog();
  const current = (_lastMinimapNodes || []).find(n => n.is_current);
  const path = current ? effectiveTracePath(current.id) : null;
  if (!path || path.length < 2) { appendMsg('Auto-walk: no GPS route plotted.', 'system'); return; }
  autoWalkArmed = true;
  autoNoProgress = 0; autoLastZone = null;
  autoWalkBtn()?.classList.add('active');
  autoWalkStep();
}

// One-shot "auto-walk there now? (y/n)" prompt armed by a manual `gps` plot.
// The next typed line answers it (input.js): y/yes walks the just-plotted route,
// anything else lets it lapse. Cleared on any answer so it never lingers.
let autoWalkPromptPending = false;
export function armAutoWalkPrompt() { autoWalkPromptPending = true; }
export function isAutoWalkPromptPending() { return autoWalkPromptPending; }
export function answerAutoWalkPrompt(yes) {
  autoWalkPromptPending = false;
  if (yes) { autoAvoid.clear(); startAutoWalk(); } // fresh walk — forget prior obstacles
}

// `auto` command / Auto button: toggle the route walk. Armed-but-paused (arrived
// between quest legs) counts as "on" so a click turns the intent fully off.
export function toggleAutoWalk() {
  if (isAutoWalking() || autoWalkArmed) stopAutoWalk('Auto-walk stopped.');
  else { autoAvoid.clear(); startAutoWalk(); } // fresh walk — forget prior obstacles
}

// Cancel an in-progress (or armed-but-paused) walk from outside the module — a
// typed `stop`, or a blocked move (locked door, encumbrance) echoed back as an
// error. No-ops (and stays silent) if there was nothing to stop.
export function cancelAutoWalk(message) {
  if (!isAutoWalking() && !autoWalkArmed) return false;
  stopAutoWalk(message);
  return true;
}

// A move the walker sent came back as an error (a blocked entrance — locked door,
// gated apartment — that the road planner couldn't see). Instead of dead-stopping,
// mark that tile as avoid and re-plot AROUND it, so the walk problem-solves past the
// obstacle. Falls back to a clean stop when there's nothing to route around: the
// blocked tile IS the destination, no step was in flight, or the avoid budget is spent.
// Returns true if it handled the error (rerouted or stopped an active walk).
export function autoWalkBlocked(message) {
  if (!isAutoWalking()) return false;
  const destId = mapState.tracePath?.[mapState.tracePath.length - 1];
  const blocked = autoPendingTarget;
  const here = (_lastMinimapNodes || []).find(n => n.is_current)?.id;
  // Count consecutive blocks from this same tile — resets the moment we actually move
  // (a new standing tile), so a route past several locked buildings still gets the full
  // avoid budget, but a wall we can't leave at all stops after AUTO_BLOCK_MAX.
  if (here === autoBlockAnchor) autoBlockTries++; else { autoBlockAnchor = here; autoBlockTries = 1; }
  if (blocked && destId && blocked !== destId && autoAvoid.size < AUTO_AVOID_MAX && autoBlockTries <= AUTO_BLOCK_MAX) {
    autoAvoid.add(blocked);
    if (autoWalkTimer) { clearTimeout(autoWalkTimer); autoWalkTimer = null; }
    clearAutoWalkWatchdog();
    autoLastZone = null; autoPendingTarget = null; autoElevatorRide = null;
    requestReroute(destId);
    return true;
  }
  stopAutoWalk(message || 'Auto-walk stopped: the way ahead is blocked.');
  return true;
}

function wireMinimapAutoToggle() {
  const btn = autoWalkBtn();
  if (btn && !btn._wired) { btn._wired = true; btn.addEventListener('click', toggleAutoWalk); }
  // Run toggle: let the server flip player.running (it echoes run_state back).
  const rbtn = runBtn();
  if (rbtn && !rbtn._wired) { rbtn._wired = true; rbtn.addEventListener('click', () => sendCmd('run')); }
}
// Double-clicking any minimap (sidebar / HUD / mobile) opens the full-screen map.
// Delegated on document so it works no matter when the grids are created.
let _mmDblWired = false;
function wireMinimapDblClick() {
  if (_mmDblWired) return;
  _mmDblWired = true;
  document.addEventListener('dblclick', (e) => {
    // The HUD grid opens on a single tap (main.js); skip it here so it doesn't open twice.
    if (e.target?.closest?.('#minimap-grid, #minimap-grid-mob')) _mapOpener();
  });
}
function wireMinimapZoom() {
  const zin = document.getElementById('mm-zoom-in');
  const zout = document.getElementById('mm-zoom-out');
  if (zin && !zin._wired) { zin._wired = true; zin.addEventListener('click', () => stepMinimapZoom(1)); }
  if (zout && !zout._wired) { zout._wired = true; zout.addEventListener('click', () => stepMinimapZoom(-1)); }
  applyMinimapZoom(); // apply the persisted level + set initial button disabled states
}
function wireMinimap() { wireMinimapAutoToggle(); wireMinimapDblClick(); wireMinimapZoom(); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireMinimap);
else wireMinimap();

// luminanceTextColor lived here. It moved to scripts/content/derive.mjs as
// contrastText() and now runs at build time, so spec.text is already final — the
// renderer never picks a colour. (There were two of these, and they disagreed:
// the dev panel's returned a binary #111111/#eeeeee against this one's continuous
// grey, so the same tile was lettered differently in the editor and the game.)

// Slide the minimap in the direction of travel so a move reads as movement
// rather than a hard swap. Offset is one cell; the new frame starts shifted
// toward where you came from and slides to center (camera-follow feel).
const MM_SLIDE = { north:[0,-1], south:[0,1], east:[1,0], west:[-1,0] };
// Scale for z-transitions: up feels like rising (expand), down like descending (contract).
const MM_SCALE = { up: 1.18, down: 0.82 };

function slideMinimap(direction) {
  if (document.documentElement.getAttribute('data-motion') === 'off') return;
  for (const id of ['minimap-grid', 'minimap-grid-mob']) {
    const el = document.getElementById(id);
    if (!el || !el.animate) continue;
    const off = MM_SLIDE[direction];
    if (off) {
      el.animate(
        [{ transform: `translate(${off[0] * 1.6}em, ${off[1] * 1.6}em)` }, { transform: 'translate(0, 0)' }],
        { duration: 180, easing: 'ease-out' }
      );
    } else if (MM_SCALE[direction]) {
      // Z-level shift: fade+scale from the departure state into the new floor.
      const s = MM_SCALE[direction];
      el.animate(
        [{ opacity: 0, transform: `scale(${s})` }, { opacity: 1, transform: 'scale(1)' }],
        { duration: 220, easing: 'ease-out' }
      );
    } else if (direction === 'in' || direction === 'out') {
      // Portal/building transition: quick opacity dip.
      el.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: 200, easing: 'ease-in-out' }
      );
    }
  }
}

function minimapMessage(msg) {
  for (const id of ['minimap-grid', 'minimap-grid-mob', 'minimap-grid-hud']) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = `<span class="mm-msg">${msg}</span>`;
  }
}

// Toggle the void theming class on every minimap grid (dark ashen backdrop). Kept
// separate so the normal city render can clear it when you step back onto the grid.
function setMinimapCrossing(on) {
  for (const id of ['minimap-grid', 'minimap-grid-hud', 'minimap-grid-mob']) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('mm-crossing-mode', on);
  }
}

// ── Crossing mode: the void has no grid, so we render the branch-trail instead ──
// The void's exits are a convention: `north` is always "back the way you came"
// (`east` for a dead-end detour), `south` is "deeper", `east`/`west` off the trunk
// are a fork/divert or a risk-for-loot detour. We chart only what you'd honestly
// know — the trail behind you (walked), where you stand, and that it goes on into
// fog ahead (the layout ahead stays a blind gamble, per the design). Fork/detour
// options off your CURRENT room show as branch ticks.
const backDirOf = (n) => (n.void_detour ? 'east' : 'north');
const fwdDirOf = (n) => (n.void_detour ? null : 'south');

// The trail's inner markup (cap → walked → you → ahead → foot), from the minimap
// nodes. Pure + exported so the tablet Map app renders the identical "journey map"
// off the grid (tablet-os.js renderJourneyMap) — one source of truth for the void
// chart, mirroring how the minimap and tablet map share the city tiles.
export function crossingInnerHtml(nodes, current) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const isVoid = (n) => !!(n && n.void_crossing);

  // The walked trail behind: follow the "back" exit room to room (nearest first).
  const behind = [];
  let cur = current, guard = 0;
  while (guard++ < 5) {
    const b = byId.get(cur.exits?.[backDirOf(cur)]);
    if (!isVoid(b)) break;      // hit the origin gate (off the void map) or the window edge
    behind.push(b);
    cur = b;
  }

  // What's ahead: a dead-end (detour), the far gate (south leaves the void map onto
  // a region), or more trail into fog.
  let ahead;
  if (current.void_detour) ahead = 'dead';
  else {
    const sId = current.exits?.south;
    ahead = !sId ? 'none' : (byId.has(sId) ? 'fog' : 'gate');
  }

  // Branch options off where you stand (anything that isn't back or forward).
  const back = backDirOf(current), fwd = fwdDirOf(current);
  const branches = [];
  for (const [dir, tId] of Object.entries(current.exits || {})) {
    if (dir === back || dir === fwd) continue;
    const t = byId.get(tId);
    if (t?.void_detour) branches.push({ dir, kind: 'gamble' });
    else if (isVoid(t)) branches.push({ dir, kind: 'divert' });
  }

  // A short label rides beside each meaningful node so the trail reads at a glance —
  // which way is back, where you stand, what's ahead — instead of a column of bare dots.
  const lbl = (t) => `<span class="mm-x-lbl">${t}</span>`;
  const hotHere = !!current.void_hard;   // you're standing on a seeded hard node
  const hotBehind = behind.some(b => b.void_hard);
  let rows = '';
  // Top cue: the vertical axis points BACK the way you came (north), so mark it.
  if (behind.length) rows += `<div class="mm-x-row mm-x-cue"><span class="mm-x-node">↑</span>${lbl('the way back')}</div>`;
  for (const b of behind.slice().reverse())
    rows += `<div class="mm-x-row mm-x-walked${b.void_hard ? ' mm-x-hot' : ''}" title="${escapeHtml(b.name || 'the waste')}${b.void_hard ? ': bad ground, and you came through it' : ''}"><span class="mm-x-node">${b.void_hard ? '✷' : '●'}</span></div>`;
  const ticks = branches.map(br =>
    `<span class="mm-x-branch mm-x-${br.kind}" title="${br.dir}: ${br.kind === 'gamble' ? 'a risk-for-loot detour' : 'divert toward another region'}">${br.kind === 'gamble' ? '?' : '⋔'}</span>`
  ).join('');
  const hotTick = hotHere ? `<span class="mm-x-branch mm-x-hazard" title="hard ground, a rougher ambush lives here">⚠</span>` : '';
  rows += `<div class="mm-x-row mm-x-you${hotHere ? ' mm-x-hot' : ''}" title="${escapeHtml(current.name || 'the void')}">${lbl(hotHere ? 'bad ground' : 'you')}<span class="mm-x-node mm-x-here">◎</span>${ticks}${hotTick}</div>`;
  if (ahead === 'gate') rows += `<div class="mm-x-row mm-x-gate" title="the far gate"><span class="mm-x-node">⌂</span>${lbl('the gate')}</div>`;
  else if (ahead === 'fog') rows += `<div class="mm-x-row mm-x-fog"><span class="mm-x-node">⋯</span>${lbl('onward')}</div>`;
  else if (ahead === 'dead') rows += `<div class="mm-x-row mm-x-dead" title="a dead end"><span class="mm-x-node">▚</span>${lbl('dead end')}</div>`;

  // Spell out the branch ticks (⋔ / ? / ⚠) only when there are any — otherwise they're cryptic.
  const legendBits = [];
  if (branches.some(b => b.kind === 'divert')) legendBits.push('⋔ another way');
  if (branches.some(b => b.kind === 'gamble')) legendBits.push('? risk-for-loot');
  if (hotHere || hotBehind) legendBits.push('⚠ hard ground');
  const legend = legendBits.length ? `<div class="mm-x-legend">${legendBits.join(' · ')}</div>` : '';
  return `<div class="mm-x-cap">◈ THE VOID</div>`
    + `<div class="mm-x-trail">${rows}</div>${legend}`;
}

// Whether the player is currently out on a void crossing (the last minimap payload
// put them in a void_crossing room). Cheap read of the cached nodes — the tablet
// home grid uses it to make the Frontier app glow while you're mid-journey.
export function isOnCrossing() {
  return !!_lastMinimapNodes?.find(n => n.is_current)?.void_crossing;
}

// THE ROAD UNDER THE TRAIL. Set by the `mmroad` packet (plugins/trucking/mmroad.js), which sends
// one per room rather than one per tick, and sends `null` on the way out — so this is cleared by a
// message rather than by anyone here having to notice. A stale window would be a sidebar showing a
// highway that is not there, which reads as a render fault rather than the state fault it is.
let _road = null;
export function setRoadWindow(road) {
  const had = !!_road;
  _road = road && Array.isArray(road.cells) && road.cells.length ? road : null;
  // ⚠ REPAINT ON THE CLEAR TOO, and with no nodes if that is all there is. Guarding this on
  // `_lastMinimapNodes` meant the road could never appear for anyone whose first payload of the
  // session was the road itself — and, worse, that dropping the road left the last road frame on
  // screen until something else happened to re-render.
  if (_road || had) renderMinimap(_lastMinimapNodes);
}

// Ground tints. Deliberately the same reading as the cab GPS — the tarmac and anything with mass
// on it are what you look at, and everything else is a tint to put them against.
const MM_BIOME = {
  urban: '#1b1f24', city: '#1b1f24', grass: '#16241a', grassland: '#16241a',
  forest: '#122019', marsh: '#152220', water: '#0e2030', sand: '#241f16',
  desert: '#241f16', redrock: '#2a1a16', waste: '#1d1a17', ash: '#1a1a1c', snow: '#232a30',
};

// Paint one road window. Three things only — the ground, the tarmac, and anything with mass on it
// — which is exactly what the cab GPS paints, for the reason the cab gives: a GPS that tried to
// render the world would be a second renderer, and a map is a generalisation.
function paintRoad(cv, road) {
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  g.fillStyle = '#05080b'; g.fillRect(0, 0, W, H);
  const rows = road.cells, n = rows.length;
  const cw = W / n, ch = H / n;
  for (let ry = 0; ry < n; ry++) {
    const row = rows[ry];
    if (!row) continue;
    for (let rx = 0; rx < row.length; rx++) {
      const c = row[rx];
      if (!c) continue;
      g.fillStyle = c.bt ? '#2b333d' : c.road ? '#3c4249' : MM_BIOME[c.biome] || '#131a16';
      g.fillRect(rx * cw, ry * ch, cw + 0.6, ch + 0.6);
      if (c.bt) { g.fillStyle = 'rgba(150,170,195,0.22)'; g.fillRect(rx * cw, ry * ch, cw + 0.6, ch + 0.6); }
    }
  }
  // WHICH WAY YOU ARE POINTED, as an arrow rather than a dot — a dot tells you where you are, which
  // you knew. Offset by the sub-tile lead so it sits where you actually are instead of snapping to
  // the middle of a tile.
  const ax = W * 0.5 + (road.ox || 0) * cw, ay = H * 0.5 + (road.oy || 0) * ch;
  const r = Math.max(3, Math.min(W, H) * 0.055);
  g.save();
  g.translate(ax, ay); g.rotate(((road.heading || 0) * Math.PI) / 180);
  g.fillStyle = '#8fe6c8';
  g.beginPath(); g.moveTo(0, -r * 1.5); g.lineTo(r, r); g.lineTo(0, r * 0.45); g.lineTo(-r, r);
  g.closePath(); g.fill();
  g.restore();
}

// `current` is derived rather than passed now: the two callers disagreed about whether they had
// one, and out on a road driven from a cab there may be no usable node payload at all. The trail
// simply does not draw when there is nothing to draw it from — which is the honest picture, and
// leaves the road window as the whole map rather than putting a wrong trail under it.
function renderCrossing(nodes, direction) {
  const current = Array.isArray(nodes) ? nodes.find(n => n.is_current) : null;
  const trail = current?.void_crossing ? crossingInnerHtml(nodes, current) : '';
  setMinimapCrossing(true);
  // ⚠ BOTH, NOT A CHOICE — the same call the cab makes with its own corridor map. The window is the
  // instrument and the trail is the ribbon under it: the picture cannot tell you that a branch is a
  // dead end or that the next room is the gate, and the trail cannot show you the bend you are
  // already in. Either alone is a worse map than the two together.
  const html = _road
    ? `<div class="mm-crossing has-road"><canvas class="mm-road" width="180" height="180"></canvas>${trail}</div>`
    : `<div class="mm-crossing">${trail}</div>`;

  applyMinimapZoom();
  for (const id of ['minimap-grid', 'minimap-grid-hud', 'minimap-grid-mob']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.innerHTML = html;
    // Painted AFTER the markup is mounted, and once per container, because there are three of them
    // and a canvas that is not in the document yet has nothing to paint into.
    if (_road) {
      const cv = el.querySelector('.mm-road');
      if (cv) { try { paintRoad(cv, _road); } catch { /* a window we cannot draw is not worth killing the map for */ } }
    }
  }
  if (direction) slideMinimap(direction);
}

// The window radius: ALWAYS the zoom level the player picked, everywhere.
//
// There used to be an auto-fit here (`fitRadius`) that shrank the window to the
// content's extent inside a building, so a handful of rooms wouldn't sit marooned in
// a mostly-empty 9×9. The trouble is that it measured the extent FROM THE PLAYER, and
// the player moves: walking a 3-tall map like the Paper Tomb, the furthest room is 2
// away at one end and 1 away in the middle, so the radius flipped between steps and
// the whole map visibly zoomed in and out as you walked from room to room.
//
// A radius that changes on its own is worse than empty cells, so it's gone. The zoom
// buttons are the only thing that changes scale. (If small interiors ever need to
// fill the widget again, fit to the map's own BOUNDING BOX rather than to the
// distance from the player — that's a property of the place, so it holds still while
// you walk around inside it.)
export function zoomRadius() { return MM_ZOOM[mmZoom].R; }

// ── Shared layout / glyph / tooltip helpers ──────────────────────────────────
// Hoisted out of the render body so the canvas renderer draws from exactly the
// same decisions the DOM one makes. Anything here is a pure function of a node —
// no DOM, no module state beyond the overlay mode, which is passed in.

const DIR_OFFSET = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

// Where each node sits, in tiles, relative to the player. Two sources, in order:
// the authored grid (the only one that's stable frame to frame, and the only one
// the tile cache can key off), then a BFS walk of the exit graph for interiors
// whose rooms carry no coords. The BFS layout is re-derived from wherever you're
// standing, so it SHIFTS every step — `virtual` flags that for callers who care.
function layoutCoords(nodes, current, byId) {
  const coords = new Map();
  if (gridOk(nodes, current)) {
    for (const n of nodes) {
      if (n.map_id === current.map_id && n.grid_z === current.grid_z && n.grid_x != null && n.grid_y != null) {
        coords.set(n.id, [n.grid_x - current.grid_x, n.grid_y - current.grid_y]);
      }
    }
  }
  if (coords.size) return { coords, virtual: false };

  coords.set(current.id, [0, 0]);
  const queue = [current.id];
  const seen = new Set([current.id]);
  while (queue.length) {
    const id = queue.shift();
    const node = byId.get(id);
    const [x, y] = coords.get(id);
    if (!node) continue;
    for (const [dir, targetId] of Object.entries(node.exits || {})) {
      if (!DIR_OFFSET[dir] || !byId.has(targetId) || seen.has(targetId)) continue;
      const [dx, dy] = DIR_OFFSET[dir];
      coords.set(targetId, [x + dx, y + dy]);
      seen.add(targetId);
      queue.push(targetId);
    }
  }
  return { coords, virtual: true };
}

// A named zone-icon SVG (spec.feature → assets/zone-icons/<name>.svg) is the tile's
// footprint, drawn as a CSS mask so it takes the tile's text colour. The canvas
// renderer reproduces the tint with a source-in composite; ICON_NAME_RE is shared so
// both paths reject the same names before building a URL.
export const ICON_NAME_RE = /^[a-z0-9_-]+$/i;
const iconSvg = (name) => ICON_NAME_RE.test(name || '')
  ? `<span class="mm-icon" style="--zi:url(/assets/zone-icons/${name}.svg)"></span>` : '';

// ONE CHANNEL. Both layers a tile can stand on top of its ground come from the spec
// the build derived (scripts/content/derive.mjs), so this file no longer decides what
// a tile is: `spec.feature` is the footprint SVG, `spec.label` is the code someone
// reads. There used to be a second, separately-computed `node.icon_svg`, and an
// `isBuilding()` predicate here that the tablet spelled differently — which is how the
// two screens came to disagree about which tiles wear a label.
// A building over several tiles (spec.span, derived) draws one footprint across its
// whole box: a square of the box's short side, centred, of which each tile shows its
// own slice. In tile units, so the DOM maps take it as percentages and the canvas as t.
export function spanRect(span) {
  const s = Math.min(span.w, span.h) * 0.9;
  return { x: (span.w - s) / 2 - span.x, y: (span.h - s) / 2 - span.y, s };
}
export const spanSvg = (span, cls = 'mm-span') => {
  if (!span || !ICON_NAME_RE.test(span.icon || '')) return '';
  const r = spanRect(span), pct = (v) => `${(v * 100).toFixed(2)}%`;
  return `<span class="${cls}" style="--zi:url(/assets/zone-icons/${span.icon}.svg);left:${pct(r.x)};top:${pct(r.y)};width:${pct(r.s)};height:${pct(r.s)}"></span>`;
};
const baseSym = (node) => spanSvg(node.spec?.span) || iconSvg(node.spec?.feature) || (node.enterable
  ? '▣ ' // pass-through building tile: a door you enter, not a room you stand in
  : (node.sanctuary ? '◆ ' : '')); // bare tile — no marker glyph (#, ⸪., …)

// `spec.label.kind` decides what the overlay toggle is allowed to do, so the toggle
// cannot reach a tile that has no business toggling:
//   building  a navigable code — Labels mode replaces the graphic with a solid box
//   room      an apartment designation — a code, so it follows Labels too
//   mark      an AUTHORED `zones.marker`. The tile's own drawing, so it survives every
//             mode. Derived codes are annotations and toggle; a glyph a human placed
//             is not, and this is the only kind a human can produce.
// A road has no label key at all, which is why no mode can touch it — it draws from
// spec.feature, in the base layer, where the toggle has never reached.
//
// The canvas renderer answers the same three questions through glyphPlan() below —
// keep them in step, or the two renderers disagree about which tiles wear a label.
function symFor(node, overlay) {
  const lbl = node.spec?.label || null;
  if (lbl?.kind === 'mark') return baseSym(node) + `<span class="map-bld-ov map-bld-mark">${escapeHtml(lbl.text)}</span>`;
  // Labels: hide the building graphic entirely and show the code filling the tile
  // square (map-bld-label turns the tile into a solid labelled box). No label ⇒ draw
  // the bare tile, not the building furniture — falling through would stamp the
  // building-type glyph on an unmarked interior room.
  if (overlay === 'labels' && lbl) return `<span class="map-bld-ov map-bld-label">${escapeHtml(lbl.text)}</span>`;
  return baseSym(node);
}

// The same decision as symFor, as data rather than markup, so the canvas path can
// draw it. `icon` is a spec.feature name (or null), `mark`/`label` the text layers.
export function glyphPlan(node, overlay) {
  const lbl = node.spec?.label || null;
  const icon = ICON_NAME_RE.test(node.spec?.feature || '') ? node.spec.feature : null;
  const span = node.spec?.span && ICON_NAME_RE.test(node.spec.span.icon || '') ? node.spec.span : null;
  const fallback = (icon || span) ? null : (node.enterable ? '▣' : (node.sanctuary ? '◆' : null));
  if (lbl?.kind === 'mark') return { icon, span, fallback, mark: lbl.text, label: null };
  if (overlay === 'labels' && lbl) return { icon: null, span: null, fallback: null, mark: null, label: lbl.text };
  return { icon, span, fallback, mark: null, label: null };
}

// Hover tooltip: zone name, its district, street name(s), plus any building(s).
// RETURNS RAW TEXT. The DOM path puts it in a `title="…"` attribute and must
// escapeHtml() it at the call site; the canvas path assigns it to `canvas.title`,
// a property, where escaping would show the entities literally.
export function titleFor(node) {
  // A shut way in says so where the invitation used to be. Both renderers share
  // this, so the DOM tile and the canvas tile can never describe the same door
  // differently.
  const enterWord = node.shut ? 'closed' : 'enter';
  const parts = [node.enterable && node.building_name ? `${node.building_name}: ${enterWord}` : node.name];
  if (node.district?.name) parts.push(node.district.name);
  if (node.artery?.length) parts.push(node.artery.join(' / '));
  if (node.buildings?.length) parts.push(node.buildings.join(', '));
  return parts.join('\n');
}

// ── DOM renderer (the fallback; see renderMinimap for the dispatcher) ────────
function renderMinimapDom(nodes, direction) {
  const current = nodes.find(n => n.is_current);
  const byId = new Map(nodes.map(n => [n.id, n]));
  const { coords } = layoutCoords(nodes, current, byId);

  // Edge-to-edge 1:1: a 9×9 tile window (x,y ∈ −R..R), one cell per tile — tiles
  // touch and roads/buildings render their own spec.feature footprint, so there are
  // no connector/gap cells (mirrors the full-map popup).
  const R = zoomRadius();
  const gCols = 2 * R + 1, gRows = gCols;
  const cell = Array.from({ length: gRows }, () => new Array(gCols).fill(null));
  const inWin = (x, y) => x >= -R && x <= R && y >= -R && y <= R;
  for (const [id, [x, y]] of coords) {
    if (inWin(x, y)) cell[y + R][x + R] = id;
  }

  const overlay = mapState.avenueOverlay || 'labels'; // none | labels

  // Route trace (shared with the full map): the plotted route is drawn as an accent
  // line through tile centres (an SVG laid over the grid, built after the cell loop),
  // matching the full map's polyline rather than highlighting boxes.
  const tracePath = effectiveTracePath(current.id) || [];

  // Overworld water: when standing on map_world we can map an empty window cell back
  // to its absolute grid coord (current.grid_x/y + its offset) and tint the bay corners.
  const worldMap = current.map_id === 'map_world' && current.grid_x != null && current.grid_y != null;

  let html = '';
  for (let r = 0; r < gRows; r++) {
    for (let c = 0; c < gCols; c++) {
      const id = cell[r][c];
      if (!id) {
        if (worldMap && isWorldWaterVoid('map_world', current.grid_x + (c - R), current.grid_y + (r - R)))
          html += `<span class="mm-c mm-room mm-terr mm-water mm-styled" style="background-color:${WATER_VOID_FILL}" title="Coldwater Bay"></span>`;
        else html += `<span class="mm-c mm-void"></span>`;
        continue;
      }
      const node = byId.get(id);
      if (!node) { html += `<span class="mm-c mm-void"></span>`; continue; }
      if (node.is_current) {
        // The tile you're standing on renders like any other tile — terrain fill,
        // road connector, icon/label glyph, door marks — with the beacon layered
        // BETWEEN the glyph and the door marks (see .mm-current::before/::after,
        // z-index 2, against .mm-edge at 3). Standing somewhere must
        // not blank out what's there: the beacon is a small centred dot+ring that
        // sits over the tile, not a swatch that replaces it.
        const cs = [];
        const cterr = terrainOf(node);
        if (node.spec?.fill) cs.push(`background-color:${node.spec.fill}`);
        else if (node.district?.color) { const [dr, dg, db] = hexToRgb(node.district.color); cs.push(`background-color:rgba(${dr},${dg},${db},0.20)`); }
        const cInk = poiInk(node);
        if (cInk) cs.push(`color:${cInk}`, `--poi-ink:${cInk}`);
        const cterrCls = cterr ? ` mm-terr mm-${cterr} mm-styled` : '';
        const cStyle = cs.length ? ` style="${cs.join(';')}"` : '';
        html += `<span class="mm-c mm-room mm-current${cterrCls}"${cStyle} title="${escapeHtml(titleFor(node))}">${symFor(node, overlay)}${doorMarks(node, 'mm')}</span>`;
        continue;
      }
      // (District clipping is gone. The sidebar renders every tile in the window,
      // regardless of district, so neighbouring districts stay in place instead of
      // being fogged to void — which is what the gateway/foreign-tile branches that
      // used to sit here were for. They had been unreachable behind an always-true
      // predicate for months.)
      //
      // Authored bg wins; otherwise a faint district tint so the sidebar reads as
      // coloured neighborhood regions, not a uniform code-grid.
      // Everything a tile looks like comes from spec — resolved at BUILD time by
      // scripts/content/derive.mjs, never recomputed here. The district tint is the
      // one thing left: it is a per-viewer overlay, not a property of the tile.
      const styles = [];
      const fill = node.spec?.fill || null;
      if (fill) styles.push(`background:${fill}`);
      else if (node.district?.color) { const [dr, dg, db] = hexToRgb(node.district.color); styles.push(`background:rgba(${dr},${dg},${db},0.20)`); }
      if (node.spec?.text) styles.push(`color:${node.spec.text}`);
      let styled = (fill || node.spec?.text) ? ' mm-styled' : '';
      // Terrain override (road / water / grass): a seamless flat fill. Roads become
      // grey asphalt with yellow markings (the road SVG mask inherits `color`); water
      // and grass drop their marker text for a clean coloured expanse. No terrain
      // carries a texture — the .mm-<terrain> class only kills the tile border now.
      let content = symFor(node, overlay);
      const terr = terrainOf(node);
      if (terr) {
        // Terrain paints the GROUND. Whatever stands on that ground is a separate
        // layer and survives the fill: an authored flags.icon SVG (a statue, a
        // helipad, an AA nest), the ▣ door marker, a building's overlay glyph or
        // label. Painting the statue's square `park` must not delete the statue —
        // symFor() already emits nothing for a bare tile, so there is no stray
        // marker text here to blank, only meaning.
        // Roads and dirt roads need no branch any more: their yellow/tan markings
        // are just the palette's `text` for that terrain (auto_tile says the
        // connector SVG in spec.feature is doing the drawing).
        styles.length = 0;
        styles.push(`background-color:${node.spec.fill}`, `color:${node.spec.text}`);
        styled = ' mm-styled';
      }
      // Landmark ink, after the terrain branch so it wins: a building standing on
      // painted ground still draws its footprint in its own colour.
      const pInk = poiInk(node);
      // `--poi-ink` is the Labels-mode half: .map-bld-label is white-on-black by default
      // and reads the var when a landmark set one, so the code takes the colour the
      // footprint would have had. The black stroke is what keeps it legible either way.
      if (pInk) { styles.push(`color:${pInk}`, `--poi-ink:${pInk}`); styled = ' mm-styled'; }
      const terrCls = terr ? ` mm-terr mm-${terr}` : '';
      // Perimeter wall. `spec.curtain` is the derived list of the tile's OWN EDGES the
      // wall stands on (see deriveCurtain in scripts/content/derive.mjs), so a class per
      // face puts the stroke on the boundary rather than a ring around the whole tile —
      // the run reads as one continuous line, a corner as an L, and the tile's middle
      // stays clear, because a player who walks onto this tile is standing BEHIND the
      // wall and not inside it.
      // The fallback below is the shimmer ring this used to be, and it is not dead code:
      // a database whose zone_derived is stale carries no faces, and a wall that renders
      // as nothing at all is worse than one that renders as a ring.
      // Glacis is a ZONE, not a wall — it keeps its ring in both paths.
      const cwFaces = node.spec?.curtain || '';
      let perimCls = '';
      if (cwFaces) {
        perimCls = ' mm-cw' + (node.perimeter_gate ? ' mm-gate mm-cw-gate' : '');
        for (const d of cwFaces) perimCls += ` mm-cw-${d}`;
      } else if (node.perimeter_gate) perimCls = ' mm-gate mm-curtain';
      else if (node.curtain) perimCls = ' mm-curtain';
      else if (node.glacis) perimCls = ' mm-glacis';
      // The Media Lot's wall: the same edges and the same gap for its gate, in the lot's own ink.
      const lotFaces = (node.spec?.lot_wall || '') + (node.spec?.lot_gate || '');
      if (lotFaces) {
        perimCls += ' mm-cw mm-lw' + (node.spec?.lot_gate ? ' mm-cw-gate' : '');
        for (const d of lotFaces) perimCls += ` mm-cw-${d}`;
      }
      const styleAttr = styles.length ? ` style="${styles.join(';')}"` : '';
      const unreach = node.reachable === false ? ' mm-unreachable' : '';
      // Enterable buildings are doors, not rooms — clickable (action-link + data-dest
      // rides main.js's delegated handler, sending `go <building name>`).
      const dangerCls = node.enterable ? 'safe' : (node.danger || 'safe');
      // A building a law is holding shut (shop hours) keeps its outline and its click
      // — the refusal is where the opening time is actually said, so walking into it
      // is still the useful thing to do — but the outline goes red rather than accent.
      const enterCls = node.enterable ? ` mm-building action-link${node.shut ? ' mm-shut' : ''}` : '';
      const enterAttrs = node.enterable && node.building_name
        ? ` data-action="go" data-target="${escapeHtml(node.building_name)}" data-dest="${escapeHtml(node.building_name)}"`
        : '';
      const cls = `mm-c mm-room danger-${dangerCls}${styled}${unreach}${enterCls}${terrCls}${perimCls}`;
      html += `<span class="${cls}"${styleAttr}${enterAttrs} title="${escapeHtml(titleFor(node))}">${content}${doorMarks(node, 'mm')}</span>`;
    }
  }
  // GPS route line: an accent polyline through the centres of the route tiles that
  // fall inside this window, laid over the grid as an SVG spanning every track (so it
  // aligns with the centred cells without pixel math). viewBox is in tile units.
  const gpsPts = [];
  for (const id of tracePath) {
    const co = coords.get(id);
    if (!co) continue;
    const [x, y] = co;
    if (!inWin(x, y)) continue;
    gpsPts.push(`${(x + R + 0.5).toFixed(2)},${(y + R + 0.5).toFixed(2)}`);
  }
  if (gpsPts.length > 1)
    html += `<svg class="mm-gps-svg" viewBox="0 0 ${gCols} ${gRows}" preserveAspectRatio="none"><polyline class="mm-gps-line" points="${gpsPts.join(' ')}"/></svg>`;

  applyMinimapZoom(); // keep the grid tracks in step before painting the cells
  for (const id of ['minimap-grid', 'minimap-grid-mob', 'minimap-grid-hud']) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  }
  if (direction) slideMinimap(direction);
}

// ── The dispatcher ───────────────────────────────────────────────────────────
// Everything that must happen on EVERY payload regardless of which renderer
// draws it lives here: the node cache auto-walk reads, the arrival notify, and
// the void-crossing branch. Put any of it inside a renderer and it dies the
// moment the other one is selected.
//
// The canvas path is the default and the DOM path is the fallback, kept live
// rather than deleted so `mm_canvas=0` is a one-key escape from a driver bug.
// Any throw out of the canvas renderer disables it for the rest of the session —
// a minimap that renders the old way beats a minimap that doesn't render.
// Settings → Layout → "Minimap" (smooth | classic | aerial) is the user-facing switch;
// `mm_canvas=0` in localStorage is the hard override for a machine that can't get
// as far as the tablet.
// AERIAL IS THE CANVAS PATH WITH THE CITY SEEN FROM ABOVE: the same tiles, camera and clicks, with
// every building's roofs drawn over the ground from assets/plan/plan.json (scripts/map/plan-bake.mjs)
// and you and your party as dots where you really are (plugins/aerialmap's map_peers). The server
// sends those only to a client that has said its map is the aerial one (map_watch), so the setting
// tells it, and says so again on every new socket (aerialRewatch, from auth_success).
const canvasAllowed = () => { try { return localStorage.getItem('mm_canvas') !== '0'; } catch { return true; } };
let mmCanvas = true, mmAerial = false;
try {
  const mode = loadSettings().minimapRender || 'smooth';
  mmCanvas = canvasAllowed() && mode !== 'classic';
  mmAerial = mmCanvas && mode === 'aerial';
} catch {}

/** Settings hook (window._applyMinimapRender, registered in main.js). Re-renders
 *  the cached payload so the pill takes effect without waiting for a move. Takes the
 *  mode ('smooth' | 'classic' | 'aerial'); a boolean is the old smooth-or-not. */
export function setMinimapRender(mode) {
  if (mode === true) mode = 'smooth'; else if (mode === false) mode = 'classic';
  const next = canvasAllowed() && mode !== 'classic';
  const aerial = next && mode === 'aerial';
  if (next === mmCanvas && aerial === mmAerial) return;
  const wasAerial = mmAerial;
  mmCanvas = next; mmAerial = aerial;
  setAerial(aerial);
  if (aerial !== wasAerial) sendRaw({ type: 'map_watch', on: aerial });
  if (!mmCanvas) hideCanvas();
  if (_lastMinimapNodes) renderMinimap(_lastMinimapNodes);
}

/** A new socket (auth_success): the server's watcher list is per connection. */
export function aerialRewatch() { if (mmAerial) sendRaw({ type: 'map_watch', on: true }); }

/** map_peers: you and your party, absolute tiles, for the aerial camera and its dots. */
export function setAerialPeers(peers) { if (mmAerial) canvasPeers(Array.isArray(peers) ? peers : []); }

export function renderMinimap(nodes, direction) {
  // ⚠ THE ROAD WINDOW DECIDES, NOT THE NODE PAYLOAD, and getting that the wrong way round is why
  // the highway did not appear the first time this shipped.
  //
  // The obvious gate is `current.void_crossing` — ask the nodes whether you are in the void — and
  // it is wrong for the case this feature exists for. Once you are in a cab the server stops
  // sending `minimap` at all: the cab owns the view, and the last node payload the client received
  // is the CITY STREET you set off from. So the `mmroad` packet would arrive, this would re-render,
  // the stale nodes would say `void_crossing: false`, and it would draw Marrow Street while the
  // windscreen showed a road sign for the Reach.
  //
  // The road window is pushed by the server precisely when you are on a road and cleared precisely
  // when you are not (plugins/trucking/mmroad.js), so it is the fresher and more direct answer to
  // the only question being asked. It wins, and it does not need nodes at all — which it must not,
  // because out here there may not be any worth having.
  if (_road) { hideCanvas(); renderCrossing(nodes || _lastMinimapNodes, direction); return; }
  if (!nodes || !nodes.length) { hideCanvas(); minimapMessage('(unmapped)'); return; }
  const current = nodes.find(n => n.is_current);
  if (!current) { hideCanvas(); minimapMessage('(unmapped)'); return; }

  _lastMinimapNodes = nodes;
  notifyAutoWalkArrival(current.id); // confirmation-driven auto-walk: advance only when we actually arrive

  // Off the grid: a waste-crossing room isn't on the world map, so drop the city
  // renderer for a stylized "you are in the void" trail view (walked → you → fog).
  // The void has no tiles to draw, so the canvas stands down entirely.
  if (current.void_crossing) { hideCanvas(); renderCrossing(nodes, direction); return; }
  setMinimapCrossing(false);

  // Inside a building with a baked plan (scripts/map/floorplan-bake.mjs): the floor as it is, not a cell per room.
  floorplanReady(() => { if (_lastMinimapNodes) renderMinimap(_lastMinimapNodes, null); });
  const floor = floorplanSvg(current);
  if (floor) {
    hideCanvas();
    for (const id of ['minimap-grid', 'minimap-grid-mob', 'minimap-grid-hud']) {
      const el = document.getElementById(id);
      if (el) el.innerHTML = floor;
    }
    return;
  }

  if (mmCanvas) {
    try {
      if (renderMinimapCanvas(nodes, current, direction, mmAerial)) return;
    } catch (e) {
      mmCanvas = false;
      hideCanvas();
      console.error('[minimap] canvas renderer failed — falling back to DOM', e);
    }
  }
  hideCanvas(); // hands the grid divs back before the DOM path fills them
  renderMinimapDom(nodes, direction);
}

// Land-use / function colour key for the default map view. Keys + colours match
// server mapFunc() (movement.js) — keep synced.
// The district legend — SERVED, never written here. This was a hand-kept copy of
// the server's district registry, and it did exactly what a hand-kept copy does:
// four districts added over the past months were never copied across — wilds,
// sewer, yards and longwatch — so the regional map gave them no tint, no legend
// row and no tooltip. The Wilds alone is 3,471 tiles, the largest district in the
// game, rendering as a hole in the legend nobody could see the cause of.
//
// It is filled from /api/districts at boot (main.js), off the same rows the engine
// resolves districtFor() against, so a district authored in the Studio appears here
// with no code change at all. Empty until that lands: every read site already
// guards with `?.` or a default, because a tile can carry a func the legend has
// never heard of — which is precisely how the drift stayed invisible.
export const FUNC_LEGEND = {};

/** Fill the legend from the server's registry. Mutates in place — importers hold
 *  the binding, and reassigning would leave every one of them on the empty object. */
export function setDistrictLegend(districts) {
  for (const k of Object.keys(FUNC_LEGEND)) delete FUNC_LEGEND[k];
  for (const [key, d] of Object.entries(districts || {})) {
    FUNC_LEGEND[key] = { label: d.label || d.name || key, color: d.color };
  }
  return Object.keys(FUNC_LEGEND).length;
}

// Street tint: a connector inherits meaning from the tiles it joins. In zone/interior
// view it takes the *higher* danger of its two endpoints (so any street touching a
// lethal tile glows red); in regional view it blends the two land-use colours.
const DANGER_RANK = { safe: 0, low: 1, medium: 2, high: 3, lethal: 4 };
export function hexToRgb(hex) {
  const h = (hex || '').replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
// Landmark classes — the glyphs must match the server POI_ICON in movement.js, and the
// keys must match world.js's POI_BY_BUILDING, which is where a building is filed.
//
// The colour is the map's find-it-at-a-glance layer: a tile's building footprint is
// drawn in its landmark's ink instead of the palette's, so an airfield, a depot, a
// clinic and a shop are four colours on the map rather than four grey rooftops with
// names you have to open the tablet to read. It is deliberately the ICON that takes
// the colour and never the tile fill — the fill is the ground, which derive.mjs
// resolved from the terrain palette, and a renderer that repaints it is inventing a
// colour no author chose. See poiInk() for the two tiles this is allowed to reach.
export const POI_LEGEND = {
  residence:  { icon: '⌂', label: 'Residence',      color: '#8fcf7a' },
  restaurant: { icon: '🍽', label: 'Restaurant',     color: '#f2913c' },
  grocery:    { icon: '🛒', label: 'Grocery',        color: '#e8b91f' },
  shops:      { icon: '$', label: 'Shops & trade',  color: '#3fbfae' },
  nightlife:  { icon: '♥', label: 'Nightlife',      color: '#e0569a' },
  medical:    { icon: '⚕', label: 'Medical',        color: '#e8737f' },
  civic:      { icon: '🏛', label: 'Civic & law',    color: '#7f9cff' },
  industry:   { icon: '⚙', label: 'Industry',       color: '#a08a76' },
  airfield:   { icon: '✈', label: 'Airfield',       color: '#5ec8ff' },
  depot:      { icon: '🚚', label: 'Freight depot',  color: '#8b46c7' },
  fuel:       { icon: '⛽', label: 'Fuel & charging', color: '#b478e8' },
  military:   { icon: '⌖', label: 'Military',       color: '#e05a4c' },
  stairs:     { icon: '⇕', label: 'Stairs (up/down)', color: '#8f99a6' },
};

// Every ink here also has to work as a PLATE in Labels mode — the box takes the colour and
// the two-letter code stays white on top of it — so these are chosen to hold white text,
// not to be light. Grocery and restaurant are one hue apart on purpose, as are the freight
// depot and the fuel stop: near in kind, near in colour, still tellable apart at a 12px
// tile. Ground freight is deliberately NOT a blue — the map already spends blue on the
// airfield and on civic, and a third one made a depot read as one of those at a glance.
// The landmark ink for a tile, or null to leave it on the palette's own colour.
//
// Only a BUILDING takes it. The server derives a tile's POI from its neighbours too
// — that is what makes the tablet's landmark row useful on a street corner — and a
// street that inherited a shop's category would have its lane markings repainted
// gold, which is the one thing on this map that must stay legible as a road. So the
// tint reaches a facade or an enterable door and nothing else.
export function poiInk(node) {
  if (!mapState.poiColor) return null;
  if (!node?.poi) return null;
  if (!node.enterable && !node.building_type) return null;
  return POI_LEGEND[node.poi]?.color || null;
}

// (The building-type emoji overlay — BUILDING_ICON, the map's third "icons" mode —
// is gone. A glyph stamped on top of the rooftop footprint fought the tile art it
// sat on and said less than the authored `marker` acronym does. The map now has two
// modes: plain tiles, or lettering. The server-side BUILDING_TYPE_ICON in world.js
// is a different thing and still live — that's the rooftop SVG footprint itself.)

// Tileable terrain styling (server `terrain` field). Roads recolour to grey asphalt
// with yellow lane markings; every other terrain is a seamless coloured expanse. The
// .mm-<terrain> / .map-<terrain> classes carry no art any more — they only drop the
// tile border so neighbours read as one surface.
const TERRAIN = new Set(['road', 'dirt_road', 'weighbridge', 'water', 'grass', 'park', 'forest', 'asphalt', 'concrete', 'dirt', 'sand', 'gravel', 'dock', 'scrub', 'redrock', 'ash', 'marsh', 'sewer', 'hardpan', 'alkali', 'cliff', 'plateau']);
// (Every painted surface keeps whatever stands on it — see the terrain branch in the
// cell loop. There is no longer a glyph-keeping subset: blanking icons and building
// overlays on painted ground was the bug that hid the Fisherman Statue.)
// TERRAIN_FILL is gone. Every colour on this map now arrives already resolved in
// node.spec, built by scripts/content/derive.mjs from content/map/terrain.json.
// There used to be three copies of this table — here, the tablet, and the dev
// panel — and they had drifted: redrock was #6f3524 in the game and #9e4a30 in
// the editor, so for 2,996 tiles the map an author painted was not the map a
// player saw. One palette, resolved once, at build time.

// The terrain CLASS for styling hooks (.mm-<terrain> textures) — a name, not a
// colour. spec.minimap_class is what derive resolved; the payload's node.terrain
// stays as the fallback for a transient zone, which has no derived row.
export function terrainOf(node) {
  const t = node?.spec?.minimap_class || node?.terrain || null;
  return t && TERRAIN.has(t) ? t : null;
}

// Cosmetic open water — Coldwater Bay. The overworld (`map_world`) has empty grid
// cells in its north-west and north-east corners where the bay lies; rather than
// author zones for open water we tint those VOID cells as water on the minimap + the
// tablet map. Bounds are absolute world grid coords (north = smaller grid_y). Only
// EMPTY cells are ever filled, so land tiles overlapping a band stay untouched.
const WATER_VOID_REGIONS = [
  (x, y) => x <= 890 && y <= 901, // north-west bay
  (x, y) => x >= 928 && y <= 908, // north-east bay
];
export function isWorldWaterVoid(mapId, x, y) {
  if (mapId !== 'map_world' || x == null || y == null) return false;
  return WATER_VOID_REGIONS.some(fn => fn(x, y));
}
// Absolute [x,y] for an overworld tile from its id (zone_district_<x>_<y>), or null.
// Lets the tablet map recover absolute world coords from its center-relative tiles.
const DISTRICT_ID_RE = /^zone_district_(\d+)_(\d+)$/;
export function districtCoord(id) {
  const m = DISTRICT_ID_RE.exec(id || '');
  return m ? [+m[1], +m[2]] : null;
}
// Match the authored Coldwater water zones' bg_color (dark teal) so the cosmetic bay
// reads as one body with the real water tiles, not a second brighter blue.
export const WATER_VOID_FILL = '#1d3b52';
// The edge a building's door faces (server `entrance` field). pfx is 'mm' (sidebar)
// or 'map' (full popup).
const ENTRANCE_DIRS = new Set(['north', 'south', 'east', 'west']);

// The only door style: an interior room gets a thin line on each of its four sides —
// green where there's a way through, red where there's a wall. Server `open_dirs` is
// the authority: set on every building tile (facades too), null on the street.
//
// `locked_dirs` is the third state, a subset of the open ones: a way through that a
// lock is holding shut. Wall red, at full strength. `unlockable_dirs` is the fourth
// and a subset of THAT: a lock you can undo, drawn orange — shut, but yours.
const CARDINALS = ['north', 'south', 'east', 'west'];
function edgeMarks(node, pfx) {
  const open = node?.open_dirs;
  if (!Array.isArray(open)) return '';
  const locked = Array.isArray(node?.locked_dirs) ? node.locked_dirs : [];
  const mine = Array.isArray(node?.unlockable_dirs) ? node.unlockable_dirs : [];
  return CARDINALS.map(d => {
    const state = locked.includes(d) ? (mine.includes(d) ? 'unlockable' : 'locked')
      : (open.includes(d) ? 'open' : 'shut');
    return `<span class="${pfx}-edge ${pfx}-edge-${d} ${state}"></span>`;
  }).join('');
}

// Every building tile, facade included, draws the same four edges. The one extra is a
// LAW holding a building shut (shop hours): it has no door row to lock, so it arrives
// as the tile's own `shut` flag and reddens the facade's door edge.
function doorMarks(node, pfx) {
  if (!node?.shut || !ENTRANCE_DIRS.has(node.entrance)) return edgeMarks(node, pfx);
  const locked = [...new Set([...(node.locked_dirs || []), node.entrance])];
  return edgeMarks({ ...node, locked_dirs: locked }, pfx);
}

// The tile-label overlay mode (none | labels) lives in the shared settings store as
// `mapOverlay` — Tablet OS → Settings → Layout → "Map Labels". It used to be its own
// `map_overlay` localStorage key written by the full-screen map popup's cycle button;
// when that popup was retired the key went read-only, so the mode was frozen at
// whatever a browser happened to have. Seeding from settings here covers the first
// paint; applySettings pushes later changes in through setMapOverlay().
const MAP_OVERLAY_MODES = new Set(['none', 'labels']);
// (mapState is declared near the top of this module — it has to be, because the
// wiring that runs during module evaluation reads it. See the comment there.)

// Settings hook (window._applyMapOverlay, registered in main.js). Re-renders the
// cached node payload so the change lands immediately instead of on the next move.
export function setMapOverlay(mode) {
  const next = MAP_OVERLAY_MODES.has(mode) ? mode : 'labels';
  if (next === mapState.avenueOverlay) return;
  mapState.avenueOverlay = next;
  if (_lastMinimapNodes) renderMinimap(_lastMinimapNodes);
}
/** The active overlay mode, for the canvas renderer (which has no mapState access). */
export function mapOverlayMode() { return mapState.avenueOverlay || 'labels'; }

// Landmark colour (Tablet OS → Settings → Layout → "Map Colour"), off by default.
//
// It is gated in poiInk() and NOWHERE ELSE: that function is what both renderers and
// the tablet's own map ask for a landmark's ink, so switching it off takes the tint off
// a footprint and the coloured plate out from under a label in one move rather than in
// four. The white-plate half is the CSS/canvas default that a null ink already falls to.
export function setMapColor(on) {
  const next = !!on;
  if (next === mapState.poiColor) return;
  mapState.poiColor = next;
  document.documentElement.classList.toggle('map-poi-color', next);
  if (_lastMinimapNodes) renderMinimap(_lastMinimapNodes);
}
/** Whether landmark colour is on, for the canvas renderer. */
export function poiColorOn() { return !!mapState.poiColor; }
/** Enter a building from a minimap click. The DOM path routes the same command
 *  through main.js's delegated action-link handler; canvas has no elements to
 *  delegate on, so it sends directly. */
export function sendGo(buildingName) { if (buildingName) sendCmd(`go ${buildingName}`); }

// (streetAbbrev/twoLetterAbbrev lived here — the district initials the gateway
// marker stamped on a foreign tile. The gateway branch is gone with the district
// clipping it served, and these went with it.)

// Shortest walkable route between two tiles over the currently-shown tiles, stepping
// only through orthogonal grid-adjacent exits (so every leg can be drawn as a road
// band). Returns an ordered array of tile ids from `fromId` to `toId`, or null if
// there's no drawable path on this map level (e.g. only reachable via up/down/in/out).
function traceRoute(fromId, toId, byId) {
  if (!fromId || !toId || fromId === toId) return null;
  const from = byId.get(fromId), to = byId.get(toId);
  if (!from || !to || from.x == null || to.x == null) return null;
  const prev = new Map([[fromId, null]]);
  const queue = [fromId];
  while (queue.length) {
    const id = queue.shift();
    if (id === toId) break;
    const t = byId.get(id);
    for (const targetId of Object.values(t?.exits || {})) {
      if (prev.has(targetId)) continue;
      const n = byId.get(targetId);
      if (!n || n.x == null) continue;
      const dx = Math.abs(n.x - t.x), dy = Math.abs(n.y - t.y);
      if (dx + dy !== 1) continue; // orthogonal unit step only (drawable)
      prev.set(targetId, id);
      queue.push(targetId);
    }
  }
  if (!prev.has(toId)) return null;
  const path = [];
  for (let id = toId; id != null; id = prev.get(id)) path.push(id);
  return path.reverse();
}

// The still-relevant slice of the stored route, given where you are now: trimmed to
// start at the current tile (so tiles already walked drop off), or the whole route if
// you've stepped off it. Returns null once you've arrived (nothing left ahead) and
// consumes the stored route at that point so it doesn't linger behind you.
export function effectiveTracePath(currentId) {
  const p = mapState.tracePath;
  if (!p || !p.length) return null;
  const i = p.indexOf(currentId);
  if (i === -1) return p;                 // stepped off-route — still show the corridor
  const rest = p.slice(i);
  if (rest.length <= 1) { mapState.tracePath = null; mapState.traceDirs = null; return null; } // arrived
  return rest;
}

// ── Shared with the Tablet Map app (panels/tablet-os.js) ─────────────────────
// The tablet renders its own grid from the same `map` payload, but leans on the
// popup's route machinery so there's one source of truth for GPS routes.
// Plot the shortest drawable route between two tiles over an arbitrary tile list.
export function routeBetween(fromId, toId, tiles) {
  const byId = new Map((tiles || []).map(t => [t.id, t]));
  return traceRoute(fromId, toId, byId);
}
// The currently-plotted GPS/route path (ordered tile ids), or null — so the
// tablet map can highlight the same route the sidebar minimap shows.
export function getTracePath() { return mapState.tracePath; }


// Server-driven route (the `gps` command): the path can span the whole map, not
// just whatever's currently on screen, so it's set directly rather than via
// traceRoute's on-screen BFS. Mirrors onto the sidebar minimap immediately; the
// tablet map, if open, picks the route up on its next render/refresh.
export function setGpsRoute(path, dirs = null) {
  mapState.tracePath = (path && path.length > 1) ? path : null;
  // Per-hop directions from the server (aligned to the full path), so the walker
  // can follow second same-direction exits it couldn't resolve on its own. Cleared
  // with the path; absent for client-side map-click routes (walker falls back to
  // reading the direction off the node's exits).
  mapState.traceDirs = mapState.tracePath ? dirs : null;
  if (!mapState.tracePath && isAutoWalking()) stopAutoWalk('Auto-walk stopped: route cleared.');
  if (_lastMinimapNodes) renderMinimap(_lastMinimapNodes);
}
