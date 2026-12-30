// The gates: every check `npm run test:regress` runs before the suite, in one list.
//
// `pretest:regress` runs all of them through scripts/gates/run.mjs, in parallel. The group scripts
// (`shapes:smoke`, `client:smoke`, `docs:lint`, `a11y:smoke`, `voice:smoke`, `audio:smoke`) run
// one group each from this same list, so a gate added here is in the push gate and in its group
// script at once. There used to be two hand-kept lists, and a gate added to one of them sat
// outside the other.
//
// To add a gate: add its path to the group it belongs to. That's all.
//
// A gate is a node script that exits non-zero on failure and is safe to run beside any other gate:
// no database, no fixed port, no files written. One that can't be goes in a `serial` group.
//
// Budget. A gate may spend DEFAULT_BUDGET_S seconds of CPU on its main thread, measured alone. The
// runner fails anything over, by name: before this, one gate took 11 minutes of a 30-minute chain
// and nothing said so. A gate that genuinely needs more is written as
// { run: 'scripts/…', budget: 90, why: '…' }, and the reason has to survive review.
//
// Why main thread, and why alone. The budget is there to catch a gate that got slower, so it has to
// hold still when the gate didn't. Whole-process CPU beside other gates doesn't: on 2026-11-05 it
// failed a deploy window on smoke and duskbuild with nothing wrong, and total gate CPU ran from 14 to
// 26 minutes between CI runs of near-identical code. Seconds on a Ryzen 3600, before the fix below,
// main thread / whole process:
//
//                  alone         4 at once on 4 logical CPUs   8 at once on 12
//   duskbuild      14.6 / 35.1   21 / 43                       26 / 54
//   smoke          23.9 / 35.6   31-37 / 46-52                 39-41 / 55-65
//   rink 37        17.9 / 29.4   29 / 44                       32 / 52
//   diamond 16     32.7 / 35.4   54 / 58                       52 / 56
//
// Three things move those numbers, and each needs its own answer:
//
//   1. V8's background threads, charged to the gate. In duskbuild 12 s of the 35 is concurrent
//      marking of a 300 MB heap (--no-concurrent-marking takes it to 23), and the marker runs one
//      worker per spare core, so it also grows with the machine. In rink the 11 s is the optimising
//      compiler. Neither is the gate's own work. So the charge is the main thread alone.
//   2. Sharing a core. CPU time counts a thread that's stalled behind its SMT sibling as running, so
//      the main thread itself reads up to 1.8 times high under load, with the same work done, and no
//      counter separates that out. So a gate over budget in the pool runs again alone at the end,
//      and that number is the verdict. Over budget alone is the gate; beside others, maybe not.
//   3. The runner. Every gate in a CI run moves together, by up to 1.75 times between runs, and
//      nothing measured on the runner removes that. So it's margin: a gate at 30 s alone on the Ryzen
//      still passes on the slowest runner seen, and one at 35 s or more has none left.
//
// Not everything was the measure. Smoke gave up its two model sweeps to their own gates, and
// duskbuild's control sweep samples every third minute. A failure here still means the gate got
// slower, so make the slow thing cheaper before raising a number. A gate passing only on the second
// run prints a line saying so, which is the warning that it's getting close.
export const DEFAULT_BUDGET_S = 60;

export const GROUPS = [
  {
    name: 'setup',
    serial: 'first',
    // Frees pool connections held by orphaned local processes. Runs alone, before anything else.
    gates: [
      'scripts/kill-orphans.js',
    ],
  },
  {
    name: 'client',
    // Every client file parses, the lazy facades match their modules, and the client state
    // machines behave headless.
    gates: [
      'scripts/client/parse-smoke.mjs',
      'scripts/client/prebuild-smoke.mjs',
      'scripts/client/build-cache-smoke.mjs',   // sw.js: a kept file is served only if this build lists its hash, and a deploy downloads only what it changed
      'scripts/client/boot-graph.mjs',   // what the server preloads on every cold load, minified and brotli'd, under a ceiling
      'scripts/client/bake-lazy-view.mjs --check',   // with --check it only reads files
      'scripts/client/automation-smoke.mjs',
      'scripts/client/bootscreen-smoke.mjs',
      'scripts/client/freelook-smoke.mjs',
      'scripts/client/foot-vehicles.mjs',   // vehicles are solid on foot: every one walked at from all round, slid along, and put out of when it stops on you
      'scripts/client/board-cover-smoke.mjs',   // getting on a bike off the street: the street's last frame laid where the street was, and held till the city's in
      'scripts/client/foot-worker-smoke.mjs',   // the street on foot's worker: what the host posts, when the page takes it back
      'scripts/client/live-movers.mjs',   // birds, K9s, drones and flocks move on every frame the street's worker draws
      'scripts/client/smoke-puffs.mjs',   // a stack's smoke is one source the smoke layer draws, and a wall's word stays up with one end behind you
      'scripts/client/fight-fx3d-smoke.mjs',   // what a blow throws into the street: each weapon's effects, postable to the worker (fight-fx-3d.md)
      'scripts/client/helm-smoke.mjs',   // the helm seat mounts, paints the chase pose, steers and comes down
      'scripts/client/engine-room.mjs',  // her engine room: every key on the board through the server's engines to the ship, and a dark ship lit again
      'scripts/client/helm-room.mjs',    // the helm you stand at in her bridge: every control pressed where it's drawn, through the server's wheel to her knot
      'scripts/client/ship-sync.mjs',    // every page has a ship under way where the server says she is, on a slow line and a wrong clock
      'scripts/client/bigscreen-smoke.mjs',
      'scripts/client/seatkeys-smoke.mjs',
      'scripts/client/foot-jump.mjs',   // Space on foot: how high, how far and how long, what it gets you onto, a wall still a wall, no higher than the ceiling
      'scripts/client/keybinds-smoke.mjs',   // the keymapper's registry: no default clashes, and a rebind reads as the handlers expect
      'scripts/client/boatseat-smoke.mjs',
      'scripts/client/maintbay-smoke.mjs',   // the bay controller's rules, and all four depots' bays walked job by job
      'scripts/client/boatfish-smoke.mjs',   // the boat reel: cast, twitch, the take, the fight and the net, against boatfish-rules.js
      'scripts/client/console-escape-smoke.mjs',   // player text in the pirate/emergency consoles renders inert
      'scripts/client/paper-doll-smoke.mjs',   // every wearable item in content/ draws on the Pack's paper doll, both bodies
      'scripts/bank-hold-tune.mjs --check',   // the ← → bank hold settles, holds height and lets go, on every airframe
      'scripts/merlin-modes.mjs',             // the Merlin's HOVER, LOCK, BOOST and PIT, driven headlessly
      'scripts/hover-cars.mjs',               // every hover car: the class's balance, and the four buttons on its own rows
    ],
  },
  {
    name: 'imports',
    // Every named import resolves.
    gates: [
      'scripts/imports/smoke.mjs',
    ],
  },
  {
    name: 'auth',
    // Passwords, tokens and rate limits.
    gates: [
      'scripts/auth/smoke.mjs',
    ],
  },
  {
    name: 'content',
    // Content files carry no runtime columns and no dangling references.
    gates: [
      'scripts/content/lint.mjs',
      'scripts/content/build-cphl-clubs.mjs --check',   // the CPhL clubs in the row match their authoring script
      'scripts/content/build-deadball-clubs.mjs --check',   // and Deadball's
      'scripts/content/build-final-opens.mjs --check',   // the finals' opens match their scores
      'scripts/content/build-tonight-theme.mjs --check',   // the Tonight Show's theme matches its score
      'scripts/content/build-tonight-theme-2.mjs --check',   // and its second take, the late-night band
      'scripts/content/build-tonight-card.mjs --check',   // and its title card is timed to it
      'scripts/content/build-tonight-band.mjs --check',   // and the house band's bits match their score
      'scripts/content/build-holo-ads.mjs --check',   // the hologram adverts baked for the client match their media_graphics rows
      'scripts/content/building-stage.mjs',   // every building whose entry has a Room Stage spec can be walked from its front door (docs/proposals/building-stage.md)
      'scripts/content/room-pieces.mjs',   // nothing hangs over a doorway or stands in one in any walked room, and a home is laid out as one: the set watched, the kitchen together
      'scripts/content/blackdamp-ground.mjs --check',   // Blackdamp's camp and trail are what their script says, and the trail can be walked
      'scripts/content/blackdamp-rooms.mjs --check',   // and its fourteen rooms, their pieces and their doors
      'scripts/content/echelon-fit.mjs --check',   // the Echelon's rooms, doors and stairs are what her hull table says (client/shared/yacht-hull.js)
      'scripts/content/echelon-dress.mjs --check',   // her furniture stands clear of itself and of every way through, and each seat and station can be walked to
      'scripts/content/echelon-crew.mjs --check',   // her five crew are what the script says, every spot of theirs can be walked to, and somebody has the watch at every hour
      'scripts/content/fit-stair-doors.mjs --check',   // no way up or down in a walked room that you have to type: a flight, a lift or a stairs door, and that door's wall and floor clear
      'scripts/content/fit-shop-locks.mjs --check',   // every way into a shop has a lock on its door, a store that never shuts included
      'scripts/content/scenes.mjs',   // every cutscene passes checkScene and its room and cast are in content/ (plugins/scenes)
      'scripts/content/work-wear.mjs',   // the work clothes table is sound, people change on shift and back, every flags.trade is known (docs/npc-clothing.md)
    ],
  },
  {
    name: 'db',
    // No query() in a hot path.
    gates: [
      'scripts/db/query-lint.mjs',
    ],
  },
  {
    name: 'scale',
    // No new copy of the world's scale numbers outside client/shared/world-scale.js
    // (docs/proposals/world-scale.md); the old ones are ratcheted in scripts/scale/baseline.json.
    gates: [
      'scripts/scale/lint.mjs',
      'scripts/scale/check.mjs',
    ],
  },
  {
    name: 'docs',
    // The seven doc checks: status headers, verbs, links, READMEs, hooks, prose, and the bibliography JSON the tablet reads.
    gates: [
      'scripts/docs/lint.mjs',
      'scripts/docs/verbs.mjs',
      'scripts/docs/links.mjs',
      'scripts/docs/readmes.mjs',
      'scripts/docs/hooks.mjs',
      'scripts/docs/prose.mjs',
      'scripts/docs/bibliography-client.mjs --check',
    ],
  },
  {
    name: 'shapes',
    // GLASS: every building model, seat, sign and effect, headless against the DOM stub.
    gates: [
      'scripts/shapes/smoke.mjs',
      // A model drawn twice draws the same thing: a Math.random or a clock read in an arm shows up
      // nowhere else, because the capture harness holds `now` and never repeats a camera.
      'scripts/shapes/modeldiff.mjs --determinism',
      'scripts/shapes/modeldiff.mjs --ported',   // every portedFrom claim, against the arm it replaced, on 48 cameras and the mesh
      'scripts/shapes/summitair.mjs', // the clouds on the range's peaks have a summit in them, the snow leaves from the rock, and the hot air stands on live lava
      'scripts/shapes/mountainlight.mjs', // the mountains' shadows agree with a walk to the sun, and the fire's and the ash column's fall the right way
      'scripts/shapes/wildlands.mjs',
      'scripts/shapes/meshes.mjs',
      'scripts/shapes/vehicle-materials.mjs',
      'scripts/shapes/liveries.mjs',
      'scripts/shapes/actors.mjs',
      'scripts/shapes/pack-quiet.mjs',   // a layer the build's hand leaves out records nothing on its thread: the cloud deck's tape once grew 1 MB a second
      'scripts/shapes/actors-hd.mjs',    // the street cut down from the close-up figure (ACTOR_BAKE.hd, off until stage 6): four silhouettes on budget and on one ground
      'scripts/client/precip-look-smoke.mjs', // the shared rain/snow look: sizes, colour by light, the 2D painters
      'scripts/client/room-window-smoke.mjs', // flights and lightning are pure functions of the clock; the shot masks find sky, sea and open ground
      'scripts/client/room-worker-retry.mjs', // a room whose mesh worker failed is asked for again, so it isn't drawn on from the card with no lamps
      'scripts/client/interiors-smoke.mjs', // a room placed in GLASS where the window's eye says it is; near rooms whole, further ones boxes, far ones nothing
      'scripts/shapes/sequence.mjs',     // every set, sequence and show in media_graphics, built and checked
      'scripts/shapes/stage-action.mjs', // an action film's cues: both compilers' words, every clip and sound, the set pieces, and Hard Landing built from its script with every feature in it
      'scripts/shapes/scene-editor.mjs', // the Broadcast Studio's scene editor: every piece boxed to pick, the ray, and its edits on a set, a skin and a dressed beat
      'scripts/shapes/room-bake.mjs',   // the light baked into a room with a mood: it falls off, stops at a wall, and every such room in content/ bakes to something a shader can use
      'scripts/shapes/lampspec.mjs',    // lamps and signs as highlights, and neon tubes as lights (gl/tube-light.js): never a wash on brick, and never on the road or the rain
      'scripts/shapes/eye-adapt.mjs',   // the eye catching up with a change of light (gl/hdr.js EYE_TUNE): a settled picture is never changed, and the exposure never leaves its ends
      'scripts/shapes/room-sun.mjs',    // the sun through a room's windows (gl/room-sun.js): it is where the city's shadows have it, comes in only by a pane that faces it, and the map holds every pane
      'scripts/shapes/room-stage.mjs',   // the suite's layout as frozen, every room form builds, placeSpot never stacks pieces
      'scripts/shapes/street-doors.mjs', // every model's recorded doorway is an opening, every Stage door resolves on its model, every door kind draws
      'scripts/client/door-walk.mjs 1/3',   // every street door walked in at and out of three ways, one of them with its room 1.5 s late: no cover, no jump, nothing in the way
      'scripts/client/door-walk.mjs 2/3',
      'scripts/client/door-walk.mjs 3/3',
      'scripts/client/door-sight.mjs',   // every door you can see from any room of any building is drawn, on a slow frame too: no empty doorway till you walk up
      'scripts/client/way-out.mjs',      // facing a wall with no way out in view the city isn't drawn, and from every room of every building that never hides one
      'scripts/client/stair-walk.mjs',  // somebody going up and down every flight between two rooms, seen from both ends and as you change rooms on it: one body, no jumps, soles on the treads as drawn
      'scripts/client/one-body.mjs',    // a person in a room is drawn once at every frame: sitting down at a board, a game starting, a walk to bed, whichever list has them
      'scripts/client/lift-walk.mjs',   // every lift called, waited for, ridden and got out of with W held: shut doors are a wall, and a car that goes as you step in puts you back
      'scripts/shapes/npc-doors.mjs',    // a person on the street goes in by a building's front only, at its model's doorway, and every type's door draws
      'scripts/shapes/pad-lift.mjs',   // a roof pad's lift: the roof parts, she goes down and it shuts, up is down backwards, and no hole without the lift in it
      'scripts/shapes/room-stand.mjs',   // a depot's stand: each kind called up comes out into its box, blocks the walker and offers its key beside it
      'scripts/shapes/bake-depot-shed.mjs --check',   // the truck shed ROOM draws (client/shared/depot-shed.js) is GLASS's shed as it is now
      'scripts/shapes/chem-stage-smoke.mjs', // the Chem Stage: every stage scores a good hand well and a bad one badly; heap, slosh and each stage's pieces build
      { run: 'scripts/shapes/actor-head.mjs', budget: 90, why: 'The head at every level, and since 2026-12-09 every crowd sculpt morph checked against its sculpted head at each held weight: 69 s of CPU alone locally. Make it cheaper by building each sculpted head once per level and reusing it across the weights' },
      'scripts/shapes/fan-vat.mjs',  // the stands' fans: both levels baked sound, on the ground, the face on the head, the mouth opening, no claws
      { run: 'scripts/shapes/figure.mjs', budget: 90, why: 'The close-up figure: every cut and hair style sound, the crowd\'s coat its coat. 57 s wall locally and 60.9 s of CPU alone on CI (2026-11-25), over by a hair since the figure gained cuts and hair styles. Make it cheaper by building each body once and sharing it across the hair and cut checks' },
      'scripts/shapes/visemes.mjs',  // the mouth's timeline for a line: ORACLE's phonemes, shut on M B P, coarticulated, never snaps, the mood under it
      'scripts/shapes/face-beats.mjs',  // the brows, nods and blinks on a line's stresses, the same voiced or not, and one mood for the voice and the face
      'scripts/shapes/figure-fitted.mjs', // the fitted body (FIGURE_TUNE.anatomy, on): sound at every man's build, follows figure-body-ref.js, women and the old key untouched
      'scripts/shapes/figure-shoulder.mjs', // the torso and the arm as one surface (figure-shoulder.js): the shoulder's line only falls, the chest isn't out over the arm, the seam is skinned alike on both sides, every build one mesh
      'scripts/shapes/figure-arm.mjs', // the arm (figure-arm.js): the size of a person's, one surface at the wrist, an elbow that comes to a point; and every clip bends it the way it goes and snaps from nowhere to nowhere
      'scripts/shapes/figure-proportion.mjs', // each person's leg and torso length: every row a turn, a scale and a stretch, the joints met, the feet where the clip put them
      'scripts/shapes/physique.mjs', // each person's own muscle: most low to middling, moved by their words and work, one body on every screen, a player's slider only goes up
      'scripts/shapes/variety.mjs', // clothes that go together: no two patterns, no shorts or knee pads under a jacket, gear by trade, and what's named left alone
      'scripts/shapes/cloth-tension.mjs', // cloth pulled tight by a pose (gl/cloth-tension.js): standing pulls nowhere, each pose pulls its own place, a loose cut less, off is zeros
      'scripts/shapes/room-figlight.mjs', // a person's key light and shadow in a room (gl/room-figlight.js): the key under one lamp, between two and by a pane, never a jump; the shadow's angle and the floor's matrix; who casts
      'scripts/shapes/gaits.mjs',    // ROOM's IK gaits: no NaN, a person's stride, the planted foot planted
      'scripts/shapes/actor-layers.mjs', // the layer stack (actor-layers.js): off is off, the legs are the clip's, a run leans and puffs, the drift stays small
      'scripts/shapes/actor-stairs.mjs', // walking up and down a flight (actor-stairs.js), every flight in content/ and a spread more: a foot on every tread, planted and not sliding, no shoe through a nose or a riser, the hips smooth
      'scripts/shapes/actor-turn.mjs', // a turn on the spot (actor-turn.js): past 35 degrees the feet step round and plant, the chest leads, and the plan is the clock's alone
      'scripts/shapes/actor-seat.mjs', // sitting down and standing up (actor-seat.js) as one path with planted feet, through a room too, and the ways of sitting: three a person, hips level, nobody alike
      'scripts/shapes/room-stools.mjs', // got onto a bar stool from beside it, swivelled round on and got off (room-stools.js, actor-stool.js): one foot down and one on the ring, knees out of the bar, no jumps
      'scripts/shapes/room-chairs.mjs', // a chair at a table drawn out, sat in, hitched in and put back (room-chairs.js): the hand on it, the feet planted, no jumps, and told the other thing at any point in it
      'scripts/shapes/actor-stand.mjs', // ways of standing (actor-stand.js): on one leg as often as people are, feet as far apart, the standing knee straight, the shoulders against the hips, and no slide or lurch changing over
      'scripts/shapes/board-rest.mjs', // waiting at a chessboard (figure-rest.js): the ways to rest while the other one thinks, hands off the men, an elbow under a head that's propped, and never two the same running
      'scripts/shapes/arm-rest.mjs',   // an arm on an armrest at every width of armchair and sofa: the elbow out over it and not pinned behind, and an armrest out of reach left alone
      'scripts/shapes/ink-stand-in.mjs', // whoever the street draws close up is out of the ink's depth pass, so their crowd body leaves no loose lines on the ground
      'scripts/shapes/room-touch.mjs', // contact with the furniture (gl/room-touch.js): a bar, a table, an armrest and a wall found, and the palm laid flat where it says
      'scripts/shapes/clip-lab.mjs',    // the Clip Lab's edits over people's clips: baked fresh, feet planted, blows on their marks, a smear on one drawing
      'scripts/shapes/gait-style.mjs',  // how each person walks: a person's knees, planted feet whatever the style, people who differ and no two strides alike
      'scripts/shapes/club-dance.mjs',  // the club's dancing: feet planted, on the beat, weight in the hips, and dancers who differ
      'scripts/shapes/hair-cloth.mjs',  // hair and long cloth: thrown by a walk, a turn and a dance, left behind by a turn, never by your own camera
      'scripts/shapes/balance.mjs',  // the weight over the feet: no captured walk, run or idle, nor the crouch, about to topple
      'scripts/shapes/foot-lock.mjs', // a planted foot held through a change of clip (actor-footlock.js), and a stop taken a foot at a time
      'scripts/shapes/actor-blend.mjs', // a change of clip, inertialized (client/shared/inertia.js): no pop, settled in 0.9 s, no NaN
      'scripts/shapes/actor-feet.mjs', // every standing clip, dancers too: a foot on the floor doesn't slide, and none hovers unless it's meant to
      'scripts/shapes/ride-seats.mjs', // getting on a hover bike and into a hover car: hands on the bars, his head under the roof, and the numbers on the rows are the mesh's
      'scripts/shapes/actor-moments.mjs', // every moment a person's day asks for is a clip, the day is pure, and nobody is stuck in one humour
      'scripts/shapes/pole-fit.mjs',   // a dancer at her pole: no part of her through it, pressed to it where the clip means, her hands round it
      'scripts/cats/cat-smoke.mjs',  // the cat kit: every Cattery cat carved in every pose, on the floor, skinned without tearing
      'scripts/shapes/actor-faces.mjs',   // without --write it only reads files
      'scripts/shapes/face-art.mjs',      // the drawn faces' masks are the drawing's, each fitted to the head's eyes and mouth
      'scripts/shapes/portrait.mjs',      // a portrait face's texture is its traced picture's bake (face-portrait.js)
      'scripts/shapes/cloth.mjs',
      'scripts/shapes/slumpaint.mjs',
      'scripts/shapes/tagspace.mjs',
      'scripts/shapes/freecam.mjs',
      'scripts/shapes/foot-plants.mjs',   // a walker's plants stay put as the frame governor falls, and up close
      'scripts/shapes/mousestick.mjs',
      'scripts/shapes/skypan.mjs',
      'scripts/shapes/frustum.mjs',
      'scripts/shapes/walltex.mjs',
      'scripts/shapes/pathreuse.mjs',
      'scripts/shapes/framecost.mjs',
      'scripts/perf/alloc.mjs',          // MB allocated a frame over real Coldwater, against scripts/perf/alloc.json
      'scripts/perf/footwork.mjs',       // the work a frame on foot does on Marrow and in Halcyon (records streamed, floats written, arms run), against scripts/perf/footwork.json
      'scripts/perf/mass-step-check.mjs', // buildings changing detail a few a frame in the kept city buffer: each drawn once, with a fresh pack's floats, holes closed on the GPU
      'scripts/perf/optimizable.mjs',    // no renderer function is past V8's 61,440 bytes of bytecode, over which it's never optimised
      'scripts/shapes/glparity.mjs',
      'scripts/shapes/glmirror.mjs',
      'scripts/shapes/atlasfit.mjs',
      'scripts/shapes/glmesh.mjs',
      'scripts/shapes/house-style.mjs',   // the comic look's one switch: off changes nothing, on is the house numbers
      'scripts/shapes/vehicle-ink.mjs',   // the own ship's comic lines: the edge classifier, and every vehicle builds a list
      'scripts/shapes/cabin-room.mjs',   // every seat with its instruments moving: a cockpit that sends and inks only what changed holds what a whole one would
      'scripts/shapes/face-atlas-feed.mjs',   // the street, park and rink get the right face atlas when the comic look flips
      'scripts/shapes/comic-replay.mjs',   // the comic replay's length, camera, panels, words, page and painters
      'scripts/shapes/rink-comic.mjs',     // the rink's comic replays: words, the replay's held clock, and a real game's goals, saves, hits and fights
      'scripts/shapes/jumbo-smoke.mjs',    // the videoboard from a seat: its own replay, the comic freeze on it, the suite's screen
      'scripts/shapes/elevation.mjs',
      'scripts/shapes/cliffrelief.mjs',
      'scripts/shapes/glmat.mjs',
      'scripts/shapes/glbevel.mjs',
      'scripts/shapes/glssao.mjs',
      'scripts/shapes/glhdr.mjs',
      'scripts/shapes/glcolour.mjs',
      'scripts/shapes/signtext.mjs',
      'scripts/shapes/signfit.mjs',
      'scripts/shapes/signclose.mjs',   // a sign on any building stays up when you stand right beside it, whichever way you look
      'scripts/shapes/signswim.mjs',
      'scripts/shapes/sea.mjs',
      'scripts/shapes/coastwarp.mjs',  // the coast's bend never folds, and the floor and the sea share the one copy
      'scripts/shapes/shore.mjs',      // the wash, the spray and the shore's boulders keep the shader's clock and coast
      'scripts/shapes/breakers.mjs',   // open-sea breakers: deterministic, on the crests, Monahan's share of the sea
      // Every hull rides the drawn sea with the water off her deck, leaning the right way.
      'scripts/shapes/boatride.mjs',
      'scripts/shapes/seabed.mjs',
      'scripts/shapes/exhaust.mjs',
      'scripts/shapes/hftint.mjs',
      'scripts/shapes/armtables.mjs',
      'scripts/shapes/envstrip.mjs',
      'scripts/shapes/signstand.mjs',
      'scripts/shapes/signband.mjs',
      'scripts/shapes/signsize.mjs',
      'scripts/shapes/signhand.mjs',
      'scripts/shapes/road-signs.mjs',   // the highway's boards and posts as solid pieces: on the ground, read from both sides, and nothing of them queued for the canvas
      'scripts/shapes/mark-solids.mjs',   // the South Gate, the inspection plaza and a no-fly block the same way, with the road through each one clear and the gate's doors across it in lockdown
      'scripts/shapes/signfloor.mjs',
      'scripts/shapes/signrange.mjs',
      'scripts/shapes/glao.mjs',
      'scripts/shapes/glfade.mjs',
      'scripts/shapes/glcluster.mjs',    // the light grid lists every light that reaches a point
      'scripts/shapes/gltaa.mjs',        // the TAA jitter and reprojection matrix, as arithmetic
      'scripts/shapes/core-mat4.mjs',    // gl/core's matrix sums, bit for bit against the copies they replace
      'scripts/perf/baseline-schema.mjs', // each device baseline parses and names only routes that exist, as they are now
      'scripts/gl/core-lint.mjs',        // no new copy of what gl/core holds (ACES, matrices, shader compile), ratcheted per file
      'scripts/gl/shader-size.mjs',      // no big shader program grows past its budget after its includes are spliced in
      'scripts/gl/shader-inline.mjs',    // the costly functions of the city's and the rooms' shaders are pasted in once, not at every call (what a cold compile costs)
      'scripts/gl/solids-split.mjs',     // a vehicle's faces go to the vehicles' program and everything else to the world's, or they draw as plain paint
      'scripts/gl/detail-smoke.mjs',     // the material detail's layers tile and keep their mean; every GLASS family has a row
      'scripts/gl/night-sky-smoke.mjs',  // the night over a lit city keeps the measured order, and its sky meets the horizon the fog fades into
      'scripts/gl/cloud-bank-smoke.mjs', // the far cloud bank's light, weather and wrap hold at every hour, and the near deck's two noises share a histogram
      'scripts/gl/occ-turn.mjs',         // an occlusion answer held through a turn hides nothing past its own screen edge
      'scripts/gl/blackdamp-smoke.mjs',  // Blackdamp's rooms build and bake with no NaN, under the vertices a room can arrive in; its engine, reels and pens move
      'scripts/shapes/gllampshadow.mjs', // which lamps get a shadow map, and where each looks
      'scripts/shapes/anchored.mjs',
      'scripts/shapes/buried.mjs',       // no window, balcony or fire escape left inside the building's own mass
      'scripts/shapes/lidless.mjs',
      'scripts/shapes/tilefit.mjs',
      'scripts/shapes/airfield.mjs',
      'scripts/shapes/glresidue.mjs',
      'scripts/shapes/power.mjs',
      'scripts/shapes/worldresidue.mjs',
      'scripts/shapes/campwall.mjs',     // no part of a camp on a Curtain tile stands in the field
      'scripts/shapes/campcache.mjs',    // a cached camp draws what a live one draws
      'scripts/shapes/fauna.mjs',
      'scripts/shapes/faunabudget.mjs',
      'scripts/shapes/faunabake.mjs',
      'scripts/shapes/itembake.mjs',     // every item recipe is valid, baked and draws
      'scripts/shapes/furniture.mjs',    // every Blender furniture model is valid, baked, imported the right way round and drawn in a room
      'scripts/shapes/murmurgpu.mjs',
      'scripts/shapes/birdseason.mjs',
      'scripts/shapes/birdrig.mjs',      // every close-up bird has a pose for all it can do, stands on the ground, and its day has no jumps
      'scripts/shapes/starlingfeed.mjs', // a feeding starling flock stays on clear ground, spaced out, with no jumps, and the shader has the same numbers
      'scripts/fish/smoke.mjs',          // fish.js is pure, every catch is raw_fish, schools swim true and every marina has fish
      'scripts/fish/sonar-smoke.mjs',    // every mark on the sounder is a fish the server would bite on, and it never names one
      'scripts/fish/fight-sim.mjs',      // the reel's fight, played by a simulated angler: an easy fish is easy and a sturgeon isn't
      'scripts/flight/skydive-smoke.mjs', // the fall and the parachute, held to published speeds, and the map they're drawn on
      'scripts/fight/beat-sim.mjs',      // the order of blows (fight-beat.js): you then them, never together, never two of theirs in a row
      'scripts/shapes/perch.mjs',
      'scripts/shapes/skyline.mjs',
      'scripts/shapes/falcondive.mjs',
      'scripts/shapes/sky-traffic.mjs',
      'scripts/shapes/street-traffic.mjs',   // street cars: fresh bake, on streets, pure, slower at the zebra, on their own half
      'scripts/shapes/cars-live.mjs',   // a car's hull, lamps and shadow move on every frame the street's worker draws, not at the build's rate
      'scripts/shapes/boarddepth.mjs',
      'scripts/shapes/puddle.mjs',
      'scripts/shapes/roadpaint.mjs',
      'scripts/shapes/lamptone.mjs',
      'scripts/shapes/street-gait.mjs',   // people on the pavement walk at a pace or stand: no slow motion, nobody frozen mid-step
      'scripts/shapes/street-kit.mjs',   // Coldwater Streets: the lane, walkways and bollards at the brief's numbers
      'scripts/shapes/kit-coplanar.mjs',   // the street kit's bridges: no two faces z-fight in one plane
      'scripts/shapes/street-systems.mjs',   // Coldwater Streets: the strip, the kiosk and the room text keep the doc's decisions
      'scripts/shapes/lamppool.mjs',
      'scripts/shapes/lampground.mjs',      // one night for grass, road and walkway: the lamps' map, the city's dark, and every ground asking it
      'scripts/shapes/walltag.mjs',
      'scripts/shapes/tagfit.mjs',
      'scripts/shapes/glself.mjs',
      'scripts/shapes/glneighbour.mjs',
      'scripts/shapes/wind.mjs',
      'scripts/shapes/dust.mjs',      // dust on the wind: the gust summed and never the clock times it, none in a calm or through a room, devils far off, the dust strip's boards on the ground
      'scripts/shapes/snow.mjs',
      'scripts/shapes/footfall.mjs',
      'scripts/shapes/groundblend.mjs',      // where two natural grounds meet on the floor: the table, the plane, the shares and the switch
      'scripts/shapes/groundkit.mjs',      // the grass and stones on it, and a tree's shade: what grows where, no blade cut short, the switch
      'scripts/shapes/groundsun.mjs',      // a building's shadow on it: the sheet, the soft edge, the hulls or this, and a lawn with no hard line beside a street
      'scripts/shapes/rainbow.mjs',
      'scripts/shapes/trail.mjs',
      'scripts/shapes/glsl-smoke.mjs',
      'scripts/shapes/glopts.mjs',
      'scripts/shapes/glstream.mjs',
      'scripts/shapes/masscull.mjs',
      'scripts/shapes/duskbuild.mjs',
      'scripts/shapes/dprsize.mjs',
      'scripts/shapes/floorcam.mjs',
      'scripts/shapes/nearfit.mjs',
      'scripts/shapes/ownship.mjs',
      'scripts/shapes/shell.mjs',
      'scripts/shapes/cockpit-mule.mjs',
      'scripts/shapes/cockpit-leviathan.mjs',
      'scripts/shapes/cockpit-reaper.mjs',
      'scripts/shapes/cockpit-shrike.mjs',
      'scripts/shapes/cockpit-locust.mjs',
      'scripts/shapes/cockpit-grasshopper.mjs',
      'scripts/shapes/cockpit-mayfly.mjs',
      'scripts/shapes/cockpit-dragonfly.mjs',
      'scripts/shapes/cockpit-dragonfly-2076.mjs',
      'scripts/shapes/cockpit-merlin.mjs',
      'scripts/shapes/cockpit-hornet.mjs',
      'scripts/shapes/cockpit-wolverine.mjs',
      'scripts/shapes/cockpit-regent.mjs',
      'scripts/shapes/cockpit-mule-2076.mjs',
      'scripts/shapes/cockpit-mayfly-2076.mjs',
      'scripts/shapes/cockpit-grasshopper-2076.mjs',
      'scripts/shapes/cockpit-locust-2076.mjs',
      'scripts/shapes/cockpit-leviathan-2076.mjs',
      'scripts/shapes/cockpit-shrike-2076.mjs',
      'scripts/shapes/cockpit-viper-2076.mjs',
      'scripts/shapes/cockpit-reaper-2076.mjs',
      'scripts/shapes/cockpit-carcass-2076.mjs',
      'scripts/shapes/cockpit-drake-2076.mjs',
      'scripts/shapes/cockpit-courier-2076.mjs',
      'scripts/shapes/cockpit-drayman-2076.mjs',
      'scripts/shapes/cockpit-barrow-2076.mjs',
      'scripts/shapes/cockpit-continental-2076.mjs',
      'scripts/shapes/landing-feel.mjs',       // ground effect from the deck, and the shadow height gauge
      'scripts/shapes/engine-split.mjs',       // a throttle per engine: the model and the cockpits
      'scripts/shapes/cockpit-viper.mjs',
      'scripts/shapes/cockpit-forward.mjs',    // every seat's forward view: no control off the frame, covered, overlapped or too small, ratcheted
      'scripts/shapes/cockpit-controls.mjs',   // every seat: each control does something, each label reads true
      'scripts/shapes/cabin-light.mjs',
      'scripts/shapes/cockpit-carcass.mjs',
      'scripts/shapes/bay.mjs',
      'scripts/shapes/hangar.mjs',
      'scripts/shapes/dockscene.mjs',
      'scripts/shapes/statue.mjs',
      'scripts/shapes/park.mjs',
      'scripts/shapes/park-trees.mjs',       // the park trees grown leaf by leaf: the same tree everywhere, bent from its pivots, swapped in near the eye
      'scripts/shapes/desert-plants.mjs',    // the Reach's cacti: each the size of its card, planted, inside its budget, and its species where they belong
      'scripts/shapes/groundcontact.mjs',
      'scripts/shapes/yacht.mjs',
      'scripts/shapes/ship-motion.mjs',      // the Echelon's sea trials, against the Amels 180 and IMO MSC.137(76)
      'scripts/shapes/ship-passage.mjs',     // and every passage round the real Basin, without touching it
      'scripts/shapes/chess3d-smoke.mjs',
      'scripts/shapes/room-chess-smoke.mjs',
      // one game each, side by side (see the file)
      'scripts/shapes/rink-smoke.mjs 37',
      'scripts/shapes/rink-smoke.mjs 289',
      'scripts/shapes/rink-puck.mjs',       // Cluster Puck's puck physics: no energy from nowhere, nothing through the iron or the twine; every shot struck live ends as the server called it; the blade meets the puck
      'scripts/shapes/rink-strike.mjs',     // Rinkside's punches land on the head they're thrown at, misses go past, blows knock and settle, a shove leaves the stick alone
      'scripts/shapes/rink-rules.mjs',      // Rinkside's linesman: offside with the tag-up, hybrid icing, the dots they go to
      'scripts/shapes/rink-onair.mjs',      // a game at the newest sim version, timed as it airs: every shot on its line, every putback finds the puck still at the net
      'scripts/shapes/rink-delayed.mjs',     // sim v9's delayed penalty end to end, and the calls' graphics: the arm, PP and SH named, the box, the lower thirds
      'scripts/shapes/rink-emptynet.mjs',    // sim v12's empty net: no save, freeze or save's rebound with nobody in it, the goalies back each period, and the booth's lines on a miss
      'scripts/shapes/arena-smoke.mjs',      // GLASS 2 rink: matrices match the 2-D camera, meshes and heads sound, ice tiles listed
      'scripts/shapes/kitchen-smoke.mjs',    // the Kitchen Stage: the matter table whole, the knife's pieces and evenness, every food, vessel and hob mesh sound
      'scripts/client/microwave-smoke.mjs',  // the Stage's microwave: the keypad's arithmetic, the START sequence's beats (one jab, one command), the lettering
      'scripts/shapes/gameday-smoke.mjs',    // Deadball's 2-D Gameday: real games, every play lands, the runners end where the sim left them
      'scripts/shapes/parkclock-smoke.mjs',  // Deadball's park clock: four seasons as they air, every pitch timed in its line's hold, the fit measured on both pitch draws
      'scripts/shapes/ballpark-smoke.mjs',   // Deadball's 3-D park: the park from venue data, the shots' matrices against the pinhole, the board, the 2-D fallback
      'scripts/shapes/cityscape-smoke.mjs',  // the city round it: the set composed from the content tree's skyline, every building placed and shaped, the streets from their arms
      'scripts/lite/smoke.mjs',              // GLASS Lite: the baked city (client/game/assets/lite/) is what the arms draw now; re-run npm run lite:bake after editing an arm
      'scripts/shapes/far-plumes.mjs',       // a stack's smoke where its arm doesn't run (the Lite bake, the far ring, hidden behind the fronts): the bake and farPlumesOf agree
      'scripts/map/floorplan-smoke.mjs',     // the interior minimap's floor plans (client/game/assets/plan/floors.json) match content/; npm run floorplan:bake
      'scripts/map/plan-smoke.mjs',          // the aerial minimap's plan (client/game/assets/plan/) was baked from the Lite files in the tree; npm run plan:bake
      'scripts/perf/lite-retain.mjs',        // GLASS Lite's signs, lights and masts kept on the GPU draw what the same records draw sent plain, and keep emitTile's two promises
      'scripts/perf/retain-age-check.mjs',   // the kept groups' stores forget by the clock, so a slow builder doesn't hold half a minute of dead groups (RENDER_TUNE.retainMs)
      'scripts/perf/retain-reuse-check.mjs', // the solids' paged arena takes new groups into the gaps the old ones left and never copies what it keeps (RENDER_TUNE.retainReuse)
      'scripts/perf/retain-world-check.mjs', // a recentre leaves the solids' retained groups and the kept casters where their records are (retainWorld)
      'scripts/perf/sprite-inst.mjs',        // this frame's lights and strokes instanced and decals indexed reach the shader exactly as six vertices each did (SPRITE_TUNE/STROKE_TUNE.inst, DECAL_TUNE.idx)
      'scripts/perf/pano-keep-check.mjs',    // the step from a high room onto its balcony finds the city still on the GPU, and the frames inside don't draw it (RENDER_TUNE.panoKeep)
      'scripts/perf/split-check.mjs',        // a frame that only redraws draws the last build's records from the eye where it is, and builds past the guard (RENDER_TUNE.splitFrame, glass-120.md phase 5 step 3)
      'scripts/perf/hand-check.mjs',         // a drawing layer fed by a packing one through a clone calls GL as a straight layer does, upload and draw, over a Marrow walk (glass-120.md phase 5 step 5)
      'scripts/perf/guard-check.mjs',        // a build with the guard band culls nothing a redraw inside the band would see, fixed and following the eye, on Lite (RENDER_TUNE.splitGuard, glass-120.md phase 5 step 4)
      'scripts/shapes/anim-smoke.mjs',       // Deadball's players skinned: the rig's frames, four weights a vertex, every pose on the posed build's surface, the hands on the bat
      'scripts/shapes/figure-rig.mjs',       // Deadball's players as the close-up figure: every clip's joints and head land where the rig put them, no row mirrored, the budget, hair under the cap
      'scripts/shapes/rink-figure-rig.mjs',  // Cluster Puck's players as the close-up figure: a game and every action, the knees, ankles and elbows on the rig's, hands round the shaft, the arena's head, no row mirrored, no grip flicker
      'scripts/shapes/stalk-cables.mjs',     // the eye arms' cables: each along the top of its own arm and in its own lane to the neck port, touching nothing
      'scripts/shapes/hands.mjs',            // the close-up figure's hands: fingers fold at the mesh's joints at every scale, no shape tears the skin, the pinch meets, no grip inside what it holds, the hand's length
      'scripts/shapes/strike-ik.mjs',        // a fight's blows land: every attack clip's fist, palm or claw solved onto the target at the clip's contact, a gun put on it, an impact knocks the part hit and settles
      'scripts/shapes/glove-flex.mjs',       // a fielder's glove opens before a catch and shuts on it (diamond/glove-flex.js): at rest exactly as built, the heel on the hand
      // Deadball staged in 3-D: each pitch at its spot, every clip on the ball, every ball in play's gloves, throws and call at first, the line held to the landing (one game each, side by side)
      { run: 'scripts/shapes/diamond-smoke.mjs 16', budget: 90, why: '33 s of main-thread CPU alone (2026-11-05), past the 30 s that survives the slowest runner seen. The time is the animation solver (diamond/anim.js, rig.js) posing every body at each of 476,000 checks, which is what the gate tests, and the poses read world state that moves between checks, so they cannot be shared' },
      { run: 'scripts/shapes/diamond-smoke.mjs 41', budget: 90, why: 'The same animation solver cost as seed 16, a little more: 36 s of CPU alone (2026-10-19). Dropping the long-hold pass to every fourth at-bat saved 8%' },
      'scripts/shapes/mound-smoke.mjs',      // Deadball's trips to the mound (sim v5): the coach's visit and the manager's change staged, nobody jumping outside a cut, the battery home as the at-bat cuts in
      'scripts/shapes/final-smoke.mjs',      // Deadball's final: the champions' show, the searchlights, the dress, the gold graphics, the line-ups read and the pile
      'scripts/shapes/variety-smoke.mjs',    // Deadball's balls in play over a season: spray by handedness, every grade, every line pool reachable
      'scripts/shapes/bolt.mjs',
      'scripts/shapes/weatherfx-smoke.mjs',
      'scripts/shapes/drugfx-smoke.mjs',
      'scripts/shapes/altered-smoke.mjs',    // the drug effects over the 3-D view (gl/altered.js): every name reaches the shader, every drug shows, no strobe, reduced motion stills it
      'scripts/shapes/tripspace-smoke.mjs',  // the places a dissociative puts you (client/shared/trip-space.js): every one drawn, walkable out of, yours alone, and still with motion off
      'scripts/shapes/warp-smoke.mjs',       // furniture that changes while you're on something (room-warp.js): every shape, skin and stand-in, and two minutes of every mood
      'scripts/shapes/clouds.mjs',
      'scripts/shapes/rainceiling.mjs',
      'scripts/shapes/raincolumns.mjs',
      'scripts/shapes/moving.mjs',
      'scripts/shapes/pound-carousel.mjs',  // the vehicle pound's rotary car park: no cradle touches another or the frame, and every one gets its turn at the ramp
      'scripts/shapes/cfitheight.mjs',
      'scripts/shapes/padcatch.mjs',
      'scripts/shapes/roofpads.mjs',
      'scripts/shapes/medialot.mjs',
      'scripts/shapes/curtain.mjs',
      'scripts/shapes/curtainend.mjs',
      'scripts/shapes/curtainlockdown.mjs',
      'scripts/shapes/lockwall.mjs',
      'scripts/shapes/chaseclip.mjs',
      'scripts/shapes/dials.mjs',
      'scripts/shapes/glshadow.mjs',
      'scripts/shapes/textui-smoke.mjs',
    ],
  },
  {
    name: 'net',
    // The reconnect state machine in client/shared/ws.js.
    gates: [
      'scripts/net/ws-smoke.mjs',
    ],
  },
  {
    name: 'a11y',
    // Accessibility options, voice input, tablet and focus handling, Read Aloud.
    gates: [
      'scripts/a11y/smoke.mjs',
      'scripts/a11y/verb-smoke.mjs',
      'scripts/a11y/tablet-smoke.mjs',
      'scripts/a11y/focus-smoke.mjs',
      'scripts/client/adult-gate-smoke.mjs', // the 18+ warning: the age sum, and every sign-in message carries it and is refused without it
      'scripts/a11y/speech-smoke.mjs',
      'scripts/a11y/rung-sweep.mjs',      // every panel asks the Display Mode rung or says why not
      'scripts/a11y/hololock-odds.mjs',   // the log rung's hololock wins as often as the dice it replaced
    ],
  },
  {
    name: 'voice',
    // ORACLE.
    gates: [
      'scripts/voice/smoke.mjs',
      'scripts/voice/lts-smoke.mjs',      // the letter-to-sound trees load and say unknown words right
      'scripts/voice/accent-smoke.mjs',    // where the accents go: nucleus, given/new, minor breaks, compounds
      'scripts/voice/contour-smoke.mjs',   // what the accents sound like: nuclear fall, downstep, minor-break reset
      'scripts/voice/timing-smoke.mjs',    // segment durations against Klatt's rules; estimateDuration matches the schedule
      'scripts/voice/read-time-smoke.mjs', // the broadcast's guess at a line's length against speak(): a drift is silence on every show
      'scripts/voice/fm-smoke.mjs',
      'scripts/voice/formant-smoke.mjs',   // the formant controller: JS matches PyTorch, every phone covered, only F1-F3 move
      'scripts/voice/heads-smoke.mjs',     // the source and consonant controllers: the same checks, on their own tracks
      'scripts/voice/worklet-smoke.mjs',   // the worklet back end: track list, fallback, stability, formants; synthiness; tension and creak
      'scripts/voice/sibyl-smoke.mjs',     // SIBYL: never loads when off, who falls back to ORACLE, pieces in time, cancel, the voice file itself
      'scripts/voice/cast-sex.mjs',        // everybody who speaks has a sex on record, and no man's voice is up in a woman's register
      'scripts/voice/fitted-smoke.mjs',    // the fitted voice (data/voice/fitted-voice.json) still sounds like its speaker
    ],
  },
  {
    name: 'audio',
    // SIREN scenes (the sea, the boat, the murmuration), the CPhL and Deadball soundsets rendered,
    // and the mix and fidelity work in docs/proposals/siren-fidelity.md, one gate per step.
    gates: [
      'scripts/audio/sea-smoke.mjs',
      'scripts/audio/boat-smoke.mjs',
      'scripts/audio/murmur-smoke.mjs',
      'scripts/audio/hockey-smoke.mjs',
      { run: 'scripts/audio/deadball-smoke.mjs', budget: 90, why: '61 to 68 s of CPU alone (2026-11-25), 878 checks green: the limited Sound Detail tier, the default, now plays every sound including footsteps and the park, so each tier scene renders the full mix. Make it cheaper by sharing the scene renders between the tier checks' },
      'scripts/audio/footstep-smoke.mjs',  // your own steps on the street on foot, by surface and gait
      'scripts/audio/ambience-smoke.mjs',  // the zone beds (city, land, weather) and the sounds off the buildings round you
      'scripts/audio/mountain-smoke.mjs',  // Mount Cinder at rest and going off: by distance, off the clock, heard once
      'scripts/audio/horn-smoke.mjs',      // the cars' recorded horns: held loops with no click or throb, taps, doubles, one each
      'scripts/audio/bike-engine-smoke.mjs', // the hover bikes' recorded engines: loops, revs, gears, BOOST, and the ride rendered
      'scripts/audio/foot-gait-smoke.mjs',  // a step sounds as the drawn foot lands; how much of the street gets into a room
      'scripts/audio/pool-smoke.mjs',      // many sounds at once: loops kept, the budget, the outside path, frames, rooms by size
      'scripts/audio/limiter-smoke.mjs',   // 1: the master limiter, and nothing around it
      'scripts/audio/duck-smoke.mjs',      // 2: duck gains per bus, and duck()'s schedule
      'scripts/audio/speech-channels-smoke.mjs',  // 3: a typed command stops Read Aloud, not the TV
      'scripts/audio/tvmix-smoke.mjs',     // 4: the tv bus's voice and effects sub-gains
      'scripts/audio/noise-smoke.mjs',     // 5: stereo noise in three colours, offsets, width
      'scripts/audio/filter-smoke.mjs',    // 6: filter gain for peaking and shelf types
      'scripts/audio/space-smoke.mjs',     // 7: layer pan, cue send, named rooms, the ballpark
      'scripts/audio/distance-smoke.mjs',  // a cue from another room: distance, door vs open way, the source room's reverb
      'scripts/audio/spatial-smoke.mjs',   // a GLASS seat's 3D: a pass goes left to right and sharp to flat; the pose turns the panner
      'scripts/audio/tools-smoke.mjs',     // 8: the Audio tab round-trips a layer; Voice Lab saves a voice
      'scripts/audio/mods-smoke.mjs',      // layer.mods patches LFO/env/random sources into a layer's stages
      'scripts/audio/fx-smoke.mjs',        // the effect stages (sub, fold, ring, 24 dB, EQ, comp, phaser, chorus, two heads), mute, the seq mod, the probe
      'scripts/audio/rack-smoke.mjs',      // the Audio tab's Rack round-trips every row; its patches touch only mods
      'scripts/audio/tracker-smoke.mjs',   // a song's held notes, layered instruments and play-once; the KSAB-7 theme and its open
      'scripts/audio/loudness-smoke.mjs',  // every cue preset's LUFS and peak against its target; ratcheted by loudness-baseline.json
      'scripts/audio/modes-smoke.mjs',     // struck surfaces: metal rings longer than wood, peaks at the modes, as loud as the old path
      'scripts/audio/sfx-smoke.mjs',       // every preset and bed passes the critic; vary and rand density work
      'scripts/audio/room-sound-smoke.mjs',  // the view out of a room's cues pass the critic at their level; the bath is quieter than the balcony; stop stops
      'scripts/audio/works-sound-smoke.mjs',  // Blackdamp's engine, pens and lava sit under a voice; two strokes a turn; the rock keeps more with every doorway
      'scripts/audio/field-smoke.mjs',     // the CC0 field recordings: rows, licences, seamless loops, slices; a sample layer plays the recording or its stand-ins
      'scripts/audio/kitchen-sound-smoke.mjs', // the Kitchen Stage's cues pass the critic; the hob's state follows the pan and dial, never a clock
      'scripts/audio/sound-match-smoke.mjs', // the matcher reads a bell's carrier and ratio and fits it; the composed loops pass the critic
    ],
  },
  {
    name: 'ops',
    // The free-tier usage report.
    gates: [
      'scripts/ops/smoke.mjs',
    ],
  },
  {
    name: 'stale',
    serial: 'last',
    // Imports content if the local DB is behind git. Writes the DB, so it runs alone, last.
    gates: [
      'scripts/content/check-stale.mjs --import',
    ],
  },
];
