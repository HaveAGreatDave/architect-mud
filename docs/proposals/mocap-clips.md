# Motion-captured clips

**Status: phase 1 built (one walk and two idles from 100STYLE, behind a switch that's off); the rest is design.**

Every clip a person plays is a hand-written pose function of a phase (actor3d.js, actor-moods.js, actor-moments.js, actor-gait.js). The layers on top of them ([animation-blending.md](animation-blending.md): the inertializer, the layer stack, follow-through, stride warping, `plant`) are good, and what limits how real people look is the clips underneath. A person's real weight shifts, the way the chest turns against the hips and the small asymmetries are hard to write by hand and come free in a capture. So this replaces the clips with captured ones, a few at a time, starting with the commonest: standing and walking.

The look doesn't change. A captured clip is drawn by the same figure in the same comic manner. Realism here means anatomy, weight, posture and motion, not the picture.

## What's built

- **[scripts/mocap/bvh.mjs](../../scripts/mocap/bvh.mjs)** reads a BVH file and poses it: each joint's world turn and place, frame by frame.
- **[scripts/mocap/bake.mjs](../../scripts/mocap/bake.mjs)** retargets BVH onto the figure's skeleton (figure.js `FIGURE_BONES`) and writes **[client/game/js/panels/mocap-clips.js](../../client/game/js/panels/mocap-clips.js)**, about 41 KB for three clips. `node scripts/mocap/bake.mjs --report` prints what it measured.
- **[client/game/js/panels/actor-mocap.js](../../client/game/js/panels/actor-mocap.js)** turns the baked clips into ROOM clips and holds the switch. actor3d.js registers them beside the hand-written ones.
- **Three clips**, all from 100STYLE's Neutral style:
  - `walkMocap`: one cycle of Neutral_FW, from 64.58 s to 66.02 s, the straightest cycle in the file.
  - `idleMocap` and `idleMocapB`: ten seconds each of Neutral_ID, from 9 s and from 17 s.
- **The switch**, off by default. `__mocap(true)` in the console, or `actorMocap(true)` from actor3d.js, swaps the captured clips in: every idle list's plain `idle` becomes the two captured idles at half its weight each, and anybody whose walk is the ordinary one (gaitFor's `walkEasy`) walks `walkMocap`. Off puts the lists back exactly. The other gaits and the hand-written idle fidgets (`idleShift`, `idleLook` and the rest) are untouched either way.
- **The Figure Lab** (`/figure-lab.html` in the Modelshop) has a `mocap` box for the switch and a `vs` list: every other person is the one before them again, playing that clip instead, so a hand-written clip and its capture stand side by side. `doing: walkEasy` with `vs: walkMocap`, or `idle` with `idleMocap`.

## The pipeline

### Sources

The source files are never committed. They go in `tools/mocap/in/`, which is git-ignored, and the bake reads them from there. Only the bake is committed. Before a new file is downloaded, David is asked in chat with its name, URL and size.

| Dataset | Licence | Use |
|---|---|---|
| [100STYLE](https://www.ianxmason.com/100style/) (Ian Mason) | CC BY 4.0: commercial use and changes allowed, with credit | Used. 100 walking styles, each with idle, forward, backward and sideways walks and runs, and transitions. Xsens, 60 fps, 28 joints. Each file downloads on its own (about 1.5 to 6 MB), so the 1.5 GB zip isn't needed. |
| CMU Graphics Lab Motion Capture Database | Free to use, including in commercial products; the data mustn't be resold as data | Not used yet. Its site didn't answer while this was built, so the terms weren't read at the source: read them there before the first CMU download. It's the place for what 100STYLE lacks (sitting down, gestures). |
| LAFAN1 (Ubisoft) | CC BY-NC-ND 4.0 | Out: non-commercial, and no derivatives. |
| Bandai Namco Research Motion Dataset | CC BY-NC-ND 4.0 | Out, for the same reasons. |

The credit for 100STYLE is in the head of mocap-clips.js and in [bibliography.md](../reference/bibliography.md#motion). A new dataset gets a row there and a line in the baked file's head.

The two files used:

| File | Size | From |
|---|---|---|
| Neutral_FW.bvh | 5,504,825 bytes, 131.6 s | the Neutral row of the per-file table at ianxmason.com/100style |
| Neutral_ID.bvh | 1,465,227 bytes, 35.1 s | the same row |

### Retargeting

A source joint's world turn becomes the figure bone's world turn. The figure's local angles are the parent's world turn undone, read back as its Euler angles (local R = Rz·Rx·Ry, as actor3d.js `fk` builds it). Copying world turns means joints the figure hasn't got fold into the ones it has: 100STYLE's four chest joints become the figure's `spine` (from Chest2) and `chest` (from Chest4), and its collars go into the upper arms.

| Figure | 100STYLE | | Figure | 100STYLE |
|---|---|---|---|---|
| pelvis | Hips | | thighL/R | LeftHip, RightHip |
| spine | Chest2 | | shinL/R | LeftKnee, RightKnee |
| chest | Chest4 | | footL/R | LeftAnkle, RightAnkle |
| neck, head | Neck, Head | | toeL/R | LeftToe, RightToe |
| uarm, farm, hand | Shoulder, Elbow, Wrist | | | |

Three corrections:

- **The arms.** 100STYLE's rest pose is a T-pose and the figure's is arms down, so an arm bone takes the source's turn times a quarter turn about z (`A_ARM`). Every other bone points the same way at rest in both skeletons and takes the source's turn as it is.
- **Lengths** are scaled by the hip-to-ankle chain: 0.87 m on the figure against 86.8 cm in 100STYLE, which is close to 1:1. The two legs' proportions are within a few per cent, so copying the angles puts the feet where the capture had them.
- **Calibration.** Standing at ease, the captured head looked 20.3° down and the pelvis was tipped 7° back of the figure's own idle, and every clip carried the same offset. That's where the capture puts zero, not how this person stood. So the pelvis and the head are each turned about their own x by one fixed angle, measured on the neutral idle, which brings their average there to the figure's: the pelvis 1° forward and the head 2° down. The neck takes 40% of the head's, so a level head doesn't sit on a neck bent forward. The motion on top is kept as captured. Without it, everybody looked at the floor.

### A walk

1. **Find the cycle.** Right heel strikes are where the right ankle's speed over the floor drops under 0.3 m/s. Every cycle from one strike to the next is scored on how much the heading turns through it and the second either side, and how evenly the speed holds. 100STYLE's walker goes round the room, so the straightest of the 70 cycles still turned 6.6°.
2. **Straighten it.** The world is turned so the walk goes along +z, and the forward travel is taken out as a straight line. actor3d.js `solveRoot` puts it back as the surge from where the planted foot is, as it does for a gait, so the clip's phase follows the distance walked.
3. **Close the loop.** What the last frame misses the first by (5.7° at most, on one joint) is taken off a share at a time. The cycle is resampled to 64 frames.
4. **Lock the feet.** Bending the loop shut moves every joint a little over the cycle, so a planted foot crept sideways, 68 mm a cycle. Along the walk `solveRoot` pins it whatever it does, so only sideways matters. While a foot is down, the sole point that was lowest a frame before stays where it was across the walk (heel, then ball, then toe). Through the swing the foot eases back onto its own path. Each foot is moved by solving its leg to the moved ankle with two-bone IK that keeps the knee's own plane, and the foot keeps its captured turn, so the roll from heel to toe stays. The right foot moves up to 44 mm, the left 10 mm.
5. **Stand it** with the lowest sole point through the cycle on the floor.

The walk carries every bone and the root. It needs no IK at runtime.

### An idle

1. **The stretch.** Neutral_ID stands still from 7.3 s to 27.2 s, between the T-poses that start and end it. An idle is ten seconds because gl/room-people.js gives each idle slot ten seconds and plays a clip that long once from its start; a longer one would be played faster to fit. Each idle loops anyway, with a 1.5 s crossfade from the frames just before it, so the lab can play it round.
2. **Facing.** It's turned so the pelvis's average forward is +z, with its origin between the ankles.
3. **Only the top half is kept**: the pelvis and the eleven bones above it, at 15 fps.
4. **The legs are planted** at runtime (actor-plant.js `plant`) on footholds the bake measured: each ankle's average place and heading, 25.7 cm apart, the right toed out 10° and the left 3°. Frame by frame the bake reads off the captured hips the weight (the share on the left foot, where the hips are between the feet: 0.43 to 0.50), the sway (dx, dz, what's left after the weight) and the sink (how far under the highest they get: 1.4 mm). So the feet never slide or float, whatever the capture's own feet did, and the knees follow the captured hips.

### Baked data

Each clip is `n` frames of `width` int16s in base64: angles in 1/10000 rad, lengths in 1/10000 m. A walk's frame is every bone's three angles then the root (60 values); an idle's is its eleven bones' angles then the plant (37 values). actor-mocap.js decodes a clip the first time it's posed and samples it by phase on a Catmull-Rom curve round the loop, so a pose is still a pure function of the clip, the clock and the id. The inertializer, the layers and the comic timing take a captured clip as they take a hand-written one, and `plant` runs inside the idle as it does for every standing clip.

## What was measured

| | walkMocap | walkEasy (IK gait) | idleMocap | idle (hand-written) |
|---|---|---|---|---|
| Slide of a planted foot (gaits.mjs: peak, of the walk's speed) | 0.133, second-highest sample 0.014 | 0.003 | | |
| Skid, mm of sideways travel a cycle (gaits.mjs) | 11 (68 before the lock) | 23 | | |
| Slide and float (actor-feet.mjs) | | | 0.0 cm/s, 0.0 mm | 0.0 cm/s, 0.0 mm |
| Stride, cycle, speed as authored | 1.05 m, 1.43 s, 0.73 m/s | 1.24 m, 1.10 s, 1.13 m/s | | |
| Head pitch, average, degrees down | 7.0 | 0 | 3.3 | 2.2 |
| Upper arm swing, degrees | -2 to 7 | -16 to 10 | | |
| CPU a pose (Node, actorSkinAt) | 27 µs | 55 µs | 40 µs | 40 µs (idleShift 68 µs) |

The captured walk costs half what a gait does because it's a table read with no IK. A captured idle costs what any planted idle costs, because `plant` is most of it. The data is 41 KB for three clips; a ten-second idle is about 15 KB and a walk cycle about 10 KB.

In the lab the captured walk reads as somebody walking: the heel strikes and the foot rolls through, the chest turns against the hips, and the head moves on its own. It's a slow, quiet walk with little arm swing, because that's how 100STYLE's walker walks. The captured idles stand narrower and stiller than the hand-written one, with small weight shifts.

## The gates

- **actor-feet.mjs** holds the idles like every standing clip. They pass because their legs are planted.
- **gaits.mjs** now walks every captured walk ahead and holds it to the gaits' slip limit (0.25 of the walk's speed). It isn't walked off ahead or at a warped stride, because it doesn't do either (below).

## Open

- **Walking another way than ahead.** A captured walk has no `dirFn`, so somebody walking sideways or backwards on it walks forwards with their legs while the body goes sideways. Hosts that set `body.dir` need a captured backward and sideways walk (100STYLE has both: BW and SW) mixed by direction the way `dirRoot` mixes headings, or the switch has to hand those walkers back to `walkEasy`.
- **Stride warping.** A captured walk keeps its stride at every speed (`actorWalkSpeed` reports it, but `strideK` doesn't apply), so a slow walker takes its full steps slowly. Warping it needs the feet as targets rather than angles: the bake would store the foot paths and the runtime would solve the legs, as the gaits do.
- **One walk for everybody.** 100STYLE's Neutral walker is slow (0.73 m/s on the figure). The 99 other styles are the obvious next gaits, Angry, Depressed and Drunk among them, in place of the hand-written gaits that match.
- **The capture's quirks.** One performer, one capture. The walk's right foot needed 44 mm of the lock, which says the chosen cycle isn't quite straight. Averaging the five straightest cycles (time-normalised from heel strike) would give a cleaner, more typical one.

## What to do next

In order:

1. **Sitting down and standing up.** Today a change between stand and sit is an inertialized switch, and the body slides into the chair. A captured sit-down and stand-up, played once from their start like `fridgeOpen`, would carry the real weight shift (the hips back and down, the hands on the knees or the arms). 100STYLE has no sitting, so this is the first CMU job. Its retarget is the same, but the root goes down to a seat, so the bake needs a seat height and the room the chair's (gl/room-people.js already places a seated person on one).
2. **Turns on the spot.** Somebody turning to face you now rotates whole. A captured step-turn (the feet stepping round, the hips leading) at 45°, 90° and 180°, mixed by angle. Look in 100STYLE's transition files (TR1 to TR3) and CMU first.
3. **Talking gestures.** The `talk` and `talkPlanted` clips are hand-written beats. Captured conversational gestures (CMU has some; motion matched to speech is a research field of its own) would go in as arm-only clips over the idle, the way `opt.arms` already lays an arm's own clip over the body's.
4. **Captured gaits for the moods,** from 100STYLE's styles, once stride warping and directions work for captured walks.

## Costs

| | Data | CPU a pose | Work |
|---|---|---|---|
| A captured idle | about 15 KB | as any planted idle | a line in the bake's list |
| A captured walk cycle | about 10 KB | half a gait's | a line, then a look for a straight cycle |
| Directions for a walk (forward, back, sideways) | about 30 KB | the same, plus `dirRoot`'s bins | a direction mix in actor-mocap.js |
| Stride warping | the foot paths, a few KB | about a gait's | runtime IK for captured walks |
| Sit-down and stand-up | about 5 KB each | as a `once` clip | a seat height in the bake, and CMU's retarget (a different skeleton map) |

The data is all in one module that every client loads with actor3d.js. If it grows past a few hundred kilobytes it should load on first use instead.

## Rules

- A dataset is used only if its licence allows commercial use and changes. Read the licence at the source, and add the credit to bibliography.md and to the baked file's head.
- Never commit a source file. Ask David before downloading one, with its name, URL and size.
- A captured clip is sampled by phase, never played off a clock of its own, and nothing captured decides anything.
- A captured standing clip plants its feet, and a captured walk is held to gaits.mjs.
- Edit the bake, never mocap-clips.js.
