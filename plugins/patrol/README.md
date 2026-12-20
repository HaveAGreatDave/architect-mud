# patrol

**Status:** phase 1 built: beats, units on the street, shakedowns, `assist` and `intervene`, the WARDEN alarm. The ambient-only units and the Precinct feed board are design ([specter-patrols.md](../../docs/proposals/specter-patrols.md)).

SPECTER-PD walks the streets whether or not anybody is wanted. RAM only: no table, no query on the tick.

## Beats

A beat is content: any zone carrying `flags.patrol_beats`, an array of:

| Key | Meaning |
|---|---|
| `id` | The beat's id. |
| `tiles` | Which street tiles it walks: `region`, and `districts`, `not_districts`, `x_min`, `x_max` as needed. Only street landings that aren't buildings. |
| `day`, `night` | The roster, `[[enemy template id, count], …]`. Night is 20:00 to 06:00 game time. |
| `shakedown` | Optional: `every_s` (an officer's wait between shakedowns) and `kinds` (weights for `search`, `rough`, `haul`). |

Precinct 9 (`zone_district_922_911`) carries the three beats: Old Coldwater on foot, and the west half of Coldwater for the K9s and the scout drones.

## Units

- A unit is an enemy instance of its template, made passive with no graph: it notices nobody and starts nothing.
- Officers and K9s get `flags.police`, so surveillance's `copInZone` sees them: they witness crime, and its `policeSpot` arrests a wanted player (submit or run at 3.5 stars or less, a radio call above). Scout drones get `flags.patrol_eye`: they witness and can't arrest.
- It walks its beat tile to tile at `PATROL_TUNE.SPEED_MS`, stopping now and then, and changes zone as it crosses (`moveEnemyToZone`). The room hears one pass at most every 45 s.
- On the street it's in the `patrol` state, which plugins/streetfoes leaves alone and sends to walkers like any enemy; GLASS draws it from its `gl/bestiary.js` recipe. If a player attacks it, streetfoes runs the fight, and once it's walked home it goes back on patrol.
- The K9 hunting a wanted player runs at twice an officer's pace (surveillance `spawnHunter`).

## Sent to a crime

plugins/surveillance may pull a unit off its beat to answer a crime nearby (`patrolToPull`): it gets `flags.hunter` and the pursuit's graph, `stepUnit` leaves it alone, and the pursuit's end removes it, when `staff` makes a fresh one for the beat.

## Shakedowns

An officer reaching a tile with a local on it may start one (`SHAKE_P`), at most one per tile. It lasts `SHAKEDOWN_S`, and then:

| Kind | What it does |
|---|---|
| `search` | The NPC is annoyed for ten minutes. |
| `rough` | The NPC loses `ROUGH_HP` of its hp and is crying for half an hour. In GLASS the officer swings at them on `ROUGH_BLOWS_S` and each blow lands on them; the last puts them down for `DOWN_S`. |
| `haul` | The NPC goes to Holding for a game day (`_heldBy = 'patrol'`, which the NPC ticks skip), then back home. RAM only, so a restart sends them home. |

Police, `flags.no_shakedown`, animals, the fearless, vendors, shopkeepers and quest-givers are left alone.

In GLASS the officer's record carries `sk`, the street token of the NPC it's working on (set from `e._shake`), and the NPC's street actor carries the `npc.streetPose` answer `{ k: 'shake', by, kind, t, n, down }`. windshield.js puts the NPC an arm's length off the officer, solves the officer's blow onto them and plays the hit when it lands.

- `assist`: the shakedown lands at once, a search turning into a beating. +3 `specter_standing`, -3 `street_rep`, and the NPC thinks less of you.
- `intervene`: the NPC gets away. -5 `specter_standing`, +3 `street_rep`, the NPC thinks more of you, and the `obstructing_police` crime unless your standing is 40 or more.

Both standings are player flags, -100 to 100.

## WARDENs

The poles are `security_devices` rows of kind `warden` on the police network (`scripts/content/warden-sites.mjs`), and `client/shared/warden-sites.js` lists them for the client and this plugin. Surveillance counts them as cameras.

- **Scan:** GLASS draws the head's amber scan lamp and the patch of amber it throws on the pavement where the lens looks (`warden_spot`), from the clock like the sweep.
- **Alarm:** a crime witnessed on a pole's tile (`crime.witnessed`), or a wanted player standing on it, sends `{ type: 'warden_alarm', id, px, py, s }` to the players there and an ambient line at most every `ALARM_LINE_MS`. GLASS flashes the red beacon and plays a small whoop from the pole.
- **Tracking:** `wardenTrackWindow` (`client/shared/warden.js`) decides whether a pole picks a walker up in a ten-minute window. On entering its tile the walker gets the line, once a window, and GLASS turns the head to them.
