# Motion-captured clips

**Status: phases 1 and 2 built and on (walks in every direction, a run, ten mood walks and two idles from 100STYLE, with their feet solved as they're posed), and four dances from CMU for the Cherry Pit; captured sitting, turning and gestures are design (sitting down and turning are built by hand, [animation-blending.md](animation-blending.md) steps 6 and 7).**

Every clip a person plays is a hand-written pose function of a phase (actor3d.js, actor-moods.js, actor-moments.js, actor-gait.js). The layers on top of them ([animation-blending.md](animation-blending.md): the inertializer, the layer stack, follow-through, stride warping, `plant`) are good, and what limits how real people look is the clips underneath. A person's real weight shifts, the way the chest turns against the hips and the small asymmetries are hard to write by hand and come free in a capture. So this replaces the clips with captured ones, a few at a time, starting with the commonest: standing and walking.

The look doesn't change. A captured clip is drawn by the same figure in the same comic manner. Realism here means anatomy, weight, posture and motion, not the picture.

## What's built

- **[scripts/mocap/bvh.mjs](../../scripts/mocap/bvh.mjs)** reads a BVH file and poses it: each joint's world turn and place, frame by frame.
- **[scripts/mocap/bake.mjs](../../scripts/mocap/bake.mjs)** retargets BVH onto the figure's skeleton (figure.js `FIGURE_BONES`), hands each walk and run to **[scripts/mocap/gait.mjs](../../scripts/mocap/gait.mjs)**, and writes **[client/game/js/panels/mocap-clips.js](../../client/game/js/panels/mocap-clips.js)**, 100 KB for 24 clips. `node scripts/mocap/bake.mjs --report` prints what it measured.
- **[client/game/js/panels/actor-mocap.js](../../client/game/js/panels/actor-mocap.js)** turns the baked clips into ROOM clips and holds the switch. actor3d.js registers them beside the hand-written ones.
- **[client/game/js/panels/actor-gait-mocap.js](../../client/game/js/panels/actor-gait-mocap.js)** poses a captured gait and solves its legs, and **[client/game/js/panels/actor-footlock.js](../../client/game/js/panels/actor-footlock.js)** holds a planted foot still while one clip changes into another.
- **The clips**, all from 100STYLE:
  - walking and running ahead, back and to each side (`walkMocap`, `walkRunMocap` and their `Back`, `Left` and `Right`, which are only there to be mixed);
  - ten walks with a manner: Rushed, Angry, Elated, Depressed, Drunk, Heavyset, March, Proud, Strutting and Crouched, and a limp;
  - a jog, an angry run and an elated run, which are baked but nobody runs yet;
  - `idleMocap` and `idleMocapB`: ten seconds each of Neutral_ID, from 9 s and from 17 s.
- **Who plays them.** `GAIT_FROM` in actor-mocap.js says which captured gait replaces each hand-written one. An officer's chase is the run at a longer step. Shuffle, Hobble, Poise, Sashay, Stroll, Timid, Tipsy, Waddle and Bouncy have no capture that fits and stay hand-written. The crowd's baked run is the captured one as well.
- **The switch** is on. `__mocap(false)` in the console, or `actorMocap(false)` from actor3d.js, puts the hand-written idles and gaits back, except in the crowd's bake. The street on foot draws in a worker, so the console there doesn't reach it. `__footLock.on = false` turns the held feet off.
- **The Figure Lab** (`/figure-lab.html` in the Modelshop) has a `mocap` box for the switch and a `vs` list: every other person is the one before them again, playing that clip instead, so a hand-written clip and its capture stand side by side. `doing: walkEasy` with `vs: walkMocap`, or `idle` with `idleMocap`.

## The pipeline

### Sources

The source files are never committed. They go in `tools/mocap/in/`, which is git-ignored, and the bake reads them from there. Only the bake is committed. Before a new file is downloaded, David is asked in chat with its name, URL and size.

| Dataset | Licence | Use |
|---|---|---|
| [100STYLE](https://www.ianxmason.com/100style/) (Ian Mason) | CC BY 4.0: commercial use and changes allowed, with credit | Used. 100 walking styles, each with idle, forward, backward and sideways walks and runs, and transitions. Xsens, 60 fps, 28 joints. Each file downloads on its own (about 1.5 to 6 MB), so the 1.5 GB zip isn't needed. |
| [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/), as Bruce Hahne's BVH conversion ([una-dinosauria/cmu-mocap](https://github.com/una-dinosauria/cmu-mocap)) | Free for all uses, commercial products included; the data mustn't be resold as data, even converted. The site didn't answer, so the terms were read off its archived front page | Used for the dances: 43 takes of salsa, lambada and modern dance, in `tools/mocap/in/cmu/`. It's also the place for what 100STYLE lacks (sitting down, gestures). |
| LAFAN1 (Ubisoft) | CC BY-NC-ND 4.0 | Out: non-commercial, and no derivatives. |
| Bandai Namco Research Motion Dataset | CC BY-NC-ND 4.0 | Out, for the same reasons. |

The credit for 100STYLE is in the head of mocap-clips.js and in [bibliography.md](../reference/bibliography.md#motion). A new dataset gets a row there and a line in the baked file's head.

The two idle and walk files that came first:

| File | Size | From |
|---|---|---|
| Neutral_FW.bvh | 5,504,825 bytes, 131.6 s | the Neutral row of the per-file table at ianxmason.com/100style |
| Neutral_ID.bvh | 1,465,227 bytes, 35.1 s | the same row |

The other 22 (21 BVH files and Frame_Cuts.csv, which says where each take starts and ends) came out of 100STYLE.zip at [zenodo.org/records/8127870](https://zenodo.org/records/8127870), about 43 MB. `src` on each baked clip names its file.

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
- **Calibration.** Standing at ease, the captured head looked 20.3° down, the neck was pitched 22.7° forward and the chest 4.5°, and the pelvis was tipped 7° back of the figure's own idle, and every clip carried the same offset. That's where the capture puts zero, not how this person stood. So each is turned about its own x by one fixed angle, measured on the neutral idle, which brings its average there to `TO` in bake.mjs: the pelvis 1° forward, the chest 1.5°, the neck 4° and the head 2° down. (Until 2026-12-24 the neck took only 40% of the head's turn and stayed 16° forward in every clip, the chin stuck out ahead of the chest.) The motion on top is kept as captured. Without it, everybody looked at the floor.

### A walk or a run

What's baked is where the feet go, not what the legs do.

1. **Average the steps.** Every cycle from one right foot's strike to the next is scored on how straight and even it is, and the best are averaged. Each phase starts at a right foot's strike, in every gait.
2. **Even it out.** 85% of the difference between the left side and the right goes (`even`), since most of it is one performer's habit. A limp keeps its own.
3. **Read the footholds.** For each foot: when it lands, how long it's down, where it stands, its heading, and how far it's pitched through the stance. In the air, it's the captured path.
4. **Keep the hips and everything above** as ten harmonics of the cycle.
5. **Hold the posture.** The performers leaned and looked down further than people do in the game: a runner's head was 27° down. `posture` caps the average lean of the chest, tip of the pelvis and look of the head (`HELD` in bake.mjs; 5°, 5° and 6° for a walk that doesn't say), and leaves the motion on top.
6. **Borrow arms where they're wrong.** The Rushed and Elated performers fling theirs as a style, so those take part of the plain walker's (`withArms`), and a run takes the jogger's with a bigger swing. `tall` lifts a runner's hips, since they ran low in a small room.

7. **Put the weight over the feet.** Over a cycle of steady walking the average centre of mass is over the average point the floor pushes at, or the person is falling ([balance.mjs](../../scripts/mocap/balance.mjs)). The performers sped up and pulled up in a small room, so their hips ran on ahead of their feet. The bake moves the feet ahead until the two agree. A run goes 0.8 of the way (`over`), since all the way its back leg hardly trails. The heel then comes up later (`late`), because it rises by how far back the foot is, not by the clock.

Before step 7 was added (2026-12-24), the player's ordinary walk carried its weight 15 cm ahead of its feet and the run 13 cm. Now a walk ahead is let lean up to 2.2 cm (`LEAN`), about as much as people do, and the run is at 2.8 cm. The captured idles are balanced the same way.

8. **Keep the performer's legs** (a walk ahead, 2026-12-29). The figure's foot is shorter than a performer's and rolls on a stiffer shoe, so baked by its feet alone everybody walked in a half crouch: 18 to 25° of knee through the middle of the stance, where people have 5 to 20. So the hips ride at the height that gives the loaded leg the performer's own bend, a leg in the air swings by their thigh and shin, and the foot leaves the floor once the shoe can't follow theirs. The knee is now 13° in mid-stance and folds to 66° in the swing (it was 48°).

At runtime, `gaitPoser` works out both feet, brings the hips down softly until both legs reach, and solves each leg with two-bone IK:

- **A planted foot is planted**, and rolls about the joint the toes bend at once its heel is up.
- **Any direction** is a mix of the captured ones, mixed as footholds and paths, so nothing slides in the mix.
- **Any speed.** A walk's stride goes with the square root of its speed and a run's with its speed. Each walk has a longest stride (`WALK_MOST`), because past it the hips drop 9 cm or more at each step. The plain walk was captured at 0.86 m/s, so sped up it goes over to the Rushed one (`FASTER`): at the player's 1.68 m/s the hips bob 66 mm, where stretching the slow walk alone made it 123 mm.

### Held feet

A change of clip is inertialized, and while the old pose is let go a planted foot slides by whatever is left of it. `footLock` runs after the inertializer:

- **In a gait**, a foot that comes down stays on that spot, held by the ball, until the gait picks it up. If the leg can't reach, the hips give up to 6 cm and then the foot leaves early.
- **On a stop**, the feet come in one after the other, the one in the air first.
- **No part of a shoe goes through the floor**, however the change has it turned.
- **The only foot on the floor is picked up slowly** (`peel`, 0.5 m/s). The body stands on its lowest sole, so when that foot was let go all at once the whole body dropped 17 mm in one frame, setting off round a sharp corner.

Somebody setting off from standing starts with one leg under them and the other coming through (`STEP_OFF`), and a walk that breaks into a run keeps its phase.

### An idle

1. **The stretch.** Neutral_ID stands still from 7.3 s to 27.2 s, between the T-poses that start and end it. An idle is ten seconds because gl/room-people.js gives each idle slot ten seconds and plays a clip that long once from its start; a longer one would be played faster to fit. Each idle loops anyway, with a 1.5 s crossfade from the frames just before it, so the lab can play it round.
2. **Facing.** It's turned so the pelvis's average forward is +z, with its origin between the ankles.
3. **Only the top half is kept**: the pelvis and the eleven bones above it, at 15 fps.
4. **The legs are planted** at runtime (actor-plant.js `plant`) on footholds the bake measured: each ankle's average place and heading, 25.7 cm apart, the right toed out 10° and the left 3°. Frame by frame the bake reads off the captured hips the weight (the share on the left foot, where the hips are between the feet: 0.43 to 0.50), the sway (dx, dz, what's left after the weight) and the sink (how far under the highest they get: 1.4 mm). So the feet never slide or float, whatever the capture's own feet did, and the knees follow the captured hips.

### Baked data

A clip is int16s in base64: angles in 1/10000 rad, lengths in 1/10000 m. An idle is `n` frames of eleven bones' angles then the plant (37 values). A gait is the harmonics of 38 channels, then each foot (`readGait`), about 4 KB. A clip is decoded the first time it's posed. A pose is still a pure function of the clip, the phase, the direction and the stride; the held feet are the one thing with a memory, kept per person beside the inertializer's.

## Dancing

The Cherry Pit's dancers have captured dances, and a share of captured movement in the hand-written ones (built 2026-12-24). Since 2026-12-29 they share the floor with steps built from parts ([animation-blending.md](animation-blending.md) step 11).

Other dance captures were looked at and none was downloaded. Motorica, Bandai Namco's, MOTIF and Motion-X don't allow commercial use, and AIST's terms weren't confirmed.

- **The bake** is [scripts/mocap/bake-dance.mjs](../../scripts/mocap/bake-dance.mjs), which writes [mocap-dances.js](../../client/game/js/panels/mocap-dances.js), 77 KB. `--report` prints what it measured. Every clip is 16 of the club's beats and slower than it was danced.
- **Four dances.** `danceSway` and `danceReach` are a lambada, and `danceSalsa` and `danceBasic` are each two salsa basics joined on the count. All four were danced with a partner, so their arms come from solo modern dance takes. The salsas' steps are cut to 0.42 and the trunk's movement to 0.55, for a small stage.
- **Feet.** One foot is always down, a planted foot is one point, and a foot lifts before it travels. [actor-dance.js](../../client/game/js/panels/actor-dance.js) solves the legs to that as she's posed.
- **The hips' height is baked**, as a smooth curve under what both legs reach. Read off the loaded leg, as `plant` does for a standing clip, it kinked at every change of weight.
- **At the pole**, `poleSway` and `poleGroove` are the lambadas a step back from it, with the right arm solved to one point on the pole. The hand has to be high: at chest height the grip never closes, and between the two the forearm crosses her face.
- **`groove`** adds a share of the lambada's hips, spine and head to each hand-written move (`GROOVE` in actor3d.js), then puts the feet and any hand on the pole back. `squeeze` can't take more than 0.25: over that her chest goes into the pole.
- **An arm changing its grip** is eased by how open the elbow is (`armFollow` in gl/figure-reach.js). Eased by where the wrist is, the elbow snapped straight as the arm ran out of length.
- **The switch** swaps the four dances and the two at the pole for the hand-written clips (`DANCE_FROM` in actor-mocap.js). `groove` stays either way.

## What was measured

Planted feet over a change of clip, the worst of eight points in the step (`node scripts/shapes/foot-lock.mjs --report`):

| Change | Slide held | Slide without |
|---|---|---|
| Walk to run | 19 mm | 129 mm |
| Run to walk | 7 mm | 118 mm |
| Walk to a rushed walk | 4 mm | 63 mm |
| Standing to walk | 7 mm | 85 mm |
| Standing to run | 1 mm | 87 mm |

The gate holds each under 30 mm and under 15% of the slide without. At 3.7 m/s the run takes 181 steps a minute and its hips bob 39 mm. A captured gait costs 40 to 60 µs a pose in Node, against about 27 for a hand-written one.

## The gates

- **balance.mjs** holds every captured walk and run, at each way and stride, the idles and the player's crouch to a weight within 3.5 cm of over the feet, and an idle's neck within 10° of upright. `--report` prints them all.
- **actor-feet.mjs** holds the idles like every standing clip.
- **gaits.mjs** walks every captured gait ahead, every other way, and at its shortest and longest stride: planted feet within 8 mm of the floor and still, no foot through it, no knee turning faster than a person's, a walk's hips bobbing under 95 mm, and a run leaving the ground.
- **actor-feet.mjs**, **pole-fit.mjs** and **pole-arms.mjs** hold the dances: planted feet still, the body out of the pole, a hand on it, and no elbow popping. A clip there needs an id of its own, or its arm starts from where the last clip's ended.
- **foot-lock.mjs** plays the changes in the table, and holds the slide, the hips, the floor, and that the pose settles back to the clip's own.

## Open

- **Elderly people** still shuffle or hobble by hand. 100STYLE's Old walks at 0.2 m/s, too slow to use.
- **The jog and the angry and elated runs** are baked and nobody runs them. Running by mood needs `gaitFor` to choose a run as it chooses a walk.
- **The far crowd's walk and idle** are still baked from the hand-written clips.

## What to do next

In order:

1. **Sitting down and standing up, the trunk.** The move itself is built by hand ([animation-blending.md](animation-blending.md) step 7): the hips' path and the planted feet are solved, because seat heights and footholds vary. What a capture would add is the trunk and arms over those legs, as the captured idles ride on planted feet: the real timing of the lean, the hands going to the thighs or the chair's arms. 100STYLE has no sitting, so it's a CMU job, and a download to ask David about first.
2. **Turns on the spot, the hips.** The steps are built by hand (step 6), on world-fixed footholds for any angle. A captured step-turn could give the hips' sway and the shoulders' counter-turn between the steps. 100STYLE's `Neutral_TR1` is already in `tools/mocap/in/`.
3. **Talking gestures.** The `talk` and `talkPlanted` clips are hand-written beats. Captured conversational gestures (CMU has some; motion matched to speech is a research field of its own) would go in as arm-only clips over the idle, the way `opt.arms` already lays an arm's own clip over the body's.

## Costs

| | Data | CPU a pose | Work |
|---|---|---|---|
| A captured idle | about 15 KB | as any planted idle | a line in the bake's list |
| A captured gait | about 4 KB | 40 to 60 µs | a line in the bake's list, then its `HELD` row if the performer leans |
| A captured trunk for the sit-down | about 5 KB each way | as now: the move is solved, the trunk read | CMU's retarget (a different skeleton map), and its phase lined up with the move's |

The data is all in one module that every client loads with actor3d.js. If it grows past a few hundred kilobytes it should load on first use instead.

## Rules

- A dataset is used only if its licence allows commercial use and changes. Read the licence at the source, and add the credit to bibliography.md and to the baked file's head.
- Never commit a source file. Ask David before downloading one, with its name, URL and size.
- A captured clip is sampled by phase, never played off a clock of its own, and nothing captured decides anything.
- A captured standing clip plants its feet, and a captured walk is held to gaits.mjs.
- Edit the bake, never mocap-clips.js.
