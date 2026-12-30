// THOMAS · STAGE ACTION. What an action film does to a set: who runs where, who shoots whom, what blows up, how the
// lights go, and how fast time runs while it does. A script's action lines (docs/bsm-format.md "Action"), a beat's
// `cues` in a sequence and the Broadcast Studio's Action panel are all the same thing, a list of cues:
//
//   beat.cues = [{ k: 'shoot', at: 0.4, who: 'mags', to: 'kosta', n: 3 }, { k: 'blast', at: 1.2, to: 'lift', size: 'big' }]
//
// Everything here is a pure function of the beats and the time, so the Studio can scrub to any moment, slow motion is
// the same sums at a slower clock, and a viewer who tunes in late gets the scene as it stands (stateAt). It draws
// nothing: sequence-player.js poses the people, gl/stage-fx.js draws the particles, gl/set-action.js the cars and doors.
//
// A cue's `at` is in seconds of ACTION from the head of its beat: slow motion stretches them (warp). `who` is a role,
// `to` a role, a mark, a piece's `pid`, or a point [u, v, y]. Metres, u across, v back from the cameras, y up.

// ── What somebody can hold ─────────────────────────────────────────────────────────────────────────────
// `hold` is what gl/room-held.js draws in the hand; a row with `prop` is drawn by gl/stage-held.js. A weapon goes in
// the right hand and a gadget in the left, so somebody can talk on a radio with a pistol in the other hand.
export const HELD = Object.freeze({
  pistol: { label: 'Pistol', side: 'R', hold: 'w_pistol', gun: true, guard: 'guardPistol', aim: 'atkShootAimed', sound: 'action_pistol' },
  rifle: { label: 'Rifle', side: 'R', hold: 'w_rifle', gun: true, two: true, guard: 'guardRifle', aim: 'atkRifleShot', sound: 'action_rifle' },
  knife: { label: 'Knife', side: 'R', hold: 'w_knife', guard: 'guardKnife' },
  baton: { label: 'Baton or bar', side: 'R', hold: 'w_club', guard: 'guardClub' },
  sword: { label: 'Sword', side: 'R', hold: 'w_sword', guard: 'guardSword' },
  shoe: { label: 'A shoe, by the toe', side: 'R', hold: 'w_club', prop: 'shoe', guard: 'guardClub' },
  launcher: { label: 'Rocket launcher', side: 'R', hold: 'w_rifle', prop: 'launcher', gun: true, two: true, guard: 'guardRifle', aim: 'atkRifleShot', sound: 'action_rocket' },
  radio: { label: 'Radio', side: 'L', prop: 'radio', talk: true },
  phone: { label: 'Phone', side: 'L', prop: 'phone', talk: true },
  torch: { label: 'Torch', side: 'L', prop: 'torch' },
  detonator: { label: 'Detonator', side: 'L', prop: 'detonator' },
  case: { label: 'Briefcase', side: 'L', prop: 'case' },
  mic: { label: 'Microphone', side: 'L', prop: 'mic', talk: true },
});

// ── How somebody gets from one place to another ─────────────────────────────────────────────────────────
// `v` metres a second when the cue doesn't say how long it takes. `keys` are turns laid on the clip (pose-keys.js).
export const GAITS = Object.freeze({
  walk: { label: 'Walk', clip: 'walk', v: 1.35 },
  run: { label: 'Run', clip: 'run', v: 4.3 },
  sneak: { label: 'Sneak', clip: 'walkCrouchedMocap', v: 0.95 },
  limp: { label: 'Limp', clip: 'walkLimp', v: 0.85 },
  hurry: { label: 'Hurry', clip: 'walkHurry', v: 1.9 },
  back: { label: 'Back away', clip: 'backAway', v: 0.8, facing: 'back' },
  crawl: { label: 'Crawl', clip: 'crouch', v: 0.45, crawl: true },
});

// ── Stunts ───────────────────────────────────────────────────────────────────────────────────────────
// One move by one body: the clip, how long it takes, how far it carries them along their facing (`go`, metres, or to
// the cue's `to`), how high the middle of it is (`hop`), and what they're left doing (`rest`: a clip, 'hold' for the
// stunt's own last frame, or '' for standing up straight). `land` is when they meet the floor, a share of it, which
// is when it's heard and the dust goes up. `drop` falls that many metres and keeps going down.
export const STUNTS = Object.freeze({
  dive: { label: 'Dive for cover', clip: 'leapRun', secs: 0.95, go: 2.4, hop: 0.25, rest: 'crouch', land: 0.82, dust: 1 },
  roll: { label: 'Roll', clip: 'skyRoll', secs: 1.5, go: 1.8, rest: 'crouch', land: 0.25, dust: 0.6 },
  leap: { label: 'Leap', clip: 'leap', secs: 0.85, go: 1.8, hop: 0.35, rest: '', land: 0.8, dust: 0.5 },
  duck: { label: 'Duck down', clip: 'crouch', secs: 0.35, rest: 'crouch' },
  stand: { label: 'Stand up', clip: 'idle', secs: 0.4, rest: '' },
  cower: { label: 'Cower', clip: 'cower', secs: 0.6, rest: 'cower' },
  flinch: { label: 'Flinch', clip: 'startle', secs: 1.4, rest: '' },
  stagger: { label: 'Stagger back', clip: 'hitStep', secs: 1.3, go: -0.7, rest: '' },
  hit: { label: 'Take a hit', clip: 'hitHard', secs: 0.85, rest: '' },
  stumble: { label: 'Stumble', clip: 'stumble', secs: 2.4, go: 0.5, rest: '' },
  drop: { label: 'Drop dead', clip: 'die', secs: 1.6, rest: 'hold', land: 0.62, dust: 0.8, down: true },
  collapse: { label: 'Sink to the floor', clip: 'slumpDown', secs: 2.6, rest: 'hold', land: 0.8, down: true },
  blown: { label: 'Blown off their feet', clip: 'die', secs: 1.5, go: -2.8, hop: 0.7, rest: 'hold', land: 0.7, dust: 1.4, down: true },
  getup: { label: 'Get up', clip: 'getUp', secs: 3.2, rest: '' },
  kick: { label: 'Kick a door in', clip: 'idle', secs: 0.8, rest: '', keys: 'kick', land: 0.45, sound: 'action_doorkick' },
  fall: { label: 'Fall from a height', clip: 'skyFall', secs: 2.4, drop: 28, rest: 'gone', down: true },
  jump: { label: 'Jump off the edge', clip: 'leapRun', secs: 2.2, go: 6, hop: 1.1, drop: 14, rest: 'gone' },
  swing: { label: 'Swing in on a line', clip: 'skyFall', secs: 1.6, go: 5, hop: -1.2, rest: '', keys: 'hang', land: 0.98, dust: 1 },
  hang: { label: 'Hang by the hands', clip: 'skyFall', secs: 0.5, rest: 'keys', keys: 'hang' },
  climb: { label: 'Climb down', clip: 'climbDown', secs: 1.3, loop: true, rest: '' },
});

// Turns laid on a stunt's clip, in degrees, as the Studio's pose editor writes them (pose-keys.js). `loop` runs the
// keys round on the action's own clock (a crawl's), otherwise they run over the stunt.
export const STUNT_KEYS = Object.freeze({
  kick: { base: 'still', keys: [
    { t: 0, bones: {} },
    { t: 0.28, bones: { thighR: [-105, 0, 0], shinR: [105, 0, 0], spine: [-6, 0, 0], uarmL: [-25, 0, 20], uarmR: [-15, 0, -25], farmL: [-60, 0, 0], farmR: [-60, 0, 0] } },
    { t: 0.45, bones: { thighR: [-98, 0, 0], shinR: [12, 0, 0], footR: [-25, 0, 0], spine: [-16, 0, 0], chest: [8, 0, 0], uarmL: [-35, 0, 35], uarmR: [25, 0, -35], farmL: [-70, 0, 0], farmR: [-50, 0, 0] } },
    { t: 0.62, bones: { thighR: [-88, 0, 0], shinR: [30, 0, 0], spine: [-12, 0, 0], uarmL: [-25, 0, 25], uarmR: [15, 0, -25], farmL: [-60, 0, 0], farmR: [-50, 0, 0] } },
    { t: 1, bones: {} },
  ] },
  hang: { base: 'still', keys: [{ t: 0, bones: { uarmL: [-172, 0, 14], uarmR: [-168, 0, -14], farmL: [-14, 0, 0], farmR: [-20, 0, 0], thighL: [-18, 0, 0], shinL: [34, 0, 0], thighR: [6, 0, 0], shinR: [22, 0, 0] } }] },
  // on the forearms and knees, the opposite arm and leg together
  crawl: { loop: 1.5, base: 'still', still: 'idle', keys: [
    { t: 0, bones: { pelvis: [80, 0, 0], spine: [4, 0, 5], neck: [-32, 0, 0], head: [-38, 0, 0], uarmL: [-120, 0, 16], farmL: [-52, 0, 0], uarmR: [-66, 0, -14], farmR: [-88, 0, 0], thighL: [-52, 0, 8], shinL: [92, 0, 0], thighR: [-88, 0, -10], shinR: [104, 0, 0] }, root: [0, -0.56, 0] },
    { t: 0.5, bones: { pelvis: [80, 0, 0], spine: [4, 0, -5], neck: [-32, 0, 0], head: [-38, 0, 0], uarmL: [-66, 0, 14], farmL: [-88, 0, 0], uarmR: [-120, 0, -16], farmR: [-52, 0, 0], thighL: [-88, 0, 10], shinL: [104, 0, 0], thighR: [-52, 0, -8], shinR: [92, 0, 0] }, root: [0, -0.56, 0] },
    { t: 1, bones: { pelvis: [80, 0, 0], spine: [4, 0, 5], neck: [-32, 0, 0], head: [-38, 0, 0], uarmL: [-120, 0, 16], farmL: [-52, 0, 0], uarmR: [-66, 0, -14], farmR: [-88, 0, 0], thighL: [-52, 0, 8], shinL: [92, 0, 0], thighR: [-88, 0, -10], shinR: [104, 0, 0] }, root: [0, -0.56, 0] },
  ] },
});

// The left arm up at the mouth or the ear with something to talk into, laid on `idleShift` standing and `sit` sat down:
// solved for a hand a palm's width off the lips (or on the ear) with the elbow low and close in.
export const TALK_KEYS = Object.freeze({
  stand: { radio: { uarmL: [-58, -30, 0], farmL: [-109, 0, 0] }, phone: { uarmL: [-78, 0, 15], farmL: [-129, 0, 0] }, mic: { uarmL: [-48, -29, 3], farmL: [-104, -14, 0] } },
  sit: { radio: { uarmL: [-73, 1, 0], farmL: [-27, -13, 0] }, phone: { uarmL: [-70, 18, 0], farmL: [-54, 0, 0] }, mic: { uarmL: [-62, -2, 0], farmL: [-22, -4, 0] } },
});

// The gun clips put a cheek to the stock and bow the head to the sights, which hides the face a film's paying for. These
// go over them: the eyes up over the barrel.
export const AIM_KEYS = Object.freeze({ one: { neck: [-14, 0, 0], head: [-26, 0, 0] }, two: { neck: [-10, 0, 0], head: [-26, -6, -8] } });

// ── Blows ────────────────────────────────────────────────────────────────────────────────────────────
// A fight between two people, a blow at a time. When a blow lands is fight-strike.js's to say (useStrikes), since the
// Clip Lab can move it. `near` is how far apart they stand for it.
export const BLOWS = Object.freeze({
  jab: { label: 'Jab', clip: 'atkJab', secs: 0.9, near: 0.95, react: 'hit', sound: 'action_punch', part: 'head' },
  punch: { label: 'Haymaker', clip: 'atkHaymaker', secs: 1.15, near: 1.0, react: 'stagger', sound: 'action_punch', part: 'head' },
  combo: { label: 'One, two, three', clip: 'atkCombo', secs: 1.2, near: 0.95, react: 'stagger', sound: 'action_punch', part: 'head' },
  shove: { label: 'Shove', clip: 'atkShove', secs: 1.0, near: 0.85, react: 'stagger', sound: 'action_bodyfall', part: 'torso' },
  whip: { label: 'Pistol-whip', clip: 'atkPistolWhip', secs: 0.95, near: 0.95, react: 'stagger', sound: 'action_punch', part: 'head', blood: true },
  butt: { label: 'Rifle butt', clip: 'atkButtStroke', secs: 1.0, near: 1.0, react: 'stagger', sound: 'action_punch', part: 'head', blood: true },
  swing: { label: 'Swing a bar', clip: 'atkBaton', secs: 1.0, near: 1.25, react: 'stagger', sound: 'action_punch', part: 'torso' },
  stab: { label: 'Stab', clip: 'atkStab', secs: 0.7, near: 0.95, react: 'hit', sound: 'action_bodyhit', part: 'torso', blood: true },
});

// ── Particles ─────────────────────────────────────────────────────────────────────────────────────────
// What gl/stage-fx.js draws, in metres and seconds. `look` 0 a streak from where it was to where it is, 1 a puff, inked
// and shaded in flat tones, 2 a shock ring, 3 a tracer from `p` to `to`, 4 a tumbling shard, 5 a tongue of flame that
// burns for as long as its fire does, 6 a pool on the floor. `base` is how far apart they start, metres. `add` 1 is light. `v` thrown speed, `drag` 1/s, `g` m/s² down, `life` s, `w` its
// width, `grow` how many times wider a puff gets, `spread` 0 straight along `d` to 1 any way, `n` how many.
export const FX_KINDS = Object.freeze({
  blood: { look: 0, add: 0, n: 34, v: 4.2, drag: 2.0, g: 9.8, life: 0.9, w: 0.034, streak: 0.035, spread: 0.4, lies: 1, col: [0.42, 0.012, 0.02] },
  bloodmist: { look: 1, add: 0, n: 7, v: 1.3, drag: 3.6, g: 0.5, life: 0.5, w: 0.12, grow: 2.4, spread: 0.6, a: 0.75, soft: 1, col: [0.45, 0.02, 0.035] },
  chips: { look: 4, add: 0, n: 16, v: 5.0, drag: 1.6, g: 9.8, life: 1.0, w: 0.035, spread: 0.55, lies: 1, col: [0.5, 0.47, 0.42] },
  debris: { base: 0.2, look: 4, add: 0, n: 42, v: 9.5, drag: 0.8, g: 9.8, life: 2.6, w: 0.11, spread: 0.85, lies: 1, col: [0.14, 0.13, 0.13] },
  papers: { base: 0.5, look: 4, add: 0, n: 26, v: 4.0, drag: 2.2, g: 1.1, life: 4.5, w: 0.16, spread: 0.8, flat: 1, lies: 1, col: [0.9, 0.88, 0.8] },
  shards: { look: 4, add: 0, n: 90, v: 4.6, drag: 0.9, g: 9.8, life: 1.7, w: 0.085, spread: 0.55, glassy: 1, lies: 1, col: [0.55, 0.75, 0.8] },
  dust: { base: 0.12, look: 1, add: 0, n: 9, v: 1.5, drag: 3.6, g: -0.3, life: 1.3, w: 0.2, grow: 2.6, spread: 1, a: 0.6, soft: 1, col: [0.56, 0.52, 0.46] },
  gunsmoke: { look: 1, add: 0, n: 5, v: 1.0, drag: 3.0, g: -0.5, life: 1.2, w: 0.08, grow: 3.4, spread: 0.35, a: 0.4, soft: 1, col: [0.7, 0.7, 0.72] },
  spark: { look: 0, add: 1, n: 26, v: 7.5, drag: 3.0, g: 9.8, life: 0.55, w: 0.02, streak: 0.04, spread: 0.6, glow: 3.2, col: [1.0, 0.5, 0.12], hot: [1.0, 0.95, 0.8] },
  embers: { look: 0, add: 1, n: 34, v: 5.0, drag: 1.1, g: -0.4, life: 2.6, w: 0.024, streak: 0.03, spread: 0.9, glow: 2.4, col: [1.0, 0.36, 0.06], hot: [1.0, 0.8, 0.4] },
  arc: { look: 0, add: 1, n: 18, v: 4.0, drag: 5.0, g: 6, life: 0.35, w: 0.016, streak: 0.03, spread: 0.9, glow: 3.4, col: [0.5, 0.75, 1.0], hot: [1, 1, 1] },
  muzzle: { look: 0, add: 1, n: 10, v: 8.0, drag: 17, g: 0, life: 0.075, w: 0.036, streak: 0.022, spread: 0.26, glow: 4.6, col: [1.0, 0.55, 0.18], hot: [1.0, 0.95, 0.8] },
  tracer: { look: 3, add: 1, n: 1, v: 0, drag: 1, g: 0, life: 0.09, w: 0.016, streak: 0.03, spread: 0, glow: 3.6, col: [1.0, 0.82, 0.45], hot: [1.0, 1.0, 0.9] },
  smack: { look: 2, add: 1, n: 1, v: 0, drag: 1, g: 0, life: 0.14, w: 0.5, spread: 0, glow: 1.5, col: [1.0, 0.92, 0.75], hot: [1, 1, 1] },
  // the fireball: big flat-toned puffs that go from white through yellow and orange to black smoke as they rise
  fireball: { base: 0.35, look: 1, add: 0, fiery: 1, n: 20, v: 6.4, drag: 4.4, g: -1.6, life: 1.25, w: 0.85, grow: 1.7, spread: 1, a: 1, col: [0.1, 0.09, 0.09] },
  plume: { base: 0.5, look: 1, add: 0, n: 13, v: 2.2, drag: 1.6, g: -1.5, life: 3.8, w: 0.95, grow: 2.6, spread: 0.8, a: 0.92, late: 0.5, col: [0.12, 0.115, 0.12] },
  shock: { look: 2, add: 1, n: 1, v: 0, drag: 1, g: 0, life: 0.34, w: 6.5, spread: 0, glow: 0.9, col: [1.0, 0.8, 0.5], hot: [1, 1, 1] },
  // these three burn as long as the fire or the smoke they belong to does
  flame: { base: 0.34, look: 5, add: 0, loop: 1, n: 26, v: 1.5, drag: 0.4, g: -0.5, life: 0.95, w: 0.4, grow: -0.65, spread: 0.18, a: 1, fiery: 2, col: [0.95, 0.4, 0.06] },
  firesmoke: { base: 0.3, look: 1, add: 0, loop: 1, n: 9, v: 1.0, drag: 0.4, g: -0.35, life: 2.8, w: 0.5, grow: 2.2, spread: 0.25, a: 0.5, soft: 1, col: [0.13, 0.125, 0.13] },
  // blood on the floor under somebody who's down: one flat pool that spreads
  pool: { look: 6, add: 0, loop: 1, n: 1, v: 0, drag: 1, g: 0, life: 6, w: 1.1, spread: 0, col: [0.3, 0.008, 0.014] },
  fog: { base: 1.5, look: 1, add: 0, loop: 1, n: 13, v: 0.4, drag: 0.4, g: -0.05, life: 5.5, w: 1.0, grow: 1.9, spread: 1, a: 0.34, soft: 1, col: [0.6, 0.61, 0.64] },
});

// ── Effects ──────────────────────────────────────────────────────────────────────────────────────────
// An effect a script names, as the particles it throws: [kind, seconds after it starts, share of the kind's count, size,
// direction (default up)]. `glow` is the light it casts, `shake` how hard the camera takes it, `sound` what it's heard as.
const UP = [0, 0, 1];
export const EFFECTS = Object.freeze({
  blast: {
    label: 'Explosion', word: 'BLAST', sized: true, sound: 'action_blast', shake: 1, shakeFor: 1.1,
    parts: [['fireball', 0, 1, 1], ['fireball', 0.09, 0.5, 0.7], ['shock', 0, 1, 1], ['spark', 0, 2.4, 1.5], ['debris', 0.02, 1, 1], ['embers', 0.12, 1, 1], ['plume', 0.35, 1, 1], ['dust', 0.05, 1.4, 2]],
    glow: { c: [9, 4.6, 1.5], r: 9, life: 0.9 },
  },
  glass: { label: 'Glass breaks', word: 'GLASS', sized: true, sound: 'action_glass', shake: 0.12, shakeFor: 0.25, parts: [['shards', 0, 1, 1], ['shards', 0.06, 0.4, 0.6]] },
  sparks: { label: 'Sparks', word: 'SPARKS', sized: true, sound: 'action_sparks', shake: 0, parts: [['spark', 0, 1, 1], ['arc', 0.02, 1, 1], ['arc', 0.18, 0.8, 1], ['gunsmoke', 0.05, 0.6, 1]], glow: { c: [1.6, 2.4, 4], r: 3, life: 0.35 } },
  debris: { label: 'Falling debris', word: 'DEBRIS', sized: true, sound: 'action_ricochet', shake: 0.1, shakeFor: 0.4, parts: [['chips', 0, 1.6, 1.2, [0, 0, -1]], ['dust', 0, 1.2, 1.5]] },
  papers: { label: 'Papers in the air', word: 'PAPERS', sized: true, sound: '', shake: 0, parts: [['papers', 0, 1, 1]] },
  dust: { label: 'A puff of dust', word: 'DUST', sized: true, sound: '', shake: 0, parts: [['dust', 0, 1, 1.4]] },
});
// Fire and smoke that stay till they're put out: a cue with `out` ends them.
export const BURNS = Object.freeze({
  fire: { label: 'Fire', word: 'FIRE', parts: [['flame', 1, 1], ['firesmoke', 1, 1]], glow: { c: [3.4, 1.5, 0.4], r: 5 }, bed: 'action_fire_bed' },
  smoke: { label: 'Smoke', word: 'SMOKE', parts: [['fog', 1, 1]] },
});
export const SIZES = Object.freeze({ small: 0.45, medium: 0.75, big: 1, huge: 1.7 });

// ── Light ────────────────────────────────────────────────────────────────────────────────────────────
// How the lamps and the room's own light change. `lamps` times every lamp, `day` the light that comes from nowhere,
// `tint` the lamps' colour, `two` a second colour for every other lamp, `pulse` seconds of a slow swell (never faster
// than one a second: a flashing screen can hurt somebody), `sky` the colour of `day`.
export const LIGHTS = Object.freeze({
  normal: { label: 'As the set is', lamps: 1, day: 1 },
  warm: { label: 'Warm, a party', lamps: 1.05, day: 0.9, tint: [1.15, 0.92, 0.68] },
  cold: { label: 'Cold, an office at night', lamps: 0.85, day: 0.8, tint: [0.72, 0.95, 1.35], sky: [0.6, 0.8, 1.2] },
  dim: { label: 'Dim', lamps: 0.45, day: 0.5 },
  noir: { label: 'Noir, one hard lamp', lamps: 0.9, day: 0.18, one: true, tint: [0.95, 1, 1.15] },
  night: { label: 'Night', lamps: 0.35, day: 0.5, tint: [0.6, 0.8, 1.5], sky: [0.42, 0.6, 1.25] },
  blackout: { label: 'Power cut', lamps: 0.03, day: 0.2, sky: [0.45, 0.6, 1.2] },
  emergency: { label: 'Emergency lights', lamps: 0.6, day: 0.24, tint: [1.7, 0.24, 0.16], sky: [1.1, 0.42, 0.42] },
  alarm: { label: 'Alarm, red and swelling', lamps: 0.85, day: 0.28, tint: [1.8, 0.22, 0.14], sky: [1.1, 0.4, 0.4], pulse: 1.5 },
  fire: { label: 'Lit by fire', lamps: 0.6, day: 0.3, tint: [1.7, 0.72, 0.24], sky: [1.2, 0.62, 0.36], flicker: true },
  police: { label: 'Police lights', lamps: 0.6, day: 0.35, tint: [1.7, 0.2, 0.24], two: [0.25, 0.4, 1.9], pulse: 1.1, sky: [0.5, 0.55, 1.1] },
  neon: { label: 'Neon', lamps: 0.75, day: 0.35, tint: [1.6, 0.35, 1.3], two: [0.3, 1.2, 1.6], sky: [0.7, 0.5, 1.2] },
  gold: { label: 'Vault gold', lamps: 1.15, day: 0.8, tint: [1.5, 1.1, 0.5], sky: [1.2, 1, 0.65] },
  dawn: { label: 'Dawn', lamps: 0.55, day: 1.15, tint: [1.35, 0.95, 0.72], sky: [1.25, 0.9, 0.72] },
});

// ── Sounds a script can call for by name ──────────────────────────────────────────────────────────────
// `SFX glass` and `BED rotor` are the cue names without the bank's prefix (client/shared/action-sfx.js).
export const sfxId = (name) => { const s = String(name || '').toLowerCase(); return !s ? '' : /^(action|sfx|room|combat)_/.test(s) ? s : `action_${s}`; };
export const bedId = (name) => { const s = sfxId(name); return s && !/_bed$/.test(s) ? `${s}_bed` : s; };

// ── What's on somebody's feet ─────────────────────────────────────────────────────────────────────────
// `WEAR Mags bare` from there to the end of the film, or till the next one: laid over the figure they came with.
export const WEARS = Object.freeze({
  bare: { label: 'Nothing: bare feet', figure: { boots: 'bare' } },
  heels: { label: 'Red heels', figure: { boots: 'sandal', shoes: [168, 26, 44] } },
  boots: { label: 'Work boots', figure: { boots: 'steeltoe', shoes: [58, 42, 30] } },
});

// ── The cues, as the Studio offers them ───────────────────────────────────────────────────────────────
// `fields` are what its form shows, `line` how the script says it, `make` a new one. A field's `type`: role, person
// (a role or nothing), target (a role, mark or piece), mark, number, check, or a table to pick a row of.
const AT = { k: 'at', label: 'After (s)', type: 'number' };
export const CUES = Object.freeze({
  place: { label: 'Put somebody on a mark', icon: '⌖', group: 'People', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'to', type: 'mark', label: 'Mark' }, { k: 'pose', type: 'table', table: 'POSES', label: 'Pose' }], make: {} },
  off: { label: 'Take somebody off', icon: '⏏', group: 'People', fields: [{ k: 'who', type: 'role', label: 'Who' }, AT], make: {} },
  move: { label: 'Move to a mark', icon: '➜', group: 'People', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'to', type: 'mark', label: 'To' }, { k: 'how', type: 'table', table: 'GAITS', label: 'How' }, { k: 'over', type: 'number', label: 'Takes (s, 0 = its own pace)' }, AT], make: { how: 'run' } },
  turn: { label: 'Turn to face', icon: '↻', group: 'People', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'to', type: 'target', label: 'Towards' }, AT], make: {} },
  look: { label: 'Look at', icon: '👁', group: 'People', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'to', type: 'target', label: 'At' }], make: {} },
  wear: { label: 'Change their shoes', icon: '👠', group: 'People', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'what', type: 'table', table: 'WEARS', label: 'To' }, AT], make: { what: 'bare' } },
  stunt: { label: 'Stunt', icon: '🤸', group: 'People', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'do', type: 'table', table: 'STUNTS', label: 'Does' }, { k: 'to', type: 'mark', label: 'To (or nowhere)' }, AT], make: { do: 'dive' } },
  fight: { label: 'Hit somebody', icon: '👊', group: 'Fighting', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'to', type: 'role', label: 'Hits' }, { k: 'do', type: 'table', table: 'BLOWS', label: 'With' }, { k: 'miss', type: 'check', label: 'Misses' }, { k: 'down', type: 'check', label: 'Puts them down' }, AT], make: { do: 'punch' } },
  shoot: { label: 'Shoot', icon: '🔫', group: 'Fighting', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'to', type: 'target', label: 'At' }, { k: 'n', type: 'number', label: 'Rounds' }, { k: 'miss', type: 'check', label: 'Misses' }, { k: 'down', type: 'check', label: 'Puts them down' }, AT], make: { n: 1 } },
  aim: { label: 'Hold at gunpoint', icon: '🎯', group: 'Fighting', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'to', type: 'target', label: 'At (or nobody)' }, AT], make: {} },
  give: { label: 'Put in their hand', icon: '🤲', group: 'Fighting', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'what', type: 'table', table: 'HELD', label: 'What' }, AT], make: { what: 'pistol' } },
  take: { label: 'Empty their hands', icon: '✋', group: 'Fighting', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'what', type: 'table', table: 'HELD', label: 'What (or all)' }, AT], make: {} },
  blood: { label: 'Blood', icon: '🩸', group: 'Fighting', fields: [{ k: 'who', type: 'role', label: 'Who' }, { k: 'part', type: 'table', table: 'PARTS', label: 'Where' }, { k: 'amt', type: 'number', label: 'How much (0 to 1)' }, { k: 'dry', type: 'check', label: 'Already there (no spray)' }, AT], make: { part: 'torso', amt: 0.6 } },
  fx: { label: 'Effect', icon: '💥', group: 'Effects', fields: [{ k: 'do', type: 'table', table: 'EFFECTS', label: 'What' }, { k: 'to', type: 'target', label: 'Where' }, { k: 'size', type: 'table', table: 'SIZES', label: 'Size' }, { k: 'y', type: 'number', label: 'Height (m)' }, AT], make: { do: 'blast', size: 'big' } },
  burn: { label: 'Fire or smoke', icon: '🔥', group: 'Effects', fields: [{ k: 'do', type: 'table', table: 'BURNS', label: 'What' }, { k: 'to', type: 'target', label: 'Where' }, { k: 'size', type: 'table', table: 'SIZES', label: 'Size' }, { k: 'out', type: 'check', label: 'Put it out' }, AT], make: { do: 'fire', size: 'medium' } },
  open: { label: 'Open a door', icon: '🚪', group: 'Effects', fields: [{ k: 'to', type: 'piece', label: 'Which' }, { k: 'shut', type: 'check', label: 'Shut it' }, { k: 'over', type: 'number', label: 'Takes (s)' }, AT], make: { over: 1 } },
  drive: { label: 'Move a vehicle or a prop', icon: '🚁', group: 'Effects', fields: [{ k: 'id', type: 'text', label: 'Its name' }, { k: 'kind', type: 'vehicle', label: 'What it is (the first time)' }, { k: 'to', type: 'mark', label: 'To' }, { k: 'y', type: 'number', label: 'Height (m)' }, { k: 'over', type: 'number', label: 'Takes (s, 0 = already there)' }, { k: 'gone', type: 'check', label: 'Take it away' }, AT], make: { id: 'car1', kind: 'police_car', over: 0 } },
  light: { label: 'Lighting', icon: '💡', group: 'Camera and light', fields: [{ k: 'do', type: 'table', table: 'LIGHTS', label: 'To' }, { k: 'over', type: 'number', label: 'Over (s)' }, AT], make: { do: 'emergency', over: 0.4 } },
  slow: { label: 'Slow motion', icon: '🐌', group: 'Camera and light', fields: [{ k: 'rate', type: 'number', label: 'Speed (1 = real time)' }, { k: 'at', type: 'number', label: 'From (s)' }, { k: 'for', type: 'number', label: 'Lasts (s, 0 = the beat)' }], make: { rate: 0.3, at: 0, for: 0 } },
  shake: { label: 'Camera shake', icon: '📳', group: 'Camera and light', fields: [{ k: 'amt', type: 'number', label: 'How hard (0 to 1)' }, { k: 'for', type: 'number', label: 'Lasts (s)' }, AT], make: { amt: 0.5, for: 0.8 } },
  sfx: { label: 'Sound', icon: '🔊', group: 'Sound', fields: [{ k: 'do', type: 'sound', label: 'Which' }, AT], make: { do: 'action_glass' } },
  bed: { label: 'Sound that stays', icon: '🔁', group: 'Sound', fields: [{ k: 'do', type: 'bed', label: 'Which' }, { k: 'out', type: 'check', label: 'Stop it' }, AT], make: { do: 'action_siren_bed' } },
});
export const POSES = Object.freeze({ '': { label: "The mark's own" }, stand: { label: 'Standing' }, sit: { label: 'Sitting' }, crouch: { label: 'Crouching' }, cower: { label: 'Cowering' }, down: { label: 'On the floor' }, crawl: { label: 'On all fours' }, handsUp: { label: 'Hands up' }, hang: { label: 'Hanging' } });
export const PARTS = Object.freeze({ head: { label: 'Head', y: 0.92, at: [0.07, 1.71, 0.07], spread: 0.16 }, torso: { label: 'Chest', y: 0.7, at: [0.06, 1.28, 0.12] }, belly: { label: 'Belly', y: 0.6, at: [-0.05, 1.06, 0.13] }, shoulder: { label: 'Shoulder', y: 0.78, at: [0.19, 1.42, 0.05] }, arm: { label: 'Arm', y: 0.7, at: [0.27, 1.2, 0.02] }, leg: { label: 'Leg', y: 0.38, at: [0.11, 0.72, 0.07] }, feet: { label: 'Feet', y: 0.04, at: [0.1, 0.05, 0.08] } });
export const TABLES = { HELD, WEARS, GAITS, STUNTS, BLOWS, EFFECTS, BURNS, SIZES, LIGHTS, POSES, PARTS };

// ── Reading a script's action line ────────────────────────────────────────────────────────────────────
// Each takes the words after its own; `to`, `at`, `on` and `the` are only there to read well. Any line can end
// `after 1.5s` (wait that long into the beat) and most take `over 3s`. Names stay names here: whoever reads a
// whole script (sequence.js sequenceFromBsm) or plays a live one turns them into roles (castCue).
export const ACTION_WORDS = Object.freeze(['PLACE', 'OFF', 'WALK', 'RUN', 'SNEAK', 'LIMP', 'HURRY', 'BACK', 'CRAWL', 'TURN', 'LOOK', 'STUNT', 'FIGHT', 'SHOOT', 'AIM', 'GIVE', 'TAKE', 'WEAR', 'BLOOD', 'BLAST', 'GLASS', 'SPARKS', 'DEBRIS', 'PAPERS', 'DUST', 'FIRE', 'SMOKE', 'OPEN', 'SHUT', 'DRIVE', 'LIGHT', 'SLOWMO', 'SHAKE', 'SFX', 'BED', 'CUT', 'FOCUS', 'DUTCH', 'ANGLE', 'GFX', 'WALL', 'BEAT', 'SET']);
const secs = (w) => { const m = /^(\d*\.?\d+)s?$/.exec(String(w || '')); return m ? +m[1] : null; };
// `names` (optional) are the cast and the marks, longest first, so "Roland Stokes" is one word
export function parseAction(line, names = []) {
  let rest = String(line || '').trim();
  const word = (/^[A-Z]+/.exec(rest) || [''])[0];
  if (!ACTION_WORDS.includes(word)) return null;
  rest = rest.slice(word.length).trim();
  const out = {}, bad = (why) => ({ error: `${word}: ${why}` });
  // `after 2s`, `over 3s`, `for 2s`, `high 6`, `x5`
  const pull = (re, f) => { rest = rest.replace(re, (m, v) => { f(v); return ' '; }).replace(/\s+/g, ' ').trim(); };
  pull(/(?:^|\s)after\s+(\d*\.?\d+)s?(?=\s|$)/i, (v) => { out.at = +v; });
  pull(/(?:^|\s)over\s+(\d*\.?\d+)s?(?=\s|$)/i, (v) => { out.over = +v; });
  pull(/(?:^|\s)for\s+(\d*\.?\d+)s?(?=\s|$)/i, (v) => { out.for = +v; });
  if (!/^(GFX|WALL)$/.test(word)) pull(/(?:^|\s)high\s+(-?\d*\.?\d+)m?(?=\s|$)/i, (v) => { out.y = +v; });
  const flag = (re) => { let on = false; rest = rest.replace(re, () => { on = true; return ' '; }).replace(/\s+/g, ' ').trim(); return on; };
  // the next name: one of the known ones, else the next word
  const known = [...names].sort((a, b) => b.length - a.length);
  const next = () => {
    rest = rest.replace(/^(?:to|at|on|the|onto|with|from|near|by)\s+/i, '');
    if (!rest) return '';
    const k = known.find((n) => rest.toLowerCase().startsWith(n.toLowerCase()) && (rest.length === n.length || /\s/.test(rest[n.length])));
    const w = k ? rest.slice(0, k.length) : rest.split(/\s+/)[0];
    rest = rest.slice(w.length).trim();
    return k || w;
  };
  const row = (table, w) => Object.keys(table).find((x) => x.toLowerCase() === String(w || '').toLowerCase()) || '';
  const size = () => { for (const s of Object.keys(SIZES)) if (flag(new RegExp(`(?:^|\\s)${s}(?=\\s|$)`, 'i'))) return s; return ''; };
  const gait = row(GAITS, word);
  if (gait) { const who = next(), to = next(); return who && to ? { k: 'move', who, to, how: gait, ...(rest && /^via\b/i.test(rest) ? { via: rest.replace(/^via\s+/i, '').split(/\s+/) } : {}), ...out } : bad('who, and to which mark?'); }
  switch (word) {
    case 'PLACE': { const who = next(), to = next(), pose = row(POSES, rest.split(/\s+/)[0]); return who && to ? { k: 'place', who, to, ...(pose ? { pose } : {}), ...(out.at ? { at: out.at } : {}) } : bad('who, and on which mark?'); }
    case 'OFF': { const who = next(); return who ? { k: 'off', who, ...out } : bad('who?'); }
    case 'TURN': case 'LOOK': { const who = next(), to = next(); return who && to ? { k: word.toLowerCase(), who, to, ...out } : bad('who, and at what?'); }
    case 'STUNT': { const who = next(), w = next(), d = row(STUNTS, w), to = next(); return who && d ? { k: 'stunt', who, do: d, ...(to ? { to } : {}), ...out } : bad(`no stunt called ${w || 'nothing'}`); }
    case 'FIGHT': { const miss = flag(/(?:^|\s)miss(?:es)?(?=\s|$)/i), down = flag(/(?:^|\s)down(?=\s|$)/i), who = next(), to = next(), w = next(), d = row(BLOWS, w || 'punch'); return who && to && d ? { k: 'fight', who, to, do: d, ...(miss ? { miss } : {}), ...(down ? { down } : {}), ...out } : bad(`who hits whom, and with what (${w})?`); }
    case 'SHOOT': { const miss = flag(/(?:^|\s)miss(?:es)?(?=\s|$)/i), down = flag(/(?:^|\s)down(?=\s|$)/i); let n = 1; pull(/(?:^|\s)x(\d+)(?=\s|$)/i, (v) => { n = +v; }); const who = next(), to = next(); return who && to ? { k: 'shoot', who, to, n, ...(miss ? { miss } : {}), ...(down ? { down } : {}), ...out } : bad('who shoots, and at what?'); }
    case 'AIM': { const who = next(), to = next(); return who ? { k: 'aim', who, to: /^(off|nobody|none)$/i.test(to) ? '' : to, ...out } : bad('who?'); }
    case 'GIVE': { const who = next(), w = next().replace(/^(a|an)$/i, '') || next(), what = row(HELD, w); return who && what ? { k: 'give', who, what, ...out } : bad(`nothing to hold called ${w}`); }
    case 'TAKE': { const who = next(), what = row(HELD, next()); return who ? { k: 'take', who, ...(what ? { what } : {}), ...out } : bad('from whom?'); }
    case 'WEAR': { const who = next(), w = next(), what = row(WEARS, w); return who && what ? { k: 'wear', who, what, ...out } : bad(`nothing to wear called ${w || 'nothing'}`); }
    case 'BLOOD': { const dry = flag(/(?:^|\s)(?:already|dry)(?=\s|$)/i), who = next(), part = row(PARTS, next()) || 'torso', k = secs(rest.split(/\s+/)[0]); return who ? { k: 'blood', who, part, amt: k ?? 0.6, ...(dry ? { dry } : {}), ...out } : bad('whose?'); }
    case 'BLAST': case 'GLASS': case 'SPARKS': case 'DEBRIS': case 'PAPERS': case 'DUST': { const s = size(), to = next(); return to ? { k: 'fx', do: word.toLowerCase(), to, ...(s ? { size: s } : {}), ...out } : bad('where?'); }
    case 'FIRE': case 'SMOKE': { const s = size(), off = flag(/(?:^|\s)out(?=\s|$)/i), to = next(); return to || off ? { k: 'burn', do: word.toLowerCase(), ...(to ? { to } : {}), ...(s ? { size: s } : {}), ...(off ? { out: true } : {}), ...out } : bad('where?'); }
    case 'OPEN': case 'SHUT': { const to = next(); return to ? { k: 'open', to, ...(word === 'SHUT' ? { shut: true } : {}), ...out } : bad('which door?'); }
    case 'DRIVE': { const gone = flag(/(?:^|\s)(?:away|off)$/i), id = next(); let kind = ''; if (/^(?:a|an)\s/i.test(rest)) { rest = rest.replace(/^(?:a|an)\s+/i, ''); kind = next(); } const to = next(); return id && (to || gone) ? { k: 'drive', id, ...(kind ? { kind } : {}), ...(to ? { to } : {}), ...(gone ? { gone } : {}), ...out } : bad('what, and to which mark?'); }
    case 'LIGHT': { const w = next(), d = row(LIGHTS, w); return d ? { k: 'light', do: d, ...out } : bad(`no lighting called ${w}`); }
    case 'SLOWMO': { const r = secs(next()); return { k: 'slow', rate: Math.max(0.08, Math.min(1, r ?? 0.3)), ...out }; }
    case 'SHAKE': { const a = secs(next()); return { k: 'shake', amt: Math.max(0, Math.min(1, a ?? 0.5)), ...out }; }
    case 'SFX': { const w = next(); return w ? { k: 'sfx', do: sfxId(w), ...out } : bad('which sound?'); }
    case 'BED': { const off = flag(/(?:^|\s)off$/i), w = next(); return w || off ? { k: 'bed', ...(w ? { do: bedId(w) } : {}), ...(off ? { out: true } : {}), ...out } : bad('which sound?'); }
    // the rest are about the shot and the beat, not the stage (sequence.js reads them)
    case 'CUT': return { k: 'cut', cut: next().toLowerCase() };
    case 'FOCUS': return { k: 'focus', to: next() };
    case 'DUTCH': return { k: 'dutch', deg: Math.max(-40, Math.min(40, parseFloat(rest) || 12)) };
    case 'ANGLE': return { k: 'angle', angle: next().toLowerCase() };
    case 'WALL': return { k: 'wall', text: rest };
    case 'BEAT': return { k: 'beat', id: next() };
    case 'SET': return { k: 'set', set: next() };
    case 'GFX': {
      const kind = (/^\S+/.exec(rest) || [''])[0].toLowerCase(), g = { kind };
      for (const m of rest.slice(kind.length).matchAll(/(\w+)=(?:"([^"]*)"|(\S+))/g)) {
        const v = m[2] ?? m[3];
        g[m[1]] = m[2] === undefined && v !== '' && Number.isFinite(+v) ? +v : /\|/.test(v) ? v.split('|').map((s) => s.trim()) : v;
      }
      // (over, for and after were pulled off the end with the rest)
      return kind ? { k: 'gfx', g: { ...g, ...(out.at != null ? { at: out.at } : {}), ...(out.for != null ? { for: out.for } : {}) } } : bad('which graphic?');
    }
    default: return bad('not a line this reads');
  }
}
// Names to roles: `find(name)` gives a role or ''. A `to` that's nobody stays a mark or a piece.
export function castCue(c, find) {
  const o = { ...c };
  if (o.who) o.who = /^(all|everybody|everyone)$/i.test(o.who) ? 'all' : find(o.who) || o.who;
  if (typeof o.to === 'string' && o.to && o.k !== 'place' && o.k !== 'move') o.to = /^(camera|lens)$/i.test(o.to) ? 'camera' : find(o.to) || o.to;
  return o;
}

// ── Time ─────────────────────────────────────────────────────────────────────────────────────────────
// A beat's seconds as its action's: `slow` cues ({ at, for, rate }, in the beat's own seconds) run part of it slower.
export function warp(beat, s) {
  const slows = (beat?.cues || []).filter((c) => c.k === 'slow');
  if (!slows.length) return s;
  let lost = 0;
  for (const c of slows) {
    const a = +c.at || 0, b = +c.for > 0 ? a + +c.for : Infinity;
    if (s > a) lost += (Math.min(s, b) - a) * (1 - (c.rate ?? 0.3));
  }
  return Math.max(0, s - lost);
}
export function rateAt(beat, s) {
  for (const c of beat?.cues || []) if (c.k === 'slow') { const a = +c.at || 0; if (s >= a && (!(+c.for > 0) || s < a + +c.for)) return c.rate ?? 0.3; }
  return 1;
}

// ── Places ───────────────────────────────────────────────────────────────────────────────────────────
const num = (v, d) => (Number.isFinite(+v) && v !== '' && v != null ? +v : d);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
// (a mark, or a place said outright: `1.2,4.5` is u and v in metres, and a third number the way they face, 180 the cameras)
const SPOT = /^-?\d+(?:\.\d+)?(?:,-?\d+(?:\.\d+)?){1,2}$/;
export const markOf = (set, id) => {
  const m = set?.marks?.[id];
  if (m || typeof id !== 'string' || !SPOT.test(id)) return m || null;
  const [u, v, yaw = 180] = id.split(',').map(Number);
  return { at: [u, v], yaw };
};
export const pieceOf = (set, id) => (set?.pieces || []).find((p) => p.pid === id || p.part === id) || null;
// where a cue points, [u, v, y]: `bodies` (role → body, bodyAt) first, then a mark, then a piece. Null for none.
export function pointOf(set, to, bodies = {}, y = null) {
  if (Array.isArray(to)) return [to[0], to[1], num(to[2], y ?? 1)];
  const b = bodies[to];
  if (b) return [b.at[0], b.at[1], (b.lift || 0) + (y ?? (b.low ? 0.45 : 1.3))];
  const m = markOf(set, to);
  if (m) return [m.at[0], m.at[1], num(m.lift, 0) + (y ?? num(m.y, 1))];
  const p = pieceOf(set, to);
  return p ? [p.at[0], p.at[1], num(y, num(p.aim, num(p.y, 0) + Math.min(1.4, num(p.h, 1.6) * 0.6)))] : null;
}
const yawTo = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]);
const seedOf = (s) => { let h = 0x811c9dc5; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
const roll = (seed, i) => (seedOf(`${seed}|${i}`) % 100000) / 100000;

// ── The state of a stage ─────────────────────────────────────────────────────────────────────────────
// What a beat starts with, folded off every beat before it. What belongs to a set (who stands where, what burns, what's
// broken, how it's lit) is kept by set, so a film that cuts away and comes back finds it as it was left. What belongs
// to a person (what they hold, their blood) goes with them.
//   { set, sets: { id: { place, burns, open, broken, cars, light, beds } }, held: { role: { R, L } }, wounds: { role: [...] }, wears: { role } }
const emptySet = () => ({ place: {}, burns: {}, open: {}, broken: {}, cars: {}, light: 'normal', beds: {}, look: {}, aim: {} });
export const emptyState = (set = '') => ({ set, sets: {}, held: {}, wounds: {}, wears: {} });
export const hereOf = (st) => st.sets[st.set] || emptySet();
// how long a cue goes on, in action seconds
export function cueSecs(c, ctx = null) {
  if (c.k === 'stunt') return c.over > 0 ? c.over : STUNTS[c.do]?.secs || 1;
  if (c.k === 'fight') return BLOWS[c.do]?.secs || 1;
  if (c.k === 'shoot') return shotsOf(c, ctx?.gun).secs;
  if (c.k === 'move') return ctx?.dist != null && !(c.over > 0) ? Math.max(0.3, ctx.dist / (GAITS[c.how]?.v || 1.35)) : c.over > 0 ? c.over : 2;
  if (c.k === 'drive' || c.k === 'open' || c.k === 'light') return num(c.over, c.k === 'light' ? 0.3 : 1);
  return 0;
}
// A shooter's clips, how long each is and when its rounds go, as shares of it (fight-strike.js's own where it's been
// handed over): a pistol's a shot at a time or three quick, a rifle's in fours.
export const GUN_CLIPS = {
  pistol: { one: ['atkShoot', 0.6, [0.2]], many: ['atkShootRapid', 0.9, [0.1, 0.32, 0.54]] },
  rifle: { one: ['atkRifleShot', 0.7, [0.2]], many: ['atkRifleBurst', 0.9, [0.12, 0.26, 0.4, 0.54]] },
  launcher: { one: ['atkRifleShot', 0.7, [0.2]], many: ['atkRifleShot', 0.7, [0.2]] },
};
export function shotsOf(c, gun = 'pistol') {
  const G = GUN_CLIPS[gun] || GUN_CLIPS.pistol, n = Math.max(1, Math.min(24, Math.round(num(c.n, 1)))), pick = n === 1 ? G.one : G.many, [clip, len] = pick, marks = (STRIKES?.[clip]?.blows?.map((b) => b.p) || pick[2]).map((p) => p * len), at = [];
  for (let i = 0; i < n; i++) at.push(Math.floor(i / marks.length) * len + marks[i % marks.length]);
  return { clip, len, at, secs: Math.ceil(n / marks.length) * len };
}
export const gunOf = (held) => (held?.R && HELD[held.R]?.gun ? held.R : 'pistol');

// Somebody, `s` action seconds into a beat: { at, yaw, lift, clip, phase | walked | loop, low, gone, ... }. `st` is the
// state the beat started with, and `cues` the beat's own, in time order.
export function bodyAt(role, st, cues, s, set, others = null) {
  const here = hereOf(st), p0 = here.place[role];
  let b = p0 ? { ...p0, at: p0.at.slice() } : null;
  const mine = cues.filter((c) => (c.who === role || c.who === 'all') && ['place', 'off', 'move', 'turn', 'stunt', 'fight', 'shoot', 'aim'].includes(c.k) || (c.to === role && (c.k === 'fight' || c.k === 'shoot')));
  let aim = here.aim[role] || '', held = { ...(st.held[role] || {}) };
  for (const c of cues) if (c.who === role && (c.at || 0) <= s) held = heldAfter(held, c);
  const act = { clip: '', t0: 0, dur: 0 };
  const face = (to) => { if (to === 'camera' && b) { b.yaw = Math.PI; return; } const t = to === 'camera' ? null : pointOf(set, to, others || placesOf(st, set)); if (t && b) b.yaw = yawTo(b.at, t); };
  mine.forEach((c, i) => {
    const a = c.at || 0;
    if (a > s || (c.k !== 'place' && !b)) return;
    // cut off by the next thing they do
    const nx = mine.slice(i + 1).find((n) => (n.who === role || n.who === 'all') && ['move', 'stunt', 'off', 'place'].includes(n.k));
    const until = Math.min(s, nx ? Math.max(a, nx.at || 0) : Infinity), into = until - a;
    if (c.k === 'place') {
      const m = markOf(set, c.to);
      if (m) { b = placed(m, c.to, c.pose); act.clip = ''; }
      return;
    }
    if (c.k === 'off') { b = null; return; }
    if (c.k === 'turn') { const from = b.yaw; face(c.to); b.yaw = from + wrap(b.yaw - from) * smooth(into / 0.4); return; }
    if (c.k === 'aim') { aim = c.to || ''; return; }
    if (c.k === 'move') {
      const G = GAITS[c.how] || GAITS.walk, m = markOf(set, c.to);
      if (!m) return;
      const pts = [b.at, ...(c.via || []).map((id) => markOf(set, id)?.at).filter(Boolean), m.at], lens = pts.slice(1).map((q, j) => Math.hypot(q[0] - pts[j][0], q[1] - pts[j][1])), total = lens.reduce((x, y) => x + y, 0);
      const dur = cueSecs(c, { dist: total }), k = clamp01(into / dur), lift0 = b.lift || 0, lift1 = num(m.lift, 0);
      let d = k * total, j = 0;
      while (j < lens.length - 1 && d > lens[j]) d -= lens[j++];
      const u = lens[j] ? Math.min(1, d / lens[j]) : 1, A = pts[j], B = pts[j + 1];
      b.at = [lerp(A[0], B[0], u), lerp(A[1], B[1], u)];
      b.lift = lerp(lift0, lift1, k);
      b.mark = c.to;
      if (k >= 1) { b.yaw = (num(m.yaw, 180) * Math.PI) / 180; b.pose = G.crawl ? 'crawl' : m.pose === 'sit' ? 'sit' : 'stand'; b.low = !!G.crawl; act.clip = ''; return; }
      if (total > 0.05) b.yaw = yawTo(A, B) + (G.facing === 'back' ? Math.PI : 0);
      b.pose = 'stand'; b.low = !!G.crawl;
      Object.assign(act, { clip: G.clip, walked: k * total, crawl: !!G.crawl, t0: a, dur, end: until < s });
      return;
    }
    if (c.k === 'stunt') { stuntOn(b, act, c, into, a, set, s, others); return; }
    if (c.k === 'fight' && c.who === role) {
      const B = BLOWS[c.do] || BLOWS.punch;
      face(c.to);
      if (into < B.secs) Object.assign(act, { clip: B.clip, t0: a, dur: B.secs, once: true, strike: { to: c.to, part: B.part, miss: !!c.miss } }); else act.clip = '';
      return;
    }
    if (c.k === 'fight') {
      // the one it lands on: from the moment it lands
      const B = BLOWS[c.do] || BLOWS.punch, t = a + landsAt(B);
      if (c.miss || s < t) { if (c.miss && into < B.secs && into > 0.1) Object.assign(act, { clip: 'dodge', t0: a + 0.1, dur: 0.6, once: true }); return; }
      face(c.who);
      stuntOn(b, act, { do: c.down ? 'drop' : B.react }, s - t, t, set, s, others);
      return;
    }
    if (c.k === 'shoot' && c.who === role) {
      const G = shotsOf(c, gunOf(held));
      face(c.to);
      if (into < G.secs) Object.assign(act, { clip: G.clip, t0: a, dur: G.len, loop: true, strike: { to: c.to, part: 'torso', miss: !!c.miss } }); else act.clip = '';
      return;
    }
    if (c.k === 'shoot' && !c.miss) {
      const G = shotsOf(c, gunOf(st.held[c.who])), t = a + G.at[0], last = a + G.at[G.at.length - 1];
      if (s < t) return;
      face(c.who);
      if (c.down) stuntOn(b, act, { do: 'drop' }, s - Math.max(t, last - 0.25), Math.max(t, last - 0.25), set, s, others);
      else stuntOn(b, act, { do: 'hit' }, s - t, t, set, s, others);
    }
  });
  if (!b) return null;
  if (aim && !act.clip && !b.held1) { face(aim); b.aim = aim; }
  return { ...b, held, act: act.clip ? act : null };
}
// The drawing has the blows' own timing (STRIKES in panels/fight-strike.js, which the Clip Lab edits), and whoever draws
// hands it over once. Without it (the server, which only checks the cues) a blow lands about half way through.
let STRIKES = null;
export function useStrikes(table) { STRIKES = table || null; }
export const landsAt = (B) => { const bl = STRIKES?.[B.clip]?.blows; return B.secs * (bl?.length ? bl[bl.length - 1].p : 0.48); };
function placed(m, id, pose = '') {
  const p = pose || (m.pose === 'sit' ? 'sit' : m.pose === 'lie' ? 'down' : 'stand'), rest = { crouch: 'crouch', cower: 'cower', handsUp: 'handsUp', down: 'goneFloor' }[p] || '';
  return { at: m.at.slice(), yaw: (num(m.yaw, 180) * Math.PI) / 180, lift: num(m.lift, 0), mark: id, pose: p === 'sit' ? 'sit' : p === 'crawl' ? 'crawl' : p === 'hang' ? 'hang' : 'stand', ...(rest ? { rest } : {}), ...(p === 'crouch' || p === 'cower' || p === 'crawl' || p === 'down' ? { low: true } : {}) };
}
// A stunt, `into` seconds in: moves `b` and says what it plays; past its end, what it leaves them doing.
function stuntOn(b, act, c, into, t0, set, s, others) {
  const S = STUNTS[c.do] || STUNTS.duck, dur = c.over > 0 ? c.over : S.secs, k = clamp01(into / dur), m = c.to ? markOf(set, c.to) : null, from = b.at.slice(), lift0 = b.lift || 0;
  let to = null, lift1 = lift0;
  if (m) { to = m.at; lift1 = num(m.lift, 0); if (Math.hypot(to[0] - from[0], to[1] - from[1]) > 0.1 && (S.go ?? 0) >= 0) b.yaw = yawTo(from, to); } else if (S.go) to = [from[0] + Math.sin(b.yaw) * S.go, from[1] + Math.cos(b.yaw) * S.go];
  if (to) b.at = [lerp(from[0], to[0], k), lerp(from[1], to[1], k)];
  b.lift = lerp(lift0, lift1, k) + (S.hop || 0) * Math.sin(Math.PI * k) - (S.drop ? S.drop * k * k : 0);
  b.low = S.rest === 'crouch' || S.rest === 'cower' || (!!S.down && k > 0.5);
  delete b.rest;
  if (m && k >= 1 && !S.down) { b.yaw = (num(m.yaw, 180) * Math.PI) / 180; b.mark = c.to; }
  if (k < 1) { b.pose = 'stand'; Object.assign(act, { k, clip: S.clip, t0, dur, once: !S.loop, loop: !!S.loop, keys: S.keys || '', stunt: c.do, walked: undefined, strike: null, crawl: false }); return; }
  act.clip = '';
  b.pose = 'stand';
  if (S.rest === 'gone') { b.gone = true; b.lift = lift0 - (S.drop || 0); } else if (S.rest === 'hold') { b.rest = S.clip; b.held1 = true; } else if (S.rest === 'keys') b.pose = 'hang'; else if (S.rest) b.rest = S.rest;
  if (S.rest !== 'hold') delete b.held1;
}
export function heldAfter(held, c) {
  if (c.k === 'give' && HELD[c.what]) return { ...held, [HELD[c.what].side]: c.what };
  if (c.k === 'take') { if (!c.what) return {}; const o = { ...held }; if (o[HELD[c.what]?.side] === c.what) delete o[HELD[c.what].side]; return o; }
  return held;
}
// everybody as they stand at the start of a beat, for a cue that only needs somewhere to point
const placesOf = (st, set) => { void set; return hereOf(st).place; };

export const cuesOf = (beat) => (beat?.cues || []).map((c, i) => ({ ...c, i })).sort((a, b) => (a.at || 0) - (b.at || 0) || (a.k === 'place' ? -1 : 0) - (b.k === 'place' ? -1 : 0) || a.i - b.i);
// Everybody on the stage, `s` action seconds into a beat: { role: body }.
// WHERE THEIR EYES ARE, [u, y, v], for a camera to look at: measured off the clips with the feet on the floor, because somebody crouching or crawling has their head well in front of their feet.
const EYES = { stand: [1.6, 0.06], sit: [1.18, 0], crouch: [1.37, 0.25], cower: [1.22, 0.29], crawl: [0.68, 0.59], hang: [1.55, 0.08], down: [0.25, -0.5] };
// the way down, a quarter of the fall at a time: sinking folds them forward first, and dropping takes them straight over
const FALLS = { sink: [[1.6, 0.06], [1.06, 0.39], [0.75, 0.43], [0.95, -0.24], [0.27, -0.49]], drop: [[1.6, 0.06], [1.12, 0.32], [1.25, -0.22], [0.14, -0.58], [0.12, -0.58]] };
// EYES are a figure 1.72 m tall. How much taller or shorter somebody's own are: off the height their figure's given, or
// the build's (gl/room-people.js statureOf says the same of the drawn body). `who` is a role or whoever's cast in it.
export const eyeScale = (who) => { const h = +who?.figure?.height || 0; return (h > 1 ? h * 0.928 : who?.sex === 'female' ? 1.552 : 1.649) / 1.6; };
const SEAT_Y = 0.45;
export function eyePoint(b, tall = 1) {
  const at = (k) => EYES[k], lie = b.held1 || b.rest === 'goneFloor', k = lie ? 'down' : b.pose === 'sit' ? 'sit' : b.pose === 'crawl' || b.act?.crawl ? 'crawl' : b.pose === 'hang' ? 'hang' : EYES[b.rest] ? b.rest : 'stand';
  let [y, f] = at(k);
  // on the way down
  if (!lie && ['drop', 'blown', 'collapse'].includes(b.act?.stunt)) { const L = FALLS[b.act.stunt === 'collapse' ? 'sink' : 'drop'], q = Math.max(0, Math.min(1, b.act.k ?? 0.6)) * 4, n = Math.min(3, Math.floor(q)); [y, f] = [0, 1].map((j) => L[n][j] + (L[n + 1][j] - L[n][j]) * (q - n)); }
  // (sat down, only what's above the seat is any taller; on the floor, only longer)
  y = b.pose === 'sit' && !lie ? SEAT_Y + (y - SEAT_Y) * tall : lie ? y : y * tall;
  return [b.at[0] + Math.sin(b.yaw) * f * tall, (b.lift || 0) + y, b.at[1] + Math.cos(b.yaw) * f * tall];
}
// What shotCamera takes as `live`: everybody's eyes now, and the way they're facing. (`start` is the caller's to add.)
// `who`: role → the role or whoever's cast in it, for how tall they are.
export function liveOf(people, who = {}) {
  const now = {}, face = {};
  for (const [r, b] of Object.entries(people)) { face[r] = b.yaw; if (!b.gone) now[r] = eyePoint(b, eyeScale(who[r])); }
  return { now, face };
}
export function bodiesOn(st, beat, s, set) {
  const cues = cuesOf(beat), roles = new Set([...Object.keys(hereOf(st).place), ...cues.filter((c) => c.k === 'place').map((c) => c.who)]), start = {}, out = {};
  const wide = [...roles].filter((r) => r !== 'all');
  for (const r of wide) { const b = bodyAt(r, st, cues, s, set, null); if (b) start[r] = b; }
  // a second time with everybody's place known, so a gun follows somebody who's running
  for (const r of wide) { const b = start[r] && bodyAt(r, st, cues, s, set, start); if (b) out[r] = b; }
  return out;
}
const FAR = 1e6;
// The state after a beat has played out: `secsOf` its action seconds (a move that hasn't finished when the picture cuts
// is finished by the next time we see them: nobody is left standing in a doorway because a line ran short).
export function foldBeat(st, beat, sets) {
  let out = st;
  if (beat?.set && beat.set !== st.set) out = { ...st, set: beat.set };
  const cues = cuesOf(beat);
  if (!cues.length) return out;
  const set = sets?.[out.set] || null, here = { ...emptySet(), ...(out.sets[out.set] || {}) };
  const bodies = bodiesOn(out, beat, FAR, set), held = { ...out.held }, wounds = { ...out.wounds }, wears = { ...out.wears };
  const place = {};
  for (const [r, b] of Object.entries(bodies)) if (!b.gone) { const { act, held: h, aim, ...rest } = b; void act; void h; void aim; place[r] = rest; }
  const sets2 = { ...out.sets };
  // somebody put on this set is nowhere else
  for (const c of cues) if (c.k === 'place') for (const [id, o] of Object.entries(sets2)) if (id !== out.set && o.place?.[c.who]) { const { [c.who]: gone, ...left } = o.place; void gone; sets2[id] = { ...o, place: left }; }
  const next = { ...here, place, burns: { ...here.burns }, open: { ...here.open }, broken: { ...here.broken }, cars: { ...here.cars }, beds: { ...here.beds }, look: { ...here.look }, aim: { ...here.aim } };
  for (const c of cues) {
    if (c.who && (c.k === 'give' || c.k === 'take')) for (const r of c.who === 'all' ? Object.keys(place) : [c.who]) held[r] = heldAfter(held[r] || {}, c);
    if (c.k === 'wear') wears[c.who] = c.what;
    if (c.k === 'blood') wounds[c.who] = woundAdd(wounds[c.who], c.part, c.amt ?? 0.6);
    if (c.k === 'shoot' && !c.miss && bodies[c.to]) wounds[c.to] = woundAdd(wounds[c.to], hitPart(c), 0.7);
    if (c.k === 'fight' && !c.miss && BLOWS[c.do]?.blood && bodies[c.to]) wounds[c.to] = woundAdd(wounds[c.to], BLOWS[c.do].part, 0.45);
    if (c.k === 'look') { if (/^(none|nobody|off)$/i.test(c.to)) delete next.look[c.who]; else next.look[c.who] = c.to; }
    if (c.k === 'aim') { if (c.to) next.aim[c.who] = c.to; else delete next.aim[c.who]; }
    if (c.k === 'off') { delete next.look[c.who]; delete next.aim[c.who]; }
    if (c.k === 'burn') { if (c.out) { for (const [id, b] of Object.entries(next.burns)) if ((!c.do || b.do === c.do) && (!c.to || id === burnId(c))) delete next.burns[id]; } else next.burns[burnId(c)] = { do: c.do, to: c.to, size: c.size || 'medium', ...(c.y != null ? { y: c.y } : {}) }; }
    if (c.k === 'open') next.open[c.to] = c.shut ? 0 : 1;
    if (c.k === 'fx' && c.do === 'glass' && pieceOf(set, c.to)) next.broken[c.to] = true;
    if (c.k === 'drive') { if (c.gone) delete next.cars[c.id]; else next.cars[c.id] = carEnd(next.cars[c.id], c, set); }
    if (c.k === 'light') next.light = c.do;
    if (c.k === 'bed') { if (c.out) { if (c.do) delete next.beds[c.do]; else next.beds = {}; } else next.beds[c.do] = true; }
  }
  // somebody who's dropped isn't aiming at anybody
  for (const [r, b] of Object.entries(place)) if (b.held1) delete next.aim[r];
  sets2[out.set] = next;
  return { ...out, sets: sets2, held, wounds, wears };
}
const burnId = (c) => `${c.do}@${Array.isArray(c.to) ? c.to.join() : c.to || ''}`;
const hitPart = (c) => ['torso', 'shoulder', 'belly', 'torso'][seedOf(`${c.who}|${c.to}|${c.n}|${c.at || 0}`) % 4];
const woundAdd = (list = [], part = 'torso', k = 0.6) => { const o = list.filter((w) => w.part !== part), was = list.find((w) => w.part === part); return [...o, { part, k: Math.min(1, (was?.k || 0) + num(k, 0.6)) }].slice(-4); };
export function carEnd(was, c, set) {
  const m = c.to ? markOf(set, c.to) : null;
  return { kind: c.kind || was?.kind || 'police_car', at: m ? m.at.slice() : was?.at || [0, 3], yaw: m ? (num(m.yaw, 180) * Math.PI) / 180 : was?.yaw || Math.PI, y: num(c.y, m ? num(m.lift, 0) : was?.y || 0) };
}
// The states every beat starts with, once for a sequence: states[i] is beat i's, its own `set` and nothing else applied.
export function statesOf(beats, sets, first = '') {
  let st = emptyState(first);
  return beats.map((b) => { const own = b.set && b.set !== st.set ? { ...st, set: b.set } : st; st = foldBeat(st, b, sets); return own; });
}
// Whether a sequence blocks its own people: then nobody stands on the set who hasn't been put there.
export const isStaged = (seq) => !!seq?.staged || (seq?.beats || []).some((b) => (b.cues || []).some((c) => c.k === 'place'));

// ── What a beat looks and sounds like, `s` action seconds in ─────────────────────────────────────────────
export const wearsAt = (st, beat, role, s) => { let w = st.wears?.[role] || ''; for (const c of cuesOf(beat)) if (c.k === 'wear' && c.who === role && s >= (c.at || 0)) w = c.what; return w; };
export const woundsAt = (st, beat, role, s) => {
  let w = st.wounds[role] || [];
  for (const c of cuesOf(beat)) {
    if (c.k === 'blood' && c.who === role && s >= (c.at || 0)) w = woundAdd(w, c.part, c.amt ?? 0.6);
    if (c.k === 'shoot' && c.to === role && !c.miss) { const t = (c.at || 0) + shotsOf(c, gunOf(st.held[c.who])).at[0]; if (s >= t) w = woundAdd(w, hitPart(c), 0.7 * clamp01((s - t) / 1.2 + 0.25)); }
    if (c.k === 'fight' && c.to === role && !c.miss && BLOWS[c.do]?.blood && s >= (c.at || 0) + landsAt(BLOWS[c.do])) w = woundAdd(w, BLOWS[c.do].part, 0.45);
  }
  return w;
};
export function watchAt(st, beat, role) { let to = hereOf(st).look[role] || ''; for (const c of cuesOf(beat)) if (c.k === 'look' && c.who === role) to = /^(none|nobody|off)$/i.test(c.to) ? '' : c.to; return to; }
// A door, a vault or a lift: 0 shut to 1 open. And whether a pane has gone.
export function openAt(st, beat, id, s) {
  let v = hereOf(st).open[id] || 0;
  for (const c of cuesOf(beat)) if (c.k === 'open' && c.to === id && s >= (c.at || 0)) v = lerp(v, c.shut ? 0 : 1, smooth((s - (c.at || 0)) / Math.max(0.05, num(c.over, 1))));
  return v;
}
export function brokenAt(st, beat, id, s) { return !!hereOf(st).broken[id] || cuesOf(beat).some((c) => c.k === 'fx' && c.do === 'glass' && c.to === id && s >= (c.at || 0)); }
// Every vehicle on the set: { id: { kind, at, y, yaw, v (m/s), bank } }.
export function carsAt(st, beat, s, set) {
  const out = {};
  for (const [id, c] of Object.entries(hereOf(st).cars)) out[id] = { ...c, v: 0, bank: 0 };
  for (const c of cuesOf(beat)) {
    if (c.k !== 'drive' || s < (c.at || 0)) continue;
    if (c.gone) { delete out[c.id]; continue; }
    const was = out[c.id], end = carEnd(was, c, set), dur = num(c.over, 0);
    if (!was || !(dur > 0)) { out[c.id] = { ...end, v: 0, bank: 0 }; continue; }
    const k = clamp01((s - (c.at || 0)) / dur), e = smooth(k), dx = end.at[0] - was.at[0], dv = end.at[1] - was.at[1], dy = end.y - was.y, d = Math.hypot(dx, dv);
    const speed = k < 1 ? (d / dur) * 6 * k * (1 - k) : 0, flies = !!VEHICLES[end.kind]?.flies;
    // a car points the way it's going and takes its mark's heading as it stops; a helicopter turns as it flies
    const along = d > 0.3 && !flies ? Math.atan2(dx, dv) : null, yaw = along != null ? along + wrap(end.yaw - along) * smooth((k - 0.72) / 0.28) : was.yaw + wrap(end.yaw - was.yaw) * e;
    out[c.id] = { ...end, at: [was.at[0] + dx * e, was.at[1] + dv * e], y: was.y + dy * e, yaw, v: speed, bank: flies ? Math.max(-0.35, Math.min(0.35, (speed * 0.03) * Math.sign(dx || 1))) : 0, pitch: flies ? Math.min(0.2, speed * 0.02) : 0 };
  }
  return out;
}
export const VEHICLES = Object.freeze({
  police_car: { label: 'Police car', bar: true, sound: 'action_skid' },
  helicopter: { label: 'Helicopter', flies: true, bed: 'action_rotor_bed' },
  armoured_car: { label: 'Armoured car', bar: true },
  news_van: { label: 'News van' },
  ambulance: { label: 'Ambulance', bar: true },
});
// The light: { from, to, k }, the two presets and how far between them.
export function lightAt(st, beat, s) {
  let from = hereOf(st).light || 'normal', to = from, k = 1;
  for (const c of cuesOf(beat)) if (c.k === 'light' && s >= (c.at || 0)) { from = k >= 1 ? to : from; to = c.do; k = smooth((s - (c.at || 0)) / Math.max(0.03, num(c.over, 0.3))); }
  return { from: LIGHTS[from] ? from : 'normal', to: LIGHTS[to] ? to : 'normal', k };
}
export function bedsAt(st, beat, s) {
  const on = { ...hereOf(st).beds };
  for (const c of cuesOf(beat)) if (c.k === 'bed' && s >= (c.at || 0)) { if (c.out) { if (c.do) delete on[c.do]; else for (const k of Object.keys(on)) delete on[k]; } else on[c.do] = true; }
  for (const b of Object.values(burnsAt(st, beat, s))) if (BURNS[b.do]?.bed) on[BURNS[b.do].bed] = true;
  return Object.keys(on);
}
// What's burning or smoking: { id: { do, to, size, y, age } }, `age` seconds since it was lit in this beat.
export function burnsAt(st, beat, s) {
  const on = {};
  for (const [id, b] of Object.entries(hereOf(st).burns)) on[id] = { ...b, age: 99 };
  for (const c of cuesOf(beat)) {
    if (c.k !== 'burn' || s < (c.at || 0)) continue;
    if (c.out) { for (const [id, b] of Object.entries(on)) if ((!c.do || b.do === c.do) && (!c.to || id === burnId(c))) delete on[id]; } else if (!on[burnId(c)]) on[burnId(c)] = { do: c.do, to: c.to, size: c.size || 'medium', ...(c.y != null ? { y: c.y } : {}), age: s - (c.at || 0) };
  }
  return on;
}

// ── A beat's particles, lights, knocks and sounds ─────────────────────────────────────────────────────────
// Every one-off thing a beat's cues throw, in its own action seconds, worked out once a beat:
//   fx     [{ k, at, p, d, n, s, seed, g, to? }]   one draw each for gl/stage-fx.js
//   glows  [{ at, life, p, c, r }]                 light it casts
//   shakes [{ at, for, amt }]                      what the camera feels
//   sounds [{ at, id, gain }]                      heard as the clock passes them
// `muzzle(role, s)` (optional) is where a gun's barrel ends, as drawn; without it, about where one would be.
export function burstsOf(st, beat, set, { muzzle = null } = {}) {
  const fx = [], glows = [], shakes = [], sounds = [], cues = cuesOf(beat), id = beat?.id || '';
  const put = (k, at, p, d, n = 1, s = 1, extra = null) => { if (FX_KINDS[k]) fx.push({ k, at, p, d: unit(d), n, s, g: extra?.g ?? 0, seed: seedOf(`${id}|${fx.length}|${k}`) & 0xffff, ...(extra || {}) }); };
  const bodies = (s) => bodiesOn(st, beat, s, set);
  const sound = (at, sid, gain = 1) => { if (sid) sounds.push({ at, id: sid, gain }); };
  cues.forEach((c, ci) => {
    const a = c.at || 0;
    if (c.k === 'fx') {
      const E = EFFECTS[c.do];
      if (!E) return;
      const size = SIZES[c.size] || (c.do === 'blast' ? 1 : 0.75), pane = c.do === 'glass' ? pieceOf(set, c.to) : null, p = pointOf(set, c.to, bodies(a), c.y ?? null);
      if (!p) return;
      const g = floorAt(set, c.to), w = pane ? num(pane.w, 2) : 0, h = pane ? num(pane.h, 2.4) : 0, y0 = pane ? num(pane.y, 0) : 0;
      for (const [k, dt, n, s, d] of E.parts) {
        // a pane goes all over, not from its middle
        if (pane) { const yaw = (num(pane.yaw, 180) * Math.PI) / 180, su = -Math.cos(yaw), sv = Math.sin(yaw), cols = Math.max(2, Math.round(w / 0.8)); for (let i = 0; i < cols; i++) for (let j = 0; j < 2; j++) { const x = ((i + 0.5) / cols - 0.5) * w; put(k, a + dt, [pane.at[0] + su * x, pane.at[1] + sv * x, y0 + h * (0.3 + 0.45 * j)], [Math.sin(yaw) * (c.in ? -1 : 1), Math.cos(yaw) * (c.in ? -1 : 1), 0.15], (n * 1.2) / cols, s, { g }); } continue; }
        put(k, a + dt, p, d || UP, n * (0.5 + 0.5 * size), s * (c.do === 'blast' ? size : 0.6 + 0.6 * size), { g });
      }
      if (E.glow) glows.push({ at: a, life: E.glow.life * (0.6 + 0.6 * size), p, c: E.glow.c.map((x) => x * (0.4 + 0.8 * size)), r: E.glow.r * (0.5 + 0.6 * size) });
      if (E.shake) shakes.push({ at: a, for: (E.shakeFor || 0.5) * (0.6 + 0.6 * size), amt: E.shake * (0.35 + 0.65 * size) });
      sound(a, c.do === 'blast' && size < 0.6 ? 'action_blast_far' : c.do === 'glass' && size < 0.6 ? 'action_glass_small' : E.sound);
    } else if (c.k === 'shoot') {
      const gun = gunOf(heldAt(st, cues, c.who, a)), G = shotsOf(c, gun);
      G.at.forEach((dt, i) => {
        const t = a + dt, B = bodies(t), who = B[c.who];
        if (!who) return;
        const to = pointOf(set, c.to, B), hand = muzzle?.(c.who, t) || [who.at[0] + Math.sin(who.yaw) * 0.62 - Math.cos(who.yaw) * 0.1, who.at[1] + Math.cos(who.yaw) * 0.62 + Math.sin(who.yaw) * 0.1, (who.lift || 0) + (who.low ? 0.85 : 1.38)];
        if (!to) return;
        const r = (n) => roll(`${id}|${ci}|${i}`, n) - 0.5, hit = !c.miss && !!B[c.to];
        // a miss goes past them and into whatever's behind
        const dir = unit([to[0] - hand[0], to[1] - hand[1], to[2] - hand[2]]), far = hit ? to : pastOf(set, hand, [to[0] + r(1) * 0.9 + dir[0], to[1] + r(2) * 0.4 + dir[1], to[2] + r(3) * 0.9]);
        const way = unit([far[0] - hand[0], far[1] - hand[1], far[2] - hand[2]]);
        if (gun === 'launcher') { put('plume', t, hand, [-way[0], -way[1], 0.1], 0.6, 0.6); put('muzzle', t, hand, way, 2, 2.4, { who: c.who }); put('tracer', t, hand, way, 1, 6, { to: far }); sound(t, 'action_rocket'); glows.push({ at: t, life: 0.4, p: hand, c: [6, 3.4, 1.4], r: 5 }); return; }
        put('muzzle', t, hand, way, 1, 1, { who: c.who }); put('gunsmoke', t, hand, [way[0], way[1], way[2] + 0.4], 1, 1, { who: c.who }); put('tracer', t, hand, way, 1, 1, { to: far, who: c.who });
        glows.push({ at: t, life: 0.09, p: hand, c: [3.4, 2.2, 0.9], r: 3.4 });
        shakes.push({ at: t, for: 0.14, amt: 0.06 });
        sound(t, HELD[gun]?.sound || 'action_pistol', i > 3 ? 0.8 : 1);
        if (hit) { put('blood', t + 0.02, far, [way[0], way[1], 0.18], 1, 1.1, { g: B[c.to].lift || 0 }); put('blood', t + 0.02, far, [-way[0], -way[1], 0.3], 0.4, 0.6, { g: B[c.to].lift || 0 }); put('bloodmist', t + 0.02, far, way); sound(t + 0.03, 'action_bodyhit', 0.8); } else { put('spark', t + 0.02, far, [-way[0], -way[1], 0.5], 0.6, 0.8); put('chips', t + 0.02, far, [-way[0], -way[1], 0.35], 0.8, 1); put('dust', t + 0.02, far, [-way[0], -way[1], 0.2], 0.4, 0.8); if (i % 2 === 0) sound(t + 0.05, 'action_ricochet', 0.55); }
      });
      if (c.down) sound(a + G.at[G.at.length - 1] + 0.75, 'action_bodyfall');
    } else if (c.k === 'fight') {
      const B = BLOWS[c.do] || BLOWS.punch, t = a + landsAt(B), bs = bodies(t), who = bs[c.who], foe = bs[c.to];
      sound(a + landsAt(B) * 0.5, 'action_whoosh', 0.5);
      if (c.miss || !who || !foe) return;
      const y = (foe.lift || 0) + 1.8 * (PARTS[B.part]?.y ?? 0.7), dir = unit([foe.at[0] - who.at[0], foe.at[1] - who.at[1], 0]), p = [foe.at[0] - dir[0] * 0.12, foe.at[1] - dir[1] * 0.12, y];
      put('smack', t, p, dir); put('dust', t, p, [dir[0], dir[1], 0.4], 0.4, 0.5);
      if (B.blood) put('blood', t, p, [dir[0], dir[1], 0.5], 0.7, 0.8, { g: foe.lift || 0 });
      sound(t, B.sound); shakes.push({ at: t, for: 0.2, amt: 0.14 });
      if (c.down) sound(t + 0.95, 'action_bodyfall');
    } else if (c.k === 'stunt') {
      const S = STUNTS[c.do];
      if (!S) return;
      const dur = c.over > 0 ? c.over : S.secs, t = a + dur * (S.land ?? 1);
      if (S.land != null) { const b = bodies(t)[c.who]; sound(t, S.sound || (S.down || c.do === 'dive' || c.do === 'roll' || c.do === 'swing' ? 'action_bodyfall' : ''), 0.9); if (S.dust && b) put('dust', t, [b.at[0], b.at[1], (b.lift || 0) + 0.06], UP, S.dust, 1); if (c.do === 'kick') shakes.push({ at: t, for: 0.25, amt: 0.2 }); }
      if (['dive', 'leap', 'swing', 'jump'].includes(c.do)) sound(a + 0.05, 'action_whoosh', 0.6);
    } else if (c.k === 'blood' && !c.dry) {
      const b = bodies(a)[c.who], P = PARTS[c.part] || PARTS.torso;
      if (b) { const p = [b.at[0] + Math.sin(b.yaw) * 0.14, b.at[1] + Math.cos(b.yaw) * 0.14, (b.lift || 0) + 1.8 * P.y * (b.low ? 0.5 : 1)], d = [Math.sin(b.yaw), Math.cos(b.yaw), 0.4]; put('blood', a, p, d, 0.5 + (c.amt ?? 0.6), 0.9, { g: b.lift || 0 }); put('bloodmist', a, p, d, 0.7); }
    } else if (c.k === 'shake') shakes.push({ at: a, for: num(c.for, 0.8), amt: num(c.amt, 0.5) });
    else if (c.k === 'sfx') sound(a, c.do);
    else if (c.k === 'slow' && (c.rate ?? 0.3) < 0.6) sound(a, 'action_slow', 0.8);
    else if (c.k === 'light' && c.do === 'blackout') sound(a, 'action_powerdown');
    else if (c.k === 'open' && !c.quiet) { const p = pieceOf(set, c.to); sound(a, p?.type === 'vault_door' ? 'action_vault' : p?.type === 'lift_doors' ? 'action_lift' : ''); }
    else if (c.k === 'give' && HELD[c.what]?.gun) sound(a, 'action_reload', 0.6);
    else if (c.k === 'drive' && num(c.over, 0) > 0 && VEHICLES[c.kind || hereOf(st).cars[c.id]?.kind]?.sound) sound(a + c.over * 0.7, 'action_skid', 0.7);
  });
  return { fx, glows, shakes, sounds: sounds.sort((x, y) => x.at - y.at) };
}
const heldAt = (st, cues, role, s) => { let h = st.held[role] || {}; for (const c of cues) if ((c.who === role || c.who === 'all') && (c.at || 0) <= s) h = heldAfter(h, c); return h; };
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const floorAt = (set, to) => (typeof to === 'string' ? num(markOf(set, to)?.lift, 0) : 0);
// on from `a` through `b` till the wall, the ceiling or the floor of the room
function pastOf(set, a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], hw = (set?.room?.w || 10) / 2 - 0.05, dep = (set?.room?.d || 8) - 0.1, h = (set?.room?.h || 4) - 0.05;
  let t = 12;
  const lim = (p, v, lo, hi) => { if (v > 1e-4) t = Math.min(t, (hi - p) / v); else if (v < -1e-4) t = Math.min(t, (lo - p) / v); };
  lim(a[0], d[0], -hw, hw); lim(a[1], d[1], -1.9, dep); lim(a[2], d[2], 0.02, h);
  t = Math.max(0.2, t);
  return [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
}
// How hard the picture's shaken now: [x, y] in shares of the picture and a roll in radians.
export function shakeAt(shakes, s) {
  let amt = 0;
  for (const k of shakes) { const u = (s - k.at) / Math.max(0.05, k.for); if (u >= 0 && u < 1) amt += k.amt * (1 - u) ** 2; }
  if (amt <= 0) return null;
  amt = Math.min(1.2, amt);
  return { x: amt * 0.035 * Math.sin(s * 61 + 1.3) + amt * 0.018 * Math.sin(s * 97), y: amt * 0.04 * Math.sin(s * 53 + 0.4) + amt * 0.02 * Math.sin(s * 113), roll: amt * 0.022 * Math.sin(s * 47) };
}
export const glowsAt = (glows, s) => glows.filter((g) => s >= g.at && s < g.at + g.life).map((g) => { const u = (s - g.at) / g.life, k = (1 - u) ** 2; return { p: g.p, c: g.c.map((x) => x * k), r: g.r }; });
export const longestFx = Math.max(...Object.values(FX_KINDS).filter((k) => !k.loop).map((k) => k.life));

// ── Ready-made set pieces ─────────────────────────────────────────────────────────────────────────────
// A stunt sequence dropped into the storyboard whole, as beats like any other: change whatever you like. `needs` is
// what the Studio asks for: people (roles) and places (marks, or a piece of one of the `types`). `beats(x)` gets them by
// key, with `cam(role, mark or piece, n, metres)`, the nth best camera about that far off it, and `past(piece, mark)`, a step beyond the piece as
// seen from the mark. `near` stands two people toe to toe first. kitBeats, below, lays one out on a set.
const B = (hold, shot, cues, more = {}) => ({ hold, shot: { cut: 'cut', move: 'none', frame: 'medium', ...shot }, cues, gfx: [], ...more });
export const SET_PIECE_KITS = Object.freeze({
  shootout: {
    label: 'Shootout', icon: '🔫', about: 'Two people trade fire across the set, and one of them loses.',
    needs: [{ k: 'a', type: 'role', label: 'Who wins' }, { k: 'b', type: 'role', label: 'Who loses' }, { k: 'cover', type: 'mark', label: "The winner's cover" }],
    beats: (x) => [
      B(2, { cam: x.cam(x.b, 0), frame: 'wide', on: [x.b], move: 'handheld' }, [{ k: 'give', who: x.a, what: 'pistol' }, { k: 'give', who: x.b, what: 'rifle' }, { k: 'shoot', who: x.b, to: x.a, n: 8, miss: true, at: 0.2 }]),
      B(2, { cam: x.cam(x.cover, 0), frame: 'wide', on: [x.a], move: 'follow', roll: 8 }, [{ k: 'stunt', who: x.a, do: 'dive', to: x.cover }, { k: 'fx', do: 'debris', to: x.cover, at: 0.7 }, { k: 'slow', rate: 0.4, at: 0, for: 1.4 }]),
      B(1.6, { cam: x.cam(x.a, 1), frame: 'close', on: [x.a], move: 'push' }, [{ k: 'fx', do: 'sparks', to: x.cover, at: 0.5, size: 'small' }]),
      B(2.2, { cam: x.cam(x.a, 0), frame: 'medium', on: [x.a], move: 'handheld' }, [{ k: 'stunt', who: x.a, do: 'stand' }, { k: 'shoot', who: x.a, to: x.b, n: 3, down: true, at: 0.5 }]),
      B(2.4, { cam: x.cam(x.b, 1), frame: 'wide', on: [x.b], move: 'crane' }, [], {}),
    ],
  },
  fistfight: {
    near: true, label: 'Fist fight', icon: '👊', about: 'Four blows, close in, and the last one ends it.',
    needs: [{ k: 'a', type: 'role', label: 'Who wins' }, { k: 'b', type: 'role', label: 'Who loses' }],
    beats: (x) => [
      B(1.4, { cam: x.cam(x.a, 0), frame: 'two', on: [x.a, x.b], move: 'handheld' }, [{ k: 'fight', who: x.b, to: x.a, do: 'punch', at: 0.1 }]),
      B(1.3, { cam: x.cam(x.b, 1), frame: 'medium', on: [x.b, x.a], move: 'jolt' }, [{ k: 'fight', who: x.a, to: x.b, do: 'jab', at: 0.1 }]),
      B(1.4, { cam: x.cam(x.a, 1), frame: 'two', on: [x.a, x.b], move: 'handheld', roll: -7 }, [{ k: 'fight', who: x.b, to: x.a, do: 'combo', miss: true, at: 0 }]),
      B(2.8, { cam: x.cam(x.b, 0), frame: 'two', on: [x.a, x.b], move: 'arc' }, [{ k: 'fight', who: x.a, to: x.b, do: 'punch', down: true, at: 0.1 }, { k: 'slow', rate: 0.35, at: 0.35, for: 1.5 }]),
    ],
  },
  rooffall: {
    label: 'Fall from the roof', icon: '⬇', about: 'Somebody goes over the edge, in slow motion, and the other watches them go.',
    needs: [{ k: 'a', type: 'role', label: 'Who falls' }, { k: 'b', type: 'role', label: 'Who watches' }, { k: 'edge', type: 'mark', label: 'The edge' }],
    beats: (x) => [
      B(1.6, { cam: x.cam(x.a, 0), frame: 'medium', on: [x.a], move: 'push' }, [{ k: 'move', who: x.a, to: x.edge, how: 'back', over: 1.4 }]),
      B(3.4, { cam: x.cam(x.edge, 0), frame: 'medium', on: [x.a], move: 'dolly', angle: 'top' }, [{ k: 'stunt', who: x.a, do: 'fall' }, { k: 'slow', rate: 0.35, at: 0, for: 2.6 }]),
      B(2.4, { cam: x.cam(x.b, 0), frame: 'close', on: [x.b], move: 'push', angle: 'low' }, []),
    ],
  },
  liftblast: {
    label: 'Lift shaft blast', icon: '💥', about: 'The doors open on a fireball that takes out the lights.',
    needs: [{ k: 'a', type: 'role', label: 'Who is thrown clear' }, { k: 'doors', type: 'piece', types: ['lift_doors', 'slide_door', 'vault_door'], label: 'The lift doors' }],
    beats: (x) => [
      B(1.8, { cam: x.cam(x.a, 0), frame: 'medium', on: [x.a], move: 'pull' }, [{ k: 'turn', who: x.a, to: x.doors }, { k: 'shake', amt: 0.25, for: 1.6 }]),
      B(3.2, { cam: x.cam(x.doors, 0, 8), frame: 'wide', on: [x.a], move: 'none' }, [{ k: 'open', to: x.doors, over: 0.25, quiet: true }, { k: 'fx', do: 'blast', to: x.doors, size: 'big', at: 0.15 }, { k: 'stunt', who: x.a, do: 'blown', at: 0.2 }, { k: 'light', do: 'blackout', at: 0.5, over: 0.2 }, { k: 'burn', do: 'fire', to: x.doors, at: 0.5 }, { k: 'slow', rate: 0.45, at: 0.2, for: 1.6 }]),
      B(2.6, { cam: x.cam(x.a, 1), frame: 'wide', on: [x.a], move: 'crane' }, [{ k: 'light', do: 'fire', over: 0.8 }, { k: 'burn', do: 'smoke', to: x.a }]),
    ],
  },
  breach: {
    label: 'Kick the door and clear the room', icon: '🚪', about: 'In through the door, gun up, and round the room.',
    needs: [{ k: 'a', type: 'role', label: 'Who goes in' }, { k: 'to', type: 'mark', label: 'Where they end up' }],
    beats: (x) => [
      B(1.2, { cam: x.cam(x.a, 0), frame: 'medium', on: [x.a], move: 'none', angle: 'low' }, [{ k: 'give', who: x.a, what: 'pistol' }, { k: 'stunt', who: x.a, do: 'kick', at: 0.2 }]),
      B(2, { cam: x.cam(x.to, 0), frame: 'wide', on: [x.a], move: 'follow' }, [{ k: 'move', who: x.a, to: x.to, how: 'run' }]),
      B(2.4, { cam: x.cam(x.to, 1), frame: 'medium', on: [x.a], move: 'arc' }, [{ k: 'aim', who: x.a, to: 'camera' }]),
    ],
  },
  window: {
    label: 'Through the window', icon: '🔲', about: 'A swing on a line and a wall of glass.',
    needs: [{ k: 'a', type: 'role', label: 'Who comes through' }, { k: 'pane', type: 'piece', types: ['pane'], label: 'The window' }, { k: 'to', type: 'mark', label: 'Where they land' }],
    beats: (x) => [
      B(3.4, { cam: x.cam(x.to, 0, 6), frame: 'wide', on: [x.a], move: 'handheld' }, [{ k: 'place', who: x.a, to: x.past(x.pane, x.to), pose: 'hang' }, { k: 'stunt', who: x.a, do: 'swing', to: x.to, at: 0.2 }, { k: 'fx', do: 'glass', to: x.pane, at: 0.35, size: 'big' }, { k: 'slow', rate: 0.3, at: 0.3, for: 2.2 }]),
      B(1.8, { cam: x.cam(x.to, 1), frame: 'wide', on: [x.a], move: 'jolt' }, [{ k: 'stunt', who: x.a, do: 'roll' }]),
    ],
  },
});

// A kit's beats on a set. `picks` is what was chosen for each need, `here` (role → body, bodiesOn) who's already on and
// where. Anybody it needs who isn't on is put on a mark to begin with. The beats have no ids: whoever drops them in names
// them.
export function kitBeats(key, picks, set, here = {}) {
  const K = SET_PIECE_KITS[key], on = Object.fromEntries(Object.entries(here).filter(([, b]) => b && !b.gone).map(([r, b]) => [r, b.at]));
  if (!K) return [];
  const mid = [0, num(set?.room?.d, 8) * 0.5], far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), r1 = (n) => Math.round(n * 100) / 100;
  const at = (id) => on[id] || markOf(set, id)?.at || pieceOf(set, id)?.at || mid;
  const deg = (a, b) => Math.round((yawTo(a, b) * 180) / Math.PI), spot = (p, to) => `${r1(p[0])},${r1(p[1])},${deg(p, to)}`;
  const people = K.needs.filter((n) => n.type === 'role').map((n) => picks[n.k]).filter(Boolean), places = K.needs.filter((n) => n.type !== 'role').map((n) => at(picks[n.k]));
  const open = [], marks = Object.entries(set?.marks || {}).filter(([, m]) => Math.abs(num(m.lift, 0)) < 0.2 && (!m.pose || m.pose === 'stand'));
  people.forEach((who, n) => {
    if (on[who]) { if (here[who].low) open.push({ k: 'stunt', who, do: 'stand' }); return; }
    const first = n ? on[people[0]] : null;
    if (first && K.near) { const p = [first[0] + (first[0] > 0 ? -0.95 : 0.95), first[1]]; on[who] = p; open.push({ k: 'place', who, to: spot(p, first) }, { k: 'turn', who: people[0], to: who }); return; }
    const want = first ? 4 : 0, from = first || places[0] || mid, free = marks.filter(([, m]) => ![...Object.values(on), ...places].some((q) => far(q, m.at) < 0.8));
    const [id, m] = free.sort(([, a], [, b]) => Math.abs(far(a.at, from) - (want || 2.5)) - Math.abs(far(b.at, from) - (want || 2.5)))[0] || ['', { at: [from[0] + 2, from[1]] }];
    on[who] = m.at; open.push({ k: 'place', who, to: id || spot(m.at, from) });
  });
  const cams = Object.entries(set?.cameras || {});
  const cam = (id, n = 0, want = 4.5) => { const p = at(id), best = cams.map(([k, c]) => [k, Math.abs(far(c.at, p) - want) + Math.abs(num(c.h, 1.6) - 1.6) * 2 + (c.at[1] > p[1] ? 2 : 0)]).sort((a, b) => a[1] - b[1]); return best[n % (best.length || 1)]?.[0] || 'cam1'; };
  const past = (piece, mark) => { const p = at(piece), m = at(mark), d = far(p, m) || 1; return spot([p[0] + ((p[0] - m[0]) / d) * 0.95, p[1] + ((p[1] - m[1]) / d) * 0.95], m); };
  const beats = K.beats({ ...picks, cam, past });
  // two people who are on already and too far apart to hit each other: one of them runs at the other first
  const [a, b] = people;
  if (K.near && a && b && far(on[a], on[b]) > 1.3) {
    const p = on[a], q = on[b], d = far(p, q), k = (d - 0.95) / d;
    beats.unshift(B(Math.max(0.9, d / 4.5), { cam: cam(a, 0), frame: 'wide', on: [a], move: 'follow' }, [{ k: 'move', who: b, to: spot([q[0] + (p[0] - q[0]) * k, q[1] + (p[1] - q[1]) * k], p), how: 'run' }, { k: 'turn', who: a, to: b }]));
  }
  // (somebody the first beat puts somewhere itself needs no mark first)
  beats[0].cues.unshift(...open.filter((c) => c.k !== 'place' || !beats[0].cues.some((q) => q.k === 'place' && q.who === c.who)));
  return beats;
}

// ── Checking ─────────────────────────────────────────────────────────────────────────────────────────
// What's wrong with a beat's cues on their set, as sentences.
export function checkCues(beat, seq, set) {
  const out = [], roles = seq?.roles || {}, cars = new Set((seq?.beats || []).flatMap((b) => (b.cues || []).filter((c) => c.k === 'drive').map((c) => c.id)));
  const pids = new Set((seq?.beats || []).flatMap((b) => (b.dress || []).map((c) => c.prop?.id).filter(Boolean)));
  const isPlace = (to) => Array.isArray(to) || !!roles[to] || !!markOf(set, to) || !!pieceOf(set, to) || pids.has(to);
  for (const c of beat.cues || []) {
    const R = CUES[c.k], say = (s) => out.push(`${R?.label.toLowerCase() || c.k}: ${s}`);
    if (!R) { out.push(`no cue called ${c.k}`); continue; }
    if (c.who && c.who !== 'all' && !roles[c.who]) say(`${c.who} isn't a role`);
    if (R.fields.some((f) => f.k === 'who') && !c.who) say('nobody is named');
    for (const f of R.fields) if (f.type === 'table' && c[f.k] != null && c[f.k] !== '' && !TABLES[f.table][c[f.k]]) say(`no ${f.label.toLowerCase()} called ${c[f.k]}`);
    if ((c.k === 'place' || c.k === 'move') && !markOf(set, c.to)) say(`${set?.id} has no mark ${c.to}`);
    for (const v of c.via || []) if (!markOf(set, v)) say(`${set?.id} has no mark ${v}`);
    if (c.k === 'stunt' && c.to && !markOf(set, c.to)) say(`${set?.id} has no mark ${c.to}`);
    if (['turn', 'look', 'shoot', 'aim'].includes(c.k) && c.to && c.to !== 'camera' && !/^(none|nobody|off)$/i.test(c.to) && !isPlace(c.to)) say(`nobody and nothing called ${c.to} on ${set?.id}`);
    if (c.k === 'fight' && !roles[c.to]) say(`${c.to || 'nobody'} isn't a role`);
    if (c.k === 'fx' && !isPlace(c.to)) say(`${set?.id} has nowhere called ${c.to}`);
    if (c.k === 'burn' && !c.out && !isPlace(c.to)) say(`${set?.id} has nowhere called ${c.to}`);
    if (c.k === 'open' && !pieceOf(set, c.to)) say(`${set?.id} has no door called ${c.to}`);
    if (c.k === 'drive') { if (!c.id) say('it has no name'); if (c.kind && !VEHICLES[c.kind]) say(`no vehicle called ${c.kind}`); if (c.to && !markOf(set, c.to)) say(`${set?.id} has no mark ${c.to}`); void cars; }
    for (const k of ['at', 'over', 'for', 'n', 'rate', 'amt', 'y']) if (c[k] != null && c[k] !== '' && !Number.isFinite(+c[k])) say(`${k} isn't a number`);
  }
  return out;
}

// A cue in the script's own words, for the Studio's list and for reading a sequence back.
export function cueLine(c, name = (r) => r) {
  const tail = `${c.over > 0 ? ` over ${c.over}s` : ''}${c.for > 0 ? ` for ${c.for}s` : ''}${c.y != null && c.y !== '' ? ` high ${c.y}` : ''}${c.at > 0 && c.k !== 'slow' ? ` after ${c.at}s` : c.k === 'slow' && c.at > 0 ? ` after ${c.at}s` : ''}`;
  const who = c.who ? name(c.who) : '', to = Array.isArray(c.to) ? c.to.join(',') : c.to ? name(c.to) : '', hard = `${c.miss ? ' MISS' : ''}${c.down ? ' DOWN' : ''}`;
  const bare = (s, x) => String(s || '').replace(/^action_/, '').replace(x ? /_bed$/ : /^$/, '');
  switch (c.k) {
    case 'place': return `PLACE ${who} ${c.to || ''}${c.pose ? ` ${c.pose}` : ''}${tail}`;
    case 'off': return `OFF ${who}${tail}`;
    case 'move': return `${String(c.how || 'walk').toUpperCase()} ${who} to ${c.to || ''}${c.via ? ` via ${c.via.join(' ')}` : ''}${tail}`;
    case 'turn': return `TURN ${who} to ${to}${tail}`;
    case 'look': return `LOOK ${who} at ${to}${tail}`;
    case 'stunt': return `STUNT ${who} ${c.do}${c.to ? ` to ${c.to}` : ''}${tail}`;
    case 'fight': return `FIGHT ${who} ${to} ${c.do}${hard}${tail}`;
    case 'shoot': return `SHOOT ${who} at ${to}${c.n > 1 ? ` x${c.n}` : ''}${hard}${tail}`;
    case 'aim': return `AIM ${who} ${c.to ? `at ${to}` : 'off'}${tail}`;
    case 'give': return `GIVE ${who} ${c.what || ''}${tail}`;
    case 'take': return `TAKE ${who}${c.what ? ` ${c.what}` : ''}${tail}`;
    case 'wear': return `WEAR ${who} ${c.what || ''}${tail}`;
    case 'blood': return `BLOOD ${who} ${c.part || 'torso'} ${c.amt ?? 0.6}${c.dry ? ' already' : ''}${tail}`;
    case 'fx': return `${EFFECTS[c.do]?.word || String(c.do).toUpperCase()} ${to}${c.size ? ` ${c.size}` : ''}${tail}`;
    case 'burn': return `${BURNS[c.do]?.word || String(c.do).toUpperCase()} ${to}${c.size ? ` ${c.size}` : ''}${c.out ? ' out' : ''}${tail}`;
    case 'open': return `${c.shut ? 'SHUT' : 'OPEN'} ${c.to || ''}${tail}`;
    case 'drive': return `DRIVE ${c.id}${c.kind ? ` a ${c.kind}` : ''}${c.to ? ` to ${c.to}` : ''}${tail}${c.gone ? ' away' : ''}`;
    case 'light': return `LIGHT ${c.do}${tail}`;
    case 'slow': return `SLOWMO ${c.rate}${tail}`;
    case 'shake': return `SHAKE ${c.amt}${tail}`;
    case 'sfx': return `SFX ${bare(c.do)}${tail}`;
    case 'bed': return `BED ${bare(c.do, true)}${c.out ? ' off' : ''}${tail}`;
    default: return c.k;
  }
}
