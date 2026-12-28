# Altered states: what a drug does to the 3D view, and the places dissociatives take you

**Status: Part A built (the shader over the whole view, and the furniture that changes). Part B, phases 1 and 2 built: the slump everybody sees, and ketamine's places. The other seven drugs' places are designed in full below and not built.**

Three things, in the order they were asked for:

1. A shader for every effect in the drug system, for when you're in the 3D view (Part A).
2. Furniture that turns into other things, with a lot of variety (Part A, "The furniture").
3. A plan for dissociatives that take you into a 3D space only you can see, while your body slumps where it was (Part B).

The rules for what a drug may look like are in [systems-survival.md](../systems-survival.md), and what a trip does on the server is in [systems-dreams.md](../systems-dreams.md). This doc is the 3D half.

## Part A: the shader (as built)

Before this, a drug in the 3D view was CSS laid over the canvas: a blur, a tint, a wobble of the whole element. It couldn't know how far away anything was, so a wall and the street behind it bent as one flat picture.

Now one full-screen pass runs after the scene and before the HUD's lettering. It has the depth of every pixel, so breathing walls breathe where they stand, fog gathers with distance, and patterns lie on surfaces.

| Piece | File |
|---|---|
| What the server last said you're on | `client/game/js/panels/drug-live.js` |
| That, turned into 34 eased numbers a frame | `client/game/js/panels/altered-state.js` |
| The pass that draws them | `client/game/js/panels/gl/altered.js` |
| The gate | `scripts/shapes/altered-smoke.mjs` |

It works on the street on foot, in every room walked in GLASS, and in every seat. A seat's cabin has no depth the pass can use, so there it bends as a flat sheet 8 m away. `RENDER_TUNE.glAltered` 0 turns it off.

### From a drug to a picture

Nothing about a drug changed. The vocabulary is still `client/shared/drug-fx.js`: a field, a list of screen symptoms, a window profile and a palette, resolved by family, with a drug free to say otherwise. `altered-state.js` has a row for every name in it (`FIELD_CH`, `SCREEN_CH`, `PROFILE_CH`), each asking for some of 34 channels:

- the head: sway, drift, jitter
- space: breathe, swim, melt, haze, far, focus, double, tunnel
- the eye: chroma, sharp, trails, smear, bloom, pulse, lids, grain
- colour: desat, oversat, contrast, dim, warm, cold, hue
- things that aren't there: lattice, fractal, murk, corner, spiders, veins, glitter, embers

Two drugs at once take the stronger of each channel, so a mixture is a mixture. A new name in the vocabulary needs a row here, or the gate fails.

The patterns are the ones people report: tunnels, spirals, lattices and cobwebs (Klüver's form constants), drawn the way Bressloff, Cowan and others derived them, as stripes and hexagons on the visual cortex mapped back to the eye.

### Rules it keeps

- **No strobe.** The beat and the head move on curves, and the beat stays under 1.2 a second. The gate checks it.
- **Reduced motion** stops the clock and everything that moves, and leaves colour, blur and light.
- **A phantom gives nothing away.** A deliriant whose hallucinations are meant to pass for real still resolves to nothing, here as in the CSS.
- **Sober costs nothing.** With nothing in your blood the state is null and the pass isn't run.
- **One picture, not two.** While the pass draws, the body carries `dfx-gl` and the CSS version stands down. If the pass ever throws, it turns itself off and the CSS comes back.

## The furniture (as built)

On something strong enough, up to four pieces in the room at a time turn into something else, hold it for a while and go back. It's yours alone: nothing is sent to the server, and nobody else sees it.

There are three kinds of change, and a turn can have more than one:

- **33 shapes.** It breathes, melts, twists, leans at you, shrinks from you, walks, stands on stilts, curls over, opens like a mouth, comes apart, hangs off the ceiling, turns to face you.
- **21 skins.** Fur, moss, flesh, mercury, a hole full of stars, scales, eyes, candy, circuitry, frost, ants, gold.
- **51 stand-ins.** The piece sinks into the floor and something else comes up: a mushroom ring, an eyeball, a cactus, a small city, an egg, a sheeted figure, a chessman. Or it becomes another piece from the same room.

Which ones you get depends on the drug. `MOODS` in `room-warp.js` has six lists:

| Mood | What it does |
|---|---|
| psychedelic | everything grows, breathes and changes skin, and the longest list of stand-ins |
| dissociative | things recede, shrink, float, flatten to a cutout or stand on the ceiling; often one piece becomes another |
| deliriant | things face you, walk and shrink back; ants, mould, sheeted figures. **Only ever while you aren't looking** |
| stimulant | trembling, thorns, spires, circuitry, and it comes and goes fast |
| drunk | leaning, drooping, wobbling; hardly ever a new skin |
| opiate | melting, swelling, going soft, slowly |

It leaves alone anything you or anybody else is on or against, anything built in, and whatever you're sat on. Reduced motion leaves out every shape that is itself a movement.

### How it works, and what not to break

| Piece | File |
|---|---|
| Which piece does what, and when | `client/game/js/panels/room-warp.js` |
| The shapes and skins | `client/game/js/panels/gl/warp-glsl.js` |
| The stand-ins | `client/game/js/panels/gl/room-oddments.js` |
| Whose each vertex is | `client/game/js/panels/gl/room-chunk.js` `pieceNo` |
| The gate | `scripts/shapes/warp-smoke.mjs` |

- **The room's mesh is never rebuilt.** Each vertex carries its piece's number, two bytes, and eight rows of numbers a frame say which piece to bend and how. The vertex shader does the rest. The first version bent whatever was inside the piece's box, and three pieces in four had a bit of wall, skirting or neighbour in there with them.
- **The room's shader comes in two versions.** The skins added about six seconds to a cold compile, so they're in a second program that's only asked for once there's something in your blood in a room. Until it's ready the furniture stays as it is.
- **Every pass that draws the room bends it alike:** the room, its ink, its depth and the prompt's outline.
- A piece's shading on the floor is baked, so a piece that floats or shrinks leaves its shadow behind.

`__warp({ shape, skin, odd, forms })` in the console holds a change, and `__warp(null)` lets it go. Measured on the Room Lab's lobby on the street's worker: 6.3 ms a frame sober, 8.2 with the full psychedelic state.

## Part B: somewhere else (phases 1 and 2 built: the slump, and ketamine)

### What there is now

Eight drugs are dissociative enough to take you out of the world (`mode: "dreamzone"`): ketamine (`khole`), DXM, dead air, DMT, salvia, ibogaine, nitrous and threshold. The server builds three or four private rooms from that drug's ten templates in `content/dream_templates/`, moves only your `current_zone`, and leaves your body in the real room.

- **All eight:** you see yourself go down, everybody else sees the body lying there, and what happens to it is real.
- **Ketamine:** ten 3D places, one for each of its templates.
- **The other seven:** your eyes are shut. The last thing you saw stays on the screen, dark and blurred, with the words and the ways out over it. They get their places in phases 3 to 9.

### David's answers (2026-12-26)

| Question | Answer |
|---|---|
| Can you leave early? | Always, at a cost. `wake`, or "Force yourself back", from any of the eight at any time. |
| Should a place be worth visiting? | No reward of any kind. The place is the reward. |
| What do you know about being robbed or hit? | Nothing until you're back. |
| What if you take one at the wheel? | You go under anyway, in the seat, and nobody's steering. |
| How long is ibogaine? (2026-12-27) | About 12 minutes, down from 30. |
| What does ibogaine know about you? (2026-12-27) | What's already kept: people met, deaths, your home, jobs finished. |
| What's on dead air's monitors? (2026-12-27) | The room you're in, live, without you. |
| Are your controls late on DXM? (2026-12-27) | No. You're slow, and there's a soft fuzz over everything. |

### The idea

Each drug's templates already obey one rule, and the writing is good. The 3D space is that rule made physical. A space isn't a room with strange furniture in it. It's a place where one thing about being in a place is wrong, and it's a different thing for each drug.

**Every trip starts from where you are.** You see yourself slump, and the last thing you saw is what slides away. It makes every trip different without any new content.

### The eight spaces

| Drug | Lasts | The rule | The space | What you do there |
|---|---|---|---|---|
| Ketamine | 200 s | You're at the wrong end of every distance | Your room, lit, at the far end of a long grey slope. You slide back from it, and it keeps its size in your eye while getting further off. Later, slow shapes the size of countries. | Walk towards it and it goes away; turn your back and it's nearer. Your parts are laid out on a shelf to look at. |
| DXM | 700 s | Everything arrives a step late | You're slow, and it's all a little soft. Institutional stairs and slab corridors. Slabs drop into place just ahead of your feet. A copy of you follows, doing what you did a second ago. | Climb. Stand still, and the copy catches up and says something. |
| Dead air | 260 s | It's still on air, and there's nobody there | A field of colour bars, a dead studio, a transmitter hall, a hut on nothing. The monitors show the place you're in, without you. | Walk from station to station. |
| DMT | 120 s | Somebody made this, and they're proud of it | A membrane of pattern you're pushed through, then a vaulted hall made of the pattern, every surface at work. The ones who made it are there and pleased to see you. | Be shown things. They hold up objects that change as you look. |
| Salvia | 70 s | You're one layer in something | Your room cut into flat sheets like a pop-up book, then the sheets turned on a wheel, with you as one of them. | Nothing. You can turn your head. You're pulled sideways the whole time. |
| Ibogaine | 720 s (1800 s until it's built) | It's all on record, and it plays in order | A dark screening room, then the rooms where you met people and where you died, cast in one colour, with the people in them standing still. | Walk through your own life in order. Look at a person and it says what happened there. |
| Nitrous | 40 s | It's the same second again | Your room, and through its door your room, and through its door your room. A ring runs out from you on a slow beat, and everything swells as it passes. | Be carried through the doors. The understanding is written on the wall, and you never quite finish it. |
| Threshold | 180 s | Every door is the way to somewhere | A door frame on its own with both sides lit, a corridor of frames showing the same corridor, a hall that was furnished for you. | Choose doors. Each one shows what's through it before you go. |

Any other drug with that mode gets the default set: your own room with the walls gone and nothing past them.

Ketamine's row is built, as ten places. The other seven are design, worked out in [The other seven](#the-other-seven-design).

### The slump (phase 1, as built)

`bodyRest(player, roomId)` in `server/engine/dreamscape.js` says how a body lies, from the same `bodyTell` that writes "(glassy-eyed)": `away`, `sleep` or `out`. It goes out with the people in a room (`away`, `asleep`, `out` on the row) and on the street (`b: { k: 'down', w }`), by the body's zone and never the mind's. A body on the street used to vanish from it, because its `current_zone` was in the dream.

On the street somebody far off is the crowd's baked body, which falls with `die` and is held at its last frame (`phaseHeld` in `gl/actors.js`). Its frames are blended in a loop, so a clip held at 0.999 without that is standing up again. The crowd's `sprawl` lies flat for the same reason. `scripts/shapes/actors.mjs` fails either one if it's over 0.75 m high.

- Standing, you fold at the knees and keel over onto your side where you stood. On a chair your chin goes to your chest and your hands open. On a bed or a sofa an arm hangs off the edge.
- Somebody out cold and somebody asleep on a floor each have their own pose, so the three don't read alike.
- The clips are `slumpDown`, `goneFloor`, `outFloor`, `sleepFloor`, `sitGone`, `sitGoneWide`, `goneBack` and `getUp` in `actor3d.js`. They go through the same feet and floor checks as the rest (`actor-feet`).

### Your body, meanwhile (as built)

`server/engine/away.js` holds the three rules, whoever sent you:

- **It's still in the world** (`isIn`). It can be hit, robbed and killed where it lies, and it doesn't fight back. Before this, a fight with somebody under ended "Your opponent has left", so taking ketamine in front of a mugger made you safe from them.
- **Nothing about it reaches you** (`awayMessage`). No blow, no name, no drop in your health. When you come round you're told you're hurt, if you are. You aren't told who by, or that anything's gone.
- **Killed, you die where the body is** (`returnToBody`), or the corpse would be left in a room that's about to be deleted.

**Forcing yourself back** halves your stamina, makes you sick on the floor a few seconds later, and leaves you Sick and Unsteady (-3 reflexes, -2 brawn, -1 cool) for half of what you had left to go, between 40 seconds and 3 minutes.

**At the wheel** your mind isn't moved to another room, because the vehicle's own code moves `current_zone` as it drives. `player._under` says it instead: your commands are refused, your hands are off the controls, and the vehicle goes on until it stops or hits something. The places arrive all at once and the page walks you from one to the next.

**A second dose** that kicks in while you're under puts your mind back in your body first, or the second trip would take a room of the first one's for where you really are.

### The places (phase 2, as built)

A template's `space` column is `{ "kind": "funnel" }`, with an optional `tint` and `seed`. A new place on an existing kind is a content file and nothing else.

| Kind | Template | What it is |
|---|---|---|
| `funnel` | The Grey Funnel | The inside of a pipe running downhill. It slides you away from your room the whole time, and takes you out at the bottom if you let it |
| `farend` | The Far End | An ordinary corridor, narrow and very long. Your room is all of the far end of it |
| `back` | The Back Of The Room | Rows of empty seats, and your room getting on with it at the front like a stage |
| `continents` | The Slow Continents | No floor, and masses the size of countries going past each other |
| `hum` | The Hum | One note, with everything stood round it in rings and the floor moving out from it in waves |
| `inventory` | The Inventory | What you're made of, laid out on long clean tables and counted. The tables are solid, so you stay in your aisle |
| `piles` | The Careful Dismantling | Heaps, each of one sort of thing, and something setting more down |
| `shelf` | The Shelf | Somewhere flat, very high up, with a dent where you were lying |
| `smallest` | The Smallest Room | A box just bigger than you are, with your room as a picture on its wall. The wall gives if you lean on it |
| `low` | Turned Down | The shapes of things under a sheet, and a ceiling you could touch |

In every one your room hangs a long way off, lit, and it's the only light there is. Walk towards it and it draws away. Turn your back and it comes up behind you.

**The picture of your room is a still**, the last frame you saw. A live one would show who's got their hand in your pocket.

| Piece | File |
|---|---|
| The kinds, their numbers, the ground, the walking | `client/shared/trip-space.js`, read by the server, the page and the gate |
| The drawing, one program a kind | `client/game/js/panels/gl/trip-space-glsl.js` |
| The page: camera, keys, labels, the way in and out | `client/game/js/panels/trip-space.js` |
| Watching yourself go down, and getting up | `freelook-view.js` `freelookGone`, `freelookRise` |
| Who's told | `pushDreamSpace` in `server/engine/dreamscape.js` |
| The gate | `scripts/shapes/tripspace-smoke.mjs` |

**It has a canvas of its own over the 3D view.** The plan was to send the space through GLASS as a room with no shell, like the In Between. A canvas on top is simpler and does more: the real room stays built underneath, so coming back is instant; it works in a cockpit, which GLASS's rooms don't; and nothing in GLASS had to learn that a player can be in two places. Each kind is a distance field marched in one fragment shader. Measured at 1440 by 810 they take 1 to 10 ms a frame, and the phone gets a shorter march and fewer pixels.

⚠ `shape()` in the shader is called from three places and no more. Direct3D inlines every call, and one more loop over it can take the graphics process down.

⚠ The ground you stand on (`groundAt`) and the ground that's drawn are the same sum written twice. Change one and change the other.

**Going under** is the same for all eight: the camera comes out of the back of your head and swings round while you sink, sit and keel over. The view stops on its last frame, and that frame turns out to be a lit rectangle, sliding away from you. **Coming back** runs it the other way and you get up off the floor. Reduced motion replaces both with a slow fade, stops everything that carries you, and runs the clock in the picture at a seventh of its speed.

**Every rung keeps the trip.** The text of a place is the template's, as before. The 3D is for the `visual` rung only, and the server doesn't send it to the other two. At the wheel there are no rooms to walk to, so on a text rung the places are read out one after another over the length of the trip.

### The other seven (design)

Nothing in this section is built or tried. It covers all seventy templates. What the server and the page can already do was checked in the code; the looks and the speeds are what I expect, going by ketamine.

#### What ketamine taught us

- **One program can draw several templates.** Ketamine has one a template, which is ten for one drug. The other seventy need about 22, because a kind gets a `form` number and draws two to four of them. A form is a `#define`, so a place still compiles only what it draws.
- **Walking to a way out doesn't suit the short ones.** Going under takes 8 s: 3.4 s to fall and 4.6 s for your room to slide off. Nitrous only lasts 40.
- **A trip needs a beginning and an end.** The rooms are drawn in any order, so "The Way Back" can come first.
- **The still is worth more than a lamp.** It can be cut up, folded, stood in rows and walked into, and it makes every trip somebody's own.

#### What they share

Seven pieces, each built with the first drug that needs it.

| Piece | What it does | First used by |
|---|---|---|
| `form` | `space: { kind, form }`. One kind, several looks | Nitrous |
| `stay` | A place that carries you. No walking, and after `stay` seconds the page sends the ordinary `move` for you, so the server learns nothing new | Nitrous |
| `at` | `first` or `last` on a template. A drug that has them always gets one of each, at its ends. The text rungs get this too | Nitrous |
| `rooms` | How many places a trip has, on the drug's `hallucination` row. Today it's 3 or 4 whatever the drug | Nitrous |
| Words | A second texture, painted once by the page from the room's own text, for writing on a thing in the place. Never new prose in code | Nitrous |
| The monitor | The same place drawn again from a fixed corner, 160 by 90, into a small texture | Dead air |
| The live door | The next place, drawn through a doorway | Threshold |

**The live door** costs less than drawing two places. The first place is drawn and skips the pixels that reach the doorway without hitting anything. The second is drawn in those pixels only, using a stencil. So the dear part, the marching, is one screen's worth plus the short way to the door. One door is live at a time, the nearest you can see, and the rest only show light. Walking through needs no fade, because you're already looking at the place you're going to. The page is told an exit's `kind` now and would need its whole `space`. A phone's doors show light only.

#### Nitrous: it's the same second again

40 s. 3 rooms of about 12 s. Yellow.

- **Going in:** no slide. You sink, the view stops, and the still folds at its edges into a room with you in it: the picture is the far wall, and its edge colours run along the sides, the floor and the ceiling. There's a doorway in the middle of the far wall, and through it is the same room.
- **The rooms repeat** along one axis, the way ketamine's corridor does, so an endless row of them costs the same as one.
- **You're carried** through a door every 4 s. In the next room somebody is always just going out of the far door, and it's you.
- **The beat** is a ring that runs out from you along the floor and walls, and the room swells as it passes. It's one ring every 2.4 s. The words say WAH faster than that and the picture doesn't follow them.
- **The understanding** is one line painted across the wall over the door. You're carried under it before you get to the end, and it starts again in the next room.
- **Coming back:** the row gets shorter until there's one room, and it's the real one.

| Kind | Templates by form |
|---|---|
| `again` | The Beat, The Announcement, The Chord (rings). The Compression (the walls come in on each beat). The Loop, The Corridor Of One Second (you, going out of the far door). The Understanding, Everyone Already Knew (the line on the wall). The Coming Back, Just A Room (`last`: one room) |

#### Salvia: you're one layer in something

70 s. 3 rooms of about 20 s. Green.

- **You can't walk.** You can turn your head. Everything slides sideways past you at one steady speed, and it doesn't stop until you're out.
- **Going in:** the still comes apart into seven flat sheets, one behind another like a pop-up book, and you're between the third and the fourth.
- **The sheets are flat planes**, so they're worked out rather than marched. This is the cheapest drug of the seven.
- **The horizon stays level.** The wheel turns round you and you never roll with it. Rolling the view is what makes people sick.
- **Company:** the one from the seam is a sheet as well. It turns edge-on and it's gone.

| Kind | Templates by form |
|---|---|
| `sheets` | The Stack (seen from between two). The Edge Of The Flat (from the side, the layers showing). The Folding (creased along lines and shut on itself). The Page (bound down one side, and it turns) |
| `wheel` | The Wheel, The Seam (sheets for spokes, out of sight above and below). The Carousel (painted panels, and an afternoon going past). The Hinge (your room on one side, the back of it on the other) |
| `row` | The Fence (palings either side of you, and a lawn). The Sum (lines of a column, above and below) |

#### Dead air: it's still on air, and there's nobody there

260 s. 4 rooms. Cyan over grey.

- **You walk**, and the ways out are stations. As you get near one its light steadies.
- **The monitors show the room you're in, live, from the corner, and you aren't in it.** You can walk right up to the lens. Your shadow crosses the floor on the screen and there's nobody throwing it. That keeps "nothing until after", because it's a picture of the place and never of your body.
- It costs very little: 14,400 pixels, twice a second.
- **Static falls like snow.** It never switches on and off, so there's no flicker in it.
- **Company:** the test signal has no body. Everything in the room with a meter on it comes up at once and holds.

| Kind | Templates by form |
|---|---|
| `bars` | The Test Card (eight bars as wide as fields, running off to black). Carrier Wave (nothing, evenly lit, with a floor). The Gap Between Stations (weather, and a faint light at each end) |
| `studio` | The Dead Studio (a desk, the glass, a wall of monitors). The Last Bulletin (copy on the desk, a chair pulled out, a lamp). The Overnight (the schedule on the wall, which won't hold still) |
| `racks` | The Transmitter (aisles of cabinets, every needle where it should be). The Patch Bay (cables, all of them tidy). The Archive (reels, out of sight in both directions) |
| `hut` | The Repeater Hut (a hut on nothing and a mast that goes up past the sky) |

#### DXM: everything arrives a step late

700 s. 6 rooms. Cyan.

- **You're slow.** You walk at about half ketamine's pace, and you take a while to get going and a while to stop. Your keys and your head always answer at once: it's the world that's late, never your controls.
- **A soft fuzz over everything.** Edges go woolly, more so away from the middle of your view, and there's a fine nap on it like felt. It thickens slowly while you move and thins when you stand still. It drifts and never sparkles, so it isn't noise. The words over the view stay sharp. The place is drawn at fewer pixels and softened in a second pass, so the fuzz should make these cheaper rather than dearer.
- **The copy.** The page keeps your last few seconds of walking and draws a figure there. It's two or three metres behind you, and it stops when you stopped. Stand still and it catches up to an arm's length, and says one of the lines it already has. It moves in steps rather than gliding, which suits the drug, and it means the figure needs no walk.
- **Slabs** come down into place four metres ahead of your feet and there's nothing beyond them. They're heavy and slow, and each has stopped before the next one starts.
- **Climbing is the main thing to do.** Every landing has a window with your room in it, the same each time and further down.

| Kind | Templates by form |
|---|---|
| `stairs` | The Grey Stairs. The Long Way Back Up (`last`: the flights get shorter and lighter) |
| `slabs` | The Corridor Of Slabs. The Second Plateau (wide slabs, the underside of the next level over you, somebody walking about on it). The Plateau (one slab to the horizon, and a low ceiling) |
| `late` | The Delay Line (each lamp comes on after you've passed it). The Conveyor (the floor goes at your speed and the walls stay with you). Out Of Sync (the copy is ahead of you) |
| `evening` | The Long Sit (a chair, a lamp, a television that's off). The Shallow End (the same room, chest deep) |

#### DMT: somebody made this, and they're proud of it

120 s. 4 rooms: a short passage in, two places, and a short passage out. Magenta.

- **Going in:** the still turns to pattern from its middle outwards. It's still your own picture, folded over and over like a kaleidoscope. It bulges, and you're pushed through it.
- **The colours of the whole trip come out of that picture**, so a trip in the Slagworks and one on the yacht look different.
- **The makers.** Three to five, taller than you, each a cluster of too many moving parts. No face, and no eyes. They show they're pleased by what they do: they lean in, they get brighter when you look at them, and they hold things up.
- **What they hold** changes slowly while you look, into something else each time, from a set of six.
- **Nothing menaces you**, and nobody stops working because you've come in.

| Kind | Templates by form |
|---|---|
| `membrane` | The Antechamber (`first`). The Way Back (`last`: the same thing the other way) |
| `vault` | The Chamber. The Index (drawers up every wall, with writing on them) |
| `makers` | The Ones Who Were Expecting You. The Demonstration (one thing, shown from the start, again). The Workshop (too busy to look round). The Nursery (small ones, half built) |
| `lattice` | The Lattice (going off in every direction with nobody in it). The Language (every joint of it is a letter) |

#### Threshold: every door is the way to somewhere

180 s. 4 rooms. Magenta, paler than DMT.

- **Doors are the way about**, and the nearest one is live: you see the place you're going to before you go. You choose.
- **The Hall Of Frames** has you in every opening. The corridor repeats, so a figure put where you're standing turns up in all of them, turned the way you're turned. One goes missing each time a door shuts.
- **The light goes through a whole day**, and only while you're looking away.
- **Company:** the one on the door stands beside the door you're heading for.
- Two of its places are other drugs' kinds in a quieter form, which is the reason to build it after them.

| Kind | Templates by form |
|---|---|
| `doors` | The Doorway (`first`: one frame, no wall, both sides lit). The Hall Of Frames. What Is Through There (people through the door, and none of them look round) |
| `waiting` | The Vestibule (coats, an inner door with light round it). The Appointed Hour (a chair put out for you). The Residence (a bag by the door). The Posting Room (a counter, and a queue behind you) |
| `vault` (DMT's) | The Cathedral. The Gatehouse (the vault behind a counter) |
| `stairs` (DXM's) | The Landing (two flights, both going up, and the window) |

#### Ibogaine: it's all on record, and it plays in order

720 s, about 10 rooms of 70 s. Orange. It's 1800 s today, so building it means changing `duration_seconds` on the drug's row and moving its timed lines up to match.

**It plays your own life back**, and most of the record already exists. The game keeps a date for each of these:

| What | Where it's kept | A place for it |
|---|---|---|
| Everybody you've met | `player_npc_relations.met_at`, already in memory while you're logged in | Not kept. One new column, `met_zone`, written with the row that's written anyway. Older rows use where that person works |
| Every time you've died | `player_deaths` | Kept, on every row |
| Your home | `apartments.purchased_at` | It's the room |
| Jobs you've finished | `player_quests.updated_at` | Not kept, and nor is who gave you it. A job is a line in The Accounting and never a room |

So there's no log of rooms you've walked through, and nothing new is written as you move. Going under makes two reads, once.

- **The order is by date**: the screening room, then up to five rooms off your record with three authored ones set among them, then the morning.
- **A room off the record is a cast of itself.** The page takes the room's real plan and furniture and makes one small 3D texture of how far every spot is from the nearest surface. The room is drawn from that in a single colour, with its edges gone soft, like something set in plaster. It costs one texture read a step however much furniture there is.
- **People stand still in it.** Look at one and there's a line: that you met them here, or that you died here. The lines are content, as `dream_tethers` rows of new kinds.
- **Somewhere outdoors** is flat ground, a kerb and the one figure.
- **It moves you on by itself**, at the correct speed. You can walk about in a room until it does.
- **Company:** the one who sits with you is always off to one side, in every room.
- **A new character** with fewer than three things on record gets the authored rooms only.

What it must not do:

- **Tell you anything you don't know.** Dates and places you were at, never how much somebody likes you. Knowledge would be a reward.
- **Show another player's flat.** The furniture is how it stands today, so a room let to somebody else is skipped.
- **Name what's happening to your body**, even if you're being killed in one of the rooms it's showing.

| Kind | Templates by form |
|---|---|
| `screening` | The Screening (`first`). The Witness. The Interval (the screen's stopped). The List Of Names (the people you've met, in order, going up the screen) |
| `cast` | Every room off your record. The Accounting (all of them at once, small, on one long floor). The Room You Were Small In (the first room on your record, seen from 1.1 m) |
| `table` | The Table (two places, and the other one is you, smaller). The Long Night (the same table, later). The Morning After The Long Night (`last`: the light gets to the floor) |
| `heart` | The Irregular Beat (inside the muscle, and it misses one) |

#### Rules for all of them

- **Nothing over half a hertz**, as now. A fine, high-contrast pattern that moves can set off a seizure without flashing, so DMT's pattern is broad and soft and nitrous's rings are single.
- **Reduced motion:** nothing carries you. A place with a `stay` fades to the next one. The wheel, the conveyor and the slabs stand still.
- **In a seat** they all work, since the page walks you from one to the next already.
- **The text comes first.** Seventy descriptions are written and they're good. A place that can't draw its own description is the wrong place.
- **Speed:** ketamine's range, 1 to 10 ms a frame at 1440 by 810. The vault, the lattice and the makers are the ones likely to go over. They fold four times and no more, and `shape()` is still called from three places only.
- **The gate** (`tripspace-smoke`) also checks that every template has a kind and form that exist, that a drug's `stay` times fit inside its length, that a drug with a `last` always ends on one, and that only the kinds meant to carry you do.

### What's left

Each phase can go out by itself. A drug that hasn't had its turn keeps the blurred still.

| Phase | What | New programs | New to all of them |
|---|---|---|---|
| 3 | Nitrous | 1 | `form`, `stay`, `at`, `rooms`, words |
| 4 | Salvia | 3 | Flat sheets cut from the still |
| 5 | Dead air | 4 | The monitor |
| 6 | DXM | 4 | The copy, and stairs you climb |
| 7 | DMT | 4 | Folded pattern, several figures |
| 8 | Threshold | 2 | The live door. It uses DXM's stairs and DMT's vault |
| 9 | Ibogaine | 4 | The record, casts of real rooms |

The five default templates, for any other drug with this mode, are one more program (your room with the walls gone). No drug uses them today.

A dream's exits don't add up (north from A is B, north from B is A, and a room can lead to itself), so places are never laid side by side. A live door shows whatever that exit really leads to.
