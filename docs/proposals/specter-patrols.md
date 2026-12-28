# SPECTER-PD on patrol

**Status:** phase 1 built: the beats, the units on the street (officers, troopers, K9s, scout drones), shakedowns, `assist` and `intervene`, the WARDEN poles in GLASS with their amber scan, tracking and red alarm, and a response to a crime that walks in, with Surrender, Engage or Flee when it reaches you. The ambient-only units in GLASS and the Precinct feed board (phase 2) are design. What ships is [plugins/patrol/README.md](../../plugins/patrol/README.md).

SPECTER-PD units walk the streets at all hours, not only when somebody is wanted. Humanoid officers from Precinct 9 work Old Coldwater and the slums, searching and roughing up the locals. K9 robo-dogs and flying scout drones work the west half of Coldwater. WARDEN cameras stand on poles at the main-street junctions. A patrol ignores you unless you have stars; with stars it tries to arrest you, and you can submit, fight or run.

It works the same in text and in 3D, and it has to look right in 3D.

## What's already built

- **Wanted, pursuit and arrest:** `plugins/surveillance`. Stars, heat, `TIERS` responders, `searchAndPursue` on the 4 s `wantedTick`, `policeSpot` (any `flags.police` NPC arrests at 3.5★ or below), the `apprehend_prompt` and the `submit`/`run` answers, and `ARREST` into `plugins/jail`.
- **Models:** `gl/bestiary.js` already draws the Patrol Officer, Enforcement Trooper, Heavy Enforcer, Arbiter and `enemy_wanted_patrol_drone`, which is the robo-dog, in the `police` family palette.
- **Precinct 9:** `zone_district_922_911` and its rooms (`zone_mq_precinct_*`), with Kohl, Pryce and Marlow.
- **Roaming:** PATROL and ROAM in `server/engine/ai-behaviour.js`, with `npcWanderTick`.
- **Feeds:** `buildCameraSnapshot(zoneId)` and `camera_cut` in `plugins/broadcast`, and the camera-view screen in `gl/room-renderer.js`.

## Decisions (2026-12-08)

| Question | Answer |
|---|---|
| Unit model | Hybrid. A few real server units per beat, which see you, arrest you and show in text, plus extra clock-driven ambient units in GLASS only, for numbers. |
| Roughing up NPCs | Real consequences: a search can take items, a beating can injure, and an NPC can be hauled to Holding for a while. |
| Plate cameras | Pole-mounted ALPR units at junctions: a black box under a small solar panel. |
| Feed board | Phase 2. Patrols and cameras come first. |
| Precinct | Precinct 9 at 922,911. The foot shifts start and end there. |
| West beat | Every Coldwater city tile west of the centre column. |
| Roster in 3D | Foot officers, the K9, the scout drone and the heavies. |

## Beats

| Beat | Ground | Units | From |
|---|---|---|---|
| Slum foot | `slum` district (Old Coldwater) and the slums south-east of it | 2 pairs of Patrol Officers by day, 3 by night; a Trooper pair after dark | Precinct 9 |
| West K9 | Coldwater tiles west of the centre column | 2 K9s | a kennel van parked at a junction |
| West air | the same | 2 scout drones at rooftop height | none |

A beat is content: one `content/patrol_beats/<id>.json` per beat, listing its tiles (or a rule such as `{ region, xMax }`), its unit ids, its shift hours and its home zone. The plugin reads beats, never place names, so Coldwater stays out of the code.

## Server: `plugins/patrol`

- **Real units** are NPCs with `flags.police` and `flags.patrol = <beat id>`. They walk a beat route with the existing PATROL behaviour, so `policeSpot` already makes them arrest a wanted player. The plugin adds no arrest path of its own.
- **Ambient units** aren't rows. Like the birds, they're a pure function of the beat and the clock in `client/shared/patrol-day.js`, which server and client both import. The server needs them only to say "a K9 pads past" in room text, from the same function, so the text matches the 3D.
- **Shakedowns** run on a scheduler tick, run only while somebody is online (`hasActivePlayers()`), every few minutes per beat. A real unit on a tile with a local NPC picks one of:
  - **Stop and search:** the NPC's `flags.carry` loses an item, which goes to the Precinct's evidence locker.
  - **Rough-up:** the NPC is hurt (an `injured` status that clears in hours) and its relation to SPECTER drops.
  - **Haul in:** the NPC goes to the cells under Precinct 9 through the jail plugin's `LOCK_UP_NPC`, and is let out later ([systems-jail.md](../systems-jail.md)). (It was Holding for a game day until 2026-12-25.)
  - Each is room text and a beat to the client for the 3D clip. RAM state plus a coalesced write; no awaited query on the tick.
  - Never a quest-giver mid-quest or a shopkeeper during their own shift hours. A `flags.no_shakedown` opts a named NPC out.
- **Ignoring you:** a unit only looks at you through `policeSpot`. Without stars, the most you get is a line ("The officer looks you up and down and moves on").
- **Flying:** scout drones count as witnesses (like a camera) but can't arrest; at 1★ and up one tails you and calls a ground unit, which is the ★2 drone tier wired to the patrol.

## WARDEN cameras

- Each pole is a `security_devices` row on the police network (`is_police=1`) with `kind: 'warden'`, so it already witnesses crime through surveillance. Sited by a script at Coldwater main-street junctions, written to `content/security_devices/`.
- A WARDEN reads number plates: a flagged vehicle that passes adds heat. That feeds the vehicle systems later and isn't in phase 1.
- `sweep` finds them, and destroying one is a witnessed crime if another camera sees it.
- GLASS draws them from the device rows near the eye, as street furniture, with a faint IR glow at night.

### How a WARDEN behaves

The camera head pans and tilts on the pole, and its lens telescopes in and out. It has three states:

| State | What it does | Where it comes from |
|---|---|---|
| **Scan** | Sweeps the junction slowly from side to side, pausing at the ends; the lens racks in and out as it pauses; an amber scan lamp under the lens, dim, throws a patch of amber light on the pavement where it's looking, so the sweep reads from down the street | The clock and the device id, so every client sees the same sweep with no messages |
| **Track** | Now and then it locks onto a player walking past: the head follows them, the lens zooms in, and the status light goes steady amber. It lets go after a few seconds or when they leave the tile | A client choice for a player with no stars, made from the device id, the player id and the clock so everyone sees the same camera follow the same person. It's look only, with no gameplay effect. A wanted player in view is always tracked |
| **Alarm** | The beacon on top flashes red (two quick flashes and a gap), the scan lamp turns red, a small rising whoop sounds from the pole every 0.9 s, and the head stays locked on the suspect | The server, when this camera witnesses a crime or sees a wanted player. A beat names the device and the target, and the alarm stops after about 10 s or when the target is out of sight |

- In text: "The WARDEN on the corner swivels to follow you, its lens whirring out." when tracked, and "The WARDEN on the corner whoops and flashes red." on an alarm. Both are said only to players on the tile, and the tracking line at most once per visit.
- The alarm sound is a SIREN cue played at the pole's position and falling off with distance, on the sfx bus. The page plays it (warden-view.js `hornLoop`), never the paint: on foot the street is painted in a worker with no audio, and the page passes each `warden_alarm` on to that worker and its build thread (foot-host.js `footWardenAlarm`), which pose the poles there.
- The head and lens are separate pieces of the model, moved each frame (pan, tilt and lens length); only the pole and the box are static mesh.

## The response (built 2026-12-18)

What a camera or an officer sees becomes stars in plugins/surveillance, and the stars send units. They don't appear at the scene: a patrol unit nearby is pulled off its beat first, and the rest start six to eight streets out and run in, so a walker sees them come round the corner. Mostly officers; a K9 comes with them on a quarter of pursuits up to three stars, never alone. Near enough, an officer offers Surrender, Engage or Flee. The numbers and the rules are in [systems-surveillance.md](../systems-surveillance.md) ("The response walks in", "Apprehend").

An officer sent on foot runs, at 4.5 m/s (`STREETFOE_TUNE.RESPOND_MS` in plugins/streetfoes), so the pursuit gives an officer a tile every 4 s whether the suspect's on foot or not (`ON_FOOT_CHASE_S`), and a K9 still covers two tiles to its one. The run is the `Chase` gait in [actor-gait.js](../../client/game/js/panels/actor-gait.js): a stride near three metres at about 195 steps a minute, both feet off the ground between steps, the hips riding level and low through each stance and lifting in the air. The crowd's body plays it baked as `run` (actor3d.js, stood on its own floor so it leaves the ground) and the close-up figure plays the gait itself, so the two take the same steps. [glass/street-gait.js](../../client/game/js/panels/glass/street-gait.js) moves the officer at the pace the server moves it, measured between its once-a-second steps, and switches to the run above 2.3 m/s and back to the walk under 1.8 m/s, so it sets off walking, breaks into a run and pulls up to a walk before it stops. Every change of clip is inertialized in the close-up figure and crossfaded in the crowd's, as any other. Gates: `gaits.mjs` (the planted foot), `actors.mjs` (the bake's run, its stride and its time in the air), `actor-blend.mjs` (into and out of the run) and `street-gait.mjs` (an even pace, one start, no flicker).

## In 3D

| Unit | Model | Work |
|---|---|---|
| Patrol Officer, Trooper, Heavy, Arbiter | `bestiary.js` (built) | Draw them in the street layer as people, not foes, when they're on patrol; walk, idle, search and baton clips |
| K9 | `enemy_wanted_patrol_drone` (built) | A big shepherd's size, rigid parts on 27 bones posed on the GPU (`gl/k9-rig.js`): idle scan and sniff, menace, a stalking walk, a gallop, the pounce and the collapse |
| Scout drone | the Architect Scout Drone's hexagon (`enemy_architect_drone`, built) as a new `enemy_specter_scout` in the `police` family | Repainted in SPECTER-PD's black and purple (`client/shared/pd-colours.js`) with a red and blue strobe and a searchlight cone; bob and bank; flies at rooftop height. The Architect's own black-and-gold drone stays its own and rare |
| WARDEN pole | new street-furniture piece | Pole, black box and solar panel as static mesh; a pan-and-tilt head with a telescoping lens, a status light, an amber scan lamp with its patch on the pavement, and a red beacon that move each frame (see "How a WARDEN behaves"); LOD to a line far off |

Shakedown clips play on both figures (built). The NPC stands an arm's length off the officer, facing it: hands up for a search, cowering for a rough-up. A rough-up's blows (`ROUGH_BLOWS_S`) are the officer's baton and fists, solved onto the NPC by the same strike IK as a fight (fight-strike.js). Each lands on the NPC's figure as a hit with the part knocked along the blow, and the last puts them down on the pavement for `DOWN_S`. The server sends the officer's target as `sk` on its foe record and the NPC's state as a `shake` street pose; the contact time is worked out in the view. The phone keeps the ambient units out, as it does street life.

## Phase 2: the Precinct board

The Precinct's bullpen gets a wall of feeds built on `buildCameraSnapshot` and the room-renderer camera screen: every WARDEN pole and every patrol body-cam. Police and Ascendants can open it, from the bullpen or by tablet. Anyone else gets in by hacking the police network from a planted device or a WARDEN pole. Hacking leaves a trace and puts heat on a failure. To be designed once phase 1 has shipped.

## Settled 2026-12-08

- **Poles** stand at main-street junctions only, not every crossing.
- **The K9** is faster than an officer when you run. In the pursuit step it moves two tiles to an officer's one, so running from a dog only works with a vehicle, by water or through a door.
- **Stepping in** works both ways. Helping the cops earns SPECTER standing and costs street rep with the locals. Stopping them earns street rep, costs SPECTER standing, and is a witnessed crime (a star) if a WARDEN or an officer sees it.
- **Name:** the plate cameras are **WARDEN** (Wide-Area Recognition, Detection & ENforcement): "a WARDEN pole", "WARDEN flagged your plate". The device kind is `warden`.
