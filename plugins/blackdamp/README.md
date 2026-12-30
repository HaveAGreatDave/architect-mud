# blackdamp

**Status:** built: the way down, the red lever, the pens and the copper room ([blackdamp.md](../../docs/proposals/blackdamp.md), phase 3). Breaking in, the people, the shop and the practice bench are phase 4.

What works in Blackdamp, the Null's hideout under Mount Cinder. The rooms are content, written by `scripts/content/blackdamp-rooms.mjs`, and the cloak over them is [plugins/cloak](../cloak/README.md). Everything here is found by a flag on the content, so no file names a room. RAM only: no table, and no query on a tick.

## The way down

`flags.way_in` on a room: `{ dir, needs: { org, min, flag }, say }`. A move gate lets somebody through with standing `min` with `org`, or with `flag` set, or who's staff. Anybody else gets `say`. The room's doorway already reads "Bolted from below" to somebody it won't open for (the `room.barred` hook), so nobody has to walk into it to find out.

The Lookout and the Mast have one each.

## The lever

`pull` (`pull lever`) in a room with `flags.works: 'plant'`, on the piece carrying `flags.stop_lever: { gen, cloak }`. It falls through anywhere else, and for any other word.

| | |
|---|---|
| Pulled | The generator `gen` gets a `recover_after` six minutes off, as a storm or a pulse gives it. The lamps go out in every room, the pens and the reels stop, and the cloak `cloak` comes down. |
| Pulled again | It starts at once. |
| After that | There's a chain round it for twelve minutes. |

Whether the plant is running is the power grid's answer and nobody else's, so a storm that takes the generator out stops the engine and drops the cloak too. The `1s` tick notices, says one line to everybody in the place and sends the page `works_state`.

## The pens

`flags.pens` on a board in a room with `flags.works: 'pens'`: `[[label, kind, key], ...]`, forty of them. Each follows one thing the server already holds in memory ([pens.js](pens.js)).

| Kind | What it draws |
|---|---|
| `power` | the load on district `key`. With no power there it's a dead straight line down the left edge. Only its wired places count, and one with less than a twentieth of it wired (Deadband, the Under) has no grid, so its pen has never moved |
| `storm` | lightning in the city's `north`, `east`, `south` or `west`, a kick for each strike |
| `mountain` | the mountain's `lake`, its `flows`, or how it's shaking |
| `wind` | the wind at a grid square |
| `ash`, `heat`, `clock` | ash over the camp, the city's temperature, the minutes of the hour |
| `air` | how many broadcast channels are on |
| `room`, `own`, `cloak` | how many people are in the hall, the plant itself, the cloak |
| `none` | nothing. It's the spare, and it draws a line down its resting place |

A reading goes out every three seconds to people who can see the board (`works_pens`), and to nobody if nobody can. ⚠ None of them draws unrest, which players never get a readout of.

## The copper room

`flags.faraday` on a room. While every door on it is shut, nothing electrical in it works: chrome stops, as it does after an ion pulse, and the tablet won't open (`player.deadAir`). Both come back when a door opens or you leave. A pulse that hadn't worn off when you went in still hasn't when you come out.

## Smells and sounds

`flags.senses` on a room: `{ smell: [text, strength, engine], sound: [text, strength, engine] }`, what `smell` and `listen` answer with. With `engine` true it stops when the plant does. It's generic: any room can carry it.

## In text

Every state above has its line: the lever and the pens when you look at them, the dark when the plant's stopped and the shut copper room in the room's description, and one line to everybody when the plant stops or starts.
