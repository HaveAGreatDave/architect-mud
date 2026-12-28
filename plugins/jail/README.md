# jail

**Purpose** — what happens when you go down while wanted. You respawn in Precinct 9's cell block rather than at the clone facility, serve **one minute per star**, have your gear confiscated into an evidence locker, and get walked out by a guard at the end of it. The city's own people are locked up there too, and let out again ([lockup.js](lockup.js)).

## Commands
- `sentence` / `time` — how long you have left.
- `conceal` / `concealresolve` — hiding something before they search you.
- `scratch <words>`: a line in your cell's wall for whoever's in next (`scratches.js`). Staff: `scratch wipe <cell|all> [line]`.
- `unscrew [grate]`, `crawl`: the way out through the Wash Block's drain, and the way in (`grate.js`).

## Specialized actions
- `read` on anything tagged `charge_sheet`, `prison_roll` (the slate everybody inside is chalked up on) or `cell_wall`.

## Hooks
- `player.respawnZone` — **the seam that makes this work.** Jail does not intercept death; it answers the engine's question about where you come back.
- `room.npcStage`, `room.pieceState`, `zone.describeRoom`: where the people held are and what they're doing, which cell doors are standing back, and the line of room text that says who's in.
- `room.boards`, `furniture.describe`: the roll on the slate and what's scratched on the cell walls, drawn and as text.
- `zone.cleaned`: a mark cleaned off a cell block's floor takes a minute off, up to a third of the sentence.

## Actions
- **Consumes:** `WANTED_RAISE` (with `head_start` when it's out by the drain) · `WANTED_PEAK` · `WANTED_CHARGES` · `WANTED_CLEAR` · `TELEPORT` · `CHARGE_CRIME`
- **Provides:** `ARREST` · `LOCK_UP_NPC` `{ npcId, reason }`, which puts an NPC in a cell and answers `{ ok }` (the patrol plugin's haul-in uses it) · `BUY_ON_FINE` `{ item_id, price, full, out }`, for a prisoner with no cash
- **Condition shape:** `{ in_custody: true }`

## Events consumed
- `zone.entered`, `player.login`, `player.logout`, `player.wiped`
- `player.death`: when jail's own override won it, the arrival plays (`arrival.js`): the vat, the officer, the jumpsuit and the charge sheet.
- `police.tookAlive`: booked where they fell.

## Events emitted
- `vat.emerging`: the custodial vat's cycle, from its `tube` beat, with a `soak` and a `hold` for the officer to talk in.
- `inventory.changed`: when a booking or a release changes what somebody's carrying.

## Ticks
- **hourly** — evidence purge.
- **1m** — shift rotation and the wanted-decay HUD.
- **30s**: the lock-up. Who's due out, who's due in, what the ones inside are doing, the officer's round and the dirt on the floor. RAM only.

## Load order
`after: ["surveillance", "doors"]` — surveillance owns the stars, doors owns the hackable cell door.

## See also
[docs/systems-jail.md](../../docs/systems-jail.md)
