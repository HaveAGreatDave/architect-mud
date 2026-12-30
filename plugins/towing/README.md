# towing

**Purpose:** a vehicle left in the open goes to the city pound, and its owner pays to get it back.

## The rule
- Anything left on an open map tile for **an hour**, with its owner more than three tiles away or offline, is towed. The owner is told at 45 minutes if they're online. Going back to it starts the hour again, and so does anybody sitting in it.
- A tile that is a parking place for that kind of vehicle is never swept: an airfield or pad for an aircraft (hover cars and bikes are aircraft), a depot's yard or door for a truck, any shed's door for a racer. Hangars, garages and bays aren't open tiles, so nothing in one is on the list.
- It applies on the whole map, not only in Coldwater. The void highway isn't on the map, so a truck left there keeps its own recovery.
- **Boats aren't towed.** One at anchor is meant to stay there, and `tow` already fetches one in. Rental stock and charters aren't either; a truck or racer on hire is.

## Commands
- `impound`: what the pound has of yours and what it wants, from anywhere. The hatch at the pound sends it too.
- `impound collect [which]`: at the pound or its gate. A truck or racer stays in the rows for you to drive out; an aircraft is put on the street outside. One that needs a runway can't be collected.
- `impound ship <which> [where]`: from anywhere. With no place it lists them all with prices.
  - An aircraft goes to a public car park or your own building's garage (if it fits the lift and there's a slot), a hangar you rent, or an open field it can fly from.
  - A truck goes to any depot. A racer goes to any shed.

## The money
- `towFee(price, tiles)`: 150₵ and half a credit a tile, more for a dearer machine, and never over a tenth of its price new.
- `shipFee(tiles)`: 50₵ and a quarter of a credit a tile, on top of the tow.
- You pay first. If it can't be moved, the money goes back.

## How it works
- The clock is `since` on each entry of the parked index ([vehicle-access.js](../../server/engine/vehicle-access.js)). It's RAM, so a restart starts every hour again.
- Each vehicle plugin registers how its rows are moved with `registerVehicleTow(kind, def)`: [flight/tow.js](../flight/tow.js), [podracer/tow.js](../podracer/tow.js) and the truck's in [trucking/index.js](../trucking/index.js). A new kind of vehicle adds one, or it's never towed.
- The bill is on the row: `trucks.impound_fee`, which the weighbridge also uses, so a rig seized there is on the list too; `custom_data.towed` (`{ fee, at, from }`) on an aircraft or a racer. Boarding, selling and the racer yard's flatbed all refuse a towed one.
- The pound is the room content flags `impound_pound` (the Coldwater Basin Impound Lot, 920,918). With none, nothing is towed.

## Events consumed
`player.login`: tells you what the pound has of yours.

## Tick usage
`1m`: the sweep. RAM only until something is due, then two or three queries for each vehicle, five a sweep at most.

## The building

The impound lot is `building_type: vehicle_pound`, a fenced yard round a vertical vehicle carousel: sixteen cradles on a
loop of chain that goes five storeys up a steel frame and 10 m down a pit. One of them is always stopped level with the
yard, in line with the gate, except while the loop is moving.

- `client/shared/pound-carousel.js` holds the loop's sizes, its clock and which vehicles hang in it. Change them there.
- The frame, fence, gate and hatch are the arm, `client/game/js/panels/glass/models/vehicle-pound.js`.
- The cradles, vehicles, wheels and the pit are drawn apart from the building's mesh and its Lite bake, by
  `client/game/js/panels/glass/car-carousel.js`. The pit is a hole in the ground (`poundHoles`), open within 3 tiles;
  further off a dark lid lies in it. Where the loop has got to comes from the wall clock, so everybody sees the same
  position and nothing is sent.
- **A run.** `impound collect` for a hover car or a bike sends `pound_run` to everybody online: the loop brings it up from
  the bottom of the pit in its own paint, it stops level, and it drives out of the gate to where the street has it parked.
  That takes 24.4 s. A second one waits for the loop to finish with the first. Its row is on the street as soon as it's
  paid for, so a restart loses nothing; the street's index gets it when the ride is over. Anything too big for a cradle is
  walked out as before, and nothing comes up while a truck is standing in the lane.
- The other vehicles in it are scenery. Every fourth cradle is empty, so a run always has one to use that's out of sight.
- You walk into the yard on foot. Its room draws nothing of its own (`flags.room.yard`): you're standing in the building's
  model, so inside and outside can't differ. `yard.solids` is what you can't walk through, and has to match the arm.
- `node scripts/shapes/pound-carousel.mjs` fails if two cradles touch, one never reaches the yard, or a run jumps.
