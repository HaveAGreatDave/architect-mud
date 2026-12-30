# The Echelon as a working superyacht

**Status: all six phases built (2026-12-29).** She moves, you steer her from the bridge you walk into, she has her new hull and 28 rooms to walk, furnished and lit, and you can go below and run her engines: see [systems-helm.md](../systems-helm.md) for how she works now. Five crew live and work aboard, Cyd can open her to visitors or hand somebody the wheel, and the whole visit can be typed. This continues [echelon-decks.md](echelon-decks.md) (her size, the hull table and walking her in GLASS, all built) and takes over that doc's phase 3 and the unbuilt steps of [echelon-ladders.md](echelon-ladders.md).

The goal is one unbroken visit. You climb her ladder at the quay, go below and start the engines, go up to the bridge, take the wheel and cast off. Then you leave the wheel, walk aft through the saloon with the city going past the windows, and stand on the aft deck over the wake. No loading screen, no change of view, and every step can be typed as well.

## What she was before phase 1

| | Now | What's wrong with it |
|---|---|---|
| Size | 55.7 m long, 10.9 m in the beam, main deck 5.5 m over the water | Right for the job |
| Deckhouse | 16 m of the 55.7, in three tiers | Too short. A yacht this size carries a house along half her length or more |
| Hull | 170 flat faces, written out in `drawYacht` in windshield.js | No bulwarks, side decks, hull windows or deck gear. The newer aircraft, trucks and hover cars are mesh files |
| Rooms | 12, about 390 m² under cover | The upper deck is only a stair landing. There's no galley, dining room, guest cabin or crew space |
| Owner's suite | 40 m² | One room with a head and the boudoir behind it |
| Engine room | One black cylinder in a 96 m² room | Nothing in it does anything |
| Bridge | A room with a helm console that has no instruments | Taking the helm swaps the room for a separate wheelhouse or a chase camera |
| Moving | `sail` and `sailto`, one tile at a time, in 45 degree turns | See below |
| Aboard while she moves | The rooms ride her heave and her heading | The view doesn't travel with her |
| Who can use her | Cyd and his guests board; only an admin can steer | Most players will never see her from inside |

**Moving is the biggest gap.** The server moves her zone only when she arrives. Until then her position is a `sub` offset on her map cell, and a walker is sent that cell only with a new map window, which comes when they move. So somebody standing at the stern during a passage is looking at a still city, and it jumps when they next change room. That's read from the code (`yachtTransitPose` in plugins/flight/state.js, `owVesselTick` in freelook-view.js), and phase 0 confirms it in the game.

**The view from inside is the second.** While you stand in one of her rooms, `setVesselCut` takes that whole storey out of her hull. What's on the decks below still shows, so the suite looks out over the foredeck and its rail, and the Stern Lounge over the helipad. What's on your own storey is gone: from the bridge there's no bow ahead of you, only water.

## What stays

- Her length, her beam and the 3 m from deck to deck.
- The main deck's height (`YACHT_DECKZ`) and the helipad's place (`YACHT_PAD_OY`). Every landing reads them. All the new house goes forward of where it ends today.
- The boarding door and ladder amidships, the guest spiral, the ladders and the escape trunk.
- Every room id. The boudoir's secret, the closet and the broadcast complex work as they do now.
- Black hull, smoked glass and pale teak.
- `client/shared/yacht-hull.js` is the one table and `scripts/content/echelon-fit.mjs` writes the rooms from it.

## The deck plan

Built in phase 3. `YACHT_ROOMS` in `client/shared/yacht-hull.js` has the final numbers; the ones here are the plan's. Positions are metres forward of her middle: the bow is +33 and the transom −22.

| Deck | Room | From, to | Size | |
|---|---|---|---|---|
| Sun (+9 m) | Sun Deck | as now | 63 m² | the mast's foot and the bar are in |
| Bridge (+6 m) | **Bridge** | +10 to +4.4 | 36 m² | wheelhouse only, raked glass on three sides |
| | *Bridge wings* | beside it | 2 × 1.4 m wide | open, one each side, with docking controls |
| | *Sky Lounge* | +4.1 to −2 | 40 m² | today's lounge half, with the chart table and the two ladders |
| Upper (+3 m) | *Fore Terrace* | +21 to +15.3 | 29 m² | open, on the suite's roof |
| | *Main Saloon* | +15 to +5.1 | 72 m² | the big room, glass down both sides and forward |
| | Stair Landing | as now | 31 m² | |
| | *Dining Room* | +0.5 to −3.5 | 32 m² | glass aft over the helipad; a service lift from the galley |
| Main (0) | *Foredeck* | +33 to +22.3 | 24 m² | windlass, bollards, the crew hatch |
| | **Owner's Suite** | +22 to +4.9 | 116 m² in all | stateroom, study, dressing room and head, and the boudoir, right across the hull |
| | Boarding Foyer | as now | 31 m² | gains a port door |
| | *Side decks* | +4.5 to −4.3 | 2 × 0.95 m wide | foyer to aft deck, outside |
| | Stern Lounge | as now | 43 m² | |
| | Helipad | as now | 183 m² | |
| Lower (−3 m) | *Crew Quarters* | +25 to +18 | 32 m² | mess and bunks, a ladder up to the foredeck |
| | Broadcast Complex | +17.7 to +11.7 | 45 m² | moves 6 m forward |
| | Engineering Corridor | +11.4 to −0.2 | 2.6 m wide | twice as long |
| | *Guest cabins* | +11.4 to +6 | 2 × 17 m² | one each side, with hull windows |
| | *Galley*, *Control Room* | +5.7 to −0.2 | 2 × 21 m² | galley to port, engine controls to starboard with a window aft into the engine room |
| | **Engine Room** | −0.5 to −12 | 113 m² | the upper gallery, open down the middle |
| | *Beach Club* | −12.3 to −21.5 | 75 m² | the transom folds down into a swim platform; the tender lives here |
| Tank (−6 m) | *Engine Room, lower plates* | −0.5 to −12 | about 80 m² | half a metre under the waterline |

Italics are new. That's 12 rooms before and 28 now, counting the suite's.

There's a full deck's height between the lower deck and the waterline that nothing uses, which is what makes a two-storey engine room possible.

## How she moves

Built as planned here, except where the list at the end says otherwise.

`client/shared/ship-motion.js`, a pure simulation run by the server and by every page, as `skydive.js` is: two shafts, a rudder, a bow thruster, a 55 m hull's weight and the wind. She builds way slowly, carries it for a long time, skids a little in a turn and needs the thruster to come alongside. Her speed, stopping distance and turning circle are fitted to published trials of yachts her size, with the source in the bibliography.

- **The helm sends orders, never positions.** Rudder, two telegraphs, thruster. The server runs the ship and sends her state when an order changes and every five seconds; each page works out where she is in between from the same sums. A ship answers over seconds, so the delay doesn't show, and there's nothing to cheat.
- **One pose.** `shipPose(now)` replaces `yachtTransitPose` and is what the hull, her rooms, the helipad, the wake, the far skyline and the text all read.
- **She changes tile as she goes**, in RAM. The surface index swaps two keys, where today's rebuild walks every surface zone. Her position is written to the database when she stops, so a passage costs no queries.
- **Everybody aboard goes with her.** The view follows her tile, and between tiles her rooms are placed from the live pose, which already carries whoever stands in them.
- **`sailto` becomes an autopilot** that steers the course with the same rudder. Today's course is planned for a ship one tile long and she's three, so the planner and the grounding check use her real outline.
- **`sail <direction>`, `stop` and `dock` stay typed orders** and drive the same simulation. Aboard, the text says when she gets underway and when she stops.

What came out different:

- **She steers by the compass on a standing order**, not down a line on the chart: a line had her 7 degrees past the heading she'd been given while she chased it.
- **She turns on the spot before she goes and after she arrives.** Most of the Basin is too narrow for her to come about in under way, and she's a yacht with a thruster.
- **An order can be refused or cut down.** The whole passage is rehearsed first, so she never sets off on one that ends aground.
- **Piers stop her.** They're water by their terrain, and she used to go straight through them.
- **What's coming up abeam** isn't said yet. That's phase 6, with the crew to say it.

## The rooms

**The bridge** (built). One bridge, the one you walk into, with the wheel, the telegraphs and five displays in the room: [how it works](../systems-helm.md#the-helm-in-the-room). The separate wheelhouse is gone. Each wing has a small console for coming alongside: the engines, the bow thruster and a view straight down her side.

**The engine room** (built: [how it works](../systems-helm.md#the-engine-room)). The black cylinder is her power plant and stays, now six metres tall and rising through both levels. A steel gallery runs round it at the upper level with ladders down to the plates, where the two shaft motors, two generators, the pumps and the shafts are. It has a state the whole ship reads: cold, warming, ready, running, tripped. `engine start port` and the rest are typed verbs, and the control room's board shows them. A telegraph order from the bridge rings down here. If nobody's below, the watch brings the engines up (somebody you can see from phase 6), so a helmsman never has to be a mechanic. Trip both generators and the ship goes dark through the power system she's already on.

**The owner's suite.** You come in from the foyer through the study. The stateroom is the bow end, with the bed facing the raked glass and the foredeck beyond it. The dressing room and the head are along one side, and the boudoir keeps its mirror.

**Everywhere else** is dressed as rooms people use: a table laid for ten, a galley with its burners on the cooking system, a crew mess with somebody's cards left out. Each room gets its light baked from its own fittings ([room-mood.md](room-mood.md)).

What phase 4 built:

- **One script furnishes her.** `scripts/content/echelon-dress.mjs` holds each room's light, colours, words and furniture, and writes them. `echelon-fit.mjs` owns the shape and the doors, so the two never write the same field. Edit the tables and run it, never the files. `--check` fails a piece that stands in another or in a way through, and a seat nobody can walk to.
- **What a ship has that a house doesn't** is `gl/room-yacht.js`: the laid table, the chart table, the captain's chairs, the model in its case, the tender on her cradle, the dive rack, the wet bar, the life rafts, the steel galley and the built-in berths. They're ordinary forms, or a `look.dress` on one, so any room can use them.
- **The service lift** (`plugins/dumbwaiter`): put things in at the dining room or the galley and `send`. It takes whatever is in the lift to the other end and brings back what was there.
- **Pale ceilings, dark walls.** With black ceilings as well, the baked light had nothing to come back off and the rooms went dark at night.

## The hull

Built (`client/game/js/panels/glass/echelon.js`), except where the list at the end says otherwise. It's built from `yacht-hull.js` so the rooms fit it, and all but a thin `drawYacht` is out of windshield.js, which [goals.md](../goals.md) asks for.

- Flared bow, bulwarks with freeing ports, side decks, rails, a mast with a turning radar, life rafts, windlass and fairleads.
- Real openings for her windows, so by day you see into her and at night her lit rooms are what lights her.
- **Only your room's own volume is cut out of her**, so from the saloon you see her rail, her side deck and her bow through the glass.
- Three levels of detail. The far one is today's 170 faces.
- At night: underwater lights, a line of light at the waterline and the foredeck lit from her windows.

What came out different:

- **She's code, not a mesh file.** A window is cut where the room behind it has one, and her glass and open decks are kept room by room, so the model has to be worked out from the table each time it loads.
- **Nothing is cut in a shader.** The room you're in leaves its own glass and deck out of her, and no other face of hers passes through a room. The old storey cut (`setVesselCut`) is gone.
- **The far one is her hull and house without the trim**, not the old 170 faces, so she doesn't change shape as you come up to her.
- **The sea is cut out of a room below the waterline** (`shipHoldWash` in windshield.js, `uHoleT` in `gl/floor.js`). Only the engine room's lower plates need it. It works for any ship's room.
- **The owner's suite has a hall between its head and the boudoir**, out to the study. The head used to lie across the only door, so the wall was drawn whole and you couldn't walk out. `building-stage.mjs` now fails a room like that (`doorway_walled`), and `ensuite.at` says where an en-suite goes.
- **The guest spiral is tighter**, 1.02 m in radius, or it shut in the port side deck's door.

## Who's aboard

Built in phase 6: [her crew](../../plugins/yacht/README.md#her-crew) and [open house](../../plugins/yacht/README.md#open-house) say how they work.

A captain, an engineer, a chief steward, a chef and a deckhand, with Ines Thorbeck, who already flies for her. Five new people with bunks, rounds and things to say. Her description says she's kept "as if maintained by unseen hands", so that line changed.

**Open house.** While Cyd has her open, anybody may board while she's alongside, and the foyer, lounge, saloon, dining room, sun deck and aft deck are public. The suite, bridge, engine room and crew deck stay locked to guests on the list. Shut, she's as private as she is now. Cyd can hand somebody the wheel with `con <name>`.

## Order of work

Each phase ends with something you can go and look at.

| Phase | What you get | Main risk |
|---|---|---|
| 0. Baseline | Shots and frame times of her today, moored and under way | None |
| 1. She moves (built) | Stand at the stern and watch the city go by; she turns like a ship | Highest. A new map window every few seconds for everybody aboard is where GLASS hitches ([sixty-fps.md](sixty-fps.md)) |
| 2. The helm (built) | Take the wheel in the room, leave it, walk away | Medium. Replaces a working seat |
| 3. The hull and deck plan (built) | The new ship from outside, and every room to walk with plain finishes | High. The per-room cut is new shader work |
| 4. The rooms (built) | Suite, saloon, dining room, cabins, beach club, dressed and lit | Low, but the most work |
| 5. The engine room (built) | Two levels and engines you run | Medium. A sunken floor is at most 1 m deep in ROOM today, so the gallery and the plates are either two rooms with an open well between them or a deeper pit |
| 6. The crew, the text and open house (built) | People aboard, the visit from quay to wake | Low |

Phase 1 comes first because the windows, the bridge and the wake all depend on it, and because it's the part most likely to change the plan.

Each phase keeps `yacht.mjs`, `echelon-fit.mjs --check`, `building-stage.mjs map_echelon` and `interiors:smoke` passing. Phase 1 added three: `ship-motion.mjs` runs her trials, `ship-passage.mjs` takes her round the real Basin, and `ship-sync.mjs` holds every page to where the server has her. Phase 2 added `helm-room.mjs`, which works every control on the bridge, and phase 5 `engine-room.mjs`, which does the same below. Phase 6 added `echelon-crew.mjs --check`, and the visit is played in `plugins/yacht/regress.js`.

## Before starting

- `furn_echelon_suite_wardrobe.json` has an uncommitted hand edit (`along` 2.3) that the fit script would put back to 2.42. The script has to learn the new number first.
- The horizon in her windows stayed level however she rolled. Phase 2 fixed it: the sea tilts and the room doesn't, off with Settings, Motion.

## Decisions

| | Planned here | The other way |
|---|---|---|
| Size | Stay at 55 m, as decided on 2026-11-22 | 75 m or so gives a bigger saloon and a real hangar, and every landing number and her berth get redone |
| Who boards | Open house when Cyd says so | Invitation only, as now: simpler, and few players see her |
| Crew | Five people | Nobody, and the ship runs herself: keeps the old line, but the rooms are empty |
| Who steers | Cyd, admins, and anybody given the con | Admins only, as now |
