# freelook

**Status — BUILT.**

**Purpose** — the detached camera, with nothing under it, and the fixed vantages that stand on it.

GLASS's free camera (`client/game/js/panels/freecam.js`) has always had one precondition nobody
argued for: you had to be in a **seat**. There are three mounts — a cab, a cockpit, a wheelhouse —
so looking at a corner of Coldwater meant buying a truck, driving it there, and pressing <kbd>O</kbd>.
For the person the camera was built for, that is the whole job with a vehicle bolted to the front.

`freelook` is the same camera with the vehicle removed: the server hands the client a world window
and a sky, the client opens the ordinary windshield with `hideOwnShip`, and the ordinary free camera
is bound to it.

## Commands

- `freelook` — open the camera over the tile you are standing on.
- `freelook <x> <y>` — open it, or re-centre an open one, over any `map_world` tile.
- `freelook close` — put it away. (The view's own <kbd>O</kbd> and ✕ fire this.)
- `telescope` — put your eye to the vantage in this room. Not staff-gated; see below.
- `telescope close` — step back. (Also fired by the view's <kbd>O</kbd> and ✕.)
- `telescope release`: the client's own: it took the telescope inside the room you're walking in GLASS, so the viewer row goes and nothing is sent.

Staff only: `admin`, `dev`, `builder`, `designer` — the same roster `fireworks` takes, and
deliberately wider than the helm console's `admin`, because the helm steers a boat and this looks at
a wall. `close` is handled **ahead of** the clearance gate, or a role change underneath an open view
would leave a pane nobody can shut.

## Rules worth knowing

**Other walkers see you jump.** `server/index.js` emits `foot.jump` when a walker lands. This plugin sends it
straight on as `foot_jump`, by street token, to everybody with the view open within 10 tiles, and their view
plays it on that figure (`client/game/js/panels/jump-seen.js`). It can't wait for the walkers' push, which is
once a second. A jump in a room is `plugins/roomstage`'s.

**It is a camera and nothing else.** `current_zone` is never written, the body never moves, and the
view grants no reach. Closing hands the pane back with a `look`.

**The loaded window is the edge of the world** — one 73×73 window (`FLIGHT_RADIUS`, ≥ the renderer's
`VISIBLE_FAR_F`, so the whole drawable skyline is present from the first frame). Flying past its rim
runs out of city rather than crashing. Following the camera with fresh ground is the client asking
the server for a window somewhere else mid-flight, which is a much larger job than a camera —
`freelook <x> <y>` is the same affordance for a tenth of the machinery.

**Indoors resolves to the building's own tile**, by following `world_exit_zone` and stopping at the
first placed zone. ⚠ On an interior room that field is the **facade** and on the facade it is the
**street** — two meanings on one field name — so one hop from inside a shop is already placed and it
stops there. ⚠ And **0,0 is not a tile**: an interior zone carries grid 0,0 to mean *unset*, so a
placed test that only checks `grid_x != null` opens the camera over empty grass in the map's corner.

**This view opens with no user gesture, and a pointer lock needs one.** The cab and the cockpit
come off their mount on the <kbd>O</kbd> keypress, which carries its own activation; this one is
built because a `freelook_open` arrived over the socket, so the lock the camera asks for as it opens
can be refused by a browser that would grant the very same request off the next click. That refusal
is deliberately **not** taken as "this document cannot lock the pointer" — only a refusal of a
*click's* own request is (`lockError` in [freecam.js](../../client/game/js/panels/freecam.js)).
Taking it the other way left this view, and only this view, on the unlocked drag branch for the
whole session, where the reachable turn is one screen width — about **180°** on an ordinary pane,
because the deltas telescope and bringing the cursor back un-turns what it turned. The rim of the
glass now carries the turn on past that either way, so the fallback is usable rather than merely
present.

**No air traffic, deliberately.** The helm streams contacts to its chase view every 2s because it is
a seat somebody is using. A dev camera cannot justify that, and at any cadence it *can* justify an
aeroplane would jump rather than fly — worse than an empty sky, because a camera you are composing a
shot through is exactly where a stuttering object shows. The sky drifts slowly enough for the 15s
tick.

**The window is never re-sent by the tick.** Only the sky is. A 73×73 grid of derived cells every
fifteen seconds would be the largest recurring payload in the game for no observable difference.

## On foot out of a building

Walking out through the street door of a building with ROOM rooms (plugins/roomstage emits
`roomstage.street`) opens this camera on its feet on the doorstep, facing away from the door
([docs/proposals/building-stage.md](../../docs/proposals/building-stage.md) step 5). A room below the street has no doorstep: going from a room into the sewers shuts
this view (`freelook_close`), or you'd be left looking at the street overhead. It comes back by itself when
you're next on a street or in a room, up a ladder or in cuffs. A room of a building with no 3-D of its own (a cellar, a
roof) shuts it the same way, on `roomstage.textroom`, and the way back opens it at the stairs door you left by.

**On foot the 3-D view is the authority.** Each tile the eye walks into is reported with `footstep <gx> <gy>`
(sent silently, never typed), and the view walks on without waiting. The server follows through `cmdMove` with
`footTo`: a neighbouring tile is a step even with no authored exit between the two, and pacing doesn't queue it,
since the camera's own speed is the pace. The move gates still run, and a refused step answers `freelook_step` with
`refused`, which puts the view back. It used to be an ordinary `move <dir>` with a 1.8 s wait, and the pacing queue
held quick steps silently for longer than that, so the view said "You can't go that way", pulled you back, and the
queued step landed anyway. Every footstep is answered, and the view sends its tile again until the answer is the
tile it's on, so a step the rate limit dropped can't leave the text map on one tile and the eye on another. A move the
view didn't make (a typed `north`, the minimap, a GPS walk) is answered `moved`, and the view follows it. After a reconnect the view sends the tile
it's on (`freelookRejoin`), because a restarted server has forgotten it and would send no more traffic, people or
parked cars.

An alley is the margin a building's model leaves in its own tile, so the view doesn't report a step onto a building's
tile except at its front, through the middle: you'd be walked in through the wall, or refused at a shut shop and pulled
back. The server keeps you on the open tile nearest the eye instead, and the step out the far side may be up to
`FOOT_REACH` (3) tiles off, onto open ground only. A step through a building's door goes from 0.11 of a tile short of the glass, behind a
cover, because nearer than that the camera's near plane cuts the doorway away and shows the inside of the model. While somebody stands in the building's entry room, `roomstage.streetwarm` sends them that same view
early, marked `prewarm`: the client builds it hidden, so its shaders and its city are ready, and walking out
wakes it instead of opening a new one behind a loading screen. A warm view registers no viewer and puts nobody
on foot.

On foot the view has the room dock (client `panels/foot-dock.js`): Pack and the tablet in the bottom right,
on I, P and T, the same buttons and keys as in a room. The Pack is the room's own panel (`room-pack.js`) on the
same `roompack` verb. While it's open the camera stands back round you and GLASS draws your own body where you
stood (`v.self`, windshield.js `drawSelfFigure`), dressed from the Pack's rows as the Room Stage dressed you until 2026-12-08, so the
street's close-up level draws the same figure the room does. While the tablet or the Pack is up, presses are theirs
and nobody walks.

## The nav marks

The renderer's screen-pinned navigation marks — the red chevrons that point at traffic out of shot,
and the waypoint ring / Home marker — are **off for the whole of this view**, and for a detached
camera in a seat too. They are built around the seat (pinned on a ring at `(W/2, 0.46H)`, answering
*which way do I turn*) and a detached camera is not in the seat. The switch is `navMarks()` in
`windshield.js`; <kbd>N</kbd> throws it by hand from a cab, a cockpit or a wheelhouse.

## Following a raptor

<kbd>H</kbd> flies the camera in on the nearest hawk or peregrine the renderer has in its flock window
and stays with it. While following:

| Key | Does |
|---|---|
| <kbd>→</kbd> or <kbd>H</kbd> | the next raptor |
| <kbd>←</kbd> or <kbd>Shift</kbd>+<kbd>H</kbd> | the previous one |
| <kbd>↑</kbd> <kbd>↓</kbd>, <kbd>Shift</kbd>+wheel | nearer, further |
| mouse, middle drag, <kbd>Q</kbd> <kbd>E</kbd> | swing round the bird |
| wheel | the lens |
| <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> <kbd>R</kbd> <kbd>F</kbd> | let go, leaving the camera where it is |

It is freecam's `track`: freelook hands it the bird's position every frame and the eye sits a set
distance back along the aim, so anything that aims the camera orbits it round the bird. It closes to
about 2.7 m (0.15 tiles) with the lens eased to its longest stop, 3.2×, because birds are drawn at true
size: a hawk's wingspan is about 0.07 tiles and a perched falcon is about 0.02 tall. At 6 m and 2× a
perched peregrine was a speck. A swing to the next bird eases across rather than cutting.

**The eye stays out of the buildings.** freelook gives the camera a `reach` (`setTrackReach`): how far
the eye can back off the bird along a line before it's inside a building's mass, the Curtain or the
ground. The fly-in swings round to the first bearing that's clear at the follow distance (30° steps
from the approach it's on, then from above, then from a little below). While following, something
between the eye and the bird pulls the eye in at once and it eases back out when the way clears. A line
blocked well short of the distance (a bird landing on a roof, say) swings the camera to a clear bearing
by itself, unless you've turned it by hand in the last 1.5 s. Without this, the line in from wherever
the camera opened put the eye inside the tower the bird was sitting on.

The order <kbd>←</kbd> <kbd>→</kbd> walk is fixed when the follow starts. Re-sorted by distance on
every press, the nearest bird to the one you're on is usually the one you just left, and the
arrows ping-ponged between two.

The bird's position comes from `raptorsNow` in `windshield.js`, which has to report where the bird
is **drawn**: the circuit with its clearance, the ledge, and the stoop. The cull's `hunterSpot` has
none of the stoop, and mid-dive it's off by tiles. `scripts/shapes/perch.mjs` paints a peregrine half
way down a stoop and checks the two agree.

Standing (a vantage, or FPS), <kbd>H</kbd> only turns the lens onto the bird, because a camera on its
feet can't fly to one. A bird gone for two seconds (out of the window, or dusk) ends the follow.

## Vantages — the same camera, bolted down

Furniture carrying `flags.telescope` is a **place you can stand and look from**. `telescope` opens
the identical view the staff camera opens — same window, same sky, same way out — with the camera on
its feet instead of flying: mouse-look and WASD inside a leash, no up-down, no orbit, no roll, and
an eye height that is not the camera's to set.

```jsonc
"telescope": {
  "mount": "yacht_scope",   // a fixture the RENDERER knows how to find
  "leash": 0.09,            // tiles you may step, from where you were put down
  "label": "TELESCOPE",     // the corner of the view
  "yaw": 200                // opening bearing — only for a vantage with no mount
}
```

**It lives in this plugin because there is one camera-over-a-tile on the wire.** One viewer set, one
15s sky push, one `freelook close`. A second plugin sending `freelook_open` would be a second owner
of a pane whose close reached only one of them.

**It is deliberately not behind the staff gate.** `freelook` is staff-only because it is a way to
look at ground you have not walked to; a telescope is a fitting in a room you already got into,
pointed at ground you can already see from it. The gate on a vantage is the door you came through.

⚠ **A vantage names a MOUNT rather than an eye height** whenever it stands on something whose shape
the server does not know. The Echelon's sun deck is a height that is a property of her **model** and
a position that is a function of the **swell**, so `mount: 'yacht_scope'` is answered by
`yachtScopeMount()` in `windshield.js` — the same function that decides where the instrument is
drawn, so what you look through and where you look from cannot drift apart. It is asked **every
frame**, which is what carries the shot up and down with her. Anything standing on ground that does
not move authors a plain `eye` instead, in world tiles.

⚠ **`self` is cleared on the centre cell.** `mapWindow` stamps it, which is what stops a cab being
drawn inside its own building — right for a camera in a vehicle and exactly wrong for a camera
standing **on** something, because the thing under your feet is then the one thing in the window
that is not drawn. This is `yachtHelmWindow`'s own line, for the same reason.

⚠ **The refusal names nothing.** `telescope` in a room with no vantage in it says only that there is
nothing here to look through — naming the flag, the fitting or the room would turn a verb anybody
may type into a detector for vantages they have not found.

⚠ **A vantage is not a re-centre.** The two arrive down the same wire, and `freelook <x> <y>` keeps
the shot while sliding the world under it — exactly wrong for somebody who has walked up to a
different telescope. The view tells them apart on the mount.

**A telescope that knows the sky** says `stars: true` in its flag (the Solenne sky deck's observatory
telescope). Holding C there lays a star chart over the view (`client/game/js/panels/star-chart.js`):
the bright stars of fourteen real constellations, turned to the sky over the Basin for the game's hour
and the day of the year, their lines and their names. GLASS's own stars are a procedural field, so the
chart brings its own catalogue and places it through the last frame's sky camera
(`skyProjectNow` in windshield.js). A constellation shows only when two-thirds of its stars are 3° or
more over the horizon, and in front of you; by day the chart says to come back after dark.
The chart isn't the telescope's alone: C held in the free camera, or K on foot (where C crouches), lays
it over any outdoor view. Indoors it stays off (the server's indoor/outdoor reckoning, so the sky deck is out).

**In a room you're walking in GLASS** the telescope is taken in that view (`owScope` in freelook-view.js), not a
second view over the tile: the server sends the fitting's id (`fid`), your eye goes to its eyepiece, WASD does nothing,
there's no orbit, and O or ✕ steps back into the room. Where you look is where the tube points (the piece's `aim`, drawn
by the `telescope` form in gl/room-decor.js), so V's view from behind shows you at it, pointing it. The aim is the
client's own and isn't sent to anybody else. Anywhere else, a vantage with no mount and no `eye` is stood on its floor
(`storey`, reckoned as roomstage's `storeyOf`) with a leash it can't step off; it never falls back to the flying camera.

**A telescope proper** (`scope` on the wire: `stars`, `scope: true` in the flag, or "telescope"/"refractor"
in its label or name) is an eyepiece in the view. What's in it is the live city from where the telescope stands, drawn
through a longer lens; nothing in it is a picture or a painted backdrop. Binoculars and balconies stay the plain camera.

- **Zoom** runs from 4x to about 43x and opens at 6x, on the wheel, W and S, or a pinch. It eases to where you sent it and
  goes soft while it moves, and the look slows with it (`TUBE_STEP`, `TUBE_EASE` and `TUBE_TURN` in freecam.js). The number
  in the corner is the lens times what the glass itself adds in the middle (`LENS_MID`).
- **The glass** is `gl/scope-lens.js`, the last thing done to the finished frame: a round field with barrel distortion,
  colour fringes and softness toward the rim, and a dark edge. It's `v.scopeLens`, plain data, so the street worker paints
  through it too. With no WebGL2 to spare it's a plain round field.
- **You don't see the telescope you're looking through.** Your eye is inside it, so the frame's near plane is moved out past
  the tube, the tripod and your own body (`scopeNear`, `v.nearMin`). On an open deck it goes to the deck's edge the way you
  look, so the rail is gone too; pointed down at the deck it comes back in. In a roofed room only the first 1.2 m goes, so a
  wall is never seen through. V's view from behind still shows you at the telescope, on an ordinary lens.
- **One nobody has touched** opens level, at the most skyline (`scopeFirstLook`).
- **The moon** close up is lit from a 2048 px face with its relief (`moon-detail.js`) and drawn by the sky as its disc, so a
  roof or a cloud covers it.

## The Under (`freelook under`)

GLASS draws nothing below the street, so the Under gets its own small WebGL2 renderer. `freelook under` (or a bare `freelook` typed from a z -1 tile) sends every sewer tile on map_world's z -1 layer as `{ x, y, n: name, e: 'NSEWU' }`, and [under-scene.js](../../client/game/js/panels/under-scene.js) builds the scene from that graph: an arched brick tunnel with ledges and a water channel along each connection, a chamber or manhole hub on each tile, and ladder shafts up to a grate where a tile has an `up` exit. Name words pick the dressing (pumps, a sluice gate, rubble, flooding, Wildblood shrines and handprints). [under-view.js](../../client/game/js/panels/under-view.js) draws it and flies it with the ordinary free camera, kept inside the tunnels. L toggles the headlamp, G flies through the walls, O or ✕ closes. The Basin floor shares the layer but is the submersible's, so it's left out.

An interior map entered sideways from a sewer tile comes too (`underAnnexes`): it's placed so the room the exit leads to sits past that exit, and the rest follows its own grid. The one there is now is the Long Watch's base off the Watch Threshold (926,913). It's drawn one level up, reached by a stair, as board-formed concrete rooms with steel beams and blast-doored corridors, furnished from words in each room's name. A tile's exit letters count only where the exit leads to the neighbouring sewer tile, so the base's door isn't drawn as a tunnel.
