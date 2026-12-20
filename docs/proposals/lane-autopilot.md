# Lane autopilot: flying a hover car or bike on the sky lanes

**Status: design (2026-12-12). Nothing built.**

A player in a hover car or on a hover bike can fly into one of the city's sky lanes, lock on, and let
the lane fly them to where it goes. The lanes are shown on the windscreen as a string of gates. It's
optional: free flight is unchanged. Locked on, you can't hit the ambient traffic.

Decided with David on 2026-12-12:

- **The lanes are the ambient traffic's own lanes** (`content/sky_lanes/`, baked into
  `client/shared/sky-lanes.js`; see [ambient-traffic.md](ambient-traffic.md)). No second network.
  You merge into the traffic you can already see.
- **Locked on, the lane flies the craft**: heading, height and speed. You pick where to get off, and
  any real stick input breaks the lock.
- **Safe means no traffic collisions.** It doesn't change flight hazards, weather or police.
- **Every hover car and every hover bike** gets it (`isHoverCraft` in `client/shared/hover-bikes.js`),
  never a check for one class.
- **The windscreen shows gates**: rings to fly through, in the craft's HUD colour.

## The rule: a locked craft takes a slot

Ambient cars are arithmetic: `skySlot(lane, slot, now, hour)` says where slot `i` is from the clock,
with nothing stored. A lane has `slots` evenly spaced along its period, and at any moment many slots
aren't flying (the density roll in `skySlot` said no, or the car is out past a rim).

A locked player takes one of those empty slots. Once they hold it, their position is the slot's
position: the same function the traffic uses, so they're spaced off the cars ahead and behind by
construction, exactly as the cars are spaced off each other. That is the whole of the collision
guarantee, and it costs nothing per frame.

So `skySlot` gains one input: a set of **held slots**, `lane id → slot → holder`. A held slot draws
no ambient car (the player is the car), and it's flying regardless of the density roll.

- The holds live in server RAM (`plugins/flight`), like the flight state. They are not persisted: a
  disconnect or a restart drops the hold and the craft is back on free flight where it was.
- The server sends the hold set with the contacts it already sends; it's a few ids, and it changes
  only when someone joins or leaves a lane.
- Two players can't hold one slot. A lane with no free slot near you says so (`LANE: full, wait`).

## Joining

A lane is joined at a gate, not anywhere along it.

1. **Near a lane** (within about 3 tiles sideways and 500 ft up or down of its line), the windscreen
   draws the next few gates ahead along it, faint.
2. **LOCK** (the button the cars already have) with no pad under you and a lane near: the craft picks
   the nearest free slot that will reach the gate ahead of you within the next 20 s or so, and the
   gates brighten into a **merge run**: a short line of gates from where you are onto the lane, timed
   to put you into that slot's place as it passes. Over a pad, LOCK lands as it does now; the pad wins.
3. You fly the merge run yourself, through the gates. Close enough to the slot (inside a tolerance of
   position, height and speed, like the pad's `LOCK_R`/`LOCK_KT`), the lock takes: `LANE: locked,
   Marrow run`, and the autopilot has it.
4. Miss the merge (too far off, too slow, too late) and the slot is let go with a toast; press LOCK
   again for the next one.

Refused, with a toast that says why: on the road, already locked, the lane is full, too fast or too
far off to make any slot.

## Locked on

- The client flies the craft along its slot from `skySlot`, easing from the sim's own state, so the
  handover is smooth. The server reconcile already accepts a position that moves like a flight; the
  locked path is an ordinary flight path at the lane's band and speed (`SKY_SPEED` per class, so a
  bike goes a bike's speed: the slot's class is the holder's).
- The windscreen draws the gates along the lane ahead, bright, and the next exit.
- **Exits**: every pad end and every gate the player picks. A lane's line is its polyline points; each
  point is a possible exit. `,` and `.` (or the lane panel) step through the exits ahead; the chosen one
  is lit. At it, the lock lets go at the lane's height and speed, and you're flying again. At a pad end
  the lane already brings its cars down onto the pad, so staying on to the end lands you there.
- **Breaking off**: any stick or throttle input past a small dead zone, BOOST, or LOCK again. The
  craft keeps its speed and heading; it doesn't stop dead in the air.
- Past a rim run the lane leaves the region; staying on carries you off the rim onto the void corridor
  like any vehicle (never an invisible fence), and the lock lets go there.

## Safety, exactly

Locked on, you can't hit an ambient car, because you are one of the lane's slots. Not covered:

- Other players in free flight, buildings off the lane (lanes are authored clear of them, and that's
  the author's job), weather and the flight hazards in [systems-flight.md](../systems-flight.md).
- Free flight through a lane: you can still hit traffic there, once phase 2 of ambient traffic (hits)
  is built.

## The windscreen gates

- Drawn in GLASS as world-space rings, so they sit in the world and the HUD's projection doesn't have
  to fake depth. A ring is a few dozen line segments, cheap; at most 8 drawn.
- In the craft's HUD colour (each hover car has its own, [hover-cars.md](hover-cars.md)), faint when a
  lane is only near, bright on the merge run and when locked, a different shade for the chosen exit.
- A small readout under them: lane name, the slot's speed, the next exit and its distance.
- Text game: `You lock onto the Marrow run, heading for Coldwater Regional.` and a line at each exit.

## Build order

1. `skySlot` held slots, and `skyFreeSlots(lane, near, now, hour)` for the merge pick, both pure,
   in `sky-traffic.js`, with a check in the flight plugin's `regress.js` that a held slot draws no car.
2. The hold set in `plugins/flight` (join, leave, drop on disconnect), sent with contacts.
3. LOCK's lane branch in `merlin-modes.js`, the merge run, the locked path and break-off.
4. The gates in GLASS and the readout; the text lines.
5. Exits and the exit picker.

## Open

- Should a locked player be visible to other players as that slot's car (their own model and livery)?
  It should, and it falls out of the contacts already sent; worth checking it doesn't double-draw.
- Does the lane fly you through a storm, or drop you off it? Today the lanes ignore weather.
