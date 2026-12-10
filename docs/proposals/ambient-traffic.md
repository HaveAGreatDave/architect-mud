# Ambient traffic: hover cars and aircraft that fly past

**Status: phase 1 built (2026-12-08, uncommitted): the sky lanes, drawn and heard from the free camera on foot, the truck cab and the boats, and a line in the text game. Phase 3 built (2026-12-09, uncommitted): hover cars on the street kit's licensed lane, and they hit walkers standing in it. The cockpit, hits and shots in the sky (phase 2) are design.**

The city's sky is empty unless a player is flying. This proposal puts a light, steady trickle of
hover cars and small craft over Coldwater: three to eight in view at a time, more at the rush hours
and almost none at 3 am. A player can be hit by one and can shoot one down.

## The rule: a car is arithmetic, like a flock

Ambient traffic follows the rule the birds follow ([systems-fauna.md](../systems-fauna.md)): **a
vehicle is a pure function of its lane, its slot and the wall clock.** There is no table, no row and
nothing to spawn. Where a car is, which car it is, its livery, its heading and whether it's landed are
all worked out from `(laneId, slot, Date.now())`.

That's what lets three programs agree about the same car with nothing on the wire:

- GLASS draws it.
- The text game describes it (`A Wraith whines overhead toward the Basin.`).
- The server checks a collision or a shot against it.

All three call one file, `client/shared/sky-traffic.js` (`client/shared/traffic.js` is the street signals' phase, a different thing). Like `birds.js` it imports nothing and knows
nothing about the map: the caller passes in what it needs. The clock is wall time (`Date.now()` plus
the server's offset), never `performance.now()`, or a reload teleports every car.

This costs nothing on Neon and nothing on the hot path. No tick, no query, no message per car.

## Phase 1: sky lanes

### Lanes

A lane is a content row: a polyline of points at a set height band, with its ends usually on an
airfield or pad from the flight system's field list. A pad end means a car takes off or lands there
on the clock; an open end means it flies off the region's rim.

Starting lanes, all over Coldwater:

| Lane | From | To | Band |
|---|---|---|---|
| Marrow run | Higher Purchase (`af_dealer_marrow`) | Coldwater Regional (`af_regional`) | low |
| Solenne commute | Solenne Sky Pad (`af_solenne`) | Stacked Deck (`af_stackeddeck`) | low |
| Threshold shuttle | Threshold Helipad (`af_helipad`) | Coldwater Regional | cruise |
| Basin crossing | Echelon helipad side | east rim | cruise |
| Through route | west rim | east rim | high |

Lanes live in `content/sky_lanes/` (one file per lane), so a new lane needs no code. They never reach the database: `node scripts/content/bake-sky-lanes.mjs` bakes them into `client/shared/sky-lanes.js`, which GLASS and the server both import, the way the liveries are baked. Re-bake after editing a lane; the gate fails a stale bake. The bands
are the flight system's low, cruise and high, so the existing `overflyNoise` reasoning carries over:
a high lane is barely heard from the street.

### Slots and the day

Each lane has a slot count and a period. Slot `i` sets off at `i * period / slots`, offset by a hash of
the lane id. Every pass, a hashed draw against the hour's **density curve** decides whether the slot
flies this time, so the sky thins at night without any car vanishing in the middle of a flight. The
curve is one table in `traffic.js` (peaks at about 08:00 and 18:00, a floor near 03:00).

Each pass also draws its class and livery from the hash: mostly hover cars from `HOVER_CARS` in
`client/shared/hover-cars.js`, with a few of the flight system's light aircraft on the cruise and high
lanes. The draw uses the finalised FNV hash (murmur3's fmix), because plain FNV clusters on ids that
differ only in their last digit.

Along the lane the car eases in and out of the pads (take-off, climb, cruise, descend, settle) and
banks into each corner. Cruise speed comes from the class's flight-model row, so a Hornet is quicker
than a Wolverine.

### Drawing it

- **Meshes:** the hover cars' existing meshes and liveries, through GLASS's instanced path. No new
  models in phase 1.
- **Distance:** full mesh near, a coarse mesh mid-range, and past that only the nav lights (a red, a
  green and a white strobe as point sprites). At night the lights are most of what you see, and
  they're cheap.
- **Budget:** a cap of eight drawn cars, nearest first, from the street life's budget. Phones draw the
  lights only. GLASS Lite needs no bake, since nothing here is a building.
- **Sound:** each class's fan voice from `engine-audio.js` at the lowest priority in SIREN's voice
  pool, so the player's own craft and anything nearer always wins a voice.

### The text game

`describe.js` asks `traffic.js` which passes are over or near the room's tile in the last few seconds,
the way it asks about birds, and prints one line with the class and heading. Inside, or on a high
lane, it stays quiet. No line more than once a minute per room.

## Phase 2: getting hit and shooting one down

Both are checked on the server, which runs the same function as the client, so it knows where every
car is without being told.

### Getting hit

- **A player's craft:** the flight plugin already reconciles each airborne player's position.
  On that reconcile, it asks `traffic.js` for passes within a few metres of the craft at that moment.
  A hit uses the existing collision damage on both sides. The ambient car is downed (below).
- **Someone on foot or on a roof:** only possible where a lane comes down to a pad. A pad has a
  clearance check: a car about to land on an occupied pad holds and goes round. Nobody is hit
  standing still on a pad; this is a design rule, not luck.

### Shooting one down

Air combat targets an ambient car by `laneId:slot:pass`. The server works out where it is, runs the
ordinary to-hit and damage, and a car that loses its hull is **downed**.

A downed pass is the only state the system keeps:

- One RAM map on the server, `downed: Map<"lane:slot:pass", { at, x, y }>`, cleared when the pass
  would have ended. No DB write.
- One message to players in range (`traffic_downed`), so the clients stop drawing it and play the
  crash: the existing break-up death-cam pieces, a fall, smoke, a burning wreck where it lands.
- The wreck is a short-lived prop on the tile it lands on, searchable like any wreck, using
  `registerTransientZone` only if it lands in a void.
- The next pass of that slot flies as normal. The city doesn't run out of cars.

A client that joins mid-crash gets the downed list in its normal world snapshot.

### Consequences

Shooting down a civilian car is a crime in the city: it charges through the wanted system
([systems-surveillance.md](../systems-surveillance.md)) the way a detonation does. A car on a lane
that crosses lawless ground (the Reach) carries no charge.

## Phase 3: streets (later)

The same function on a second kind of lane: the street kit's licensed lane
([coldwater-streets.md](coldwater-streets.md)), a metre up, slowing at zebras and bridges.
Car parks and the dealership's lot become pads, so parked cars come and go. This is left for later on
purpose: a street car shares space with players on foot, so getting hit there needs more care than
in the sky.

### As built (phase 3)

- `client/shared/street-traffic.js`: `streetSlot` is one car, `streetTrafficNear` the cars near a spot, `streetHitAt` whether a car's box went through a point between two moments. Cruise 13 m/s, down to 4 over the 22 m either side of a zebra, read off a time-against-distance table so it's still a function of the clock. Each way keeps 1 m right of the centreline, 3 ft up. A lane's end is where its street turns off the kit, so a car never appears there: it comes down onto the lane out of the sky along the street's line, from 350 ft 150 m out, and climbs off the far end the same way, steeply at first to clear the corner buildings. Only a car down on the lane (`onLane`) can hit anybody. The hour is floored inside it, so a client with a fractional hour and the server agree on which cars are there.
- `content/street_lanes/`: 26 `gen_*` lanes written by `scripts/content/street-lanes-from-map.mjs` from the map snapshot, one per straight run of paved kit tiles at least four long, crossings on the middle tile of each block as `kitPlace` has them. Baked by `bake-street-lanes.mjs` into `client/shared/street-lanes.js`. Re-run both after the streets change; hand-written lanes (not `gen_*`) are left alone.
- GLASS: `panels/sky-feed.js` adds up to ten street cars within 12 tiles to the same contacts as the sky cars.
- Collisions: `plugins/streettraffic`, once a second, sweeps each GLASS walker's `_footPos` against the last second of cars. A car never stops: one light strike at a crawl, up to three heavy ones at cruise, death through `handlePlayerDeath`, `street.hit` fired. One hit per 6 s.
- Player vehicles: a street car never stops for somebody on foot, but it waits behind a player's rig, or a car or aircraft on the ground (`streetHold`). It eases to a stop 8 m back, honks every 2.5 s, and after 5 s hops over at twice its speed until it's back where its clock says. The hold is a function of the car's clock position and the vehicle's, with no memory, so the server works it out from the same `map.position` answers and never hits a walker with a car that's waiting or hopping. GLASS reads vehicles from the contacts (and the truck cab's own rig); the horn is `HONK` in `seat-audio.js`, positioned where the car is.
- Gate: `scripts/shapes/street-traffic.mjs`.
- Not yet: a car held right at a short lane's end can still vanish about 270 ft up when its pass runs out, the text game's line, and the two-wide streets drive as two separate lanes.

## Later still

- **Named drivers.** A slot can belong to an NPC: `npc-day.js` already makes a person's day a function
  of their id and the clock, so a commuter could fly home at 18:00 to their own building. Downing
  that car then hurts that person.
- **Patrol craft and taxis** as lane classes with their own reactions: a patrol lane that turns
  toward a wanted player, a taxi you can hail at a pad.

## What this must not do

- Never store a car, spawn one or send a position per frame. If a change needs that, the design is
  wrong.
- Never read `performance.now()` for a car's place.
- Never put Coldwater's lanes in `traffic.js`. Lanes are content; the file is engine.
- Never let `downed` outlive its pass, or a restart leaves a hole in the sky (losing it on restart is
  fine: the car simply reappears).

## As built (phase 1)

- `client/shared/sky-traffic.js`: `skySlot(lane, slot, now, hour)` is one car, `skyTrafficNear(lanes, x, y, range, now, hour, cap)` the cars in view, nearest first. The density curve, the cruise speeds and the bands are tables at its top.
- `content/sky_lanes/`: six lanes (Marrow run, Solenne commute, Threshold shuttle, Basin crossing, the through route and the north-south commute). The Solenne commute goes to Regional, not the Stacked Deck: the two pads are two tiles apart, shorter than a climb.
- `client/game/js/panels/sky-feed.js`: `withSkyTraffic(list, x, y, hour)` adds the cars to a view's contacts in the shape a contact track's `frame()` gives. The free camera, the truck cab and the boats call it. world-feed.js stays import-free.
- **Only hover cars and hover bikes fly the lanes** (2026-12-09): the Merlin, Wraith, Wolverine, Hornet and the Brakk Hedgehog. No aircraft. The bake refuses any other class and `pickClass` skips one.
- **Sound is the existing fly-by.** GLASS hands every contact to `seatAudioFrame`, which voices the nearest five with the class's own `flybyCue` at priority 1, positioned, so SIREN's panner bends the pitch as each one passes. The Hedgehog has its own: two small fans beating high over a pulsed motor snarl.
- **The text line** is `skyLine` in `server/engine/commands/describe.js`, beside the birds: a car within two tiles of an outdoor street tile, overhead or on its pad.
- **The gate** is `scripts/shapes/sky-traffic.mjs` (in the shapes group): the bake is fresh, rush hour averages 6 to 16 cars in view and 03:00 under 4 (doubled 2026-12-09, up to 16 drawn at once), a car is the same twice, never jumps, lands only at a pad, and a GLASS frame over Higher Purchase collects geometry for the cars.

Not yet: the cockpit (its contacts arrive in `flightSimContacts` and are read in several places), a nav-light-only tier for phones and far cars, and a check in the live game in the browser.

## Build order for phase 2

1. The cockpit's contacts.
2. Hits and shots on the server, with a plugin `regress.js` that downs a car and checks the crime and the wreck.
