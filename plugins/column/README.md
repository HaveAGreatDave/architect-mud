# column

The Wildblood column: nine vehicles that leave the Scarletwastes, drive every void highway there is and
come home again, about an hour a tour. It stops people on the road for a toll, chases the ones who won't
pay, unloads their trailers and locks the losers up in the Cages. It can be fought and wrecked a vehicle at a
time. The design is [docs/proposals/scarletwastes-rebuild.md](../../docs/proposals/scarletwastes-rebuild.md).

## What it does

- **The tour** (`tour.js`) is built from the week's real corridor routes: the Deadleg yard, the Slake for
  water, out along the roads through every region, home in the middle for repairs and the North Gate, then
  the rest. All six roads are on it. It stops outside each city, never in one.
- **The clock** (`convoy.js`). A restart puts the column where the wall clock says it should be. After that
  a `1s` tick rolls it, because it slows for people it's stopped, loses vehicles and runs home. The state is
  RAM only.
- **Seats see and hear it** through `vehicle.contacts`, class `column`. Beyond a seat's usual range the Howl
  alone is sent, marked `far`, so its smoke shows from 70 tiles. The Howl's contact carries `way`, the
  stretch of road round it, and the renderer runs the hounds along that (`houndsAt`).
- **Meeting it** (`meet.js`). It only bothers people out on the void highway, in a truck, in a racer or on
  foot. Every region's own ground is safe, the Scarletwastes included.
  - A friend (Wildblood standing of 200 or more, or somebody who has taken their oath) is waved through.
  - An enemy (standing under −200, or sworn to or well thought of by the Ascendants or the Long Watch) is chased on sight.
  - Anybody else is hailed. The column rolls on until the Howl is beside them, and they have 25 seconds to
    answer, and never less than 15 from when it stops.
- **Getting past it.** The line drives round a rig standing in the road (`C.round`). A ram is the player's own
  speed taking them into one, judged on both vehicles' real sizes (`touched`), so passing it in the other lane
  or being passed never starts a fight.
- **The toll** goes by the load: 12% of what it's worth, 60₵ to 900₵ in a truck, or a share of the cargo.
  Paid up, you're left alone until the column is next home.
- **The chase.** Two hunters and the bike ram, and two pole trucks board anybody who stops. Ramming can take
  half a truck at most. The Ostrek Courier can outrun the hunters; the bigger trucks can't, and have to hold
  on for two minutes, pay half as much again, or fight.
- **Boarding.** Raiders pull the driver out and have 25 seconds to empty the trailer. Beat them first and the
  load is still yours. One of them is set on the driver at once and the rest join in if any is hurt. The truck
  is left on the road, parked, in the room it stopped in.
- **Losing to them** wakes you in the Cages (`cages.js`) with everything you were carrying. Plead, pay a
  ransom, work the pin loose, or wait six minutes. Every way out puts you on the road outside the North Gate,
  because the gate itself only opens to people the town has let in. Being let go comes with a free ride.
- **Damage** (`hurt.js`). Every vehicle has its own health. Guns, bombs and swarm missiles from an aircraft hit
  them, so does your own bumper, and so does a gun in your hand (`shoot`). A wreck stays where it stopped until
  the column is next home, and anybody who hurt it can strip it once. Lose the Howl and the rest run for the
  yard, where they stay an extra ten minutes rebuilding it.
- **A held road** makes what comes along it dear at both ends, by a quarter, and the freight that goes down it
  pays a quarter more. The depot board says why.
- **Warnings.** The CB calls the road when it moves onto one, and a driver 14 to 45 tiles off gets a line.
- **Riding along** (`ride.js`). A friend can climb on where it stops and get off at any later stop. Getting
  off, or being let out of the Cages, stands you in the 3-D street as getting out of any other vehicle does.

## Commands

| Verb | What it does |
|---|---|
| `column` | where it is, and where it stops next |
| `column ride`, `column off` | get on at a stop, get off at one |
| `column strip` | take what's worth having off a wreck you helped make |
| `toll pay`, `toll cargo`, `toll refuse` | answer them |
| `shoot <vehicle>` | fire at the column with what's in your hand; falls through with nothing to shoot at |
| `plead`, `ransom`, `pry` | in the Cages only; they fall through everywhere else |

## Hooks

| Hook | What it answers |
|---|---|
| `vehicle.contacts` | the vehicles near a point, from RAM |
| `vehicle.struck` | what a shot, a missile or a bomb from a vehicle hit |
| `player.respawnZone` | the Cages, when the killer is the column's crew (`flags.column_crew`) |
| `market.pressure` | how dear a good is in a region at the end of the road the column holds |
| `freight.hazard`, `freight.note` | the danger money on a run down that road, and the line on the board |

## Rules

- Nothing here queries on the tick. Money, cargo and loot are written when they change hands.
- The market hooks answer only once the tick has run, so a harness with no tick sees plain prices.
- A price can rise by 1.26 at most in all (`PRESSURE_MAX` in `plugins/trucking/index.js`), or a good could be
  bought and sold back in the same town for a profit.
- Both lines of the column are on the right of the road. It turns round outside each gate and passes its own
  tail, so a vehicle on the left would drive through the Howl.
- The column never leaves the void highway to chase anybody into a region, unless they hurt it first.
- An animal isn't a vehicle, so the hounds never go into `vehicle.contacts`.
- The people in it are the town's. They're polite, and nobody in it explains the act.

## Files

- `client/shared/column-route.js`: the table of nine, the arithmetic of a point on a road, and the hounds.
- `tour.js`, `convoy.js`: the road, and what each vehicle is doing on it this second.
- `where.js`: where a player is, as the column sees them.
- `meet.js`, `cages.js`, `hurt.js`, `ride.js`: the encounter, the prison, the damage, the lift.
- `lines.js`: every line of prose.
- `client/game/js/panels/column-card.js`: the card with the buttons. It sends the verbs above and decides nothing.
- `regress.js`: drives a whole tour and every way an encounter ends.
- The meshes are written by `scripts/shapes/concepts/wildblood-column.mjs`.
