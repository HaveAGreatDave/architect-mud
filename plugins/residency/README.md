# residency

Residents-only rooms, as a one-gate law.

Put `flags.residents_only: "<building name>"` on any interior tile and it can only be
entered by a player who holds a unit in that building. Residency is resolved by the
engine's `isResidentOf()` (`server/engine/apartments.js`) over the in-memory
`world.apartments` cache and the same `getBuildingName()` every other caller uses — so
the check is synchronous and adds no DB round trip to a step.

## Flags

| Flag | Meaning |
|---|---|
| `residents_only` | Building name a player must hold a unit in to enter. |
| `residents_only_deny` | Optional refusal line, in the building's own voice. Defaults to a generic "Residents only." |

| `private_to` | A flat's zone id. Only whoever holds that flat (or a corp holding it, `playerControlsApt`) may enter; while it's unlet, anyone may, so it can be seen and rented. |
| `private_to_deny` | Optional refusal line for `private_to`. |

`admin`/`dev` roles walk through.

`private_to` is for a flat whose rooms are off a landing that's its own: the Solenne's whole-floor flats
(docs/proposals/solenne-plates.md), where the lift opens onto the flat's landing and the east room and the floors
up its stair are off it. The flat's own front door keeps its hololock; the landing and the other rooms carry the
flag instead of a lock of their own, since a lock is held by one zone only.

## Elevators

A floor selection is a teleport, not a step, so the **elevator** plugin runs the move-gate
chain itself before it seals the doors — a gated floor is refused at the panel. Nothing to
author: put the flag on the destination zone and both doors and lifts honour it.

## Shipped use

No room carries it today. It was made for the **Solenne Residences** sky pad, which became
part of one open roof deck on 2026-12-28 ([solenne-roof.md](../../docs/proposals/solenne-roof.md)).
The pad's services are still the residents': the field's own `airfields.residents_only`, which
the flight plugin reads in `fieldFor()`. The whole-floor flats use `private_to` instead.
