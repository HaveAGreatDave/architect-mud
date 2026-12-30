# Animation blending: inertialized switches, a layer stack, follow-through and stride warping

**Status: steps 1 to 12 built (step 2 without the mood additive, step 3 as arm follow-through, step 4 shortening only for hand-written gaits and both ways for captured ones, step 5 the blow taken, step 6 turning on the spot, step 7 sitting down and standing up without lying down, step 8 ways of sitting, step 9 ways of standing, step 10 how each person walks, step 11 club dancing, step 12 free hair and coats).**

The goal is movement that blends without seams and reads as a person (or a cat) with weight and a mood, without authoring more clips. Every step below works on the clips we already have, and every future clip inherits it.

## Where we are

- **Clips are procedural pose functions of a phase.** People: `actor3d.js`, `actor-moods.js`, `actor-moments.js`, `actor-gait.js`. They're evaluated on the CPU by `actorSkinAt`, `actorSkinBlend` and `actorSkinMix` (actor3d.js:4779-4852).
- **People switch clips with a crossfade.**
  - `gl/room-people.js` keeps a `fades` Map. A switch lasts `CLIP_FADE = 0.4` s, or 0.95 s for clips matching `SLOW_FADE`.
  - The weight is a smoothstep, and the two clips are mixed by `actorSkinMix`.
  - `motion-style.js` can keep the old clip running at its last phase velocity (`deadShare`). That's dead blending, one step short of inertialization.
  - Hands fade on their own over 0.3 s.
- **Cats crossfade too.** `FADE_S = 0.5` s in `gl/room-beasts.js`, through `mixDeep`. A switch that changes base, or goes into or out of `leap`, is instant: it pops.
- **Secondary motion is uneven.**
  - Cats run on `SecondOrder` springs (`client/shared/second-order.js`): head, look, ears, lean and so on, with the tail as its own spring chain.
  - People use hand-rolled springs for the arms, cloth and hair, and don't use `second-order.js` at all.
- **Walk phase already follows distance** (`body.walked / actorStrideM`), so feet don't slide at a steady speed. The stride length is fixed per clip, though. A slow walk takes the run's long steps slowly, and a speed change slides the feet while the fade runs.
- **Head look exists** (`lookAround`, a glance every 1.8 to 3.4 s plus mood offsets). It moves the head alone, with no eyes leading and no neck or spine following.
- **Breathing is baked into each idle clip** separately. There's no general additive-pose system.

## 1. Inertialized switches ✅

*Built 2026-12-09.* `client/shared/inertia.js` (`Inertializer`, `INERTIA.on`, `__inertia` in the console for an A/B). People: `figurePeople` in `gl/room-people.js` feeds every posed frame through it, by an `opt.post` hook that `actorSkinAt`, `actorSkinMix` and `actorSkinBlend` now call before skinning; a change of clip or of source (a host's mix or blend, a hand-keyed pose) is a change. The half-life is 0.35 of the old fade, which makes its fastest about the crossfade's fastest. With it on, the crossfade and dead blending aren't used; `motion-style.js`'s `dead` stays for `INERTIA.on = false`. Cats: `gl/room-beasts.js` inertializes any change within a carve, into and out of a leap included; a change to another carve still takes the staged get-up. Gate: `scripts/shapes/actor-blend.mjs`.

*Bollo, "Inertialization: High-Performance Animation Transitions in Gears of War", GDC 2018. Holden, "Dead Blending" and "Spring-It-On", theorangeduck.com.*

On a switch, evaluate only the new clip. At the switch, record per joint the offset between the old pose and the new pose, and the offset's velocity. Each frame, add the offset back, decayed toward zero by a critically damped spring (Holden's `decay_spring_damper_exact`, a closed form with no integration error). The figure keeps the old motion's momentum and settles into the new clip.

Why it beats the current fade:
- It evaluates one clip, not two, which halves the pose cost through a switch.
- Momentum carries over. A crossfade averages two poses, so a fast arm swing passing through a slow one slows down mid-swing and reads as mush.
- A switch can happen in the middle of another switch with no stacking: the offset already holds everything.

**Built as:**
- A new module, `client/shared/inertia.js`, that's pure and knows nothing about people or cats.
  - `inertia.capture(prevPose, prevVel, nextPose, nextVel)` records the offsets.
  - `inertia.apply(pose, dt, halfLife)` adds the decayed offsets.
  - Rotations are offset as quaternion differences, decayed in scaled-angle-axis form; positions and the root as vectors.
- Each pose carries its velocity, taken as the finite difference of the last two evaluated poses, which costs nothing extra.
- `room-people.js` keeps the `fades` Map's job (deciding *when* a switch happens and how slow it should be). `CLIP_FADE` and `SLOW_FADE` become half-lives.
- `actorSkinMix` stays, for the blends that are really mixes (`body.mix`, gait blends).
- Cats get it in `room-beasts.js`. This also fixes the instant pop between bases and into or out of `leap`, because inertialization needs no common base.
- `motion-style.js`'s dead blending stays only as the path for `INERTIA.on = false`.

**Gate:** `scripts/shapes/actor-blend.mjs` changes between 14 clips both ways and checks that no joint moves faster in a frame than 1.3 times what the old crossfade would have, that the pose is within 0.03 of the new clip 0.9 s on, and that nothing goes NaN. `actor-feet` still runs on the planted result.

## 2. The layer stack ✅

*Built 2026-12-09, for people.* `client/game/js/panels/actor-layers.js` (`LAYERS`, `__actorLayers` in the console), run in `figurePeople`'s `post` hook after the inertializer. What shipped differs from the plan below:

- **Upper body only.** `plant` runs inside each clip, so a layer after it can't be followed by it. Instead the layers touch only the spine, chest, neck and head. The legs hang off the pelvis, so a foot can't move. Weight shift onto the loaded foot stays the clip's job.
- **Lean** is on a `SecondOrder` (1.6 Hz, ζ 0.5, so it overshoots a little and settles). Speed comes from `body.walked` over time and the turn from the way the body faced last frame. The neck takes some of it back, so the head stays level.
- **Breath** is added on top of each idle's own breathing rather than replacing it: `puff` builds over about 10 s of running, decays over about 30 s, and adds a faster, deeper breath.
- **The look chain** is in `lookAround`: the chest turns on its own spring at a third of the head's rate and carries a quarter of the turn. The eyes make up part of what the head hasn't turned yet, so they arrive first.
- **Not built: the mood additive.** Moods are clips of their own (`actor-moods.js`) and the head's carriage from `expressions.js` already reaches `lookAround` as `att`. Turning moods into offsets from neutral is its own job.
- **Not built: cats.** Their springs already cover lean, look and ears; moving them onto this module is left for when it would change something.

Gate: `scripts/shapes/actor-layers.mjs`: off is off, no layer moves the pelvis, a leg or the root on any room clip, a run leans forward and a stop leans back and settles in 2 s, ten seconds' running leaves them puffing and thirty seconds' rest ends it, and standing still the drift stays under 0.03 rad.

A clip gives the motion. Layers on top give the character. Each layer reads the pose so far and adds to it, in a fixed order:

1. **Base clip**, inertialized (step 1).
2. **Mood additive.** A mood is stored as an offset from neutral (shoulders down and head low for tired, chest forward for angry), not a separate clip, so it adds to any walk, idle or moment.
   - The data comes from `actor-moods.js` taken as differences from neutral.
   - The weight comes from `expressions.js`, eased through a spring.
   - This gives one walk times N moods instead of N walks.
3. **Weight and lean.** The torso leans into acceleration and back on a stop, turns bank the spine, and the hips shift toward the loaded foot. It's driven by the body's real acceleration from the movement, not the clip. This makes the "natural poses" rule automatic: nobody stands straight up and down.
4. **Look-at chain.** The eyes go first, then the head, then the neck, then the upper spine, each on its own spring, slower down the chain and with a smaller share of the turn. `lookAround` stays as the thing that chooses *where* to look; this layer is *how* the body gets there. Target shares: eyes 100%, head 60%, neck 25%, chest 15%, clamped per joint.
5. **Breath and idle noise.**
   - One general breath layer (chest and shoulders rise, the head drifts a little) replaces breathing baked into each idle.
   - The rate goes up with exertion and with moods such as fear.
   - Low-frequency noise on head and hands is seeded from the person's id, as `npc-day.js` is, so everybody has their own rhythm, the same on every screen.
6. **Plant.** `plant` runs last, so nothing above can lift or slide a foot.

**Built as:**
- `client/game/js/panels/actor-layers.js`, called from `figurePeople` between `actorSkinAt` and `plant`.
- Every layer has a weight, and `0` gives back the pose untouched, as the comic-ink helpers do when off.
- The cat gets the same stack. Its springs for look, head, lean and ears already *are* layers 3 and 4, so those move into the shared shape.
- Phones run only layers 1, 4 and 6 if the profile says the CPU can't afford the rest.

## 3. Follow-through, anticipation and overlap ✅

*Built 2026-12-09, as the arms' follow-through and overlap.* The `follow` layer in `actor-layers.js` (`FOLLOW` holds the numbers) puts each arm joint on its own `SecondOrder`: the upper arm at 5 Hz, the forearm at 3.4 Hz, the hand at 2.4 Hz, all slightly under-damped. A gesture leads from the shoulder, and the hand trails, swings past and settles. No joint goes more than 0.35 rad off the clip. It's off while the hands hold on to something (a pole, a `reach`, an arm with a clip of its own). What wasn't built:

- **Anticipation** is already covered by the cartoon animation filter in `motion-style.js` (Comic on), which winds every upper-body move up the other way first. A per-move `anticipate` declaration can come if a move needs more than the filter gives.
- **Squash and stretch** needs an impact event on the figure (a landing, a hit), which room people don't have yet.
- **People's hand-rolled springs** (arms, cloth, hair) are still their own. Moving them onto `second-order.js` would change how they feel, so it's for a pass that can be watched.

The gate is the `follow` section of `scripts/shapes/actor-layers.mjs`: a held pose is the clip's, an arm's swing arrives upper arm first and hand last, the hand overshoots, it settles within a second, and no joint goes past the limit.

*Lasseter, "Principles of Traditional Animation Applied to 3D Computer Animation", SIGGRAPH 1987.*

These are generic modifiers in `actor-moments.js`, so a new move gets them by declaring a little data, not by animating them:

- **Anticipation:** a short counter-move before a big one (the arm draws back before a wave or a throw). A move declares `anticipate: { joint, amount, lead }`.
- **Follow-through:** the end of a limb overshoots and settles. Hands, the head on a hard stop, the cat's tail tip. Implemented as a `SecondOrder` with ζ below 1 on the end joints, driven by the clip's target.
- **Overlap:** parent joints lead and children lag. Shoulder, then elbow, then wrist, by a few frames each. This is the same spring with a higher `f` toward the root.
- **Squash and stretch, on impacts only:** a small scale pulse on landing and on taking a hit. It suits the comic look, and it's gated by `house-style.js`, so it's off when Comic is off.

People's hand-rolled springs (arms, cloth, hair) move onto `second-order.js`, so there's one spring in the game.

## 4. Stride warping ✅

*Built 2026-12-09, shortening only.* A ROOM gait's `pose` takes a stride scale (`sk`): the step is that much shorter and the swing foot lifts a little less. `dirRoot` solves the root at scales 0.05 apart and mixes between them, as it does for direction, so the planted foot stays planted. In `figurePeople`, `strideOf` sets the scale to the square root of the walker's speed over the gait's own pace (`actorWalkSpeed`), on a spring, and advances the phase a bit of distance at a time, so a change of step never jumps it.

What differs from the plan:

- **Shorter only (0.7 to 1).** Lengthened past the authored step, most gaits' legs run out of reach and the planted foot slides at heel strike: walkEasy at 1.15 slipped at half the walk's speed. A walker faster than the gait's pace steps quicker, as before. Longer steps would need the gait to lower the hips as the step grows, which is a change to each gait.
- **The limp and the run keep their stride** (`fixedStride`): the limp's warped clock slides at every scale, and the run has its own speed.
- **A captured gait warps both ways**, because its feet are footholds and not leg angles, and its planted feet are held through a change of clip ([mocap-clips.md](mocap-clips.md)).
- **Gait blending by speed** with hysteresis isn't built, apart from the captured walk going over to the faster one as it speeds up. Gaits are chosen by mood, age and habit (`gaitFor`), not by speed, apart from the run.

The gate is the stride sweep in `scripts/shapes/gaits.mjs`: every other gait at 0.7, 0.8 and 0.9 holds the authored walk's slip and skid limits, and its stride comes out at that share of the authored one.

The plan as first written:

*Delayen and others on Distance Matching and Stride Warping in UE5's animation work; the same idea as `actorStrideM` taken one step further.*

Today, phase follows distance over a **fixed** stride, so a speed below the clip's natural speed shows the same long steps taken slowly. People take shorter, quicker steps when they slow down.

- **Stride scales with speed:** `stride = baseStride · (v / vNatural)^0.5`, clamped to 0.7 to 1.25. Cadence picks up the rest.
  - The square root is close to measured human gait, in which step length and cadence both rise with speed (Grieve and Gear, 1966; Dean, 1965). It's tuned against the clip's own `solveRoot` stride.
  - Cats get the same scaling inside each gait.
- **Warping the pose:** the pelvis drops a little and the swing foot lifts less on a short stride. Foot targets scale along the direction of travel *before* `plant`, so `plant` still owns the knees.
- **Between gaits** (walk, brisk, run), the gait blend weight follows speed, with hysteresis so a walker at the threshold doesn't flicker. The switch itself is an inertialized step-1 switch timed to a foot contact.

**Gate:** `actor-feet` gains a speed sweep. Every walk clip plays at 0.6, 0.8, 1, 1.2 and 1.4 of its natural speed and still has to meet `SLIDE` and `FLOAT`.

## 5. A blow taken ✅

*Built 2026-12-22.* The spring impulse on the spine this proposal once left for later, as a layer: `react` in `actor-layers.js` (`LAYERS.react`, `REACT`, `reactAt`), run in the stack after breath and before the arms' follow-through, so the arms' own springs lag the knock as well.

- **What it reads.** A body's `impact`, in fight-strike.js's shape: `dir`, the blow's line in their own frame; `part`, where it landed; `k`, how hard; `tau`, seconds since. Nothing else, so it's a pure function of the blow and the clock and every screen draws the same knock.
- **How it moves.** For each kind of blow (head, torso, arm, leg) a short chain of `SecondOrder` springs is kicked once and run ahead to 1.6 s at 480 Hz, and the run is kept as a table (`reactTable`, 120 rows a second): the trunk, the chest after the trunk, the head and the arms after the chest. At `tau` the table is read and laid along the blow's line, so the spine, chest, neck and head give and come back and the arms swing after the chest. No joint goes past 0.8 rad, and the last 0.35 s fades to nothing.
  - A blow to the head snaps the neck and head back and turns the face away with it.
  - A gut punch folds the chest forward over the spine and throws the arms forward, then recovers.
  - A blow to an arm twists the chest and swings that arm back.
  - A blow to a leg drops the trunk toward it.
  - Sat down, everything is a little over half as big.
- **A heavy blow takes a step.** `hitStep` (actor3d.js, 1.5 s, played once) puts the back foot back to catch the weight, dips the pelvis and steps back up into the guard. Its feet are `plant`ed, and `actor-feet` lists it with the clips that lift a foot on purpose.
- **Where the blows come from.**
  - The server now sends `part` and `by` on `combat_incoming` (gameLoop.js, ai-behaviour.js). `freelookCombatBeat` keeps it on `s.fight.hit`, with how hard it was: the damage over your health, more for a crit or a heavy, less when it staggered you. Your own figure (`selfHitDir`) takes it for 1.6 s, and a heavy one plays `hitStep` on your close-up figure (`hdClip`) while your crowd body keeps `hitHard`. It comes from in front of you, since the server doesn't say where they stand, and an arm hit comes from that arm's side.
  - Your blow in a room fight (`owHits`) knocks the foe you hit along the line from your eye to them, `k` 1.5 for a crit and 1.3 for a power blow. A crit or power blow on somebody standing plays `hitStep`.
  - With the layer stack off, a body still gets the old knock after the look (`impactBones`), as the street does.

Measured in the Figure Lab at `k` 1: a blow to the face takes the neck and head back about 0.4 rad together at 0.08 s; a gut punch pitches the chest 0.33 rad forward and the spine 0.16 back, the arms reaching 0.29 rad at 0.33 s; a blow to the left arm twists the chest 0.2 rad and swings the arm 0.39. `hitStep` takes the right foot 0.24 m back and 5 cm up, the pelvis down about 6 cm, and its planted foot slides 3.5 cm/s.

Gate: the `react` section of `scripts/shapes/actor-layers.mjs`: for every part, the pelvis, the legs and the root are untouched, nothing is NaN or past twice `REACT.most`, the same blow gives the same pose; the face blow takes the head back, the gut punch folds, the arms follow within 0.8 s, a blow from the side rolls the head away from it, an arm hit twists the chest, it's over at `REACT.s`, and `react` 0 is off.

Not built: squash and stretch on the hit; a step to the side for a blow from the side (`hitStep` always steps back); blows between NPCs, who have no tape; the street's people, who keep `impactBones`.

## 6. Turning on the spot ✅

*Built 2026-12-24.* Somebody stood still who was asked to face another way used to swivel whole, like a turntable: the layout's facing went straight into the frame the body is stood in. Now `client/game/js/panels/actor-turn.js` turns them (`TURN`, `__turn` in the console), run by `figurePeople` for anybody standing, so rooms, the street's close-ups and the Figure Lab all get it.

- **Up to 35° off their feet**, only the upper body turns: the spine, chest and neck share it and the feet stay put. If that's still more than 14° after a few seconds (2.2 to 4.4, by their id), the feet shuffle round after all.
- **Past 35° the feet step round.** The foot on the side they're turning to leads. No foot goes more than 70° ahead of the other, so up to 70° is two steps, up to 140° three and a half turn four. Each step is lifted, carried and planted; the hips face halfway between the feet, go over the foot that's down, and dip a centimetre.
- **The chest leads.** It's sprung to the new facing at once and held to 58° off the hips, so through a long turn the shoulders are round before the feet are.
- **Walking**, the heading follows the path on a short spring, so a corner is turned through in about 0.4 s and not snapped. Stopping, they stand for half a second and then turn to face.
- **It's the clock's.** The steps are a list of times made when the change is seen, and the springs are closed forms read at the frame's time, so a frame rate changes nothing and a body drawn twice in a frame gets one answer. Asked again part-way round, the foot in the air finishes its step and the rest are planned again from there.

How it's laid on: `turnNow` gives the way the hips face, which becomes the body's `yaw` for everything after it (hands on a bar, a reach, a blow all go off the body as drawn). `actorTurnFeet` (actor3d.js) then puts each foot where it would be had the whole body turned by that foot's own share, through `replant`'s new `spins`, after the foot lock. The pose isn't held on twos while a foot is in the air.

Who doesn't get it: anybody sat or lying, on air (a script turns them), at a pole, knocked flying or posed by hand, and your own body, whose legs already come round by `selfLegs` (freelook-view.js). A host opts a body out with `turn: false`.

Measured in the gate: a 120° turn is three steps in 1.6 s, a planted foot slides 12 mm/s at most against the 120 allowed, and the hips move under 11 mm a frame.

Gate: `scripts/shapes/actor-turn.mjs`. The step counts by size, both ways, on four clips; no slide, both feet never off the floor, none through it; the hips, chest and feet end where asked and the pose is the clip's own again; asked again part-way; followed a little at a time; the same at 30 frames a second and drawn twice; a walker's corner, and a stop before the turn.

Not built: a pivot on the ball of the foot for a quick half turn (it's always steps); the feet of somebody on air; a captured step-turn for the hips' sway (100STYLE's `Neutral_TR1` is on disk in `tools/mocap/in/`).

## 7. Sitting down and standing up ✅

*Built 2026-12-24.* A change between standing and sitting was an inertialized switch at the seat: the body slid into the chair. `client/game/js/panels/actor-seat.js` (`SEAT`, `__seat`) makes it a move, and `oneworld-people.js` plays it when somebody's posture changes.

- **It's a move laid on the seated pose, not a clip.** `actorSeatMove(P, p)` takes whatever they're sat as and gives the pose `p` of the way from stood in front of the seat (0) to sat (1, the pose exactly as it went in). So it ends in their own way of sitting, on any seat.
- **The feet are planted all the way.** Stood, they're where the standing body had them (`seatMove.feetOf`, taken at the change). Sat, they're where the seated pose has them, solved by `replant`, so they stay there however the hips move. Between the two each foot takes one small step, carried along a line from one place to the other.
- **The hips go one way**, from over the feet to the seat, back first and then down, never higher than the legs reach. Sitting takes 2.0 s and standing 1.9.
- **The trunk leans over the feet** through the middle of it (38° at most, from the hips, the back and the chest, the head kept up) and rocks back as they land. Getting up, the lean comes first.
- **The arms** hang stood, go to the thighs through the middle, and end where the seated pose has them.
- **In a room** (`settleOf`): told they're sat, somebody walks round the furniture to the floor in front of the seat (`standBy`: the backs of their legs at the piece's front edge, so 0.36 m out from a chair's spot and more from a deep sofa's), turns their back to it with their feet (`square`), and sits. Told they're up, they stand up first; a route the server gave them waits until they're on their feet and starts from in front of the seat.

Three things had to change in `figurePeople` for one body to cross from a frame stood on the floor to the seat's frame:

- **`reframe`.** The inertializer's last pose is said again in the new frame when a body goes between standing and the move, so the change is eased from where they are and not from the seat's origin.
- **The build.** A seated body's longer legs fold where a standing one's lift the hips (figure-proportion.js), so through the move the two builds are mixed by how far sat they are, and the height's pivot goes from the floor to the seat with it.
- **Heights.** The move's pose keeps its heights off the floor until the very end, as a standing clip does. The foot lock reads them, and with a seated clip's own datum it took the feet for 5 cm through the floor and dropped the hips.

Gate: `scripts/shapes/actor-seat.mjs`. Sat is the seated pose to the last bit and stood matches a standing idle; the hips never go the other way by more than 12 mm; a foot on the floor doesn't slide; each foot leaves it once; then the same through `figurePeople` for a man and a woman, and through a room from "told to sit" to "stood where they were told".

**A chair at a table** (built 2026-12-29, [room-chairs.js](../../client/game/js/panels/room-chairs.js), `CHAIR`, `__chair`). A chair pulled up to a table has no floor in front of it to stand on, so they walk up beside its back, take hold of it, draw it out (0.95 s), step round into the gap, sit, and hitch it in under them with a hand on the table's edge (1.35 s). Getting up is the same backwards, and they put the chair back.

- `chairPlan` says how far the chair comes out (0.2 to 0.5 m), where they stand and which side they go round. It's null for a stool, a bench, a sofa, a chair with nothing tall in front of it, and one with no room behind it, and they sit down as they did before.
- The chair is moved in the shader ([gl/slide-glsl.js](../../client/game/js/panels/gl/slide-glsl.js)), never by building the room again, and the server knows nothing about it. `chairRows` gives each chair's shift for the frame, off the clock.
- **One body at a time.** A chess player is drawn as the close-up figure, and until 2026-12-29 the crowd's copy of them, or the walk they were on, was still being drawn too, so John Akerson sat down as two people. A walk in progress now keeps somebody out of the seated and lying lists, and a room's people are dropped from the crowd in the same frame they're drawn close up.

**A bar stool** (built 2026-12-29, [room-stools.js](../../client/game/js/panels/room-stools.js) and [actor-stool.js](../../client/game/js/panels/actor-stool.js), `STOOL`, `__stool`). The bar is where a chair's sitter would stand, so they walk to beside the stool, put their back to it, sit up onto it, and swivel round to the bar with a hand on its edge. Getting off is the same backwards. Every stool in the game has somewhere to get on from.

- `stoolPlan` picks where they stand: 70° to 180° round from the way the seat faces, the nearest clear floor to where they came from, and not in the next stool or somebody else. It's null when the stool is boxed in, and then they're just sat on it. With nothing in front (an artist's stool) they get on from in front and there's no swivel.
- Sat, one foot is flat on the floor and the other's heel is on the ring with its knee out to the side (`STOOL_SITS`: three ways, two a person). The closer the bar, the further out the knees, and more for long legs. In a close row everybody hooks the same foot, so neighbours' knees don't meet.
- The body's frame stays on the floor (its `lift` is taken off again), because a foot is on it. A host with no layout to read the stool off passes `stool` on the body, as `owSit` does for your own.
- On the swivel the foot on the floor is held where it is and steps round after the seat (`spinAt`). It's the only foot down, so while it's up the pose has to say so (`spunAir`), or the whole body sinks by as much.

Gates: `scripts/shapes/room-stools.mjs` (the parts in order, one foot down and one on the ring, knees out of the bar, no slide), `scripts/shapes/room-chairs.mjs` (the hand on the chair, the feet planted, no jumps, and told the other thing at any point in it) and `scripts/client/one-body.mjs` (a person in a room is drawn once at every frame).

Not built:

- **A coffee table close to a sofa.** Anything 0.5 m high or less doesn't count as in the way, so they stand in front of the sofa with their shins in the table's edge for the couple of seconds it takes. Unit 4B's tray table is 8 cm from its sofa, and seated feet were already in it.
- **A raised seat that isn't a stool** (a tattoo chair, the resurfacer) is climbed onto, but roughly: the feet leave the floor as the legs fold, and the gate is looser for it.
- **Lying down and getting up.** A lying body is stood in another frame altogether (its up runs along the bed), so this needs the same re-framing with a quarter turn in it. Still an inertialized switch.
- **Hands on the chair's arms** on the way down. The arms go to the thighs; the armrest contact (gl/room-touch.js) starts once they're sat.
- **Your own sit.** You're the camera, and `owSit` puts your eye on the seat at once.
- **A captured trunk.** Written by hand because seat heights and footholds vary and the feet have to stay put. A CMU take of sitting down and standing up could supply the trunk and arms over these legs, as the captured idles do. It needs a download, so ask David first with the files and sizes.

## 8. Ways of sitting ✅

*Built 2026-12-24.* The seated idles rolled a new clip every ten seconds, legs and all, so nobody kept a way of sitting, the feet slid between leg sets, and the hips rode up to 9 cm up and down in the chair (a seated body is stood on its lowest sole, and each leg set put that somewhere else).

An attitude (`ATTITUDES` in actor-seat.js) is how somebody's sat: the legs, how the hips are turned and tipped, how far back or forward the trunk is and which way it leans, and for some an arm's own place. It's laid on whatever seated clip is playing by `actorSitAttitude`, so the clip keeps its arms and head (a phone, a drink, a yawn) and what they're doing changes without how they're sat changing.

| Attitude | What it is | Where |
|---|---|---|
| settled | sat back a little, one foot out and the other drawn back | anywhere |
| crossed | one knee over the other, tipped onto the hip under it | not at a table; mostly women |
| four | an ankle up on the other knee, the knee out to the side | not at a table; mostly men |
| slump | slid down onto one side, the legs out long and apart | a sofa or an armchair |
| forward | on the elbows, the feet apart and one back | anywhere |
| along | turned along the seat, an arm on its back, one foot drawn in | a sofa or an armchair |
| tucked | upright, the feet back under the seat and crossed | anywhere |
| ankles | back in the seat, the legs out, one ankle over the other | not at a table |

- **Three a person**, off their id, the seat and their sex (`sitAttitude`), each either way round. They keep one for 140 to 340 seconds, then shift to the next over a couple of seconds, never the same one twice running. It's a function of the id and the clock everybody shares.
- **Nobody in a room sits like anybody else** where it can be helped (`attitudesOf` in room-people.js): taken in the order of their ids, somebody whose attitude is already taken gets their next, then any other the seat allows.
- **The hips stay level.** Every attitude's feet are stood on the floor under hips at the plain seat's height, so a shift doesn't lift or sink them. A leg that's crossed over is the one thing in the air.
- **A host asks for it** with `attitude: true` on a seated body (rooms do, and the Figure Lab), or gives one (`{ name, side }`). The stands' fans, the Zamboni's driver and anybody on air are left as they were.
- **Not on a clip whose legs are the point**: driving, the floor, a bar stool, out cold, a fright (`NO_ATTITUDE`).

The Figure Lab has a `sat` list for it (by person, square, or each attitude either way) and a `sit down, get up` loop.

Gate: the attitude half of `scripts/shapes/actor-seat.mjs`. Three a person at most and no shift sooner than 140 s; a table only gets the three that keep both knees under it; every attitude, either way, for a man and a woman on three clips has its hips within 8 mm of the plain seat's and its feet on the floor; the legs aren't mirror images; four in a row share no pose, nor a pose and its mirror.

Not built: lying attitudes (somebody lying still plays the lying idles as they were); an arm along the back of a chair that has no back to rest it on isn't checked against the furniture; the foot and thigh of a crossed leg aren't kept out of each other by anything but the numbers.

## 9. Ways of standing ✅

*Built 2026-12-28.* Every standing clip was drawn on one stance: the same two footholds, the weight on the right leg, the hips dropped the same 3.5 degrees. A clip moved the arms and the head, and the body under them never changed. Both knees were a little bent as well, because `plant` lets the hips down 7 mm when two legs share the weight, and on a straight leg that's 13 degrees of knee. People looked braced.

A stance (`STANCES` in `client/game/js/panels/actor-stand.js`) is laid on whatever standing clip is playing by `actorStand`, as a way of sitting is. The clip keeps its arms and head, and hands on the hips or in the pockets move with the hips.

| Stance | What it is | Who |
|---|---|---|
| easy | about even, one foot a little ahead | anybody |
| wide | the feet planted apart | mostly men |
| ahead | a foot half a step ahead, the weight back | anybody |
| hip | over on one leg with that hip out, the other leg out in front with its knee soft, the shoulders tipped against the hips | mostly women |
| knee | over on one leg with the feet close, the other knee turned in | women |

The numbers are measured ones. The papers are in the [bibliography](../reference/bibliography.md).

- **People stand about even or right over on one leg**, with 87% of the weight on it. Women spend 37% of the time on one leg and men 14%. Ours come out at 39% and 14%.
- **The heels are 17 cm apart and the feet 14 degrees open**, and people vary a lot. Ours average 18 cm and 15 degrees.
- **They change legs every 199 seconds or so**, and fidget about every 49. Each person holds a stance for 90 to 310 seconds, by their id, and shuffles into the next over three seconds: over onto one foot, the other moved, over onto that, the first moved.
- **The leg they're on is straight**, within about 5 degrees.
- **Three a person**, off their id and sex, on the other leg each time. It's a function of the id and the clock everybody shares.
- **A host asks for it** with `attitude: true` on a standing body. Rooms and the street's close-up people do, you included. It isn't used at a job, at a bar or a wall, with something held or aimed, on a blow, or on a clip whose legs are the point (`STAND_CLIPS` lists the ones it goes under). A clip that only shifted the weight is played as a quieter one (`STEADY`).

The base idle under some 200 other clips has a straighter leg too, and hips over the middle of the foot. The street's far crowd is still drawn on that one stance.

The Figure Lab has a `stood` list for it. `__stand.on = false` in the console turns it off.

Gate: `scripts/shapes/actor-stand.mjs`. The shares, the feet and the hold are held to the measurements. Under each of 165 clips, in every stance either way round, the leg they're on is straight, both soles are on the floor, the hips and the shoulders tip opposite ways, the head is over the feet and a hand on the hip stays there. Changing over, no planted foot slides and the hips don't lurch.

## 10. How each person walks ✅

A captured gait is several cycles averaged and its two sides evened, so what's left is nobody's walk in particular. Everybody in the ordinary walk swung their arms the same 18 degrees and took one step for ever.

`actor-gait-style.js` gives a person a style: a few numbers off their id, their sex, weight and age. It says how far the hips drop and turn, how the shoulders go against them, how far each arm swings (the left a little more on average), how wide and how turned out the feet are, and how much they lean. It's laid on the gait before the legs are solved, so a planted foot is still planted. The ranges are measured ones ([bibliography](../reference/bibliography.md#motion)). The named gaits with no capture of their own (Stroll, Poise, Timid and the rest) are styles too, laid under the person's own.

No step is the last one again. Each stride's length and each part of the style wander by a few percent, slowly, so a long step is followed by long ones. `strideWander` takes no id: your footsteps are worked out from the same distance under another one, and have to land with the drawn foot. A clip posed with no stride count (`at`) doesn't wander, so it still meets itself where it loops.

Measured over fifty people:

| | Average | Spread (standard deviation) |
|---|---|---|
| Arm swing | 33.5° | 10.6° |
| Hip drop, side to side | 8.4° | 1.3° |
| Hip turn | 9.4° | 1.6° |
| Width between the feet | 7.8 cm | 1.2 cm |

The walk under it was baked again on the same day, with straighter knees: [mocap-clips.md](mocap-clips.md) step 8. `__gaitStyle.on = false` in the console turns the styles off.

Gate: `scripts/shapes/gait-style.mjs`.

## 11. Club dancing ✅

Half of the Cherry Pit's floor list never lifted a foot, carried the hips 3 to 10 cm a second, and played each clip four times running. `actor-club.js` is dancing built from parts, put together differently by everybody who dances:

- **Steps.** Eleven of them, each a list of where a foot lands, on which beat, and how much weight it takes. The legs are solved to that by `plant`.
- **The body at its own speeds.** The knees bounce once a beat, the arms go over two and the whole body over four. The hips go over the holding foot first, then the chest, then the head.
- **Arms** in phrases of eight beats, out of a dancer's own few, never the same size left and right.
- **A dancer** (`dancerKept` in gl/room-people.js): which side leads, how deep, how big and how loose, off the id.

There are 13 clips. The floor, the pole and the punters' lists play them. Clips that stood still, or were there for show and not for dancing, came out of the ordinary lists (`squeeze`, `wiggle`, `shimmy`, `dropLow`, `hipCircle`, `kneelRoll` off the floor, `wiggle` and `squeeze` at the pole). The `Hot` lists weren't touched.

The hips now cover 17 to 50 cm a second and a planted foot slips under 2. Of 45 pairs of dancers told the same step, 3 look alike.

**The stand-in dances too.** Until somebody's close-up figure is built, the street's plain body stands in for them, and it's all you see of somebody in the next room. Dancers stood still on it. They now play `crowdDance`, one of the club's steps baked into the street's clips, each from a beat of their own. ⚠ That bake is a texture one row to a frame and WebGL2 only promises 2048 rows. It's at 1948.

Gate: `scripts/shapes/club-dance.mjs`.

## 12. Hair and coats thrown by the body ✅

Long hair swung only to a run, and a coat's hem didn't know its wearer had turned. In a room and on the street, everybody but you now has hair hung on a looser spring from the back of the head (`HAIR_FREE`, `HAIR_LINKS_FREE` in gl/room-people.js), thrown by whatever the head does. A coat or a skirt is left behind by a turn and swings past after it (`spinOf`). The springs are 0.4 to 0.6 of critical, so they overshoot once and settle.

Your own body keeps the old springs, since it turns with the camera and the mouse would throw it about.

| | Hair tip moves | Hem moves |
|---|---|---|
| Standing | 1.7 cm | 0.7 cm |
| Walking | 10.6 cm | 28.5 cm |
| A turn on the spot | 8.7 cm | 27.5 cm |
| Dancing | 20.5 cm | 36.1 cm |

Gate: `scripts/shapes/hair-cloth.mjs`.

## Order and cost

| Step | Touches | CPU per figure | Depends on |
|---|---|---|---|
| 1 Inertialization | `inertia.js`, `room-people.js`, `room-beasts.js` | less than now through a switch | nothing |
| 2 Layer stack | `actor-layers.js`, `figurePeople`, cat springs | about one extra skeleton pass | 1, for clean moods |
| 3 Follow-through | `actor-moments.js`, spring moves | small, end joints only | 2 |
| 4 Stride warping | `actor-gait.js`, `actorStrideM`, `plant` targets | negligible | 1 |
| 6 Turning | `actor-turn.js`, `replant`, `figurePeople` | one leg solve while a foot's turned | 1 |
| 7 Sitting down, standing up | `actor-seat.js`, `figurePeople`, `oneworld-people.js` | three leg solves, during the move only | 1, 6 |
| 8 Ways of sitting | `actor-seat.js`, `figurePeople` | one leg solve a seated pose | 1 |
| 10 to 12 Walks, dancing, hair and coats | `actor-gait-style.js`, `actor-club.js`, `figurePeople` | 2 to 4% on a person, 19% (0.08 ms) on a dancer | 1, 3 |

Compare two copies of the tree with `node scripts/perf/peoplecost.mjs --against <dir>`. It plays both in one process a frame about, because two runs one after the other differ by half on a busy machine.

Steps 1 and 4 are independent of 2 and 3, and can land in either order.

## Not in this proposal

- **Motion matching** (Clavet, GDC 2016; Holden et al., "Learned Motion Matching", SIGGRAPH 2020). It needs a motion database we don't have. 100STYLE (CC BY 4.0) is the candidate source. It comes after this, and only if street walking still looks canned. The first captured clips from it, a walk and two idles played as ordinary clips under every step here, are [mocap-clips.md](mocap-clips.md).
- **Ragdoll hit reactions.** A blow is a spring layer (step 5), not a physics body. Somebody knocked flying is street-ragdoll.js, which brings its own bones.

## Rules

- Nothing in a layer decides anything. Animation stays a pure function of the clip, the clock, the id and the movement that already happened, like `npc-day.js` and `cat-life.js`.
- No layer special-cases a person or a cat.
- `plant` always runs last.
- A body's `yaw` is the way its hips face as drawn (step 6), not always the facing it was asked for. Place things off the body from `figurePeople`'s own frame, not from the layout's.
- A seated pose's heights are off its own lowest sole, a standing one's off the floor. Anything that reads a height across the two (the foot lock) needs them in one datum (step 7).
