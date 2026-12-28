# Surveillance & Spy Networks — SPECTER (As Built)

*Working name: **SPECTER** (Surveillance, Perception, Evidence, Counter-Tracking & Remote-viewing).*
Grows the **camera half of the [broadcast system](systems-broadcast.md)** into a player-deployable,
PvP-capable surveillance layer. NPC police run the same tech to track crime.

> Status: **shipped** — all six subsystems live in [`plugins/surveillance/`](../plugins/surveillance/index.js)
> (with its own `regress.js`); `security_networks`/`security_devices`/`security_clips` are in
> `SCHEMA_SQL` and classified in the content registry. Phase 6 landed as a **witnessed-crime Wanted
> System** rather than plain evidence+dispatch — see [the Wanted System section](#wanted-system-phase-6).

> **Cops don't chase you while you're airborne.** Ground policing runs normally, but the pursuit
> engine leaves a suspect alone while they're in a cockpit: `searchAndPursue` and the `APPREHEND`
> action both no-op when `isAirborne(suspect)` (the player carries an `aircraftId`). Your stars
> persist and the manhunt simply **waits until you land**, then resumes. Flying into restricted
> airspace still raises stars (the flight plugin's no-fly enforcement) — you just can't be
> physically detained or searched mid-flight; the reckoning happens on the ground.

---

## The pitch

Players plant covert devices **anywhere** (any zone, not just owned property), wire them into
private **networks**, watch a multi-feed **Surveillance Hub**, and record **datachip** evidence.
Everyone else can hunt, hack, jam, and rip down that gear. NPC police get evidence + dispatch.

## Design pillars

1. **Reuse the broadcast spine.** `buildCameraSnapshot(zoneId)` in
   [`plugins/broadcast/index.js`](../plugins/broadcast/index.js) already renders a zone as feed
   text; `media_cameras` already has powered/damaged/recording/`recording_buffer`/streaming; the
   [TV panel](systems-broadcast.md#tv-panel-clientgamejspanelstvjs) already renders feeds with a
   `security` theme. We add *ownership, mobility, networks, counterplay* — not a new render stack.
2. **Every device is discoverable and killable.** No fire-and-forget omniscience. Plant it → it can be found.
3. **The display is a diegetic object.** Feeds show device chrome (battery, signal, REC, motion
   pings, jam static) and make noise — via SVG injection + the audio **sparkle** system.
4. **One mechanic, many devices.** All families share a deploy/power/network/counterplay skeleton;
   they differ by `device_kind` + a small behavior hook.

---

## Confirmed decisions (2026-07-01 review)

| Fork | Decision |
|---|---|
| Placement | **Deploy anywhere** — covert `plant` in any zone (spy-net / PvP), not owned-property only. |
| Monitor UI | **New Surveillance Hub panel** — multi-feed grid; opened by a carried spy-deck item. |
| Counterplay | **All three** — find & destroy, hack & hijack (Circuit Breach), jam & spoof. |
| Police | **Evidence + dispatch** — witnessing cams log evidence and route police AI to the zone. |
| Clips | **Shareable item/evidence** — export buffer to a physical `datachip` item (replay/trade/sell/submit). |
| Power | **Battery (drains) + zone power** — wired devices die in blackouts; battery devices need upkeep. |
| Devices | **All families** — sticky cam, relay, motion/audio sensor, drone, jammer, spoofer. |
| Acquisition | **Vendor + crafting** — black-market (shadow-dealer trust tiers) + craftable upgrade tiers. |
| Name | **SPECTER** (final). |
| Sanctuary | **Everywhere fair game** — any zone plantable; owners just `sweep` their own turf more easily. No no-plant flag. |
| Battery cadence | **Multi-day cams / hours drones** — fixed cams low-upkeep (days); drones burn down in hours. |
| Hub delivery | **Both** — carried spy-deck item (monitor anywhere, limited tiles) + placeable security-room console (wall-of-monitors, more tiles). |

---

## Schema — new `security_*` tables (do NOT overload `media_cameras`)

`media_cameras` is studio-broadcast-shaped (channel-bound, NPC-presence + tech-diff state machine).
Player gear needs ownership, batteries, families, hidden state, network membership. New tables that
**bridge** to broadcast for the feed-render / streaming path. All additive to `SCHEMA_SQL`
(deliberate one-shot apply, per the no-boot-migration rule).

```
security_networks
  id TEXT PK
  owner_id TEXT FK            -- player or npc faction id
  name TEXT                   -- "Ghost's Eyes"
  color TEXT                  -- hub accent (reuse --atm-accent pattern)
  is_police INTEGER           -- 1 = NPC-police network
  encryption INTEGER          -- hack_difficulty to join/hijack the whole net

security_devices
  id TEXT PK                  -- == furniture.id when planted (mirrors atm_units convention)
  network_id TEXT FK          -- null = orphan/unlinked
  owner_id TEXT FK
  device_kind TEXT            -- sticky_cam | relay | motion_sensor | audio_sensor | drone | jammer | spoofer
  zone_id TEXT FK             -- current location (drones move)
  direction TEXT
  tier INTEGER                -- 1..3: range, battery, stealth, resolution
  concealment INTEGER         -- vs finder's Perception check
  battery INTEGER / battery_max
  wired INTEGER               -- 1 = taps zone power instead of battery
  is_powered / is_damaged / is_recording INTEGER
  recording_buffer JSONB      -- DEAD COLUMN: the rolling buffer moved fully in-memory
  storage_limit INTEGER       -- (CameraBuffer / cameraBuffers in index.js); nothing reads these
  status_flags JSONB          -- { jammed, spoofed, hijacked_by, looping, blinded }
  hack_difficulty INTEGER
  placed_at BIGINT

security_clips                -- exported evidence (datachip payload)
  id TEXT PK                  -- item_datachip_<id>; matches a spawned item
  device_id / zone_id / owner_id
  frames JSONB                -- snapshot of buffer at export time
  captured_at BIGINT
  crime_tags JSONB            -- ['murder','theft'] for police evidence value
```

A planted device is a **furniture row** with a `security_device` flag + `device_id` — exactly the
ATM pattern (`atm` flag → `atm_units`) — so it inherits the furniture / device-inspect /
interaction pipeline for free.

## Device families

| Kind | Behaviour | Counterplay hook |
|---|---|---|
| **Sticky cam** | Core covert video → live feed tile. Tiers scale range/resolution/stealth. | Easiest to spot; cheap to lose. |
| **Relay / remote viewer** | Network glue: extends range, bridges distant zones into one hub, boosts nearby cams. Kill it → downstream feeds go to static (cascade). | High-value target. |
| **Motion / audio sensor** | No picture — emits **alerts** to the hub (`movement in Zone X`, `gunshot heard`). Feeds off event bus + sound-propagation. | Fed false positives by a spoofer. |
| **Drone cam** | Repositionable mobile cam (`pilot <drone> <dir>`), heavier battery drain. | Loud (audio tell); shootable in the open. |
| **Jammer** | Deploy → statics all feeds in a radius (`status_flags.jammed`). | Find & destroy the jammer. |
| **Spoofer** | Feeds fake/looped footage to a target cam (`status_flags.spoofed`). | Signal-integrity check on the hub. |

## Placement — new `plant` / `retrieve` / `sweep` mechanic

Carried device item + `plant <device> [direction]`:
- **Stealth/Engineering check** vs zone traffic → sets `concealment`.
- Spawns furniture row + `security_devices` row in the **current** zone (anyone's turf).
- Hidden from default `look`; a **Perception/Scavenging** check (reuse the 2D8−2D8
  [scavenging check](systems-scavenging.md)) via `sweep` surfaces it.
- `retrieve <device>` picks it up (yours, or a found hostile one — theft loop → [Crime System](../CLAUDE.md)).

`sweep` (Perception vs `concealment`) also feeds the counterplay path: a revealed device gets the
device-inspect panel's attack/repair/rescan action bar
([`deviceinspect.js`](../client/game/js/panels/deviceinspect.js)). The hub UI and the
record→reel→datachip path are described in the shipped subsystems below.

## Power & upkeep (battery + zone power)

- `wired=0`: `battery` drains on a slow tick; at 0 → `is_powered=0`, feed dark until recharged/swapped.
- `wired=1`: taps `isZonePowered()` (reuse ATM/broadcast power map) → **blackouts blind the grid**,
  tying into the [Extreme Weather](systems-weather-extreme.md) blackout scar + EMP hero event.

### Sticky-cam burnout (24 GAME-hour TTL) + remote self-destruct — *2026-07-21*

- An unwired `sticky_cam` is a **burner**: `expireStickyCams()` (`schedule('10m')`, index.js) destroys
  any whose `placed_at` is more than `STICKY_CAM_TTL_GAME_MS` old, and pings the owner
  (`⏻ BURNOUT — <name> at <zone>`). Wired tap cams are exempt (they're an installation, not an
  adhesive). `plant` says so in its confirmation line; hub tiles carry `expiresIn` and the tablet
  renders `⏻ 5h` / `⏻ 40m` next to the battery readout.
- **The window is 24 _game_ hours, not 24 real ones** (corrected 2026-07-21; it was a flat
  `24 * 60 * 60 * 1000` of wall clock, which at the live `time_scale` of 3 meant a "24-hour" cam
  quietly survived **three in-world days**). The TTL is a game-ms constant converted at the point of
  use via `gameMsToReal()` — not baked in at plant time — so a live time-scale change is honoured on
  the next sweep (the tick-driven pattern documented in `server/engine/gametime.js`). `expiresIn` is
  likewise reported in **game** minutes, because the tablet renders it as `⏻ 23h` beside plant copy
  promising 24 hours; a real-time figure would contradict both.
- The regress derives its fixture boundary from `getTimeScale()` rather than hard-coding 25 h, so the
  test keeps straddling the real boundary if the world clock is ever re-tuned.
- **Self-destruct:** the SPECTER app's focus pane has a confirm-gated *Self-Destruct* button →
  tablet action `destruct` → `selfDestructDevice(player, deviceId)` (owner-checked). The unit is
  **destroyed, not recovered** — no gear refund, unlike `retrieve` — and the room hears a pop.
- Both paths go through one teardown helper, `destroyDevice(id)`: `security_devices` row +
  its twin `furniture` row + the in-memory `cameraBuffers` entry.

## NPC police — evidence + dispatch

- Police run a `security_networks` row (`is_police=1`) of city cams.
- Crime events on the bus (`player.death`, theft) in a zone a police cam witnesses → auto-log a
  `security_clips` evidence row **and** raise a dispatch alert → police AI VINE graph routes a unit
  via `GO_TO` (same pattern as broadcast NPC work-scheduling).
- Player-submitted chips with `crime_tags` feed the same evidence store → bounty/heat later.
- Hijacking/jamming a **police** cam is itself a crime → heat. Feedback loop.

## Acquisition — vendor + crafting

- **Spytech black-market vendor** — reuse the [shadow-dealer] trust-tier passphrase pattern for
  spicy gear (spoofers, police-band relays).
- Basics (tier-1 cams, batteries, datachips) from an open surveillance vendor.
- **Crafting/upgrade** tiers via the existing crafting system.

## The six subsystems (all shipped)

1. **Foundation** — `security_networks`/`security_devices`/`security_clips` tables in `SCHEMA_SQL`;
   [`plugins/surveillance/`](../plugins/surveillance/index.js) with `plant`/`retrieve`/`sweep`/`feed`;
   concealed furniture hidden from `look` via a `flags.concealed` filter in `describe.js`;
   battery/power tick (cams days / drone hours). Feed = its own `feedSnapshot()` (zone snapshot, same
   shape as broadcast's `buildCameraSnapshot`, which is plugin-private so **not** importable). Test gear:
   the sticky/tap cam and recon drone items.
2. **Surveillance Hub** — opened by the carried **Surveillance Deck** (`hub`, or `use deck`) or a
   `security_console` furniture. Server pushes `surveillance_hub` (open) then `surveillance_hub_update`
   every 5s to a `hubViewers` set; client sends `hubclose` on close; `player.logout` prunes. Frames =
   `feedSnapshot()`. The rendering client is the tablet app — see the 2026-07-10 note below.
3. **Records** — `record`/`clip`/`clips`/`replay` commands + RECORD / CLIP→CHIP focus buttons.
   Recording banks a frame per 5s tick into the **in-memory** `CameraBuffer` (capped at the
   `camera_buffer_lines` tunable, default 25 — *not* the dead `recording_buffer`/`storage_limit`
   columns); `clip` burns the buffer to a `security_clips` row. Crimes witnessed in-frame (in-memory
   `crimeLog` fed by `player.death`) auto-stamp `crime_tags` → the reel becomes evidence (higher
   value). See the 2026-07-10 note for the reel/datachip possession model.
4. **Counterplay** — **Find & destroy:** `smash <name>` rips a swept-out device off its mount
   (deletes it) and fires a `⚠ TAMPER` **dead-man ping** to its owner. **Hack & hijack:**
   `hijack <name>` validates + arms a breach and returns a `circuit_hack` message → the client opens
   the **Circuit Breach** minigame with the real hacking skill + device `hack_difficulty`; on resolve
   it fires `hijackresolve <id> <win>` → win **annexes** the device to your ownership, loss = 5-min rig
   lockout; either way the old owner gets a tamper ping. Server arms a `pendingHijack` token so the
   resolve can't be spoofed without going through `hijack`.
   **Jam & spoof:** `jammer`/`spoofer` are planted like any device; a live jammer statics every cam
   in its zone (`jammed`), a spoofer feeds cams a clean empty-room frame (`spoofed`) — even into
   recordings. Effect computed live in `deviceStatus`/`deviceFrame` via a cached `getInterferenceZones()`.
5. **Device variety** — **Motion/audio sensors** push alerts (no video): motion via per-tick occupancy
   diffing (`pollSensors`), audio via the `player.death` hook (gunfire/scream). Alerts land in a
   per-owner ring, ping the owner if online, and render in the hub ALERTS strip. **Drone piloting** —
   `pilot [drone] <dir>` flies a drone through a zone exit (`drone_ops` check); both zones hear it (loud
   → counterplay). **Relays** — a powered relay in a zone punches feeds through a jammer there.
   **Tiers** surfaced on hub tiles (`kind·T2`). **Acquisition** — black-market vendor **Glitch** at *The
   Blindspot* sells the full kit. **Crafting** — 3 salvage components
   (Optic Module / Signal Board / Micro Cell) + 6 `electronics` recipes (`craft <gear name>`, no station;
   higher tiers need higher electronics rank); components also stock at Glitch.
6. **Police / Wanted System** — see below.

## Wanted System (Phase 6)

A GTA-style **0–5 star** wanted level per player, driven by surveillance and topping out at the
existing **Arbiters** (`plugins/emergency/index.js`). All in the "Wanted system" section of
[`plugins/surveillance/index.js`](../plugins/surveillance/index.js).

- **Lens or badge** (2026-07-25) — `isWitnessed(zone)` = a live, powered, un-jammed camera (PD or
  private) covering the zone, **or an on-scene `flags.police` NPC**. **Bystanders are no longer
  witnesses** — another player watching isn't the law watching. Crime with neither a camera nor a cop
  present earns nothing (except `always`-witnessed crimes like `murder`, which self-report). Police
  both catch crime *and* enforce existing heat — see **Police make you on sight** below. Triggers: a player kill (`player.death` → the 5★ `murder`
  crime), smashing a PD device (+1★), hijacking one (+2★).
  - **`flags.unsurveilled` overrides everything** — a zone off the Architect's grid short-circuits
    both `isWitnessed()` and `witnessRoll()` to *unseen* before the camera check, so **no
    crime is ever witnessed there** — even an `always`-witnessed crime like `murder` self-reports to
    nothing. The Long Watch bunker (`zone_lw_commons` &c.) uses this to stay hidden from the machine.
    Distinct from `lawless` (which lets a crime be *seen* but earns no heat) — `unsurveilled` means it
    is never seen at all.
- **Escalation ladder** (`TIERS`, full roster per star): ★1 Patrol Officer · ★2 ×2 Patrol Officer ·
  ★3 ×2 Enforcement Trooper · ★4 Heavy Enforcer +Trooper · ★5 **Arbiters** (reuses
  `enemy_arbiterclass_enforcement_unit`). Tiers 1–4 are new enemy templates. People, mostly: `rosterFor`
  rolls once per pursuit, and on `K9_P` (25%) of ★1–3 pursuits a K9 comes too (at ★2 in the second
  officer's place). A dog never comes alone and never does the arresting: one that reaches you first
  stands you off (`k9Holds`) until an officer gets there.
- **The response walks in** (2026-12-18). Nobody appears at the scene. For each unit the roster wants, a
  patrol unit of that kind on its beat within `PULL_HOPS` (6) street tiles of the scene is sent first
  (it leaves its beat; the pursuit's end removes it and the beat staffs a fresh one), and otherwise a new
  unit starts `STAGE_HOPS` (6 to 8) street tiles out and runs in, so somebody on foot sees it come round
  the corner. They start `STAGE_LEAD_MS` (24 s) inside `responseDelayMs` to make up the distance. On foot,
  plugins/streetfoes draws a sent unit (`flags.hunter`) covering the street to the tile the pursuit put it
  on (`respond`), then walking up to the suspect and standing there (`detain`); an officer has to be within
  `APPREHEND_REACH_M` (4 m) to put a hand on you. An officer runs the street (the crowd's `run` clip, 4.5 m/s,
  [specter-patrols.md](proposals/specter-patrols.md) "The response"), so it takes a tile every 4 s
  (`ON_FOOT_CHASE_S` after somebody on foot, the same otherwise); a K9 gallops a tile every 2 s either way.
- **Pursuit = search from the scene** (`searchAndPursue`, 2026-07-03; was teleport-redeploy) — units
  head for the **crime scene** (`s.crimeZone`, the zone where the pursuit began) and then *hunt*: each
  4s `wantedTick`, a hunter either engages (same zone as the suspect → `targetId` set, `WANTED_HUNTER_GRAPH`
  cries once then attacks) or takes **one search step** — usually a `findPath` step toward the suspect's
  current zone, but `HUNT_RANDOM` (0.35) of the time (or when there's no path) a random-neighbour wander.
  Movement is server-driven via `moveEntity` (not the graph, which just idles until targeted), so there
  are no innocent-bystander acquisitions and **you can now lose them** by moving and staying unseen.
  Reinforcements after a kill re-muster at the scene.
- **Arrival scales with heat** (`responseDelayMs`, 2026-07-03) — units don't deploy until a star-scaled
  delay elapses from the start of the pursuit (`s.pursuitStartTs`, stamped when heat first goes above 0):
  ★5 = 10s · ★4 = 15s · ★3 = 20s · ★2 = 45s · ★1 = 90s · ½★ = 180s (petty heat gets a lazy response).
  Escalating stars mid-pursuit shortens the threshold, so they can arrive sooner. Once *any* unit has
  deployed the gate is dropped — pursuit then continues every tick. (½★ has no `TIERS` roster anyway, so
  in practice half-star heat draws only the delayed APB, not dedicated hunters.)
- **Clears**: decay one star per 60s **unseen** (in a `flags.safehouse` zone this window is one third
  as long — `DECAY_MS/3`, ~one star per 20s — so a safehouse *actively launders* heat, 3× faster than
  lying low on the street); **death/arrest** wipes it; **`bribe`** an on-scene
  cop (≤2★, `stars×250c`); **`scrub`** a `police_terminal` (hacking check). *(Disguise deferred.)*
- **A head start** (`WANTED_RAISE` with `head_start`, ms): the clock on how long the police take to come starts that much later, while nobody's out after them yet. A breakout through the drain gives a minute (`plugins/jail/grate.js`).
- **Peak charge** (`WANTED_PEAK` action, `s.maxStars`, 2026-07-03) — the spree's highest star level is
  tracked and exposed for booking. Jail books the arrest on the **peak**, not the decayed current level:
  run 5★ down to ½★ and a downing still charges you the full 5★ (5-min sentence + fine). `maxStars`
  resets only when the pursuit fully clears (runtime entry deleted at 0 stars).
- **Evidence & bounty**: witnessed crimes auto-log a `security_clips` row to the PD network + an APB
  (`sendToZone` sirens + `police.dispatch` event — the seam for real AI patrol routing later).
  Players `submit` a crime-tagged datachip to a cop for a credit bounty.
- **HUD**: server pushes `wanted_level`; client renders a neon ★-bar
  ([`wanted.js`](../client/game/js/panels/wanted.js)) that pulses + stings on escalation. While a 3-D view fills
  the room pane (GLASS on foot, a seat) the bar sits on the picture, top centre under the view's own chips, and is
  placed again every half second while it shows; a phone keeps its corner.
- **Deviations**: disguise-clear deferred (needs the appearance system); "murder" = killing a *player*
  (only `player.death` fires).

### Invisible heat (0–100) — the second wanted layer

Alongside the visible star bar runs an invisible **heat** meter per player (`heatRuntime`):

- `addHeat` accrues it from suspicious-but-not-charged acts (e.g. reagent purchases via
  `vendor.purchase`); raising stars also adds `HEAT_PER_STAR` (8) per star.
- It decays `HEAT_DECAY_PER_TICK` (0.35) on the 6s tick and is **persisted to the `heat` player
  flag** (written on raise, on zero, and at logout — checkpoint tier), pushed to the HUD as
  `heat_level`.
- Crossing `HEAT_MAX` (100) **ignites**: `igniteHeat` forces a minimum 3★ pursuit
  (`HEAT_IGNITE_STARS`).
- Other plugins feed it through the **`HEAT_RAISE`** action.

**Being-watched cues:** as heat climbs, the player gets escalating atmospheric lines
(`WATCHED_CUES` — faint ≥25, watched ≥50, closing ≥80), delivered by `maybeWatchedCue` on an
interval that shrinks with heat.

### A citizen's call (2026-11-15)

The `POLICE_CALL` action (`policeCall`, `callTick`) is somebody who panicked and phoned it in:
[plugins/ambient-life panic.js](../plugins/ambient-life/panic.js) (a stranger who won't leave a home,
somebody seen working a keypad) and the burglary plugin's resident once their call lands.

- **1★** (or `params.stars`; burglary passes 0 because its crime already charged), and a patrol: the
  hunter roster mustered at `params.muster` (the hall outside, so it walks in) **25 s** after the call
  (`CALL_PATROL_MS`), not the 90 s a camera's 1★ waits. At ≤3.5★ it arrests (the Apprehend prompt).
- **+½★ every 30 s** (`CALL_STAY_MS`, `CALL_STAY_STARS`) you're still in the room the call came from, and
  the caller watching you keeps the stars from bleeding off.
- **Leave and it's over.** A call made against a clean suspect then sends no hunt of its own
  (`standDown` holds the pursuit until the stars rise past where they were), so the star decays unseen as
  usual. Anything new you do raises a pursuit as normal.
- No call from a `lawless` or `unsurveilled` zone, none against an admin or dev, and one call per suspect
  per room in five minutes.

**Keypad hacking is watched** (`lock.hackAttempt` / `lock.hackEnded`, fired by the engine's `hackDoor` and
`hackresolve`). A live camera on the hacker's side turns to the door, and from then until the lock gives
or they walk off, the `hacking` crime runs as an active offence: every sweep rolls the camera's rising
catch chance (the ATM jack's ramp), and a cop standing there makes them at once. The NPCs standing there
are panic.js's.

### Apprehend — non-lethal detention (≤3.5★)

At `APPREHEND_MAX` (3.5★) or below, hunters **detain rather than kill**: on contact the client gets
an `apprehend_prompt` with a reflex-scaled window (`reflexWindowMs`: 8 s at Reflexes 0 to 12 s at 10) and three choices, resolved by
the `apprehendresolve` command. **Surrender** (`submit`, and the timeout) dispatches `{type:'ARREST'}`
into the jail plugin (live booking, no death); **Flee** (`run`) adds +2★ and the hunt continues;
**Engage** (`engage`) adds +1★ for resisting arrest and sets `s.engaged`: the arresting officer and every
unit on the tile take the suspect as their target and fight, taking them alive if they put them down (the
manhunt branch, as at ★4), and no officer offers to take them quietly again until that response is over
(`despawnHunters` clears it). Checkpoints and other systems can trigger the same flow via the **`APPREHEND`**
action. Above 3.5★ the response is lethal as described above.

### Police make you on sight (2026-07-25)

Arrests used to come only from spawned hunter units. Now **every `flags.police` NPC has the same
powers** — a street cop, a desk sergeant, the Precinct 9 detention officers (Kohl / Pryce / Marlow),
anyone content flags as police. `policeSpot(suspect, s)` runs for every wanted suspect on the 4s
`wantedTick`, *before* the dispatch-delay gate (the officer is already standing there — nothing has to
be dispatched):

- Any un-dead `flags.police` NPC in the suspect's zone ⇒ `s.lastSeenTs = now` (heat doesn't bleed off
  in front of a cop) and:
  - **≤ `APPREHEND_MAX` (3.5★)** → `startApprehension` with that officer as the arresting officer —
    the same submit/run prompt, the same `ARREST` booking. Its own cooldown/dedup guards apply, so a
    cop in the room doesn't re-prompt every tick.
  - **> 3.5★** → the lone officer doesn't tackle a manhunt target; they radio it in
    (`dispatchPolice`, one call per suspect per `COP_RADIO_MS` 30s) and the hunter units handle it.
- Airborne suspects are skipped, same as hunter pursuit.

Detection and enforcement are separate: a cop catching you in the act charges the crime through
`witnessRoll`'s cop branch, while `policeSpot` is about heat **already on your file**. A practical
consequence — walking into Precinct
9's lobby wanted gets you booked by whoever's on shift, and an escapee who reaches the lobby with
their heat restored is grabbed on the spot.

### Admin & upkeep commands

- **`purge`** (admin-only) — "burn the law in the room": clears pursuit state + slate for the zone.
- **`wipe`** — discard-and-clear a camera's capped buffer (the Clear action in the tablet app); see
  the microreel note below for the cap-then-STOP buffer model.

### Notes & caveats

- **`camera_effectiveness` tunable (default 0.5):** every camera catch-chance is multiplied by this
  dev tunable — cameras run at *half* their base rates by default, on top of the visibility factor
  below. The `CAM_CATCH_BASE` 0.2 numbers quoted in this doc are before this multiplier.
- **Camera odds scale with the crime's severity (`sevFactor`, 2026-08-01):** a lens is watched by
  people, and people don't watch all crimes equally hard. Every camera roll — the flat one-shot roll
  in `raiseCrime` and the time-ramped one in `scanActiveCrimes` — is multiplied by the crime's own
  star weight (overrides included) over a **2★ pivot**, clamped to **[0.25, 1.6]** and re-capped at
  `CAM_CATCH_MAX`. So 0.5★ indecent exposure and 0.3★ graffiti roll at a quarter of face value (many
  sweeps before anyone files it), a 2★ burglary rolls unchanged, and 4★ arson rolls 1.6×. Murder and
  the other `always` crimes are unaffected — they never touched the camera roll. **Deliberately
  camera-only:** an on-scene cop still makes you at `COP_CATCH` whatever you're doing, because a
  badge standing right there isn't triaging a watchlist.
- **Player kills charge once:** killing a player charges the 5★ `murder` crime (witness `always` —
  self-reporting) via the crime registry. The legacy +2★ "witnessed homicide" bump was removed
  (2026-07-12) — it double-logged evidence and double-dispatched police on top of the murder charge.
- **Recording is blocked on police networks** (`cmdRecord`) — you can't turn the PD's own cams into
  your evidence farm.
- **More crime wiring than listed above:** `item.given`→`drug_dealing`, `atm.jacked`/`atm.jackResolved`/
  `atm.drained`, `theft.caught`, `vehicle.taken` (as `vehicle_theft`), `burglary.reported`, `hololock.breached`, `bodily.publicRelief`→
  `indecent_exposure`, `vendor.safeHackWitnessed`; witnessed charges also emit `crime.witnessed`.

## The permanent record + the tablet Crime app (2026-07-29)

`crimeBoard`/`crimeHistory` are the **live police board**: in memory, global to every
player, capped at 100, and gone on restart. Right for a dispatcher's screen, useless as a
rap sheet — so a charge that sticks *also* files a lifetime tally in `player_flags`:

| Flag | Written by | Meaning |
| --- | --- | --- |
| `crime_priors` | surveillance `recordPrior()` in `raiseCrime` | JSON `{ crimeKey: count }` — **one** flag, not one per offence |
| `crime_first_at` / `crime_last_at` | same | epoch seconds of the first/most-recent charge |
| `crime_arrests` | jail, at booking | lifetime collars (`jail_prisoners` is the *current* stint only and is deleted on release) |
| `crime_fines` | jail `recordStint()`, at release | ₵ actually kept as fines |
| `crime_served_min` | same | minutes actually served |

One coalesced write per charge / per release, both player-caused and rare — never a tick.

Read back through **`crimeRecordOf(player)`** (surveillance) and **`custodyOf(playerId)`**
(jail). The first is in-memory + flag-cache only, no query; the second is one query and
runs only on the screen that asks. That budget is the point: the consumer is the tablet's
**Crime app** (`plugins/tablet/crime-app.js`), whose **Wanted home-screen card** renders on
every home render — see the `buildWidget` contract in `plugins/tablet/index.js`. That card
is also the only widget in the tablet carrying **`alwaysOn: true`**, so it shows even when
its app is stashed: an alarm you have to opt into is not an alarm.

The app's four screens are all windows onto existing owners — heat and priors from
surveillance, the current stint from jail, star weights from the engine's crime catalogue
(`getCrimeList`), seized property from `police_evidence` filtered to your handle. It holds
no ledger of its own; a number there disagreeing with the one that shot at you is a bug.
**Property is honest about being a graveyard** — nothing in the evidence locker comes back
(see the `police_evidence` comment in `schema.js`), so the screen says so rather than
reading like a claim ticket.

## Crime registry & camera catch (2026-07-02)

The hardcoded per-crime star amounts were replaced with a **data-driven crime registry** plus a
camera-catch reaction. Stars are now **fractional** (half-steps) so petty acts read as a half star.

- **Crime registry** — [`server/engine/crimes.js`](../server/engine/crimes.js) ships the canonical
  crime keys + default star weights (dev-panel editable via the new **`crimes`** table & panel).
  Keys/witness-mode are engine constants; only the star value is content. The registry ships **30
  distinct crime keys** (see `crimes.js` for the full list — theft, robbery, burglary, atm_robbery, arson,
  manufacturing, contraband_possession, indecent_exposure, murder, …). Representative defaults:
  `drug_use` 0.5 (camera-only), `attack_player` 4, `attack_npc` 4, `kill_police` 5 (always reported),
  `hacking` 2, `murder` 5 (always). `getCrimeStars(key)` = DB override → shipped default → 0. Loaded
  at boot (`reloadCrimes`), reloaded on each `PUT /crimes/:id`.
- **`raiseCrime(player, key, zone, suspect)`** (surveillance) is the single charge path: witness-gates
  (`camera` / `any` / `always`), debounces repeats of the same act (12s so swings don't ratchet),
  charges `raiseWanted` by the crime's stars (additive, capped at 5), logs PD evidence, and dispatches
  police for ≥1★ crimes.
- **Triggers wire in via events**: the weapon plugin emits `player.attacked` / `npc.attacked` /
  `npc.killed` (police kill → `kill_police`); `server/engine/drugs.js` emits `player.drugUsed`
  (illegal only — legal drugs carry `flags.legal`); device breach emits `hack.success`. Surveillance
  subscribes to all of these.
- **Self-defence is not assault** *(as built)* — an assault charge lands on the **instigator only**.
  Surveillance keeps an in-memory `defenderOf` map (victim → foe → expiry, **5 min**, lazily expired,
  no tick and no query): `player.attacked` marks the *target* a defender against that attacker, and
  `npc.aggressed` — emitted by `gameLoop` the once, when an NPC lands the first blow on a player who
  wasn't already fighting it — marks the player a defender against that NPC. `player.attacked` /
  `npc.attacked` then skip `raiseCrime` when the actor holds a live defender claim **on that specific
  foe**. The pass is per-foe by design: being jumped doesn't licence hitting the bystander next to you.
- **Camera catch** — when a **live, un-jammed camera** (police or player-owned) is in the zone during a
  crime, `flashCamera` broadcasts a red `camera-alert` line ("…locking focus on <suspect>") to the
  whole room and pushes a `camera_flash` message; the game client flashes a red vignette
  ([`dispatch.js`](../client/game/js/dispatch.js) `camera_flash`, styles `#camera-flash-overlay`).
- **Legal drugs** — a drug with `flags.legal` (coffee, beer) draws no police heat and is sold by
  ordinary vendors (no dealer/trust gate). Toggle it in the **Drugs** dev panel (Legality dropdown).

## Probabilistic witness model + ongoing-crime catch (2026-07-03)

No witness catches a crime with certainty anymore. **All** crimes route through one probabilistic
gate, `witnessRoll(zone, witness, onCamera, camChance)` (surveillance), which replaced the old
deterministic `witness === 'camera' ? onCamera : isWitnessed(zone)` branch inside `raiseCrime`:

- **Camera** — rolls `camChance`: a flat `CAM_CATCH_BASE` (0.2) for a one-shot act, or the
  duration-ramped `camCatchChance(elapsed)` (0.2 → `CAM_CATCH_MAX` 0.9 over `CAM_CATCH_RAMP_MS` ~30s)
  for an ongoing one. Quick jobs can slip a lens; lingering ones almost always get made.
- **Cop** (`any`-witnessed only) — an on-scene, living `flags.police` NPC catches you at `COP_CATCH`
  (0.9): very high. (`camera`-only crimes ignore the cop; `always` crimes self-report.)
- **Bystander — removed** (2026-07-25) — the `BYSTANDER_REPORT` (0.12) branch and its constant are
  gone. Another player in the room is not a witness the law hears from.

`witnessRoll` returns the **witness source** — `'camera'` | `'cop'` | `'always'` | `false` — not a
plain bool (every caller still reads it as truthy/falsy). `raiseCrime` uses it to pick the callout:

- **Camera** → `flashCamera`: the red "a lens swivels, locking focus on …" line *plus* the
  `camera_flash` full-screen overlay.
- **Cop** → `flashCop`: one of four `COP_SPOT_LINES` naming the officer ("*Sergeant Vale stops
  mid-step, eyes fixed on …*"). **No `camera_flash`** — the client overlay means "a camera made you",
  and this wasn't one. The siren one-shot upgrades to `SFX_PD_ALERT` (the crisp dispatch ping a PD cam
  gets), because a cop's collar goes straight onto the police net.
- A `forced` charge with no live camera but a cop on scene is attributed to the cop as well — that
  covers the ongoing-crime scan and the guaranteed-witness paths (a witnessed attack, a vendor
  catching you at their safe).

Because a failed roll returns *before* the 12s debounce is stamped, repeated acts (combat swings,
repeat drug hits) simply re-roll — that's where "variability over time" comes from for one-shot acts.

Ongoing offences additionally run through an **active-crime tracker** (`activeCrimes` map +
`scanActiveCrimes`, on the 5s surveillance tick), which re-rolls `witnessRoll` each tick with the
time-ramped camera odds and charges via `raiseCrime(..., forced=true)` on a hit (then drops the entry;
the 12s debounce covers a resumed streak). Leaving the zone ends the offence. Two feed it:
- **ATM breach** — the crime chance now starts **when you `jack` in, not on success**. `atm` emits
  `atm.jacked` (begin, key `hacking`, 180s safety cap) and `atm.jackResolved` / `atm.drained` (end).
  The old on-success `emit('hack.success')` charge was removed. `atm_robbery` (draining, `always`) is
  unchanged.
- **Indecent exposure** — a player **naked (nothing on torso *and* legs) where a witness (live camera
  or on-scene cop) can see them** is a continuous offence; the scan derives it from equipment each
  tick (`nakedAmong`) and charges `indecent_exposure` (0.5★) on a caught roll. Dressing or leaving
  ends it.

`isWitnessed(zone)` stays deterministic — it now serves only heat-decay/visibility (wanted tick,
witnessed-homicide gate), not the catch roll. Both `isWitnessed` and `witnessRoll` short-circuit to
`false` in a `flags.unsurveilled` zone before the camera check (see the Wanted System above).

### Cameras see worse in low visibility (2026-07-09)

A PD/player camera's catch rate is calibrated for **clear conditions**; darkness (night blackout,
storm, fog, ash) blinds the lens the same way it blinds a fighter's aim (combat's
`darknessHitPenalty`). `witnessRoll`'s camera branch multiplies `camChance` by
`cameraVisibilityFactor(zone)` = `getZoneVisibility(zone).category` mapped through the shared
`LIGHT_LADDER`: `clear` and brighter → **1.0** (full default rate); each band dimmer than `clear`
loses `CAM_VIS_STEP` (0.18) — `dim` 0.82, `gloomy` 0.64, `dark` 0.46, `murk` 0.28 — floored at
`CAM_VIS_FLOOR` (0.10) so a pitch-dark street still isn't a guaranteed free pass. Because
`scanActiveCrimes` re-rolls this each 5s tick, a lower per-roll chance also **lengthens
time-to-detection** for ongoing offences. Only the camera witness is degraded — an on-scene cop or
bystander (human eyes) still sees you at their usual odds.

### A feed on your own television (`patch`) — *2026-07-30*

A **consumer tape deck** can take one of your cams as its input instead of a cassette, so a live
feed plays on the set in the room you're sitting in: `patch <cam>` at the deck, the **Patch →**
action on a focused cam in the SPECTER app, or the `IN` row on the deck panel. The mechanism and
every gate live in broadcast — see
[systems-broadcast.md § The spare input](systems-broadcast.md#the-spare-input-a-specter-camera-instead-of-a-tape-flagsdeck_cam_source).

What this system owns is the **frame**, and it is not re-derived anywhere else. Two exports are the
only sanctioned route for another plugin to turn a device id into something watchable:

| export | returns |
|---|---|
| `camSourcesFor(ownerId)` | the owner's undamaged cams as pickable inputs (`{deviceId, zoneId, kind, label}`) |
| `camPatchFrame(deviceId, ownerId)` | `{label, zoneId, status, frame}` for one owned cam — `null` if the device is gone |

Both run off the existing 4 s `allDevices()` cache and `getInterferenceZones()`, so **neither adds a
query**, which is what makes them safe to call from a 5 s tick. Because `deviceStatus`/`deviceFrame`
decide the frame, a spoofed cam tells the same clean-empty-room lie on a living-room TV that it
tells in the hub, and a jam reads as `▓ JAMMED` rather than as a working feed.

Consumer decks only: this is a feed on **your** wall, not on the air. Putting a cam on a citywide
channel is still the piracy path (`pirate` → `air live`), and still a crime.

### Microreels, capped buffers & the in-app viewer (2026-07-10)

The SPECTER **tablet app** ([`plugins/tablet/surveillance-app.js`](../plugins/tablet/surveillance-app.js))
became self-contained, and "clipping" was re-pointed at reels rather than physical chips.

> **Update — tablet-only retirement + possession model (2026-07-10).** The three standalone client
> panels — `surveillancehub.js` (`#shub-panel`), `datachipreplay.js` (`#chip-panel`), and
> `specterinstall.js` — were **deleted**. SPECTER's UI is now **tablet-only**; the server plugin is
> unchanged, so `hub` / `use spy_deck` / `use datachip` / `replay` and the `use <specter program>`
> install still fire the same pushes — `dispatch.js` just **reroutes** them into the tablet
> Surveillance app: `surveillance_hub` → open the tablet hub (+ `hubclose` to stop the 5 s update
> push; the tablet self-polls), `datachip_replay` → the tablet reel viewer rendered **directly from
> the pushed payload** (already authorised by carrying the chip — no owner-gated refetch, so traded
> evidence still plays), and `specter_install` → the firmware-flash **folded into the tablet shell**
> (`openTabletSpecterInstall` / `mountSpecterInstallFlash` in `tablet-os.js`, retinted to `--mg-accent`).
> **Microreels are now possession-gated and clip mints the chip:** a microreel **is** the datachip you
> carry. `clip` now calls `physicalizeClip` to drop the reel's `item_datachip_<id>` straight into your
> kit; `microreelList` + `getMicroreel` key on **carrying** that chip (not `owner_id`); `deleteMicroreel`
> crushes the carried chip. Net: reels are tradeable — hand someone the chip and the reel goes with it,
> and you lose access. (`collect` remains for **auto-banked evidence** clips a camera captured on its
> own, which still have no chip until pulled.) The bullets below describe the prior owner-backed,
> clip-≠-datachip model and are superseded on those points.

- **Clip → microreel, not datachip.** `clip` now writes a `security_clips` row (a **microreel**) and
  **clears** the camera's live buffer so it records again — it no longer mints an `item_datachip_<id>`.
  Physical **datachips** stay a separate, deliberate export: `collect` (or the crime auto-bank) still
  physicalizes a clip into a tradeable/evidence item + its airable broadcast (`physicalizeClip` /
  `ensureClipBroadcast`), unchanged. The tablet's **Microreels** list is now backed by the owner's
  `security_clips` (`microreelList`), decoupled from inventory chips.
- **In-app viewer.** Opening a reel renders the app's **own** inline viewer (`view: 'reel'` →
  `renderReel`/`wireReel` in [`tablet-os.js`](../client/game/js/panels/tablet-os.js)): CRT screen,
  colour-coded transcript, client-side play/scrub. No handoff to the standalone `#chip-panel`
  (`datachipreplay.js` — *since deleted*; a physical `use <datachip>` also routes to the tablet
  reel viewer now).
- **Speech vs. narration colour.** `captureZoneLine` tags each frame `kind` (`say` → speech,
  `zone_event` → narration/emote); the buffer log and reel viewer colour them apart via theme tokens
  (`--mg-accent` speech / `--shub` narration), so the split re-skins per tablet theme.
- **Buffer caps and STOPS.** `CameraBuffer.push` no longer rolls over: at the `camera_buffer_lines`
  tunable (default **25**) it sets `full` and banks nothing more **until reset**. Reset is `clip`
  (save + clear) or the new `wipe`/**Clear** action (discard + clear). Capture stays activity-only
  (speech/arrivals/exits/emotes/actions via `zone.broadcast`) + content-diffed, so an empty room never
  spends buffer slots.
- **Home notification.** `pendingClipCount` (cams with unclipped footage) drives a red badge on the
  SPECTER home tile (`buildHome.notify` → `renderHomeApps`).
- **SPECTER Firmware Drive + install flasher.** SPECTER is acquired as a one-shot firmware install,
  not a carried spy-deck: the **SPECTER Firmware Drive** (`item_specter_program`, tag
  `specter_program`) — a cyberpunk USB stick — is `use`d to flash SPECTER onto the tablet. The server
  handler (`doInstallSpecter`) still sets the install flag + consumes the drive, but now returns a
  `specter_install` message; the client plays a cosmetic **firmware flasher** overlay
  (formerly `specterinstall.js`, *since deleted* — now folded into the tablet shell via
  `openTabletSpecterInstall`/`mountSpecterInstallFlash` in `tablet-os.js`, routed in `dispatch.js`): the
  drive slides into the tablet's data port, the screen boots, and a hackery erase→write→verify→patch
  log fills a progress bar before "SPECTER INSTALLED". The old carried **spy-deck** (`item_spy_deck` →
  `hub`/standalone `#shub-panel`) still works but is superseded by the tablet app; retiring it is a
  vendor-side follow-up.

## Painted lenses (2026-11-15)

Graffiti's `tag camera` paints over a camera's lens, and cleaning's `clean camera` takes it off; the verbs are theirs and the writes are this plugin's (`paintLens`, `cleanLens`, `camerasHere` in [index.js](../plugins/surveillance/index.js)), since it's the only writer of `security_devices`.

- **State** is `status_flags.painted` = `{ by, handle, at, maint }` on the device's row, so it's in the device snapshot and survives a restart. Reading it is [lens.js](../plugins/surveillance/lens.js)'s `isLensPainted`, sync and query-free. A write invalidates the snapshot and re-indexes the recorders.
- **Blind.** `deviceStatus` returns `painted` (ahead of jammed and spoofed), so the hub tile, the TV patch and the envcontrol door panel show paint (`PAINTED_FRAME`, and `PAINTED OVER` on the tile), and `refreshRecordingCams` drops the lens from recording. `cameraLiveInZone` and `watchedZones` skip a painted lens, so the witness gate does too. Nothing else in the gate changed.
- **Caught raising the can.** `paintLens` charges `vandalism` before the paint goes on. The camera being painted rolls `LENS_CATCH` (0.5, times the weather factor and the Null veil); a hit is a forced charge with the lens's own red flare. Every other camera and cop in the room gets the ordinary roll. Painting your own camera is no crime. The owner gets a `⚠ TAMPER` ping.
- **The way back.** `clean camera` with a tool, by anybody. A lens painted while it was on the police network sets `maint`: four game hours later (`LENS_MAINT_GAME_MS`) `isLensPainted` says it's clean, and the 10-minute `crewWipesLenses` sweep clears the row and tells the room a city crew wiped it. A private lens has no crew.
- **Content.** `status_flags` is exported for the police cameras, so a deploy puts a painted PD lens back to clean, and a painted lens on a dev DB will show in a `content:export`. Clean it first.

## Runtime cost — how the ticks read the device table (2026-07-27)

Surveillance was, by measurement, **45% of all database traffic on an idle server** (97 of 215
round trips per 75s with one player standing still). Not because it does anything wrong, but
because the 5-second tick asked the same small table the same questions repeatedly: one SELECT for
recording cams, one for motion sensors, one for interference zones, then **one more per occupied
zone** for "is a camera watching here?". The table holds tens of rows, and at the time **zero** of
them were recording and **zero** were motion sensors — it was paying full freight to be told
nothing, six times a tick.

**`allDevices()`** now reads the whole `security_devices` table **once per tick** and every one of
those questions is answered from that snapshot — `refreshRecordingCams`, `pollSensors`,
`getInterferenceZones` and `cameraLiveInZone` are all filters over it, and so are `buildTiles` (the
hub), `batteryTick` and `expireStickyCams`.

**The snapshot is re-read only after `invalidateDeviceCache()`** (October 2026). It used to be a
short TTL (4 s, then 12 s), which meant a SELECT every few seconds for as long as anyone was online
and kept Neon from ever suspending. Every runtime writer invalidates: the writers in
`plugins/surveillance/index.js`, the two Nullcraft ops in `nulltarget.js` (through a wrapper on the
`tech.targets` hook) and the `zone.delete` hook. A 30 minute backstop covers the writers outside
the process: the content deploy, regress and the offline scripts. A write that lands while a read
is in flight bumps a generation counter, so that read is never stamped fresh. A failed read keeps
the last good snapshot rather than caching "no devices", which would silently switch surveillance
off.

Two related changes in the same pass:

- **`scanCarried()`** replaced the separate `nakedAmong`/`rawAmong` scans. They asked two different
  questions about the same inventory rows of the same players in the same tick; it is now one
  `GROUP BY` with two `BOOL_OR` aggregates. It also **caches per player** — the answer only changes
  when that player's inventory does — dropped on `inventory.changed` (so a real change lands on the
  next sweep). Most `player_inventory` writers don't emit that event (`put`, vendor trades,
  crafting, jail confiscation), so any typed command outside a short list of movement, look and
  talk verbs marks the player's entry untrusted, and a read taken within 3 s of a command isn't
  trusted either. A respawn and a jail booking clear it too. What's left is bounded by a 30 minute
  TTL (it was 60 s, a query a minute per player under a camera). Pruned on `player.logout`, like
  the plugin's other per-player maps.
- **The PD network id** is fixed content read once and latched, instead of re-read per evidence
  clip. It only latches a *real* answer, so a fresh DB mid-seed doesn't cache "no PD" permanently.

**Left alone deliberately:** the broadcast plugin keeps its own live `security_devices` read. The
comment there explains why — no funnel to hang invalidation off, and a stale answer would make a
talkshow guest materialise on camera. That is a correct refusal of silent staleness, not an
oversight.

## Patrols and WARDENs

SPECTER-PD units on patrol ([plugins/patrol](../plugins/patrol/README.md)) are enemies flagged `police`, so `copInZone` counts them as badges and `policeSpot` arrests through them; a scout drone is `patrol_eye`, which `isWitnessed` counts as eyes but not a badge. The WARDEN plate cameras are `security_devices` of kind `warden` on the police network, counted in `CAM_KINDS`. A K9 hunting a suspect steps every 2 s, an officer every 4 s, on foot or not (`searchAndPursue`). A unit sent after a crime may be one of these, pulled off its beat (`patrolToPull`).
