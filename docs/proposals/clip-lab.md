# The Clip Lab: one editor for every animation in the game

**Status: phase 1 built: people's clips, in `/clip-lab.html` on the Modelshop. Phases 2 to 6 are design.**

How to use it is in [the Modelshop's README](../../tools/modelshop/README.md#the-clip-lab-a-persons-animation-by-hand). What phase 1 is made of:

| Piece | Where |
|---|---|
| Layers, curves, marks, smear timing, and the checks a save has to pass | [clip-layers.js](../../client/shared/clip-layers.js) |
| Putting an edit on a clip | `actorClipEdit` in [actor3d.js](../../client/game/js/panels/actor3d.js) |
| Feet put back after the hips move | `replant` in [actor-plant.js](../../client/game/js/panels/actor-plant.js) |
| A blow's times moved with its marks | `STRIKES` and `strikeEdit` in [fight-strike.js](../../client/game/js/panels/fight-strike.js) |
| The stretch smear | [figure-smear.js](../../client/game/js/panels/figure-smear.js) |
| The edits, their bake and their gate | `content/actor_clips/`, [bake-actor-clips.mjs](../../scripts/shapes/bake-actor-clips.mjs), [clip-lab.mjs](../../scripts/shapes/clip-lab.mjs) |

Two edits are on file: `atkSwing` (the street punch) and `walkMocap`, which nobody sees unless mocap is on.

The Clip Lab is a page of the Modelshop where a dev poses a body by hand, sets the timing, and saves the result as content. It opens any animation in the game, whatever draws it: people, ballplayers, skaters, cats, beasts, birds and the moving parts of vehicles. It starts with people and one punch, and each later phase adds another kind of body.

Three things come out of it:

- **Poses and timing without code.** Today a wind-up on a street punch is a number inside a function in [actor3d.js](../../client/game/js/panels/actor3d.js).
- **Motion capture you can push.** A captured clip has real weight and is usually too quiet for a comic look. Here you key changes on top of it and leave the capture alone.
- **Smear frames**, on the body itself.

## What we have

| Editor or viewer | What it does | What it can't do |
|---|---|---|
| [The Pose Lab](../../tools/modelshop/README.md#the-pose-lab-deadballs-clips) (`/pose-lab.html`) | Keys Deadball's 116 clips: tension per key, foot plants, events, root travel, a reference picture, checked saves | You type the numbers, there's no dragging. Its poses are in the ballpark rig's language |
| The Broadcast Studio's Pose mode ([scene-pose.js](../../tools/broadcast-studio/scene-pose.js), [pose-keys.js](../../client/shared/pose-keys.js)) | Drag a hand, foot or head and the limb follows. Mirror, ghosts, joint limits, keys laid over a playing clip | It keys one beat of one sequence, so nothing is reusable. The motion eases to a stop at every key |
| Figures (`/figure-lab.html`) | Plays any person's clip, two side by side, mocap on or off | Viewer only |
| Bestiary, Cattery, Rink Lab | Show animals and skaters moving | Viewers, with sliders for the body |

So the two hard halves exist, in different tools: dragging with IK in one, and a clip library with checked saves in the other. The Clip Lab joins them.

### Every animation system

This is what "any animation" has to cover. The last column decides how hard each is.

| System | Where the motion lives | A pose is | Kind |
|---|---|---|---|
| People: idles, sitting, moments, fights | functions in `actor3d.js`, `actor-moods.js`, `actor-moments.js` (91 street clips, 787 room clips, 220 of those the wide-kneed copies) | 19 bones' turns and a root | a function of phase |
| People: gaits | `actor-gait.js`, legs solved by IK | the same | a function of phase, direction and stride |
| People: mocap | `mocap-clips.js`, baked by [bake.mjs](../../scripts/mocap/bake.mjs) | the same | a baked table |
| Sequences | `pose` on a beat | the same, as offsets | keys |
| Hands | [figure-grips.js](../../client/game/js/panels/gl/figure-grips.js), and names in Deadball's clips | finger and thumb bends | named shapes, or solved against the thing held |
| Faces | [expressions.js](../../client/shared/expressions.js) | expression channels | named shapes |
| Deadball | `content/animation_clips/`, `diamond/anim.js` | places for the hands and feet, angles for the rest | keys |
| Hockey | tables and functions in `rink/rig.js` | 21 joint places, the stick and blade with them | parameters (`SHOTS`) and a function of the sim's state |
| Cats | [cat-clips.js](../../client/game/js/panels/gl/cat-clips.js) | a pose object and a motion over it | a function of seconds, off one of four carved bases |
| Beasts | `gl/beast-kit.js`, gaits in `gl/beast-legs.js` | gait numbers and a few angles | parameters |
| Birds and wild animals | `fauna3d.js` | wing beat, glide, flare, walk | parameters |
| Vehicle parts | `anim` on a mesh part ([vehicle-mesh.js](../../client/shared/vehicle-mesh.js)) | a channel from 0 to 1 driving a hinge or slide | parameters |
| Ragdolls, cloth, hair, tails | verlet and springs | whatever the physics gives | simulated |

The three kinds need three sorts of editing:

- **Pose keys** suit people, Deadball, cats and any keyed moment on a skater.
- **Curves on named numbers** suit gaits, hockey shots, beasts, birds and vehicle channels. A wing beat is better edited as five curves than as forty bones.
- **Tuning only** suits the simulated ones. The Lab shows them and lets you move their constants. You can't key a ragdoll, only the pose it starts from.

## The design

### One editor, an adapter per rig

The editor knows about keys, curves, marks, layers and handles. It never knows what a knee is. Each kind of body gives it an adapter:

```js
{
  id: 'person',
  clips(),                   // what can be opened, and which are keyed, coded, captured or parametric
  channels(),                // bones (3 turns, or 1 for a hinge), places, plain numbers; each with label, unit and limits
  sample(clip, t),           // the pose with no edits
  joints(pose),              // where the handles go
  reach(pose, joint, to),    // drag: the least change that gets it there
  contacts(clip),            // feet, paws or a blade that must stay put
  draw(pose, view),          // the game's own renderer, never a stand-in
  check(doc),                // the errors that refuse a save
}
```

`pose-keys.js` is already most of the person's adapter: `POSE_BONES`, `POSE_LIMITS`, `IK_CHAINS` and a `reach` that works on whatever rig it's handed.

⚠ **The formats don't merge.** Deadball's clips stay in its own pose language and its own files, because the gates and the director read them. The Lab edits them through an adapter. Rewriting 116 working clips into one universal format would be a lot of risk and players would see nothing for it.

### An edit is a layer

A file never replaces a coded or captured clip. It says what to change about it:

```json
{
  "id": "atkSwing",
  "rig": "person",
  "base": "atkSwing",
  "layers": [
    { "name": "bigger wind-up", "weight": 1, "keys": [
      { "t": 0.0 },
      { "t": 0.28, "tension": 1, "bones": { "chest": [0, -14, 0], "uarmR": [12, 0, -8] } },
      { "t": 0.46, "tension": -0.6, "bones": { "chest": [4, 10, 0] } },
      { "t": 1.0 }
    ] }
  ],
  "marks": { "load": 0.24 },
  "smears": [{ "at": "contact", "kind": "stretch", "chain": "armR", "amount": 0.35 }]
}
```

- **`base`** is the clip it changes, and phase 1 files an edit under that clip's own name. A new clip (phase 2) starts from a still pose, and its keys are the whole motion.
- **A key's `t`** is the phase of the clip underneath, before any mark is moved. So dragging a mark carries the keys with the motion they were made on.
- **`marks`** holds only the ones that were moved.
- **A layer** is offsets, with a weight. Weight 0 gives the base back exactly. "Tired", "drunk" or "more comic" can be layers used on several clips.
- **Exaggerate** (phase 2) is a slider over a whole clip: it scales each joint's distance from the clip's own average pose. It's the quickest way to push a quiet capture, and it can be keyed. It never touches the legs of a clip with planted feet.

A keyed layer goes on where the clip is registered, before anything reads it. The street's baked textures, the close-up figure, the comic timing filter and the gates all call the same clip function, so they all get the edit. The edits go on last, after every clip is registered. A wide-kneed copy calls its original's function each time it plays, so it takes the original's edit as well.

A gait is the exception. `solveRoot` works out its forward travel from the planted foot, so a gait's layer may change the upper body only. Its legs are edited as numbers: stride, lift, bob, duty.

### In-betweens

- Keys run on a Catmull-Rom curve with tension, as Deadball's do ([anim.js](../../client/game/js/panels/diamond/anim.js)). Tension 1 stops at the key and below 0 goes through it fast. The Studio's `smooth`, `linear` and `hold` stay as choices for one key.
- Offsets are degrees added to the clip's own turns, a curve for each axis. They were going to be mixed as quaternions, but the rig, the Studio's keys and the comic filter all add turns, and an offset is small enough that the difference doesn't show.
- The timeline shows a curve per channel, drawn over the base clip's own.
- **Onion skins:** the drawings either side of the playhead, and the path the picked hand or foot takes through space with a dot per drawing. Even dots are even speed. Uneven spacing is most of what makes a punch look hard.

### Timing marks

A clip has named moments: `load`, `contact`, `recover`, plus `step` and any event a rig needs. Dragging a mark stretches the motion either side of it and leaves the poses alone. That makes "hold the wind-up longer" and "make the hit snappier" one drag each.

⚠ **The server has already decided the blow.** The marks for an attack are the same facts as its row in `STRIKES` ([fight-strike.js](../../client/game/js/panels/fight-strike.js)): `load`, and each blow's `a`, `p` and `b`. They have to come from one place, so a clip with marks supplies them and `STRIKES` keeps the side, the end and the part. Moving `contact` changes how long after the swing starts the fist lands, so the Lab shows that in milliseconds beside the original.

### Contacts and IK

After the keys go on, contacts are put back:

1. Take each foot's place from the unedited clip, or from a key that moves it on purpose.
2. Solve each leg from the edited hips to that place, with the knee over the foot, as [actor-plant.js](../../client/game/js/panels/actor-plant.js) does.
3. If a foot is out of reach, lower the hips until it isn't.

So you can throw the hips about and the feet stay down. The same rule holds a hand on a rail, a paw on the floor and a blade on the ice.

The strike reach and grips still run after this in the game. The Lab has to run them too, with a dummy at a distance you can drag, or players will see a different arm from the one you posed.

### What plays on top

The game changes a clip after it's posed: comic timing, the change from the last clip, lean and breath, arm follow-through, drawing on twos. The Lab has one switch for all of it, **As in game**, which is on while a clip plays. Stopped, you see the pose you're keying unless you ask for the other. A switch for each is phase 2.

⚠ **Comic timing adds its own wind-up and overshoot** ([motion-style.js](../../client/game/js/panels/motion-style.js)). A hand-keyed wind-up would get a second one on top. A clip can say how much of the filter it takes (`"toon": 0.3`), and a clip with marks starts at 0.4 in the Lab.

## Smear frames

The only smear today is an arc drawn on the fight overlay (`drawSmears` in [fight-feel.js](../../client/game/js/panels/fight-feel.js)). The body keeps its shape. There are three ways to smear the body, cheapest first:

| Kind | What you see | How | Cost |
|---|---|---|---|
| **Stretch** | The arm, leg or weapon goes long on the fast drawing, then snaps back | Each bone can already carry a stretch along its length in the figure's shader (`boneDQ` in [figure-hd.js](../../client/game/js/panels/gl/figure-hd.js), used for people's leg length by [figure-proportion.js](../../client/game/js/panels/figure-proportion.js)). The bones past it move out by as much | None in the shader |
| **Multiples** | Two to four inked copies of the limb along its path, fading | The limb drawn again at earlier phases, flat colour and ink | One more draw of part of the body per copy |
| **Drag** | The trailing side of the limb lags and pulls into a wedge, the classic cartoon smear | The shader gets the limb's last pose as well and pulls the vertices facing away from the motion toward it | New uniforms and a change to the skinning shader, so it's measured first |

Rules for all three:

- **A smear is on a drawing, not a time.** Comic draws people 12 times a second, 83 ms apart, so a 40 ms smear would often never be drawn. A smear is on the drawing before its mark. It's never on the contact drawing, where a longer arm would put the fist past what it hit. A clip with a smear has its drawings counted from the contact (`fightClipMs`), or the smeared one could be up for as little as 20 ms.
- **It lasts one drawing.**
- **It follows Comic.** With Comic off there are no smears, as with the rest of the comic timing.
- **It never moves the blow.** The fist lands on the same point at the same time. A stretch goes out from the shoulder, and in a fight it stops short of the point being hit.
- Reduced motion turns off multiples and drag.

**Squash** is the same bone stretch the other way with the width put back, for a landing or a hit. It's listed in [animation-blending.md](animation-blending.md) as not built.

## Mocap, keys and IK: which for what

| Motion | Start from | Then |
|---|---|---|
| Standing, walking, turning, sitting down | Capture | A light layer for character, and a little Exaggerate |
| Attacks, hits, falls, comedy | Hand-keyed poses, few and strong | Tension, marks and a smear |
| Talking | Capture for the arms and chest | Keys on the beats that carry the line |
| Touching anything | Either | IK, always last |
| Animals | Keys and parameters | We have no animal capture |

A captured clip goes through [the bake](mocap-clips.md) first, then opens in the Lab like any other. Later the Lab could run the bake itself: pick a stretch of a source file on a timeline and see it on the figure before anything's written. The licence rules there still apply.

## Files and saving

- People's layers are `content/actor_clips/<id>.json`, content with no table, like `animation_clips`. The folder needs a line in `NON_TABLE_DIRS` in [lib.mjs](../../scripts/content/lib.mjs).
- `npm run actor-clips:bake` writes one client module. A clip with no file costs nothing.
- Save works as the Pose Lab's does: the whole library is baked in memory with the new file in it, and nothing is written if a check fails.
- `actor-feet`, `gaits`, `strike-ik`, `actor-blend` and `actor-moments` already pose every clip through the function the layer is on, so they check edited clips with no change. One new gate checks that the bake is fresh, that weight 0 gives the base back to the last bit, that every key is within the joint limits, and that every smear lands on a drawing.
- The street's figures are baked into textures when the page loads, so an edit to a street clip shows after a reload. The Lab draws the close-up figure, which doesn't need one.

## Phases

Each one is useful by itself, so we can stop after any of them.

1. **One punch and one walk.** The page, the person's adapter, layers, drag to pose, tension curves, onion skins, contacts, marks, As in game, stretch smears, save. Proved on `atkSwing` and `walkMocap`. Done when David has made a punch that's better than the coded one, without touching code, and it plays in a real fight. *Built: everything in the list. Still to do: David's own punch, and a look at one in a live fight.*
2. **All of the people.** New clips from a still pose, Exaggerate, shared layers, hands and faces on the timeline, gait numbers, two people at once for paired acts. Squash, and multiples. The Broadcast Studio's Pose mode takes the same curves and handles, so there's one pose editor.
3. **Deadball.** Its adapter, with drag to pose on its rig. The Pose Lab's page retires once the Clip Lab does everything it does, and not before.
4. **Animals.** Cats first, since they have the most clips: keys over a cat clip, with paws as contacts. Then parameter curves for beasts and birds. ⚠ A cat's skin pinches the further a bone goes from its carved base, so its adapter needs a limit on distance from the base as well as on joints.
5. **Hockey and machines.** `SHOTS` as curves with the blade's path drawn on the ice, then vehicle channels. ⚠ The rink's rig feeds the play: the drawn blade carries the puck and a ragdoll starts from the drawn hands. So a skater's edits have to pass the rink's gates before they save.
6. **Capture in the Lab**, and drag smears if the measurement in phase 2 says the shader can take them.

## Risks

- **It becomes a tool nobody opens.** Phase 1 is judged on one better punch in the game, not on the number of controls.
- **Edits over code go stale.** If somebody changes the coded clip under a layer, the layer may look wrong. The file keeps a fingerprint of the base it was made on, and the gate warns when it no longer matches.
- **More data on every client.** A layer with four keys on six bones is well under 1 KB. If the module passes 200 KB it should load on first use, as mocap's note says of its own.
- **`actor3d.js` is a busy file** and other sessions edit it. The layer goes in its own module, with one call where the clips are registered.

## Open questions for David

1. Should a finished edit stay a layer over the code for good, or should we replace the coded function with a full keyed clip once we're happy with it? This plan keeps the layer, because it's a small diff and can be turned off.
2. How far should smears go outside fights? They could suit falls, dancing, throws and cats. This plan does fights first, then anything with a `contact` mark.
3. Is a mouse enough for posing, or do you have a tablet you'd want supported?
