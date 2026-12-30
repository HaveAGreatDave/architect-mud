# dumbwaiter

**Status: built.**

A service lift between two rooms. Each end is a container (`object_type: "container"`, `flags.container` grams)
carrying `flags.hoist_to: "<the other end's furniture id>"`, and each names the other.

- `put <thing> in lift`, then `send lift`. What's in the two ends changes places, so whatever was
  waiting at the other end comes to you.
- Everybody in both rooms is told.
- Nothing is timed and nothing is kept: the car's contents are ordinary `player_inventory` rows, and a send is one
  `UPDATE` on them. `take` at the far end is the engine's own, with its own checks on whose things they are.
- `send` falls through when there's no lift in the room, so another plugin can use the word.
- A lift whose other end is missing, isn't a container or doesn't point back says it's stuck. So does one joined to a
  shop's stock (`vendor_stock`), which would carry unpaid goods past the till.

The first is the Echelon's, between the galley and the dining room (`scripts/content/echelon-dress.mjs`, whose
`--check` holds the two ends together).
