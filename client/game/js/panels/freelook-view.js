// FREELOOK — the detached camera with no vehicle under it.
//
// The three seats in this renderer (cab-view, cockpit, helm-view) are each a vehicle with a camera
// bolted to it, and each of them can take that camera off its mount. This is the camera with the
// vehicle deleted: a world window, a sky, and freecam.js flying through it.
//
// ⚠ IT IS ALMOST ENTIRELY OTHER PEOPLE'S CODE, AND THAT IS THE POINT. `paintWindshield` is handed
// the same shape the helm hands it — `external` + `hideOwnShip`, a map, a centre, a sky — so every
// building, light, sign, cloud, shadow and blade of grass is drawn by the renderer that draws them
// everywhere else. There is no second scene here and there must never be one: the whole worth of
// this view is that what you are looking at is what the game looks like.
//
// ⚠ AND THERE IS NO SUBJECT. The three seats frame a vehicle; this frames nothing, so the camera
// opens already detached and can never be stowed back onto a mount that does not exist. `O` and the
// ✕ close the VIEW rather than the camera — which is the one place this deliberately reads
// differently from the seats, and the hint says so.
//
// The server half is plugins/freelook/. Nothing here decides anything: the window and the sky
// arrive, and closing fires the ordinary `freelook close` verb so the server drops the viewer row
// rather than this file assuming it did.

// ⚠ THROUGH THE LAZY FACADE, NOT THE MODULE. `windshield.js` is 3.8 MB and with `aircraft3d.js`
// behind it is 43.6% of the cold boot payload — and a seat is the only thing that ever needs it.
// Imported directly it sits in the eager graph, so every player who has never opened a view
// downloads and parses the whole 3-D stack before they can type `look`. The facade has the same
// export names, so nothing below this line changed; what changed is that the bytes arrive when the
// seat is opened. See scripts/client/bake-lazy-view.mjs.
import { keyFor, keyText } from '../../../shared/keybinds.js';
import { isEnvUnreal, isFxIndoors } from './environment.js';   // the tutorial locks the wheel's zoom
import { FPS_EYE, METRE, FOOT_NEAR, FOOT_TUNE } from './foot-tune.js';
import { JUMP, jumpOff, jumpFall, jumpStep, jumpPart, landDip } from './foot-jump.js';   // Space (footStand)
import { leapPhase, leapClipOf } from './actor-jump.js';
import { hopHeard, hopNow } from './jump-seen.js';
import { withSkyTraffic } from './sky-feed.js';   // hover cars on the sky lanes
import { showGain, clubHouseLevel, CLUB_DARK, showClock } from './gl/club-show.js';   // a club's lamps on the people in it (owFigTick)
import { createFootSound } from './foot-sound.js';   // the street, heard (below the paint)
import { createGaitClock } from './foot-gait.js';   // your footsteps, on your feet (footSteps)
import { streetComicWant, streetComicGrab, streetComicFrames, stop as streetComicStop } from './street-comic.js';   // a fight's freeze frames
import { fightFeelFoes, fightFeelBeat, fightFeelFrame, fightWindAt, fightLockToken, fightAimPart, fightLockRing, fightFeelPick } from './fight-feel.js';   // the lock, the wind-up, whose blow it was
import { fx3dFrame } from './fight-fx3d.js';   // a fight's effects in the world (docs/proposals/fight-fx-3d.md)
import { windedMult, WINDUP_MS } from '../../../shared/fight-beat.js';   // a winded swing comes later
import { seatEyeOff } from './seat-eye.js';   // where your eyes are on a seat, in front of your own neck
import { strikeOf, strikeLoad, contactPh, strikeStepM, fightClipMs, windHold } from './fight-strike.js';   // your blow landing on what it's thrown at
import { loadWindshield, isLoaded as windshieldLoaded, paintWindshield, windshieldHTML, ensureWindshieldStyles, disposeWindshield, takeWindshield, normalizeWx, navMarks, raptorsNow, yachtScopeMount, yachtDeckEye, seaRideAt, modelTopZAt, curtainTopZAt, groundObstructionAt, vehicleSolidFaces, doorBayAt, parkTopAt, streetKitFootAt, streetKitDeckAt, streetKitLiftPress, streetKitLiftBoard, bayFootSolid, bayDims, ROAD_RIG_MUL, viewFocal, viewLatFocal, GL_TIER, streetActorSpots, streetFoeSpots, footHears, RENDER_TUNE } from './windshield-lazy.js';
export { loadWindshield };
import { createStarChart } from './star-chart.js';   // a telescope's constellations, C held (vantage `stars`)
import { createFreeCam, freeCamHint, freeCamTouchUI, bindFreeCamPointer, bindFreeCamIdle, TUBE_STEP } from './freecam.js';
import { LENS_MID } from './gl/scope-lens.js';   // a telescope's glass: how much it magnifies its middle by itself
import { makeContactTrack, padLifts, poundRuns, farColumn } from './world-feed.js';
import { footVehicles } from './foot-vehicles.js';   // a vehicle's bodywork stops you, and you're put out of one
import { internMap } from './map-intern.js';
import { seatLadderHTML, bindSeatLadder, releaseSeatLadder, keepSeatRung } from './seat-ladder.js';
import { endCineIntro } from './cine-intro.js';import { claimSeatKeyboard, endSeatKeyboard } from './seat-keys.js';
import { setSprayStage, clearSprayStage } from './spray-aim.js';
import { footDockHTML, bindFootDock } from './foot-dock.js';
import { floorZAt } from './seabed-scene.js';
import { paintFoot, disposeFoot, footLastFrame, footWorkerStats, footReady, footRoomUp, footWorkerWanted, footFoeSpots, footPainted, footCalmFor, footRoomCats, footPicFree, footHeard } from './glass/foot-host.js';   // the street painted on its own thread (RENDER_TUNE.footWorker, glass-worker.md)
import { interiorRoomsOf, placeOnVessel, leanOnVessel, levelOnVessel, doorOpen } from './room-interiors.js';
import { sailShips, shipAt, shipOf, shipsNear, shipPose, shipKnot } from './glass/ships.js';   // where a ship is this frame, whichever cell she's written on
import { setGlassFocus } from './gl/glass-dof.js';   // the lens held on the X-90 while it's the subject (owHeldPodium)   // her storey cut out of her hull while you stand in it (owVesselTick)
import { yachtGangway, QUAY_Z } from '../../../shared/yacht-hull.js';
import { preVeil, preVeilUp, veilReady } from './glass-veil.js';
import { warmTvPictures, tvWarmHolds } from './tv-stage.js';
import { pcdeskScreen } from './gl/room-office.js';   // where a computer's screen is, for the chair camera (freelookTerminal)
import { climbPace, roomFree, openingCrossed, openingPast, WALL_T, openingInside, roomNearFree, doorwaysOf, linkDoorsOf, stairwellWaysOf, pathAt, FT_PER_M, stairsOf, wellBoxes, cachetInner, roomYaw, holoPodium, facing, inAnnex, roomSees, roomAim, liftCallAt } from '../../../shared/room-layout.js';   // a building's rooms, drawn in the city (docs/proposals/one-world-interiors.md)
import { turnTo } from '../../../shared/ship-motion.js';
import { leanWith } from './glass/ship-lean.js';
import { FT_M, TILE_M, m2t as m2tf, FOOT_PACE as STREET_PACE_K, FOOT_RUN_K } from '../../../shared/world-scale.js';
import { rideShot, rideT, ridePlace, rideCamera } from './ride-shot.js';   // getting on and off, seen
import { isHoverBike, isHoverCraft, hoverStreetMul } from '../../../shared/hover-bikes.js';   // Get on a bike, Get in a car (craftNear)
import { createUndressing, RELEASE } from '../../../shared/undress.js';   // a dancer's clothes coming off in the hands
import { createFootsteps, surfaceOf, floorSurface, wetWeather, patch as stepPatch, variant as stepVariant } from '../../../shared/footstep-sfx.js';   // your own steps on the street (footSteps)
import { alteredNow } from './altered-state.js';
import { loadSettings, saveSettings, sfxDetail, speechBubblesOn, prefersReducedMotion } from '../../../shared/settings.js';
import { measureDoorway } from './glass/doorway-measure.js';   // a street door's opening, read off its building's mass
import { oneWorldTakes, sameStorey, RINK_IN_GLASS, joinedKeys, pickDoorRooms, cutAhead } from './glass/interiors-near.js';   // which rooms leave the Stage, and which share a storey
import { createOneWorldCard, facedPiece, seatFor, sitCmd, facedLock, facedStairs, facedLift, liftCard, glassActs, GET_UP } from './oneworld-card.js';
import { lockActs, lockLetsThrough, doorName, stairActs } from '../../../shared/room-locks.js';
import { createBatch, STRIDE as BATCH_STRIDE } from './gl/ballpark-mesh.js';
import { warmScenes } from './gl/programs.js';   // the street warmed behind a room waits for its programs (frame)
import { glBakeBudget, glInteriorUp } from './gl/world.js';   // and bakes its surfaces a few ms a frame (frame)
const WARM_BAKE_MS = 8;
import { roomKitchenKit, buildRoom, swingBatch, frontHeadOf, frontLeafOf } from './gl/room-mesh.js';
import { motionOff } from './camera-tween.js';   // less motion asked for: a lift ride doesn't sway (rideBob)
import { cachetStep } from './cachet-motion.js';   // a Cachet going round in the room you're walking (owCachetTick)   // what a room cooks with, for the kitchen at its hob (phase F)
import { cookFrame, cookersIn, coldIn } from './room-cook.js';   // where the kitchen stands in the room, shared with the Stage
import { multiply as mat4Mul, invert as mat4Inv } from './gl/core/mat4.js';   // a depot's vehicle, written for the interiors layer
import { createOneWorldSound } from './oneworld-sound.js';   // inside, the outside through the windows (phase D)
import { state } from '../state.js';
import { bakeTagText, tagHandForPlayer } from './tag-bake.js';   // the spray session's piece as the wall will have it (FOOT_SPRAY)
import { tagInkFor } from './tag-backing.js';
import { TAG_FACES } from '../../../shared/tag-strokes.js';   // the room the server last said you're in (owGoingTick)
import { lineHeard } from '../heard-lines.js';   // a line a close-up figure acts out (flags.figure.cues)
import { roomPeopleRecords, roomBodies, ROOM_FIGURES, FRIDGE_OPEN, lyingBodies, closeupBodies, closeupAlso, placePeople, facedPerson, noteMoves, syncWalks, carryFlights, floorOnly, routesOf, settledAt, chairsOut, walking as walkingNow } from './oneworld-people.js';
import { chairRows } from './room-chairs.js';
import { stoolOf } from './room-stools.js';
import { personActs } from '../../../shared/room-acts.js';
import { token as personToken } from '../../../shared/person-token.js';   // inside, what somebody you face offers
import { setVoiceScene, voiceSpeaking } from './voice-scene.js';   // proximity voice: each voice from its speaker's figure, and the ring on whoever's talking (voiceScene)
import { litOf, switchOf, saveSwitch } from '../../../shared/room-lights.js';   // inside, each room's lamps (phase D)   // inside, the room's people (phase C)   // a locked doorway inside   // inside, what the piece you face offers
// The rooms the server sent for the buildings near you on foot, kept for the view (each building once, by its tile)
// The rooms a frame draws. A place's rooms (the intro's, plugins/roomstage placeRooms) only while you're in one:
// one in the list tells GLASS there's no city round it (windshield.js list.place), and keepInteriors never lets
// go of them, so once you'd left the intro every building's mass was missing from the street.
function owFrameRooms(st) {
  if (!st.foot || !st.interiors?.length) return null;
  if (st.owArrange && st.inside?.room) return st.interiors.filter((r) => r === st.inside.room || r.zone === st.inside.zone);
  if (st.inside?.room?.place) return st.interiors;
  const out = st.interiors.filter((r) => !r.place);
  return out.length ? out : null;
}
function keepInteriors(s, list) {
  const by = new Map((s.interiors || []).map((r) => [r.key, r]));
  let unplaced = false;
  for (const b of list) {
    const shift = doorShift(s, b.tile);
    if (!shift && !b.vessel) unplaced = true;   // (a vessel has no door to measure: owVesselTick places her rooms)
    const lit = b.ship && shipsDark.has(b.ship) ? () => false : owLit;   // (a ship with no power: owVesselTick)
    for (const r of interiorRoomsOf(b, { shift, lampOn: lit, lampLevel: owLevel, drawn: owDrawn, was: by })) { seatOnVessel(s, r); by.set(r.key, r); }
    // what each room was made from, as plain data, for the street's worker to make it again (glass/foot-host.js): a room
    // object carries its layout's methods and can't be posted
    if (!s.interiorSrc) s.interiorSrc = new Map();
    for (const r of b.rooms || []) {
      // (the room you're in and the ones round it say later how their doors stand: freelookNear)
      if (r.doors && !s.owNear?.has(r.zone)) owNearSet(s, { [r.zone]: r.doors });
      s.interiorSrc.set(r.key || r.zone, { tile: b.tile, place: !!b.place, vessel: !!(b.vessel || r.frame?.vessel), shift, room: r,
        on: !!lit(r.zone), level: owLevel(r.zone), drawn: owDrawn(r.zone) });
    }
  }
  s.interiors = [...by.values()];
  if (s.interiorSrc) for (const k of s.interiorSrc.keys()) if (!by.has(k)) s.interiorSrc.delete(k);
  s.interiorSrcVer = (s.interiorSrcVer || 0) + 1;
  // the room you're in, made again (a piece moved, a lamp switched): you stay in its new entry
  if (s.inside?.room) { const now = by.get(s.inside.room.key); if (now && now !== s.inside.room) { if (s.owMorph?.plain && s.owMorph.room === s.inside.room) s.owMorph.room = now;   /* (and at its screen, if you're at it) */ s.inside.room = now; s.owVend && (s.owVend.room = null); } }
  // a building whose doorway couldn't be measured yet is placed again when it can (doorLeaves)
  s.interiorsLater = unplaced ? list : null;
}
// A ROOM'S LAMPS (phase D): lit when its switch, this viewer's own and the Stage's too (client/shared/room-lights.js), is
// on and its mains aren't off. The mains of a room are known once its `room_view` or a `room_power` has said; until
// then they're taken as on, as the Stage takes them.
const roomPower = new Map();   // zone -> 'on' | 'low' | 'off'
const owLit = (zone) => litOf(zone, roomPower.get(zone));
// The ships with no power aboard, off their own knots. `room_power` goes to whoever's in one of her rooms, and from the
// pier you see in through her ports as well.
const shipsDark = new Set();
// how far up its dimmer is, and on low mains the emergency lighting's share of it (room-stage.js EMERGENCY_K)
const OW_EMERGENCY_K = 0.3;
const owLevel = (zone) => switchOf(zone).level * (roomPower.get(zone) === 'low' ? OW_EMERGENCY_K : 1);
// whose sash drapes are drawn across (room_view's and room_glass's 'glass', freelookGlass): the room's mesh has them
const roomDrapes = new Map();   // zone -> true while drawn
const owDrawn = (zone) => roomDrapes.get(zone) === true;
// the rooms made again with their lamps as they stand now, after a switch or the mains changed
function owRelight(s) { if (s?.foot && sentInteriors.size) keepInteriors(s, allSentInteriors()); }
// A flat's control panel (envctl.js, opened as its window from the card's `panel`) dims a room's lights: the rooms
// drawn in GLASS follow, live as its bar is dragged, as the Stage's do (room-stage.js onPanelLight). One listener for the
// page, which does nothing with no street view up.
if (typeof window !== 'undefined') window.addEventListener('envctl:light', (e) => {
  const d = e.detail;
  if (!d?.zone || !st?.interiors?.some((r) => r.zone === d.zone)) return;
  const sw = switchOf(d.zone);
  saveSwitch(d.zone, !!d.on, d.on ? Math.max(0.1, Math.min(1, Number(d.level) || 1)) : sw.level);
  owRelight(st);
});
// `room_power`: the mains in a room changed. The Stage hears it too; this relights the rooms drawn in GLASS.
export function freelookPower(msg) {
  if (!msg?.zone) return false;
  const was = roomPower.get(msg.zone);
  roomPower.set(msg.zone, msg.power || 'on');
  if (was !== (msg.power || 'on') && st?.interiors?.some((r) => r.zone === msg.zone)) owRelight(st);
  return !!st?.inside && st.inside.zone === msg.zone;
}
// ⚠ THE SERVER SENDS A BUILDING'S ROOMS ONCE A SESSION (plugins/freelook interiorsFor, `roomsSent`), but the open that
// carries them can land where the view drops it: a prewarm while an older view is still up returns early, and a view
// closed and opened again starts empty. Either way the street had no rooms in it for the rest of the session, so a
// lobby opened the Stage. So every building sent is kept here, for the page, and each view on foot starts with them.
const sentInteriors = new Map();   // "x,y", or a ship's id -> the building as the server sent it
const sentKey = (b) => b.ship || b.tile.x + ',' + b.tile.y;
const SENT_INTERIORS_KEEP = 48;
function noteInteriors(list) {
  for (const b of list || []) {
    const k = sentKey(b);
    sentInteriors.delete(k); sentInteriors.set(k, b);
    if (sentInteriors.size > SENT_INTERIORS_KEEP) sentInteriors.delete(sentInteriors.keys().next().value);
  }
}
const allSentInteriors = () => [...sentInteriors.values()];
// The rooms of the buildings you've just come near, sent with a step (plugins/freelook zone.entered), or a tall
// building's next floor band, sent as a lift you're riding shuts its doors (elevator.boarded):
// its rooms replace the building's last band, all but the room you're standing in, which goes when you leave it.
export function freelookInteriors(msg) {
  const s = st;
  if (!Array.isArray(msg.interiors)) return false;
  noteInteriors(msg.interiors);   // kept even with no view up yet: the server sends each building once
  if (!s?.foot) return false;
  const tiles = new Set(msg.interiors.map(sentKey)), keepKey = s.inside?.room?.key;
  const fresh = new Set();
  for (const b of msg.interiors) for (const r of b.rooms || []) fresh.add(r.key || r.zone);
  s.interiors = (s.interiors || []).filter((r) => r.key === keepKey || fresh.has(r.key) || !tiles.has(r.ship || r.gx + ',' + r.gy));
  keepInteriors(s, msg.interiors);
  return true;
}
// From where the plan stands a building's street door (the middle of its tile's street edge, room-view.js anchorOf)
// to the doorway its model drew, in tiles: along the front to the doorway's middle, and in to the plane behind its
// leaves. Null until the doorway can be measured (the renderer and the map window are in).
const PLAN_EDGE = 0.47;
function doorShift(s, tile) {
  const d = tile && s.foot?.doors?.find((q) => q.gx === tile.x && q.gy === tile.y);
  const g = d && s.map ? doorway(s, d) : null, E = d && EDGE_VEC[d.edge];
  if (!g || !E) return null;
  // a depot's shed: its rooms stand behind its roller door, which on the heavy hangar is 8 m further out than the plan's
  // edge. The step in had a cover over it, so nobody saw the gap; now it's walked (watchFoot)
  if (g.bay) { const out = g.wall - PLAN_EDGE; return [out * E[0], out * E[1]]; }
  if (!g.leaves) return null;
  const along = g.cx || 0, deep = (g.back ?? g.wall) - PLAN_EDGE;
  return [along * E[1] + deep * E[0], -along * E[0] + deep * E[1]];
}
import { selfLookFor, endSelfLookOn, selfLookEnded, selfLookMessage } from '../../../shared/self-look.js';   // a zone's own look for your body (the In Between's outline)
import { loadCss } from '../../../shared/dom.js';
import { cinePose, CINE_SHOTS, HELD_SHOTS, TAKE_SHOTS, HELD_UNTIL, OFFER_SHOTS, OFFER_UNTIL, ARRIVAL_WAKE, ARRIVAL_GREET } from './cine-cam.js';   // the locked shots a room plays as you arrive (owCineTick)
import { filmPose, filmAim, filmGaze, filmWalked, filmWalking, filmPath, filmPreload, FILM_FLY_AT, FILM_SONG, FILM_LEN } from './first-out.js';   // the film the first time you walk out of a room that names one (owFilmTick)
import { SURGE, SURGE_SHOTS, surgeBody, surgeShake, surgeStep, surgeBanner } from './lattice-surge.js';   // the holosign's touch, shown before the X-90's offered
import { fightGuard, fightAttack, STANCES as FIGHT_STANCES } from './fight-clips.js';
import { MOCAP } from './actor-mocap.js';
import { ACTOR_ROOM_CLIPS, ACTOR_CLIPS,actorStrideM, actorStrikes, actorBakeReady, actorBakeStep } from './actor3d.js';
import { REACT } from './actor-layers.js';   // how long a blow's reaction lasts (selfHitDir, owHits)
import { closeUpWarm, streetHdStats, streetSelf } from './gl/street-hd.js';   // your body's close-up figure, loaded before the In Between opens on it (loadPackMods)   // a shot's clip's length, for its phase (fpSelf); a run's stride (selfClip)
const CLIP_DUR_S = Object.fromEntries(ACTOR_ROOM_CLIPS.map((c) => [c.name, c.dur]));
// the fight clips' lengths (actor3d.js CLIPS), for your own body's beats (selfFightClip)
const FIGHT_DUR_S = Object.fromEntries(ACTOR_CLIPS.filter((c) => /^(threat|guard|atk|hit|die$|dodge$)/.test(c.name)).map((c) => [c.name, c.dur]));
import { createShutters, shutterFrame } from './gl/room-shutters.js';   // a room's shutters and blinds over its glass, walked in GLASS
import { pipeMouthTick } from './pipe-mouth-sound.js';   // the Collapse's pipe mouth: the city and voices down it, near
import { pipeGooTick } from './pipe-goo.js';
import { collapseTick } from './architect-head.js';
import { gearPodTick } from './gear-pod.js';
import { tvWordsScreen, tvSmokeTick, tvCamView, escortStepBack, tvFocus } from './tv-words.js';   // the Broadcast room's set giving its orders   // the Architect's head and the pipe's shutter (the Collapse)          // and the goo running over its lip, as liquid
import { suppressWeatherFx } from './weather-fx.js';   // the 2-D overlay would paint its rain and rainbow over the 3-D scene   // the ground or seabed under the camera (plugins/submersible)

// Live world clock/weather through the shared env system — loaded OPTIONALLY, exactly as helm-view
// loads it, so a context that cannot provide it still runs on the sky the server sent rather than
// failing the whole module at import time.
let _getEnvSnapshot = null;
import('./environment.js').then((m) => { _getEnvSnapshot = m.getEnvSnapshot; }).catch(() => {});

function liveEnv() {
  if (!_getEnvSnapshot) return null;
  try {
    const s = _getEnvSnapshot();
    if (!s || !s.time) return null;
    const [h, m] = s.time.split(':').map(Number);
    return { hour: (h || 0) + (m || 0) / 60, weather: normalizeWx(s.weatherType), moon: s.moonPhase, wind: s.windKph };
  } catch { return null; }
}

// Where the camera stands when it opens: a little above head height, looking north. Not on the
// ground — a camera that opens with its lens in the tarmac reads as broken — and not up in the air
// either, because the first thing anybody wants to see is the street they typed the verb on.
const OPEN_Z = 1.4;

// ── ⚠ THE CAMERA CAN OUTRUN ITS OWN WORLD, AND NOTHING SAID SO ───────────────
//
// The window the server sends is `FLIGHT_RADIUS` (36) tiles around the tile the camera OPENED on,
// and this camera then flies anywhere it likes. Past the edge of that square there are no cells at
// all — so the ground goes on (the floor shader draws terrain from its own LUT) and everything
// STANDING on it silently stops: buildings, lights, signs, and the Architect's Curtain.
//
// ⚠ IT PRESENTS AS ONE THING MISSING, NEVER AS AN EDGE. That is what makes it hard to read: the
// city is 30 tiles across and the walls seal its rim, so flying the camera out to frame the whole
// place puts exactly one wall past the window while the other two are still in it. Reported as
// "the western wall of the Curtain is missing", and measured: the same shot with the window centred
// 10 tiles east uploads 46 Curtain segments instead of 67 — the west run's 19, gone, with nothing
// in any log and the rest of the frame perfect.
//
// So the world follows the camera. `freelook <x> <y>` is already a re-centre the server and
// `openFreelook` both understand, and this is that verb fired by the camera rather than by a
// person. Half the radius is the drift it allows: at 18 tiles the nearest hole is still further
// than most shots reach, and a window push costs a 73×73 payload, so the number is a budget as
// much as a distance (this is a staff view, but a push every couple of seconds is still a push).
const RECENTER_R = 18;

// ── STANDING SOMEWHERE, RATHER THAN FLYING ───────────────────────────────────
//
// The same view with the camera on its feet: a vantage — a telescope on a sun deck, and whatever
// else gets bolted down later — opens this with a `stand` block and gets mouse-look and WASD inside
// a leash instead of a camera that flies. Everything else about the view is the one above: the same
// window, the same sky, the same renderer, the same way out.
//
// ⚠ AND THE EYE HEIGHT IS THE RENDERER'S TO ANSWER, WHICH IS WHY THERE IS A MOUNT TABLE AND NOT A
// NUMBER ON THE WIRE. A telescope on the Echelon's sun deck stands on a deck whose height is a
// property of her MODEL and whose position is a function of the swell — neither of which the server
// knows or should. So a vantage names a mount, the renderer answers where that is, and the number
// is never written down twice. A vantage with no mount may still author a plain `eye`, which is
// right for anything standing on ground that does not move.
//
// ⚠ THE CENTRE CELL IS THE SHIP. `mapWindow` centres on her tile, so the thing this camera is
// standing on is written on `map[R][R]`: her `heading` there and her `sub`, how far she's sailed
// off that tile since (glass/ships.js). Read per frame rather than captured, because she moves.
const MOUNTS = {
  yacht_scope(map, R, now) {
    const c = map?.[R]?.[R];
    if (!c || c.mark !== 'yacht') return null;
    const X = c.sub?.x || 0, Y = c.sub?.y || 0, m = yachtScopeMount(X, Y, c.heading || 0, now);
    return m && (X || Y) ? { ...m, x: m.x + X, y: m.y + Y } : m;
  },
};

// ── A VANTAGE BUYS ITSELF MORE OF THE CITY ───────────────────────────────────
//
// Every LOD number in this renderer is set for a camera that is MOVING: a cab doing 50 through a
// dense night block has a frame budget, and `lodNear`, `decoFar` and `glowFar` are where it is
// spent. A vantage has none of that. It is bolted down, the world in front of it is the same world
// it was a second ago, and what it is FOR is looking at the far side of the Basin — so it is the one
// seat in the game that can afford to draw more and the one where drawing less is most obviously
// wrong. A telescope that showed you a coarser city than the truck you drove there in is a
// telescope with the lens in backwards.
//
// ⚠ IT GOES THROUGH `tune`, THE PER-SEAT SEAM, AND NOT THROUGH `RENDER_TUNE`. These are the player's
// own sliders; a view that wrote them would raise the detail for the cab they get into next and
// there would be nothing on screen saying why their frame rate had changed. `resolveTune` rebuilds
// the merge from `RENDER_TUNE` every frame, so a slider the player moves still reaches this seat.
//
// ⚠ AND EVERY KEY HERE IS IN `VIEW_TUNABLE`. One that is not is dropped with a console warning and
// nothing else — a detail setting that silently does nothing looks exactly like one that is already
// at its ceiling. `detailNear` is deliberately absent from that set and so is not here: it is the
// ring the near adornment tier runs in, and its own gate records 3→6 taking a dense night block
// from 21.0 ms to 24.3.
//
// ⚠ AND `texRes` IS DELIBERATELY NOT HERE, THOUGH IT IS TUNABLE. It is the one detail knob that can
// make the picture WORSE rather than slower: every surface in the city at 2 wants a 2048×4096 atlas
// page, the WebGL2 floor guarantee is only 2048 square, and `buildAtlas` answers a page it cannot
// fit by dropping the whole city to flat palette colours with one warning. A vantage that traded a
// crisper wall for a city with no texture on it at all would be the opposite of this feature.
const STAND_TUNE = { lodNear: 32, decoFar: 26, glowFar: 20, shadowFar: 26 };
// THE FIRST WAY OUT'S FILM (owFilmTick): STAND_TUNE, which it had, and the ground dressed across the whole draw
// distance. From two storeys up a bare tile's dressing (park fountains, parterres, trees, scrub) stopped at
// RENDER_TUNE.highDressFar, 9 tiles, a balcony's saving: the film flies at 25 m and more, so Hughson Gardens and the
// plaza in front of the Coliseum came in on screen as it flew at them. 0 dresses them from the warm-up beat on.
const FILM_TUNE = { ...STAND_TUNE, highDressFar: 0 };

// On foot, the rings are FOOT_TUNE (foot-tune.js, shared with the Modelshop's on-foot bench route).

// What the hint calls each raptor raptorsNow can report.
const RAPTOR_NAME = { peregrine: 'peregrine', hawk: 'red-tailed hawk' };

// How far the eye can back off a followed bird before it is inside something: a building's mass
// (solid from the ground up to modelTopZAt), the Curtain, or the ground. freecam's `setTrackReach`.
// Marched from REACH_SKIP out rather than from the bird, because a perched bird is sitting ON the mass
// and the line would hit it at once. Offset tiles in, like the camera's own.
const REACH_STEP = 0.02, REACH_SKIP = 0.06, REACH_PAD = 0.015;
function reachFrom(s, x, y, z, ux, uy, uz, max) {
  if (!s?.map) return Infinity;
  const R = (s.map.length - 1) / 2;
  for (let d = REACH_SKIP; d <= max; d += REACH_STEP) {
    const ox = x + ux * d, oy = y + uy * d, pz = z + uz * d;
    const px = s.gx + ox, py = s.gy + oy, wx = Math.round(px), wy = Math.round(py);
    const c = s.map[wy - s.gy + R]?.[wx - s.gx + R];
    let top = floorZAt(ox, oy);
    if (c) top = Math.max(top, modelTopZAt(wx, wy, c, px, py) || 0, curtainTopZAt(wx, wy, c, px, py) || 0);
    if (pz < top + REACH_PAD) return d - REACH_STEP;
  }
  return Infinity;
}

let st = null;

// A warm street view (`prewarm`, openFreelook) is built and painted but not on screen: it isn't the active view.
export function isFreelookActive() { return !!st && !st.warm; }
// Drop a warm street view nobody walked out into (room-stage.js, when the Stage closes another way).
export function dropWarmFreelook() { if (st?.warm) closeFreelook(); }
// A warm view that has finished its first paints and gone to rest: walking out onto it shows it at once.
export function warmFreelookReady() { return !!st && st.warm && !st.raf; }
// ⚠ A WARM VIEW IS PAINTED WHERE IT CAN'T BE SEEN. A GL canvas that's display:none has no size and draws nothing,
// and its first paints are the whole point (they compile the shaders and build the city), so it stands over the
// game pane at full size, see-through and behind everything.
function warmHolder() {
  const r = document.getElementById('area-content')?.getBoundingClientRect(), el = document.createElement('div');
  el.className = 'fl-warm'; el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, { position: 'fixed', left: `${r?.left || 0}px`, top: `${r?.top || 0}px`, width: `${r?.width || globalThis.innerWidth || 1280}px`, height: `${r?.height || globalThis.innerHeight || 720}px`, opacity: '0', pointerEvents: 'none', zIndex: '-1', overflow: 'hidden' });
  document.body.appendChild(el);
  return el;
}
// The real open of the doorstep a warm view was built for: it goes into the pane as it is, already painted, takes
// the server's own window and sky, and wakes (the keyboard, the seat ladder, the frames).
function wakeWarm(ctx) {
  const s = st, mount = ctx.mount || document.getElementById('area-content');
  if (!mount) { closeFreelook(); return null; }
  s.warm = false;
  mount.innerHTML = '';
  mount.appendChild(s.root);
  s.holder?.remove(); s.holder = null; s.mount = mount;
  reseat(s, ctx);
  if (ctx.onExit) s.onExit = ctx.onExit;
  s.onRecenter = ctx.onRecenter || null;
  if (s.foot && ctx.onMove) s.foot.onMove = ctx.onMove;
  s.wake();
  return s.api;
}
// A street view that's already built, given the window the server has just sent and stood on the doorstep in it.
// The view may have been built for this doorstep (`prewarm`) or left by somebody who walked in somewhere else
// (parkFreelook), so the window moves to the new centre and the camera goes to the door, facing out.
function reseat(s, ctx) {
  const gx = ctx.gx ?? s.gx, gy = ctx.gy ?? s.gy;
  if (ctx.map) s.map = s.map ? internMap(s.map, s.gx, s.gy, ctx.map, gx, gy) : ctx.map;
  s.gx = gx; s.gy = gy; s.want = null;
  if (ctx.skyline) s.skyline = ctx.skyline;
  if (ctx.roads !== undefined) s.roads = ctx.roads || null;
  if (ctx.regions) s.regions = ctx.regions;
  freelookSetSky(ctx.sky); freelookSetActors(ctx.actors); freelookSetHere(ctx.here); freelookSetContacts(ctx.contacts);
  if (ctx.stand?.foot) s.stand = ctx.stand;
  if (s.foot) {
    s.foot.tile = { gx: ctx.stand?.step?.gx ?? gx, gy: ctx.stand?.step?.gy ?? gy };
    s.foot.server = { ...s.foot.tile }; s.foot.sent = null;
    s.foot.pending = null; s.foot.crouched = false; s.foot.eyeK = 1; s.foot.lift = 0; s.foot.spin.clear();
    s.foot.air = null; s.foot.perch = 0; s.foot.landed = null; s.foot.dip = 0; s.freeCam?.setAir(null);
    s.foot.doors = ctx.doors || s.foot.doors || [];
    s.foot.drains = ctx.drains || s.foot.drains || [];
    if (sentInteriors.size) keepInteriors(s, allSentInteriors());
  }
  s.seat();
}

// IN OFF THE STREET (dispatch.js `freelook_close` with `indoors`): the Room Stage is about to take the pane. The
// street view isn't thrown away, because the next thing most people do in a lobby is walk back out of it: it's put
// to sleep where a warm one waits (warmHolder), and walking out wakes it. Its last frame is left over the pane
// until the room has drawn one of its own (room-stage.js fades `.fl-cover`), so there's no frame of neither.
const COVER_MS = 420, FADE_MS = 260, DOOR_FADE_MS = 520;
export function parkFreelook() {
  const s = st;
  if (!s || s.warm || !s.foot || !s.woke) { closeFreelook(); return; }
  // ⚠ NOT WHILE YOU'RE WALKING INTO A ROOM GLASS TAKES (watchFoot's walkIn). The server's `freelook_close` comes just
  // ahead of the room_view, and parking between them stopped the frames, dropped the keys you held and covered the
  // pane, so a walk in at the street door stopped dead on the threshold. The room_view takes it from here; if it goes
  // to the Stage after all, freelookTakeRoom parks the view then.
  if (s.foot.walkIn && performance.now() - s.foot.walkIn.t < FOOT_WAIT_MS) return;
  // parked, its frame loop stops: the rain through a room's windows mustn't go on under the Stage's own
  if (s.owSound) { s.owSound.stop(); s.owSound = null; }
  // and the set: the Stage makes its own and claims tv.js's panel, which this one letting go later would take from it
  if (s.owTv) { s.owTv.stop(); s.owTv = null; }
  owLockStop(s);   // and a locked doorway's hologram
  owLiftStop(s);   // and a lift car's panel
  owPanoStop(s);   // and the worker painting the view out
  if (s.owEnv) { s.owEnv.ui.stop(); s.owEnv.host.remove(); s.owEnv = null; }   // and a control panel's page, likewise
  if (s.owHoist) { s.owHoist.ui.dispose(); if (s.owHoist.room) { s.owHoist.room.extra = s.owHoist.room.hoistGlass = null; s.owHoist.room.craftLive = null; } s.owHoist = null; }   // and a depot's vehicle
  // the cover went up at the door (enterCover); a frame taken now would be from inside the model's shell
  if (!document.querySelector('.fl-cover[data-entry]')) coverPane(s);
  keepSeatRung();
  s.sleep();
  s.warm = true; s.warmT0 = 0;
  s.holder = warmHolder();
  s.holder.appendChild(s.root);
  if (s.mount) s.mount.innerHTML = '';
  s.mount = s.holder;
  s.foot.pending = null;
  // ⚠ THE BLACK HOLDS UNTIL THE ROOM IS IN. The Stage loads lazily and can take well over 3 s on a cold cache or a
  // phone, and lifting the cover then showed the street again before the lobby came. So it waits for the room
  // (room-stage.js arrive fades it) and gives the page back only if nothing has come in 20 s.
  // ⚠ And it stops if the view is woken, or parked again (a new wait), or closed: letting the page go then put the
  // log back beside the 3-D view (seen 2026-12-16, 20 s after a respawn).
  const t0 = performance.now(), parkId = s.parkId = (s.parkId || 0) + 1;
  const wait = () => {
    if (st !== s || s.parkId !== parkId) return;
    if (!s.warm) { uncoverPane(); return; }
    if (document.getElementById('room-stage')) return;
    if (performance.now() - t0 < 20000) { setTimeout(wait, 250); return; }
    releaseSeatLadder();
    uncoverPane();
    if (st === s && s.warm) closeFreelook();
  };
  setTimeout(wait, 250);
}
// ⚠ AT THE DOOR, NOT AT THE ANSWER. The step through a door is sent the moment the eye crosses into the
// building's tile, and the server's answer takes a round trip; walking on in that time put the camera inside the
// model's shell, and you saw out through the back of its walls. So the cover (and the lobby still) go up as the
// step is sent, from the last frame still outside, and a refused step takes them down again (watchFoot).
function enterCover(s, d = null) {
  coverPane(s, d);
  for (const el of document.querySelectorAll('.fl-cover')) el.dataset.entry = '1';
}
function coverPane(s, door = null) {
  try {
    const wrap = s.root.querySelector('.ws-wrap') || s.root, r = wrap.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // a GL canvas keeps nothing after its frame, so it's painted and copied in the same task
    s.paint?.(performance.now());
    const k = Math.min(2, globalThis.devicePixelRatio || 1), snap = document.createElement('canvas');
    snap.width = Math.round(r.width * k); snap.height = Math.round(r.height * k);
    const g = snap.getContext('2d');
    for (const cv of wrap.querySelectorAll('canvas')) {
      const b = cv.getBoundingClientRect();
      if (!cv.width || !b.width || getComputedStyle(cv).display === 'none') continue;
      g.drawImage(cv, (b.left - r.left) * k, (b.top - r.top) * k, b.width * k, b.height * k);
    }
    snap.className = 'fl-cover'; snap.setAttribute('aria-hidden', 'true');
    Object.assign(snap.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', zIndex: '9000', pointerEvents: 'none', opacity: '1', transition: `opacity ${COVER_MS}ms ease-out` });
    uncoverPane(true);
    document.body.appendChild(snap);
    // through the door: the street fades to black, the Room Stage's loading veil comes up out of the black with the
    // building on it (plugins/roomstage entryCard, sent with the doors), and the room fades in out of all of it when
    // it's drawn (room-stage.js arrive, which runs the veil's bar to the end).
    const dark = document.createElement('div');
    dark.className = 'fl-cover'; dark.setAttribute('aria-hidden', 'true');
    Object.assign(dark.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', zIndex: '9001', pointerEvents: 'none', background: 'var(--bg, #000)', opacity: '0', transition: `opacity ${door ? DOOR_FADE_MS : FADE_MS}ms ease-in`, display: 'flex', alignItems: 'center', justifyContent: 'center' });
    const fade = door ? DOOR_FADE_MS : FADE_MS;
    dark.dataset.t = String(performance.now() + fade);
    document.body.appendChild(dark);
    // the loading ring at once, over the street's last frame, so the step in answers the moment it's taken; the veil
    // (z 9002) comes up over it once the street has faded, and it goes with the covers
    const ring = document.createElement('div');
    ring.className = 'fl-cover'; ring.setAttribute('aria-hidden', 'true');
    Object.assign(ring.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', zIndex: '9001', pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: '1', transition: `opacity ${COVER_MS}ms ease-out` });
    ring.dataset.t = dark.dataset.t;
    ring.innerHTML = '<div class="fl-loading"></div>';
    document.body.appendChild(ring);
    const p = door?.place, veil = preVeil('room-stage', r, { delay: fade, ttl: 21000, place: p?.name
      ? { kicker: 'ENTERING', title: p.name, sub: [p.street, p.region].filter(Boolean).join(' · '), blurb: p.blurb || '', room: true } : { room: true } });
    // it goes with the cover: faded off by whatever takes the pane, or by uncoverPane
    if (veil) { veil.classList.add('fl-cover'); veil.dataset.t = dark.dataset.t; veil.style.transition = `opacity ${COVER_MS}ms ease-out`; }
    else dark.innerHTML = '<div class="fl-loading"></div>';
    // through a door, the last frame keeps going: it eases on in through the doorway while the dark comes up, so the
    // step in doesn't stop dead on a still
    if (door) { snap.style.transformOrigin = '50% 55%'; snap.style.transition += `, transform ${DOOR_FADE_MS + COVER_MS}ms cubic-bezier(0.3, 0, 0.4, 1)`; }
    requestAnimationFrame(() => requestAnimationFrame(() => { dark.style.opacity = '1'; if (door) snap.style.transform = 'scale(1.08)'; }));
    // no answer in 4 s and nothing came to take the pane: the street again. Once the view's been parked for a room
    // (parkFreelook) or the Stage is up and building, the cover waits for the room (room-stage.js arrive).
    setTimeout(() => { if (st?.warm || document.getElementById('room-stage')) return; uncoverPane(); }, 4000);
  } catch { /* a cut, as it was */ }
}
// The street's last frame fades off whatever took the pane (the Room Stage calls this by its class name).
export function uncoverPane(now = false) {
  for (const el of document.querySelectorAll('.fl-cover')) {
    if (now) { el.remove(); continue; }
    el.style.opacity = '0';
    setTimeout(() => el.remove(), COVER_MS + 100);
  }
}
// `__freeLook()` in the console: the live view state, so a shot can be framed exactly
// (`__freeLook().freeCam.open({ z, pitch, yaw })`) where the mouse would take a minute of nudging.
if (typeof window !== 'undefined') window.__freeLook = () => st;
// Photo mode's free camera (client/game/js/photo-mode.js): a second, flying camera that draws the shot while you stay
// where you stood. Your body is drawn from outside (extView) while it's up. Null hands the shot back.
if (typeof window !== 'undefined') window.__photoFreelook = (cam) => {
  const s = st;
  if (!s) return false;
  if (cam) {
    s.photoCam = cam;
    s.photoExt = !s.extView && !!s.foot;
    if (s.photoExt) { s.extView = { gd: 0, lx: null, ly: null, mv: 0, t: 0 }; needPackLook(s); }
    return s.foot ? 'foot' : true;   // on foot the view's own mouse handler aims it (bindFootPointer); elsewhere the caller binds one
  } else {
    s.photoCam = null;
    if (s.photoExt) s.extView = null;
    s.photoExt = false;
  }
  return true;
};
window.__photoView = () => st?.drawnCam || null;
// The street view's frame in parts, ms summed over `n` frames: `cam` (follow, turn, the camera), `ticks` (everything
// from watchFoot to the camera's floor clamp: the one-world ticks), `paint` (paintWindshield and the late pages), and
// `frame` (the whole callback, warm baking included). Off unless asked: `__footPerf(true)`, then `__footPerf()` reads.
// While the worker paints (glass/foot-host.js), `paint` is only the page's hand-off and `worker` is the worker's own
// paint since the last read: { on, n, ms } (footWorkerStats), or null when there's no worker.
const FOOT_PERF = { on: false, n: 0, cam: 0, ticks: 0, paint: 0, frame: 0, by: {}, tm: 0 };
// each room tick's own share of `ticks`, by name (the fps meter shows the costliest: fps-meter.js pageLine)
function fpMark(fp, name) { const t = performance.now(); fp.by[name] = (fp.by[name] || 0) + t - fp.tm; fp.tm = t; }
if (typeof window !== 'undefined') window.__footPerf = (on) => {
  if (on !== undefined) { Object.assign(FOOT_PERF, { on: !!on, n: 0, cam: 0, ticks: 0, paint: 0, frame: 0, by: {} }); return FOOT_PERF.on; }
  const n = FOOT_PERF.n || 1, r = (x) => +(x / n).toFixed(2);
  const wk = st?.id ? footWorkerStats(st.id) : null;
  return { n: FOOT_PERF.n, cam: r(FOOT_PERF.cam), ticks: r(FOOT_PERF.ticks), paint: r(FOOT_PERF.paint), frame: r(FOOT_PERF.frame),
    top: Object.entries(FOOT_PERF.by).map(([k, v]) => [k, r(v)]).sort((a, b) => b[1] - a[1]).slice(0, 5),
    worker: wk ? { on: wk.on, n: wk.n, ms: wk.ms } : null };
};

// Who is standing in the window (server/engine/street-actors.js), absolute tiles. An empty list is a
// real answer; only an absent one keeps the last.
export function freelookSetActors(actors) {
  if (!st || actors === undefined) return;
  st.crowd = actors || [];
  mergeActors();
}
// The other players on foot round you, once a second where each really is (plugins/freelook pushContacts): they stand in
// for the same people in the 15 s crowd, whose places for them are up to 15 s old. A fresh array each time, so the
// street (windshield.js syncStreetActors) takes it in.
export function freelookSetWalkers(walkers) {
  if (!st || walkers === undefined) return;
  st.walkers = walkers || [];
  mergeActors();
}
// SOMEBODY ELSE'S JUMP (`foot_jump`, jump-seen.js). On the street it goes to the renderer with the view, numbered, and
// with the clock it was heard on, since the street may be drawn in a worker. In a room it's kept for owFigTick.
const HOPS_KEEP_MS = 4000;
let hopNo = 0;
export function freelookHop(msg) {
  const s = st, now = performance.now();
  if (!s || !msg) return;
  if (msg.zone) {
    const I = s.inside;
    if (I && msg.zone === I.zone && msg.who && msg.who !== I.you && Array.isArray(msg.at)) hopHeard(I.hops || (I.hops = new Map()), msg.who, { x: msg.at[0], y: msg.at[1], lead: msg.lead, room: true }, now);
    return;
  }
  if (msg.t) s.hops = [...(s.hops || []).filter((h) => now - h.at < HOPS_KEEP_MS), { t: msg.t, x: msg.x, y: msg.y, z0: msg.z0, z1: msg.z1, lead: msg.lead, run: !!msg.run, fall: !!msg.fall, n: ++hopNo, at: now, to: performance.timeOrigin }];
}
// Somebody in your room who's jumping, as figurePeople takes them: off the floor by `lift`, on the jump's own clip.
function owHopBody(I, L, b, now) {
  if (b.pose !== 'stand' || !Array.isArray(b.at) || !I.hops.has(b.id)) return b;
  const per = L.spec?.unit === 'ft' ? 1 / FT_M : 1;
  const q = hopNow(I.hops, b.id, now, (u, v) => Math.hypot(u - b.at[0], v - b.at[1]) / per, { walking: b.clip === 'walk' });
  return q?.clip ? { ...b, clip: q.clip, phase: q.ph, lift: (b.lift || 0) + q.z * per } : b;
}
export { owHopBody as _hopBody };   // gate seam: scripts/client/foot-jump.mjs
// The people on foot a street car has to stop for (sky-feed.js withSkyTraffic): you, out on the street, and the
// other players near, where each really is. The pedestrians on the zebra come from the street's own pass.
function footWalkers(s, fv) {
  const out = [];
  if (s.foot && !s.inside && fv) out.push({ x: s.gx + fv.x, y: s.gy + fv.y, id: 'self' });
  for (const a of s.walkers || []) if (a && a.p && Number.isFinite(a.x) && Number.isFinite(a.y)) out.push({ x: a.x, y: a.y, id: a.t });
  return out;
}
function mergeActors() {
  const w = st.walkers;
  if (!w) { st.actors = st.crowd || []; return; }
  st.actors = [...(st.crowd || []).filter((a) => !a.p), ...w];
}
// On foot: the enemies in view (plugins/streetfoes), drawn by windshield.js drawStreetFoes; the HUD reads them too.
// One fighting you, or coming at you, puts your own body in its guard (selfFightClip).
// `hold` { gx, gy } is the tile the fight is holding you on, or null (fightHoldClamp).
export function freelookSetFoes(foes, fighters, serverNow, you, hold) {
  if (!st) return;
  st.foes = foes || [];
  // the guard your weapon wants (plugins/streetfoes guardOfWalker), or null for fists and your stance's
  if (you !== undefined) st.youGuard = you || null;
  // each enemy's next swing on our own clock (performance.now), for its wind-up (windshield.js foeWind)
  const pn = performance.now(), sn = Number.isFinite(serverNow) ? serverNow : Date.now();
  for (const f of st.foes) if (f && f.b && f.b.nx) f.b.nxL = pn + (f.b.nx - sn);
  // whose clock those are: the street's worker has one of its own (windshield.js onThisClock)
  for (const f of st.foes) if (f && f.b) f.b.to = performance.timeOrigin;
  if (hold !== undefined) {
    const was = st.hold;
    st.hold = hold || null;
    if (st.hold && !was) { st.holdFx = { ...st.hold, a: 0, push: 0, free: false }; st.holdSaid = 0; }
    else if (st.hold && st.holdFx) Object.assign(st.holdFx, st.hold, { free: false });
    if (was && !st.hold && st.foes.some((f) => f?.b?.st === 'broken')) st.flash?.("You shook them off. Go, before they're back on you.", 3500);
  }
  // and when each limb it's lost came off, on our clock (windshield.js: cut, thrown, leant over)
  for (const f of st.foes) if (f && f.b && f.b.ms) f.b.msL = f.b.ms.map(([p, at]) => [p, pn + (at - sn)]);
  // other walkers in a fight near you, by street token: windshield.js poses their figures (streetActorPose)
  if (fighters !== undefined) {
    const was = st.fighters || new Map(), now = performance.now();
    st.fighters = new Map((fighters || []).map((f) => {
      const o = was.get(f.t);
      // a beat plays from when it reached us; one we already have keeps its start
      return [f.t, { e: !!f.e, c: f.c, at: f.at, s: f.s, w: f.w || null, t0: o && o.at === f.at ? o.t0 : now }];
    }));
  }
  const F = st.fight || (st.fight = { beat: null, at: 0, n: 0 });
  F.engaged = st.foes.some((f) => f && f.b && f.b.st !== 'dead' && (f.b.tg || f.b.st === 'spotted' || f.b.st === 'engaged'));
  fightFeelFoes(st.foes);   // the lock (fight-feel.js)
}
// THE TAPE (a `fight_beat`, combat.js beatTape): in a room it's the only word that a fight is on, since a room's
// enemies come from the zone's own tick and plugins/streetfoes places nobody indoors. Who's on you, kept with when it
// was heard (roomFight), for your guard, your wind-up and the overlay inside.
export function freelookTape(msg) {
  if (!st) return;
  st.tape = msg?.foes?.length ? { foes: msg.foes, heard: performance.now(), skew: Date.now() - (msg.now || Date.now()) } : null;
}
// Whether the tape has anybody on you (stale after TAPE_FRESH_MS: a fight that ended without telling us). Outdoors that
// counts a fight no street record carries, another player's (PvP); inside it's the only word of any fight.
const TAPE_FRESH_MS = 15000;
const tapeFight = (s) => !!(s.tape && performance.now() - s.tape.heard < TAPE_FRESH_MS && s.tape.foes.some((f) => f.intent !== 'down'));
const roomFight = (s) => !!s.inside && tapeFight(s);
// The other player in a PvP fight, for their street figure's turn ink (windshield.js streetActorPose): their street
// token and their next blow on performance.now()'s clock, with that clock's origin (the street may draw in a worker).
function pvpInkOf(s) {
  if (!tapeFight(s)) return null;
  const f = s.tape.foes.find((q) => q.pc && q.tk && q.intent !== 'down');
  return f ? { t: f.tk, at: performance.now() + (f.at + s.tape.skew - Date.now()), intent: f.intent, to: performance.timeOrigin } : null;
}
// YOUR BODY IN A FIGHT. dispatch.js calls this off the combat messages: 'swing' when your swing lands or misses (a
// `combat` line that isn't a stance, a dodge or a flee wait), 'hit' when something hits you (`combat_incoming`), 'die' on
// `player_death`. The body plays the clip once from when it came; in between, while an enemy is on you, it stands in
// the guard. It decides nothing: the server already has.
export function freelookCombatBeat(kind, o = {}) {
  if (!st) return;
  const F = st.fight || (st.fight = { beat: null, at: 0, n: 0, sw: 0 });
  const now = performance.now();
  // YOUR SWING (fight-strike.js): the stance's next attack, played on from wherever the wind-up held it, thrown at the
  // enemy you're locked on to and the part you called; the blow lands at the clip's contact, contactMs from now
  let contactMs = 0;
  if (kind === 'swing') {
    F.sw = (F.sw || 0) + 1;
    const clip = fightAttack(stanceOf(), st.youGuard, F.sw, selfLow(st)), dur = FIGHT_DUR_S[clip] || 1, wa = fightWindAt();
    const ld = strikeLoad(clip) ?? 0, ph0 = wa ? ld * windHold((now - wa) / WINDUP_MS, WINDUP_MS) : 0, cp = contactPh(clip);   // where the held wind-up has it (selfFightClip)
    contactMs = cp != null ? Math.max(0, (cp - ph0) * dur * 1000) : 0;
    const tok = fightLockToken() || (st.foes || []).find((f) => f && f.b && f.b.tg && f.b.st !== 'dead')?.t || null;
    F.swing = { at: now, clip, ph0, tok, part: fightAimPart() || strikeOf(clip)?.part || 'torso', hit: o.dmg == null || o.dmg > 0, crit: !!o.crit, killed: !!o.killed, toContact: contactMs,
      pow: !!o.pow, tid: tapeTarget(st) };
  }
  // A BLOW ON YOU (combat_incoming): where it landed and how hard, for your body's reaction (actor-layers.js reactAt).
  // How hard is the share of your health it took, up for a critical or a heavy, down for one you braced.
  if (kind === 'hit') {
    const hm = state.player?.hp_max || 100, dk = o.dmg > 0 ? Math.min(0.5, (o.dmg / hm) * 2.5) : 0;
    F.hit = { part: o.part || 'torso', heavy: !!o.heavy || !!o.crit, k: (0.75 + dk) * (o.crit ? 1.25 : 1) * (o.heavy ? 1.3 : 1) * (o.staggered ? 0.7 : 1), n: F.n };
  }
  if (kind === 'dodge') F.dodgeAt = now;
  // your death holds the picture as a comic page (street-comic.js). An enemy's death doesn't: it got in the way
  // (2026-12-18), and a crit only bursts on the overlay (fight-feel.js).
  if (st.foot) {
    if (kind === 'die') streetComicWant('death', o.text);
    fightFeelBeat(kind, { ...o, contactMs, guard: st.youGuard || null });   // whose blow it was, the burst and the hitstop when it lands, and what it throws (fight-feel.js)
  }
  F.beat = kind; F.at = now; F.n++; F.crit = !!o.crit;
  if (kind === 'die') F.dead = true;
  // the blow felt: the whole view jolts for a critical, a kill or your death, and for nothing less. On every swing it
  // was two jolts each way every five seconds, which made the fight hard to follow.
  if (st.root && kind !== 'dodge' && (o.crit || o.killed || kind === 'die')) {
    const cls = kind === 'swing' ? 'fc-jolt-hard' : 'fc-knock-hard';
    clearTimeout(F.joltT0);
    F.joltT0 = setTimeout(() => {
      if (!st?.root) return;
      st.root.classList.remove('fc-jolt', 'fc-jolt-hard', 'fc-knock', 'fc-knock-hard'); void st.root.offsetWidth; st.root.classList.add(cls);
      clearTimeout(F.joltT); F.joltT = setTimeout(() => st?.root?.classList.remove(cls), 420);
    }, kind === 'swing' ? contactMs : 0);
  }
  // dead: every edge of the view goes red (foot-combat.css .fc-hurt). A blow you live through reddens only the side it
  // came from (fight-feel.js hurtEdge), so you can tell where it came from.
  if (kind === 'die' && st.root) {
    let el = st.root.querySelector('.fc-hurt');
    if (!el) { el = document.createElement('div'); el.className = 'fc-hurt'; st.root.appendChild(el); }
    el.classList.toggle('crit', !!o.crit || kind === 'die');
    el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  }
}
// Where GLASS drew the enemies: the street's worker's word while it's painting, else this page's own.
const foeSpots = (s) => footFoeSpots(s) || streetFoeSpots();
// The fight overlay's frame (fight-feel.js): the camera, a projector by GLASS's own sums, and where each enemy is drawn.
// Off in a room and a cutscene.
// ⚠ TWO VIEWS. `cam` is the camera the picture was drawn from, which the marks go on; in third person it stands behind
// you. `view` is your own eyes, which the lock turns and the blows' sides are read from. Both were your eyes until
// 2026-12-16, so in third person every mark sat somewhere beside its enemy.
function fightFeelTick(s, root) {
  const me = lungeView(s, s.freeCam.view()), v = s.drawnCam || me, wrap = root.querySelector('.ws-wrap') || root, W = wrap.clientWidth, H = wrap.clientHeight;
  // inside too (docs/proposals/fight-timeline.md "Rooms"): the bursts, smears, the hurt edge and the tape's tell; a room's
  // enemies have no street spot, so the overlay places what it can't see by the tape alone (fight-feel.js tapeTell)
  const on = !!me && W > 0 && (!s.inside || roomFight(s)) && !s.cine && !s.film && !s.packCam;
  if (!on) { fightFeelFrame(null); return; }
  const focal = viewLatFocal(W, { fovMul: v.fov || 1 }), yaw = v.yaw * Math.PI / 180, fx = Math.sin(yaw), fy = -Math.cos(yaw);
  const pc = Math.cos(v.pitch || 0), ps = Math.sin(v.pitch || 0);
  const spots = new Map(foeSpots(s).map((q) => [q.t, q]));
  fightFeelFrame({
    on, host: wrap, view: me, cam: v, gx: s.gx, gy: s.gy, ground: me.z - FPS_EYE * (s.foot?.eyeK ?? 1),
    project: (x, y, z) => {
      const dx = x - v.x, dy = y - v.y, up = z - v.z, ahead = dx * fx + dy * fy, f = ahead * pc + up * ps;
      if (f <= 1e-4) return null;
      return { x: (W / 2 + focal * ((dx * -fy + dy * fx) / f)) / W, y: (H / 2 - focal * ((up * pc - ahead * ps) / f)) / H };
    },
    where: (t) => spots.get(t) || null,
    aim: (y, p) => s.freeCam.aimAt(y, p),
    stance: state.player?.combat_stance || 'normal',
    winded: windedMult(state.player?.stamina, state.player?.stamina_max ?? 100),
    // in a room, who's on you off the tape, on our clock (performance.now): the overlay's tell for one it can't place
    tape: tapeFight(s) ? s.tape.foes.map((f) => ({ id: f.id, name: f.name, intent: f.intent, at: performance.now() + (f.at + s.tape.skew - Date.now()) })) : null,
  });
}
// THE FIGHT HOLDS YOU (plugins/streetfoes holdOf): while something's on you, your feet stay inside the tile you're
// fighting on. You slide along its edge, and pushing on it lights it up and says how to leave. Where a step would end,
// or null when the edge has nothing to say. Already over it (a step that crossed as the fight started, an alley), you
// can't go further out. Breaking away (`flee`) opens it.
const HOLD_IN = 0.478;   // a body's width in from the edge
function fightHoldClamp(s, x0, y0, x1, y1) {
  const H = s.hold;
  if (!H || s.inside) return null;
  const k = (a0, a1, g) => { const L = Math.max(HOLD_IN, Math.abs(a0 - g)); return Math.max(g - L, Math.min(g + L, a1)); };
  const x = k(s.gx + x0, s.gx + x1, H.gx) - s.gx, y = k(s.gy + y0, s.gy + y1, H.gy) - s.gy;
  if (Math.abs(x - x1) < 1e-9 && Math.abs(y - y1) < 1e-9) return null;
  const now = performance.now();
  if (s.holdFx) s.holdFx.pushAt = now;
  if (now - (s.holdSaid || 0) > 6000) { s.holdSaid = now; s.flash?.("They've got you held. Flee to break away.", 3000); }
  return [x, y];
}
// The held tile's edge for GLASS (windshield.js drawFightHold): up as the fight takes hold of you, green and gone when it
// lets go, brighter while you push on it.
function fightHoldView(s, now) {
  const E = s.holdFx;
  if (!E) return null;
  const dt = Math.min(0.1, (now - (E.t || now)) / 1000);
  E.t = now;
  if (s.hold) E.a = Math.min(1, E.a + dt * 3);
  else { E.free = true; E.a -= dt / 1.4; if (E.a <= 0) { s.holdFx = null; return null; } }
  E.push += ((now - (E.pushAt || -1e9) < 250 ? 1 : 0) - E.push) * Math.min(1, dt * 8);
  return s.inside ? null : { gx: E.gx, gy: E.gy, a: E.a, push: E.push, free: E.free };
}
const stanceOf = () => (FIGHT_STANCES.includes(state.player?.combat_stance) ? state.player.combat_stance : 'normal');
// The guard you stand in: your weapon's (a gun up, a blade or a club ready: actor3d.js guardPistol and the rest) held
// the way your stance holds it, or with bare fists your stance's own (fight-clips.js, as other fighters)
function selfGuard(s) { return fightGuard(stanceOf(), s.youGuard, (g) => !!FIGHT_DUR_S[g], selfLow(s)); }
// crouched (C), a gun is fired from one knee (fight-clips.js KNEEL)
const selfLow = (s) => !!s?.foot?.crouched;
function selfFightClip(s, now, walking) {
  const F = s.fight;
  if (!F) return null;
  if (F.dead) {
    if (now - F.at > 20000) { F.dead = false; return null; }   // a respawn moves you anyway; never stuck on the floor
    return { clip: 'die', ph: Math.min(0.999, fightClipMs(now - F.at) / 1000 / FIGHT_DUR_S.die) };
  }
  const c = F.beat === 'hit' ? (F.crit ? 'hitHard' : 'hit') : F.beat === 'dodge' ? 'dodge' : F.beat === 'swing' ? F.swing?.clip || fightAttack(stanceOf(), s.youGuard, F.sw || 0, selfLow(s)) : null;
  const e = (now - F.at) / 1000;
  // a heavy blow taken: the close-up figure steps back to catch it (actor3d.js hitStep), the crowd's body plays the
  // heavy flinch; the blow's reaction goes on top of whatever clip you're in (selfHitDir)
  if (F.beat === 'hit' && F.hit?.heavy && e < CLIP_DUR_S.hitStep) {
    const dur = FIGHT_DUR_S.hitHard || 0.85;
    return { clip: 'hitHard', ph: Math.min(0.999, e / dur), hdClip: 'hitStep', hdPh: Math.min(0.999, e / CLIP_DUR_S.hitStep) };
  }
  // a swing goes on from where its wind-up held it (freelookCombatBeat `ph0`), on twos with its contact held
  // (fight-strike.js fightClipMs)
  if (c) {
    const dur = (FIGHT_DUR_S[c] || 1) * 1000, cp = contactPh(c);
    const ph = fightClipMs((F.beat === 'swing' ? F.swing?.ph0 || 0 : 0) * dur + e * 1000, cp == null ? null : cp * dur, c) / dur;
    if (ph < 1) return { clip: c, ph: Math.min(0.999, ph) };
  }
  // winding up (fight-feel.js: on Attack, or your next beat off the tape): the next swing's clip, into its load fast
  // and held there (fight-strike.js windHold). In a room the tape is what says you're in a fight (roomFight).
  const engaged = F.engaged || tapeFight(s);
  const wa = engaged ? fightWindAt() : 0;
  if (wa) { const nc = fightAttack(stanceOf(), s.youGuard, (F.sw || 0) + 1, selfLow(s)), ld = strikeLoad(nc); if (ld != null) return { clip: nc, ph: ld * windHold((now - wa) / WINDUP_MS, WINDUP_MS) }; }
  const g = selfGuard(s);
  if (engaged && !walking && !s.foot?.air) return { clip: g, ph: (now / 1000 / (FIGHT_DUR_S[g] || 2.4)) % 1 };
  return null;
}
// THE BLOW ON YOU, as your body takes it (actor-layers.js reactAt, through the close-up figure's `impact`): on your
// record `rec` (extSelf, fpSelf) for REACT.s after it landed, whatever clip you're in by then. The part it landed on,
// how hard (freelookCombatBeat), and its way in the tiles' frame. We're never told where the one who threw it stands,
// so it comes at you from in front, as a fight is faced, a little across: an arm hit from the side it's on, a head hit
// from either side by turns. `a` is that, radians across toward your left; the record's `hd` is the way it faces (the
// crowd's heading: forward is (cos hd, sin hd) in tiles), and gl/street-hd.js turns the tiles' (x, y) into its frame.
function selfHitDir(s, now, rec) {
  const F = s.fight, H = F?.hit, e = F ? (now - F.at) / 1000 : -1;
  if (!rec || !H || F.beat !== 'hit' || !(e >= 0) || e >= REACT.s) return rec;
  const a = H.part === 'left_arm' ? -0.5 : H.part === 'right_arm' ? 0.5 : H.part === 'head' ? ((H.n & 1) ? 0.3 : -0.3) : 0;
  const yaw = Math.PI / 2 - (rec.hd || 0), bx = Math.sin(a), bz = -Math.cos(a);
  const d = [bx * Math.cos(yaw) + bz * Math.sin(yaw), -bx * Math.sin(yaw) + bz * Math.cos(yaw)];
  return { ...rec, impact: { d, part: H.part, k: H.k, tau: e } };
}
// The one your blow in a room is at: whoever the tape has on you first (an NPC fighting you; its id is the room's)
function tapeTarget(s) {
  if (!roomFight(s)) return null;
  const f = s.tape.foes.find((q) => q.intent !== 'down' && !q.pc);
  return f ? String(f.id) : null;
}
// WHOSE TURN, on your own line (gl/house-style.js turnInkOf): yellow while you wind up or swing, your stance's tint the
// rest of a fight, the house ink out of one
function selfTurn(s, clip) {
  if (!(s.fight?.engaged || tapeFight(s)) || s.fight?.dead) return null;
  return clip && strikeOf(clip) ? 'you' : 'st:' + stanceOf();
}
// YOUR BLOW, for your close-up figure (windshield.js selfStrikeAt solves it onto the enemy where it's drawn): which
// enemy, the part, the clip and how far through. Winding up, it's aimed at the lock as it stands.
function selfStrikeOf(s, sp) {
  if (!sp || !strikeOf(sp.clip)) return null;
  const F = s.fight, sw = F?.beat === 'swing' ? F.swing : null;
  const t = sw ? sw.tok : fightLockToken();
  if (!t) return null;
  return { t, part: sw ? sw.part : fightAimPart() || strikeOf(sp.clip).part, clip: sp.clip, ph: sp.ph, miss: sw ? !sw.hit : false };
}
// THE STEP IN: a swing brings you in toward the enemy by what your arm is short (fight-strike.js strikeStepM), from the
// blow's start to its height and back after; in first person your eyes come with it. Tiles to add to where you stand,
// worked out once a frame (`now`) and kept on `s._lg` for the fight overlay's projector.
function fightLunge(s, now) {
  if (s._lg && s._lg.now === now) return s._lg;
  const out = (s._lg = { now, x: 0, y: 0 });
  const F = s.fight, sw = F?.beat === 'swing' ? F.swing : null;
  if (!s.foot || s.inside || !sw || !sw.tok) return out;
  const ph = sw.ph0 + (now - sw.at) / 1000 / (FIGHT_DUR_S[sw.clip] || 1);
  const b = ph < 1 ? (s.foes || []).find((f) => f && f.t === sw.tok)?.b : null, v = b && s.freeCam.view();
  if (!v) return out;
  const dx = b.px - (s.gx + v.x), dy = b.py - (s.gy + v.y), d = Math.hypot(dx, dy);
  if (!(d > 1e-4)) return out;
  // (from your body's middle, which stands FP_BODY.back behind your eyes)
  const step = m2tf(strikeStepM(sw.clip, ph, d / m2tf(1) + FP_BODY.back, sw.part));
  out.x = dx / d * step; out.y = dy / d * step;
  return out;
}
// a camera moved by the step in (the last fightLunge's, or `L`)
function lungeView(s, v, L = s._lg) { return v && L && (L.x || L.y) ? { ...v, x: v.x + L.x, y: v.y + L.y } : v; }
// What the street's enemies need of your last swing (windshield.js drawStreetFoes `fightLink`): which enemy, ms since
// the server's word and from then to your blow landing, the part and whether it hit, and how long since you slipped one.
// Times are ages, not clock readings: the street may be painted on another thread with a clock of its own.
function fightLinkOf(s, now) {
  const F = s.fight, sw = F?.swing, dodgeAge = F?.dodgeAt ? now - F.dodgeAt : 1e9;
  if (!sw || now - sw.at > 3000) return dodgeAge < 1500 ? { t: null, dodgeAge } : null;
  return { t: sw.tok, age: now - sw.at, toContact: sw.toContact, part: sw.part, hit: sw.hit, crit: sw.crit, dodgeAge };
}
// On foot: who's on the tile you're standing on, by name, keyed by street token (plugins/freelook hereFor). Only these
// figures can be walked up to and talked to (streetCardTick).
export function freelookSetHere(list) {
  if (st && list !== undefined) { st.here = new Map((list || []).map((q) => [q.t, q])); st.owCardAt = 0; }
}

// Everything moving in the window (aircraft, boats, trucks), absolute tiles, once a second from
// plugins/freelook. Dead-reckoned between pushes by the track (world-feed.js). An empty list clears.
export function freelookSetContacts(list) {
  if (st && list !== undefined) st.contacts.update(list || []);
  const craft = list && list.find((c) => c && c.parked && c.board);
  if (craft) warmSeatPrograms(craft);
}

// ⚠ A SEAT'S PROGRAMS ON THE PAGE, BEFORE YOU GET IN. On desktop the street on foot is painted by its worker
// (glass/foot-host.js), so the page itself never compiles GLASS's programs, and login-city.js warms them only on the
// login screen, which a remembered login skips. The cockpit of a hover car or bike draws on the page, so the first one
// compiled the world's programs from nothing: 16 to 19 s of frozen page behind its veil (measured 2026-12-19, the
// floor's program 9.6 s and the city's 3.9 s of it). Warmed off to the side once a craft you could get into is near,
// the cockpit finds them in the browser's cache, and boarding froze the page 0.17 s. Once a page, by warmScenes' key.
// ⚠ AND THE LITE BAKE ROUND HER, for the same reason: the street's is the worker's, and the cockpit holds its first
// paint till the page has its own (cockpit.js liteHold). Fetched here, it's usually in by the time you're sat down.
// Asked again for each craft a tile or more from the last, since liteReady only fetches what isn't in.
let seatProgramsWarm = false, seatLiteAt = null;
function warmSeatPrograms(c) {
  if (GL_TIER === 'phone' || typeof window.WebGL2RenderingContext !== 'function') return;
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 400));
  if (!seatProgramsWarm) {
    seatProgramsWarm = true;
    idle(() => { try { warmScenes(['glass']); } catch { /* the cockpit compiles its own */ } }, { timeout: 3000 });
  }
  if (!(RENDER_TUNE?.glassLite > 0) || !Number.isFinite(c?.x) || !Number.isFinite(c?.y)) return;
  if (seatLiteAt && Math.hypot(c.x - seatLiteAt[0], c.y - seatLiteAt[1]) < 1) return;
  seatLiteAt = [c.x, c.y];
  idle(() => import('./gl/lite.js').then((m) => m.liteReady([[c.x, c.y]], 20000)).catch(() => {}), { timeout: 3000 });
}

export function freelookSetSky(sky) {
  if (!st || !sky) return;
  st.field = sky.field || st.field;
  st.ground = sky.ground || st.ground;
  if (typeof sky.hour === 'number') st.hour = sky.hour;
  if (sky.weather) st.weather = String(sky.weather).toLowerCase();
  // and the weather the windows of a room walked in GLASS let in (oneworld-sound.js)
  st.owSky = sky; st.owSound?.sky(sky);
  if (sky.moon != null) st.moon = sky.moon;
  st.event = sky.event || null;
}

// ⚠ THE OTHER RENDERER'S PROGRAMS, ONCE THE WORLD'S UP. The panels that draw a person or a bench of their own (the body
// terminal, the pipe, the kitchen, a trading card) use the room renderer, and its first use in a browser compiled it on
// the spot: 8.7 s of frozen page at the first thing a new player touches (2026-12-15). Once a page, after the loading
// screen has gone, they compile off to the side; where they're cached it costs next to nothing.
let roomPicturesWarm = false;
function warmRoomPictures(id) {
  if (roomPicturesWarm || GL_TIER === 'phone' || typeof window.WebGL2RenderingContext !== 'function') return;
  roomPicturesWarm = true;
  const go = () => {
    if (document.getElementById(id + '-veil')) { setTimeout(go, 2000); return; }
    (window.requestIdleCallback || ((fn) => setTimeout(fn, 400)))(() => import('./gl/room-renderer.js').then(() => warmScenes(['room'])).catch(() => {}), { timeout: 5000 });
  };
  setTimeout(go, 3000);
}
let opening = false;   // asked for, with the renderer still being fetched (freelookComing)
export function openFreelook(ctx = {}) {
  if (ctx.interiors) noteInteriors(ctx.interiors);   // before any branch below can drop this open
  // a new window for somebody aboard a ship under way (plugins/freelook `vessel.moved`): it's for a view that's up, and never opens one
  if (ctx.aboard && (!st || st.warm || !!st.foot !== !!ctx.stand?.foot)) return null;
  const mount = ctx.mount || document.getElementById('area-content');
  // (a warm view is built in a holder of its own, so it needs no pane)
  if (!mount && !ctx.prewarm) return null;
  // ⚠ THE FIRST OPEN FETCHES THE RENDERER AND SO RETURNS null, WHICH IS A CHANGE OF CONTRACT AND
  // IS SAID HERE BECAUSE NOTHING ELSE WOULD SAY IT. The seat re-enters itself once the module is
  // in and opens exactly as before; every open after that is synchronous, because the facade
  // caches. `dispatch.js` ignores the return, which is what makes this safe there — a caller that
  // needs the api on a cold open awaits `loadWindshield()` first, as the smoke does.
  if (!windshieldLoaded()) { opening = !ctx.prewarm; loadWindshield().then(() => { opening = false; openFreelook(ctx); }).catch(() => { opening = false; }); return null; }
  // ⚠ THE STREET OUTSIDE A LOBBY, WARMED (`prewarm`, plugins/freelook): built hidden so walking out through the doors
  // shows it at once, no loading screen. It takes nothing (keyboard, seat ladder, weather) until the real open of the
  // same doorstep wakes it, and a view somebody is using always wins.
  // ⚠ A TELESCOPE IN THE ROOM YOU'RE WALKING IN GLASS IS TAKEN HERE, IN THIS VIEW (owScope): your eye goes to its
  // eyepiece and the tube follows where you look. Opening a second view over the tile tore the street down, flew a staff
  // camera with an orbit over the roof, and left you outside the room when you stepped back.
  if (!ctx.prewarm && st?.woke && st.foot && st.inside && ctx.stand && !ctx.stand.foot && !ctx.stand.mount && owScope(st, ctx.stand)) return st.api;
  if (ctx.prewarm) {
    if (st && !st.warm) return null;
    if (st?.warm && st.gx === ctx.gx && st.gy === ctx.gy) return null;
    // a view left asleep by somebody who walked in at another door: the window moves, and a paint builds what's new
    if (st?.warm && st.foot && ctx.stand?.foot) { reseat(st, ctx); st.warmT0 = performance.now(); if (!st.raf) st.raf = requestAnimationFrame(st.frame); return null; }
    if (st?.warm) closeFreelook();
  } else if (st?.warm) {
    if (ctx.stand?.foot && !ctx.recentre && st.foot) return wakeWarm(ctx);
    closeFreelook();
  }
  // Re-centring is an OPEN with a new window, not a second view: the server sends the same
  // `freelook_open` either way. Swap the ground under the camera and leave the camera where it is,
  // so `freelook 918 903` from an open view moves the world and not the shot.
  // ⚠ A VANTAGE IS NOT A RE-CENTRE, so it never takes the branch below. Re-centring keeps the shot
  // and slides the world under it, which is exactly wrong for somebody who has just walked up to a
  // different telescope: the camera has to be put down where the new one is, on its own mount, with
  // its own leash and its own name in the corner. Told apart on the mount rather than on `stand`
  // being set at all, so the same vantage re-sending its window is still a cheap swap.
  if (st && ctx.map && (ctx.stand?.mount || null) !== (st.stand?.mount || null)) { closeFreelook(); }
  if (st && ctx.map) {
    const ogx = st.gx, ogy = st.gy;
    st.map = internMap(st.map, st.gx, st.gy, ctx.map, ctx.gx ?? st.gx, ctx.gy ?? st.gy);   // see panels/map-intern.js
    st.gx = ctx.gx ?? st.gx; st.gy = ctx.gy ?? st.gy; if (ctx.skyline) st.skyline = ctx.skyline;
    // ⚠ AND THE CAMERA IS REBASED ONLY WHEN IT ASKED. The two re-centres arrive down the same wire
    // and want opposite things: a person typing `freelook 918 903` is naming a place to LOOK AT and
    // keeps the shot while the world slides under it, and the drift follow above is moving the
    // origin out from under a camera that has not moved at all. Matching the tile this view
    // requested is what tells them apart — anything else is somebody else's re-centre.
    // ⚠ AND SO DOES A DOOR YOU WALK OUT OF (`stand.foot`, plugins/freelook openOnFoot), which isn't flagged `recentre`. The
    // origin moved and the eye didn't, so after a walk of a few tiles the next way out threw you that many tiles down the
    // street, and freelookStep's clamp left you across the road from the door (the Solenne, 2026-12-16).
    const onFoot = !!(st.foot && (ctx.recentre || ctx.stand?.foot));
    if ((st.want && st.want.x === st.gx && st.want.y === st.gy) || onFoot || ctx.aboard) { st.freeCam.rebase(ogx - st.gx, ogy - st.gy); st.photoCam?.rebase(ogx - st.gx, ogy - st.gy); }
    // put on foot somewhere else altogether (a teleport, the room button): the eye is nowhere near, so it's stood there
    if (onFoot && !ctx.recentre && !st.inside) {
      const v = st.freeCam.view(), sx = ctx.stand.x || 0, sy = ctx.stand.y || 0;
      if (v && Math.max(Math.abs(v.x - sx), Math.abs(v.y - sy)) > FOOT_STAND_FAR) { st.freeCam.rebase(sx - v.x, sy - v.y); st.freeCam.aimAt(ctx.stand.yaw || 0, 0); }
    }
    st.want = null;
    freelookSetSky(ctx.sky);
    freelookSetActors(ctx.actors);
    freelookSetHere(ctx.here);
    if (ctx.roads !== undefined) st.roads = ctx.roads || null;
    if (ctx.regions) st.regions = ctx.regions;
    // ⚠ A DOOR KEEPS HOW IT STANDS ACROSS A NEW WINDOW. The list is new records, so the door you were walking through
    // was shut again in front of you, and you stuck in it, each time the window moved.
    if (st.foot && ctx.doors) {
      const was = new Map(st.foot.doors.map((d) => [d.gx + ',' + d.gy + ',' + d.edge, d]));
      for (const d of ctx.doors) { const o = was.get(d.gx + ',' + d.gy + ',' + d.edge); if (o && o.open !== undefined) { d.open = o.open; if (o.hold) d.hold = o.hold; } }
      st.foot.doors = ctx.doors;
    }
    if (st.foot && ctx.drains) st.foot.drains = ctx.drains;
    if (st.foot && ctx.interiors) keepInteriors(st, ctx.interiors);
    // ⚠ A PLACE OPENED AGAIN IS A LOGIN (a reconnect after a server restart, the intro's rooms): the server may have put
    // you in another of its rooms (flags.relog_to sends the Lattice back to the In Between), and the room that follows
    // came as a lift's ride (owRide, the same spot in the new copy) and kept you stood in the Lattice's grey. Forgetting
    // the room you were in stands you as a login does (owArrive, on the compass).
    if (st.foot && ctx.place && ctx.stand?.foot && st.inside) st.inside = null;
    // put out of the room by a typed way out: where to stand you, for the step that follows (putOut)
    if (st.foot && st.inside && ctx.stand?.foot && !ctx.roomNext && !ctx.recentre) st.outStand = { x: ctx.stand.x || 0, y: ctx.stand.y || 0, yaw: ctx.stand.yaw || 0, t: performance.now() };
    freelookSetContacts(ctx.contacts);
    return st.api;
  }
  closeFreelook();
  ensureWindshieldStyles();
  ensureFreelookStyles();

  const id = 'freelook-' + Math.random().toString(36).slice(2, 8);
  // (`holder` is where a warm view is built; a harness hands its own in, as `mount` for an open one)
  const warm = !!ctx.prewarm, holder = warm ? ctx.holder || warmHolder() : null, into = holder || mount;
  // A vantage names itself, because "FREE LOOK" over a telescope is the tool's name rather than the
  // thing the player is holding — and this corner label is the only place the view says what it is.
  const stand = ctx.stand || null;
  const label = (stand?.label || 'FREE LOOK').toUpperCase().slice(0, 18);
  into.innerHTML = `<div class="fl-root${stand?.scope ? ' fl-scope' : ''}">`
    + `<div class="fl-view">${windshieldHTML(id, label)}</div>`
    // ── THE SYSTEM CORNER ──────────────────────────────────────────────────
    // What every other seat puts in its top right and nothing else: how big the picture is, which
    // camera it is from, and the way out. Free look had two readouts, big screen and ✕, and none of
    // the ladder — so it is the one seat where the only choice was the whole page or two thirds of
    // a column. Reading outward to the corner: ◧ takes the sidebar, ⛶ the command box,
    // ⤢ the page; FPS is the camera rather than the screen and sits before them; ✕ is last
    // because it is the way off, which is where the wheelhouse puts its own.
    + `<div class="fl-chips">`
    + `<span class="fl-chip" data-at></span>`
    + `<span class="fl-chip" data-wx></span>`
    // ⚠ A VANTAGE DOES NOT GET THIS ONE. It is already standing, on a mount that re-asserts its eye
    // height every frame, and the whole of what a telescope is is that you cannot walk off with it.
    + (stand ? '' : `<button class="fl-chip fl-fps" type="button"></button>`)
    + seatLadderHTML('fl-chip')
    + `<button class="fl-chip fl-x" type="button" title="close the camera (O)">✕</button>`
    + `</div>`
    + `<div class="fl-hint"></div>`
    // on foot, your pack and your tablet, the same buttons and keys as in a room (foot-dock.js)
    + (stand?.foot ? footDockHTML() : '')
    // A phone moves this camera with the free camera's own touch layer (bindFreeCamTouch): drag
    // looks, a left thumbstick moves, pinch zooms, ▲ ▼ climb. It replaced a nine-key pad here.
    + `</div>`;

  const root = into.querySelector('.fl-root');
  // ⚠ OUT OF A SEAT, THE SEAT'S OWN SCENE (panels/board-cover.js leaveSeat, windshield.js keepWindshield): the city round you
  // is drawn already, so there's no loading screen. The page paints first on it, and the street's worker takes over
  // behind that once you're standing there (glass/foot-host.js pageFirstOver).
  const kept = !warm && takeWindshield(id);
  if (kept) document.getElementById(id + '-veil')?.remove();
  const freeCam = createFreeCam();
  freeCam.setTrackReach((x, y, z, ux, uy, uz, max) => reachFrom(st, x, y, z, ux, uy, uz, max));

  st = {
    id, mount: into, root, freeCam, warm, holder, woke: false, warmT0: performance.now(),
    pageFirst: kept ? { t0: performance.now(), n: 0, done: 0, clear: 0 } : null, glReady: kept,
    gx: ctx.gx ?? 0, gy: ctx.gy ?? 0,
    map: ctx.map || null,
    skyline: ctx.skyline || null,     // the tall towers outside the window (windshield.js noteSkyline)
    actors: ctx.actors || [],
    here: new Map((ctx.here || []).map((q) => [q.t, q])),   // who's on your tile, by name (freelookSetHere)
    // What a cockpit is sent and this camera now is too: the highway past the window, the region's
    // colour grade, and everything moving.
    roads: ctx.roads || null, regions: ctx.regions || null, contacts: makeContactTrack(),
    want: null,                       // the re-centre this view has asked for and not yet been given
    roomNext: ctx.roomNext ? performance.now() : 0,   // opened only as a room's backdrop, the room coming next (foot-host.js footWorkerWanted)
    onRecenter: ctx.onRecenter || null,
    stand,
    // the constellations over the sky (star-chart.js) and whether they're held up: C at a telescope (standBlock `stars`)
    // or in the free camera, K anywhere (on foot C crouches); never indoors
    chart: createStarChart(root.querySelector('.ws-wrap') || root), chartOn: false,
    hour: 12, weather: 'clear', moon: undefined, field: null, ground: null, event: null,
    alive: true, raf: 0, last: performance.now(),
    onExit: ctx.onExit || (() => {}),
    // ON FOOT (building-stage.md step 5): the tile the server has you on, and the move sent and not
    // yet answered
    // (`crouched`, `eyeK` and `spin` are the room's crouch and its Q and E, see footKey; `doors` is the way into
    // each building round you, see footBlock)
    foot: stand?.foot ? { tile: { gx: stand.step?.gx ?? ctx.gx, gy: stand.step?.gy ?? ctx.gy }, pending: null, onMove: ctx.onMove || (() => {}),
      crouched: false, eyeK: 1, lift: 0, spin: new Set(), doors: ctx.doors || [], drains: ctx.drains || [],
      // (a jump in the air, what you're stood on top of off one, and the last landing: footStand)
      air: null, perch: 0, landed: null, dip: 0, jumpAsk: 0,
      // the tile the server has you on (freelookStep), and the footstep on its way to it (footSync)
      server: { gx: stand.step?.gx ?? ctx.gx, gy: stand.step?.gy ?? ctx.gy }, sent: null } : null,
    api: null,
  };
  freelookSetSky(ctx.sky);
  freelookSetContacts(ctx.contacts);
  if (st.foot) freeCam.setWalkBlock((x0, y0, x1, y1) => footBlock(st, x0, y0, x1, y1));
  if (st.foot) {
    const s = st;
    // the rooms of every building the server has sent this session, this open's among them (noteInteriors)
    if (sentInteriors.size) keepInteriors(s, allSentInteriors());
    root.classList.add('rp-host');
    s.dock = bindFootDock(root, { pack: (tab) => footPack(s, tab), tablet: () => s.foot.onMove('tablet'), arrange: () => owArrangeStart(s) });
  }

  // ⚠ OPEN ALREADY DETACHED. There is no mount to be on, so the "stowed" state of the camera is not
  // a state this view has — a stowed camera here would be a frozen frame with no controls at all.
  //
  // Standing, the seed is where the vantage IS: the mount answers with a world-tile offset from the
  // tile the window is centred on, which is exactly the vocabulary the camera's own x/y are in.
  // ⚠ THE MOUNT'S OWN BEARING OUTRANKS THE AUTHORED ONE. An instrument on a ship points where the
  // ship is pointing plus its own train angle, and a world yaw written into a content file would be
  // right on the day it was authored and wrong the first time she was sailed anywhere. A vantage on
  // ground that does not move has no mount and keeps its authored yaw.
  // (a function, because a street view kept for the next walk out is stood on its doorstep again: `reseat`)
  const self = st;
  self.seat = () => {
    const sd = self.stand, spot = sd ? standSpot(self, performance.now()) : null;
    freeCam.open(spot
      ? { stand: true, yaw: spot.yaw != null ? spot.yaw : (sd.yaw || 0), x: spot.x, y: spot.y, z: spot.z, eye: spot.z, leash: sd.scope && !sd.mount ? SCOPE_LEASH : sd.leash, ...(sd.foot ? { pace: FOOT_PACE } : {}) }
      : { yaw: 0, z: OPEN_Z });
    // a telescope's lens (open reset it to 1)
    if (sd?.scope) scopeLensOn(freeCam); else freeCam.setLens();
  };
  self.seat();

  const hintEl = root.querySelector('.fl-hint');
  // The raptor being followed ({ id, sp, n, of, lostAt }), and the order ← → walk. See findRaptor.
  // Declared before the first paintHint, which reads it.
  let follow = null, ring = [];
  // The seats' own hint, with the one line that differs replaced: O stows the camera there and
  // closes the view here, and a hint that lied about the way out is worse than no hint.
  //
  // ⚠ AND IT FOLLOWS THE MODE RATHER THAN THE OPEN. The standing line is a DIFFERENT SENTENCE and
  // not the flying one with three clauses struck out — freecam.js's own note says why — so a
  // camera that has put its feet down while still advertising the orbit, the roll and the up-down
  // is advertising three controls that now refuse, which is the first minute of somebody deciding
  // the camera is broken.
  function paintHint() {
    hintEl.style.display = '';
    if (stand?.scope) { hintEl.textContent = ''; hintEl.style.display = 'none'; return; }   // a telescope says its own, clear of the glass (scopeCaption)
    if (follow) {
      hintEl.textContent = `FOLLOWING ${(RAPTOR_NAME[follow.sp] || 'raptor').toUpperCase()} ${follow.n}/${follow.of} · ← → or ${keyText('camera.bird')} next · ↑ ↓ nearer/further · mouse orbits · wheel zoom · WASD lets go · O close`;
      return;
    }
    // A phone gets the touch line, which has no keys in it to replace.
    if (freeCamTouchUI()) { hintEl.textContent = freeCamHint(freeCam.standing); return; }
    // on foot out of a building, the room's own line (room-stage.js), less what the street doesn't have
    // the controls line is off for now (too much text), as the room's is; drop the early return to bring it back
    if (stand?.foot) { hintEl.textContent = ''; hintEl.style.display = 'none'; return; }
    if (stand?.foot) { hintEl.textContent = 'WASD to walk, Shift to run, Space to jump, C to crouch · drag to look, Q and E to turn · wheel zooms · F at a door goes in · G tags the wall you face · I for your pack, P for what you can eat and drink · V looks from behind you · H gets you in or on a vehicle · J shows your health and stamina · T for your tablet · O or ✕ steps back'; return; }
    hintEl.textContent = (freeCam.standing
      ? freeCamHint(true).replace('O steps back', 'hold C for the constellations · ' + (stand ? 'O or ✕ steps back' : 'O or ✕ closes'))
      : freeCamHint(false).replace('O exit', keyText('camera.bird') + ' follow raptor · C constellations · O close'));
  }
  paintHint();

  const atEl = root.querySelector('[data-at]');
  const wxEl = root.querySelector('[data-wx]');

  function frame(now) {
    if (!st || !st.alive) return;
    // ⚠ A VIEW TORN OUT OF THE PAGE CLOSES ITSELF. Anything that rewrites #area-content without asking (the marina's
    // counter did) left this loop painting a detached canvas at full rate: a blank pane, its GL context and a city's
    // worth of garbage a second held until the tab ran out of memory. A parked view is warm and lives in its holder.
    if (!st.warm && st.root && !st.root.isConnected) { const exit = st.onExit; closeFreelook(); try { exit?.(); } catch { /* the socket may be gone */ } return; }
    // ⚠ WARM, NO PAINT TILL THE PROGRAMS HAVE COMPILED (gl/programs.js warmScenes). The first hidden paint built
    // GLASS's context and compiled every program it drew, one LINK_STATUS at a time through Direct3D: 9 s of frozen
    // page under a room in Golden Goose Gardens. They compile off to the side now, and the paint that follows finds
    // them in the browser's cache. Walked out before then (not warm), it paints at once as it always did.
    // ⚠ AND TILL THE LITE BAKE ROUND IT HAS LOADED (gl/lite.js liteReady). Its chunks come by fetch, and a paint
    // before them built every building from its arm (2.6 s of that frame) and then built the city again when they
    // came (another 3.8 s frame). liteReady gives up after 20 s, and the paint goes ahead as before.
    // ⚠ AND THE SAME BEHIND ITS LOADING SCREEN, when this page is to paint it (the street's worker waits for its own,
    // foot-worker.js warmFirst). A login's first paint waited on each cold program in turn and froze the whole browser for 27 s;
    // the loading screen goes on moving now. It only waits while that screen is up, which lifts by itself at 25 s.
    if (!st.warm && !st.glReady && !footWorkerWanted(st) && document.getElementById(st.id + '-veil')) {
      if (!warmScenes(GL_TIER === 'phone' ? ['glass', 'glass-flat'] : ['glass']).ready()) { st.raf = requestAnimationFrame(frame); return; }
      st.glReady = true;
    }
    if (st.warm && !st.glReady) {
      if (!st.glWarm) {
        // (no WebGL to warm, as under the smokes' DOM stub: nothing to wait for, Lite included)
        const w = warmScenes(['glass', 'room']);
        let lite = !!w.none;
        if (!lite) import('./gl/lite.js').then((m) => m.liteReady([[st.gx, st.gy]])).catch(() => {}).then(() => { lite = true; });
        st.glWarm = { ready: () => lite && w.ready() };
      }
      if (!st.glWarm.ready()) { st.raf = requestAnimationFrame(frame); return; }
      st.glReady = true; st.warmT0 = now;
    }
    // UNDER THE PIPE'S RIDE (pipe-slide.js `data-cover`): its first moments fade up over this view's last frame, so
    // nothing is drawn ('freeze': the room going out under it would show through); after that the ride hides it, and a
    // paint five times a second keeps the vat hall building without taking the ride's frames ('thin')
    // (and under the place a dissociative puts you, trip-space.js, which hides it altogether for minutes: 'freeze')
    const cover = st.foot ? (document.querySelector('.ps-overlay') || document.querySelector('.tsp'))?.dataset.cover : '';
    if (cover === 'freeze' || (cover === 'thin' && now - (st.coverAt || 0) < 200)) { st.raf = requestAnimationFrame(frame); return; }
    // and not till GLASS's and the rooms' programs have compiled off to the side (gl/programs.js warmScenes): a paint
    // that met them cold linked each one in turn on this thread, and the ride over it stopped dead for seconds at a time
    if (cover === 'thin' && !warmScenes(['glass', 'room']).ready()) { st.raf = requestAnimationFrame(frame); return; }
    if (cover === 'thin') st.coverAt = now;
    // warm, GLASS bakes the city's surfaces a few ms a frame rather than all in one (gl/world.js glBakeBudget); and so
    // under the pipe slide, where a paint that baked the whole vat hall at once was a hitch in the ride
    // (and out of a seat, which left its city up: what the street wants besides is built behind it, a frame at a time)
    const budget = st.warm || cover === 'thin' || (!!st.pageFirst && performance.now() - st.pageFirst.t0 < PAGE_FIRST_EASE_MS);
    if (budget) glBakeBudget(WARM_BAKE_MS);
    const fs0 = FOOT_PERF.on ? performance.now() : 0;
    try { paint(now); } finally { if (budget) glBakeBudget(0); }
    if (st.goneShot?.due) goneOver(st);   // you're down: the picture's copied off the canvas while it still holds it
    if (FOOT_PERF.on) FOOT_PERF.frame += performance.now() - fs0;
    // warm, it rests as soon as its loading veil has gone (the builds are done) or after 15 s, until it's woken. Every
    // paint here is main-thread GLASS under somebody's room: it used to keep going for 1.5 s, a dozen paints of 70 to 150 ms.
    if (st.warm && (!document.getElementById(st.id + '-veil') || now - st.warmT0 > 15000)) { st.raf = 0; return; }
    st.raf = requestAnimationFrame(frame);
  }
  function paint(now) {
    const dt = Math.max(0, Math.min(0.05, (now - st.last) / 1000)); st.last = now;
    const fp = FOOT_PERF.on ? FOOT_PERF : null, ft0 = fp ? performance.now() : 0;
    // The whole body is guarded for the reason helm-view's is: this loop reschedules itself at the
    // END and paintWindshield has no try/catch of its own, so one throw would freeze the view for
    // good while everything around it carried on.
    try {
      if (follow) followStep();
      if (st.foot) footTurn(st, dt);
      const fs0 = st.foot ? footAt(st) : null;   // where you stood before this frame's walk (footSteps)
      freeCam.step(dt);
      st.photoCam?.step(dt);
      const fs1 = fs0 ? footAt(st) : null;
      owVesselTick(st, now);   // a vessel's rooms on her hull as she sits this frame, and you carried with the deck
      if (st.foot) { footBelt(st, dt); footShove(st, dt); }
      const env = liveEnv();
      const hour = env ? env.hour : st.hour;
      const weather = env ? env.weather : st.weather;
      const moon = env ? env.moon : st.moon;
      if (fs0 && fs1) footSteps(st, dt, fs0, fs1, weather);

      // ⚠ AND THE DECK UNDER A STANDING CAMERA MOVES. The Echelon heaves, pitches and rolls on the
      // same swell her hull is drawn standing in, so her sun deck is at a different height every
      // frame — and a camera pinned to a number taken when the view opened would hang in the air
      // while the ship rose and fell under it. One call, every frame, to the function that puts
      // her own geometry there.
      if (st.foot?.air && jumpHeld(st)) jumpStop(st, now);   // sat, talking, taken by a shot: the jump's over
      if (st.stand) { footPaceSync(st); const s = standSpot(st, now); if (s) freeCam.setEye(st.inside?.pipeCam ? st.inside.pipeCam.z : st.inside?.talkCam ? st.inside.talkCam.z : st.inside?.vatCam ? st.inside.vatCam.z : st.inside?.joinCam ? st.inside.joinCam.z : st.inside?.cookCam ? st.inside.cookCam.z : st.inside?.morphCam ? st.inside.morphCam.z : st.inside?.arrangeCam ? st.inside.arrangeCam.z : st.inside?.chemCam ? st.inside.chemCam.z : st.inside?.pokerCam ? st.inside.pokerCam.z : st.inside?.cupCam ? st.inside.cupCam.z : st.inside?.termCam ? st.inside.termCam.z : st.inside?.sat ? st.inside.sat.z : owGlideZ(st, s.z * footEye(st, dt) + footStand(st, dt, now)) + rideBob(st, now)); }   // sat inside (owSit): the seat's eye; inside, off the floor under you (owFloorZ)
      const ft1 = fp ? performance.now() : 0;
      if (fp) fp.tm = ft1;
      if (st.foot && !st.inside) footBodies(st);   // an enemy is a body: you walk round it, not through it
      if (fp) fpMark(fp, 'footBodies');
      if (st.foot) footClimbTick(st, now, dt);   // H at a ship's ladder: walked up it (footBoard)
      if (st.foot) watchFoot(st, now, flash);
      if (fp) fpMark(fp, 'watchFoot');
      if (st.foot) owGlideTick(st, now);   // in at the street door: the step from the doorway onto the floor (owGlideIn)
      if (fp) fpMark(fp, 'owGlideTick');
      if (st.foot) owStairTick(st);   // up or down a flight inside: stood off its far end in the next room
      if (st.foot && st.owStairs) owStairsTick(st, now);   // through a stairs door: the leaf, the dark and the steps
      if (fp) fpMark(fp, 'owStairTick');
      if (st.foot) owGoingTick(st, flash);   // a step through a doorway the server never answered: put back
      if (fp) fpMark(fp, 'owGoingTick');
      if (st.foot) owSoundTick(st);   // inside, the outside heard through the room's windows (oneworld-sound.js)
      if (fp) fpMark(fp, 'owSoundTick');
      if (st.foot) owTvTick(st, now);   // inside, the set on the wall showing what's on (room-tv.js)
      if (fp) fpMark(fp, 'owTvTick');
      if (st.foot) owTalkTick(st, now);   // inside, talking to somebody: the camera on their face (room-talk.js's shot)
      if (fp) fpMark(fp, 'owTalkTick');
      if (st.foot) owSceneTick(st, now);   // a cutscene in the room you've walked into (room-scene.js)
      if (fp) fpMark(fp, 'owSceneTick');
      if (st.foot) owCineTick(st, now);   // a locked shot a room plays as you arrive (cine-cam.js)
      if (fp) fpMark(fp, 'owCineTick');
      if (st.foot) owFilmTick(st, now);   // the film the first time you walk out of a room that names one (first-out.js)
      if (fp) fpMark(fp, 'owFilmTick');
      // the attendant speaking no longer turns the camera to him while you're in control (David, 2026-12-09); the locked
      // arrival shot (owCineTick) still frames him
      if (st.foot && tvFocus(now)) owTvLookTick(st, now);
      if (fp) fpMark(fp, 'owTvLookTick');
      st.owLate = null;   // (a frame that threw before laying them mustn't pile them up)
      if (st.foot) owEnvctlTick(st);   // inside, a flat's control panel: its page on its own glass (room-envctl.js)
      if (fp) fpMark(fp, 'owEnvctlTick');
      if (st.foot) owLockTick(st, now);   // inside, a locked doorway's leaves and the hologram off its reader (room-lock.js)
      if (fp) fpMark(fp, 'owLockTick');
      if (st.foot) owLiftTick(st);   // inside a lift car, its panel: the hologram with a button for each floor (room-lift.js)
      if (fp) fpMark(fp, 'owLiftTick');
      if (st.foot) owLiftDials(st, now);   // the figure over a landing's lift doors
      if (st.foot) owLiftDoorTick(st, now);   // the lift's doors, the car's and each landing's, sliding as on the Stage
      if (fp) fpMark(fp, 'owLiftDoorTick');
      if (st.foot) owChessTick(st, now);   // inside, the chessman in your hand over the board (gl/room-chess-play.js)
      if (fp) fpMark(fp, 'owChessTick');
      if (st.foot) owPokerTick(st, now);   // inside, a hand of hold'em on the card table and its controls (room-poker-hud.js)
      if (fp) fpMark(fp, 'owPokerTick');
      if (st.foot) owPlumbTick(st, now);   // inside, a running shower, a toilet's bowl, a stream into it (gl/room-plumbing.js)
      if (fp) fpMark(fp, 'owPlumbTick');
      if (st.foot) owFridgeTick(st, now);
      if (fp) fpMark(fp, 'owFridgeTick');
      if (st.foot) owPadTick(st);   // inside, the ring on a Cachet's keypad for whoever may know of it   // inside, a resident's fridge door swung open while they're at it (gl/room-mesh.js swingParts)
      if (fp) fpMark(fp, 'owPadTick');
      if (st.foot) owSlotTick(st, now);   // inside, a slot machine's reels spinning to the server's pull (gl/room-slots.js)
      if (fp) fpMark(fp, 'owSlotTick');
      if (st.foot) owHelmTick(st, now);   // inside a ship's bridge, her wheel, levers and displays, and you at them (room-helm.js)
      if (fp) fpMark(fp, 'owHelmTick');
      if (st.foot) owWorksTick(st, now);   // inside, an engine, its reels and pens going round (works-live.js)
      if (fp) fpMark(fp, 'owWorksTick');
      if (st.foot) owCachetTick(st, now);   // inside, a Cachet going round: its turntable, or the bar folding away and the lab coming up
      if (fp) fpMark(fp, 'owCachetTick');
      if (st.foot) owVendTick(st, now);   // inside, a vending machine sliding out, its plug and its buttons (room-vendor.js)
      if (fp) fpMark(fp, 'owVendTick');
      if (st.foot) owHoistTick(st, now);   // inside a depot, the vehicle on its stand and its panel (room-hoist.js)
      if (fp) fpMark(fp, 'owHoistTick');
      if (st.foot) owVatTick(st, now);   // inside the clone hall, its vats, sleepers, machines and monitors (gl/room-vat.js)
      if (fp) fpMark(fp, 'owVatTick');
      if (st.foot) owShutTick(st, now);   // inside, the shutters or blinds over the room's glass (gl/room-shutters.js)
      if (fp) fpMark(fp, 'owShutTick');
      if (st.foot) owFigTick(st, now);   // inside, whoever the crowd's body can't draw (lying down, in a vat), close up
      if (fp) fpMark(fp, 'owFigTick');
      if (st.foot) owWarpTick(st, now);   // inside, its furniture while you're on something strong enough (room-warp.js)
      if (fp) fpMark(fp, 'owWarpTick');
      if (owVatWait) owVatReadyTick(st, now);   // off the pipe slide, the vat's wake waits for your body (plugins/prologue `vatready`)
      if (st.foot) owCatTick(st, now, hour);
      if (fp) fpMark(fp, 'owCatTick');
      if (st.foot) owBeastTick(st);
      if (fp) fpMark(fp, 'owBeastTick');
      if (st.foot) owMorphTick(st, now);
      if (fp) fpMark(fp, 'owMorphTick');
      if (st.foot) owPodiumTick(st, now);   // inside the In Between, its podium standing, rising, or the session at it (room-podium.js)
      if (fp) fpMark(fp, 'owPodiumTick');
      if (st.foot) owArrangeTick(st, now);
      if (fp) fpMark(fp, 'owArrangeTick');
      st.dock?.setArrange(!!(st.foot && st.inside && (st.inside.mine || st.inside.admin) && !st.owArrange));
      if (st.foot && st.inside && (st.inside.mine || st.inside.admin)) owArrangePrefetch();
      if (fp) fpMark(fp, 'owArrangePrefetch');
      if (st.foot) { owStadiumTick(st); owHoloTick(st); owSignsTick(st); }
      if (fp) fpMark(fp, 'owStadium+Holo+Signs');
      if (st.foot) owCupTick(st, now);   // inside, a Cup close up (room-closeup.js)
      if (fp) fpMark(fp, 'owCupTick');
      if (st.foot) owRinkTick(st, now);   // inside at a rink, the live ice through its openings (room-rink.js)   // inside, a stadium's boards, banners and signs (room-stadium.js)
      if (fp) fpMark(fp, 'owRinkTick');
      if (st.owStudio && st.owStudio.zone !== st.inside?.zone) owStudioStop(st);   // out of the studio's room   // inside, the arrange mode's camera over the room (room-arrange.js)   // inside, a MORPHEX pod's sequence (room-morphex.js)
      if (fp) fpMark(fp, 'owStudioStop');
      if (st.foot) owCookTick(st);   // inside, cooking at the room's hob: walk off and the kitchen shuts   // inside, a pet cat, his day, his voice (gl/room-beasts.js, gl/cat-layer.js)
      if (fp) fpMark(fp, 'owCookTick');
      if (st.foot) owDecals(st);   // inside, the posters and the tags on the walls (room-sheets.js, room-tags.js)
      if (fp) fpMark(fp, 'owDecals');
      streetTagsTick(st);   // outside on foot, a name over everybody nearby (street-tags.js)
      if (fp) fpMark(fp, 'streetTagsTick');
      owSpeechTick(st, now);   // inside, what people say over their heads, and their voices from where they stand (oneworld-speech.js)
      if (fp) fpMark(fp, 'owSpeechTick');
      voiceRingsTick(st);   // on foot, a ring under whoever's talking on voice (voice-rings.js)
      if (fp) fpMark(fp, 'voiceRingsTick');
      if (st.owPipe) owPipeTick(st, now);   // climbing into the Collapse's pipe (owPipeEnter)
      if (fp) fpMark(fp, 'owPipeTick');
      if (st.foot) owCardTick(st, now);
      if (fp) fpMark(fp, 'owCardTick');
      if (st.foot && st.inside) owSettle(st, now);   // inside, the server told where you've stopped
      if (st.inside?.sat) owSeatEyeTick(st);   // sat down, your eyes in front of your neck whichever way you look
      // at a telescope in the room; and one you were taken from without stepping back (moved, or the room gone) lets go of
      // your eye, or its lens would stay on you, which can't be wound back past 4x
      if (st.inside?.sat?.scope) owScopeTick(st, now); else if (st.owScoped) owScopeEnd(st, st.owScoped);
      if (fp) fpMark(fp, 'owScopeTick');
      if (st.foot) owPromptTick(st);   // what F works on, outlined or bracketed, and the key the first few times (oneworld-prompt.js)
      else if (st.owHl) owPromptClear(st);
      // A camera put on its feet with FPS has no mount, but on the Echelon the floor is her deck,
      // not the sea — at the default eye it stood inside her hull and the deck vanished. Asked every
      // frame, because she rides the swell and you walk between her decks.
      else if (freeCam.standing) { const fv = freeCam.view(); freeCam.setEye(deckEyeAt(st, fv, now) ?? FPS_EYE); }

      // THE WORLD FOLLOWS THE CAMERA — see RECENTER_R. One request outstanding at a time, cleared
      // by the window arriving, which is also the throttle: the next one cannot fire until the
      // camera has drifted the same distance again from the NEW centre.
      //
      // ⚠ NOT WHILE STANDING, AND SAID RATHER THAN LEFT TO THE ARITHMETIC. A leash is a fraction of
      // a tile, so the test below could never fire — but the reason it must not is that a vantage
      // is a PLACE, and a window that slid out from under one would be the ground moving while the
      // player stood still on it.
      // The camera may fly under the sea but not through the bottom of it, or into the ground.
      { const f0 = freeCam.view(); if (f0) freeCam.clampFloor(floorZAt(f0.x, f0.y) + 0.04); }
      const fc = freeCam.view();
      const ft2 = fp ? performance.now() : 0;
      if (fc && !st.stand && st.onRecenter && !st.want
          && (Math.abs(fc.x) > RECENTER_R || Math.abs(fc.y) > RECENTER_R)) {
        const nx = st.gx + Math.round(fc.x), ny = st.gy + Math.round(fc.y);
        st.want = { x: nx, y: ny };
        st.onRecenter(nx, ny);
      }

      if (st.sprayLive) sprayLiveApply(st);   // the live piece back on its wall if the window was replaced
      // the lens held on you in third person, so you're sharp and the world behind you goes soft (extViewNow sets
      // E.focusM); let go once when the view ends, and never over the X-90's own hold (owHeld)
      if (!st.owHeld && !st.sceneFocusHeld) {
        const fm = st.extView?.focusM;
        if (fm > 0) { setGlassFocus(fm); st.extFocusHeld = true; } else if (st.extFocusHeld) { setGlassFocus(0); st.extFocusHeld = false; }
      }
      const eyepiece = atEyepiece(st), scopeLens = scopeLensNow(st, now, hour, weather);
      // paintFoot: the page's paintWindshield, or the worker's when RENDER_TUNE.footWorker is on and the frame is the plain
      // street (glass/foot-host.js); st.offThread says which, for the readers of the canvas below
      st.inPic = st.inside && !owOnStep(st) ? st.inside : null; owLean(st, now);   // on a ship, her rooms and your eye tipped with her
      const pf0 = performance.now();
      st.offThread = paintFoot(st, {
        liftDoors: st.owLiftArgs || null,
        external: true, hideOwnShip: true, phase: 'cruise', worldBlend: 1, deckOverhead: true,   // the weather stays over a climbing camera (DECK_FLOOR)
        // the weather badge is painted on the canvas, so html[data-intro]'s CSS can't hide it like the chips
        noWxBadge: document.documentElement.hasAttribute('data-intro') || !!st.inside?.room?.L?.spec?.bare,
        heading: 0, height: 0, speed: 0,
        hour, moon, weather, wxField: st.field, wxGround: st.ground, event: st.event,
        map: st.map, skyline: st.skyline, mapCenter: { x: st.gx, y: st.gy }, mapOffset: { x: 0, y: 0 },
        acX: st.gx, acY: st.gy, airport: 'default',
        // your feet in the street, for your footprints in snow (windshield.js printFeed); none indoors or off foot
        // (the camera's x, y are off the window's centre, so the world point is that plus st.gx, gy)
        walker: st.foot && !st.inside && !st.film && !st.foot.air && freeCam.standing ? ((fv) => fv && { x: st.gx + fv.x, y: st.gy + fv.y })(freeCam.view()) : null,
        // a film flies the whole city, so it draws it all, from the moment it's about to start: on FOOT_TUNE it came
        // in 14 tiles ahead of the camera (owFilmTick)
        tune: st.foot && (st.film || st.filmWant?.ready) ? FILM_TUNE : eyepiece ? SCOPE_TUNE : st.foot ? FOOT_TUNE : (st.stand || freeCam.standing) ? STAND_TUNE : undefined,   // see STAND_TUNE — a seat that cannot move can afford to draw more
        // the Pack open: the camera stands back round you, and you're drawn (packViewNow, packSelf)
        freeCam: st.drawnCam = owLeanCam(st, (st.photoCam && st.photoCam.view()) || st.vatView || (st.goneShot && goneViewNow(st, now)) || (st.sceneNow && st.sceneView) || (st.film && st.filmView) || (st.drainShot && drainViewNow(st, now)) || (st.rideShot && rideViewNow(st, now)) || (st.sprayShot?.third && sprayViewNow(st, now)) || (st.packCam && packViewNow(st, now)) || (st.extView && (owChessView(st, now) || extViewNow(st, now))) || (st.cineNow && !st.owMorph?.ui && (st.cineNow.back > 0 || st.cineNow.up || (st.cineNow.lens ?? 1) !== 1) && cineViewNow(st)) || archCam(st, tvCamView(owLensView(st) || lungeView(st, freeCam.view(), fightLunge(st, now)), now))),
        self: owLeanSelf(st, st.vatView ? (st.selfOut = null) : (st.selfOut = (st.goneShot && goneSelf(st, now)) || (st.sceneNow && sceneSelf(st)) || (st.film && filmSelf(st, now)) || (st.drainShot && drainSelf(st, now)) || (st.rideShot && rideSelf(st, now)) || (st.sprayShot?.third && spraySelf(st, now)) || (st.packCam ? packSelf(st) : st.extView ? extSelf(st, now) : null) || (st.owArrange && arrangeSelf(st))) || (st.rideShot?.inHead || st.goneShot ? null : fpSelf(st, now))),   // (coming back into your eyes off a machine, the camera's inside you: neither body)
          // selfOut: you, seen from outside (your own line goes over your head: oneworld-speech.js)
        actors: st.actors,   // pavement people; meshes up close (gl/actors.js)
        figWant: !!(st.goneShot || st.rideShot),   // the close-up figure loaded with nobody near, for the shots of yourself
        peopleUnculled: !!st.film,   // the first way out's film: no frame-late occlusion on the people (drawStreetActors)
        fightHold: st.foot ? fightHoldView(st, now) : null,   // the edge of the tile a fight is holding you on
        fightLock: st.foot ? fightLockRing(performance.now()) : null,   // the enemy you're locked on to, ringed
        foes: st.foot ? st.foes || null : null,   // placed enemies (plugins/streetfoes), on foot only
        fightLink: st.foot ? fightLinkOf(st, now) : null,   // your last swing, for the enemy it lands on (drawStreetFoes)
        fighters: st.foot ? st.fighters || null : null,
        hops: st.hops?.length ? st.hops : null,   // the jumps other players near you have made (freelookHop)
        pvpInk: st.foot && !st.inside ? pvpInkOf(st) : null,   // the player you're fighting, for their figure's turn ink
        fightFx: st.foot ? fx3dFrame() : null,   // what your blows throw into the street, drawn in it (fight-fx3d.js, gl/fight-fx3d.js)
        // ⚠ THE OWN SHIP IS THE WINDOW CENTRE, hidden, so a contact's offset is from there; the camera
        // flying away from it is the renderer's business (freeCam), exactly as for the helm.
        // The ambient sky traffic rides along, worked out here off the clock (sky-feed.js).
        contacts: (st.ctAt = [st.gx, st.gy], st.ctNow = withSkyTraffic(rideDoor(st, now, st.contacts.size ? st.contacts.frame(st.gx, st.gy, { roadRig: ROAD_RIG_MUL, trueSize: st.foot ? hoverStreetMul : null }) : null), st.gx, st.gy, hour, 16, false, footWalkers(st, freeCam.view()))),   // (ctAt: what those offsets are from, vehiclesOf)
        poundRuns: poundRuns(),   // a vehicle pound fetching somebody's (glass/car-carousel.js)
        padLifts: owPadLifts(st),   // a pad's roof opening for the lift under it (glass/pad-lifts.js)
        columnFar: farColumn(),   // the war party's smoke over the horizon; the paint may be the worker's, which has no feed of its own (glass/column-fx.js)
        footAudio: true,   // heard on the page, from your head (below), not by the paint, which may be the worker's
        roads: st.roads, regions: st.regions,
        bayDoors: st.foot ? bayWalk(st, now, dt) : null,   // a depot's roller door, up for you as you walk to it
        streetDoors: st.foot ? doorLeaves(st, now, dt) : null,
        drains: st.foot && !st.inside ? drainLids(st, now) : null,   // the ways down into the Under, and the one being pushed open
        // the rooms of the buildings near you, drawn in the city (gl/interiors.js); null off foot
        // (and while the arrange mode is up, only the room being arranged: the flats round a landing showed their chairs
        // and desks through its cut walls, and nothing in them can be picked from here)
        interiorRooms: owFrameRooms(st),
        // inside a building (ONE_WORLD), its rooms are drawn whole; outside, a street door's rooms only through it
        // (`inPic`: not until you're through the street door, owOnStep, though the server's had you inside since it opened)
        interiorInside: !!(st.inPic = st.inside && !owOnStep(st) ? st.inside : null),
        // the floor of the room you're in (its matrix's height, tiles): a room below it loses its ceiling (interiorsFrame)
        interiorFloorZ: st.inPic?.room?.M ? st.inPic.room.M[14] : null,
        // and under its ceiling no rain falls on you (windshield.js `roofed`); a roof deck or a balcony is out in it
        roofed: st.inPic ? owRoofed(st) : false,
        // somebody's looking through it, a frame after a frame: the eye catches up with a change of light (gl/hdr.js EYE_TUNE)
        eyeLive: true,
        // and with your eye under the street as well, there's no city to see (windshield.js interiorUploadNow). A ship's
        // lower deck has the sea outside, which is left out of her hold (windshield.js shipHoldWash).
        underStreet: !!(st.inPic?.room && !st.inPic.room.vessel && owRoofed(st) && (freeCam.view()?.z ?? 1) < 0),
        // and the rooms of the flat you're in are dry: the rain is still drawn out past the glass from inside, and not in
        // the room behind you from its balcony (gl/rain.js `dry`)
        dryRooms: st.inPic ? owDryRooms(st) : null,
        // and under it, the city past the glass from the worker's six faces (owPanoFrame), which the frame draws in place of the
        // city once all six are in (windshield.js panoOnly); null until then, and on a roof deck or a balcony
        // (never at a telescope: they're drawn for a naked eye, and at 6x they're a smear)
        pano: st.inPic && st.foot && !eyepiece && owRoofed(st) ? owPanoFrame(st, hour, { weather, moon }) : null,
        // which building that is, so a weak PC spends its interiors on it (interiors-near.js interiorTuneFor)
        interiorHome: st.inside ? st.inside.gx + ',' + st.inside.gy : null,
        // and its rooms' boxes, where no bird is ever drawn (windshield.js indoorsNow)
        indoors: st.inPic ? indoorBoxes(st) : null,
        insideKey: st.inPic?.room?.key || null,   // for the worker to say when it's whole (foot-host.js footRoomUp)
        // and the room you're in with every room a doorway or a flight joins to it, always drawn whole (interiorTuneFor)
        interiorHere: st.inPic ? owHereNow(st) : null,
        // and the storey you're on is cut out of its building's model, which otherwise stays (insideCut)
        roomCut: st.inPic ? insideCut(st) : null,
        // and a sunken floor's hole in the street's ground, or the ground lies over the pit (insidePitHole)
        groundHoles: st.inPic ? insidePitHole(st) : null,
        // and its people, stood where the Stage would stand them (oneworld-people.js, phase C)
        roomPeople: owLeanFolk(st, allRoomPeople(st)),
        // the close-up people of the room you're in, as data, for the street's worker (owFigTick `figSend`)
        roomFigs: st.inside?.room?.figSend ? { key: st.inside.room.key, ...st.inside.room.figSend } : null,
        // and everybody in it as the crowd's records before the page's close-up figures take theirs out (owCrowd), so
        // the worker can stand the crowd's body in for whoever its own builders haven't made yet
        roomPeopleAll: st.inside ? allRoomPeopleAll(st) : null,
        // on foot the near plane comes in to a third of a metre, so people stay whole as you walk up to them
        // (and with your own body drawn under you, closer still, or your chest and hands are cut away: fpSelf)
        // (and while the podium prints you, owMorph's self: your hands are raised a hand's breadth under your eye, and at
        // FOOT_NEAR the arms vanished as they came up, David 2026-12-01)
        // (and at a street door, atDoor: see doorLeaves)
        nearMax: st.foot ? (st.fp?.drawn || st.extView || st.atDoor || st.owMorph?.ui?.on ? FP_NEAR_M * METRE : FOOT_NEAR) : 0,
        // your eye at a telescope: what's too near for it to focus isn't there, and the frame goes through its glass
        nearMin: eyepiece ? (st.scopeEye?.near || SCOPE.nearM) * METRE : 0,
        scopeLens,
      });
      owLeanBack(st);
      // The street heard from where your head is and the way you're looking (foot-sound.js): on the page, since the
      // paint may be in the worker, where there's no audio.
      { const fv = freeCam.view();
        if (fv) { try { footEar(st, fv, hour, weather, env?.wind); } catch { /* audio is never load-bearing */ } } }
      st.chart?.draw(st.chartOn, hour, st.offThread ? null : root.querySelector('.ws-wrap canvas') || root.querySelector('canvas'), scopeLens);
      // a fight's freeze frame, taken from the frame just drawn (street-comic.js: a GL canvas reads only now)
      if (st.pageFirst && !st.pageFirst.done) pageFirstTick(st.pageFirst, performance.now() - pf0);
      if (st.foot) {
        // while the worker paints, the page can't read the canvas it handed over: the worker's copies land on a hidden
        // canvas of the page's own (foot-host.js footLastFrame), asked for only while a freeze is due
        const cv = st.offThread ? footLastFrame(st, root.querySelector('.ws-wrap'), streetComicFrames())
          : root.querySelector('.ws-wrap canvas') || root.querySelector('canvas');
        streetComicGrab(cv, root.querySelector('.ws-wrap') || root);
        fightFeelTick(st, root);
      } else fightFeelFrame(null);

      // ⚠ WHERE THE CAMERA IS, NOT WHERE THE WINDOW IS CENTRED. This read `st.gx,st.gy`, which is
      // the tile the view OPENED on — so the one readout in the view was a constant, and the whole
      // hour spent working out where the missing wall was went past a chip that could have said.
      if (atEl) atEl.textContent = fc ? `${Math.round(st.gx + fc.x)},${Math.round(st.gy + fc.y)}` : `${st.gx},${st.gy}`;
      if (wxEl) wxEl.textContent = `${String(weather || 'clear').toUpperCase()} · ${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;
      // the pages laid on a room's glass (the control panel, a door's hologram), by the matrix this frame was drawn with
      if (st.owLate) { const late = st.owLate; st.owLate = null; for (const fn of late) fn(); }
      if (fp) { const ft3 = performance.now(); fp.n++; fp.cam += ft1 - ft0; fp.ticks += ft2 - ft1; fp.paint += ft3 - ft2; }
    } catch (e) {
      if (!st._errLogged) { console.error('[freelook] frame render error (view kept alive — report this stack):', e); st._errLogged = true; }
    }
  }
  st.frame = frame; st.paint = paint;
  st.raf = requestAnimationFrame(frame);
  // the loading screen stays up until the world round you is in and the rooms near you are built (worldReady), so
  // nothing is still loading in while you stand there
  // and, with the street on its worker, until the worker's street has its buildings in (foot-host.js footReady: drawn
  // from a hand built with the bake all loaded), not just its first fast frames
  if (!kept) veilReady(id, () => worldReady(st) && footReady(id));
  warmRoomPictures(id);
  // and the street's worker hands a room back to the page only once the page has the rooms round you built (foot-host.js
  // pageCaughtUp), so walking in from the street never shows a room without its walls
  // (the page taking a room back from the street's worker, glass/foot-host.js pageCaughtUp: the room you're in has to be on
  // the card, not only built)
  st.pageReady = () => worldReady(st) && (!st.inside?.room || glInteriorUp(st.id, st.inside.room.key));

  let freeIdle = null, unbindPointer = null;

  function onKey(e) {
    // the default letter of whatever the press is bound to (Settings → Controls, keybinds.js), so the comparisons
    // below read the same whichever key the player moved each action to
    const k = keyFor(e, st.foot ? 'foot' : 'camera');
    const down = e.type === 'keydown';
    // ⚠ A PRESS ONLY COUNTS WHILE THIS SEAT HAS THE KEYBOARD, AND A RELEASE COUNTS WHEREVER IT IS
    // DELIVERED. The typing guard is right for a keydown — somebody writing a message must not be
    // flying the camera — and it was catastrophic for a keyup: click into the command box with E
    // down (or let input.js's auto-focus take it there for you) and the release is addressed to an
    // INPUT, dropped here, and never taken out of the camera's held set. The shot then swings at
    // 62°/s for the rest of the session with nothing held down and nothing on screen to say why.
    // Same rule, and the same reason, as cab-view.js's own HOLD_KEYS record.
    if (/^(INPUT|TEXTAREA)$/.test(e.target?.tagName) || e.target?.isContentEditable) {
      if (!down) { freeCam.onKey(k, false); st.foot?.spin.delete(k); }
      return;
    }
    // the spray can's dialog is over the street: a press is the dialog's (a release still lets go here)
    if (down && document.getElementById('spray-overlay')) return;
    // at a ship's wheel the helm has every key it names (helm-console.js HANDS), presses and releases both, or a wheel
    // held over would never stop turning
    if (st.inside?.sat?.helm && st.owHelm && !(down && document.getElementById('tablet-os-overlay')) && st.owHelm.ui.key(e, k, down)) { e.preventDefault(); return; }
    // on foot the tablet has the keys while it's up, as it does over a room, and the Pack while it's open; I, P and T
    // are the dock's (foot-dock.js)
    if (down && st.foot) {
      if (document.getElementById('tablet-os-overlay')) return;
      // the kitchen over a room walked in GLASS (kitchen-stage.js) has the keys while it's up, but for walking and turning
      // when it's drawn into the room at its hob (`ks-hosted`) and not showing you something close up, as on the Stage
      const ks = document.getElementById('ks-root');
      if (ks && !(ks.classList.contains('ks-hosted') && !st.inside?.cookCam && !e.ctrlKey && !e.metaKey && !e.altKey && (/^[wasd]$/.test(k) || k === 'shift' || /^arrow/.test(k)))) return;
      // U frees the cursor and turns mouse look off; pressed again it turns mouse look back on
      if (k === 'u' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); toggleMouselook(); return; }
      if (st.pack?.key(e) || st.dock?.key(e)) { e.preventDefault(); return; }
      // the arrange mode has the keys while it's up (room-arrange.js); B opens it in a room that's yours
      if (st.owArrange) return;
      // a Cup close up has the keys while it's open, Escape steps back (room-closeup.js key)
      if (st.owCup?.ui?.key(e)) { e.preventDefault(); return; }
      if (st.owCup?.ui?.on) return;
      // the bypass on a door's hologram has Space and Escape while it's up (room-lock.js key), as on the Stage
      if (st.owLock?.ui.key(e)) { e.preventDefault(); e.stopPropagation(); return; }
      if (k === 'b' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && st.inside && (st.inside.mine || st.inside.admin)) { e.preventDefault(); owArrangeStart(st); return; }
    }
    // ⚠ O CLOSES THE VIEW, NOT THE CAMERA. In a seat the camera goes back on its mount and the
    // vehicle is still there; here there is nothing to go back to, so the same key has to mean the
    // same thing to the player — "put this away" — and what it puts away is the whole view.
    if (k === 'o' && down && !e.repeat) { e.preventDefault(); if (st.inside?.sat?.scope || st.inside?.sat?.helm) owStand(st); else st.onExit(); return; }
    // C held (K on foot, where C crouches) lays the constellations over the sky (star-chart.js); not indoors
    if (st.chart && !e.ctrlKey && !e.metaKey && !e.altKey && (k === 'k' || (k === 'c' && !st.foot))) {
      // indoors by the server's own reckoning (environment.js), so an open roof such as the Solenne's sky deck counts as out
      e.preventDefault(); st.chartOn = down && !(st.inside && isFxIndoors()); return;
    }
    // ON FOOT THE KEYS ARE THE ROOM'S (room-walk.js), so the street door doesn't change what your hands do: WASD,
    // Shift to run, C or Ctrl to crouch, Q and E to turn. Nothing else of the camera's is bound: no speed ladder,
    // no lift, no roll, no pointer key.
    if (st.photoCam) { if (st.photoCam.onKey(k, down)) e.preventDefault(); return; }   // photo mode's camera takes every key
    if (!st.foot && atEyepiece(st) && scopeKey(st, e, k, down)) { e.preventDefault(); return; }
    if (st.foot) { if (footKey(st, e, k, down)) e.preventDefault(); return; }
    // The nav-mark switch is bound here too, even though this view suppresses the marks whatever it
    // is set to (a detached camera always does — see NAV_MARKS in windshield.js). It is the same
    // module flag the seats throw, so a builder who turns it off out here has turned it off in the
    // cab they get into next, which is very likely what they meant.
    if (k === 'n' && down && !e.repeat) { e.preventDefault(); navMarks(); return; }
    if (k === 'b' && down && !e.repeat) { e.preventDefault(); findRaptor(e.shiftKey ? -1 : 1); return; }
    // Following, the arrows are the bird's: ← → step through the raptors and ↑ ↓ bring the camera in
    // or send it back. The release still goes to the camera, so an arrow held from before the follow
    // started is let go of rather than left turning it.
    if (follow && k.startsWith('arrow')) {
      e.preventDefault();
      if (!down) freeCam.onKey(k, false);
      else if (k === 'arrowleft' || k === 'arrowright') { if (!e.repeat) findRaptor(k === 'arrowright' ? 1 : -1); }
      else freeCam.dolly(k === 'arrowup' ? -1 : 1);
      return;
    }
    if (freeCam.onKey(k, down)) e.preventDefault();
  }
  // ── B: FOLLOW A RAPTOR ──────────────────────────────────────────────────────
  // B flies the camera in on the nearest hawk or peregrine the renderer has in its flock window and
  // stays with it: freecam's `track`, fed where the bird is drawn every frame. ← → (or B and SHIFT+B)
  // step through the others, ↑ ↓ and SHIFT+wheel set the distance, the mouse swings round the bird,
  // and W/A/S/D/R/F let go where the camera is.
  // ⚠ THE ORDER IS FIXED WHEN THE FOLLOW STARTS. Sorted by distance from the eye on every press, the
  // nearest other bird to the one you are on is usually the one you just left, so → ping-ponged
  // between two and never reached a third. Birds that leave the window drop out of the ring and new
  // ones join the end.
  // ⚠ STANDING, B ONLY TURNS THE LENS. A camera on its feet (a vantage, or FPS) cannot fly to a bird,
  // and a telescope swung onto one is what this key always did there.
  let raptorIdx = -1, raptorAt = 0;
  function raptorList() {
    const fv = freeCam.view();
    if (!fv) return [];
    const ex = st.gx + fv.x, ey = st.gy + fv.y;
    return raptorsNow().map((r) => ({ ...r, d: Math.hypot(r.x - ex, r.y - ey) })).sort((a, b) => a.d - b.d);
  }
  function findRaptor(step) {
    const list = raptorList();
    if (!list.length) { flash('No raptors in range.'); return; }
    if (freeCam.standing) {
      const fv = freeCam.view();
      const now = performance.now();
      raptorIdx = (now - raptorAt < 8000) ? (raptorIdx + 1) % list.length : 0;
      raptorAt = now;
      const r = list[raptorIdx];
      freeCam.aimAt(Math.atan2(r.x - st.gx - fv.x, -(r.y - st.gy - fv.y)) * 180 / Math.PI, Math.atan2(r.z - fv.z, Math.max(0.05, r.d)));
      const nm = RAPTOR_NAME[r.sp] || 'raptor';
      flash(`${nm[0].toUpperCase() + nm.slice(1)} · ${r.d.toFixed(1)} tiles (${raptorIdx + 1}/${list.length})`);
      return;
    }
    if (!follow) ring = list.map((r) => r.id);
    else {
      const live = new Set(list.map((r) => r.id));
      ring = ring.filter((id) => live.has(id));
      for (const r of list) if (!ring.includes(r.id)) ring.push(r.id);
    }
    const at = follow ? ring.indexOf(follow.id) : -1;
    const id = at < 0 ? ring[0] : ring[((at + step) % ring.length + ring.length) % ring.length];
    const r = list.find((q) => q.id === id);
    const fresh = !!follow && follow.id !== id;
    follow = { id, sp: r.sp, n: ring.indexOf(id) + 1, of: ring.length, lostAt: 0 };
    freeCam.track(r.x - st.gx, r.y - st.gy, r.z, fresh);
    paintHint();
  }
  // Every frame, before the camera steps: where the bird is now. A bird missing for a moment is a
  // re-centre in flight; missing for two seconds it has gone (out of the window, or dusk).
  function followStep() {
    if (!freeCam.tracking) { follow = null; paintHint(); return; }   // a movement key or FPS let go
    const r = raptorsNow(Date.now(), follow.id)[0];
    if (r) { follow.lostAt = 0; freeCam.track(r.x - st.gx, r.y - st.gy, r.z); return; }
    const now = performance.now();
    if (!follow.lostAt) follow.lostAt = now;
    else if (now - follow.lostAt > 2000) {
      const sp = follow.sp;
      freeCam.untrack(); follow = null;
      flash(`Lost the ${RAPTOR_NAME[sp] || 'raptor'}.`);
    }
  }
  let flashT = null;
  function flash(msg, ms = 2500) {
    hintEl.textContent = msg;
    clearTimeout(flashT);
    flashT = setTimeout(paintHint, ms);
  }
  // ⚠ AND ALT-TAB IS THE ONE THE LENIENCY ABOVE CANNOT CATCH. The keyup for whatever was held goes
  // to whatever you switched to and this window never hears it at all, so there is no release to be
  // lenient about — the camera simply flies on, over a city nobody is looking at, until somebody
  // comes back and presses the key again to let go of it. The cab binds both hooks for the same
  // failure and for the same reason: `blur` is "this window is no longer taking keys" and
  // `visibilitychange` is "this tab is not on screen", and either can happen without the other.
  const onLetGo = () => { freeCam.releaseAll(); self.foot?.spin.clear(); self.owHelm?.ui.release(); };
  const onHidden = () => { if (document.hidden) onLetGo(); };
  root.querySelector('.fl-x')?.addEventListener('click', () => { if (st?.inside?.sat?.scope || st?.inside?.sat?.helm) owStand(st); else st?.onExit(); });
  // ⤢ big screen — the whole window with nothing on it, which is what this view was always
  // reaching for: no sidebar, no log, no chips, no hint, no pane border. It is the only seat with
  // no ⛶ ladder under it, because there is no cockpit here to make room for — the pane was already
  // all picture, and the only thing left to take is the page.
  // ⚠ ESC LEAVES BIG SCREEN AND O STILL CLOSES THE VIEW. Two ways out of two different things, and
  // the second one goes on working in here — which is why this button is safe to let fade with the
  // rest of the chrome.

  // ── FPS: THE CAMERA PUTS ITS FEET DOWN ──────────────────────────────────────
  //
  // The one button in this row that is about the CAMERA rather than about the screen. `freecam.js`
  // has had a standing mode since the telescopes shipped and nothing could reach it without being
  // a vantage: feet on the ground, W walking on the level instead of carrying the lens, no orbit,
  // no roll, no up-down.
  //
  // ⚠ UNLEASHED, WHICH IS THE ONE THING THAT MAKES IT A PERSON RATHER THAN A TELESCOPE. A vantage
  // takes `STAND_LEASH` because it IS a place — half a deck's width, and walking off it would mean
  // it was never standing anywhere. This is somebody on foot in a city, so the tether is 0 and the
  // clamp in `place` is inert by arithmetic rather than by a guard.
  //
  // ⚠ AND `freeCam.standing` IS NOT `st.stand`. The second is "this view was OPENED as a vantage",
  // which decides the label, the recentre branch, the detail tune and whether the mount re-asserts
  // the eye height every frame; the first is "the camera's feet are down right now". Reading one
  // for the other puts a telescope's mount under a walking camera, which pins it to the deck it is
  // nowhere near.
  const fpsBtn = root.querySelector('.fl-fps');
  function paintFps() {
    if (!fpsBtn) return;
    const up = freeCam.standing;
    fpsBtn.textContent = up ? 'FLY' : 'FPS';
    fpsBtn.title = up ? 'back to the flying camera' : 'first person: put the camera on its feet and walk';
    fpsBtn.classList.toggle('on', up);
    fpsBtn.setAttribute('aria-pressed', up ? 'true' : 'false');
  }
  paintFps();
  fpsBtn?.addEventListener('click', () => {
    const fv = freeCam.view();
    const eye = deckEyeAt(st, fv, performance.now());
    freeCam.setStand(!freeCam.standing, { leash: 0, eye: eye ?? FPS_EYE });
    paintFps();
    paintHint();
  });
  // ⌨ THE KEYBOARD IS THIS VIEW'S WHILE IT IS OPEN. Every key this camera flies on — W/A/S/D, Q/E,
  // the brackets — is an ordinary letter, and the command bar is a text input a few hundred pixels
  // below the picture: a player who has clicked it once is flying nothing and typing "wasd" into
  // the chat box. The cab and the flight sim have taken the keyboard on mount for a long time and
  // this seat never did, which is why it is the one the complaint was about. See seat-keys.js.
  // What a view on screen takes: the page's weather overlay off, the idle timer, the pointer, the keys, the seat
  // ladder (◧ ⛶ ⤢, seat-ladder.js) and the keyboard. A warm view takes them when it's woken.
  let ladderBound = false;
  self.wake = () => {
    if (self.woke) return;
    self.woke = true;
    suppressWeatherFx(true, 'freelook');   // this view draws its own sky; the room-pane overlay's bow lay flat across the towers
    freeIdle = bindFreeCamIdle(freeCam);
    freeIdle.wake();
    // on foot with a mouse it's the room's drag, not the camera's held pointer; a phone keeps the camera's touch layer
    const glass = root.querySelector('.ws-wrap') || root;
    self.owGlassEl = glass;
    unbindPointer = self.foot && !freeCamTouchUI() ? bindFootPointer(glass, freeCam, (e) => owClick(self, e, glass), (e) => { owTvHover(self, e, glass); owTouchHover(self, e, glass); }, (e) => owTvWheel(self, e, glass), (e) => owChessPress(self, e, glass) || owCatPress(self, e, glass) || owDancerPress(self, e, glass), () => (self.extView && (!self.inside || extInside(self)) ? self.extView : null), (ev) => footUse(self, ev), (e) => !!self.owMorph || owChessSat(self) || !!(self.owTv && owTvPoint(self, e, glass))) : bindChessTouch(self, glass, () => bindFreeCamPointer(glass, freeCam, { still: () => owChessSat(self) }));
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', onLetGo);
    document.addEventListener('visibilitychange', onHidden);
    // a view woken a second time (parkFreelook) gets fresh buttons: binding the same ones twice makes each click two
    if (ladderBound) for (const b of root.querySelectorAll('.seat-side, .seat-fs, .seat-big')) b.replaceWith(b.cloneNode(true));
    ladderBound = true;
    bindSeatLadder(root);
    claimSeatKeyboard(root, { label: self.foot ? 'STREET' : stand ? 'VIEW' : 'CAMERA' });
    if (self.foot) setSprayStage(FOOT_SPRAY);
    self.last = performance.now();
    if (!self.raf) self.raf = requestAnimationFrame(frame);
  };
  if (!warm) self.wake();

  st.teardown = () => {
    if (!self.woke) return;
    clearSprayStage(FOOT_SPRAY);
    endSeatKeyboard(root);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKey);
    window.removeEventListener('blur', onLetGo);
    document.removeEventListener('visibilitychange', onHidden);
    unbindPointer?.();
    freeIdle?.unbind();
  };
  // Asleep (parkFreelook): everything `wake` took is given back but the page's layout, which the Room Stage coming
  // into the pane keeps (keepSeatRung), and the frames stop.
  self.sleep = () => {
    if (!self.woke) return;
    self.teardown();
    self.woke = false;
    self.pack?.close();
    freeCam.releaseAll(); self.foot?.spin.clear();
    suppressWeatherFx(false, 'freelook');
    cancelAnimationFrame(self.raf); self.raf = 0;
  };
  st.api = {
    setSky: freelookSetSky,
    recentre(rows, gx, gy) { if (Array.isArray(rows) && rows.length) st.map = rows; if (gx != null) st.gx = gx; if (gy != null) st.gy = gy; },
  };
  return st.api;
}

// `byPlayer`: the player shut the view (its ✕, O, the room button). That also ends the In Between's film page
// (cine-intro.js), which otherwise outlives the view and lays the room text out as a row of columns with the sidebar and
// log hidden. A close that's only a re-open or a hand-over leaves the film running.
export function closeFreelook({ byPlayer = false } = {}) {
  streetComicStop();   // a freeze frame never outlives the street
  if (byPlayer) endCineIntro();
  if (!st) return;
  const s = st; st = null;
  s.alive = false;
  s.chart?.remove();
  if (s.owSound) { s.owSound.stop(); s.owSound = null; }
  if (s.voiceRings) { s.voiceRings.dispose(); s.voiceRings = null; }   // and the rings under whoever's talking on voice
  if (s.owTv) { s.owTv.stop(); s.owTv = null; }   // and the set, which hands tv.js's panel back
  if (s.owHoist) { s.owHoist.ui.dispose(); s.owHoist = null; }   // and a depot's vehicle panel
  owLockStop(s);   // and a locked doorway's hologram
  owLiftStop(s);   // and a lift car's panel
  owPanoStop(s);   // and the worker painting the view out
  if (s.owEnv) { s.owEnv.ui.stop(); s.owEnv.host.remove(); s.owEnv = null; }   // and a control panel's page   // the rain through a room's windows goes with the view
  if (s.woke) suppressWeatherFx(false, 'freelook');
  cancelAnimationFrame(s.raf);
  try { s.teardown?.(); } catch { /* a half-built view still has to come down */ }
  // ⚠ THE GL SCENE GOES WITH IT. This view mints a fresh canvas id per open (the helm's own trap,
  // written up at disposeWindshield): without this, every open would leave a WebGL context, its
  // atlas page and its float targets behind, and the browser force-loses the OLDEST context past
  // sixteen — which is the seat somebody is actually flying.
  try { s.freeCam.close(); } catch { /* ditto */ }
  try { disposeWindshield(s.id); } catch { /* ditto */ }
  try { disposeFoot(s.id); } catch { /* ditto: the street's worker, if it had one */ }
  // The page-level layout this view turned on. All three are the PAGE's rather than the pane's, so
  // nothing else takes them down — and a player who closed the camera at ⛶ with the sidebar hidden
  // would be handed a room description with no panels, no log and no command box.
  // (asleep too: a parked view closed left the log folded away and the room text laid across the whole page)
  // ⚠ NOT WHEN A SEAT HAS THE PANE ALREADY. Climbing into a truck, a boat or a racer off the street writes the seat over this
  // view, and this close comes a moment later (its own loop finding it was torn out, or the server's freelook_close). It
  // emptied the pane whoever's it was by then: you were in the cab, with nothing on the screen (2026-12-27).
  const taken = s.mount?.contains?.(s.root) === false && !!s.mount.querySelector('.ws-wrap, .ul-root');
  if (!taken) {
    releaseSeatLadder();
    if (s.mount) s.mount.innerHTML = '';
  }
  s.holder?.remove();
}

// Where the vantage is, in the vocabulary the camera's own x/y are in: a world-tile offset from the
// tile the window is centred on, plus an absolute eye height. A named mount is asked; otherwise the
// vantage's own authored numbers stand, which is right for anything on ground that does not move.
// ⚠ IT MAY ANSWER null — the mount reads the centre cell, and a window whose centre is not what the
// vantage said it was is a window this camera has no business standing in. The caller falls back to
// the flying camera rather than putting the eye somewhere invented.
// A standing eye is FPS_EYE (foot-tune.js), 1.6 m.
// On foot, the Room Stage's pace (room-walk.js: 5.5 ft a second; indoors Shift no longer runs), in tiles: FPS_EYE
// is 1.6 m, so a metre is FPS_EYE / 1.6 tiles. Out of the front door you walk as you did in the lobby.
// ⚠ ONLY INDOORS. On the street a tile takes FOOT_STEP_MS whichever view you play in (docs/proposals/foot-transit.md), so
// the street walk is that pace times STREET_PACE_K, about 3.5 times true, and Shift runs a tile in FOOT_STEP_MS.run.
// Rooms walked in GLASS are drawn at true size and keep the true walk. footPaceSync picks which every frame.
const ROOM_PACE = { walk: 5.5 * FT_M * FPS_EYE / 1.6, run: 1 };
const FOOT_PACE = { walk: ROOM_PACE.walk * STREET_PACE_K, run: FOOT_RUN_K };
function paceFor(s) {
  const base = s.inside ? ROOM_PACE : FOOT_PACE, k = s.inside?.climbK ?? 1, crouch = s.foot?.crouched ? 0.5 : 1;
  if (k < 1) return { walk: base.walk * crouch * k, run: 1 };
  return crouch < 1 ? { walk: base.walk * 0.5, run: 1 } : base;
}
function footPaceSync(s) {
  if (!s?.foot || !s.freeCam) return;
  const p = paceFor(s);
  if (p.walk === s._paceW && p.run === s._paceR) return;
  if (s.freeCam.setPace(p)) { s._paceW = p.walk; s._paceR = p.run; }
}
function deckEyeAt(s, fv, now) {
  if (!s.map || !fv) return null;
  const q = shipsNear(s.map, s.gx, s.gy, s.gx + fv.x, s.gy + fv.y, 2)[0];
  if (!q) return null;
  const X = q.x - s.gx, Y = q.y - s.gy;
  return yachtDeckEye(fv.x - X, fv.y - Y, q.c.heading || 0, now, [X, Y]);
}

function standSpot(s, now) {
  const stand = s.stand;
  if (!stand) return null;
  if (stand.mount && MOUNTS[stand.mount]) {
    const R = s.map ? (s.map.length - 1) / 2 : 0;
    const m = MOUNTS[stand.mount](s.map, R, now);
    if (m) return m;
  }
  if (stand.foot) return { x: stand.x || 0, y: stand.y || 0, z: FPS_EYE };
  if (stand.eye != null) return { x: stand.x || 0, y: stand.y || 0, z: stand.eye };
  // a telescope with neither (the server's `storey`): stood on your floor, a 3.5 m storey a floor, at a standing eye. A
  // vantage never falls back to the flying camera, whose orbit and height were what made a telescope a staff camera.
  const tpm = FPS_EYE / 1.6, storey = Math.max(1, Number(stand.storey) || 1);
  return { x: stand.x || 0, y: stand.y || 0, z: ((storey - 1) * 3.5 + 1.6) * tpm };
}

// ── ON FOOT: EVERY TILE EDGE IS A MOVE ───────────────────────────────────────
//
// Walking the street after the street door (plugins/freelook openOnFoot). The camera walks freely;
// crossing into another tile sends `footstep <gx> <gy>` (footSync), and the server's 'freelook_step'
// says where you are. A refusal puts you back just inside the tile you're on. Walking in at a building's
// door is walking in: the engine passes you through its facade, and the Room Stage or the room text takes
// the pane. Anywhere else on a building's tile is an alley (footTile).
// DOOR_SEAM_AT: a room GLASS takes (owSeamless) is walked into, with no cover to take a frame for, so the step goes from
// just in front of the glass, a body's width out, not 1.8 m short of it. From 0.11 the eye stood still there and then
// jumped 2.2 m to inside the door when the room came (2026-12-05, Screw It). The rest is walked (owGlide).
const FOOT_STAND_FAR = 1.5;   // tiles: an eye further than this from where a street door stands you didn't walk out of it (openFreelook)
const FOOT_WAIT_MS = 8000, DOOR_ENTER_AT = 0.11, DOOR_SEAM_AT = 0.025, OUT_BACK = m2tf(0.35);
function watchFoot(s, now, flash) {
  s.flash = flash;   // freelookStep's refusal reason
  const f = s.foot, fv = s.freeCam.view();
  if (!fv || s.inside) return;   // inside, a doorway sends the move (insideBlock)
  const ax = s.gx + fv.x, ay = s.gy + fv.y, cx = Math.round(ax), cy = Math.round(ay), T = f.tile;
  lastOut = { gx: T.gx, gy: T.gy, t: performance.now() };
  const back = (bx, by) => s.freeCam.rebase(bx - ax, by - ay);
  if (f.pending) {
    if (now - f.pending.t < FOOT_WAIT_MS) return;
    const b = f.pending.back;
    f.pending = null; f.walkIn = null;
    uncoverPane();   // a door that wouldn't let you in: the street again
    back(b[0], b[1]);
    flash("You can't go that way.");
    return;
  }
  // held by a fight: no door takes you and no edge is crossed (fightHoldClamp); the server still hears where you are
  if (s.hold) { footSync(f, now); footPos(f, ax, ay, fv.yaw, now); return; }
  // inside a tile, a little in from its edge, on the side you were walking to
  const inside = (px, py) => [px + Math.max(-0.42, Math.min(0.42, ax - px)), py + Math.max(-0.42, Math.min(0.42, ay - py))];
  // ⚠ IN AT THE GLASS, NOT AT THE TILE'S EDGE. The doors stand 0.014 of a tile short of the edge, and the camera's
  // near plane cuts them away from about 0.07 out, so walking up to the edge showed the inside of the model's shell,
  // and that was the frame the cover was taken from. Measured at the Solenne: 0.11 from the glass the doorway (and the
  // lobby in it) fills the view, 0.06 is grey. So the step through a door goes from here, in the doorway's width.
  // UP A DOCKED SHIP'S LADDER: you're on the pier's tile all the way up, and at her rail the step aboard goes as her
  // own tile (`footstep`), which the server takes through the gangway's gate and on in through her door (plugins/freelook
  // cmdFootstep), so you're stood just inside the foyer when its room_view comes (freelookTakeRoom). A refusal (not
  // invited) puts you back on the pier.
  const lad = ladderAt(s, ax, ay);
  if (lad?.on) {
    const seam = owSeamless(s, lad);   // asked all the way up, so her foyer is built by the time you're at the rail
    if (lad.k <= LADDER_TOP && !f.boarding) {
      f.boarding = true;
      f.walkIn = seam ? { t: performance.now(), gx: lad.gx, gy: lad.gy, at: [ax, ay], wide: true } : null;   // on in through her door with no cover, as at a street door
      f.back = inside(T.gx, T.gy);
      f.pending = { t: now, back: f.back };
      f.onMove(`footstep ${lad.gx} ${lad.gy}`);
      return;
    }
    footSync(f, now);
    footPos(f, ax, ay, fv.yaw, now);
    return;
  }
  f.boarding = false;
  // ⚠ OUT ON A SHIP'S DECK, THE TILE YOU'RE ON IS HERS. She takes you over a tile's edge every couple of seconds, and a step
  // sent for each was a step off her side into the water. The server moves you with her and says so (`vessel.moved`).
  if (s.onDeck) { f.tile = s.onDeck; footPos(f, ax, ay, fv.yaw, now); return; }
  // two tiles off the door you came out of, it's an ordinary door again (the band test below only runs in front of it)
  if (f.outOf) { const [ox, oy] = f.outOf.split(',').map(Number); if (Math.abs(cx - ox) + Math.abs(cy - oy) > 1) f.outOf = null; }
  for (const d of f.doors) {
    const E = EDGE_VEC[d.edge];
    if (!E || Math.abs(T.gx - d.gx) > 1 || Math.abs(T.gy - d.gy) > 1) continue;
    const g = doorway(s, d);
    if (!g || !frontOf(d, T, g)) continue;
    // `along` from the doorway's own middle (footBlock's sum), which a model can put off the tile's
    const off = (ax - d.gx) * E[0] + (ay - d.gy) * E[1] - g.plane, along = (ax - d.gx) * E[1] - (ay - d.gy) * E[0] - (g.cx || 0);
    const seam = owSeamless(s, d), mark = g.bay ? BAY_ENTER_AT : seam ? DOOR_SEAM_AT : DOOR_ENTER_AT;
    // ⚠ NOT THE DOOR YOU JUST CAME OUT OF. Walking out of a one-world room (insideBlock) leaves you stood in that door's
    // band, a few hundredths of a tile from its glass, and this sent you straight back in: you couldn't leave by the
    // door you came in by. It takes you again only once you've stepped clear of the band.
    if (f.outOf === d.gx + ',' + d.gy) {
      // ⚠ OR ONCE YOU TURN ROUND AND COME BACK. Until you were clear of the band the open door led nowhere: out and
      // straight back in walked you through it into the building's empty shell, a grey void (2026-12-24). `outFar` is the
      // furthest out you've been since you left; a third of a metre back from that, at the mark, and it takes you in.
      if (f.outFor !== f.outOf) { f.outFor = f.outOf; f.outFar = off; }
      f.outFar = Math.max(f.outFar, off);
      const turned = off <= mark && off < f.outFar - OUT_BACK;
      if (turned || off > mark + 0.08 || off < -0.3 || Math.abs(along) > g.half + 0.05) { f.outOf = null; f.outFor = null; }
      if (!turned) continue;
    }
    if (off > mark || off < -0.3 || Math.abs(along) > g.half) continue;
    if ((g.leaves || !d.slide) && (d.open || 0) < passOpen(d)) continue;   // shut: it holds you, as footBlock does
    // it stands open already and its room isn't built yet: held at the glass, not back at the cover's mark
    if (!seam && roomOwed(s, d)) { const k = DOOR_SEAM_AT - off; if (k > 0) s.freeCam.rebase(E[0] * k, E[1] * k); footSync(f, now); footPos(f, ax, ay, fv.yaw, now); return; }
    // a slow frame can carry the eye well past the mark in one step; the cover's frame is taken from the mark itself,
    // and nobody sees the eye go back, since the cover is over it from here on
    if (off < mark) s.freeCam.rebase(E[0] * (mark - off), E[1] * (mark - off));
    f.back = inside(T.gx, T.gy);
    f.pending = { t: now, back: f.back };
    // a room GLASS will take, its mesh built: no cover, no fade; you walk on in and are stood inside its door when the
    // server answers (freelookTakeRoom). Anything else still goes to the Stage behind the cover.
    if (!seam) enterCover(s, d);
    f.walkIn = seam ? { t: performance.now(), gx: d.gx, gy: d.gy, edge: d.edge, at: [ax, ay], ...(g.bay ? { wide: true, bay: true } : {}) } : null;   // freelookTakeRoom walks you the rest of the way in
    f.onMove(`footstep ${d.gx} ${d.gy}`);
    return;
  }
  if (cx !== T.gx || cy !== T.gy) {
    // ⚠ THE VIEW IS THE AUTHORITY ON FOOT. It reports the tile it walked into (`footstep`, plugins/freelook) and walks
    // on without waiting: the server follows. It used to send `move <dir>` and wait for the answer, and the pacing
    // queue held a quick step silently for longer than the wait, so you were pulled back with "You can't go that way"
    // and then moved anyway a moment later. Only a real refusal (a gate) puts you back now (freelookStep `refused`).
    // (onMove sends any command line silently, so it carries this one too.)
    // ⚠ NOT BACK IN BY THE DOOR YOU JUST CAME OUT OF. A doorway set back in its tile (the clone facility's) leaves you
    // stood on the building's tile as you come out, and the first step was read as walking onto it: in again (David,
    // 2026-12-12). The door loop above clears outOf once you're clear of its band.
    const d0 = doorAt(s, cx, cy), d = d0 && f.outOf === d0.gx + ',' + d0.gy ? null : d0;
    if (d0 && !d) { footSync(f, now); return; }
    // ⚠ THE FORECOURT ISN'T THE DOOR. Mulcahy's glass is 3 m inside its tile. Stepping onto that tile took you in from the
    // pavement, and coming out, the moment `outOf` cleared on the forecourt, it took you straight back in (2026-12-16).
    // The doorway's own mark above takes you in; on the way to it you're on foot outside.
    const gf = d && doorway(s, d);
    if (gf && !gf.bay && (ax - d.gx) * EDGE_VEC[d.edge][0] + (ay - d.gy) * EDGE_VEC[d.edge][1] - gf.plane > DOOR_SEAM_AT) { footSync(f, now); footPos(f, ax, ay, fv.yaw, now); return; }
    if (d) {
      // a building: the room has to come, so this one waits for it, behind the cover (enterCover)
      f.back = inside(T.gx, T.gy);
      f.pending = { t: now, back: f.back };
      // ⚠ A ROOM GLASS TAKES IS WALKED INTO HERE TOO. A doorway set back in its tile (Screw It's glass is 0.05 inside)
      // meets the tile edge before DOOR_SEAM_AT, so the crossing comes this way: no cover, and the glide in (owGlideIn)
      const seam = owSeamless(s, d);
      if (!seam && roomOwed(s, d)) { const at = (v, t) => t + Math.max(-0.499, Math.min(0.499, v - t)); f.pending = null; back(at(ax, T.gx), at(ay, T.gy)); return; }
      if (!seam) enterCover(s, d);
      f.walkIn = seam ? { t: performance.now(), gx: d.gx, gy: d.gy, edge: d.edge, at: [ax, ay], ...(gf?.bay ? { wide: true, bay: true } : {}) } : null;
      f.onMove(`footstep ${d.gx} ${d.gy}`);
      return;
    }
    const want = footTile(s, ax, ay, cx, cy, T);
    if (want) { f.back = inside(T.gx, T.gy); f.tile = want; }
  }
  footSync(f, now);
  footPos(f, ax, ay, fv.yaw, now);
}
// ENEMIES ARE BODIES. On foot you used to walk straight through one (plugins/streetfoes sends where each stands, b.px/b.py
// in absolute tiles). Inside the two bodies' width the eye is put back to the edge of it, along the line between you, so
// you slide round it. A fallen one is stepped over. View only: the server's reach (streetfoes swingCheck) decides blows.
const BODY_M = 0.75;   // your half-width and its, together
function footBodies(s) {
  const fv = s.freeCam.view();
  if (!fv || !s.foes?.length) return;
  const min = BODY_M / TILE_M;
  let ax = s.gx + fv.x, ay = s.gy + fv.y;
  for (const f of s.foes) {
    const b = f?.b;
    if (!b || b.st === 'dead' || !Number.isFinite(b.px) || !Number.isFinite(b.py)) continue;
    const dx = ax - b.px, dy = ay - b.py, d = Math.hypot(dx, dy);
    if (d >= min) continue;
    const ux = d > 1e-6 ? dx / d : 1, uy = d > 1e-6 ? dy / d : 0;
    s.freeCam.rebase(ux * (min - d), uy * (min - d));
    ax += ux * (min - d); ay += uy * (min - d);
  }
}
// WHERE YOU ARE BETWEEN TILES, for the aerial minimap (yours and your party's; plugins/aerialmap). `footstep` only says
// which tile, and in an alley that's the street tile you left. This says where the eye is, at most once a second and
// only once it has moved a tenth of a tile or turned, as a plain message, not a command: a command would spend the
// rate limit footstep needs. The server keeps it in RAM and never answers it.
// ⚠ AND NOW AND THEN WHILE YOU STAND STILL. The server takes a place it hasn't heard for 5 s as somebody who's left the
// view and puts them back in the middle of their tile, so anybody who stopped to talk slid off into the road.
// `z` is how high what you've jumped up onto is, metres, so nobody sees you stood inside it.
const FOOT_POS_MS = 1000, FOOT_POS_REST_MS = 3000;
function footPos(f, x, y, yaw, now) {
  const q = f.posSent, z = f.air ? q?.z || 0 : +((f.perch || 0) / METRE).toFixed(2);
  if (q && now - q.t < FOOT_POS_MS) return;
  if (q && now - q.t < FOOT_POS_REST_MS && z === q.z && Math.abs(x - q.x) + Math.abs(y - q.y) < 0.1 && Math.abs(((yaw - q.yaw + 540) % 360) - 180) < 20) return;
  f.posSent = { x, y, yaw, z, t: now };
  owRaw({ type: 'foot_pos', x: +x.toFixed(2), y: +y.toFixed(2), hdg: Math.round(((yaw % 360) + 360) % 360), ...(z ? { z } : {}) });
}
// ⚠ THE SERVER'S TILE FOLLOWS THE VIEW'S UNTIL THEY AGREE. One footstep per tile wasn't enough: a step the command rate
// limit dropped, or one refused as "still working on your last command", got no answer, and the view went on believing
// a tile the server never put you on, so the text map and the eye drifted apart until the next step was refused and
// yanked you back. So the tile is sent again until the server's answer (freelookStep, every footstep is answered) says
// it's the one you're on, at most once every FOOT_GAP_MS and again after FOOT_RESEND_MS with no answer. The resend is
// short because a drift lasts that long: 2 s left the text a tile or two behind; 700 ms is about 1.4 lines a second,
// well inside the command bucket's 5 a second.
const FOOT_GAP_MS = 250, FOOT_RESEND_MS = 700;
function footSync(f, now) {
  const W = f.tile, S = f.server;
  if (S && S.gx === W.gx && S.gy === W.gy) { f.sent = null; return; }
  const q = f.sent;
  if (q && now - q.t < (q.gx === W.gx && q.gy === W.gy ? FOOT_RESEND_MS : FOOT_GAP_MS)) return;
  f.sent = { gx: W.gx, gy: W.gy, t: now };
  f.onMove(`footstep ${W.gx} ${W.gy}`);
}
// ⚠ AN ALLEY IS INSIDE A BUILDING'S TILE. The gap between two buildings, or down the side of one, is the margin its model
// leaves in its own tile, and nobody stands on a building: the step onto it used to walk you in through the wall, or be
// refused at a shut shop or a locked door and pull you back onto the street. So a building's tile is the building's
// grounds, and the tile the server has you on is the open one nearest the eye (never water, which would be a swim) until
// you come out the other end, which may be a few tiles off (plugins/freelook FOOT_REACH). null: no tile near, stay
// where you are.
// ⚠ ONLY A STAGE'S DOOR GOES IN. A building with no ROOM interior is walked round and used as it stands (a petrol
// station's pumps and forecourt are its exterior); walking at its front used to step you into its room, and the
// server then shut the street view for the room text. The way in is a door in `f.doors` (watchFoot), nothing else.
const openCell = (c) => !!c && c.kind !== 'air' && !c.lf && !c.bt && c.mark !== 'bay';
function footTile(s, ax, ay, cx, cy, T) {
  const c = cellOf(s, cx, cy);
  if (openCell(c)) return { gx: cx, gy: cy };
  let best = null, bd = Infinity;
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const wx = cx + ox, wy = cy + oy, n = cellOf(s, wx, wy);
    if ((!ox && !oy) || !openCell(n) || n.biome === 'water') continue;
    const dd = Math.hypot(wx - ax, wy - ay);
    if (dd < bd) { bd = dd; best = { gx: wx, gy: wy }; }
  }
  // the tile you're on stays until another is clearly nearer, so an eye halfway between two doesn't send a step a frame
  if (best && Math.max(Math.abs(T.gx - cx), Math.abs(T.gy - cy)) <= 1 && Math.hypot(T.gx - ax, T.gy - ay) < bd + FOOT_KEEP) return null;
  return best;
}
const FOOT_KEEP = 0.3;

// ── ON FOOT: THE ROOM'S CONTROLS ─────────────────────────────────────────────
//
// The numbers are room-walk.js's and room-stage.js's, so walking out of a street door changes the picture and
// nothing about how you move: Q and E turn at TURN_RATE, a drag turns the head by TURN a pixel, C or Ctrl
// crouches to the same eye and the same half pace, and the wheel is the room's 6% a notch.
// Talk waits while that person is still speaking (npc-bubbles.js speakingNow); the module comes in with the first line
let bubbleMod = null;
import('./npc-bubbles.js').then((m) => { bubbleMod = m; }).catch(() => {});
const bubbleSpeaking = (name) => !!(name && bubbleMod?.speakingNow(name));
const FOOT_TURN = 2 * 180 / Math.PI;   // degrees a second on Q and E (room-walk.js TURN_RATE)
const FOOT_DRAG = 0.0045;              // radians a pixel of drag (room-stage.js TURN)
const FOOT_CROUCH = 3.3 / 5.4;         // a crouched eye over a standing one (room-walk.js CROUCH / STAND)
const FOOT_KEYS = new Set(['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown']);
// Stood up, no crouching: while a room's opening shot holds the camera (s.cine, the In Between's arrival) and while
// you're at the podium setting your body (s.owMorph). Any other time C crouches.
const footStood = (s) => !!(s.cine || s.owMorph);
// the left button under mouse look: F, pressed and let go, through the same keys (footKey)
function footUse(s, ev = null) {
  const e = { key: 'f', code: 'KeyF', ctrlKey: false, metaKey: false, altKey: false, shiftKey: !!ev?.shiftKey, repeat: false, preventDefault() {}, stopPropagation() {} };
  // (the kept X-90 fires for as long as the button's held: let go on its pointerup, not at once)
  const H = s.owHeld;
  if (H?.sign && H.phase === 'keep') { owHeldKey(s, true); globalThis.addEventListener('pointerup', () => owHeldKey(s, false), { once: true }); return; }
  // ⚠ WITH THE MOUSE LOCKED THERE'S NO CURSOR, so a door's hologram (room-lock.js: its keypad's keys, Unlock, Hack)
  // could never be clicked. A click presses the button under the crosshair, the middle of the glass.
  const el = document.pointerLockElement;
  if (el && ev?.button === 0) {
    const rc = el.getBoundingClientRect();
    const mx = rc.left + rc.width / 2, my = rc.top + rc.height / 2;
    if (fightFeelPick(mx, my)) return;   // an enemy under the crosshair in a fight: it's your target now (fight-feel.js)
    const at = document.elementFromPoint(mx, my);
    const b = at?.closest?.('.rl-holo button');
    if (b && !b.disabled) { b.click(); return; }
    if (s.owEnv?.ui.press(at, mx, my)) return;   // a flat's control panel
    if (owTvPress(s, { clientX: mx, clientY: my }, el)) return;   // the set's own buttons (mute, full screen)
    if (s.inside?.sat?.helm && s.owHelm) { s.owHelm.ui.press(0.5, 0.5, rc.width, rc.height); return; }   // the control in the middle of the picture
  }
  // A click is not F: it never uses what you're facing. Only F does that.
  void e;
}
function footKey(s, e, k, down) {
  const f = s.foot, cam = s.freeCam;
  // Shift off the event, as the room reads it: held before the door, it's still held after it
  cam.onKey('shift', !!e.shiftKey && !(k === 'shift' && !down));
  f.shift = !!e.shiftKey && !(k === 'shift' && !down);   // (your body runs while it's held: selfClip)
  if (k === 'shift') return true;
  if (atEyepiece(s) && scopeKey(s, e, k, down)) return true;
  // ⚠ A TOGGLE, NOT A HOLD, for the room's reason: Ctrl+W shuts the browser tab and no page can stop it
  if (k === 'control' || (k === 'c' && !e.ctrlKey && !e.metaKey)) {
    if (down && !e.repeat && !footStood(s)) { f.crouched = !f.crouched; footPaceSync(s); }
    return true;
  }
  // Space jumps (footStand takes it up on the next frame). Taken on the way up too, or the browser presses whatever
  // button has the focus with it
  if (k === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) { if (down && !e.repeat) f.jumpAsk = performance.now(); return true; }
  // the set's dial while it's on, as on the Stage: [ and ] step down and up it
  if (s.inside && s.owTv?.on && (k === '[' || k === ']') && !e.ctrlKey && !e.metaKey && !e.altKey) { if (down && !e.repeat) s.owTv.step(k === ']' ? 1 : -1); return true; }
  // inside a building in GLASS, L is the room's light switch, as on the Stage (client/shared/room-lights.js)
  // and - and = its dimmer, a tenth at a time; turning it up from off switches it on
  if (s.inside && (k === '-' || k === '_' || k === '=' || k === '+') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (down) { const z = s.inside.zone, sw = switchOf(z), up = k === '=' || k === '+'; saveSwitch(z, sw.on || up, Math.max(0.1, Math.min(1, sw.level + (up ? 0.1 : -0.1)))); owRelight(s); }
    return true;
  }
  if (s.inside && k === 'l' && !e.ctrlKey && !e.metaKey && !e.altKey) { if (down && !e.repeat) { const z = s.inside.zone, sw = switchOf(z); saveSwitch(z, !sw.on, sw.level); owRelight(s); } return true; }
  // inside a building in GLASS, F and 2 to 9 are the card's lines while it's up (oneworld-card.js); on the street, the
  // card of somebody you've walked up to (streetCardTick)
  // sat in a hand at the card table, C is your cards: tap to turn them up, hold to look (room-poker-hud.js)
  // and V the table from above, Escape back down (room-poker-hud.js keyDown: only sat in a hand, so V on the street is
  // still the camera behind you)
  // (k is lowercased, onKey, so Escape arrives as 'escape')
  if (s.owPoker && (k === 'c' || k === 'v' || k === 'escape')) { if (down ? s.owPoker.hud.keyDown(e) : s.owPoker.hud.keyUp(e)) return true; }
  // the X-90 offered or kept in your hand after the holosign's offer (owHeld.keep): F takes it off the podium's arm, then
  // uses it (owHeldKey); ahead of the card, since you're stood at the sign whose card would take F for its own Use
  // (only in its own room: elsewhere F falls through to the card, or the Broadcast's gear pod never got it)
  if (k === 'f' && s.owHeld?.keep && s.owHeld.use && s.owHeld.room === s.inside?.room?.key && !e.ctrlKey && !e.metaKey && !e.altKey) { if (!e.repeat) owHeldKey(s, down); return true; }
  // ⚠ SAT ANYWHERE, 1 GETS YOU UP (the card's last line, oneworld-card.js), card or no card, so F stays for what you
  // face from the seat: the set across the room, the felt in front of you. At a telescope O steps back (owScope).
  if (k === '1' && s.inside?.sat && !s.inside.sat.scope && !e.ctrlKey && !e.metaKey && !e.altKey) { if (down && !e.repeat) owStand(s); return true; }
  // at the board in a game of yours, F is nothing (it was Get up before 1 was): the board is played with the mouse
  if (k === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && owChessSat(s) && s.owChessHud) return true;
  // F on a vending machine presses the button (or the plug) under the crosshair, the middle of the picture, as a
  // click there would. Aimed at nothing on it, F does nothing: the card's first line is the first flavour, so falling
  // through bought that one whatever you aimed at. Its lines are still 2 to 9.
  if (k === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && s.owVend && s.inside && !s.inside.sat) {
    const vh = owVendAim(s);
    if (vh) { if (down && !e.repeat) { if (vh.act.verb === 'vendpress') s.owVend.ui.press(vh.piece.id, vh.act.item); s.foot.onMove(vh.act.cmd); } return true; }
    if (s.owCard?.up() && isVendor(s.owCard.target()?.piece)) return true;
  }
  if (s.owCard?.up() && (k === 'f' || /^[2-9]$/.test(k)) && !e.ctrlKey && !e.metaKey && !e.altKey) { if (down && !e.repeat) { if (k === 'f') s.owPrompt?.used(s.owCard.target()?.act); s.owCard.key(k); } return true; }
  if (k === 'f' && !e.ctrlKey && !e.metaKey && swimNear(s)) { if (down && !e.repeat) { s.owPrompt?.used(SWIM_ACT); s.foot?.onMove?.('swim'); } return true; }
  // X scavenges the ground you stand on (its own key: F is everything else's), and X again stops.
  if (k === 'x' && !e.ctrlKey && !e.metaKey && !e.altKey && (SELF_SCAVENGE.on || scavNear(s))) { if (down && !e.repeat) { import('../net.js').then((n) => n.sendCmdSilent(SELF_SCAVENGE.on ? 'stop' : 'scavenge')).catch(() => {}); } return true; }
  if (k === 'f' && !e.ctrlKey && !e.metaKey) { if (down && !e.repeat && !footCallLift(s)) { if (!footDoorNear(s) && drainNear(s)) { if (footDrain(s)) s.owPrompt?.used(DRAIN_ACT); } else { if (footDoorNear(s)) s.owPrompt?.used(DOOR_ACT); else if (owStreetDoorNear(s)) s.owPrompt?.used(DOOR_OUT_ACT); footDoor(s); } } return true; }
  // H is every vehicle's: in or on it here, off or out of it from its seat (seat-exit.js)
  if (k === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) { if (down ? !e.repeat : true) footRide(s, down); return true; }
  // G opens the can on the building you're facing (plugins/graffiti `spraycan <dir>`; the server says what's there and
  // whether you've a can), and the dialog's SPRAY IT then runs the spray session over the street (spray-aim.js)
  if (k === 'g' && !e.ctrlKey && !e.metaKey && !e.altKey) { if (down && !e.repeat) footCan(s); return true; }
  // V: the camera behind you and you drawn walking (extViewNow), or back to your eyes; on the street and in a void room
  if (k === 'v' && !e.ctrlKey && !e.metaKey && !e.altKey) { if (down && !e.repeat) footExtView(s); return true; }
  if ((k === 'q' || k === 'e') && !e.ctrlKey && !e.metaKey) { if (down) f.spin.add(k); else f.spin.delete(k); return true; }
  // sat inside (owSit): a step gets you up first, as it does on the Stage
  if ((s.inside?.sat?.scope || s.inside?.sat?.helm) && FOOT_KEYS.has(k)) return true;   // at a telescope (owScope): bolted down, O steps back
  if (s.inside?.sat && down && !e.repeat && FOOT_KEYS.has(k)) owStand(s);
  if (FOOT_KEYS.has(k)) return cam.onKey(k, down);
  return false;
}
// H: up a docked ship's gangway, on to a bike, into a car, a truck, a racer or a boat, or into your own on a depot's floor.
// With none of those, `bail quiet` is for somebody already in one that has no seat of its own on screen (riding in a
// truck's other seat, or in an aircraft's cabin); the server says nothing back when you're in nothing. Held, it says so,
// since out of a cabin in the air a tap isn't enough (plugins/flight hazards.js cmdEject).
const RIDE_HOLD_MS = 700;
function footRide(s, down) {
  clearTimeout(s.rideHeld);
  if (!down) return;
  const bail = (held) => import('../net.js').then((n) => n.sendCmdSilent(held ? 'bail held' : 'bail quiet')).catch(() => {});
  if (s.inside) { if (s.owHoist?.ui.ride?.()) return; }
  else if (ladderNear(s)) { if (footBoard(s)) s.owPrompt?.used(LADDER_ACT); return; }
  else { const c = craftNear(s); if (c) { if (footMount(s)) s.owPrompt?.used(craftAct(c)); return; } }
  if (s.rideShot || s.foot?.pending) return;
  bail(false);
  s.rideHeld = setTimeout(() => { if (st === s && s.alive) bail(true); }, RIDE_HOLD_MS);
}
// F by a footbridge's call button presses it: the deck's fetches the cars up, the foot's sends them down.
function footCallLift(s) {
  const fv = s.freeCam.view();
  if (!fv || s.inside || !s.map || !windshieldLoaded()) return false;
  return streetKitLiftPress(s.map, s.gx, s.gy, s.gx + fv.x, s.gy + fv.y, s.foot.lift || 0, performance.now());
}
// The compass point you're facing, off the camera's yaw (0 north, growing clockwise: freecam.js), and the can opened
// on that wall.
const FACING = ['north', 'east', 'south', 'west'];
function footCan(s) {
  const v = s.freeCam.view();
  const dir = v ? FACING[Math.round((((v.yaw % 360) + 360) % 360) / 90) % 4] : '';
  s.foot.onMove(`spraycan ${dir}`.trim());
}
// THE PACK ON THE STREET: the Room Stage's own panel (room-pack.js), fetched the first time it's opened, on the same
// `roompack` verb. Eating, drinking and the rest are the typed verb (take answers false), and the can opens on the wall
// you face, as G does.
// ⚠ YOU, IN 3D, AS IN A ROOM. While it's open the camera leaves your eyes and stands back round you (packViewNow), and
// GLASS draws your own body where you stood (windshield.js drawSelfFigure, `v.self`), dressed from the Pack's rows as
// the Room Stage dresses you (player-figure.js playerFigure, paper-doll.js figureWorn), so the street's close-up level
// draws the same figure the room does. A drag across the clear box, Q and E turn the camera round you; the wheel brings
// it in. Your body stays where you are, facing where you looked, and the camera goes back to your eyes when it shuts.
const PACK_FOV = 38, PACK_PITCH = -0.28;
let packMods = null;
const PACK_REASK = 1500;   // ms before the roompack ask goes again unanswered (needPackLook)
function footPack(s, tab, opts = null) {
  // `opts` ({ wardrobe }) opens it on a wardrobe's outfits (oneworld-card.js Change clothes) rather than toggling it
  if (s.pack) { if (opts) s.pack.open(tab, opts); else s.pack.toggle(tab); return; }
  if (s.packing) return;
  s.packing = true;
  Promise.all([import('./room-pack.js'), import('./gl/room-people.js'), import('../../../shared/player-figure.js'), import('../../../shared/paper-doll.js')]).then(([rp, people, pf, pd]) => {
    s.packing = false;
    packMods = { streetLook: people.streetLook, playerFigure: pf.playerFigure, figureWorn: pd.figureWorn };
    if (st !== s || !s.alive || !s.foot) return;
    s.pack = rp.createPack({
      host: s.root, silent: (line) => s.foot.onMove(line), cmd: (line) => import('../net.js').then((m) => m.sendCmd(line)),
      spray: () => footCan(s), take: () => false,
      onToggle: (open) => { s.dock?.setPack(open); packCursor(open); if (open) { s.freeCam.releaseAll(); s.foot.spin.clear(); } packView(s, open); },
      turn: (dYaw, dPitch, zoom) => packTurn(s, dYaw, dPitch, zoom),
    });
    s.pack.open(tab, opts || undefined);
  }).catch(() => { s.packing = false; });
}
// Where your feet are, off your eye. Outside, never under the street; in a room, wherever its floor is, since a
// basement's is a storey down (and there you were drawn standing on the ceiling).
function feetZ(s, v) {
  const z = v.z - FPS_EYE * (s.foot?.eyeK ?? 1) + (s.foot?.dip || 0);   // (the dip off a landing is your knees', not your feet's)
  return s.inside ? z : Math.max(0, z);
}
function packView(s, open) {
  const v = open ? s.freeCam.view() : null;
  if (!v) { s.packCam = null; return; }
  const ground = feetZ(s, v);
  s.packCam = { x: v.x, y: v.y, ground, face: v.yaw, yaw: v.yaw + 180, pitch: PACK_PITCH, zoom: 1, goal: { yaw: v.yaw + 180, pitch: PACK_PITCH, zoom: 1 }, t: 0 };
}
// the Pack's turn is the room's: radians, yaw growing to the left; the street's camera is degrees, growing clockwise
function packTurn(s, dYaw = 0, dPitch = 0, zoom = 1) {
  const g = s.packCam?.goal;
  if (!g) return;
  g.yaw -= dYaw * 180 / Math.PI;
  g.pitch = Math.max(-1.2, Math.min(0.12, g.pitch - dPitch));
  g.zoom = Math.max(0.4, Math.min(1.6, g.zoom * zoom));
}
// The camera round you, as room-stage.js packCamNow frames you: far enough back that you fill the clear box, turned off
// you by as much as the box is off the middle of the picture. GLASS's lens is a multiplier on its own focal lengths
// (windshield.js viewFocal, viewLatFocal), so PACK_FOV is worked into one here.
function packViewNow(s, now) {
  const pc = s.packCam, r = s.pack?.dollRect(), host = s.root.querySelector('.ws-wrap') || s.root, cr = host.getBoundingClientRect();
  if (!pc || !r || !r.height || !cr.height || !cr.width) return null;
  const dt = pc.t ? Math.min(0.1, (now - pc.t) / 1000) : 0.016, k = 1 - Math.exp(-dt * 14);
  pc.t = now;
  pc.yaw += (pc.goal.yaw - pc.yaw) * k; pc.pitch += (pc.goal.pitch - pc.pitch) * k; pc.zoom += (pc.goal.zoom - pc.zoom) * k;
  const W = cr.width, H = cr.height, half = PACK_FOV * Math.PI / 360;
  const lens = (H / 2) / (Math.tan(half) * viewFocal(W, H));
  const tanH = (W / 2) / (viewLatFocal(W, null) * lens);
  // (framed on your own height, `tall` over the base figure's: at one size for everybody a 2.05 m body's head was out of the box)
  const tall = s.packLook?.k || 1;
  const d0 = m2tf(2.05 * tall) / (2 * (r.height / H) * Math.tan(half)) * pc.zoom;
  const cx = pc.x, cy = pc.y, cz = pc.ground + m2tf(0.95 * tall), Y = pc.yaw * Math.PI / 180, cp = Math.cos(pc.pitch);
  // ⚠ NEVER OUT OF THE ROOM. The ray from you back to the camera (reachFrom, as extViewNow's): a wall on it brings the
  // camera in front of it at once, a tighter shot of you, and it eases back out when the way is clear again
  const ux = -Math.sin(Y) * cp, uy = Math.cos(Y) * cp, uz = -Math.sin(pc.pitch);
  const hit = s.inside?.room ? roomReach(s, s.inside.room, cx, cy, cz, ux, uy, uz, d0) : reachFrom(s, cx, cy, cz, ux, uy, uz, d0);
  const want = Number.isFinite(hit) ? Math.max(m2tf(0.6), hit - m2tf(0.25)) : d0;
  pc.d = pc.d == null || want < pc.d ? want : pc.d + (want - pc.d) * (1 - Math.exp(-dt * 3));
  const d = pc.d;
  const nx = ((r.left + r.width / 2) - (cr.left + W / 2)) / (W / 2), ny = ((cr.top + H / 2) - (r.top + r.height / 2)) / (H / 2);
  return {
    x: cx - Math.sin(Y) * cp * d, y: cy + Math.cos(Y) * cp * d, z: Math.max(pc.ground + 0.01, cz - Math.sin(pc.pitch) * d),
    yaw: pc.yaw - Math.atan(nx * tanH) * 180 / Math.PI, pitch: pc.pitch - Math.atan(ny * Math.tan(half)), roll: 0, fov: lens,
  };
}
// How far the camera can back off from you inside a room before it's through a wall or the ceiling (packViewNow).
// The building's mass is solid all round you in there, so reachFrom can't be used; the room's own box is the limit.
function roomReach(s, r, x, y, z, ux, uy, uz, max) {
  const L = r.L;
  if (!r.M || !L?.w || !L?.d) return Infinity;
  const pad = 0.3 * (L.spec?.unit === 'ft' ? FT_PER_M_ROOM : 1), open = !!L.spec?.open;
  const top = !open && L.h > 0 ? roomPt(r.M, L.world(0, 0, L.h))[2] - m2tf(0.2) : Infinity;
  for (let d = REACH_SKIP; d <= max; d += REACH_STEP) {
    const p = roomUV(s, r, x + ux * d, y + uy * d);
    if (!p || Math.abs(p[0]) > L.w / 2 - pad || p[1] < pad || p[1] > L.d - pad || z + uz * d > top) return d - REACH_STEP;
  }
  return Infinity;
}
const FT_PER_M_ROOM = 1 / FT_M;
// You, for GLASS (v.self): where you stood, facing where you looked, in what the Pack says you have on (kept per outfit).
function packSelf(s) {
  const pc = s.packCam, m = s.packMsg, M = packMods;
  if (!pc || !m || !M) return null;
  const items = s.pack?.worn() || m.items || [], sex = m.sex === 'female' ? 'female' : 'male';
  const sig = items.filter((x) => x.worn && x.slot).map((x) => x.id).join(',') + '|' + JSON.stringify(m.look || null);
  if (s.packLook?.sig !== sig) {
    const base = M.playerFigure(m.look || {}) || {};
    const fig = { ...base, ...M.figureWorn(items, { sex, skin: base.skin || null }) };
    const o = M.streetLook(String(m.you || 'you'), sex === 'female', fig);
    // the close-up figure rolls off your own id, as the room's does, so the two draw one person
    s.packLook = { sig, o: { ...o, hd: { ...o.hd, id: m.you || o.hd.id } }, k: fig.height > 1 ? fig.height / 1.776 : 1, fig, sex };
  }
  const F = pc.face * Math.PI / 180;
  return { x: s.gx + pc.x, y: s.gy + pc.y, z: pc.ground, hd: Math.atan2(-Math.cos(F), Math.sin(F)), o: s.packLook.o, k: s.packLook.k };
}
// what plugins/roomstage pack.js answers, and a nudge when the inventory changed some other way (dispatch.js)
export function freelookPack(msg) { if (!st) return; st.packMsg = msg; st.pack?.data(msg); }
// what you have on changed: the open Pack refetches itself, and your own body (dressed from the roompack answer) asks
// for it again, so a piece equipped from the starter bag is on you at once
// (a Pack made once and shut again refetches nothing, so with it shut your body asks itself: else you kept your old
// clothes on till you opened the Pack)
export function freelookPackDirty() { if (!st) return; if (st.pack?.isOpen?.()) st.pack.dirty(); else if (st.packMsg) st.foot?.onMove('roompack'); }
// A wardrobe opened on foot (typed `open`, or its card) answers wardrobe_view: in GLASS that's the street's own Pack on
// what you can wear, with the wardrobe's saved outfits, not the 2D wardrobe panel. False when you aren't on foot here.
export function freelookWardrobe(msg) { if (!st?.foot || st.warm) return false; footPack(st, 'wear', { wardrobe: msg.containerId ?? null }); return true; }
// THE VIEW FROM BEHIND YOU (V), on the street only. The camera stands EXT_BACK behind your eyes and EXT_UP over your
// head, turning as you turn and tilting with your look, and GLASS draws your body where your eyes are (drawSelfFigure,
// `v.self`), walking as far as you've walked. Everything else (where you are, what you face, the door you'd go in
// by) is still your eyes: only the picture moves. Dressed as the Pack dresses you, from the `roompack` answer it asks
// for once (freelookPack keeps it even with the Pack shut). Going inside drops it: a room is too small for it.
const EXT_BACK = 3.4, EXT_UP = 0.55, EXT_AIM = 1.45, EXT_NEAR = 0.6, EXT_MID = 0.95, EXT_SHOULDER_TILT = 0.9, EXT_HEAD_CLEAR = 0.4;   // metres behind you, over your head, the height it looks at, and the closest a wall brings it
// (and in a void room, the In Between's: open white space with nothing to put the camera through)
// Any room walked in GLASS has its box (roomReach), so V works indoors too: the camera keeps under its ceiling.
const extInside = (s) => !!s.inside?.room?.L;
// How close the camera stands: the nearest it can be with all of you in the picture. The aim is EXT_AIM up, so the
// lens has to take in that much below it to your feet, plus a margin.
const EXT_FIT_BELOW = 1.45 + 0.2;
const EXT_FIGHT = 1.35;   // how much further back the view from behind stands while you're in a fight
function footExtView(s) {
  // sat at a chessboard, V is the table's own cameras: over it, then from the side, then back to your seat (owChessView)
  if (s.inside?.sat?.lens && !s.cine) {
    s.owChessCam = ((s.owChessCam || 0) + 1) % 3; s.owChessTurn = null;
    s.extView = s.owChessCam ? s.extView || { gd: 0, lx: null, ly: null, mv: 0, t: 0 } : null;
    if (s.extView) needPackLook(s);
    return;
  }
  if (s.extView) { s.extView = null; return; }
  // not while a room's opening shot holds the camera (s.cine, the In Between's arrival): the shot owns the eye, and
  // the view from behind was put above the room from it
  if (s.cine) return;
  if (s.inside && !extInside(s)) return;
  s.extView = { gd: 0, lx: null, ly: null, mv: 0, t: 0 };
  needPackLook(s);
}
// what dressing you needs: the Pack's answer (asked for once) and the three modules that turn it into a figure
function needPackLook(s) {
  // asked again every PACK_REASK ms till it's answered: an ask sent as the cold open lands could be lost or queue
  // behind the arrival's orders, and your wireframe waited for the attendant to load
  const t = performance.now();
  if (!s.packMsg && !(t - (s.packAsked || -1e9) < PACK_REASK)) { s.packAsked = t; s.foot.onMove('roompack'); }
  if (!packMods) loadPackMods();
}
// THE MODULES THAT DRESS YOU, fetched as this view loads rather than on the first frame your body's asked for: the In
// Between opens looking down at you, and a fetch started then lost the race on a slow load, so the build played with no
// body under you. window.__selfBodyPending() holds the void's arrival under its white till you can be drawn
// (gl/room-void.js): these modules, the close-up figure's (street-hd.js closeUpWarm) and the people's bake, which is
// pushed harder while it's waited on, since the white hides the frames it costs.
let packModsAsk = null, packModsFailed = false;
function loadPackMods() {
  if (packMods || packModsAsk) return packModsAsk;
  packModsAsk = Promise.all([import('./gl/room-people.js'), import('../../../shared/player-figure.js'), import('../../../shared/paper-doll.js')]).then(([people, pf, pd]) => {
    packMods = packMods || { streetLook: people.streetLook, playerFigure: pf.playerFigure, figureWorn: pd.figureWorn, strideOf: people.strideOf, walkClipOf: people.walkClipOf };
  }).catch(() => { packModsAsk = null; packModsFailed = true; });
  return packModsAsk;
}
function selfBodyPending() {
  if (!FP_BODY.on) return false;
  loadPackMods();
  const fig = closeUpWarm();
  let bake = !!actorBakeReady();
  if (!bake) { try { bake = !!actorBakeStep(8); } catch { bake = true; } }
  return !((packMods || packModsFailed) && fig && bake);
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') { window.__selfBodyPending = selfBodyPending; loadPackMods(); }
function extViewNow(s, now) {
  const E = s.extView, v = s.freeCam.view();
  if (!E || !v) return null;
  if (s.inside && !extInside(s)) { s.extView = null; return null; }
  const ground = feetZ(s, v);
  // how far you've walked drives the gait, as the crowd's does; a jump (a recentre) isn't walking
  const dt = E.t ? Math.min(0.1, (now - E.t) / 1000) : 0;
  E.t = now;
  if (E.lx != null) { const d = Math.hypot(v.x - E.lx, v.y - E.ly); if (d < 0.5) { E.gd += d; E.mv = dt > 0 ? E.mv + ((d / dt) - E.mv) * Math.min(1, dt * 10) : E.mv; selfGait(E, v.x - E.lx, v.y - E.ly, d, dt, v.yaw); } }
  E.lx = v.x; E.ly = v.y; E.ground = ground; E.yaw = v.yaw;
  E.focusM = 0;
  if (s.owPipe?.cam3 && s.owPipe.body) { return { ...v, ...s.owPipe.cam3 }; }   // climbing into the pipe (owPipeTick)
  // MMB-dragging up past level lowers the camera toward the ground and levels it out, looking square at the whole of
  // you, centred in the picture: sh blends it in, 0 to 1
  const sh = Math.max(0, Math.min(1, -(E.tilt || 0) / EXT_SHOULDER_TILT)), sm = sh * sh * (3 - 2 * sh);
  const orbitPitch = Math.max(-1.2, Math.min(0.35, (v.pitch || 0) - 0.22 - (E.tilt || 0)));
  const flatPitch = Math.max(-0.12, Math.min(0.12, (v.pitch || 0) * 0.3));
  // in a fight the camera eases back and up a little so whatever's on you is in the picture with you (EXT_FIGHT)
  E.fz = (E.fz ?? 1) + ((s.fight?.engaged ? EXT_FIGHT : 1) - (E.fz ?? 1)) * (1 - Math.exp(-dt * 2.5));
  // the vertical half-angle of the lens (GLASS's lens is a multiplier on viewFocal, as packViewNow works it)
  const host = s.root.querySelector('.ws-wrap') || s.root, cr = host.getBoundingClientRect();
  const tanV = cr.width && cr.height ? (cr.height / 2) / (viewFocal(cr.width, cr.height) * (v.fov || 1)) : Math.tan(0.5);
  const back = Math.min(EXT_BACK, EXT_FIT_BELOW / Math.max(0.2, tanV));
  const Y = (v.yaw + (E.orbit || 0)) * Math.PI / 180, pitch = orbitPitch + (flatPitch - orbitPitch) * sm - 0.08 * (E.fz - 1), d = m2tf(back) * (E.zoom || 1) * E.fz;
  // CENTRED ON YOU. Levelled out, or pulled in close on the wheel, the camera aims at the middle of your body
  // (EXT_MID) rather than over your head, and stops riding EXT_UP above the line, so you sit in the middle of the frame
  const ctr = Math.max(sm, Math.max(0, Math.min(1, (1 - (E.zoom || 1)) / 0.5)));
  // in a jump the camera comes up half as far as you do, so you're seen to leave the ground (eased: what's under you can
  // change by a wall's height in a frame)
  const J = s.foot?.air;
  E.hop = (E.hop || 0) + ((J ? Math.max(0, J.z - J.floor) * METRE * 0.5 : 0) - (E.hop || 0)) * (1 - Math.exp(-dt * 16));
  const cz = ground - E.hop + m2tf(EXT_AIM + (EXT_MID - EXT_AIM) * ctr), cp = Math.cos(pitch);
  // ⚠ NEVER INSIDE A WALL. A ray from your head back to where the camera wants to be (reachFrom, the same march the
  // reach uses against the models, the curtain and the ground); a hit brings the camera in front of it at once, and
  // it eases back out when the wall's gone, so walking past a corner doesn't make it jump in and out.
  const ux = -Math.sin(Y) * cp, uy = Math.cos(Y) * cp;
  let uz = -Math.sin(pitch) + m2tf(EXT_UP) * (1 - ctr) / d;
  // INDOORS, UNDER THE CEILING: a camera that would end up over it drops down to just under it at the same distance
  // back, rather than being pulled in along the line; only the walls then bring it closer
  const room = s.inside?.room;
  if (room?.M && room.L?.h > 0 && !room.L.spec?.open) {
    const top = roomPt(room.M, room.L.world(0, 0, room.L.h))[2] - m2tf(0.3);
    if (cz + uz * d > top) uz = (top - cz) / d;
  }
  const n = Math.hypot(ux, uy, uz);
  const hit = room ? roomReach(s, room, v.x, v.y, cz, ux / n, uy / n, uz / n, d * n) : reachFrom(s, v.x, v.y, cz, ux / n, uy / n, uz / n, d * n);
  const want = Number.isFinite(hit) ? Math.max(m2tf(EXT_NEAR), hit - m2tf(0.25)) / n : d;
  E.d = E.d == null || want < E.d ? want : E.d + (want - E.d) * (1 - Math.exp(-dt * 3));
  const r = E.d, cam = { ...v, x: v.x + ux * r, y: v.y + uy * r, z: Math.max(ground + m2tf(0.3), cz + uz * r), yaw: v.yaw + (E.orbit || 0), pitch, roll: 0 };
  E.focusM = r * n * TILE_M;   // the lens on you, so you're never soft in third person (the frame loop's setGlassFocus)
  return cam;
}
// you as the Pack dresses you, kept per outfit (s.packLook)
function selfLookNow(s) {
  const M = packMods;
  if (!M) return null;
  // a figure of light (a room's self_look 'outline', the In Between) is your own sex like any other body: a new
  // character has none set, which reads as male, so the first wireframe is the male one, and it follows the sex you
  // pick from then on (David, 2026-11-30: the male start was never meant to stick)
  // with no answer yet, a figure of light needs none: nothing's worn and no sex is set before you're printed, so it's
  // drawn from the defaults at once rather than waiting on the server; any other look still waits for the answer
  if (!s.packMsg && selfLookIn(s) !== 'outline') return null;
  const m = s.packMsg || {}, items = m.items || [], sex = m.sex === 'female' ? 'female' : 'male';
  const sig = items.filter((x) => x.worn && x.slot).map((x) => x.id).join(',') + '|' + JSON.stringify(m.look || null) + '|' + sex;
  if (s.packLook?.sig !== sig) {
    const base = M.playerFigure(m.look || {}) || {};
    const fig = { ...base, ...M.figureWorn(items, { sex, skin: base.skin || null }) };
    const o = M.streetLook(String(m.you || 'you'), sex === 'female', fig);
    s.packLook = { sig, o: { ...o, hd: { ...o.hd, id: m.you || o.hd.id } }, k: fig.height > 1 ? fig.height / 1.776 : 1, fig, sex };
  }
  return s.packLook;
}
function extSelf(s, now) {
  const E = s.extView;
  // (the podium draws you while it has you, wire to printed, head and all in third person: room-podium.js self)
  if (!E || E.ground == null || !selfLookNow(s) || s.owMorph?.ui?.on) return null;
  // 0.02 tiles a second (about 0.35 m/s), as fpSelf: a crouched walk is about 0.047, so 0.05 stood the creep still
  // and slid it across the floor
  const walking = E.mv > 0.02;
  // a room's own look for you (the In Between's wireframe, till you're printed), the whole of you, head and all; but
  // when the camera's been brought in close enough to be inside your head (a wall, or the back of the chair you're
  // sat in, pulls it to EXT_NEAR), your head is cut away above the neck as it is in first person (gl/figure-hd.js
  // uNoHead). `cutNear` asks for it: street-hd.js measures the camera against the head as it's posed that frame, since
  // a guess at where a seated head is either left you inside it or took the head off you from a metre away. One object
  // per look, since street-hd keys its builds on it.
  const L0 = s.packLook, line = selfLookIn(s) === 'outline';
  const cut = { noHead: FP_BODY.cut, cutNear: EXT_HEAD_CLEAR };
  const o = line ? (L0.extLine ??= { ...L0.o, hd: { ...L0.o.hd, outline: true, outlineForm: 1, ...cut } }) : (L0.ext ??= { ...L0.o, hd: { ...L0.o.hd, ...cut } });
  const sat = s.inside?.sat?.body;   // sat down (owSit): on the seat, as fpSelf
  if (sat) return { ...sat, o, k: s.packLook.k, clip: sat.clip || 'sit', gd: E.gd };
  const pb = s.owPipe?.body;   // climbing into the pipe (owPipeTick): the whole of you doing it
  if (pb) return { ...pb, o, k: s.packLook.k, gd: E.gd };
  // your legs face E.legs and walk the way you're going off it (selfGait); your shoulders face where you look
  const legs = selfLegs(E, walking, s.foot?.spin?.size > 0), F = legs * Math.PI / 180;
  // what your hands are doing plays here just as it does under your eyes (fpSelf): switching to V never cuts it off
  const fc = sprayClipNow(s, now) || heldClipNow(s, now) || selfFightClip(s, now, walking);
  // the hands' clip rides on the arms only (handsOver), so the legs walk, stand or step round as they would; a fight
  // clip is the whole body's
  const hands = sprayClipNow(s, now) || heldClipNow(s, now);
  if (hands) return { x: s.gx + E.lx, y: s.gy + E.ly, z: E.ground, hd: Math.atan2(-Math.cos(F), Math.sin(F)), o, k: s.packLook.k,
    clip: walking ? 'walk' : 'idle', gd: selfGd(E), wd: E.wd || 0, dir: walking ? E.dir || 0 : 0, twist: -wrapDeg(E.yaw - legs) * Math.PI / 180, ...selfClip(s, E, walking, s.packLook.k), ...(!walking && !s.foot?.air ? selfTurnStep(E) || {} : {}), arms: handsOver(hands), ...owTakeHolds(s, now), ...owAimOf(s) };
  if (fc) { const lg = fightLunge(s, now), sk = selfStrikeOf(s, fc), tn = selfTurn(s, fc.clip); return selfHitDir(s, now, { x: s.gx + E.lx + lg.x, y: s.gy + E.ly + lg.y, z: E.ground, hd: Math.atan2(-Math.cos(F), Math.sin(F)), o, k: s.packLook.k, ...fc, gd: selfGd(E), ...owTakeHolds(s, now), ...(sk ? { strike: sk } : {}), ...(tn ? { turn: tn } : {}) }); }
  return selfHitDir(s, now, { x: s.gx + E.lx, y: s.gy + E.ly, z: E.ground, hd: Math.atan2(-Math.cos(F), Math.sin(F)), o, k: s.packLook.k,
    clip: walking ? 'walk' : 'idle', gd: selfGd(E), wd: E.wd || 0, dir: walking ? E.dir || 0 : 0, twist: -wrapDeg(E.yaw - legs) * Math.PI / 180, ...selfClip(s, E, walking, s.packLook.k), ...(!walking && !s.foot?.air ? selfTurnStep(E) || {} : {}), ...owTakeHolds(s, now), ...owAimOf(s) });
}
// RUNNING AND CROUCHING. Shift held, your body runs (actor-gait.js Run); crouched (C), it creeps (Sneak) and stands
// crouched when you stop. These are the close-up figure's own clips (`hdClip`, gl/street-hd.js), since you're always
// drawn by it: the crowd's record keeps its walk or idle. A run's phase is how far you've come over its own stride, as
// the walk's is, at your height (`k`).
// Whether you're scavenging, as the server last said (dispatch.js routes scavenge_state to 'scavenge:state').
const SELF_SCAVENGE = { on: false, tool: null };
if (typeof window !== 'undefined') window.addEventListener('scavenge:state', (e) => { const d = e.detail || {}; SELF_SCAVENGE.on = !!d.active; SELF_SCAVENGE.tool = d.active ? d.tool || null : null; });
function selfClip(s, P, walking, k = 1) {
  const leap = selfLeap(s);
  if (leap) return leap;
  const f = s.foot, crouch = !!f?.crouched, run = !crouch && !!f?.shift && !s.inside;   // indoors Shift does nothing: one walking pace (ROOM_PACE)
  if (walking && (crouch || run)) {
    const c = crouch ? 'walkSneak' : 'walkRun';
    return { hdClip: c, hdPh: (((P.gw || 0) * TILE_M) / (actorStrideM(c, 0) * (k || 1))) % 1 };
  }
  if (!walking && !crouch && !SELF_SCAVENGE.on && MOCAP.on) return { hdClip: 'idleMocap', hdPh: (performance.now() / 1000 / CLIP_DUR_S.idleMocap) % 1 };   // stood still, the captured idle
  if (!walking && crouch) return { hdClip: 'crouch', hdPh: (performance.now() / 4000) % 1 };
  // scavenging (plugins/scavenging, scavenge_state): on one knee going through it by hand, or digging with a shovel
  if (!walking && SELF_SCAVENGE.on) { const c = SELF_SCAVENGE.tool ? 'dig' : 'scavenge'; return { hdClip: c, hdPh: (performance.now() / 1000 / (c === 'dig' ? 2.8 : 6)) % 1 }; }   // (actor3d.js CLIPS' durs)
  return {};
}
// A JUMP, AS YOUR BODY DOES IT (actor-jump.js): how far through the air you are, not how long you've been in it, then
// the knees taking the landing if you've stopped there. Landed and still going, the walk or the run has your legs at once.
function selfLeap(s) {
  const f = s.foot, J = f?.air, G = f?.landed;
  if (J) return { hdClip: J.clip, hdPh: leapPhase(jumpPart(J)) };
  if (!G || f.crouched || s.freeCam.pace() > 0.02) return null;
  const ph = leapPhase(1, (performance.now() - G.t) / 1000);
  return ph != null ? { hdClip: G.clip, hdPh: ph } : null;
}
// WHICH WAY YOUR LEGS GO. Walking backwards or sideways (S, A, D), your body still faces where you look and your legs
// walk the way you're going (actor-gait.js gaitDir): `dir` is that way off the way your legs face, radians, positive to
// your left, eased so a change of key swings round rather than snapping. In tiles the way you face is (sin Y, -cos Y)
// and your left is (-cos Y, -sin Y), Y your legs' yaw.
const SELF_DIR_RATE = 9;   // how quickly the legs come round to a new way (1/s)
function selfGait(P, dx, dy, d, dt, yaw) {
  if (!(d > 1e-5) || !(dt > 0)) return;
  const Y = (P.legs ?? yaw) * Math.PI / 180, ahead = dx * Math.sin(Y) - dy * Math.cos(Y), left = -dx * Math.cos(Y) - dy * Math.sin(Y);
  const want = Math.atan2(left, ahead), was = P.dir ?? want;
  let dd = want - was; dd -= Math.round(dd / (2 * Math.PI)) * 2 * Math.PI;
  P.dir = was + dd * (1 - Math.exp(-dt * SELF_DIR_RATE));
  P.gw = (P.gw || 0) + d / dirShare('walk', P.dir);
  P.wd = (P.wd || 0) + d;   // the plain distance, for the close-up figure, whose gait works its own steps out (gl/room-people.js strideOf)
}
// ⚠ THE PHASE IS KEPT IN WHOLE STEPS, NOT IN DISTANCE. A walk's phase is distance over stride, and a side-step's stride
// is about 40% of a step ahead, so with the whole distance you'd ever walked over it, easing `dir` round to sideways
// spun the legs through dozens of steps in the first third of a second. `gw` is the distance as if every bit of it was
// walked ahead (each bit over its own way's share), and selfGd hands back a distance that gives that same phase at the
// way you're going now, so a change of way changes the step and never jumps the phase.
function dirShare(clip, dir) { return dir ? actorStrideM(clip, dir) / actorStrideM(clip, 0) : 1; }
function selfGd(P, clip = 'walk') { return (P.gw || 0) * dirShare(clip, P.dir || 0); }
// Stood still, your legs stay where they are while you look round, the upper body turning with your eyes (`twist`), and
// once you've looked SELF_TWIST.most degrees off them your feet come round under you to SELF_TWIST.back. Walking, they
// come round to face where you look and walk whichever way you're going.
const SELF_TWIST = { most: 60, back: 12, rate: 5 };
// (`spin`: Q or E held, turning on the spot: the feet come round with you at once, stepping, not after 60 degrees)
function selfLegs(E, walking, spin = false) {
  const now = performance.now(), dt = E.legT ? Math.min(0.1, (now - E.legT) / 1000) : 0;
  E.legT = now;
  if (E.legs == null) E.legs = E.yaw;
  const off = wrapDeg(E.yaw - E.legs);
  if (walking || spin || Math.abs(off) > SELF_TWIST.most) E.legTurn = true;
  if (E.legTurn) {
    const was = E.legs;
    E.legs += off * (1 - Math.exp(-dt * (walking || spin ? SELF_TWIST.rate * 2 : SELF_TWIST.rate)));
    // stood still, the feet step round rather than slide: the arc they turn through, walked as small side-steps
    // (selfTurnStep). Your left is +dir, and a turn to the right (yaw up) steps that way.
    if (!walking) { const d = wrapDeg(E.legs - was); const arc = Math.abs(d) * Math.PI / 180 * m2tf(TURN_STEP_R); E.tgw = (E.tgw || 0) + arc; E.wd = (E.wd || 0) + arc; E.tside = d > 0 ? -1 : 1; E.tAt = now; }
    if (!walking && Math.abs(wrapDeg(E.yaw - E.legs)) < SELF_TWIST.back) E.legTurn = false;
  }
  return E.legs;
}
// TURNING ON THE SPOT (Q and E, or the feet coming round under you): the legs step as they turn. The arc the feet go
// through at TURN_STEP_R from your middle is walked as a short side-step on a diagonal (a side-step's stride is about
// 40% of a step ahead, so the steps are small); it lets go a beat after the turn stops, and the clip change eases.
const TURN_STEP_R = 0.32, TURN_DIR = Math.PI * 0.42;
function selfTurnStep(E) {
  if (!(performance.now() - (E.tAt || 0) < 140)) return null;
  const dir = (E.tside || 1) * TURN_DIR;
  return { clip: 'walk', dir, gd: (E.tgw || 0) * dirShare('walk', dir) };
}
const wrapDeg = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
// YOUR OWN BODY IN FIRST PERSON. On foot, with neither the Pack nor the view from behind you up, GLASS draws you under
// your own eyes from the neck down (figure-hd.js uNoHead), so looking down shows your legs and feet and your hands
// swing into view as you walk. Your feet stand FP_BODY.back behind your eyes, as a head sits forward of the spine, so
// the eye isn't inside your chest; the near plane comes in to FP_NEAR_M while it's drawn. The street's close-up figure
// draws it (gl/street-hd.js), in a room as on the pavement. A zone may ask for another look (client/shared/
// self-look.js: the In Between's outline of light), carried on the record as `skin` for drawSelfFigure.
// FP_BODY.on is the setting: off on the phone tier (a low setting), and `localStorage.fpBody = '0'` turns it off anywhere.
// ⚠ ARMS: the walk and idle clips hang them at your sides, so you see your hands looking down, not held up in front.
// back: metres your feet stand behind your eyes. At 0.1 the eye was over the collar and looked down into it; at 0.25
// it's in front of the chest, so looking down shows chest, belly, hands and boots. cut: the rest height (metres) the
// figure is cut at, low enough to take the collar of a jumpsuit with the neck.
export const FP_BODY = { on: fpBodyDefault(), back: 0.25, cut: 1.50 };   // (1.40 took the tops of the shoulders, so the arms hung off the neck and vanished as you looked at them)
const FP_NEAR_M = 0.05;   // metres (METRE is declared further down, so it's applied where it's read)
function fpBodyDefault() {
  try { if (localStorage.getItem('fpBody') === '0') return false; } catch { /* on */ }
  try { if (document.documentElement.dataset.density === 'compact') return false; } catch { /* on */ }
  return true;
}
// (a look's figure with no height, and the `k` a first-person record goes with: see fpSelf)
const eyeSizedFigs = new WeakMap();
function eyeSized(fg) {
  if (!fg || !(fg.height > 0)) return fg;
  let out = eyeSizedFigs.get(fg);
  if (!out) { const { height, ...rest } = fg; eyeSizedFigs.set(fg, (out = rest)); }
  return out;
}
const fpK = (look, o) => (o?.hd?.noHead ? 1 : look.k);
function fpSelf(s, now) {
  const P = s.fp || (s.fp = { gd: 0, lx: null, ly: null, mv: 0, t: 0, drawn: false });
  P.drawn = false;
  if (atEyepiece(s)) return null;   // your eye's at a telescope
  if (s.sceneNow) return null;   // a scene draws the whole of you where it has you (sceneSelf)
  const C = s.cineNow;   // a locked shot (owCineTick) draws you whatever the setting: the shot is of you
  // (holding the X-90 your body's drawn whatever the setting: owHeldSelfRec hangs it on that body's hand, and with
  // no body drawn it floated with no arm on it)
  if ((!FP_BODY.on && !C && !heldClipNow(s, now)) || !s.foot || !s.freeCam.standing || s.owMorph?.ui?.on) return null;
  // in a release vat the cycle draws you, bare and stood in it, or not at all while you're under the fluid (owVatTick)
  if (s.inside?.vatCam && !C) return null;
  const v = s.freeCam.view();
  if (!v) return null;
  needPackLook(s);
  const look = selfLookNow(s);
  if (!look) return null;
  const dt = P.t ? Math.min(0.1, (now - P.t) / 1000) : 0;
  P.t = now;
  if (P.lx != null) { const d = Math.hypot(v.x - P.lx, v.y - P.ly); if (d < 0.5) { P.gd += d; P.mv = dt > 0 ? P.mv + ((d / dt) - P.mv) * Math.min(1, dt * 10) : P.mv; P.legs = v.yaw; selfGait(P, v.x - P.lx, v.y - P.ly, d, dt, v.yaw); } }
  P.lx = v.x; P.ly = v.y;
  // crouched, the body is still the standing figure, so it drops and stands further back as the eye comes down:
  // its shoulders then sit below and behind the eye instead of round it, and the view ahead is clear
  const ck = Math.max(0, Math.min(1, (1 - (s.foot.eyeK ?? 1)) / (1 - FOOT_CROUCH)));
  const Y = v.yaw * Math.PI / 180, b = m2tf(FP_BODY.back + 0.3 * ck), ground = feetZ(s, v) - m2tf(0.45 * ck);
  P.drawn = true;
  // YOUR HEIGHT IN FIRST PERSON: the eye stands at one height for everybody (FPS_EYE), so the body drawn under it is the
  // eye's own size whatever height you are: its figure carries no height (eyeSized) and its record's `k` is 1 (fpK).
  // At your own height a short body's cut neck is seen from above and a tall one's hands aim over the view. Everybody
  // else, the Pack and the view from behind you draw you as tall as you are.
  look.fpO ??= { ...look.o, hd: { ...look.o.hd, figure: eyeSized(look.o.hd.figure), noHead: FP_BODY.cut } };   // one object per outfit: street-hd keys its builds on it
  // a room's own look for you (flags.room.self_look): 'outline' is a figure of light (gl/figure-hd.js uOutline), its own
  // object per outfit too
  const sl = selfLookIn(s);
  if (sl === 'outline') look.fpLine ??= { ...look.fpO, hd: { ...look.fpO.hd, outline: true } };
  // photo mode's free camera (F12) flies off and can turn round on you, so you keep your head while it's up
  if (s.photoCam && sl === 'outline') look.wholeLine ??= { ...look.o, hd: { ...look.o.hd, outline: true } };
  const fpo = s.photoCam ? (sl === 'outline' ? look.wholeLine : look.o) : sl === 'outline' ? look.fpLine : look.fpO;
  if (C) {
    // in a shot: its clip (phase from when the shot started it), how far the outline has formed, and in third person
    // the whole of you, head and all, drawn as the view from behind draws you
    const third = C.back > 0.4;
    if (sl === 'outline') look.wholeLine ??= { ...look.o, hd: { ...look.o.hd, outline: true } };
    const o = third ? (sl === 'outline' ? look.wholeLine : look.o) : fpo;
    if (o.hd.outline) o.hd.outlineForm = C.form;
    // the lattice's surge (lattice-surge.js): you to a lit wireframe from the feet up, then solid again
    const Hs = s.owHeld?.surge ? s.owHeld : null, sb = Hs && !third ? surgeBody((now - Hs.t0) / 1000) : null;
    if (sb) {
      look.fpSurge ??= { ...look.fpO, hd: { ...look.fpO.hd, outline: true } };
      Object.assign(look.fpSurge.hd, { outlineForm: 1, printAt: sb.printAt, printUp: sb.printUp });
    }
    const oS = sb ? look.fpSurge : o;
    // (facing where you faced when it started: the camera's own yaw is the shot's)
    const dur = C.clip ? CLIP_DUR_S[C.clip] || 4 : 0, F = s.cine.yaw0 * Math.PI / 180;
    return { x: s.gx + v.x - Math.sin(F) * b, y: s.gy + v.y + Math.cos(F) * b, z: ground, hd: Math.atan2(-Math.cos(F), Math.sin(F)), o: oS, k: fpK(look, oS),
      clip: C.clip || 'idle', ph: C.clip ? Math.min(0.999, C.clipAt / dur) : undefined, gd: P.gd, fp: !third, skin: selfLookFor(s.inside?.zone), ...(C.fingers > 0.01 ? { fingers: C.fingers } : {}), ...owTakeHolds(s, now), ...owAimOf(s) };
  }
  for (const o of [look.fpLine, look.wholeLine]) if (o) o.hd.outlineForm = 1;
  // climbing into the pipe (owPipeTick): your body as the climb has it, not stood under the eye with your legs out the bottom
  const pb = s.owPipe?.body;
  if (pb) return { ...pb, o: fpo, k: fpK(look, fpo), gd: P.gd, fp: true, skin: selfLookFor(s.inside?.zone) };
  // sat down (owSit): on the seat on the sit clip, not stood under the seat's eye with your legs through the chair
  // (lying down you aren't drawn: the sit clip is all there is here, and its chest is round an eye down on the pillow)
  if (s.inside?.sat?.lie) { P.drawn = false; return null; }
  const sat = s.inside?.sat?.body;
  if (sat) return { ...sat, o: fpo, k: fpK(look, fpo), clip: sat.clip || 'sit', snap: true, gd: P.gd, fp: true, skin: selfLookFor(s.inside?.zone) };
  // at a wall with the can, in first person (the spray session's shot): your own arm shaking it and then out at the wall
  // what your hands are doing rides on your arms (handsOver) and the legs keep walking under it; a fight clip is the
  // whole body's
  // photo mode's pose (photo-mode.js window.__photoPose): you hold a canned pose while its camera is up
  const pp = s.photoCam && typeof window !== 'undefined' && window.__photoPose;
  if (pp && CLIP_DUR_S[pp]) return { x: s.gx + v.x - Math.sin(Y) * b, y: s.gy + v.y + Math.cos(Y) * b, z: ground,
    hd: Math.atan2(-Math.cos(Y), Math.sin(Y)), o: fpo, k: fpK(look, fpo), clip: pp, gd: P.gw || 0, fp: true, skin: selfLookFor(s.inside?.zone) };
  const hands = sprayClipNow(s, now) || heldClipNow(s, now), sp = hands ? null : selfFightClip(s, now, P.mv > 0.02);
  // a swing: your body steps in with your eyes (fightLunge) and its arm is solved onto the enemy (selfStrikeOf)
  const lg = sp ? fightLunge(s, now) : { x: 0, y: 0 }, sk = selfStrikeOf(s, sp), tn = selfTurn(s, sp?.clip);
  return selfHitDir(s, now, { x: s.gx + v.x - Math.sin(Y) * b + lg.x, y: s.gy + v.y + Math.cos(Y) * b + lg.y, z: ground, ...(sk ? { strike: sk } : {}), ...(tn ? { turn: tn } : {}),
    hd: Math.atan2(-Math.cos(Y), Math.sin(Y)), o: fpo, k: fpK(look, fpo),
    clip: sp ? sp.clip : P.mv > 0.02 ? 'walk' : 'idle', ...(sp ? { ph: sp.ph } : {}), ...(sp?.hdClip ? { hdClip: sp.hdClip, hdPh: sp.hdPh } : {}), gd: P.dir ? selfGd(P) : (P.gw || 0), wd: P.wd || 0, fp: true, skin: selfLookFor(s.inside?.zone),   // 0.02 tiles a second is about 0.35 m/s
    // backwards or sideways, your legs walk that way under you (selfGait)
    ...(!sp && P.mv > 0.02 && P.dir ? { dir: P.dir } : {}), ...(sp ? {} : selfClip(s, P, P.mv > 0.02, fpK(look, fpo))),
    ...(hands ? { arms: handsOver(hands) } : {}), ...owTakeHolds(s, now), ...owAimOf(s) });
}
// The look the room you're in gives you (flags.room.self_look, or a zone's set by client/shared/self-look.js), or null
// once what ends it has come (self_look_until)
function selfLookIn(s) {
  const sp = s.inside?.room?.L?.spec, name = selfLookFor(s.inside?.zone) || sp?.self_look || null;
  if (name && sp?.self_look_until) endSelfLookOn(name, sp.self_look_until);
  return name && !selfLookEnded(name) ? name : null;
}
// What the spray session needs of the street (spray-aim.js): a name for the wall, brick for its close-up, the piece as
// this wall will have it, the paint going on the real wall as each section lands, and the shot.
//
// ⚠ WHERE ON THE FACADE IS STILL GLASS'S (windshield.js drawWallTags). The live piece is an ordinary entry put into
// the faced building's own `gft` (sprayLiveApply), with `rv` how much of it is on yet, so the paint goes up on the
// patch the finished tag will have. The server's window replaces the cell when the tag's up (plugins/freelook), and
// the real one takes over; anything left of the live one comes off a few seconds after.
// ⚠ ITS LOOK IS THE WALL'S. A wall rolls a tag's hand, its body colour and its backing off `v`, the hash of the
// tile you stand on (plugins/graffiti wallTags), so the live piece takes the same `v` (state.currentZone) or the
// paint would change under you as the real one arrives.
const tileVariant = (id) => (String(id || '').split('').reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7) & 0xffff);
const DIR_VEC = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };
const FOOT_SPRAY = {
  label: 'the street', ground: 'brick',
  bake(text, runs, face, finish, back) {
    const v = tileVariant(state.currentZone), F = TAG_FACES.includes(face) ? face : null;
    // a new piece: drop anything left of the last one, and keep what this one is for the live entry
    if (st) { sprayLiveDrop(st); st.pending = { t: text, r: Array.isArray(runs) && runs.length ? runs : undefined, f: F || undefined, x: finish || undefined, b: back || undefined }; }
    return bakeTagText(text, runs, tagInkFor(v), 0, v, 3, F ? 'throw' : tagHandForPlayer(v), F, false, finish, back);
  },
  preview(src, fresh, len, frac = 0) {
    const s = st;
    if (!s) return;
    if (!src) { sprayLiveDrop(s); return; }
    if (!s.sprayLive) {
      // the wall you're facing when it starts: the building on the next tile that way, painted on its side toward you
      const v = s.freeCam.view();
      const dir = v ? FACING[Math.round((((v.yaw % 360) + 360) % 360) / 90) % 4] : null, d = DIR_VEC[dir];
      if (!v || !d || !s.pending) return;
      const px = Math.round(s.gx + v.x), py = Math.round(s.gy + v.y);
      s.sprayLive = { bx: px + d[0], by: py + d[1], entry: { ...s.pending, n: [-d[0], -d[1]], v: tileVariant(state.currentZone), rv: 0, live: 1 } };
    }
    s.sprayLive.entry = { ...s.sprayLive.entry, rv: Math.max(0, Math.min(1, frac)) };
    sprayLiveApply(s);
  },
  shot(ev) {
    const s = st;
    if (!s?.foot) return;
    if (ev.phase === 'end') { s.sprayShot = null; return; }
    const v = s.freeCam.view();
    if (!s.sprayShot) s.sprayShot = { yaw0: v ? v.yaw : 0, side: Math.random() < 0.5 ? -1 : 1, cam: null, t: 0 };
    const Sh = s.sprayShot;
    // a new section swings the camera across to your other shoulder, the whip JSR does between beats
    if (ev.phase === 'spray' && Sh.phase === 'fill') Sh.side = -Sh.side;
    if (ev.phase !== Sh.phase) Sh.at = performance.now();
    Sh.phase = ev.phase; Sh.third = !!ev.third;
    if (Sh.third) needPackLook(s);
  },
  done() { const s = st, lv = s?.sprayLive; setTimeout(() => { if (st === s && s.sprayLive === lv) sprayLiveDrop(s); }, 6000); },
};
// the piece the session's putting up: what's typed, so the live entry is the wall's own (set by the session's bake)
// (`s.pending` is set by FOOT_SPRAY.bake, which the session calls before its first preview)
function sprayLiveApply(s) {
  const L = s.sprayLive;
  if (!L || !s.map) return;
  const c = cellOf(s, L.bx, L.by);
  if (!c) return;
  if (c.gft && c.gft === L.list && c.gft.includes(L.entry)) return;
  // the paint goes over whatever was on that wall: anyone may paint over anyone (plugins/graffiti)
  const orig = c.gft === L.list ? L.orig : c.gft;
  const same = (t) => t && Array.isArray(t.n) && Math.abs(t.n[0] - L.entry.n[0]) < 1e-6 && Math.abs(t.n[1] - L.entry.n[1]) < 1e-6;
  L.orig = orig; L.cell = c;
  L.list = c.gft = [...(Array.isArray(orig) ? orig.filter((t) => !same(t)) : []), L.entry];
}
function sprayLiveDrop(s) {
  const L = s.sprayLive;
  if (!L) return;
  if (L.cell && L.cell.gft === L.list) L.cell.gft = L.orig;
  s.sprayLive = null;
}
// which clip your body plays at the wall, and how far through it: shaking, then out at the wall, then a beat to look
// the holosign's X-90 in your hand (owHeldPodium): carried low in front of you once it's yours, raised at the sign as
// it's used, the arm following the carve's own raise, and lowered once the beam is off
// A hands clip as an arms layer (actor3d.js armsOver): both arms play it over whatever the legs and body are doing,
// so you walk while you hold or spray. The head and the legs keep their own.
function handsOver(c) { const a = { clip: c.clip, phase: c.ph ?? 0, k: 1 }; return { L: a, R: a }; }
function heldClipNow(s, now) {
  const H = s.owHeld;
  if (!H?.sign || (H.phase !== 'keep' && H.phase !== 'carve')) return null;
  // kept: held up and out where you can see it, aimed (owX90Keep eases H.raise), all the way up while it fires
  if (H.phase === 'keep') return { clip: 'holdOut', ph: H.raise ?? 0.6 };
  const c = (x) => Math.max(0, Math.min(1, x)), Tc = (now - H.tc) / 1000, lower = c((Tc - (H.carveOff ?? 99)) / 1.2);
  return { clip: 'holdOut', ph: (H.raise ?? 1) * (1 - lower) };
}
function sprayClipNow(s, now) {
  const Sh = s.sprayShot;
  if (!Sh || !Sh.phase) return null;
  const clip = Sh.phase === 'shake' ? 'sprayShake' : 'spray';
  const dur = CLIP_DUR_S[clip] || 2;
  return { clip, ph: (((now - (Sh.at || now)) / 1000) / dur) % 1 };
}
// THE SHOT OF YOU AT THE WALL, in third person: low and wide off your shoulder, looking up past you at the wall, the
// way Jet Set Radio frames a writer. Close while you shake, further out and across your other shoulder for each
// section, and well back and up for the reveal. Eased, quickly, so a new section reads as a whip and not a drift; never
// inside a wall (reachFrom, as the view from behind you).
const SPRAY_CAM = {
  shake: { back: 1.7, side: 1.0, up: 0.38, aim: 1.4, ahead: 0.25, lens: 0.92 },
  spray: { back: 2.7, side: 1.6, up: 0.45, aim: 1.35, ahead: 0.8, lens: 0.82 },
  fill: { back: 2.4, side: 1.9, up: 0.4, aim: 1.4, ahead: 0.9, lens: 0.86 },
  done: { back: 5.0, side: 0.7, up: 1.5, aim: 1.25, ahead: 1.2, lens: 0.9 },
};
function sprayViewNow(s, now) {
  const Sh = s.sprayShot, v = s.freeCam.view();
  if (!Sh?.third || !v || s.inside) return null;
  const dt = Sh.t ? Math.min(0.1, (now - Sh.t) / 1000) : 1;
  Sh.t = now;
  const T = SPRAY_CAM[Sh.phase] || SPRAY_CAM.spray, side = Sh.side || 1;
  const ground = Math.max(0, v.z - FPS_EYE * (s.foot.eyeK ?? 1));
  const F = Sh.yaw0 * Math.PI / 180, fx = Math.sin(F), fy = -Math.cos(F), rx = Math.cos(F), ry = Math.sin(F);
  // a slow drift round you while it holds, so a long section never sits dead still
  const tt = (now - (Sh.at || now)) / 1000, drift = Sh.phase === 'shake' ? 0.25 * Math.sin(tt * 1.3) : 0.18 * Math.sin(tt * 0.5);
  const back = m2tf(T.back), sd = m2tf(T.side) * side * (1 + drift);
  const want = { x: v.x - fx * back + rx * sd, y: v.y - fy * back + ry * sd, z: ground + m2tf(T.up), lens: T.lens };
  // never inside a wall: from your chest out toward where it wants to be
  const ox = v.x, oy = v.y, oz = ground + m2tf(1.3);
  const dx = want.x - ox, dy = want.y - oy, dz = want.z - oz, L = Math.hypot(dx, dy, dz) || 1;
  const hit = reachFrom(s, ox, oy, oz, dx / L, dy / L, dz / L, L);
  if (Number.isFinite(hit)) { const k = Math.max(m2tf(0.6), hit - m2tf(0.25)) / L; want.x = ox + dx * k; want.y = oy + dy * k; want.z = oz + dz * k; }
  const C = Sh.cam || (Sh.cam = { ...want });
  const k = 1 - Math.exp(-dt * (Sh.phase === 'done' ? 2.2 : 4.5));
  for (const n of ['x', 'y', 'z', 'lens']) C[n] += (want[n] - C[n]) * k;
  // looking at a point between you and the wall, a little ahead of you at chest height
  const ax = v.x + fx * m2tf(T.ahead), ay = v.y + fy * m2tf(T.ahead), az = ground + m2tf(T.aim);
  const lx = ax - C.x, ly = ay - C.y, lz = az - C.z;
  const yaw = Math.atan2(lx, -ly) * 180 / Math.PI, pitch = Math.atan2(lz, Math.hypot(lx, ly));
  // a dutch tilt, leaning the way the camera stands, and a rattle while the can's shaken
  const roll = -0.07 * side + (Sh.phase === 'shake' ? 0.02 * Math.sin(tt * 26) : 0);
  return { ...v, x: C.x, y: C.y, z: C.z, yaw, pitch, roll, fov: (v.fov || 1) * C.lens };
}
// you, for the shot: where you stand, facing the wall, the whole of you, in the shake or the spray clip
function spraySelf(s, now) {
  const Sh = s.sprayShot, v = s.freeCam.view(), look = selfLookNow(s);
  if (!Sh?.third || !v || !look) return null;
  const ground = Math.max(0, v.z - FPS_EYE * (s.foot.eyeK ?? 1)), F = Sh.yaw0 * Math.PI / 180, sp = sprayClipNow(s, now);
  return { x: s.gx + v.x, y: s.gy + v.y, z: ground, hd: Math.atan2(-Math.cos(F), Math.sin(F)), o: look.o, k: look.k,
    clip: sp ? sp.clip : 'idle', ...(sp ? { ph: sp.ph } : {}), gd: 0 };
}
// YOUR STEPS (client/shared/footstep-sfx.js): a step as each foot of the body you see comes down (foot-gait.js), by the
// ground under you and how fast you go, in the street and in the rooms walked in GLASS alike. Until your body's modules
// are in, a step each stride by distance. Only your own walking counts, measured across freeCam.step, so the street's belt carrying you is silent. The
// ground is read off the map cell GLASS holds; nothing is asked of the server.
const footAt = (s) => { const v = s.freeCam.view(); return v ? { x: s.gx + v.x, y: s.gy + v.y } : null; };
const LANE_HALF = m2tf(2);   // the kit's lane is 4 m wide
function footSteps(s, dt, a, b, weather) {
  const f = s.foot;
  if (!f || !s.map) return;
  const now = performance.now();
  if (!f.steps) f.steps = createFootsteps({ seed: (s.gx * 73 + s.gy * 149) >>> 0, play: (d, g, o) => globalThis.AudioEngine?.playSfx?.(d, g, o) });
  if (!f.stepDetailAt || f.stepDetailAt + 5000 < now) { f.stepDetail = sfxDetail(loadSettings()); f.stepDetailAt = now; }
  const wx = Math.round(b.x), wy = Math.round(b.y), deck = (f.lift || 0) > 0.02;
  // inside a room walked in GLASS (one-world) the floor is a floor, not the street cell under the building
  const surface = s.inside ? (s.inside.room?.L?.spec?.void ? 'void' : floorSurface(s.inside.ground)) : surfaceOf(cellOf(s, wx, wy), b.x - wx, b.y - wy, { laneHalf: LANE_HALF, deck });
  const T = f.track || (f.track = { mv: 0 }), d = Math.hypot(b.x - a.x, b.y - a.y);
  T.mv += ((dt > 0 && d < 0.5 ? d / dt : 0) - T.mv) * Math.min(1, dt * 10);
  if (f.air) return;
  const G = f.landed;
  if (G && !G.heard) {
    G.heard = true; f.gait?.landed();
    f.lastStep = f.steps.land({ surface, wet: !s.inside && wetWeather(weather), detail: f.stepDetail }, !G.stride) || f.lastStep;
    return;
  }
  const ctx = { surface, wet: !s.inside && wetWeather(weather), crouched: !!f.crouched, detail: f.stepDetail };
  const look = packMods?.strideOf && selfLookNow(s);
  if (!look) { f.lastStep = f.steps.tick(dt, d * TILE_M, ctx) || f.lastStep; return; }
  // The same legs that are drawn: the view from behind you keeps its own (extSelf), first person its own (fpSelf), and
  // with neither up they're worked out here the same way. ⚠ T.mv is your own walking and nothing else's, so a belt or a
  // deck carrying you takes no steps.
  const P = s.extView?.wd != null ? s.extView : s.fp?.drawn ? s.fp : T;
  if (P === T) { const v = s.freeCam.view(); selfGait(T, b.x - a.x, b.y - a.y, d < 0.5 ? d : 0, dt, v?.yaw || 0); }
  f.gait ||= createGaitClock({ strideOf: packMods.strideOf, strikes: actorStrikes });
  const gait = f.crouched ? 'sneak' : f.shift && !s.inside ? 'run' : 'walk';
  if (T.mv > 0.02) {
    if (gait === 'walk' && !(look.gaitAt > now - 2000)) { look.gaitAt = now; look.gait = packMods.walkClipOf(look.o.hd); }
    const clip = gait === 'walk' ? look.gait : packMods.walkClipOf(null, gait === 'run' ? 'walkRun' : 'walkSneak');
    // (slower or faster than an ordinary walk lands softer or harder)
    const k = gait === 'walk' ? Math.max(0.75, Math.min(1.2, 0.6 + 0.3 * T.mv * TILE_M)) : 1;
    for (const q of f.gait.walk(clip, (P.wd || 0) * TILE_M, P.dir || 0, now / 1000)) f.lastStep = f.steps.step(gait, ctx, { foot: q.foot, in: q.in, k }) || f.lastStep;
  } else {
    // the foot that was in the air comes down beside the other as you stop
    const q = f.gait.stop();
    if (q) f.lastStep = f.steps.step(gait === 'run' ? 'walk' : gait, ctx, { foot: q.foot, in: 0.05, k: 0.6 }) || f.lastStep;
  }
}
function footTurn(s, dt) {
  const sp = s.foot.spin, turn = (sp.has('e') ? 1 : 0) - (sp.has('q') ? 1 : 0), v = turn ? s.freeCam.view() : null;
  if (v) s.freeCam.aimAt(v.yaw + turn * FOOT_TURN * dt, v.pitch);
}
// How much of a standing eye is left, eased as the room eases a crouch. 1 for anything that isn't on foot.
function footEye(s, dt) {
  const f = s.foot;
  if (!f) return 1;
  if (f.crouched && footStood(s)) { f.crouched = false; footPaceSync(s); }
  const want = f.crouched ? FOOT_CROUCH : 1;
  f.eyeK += (want - f.eyeK) * (1 - Math.exp(-dt * 12));
  if (Math.abs(f.eyeK - want) < 0.002) f.eyeK = want;
  return f.eyeK;
}
// How high your feet are off the street: up a footbridge's lift and across its deck (glass/street-kit.js kitDeck).
// In a lift you go with the car the renderer draws, off the same clock; the step on and off it is eased.
const LIFT_MPS = 3.5;
// What's under your feet on the street and how high it is, tiles (`want`), or null with no street to ask.
function footFloor(s) {
  const f = s.foot, fv = s.freeCam.view();
  if (!f || !fv || s.inside || !s.map || !windshieldLoaded()) return null;
  const ax = s.gx + fv.x, ay = s.gy + fv.y;
  const tNow = performance.now(), d = streetKitDeckAt(s.map, s.gx, s.gy, ax, ay, f.lift || 0, tNow, false);
  // stepping into a car sends both cars of the bridge (glass/street-kit.js THE FOOTBRIDGE LIFTS)
  const inCar = d?.lift != null ? d.key : null;
  if (inCar != null && f.liftIn !== inCar) streetKitLiftBoard(inCar, (f.lift || 0) > 0.2, tNow);
  f.liftIn = inCar;
  // a park's hedges, copings, benches and walls are climbed onto, not walked through (windshield.js parkTopAt)
  const wx = Math.round(ax), wy = Math.round(ay), park = parkTopAt(wx, wy, cellOf(s, wx, wy), ax, ay, FOOT_CLIMB);
  // up a docked ship's accommodation ladder, tread by tread (ladderAt)
  const lad = ladderAt(s, ax, ay), onLad = lad?.on ? lad.z : 0;
  // and a porch or steps up to a street door (porchTopAt)
  // and whatever you've jumped up onto, for as long as you're over it: in the air anything your knees would clear
  const on = f.air || f.perch ? massFloorAt(s, ax, ay, f.air ? jumpClear(s) : f.perch + FOOT_STEP) : 0;
  return { want: Math.max(d ? d.floor : 0, park, onLad, porchTopAt(s, wx, wy, ax, ay, fv.z), on), on, d, lad };
}
function footLift(s, dt) {
  const f = s.foot, G = footFloor(s);
  if (!G) return f ? (f.lift = 0) : 0;
  const { want, d, lad } = G;
  if (f.perch) f.perch = G.on;
  // a climb up is a pull-up, slower than the step down off the top; a ladder's treads are walked, not climbed onto
  const rate = !d && !lad?.on && want > (f.lift || 0) ? 7 : 14;
  const was = f.lift || 0, by = (want - was) * (1 - Math.exp(-dt * rate));
  // no faster than a drop off a porch: an easing alone took the 0.8 m off 10 Kettle Lane's step 17 cm in its first frame
  f.lift = d || lad?.on ? was + by : was + Math.sign(by) * Math.min(Math.abs(by), LIFT_MPS * METRE * dt);
  if (Math.abs(f.lift - want) < 0.0005) f.lift = want;
  return f.lift;
}
// ── JUMPING (Space) ──────────────────────────────────────────────────────────
//
// foot-jump.js is the rise and the fall, in metres; this is what it needs of the world. Your feet's height off the
// street stands in for the floor's while you're in the air (footStand), so everything hung off the eye comes with it:
// your body, first person or from behind (feetZ), what you can see over, what's over your head. The way along the ground
// is the camera's (freecam.js setAir) and still goes through footBlock, so a wall, a rail or a shut door is the same wall
// jumped at as walked at.
//
// ⚠ YOU CAN GET ON TOP OF THINGS NOW, AND ONLY LOW ONES. Building mass no higher than your knees come up (JUMP.tuck) is
// cleared in the air and stood on if you come down on it (`f.perch`, massFloorAt), up to JUMP.perch off the street. That
// cap is what keeps a planter from being a step up to a canopy and a canopy a step up to a roof.
//
// The server isn't told: it knows which tile you're on and a jump doesn't change that, so nobody else sees you do it.
function jumpHeld(s) {
  const I = s.inside;
  if (s.cine || s.cineNow || s.film || s.sceneNow || s.scenePending || s.goneShot || s.drainShot || s.rideShot || s.sprayShot || s.packCam || s.photoCam || s.owPipe || s.owMorph || s.owArrange || s.hold || s.fight?.dead || s.foot?.climb || s.foot?.boarding) return true;
  return !!I && !!(I.sat || I.glide || I.stairTo || s.owStairs || (I.climbK ?? 1) < 1 || SEAT_HELD.some((c) => I[c]));
}
// How high, in tiles, something can be and still be under you: in the air, up to where your knees are; up on something,
// that.
function jumpClear(s) {
  const f = s.foot;
  if (!f || s.inside) return 0;
  if (f.air) return Math.max(f.perch || 0, Math.min(f.air.z + JUMP.tuck, JUMP.perch) * METRE);
  return f.perch ? f.perch + 0.002 : 0;
}
// The top of the tallest building mass under your body no higher than `most`, tiles, or 0: a planter, a low wall, a step.
// Asked of the tiles solidAt asks, and as wide, so what stops being a wall is a floor at the same spot.
function massFloorAt(s, ax, ay, most) {
  let done = '', top = 0;
  for (const [ox, oy] of BODY_AT) {
    const wx = Math.round(ax + ox), wy = Math.round(ay + oy), c = cellOf(s, wx, wy);
    if (!c || c.mark === 'bay' || done.includes(`|${wx},${wy}|`)) continue;
    done += `|${wx},${wy}|`;
    const t = groundObstructionAt(wx, wy, c, ax, ay, most, 0, null, BODY_ROUND);
    if (t > top && t <= most) top = t;
  }
  return top > FOOT_STEP ? top : 0;
}
// Whether there's room for your head with your feet at `z` metres: under an awning, a bridge or a ceiling, the rise stops.
const HEAD_OVER = 0.14;   // metres over the eye
function headRoom(s, z) {
  const v = s.freeCam.view(), eye = z * METRE + FPS_EYE * (s.foot.eyeK ?? 1) + HEAD_OVER * METRE;
  if (!v) return true;
  if (s.inside) {
    const r = s.inside.room;
    if (!r?.M || !(r.L.h > 0) || r.L.spec?.open) return true;
    const top = roomPt(r.M, r.L.world(0, 0, r.L.h))[2];
    return v.z >= top || eye < top;   // (up a flight, past this room's ceiling already)
  }
  if (!s.map || !windshieldLoaded()) return true;
  const ax = s.gx + v.x, ay = s.gy + v.y;
  return !solidAt(s, ax, ay, eye) || solidAt(s, ax, ay, v.z);
}
// Into the air at `z` metres: off a push (`fall` false) or off an edge.
function jumpGo(s, z, now, fall) {
  const f = s.foot, v = s.freeCam.view(), E = s.extView || s.fp || {}, V = s.freeCam.velocity();
  // (a stride only ahead of you: a run backwards is a hop)
  const y = (v?.yaw || 0) * Math.PI / 180, ahead = V.x * Math.sin(y) - V.y * Math.cos(y), n = Math.hypot(V.x, V.y);
  const run = !fall && !s.inside && !f.crouched && !!f.shift && n > FOOT_PACE.walk * 1.4;
  const stride = !fall && n > FOOT_PACE.walk * 0.6 && ahead > n * 0.6;
  // off whichever foot has the ground: a gait's phase starts at the right foot's strike (actor-gait.js)
  const ph = (((E.gw || 0) * TILE_M) / actorStrideM(run ? 'walkRun' : 'walk', 0)) % 1;
  const J = fall ? jumpFall(z, now / 1000) : jumpOff(z, now / 1000, { run, room: !!s.inside });
  J.lead = stride ? (ph < 0.5 ? 'L' : 'R') : null;
  J.stride = stride; J.clip = leapClipOf(J.lead);
  J.room = s.inside?.room || null;
  J.from = jumpSpot(s); J.perch = f.perch || 0;
  // the walkway's belt goes on carrying you till you land: you left it with its speed
  const at = !s.inside && v && s.map && windshieldLoaded() && z * METRE <= 0.1 ? streetKitFootAt(s.map, s.gx, s.gy, s.gx + v.x, s.gy + v.y)?.belt : null;
  J.belt = at || null;
  f.air = J; f.landed = null; f.jumpAsk = 0;
  if (f.crouched && !fall) { f.crouched = false; footPaceSync(s); }
  s.freeCam.setAir({ k: run ? JUMP.boost : 1, most: run ? FOOT_PACE.walk * FOOT_PACE.run * JUMP.boost : Infinity, steer: JUMP.steer * METRE });
  return J;
}
// Where you are, as the people near you are told it: { x, y } in tiles on the street, { at, yaw } in a room's own frame.
function jumpSpot(s) {
  const v = s.freeCam.view(), I = s.inside, r = I?.room;
  if (!v) return null;
  if (!I) return { room: null, x: s.gx + v.x, y: s.gy + v.y };
  if (!r?.M || !r.L || r.zone !== I.zone) return null;
  const a = v.yaw * Math.PI / 180, at = roomUV(s, r, v.x, v.y), to = roomUV(s, r, v.x + Math.sin(a) * 0.05, v.y - Math.cos(a) * 0.05);
  return at ? { room: r, at, yaw: to ? roomYaw(r.L, to[0] - at[0], to[1] - at[1]) : 0 } : null;
}
// A JUMP, TOLD ONCE, AS YOU LAND (`foot_jump`): where from, which leg, and how high the feet were at each end, which is all
// anybody watching needs to play it (jump-seen.js). Not one cut short, nor one that went through a doorway: the people
// in the room you left would see you jump in the one you're in. The server passes it on and keeps nothing.
function jumpTell(s, J) {
  const I = s.inside, q = J.from;
  if (!q || q.room !== (I?.room || null) || s.film || s.cine || s.owArrange) return;
  const m2 = (x) => +x.toFixed(2);
  if (I) owRaw({ type: 'foot_jump', zone: I.zone, at: q.at.map(m2), yaw: +q.yaw.toFixed(3), lead: J.lead });
  else owRaw({ type: 'foot_jump', x: +q.x.toFixed(3), y: +q.y.toFixed(3), z0: m2(J.perch / METRE), z1: m2((s.foot.perch || 0) / METRE), lead: J.lead, run: J.run, fall: J.fall });
}
// Whatever you were doing in the air is over: down onto the floor at the speed a step off a stool goes.
function jumpStop(s, now) {
  const f = s.foot, J = f?.air;
  if (!J) return;
  f.air = null; f.landed = null; f.perch = 0;
  if (s.inside) s.floorShown = { z: J.z * METRE, t: now }; else f.lift = J.z * METRE;
  s.freeCam.setAir(null);
}
// HOW HIGH YOUR FEET ARE THIS FRAME, tiles: the floor under you, or where a jump has you over it, less the dip your knees
// take off a landing.
const FALL_M = 0.3;   // off the edge of something you'd jumped onto, a drop bigger than this is a fall and not a step down
function footStand(s, dt, now) {
  const f = s.foot, rest = () => (s.inside ? owFloorShown(s, dt, now) : footLift(s, dt));
  if (!f) return rest();
  // a press since the last frame is good however long this one took: a slow frame's jump was thrown away as too old
  const fresh = f.jumpAsk >= (f.standAt || 0);
  f.standAt = now;
  let J = f.air;
  if (!J) {
    const perch = f.perch || 0;
    let z = rest();
    if (perch && !s.inside && perch - f.perch > FALL_M * METRE && f.lift < perch && !jumpHeld(s)) { z = f.lift = Math.max(f.lift, z); J = jumpGo(s, z / METRE, now, true); }
    else if (f.jumpAsk && !fresh && now - f.jumpAsk > JUMP.early * 1000) f.jumpAsk = 0;
    else if (f.jumpAsk && !jumpHeld(s) && !(f.pending && f.walkIn) && !ladderAtFeet(s)) J = jumpGo(s, z / METRE, now, false);
    if (!J) {
      const G = f.landed;
      f.dip = G && !motionOff() ? landDip(G.hard, (now - G.t) / 1000) * METRE : 0;
      return z - f.dip;
    }
    f.dip = 0;
    return z;
  }
  const G = s.inside ? null : footFloor(s), floor = s.inside ? owFloorZ(s) : G ? G.want : 0, room = s.inside?.room || null;
  // stood somewhere else altogether while you were up (another storey, a lift's landing)
  if (room !== J.room && Math.abs(floor / METRE - J.floor) > 1.5) { jumpStop(s, now); s.floorShown = null; return rest(); }
  J.room = room;
  const L = jumpStep(J, now / 1000, floor / METRE, (z) => headRoom(s, z)), z = J.z * METRE;
  if (s.inside) s.floorShown = { z: L ? z : floor, t: now }; else f.lift = L ? z : floor;
  f.perch = G && G.on && G.on >= G.want - 1e-6 ? G.on : 0;
  if (!L) return z;
  f.air = null;
  f.landed = { t: now, hard: L.hard, clip: J.clip, stride: J.stride };
  jumpTell(s, J);
  s.freeCam.setAir(null);
  return z;
}
const ladderAtFeet = (s) => { const v = !s.inside && s.map && s.freeCam.view(); return !!(v && ladderAt(s, s.gx + v.x, s.gy + v.y)?.on); };
// A drag looks and the wheel zooms, as in the room. The cursor stays a cursor, so the buttons in the corner are
// one click away and nothing has to be pressed to free the mouse. A press that doesn't drag is a click (`onClick`):
// inside a building, it holds the card on the piece under it (owClick).
const CLICK_PX = 5;
// `ext` hands back the view from behind you (V) while it's up: there a middle-button drag swings the camera round
// you and the wheel brings it in or takes it out, and your body keeps facing where you walk.
// MOUSE LOOK (Settings → Mouse Look, on by default): a click on the picture takes the mouse (pointer lock), it then turns
// your head as in an FPS, the left button is F (`onUse`), and Escape, the browser's own, gives the cursor back.
const MOUSELOOK_RAD = 0.0026;   // radians a count of mouse movement
let mlookAt = 0, mlookV = true;
function mouselookOn() {
  const now = performance.now();
  if (now - mlookAt > 1000) { mlookAt = now; try { mlookV = loadSettings().mouselook !== 'off'; } catch { mlookV = true; } }
  return mlookV;
}
// U: free the cursor and switch mouse look off, or switch it back on (the next click takes the mouse)
function toggleMouselook() {
  const set = loadSettings(), on = set.mouselook === 'off';
  set.mouselook = on ? 'on' : 'off';
  saveSettings(set);
  mlookV = on; mlookAt = performance.now();
  if (!on) { packLockEl = null; if (document.pointerLockElement) { try { document.exitPointerLock(); } catch { /* already free */ } } }
}
// the pack (I) shows the cursor while it's open and hands the mouse back to mouse look when it shuts
let packLockEl = null;
function packCursor(open) {
  if (open) {
    if (document.pointerLockElement) { packLockEl = document.pointerLockElement; try { document.exitPointerLock(); } catch { /* already free */ } }
  } else if (packLockEl) {
    const el = packLockEl; packLockEl = null;
    if (el.isConnected && mouselookOn()) { try { el.requestPointerLock?.()?.catch?.(() => {}); } catch { /* not lockable */ } }
  }
}
// `keepCursor(e)` true leaves the mouse free: at the podium setting your body, or a press on a TV screen, the cursor is wanted.
function bindFootPointer(el, cam, onClick = null, onHover = null, onWheel = null, onPress = null, ext = null, onUse = null, keepCursor = null) {
  let drag = null, grab = null;
  const locked = () => document.pointerLockElement === el;
  const down = (e) => {
    if (e.target.closest?.('button')) return;
    if (locked()) {
      e.preventDefault();
      // under mouse look the hand is the crosshair: a press on the cat in the middle of the screen strokes him, and
      // the mouse moves a virtual hand from there (vpt) till it lets go
      if (e.button === 0 && onPress) {
        const b = el.getBoundingClientRect(), vpt = { x: b.left + b.width / 2, y: b.top + b.height / 2, b };
        const g = onPress({ clientX: vpt.x, clientY: vpt.y, pointerId: e.pointerId, button: 0, target: e.target });
        if (g) { grab = g; grab.vpt = vpt; return; }
      }
      if (e.button === 0) onUse?.(e);
      else if (e.button === 1) drag = { x: e.clientX, y: e.clientY, id: e.pointerId, x0: e.clientX, y0: e.clientY, button: 1, locked: true };
      return;
    }
    // a press that something takes (a cat being stroked, owCatPress) owns the drag till it lets go. It's asked before
    // mouse look takes the pointer, or the lock lands mid-stroke and every move after goes to the camera
    if (e.button === 0 && onPress && (grab = onPress(e))) { try { el.setPointerCapture(e.pointerId); } catch { /* not capturable */ } e.preventDefault(); return; }
    if (e.button === 0 && mouselookOn() && !keepCursor?.(e) && !e.target.closest?.('input, textarea, select, [contenteditable], a')) {
      const f = document.activeElement; if (f?.matches?.('input, textarea, [contenteditable]')) f.blur();
      try { el.requestPointerLock?.()?.catch?.(() => {}); } catch { /* not lockable: the drag below still looks */ }
    }
    // a click on the world takes the keyboard back from the command line
    if (!e.target.closest?.('input, textarea, select, [contenteditable]')) {
      const f = document.activeElement; if (f?.matches?.('input, textarea, [contenteditable]')) f.blur();
    }
    if (e.button === 1) e.preventDefault();
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, x0: e.clientX, y0: e.clientY, button: e.button };
    try { el.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
  };
  const move = (e) => {
    if (locked() && grab?.vpt) {
      const V = grab.vpt, B = V.b;
      V.x = Math.max(B.left, Math.min(B.right, V.x + (e.movementX || 0))); V.y = Math.max(B.top, Math.min(B.bottom, V.y + (e.movementY || 0)));
      grab.move({ clientX: V.x, clientY: V.y, pointerId: e.pointerId });
      return;
    }
    if (locked()) {
      // photo mode's camera takes the mouse while it's up, and you stand as you were (window.__photoFreelook)
      const C = st?.photoCam || cam, dx = e.movementX || 0, dy = e.movementY || 0, v = C.view();
      const E = drag?.button === 1 && !st?.photoCam ? ext?.() : null;
      if (E && (dx || dy)) { E.orbit = (E.orbit || 0) + dx * MOUSELOOK_RAD * 180 / Math.PI; E.tilt = Math.max(-EXT_SHOULDER_TILT, Math.min(0.9, (E.tilt || 0) + dy * MOUSELOOK_RAD)); return; }
      if (v && (dx || dy)) C.aimAt(v.yaw + dx * MOUSELOOK_RAD * 180 / Math.PI, v.pitch - dy * MOUSELOOK_RAD);
      return;
    }
    if (grab) { grab.move(e); return; }
    if (!drag) { onHover?.(e); return; }
    if (e.pointerId !== drag.id) return;
    // in a game of chess only the middle button turns the view
    if (st && !st.photoCam && owChessSat(st)) {
      if (drag.button === 1) owChessLook(st, e.clientX - drag.x, e.clientY - drag.y);
      drag.x = e.clientX; drag.y = e.clientY;
      return;
    }
    const C = st?.photoCam || cam, dx = e.clientX - drag.x, dy = e.clientY - drag.y, v = C.view();
    drag.x = e.clientX; drag.y = e.clientY;
    const E = drag.button === 1 && !st?.photoCam ? ext?.() : null;
    if (E && (dx || dy)) { E.orbit = (E.orbit || 0) + dx * FOOT_DRAG * 180 / Math.PI; E.tilt = Math.max(-EXT_SHOULDER_TILT, Math.min(0.9, (E.tilt || 0) + dy * FOOT_DRAG)); return; }
    if (v && (dx || dy)) C.aimAt(v.yaw + dx * FOOT_DRAG * 180 / Math.PI, v.pitch - dy * FOOT_DRAG);
  };
  const up = (e) => {
    if (grab) { const g = grab; grab = null; g.up(e); return; }
    const d = drag;
    drag = null;
    if (d?.locked || locked()) return;
    if (onClick && d && e?.type === 'pointerup' && d.button === 0 && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < CLICK_PX) onClick(e);
  };
  const wheel = (e) => { e.preventDefault(); if (onWheel?.(e)) return; const E = ext?.(); if (E) { E.zoom = Math.max(0.35, Math.min(3, (E.zoom || 1) * (e.deltaY > 0 ? 1.1 : 1 / 1.1))); return; } if (isEnvUnreal()) return; const by = cam.tube ? TUBE_STEP : 1.06; cam.zoomBy(e.deltaY > 0 ? 1 / by : by); };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  return () => {
    if (locked()) { try { document.exitPointerLock?.(); } catch { /* already free */ } }
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.removeEventListener('wheel', wheel);
  };
}

// ── ON FOOT: WALLS ARE WALLS, AND A BUILDING HAS A DOOR ──────────────────────
//
// Everything a truck can't drive through, somebody on foot can't walk through: the same captured mass
// (groundObstructionAt), asked at the eye's height so a canopy is walked under, with a body's width round the
// eye so the lens never reaches a wall. A step that ends in something slides along it.
//
// A building with a Stage (`doors`, plugins/roomstage streetDoorsNear) is entered at its door and nowhere else:
// its tile takes a step only from its doorstep, inside the doorway, with the doors apart. The move is still the
// tile edge's (watchFoot), and the wall behind the doors holds you the moment it takes the server to answer.
//
// ⚠ THE DOORWAY IS READ OFF THE MODEL, NOT WRITTEN DOWN TWICE. Where the front wall stands, how wide the gap
// between the jambs is and how high the lintel hangs are asked of the building's own mass, so the leaves fit
// whatever arm draws it. An arm with no jambs or lintel gets a doorway from the room's own width.
// METRE and GLASS 2's near plane on foot, FOOT_NEAR (makeCam nearMax), are in foot-tune.js. The fixed 0.06 tiles is
// 1.07 m, which cut away anybody you walked up to. 0.3 m is about NEAR_MIN (gl/camera.js), the plane a camera flat on
// the road already ships with.
const FOOT_CLIMB = 1.8 * METRE;   // the highest park furniture you climb onto; anything taller (a lamp, a crown) you pass under
const DOOR_ROOM_NEAR = 1.8;   // tiles: how near a street door its entry room is kept ready to walk into (glass/street-doors.js DOOR_ROOM_FAR)
const FOOT_BODY = 0.016, FOOT_STEP = 0.011, DOOR_NEAR = 2.6 * METRE, DOOR_SLIDE_NEAR = 6 * METRE, DOOR_HOLD_MS = 1400, DOOR_OPEN_S = 0.55, DOOR_SHUT_S = 0.9;
// a hinged glass pair (`swing`) swings in more slowly and lets you through only once it's all the way in, so the
// step in (and the cover taken from it) never has a leaf across the doorway
const DOOR_SWING_S = 0.85, passOpen = (d) => (d.swing ? 0.97 : 0.65);
const EDGE_VEC = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
// SHUT_STAND: how far in front of a shut street door's leaves you're held, tiles (0.8 m). Held a body's width out
// (FOOT_BODY, 0.29 m) the leaves filled the view, the Solenne's crest came apart into its two leaves' halves, and you were
// already past the mark that takes you in (DOOR_SEAM_AT), so F alone carried you through (2026-12-24).
const SHUT_STAND = m2tf(0.8);
const cellOf = (s, wx, wy) => { const R = (s.map.length - 1) / 2; return s.map[wy - s.gy + R]?.[wx - s.gx + R] || null; };
// A DOCKED SHIP'S ACCOMMODATION LADDER under the eye at world (ax, ay): the yacht cell within a tile with a gangway down
// off a beam (`gw` on her cell, yacht-hull.js yachtGangway, the sum drawYacht draws it from). `k` runs 0 at her rail to 1
// at its foot on the pier, `across` is metres-as-tiles off its middle line, and `z` is the tread's height in world z.
// Null when there's no such ship near. docs/proposals/echelon-decks.md "Boarding her"
function ladderAt(s, ax, ay) {
  if (!s.map) return null;
  for (const { c, x, y, gx, gy } of shipsNear(s.map, s.gx, s.gy, ax, ay)) {
    if (!c.gw || c.wake) continue;
    const G = yachtGangway(c.heading, c.gw);
    if (!G?.abeam) continue;
    const tx = x + G.top[0], ty = y + G.top[1], ux = G.foot[0] - G.top[0], uy = G.foot[1] - G.top[1], L2 = ux * ux + uy * uy || 1;
    const k = ((ax - tx) * ux + (ay - ty) * uy) / L2, across = ((ax - tx) * uy - (ay - ty) * ux) / Math.sqrt(L2);
    const kk = Math.max(0, Math.min(1, k));
    return { gx, gy, x, y, G, k, across, half: G.half, z: G.zTop + (QUAY_Z - G.zTop) * kk, on: k >= -0.02 && k <= 1.02 && Math.abs(across) <= G.half };
  }
  return null;
}
// The head of a docked ship's ladder on her tile (gx, gy), a step down it, as a world point with the yaw down the ladder
// (freeCam's: atan2 of the way across, minus the way down the map) and the tread's height; null when none is lowered
function ladderHead(s, gx, gy) {
  const q = s.map && shipAt(s.map, s.gx, s.gy, gx, gy), c = q?.c;
  if (!c?.gw || c.wake) return null;
  const G = yachtGangway(c.heading, c.gw);
  if (!G?.abeam) return null;
  const k = LADDER_TOP + 0.06, ux = G.foot[0] - G.top[0], uy = G.foot[1] - G.top[1];
  return { x: q.x + G.top[0] + ux * k, y: q.y + G.top[1] + uy * k, yaw: Math.atan2(ux, -uy) * 180 / Math.PI, z: G.zTop + (QUAY_Z - G.zTop) * k };
}
// The tile a ship's on now is water and her hull, so on foot only her ladder goes onto it
const shipOnTile = (s, wx, wy) => !!shipAt(s.map, s.gx, s.gy, wx, wy);
const LADDER_TOP = 0.06;   // how near her rail, along the ladder, the step aboard goes
const doorAt = (s, wx, wy) => s.foot.doors.find((d) => d.gx === wx && d.gy === wy) || null;
// ⚠ A PORCH IS CLIMBED, NOT WALKED THROUGH OR INTO. A street door over the ground (glass/doorway-measure.js sillOver) has a
// porch, a step or a round of plinth under it, and all of that is the building's mass: from the side it held you like a wall
// (the Coyote's Rest, 10 Kettle Lane), and from straight on the open door let you in through it at the height of the street
// (Jolene's, 2026-12-25). So on a door's own tile, mass no higher than its threshold is what you stand on: how high, in
// tiles, under (ax, ay), or 0. Anything taller than the threshold there (a post, a rail) still holds you.
// (`pad`: the tallest of what your whole body is over, solidAt's)
function porchTopAt(s, wx, wy, ax, ay, z, pad = 0) {
  const d = s.foot && doorAt(s, wx, wy), g = d && doorway(s, d);
  if (!g || g.bay || !(g.sill > FOOT_STEP)) return 0;
  const top = groundObstructionAt(wx, wy, cellOf(s, wx, wy), ax, ay, z, 0, null, pad);
  return top > 0 && top <= g.sill + 0.004 ? top : 0;
}
// `thru` 'x,y': a building whose open doorway you're walking into, whose own mass doesn't hold you (footBlockAt)
// ⚠ YOUR BODY IS A CIRCLE, NOT FIVE POINTS. Four points round you make a plus, and the corner between two of its arms let a thin
// post in: the one beside Golden Goose Gardens' doors held you there, since every way on put an arm into it (2026-12-25).
// ⚠ A touch smaller round than the plus was long: the same size round, it shut the 0.59 m between Ration Nine's awning post and
// its fruit stand.
const BODY_AT = [[0, 0], [FOOT_BODY, 0], [-FOOT_BODY, 0], [0, FOOT_BODY], [0, -FOOT_BODY]], BODY_ROUND = 0.015;
function solidAt(s, ax, ay, z, thru = null) {
  let done = '';   // the tiles tried: the circle's asked once for each tile it reaches
  const over = Math.max(FOOT_STEP, jumpClear(s)), J = s.foot?.air;   // a jump goes over what's under your knees (footStand)
  for (const [ox, oy] of BODY_AT) {
    const px = ax + ox, py = ay + oy, wx = Math.round(px), wy = Math.round(py), c = cellOf(s, wx, wy);
    if (!c || (thru && thru === wx + ',' + wy)) continue;
    // a depot's shed: its walls, and its roller door until it's up (bayWalk). A truck's rule for the shed (the
    // doorway only, opening for whatever comes at it) isn't a walker's.
    if (c.mark === 'bay') { if (bayFootSolid(wx, wy, c, px, py, z, s.foot?.bays?.get(`${wx},${wy}`)?.open || 0)) return true; continue; }
    if (done.includes(`|${wx},${wy}|`)) continue;
    done += `|${wx},${wy}|`;
    if (groundObstructionAt(wx, wy, c, ax, ay, z, over, null, BODY_ROUND) > 0 && !porchTopAt(s, wx, wy, ax, ay, z, BODY_ROUND)) return true;
  }
  // the street kit's guard rails, which are drawn and not mass (glass/street-kit.js kitFoot)
  // and its bollards, up to your knees: you walk round them, unless you're up on the footbridge over them
  const k = streetKitFootAt(s.map, s.gx, s.gy, ax, ay, FOOT_BODY);
  // (and one's a post: in the air your legs go either side of it)
  if (k?.rail || (k?.bollard && (s.foot?.lift || 0) < 0.02 && !(J && J.z - J.floor > BOLLARD_HOP))) return true;
  return false;
}
const BOLLARD_HOP = 0.3;   // metres off the ground
// THE VEHICLES YOU BUMP INTO (foot-vehicles.js): the ones the last frame drew (`ctNow`), where it drew them, whoever's in them.
function vehiclesOf(s) {
  if (!s.foot || s.inside || !s.ctNow?.length || !windshieldLoaded()) return null;
  const V = s.foot.cars ||= footVehicles(vehicleSolidFaces);
  V.sync(s.ctNow, s.ctAt[0], s.ctAt[1]);
  return V;
}
// your feet off the road, metres; in the air, the floor you left, so you can't jump into the middle of a car
const feetOf = (s) => (s.foot.air ? s.foot.air.floor : (s.foot.lift || 0) / METRE);
// One that's pulled up against you, or that you were put down in, moves you out of its side. A wall still stops you.
function footShove(s, dt) {
  const V = s.rideShot || s.foot.pending ? null : vehiclesOf(s), v = V && s.freeCam.view(), by = v && V.shove(s.gx + v.x, s.gy + v.y, feetOf(s), dt);
  if (by) s.freeCam.carry(by[0], by[1]);
}
// The street's belt under your feet carries you the way its chevrons point, at its own speed.
function footBelt(s, dt) {
  const fv = s.freeCam.view(), J = s.foot?.air;
  if (J) { if (J.belt && !s.inside) s.freeCam.carry(J.belt[0] * dt, J.belt[1] * dt); return; }
  if (!fv || s.inside || !s.map || !windshieldLoaded()) return;
  // up on a footbridge, over the strip. Not a hair over the ground: the walkway's own kerb lifts you 0.01 of a tile,
  // and the old 0.002 here meant nobody standing on a walkway was ever carried. The deck is 0.4 up.
  if ((s.foot?.lift || 0) > 0.1) return;
  const b = streetKitFootAt(s.map, s.gx, s.gy, s.gx + fv.x, s.gy + fv.y)?.belt;
  if (b) s.freeCam.carry(b[0] * dt, b[1] * dt);
}
// The doorway of a building, in its model's own frame (y out of the front, x along it), from its mass.
function doorway(s, d) {
  if (d.g !== undefined) return d.g;
  const c = cellOf(s, d.gx, d.gy), E = EDGE_VEC[d.edge];
  if (!c || !E || !windshieldLoaded()) return null;   // (not kept: the window or the renderer isn't in yet)
  const at = (lx, ly) => [d.gx + lx * E[1] + ly * E[0], d.gy - lx * E[0] + ly * E[1]];
  // a depot's shed has no mass to read (it's a mark, drawn by drawVehicleBay): its doorway is the roller door's
  // opening, in the shed's own front wall, and the door is bayWalk's
  if (c.mark === 'bay') {
    const D = bayDims(c);
    return (d.g = { E, at, wall: D.HL, plane: D.HL, half: D.DOOR_W, top: D.DOOR_H, leaves: false, bay: true });
  }
  // the doorway the model drew, if it recorded one (windshield.js doorBayAt), else its mass
  const cx = d.look?.cx || 0, bay = doorBayAt(d.gx, d.gy, c, cx);
  return (d.g = measureDoorway(d.gx, d.gy, c, E, d.w, groundObstructionAt, METRE, cx, bay, d.look?.h || 0));
}
// ── ON FOOT, INSIDE: ONE WORLD (docs/proposals/one-world-interiors.md) ──────────
//
// With ONE_WORLD on, walking in at a street door keeps you in GLASS: the building's rooms are already drawn in the
// city (gl/interiors.js), so the server's `room_view` is taken here (freelookTakeRoom) instead of opening the Room
// Stage. Its own model comes off the map, the rooms' walls and furniture hold you (room-layout.js roomFree, the
// Stage's own rule), and walking through a doorway sends that doorway's move, as the Stage does.
// ⚠ EVERY DRAWN ROOM, ON EVERY DEVICE (2026-12-08): no room the view has a mesh for falls back to the Room Stage,
// phone or PC. oneWorldBlocker's reasons no longer hold a room back; the Stage opens only for a room the view has no
// mesh for or one outside its window. `__oneWorld(false)` turns one-world off for testing.
export const ONE_WORLD = { on: false, entry: true };
if (typeof window !== 'undefined') window.__oneWorld = (on = true) => { ONE_WORLD.on = !!on; ONE_WORLD.entry = !!on; return on; };
// Whether the step through this street door goes on in GLASS (one-world): the building's room behind it is one GLASS
// takes from the street, and its whole mesh is built, so no box or still stands in the doorway as you go through.
function owSeamless(s, d) {
  if (!(ONE_WORLD.on || ONE_WORLD.entry)) return false;
  const r = (s.interiors || []).find((q) => q.gx === d.gx && q.gy === d.gy && (q.L.spec.openings || []).some((o) => o.dir && o.kind === 'front'));
  return !!r && oneWorldRoom(s, r) && !!r.meshReady?.();
}
// ⚠ A DOOR WAITS FOR ITS ROOM. F opened the leaves whether or not the room behind them was built, so a door reached
// sooner than its mesh (just logged in beside it, out of a car, a sprint, a slow phone) opened on a box, and the step in
// went behind the loading cover (2026-12-25). Now it stays shut, or holds you on its threshold if it already stands open,
// till the room can be walked into: true while it's owed. Past DOOR_ROOM_WAIT_MS it opens anyway and the cover does its job.
const DOOR_ROOM_WAIT_MS = 4000;
function roomOwed(s, d) {
  if (!(ONE_WORLD.on || ONE_WORLD.entry)) return false;
  if (owSeamless(s, d)) { d.owed = 0; return false; }
  const now = performance.now();
  if (!d.owed) d.owed = now;
  return now - d.owed < DOOR_ROOM_WAIT_MS;
}
// `arrive`: the room was asked for in the world (`room world`, msg.world), so it's taken though you didn't walk to it
function oneWorldRoom(s, r, fromLift = null, arrive = false) {
  if (ONE_WORLD.on || ONE_WORLD.entry) return true;   // no device opens the Room Stage for a drawn room (2026-12-08)
  if (!ONE_WORLD.entry) return false;
  return oneWorldTakes(r, s.inside, (zone) => (s.interiors || []).some((q) => q.zone === zone), false, { fromLift, arrive });
}
// The last `room_view` this page was sent, whoever took it: a lift car's (`lift` on it) is how a landing you step out
// onto from the Stage's ride knows where you came from (phase E).
let lastView = null;
let lastOut = null;   // the street tile you were last on and when (watchFoot), so a way in you typed is still a way in from the street (freelookTakeRoom)
const OW_WINDOW_MARGIN = 2;   // tiles: a building taken in GLASS is at least this far inside the view's window
// ⚠ THE BUILDING STAYS ON THE MAP, LESS THE STOREY YOU'RE ON (gl/context.js uCutA, the balcony's cut). Taking the
// whole model off left you in a lobby with no building over it, and the eye placed off the room's own sums, not the
// model's. Now the facade, the storeys over you and the doorway are the model's, and the rooms on this floor (drawn
// whole, gl/interiors.js) stand in the band the cut takes out of it: the building's tile, floor slab to ceiling.
// ⚠ A BUILDING ON SEVERAL TILES IS CUT ACROSS ALL OF THEM (phase E): the Solenne's 2 by 2 kept three tiles whole, so
// its lobby's far half stood inside its own model. The cut is the square round the building's footprint as the map
// records it (cutFootprint), which for a one-tile building is that tile, as it always was.
// ⚠ NOT FROM THE ROOMS' BOXES: rooms overhang their tiles all over the city (the hostel, Jolene's, Screw It), and a cut
// sized off them took the next building's storey too.
const CUT_SLAB_M = 0.15, CUT_TILE_REACH = 0.52;
// while the arrange mode looks down on the room from above, every storey over it goes too, not only its own
const CUT_ALL_ABOVE_M = 400, CUT_ARRANGE_REACH = 0.5;
function insideCut(s) {
  const I = s.inside, r = I?.room;
  if (!r || r.vessel) return null;   // a vessel's storey is cut out of her hull instead (owVesselTick)
  if (r.L?.spec?.yard) return null;   // a yard is the model's own (room-layout.js `yard`): nothing's cut out of it
  const M = r.M, k = M[6] || METRE, floorM = M[14] / k + (r.L.floor || 0), h = Number(r.L.spec?.h) || 3;
  const sunk = Number(r.L.spec?.pit?.depth) || 0;   // a pit's floor is below the room's, and the model's slab with it
  // ⚠ ON A FLIGHT THE BAND GOES WITH YOU. You're in the room the flight starts in until its far end, so climbing, your
  // head went up through the ceiling into the model's slab and the storey over it, uncut, and drew as a black block you
  // walked through (the Solenne's Residence 24, 2026-12-07). The ground under you (owFloorZ, a step's height) moves the
  // band by as much; off the flight it's 0 and the cut is the storey alone, so the floor above stays whole from the balcony.
  // ⚠ A WELL IN YOUR FLOOR LOOKS DOWN THROUGH THE MODEL. From the top of a flight the storey below was the model's, so
  // its slab lay across the stairwell as a grey board with the flight's treads poking up through it (Residence 24's
  // upstairs over its kitchen, 2026-12-07). With a well in the floor the band takes the storey below too; its rooms
  // are your building's, drawn whole. (As tall as that storey is: a low gallery over a tall one left the model's own
  // flight standing beside the room's.)
  const down1 = stairsOf(r.L.spec).find((o) => o.wall === 'floor'), low = down1 && (s.interiors || []).find((q) => q.zone === down1.to && q.gx === r.gx && q.gy === r.gy);
  const well = down1 ? Math.max(h, Number(low?.L.spec?.h) || 0) : 0;
  const g = r === I.groundOf ? Number(I.ground) || 0 : 0, up = Math.max(0, g), down = Math.min(0, g) - well;
  const f = cutFootprint(s.map, s.gx, s.gy, r.gx, r.gy);
  const tx = f.cx - s.gx, ty = f.cy - s.gy;
  // ⚠ AND A WELL IN YOUR CEILING LOOKS UP THROUGH IT. The storey over you was the model's until you crossed into it, so
  // climbing to the Penthouse's floor 30 you saw a bare slab for its ceiling, then its real one all at once; and from 30
  // the rail of 31's slab hung in the sky over the glass, its slab cut away from under it (2026-12-24). So the band
  // takes the storey over yours too, as crossing does. Not from the balcony, where you see that storey's front; and not
  // where the footprint isn't square, since the cut is and would take the next building's upper floor.
  const over = f.square && stairsOf(r.L.spec).find((o) => o.wall === 'ceiling'), v = over && s.freeCam.view(), at = v && roomUV(s, r, v.x, v.y);
  const above = at && at[1] > -WALL_T ? (s.interiors || []).find((q) => q.zone === over.to && q.gx === r.gx && q.gy === r.gy) : null;
  const top = Math.max(h + up, above ? h + (Number(above.L.spec?.h) || 3) : 0);
  // arranging, the cut also reaches past the footprint (CUT_ARRANGE_REACH): balconies and fire escapes hang off the
  // facade outside it and stood between the overhead camera and the room
  // a room that looks onto its own building's yard cuts only to its front wall, and the yard stays (spec.cut_front)
  const cf = r.L.spec?.cut_front, frame = cf >= 0 && !s.owArrange ? cutAhead(r.L, M, cf) : null;
  const at0 = frame ? { ...frame, x: frame.x + r.gx - s.gx, y: frame.y + r.gy - s.gy } : { x: tx, y: ty, rad: 0, half: 4, back: 4 };
  return { ...at0, z0: k * (floorM - sunk + down - CUT_SLAB_M), z1: k * (floorM + (s.owArrange ? up + CUT_ALL_ABOVE_M : top) + CUT_SLAB_M), tx, ty, reach: f.reach + (s.owArrange ? CUT_ARRANGE_REACH : 0) };
}
// A SUNKEN FLOOR, INSIDE: GLASS's ground is drawn at street level under every building, so a pit in the room you're
// in (spec.pit, the Cherry Pit's round one) was covered by it. The pit's square comes out of the ground as a hole
// (gl/floor.js uHole), in world tiles; the room's own floor is laid round the circle inside that square
// (gl/room-mesh.js), so the hole shows only the pit.
// A ROOM AT STREET LEVEL, the same way: its floor (or, a storey down, its ceiling) is at the ground's height, so the
// two fought for the picture, and from a few metres off the ground's shadows came up through the floor in patches and
// over the stairwell down (Golden Goose Gardens' Stands, 2026-11-23). Every room of the building you're in whose box
// touches street level comes out of the ground, yours first, then the nearest; then the wells in your room's floor and
// ceiling (stairsOf, wellBoxes). The renderer takes six holes (gl/floor.js MAX_HOLE), the pit first.
const GROUND_EPS = 0.02;   // tiles, about 36 cm: a room's floor or ceiling this near street level fights the ground
function insidePitHole(s) {
  const r = s.inside?.room;
  if (!r?.M || r.vessel || !r.L?.world || r.L.spec?.yard) return null;
  const rect = ([u0, u1, v0, v1]) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [u, v] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) {
      const t = roomPt(r.M, r.L.world(u, v, 0)), x = r.gx + t[0], y = r.gy + t[1];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return [x0, y0, x1, y1];
  };
  const q = r.L.spec?.pit, out = [];
  if (q && [q.u0, q.u1, q.v0, q.v1].every(Number.isFinite)) out.push(rect([q.u0, q.u1, q.v0, q.v1]));
  const atStreet = (x) => x?.box && x.gx === r.gx && x.gy === r.gy && x.box[4] <= GROUND_EPS && x.box[5] >= -GROUND_EPS;
  const mid = (x) => [(x.box[0] + x.box[2]) / 2, (x.box[1] + x.box[3]) / 2], [mx, my] = r.box ? mid(r) : [r.gx, r.gy];
  const street = (s.interiors || []).filter((x) => x !== r && atStreet(x)).sort((a, b) => Math.hypot(mid(a)[0] - mx, mid(a)[1] - my) - Math.hypot(mid(b)[0] - mx, mid(b)[1] - my));
  for (const x of atStreet(r) ? [r, ...street] : street) out.push(x.box.slice(0, 4));
  for (const o of stairsOf(r.L.spec)) if (o.wall === 'floor' || o.wall === 'ceiling') for (const b of wellBoxes(o)) out.push(rect(b));
  return out.length ? out : null;
}
// A building's footprint from the window's map: its facade tile [fx, fy] and every cell marked part of it (`po`, the
// facade's [x, y]; docs/proposals/multi-tile-buildings.md), as their middle and the half-width of the square round
// them, in absolute tiles. A tile with a door of its own that's still part of a bigger building (a ballpark's side
// gate) is cut with the whole of it. Exported for the gate.
export function cutFootprint(map, gx, gy, fx, fy) {
  const R = map ? (map.length - 1) / 2 : 0, own = map?.[fy - gy + R]?.[fx - gx + R]?.po;
  if (Array.isArray(own)) [fx, fy] = own;
  let x0 = fx, x1 = fx, y0 = fy, y1 = fy;
  for (let y = 0; y < (map?.length || 0); y++) for (let x = 0; x < (map[y]?.length || 0); x++) {
    const po = map[y][x]?.po;
    if (!Array.isArray(po) || po[0] !== fx || po[1] !== fy) continue;
    const ax = gx + x - R, ay = gy + y - R;
    x0 = Math.min(x0, ax); x1 = Math.max(x1, ax); y0 = Math.min(y0, ay); y1 = Math.max(y1, ay);
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, reach: Math.max(x1 - x0, y1 - y0) / 2 + CUT_TILE_REACH, square: x1 - x0 === y1 - y0 };
}
// ── ON A VESSEL (docs/proposals/echelon-decks.md, phase 2) ─────────────────────────────────────────────────────────
// Her rooms come with where each stands in her own frame (room-interiors.js placeOnVessel), and every frame they're put
// on her hull as GLASS draws it: her cell's heading and `sub` (she swings at anchor and sails), and the ride the hull
// is drawn with (seaRideAt), so they heave and pitch with her. Standing in one, you're carried with the floor: the spot
// under you in the room's frame is where it was, wherever the room went. Nothing's cut out of her: her model leaves out
// the glass and the decking of the rooms a frame draws (windshield.js drawYacht).
// ⚠ BEFORE ANYTHING READS A ROOM'S MATRIX THIS FRAME: the walk, the floor under you and the draw all read r.M.
//
// ⚠ BY WHOSE ROOMS THEY ARE, NEVER BY THE TILE. She's under way at up to 13 knots, off the tile she was sent on in seconds,
// so a room is hers (`ship`), and its tile is wherever she is now. Past the window's edge she's still somewhere, and her
// knot says where (glass/ships.js): anyone standing in her rooms goes on standing in them till the next window comes.
function vesselPose(s, id, now) {
  const q = shipOf(s.map, s.gx, s.gy, id), k = q || !id ? null : shipPose(id), p = q ? { x: q.x, y: q.y, hdg: q.c.heading || 0 } : k;
  if (!p) return null;
  const gx = Math.round(p.x), gy = Math.round(p.y);
  return { gx, gy, x: p.x - gx, y: p.y - gy, heading: p.hdg, ride: seaRideAt(p.x - s.gx, p.y - s.gy, p.hdg, now) };
}
// A room of hers made again (a lamp switched, a piece moved): put where the others are, or the next frame would take the
// jump from "pointing north on the tile she was sent on" for the ship moving, and carry you with it
function seatOnVessel(s, r) {
  const P = r.vessel && !r.place ? s.vesselPoses?.get(r.ship) : null;
  if (P) { r.gx = P.gx; r.gy = P.gy; placeOnVessel(r, P); }
}
function owVesselTick(s, now) {
  if (!s?.map || !windshieldLoaded()) return;
  sailShips(s.map, s.gx, s.gy);   // (the paint asks again, and gets the same: one clock a frame)
  deckCarry(s, now);
  if (!s.foot || !s.interiors?.length) return;
  let turned = false;
  for (const id of new Set(s.interiors.map((r) => (r.vessel && !r.place ? r.ship : null)))) {
    const dk = !!id && !!shipKnot(id)?.dk;
    if (id && dk !== shipsDark.has(id)) { if (dk) shipsDark.add(id); else shipsDark.delete(id); turned = true; }
  }
  if (turned) owRelight(s);
  const I = s.inside, fv = s.freeCam.view(), poses = new Map();
  for (const r of s.interiors) {
    if (!r.vessel || r.place) continue;
    if (!poses.has(r.ship)) poses.set(r.ship, vesselPose(s, r.ship, now));
    const P = poses.get(r.ship);
    if (!P) continue;
    const mine = I?.room === r && fv, uv = mine ? roomUV(s, r, fv.x, fv.y) : null;
    const was = uv ? roomPt(r.M, r.L.world(uv[0], uv[1], 0)) : null, x0 = r.gx, y0 = r.gy, b0 = r.bearing;
    r.gx = P.gx; r.gy = P.gy;
    placeOnVessel(r, P);
    if (was) {
      // ⚠ PUT, NOT WALKED (rebase, not carry): a carry is a step, and the walls it's held by are the room's as it stands
      // now, a frame on from where you still are. She turns you with her too, or the room swung round you as she came about.
      const now2 = roomPt(r.M, r.L.world(uv[0], uv[1], 0)), dh = turnTo(b0, r.bearing);
      s.freeCam.rebase(now2[0] + r.gx - was[0] - x0, now2[1] + r.gy - was[1] - y0);
      if (Math.abs(dh) > 1e-4) s.freeCam.aimAt(fv.yaw + dh, fv.pitch);
      I.gx = r.gx; I.gy = r.gy;
      if (I.sat) carrySat(I.sat, [x0 + was[0], y0 + was[1]], [now2[0] + r.gx, now2[1] + r.gy], dh);
    }
  }
  s.vesselPoses = poses;
}
// HER ROLL AND PITCH, inside her (glass/ship-lean.js): the camera's tipped with her by the ride her hull is drawn at, and
// her rooms so that they stand still on the picture under it, so it's the sea that tilts in her windows.
// ⚠ ONLY FOR THE PAINT. The walk, the walls, every pick and every label work with her level: the rooms are put back as
// soon as the frame's drawn, and gl/world.js is told the map, so where it says a point of a room is on the picture is
// where it is. Off with Settings, Motion, and capped, since past this it's a fall and not weather.
const LEAN_CAP = 7, LEAN_HOLD_MS = 4000;   // degrees; and how long after the last of a swell she still counts as in one
function owLean(s, now) {
  const I = s.inPic, P = I?.room?.vessel && !I.room.place && s.interiors ? s.vesselPoses?.get(I.room.ship) : null, v = P && s.freeCam.view();
  s.lean = null;
  if (!v || !P.ride || !owWorld() || prefersReducedMotion()) return;
  const cap = (a) => Math.max(-LEAN_CAP, Math.min(LEAN_CAP, a || 0)) * Math.PI / 180, roll = cap(P.ride.roll), pitch = cap(P.ride.pitch);
  if (Math.abs(roll) + Math.abs(pitch) > 1e-3) s.leanAt = now;
  if (s.leanAt == null || now - s.leanAt > LEAN_HOLD_MS) return;   // a flat calm
  s.lean = { at: [P.gx + P.x - s.gx, P.gy + P.y - s.gy], heading: P.heading, roll, pitch, k: viewLatFocal(1, null) / viewFocal(1, 1) };
}
// The camera the frame's drawn with, tipped with her, and her rooms with it
function owLeanCam(s, v) {
  s.flatCam = v;
  if (!s.lean || !v) { s.lean = null; return v; }
  const N = s.lean = leanWith(v, s.lean), at = (p) => { const m = N.at([p[0] - s.gx, p[1] - s.gy, p[2]]); return [m[0] + s.gx, m[1] + s.gy, m[2]]; };
  N.rooms = s.interiors.filter((q) => q.vessel && !q.place && q.ship === s.inPic.room.ship && q.M);
  for (const q of N.rooms) leanOnVessel(q, N.turn, at);
  return N.cam;
}
// your own body, which stands under your eye, and whoever's drawn by the street's crowd until their figure's built
const owLeanSelf = (s, b) => (b && s.lean?.by ? { ...b, x: b.x + s.lean.by[0], y: b.y + s.lean.by[1], z: (b.z || 0) + s.lean.by[2] } : b);
const owLeanFolk = (s, list) => (s.lean?.at && list?.length ? list.map((q) => { const p = s.lean.at([q.x - s.gx, q.y - s.gy, q.z || 0]); return { ...q, x: p[0] + s.gx, y: p[1] + s.gy, z: p[2] }; }) : list);
// The frame's drawn: her rooms level again, the camera your own, and the projection told how they were drawn
function owLeanBack(s) {
  const N = s.lean, W = owWorldMod && !(owWorldMod instanceof Promise) ? owWorldMod : null;
  if (N?.rooms) { for (const q of N.rooms) levelOnVessel(q); s.drawnCam = s.flatCam; }
  if (N?.map || s.leanTold) { W?.glInteriorLean(s.id, N?.map || null); s.leanTold = !!N?.map; }
}
// ⚠ AND WHATEVER YOU'RE SAT ON GOES WITH HER TOO: the seat's eye, your body on it and where you'd get up to are kept as
// places on the map, so without this you were left sitting in the water as she sailed out from under you
function carrySat(S, a, b, dh) {
  const c = Math.cos(dh * Math.PI / 180), k = Math.sin(dh * Math.PI / 180), go = (x, y) => { const dx = x - a[0], dy = y - a[1]; return [b[0] + dx * c - dy * k, b[1] + dx * k + dy * c]; };
  if (S.eye) { const p = go(S.eye[0], S.eye[1]); S.eye = [p[0], p[1], S.eye[2]]; }
  if (S.body) { [S.body.x, S.body.y] = go(S.body.x, S.body.y); S.body.hd += dh * Math.PI / 180; }
  if (S.from) { [S.from.x, S.from.y] = go(S.from.x, S.from.y); S.from.yaw += dh; }
}
// OUT ON HER DECK, or at the telescope up there: where you were on her last frame is where you are on her now, turned as
// she's turned. Off her (on the pier beside her, or up her ladder's foot) she goes and you don't. `s.onDeck` is her tile,
// which is the tile you're on (watchFoot).
function deckCarry(s, now) {
  const fv = !s.inside && s.freeCam.standing ? s.freeCam.view() : null;
  const q = fv ? shipsNear(s.map, s.gx, s.gy, s.gx + fv.x, s.gy + fv.y, 2)[0] : null;
  if (!q) { s.deckWas = null; s.onDeck = null; return; }
  const p = { id: q.c.kn?.id || '', x: q.x, y: q.y, h: q.c.heading || 0 }, W = s.deckWas?.id === p.id ? s.deckWas : p;
  s.deckWas = p;
  const ox = s.gx + fv.x - W.x, oy = s.gy + fv.y - W.y;
  if (yachtDeckEye(ox, oy, W.h, now) == null) { s.onDeck = null; return; }
  s.onDeck = { gx: q.gx, gy: q.gy };
  if (W === p) return;
  const dh = turnTo(W.h, p.h), a = dh * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  s.freeCam.rebase(p.x + ox * ca - oy * sa - (s.gx + fv.x), p.y + ox * sa + oy * ca - (s.gy + fv.y));
  if (Math.abs(dh) > 1e-4) s.freeCam.aimAt(fv.yaw + dh, fv.pitch);
}
// Where a point (tiles about the window's centre) is in a room's own frame: [u, v], by its matrix's inverse.
function roomUV(s, r, x, y) {
  const M = r.M, tx = s.gx + x - r.gx - M[12], ty = s.gy + y - r.gy - M[13], det = M[0] * M[9] - M[8] * M[1];
  if (!det) return null;
  const px = (tx * M[9] - M[8] * ty) / det, pz = (M[0] * ty - M[1] * tx) / det;
  const l = r.L.local([px, r.L.floor, pz]);
  return [l[0], l[1]];
}
// WHERE YOU'VE STOPPED IN THE ROOM, told to the server (oneworld-people.js settledAt has the rule). ⚠ The Room Stage used
// to send this and went on 2026-12-08, and until 2026-12-26 nothing did: other players stood you in the crowd, and nothing
// on the server knew which end of a room you were at. Not while a camera has been taken off your own eyes.
function owSettle(s, now) {
  const I = s.inside, r = I.room;
  if (!r?.M || !r.L || r.zone !== I.zone || s.film || s.cine || s.owArrange) return;
  const v = s.freeCam.view(), at = v && roomUV(s, r, v.x, v.y);
  if (!at) return;
  const a = v.yaw * Math.PI / 180, to = roomUV(s, r, v.x + Math.sin(a) * 0.05, v.y - Math.cos(a) * 0.05);
  const me = { zone: I.zone, at, yaw: to ? roomYaw(r.L, to[0] - at[0], to[1] - at[1]) : 0, seat: I.sat?.seat >= 0 ? I.sat.seat : null };
  if (!settledAt(s.settle || (s.settle = {}), me, now)) return;
  if (Object.keys(I).some((k) => k.endsWith('Cam') && I[k])) { s.settle.sent = null; return; }
  owRaw({ type: 'room_pos', zone: me.zone, at: at.map((x) => +x.toFixed(2)), yaw: +me.yaw.toFixed(3), seat: me.seat });
}
// Whether there's a ceiling over you inside: yes in any room but a roof deck (`open`), and not out on its balcony, which
// is in front of its front wall (v < 0). The renderer stops the rain on it as it does under a depot's roof.
function owRoofed(s) {
  const r = s.inside?.room;
  if (!r?.M || !r.L || r.L.spec?.open) return false;
  const v = s.freeCam.view(), at = v ? roomUV(s, r, v.x, v.y) : null;
  return !(at && at[1] < 0);
}
// The room you're in and the rooms a door or a stair joins to it, as boxes in the window's frame (tiles, about its
// centre): [cx, cy, z0, z1, ux, uy, hu, vx, vy, hv] each, u across the room and v into it. A roof deck has no box.
const OW_DRY_MAX = 6;
function owDryRooms(s) {
  const r0 = s.inside?.room;
  if (!r0?.M || !r0.L) return null;
  const byKey = new Map((s.interiors || []).map((r) => [r.key, r]));
  const keys = [r0.key, ...(r0.L.spec?.openings || []).filter((o) => o.to && (o.kind === 'stair' || o.kind === 'door')).map((o) => o.to)];
  const out = [];
  for (const k of keys) {
    const r = k === r0.key ? r0 : byKey.get(k);
    if (!r?.M || !r.L || r.L.spec?.open || out.length >= OW_DRY_MAX) continue;
    const M = r.M, ox = r.gx - s.gx, oy = r.gy - s.gy, sp = r.L.spec, w = sp.w || 4, d = sp.d || 5, h = sp.h || 2.6;
    const at = (u, v, y) => { const p = r.L.world(u, v, y); return [ox + M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], oy + M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]]; };
    const c = at(0, d / 2, 0), top = at(0, d / 2, h), eu = at(1, d / 2, 0), ev = at(0, d / 2 + 1, 0);
    const lu = Math.hypot(eu[0] - c[0], eu[1] - c[1]), lv = Math.hypot(ev[0] - c[0], ev[1] - c[1]);
    if (!(lu > 0 && lv > 0)) continue;
    out.push([c[0], c[1], Math.min(c[2], top[2]), Math.max(c[2], top[2]), (eu[0] - c[0]) / lu, (eu[1] - c[1]) / lu, lu * w / 2, (ev[0] - c[0]) / lv, (ev[1] - c[1]) / lv, lv * d / 2]);
  }
  return out.length ? out : null;
}
// THE CARD, INSIDE (phase B, oneworld-card.js): the piece of the room you're in that you face and can reach, by the
// Stage's own aim. Where you stand and a step ahead of you are taken into the room's frame (roomUV), so the room's
// turn on the map doesn't matter. Asked a few times a second, not every frame; off the moment you're back outside.
const OW_CARD_MS = 120, OW_AHEAD = 0.02;   // tiles: a step ahead, only its direction is used
const OW_HOLD_M = 0.4;   // a click holds the card on its piece until you've walked this far from where you clicked
const seatsOf = (r, piece) => (piece ? (r.L.seats || []).filter((q) => String(q.piece) === String(piece.id)) : []);
// the piece you'd face looking along `bearing` (degrees, the camera's sense), from where you stand
function facedAlong(s, r, v, bearing) {
  const y = bearing * Math.PI / 180;   // 0 north, clockwise (freecam.js), +y south
  const at = roomUV(s, r, v.x, v.y), ahead = roomUV(s, r, v.x + Math.sin(y) * OW_AHEAD, v.y - Math.cos(y) * OW_AHEAD);
  return facedPiece(r.L, s.inside.pieces, at, ahead);
}
const pieceById = (s, id) => (s.inside?.pieces || []).find((p) => String(p.id) === String(id)) || null;
// What you face from a seat, with the seat's own piece left out (its spot is under you, so it would always win):
// - a set you're looking straight at, near level, from anywhere in the room with nothing between: a set is watched from
//   across the room, so it's yours to switch on from wherever you sit (the felt between you and it is passed over);
// - else the room's aim from the seat's eye (room-layout.js roomAim);
// - else the middle of a piece near and dead ahead. ⚠ A big piece has its one station off to a side: a card table's is
//   by one corner of the felt, so from the chair across it the felt you were looking straight at was never found.
function satFaced(s, r, v, satId) {
  const y = (v.yaw || 0) * Math.PI / 180;
  const at = roomUV(s, r, v.x, v.y), ahead = roomUV(s, r, v.x + Math.sin(y) * OW_AHEAD, v.y - Math.cos(y) * OW_AHEAD);
  if (!at || !ahead) return null;
  const du = ahead[0] - at[0], dv = ahead[1] - at[1], n = Math.hypot(du, dv);
  if (!n) return null;
  const byId = new Map((s.inside.pieces || []).map((p) => [String(p.id), p]));
  const ok = (pid) => { const p = byId.get(String(pid)); return !!p && !p.annex && String(pid) !== String(satId); };
  const k = r.L.spec?.unit === 'ft' ? FT_PER_M : 1;
  // the best-faced piece of `list` within `reach` and `facing`, nearest and most dead ahead first
  const pick = (list, reach, least, sees = false) => {
    let best = null, score = Infinity;
    for (const q of list) {
      if (!ok(q.id)) continue;
      const pu = q.u - at[0], pv = q.v - at[1], d = Math.hypot(pu, pv), facing = d ? (pu * du + pv * dv) / (d * n) : 1;
      if (d > reach * k || facing < least || (sees && !roomSees(r.L, at, [q.u, q.v]))) continue;
      if (d * (2 - facing) < score) { score = d * (2 - facing); best = q.id; }
    }
    return best == null ? null : byId.get(String(best)) || null;
  };
  const placed = r.L.placed || [];
  const set = (v.pitch || 0) > SAT_SCREEN_PITCH ? pick(placed.filter((q) => q.arche === 'screen'), SAT_SCREEN_M, SAT_SCREEN_FACING, true) : null;
  if (set) return set;
  const id = roomAim(r.L, at, du / n, dv / n, ok);
  if (id != null) return byId.get(String(id)) || null;
  return pick(placed.filter((q) => q.arche !== 'screen'), SAT_FACE_M, SAT_FACING);
}
const SAT_FACE_M = 2.5, SAT_FACING = 0.8, SAT_SCREEN_M = 12, SAT_SCREEN_FACING = 0.93, SAT_SCREEN_PITCH = -0.3;
function owCardTick(s, now) {
  if (!s.inside) { streetCardTick(s, now); return; }
  const c = s.owCard;
  if (!c) return;
  if (now - (s.owCardAt || 0) < OW_CARD_MS) return;
  s.owCardAt = now;
  const v = s.freeCam.view(), I = s.inside, r = I.room;
  // at the chem bench (owChemOpen), in a MORPHEX (owMorphTick), arranging (owArrangeStart) and round a Cup (owCupOpen)
  // the mode is the controls, as the Stage hides its card while one of those is up
  // (nor while you're still in the vat you woke in: there's nothing to press till you're out of it)
  if (!v || !r || r.vatCam || s.owPipe || s.vatView || s.packCam || s.owChem || s.owMorph || s.owArrange || s.owCup || atEyepiece(s) || I.sat?.helm) { c.show(null); return; }
  // playing at the board: the card lay over your own back rank, and the strip has Get up on it (room-chess-hud.js)
  if (owChessSat(s) && s.owChessHud) { c.show(null); return; }
  // sat: the card is what you face from the seat (the set across the room, the felt in front of you), with the seat's
  // own Get up on 1 (oneworld-card.js); facing nothing, it's the seat's piece, as on the Stage
  if (I.sat) {
    const p = pieceById(s, I.sat.piece), desk = deskFaced(s, r, deskBeside(s, r, p), v);
    // ⚠ NEVER LEAVE THE GAME ON F: in a hand, Get up (keep seat) is 1 and the table's own controls have Leave, so the
    // card would have put cashing out on the key you press at everything
    const inHand = !!s.owPoker?.hud.seated();
    const noLeave = (a) => !(inHand && a.verb === 'leave');
    const mine = (p ? glassActs(p, seatsOf(r, p), { sat: true, you: I.you, pieces: I.pieces, desk }) : [GET_UP]).filter(noLeave);
    const f = !desk && !I.sat.lie && satFaced(s, r, v, I.sat.piece);
    if (f) {
      const there = glassActs(f, [], { tvOn: f.arche === 'screen' ? !!s.owTv?.on : null, keypad: I.keypad, you: I.you, pieces: I.pieces, sat: true })
        .filter((a) => a.verb !== 'stand' && a.verb !== 'sit' && a.verb !== 'lie' && noLeave(a));
      const up = mine.find((a) => a.verb === 'stand') || GET_UP;
      if (there.length) { c.show(f, [], { acts: [...there, up] }); return; }
    }
    c.show(p, seatsOf(r, p), { acts: mine });
    return;
  }
  // held by a click until you walk off from where you clicked
  if (I.held && Math.hypot(s.gx + v.x - I.held.at[0], s.gy + v.y - I.held.at[1]) > m2tf(OW_HOLD_M)) I.held = null;
  // in a lift car: its panel, a button for every floor it stops at, each the elevator's typed `floor <n>`
  // (the hologram, when it's up, is the panel: owLiftTick; the card's buttons only stand in while it loads)
  if (r.L.spec?.car && I.lift?.floors?.length && !s.owLift?.ui.on) {
    c.show({ id: 'lift:' + r.zone, name: I.lift.brand || 'Lift' }, [], { acts: I.lift.floors.map((f) => ({ verb: 'floor', label: f.n === I.lift.at ? `${f.label || 'Floor ' + f.n} (here)` : f.label || 'Floor ' + f.n, cmd: `floor ${f.n}` })) });
    return;
  }
  // stood near the Collapse's pipe mouth, the card stays on it, wherever you face and whoever's about (pipeNear)
  const nearPipe = !I.held && pipeNear(s, r);
  if (nearPipe) { c.show(nearPipe, seatsOf(r, nearPipe), { you: I.you, pieces: I.pieces }); return; }
  // somebody you face wins over the furniture round them, as on the Stage (oneworld-people.js facedPerson)
  if (!I.held) {
    const yw = (v.yaw || 0) * Math.PI / 180, a0 = roomUV(s, r, v.x, v.y), a1 = roomUV(s, r, v.x + Math.sin(yw) * OW_AHEAD, v.y - Math.cos(yw) * OW_AHEAD);
    const who = facedPerson(r.L, I.people, I.you, a0, a1);
    if (who) { c.show({ id: 'person:' + who.id, name: who.name, person: who }, [], { acts: personActs(who) }); return; }
  }
  if (!I.held && podiumFaced(s, r, v)) { c.show({ id: 'podium:' + r.zone, name: 'The computer' }, [], { acts: [{ verb: 'use', label: 'Use', cmd: 'use morphex' }] }); return; }
  if (!I.held && kioskFaced(s, r, v)) { c.show({ id: 'kiosk:' + r.zone, name: 'The screen' }, [], { acts: [{ verb: 'kiosk', label: 'Use' }] }); return; }
  let piece = I.held ? pieceById(s, I.held.piece) : facedAlong(s, r, v, v.yaw || 0);
  // ⚠ A PIECE BESIDE A LOCKED DOOR (the control panel by Cyd's front door on the Solenne's 24th) took F from the door
  // whichever you looked at. Both in reach, F goes to the one nearer the middle of the picture.
  if (piece && !I.held && (I.locks?.length || r.L.spec?.stairwell || (r.L.spec?.openings || []).some((o) => o.lift))) {
    const y = (v.yaw || 0) * Math.PI / 180, at = roomUV(s, r, v.x, v.y), ahead = roomUV(s, r, v.x + Math.sin(y) * OW_AHEAD, v.y - Math.cos(y) * OW_AHEAD);
    const lo = {}, so = {}, co = {}, lk = (at && ahead && facedLock(r.L, I.locks, at, ahead, lo)) || facedStairs(r.L, at, ahead, so) || owLiftFaced(r, at, ahead, co);
    lo.facing = so.facing ?? co.facing ?? lo.facing;
    if (lk) {
      const du = ahead[0] - at[0], dv = ahead[1] - at[1], n = Math.hypot(du, dv) || 1;
      let pf = -1;
      for (const t of [...(r.L.stations || []), ...(r.L.seats || [])]) {
        if (String(t.piece) !== String(piece.id)) continue;
        const pu = t.u - at[0], pv = t.v - at[1], d = Math.hypot(pu, pv);
        pf = Math.max(pf, d ? (pu * du + pv * dv) / (d * n) : 1);
      }
      if ((lo.facing ?? 0) > pf) piece = null;
    }
  }
  if (piece) { c.show(piece, seatsOf(r, piece), { tvOn: piece.arche === 'screen' ? !!s.owTv?.on : null, keypad: I.keypad, you: I.you, pieces: I.pieces, tickets: I.tickets }); return; }
  // nothing to hand: the door you're stood at and facing, or the one you just walked into (owDoorLets)
  const y = (v.yaw || 0) * Math.PI / 180, at = roomUV(s, r, v.x, v.y), ahead = roomUV(s, r, v.x + Math.sin(y) * OW_AHEAD, v.y - Math.cos(y) * OW_AHEAD);
  const bump = I.bumped && now - I.bumped.t < OW_BUMP_MS ? I.locks.find((q) => q.to === I.bumped.to) : null;
  const lf = {}, sf = {}, ways = bump ? null : facedStairs(r.L, at, ahead, sf);
  let k = bump || facedLock(r.L, I.locks.filter((q) => !q.wing && !q.stairs), at, ahead, lf) || owWingLockFaced(s, v, y);
  // a lift whose doors are shut: its call button, or that it's coming. With another door in reach, whichever you face
  const cf = {}, lift = bump ? null : owLiftFaced(r, at, ahead, cf);
  if (lift && cf.facing >= Math.max(k ? lf.facing ?? 0.8 : 0, ways ? sf.facing ?? 0 : 0)) { const q = liftCard(lift, liftLit(s, lift.to)); c.show(q.piece, [], { acts: q.acts }); return; }
  // the stairs door (spec.stairwell): a line for each way behind it. With another door in reach, whichever you face
  if (ways && (!k || (sf.facing ?? 0) >= (lf.facing ?? 0))) {
    c.show({ id: 'stairs:' + r.zone, name: r.L.spec.stairwell?.label || 'Stairs', stairs: ways, lock: I.locks.find((q) => q.stairs && q.locked) || null }, [], { acts: stairActs(ways, I.locks) });
    return;
  }
  // (a street door already parting for you has nothing on its card: you're on your way out)
  if (k?.glass) { const d = owStreetDoorOf(s, k.dir); if (d && owStreetDoorUp(s, d)) k = null; }
  c.show(k ? { id: 'lock:' + k.to, name: doorName(k), lock: k } : null, [], k ? { acts: lockActs(k) } : {});
}
const OW_BUMP_MS = 2500;
// ⚠ A WING'S DOORS ARE IN THE WING'S OWN PLAN (owLockTick lays them there), so faced through this room's openings the
// bedroom door off a flat's hall was never found: its card never came up and F couldn't open or shut it (2026-12-10).
function owWingLockFaced(s, v, y) {
  const I = s.inside, wz = I?.locks?.find((q) => q.wing)?.wing;
  const wr = wz && (s.interiors || []).find((q) => q.zone === wz && q.L);
  if (!wr) return null;
  const at = roomUV(s, wr, v.x, v.y), ahead = roomUV(s, wr, v.x + Math.sin(y) * OW_AHEAD, v.y - Math.cos(y) * OW_AHEAD);
  return facedLock(wr.L, I.locks.filter((q) => q.wing === wz), at, ahead);
}
// THE CARD, OUTSIDE: somebody on the street you're facing and close to, by name, with the lines a person has indoors
// (room-acts.js personActs). The figure is where GLASS drew them (streetActorSpots); the name is the server's `here`,
// which covers only the tile you're on, so a figure further off never gets one. A click holds it on them (streetClick).
const STREET_REACH_M = 3.5, STREET_FACING = 0.8;
const streetActs = (who) => (who.npc ? personActs({ name: who.n }) : [{ verb: 'look', label: 'Look', cmd: `look ${String(who.n).toLowerCase()}` }]);
// who's at a drawn spot, within reach of the eye, or null
function streetWho(s, v, q, reachM = STREET_REACH_M) {
  const who = q && s.here?.get(q.t);
  if (!who || Math.hypot(q.x - (s.gx + v.x), q.y - (s.gy + v.y)) > m2tf(reachM)) return null;
  return { ...who, x: q.x, y: q.y };
}
// the named person you'd face looking along `bearing` (degrees, the camera's sense)
function streetFaced(s, v, bearing) {
  if (!s.here?.size) return null;
  const y = bearing * Math.PI / 180, fx = Math.sin(y), fy = -Math.cos(y), ex = s.gx + v.x, ey = s.gy + v.y;
  let best = null, score = Infinity;
  for (const q of streetActorSpots()) {
    const who = streetWho(s, v, q);
    if (!who) continue;
    const dx = q.x - ex, dy = q.y - ey, d = Math.hypot(dx, dy), facing = d ? (dx * fx + dy * fy) / d : 1;
    if (facing < STREET_FACING) continue;
    const sc = d * (2 - facing);
    if (sc < score) { score = sc; best = who; }
  }
  return best;
}
function streetCardTick(s, now) {
  if (!s.owCard && !s.here?.size && !s.foot?.doors?.some((d) => d.locked)) return;
  if (now - (s.owCardAt || 0) < OW_CARD_MS) return;
  s.owCardAt = now;
  const v = s.freeCam.view();
  // held by a click until you walk off from where you clicked, or they walk out of reach
  if (s.streetHeld && (!v || Math.hypot(s.gx + v.x - s.streetHeld.at[0], s.gy + v.y - s.streetHeld.at[1]) > m2tf(OW_HOLD_M))) s.streetHeld = null;
  let who = null;
  if (v && !s.packCam) {
    if (s.streetHeld) who = streetWho(s, v, streetActorSpots().find((q) => q.t === s.streetHeld.t), s.streetHeld.reachM) || (s.streetHeld = null);
    if (!who) who = streetFaced(s, v, v.yaw || 0);
  }
  s.streetOn = who ? who.t : null;
  const lk = !who && v && !s.packCam ? streetLock(s) : null;
  if (!who && !lk) { s.owCard?.show(null); return; }
  if (!s.owCard) s.owCard = createOneWorldCard(s.root, (a, piece) => owAct(s, a, piece));
  if (lk) { s.owCard.show(lk.piece, [], { acts: lockActs(lk.k) }); return; }
  s.owCard.show({ id: 'street:' + who.t, name: who.n, street: who }, [], { acts: streetActs(who) });
}
// A LOCKED STREET DOOR'S CARD: stood at a building's locked front door (footDoorNear, F's own test), the card a locked
// door has inside (shared/room-locks.js lockActs): Unlock, and Hack where the lock can be hacked and isn't yours. The
// server says how the lock stands (plugins/freelook doorsWithLocks: locked, mine, hack); each line is the typed verb
// toward the building, which the door commands resolve to its front door. An open or unlocked door has no card: you
// walk in, or F does, as ever.
const STREET_TOWARD = { north: 'south', south: 'north', east: 'west', west: 'east' };
function streetLock(s) {
  const hit = footDoorNear(s), d = hit?.d, dir = d && STREET_TOWARD[d.edge];
  // (unlocked, only where the lock is yours to work: Open, and Lock as you leave)
  if (!d || hit.g.bay || !dir || !(d.locked || (d.mine && !footDoorUp(s, hit)))) return null;
  const k = { to: `${d.gx},${d.gy}`, dir, lock: true, locked: !!d.locked, open: false, yours: !!d.mine, pass: !!d.mine, hack: !!d.hack, noun: d.noun };
  return { k, piece: { id: `lock:street:${d.gx},${d.gy},${d.edge}`, name: d.place?.name || doorName(k), lock: k, streetDoor: { d, x: hit.px, y: hit.py } } };
}
// THE PROMPT (oneworld-prompt.js): light brackets round what F works on, the card's piece or person or the street door
// footDoor would take, with the key named the first few times. Where it is comes from the same places the card's
// choice does; it chooses nothing.
const DOOR_ACT = { verb: 'door', label: 'Open the door' }, DOOR_OUT_ACT = { verb: 'door', label: 'Open the door' };
const PROMPT_H_M = { piece: 0.75, person: 1.3, door: 1.1, drain: 0.1, button: 1.14 }, PROMPT_W_M = { piece: 0.8, person: 0.6, door: 1.0, drain: 0.9, button: 0.5 };
let promptMod = null;
function roomToTile(r, u, v) {
  const w = r.L.world?.(u, v, 0), M = r.M;
  return w && M ? [M[0] * w[0] + M[8] * w[2] + M[12] + r.gx, M[1] * w[0] + M[9] * w[2] + M[13] + r.gy] : null;
}
function promptTarget(s) {
  const c = s.owCard?.target?.(), I = s.inside, r = I?.room;
  // at a vending machine F is the button under the crosshair (onKey), not the card's first line; at no button, no prompt
  if (c?.act && isVendor(c.piece)) { const vh = !I?.sat && owVendAim(s); c.act = vh ? vh.act : null; }
  if (c?.act) {
    const p = c.piece;
    if (p.street) return { id: p.id, act: c.act, x: p.street.x, y: p.street.y, kind: 'person' };
    if (p.streetDoor) return { id: p.id, act: c.act, x: p.streetDoor.x, y: p.streetDoor.y, kind: 'door', src: p };
    if (!r?.L || I?.sat) return null;
    let uv = null, kind = 'piece';
    if (p.person) { uv = placePeople(r.L, I.people, I.you).find((q) => q.p.id === p.person.id)?.at; kind = 'person'; }
    else if (p.stairs) { uv = openingInside(r.L, p.stairs[0])?.at; kind = 'door'; }
    else if (p.liftCall) { uv = owCallSpot(r.L, liftCallAt(r.L, p.liftCall)); kind = 'button'; }
    else if (p.lock) { const o = (r.L.spec?.openings || []).find((q) => q.to === p.lock.to && q.dir); uv = o && openingInside(r.L, o)?.at; kind = 'door'; }
    else { const q = (r.L.placed || []).find((z) => String(z.id) === String(p.id)); uv = q && [q.u, q.v]; }
    const at = uv && roomToTile(r, uv[0], uv[1]);
    // (a vending machine's id carries the button, so the line changes as the crosshair moves along the row)
    const id = String(p.id) + (isVendor(p) ? ':' + (c.act.item || c.act.verb) : '');
    return at ? { id, act: c.act, x: at[0], y: at[1], kind, src: p } : null;
  }
  const sw = swimNear(s);
  if (sw) return { id: 'swim:' + I.zone, act: SWIM_ACT, x: sw[0], y: sw[1], kind: 'door' };
  // inside at the street door, shut: F opens it
  const out = I && owStreetDoorNear(s);
  if (out && (out.d.hold || 0) < performance.now()) return { id: 'doorout:' + out.d.gx + ',' + out.d.gy + ',' + out.d.edge, act: DOOR_OUT_ACT, x: out.px, y: out.py, kind: 'door', door: out.d };
  const hit = !I && footDoorNear(s);
  if (hit && !footDoorUp(s, hit)) return { id: 'door:' + hit.d.gx + ',' + hit.d.gy + ',' + hit.d.edge, act: DOOR_ACT, x: hit.px, y: hit.py, kind: 'door', door: hit.d };
  const lad = !I && ladderNear(s);
  if (lad) return { id: 'ladder:' + lad.gx + ',' + lad.gy, act: LADDER_ACT, x: lad.x, y: lad.y, kind: 'door' };
  const pk = !I && craftNear(s);
  if (pk && s.rideShot) return null;
  if (pk) needPackLook(s);   // what you're wearing, in hand by the time H's pressed (rideSelf)
  if (pk) return { id: 'mount:' + pk.id, act: craftAct(pk), x: pk.x, y: pk.y, kind: 'door' };
  const dr = !I && !s.foot?.drainOpen && drainNear(s);
  if (dr) return { id: 'drain:' + dr.x + ',' + dr.y, act: DRAIN_ACT, x: dr.x, y: dr.y, kind: 'drain' };
  return null;
}
// ── GOING THROUGH THE GROUND ─────────────────────────────────────────────────────
// On a tile with scavenging layers (the server's `scavenge_here`, plugins/scavenging), with nothing else to use,
// X sends the typed `scavenge` (the server digs if you carry a shovel for ground with something in it), and X
// again stops; it has its own key so it never fights F's prompt. A find is dealt like a pack card (scavenge-panel.js).
let scavHere = { zoneId: null, can: false };
globalThis.addEventListener?.('scavenge:here', (e) => { scavHere = e.detail || scavHere; });
function scavNear(s) {
  if (!scavHere.can || s.inside?.sat || (s.foot?.lift || 0) > 0.05) return null;
  const zone = s.inside ? s.inside.zone : state.currentZone;
  if (zone && zone !== scavHere.zoneId) return null;
  const v = s.freeCam.view();
  if (!v) return null;
  const yaw = (v.yaw || 0) * Math.PI / 180, step = m2tf(0.9);
  return [s.gx + v.x + Math.sin(yaw) * step, s.gy + v.y - Math.cos(yaw) * step];
}
// ── IN OFF THE END OF A BOAT'S DECK ──────────────────────────────────────────────
// A vessel's swim platform (the room's spec.swim, from plugins/swimming `flags.swim_off`): within reach of the end of its
// deck (the room's back wall), F says Swim and sends the typed `swim`. The server decides and moves you into the water;
// `embark` brings you back up her swim ladder.
const SWIM_ACT = { verb: 'swim', label: 'Swim' };
const SWIM_REACH_M = 1.8;
function swimNear(s) {
  const I = s.inside, r = I?.room, v = s.freeCam.view();
  if (!r?.L?.spec?.swim || I.sat || !v) return null;
  const p = roomUV(s, r, v.x, v.y);
  if (!p || r.L.d - p[1] > SWIM_REACH_M) return null;
  return roomToTile(r, p[0], r.L.d - 0.2);
}
// ── A WAY DOWN INTO THE UNDER ────────────────────────────────────────────────
//
// A street tile with a `down` exit into the sewer (plugins/freelook drainsNear) has its manhole drawn at the tile's
// middle (windshield.js, kind 3 in gl/ground.js lidMark). Stood over it, F pushes the lid off the shaft, with its
// grind and clank (shared/drain-sfx.js), and once it's off the ordinary `down` takes you below. The server decides:
// the move is the typed verb, and a refusal leaves you on the street with the lid open a moment.
const DRAIN_ACT = { verb: 'down', label: 'Go down' };
const DRAIN_REACH_M = 2.2, DRAIN_OPEN_S = 1.1, DRAIN_SHUT_S = 4;
function drainNear(s) {
  const fv = s.foot && !s.inside && s.freeCam.view();
  if (!fv || !s.foot.drains?.length || (s.foot.lift || 0) > 0.05) return null;
  const ax = s.gx + fv.x, ay = s.gy + fv.y, reach = m2tf(DRAIN_REACH_M);
  let best = null, bd = reach;
  for (const q of s.foot.drains) { const d = Math.hypot(q.x - ax, q.y - ay); if (d < bd) { bd = d; best = q; } }
  return best;
}
// THE WAY DOWN, IN THIRD PERSON (drainShot): F stood by the manhole takes the camera off you. You step up to the lid,
// go down on your haunches, heave it out of its seat and drag it aside (actor3d liftLid), step over the hole and climb
// down the shaft hand over hand (climbDown) till the street closes over your head, and only then does the ordinary
// `down` go. The camera stands off your shoulder for the lift and rises to look down the shaft as you go. Walking is
// held while it plays (footBlock); Escape cuts straight to the move. The server still decides: a refusal leaves you on
// the street with the lid open a moment.
const DRAIN_LIFT_S = 2.4, DRAIN_LID_AT = [0.9, 2.0], DRAIN_STEP_S = 0.55, DRAIN_CLIMB_S = 2.6, DRAIN_DROP_M = 2.3;
const DRAIN_STAND_M = 0.62;   // you crouch this far short of the lid's middle, and the lid goes off to your right
const DRAIN_GO_AT = DRAIN_LIFT_S + DRAIN_STEP_S + DRAIN_CLIMB_S;
function footDrain(s) {
  const f = s.foot, q = drainNear(s), v = s.freeCam.view();
  if (!f || !q || !v || f.pending || f.drainOpen) return false;
  const now = performance.now();
  // facing the lid from where you stand (or your own facing, stood right on it)
  const dx = q.x - (s.gx + v.x), dy = q.y - (s.gy + v.y);
  const yaw0 = Math.hypot(dx, dy) > m2tf(0.15) ? Math.atan2(dx, -dy) * 180 / Math.PI : v.yaw || 0;
  f.drainOpen = { x: q.x, y: q.y, t0: now, sent: false };
  s.drainShot = { x: q.x, y: q.y, t0: now, yaw0, side: Math.random() < 0.5 ? -1 : 1, from: [s.gx + v.x, s.gy + v.y], cam: null, t: 0 };
  needPackLook(s);
  // the grind and clank, timed to the heave
  setTimeout(() => import('../../../shared/drain-sfx.js').then((m) => globalThis.AudioEngine?.playSfx?.(m.drainLid({ dur: DRAIN_LID_AT[1] - DRAIN_LID_AT[0], seed: (q.x * 73 + q.y * 149) >>> 0 }), 1)).catch(() => {}), DRAIN_LID_AT[0] * 1000);
  return true;
}
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st?.drainShot) st.drainShot.skip = true; });
// the shot's own clock: Escape jumps it to the move
function drainT(s, now) { const D = s.drainShot; return D ? (D.skip ? Math.max(DRAIN_GO_AT, (now - D.t0) / 1000) : (now - D.t0) / 1000) : 0; }
// where you are in it: the spot you crouch at, then over the hole and down it
function drainPlace(s, now) {
  const D = s.drainShot, T = drainT(s, now), F = D.yaw0 * Math.PI / 180, fx = Math.sin(F), fy = -Math.cos(F);
  const crouch = [D.x - fx * m2tf(DRAIN_STAND_M), D.y - fy * m2tf(DRAIN_STAND_M)];
  // the walk up to the crouch spot over the first beat, and the step over the hole after the lift
  const kIn = Math.min(1, T / 0.45), kOver = Math.max(0, Math.min(1, (T - DRAIN_LIFT_S) / DRAIN_STEP_S));
  const sIn = kIn * kIn * (3 - 2 * kIn), sOver = kOver * kOver * (3 - 2 * kOver);
  const x0 = D.from[0] + (crouch[0] - D.from[0]) * sIn, y0 = D.from[1] + (crouch[1] - D.from[1]) * sIn;
  const climb = Math.max(0, Math.min(1, (T - DRAIN_LIFT_S - DRAIN_STEP_S) / DRAIN_CLIMB_S));
  return { T, F, fx, fy, x: x0 + (D.x - x0) * sOver, y: y0 + (D.y - y0) * sOver, drop: m2tf(DRAIN_DROP_M) * climb * (0.85 + 0.15 * climb), climb };
}
function drainViewNow(s, now) {
  const D = s.drainShot, v = s.freeCam.view();
  if (!D || !v || s.inside || !s.foot) return null;
  const P = drainPlace(s, now), dt = D.t ? Math.min(0.1, (now - D.t) / 1000) : 1;
  D.t = now;
  const ground = Math.max(0, v.z - FPS_EYE * (s.foot.eyeK ?? 1)), rx = Math.cos(P.F), ry = Math.sin(P.F);
  // off your shoulder for the lift, then up and over the hole to look down it after you
  const down = P.T > DRAIN_LIFT_S ? Math.min(1, (P.T - DRAIN_LIFT_S) / 1.2) : 0;
  const back = m2tf(2.8 - 1.3 * down), sd = m2tf(1.5 - 0.9 * down) * D.side, up = m2tf(1.1 + 1.6 * down);
  const ox = D.x - s.gx, oy = D.y - s.gy;
  const want = { x: ox - P.fx * back + rx * sd, y: oy - P.fy * back + ry * sd, z: ground + up, lens: 0.9 - 0.08 * down };
  const cx = ox, cy = oy, cz = ground + m2tf(0.8);
  const dx = want.x - cx, dy = want.y - cy, dz = want.z - cz, L = Math.hypot(dx, dy, dz) || 1;
  const hit = reachFrom(s, cx, cy, cz, dx / L, dy / L, dz / L, L);
  if (Number.isFinite(hit)) { const k = Math.max(m2tf(0.6), hit - m2tf(0.25)) / L; want.x = cx + dx * k; want.y = cy + dy * k; want.z = cz + dz * k; }
  if (!D.cam) D.cam = { x: v.x, y: v.y, z: v.z, lens: 1 };   // from your eyes out to the shot
  const C = D.cam, k = 1 - Math.exp(-dt * 3.2);
  for (const n of ['x', 'y', 'z', 'lens']) C[n] += (want[n] - C[n]) * k;
  // on you as you work the lid, then down the shaft after your head
  const aimZ = ground + m2tf(0.7 - 0.9 * down) - P.drop * 0.6;
  const ax = (P.x - s.gx) + P.fx * m2tf(0.3 * (1 - down)), ay = (P.y - s.gy) + P.fy * m2tf(0.3 * (1 - down));
  const lx = ax - C.x, ly = ay - C.y, lz = aimZ - C.z;
  return { ...v, x: C.x, y: C.y, z: C.z, yaw: Math.atan2(lx, -ly) * 180 / Math.PI, pitch: Math.atan2(lz, Math.hypot(lx, ly)), roll: -0.05 * D.side * (1 - down), fov: (v.fov || 1) * C.lens };
}
// you, for the shot: walking up, on your haunches at the lid, stepping over, and down the ladder
function drainSelf(s, now) {
  const D = s.drainShot, v = s.freeCam.view(), look = selfLookNow(s);
  if (!D || !v || !look) return null;
  const P = drainPlace(s, now), ground = Math.max(0, v.z - FPS_EYE * (s.foot.eyeK ?? 1));
  if (P.climb >= 1) return null;
  const T = P.T, hd = Math.atan2(P.fy, P.fx);
  let clip = 'idle', ph = 0, face = hd;
  if (T < 0.45) { clip = 'walk'; ph = (T / (CLIP_DUR_S.walk || 1.1)) % 1; }
  else if (T < DRAIN_LIFT_S) { clip = 'liftLid'; ph = Math.min(0.999, (T - 0.45) / (DRAIN_LIFT_S - 0.45)); }
  else if (T < DRAIN_LIFT_S + DRAIN_STEP_S) { clip = 'walk'; ph = ((T - DRAIN_LIFT_S) / (CLIP_DUR_S.walk || 1.1)) % 1; }
  else {
    // turned round to face the ladder on the shaft's far wall, so you go down it backwards, as anyone does
    clip = 'climbDown'; face = hd + Math.PI; ph = ((T - DRAIN_LIFT_S - DRAIN_STEP_S) / (CLIP_DUR_S.climbDown || 1.3)) % 1;
  }
  return { x: P.x, y: P.y, z: ground - P.drop, hd: face, o: look.o, k: look.k, clip, ph, gd: 0 };
}
// The drains the frame stamps, each with how far its lid is off (0 shut): the one being heaved comes off as the lift
// clip drags it, then `down` goes once you're down the shaft; one the server didn't take you down slides back.
function drainLids(s, now) {
  const f = s.foot, list = f?.drains;
  if (!list?.length) return null;
  const o = f.drainOpen;
  let open = 0;
  if (o) {
    const t = s.drainShot ? drainT(s, now) : (now - o.t0) / 1000;
    if (t >= DRAIN_GO_AT && !o.sent) {
      o.sent = true; o.sentAt = now;
      // the server has to have you on the drain's own tile for its `down`
      f.onMove(`footstep ${o.x} ${o.y}`);
      f.onMove('down');
    }
    // still here a moment after the move went: refused, so you're back on the street and the lid goes back
    if (o.sent && s.drainShot && now - o.sentAt > 1500) s.drainShot = null;
    const back = o.sent ? (now - o.sentAt) / 1000 - DRAIN_SHUT_S : -1;
    if (back > DRAIN_OPEN_S) { f.drainOpen = null; s.drainShot = null; }
    else {
      const k = back > 0 ? 1 - back / DRAIN_OPEN_S : (t - DRAIN_LID_AT[0]) / (DRAIN_LID_AT[1] - DRAIN_LID_AT[0]);
      // a shove, a drag, a last push: it sticks in its seat and then goes
      open = k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k);
    }
  }
  return list.map((q) => ({ x: q.x, y: q.y, open: o && o.x === q.x && o.y === q.y ? open : 0 }));
}
// AT THE FOOT OF A DOCKED SHIP'S LADDER, on the pier: "H to board" walks you up it at a walk's own pace (footClimbTick),
// and at her rail the step aboard goes as it does when you walk up it yourself (watchFoot). A walking key takes it back.
const LADDER_ACT = { verb: 'board', label: 'Board' };
function ladderNear(s) {
  const fv = s.foot && !s.inside && s.freeCam.view();
  if (!fv) return null;
  const ax = s.gx + fv.x, ay = s.gy + fv.y, L = ladderAt(s, ax, ay);
  if (!L || L.k < 0.7 || L.k > 1.6 || Math.abs(L.across) > L.half * 3) return null;
  return { gx: L.gx, gy: L.gy, x: L.x + L.G.foot[0], y: L.y + L.G.foot[1] };
}
function footBoard(s) {
  const f = s.foot, L = ladderNear(s);
  if (!f || !L || f.pending) return false;
  f.climb = { gx: L.gx, gy: L.gy, t: performance.now() };
  return true;
}
const CLIMB_MAX_MS = 15000;   // a climb that hasn't got you there by now isn't going to
function footClimbTick(s, now, dt) {
  const f = s.foot, C = f?.climb;
  if (!C) return;
  const v = s.freeCam.view(), q = v && s.map ? shipAt(s.map, s.gx, s.gy, C.gx, C.gy) : null, G = q?.c.gw && !q.c.wake ? yachtGangway(q.c.heading, q.c.gw) : null;
  if (!G?.abeam || s.inside || f.pending || s.hold || now - C.t > CLIMB_MAX_MS || s.freeCam.heldKeys?.().length) { f.climb = null; return; }
  const ax = s.gx + v.x, ay = s.gy + v.y, L = ladderAt(s, ax, ay);
  // to its foot first, square to it, then up the middle to her rail
  const to = L && L.k < 0.99 && L.on ? G.top : G.foot, dx = q.x + to[0] - ax, dy = q.y + to[1] - ay, D = Math.hypot(dx, dy);
  // (at the foot and not on a tread yet: on up it, or it would stand there)
  const up = to === G.foot && D < 0.02, ux = up ? q.x + G.top[0] - ax : dx, uy = up ? q.y + G.top[1] - ay : dy, U = Math.hypot(ux, uy);
  if (U < 1e-5) { f.climb = null; return; }
  const n = Math.min(U, OW_GLIDE_TPS * dt);
  s.freeCam.rebase(ux / U * n, uy / U * n);
}
// BESIDE A HOVER CAR OR BIKE PARKED ON THE STREET (plugins/flight parkedCraftNear: a contact with `parked`, and `board`
// when you may climb in, yours or unlocked): "H to get on" sends the typed `embark <id>`, and the cockpit opens over the
// street as it does when you type it. The server decides. Reach is from her middle, so a car's is longer.
const MOUNT_ACT = { verb: 'embark', label: 'Get on' }, ENTER_ACT = { verb: 'embark', label: 'Get in' };
const craftAct = (c) => (isHoverBike(c?.cls) ? MOUNT_ACT : ENTER_ACT);
function craftNear(s) {
  const fv = s.foot && !s.inside && !s.foot.pending && s.contacts?.size && s.freeCam.view();
  if (!fv) return null;
  const ax = s.gx + fv.x, ay = s.gy + fv.y;
  let best = null, bd = Infinity;
  for (const c of s.contacts.raw) {
    if (!c?.parked || !c.board) continue;
    const d = Math.hypot(c.x - ax, c.y - ay);
    // (a truck, a racer or a boat somebody's left is longer than a car)
    if (d < m2tf(isHoverBike(c.cls) ? 3.2 : isHoverCraft(c.cls) ? 4 : 5.5) && d < bd) { bd = d; best = c; }
  }
  return best;
}
function footMount(s) {
  const c = craftNear(s), v = s.freeCam.view();
  if (!c) return false;
  if (s.rideShot) return true;
  const send = () => import('../net.js').then((n) => n.sendCmd(c.board)).catch(() => {});
  if (!v || !isHoverCraft(c.cls) || !selfLookNow(s) || !closeUpReady(s) || calmRide()) { needPackLook(s); send(); return true; }   // nobody to draw yet, or nothing you're seen getting into: straight in
  s.rideShot = { ...rideShot(c, [s.gx + v.x, s.gy + v.y], 'on', performance.now()), send };
  return true;
}
// GOING UNDER, SEEN (trip-space.js). A dissociative takes effect and the camera comes out of the back of your head and up,
// and you watch yourself go down. Then the picture stops, and `then` has it: that last frame is the room you spend the
// rest of the drug looking back at. `freelookRise` is the other end: your eyes open on the floor, and you get up.
//
// It's drawn as getting on a machine is (rideShot): a camera, and you, as plain data the street's worker takes.
const GONE = { down: 2.6, hold: 0.8, up: 2.6, wait: 1500 };
/** False when there's nothing to show it on, and `then` isn't called. */
export function freelookGone(then) {
  const s = st, v = s?.foot && !s.warm && s.freeCam.view();
  if (!v || calmRide() || freelookVeiled() || s.photoCam) return false;
  s.freeCam.releaseAll?.();
  s.packCam = null;
  s.goneShot = { yaw: v.yaw, side: Math.random() < 0.5 ? -1 : 1, asked: performance.now(), t0: null, then, cam: null, t: 0, due: false, done: false };
  needPackLook(s);
  return true;
}
function goneOver(s) {
  const G = s.goneShot;
  G.due = false; G.done = true;
  const { then } = G; G.then = null;
  try { then?.(); } catch (e) { console.warn('[freelook] going under:', e.message); }
}
/** Back. `seen` plays your eyes opening on the floor; without it you're just stood there again. */
export function freelookRise(seen = true) {
  const s = st;
  if (!s?.foot) return;
  s.goneShot = seen && !calmRide() ? { up: true, t0: performance.now() + 900, side: s.goneShot?.side || 1, yaw: s.freeCam.view()?.yaw || 0 } : null;
}
// Seconds in. It waits for there to be a you to draw, and goes on without one if there isn't in a second and a half.
function goneT(s, now) {
  const G = s.goneShot;
  if (G.up) { const t = Math.max(0, (now - G.t0) / 1000); if (t >= GONE.up) s.goneShot = null; return t; }
  if (G.t0 == null) {
    // (a moment for the worker to have had this look of you: what it last said may have been of the headless one)
    if (!selfLookNow(s) || !closeUpReady(s) || now - G.asked < 150) { needPackLook(s); if (now - G.asked > GONE.wait) G.due = !G.done; return 0; }
    G.t0 = G.last = now; G.T = 0; G.n = footPainted(s.id);
  }
  // its own clock, which only runs while the street's being painted: the first time you're drawn the graphics driver can
  // take seconds over your body, and on the wall's clock you'd be down before the picture moved
  const n = footPainted(s.id);
  if (!s.offThread || n !== G.n) { G.T += Math.min(0.1, (now - G.last) / 1000); G.n = n; G.last = now; }
  const t = G.T;
  if (t > GONE.down + GONE.hold && !G.done) G.due = true;
  return t;
}
function goneViewNow(s, now) {
  const v = s.freeCam.view(), T = v ? goneT(s, now) : 0, G = s.goneShot;
  if (!G || !v) return null;
  const ground = feetZ(s, v), ez = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
  if (G.up) {
    if (s.extView) return null;   // you walk behind yourself: you're seen to get up instead (goneSelf)
    // on your side on the floor, then up on an elbow, then up
    const sat = !!s.inside?.sat, k = 0.32 * ez(T / 0.9) + 0.68 * ez((T - 0.9) / (GONE.up - 0.9)), low = sat ? 0.62 : 0.16;
    return { ...v, z: ground + (v.z - ground) * (low + (1 - low) * k), pitch: (v.pitch || 0) + (1 - k) * 0.35, roll: (1 - k) * (sat ? 0.3 : 0.95) * G.side };
  }
  if (G.t0 == null) return null;
  const F = G.yaw * Math.PI / 180, fx = Math.sin(F), fy = -Math.cos(F), rx = Math.cos(F), ry = Math.sin(F);
  const out = ez(T / 1.7), back = m2tf(2.3), sd = m2tf(1.35) * G.side, dt = G.t ? Math.min(0.1, (now - G.t) / 1000) : 1;
  G.t = now;
  const cz = ground + m2tf(1.25 - 0.85 * ez((T - 0.5) / 1.6)), top = ground + m2tf(1.55 + 0.75 * ez(T / 3.2));
  const want = { x: v.x + (rx * sd - fx * back) * out, y: v.y + (ry * sd - fy * back) * out, z: v.z + (top - v.z) * out };
  const dx = want.x - v.x, dy = want.y - v.y, dz = want.z - cz, L = Math.hypot(dx, dy, dz) || 1, room = s.inside?.room;
  // never the other side of a wall, nor through the ceiling
  const hit = room ? roomReach(s, room, v.x, v.y, cz, dx / L, dy / L, dz / L, L) : reachFrom(s, v.x, v.y, cz, dx / L, dy / L, dz / L, L);
  if (Number.isFinite(hit) && out > 0.05) { const k = Math.max(m2tf(0.5), hit - m2tf(0.25)) / L; if (k < 1) { want.x = v.x + dx * k; want.y = v.y + dy * k; want.z = cz + dz * k; } }
  if (!G.cam) G.cam = { x: v.x, y: v.y, z: v.z };
  const k = 1 - Math.exp(-dt * 5);
  for (const n of ['x', 'y', 'z']) G.cam[n] += (want[n] - G.cam[n]) * k;
  const C = G.cam, ax = v.x + fx * m2tf(0.35), ay = v.y + fy * m2tf(0.35), lx = ax - C.x, ly = ay - C.y, lz = cz - C.z;
  // from the way you were looking round to you, as it comes out
  const yaw = Math.atan2(lx, -ly) * 180 / Math.PI, turn = ((yaw - G.yaw + 540) % 360) - 180, see = ez(T / 0.9);
  return { ...v, ...C, yaw: G.yaw + turn * see, pitch: (v.pitch || 0) + (Math.atan2(lz, Math.hypot(lx, ly)) - (v.pitch || 0)) * see, roll: 0.05 * G.side * out };
}
// you: down, and then lying there
function goneSelf(s, now) {
  const G = s.goneShot, v = s.freeCam.view(), look = selfLookNow(s);
  if (!G || !v || !look || (G.up && !s.extView)) return null;
  // from behind your own eyes the head's cut away, as extSelf's is. You're there from the first frame, so your look's built
  const o = (look.ext ??= { ...look.o, hd: { ...look.o.hd, noHead: FP_BODY.cut, cutNear: EXT_HEAD_CLEAR } });
  const T = G.t0 == null ? 0 : G.up ? Math.max(0, (now - G.t0) / 1000) : G.T, sat = s.inside?.sat?.body, F = G.yaw * Math.PI / 180;
  if (sat) return { ...sat, o, k: look.k, clip: 'sit', hdClip: G.up ? null : 'sitGone', hdPh: (now / 11000) % 1, gd: 0 };
  const rec = { x: s.gx + v.x, y: s.gy + v.y, z: feetZ(s, v), hd: Math.atan2(-Math.cos(F), Math.sin(F)), o, k: look.k, gd: 0 };
  if (G.up) { const p = Math.min(0.999, T / GONE.up); return { ...rec, clip: 'die', ph: 0.999 * (1 - p), hdClip: 'getUp', hdPh: p }; }
  if (T < GONE.down) { const p = T / GONE.down * 0.999; return { ...rec, clip: 'die', ph: p, hdClip: 'slumpDown', hdPh: p }; }
  return { ...rec, clip: 'die', ph: 0.999, hdClip: 'goneFloor', hdPh: ((T - GONE.down) / 10) % 1 };
}
// GETTING ON AND OFF, SEEN (ride-shot.js): F beside a parked hover craft plays you swinging on or getting in, and the
// typed `embark` goes as you settle, so the cockpit opens on the end of it (board-cover.js carries the last frame over).
// A refusal, or a server that says nothing, puts you back on your feet where you stood.
const RIDE_WAIT_MS = 1800;
const calmRide = () => { try { return document.documentElement.getAttribute('data-motion') === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
// Whether whoever draws the street has the close-up figure's programs yet, which take some seconds after the page loads:
// only that figure has the moves (gl/actors.js sizeOf). The worker says when it has (foot-worker.js `figure`).
const closeUpReady = (s) => (s.offThread ? !!globalThis.__footFigure : streetHdStats.ready && streetHdStats.self !== false);
function rideNow(s, now) {
  const S = s.rideShot;
  if (!S) return 0;
  // getting off starts when there's a street to see it on, and you to see
  if (S.t0 == null) {
    if (freelookVeiled() || !s.glReady && !s.offThread) return 0;
    if (!selfLookNow(s) || !closeUpReady(s)) { S.waited ??= now; needPackLook(s); if (now - S.waited > 1500) s.rideShot = null; return 0; }
    S.t0 = now;
  }
  const t = rideT(S, now);
  if (S.dir === 'on') {
    if (t >= S.sendAt && !S.sent) { S.sent = now; S.send(); }
    if (S.sent && now - S.sent > RIDE_WAIT_MS + (S.end - S.sendAt) * 1000) s.rideShot = null;
  } else if (t >= S.end || (t > S.dur * 0.85 && s.freeCam.heldKeys?.().length)) s.rideShot = null;
  return t;
}
const rideGround = (s) => { const v = s.freeCam.view(); return Math.max(0, (v?.z || 0) - FPS_EYE * (s.foot?.eyeK ?? 1)); };
function rideViewNow(s, now) {
  const t = rideNow(s, now), S = s.rideShot, v = s.freeCam.view();
  if (!S || !v || s.inside || !s.foot) return null;
  // home is the camera you walk with: behind you if that's how you play, or your own eyes
  const own = (s.extView && extViewNow(s, now)) || v, ground = rideGround(s);
  const c = rideCamera(S, t, { ...own, x: s.gx + own.x, y: s.gy + own.y }, ground);
  const mx = S.mid[0] - s.gx, my = S.mid[1] - s.gy, mz = ground + m2tf(1), dx = c.x - s.gx - mx, dy = c.y - s.gy - my, dz = c.z - mz, L = Math.hypot(dx, dy, dz) || 1;
  // never with a wall between it and the machine
  const hit = reachFrom(s, mx, my, mz, dx / L, dy / L, dz / L, L), k = Number.isFinite(hit) ? Math.max(m2tf(1.2), hit - m2tf(0.25)) / L : 1;
  return { ...v, ...c, x: mx + dx * Math.min(1, k), y: my + dy * Math.min(1, k), z: mz + dz * Math.min(1, k) };
}
function rideSelf(s, now) {
  const S = s.rideShot, look = selfLookNow(s);
  if (!S || !look || s.inside || S.inHead) return null;
  const P = ridePlace(S, S.t0 == null ? 0 : rideT(S, now));
  return { x: P.x, y: P.y, z: rideGround(s), hd: P.hd, o: look.o, k: look.k, clip: P.clip, ph: P.ph, gd: P.gd };
}
// the car's door on your side, swung by the shot on the one you're getting into
function rideDoor(s, now, list) {
  const S = s.rideShot;
  if (!S || S.bike || !list) return list;
  const door = ridePlace(S, S.t0 == null ? 0 : rideT(S, now)).door;
  return door > 0 ? list.map((c) => (c && c.id === S.id ? { ...c, anim: { ...(c.anim || null), [S.side > 0 ? 'doorL' : 'doorR']: door } } : c)) : list;
}
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => { const S = st?.rideShot; if (S && e.key === 'Escape') { S.skip = true; if (S.t0 == null) st.rideShot = null; } });
/** Off a hover craft on to the street (dispatch.js freelook_open `ride`): you're put beside her, on whichever side there's
 *  room, and the shot of you getting off plays once the street's drawn. */
export function freelookRideOff(ride) {
  const s = st, v = s?.foot && !s.inside && s.freeCam.view();
  if (!v || !ride || !s.map) return;
  const R = (s.map.length - 1) / 2, h = (ride.hdg || 0) * Math.PI / 180, lx = -Math.cos(h), ly = -Math.sin(h);
  for (const side of [1, -1]) {
    const S = rideShot(ride, [ride.x + lx * side * m2tf(1.5), ride.y + ly * side * m2tf(1.5)], 'off', null), [x, y] = S.stand;
    const wx = Math.round(x), wy = Math.round(y), c = s.map[wy - s.gy + R]?.[wx - s.gx + R];
    // on the tile she's on, and not in a wall
    if (!c || wx !== Math.round(ride.x) || wy !== Math.round(ride.y) || groundObstructionAt(wx, wy, c, x, y, m2tf(1.8), 0, null, BODY_ROUND) > m2tf(0.4)) continue;
    s.freeCam.rebase(x - s.gx - v.x, y - s.gy - v.y);
    s.freeCam.aimAt(ride.hdg || 0, 0);
    if (!calmRide()) { s.rideShot = S; needPackLook(s); }
    return;
  }
}
// THE PROMPT'S OUTLINE (oneworld-prompt.js PROMPT.style 'outline'). True when what F works on is outlined, so the
// brackets stand down. People keep their own line and the brackets, and so does a vending machine (F there is a
// button, not the machine).
// - A piece: drawn alone once (gl/room-mesh.js pieceOutline) and hung on the room as 'hlExtra', which gl/interiors.js
//   drawOutlines draws as a pale line round it.
// - A room's locked door: a ring round its doorway (gl/room-lock.js doorRing), hung the same way, and a lift's call button
//   the same line round its plate (plateRing).
// - A street door from outside: marked `s.owHlDoor`, and doorLeaves has glass/street-doors.js ring its doorway.
// - A street door from inside: a ring round this room's own front opening for it, as a room's door. The model's
//   doorway is behind the room's wall from in here, so a ring on it was hidden. A street door in another room (the
//   lobby's, seen from the shop through its doorway) keeps the brackets.
let pieceMeshMod = null, ringMod = null;
function owPromptClear(s) { const H = s.owHl; if (H?.room) H.room.hlExtra = null; s.owHl = null; s.owHlDoor = null; }
function owPromptOutline(s, t) {
  const on = promptMod?.PROMPT?.style === 'outline', src = on ? t?.src || null : null;
  // a street door: the card's piece for one (locked), or the doorway footDoor or owStreetDoorF would take
  const sd = on ? src?.streetDoor?.d || t?.door || null : null;
  const r = s.inside?.room, H = s.owHl || (s.owHl = { room: null, id: null, ver: 0 });
  s.owHlDoor = sd && !s.inside ? sd : null;
  let want = null;
  const ways = r?.L?.spec?.openings || [];
  if (sd && r?.L) { const o = ways.find((q) => q.kind === 'front' && q.dir === sd.edge); if (o) want = { id: 'ring:' + o.to, o }; }
  else if (r?.L && src && !src.person && !src.street && !isVendor(src)) {
    if (src.stairs) want = { id: 'ring:stairs', o: src.stairs[0] };
    else if (src.liftCall) want = { id: 'ring:call:' + src.liftCall.to, call: liftCallAt(r.L, src.liftCall) };
    else if (src.lock) { const o = ways.find((q) => q.to === src.lock.to && q.dir); if (o) want = { id: 'ring:' + o.to, o }; }
    else want = { id: 'piece:' + src.id, piece: src.id };
  }
  if (H.room && (H.room !== r || H.id !== want?.id)) { H.room.hlExtra = null; H.room = null; H.id = null; }
  if (want && H.id !== want.id) {
    const ring = want.o || want.call, mod = ring
      ? (ringMod ??= import('./gl/room-lock.js').then((m) => { ringMod = m; }).catch(() => { ringMod = 'none'; }))
      : (pieceMeshMod ??= import('./gl/room-mesh.js').then((m) => { pieceMeshMod = m; }).catch(() => { pieceMeshMod = 'none'; }));
    if (mod instanceof Promise || mod === 'none') return false;
    let b = null;
    try { b = want.call ? mod.plateRing(r.L, want.call) : want.o ? mod.doorRing(r.L, want.o) : mod.pieceOutline(r.L, want.piece); } catch { b = null; }
    H.room = r; H.id = want.id;
    r.hlExtra = b?.n ? { ink: b, outline: ring ? 'ring' : 'piece', ver: ++H.ver } : null;
  }
  return want ? !!r.hlExtra : !!s.owHlDoor;
}
function owPromptTick(s) {
  if (!s.owPrompt) {
    if (!promptMod) promptMod = import('./oneworld-prompt.js').then((m) => { promptMod = m; }).catch(() => { promptMod = null; });
    if (promptMod instanceof Promise) return;
    s.owPrompt = promptMod.createOneWorldPrompt(s.root);
  }
  const v = s.freeCam.view(), W = s.root.clientWidth, t = v && !s.packCam && !s.vatView ? promptTarget(s) : null;
  if (t) { t.dz = m2tf(PROMPT_H_M[t.kind]) - FPS_EYE; t.w = m2tf(PROMPT_W_M[t.kind]); }
  if (owPromptOutline(s, t) && t) t.outlined = true;
  const eye = v ? { x: s.gx + v.x, y: s.gy + v.y, yaw: v.yaw || 0, pitch: v.pitch || 0 } : null;
  s.owPrompt.tick(t, eye, W ? viewLatFocal(W, { fovMul: v?.fov || 1 }) : 0, state.player?.name || null);
}
// NAMETAGS (street-tags.js): on foot and outside, a name over everybody nearby the server has named for you. A click on
// one holds the card on them, as a click on the figure does. Loaded the first time you're on foot outside.
let streetTagsMod = null;
function streetTagsTick(s) {
  const out = s.foot && !s.inside && !s.packCam;
  if (!out) { s.streetTags?.clear(); return; }
  if (!s.here?.size && !s.foes?.length && !s.streetTags && !selfLineAt) return;
  if (!s.streetTags) {
    if (!streetTagsMod) streetTagsMod = import('./street-tags.js').then((m) => { streetTagsMod = m; }).catch(() => { streetTagsMod = null; });
    if (streetTagsMod instanceof Promise) return;
    s.streetTags = streetTagsMod.createStreetTags(s.root, (t) => {
      const v = s.freeCam.view();
      if (v) { s.streetHeld = { t, at: [s.gx + v.x, s.gy + v.y], reachM: 15 }; s.owCardAt = 0; }
    });
  }
  // the camera the picture was drawn from, which in third person stands behind you; what you can see is still your eyes'
  const own = s.freeCam.view(), v = own && s.drawnCam ? s.drawnCam : own, W = s.root.clientWidth;
  const eye = v ? { x: s.gx + v.x, y: s.gy + v.y, z: v.z, yaw: v.yaw || 0, pitch: v.pitch || 0 } : null;
  const mine = own ? { x: s.gx + own.x, y: s.gy + own.y, z: own.z } : null;
  const foes = v && s.foes?.length ? foeSpots(s).filter((q) => foeInSight(s, mine, q)) : null;
  s.streetTags.tick(s.here, v ? streetActorSpots() : [], eye, W ? viewLatFocal(W, { fovMul: v?.fov || 1 }) : 0, s.streetOn || null,
    foes, s.selfOut || null, { lock: fightLockToken(), eyeZ: mine?.z });
}
// An enemy's name and health show only while you can see it: the line from your eye to its middle, walked every quarter
// metre, mustn't pass through a building (the same mass that stops you walking, groundObstructionAt).
const FOE_SIGHT_STEP_M = 0.25;
function foeInSight(s, eye, q) {
  const dx = q.x - eye.x, dy = q.y - eye.y, d = Math.hypot(dx, dy), step = m2tf(FOE_SIGHT_STEP_M);
  const n = Math.floor(d / step);
  if (n < 2) return true;
  const z0 = eye.z || 0, z1 = m2tf(q.top * 0.6);
  for (let i = 1; i < n; i++) {   // not the last half metre: the enemy's own spot
    const k = i / n, px = eye.x + dx * k, py = eye.y + dy * k, wx = Math.round(px), wy = Math.round(py);
    const c = cellOf(s, wx - s.gx, wy - s.gy);
    if (!c || c.mark === 'bay') continue;
    const z = z0 + (z1 - z0) * k, lx = wx - s.gx, ly = wy - s.gy;
    // the roof drawn over this point (modelTopZAt), or failing that the mass you walk into
    if (modelTopZAt(lx, ly, c, px - s.gx, py - s.gy) > z || groundObstructionAt(lx, ly, c, px - s.gx, py - s.gy, z, 0) > 0) return false;
  }
  return true;
}
// your own say/yell (npc-bubbles.js selfSaid): on the street in third person, over your head, not along the bottom
let selfLineAt = 0;
window.addEventListener('self:speaking', (e) => {
  const s = st, d = e.detail;
  if (!d || !s?.foot || s.inside || s.packCam || !s.selfOut || !speechBubblesOn()) return;
  selfLineAt = performance.now();
  if (!s.streetTags) { streetTagsTick(s); if (!s.streetTags) return; }
  if (s.streetTags.selfSay(d.text, d.ms)) d.over = true;
});
// A click on the street: the named person nearest the bearing under the pointer holds the card; a click on nothing lets
// it go.
function streetClick(s, e, el) {
  const v = s.freeCam.view(), box = el.getBoundingClientRect();
  if (!v || !box.width) return;
  const nx = (e.clientX - box.left - box.width / 2) / (box.width / 2), tanH = (box.width / 2) / viewLatFocal(box.width, { fovMul: v.fov || 1 });
  const who = streetFaced(s, v, (v.yaw || 0) + Math.atan(nx * tanH) * 180 / Math.PI);
  s.streetHeld = who ? { t: who.t, at: [s.gx + v.x, s.gy + v.y] } : null;
  s.owCardAt = 0;
}
// A line on the street card: Talk turns you to face them first, as it does indoors (owFace).
function streetAct(s, a, who) {
  s.streetHeld = null;
  if (a.verb === 'talk' && who?.name && bubbleSpeaking(who.name)) return;
  const v = s.freeCam.view();
  if (a.verb === 'talk' && who && v) {
    const dx = who.x - (s.gx + v.x), dy = who.y - (s.gy + v.y);
    if (dx || dy) s.freeCam.aimAt(Math.atan2(dx, -dy) * 180 / Math.PI, v.pitch);
  }
  s.foot.onMove(a.cmd);
}
// THE ROOM'S PEOPLE (phase C, oneworld-people.js): worked out again only when who's there or the room you're in changes.
function owPeople(s) {
  const I = s.inside;
  if (!I) return null;
  // (every frame while somebody's walking in or out, oneworld-people.js noteMoves)
  const now = performance.now();
  owStairSync(s, now);
  const going = (I.walks?.size && walkingNow(I.walks, now)) || (I.routes?.size && walkingNow(I.routes, now));
  if (going || I.walkedLast || I.peopleFor !== I.people || I.peopleRoom !== I.room) {
    I.peopleFor = I.people; I.peopleRoom = I.room; I.walkedLast = going;
    I.peopleRec = roomPeopleRecords(I.room, I.people, I.you, I.walks, now, I.routes);
  }
  // (whoever the vat cycle has coming down a tube is drawn by the vat hall instead, owVatTick)
  const recs = I.vatHide?.size ? I.peopleRec.filter((q) => !I.vatHide.has(q.t)) : I.peopleRec;
  // somebody saying a line stands on the talk clip while it lasts (oneworld-speech.js)
  return owSpeech && owSpeech !== 'loading' ? owSpeech.clipOf(recs, I.people, now) : recs;   // (a string while it loads)
}
// One body on a flight between two rooms you can see: the walk in at the far end waits for the climb (oneworld-people.js).
export function owStairSync(s, now) {
  const I = s.inside, rooms = I?.walks?.size ? [{ zone: I.zone, walks: I.walks }] : [];
  for (const [zone, P] of s.peek || []) if (P.walks?.size) rooms.push({ zone, walks: P.walks });
  if (rooms.length) syncWalks(rooms, now);
}
// You change rooms on a stair. Whoever's on it with you goes on up or down it in the room you come into (and isn't drawn
// there twice, as somebody seen in it), and the people of the room you've left are drawn in it as you left them till the
// server says who you can see. Returns the walks of the room you come into.
function owStairCross(s, next, zone, now) {
  const I = s.inside, there = s.peek?.get(zone), carried = carryFlights(I.walks, I.zone, zone, next.L, there?.people || null, I.you, now), left = new Map();
  for (const [id, w] of I.walks || []) if (!carried.has(id)) left.set(id, w); else if (!w.out) left.set(id, floorOnly(w, now));
  // (and whoever was seen in it on their way to the stair, or is due off it, is this room's to walk now)
  for (const [id, w] of there?.walks || []) if (w.stair && !carried.has(id) && now - w.t0 < w.ms) carried.set(id, w);
  if (there) { there.people = there.people.filter((p) => !carried.has(p.id)); for (const id of carried.keys()) there.walks.delete(id); there.rec = null; }
  (s.seenZones ||= new Set()).add(I.zone);
  (s.peek ||= new Map()).set(I.zone, { people: (I.people || []).filter((p) => p.id !== I.you), walks: left, rec: null });
  return carried;
}
// The room's people the street's crowd body draws: nobody whose close-up figure is up (owFigTick `figTok`).
function owCrowd(s) {
  const recs = owPeople(s), tok = s.inside?.figTok;
  // an escort (the In Between's attendant) is never stood in for: he's printed in by his close-up figure, and the crowd
  // body showed him whole for the frames before it was built, a blink before the print (David, 2026-12-01)
  const esc = (s.inside?.people || []).filter((p) => p.escort).map((p) => personToken(p.id));
  const out = recs && tok?.size ? recs.filter((q) => !tok.has(q.t)) : recs;
  return esc.length && Array.isArray(out) ? out.filter((q) => !esc.includes(q.t)) : out;
}
// PROXIMITY VOICE (docs/proposals/proximity-voice.md, phase 2). voice.js asks this a dozen times a second where your
// ear is and which way you face, where a player's figure stands (by id) and where the room's doorway for an exit is, all
// in the street's tiles ([x, y, z], z null for the street's ground), so each voice comes from the person saying it and a
// voice next door from the doorway it's heard through. Null off foot, in a seat, or with no view: voices are centred.
function voiceScene() {
  const s = st;
  if (!s || s.warm || !s.foot) return null;
  const v = s.freeCam?.view?.();
  if (!v) return null;
  const x = s.gx + v.x, y = s.gy + v.y, yaw = v.yaw || 0, I = s.inside, r = I?.room;
  if (I) {
    if (!r?.L || !r.M) return { x, y, yaw, who: () => null, door: () => null };
    const recs = owPeople(s) || [];
    return {
      x, y, yaw,
      who: (id) => {
        const t = personToken(id), q = recs.find((o) => o.t === t);
        if (q) return [q.x, q.y, q.z];
        const c = (I.people || []).some((p) => p.id === id) ? closeupWhere(s, { id }) : null;
        return c ? [c.x, c.y, c.z] : null;
      },
      door: (dir) => {
        const o = (r.L.spec?.openings || []).find((q) => q.dir === dir), at = o && openingInside(r.L, o)?.at;
        if (!at) return null;
        const q = roomPt(r.M, r.L.world(at[0], at[1], 0));
        return [r.gx + q[0], r.gy + q[1], q[2]];
      },
    };
  }
  const spots = streetActorSpots();
  return { x, y, yaw, who: (id) => { const t = personToken(id), q = spots.find((o) => o.t === t); return q ? [q.x, q.y, null] : null; }, door: () => null };
}
setVoiceScene(voiceScene);
// THE SPEAKING RING (voice-rings.js): an ellipse on the ground under whoever's talking on voice and in sight, worked out
// from the camera the picture was drawn from the way street-tags.js places a name (no matrix from GLASS, so it works on
// the street with no room drawn). A voice next door has no figure here, so it has no ring.
const RING_M = 0.45;
let voiceRingsMod = null;
function voiceRingsTick(s) {
  const talk = s.foot && !s.warm ? voiceSpeaking() : null;
  if (!talk?.size) { s.voiceRings?.clear(); return; }
  if (!s.voiceRings) {
    if (!voiceRingsMod) voiceRingsMod = import('./voice-rings.js').then((m) => { voiceRingsMod = m; }).catch(() => { voiceRingsMod = null; });
    if (!voiceRingsMod || voiceRingsMod instanceof Promise) return;
    s.voiceRings = voiceRingsMod.createVoiceRings(s.root);
  }
  const own = s.freeCam.view(), v = own && s.drawnCam ? s.drawnCam : own, W = s.root.clientWidth, H = s.root.clientHeight, sc = voiceScene();
  if (!v || !own || !W || !H || !sc) { s.voiceRings.clear(); return; }
  const focal = viewLatFocal(W, { fovMul: v.fov || 1 }), ex = s.gx + v.x, ey = s.gy + v.y, ez = v.z || 0;
  const yw = (v.yaw || 0) * Math.PI / 180, fx = Math.sin(yw), fy = -Math.cos(yw), pc = Math.cos(v.pitch || 0), ps = Math.sin(v.pitch || 0);
  // GLASS's sum (street-tags.js tagAt): ahead and to the side of the camera, and up from it, onto the picture
  const proj = (x, y, z) => {
    const dx = x - ex, dy = y - ey, ahead = dx * fx + dy * fy, side = dx * -fy + dy * fx, up = z - ez, f = ahead * pc + up * ps;
    return f > 1e-4 ? [W / 2 + focal * side / f, H / 2 - focal * (up * pc - ahead * ps) / f] : null;
  };
  const ground = (own.z || 0) - m2tf(OW_EYE_M * (s.foot?.eyeK ?? 1)), k = m2tf(RING_M), rings = [];
  for (const [id, t] of talk) {
    if (t.level === 'through') continue;
    const w = sc.who(id);
    if (!w) continue;
    const z = w[2] ?? ground, c = proj(w[0], w[1], z), side = proj(w[0] - fy * k, w[1] + fx * k, z), back = proj(w[0] + fx * k, w[1] + fy * k, z);
    if (!c || !side || c[0] < -80 || c[0] > W + 80 || c[1] < -80 || c[1] > H + 80) continue;
    const rx = Math.max(4, Math.hypot(side[0] - c[0], side[1] - c[1])), ry = Math.max(rx * 0.12, back ? Math.abs(back[1] - c[1]) : rx * 0.3);
    rings.push({ x: c[0], y: c[1], rx, ry, k: t.k });
  }
  s.voiceRings.draw(rings);
}
// WHAT PEOPLE SAY (phase C, oneworld-speech.js): the line over the speaker's head, the talk clip, and their voice from
// where they stand, answering npc-bubbles.js's events as the Stage does. Made the first time you're inside.
let owSpeech = null, owSpeechW = null;
function owSpeechTick(s, now) {
  if (!s.inside) { if (owSpeech && owSpeech !== 'loading') owSpeech.clear(); return; }   // ('loading' till its module's in)
  if (!owSpeech) {
    if (owSpeechW === null) { owSpeechW = import('./gl/world.js').then((w) => { owSpeechW = w; }).catch(() => { owSpeechW = null; }); }
    if (owSpeechW instanceof Promise || !owSpeechW) return;
    owSpeech = 'loading';
    import('./oneworld-speech.js').then((m) => {
      owSpeech = m.createOneWorldSpeech({
        get: () => (st?.inside ? st : null),
        project: (x, y, z) => { const at = st && owSpeechW.glInteriorProject(st.id, x - st.gx, y - st.gy, z); return at && at.f > 0 ? { x: at.x * st.root.clientWidth, y: at.y * st.root.clientHeight } : null; },
        eared: () => !!st?.owSound,
        selfAt: () => st?.selfOut || null,
        eyePlan: () => { const r = st?.inside?.room, fv = r?.L && st.freeCam?.view?.(); return fv ? roomUV(st, r, fv.x, fv.y) : null; },
      });
    }).catch(() => { owSpeech = null; });
    return;
  }
  if (owSpeech === 'loading') return;
  // a close-up figure (the In Between's attendant) may have no crowd record, so his line had nowhere to go but the
  // bottom of the screen: he's given one from where his figure stands, as the talk camera finds him
  let recs = owPeople(s) || [];
  const I = s.inside;
  for (const p of I.people || []) {
    if (p.id === I.you) continue;
    const t = personToken(p.id);
    if (recs.some((q) => q.t === t)) continue;
    const at = closeupWhere(s, p);
    if (at) recs = [...recs, { t, x: at.x, y: at.y, z: at.z + m2tf(Math.max(0, at.eyeM / 0.93 - 1.75)), clip: at.clip, closeup: true }];   // (closeup: never name-tagged, oneworld-speech.js)
  }
  owSpeech.tick(recs, now);
}
// ── THE ROOMS YOU CAN SEE INTO ──
// Besides your own room's, GLASS draws the people of the rooms the server says you can see into (`room_seen`, plugins/
// roomstage sightSweep): a doorway away, or through a window you're standing at outside. Their `room_people` are kept
// here, by zone, and drawn where each room stands (roomPeopleRecords), the street's crowd body as in your own room.
export function freelookSeen(zones) {
  if (!st) return;
  const keep = new Set(zones || []);
  st.seenZones = keep;
  // (somebody in a lift is there until its doors have shut on them: peekCrowd lets them go)
  if (st.peek) for (const z of [...st.peek.keys()]) if (!keep.has(z) && !liftAjar(st, z)) st.peek.delete(z);
}
// The lift doors between you and `zone`, as owLiftDoorTick keys them: a car from its landing, or the landing from the
// car. Null for any other room. And whether you can still see through them.
function liftWay(s, zone) {
  const r = s.inside?.room;
  if (!r) return null;
  if (isCarRoom(r)) return r.stop === zone ? r.zone + '@' + zone : null;
  return (r.L?.spec?.openings || []).some((o) => o.lift && o.to === zone) ? zone + '@' + r.zone : null;
}
function liftAjar(s, zone) { const key = liftWay(s, zone); return !!key && (s.owLD?.k.get(key) ?? 1) < 0.98; }
// `room_people` for a room you're not in: kept if you can see into it. True when it was taken.
export function freelookPeek(msg) {
  const s = st;
  if (!s || !msg?.zone || !s.seenZones?.has(msg.zone) || msg.zone === s.inside?.zone) return false;
  const peek = s.peek || (s.peek = new Map());
  const was = peek.get(msg.zone), before = was?.people || [], people = msg.people || [];
  const room = peekRoom(s, msg.zone);
  const walks = was?.walks || new Map();
  // (a flight between here and the room you're in is yours to play, and one between two rooms you can see into is the
  // room's they're leaving)
  if (room?.L) noteMoves(walks, room.L, msg, before, people, null, performance.now(), null, (z, out) => z !== s.inside?.zone && (out || !peek.has(z)));
  peek.set(msg.zone, { people, walks, rec: null });
  return true;
}
// (a lift car is drawn once a landing: the copy where the car really is, and none at all while it's between floors, but
// for the one whose doors are still shutting in front of you)
function peekRoom(s, zone) {
  const all = (s.interiors || []).filter((r) => r.zone === zone), stop = liftStop(zone) ?? (liftAjar(s, zone) ? s.inside.zone : null);
  return all.find((r) => !r.stop) || all.find((r) => r.stop === stop) || null;
}
// WHOEVER'S THE OTHER SIDE OF A LIFT'S OPEN DOORS, for the close-up figures of the room you're in (owFigTick): in the car
// from its landing, or on the landing from the car. The street's crowd body, which draws people in other rooms, is lit
// by the street, so at night they stood in a bright lift as black shapes a couple of metres off. Here each is placed in
// your own room's frame, with the lamps they stand under. Whoever's walking through is on one side at a time: the walk
// out is played first and the walk in waits for it (`first`: those still on their way out of there).
const LIFT_FOLK_M = 6;
export function owLiftFolk(s, r, now) {
  const I = s.inside, bodies = [], lamps = [], first = new Set();
  const outNow = (walks, id) => { const w = walks?.get(id); return !!w?.out && now < w.t0 + w.ms; };
  const waits = (walks, id) => { const w = walks?.get(id); if (w && !w.out) w.t0 = now; };
  for (const [zone, P] of s.peek || []) {
    const q = liftWay(s, zone) ? peekRoom(s, zone) : null;
    if (!q?.L || !q.M || !r?.M) continue;
    // a point of that room's floor in this one: [u, v], and where it is in this room's metres
    const over = (W) => { const T = roomPt(q.M, W), uv = roomUV(s, r, q.gx + T[0] - s.gx, q.gy + T[1] - s.gy); return uv && { uv, W: r.L.world(uv[0], uv[1], 0) }; };
    const o = (r.L.spec?.openings || []).find((x) => x.to === zone && (x.lift || isCarRoom(r))), mid = o ? liftWayMid(r.L, o) : null;
    for (const b of roomBodies(q.L, P.people, null, P.walks, now)) {
      if (b.pose !== 'stand' || !Array.isArray(b.at)) continue;   // (somebody sat across the lobby keeps the crowd's)
      if (outNow(I.walks, b.id)) { waits(P.walks, b.id); continue; }
      const W = q.L.world(b.at[0], b.at[1], 0), a = over(W), c = over([W[0] + Math.sin(b.yaw || 0), W[1], W[2] + Math.cos(b.yaw || 0)]);
      if (!a || !c || (mid && Math.hypot(a.W[0] - mid[0], a.W[2] - mid[2]) > LIFT_FOLK_M)) continue;
      if (outNow(P.walks, b.id)) { first.add(b.id); waits(I.walks, b.id); }
      const { watch, ...rest } = b;   // (what they're looking at is a point of their own room)
      bodies.push({ ...rest, at: a.uv, yaw: Math.atan2(c.W[0] - a.W[0], c.W[2] - a.W[2]) });
    }
    if (bodies.length) for (const l of q.lampsNow?.() || []) { const a = l.p && over(l.p); if (a) lamps.push({ p: [a.W[0], l.p[1], a.W[2]], k: (l.k ?? 1) * 0.6 }); }
  }
  return { bodies, lamps, first };
}
// Everybody drawn in the rooms you can see into, as roomPeopleRecords lays them out; worked out again only while
// somebody's walking or when the people change.
function peekCrowd(s) {
  if (!s.peek?.size || !s.interiors?.length) return null;
  const now = performance.now(), out = [];
  owStairSync(s, now);
  for (const [zone, P] of s.peek) {
    if (!s.seenZones?.has(zone) && !liftAjar(s, zone)) { s.peek.delete(zone); continue; }
    const room = peekRoom(s, zone);
    if (!room?.L) continue;
    if (!P.rec || P.room !== room || (P.walks.size && walkingNow(P.walks, now))) { P.room = room; P.rec = roomPeopleRecords(room, P.people, null, P.walks, now, null); }
    for (const q of P.rec) out.push(q);
  }
  return out.length ? out : null;
}
function allRoomPeopleAll(s) {
  const recs = owPeople(s), esc = (s.inside?.people || []).filter((p) => p.escort).map((p) => personToken(p.id));
  const own = Array.isArray(recs) && esc.length ? recs.filter((q) => !esc.includes(q.t)) : recs, seen = peekCrowd(s);
  if (!seen) return Array.isArray(own) ? own : null;
  return Array.isArray(own) ? [...own, ...seen] : seen;
}
function allRoomPeople(s) {
  // (nor anybody through a lift's doors whose close-up figure is up: owLiftFolk)
  const own = s.inside ? owCrowd(s) : null, tok = s.inside?.figTok, all = peekCrowd(s), seen = all && tok?.size ? all.filter((q) => !tok.has(q.t)) : all;
  if (!seen?.length) return own;
  return Array.isArray(own) ? [...own, ...seen] : seen;
}
// `room_people`: who's in the room you're walking in GLASS changed. True when it was that room.
export function freelookPeople(msg) {
  const I = st?.inside;
  if (!I || msg.zone !== I.zone) return false;
  const before = I.people || [];
  I.people = msg.people || [];
  I.beasts = msg.beasts || [];
  if (!!msg.tv !== !!I.npcTv) { I.npcTv = !!msg.tv; I.npcTvAsked = false; }
  const wasOn = I.routes;
  I.routes = routesOf(I.people, performance.now());
  owEscortIn(st, msg.zone, I.people);
  // sat down by a typed `sit` (the In Between's broadcast chair): the server has you on the piece, so the camera sits
  // you there too, as a click on its card would (owSit), without sending the verb again
  const me = I.you && I.people.find((p) => p.id === I.you), seatP = me?.posture === 'sitting' && me.on && !I.sat ? (I.pieces || []).find((q) => q.id === me.on) : null;
  if (seatP) owSit(st, seatP, 'sit', true);
  // somebody walking in at a door, or out of one (`came`, `gone`)
  // (and anybody whose place has moved, so every update, not only one with somebody coming or going)
  noteMoves(I.walks || (I.walks = new Map()), I.room?.L, msg, before, I.people, I.you, performance.now(), wasOn);
  // on a studio floor, somebody coming or going changes who's on the set's marks
  if (st.owStudio && before.map((p) => p.id).sort().join('|') !== I.people.map((p) => p.id).sort().join('|')) owRaw({ type: 'room_set', zone: msg.zone });
  return true;
}
// THE STUDIO FLOOR (phase F): a room a studio set claims is drawn as the set, the TV's live stage (room-studio.js, the
// Stage's own) laid over the street view's picture as the Stage lays it over its room. Asked for when you walk in and
// again when the room's people change; it goes when you leave the room or the view's put away.
const owRaw = (m) => import('../net.js').then((n) => n.sendRaw(m)).catch(() => {});
function owStudioStop(s) { if (s?.owStudio) { s.owStudio.ui?.dispose(); s.owStudio = null; } }
// 'room_set': the set the room you're walking in GLASS is, or none. True when it was that room.
// A SCENE (room-scene.js, plugins/scenes): the server's `room_scene` for the room you're walking. It starts once the room
// is drawn round you and the street's veil is off, and while it plays its camera is first in the view's chain, you're
// drawn whole where it has you (sceneSelf), its cast is posed over the room's people (owFigTick) and your walking is held
// (footBlock). False when you aren't walking that room, so the Stage gets it.
let sceneMod = null;
export function freelookScene(msg) {
  const s = st, I = s?.inside;
  if (!I?.room || msg.scene?.zone !== I.zone) return false;
  s.scenePending = { msg, at: performance.now() };
  if (!sceneMod) sceneMod = import('./room-scene.js').then((m) => { sceneMod = m; }).catch((e) => { console.warn('[one-world] the scene would not load:', e?.message); sceneMod = null; });
  needPackLook(s);
  return true;
}
function owSceneTick(s, now) {
  const P = s.scenePending, r = s.inside?.room;
  if (P) {
    if (!r?.L || !r.M || P.msg.scene.zone !== s.inside.zone || now - P.at > 15000) { s.scenePending = null; return; }
    if (!sceneMod || sceneMod instanceof Promise || document.querySelector('.fl-cover') || !selfLookNow(s)) return;
    const v = s.freeCam.view(), at = v && roomUV(s, r, v.x, v.y);
    if (!at) return;
    // the way you face, in the room's frame: a step ahead of you carried in as your spot is
    const Y = v.yaw * Math.PI / 180, ahead = roomUV(s, r, v.x + Math.sin(Y) * 0.05, v.y - Math.cos(Y) * 0.05);
    s.scenePending = null;
    sceneMod.playScene(P.msg, { start: { at, yaw: ahead ? Math.atan2(ahead[0] - at[0], ahead[1] - at[1]) * 180 / Math.PI : 0 }, room: { w: r.L.w, d: r.L.d, h: r.L.h }, send: (c) => s.foot.onMove(c) });
  }
  if (!sceneMod || sceneMod instanceof Promise || !sceneMod.sceneOn() || !r?.L || !r.M) { if (s.sceneNow) { s.sceneNow = null; s.sceneView = null; s.sceneRoom = null; } sceneFocusLet(s); return; }
  const W = window.innerWidth || 1280, H = window.innerHeight || 720, f = sceneMod.sceneFrame(now, r.L, W / H);
  s.sceneNow = f; s.sceneRoom = r;
  if (!f) { s.sceneView = null; return; }
  const v = s.freeCam.view();
  if (!v) return;
  // the camera, carried out of the room's frame into GLASS's tiles by the room's matrix, with the lens that gives its height of view
  const E = roomPt(r.M, r.L.world(f.cam.eye[0], f.cam.eye[2], f.cam.eye[1])), T = roomPt(r.M, r.L.world(f.cam.look[0], f.cam.look[2], f.cam.look[1]));
  const dx = T[0] - E[0], dy = T[1] - E[1], dz = T[2] - E[2];
  const lens = ((H / 2) / Math.tan(f.cam.fov * Math.PI / 360)) / viewLatFocal(W, { fovMul: 1 });
  // the lens held on the shot's subject (room-scene.js sceneFocus): its depth along the camera, in metres
  const F = f.focus && roomPt(r.M, r.L.world(f.focus[0], f.focus[2], f.focus[1])), dl = Math.hypot(dx, dy, dz) || 1;
  if (F && !s.owHeld) { setGlassFocus(Math.max(0.36, ((F[0] - E[0]) * dx + (F[1] - E[1]) * dy + (F[2] - E[2]) * dz) / dl * TILE_M)); s.sceneFocusHeld = true; } else sceneFocusLet(s);
  s.sceneView = { ...v, x: r.gx + E[0] - s.gx, y: r.gy + E[1] - s.gy, z: E[2], yaw: Math.atan2(dx, -dy) * 180 / Math.PI, pitch: Math.atan2(dz, Math.hypot(dx, dy)), roll: 0, fov: lens };
}
function sceneFocusLet(s) { if (s.sceneFocusHeld) { s.sceneFocusHeld = false; if (!s.owHeld) setGlassFocus(0); } }
// you in a scene: the whole of you, dressed, where it has you, in its clip
function sceneSelf(s) {
  const f = s.sceneNow, r = s.sceneRoom, me = f?.you;
  if (!me?.at || !r?.L || !r.M || !selfLookNow(s)) return null;
  const g0 = (r.L.baseAt || r.L.groundAt) ? (r.L.baseAt || r.L.groundAt)(me.at[0], me.at[1]) || 0 : 0;
  const Wp = r.L.world(me.at[0], me.at[1], g0), P = roomPt(r.M, Wp), Q = roomPt(r.M, [Wp[0] + Math.sin(me.yaw), Wp[1], Wp[2] + Math.cos(me.yaw)]);
  return { x: r.gx + P[0], y: r.gy + P[1], z: P[2], hd: Math.atan2(Q[1] - P[1], Q[0] - P[0]), o: s.packLook.o, k: s.packLook.k,
    clip: me.clip || 'idle', ...(me.phase != null ? { ph: me.phase } : {}), ...(me.walked != null ? { gd: me.walked * Math.abs(r.M[6] || 1) } : {}) };
}
export function freelookSet(msg) {
  const s = st, I = s?.inside;
  if (!I || msg.zone !== I.zone) return false;
  if (!msg.set) { owStudioStop(s); return true; }
  if (s.owStudio?.ui) { s.owStudio.ui.show(msg); return true; }
  const O = (s.owStudio = { zone: I.zone, ui: null });
  import('./room-studio.js').then(({ createStudioFloor }) => {
    if (s.owStudio !== O || s.inside?.zone !== O.zone) return;
    O.ui = createStudioFloor(s.root, { phone: false });
    O.ui.show(msg);
  }).catch((err) => { console.error('[one-world] the studio set failed to load:', err); if (s.owStudio === O) s.owStudio = null; });
  return true;
}   // a door you walked into keeps its card up this long
// `room_locks`: a lock of the room you're in changed (somebody worked it, a shop shut, the rent lapsed). An Unlock that
// was to open the door too (`then`) opens it now the lock's given.
// THE SHUTTERS OVER A ROOM WALKED IN GLASS (gl/room-shutters.js, plugins/envcontrol), as the Stage keeps them
// (room-stage.js): as they stand when the room opens ('glass' on its room_view), moving when 'room_glass' says so, and
// stepped each frame onto the room's entry ('shutLive'), which gl/interiors.js draws over its panes. A sash window's
// drapes are geometry, so drawing or opening them makes the room again (owDrapes), as the Stage rebuilds it.
const drapesDrawn = (g) => !!g?.down && g.paint?.kind === 'drapes';
const glassCover = (g) => (drapesDrawn(g) ? { ...g, down: false } : g);
// The flat's other rooms (room_view's 'glassFlat', and 'room_glass' for a room you're not in): GLASS draws them as
// you walk the flat, upstairs from down, so their panes take their own shutters too (owShutOthers).
const flatGlass = new Map();   // zone -> glass, as the server last said
export function freelookGlass(msg) {
  const I = st?.inside;
  if (I && msg.zone !== I.zone) { if (msg.glass) flatGlass.set(msg.zone, msg.glass); else flatGlass.delete(msg.zone); return true; }
  if (!I) return false;
  I.glass = msg.glass || null;
  if (I.shut) I.shut.set(glassCover(I.glass));
  owDrapes(st, I.zone, I.glass);
  return true;
}
// the drapes drawn or opened: they're geometry, so the room is made again with them as they now hang (room-stage.js roomGlass)
function owDrapes(s, zone, glass) {
  const d = drapesDrawn(glass);
  if (d === owDrawn(zone)) return;
  if (d) roomDrapes.set(zone, true); else roomDrapes.delete(zone);
  owRelight(s);
}
// ⚠ THE BOX IS KEPT BY THE ROOM'S LAYOUT, NOT ONLY BY HOW MANY PANES IT HAS. The worker paints the rooms, so the page may have
// no mesh of either and both count 0 panes: in from a flat's hall (a wing, the same 'inside'), Residence 24's living room
// kept the hall's 2.9 m box, and its shutters came down round the balcony door only (2026-12-16).
const shutFrames = new WeakMap();   // L -> { n, box, y }
function shutLiveOf(r, f, now) {
  const wins = r.winsNow ? r.winsNow() : [];
  let at = shutFrames.get(r.L);
  if (!at || at.n !== wins.length) shutFrames.set(r.L, (at = { n: wins.length, ...shutterFrame(r.L, wins) }));
  return { ...f, box: at.box, y: at.y, t: GL_TIER === 'phone' ? 41 : now / 1000, front: r.L.f || null, right: r.L.r || null };
}
function owShutTick(s, now) {
  const I = s.inside, r = I?.room;
  if (s.owShutRoom && s.owShutRoom !== r) { s.owShutRoom.shutLive = null; s.owShutRoom = null; }
  if (s.owShutMain) { s.owShutMain.shutLive = null; s.owShutMain = null; }
  owShutOthers(s, now);   // after the clearing: the room you've just left may be one of them
  if (!r) return;
  if (!I.shut) { I.shut = createShutters(); I.shut.set(glassCover(I.glass), { snap: true }); owDrapes(s, I.zone, I.glass); }
  const f = I.shut.frame(now);
  // in a wing of the room (a flat's hall), the room itself keeps its shutters too: it's the one whose glass this is
  const main = r.zone !== I.zone ? (s.interiors || []).find((q) => q.zone === I.zone && q.L) : null;
  if (main) { main.shutLive = f ? shutLiveOf(main, f, now) : null; s.owShutMain = main; }
  r.shutLive = f ? shutLiveOf(r, f, now) : null;
  if (!f) return;
  s.owShutRoom = r;
}
// the shutters over the panes of the flat's rooms you're not in, one set per room, laid on its entry as the own room's are
const otherShut = new Map();   // zone -> { shut, g, room }
function owShutOthers(s, now) {
  const here = s.inside?.zone;
  for (const [zone, O] of otherShut) {
    const r = (s.interiors || []).find((q) => q.zone === zone && q.L);
    if (O.room && O.room !== r) O.room.shutLive = null;
    if (!r || zone === here || !flatGlass.has(zone)) { if (r && zone !== here) r.shutLive = null; if (zone === here || !flatGlass.has(zone)) otherShut.delete(zone); continue; }
  }
  if (!s.inside) return;
  for (const [zone, g] of flatGlass) {
    if (zone === here) continue;
    const r = (s.interiors || []).find((q) => q.zone === zone && q.L);
    if (!r) continue;
    let O = otherShut.get(zone);
    if (!O) { O = { shut: createShutters(), g: null, room: null }; O.shut.set(glassCover(g), { snap: true }); O.g = g; otherShut.set(zone, O); }
    else if (O.g !== g) { O.shut.set(glassCover(g)); O.g = g; }
    O.room = r;
    const f = O.shut.frame(now);
    if (!f) { r.shutLive = null; continue; }
    r.shutLive = shutLiveOf(r, f, now);
  }
}
// A `hololock_game` for a door of the room you're walking in GLASS: the bypass is played on its hologram, as the Stage
// plays it (room-lock.js hack). False when this room has no such door in sight, and dispatch opens the ordinary board.
export function freelookLockHack(msg, args) {
  return !!(st?.inside && st.owLock?.ui.hack(msg, args));
}
export function freelookLocks(msg) {
  const I = st?.inside;
  if (!I || msg.zone !== I.zone) return false;
  I.locks = msg.locks || [];
  owKnow(st, I);
  st.owCardAt = 0;
  const c = I.chain;
  if (c && performance.now() < c.until && I.locks.some((k) => k.to === c.to && !k.locked)) { I.chain = null; st.foot.onMove(c.cmd); }
  return true;
}
// `room_near`: how the doors of the rooms round yours stand now (plugins/roomstage nearDoors), drawn by owLockTick
export function freelookNear(msg) {
  if (!st?.foot || !msg.near) return false;
  owNearSet(st, msg.near);
  return true;
}
// A line on the card. Sit down and Lie down put you on the seat, as the Stage's runAct does; Get up takes you off;
// everything else is its typed verb.
function owAct(s, a, piece) {
  if (piece?.street) { streetAct(s, a, piece.street); return; }
  // at a locked street door (streetLock): the verb goes as typed; your own door is taken as unlocked until the next
  // window says otherwise, as F's own unlock does (footDoor), so the door opens as you come up and F goes in
  // (Open there is F's: it parts the leaves for you and leaves the row shut, where the verb would stand it open for all)
  if (piece?.streetDoor && a.verb === 'open') { footDoor(s); return; }
  if (piece?.streetDoor) { s.foot?.onMove(a.cmd); if (a.verb === 'unlock' && piece.streetDoor.d.mine) piece.streetDoor.d.locked = false; return; }
  const I = s.inside;
  if (!I) return;
  I.held = null;
  // a dealer's screen, used from in front of it or asked for at the sales desk (its Showroom, which deals the counter
  // where there's no screen in the room to go to)
  if (a.verb === 'kiosk') { owKioskStart(s); return; }
  if (/^showroom$/i.test(a.cmd || a.verb || '') && owKioskStart(s, 'shop')) return;
  if (a.verb === 'stand') { owStand(s); return; }
  if (piece?.liftCall) { owLiftCall(s, piece.liftCall.to); return; }
  // Play poker at the card table: a chair first, then dealt in (owPokerPlay)
  if (a.verb === 'pokerplay' && piece) { owPokerPlay(s, piece); return; }
  // Join the game from the chair you're in: that chair's seat, as sitting in it would (a bare `join` took the first
  // free seat, wherever you were sat)
  if (a.verb === 'join' && I.sat && (I.pieces || []).some((q) => q.board?.chairs && Object.values(q.board.chairs).some((id) => String(id) === String(I.sat.piece)))) { s.foot.onMove(`sit ${I.sat.piece}`); return; }
  // a set's Watch is its power switch, as on the Stage (room-stage.js useStation): on, it goes off here
  if (a.verb === 'watch' && piece && s.owTv?.on) { s.owTv.off(); return; }
  // Talk turns you to face them, eye to eye, as the Stage's talk camera comes in on a face (room-talk.js); the rest of
  // the camera's move onto the face is to come
  // not while they're still saying something to you: wait for them (npc-bubbles.js speakingNow)
  if (a.verb === 'talk' && piece?.person && bubbleSpeaking(piece.person.name)) return;
  if (a.verb === 'talk' && piece?.person) owFace(s, piece.person.id);
  if (a.verb === 'stairs') { owStairsGo(s, a); return; }
  if (piece?.lock?.glass && a.verb === 'open' && owStreetDoorF(s)) return;
  if (piece?.lock) { I.chain = a.then ? { to: piece.lock.to, cmd: a.then, until: performance.now() + 3000 } : null; s.foot.onMove(a.cmd); return; }
  // a tattoo chair seats you in its own sequence, seen from outside, never a first-person sit
  if ((a.verb === 'sit' || a.verb === 'lie' || a.verb === 'use') && piece?.tattoo && s.inside?.room && owTattooStart(s, s.inside.room, piece)) return;
  if ((a.verb === 'sit' || a.verb === 'lie') && piece && owSit(s, piece, a.verb)) return;
  // a wardrobe's Change clothes: the street's own Pack (room-pack.js) on what you can wear, with its saved outfits
  if (a.verb === 'dress') { footPack(s, 'wear', { wardrobe: piece?.arche === 'wardrobe' ? piece.id : null }); return; }
  // a boombox's Music: the AMP player is the client's own, and the server never hears `music` (room-stage.js runAct)
  if (a.verb === 'music') { import('./lazy-views.js').then((m) => m.openMusicPlayerPanel()); return; }
  // a vending machine's flavour: its button goes in as it's bought, as on the Stage
  if (a.verb === 'vendpress' && piece) s.owVend?.ui.press(piece.id, a.item);
  // Cook at a cooker: the kitchen stands you at that one, not the room's first (owCookOpen)
  if (a.verb === 'workspace' && piece && !piece.lab) I.cookAt = { id: piece.id, t: performance.now() };
  // Examine a trophy case: the camera goes round its Cup, and the case is looked at as ever (owCupOpen)
  if (a.verb === 'examine' && piece && I.room?.L.placed?.some((q) => q.id === piece.id && q.form === 'trophy')) owCupOpen(s, piece);
  // Use at the Collapse's pipe mouth: the camera climbs you in, and the command goes when you're in it (owPipeEnter)
  if (a.verb === 'use' && piece && owPipeEnter(s, piece, a)) return;
  s.foot.onMove(a.cmd);
}
// Paper money at a dancer in a room walked in GLASS, as the Room Stage throws it (gl/room-tips.js): on the server's
// answer to a tip (dispatch.js sends 'room:tip'), thrown in the room's own frame and drawn with the held things in
// owFigTick. The live view that's inside a room takes it.
let owTipsFor = null;
if (typeof window !== 'undefined') window.addEventListener('room:tip', (e) => {
  const s = owTipsFor, tb = e.detail;
  if (!s?.inside?.room || !tb?.to || !figMods || figMods instanceof Promise) return;
  s.owTips ||= figMods.rt.createTips();
  figMods.rt.tipToss(s.owTips, { to: tb.to, amount: tb.amount, how: tb.how, t: performance.now() / 1000 });
});
// INTO THE PIPE (the Collapse; plugins/prologue usePipe moves you on and sends `pipe_slide`, panels/pipe-slide.js): F
// works only from in front of the mouth (owCardTick hides the card anywhere else). Then you climb in as a person would:
// walk up square to the mouth, reach up and take the top of it, pull yourself up, swing your legs up under you and on
// into the bore, then lie back into the fluid and go in feet first. Your own body is drawn doing it (W.body, read by
// fpSelf). The command goes near the end, while you're already sliding in; there's no dark: the camera holds down the
// bore till the slide has faded up over it.
const PIPE_LIE = 1.47;   // radians laid back at the end of actor3d.js sitFloor (84 degrees)
// sitFloor's eye over its phase (0 sat up, 1 laid back; every quarter), as [on toward the feet, up off the floor] from
// the point on the floor under the pelvis, in metres (measured off the clip's head and neck)
const PIPE_EYE = [[0.15, 0.83], [-0.09, 0.83], [-0.32, 0.75], [-0.5, 0.58], [-0.61, 0.36]];
const pipeEye = (p) => { const x = Math.max(0, Math.min(0.999, p)) * 4, i = Math.floor(x), f = x - i, a = PIPE_EYE[i], b = PIPE_EYE[i + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
const PIPE_IN_MS = 6800, PIPE_SEND = 0.93, PIPE_HOLD_MS = 5000, PIPE_BORE = 0.55;
function pipeOf(s, piece) {
  const r = s.inside?.room, q = r && piece && (r.L.placed || []).find((z) => String(z.id) === String(piece.id));
  return q?.form === 'pipe_mouth' ? { r, q } : null;
}
// you, in the pipe's own frame: x across it, z out of its mouth, both in the room's units
function pipeLocal(s, r, q) {
  const v = s.freeCam.view(), at = v && roomUV(s, r, v.x, v.y);
  if (!at) return null;
  const [fu, fv] = facing(q.turn), du = at[0] - q.u, dv = at[1] - q.v;
  return { x: du * -fv + dv * fu, z: du * fu + dv * fv };
}
function pipeFront(s, piece) {
  const P = pipeOf(s, piece), o = P && pipeLocal(s, P.r, P.q);
  return !!o && o.z > -0.5 * (P.q.d || 1) && Math.hypot(o.x, Math.max(0, o.z)) < pipeReach(P.r);
}
// how close counts as at the pipe: 2.5 m, in the room's units
const pipeReach = (r) => 2.5 * (r.L.spec?.unit === 'ft' ? FT_PER_M : 1);
// the pipe mouth's piece when you're stood within reach of it, anywhere round its front and sides, else null
function pipeNear(s, r) {
  const q = (r.L.placed || []).find((z) => z.form === 'pipe_mouth');
  const piece = q && pieceById(s, q.id);
  return piece && pipeFront(s, piece) ? piece : null;
}
function owPipeEnter(s, piece, a) {
  const P = pipeOf(s, piece);
  if (!P) return false;
  if (s.owPipe) return true;
  if (!pipeFront(s, piece)) return true;   // too far off: walk up to it first (the climb walks you square to the mouth)
  const v = s.freeCam.view(), E0 = owEyeInRoom(s, P.r);
  if (!v || !E0) return false;
  s.owPipe = { r: P.r, q: P.q, t0: performance.now(), E0, yaw0: v.yaw || 0, pitch0: v.pitch || 0, cmd: a.cmd, sent: false, done: 0 };
  // the slide's shader and your figure in it are built now, over the climb, so the ride doesn't hitch as it starts
  const m = s.packMsg || {};
  import('./pipe-slide.js').then((ps) => ps.warmPipeSlide({ look: m.look, sex: m.sex, you: m.you })).catch(() => {});
  return true;
}
function owPipeTick(s, now) {
  const W = s.owPipe;
  if (!W) return;
  const I = s.inside, v = s.freeCam.view();
  const t = Math.min(1, (now - W.t0) / PIPE_IN_MS);
  if (!W.sent && t >= PIPE_SEND) { W.sent = true; s.foot.onMove(W.cmd); }
  const sm = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  // no dark: the camera stays down the bore till the slide has faded up over it (pipe-slide.js .ps-in), then lets go
  const slide = document.querySelector('.ps-overlay:not(.ps-in)');
  if (slide) W.seen ||= now;
  if (t >= 1) W.done ||= now;
  if ((W.seen && now - W.seen > 700) || (W.done && now - W.done > PIPE_HOLD_MS)) { if (I) I.pipeCam = null; W.body = null; s.owPipe = null; return; }
  // gone on to the vat: leave the camera (and your body) to the new room
  if (!I || I.room !== W.r || !v) { if (I) I.pipeCam = null; W.body = null; return; }
  const { r, q } = W, k = r.L.spec?.unit === 'ft' ? FT_PER_M : 1, [fu, fv] = facing(q.turn);
  const C = Math.max(1.2, q.h / k - 0.75), floor = C - PIPE_BORE;
  const at = (x, z, y) => r.L.world(q.u + (-fv * x + fu * z) * k, q.v + (fu * x + fv * z) * k, y);
  const lerp = (p0, p1, x) => p0.map((n, i) => n + (p1[i] - n) * x);
  const T = (p) => { const m = roomPt(r.M, p); return [r.gx + m[0], r.gy + m[1], m[2]]; };
  // The beats, as fractions of the climb:
  //   walk   0    .. 0.18  up to the mouth, square to it, a step out
  //   reach  0.12 .. 0.3   both hands up onto the top of the mouth
  //   pull   0.3  .. 0.5   hanging off it and pulling up, the feet off the floor
  //   under  0.48 .. 0.7   the legs swung up under you and on into the bore, sat on its floor
  //   lie    0.55 .. 0.82  lean back slowly till you're on your back, looking up as you go
  //   raise  0.82 .. 0.92  lift your head to look down yourself to your feet (the slide's own first shot)
  //   slide  0.88 .. 1     the fluid takes you, feet first
  const walk = sm(0, 0.22, t), pull = sm(0.25, 0.42, t), under = sm(0.4, 0.55, t), lie = sm(0.55, 0.82, t), raise = sm(0.82, 0.92, t);
  const slideIn = sm(0.88, 1, t) * 0.7;
  const hangY = Math.max(0.1, floor - 0.7);
  // (the feet a little back of the eye, 0.5 and 0.4 below: the reach clip leans the chest on over them, and with the
  // feet under the eye or ahead of it you watched your own headless back go up the wall in front of you)
  const standF = at(0, 0.68, 0), hangF = at(0, 0.6, hangY);
  const BT = T(lerp(lerp([W.E0[0], standF[1], W.E0[2]], standF, walk), hangF, pull)), A = T(at(0, 0.75, C)), B = T(at(0, -1.0, C));
  const fx = B[0] - A[0], fy = B[1] - A[1], fl = Math.hypot(fx, fy) || 1;
  // the eye: your own height a step out; up as you pull up on the top of the mouth; then sat in the bore, and on down
  // with your head as you lie back
  const standEye = lerp(W.E0, at(0, 0.5, W.E0[1]), walk);
  // SAT IN THE BORE (actor3d.js sitFloor): on its floor with your legs out along it, as you'd sit in a tunnel a metre
  // high. `rec` is how far you've laid back (the clip's phase); lifting your head to look down yourself sits you up a
  // little. As you lie back you scoot on in after your feet, so your head comes down inside the bore, never out past the
  // mouth or up through its roof: the pelvis goes from just inside the lip (0.05 in) to wherever keeps the eye 0.2 in,
  // then 0.3 in when flat.
  // ⚠ THE EYE IS THE BODY'S HEAD: both come off the same point on the floor under the pelvis and the same phase
  // (PIPE_EYE is the clip's own eye), so they can't part. The old chair clip, leant back whole about its feet, put the
  // hips half a metre up off the floor and the head through the pipe's roof.
  // (up on your elbows to look down yourself: a fifth of a metre up off the floor and over your chest, or the chest fills
  // the view an inch from the eye)
  const rec = lie - 0.4 * raise, flat = pipeEye(lie), E = pipeEye(rec);
  const seatZ = -(0.2 + 0.1 * lie) + flat[0] - slideIn, seatY = floor + 0.02;
  const sitEye = at(0, seatZ - E[0], seatY + E[1]);
  const hangEye = at(0, 0.4, hangY + 1.45);
  const EL = lerp(lerp(standEye, hangEye, pull), sitEye, under), ET = T(EL);
  // your body: walking up, then reaching for the lip and hanging off it, the legs swung forward under you into the bore
  // with the hands still up on the top of the mouth, then sat on its floor, then laid back
  // ⚠ FROM THE EYE: once you've a hold of the lip, the body is put where its head is the camera (the reach clip's eye is
  // 1.45 m over its feet and 0.2 m on toward the pipe, as hangF and hangEye; sitFloor's is PIPE_EYE). Moved on a path of
  // its own, the standing body walked into the bore ahead of the camera and you looked at your own backside.
  const SWING_END = 0.49, swing = t < SWING_END ? Math.min(1, under / 0.6) : 0;
  const clip = t < 0.1 ? (walk < 0.98 ? 'walk' : 'idle') : t < SWING_END ? 'reach' : 'sitFloor';
  const sw = 0.95 * swing;   // radians the hanging body's swung back about the hands, the legs forward and under
  const O = at(0, 0, 0), I1 = at(0, 1, 0), out = [I1[0] - O[0], I1[1] - O[1], I1[2] - O[2]];   // one local unit out of the mouth
  const fromEye = (dz, dy) => { const p = [EL[0] - out[0] * dz, EL[1] - out[1] * dz, EL[2] - out[2] * dz]; p[1] -= dy; return p; };
  let BB = BT;
  if (clip === 'reach') BB = T(lerp(lerp(lerp([W.E0[0], standF[1], W.E0[2]], standF, walk), hangF, pull), fromEye(-0.2 * Math.cos(sw) + 1.45 * Math.sin(sw), 1.45 * Math.cos(sw) + 0.2 * Math.sin(sw)), pull));
  else if (clip === 'sitFloor') BB = T(under < 1 ? fromEye(-E[0], E[1]) : at(0, seatZ, seatY));   // (the pelvis is E[0] back out of the bore from the eye)
  // ...and its floor is the bore's: never under it as the eye comes in off the swing
  if (clip === 'sitFloor') { const fl0 = T(at(0, 0, seatY))[2]; if (BB[2] < fl0) BB = [BB[0], BB[1], fl0]; }
  // ⚠ YOUR HEAD IS THE CAMERA: `pin` has the renderer move the posed body whole so its eyes are at this frame's camera
  // (gl/street-hd.js pinRows), whatever the placement above got wrong or the clip did with the head. Walking up, the
  // body's a step behind the eye as it always is in first person; from the moment you reach for the lip it's yours.
  const grip = sm(0.04, 0.16, t);
  W.body = { x: BB[0], y: BB[1], z: BB[2], hd: Math.atan2(fy, fx), clip, snap: clip === 'sitFloor', pin: { k: grip, back: FP_BODY.back * (1 - sm(0.08, 0.24, t)) },
    ...(clip === 'reach' ? { ph: Math.min(0.45, (t - 0.1) / 0.32) } : clip === 'sitFloor' ? { ph: Math.max(0, Math.min(0.999, rec)) } : {}),
    ...(clip === 'reach' && sw > 1e-3 ? { lean: [-fy / fl, fx / fl, -sw] } : {}) };
  const into = Math.atan2(fx, -fy) * 180 / Math.PI;
  const dy = ((into - W.yaw0 + 540) % 360) - 180;
  s.freeCam.rebase(ET[0] - (s.gx + v.x), ET[1] - (s.gy + v.y));
  // up at the lip as you go for it, down your legs on it, then on down the bore as you lie back
  // up at the top of the mouth as you go for it, along the bore as you pull up, down your legs as they go under,
  // then on down the bore as you lie back
  // ⚠ RADIANS: aimAt's pitch is radians. These were once written in degrees (28, -22...), which the clamp turned into
  // straight up, then straight down: the camera flipped over and you watched your own backside.
  const D = Math.PI / 180;
  // lying back, your gaze goes up with your face (the angle you've leant); raising your head brings it down your body
  const climbP = W.pitch0 + (28 * D - W.pitch0) * sm(0.05, 0.25, t) - 22 * D * pull - 30 * D * under;
  const pitch = climbP + (PIPE_LIE * lie * 0.85) * (1 - raise) + (-22 * D - climbP) * raise;
  s.freeCam.aimAt(W.yaw0 + dy * sm(0, 0.25, t), pitch);
  I.pipeCam = { z: ET[2] };
  // THIRD PERSON (V, extViewNow): a shot of its own, behind you and off one shoulder as you go up to it, then rising to
  // look down over the mouth into the bore as you lie back and go, so it never swings under you or through the pipe
  const cz = C + 0.45 + 0.5 * under;
  const camL = lerp(lerp(at(0.9, 2.6, 1.9), at(0.7, 1.9, cz), pull), at(0.25, 1.05 - 0.4 * lie, cz + 0.15), under);
  const look = at(0, -0.2 - slideIn * 0.7, lerp([0, hangY + 0.9, 0], [0, floor + 0.3, 0], under)[1]);
  const CT = T(camL), LT = T(look), cx = LT[0] - CT[0], cy = LT[1] - CT[1], cdz = LT[2] - CT[2];
  W.cam3 = { x: CT[0] - s.gx, y: CT[1] - s.gy, z: CT[2], yaw: Math.atan2(cx, -cy) * 180 / Math.PI, pitch: Math.atan2(cdz, Math.hypot(cx, cy)), roll: 0 };
}
// A THING CLOSE UP (phase F): examining a trophy case takes the camera round its Cup to turn it and read who's engraved
// on it, by the Stage's own room-closeup.js over the street view: its camera put on the street view's (owTakeCam), and
// put back where you stood when it shuts. 'target' is asked every frame, so a room rebuilt without the case shuts it.
let cupMods = null;
function owCupOpen(s, piece) {
  const I = s.inside, r = I?.room;
  if (!r || s.owCup) return;
  s.owCup = { room: r, id: piece.id, ui: null, home: owSeat(s, r) };
  if (!cupMods) cupMods = Promise.all([import('./room-closeup.js'), import('./gl/room-stadium.js'), import('../../../shared/room-layout.js')]);
  Promise.resolve(cupMods).then(([rc, rs, rl]) => {
    cupMods = [rc, rs, rl];
    const C = s.owCup;
    if (!C || C.room !== s.inside?.room) { s.owCup = null; return; }
    const target = () => {
      const L = C.room.L, p = L.placed?.find((q) => q.id === C.id);
      if (!p) return null;
      const c = rs.trophyCup(p), [fu, fv] = rl.facing(p.turn);
      if (!c.holds) return null;   // an empty case has nothing to go round
      const o = L.world(p.u, p.v, c.foot), f = L.world(p.u + fu, p.v + fv, c.foot);
      return { c: [o[0], o[2]], y0: o[1], y1: o[1] + (c.top - c.foot), front: Math.atan2(o[0] - f[0], o[2] - f[2]), near: c.r + 0.09, far: 1.6, ceil: o[1] + (c.lid - c.foot) - 0.03 };
    };
    C.ui = rc.createCloseup({ host: s.root, target, onClose: () => { C.shut = true; } });
    if (!C.ui.open(piece.label || piece.name)) { C.ui.dispose(); s.owCup = null; }
  }).catch((e) => { console.warn('[one-world] the close-up would not load:', e?.message); s.owCup = null; cupMods = null; });
}
function owCupStop(s) {
  const C = s.owCup;
  if (!C) return;
  if (C.ui?.on) C.ui.close();
  C.ui?.dispose();
  if (s.inside) s.inside.cupCam = null;
  if (C.home && C.room === s.inside?.room) owTakeCam(s, C.room, C.home, () => {});
  s.owCup = null;
}
function owCupTick(s, now) {
  const C = s.owCup;
  if (!C?.ui) return;
  if (C.shut || !C.ui.on || C.room !== s.inside?.room) { owCupStop(s); return; }
  const cam = C.ui.frame(now);
  if (cam) owTakeCam(s, C.room, cam, (c) => { s.inside.cupCam = c; });
}
// Turn to face somebody in the room, at their eye height (oneworld-people.js records: absolute tiles, z their floor).
const OW_FACE_EYE_M = 1.6;
function owFace(s, id) {
  const v = s.freeCam.view(), q = (owPeople(s) || []).find((r) => r.t === personToken(id));
  if (!v || !q) return;
  const dx = q.x - (s.gx + v.x), dy = q.y - (s.gy + v.y), d = Math.hypot(dx, dy);
  if (d < 1e-6) return;
  const dz = q.z + m2tf(q.clip === 'sit' ? OW_FACE_EYE_M * 0.72 : OW_FACE_EYE_M) - v.z;
  s.freeCam.aimAt(Math.atan2(dx, -dy) * 180 / Math.PI, Math.atan2(dz, d));
}
// ON THE SEAT: the camera goes to the seat's eye, facing the way it faces (the layout's `y`, `dir` and `pitch`, put
// through the room's matrix), and stays there (the eye in watchFoot, the feet in footBlock) until you get up. Where
// you stood is kept, and Get up or a step puts you back there.
const roomPt = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
// how far down a chair at a chessboard looks, of the way to the middle of the board: the rest keeps their face in view
const CHESS_LOOK = 0.74, CHESS_LEAN = [0.12, 0.16];   // the lean in over the board: metres forward, and up
function owSit(s, piece, verb, typed = false) {
  const I = s.inside, r = I.room, L = r.L, v = s.freeCam.view();
  const seat = seatFor(L.seats, piece.id, verb);
  if (!seat || !v) return false;
  const dir = seat.dir || [0, 1], P = roomPt(r.M, L.world(seat.u, seat.v, seat.y)), Q = roomPt(r.M, L.world(seat.u + dir[0], seat.v + dir[1], seat.y));
  // `body`: where your own body sits (fpSelf, extSelf): on the seat's spot, its floor raised by the seat's lift (a stool),
  // facing the way the seat faces, in absolute tiles as the crowd's records are
  // at a chessboard with a game of yours you lean in over it: from upright the back rank hides the pawns
  const ft = L.spec?.unit === 'ft' ? FT_PER_M : 1;
  const board = (L.placed || []).find((p) => p.form === 'games' && Math.hypot(p.u - seat.u, p.v - seat.v) < 1.6 * ft);
  if (board) P.splice(0, 3, ...roomPt(r.M, L.world(seat.u + dir[0] * CHESS_LEAN[0] * ft, seat.v + dir[1] * CHESS_LEAN[0] * ft, seat.y + CHESS_LEAN[1] * ft)));
  const F = roomPt(r.M, L.world(seat.u, seat.v, L.baseAt?.(seat.u, seat.v) || 0));
  const stool = stoolOf(L, seat);   // (a bar stool: one foot on the floor, actor-stool.js)
  const body = { x: r.gx + P[0], y: r.gy + P[1], z: F[2] + m2tf(seat.lift || 0), hd: Math.atan2(Q[1] - P[1], Q[0] - P[0]), ...(stool ? { stool: { lift: stool.lift, ring: stool.ring, near: stool.near, row: stool.row } } : {}) };
  I.sat = { piece: piece.id, z: P[2], body, lie: !!seat.lie, seat: L.seats.indexOf(seat), eye: [r.gx + P[0], r.gy + P[1], P[2]], from: { x: s.gx + v.x, y: s.gy + v.y, yaw: v.yaw, pitch: v.pitch } };
  s.freeCam.rebase(r.gx + P[0] - (s.gx + v.x), r.gy + P[1] - (s.gy + v.y));
  // sat at a chessboard you look down at it, not over it at whoever's opposite
  if (board) {
    const T = roomPt(r.M, L.world(board.u, board.v, (board.y0 || 0) + board.h)), yaw = Math.atan2(T[0] - P[0], -(T[1] - P[1])) * 180 / Math.PI;
    // from where your eye ends up, out in front of your neck (owSeatEyeTick)
    const e = FP_BODY.on ? seatEyeOff(body.hd, yaw, 1) : [0, 0, 0], far = Math.hypot(T[0] - P[0] - m2tf(e[0]), T[1] - P[1] - m2tf(e[1])), drop = T[2] - P[2] - m2tf(e[2]);
    let pitch = Math.atan2(drop, far || 1e-6) * CHESS_LOOK;
    // and the lens comes in until the board fills the picture, however tall or wide the window is
    const W = s.root?.clientWidth || 0, H = s.root?.clientHeight || 0;
    if (W && H) {
      const f = Math.max(viewLatFocal(W, { fovMul: 1 }), Math.min(W * 0.94, H * 0.9));
      I.sat.lens = board.id; s.freeCam.lensTo(f / viewLatFocal(W, { fovMul: 1 }));
      // ⚠ YOUR OWN BACK RANK HAS TO BE IN IT: aimed off the seat's own spot, 10 cm behind your eye, the picture's foot cut
      // through your second rank, and your king and rooks were under it. Down till the board's near edge is clear of the foot
      const near = Math.max(1e-6, far - m2tf(Math.min(board.w, board.d) * 0.33 / ft));
      pitch = Math.max(-1.35, Math.min(pitch, Math.atan2(drop, near) + Math.atan(H / 2 / f) * 0.84));
    }
    s.freeCam.aimAt(yaw, pitch);
  } else s.freeCam.aimAt(Math.atan2(Q[0] - P[0], -(Q[1] - P[1])) * 180 / Math.PI, seat.pitch || 0);
  if (!typed) s.foot.onMove(sitCmd(seat, piece, I.pieces));
  return true;
}
// YOUR EYES ON THE SEAT, each frame in first person: out in front of your own neck the way you're looking, at your
// height (seat-eye.js). The seat's eye alone is over the neck your body is cut at, so you looked down into it, and a
// tall body's neck was above it. Seen from behind (V) you're back on the seat's own spot, which that camera aims off.
// Anything else holding the camera (the PC, the card table, a talk, a scene) keeps it.
const SEAT_HELD = ['termCam', 'pokerCam', 'cookCam', 'chemCam', 'talkCam', 'joinCam', 'arrangeCam', 'morphCam', 'vatCam', 'cupCam', 'pipeCam'];
function owSeatEyeTick(s) {
  const I = s.inside, S = I.sat;
  if (!S.eye || S.lie || S.scope || s.sceneNow || s.cineNow || s.owPipe || I.talkCur || SEAT_HELD.some((c) => I[c])) return;
  const v = s.freeCam.view();
  if (!v) return;
  const d = s.extView || !FP_BODY.on ? [0, 0, 0] : seatEyeOff(S.body.hd, v.yaw, 1);   // (k 1: in first person your body is the eye's size, fpSelf)
  s.freeCam.rebase(S.eye[0] + m2tf(d[0]) - (s.gx + v.x), S.eye[1] + m2tf(d[1]) - (s.gy + v.y));
  S.z = S.eye[2] + m2tf(d[2]);
}
function owStand(s) {
  const I = s.inside, at = I?.sat?.from, v = s.freeCam.view();
  if (!at) return;
  const scope = I.sat.scope, helm = I.sat.helm;
  if (I.sat.lens) { s.freeCam.lensTo(1); if (s.owChessCam) { s.owChessCam = 0; s.extView = null; } }
  I.sat = null;
  // up from the chair at a computer: its camera goes with you, or its seated eye height stays on at your standing
  // spot and you're drawn half into the floor; and its 'home' (the chair) is dropped, or closing the screen puts you back in it
  if (I.termCam || s.owTerm) { I.termCam = null; s.owTerm = null; s.foot?.spin.clear(); }
  if (v) { s.freeCam.rebase(at.x - (s.gx + v.x), at.y - (s.gy + v.y)); s.freeCam.aimAt(at.yaw, at.pitch); }
  if (scope) { owScopeEnd(s, scope); return; }   // nothing to tell the server: you never sat
  if (helm) { s.owHelm?.ui.letGo(); if (!helm.told) s.foot.onMove('helm leave'); return; }   // (nor at a wheel, but it has to know nobody's got it)
  s.foot.onMove('stand');
}
// ── A TELESCOPE IN THE ROOM (owScope) ──
// The fitting the server named (`stand.fid`, plugins/freelook standBlock) is found among the room's pieces, and your eye
// goes to its eyepiece the way a seat puts it on the seat (owSit, whose `sat` it rides: the walk holds still, the body
// stands at it). O steps back. There is no orbit: the camera is on its feet (freecam.js refuses an orbit standing), and
// there's no walking either, so W and S are the zoom.
//
// ⚠ THROUGH IT YOU SEE WHAT IT SEES, NEVER THE TELESCOPE. Your eye used to go to the end of the tube and the frame was
// the room from there, so the brass, the tripod and the rail filled the glass. The eye is over the pivot, at the height
// you stand, and nothing nearer than it can focus is drawn (scopeNear, windshield.js makeCam `nearMin`): not the tube,
// not the rail, not you, not somebody at your elbow. From behind (V) the room is drawn as it is and mouse-look turns the
// tube: owScopeTick turns the piece's `aim` to where you look and builds the room again when it has moved.
const SCOPE_LEASH = 1e-4;           // tiles: a telescope you can't walk off (freecam's leash clamps any step to this)
const SCOPE_REMESH_MS = 220, SCOPE_REMESH_DEG = 1.5;   // how often, and after how much turn, the tube is built again
// its shortest and longest magnification and the one it opens at (the first two powers of freecam's TUBE_STEP apart);
// how high your eye is and how near it can focus, metres: past the tube itself (a room with walls), and on a deck
const SCOPE = { min: 4, open: 6, max: 4 * Math.pow(TUBE_STEP, 16), eyeM: 1.6, tubeM: 1.2, nearM: 3.2 };
// ⚠ DETAIL TO THE END OF THE DRAW DISTANCE (34 tiles): downtown is 25 from the Solenne, where the naked eye's rings have
// already stripped a tower to its mass and put its signs out, and at 20x that's the building you're looking at. The
// field is a few degrees wide, so little of it is ever drawn.
const SCOPE_TUNE = { ...STAND_TUNE, lodNear: 36, lodFar: 44, decoFar: 36, glowFar: 36, shadowFar: 34 };
const scopeLensOn = (cam) => cam.setLens(SCOPE.max, SCOPE.open, SCOPE.min);
// your eye is at an eyepiece this frame: the room's telescope and not seen from behind (V), or a vantage that is one
const atEyepiece = (s) => (s.inside?.sat?.scope ? !s.extView : !!s.stand?.scope);
// HOW NEAR IT SEES, metres down the glass. Focused on the city, a rail four metres off is a smear you look straight past, so
// on an open deck everything out to the deck's own edge the way you're looking is left out, across the width of the
// field. Pointed at the deck itself it's focused on the deck (`deck`). Under a roof only the tube goes: a wall is a wall.
function scopeNear(s, v) {
  const r = s.inside?.sat?.scope ? s.inside.room : null, L = r?.L;
  if (!L?.spec || !r.M) return { m: SCOPE.nearM, deck: false };
  if (!L.spec.open) return { m: SCOPE.tubeM, deck: false };
  const a = roomUV(s, r, v.x, v.y), half = 36 / v.fov;
  if (!a) return { m: SCOPE.nearM, deck: false };
  let edge = 0, mid = 0;
  for (const off of [-half, 0, half]) {
    const Y = (v.yaw + off) * Math.PI / 180, b = roomUV(s, r, v.x + Math.sin(Y) * 0.05, v.y - Math.cos(Y) * 0.05);
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, du = (b[0] - a[0]) / n, dv = (b[1] - a[1]) / n;
    const tu = Math.abs(du) > 1e-4 ? ((du > 0 ? L.w / 2 : -L.w / 2) - a[0]) / du : 1e9, tv = Math.abs(dv) > 1e-4 ? ((dv > 0 ? L.d : 0) - a[1]) / dv : 1e9;
    const e = Math.max(0, Math.min(tu, tv)) * Math.cos(off * Math.PI / 180);
    edge = Math.max(edge, e); if (!off) mid = e;
  }
  const floor = v.pitch < 0 ? SCOPE.eyeM / Math.tan(-v.pitch) : 1e9;
  if (floor < mid) return { m: Math.max(SCOPE.tubeM, Math.min(SCOPE.nearM, floor * 0.6)), deck: true };
  return { m: Math.max(SCOPE.nearM, edge * Math.cos(v.pitch) + SCOPE.eyeM * Math.abs(Math.sin(v.pitch)) + 0.8), deck: false };
}
export const _scopeTest = { SCOPE, scopeNear, scopeFirstLook };   // scripts/client/freelook-smoke.mjs
// Which way to point one nobody has touched: at the most of the skyline, the tall and the near counting for more.
function scopeFirstLook(s) {
  const m = s.map, R = m ? (m.length - 1) / 2 : 0, bins = new Float32Array(72);
  for (let j = 0; j < (m?.length || 0); j++) for (let i = 0; i < (m[j]?.length || 0); i++) {
    const c = m[j][i], x = i - R, y = j - R, d = Math.hypot(x, y);
    if (!c?.bt || d < 5) continue;
    const a = Math.round((Math.atan2(x, -y) * 180 / Math.PI + 360) / 5) % 72, w = Math.min(60, c.flr || 1) / d;
    for (let k = -3; k <= 3; k++) bins[(a + k + 72) % 72] += w * (1 - Math.abs(k) / 4);   // (a cluster beats one near tower)
  }
  let best = -1;
  for (let k = 0; k < 72; k++) if (bins[k] > (best < 0 ? 0 : bins[best])) best = k;
  return best < 0 ? null : best * 5;
}
// the keys at the eyepiece: W and S draw the tube out and in, the arrows turn it, and what a hand does in a room waits
function scopeKey(s, e, k, down) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (k === 'w' || k === 's' || k === '=' || k === '+' || k === '-' || k === '_') { if (down) s.freeCam.zoomBy(k === 'w' || k === '=' || k === '+' ? 1.09 : 1 / 1.09); return true; }
  if (k.startsWith('arrow')) return s.freeCam.onKey(k, down) || true;
  return k.length === 1 && ' acdfgxz123456789'.includes(k) && !(k === 'c' && !s.foot);
}
// WHAT THE GLASS IS DOING THIS FRAME (gl/scope-lens.js), as plain data so it goes to the street's worker with the view:
// black and out of focus as your eye comes to it, then open and pulled sharp; soft again while the tube slides; a shadow
// from the side when you swing it faster than your eye keeps up; and warm air swimming in a long view on a clear day.
const smooth01 = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
function scopeLensNow(s, now, hour, weather) {
  if (!atEyepiece(s)) { if (s.scopeEye) { s.scopeEye = null; scopeCaption(s, 0); } return null; }
  const v = s.freeCam.view();
  if (!v) return null;
  const N = scopeNear(s, v);
  const E = s.scopeEye || (s.scopeEye = { t0: now, t: now - 16, yaw: v.yaw, pitch: v.pitch, fov: v.fov, blur: 1, sx: 0, sy: 0, deck: N.deck, near: N.m });
  // from the city to the deck under you and back is a change of focus, so it's soft as it goes over
  if (E.deck !== N.deck) { E.deck = N.deck; E.blur = 0.8; }
  E.near = N.m;
  const dt = Math.min(0.1, Math.max(0.004, (now - E.t) / 1000)), calm = prefersReducedMotion();
  const turn = (((v.yaw - E.yaw) % 360) + 540) % 360 - 180, lift = (v.pitch - E.pitch) * 180 / Math.PI;
  // how fast the picture goes by, 1 at about six fields a second
  const lim = (x) => Math.max(-1, Math.min(1, x * v.fov / dt / 420)), rx = lim(turn), ry = lim(-lift);
  const to = (a, b) => a + (b - a) * (1 - Math.exp(-dt / (Math.abs(b) > Math.abs(a) ? 0.12 : 0.3)));
  E.sx = to(E.sx, rx); E.sy = to(E.sy, ry);
  const slide = Math.abs(Math.log(v.fov / E.fov)) / dt;
  E.blur = Math.max(Math.min(0.55, slide * 0.32 - 0.04), E.blur * Math.exp(-dt / 0.26));
  if (E.blur < 0.01) E.blur = 0;
  E.t = now; E.yaw = v.yaw; E.pitch = v.pitch; E.fov = v.fov;
  const mag = v.fov * LENS_MID, day = Math.max(0, Math.sin((hour - 6.5) / 12 * Math.PI)), warm = !weather || weather === 'clear' ? 1 : 0.35;
  scopeCaption(s, mag);
  return {
    open: smooth01((now - E.t0 - 120) / 650), blur: calm ? 0 : E.blur, swing: calm ? [0, 0] : [E.sx, E.sy],
    seeing: calm ? 0 : smooth01((mag - 9) / 40) * (0.25 + 0.75 * day) * warm, t: (now / 1000) % 1000,
  };
}
// The magnification and the keys, in the black beside the glass. The keys go after a few seconds; the number stays.
function scopeCaption(s, mag) {
  if (!mag) { s.scopeCap?.el.remove(); s.scopeCap = null; return; }
  if (!s.scopeCap) {
    const el = document.createElement('div'), num = document.createElement('b'), how = document.createElement('span');
    el.className = 'fl-scope-cap';
    const stars = !!(s.stand?.stars || s.inside?.sat?.scope?.stars), key = s.foot ? 'K' : 'C';
    how.textContent = freeCamTouchUI() ? 'Pinch to zoom' : 'Wheel, or W and S, to zoom\n' + (stars ? 'Hold ' + key + ' for the star chart\n' : '') + 'O to step back';
    el.appendChild(num); el.appendChild(how);
    s.root?.appendChild(el);
    s.scopeCap = { el, num };
  }
  const n = Math.round(mag) + '×';
  if (s.scopeCap.num.textContent !== n) s.scopeCap.num.textContent = n;
}
function scopeFrame(r, p) {
  const L = r.L, [fu, fv] = facing(p.turn || 0), su = -fv, sv = fu;
  // a point in the piece's own frame (room-kit.js frame: x across, z out of its front, y up) in the frame's tiles
  const at = (x, y, z) => { const q = roomPt(r.M, L.world(p.u + su * x + fu * z, p.v + sv * x + fv * z, (p.y0 || 0) + y)); return [r.gx + q[0], r.gy + q[1], q[2]]; };
  const o = at(0, 0, 0), F = at(0, 0, 1), X = at(1, 0, 0);
  const bear = (a) => Math.atan2(a[0] - o[0], -(a[1] - o[1])) * 180 / Math.PI;
  const B = bear(F), dx = ((bear(X) - B) % 360 + 540) % 360 - 180;
  return { at, B, side: dx >= 0 ? 1 : -1 };
}
// where your eye is at it, in the frame's tiles: over the pivot (which is where the tube turns, so a turn never moves it),
// at the height you stand
const scopeEyeAt = (Fr, p) => Fr.at(0, Math.max(SCOPE.eyeM, (p.h || 1.4) * 0.68 + 0.02), 0);
function owScope(s, stand) {
  const I = s.inside, r = I?.room, v = s.freeCam.view();
  if (!r?.L || !r.M || !v || I.sat) return false;
  const placed = r.L.placed || [];
  const p = placed.find((q) => stand.fid != null && String(q.id) === String(stand.fid)) || placed.find((q) => q.form === 'telescope');
  if (!p) return false;
  const piece = (I.pieces || []).find((q) => String(q.id) === String(p.id));
  const Fr = scopeFrame(r, p), first = piece?.aim ? null : scopeFirstLook(s);
  const a = piece?.aim || (first == null ? { yaw: 0, pitch: 0 } : { yaw: Fr.side * (((first - Fr.B) % 360 + 540) % 360 - 180) * Math.PI / 180, pitch: 0 });
  const eye = scopeEyeAt(Fr, p), foot = Fr.at(0, 0, -(p.d || 0.6) / 2 - 0.35);
  // you stand behind its eyepiece, facing along the tube
  const o = Fr.at(0, 0, 0), body = { x: foot[0], y: foot[1], z: o[2], hd: Math.atan2(o[1] - foot[1], o[0] - foot[0]), clip: 'idle' };
  I.sat = { piece: p.id, z: eye[2], body, clip: 'idle', from: { x: s.gx + v.x, y: s.gy + v.y, yaw: v.yaw, pitch: v.pitch },
    scope: { id: p.id, Fr, p, aim: { ...a }, sent: { ...a }, at: 0, label: stand.label, stars: !!stand.stars } };
  s.owScoped = I.sat.scope;
  s.freeCam.rebase(eye[0] - (s.gx + v.x), eye[1] - (s.gy + v.y));
  s.freeCam.aimAt(Fr.B + Fr.side * a.yaw * 180 / Math.PI, a.pitch);
  scopeLensOn(s.freeCam);
  s.extView = null;
  s.root?.classList.add('fl-scope');
  s.foot.onMove('telescope release');   // the server's viewer row goes; this view keeps the pane
  return true;
}
function owScopeTick(s, now) {
  const S = s.inside.sat.scope, v = s.freeCam.view();
  if (!v) return;
  const r = s.inside.room;
  if (r?.L && r.M) S.Fr = scopeFrame(r, S.p);   // where the room is now: a ship's telescope goes with her
  S.aim = { yaw: S.Fr.side * ((((v.yaw - S.Fr.B) % 360) + 540) % 360 - 180) * Math.PI / 180, pitch: v.pitch };
  const eye = scopeEyeAt(S.Fr, S.p), ext = !!s.extView;
  s.inside.sat.z = eye[2];
  // the eyepiece and its lens are your eye's; from behind (V) it's the room at an ordinary lens
  s.root?.classList.toggle('fl-scope', !ext);
  if (ext !== !!S.ext) { S.ext = ext; if (ext) s.freeCam.setLens(); else scopeLensOn(s.freeCam); }
  if (!ext) { s.freeCam.rebase(eye[0] - (s.gx + v.x), eye[1] - (s.gy + v.y)); return; }   // the tube isn't in the picture, so it's built where you left it (scopeAim, on O and on V)
  const turned = Math.max(Math.abs(S.aim.yaw - S.sent.yaw), Math.abs(S.aim.pitch - S.sent.pitch)) * 180 / Math.PI;
  if (turned > SCOPE_REMESH_DEG && now - S.at > SCOPE_REMESH_MS) scopeAim(s, S, now);
}
function scopeAim(s, S, now) {
  S.at = now; S.sent = { ...S.aim };
  const I = s.inside, aim = { yaw: +S.aim.yaw.toFixed(3), pitch: +S.aim.pitch.toFixed(3) };
  if (!I) return;
  I.pieces = (I.pieces || []).map((q) => (String(q.id) === String(S.id) ? { ...q, aim } : q));
  if (owRepiece(I.zone, I.pieces)) keepInteriors(s, allSentInteriors());
}
function owScopeEnd(s, S) {
  s.owScoped = null;
  if (S.aim) scopeAim(s, S, performance.now());   // the tube stays where you left it
  s.freeCam.setLens();
  s.root?.classList.remove('fl-scope');
}
// A click on the picture, inside: the piece in that direction within reach holds the card, as a click on a piece does
// on the Stage (`held`); a click on nothing lets it go. The bearing under the pointer is worked from GLASS's own lens
// (windshield.js viewLatFocal), the way packViewNow works the other way.
// the vending machine's button or plug under the crosshair (room-vendor.js hitAt at the picture's middle); null if none
const isVendor = (p) => !!(p && p.form === 'vendor' && p.vend);
function owVendAim(s) {
  const el = s.owGlassEl, v = s.freeCam?.view(), r = s.inside?.room;
  if (!el || !v || !r || !s.owVend?.ui) return null;
  const box = el.getBoundingClientRect();
  if (!box.width) return null;
  return s.owVend.ui.hitAt(box.width / 2, box.height / 2, box.width, box.height, roomUV(s, r, v.x, v.y));
}
function owClick(s, e, el) {
  if (fightFeelPick(e.clientX, e.clientY)) return;   // a click on an enemy in a fight targets it (fight-feel.js)
  if (!s.inside) { streetClick(s, e, el); return; }
  // a button on the set's picture first, in this same event (going full screen needs the click's own turn), and before
  // the seat's return below: you watch television sitting down
  if (owTvPress(s, e, el)) return;
  const I = s.inside, v = s.freeCam.view(), r = I?.room;
  if (I?.sat?.helm && s.owHelm) { const b = el.getBoundingClientRect(); if (b.width) s.owHelm.ui.press((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height, b.width, b.height); return; }
  if (!I || !v || !r || I.sat) return;
  const box = el.getBoundingClientRect();
  if (!box.width) return;
  // a vending machine's button or plug under the pointer is pressed (room-vendor.js hitAt, by the picture GLASS drew)
  if (I.join) { I.join.scene.skip(); return; }
  const vh = s.owVend?.ui.hitAt(e.clientX - box.left, e.clientY - box.top, box.width, box.height, roomUV(s, r, v.x, v.y));
  if (vh) { if (vh.act.verb === 'vendpress') s.owVend.ui.press(vh.piece.id, vh.act.item); s.foot.onMove(vh.act.cmd); return; }
  // a lift's call button is pressed
  const lb = owCallHit(s, r, v, e.clientX - box.left, e.clientY - box.top, box.width, box.height);
  if (lb) { owLiftCall(s, lb.to); return; }
  // the hangar's or the dealer's screen, from within reach of it (room-hangar-kiosk.js)
  if (!s.owMorph && s.owHoist?.room === r && s.owHoist.ui.kiosk?.over(e.clientX, e.clientY)) { owKioskStart(s); return; }
  const nx = (e.clientX - box.left - box.width / 2) / (box.width / 2), tanH = (box.width / 2) / viewLatFocal(box.width, { fovMul: v.fov || 1 });
  const piece = facedAlong(s, r, v, (v.yaw || 0) + Math.atan(nx * tanH) * 180 / Math.PI);
  // (a click only picks a piece out, a holosign too: F uses it)
  I.held = piece ? { piece: piece.id, at: [s.gx + v.x, s.gy + v.y] } : null;
  s.owCardAt = 0;
}
// The room of the building you're in that's free at a point, if any.
function roomAt(s, x, y) {
  const I = s.inside;
  // ⚠ YOUR OWN ROOM FIRST. A doorway's walkable strip runs a step into the next room, so near a door two rooms' floors
  // overlap; the hall coming first in the list made every step at Residence 24's bedroom door "another room's floor",
  // and insideBlock held you there in every direction (2026-12-07)
  if (I.room?.L) { const p = roomUV(s, I.room, x, y); if (p && roomFree(I.room.L, p[0], p[1], I.ground)) return I.room; }
  for (const r of s.interiors || []) {
    if (r.gx !== I.gx || r.gy !== I.gy || !sameStorey(r, I.room)) continue;
    const p = roomUV(s, r, x, y);
    if (p && roomFree(r.L, p[0], p[1], I.ground)) return r;
  }
  return null;
}
// A step inside: into free floor of any room on this floor, or out through a doorway of the room you're in. A
// doorway to another room sends its move; the street door sends its own, and the server's window takes you out.
// ⚠ A SHUT DOOR IS A WALL, inside as on the Stage (room-lock.js `enter` and `fence`): a step through a doorway whose
// lock doesn't let you (client/shared/room-locks.js lockLetsThrough) stops there, and its card says what you can do.
// Without this the step was taken here and refused by the server, and you stood in a room it said you weren't in.
function owDoorLets(s, o) {
  // a lift car's doors are sealed while it rides (freelookRide): nobody steps out between floors, as on the Stage
  const ride = s.owLD?.ride;
  if (ride && performance.now() < ride.until && s.inside?.room && isCarRoom(s.inside.room)) { s.inside.bumped = { to: o.to, t: performance.now() }; return false; }
  // and from its landing a lift's doors are a wall till the car's there and they've opened wide enough to walk through.
  // Walking into them does nothing: the button beside them calls it (owLiftCall)
  if (o.lift && s.inside?.room && !isCarRoom(s.inside.room)) return liftStands(o.to, s.inside.room.zone) && (s.owLD?.k.get(o.to + '@' + s.inside.room.zone) ?? 1) < 0.5;
  const k = (s.inside?.locks || []).find((q) => q.to === o.to);
  // (its leaf slides back for you, as walking into it does on the Stage, room-lock.js enter)
  if (lockLetsThrough(k)) {
    (k?.wing ? s.owWingLock : s.owLock)?.ui.enter(o.to);
    // ⚠ THE STEP OPENS THE DOOR FOR REAL. Only sliding the leaves here left the server's door shut, so they were drawn
    // shut and you walked through them (a wing's doors have no leaves to slide at all): Residence 24's bedroom, 2026-12-10
    if (k && !k.open && !k.glass && k.dir) { k.open = true; s.foot.onMove?.(`open door ${k.dir}`); }
    return true;
  }
  s.inside.bumped = { to: o.to, t: performance.now() };
  s.owCardAt = 0;
  return false;
}
const OW_LIFT_MS = 1500;
// how far short of a door into another building the step through it is taken: just off the leaf
const OW_LINK_M = 0.35;
// ⚠ A STEP THROUGH A DOORWAY OR UP A FLIGHT IS TAKEN HERE BEFORE THE SERVER ANSWERS, so a move it refused or never got
// (a dropped socket) left you in a room it said you weren't in. As on the Stage (room-stage.js S.going): with no
// `room_view` for the room in OW_GOING_MS you're put back where you stepped from, in the room you were in.
const OW_GOING_MS = 1800;
function owGoing(s, x0, y0, dir = null) {
  const I = s.inside;
  I.going = { room: I.room, zone: I.zone, at: [s.gx + x0, s.gy + y0], yaw: s.freeCam.view()?.yaw, t: performance.now(), dir, tries: 0 };
}
// ⚠ NO ROOM_VIEW ISN'T ALWAYS A REFUSAL. A reconnect drops the server's note that you're watching the room (plugins/
// roomstage player.logout), and then a step it took comes back as plain text. So the room the server last said you're
// in (state.currentZone, from `move`) decides: in the new room, you stay and the room is asked for again (`room`);
// still in the old one, you're put back.
function owGoingTick(s, flash) {
  const I = s.inside, g = I?.going;
  if (!g || performance.now() - g.t < OW_GOING_MS) return;
  if (state.currentZone && state.currentZone === I.zone) { I.going = null; s.foot.onMove('room'); return; }
  // ⚠ WHERE YOUR BODY STANDS IS WHERE YOU ARE. A slow or dropped answer used to put you back in the room you'd left,
  // over and over (the Hostel Takeover's bathroom, David, 2026-12-10). The step is sent again from where you stand; a
  // door that's really shut to you is held by the client's own lock list before you ever get here (owDoorLets).
  // ⚠ ASK FIRST, NEVER SEND THE STEP BLIND. A step the server took but answered slowly, sent again, walked you on through
  // a second door and owArrive snapped you there (Solenne 24, David, 2026-12-12). `room` asks where it has you, and only
  // an answer that you're still in the room you left sends the step again (freelookTakeRoom).
  if (g.dir && g.tries < 3) { g.tries++; g.t = performance.now(); g.asked = true; s.foot.onMove('room'); return; }
  I.going = null;
  if (g.dir) { flash?.('The server lost track of you. Asking where you are.'); s.foot.onMove('room'); return; }
  I.stairTo = null;
  const v = s.freeCam.view(), wasStair = g.room && !sameStorey(g.room, I.room);
  I.room = g.room; I.zone = g.zone; if (g.room) { I.gx = g.room.gx; I.gy = g.room.gy; }
  if (v) { s.freeCam.rebase(g.at[0] - (s.gx + v.x), g.at[1] - (s.gy + v.y)); if (g.yaw != null) s.freeCam.aimAt(g.yaw, v.pitch); }
  flash?.(wasStair ? "You can't get that way." : "The door won't let you through.");
}
// The lift went as you stepped into it (`elevator_wait`, plugins/elevator): you're back on the landing, where you were
// standing, and it's been called again.
export function freelookLiftWait(msg) {
  const s = st, I = s?.inside, g = I?.going;
  if (!g?.room || I.zone !== msg?.car || g.zone !== msg.zone) return false;
  I.going = null;
  const v = s.freeCam.view();
  I.room = g.room; I.zone = g.zone; I.gx = g.room.gx; I.gy = g.room.gy;
  if (v) s.freeCam.rebase(g.at[0] - (s.gx + v.x), g.at[1] - (s.gy + v.y));
  s.flash?.('The doors shut before you got in. The elevator is coming back.', 3000);
  return true;
}
// ── INSIDE: WHERE YOUR BODY STANDS IS WHERE YOU ARE ──────────────────────────
// (David, 2026-12-10) The walk decides the room, and the server is told. A doorway is a line across its opening at the
// middle of its wall: a step that crosses it, inside the opening's width, takes you into the room beyond, at once and
// where you stand; `move <dir>` is sent and nothing waits for the answer. A shut door is a wall: the step is tested a body
// ahead (OW_BODY_M), so it stops you short of its leaves, never with your eye in them. There is no "are you at the wall"
// test and no putting you back: only a crossing, and the door's lock.
const OW_BODY_M = 0.3;
// (a shut street door from inside is met at arm's length, as from outside: SHUT_STAND)
const OW_SHUT_M = 0.8;
// the opening a step from pa to pb (room metres) goes through: its line crossed, inside its width. Never a stair.
function owThrough(L, pa, pb) {
  for (const o of doorwaysOf(L.spec)) {
    if (o.kind === 'stair') continue;
    const mid = WALL_T / 2, a = openingPast(L, o, pa) - mid, b = openingPast(L, o, pb) - mid;
    if (!(a <= 0 && b > 0)) continue;
    const along = o.wall === 'front' || o.wall === 'back' ? pb[0] : pb[1];
    if (along >= o.a && along <= o.b) return o;
  }
  return null;
}
// The street door is open to walk out of: F opened it, its row stands open (`open door`, or Open on its card, which takes
// F first at a door with a lock), or it's a depot's roller, up while you're under it. Only F's own timer counted before,
// so a depot let you in and never out.
function owStreetDoorUp(s, d) {
  const now = performance.now();
  return (d.hold || 0) > now || (!!d.held && !d.locked) || (s.foot.bays?.get(`${d.gx},${d.gy}`)?.hold || 0) > now;
}
function owShutHint(s) {
  const I = s.inside;
  if (performance.now() - (I.doorHint || 0) > 4000) { I.doorHint = performance.now(); s.flash?.('The door is shut. Press F to open it.', 2500); }
}
function insideBlock(s, x0, y0, x1, y1) {
  const I = s.inside;
  const p0 = roomUV(s, I.room, x0, y0);
  const wingOf = (q) => q?.L?.spec?.wing_of || null;
  const ok = (x, y) => {
    if (I.stairTo || s.owStairs) return false;   // on the way up or down: owStairTick moves you next frame (owStairsTick, behind a stairs door)
    // walking in at the street door (owGlideIn): the glide is carrying you in at walking pace
    if (I.glide) return false;
    const L = I.room.L, ps = roomUV(s, I.room, x, y);
    if (L.spec?.void && !ps) return false;
    // the doorway this step crosses, and the one a body ahead of it (a shut door stops you there)
    let os = p0 && ps ? owThrough(L, p0, ps) : null;
    const du = ps && p0 ? ps[0] - p0[0] : 0, dv = ps && p0 ? ps[1] - p0[1] : 0, n = Math.hypot(du, dv);
    const ahead = !os && n > 1e-9 ? owThrough(L, p0, [ps[0] + du / n * OW_BODY_M, ps[1] + dv / n * OW_BODY_M]) : null;
    const reach = !os && n > 1e-9 ? owThrough(L, p0, [ps[0] + du / n * OW_SHUT_M, ps[1] + dv / n * OW_SHUT_M]) : null;
    if (reach?.kind === 'front' && !L.spec?.void && openingPast(L, reach, ps) > openingPast(L, reach, p0) && !(s.interiors || []).some((q) => q.zone === reach.to)) {
      const sd = owStreetDoorOf(s, reach.dir);
      if (sd && !owStreetDoorUp(s, sd)) { owShutHint(s); return false; }
    }
    // (a lift's doors too, wherever its car is drawn at this landing: they're a wall till they've opened for you)
    if (ahead?.dir && !L.spec?.void && (!ahead.lift || (s.interiors || []).some((q) => q.zone === ahead.to && q.stop === I.zone))) {
      if (!owDoorLets(s, ahead)) return false;
      const sd = !(s.interiors || []).some((q) => q.zone === ahead.to) ? owStreetDoorOf(s, ahead.dir) : null;
      if (sd && !owStreetDoorUp(s, sd)) { owShutHint(s); return false; }
    }
    // ⚠ WHERE TWO ROOMS DON'T QUITE MEET (the hostel's desk and kitchen), you can stand past this room's doorway line
    // without having crossed it on this step: a step onto the floor of the room it opens on takes you there too
    if (!os && ps && p0) {
      const r2 = roomAt(s, x, y);
      if (r2 && r2 !== I.room) os = doorwaysOf(L.spec).find((o) => o.kind !== 'stair' && o.dir && o.to === r2.zone && openingPast(L, o, ps) > WALL_T / 2) || null;
    }
    // a flight: crossed at the line where your eye goes through the floor (room-layout.js openingCrossed)
    if (!os && ps) { const st = openingCrossed(L, ps, I.ground); if (st?.kind === 'stair' && st.dir) os = st; }
    if (os) {
      // ⚠ THE PROLOGUE'S CUBES ARE ONE WAY. The way back (no `dir`) and the way on while it's still shut are wall
      if (L.spec?.void && (!os.dir || doorOpen(L.spec) < 1)) return false;
      if (!os.dir) return false;   // an opening that goes nowhere: a wall
      // ⚠ THE PROLOGUE'S CUBES (spec.void) ARE EACH ON THEIR OWN TILE: void to void, the next cube is taken wherever it stands
      const voidTo = (q) => !!(q.L?.spec?.void && L.spec?.void);
      const next = (s.interiors || []).find((q) => q.zone === os.to && ((q.gx === I.gx && q.gy === I.gy) || voidTo(q)) && (!q.stop || q.stop === I.zone));
      // ⚠ A WING (flags.room.wing_of) IS ITS ROOM'S FLOOR: between a room and its wing nothing is sent
      if (next && (wingOf(next) === I.zone || (wingOf(I.room) && next.zone === I.zone))) { I.room = next; return true; }
      if (next) {
        if (!owDoorLets(s, os)) return false;
        const zone = wingOf(next) || next.zone;
        owGoing(s, x0, y0, os.dir);
        s.foot.onMove?.(os.dir);
        // a flight, or a prologue cube: stood on it by owStairTick (a flight keeps you where you are on its treads)
        if (os.kind === 'stair' || L.spec?.void) {
          const across = os.kind === 'stair' ? 0 : (os.wall === 'front' || os.wall === 'back' ? ps[0] : ps[1]) - (os.a + os.b) / 2;
          I.stairTo = { room: next, from: I.room.zone, across, side: os.wall };
          // (whoever's on the flight with you is still on it from up here)
          if (os.kind === 'stair') I.walks = owStairCross(s, next, zone, performance.now());
          I.room = next; I.zone = zone; I.gx = next.gx; I.gy = next.gy;
          I.people = []; I.routes = routesOf([], performance.now());
          return false;
        }
        // a doorway: you're in the next room, where you stand, now
        I.room = next; I.zone = zone; I.gx = next.gx; I.gy = next.gy;
        I.people = []; I.routes = routesOf([], performance.now());
        return true;
      }
      // a lift's doors from its landing: the move goes (once a beat) and you stay on the landing
      // ⚠ AND A FLIGHT TO A FLOOR THAT ISN'T HERE YET (a tall building's come a few at a time, plugins/freelook sendFloors):
      // the same, and the answer stands you in it. It fell through to the street door below, which took you out of the
      // building, and the whole view was stood up again behind its loading screen (the Penthouse, 2026-12-24).
      if (os.lift || os.kind === 'stair') {
        const t = performance.now();
        if (t - (I.liftAsked || 0) > OW_LIFT_MS) { I.liftAsked = t; s.foot.onMove?.(os.dir); }
        return false;
      }
      // out of the building
      if (!(s.interiors || []).some((q) => q.zone === os.to)) {
        if (!owDoorLets(s, os)) return false;
        // ⚠ NO AUTOMATIC DOORS FROM INSIDE EITHER: the street door is a wall until F opens it (owStreetDoorF)
        const sd = owStreetDoorOf(s, os.dir);
        if (sd && !owStreetDoorUp(s, sd)) { owShutHint(s); return false; }
        // ⚠ OUT OF A DOCKED SHIP'S DOOR, ONTO HER LADDER (plugins/yacht, the walk ashore)
        const head = I.room.vessel ? ladderHead(s, I.gx, I.gy) : null;
        if (head) {
          const v = s.freeCam.view();
          s.inside = null; owPanoStop(s);
          if (v) { s.freeCam.rebase(head.x - (s.gx + v.x), head.y - (s.gy + v.y)); s.freeCam.aimAt(head.yaw, -18); }
          s.foot.lift = head.z; s.foot.boarding = true;
          s.foot.pending = { t: performance.now(), back: [head.x, head.y] }; s.foot.onMove?.(os.dir);
          return false;
        }
        filmNote(s, I.room, x0, y0);   // a room with a film for the first way out of it (owFilmTick)
        // ⚠ OUT AT THE HEIGHT YOU STOOD AT. `lift` kept the paving's 18 cm from when you walked in, so your eye jumped it in
        // the frame you came out (the Meridian, 2026-12-25). From the room's floor, footLift eases you up onto the paving.
        s.foot.lift = Math.max(0, owFloorZ(s));
        s.inside = null; owPanoStop(s); s.foot.walkIn = null; s.foot.pending = { t: performance.now(), back: [s.gx + x0, s.gy + y0] }; s.foot.onMove?.(os.dir);
        s.foot.outOf = I.gx + ',' + I.gy;   // the street door you left by doesn't take you back in (watchFoot)
        return true;
      }
      return false;   // a room of this building that isn't drawn here (another storey's): a wall till it is
    }
    // A DOOR INTO ANOTHER BUILDING (room-layout.js linkDoorsOf: Gate C and the bleachers): a shut door on the wall, and
    // the far room stands on its own tile, so the move goes (once a beat, as at a lift) and the answer stands you in it
    if (ps && p0 && n > 1e-9) {
      const far = [ps[0] + du / n * OW_LINK_M, ps[1] + dv / n * OW_LINK_M];
      const lk = linkDoorsOf(L.spec).find((o) => {
        const along = o.wall === 'front' || o.wall === 'back' ? ps[0] : ps[1];
        return along >= o.a && along <= o.b && openingPast(L, o, p0) <= 0 && openingPast(L, o, far) > 0 && openingPast(L, o, ps) > openingPast(L, o, p0);
      });
      if (lk) {
        const t = performance.now();
        if (t - (I.liftAsked || 0) > OW_LIFT_MS) { I.liftAsked = t; s.foot.onMove?.(lk.dir); }
        return false;
      }
      // the stairs door (spec.stairwell) is shut: F works it
      const sw = stairwellWaysOf(L.spec)[0], al = sw && (sw.wall === 'front' || sw.wall === 'back' ? ps[0] : ps[1]);
      if (sw && al >= sw.a && al <= sw.b && openingPast(L, sw, far) > 0 && openingPast(L, sw, ps) > openingPast(L, sw, p0) && performance.now() - (I.doorHint || 0) > 4000) {
        I.doorHint = performance.now();
        s.flash?.('The stairs door is shut. Press F to go through it.', 2500);
      }
    }
    // ⚠ THROUGH A FLAT'S EN-SUITE DOOR (withAnnex): no opening covers it, so the bolt is checked here and `in`/`out` sent
    if (L.annex && ps && p0) {
      const wasIn = inAnnex(L, p0[1], p0[0]), nowIn = inAnnex(L, ps[1], ps[0]);
      const k = wasIn !== nowIn ? (I.locks || []).find((q) => q.annex) : null;
      if (k) {
        if (!owDoorLets(s, k)) return false;
        s.foot.onMove?.(nowIn ? 'in' : 'out');
      }
    }
    // on this room's floor (a wing's floor is its room's)
    const r = roomAt(s, x, y);
    if (r && r !== I.room && (wingOf(r) === I.zone || (wingOf(I.room) && r.zone === I.zone))) { I.room = r; return true; }
    if (r) return r === I.room;
    // ⚠ NEVER STUCK. Stood where no floor is free (in a doorway's reveal, or the gap where two rooms don't quite meet),
    // any step that brings you toward this room's floor, or keeps you in its box, is let go.
    const S0 = L.spec;
    if (ps && S0 && !roomAt(s, x0, y0)) {
      const out = (p) => Math.max(0, Math.abs(p[0]) - S0.w / 2) + Math.max(0, -p[1], p[1] - S0.d);
      if (!p0 || out(ps) === 0 || out(ps) < out(p0)) return true;
    }
    return false;
  };
  if (ok(x1, y1)) return null;
  // ⚠ EVERY DOORWAY FUNNELS, NOT ONLY THE PROLOGUE'S. A step a hand's width off the opening met the jamb and stopped
  // dead, as at the clone facility's way out (3 mm outside it, David, 2026-12-10); turned along the wall toward the
  // opening's middle, you go through. ok() still decides whether the doorway itself lets you.
  const f = I.room?.L ? voidFunnel(s, I.room, x0, y0, x1, y1) : null;
  if (f && ok(f[0], f[1])) return f;
  if (ok(x1, y0)) return [x1, y0];
  if (ok(x0, y1)) return [x0, y1];
  return roundCorner(x0, y0, x1, y1, ok) || [x0, y0];
}
// A PROLOGUE CUBE'S DOORWAY IS A FUNNEL: walking at its wall within reach of the opening, a step the jamb stops is
// turned along the wall toward the opening's middle, so you go through instead of standing pressed into its edge.
// The axis slides below are no help walking straight at it (David, 2026-12-05).
function voidFunnel(s, room, x0, y0, x1, y1) {
  const L = room.L, S = L.spec;
  if (doorOpen(S) < 1) return null;   // still shut: it's a wall
  const p0 = roomUV(s, room, x0, y0), p1 = roomUV(s, room, x1, y1);
  if (!p0 || !p1) return null;
  const du = p1[0] - p0[0], dv = p1[1] - p0[1], step = Math.hypot(du, dv);
  if (step < 1e-6) return null;
  for (const o of doorwaysOf(S)) {
    const across = o.wall === 'front' || o.wall === 'back';
    const n = o.wall === 'back' ? [0, 1] : o.wall === 'front' ? [0, -1] : o.wall === 'left' ? [-1, 0] : [1, 0];
    const into = du * n[0] + dv * n[1];
    if (into < step * 0.3) continue;   // not walking at this wall
    const toWall = o.wall === 'back' ? S.d - p0[1] : o.wall === 'front' ? p0[1] : o.wall === 'left' ? p0[0] + S.w / 2 : S.w / 2 - p0[0];
    const off = (across ? p0[0] : p0[1]) - (o.a + o.b) / 2, half = (o.b - o.a) / 2;
    if (toWall > 1.2 || Math.abs(off) < 1e-3 || Math.abs(off) > half + 0.8) continue;
    // as far as the step went, toward the middle and never past it, and on in by half the step where that's clear
    const slide = -Math.sign(off) * Math.min(Math.abs(off), step);
    for (const k of [0.5, 0]) {
      const u = p0[0] + (across ? slide : n[0] * into * k), v = p0[1] + (across ? n[1] * into * k : slide);
      if (!roomFree(L, u, v)) continue;
      const P = roomPt(room.M, L.world(u, v, 0));
      return [room.gx + P[0] - s.gx, room.gy + P[1] - s.gy];
    }
  }
  return null;
}
// THE STOREYS (phase E). Up or down a flight: the move was sent and the room switched in insideBlock, and here, a frame
// later and outside the camera's own step, you're stood where the Stage stands you coming off that flight in the next
// room (room-layout.js openingInside), facing the way it faces.
// Into a room of the building by a move the walk didn't make: just inside the way back to the room you came from, as
// the Stage stands you, or on clear floor near its middle when there's no way back drawn (an `up` with no stair).
function owArrive(s, room, fromZone, walked = null) {
  const L = room.L, v = s.freeCam.view();
  if (!v) return;
  // ⚠ WALKED INTO A PROLOGUE CUBE THROUGH ITS DOORWAY: just inside the way in, as far across it as you went through,
  // still facing the way you were walking. Stood on the cube's centre line and turned to its middle, every way on
  // jerked you sideways and swung the view, and it read as catching on the door (David, 2026-12-05). Walking in, you
  // face the middle anyway; a login or a respawn still gets the turn below.
  if (L.spec.void && walked) {
    const way = (L.spec.openings || []).find((q) => q.to === fromZone && q.kind !== 'stair');
    const [b0, b1, b2, b3] = L.bounds, e = 0.15;
    if (way) {
      const hw = Math.max(0, (way.b - way.a) / 2 - (L.radius || 0) - 0.05), along = (way.a + way.b) / 2 + Math.max(-hw, Math.min(hw, walked.across || 0));
      const at = way.wall === 'front' ? [along, b2 + e] : way.wall === 'back' ? [along, b3 - e] : way.wall === 'left' ? [b0 + e, along] : [b1 - e, along];
      const ok = roomNearFree(L, at[0], at[1], 1);
      if (ok) {
        const P = roomPt(room.M, L.world(ok[0], ok[1], 0));
        s.freeCam.rebase(room.gx + P[0] - (s.gx + v.x), room.gy + P[1] - (s.gy + v.y));
        return;
      }
    }
  }
  // the doorway you came through; else (a login, a respawn) just inside the street door, as the Stage's entryStand.
  // ⚠ Not the room's middle: in the Embassy that stood you behind the card table's chairs.
  // (a one-way way in counts: the In Between's rooms are shut behind you, an opening with no `dir`, and the middle
  // stood you inside the Lattice's holosign)
  const ops = L.spec.openings || [], back = ops.find((q) => q.to === fromZone && q.dir) || ops.find((q) => q.to === fromZone) || ops.find((q) => q.next && q.next === fromZone) || ops.find((q) => q.kind === 'front' && q.dir);
  // ⚠ A PROLOGUE CUBE (spec.void): stood back by the wall you came in at, facing its middle, where the Lattice's X-90
  // stands on its podium, so you see it as you arrive instead of standing on top of it (David, 2026-12-02)
  // A cube with a podium and its compass (the In Between) stands you on the compass, facing the podium's set.
  const mid = [0, (L.spec.d || 4) / 2], pod = L.spec.void && L.spec.podium, cmp = pod?.compass;
  const face = pod?.at || mid;
  const at = cmp ? [cmp[0], cmp[1]] : L.spec.void ? roomNearFree(L, 0, 1.2, 2) || [0, 1.2]
    : back ? openingInside(L, back).at : roomNearFree(L, mid[0], mid[1], 3) || mid;
  const P = roomPt(room.M, L.world(at[0], at[1], 0));
  s.freeCam.rebase(room.gx + P[0] - (s.gx + v.x), room.gy + P[1] - (s.gy + v.y));
  if (back?.kind === 'stairwell') { owFaceIn(s, room, back); if (!s.owStairs || (s.owStairs.open && !s.owStairs.arrived)) owStairsCome(s, room, back); }
  if (L.spec.void) { const Q = roomPt(room.M, L.world(face[0], face[1], 0)); s.freeCam.aimAt(Math.atan2(Q[0] - P[0], -(Q[1] - P[1])) * 180 / Math.PI, 0); }
}
// turned to face into the room from just inside opening `o`, or (`out`) to face the opening itself
function owFaceIn(s, room, o, out = false) {
  const L = room.L, there = openingInside(L, o), k = out ? -1 : 1, W = L.world(there.at[0], there.at[1], 0);
  const P = roomPt(room.M, W), Q = roomPt(room.M, [W[0] + Math.sin(there.yaw) * k, W[1], W[2] + Math.cos(there.yaw) * k]);
  const yaw = Math.atan2(Q[0] - P[0], -(Q[1] - P[1])) * 180 / Math.PI;
  if (!out) s.freeCam.aimAt(yaw, 0);
  return yaw;
}
// ── THROUGH A STAIRS DOOR (spec.stairwell, room-layout.js) ──
// F at the door on the wall: you step up to it, it swings away from you into the dark of the stairwell, and the picture
// goes dark behind it as the ordinary `up` or `down` is sent. Your steps are heard on the stairs while the far floor is
// built (its rooms were asked for as you came up to the door, owStairsNear), and the picture comes back with you stood
// off the same door there, facing the room, and the door shutting behind you. The server decides: a move it refuses
// brings the picture back where you stood, with its reason in the text. A way to a room with no 3-D ends in the dark,
// and the text view has you; coming back up it, the view opens again at this door (plugins/freelook `roomstage.textroom`).
const STAIRS = { step: 0.42, dark: [0.16, 0.44], send: 0.4, floor: 0.62, most: 1.5, wait: 2600, refuse: 2000, back: 0.42 };
const STAIRS_NEAR_M = 3.2;
function owStairsGo(s, a) {
  const I = s.inside, r = I?.room, v = s.freeCam.view();
  const o = r && stairwellWaysOf(r.L.spec).find((q) => q.dir === a.dir && (!a.to || q.to === a.to));
  if (!o || !v) return false;
  if (s.owStairs || I.sat || I.glide || I.stairTo || jumpHeld(s)) return true;
  const L = r.L, near = openingInside(L, o).at, P = roomPt(r.M, L.world(near[0], near[1], 0)), now = performance.now();
  const next = (s.interiors || []).find((q) => q.zone === o.to && q.L), rise = next ? Math.abs(next.M[14] - r.M[14]) / METRE : 3;
  const yaw = owFaceIn(s, r, o, true), y0 = v.yaw || 0;
  const el = owStairsDark(s, 0), floors = Math.max(1, Math.min(5, Math.round(rise / 3.2)));
  s.owStairs = { t0: now, o, room: r, zone: I.zone, el, done: 0, dx: r.gx + P[0] - (s.gx + v.x), dy: r.gy + P[1] - (s.gy + v.y), yaw0: y0, turn: ((yaw - y0 + 540) % 360) - 180, p0: v.pitch || 0,
    hold: Math.min(STAIRS.most, STAIRS.floor + 0.22 * (floors - 1)), sent: 0, arrived: 0, open: 0, steps: 0, steel: r.L.spec.stairwell.finish === 'steel' || r.L.spec.stairwell.finish === 'bronze' };
  s.owCard?.show(null);
  stairsSfx({ act: 'open', steel: s.owStairs.steel, seed: Math.floor(now) % 9973 });
  return true;
}
function owStairsDark(s, k) {
  const el = document.createElement('div');
  el.style.cssText = `position:absolute;inset:0;background:#040506;opacity:${k};pointer-events:none;z-index:6`;
  (s.root.querySelector('.ws-wrap') || s.root).appendChild(el);
  return el;
}
// Come through one without F: a typed `up`, up out of a cellar that's only text, or an answer so late the old room was
// back on the screen. The picture comes up out of the dark once this floor is built, as it does after F.
function owStairsCome(s, room, o) {
  owStairsStop(s);
  const now = performance.now(), fin = room.L.spec.stairwell?.finish;
  s.owStairs = { t0: now - 1000, o: { ...o, to: null }, room, zone: room.zone, el: owStairsDark(s, 1), done: 1, dx: 0, dy: 0, yaw0: 0, turn: 0, p0: 0, hold: 0.15, sent: now, arrived: now, open: 0, steps: 9, steel: fin === 'steel' || fin === 'bronze' };
}
function stairsSfx(o) { import('../../../shared/stairs-sfx.js').then((m) => globalThis.AudioEngine?.playSfx?.(m.stairsDoor(o), 1)).catch(() => {}); }
function owStairsStop(s) { if (s.owStairs) { s.owStairs.el.remove(); s.owStairs = null; } }
function owStairsTick(s, now) {
  const S = s.owStairs, t = (now - S.t0) / 1000, here = s.inside;
  if (!here) { owStairsStop(s); return; }
  // up to the door, square to it (your own hand on the mouse wins once it's dark)
  if (here.room === S.room && !S.arrived && S.done < 1) {
    const k = motionOff() ? 1 : smooth01(t / STAIRS.step), d = k - S.done;
    if (d > 0) { s.freeCam.rebase(S.dx * d, S.dy * d); s.freeCam.aimAt(S.yaw0 + S.turn * k, S.p0 * (1 - k)); S.done = k; }
  }
  if (!S.sent && t >= STAIRS.send) { S.sent = now; s.foot.onMove?.(S.o.dir); }
  if (!S.arrived && here.zone !== S.zone) S.arrived = now;
  // your steps on the way, a landing's worth to a floor
  if (S.sent && !S.open && now - S.sent > 130 + S.steps * 235 && S.steps < 9) {
    const d = stepPatch('fs-pave');
    if (d) globalThis.AudioEngine?.playSfx?.(stepVariant(d, (S.t0 + S.steps * 7919) >>> 0, 0.8), 0.5);
    S.steps++;
  }
  if (!S.open) {
    if (S.arrived) {
      const ready = now - S.arrived > 90 && owStairsReady(s, here.room);
      if ((ready && now - S.sent > S.hold * 1000) || now - S.sent > STAIRS.wait) { S.open = now; stairsSfx({ act: 'shut', steel: S.steel, seed: Math.floor(now) % 9973 }); }
    } else if (S.sent && now - S.sent > STAIRS.refuse) S.open = now;
  }
  const out = S.open ? (now - S.open) / 1000 / STAIRS.back : 0;
  S.el.style.opacity = String(S.open ? 1 - smooth01(out) : smooth01((t - STAIRS.dark[0]) / (STAIRS.dark[1] - STAIRS.dark[0])));
  if (out >= 1) { owStairsStop(s); s.owCardAt = 0; }
}
// The far floor, built: the room you come out in and the rooms its doorways open into. Every one is asked, so no early out.
function owStairsReady(s, room) {
  if (typeof room?.meshReady !== 'function') return true;
  let ok = room.meshReady();
  for (const k of joinedKeys(room)) { const q = (s.interiors || []).find((x) => x.key === k); if (q?.meshReady && !q.meshReady()) ok = false; }
  return !!ok;
}
// Within reach of a stairs door the rooms behind it are wanted whole, so they're built before you press anything
// (owHereNow, which the street's worker builds by too): their keys, or null. Once you've pressed, the rooms past them too.
function owStairsNear(s) {
  const r = s.inside?.room, ways = r?.L?.spec?.stairwell ? stairwellWaysOf(r.L.spec) : null;
  if (!ways?.length) return null;
  const v = s.freeCam.view(), p = v && roomUV(s, r, v.x, v.y), at = openingInside(r.L, ways[0]).at;
  if (!p || Math.hypot(p[0] - at[0], p[1] - at[1]) > STAIRS_NEAR_M) return null;
  const go = s.owStairs?.o.to, out = [];
  for (const o of ways) {
    const q = (s.interiors || []).find((x) => x.zone === o.to && x.L);
    if (!q) continue;
    out.push(q.key);
    q.meshReady?.();
    if (go === o.to) { out.push(...joinedKeys(q)); owStairsReady(s, q); }
  }
  return out.length ? out : null;
}
// IN AT THE STREET DOOR ON YOUR OWN FEET: from where you stand in the doorway to just inside it (openingInside's depth),
// keeping how far across the doorway you are, at about walking pace and facing the way you were. OW_GLIDE_TPS is the
// walk's own speed in tiles a second, measured on foot (2026-12-05: 0.0125 a tenth of a second).
// `wide` (a depot's roller door, a ship's ladder) is a longer walk than a doorway's depth, so it gets longer to be walked in.
// `bay`: a roller door is far wider than the opening the room has in that wall (a hangar's is 16 m), so you go on in where
// you're standing, wherever that's clear floor, not across to the opening.
const OW_GLIDE_TPS = 0.125, OW_GLIDE_MS = [90, 650], OW_GLIDE_WIDE_MS = 2600;
function owGlideIn(s, room, o, there, v, how = null) {
  const L = room.L, e = roomUV(s, room, v.x, v.y), m = (L.radius || 0.25) + 0.02;
  let at = there.at;
  if (e && o.wall !== 'ceiling' && o.kind !== 'stair') {
    const across = o.wall === 'left' || o.wall === 'right' ? 1 : 0, lo = Math.min(o.a, o.b) + m, hi = Math.max(o.a, o.b) - m;
    const q = at.slice();
    if (hi > lo) q[across] = Math.max(lo, Math.min(hi, e[across]));
    if (roomFree(L, q[0], q[1])) at = q;
    if (how?.bay) { const w = at.slice(); w[across] = e[across]; if (roomFree(L, w[0], w[1])) at = w; }
  }
  // walked further in than that already while the server answered: stay there, not back to it
  if (e && o.kind !== 'stair' && openingPast(L, o, e) < openingPast(L, o, at) && roomFree(L, e[0], e[1])) at = e;
  const P = roomPt(room.M, L.world(at[0], at[1], 0));
  const dx = room.gx + P[0] - (s.gx + v.x), dy = room.gy + P[1] - (s.gy + v.y), dist = Math.hypot(dx, dy);
  const dur = Math.max(OW_GLIDE_MS[0], Math.min(how?.wide ? OW_GLIDE_WIDE_MS : OW_GLIDE_MS[1], dist / OW_GLIDE_TPS * 1000));
  s.inside.glide = { dx, dy, t0: performance.now(), dur, done: 0, o, z0: v.z, bay: !!how?.bay };
}
// A spot OW_CLEAR_M further into the room than `at`, straight in from opening `o`, on clear floor, or null. Past the
// widest leaf a street door swings (1.5 m pairs at the Solenne), so a door held open isn't in your face.
const OW_CLEAR_M = 1.6;
function owClearOfDoor(L, o, at) {
  if (!o || o.kind === 'stair' || !at) return null;
  const k = L.spec?.unit === 'ft' ? FT_PER_M : 1, step = o.wall === 'front' ? [0, 1] : o.wall === 'back' ? [0, -1] : o.wall === 'left' ? [1, 0] : [-1, 0];
  for (const m of [OW_CLEAR_M, 1.2, 0.8]) {
    const u = at[0] + step[0] * m * k, v = at[1] + step[1] * m * k;
    if (roomFree(L, u, v)) return [u, v];
  }
  return null;
}
// STILL ON THE STEP: walking in (owGlideIn) with your eye not yet at the street door. The picture stays the street's, the
// room seen through its doorway, until you're there. ⚠ It used to turn to the room's as soon as the server let you in,
// with your eye still 2 m out on the pavement: the storey was cut and the city held to the room's glass, so the building
// over the door went to bare sky for half a second (the Solenne, 2026-12-16). OW_STEP_M is a little past the near plane,
// so the doorway's picture is never cut by it.
const OW_STEP_M = 0.45;
// a depot's: the shed draws its own inside, so the picture stays the street's until you're past the room's front wall,
// which would otherwise stand across the open door
const OW_STEP_BAY_M = -0.2;
function owOnStep(s) {
  const I = s.inside, o = I?.glide?.o, v = o && s.freeCam.view();
  if (!v || !I.room?.M) return false;
  const at = roomUV(s, I.room, v.x, v.y), k = I.room.L.spec?.unit === 'ft' ? FT_PER_M : 1;
  return !!at && openingPast(I.room.L, o, at) > (I.glide.bay ? OW_STEP_BAY_M : OW_STEP_M) * k;
}
// The eye's height over the walk in: from where it was to the room's own, by how far you've come. Off a ship's ladder the
// rail is over her deck, and a lobby's floor is seldom the pavement's height, so it dropped or rose in one frame.
function owGlideZ(s, z) {
  const G = s.inside?.glide;
  if (!G || !Number.isFinite(G.z0)) return z;
  if (G.dz === undefined) G.dz = G.z0 - z;
  return z + G.dz * (1 - G.done);
}
function owGlideTick(s, now) {
  const G = s.inside?.glide;
  if (!G) return;
  const k = Math.min(1, Math.max(0, (now - G.t0) / G.dur)), d = k - G.done;
  if (d > 0) { s.freeCam.rebase(G.dx * d, G.dy * d); G.done = k; }
  if (k >= 1) s.inside.glide = null;
}
// THE OUTSIDE THROUGH THE WINDOWS (phase D, oneworld-sound.js): a fresh set each time you're inside a building, stopped
// on the way out, since room-sound.js can't start again once stopped.
// Your ears, for foot-sound.js: your head in the window, the room you're in and where in it, and the street doors that
// stand open near you, by how far off each is in metres (a floor up, the stairs' way down to it counts too).
let FOOT_SOUND = null;
function footEar(s, fv, hour, weather, windKph) {
  const r = s.inside?.room?.M && s.inside.room.L ? s.inside.room : null, x = s.gx + fv.x, y = s.gy + fv.y, z = s.foot && !s.inside ? Math.max(FPS_EYE * 0.5, fv.z) : fv.z;
  const doors = [];
  if (r) for (const d of s.foot?.doors || []) {
    if (!(d.open > 0.02) || !d.g?.at) continue;
    const [px, py] = d.g.at(0, d.g.wall), m = Math.hypot(px - x, py - y, 2 * Math.max(0, z - 1.5 * FPS_EYE)) * TILE_M;
    if (m < 30) doors.push({ m, open: d.open });
  }
  FOOT_SOUND ||= createFootSound();
  FOOT_SOUND.frame({ gx: s.gx, gy: s.gy, map: s.map, x, y, z, yaw: fv.yaw, hour, weather, windKph, contacts: s.ctNow, doors,
    room: r, at: r && roomUV(s, r, fv.x, fv.y), ground: s.inside?.ground, shut: !!s.inside, hears: s.offThread ? footHeard(s.id) : footHears() });
}
function owSoundTick(s) {
  const I = s.inside;
  if (!I) { if (s.owSound) { s.owSound.stop(); s.owSound = null; } return; }
  const v = s.freeCam.view(), r = I.room;
  if (!v || !r) return;
  if (!s.owSound) { s.owSound = createOneWorldSound(); s.owSound.sky(s.owSky); }
  const y = (v.yaw || 0) * Math.PI / 180, at = roomUV(s, r, v.x, v.y), ahead = roomUV(s, r, v.x + Math.sin(y) * OW_AHEAD, v.y - Math.cos(y) * OW_AHEAD);
  s.owSound.tick(r, { map: s.map, gx: s.gx, gy: s.gy, wx: s.weather }, at, ahead, s.hour);
}
// THE SET ON THE WALL (phase B): room-tv.js's own wall TV, made while you're in a room with a set and stopped when
// you leave it, so tv.js's panel comes up on the set and not as a popup, as on the Stage. Its picture goes on the room's
// screen in GLASS (gl/interiors.js, the entry's `screen`), uploaded only when it's painted a new one.
// TALKING TO SOMEBODY (phase C): while a conversation is open, the camera leaves your eyes and comes in on their face,
// a little to one side of the line from you to them, at their eye height, head and shoulders, and eases back to where
// you stood when it closes. room-talk.js's shot, worked in GLASS's tiles: dialogue.js says who (`npc:talk`), the room's
// people records say where. Somebody not drawn in the room leaves the camera where it was.
// Where a close-up figure stands (the In Between's attendant), as the talk camera wants a crowd record: they aren't one
// of the crowd's records, so it's their spot in the room carried into the world by the room's matrix, and their eyes
// at their own height
function closeupWhere(s, who) {
  const r = s.inside?.room;
  if (!r?.L || !r.M) return null;
  const b = closeupBodies(r.L, s.inside.people, s.inside.you).find((x) => x.id === who.id);
  if (!b?.at) return null;
  const p = roomPt(r.M, r.L.world(b.at[0], b.at[1], 0));
  const tall = +(b.figure?.height || 1.75);
  // somebody who isn't a person's shape (the attendant on his stalks, anything far off a person's height) is framed whole
  const whole = !!b.figure?.stalks || tall < 1.3 || tall > 2.3;
  return { x: p[0] + r.gx, y: p[1] + r.gy, z: p[2], clip: b.pose === 'sit' ? 'sit' : 'idle', eyeM: tall * 0.93, ...(whole ? { wholeM: tall } : {}) };
}
// Where the subject sits in the picture: above the middle, as the dialogue panel is a strip along the foot (room-talk.css).
// `TALK_FACE_Y`/`TALK_BODY_Y` are how far above the centre (as a share of half the screen) a face, or a whole body's
// middle, is put; `TALK_BODY_FILL` is how much of half the screen's height a whole body takes.
const TALK_FACE_Y = 0.42, TALK_BODY_Y = 0.36, TALK_BODY_FILL = 0.95;
let talkCssOn = null;
function talkLive(on) {
  if (on && !talkCssOn) talkCssOn = loadCss(new URL('./room-talk.css', import.meta.url)).then((css) => { if (document.getElementById('room-talk-css')) return; const el = document.createElement('style'); el.id = 'room-talk-css'; el.textContent = css; document.head.appendChild(el); });
  document.body.classList.toggle('room-talking', !!on);
}
// half the screen's height as a tangent, from GLASS's lens (windshield.js viewLatFocal: one focal for both axes)
function talkTanV(v) {
  const w = window.innerWidth || 1280, h = window.innerHeight || 720;
  return (h / 2) / viewLatFocal(w, { fovMul: v?.fov || 1 });
}
const TALK_EYE_M = 1.62, TALK_SIT_EYE_M = 1.18, TALK_SIDE_M = 0.16, TALK_NEAR_M = 1.0, TALK_FAR_M = 1.35;
// How high their eyes are, metres over where they stand: their own, from the height they're drawn at (gl/room-people.js
// statureOf: a height told, or their build's and their legs'), once the close-up figures' module is in. Until then, and
// for anybody it can't size, the old one height for everybody. Stood idle a body is a couple of centimetres under its
// straight height; sat down the eyes are as far over the seat (TALK_SEAT_M) as their size puts them.
const TALK_SEAT_M = 0.36, TALK_BASE_EYE_M = 1.65;
function talkEyeM(q, who) {
  const sit = q.clip === 'sit', rp = figMods && !(figMods instanceof Promise) ? figMods.rp : null;
  let eye = 0;
  try { eye = rp?.statureOf && who ? rp.statureOf(who.id, who.sex, q.g || who.figure || null).eye : 0; } catch { eye = 0; }
  if (!(eye > 0.8)) return sit ? TALK_SIT_EYE_M : TALK_EYE_M;
  return sit ? TALK_SEAT_M + (TALK_SIT_EYE_M - TALK_SEAT_M) * (eye / TALK_BASE_EYE_M) : eye - 0.02;
}
if (typeof window !== 'undefined') window.addEventListener('npc:talk', (e) => { if (st?.inside) st.inside.talkWho = e.detail?.name || null; });
function owTalkTick(s, now) {
  const I = s.inside;
  if (!I || (!I.talkWho && !I.talkCur)) return;
  const v = s.freeCam.view();
  if (!v) return;
  const dt = I.talkT ? Math.min(0.1, (now - I.talkT) / 1000) : 0.016;
  I.talkT = now;
  const who = I.talkWho && (I.people || []).find((p) => String(p.name || '').toLowerCase() === String(I.talkWho).toLowerCase());
  const q = who && ((owPeople(s) || []).find((r) => r.t === personToken(who.id)) || closeupWhere(s, who));
  const ax = s.gx + v.x, ay = s.gy + v.y, m = m2tf(1);
  let goal;
  talkLive(!!q);
  if (q) {
    if (!I.talkCur) { I.talkFrom = { x: ax, y: ay, z: v.z, yaw: v.yaw, pitch: v.pitch }; I.talkCur = { ...I.talkFrom }; }
    const from = I.talkFrom, tanV = talkTanV(v);
    // a person: head and shoulders, the face in the upper part of the picture; anyone else: all of them, top to toe
    const whole = q.wholeM ? q.wholeM * m : 0;
    const H = whole ? [q.x, q.y, q.z + whole * 0.5] : [q.x, q.y, q.z + (q.eyeM ?? talkEyeM(q, who)) * m];
    const dx = H[0] - from.x, dy = H[1] - from.y, D = Math.hypot(dx, dy) || 1, fx = dx / D, fy = dy / D;
    const d = whole ? (whole * 0.5) / (TALK_BODY_FILL * tanV) : Math.max(TALK_NEAR_M * m, Math.min(TALK_FAR_M * m, D * 0.7));
    const side = (whole ? 0.08 * d : TALK_SIDE_M * m);
    const ex = H[0] - fx * d - fy * side, ey = H[1] - fy * d + fx * side, ez = H[2] + 0.03 * m;
    const hz = Math.hypot(H[0] - ex, H[1] - ey);
    // aim below the subject by the offset, so they sit above the middle and clear of the panel
    const pitch = Math.atan2(H[2] - ez, hz) - Math.atan((whole ? TALK_BODY_Y : TALK_FACE_Y) * tanV);
    goal = { x: ex, y: ey, z: ez, yaw: Math.atan2(H[0] - ex, -(H[1] - ey)) * 180 / Math.PI, pitch, k: 1 - Math.exp(-dt * 5) };
  } else {
    if (!I.talkCur) return;
    goal = { ...I.talkFrom, k: 1 - Math.exp(-dt * 10) };
  }
  const c = I.talkCur, wrap = (a) => ((a % 360) + 540) % 360 - 180;
  c.x += (goal.x - c.x) * goal.k; c.y += (goal.y - c.y) * goal.k; c.z += (goal.z - c.z) * goal.k;
  c.yaw += wrap(goal.yaw - c.yaw) * goal.k; c.pitch += (goal.pitch - c.pitch) * goal.k;
  s.freeCam.rebase(c.x - ax, c.y - ay);
  s.freeCam.aimAt(c.yaw, c.pitch);
  I.talkCam = { z: c.z };
  // back at your own eyes: the shot's over
  if (!q && Math.hypot(c.x - goal.x, c.y - goal.y) < 1e-4 && Math.abs(wrap(c.yaw - goal.yaw)) < 0.2) { I.talkCur = null; I.talkFrom = null; I.talkCam = null; I.talkT = 0; }
}
// A LOCKED SHOT (cine-cam.js): a room naming one (`flags.room.cine`) plays it the first time you're drawn in it on
// this page. While it runs the camera is the shot's: aimed each frame as a conversation aims it (owTalkTick), stood
// back from you when the shot says so (cineViewNow), your walking held (footBlock) and your body drawn in the shot's
// clip (fpSelf). Escape ends it, as it skips the void's arrival (gl/room-void.js). `s.cineNow` is the pose this frame.
const cineSeen = new Set();
if (typeof window !== 'undefined') window.addEventListener('self:reset', () => cineSeen.clear());
// (the arrival's shot starts on the void's own first frame, gl/room-void.js 'void:arrive', so the two clocks agree: the
// room can be handed over seconds before it's built and drawn)
let voidArriveAt = 0;
if (typeof window !== 'undefined') window.addEventListener('void:arrive', () => {
  voidArriveAt = performance.now();
  // the spawn begins (when there was no intro film; after one, its finish already said so and the server keeps the first)
  import('../net.js').then((n) => n.sendCmdSilent('attendantgreet start')).catch(() => {});
  // (an arrival sent back to its start, as when the cold open comes up over it after a reload mid-intro, starts the
  // shot, the attendant's waking and his greeting again with it, not carrying on from where they'd got to unseen)
  const C = st?.cine;
  if (C && st.cineWake && C.room === st.cineWake.room) { cineSeen.delete(C.room); st.cine = null; st.cineNow = null; st.cineWake = null; st.cineTalk = null; st.cinePull = null; }
});
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st?.cine) st.cine.over = true; });
// THE FIRST WAY OUT (first-out.js): a room naming a film (`flags.room.exit_film`) plays it the first time you walk out
// of it onto the street, kept per character in this browser. The camera's the film's (s.filmView, put first in the
// view's chain), you're drawn walking out and looking round (filmSelf) while your real place stays at the door
// (footBlock), and the song is the music slot's, owned by 'film' so Escape can stop it. Escape ends it.
const filmKey = (s, name) => 'film:' + name + ':' + String(s.packMsg?.you || globalThis.__playerName || '');
function filmNote(s, r, x0, y0) {
  const name = r?.L?.spec?.exit_film, v = s.freeCam.view();
  if (!name || !v || s.film) return;
  try { if (localStorage.getItem(filmKey(s, name))) return; } catch { /* no storage: play it */ }
  s.filmWant = { name, x: s.gx + x0, y: s.gy + y0, yaw: v.yaw, at: performance.now() };
}
let filmCss = null;
// ms of quick frames on the street's worker before the film starts, and the most it waits for them after its beat (owFilmTick)
const FILM_CALM_MS = 600, FILM_CALM_CAP = 6000;
function owFilmTick(s, now) {
  const W = s.filmWant;
  if (W && !s.film) {
    if (now - W.at > 60000) { s.filmWant = null; return; }   // the street never came: let it go
    if (s.inside || s.foot.pending) return;   // wait for the street's window, so a re-centre can't jump the shot
    // and for the city round you to be in (the GL ready and the near rooms built), then a beat for it to be drawn: the
    // first way out of the Clone Facility is the first time the city loads, and the film used to give up before it had
    if ((s.warm && !s.glReady) || !worldReady(s)) { W.ready = 0; return; }
    // then the city along the flight: the Lite bake's chunks under every key fetched (gl/lite.js liteReady, given up
    // after 6 s) and the view drawing the whole window (the tune above) for a beat and a half, so nothing it flies to
    // is built as it gets there
    // ⚠ ON THE STREET'S WORKER (RENDER_TUNE.footWorkerFilm) THE BAKE AND THE BUILD ARE ITS OWN, not the page's: a fetch
    // here filled the page with chunks nothing on it drew, and the film opened before the worker had built the city
    // for its draw distance, on a Clone Facility with no building round its door for its first 6 s (2026-12-21). So it
    // waits till the worker has painted with its street in and no build's frame for FILM_CALM_MS (glass/foot-host.js
    // footCalmFor), and after FILM_CALM_CAP goes anyway.
    if (!W.lite) {
      W.lite = 'asked';
      const R = (s.regions || [])[0];
      if (s.offThread) W.lite = 'done';
      else import('./gl/lite.js').then((m) => m.liteReady(filmPreload(W.name, W.x, W.y, R?.gx, R?.gy), 6000)).catch(() => {}).then(() => { W.lite = 'done'; });
    }
    if (!W.ready) { W.ready = now; return; }
    if (now - W.ready < 1500 || W.lite !== 'done') return;
    if (s.offThread && footCalmFor(s.id) < FILM_CALM_MS && now - W.ready < FILM_CALM_CAP) return;
    const v = s.freeCam.view();
    if (!v) return;
    s.filmWant = null;
    try { localStorage.setItem(filmKey(s, W.name), '1'); } catch { /* fine */ }
    const Y = W.yaw * Math.PI / 180, ground = Math.max(0, v.z - FPS_EYE * (s.foot.eyeK ?? 1));
    // the region's middle: the nearest region the window names, else straight ahead of the door
    const R = (s.regions || [])[0], cx = R ? R.gx : W.x + Math.sin(Y) * 10, cy = R ? R.gy : W.y - Math.cos(Y) * 10;
    const A = { dx: s.gx + v.x, dy: s.gy + v.y, fx: Math.sin(Y), fy: -Math.cos(Y), sx: 0, sy: 1, cx, cy, eye: v.z - ground, name: W.name };
    // how far you can walk down the street before something's in the way (a wall, a rail, a bollard): you stop short
    A.walkMax = 99;
    for (let m = 0.3; m < 20; m += 0.3) { const P = filmPath(A, 0, m); if (solidAt(s, P.x - s.gx, P.y - s.gy, 0.02)) { A.walkMax = Math.max(0, m - 1); break; } }
    s.film = { A, t0: now, ground, yaw0: W.yaw, pitch0: v.pitch, name: W.name };
    needPackLook(s);
    s.root?.classList.add('fl-bare', 'ow-film'); document.body.classList.add('ow-film-open');
    globalThis.AudioEngine?.playMusic?.(FILM_SONG, { once: true, owner: 'film' });
    const logo = document.createElement('div');
    logo.className = 'film-logo';
    // the title's layers (first-out.css): a flare across the frame, the word split red and cyan closing on the white one,
    // a band of light swept through the letters, a rule drawn out under it and motes rising
    const W8 = 'ARCHITECT', motes = Array.from({ length: 28 }, (_, i) => `<i style="--i:${i};--x:${(i * 37) % 100};--d:${(i * 53) % 17 / 10}"></i>`).join('');
    logo.innerHTML = `<div class="film-logo-flare"></div><div class="film-logo-motes">${motes}</div>`
      + `<div class="film-logo-word" data-w="${W8}"><span class="fl-r">${W8}</span><span class="fl-c">${W8}</span><span class="fl-w">${W8}</span><span class="fl-sweep">${W8}</span></div>`
      + '<div class="film-logo-rule"></div>';
    s.root?.appendChild(logo);
    s.film.logo = logo;
    // the letterbox: the whole film is in it, closing in over its first second and a half and opening at the cut back
    const bars = document.createElement('div');
    bars.className = 'film-bars';
    s.root?.appendChild(bars);
    s.film.bars = bars;
    if (!filmCss) filmCss = loadCss(new URL('./first-out.css', import.meta.url)).then((css) => { const el = document.createElement('style'); el.textContent = css; document.head.appendChild(el); });
  }
  const F = s.film;
  if (!F) return;
  const t = (now - F.t0) / 1000, P = F.over ? { done: true } : filmPose(F.A, t);
  if (P.done) {
    s.film = null; s.filmView = null; F.logo?.remove(); F.bars?.remove();
    s.root?.classList.remove('ow-film'); document.body.classList.remove('ow-film-open');
    if (!s.inside?.room?.L?.spec?.bare) s.root?.classList.remove('fl-bare');
    if (F.over) globalThis.AudioEngine?.stopMusicOwnedBy?.('film');
    s.freeCam.aimAt(F.yaw0, 0);
    return;
  }
  const v = s.freeCam.view();
  if (!v) return;
  // never inside a building or through one: look a moment ahead along the flight and rise over whatever's there, then
  // settle back down slowly once it's passed
  if (t > FILM_FLY_AT - 3) {
    let need = 0;
    for (const dt of [0, 0.35, 0.7, 1.1, 1.6]) {
      const Q = dt ? filmPose(F.A, t + dt) : P;
      if (Q.done) continue;
      need = Math.max(need, filmClear(s, Q.p) - Q.p[2]);
      // and the line from the camera to where it looks, a third of the way along, so it isn't through a wall
      if (!dt) { const m = [0, 1, 2].map((j) => lerp(Q.p[j], Q.a[j], 0.25)); need = Math.max(need, filmClear(s, m) - m[2]); }
    }
    const dtf = Math.min(0.1, (now - (F.lastNow || now)) / 1000);
    F.lift = Math.max(need, (F.lift || 0) - dtf * m2tf(6) * Math.max(0.2, 1 - (F.lift || 0)));
  }
  F.lastNow = now;
  const lift = F.lift || 0, PP = [P.p[0], P.p[1], P.p[2] + lift];
  const aim = filmAim(PP, [P.a[0], P.a[1], P.a[2] + lift * 0.5]);
  s.filmView = { ...v, x: PP[0] - s.gx, y: PP[1] - s.gy, z: F.ground + PP[2], yaw: aim.yaw, pitch: aim.pitch, roll: P.roll || 0 };   // a gentle bank into the turns
  F.body = P.body; F.t = t;
  if (F.bars) { const u = Math.min(1, Math.max(0, t / 1.5)), o = Math.min(1, Math.max(0, (FILM_LEN - t) / 0.8)); F.bars.style.setProperty('--film-bars', String(u * u * (3 - 2 * u) * o)); }
  if (F.logo && P.logo > 0.001 && !F.logo.classList.contains('on')) F.logo.classList.add('on');
  if (F.logo) { F.logo.style.opacity = String(Math.min(1, P.logo * 3)); F.logo.style.setProperty('--film-k', String(P.logo)); }
}
// the height (tiles over the ground) the camera must be at to clear any building at world point p, with a margin
const lerp = (a, b, k) => a + (b - a) * k;
function filmClear(s, p) {
  let top = 0;
  for (const [ox, oy] of [[0, 0], [0.06, 0], [-0.06, 0], [0, 0.06], [0, -0.06]]) {
    const px = p[0] + ox, py = p[1] + oy, wx = Math.round(px), wy = Math.round(py), c = cellOf(s, wx, wy);
    if (!c) continue;
    const h = groundObstructionAt(wx, wy, c, px, py, Math.max(0.01, p[2]), 0);
    if (h > 0) top = Math.max(top, h);
  }
  return top > 0 ? top + m2tf(4) : 0;
}
// you in the film: walking out of the door and on down the street, looking up and round you as you go
function filmSelf(s) {
  const F = s.film;
  if (!F?.body || !selfLookNow(s)) return null;
  const t = F.t || 0, g = filmGaze(t), walking = filmWalking(t);
  return { x: F.body[0], y: F.body[1], z: F.ground, hd: F.body[2], o: s.packLook.o, k: s.packLook.k,
    clip: walking ? 'walk' : 'idle', gd: m2tf(filmWalked(t)), dir: 0, twist: -g.yaw * Math.PI / 180, look: g.pitch };
}
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st?.film) st.film.over = true; });
// to watch it again from wherever you stand on the street, facing the way you face: __playFilm() in the console
if (typeof window !== 'undefined') window.__playFilm = (name = 'first_out') => { const v = st?.foot && !st.inside && st.freeCam.view(); if (!v) return false; st.filmWant = { name, x: st.gx + v.x, y: st.gy + v.y, yaw: v.yaw, at: performance.now() }; return true; };
function owCineTick(s, now) {
  const I = s.inside, r = I?.room, name = r?.L?.spec?.cine;
  // a room kept hidden till you're let through (spec.hidden_until) is never hidden once you're in it (a reload there)
  if (r?.L?.spec?.hidden_until) selfLookMessage(r.L.spec.hidden_until);
  if (!s.cine && name && CINE_SHOTS[name] && !cineSeen.has(r.key)) {
    const v = s.freeCam.view();
    if (!v) return;
    if (name === 'arrival' && !(voidArriveAt && now - voidArriveAt < 3000)) return;
    cineSeen.add(r.key);
    const t0 = name === 'arrival' ? voidArriveAt : now;
    s.cine = { keys: CINE_SHOTS[name], t0, yaw0: v.yaw, pitch0: v.pitch, room: r.key };
    // the arrival's close-up figure comes to life on the shot's clock (owFigTick: body.wake)
    if (name === 'arrival') s.cineWake = { room: r.key, t0 };
  }
  const C = s.cine;
  // the cold open starts on the arrival's first frame ('void:arrive') and plays over it, and the void waits behind it
  // (gl/room-void.js arrival): the shot's clock waits too, or the attendant wakes and greets you under the intro
  if (C && s.cineWake && C.room === s.cineWake.room && typeof document !== 'undefined' && document.querySelector('#intro-cinematic:not(.held)')) {
    C.t0 = now; s.cineWake.t0 = now; C.wakeHeard = false; C.faced = false;
  }
  // and it keeps to the build's own clock (gl/room-void.js arrival), which stands still while the page is hidden: on its
  // own, an alt-tab during the build had him printed and greeting you before the room was there
  const VA = typeof window !== 'undefined' ? window.__voidArrival : null;
  if (C && s.cineWake && C.room === s.cineWake.room && VA && now - VA.at < 500 && VA.t0 > C.t0) { C.t0 = VA.t0; s.cineWake.t0 = VA.t0; }
  // (the view's root is marked while a shot holds the camera, so the card and the F prompt keep out of it)
  s.root?.classList.toggle('ow-cine', !!C);
  // a room that wants the picture alone (flags.room.bare: the In Between, the Lattice): no readouts in the corner but ✕
  s.root?.classList.toggle('fl-bare', !!s.inside?.room?.L?.spec?.bare);
  if (s.owWalk) { owWalkTick(s, now); return; }
  if (!C) {
    s.cineNow = null;
    // a `held_look` that came while a shot held the camera, or before the room was up, plays now (freelookHeldLook)
    if (heldPending) { if (now - heldPending.at > 30000) heldPending = null; else { const m = heldPending.msg; heldPending = null; freelookHeldLook(m); } }
    return;
  }
  // the arrival's attendant heard coming into being: ghostPrint (client/shared/spark-sfx.js) while he's printed
  // from his toes to his head, the first 0.15 of his wake (gl/room-people.js stalkBones), straight ahead, where the shot has him
  if (s.cineWake && C.room === s.cineWake.room && !C.wakeHeard && (now - C.t0) / 1000 > ARRIVAL_WAKE.at) {
    C.wakeHeard = true; C.wakeAt = now;
    voidPrint(s, s.inside?.room, { dur: ARRIVAL_WAKE.print, t0: now });
    import('../../../shared/spark-sfx.js').then((m) => { globalThis.AudioEngine?.playSfx?.(m.ghostPrint({ dur: ARRIVAL_WAKE.print, seed: 1717 }), 1); globalThis.AudioEngine?.playSfx?.(m.laserSweep({ dur: ARRIVAL_WAKE.print, rise: 1, gain: 0.8, seed: 1718 }), 1); }).catch(() => {});
  }
  // the arrival's: he speaks as his examination ends (the server says when he's done: freelookGreeted), and it lets go then
  if (s.cineWake && C.room === s.cineWake.room && !C.greetAsked && (now - C.t0) / 1000 > ARRIVAL_GREET && C.wakeHeard && (now - C.wakeAt) / 1000 > ARRIVAL_WAKE.print + 0.4) { C.greetAsked = true; s.cineTalk = { room: C.room, asked: now, t0: null, until: 0 }; owTalkListen(); s.cinePull = { room: C.room, t0: now }; import('../net.js').then((n) => n.sendCmdSilent('attendantgreet')).catch(() => {}); }
  // the arrival's faces him: its yaw is from the way to the attendant, found as soon as he's placed (in the first
  // seconds, while the view's still white and level, so the turn is never seen)
  if (s.cineWake && C.room === s.cineWake.room && !C.faced && (now - C.t0) / 1000 < 2.2) { const at = cineAimAt(s); if (at) { C.yaw0 = at.yaw; C.faced = true; } }
  if (C.greeted && !C.over) { s.cine = null; s.cineNow = null; if (C.last) s.freeCam.aimAt(C.last.yaw, C.last.pitch); return; }
  const pose = !C.over && I?.room?.key === C.room ? cinePose(C.keys, (now - C.t0) / 1000, { pitch: C.pitch0 * 180 / Math.PI }) : null;
  // over: back where you were looking when it began if it was skipped (and whatever it was waking is awake), or left
  // where the shot ends if it played through
  if (!pose) { s.cine = null; s.cineNow = null; if (C.over || !C.last) { s.freeCam.aimAt(C.yaw0, C.pitch0); if (s.cineWake) s.cineWake.t0 = -1e9; } else s.freeCam.aimAt(C.last.yaw, C.last.pitch); return; }
  s.cineNow = pose;
  let yaw = C.yaw0 + pose.yaw, pitch = pose.pitch * Math.PI / 180;
  // turned toward the room's close-up figure (the attendant), by the shot's aim
  if (pose.aim > 0) { const at = cineAimAt(s); if (at) { const wrap = (a) => ((a % 360) + 540) % 360 - 180; yaw += wrap(at.yaw - yaw) * pose.aim; pitch += (at.pitch - pitch) * pose.aim; } }
  C.last = { yaw, pitch };
  // the lattice's surge (lattice-surge.js): the view shaken by the hit, and you a step back from it
  const Hs = s.owHeld?.surge && s.owHeld.room === C.room ? s.owHeld : null;
  if (Hs) {
    const ts = (now - Hs.t0) / 1000, sh = surgeShake(ts);
    if (sh) { yaw += sh.yaw; pitch += sh.pitch * Math.PI / 180; }
    const st0 = surgeStep(ts), d = st0 - (Hs.stepped || 0);
    if (d > 0) { Hs.stepped = st0; const F = C.yaw0 * Math.PI / 180, m = m2tf(d); s.freeCam.rebase(-Math.sin(F) * m, Math.cos(F) * m); }
  }
  s.freeCam.aimAt(yaw, pitch);   // (yaw in degrees, pitch in radians, as owTalkTick)
}
// `held_look` (plugins/prologue, as the holosign hands you the X-90): something put in your hands, looked at. A short
// shot (cine-cam.js HELD_SHOTS) brings your hands up palms up with it on them (gl/room-held.js heldGadget, drawn by
// owFigTick in front of your eyes). True when it played; a shot already running is left alone.
// (with `surge`, the lattice's surge plays first, lattice-surge.js, and the offer runs SURGE.len later)
const SURGED_SHOTS = Object.freeze([...SURGE_SHOTS, ...OFFER_SHOTS.map((k) => ({ ...k, t: k.t + SURGE.len }))]);
// what's kept in your hand lets go (`held_look` with `drop`, F pressed, or you've left the room)
let heldPending = null;   // a `held_look` waiting for the camera (freelookHeldLook)
function owHeldDrop(s) { setGlassFocus(0); s.x90Meter?.remove(); s.x90Meter = null; s.owHeld = null; s.owHeldHint?.remove(); s.owHeldHint = null; }
let holoMod = null;   // room-holosign.js, loaded when a sign hands something over (its panels' corners, its state)
const sfx = (make) => import('../../../shared/spark-sfx.js').then((m) => { globalThis.AudioEngine?.playSfx?.(make(m), 1); }).catch(() => {});
// the hint along the bottom changed (the offer's "take" to the held "use")
function owHeldHintSet(s, H, text) { s.owHeldHint?.remove(); s.owHeldHint = null; H.hint = text; }
// F on what's offered or held: off the podium's arm into your hands, looked over; or, held, used. Handed over by a
// holosign, using it is the carve (owHeldPodium), played here while the command goes to the server, which opens the way
// on as the carve finishes (plugins/prologue useHolocaster). Anything else lets go and sends its command.
function owHeldKey(s, down = true) {
  const H = s.owHeld, now = performance.now(), v = s.freeCam?.view();
  if (!H) return;
  // the kept X-90 fires while F (or the button) is held, and stops when it's let go (owX90Keep does the rest)
  if (H.sign && H.phase === 'keep') {
    if (down && !H.firing) {
      H.firing = true; H.burst = { t0: now, globe: false, miss: null, told: false };
      sfx((m) => m.laserSweep({ dur: 1.2, rise: 1, gain: 0.6, seed: 3333 + (now | 0) % 97 }));
    } else if (!down && H.firing) {
      H.firing = false;
      const B = H.burst, long = now - B.t0 > 180;
      if (!B.globe && long) x90Event(s, H, B.miss || 'miss');
      else if (B.globe && H.prog > 0 && H.prog < 1) x90Event(s, H, 'letgo');
    }
    return;
  }
  if (!down) return;
  if (H.phase === 'offer') {
    if ((now - H.t0) / 1000 - (H.off || 0) < 2.0 || !v) return;
    H.phase = 'take'; H.tk = now; H.reachAt = null; H.taken = false; H.takeF = null; owHeldHintSet(s, H, null);
    s.cine = { keys: TAKE_SHOTS, t0: now, yaw0: v.yaw, pitch0: 0, room: H.room, faced: true, wakeHeard: true, greetAsked: true };
    sfx((m) => m.sparkShimmer({ dur: 1.4, rise: 1, gain: 0.55, seed: 3131 }));
    return;
  }
  if (H.phase === 'take' || H.phase === 'carve') return;
  if (H.keep && H.room !== s.inside?.room?.key) return;   // kept, but its lock is back in its own room
  const u = H.use;
  owHeldDrop(s);
  import('../net.js').then((m) => m.sendCmd(u)).catch(() => {});
}
// THE X-90, AIMED AND FIRED BY HAND (H.sign kept): it fires from wherever you are at whatever's in the middle of your
// view. Held on the disc (the holosign's globe) the beam goes through it and cuts the doorway a bit at a time; let go,
// or drift off, and the outline glitches and fades, and if it fades out there's no door and you fire again. Fired at the
// attendant, his shield throws the beam onto the wall and the doorway's cut anyway. Everything else is a miss. Each of
// those goes to the server as `use X-90 ... <event>` so he has something to say about it (plugins/prologue useHolocaster);
// only `cut` and `shield` spend it.
const X90_CUT_S = 2.6, X90_GRACE_S = 0.35, X90_FADE_S = 3.2;
const x90Said = new Map();
function x90Event(s, H, ev) {
  const now = performance.now();
  if (ev !== 'cut' && ev !== 'shield' && now - (x90Said.get(ev) || 0) < 2500) return;
  x90Said.set(ev, now);
  import('../net.js').then((m) => m.sendCmd(`${H.use} ${ev}`)).catch(() => {});
}
// the way you're looking, as a ray in the room's frame (roomAimAt worked backward)
function x90Ray(s, r) {
  const v = s.freeCam?.view(), eye = owEyeInRoom(s, r), M = r.M;
  if (!v || !eye || !M) return null;
  const Y = v.yaw * Math.PI / 180, P = v.pitch, w = [Math.sin(Y) * Math.cos(P), -Math.cos(Y) * Math.cos(P), Math.sin(P)];
  const d = [M[0] * w[0] + M[1] * w[1] + M[2] * w[2], M[4] * w[0] + M[5] * w[1] + M[6] * w[2], M[8] * w[0] + M[9] * w[1] + M[10] * w[2]];
  return { o: eye, d: unitv(d) };
}
function x90Attendant(s, r) {
  const I = s.inside, L = r.L;
  const b = (closeupBodies(L, I?.people || [], I?.you) || []).find((x) => x.figure?.stalks);
  if (!b?.at) return null;
  const h = +(b.figure?.height || 1.75);
  // his shield: an upright ellipsoid (SY taller than wide) clear of him all round, head and feet included
  const R = Math.max(1.05, (h * 0.52 + 0.35) / 1.35);
  return { c: L.world(b.at[0], b.at[1], h * 0.52), foot: L.world(b.at[0], b.at[1], 0), h, R, SY: 1.35 };
}
// what the ray hits first: the disc, the attendant, or the room's box (its walls, floor and ceiling)
function x90Hit(s, r, geo, ray) {
  const { o, d } = ray, L = r.L, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], at = (t) => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  const sphere = (c, R) => { const m = sub(o, c), b = dot(m, d), q = dot(m, m) - R * R, D = b * b - q; if (D < 0) return null; const t = -b - Math.sqrt(D); return t > 0.05 ? t : null; };
  let best = { t: Infinity };
  const tg = sphere(geo.globe, geo.R * 1.6 + 0.08);
  if (tg != null) best = { t: tg, kind: 'globe' };
  const A = x90Attendant(s, r);
  if (A) {
    // (his shield's ellipsoid: squash y by SY and it's a sphere of radius R; the beam stops on its surface)
    const m = sub(o, A.c), sq = [1, 1 / A.SY, 1], mm = m.map((x, i) => x * sq[i]), dd = d.map((x, i) => x * sq[i]);
    const a = dot(dd, dd), b = dot(mm, dd), c = dot(mm, mm) - A.R * A.R, D = b * b - a * c;
    if (a > 1e-9 && D >= 0) { const t = (-b - Math.sqrt(D)) / a; if (t > 0.05 && t < best.t) best = { t, kind: 'attendant', A }; }
  }
  // the room's box, in its own u, v, y (world() is affine: unit across, unit back, metres up)
  const O = L.world(0, 0, 0), eu = sub(L.world(1, 0, 0), O), ev = sub(L.world(0, 1, 0), O);
  const loc = (p) => { const q = sub(p, O); return [dot(q, eu), dot(q, ev), q[1]]; };
  const lo = loc(o), ld = [dot(d, eu), dot(d, ev), d[1]], hu = (L.w || 8) / 2, D = L.d || 10, H = L.h || L.spec?.h || 3;
  const box = [[-hu, hu], [0, D], [0, H]], names = [['wall', 'wall'], ['wall', 'wall'], ['floor', 'ceiling']];
  let tb = Infinity, kb = 'wall', nb = null;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(ld[k]) < 1e-6) continue;
    const side = ld[k] > 0 ? 1 : 0, t = (box[k][side] - lo[k]) / ld[k];
    if (t > 0.05 && t < tb) { tb = t; kb = names[k][side]; nb = k === 2 ? [0, side ? -1 : 1, 0] : (k === 0 ? eu : ev).map((x) => x * (side ? -1 : 1)); }
  }
  if (!Number.isFinite(tb)) tb = 8;
  if (tb < best.t) best = { t: tb, kind: kb, n: nb };
  best.p = at(Math.min(best.t, 30));
  return best;
}
// the meter under the X-90 while you're at it: what to do, and how much of the door you've got
function x90Meter(s, H, show, text, prog, bad) {
  let m = s.x90Meter;
  if (!show) { m?.remove(); s.x90Meter = null; return; }
  if (!m && s.root) {
    m = document.createElement('div');
    m.style.cssText = 'position:absolute;left:50%;bottom:6%;transform:translateX(-50%);width:300px;padding:6px 10px 8px;border:1px solid rgba(127,216,255,.55);border-radius:4px;background:rgba(4,12,20,.72);color:#bfeaff;font:600 13px/1.2 monospace;letter-spacing:.08em;text-align:center;pointer-events:none;z-index:5;text-shadow:0 0 6px rgba(127,216,255,.6)';
    m.innerHTML = '<div class="t"></div><div style="margin-top:5px;height:8px;border:1px solid rgba(127,216,255,.5);border-radius:2px;overflow:hidden"><div class="f" style="height:100%;width:0;background:linear-gradient(90deg,#3fb6ff,#d9f6ff)"></div></div>';
    s.root.appendChild(m); s.x90Meter = m;
  }
  if (!m) return;
  const t = m.querySelector('.t'), f = m.querySelector('.f');
  if (t.textContent !== text) t.textContent = text;
  f.style.width = `${Math.round(prog * 100)}%`;
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / (bad ? 60 : 120));
  m.style.borderColor = bad ? `rgba(255,90,120,${0.5 + 0.5 * pulse})` : `rgba(127,216,255,${0.45 + 0.5 * prog * pulse})`;
  m.style.boxShadow = bad ? '0 0 14px rgba(255,60,100,.5)' : `0 0 ${6 + 22 * prog}px rgba(127,216,255,${0.3 + 0.5 * prog})`;
  f.style.background = bad ? 'linear-gradient(90deg,#ff4a7a,#ffd0dc)' : 'linear-gradient(90deg,#3fb6ff,#d9f6ff)';
}
function owX90Keep(s, r, now, b, rh, H, geo, { eye, X, Z, hand, palm }, glows, frameAt, lit) {
  const dt = Math.min(0.1, H.lt ? (now - H.lt) / 1000 : 0); H.lt = now;
  const ease = (a, want, k) => (a ?? want) + (want - (a ?? want)) * Math.min(1, dt * k);
  // first person: held all the way up and out (holdOut's top), so the hand holding it is in view
  const third = (s.cineNow?.back || 0) > 0.4 || !!s.extView;
  H.raise = ease(H.raise, H.firing || !third ? 1 : 0.65, 6);
  H.fl = ease(H.fl, H.firing ? 1 : 0, 14);
  H.prog = H.prog || 0;
  const ray = x90Ray(s, r), hit = ray ? x90Hit(s, r, geo, ray) : null;
  // in your hand, raised, out where you can see it; its nose on what you're looking at
  const up = [eye[0] + X[0] * 0.42 + Z[0] * 0.15, eye[1] - 0.19, eye[2] + X[2] * 0.42 + Z[2] * 0.15];
  // IN THE HAND IN BOTH VIEWS, AND AIMED: it sits where the fingers grip it (the palm), and turns about that grip to
  // point where you look. Riding the palm's own frame left it pointing wherever the arm happened to be, and dropping
  // the palm in first person left it floating with no hand on it (David, 2026-12-03). With no palm in reach, `up`.
  const base = palm?.F ? palm.F.o : palm ? palm.o : up, on = H.firing && hit?.kind === 'globe';
  const shake = H.firing ? 0.0008 + (on ? 0.0022 * H.prog : 0.001) : 0;
  const o = base.map((v, i) => v + shake * Math.sin(now * (0.09 + i * 0.017)));
  const tgt = hit?.p || (ray ? ray.o.map((v, i) => v + ray.d[i] * 5) : [eye[0] + X[0] * 5, eye[1], eye[2] + X[2] * 5]);
  H.aimD = Math.hypot(tgt[0] - eye[0], tgt[1] - eye[1], tgt[2] - eye[2]);   // (how far out the arm aims next frame: owAimOf)
  // eased, so the arm follows the look smoothly and blends in from the take (owAimOf)
  H.aimDs = ease(H.aimDs, H.aimD, 3); H.aimP = ease(H.aimP, s.freeCam?.view()?.pitch || 0, 10); H.aimK = ease(H.aimK, 1, 1.8);
  // in the grip as the fingers hold it (x90Grip), so they're round it in either view; the arm does the aiming
  // With the posed grip (palm.F) it rides that frame whole: turning it about the grip to point at the target swung it
  // out of the fingers, since holdOut doesn't aim the arm (David, 2026-12-04). The beam still runs nose to target.
  const ad = unitv([tgt[0] - o[0], tgt[1] - o[1], tgt[2] - o[2]]);
  const F = palm?.F ? { ...palm.F, o } : frameAt(o, ad.map((x) => -x)), nose = rh.x90Nose(F);
  rh.heldGadget(b, F, { ...H, open: 0.35 + 0.65 * H.fl, charge: H.fl * (0.35 + 0.65 * H.prog) });
  setGlassFocus(0);
  glows.push({ p: o, c: lit(0.7 + 1.6 * H.fl), r: 0.8 });
  if (H.firing && hit?.kind === 'attendant') {
    // his shield throws it onto the wall, and the doorway's cut anyway
    H.firing = false; H.phase = 'carve'; H.mode = 'shield'; H.shieldHit = hit.p; H.shieldA = hit.A; H.aimTo = hit.p;
    H.tc = now - rh.CARVE.cut[0] * 1000; H.prog = 0;
    s.carveWatch = { t0: now - rh.CARVE.cut[0] * 1000, room: H.room };
    holoMod?.setHoloState(H.sign.id, { retract: true });
    sfx((m) => m.sparkSplash({ size: 1, seed: 4141, final: true }));
    sfx((m) => m.laserSweep({ dur: 2.2, rise: 0.4, gain: 1, seed: 4242 }));
    x90Meter(s, H, false); x90Event(s, H, 'shield');
    return;
  }
  if (on) {
    if (!H.burst.globe) { H.burst.globe = true; x90Event(s, H, 'steady'); holoMod?.setHoloState(H.sign.id, { retract: true }); }
    const was = H.prog;
    H.prog = Math.min(1, H.prog + dt / X90_CUT_S); H.off = 0;
    for (const q of [0.25, 0.5, 0.75]) if (was < q && H.prog >= q) sfx((m) => m.sparkShimmer({ dur: 0.6, rise: 1, gain: 0.35 + q * 0.5, seed: 5000 + q * 100 }));
    glows.push(...rh.heldCarve(b, { ...geo, nose, glow: H.glow }, rh.CARVE.cut[0] + H.prog * (rh.CARVE.cut[1] - rh.CARVE.cut[0])));
    if (H.prog >= 1) {
      H.firing = false; H.phase = 'carve'; H.mode = 'cut'; H.aimTo = geo.globe;
      H.tc = now - rh.CARVE.cut[1] * 1000;
      s.carveWatch = { t0: now - rh.CARVE.cut[1] * 1000, room: H.room };
      sfx((m) => m.sparkShimmer({ dur: 1.4, rise: 1, gain: 0.9, seed: 3232 }));
      x90Meter(s, H, false); x90Event(s, H, 'cut');
      return;
    }
    x90Meter(s, H, true, H.prog < 0.5 ? 'HOLD STEADY ON THE DISC' : H.prog < 0.85 ? 'KEEP HOLDING...' : 'ALMOST THERE', H.prog, false);
    return;
  }
  // off the disc: a miss, and the door so far (if any) glitches and fades
  if (H.firing) {
    if (hit) { H.burst.miss = hit.kind; glows.push(...rh.heldAim(b, nose, hit.p, hit.n || null, { glow: H.glow, fire: H.fl })); }
    if (H.burst.globe && H.prog > 0 && !H.burst.told) { H.burst.told = true; x90Event(s, H, 'letgo'); }
  } else if (hit) glows.push(...rh.heldAim(b, nose, hit.p, hit.n || null, { glow: H.glow, good: hit.kind === 'globe' }));
  if (H.prog > 0) {
    H.off = (H.off || 0) + dt;
    const gl = Math.min(1, Math.max(0, (H.off - X90_GRACE_S) / 1.2));
    if (H.off > X90_GRACE_S) H.prog = Math.max(0, H.prog - dt / X90_FADE_S * (0.5 + gl));
    glows.push(...rh.heldCarve(b, { ...geo, nose, glow: H.glow, beamOff: true, glitch: Math.max(0.15, gl) }, rh.CARVE.cut[0] + H.prog * (rh.CARVE.cut[1] - rh.CARVE.cut[0])));
    if (H.prog <= 0) { H.off = 0; x90Event(s, H, 'lost'); sfx((m) => m.sparkSplash({ size: 0.3, seed: 6161 })); holoMod?.setHoloState(H.sign.id, { retract: false }); }
    x90Meter(s, H, true, 'IT\'S SLIPPING! BACK ON THE DISC', H.prog, true);
    return;
  }
  x90Meter(s, H, true, hit?.kind === 'globe' ? 'HOLD F TO FIRE AT THE DISC' : 'AIM AT THE DISC', 0, false);
}
// which way (yaw degrees, pitch radians) a point in the room is from your eyes, as cineAimAt works out the attendant's
function roomAimAt(s, r, pt) {
  const eye = owEyeInRoom(s, r), M = r.M;
  if (!eye || !M) return null;
  const d = [pt[0] - eye[0], pt[1] - eye[1], pt[2] - eye[2]];
  const w = [M[0] * d[0] + M[4] * d[1] + M[8] * d[2], M[1] * d[0] + M[5] * d[1] + M[9] * d[2], M[2] * d[0] + M[6] * d[1] + M[10] * d[2]];
  return { yaw: Math.atan2(w[0], -w[1]) * 180 / Math.PI, pitch: Math.atan2(w[2], Math.hypot(w[0], w[1])) };
}
const unitv = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const hexLin = (h) => { const n = parseInt(String(h).slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255].map((c) => (c / 255) ** 2.2); };
// the holosign's podium, globe and the wall behind it, in the room: the arm's frame on the floor at the podium's face,
// the globe's middle and size, and the foot of the doorway the carve cuts in the north wall
function signGeom(r, p) {
  const L = r.L, G = holoPodium(p), base = p.y0 || 0, [fu, fv] = facing((p.turn || 0) + 180);
  const o = L.world(p.u + fu * G.pd / 2, p.v + fv * G.pd / 2, base), q = L.world(p.u + fu * (G.pd / 2 + 1), p.v + fv * (G.pd / 2 + 1), base);
  const X = unitv([q[0] - o[0], 0, q[2] - o[2]]), Z = [-X[2], 0, X[0]];
  // the doorway is cut where the room's real way north opens (gl/room-mesh.js voidRoom.north, gl/room-void.js draws it
  // opening on lattice_onward): the middle of its wall, or of the back wall without one. Its foot, across and into the room.
  const S = L.spec || {}, hu = L.w / 2, D = L.d;
  const nx = (S.openings || []).find((q) => q.dir === 'north' && q.wall && Number.isFinite(q.a) && Number.isFinite(q.b));
  const m = nx ? (nx.a + nx.b) / 2 : 0, wl = nx ? nx.wall : 'back';
  const [nu, nv] = wl === 'front' ? [m, 0] : wl === 'left' ? [-hu, m] : wl === 'right' ? [hu, m] : [m, D];
  const [iu, iv] = wl === 'front' ? [0, 1] : wl === 'left' ? [1, 0] : wl === 'right' ? [-1, 0] : [0, -1];
  const w0 = L.world(nu, nv, 0), w1 = L.world(nu + iu, nv + iv, 0), s1 = L.world(nu - iv, nv + iu, 0);
  const n = unitv([w1[0] - w0[0], w1[1] - w0[1], w1[2] - w0[2]]), side = unitv([s1[0] - w0[0], s1[1] - w0[1], s1[2] - w0[2]]);
  return { arm: { o, X, Y: [0, 1, 0], Z }, globe: L.world(p.u, p.v, base + G.cy), R: G.R, wall: w0, side, n, up: [0, 1, 0] };
}
// WALKING UP TO THE SIGN (the holosign's touch, before the surge): from wherever you stood, you walk to the front of
// its reader and square up to it, looking down at the print, and then the surge's shot plays from there. The walk is
// the camera moved, so your own body walks it (selfGait reads the view's steps). Where you stand: your shoulder
// STAND_M out from the reader's lip, which is where touchSign's flat palm comes down on it.
const WALK_STAND_M = 0.42, WALK_HAND_M = 0.17, WALK_SPEED = 1.15, WALK_PITCH = -14;
function owWalkStart(s, r, p, v, now, msg) {
  const G = holoPodium(p), [fu, fv] = facing((p.turn || 0) + 180), out = G.pd / 2 + G.reach + WALK_STAND_M - FP_BODY.back;
  const tu = p.u + fu * out, tv = p.v + fv * out;
  // roomUV is affine in the view's x, y: worked backward from three points
  const a = roomUV(s, r, v.x, v.y), bx = roomUV(s, r, v.x + 1, v.y), by = roomUV(s, r, v.x, v.y + 1);
  if (!a || !bx || !by) return false;
  const m00 = bx[0] - a[0], m10 = bx[1] - a[1], m01 = by[0] - a[0], m11 = by[1] - a[1], det = m00 * m11 - m01 * m10;
  if (!det) return false;
  const toXY = (u, w) => { const du = u - a[0], dw = w - a[1]; return [v.x + (du * m11 - m01 * dw) / det, v.y + (m00 * dw - m10 * du) / det]; };
  const [cx, cy] = toXY(tu, tv), [gx, gy] = toXY(p.u, p.v);
  // facing the podium: ahead is (sin yaw, -cos yaw) in the view's x, y
  const yaw1 = Math.atan2(gx - cx, -(gy - cy)) * 180 / Math.PI, turn = ((yaw1 - v.yaw) % 360 + 540) % 360 - 180;
  // touchSign presses with the right hand, WALK_HAND_M right of the body's centre when it lands (measured off the clip; the arm comes in across the
  // body as it reaches, so it is less than the shoulder): stand that far LEFT
  // of the print's line so the right palm, not the chest, comes down on it. (Right is (cos yaw, sin yaw); this
  // once stood you right of it, which put the palm a body's width off the print.)
  const yr = yaw1 * Math.PI / 180, [ox, oy] = toXY(a[0] + 1, a[1]), perM = Math.hypot(ox - v.x, oy - v.y);
  const x1 = cx - Math.cos(yr) * WALK_HAND_M * perM, y1 = cy - Math.sin(yr) * WALK_HAND_M * perM;
  const dist = Math.hypot(tu - a[0], tv - a[1]);
  const dur = Math.min(3.2, Math.max(0.7, dist / WALK_SPEED + Math.abs(turn) / 400));
  s.owWalk = { x0: v.x, y0: v.y, x1, y1, yaw0: v.yaw, turn, pitch0: v.pitch, t0: now, dur, msg, room: r.key, at: [v.x, v.y] };
  return true;
}
function owWalkTick(s, now) {
  const W = s.owWalk, v = s.freeCam.view();
  if (!v || s.inside?.room?.key !== W.room) { s.owWalk = null; return; }
  const k = Math.min(1, (now - W.t0) / 1000 / W.dur), sm = (x) => x * x * (3 - 2 * x);
  // the feet ease in and out; the head turns to the sign early in the walk and tips down to the print at the end
  const g = sm(k), turnK = sm(Math.min(1, k * 1.8)), lookK = sm(Math.max(0, (k - 0.55) / 0.45));
  const x = W.x0 + (W.x1 - W.x0) * g, y = W.y0 + (W.y1 - W.y0) * g;
  s.freeCam.rebase(x - W.at[0], y - W.at[1]);
  W.at = [x, y];
  s.freeCam.aimAt(W.yaw0 + W.turn * turnK, W.pitch0 + (WALK_PITCH * Math.PI / 180 - W.pitch0) * lookK);
  if (k >= 1) { s.owWalk = null; freelookHeldLook(W.msg); }
}
function owHeldHintShow(s, H) {
  if (!H.hint || s.owHeldHint || !s.root) return;
  const d = document.createElement('div');
  d.className = 'fl-held-hint';
  d.textContent = H.hint;
  d.style.cssText = 'position:absolute;left:50%;bottom:6%;transform:translateX(-50%);padding:6px 14px;border:1px solid rgba(127,216,255,.55);border-radius:4px;background:rgba(4,12,20,.72);color:#bfeaff;font:600 14px/1.2 monospace;letter-spacing:.08em;pointer-events:none;z-index:5;text-shadow:0 0 6px rgba(127,216,255,.6)';
  s.root.appendChild(d);
  s.owHeldHint = d;
}
export function freelookHeldLook(msg) {
  // (the carve plays out on its own clock; the server's drop as it's used doesn't cut it short)
  if (msg.drop) { heldPending = null; if (st && st.owHeld?.phase !== 'carve') owHeldDrop(st); return true; }
  const s = st, v = s?.freeCam?.view(), r = s?.inside?.room;
  // (a shot still running, or the room not up yet: kept and played when the camera's free, never dropped, or the X-90
  // the server just put in your pack is never shown or taken)
  if (!r || !v || s.cine) { heldPending = { msg, at: performance.now() }; return false; }
  heldPending = null;
  const now = performance.now();
  const off = msg.surge ? SURGE.len : 0;
  // from 'podium': offered on an arm out of the room's holosign, where there is one, and taken with F
  const sign = msg.from === 'podium' ? (r.L?.placed || []).find((p) => p.form === 'holosign') : null;
  // the touch starts with you walking up to the reader and squaring to it, wherever you typed it from (owWalkStart);
  // the print stays dark until your palm lands on it (SURGE.palm)
  if (sign && msg.surge && !msg.walked) {
    if (!holoMod) import('./room-holosign.js').then((m) => { holoMod = m; m.holdHolo(sign.id); }).catch(() => {});
    else holoMod.holdHolo(sign.id);
    if (owWalkStart(s, r, sign, v, now, { ...msg, walked: true })) return true;
  }
  // `held`: it's already yours (a reconnect, or back in the room): straight into your hand, no offer
  if (msg.held && sign) {
    if (s.owHeld?.phase === 'keep' || s.owHeld?.phase === 'carve') return true;
    s.owHeld = { kind: msg.kind || 'wedge', col: msg.col, glow: msg.glow, plinth: false, surge: false, keep: true, use: msg.use || null, hint: msg.hint || null, useHint: msg.hint || null, gain: null, off: 0, t0: now - 60000, until: Infinity, room: r.key, sign, phase: 'keep' };
    if (!holoMod) import('./room-holosign.js').then((m) => { holoMod = m; }).catch(() => {});
    return true;
  }
  s.owHeld = { kind: msg.kind || 'wedge', col: msg.col, glow: msg.glow, plinth: !!msg.plinth, surge: !!msg.surge, keep: !!msg.keep, use: msg.use || null, hint: sign ? null : msg.hint || null, useHint: msg.hint || null, takeHint: msg.takeHint || 'Press F to take the X-90', gain: msg.gain || null, off, t0: now, until: sign ? Infinity : now + (off + (msg.plinth ? OFFER_UNTIL : HELD_UNTIL)) * 1000, room: r.key, sign, phase: sign ? 'offer' : null };
  if (sign) import('./room-holosign.js').then((m) => { holoMod = m; }).catch(() => {});
  if (msg.surge) sfx((m) => m.laserSweep({ dur: SURGE.up[1] - SURGE.up[0], rise: 1, gain: 0.9, seed: 2121 }));
  const keys = sign ? (msg.surge ? SURGE_SHOTS : null) : msg.surge ? SURGED_SHOTS : msg.plinth ? OFFER_SHOTS : HELD_SHOTS;
  if (keys) s.cine = { keys, t0: now, yaw0: v.yaw, pitch0: 0, room: r.key, faced: true, wakeHeard: true, greetAsked: true };
  return true;
}
// what's held up to look at (owHeld), in front of your eyes in the room's frame, low as your hands are, into its own batch
// where the palms-up hands (actor3d handsOut) put it: ahead of your eyes, to the right, below
// THE OFFER (`plinth` on the message, the holosign's X-90): before it's yours it's offered. A plinth grows out of the floor
// in front of you (gl/room-held.js heldPlinth) with the thing floating over it, turning; your hands go out (OFFER_SHOTS),
// it drifts down into your palm, and the plinth sinks back into the floor while you look it over.
const HELD_SIDE = 0.21, HELD_AHEAD = 0.31, PLINTH_AHEAD = 0.62;
const KEPT_SIDE = 0.17, KEPT_AHEAD = 0.42, KEPT_DROP = 0.24;   // the X-90 once it's yours (owHeldDraw): in view at a level look
// where it sits in the hand: in the palm and toward the fingers, not low and back over the wrist
const GRIP_AHEAD = 0.055, GRIP_DROP = 0.012;
const gripOf = (hand, X) => [hand[0] + X[0] * GRIP_AHEAD, hand[1] - GRIP_DROP, hand[2] + X[2] * GRIP_AHEAD];
const PLINTH_UP = [0, 1.6], PLINTH_TAKE = [2.9, 3.7], PLINTH_DOWN = [4.6, 6.2];
// YOU, POSED IN THE ROOM'S FRAME, for your hand only (the holosign's X-90 rides your palm: gl/room-held.js palmOf).
// Your first-person body is drawn by the street's layer (fpSelf) in its own frame, so this is the same body and clip
// posed again here and not drawn: where fpSelf stands you (FP_BODY.back behind the eye), facing as it faces you.
function owHeldSelfRec(s, r, now, rp) {
  const H = s.owHeld;
  if (!H?.sign || H.room !== r.key || !H.phase || H.phase === 'offer') return null;
  const look = selfLookNow(s), v = s.freeCam?.view();
  if (!look || !v) return null;
  const C = s.cineNow, hc = heldClipNow(s, now);
  const clip = C?.clip || hc?.clip;
  if (!clip) return null;
  const ph = C?.clip ? Math.min(0.999, C.clipAt / (CLIP_DUR_S[C.clip] || 4)) : hc.ph;
  // crouched, the drawn body (fpSelf) stands further back and lower; this one stands where it does, or the X-90 hung at
  // a standing hand's height over a crouched body (David, 2026-12-04)
  const ck = s.foot ? Math.max(0, Math.min(1, (1 - (s.foot.eyeK ?? 1)) / (1 - FOOT_CROUCH))) : 0;
  const Y = (C && s.cine ? s.cine.yaw0 : v.yaw) * Math.PI / 180, bk = m2tf(FP_BODY.back + (C?.clip ? 0 : 0.3 * ck));
  const a = roomUV(s, r, v.x - Math.sin(Y) * bk, v.y + Math.cos(Y) * bk), f = roomUV(s, r, v.x + Math.sin(Y) * bk, v.y - Math.cos(Y) * bk);
  if (!a || !f) return null;
  const L = look.o.hd;
  // seen from behind you the body is drawn where you stand, facing your legs (extSelf), not FP_BODY.back behind the eye
  const E = s.extView, third = !C?.clip && !!E && E.lx != null;
  let at = a, fa = f;
  if (third) {
    const Fl = selfLegs(E, E.mv > 0.02) * Math.PI / 180;
    at = roomUV(s, r, E.lx, E.ly); fa = roomUV(s, r, E.lx + Math.sin(Fl) * bk, E.ly - Math.cos(Fl) * bk);
    if (!at || !fa) { at = a; fa = f; }
  }
  // the hands' clip on the arms over the stance, as the drawn body has it (handsOver)
  const arms = !C?.clip && hc ? handsOver(hc) : null;
  // and the legs under them as the drawn body has them: crouched, sneaking or running (selfClip), not always stood idle
  const mv = third ? E.mv : s.fp?.mv || 0, sc = arms ? selfClip(s, third ? E : s.fp || {}, mv > 0.02, look.k) : {};
  const legs = sc.hdClip ? { clip: sc.hdClip, phase: sc.hdPh || 0 } : { clip: mv > 0.02 && arms ? 'walk' : 'idle', phase: 0 };
  const lift = !third && !C?.clip ? -0.45 * ck : 0;   // fpSelf's own drop under a crouched eye
  const body = { id: L.id, fade: L.id + ':x90hand', turn: false, sex: L.sex, figure: L.figure, wear: L.wear || null, sculpt: true, pose: 'stand', at, ...(lift ? { lift } : {}), yaw: roomYaw(r.L, fa[0] - at[0], fa[1] - at[1]), clip: arms ? legs.clip : clip, phase: arms ? legs.phase : ph, ...(arms ? { arms } : {}), ...owTakeHolds(s, now), ...owAimOf(s) };
  const place = roomPlace(r.L, body);
  H.place = place;   // (where you stand in the room, for the take's reach: owReachOf)
  // THE HAND THAT'S DRAWN: your body as the street's close-up layer last posed it (gl/street-hd.js streetSelf), its
  // bones carried from where it stood there to where you stand here. A body posed again here missed the drawn one's
  // twist, gait and turn, so the X-90 hung off to one side of the fingers and shook (David, 2026-12-08).
  const S = streetSelf;
  if (S.rec?.rows && S.body && now - S.t < 120) return carryRec(S.rec, roomPlace(null, S.body), place);
  try { return rp.figurePeople(r.L, [body], now / 1000, { level: 'hd' })[0] || null; } catch { return null; }
}
// where a body stands (gl/room-people.js placeOf, standing): its feet O and its axes, +X its left, +Y up, +Z ahead.
// With no layout, the street's close-up frame, where world(a, b, h) is [a, h, b].
function roomPlace(L, b) {
  const y = b.yaw || 0, O = L ? L.world(b.at[0], b.at[1], (L.baseAt?.(b.at[0], b.at[1]) || 0) + (b.lift || 0)) : [b.at[0], b.lift || 0, b.at[1]];
  return { O, AX: [Math.cos(y), 0, -Math.sin(y)], AY: [0, 1, 0], AZ: [Math.sin(y), 0, Math.cos(y)] };
}
// a posed record's bones moved rigidly from one stance (A) to another (B): into the body's own frame off A, out off B
function carryRec(rec, A, B) {
  const R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => B.AX[i] * A.AX[j] + B.AY[i] * A.AY[j] + B.AZ[i] * A.AZ[j]));
  const src = rec.rows, rows = new Float32Array(src.length);
  for (let o = 0; o + 12 <= src.length; o += 12) {
    const tv = [src[o + 3] - A.O[0], src[o + 7] - A.O[1], src[o + 11] - A.O[2]];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) rows[o + i * 4 + j] = R[i][0] * src[o + j] + R[i][1] * src[o + 4 + j] + R[i][2] * src[o + 8 + j];
      rows[o + i * 4 + 3] = R[i][0] * tv[0] + R[i][1] * tv[1] + R[i][2] * tv[2] + B.O[i];
    }
  }
  return { ...rec, rows };
}
// kept, the right arm points the X-90 at what you're looking at (gl/figure-reach.js `aim`), so the beam leaves along
// the arm. Given in the body's own frame (metres from its feet, facing +Z), since your drawn body (fpSelf) and the one
// posed in the room for the X-90's grip (owHeldSelfRec) stand in different frames and both must point it alike:
// your view's pitch, out to what the ray hit last frame (owX90Keep keeps H.aimD), from eye height.
function owAimOf(s) {
  const H = s.owHeld, v = s.freeCam?.view();
  if (!H?.sign || H.phase !== 'keep' || !v || s.cine) return {};
  // (the distance and pitch eased in owX90Keep: the raw ray's distance flipped between the disc and the wall behind it
  // and the arm jumped between two places; k comes up from 0 as the take hands over, so the point blends in)
  const D = Math.max(1, Math.min(12, H.aimDs || H.aimD || 5)), P = H.aimP ?? (v.pitch || 0);
  return { aim: { side: 'R', local: [0, 1.58 + Math.sin(P) * D, FP_BODY.back + Math.cos(P) * D], k: H.aimK ?? 0, out: 0.52 } };
}
function owHeldDraw(s, r, now, b, rh, me) {
  const H = s.owHeld;
  // kept until it's used: out of its room it's still yours, just not drawn (and its hint goes with it)
  if (H && H.room !== r.key && H.keep) { s.owHeldHint?.remove(); s.owHeldHint = null; return; }
  if (!H || H.room !== r.key || (now > H.until && !H.keep)) { if (H && now > H.until) owHeldDrop(s); return; }
  if (H.keep && now > H.until) owHeldHintShow(s, H);
  const fv = s.freeCam.view(), eye = owEyeInRoom(s, r);
  if (!fv || !eye) return;
  const Y = ((H.keep && now > H.until ? null : s.cine?.yaw0) ?? fv.yaw) * Math.PI / 180, a = roomUV(s, r, fv.x + Math.sin(Y) * 0.05, fv.y - Math.cos(Y) * 0.05);
  if (!a) return;
  const A = r.L.world(a[0], a[1], OW_EYE_M), f = [A[0] - eye[0], 0, A[2] - eye[2]], l = Math.hypot(f[0], f[2]) || 1, X = [f[0] / l, 0, f[2] / l];
  const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const T = (now - H.t0) / 1000 - (H.off || 0), span = ([t0, t1]) => sm((T - t0) / (t1 - t0));
  // the print lights the moment the palm lands on it (touchSign), not when the command went
  if (H.surge && H.sign && !H.pressed && T + H.off >= SURGE.palm) { H.pressed = true; holoMod?.releaseHolo(H.sign.id); }
  if (H.surge && !H.bannered && T + H.off >= SURGE.hit) { H.bannered = true; surgeBanner(s.root, H.gain || {}); }
  if (T < 0) return;
  // (on your right palm: Z is to your right, worked from the same two points)
  const Z = [-X[2], 0, X[0]], hand = [eye[0] + X[0] * HELD_AHEAD + Z[0] * HELD_SIDE, eye[1] - 0.38, eye[2] + X[2] * HELD_AHEAD + Z[2] * HELD_SIDE];
  if (H.sign) {
    // the posed body's palm, only where a hand can be: within reach and ahead of your eyes. A body posed facing the
    // wrong way or stood in the wrong spot put the X-90 behind or under the camera, unseen through the take and the
    // carve (David, 2026-12-01); then it's drawn from your hand's place as the plain hand-over is (gripOf)
    let palm = rh.palmOf?.(me) || null;
    // held as the fingers close on it (figure-grips.js x90), not squared to the camera over the palm
    // (and, while it's being taken, lying on the open palm: x90Open)
    if (palm) { palm.F = rh.x90Grip?.(me) || null; palm.Fo = rh.x90Grip?.(me, 'x90Open') || null; }
    if (palm?.o) {
      const d = [palm.o[0] - eye[0], palm.o[1] - eye[1], palm.o[2] - eye[2]], ahead = d[0] * X[0] + d[2] * X[2];
      // (seen from behind you, the hand is wherever the drawn body has it, sat on the floor or reaching: it rides the
      // palm unless it's somewhere no arm could be. The eye test put it floating ahead of the camera instead.)
      const third = (s.cineNow?.back || 0) > 0.4 || !!s.extView;
      if (third || H.taken ? !(Math.hypot(d[0], d[1], d[2]) < 2.2) : !(Math.hypot(d[0], d[1], d[2]) < 1.1 && ahead > 0.12)) palm = null;
    } else palm = null;
    owHeldPodium(s, r, now, b, rh, H, T, { eye, X, Z, hand, sm, palm });
    return;
  }
  if (!H.plinth || (H.keep && now > H.until)) {
    // kept: carried up and out in front (KEPT_*), its nose in the bottom right of a level view; at the plain hand's
    // 0.38 m down it sat ~47° under the eye, off the frame unless you looked down
    if (H.keep && now > H.until) {
      const k = [eye[0] + X[0] * KEPT_AHEAD + Z[0] * KEPT_SIDE, eye[1] - KEPT_DROP, eye[2] + X[2] * KEPT_AHEAD + Z[2] * KEPT_SIDE];
      rh.heldGadget(b, { o: gripOf(k, X), X, Y: [0, 1, 0], Z }, H); return;
    }
    // (it comes up with your hands over the first second, so it isn't just there)
    const e = sm(T / 0.9);
    rh.heldGadget(b, { o: [hand[0], hand[1] - 0.42 * (1 - e), hand[2]], X, Y: [0, 1, 0], Z }, H);
    return;
  }
  const rise = span(PLINTH_UP) * (1 - span(PLINTH_DOWN));
  const foot = [eye[0] + X[0] * PLINTH_AHEAD, eye[1] - OW_EYE_M, eye[2] + X[2] * PLINTH_AHEAD];
  const float = rh.heldPlinth(b, { o: foot, X, Y: [0, 1, 0], Z }, rise, H);
  // floating over the cradle and turning, then drawn down into your palm, settling square as it comes
  const take = span(PLINTH_TAKE), bob = 0.012 * Math.sin(T * 2.3) * (1 - take);
  const over = [foot[0], foot[1] + float + 0.02 + bob, foot[2]];
  const o = over.map((v, i) => v + (hand[i] - v) * take);
  const th = (T * 1.4 + Math.sin(T * 0.8) * 0.4) * (1 - take), c = Math.cos(th), sn = Math.sin(th);
  const Xr = [X[0] * c + Z[0] * sn, 0, X[2] * c + Z[2] * sn], Zr = [-Xr[2], 0, Xr[0]];
  rh.heldGadget(b, { o, X: Xr, Y: [0, 1, 0], Z: Zr }, H);
}
// HANDED OUT OF THE HOLOSIGN (H.sign): the podium's arm unfolds with it floating over the cradle ('offer'); F takes it,
// and it comes to you and you turn it over in front of your eyes while the arm folds away ('take'); then it's in your
// hand ('keep'); and F uses it ('carve', gl/room-held.js heldCarve): you raise it at the sign, its petals open and it
// charges, the sign's panels fold into the globe, the needle goes in, the globe magnifies it and the fat beam cuts the
// doorway into the wall behind; then the X-90 goes to dust. Its light falls on the room (r.heldGlows).
// (the look-over is held just past the view's near plane, about half a metre, or it clips away)
const EXAMINE = [0.8, 4.7, 5.6];   // seconds into the take: in front of your eyes by, back down to your hand from, to
// (TAKE_GRAB: seconds into the take when your hand closes on it: TAKE_SHOTS starts reachTake at 0.1, out by 0.14 of 6 s)
// (TAKE_LAND: when it's settled on your open palm, the reach held out at the cradle from 0.84 s to 2 s for it)
const TAKE_LAND = 1.2, TAKE_GRAB = 1.7;
// the take hands over to the keep: holdOut starts from its bottom, which is where reachTake ends, and the aim comes up
// from nothing (owX90Keep eases both), so the arm goes on from the take into the point without a jump
function owKeepFromTake(H) { H.reachAt = null; H.phase = 'keep'; H.hint = H.useHint; H.raise = 0; H.aimK = 0; H.aimDs = null; H.aimP = null; }
// From the moment the X-90 lands in your palm in the take, the fingers are closed round it (figure-grips.js x90),
// never an open hand with it lying on top
function owTakeHolds(s, now) {
  const H = s.owHeld;
  if (!H?.sign) return {};
  // kept or in use, it's gripped: the fingers stay closed round it in both views
  if (H.phase === 'keep' || H.phase === 'carve') return { holds: { R: 'x90' } };
  if (H.phase !== 'take') return {};
  // (as it comes down into the palm the thumb closes over it at once (x90Open, thumb 'close'), then the fingers at TAKE_GRAB)
  const tk = (now - H.tk) / 1000, reach = owReachOf(H, tk);
  return { ...(tk >= TAKE_GRAB ? { holds: { R: 'x90' } } : tk >= TAKE_LAND - 0.25 ? { holds: { R: 'x90Open' } } : {}), ...reach };
}
// THE REACH FOR IT: your right hand goes out, open, to where the X-90 floats over the cradle (H.reachAt, in the room),
// gets there before it lands, and comes back in with it as the clip brings it to your eyes. Given in the body's own
// frame (`local`), so your drawn body and the room's copy reach for the same spot.
const REACH_OUT = [0.1, 0.75], REACH_BACK = [TAKE_LAND + 0.15, TAKE_GRAB + 0.5];
function owReachOf(H, tk) {
  const P = H.place, w = H.reachAt;
  if (!P || !w) return {};
  const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const k = sm((tk - REACH_OUT[0]) / (REACH_OUT[1] - REACH_OUT[0])) * (1 - sm((tk - REACH_BACK[0]) / (REACH_BACK[1] - REACH_BACK[0])));
  if (!(k > 0.001)) return {};
  const d = [w[0] - P.O[0], w[1] - P.O[1], w[2] - P.O[2]], dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  return { reach: { side: 'R', local: [dot(P.AX), dot(P.AY), dot(P.AZ)], k, shape: 'cup' } };
}
function owHeldPodium(s, r, now, b, rh, H, T, { eye, X, Z, hand, sm, palm }) {
  const geo = H.geo || (H.geo = signGeom(r, H.sign)), glows = [], base = hexLin(H.glow || '#7fd8ff');
  const lit = (k) => base.map((x) => x * k);
  // a frame for it with its long axis along fx, level across, rolled by `roll` about that axis
  const frameAt = (o, fx, roll = 0) => {
    const Xf = unitv(fx), Zf = unitv([-Xf[2], 0, Xf[0]]), Yf = [Zf[1] * Xf[2] - Zf[2] * Xf[1], Zf[2] * Xf[0] - Zf[0] * Xf[2], Zf[0] * Xf[1] - Zf[1] * Xf[0]];
    const c = Math.cos(roll), sn = Math.sin(roll);
    return { o, X: Xf, Y: Yf.map((y, i) => y * c + Zf[i] * sn), Z: Zf.map((z, i) => z * c - Yf[i] * sn) };
  };
  const yawed = (a) => { const c = Math.cos(a), sn = Math.sin(a); return [X[0] * c + Z[0] * sn, 0, X[2] * c + Z[2] * sn]; };
  // the lens holds on the X-90 while it's the subject (gl/glass-dof.js): its depth along your view, not the middle of
  // the picture, which in the take and the keep is the room behind it, so it went soft
  // weighted by how squarely you look at it (its bearing off your heading), so looking away clears the lens
  const focusOn = (o) => {
    const dx = o[0] - eye[0], dz = o[2] - eye[2], d = dx * X[0] + dz * X[2], h = o[1] - eye[1];
    const look = sm(((d / (Math.hypot(dx, dz) || 1)) - 0.88) / 0.1);
    setGlassFocus(Math.max(0.36, Math.hypot(d, h)), look);
    return look;
  };
  if (H.phase === 'offer') {
    const arm = T >= 0 ? rh.heldPodiumArm(b, geo.arm, T, H) : null;
    if (arm) {
      const up = sm((T - 1.9) / 0.7), cr = arm.float, rest = [cr[0], cr[1] - 0.12, cr[2]];
      const o = rest.map((v, i) => v + (cr[i] - v) * up + (i === 1 ? 0.01 * Math.sin(T * 2.3) : 0));
      H.lastFloat = o;
      const look = up > 0 ? (rh.heldGadget(b, frameAt(o, yawed(T * 0.9)), H), focusOn(o)) : 0;
      // the pull when you aren't looking at it yet: a slow brighter pulse off the arm's light and a glow on the X-90
      // itself, both settling once you turn to it
      const call = (1 - look) * up * (0.5 + 0.5 * Math.sin(T * 3.2));
      glows.push({ p: arm.light, c: lit(1.4 * (0.3 + 0.7 * arm.claw) + 1.2 * call), r: 1.4 + 0.8 * call });
      if (up > 0) glows.push({ p: o, c: lit(0.5 + 0.9 * call), r: 0.6 + 0.5 * call });
    }
    if (T > 2.6 && !H.hint) H.hint = H.takeHint;
    if (H.hint) owHeldHintShow(s, H);
  } else if (H.phase === 'take') {
    const Tk = (now - H.tk) / 1000;
    // where the open hand goes (owReachOf): its fingertips a little past the X-90 and under it, so the palm meets it
    if (H.lastFloat && !H.reachAt) H.reachAt = [H.lastFloat[0] + X[0] * 0.05, H.lastFloat[1] - 0.035, H.lastFloat[2] + X[2] * 0.05];
    rh.heldPodiumArm(b, geo.arm, Math.max(0, rh.ARM_UNFOLD - Math.max(0, Tk - 0.7) * 1.4), H);
    const look = [eye[0] + X[0] * 0.44 + Z[0] * 0.03, eye[1] - 0.27, eye[2] + X[2] * 0.44 + Z[2] * 0.03], low = gripOf(hand, X);
    const out = sm((Tk - EXAMINE[1]) / (EXAMINE[2] - EXAMINE[1])), from = H.lastFloat || look;
    let o, inn;
    if (palm?.Fo) {
      // your open hand goes out under it and it comes down into the palm, stopping turning as it lands; at TAKE_GRAB
      // the fingers close round it (owTakeHolds) and from then on it's held fast in the grip wherever the arm goes
      // It settles onto the open palm by TAKE_LAND, the thumb pressing on its top (x90Open), lies there a beat, then
      // rolls from lying down the hand into the pointed grip (x90) as the fingers close at TAKE_GRAB. The roll is a
      // blend of the two grip frames, so it never pops from one to the other (David, 2026-12-08).
      const roll = palm.F ? sm((Tk - TAKE_GRAB + 0.25) / 0.5) : 0, Fo = palm.Fo, Fg = palm.F || Fo;
      const lerp3 = (a, c) => a.map((v, i) => v + (c[i] - v) * roll);
      const Xr = unitv(lerp3(Fo.X, Fg.X)), Yr = unitv(lerp3(Fo.Y, Fg.Y));
      const P = { o: lerp3(Fo.o, Fg.o), X: Xr, Y: Yr };
      // it waits over the cradle while the hand comes out to it (owReachOf), drifting a little toward the fingers, and
      // drops the last few centimetres into the palm once the palm is under it
      const g = sm((Tk - TAKE_LAND + 0.45) / 0.45), wait = from.map((v, i) => v + (P.o[i] - v) * 0.3 * sm(Tk / TAKE_LAND));
      const Fs = frameAt(wait, yawed(Tk * 0.9 * (1 - g)));
      const mix = (a, c) => unitv(a.map((v, i) => v + (c[i] - v) * g));
      const Xm = mix(Fs.X, P.X), Ym = mix(Fs.Y, P.Y);
      // (it comes down onto the palm from over it, along the grip's own up, never straight in through the fingers)
      const over = 0.09 * (1 - g) * Math.min(1, g * 4);
      const F = { o: wait.map((v, i) => v + (P.o[i] - v) * g + P.Y[i] * over), X: Xm, Y: Ym, Z: unitv([Xm[1] * Ym[2] - Xm[2] * Ym[1], Xm[2] * Ym[0] - Xm[0] * Ym[2], Xm[0] * Ym[1] - Xm[1] * Ym[0]]) };
      // (once it's in your palm it stays there: a frame with no hand found must not start it from the stand again)
      if (g >= 1) { H.taken = true; H.takeF = F; }
      rh.heldGadget(b, F, H); if (Tk < EXAMINE[1]) focusOn(F.o); else setGlassFocus(0);
      glows.push({ p: F.o, c: lit(0.9), r: 0.8 });
      if (Tk > HELD_UNTIL) owKeepFromTake(H);
      r.heldGlows = glows.slice(0, 3);
      return;
    } else if (H.taken && H.takeF) {
      // in your hand already and the hand lost for a frame: held where it was last seen, never sent back to the stand
      rh.heldGadget(b, H.takeF, H);
      if (Tk > HELD_UNTIL) owKeepFromTake(H);
      r.heldGlows = glows.slice(0, 3);
      return;
    } else if (palm) {
      // your own hand goes out and takes it: it waits over the cradle, drifting a little toward your fingers, then is
      // in your palm and goes where the arm takes it (actor3d reachTakePose)
      const g = sm((Tk - TAKE_GRAB + 0.2) / 0.25), wait = from.map((v, i) => v + (palm.o[i] - v) * 0.15 * sm(Tk / TAKE_GRAB));
      o = wait.map((v, i) => v + (palm.o[i] - v) * g);
      inn = sm((Tk - TAKE_GRAB) / (EXAMINE[0] + 0.6));
    } else {
      inn = sm(Tk / EXAMINE[0]);
      o = [0, 1, 2].map((i) => { const a = from[i] + (look[i] - from[i]) * inn; return a + (low[i] - a) * out; });
    }
    // turned over in front of your eyes: round, and rolled to show its belly and the emitter, its petals parting once
    const live = 1 - out, th = Math.sin(Tk * 0.85) * 1.1 * live + (1 - inn) * Tk * 3, roll = Math.sin(Tk * 1.25) * 0.75 * live * inn;
    rh.heldGadget(b, frameAt(o, yawed(th), roll), { ...H, open: 0.5 * live * sm((Tk - 2.2) / 0.6) * (1 - sm((Tk - 3.6) / 0.6)) });
    if (Tk < EXAMINE[1]) focusOn(o); else setGlassFocus(0);
    glows.push({ p: o, c: lit(0.9), r: 0.8 });
    if (Tk > HELD_UNTIL) owKeepFromTake(H);
  } else if (H.phase === 'keep') {
    // (kept, the hint is the X-90's meter: owX90Keep)
    if (s.owHeldHint) { s.owHeldHint.remove(); s.owHeldHint = null; }
    owX90Keep(s, r, now, b, rh, H, geo, { eye, X, Z, hand, palm }, glows, frameAt, lit);
  } else if (H.phase === 'carve' && H.mode) {
    // fired by hand: the rest of the carve from where it got to (`cut`, held on the disc) or from the shield's throw
    const Tc = (now - H.tc) / 1000, CV = rh.CARVE;
    H.carveOff ??= CV.off + 0.6;
    const o = (palm?.F ? palm.F.o : palm ? palm.o : [eye[0] + X[0] * 0.42 + Z[0] * 0.15, eye[1] - 0.19, eye[2] + X[2] * 0.42 + Z[2] * 0.15]);
    const at = H.aimTo || geo.globe, ad = unitv([at[0] - o[0], at[1] - o[1], at[2] - o[2]]), F = palm?.F || frameAt(o, ad.map((x) => -x));
    const fade = sm((Tc - CV.off - 0.2) / 1.6), charge = 1 - sm((Tc - CV.off) / 0.6);
    rh.heldGadget(b, F, { ...H, open: 1, charge, fade });
    glows.push(...rh.heldCarve(b, { ...geo, nose: rh.x90Nose(F), glow: H.glow, from: H.mode === 'shield' ? H.shieldHit : null }, Tc));
    if (H.mode === 'shield') {
      const A = H.shieldA, k = sm((Tc - CV.cut[0]) / 0.12) * (1 - sm((Tc - CV.off) / 0.9));
      if (A) glows.push(...rh.heldShield(b, A.c, A.R, H.shieldHit, k, H.glow, A.SY));
    }
    if (Tc > CV.gone + 0.2) { owHeldDrop(s); r.heldGlows = null; return; }
  } else if (H.phase === 'carve') {
    const Tc = (now - H.tc) / 1000, CV = rh.CARVE;
    // raised at the sign, nose toward the globe (the nose is its -x), a tremor in it while the beam runs
    const aim = [eye[0] + X[0] * 0.5 + Z[0] * 0.1, eye[1] - 0.22, eye[2] + X[2] * 0.5 + Z[2] * 0.1], k = sm(Tc / 0.5);
    const shake = Tc > CV.fire && Tc < CV.off ? 0.0012 : 0;
    const g = gripOf(hand, X), o = palm ? (palm.F?.o || palm.o).map((v, i) => v + shake * Math.sin(now * (0.07 + i * 0.013))) : [0, 1, 2].map((i) => g[i] + (aim[i] - g[i]) * k + shake * Math.sin(now * (0.07 + i * 0.013)));
    H.carveOff ??= CV.off + 0.6;
    const toG = unitv([geo.globe[0] - o[0], geo.globe[1] - o[1], geo.globe[2] - o[2]]), fx = unitv(X.map((x, i) => x + (-toG[i] - x) * k));
    const F = frameAt(o, fx), fade = sm((Tc - CV.off - 0.2) / 1.6);
    const open = sm((Tc - 0.3) / 0.4), charge = sm((Tc - 0.4) / 0.6) * (1 - sm((Tc - CV.off) / 0.6));
    rh.heldGadget(b, F, { ...H, open, charge, fade });
    if (Tc < 0.9) focusOn(o); else setGlassFocus(0);   // (then the doorway's cut, at the middle of the picture)
    // the sign's panels fold into the globe
    const qs = holoMod?.holoPanelQuads(H.sign.id) || [], fk = sm((Tc - 0.15) / 0.75);
    for (const q of qs) rh.heldPanelGhost(b, q, geo.globe, fk, H.glow);
    if (charge > 0) glows.push({ p: o, c: lit(2 * charge), r: 0.9 });
    glows.push(...rh.heldCarve(b, { ...geo, nose: rh.x90Nose(F), glow: H.glow }, Tc));
    if (qs.length && fk < 1) glows.push({ p: geo.globe, c: lit(1.5 * (1 - fk)), r: 2 });
    // you, the globe and the doorway stand in one line, so as it charges you step aside (the way you're nearer the
    // middle of the room) for a clear line on the wall, and your eyes go to it, the globe still in view
    const v = s.freeCam.view();
    if (v && Tc < 1.3) {
      if (H.sideSign == null) {
        const F = v.yaw * Math.PI / 180, R = [Math.cos(F), Math.sin(F)], k = m2tf(1.3);
        const a = roomUV(s, r, v.x + R[0] * k, v.y + R[1] * k), c = roomUV(s, r, v.x - R[0] * k, v.y - R[1] * k);
        H.right = R; H.sideSign = !a ? -1 : !c ? 1 : Math.abs(a[0]) <= Math.abs(c[0]) ? 1 : -1;
      }
      const want = 1.3 * H.sideSign * sm((Tc - 0.15) / 0.85), d = want - (H.stepped || 0);
      if (Math.abs(d) > 1e-4) { H.stepped = want; s.freeCam.rebase(H.right[0] * m2tf(d), H.right[1] * m2tf(d)); }
    }
    if (v && Tc < 2.4) {
      // (on the doorway itself: the lens focuses on the middle of the picture, gl/glass-dof.js, so the cut is sharp)
      const mid = [geo.wall[0], geo.wall[1] + 1.1, geo.wall[2]];
      const a = roomAimAt(s, r, mid);
      if (a) { const wrap = (x) => ((x % 360) + 540) % 360 - 180, e = 0.1; s.freeCam.aimAt(v.yaw + wrap(a.yaw - v.yaw) * e, v.pitch + (a.pitch - v.pitch) * e); }
    }
    if (Tc > CV.gone + 0.2) { owHeldDrop(s); r.heldGlows = null; return; }
  }
  r.heldGlows = glows.length ? glows.slice(0, 3) : null;
}
// `inbetween_greeted` (plugins/prologue attendantGreet): the attendant has said his piece, and the arrival's shot lets go
export function freelookGreeted() {
  if (st?.cine) { st.cine.greeted = true; st.cinePoint = { room: st.cine.room, t0: performance.now() }; }
  // (the cinematic intro's page, cine-intro.js, lets go at your next key or click from here)
  window.dispatchEvent(new Event('cine:greeted'));
  return true;
}
// where the room's close-up figure's face is from your eyes, as owTalkTick aims at a person: { yaw degrees, pitch radians }
// (a close-up figure isn't one of the crowd's records, so this is worked out in the room's own frame: your eye and
// their face, the way between them carried into the world by the room's matrix)
function cineAimAt(s, v = s.freeCam.view()) {
  const I = s.inside, r = I?.room;
  if (!v || !r?.L || !r.M) return null;
  const b = closeupBodies(r.L, I.people, I.you)[0], eye = owEyeInRoom(s, r);
  if (!b?.at || !eye) return null;
  const face = r.L.world(b.at[0], b.at[1], +(b.figure?.height || 1.75) * 0.8), M = r.M;   // (his upper chest, under the eyes: the arms reaching out at you stay in the shot)
  const d = [face[0] - eye[0], face[1] - eye[1], face[2] - eye[2]];
  const w = [M[0] * d[0] + M[4] * d[1] + M[8] * d[2], M[1] * d[0] + M[5] * d[1] + M[9] * d[2], M[2] * d[0] + M[6] * d[1] + M[10] * d[2]];
  return { yaw: Math.atan2(w[0], -w[1]) * 180 / Math.PI, pitch: Math.atan2(w[2], Math.hypot(w[0], w[1])) };
}
// THE SET HAS YOUR EYES (the Broadcast, tv-words.js tvFocus): while it gives its orders the camera eases round to the
// middle of its screen and holds there; the mouse can pull away, and it comes back.
function owTvLookTick(s, now) {
  const I = s.inside, r = I?.room, v = s.freeCam.view();
  if (!v || !r?.L || !r.M || s.cine || I.talkCur || I.talkCam) return;
  // your eye where it really is: sat down it's lower than owEyeInRoom's standing 1.62 m, which aimed the shot at the stem
  const uv = roomUV(s, r, v.x, v.y), eyeM = I.sat?.body ? (v.z - I.sat.body.z) * TILE_M : OW_EYE_M;
  const set = (r.L.placed || []).find((p) => p.arche === 'screen'), eye = uv ? r.L.world(uv[0], uv[1], eyeM) : null;
  if (!set || !eye) return;
  const pt = r.L.world(set.u, set.v, (set.stand || 0.5) + 0.2), M = r.M;   // the middle of the screen
  const d = [pt[0] - eye[0], pt[1] - eye[1], pt[2] - eye[2]];
  const w = [M[0] * d[0] + M[4] * d[1] + M[8] * d[2], M[1] * d[0] + M[5] * d[1] + M[9] * d[2], M[2] * d[0] + M[6] * d[1] + M[10] * d[2]];
  const yaw = Math.atan2(w[0], -w[1]) * 180 / Math.PI, pitch = Math.atan2(w[2], Math.hypot(w[0], w[1]));
  const dt = s.tvLookT ? Math.min(0.1, (now - s.tvLookT) / 1000) : 0.016;
  s.tvLookT = now;
  const k = 1 - Math.exp(-dt * 2.5), wrap = (a) => ((a % 360) + 540) % 360 - 180;
  s.freeCam.aimAt(v.yaw + wrap(yaw - v.yaw) * k, v.pitch + (pitch - v.pitch) * k);
}
// THE ATTENDANT SPEAKS, YOU LOOK: each line he says turns your eyes to him over about a second, then lets go so the
// mouse is yours again. Not while a shot, a conversation or another station holds the camera.
const ATT_LOOK_MS = 1400;
let attLookAt = 0;
if (typeof window !== 'undefined') window.addEventListener('npc:voice', (e) => {
  if (e.detail?.name === 'chrome attendant') attLookAt = performance.now() + (e.detail.delay || 0) * 1000;
});
function owAttLookTick(s, now) {
  if (!attLookAt || now < attLookAt) return;
  if (now > attLookAt + ATT_LOOK_MS) { attLookAt = 0; s.attLookT = 0; return; }
  // walking or turning on the keys, the camera stays yours: this line doesn't take it (David, 2026-12-03)
  if (s.freeCam.heldKeys?.().length) { attLookAt = 0; s.attLookT = 0; return; }
  const I = s.inside;
  if (!I || s.cine || s.owPipe || I.talkCur || I.talkCam || I.vatCam || I.joinCam || I.cookCam || I.morphCam || I.arrangeCam || I.chemCam || I.pokerCam || I.cupCam || I.termCam) return;
  const v = s.freeCam.view(), at = v && cineAimAt(s, v);
  if (!at) return;
  const dt = s.attLookT ? Math.min(0.1, (now - s.attLookT) / 1000) : 0.016;
  s.attLookT = now;
  const k = 1 - Math.exp(-dt * 4), wrap = (a) => ((a % 360) + 540) % 360 - 180;
  s.freeCam.aimAt(v.yaw + wrap(at.yaw - v.yaw) * k, v.pitch + (at.pitch - v.pitch) * k);
}
// WHAT HIS EYES DO AS HE MAKES A REMARK (plugins/prologue REMARKS and LINGER_LINES, the server's `attendant_fx`): the
// kind arrives just ahead of his line and plays from the moment it's voiced (npc:voice), or 1.5 s on with sound off.
// gl/room-people.js stalkBones plays it: `look` every eye pushed out at you (quip), `pop` each springing out in turn
// (joy), `droop` sagging, `roll` rolled round and up, `snub` looking anywhere but at you.
const ATT_FX_S = { look: 3, pop: 2.6, droop: 4, roll: 2.4, snub: 5 };
let attFx = null;
export function freelookAttFx(msg) {
  if (!ATT_FX_S[msg?.kind]) return;
  attFx = { kind: msg.kind, t0: performance.now() + 1500, heard: false };
}
if (typeof window !== 'undefined') window.addEventListener('npc:voice', (e) => {
  if (attFx && !attFx.heard && e.detail?.name === 'chrome attendant') { attFx.heard = true; attFx.t0 = performance.now() + (e.detail.delay || 0) * 1000; }
});
// { quip, joy, droop, roll, snub } for this frame, or nothing
function attFxNow(now) {
  if (!attFx) return {};
  const e = (now - attFx.t0) / 1000, len = ATT_FX_S[attFx.kind];
  if (e < 0) return {};
  if (e > len + 1.2) { attFx = null; return {}; }
  const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const env = sm(e / 0.4) * (1 - sm((e - len) / 1.0));
  switch (attFx.kind) {
    case 'look': return { quip: env };
    case 'pop': return { joy: e };
    case 'droop': return { droop: env };
    case 'roll': return { roll: env, rollT: e };
    case 'snub': return { snub: env };
  }
  return {};
}
// STOOD IN ONE PART OF THE ROOM A WHILE, he turns his whole self to face you and, once he has, says something about
// it (plugins/prologue `attendantlinger`): the part is the nearest piece's form within LINGER.near, or how far you are
// from him. Move on and he turns back to where he was standing. Returns his yaw for this frame, or null for his own.
const LINGER = { hold: 9000, say: 1400, moved: 0.9, near: 1.6 };
function owAttLinger(s, r, b, eyeR, now) {
  const L = r.L;
  if (!eyeR || !L?.local || !b?.at) return null;
  let A = s.attLinger;
  if (!A || A.room !== r.key) A = s.attLinger = { room: r.key, anchor: null, since: now, turnedAt: 0, asked: false, yaw: b.yaw || 0, t: now };
  const me = L.local(eyeR), dt = Math.min(0.1, (now - A.t) / 1000); A.t = now;
  if (!A.anchor || Math.hypot(me[0] - A.anchor[0], me[1] - A.anchor[1]) > LINGER.moved) { A.anchor = [me[0], me[1]]; A.since = now; A.turnedAt = 0; A.asked = false; }
  const busy = s.cine || s.cineTalk || s.cinePoint && (now - s.cinePoint.t0) / 1000 < POINT_S || s.owHeld?.surge || s.inside?.talkCur;
  const du = me[0] - b.at[0], dv = me[1] - b.at[1], dist = Math.hypot(du, dv);
  const turn = !busy && now - A.since > LINGER.hold && dist > 0.6;
  const want = turn ? roomYaw(L, du, dv) : (b.yaw || 0), wrap = (a) => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  A.yaw += wrap(want - A.yaw) * (1 - Math.exp(-dt * 2.2));
  if (turn && !A.turnedAt) A.turnedAt = now;
  if (turn && !A.asked && now - A.turnedAt > LINGER.say) {
    A.asked = true;
    let part = dist > 4 ? 'far' : dist < 1.5 ? 'close' : 'spot', best = LINGER.near;
    for (const p of L.placed || []) { const d = Math.hypot(me[0] - p.u, me[1] - p.v); if (d < best && p.form) { best = d; part = p.form; } }
    import('../net.js').then((n) => n.sendCmdSilent(`attendantlinger ${part}`)).catch(() => {});
  }
  return Math.abs(wrap(A.yaw - (b.yaw || 0))) < 1e-3 ? null : A.yaw;
}
// the attendant's voice heard (npc-bubbles.js npc:voice): the window his talking clip runs in, line after line
let owTalkHeard = false;
function owTalkListen() {
  if (owTalkHeard) return;
  owTalkHeard = true;
  window.addEventListener('npc:voice', (e) => {
    const d = e.detail, T = st?.cineTalk;
    if (!T || !d || d.name !== 'chrome attendant') return;
    const now = performance.now(), start = now + (d.delay || 0) * 1000, end = start + (d.duration || Math.max(2.5, String(d.text || '').length * 0.07)) * 1000;
    if (T.t0 == null) T.t0 = start;
    T.until = Math.max(T.until, end);
  });
}
// the arrival's attendant's clip: the dominant stance while he comes into being and examines you, then talking, his
// hands going, while he speaks (until the server says he's done, or twenty seconds)
function arrivalClip(s, r, now) {
  const W = s.cineWake;
  if (!W || W.room !== r.key || W.t0 < 0) return {};
  const T = s.cineTalk;
  if (T && T.room === r.key) {
    // talking while his voice is: from the moment it starts (npc:voice), not the moment he was asked, so his hands
    // never run ahead of it. With no voice at all (sound off), from 1.5 s after asking, for as long as the lines take.
    if (T.t0 == null && now - T.asked > 1500) { T.t0 = T.asked + 300; T.until = T.asked + 16000; }
    if (T.t0 != null && now >= T.t0 && now < T.until + 250) return { clip: 'talkPlanted' };
    if (T.t0 != null && now >= T.until + 250) s.cineTalk = null;
    if (T.t0 == null && now - T.asked > 30000) s.cineTalk = null;
  }
  return s.cine && s.cine.room === r.key ? { clip: 'dominant' } : {};
}
// AND THEN HE SHOWS YOU THE COMPUTER: as his piece ends and the podium rises (owPodiumTick), he turns to it and points
// it out, held till it's up and a breath after; then he's back to watching you. { clip, watch } or nothing.
const POINT_S = 6.5;
function arrivalPoint(s, r, now) {
  const P = s.cinePoint, spec = r.L?.spec?.podium;
  if (!P || P.room !== r.key || !spec?.at || (now - P.t0) / 1000 > POINT_S) return {};
  // (the head and half the eyes go to it; the rest stay on you: watchAlt, gl/room-people.js stalkBones)
  const you = owEyeInRoom(s, r);
  // played once from the moment he starts (phase 0..1 over POINT_S), never mid-loop
  // (his head and eyes stay on you: only the arm sweeps out to it and back, David 2026-11-30)
  return { clip: 'presentWide', phase: Math.min(1, (now - P.t0) / 1000 / POINT_S), ...(you ? { watch: you, watchHold: true } : {}) };
}
// THE ATTENDANT WATCHING YOU TOUCH THE LATTICE (the holosign's surge, lattice-surge.js): at the hit his eyes pop out at
// you and he rocks back off it, then he claps, twice or so, and as the sign turns to send you on (plugins/prologue
// SIGN_TURNS_MS) his arm sweeps out the way you're going. His head stays on you throughout. { joy, lean, clip, phase }
// or nothing.
const SIGN_TURNS_S = 4.4;
// THE CARVE (s.carveWatch, from F on the kept X-90): as it fires his eyes pop and he rocks back off it, he leans in to
// watch the beam cut, the eyes pop again as the doorway fills (4.3 s, plugins/prologue useHolocaster), then he claps
// and sweeps his arm at the new door.
const CARVE_FILL_S = 4.3;
function carveReact(s, r, now) {
  const C = s.carveWatch;
  if (!C || C.room !== r.key) return null;
  const c = (now - C.t0) / 1000, sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  if (c > CARVE_FILL_S + 2.6 + POINT_S) { s.carveWatch = null; return null; }
  if (c < 0.5) return {};
  if (c < CARVE_FILL_S) {
    const e = c - 0.5, back = -0.24 * sm(e / 0.25) * (1 - sm((e - 1.0) / 0.7)), lean = back + 0.18 * sm((e - 1.6) / 0.9);
    return { joy: e, lean };
  }
  const f = c - CARVE_FILL_S;
  if (f < 0.9) return { joy: f, lean: -0.2 * sm(f / 0.2) };
  if (f < 2.6) return { joy: f, clip: 'clap' };
  return { clip: 'presentWide', phase: Math.min(1, (f - 2.6) / POINT_S) };
}
function latticeReact(s, r, now) {
  const cv = carveReact(s, r, now);
  if (cv) return cv;
  const H = s.owHeld;
  if (!H?.surge || H.room !== r.key) return {};
  const t = (now - H.t0) / 1000, e = t - SURGE.hit;
  if (e < 0) return {};
  const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const back = -0.22 * sm(e / 0.25) * (1 - sm((e - 0.9) / 0.8));
  if (t < SURGE.hit + 1.2) return { joy: e, lean: back };
  if (t < SIGN_TURNS_S) return { joy: e, lean: back, clip: 'clap' };
  if (t < SIGN_TURNS_S + POINT_S) return { clip: 'presentWide', phase: Math.min(1, (t - SIGN_TURNS_S) / POINT_S) };
  return {};
}
// "SEVERAL... in fact.": as he says it every eye pushes out at you, held a moment and back (gl/room-people.js stalkBones
// body.quip), 0..1
function arrivalQuip(now) {
  const l = lineHeard('several... in fact', now - 6000);
  if (!l) return 0;
  const e = (now - l.t) / 1000, sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  // in over half a second as "SEVERAL" starts, held through the beat and "in fact" (the line is about 2 s), then back
  return sm(e / 0.5) * (1 - sm((e - 2.5) / 0.9));
}
// "Ahhh PERFECT!": seconds since he said it (gl/room-people.js stalkBones body.joy, which plays the eyes'
// little pop of delight off it: each eye springing out in turn with a bounce, the irises wide, a double blink), or -1
function arrivalJoy(now) {
  const l = lineHeard('ahhh perfect!', now - 4000);
  return l ? (now - l.t) / 1000 : -1;
}
// how far the arrival's attendant leans in over you, radians on top of his own hunch (gl/room-people.js `body.lean`): in
// as his eyes come on and telescope out at your face, held while they look you over, and back over two and a half
// seconds once he starts talking, so he's speaking from a comfortable distance. Nothing out of the arrival.
const LEAN_IN = 0.5;
function arrivalLean(s, r, now) {
  const W = s.cineWake, P = s.cinePull?.room === r.key ? s.cinePull : null;
  if (!W || W.room !== r.key || W.t0 < 0) return 0;
  if (!P && !(s.cine && s.cine.room === r.key)) return 0;
  const w = cineWakeOf(s, r, now), x = Math.max(0, Math.min(1, (w - 0.17) / 0.13)), k = x * x * (3 - 2 * x);
  const y = P ? Math.max(0, Math.min(1, (now - P.t0) / 2500)) : 0, back = y * y * (3 - 2 * y);
  return LEAN_IN * k * (1 - back);
}
// how far the room's close-up figure has come to life (gl/room-people.js stalkBones): 1 unless the arrival's waking it
// somebody following you room to room (roomstage `escort`, the In Between's attendant) printed into being as you
// come in, once a room. His clock starts on the first frame he can be drawn (owReprintGo), so a figure still building
// isn't printed unseen, and the sparkle of a build (client/shared/spark-sfx.js) goes with it.
function owEscortIn(s, zone, people) {
  if (!people?.some((p) => p.escort) || s.owReprint?.zone === zone) return;
  s.owReprint = { zone, t0: null };
}
function owReprintGo(s, now) {
  const R = s.owReprint;
  if (!R || R.t0 != null || R.zone !== s.inside?.zone) return;
  R.t0 = now;
  voidPrint(s, s.inside?.room, { dur: REPRINT.print, t0: now });
  // and tell the server he's here, so his lines start now and not before (plugins/prologue `escortin`)
  import('../net.js').then((n) => n.sendCmdSilent('escortin')).catch(() => {});
  import('../../../shared/spark-sfx.js').then((m) => globalThis.AudioEngine?.playSfx?.(m.ghostPrint({ dur: REPRINT.print, seed: 1718 }), 1)).catch(() => {});
}
// somebody printed into being in a void room: hung on the room for gl/room-void.js's column of sparks and the light it
// throws into the air (interiors.js voidPrep carries it into the void's frame). `at` is a plan spot, or none for the
// room's close-up figure (the attendant); `you` for your own spot.
function voidPrint(s, r, { at = null, you = false, dur, h = 1.85, t0 = performance.now() } = {}) {
  if (!r?.L || !r.voidNow) return;
  if (!at) {
    const bs = closeupBodies(r.L, s.inside?.people || [], s.inside?.you) || [];
    const b = you ? bs.find((x) => x.id === s.inside?.you) : bs.find((x) => x.id !== s.inside?.you);
    at = b?.at;
    if (b?.figure?.height) h = +b.figure.height;
  }
  if (!at) return;
  const list = (r.voidPrints || []).filter((p) => performance.now() - p.t0 < (p.dur + 4) * 1000);
  list.push({ at: r.L.world(at[0], at[1], 0), h, dur, t0 });
  r.voidPrints = list;
}
// an escort printed in as you come into his room: toes to head over REPRINT.print seconds, then his eyes come on, then
// he's himself (wake 1, the arms springing out to where they rest)
const REPRINT = Object.freeze({ print: 2.4, eyes: 1.1 });
function cineWakeOf(s, r, now) {
  const R = s.owReprint;
  // an escort in a room whose print hasn't been set up yet (you've stepped in ahead of the room's own message) isn't
  // there yet: drawn whole for those frames, he flashed into view before he was printed (David, 2026-11-30)
  if ((!R || R.zone !== s.inside?.zone) && (!s.cineWake || s.cineWake.room !== r.key) && s.inside?.people?.some((p) => p.escort)) return 0;
  if (R && R.zone === s.inside?.zone && (!s.cineWake || s.cineWake.room !== r.key)) {
    if (R.t0 == null) return 0;
    const e = (now - R.t0) / 1000;
    return e < REPRINT.print ? 0.15 * Math.max(0, e) / REPRINT.print : e < REPRINT.print + REPRINT.eyes ? 0.15 + 0.07 * (e - REPRINT.print) / REPRINT.eyes : 1;
  }
  const W = s.cineWake;
  // the arrival's room before its shot has begun (the void still loading): he isn't printed yet, so not seen or heard
  if ((!W || W.room !== r.key) && r?.L?.spec?.cine === 'arrival' && !cineSeen.has(r.key)) return 0;
  if (!W || W.room !== r.key) return 1;
  // the print over its own slow seconds (0 to 0.15), then the eyes and the examination (0.15 to 1)
  const e = (now - W.t0) / 1000 - ARRIVAL_WAKE.at;
  if (e <= 0) return 0;
  if (e < ARRIVAL_WAKE.print) return 0.15 * e / ARRIVAL_WAKE.print;
  return Math.min(1, 0.15 + 0.85 * (e - ARRIVAL_WAKE.print) / ARRIVAL_WAKE.over);
}
// the shot's camera stood back from you: behind where it's aimed by `back` metres and `up` above your eyes, looking
// along its own aim, so it's looking at you
function cineViewNow(s) {
  const v = s.freeCam.view(), P = s.cineNow;
  if (!v || !P) return null;
  const Y = v.yaw * Math.PI / 180, b = m2tf(P.back);
  return { ...v, x: v.x - Math.sin(Y) * b, y: v.y + Math.cos(Y) * b, z: v.z + m2tf(P.up), fov: (v.fov || 1) * (P.lens || 1) };
}
// A FLAT'S CONTROL PANEL ON ITS GLASS (phase B): room-envctl.js's own page, photographed and drawn in the room as
// a decal (`holoEnv`, owDecals), with the page unseen over it for its buttons, its corners put on the picture by the
// matrix GLASS drew the room with (gl/world.js glInteriorProject). It's made while you're in a room with a panel and let go when you leave; the card's `panel` still
// opens the same OS as a window. Its host is the canvas's own box, so a share of the picture is a share of it.
// A DEPOT'S VEHICLE ON ITS STAND (phase F): room-hoist.js's own, as on the Stage: its panel (call one out, send it back,
// climb in, buy, every button a typed verb) over the view, and the vehicle on the floor where it stands, written into a
// batch hung on the room (`extra`, gl/interiors.js drawExtra), made again while it moves and once after. Fed by
// room_view's and room_vehicles' `vehicles`; made while you're in a room with some, or in sight of one (`stand_by`), and
// let go when you leave.
// ⚠ IT STANDS IN ITS OWN ROOM, WHICHEVER ONE YOU'RE IN. A step through a doorway changes `I.room` before the server
// answers, and the last room's aircraft was laid into the next one meanwhile: its box filled the Solenne's lift car, the
// car had no floor left to stand on, and the page sent `out` a frame after `in` (2026-12-28).
function owStandNow(s) {
  const I = s.inside, at = (zone) => (I.room?.zone === zone ? I.room : (s.interiors || []).find((q) => q.zone === zone && q.gx === I.gx && q.gy === I.gy)) || null;
  if (!I?.room) return null;
  if (I.vehicles) { const room = at(I.vehiclesAt); return room && { room, vehicles: I.vehicles }; }
  const room = I.standBy && at(I.standBy.zone);
  return room && sameStorey(room, I.room) ? { room, vehicles: I.standBy.vehicles } : null;
}
let hoistMod = null, hoistW = null;
function owHoistTick(s, now) {
  const I = s.inside, stand = owStandNow(s), r = stand?.room;
  if (!r) { if (I) I.kioskDecals = null; if (s.owHoist) { s.owHoist.ui.dispose(); if (s.owHoist.room) { s.owHoist.room.extra = s.owHoist.room.hoistGlass = null; s.owHoist.room.craftLive = null; } s.owHoist = null; } return; }
  if (!hoistMod) { hoistMod = Promise.all([import('./room-hoist.js'), import('./gl/world.js')]).then(([m, w]) => { hoistMod = m; hoistW = w; }).catch(() => { hoistMod = null; }); return; }
  if (hoistMod instanceof Promise) return;
  if (!s.owHoist) s.owHoist = { ui: hoistMod.createRoomHoist({ host: s.root, send: (cmd) => s.foot.onMove(cmd), walker: () => { const v = s.freeCam.view(), rr = s.owHoist?.room; return v && rr && rr.zone === s.inside?.zone ? roomUV(s, rr, v.x, v.y) : null; },
    // the hangar's display puts its buttons over its glass from these (room-hangar-kiosk.js), as a door's hologram does
    project: (p, w, h) => { const rr = s.owHoist?.room; if (!rr || !hoistW) return null; const q = roomPt(rr.M, p), at = hoistW.glInteriorProject(s.id, q[0] + rr.gx - s.gx, q[1] + rr.gy - s.gy, q[2]); return at && at.f > 0 ? { x: at.x * w, y: at.y * h } : null; }, onUse: () => owKioskStart(s) }), room: null, fed: null, ver: -1, was: false, n: 0 };
  const H = s.owHoist;
  if (H.room !== r) { if (H.room) { H.room.extra = H.room.hoistGlass = null; H.room.craftLive = null; } H.room = r; H.ui.load(r.L, stand.vehicles); H.fed = stand.vehicles; H.ver = -1; }
  else if (H.fed !== stand.vehicles) { H.ui.load(null, stand.vehicles); H.fed = stand.vehicles; }
  H.ui.frame(now);
  if (s.bayMsg) owBay(s, r, H.ui.kiosk);
  I.kioskDecals = H.ui.kiosk?.decals() || null;   // its picture, on the glass (owDecals)
  r.craftLive = H.ui.kiosk?.craft() || null;   // and the machine turning on it (gl/kiosk-craft.js)
  const moving = H.ui.moving(now);
  if (moving || H.was || H.ver !== H.ui.ver || !r.extra) {
    H.was = moving; H.ver = H.ui.ver;
    const b = createBatch(4096), g = createBatch(64);
    H.ui.into(b, now, g);
    r.extra = { batch: b, ver: ++H.n, lift: true };
    r.hoistGlass = g.n ? { batch: g, ver: H.n, glass: true, lift: true } : null;   // a pad's guard glass
    // stood on a pad as it starts to move, you step back off it while the glass comes up
    const v = moving && I.room === r && !I.glide && !I.sat ? s.freeCam.view() : null, uv = v && roomUV(s, r, v.x, v.y), off = uv && H.ui.stepOff(uv);
    if (off) {
      const P = roomPt(r.M, r.L.world(off[0], off[1], 0));
      I.glide = { dx: r.gx + P[0] - (s.gx + v.x), dy: r.gy + P[1] - (s.gy + v.y), t0: now, dur: 600, done: 0, o: null };
    }
  }
}
// THE PADS NEAR YOU WITH THEIR ROOF MOVING, for whoever paints this view (glass/pad-lifts.js): the ones the server said
// (world-feed.js padLifts), and the one in the room you're in, which its own stand draws (room-hoist.js), so only its hole is
// asked for. Plain numbers in absolute tiles, since the street's worker has no world feed of its own.
function owPadLifts(s) {
  const H = s.owHoist, r = H?.room, w = r?.M && H.ui.onPad ? H.ui.well : null;
  let mine = null;
  if (r?.M && H.ui.onPad) {
    const L = r.L, at = w?.at || [0, 0], O = roomPt(r.M, L.world(at[0], at[1], 0)), E = roomPt(r.M, L.world(at[0] + 1, at[1], 0));
    const k = Math.hypot(E[0] - O[0], E[1] - O[1]);
    mine = { own: true, zone: r.zone, x: r.gx + O[0], y: r.gy + O[1], z: O[2], hole: w ? { r: w.R * k, down: (w.open > 0.001 ? w.depth : 0.03) * k } : null };   // (shut, only the paint on the deck: the leaves have their own)
  }
  const list = (padLifts(Date.now(), s.ctNow) || []).filter((e) => Math.max(Math.abs(e.x - s.gx), Math.abs(e.y - s.gy)) <= 16 && !(mine && (e.zone === mine.zone || Math.hypot(e.x - mine.x, e.y - mine.y) < 0.2)));
  if (mine) list.unshift(mine);
  return list.length ? list : null;
}
// `room_vehicles`: what stands on the depot floor of the room you're walking in GLASS changed. True when it was that room.
export function freelookVehicles(msg) {
  const I = st?.inside;
  if (!I || (msg.zone && msg.zone !== I.zone)) return false;
  if ('stand_by' in msg) { I.standBy = msg.stand_by || null; return true; }   // on the pad this room looks out on
  I.vehicles = msg.vehicles?.machine ? null : msg.vehicles || null; I.vehiclesAt = msg.zone || I.zone;
  if (msg.vehicles?.machine) { I.machineVeh = msg.vehicles; st.owStad?.ui.vehicles(msg.vehicles); }
  return true;
}
// THE FIELD'S HANGAR (`hangar_bay_open`), to somebody walking a room with the field's own screen in it: the screen has it
// (room-hangar-kiosk.js `bay`), and asked for by name it leans you in on the service page. True when the room has such a
// screen, so the old bench is never opened over it (dispatch.js). The bench docked on a cockpit isn't this one.
export function freelookHangarBay(d, coming = false) {
  const s = st, r = s?.inside?.room, spec = r?.L?.spec;
  if (!s || d?.service) return false;
  // (in another room than the one it's about, you've been moved and the view hasn't been told yet; `coming`: it just has)
  const here = !!r && !!(spec?.stand?.kiosk || spec?.kiosk) && (!d?.display?.zone || d.display.zone === s.inside.zone);
  if (!here && !(coming && d?.display?.zone)) return false;
  s.bayMsg = { d, room: here ? r : null, at: performance.now() };   // taken up by the display's own tick, which may not have it standing yet (owHoistTick)
  return true;
}
function owBay(s, r, k) {
  const q = s.bayMsg, { d } = q, drop = () => { s.bayMsg = null; };
  if (performance.now() - q.at > 45000) return drop();   // (a big room on a slow machine is 20 s going up)
  // the room it's about, which can be sent twice as you come in: the second copy takes it over from the first
  if (q.room !== r) { if (d?.display?.zone === s.inside?.zone) { q.room = r; q.told = false; } else if (q.room) return drop(); }
  if (!q.room || !k?.active) return;
  if (!q.told) { q.told = true; if (!k.bay(d, q.again)) return drop(); }
  if (k.used) { drop(); k.service(d.select || null); return; }
  // (typed while the room was still going up, the screen can't be leant in at yet: it's tried again till it can)
  if (owKioskStart(s, null, d.select || true)) { s.owMorph.bay = { d, zone: s.inside.zone, at: performance.now() }; drop(); } else if (s.owMorph || s.inside?.sat) drop();
}
// a line the server said, for the job you've just asked for at the service page
export function freelookSaid(html) { st?.owHoist?.ui.kiosk?.says(html); }
let envMods = null;
function owEnvctlTick(s) {
  const I = s.inside, r = I?.room, has = r && (r.L.placed || []).some((x) => x.dress === 'envctl');
  if (!has) { if (s.owEnv) { s.owEnv.ui.stop(); s.owEnv.host.remove(); s.owEnv = null; } return; }
  if (!envMods) { envMods = Promise.all([import('./room-envctl.js'), import('./gl/world.js')]).then(([e, w]) => { envMods = { e, w }; }).catch(() => { envMods = null; }); return; }
  if (envMods instanceof Promise) return;
  const wrap = s.root.querySelector('.ws-wrap');
  if (!wrap) return;
  if (!s.owEnv) {
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:3';
    wrap.appendChild(host);
    const ui = envMods.e.createRoomEnvctl({ host, project: (p, w, h) => owProject(s, p, w, h) });
    // (its layer is given its place here by hand)
    const layer = host.firstElementChild;
    if (layer) layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
    s.owEnv = { host, ui, room: null };
  }
  const E = s.owEnv;
  if (E.room !== r) { E.room = r; E.ui.load(r.L); }
  // (a room you walk back into keeps the glass it had till the new page has a picture)
  r.holoEnv = E.ui.decals(performance.now()) ?? r.holoEnv;
  const v = s.freeCam.view();
  // off the room's plan (walked on into the next room, or out), the page goes: left alone it kept its last
  // screen transform and rode along with the camera through every wall
  if (!v) { E.ui.hide(); return; }
  const seen = owCardEye(s, r);
  if (!seen) { E.ui.hide(); return; }
  // laid after the frame is drawn (owLate): projected here, it took the last frame's camera and slid as you walked
  (s.owLate ||= []).push(() => E.ui.draw(E.host.clientWidth, E.host.clientHeight, seen.eye, seen.at, seen.bodies));
}
// A LOCKED DOORWAY (phase B): room-lock.js's own, as on the Stage. The door's steel leaves in the doorway, slid to where
// the server says each stands and back for you as you walk through one you can pass (owDoorLets), written into a batch
// hung on the room ('lockExtra', drawn by gl/interiors.js drawExtra), and the hologram off its reader, its page bent onto
// the reader's corners by the matrix GLASS drew the room with (owProject), its buttons the typed verbs. Hack on it sends
// 'hack door <dir>', whose board opens as the ordinary hololock board here. Fed by room_view's and room_locks' 'locks'.
// What you see of a hologram is its photograph, hung on the room as a decal with the room's own depth (room-holo.js); the
// page over it is unseen and takes the clicks.
//
// ⚠ EVERY ROOM YOU CAN SEE INTO HAS ITS DOORS, not only yours. `s.owLocks` keeps one controller a room, by its key: the
// room you're in and its wing, and the first few round you (`s.owNear`, what the server last said of their doors). A
// controller outlives your walking in or out of its room, so a door never vanishes or starts again as you cross a
// doorway, and its card never goes while it's taken again. Each door is drawn once, from your side of it.
// A controller is a page and a photograph a door, so there are DOOR_CARDS.max of them; every other room drawn whole has its
// doors as they stand (`s.owStills`, room-lock.js stillDoors), and so does one still waiting for its controller. Which
// rooms and in what order is interiors-near.js pickDoorRooms.
const STILLS_A_FRAME = 2;   // rooms' still doors built a frame: about 1.5 ms each
let lockMod = null;
function owStillDrop(s, key) {
  const D = s.owStills?.get(key);
  if (!D) return;
  s.owStills.delete(key);
  if (D.room.lockExtra === D.extra) D.room.lockExtra = null;
}
// a room's doors as they stand, built when how they stand (or the room) has changed. False: not this frame.
function owStillFeed(s, key, { room, locks }, may) {
  const all = (s.owStills ||= new Map()), D = all.get(key);
  if (D?.L !== room.L || D.locks !== locks) {
    const sig = locks.map((k) => `${k.door}>${k.to}:${k.open ? 1 : 0}${k.locked ? 1 : 0}${k.lock === false ? 1 : 0}`).join('|');
    if (D?.L !== room.L || D.sig !== sig) {
      if (!may) { if (D && D.room !== room) { D.room = room; room.lockExtra = D.extra; } return false; }
      const batch = lockMod.m.stillDoors(room.L, locks);
      all.set(key, { room, L: room.L, locks, sig, extra: batch ? { batch, ver: (s.owStillN = (s.owStillN || 0) + 1) } : null });
      room.lockExtra = all.get(key).extra;
      return true;
    }
    D.locks = locks;
  }
  D.room = room;
  if (room.lockExtra !== D.extra) room.lockExtra = D.extra;
  return false;
}
function owLockDrop(s, key) {
  const K = s.owLocks?.get(key);
  if (!K) return;
  K.ui.stop(); K.host.remove(); s.owLocks.delete(key);
  if (K.room) { K.room.lockExtra = null; K.room.holoLock = null; if (K.room !== s.inside?.room) K.room.decals = owRest(K.room); }
  if (s.owLock === K) s.owLock = null;
  if (s.owWingLock === K) s.owWingLock = null;
}
function owLockStop(s) {
  for (const key of [...(s.owLocks?.keys() || [])]) owLockDrop(s, key);
  for (const key of [...(s.owStills?.keys() || [])]) owStillDrop(s, key);
}
// What the server said of a room's doors when you were in it knows more (whether it's yours, whether it lets you by)
// than what it says of it from next door, so that's kept by door and laid under the news.
function owKnow(s, I) {
  const known = (s.owKnown ||= new Map());
  for (const k of I.locks || []) known.set(k.door + '>' + k.to, k);
  owNearSet(s, { [I.zone]: I.locks || [] });
}
function owNearSet(s, near) {
  const m = (s.owNear ||= new Map());
  for (const [zone, list] of Object.entries(near || {})) {
    const by = new Map([[zone, []]]);
    for (const k of list || []) {
      const was = s.owKnown?.get(k.door + '>' + k.to), on = k.wing || zone;   // a wing's doors stand in the wing's own room
      if (!by.has(on)) by.set(on, []);
      by.get(on).push(was && was !== k ? { ...was, ...k, yours: was.yours, hack: was.hack, pass: !k.locked || was.pass, ...(was.owner ? { owner: was.owner } : {}) } : k);
    }
    for (const [on, ks] of by) m.set(on, ks);
  }
  s.owNearVer = (s.owNearVer || 0) + 1;
}
// Which rooms have their doors drawn now, and which of their doors: { key -> { room, locks, mine, card } }
function owLockJobs(s, now) {
  const I = s.inside, r = I?.room || null, J = s.owJobs;
  if (J && J.r === r && J.locks === I?.locks && J.ver === s.owNearVer && J.rooms === s.interiors && now - J.at < 300) return J.by;
  const by = new Map(), used = new Set();
  const add = (room, list, mine, card = true) => {
    const locks = list.filter((k) => !used.has(k.door) && (mine || !r || k.to !== r.zone));
    for (const k of locks) used.add(k.door);
    // the same doors as last time are the same list, so its cards aren't painted again (owLockFeed)
    const was = J?.by.get(room.key)?.locks;
    if (locks.length) by.set(room.key, { room, mine, card, locks: was && was.length === locks.length && was.every((k, i) => k === locks[i]) ? was : locks });
  };
  if (r && I.locks?.length) {
    add(r, I.locks.filter((k) => !k.wing), true);
    const w = I.locks.find((k) => k.wing)?.wing, wr = w && (s.interiors || []).find((q) => q.zone === w && q.L);
    if (wr) add(wr, I.locks.filter((k) => k.wing === w), true);
  }
  const v = s.freeCam.view();
  if (v && s.owNear?.size) {
    const rooms = (s.interiors || []).filter((q) => q.L && !q.stop && q !== r && !by.has(q.key) && s.owNear.get(q.zone)?.length);
    for (const p of pickDoorRooms(rooms, [s.gx + v.x, s.gy + v.y, v.z], { here: r ? owHereNow(s) : null, inside: !!r, held: (key) => !!s.owLocks?.has(key) })) add(p.room, s.owNear.get(p.room.zone), false, p.card);
  }
  s.owJobs = { r, locks: I?.locks, ver: s.owNearVer, rooms: s.interiors, at: now, by };
  return by;
}
function owLockTick(s, now) {
  const jobs = owLockJobs(s, now), r = s.inside?.room || null;
  if (!jobs.size) { owLockStop(s); return; }
  if (!lockMod) { lockMod = Promise.all([import('./room-lock.js'), import('./gl/world.js')]).then(([m, w]) => { lockMod = { m, w }; }).catch(() => { lockMod = null; }); return; }
  if (lockMod instanceof Promise) return;
  const wrap = s.root.querySelector('.ws-wrap');
  if (!wrap) return;
  const all = (s.owLocks ||= new Map());
  const letGo = new Set();   // (one that loses its cards this frame has its still doors in the same frame)
  for (const key of [...all.keys()]) if (!jobs.get(key)?.card) { owLockDrop(s, key); letGo.add(key); }
  for (const key of [...(s.owStills?.keys() || [])]) if (!jobs.has(key)) owStillDrop(s, key);
  // ⚠ A WING'S DOORS (`wing` on a lock: a flat's hall open whole onto its living room) ARE LAID ON THE WING'S OWN ROOM.
  // Laid on this room's layout, the bedroom door off the hall had no doorway to stand in and was never drawn, leaves or
  // hologram. The verbs are still this room's.
  s.owLock = null; s.owWingLock = null;
  let made = 0, still = 0;
  for (const [key, job] of jobs) {
    let K = all.get(key);
    // (one controller a frame, yours at once; till its turn a room has its doors as they stand)
    if (!K && (!job.card || (!job.mine && made++))) { if (owStillFeed(s, key, job, still < STILLS_A_FRAME || letGo.has(key))) still++; continue; }
    if (!K) { all.set(key, (K = owLockUi(s, wrap))); s.owStills?.delete(key); }
    if (job.mine) { if (job.room === r) s.owLock = K; else s.owWingLock = K; }
    owLockFeed(s, K, job, now);
  }
  // the crosshair on a button lights it, since there's no pointer to do it while the mouse is held
  if (document.pointerLockElement && now - (s.owHotAt || 0) > 80) {
    s.owHotAt = now;
    const c = s.root.querySelector('.ws-wrap')?.getBoundingClientRect(), at = c && document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
    const b = at?.closest?.('.rl-holo button') || null;
    for (const K of [s.owLock, s.owWingLock, s.owLift]) K?.ui.hot(b && K.host.contains(b) ? b : null);
    s.owEnv?.ui.hot(at);
  }
}
// one hologram-and-leaves controller, projected through the matrix GLASS drew ITS room with (K.room)
function owLockUi(s, wrap) {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:3';
  wrap.appendChild(host);
  const K = { host, room: null, fed: null, batch: null, ver: 0 };
  K.ui = lockMod.m.createRoomLocks({ host, send: (cmd) => s.foot.onMove(cmd), setBatch: (b) => { K.batch = b; K.ver++; }, glass: () => owStreetDoorF(s), stairs: (a) => owStairsGo(s, a),
    project: (p, w, h) => { const rr = K.room; if (!rr) return null; const q = roomPt(rr.M, p), at = lockMod.w.glInteriorProject(s.id, q[0] + rr.gx - s.gx, q[1] + rr.gy - s.gy, q[2]); return at && at.f > 0 ? { x: at.x * w, y: at.y * h } : null; } });
  return K;
}
function owLockFeed(s, K, { room: r, locks, mine }, now) {
  const came = mine && !K.mine;
  if (K.room !== r || K.fed !== locks || came) {
    if (K.room && K.room !== r) { K.room.lockExtra = null; K.room.holoLock = null; }
    K.ui.load(r.L, locks, { fresh: !K.fed, via: came ? s.inside?.via : null });
    K.room = r; K.fed = locks;
  }
  if (!mine && K.mine) K.ui.leave();
  K.mine = mine;
  K.ui.slide(now);
  r.lockExtra = K.batch?.n ? { batch: K.batch, ver: K.ver } : null;
  r.holoLock = K.ui.decals(now, mine);
  if (r !== s.inside?.room) r.decals = r.holoLock.length || r.wallDecals?.length || r.holoEnv?.length ? [...(r.wallDecals || []), ...r.holoLock, ...(r.holoEnv || [])] : null;   // (yours: owDecals)
  const seen = mine ? owCardEye(s, r) : null;
  if (!seen) { K.ui.hide(); return; }
  (s.owLate ||= []).push(() => K.ui.draw(K.host.clientWidth, K.host.clientHeight, seen.eye, seen.at, seen.bodies));   // after the frame (owLate)
}
// WHERE A HOLOGRAM IS SEEN FROM: the camera the frame was drawn with (st.drawnCam: your eyes, or the V view behind you),
// in the room's frame, with where you stand and who's about. The page is laid over the picture, so its depth can't
// hide it: the hologram (room-lock.js draw) asks the room's walls whether there's one between the camera and its door,
// and the people and pieces whether they stand across it. Taken from where you stand while the camera was behind you,
// a card on the far side of the wall the camera had backed up against showed through it. Null: draw none (the camera
// overhead arranging, or the Pack's).
function owCardEye(s, r) {
  if (s.owArrange || s.packCam) return null;
  const v = s.freeCam.view(), at = v && roomUV(s, r, v.x, v.y);
  if (!at) return null;
  const c = s.drawnCam || v, cat = roomUV(s, r, c.x, c.y);
  if (!cat) return null;
  const k = Math.hypot(r.M[4], r.M[5], r.M[6]) || 1, eye = r.L.world(cat[0], cat[1], (c.z - r.M[14]) / k);
  const I = s.inside, bodies = I?.people?.length ? placePeople(r.L, I.people, I.you).map((q) => ({ at: q.at, pose: q.p.pose })) : [];
  return { eye, at, bodies };
}
// A LIFT CAR'S PANEL: room-lift.js's own hologram, as on the Stage, its page bent onto the car's right-hand wall by the
// matrix GLASS drew the car with. A button is the elevator's typed `floor <n>`; the ride itself is the server's, and
// the room_view at the new floor takes the car's copy there (liftCopy, owRide).
let liftMod = null;
function owLiftStop(s) {
  const K = s.owLift;
  if (!K) return;
  K.ui.stop(); K.host.remove(); owLiftOff(s, K.room);
  s.owLift = null;
}
const owLiftOff = (s, q) => { if (!q) return; q.holoLift = null; if (q !== s.inside?.room) q.decals = owRest(q); };
// what stays on the walls of a room you aren't in, its control panel's glass included
const owRest = (q) => (q.holoEnv?.length ? [...(q.wallDecals || []), ...q.holoEnv] : q.wallDecals || null);
// The car whose panel is drawn: yours, or from a landing the one whose doors stand open at it (owLiftDoorTick `k`), the
// last one till they've shut, so the panel's there as the doors part and doesn't go as you step out.
function owLiftCar(s) {
  const I = s.inside, r = I?.room;
  if (!r) return null;
  if (r.L.spec?.car && I.lift?.floors?.length) return { room: r, lift: I.lift, mine: true };
  const open = (q) => (s.owLD?.k.get(q.zone + '@' + (q.stop || '')) ?? 1) < 1;
  const cars = (s.owLD?.rooms || []).filter((q) => q.lift?.floors?.length && q.L.spec?.car && open(q));
  const q = cars.find((c) => c === s.owLift?.room) || cars.find((c) => (r.L.spec?.openings || []).some((o) => o.lift && o.to === c.zone) && c.stop === r.zone);
  return q ? { room: q, lift: q.lift, mine: false } : null;
}
function owLiftTick(s) {
  const r = s.inside?.room;
  // loaded from the pavement outside a building with a lift, not as you step in, so its sheet and faces don't come in on
  // the frames that take you through the door, and the panel is there when you reach the car
  if (!liftMod && (r || (s.interiors || []).some((q) => q.lift?.floors?.length))) liftMod = Promise.all([import('./room-lift.js'), import('./gl/world.js')]).then(([m, w]) => { liftMod = { m, w }; }).catch(() => { liftMod = null; });
  const C = owLiftCar(s);
  if (!C) { owLiftStop(s); return; }
  if (!liftMod || liftMod instanceof Promise) return;
  const wrap = s.root.querySelector('.ws-wrap');
  if (!wrap) return;
  if (!s.owLift) {
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:3';
    wrap.appendChild(host);
    const K = { host, room: null, fed: null };
    K.ui = liftMod.m.createRoomLift({ host, press: (n) => s.foot.onMove(`floor ${n}`),
      project: (p, w, h) => { const rr = K.room; if (!rr) return null; const q = roomPt(rr.M, p), at = liftMod.w.glInteriorProject(s.id, q[0] + rr.gx - s.gx, q[1] + rr.gy - s.gy, q[2]); return at && at.f > 0 ? { x: at.x * w, y: at.y * h } : null; } });
    s.owLift = K;
  }
  const K = s.owLift, car = C.room;
  if (K.room !== car || K.fed !== C.lift || K.mine !== C.mine) { if (K.room !== car) owLiftOff(s, K.room); K.room = car; K.fed = C.lift; K.mine = C.mine; K.ui.load(car.L, { ...car.L.spec, lift: C.lift }, !C.mine); }
  car.holoLift = K.ui.decals(performance.now());
  if (!C.mine) car.decals = [...(car.wallDecals || []), ...car.holoLift];
  const ride = C.mine ? s.owRideNow : null, now = performance.now();
  (s.owLate ||= []).push(() => K.ui.draw(K.host.clientWidth, K.host.clientHeight, ride ? rideFloor(ride, now) : C.lift.at, ride && rideK(ride, now).k < 1 ? ride : null));   // after the frame (owLate)
}
// THE RIDE (plugins/elevator sends 'elevator_ride' as the doors seal): the read-out counts the floors as the car passes
// them, the floor gives a little as it pulls away and settles as it stops, and the shaft hums. The car moves once its doors
// have shut and arrives when the server says so; this is only what it feels like. It was the Room Stage's, and went with it
// on 2026-12-08, which left a ride as a shut door and a jump (2026-12-24).
const rideWait = (R) => Math.min(LIFT_SHUT_S * 1000, R.ms * 0.4);
function rideK(R, now) {
  const go = R.t0 + rideWait(R), span = Math.max(300, R.t0 + R.ms - go);
  return { k: Math.max(0, Math.min(1, (now - go) / span)), t: (now - go) / 1000, span: span / 1000 };
}
function rideFloor(R, now) {
  const { k } = rideK(R, now);
  return Math.round(R.from + (R.to - R.from) * k * k * (3 - 2 * k));
}
// How far the eye dips and lifts, tiles: down as the car pulls away upward, up as it slows, the other way going down, and a
// hum's worth of shake while it runs. Nothing before it moves or once it's stopped. None at all with reduced motion.
function rideBob(s, now) {
  const R = s.owRideNow;
  if (!R || !s.inside || motionOff()) return 0;
  const { k, t, span } = rideK(R, now);
  if (k <= 0 || k >= 1) return 0;
  const dir = Math.sign(R.to - R.from) || 1, pull = Math.exp(-(((t - 0.25) / 0.18) ** 2)), stop = Math.exp(-(((t - (span - 0.3)) / 0.2) ** 2));
  return m2tf(dir * (-0.014 * pull + 0.011 * stop) + 0.0012 * Math.sin(t * 61) * Math.min(1, t * 2) * Math.min(1, (span - t) * 2));
}
// the shaft: a low motor note bending as it gets up to speed, air past the car, the rails' hiss
function rideSound(R) {
  const wait = rideWait(R) / 1000, sec = Math.max(0.6, R.ms / 1000 - wait), up = R.to > R.from, bend = Math.min(1.2, sec * 0.4);
  try {
    globalThis.AudioEngine?.playSfx?.({ id: 'sfx_lift_ride', name: 'sfx_lift_ride', category: 'sfx', priority: 4, config: { duration: sec + wait, layers: [
      { delay: wait, waveform: 'sine', freq: up ? 44 : 50, pitchBend: { to: up ? 52 : 42, time: bend }, adsr: { a: 0.5, d: 0.3, s: 0.85, r: 0.6 }, gain: 0.3 },
      { delay: wait, waveform: 'triangle', freq: up ? 88 : 100, pitchBend: { to: up ? 104 : 84, time: bend }, adsr: { a: 0.6, d: 0.3, s: 0.6, r: 0.5 }, gain: 0.05 },
      { delay: wait, waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 360, q: 0.7 }, adsr: { a: 0.7, d: 0.4, s: 0.75, r: 0.7 }, gain: 0.12 },
      { delay: wait, waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1800, q: 2.4 }, adsr: { a: 1.0, d: 0.5, s: 0.25, r: 0.5 }, gain: 0.025 },
    ] } }, 0.6);
  } catch { /* no sound is still a ride */ }
}
// WHERE EACH LIFT IS (plugins/elevator car.js carState): one car a shaft, shared by everybody in the building. room_view
// says how a building's cars stand when you walk into a room of it, and `lift_state` says every change after that. The
// doors, the figure over them, and who's drawn in the car all come from here; a car nothing's been said of has its doors shut.
const liftCars = new Map();   // car -> { car, at, zone, open, lit, to, toZone, ms, t0 }
export function freelookLift(msg) {
  // (a room_view held back while the view loads can be older than what's been said since: `ts` is the server's clock)
  if (!msg?.car || (Number(msg.ts) || 0) < (liftCars.get(msg.car)?.ts || 0)) return false;
  liftCars.set(msg.car, { ...msg, t0: performance.now() - (Number(msg.t) || 0) });
  return true;
}
// the landing it's standing at (null between floors), and whether it's there with its doors open
const liftStop = (car) => { const C = liftCars.get(car); return C && C.to == null ? C.zone : null; };
const liftStands = (car, landing) => !!liftCars.get(car)?.open && liftStop(car) === landing;
// THE CALL BUTTON on a landing (room-layout.js liftCallAt): F or a click sends `call lift`, and its ring is lit from then
// till the doors open. Lit is the server's (`lit`: the landings somebody has called it to, whoever they are); your own
// press lights it at once, and for no longer than LIFT_LIT_MS unless the server agrees.
const LIFT_PUSH_MS = 500, LIFT_LIT_MS = 1500;
function owLiftCall(s, car) {
  const t = performance.now(), key = car + '@' + s.inside.zone, by = (s.owLiftAsked ||= new Map());
  if (t - (by.get(key) ?? -1e9) < LIFT_PUSH_MS) return;
  by.set(key, t);
  s.owCardAt = 0;
  s.foot.onMove?.('call lift');
}
export function liftLit(s, car) {
  const zone = s.inside.zone;
  return !liftStands(car, zone) && (!!liftCars.get(car)?.lit?.includes(zone) || performance.now() - (s.owLiftAsked?.get(car + '@' + zone) ?? -1e9) < LIFT_LIT_MS);
}
// the lift you're at and facing whose doors are shut, so there's a button to press or a car to wait for
function owLiftFaced(r, at, ahead, out) { const o = isCarRoom(r) ? null : facedLift(r.L, at, ahead, out); if (o && !liftStands(o.to, r.zone)) return o; delete out.facing; return null; }
// where a plate is on the room's floor plan, against its wall
const owCallSpot = (L, c) => (c.wall === 'front' ? [c.a, 0.05] : c.wall === 'back' ? [c.a, L.d - 0.05] : c.wall === 'left' ? [0.05 - L.w / 2, c.a] : [L.w / 2 - 0.05, c.a]);
// the lift whose button is under the pointer, within reach, by the picture GLASS drew; null with none
const CALL_REACH_M = 2.6;
function owCallHit(s, r, v, x, y, w, h) {
  if (isCarRoom(r) || !liftMod || liftMod instanceof Promise) return null;
  const at = roomUV(s, r, v.x, v.y);
  for (const o of r.L.spec?.openings || []) {
    if (!o.lift || !o.to || liftStands(o.to, r.zone)) continue;
    const c = liftCallAt(r.L, o), [u, d] = owCallSpot(r.L, c);
    if (!at || Math.hypot(u - at[0], d - at[1]) > CALL_REACH_M) continue;
    const [p, q] = [c.y, c.y + c.hh].map((k) => { const m = roomPt(r.M, r.L.world(u, d, k)), g = liftMod.w.glInteriorProject(s.id, m[0] + r.gx - s.gx, m[1] + r.gy - s.gy, m[2]); return g && g.f > 0 ? [g.x * w, g.y * h] : null; });
    if (p && q && Math.hypot(x - p[0], y - p[1]) < Math.max(16, Math.hypot(q[0] - p[0], q[1] - p[1]) * 1.1)) return o;
  }
  return null;
}
// What's lit at your landing (room-lift.js createLandingDials): over the doors the floor the car's at, counted off as it
// comes, and the ring round the call button.
function owLiftDials(s, now) {
  const r = s.inside?.room, K = s.owDials;
  if (K && K.room !== r) { K.room.liftDial = null; if (K.room.decals) K.room.decals = K.room.decals.filter((d) => !K.keys?.has(d.key)); s.owDials = null; }
  if (!r || isCarRoom(r) || !(r.L.spec?.openings || []).some((o) => o.lift && o.to) || !liftMod || liftMod instanceof Promise) return;
  const D = (s.owDials ||= { room: r, ui: liftMod.m.createLandingDials(r.L), keys: null });
  r.liftDial = D.ui.decals((car) => {
    const C = liftCars.get(car), panel = (s.interiors || []).find((q) => q.zone === car && q.lift?.floors?.length)?.lift, R = C?.to != null ? { from: C.at, to: C.to, t0: C.t0, ms: C.ms } : null;
    const n = R ? rideFloor(R, now) : C?.at ?? 1, stop = panel?.floors.find((f) => f.n === n);
    return { tag: n === 1 ? 'L' : /penthouse/i.test(stop?.label || '') ? 'PH' : String(n), going: R && rideK(R, now).k < 1 ? Math.sign(R.to - R.from) : 0, ink: '#ffb45c', lit: liftLit(s, car) };
  });
  D.keys ||= new Set(r.liftDial.map((d) => d.key));
}
// A LIFT'S DOORS (phase E): the car's leaves and each landing's bronze pair, lifted out of their meshes (gl/room-mesh.js
// liftLeaves, `landDoors`) and slid here as the Stage slides them (room-stage.js watchSlideDoors, watchLiftDoors). Every
// car copy and landing drawn has its doors, shut; the pair you're at moves. On a landing the pair, and the car's copy
// behind it, stand open while the car is there with its doors open (liftCars) and are shut when it isn't, however close you
// stand. In the car they stand open, shut for a ride (elevator_ride, freelookRide) and open again at the
// floor it stops at (the copy there starts shut). A pair is
// keyed `<car zone>@<landing zone>`, so a car's doors and the landing's open together.
const LIFT_OPEN_S = 1.1, LIFT_SHUT_S = 1.3, LIFT_RIDE_MS = 2500;
const isCarRoom = (q) => !!(q?.L?.spec?.car || q?.L?.spec?.lift);
function liftWayMid(L, o) {
  const m = (o.a + o.b) / 2;
  return o.wall === 'front' ? L.world(m, 0, 0) : o.wall === 'back' ? L.world(m, L.d, 0) : L.world(o.wall === 'left' ? -L.w / 2 : L.w / 2, m, 0);
}
function owLiftDoorTick(s, now) {
  const D = (s.owLD ||= { k: new Map(), t: now, src: null, rooms: [], ride: null });
  const dt = Math.min(0.1, Math.max(0, (now - D.t) / 1000));
  D.t = now;
  if (D.src !== s.interiors || D.n !== s.interiors?.length) { D.src = s.interiors; D.n = s.interiors?.length; D.rooms = (s.interiors || []).filter((q) => isCarRoom(q) || q.L?.spec?.stairwell || (q.L?.spec?.openings || []).some((o) => o.lift)); }
  if (!D.rooms.length) return;
  const I = s.inside, r = I?.room, want = new Map();
  if (D.ride && now > D.ride.until) { D.ride = null; s.owRideNow = null; }
  if (r && isCarRoom(r)) want.set(r.zone + '@' + (r.stop || ''), D.ride ? 1 : 0);
  else if (r) {
    // the stairs door (spec.stairwell) stands open as you go through it, for a moment behind you as you come out of it,
    // and for anybody else using it
    if (r.L.spec?.stairwell && owStairsOpen(s, r, now)) want.set('stairs@' + r.zone, 0);
    for (const o of r.L.spec?.openings || []) if (o.lift && o.to) want.set(o.to + '@' + r.zone, liftStands(o.to, r.zone) ? 0 : 1);
  }
  for (const key of new Set([...D.k.keys(), ...want.keys()])) {
    const to = want.get(key) ?? 1, k = D.k.get(key) ?? 1;
    // sealing for a ride they shut as fast as the Stage's (`shutS`), so a short ride doesn't leave with them ajar
    const step = dt / (key.startsWith('stairs@') ? (to < k ? 0.45 : 0.7) : to < k ? LIFT_OPEN_S : D.ride && to >= 1 ? D.ride.shutS : LIFT_SHUT_S), next = Math.abs(to - k) <= step ? to : k + Math.sign(to - k) * step;
    if (next >= 1 && to >= 1) D.k.delete(key); else D.k.set(key, next);
  }
  const eased = (key) => { const k = D.k.get(key) ?? 1; return k * k * (3 - 2 * k); };
  // (the same, as plain data, for the street's worker (glass/foot-host.js), which makes its own rooms: every frame a door
  // is moving, and once more as the last one shuts; null when they're all shut and stay so)
  const moving = D.k.size > 0, args = moving || D.wasMoving ? {} : null;
  D.wasMoving = moving;
  for (const q of D.rooms) {
    if (isCarRoom(q)) { const k = eased(q.zone + '@' + (q.stop || '')); q.liftDoors(k); if (args) args[q.key] = k; continue; }
    const shut = {};
    for (const o of q.L.spec.openings || []) if (o.lift && o.to) shut[o.to] = eased(o.to + '@' + q.zone);
    if (q.L.spec.stairwell) shut.stairs = eased('stairs@' + q.zone);
    q.liftDoors(shut);
    if (args) args[q.key] = shut;
  }
  s.owLiftArgs = args;
}
function owStairsOpen(s, r, now) {
  const S = s.owStairs;
  if (S && !S.arrived && S.room === r) return !(S.open && !S.arrived);
  if (S?.arrived && (!S.open || now - S.open < 220)) return true;
  const o = stairwellWaysOf(r.L.spec)[0], at = o && s.inside.walks?.size ? openingInside(r.L, o).at : null;
  if (!at) return false;
  for (const w of s.inside.walks.values()) {
    if (!w.stairs) continue;
    const p = pathAt(w.path, w.len * Math.max(0, Math.min(1, (now - w.t0) / w.ms)));
    if (p && Math.hypot(p.at[0] - at[0], p.at[1] - at[1]) < 1.1) return true;
  }
  return false;
}
// The car's doors seal for a ride (plugins/elevator `elevator_ride`); the room_view at the next floor opens them there.
export function freelookRide(msg) {
  const s = st;
  if (!s?.inside || !isCarRoom(s.inside.room)) return false;
  // `to`: the car's copy at the landing it stops at (plugins/roomstage keys each copy car@landing), whose rooms are
  // built during the ride (owHereNow), or the doors opened on a car and a landing that came in a room a frame
  (s.owLD ||= { k: new Map(), t: performance.now(), src: null, rooms: [], ride: null }).ride = { until: performance.now() + (Number(msg?.ms) || 4000) + LIFT_RIDE_MS, shutS: Math.max(0.3, Math.min(1.1, 0.4 * (Number(msg?.ms) || 4000) / 1000)),
    to: msg?.car && msg?.zone ? msg.car + '@' + msg.zone : null };
  s.owRideNow = { from: Number(msg?.from ?? s.inside.lift?.at ?? 1), to: Number(msg?.to ?? 1), t0: performance.now(), ms: Math.max(800, Number(msg?.ms) || 2000) };
  rideSound(s.owRideNow);
  return true;
}
// A VENDING MACHINE (phase B): room-vendor.js's own, as on the Stage. The room's baked mesh leaves the machine out
// (gl/room-stadium.js) because it moves: here it's written into a batch hung on the room ('vendExtra', drawn by
// gl/interiors.js drawExtra) and its lettering laid on its front as decals, eased out from the wall or home, its plug in
// or out, a button in as it's bought. What it shows is the server's ('vend' on the piece, room_view's 'pieces' and then
// room_piece), laid over the room's layout here, since the layout GLASS walks is built from the building's plan.
let vendMod = null;
function owVendTick(s, now) {
  const I = s.inside, r = I?.room, has = r && (r.L.placed || []).some((p) => p.form === 'vendor');
  if (!has) { if (s.owVend) { if (s.owVend.room) s.owVend.room.vendExtra = null; s.owVend = null; } if (I) I.vendDecals = null; return; }
  if (!vendMod) { vendMod = Promise.all([import('./room-vendor.js'), import('./gl/world.js')]).then(([m, w]) => { vendMod = { m, w }; }).catch(() => { vendMod = null; }); return; }
  if (vendMod instanceof Promise) return;
  if (!s.owVend || s.owVend.room !== r) {
    if (s.owVend?.room) s.owVend.room.vendExtra = null;
    const ui = vendMod.m.createRoomVendor({ project: (p, w, h) => { const rr = s.inside?.room; if (!rr) return null; const q = roomPt(rr.M, p), at = vendMod.w.glInteriorProject(s.id, q[0] + rr.gx - s.gx, q[1] + rr.gy - s.gy, q[2]); return at && at.f > 0 ? { x: at.x * w, y: at.y * h } : null; } });
    s.owVend = { ui, room: r, fed: null, ver: 0 };
  }
  const V = s.owVend;
  if (V.fed !== I.pieces) {
    V.fed = I.pieces;
    // the layout as it stands, each machine carrying what the server says it shows (its 'solid' is the room's own, so a
    // machine pulled out stands in your way here too)
    const by = new Map((I.pieces || []).map((p) => [String(p.id), p]));
    const Lv = Object.create(r.L);
    Lv.placed = r.L.placed.map((p) => (p.form === 'vendor' ? { ...p, vend: by.get(String(p.id))?.vend } : p));
    V.ui.load(Lv);
  }
  if (V.ui.frame(now)) { V.ver++; I.vendDecals = V.ui.decals(); }
  const b = V.ui.batch();
  r.vendExtra = b.n ? { batch: b, ver: V.ver } : null;
}
// A CACHET GOING ROUND in the room you're walking in GLASS, as on the Stage (room-stage.js watchSpin; cachet-motion.js):
// once the room's entry has been made again with the piece's new face, its mesh is built once more with that piece
// lifted out ('turning', gl/room-mesh.js), drawn instead of the room's own (override), and the moving parts are a live
// part on the room ('cachetExtra', and the lab's glass as 'cachetGlass'), till it's home and the room's own mesh comes back.
function owCachetStart(s, zone, piece, from) {
  owCachetEnd(s);
  s.owCachet = { zone, turning: { id: piece.id, from, to: piece.form }, t0: 0, mesh: null, room: null, ver: 0, asked: performance.now() };
}
function owCachetEnd(s) {
  const C = s.owCachet;
  if (!C) return;
  if (C.room) { C.room.override(null); C.room.cachetExtra = null; C.room.cachetGlass = null; }
  s.owCachet = null;
}
function owCachetTick(s, now) {
  const C = s.owCachet;
  if (!C) return;
  const r = s.inside?.room;
  if (!r || r.zone !== C.zone) { owCachetEnd(s); return; }
  if (C.room !== r) {
    // wait for the entry made from the new pieces (owRepiece), a few seconds at most
    const p = (r.L.placed || []).find((q) => String(q.id) === String(C.turning.id));
    if (!p || p.form !== C.turning.to) { if (now - C.asked > 4000) owCachetEnd(s); return; }
    if (C.room) { C.room.override(null); C.room.cachetExtra = null; C.room.cachetGlass = null; }
    let m = null;
    try { m = buildRoom(r.L, { ...(r.opts || { seed: r.seed }), turning: C.turning }); } catch (e) { console.warn('[one-world] a Cachet would not build:', e?.message); }
    if (!m?.spin) { owCachetEnd(s); return; }
    C.room = r;
    r.override(m);
    if (!C.mesh) { C.mesh = m.spin; C.t0 = now; }
  }
  const step = cachetStep(C, now);
  C.ver++;
  r.cachetExtra = step.batch?.n ? { batch: step.batch, ver: C.ver } : null;
  r.cachetGlass = step.glass?.n ? { batch: step.glass, ver: C.ver, glass: true } : null;
  if (step.done) owCachetEnd(s);
}
// 'room_piece': a piece of the room you're walking in GLASS changed (a vending machine nudged or unplugged, plugins/
// vending, or anything else furniture.changed sends). True when it was that room. Only what it shows is taken: a
// piece moved or added still needs the room built again, which the Stage does and this doesn't yet.
export function freelookPiece(msg) {
  const I = st?.inside;
  if (!I) return false;
  // a room next door (the server sends those too, seen through the doorway): its pieces as GLASS holds them, patched.
  // Dropped, Scrappy's bowls stayed empty after a refill from the next room of the flat (2026-12-10)
  if (msg.zone !== I.zone) {
    const r = [...sentInteriors.values()].flatMap((b) => b.rooms || []).find((x) => x.zone === msg.zone && x.pieces);
    if (!r) return false;
    const ps = Array.isArray(msg.pieces) ? msg.pieces : msg.gone ? r.pieces.filter((p) => p.id !== msg.id) : msg.piece ? [...r.pieces.filter((p) => p.id !== msg.piece.id), msg.piece] : r.pieces;
    if (owRepiece(msg.zone, ps)) keepInteriors(st, allSentInteriors());
    return true;
  }
  if (Array.isArray(msg.pieces)) I.pieces = msg.pieces;
  else if (msg.gone) I.pieces = (I.pieces || []).filter((p) => p.id !== msg.id);
  else if (msg.piece) {
    // a Cachet's keypad worked (plugins/concealment): the piece comes back as the other face, and it goes round
    const was = (I.pieces || []).find((p) => p.id === msg.piece.id);
    if (was?.keypad && was.form !== msg.piece.form) owCachetStart(st, msg.zone, msg.piece, was.form);
    I.pieces = [...(I.pieces || []).filter((p) => p.id !== msg.piece.id), msg.piece];
  }
  st.owCardAt = 0;
  if (owRepiece(msg.zone, I.pieces)) keepInteriors(st, allSentInteriors());
  return true;
}
// A move on a chessboard in the room you're walking in GLASS (plugins/gametable through plugins/roomstage 'room_board'):
// the position goes on the piece, and owChessMen draws the men where it says. True when it was that room.
export function freelookBoard(msg) {
  const I = st?.inside;
  if (!I || msg.zone !== I.zone) return false;
  const p = (I.pieces || []).find((x) => x.id === msg.piece);
  if (!p) return true;
  // a card table's hand and a slot machine's reels aren't in the room's mesh (owPokerTick, owSlotTick draw them every
  // frame), so nothing's built again for them
  if (msg.board?.poker || p.board?.poker || msg.board?.slot || p.board?.slot) { p.board = msg.board; I.pieces = [...I.pieces]; st.owCardAt = 0; return true; }
  // a slate's roll is a decal laid over it (room-roll.js), painted again when it changes
  if (msg.board?.roll || p.board?.roll) { p.board = msg.board; return true; }
  // a bookie's odds boards are in the room's mesh (gl/room-casino.js): built again only when what they show changed
  if (msg.board?.book || p.board?.book) {
    if (JSON.stringify(p.board?.book || null) === JSON.stringify(msg.board?.book || null)) return true;
    // a new piece, not this one changed: the building's copy of the room may hold these same objects, and owRepiece
    // builds again only when the two differ
    I.pieces = I.pieces.map((x) => (x.id === msg.piece ? { ...x, board: msg.board } : x));
    st.owCardAt = 0;
    if (owRepiece(msg.zone, owChessPieces(I))) keepInteriors(st, allSentInteriors());
    return true;
  }
  // what the table was showing, and whatever was in your hand goes back: the board the server sends is the board
  const was = p.board, sameGame = was?.board === msg.board?.board;
  // only the clock, an offer or the like: a man in your hand stays there, and a move being played out goes on
  // (a new piece each time, as the odds boards' above: with this one changed, the building's copy changed with it, and a
  // new game stood on the old one's last position, or with its set the wrong way round, till somebody moved)
  const put = () => { I.pieces = I.pieces.map((x) => (x.id === msg.piece ? { ...x, board: msg.board } : x)); };
  if (sameGame && was?.fallen === msg.board?.fallen && was?.turn === msg.board?.turn) { put(); return true; }
  if (st.owChess?.hand.hold?.piece === msg.piece) st.owChess.hand.hold = null;
  if (st.owChess?.hand.sent?.piece === msg.piece) st.owChess.hand.sent = null;
  if (st.owChess?.hand.promo?.piece === msg.piece) st.owChess.hand.promo = null;
  I.chessLifted = null;
  put();
  // anybody's move but yours is played out by their hand first (gl/room-chess-play.js createChessActs)
  if (msg.board?.mover !== I.you && st.owChess?.acts.board(msg.piece, was, msg.board, performance.now())) return true;
  if (!chessLoaded() && owRepiece(msg.zone, owChessPieces(I))) keepInteriors(st, allSentInteriors());   // (in the mesh till the men can be drawn on it)
  return true;
}
// The room's pieces as they're to be drawn: a chessman in your hand is off its square.
function owChessPieces(I) {
  const L = I.chessLifted;
  if (!L) return I.pieces;
  return (I.pieces || []).map((p) => (p.id === L.piece && p.board ? { ...p, board: { ...p.board, ...L.patch } } : p));
}
// PLAYING CHESS ON THE ROOM'S BOARD (gl/room-chess-play.js), as on the Stage: press on one of your men and drag, or
// click it and click its square. The hand takes the press before the cat does (owPress), and the man you hold is drawn
// every frame on 'chessExtra'.
let chessPlayMod = null;
const chessLoaded = () => !!chessPlayMod && !(chessPlayMod instanceof Promise);
function owChessHand(s) {
  if (!chessPlayMod) { chessPlayMod = import('./gl/room-chess-play.js').then((m) => { chessPlayMod = m; }).catch(() => { chessPlayMod = null; }); return null; }
  if (chessPlayMod instanceof Promise) return null;
  if (!s.owChess) {
    owProject(s, [0, 0, 0], 1, 1);   // has the projection fetched before the first press
    // a table shown with another board than the server's: a man in your hand, or one in somebody else's
    // (a board's string from the hand, or what to lay over the server's from a move being played out)
    const show = (piece, over) => {
      const I = s.inside;
      if (!I) return;
      const was = I.chessLifted, patch = typeof over === 'string' ? { board: over } : over;
      if (!patch && !was) return;
      if (patch && was?.piece === piece && was.patch === patch) return;
      I.chessLifted = patch ? { piece, patch } : null;
    };
    const hand = chessPlayMod.createChessHand({ send: (cmd) => s.foot?.onMove(cmd), flash: (t) => s.flash?.(t), lift: show, choose: () => owChessSat(s) });
    s.owChess = { hand, acts: chessPlayMod.createChessActs({ show }), frame: null, ver: 0, at: -1 };
  }
  return s.owChess;
}
function owChessPress(s, e, el) {
  const I = s.inside, r = I?.room;
  if (!r || !chessPlayMod || chessPlayMod instanceof Promise) { if (r && (I.pieces || []).some((p) => p.board?.board)) owChessHand(s); return null; }
  if (!chessPlayMod.chessPlaying(I.pieces, I.you)) return null;
  const C = owChessHand(s);
  if (!C) return null;
  // a move still being played out is done the moment you reach for the board
  C.acts.settleAll();
  const box = el.getBoundingClientRect();
  const at = (ev) => chessPlayMod.chessSquareAt(r.L, owChessPieces(I), (p, w, h) => owProject(s, p, w, h), ev.clientX - box.left, ev.clientY - box.top, box.width, box.height, chessPlayMod.chessWants(C.hand, I.you));
  if (!C.hand.press(at(e), I.you, e.clientX, e.clientY)) return null;
  return {
    move(ev) { C.hand.move(at(ev), ev.clientX, ev.clientY); },
    up(ev) { C.hand.up(at(ev)); },
  };
}
// THE TABLE'S OWN CAMERAS (V in the chair, or View on the strip): 1 over the board from your side, steep enough that no
// man hides a square; 2 from the side of the table, the two of you across it. Third person, so you're drawn in your
// chair (extSelf, off extViewNow's own state). The wheel brings either one nearer.
const CHESS_CAMS = { 1: { up: 1.05, back: 0.3, half: 0.46, aim: 0 }, 2: { up: 0.75, back: 1.5, half: 0.95, aim: 0.18 } };
function owChessView(s, now) {
  const I = s.inside, r = I?.room, C = CHESS_CAMS[s.owChessCam], p = C && I?.sat?.lens && (r?.L?.placed || []).find((q) => q.id === I.sat.lens), E = s.extView;
  if (!p || !E) return null;
  const base = extViewNow(s, now), b = I.sat.body;
  if (!base || !b) return null;
  const L = r.L, ft = L.spec?.unit === 'ft' ? FT_PER_M : 1, top = (p.y0 || 0) + p.h;
  // across the board from your chair, and along it: the side with more room takes the second camera
  const seat = roomUV(s, r, b.x - s.gx, b.y - s.gy);
  if (!seat) return null;
  const n = Math.hypot(seat[0] - p.u, seat[1] - p.v) || 1, au = (seat[0] - p.u) / n, av = (seat[1] - p.v) / n;
  const at = (u, v, y) => { const q = roomPt(r.M, L.world(u, v, y)); return [r.gx + q[0] - s.gx, r.gy + q[1] - s.gy, q[2]]; };
  const A = at(p.u, p.v, top + C.aim * ft), zoom = Math.max(0.5, Math.min(1.6, E.zoom || 1));
  let best = null;
  for (const side of s.owChessCam === 1 ? [0] : [1, -1]) {
    const du = side ? -av * side : au, dv = side ? au * side : av;
    const T = at(p.u + du * C.back * ft, p.v + dv * C.back * ft, top + C.up * ft), w = [T[0] - A[0], T[1] - A[1], T[2] - A[2]], far = Math.hypot(...w);
    const turn = s.owChessTurn?.cam === s.owChessCam ? s.owChessTurn : null;   // a middle drag (owChessLook), never under the table or past straight down
    if (turn) {
      const a = Math.atan2(w[1], w[0]) + turn.a, t0 = Math.atan2(w[2], Math.hypot(w[0], w[1])), t = Math.max(0.15, Math.min(1.5, t0 + turn.t));
      turn.t = t - t0;
      w[0] = Math.cos(a) * Math.cos(t) * far; w[1] = Math.sin(a) * Math.cos(t) * far; w[2] = Math.sin(t) * far;
    }
    const hit = side || turn ? roomReach(s, r, A[0], A[1], A[2], w[0] / far, w[1] / far, w[2] / far, far) : far;
    const d = Math.min(far, Number.isFinite(hit) ? Math.max(far * 0.4, hit - m2tf(0.25)) : far);
    if (!best || d > best.d + 1e-6) best = { d, u: w.map((x) => x / far) };
  }
  const d = best.d, x = A[0] + best.u[0] * d, y = A[1] + best.u[1] * d, z = A[2] + best.u[2] * d;
  E.cam = [x, y, z]; E.focusM = d * TILE_M;
  const host = s.root.querySelector('.ws-wrap') || s.root, W = host.clientWidth || 1280, H = host.clientHeight || 720;
  const want = Math.min(W, H * (s.owChessCam === 2 ? 1.5 : 1)) * 0.5 * d / m2tf(C.half);
  return { ...base, x, y, z, yaw: Math.atan2(A[0] - x, -(A[1] - y)) * 180 / Math.PI, pitch: Math.atan2(A[2] - z, Math.hypot(A[0] - x, A[1] - y)), roll: 0, fov: want / zoom / viewLatFocal(W, { fovMul: 1 }) };
}
// WHERE SOMEBODY THE SERVER RUNS LOOKS WHILE THEY PLAY: at you, mostly. Their own move to make, they study the board and
// glance up; yours, they watch you and glance down; a man in their hand, they look at what they're doing. Null is you.
// A solo game, with you stood there: half and half.
function owChessWatch(s, r, b, now) {
  const p = (s.inside?.pieces || []).find((q) => q.board?.npcs?.includes(b.id)), at = p && (r.L?.placed || []).find((q) => q.id === p.id);
  if (!at) return null;
  const B = p.board, t = now / 1000 + (String(b.id).length % 5), theirs = B.practice || (B[B.turn === 'w' ? 'white' : 'black'] ?? null) === 'chessbot:' + b.id;
  const down = B.over ? false : s.owChess?.frame?.reach.get(b.id) ? true : B.practice ? t % 9 < 4.5 : theirs ? t % 5.5 < 3.4 : t % 8 < 1.3;
  return down ? r.L.world(at.u, at.v, (at.y0 || 0) + at.h) : null;
}
// sat in a game of your own: the cursor is wanted for the men, so mouse look leaves it alone (bindFootPointer keepCursor)
function owChessSat(s) {
  const I = s.inside;
  return !!I?.sat && I.you != null && (I.pieces || []).some((p) => p.board?.board && !p.board.over && (p.board.white === I.you || p.board.black === I.you));
}
// THE VIEW DURING A GAME turns only on a middle-button drag, so the mouse can go for the men without it moving: the look
// from your chair, or the table's own camera round the board (`owChessTurn`, put back when the camera changes).
function owChessLook(s, dx, dy) {
  if (!dx && !dy) return;
  if (s.owChessCam) {
    const T = s.owChessTurn?.cam === s.owChessCam ? s.owChessTurn : (s.owChessTurn = { cam: s.owChessCam, a: 0, t: 0 });
    T.a += dx * FOOT_DRAG; T.t = Math.max(-1.3, Math.min(1.3, T.t + dy * FOOT_DRAG));
    return;
  }
  const v = s.freeCam.view();
  if (v) s.freeCam.aimAt(v.yaw + dx * FOOT_DRAG * 180 / Math.PI, v.pitch - dy * FOOT_DRAG);
}
// On a phone the glass belongs to the camera's touch layer (freecam.js), so the board asks for a finger first, in the
// capture phase, and keeps it till it lifts. `bind` binds the camera's own
// layer, after the board's: it listens in the capture phase too, and stops whatever it takes. Returns the unbind for both.
function bindChessTouch(s, el, bind) {
  if (!s.foot) return bind();
  let grab = null, id = null;
  const down = (e) => {
    // a second finger waits; a first one again means the lift was never heard, so what was held is let go
    if (grab && e.pointerId !== id && !e.isPrimary) { e.stopImmediatePropagation(); return; }
    grab = null;
    if (!owChessSat(s) || e.target.closest?.('button')) return;
    const mid = e.pointerType !== 'touch' && e.button === 1;
    if (!mid && (e.button || 0) !== 0) return;
    if (mid) { let x = e.clientX, y = e.clientY; grab = { move(ev) { owChessLook(s, ev.clientX - x, ev.clientY - y); x = ev.clientX; y = ev.clientY; }, up() {} }; }
    else if (!(grab = owChessPress(s, e, el))) return;
    id = e.pointerId; e.stopImmediatePropagation(); e.preventDefault();
    try { el.setPointerCapture(id); } catch { /* not capturable */ }
  };
  const move = (e) => { if (grab && e.pointerId === id) { e.stopImmediatePropagation(); grab.move(e); } };
  const up = (e) => { if (grab && e.pointerId === id) { const g = grab; grab = null; e.stopImmediatePropagation(); g.up(e); } };
  el.addEventListener('pointerdown', down, true); el.addEventListener('pointermove', move, true);
  el.addEventListener('pointerup', up, true); el.addEventListener('pointercancel', up, true);
  const unbind = bind();
  return () => {
    el.removeEventListener('pointerdown', down, true); el.removeEventListener('pointermove', move, true);
    el.removeEventListener('pointerup', up, true); el.removeEventListener('pointercancel', up, true);
    unbind?.();
  };
}
function owChessTick(s, now) {
  // the mouse is free for as long as you're in a game of yours, and its cursor shown
  const sat = owChessSat(s);
  if (sat && document.pointerLockElement) { try { document.exitPointerLock(); } catch { /* already free */ } }
  if (sat && !s.owChessFree) s.freeCam?.setMouseHeld?.(false);
  s.owChessFree = sat;
  const r = s.inside?.room;
  // the hand's module is fetched as soon as there's a game in the room, so the first press isn't lost to it
  if (!s.owChess && r && (s.inside.pieces || []).some((p) => p.board?.board)) owChessHand(s);
  const C = s.owChess;
  owChessMen(s);
  if (!C || !r || !chessPlayMod || chessPlayMod instanceof Promise) { if (r?.chessExtra) r.chessExtra = null; s.owChessHud?.tick(performance.now()); return; }
  // who's playing at a board in the room: what they look at while they sit there (owChessWatch), and how they rest their
  // hands off the men (owFigTick)
  closeupAlso.clear();
  for (const p of s.inside.pieces || []) for (const id of p.board?.npcs || []) closeupAlso.add(id);
  C.hand.tick(performance.now());
  if (C.hand.promo && !sat) C.hand.unpromote();   // up from the table without choosing: the pawn goes back
  owChessStrip(s, now);
  // the building's copy of a room (allSentInteriors) comes with a set laid out on its table, whatever the game: made
  // again with a bare board, once, for the men to be drawn on. owRepiece does nothing once the copy has it
  const shown = (s.inside.pieces || []).find((p) => p.board?.board), laid = shown && (r.L?.placed || []).find((p) => p.id === shown.id);
  if (laid && !laid.board?.live && owRepiece(s.inside.zone, s.inside.pieces)) keepInteriors(s, allSentInteriors());
  C.frame = C.acts.busy() ? C.acts.frame(r.L, performance.now()) : null;
  const check = (s.inside.pieces || []).some((p) => p.board?.check);
  if (!C.hand.hold && !C.frame?.carry.length && !check) { r.chessExtra = null; return; }
  const b = chessPlayMod.chessHandProps(createBatch(2048), r.L, C.hand, now / 1000);
  chessPlayMod.chessCarryProps(b, r.L, C.frame?.carry);
  if (check) chessPlayMod.chessCheckProps(b, r.L, owChessPieces(s.inside));
  r.chessExtra = b.n ? { batch: b, ver: ++C.ver } : null;
}
// THE MEN THEMSELVES (gl/room-chess-play.js chessMenProps), laid out again only when the position does, and hung on the
// room every frame, since a room made again is a new object. A room you've left keeps its men as the server last had them.
function owChessMen(s) {
  if (!chessLoaded()) return;
  const all = s.owMen || (s.owMen = new Map()), I = s.inside, r = I?.room;
  const lay = (zone, L, pieces, lifted) => {
    const sig = pieces.map((p) => (p.board?.board ? [p.id, p.board.board, !!p.board.turned, p.board.fallen, p.board.taken?.w, p.board.taken?.b].join() : '')).join('|');
    let m = all.get(zone);
    if (m && m.sig === sig && m.L === L) return;
    const batch = chessPlayMod.chessMenProps(L, pieces);
    all.set(zone, (m = { sig, L, lifted, pieces: I?.zone === zone ? I.pieces : pieces, x: batch ? { batch, ink: batch, menOff: true, ver: (s.owMenVer = (s.owMenVer || 0) + 1) } : null }));
  };
  if (r?.L && (all.has(I.zone) || (I.pieces || []).some((p) => p.board?.board))) lay(I.zone, r.L, owChessPieces(I), !!I.chessLifted);
  for (const [zone, m] of all) if (m.lifted && zone !== I?.zone) lay(zone, m.L, m.pieces, false);
  if (all.size) for (const q of s.interiors || []) { const m = all.get(q.zone); if (m) q.chessMenExtra = m.x; }
}
// The strip over the picture while you're sat in a game (room-chess-hud.js): the turn, the clock, the result, and the
// buttons. One layer kept on the view and hidden when there's no game of yours.
let chessHudMod = null;
function owChessStrip(s, now) {
  const I = s.inside;
  if (!s.owChessHud) {
    if (!chessPlayMod.chessAt(I?.pieces, I?.you)) return;
    if (!chessHudMod) { chessHudMod = import('./room-chess-hud.js').then((m) => { chessHudMod = m; }).catch((e) => { console.warn('[one-world] the chess strip would not load:', e?.message); }); return; }
    if (chessHudMod instanceof Promise) return;
    const layer = document.createElement('div');
    layer.className = 'ow-chess';
    s.root.appendChild(layer);
    s.owChessHud = chessHudMod.createChessHud({ host: layer, send: (c) => s.foot?.onMove(c), stand: () => { if (s.inside?.sat) owStand(s); }, view: () => footExtView(s), promote: (t) => s.owChess?.hand.promote(t),
      state: () => { const Q = s.inside, you = Q?.you; return { you, sat: !!Q?.sat, promo: !!s.owChess?.hand.promo, board: chessPlayMod.chessAt(Q?.pieces, you) }; } });
  }
  s.owChessHud.tick(performance.now());
}
// A HAND OF HOLD'EM ON THE ROOM'S CARD TABLE, as on the Stage: the cards, the chips and the deal posed every frame by the
// Stage's own gl/room-poker.js into a batch hung on the room ('pokerExtra'), and the table's controls over the picture
// by the Stage's own room-poker-hud.js, pinned to the felt through GLASS's lens (owProject). Your own two cards come out
// of the felt pane the server sends (freelookPokerPane). It decides nothing: every button is the typed verb. The view
// from the ceiling (the Stage's V) isn't here yet: V on foot is the camera behind you.
let pokerMods = null;
function owPokerStop(s) {
  const P = s.owPoker;
  if (!P) return;
  P.hud?.dispose(); P.layer.remove();
  if (P.room) P.room.pokerExtra = null;
  s.owPoker = null;
}
function owPokerTick(s, now) {
  const I = s.inside, r = I?.room;
  const live = !!r && (I.pieces || []).some((p) => p.board?.poker);
  if (s.owPoker && (!live || s.owPoker.room !== r)) owPokerStop(s);
  if (!live) return;
  if (!pokerMods) { pokerMods = Promise.all([import('./gl/room-poker.js'), import('./room-poker-hud.js')]).then((m) => { pokerMods = m; }).catch((e) => { console.warn('[one-world] the card table would not load:', e?.message); pokerMods = null; }); return; }
  if (pokerMods instanceof Promise) return;
  const [rp, hm] = pokerMods;
  if (!s.owPoker) {
    const layer = document.createElement('div');
    layer.className = 'ow-pk';
    s.root.appendChild(layer);
    const hud = hm.createPokerHud({ host: layer, overhead: true, send: (c) => s.foot?.onMove(c), project: (p, w, h) => owProject(s, p, w, h),
      state: () => ({ board: (s.inside?.pieces || []).find((q) => q.board?.poker)?.board || null, you: s.inside?.you, sat: !!s.inside?.sat, chair: s.inside?.sat?.piece ?? null }) });
    s.owPoker = { room: r, layer, hud, ver: 0 };
    if (s.owPokerMine !== undefined) { hud.mine = s.owPokerMine; s.owPokerMine = undefined; }
  }
  const P = s.owPoker, t = now / 1000, v = s.freeCam.view(), at = v ? roomUV(s, r, v.x, v.y) : null;
  const b = rp.pokerProps(createBatch(4096), r.L, I.pieces, { id: I.you, cards: P.hud.mine, peek: P.hud.peekK(t) }, t, at);
  r.pokerExtra = b.n ? { batch: b, ver: ++P.ver } : null;
  P.hud.bar();
  // ⚠ THE MOUSE IS FREE WHILE THE TABLE'S CONTROLS ARE UP, as at a chessboard (owChessTick): with the pointer locked
  // there was no cursor, so Call dealer, Deal in AI and every bet button were there and couldn't be pressed
  const free = P.hud.shown;
  if (free && document.pointerLockElement) { try { document.exitPointerLock(); } catch { /* already free */ } }
  if (free && !P.free) s.freeCam?.setMouseHeld?.(false);
  P.free = free;
  // THE TABLE FROM ABOVE (V, or the felt patch on the HUD): the HUD's own overhead shot, in the room's frame, put on
  // the street view's camera with its lens (owTakeCam, owLensView), and the seat's view back when it's let go
  const seat = I.sat ? owSeat(s, r) : null;
  // measured from the seat, never from where the camera is now: from overhead the eye is over the felt, and the shot
  // would sink onto it
  const from = P.home || seat;
  const top = seat ? P.hud.topCam(from.eye, from.yaw) : null;
  if (top) { if (!P.home) P.home = seat; owTakeCam(s, r, top, (c) => { I.pokerCam = c; }); }
  else if (P.home) { owTakeCam(s, r, P.home, () => {}); P.home = null; I.pokerCam = null; }
}
// WATER THAT MOVES, as on the Stage (plugins/bodily `room.plumbing`, on room_view and then `room_plumbing`): a
// running shower, the water in a toilet's bowl, a stream into it and a flush, posed by the Stage's own
// gl/room-plumbing.js into a batch hung on the room ('plumbExtra'), every frame while there's any, and a running
// shower's steam into a see-through one ('plumbGlass', drawn over the room writing no depth, as a lab's glassware is).
let plumbMod = null;
function owPlumbTick(s, now) {
  const I = s.inside, r = I?.room;
  if (s.owPlumbRoom && s.owPlumbRoom !== r) { s.owPlumbRoom.plumbExtra = null; s.owPlumbRoom.plumbGlass = null; s.owPlumbRoom = null; }
  if (!r || !I.plumb) { if (r) { r.plumbExtra = null; r.plumbGlass = null; } return; }
  if (!plumbMod) { plumbMod = import('./gl/room-plumbing.js').then((m) => { plumbMod = m; }).catch((e) => { console.warn('[one-world] the plumbing would not load:', e?.message); plumbMod = null; }); return; }
  if (plumbMod instanceof Promise) return;
  if (!plumbMod.plumbingLive(I.plumb)) { r.plumbExtra = null; r.plumbGlass = null; return; }
  const bodies = placePeople(r.L, I.people || [], I.you).map((q) => ({ id: q.p.id, at: q.at, yaw: q.yaw, pose: q.pose }));
  const v = s.freeCam.view(), at = v ? roomUV(s, r, v.x, v.y) : null;
  const you = at && I.you ? { id: I.you, at, yaw: 0 } : null;
  const steam = createBatch(2048), b = plumbMod.plumbingProps(createBatch(4096), r.L, I.plumb, bodies, you, now / 1000, Date.now(), steam);
  r.plumbExtra = b.n ? { batch: b, ver: (r.plumbExtra?.ver || 0) + 1 } : null;
  r.plumbGlass = steam.n ? { batch: steam, ver: (r.plumbGlass?.ver || 0) + 1, glass: true } : null;
  s.owPlumbRoom = r;
}
// ⚠ WHERE A CACHET'S KEYPAD IS, for whoever the room tells there's one (room_view `keypad`: the owner, or anybody in
// unowned space), as the Stage had it. The pad is small and dressed as the bar's own (gl/room-mesh.js drawCachetPad), so
// within a few steps a ring pulses on it, and the first time you see one the room says where it is. A guest in an owned
// room gets neither, so nothing here gives the cabinet away. One element kept and moved, never rewritten, or the pulse
// would start again every frame.
let padW = null;
function owPadTick(s) {
  const I = s.inside, r = I?.room, L = r?.L;
  let at = null;
  if (I?.keypad && L && !r.cookExtra && !s.warm) {
    if (!padW) { padW = import('./gl/world.js').then((m) => { padW = m; }).catch(() => { padW = null; }); }
    const v = !(padW instanceof Promise) && padW && s.freeCam.view(), eye = v ? roomUV(s, r, v.x, v.y) : null;
    const box = eye && s.root.getBoundingClientRect();
    let best = 4.5 * (L.spec?.unit === 'ft' ? FT_PER_M : 1);
    for (const q of eye ? L.stations || [] : []) {
      if (!q.pad) continue;
      const d = Math.hypot(q.u - eye[0], q.v - eye[1]);
      if (d > best || !roomSees(L, eye, [q.u, q.v])) continue;
      const P = roomPt(r.M, L.world(q.u, q.v, q.y)), w = padW.glInteriorProject(s.id, P[0] + r.gx - s.gx, P[1] + r.gy - s.gy, P[2]);
      if (!w || !(w.f > 0)) continue;
      const x = w.x * box.width, y = w.y * box.height;
      if (x < 8 || x > box.width - 8 || y < 8 || y > box.height - 8) continue;
      best = d; at = { x, y, q };
    }
  }
  let el = s.owPadEl;
  if (!at) { if (el) el.hidden = true; return; }
  if (!el || !el.isConnected) { el = s.owPadEl = document.createElement('span'); el.className = 'fl-padcue'; el.setAttribute('aria-hidden', 'true'); s.root.appendChild(el); }
  el.hidden = false;
  el.style.left = at.x.toFixed(0) + 'px'; el.style.top = at.y.toFixed(0) + 'px';
  // said once per cabinet on this device, the first time its pad's in view (the Stage's key, so a pad seen there counts)
  const key = 'rs-pad-seen:' + at.q.piece;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { return; }
  s.flash?.('The ' + (at.q.target || 'cabinet') + ' has a keypad: the little lit panel at its left end. Click it, or face it and press F.', 6000);
}
// A RESIDENT AT THE FRIDGE, as on the Stage: plugins/roomstage npc-life.js sends `open` (the piece's id) on whoever's
// at it, and its doors swing out for as long as they stand there. The room's mesh is built again without those doors
// (hideMesh `swinging`, off the thread) and they're swung on a batch hung on the room ('fridgeExtra'); shut again, the
// room goes back to its own mesh. Their hand on the door follows the hinge (oneworld-people.js FRIDGE_OPEN). Not while
// the kitchen or a MORPHEX pod has the room's mesh: those take it out of the mesh themselves.
const FRIDGE_SWINGS = new Set(['fridge', 'double', 'chest', 'column', 'wardrobe', 'cupboard', 'locker', 'crate']);
function owFridgeTick(s, now) {
  const I = s.inside, r = I?.room;
  let F = s.owFridge;
  if (F && F.room !== r) { F.room.fridgeExtra = null; if (!F.room.cookExtra && !F.room.morphExtra) F.room.hideMesh?.(null); F = s.owFridge = null; FRIDGE_OPEN.by = null; FRIDGE_OPEN.part = null; }
  if (!r || r.cookExtra || r.morphExtra) return;
  if (!F) {
    const p = (I.people || []).find((x) => x.open != null);
    const piece = p && (I.pieces || []).find((q) => String(q.id) === String(p.open));
    if (!piece || !FRIDGE_SWINGS.has(piece.form)) return;
    F = s.owFridge = { room: r, id: piece.id, by: p.id, k: 0, last: now };
    r.hideMesh?.([], null, piece.id);
  }
  const want = (I.people || []).some((x) => x.id === F.by && String(x.open) === String(F.id)) ? 1 : 0;
  const swing = r.swingNow?.();
  FRIDGE_OPEN.by = F.by; FRIDGE_OPEN.part = swing?.parts?.find((x) => !x.lid) || null;
  // till the mesh without its doors is in, the old one shows them shut, and they wait shut
  if (!swing) { if (!want) { r.hideMesh?.(null); s.owFridge = null; FRIDGE_OPEN.by = null; } return; }
  const dt = Math.max(0, Math.min(0.1, (now - F.last) / 1000));
  F.last = now;
  // out briskly, back a little slower, as a door is pushed shut
  const step = dt / (want ? 0.55 : 0.7);
  F.k = Math.abs(want - F.k) <= step ? want : F.k + Math.sign(want - F.k) * step;
  if (!want && F.k <= 0) { r.fridgeExtra = null; r.hideMesh?.(null); s.owFridge = null; FRIDGE_OPEN.by = null; FRIDGE_OPEN.part = null; return; }
  const b = swingBatch(createBatch(2048), swing, F.k);
  r.fridgeExtra = b.n ? { batch: b, ver: (r.fridgeExtra?.ver || 0) + 1 } : null;
}
// The water in the room you're walking changed (plugins/roomstage `room_plumbing`)
export function freelookPlumbing(msg) {
  const I = st?.inside;
  if (!I || (msg.zone !== I.zone && msg.zone !== I.room?.zone)) return false;
  I.plumb = msg.plumbing || null;
  return true;
}
// A SLOT MACHINE, WORKING: what plugins/slots says each machine last landed on (its piece's `board.slot`, and
// `room_board` on every pull), played out by gl/room-slots.js into a batch hung on the room ('slotExtra'): the lever, the
// reels, the meter, the coins and the bulbs, which chase whether anybody's playing or not, so it's posed while the room
// has a machine at all. The pull, each reel's stop and a win are sounded here (SLOT_SFX). It decides nothing: the pull
// is the card's typed verb and the server rolled before it sent.
let slotMod = null;
const SLOT_SFX = { pull: 'slots-lever', stop: 'slots-reel-stop', win: 'slots-coins', jackpot: 'slots-jackpot' };
function slotSound(id) { try { const def = window.SFXCatalog?.get(id); if (def) window.AudioEngine?.playSfx(def); } catch { /* no audio */ } }
function owSlotTick(s, now) {
  const I = s.inside, r = I?.room;
  if (s.owSlotRoom && s.owSlotRoom !== r) { s.owSlotRoom.slotExtra = null; s.owSlotRoom = null; }
  if (!r || !(r.L?.placed || []).some((p) => p.form === 'slots')) { if (r?.slotExtra) r.slotExtra = null; return; }
  if (!slotMod) { slotMod = import('./gl/room-slots.js').then((m) => { slotMod = m; }).catch((e) => { console.warn('[one-world] the slot machines would not load:', e?.message); slotMod = null; }); return; }
  if (slotMod instanceof Promise) return;
  const b = slotMod.slotProps(createBatch(8192), r.L, I.pieces || [], now / 1000);
  r.slotExtra = b.n ? { batch: b, ver: (r.slotExtra?.ver || 0) + 1 } : null;
  s.owSlotRoom = r;
  for (const beat of slotMod.slotBeats) {
    if (beat.pull) slotSound(SLOT_SFX.pull);
    if (beat.stop) slotSound(SLOT_SFX.stop);
    if (beat.win) slotSound(beat.jackpot ? SLOT_SFX.jackpot : SLOT_SFX.win);
  }
}
// A SHIP'S HELM IN HER BRIDGE (docs/systems-helm.md, room-helm.js): the wheel, the levers and the lamps are a live batch
// on the room ('helmExtra') and the five displays decals ('helmDecals', owDecals), working whether or not anybody's at
// them. `helm` puts you at the wheel: the server says so ('helm_wheel') and your eye goes to the console and stays on it
// while you look round, carried with the room as she turns and rolls. It's a telescope's kind of hold (owScope): the walk
// holds still, the keys are the helm's, and F, O or 1 lets go.
let helmMod = null, helmPlot = null, helmSoon = 0, shipPlant = null, shipMachines = null;
const CONSOLE_FORMS = ['shiphelm', 'helmwing', 'engineboard'];
/** How her engines are (`yacht_plant`), kept with the time it came so a machine warming through counts down. */
export function freelookShipPlant(msg) { shipPlant = { ...msg, at: performance.now() }; return !!st?.inside; }
/** `engine board`: to the board in this room, if there's one drawn. False when there isn't, and the words are the board. */
export function freelookEngineBoard() { if (!st?.foot || !st.inside?.room?.L?.placed?.some((p) => p.form === 'engineboard')) return false; st.helmWant = performance.now(); return true; }
const HELM_IN_MS = 380, HELM_PITCH = -0.2, HELM_SOON_MS = 20000;
export function freelookHelmPlot(msg) { helmPlot = msg; return !!st?.inside; }
// Your hands on the wheel, or off it: false when there's no room here to stand in, and the caller asks for the chase view
export function freelookHelmWheel(msg) {
  helmPlot = { ...helmPlot, ...msg };
  const s = st, S = s?.inside?.sat;
  helmSoon = 0;
  if (!msg.on) { if (s) s.helmWant = null; if (S?.helm) { S.helm.told = true; owStand(s); } return true; }
  if (!s?.foot || !s.inside?.room?.L?.placed?.some((p) => p.form === 'shiphelm' || p.form === 'helmwing')) { if (msg.soon) helmSoon = performance.now(); return !!msg.soon; }
  s.helmWant = performance.now();
  return true;
}
// THE WORKS (docs/proposals/blackdamp.md, works-live.js): the steam engine, the reels, the pens and the cloak set, turning in this
// room and any you can see from it. The server says when the plant stops and what the pens read; the rest is the page's.
let worksMod = null, works = null;
const worksMsg = {};   // { state, pens }: the last of each, kept for a room that isn't up yet
export function freelookWorks(msg) { if (msg.type === 'works_state') worksMsg.state = msg; else if (msg.type === 'dead_air') worksMsg.dead = !!msg.on; else worksMsg.pens = msg.pens; return !!st?.inside; }
function owWorksTick(s, now) {
  const rooms = s.interiors, r = s.inside?.room; if (!rooms?.length) return;
  if (!worksMod) {
    if (!rooms.some((q) => q.L?.spec?.cave || q.L?.placed?.some((p) => p.form === 'cloakset'))) return;
    worksMod = import('./works-live.js').then((m) => { worksMod = m; works = m.createWorks(); }).catch((e) => console.error('[works]', e?.message));
  }
  if (!works) return;
  works.tick(rooms, worksMsg, now);
  if (r) { r.worksGlows = works.surge(r); const v = s.freeCam.view(); if (v) works.hear(s, r, [s.gx + v.x, s.gy + v.y, v.z || 0], worksMsg, now); }
}
function owHelmTick(s, now) {
  const I = s.inside, r = I?.room, H0 = s.owHelm, p = r?.ship && r.L && r.M ? (r.L.placed || []).find((q) => CONSOLE_FORMS.includes(q.form)) : null;
  if (H0 && (H0.room !== r || !p)) {
    if (H0.room !== r) H0.room.helmExtra = null;
    if (!p || H0.ship !== r.ship || (p.form === 'engineboard') !== (H0.p.form === 'engineboard')) { H0.ui.close(); s.owHelm = null; }   // (a board's displays aren't a helm's)
  }
  const machinery = !p && r?.ship && (s.interiors || []).some((q) => q.ship && q.L?.placed?.some((x) => x.form === 'turbine' || x.form === 'genset' || x.form === 'shaftline'));
  if (!p && !machinery) { if (I) I.helmDecals = null; return; }
  if (!helmMod) { helmMod = Promise.all([import('./room-helm.js'), import('./gl/world.js'), import('../../../shared/helm-console.js'), import('./room-engines.js')]).then(([m, w, t, e]) => { helmMod = { m, w, t, e }; }).catch((e) => { console.warn('[one-world] the helm would not load:', e?.message); }); return; }
  if (helmMod instanceof Promise) return;
  // (her machinery's lamps and shafts, in this room and any you can see from it)
  (shipMachines ||= helmMod.e.createMachinery()).tick(s.interiors || [], shipPlant, now);
  if (!p) { I.helmDecals = null; return; }
  if (!s.owHelm) {
    const host = document.createElement('div'); host.className = 'ow-helm'; s.root.appendChild(host);
    const project = (q) => { const G = s.owHelm, R = G?.room; if (!R?.M) return null; const m = roomPt(R.M, R.L.world(...helmMod.t.helmAt(G.p, q))), a = helmMod.w.glInteriorProject(s.id, m[0] + R.gx - s.gx, m[1] + R.gy - s.gy, m[2]); return a && a.f > 0 ? a : null; };
    s.owHelm = { ship: r.ship, room: r, p, ui: (p.form === 'engineboard' ? helmMod.e.createEngineBoard : helmMod.m.createRoomHelm)({ ship: r.ship, host, project, send: (c) => s.foot?.onMove(c), raw: owRaw, leave: () => { if (s.inside?.sat?.helm) owStand(s); },
      sound: () => { import('./lazy-views.js').then((m) => m.telegraphBell()).catch(() => {}); } }) };
  }
  const H = s.owHelm; H.room = r; H.p = p;
  H.ui.place(r.L, p);
  if (helmSoon) { if (now - helmSoon < HELM_SOON_MS) s.helmWant = now; else s.foot.onMove('helm leave'); helmSoon = 0; }   // from the chase console, once the room's back
  if (s.helmWant) { s.helmWant = null; owHelmTake(s, r, p, now); }
  if (I.sat?.helm) owHelmHold(s, r, p, now); else if (H.ui.held) H.ui.letGo();
  H.ui.tick(now, { map: s.map, gx: s.gx, gy: s.gy, plot: helmPlot, plant: shipPlant });
  I.helmDecals = H.ui.decals;
  r.helmExtra = H.ui.batch ? { batch: H.ui.batch, ver: H.ui.ver } : null;
}
// a point of the console's own frame ([a, y, c]) on the map, tiles, with its height
const helmPt = (r, p, q) => { const m = roomPt(r.M, r.L.world(...helmMod.t.helmAt(p, q))); return [r.gx + m[0], r.gy + m[1], m[2]]; };
function owHelmTake(s, r, p, now) {
  const I = s.inside, v = s.freeCam.view();
  if (!v || I.sat?.helm) return;
  if (I.sat) owStand(s);
  I.held = null; s.extView = null;
  I.sat = { piece: p.id, z: 0, body: { x: 0, y: 0, z: 0, hd: 0, clip: 'idle' }, clip: 'idle', from: { x: s.gx + v.x, y: s.gy + v.y, yaw: v.yaw, pitch: v.pitch }, helm: { at: now, told: p.form === 'engineboard' } };   // (the server has nobody down as being at the board)
  s.owHelm.ui.take();
}
// Each frame at the wheel: your eye on the spot behind it, wherever the ship has it by now, eased there as you step up
function owHelmHold(s, r, p, now) {
  const S = s.inside.sat, T = helmMod.t.HELM, v = s.freeCam.view();
  if (!v) return;
  const eye = helmPt(r, p, [0, T.eye, T.stand]), foot = helmPt(r, p, [0, 0, T.stand + 0.1]), on = helmPt(r, p, [0, 0, -1]);
  Object.assign(S.body, { x: foot[0], y: foot[1], z: foot[2], hd: Math.atan2(on[1] - foot[1], on[0] - foot[0]) });
  const t = Math.min(1, (now - S.helm.at) / HELM_IN_MS), k = t * t * (3 - 2 * t);
  s.freeCam.rebase(S.from.x + (eye[0] - S.from.x) * k - (s.gx + v.x), S.from.y + (eye[1] - S.from.y) * k - (s.gy + v.y));
  S.z = eye[2];
  if (S.helm.aimed) return;
  // and square to the console, looking down at it and out over the top; after that it's yours to look about with
  const bow = Math.atan2(on[0] - foot[0], -(on[1] - foot[1])) * 180 / Math.PI;
  s.freeCam.aimAt(S.from.yaw + turnTo(S.from.yaw, bow) * k, S.from.pitch + (HELM_PITCH - S.from.pitch) * k);
  if (t >= 1) S.helm.aimed = true;
}
// A pull at a machine in the room you're walking in GLASS: the machine itself plays it out (owSlotTick), so the 2-D
// cabinet isn't opened over it. True when GLASS has the machine.
export function freelookSlotSpin(msg) {
  const I = st?.inside;
  return !!(I?.room && msg?.machineId && (I.room.L?.placed || []).some((p) => p.id === msg.machineId && p.form === 'slots'));
}
// Your own hole cards out of the felt the server sends (poker_update), while you're walking the table's room in GLASS:
// the room's state on the table carries nobody's. True when GLASS took it.
export function freelookPokerPane(html) {
  const s = st, I = s?.inside;
  if (!I || !(I.pieces || []).some((p) => p.board?.poker)) return false;
  // before the table's HUD is up the cards wait on the view, and owPokerTick hands them over
  import('./room-poker-hud.js').then((h) => { const c = h.pokerMineOfPane(html); if (s.owPoker) s.owPoker.hud.mine = c; else s.owPokerMine = c; }).catch(() => {});
  return true;
}
// Play poker, stood at the table: your held chair if you have one, else the first free one round it. ⚠ NO `join` AFTER
// IT: sitting in a game chair deals you in on the server (plugins/interactions maybeSitAtPoker, gametable.take_seat),
// and a join after it told you you were already at a table (tested twice, 2026-11-30, on a fresh login). A test that
// once found the seats empty after a sit was on a socket that had lost its login: every command was refused.
function owPokerPlay(s, table) {
  const I = s.inside, st2 = table?.board;
  if (!I || !st2) return;
  const i = st2.seats?.findIndex((q) => q && q.id === I.you) ?? -1;
  const ids = Object.entries(st2.chairs || {}).filter(([k]) => (i >= 0 ? +k === i : !st2.seats?.[+k])).map(([, id]) => id);
  const chair = ids.map((id) => pieceById(s, id)).find((p) => p && seatFor(I.room.L.seats, p.id, 'sit'));
  if (!chair) { s.flash?.('No free chair at the table.'); return; }
  owSit(s, chair, 'sit');
}
// A piece moved, added or taken in a room walked in GLASS: the building's rooms as the server sent them get the room's
// pieces as they stand now, and a version (room-interiors.js keys its mesh by it), and are made again, as the Stage
// builds its room again (room-stage.js roomPiece). What a vending machine shows isn't in the mesh (owVendTick), so
// a change only to that builds nothing. True when anything changed.
const pieceShape = (ps) => JSON.stringify((ps || []).map(({ vend: _v, ...p }) => p).sort((a, b) => String(a.id).localeCompare(String(b.id))));
function owRepiece(zone, pieces) {
  let hit = false;
  // the en-suite's pieces stay: the server sends them with the flat (roomstage buildingRoomsNear), and dropping them here
  // emptied the bathroom the first time anything in the flat moved
  // (a chess table's in the room you're in is only that it has a game on: its men aren't in the mesh, owChessMen. Next
  // door nobody draws them, so there they are)
  const bare = chessLoaded() && zone === st?.inside?.zone;
  const main = (pieces || []).map((p) => (bare && p.board?.board ? { ...p, board: { live: 1 } } : p)), shape = pieceShape(main);
  for (const b of sentInteriors.values()) for (const r of b.rooms || []) {
    if (r.zone !== zone || !r.pieces || pieceShape(r.pieces) === shape) continue;
    r.pieces = main; r.ver = (r.ver || 0) + 1; hit = true;
  }
  return hit;
}
// A point in a room's frame (L.world) on the street view's picture, in px of a `w` by `h` box over the canvas, or null
// behind the eye: through the room's matrix to the frame's tiles, then GLASS's own camera (gl/world.js).
let projW = null;
function owProject(s, p, w, h) {
  const r = s.inside?.room;
  // fetched for itself: it leaned on the thermostat's copy (envMods), which a room with no thermostat never loads
  if (!projW) projW = import('./gl/world.js').then((m) => { projW = m; }).catch(() => { projW = null; });
  if (!r || !projW?.glInteriorProject) return null;
  const q = roomPt(r.M, p), at = projW.glInteriorProject(s.id, q[0] + r.gx - s.gx, q[1] + r.gy - s.gy, q[2]);
  return at && at.f > 0 ? { x: at.x * w, y: at.y * h } : null;
}
let roomTvMod = null;
// THE PAINT ON THE WALLS (phase B): the room's tags (plugins/graffiti) and its sheets (plugins/posters), as decals by the
// Stage's own builders (room-tags.js tagDecals, room-sheets.js sheetRuns and sheetDecals), hung on the room entry for
// gl/interiors.js. Worked out again only when they change or the room does; a set whose join you've seen on the Stage
// is drawn joined (its `rs-joined` mark). The join itself, and the foil and glow, are the Stage's for now.
// THE CLONE HALL (phase F): its vats as the Stage has them. The sleepers posed in the room's own frame (room-vat-sleepers.js,
// figurePeople), the vat cycle (room-vatcycle.js) playing whoever comes down a tube to a release vat, and the monitors'
// screens (room-vitals.js), hung on the room's entry as 'vatLive' for gl/interiors.js, which runs the fluid and the
// machines by the Stage's own gl/room-vat.js and draws the sleepers by the street's close-up figure. Your own arrival
// takes the camera into the vat with you and stands you out of its front after, as on the Stage. Nothing here decides
// anything: the cue is the server's 'room_vat'.
let vatMods = null;
const owVatCues = [];   // a room_vat for a room you're not in yet, kept a few seconds (room-stage.js vatWaiting)
const OW_VAT_LAMPS = 10;
const hexRgb = (hex, d = [0.27, 0.88, 0.66]) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) return d; const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
// the goo between your eye and the room while you hang in a release vat (vat-goo-lens.js), loaded the first time
let gooLensFn = null;
function gooLensNow(goo) {
  if (gooLensFn) gooLensFn(goo);
  else if (goo && gooLensFn === null) { gooLensFn = false; import('./vat-goo-lens.js').then((m) => { gooLensFn = m.gooLens; }).catch(() => { gooLensFn = null; }); }
}
function owVatTick(s, now) {
  const I = s.inside, r = I?.room, vs = r?.vatsNow?.() || null, racks = !!r?.L?.placed?.some((p) => p.form === 'vatrack');
  if (!r || (!vs?.length && !racks)) {
    if (s.owVat) { if (s.owVat.room) { s.owVat.room.vatCam = false; s.owVat.room.vatLive = null; s.owVat.room.figLive = null; } s.owVat = null; }
    if (I) { I.vatHide = null; I.vatCam = null; I.vitalList = null; }
    if (s.vatView || s.vatBar) { s.vatView = null; vatBars(s, 0); }
    gooLensNow(null);
    return;
  }
  // off the pipe slide, the hall's built where your arrival will be drawn, the page (glass/foot-host.js roomPageWhy)
  r.vatSoon = !!owVatWait && !!vs?.length;
  if (!vatMods) {
    vatMods = Promise.all([import('./room-vatcycle.js'), import('./room-vat-sleepers.js'), import('./gl/room-people.js'), import('./figure-ahead.js'), import('./room-vitals.js'), import('../../../shared/player-figure.js')])
      .then(([c, sl, rp, fa, vi, pf]) => { vatMods = { c, sl, rp, fa, vi, pf }; }).catch((e) => { console.warn('[one-world] the vat hall would not load:', e?.message); vatMods = null; });
    return;
  }
  if (vatMods instanceof Promise) return;
  const { c, sl, rp, fa, vi, pf } = vatMods;
  if (!s.owVat || s.owVat.room !== r) {
    if (s.owVat?.room) s.owVat.room.vatLive = null;
    s.owVat = { room: r, cycle: s.owVat?.cycle || c.createVatCycle(), vitals: vi.createVitals(r.L) };
  }
  const V = s.owVat;
  const v = s.freeCam.view(), at = v ? roomUV(s, r, v.x, v.y) : null;
  // the monitors, ten pictures a second each (room-vitals.js), none you're behind
  V.vitals.tick(now, at ? r.L.world(at[0], at[1], 1.6) : null);
  I.vitalList = V.vitals.decals();
  if (!vs?.length) { r.vatLive = null; V.bodies = null; return; }
  // the cycle reads the Stage's state; this is what of it it reads
  const S = { L: r.L, mesh: { vats: vs, gantries: r.gantriesNow() }, walk: { at } };
  // (your arrival waits for the loading cover, or it played out behind it; the page paints meanwhile, as it will for the shot)
  const covered = preVeilUp('room-stage');
  if (covered && owVatCues.some((q) => q.msg.zone === I.zone)) r.vatSoon = true;
  for (let i = owVatCues.length - 1; i >= 0; i--) {
    const q = owVatCues[i];
    if (covered && q.msg.zone === I.zone) { q.at = Date.now(); continue; }
    if (Date.now() - q.at > 20000) { owVatCues.splice(i, 1); continue; }
    if (q.msg.zone === I.zone) { owVatCues.splice(i, 1); V.cycle.arrive(q.msg, I.you); }
  }
  const vc = V.cycle.frame(now, S), t = now / 1000;
  // your own arrival: the camera at your eyes in the vat, then stood just out of its front (room-vatcycle.js cam, stepOut).
  // It's shown from outside, you and NIGEL both in the picture (cam.shot, vatShotTick below), and comes in to your own
  // eyes as he sets you down
  const cam = v ? V.cycle.cam(now, S, {}) : null, shot = cam?.shot || null;
  r.vatCam = !!cam;   // (your own arrival keeps the page: foot-host.js roomPageWhy)
  const inHead = vatShotTick(s, r, now, cam);
  if (!V.cycle.busy) V.reasked = false;   // (asked again after the next print)
  // the sleepers, and anybody the cycle has coming down a tube. You're drawn under your eye, headless as first person
  // always is, once you're stood in the drained vat (cycle.selfShown): in the fluid the eye's deep in it and you aren't
  let coming = [];
  if (V.cycle.busy) {
    if (!s.packMsg) needPackLook(s);
    // (seen from outside, extSelf draws you; but not while the shot's still at your eyes in the fluid, coming out of the
    // ride: in the goo your head's out of it and the eye deep in it, so you'd be a body with no head under the lens)
    const meOn = !!cam && (shot ? !inHead || V.cycle.selfShown(now) : V.cycle.selfShown(now) && FP_BODY.on && !s.extView);
    const meM = meOn && s.packMsg && packMods ? s.packMsg : null;
    const me = meM ? [owVatSelf(s)] : [];
    // dressed: ask what you have on now, so the body the gantry hands back is wearing it. Keyed to the cycle's own
    // dressed beat (NIGEL's hello holds the cycle, so a fixed delay after the third-person shot asked while you were bare)
    // (with no gantry you've put it on yourself, before that beat: plugins/jail/arrival.js)
    if (!V.reasked && V.cycle.selfDressed(now, S.mesh.gantries?.length ? 900 : -250)) { V.reasked = true; s.foot.onMove('roompack'); }
    const people = [...(I.people || []).filter((p) => p.id !== I.you), ...me].map((p) => ({ id: p.id, sex: p.sex, sculpt: true, figure: p.figure || (p.look ? pf.playerFigure(p.look) : undefined) }));
    coming = V.cycle.bodies(people, S, now).filter((b) => Array.isArray(b.at));
    // you: stood FP_BODY.back behind your eye along the vat's front (as fpSelf stands you anywhere), on your feet under it
    // wherever the gantry carries the eye, and the head cut away
    if (meM) coming = coming.map((b) => {
      if (b.id !== I.you) return b;
      if (shot) return inHead ? { ...b, noHead: FP_BODY.cut } : b;   // from outside, stood where the cycle has you
      const f = cam.front, E = cam.eye, p = r.L.local([E[0] - f[0] * FP_BODY.back, E[1], E[2] - f[2] * FP_BODY.back]);
      // (the eye's size, not your own height: fpSelf. A body's own `height` beats its figure's.)
      return { ...b, at: [p[0], p[1]], lift: p[2] - 1.58, tagLift: p[2] - 1.58, noHead: FP_BODY.cut, height: 1.776 };
    });
  }
  I.vatHide = coming.length ? new Set(coming.map((b) => personToken(b.id))) : null;
  // posed with the room's other close-up figures (owFigTick), which hands the sleepers' capsules back to the fluid
  V.bodies = [...sl.vatSleepers(r.L, vs, t), ...coming];
  // their light: each vat's crown in its fluid's colour, nearest first, and the room's own lamps
  const eye = at ? r.L.world(at[0], at[1], 1.6) : null, d2 = (p) => (eye ? (p[0] - eye[0]) ** 2 + (p[2] - eye[2]) ** 2 : 0);
  const crowns = vs.filter((x) => x.h > 0.3 && x.state !== 'drained').map((x) => ({ p: [x.c[0], x.c[1] + x.h, x.c[2]], k: 0.45, c: hexRgb(x.fluid) }));
  crowns.sort((a, b) => d2(a.p) - d2(b.p));
  // (the room's lamps on the bodies by its dimmer's square, as on its walls: gl/interiors.js roomLamps)
  const lv = r.lampLevel ?? 1, lamps = [...crowns.slice(0, OW_VAT_LAMPS), ...(r.lampsNow?.() || []).map((l) => ({ p: l.p, k: (l.k ?? 1) * 0.6 * lv * lv }))];
  V.lamps = lamps;
  // (`gain`: a hall with its lamps down is lit harder by its vats, the Stage's own rule)
  const dim = Number(r.L.spec?.dim) || 0;
  r.vatLive = { scene: vc.scene, levels: vc.levels, bodies: r.vatLive?.bodies || [], gain: dim ? 1 + 1.6 * (1 - dim) : 1 };
  // your own arrival: the camera at your eyes in the vat, then stood just out of its front (room-vatcycle.js cam, stepOut)
  const toTiles = (p) => { const q = roomPt(r.M, p); return [r.gx + q[0], r.gy + q[1], q[2]]; };
  const bearingOf = (from, yaw) => { const a = toTiles(from), b = toTiles([from[0] + Math.sin(yaw), from[1], from[2] + Math.cos(yaw)]); return Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI; };
  if (cam) {
    const E = toTiles(cam.eye);
    s.freeCam.rebase(E[0] - (s.gx + v.x), E[1] - (s.gy + v.y));
    // YOUR OWN LOOK on top of where the cycle points you: what the mouse (or the keys) turned since the last frame is
    // kept as an offset, so you can look round the vat and up at the gantry; left alone 2.5 s, it eases back
    const Lk = (V.look ||= { dy: 0, dp: 0, at: 0, t: now, yaw: null, pitch: null });
    if (Lk.yaw != null) {
      const dy = ((v.yaw - Lk.yaw + 540) % 360) - 180, dp = (v.pitch || 0) - Lk.pitch;
      if (Math.abs(dy) > 1e-3 || Math.abs(dp) > 1e-4) { Lk.dy += dy; Lk.dp += dp; Lk.at = now; }
    }
    const dt = Math.min(0.1, Math.max(0, (now - Lk.t) / 1000)); Lk.t = now;
    if (shot) { Lk.dy = 0; Lk.dp = 0; }   // the shot's, not yours, till you're back in your eyes
    if (now - Lk.at > 2500) { const k = 1 - Math.exp(-dt * 1.2); Lk.dy -= Lk.dy * k; Lk.dp -= Lk.dp * k; }
    Lk.dy = Math.max(-170, Math.min(170, Lk.dy));
    s.freeCam.aimAt(bearingOf(cam.eye, cam.yaw) + Lk.dy, cam.pitch + Lk.dp);
    const a2 = s.freeCam.view(); Lk.yaw = a2.yaw; Lk.pitch = a2.pitch; Lk.dp = a2.pitch - cam.pitch;   // (what the clamp left of it)
    // the goo between your eye and the room, drawn with the camera as it's now aimed (vat-goo-lens.js)
    // and while the shot's still inside the vat (its pull out of your eyes after the pipe slide: room-vatcycle.js shotOf),
    // drawn with the shot's own camera, till it's out through the glass
    const sv = shot && s.vatView, inVat = !shot || (s.vatOff ?? 9) < (cam.goo?.wall || 0.5) - 0.04;
    const lensCam = sv ? { yaw: sv.yaw, pitch: sv.pitch, fov: sv.fov } : a2;
    gooLensNow(cam.goo && inVat ? { ...cam.goo, yaw: lensCam.yaw, pitch: lensCam.pitch, f: viewLatFocal(1000, { fovMul: lensCam.fov || 1 }) / 1000 } : null);
    I.vatCam = { z: E[2] };
  } else { if (I.vatCam) I.vatCam = null; V.look = null; gooLensNow(null); }
  const out = v ? V.cycle.stepOut(S, now) : null;
  if (out) {
    const W = r.L.world(out.at[0], out.at[1], 0), E = toTiles(W);
    s.freeCam.rebase(E[0] - (s.gx + v.x), E[1] - (s.gy + v.y));
    s.freeCam.aimAt(bearingOf(W, out.yaw), 0);
  }
}
// you as the vat hall draws you, dressed from the Pack's rows (needs s.packMsg and packMods)
function owVatSelf(s) {
  const m = s.packMsg, sex = m.sex === 'female' ? 'female' : 'male', base = packMods.playerFigure(m.look || {}) || {};
  return { id: s.inside.you, sex, sculpt: true, figure: { ...base, ...packMods.figureWorn(m.items || [], { sex, skin: base.skin || null }) } };
}
// THE WAKE WAITS FOR YOUR BODY (plugins/prologue VAT_WAIT). Off the pipe slide the server holds the vat's cue, and with
// it NIGEL's hello and the text, till this says `vatready`: the vat hall is in, its gantry with it, the close-up figures
// can draw, and your own figure is built as the arrival first shows it (bare: room-vatcycle.js vatBare), asked for
// first in the queue. It all builds under the ride (its 'thin' paints), so mostly it's said long before the slide ends.
// When it isn't, or the slide was skipped, a loading card under the ride covers the hall till your arrival starts, so
// the third-person shot never opens on a hall with no you in it. The server goes without it after 12 s; the card gives
// up a little after that.
// The ride holds at its end for the promise this hands it (pipe-slide.js msg.until), settled once your arrival's on
// screen or the wait's given up, and dissolves into the hall's first shot. The hall's built on the page (r.vatSoon,
// glass/foot-host.js roomPageWhy) while you wait: the arrival is the page's, and built on the street's worker it had to
// be built all over again on the page when it began, which was the wait, and the empty hall under NIGEL's film.
let owVatWait = null;   // { t0, ms, sent, card, done }
const OW_VAT_WAIT_MS = 15000;   // past the slide's end
export function freelookVatPending(msg) {
  owVatWait?.card?.remove();
  owVatWait?.done?.();
  let done = null;
  const until = new Promise((res) => { done = res; });
  owVatWait = { t0: performance.now(), ms: Math.max(2000, Number(msg?.ms) || 24000), sent: false, card: null, done };
  return until;
}
function owVatReady(s) {
  const I = s.inside, r = I?.room;
  if (!r || !I.you || !r.vatsNow?.()?.length || !r.gantriesNow?.()?.length) return false;
  if (!vatMods || vatMods instanceof Promise || !figMods || figMods instanceof Promise) return false;   // (owVatTick, owFigTick load them)
  needPackLook(s);
  if (!s.packMsg || !packMods || !figMods.gw.glRoomFiguresReady(s.id)) return false;
  const me = owVatSelf(s);
  return vatMods.rp.figureLooks({ ...me, figure: vatMods.c.vatBare(me.figure) }).every((k) => vatMods.fa.figureAhead(k, true));
}
function owVatReadyTick(s, now) {
  const W = owVatWait;
  if (!W) return;
  const end = W.t0 + W.ms;
  const ride = document.querySelector('.ps-overlay'), rideNear = !ride || ride.dataset.near === '1' || ride.classList.contains('ps-out');
  if (!W.sent && rideNear && owVatReady(s)) { W.sent = true; import('../net.js').then((n) => n.sendCmdSilent('vatready')).catch(() => {}); }
  // in: the cycle has your arrival (owVatTick) and the shot's been drawn a few frames. Its first is the page taking the
  // room off the street's worker (your arrival keeps the page: glass/foot-host.js roomPageWhy), seconds on a slow
  // machine, so the card lifting on it faded onto a still
  if (s.inside?.room?.vatCam) W.drawn = (W.drawn || 0) + 1;
  const arrived = W.drawn >= 3;
  if (arrived || now > end + OW_VAT_WAIT_MS || !s.foot) {
    const c = W.card;
    if (c) { c.style.opacity = '0'; setTimeout(() => c.remove(), 600); }
    owVatWait = null;
    W.done?.();
    return;
  }
  // only once the ride's gone and you still can't be drawn: it holds for your arrival (pipe-slide.js msg.until), so this
  // is for a ride skipped with Esc, or one that gave up waiting (no ride after 3 s: it never came)
  const ov = document.querySelector('.ps-overlay');
  if (!W.card && (ov ? ov.classList.contains('ps-out') && !ov.classList.contains('ps-dissolve') : now - W.t0 > 3000)) {
    const c = W.card = document.createElement('div');
    c.className = 'fl-vatwait'; c.setAttribute('aria-hidden', 'true');
    c.innerHTML = '<div class="fl-loading"></div><span>LOADING</span>';
    document.body.appendChild(c);
  }
}
// THE ARRIVAL FROM OUTSIDE (room-vatcycle.js shotOf): its camera in GLASS's tiles, as a scene's is (owSceneTick), in the
// letterbox. Coming in to your eyes it runs from where it stands to where you look from, so the hand-back has no cut.
// True while it's close enough to be inside your head.
function vatShotTick(s, r, now, cam) {
  const sh = cam?.shot, v = sh && s.freeCam.view();
  vatBars(s, sh ? Math.min(1, sh.k * 1.6) : 0);
  if (!v) { s.vatView = null; return false; }
  const W = window.innerWidth || 1280, H = window.innerHeight || 720, k = sh.k;
  const far = [cam.eye[0] + Math.sin(cam.yaw) * Math.cos(cam.pitch) * 3, cam.eye[1] + Math.sin(cam.pitch) * 3, cam.eye[2] + Math.cos(cam.yaw) * Math.cos(cam.pitch) * 3];
  const mixed = (p, q) => p.map((x, i) => x + (q[i] - x) * k);
  const eye = mixed(cam.eye, sh.eye), E = roomPt(r.M, eye), T = roomPt(r.M, mixed(far, sh.look));
  const dx = T[0] - E[0], dy = T[1] - E[1], dz = T[2] - E[2];
  const lens = ((H / 2) / Math.tan(sh.fov * Math.PI / 360)) / viewLatFocal(W, { fovMul: 1 });
  s.vatView = { ...v, x: r.gx + E[0] - s.gx, y: r.gy + E[1] - s.gy, z: E[2], yaw: Math.atan2(dx, -dy) * 180 / Math.PI, pitch: Math.atan2(dz, Math.hypot(dx, dy)), roll: 0, fov: (v.fov || 1) + (lens - (v.fov || 1)) * k };
  s.vatOff = Math.hypot(eye[0] - cam.eye[0], eye[1] - cam.eye[1], eye[2] - cam.eye[2]);   // (how far out of your eyes: the goo lens)
  return s.vatOff < 0.75;
}
function vatBars(s, k) {
  if (!(k > 0.01)) { if (s.vatBar) { s.vatBar.forEach((b) => b.remove()); s.vatBar = null; } return; }
  if (!s.vatBar) s.vatBar = ['top', 'bottom'].map((e) => { const b = document.createElement('div'); b.setAttribute('aria-hidden', 'true'); b.style.cssText = 'position:absolute;left:0;right:0;' + e + ':0;background:#000;z-index:39;pointer-events:none'; s.root?.appendChild(b); return b; });
  for (const b of s.vatBar) b.style.height = (k * 7).toFixed(2) + 'vh';
}
// WHERE A FRESH PRINT IS STOOD. In the room with the release vats, put there by anything but your own feet (off the
// pipe, dead and printed again, a login, the room button), you're out in front of a release vat: the one the server has
// you at (plugins/roomstage vat.emerging) when it says, else the first. Never inside the street door, which is where
// every other room stands you.
function owVatSpot(room, msg) {
  const L = room.L, vats = (L.placed || []).filter((p) => p.form === 'vat' && p.state === 'release');
  if (!vats.length) return null;
  const me = (msg.people || []).find((p) => p.id === msg.you), out = vats.map((p) => { const [fu, fv] = facing(p.turn); return { p, at: [p.u + fu, p.v + fv], fu, fv }; });
  const mine = Array.isArray(me?.at) && out.find((q) => Math.hypot(q.at[0] - me.at[0], q.at[1] - me.at[1]) < 0.5), o = mine || out[0];
  const A = L.world(o.p.u, o.p.v, 0), B = L.world(o.at[0], o.at[1], 0);
  return { at: o.at, yaw: Math.atan2(B[0] - A[0], B[2] - A[2]), mine: !!mine };
}
// PUT DOWN ON AN OPEN PAD (plugins/flight ontoOpenPad): you've climbed out of the aircraft on this room's stand, so
// you're stood beside her, on the side with more floor, looking the way you'd walk off: at the lift, or out from her.
const OW_BESIDE_M = 0.75;
function owBesideSpot(room, msg) {
  const S = msg.beside && room.L.spec.stand, b = S?.box;
  if (!b) return null;
  const hu = room.L.spec.w / 2, left = b[0] + hu >= hu - b[1], at = [left ? b[0] - OW_BESIDE_M : b[1] + OW_BESIDE_M, (b[2] + b[3]) / 2];
  const lift = (room.L.spec.openings || []).find((q) => q.lift), mid = lift && (lift.a + lift.b) / 2;
  const cls = msg.vehicles?.lift?.look?.cls, hw = isHoverBike(cls) ? 0.5 : isHoverCraft(cls) ? 1.1 : 1.5;
  // (a bike or a hover car is a small thing on a pad built for an airliner: you're by her side, in reach of H, not at the circle's edge)
  if (isHoverCraft(cls) && (S.face === 'front' || S.face === 'back')) at[0] = (b[0] + b[1]) / 2 + (left ? -1 : 1) * (hw + OW_BESIDE_M + 0.3);
  if (S.from === 'deck') {
    const [fu, fv] = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] }[S.face], go = (f, r) => [S.at[0] + fu * f - fv * r, S.at[1] + fv * f + fu * r];
    const on = go(-1.2, hw + OW_BESIDE_M + 0.3), A = room.L.world(...on, 0), B = room.L.world(...go(4.5, -0.8), 0);
    return { at: on, yaw: Math.atan2(B[0] - A[0], B[2] - A[2]) };
  }
  const to = !lift ? [at[0] + (left ? -1 : 1), at[1]] : lift.wall === 'back' ? [mid, room.L.spec.d] : lift.wall === 'front' ? [mid, 0] : [lift.wall === 'left' ? -hu : hu, mid];
  const A = room.L.world(at[0], at[1], 0), B = room.L.world(to[0], to[1], 0);
  return { at, yaw: Math.atan2(B[0] - A[0], B[2] - A[2]) };
}
// THE ROOM'S CLOSE-UP FIGURES: whoever the street's crowd body can't draw, posed in the room's own frame by the Stage's
// figurePeople and drawn by the street's close-up figure (gl/interiors.js liveDraw, gl/street-hd.js drawRoom): the people
// lying down (oneworld-people.js lyingBodies) and the vat hall's sleepers and arrivals (owVatTick). Each waits for its
// figure to be built by the worker (figure-ahead.js), as on the Stage, and isn't drawn till then. Hung on the room as
// 'figLive'; a sleeper's capsules go back to the vat's fluid.
let figMods = null, owUndo = null;
// SOMEBODY CHANGING. When a person's clothes change while you watch (a player's wear/remove/undress, an NPC's change of
// clothes), they play a clip for it and the figure keeps the old clothes till the clip's hands have them on or off
// (RELEASE), rather than swapping in a frame. The first sight of somebody never plays it: that's what they had on.
const owChange = new Map();   // id -> { sig, figure, wear, t0, clip }
const CHANGE_OFF = 'unCoat', CHANGE_ON = 'redress';
const clothesCount = (fig, wear) => { let n = 0; for (const v of Object.values(fig || {})) if (v && typeof v !== 'number') n++; for (const v of Object.values(wear || {})) if (v) n++; return n; };
function owChanging(b, now, clipDur) {
  if (b.id == null) return null;
  const sig = JSON.stringify(b.figure || null) + '|' + JSON.stringify(b.wear || null);
  const c = owChange.get(b.id);
  if (!c) { owChange.set(b.id, { sig, figure: b.figure, wear: b.wear, t0: -1e9 }); return null; }
  if (c.sig !== sig) {
    // no clip while walking, sitting or already undressing on a tip: the clothes just change
    const play = b.pose === 'stand' && b.clip !== 'walk' && !(b.undress?.off > 0);
    const off = clothesCount(b.figure, b.wear) < clothesCount(c.figure, c.wear);
    owChange.set(b.id, { sig, figure: b.figure, wear: b.wear, old: { figure: c.figure, wear: c.wear }, t0: play ? now : -1e9, clip: off ? CHANGE_OFF : CHANGE_ON });
    if (owChange.size > 400) owChange.delete(owChange.keys().next().value);
    return owChanging(b, now, clipDur);
  }
  const k = (now - c.t0) / (clipDur(c.clip) * 1000);
  if (!(k >= 0 && k < 1)) return null;
  const rel = RELEASE[c.clip] ?? 0.6;
  return { clip: c.clip, phase: Math.min(0.999, k), ...(k < rel && c.old ? { figure: c.old.figure, wear: c.old.wear } : {}) };
}
// ITS FURNITURE WHILE YOU'RE ON SOMETHING (room-warp.js, docs/proposals/altered-states.md): which pieces have changed this
// frame. Loaded the first time there's anything in your blood, and nothing at all while there isn't.
let warpMod = null;
function owWarpTick(s, now) {
  const r = s.inside?.room, a = alteredNow();
  if (s.owWarpRoom && s.owWarpRoom !== r) { warpMod.warpClear?.(s.owWarpRoom); s.owWarpRoom = null; }
  if (!r || (!a && !s.owWarpRoom && !globalThis.__warpLab)) return;
  if (!warpMod) { warpMod = {}; import('./room-warp.js').then((m) => { warpMod = m; }, (e) => console.warn('[one-world] the furniture would not change:', e?.message)); }
  const eye = warpMod.warpTick && owEyeInRoom(s, r);
  if (!eye) return;
  // (people as they were drawn last frame, and you)
  const taken = (r.figSend?.shown || []).map((b) => b.at).filter(Boolean), me = r.L.local(eye);
  s.owWarpRoom = warpMod.warpTick(r, { a, now, eye, view: s.freeCam.view(), taken: [...taken, me], sat: s.inside.sat?.piece ?? null, reduced: prefersReducedMotion() }) ? r : null;
}
// The chairs drawn out from their tables (room-chairs.js), as the rows the room's shaders move them by. A new object only
// when one has moved, since that's what sends it to the street's worker (glass/foot-host.js ROOM_LIVE)
function owChairs(r, now) {
  const out = figMods && !(figMods instanceof Promise) ? chairsOut(r.L, now) : null;
  if (!out?.length) { if (r.slideLive) r.slideLive = null; return; }
  const rows = chairRows(r.L, out, figMods.rc.pieceNo), key = rows.map((c) => [c.no, c.dx.toFixed(4), c.dz.toFixed(4), c.turn.toFixed(4)].join()).join(' ');
  if (r.slideLive?.key !== key) r.slideLive = { ...figMods.sg.slideRows(rows), key };
}
function owFigTick(s, now) {
  const I = s.inside, r = I?.room;
  if (!r) return;
  // the room you've just left keeps its last frame of people otherwise, and gl/interiors.js draws the first room
  // that has any: walking from the In Between into the Lattice, the attendant stood there whole, then printed in
  if (s.owFigRoom && s.owFigRoom !== r) { s.owFigRoom.figLive = null; s.owFigRoom.figSend = null; s.owFigRoom.heldExtra = null; s.owFigRoom.slideLive = null; }
  s.owFigRoom = r;
  const lying = lyingBodies(r.L, I.people, I.you, I.walks, now, I.routes), vat = s.owVat?.room === r ? s.owVat : null;
  // (`turn` false: the podium turns you as a turntable does, so your feet don't step round: actor-turn.js)
  const me0 = s.owMorph?.room === r && s.owMorph.ui?.on ? s.owMorph.ui.self(now, { whole: !!s.extView }) : null, me = me0 ? { ...me0, turn: false } : null;
  // and whoever's drawn close up standing (the In Between's attendant), watching you: your eye in the room's frame
  { const pm = (r.L.placed || []).find((p) => p.form === 'pipe_mouth'); pipeMouthTick(pm ? r.L.world(pm.u, pm.v, 0) : null, owEyeInRoom(s, r)); } pipeGooTick(r, now);
  // and the Collapse's pipe from the Broadcast next door, so the goo is already dripping when its door opens
  if (r.L?.spec?.void) for (const q of s.interiors || []) if (q !== r && q.L?.spec?.void && q.L.placed?.some((p) => p.form === 'pipe_mouth')) pipeGooTick(q, now);
  collapseTick(r, now, owEyeInRoom(s, r)); gearPodTick(r, now); tvSmokeTick(r, now);
  { const e = owEyeInRoom(s, r); s.archLook = r.headAt && r.headLook > 0 && e ? { p: roomPt(r.M, r.headAt), e: roomPt(r.M, e), k: r.headLook } : null; }
  const eyeR = owEyeInRoom(s, r), close = closeupBodies(r.L, escortStepBack(I.people, now), I.you, I.walks, now, I.routes).map((b) => owFigCues({ ...b, ...(b.figure?.stalks ? { wake: cineWakeOf(s, r, now), lean: arrivalLean(s, r, now), quip: arrivalQuip(now), joy: arrivalJoy(now), ...arrivalClip(s, r, now) } : {}), ...(s.owChess?.frame?.reach.get(b.id) ? { reach: s.owChess.frame.reach.get(b.id) } : {}), ...(eyeR ? { watch: owChessWatch(s, r, b, now) || eyeR, watchHold: true } : {}), ...(b.figure?.stalks ? arrivalPoint(s, r, now) : {}), ...(b.figure?.stalks ? latticeReact(s, r, now) : {}), ...(b.figure?.stalks ? attFxNow(now) : {}), ...(b.figure?.stalks ? (() => { const y = owAttLinger(s, r, b, eyeR, now); return y == null ? {} : { yaw: y }; })() : {}) }, now));
  // and everybody else standing, sitting or walking (oneworld-people.js roomBodies), but whoever the vat has coming down a tube
  // (whoever you're talking to turns to face you: your spot in the room's frame, off the eye)
  const faceAt = I.talkWho && eyeR && r.L.local ? r.L.local(eyeR) : null;
  owStairSync(s, now);
  // (and whoever's through an open lift doorway from you)
  const folk = ROOM_FIGURES.on && s.peek?.size ? owLiftFolk(s, r, now) : null;
  const crowd = ROOM_FIGURES.on ? roomBodies(r.L, I.people, I.you, I.walks, now, I.routes, faceAt ? { name: I.talkWho, at: faceAt } : null).filter((b) => !I.vatHide?.has(personToken(b.id)) && !folk?.first.has(b.id)) : [];
  if (folk) crowd.push(...folk.bodies);
  // (a facing is in the room's own frame, so for a moment after you step through a door nobody turns to it on their feet)
  if (s.owFigIn?.room !== r) s.owFigIn = { room: r, at: now };
  if (now - s.owFigIn.at < 250) for (const b of crowd) b.snap = true;
  owChairs(r, now);
  let want = [...lying, ...close, ...crowd, ...(vat?.bodies || []), ...(me ? [me] : [])];
  // the tattoo chair's artist at work on you (room-tattoo.js cast)
  if (me && s.owMorph.ui.cast) want = want.map((b) => (b === me ? b : s.owMorph.ui.cast(b, now)));
  if (!want.length) { r.figLive = null; r.figSend = null; r.heldExtra = null; I.figTok = null; return; }
  if (!figMods) { figMods = Promise.all([import('./gl/room-people.js'), import('./figure-ahead.js'), import('./room-vat-sleepers.js'), import('./gl/room-held.js'), import('./gl/ballpark-mesh.js'), import('./gl/world.js'), import('./gl/room-tips.js'), import('./gl/slide-glsl.js'), import('./gl/room-chunk.js')]).then(([rp, fa, sl, rh, bm, gw, rt, sg, rc]) => { figMods = { rp, fa, sl, rh, bm, gw, rt, sg, rc }; }).catch((e) => { console.warn('[one-world] the close-up figures would not load:', e?.message); figMods = null; }); return; }
  if (figMods instanceof Promise) return;
  const { rp, fa, sl, rh, bm, gw, rt } = figMods, t = now / 1000;
  owTipsFor = s;
  owUndo ??= createUndressing(rp.clipDur);
  // the crowd's people as the Stage's bodiesNow dresses them: their order's dress, the mouth moving to the line being
  // voiced (oneworld-speech.js mouthOf) and the talk clip while it's up, stood still
  const sp = owSpeech && owSpeech !== 'loading' ? owSpeech : null, crowdSet = new Set(crowd);
  const looked = want.map((b) => {
    if (!crowdSet.has(b)) return b;
    const { order, name, undress, fav, tipBy, clipAge, ...q } = b, m = sp?.mouthOf(name), once = clipAge != null && q.clip !== 'walk';
    // (a clip played once from when the server started it, a throw or a hand held out, isn't talked over)
    const talk = !once && q.pose === 'stand' && q.clip !== 'walk' && sp?.talking(name, now);
    if (once) q.phase = Math.min(0.999, clipAge / rp.clipDur(q.clip));
    // a garment coming off in the hands, as the Stage plays it (client/shared/undress.js), and what's off once it is
    const ud = owUndo.step({ id: b.id, undress }, q.pose, q.clip, now);
    // eye contact: whoever's saying a line looks at who it's said to (your eye, for 'you'), and they look back
    // (oneworld-speech.js toOf and speakerTo, off the line's "says to ...")
    const to = sp?.toOf(name, now), by = !to && sp ? sp.speakerTo(name, now) : null;
    const eyeTo = /^you$/i.test(to || '') ? eyeR : to ? owHeadOf(r.L, crowd, to) : by ? owHeadOf(r.L, crowd, by) : null;
    // a player making their move at a board: their hand on the man (once they're down in the chair and in to the table)
    const chess = b.settle || b.tabled ? null : s.owChess?.frame?.reach.get(b.id);
    // sat at a board they're playing on: at you or down at the men (owChessWatch), once they're down in the chair
    const plays = closeupAlso.has(b.id) && b.pose === 'sit' && !b.settle && !b.tabled && !!eyeR;
    return { ...q, dress: rp.dressOf(order), ...(chess ? { reach: chess } : {}), ...(m ? { mouth: m } : {}), ...(talk ? { clip: 'talk' } : {}), ...(eyeTo ? { watch: eyeTo, watchHold: true } : plays ? { watch: owChessWatch(s, r, b, now) || eyeR, watchHold: true } : {}), ...(ud ? ud : {}), ...owUndo.of({ id: b.id, undress }), ...(owChanging(b, now, rp.clipDur) || {}),
      // a dancer playing to you looks at your own eye (plugins/roomstage `fav`)
      ...(tipBy === I.you && eyeR ? { watch: eyeR, watchHold: true } : fav?.id === I.you && eyeR ? { watch: eyeR, watchHold: fav.k >= 0.3 } : fav?.k >= 0.5 && q.watch ? { watchHold: true } : {}), crowd: true };
  });
  if (I.hops?.size) looked.forEach((b, i) => { looked[i] = owHopBody(I, r.L, b, now); });
  // a scene's cast where it has them, in its acts and faces (room-scene.js), over the talk clip the line gave them
  const sc = s.sceneNow;
  // and whose turn it is, in a fight in the room (owTurns): after the crowd's dressing, which knows its bodies by identity
  const acted = owHits(s, r, owTurns(s, sc ? looked.map((b) => { const pt = sc.bodies.get(b.id); return pt ? { ...b, ...pt } : b; }) : looked), now);
  // your own body, first in the queue, and while a change of it builds (dressed by the vat's gantry, say) the last one
  // that was built, so you don't drop out of the picture for the frames it takes
  const bodies = acted.map((b) => {
    if (b.id == null || b.id !== I.you) return b;
    const own = { figure: b.figure, wear: b.wear, dress: b.dress, sex: b.sex, sculpt: b.sculpt };
    if (rp.figureLooks(b).every((k) => fa.figureAhead(k, true))) { s.owSelfBuilt = own; return b; }
    return s.owSelfBuilt ? { ...b, ...s.owSelfBuilt } : b;
  }).filter((b) => rp.figureLooks(b).every((k) => fa.figureAhead(k)));
  // not printed yet (wake 0): built and waited on like anyone (so the print can start, below), but left out of the
  // draw altogether, so no path that misses the print front shows him whole first; only the print brings him in
  // (the In Between's attendant walking into the Lattice, David 2026-12-01)
  // an escort is out of the draw by default, not hidden once seen: he's in only once this room's print has started
  // (owReprint.t0), so no frame before it, from any path, can have him whole (David, 2026-12-01: "you can't hide him
  // fast enough")
  const escIds = new Set((I.people || []).filter((p) => p.escort).map((p) => p.id));
  const printing = s.owReprint && s.owReprint.zone === I.zone && s.owReprint.t0 != null;
  const shown = bodies.filter((b) => !(b.wake != null && b.wake <= 0) && (printing || !escIds.has(b.id)));
  const by = { hour: Number.isFinite(s.hour) ? s.hour : 12, now: Date.now(), eye: eyeR || null };
  const recs = rp.roomFigRecs(r.L, shown, t, by);
  // (an escort with `near`, flags.room.escort.near: not printed as you come in, but once you've come within that many
  // metres of his spot, as he first was in the In Between: the Lattice, David 2026-12-01)
  const escNear = (I.people || []).find((p) => p.escort && p.near > 0 && Array.isArray(p.at));
  const nearOk = !escNear || (() => { const e = owEyeInRoom(s, r), q = r.L.world(escNear.at[0], escNear.at[1], 0); return !!e && Math.hypot(e[0] - q[0], e[2] - q[2]) <= escNear.near; })();
  if (s.owReprint && nearOk && bodies.some((b) => b.figure?.stalks) && gw.glRoomFiguresReady(s.id)) owReprintGo(s, now);
  // the street's crowd body stands in for whoever's figure isn't built yet, and only them (owCrowd); and for everybody
  // while the close-up layer can't draw at all (still linking its programs), or a busy room stood empty meanwhile
  const lit = gw.glRoomFiguresReady(s.id);
  // (everybody drawn close up, not only the crowd's own: a body in the crowd's list too was drawn twice)
  I.figTok = new Set(rp.drawnClose(bodies, lit).filter((b) => b.id != null).map((b) => personToken(b.id)));
  // a body drawn as a wireframe of light (the podium's you: room-podium.js), solid above the line its laser has reached
  // (and seen from inside it, its head cut away above the neck, as your first-person body's is: gl/figure-hd.js uNoHead)
  // mirror chrome (flags.figure.chrome): what it reflects (gl/figure-hd.js uChrome), you as you stood a moment ago
  // and the mirror's own pass (gl/interiors.js chromePass): the room's people but him, and you as you stood then
  let chromeX = null;
  if (bodies.some((b) => b.figure?.chrome)) {
    const C = owChromeScene(s, r, eyeR, now); recs.forEach((q, i) => { if (q && shown[i].figure?.chrome) q.chrome = C; });
    const ci = shown.findIndex((b) => b.figure?.chrome), me2 = ci >= 0 ? owChromeSelf(s, r, rp, fa, t) : null;
    if (me2 && shown[ci].at) chromeX = { p: r.L.world(shown[ci].at[0], shown[ci].at[1], 1.25), recs: [...recs.filter((q, i) => q && !shown[i].figure?.chrome && !shown[i].noHead), me2], scene: C };
  }
  if (r.vatLive) r.vatLive.bodies = recs.map((q, i) => (shown[i].vat != null ? { id: shown[i].vat, ...sl.sleeperCapsules(q.rows) } : null)).filter(Boolean);
  // their light: the room's own lamps, and in the vat hall each vat's crown first
  // (a club's lamps play its show (gl/club-show.js), so a dancer flashes with the strobe and dims with the rig, and its
  // dark is the room's wine red, lifted with the house lights, not the grey of a lit room)
  const showT = showClock(), clubR = !vat && (r.lampsNow?.() || []).some((l) => l.fx?.show);
  const lamps = vat?.lamps || [...(r.lampsNow?.() || []).map((l) => ({ p: l.p, k: (l.k ?? 1) * 0.6 * (l.fx?.show ? showGain(l.fx.show, showT, l.fx.bpm) : 1) })), ...(folk?.lamps || [])];
  const hl = clubR ? clubHouseLevel() : 0, figAmb = !r.lamp ? null : clubR ? CLUB_DARK.tint.map((c) => CLUB_DARK.amb * 1.2 * c * (1 - hl) + 0.1 * hl) : [0.1, 0.1, 0.11];
  // (till the layer's own programs are in, only whoever the crowd has no body for is sent: a vat's sleeper, you, NIGEL.
  // They're drawn by the figure's plain stand-in, gl/figure-hd.js QUICK_FS)
  const live = lit ? recs : recs.filter((q, i) => q && !shown[i].crowd);
  r.figLive = live.length ? { recs: live, lamps, amb: figAmb, chrome: chromeX } : null;
  // the same people as data, for the street's worker to pose and draw on its own copy of the room (glass/foot-worker.js
  // roomFigs): who, at what time, in what light. A mirror's chrome pass isn't carried, so a room
  // with one says so (`page`) and stays with the page (glass/foot-host.js)
  r.figSend = recs.length ? { shown, t, by, lamps, amb: figAmb, page: chromeX ? 'chrome' : null } : null;
  // what's in their hands that the figure doesn't draw (a barbell on a press bench: gl/room-held.js), built every frame
  // while somebody holds it, hung on the room ('heldExtra') as the Stage puts it in its props
  // and what you are holding up to look at (freelookHeldLook), which no figure holds, in the same batch
  if (!s.owHeld?.sign) r.heldGlows = null;
  if (recs.some((q) => q?.hold?.L || q?.hold?.R || q?.crates) || s.owHeld || s.owTips?.notes.length) { const b = bm.createBatch(2048); rh.heldProps(b, shown, recs); rt.tipProps(b, s.owTips, shown, recs, t, eyeR); b.ink = s.owHeld ? bm.createBatch(1024) : null; owHeldDraw(s, r, now, b, rh, owHeldSelfRec(s, r, now, rp)); r.heldExtra = b.n ? { batch: b, ink: b.ink?.n ? b.ink : null, inkW: s.owHeld ? 3 : 1, ver: (r.heldExtra?.ver || 0) + 1 } : null; } else r.heldExtra = null;
}
// WHOSE TURN, IN A ROOM (docs/proposals/fight-timeline.md): somebody on the tape (an NPC fighting you; their id is the
// tape's) is inked red while they wind up or land a blow, and the others on it keep the house line, washed out while
// somebody acts. Set on the bodies, so the street's worker, which poses its own copy (glass/foot-worker.js roomFigs),
// draws the same (gl/room-people.js roomFigRecs carries them onto the records).
const OW_WIND_MS = 700, OW_WIND_LATE_MS = 400;
function owTurns(s, bodies) {
  if (!roomFight(s)) return bodies;
  const pn = performance.now(), by = new Map(s.tape.foes.filter((f) => f.intent !== 'down').map((f) => [String(f.id), f]));
  if (!bodies.some((b) => by.has(String(b.id)))) return bodies;
  const turnOf = (f) => {
    const left = performance.now() + (f.at + s.tape.skew - Date.now()) - pn;
    return (f.intent === 'swing' || f.intent === 'heavy') && left > -OW_WIND_LATE_MS && left < OW_WIND_MS ? 'them' : 'rest';
  };
  const turns = new Map([...by].map(([id, f]) => [id, turnOf(f)]));
  const acting = [...turns.values()].includes('them');
  return bodies.map((b) => { const t = turns.get(String(b.id)); return t ? { ...b, turn: t, dim: acting && t === 'rest' } : b; });
}
// YOUR BLOW LANDING, IN A ROOM (docs/proposals/animation-blending.md "Hit reactions"): the one it was thrown at (the
// tape's, tapeTarget) takes it from the moment it lands, on the part it was aimed at, along the line from your eye to
// them: the layer stack's reaction (actor-layers.js reactAt, through the body's `impact`), and a power swing or a
// critical steps them back (actor3d.js hitStep) over whatever they were doing. Nothing is decided here: the server's
// `combat` line said it landed, and this only plays it where they stand.
function owHits(s, r, bodies, now) {
  const sw = s.fight?.swing;
  if (!sw || !sw.tid || !sw.hit || sw.killed) return bodies;
  const tau = (now - sw.at - (sw.toContact || 0)) / 1000;
  if (!(tau >= 0) || tau >= REACT.s) return bodies;
  const eye = owEyeInRoom(s, r);
  if (!eye) return bodies;
  return bodies.map((b) => {
    if (String(b.id) !== sw.tid || !Array.isArray(b.at) || b.pose === 'lie') return b;
    const q = r.L.world(b.at[0], b.at[1], 0), dx = q[0] - eye[0], dz = q[2] - eye[2], d = Math.hypot(dx, dz);
    if (!(d > 1e-3)) return b;
    const heavy = sw.crit || sw.pow, k = (sw.crit ? 1.5 : sw.pow ? 1.3 : 1);
    const out = { ...b, impact: { dir: [dx / d, 0, dz / d], part: sw.part || 'torso', k, tau } };
    return heavy && b.pose !== 'sit' && tau < CLIP_DUR_S.hitStep ? { ...out, clip: 'hitStep', phase: Math.min(0.999, tau / CLIP_DUR_S.hitStep) } : out;
  });
}
// A LINE ACTED OUT (flags.figure.cues: [{ hear, act: 'tilt'|'shift', after, hold }], docs/proposals/the-inbetween.md):
// when the text of a line shown lately (heard-lines.js) has `hear` in it, the figure does `act`, starting `after`
// seconds on and held `hold` seconds before it eases back. Only the picture: the line came from the server as always.
const owCueOn = new Map();   // body id -> { act, t0 (ms, when it starts), hold, seen (ms, the line acted) }
function owFigCues(b, now) {
  const cues = b.figure?.cues;
  if (!Array.isArray(cues) || !cues.length) return b;
  let c = owCueOn.get(b.id);
  for (const q of cues) {
    if (!q?.hear || !q.act) continue;
    const l = lineHeard(String(q.hear).toLowerCase(), c ? c.seen + 1 : now - 1000);
    if (l && (!c || l.t > c.seen)) { c = { act: q.act, t0: l.t + (q.after ?? 0.5) * 1000, hold: (q.hold ?? 2) * 1000, seen: l.t }; owCueOn.set(b.id, c); }
  }
  if (!c) return b;
  const e = now - c.t0;
  if (e < 0) return b;
  const RISE = 350, FALL = 600;
  if (e > RISE + c.hold + FALL) return b;
  const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const k = sm(e / RISE) * (1 - sm((e - RISE - c.hold) / FALL));
  if (c.act === 'tilt') return { ...b, tilt: 0.24 * k };
  if (c.act === 'shift') return { ...b, shift: Math.sin(Math.min(1, e / (RISE + c.hold)) * Math.PI) * (1 - sm((e - RISE - c.hold) / FALL)) };
  return b;
}
// Your eye in a room's own frame (room-layout.js L.world's metres), or null: where a close-up figure looks to watch you.
// THE ARCHITECT OVERHEAD (architect-head.js): while the head talks the camera turns and looks up at it, held there,
// and lets go as it goes back up. Both points are in the room's matrix frame (roomPt), so the angles need no scale.
function archCam(s, v) {
  const A = s.archLook;
  if (!A || !v) return v;
  const dx = A.p[0] - A.e[0], dy = A.p[1] - A.e[1], dz = A.p[2] - A.e[2];
  const yawTo = Math.atan2(dx, -dy) * 180 / Math.PI, pitchTo = Math.atan2(dz, Math.hypot(dx, dy) || 1e-6);
  const k = A.k * A.k * (3 - 2 * A.k), dyaw = ((yawTo - (v.yaw || 0)) % 360 + 540) % 360 - 180;
  return { ...v, yaw: (v.yaw || 0) + dyaw * k, pitch: (v.pitch || 0) + (pitchTo - (v.pitch || 0)) * k };
}
// Where somebody in the room's crowd has their head, by name (the whole name, or its first word as a line gives it), in
// the room's frame as a body's `watch` takes it, or null when they're not here.
function owHeadOf(L, bodies, who) {
  const want = String(who || '').toLowerCase(), first = want.split(/\s+/)[0];
  if (!want || !L?.world) return null;
  const b = bodies.find((x) => { const n = String(x.name || '').toLowerCase(); return n === want || n.split(/\s+/)[0] === first; });
  return b?.at ? L.world(b.at[0], b.at[1], (b.pose === 'sit' ? 1.15 : 1.55) + (b.lift || 0)) : null;
}
function owEyeInRoom(s, r) {
  const fv = s.freeCam?.view?.();
  if (!fv) return null;
  const uv = roomUV(s, r, fv.x, fv.y);
  // sat down, the eye is where the seat puts it: at a standing height whoever's opposite looked over your head
  if (uv && s.inside?.sat?.z && r.M) return r.L.world(uv[0], uv[1], (fv.z - r.M[14]) / (Math.hypot(r.M[4], r.M[5], r.M[6]) || 1));
  // (crouched the eye comes down with you: a standing eye put the crouched hand out of reach, and the X-90 floated above you)
  return uv ? r.L.world(uv[0], uv[1], OW_EYE_M * (s.foot?.eyeK ?? 1)) : null;
}
const OW_EYE_M = 1.62;
// WHAT A CHROME FIGURE REFLECTS (gl/figure-hd.js uChrome, docs/proposals/the-inbetween.md): you, as your body where you
// stood OW_CHROME_LAG ago, so the light on it moves a half-second late, as its description says; the tallest piece in
// the room (the MORPHEX terminal beside it); and whether the room's void is the black one.
// Your body is eight capsules the shader traces (uChromeSeg*): legs, shoes, torso, arms and head, facing where you
// looked and coloured as the Pack dresses you, or pale blue while you're an outline of light. Not your mesh: a mirror
// pass would draw the whole figure again for every chrome pixel's sake, and at a curved mirror's scale these read as you.
const OW_CHROME_LAG = 0.5, owChromeTrail = [];
const srgbLin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const linOf = (rgb, dflt) => (Array.isArray(rgb) && rgb.length >= 3 ? rgb.slice(0, 3).map(srgbLin) : dflt);
// [right, up, forward] in metres for a 1.776 m body standing at the origin, radius, and which colour
const OW_BODY = [
  [[-0.1, 0.1, 0], [-0.1, 0.86, 0], 0.075, 'legs'], [[0.1, 0.1, 0], [0.1, 0.86, 0], 0.075, 'legs'],
  [[-0.1, 0.05, -0.03], [-0.1, 0.05, 0.12], 0.05, 'shoes'], [[0.1, 0.05, -0.03], [0.1, 0.05, 0.12], 0.05, 'shoes'],
  [[0, 0.98, 0], [0, 1.36, 0], 0.17, 'coat'],
  [[-0.2, 1.4, 0], [-0.25, 0.84, 0.03], 0.05, 'coat'], [[0.2, 1.4, 0], [0.25, 0.84, 0.03], 0.05, 'coat'],
  [[0, 1.6, 0.01], [0, 1.66, 0.01], 0.1, 'skin'],
];
const OW_CHROME_SEGS = OW_BODY.length;
function owChromeBody(s, r, was, fl) {
  const A = new Float32Array(OW_CHROME_SEGS * 4), B = new Float32Array(OW_CHROME_SEGS * 4), C = new Float32Array(OW_CHROME_SEGS * 3);
  if (!was) return { A, B, C, n: 0 };
  const look = selfLookNow(s), o = look?.o, line = selfLookIn(s) === 'outline';
  const glow = [0.35, 0.6, 0.9];
  const col = line ? { legs: glow, shoes: glow, coat: glow, skin: glow } : {
    legs: linOf(o?.legs, [0.06, 0.07, 0.09]), shoes: linOf(o?.shoes, [0.03, 0.03, 0.035]),
    coat: linOf(o?.coat, [0.1, 0.11, 0.14]), skin: linOf(o?.skin, [0.45, 0.3, 0.22]) };
  const ky = (look?.k || 1) * was.eyeK, [fx, fz] = was.f, rx = -fz, rz = fx;
  OW_BODY.forEach(([p, q, rad, c], i) => {
    const at = (v) => [was.x + v[0] * rx + v[2] * fx, fl + v[1] * ky, was.z + v[0] * rz + v[2] * fz];
    A.set([...at(p), rad], i * 4); B.set([...at(q), 0], i * 4); C.set(col[c], i * 3);
  });
  return { A, B, C, n: OW_CHROME_SEGS };
}
function owChromeScene(s, r, eyeR, now) {
  const t = now / 1000;
  if (eyeR) {
    // which way you're looking, as a direction on the floor in the room's world frame
    const fv = s.freeCam?.view?.(), yw = (fv?.yaw || 0) * Math.PI / 180;
    const u0 = fv && roomUV(s, r, fv.x, fv.y), u1 = fv && roomUV(s, r, fv.x + Math.sin(yw) * 0.05, fv.y - Math.cos(yw) * 0.05);
    let f = owChromeTrail.length ? owChromeTrail[owChromeTrail.length - 1].f : [0, 1];
    if (u0 && u1) { const w0 = r.L.world(u0[0], u0[1], 0), w1 = r.L.world(u1[0], u1[1], 0), dx = w1[0] - w0[0], dz = w1[2] - w0[2], m = Math.hypot(dx, dz); if (m > 1e-6) f = [dx / m, dz / m]; }
    const last = owChromeTrail[owChromeTrail.length - 1], step = last ? Math.hypot(eyeR[0] - last.x, eyeR[2] - last.z) : 0;
    owChromeTrail.push({ t, x: eyeR[0], z: eyeR[2], f, eyeK: s.foot?.eyeK ?? 1, uv: u0 ? [u0[0], u0[1]] : last?.uv || null,
      walked: (last?.walked || 0) + (step < 0.5 ? step : 0), mv: last && t > last.t ? step / (t - last.t) : 0 });
    while (owChromeTrail.length > 2 && t - owChromeTrail[1].t > OW_CHROME_LAG) owChromeTrail.shift();
  }
  const was = owChromeTrail[0], fl = r.L.world(0, 0, 0)[1];
  const tall = (r.L.placed || []).reduce((a, p) => (!a || (p.h || 0) > (a.h || 0) ? p : a), null);
  const obj = tall ? r.L.world(tall.u, tall.v, 0) : null;
  // a void room is a wire box (gl/room-void.js wireLines), so the mirror shows its floor, walls and ceiling and their
  // lines; a furnished room isn't, and keeps the plain void
  const sp = r.L.spec || {}, w = sp.w || 4, d = sp.d || 5, o0 = r.L.world(-w / 2, 0, 0), oU = r.L.world(-w / 2 + 1, 0, 0), oV = r.L.world(-w / 2, 1, 0);
  const box = sp.void ? { o: [o0[0], o0[2]], u: [oU[0] - o0[0], oU[2] - o0[2]], v: [oV[0] - o0[0], oV[2] - o0[2]], w, d, floor: fl, h: sp.h || 2.6 } : null;
  const dark = r.L.spec?.void === 'black' || r.L.spec?.void === 'collapse' ? 1 : 0;
  // 'you' is kept for the floor's height (the shader's ground plane); its radius 0 leaves the old tube out
  return { box, you: [was ? was.x : 0, fl, was ? was.z : 0, 0], youH: OW_EYE_M + 0.12, body: owChromeBody(s, r, was, fl),
    obj: obj ? [obj[0], fl, obj[2], Math.max(0.3, Math.min(tall.w || 0.6, tall.d || 0.6) * 0.6)] : [0, 0, 0, 0], objH: tall?.h || 2,
    dark, t };
}
// YOU IN THE CHROME, WHOLE (gl/interiors.js chromePass): your close-up figure, head and all, as the Pack dresses you,
// stood where you stood OW_CHROME_LAG ago and facing the way you faced, walking if you were. A record for the mirror's
// cube only: GLASS draws your first-person body as ever. Null until your look is in and your figure built.
function owChromeSelf(s, r, rp, fa, t) {
  const was = owChromeTrail[0], look = selfLookNow(s);
  if (!was?.uv || !look?.fig) return null;
  const moving = was.mv > 0.35;
  const body = { id: look.o?.hd?.id || 'you', sculpt: true, sex: look.sex, figure: look.fig, pose: 'stand', at: was.uv, yaw: Math.atan2(was.f[0], was.f[1]),
    ...(moving ? { clip: 'walk', walked: was.walked } : { clip: 'idle' }) };
  if (!rp.figureLooks(body).every((k) => fa.figureAhead(k))) return null;
  const q = rp.figurePeople(r.L, [body], t, { level: 'hd' })[0];
  if (!q) return null;
  if (selfLookIn(s) === 'outline') { q.outline = true; q.outlineForm = 1; q.printAt = 99; q.printUp = false; }
  return q;
}
// A PET CAT (phase C, docs/proposals/pets.md), as on the Stage: his day from his id and the clock (client/shared/
// cat-life.js through gl/room-beasts.js catsFrame), posed in the room's frame and skinned on the GPU by the Stage's own
// catDrawer into GLASS's cat layer (gl/cat-layer.js, gl/world.js glRoomCats), heard where he is (room-cat-sound.js, by the
// ear oneworld-sound.js sets). Beats (greet, petted, cross) come on the beasts from room_view and room_people.
let catMods = null;
const OW_CAT_REACH_M = 1.5, OW_PET_MS = 1100;
// (his meshes go too: a new drawer sends its own, and the last one's stayed on the GPU with nothing to draw them)
function owCatStop(s) { if (s.owCat) { s.owCat.voice.stop(); try { s.owCat.drawer.clear(); } catch { /* its context has gone */ } s.owCat = null; } }
// THE ROOM'S OTHER ANIMALS (phase C): the Stage's own beasts batch (gl/room-beasts.js beastsBatch), each standing its
// ground and turned to face you, hung on the room ('beastExtra', gl/interiors.js drawExtra). Built again only when they
// change, the room does or you've moved half a metre, as room-stage.js drawBeasts has it. A cat isn't in it (owCatTick).
// A MORPHEX POD (phase F): the Stage's own sequence (room-morphex.js) in the room walked in GLASS. You back into it, it
// shuts, the menu comes up over the picture and you come out somebody else, as on the Stage: its camera is put on the
// street view's (owTakeCam), its swinging halves and ring are a batch hung on the room ('morphExtra'), the pod's own
// halves are left out of the room's mesh meanwhile (hideMesh's busy), and your body is posed with the close-up figures
// (owFigTick). Started by the morphex_panel the pod's `use` brings (dispatch.js, freelookMorphex), as the Stage's is.
// It decides nothing: buying is the `morphex` verbs. Its visor is glass hung on the room ('morphGlass', drawn see-through
// last by gl/interiors.js), and its glows light the room ('glowLive', gl/interiors.js glowLight); its steam and ring's halos are added over the picture ('haloLive', gl/interiors.js haloDraw).
export function freelookMorphex() {
  const s = st, I = s?.inside, r = I?.room, pod = I && (I.pieces || []).find((p) => p.pod && !p.annex);
  if (!pod && r && s.owPodium?.room === r && s.owPodium.model) return owPodiumStart(s, r);
  const chair = !pod && I && (I.pieces || []).find((p) => p.tattoo && !p.annex);
  if (chair && r) return owTattooStart(s, r, chair);
  if (!pod || !r) return false;
  if (s.owMorph || performance.now() - (s.owMorphEnd || 0) < 4000) return true;
  const q = (r.L.placed || []).find((x) => String(x.id) === String(pod.id));
  if (!q) return false;
  s.owMorph = { room: r, ui: null, ver: 0 };
  Promise.all([import('./room-morphex.js'), import('../../../shared/player-figure.js')]).then(([m, pf]) => {
    const M = s.owMorph;
    if (!M || M.room !== s.inside?.room) { s.owMorph = null; return; }
    const mine = (s.inside.people || []).find((p) => p.id === s.inside.you);
    M.ui = m.createMorphex({ L: r.L, piece: q, mount: s.root, me: { id: s.inside.you, sex: mine?.sex, look: { ...(mine?.look || pf.lookOfPlayer({})) } }, send: (c) => s.foot.onMove(c),
      done: ({ at, yaw }) => { owMorphStop(s); const v = s.freeCam.view(); if (v) owTakeCam(s, r, { eye: r.L.world(at[0], at[1], 1.6), yaw, pitch: 0 }, () => {}); } });
    r.hideMesh?.([], q.id);
  }).catch((e) => { console.warn('[one-world] the MORPHEX would not load:', e?.message); s.owMorph = null; });
  return true;
}
// THE PODIUM (room-podium.js; the room's 'flags.room.podium', the In Between's): the computer that stands in for its
// MORPHEX. Drawn while you're in the room, into the batches the pod's sequence uses ('morphExtra', 'morphGlass',
// 'haloLive', its glows), rising out of the floor once the room's arrival shot has let go (the attendant's pointed you
// at it) and standing after; solid to walk into once it's up. 'use' on the MORPHEX brings the morphex_panel, and
// freelookMorphex starts a session at it (owPodiumStart), which the pod's own tick drives (owMorphTick).
let podiumMod = null;
const podiumClear = (r) => { if (r) { r.morphExtra = null; r.morphGlass = null; r.morphScreen = null; r.morphGlows = null; r.haloLive = null; } };
// the set's tube as a live part with its picture on it (room-podium.js screenPainter, gl/interiors.js drawExtra `pic`)
const podiumScreen = (f, ver) => (f.screen?.n ? { batch: f.screen, ver, pic: f.pic?.canvas || null, pver: f.pic?.ver ?? 0 } : null);
function owPodiumTick(s, now) {
  const r = s.inside?.room, spec = r?.L?.spec?.podium;
  const P = s.owPodium;
  if (!spec) { if (P) { podiumClear(P.room); s.owPodium = null; } return; }
  if (!P || P.room !== r) { if (P) podiumClear(P.room); s.owPodium = { room: r, model: null, riseT0: -1, ver: 0 }; return; }
  if (!podiumMod) { podiumMod = import('./room-podium.js').then((m) => { podiumMod = m; }).catch((e) => { console.warn('[one-world] the podium would not load:', e?.message); podiumMod = null; }); return; }
  if (podiumMod instanceof Promise) return;
  if (!P.model) P.model = podiumMod.podiumModel(r.L, spec);
  // it rises when the room's arrival shot has played and let go (the attendant's pointed you at it), at once in a room
  // with none, and after two minutes whatever's happened (the arrival's greeting ends at about 75 s)
  const played = !r.L.spec.cine || cineSeen.has(r.key), held = s.cine && s.cine.room === r.key;
  P.seen ??= now;
  if (P.riseT0 < 0 && ((played && !held) || now - P.seen > 120000)) P.riseT0 = now;
  const k = P.riseT0 < 0 ? 0 : Math.min(1, (now - P.riseT0) / 1000 / 2.8);
  if (k >= 1 && r.L.solid && !P.solid) { P.solid = P.model.solid.slice(); P.solid._podium = true; r.L.solid.push(P.solid); }
  if (s.owMorph) return;   // the session draws it
  const v = s.freeCam.view(), at = v ? roomUV(s, r, v.x, v.y) : null;
  const aim = at ? r.L.world(at[0], at[1], 1.6) : null;
  const f = P.model.frame(now, { rise: k, aim, pad: !!(at && Math.hypot(at[0] - P.model.pad[0], at[1] - P.model.pad[1]) < 1.6) });
  r.morphExtra = f.props.n ? { batch: f.props, ver: ++P.ver } : null;
  r.morphGlass = f.glass.n ? { batch: f.glass, ver: P.ver, glass: true } : null;
  r.morphScreen = podiumScreen(f, P.ver);
  r.morphGlows = f.glows.length ? f.glows : null;
  r.haloLive = f.halos.n ? { batch: f.halos, ver: P.ver } : null;
}
// whether you're stood within reach of the podium, once it's up, and facing it
function podiumFaced(s, r, v) {
  const P = s.owPodium;
  if (!P?.model || P.room !== r || !P.solid || s.owMorph) return false;
  const at = roomUV(s, r, v.x, v.y), c = r.L.spec.podium.at, du = c[0] - at[0], dv = c[1] - at[1], d = Math.hypot(du, dv);
  if (d > 2.2) return false;
  const y = (v.yaw || 0) * Math.PI / 180, ahead = roomUV(s, r, v.x + Math.sin(y) * OW_AHEAD, v.y - Math.cos(y) * OW_AHEAD), fu = ahead[0] - at[0], fv = ahead[1] - at[1], fl = Math.hypot(fu, fv) || 1;
  return d < 0.9 || (fu * du + fv * dv) / (fl * d) > 0.7;
}
function owPodiumStart(s, r) {
  const P = s.owPodium;
  if (s.owMorph || performance.now() - (s.owMorphEnd || 0) < 4000) return true;
  if (!P.solid) return false;   // not up yet: the 2D panel, as for a machine with no pod
  const v = s.freeCam.view(), from = v ? roomUV(s, r, v.x, v.y) : null;
  s.extView = null;   // the print is seen from your own eyes
  s.owMorph = { room: r, ui: null, ver: 0 };
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch { /* nothing held */ } }   // the computer is used with the cursor
  Promise.all([import('../../../shared/player-figure.js'), import('./gl/world.js')]).then(([pf, W]) => {
    const M = s.owMorph;
    if (!M || M.room !== s.inside?.room) { s.owMorph = null; return; }
    const mine = (s.inside.people || []).find((p) => p.id === s.inside.you);
    const project = (p, w, h) => { const rr = s.inside?.room; if (!rr) return null; const q = roomPt(rr.M, p), a = W.glInteriorProject(s.id, q[0] + rr.gx - s.gx, q[1] + rr.gy - s.gy, q[2]); return a && a.f > 0 ? { x: a.x * w, y: a.y * h } : null; };
    const me = { id: s.inside.you, sex: mine?.sex ?? s.packMsg?.sex, look: { ...(mine?.look || s.packMsg?.look || pf.lookOfPlayer({})) }, worn: () => (s.inside?.people || []).find((p) => p.id === s.inside?.you)?.worn };
    M.ui = podiumMod.createPodium({ L: r.L, model: P.model, mount: s.root, project, from, outline: selfLookIn(s) === 'outline',
      me, send: (c) => s.foot.onMove(c),
      // printed: the room's look for you is over (the In Between's wireframe, self_look_until), and you're back behind
      // your own eyes on the pad, facing the way the attendant stands
      done: ({ at, yaw }) => {
        // your own body is drawn from the roompack answer (selfLookNow), asked for once: the print changed it, so the
        // copy takes the printed sex and look now and the server's answer is asked for again (it queues behind the orders)
        if (s.packMsg && me.sex) s.packMsg = { ...s.packMsg, sex: me.sex, look: me.look };
        s.foot?.onMove('roompack');
        if (r.L.spec?.self_look_until) selfLookMessage(r.L.spec.self_look_until); window.dispatchEvent(new Event('cine:printed'));
        // the print's last sparks and its motes going up off you, where you stand on the pad
        voidPrint(s, r, { at, dur: 1.2, t0: performance.now() - 1100 }); owMorphStop(s); const vv = s.freeCam.view(); if (vv) owTakeCam(s, r, { eye: r.L.world(at[0], at[1], 1.6), yaw, pitch: 0 }, () => {});
        // (the look at your hands is the print's own now, room-podium.js armL/armR, so no PRINTED_SHOTS after it)
        } });
  }).catch((e) => { console.warn('[one-world] the podium would not start:', e?.message); s.owMorph = null; });
  return true;
}
// A HANGAR'S OR A DEALER'S SCREEN (room-hangar-kiosk.js), used as the podium is: the camera leans in until its glass
// fills the view, the cursor works it, and you're put back where you stood. Its picture is the room's own (kioskDecals),
// up whether or not you're at it; the pod's tick drives the session (owMorphTick).
function kioskFaced(s, r, v) {
  const k = s.owHoist?.room === r ? s.owHoist.ui.kiosk : null;
  if (!k || s.owMorph) return false;
  const y = (v.yaw || 0) * Math.PI / 180;
  return k.faced(roomUV(s, r, v.x, v.y), roomUV(s, r, v.x + Math.sin(y) * OW_AHEAD, v.y - Math.cos(y) * OW_AHEAD));
}
function owKioskStart(s, tab = null, service = null) {
  const r = s.inside?.room, k = r && s.owHoist?.room === r ? s.owHoist.ui.kiosk : null;
  if (!k?.active || s.owMorph || s.inside.sat) return false;
  const from = owSeat(s, r), ext = s.extView;
  // (in from the zoom the wheel had you at, and back out to none: the glass is read by leaning in, not by the wheel)
  if (from) from.fov = 2 * Math.atan(Math.tan(36 * Math.PI / 180) / (s.freeCam.view()?.fov || 1)) * 180 / Math.PI;
  const ui = from && k.use({ from, tab, service, done: () => { owMorphStop(s); s.freeCam.zoomBy(1 / (s.freeCam.view()?.fov || 1)); owTakeCam(s, r, from, () => {}); if (ext) s.extView = ext; } });
  if (!ui) return false;
  s.extView = null;   // seen from your own eyes
  s.owMorph = { room: r, ui, ver: 0, plain: true };   // (`plain`: nothing in it only the page can draw, glass/foot-host.js)
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch { /* nothing held */ } }   // the screen is used with the cursor
  return true;
}
// A PARLOUR'S TATTOO CHAIR (room-tattoo.js), hosted as the MORPHEX is: you sit in it seen from outside, choose from the
// flash book, and the artist works on you. Started by its `use` (the morphex_panel, freelookMorphex) or by sitting in it
// (owSit). Its cast() puts the artist to work among the room's people (owFigTick).
function owTattooStart(s, r, chair) {
  if (s.owMorph || performance.now() - (s.owMorphEnd || 0) < 4000) return true;
  const q = (r.L.placed || []).find((x) => String(x.id) === String(chair.id));
  if (!q) return false;
  s.owMorph = { room: r, ui: null, ver: 0 };
  Promise.all([import('./room-tattoo.js'), import('../../../shared/player-figure.js')]).then(([m, pf]) => {
    const M = s.owMorph;
    if (!M || M.room !== s.inside?.room) { s.owMorph = null; return; }
    const mine = (s.inside.people || []).find((p) => p.id === s.inside.you);
    M.ui = m.createTattooChair({ L: r.L, piece: q, mount: s.root, people: s.inside.people || [], me: { id: s.inside.you, sex: mine?.sex, look: { ...(mine?.look || pf.lookOfPlayer({})) } }, send: (c) => s.foot.onMove(c),
      done: ({ at, yaw }) => { owMorphStop(s); const v = s.freeCam.view(); if (v) owTakeCam(s, r, { eye: r.L.world(at[0], at[1], 1.6), yaw, pitch: 0 }, () => {}); } });
  }).catch((e) => { console.warn('[one-world] the tattoo chair would not load:', e?.message); s.owMorph = null; });
  return true;
}
function owMorphStop(s) {
  const M = s.owMorph;
  if (!M) return;
  if (M.ui?.on) M.ui.close();
  if (M.room) { M.room.morphExtra = null; M.room.morphGlass = null; M.room.morphScreen = null; M.room.morphGlows = null; M.room.haloLive = null; M.room.hideMesh?.(null); }
  if (s.inside) s.inside.morphCam = null;
  s.owMorph = null; s.owMorphEnd = performance.now();
}
function owMorphTick(s, now) {
  const M = s.owMorph;
  if (!M) return;
  if (M.room !== s.inside?.room) {
    owMorphStop(s);
    // (the same room again, just after it leant you in at its screen: back to it)
    if (M.bay && M.bay.zone === s.inside?.zone && now - M.bay.at < 15000) s.bayMsg = { d: M.bay.d, room: null, at: performance.now(), again: true };
    return;
  }
  if (!M.ui) return;
  if (!M.ui.on) { owMorphStop(s); return; }
  const f = M.ui.frame(now);
  if (s.owMorph !== M) return;   // it let you out this frame
  M.room.morphExtra = f.props?.n ? { batch: f.props, ver: ++M.ver } : null;
  M.room.morphGlass = f.glass?.n ? { batch: f.glass, ver: M.ver, glass: true } : null;
  M.room.morphScreen = podiumScreen(f, M.ver);
  M.room.morphGlows = f.glows?.length ? f.glows : null;
  M.room.haloLive = f.halos?.n ? { batch: f.halos, ver: M.ver } : null;
  // (`whole`: a shot that knows its lens across is seen through that lens, whatever the wheel was at: owLensView)
  if (f.cam) owTakeCam(s, M.room, f.cam, (c) => { s.inside.morphCam = { ...c, whole: Number.isFinite(f.cam.hfov) }; });
}
// THE ARRANGE MODE (phase F): the owner's furniture moved by hand, by the Stage's own room-arrange.js over a room walked in
// GLASS. Its camera is put on the street view's (owTakeCam), the room's mesh is the draft built with its walls down and
// drawn instead of the room's own (room-interiors.js override), the piece in your hand a batch hung on the room
// ('arrangeExtra'), and its picking reads GLASS's own lens (owKitchenMatrices through its 'ray'). Nothing is saved till
// its Save, the typed 'arrange layout'; the server's room_arranged comes back through dispatch.js (freelookArranged).
let arrangeMods = null;
const ID_FRAME = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], o: [0, 0, 0], s: 1 };
function owArrangeStart(s) {
  const I = s.inside, r = I?.room;
  if (!r || s.owArrange || s.owMorph || document.getElementById('ks-root')) return;
  // where you stood: the arrange camera moves the free camera (owTakeCam), which is you, so you're put back here on
  // close (owArrangeStop) and drawn standing here while it's up (arrangeSelf)
  const v0 = s.freeCam.view();
  const from = v0 ? { x: s.gx + v0.x, y: s.gy + v0.y, yaw: v0.yaw, pitch: v0.pitch, ground: feetZ(s, v0) } : null;
  s.owArrange = { room: r, ui: null, from };
  needPackLook(s);
  if (!arrangeMods) arrangeMods = Promise.all([import('./room-arrange.js'), import('./gl/room-mesh.js'), import('../../../shared/room-layout.js')]);
  Promise.resolve(arrangeMods).then(([ra, rm, rl]) => {
    arrangeMods = [ra, rm, rl];
    const A = s.owArrange;
    if (!A || A.room !== s.inside?.room) { s.owArrange = null; return; }
    const spec = r.L.spec, opts = { seed: r.seed, lampOn: !!r.lamp };
    const S = { spec, pieces: I.pieces, sheets: I.sheets, L: r.L };
    const rebuild = () => {
      const ps = A.ui?.on ? A.ui.apply(I.pieces) : I.pieces;
      S.L = rl.roomLayout(spec, ps);
      r.override(A.ui?.on ? A.ui.cut(rm.buildRoom(S.L, opts)) : null);
    };
    const R = { setProps: (b) => { r.arrangeExtra = b?.n ? { batch: b, ver: (r.arrangeExtra?.ver || 0) + 1 } : null; }, project: (p, w, h) => owProject(s, p, w, h) };
    const ray = (sx, sy) => { const K = owKitchenMatrices(s, r, ID_FRAME); return K ? { eye: K.eye, dir: K.ray(sx, sy) } : null; };
    const send = (c) => s.foot.onMove(c);
    A.ui = ra.createArrange({ root: s.root, host: s.root, S, R, rebuild, opts: () => opts, send, sendSilent: send, admin: !!I.admin, ray,
      done: (saved) => { if (saved) I.pieces = saved; owArrangeStop(s); if (saved && owRepiece(I.zone, I.pieces)) keepInteriors(s, allSentInteriors()); } });
    rebuild();
  }).catch((e) => { console.warn('[one-world] the arrange mode would not load:', e?.message); s.owArrange = null; arrangeMods = null; });
}
function owArrangeStop(s) {
  const A = s.owArrange;
  if (!A) return;
  if (A.ui?.on) A.ui.close();
  A.room.override?.(null); A.room.arrangeExtra = null;
  if (s.inside) s.inside.arrangeCam = null;
  s.owArrange = null;
  const at = A.from, v = s.freeCam.view();
  if (at && v) { s.freeCam.rebase(at.x - (s.gx + v.x), at.y - (s.gy + v.y)); s.freeCam.aimAt(at.yaw, at.pitch); }
}
// You while arranging: stood where you were when it opened, facing where you faced, the whole of you (as the Pack draws you)
function arrangeSelf(s) {
  const at = s.owArrange?.from;
  if (!at || !s.owArrange.ui) return null;
  const look = selfLookNow(s);
  if (!look) return null;
  const F = at.yaw * Math.PI / 180;
  return { x: at.x, y: at.y, z: at.ground, hd: Math.atan2(-Math.cos(F), Math.sin(F)), o: look.o, k: look.k, skin: selfLookFor(s.inside?.zone) };
}
// Arrange's modules, fetched while you stand in a room that's yours, so B opens it without the wait
function owArrangePrefetch() {
  if (arrangeMods) return;
  arrangeMods = Promise.all([import('./room-arrange.js'), import('./gl/room-mesh.js'), import('../../../shared/room-layout.js')]);
  arrangeMods.catch(() => { arrangeMods = null; });
}
function owArrangeTick(s, now) {
  const A = s.owArrange;
  if (!A?.ui) return;
  if (A.room !== s.inside?.room || !A.ui.on) { owArrangeStop(s); return; }
  const f = A.ui.frame(now);
  if (f?.cam) owTakeCam(s, A.room, f.cam, (c) => { s.inside.arrangeCam = c; });
  if (f?.after) (s.owLate ||= []).push(f.after);
}
// The arrange mode's answers while it's up in GLASS: 'arranged' how its Save went (room_arranged), 'catalog' the staff
// menu's furniture (room_catalog), 'stock' the posters you carry (room_sheet_stock). True when it took it.
export function freelookArrange(kind, msg) {
  const A = st?.owArrange;
  if (!A?.ui?.on) return false;
  if (kind === 'arranged') { if (msg.zone !== st.inside?.zone) return false; A.ui.result(msg); }
  else if (kind === 'catalog') A.ui.catalog(msg.items);
  else A.ui.stock(msg.items);
  return true;
}
// A STADIUM'S ROOMS (phase F): the Stage's own room-stadium.js over a room walked in GLASS: the last champion's board
// and the clubs' banners painted on their pieces, the venue's signs and the room's marks, as decals on the room
// ('stadDecals', drawn by owDecals), and the champion's colour lighting the room with the MORPHEX's glows ('glowLive',
// put together here every frame). It's given no rink and no neighbours, so it never starts the ice: a room at the rink
// is still the Stage's. The resurfacer in its bay isn't drawn in GLASS yet.
let stadMod = null;
const STAD_FORMS = new Set(['champion', 'banner', 'trophy', 'seatdoor', 'boxoffice', 'smokebooth', 'packs', 'resurfacer', 'cashcage']);
// A ROOM'S HOLOSIGNS (room-holosign.js createHoloSigns): its panels, beams and light, held on their own and not
// through the stadium, so a sign anywhere (the Lattice's, an advert in any room) is drawn the same ('holoDecals',
// drawn by owDecals; its light 'holoGlows', merged into 'glowLive')
let holoSignMod = null;
function owHoloTick(s) {
  const I = s.inside, r = I?.room;
  const want = !!r && (r.L.placed || []).some((p) => p.form === 'holosign');
  if (s.owHolo && (!want || s.owHolo.room !== r)) { s.owHolo.ui.dispose(); if (s.owHolo.room) s.owHolo.room.holoGlows = null; s.owHolo = null; if (I) I.holoDecals = null; }
  if (want && !s.owHolo) {
    if (!holoSignMod) { holoSignMod = import('./room-holosign.js').then((m) => { holoSignMod = m; }).catch((e) => { console.warn('[one-world] the holosign would not load:', e?.message); holoSignMod = null; }); }
    else if (!(holoSignMod instanceof Promise)) {
      const ui = holoSignMod.createHoloSigns({ R: { setGlows: (g) => { r.holoGlows = g?.length ? g : null; } } });
      ui.load(r.L);
      s.owHolo = { room: r, ui };
    }
  }
  if (s.owHolo) {
    // where you stand in the room's frame, so a holosign wakes as you come up (room-holosign.js holoTick)
    const v = s.freeCam?.view(), uv = v && roomUV(s, r, v.x, v.y), eye = uv ? r.L.world(uv[0], uv[1], 1.6) : null;
    if (s.owHolo.ui.frame(performance.now(), eye)) I.holoDecals = s.owHolo.ui.decals().slice();
  }
}
const stadWants = (r) => !!r && (!!r.L.spec?.stadium || (r.L.placed || []).some((p) => STAD_FORMS.has(p.form)));
// A ROOM'S WALL SIGNS AND MARKS (room-signs.js, room-marks.js): its `decor.signs` (a maker's badge, a shop's name, STAFF
// ONLY) and `decor.marks`, painted once as you walk in and laid on as decals ('signDecals', drawn by owDecals). A stadium's
// room has its own, with its venue's signs, from room-stadium.js above, so it's left to that.
// ⚠ Only the stadium did this until 2026-12-09, so no other room walked in GLASS had its wall signs.
let signMods = null;
function owSignsTick(s) {
  const I = s.inside, r = I?.room;
  if (!I) return;
  if (!r || stadWants(r)) { I.signDecals = null; I.signsFor = r || null; return; }
  if (I.signsFor === r) return;
  const L = r.L;
  if (!(L.spec?.decor?.signs?.length || L.spec?.decor?.marks?.length || (L.placed || []).some((p) => p.form === 'walldecor' && p.decor?.key === 'signs'))) { I.signDecals = null; I.signsFor = r; return; }
  if (!signMods) { signMods = Promise.all([import('./room-signs.js'), import('./room-marks.js')]).then(([g, m]) => { signMods = { g, m }; }).catch((e) => { console.warn('[one-world] the wall signs would not load:', e?.message); signMods = null; }); return; }
  if (signMods instanceof Promise) return;
  I.signsFor = r; I.signDecals = null;
  const { g, m } = signMods;
  Promise.all([
    g.roomSigns(L).catch((e) => { console.warn('[one-world] wall signs:', e?.message); return []; }),
    m.roomMarks(L).catch((e) => { console.warn('[one-world] marks:', e?.message); return []; }),
  ]).then(([signs, marks]) => { if (s.inside === I && I.signsFor === r) I.signDecals = [...signs, ...marks]; });
}
function owStadiumTick(s) {
  const I = s.inside, r = I?.room;
  const want = stadWants(r);
  if (s.owStad && (!want || s.owStad.room !== r)) { s.owStad.ui.dispose(); if (s.owStad.room) { s.owStad.room.stadGlows = null; s.owStad.room.machineExtra = null; } s.owStad = null; if (I) I.stadDecals = null; }
  if (want && !s.owStad) {
    if (!stadMod) { stadMod = import('./room-stadium.js').then((m) => { stadMod = m; }).catch((e) => { console.warn('[one-world] the stadium would not load:', e?.message); stadMod = null; }); }
    else if (!(stadMod instanceof Promise)) {
      const host = document.createElement('div');
      const R = { setGlows: (g) => { r.stadGlows = g?.length ? g : null; }, setUnder: () => {} };
      const ui = stadMod.createRoomStadium({ R, host });
      ui.setMsg({ vehicles: I.machineVeh || null });
      // the pieces as the server has them now (each champion board's 'champ', each banner's 'club'), over the layout
      const by = new Map((I.pieces || []).map((p) => [String(p.id), p]));
      const Ls = Object.create(r.L);
      Ls.placed = r.L.placed.map((p) => { const q = by.get(String(p.id)); return q ? { ...p, champ: q.champ, club: q.club } : p; });
      ui.load(Ls);
      s.owStad = { room: r, ui };
    }
  }
  if (s.owStad) {
    // where you stand in the room's frame, so a holosign wakes as you come up (room-holosign.js holoTick)
    const v = s.freeCam?.view(), uv = v && roomUV(s, r, v.x, v.y), eye = uv ? r.L.world(uv[0], uv[1], 1.6) : null;
    if (s.owStad.ui.frame(performance.now(), eye)) I.stadDecals = s.owStad.ui.decals().slice();
  }
  // THE RESURFACER in its bay, and out on the ice at the break (room-machine.js, the stadium's): written into a batch
  // hung on the room ('machineExtra'), made again every frame while it moves and once after, as the Stage's beasts batch
  const mc = s.owStad?.ui.machine;
  if (mc?.active) {
    const O = s.owStad, moving = mc.moving();
    if (moving || O.mWas || O.mVer !== mc.ver) {
      O.mWas = moving; O.mVer = mc.ver;
      const b = createBatch(4096);
      mc.into(b);
      r.machineExtra = b.n ? { batch: b, ver: (r.machineExtra?.ver || 0) + 1 } : null;
    }
  } else if (r?.machineExtra) r.machineExtra = null;
  // the room's glows: the stadium's, a MORPHEX's sequence (owMorphTick) and a chem bench's (owChemOpen), six at most (gl/interiors.js glowLight)
  if (r) { const g = [...(r.morphGlows || []), ...(r.chemGlows || []), ...(r.stadGlows || []), ...(r.worksGlows || []), ...(r.holoGlows || []), ...(r.heldGlows || [])]; r.glowLive = g.length ? g : null; }
}
// THE ICE (phase F, behind RINK_IN_GLASS, off): a room at a rink, or next door to one, as on the Stage. The Stage's own
// room-rink.js runs the arena (gameday-rink.js) in a box behind GLASS's canvas, its eye put on GLASS's own each frame (the
// eye, the way it looks and the lens from owKitchenMatrices, in the room's frame), and its picture is painted into the
// room's openings onto the ice ('underExtra': room-interiors.js openHoles) by the way you're looking (gl/interiors.js
// uScreenOn 3; 2, by where they land on the screen, with RENDER_TUNE.footRink off). Every room of the building gets it, so the ice through a doorway is the same ice. It decides nothing:
// the server tunes you to the game's channel as it does for the Stage (room_view's 'rink').
let rinkMod = null;
// for the walk: `__oneWorldRink(true)` in the console lets a rink's rooms into GLASS for this page
if (typeof globalThis !== 'undefined') globalThis.__oneWorldRink = (on = true) => { RINK_IN_GLASS.on = !!on; return RINK_IN_GLASS.on; };
function owRinkStop(s) {
  const K = s.owRink;
  if (!K) return;
  K.ui?.dispose(); K.host.remove();
  for (const r of s.interiors || []) r.underExtra = null;
  s.owRink = null;
}
function owRinkTick(s, now) {
  const I = s.inside, r = I?.room;
  const want = RINK_IN_GLASS.on && !!r && (!!r.L.spec?.rink || (I.neighbours || []).some((n) => n.spec?.rink));
  if (!want) {
    owRinkStop(s);
    // in its building already: the ice made ready on the way to it (room-rink.js warmRink)
    const near = RINK_IN_GLASS.on && r && (s.interiors || []).find((q) => q.gx === r.gx && q.gy === r.gy && q.L.spec?.rink);
    if (!near) return;
    if (rinkMod) { if (!(rinkMod instanceof Promise)) rinkMod.warmRink(near.L.spec.rink.sport || 'hockey'); return; }
  }
  if (!rinkMod) { rinkMod = import('./room-rink.js').then((m) => { rinkMod = m; }).catch((e) => { console.warn('[one-world] the ice would not load:', e?.message); rinkMod = null; }); return; }
  if (rinkMod instanceof Promise) return;
  if (!s.owRink) {
    const host = document.createElement('div');
    host.className = 'fl-under';
    host.style.cssText = 'position:absolute;inset:0;z-index:-1;pointer-events:none;overflow:hidden';
    s.root.insertBefore(host, s.root.firstChild);
    s.owRink = { host, ui: rinkMod.createRoomRink(host), room: null, ver: 0 };
  }
  const K = s.owRink;
  if (K.room !== r) { K.room = r; K.ui.load(r.L, I.neighbours, I.rinkCh); }
  const box = K.host.firstElementChild;
  if (box && !box.dataset.fl) { box.dataset.fl = '1'; box.style.cssText += ';position:absolute;inset:0'; }
  const M = owKitchenMatrices(s, r, ID_FRAME), w = s.root.clientWidth || 1, h = s.root.clientHeight || 1;
  if (!M) return;
  const d = M.ray(0.5, 0.5), top = M.ray(0.5, 0), half = Math.acos(Math.max(-1, Math.min(1, d[0] * top[0] + d[1] * top[1] + d[2] * top[2])));
  const own = (s.interiors || []).filter((q) => q.gx === r.gx && q.gy === r.gy), cv0 = K.ui.canvas;
  // by the way you're looking (RENDER_TUNE.footRink): drawn only with an opening in view and the last picture taken, and a
  // little wider than your lens for the worker, which draws with it a frame or two later than you've turned
  const turn = RENDER_TUNE.footRink > 0, axes = turn ? rinkAxes(M, r.M) : null;
  // (your room's openings and those of the rooms joined to it: the Bay's, under the Stands' floor, was always "in view")
  const here = turn ? [r.key, ...joinedKeys(r)] : null, near = here ? own.filter((q) => here.includes(q.key)) : own;
  const draw = !turn || (rinkInView(near, roomPt(r.M, M.eye), axes, Math.tan(half) * w / h, Math.tan(half)) && (!cv0 || footPicFree(s.id, cv0)));
  const lens = K.ui.tick(now, { eye: M.eye, yaw: Math.atan2(d[0], d[2]), pitch: Math.asin(Math.max(-1, Math.min(1, d[1]))), fov: 2 * half * 180 / Math.PI }, r.L, w, h, { draw, wide: turn && s.offThread ? RINK_WIDE : 1 });
  const cv = K.ui.canvas;   // (the empty rink's till the real one can draw, room-rink.js)
  if (!cv) return;
  // (a new canvas, the 2-D rink's swapped for GLASS's, has nothing in it yet)
  if (!turn || lens > 0 || K.cv !== cv) K.ver++;
  if (K.cv !== cv) { K.cv = cv; K.ray = null; }
  if (turn && lens > 0) { const tv = lens * cv.height / Math.max(1, cv.width); K.ray = [...axes.f, ...axes.r.map((x) => x / lens), ...axes.u.map((x) => x / tv)]; }
  for (const q of own) {
    const b = q.holes?.();
    q.underExtra = b?.n ? { batch: b, ver: 1, under: cv, uver: K.ver, uray: turn ? K.ray : null } : null;
  }
}
const RINK_WIDE = 1.15;   // how much wider than yours the ice's lens is for the worker, by its tangent
const RINK_NEAR = 1.2;    // an opening counts as in view this far past the edge of the picture (its tangent), so a turn finds the ice drawn
// The way you're looking, right and up as unit vectors in the tiles' axes, from the matrix GLASS drew room 'M' with
export function rinkAxes(K, M) {
  const unit = (p) => { const n = Math.hypot(p[0], p[1], p[2]) || 1; return [p[0] / n, p[1] / n, p[2] / n]; };
  const f = unit(K.ray(0.5, 0.5)), off = (p) => { const k = p[0] * f[0] + p[1] * f[1] + p[2] * f[2]; return unit([p[0] - f[0] * k, p[1] - f[1] * k, p[2] - f[2] * k]); };
  const tiles = (p) => unit([M[0] * p[0] + M[4] * p[1] + M[8] * p[2], M[1] * p[0] + M[5] * p[1] + M[9] * p[2], M[2] * p[0] + M[6] * p[1] + M[10] * p[2]]);
  return { f: tiles(f), r: tiles(off(K.ray(1, 0.5))), u: tiles(off(K.ray(0.5, 0))) };
}
// Whether any opening onto the ice of these rooms is in the picture, or nearly: 'eye' in the building's tiles, 'A' the axes
// above, 'th' and 'tv' the lens's half width and height as tangents. An opening is out when all of it is past one side.
export function rinkInView(rooms, eye, A, th, tv) {
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  for (const q of rooms) {
    const b = q.holes?.();
    if (!b?.n) continue;
    for (let i = 0; i < b.n; i += 6) {
      let l = 0, r = 0, d = 0, u = 0, back = 0;
      for (let k = i; k < i + 6; k++) {
        const o = k * BATCH_STRIDE, p = roomPt(q.M, [b.data[o], b.data[o + 1], b.data[o + 2]]), v = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
        const z = dot(v, A.f), x = dot(v, A.r), y = dot(v, A.u);
        if (z <= 0) back++; if (x < -z * th * RINK_NEAR) l++; if (x > z * th * RINK_NEAR) r++; if (y < -z * tv * RINK_NEAR) d++; if (y > z * tv * RINK_NEAR) u++;
      }
      if (back < 6 && l < 6 && r < 6 && d < 6 && u < 6) return true;
    }
  }
  return false;
}
let beastMod = null;
function owBeastTick(s) {
  const I = s.inside, r = I?.room, list = I?.beasts || [];
  if (!r || !list.some((b) => b && !b.cat)) { if (s.owBeast?.room) s.owBeast.room.beastExtra = null; s.owBeast = null; return; }
  if (!beastMod) { beastMod = import('./gl/room-beasts.js').then((m) => { beastMod = m; }).catch(() => { beastMod = null; }); return; }
  if (beastMod instanceof Promise) return;
  const v = s.freeCam.view(), eye = v ? roomUV(s, r, v.x, v.y) : null, B = s.owBeast;
  const moved = !B || !B.eye !== !eye || (eye && Math.hypot(eye[0] - B.eye[0], eye[1] - B.eye[1]) > 0.5);
  if (B && B.room === r && B.fed === list && !moved) return;
  if (B?.room && B.room !== r) B.room.beastExtra = null;
  const batch = beastMod.beastsBatch(r.L, list, { eye: eye ? [eye[0], eye[1]] : null }), ver = (B?.ver || 0) + 1;
  s.owBeast = { room: r, fed: list, eye: eye ? [eye[0], eye[1]] : null, ver };
  r.beastExtra = batch.n ? { batch, ver } : null;
}
function owCatTick(s, now, hour) {
  const I = s.inside, r = I?.room;
  if (!r || !(I.beasts || []).some((b) => b?.cat)) { if (r) r.catLive = null; owCatStop(s); return; }
  if (!catMods) { catMods = Promise.all([import('./gl/room-beasts.js'), import('./gl/cat-gpu.js'), import('./room-cat-sound.js'), import('./gl/world.js')]).then(([b, g, v, w]) => { catMods = { b, g, v, w }; }).catch((e) => { console.warn('[one-world] no cats:', e?.message); catMods = null; }); return; }
  if (catMods instanceof Promise) return;
  // drawn by whichever thread is painting: the street's worker, sent his meshes and bones (glass/room-cats.js), or the page
  const { b, g, v, w } = catMods, R = footRoomCats(s.id) || w.glRoomCats(s.id);
  if (!R) return;
  // the coat: 480k shell triangles close up on a desktop; the coarse carve (a phone, or a cat past CAT_FAR_M) 60k on a
  // phone (docs/proposals/pets.md) and 160k on a desktop, about four layers on the long fur where it's a few pixels deep
  const phone = GL_TIER === 'phone';
  if (!s.owCat || s.owCat.R !== R) { owCatStop(s); s.owCat = { R, drawer: g.catDrawer(R, { furBudget: 480000, liteFurBudget: phone ? 60000 : 160000 }), voice: v.createCatSound() }; }
  const C = s.owCat, fv = s.freeCam.view(), me = fv ? roomUV(s, r, fv.x, fv.y) : null;
  // where everybody is, you first, so a cat can choose who to look at and go to
  const placed = new Map(placePeople(r.L, I.people, I.you).map((q) => [q.p.id, q.at]));
  const whereIs = (id) => (id === I.you ? me : placed.get(id) || null);
  const folk = () => [I.you, ...(I.people || []).map((p) => p.id)].map((id) => ({ id, at: whereIs(id) })).filter((x) => x.at);
  // how much light there is for his pupils: the lamps, and some of the day
  const h = Number.isFinite(hour) ? hour : 12, day = h > 6.5 && h < 19 ? 1 : 0.2;
  const light = Math.min(1, 0.8 * (r.lamp ? 1 : 0) + 0.6 * day);
  const f = b.catsFrame(r.L, I.beasts, { now: Date.now(), hour: h, whereIs, folk, lowOf: () => 1, drawer: C.drawer, lite: phone, eye: me, light, mouth: C.voice.mouth });
  r.catLive = { cats: f.cats, lamps: (r.lampsNow?.() || []).map((l) => ({ p: l.p, k: (l.k ?? 1) * 0.6 })), amb: null, by: R };
  C.voice.tick(f.voices);
  C.b = b;
}
// STROKING HIM WITH THE MOUSE, as on the Stage (room-stage.js): press on him and drag. He answers the spot under the
// pointer at once (catTouch), and every OW_PET_MS of stroking it's sent as the typed 'pet <cat> <spot>', so the server's
// ladder runs and everybody in the room sees him answer.
// the hand cursors: the themed open hand over something you can stroke, the closed one while you do
// (themed-cursor.js turns the inline 'grab'/'grabbing' into the theme's drawn hands)
const OW_HAND_OPEN = 'grab', OW_HAND_SHUT = 'grabbing';
// the cat under the pointer, or null (owCatPress and the hover both ask)
function owCatHitAt(s, ev, el) {
  const I = s.inside, r = I?.room, C = s.owCat, b = C?.b, W = catMods && !(catMods instanceof Promise) ? catMods.w : null;
  if (!r || !b || !W || !(I.beasts || []).some((x) => x?.cat)) return null;
  const box = el.getBoundingClientRect();
  const project = (p, w, h) => { const q = roomPt(r.M, p), at = W.glInteriorProject(s.id, q[0] + r.gx - s.gx, q[1] + r.gy - s.gy, q[2]); return at && at.f > 0 ? { x: at.x * w, y: at.y * h } : null; };
  return b.catHit(project, ev.clientX - box.left, ev.clientY - box.top, box.width, box.height, I.beasts);
}
function owCatPress(s, e, el) {
  const I = s.inside, r = I?.room, C = s.owCat, b = C?.b, W = catMods && !(catMods instanceof Promise) ? catMods.w : null;
  if (!r || !b || !W || !(I.beasts || []).some((x) => x?.cat)) return null;
  const box = el.getBoundingClientRect();
  const project = (p, w, h) => { const q = roomPt(r.M, p), at = W.glInteriorProject(s.id, q[0] + r.gx - s.gx, q[1] + r.gy - s.gy, q[2]); return at && at.f > 0 ? { x: at.x * w, y: at.y * h } : null; };
  const hitAt = (ev) => b.catHit(project, ev.clientX - box.left, ev.clientY - box.top, box.width, box.height, I.beasts);
  const hit = hitAt(e);
  if (!hit) return null;
  const v = s.freeCam.view(), me = v && roomUV(s, r, v.x, v.y), A = b.catActors().get(hit.id);
  if (!A || !me || Math.hypot(A.at[0] - me[0], A.at[1] - me[1]) > OW_CAT_REACH_M) { s.flash?.(`${hit.name || 'The cat'} is out of reach.`); return null; }
  const p = { id: hit.id, name: hit.name, spot: hit.spot, x: e.clientX, y: e.clientY, moved: 0, sent: 0 };
  b.catTouch(hit.id, { ...hit, down: true });
  el.style.cursor = OW_HAND_SHUT; s.owTouchPressed = true;
  const send = () => { s.foot.onMove('pet ' + p.name + ' ' + p.spot); p.sent = performance.now(); p.moved = 0; };
  return {
    move(ev) {
      p.moved += Math.hypot(ev.clientX - p.x, ev.clientY - p.y); p.x = ev.clientX; p.y = ev.clientY;
      const t = hitAt(ev);
      if (t && t.id === p.id) { p.spot = t.spot; b.catTouch(p.id, { ...t, down: true }); }
      if (p.moved > 30 && performance.now() - p.sent > OW_PET_MS) send();
    },
    up() { el.style.cursor = OW_HAND_OPEN; s.owTouchCursor = true; s.owTouchPressed = false; b.catTouch(p.id, null); if (!p.sent) send(); },
  };
}
// HANDS ON A DANCER (plugins/strippers), as on the Room Stage (room-stage.js tickleAt): with MIS on, press on a dancer
// the server marks `dancer` and drag. The spot is how far down her the pointer is, and every OW_DANCER_MS of it is sent
// as MIS's typed 'touch <name> <spot>', so the bouncer and the VIP room rule as they do for a typed touch.
// Somebody who's yours (a B.L.I.S.S. consort, plugins/consort: `keeper` is you) takes the same press as 'caress'.
const OW_DANCER_MS = 1800, OW_CARESS_MS = 1100;
let owTouchW = null;
const owMisOn = () => state.player?.mis_enabled === 1 || state.player?.mis_enabled === true;
const owTouchable = (s, p) => !!p && ((p.dancer && owMisOn()) || (p.keeper && p.keeper === s.inside?.you));
// the touchable person under the pointer, and the spot on them: { p, spot, hgt } or null
function owTouchAt(s, ev, el) {
  const I = s.inside, r = I?.room;
  if (!r?.L?.world || !(I.people || []).some((p) => owTouchable(s, p))) return null;
  if (!owTouchW) { owTouchW = import('./gl/world.js').then((m) => { owTouchW = m; }).catch(() => { owTouchW = null; }); return null; }
  if (owTouchW instanceof Promise) return null;
  const box = el.getBoundingClientRect();
  const project = (p) => { const q = roomPt(r.M, p), at = owTouchW.glInteriorProject(s.id, q[0] + r.gx - s.gx, q[1] + r.gy - s.gy, q[2]); return at && at.f > 0 ? { x: at.x * box.width, y: at.y * box.height } : null; };
  const x = ev.clientX - box.left, y = ev.clientY - box.top;
  let best = null;
  for (const p of I.people) {
    if (!owTouchable(s, p) || !Array.isArray(p.at)) continue;
    const base = (r.L.baseAt?.(p.at[0], p.at[1]) || 0) + (p.lift || 0);
    const a = project(r.L.world(p.at[0], p.at[1], base + 1.95)), b = project(r.L.world(p.at[0], p.at[1], base));
    if (!a || !b) continue;
    const hgt = Math.max(1, b.y - a.y), f = (y - a.y) / hgt, side = Math.abs(x - (a.x + b.x) / 2) / Math.max(12, hgt * 0.3);
    if (f < 0 || f > 1 || side > 1) continue;
    const spot = f < 0.09 ? 'hair' : f < 0.15 ? 'cheek' : f < 0.2 ? 'neck' : side > 0.6 && f < 0.55 ? (f < 0.3 ? 'shoulder' : 'hand') : f < 0.4 ? 'back' : f < 0.56 ? 'waist' : 'thigh';
    if (!best || hgt > best.hgt) best = { p, spot, hgt };
  }
  return best;
}
// the open hand over somebody you can touch (and nothing over anybody else)
function owTouchHover(s, e, el) {
  if (s.owTouchPressed) return;
  if (s.inside?.sat?.helm && s.owHelm) { const b = el.getBoundingClientRect(), c = b.width ? s.owHelm.ui.hover((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height, b.width, b.height) : null; el.style.cursor = c ? 'pointer' : ''; s.owTouchCursor = !!c; return; }
  const on = owTouchAt(s, e, el) || owCatHitAt(s, e, el) ? OW_HAND_OPEN : !s.owMorph && s.owHoist?.ui.kiosk?.over(e.clientX, e.clientY) ? 'pointer' : '';
  if (on) { el.style.cursor = on; s.owTouchCursor = true; } else if (s.owTouchCursor) { el.style.cursor = ''; s.owTouchCursor = false; }
}
function owDancerPress(s, e, el) {
  const hit = owTouchAt(s, e, el);
  if (!hit) return null;
  const spotAt = (ev) => owTouchAt(s, ev, el), r = s.inside.room, mine = !hit.p.dancer;
  const v = s.freeCam.view(), me = v && roomUV(s, r, v.x, v.y), name = String(hit.p.name).split(/\s+/)[0];
  if (!me || Math.hypot(hit.p.at[0] - me[0], hit.p.at[1] - me[1]) > OW_CAT_REACH_M + 0.3) { s.flash?.(`${name} is out of reach.`); return null; }
  const p = { spot: hit.spot, x: e.clientX, y: e.clientY, moved: 0, sent: 0 };
  el.style.cursor = OW_HAND_SHUT; s.owTouchPressed = true;
  const send = () => { s.foot.onMove((mine ? 'caress ' : 'touch ') + name + ' ' + p.spot); p.sent = performance.now(); p.moved = 0; };
  return {
    move(ev) {
      p.moved += Math.hypot(ev.clientX - p.x, ev.clientY - p.y); p.x = ev.clientX; p.y = ev.clientY;
      const t = spotAt(ev);
      if (t && t.p.id === hit.p.id) p.spot = t.spot;
      if (p.moved > 30 && performance.now() - p.sent > (mine ? OW_CARESS_MS : OW_DANCER_MS)) send();
    },
    up() { el.style.cursor = OW_HAND_OPEN; s.owTouchCursor = true; s.owTouchPressed = false; if (!p.sent) send(); },
  };
}
// THE KITCHEN AT THE ROOM'S OWN HOB (phase F), as on the Room Stage (room-stage.js onCook): kitchen-stage.js asks
// 'kitchen:open' what the room cooks with and where, and the street view answers with the room's kit and a host. The
// kitchen stands on a ring of the room's hob, its microwave or a worktop (room-cook.js cookFrame, the one you chose Cook
// at first), you're stood in front of it, and its pieces are a live part on the room ('cookExtra', gl/interiors.js
// drawExtra), drawn every frame. A close-up (a cut, the plate, the fridge) takes the camera and gives it back; the fridges
// and the microwave it draws itself leave the room's mesh till it shuts (room-interiors.js hideMesh). It picks through
// the matrix GLASS drew the room with (owKitchenMatrices), so a pan grabbed is the pan you see.
function owCookOpen(s, e) {
  const I = s?.inside, r = I?.room;
  if (!I || !r || !s.foot || !e?.detail) return;
  try { e.detail.kit = roomKitchenKit(r.L, r.seed || 1); } catch (err) { console.warn('[one-world] the kitchen kit:', err?.message); }
  const want = I.cookAt && performance.now() - I.cookAt.t < 20000 ? I.cookAt.id : null;
  I.cookAt = null;
  const frame = cookFrame(r.L, want);
  if (!frame) return;
  const canvas = s.root.querySelector('.ws-wrap canvas') || s.root.querySelector('canvas');
  let ver = 0;
  const host = {
    frame, canvas,
    show(v) {
      if (!v) { r.cookExtra = null; owCookCam(s, r, null); return true; }
      r.cookExtra = { batch: v.props, ver: ++ver };
      owCookCam(s, r, v.cam || null);
      return true;
    },
    view: () => I.cookHome || owSeat(s, r),
    cold: coldIn(r.L, frame),
    cookers: cookersIn(r.L, frame.stand?.piece),
    switchTo: (id) => { I.cookAt = { id, t: performance.now() }; s.foot.onMove('workspace'); },
    hide: (ids) => { const gone = [...(ids || []), ...(host.frame.oven ? [host.frame.oven.id] : [])]; r.hideMesh?.(gone); },
    setRing: (i) => { const f = cookFrame(r.L, host.frame.piece, i); if (f) { host.frame = f; host.cold = coldIn(r.L, f); } return host.frame; },
    matrices: () => owKitchenMatrices(s, r, host.frame),
    // the kitchen's drag to look, on your own feet: your own eye turns (kitchen-stage.js onMove 'look')
    turn: (dx, dy) => { const fv = s.freeCam.view(); if (fv) s.freeCam.aimAt(fv.yaw + dx * FOOT_DRAG * 180 / Math.PI, fv.pitch - dy * FOOT_DRAG); },
  };
  if (frame.oven) host.hide([]);
  e.detail.host = host;
  I.cooking = { room: r, stand: frame.stand };
  // on your feet in front of it, looking at it
  const st0 = frame.stand, v = s.freeCam.view();
  if (st0 && v) {
    if (I.sat) owStand(s);
    const k = r.L.spec?.unit === 'ft' ? FT_PER_M : 1;
    owTakeCam(s, r, { eye: r.L.world(st0.at[0], st0.at[1], 1.6 * k), yaw: st0.yaw, pitch: Math.max(-1.1, Math.min(0.3, st0.pitch)) }, () => {});
  }
}
function owCookClose(s) {
  const I = s?.inside;
  if (!I?.cooking) return;
  const r = I.cooking.room;
  I.cooking = null;
  if (r) { r.cookExtra = null; r.hideMesh?.(null); }
  owCookCam(s, r, null);
}
// a close-up's camera, or none: your own eye back where it was before the first one
function owCookCam(s, r, cam) {
  const I = s.inside;
  if (!I || !r) return;
  if (cam) { if (!I.cookHome) I.cookHome = owSeat(s, r); owTakeCam(s, r, cam, (c) => { I.cookCam = c; }); return; }
  if (I.cookHome) { owTakeCam(s, r, I.cookHome, () => {}); I.cookHome = null; }
  I.cookCam = null;
}
// walked off from where you were cooking: the kitchen shuts, as on the Stage (room-stage.js watchCookStand)
function owCookTick(s) {
  const I = s.inside, c = I?.cooking;
  if (!c?.stand || I.cookCam || c.room !== I.room) return;
  const v = s.freeCam.view(), at = v && roomUV(s, c.room, v.x, v.y);
  if (at && Math.hypot(at[0] - c.stand.at[0], at[1] - c.stand.at[1]) > c.stand.leave) { c.stand = null; window.dispatchEvent(new Event('kitchen:walkaway')); }
}
// The kitchen's frame (cm, gl/kitchen.js F) on GLASS's picture: through the room's frame and its matrix to the window's
// tiles, then the matrix GLASS last drew the rooms with. `vp` for its labels (toScreen), and `eye` and `ray` for its
// picks (pickPlane), all in the kitchen's frame. Null till GLASS has drawn a frame.
function owKitchenMatrices(s, r, F) {
  const W = owWorld(), at = W?.glInteriorVP?.(s.id);
  if (!at?.vp || !F) return null;
  const Fm = [F.x[0] * F.s, F.x[1] * F.s, F.x[2] * F.s, 0, F.y[0] * F.s, F.y[1] * F.s, F.y[2] * F.s, 0, F.z[0] * F.s, F.z[1] * F.s, F.z[2] * F.s, 0, F.o[0], F.o[1], F.o[2], 1];
  const Mt = r.M.slice(); Mt[12] += r.gx - s.gx - at.o[0]; Mt[13] += r.gy - s.gy - at.o[1];
  const vp = new Float32Array(mat4Mul(at.vp, mat4Mul(Mt, Fm))), inv = mat4Inv(vp, new Float64Array(16));
  if (!inv) return null;
  const hom = (x, y, z, w) => [inv[0] * x + inv[4] * y + inv[8] * z + inv[12] * w, inv[1] * x + inv[5] * y + inv[9] * z + inv[13] * w, inv[2] * x + inv[6] * y + inv[10] * z + inv[14] * w, inv[3] * x + inv[7] * y + inv[11] * z + inv[15] * w];
  const e = hom(0, 0, 1, 0), eye = [e[0] / e[3], e[1] / e[3], e[2] / e[3]];
  return { vp, eye, ray: (sx, sy) => { const p = hom(sx * 2 - 1, 1 - sy * 2, 1, 1), q = [p[0] / p[3] - eye[0], p[1] / p[3] - eye[1], p[2] / p[3] - eye[2]], n = Math.hypot(q[0], q[1], q[2]) || 1; return [q[0] / n, q[1] / n, q[2] / n]; } };
}
if (typeof window !== 'undefined') {
  window.addEventListener('kitchen:open', (e) => owCookOpen(st, e));
  window.addEventListener('kitchen:close', () => owCookClose(st));
  window.addEventListener('chem:open', (e) => owChemOpen(st, e));
  window.addEventListener('chem:close', () => owChemClose(st));
}
// THE CHEM BENCH (docs/proposals/chem-stage.md) at the lab of a room walked in GLASS, as at one on the Stage: chem-stage.js
// asks for a host (`chem:open`) and GLASS answers as room-stage.js does. The bench at work on a stage is the room's mesh
// built again with that stage's tools out ('working', drawn instead of the room's own through room-interiors.js
// override); what moves is hung on the room (the props 'chemExtra', the glassware 'chemGlass', the halos 'haloLive' and
// the coloured light 'chemGlows', put with the room's other glows into 'glowLive'); its camera is put on the street
// view's (owTakeCam), and you're back where you stood when it shuts. Only a lab that's out: a sealed Cachet has none.
// It decides nothing: chem-chain.js scores, the server rolls. GLASS keeps its own lens, so a close shot is a little wider
// than on the Stage, which takes the shot's fov.
function owChemOpen(s, e) {
  const I = s?.inside, r = I?.room;
  if (!r || !e?.detail || e.detail.host || document.getElementById('room-stage')) return;
  const lab = (r.L.placed || []).find((q) => q.lab && !q.annex);
  if (!lab) return;
  const C = { room: r, ver: 0, home: owSeat(s, r) }, opts = { seed: r.seed, lampOn: !!r.lamp };
  s.owChem = C;
  e.detail.host = {
    L: r.L, p: cachetInner(lab), canvas: s.root.querySelector('.ws-wrap canvas') || s.root.querySelector('canvas') || s.root, mount: s.root,
    project: (p, w, h) => owProject(s, p, w, h),
    // the room with the bench at work on `stage` (a stage's name, or true for its open bench cleared), or as it was
    work: (stage) => {
      if (s.owChem !== C || !r.override) return;
      if (!stage) { r.override(null); return; }
      r.override(buildRoom({ ...r.L, placed: r.L.placed.map((q) => (q.id === lab.id ? { ...q, working: stage } : q)) }, opts));
    },
    show: (v) => {
      if (s.owChem !== C) return false;
      if (!v) { owChemClear(r); return true; }
      const ver = ++C.ver;
      r.chemExtra = v.props?.n ? { batch: v.props, ver } : null;
      r.chemGlass = v.glass?.n ? { batch: v.glass, ver, glass: true } : null;
      r.haloLive = v.halos?.n ? { batch: v.halos, ver } : null;
      r.chemGlows = v.glows?.length ? v.glows : null;
      if (v.cam && s.inside?.room === r) owTakeCam(s, r, v.cam, (c) => { s.inside.chemCam = c; });
      return true;
    },
  };
}
function owChemClear(r) {
  if (r) { r.chemExtra = null; r.chemGlass = null; r.haloLive = null; r.chemGlows = null; }
}
function owChemClose(s) {
  const C = s?.owChem;
  if (!C) return;
  s.owChem = null;
  owChemClear(C.room); C.room.override?.(null);
  if (s.inside) s.inside.chemCam = null;
  if (C.home && s.inside?.room === C.room) owTakeCam(s, C.room, C.home, () => {});
}
// 'room_vat': somebody coming down a tube to a release vat (plugins/roomstage). True when you're walking a building in GLASS,
// which plays it in the room it's for when you're in it, or once you walk in within a few seconds.
export function freelookVat(msg) {
  const I = st?.inside;
  // ⚠ NOT IN THE ROOM YET IS NOT "NOT FOR US". A respawn's cue comes right behind its room_view, before GLASS has taken
  // the room; dropping it here left you stood at the street door. Kept for whichever of GLASS and the Stage opens it.
  if (!I) { if (st?.foot) owVatCues.push({ msg, at: Date.now() }); return false; }
  if (msg.zone === I.zone && st.owVat?.room === I.room && !preVeilUp('room-stage')) st.owVat.cycle.arrive(msg, I.you);
  else owVatCues.push({ msg, at: Date.now() });
  return true;
}
let wallMods = null;
// What's chalked on the room's slates (room-roll.js), pinned, taped or scratched on its walls (room-papers.js) and what's
// on its floor (room-mess.js), each painted when it changes.
const PAPERED = new Set(['corkboard', 'teamphoto', 'heightchart', 'cellwall', 'dutydesk']);   // (room-papers.js PAPER_FORMS)
let paintMods = null;
function owPaint(I, r) {
  if (!r.L) return [];
  if (I.slatesIn !== r.L) { I.slatesIn = r.L; I.slates = (r.L.placed || []).some((p) => p.form === 'slate'); I.papers = (r.L.placed || []).some((p) => PAPERED.has(p.form)); I.water = !!r.L.spec?.decor?.puddles?.length || (r.L.placed || []).some((p) => p.decor?.key === 'puddles'); I.waterList = null; }
  if (!I.slates && !I.papers && !I.water && !I.mess?.length) { I.messList = null; I.messOf = null; return []; }
  if (!paintMods) { paintMods = Promise.all([import('./room-roll.js'), import('./room-mess.js'), import('./room-papers.js')]).then(([roll, mess, papers]) => { paintMods = { roll, mess, papers }; }).catch((e) => { console.warn('[one-world] the slate and the floor would not load:', e?.message); paintMods = {}; }); return []; }
  if (!paintMods.roll) return [];
  try {
    if (I.messOf !== I.mess || I.messIn !== r.L) { I.messOf = I.mess; I.messIn = r.L; I.messList = paintMods.mess.messDecals(r.L, I.zone, I.mess); }
    if (I.water && !I.waterList) I.waterList = paintMods.mess.puddleDecals(r.L, I.zone, paintMods.mess.waterOf(r.L));
    return [...(I.waterList || []), ...(I.messList || []), ...((I.slates && paintMods.roll.rollDecals(r.L, I.pieces)) || []), ...((I.papers && paintMods.papers.paperDecals(r.L, I.pieces)) || [])];
  } catch (e) { if (!I.paintSaid) { I.paintSaid = true; console.warn('[one-world] the slate and the floor would not paint:', e?.message); } return []; }
}
function owDecals(s) {
  const I = s.inside, r = I?.room;
  if (!r) return;
  const more = [...owPaint(I, r), ...(I.helmDecals || []), ...(r.holoLock || []), ...(r.holoLift || []), ...(r.liftDial || []), ...(r.holoEnv || []), ...(I.vitalList || []), ...(I.vendDecals || []), ...(I.stadDecals || []), ...(I.holoDecals || []), ...(I.signDecals || []), ...(I.kioskDecals || [])];
  if (!(I.tags?.length || I.sheets?.length)) { r.wallDecals = null; r.decals = more.length ? more : null; return; }
  if (!wallMods) { wallMods = Promise.all([import('./room-tags.js'), import('./room-sheets.js')]).then(([t, sh]) => { wallMods = { t, sh }; sh.onArt(() => { if (st?.inside) st.inside.decalsFor = null; }, 'glass'); }).catch(() => { wallMods = null; }); return; }
  if (wallMods instanceof Promise) return;
  const joining = I.join?.set ?? null;
  if (I.decalsFor !== r || I.decalsTags !== I.tags || I.decalsSheets !== I.sheets || I.decalsJoin !== joining) {
    I.decalsFor = r; I.decalsTags = I.tags; I.decalsSheets = I.sheets; I.decalsJoin = joining;
    const L = r.L, { t, sh } = wallMods;
    let list = [];
    try {
      I.runs = I.sheets?.length ? sh.sheetRuns(L, I.sheets) : [];
      // every set but the one joining, as it rests: a whole set this browser has seen join drawn as one sheet
      const runs = I.runs.filter(({ g }) => g.set !== joining);
      list = [...(I.tags?.length ? t.tagDecals(L, I.tags) : []), ...sh.sheetDecals(L, runs, new Set(runs.filter(({ g }) => sh.isWhole(g) && owSeenJoin(r, g.set)).map(({ g }) => g.set)))];
    } catch (e) { console.warn('[one-world] the walls would not paint:', e?.message); }
    I.decalList = list;
  }
  owJoinTick(s, performance.now());
  r.wallDecals = I.decalList;
  const all = [...I.decalList, ...(I.joinDecals || []), ...more];
  r.decals = all.length ? all : null;
}
// THE JOIN (phase B), as on the Stage (room-stage.js startJoin, room-sheets.js createSheetScene): a whole set of sheets
// this browser hasn't seen join, a couple of seconds after you're in the room, closes up into one picture, its gold
// seams lit and its foil lettering coming up a slot at a time, the camera taken square onto it and given back. A click
// skips it. Seen once, it's drawn joined from then on (the Stage's own 'rs-joined' mark, so either view's join counts).
const OW_JOIN_WAIT_MS = 2200;
const owJoinKey = (r, set) => `rs-joined:${r.zone}:${set}`;
function owSeenJoin(r, set) { try { return localStorage.getItem(owJoinKey(r, set)) === '1'; } catch { return false; } }
function owJoinTick(s, now) {
  const I = s.inside, r = I?.room, sh = wallMods?.sh;
  if (!I || !r || !sh) return;
  if (I.join && I.join.room !== r) { I.join = null; I.joinDecals = null; I.joinCam = null; }
  if (!I.join) {
    if (!I.runs?.length || I.sat || I.talkCur || I.vatCam) return;
    if (I.joinWatch !== r) { I.joinWatch = r; I.joinFrom = now; return; }
    if (now - I.joinFrom < OW_JOIN_WAIT_MS) return;
    const pick = I.runs.find(({ g }) => sh.isWhole(g) && !owSeenJoin(r, g.set));
    if (!pick || !sh.sheetDecals(r.L, [pick]).length) return;
    const seat = owSeat(s, r);
    if (!seat) return;
    I.join = { room: r, set: pick.g.set, scene: sh.createSheetScene({ L: r.L, run: pick.run, g: pick.g, width: pick.width, height: pick.height, seat, aspect: () => { const c = s.root.querySelector('canvas'); return c && c.clientHeight ? c.clientWidth / c.clientHeight : 16 / 9; }, now }) };
  }
  const f = I.join.scene.frame(now);
  if (f.done) {
    try { localStorage.setItem(owJoinKey(r, I.join.set), '1'); } catch { /* it plays again, that's all */ }
    I.join = null; I.joinDecals = null; I.joinCam = null; I.decalsFor = null;
    return;
  }
  I.joinDecals = f.decals;
  if (f.cam) owTakeCam(s, r, f.cam, (c) => { I.joinCam = c; });
}
// Where you stand and look, as the Stage's camera ('seat': eye in the room's frame, yaw, pitch, fov), for a shot that
// starts from you and comes back to you.
// AT A COMPUTER (plugins/citynet, panels/citynet.js): the camera sits square in front of its screen, its lens framing the
// glass, as the podium frames Brand New You. You're still yourself: the mouse looks round the room, and holding Q or E
// turns your head (freelookSpin). freelookTerminal(null) puts the camera back where you stood.
export function freelookTerminal(furnId) {
  const s = st, I = s?.inside, r = I?.room;
  if (!s || s.warm || !r?.L) return false;
  if (!furnId) {
    const T = s.owTerm; s.owTerm = null;
    // ⚠ STILL SAT: you came to the screen from the chair, and leaving it (Esc, or out of F2's full screen and off) leaves
    // you in the chair, so Get up or a step stands you. Lost, you stood on the seat with nothing to get up from.
    if (!I.sat && T?.sat && (r.L.placed || []).some((q) => q.id === T.sat.piece)) I.sat = T.sat;
    if (I.termCam || T) { I.termCam = null; s.foot?.spin.clear(); if (T?.home && (T.room === r || T.zone === I.zone)) owTakeCam(s, r, T.home, () => {}); }
    return true;
  }
  const p = (r.L.placed || []).find((q) => q.id === furnId);
  if (!p || p.form !== 'pcdesk') return false;
  // the plan may be in feet (spec.unit): the desk's own numbers are metres, so they're scaled to it
  const k = r.L.spec?.unit === 'ft' ? FT_PER_M : 1;
  // used from your feet, you sit in the desk's chair first: the camera alone would leave your body crouched
  // at the screen's eye, half into the floor
  if (!I.sat) {
    let best = null, bd = DESK_REACH * k;
    for (const q of r.L.seats || []) {
      if (q.lie || q.kind === 'toilet') continue;
      const d = Math.hypot(q.u - p.u, q.v - p.v);
      if (d < bd) { bd = d; best = q; }
    }
    const chair = best && (pieceById(s, best.piece) || (r.L.placed || []).find((q) => String(q.id) === String(best.piece)));
    if (chair) owSit(s, chair, best.verb);
  }
  const S = pcdeskScreen({ ...p, w: p.w / k, d: p.d / k, h: p.h / k }), [fu, fv] = facing(p.turn), su = -fv, sv = fu;
  const P = (x, z) => [p.u + (su * x + fu * z) * k, p.v + (sv * x + fv * z) * k];
  const D = 0.78, y = (p.y0 || 0) + S.y * k;
  const at = P(S.x, S.z), eye = P(S.x + S.face[0] * D, S.z + S.face[1] * D);
  const E = r.L.world(eye[0], eye[1], y), A = r.L.world(at[0], at[1], y);
  s.owTerm = { room: r, zone: I.zone, sat: s.owTerm?.sat || I.sat || null, home: s.owTerm?.home || owSeat(s, r) };
  owTakeCam(s, r, { eye: E, yaw: Math.atan2(A[0] - E[0], A[2] - E[2]), pitch: 0, hfov: 2 * Math.atan((S.w * 0.62) / D) * 180 / Math.PI }, (c) => { I.termCam = c; });
  return true;
}
// The computer desk beside the seat you're in (a desk chair at a PC), within arm's reach of it, or null
const DESK_REACH = 1.6;
function deskBeside(s, r, seatPiece) {
  const L = r?.L, at = seatPiece && (L?.placed || []).find((q) => q.id === seatPiece.id);
  if (!at) return null;
  let best = null, bd = DESK_REACH * (L.spec?.unit === 'ft' ? FT_PER_M : 1);
  for (const q of L.placed || []) {
    if (q.form !== 'pcdesk') continue;
    const d = Math.hypot(q.u - at.u, q.v - at.v);
    if (d < bd) { bd = d; best = q; }
  }
  return best ? pieceById(s, best.id) || best : null;
}
// The desk beside your chair only while you're looking its way: then F uses it; looking elsewhere, F is what you face and 1 gets you up
const DESK_FACE_DEG = 55;
function deskFaced(s, r, desk, v) {
  const at = desk && (r.L.placed || []).find((q) => q.id === desk.id);
  if (!at || !v) return null;
  const q = roomPt(r.M, r.L.world(at.u, at.v, 0)), dx = r.gx + q[0] - (s.gx + v.x), dy = r.gy + q[1] - (s.gy + v.y);
  const d = ((Math.atan2(dx, -dy) * 180 / Math.PI - v.yaw) % 360 + 540) % 360 - 180;
  return Math.abs(d) <= DESK_FACE_DEG ? desk : null;
}
// Q and E held at a computer: the keys go to the machine, so it says when one is held to turn your head
export function freelookSpin(k, down) { const f = st?.foot; if (!f || (k !== 'q' && k !== 'e')) return; if (down) f.spin.add(k); else f.spin.delete(k); }

function owSeat(s, r) {
  const v = s.freeCam.view(), at = v && roomUV(s, r, v.x, v.y);
  if (!at) return null;
  const y = (v.yaw || 0) * Math.PI / 180, ahead = roomUV(s, r, v.x + Math.sin(y) * OW_AHEAD, v.y - Math.cos(y) * OW_AHEAD);
  if (!ahead) return null;
  const eye = r.L.world(at[0], at[1], (v.z - r.M[14]) / (Math.hypot(r.M[4], r.M[5], r.M[6]) || 1));
  const a = r.L.world(at[0], at[1], 0), b = r.L.world(ahead[0], ahead[1], 0);
  return { eye, yaw: Math.atan2(b[0] - a[0], b[2] - a[2]), pitch: v.pitch || 0, fov: 72 };
}
// A shot of the Stage's ({ eye in the room's frame, yaw, pitch }) put on the street view's camera: where it stands, the way
// it looks, and its eye height handed to 'hold' ({ z }, which the stand line reads).
function owTakeCam(s, r, cam, hold) {
  const v = s.freeCam.view();
  if (!v) return;
  const T = (p) => { const q = roomPt(r.M, p); return [r.gx + q[0], r.gy + q[1], q[2]]; };
  const E = T(cam.eye), F = T([cam.eye[0] + Math.sin(cam.yaw), cam.eye[1], cam.eye[2] + Math.cos(cam.yaw)]);
  s.freeCam.rebase(E[0] - (s.gx + v.x), E[1] - (s.gy + v.y));
  s.freeCam.aimAt(Math.atan2(F[0] - E[0], -(F[1] - E[1])) * 180 / Math.PI, cam.pitch || 0);
  // the shot's own lens, as a multiplier on GLASS's (72 degrees across, owSeat): arrange frames the room with a 30
  // degree lens from well back, and through GLASS's own that left the room a speck in the middle of the city
  // (a shot that knows its lens across, 'hfov', gives it; the podium's fills the view with the set, so it needs the width)
  const across = Number.isFinite(cam.hfov) ? cam.hfov : cam.fov;
  const lens = Number.isFinite(across) ? Math.max(0.5, Math.min(4, Math.tan(36 * Math.PI / 180) / Math.tan(across * Math.PI / 360))) : null;
  hold({ z: E[2], lens });
}
// The view with a taken shot's lens on it (owTakeCam's 'lens'), for the arrange mode and the chem bench, or null
function owLensView(s) {
  const I = s?.inside, c = I && (I.arrangeCam || I.chemCam || I.pokerCam || I.morphCam || I.termCam);
  if (!c?.lens) return null;
  const v = s.freeCam.view();
  return v ? { ...v, fov: (c.whole ? 1 : v.fov || 1) * c.lens } : null;
}
// `room_tags`, `room_sheets` and `room_mess`: the paint on the walls, or what's on the floor, of the room you're walking in GLASS changed. True when it was that room.
export function freelookWalls(msg, kind) {
  const I = st?.inside;
  if (!I || (msg.zone && msg.zone !== I.zone)) return false;
  if (kind === 'tags') I.tags = msg.tags || []; else if (kind === 'mess') I.mess = msg.mess || []; else I.sheets = msg.sheets || [];
  return true;
}
let glWorldMod = null;   // gl/world.js, for GLASS's context (owTvTick)
function owTvTick(s, now) {
  const I = s.inside, set = I && (I.pieces || []).find((p) => p.arche === 'screen' && !p.annex);
  if (!set) { if (s.owTv) { s.owTv.stop(); s.owTv = null; } return; }
  // the Broadcast room's set, on by itself with the prologue's words (tv-words.js): it wins over whatever's on
  { const tw = tvWordsScreen(now); if (tw) { if (I.room) I.room.screen = tw; return; } }
  if (!s.owTv) {
    if (!roomTvMod) { roomTvMod = import('./room-tv.js').then((m) => { roomTvMod = m; }).catch(() => { roomTvMod = null; }); return; }
    if (roomTvMod instanceof Promise || !roomTvMod.createWallTv) return;
    // GLASS's own context, so the Gameday's park draws on it and is never copied off the GPU (gl-core.md phase 6)
    if (!glWorldMod) { glWorldMod = import('./gl/world.js').then((m) => { glWorldMod = m; }).catch(() => { glWorldMod = false; }); return; }
    if (glWorldMod instanceof Promise) return;
    // ⚠ WAIT FOR THE SCENE'S CONTEXT: the set keeps the one it's made with, and made with none it never shows the park
    // ⚠ BUT NOT WHILE THE STREET'S WORKER PAINTS THE ROOM (footWorkerInside): the page has no scene then, and waiting for
    // one meant no set was ever made and every `watch` came up in the popup (2026-12-16). Made with none, the set's
    // picture is its canvas, which goes to the worker (glass/room-carry.js)
    const worker = !!s.offThread, sceneGl = glWorldMod && !worker ? glWorldMod.glSceneGL(s.id) : null;
    if (glWorldMod && !worker && !sceneGl) return;
    s.owTv = roomTvMod.createWallTv(s.root, { onChange: () => {}, gl: sceneGl });
    s.owTvOnGl = !!sceneGl;
    return;
  }
  // made on the page's context before the worker took the room: while it's off, made again without, or turning it on
  // would bring the whole room back to the page
  if (s.owTvOnGl && !s.owTv.on && s.offThread) { s.owTv.stop(); s.owTv = null; return; }
  // a set somebody in the room has on (`tv` on room_view and room_people, plugins/roomstage setOn): it comes on here
  // too, the public one first, and goes off when they turn it off, unless you turned it on (room-stage.js syncTv)
  if (I.npcTv && !s.owTv.on && !I.npcTvAsked) { I.npcTvAsked = true; I.tvFromNpc = true; s.foot.onMove(`watch ${(I.pieces.find((p) => p.arche === 'screen' && p.public && !p.annex) || set).name}`); }
  if (!I.npcTv && I.tvFromNpc && s.owTv.on) { I.tvFromNpc = false; s.owTv.off(); }
  const r = I.room;
  if (!s.owTv.on) { if (r) r.screen = null; s.owTvBoot = null; return; }
  // under mouse look nothing hovers, so the crosshair lights the set's buttons
  if (s.owGlassEl && document.pointerLockElement === s.owGlassEl) {
    const b = s.owGlassEl.getBoundingClientRect();
    owTvHover(s, { clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }, s.owGlassEl);
  }
  // a set with a `boot` plays it each time it comes on, the broadcast opening out of it (room-tv.js paintBoot)
  const boot = set.boot, m = roomTvMod && !(roomTvMod instanceof Promise) ? roomTvMod : null;
  if (boot && s.owTvBoot == null) s.owTvBoot = now;
  const bt = boot ? (now - s.owTvBoot) / 1000 : Infinity;
  const fresh = s.owTv.paint(now, 1);
  if (m?.paintBoot && bt < m.BOOT_S) {
    const c = s.owBootCanvas || (s.owBootCanvas = document.createElement('canvas'));
    if (c.width !== s.owTv.canvas.width) { c.width = s.owTv.canvas.width; c.height = s.owTv.canvas.height; }
    m.paintBoot(c, s.owTv.canvas, bt, boot);
    s.owTvVer = (s.owTvVer || 0) + 1;
    if (r) r.screen = { canvas: c, ver: s.owTvVer, opaque: true };   // (paintBoot blacks it first)
    return;
  }
  // the park live on GLASS's context, put together with the page on the GPU (room-tv.js screen)
  const tex = s.owTv.screen?.();
  if (tex) { if (r) r.screen = { tex, ver: 0 }; return; }
  if (fresh || (boot && r?.screen?.canvas !== s.owTv.canvas)) s.owTvVer = (s.owTvVer || 0) + 1;
  if (r) r.screen = { canvas: s.owTv.canvas, ver: s.owTvVer || 0, opaque: s.owTv.opaque };
}
// THE SET UNDER THE POINTER (phase B), as on the Stage (room-stage.js tvPoint): its screen's corners put on the picture by
// the matrix GLASS drew the room with, and the pointer's place on them (room-tv.js quadUV). Over it the set's own buttons
// show and take a click, and the wheel changes the channel, a notch a station.
let owWorldMod = null;
const owWorld = () => { if (!owWorldMod) owWorldMod = import('./gl/world.js').then((w) => { owWorldMod = w; }).catch(() => { owWorldMod = null; }); return owWorldMod instanceof Promise ? null : owWorldMod; };
function owTvPoint(s, e, el) {
  const I = s.inside, r = I?.room, W = owWorld(), m = roomTvMod && !(roomTvMod instanceof Promise) ? roomTvMod : null;
  if (!r || !s.owTv?.on || !W || !m?.quadUV) return null;
  const set = (I.pieces || []).find((p) => p.arche === 'screen' && !p.annex), all = r.screensNow?.() || [];
  const sc = all.find((q) => String(q.id) === String(set?.id)) || all[0];
  if (!sc) return null;
  const box = el.getBoundingClientRect();
  const q = sc.quad.map((p) => { const t = roomPt(r.M, p), at = W.glInteriorProject(s.id, t[0] + r.gx - s.gx, t[1] + r.gy - s.gy, t[2]); return at && at.f > 0 ? { x: at.x * box.width, y: at.y * box.height } : null; });
  return m.quadUV(q, e.clientX - box.left, e.clientY - box.top);
}
function owTvHover(s, e, el) { if (s.owTv) s.owTv.touching(!!owTvPoint(s, e, el)); }
// A press on one of the set's own buttons, seated or standing, by the pointer or by the crosshair (footUse): true when it
// took one. Not while something else has the camera (the PC, the card table, the hob).
function owTvPress(s, e, el) {
  if (!s.owTv?.on || SEAT_HELD.some((c) => s.inside?.[c])) return false;
  const on = owTvPoint(s, e, el), btn = on && s.owTv.buttonAt(on.u, on.v);
  if (!btn) return false;
  btn.click();
  return true;
}
const OW_TV_NOTCH = 100, OW_TV_GAP_MS = 220, OW_TV_IDLE_MS = 400;
function owTvWheel(s, e, el) {
  if (!owTvPoint(s, e, el)) return false;
  const W = s.owTvWheel || (s.owTvWheel = { sum: 0, at: 0, stepped: 0 }), now = performance.now();
  if (now - W.at > OW_TV_IDLE_MS) W.sum = 0;
  W.at = now;
  W.sum += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  if (Math.abs(W.sum) >= OW_TV_NOTCH && now - W.stepped > OW_TV_GAP_MS) { s.owTv.step(W.sum < 0 ? 1 : -1); W.sum = 0; W.stepped = now; }
  return true;
}
// THE LIFT CAR (phase E): which copy of a room this view has drawn is the one to take: for a car, the one open onto the
// landing it's parked at (`lift.parked` on room_view), or with none said, its lowest; anything else has one copy.
function liftCopy(s, zone, lift) {
  const all = (s.interiors || []).filter((r) => r.zone === zone);
  if (all.length < 2) return all[0] || null;
  return (lift?.parked && all.find((r) => r.stop === lift.parked)) || all.reduce((a, b) => (b.M[14] < a.M[14] ? b : a));
}
// Ridden to another floor: the same spot in the car, in its copy there, and facing as you were.
function owRide(s, was, now) {
  const v = s.freeCam.view(), at = v && roomUV(s, was, v.x, v.y);
  if (!at) return;
  const P = roomPt(now.M, now.L.world(at[0], at[1], 0));
  s.freeCam.rebase(now.gx + P[0] - (s.gx + v.x), now.gy + P[1] - (s.gy + v.y));
}
function owStairTick(s) {
  const I = s.inside, go = I?.stairTo;
  if (!go) return;
  I.stairTo = null;
  const r = go.room, L = r.L, back = (L.spec.openings || []).find((q) => q.to === go.from), v = s.freeCam.view();
  if (L.spec.void && v) { owArrive(s, r, go.from, go); return; }   // a prologue cube: just inside, as you walked
  // ⚠ A STAIR IS WALKED ON, NOT ARRIVED AT. The flight is crossed partway up (room-layout.js `cross`), and standing
  // you at openingInside put you off its far end: a few steps up, then shot to the top (or down to the foot). Both
  // rooms are in the city's one frame and their flights are the same treads, so you stay where you are on it.
  if (back?.kind === 'stair') return;
  const there = back && openingInside(L, back);
  if (!there || !v) return;
  // openingInside's yaw is in the layout's own x and z (L.world), so the step that says which way is taken there
  const W = L.world(there.at[0], there.at[1], 0), P = roomPt(r.M, W), Q = roomPt(r.M, [W[0] + Math.sin(there.yaw), W[1], W[2] + Math.cos(there.yaw)]);
  s.freeCam.rebase(r.gx + P[0] - (s.gx + v.x), r.gy + P[1] - (s.gy + v.y));
  s.freeCam.aimAt(Math.atan2(Q[0] - P[0], -(Q[1] - P[1])) * 180 / Math.PI, v.pitch);
}
// How high the floor under you is inside, in tiles: the room's storey and its own ground there (a flight's steps, a
// raised floor), put through its matrix. On the ground floor it's the street's 0, so the eye is FPS_EYE above it as
// outside; upstairs it's the storey's height, which before this left you looking at the floor above from the one below.
function owFloorZ(s) {
  const r = s.inside?.room, v = s.freeCam.view();
  if (!r || !v) return 0;
  const p = roomUV(s, r, v.x, v.y), L = r.L;
  // (from the height you stood at last, so under a spiral's high side you stay on the floor: room-layout.js overhead)
  const g = p && L.groundAt ? L.groundAt(p[0], p[1], s.inside.groundOf === r ? s.inside.ground : undefined) || 0 : 0;
  s.inside.ground = g; s.inside.groundOf = r;
  if (p) owClimb(s, L, p);
  return roomPt(r.M, L.world(p ? p[0] : 0, p ? p[1] : 0, g))[2];
}
// The floor your eye stands over, a frame at a time: a stool or a sofa you walk up onto is a step up, not a jump of its
// whole height in one frame (0.6 m, two metres inside No Regerts, 2026-12-25). A stair rises slower than this so it isn't
// behind you on one, and a lift's landing or being stood somewhere else is there at once.
function owFloorShown(s, dt, now) {
  const z = owFloorZ(s), q = s.floorShown, by = LIFT_MPS * METRE * dt;
  const at = !q || now - q.t > 250 || Math.abs(z - q.z) > 1.5 * METRE ? z : q.z + Math.max(-by, Math.min(by, z - q.z));
  s.floorShown = { z: at, t: now };
  return at;
}
// ON A SHIP'S LADDER OR A COMPANION (flags.room.stair `form`) the climb sets the pace, as the Stage's room-walk.js has it
// (room-layout.js climbPace): hand over hand at LADDER.climb, no running. Off it, the walk's own pace comes back. The
// first ladder of a visit says how it's climbed, since W up a ladder is nothing a street walker has met before.
const OW_WALK_MS = 1.4;
function owClimb(s, L, p) {
  const I = s.inside, k = climbPace(L, p[0], p[1], OW_WALK_MS);
  if (k === (I.climbK ?? 1)) return;
  I.climbK = k;
  footPaceSync(s);
  if (k < 1 && !s.ladderTold) { s.ladderTold = true; s.flash?.('On the ladder: W climbs, S backs down.', 4000); }
}
// `room_view` for a room this view has drawn: stay in GLASS. True when it's taken; the Stage opens otherwise.
// whether you're walking round inside a building in GLASS, so the server's indoor close doesn't park the view
export function freelookInside() { return !!st?.inside; }
// A reconnect lost the server's note that you're out in the street, so nothing more came: no traffic, no people, no car
// parked since. A footstep onto the tile you're on is taken up again and answered (plugins/freelook cmdFootstep).
export function freelookRejoin() { const f = st?.foot; if (f && !st.warm && !st.inside && !f.pending) f.onMove(`footstep ${f.tile.gx} ${f.tile.gy}`); }
// The room you're in and the rooms its doorways and stairs open into, by key (interiors-near.js interiorTuneFor). Kept on
// the room, so it's worked out once per room and not every frame.
function interiorHere(room, rooms = []) {
  if (!room) return null;
  // TWO STEPS OUT: the rooms joined to yours, and the rooms joined to them. So by the top of the stair the landing's
  // doors and the next flight are built too, and nothing on that floor is left to load once you're up.
  if (room._here && room._hereOf === rooms) return room._here;
  const joins = (r) => joinedKeys(r);
  const byKey = new Map((rooms || []).map((r) => [r.key, r]));
  const one = new Set([room.key, ...joins(room)]), out = new Set(one);
  for (const k of one) for (const t of joins(byKey.get(k))) out.add(t);
  room._here = out; room._hereOf = rooms;
  return out;
}
// The same, and during a lift ride the rooms at the landing it stops at too (freelookRide `to`): the car's copy there,
// its landing and the rooms off it, built and on the graphics card before the doors open. Without it they came in a
// room a frame after you arrived, the car you stood in first (Solenne floor 6, 2026-12-22). One Set while it holds, so
// the street's worker isn't sent a new one every frame.
function owHereNow(s) {
  let base = interiorHere(s.inside.room, s.interiors);
  const R = s.owLD?.ride, up = base && owStairsNear(s);
  if (up?.some((k) => !base.has(k))) {
    // (one Set while it holds, as for the ride below)
    const sig = up.join('|'), N = s.owUpHere;
    base = N && N.of === base && N.sig === sig ? N.set : (s.owUpHere = { of: base, sig, set: new Set([...base, ...up]) }).set;
  }
  if (!base || !R?.to || !(performance.now() < R.until) || base.has(R.to)) return base;
  const to = (s.interiors || []).find((r) => r.key === R.to);
  if (!to) return base;
  if (R.hereOf !== base || R.hereTo !== to) { R.hereOf = base; R.hereTo = to; R.here = new Set([...base, ...interiorHere(to, s.interiors)]); }
  return R.here;
}
// Whether the street view is up on foot with this room's building in it, so a room_view for it can be taken (dispatch.js
// waits on it for the room button's `world`).
// Whether the street view's own loading veil is still up (its first builds not done)
// (or, opened on a seat's scene with no loading screen, its first few paints: `pageFirst`)
export function freelookVeiled() { return !!(st && ((st.pageFirst && !st.pageFirst.done) || document.getElementById(st.id + '-veil'))); }
// Drawn enough to be seen: a paint for what the seat's scene hadn't got (the people, the street doors), then the first
// quick one, and never more than PAGE_FIRST_N. ⚠ NOT TILL ONE'S QUICK: on a busy machine none was, and the seat's last
// frame stood there 1.3 s after the street was drawn (2026-12-27).
const PAGE_FIRST_MS = 120, PAGE_FIRST_N = 3, PAGE_FIRST_MAX_MS = 5000;
const PAGE_FIRST_EASE_MS = 20000;   // how long what the seat hadn't built is built a little at a time (frame's `budget`), when there's no worker to take over
function pageFirstTick(P, ms) {
  P.n++;
  if ((P.n > 1 && ms < PAGE_FIRST_MS) || P.n >= PAGE_FIRST_N || performance.now() - P.t0 > PAGE_FIRST_MAX_MS) P.done = performance.now();
}
// Whether the street view has what's round you before its loading screen lifts: the map window, and every room within
// WORLD_READY_TILES of you built whole (room-interiors.js meshReady, which asks for it, so they build behind the veil).
const WORLD_READY_TILES = 1.5;
function worldReady(s) {
  if (!s || !s.map) return false;
  const v = s.freeCam.view(), ex = s.gx + (v?.x || 0), ey = s.gy + (v?.y || 0);
  return readyNear(s.interiors || [], [ex, ey, v?.z], WORLD_READY_TILES);
}
// ⚠ ONLY THE ROOMS ROUND YOU, IN 3-D, AND NEVER MORE THAN THE MESH CACHE HOLDS. This asked every room of the building
// for its mesh, on every floor, and the Solenne's ~100 (its flats and a lift copy at each landing) are more than
// room-interiors.js keeps (BUILT_KEEP 32): each build evicted another, the check never came true, and the veil stayed
// up rebuilding meshes until the tab ran out of memory (2026-11-25). A room off your floor is built as you near it.
const READY_MAX = 24;
// The boxes of your building's rooms nearest your eye, in world tiles ([x0, y0, x1, y1, z0, z1]), as many as the birds'
// shader takes (gl/fauna.js INDOOR_MAX). Worked out again a few times a second, and at once in another room.
function indoorBoxes(s) {
  const I = s.inside, now = performance.now(), K = s.indoorsAt;
  if (K && K.room === I.room && now - K.t < 400) return K.boxes;
  const v = s.freeCam.view(), x = s.gx + (v?.x || 0), y = s.gy + (v?.y || 0), z = v?.z || 0;
  const far = (b) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]), Math.max(b[4] - z, 0, z - b[5]));
  const boxes = (s.interiors || []).filter((r) => r.box && r.gx === I.gx && r.gy === I.gy).map((r) => [far(r.box), r.box.slice(0, 6)])
    .sort((a, b) => a[0] - b[0]).slice(0, 8).map((e) => e[1]);
  s.indoorsAt = { room: I.room, t: now, boxes };
  return boxes;
}
function readyNear(rooms, eye, reach) {
  const z = Number.isFinite(eye[2]) ? eye[2] : null, near = [];
  for (const r of rooms) {
    if (!r.box || !r.meshReady) continue;
    const dx = Math.max(r.box[0] - eye[0], 0, eye[0] - r.box[2]), dy = Math.max(r.box[1] - eye[1], 0, eye[1] - r.box[3]);
    const dz = z == null ? 0 : Math.max(r.box[4] - z, 0, z - r.box[5]), d = Math.hypot(dx, dy, dz);
    if (d <= reach) near.push([d, r]);
  }
  near.sort((a, b) => a[0] - b[0]);
  // every one is asked (meshReady starts its build), so no early out
  let ok = true;
  for (const [, r] of near.slice(0, READY_MAX)) if (!r.meshReady()) ok = false;
  return ok;
}
// Whether the building you've walked into is ready to be seen: every room of it the street view has is built whole
// (room-interiors.js meshReady), so the loading veil can stay up over the rooms building and the people arriving
// (dispatch.js roomVeilOff) and you're never shown a room half there.
// Whether you were put in the room you're in (printed at a vat, a login, a teleport) and it isn't all on screen yet.
export const freelookJumped = () => !!st?.inside?.jumped && !freelookRoomsReady();
export function freelookRoomsReady() {
  const s = st, I = s?.inside;
  if (!I) return true;
  // ⚠ THE ROOM YOU'RE IN, BUILT, AND THE STREET ROUND IT. readyNear skips a room with no box or no mesh yet, so with
  // the map window still out or the building's doorway not yet measured (interiorsLater) every list came back empty
  // and "ready": the veil lifted on a bare field with no city and no flat (Solenne 24, 2026-12-07).
  if (!s.map || s.interiorsLater) return false;
  if (!I.room?.box || typeof I.room.meshReady !== 'function' || !I.room.meshReady()) return false;
  // ⚠ AND ON THE SCREEN, NOT ONLY BUILT. A room's mesh goes to the graphics card in slices and isn't drawn till the last
  // is up, and a vat hall's fluid and tubes come after it, so waking there showed the street through its walls
  // (2026-12-27). The page's own layer says so (glInteriorUp); while the worker paints, its street has to be in.
  // (`vatSoon`: your arrival is the page's to draw, so the worker's picture of the hall won't do)
  if (s.offThread ? I.room.vatSoon || !footReady(s.id) || !footRoomUp(s.id, I.room.key) : !glInteriorUp(s.id, I.room.key)) return false;
  const v = s.freeCam?.view?.();
  const mine = (s.interiors || []).filter((r) => r.gx === I.gx && r.gy === I.gy);
  // and every room a stair or doorway joins to yours, however far: the floor up and the floor down are whole before
  // you're shown in (interiorHere). Each is asked, so no early out.
  const here = interiorHere(I.room, s.interiors);
  let ok = readyNear(mine, [s.gx + (v?.x || 0), s.gy + (v?.y || 0), v?.z], WORLD_READY_TILES);
  if (here) for (const r of mine) if (here.has(r.key) && r.meshReady && !r.meshReady()) ok = false;
  // a set in your room: its pictures compile under the veil too (tv-stage.js warmTvPictures)
  if ((I.pieces || []).some((p) => p.arche === 'screen')) { warmTvPictures(); if (tvWarmHolds()) ok = false; }
  return ok;
}
// ── THE CITY PAST THE GLASS, FROM THE WORKER (sixty-fps.md, "The cached outlook", step 3) ─────────────────────────────
// Inside a room under its roof, the high-floor city (glass/outlook.js createOutlook) paints six faces
// of the city in a worker, and the frame hands them to GLASS as v.pano (gl/pano.js): once all six are in, the frame
// builds no city (windshield.js panoOnly) and the faces stand for it. The server's room_outlook for the room says
// where it stands; dispatch.js hands it here as well as to the Stage (freelookOutlook). A room of the same building
// moves the view (its place), as the Stage moves it; another building, the street door or RENDER_TUNE.panoCity 0 stops it.
// ⚠ THE WORKER REPAINTS WHILE YOU'RE INSIDE, about twenty faces a second, off the page. That's what keeps the traffic
// past the glass moving; it's the Stage's own rule.
const outlookMsgs = new Map();
let outlookMod = null;
// THE SIDE OF A FLAT'S EN-SUITE DOOR YOU'RE ON (plugins/roomstage `room_here`): the server moved you between the flat
// and its en-suite (a typed `in` or `out`), which are one room, so no room_view comes. Stood just across the door on
// the side it says, as the Stage's annexStand and roomStand do; already on that side, nothing moves.
export function freelookHere(msg) {
  const s = st, I = s?.inside, r = I?.room, L = r?.L;
  if (!I || !L?.annex || !L.spec?.annex?.door || (msg.zone !== I.zone && r.zone !== msg.zone)) return false;
  const v = s.freeCam.view(), now = v && roomUV(s, r, v.x, v.y);
  if (!now) return false;
  const want = msg.here !== msg.zone;
  if (inAnnex(L, now[1], now[0]) === want) return true;
  const u = (L.spec.annex.door[0] + L.spec.annex.door[1]) / 2, at = want ? [u, L.annex.v0 + 0.6] : [u, L.d - 0.6];
  const P = roomPt(r.M, L.world(at[0], at[1], 0));
  s.freeCam.rebase(r.gx + P[0] - (s.gx + v.x), r.gy + P[1] - (s.gy + v.y));
  s.owCardAt = 0;
  return true;
}
// Your tickets changed (plugins/stands `room_tickets`): a seat door's card lists them (oneworld-card.js glassActs)
export function freelookTickets(msg) {
  const I = st?.inside;
  if (!I) return;
  I.tickets = msg.tickets || [];
  st.owCardAt = 0;
}
// The rink or the ballpark your room looks onto (room-rink.js): a game started or is over (`rink`, plugins/stands
// `room_rink`), the weather's cells over an open park (`field`), or a venue's roof rolling (`move`)
export function freelookRink(msg) {
  const I = st?.inside;
  if (I && msg.rink) { I.rinkCh = msg.rink; if (st.owRink) st.owRink.room = null; }
  if (!rinkMod || rinkMod instanceof Promise) return;
  if (msg.field !== undefined) rinkMod.setRoomSky(msg.field);
  if (msg.move) rinkMod.setRoomRoof(msg.move);
}
export function freelookOutlook(msg) {
  if (!msg?.zone) return;
  outlookMsgs.set(msg.zone, msg);
  if (st?.inside?.zone === msg.zone) owPanoSync(st, true);
}
function owPanoStop(s) {
  if (!s.owPano) return;
  try { s.owPano.o?.stop(); } catch { /* already gone */ }
  s.owPano.host?.remove();
  for (const f of s.owPano.faces) f?.pic?.close?.();
  s.owPano = null;
}
// the view for the room you're in: started, moved to it, or stopped. 'fresh': a new room_outlook came for it
// ⚠ NOT LOW DOWN. The faces are painted from one spot and laid on a sphere PANO.proxy (15 m) round it, which holds for a
// skyline but not for a ground-floor lobby, whose outside is the pavement and the fronts across the street a few metres
// off: they slid and bent as you walked about (2026-12-05). Under OW_PANO_MIN_M of eye height the frame draws GLASS's
// own city through the glass, as the street on foot does, and no worker is started.
const OW_PANO_MIN_M = 12;
// metres from the street up to the room's floor: where its matrix stands, as insideCut reads it. L.floor is the floor's
// height in the room's own frame (0 nearly always), so the gate read every room as at street level and never started
const owFloorM = (r) => { const M = r?.M; return M ? M[14] / (M[6] || METRE) + (Number(r.L?.floor) || 0) : 0; };
const owPanoLow = (I) => owFloorM(I?.room) + 1.6 < OW_PANO_MIN_M;
// ⚠ NOT WHILE THE STREET WORKER PAINTS (2026-12-18). The faces are ImageBitmaps on an object that holds the room, which
// can't be posted, so foot-host.js drops `pano` from the view for good (`dropped: ['pano']` in footWorkerStats) and the
// worker draws the real city through the glass, at 60 (9.5 ms a paint in Residence 24). Meanwhile the outlook's own
// worker painted about twenty faces a second that nothing showed, with a third copy of the city: 460 to 860 MB of heap,
// about 700 MB of textures and buffers and 2,800 canvases (scripts/perf/mem-probe.mjs), in every room 12 m up. So it
// runs only when the page paints the room itself (a worker that failed, a phone), which is what it was made for.
const owPanoWanted = (s) => !footWorkerWanted(s);
let owPanoRetryAt = 0;
const OW_PANO_RETRY_MS = 10000;
// ⚠ THE SERVER SENDS IT ONLY WHEN ASKED (2026-12-24, plugins/roomstage `outlookFor`): it's 256 KB, and with the street
// worker painting nothing here reads it. Asked for on the way into a room that will use it, and in any lift car, whose
// next floor may be high up, since the server sends the floors after that ahead of the doors.
let owPanoAsked = { zone: '', t: -1e9 };
function owPanoAsk(I) {
  if (RENDER_TUNE?.panoCity === 0 || (owPanoLow(I) && !I.lift)) return;
  if (owPanoAsked.zone === I.zone && performance.now() - owPanoAsked.t < OW_PANO_RETRY_MS - 500) return;
  owPanoAsked = { zone: I.zone, t: performance.now() };
  owRaw({ type: 'room_outlook', zone: I.zone });
}
function owPanoSync(s, fresh = false) {
  const I = s.inside, msg = I && outlookMsgs.get(I.zone);
  const P = s.owPano;
  if (I && !owPanoWanted(s)) { owPanoStop(s); return; }
  if (I && !fresh) owPanoAsk(I);
  // ⚠ ONE VIEW FOR THE WHOLE BUILDING. Every room of a building looks out on the same city, so a room whose own
  // room_outlook hasn't come yet keeps the view already painted for its tile, rather than stopping it and showing the
  // windows blank until six new faces were painted (2026-12-10). Its own message, when it comes, only re-places it.
  if (I && !msg && P?.o && P.tile === I.gx + ',' + I.gy && RENDER_TUNE?.panoCity !== 0 && !owPanoLow(I)) { P.zone = I.zone; P.room = I.room; return; }
  if (!I || !msg || RENDER_TUNE?.panoCity === 0 || owPanoLow(I)) { owPanoStop(s); return; }
  if (P && P.zone === I.zone && !fresh) return;
  if (P && P.tile === msg.gx + ',' + msg.gy && P.o) { P.zone = I.zone; P.room = I.room; try { P.o.place(msg); } catch { owPanoStop(s); } return; }
  owPanoStop(s);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-5000px;top:0;width:8px;height:8px;pointer-events:none';
  host.setAttribute('aria-hidden', 'true');
  document.body.append(host);
  const Q = s.owPano = { zone: I.zone, room: I.room, tile: msg.gx + ',' + msg.gy, host, o: null, faces: [], seq: 0 };
  (outlookMod ||= import('./glass/outlook.js')).then((m) => {
    if (s.owPano !== Q) return;
    Q.o = m.createOutlook(msg, { host, onFail: () => { if (s.owPano === Q) owPanoStop(s); },
      feed: () => ({ actors: s.actors || [], contacts: [] }),
      onPano: (i, pic, lens, at) => {
        if (i > 5 || s.owPano !== Q) return;
        const L = Q.room?.L;
        Q.faces[i]?.pic?.close?.();
        Q.faces[i] = { seq: ++Q.seq, pic, lens, eye: Array.isArray(at) && L ? L.world(at[0], at[1], 1.6) : null };
      } });
  }).catch((e) => { console.warn('[freelook] no view out:', e?.message); if (s.owPano === Q) owPanoStop(s); });
}
// once a frame, inside: the worker told the hour and the weather, and the faces handed on (null until all six are in)
function owPanoFrame(s, hour, weather) {
  const I = s.inside;
  // the street worker took the room over (or gave it back to the page): the outlook goes, or comes, with it (owPanoWanted)
  if (I && !owPanoWanted(s)) { if (s.owPano) owPanoStop(s); return null; }
  if (I && !s.owPano && !owPanoLow(I) && performance.now() >= owPanoRetryAt) { owPanoRetryAt = performance.now() + OW_PANO_RETRY_MS; owPanoSync(s); }
  const Q = s.owPano;
  if (!Q || !I || !Q.o) return null;
  const L = I.room?.L;
  // where you're looking (the free camera's yaw in degrees, pitch in radians), so the faces you look through are painted
  // first (outlook.js pick); without it every repaint went to the front face
  const cv = s.freeCam.view();
  try { Q.o.tick(hour, weather, L ? { room: [L.w || 4, L.d || 4], ...(cv ? { yaw: cv.yaw, pitch: cv.pitch, fov: 72 } : {}) } : null); } catch { /* the worker went; the city draws */ }
  if (Q.faces.filter(Boolean).length < 6) return null;
  const floor = owFloorM(I.room);
  // metres from your eye down to the street: the eye as it stands, so on a flight between storeys the view out doesn't
  // drop a storey the moment the room changes under you (it did, down the Embassy's stair into the lobby)
  const v = s.freeCam.view(), eye = v && Number.isFinite(v.z) ? v.z / m2tf(1) : NaN;
  const ground = eye > 0.3 ? eye : floor + 1.6;
  if (ground < OW_PANO_MIN_M) return null;   // low down, the real city (owPanoLow)
  return { room: I.room, faces: Q.faces, ground };
}
// whether a street view exists at all (warm or live, maybe still loading its map): a room_view asked for in the world
// keeps waiting for it rather than falling to text (dispatch.js room_view)
export function freelookComing() { return !!st || opening; }
// Everything the room you were in had running, stopped, and you in no room.
function leaveRoom(s) {
  s.inside = null;
  owPanoStop(s); owStudioStop(s); owRinkStop(s);
  if (s.owSound) { s.owSound.stop(); s.owSound = null; } if (s.owTv) { s.owTv.stop(); s.owTv = null; } if (s.owEnv) { s.owEnv.ui.stop(); s.owEnv.host.remove(); s.owEnv = null; }
  owLockStop(s); owLiftStop(s); owCatStop(s); if (s.owHoist) { s.owHoist.ui.dispose(); if (s.owHoist.room) { s.owHoist.room.extra = s.owHoist.room.hoistGlass = null; s.owHoist.room.craftLive = null; } s.owHoist = null; }
  owStairsStop(s);
  owPromptClear(s);
}
// ⚠ OUT ONTO THE STREET BY THE SERVER'S MOVE: a typed direction, the d-pad, anything but walking through the door
// (insideBlock clears the room before it sends that one). The step that says so was dropped because you were indoors,
// and nothing else takes you out, so the text, the map and the d-pad had you on Ironside Street while the picture
// stayed in the vat hall (David, 2026-12-15). You're stood where the server's own open put you, a step out from the
// door with your back to it ('outStand', openFreelook), and that door doesn't take you straight back in.
function putOut(s, msg) {
  const I = s.inside, f = s.foot, v = s.freeCam.view();
  const q = s.outStand && performance.now() - s.outStand.t < FOOT_WAIT_MS ? s.outStand : null;
  s.outStand = null;
  leaveRoom(s);
  f.outOf = I.gx + ',' + I.gy;
  if (!v) return;
  const dx = msg.gx - I.gx, dy = msg.gy - I.gy, next = Math.abs(dx) + Math.abs(dy) === 1;
  const x = msg.gx + (q ? q.x : next ? -dx * 0.36 : 0), y = msg.gy + (q ? q.y : next ? -dy * 0.36 : 0);
  s.freeCam.rebase(x - (s.gx + v.x), y - (s.gy + v.y));
  s.freeCam.aimAt(q ? q.yaw : next ? Math.atan2(dx, -dy) * 180 / Math.PI : v.yaw, 0);
  if (I.room) filmNote(s, I.room, x - s.gx, y - s.gy);   // a room with a film for the first way out of it (owFilmTick)
}
export function freelookCanTake(zone) { return !!(st?.foot && st.map && (st.interiors || []).some((r) => r.zone === zone)); }
export function freelookTakeRoom(msg, prev = undefined) {
  if (msg.zone && msg.power && roomPower.get(msg.zone) !== msg.power) { roomPower.set(msg.zone, msg.power); if (st?.interiors?.some((r) => r.zone === msg.zone)) owRelight(st); }
  // dispatch.js says which room the last room_view was (`prev`); this module's own memory is only a fallback
  const was = prev !== undefined ? prev : lastView;
  lastView = { zone: msg.zone, car: !!msg.lift };
  // a dead body taken into another room is a respawn: you come out of the vat on your feet, not on the floor
  if (st?.fight?.dead && was?.zone !== msg.zone) st.fight.dead = false;
  const s = st;
  if (!s || !s.foot) return false;
  const fromLift = was?.car && !s.inside ? was.zone : null;
  for (const q of msg.lifts || []) freelookLift(q);
  const room = liftCopy(s, msg.zone, msg.lift);
  // ⚠ ONLY A BUILDING IN THE VIEW'S WINDOW. A street view parked behind the Stage can be centred anywhere you last
  // walked, and the rooms it was sent stay with the page (sentInteriors); taking one far off stood you in a building
  // the window has no map for. The Stage keeps it, and the window comes round when you're next on the street.
  const R = s.map ? (s.map.length - 1) / 2 : 0;
  const inWindow = !!room && R > OW_WINDOW_MARGIN && Math.abs(room.gx - s.gx) <= R - OW_WINDOW_MARGIN && Math.abs(room.gy - s.gy) <= R - OW_WINDOW_MARGIN;
  if (!room || !inWindow || !oneWorldRoom(s, room, fromLift, !!msg.world && !s.inside)) {
    // walked in at a door the view meant to take, and it can't after all: parked now, as freelook_close would have
    if (s.foot.walkIn) { s.foot.walkIn = null; parkFreelook(); return false; }
    // out onto the street by the server's move (a typed direction, not a walk through the door): the first way out's
    // film is owed all the same (owFilmTick)
    if (s.inside?.room && !room && !s.filmWant) { const v = s.freeCam.view(); if (v) filmNote(s, s.inside.room, v.x, v.y); }
    leaveRoom(s);
    return false;
  }
  if (s.warm) {
    const mount = document.getElementById('area-content');
    if (!mount) return false;
    s.warm = false; mount.innerHTML = ''; mount.appendChild(s.root);
    s.holder?.remove(); s.holder = null; s.mount = mount;
    s.wake(); uncoverPane();
  }
  // the model stays; the storey you're on is cut out of it (insideCut)
  const from = s.inside;
  // the answer to owGoingTick's `room`: the server still has you in the room you stepped out of, so it never got the step.
  // Sent now, once, and you stay where you're standing.
  const gq = from?.going;
  if (gq?.asked && gq.dir && msg.zone === gq.zone && from.zone !== msg.zone) { gq.asked = false; gq.t = performance.now(); s.foot.onMove(gq.dir); return true; }
  if (s.inside) s.inside.going = null;
  s.roomNext = 0;
  owWorld();
  flatGlass.clear(); for (const [z, g] of Object.entries(msg.glassFlat || {})) flatGlass.set(z, g);
  s.inside = { zone: msg.zone, room, ground: msg.ground || null, glass: msg.glass || null, gx: room.gx, gy: room.gy, lift: msg.lift || null, pieces: msg.pieces || [], tickets: msg.tickets || [], plumb: msg.plumbing || null, locks: msg.locks || [], via: msg.via || null, people: msg.people || [], beasts: msg.beasts || [], you: msg.you ?? null, npcTv: !!msg.tv, vehicles: msg.vehicles?.machine ? null : msg.vehicles || null, vehiclesAt: msg.zone, standBy: msg.stand_by || null, machineVeh: msg.vehicles?.machine ? msg.vehicles : null, tags: msg.tags || [], sheets: msg.sheets || [], mess: msg.mess || [], neighbours: msg.building?.neighbours || null, rinkCh: msg.rink || null, mine: !!msg.mine, admin: !!msg.admin, keypad: !!msg.keypad, routes: routesOf(msg.people || [], performance.now()) };
  if (from?.walks?.size) s.inside.walks = carryFlights(from.walks, from.zone, msg.zone, room.L, s.inside.people, s.inside.you, performance.now());
  owKnow(s, s.inside); owNearSet(s, msg.near_doors);   // the doors of this room, and of the rooms round it
  // ⚠ SAT, THE SAME ROOM SENT AGAIN: you stay on the seat. Sitting at a card table deals you in, and the room comes
  // again with the felt on it; dropping `sat` here stood you straight back up out of the chair.
  // (by the zone, not the object: a room rebuilt for the same zone, the PC's screen coming on, is still the room you sat in)
  const sameRoom = from && (from.room === room || from.zone === msg.zone);
  if (from?.sat && sameRoom && (msg.pieces || []).some((p) => p.id === from.sat.piece)) s.inside.sat = from.sat;
  // at a computer as the room comes again: the screen's camera stays, and its 'home' is this room now
  if (from?.termCam && sameRoom) { s.inside.termCam = from.termCam; if (s.owTerm) s.owTerm.room = room; }
  if (from?.glide && from.room === room) s.inside.glide = from.glide;   // the same room again mid-step in (owGlideIn): walked on
  owEscortIn(s, msg.zone, s.inside.people);
  // a room with a pipe's mouth in it (the Collapse): the ride's shaders and the vat hall's compiled now, off to the side,
  // so they're in the browser's cache long before you climb in (pipe-slide.js warmPipeShaders)
  if ((room.L?.placed || []).some((z) => z.form === 'pipe_mouth')) import('./pipe-slide.js').then((ps) => ps.warmPipeShaders()).catch(() => {});
  owPanoSync(s);   // the view out, painted in the worker (freelookOutlook)
  if (!s.owCard) s.owCard = createOneWorldCard(s.root, (a, piece) => owAct(s, a, piece));
  // a studio set may claim this room (room-studio.js): ask, as the Stage asks, and freelookSet draws it
  if (from?.zone !== msg.zone) { owStudioStop(s); owRaw({ type: 'room_set', zone: msg.zone }); }
  s.foot.pending = null;
  // printed here, or put here by a login or the room button: out in front of a release vat (owVatSpot)
  const wi0 = s.foot.walkIn, onFoot = wi0 && wi0.gx === room.gx && wi0.gy === room.gy && performance.now() - wi0.t < FOOT_WAIT_MS;
  const cameBy = from ? from.zone : was?.zone, nextDoor = (room.L.spec.openings || []).some((q) => q.to === cameBy);
  // (typed your way in from the street outside: the door, as on foot, unless the server has you at a vat, printed again)
  const offStreet = !from && !!lastOut && performance.now() - lastOut.t < 6000 && Math.abs(lastOut.gx - room.gx) + Math.abs(lastOut.gy - room.gy) <= 1;
  const vs = !onFoot && !nextDoor && from?.room !== room && from?.zone !== msg.zone ? owVatSpot(room, msg) : null;
  const spot = owBesideSpot(room, msg) || (vs && (!offStreet || vs.mine) ? vs : null), v1 = spot && s.freeCam.view();
  // put here, not walked in: dispatch.js covers it till the room's on screen (freelookJumped)
  s.inside.jumped = !!spot || (!from && !onFoot && !offStreet && !fromLift);
  if (v1) {
    const W = room.L.world(spot.at[0], spot.at[1], 0), P = roomPt(room.M, W), Q = roomPt(room.M, [W[0] + Math.sin(spot.yaw), W[1], W[2] + Math.cos(spot.yaw)]);
    s.freeCam.rebase(room.gx + P[0] - (s.gx + v1.x), room.gy + P[1] - (s.gy + v1.y));
    s.freeCam.aimAt(Math.atan2(Q[0] - P[0], -(Q[1] - P[1])) * 180 / Math.PI, 0);
    return true;
  }
  // in from the street: stood just inside its door, as the Stage stands you (openingInside), since the doorway itself
  // is no room's floor
  // the lift arrived at another floor: the same spot in the car, in its copy at that floor, as it rides you there
  // walked into a room's wing (a flat's hall, flags.room.wing_of): the server says you're in the room it's part of, but
  // you're standing in the hall, so you stay where you are, on its floor (Residence 24's bedroom door, 2026-12-07)
  if (from && from.room !== room && from.room?.L?.spec?.wing_of === room.zone) s.inside.room = from.room;
  else if (from && from.room !== room && from.room.zone === room.zone) { owRide(s, from.room, room); if (s.owLD) s.owLD.ride = null; s.owRideNow = null; }
  // a room of this building you didn't walk into (a typed `up` where the plan has no stair): stood in it (owArrive)
  else if (from && from.room !== room) owArrive(s, room, from.zone);
  // a prologue cube taken at login or by the room button: stood as a crossing stands you (owArrive), on its compass
  // facing the podium where it has one. Its only way out is the next cube's door at the back, which the street-door
  // search below took for the way in.
  else if (!from && room.L.spec.void) { owArrive(s, room, was?.zone || null); return true; }
  // taken from the Stage: stood just inside the way back to the room it last showed (`was`), as the Stage stands you,
  // so down its stairs you're at their foot and out of a lift car outside its doors, facing out of them. Only from the
  // street, or from a room with no way back drawn, are you stood inside the street door.
  // ⚠ IT USED TO BE THE STREET DOOR EVERY TIME: down the hostel's stairs on the Stage, GLASS took the desk and stood
  // you at its front door facing the street.
  const ops = room.L.spec.openings || [];
  const back = !from && was?.zone ? ops.find((q) => q.to === was.zone && (q.dir || q.lift)) : null;
  // ⚠ THE STREET DOOR, NOT THE FIRST WAY OUT. `was` is the last room_view, and walking the street sends none, so it's
  // usually some other room; the first opening with no room drawn behind it was the Embassy lobby's lounge bar.
  // ⚠ NOT A `link` (an en-suite's `in`, which has no room of its own behind it): Residence 24's lounge stood you
  // "inside" its bathroom link, past the back wall and out on the model's deck (2026-12-07)
  // (nor a stairs door, unless that's the way you came: up out of a cellar that's only text)
  const byStairs = from ? null : ops.find((q) => q.kind === 'stairwell' && q.dir && q.to === msg.via);
  const outs = from ? [] : ops.filter((q) => q.dir && q.kind !== 'link' && q.kind !== 'stairwell' && !(s.interiors || []).some((r) => r.zone === q.to));
  // (a void room, the In Between's, has no way out drawn behind you: stood inside its front, never in its middle,
  // where the Lattice's holosign stands)
  // ⚠ AND THE DOOR YOU CAME IN BY, where a room has two: Eastern Marina's shed has a way out to the quay as well, listed first,
  // so walking in off the street slid you 11 m across the shed to it and on out again (2026-12-25)
  const fronts = outs.filter((q) => q.kind === 'front');
  const o = from ? null : byStairs || back || (onFoot && wi0.edge && fronts.find((q) => q.dir === wi0.edge)) || fronts.find((q) => q.to === msg.via) || fronts[0] || outs[0] || (room.L.spec.void ? ops.find((q) => q.wall === 'front') : null);
  const v = o && s.freeCam.view();
  // a room with no street door, opened by the room button (`world`) or at a login: stood in its middle, on clear floor.
  // ⚠ NOT ONLY BY THE BUTTON: a login into Residence 24 (its doors all lead to rooms already drawn, so `outs` is empty)
  // left you where the street stand was, out on the model's deck with no way in but a typed direction (2026-12-07)
  if (!from && !o) {
    // (a car park's roof has its aircraft standing in the middle: beside her, as landing leaves you, never inside her)
    const by = msg.vehicles?.lift && owBesideSpot(room, { ...msg, beside: true })?.at;
    const v0 = s.freeCam.view(), L = room.L, mid = by || roomNearFree(L, 0, L.d / 2) || [0, L.d / 2];
    if (v0) { const P = roomPt(room.M, L.world(mid[0], mid[1], 0)); s.freeCam.rebase(room.gx + P[0] - (s.gx + v0.x), room.gy + P[1] - (s.gy + v0.y)); }
  }
  if (v) {
    const there = openingInside(room.L, o);
    // ⚠ BY THE ROOM BUTTON (`world`), A STRIDE CLEAR OF THE DOOR. openingInside's spot is 0.3 m inside the wall, where
    // a door that swings in stands open: you arrived with a leaf filling the view at Screw It and the Solenne
    // (2026-12-05). A walk in keeps its own spot (owGlideIn), so only this arrival is moved.
    if (msg.world) { const deep = owClearOfDoor(room.L, o, there.at); if (deep) there.at = deep; }
    const W = room.L.world(there.at[0], there.at[1], 0), P = roomPt(room.M, W);
    // ⚠ WALKED IN AT THE STREET DOOR (watchFoot's walkIn): not put there, walked there. Where you stand across the doorway
    // is kept and the step to just inside it is a walk at your own pace (owGlideTick), the way you're facing, so the
    // crossing has no jump. Rebased straight to the door's middle, it was a 2.2 m jump with the eye standing still first.
    const wi = s.foot.walkIn, walked = wi && !back && !msg.world && wi.gx === room.gx && wi.gy === room.gy && performance.now() - wi.t < FOOT_WAIT_MS;
    s.foot.walkIn = null;
    if (walked) { owGlideIn(s, room, o, there, v, wi); return true; }
    s.freeCam.rebase(room.gx + P[0] - (s.gx + v.x), room.gy + P[1] - (s.gy + v.y));
    // turned into the room: down the stairs (`back`), and by the room button (`world`), whose street view looked away
    // from the building, so you stood inside the door facing the street
    if (byStairs) owStairsCome(s, room, byStairs);
    if (back || byStairs || msg.world) { const Q = roomPt(room.M, [W[0] + Math.sin(there.yaw), W[1], W[2] + Math.cos(there.yaw)]); s.freeCam.aimAt(Math.atan2(Q[0] - P[0], -(Q[1] - P[1])) * 180 / Math.PI, 0); }
  }
  return true;
}
function footBlock(s, x0, y0, x1, y1) {
  const held = fightHoldClamp(s, x0, y0, x1, y1);
  return held ? footBlockAt(s, x0, y0, held[0], held[1]) || held : footBlockAt(s, x0, y0, x1, y1);
}
const WALK_IN_M = 1.2;
// Whether a step from (x0, y0) to (x1, y1), absolute tiles, comes nearer than SHUT_STAND to the leaves of a shut street
// door it's in front of, or just beside (a moving walkway carries you off its middle as you come up). Along the front or away from it is always free, so a door that shuts on you doesn't hold you.
function nearShutDoor(s, x0, y0, x1, y1) {
  for (const d of s.foot.doors) {
    if (Math.abs(d.gx - x1) > 1 || Math.abs(d.gy - y1) > 1 || (d.open || 0) >= passOpen(d)) continue;
    const g = doorway(s, d), E = EDGE_VEC[d.edge];
    if (!g || g.bay || !E || !(g.leaves || !d.slide)) continue;
    const off = (x, y) => (x - d.gx) * E[0] + (y - d.gy) * E[1] - g.plane;
    const o0 = off(x0, y0), o1 = off(x1, y1);
    if (o1 < 0 || o1 >= SHUT_STAND || o1 >= o0) continue;
    if (Math.abs((x1 - d.gx) * E[1] - (y1 - d.gy) * E[0] - (g.cx || 0)) <= g.half + 2 * FOOT_BODY) return true;
  }
  return false;
}
// ⚠ AND AN OPEN DOOR YOU COME AT FROM THE SIDE. The reach ahead of you is along the way you're walking, so at 35 degrees to a
// front it fell short of the building's tile while your body's own reach straight in had already met the sill: you slid
// along the Slagworks' front past its open door (2026-12-25). So the reach straight in along each axis counts too.
function openDoorBeside(s, a0x, a0y, ax, ay, dx, dy) {
  for (const [rx, ry] of [[Math.sign(dx) * FOOT_BODY, 0], [0, Math.sign(dy) * FOOT_BODY]]) {
    if (!rx && !ry) continue;
    const px = ax + rx, py = ay + ry, qx = Math.round(px), qy = Math.round(py);
    if (qx === Math.round(a0x) && qy === Math.round(a0y)) continue;
    const d = doorAt(s, qx, qy), g = d && doorway(s, d), E = d && EDGE_VEC[d.edge];
    if (!g || !E || Math.round(a0x) !== d.gx + E[0] || Math.round(a0y) !== d.gy + E[1]) continue;
    if ((g.leaves || !d.slide) && (d.open || 0) < passOpen(d)) continue;
    if (Math.abs((px - d.gx) * E[1] - (py - d.gy) * E[0] - (g.cx || 0)) <= g.half - FOOT_BODY) return d.gx + ',' + d.gy;
  }
  return null;
}
// ⚠ ROUND A CORNER, NOT STUCK ON IT. Walking diagonally at the corner of a post or a planter both axis slides met it and you
// stood still: the post beside Golden Goose Gardens' doors and the Coyote's Rest's porch held you 2 m short of an open door
// (2026-12-25). The step turned a little either way gets round one. Never
// as much as a right angle, so in an inside corner every turn still meets a wall and you don't wander.
const ROUND_CORNER = [30, 55, 75, 85].flatMap((a) => [a, -a]).map((a) => a * Math.PI / 180);
function roundCorner(x0, y0, x1, y1, ok) {
  const dx = x1 - x0, dy = y1 - y0;
  // dead straight at something, not the last of the turns: at a flat wall that one is all sideways, and you'd creep along it
  const flat = Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6;
  for (const a of ROUND_CORNER) {
    if (flat && Math.abs(a) > 1.4) continue;
    const c = Math.cos(a), n = Math.sin(a), k = Math.max(0.35, c), x = x0 + (dx * c - dy * n) * k, y = y0 + (dx * n + dy * c) * k;
    if (ok(x, y)) return [x, y];
  }
  return null;
}
function footBlockAt(s, x0, y0, x1, y1) {
  const f = s.foot;
  if (!f || !s.map) return null;
  if (s.inside?.sat) return [x0, y0];   // on a seat (owSit): a step gets you up (footKey), it doesn't slide the seat
  if (s.film) return [x0, y0];   // the first way out's film (owFilmTick): you stand at the door till it's over
  if (s.cine) return [x0, y0];   // a locked shot (owCineTick): you stand where it found you till it's over
  if (s.sceneNow || s.scenePending) return [x0, y0];   // a scene (owSceneTick): you stand where it has you till it's over
  if (s.goneShot) return [x0, y0];   // going under (freelookGone): it isn't you that's got the legs
  if (s.drainShot) return [x0, y0];   // going down a manhole (footDrain): you're on the ladder till it's over
  if (s.rideShot) return [x0, y0];   // getting on or off (footMount): the shot has your feet
  if (s.inside?.talkCam) return [x0, y0];   // in a conversation the camera's on their face (owTalkTick), not walking
  if (s.inside) return insideBlock(s, x0, y0, x1, y1);
  // through a door and the server hasn't said so yet: a stride on, no further. An answer is a fraction of a second, but a
  // dropped one left you walking through the inside of the model till FOOT_WAIT_MS put you back
  const wi = f.pending && f.walkIn?.at;
  if (wi && Math.hypot(s.gx + x1 - wi[0], s.gy + y1 - wi[1]) > WALK_IN_M * METRE) return [x0, y0];
  const z = s.freeCam.view()?.z ?? FPS_EYE, a0x = s.gx + x0, a0y = s.gy + y0;
  // stood in something already (put down there, or the window changed): walking out of it is allowed
  if (solidAt(s, a0x, a0y, z)) return null;
  // the footbridge: its lift towers take you when the car's at your feet, and up on the deck the rails hold you
  const tNow = performance.now(), h = f.lift || 0;
  const riding = streetKitDeckAt(s.map, s.gx, s.gy, a0x, a0y, h, tNow, true)?.lift != null;
  const cars = vehiclesOf(s), feet = feetOf(s);
  const ok = (x, y) => {
    const ax = s.gx + x, ay = s.gy + y, wx = Math.round(ax), wy = Math.round(ay);
    const d = (wx !== Math.round(a0x) || wy !== Math.round(a0y)) ? doorAt(s, wx, wy) : null;
    // ⚠ A SHUT DOOR IS MET A BODY AHEAD OF THE EYE, never at it: held at the eye, you stood with your face in its
    // reveal looking past the leaves into the lobby (David, 2026-12-09). So a shut door's plane is tested FOOT_BODY out.
    let thru = null;
    if (!d) {
      const dx = x - x0, dy = y - y0, n = Math.hypot(dx, dy);
      if (n > 1e-9) {
        const px = ax + dx / n * FOOT_BODY, py = ay + dy / n * FOOT_BODY, qx = Math.round(px), qy = Math.round(py);
        const dq = (qx !== Math.round(a0x) || qy !== Math.round(a0y)) ? doorAt(s, qx, qy) : null;
        const gq = dq && doorway(s, dq), Eq = dq && EDGE_VEC[dq.edge];
        if (gq && Eq && Math.round(a0x) === dq.gx + Eq[0] && Math.round(a0y) === dq.gy + Eq[1]) {
          const along = Math.abs((px - dq.gx) * Eq[1] - (py - dq.gy) * Eq[0] - (gq.cx || 0));
          if (along <= gq.half && (gq.leaves || !dq.slide) && (dq.open || 0) < passOpen(dq)) return false;
          // ⚠ AND AN OPEN ONE LETS YOU IN OVER ITS OWN STEP. The sill in front of a door is the building's mass, and the body's
          // reach met it a few centimetres short of the mark that takes you in (the Slagworks, 2026-12-16).
          if (along <= gq.half - FOOT_BODY) thru = dq.gx + ',' + dq.gy;
        }
        if (!thru) thru = openDoorBeside(s, a0x, a0y, ax, ay, dx, dy);
      }
    }
    // on a set-back door's forecourt (its building's own tile): the shut leaves hold you at their plane, and open they let
    // you in over their sill, as from the pavement
    const dh = d ? null : doorAt(s, wx, wy), gh = dh && doorway(s, dh);
    if (gh && !gh.bay) {
      const E = EDGE_VEC[dh.edge], off = (px, py) => (px - dh.gx) * E[0] + (py - dh.gy) * E[1] - gh.plane;
      const along = Math.abs((ax - dh.gx) * E[1] - (ay - dh.gy) * E[0] - (gh.cx || 0)), o1 = off(ax, ay);
      if (along <= gh.half && o1 < off(a0x, a0y)) {
        if (o1 <= FOOT_BODY && (gh.leaves || !dh.slide) && (dh.open || 0) < passOpen(dh)) return false;
        if (along <= gh.half - FOOT_BODY && (dh.open || 0) >= passOpen(dh)) thru = dh.gx + ',' + dh.gy;
      }
    }
    if (d) {
      const g = doorway(s, d), E = EDGE_VEC[d.edge];
      if (!g || Math.round(a0x) !== d.gx + E[0] || Math.round(a0y) !== d.gy + E[1]) return false;
      // across the doorway from its own middle, which isn't the tile's when the model put the door off-centre
      const along = Math.abs((ax - d.gx) * E[1] - (ay - d.gy) * E[0] - (g.cx || 0));
      if (along > g.half - FOOT_BODY || ((g.leaves || !d.slide) && (d.open || 0) < passOpen(d))) return false;
    }
    if (nearShutDoor(s, a0x, a0y, ax, ay)) return false;
    if (streetKitDeckAt(s.map, s.gx, s.gy, ax, ay, h, tNow, riding, FOOT_BODY)?.solid) return false;
    // a ship's tile is water and hull: only her lowered ladder goes onto it, and only inside its rails
    if (shipOnTile(s, wx, wy)) { const L = ladderAt(s, ax, ay); if (!L || !L.on || Math.abs(L.across) > L.half - FOOT_BODY * 0.5) return false; return true; }
    if (cars?.holds(a0x, a0y, ax, ay, feet)) return false;
    return !solidAt(s, ax, ay, z, thru);
  };
  if (ok(x1, y1)) return null;
  // a vehicle stands at any angle, so you go along its own side, not the map's: pushed up against it, you stay put
  if (cars?.holds(a0x, a0y, s.gx + x1, s.gy + y1, feet)) {
    const [vx, vy] = cars.slide(a0x, a0y, s.gx + x1, s.gy + y1, feet);
    return ok(vx - s.gx, vy - s.gy) ? [vx - s.gx, vy - s.gy] : [x0, y0];
  }
  // ⚠ A STREET DOOR FUNNELS TOO. A step a little off the doorway's middle met the jamb and stuck there (the Hostel
  // Takeover, David, 2026-12-10): turned along the front toward the doorway's middle, you go in. Only an open door: at a
  // shut one it slid you along the front to stand against the leaves, inside SHUT_STAND.
  {
    const n = Math.hypot(x1 - x0, y1 - y0), d = n > 1e-9 ? doorAt(s, Math.round(s.gx + x1 + (x1 - x0) / n * FOOT_BODY), Math.round(s.gy + y1 + (y1 - y0) / n * FOOT_BODY)) : null;
    const g = d && doorway(s, d), E = d && EDGE_VEC[d.edge];
    if (g && E && !((g.leaves || !d.slide) && (d.open || 0) < passOpen(d)) && Math.round(a0x) === d.gx + E[0] && Math.round(a0y) === d.gy + E[1]) {
      const along = (a0x - d.gx) * E[1] - (a0y - d.gy) * E[0] - (g.cx || 0);
      if (Math.abs(along) < g.half + 4 * FOOT_BODY && Math.abs(along) > 1e-4) {
        const k = -Math.sign(along) * Math.min(Math.abs(along), n);
        for (const into of [0.5, 0]) {
          const fx = x0 + E[1] * k - E[0] * n * into, fy = y0 - E[0] * k - E[1] * n * into;
          if (ok(fx, fy)) return [fx, fy];
        }
      }
    }
  }
  // ⚠ TOWARD THE DOOR YOU OPENED, NOT AWAY FROM IT. Off the corner of a thing standing by an open doorway you slid whichever way
  // the map's axes were tried first, and at Ration Nine that was into the pocket behind the awning's post (2026-12-25)
  const od = f.doors.find((d) => (d.hold || 0) > tNow && frontOf(d, f.tile, null)), oE = od && EDGE_VEC[od.edge];
  const byY = oE?.[0] && Math.abs(s.gy + y1 - od.gy) < Math.abs(a0y - od.gy);   // its front runs up the map: the slide along it is y's
  if (byY && ok(x0, y1)) return [x0, y1];
  if (ok(x1, y0)) return [x1, y0];
  if (ok(x0, y1)) return [x0, y1];
  return roundCorner(x0, y0, x1, y1, ok) || [x0, y0];
}
// The doors near you: how far apart each pair is now, and what the renderer draws (glass/street-doors.js). They
// part as you come up to them and shut a beat after you've gone, at the lobby's own distances and speeds.
// how high the room behind a street door lets you see out of it, in tiles up (gl/room-mesh.js frontHeadOf), or null with
// no such room to hand. Worked out once for the rooms you've been sent.
// `leafZ` is how high the leaves themselves go from inside: the frame's head, where the wall over it is glass.
function doorHeadZ(s, d) {
  const I = s.interiors, was = d.headOf;
  if (was && was.of === I && was.n === I?.length) return was;
  let z = null, leaf = null;
  for (const r of I || []) if (r.gx === d.gx && r.gy === d.gy && r.M && !r.vessel) for (const o of r.L?.spec?.openings || []) if (o.kind === 'front') {
    const up = (m) => r.M[14] + ((r.L.floor || 0) + m) * (r.M[6] || METRE);
    z = Math.max(z ?? -Infinity, up(frontHeadOf(r.L.spec, o))); leaf = Math.max(leaf ?? -Infinity, up(frontLeafOf(r.L.spec, o)));
  }
  return (d.headOf = { of: I, n: I?.length, z, leaf });
}
// ⚠ AT A STREET DOOR THE NEAR PLANE COMES IN (`atDoor`, read by the frame's nearMax). The leaves and the room behind them are
// drawn pulled toward the eye (street-doors.js LEAF_PULL, gl/interiors.js PORTAL_PULL), so with your own body not drawn, as
// on a phone, the near plane at 30 cm cut both away in the last stride, and the doorway was the model's bare wall until
// the server had let you in (2026-12-27). scripts/client/door-sight.mjs has the sum.
const DOOR_EYE = 1.5 * METRE;
function doorLeaves(s, now, dt) {
  const f = s.foot, fv = s.freeCam.view();
  s.atDoor = false;
  if (!fv || !f.doors.length || !s.map) return null;
  if (s.interiorsLater && windshieldLoaded()) { const later = s.interiorsLater; s.interiorsLater = null; keepInteriors(s, later); if (s.interiorsLater === later) s.interiorsLater = null; }
  const ax = s.gx + fv.x, ay = s.gy + fv.y, out = [];
  for (const d of f.doors) {
    if (Math.abs(d.gx - ax) > 8 || Math.abs(d.gy - ay) > 8) continue;
    const g = doorway(s, d);
    if (!g || g.bay) continue;   // a depot's roller door is bayWalk's, and the shed draws it
    { const [mx, my] = g.at(g.cx || 0, g.plane); if (Math.hypot(mx - ax, my - ay) - g.half < DOOR_EYE) s.atDoor = true; }
    const [px, py] = g.at(0, g.wall);
    const near = Math.hypot(px - ax, py - ay) < (d.slide ? DOOR_SLIDE_NEAR : DOOR_NEAR) + (0.5 - g.wall);   // glass parts from further off, so you see it open
    // ⚠ THE ROOM BEHIND A DOOR YOU'RE NEAR IS KEPT IN HAND. The page's copy of a mesh goes when nobody has asked for it in a
    // few seconds (room-interiors.js keep), and the street's worker draws from its own, so nobody did: the step in found
    // no mesh, covered the view and stood you 2 m inside (the Embassy, 2026-12-16). owSeamless asks for it.
    if (Math.hypot(px - ax, py - ay) < DOOR_ROOM_NEAR) owSeamless(s, d);
    // ⚠ NO AUTOMATIC DOORS. A door opens only when F works it (footDoor sets d.hold); coming up to one does nothing.
    // Once open it stays open while you're still at it, so a door you opened doesn't shut in your face.
    // (never shortened: F's own hold is longer, and cutting it to DOOR_HOLD_MS shut the door on a slow frame)
    if (near && !d.locked && (d.hold || 0) > now) d.hold = Math.max(d.hold, now + DOOR_HOLD_MS);
    if (d.open === undefined) d.open = 0;   // no door stands open by itself, not even one you've just come out of
    // a door the server holds open (`held`: its row's open, worked by `open <dir> door` or its hologram) stands open
    // and not before the room behind it is built (roomOwed): the hold F gave it starts again when it does open
    if ((d.hold || 0) > now) { if (near && !(d.open > 0) && roomOwed(s, d)) { d.hold = Math.max(d.hold, now + DOOR_SWING_S * 1000 + DOOR_HOLD_MS); out.owed = true; } } else if (!d.held) d.owed = 0;
    const want = (((d.hold || 0) > now && !d.owed) || (d.held && !d.locked)) ? 1 : 0, k = d.open || 0, step = dt / (want > k ? (d.swing ? DOOR_SWING_S : DOOR_OPEN_S) : DOOR_SHUT_S);
    d.open = Math.abs(want - k) <= step ? want : k + Math.sign(want - k) * step;
    // the glass is drawn only for a building that has it; any other door is the arm's own (the Cherry Pit's bars)
    // and behind any door, the lobby as it was last seen from it (lobby-still.js), so the street looks into it
    // a plain door (not automatic glass) is drawn here too, as one barred leaf that swings in when F opens it, over
    // whatever the arm baked into its doorway (glass/street-doors.js barredLeaf)
    const glass = !!(g.leaves && d.slide), card = null, bars = !!(g.leaves && !d.slide);
    // the door F works on, ringed (owPromptOutline); one with no leaves of ours is sent for its ring alone
    const hl = d === s.owHlDoor;
    if (hl && !(glass || card || bars)) out.push({ x: d.gx, y: d.gy, E: g.E, plane: g.plane, wall: g.wall, back: g.back, half: g.half, sill: g.sill || 0, top: g.top, fit: g.fit, cx: g.cx || 0, look: d.look || null, hl: true, ring: true });
    // (`w`: the room's own opening in metres, and `headZ` its head in tiles, which the leaves are cut to from inside,
    // glass/street-doors.js)
    if (glass || card || bars) out.push({ ...(hl ? { hl: true } : {}), x: d.gx, y: d.gy, ...(d.look?.through ? {} : { w: d.w }), ...(s.inside && !d.look?.through ? { headZ: doorHeadZ(s, d).z, leafZ: doorHeadZ(s, d).leaf } : {}), E: g.E, plane: g.plane, wall: g.wall, back: g.back, half: g.half, sill: g.sill || 0, top: g.top, fit: g.fit, open: d.open * d.open * (3 - 2 * d.open), glass, card, look: d.look || null, cx: g.cx || 0, kind: d.kind || null, ...(d.swing ? { swing: true } : {}), ...(bars ? { bars: true } : {}), ...(d.locked ? { locked: true } : {}), ...(s.interiors?.some((r) => r.gx === d.gx && r.gy === d.gy) ? { rooms: true } : {}) });
  }
  return out.length ? out : null;
}

// ── ON FOOT: A DEPOT'S ROLLER DOOR ───────────────────────────────────────────
// A shed's door (windshield.js drawVehicleBay) goes up for somebody walking to it, as it does for a truck rolling at
// it, at a walker's distances: it starts up as you come within BAY_WALK_NEAR of the opening, and comes down a beat
// after you've gone. A roller is slower than a glass pair, so a brisk walk meets it still rising, and it holds you
// (bayFootSolid) until its bottom edge is over your head. How far up each one is goes to the renderer as
// `bayDoors`, so the door you see is the door that stops you, and onto the building's door record (`d.open`), so the
// step in (watchFoot) waits for it too. Every shed round you, whether or not it has a Stage behind it.
const BAY_WALK_NEAR = 5 * METRE, BAY_UP_S = 1.4, BAY_DOWN_S = 2.2, BAY_HOLD_MS = 1500;
const BAY_ENTER_AT = -0.03;   // the step in is taken just under the door, inside the threshold, not out on the apron
function bayWalk(s, now, dt) {
  const f = s.foot, fv = s.freeCam.view();
  if (!f || !fv || !s.map || !windshieldLoaded()) return null;
  const ax = s.gx + fv.x, ay = s.gy + fv.y, cx = Math.round(ax), cy = Math.round(ay);
  const bays = f.bays || (f.bays = new Map()), out = [];
  for (const [k, b] of bays) if (now - b.seen > 1000) bays.delete(k);   // a shed you've walked away from
  for (let wy = cy - 3; wy <= cy + 3; wy++) for (let wx = cx - 3; wx <= cx + 3; wx++) {
    const c = cellOf(s, wx, wy);
    if (c?.mark !== 'bay') continue;
    const key = `${wx},${wy}`, D = bayDims(c), E = EDGE_VEC[c.ent] || EDGE_VEC.south;
    // the walker in the shed's own frame: x along its front, y out through the door
    const ox = ax - wx, oy = ay - wy, lx = ox * E[1] - oy * E[0], ly = ox * E[0] + oy * E[1];
    // (in its room counts, right up to the door's line: stood there a moment, it came down and you were shut in)
    const inside = (s.inside?.gx === wx && s.inside.gy === wy) || (Math.abs(lx) < D.HW && Math.abs(ly) < D.HL);
    const near = inside || (ly > D.HL - 0.05 && Math.hypot(Math.max(0, Math.abs(lx) - D.DOOR_W), ly - D.HL) < BAY_WALK_NEAR);
    let b = bays.get(key);
    if (!b) bays.set(key, (b = { open: near ? 1 : 0, hold: 0 }));   // come out of it, it's up behind you
    b.seen = now;
    // no automatic doors: F raises it (footDoor); it stays up while you're under it or at a door you opened
    if (inside || (near && b.hold > now)) b.hold = Math.max(b.hold, now + BAY_HOLD_MS);
    const want = b.hold > now ? 1 : 0, step = dt / (want > b.open ? BAY_UP_S : BAY_DOWN_S);
    b.open = Math.abs(want - b.open) <= step ? want : b.open + Math.sign(want - b.open) * step;
    out.push({ x: wx, y: wy, open: b.open });
  }
  for (const d of f.doors) {
    const b = bays.get(`${d.gx},${d.gy}`);
    if (!b) continue;
    d.open = b.open;
    if (Math.hypot(d.gx - ax, d.gy - ay) < DOOR_ROOM_NEAR + 1) owSeamless(s, d);   // its room kept in hand, as doorLeaves does (a heavy hangar's door is a tile out)
  }
  return out.length ? out : null;
}

// The part of a doorway nearest you. ⚠ A ROLLER DOOR IS 7 TO 29 m WIDE: measured to its middle, F did nothing anywhere but the
// middle, and at the heavy hangar you stood at the shut door 14 m along from the only place it worked (2026-12-25).
const DOOR_MID = 0.9 * METRE;   // half an ordinary doorway: only what's wider than that counts
function doorSpot(d, g, ax, ay) {
  const E = EDGE_VEC[d.edge], w = Math.max(0, g.half - DOOR_MID), mid = g.at(0, g.wall);
  const along = (ax - mid[0]) * E[1] - (ay - mid[1]) * E[0];
  return w ? g.at(Math.max(-w, Math.min(w, along)), g.wall) : mid;
}
// F AT A DOOR: opens it, and you walk in. The same as from inside (owStreetDoorF): the door stays open while you're at it
// (doorLeaves, bayWalk), and the step through it is watchFoot's. It used to walk you in as well, from up to 2.6 m off in
// 0.65 s, twice a walk's pace.
// Whether the tile you're on is in front of a door: the one tile its edge faces, and for a door wider than a tile the ones
// either side of that too. The heavy hangar's is 29 m, and F did nothing along the outer 6 m of each end (2026-12-25). The
// server takes the step in from any tile touching the building's (plugins/freelook cmdFootstep).
function frontOf(d, T, g) {
  const E = EDGE_VEC[d.edge];
  if (!E) return false;
  const dx = T.gx - d.gx - E[0], dy = T.gy - d.gy - E[1];
  return (!dx && !dy) || (!!g && g.half > 0.5 && dx * E[0] + dy * E[1] === 0 && Math.abs(dx) + Math.abs(dy) === 1);
}
// The street door F would take you in by from where you stand, or null: footDoor's own test, which the prompt reads too.
function footDoorNear(s) {
  const f = s.foot, fv = s.freeCam.view();
  if (!f || !fv || !s.map || f.pending || s.inside) return null;
  const ax = s.gx + fv.x, ay = s.gy + fv.y, T = f.tile;
  for (const d of f.doors) {
    if (Math.abs(T.gx - d.gx) > 1 || Math.abs(T.gy - d.gy) > 1) continue;
    const g = doorway(s, d);
    if (!g || !frontOf(d, T, g)) continue;
    const [px, py] = doorSpot(d, g, ax, ay);
    // (never less than an arm's reach: a heavy hangar's door is 0.42 of a tile outside its own tile, and the set-back came
    // out negative there, so F never opened it)
    if (Math.hypot(px - ax, py - ay) > DOOR_NEAR + Math.max(0, 0.5 - g.wall)) continue;
    return { d, g, px, py, ax, ay };
  }
  return null;
}
// The street door of the building you're inside, on the side a way out leads, or null.
function owStreetDoorOf(s, dir) {
  const I = s.inside;
  if (!I || !s.foot?.doors) return null;
  return s.foot.doors.find((d) => d.gx === I.gx && d.gy === I.gy && (!dir || d.edge === dir)) || null;
}
// F INSIDE, AT THE STREET DOOR: it opens and stays open while you're at it, and the step out through it goes as before
// The street door you're stood at inside and F would open, or null: owStreetDoorF's test, which the prompt reads too.
// A locked door opens from inside when its lock lets you through (a shop lock from inside, or your own), as its
// hologram says (`pass` on the room's lock for that way); otherwise Unlock or Hack on the hologram first
function owStreetDoorNear(s) {
  const I = s.inside, v = s.freeCam.view();
  if (!I?.room || !v) return null;
  // ⚠ ONE OF THIS ROOM'S OWN FRONT DOORS, the nearest. It was the first street door on the tile, whatever room you were
  // in: eight floors up at Corbett Mansions F opened the street door under you, and a building with two only had one
  let best = null, near = DOOR_NEAR + 1.5;
  for (const o of I.room.L?.spec?.openings || []) {
    const d = o.kind === 'front' && o.dir ? owStreetDoorOf(s, o.dir) : null;
    if (!d || (d.locked && !(I.locks || []).some((k) => k.dir === d.edge && (k.pass || !k.locked)))) continue;
    const g = doorway(s, d);
    if (!g) continue;
    const [px, py] = doorSpot(d, g, s.gx + v.x, s.gy + v.y), far = Math.hypot(px - (s.gx + v.x), py - (s.gy + v.y));
    if (far <= near) { near = far; best = { d, px, py }; }
  }
  return best;
}
function owStreetDoorF(s) {
  const hit = owStreetDoorNear(s);
  if (!hit) return false;
  const { d } = hit;
  d.hold = performance.now() + DOOR_OPEN_S * 1000 + DOOR_HOLD_MS * 3;
  return true;
}
// Whether the door F would open is up already, or on its way: there's nothing for F to do, and no prompt
function footDoorUp(s, { d, g }) {
  if (d.locked && !g.bay) return false;
  if (!g.bay) return (d.hold || 0) > performance.now() || !!d.held;
  const b = s.foot.bays?.get(`${d.gx},${d.gy}`);
  return !!b && b.hold > performance.now();
}
function footDoor(s) {
  if (s.inside) { owStreetDoorF(s); return; }
  const f = s.foot, hit = footDoorNear(s);
  if (!hit) return;
  const { d, g } = hit;
  // A LOCKED DOOR stays shut. Your own home's (`mine`) is unlocked by the ordinary verb, toward the building, and opens
  // as you come up once the server sends it unlocked; anybody else's is tried, and the move gate says it's locked.
  if (d.locked && !g.bay) {
    const toward = { north: 'south', south: 'north', east: 'west', west: 'east' }[d.edge];
    f.onMove(d.mine && toward ? `unlock ${toward} door` : `footstep ${d.gx} ${d.gy}`);
    // taken as unlocked until the next window says otherwise; if it wasn't, the move gate still holds you outside
    if (d.mine && toward) d.locked = false;
    return;
  }
  // every door opens on F at its own pace (glass parts, a leaf or a gate swings or folds, a depot's roller goes up), and
  // holds you till it's open (footBlockAt)
  const now = performance.now(), bay = g.bay ? f.bays?.get(`${d.gx},${d.gy}`) : null;
  if (g.bay && !bay) return;
  const wait = Math.round((bay ? BAY_UP_S : d.swing ? DOOR_SWING_S : DOOR_OPEN_S) * 1000 * (1 - (d.open || 0)));
  if (bay) bay.hold = now + wait + BAY_HOLD_MS;
  else d.hold = now + wait + DOOR_HOLD_MS;
}

// Where the server put you after a step on foot.
// The view leads on foot (watchFoot), so an ordinary answer only confirms a tile it's already left behind; a refused
// step (a gate said no) is the one that moves the view: back inside the tile the server has you on.
// ⚠ AND A MOVE THE VIEW DIDN'T MAKE (`moved`: a typed `north`, a click on the minimap, a GPS walk, a queued step) moves
// the view too. It used to be taken as a confirmation and dropped, so the text map went one way and the eye stayed.
// `freelook_doors`: a street door's lock was worked by hand (plugins/freelook streetLockChanged). How each door near you
// stands now, taken onto the doors the view already has, so the one you're at opens to you or stays shut and its card
// changes (streetLock). Only the lock fields: the doors themselves came with the window.
export function freelookDoors(msg) {
  const f = st?.foot;
  if (!f?.doors || !Array.isArray(msg?.doors)) return;
  const by = new Map(msg.doors.map((d) => [`${d.gx},${d.gy},${d.edge}`, d]));
  for (const d of f.doors) {
    const n = by.get(`${d.gx},${d.gy},${d.edge}`);
    if (!n) continue;
    for (const k of ['locked', 'mine', 'hack', 'noun', 'held']) { if (n[k] !== undefined) d[k] = n[k]; else delete d[k]; }
  }
  st.owCardAt = 0;   // the card answers on its next tick, not OW_CARD_MS on
}
export function freelookStep(msg) {
  const s = st, f = s?.foot;
  if (!f) return;
  freelookSetHere(msg.here);
  if (Number.isInteger(msg.gx) && Number.isInteger(msg.gy)) f.server = { gx: msg.gx, gy: msg.gy };
  if (!msg.refused && !msg.moved) {
    f.pending = null;
    if (f.sent && f.sent.gx === msg.gx && f.sent.gy === msg.gy) f.sent = null;
    return;
  }
  f.tile = { gx: msg.gx, gy: msg.gy };
  f.pending = null; f.sent = null;
  if (msg.refused) f.walkIn = null;
  uncoverPane();
  // why it wouldn't let you (a shut club, a locked door), on the view rather than only in the log behind it
  if (msg.refused && msg.message) s.flash?.(String(msg.message).replace(/<[^>]*>/g, ''), 6000);
  // walking round inside in GLASS (ONE_WORLD): the room has you, not the street, unless the server has moved you out of it
  if (s.inside) { if (msg.moved && !msg.refused && !(s.interiors || []).some((r) => r.zone === msg.zone)) putOut(s, msg); return; }
  const fv = s.freeCam.view();
  if (!fv) return;
  const ax = s.gx + fv.x, ay = s.gy + fv.y;
  // moved by the server and already there (stood on its doorstep as the street door let you out): nothing to do
  if (msg.moved && Math.round(ax) === msg.gx && Math.round(ay) === msg.gy) return;
  // ⚠ NOR STOOD IN THE DOORWAY YOU JUST CAME OUT OF. A door set back in its tile (Higher Purchase, The Flute) is still on the
  // building's tile as you step through, and the clamp below threw you 3 m out onto the pavement. You walk the rest.
  if (msg.moved && f.outOf === Math.round(ax) + ',' + Math.round(ay) && Math.abs(Math.round(ax) - msg.gx) + Math.abs(Math.round(ay) - msg.gy) === 1) return;
  const bx = msg.gx + Math.max(-0.42, Math.min(0.42, ax - msg.gx)), by = msg.gy + Math.max(-0.42, Math.min(0.42, ay - msg.gy));
  s.freeCam.rebase(bx - ax, by - ay);
}

function ensureFreelookStyles() {
  const el = document.getElementById('freelook-styles') || document.createElement('style');
  el.id = 'freelook-styles';
  // Rewritten every time rather than early-returned, for the reason helm-mode gives: a stale block
  // left by an older build would pin the old layout under this module's fresh JS.
  el.textContent = `
    #area-content:has(.fl-root){ height:100%; overflow:hidden; overscroll-behavior:contain; touch-action:none; }
    .fl-root{ position:relative; width:100%; height:100%; min-height:380px; overflow:hidden;
      overscroll-behavior:contain; touch-action:none; background:#05070b; }
    .fl-view, .fl-view .ws-wrap{ position:absolute; inset:0; }
    /* a Cachet's keypad, for whoever may know of it (owPadTick) */
    .fl-padcue{ position:absolute; z-index:3; width:26px; height:26px; margin:-13px 0 0 -13px; border-radius:50%; pointer-events:none;
      border:2px solid rgba(232,176,112,0.9); box-shadow:0 0 10px rgba(232,176,112,0.55), inset 0 0 6px rgba(232,176,112,0.35);
      animation:fl-padcue 1.6s ease-out infinite; }
    .fl-padcue[hidden]{ display:none; }
    @keyframes fl-padcue{ 0%{ transform:scale(0.7); opacity:0.95; } 70%{ transform:scale(1.35); opacity:0.15; } 100%{ transform:scale(1.35); opacity:0; } }
    html[data-motion="off"] .fl-padcue{ animation:none; opacity:0.8; }
    /* The chrome fades with the rest of the free camera's — see bindFreeCamIdle. Anything on this
       glass is in the shot, and the two things that cannot simply go are the way out and the way
       out written down, so they go on a timer instead. */
    .fl-chips{ position:absolute; top:8px; right:8px; z-index:6; display:flex; gap:6px; align-items:center;
      transition:opacity .35s linear; }
    .fl-chip{ font:10px/1 monospace; letter-spacing:1px; color:#dfe6ef; background:rgba(8,11,15,0.62);
      border:1px solid rgba(255,255,255,0.16); border-radius:9px; padding:5px 9px; }
    html[data-intro] .fl-chips, html[data-intro] .foot-dock{ display:none !important; }   /* the intro, In Between to the Collapse: nothing in the corner till the Clone Facility (environment.js) */
    button.fl-chip{ cursor:pointer; }
    button.fl-chip:hover{ border-color:rgba(255,255,255,0.42); }
    /* A pressed rung reads as pressed, the '.on' convention every other corner in this client uses.
       ⚠ The two readouts are SPANs and must never pick this up — 'button.fl-chip' rather than
       '.fl-chip', or a weather chip that happened to be given the class would light like a switch. */
    button.fl-chip.on{ background:rgba(233,241,250,0.90); color:#0a0f16; border-color:rgba(233,241,250,0.95); }
    /* FPS / FLY is a word where its neighbours are glyphs, so it gets a fixed width — otherwise the
       whole row shuffles sideways every time the mode changes and the button you were aiming at has
       moved. Same reason the flight sim's ◎ EXT is padded rather than sized to its text. */
    button.fl-chip.fl-fps{ min-width:34px; text-align:center; }
    /* On a phone the corner row is a row of 44px targets rather than 10px text. */
    html[data-density="compact"] .fl-chips{ gap:4px; flex-wrap:wrap; justify-content:flex-end; max-width:calc(100% - 16px); }
    html[data-density="compact"] .fl-chip{ font-size:12px; padding:0 10px; min-height:36px; display:inline-flex; align-items:center; }
    html[data-density="compact"] button.fl-chip{ min-width:40px; justify-content:center; }
    html[data-density="compact"] .fl-hint{ white-space:normal; width:max-content; max-width:calc(100% - 24px); text-align:center; line-height:1.35; }
    .fl-hint{ position:absolute; left:50%; bottom:12px; transform:translateX(-50%); z-index:6;
      font:11px/1 system-ui,sans-serif; letter-spacing:0.6px; color:#dfe6ef; background:rgba(8,11,15,0.62);
      padding:4px 12px; border-radius:11px; border:1px solid rgba(255,255,255,0.16);
      pointer-events:none; white-space:nowrap; transition:opacity .35s linear; }
    /* ── ⚠ THE HINT FADES AND THE BUTTONS DO NOT, WHICH IS THE OPPOSITE OF THE THREE SEATS ──
       In the cab, the cockpit and the wheelhouse the free camera is a MODE: you press O to take it
       off its mount and O to put it back, the vehicle is still there underneath, and the chrome
       going quiet after a few seconds is the reward for composing a shot. Out here the camera is
       never on a mount — this view IS the detached camera — so that timer is not a mode, it is the
       permanent state of the view: two and a half seconds after it opens, the way out, the big
       screen button and both readouts are gone and stay gone.
       ⚠ AND THE ONE THING THAT BRINGS THEM BACK IS THE ONE THING YOU CANNOT SPEND. Waking the
       chrome means moving the mouse, and in here the mouse IS the camera — so you cannot look at
       the row without losing the shot you were lining up, which is exactly when you wanted it.
       Reported as the buttons having disappeared, and they had.
       So the row stays. What the fade was FOR — a picture with nothing on it — is big screen's job
       now, and big screen takes the lot outright rather than hoping nobody breathes on the desk.
       The hint keeps the timer, because it is a paragraph of text across the bottom of the frame
       and it is genuinely read once. */
    body.freecam-idle .fl-hint{ opacity:0; }
    /* ── BIG SCREEN ────────────────────────────────────────────────────────
       Everything but the picture. The chips and the hint fade on the free camera's own timer up
       there; in here they go outright, because the way out of big screen is Esc and the mode
       carries its own line saying so — and O still closes the view from inside it.
       ⚠ AN ALLOW-LIST, the shape the three seats already use, so anything hung on this glass
       later is out of the shot the day it arrives. '.ws-label' is the vantage's own name in the
       corner, which is a caption, and there is no windscreen out here for the A-pillars to be. */
    /* David, 2026-12-04: big screen keeps the HUD and the chat bubbles, so only the hint paragraph goes. */
    body.bigscreen .fl-root > .fl-hint{ display:none !important; }
    /* On foot the Pack and tablet are bottom right (foot-dock.css), and stay there in big screen as they do in a
       room: your pockets don't go because the picture got bigger. On a phone the hint wraps, so it goes above them. */
    html[data-density="compact"] .fl-root:has(.foot-dock) .fl-hint{ bottom:64px; }
    body.bigscreen .fl-root .ws-label,
    body.bigscreen .fl-root .ws-frame::after{ display:none; }
    /* ── THROUGH A TELESCOPE (atEyepiece) ──
       The round glass and the black round it are the frame's own (gl/scope-lens.js). What's laid over a room is off,
       since it's placed on the frame as it was before the glass bent it. */
    .fl-scope .fl-view{ background:#000; }
    .fl-scope .foot-dock, .fl-scope .ow-card, .fl-scope .ow-says, .fl-scope .rs-tv, .fl-scope .st-tags{ display:none !important; }
    .fl-scope-cap{ position:absolute; right:14px; bottom:12px; z-index:6; pointer-events:none; white-space:pre-line;
      display:flex; flex-direction:column; align-items:flex-end; gap:6px; text-align:right;
      font:11px/1.45 system-ui,sans-serif; letter-spacing:0.4px; color:rgba(223,230,239,0.78); }
    .fl-scope-cap b{ order:2; font:600 20px/1 system-ui,sans-serif; letter-spacing:0; font-variant-numeric:tabular-nums; color:rgba(233,241,250,0.92); }
    .fl-scope-cap span{ animation:fl-scope-keys 9s linear forwards; }
    @keyframes fl-scope-keys{ 0%, 85%{ opacity:1; } 100%{ opacity:0; visibility:hidden; } }`;
  if (!el.parentNode) document.head.appendChild(el);
}
