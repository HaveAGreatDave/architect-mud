# The KSAB Volume: dressed stages, scene lines and camera control

**Status: phase 1 built** (the volume set and its cyc, `SCENE` with 8 environments, `PROP` and `STRIKE`, and cameras on props with `INSERT`, `TWO_SHOT`, `OVER_SHOULDER`, `EXTREME_CLOSE`, `CRASH_ZOOM`, `ZOOM in/out` and speed), **and most of phase 3**: the Broadcast Studio's Scene tab dresses a beat (environment, time, weather, props placed and moved in 3-D, spots shown) and the Sequence tab marks a dressed beat ([the scene editor](../../tools/broadcast-studio/README.md#the-scene-editor)). Phase 2, the rest of phase 3 (the camera inspector's live move preview and the Script tab's colouring) and phase 4 are design. A prop on another prop (`on <prop>`) moved to phase 4 with the hand props.

A stage at KSAB-TV is a state-of-the-art volume: a green cyclorama (a curved backing wall) that can show nearly any place fairly convincingly, and a prop store that can dress the floor in front of it. A script says what the stage looks like scene by scene, which props are where, and what the camera does to anyone or anything on it. The Broadcast Studio edits all of it by hand.

It builds on what's there: sets, pieces, marks and cameras ([sequence.js](../../client/shared/sequence.js)), the 153 set pieces ([set-mesh.js](../../client/game/js/panels/gl/set-mesh.js)), the 19 backlot sets ([set-film.js](../../client/game/js/panels/gl/set-film.js)), and the staging lines added on 2026-11-25 (`MARK`, `MOOD`, `ANIM`; [bsm-format.md](../bsm-format.md)).

## 1. The volume set

A new template set, `set_ksab_volume`, used for Sound Stage B and the Studio Stage at KSAB-TV. It has:

- a **cyc**: a curved wall and cove floor, a new `cyc` piece. With no environment loaded it's flat chroma green, and that's what a viewer sees between scenes.
- a **floor area** with a grid of named spots (`fl`, `fc`, `fr`, `ml`, `mc`, `mr`, `bl`, `bc`, `br`: front, middle and back by left, centre and right), so a prop or a person can be put somewhere without the writer knowing coordinates.
- four cameras and the usual marks.

## 2. Environments

An **environment** is what the cyc shows: a sky, a far layer and a near layer, plus the light it throws on the floor. It's data, one entry per place, in a new `client/shared/environments.js`:

```
beach:   { sky: 'clear', far: 'sea', near: 'dunes', light: { key: 'sun', warmth: 0.6 }, floor: 'sand' }
office:  { sky: 'none', far: 'office_wall', near: 'cubicles', light: { key: 'strip' }, floor: 'carpet' }
```

- The far and near layers are drawn from pieces that already exist where they can be (`skyline`, `cw_skyline`, `sky_backdrop`, `starfield`, `tree`, `palm_tree`, `rocks`, `coast_road`, `facade`, `street`), and from new ones where they can't (a sea, dunes, a forest edge, mountains, an interior back wall).
- Each environment has variations: time of day (`dawn`, `day`, `dusk`, `night`), weather (`clear`, `rain`, `snow`, `fog`, `ash`) and a seed.
- The floor in front takes the environment's floor (sand, grass, tarmac, carpet, tile), so the join between the floor and the backing doesn't show. The cyc's green edge only shows when nothing's loaded, or in a `GLITCH`.
- The first set to build is about 30 places: beach, desert, forest, snowfield, mountains, open sea, a city street at day and at night, the Coldwater skyline, a rooftop, an alley, an office, a lab, a hospital ward, a church, a bar, a diner, a kitchen, a living room, a bedroom, a prison cell, a courtroom, a spaceship bridge, a starfield, under water, a cave, a factory floor, a wasteland, a garden and a stadium.

## 3. Props

A **prop** is a set piece placed for a scene: any of the 153 pieces, plus a hand-prop list (a mug, a phone, a gun, a briefcase, a bottle, a book, a box, flowers, a cake, a skull…) small enough to sit on a table or be held.

- A prop can stand at a named spot, at a mark, or on another prop (`on table1`).
- A hand prop can be given to a person, and they hold it. It lands in the hand the act uses, so `ANIM holdup` holds up the thing they're carrying.
- The prop store is a list in `client/shared/props.js`: an id, the piece type it's drawn as, its size, and whether it can be held.

## 4. New script lines

All are linear-script lines like `MARK`. They're staging, so the text-only TV shows none of them, and each costs a second of airtime.

| Line | What it does |
|---|---|
| `SCENE <environment> [time] [weather]` | Loads an environment on the cyc: `SCENE beach dusk`, `SCENE city_street night rain`. Clears the last scene's props unless they were set with `KEEP` |
| `SCENE green` | The bare green cyc |
| `PROP <id> <kind> [at <spot\|mark>] [on <prop>]` | Dresses the floor: `PROP t1 kitchen_table at mc`, `PROP cake1 cake on t1` |
| `PROP <id> <kind> KEEP` | A prop that stays across scenes |
| `STRIKE <id>` / `STRIKE all` | Takes a prop off |
| `GIVE <who> <prop>` / `TAKE <who>` | Puts a hand prop in someone's hand, or takes it back |
| `LIGHT <preset>` | Changes the light on its own: `day`, `night`, `noir`, `neon`, `candle`, `strobe`, `blackout`, `spot <who>` |
| `GLITCH [seconds]` | The volume drops out and the green shows for a moment. A gag |

## 5. Camera control

The `CAM` line gets more words, and a camera can aim at a prop as well as a person or a mark.

```
CAM 2 ZOOM in on Frank
CAM 1 PUSH_IN on cake1 slow
CAM 3 OVER_SHOULDER Donna on Frank
CAM 2 TWO_SHOT Frank Donna
CAM 4 INSERT phone1
CAM 1 RACK from Frank to Donna
CAM 2 TILT up to the sky
CAM 3 DOLLY left
CAM 1 FOLLOW Frank
```

- **Targets:** a speaker label, a mark, a prop id, or a spot. `on` and `to` take any of them.
- **New framings:** `EXTREME_CLOSE`, `INSERT` (a prop filling the frame), `OVER_SHOULDER a on b`, `TWO_SHOT a b`, `GROUP`, `ESTABLISHING` (the whole environment, wider than the set).
- **New moves:** `ZOOM in/out` (lens only, the camera stays put), `DOLLY in/out/left/right` (the camera moves), `TILT up/down`, `RACK from a to b` (focus pulls between them), `DUTCH` (tilted horizon), `CRASH_ZOOM`, `ARC left/right`, `FOLLOW a` (tracks someone who's walking, so it pairs with `MARK`), `HOLD`.
- **Speed and time:** `slow`, `fast`, or seconds (`over 4s`) on the end of any move.
- **Depth of field:** a new `focus` on a shot (the target is sharp, and the rest softens by framing). `RACK` moves it.
- The words a stage direction already moves the camera with ("grabs Camera 1 …") keep working.

All of this is new fields on a beat's `shot` (`on` becomes a list of targets that can be props, plus `zoom`, `dolly`, `tilt`, `focus`, `speed`), so the Studio, the TV and the importer read one shape.

## 6. The Broadcast Studio

- **Set tab:** an Environment picker with a preview, time and weather, and the prop store as a palette you drag onto the plan. Spots are shown on the plan.
- **Sequence tab:** per beat, the environment (or "as before"), the props on stage, who's holding what, and the light. A beat that changes any of these shows a marker on its storyboard card.
- **Camera inspector:** a target picker listing people, marks and props; framing, move, speed and focus; and a live preview of the move. The inspector writes the same `CAM` words the script uses, so a show made in the Studio can go back to `.bsm` and come back unchanged.
- **Script tab:** the new lines are coloured, and checked as you type against the set's spots, the prop store and the environment list.

## 7. Checks

- `build-studio-show.mjs` and the new compiler rows reject an unknown environment, prop kind, spot, a prop on a prop that isn't there, and a camera target nobody can find.
- A gate renders every environment under the DOM stub, day and night, as `shapes:smoke` does for buildings, so a bad one fails the push and not the broadcast.
- A late viewer gets the current scene, props and light, kept on the broadcast's blackboard the way the stand-up blocking is now.

## Phases

1. The volume set, the `cyc` and spots, `SCENE` with 8 environments, `PROP`/`STRIKE`, and camera targets on props with `ZOOM`, `INSERT`, `TWO_SHOT`, `OVER_SHOULDER` and speed. Script lines, server overlay, TV stage, importer, checks and docs.
2. (Built for action films, not yet for a live show on the volume: `LIGHT`, `GIVE`/`TAKE`, `FOCUS`, `DUTCH`, `FOLLOW`, `TILT` and `ARC`, see [bsm-format.md](../bsm-format.md#action-films-as-built).) The rest of the camera vocabulary (`DOLLY`, `TILT`, `RACK` and focus, `DUTCH`, `ARC`, `FOLLOW`), `LIGHT`, `GIVE`/`TAKE` and `GLITCH`.
3. The Broadcast Studio editors in section 6.
4. The other 22 environments, weather and time of day, and the hand-prop list.
