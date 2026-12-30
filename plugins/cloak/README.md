# cloak

**Status:** built: hiding the camp, the tear, the lines in text, and being switched off ([blackdamp.md](../../docs/proposals/blackdamp.md)).

Hides Blackdamp, the Null's camp at the foot of Mount Cinder, from anybody outside its ring of seven posts. RAM only: no table, no query, no message of its own to keep the page in step.

## Where a cloak is stated

A cloak is `landforms[].camp` in `content/map/wildlands.json`: `id`, `region`, `x`, `y`, `r` (tiles), `pylons` and `turn` (degrees). `npm run wildlands:bake` puts it in the field with the buildings that stand in it. A second camp is a second row, with no code.

`client/shared/cloak.js` has the sums, and the server and the page both use them:

| Call | Answer |
|---|---|
| `inRing(c, x, y)` | Whether a point is inside the posts. |
| `cloakHides(c, x, y, vx, vy, ms)` | Whether what stands at a point is hidden from an eye at another. |
| `tearAt(c, ms)` | How far it's torn, 0 to 1, and the seconds since the burst. |

## What it hides

The plugin registers two answers with the engine's veil (`server/engine/veil.js`), and every reader that lists places or sends a view asks it.

- **Off the charts, whether the cloak is up or not:** the region and its pad are in no World Map, minimap, `gps`, airfield list, charter desk or NAV directory. Somebody standing in the region gets its tiles on their own minimap.
- **Out of sight, while the cloak is up and you're outside:** buildings, parked craft, low contacts, people in the street, the pad's tape and the pad's lift. The server leaves them out of what it sends. An aircraft more than 140 ft up is over the top of the shell, so it shows.

Somebody on foot outside gets bare ash where the camp is, so they can walk into it.

## The tear

An eruption of the mountain shakes the cloak down for about eight seconds (`TEAR`), and everybody can see in. It's worked out from the mountain's own clock (`client/shared/eruption.js`), so nobody is told. The tick only notices that one has begun or ended, and gives a line to anybody within 14 tiles.

## Switched off

`dropCloak(id, down)` takes a cloak down and puts it back up, for whatever runs it. Blackdamp's plugin calls it when the steam plant stops ([plugins/blackdamp](../blackdamp/README.md)). It's the same as a tear that lasts: `tearAt` answers with whichever is wider, so every reader above gets it for nothing. Every page is told with `cloak_state` (how long ago, and which way), and so is anybody who signs in while it's down.

## In text

`zone.describeRoom` adds one line on the tiles by the ring and inside it, and a different one during a tear. A player on the text rung learns the same things as one looking at the view.

## The pad

`flags.covert` on an airfield tile makes it ordinary ground to every view (`cv` on the map cell). Its switch box is an ordinary `garage` terminal with `flags.needs` and its own words in `flags.garage_say`, both read by the flight plugin.
