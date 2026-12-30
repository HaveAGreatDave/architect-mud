# The hololock in ROOM

**Status: built.**

A locked door in a room is a door you can see, with a hologram beside it that offers Unlock and Hack. Before this, a building's doorway was always an open hole: you walked into a locked one, waited 1.8 s and read "The door won't let you through."

## What you see

- **The door.** A doorway whose door carries a lock gets two steel leaves that meet in the middle, with a strip of light down the meeting edge. A shut door is a wall: you stop at its face where the wall beside it would stop you, and slide along it if you walk at it off square (`fence` in `room-lock.js`, asked by the walker before each step). Walking into a door that lets you through opens it, and you go through once it's back; it shuts 1.6 s later. A bathroom's door (the en-suite's privacy bolt) never opens because you walked into it: you open it from its card or with `open door in`. The plain en-suite door, on a bathroom with no door row, shuts behind a resident and stays shut until they come out.
- **Every door between two rooms is this pair (2026-12-28).** Until then a hotel's rooms and most doors with no lock had a wooden or painted leaf on a hinge (`leaves: { kind: 'panel' }` on the room's decor or on the door row). They swung into the room you were walking into, so David had them all changed. Nothing reads that look any more, and check 12 fails a door that swings. The door to a building's stairs is the one leaf still on a hinge ([street-doors.md](../reference/street-doors.md)).
- **It's made of what the place is made of (2026-12-30).** Planks in the Reach, welded scrap in the Scarletwastes, a bulkhead that parts up and down at Terminus, a roller shutter in the slums: [street-doors.md](../reference/street-doors.md#styles-by-place-2026-12-30) has the table. They all slide, and the lock, the reader and the card are the same on every one.
- **A door with no lock.** Every doorway between two rooms has a door, locked or not. A plain one opens as you walk into it and shuts behind you. It's the same pair with a steel pull where the lock's light would be.
- **The reader.** A small housing on the wall beside the doorway, on whichever side has room.
- **The hologram.** A card hung 17 cm off the reader: the lock's name, whose unit it is, a padlock, one word for how it stands, and its buttons. It's red for a door shut to you and green otherwise. A locked door that knows you reads UNLOCKED in green, since to you it is. The card is read from the room's side only, so it never shows mirrored through the wall it hangs on, and only with no wall between you and its door (`roomSees`): a flat's front door is down a hall beside the en-suite, and its card used to show through the bathroom from anywhere in the room. A long word (UNLOCKED) is set smaller so it stays on one line.
- **The plaque.** A unit's brass plaque (`decor.plaques`) is on the wall over the reader, centred on it, so the name sits above the card.

With Settings, Cel Shading, Comic on, the card is drawn in the house's comic look: one ink, flat colour, halftone dots, a hard offset shadow, and a sound word stamped over it when something happens (`CLACK!`, `KA-CHUNK!`, `DENIED!`, `LOCKED!`). With it off the same card is drawn in light alone.

## What it does

The card's buttons are the verbs you'd type, sent as typed:

| Button | Verb | Shown when |
|---|---|---|
| Unlock | `unlock door <dir>` | the door is locked |
| Hack | `hack door <dir>` | it's locked, the lock can be hacked and it isn't yours |
| Lock | `lock door <dir>` | the door is unlocked |

Stand within 2.3 m and face the reader, and `F` takes the first button and `2` the second, the same keys the room's other cards use. The buttons can be clicked too. The server's answer comes up on the card, so "The hololock doesn't recognize your credentials." is read where you're looking. A press that changes nothing within a second stamps `DENIED!`.

Nothing here decides anything. The engine's `engine:door-lock` move gate still refuses the step, `checkLockAuth` still says who may work the lock, and the hack still needs a deck and still raises what it raised before. See [systems-world.md](../systems-world.md#locks).

## The bypass

`hack` answers with `hololock_game`, as it always has. When the door is one of the room's, the client plays it on a wider board hung in front of the door instead of opening the overlay. Space sets a pin and Escape pulls the deck. Walking 3 m away pulls it too.

It's the same lock. [hololock.js](../../client/game/js/panels/hololock.js) has a skin seam (`setHololockSkin`, `startHololockGame`), which the `textgames` rung already uses; [room-lock.js](../../client/game/js/panels/room-lock.js) installs a skin that draws the pins on the board. Pin count, sweep speed, window width, miss penalty and the result through `hackresolve` are hololock.js's own, so the odds can't differ. The `log` and `textgames` rungs get their own boards as before, since the server marks those with `render`.

## How it's built

**Server** ([plugins/roomstage/index.js](../../plugins/roomstage/index.js)). `locksOf` reads each doorway the room's plan cuts, finds its door (`doorOnLink`, or `frontDoorOf` for a street door) and, where the door has a lock tag, sends:

| Field | Meaning |
|---|---|
| `to`, `dir` | the room past the doorway and the way through it |
| `door` | the door's id, which `hololock_game` names |
| `locked` | the lock is engaged |
| `pass` | the move gate would let this player through now |
| `yours` | this player could work the lock |
| `hack` | the lock can be hacked |
| `owner` | whose unit the door is: the resident NPC, the tenant's handle or "Vacant". Absent on a door that's on no flat |

They ride on `room_view` as `locks`, and go again as `room_locks` when one changes. A lock worked by hand is sent at once, off `door.sfx` and `hololock.breached`. An NPC locking up, a shop's closing time and a lapsed rent write `lock_state` with no event, so a 5 s sweep compares a signature of each open room's doors and sends on a change. The sweep is RAM only; auth is async, so it runs only when something has changed.

`pass` comes from `lockedOnLink`, the move gate's drawn half, so a shop an NPC locked behind you still opens to let you out. A vacant flat's lock is vestigial and isn't sent. A closed shop's lock also carries `shop`, `hours` and `reopens`, and the card prints the hours under LOCKED. It offers Unlock and Hack like any other.

**Client.** [gl/room-lock.js](../../client/game/js/panels/gl/room-lock.js) builds the leaves and the reader apart from the room's mesh, so a lock giving costs no rebuild, and [gl/room-renderer.js](../../client/game/js/panels/gl/room-renderer.js) draws them on a layer of their own (`setLocks`). [room-lock.js](../../client/game/js/panels/room-lock.js) owns the rest: the doors' slide, the holograms, the card's verbs and the bypass.

**The hologram is drawn in the room (since 2026-12-16).** The card is still a page with real buttons, but you don't see the page. [room-holo.js](../../client/game/js/panels/room-holo.js) photographs it (an SVG `foreignObject` drawn to a canvas) and the room draws the photograph as a decal (`holo` on the decal, pass 4 in `gl/interiors.js`), tested against the room's depth. So a person, a plant or a wall in front of it hides exactly what it covers. The page stays over it at no opacity, bent to the same four corners, and takes the clicks. A button with a person or a piece in front of it is turned off.

A photograph can't show `:hover`, `:active` or `:focus-visible`, so those are the classes `rl-hot`, `rl-down` and `rl-focus`; with mouse look on, the button under the crosshair is the hot one. Each photograph is drawn again four times over the next five seconds, because a face inside the first image lands after the image says it's ready. The bypass board is the one hologram still shown as its page. The lift's panel ([room-lift.js](../../client/game/js/panels/room-lift.js)) is drawn the same way, and so is a flat's control panel ([room-envctl.js](../../client/game/js/panels/room-envctl.js)), whose door camera is a canvas laid over the photograph as each picture comes. With the mouse locked to the view, a click presses whatever is under the crosshair on any of them; the dimmer goes to the point you press.

**The rooms round yours.** `near_doors` on `room_view`, and `room_near` when one changes, say how the doors stand in every room up to two doors from yours, and a building's rooms sent to the street carry their own (`withDoors`). Each room near you keeps its own leaves and cards (`owLocks` in `freelook-view.js`), so a door doesn't go missing, or appear, as you step from one room to the next.

**Every room drawn whole has its doors (2026-12-27).** Only the ten nearest rooms had them, and the floors over and under you counted among the nearest, so from one end of Tunstall Buildings' halls the doors at the other were empty holes until you walked up. `pickDoorRooms` in [glass/interiors-near.js](../../client/game/js/panels/glass/interiors-near.js) now puts the rooms joined to yours first, then your own storey, then the nearest. The first ten get the moving leaves and the hologram (`DOOR_CARDS`), and every other room drawn whole gets its leaves standing as the server last said (`stillDoors`). A room waiting for its cards has the standing ones till then. On a slow frame the rooms joined to yours on your storey are never cut, since cutting one took its doors with it.

**In GLASS** (one-world, `freelook-view.js owLockTick`, and the environment panel's `owEnvctlTick`) the eye is the camera the frame was drawn with (`st.drawnCam`, read by `owCardEye`), not where you stand: with the V camera backed up behind you, a card on the far side of the wall it stood against was tested from your head and showed through. The room's people are passed as the bodies, so they hide a card as they did on the Stage, and nothing is drawn while you arrange from above or the Pack's camera is up. `draw` takes the wall test from the eye (`L.local(eye)`) before the `at` it was given, which on the Stage was the same spot. (2026-12-05)

**One door on one spot (2026-12-25).** A building's street door is drawn by the street view from both sides, whatever its kind, so its lock goes out with `glass` and the room behind it draws the reader and hologram and no leaves. Only the glass pairs were marked before, so Tunstall Buildings', Voltage's, the Cherry Pit's, Eastern Marina's and four hangars' doors had two sets of leaves in one doorway.

**A ticket doorway (2026-12-26).** A plugin can stand a price at a doorway that has no lock: `room.ticketDoor(zoneId, to)` answers `{ price, live, cmd }` and the doorway goes out as a lock with the id `ticket:<to>`. The card offers one button, Buy a ticket, which is the plugin's own typed verb, and the way is open once you hold the ticket. It never stops anybody on their way out. The Coliseum's Platinum Box is the first.

**At a street door** the same lines come up on the street: [street-doors.md](../reference/street-doors.md#locked-doors).

## Checks

- Check 12 in [scripts/shapes/room-stage.mjs](../../scripts/shapes/room-stage.mjs): a lock on every wall, the leaves filling the doorway shut and clear of it open, the card and board hung inside the room, a spot to stand at, and the verbs each state offers.
- [scripts/client/door-sight.mjs](../../scripts/client/door-sight.mjs) stands in every room of every building in `content/`, looks through its doorways, and fails on a door in sight that isn't drawn. It also fails on a doorway with no door. `node scripts/content/fit-room-doors.mjs --write` fits one in every doorway that lacks it; run it after building new rooms. A few never take a door row, listed in [scripts/content/doorways-lib.mjs](../../scripts/content/doorways-lib.mjs): an open wall, a room's own wing, a lift, a box that wants a ticket, and the intro's rooms in the void.
- The roomstage regress: a room's view carries its locks, a lock worked by hand is sent, the sweep catches one changed without an event and sends nothing otherwise.
- The Room Lab: `__labLock('<zone>')` locks the door to that room, `__labLock('<zone>', { locked: false })` gives it, and `__labHack('<zone>')` plays the bypass.

## Not built

- A room next door doesn't show this room's doors, so looking back through a doorway you came through, you see it open until you turn round.
- Bashing a door (`attack door`) has no button.
- The keycard, privacy bolt and Long Watch locks all show the same hologram. Each could have its own reader.
- A phone gets the card and its buttons, but nobody has tried the bypass on one.
