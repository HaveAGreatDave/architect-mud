# aerialmap

**Status:** built.

Live positions for the aerial minimap (Settings → Layout → Minimap → Aerial). It sends you and the
members of your party, to the metre, and nobody else. The map itself, the roofs and the drawing are
client-side; see [docs/systems-world.md](../../docs/systems-world.md#aerial-mode-as-built).

## What it does

- Takes `foot_pos` from a walker's GLASS view (once a second at most), checks it's within 4 tiles of
  their tile, and keeps it on the live player as `_footPos`. It comes every 3 s from somebody standing
  still, so they don't go stale. `z` is how far up they are on something they've jumped onto, in metres, 1.5
  at most.
- Keeps a set of clients whose minimap is the aerial one (`map_watch` on/off, cleared on logout).
- Once a second (only while someone is online) sends each of them `map_peers`: `[{ id, name, self, x, y, hdg, kind, map, gz }]`
  in absolute tiles. An unchanged list is sent again only every 5 s.

## Where a position comes from

1. `map.position` (sync gather): flight, trucking and powerboat answer for a player in their vehicle.
2. `_footPos`, if the player is on foot and it's under 5 s old.
3. The centre of the player's tile.

## Verbs

None. `foot_pos` and `map_watch` are WS message types routed in `server/index.js`, like `room_pos`.

## Hooks and events

- Gathers `map.position` (see the hook reference in [docs/server.md](../../docs/server.md)).
- Consumes `foot.pos`, `map.watch`, `player.logout`.
- Reads `getPartyView` from the party plugin through a lazy import, so it works (you alone) without it.

## State

RAM only: the watcher map and `player._footPos`. No table, no query.
