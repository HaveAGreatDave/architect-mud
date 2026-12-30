# elevator

**Purpose**: Lets a building stack its floors on separate z-levels and connect them with an elevator car instead of a stairwell, and lets that car present its stops as arbitrary display floor numbers (e.g. 50+) decoupled from the real `grid_z`. The car is an ordinary interior zone; the whole feature is data-driven off two zone flags.

## One car, shared

A lift is one car (`car.js`). It stands on one floor, with one pair of doors, for everybody: players and NPCs call it, wait for it, ride it together, and it stops where each of them asked to go.

- **The call button.** Every landing has one: a plate beside the doors in 3D (`liftCallAt` in client/shared/room-layout.js, F or a click), and `[Press the call button]` in the room's text. Both send `call lift`, which presses it and nothing else; so does `press button`. Walking up to the doors doesn't. It's lit from the press till the doors open, for everybody on the landing (`lit` in `carState`).
- **The wait.** The doors stay shut till the car is there. A car on another floor takes 3 to 5 s to come (`travelMs`, never under three seconds with no player aboard), and longer if it stops on the way. One that's already there behind shut doors takes `TIMES.part` to open them. `in` is a step if the doors are open; if they aren't, it presses the button and you're stepped in when they are.
- **Where it goes next** (`nextStop`): it carries on the way it's going while anybody wants a floor that way, then turns round. Unwanted, it shuts its doors and stays where it is.
- **Where it stands with nobody about** (`restAt`): on a floor upstairs, worked out from its id and the clock and changed every ten minutes, never the lobby. Coming in off the street there's always a car to wait for.
- **How long the doors stand open** (`dueAt`, the numbers are `TIMES`): 5 s for a player it came for, 8 s for one still choosing a floor, a beat after the last person through otherwise, and never more than 10 s while somebody elsewhere is waiting.
- **NPCs** go through the same doors. Their step into or out of a car is caught by a step gate (`liftStep`, `registerStepGate` in engine/movement-gates.js) and finished here: they walk to the button (`TIMES.reach`) and press it, unless it's already lit, stand back beside the doors, get in, and get out at their own floor. While the car has them they carry `_lift` and `_heldBy: 'elevator'`, which keeps the behaviour tick off them. An enemy or anybody fighting only presses the button; an escorted NPC or one another plugin has hold of walks straight through with whoever leads them.
- **It takes six NPCs** (`CAR_HOLDS`), and a player always fits. Full, it goes past a floor where only more NPCs are waiting and comes back for them.
- **Only in a building with a player in it.** With nobody there NPCs hop landing to car to floor, a step a tick, and the car keeps no state and no timers. The last player to leave puts it back that way (`settle`).
- **Nothing is saved.** All of it is RAM, and a restart finds every car where `restAt` has it.


## The contract

An elevator car zone carries:

```jsonc
"flags": {
  "elevator": true,
  "hide_exits": true,                                // suppress the engine exit list (see below)
  "elevator_floors": [
    { "n": 54, "zone": "zone_halcyon_exec",        "label": "Executive Suite" },
    { "n": 50, "zone": "zone_halcyon_concourse",   "label": "Halcyon Arcade" }
  ]
}
```

**Gated floors.** A ride is a teleport, so it would otherwise skip every law a walked
step obeys. `cmdFloor` runs the move-gate chain (`runMoveGates`) against the destination
before the doors seal, marked `bypassEncumbrance` so the walking laws (pacing cadence,
carry weight) stay out of it. A blocking gate refuses at the panel — that's how a
`flags.residents_only` amenity floor is private by lift as well as by door, with nothing to
author here. No floor carries it today: the Solenne's roof is one open deck
([solenne-roof.md](../../docs/proposals/solenne-roof.md)), and what's the residents' there is
the airfield, not the floor.

`n` is the number shown on the panel and typed by the player (`floor 54`); it is **independent** of the destination zone's `grid_z`. The content is still responsible for wiring real exits (an `up` multi-exit to every floor, each floor's `in` back to the car, and an `out` to the lobby) so NPC pathfinding and the zone-connectivity validator stay happy — this plugin only adds the numbered, teleporting convenience layer on top.

**Ground floor is implicit.** The panel always includes a **Floor 1 — Lobby** stop synthesized from the car's `out` exit, so the content never lists it and every car has a way down. Riding to it is a ride like any other (and reads as *descending*).

**NPCs find their way by the real exits, not the panel.** NPCs (and the connectivity validator) path over the real `up`/`in`/`out` graph, which `hide_exits` does **not** touch — so keep those exits wired. Hiding is display-only. Their pathing works on destination **zone IDs**, so the shared `up` label never causes ambiguity — the planner already knows which floor. When an NPC steps into or out of a car, `moveEntity` (engine) reads `flags.elevator` and swaps the default "climbs the stairs" flavour for elevator lines ("*steps into the elevator*" / "*The elevator chimes and X steps out*").

## Player verbs

- `in` at a car's landing: a step aboard if the doors are open, else the button and a wait (above).
- `call lift` (or `call the elevator`, `press button`, `press the call button`): presses the button and nothing else.
- `out` in a car — steps you onto the floor the car is **parked on** (not the authored `out` exit), using the real car→floor exit when one is wired so doors/gates/broadcasts behave like any walked step. Parked at the lobby (or before any ride) it falls through to the ordinary `out` exit.
- `floor <n>` — while standing in the car, asks it for floor `n`. It may stop for somebody else first. **You stay in the car**: when it settles the doors stand open on that floor and `out` is what puts you on it. The ride is **timed** (`travelMs()` scales with the floors it passes: a hop to the gym is quick, the penthouse is a haul, clamped 1.6–5s) with the counter ticking by mid-ride, and lands with an **arrival chime** (an actual bing-bong SFX to the rider, `SFX_ELEVATOR_CHIME`, plus the flavour line). Bare `floor` reprints the directory. Refuses cleanly when you're not in an elevator or the number isn't on the panel.
- **Bare number** — typing just `44` in a car is the same as `floor 44` ("enter the number only"). Outside a car a stray number is left alone (stays "unknown command").
- `up` / `down` in a car — do **not** ride the raw exit; they reprint the panel and point you at the number entry, so the timed ride is the only way between floors. Outside a car they're normal movement.
- **`1` / `floor 1`** — sends the car down to the ground-floor lobby (the implicit default stop); `out` there is the ordinary lobby exit.

## Hooks consumed

- `zone.describeRoom`, on a landing: the call button, as a link that sends `call lift`.
- `zone.describeRoom` — called `(zone, player)`; renders the clickable floor directory into an elevator car's room description, so LOOK always shows the buttons (each `[NN]` is an `action-link` sending `floor <n>`). While the car is standing at a floor it also renders the doors-open line carrying a real `.action-link.exit-link[data-target="out"]` — that link is what lights the `out` button on the client d-pad (`render.js` derives d-pad availability from exit links in the room text), which a `hide_exits` car would otherwise never have.

- `room.npcStage`: where somebody waiting for a car, or riding one, stands in the 3D room: `{ by, i }`, the room the doorway leads to and their place at it, or `{ by, press: true, clip: 'reach' }` while they're at the button (plugins/roomstage `byDoorway`).
- `room.viewer`: `lifts`, how the building's cars stand (`carState`), with each `room_view`.

## Gates registered

- a move gate (players) and a step gate (NPCs), both `elevator`: nobody goes through a car's doors unless the car is standing there with them open.

## Input matchers registered

- `/^\d+$/` — bare-number floor entry (car-only; falls through otherwise).
- `/^(up|down)$/i` — the in-car raw-direction redirect (car-only; falls through to movement otherwise).
- `/^call (the )?(lift|elevator)$/i`: the button on a landing.
- `/^(press|push) (the )?(call|lift|elevator)? button$/i`: the same, and only at a car's landing. Anywhere else it falls through (`press` is psionics').
- `/^(out|exit)$/i` — step out onto the parked floor (car-only, and only while parked somewhere other than the car's own zone; falls through to normal movement otherwise, which is what makes `out` at the lobby ordinary).

## GPS auto-walk rides the lift

A car's floors are all wired as `up`, and the car **refuses `up`** — which made the lift
the one thing on the map that GPS auto-walk could not cross. It sent `up`, was told to
enter a number, made no progress twice, and stopped standing in the car.

The fix splits across two seams and adds no new verb — the walker types what a player
would type:

- **`plugins/elevator/floors.js`** — the floor table (`floorsOf`, `floorFor`, the implicit
  Floor 1) lives in a module with **no side effects**, so GPS can ask "which button reaches
  this zone?" without importing the plugin's registrations. `index.js` imports it too;
  there is one table.
- **`routeDirs` in `plugins/gps`** emits the literal **`floor <n>`** for a car→floor hop
  instead of a direction. Everything else in the route is unchanged.
- **`elevator_doors`** (`{ floor, zone }`, this rider only) is sent whenever the doors come
  to rest open on a floor — at the end of a ride, and on pressing the button for the floor
  you are already parked on. That second case is also why pressing your own floor returns
  an `output` and **not an `error`**: an error would send the walker off routing *around*
  the lift.
- The client (`minimap.js`) rides it: press the button, stop stepping, wait for
  `elevator_doors`, send `out`. `out` is a real move onto the floor, so the ordinary
  confirmation path resumes from there. The step watchdog is widened to 25s for a ride,
  and starts again with each `elevator_ride`, since the car may stop for somebody on the way.
- **`elevator_wait`** (`{ car, zone }`) is sent when `in` found the doors shut. The
  hop stands for up to 45s, and the server steps the walker in when the doors open.

A human rider sees none of this; `elevator_doors` renders nothing.

## Events emitted

- `elevator.boarded` `{ player, car, zone, n }`: the doors have shut on a player and the car is off to `zone`. One for each player aboard.
- `elevator.parked` `{ player, car, zone, n }`: the car has stopped with its doors open on a floor. One for each player aboard; plugins/roomstage sends the rider the car again, open on that floor.
- `elevator.changed` `{ car, zone, open }`: the car moved off, stopped, or its doors opened or shut. plugins/roomstage works out again who can see into the car and out of it.
- `room.peopleChanged`: somebody started or stopped waiting at a landing.

## Messages sent

- `lift_state` (`carState` in car.js: `{ car, at, zone, open, lit, ts }`, `lit` being the landings whose button is pressed, and `to`, `toZone`, `ms`, `t` while it moves), to everybody in the building on every change. The 3D view draws the doors, the figure over them, the light in the call button and who's in the car from this alone (client `freelook-view.js` `liftCars`).
- `elevator_ride` `{ car, from, to, zone, ms }`, to each player aboard as the doors seal: how long this leg takes and between which floors. The 3D view counts its read-out through the floors, sways the eye as the car starts and stops and plays the shaft (client `freelook-view.js` `freelookRide`, docs/proposals/building-stage.md "The ride"). A text client ignores it.
- `elevator_doors` and `elevator_wait` (above), for the GPS walker.
- `zone.entered` — when you step `out` onto a floor (via `cmdMove`, or emitted directly on the teleport fallback), so movement-reactive systems (ambience, weather, quests) treat it like any other move. The ride itself moves nobody and emits nothing.

## Data schema

None. State is entirely in-content (the two zone flags).

## Extension points

- `zones.flags.elevator` / `zones.flags.elevator_floors` — any building can opt in by flagging a zone; nothing is hardcoded to Halcyon.
- `zones.flags.hide_exits` — a generic engine (describe.js) convention, not elevator-specific: any zone can suppress its player-facing exit/room/building list while keeping the graph intact. The elevator car opts in so the floor panel is the sole exit UI.
