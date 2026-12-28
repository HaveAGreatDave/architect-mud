// THE DETACHED CAMERA — one implementation, three vehicles.
//
// The chase camera that every external view already had can orbit, pitch and dolly, but it is
// bolted to the thing it is watching: turn the vehicle and the shot turns with it. This is the
// other kind. You put the camera somewhere, point it, and the world carries on in front of it.
//
// WHY IT LIVES HERE AND NOT IN THREE PANELS. The flight sim, the truck cab and the yacht helm all
// render through `paintWindshield` and all three wanted the same thing, so the state and the input
// are written once and each panel does two things: forward its key events, and hand the resulting
// `view()` to the renderer as `freeCam`. Everything vehicle-specific — what "hold your attitude and
// speed" means for an aeroplane versus a truck — stays in the panel, because those are three
// genuinely different sentences and pretending otherwise would put a gearbox in this file.
//
// ⚠ IT IS PRESENTATION, AND ONLY PRESENTATION. Nothing here reaches the server. The rig keeps
// driving, the aircraft keeps flying, the odometer keeps counting: the camera has been taken off
// its mount, and that is the entire change. A free camera that paused the world would be a
// different feature with a different name, and one you could not use to photograph anything moving.

const DEG = Math.PI / 180;
// Tiles per second on the sticks. The base is a walking-pace dolly — slow enough to place a shot —
// and the modifiers are what make the same control useful for crossing a yard.
const BASE = 1.1, FAST = 5.5, SLOW = 0.28;
const LOOK = 62;          // degrees per second on the arrow keys
const PITCH_LIM = 1.35;   // ~77°, short of straight up/down where the projection stops meaning much

// Which keys this owns while it is active. Deliberately a SET rather than a series of comparisons
// scattered through a keydown handler: while the camera is detached these keys belong to it and to
// nothing else, and the panel needs one honest answer to "did the camera take that?".
const OWNED = new Set(['w', 'a', 's', 'd', 'q', 'e', 'r', 'f', 'z', 'x',
  'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', 'control']);
// Degrees of yaw per pixel of mouse movement. Slow enough that a full sweep is a deliberate gesture
// rather than a flick — this is a camera you are aiming, not a first-person shooter. The two are
// matched (0.22° is 0.0038 rad), so a pixel sideways and a pixel up turn the eye the same amount.
const MOUSE_YAW = 0.22, MOUSE_PITCH = 0.0038;
// ── AND THE RIM OF THE GLASS KEEPS TURNING ───────────────────────────────────
// Without a pointer lock the aim reads the cursor's TRAVEL, and travel telescopes: every delta the
// glass will ever report sums to `x_now − x_start`, which is bounded by the width of the window. At
// MOUSE_YAW that is 141° on a 640px pane and 180° on an 820px one — and a second sweep does not add
// to it, because bringing the cursor back un-turns exactly what it turned. So the camera reaches the
// right-hand edge of the screen and stops turning right, for the rest of the session. Pitch is
// clipped the same way on any pane under 720px tall, which is most of them.
//
// ⚠ THE COMMENT ON bindFreeCamPointer USED TO SAY "a full turn takes a couple of sweeps". It cannot:
// putting the cursor back is the whole of what the lock does, and without it there is no second
// sweep to be had. Reported as the camera only going half way round, and 180° is what the arithmetic
// says the widest ordinary pane will give.
//
// So the rim of the glass keeps the gesture going: a cursor parked in the last strip of it goes on
// aiming at a rate, the way an RTS scrolls its map when you push a map edge. It COMPOSES with the
// delta rather than replacing it — fine aim in the middle of the glass, an unbounded turn at the
// edge of it — and it is the UNLOCKED branch alone, because under a lock the pointer is nowhere and
// there is no rim to be near.
//
// ⚠ IT IS SPENT AS PIXELS PER SECOND, NOT AS DEGREES, and goes through the same `aim` the mouse
// does. A degrees-per-second constant here would be a second opinion about what a pixel is worth,
// which is the one thing MOUSE_YAW and MOUSE_PITCH are written to agree about; this way the two axes
// stay matched at the rim for free.
const EDGE_MARGIN = 96, EDGE_PX = 620;
// How long a rim push outlives the last pointer move. The rim turns only while the mouse is moving.
const PUSH_IDLE_MS = 80;
// ── THE KEY THAT HANDS THE MOUSE BACK ────────────────────────────────────────
// Deliberately NOT in OWNED: that set is keys whose HELD state flies the camera, and this one is an
// edge.
//
// ⚠ U AND N ARE THE ONLY LETTERS LEFT, and that is measured rather than eyeballed. The cab binds
// nearly the whole alphabet — K cranks the engine, M swaps the box to auto, P parks, T opens the
// galley — and the cockpit most of the rest; two earlier picks, M and then K, were each already
// the cab's. A collision would in fact be harmless, because `onKey`'s first line means a STOWED
// camera consumes nothing and the seat's own keys are suspended while it is out (the camera
// already takes W/A/S/D, Z and X/C exactly that way, and the harness asserts the stowed half).
// But harmless is not the same as free: a driver pressing a key should not have to know which
// mode they are in to know what it does.
const POINTER_KEY = 'u';
// ── HOW FAST IT FLIES ────────────────────────────────────────────────────────
// A multiplier on everything in `step` that MOVES the camera, on [ and ]. BASE and FAST are two
// speeds and the gap between them is the whole of what the camera has: crossing the Basin at 5.5
// tiles a second is a long wait, and placing an eye a hand's breadth off a sign at 1.1 overshoots
// the shot every time. The modifiers stay exactly what they are and multiply THROUGH this, so a rung
// moves the walk, the sprint and the crawl together rather than being a fourth speed to remember.
//
// ⚠ GEOMETRIC, AND ITS OWN INVERSE AT EVERY RUNG — the rule the lens ladder is written to, for the
// same reason: a step down and back up is the speed you had, and a stop that is not a power of the
// step would quietly break that at the ends.
//
// ⚠ AND NO READOUT, WHICH IS A DECISION RATHER THAN AN OMISSION. The wheel's own nine-rung ladder
// has none either: you judge a lens by the picture and a speed by how fast the camera moves, and a
// number on the glass would be a number in a shot somebody is composing. What makes that honest is
// that `open` puts it back to 1 — the same reason the fov beside it does — so a rung is always
// counted from a known place rather than from wherever the last session left it.
const SPEED_STEP = 1.5, SPEED_LIM = 4;
const SPEED_MIN = Math.pow(SPEED_STEP, -SPEED_LIM), SPEED_MAX = Math.pow(SPEED_STEP, SPEED_LIM);
// ⚠ NOT IN `OWNED`: that set is keys whose HELD state flies the camera, and these are edges. They
// deliberately do NOT guard on repeat the way POINTER_KEY does — holding one is a ramp, which is the
// obvious thing to do with a ladder and costs nothing to allow.
const SPEED_DOWN = '[', SPEED_UP = ']';
const ROLL_RATE = 48;     // degrees per second on Z/X
const ROLL_LIM = Math.PI; // all the way over, both ways: a dutch angle has no natural stopping point
// The camera may go under the road — briefly, and on purpose, because a low shot looking up at a
// rig is worth having and the ground is not solid to a camera. What it may not do is fall forever.
// ⚠ AND UNDER THE SEA, A LONG WAY (plugins/submersible): the Deep's floor is ~1 km down, so the hard
// limit is well below it, and what actually stops the camera is the ground or seabed under it — see
// clampFloor, which the view calls every frame with the bottom from seabed-scene.js.
const Z_MIN = -160, Z_MAX = 40;
// ⚠ THE ORBIT KEEPS THE OLD FLOOR. It swings round a SUBJECT, which is a vehicle standing on something,
// so going under it is the brief look-up shot and never a dive; the deep limit is for free flight.
const Z_ORBIT_MIN = -0.6;
// ── STANDING UP ──────────────────────────────────────────────────────────────
//
// The same camera with its feet on something. A flying camera and a standing one are not two
// cameras: they are one camera under two constraints, so this is a MODE rather than a second file —
// the mouse, the rim push, the lens, the speed ladder, the idle fade and the key routing are all
// exactly the ones above, and what changes is three things about where the eye may be.
//
//   · FORWARD IS ALONG THE GROUND, NOT ALONG THE LENS. This is the whole difference between a
//     camera and a person, and it is the one everybody means by "FPS controls": flying, W carries
//     the pitch, so looking up and pressing W takes off. Standing, you look up at the sky and walk
//     forward, which is what a body does.
//   · THE EYE HEIGHT IS NOT YOURS TO SET. It is handed in and can be re-handed every frame (see
//     `setEye`), which is what lets a deck that is riding a swell carry the shot with it. R/F and
//     the two mouse buttons are then inert BY ARITHMETIC rather than by a guard: every one of them
//     spends its motion through the same chokepoint, and the chokepoint overwrites z.
//   · AND THERE IS A LEASH. `stand` is a place, so a camera that could be walked off it would not
//     be standing anywhere — it would be a flying camera that started low. The radius is a circle
//     about the spot you were put down on; WASD still moves you inside it, which is what keeps this
//     a first-person view rather than a fixed frame with a mouse bolted to it.
//
// ⚠ THE ORBIT AND THE ROLL ARE REFUSED, and they are refused for two different reasons. The orbit
// MOVES THE EYE — that is what an orbit is — so it would walk straight through the leash; and the
// roll is a dutch angle, which is a thing a camera does and not a thing a head does.
const STAND_LEASH = 0.55;   // tiles — about a deck's width; the default when a vantage names none
const STAND_WALK = 0.05;   // on foot: 0.055 tiles/s at the base rung, shift for a jog
const STAND_EYE = 0.12;     // tiles — a standing eye, the cab's own 0.139 taken down to a person
// ── THE LENS ─────────────────────────────────────────────────────────────────
// A multiplier on the focal length, spent as the renderer's own `fovMul` — 1 is the seat's field of
// view, above it a longer lens, below it a wider one. It is the OTHER half of the wheel, and the
// difference is the whole reason both are here rather than one: a dolly moves the eye and a zoom
// does not, so the two can frame the same subject at the same size and disagree about everything
// behind it. Bounded either side, because past the top end the ground plane is a slab and the frame
// is all texture, and past the bottom a building two tiles away has receded into scenery.
// ⚠ THE STEP IS ITS OWN INVERSE. A notch down and back up is the shot you had — the reversibility
// the orbit is written for, and why this is not the chase camera's 1.1/0.9 (which is 0.99).
const FOV_MAX = 3.2, FOV_STEP = 1.1;
// ⚠ AND THE WIDE STOP IS A PAN LIMIT, NOT A FRAMING ONE. `proj` is a pinhole, so a yaw moves a
// point by FL·tan and its pan rate goes as sec² of its angle off the optical axis — the wider the
// lens, the more a turn SHEARS the frame instead of turning it. At the seat's own lens the corner
// of the frame is 59° off axis and pans 3.8× the centre, which reads as an ordinary wide lens.
// This was 0.4: a 146° field whose corner is 76° off axis and pans 16.5×, so the middle of the
// shot barely moved while the sides tore past — reported as the whole city shifting when you look
// left and right, and only at the wide end of the wheel. Four notches down is the last one that
// keeps the corner under 68° (128°, 7.0×): still a genuinely wide lens, about double the seat's
// own shear rather than four times it. ⚠ ON THE LADDER DELIBERATELY — a stop that is not a power
// of the step makes the step stop being its own inverse at the clamp, so a wheel down to the stop
// and back up would never return to the 1 it started from.
const FOV_MIN = Math.pow(FOV_STEP, -4);   // ≈0.683
// An eyepiece (setLens `min` past 1): a notch of the wheel, how fast the lens slides to it (per second), and how many
// times the naked eye's speed the picture goes by under the same drag.
export const TUBE_STEP = 1.16;
const TUBE_EASE = 6, TUBE_TURN = 1.25;
// ── THE ORBIT ────────────────────────────────────────────────────────────────
// Per pixel, and deliberately THE SAME NUMBERS THE CHASE CAMERA'S MIDDLE-DRAG USES (see cab-view's
// extYaw/extPitch handler): this is the gesture a player has already learnt on the view they came
// from, and a turntable that swung at a different rate depending on whether the camera was on its
// mount would read as two instruments.
const ORBIT_AZ = 0.30, ORBIT_EL = 0.006;
// How far up and over it may swing. Matches the chase's own upper clamp; short of the pole, where a
// near-vertical orbit stretches everything it is looking at into a spindle.
const ORBIT_LIM = 1.15;
// ⚠ AN ORBIT NEEDS A RADIUS, and the camera opens with none — all three panels seed it at x=0,y=0,
// which is the vehicle's own tile. Swinging round a subject you are standing inside is a rotation
// with nothing to show for it, so the first orbit input backs the eye off to here.
const ORBIT_MIN = 1.2;
// What the arc goes round, in world-z: roughly the middle of the thing being looked at (the chase
// camera solves this per class; a detached camera has no subject to ask). It sets where the swing
// is centred and nothing else — a few hundredths either way moves no control the player can feel.
// Exported because the harness asserts the subject stays centred, and it cannot ask that question
// without knowing what the subject is; a copy of the number there would be a second opinion.
export const ORBIT_PIVOT_Z = 0.3;
// ── FOLLOWING A SUBJECT ──────────────────────────────────────────────────────
// The orbit above goes round the window's origin, which in a seat is the vehicle and in freelook is
// nothing. `track` gives the camera a subject that moves: the panel hands in where it is every frame
// and the eye is put `d` tiles back from it along the aim. So everything that already AIMS the camera
// (the mouse, the rim, Q/E, the middle drag) swings it round the subject instead, with no new control.
// A bird is drawn at true size (a hawk's wingspan is ~0.07 tiles, a perched falcon ~0.02 tall), so
// the default is close and the lens goes to its longest stop on the way in. At 6 m and 2× a perched
// peregrine was a speck.
export const TRACK_NEAR = 0.15;                // tiles back from the subject; about 2.7 m (exported for the harness)
const TRACK_MIN = 0.08, TRACK_MAX = 8, TRACK_STEP = 1.25;
const TRACK_FOV = FOV_MAX;                     // the lens it zooms to on the way in
const TRACK_EASE = 3;                          // per second: how fast the fly-in and a swing to a new subject settle
// The keys that move the eye. Pressing one while tracking lets go of the subject where the camera
// is, and the key then flies it as usual.
const TRACK_LETGO = new Set(['w', 'a', 's', 'd', 'r', 'f']);
// ⚠ AND THE EYE MUST STAY OUT OF THE BUILDINGS. A hawk on a tower ledge has a wall a hand's breadth
// behind it, so the straight line in from wherever the camera was put the eye inside the tower and the
// whole shot was wall. The panel has the map, so it answers `reach` (see setTrackReach): how far the eye
// can back off the subject along a direction before something solid is in the way. The fly-in swings
// round to the nearest bearing that is clear at the follow distance, and while following the eye is
// pulled in to the first solid thing on the line, snapping in and easing back out like any
// third-person camera. The closest it is pulled is TRACK_HUG, just past the near clip.
const TRACK_HUG = 0.07;
// How long after a hand last turned the camera before a blocked line swings it on its own (ms).
const TRACK_HANDS_OFF = 1500;
// The bearings tried on the way in: the approach the camera is already on, then 30° steps either side,
// at the elevation it came in at, then from above, then from a little below.
const TRACK_TRY_YAW = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180];
// The three mouse buttons, named for what they do rather than for which finger presses them.
const BTNS = new Set(['up', 'down', 'orbit']);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function createFreeCam() {
  const st = { on: false, x: 0, y: 0, z: 0.45, yaw: 0, pitch: 0, roll: 0, fov: 1, speed: 1, px: 0, py: 0, keys: new Set(), btn: new Set(), notify: null, hold: true, holdNotify: null,
    // The touch thumbstick: right and forward on [-1, 1], and how far past the ring it is pushed on
    // [0, 1] (the run). See bindFreeCamTouch.
    sx: 0, sy: 0, run: 0, standNotify: null,
    // The standing constraints. `stand` off is the flying camera that always shipped, and every
    // expression below that reads these is written so that `stand: false` is the line it was.
    stand: false, eye: STAND_EYE, leash: 0, ax: 0, ay: 0,
    // The subject being followed ({ x, y, z, ox, oy, oz, d, want, cur, yawWant, pitchWant }, see
    // `track`), the lens the camera is easing toward, and the panel's answer to "how far is clear".
    trk: null, fovWant: null, reach: null,
    // the lens's two ends: the camera's own, or a telescope's (setLens)
    fovMin: FOV_MIN, fovMax: FOV_MAX };
  const held = (k) => st.keys.has(k);

  // ── ONE PLACE WHERE THE EYE IS PUT SOMEWHERE ────────────────────────────────
  // Every control that moves the camera ends here — WASD, the dolly, the orbit, the buttons — which
  // is what makes the standing constraints a property of the camera rather than a rule five callers
  // have to remember. Flying, it is the height clamp that was already on every one of them.
  const place = (x, y, z) => {
    if (st.stand) {
      // The leash, as a circle about the spot this camera was stood on. Clamped rather than
      // refused: walking into it should feel like the end of the deck, not like the controls
      // having stopped working.
      const dx = x - st.ax, dy = y - st.ay, d = Math.hypot(dx, dy);
      if (st.leash > 0 && d > st.leash) { const k = st.leash / d; x = st.ax + dx * k; y = st.ay + dy * k; }
      // what's in the way of somebody on foot (setWalkBlock): the panel answers with where the step ends
      if (st.walkBlock && st.placed) { const p = st.walkBlock(st.x, st.y, x, y); if (p) { x = p[0]; y = p[1]; } }
      st.placed = true;
      st.x = x; st.y = y; st.z = st.eye;
      return;
    }
    st.x = x; st.y = y; st.z = clamp(z, Z_MIN, Z_MAX);
  };

  // ── ONE PLACE WHERE A PIXEL BECOMES AN ANGLE ────────────────────────────────
  // Both the mouse and the rim push spend their travel here, which is what keeps them one control
  // rather than two: the rim is the same gesture continuing, so it must turn the camera at exactly
  // the rate the hand was turning it, and a second copy of this arithmetic is a second answer to
  // that. See EDGE_PX for why the push arrives as pixels rather than as degrees.
  const aim = (dx, dy) => {
    if (st.trk) handTrack();   // the hand has the aim; the fly-in's swing stops where it is
    st.yaw = ((st.yaw + dx * MOUSE_YAW) % 360 + 360) % 360;
    st.pitch = clamp(st.pitch - dy * MOUSE_PITCH, -PITCH_LIM, PITCH_LIM);
  };
  // The rim push stops the moment the gesture it belongs to does. Anything that takes the mouse away
  // — the pointer handed back, the lock arriving, the camera stowed, a blur — comes through here, and
  // a push left set by one of them is a camera turning on its own with nothing on screen doing it.
  const stopPush = () => { st.px = 0; st.py = 0; };
  const stopStick = () => { st.sx = 0; st.sy = 0; st.run = 0; };

  // Where the subject is, with the swing offset still to ease out (see `track`).
  const trkAt = () => { const t = st.trk; return [t.x + t.ox, t.y + t.oy, t.z + t.oz]; };
  // Turn the lens onto a point from where the eye is now: forward is (sin, −cos), so the yaw is
  // atan2(dx, −dy) and the pitch is the elevation of the line.
  const faceTo = (x, y, z) => {
    const dx = x - st.x, dy = y - st.y;
    st.yaw = ((Math.atan2(dx, -dy) / DEG) % 360 + 360) % 360;
    st.pitch = clamp(Math.atan2(z - st.z, Math.max(1e-3, Math.hypot(dx, dy))), -PITCH_LIM, PITCH_LIM);
  };
  // The unit vector from the subject back to the eye, for an aim (yaw degrees, pitch radians).
  const backOf = (yaw, pitch) => {
    const cp = Math.cos(pitch);
    return [-Math.sin(yaw * DEG) * cp, Math.cos(yaw * DEG) * cp, -Math.sin(pitch)];
  };
  const reachAlong = (p, u, max) => {
    if (!st.reach) return Infinity;
    const r = st.reach(p[0], p[1], p[2], u[0], u[1], u[2], max);
    return Number.isFinite(r) ? r : Infinity;
  };
  // The eye `d` back from the subject along the aim, so the subject stays centred whatever turns it,
  // and pulled in to whatever solid thing is on that line (see TRACK_HUG). `ease` is this frame's.
  // Returns how much of the line was clear.
  const trackPlace = (ease) => {
    const t = st.trk, p = trkAt(), u = backOf(st.yaw, st.pitch);
    const r = reachAlong(p, u, t.d);
    const d = Math.max(TRACK_HUG, Math.min(t.d, r));
    // ⚠ NOT SNAPPED IN WHILE A SWING IS GOING. The fly-in starts on whatever line the camera was on,
    // which is often straight through the building the bird is sitting on, and snapping to the wall
    // jumped the eye into the bird's face on the first frame and then backed it out again.
    if (t.cur == null) t.cur = t.d;
    t.cur = (d < t.cur && t.yawWant == null) ? d : t.cur + (d - t.cur) * ease;
    place(p[0] + u[0] * t.cur, p[1] + u[1] * t.cur, p[2] + u[2] * t.cur);
    return r;
  };
  // A turn by hand ends any swing in progress, and holds off the automatic one (TRACK_HANDS_OFF).
  const handTrack = () => { st.trk.yawWant = null; st.trk.handAt = performance.now(); };
  // The bearing the fly-in swings round to: the first in TRACK_TRY_YAW that is clear at the follow
  // distance, or failing all of them the one with the most room.
  const clearAim = (p, yaw0, pitch0) => {
    let best = null;
    for (const pitch of [pitch0, -0.35, -0.75, 0.15]) {
      for (const dy of TRACK_TRY_YAW) {
        const yaw = ((yaw0 + dy) % 360 + 360) % 360, r = reachAlong(p, backOf(yaw, pitch), TRACK_NEAR * 1.5);
        if (r >= TRACK_NEAR * 1.5) return { yaw, pitch };
        if (!best || r > best.r) best = { yaw, pitch, r };
      }
    }
    return best;
  };
  // The short way round from one bearing to another, in degrees.
  const yawGap = (a, b) => ((b - a + 540) % 360) - 180;
  const untrack = () => { st.trk = null; st.fovWant = null; };
  // what a turn is divided by for the lens it's seen through
  const turnBy = () => Math.max(1, st.fov / (st.fovMin > 1 ? TUBE_TURN : FOV_MAX));

  // ── WHO HAS THE MOUSE ───────────────────────────────────────────────────────
  // Two states, and the camera opens in the first. HELD: the cursor is gone, pinned inside the view,
  // and moving the mouse aims. FREE: it is a cursor again and aims nothing, which is the only way to
  // reach a button on the screen without the shot swinging on the way to it.
  //
  // ⚠ THIS IS NOT THE SAME QUESTION AS "IS THE POINTER LOCKED", and conflating them is the mistake
  // bindFreeCamPointer already has a paragraph about. The lock is refused outright by some embedders;
  // where it is, HELD still aims — it simply cannot hide the cursor by the browser's own means. Tie
  // the aim to the lock and the mouse is dead in exactly those places.
  const setHold = (v) => {
    const want = !!v;
    if (!st.on || want === st.hold) return st.hold;
    st.hold = want;
    // A button still down when the mouse is handed back never gets its pointerup, and an unseen
    // release is a camera that climbs on its own with nothing the player can press to stop it.
    // …and so is a rim push, for the same reason: a camera left turning after the mouse was handed
    // back is one no cursor on the screen is touching.
    if (!want) { st.btn.clear(); stopPush(); }
    st.holdNotify?.(want);
    return st.hold;
  };

  return {
    get active() { return st.on; },
    // Opening it WHERE THE CHASE CAMERA WAS, not at the origin. Dropping the eye to (0,0) on the
    // vehicle's own tile means every session starts inside the bodywork and the first thing anybody
    // does is fly out of it. `seed` is whatever the panel can honestly say about the current shot.
    open(seed = {}) {
      st.on = true;
      st.keys.clear(); st.btn.clear();
      // ⚠ BEFORE THE `notify` AT THE FOOT OF THIS FUNCTION, which is what the binder reads to decide
      // whether to take the pointer. A camera that opened free would hand the player a cursor and a
      // line of help telling them to press M to get rid of it.
      st.hold = true;
      st.yaw = seed.yaw != null ? seed.yaw : 0;
      st.pitch = seed.pitch != null ? seed.pitch : 0;
      st.roll = 0;
      // ⚠ THE CONSTRAINTS BEFORE THE POSITION, because `place` reads them. Seeded the other way
      // round the first frame is spent at an unleashed height and the shot drops into itself.
      st.stand = !!seed.stand;
      // a person's own pace, { walk: tiles/s, run: Shift's multiplier }: on foot in the street it's the
      // Room Stage's (freelook-view.js FOOT_PACE). Unset, a vantage keeps STAND_WALK's ladder
      st.pace = st.stand && seed.pace && Number.isFinite(seed.pace.walk) ? { walk: seed.pace.walk, run: Number(seed.pace.run) || 1.9 } : null;
      st.eye = seed.eye != null ? seed.eye : STAND_EYE;
      st.leash = st.stand ? (seed.leash != null ? seed.leash : STAND_LEASH) : 0;
      // The anchor the leash is measured from IS where the camera was put down, which is what makes
      // `stand` mean "here" rather than "within half a tile of the middle of this tile".
      st.ax = seed.x || 0; st.ay = seed.y || 0;
      st.placed = false;   // being put down isn't a step, so nothing blocks it (walkBlock)
      st.air = null; st.vx = st.vy = 0;
      place(seed.x || 0, seed.y || 0, seed.z != null ? seed.z : 0.45);
      // The lens comes back to the seat's own, for the reason the roll does: the shot you were
      // handed is the one the panel can honestly describe, and it cannot describe a zoom it has
      // never had. Opening on last session's 3x would read as the camera arriving broken.
      st.fov = 1;
      // And the speed ladder, for the same reason and with the same argument: the shot the panel
      // hands over is one it can honestly describe, and opening at last session's 5x would read as
      // the camera arriving with the throttle stuck open. See SPEED_STEP.
      st.speed = 1;
      untrack();
      stopPush();
      stopStick();
      st.notify?.(true);
    },
    close() { st.on = false; st.keys.clear(); st.btn.clear(); stopPush(); stopStick(); untrack(); st.notify?.(false); },
    toggle(seed) { if (st.on) this.close(); else this.open(seed); return st.on; },

    // The surface asking to be told when the camera comes out and goes back on its mount, so it can
    // take the pointer and give it back. ONE listener, because exactly one element owns the mouse
    // at a time and a second would be a second thing fighting for the lock. Returns its own removal
    // and clears only if it is still the one installed — the cab rebinds on every panel open, and a
    // stale teardown must not unhook the live surface.
    onToggle(fn) { st.notify = fn || null; return () => { if (st.notify === fn) st.notify = null; }; },

    // See setHold. One listener, for the reason onToggle takes one: exactly one surface owns the
    // mouse at a time, and a second subscriber would be a second thing fighting over it.
    get mouseHeld() { return st.hold; },
    setMouseHeld(v) { return setHold(v); },
    onMouseHeld(fn) { st.holdNotify = fn || null; return () => { if (st.holdNotify === fn) st.holdNotify = null; }; },

    // Returns true when the camera consumed the key, which is the panel's cue not to also steer the
    // vehicle with it. ⚠ Every one of these is a driving control on at least one of the three
    // panels (w/s is the throttle in the cab, a/d the wheel), so an inactive camera must consume
    // NOTHING — the check on `st.on` is the whole safety of routing key events through here.
    onKey(key, down) {
      if (!st.on) return false;
      const k = String(key || '').toLowerCase();
      // ⚠ AN EDGE, NOT A HELD STATE — and guarded on the set rather than on the panel's own
      // `e.repeat`, because two of the three panels forward the key without it and a held M would
      // otherwise hand the mouse back and take it again at the keyboard's repeat rate.
      if (k === POINTER_KEY) {
        if (!down) st.keys.delete(k);
        else if (!st.keys.has(k)) { st.keys.add(k); setHold(!st.hold); }
        return true;
      }
      // The speed ladder. See SPEED_STEP: an edge on the way down and nothing on the way up, and
      // deliberately no repeat guard, so holding one ramps at the keyboard's own rate.
      if (k === SPEED_DOWN || k === SPEED_UP) {
        // ⚠ DIVIDED, NOT MULTIPLIED BY THE RECIPROCAL. At THIS step the two happen to agree — 3ⁿ/2ⁿ
        // is exact in binary for every rung the ladder has, so both spellings come back to 1 — and
        // that is a property of 1.5 rather than of the code. Measured at the lens ladder's own step
        // next door: four notches up and four down through `1 / FOV_STEP` lands on 1.0000000000000004
        // and through a divide lands on 1, so the sentence `zoom` writes about itself is already off
        // by a hair. Spelling it as a divide is what keeps this one true if anybody retunes the step.
        if (down) st.speed = clamp(k === SPEED_UP ? st.speed * SPEED_STEP : st.speed / SPEED_STEP, SPEED_MIN, SPEED_MAX);
        return true;
      }
      if (st.trk && down && TRACK_LETGO.has(k)) untrack();
      if (!OWNED.has(k)) return false;
      if (down) st.keys.add(k); else st.keys.delete(k);
      return true;
    },
    // A blur or a panel teardown must not leave a key stuck down, or the camera drifts off on its
    // own with nobody touching it and no way to stop it but pressing and releasing the same key.
    // Point the lens at a bearing (degrees, `yaw`'s own sense) and an elevation (radians, up positive).
    // freelook's raptor finder uses it; same wrap and pitch clamp as the mouse.
    aimAt(yaw, pitch) {
      if (!st.on) return false;
      st.yaw = ((yaw % 360) + 360) % 360;
      st.pitch = clamp(pitch || 0, -PITCH_LIM, PITCH_LIM);
      return true;
    },

    // Follow a subject at (x, y, z), in the same offset tiles as `view()`. Call it every frame with
    // where the subject is now. The first call turns the lens onto it and flies in from the distance
    // it is at, zooming the lens to TRACK_FOV on the way. `fresh` says this is a DIFFERENT subject
    // from the last call's: the old one's place is kept as an offset that eases out, so the camera
    // swings across to the new one instead of cutting. Refused while standing, whose eye is not the
    // camera's to move.
    track(x, y, z, fresh = false) {
      if (!st.on || st.stand || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
      const t = st.trk;
      if (!t) {
        faceTo(x, y, z);
        st.trk = { x, y, z, ox: 0, oy: 0, oz: 0, d: Math.max(TRACK_MIN, Math.hypot(x - st.x, y - st.y, z - st.z)), want: TRACK_NEAR, cur: null };
        // Swing round on the way in to a bearing with room for the eye, starting from the approach
        // the camera is on, levelled off so it does not arrive straight up or straight down.
        const aimTo = clearAim([x, y, z], st.yaw, clamp(st.pitch, -0.5, 0.3));
        st.trk.yawWant = aimTo.yaw; st.trk.pitchWant = aimTo.pitch;
        st.fovWant = clamp(Math.max(st.fov, TRACK_FOV), st.fovMin, st.fovMax);
        return true;
      }
      if (fresh) {
        t.ox += t.x - x; t.oy += t.y - y; t.oz += t.z - z;
        // A new bird has its own walls round it: swing to a clear bearing on it, as on the way in.
        const aimTo = clearAim([x, y, z], st.yaw, st.pitch);
        t.yawWant = aimTo.yaw; t.pitchWant = aimTo.pitch;
      }
      t.x = x; t.y = y; t.z = z;
      return true;
    },
    untrack() { untrack(); },
    get tracking() { return !!st.trk; },
    // `fn(x, y, z, ux, uy, uz, max)`: how far from (x, y, z) along the unit vector (ux, uy, uz) is
    // clear, up to `max`, in the same offset tiles as `view()`. Anything not finite means all of it.
    // One per camera, set by the panel that has the map; without one nothing is ever in the way.
    setTrackReach(fn) { st.reach = typeof fn === 'function' ? fn : null; },
    // what's held now, for whatever takes the keyboard next
    heldKeys() { return [...st.keys]; },
    releaseAll() { st.keys.clear(); st.btn.clear(); stopPush(); stopStick(); },

    // ── THE THUMBSTICK ────────────────────────────────────────────────────────
    // A phone has no WASD, so the touch layer hands the camera an analogue stick instead: `x` right
    // and `y` forward on [-1, 1], and `run` on [0, 1] for a thumb pushed out past the ring. It is
    // spent in `step` through the same `go` the keys use, so standing, the leash and the speed
    // ladder all apply to it unchanged. Moving lets go of a followed bird, as W does.
    setStick(x, y, run = 0) {
      if (!st.on) return false;
      st.sx = clamp(x || 0, -1, 1); st.sy = clamp(y || 0, -1, 1); st.run = clamp(run || 0, 0, 1);
      if (st.trk && (st.sx || st.sy)) untrack();
      return true;
    },
    // The pinch: a continuous lens, where the wheel is a notch at a time. Same clamp as `zoom`.
    // A telescope's lens: its long end `max` (a power of FOV_STEP keeps the wheel its own inverse), where it starts and
    // its short end `min`. Bare, the camera's own lens back.
    // ⚠ A `min` PAST 1 IS AN EYEPIECE (`tube`): it can't be wound back to the naked eye, its zoom slides to where the
    // wheel sends it rather than stepping there, and a drag turns it by the whole of its magnification.
    setLens(max = FOV_MAX, start = 1, min = FOV_MIN) {
      st.fovMax = Math.max(FOV_MAX, max); st.fovMin = clamp(min, FOV_MIN, st.fovMax); st.fovWant = null;
      st.fov = clamp(start, st.fovMin, st.fovMax);
    },
    get tube() { return st.fovMin > 1; },
    // Ease the lens to `f` (the fly-in's own easing); the wheel or a pinch takes it back at once.
    lensTo(f) {
      if (!st.on || !(f > 0)) return false;
      st.fovWant = clamp(f, st.fovMin, st.fovMax);
      return true;
    },
    zoomBy(f) {
      if (!st.on || !(f > 0)) return false;
      if (st.fovMin > 1) { st.fovWant = clamp((st.fovWant ?? st.fov) * f, st.fovMin, st.fovMax); return true; }
      st.fovWant = null;
      st.fov = clamp(st.fov * f, st.fovMin, st.fovMax);
      return true;
    },
    // One listener, told when the feet go down or come up, so the touch layer can hide its height
    // buttons on a standing camera instead of showing two that do nothing.
    onStand(fn) { st.standNotify = fn || null; return () => { if (st.standNotify === fn) st.standNotify = null; }; },
    // Narrower, for the one case that is not a teardown: the pointer lock going away with a button
    // still down. That leaves the camera rising or falling with nothing the player can press to stop
    // it — the stuck-key failure above, arriving through the mouse — and it must not also drop the
    // keys, because a blur is not what happened and W is very likely still genuinely held.
    releaseButtons() { st.btn.clear(); },

    // ── THE MOUSE ─────────────────────────────────────────────────────────────
    // Aiming a camera with four arrow keys is aiming it in four directions, and aiming it with a
    // DRAG is aiming it one screen-width at a time. Freelook is the gesture this wants: the mouse
    // moves, the camera looks, and the buttons are left free for something else. That costs a
    // pointer lock — see bindFreeCamPointer — and it is what buys the other three controls below,
    // because a left drag cannot both aim the camera and lift it.
    //
    // ⚠ These take a DELTA, not a position. Under a lock there is no cursor to subtract a previous
    // position from: the pointer is nowhere, and `movementX/Y` is the whole of what the browser has
    // to say about the gesture.
    look(dx, dy) {
      if (!st.on) return false;
      // past the camera's own long end (a telescope's lens), a drag turns less, or 45x would swing a degree a pixel
      // (and at an eyepiece by all of it, so the picture follows the hand at 4x and at 45x alike)
      const k = turnBy();
      aim(dx / k, dy / k);
      return true;
    },

    // ── THE RIM OF THE GLASS ──────────────────────────────────────────────────
    // How hard the cursor is being pushed into the edge of the view, per axis, as a signed fraction
    // of EDGE_MARGIN — 0 anywhere but the last strip of it, ±1 at the very edge and past it. The
    // binder works it out because it is the half that has an element to measure; this end spends it
    // in `step`, so the rim turn goes through the same frame clock everything else does and a
    // hitched frame cannot swing the shot.
    //
    // ⚠ IT IS A STATE, NOT AN EVENT. A cursor sitting still in the rim is still pushing, which is
    // the entire point — it is what makes the turn unbounded where a delta cannot be.
    setLookPush(px, py) {
      if (!st.on) return false;
      st.px = clamp(px || 0, -1, 1);
      st.py = clamp(py || 0, -1, 1);
      st.pushAt = performance.now();
      return true;
    },
    get lookPush() { return { x: st.px, y: st.py }; },

    // THE TURNTABLE, on the middle button, exactly where the chase camera keeps it.
    //
    // ⚠ WHAT IT GOES ROUND IS THE ORIGIN, and that falls out of the coordinates rather than being
    // chosen: x/y are a world-tile offset FROM THE VEHICLE, so (0,0) IS the subject. Every other
    // free camera has to invent a focus distance and then argue about it; this one does not have
    // the question. Turn the wheel to change the radius and the orbit happily follows it out.
    //
    // It is a LOCKED orbit — the subject stays centred, because a swing that let its subject drift
    // out of frame is a strafe with extra arithmetic. Yaw and pitch are therefore derived from the
    // new position rather than carried, which is also what makes the gesture reversible: drag back
    // the same distance and the shot is the one you had.
    orbit(dx, dy) {
      // ⚠ AN ORBIT MOVES THE EYE — that is the whole of what an orbit is — so a standing camera
      // has no answer to it that is not "walk off the deck". Refused at the top rather than run
      // and then clawed back by the leash, which would grind the shot against the tether.
      if (!st.on || st.stand) return false;
      // Following something, the turntable goes round IT, and the aim already does that (see
      // `track`). Dragging up lifts the eye, as it does round the origin below.
      if (st.trk) { aim(dx, -dy); return true; }
      let ex = st.x, ey = st.y, ez = st.z - ORBIT_PIVOT_Z;
      let D = Math.hypot(ex, ey, ez);
      if (D < ORBIT_MIN) {
        // No radius to swing on (see ORBIT_MIN). Back off down the axis it is ALREADY looking along,
        // so the subject arrives in the middle of the frame where the camera was already pointed —
        // rather than at some compass direction of this function's choosing.
        const s = Math.sin(st.yaw * DEG), c = Math.cos(st.yaw * DEG), cp = Math.cos(st.pitch);
        ex = -ORBIT_MIN * s * cp; ey = ORBIT_MIN * c * cp; ez = -ORBIT_MIN * Math.sin(st.pitch);
        D = ORBIT_MIN;
      }
      // The camera's position, said as the aim it implies: `yaw` is already the angle that looks at
      // the origin, so there is no second angle to keep in step with it.
      const yaw = Math.atan2(-ex, ey) / DEG + dx * ORBIT_AZ;
      const el0 = Math.asin(clamp(ez / D, -1, 1));
      // ⚠ THE LIMIT HOLDS THE ORBIT, IT DOES NOT YANK THE CAMERA BACK INSIDE IT. W and R can fly the
      // eye anywhere, including straight up over the subject — which is further over than the orbit
      // is ever allowed to swing — and clamping flat would make the FIRST middle-drag jump the shot
      // down to 66° before it moved it at all. So the bound only bites in the direction of travel:
      // already outside, it can come back and it cannot get worse; inside, it is the wall it says.
      let el = el0 - dy * ORBIT_EL;
      el = clamp(el, Math.min(-ORBIT_LIM, el0), Math.max(ORBIT_LIM, el0));
      // ⚠ …BUT PITCH_LIM IS STILL THE WALL, because that one is not a matter of taste: the aim this
      // hands back is `-el`, and every other control in this file promises the renderer a pitch
      // inside it. `horizonY` clamps to the same number on the way in, so letting the orbit past it
      // would not tilt the view any further — it would just stop the horizon agreeing with where
      // the camera says it is. Flown straight up and then orbited, the eye gives up 77° worth of
      // height, which is a few hundredths of a tile rather than the drop to 66° above.
      el = clamp(el, -PITCH_LIM, PITCH_LIM);
      // ⚠ AND THE GROUND IS THE REAL LOWER BOUND, solved at THIS radius rather than set as a
      // constant — the same reasoning paintWindshield's `groundPitch` is written on. A fixed floor
      // angle is wrong at every radius but one: dollied in close it stops the camera well above the
      // road, and the shot a ground vehicle most wants is the one level with it.
      el = Math.max(Math.asin(clamp((Z_ORBIT_MIN - ORBIT_PIVOT_Z) / D, -1, 1)), el);
      const rh = D * Math.cos(el), yr = yaw * DEG;
      st.x = -rh * Math.sin(yr); st.y = rh * Math.cos(yr);
      st.z = clamp(ORBIT_PIVOT_Z + D * Math.sin(el), Z_ORBIT_MIN, Z_MAX);
      st.yaw = ((yaw % 360) + 360) % 360;
      st.pitch = -el;
      return true;
    },

    // LEFT LIFTS, RIGHT DROPS — held, not clicked, because a discrete hop is no use for placing a
    // shot. They are spent in `step` beside R and F rather than here, so the speed modifiers, the
    // frame clock and the height clamp are the ones the keyboard already goes through: two ways to
    // raise the camera, one thing that raises it.
    // ⚠ AND A STANDING CAMERA NEVER TAKES THE ORBIT BUTTON, WHICH IS NOT THE SAME AS `orbit()`
    // REFUSING IT. The binder reads `cam.orbiting` to decide whether a drag aims or swings, so a
    // held middle button that got as far as the set would send every delta to an `orbit` that says
    // no — and the mouse would simply stop looking for as long as the button was down.
    setButton(name, down) {
      if (!st.on || !BTNS.has(name)) return false;
      if (st.stand && name === 'orbit') return false;
      if (down) st.btn.add(name); else st.btn.delete(name);
      return true;
    },
    get orbiting() { return st.btn.has('orbit'); },

    // ── THE WHEEL ZOOMS ───────────────────────────────────────────────────────
    // The lens, on the control every other application in the world puts a zoom on. It changes the
    // focal length and NOTHING about where the camera is, which is exactly the objection the dolly
    // below was written against — and the objection is right, it is just not an argument for having
    // only one of them. A dolly walks the eye toward the subject and the background grows with it;
    // a zoom crops, and the background stays where it was. Those are two different photographs of
    // the same thing, and a camera you are composing shots with wants to be able to take both.
    //
    // ⚠ IT IS A MULTIPLIER ON THE FOCAL LENGTH, NOT A CROP OF THE CANVAS. It leaves here as
    // `view().fov` and is spent as the renderer's `fovMul`, which scales the LATERAL and VERTICAL
    // focal lengths together — so the world gets bigger and keeps its proportions. That is the one
    // thing this must not get wrong, and it is a mistake the renderer has already made once: see
    // makeCam's ⚠, where a per-seat field of view multiplied one axis and read as an anamorphic
    // stretch rather than as a lens.
    zoom(dir) {
      if (!st.on) return false;
      if (st.fovMin > 1) return this.zoomBy(dir < 0 ? TUBE_STEP : 1 / TUBE_STEP);
      st.fovWant = null;   // the hand has the lens; a fly-in still easing it would fight the wheel
      st.fov = clamp(st.fov * (dir < 0 ? FOV_STEP : 1 / FOV_STEP), st.fovMin, st.fovMax);
      return true;
    },

    // The dolly, on SHIFT+wheel — the same thing W and S do, on the control a hand is already
    // resting on. It is a nudge per notch, and it MOVES THE CAMERA: where the eye is is a real fact
    // about the shot, and nothing above changes it.
    dolly(dir) {
      if (!st.on) return false;
      // Following, a notch is the distance to the subject, eased to like the fly-in.
      if (st.trk) { st.trk.want = clamp(dir < 0 ? st.trk.want / TRACK_STEP : st.trk.want * TRACK_STEP, TRACK_MIN, TRACK_MAX); return true; }
      const s = Math.sin(st.yaw * DEG), c = Math.cos(st.yaw * DEG);
      // Standing, a step is along the GROUND — the same sentence W is written in below, and for the
      // same reason: a dolly is a walk here, and walking while looking up is not climbing.
      const cp = st.stand ? 1 : Math.cos(st.pitch), d = (dir < 0 ? 1 : -1) * 0.55;
      place(st.x + d * s * cp, st.y + d * -c * cp, st.z + d * (st.stand ? 0 : Math.sin(st.pitch)));
      return true;
    },

    step(dt) {
      if (!st.on) return;
      const d = Math.min(0.1, Math.max(0, dt));
      // TURNING IN PLACE, and it is the control this was missing. A/D strafe — which is the WASD
      // convention and worth keeping — so the camera could be MOVED left and right and, on the
      // keyboard alone, not TURNED. The arrows always could, but a hand on WASD does not want to
      // leave it to aim, and "arrows look" read as pitch rather than as yaw. Q/E cost nothing to
      // reassign: they were a second way to go up and down, and R/F already does that.
      const lk = LOOK / turnBy();   // slower through a telescope's long lens, as look()
      if (held('arrowleft') || held('q')) st.yaw -= lk * d;
      if (held('arrowright') || held('e')) st.yaw += lk * d;
      if (held('arrowup')) st.pitch = Math.min(PITCH_LIM, st.pitch + lk * DEG * d);
      if (held('arrowdown')) st.pitch = Math.max(-PITCH_LIM, st.pitch - lk * DEG * d);
      // ROLL, on Z and X. The third rotation, and the only one a chase camera never had — it holds
      // a level horizon by definition, which is exactly the constraint you want removed when the
      // thing you are composing is a photograph. Unbounded both ways: a dutch angle has no natural
      // stopping point and there is nothing to protect, since the world is drawn through one canvas
      // rotate either way (see bankRad).
      // ⚠ AND NOT WHILE STANDING. A dutch angle is a thing a camera does; a head does not do it,
      // and a tilted horizon out of a telescope reads as the ship capsizing rather than as a shot.
      if (!st.stand) {
        if (held('z')) st.roll = Math.max(-ROLL_LIM, st.roll - ROLL_RATE * DEG * d);
        if (held('x')) st.roll = Math.min(ROLL_LIM, st.roll + ROLL_RATE * DEG * d);
      }
      // THE RIM, spent as the pixels the hand would have gone on travelling if the desk had not run
      // out. See EDGE_PX — it goes through `aim`, so it wraps the yaw and stops at PITCH_LIM on the
      // way in exactly as the mouse does, and the arrows above cannot disagree with it.
      // ⚠ ONLY WHILE THE MOUSE IS MOVING: a cursor left parked in the rim kept turning the shot after
      // the hand stopped, which read as the camera lagging behind the gesture and having to be
      // chased down. The push lapses PUSH_IDLE_MS after the last pointer move.
      if ((st.px || st.py) && performance.now() - (st.pushAt || 0) > PUSH_IDLE_MS) { st.px = 0; st.py = 0; }
      if (st.px || st.py) aim(st.px * EDGE_PX * d, st.py * EDGE_PX * d);
      st.yaw = ((st.yaw % 360) + 360) % 360;

      // The lens and the distance ease in log space, so a fly-in from twenty tiles and a nudge from
      // half a tile take the same time.
      const ease = 1 - Math.exp(-TRACK_EASE * d);
      if (st.fovWant != null) {
        const le = st.fovMin > 1 ? 1 - Math.exp(-TUBE_EASE * d) : ease;
        st.fov = clamp(st.fov * Math.pow(st.fovWant / st.fov, le), st.fovMin, st.fovMax);
        if (Math.abs(st.fov / st.fovWant - 1) < 1e-3) { st.fov = st.fovWant; st.fovWant = null; }
      }
      // Following, the eye is the subject's to place and nothing below moves it: W/A/S/D/R/F have
      // already let go in `onKey` if they were pressed, and the buttons are inert.
      if (st.trk) {
        const t = st.trk;
        t.ox -= t.ox * ease; t.oy -= t.oy * ease; t.oz -= t.oz * ease;
        t.d *= Math.pow(t.want / t.d, ease);
        // The swing to a clear bearing, given up the moment a turn key is used.
        if (['q', 'e', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].some(held)) handTrack();
        if (t.yawWant != null) {
          st.yaw = ((st.yaw + yawGap(st.yaw, t.yawWant) * ease) % 360 + 360) % 360;
          st.pitch = clamp(st.pitch + (t.pitchWant - st.pitch) * ease, -PITCH_LIM, PITCH_LIM);
          if (Math.abs(yawGap(st.yaw, t.yawWant)) < 0.01 && Math.abs(t.pitchWant - st.pitch) < 1e-4) t.yawWant = null;
        }
        const r = trackPlace(ease);
        // ⚠ A BIRD THAT LANDS CHANGES WHICH SIDE IS CLEAR. One that comes down on a roof puts the roof
        // across a line from below that was open sky a second ago, and pulling in along it only hugs
        // the bird from inside the building. So a line blocked well short of the follow distance
        // swings to a clear bearing, unless a hand has turned the camera in the last TRACK_HANDS_OFF
        // (somebody steering into a wall meant to) or a swing is already going. At most once a
        // second, because when nothing round the bird is clear the search finds nothing new.
        const now = performance.now();
        if (r < t.d * 0.6 && t.yawWant == null && now - (t.handAt || -1e9) > TRACK_HANDS_OFF && now - (t.repickAt || -1e9) > 1000) {
          t.repickAt = now;
          const aimTo = clearAim(trkAt(), st.yaw, st.pitch);
          if (aimTo.yaw !== st.yaw || aimTo.pitch !== st.pitch) { t.yawWant = aimTo.yaw; t.pitchWant = aimTo.pitch; }
        }
        return;
      }

      // ⚠ THE LADDER MULTIPLIES THROUGH THE MODIFIERS rather than sitting beside them, so [ and ]
      // move the walk, the sprint and the crawl together. See SPEED_STEP.
      // On foot it is a walk, not a flight: a ship's deck is a fraction of a tile and the flying
      // BASE crosses it in a tenth of a second. STAND_WALK scales the whole ladder down together.
      // With a pace of its own (somebody on foot in the street) the walk is the room's walk: the same
      // feet a second and the same Shift, so going out the front door doesn't change how you move.
      const sp = st.stand && st.pace
        ? st.pace.walk * (held('shift') ? st.pace.run : held('control') ? 0.5 : 1) * st.speed * d
        : (held('shift') ? FAST : held('control') ? SLOW : BASE) * st.speed * d * (st.stand ? STAND_WALK : 1);
      // The view axes, in the frame `makeCam` reads: forward is (sin, −cos) and right is (cos, sin)
      // — the same two expressions the projection is built from, so "forward" here and "into the
      // screen" there cannot drift apart. Forward carries the pitch, because a camera you can only
      // fly horizontally is one you have to fight to get up over a trailer.
      const s = Math.sin(st.yaw * DEG), c = Math.cos(st.yaw * DEG);
      // ⚠ STANDING, FORWARD DROPS THE PITCH TERM, AND THAT IS THE WHOLE OF "FPS CONTROLS". Flying,
      // `cp`/`sp2` carry the lens into the movement, so looking up and pressing W takes off. On
      // your feet you look up at the sky and walk forward — one cosine, and it is the difference
      // between a camera you are flying and a person you are being. See STAND_LEASH.
      const cp = st.stand ? 1 : Math.cos(st.pitch), sp2 = st.stand ? 0 : Math.sin(st.pitch);
      const go = (fwd, right, up) => {
        place(st.x + fwd * s * cp + right * c,
              st.y + fwd * -c * cp + right * s,
              st.z + fwd * sp2 + up);
      };
      // IN THE AIR (setAir): you go on at the speed you left the ground at, whatever the keys do. They bend it a little,
      // up to your own pace the way they point and never past it, so a run's jump keeps its run. It goes through
      // `place` like any step, and what a wall took off it is gone: you slide down the wall, you don't lean on it.
      if (st.stand && st.air) {
        const A = st.air, stick = st.sx || st.sy;
        const f = (held('w') ? 1 : 0) - (held('s') ? 1 : 0) + (stick ? st.sy : 0), r = (held('d') ? 1 : 0) - (held('a') ? 1 : 0) + (stick ? st.sx : 0);
        const wx = f * s + r * c, wy = -f * c + r * s, n = Math.hypot(wx, wy);
        if (n > 1e-3 && d > 0) {
          const ux = wx / n, uy = wy / n, add = sp / d - (A.vx * ux + A.vy * uy);
          if (add > 0) { const k = Math.min(add, A.steer * d); A.vx += ux * k; A.vy += uy * k; }
        }
        const x0 = st.x, y0 = st.y;
        if (A.vx || A.vy) place(st.x + A.vx * d, st.y + A.vy * d, st.z);
        if (d > 0) { A.vx = st.vx = (st.x - x0) / d; A.vy = st.vy = (st.y - y0) / d; }
        return;
      }
      const fx0 = st.x, fy0 = st.y;
      if (held('w')) go(sp, 0, 0);
      if (held('s')) go(-sp, 0, 0);
      if (held('d')) go(0, sp, 0);
      if (held('a')) go(0, -sp, 0);
      // Up and down, from the keyboard or from the two mouse buttons the freelook left free. Both
      // held at once cancels, which is the arithmetic doing the right thing rather than a rule.
      // ⚠ STILL CALLED WHILE STANDING, AND INERT BY ARITHMETIC. `place` overwrites z with the eye
      // height, so these two cost a clamp and change nothing — which is a much safer way to say
      // "you cannot fly" than a guard here that the next control to be added would have to repeat.
      if (held('r') || st.btn.has('up')) go(0, 0, sp);
      if (held('f') || st.btn.has('down')) go(0, 0, -sp);
      // The touch stick: the walk rate at the ring, rising to the sprint as the thumb goes past it.
      if (st.sx || st.sy) {
        const k = st.stand && st.pace ? 1 + (st.pace.run - 1) * st.run : (BASE + (FAST - BASE) * st.run) / BASE;
        go(sp * k * st.sy, sp * k * st.sx, 0);
      }
      // how fast that was, which is what a jump leaves the ground with (setAir)
      if (d > 0) { st.vx = (st.x - fx0) / d; st.vy = (st.y - fy0) / d; }
    },

    // The shape `paintWindshield` reads as `v.freeCam`. x/y are a world-tile offset from the
    // vehicle, z an absolute eye height, yaw degrees, pitch radians, fov a focal-length multiplier.
    view() { return st.on ? { x: st.x, y: st.y, z: st.z, yaw: st.yaw, pitch: st.pitch, roll: st.roll, fov: st.fov } : null; },

    // ⚠ THE ORIGIN MOVED, AND THE CAMERA DID NOT. `x`/`y` are an offset from whatever the renderer
    // is using as the centre of its world window, so a caller that re-centres that window has moved
    // the origin out from under this camera: leave the offset alone and the shot jumps by the whole
    // re-centre. This is the correction, and it is deliberately the ONLY thing it touches — not the
    // yaw, not the height, not the lens, not the speed ladder — because the whole claim being made
    // is that the picture does not change.
    //
    // ⚠ IT IS NOT THE VERB FOR "PUT THE CAMERA OVER THERE". That is a re-open with a new centre and
    // no rebase, which is what `freelook <x> <y>` already does and is correct: somebody naming a
    // tile wants the world to move and the shot to hold.
    // ⚠ AND THE ANCHOR GOES WITH IT. The leash is a circle about a place in the world, so an origin
    // that moved under the camera moved it under the tether too — leave the anchor behind and the
    // whole re-centre is spent walking the shot to the edge of a leash that is now somewhere else.
    rebase(dx, dy) {
      if (!st.on) return false;
      st.x += dx || 0; st.y += dy || 0; st.ax += dx || 0; st.ay += dy || 0;
      if (st.trk) { st.trk.x += dx || 0; st.trk.y += dy || 0; }
      return true;
    },

    // ── THE GROUND UNDER A STANDING CAMERA CAN MOVE ───────────────────────────
    // The eye height is handed in rather than flown to, so whatever put this camera down owns it
    // and may go on owning it: a deck on a swell is a floor whose height is a function of the
    // clock, and this is how that reaches the shot. A no-op flying, where z is the camera's own.
    setEye(z) { if (!st.on || !st.stand || !Number.isFinite(z)) return false; st.eye = z; st.z = z; return true; },
    // `fn(x0, y0, x1, y1)`: a standing camera stepping from one spot to another, in `view()`'s offset tiles;
    // it answers [x, y], where the step ends (the wall it slid along), or nothing to let it through. A rebase
    // isn't a step. One per camera, set by the panel that has the map.
    // The ground moving under somebody standing (a street's belt): the eye goes (dx, dy) tiles through `place`,
    // so the leash and the walk block hold it as they hold a step.
    carry(dx, dy) { if (!st.on || !st.stand || !Number.isFinite(dx) || !Number.isFinite(dy)) return false; place(st.x + dx, st.y + dy, st.z); return true; },
    setWalkBlock(fn) { st.walkBlock = typeof fn === 'function' ? fn : null; },
    // OFF THE GROUND AND BACK ON IT (foot-jump.js): `a` { k, most, steer } leaves it at `k` times the speed of the last
    // step, but no faster than `most` tiles a second (or than you were already going), and null lands. How high the eye
    // is stays the caller's (setEye); this is only the way along the ground.
    setAir(a) {
      if (!a) { st.air = null; return true; }
      if (!st.on || !st.stand) return false;
      const v = Math.hypot(st.vx || 0, st.vy || 0), k = v > 1e-6 ? Math.max(1, Math.min(v * (a.k || 1), a.most ?? Infinity) / v) : 1;
      st.air = { vx: (st.vx || 0) * k, vy: (st.vy || 0) * k, steer: a.steer || 0 };
      return true;
    },
    // the speed of the last step, tiles a second
    velocity() { return { x: st.vx || 0, y: st.vy || 0 }; },
    pace() { return st.on ? Math.hypot(st.vx || 0, st.vy || 0) : 0; },
    // The pace of somebody on foot, changed while they walk (a crouch, freelook-view.js): `open`'s own `pace`.
    setPace(p) { if (!st.on || !st.stand || !p || !Number.isFinite(p.walk)) return false; st.pace = { walk: p.walk, run: Number(p.run) || 1.9 }; return true; },
    // The ground or seabed under the camera, from the view: it may not sink through it. Keeps the
    // camera's own state honest, so pushing down into the floor does not bank height you then have
    // to climb back out of before anything on screen moves.
    // Following, the ground has pushed the eye up off the line to the subject, so the lens is tipped
    // back onto it; the next frame's eye is then placed along that line and sits on the ground.
    clampFloor(min) {
      if (!st.on || st.stand || !Number.isFinite(min) || !(st.z < min)) return;
      st.z = min;
      if (st.trk) faceTo(...trkAt());
    },
    // The roof, for a camera flown inside something (under-view.js keeps it in the tunnels).
    clampCeil(max) {
      if (!st.on || st.stand || !Number.isFinite(max) || !(st.z > max)) return;
      st.z = max;
    },

    // ── PUTTING YOUR FEET DOWN WITHOUT LOSING THE SHOT ──────────────────────
    //
    // `open(seed)` can already start a camera standing, and it is the wrong verb for a TOGGLE: it
    // resets the yaw, the pitch, the lens and the speed ladder on purpose, because the shot a panel
    // hands over at open time is the only one it can honestly describe. Re-opening to change one
    // constraint would throw away the frame the player had just lined up, which is exactly the
    // thing they pressed the button to keep.
    //
    // ⚠ THE CONSTRAINTS BEFORE THE POSITION, `open`'s own rule and for its own reason: `place`
    // reads `eye` and `leash`, so setting them after it spends the first frame at an unleashed
    // height and the shot drops into itself.
    //
    // ⚠ AND THE ANCHOR IS WHERE YOU ARE STANDING, NOT WHERE YOU WERE PUT DOWN. The leash is a
    // circle about a spot, and the spot a toggle means is the one under your feet now — carried
    // over from the open, a camera that flew half the basin and then stood up would be snapped
    // back to the tile it launched from.
    //
    // ⚠ PITCH SURVIVES, WHICH IS NOT AN OVERSIGHT. Standing drops the pitch term from FORWARD (you
    // look up at the sky and walk on the level) and keeps it in the LOOK, so a shot composed
    // looking down at a street is still that shot with its feet on the ground.
    setStand(on, opts = {}) {
      if (!st.on) return false;
      const want = !!on;
      if (want === st.stand) return st.stand;
      st.stand = want;
      if (want) {
        untrack();   // a person cannot follow a bird through the air
        st.eye = Number.isFinite(opts.eye) ? opts.eye : STAND_EYE;
        st.leash = Number.isFinite(opts.leash) ? opts.leash : STAND_LEASH;
        st.ax = st.x; st.ay = st.y;
      } else {
        st.leash = 0;
      }
      // Standing, this overwrites z with the eye and applies the leash; flying, it is the identity
      // on a camera that has not moved. Either way it is the one chokepoint that owns where the
      // eye may be, which is what keeps the next control anybody adds honest.
      place(st.x, st.y, st.z);
      st.standNotify?.(st.stand);
      return st.stand;
    },
    get standing() { return st.stand; },
    get leash() { return st.leash; },
    // Not part of `view` — the renderer has no use for it and would be the wrong reader anyway. It
    // is here because the harness has to be able to ask, and a second copy of the ladder there would
    // be a second opinion about where the stops are.
    get speed() { return st.speed; },
  };
}

// The one line of chrome all three panels show while it is on. Kept here so the wording is the same
// in a cab, a cockpit and a wheelhouse — three copies of a hint is three things to update.
export const FREECAM_HINT = 'FREE CAM · mouse looks, view edge keeps turning · MMB orbit · LMB/RMB or R/F up-down · WASD move · [ ] speed · Q/E turn · Z/X roll · wheel zoom · SHIFT+wheel dolly · SHIFT fast · U free mouse · O exit';
// The standing camera's line, and it is a DIFFERENT SENTENCE rather than the one above with three
// clauses struck out. Half of what that one advertises does not exist here — there is no orbit, no
// roll and no up-down — and a hint that names a control which does nothing is worse than no hint,
// because the player spends the first minute deciding whether the camera is broken.
export const FREECAM_STAND_HINT = 'mouse looks, view edge keeps turning · WASD steps · wheel zooms · Q/E turn · SHIFT quick · U free mouse · O steps back';

// ── AND THEN THE SCREEN CLEARS ITSELF ────────────────────────────────────────
//
// Everything the vehicle reads out goes the moment the camera comes off its mount — the fuel, the
// damage, the warnings, the name of the boat (each panel's own stylesheet says which). That leaves
// the two things that cannot simply go: the corner buttons, because one of them is a way back, and
// the line of help, because it is the OTHER way back written down. Both are in the shot.
//
// So they go on a timer, the way a video player's controls do. Any input at all brings them
// straight back; a few seconds of stillness takes them away again — and a few seconds of stillness
// is exactly what composing a frame and then reaching for the screenshot key looks like. Nothing
// is ever unreachable: a player who has forgotten the key moves the mouse and the row is there.
//
// ⚠ IT IS A CLASS ON THE BODY AND NOT ON THE SEAT, because what it changes is which of the PAGE's
// controls are on screen — the same argument `fsim-freecam` and `helm-freecam` are already body
// classes for, and the only way one rule can reach a wheelhouse console that is not inside the
// view it belongs to. The three stylesheets spell the word out rather than interpolating it, so
// that grepping for it finds the rules and not just this line.
const FREECAM_IDLE = 'freecam-idle';
const IDLE_MS = 2400;
// Every way a player can say they are still here. Capture-phase and passive: this only ever reads
// the clock, so nothing below it can be starved of an event and nothing here can swallow one.
const IDLE_WAKERS = ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup'];

export function bindFreeCamIdle(cam, ms = IDLE_MS) {
  // ⚠ ONE TIMER, RE-ARMED OFF A STAMP, rather than torn down and rebuilt on every event. Under a
  // pointer lock `pointermove` arrives at the mouse's own polling rate — a thousand a second on
  // some — and this listener sits on the window for as long as the seat is open.
  let t = 0, last = 0;
  const tick = () => {
    t = 0;
    if (!cam.active) return;
    const left = ms - (performance.now() - last);
    if (left > 16) { t = setTimeout(tick, left); return; }   // woken since it was armed
    document.body.classList.add(FREECAM_IDLE);
  };
  // Called by the panel on the keypress that detaches the camera and on the one that puts it back:
  // entering arms the timer, leaving clears the class whether a timer was running or not.
  const wake = () => {
    last = performance.now();
    document.body.classList.remove(FREECAM_IDLE);
    if (cam.active && !t) t = setTimeout(tick, ms);
  };
  // ⚠ GUARDED ON `cam.active`, because the class is on the body and the seat is not. A camera
  // bound behind a seat that is not the one being flown must not wake the chrome of the one that
  // is — and it must not arm a timer on every keystroke in the game either.
  const onInput = () => { if (cam.active) wake(); };
  const opts = { passive: true, capture: true };
  for (const ev of IDLE_WAKERS) window.addEventListener(ev, onInput, opts);
  return {
    wake,
    unbind() {
      for (const ev of IDLE_WAKERS) window.removeEventListener(ev, onInput, opts);
      if (t) clearTimeout(t);
      t = 0;
      document.body.classList.remove(FREECAM_IDLE);
    },
  };
}

// ── BINDING IT TO A SURFACE ──────────────────────────────────────────────────
// The three panels each already own pointer gestures on their glass — the cockpit's yoke drag and
// its middle-button orbit, the cab's look-around — and a detached camera has to take the mouse
// away from all of them without any of them being edited to know it exists. So this binds on the
// CAPTURE phase and stops propagation on the events it consumes: the camera gets first refusal,
// and when it is stowed every one of those gestures behaves exactly as it did before.
//
// ⚠ THE MOUSE ALWAYS LOOKS; THE POINTER LOCK ONLY REMOVES THE EDGE OF THE SCREEN. Both branches
// feed the same `aim` — a delta — so there is one scheme and one control, and the lock is an
// enhancement rather than a precondition: with it the deltas come from `movementX/Y` and a spin
// never runs out of desk, without it they come from the cursor's own travel across the glass and the
// rim of the glass carries the turn on from there. That is what leaves all three buttons free.
//
// ⚠ AND "a full turn takes a couple of sweeps" IS WHAT THIS USED TO SAY, WHICH IS IMPOSSIBLE. A
// delta scheme telescopes — see EDGE_MARGIN — so there is no second sweep, and the reachable turn
// was one screen width of it and then nothing. That is the bug the rim exists for, and it is worth
// leaving the wrong sentence written down: the arithmetic that disproves it is one subtraction, and
// nobody did it for months because the sentence sounded like it had been thought about.
//
// ⚠ AND THE LOCK REALLY IS REFUSED SOMEWHERE THAT MATTERS. Measured, not guessed: in the Claude
// desktop app's browser pane `document.featurePolicy.allowsFeature('pointer-lock')` is FALSE at the
// top level — not an iframe, the embedder simply does not grant it — so `requestPointerLock` answers
// `pointerlockerror` and nothing else. An earlier draft made freelook depend on the lock and had a
// comment reasoning that no environment this client runs in would refuse it. It is the environment
// the game is most often looked at from during development, and the whole mouse would have been
// dead there with nothing on screen to say why.
export function bindFreeCamPointer(el, cam, opts = {}) {
  if (!el) return () => {};
  // A finger is not a mouse, and every rule below is a mouse rule: a touch reads as button 0, so
  // holding a finger on the glass lifted the camera, the lock was asked for on every tap, and a
  // drag near the edge set off the rim turn. Touch has its own scheme (bindFreeCamTouch) and the
  // handlers below hand it every touch pointer before they look at anything else.
  const touch = bindFreeCamTouch(el, cam, opts);
  // `opts.still()` true: the mouse is wanted for something else (the men on a chessboard) and aims nothing here
  const still = () => !!opts.still?.();
  const isTouch = (e) => e.pointerType === 'touch' || touch.owns(e.pointerId);
  const locked = () => document.pointerLockElement === el;
  // ⚠ CAN THIS DOCUMENT LOCK THE POINTER AT ALL? Everything below that treats a click as "take the
  // pointer" rather than "raise the camera" depends on the answer, and getting it wrong in the
  // pessimistic direction is invisible: the lock is refused, every click is spent asking for it
  // again, and all three buttons are dead with nothing on screen to say so. That shipped for an
  // afternoon and no headless test could see it, because a fake surface always grants the lock.
  //
  // Two sources, because neither alone is enough. The Permissions-Policy answer is authoritative
  // where a browser exposes it (the Claude desktop pane says false there). Otherwise optimism,
  // corrected by the first `pointerlockerror` — and ⚠ that correction is reset when the camera is
  // next opened, because Chrome also refuses a re-request made too soon after Esc, and a permanent
  // flag would turn that momentary no into a session-long one.
  const policyAllows = () => { try { return document.featurePolicy?.allowsFeature?.('pointer-lock') !== false; } catch { return true; } };
  let lockable = policyAllows();
  // …and whether the request currently in flight had a user gesture behind it. See lockError.
  let asked = false;
  const grab = (gesture) => {
    if (!lockable || locked()) return;
    asked = !!gesture;
    try { el.requestPointerLock?.()?.catch?.(() => {}); } catch { /* older browsers throw instead */ }
  };
  const release = () => { if (locked()) try { document.exitPointerLock?.(); } catch { /* nothing to undo */ } };

  // ⚠ AND WHERE THE LOCK IS REFUSED, HIDE THE CURSOR ANYWAY. Under a granted lock the browser does
  // this itself and the line below is redundant; where the request is refused it is the only half of
  // "the cursor is out of the shot" still available, and it is the half that was being reported —
  // an arrow drifting across a frame somebody is composing. It is an INLINE style on purpose: it has
  // to beat the cab's own `.ws-wrap{cursor:grab}` rule, and an inline one does. The previous value
  // is kept rather than assumed empty, so putting it back cannot quietly delete a panel's own.
  // ⚠ GUARDED, because it is a DECORATION and the thing it sits in front of is not. A surface
  // with no `style` (the headless harness's own, and anything else that is not a live element) would
  // throw here and take `applyHold` down with it — so the pointer would never be requested at all,
  // and hiding the cursor would have broken the lock it exists to go with.
  let cursorWas = null;
  const hideCursor = (on) => {
    if (!el.style) return;
    if (on) { if (cursorWas === null) cursorWas = el.style.cursor || ''; el.style.cursor = 'none'; }
    else if (cursorWas !== null) { el.style.cursor = cursorWas; cursorWas = null; }
  };
  // The whole of what HELD and FREE mean to the pointer. `last` is dropped either way: a delta
  // measured against where the cursor was before it went away, or before it came back, is a jump.
  const applyHold = (hold) => {
    last = null;
    cam.setLookPush?.(0, 0);
    if (hold) { hideCursor(true); grab(false); } else { release(); hideCursor(false); }
  };

  // ⚠ IMMEDIATE, not merely `stopPropagation`. Stopping propagation stops the event reaching other
  // NODES; it does not stop a second listener on the SAME node, and the cab has one — a bubble
  // handler on the same `.ws-wrap` whose middle-button branch is the chase orbit. Whenever the glass
  // is the event's own target (rather than the canvas inside it) both would run, and a middle-drag
  // would swing the detached camera and the chase camera at once. The binder registers first, which
  // is what makes this reach it.
  const mine = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); };
  const down = (e) => {
    if (!cam.active || touch.isUi(e.target)) return;
    if (isTouch(e)) { if (touch.down(e)) mine(e); return; }
    if (still()) return;
    mine(e);
    // ⚠ THE CLICK THAT TAKES THE POINTER MOVES NOTHING. Esc hands the mouse back without stowing the
    // camera (that is Esc's job, not this feature's), so clicking to get the lock again is a thing
    // the player will do repeatedly — and if that same click also counted as "lift", every return to
    // the controls would jolt the shot upward. Where the lock is refused outright this simply never
    // succeeds, and the unlocked branch of 'move' goes on aiming the camera regardless.
    // ⚠ AND IT PUTS THE HELD/FREE STATE BACK WITH IT, whatever handed the pointer over — Esc, a tab
    // switch, or M. A click that took the lock without saying so would leave `mouseHeld` false while
    // the cursor was gone again: the aim dead, and M toggling a flag the screen disagrees with.
    // Re-taking it even after a deliberate M is the right trade, because the glass has nothing on it
    // to click — every panel keeps its chrome OUTSIDE the surface this binds to — so a click on the
    // view can only mean "carry on looking", and it is what a hand that hit Esc by reflex reaches for.
    if (lockable && !locked()) { cam.setMouseHeld?.(true); grab(true); return; }
    if (e.button === 0) cam.setButton('up', true);
    else if (e.button === 2) cam.setButton('down', true);
    else if (e.button === 1) cam.setButton('orbit', true);
  };
  // Where the cursor was last time, for the unlocked branch. ⚠ A NULL HERE MEANS "NO DELTA YET",
  // and it is the whole of what stops the camera snapping round when the pointer comes back from
  // somewhere else: the first move after a reset records a position and aims nothing.
  let last = null;
  // ── HOW HARD THE CURSOR IS PUSHING AT THE EDGE ──────────────────────────────
  // The binder's half of the rim turn: the cam owns the frame clock and spends this, and this end
  // owns the element and so is the only one that can measure it. See EDGE_MARGIN.
  //
  // ⚠ IT USED TO SATURATE OUTSIDE THE GLASS, AND THAT IS THE BUG IT ARRIVED WITH. The rule was that
  // a cursor the window has stopped following is a cursor still being pushed — true of a view that
  // fills the screen, false of every view that does not. Free look is a panel in a page: the command
  // box the player typed `freelook` into is a few hundred pixels below this rect, the log is beside
  // it, and so is the rest of the desk. So the first twitch of the mouse ANYWHERE out there read as
  // a hand pressed into the rim, and the camera turned at 136°/s until somebody happened to put the
  // cursor back in the middle of the view — with nothing held, nothing clicked and nothing on screen
  // to say why. Reported as the camera turning on its own.
  //
  // So the rim is the rim OF THE GLASS: on it or not at all, which is what every map-scroll anybody
  // has ever used already does. Pressed into the last strip the turn is unbounded, which is the
  // whole feature; off the picture entirely it is not aiming, because a cursor off the picture is a
  // cursor doing something else.
  //
  // ⚠ AND THE MARGIN CANNOT BE A CONSTANT ON A SMALL VIEW. At 96px on a 200px-wide pane the two rims
  // meet in the middle and there is nowhere left to aim by hand, so it takes a third of the shorter
  // side as its ceiling and the two halves stay a rim rather than becoming the whole glass.
  const edgePush = (x, y) => {
    const r = el.getBoundingClientRect?.();
    if (!r || !(r.width > 0) || !(r.height > 0)) return;
    // ⚠ BOTH AXES TOGETHER, never one at a time: the cursor is on the glass or it is not, and a
    // cursor below the view is not making a sideways gesture in it.
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) { cam.setLookPush?.(0, 0); return; }
    const m = Math.min(EDGE_MARGIN, r.width / 3, r.height / 3);
    const f = (v, lo, hi) => (v < lo + m ? (v - (lo + m)) / m : v > hi - m ? (v - (hi - m)) / m : 0);
    cam.setLookPush?.(f(x, r.left, r.right), f(y, r.top, r.bottom));
  };
  // ⚠ BOTH OF THESE ARE ON THE WINDOW rather than the element: under a lock the events do arrive at
  // the locked element, but a button released after the lock has gone would otherwise never be seen
  // at all — and an unseen release is a camera climbing on its own with nothing to stop it.
  const move = (e) => {
    if (!cam.active) return;
    if (isTouch(e)) { if (touch.move(e)) mine(e); return; }
    if (still()) { last = null; cam.setLookPush?.(0, 0); return; }
    // ⚠ A FREE MOUSE IS A CURSOR AND AIMS NOTHING. That is the entire point of handing it back: with
    // the look still live, crossing the glass to reach a button swings the shot on the way, which is
    // the awkwardness this was built to remove. A DRAG is the exception, because a held button is an
    // unambiguous gesture — the middle-button turntable every other view in the game already has.
    if (!cam.mouseHeld && !cam.orbiting) { last = null; cam.setLookPush?.(0, 0); return; }
    let dx, dy;
    // ⚠ NO RIM UNDER A LOCK, AND NONE WHILE ORBITING. Under a lock the pointer is nowhere, so
    // `clientX` is a frozen number that would read as a permanent push in whichever corner it
    // happened to stop; and the turntable is a drag whose subject stays centred, so a rim turn added
    // on top of it would swing the very thing it exists to hold still.
    if (locked() || cam.orbiting) { cam.setLookPush?.(0, 0); }
    if (locked()) { dx = e.movementX || 0; dy = e.movementY || 0; }
    else {
      const x = e.clientX, y = e.clientY;
      if (x == null || y == null) return;
      if (!cam.orbiting) edgePush(x, y);
      if (!last) { last = { x, y }; return; }
      dx = x - last.x; dy = y - last.y; last = { x, y };
    }
    if (!dx && !dy) return;
    if (cam.orbiting) cam.orbit(dx, dy); else cam.look(dx, dy);
    mine(e);
  };
  const up = (e) => {
    if (isTouch(e)) { touch.up(e); return; }
    if (!cam.active) return;
    if (e.button === 0) cam.setButton('up', false);
    else if (e.button === 2) cam.setButton('down', false);
    else if (e.button === 1) cam.setButton('orbit', false);
    else cam.releaseButtons();
  };
  // The right button is a camera control now, so the menu it would otherwise open is not one.
  const menu = (e) => { if (cam.active) mine(e); };
  // Esc, a tab switch, a full-screen change: the lock can go without a pointerup ever arriving for
  // whatever was held at the time. See releaseButtons — the keys are deliberately left alone.
  // ⚠ AND THE STATE FOLLOWS THE BROWSER. Esc takes the lock away and leaves the camera out, so a
  // `mouseHeld` that stayed true would leave M toggling a flag that already says "held" while the
  // cursor is plainly back on the screen — one press doing nothing, which reads as a dead key.
  const lockChange = () => {
    last = null;
    // Either direction: taking the lock makes the cursor's position meaningless, and losing it means
    // we no longer know where the cursor is. A push carried across that is one nobody is making.
    cam.setLookPush?.(0, 0);
    if (locked()) { asked = false; return; }
    cam.releaseButtons();
    cam.setMouseHeld?.(false);
  };
  // Where the lock was refused there is no `pointerlockchange` for Esc to arrive on, and the cursor
  // is hidden by the line above rather than by the browser — so the one key everybody presses to get
  // a mouse back has to be heard directly. ⚠ NOT SWALLOWED: Esc leaves fullscreen and closes panels,
  // and a key that quietly stopped doing those would be a worse trade than the one being fixed.
  const esc = (e) => { if (cam.active && cam.mouseHeld && !locked() && e.key === 'Escape') cam.setMouseHeld?.(false); };
  // ⚠ A REFUSAL IS NOT ALWAYS A POLICY, AND TREATING IT AS ONE IS HALF OF THE 180° ABOVE. The lock
  // is also refused for want of a user gesture, and FREELOOK OPENS ON A SERVER MESSAGE — the camera
  // comes out because a `freelook_open` arrived over the socket, not because a key was pressed — so
  // the request `applyHold` makes at open time can be refused in a browser that would grant the very
  // same request off the next click. Condemning `lockable` there leaves every later click taking the
  // buttons branch instead of re-asking, and the camera on the bounded-drag branch for the whole
  // session. The cab and the cockpit never saw it, because O is a keypress and carries its own
  // activation; this is why the complaint was about freelook and nothing else.
  //
  // So only a GESTURE's own refusal is taken as a no. A refusal of the speculative open-time request
  // costs nothing and is forgotten — the click that follows is the one whose answer means something.
  const lockError = () => { last = null; if (asked) lockable = false; asked = false; };
  // The wheel is the lens; SHIFT on it is the dolly. See cam.zoom for why both exist.
  //
  // ⚠ A SHIFTED WHEEL ARRIVES ON THE OTHER AXIS. Chrome and Edge turn a shifted vertical wheel into
  // horizontal scroll — `deltaY` is 0 and the notch is in `deltaX` — so a modifier read off deltaY
  // alone is one that silently does nothing on the commonest desktop browser. Reading either axis
  // costs nothing and is also what makes a horizontal trackpad swipe work as the same control.
  const wheel = (e) => {
    if (!cam.active) return;
    const d = e.deltaY || e.deltaX;
    if (d) { if (e.shiftKey) cam.dolly(d); else cam.zoom(d); }
    mine(e);
  };
  // Taking the pointer the moment the camera comes off its mount, rather than making the player
  // click first: `O` is a keypress, which carries the user activation the lock needs, so the one
  // gesture that detaches the camera is also the one that hands it the mouse.
  const unToggle = cam.onToggle?.((on) => {
    touch.sync();
    if (on) { lockable = policyAllows(); applyHold(cam.mouseHeld); }
    else { last = null; cam.setLookPush?.(0, 0); release(); hideCursor(false); }
  }) || (() => {});
  // M, routed here from whichever panel is forwarding keys. See createFreeCam's setHold.
  const unHold = cam.onMouseHeld?.(applyHold) || (() => {});

  el.addEventListener('pointerdown', down, true);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  el.addEventListener('contextmenu', menu, true);
  document.addEventListener('pointerlockchange', lockChange);
  document.addEventListener('pointerlockerror', lockError);
  window.addEventListener('keydown', esc, true);
  el.addEventListener('wheel', wheel, { passive: false, capture: true });
  // Free look opens the camera BEFORE it binds this, so the toggle above has already been missed.
  touch.sync();
  return () => {
    unToggle();
    unHold();
    touch.dispose();
    release();
    hideCursor(false);
    cam.setLookPush?.(0, 0);
    el.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
    el.removeEventListener('contextmenu', menu, true);
    document.removeEventListener('pointerlockchange', lockChange);
    document.removeEventListener('pointerlockerror', lockError);
    window.removeEventListener('keydown', esc, true);
    el.removeEventListener('wheel', wheel, { capture: true });
  };
}

// ── TOUCH ────────────────────────────────────────────────────────────────────
// The phone's scheme, the one every mobile 3-D game has settled on, so nobody has to learn it:
//
//   · one finger on the glass looks, and the look follows the finger;
//   · a thumb put down on the lower left of the glass is a thumbstick, centred where it landed,
//     and pushed out past its ring it runs;
//   · two fingers pinch the lens;
//   · ▲ ▼ on the right hold the height, flying only.
//
// ⚠ NO RIM, NO LOCK AND NO BUTTONS ON THE GLASS. The rim exists because a mouse runs out of desk,
// and a finger lifts and comes down again; a tap that asked for the pointer lock was a tap that did
// nothing; and a held finger that lifted the camera was the main thing wrong with it before.
//
// It draws its own chrome inside the glass (a ring and two buttons), shown on a touch screen or
// once a finger has touched the glass, and only while the camera is out. Every seat that binds the
// free camera gets it, which is the point: the cab, the cockpit, the wheelhouse and free look all
// move the same way under a thumb.
const TOUCH_LOOK = 1.6;    // times the mouse's degrees per pixel: a thumb travels less than a mouse
const STICK_R = 44;        // px, the ring's radius; full deflection at the ring
const STICK_DEAD = 0.12;   // of the radius, so a resting thumb is not a slow drift
const STICK_RUN = 0.8;     // radii past the ring to reach the sprint
const STICK_ZONE_X = 0.45, STICK_ZONE_Y = 0.25;   // the stick spawns left of this share, below this one

export const FREECAM_TOUCH_HINT = 'FREE CAM · drag looks · left thumb moves, past the ring runs · pinch zooms · ▲ ▼ height';
export const FREECAM_TOUCH_STAND_HINT = 'drag looks · left thumb walks · pinch zooms';
// Whether this screen should get the touch line rather than the mouse one.
export function freeCamTouchUI() {
  try {
    if (document.documentElement?.dataset?.density === 'compact') return true;
    return !!window.matchMedia?.('(hover: none), (pointer: coarse)')?.matches;
  } catch { return false; }
}
// The hint a seat should show for the camera as it is now.
export function freeCamHint(standing) {
  if (freeCamTouchUI()) return standing ? FREECAM_TOUCH_STAND_HINT : FREECAM_TOUCH_HINT;
  return standing ? FREECAM_STAND_HINT : FREECAM_HINT;
}

function ensureTouchStyles() {
  const el = document.getElementById('freecam-touch-styles') || document.createElement('style');
  el.id = 'freecam-touch-styles';
  // The player's theme, not a palette of its own: the ring and the buttons take --accent, --bg and
  // --text from whatever [data-theme] is on <html>, with the glass's own dark as the fallback.
  el.textContent = `
    .fc-touch{ position:absolute; inset:0; z-index:7; pointer-events:none; }
    .fc-touch:not(.tui) > *{ display:none !important; }
    .fc-touch:not(.on) .fc-ring, .fc-touch:not(.on) .fc-lift{ display:none; }
    .fc-ring{ position:absolute; left:${STICK_R + 22}px; top:calc(100% - ${STICK_R + 64}px);
      width:${STICK_R * 2}px; height:${STICK_R * 2}px; margin:${-STICK_R}px 0 0 ${-STICK_R}px; border-radius:50%;
      border:1.5px solid color-mix(in srgb, var(--accent, #ff2ec4) 45%, rgba(255,255,255,0.22));
      background:radial-gradient(circle, color-mix(in srgb, var(--bg, #05050a) 20%, transparent) 0 55%, color-mix(in srgb, var(--bg, #05050a) 55%, transparent));
      opacity:0.5; transition:opacity .2s linear, border-color .15s linear, box-shadow .15s linear; }
    .fc-ring.live{ opacity:0.95; transition:none; }
    .fc-ring.run{ border-color:var(--accent, #ff2ec4); box-shadow:0 0 14px color-mix(in srgb, var(--accent, #ff2ec4) 55%, transparent); }
    .fc-knob{ position:absolute; left:50%; top:50%; width:40px; height:40px; margin:-20px 0 0 -20px; border-radius:50%;
      background:color-mix(in srgb, var(--text, #e8e8f5) 78%, transparent);
      box-shadow:0 1px 6px rgba(0,0,0,0.5); }
    .fc-ring.run .fc-knob{ background:var(--accent, #ff2ec4); }
    .fc-lift{ position:absolute; right:12px; bottom:72px; display:flex; flex-direction:column; gap:8px; pointer-events:auto; }
    .fc-touch.standing .fc-lift{ display:none; }
    .fc-tb{ width:48px; height:48px; padding:0; border-radius:12px; cursor:pointer;
      font:600 1.125rem/1 var(--font-mono, monospace); color:var(--text, #e8e8f5);
      background:color-mix(in srgb, var(--bg, #05050a) 62%, transparent);
      border:1px solid color-mix(in srgb, var(--accent, #ff2ec4) 38%, rgba(255,255,255,0.18));
      touch-action:none; user-select:none; -webkit-user-select:none; -webkit-tap-highlight-color:transparent; }
    .fc-tb.on{ background:var(--accent, #ff2ec4); color:var(--accent-ink, #0a0a0a); border-color:var(--accent, #ff2ec4); }
    .fc-tb.fc-cam{ position:absolute; left:12px; top:40px; width:auto; height:40px; padding:0 12px; pointer-events:auto;
      font-size:12px; letter-spacing:1px; }
    .fc-cam:not(.can){ display:none; }
    /* The seats' own free-camera hint lines are one line long on a desk; on a phone they wrap. */
    html[data-density="compact"] :is(.cab-freecam-hint, .helm-freecam-hint){ white-space:normal !important;
      text-overflow:clip !important; overflow:visible !important; width:max-content; max-width:calc(100% - 24px) !important;
      text-align:center; line-height:1.35; }
    body.freecam-idle .fc-ring:not(.live){ opacity:0.18; }`;
  if (!el.parentNode) document.head.appendChild(el);
}

function bindFreeCamTouch(el, cam, { toggleKey = null, canToggle = () => true } = {}) {
  const ptrs = new Map();   // pointerId → { role: 'stick' | 'look', x, y, ox, oy }
  let pinch = 0;            // the two look fingers' spread last move, 0 when not pinching
  let ui = null, ring = null, knob = null, touchWas = null, camBtn = null, tick = 0, seen = false;
  // Shown on a touch screen, or anywhere once a finger has touched the glass; the camera button only
  // where the seat says the camera can come out now, and the stick and height only while it is out.
  const refresh = () => {
    if (!ui) return;
    ui.classList.toggle('tui', seen || freeCamTouchUI());
    if (camBtn) {
      const can = cam.active || !!canToggle();
      camBtn.classList.toggle('can', can);
      const label = cam.active ? '✕ CAM' : '◎ CAM';
      if (camBtn.textContent !== label) camBtn.textContent = label;
      camBtn.classList.toggle('on', cam.active);
    }
  };
  const live = typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof el.appendChild === 'function';
  if (live) {
    ensureTouchStyles();
    ui = document.createElement('div');
    ui.className = 'fc-touch';
    ui.innerHTML = `<div class="fc-ring" aria-hidden="true"><div class="fc-knob"></div></div>`
      + `<div class="fc-lift" role="group" aria-label="Camera height">`
      + `<button type="button" class="fc-tb" data-b="up" aria-label="Up">&#9650;</button>`
      + `<button type="button" class="fc-tb" data-b="down" aria-label="Down">&#9660;</button></div>`
      + (toggleKey ? `<button type="button" class="fc-tb fc-cam" aria-label="Free camera"></button>` : '');
    el.appendChild(ui);
    // The seat's own camera key, pressed for a phone that has no keyboard. Sent as the key rather than
    // as a call so each seat's rules about when the camera may come out (the external view only) and
    // what it holds while it is out stay in the one place they are written.
    camBtn = ui.querySelector('.fc-cam');
    // The seat's own drags on this glass (the cab's steering) must not start under it.
    camBtn?.addEventListener('pointerdown', (e) => e.stopPropagation());
    camBtn?.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: toggleKey, bubbles: true }));
      refresh();
    });
    tick = setInterval(refresh, 500);
    ring = ui.querySelector('.fc-ring'); knob = ui.querySelector('.fc-knob');
    // Held, not tapped, as the mouse buttons they stand in for. Pointer capture keeps the release
    // addressed here, so a thumb that slides off the button still lets go.
    for (const b of ui.querySelectorAll('.fc-tb')) {
      const name = b.dataset.b;
      const off = () => { cam.setButton(name, false); b.classList.remove('on'); };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        b.setPointerCapture?.(e.pointerId);
        if (cam.setButton(name, true)) b.classList.add('on');
      });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, off);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }
  const lookers = () => [...ptrs.values()].filter((p) => p.role === 'look');
  const spread = () => { const [a, b] = lookers(); return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  const restStick = () => {
    cam.setStick?.(0, 0, 0);
    if (ring) { ring.classList.remove('live', 'run'); ring.style.left = ''; ring.style.top = ''; }
    if (knob) knob.style.transform = '';
  };
  const showStanding = () => ui?.classList.toggle('standing', !!cam.standing);
  const unStand = cam.onStand?.(showStanding) || (() => {});
  refresh();

  const api = {
    owns: (id) => ptrs.has(id),
    // The height buttons live inside the glass, so the glass's capture handler sees their presses
    // first and must leave them alone, mouse or finger.
    isUi: (t) => !!(ui && t && typeof t.closest === 'function' && t.closest('.fc-lift, .fc-cam')),
    down(e) {
      if (!cam.active || api.isUi(e.target)) return false;
      if (!seen) { seen = true; refresh(); }
      const r = el.getBoundingClientRect?.();
      const x = e.clientX, y = e.clientY;
      const hasStick = [...ptrs.values()].some((p) => p.role === 'stick');
      const inZone = r && r.width > 0 && x < r.left + r.width * STICK_ZONE_X && y > r.top + r.height * STICK_ZONE_Y;
      if (!hasStick && inZone) {
        // Centred where the thumb landed, kept a ring's width inside the glass so it is all on screen.
        const lx = clamp(x - r.left, STICK_R + 4, Math.max(STICK_R + 4, r.width - STICK_R - 4));
        const ly = clamp(y - r.top, STICK_R + 4, Math.max(STICK_R + 4, r.height - STICK_R - 4));
        ptrs.set(e.pointerId, { role: 'stick', x, y, ox: r.left + lx, oy: r.top + ly });
        if (ring) { ring.style.left = lx + 'px'; ring.style.top = ly + 'px'; ring.classList.add('live'); }
        api.move(e);
      } else {
        ptrs.set(e.pointerId, { role: 'look', x, y });
        pinch = spread();
      }
      return true;
    },
    move(e) {
      const p = ptrs.get(e.pointerId);
      if (!p || !cam.active) return false;
      const x = e.clientX, y = e.clientY;
      if (x == null || y == null) return true;
      if (p.role === 'stick') {
        p.x = x; p.y = y;
        const dx = x - p.ox, dy = y - p.oy, h = Math.hypot(dx, dy), m = h / STICK_R;
        if (m < STICK_DEAD) cam.setStick?.(0, 0, 0);
        else {
          const mag = Math.min(1, (m - STICK_DEAD) / (1 - STICK_DEAD));
          cam.setStick?.(dx / h * mag, -dy / h * mag, clamp((m - 1) / STICK_RUN, 0, 1));
        }
        const k = Math.min(1, STICK_R / Math.max(h, 1e-6));
        if (knob) knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
        ring?.classList.toggle('run', m > 1.05);
        return true;
      }
      const dx = x - p.x, dy = y - p.y;
      p.x = x; p.y = y;
      // Two fingers: the spread is the lens and the pair's midpoint goes on looking, so a pinch
      // that drifts is still aiming rather than dead.
      if (lookers().length >= 2) {
        const s = spread();
        if (pinch > 0 && s > 0) cam.zoomBy?.(s / pinch);
        pinch = s;
        cam.look(dx * TOUCH_LOOK / 2, dy * TOUCH_LOOK / 2);
      } else if (dx || dy) cam.look(dx * TOUCH_LOOK, dy * TOUCH_LOOK);
      return true;
    },
    up(e) {
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      ptrs.delete(e.pointerId);
      if (p.role === 'stick') restStick();
      pinch = spread();
    },
    // The camera came out or went back: show or hide the chrome, and drop every finger, because a
    // stick still held across a stow would be a camera walking off the next time it opened.
    sync() {
      ptrs.clear(); pinch = 0; restStick();
      for (const b of ui?.querySelectorAll('.fc-tb.on') || []) b.classList.remove('on');
      ui?.classList.toggle('on', !!cam.active);
      showStanding();
      refresh();
      // The page must not scroll or zoom under a finger that is aiming. Put back on the stow, so
      // a seat whose own glass wants a pan gesture keeps it.
      if (el.style) {
        if (cam.active) { if (touchWas === null) touchWas = el.style.touchAction || ''; el.style.touchAction = 'none'; }
        else if (touchWas !== null) { el.style.touchAction = touchWas; touchWas = null; }
      }
    },
    dispose() {
      unStand();
      clearInterval(tick);
      ptrs.clear();
      if (el.style && touchWas !== null) { el.style.touchAction = touchWas; touchWas = null; }
      ui?.remove?.();
    },
  };
  return api;
}
