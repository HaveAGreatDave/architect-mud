# World, Ambience, Sound & Scheduling (As Built)

Live world state, zone navigation, ambient events, sound propagation, spawning, the minimap, the
scheduler, and balance tunables. Primary files: [world.js](../server/engine/world.js),
[sounds.js](../server/engine/sounds.js), [scheduler.js](../server/engine/scheduler.js),
[tunables.js](../server/engine/tunables.js), [commands/describe.js](../server/engine/commands/describe.js),
[commands/movement.js](../server/engine/commands/movement.js).

## In-memory world state

[world.js](../server/engine/world.js) holds the live mirror of the DB (the DB remains source of truth):

```
world = { zones, players, enemies, npcs, corpses, spawnTimers,   // all Maps except transientZones
          apartments, doors, orgs, orgMembers, zoneControl, orgAssets, orgVentures,
          maps, furniture, regions,
          transientZones }   // Set of synthetic non-DB zone ids (registerTransientZone)
```

Zones carry live membership Sets (`players`, `enemies`, `npcs`, `corpses`) layered over the DB row.
`initWorld()` loads zones, NPCs, spawn templates, apartments, and the global ambient pool at boot.
`reloadZone(id)` re-reads a single zone while preserving its live membership Sets — this is what the
dev panel's "reload" uses so editing a zone doesn't evict the players standing in it.

### Room names inside a building (as built)

A room inside a building is shown to the player as **"Building - Room"**: "Embassy Hotel & Bar -
Lobby", not "Lobby". It's a display rule, not a naming rule. `roomDisplayName(zone)` in world.js
composes it, and the room header in `describeZone` (which is where the client takes its room title,
the mobile name bar and the `$zone` macro token), the minimap and map tiles, ghost look and the
light view all use it. The stored `zone.name` doesn't change, and everything that matches or keys
on a name (`go <name>`, SIFT, the exit list, the power grid's labels) still reads the stored one.

- **Which rooms.** A zone flagged `is_interior` or `is_apartment` and off `map_world`, with a
  `flags.building_name`. A room without one borrows its facade's through `flags.world_exit_zone`.
  Street tiles, facades and the Under show their own name.
- **No doubling.** Stored names come in several shapes, and `composeRoomName` (text.js) takes an
  existing prefix off before putting the building back: "The Codfather: The Landing Hall", "Unit 4,
  Marrow Street" plus an em dash and "Utility Room", "Corbett Mansions, Unit 4A" and "Grounds for
  Concern Roastery" all lose theirs. The prefix matches with or without the building's "The", so
  "Echelon" plus a dash and "Bridge" in The Echelon reads "The Echelon - Bridge".
- **A room named for its building** (a storefront shop room) shows the name once.
- **The separator is a spaced hyphen.** An em or en dash left between words in either name is shown
  as " - " too, so the composed name never carries one.

So a new room can be named just for the room ("The Cold Store"); a building prefix in the stored
name is harmless but adds nothing. About 270 interior rooms still carry neither a `building_name`
nor a `world_exit_zone` (the embassy's upper floors and flats among them) and show their bare name.

## Movement

`cmdMove` ([movement.js](../server/engine/commands/movement.js)) resolves the destination via the exits
substrate (below), updates the live membership and `players.current_zone`, persists the new zone, and
broadcasts departure/arrival events (with the opposite-direction phrasing where applicable). Entry
applies zone radiation (see [systems-survival.md](systems-survival.md)). `go <name>` resolves **any named
connected destination — building, interior room, or plain exit with a zone name** — via
`resolveNamedDestination` ([describe.js](../server/engine/commands/describe.js)), handling exact,
unique-prefix, and ambiguous matches, and passes the resolved target back into `cmdMove`
(`opts.targetZoneId`) so a name reaches a
specific exit even when several share a direction.

### The exits substrate

> **`zones.exits` is still the source of truth the engine boots from.** As of the map
> pipeline's step 6 there is a second, generated representation — `zone_edges`, the whole
> traversal graph projected at build time from grid geometry plus `content/connections/`
> ([spec §2.2/§7.5](proposals/map-pipeline-spec.md)). Nothing at runtime reads it yet;
> `content:lint` and regress hold it to `exits` on all 21,203 edges so that it *can* be
> read later. **Do not add a reader** — when the cutover happens (spec §5) the merge
> happens once, at boot, the same way `zone_exit_overrides` already merges, and the
> accessors below do not change shape.

A zone's `exits` is a direction-keyed map whose value is **either a zone-id string (the common single
exit) or an array of zone-ids when a direction holds two or more exits** (e.g. two `north` exits to
different zones). Storage stays backward compatible — single exits are bare strings and a direction only
becomes an array when a second exit is added. **All reads go through
[server/engine/exits.js](../server/engine/exits.js)** — never index `zone.exits[dir]` raw (that's the
split-source bug class): `exitTargets(zone, dir)` → always an array; `allExits(zone)` → flat
`[{dir, target}]`; `neighborZoneIds(zone)` → flat destination list; `primaryExits(zone)` → dir→first-id
map for the client minimap (grids are spatial and can only place one cell per cardinal); mutation via
`addExit`/`removeExit` (collapse to string at one target, expand to array at 2+). The dev panel keeps a
byte-identical mirror in `client/devpanel/js/core/state.js`.

**Only non-cardinal directions (`in`/`out`/`up`/`down`) may be authored with multiple exits** — cardinals
(`north`/`south`/`east`/`west`) map to grid cells and can't hold two, so the dev-panel exit builder culls
a cardinal once it has an exit and stacks only `in/out/up/down` (`MULTI_EXIT_DIRS` in
`client/devpanel/js/panels/zones.js`). The accessor and movement law stay shape-agnostic (they handle an
array on any direction), so this is an authoring policy, not an engine constraint.

When a player types a bare direction that has 2+ exits, `cmdMove` opens a **numbered SIFT picker**
("Several ways lead up." → `[1] … [2] …`). The exits are numbered in a **stable order (destination
name)** via `orderedExitCandidates`, so three inputs always agree on which is #2: replying `2` to the
picker, the inline shortcut **`up 2`** (jump straight to the Nth exit without seeing the list —
`exitIndexOpts` on the `in/out/up/down` handlers and in `cmdGo`/`go up 2`), and a repeated look. Picking a
number moves **straight to that destination's zone id** (the selection state carries `moveDirection` +
`candidate.id`; the intercept in `commands/index.js` calls `cmdMove(dir, …, { targetZoneId })`) — never a
`go <name>` text round-trip, which fails on long or duplicate destination names. `go <name>` still works
independently via `resolveNamedDestination`. **Clicking an exit link** in the game client sends
`go <name>` (the link carries `data-dest`; `data-target` stays the raw direction for the dpad highlight),
so a click lands on that specific location by name rather than firing the bare direction and reopening the
picker. Doors bind to one specific exit via `doors.target_zone`
(NULL = legacy, resolves by `(zone_id, exit_dir)` alone); pass the resolved target to
`getDoorForExit(zone, dir, targetId)`. **Known limits:** the Studio's map
and the minimap are single-exit-per-direction by geometry; and
player-facing door commands still disambiguate two doors sharing a direction by direction only, not
destination name.

NPC and enemy movement flows through the shared `moveEntity` ([ai-behaviour.js](../server/engine/ai-behaviour.js)),
which mirrors `cmdMove`'s depart/arrive announcements (same phrasing, door handling, follower-drag) for
both graph-driven and fallback-wander NPCs. Enemy spawns announce via `pickSpawnMessage` (scheduler and
dev-panel spawn alike, gated on players present); NPC respawn and MIS flee-to-home announce arrival at the
destination. Admin teleports (dev-panel and phase-shift) broadcast both departure and arrival. The intent
is that **every** arrival/departure — player, NPC, or enemy, including spawn/respawn — emits a `zone_event`;
the only silent path is corpse/enemy *expiry* (cleanup, not a move).

`describeZone` is the heavy renderer: light level gating (8-step ladder blazing→bright→clear→dim→gloomy→dark→murk→pitch-dark; darker levels degrade what's visible — gloomy drops ground items, dark hides creatures/items, murk also hides NPCs, pitch-dark leaves only feel-for-exits — via the `LIGHT_GATE` table),
danger/RAD/SANCTUARY tags, building-discovery flavour, apartment status, the Custodian outcast/turret
response, ground items, furniture, windows, exits, other players, NPCs, enemies, and corpses. It fires
the `zone.describeRoom` plugin hook for optional injected prose.

**Zone properties are tags, danger is inferred (2026-07).** `zones.flags` is the catalog-validated
zone tag bag (see [tags.md](tags.md)); the legacy `danger_rating`/`pvp_enabled`/`radiation_level`/
`is_safe_zone` columns are gone. The header's `[SAFE]…[LETHAL]` chip is **inferred** by
`engine/danger.js` — max enemy threat among the zone's `zone_spawns` (`hp_max + 8 × avg weapon dmg`,
bucketed at 60/100/180), floored by heavy `radiation` (≥25 → high, ≥40 → lethal), overridable with a
`danger` tag, forced `safe` by `sanctuary`. The inference is cached on the world zone object at boot
and recomputed on spawn edits (`computeZoneDanger` in `world.js`). PvP is the default law everywhere;
the `sanctuary` tag registers zone protection through the protection substrate (`engine:sanctuary`
provider) and additionally grants safe sleep, AI safe-flee targeting, and spawn suppression. NPC
wanderers avoid zones whose inferred danger is high+.

**Mobs walk on exits (the adjacency law).** `moveEntity` — the single writer for every
NPC/enemy tile change — refuses a step between two zones with no exit between them, drops
the entity's cached route, and logs one throttled warning per entity per hour. Nothing that
walks ever means to jump: patrol, commute, flee and roam all consume a `findPath` route one
link at a time, so an unreachable destination means the route went **stale** (something else
moved the entity out from under it). Moving there anyway was silent-but-visible — the arrival
and departure lines lose their direction ("X leaves." rather than "X heads north."), which is
the tell. Two legitimate exceptions: a destination one step past an **enterable facade** is
retargeted to the facade so the ordinary swap forwards it (front-door lock included — this is
how an escortee follows a player indoors), and `opts.teleport` is the opt-in for callers that
genuinely mean a jump and narrate it themselves (a summoned consort, the jail shift swap, a
talk-show guest appearing from backstage).

### Movement pacing (stamina) — the `pacing` plugin

Movement is paced so the large map feels large, via the **pacing** plugin (see
[plugins.md](plugins.md)) — attached at the move seams, not baked into `cmdMove`. Two layers:
a **walk cadence** (a per-step cooldown, the `pacing:cadence` move gate — tuned so reading pace
never trips it but direction-spamming is paced; walking costs no stamina), and a **`sprint` toggle**
that spends stamina per step for a faster burst cadence, auto-dropping to "winded" below a floor
(hysteresis: can't re-enable until stamina recovers).

**Steps queue, they don't bounce.** When a step arrives before the cadence elapses, the gate doesn't
reject it — it enqueues `{direction, opts}` (up to a cap) and returns a **silent** block
(`{block:true, silent:true}`; `cmdMove` then returns `null` instead of an error line — the one small
engine seam this needs, see [movement-gates.js](../server/engine/movement-gates.js)). A
self-scheduling drain replays each queued step through `cmdMove` exactly when the cooldown clears,
pushing the result to the player's own socket via `sendToPlayer`. So `n n n e` walks you along at
cadence instead of throwing a wall of "catch your breath" errors; a wall (locked door, encumbrance)
ends the run and drops the rest of the queue. System moves (`opts.bypassEncumbrance` — shove,
`.gohome`, follower drags) and drained steps (`opts._pacingDrain`) skip the queue. The sprint spend +
`sta` HUD push + cadence-clock stamp happen on the `zone.entered` event (gates can't broadcast).

The plugin holds these **transient** (in-memory, never-persisted) fields on the live player, in the
same spirit as `player.posture`: `player._lastStepAt` (epoch ms of the last committed step — the
cadence clock), `player._sprinting` (the toggle), `player._winded` (set on auto-drop; blocks
re-enabling sprint until stamina recovers), `player._moveQueue` (pending steps), and
`player._moveTimer` (the armed drain handle). Only `cmdMove` threads `opts` into its `zone.entered`
emit; scripted/elevator moves emit without it and so read as normal (non-exempt) steps.

## Ambient events & sound

### Ambient pool

`getRandomAmbient(zoneId)` resolves **three rungs, in order**: a zone's hand-authored
`ambient_events` (loudness 1.0, picked uniformly), then the global weighted pool named by
`flags.ambient_pool`, then the global weighted pool keyed by `ambient_theme` (default `indoors`).
A per-zone recent-window of the last 5 messages avoids immediate repeats.

**Why the middle rung exists (2026-08-22).** The region builders used to stamp a sub-area's whole
ambient array onto every one of its tiles, which is the top rung doing a job it was never for — that
rung is for prose written for ONE room. Measured across the world, 11,633 generated fill tiles carried
29 distinct arrays between them: 9MB of every cold-start world load to say 243 things, and half of the
`zones` table. Those lines now live once, in `global_ambient_events`, under a pool name the tile points
at (`deadwater_the_wide_quiet`, `scarletwastes_hardpan`). Behaviour is unchanged by construction — the
rows were written at `loudness: 1.0` and a uniform weight, which is exactly what the per-zone rung did.

**Two keys, deliberately.** `ambient_theme` answers *what kind of place is this* and has other readers
(ambient-life gates its routines on it, `knock` tests it for `indoors`), so it has to keep meaning the
handful of broad kinds it means today; `flags.ambient_pool` answers *which voice do these tiles speak
in*. Pool first, theme second, so a tile naming an empty pool drops to its theme rather than going
silent. The 260 blobs that sat on 272 tiles were left exactly where they were — those are genuinely
per-room, and sweeping them up too would have killed the rung.

⚠ `ambient_events` is on the zones **`omitWhenNull`** list (server/models/content-registry.js). It has
to be: a key merely missing from a content file means *don't touch this column*, so the first run of
the migration left all 11,633 arrays in the database, the top rung went on winning, and nothing looked
wrong — the pools hold the same lines, so ambience kept working and the change appeared applied while
saving nothing. `ambientTick` (every 45s) fires for
~40% of populated zones, after first trying the `zone.describeAmbient` plugin hook (used by the weather
plugin). Exterior zones in active weather may additionally layer a weather-themed ambient.

### Interrupts

A loud sound registers in `zoneInterruptLoudness` for a few seconds (`registerInterrupt`); quieter
ambients are suppressed while a louder sound is "in the air" (`getInterruptLoudness`, with lazy expiry).

### Propagation

[sounds.js](../server/engine/sounds.js) models distance with inverse-square intensity
`loudness / (d² + 1)`:

- `getSoundReach` BFS's zone exits out to the furthest zone where intensity exceeds `HEAR_THRESHOLD` (0.5).
- `dropWords` muffles by randomly dropping/eliding words proportional to attenuation (up to ~55%).
- `distancePrefix` labels remote sounds *Nearby,* / *In the distance,* / *Faintly,*.
- `propagateYell` is the all-caps variant; the sender is excluded from the origin broadcast and gets
  their own echo from the command.
- `propagateAudio` is the audio-cue variant: gain falls a third per room and to a ninth more
  across a closed door. Each room away gets `hops`, `from` (the doorway it came through),
  `shut` (closed doors crossed) and `room` (the source room's reverb, from the resolver the
  audio plugin registers with `setRoomSpaceResolver`). The client turns these into pan,
  distance and wall filtering; see [the wall](systems-procedural-audio.md#the-room-the-wall-and-the-drive).

> **Minor bug** (QA report): `dropWords` does a throwaway first random pass only to test emptiness, then
> a second independent random pass for the actual output — the validated string isn't the one returned.

> **Future / unwired (drift audit):** two authored surfaces are intentionally *not* consumed yet and are
> kept pending a design pass — don't assume they do anything:
> - The **`sounds` definition table** (name/category/descriptions/loudness) is authored in the dev panel
>   but no engine path ever `SELECT`s it to emit a sound; sound emission today is code-driven via
>   `propagateSound`. Wiring a tag/event → `playSound(name)` lookup is the open task. (The unread
>   `sounds.tags` ghost column was dropped.)
> - Window **`visibility`** is authored on a window but every consumer reads only `light`; peer-through
>   keys off the window's presence, not this value. Either wire it into peer/look opacity or drop the
>   key — needs a look-through design decision first. (Carried across from the old
>   `visibility_transmission` column when windows became a flag.)

## Time, weather & environment

The environmental runtime lives in [environment.js](../server/engine/environment.js): the game clock, day/night phase, the moving weather field, apparent temperature, indoor HVAC, and the power/lighting sim (power grid detail is in [architecture.md](architecture.md) §"Environment System", not repeated here). All live state is held in the in-memory `state` object; Postgres is only written on ticks and dev-tool calls. The 7-day forecast and the drifting weather field are **owned by the weather plugin** ([plugins/weather/index.js](../plugins/weather/index.js)), injected into the engine via hooks — see the weather row in [plugins.md](plugins.md).

### Game clock

The clock is a single `world_clock` row (`id = 1`). `state.minutes` is minutes-since-midnight (server-authoritative). It advances at `state.timeScale` **game minutes per real minute** — the game-speed knob (default `1` = the historical 1:1 clock; `3` = an 8-hour real day). On boot `initEnvironment` catches up on downtime: elapsed real time is scaled to game-minutes, whole missed game-days replay `tick24h` (capped at `MAX_CATCHUP_DAYS = 30`), then `state.minutes` jumps to the exact game-minute.

**Game speed (`timeScale`).** Persisted in `world_clock.time_scale`, published to [gametime.js](../server/engine/gametime.js) — the single source of truth every duration-scaling system reads (`getTimeScale` / `gameMsToReal` / `realMsToGame`). Set live from the dev panel's Time/Weather → **Game Speed** card (`POST /environment/time/scale` → `devSetTimeScale`), which re-anchors the clock with no time jump. The whole world scales off this one value: the day/night clock and calendar, weather ticks, NPC shift scheduling, survival decay (hunger/thirst/body-temp), drug tolerance/addiction recovery, jail sentences & evidence purge, vendor grudges, ATM refills, the hololock lockout, and the two once-per-game-day jobs driven by the `environment.dayRollover` event: `dailyMaintenance` (corpse/ground-item/stain cleanup, vendor restock) and **rent collection** — billed every `RENT_PERIOD_DAYS` **game**-days off the game calendar (`apartments.rent_due_date`), so at 3× rent falls due ~every 2⅓ real days. Deliberately left on **real-world** cadence: the 1s combat tick, ambient/flicker/banter pacing, and minigame windows (hololock pending-TTL).

- **Phase** (`phaseForMinutes`): `dawn` 05:00–07:00, `day` 07:00–17:00, `dusk` 17:00–20:00, `night` 20:00–05:00 (wraps midnight). `ambientLightForMinutes` returns 1.0 in day, 0.0 at night, and ramps 0↔1 across dawn/dusk. `diurnalOffset` is a cosine temp swing peaking +5°C at 14:00, troughing −12°C at 02:00 (amplitude 8.5, midpoint −3.5), added to the base `state.tempC` everywhere temperature is read.
- **Season** (`seasonForDate`): derived from calendar month via `SEASON_BY_MONTH`.

### Tick cadences

Scheduled in `scheduleTicks` off [scheduler.js](../server/engine/scheduler.js). The **`1m` driver is the single time engine**: it advances the clock by the scaled game-minutes elapsed and fires the environmental (`tick30m`) and world (`tick24h`) ticks on **game-minute boundaries** — every 30 game-minutes and every game-day crossed — so they scale with `timeScale` and the date/phase/streetlights can never desync from the sped-up day. Neither is registered on the real `30m`/`24h` cadence; don't add them there.

- **1m** (`tick1m` driver) — advance `state.minutes` by elapsed game-minutes, persist, fire `tick24h` per game-day and `tick30m` per 30-game-minute boundary crossed, `stepIndoorTemps`, broadcast `environment.clockTick` + per-zone `environment.zoneTempTick`, flicker overloaded zones.
- **30s** — `advanceWeatherField()` (advect the field one step), `broadcastZoneWeather(occupied)` to occupied outdoor zones, and snap streetlights for those zones (in-memory; no DB writes).
- **5m** (`tick5m`) — brownout redistribution; only runs when ≥1 zone is `overloaded`.
- **tick30m** (per 30 game-min) — recompute `ambientLight`/`phase`, reconcile streetlights map-wide (`syncStreetlights` → lights on where powered and `zoneAmbientVisibility < VISIBILITY_DIM = 0.35`), roll global precip on/off against `forecast[0].precipChance`, broadcast `environment.sync`, fire `environment.tick30m` / sunrise / sunset hooks.
- **tick24h** (per game-day) — advance calendar, fire `environment.advanceWeather` (plugin shifts the forecast and re-seeds the field), run the power sim, broadcast `environment.daily`, emit `environment.dayRollover` (drives engine `dailyMaintenance`).

### Forecast (plugin-owned, seeded, 7-day)

`generateWeatherForDate(dateStr, climateProfile)` is deterministic: a `mulberry32` PRNG seeded off `"weather:<date>"`. Each day yields `{ weatherType, tempC, precipChance, windKph, humidityPct }`:

- **Type** from a precip roll (`precipTypeForTemp` → rain/thunderstorm/sleet/snow/blizzard by temp) or, on dry days, overcast/cloudy/fog/haze/clear scaled by `precipChance`.
- **Temp** = monthly/seasonal base + an **autocorrelated anomaly** (`tempAnomalyC`, weather plugin):
  three-plus octaves of smooth value noise over the day index (periods 25 / 6.5 / 2.8 / 1.4 days) plus
  a ±2°C per-day mesoscale jitter. σ ≈ 2.7°C, range ≈ ±9°C, **mean day-to-day change ≈ 1.6°C**.
  Still a pure function of the date, so a day forecast a week out matches the day itself. The
  autocorrelation is the point — hot and cold spells persist for days rather than being rerolled
  independently; single-day drama belongs to the
  [extreme-weather severity/event system](systems-weather-extreme.md), not to this curve.
- **Wind** (`windForDay`) = base wind × a per-type ceiling (`WIND_BY_WEATHER`: fog/haze calm, storms/blizzards gale) × a rolled daily windiness (~15% calm, ~15% gusty).
- **Humidity** (`humidityForDay`) = base ± type shift (fog/rain wetter, clear drier) ± jitter.

Bases come from the active **climate profile** (`monthly_temp_c` / `monthly_precip_chance` / `monthly_wind_kph` / `monthly_humidity`, indexed by month) when set, else the `SEASON_BASE_*` fallbacks. The forecast lives in `weather_forecast` (7 rows). At boot `loadForecast` generates it if empty; `environment.advanceWeather` shifts it forward one day and appends a freshly generated day 7. `forecast[0]` is authoritative for the current day — `getWindKph` and `getHumidityPct` read from it.

### Moving weather field

A handful of drifting cloud/precip/storm **cells** over the outdoor map (`map_world`), owned by the plugin, fully re-derivable from `(date, forecast[0])` — no DB table, no per-tick writes. `seedField` builds the day's cells (`systemsForForecast`) from `forecast[0]`: cell count/intensity scale with weather type + `precipChance`, and every cell drifts along one seeded prevailing wind whose speed scales with `windKph` (calm ≈ 0.05 → gale ≈ 0.35 grid-units per 30s). `advectField` (the 30s tick) drifts and torus-wraps them. `sampleWeatherAt(gx, gy)` returns `{ cloudCover, precipRate, precipType, tempOffset, stormIntensity }` — a cell pulls temp down by up to `K_TEMP = 4`°C at its core (smoothstep falloff).

⚠ **A cell is sized in TILES, and its count scales with the area it is scattered over.** Until 2026-09-10 the radius was `span * (0.22 + rand() * 0.18)` — a fraction of the extent of the *whole* outdoor map. That reads as scale-independence and is the opposite of it: every cell in the world grew whenever a region was added anywhere. When Coldwater was the map, `span` was 92 and a cell came out 20-37 tiles across a 93×52 region — a front with an edge that crossed you. Deadwater, Terminus and the Scarletwastes (2026-08-11/12) sit far apart on a shared bounding box, which stretched `span` to 513, so a cell became **113-205 tiles**: two to four times wider than all of Coldwater, and always taller than the map. Nothing broke and nothing was removed — every tile simply sat deep in the smooth middle of one blob with no edge to reach it. Measured over Coldwater on a rain day, 92% of tiles read the identical map-wide floor, the region's whole cloud spread was 0.018, and a tile watched for two real hours moved 0.07: a solid overcast sheet, drawn by a system that still believed it was drawing weather. `CELL_R_MIN`/`CELL_R_RANGE` restore the 20-37 tile front. The counts beside them were tuned on that same 93×52 map, so a fixed radius alone trades one flat sky for an empty one — they are multiplied by `density`, the spawn area over `CELL_REF_AREA`, which is ~17 today. ⚠ **That makes the cell list ~60 long, not single-digit** — free for the sampler (150k samples in 4 ms) and *not* free on the wire, so the flight/cab packet crops to `CLIENT_CELL_RANGE` around the viewer (see `weatherFieldForClient`).

⚠ **The cloud has a floor; the rain doesn't.** `sampleWeatherAt` *opens* at `field.baseCloud` (the day's ambient cloud: 0.4 cloudy, 0.7 overcast, 0.72 precip, 0.8 storm) and only then takes the max over the cells, so a wet day is grey everywhere. Any consumer that reads the cells alone describes a different sky from the one the ground stands under; the flight sim did that until 2026-08-31, and `baseCloud` has been on the snapshot and the flight packet since. **The floor must also rise with the weather:** it didn't until the same date (storm 0.5, rain 0.45, both *below* overcast's 0.7), so forcing Max Storm made most of the map less cloudy than a grey Tuesday. `plugins/weather/regress.js` asserts the ordering.

**Rain falls only under a precip or storm cell** (since 2026-10-03). The 30-minute roll (`state.currentPrecip`) is the map-wide "is anything falling" switch, and `localPrecip` in the engine decides where: under a cell it is the cell's rate and type, between cells it is dry. `getZonePrecip`, the per-room visibility payload, `broadcastZoneWeather` and `getWeatherMap` all call it. Before that date a `precipFloor` raised every outdoor tile to the day's headline rate, so it rained everywhere on a wet day and the cells only made it heavier. The flight packet carries `falling` (the roll) instead of the old `precipFloor`/`floorType`, and GLASS gates its rain on the cell overhead and on `falling` (`precipGate` and `sampleWeatherCells` in windshield.js; gate `scripts/shapes/rainceiling.mjs`). Nothing falls indoors: `getZonePrecip` returns dry for any `isIndoorZone` zone. **The weather WORD is per tile too.** `state.weatherType` is the day's headline and says 'rain' on every tile, so anything that tells a player what the sky is doing where they stand asks `getZoneWeatherType(zoneId)` (or `getWeatherTypeAtGrid`) instead: the room's weather line, `look sky`, window views, ambient weather lines, emotes, the stray cat, street routines, NPC banter outdoors, and the tablet's place card and wallpaper. Under a cell it is the day's word (or the cell's when they disagree on rain and snow); on a wet day with nothing falling it is the cloud overhead, so 'overcast'. `getZoneWeather` adds the icon and an intensity label for the HUD line, which the visibility payload and the 30s tick carry as `current`/`currentIcon`/`currentIntensity`; outdoors those own the HUD line and the per-minute clockTick no longer overwrites it. Forecasts, news and broadcasts keep the headline. A zone the field can't place still gets the headline. The server's `groundAccum` seed is still the day's headline, so a player who logs in on a dry tile on a wet day sees the road dry off over a minute or two.

The engine holds the sampler via `registerWeatherField` / `registerWeatherFieldSnapshot` / `registerWeatherFieldAdvance` (never imports the plugin). `fieldAt(zoneId)` samples it for a zone, returning `null` for interiors / off-`map_world` / no-sampler — every consumer then falls back to the global model:

- `getZoneTemperature` — outdoor base + diurnal + `tempOffset` (indoor zones return their HVAC temp instead).
- `getZonePrecip` — the global 30m roll gates whether precip is active at all; the field decides which tiles are actually under it (`precipType`, `precipRate`).
- `getZoneStormIntensity` — local 0..1 storm intensity (drives lightning); fallback 0.5 under a global thunderstorm/storm.
- `getZoneVisibility` — outdoor zones get extra dimming under a local cloud/precip cell (`1 − 0.5·cloudCover − 0.4·precip`), on top of the global weather + fog factors; interiors are lit only through windows.

### Windows are `zones.flags.window`

Not a table. The `windows` table bought exactly **three** windows in a world of five thousand rooms,
because authoring one meant creating a whole entity nobody wanted to create; as a flag, a residence has
a window by *being* a residence — all 119 rentable units now do.

```js
flags.window = { name, description, light, visibility }   // every key optional; {} is a plain window
```

- **Faces outdoors, always.** The old table could point a window at another *interior* zone; one row
  ever did, and supporting it meant every reader carrying a recursive light path for a feature nobody
  used. Gone.
- **⚠ The flag is authored; curtain and glass are RUNTIME.** `zones.flags` is a content column — git-owned,
  exported, diffed — so a drawn curtain must never be written back into it or every closed curtain
  becomes a content diff. State lives in a RAM map in [environment.js](../server/engine/environment.js),
  exactly the split `door.lock_state` uses, and resets to the authored default on boot.
- `getWindowsForZone(zoneId)` still returns a **list of rows in the old shape** (`{ id, name,
  curtain_open, glass_state, … }`), which is why describe/housing/movement needed no changes at all —
  and why the flag could become an array later without touching a single consumer.
- The table is dropped in `SCHEMA_SQL`; there is no `windows` content directory and no `/windows` API.

**⚠ Underground counts as indoors.** `isIndoorZone` answers true for `grid_z < 0` regardless of flags.
The Under's tiles are *district* tiles on a lower level and carry no `is_interior`, so before this every
climate question answered "outdoors" for them: a sewer was lit by the sun, went dark at night, took wind
chill, received the local rain broadcast and ran the rain overlay. Answered in the SSOT rather than by
flagging forty tiles, because a flag you must remember on every future sewer tile is a bug with a delay
on it. (`plugins/audio` keeps a local copy of the rule — it must follow this one.)

**⚠ `visibility` is perception; the client's text dimming is READABILITY. Keep them apart.**
`visibility` feeds combat to-hit, the stealth notice roll and what `look` renders. The client
separately puts a CSS `brightness()` on `#area-pane` and `#output`
([panels/environment.js](../client/game/js/panels/environment.js)) so a dark room *reads* dark.
That filter has its own floor (`DARK_FLOOR = 0.35`) and a **daylight lift**: it brightens by up to
`DAY_LIFT = 0.15` at noon, tapering to nothing at night, on the reasoning that a dark room with a
bright day around it is one you can still read in — light gets in around a door, off the street.
The payload carries `daylight` (raw sky level) and `buried` (`skyVantage(zoneId) === 'buried'`, so
The Under gets no lift — no sky to leak in) purely to drive it. **Never fix a legibility complaint by
raising `visibility`**: that quietly rebalances three systems to make text easier to read.
Individual message classes opt out of the dim entirely via `--vis-undim` (styles.css) — the rule
there is *the dim models "you cannot see the room", not "you cannot read the game"*, so things that
HAPPEN stay legible while the room description goes on dimming.

`getWeatherMap` returns a full per-zone snapshot (plus field bounds/systems) for the dev weather map. `broadcastZoneWeather` pushes local temp/cloud/precip to occupied outdoor zones each 30s and emits `weather.zoneAmbience` for the audio layer.

**Muffled rain bleed.** A tile that isn't directly under a storm cell but is exit-adjacent to one no longer goes silent: if its own local `precipRate` is below `MUFFLE_LOCAL_THRESHOLD` (0.12), `muffledNeighborPrecip` BFS's the outdoor exit graph up to `MUFFLE_RADIUS` (2) hops (mirroring the propagation shape in [sounds.js](../server/engine/sounds.js)) and borrows the loudest nearby cell's rate, attenuated `MUFFLE_FALLOFF` (0.45) per hop. `weather.zoneAmbience` carries the resulting `muffled` flag; the audio plugin cuts the precip bed's gain by `MUFFLE_GAIN_MULT` (0.5) when set. The bleed is heard, not seen: the `environment.zoneTempTick` that drives the rain overlay and the HUD line carries the tile's own rate, so a street beside a shower hears it without being rained on. Roofs and other `open_sky` zones live on interior maps (`map_id !== 'map_world'`), so they never enter `broadcastZoneWeather`'s loop at all — they always hear their own zone's precip via `getZonePrecip`'s global fallback at full, unmuffled gain.

### Apparent ("feels like") temperature

`apparentTemperature(tempC, windKph, humidityPct)`: applies **wind chill** when cold and breezy (`tempC ≤ 10 && windKph ≥ 5`, standard wind-chill formula), a **heat index** bump when hot and humid (`tempC ≥ 27`, scaled by humidity over 40%), and a damp-cold penalty when `tempC < 8 && humidity > 70`; otherwise returns the dry-air temp. `getZoneApparentTemperature(zoneId, extraOffsetC)` folds in the day's wind + humidity for outdoor zones (interiors return ambient unchanged). This is what the survival layer reads to drive body-temperature drift — see the thermal section in [systems-survival.md](systems-survival.md).

### Indoor HVAC temps

`stepIndoorTemps` (every 1m tick) drives each indoor zone (`is_interior` / `is_apartment` / `is_building`) toward a target. **Powered** zones head to `INDOOR_HVAC_TARGET_C = 20`°C at `INDOOR_HVAC_RATE_PER_MIN = 2.0`°C/min (heating or cooling, ~10 min from an extreme). **Unpowered** zones drift toward the current outdoor temp by **passive conduction proportional to the indoor↔outdoor gap** (`step = (outdoor − current) × INDOOR_PASSIVE_CONDUCTION`, `= 0.01`): ΔT=10°C ≈ 0.1°C/min, but ΔT=50°C bleeds at ~0.5°C/min — so a mild outage stays survivable while a blackout in an extreme cold snap or heatwave becomes lethal (**no free safe haven**; a −30°C snap drops an interior to 10°C in ~23 min, 0°C in ~51 min). Per-zone temps live in `state.zoneTemps`, seeded at boot by `initIndoorTemps`, and are read via `getZoneTemperature`.

### Vehicle cabins

The same model, keyed on a **person** instead of a room. `stepCabinTemps` runs on the same 1m tick and drives each occupied vehicle cabin toward `CABIN_HVAC_TARGET_C` — deliberately the **same 20°C** the buildings hold — at `CABIN_HVAC_RATE_PER_MIN = 12.0`°C/min while its engine runs, and bleeds it back toward the outside air at `CABIN_PASSIVE_CONDUCTION = 0.20` once it stops. A cab is a few cubic metres with a heater matrix sized for an engine, so it *reaches* the setpoint in a minute or two and *loses* it twenty times faster than a building — which is what makes a breakdown in a cold snap a problem rather than a long wait somewhere warm.

Cabins are contributed, never authored: plugins that own vehicles answer `registerCabinProvider(fn)` with `[{ id, on, zoneId, occupants }]`, and the engine owns everything else. Read per player via `cabinTemperature(playerId)` and, in practice, through `feltAmbientC` — see [systems-survival.md](systems-survival.md#vehicle-cabins) for why this could not be a `registerHeatSource`.

## Spawning & corpses

`tickSpawns` (every 10s) joins `zone_spawns` with `enemies`, and for each timer that's due, spawns if the
live count of that template in the zone is below `max_count` and a `Math.random()×100 < spawn_weight`
roll passes; then it reschedules `nextSpawn` by `respawn_seconds`. Corpses are created by `createCorpse`
on player death (`gameLoop.js`) and enemy kills (weapon plugin via `spawnEnemyCorpse`) — see
[combat.md](combat.md). **Corpse cleanup is wholesale, not per-corpse:** `dailyMaintenance` (the
once-per-game-day `environment.dayRollover` job) removes *every* corpse. `createCorpse` stamps a 1-hour
`expiresAt`, but no sweeper reads it — a corpse survives until the day rolls over.

## Minimap

`getMinimapData(centerZoneId, depth = 8, viewer = null)` BFS's exits up to `depth` hops (every caller
passes 8), staying within the same `map_id` (so interiors and exteriors don't bleed into each other),
and returns node snapshots (grid coords, markers, colours, danger, player counts) for the client's
grid. `cmdMap` returns the full same-`map_id`/same-`grid_z` tile set (a `MAP_WINDOW_HALF = 5` half-window in
[movement.js](../server/engine/commands/movement.js)) for the full-screen map popup and the tablet
bigmap.

### Landmark colour (as built)

Every tile carries a landmark category — `poi`, one of ~20 keys — derived by `poiOf()` in
[world.js](../server/engine/world.js) from the tile's own flags plus the building types it opens onto.
Both map surfaces draw a **building's footprint in that landmark's ink** instead of the palette's text
colour, so an airfield, a freight depot, a clinic and a shop are four colours on the map rather than
four grey rooftops you have to open the tablet to tell apart. The colours live once, beside the glyphs,
in `POI_LEGEND` ([minimap.js](../client/game/js/panels/minimap.js)); `poiInk(node)` is the one function
both renderers and the tablet ask.

**Labels mode carries the colour too, as a plate.** The two-letter code was white-on-black in both
renderers; the tile's label box now takes the landmark colour and the letters stay white on top of it.
A filled swatch reads as a colour at a glance, where two coloured letterforms read as text you have to
stop and look at. The DOM path passes the colour as an inline `--poi-ink` custom property that
`.map-bld-label` and the tablet's `.mt-code` fall back to transparent (and to their own dark plate)
without, so every tile that has no landmark is unchanged; the canvas fills the same full-tile rect
before lettering. The black stroke survived the change — the palest inks (bathhouse, diner, home) are
what it is for.
**The classes are coarse, and the tile's own type wins.** Twelve rows, not the sixty-four
`building_type` values the world holds: a legend is read at a glance, so a player looking for the
same *kind* of thing gets one colour — every shop that isn't food is `shops`, every bar and club is
`nightlife`. The pairs that are near in kind are near in hue (restaurant/grocery, airfield/depot).
And a tile's OWN building type is not ranked against its neighbours at all — it wins outright, which
is the whole of the mixed-use rule: the Embassy is a hotel with a bar in it and the Solenne is flats
with a bar in it, and neither may read as a nightclub because of what is on the ground floor. Only a
tile with no building of its own inherits, which is what still lets a street corner say there is a
clinic here.

Three things it deliberately does not do. **It never touches the fill.** The ground colour is what
derive.mjs resolved from the terrain palette, and a renderer repainting it would be inventing a colour
no author chose; the tint reaches the ICON layer only. **It never reaches a street.** A tile's POI is
derived from its neighbours too — that is what makes the tablet's Landmark row useful on a corner —
so `poiInk` requires the tile to be a facade or an enterable door, or a road beside a shop would have
its lane markings repainted gold. And **the category is derived once**: `mapPoi` in movement.js is now
the glyph lookup over the same answer, so the tablet and the sidebar cannot disagree about what a tile
is. The static half (flags + adjacent building types) is memoized per zone and cleared with the render
cache; only the vendor-NPC clause is live, and it runs only when nothing outranked it.

### The renderer: canvas, with a camera (as built)

The sidebar/HUD/mobile minimaps are drawn on a **canvas**, by
[minimap-canvas.js](../client/game/js/panels/minimap-canvas.js). The DOM grid renderer still exists as
`renderMinimapDom` in [minimap.js](../client/game/js/panels/minimap.js) and is the fallback —
Settings → Layout → **Minimap** (`smooth` | `classic`) picks between them, `mm_canvas=0` in
localStorage is the hard override, and any throw out of the canvas path disables it for the session.
`renderMinimap` is now a dispatcher: the node cache auto-walk reads, the arrival notify and the
void-crossing branch live there, because anything put inside one renderer dies when the other is picked.

**Why canvas.** The DOM path rebuilt up to 243 spans (81 cells × three grids) per step, then started a
180 ms transform on top of that layout/paint spike — which is why a move read as a pop. What canvas
buys is a **fractional camera**: the beacon is pinned at the canvas centre and the world eases
underneath it over the measured step cadence (~480 ms running, ~1000 ms walking), **retargeting from
where the camera currently is** so a run is continuous motion rather than a sequence of hops. The
camera *snaps* instead — no glide — on a `map_id` change, a `grid_z` change, a zoom change, a teleport
(>2 tiles), a virtual interior layout, or `data-motion="off"`. `up`/`down`/`in`/`out` keep the old
scale/fade flourish, since they have no direction to glide along.

**The buffer is the design.** Tiles are drawn into surface buffers keyed by device tile size and
rebuilt **only when the tiles change** (payload, zoom, overlay, an icon finishing load); a frame is a
blit plus the GPS polyline and the beacon. Each buffer holds `MARGIN = 2` tiles more than it shows —
that margin is what the camera glides across. Rebuild per frame and this is slower than the DOM it
replaced. Three surfaces at three tile sizes deliberately do **not** share one downscaled buffer: the
2 px door edges and the stroked labels are 1–2 device px on the HUD and would not survive it.

**The tile cache** ([minimap-cache.js](../client/game/js/panels/minimap-cache.js)) keeps every node
that arrives with real grid coords, keyed by **absolute** position — absolute is load-bearing, since
payload coords are relative to wherever you were standing. A glide needs tiles the payload's window
doesn't cover, so the leading edge draws from memory. Those are rendered at 55% alpha as **remembered**
and carry no live data: no player counts, no reachability styling, no beacon — things you can only know
by being there now. Interiors laid out by the exit-graph BFS have no stable key (their coords shift
every step), so they run uncached and snap; that costs nothing, because an interior is always fully
inside the window anyway. LRU-capped at 6,000 entries, evicting off-map tiles first.

Canvas has no CSS, so [minimap-assets.js](../client/game/js/panels/minimap-assets.js) reproduces the
one thing the DOM got for free: the ~70 zone icons, tinted per `spec.text` by a `source-in` composite.
It never blocks a paint — a missing asset draws nothing and the ready callback marks the surfaces dirty.

**Terrain has no texture.** Ground is the flat colour `derive.mjs` resolved into `node.spec.fill`, and
nothing is laid over it. Seven terrains (water, grass, dock, scrub, redrock, ash, marsh) once carried a
stretched SVG overlay — ripples, grass blades, plank seams — authored to phase-match at the tile edges.
That art existed in **three** byte-identical copies (`styles.css` for the DOM minimap and the full map,
`minimap-assets.js` for the canvas, `tablet-os.js` for the regional map) which had to be retuned in
lockstep or the same bay painted differently on three surfaces; the Studio, which draws from the same
derived palette, never rendered them at all. All three copies are deleted. The `.mm-<terrain>` /
`.map-<terrain>` / `.terr-<terrain>` classes survive but now only drop the tile border, so a body of
water still reads as one surface. A tile's read is its colour plus whatever a person put on it.

The canvas is appended **inside** the existing `#minimap-grid` divs rather than replacing them, so the
`esp-active` filter, the delegated double-click, and the crossing/message renderers keep working on
the container untouched. Click-to-enter and the hover tooltip are hit-tested from camera coords.

### Inside a building: the floor plan

Inside any building the Building Stage can plan, the minimap draws the floor you're on as it is, not a cell per room. `npm run floorplan:bake` ([floorplan-bake.mjs](../scripts/map/floorplan-bake.mjs)) lays out every ready building with `buildingLayout` and writes each floor's room rectangles, doorways, stairs and lift doors to `client/game/assets/plan/floors.json`, with one label per floor (its rooms' most common `marker`). [minimap-floor.js](../client/game/js/panels/minimap-floor.js) draws it as an SVG, north up, your room lit and your dot at its middle; `renderMinimap` uses it before the canvas and falls back to the cell grid for a room that isn't in the bake. So the Solenne's whole-floor flats read as one flat with one "24". Re-bake after changing a planned building's rooms or exits: `scripts/map/floorplan-smoke.mjs` fails the push on a stale bake. Furniture isn't drawn yet.

### Aerial mode (as built)

Settings → Layout → **Minimap** has a third choice, `aerial`. It's the canvas renderer above with the
city's buildings drawn from straight overhead on top of the tiles, and with you and your party drawn
where you really are, between tiles if that's where you are. It needs no WebGL, so a text player gets
it too.

- **The roofs are GLASS Lite's faces in plan.** `npm run plan:bake`
  ([plan-bake.mjs](../scripts/map/plan-bake.mjs)) reads `client/game/assets/lite/*.bin` and keeps every
  face of a building that points up, in its own day colour shaded for slope, with its height. It writes
  `client/game/assets/plan/plan.json` (about 740 KB, 180 KB compressed), which the client fetches only
  when aerial is on. `lite:bake` runs it after itself. The `plan-smoke` gate fails when the plan wasn't
  baked from the Lite files in the tree.
- **Drawing it is still a blit.** The faces go into the surface buffer, lowest first, over the tiles,
  with one shadow layer under them falling south-east by height. A planned tile drops its rooftop icon,
  label plate and door-edge bars, since the roof covers them; an enterable one gets an amber tick on its
  entrance edge over the roof (red when a law holds it shut). Click and hover still hit-test by tile.
- **The dots come from `map_peers`** ([plugins/aerialmap](../plugins/aerialmap/index.js)), once a
  second, only to a client that sent `map_watch` (the setting, and again on every new socket from
  `auth_success`). It holds you and the members of your party ([plugins/party](../plugins/party/index.js)),
  nobody else. A position comes from, in order: the `map.position` hook (flight, trucking and powerboat
  answer it from RAM), a walker's `foot_pos` (fresh within 5 s), the tile. Each dot eases between pushes.
- **A walker reports where the eye is.** `foot_pos` is a plain WS message, not a command, so it doesn't
  spend the command bucket `footstep` needs; [freelook-view.js](../client/game/js/panels/freelook-view.js)
  `footPos` sends it at most once a second and only after a tenth of a tile or a 20° turn. The server
  drops one more than 4 tiles from the player's tile and keeps the rest on the live player as
  `_footPos`. Nothing is persisted.
- **The camera follows your real position** when the server knows it better than your tile (on foot in
  GLASS, in a vehicle): it eases to it over a push, and the buffer is laid out again once the camera has
  drifted past its margin. A text player's camera stays on their tile, as in smooth.

### Tile rendering (the map is drawn, not ASCII)

Each map/minimap node carries four additive rendering fields, all derived server-side in
[world.js](../server/engine/world.js) and mirrored into the `cmdMap` tile payload:

- **`icon_svg`** — a named SVG in `client/game/assets/zone-icons/`. `flags.icon` wins; otherwise a
  building **facade** tile falls back to the top-down rooftop footprint for its `building_type`
  (`buildingIconSvg` → `BUILDING_TYPE_ICON`), so every building reads as itself on the 1:1 map. Road
  tiles get one of 16 connectivity icons (`road_ns`, `road_nesw`, …) matching their road neighbours,
  auto-tiled from adjacent road terrain — a continuous dashed street network with real
  T-junctions. Runways use `runway_ns`/`runway_ew`.
- **`building_type`** (`buildingTypeOf`) — the facade tile's type, `null` for streets/water/interiors.
  Drives the rooftop footprint lookup and the flight-sim 3-D shape.
- **`entrance`** (`buildingEntranceDir`) — which edge (`north`/`south`/`east`/`west`) the door faces,
  reverse-derived from the *real* exit graph (the street tile whose exit leads INTO the facade), **not**
  from the `flags.world_exit_zone` hint. Cached, invalidated on any exit mutation. Drives the
  small amber entrance arrow.
- **`terrain`** (`zoneTerrain`) — the tileable ground surface. The authoritative source is the
  authored **`flags.terrain`** field (`water | road | asphalt | concrete | grass | dirt | sand |
  gravel | dock`), painted in the dev panel **Maps → Terrain mode**; when unset, `zoneTerrain`
  falls back to inference (`flags.pier` → dock, a `road_`/`runway_` icon, or a green `bg_color` → grass).
  Consumed by the minimap/tablet fills and the flight-sim ground tint (`biomes.js` maps each type
  to a ground biome). **Smart roads:** a `road` tile with no authored icon has its connector piece
  (`road_ns`, `road_nesw`, …) auto-tiled live from adjacent road terrain by `roadConnector` in
  [world.js](../server/engine/world.js), so painting roads next to each other forms straights /
  turns / T-junctions / crossroads with no hand-picked piece. An authored `flags.icon` road still
  wins, so hand-tuned roads are untouched.

The client (game sidebar minimap, full-map popup, tablet bigmap in
[minimap.js](../client/game/js/panels/minimap.js) / [tablet-os.js](../client/game/js/panels/tablet-os.js))
shares a **Labels / None overlay** setting (Tablet OS → Settings → Layout → *Map Labels*, stored as
`mapOverlay` in the shared settings object): both modes draw the SVG tile base; *labels* adds the
2-letter building acronym (`zones.marker`) on top. **A building code reads off its NAME** — *Screw
It* is `SI` — and the build can derive one (`uniqueMarkerFor` in
[derive.mjs](../scripts/content/derive.mjs)), seeing every building at once so the codes are unique
without an author guessing one at a time.

⚠ **In practice the derivation fires for nothing: all 115 world buildings author a marker, and that
is correct rather than a backlog.** (This paragraph claimed the opposite until 2026-08-17 — that the
authored codes had been "cleared rather than rewritten" on 2026-08-16. They were cleared by a
`content:export` round-trip through a dev DB, not by a decision, and `56c1bf9f3` put all 36 back
the next day. Anyone reading the old wording would have concluded these codes are derived.)

The reason to author is that **the better code is usually not the acronym**, which is what the
[map-audit](../.claude/skills/map-audit/rules.md) MARK-5 taxonomy exists to record. Of the 115: 82
read off the name; 4 are the Ascendant campus's shared `A` namespace (`AV` The Vats, `AS` The
Spire); 4 keep the article (`TC` The Cherry Pit); and 25 encode something the name does not say —
almost always the trade or the signage the room description already writes. `GN` on *Second
Amendment Superstore* says what it sells, `AE` on *Ohm Sweet Ohm* is the Ampersand Electronics on
its own fascia, `JT` on *Battery Acid Coffee Co.* is the JITTER stencilled on its glass, `W9` on
*Office of Permitted Suffering* is the WARD NINE on its shingle, and `V7`/`M4`/`K3` name the
street a unit is on where the derivation would give four buildings `U3`..`U9` and say nothing.

**Author a marker only when the code is meant to be a choice rather than an acronym**, and expect the
next sweep to ask why. ⚠ **Two buildings may not share a code** — `content:lint` errors on it
(MARK-4), so a duplicate fails the push rather than leaving one of the two unfindable on the map. A third *icons* mode, which stamped a
building-type emoji over the rooftop footprint, was removed — it fought the tile art and said less
than the acronym. The you-are-here marker is
transparent so the current tile shows through. The full-map popup uses fixed square tiles that fill its
374px window; the regional view scales tiles to fit the whole district with no panning.

> **STANDARD:** a new `building_type` needs BOTH a 2-D footprint in `BUILDING_TYPE_ICON`
> ([world.js](../server/engine/world.js)) AND a 3-D shape in `BLDG_TYPE_3D`
> ([windshield.js](../client/game/js/panels/windshield.js)) so it reads consistently on the map and
> from the air. Each registry falls back rather than rendering nothing.

### The district — the bulk of map_world

The bulk of the exterior city was **generated**, not hand-authored zone-by-zone: a single painted
blueprint produced a self-contained slice of `map_world` — terrain tiles, polyline-named roads
(inheriting existing artery names at the seam), a connected minimap network, and the city's real
buildings relocated onto the grid as facade markers forwarding `in` to their existing interiors. The
current grid is **888 zones** (shipped 2026-07-11), with the airfields (Coldwater Regional +
Threshold Helipad) on it and the legacy ramps de-airfielded.

The tool that generated it — `tools/zone-planner`, the "District Editor" — was **deleted
2026-08-01**, along with the `flags.planner` / `bp_district` provenance marker it stamped on 5,309
tiles. The [Studio](../tools/studio/README.md) replaces it: it edits `content/` files directly, with
no database in the process and no regenerate step to defend the tiles against. Nothing was
regenerated wholesale after the first ship anyway, which is what made the marker dead weight.

Don't confuse the grid with the **region** (the spatial `regions` table / `flags.region_id` place,
e.g. Coldwater, edited in the dev-panel World Editor) or with the **district *registry*** below
(land-use identity derived from zone-id prefix). See
[reference/land-taxonomy.md](reference/land-taxonomy.md) for the full breakdown and their single
sources of truth. (The generated grid *is* the Coldwater region — but that's the region layer's
concern.)

## Districts (sense of place)

[districts.js](../server/engine/districts.js) is the **district registry** — the substrate that
gives every zone a felt neighborhood identity. **The definitions are content** (`content/districts/`
→ the `districts` table, `readTier: boot`), edited in the Studio's district view and shipped by the
ordinary deploy; this module loads them at boot and owns the *resolution*, not the data.

`districtFor(zone)` returns an entry — **never null, and sync/query-free by contract**, since it runs
per move, per look and per ambience beat. Precedence: `flags.district` (painted) → the district of the
building an interior stands in → the district's own `prefixes` list against `zone_<prefix>_<name>` → a
lethal-zone `hazard` fallback → the district whose `regions` names the tile's region → the
`residential` default. The prefix rung is **legacy**: it classifies 154 old zones, and nothing on the
modern grid, whose ids are all `zone_district_<x>_<y>`. The region rung is what the four outer regions
read as; see [land-taxonomy.md](reference/land-taxonomy.md#outside-coldwater).

Each row carries `id` (aliased `key`) / `name` / `color`, plus `blurb`, `landmark` (a zone id) +
`skyline` phrase, and a `signature` sensory pool. The client's `FUNC_LEGEND` in
[minimap.js](../client/game/js/panels/minimap.js) is **no longer a mirror** — it is filled from
`/api/districts` at boot. It used to be hand-copied and had drifted four districts behind, so
`wilds`, `sewer`, `yards` and `longwatch` drew no regional-map tint, legend row or tooltip at all.
`mapFunc` in [movement.js](../server/engine/commands/movement.js) is a thin wrapper over
`districtFor(z).key`.

> **Skyline lines are dark.** All 14 districts naming a `landmark` name it **without the `zone_`
> prefix** (`nc_spindle`, `drum_shop`), and [describe.js](../server/engine/commands/describe.js)
> looks the value up verbatim — so `getZone()` misses and no "To the north, …" line is ever
> composed. `content:lint` warns per district. Fixing them is authoring work: pick a live landmark
> zone in the Studio.

Four surfaces consume it:

- **Header tag** — `describeZone` ([describe.js](../server/engine/commands/describe.js)) prints a
  district line (`· The Franchise — Commercial Strip ·`) in the district colour under the zone name.
- **Boundary crossing** — `cmdMove` appends `"You cross into <district>."` to the move narration when
  the district key changes, plus the district `blurb` once per district per player (gated in
  `player_flags` as `district_seen_<key>`).
- **Skyline landmark** — `describeZone` appends a light-gated, **outdoor-only** compass line
  (`To the north, the Spindle needles up into the haze`), bearing computed by `skylineBearing` off
  the grid deltas to the district's `landmark` zone. Never fires indoors, in the dark, or when you're
  standing in the landmark zone.
- **Minimap** — `getMinimapData` ([world.js](../server/engine/world.js)) adds `district{key,name,color}`
  to each node; the client tints tiles with the district colour when they have no authored `bg_color`,
  and names the district in the tooltip. The sidebar minimap is **not** clipped to your own district —
  every tile in the window renders, whatever district it belongs to, so neighbouring districts stay in
  place instead of being fogged to void. (It once was clipped, with the tiles one step across a boundary
  drawn as `.mm-gateway` markers carrying the target district's initials. That was disabled behind an
  always-true predicate long before the canvas rewrite, and the dead branch has now been removed along
  with `.mm-boundary`/`.mm-link`.)

**Sensory signatures** are a plugin, not engine: [district-ambience](../plugins/district-ambience/)
answers the `zone.describeAmbient` tick (~35% of outdoor ambient ticks) with a random `signature`
line, abstaining with `undefined` the rest of the time so hand-authored `ambient_events` and the
global pool still carry most of the atmosphere. Interiors are hard-excluded
(`is_interior`/`is_apartment`/`is_building`).

## Scheduler

[scheduler.js](../server/engine/scheduler.js) is the single interval dispatcher. Named cadences
(`CADENCE_MS`: `1s, 4s, 5s, 6s, 10s, 15s, 30s, 45s, 1m, 5m, 10m, 30m, 1h, 24h`) each own one `setInterval`; multiple callbacks share it, and errors
in one callback are caught and logged without killing the timer. The **1-second combat tick is
deliberately not on the scheduler** — it's the latency-critical hot path and uses a raw `setInterval`
in `gameLoop.js`. Plugins and the environment system subscribe via `schedule()`. **Every callback is
idle-gated by default** — it is skipped while `hasActivePlayers()` is false, so an empty world lets
Neon scale to zero; `schedule(cadence, cb, { runWhenEmpty: true })` is the deliberate opt-out. Never use a raw `setInterval` + `query()` for a
scheduled job: that defeats the gate.

## Pathfinding

[pathfinding.js](../server/engine/pathfinding.js) — BFS over the zone exits adjacency graph. Used by the AI behaviour system for PATROL walk mode and CALL_BACKUP radius lookups.

- `findPath(startId, targetId, { maxDistance = 60 })` — returns `[startId, …, targetId]` or `null` if unreachable. Crosses map/interior boundaries freely; exits JSONB is the graph.
- `getZonesInRadius(startId, radius)` — BFS out to `radius` hops; returns a `Map<zone_id, distance>`.

## Channels

[channels.js](../server/engine/channels.js) — radio-style communication channels persisted as recent-message histories.

**Built-in channels:**

| Channel | Access | Notes |
|---|---|---|
| `#system` | All players | Server-only broadcast — players cannot send |
| `#arcnet` | admin/dev/builder/designer roles | Staff chat |
| `#corp:<orgId>` | the player's own corp | **Dynamic, not in `CHANNEL_DEFS`** — derived from `getPlayerMembership`; display label is `#<corp name>` but the id stays `#corp:<orgId>` so renames never break routing |

`CHANNEL_DEFS` is the **static** definition registry (id, `permanent`, `systemOnly`, `isMember(player)`). New fixed channels are added here; membership-derived ones need a `startsWith` branch in `canAccessChannel`/`sendToChatChannel` alongside the corp case.

- `getPlayerChannels(player)` — the channels a player should subscribe to on login.
- `sendToChatChannel(channelId, msg, broadcast)` — send to all eligible online players; persists player-authored messages.
- `getChannelHistory(player)` / `getChannelMessagesSince(player, since)` — replay. Messages live in the **`channel_messages`** table, pruned to the newest `HISTORY_LIMIT` (50) rows per channel on every insert. The writer (`storeChannelMessage`) is module-private — everything goes through `sendToChatChannel`, which is what lets `newestMessageAt()` cache the high-water mark and skip Postgres on idle polls.

## Appearance

[appearance.js](../server/engine/appearance.js) — character physical description, generated once at character creation and stored on the player row.

- `generateAppearance()` — returns a random appearance object: `{ hair_style, hair_length, hair_color, eye_color, height, weight, biological_sex }`. Hair length is constrained by style (mohawks can't be very long, etc.).
- `describeAppearance(player)` — builds a prose description string from the stored appearance fields for use in `look <player>` output.

### Being put out — `streetExitFrom` (as built)

When something ejects a player from a business — closing time
([commerce](../plugins/commerce/index.js) `closingSweep`), a club bouncer
([strippers](../plugins/strippers/index.js) `bouncerEject`) — the destination comes from
**`streetExitFrom(zoneId)`** ([world.js](../server/engine/world.js)). One law: *an ejection lands
outdoors, on a tile a player can stand on, and never on a facade.* Breadth-first out through interiors
(bounded, `EJECT_MAX_HOPS`), so a back room three doors deep still finds the pavement.

**Why a facade is the worst possible answer:** `resolveLanding` forwards a landing on an enterable
facade into that building's interior entry zone. So an "eject" onto a facade tile puts the player
*inside the shop next door*. Every ejector used to pick its own destination and each picked wrong
differently — the bouncer took the first exit it found (which can be the VIP room or an office),
closing time preferred a non-interior tile (which **includes** a facade). `isStreetLanding(zoneId)` is
the shared predicate (outdoors, not a facade, not water), exported so a hand-authored destination
(`flags.bouncer_eject_zone`) is validated by the same rule the search uses.

`streetExitFrom` returns `null` when there is genuinely no way out. **Callers must treat `null` as
"leave them where they are"** rather than inventing a fallback: leaving someone inside is recoverable,
teleporting them into a wall is not. Guarded by an invariant test over the live world in
[plugins/commerce/regress.js](../plugins/commerce/regress.js) — the failure mode is a *content* shape
(a shop whose only exit is a facade), which a hand-built fixture would never contain.

**A closed shop is a locked hololock on every way in, and nothing else** (2026-12-24;
[commerce](../plugins/commerce/README.md)). Hack the lock or break the door and you walk in.

**Residents are exempt.** Coldwater is mixed-use: shops sit under flats. The shop lock knows anyone who
`isResidentOf` the building, so the hours lock the door to *customers*. After hours a mixed-use building
simply belongs to its residents.

## Locks

[locks.js](../server/engine/locks.js) — extensible lock type registry. Separates lock *type* definitions from the *auth logic* that resolves whether a player can open a given lock.

- `registerLockType(shortName, { tagType, kitTag, defaults, authFn })` — registers a lock type. The doors plugin calls this for `hololock`, `keypad`, etc.
- `resolveLockAuth(lockTag, door, player)` — dispatches to the auth function registered for `lockTag.type`. Returns `true` if the player is authorized.
- `getAllLockTypes()` — used by the dev panel's door editor to populate the lock type dropdown.

Lock type definitions live in the doors plugin ([plugins/doors/index.js](../plugins/doors/index.js)); the lock registry in `locks.js` is the extensibility seam, not the implementation.

### Every flat's front door has a hololock (as built)

A front door is the step from an `is_apartment` zone to a room that isn't part of the flat (a landing, a hall, a stair). Each one carries a `doors` row with `lock:hololock`, so a tenant inside can `close door <dir>` and `lock door <dir>`, and the room hangs the hologram on both sides of it. `content:lint` fails a flat without one; [fit-apartment-hololocks.mjs](../scripts/content/fit-apartment-hololocks.mjs) fits the door, and the connection file where the step came from the grid alone. A step to another flat or to one of the flat's own rooms (its id starts with the flat's) isn't a front door.

On a flat nobody rents the lock is vestigial (`doorGuardsOnlyUnownedApartment`): the door opens and closes, and nobody can lock it.

### A resident is never locked out of their own home (as built)

**`checkLockAuth`** ([commands/doors.js](../server/engine/commands/doors.js)) — the single funnel used by
the `engine:door-lock` move gate, open/close/lock/unlock, `hackDoor` and the describe pane's `data-lock="owned"`
marker — authorises a player on **any** lock hanging on a door that touches a residence they control
(`playerControlsApt`, either side of the door), before consulting the per-lock-type registry at all.

This sits above the registry because the registry is where the lockouts were hiding: each lock type
authored its auth in isolation and only the hololock knew what an apartment was.

| Lock | Its own rule | The lockout it caused |
|---|---|---|
| `keycardlock` | inventory holds `keycard_<doorId>` | `cmdInstallLock` mints exactly ONE card — dropped, lost to a corpse or stolen and the deed holder is out of their own unit **forever** |
| `privacylock` | "am I standing on the private side" | any visitor could throw the bolt and shut the owner out from the street; not hackable either (`hackDoor` is hololock-only) |
| any | — | an NPC arriving at `home_zone` locks whatever door it just used ([ai-behaviour.js](../server/engine/ai-behaviour.js)), so a roommate NPC could bolt a player's own door |

It grants **auth, not passage**: `lockTypePassesWhileLocked` is a separate question, so a manual bolt
still has to be physically undone — the resident can always *unlock* it, and can never be left with no
way in. That's what keeps a privacy latch meaningful. Covered in
[plugins/doors/regress.js](../plugins/doors/regress.js), which asserts both layers: the raw registry
still refuses, and `checkLockAuth` grants anyway.

### NPC lock-up never traps anybody (as built)

An NPC securing its `home_zone` on arrival, or shutting up shop on leaving `work_zone_id`
([ai-behaviour.js](../server/engine/ai-behaviour.js) `moveEntity`), is the **only lock in the game that
engages with nobody's hand on it** — so it is the only one that can close on a player who never touched
it. Three rules, all in `moveEntity` + the `engine:door-lock` gate:

1. **A manual bolt is never auto-engaged** (`npcAutoLockable` — every lock tag on the door must be
   `lockTypePassesWhileLocked`). A `privacylock` has to be slid open by hand from the inside, which is
   the worst possible lock to throw on a room somebody may be standing in — and it is the **bathroom**
   lock: every ensuite and washroom door in the world carries it, so a resident walking home past their
   own ensuite used to bolt the toilet shut behind them.
2. **The lock records which side is indoors** (`door._autoLockedInside`, runtime-only like every other
   door field). The move gate lets a player walk **out** through it and never **in** — a customer caught
   in a shop as it closed leaves; the closed sign still means closed. On a door between two rooms of one building
   (a flat off its landing, a shop off a lobby) only the room that locked counts as inside; counting the whole map
   let anybody on the landing walk in.
3. **Residents come and go freely.** NPCs by the existing `ownsThisDoor`/`residentOfThisBuilding` tests;
   players by `isResidentOf(player, getBuildingName(insideZone))` in the same gate.

**The NPC ejects you rather than locking you in.** The engine emits **`npc.lockup`**
(`{ npc, reason: 'shop'|'home', insideZoneId, outsideZoneId, door }`) at both sites and stops there —
the eviction itself is [plugins/ambient-life/eviction.js](../plugins/ambient-life/eviction.js), which
warns anyone who doesn't belong and escorts them out through `cmdMove` after a grace period (the same
seam `shove` uses). `belongsHere` is its single answer to who stays: admins, the tenant/owner, any
resident of the building, a `familiar`+ regular of that NPC, and anyone the NPC is fighting. The
`_autoLockedInside` marker above is the safety net *underneath* that, not the plan.

Any deliberate hand on the lock afterwards (`updateDoor`, the apartment lock command) **clears the
marker** — once a person has locked that door it is their lock, and the walk-out-anyway leniency ends.
This is deliberately *not* a general "you can always leave" law: a jail cell, a vault and a privacy
bolt are locks somebody meant to hold you, and they still do. Covered in
[tests/regress.js](../tests/regress.js).

### Privacy lock (`privacylock`)

A bathroom-stall bolt. Its `authFn` is purely positional: **anyone standing on the door's `privacySide` can lock *and* unlock it**; the far side is shut out while it's occupied. `privacySide` (a zone id, stored on the lock tag) is resolved when the lock is placed — `detectBathroomSide(door)` in [doors.js](../server/engine/commands/doors.js) picks whichever side holds a `toilet` furniture (so "connects to a bathroom" ⇒ unlock from the bathroom side). When **neither** side (or **both**) has a toilet the save is rejected and the builder must set the side explicitly via the door editor's **lock-side switch** ([zone-subeditors.js](../client/devpanel/js/panels/zone-subeditors.js), resolved server-side in `apiUpdateDoor`). Not hackable (no `canHack`); bashing the door is the only forced entry. A `schedule('10m')` sweep in the doors plugin springs every engaged privacy lock — a courtesy release so a player who fell asleep in a public stall doesn't seal it forever.

### Long Watch blast door (`longwatch`)

The Long Watch bunker's reputation-gated blast door — the **first lock type whose auth is live faction
reputation** rather than a key, position, or owner. Its `authFn` reads `player_ideology_rep` for
`ideology_long_watch` (the same read the ATM network gate runs) and opens only at the **`trusted` tier
floor** (`reputation >= 500`, `LW_TRUSTED_REP`). Because the gate re-reads rep every time, it is *live*:
earn trust through the vetting arc and the door knows you; betray the Watch and your standing falls back
below the line and it stops opening. `canHack: false` and the door is marked unbreakable in content —
**there is no lockpick or bash path in, by design**. Denied entry reads *"The blast door does not know
you. It does not move."*

**Compartmentalization — `requireFlag` and `minRep` on the tag.** The same lock type gates the bunker's
*inner* doors, which ask for more than standing: a lock tag may carry `requireFlag` (a player flag that
must also be set, read through `getFlagById`) and `minRep` (a floor other than 500). This is what makes
"trusted enough to sit by the stove" and "trusted enough to see the press, the archive and the plot room"
two different answers — `door_lw_inner` (Ops → The Spine) requires `lw_member` on top of trusted standing.
**A tag with neither key behaves exactly as it always did**, so the outer blast door is unchanged. Both
conditions are re-read live, so a member who loses standing is shut out of the operation but the flag
survives — regaining rep restores access without re-running the vetting arc.

### Hacking a lock (`hack`)

Any lock type whose `defaults` include `canHack: true` (currently just `hololock`) can be bypassed without the normal `authFn` check by hacking it. Implemented in [doors.js](../server/engine/commands/doors.js) (`cmdHackLock` / `cmdHackResolve`), same client/server split as the ATM and security-device hacks (see [systems-atm.md](systems-atm.md)) but with its own **HOLOLOCK BYPASS** minigame — an electronic pin-tumbler lockpick ([client/game/js/panels/hololock.js](../client/game/js/panels/hololock.js)), distinct from the ATM's Circuit Breach:

1. `hack [door] [dir]` arms the attempt — no skill roll gates it, just the lock's `canHack` flag, **carrying any item tagged `hack_device`** (the capability tag, not a specific item id — same gate as the ATM jack; see [tags.md](tags.md)), the apartment's forcefield being down (a sleeping owner's quantum shield makes the lock unhackable), and a per-player 5 **game**-minute lockout after a failure. Returns `{ type: 'hololock_game', resolveCmd: 'hackresolve', doorId, skill, difficulty, … }`, which opens the lockpick minigame client-side (set each tumbler pin while its scanner is in the sweet zone before the feedback meter fills; skill vs. difficulty scales pin count, sweet-zone width, scanner speed, and miss penalty).
2. **The moment the attempt starts** (not on resolve), the lock panel's whine is broadcast directly to the zone(s) on the *other side* of that specific door — bypassing the normal `propagateSound` muffling, which would otherwise treat the door being hacked as also deadening the sound of itself being worked on. Anyone on the far side always hears "A faint electronic whine buzzes from the door — someone is working the lock," regardless of distance/loudness physics.
3. `hackresolve <doorId> <1|0>` — silent; the minigame's own win/loss is authoritative, validated against a per-player pending-arm record (anti-spoof, 180 s TTL). A win **unlocks the door persistently** (via `updateDoor`, which mirrors to `apartments.is_locked`), awards hacking XP, and emits `hololock.breached` → the surveillance plugin raises the **`burglary`** crime (2★, `witness: 'any'` — caught by a live camera, on-duty cop, or bystander). A loss sets the 5-minute lockout.
   - **Resident owner present → guaranteed report.** If an NPC whose `home_zone` is the room on the far side of the door is standing in it when you break in, they witness it and call the cops on the spot: `hololock.breached` carries `ownerWitness: true`, and the surveillance listener passes `forced` to `raiseCrime`, bypassing the generic camera/cop/bystander witness sweep. `residentOwnerInResidence` (doors.js) resolves the resident by `home_zone` matching the specific unit, so it never matches an NPC merely passing through or homed to a shared lobby.

Registered as a `hack` specialized action in the doors plugin. Falls through (`undefined`) whenever there's no door here or its lock isn't hackable, so it composes with other plugins' `hack` targets (e.g. vendor safes, [plugins/vendor-safe/index.js](../plugins/vendor-safe/index.js)) via normal dispatch fallthrough — plain `commands` run before specialized actions, so vendor-safe also falls through when there's no safe in the zone, and a final `hack` builtin in `commands/index.js` catches the case where nothing here is hackable at all.

## Parked vehicles (as built)

[vehicle-access.js](../server/engine/vehicle-access.js) holds one rule for every vehicle: parked on an open world tile (a placed `map_world` tile that isn't an interior), the owner can always climb in, and anybody else can if it's unlocked. Parking locks it. The owner leaves it open with `unlock <vehicle>` standing beside it, and `lock <vehicle>` shuts it again; trucking's `lock`/`unlock` router sends those to whichever plugin registered the vehicle (`registerVehicleLock`) and falls through to doors when nothing of yours is parked here. Inside a depot, a marina or a hangar only the owner gets in.

- **A row with no `locked` key is locked**, which is what parking would have done to it.
- **Taking one doesn't change whose it is.** The row keeps its owner, and the taking fires `vehicle.taken`, which surveillance charges as `vehicle_theft` (2.5 stars) on its ordinary witness roll: a camera or a cop has to see it.
- **The room says what's parked.** A RAM index (`noteParked`, `noteGone`), seeded by each vehicle plugin at boot with one query and kept on its own writes, gives the room description its `Parked here:` row with no query per look. A vehicle you may climb into is a link to the verb that does it. Climbing in always re-reads the row, so a stale entry costs a wrong line, never a wrong vehicle.
- Each plugin opens its own way in: `drive` on a street tile (trucking), `podracer` (podracer), `embark` beside a boat (powerboat), and `embark` beside an aircraft (flight). A stranger in the seat can drive it anywhere and park it, but can't sell it, service it on the owner's account or call the owner's recovery.

## Tunables

[tunables.js](../server/engine/tunables.js) caches the `combat_config` table at first use
(`ensureTunables`). `getTunable(key, default)` returns the cached value or the default. The dev panel
edits these rows and calls `reloadTunables()`. Combat, skills, and IP all read their balance knobs here
(body-part weights, crit/dodge/soak factors, learn rates, stat-cost curve). See [combat.md](combat.md)
for the specific keys.
