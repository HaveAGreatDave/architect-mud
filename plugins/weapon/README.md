# weapon

**Purpose** — player-initiated combat. Marked `critical: true` in the manifest, and it is: this is the plugin that owns the swing.

- Attack **target resolution**.
- The **player swing**, including kill handling and corpse + loot creation.
- **Sleep-kills.**
- Combat **stances** (`fight`) and your turn's choice: `pow`, `dodge` and `brace` set what your next beat does ([fight-timeline.md](../../docs/proposals/fight-timeline.md)).
- The **contested-flee move gate**.

## Commands
- `fight` — set your stance.
- `pow` / `power` · `dodge` · `brace` — your next beat: a power swing (it repeats), a dodge, or a brace (the next blow does half).
- `flee` — contested; the move gate is here.
- `kamehameha` · `seppuku` — the joke ones, which are also real.

## Specialized actions
- `attack` · `kill` · `k`

## Registers
- the **ATTACK** Action.
- the **gameLoop auto-attack provider** — the seam that makes combat continue without a verb per swing.

## Events emitted
- `enemy.killed`, `enemy.attacked` — a great deal of the game hangs off these two (audio, quests, prologue, deaths, accolades).

## See also
[docs/combat.md](../../docs/combat.md) — to-hit, body parts, typed soak, cooldowns, enemy AI, loot.
