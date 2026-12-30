# Blackdamp, and Deadband rebuilt round its dam

> **Status: phases 1 to 3 built (2026-12-30); the rest is design.** The camp stands under its cloak at the foot of Mount
> Cinder, with a trail to it from Deadband and a hidden pad, and its fourteen rooms can be walked, heard and switched off. Nobody
> lives there yet. The rest plans the eight people, a lava tube to Deadband, the Null's quests 7 to 10, and then Deadband itself. The town as it stands is in [deadwater.md](deadwater.md).

Blackdamp is the miners' word for air that puts a lamp out.

Before this the hideout was a picture: three black huts, a dish and seven cloak pylons that the mountain's own renderer drew at
about 786,1029. The server didn't know it was there.

## What David chose (2026-12-30)

| Question | Answer |
|---|---|
| What the project covers | The hideout, then Deadband, both planned in full here |
| Look | Black outside, works inside: matte black shells and the cloak above ground, bare rock, plate and open machinery below |
| Size | 12 to 14 rooms, mostly in an old lava tube under the mountain |
| Who gets in | Anybody can find the camp. The way down opens on standing with the Null, or to somebody good enough to break in |
| Getting there | An unmarked trail, a hidden landing pad, and a lava tube from under Deadband's dam |
| The tube | Walkable all the way with six or seven distinct places, and a hand trolley for people the Null trust |
| Who uses the tube | The Null and those they trust. Quest 7 is the first trip through |
| The cloak | Keeps the place off maps, radar and cameras, and Mount Cinder's eruptions shake it down for a few seconds |
| Showpieces | The listening hall, the lava window, the dark room and the Wraith's hangar |
| What it's for | The part of the march that Deadband won't discuss |
| People | Eight new at Blackdamp. In Deadband, the seven who are there and six more |
| What you can do | Quests 7 to 10, Null gear and training, break in, sleep there |
| Quest 10 | Give up chrome, backups, mutations and every other order's path, for good |
| Somebody sworn elsewhere | Can defect. They lose what that order gave them and are a traitor to it for good |
| Deadband's look | Rebuilt round the dam |
| Deadband gains | A canteen and washhouse, trade at the Stores, beds for visitors. No limbs for sale yet |
| Review | One building and one room of each place approved before the rest is built |
| Pictures to follow | None. The plan, the faction poster and the mech sheet are enough |

## Rules that don't move

- **Nobody is proved right.** No log, tape, sound or empty room settles whether the city is a screen
  ([story.md](../story.md)). Anything strange in the dark room has an ordinary explanation too.
- **The Architect never speaks**, on a tape or anywhere else.
- **Nobody explains the heat or the ash.** The tube runs from the warm lake to the mountain, so a player can
  put it together. No line does it for them.
- **Unrest is never shown.** The pens in the listening hall draw other things.
- **Everything works in text.** A player on the text or log setting can walk it, ride it, break in and finish the quests.
- **Doors slide**, as they do everywhere in the game. The Null's are plate on a rail with a counterweight.

---

# Part 1: Blackdamp

## The look

**Above ground, black.** Low angular shells in matte black plate, seams tight, no windows, no lettering. They made it
themselves, so close up you can see it's hand-lapped plate on a timber frame with soot worked into the paint.

**Below ground, theirs.** Ropy black basalt overhead, plate decking underfoot, and machines with the covers off. Brass, copper, slate, chalk, oil
lamps, and carbon-filament bulbs they wound themselves, run off their own steam.

**Cyan means the cloak.** It's on the pylons and the cloak's switchgear, and nowhere else. The only other strong
colour is lava, so a red wall tells you which way the mountain is.

## Above ground

A block of 5 by 5 tiles round 786,1029, inside the ring of seven pylons that's drawn there now (6 tiles out, about 107 m).

| Structure | What it is |
|---|---|
| **The Lookout** | The one you find first. A black wedge with a slot along its brow, a bench and a periscope. The way down is in its floor |
| **The Mast House** | At the foot of the dish mast. The cloak's motor-generators and seven breakers, one per pylon. A ladder behind a steel door drops to the listening hall |
| **The Pad** | Bare ash until it opens. Two black leaves part and your craft goes down to the hangar, on the clock the city's [lift pads](pad-lifts.md) already use |
| **The Vent** | Sealed. It lets the plant's spent steam out through a pile of rock, so it looks like the mountain breathing |

**The trail.** 33 tiles from Deadband's south edge at 786,1001 to the Lookout. It has no sign, and it isn't on the
map. What marks it is boot prints, a cairn, and a length of cable where the ground's bad. You could take it for nothing.

## The cloak

| Where you are | What you see |
|---|---|
| Outside the ring | A shimmer of faint cells, seven small cyan lights, and the ground behind |
| Inside the ring | Everything, with the world outside seen through the shimmer |
| Anywhere, during an eruption | The cells tear and the whole camp stands there in black for about eight seconds |
| Anywhere, with the steam plant shut down | The same, until somebody starts it again |

Mount Cinder goes off once in every 15 minutes, on a clock every player already shares (`client/shared/eruption.js`).
The cloak reads that clock, so an eruption needs no message. Only the plant stopping does.

While it's up, the camp and anything parked on it are missing from the World Map, the minimap, `gps`, aircraft radar and the view out of every
vehicle. That has to be done on the server, by not sending the buildings.
GLASS Lite draws a baked building only when the server's tile names it, so it hides too.

## Below ground: fourteen rooms

Two of the fourteen are the Lookout and the Mast House. Sizes are in metres. A room cut in rock is as wide as the rock lets it be.

```
                     The Lookout
                         |  (down)
                     The Check
                         |
  tube -- Halt -- Upper Gallery -- Workshop
                         |
        Hangar -- Lower Gallery -- Mess -- Bunks
          |              |
    Steam Plant     Listening Hall -- Dark Room
          |              |        \
    Lava Window       Map Room     (up) the Mast House
```

| Room | Size | What's in it |
|---|---|---|
| **The Check** | 5 by 6 | A bench, a slate and copper-lined lockers for anything with a radio in it. Penhale goes through your pockets politely |
| **Upper Gallery** | 6 by 22 | The tube itself, used as a street. Cable on brackets, a rail down the middle, oil lamps at a pace that doesn't quite reach |
| **Lower Gallery** | 7 by 20 | The same tube where it drops and widens. Red light on the west wall when the hangar door is open |
| **The Listening Hall** | 16 by 22, 8 high | The big room. Three tiers of hand-built receivers round a pit, reels turning, forty pens drawing on forty strips of paper, and one man in headphones |
| **The Dark Room** | 5 by 5 | Every wall copper, every seam soldered, four chairs. With the door shut nothing electrical works, and the light goes with it |
| **The Map Room** | 7 by 8 | The way east on one long table: the Curtain, the roads, what sees what. Somebody has walked a needle and thread across it, and picked half of it out again |
| **The Hangar** | 20 by 18, 9 high | Under the pad. Your craft on its platform, and the Wraith on a gantry with its back off |
| **The Steam Plant** | 10 by 12 | One engine, one generator, a wall of valves with a brass tag on each. Hot, loud, very clean |
| **The Lava Window** | 7 by 9 | A cut in the rock with thick glass on part of it. Lava falls past into the next tube over |
| **The Workshop** | 9 by 11 | Jammers in every state of being finished, the practice bench, and Strake's cage at the end |
| **The Mess** | 8 by 9 | One table, a range, a cooking rota on a slate that people have argued with in chalk |
| **The Bunks** | 7 by 13 | Eight beds with a life round each one, and four spare for people the Null trust |

### The four showpieces

**The listening hall.** The pens draw real things: the load on Coldwater's generators, lightning, the volcano, how many
channels are on the air. The server already holds all of them in memory, so it costs no queries. When a district loses power in
the city, a pen here goes flat, and a player who's paying attention sees it happen.

**The lava window.** The falls that run down the mountain are drawn already, and the same shader makes this one. It
lights the room and throws moving red on everybody in it. An eruption sends a surge through, and the plant's gauges
climb.

**The dark room.** Sit down, somebody shuts the door, and your tablet, your chrome and your deck stop. The picture
goes to almost nothing and the sound to your own breath. Then small sounds, some of which are the steam plant. You can
leave whenever you like. Quest 10 happens here.

**The Wraith.** The Null's mech from the [faction sheet](../reference/concept-art.md#faction-mech-sheet), about six metres of black plate with a
red slit for a visor. One leg is off and laid out in order on a cloth. It's scenery. It can't be driven, and nobody
says when it will be finished.

## The eight

Names are checked against everybody in the game. Each gets a daily routine, a bed in the Bunks, their own clothes and
lines in plain, loose speech. Three have limbs of cable and spring with a servicing card on the wrist or ankle.

| Who | What they do | What you'd remember |
|---|---|---|
| **Zillah Marsden** | Runs Blackdamp | Says the worst part first, then asks if you've eaten. She and Threlfall disagree about what the town should be told |
| **Tobit Raskell** | Listens | Keeps one headphone on while he talks to you, and writes the whole time |
| **Nerys Cutler** | The cloak, the mast, the pylons | Two spring-steel legs, and up a pylon before you've finished the question |
| **Lubin Treloar** | The steam plant and the window | Checks a gauge, then checks you, in the same way |
| **Bettan Strake** | Workshop, cage and practice bench | Sells you the thing and tells you how it'll let you down |
| **Alban Thwaite** | The Wraith | Talks about it like a horse that's been ill |
| **Dorcas Penhale** | The Check | Remembers everything you were carrying last time |
| **Emrys Holloway** | The trolley, and errands to town | The only one Deadband sees much of. They all know him, and nobody asks where he sleeps |

## The lava tube

Straight from the dam to Blackdamp is 59 tiles, just over a kilometre. Walked in squares it's about 74 rooms, all of them real tiles
one level down on the world map, where the Under is.

Most of it is dark tunnel that varies by itself. These seven are made by hand:

1. **The Dam Door.** A length of the Gallery's stone wall that slides. The chalked date beside the gauge is the tell.
2. **The Cut.** Forty metres the Null dug by hand to reach the tube, pick marks and all. Then the walls go smooth.
3. **The Flooded Length.** Warm, ankle-deep and clear, with pale mineral shelves. The rail runs on trestles.
4. **The Skylight.** The roof fell in once. A shaft of daylight, a cone of ash, and a view of nothing.
5. **The Passing Place.** A loop of rail, a spare trolley, a bench and a tin with biscuits in it.
6. **The Glass Bend.** Where the lava chilled fast. Black glass on every side, and your lamp in all of it.
7. **The Halt.** Buffers, a bell on a string, and Blackdamp's door.

**The trolley** seats two and is pumped by hand. A real one would need four or five minutes, so the ride shows the first stretch and
the last, and the lamp blows out for the middle. In text it's `use trolley`, with a line for each place you pass.

**Who gets through.** The Dam Door and the Halt open to anybody with 200 standing with the Null or with quest 6 done. From
then on `gps` knows the way. Everybody else sees a wall, unless they search for it and can force it.

⚠ No underground tunnel in the game is drawn in 3D yet: the Under has 121 rooms and all of them are text. The tube needs a
new kind of room, a rock tunnel with a curved roof that joins the next one with no seam. It's built as a general
feature (`flags.room.cave`), so the Under can use it later.

## What you can do there

**Gear.** Strake sells the seven Null items that already exist. The two strongest, the black box and the ghost key, stay on the
locked shelf until quest 10.

**Training.** The practice bench has a dead camera, a lock and an old servo arm bolted to it. You can run every
Nullcraft operation on them with no trace and no consequences, for a little skill up to a low cap.

**A bed.** Four bunks and lockers, free to anybody with the standing for the door. You can sleep and store things there.

**Breaking in.** Three ways: hack the Lookout's hatch, climb down the ladder behind the Mast House's steel door, or force the tube at either end.

- If you're caught, somebody pulls the breaker. The whole base goes black, and they know it by touch. Bring a light.
- The crew fight, and dying there is an ordinary death.
- Worth taking: the route papers from the Map Room, which the Ascendants buy for money and standing (one set at a time,
  redrawn each day), and whatever is in Strake's cage.
- Worth breaking: the steam plant. Shut it down and the cloak drops for ten minutes, for everybody to see.
- Any of it costs Null standing, and Penhale remembers.

## Quests 7 to 10

The shape comes from [systems-faction-arcs.md](../systems-faction-arcs.md): 7 to 9 cost somebody something, a rival makes you an offer at 7, and 10 can't be undone. These
are first ideas, and each can be done on foot.

| # | Quest | What happens |
|---|---|---|
| 7 | **The Long Way Round** | Threlfall takes you into the dam and opens a wall. You ride to Blackdamp, then carry a finished jammer to a Halcyon relay in Coldwater. An Ascendant engineer is waiting there. They tell you what else the relay carries, which is medical alarms, and offer you a job |
| 8 | **One Street** | Black out one street for ten minutes and write down what you see. Somebody was relying on the power. You find out who when you hand the notes in |
| 9 | **Struck Off** | One of the fifty-three wants to come off the list for the march. You carry that to Marsden. The number has to stay fifty-three, so you also carry the news to whoever goes instead |
| 10 | **The Dark Room** | The joining, below |

### Quest 10

Marsden reads out what you'll lose, item by item, from what you're actually carrying. You go away and come back. Then you
sit in the dark room, and it's done.

| You give up | How it goes | How it stays gone |
|---|---|---|
| Chrome | Taken out, as the Exodus Purifier does | No surgeon will fit you again |
| Backups | The stored copy is deleted | Nobody will sell you another |
| Mutations | Burned off, by the path chrome uses | Radiation and the Wildblood flask can't change you |
| Psionics | Ranks cleared | Nobody will teach you |
| The Long Watch's Mastery | Ranks cleared | Nobody will teach you |
| Another order's oath | Their quest line closes | That order counts you a traitor for good |

- **Dying doesn't change.** The vats still print you. The Null hate that, and none of them has an answer.
- **What you gain.** The locked shelf, `veil` with no cell to pay for, and nothing in your body for another Null to attack. The numbers get
  tuned once it can be played.
- **One rule in one place.** Today each path checks its own flag. This adds a single engine question, "is this path
  closed to this player?", that augments, backups, mutations, psionics and Mastery all ask. It's the riskiest piece of code in the plan.
- **Defecting** is the "renouncing" design in systems-faction-arcs.md, which isn't built. This builds it once, for every order to use later.

---

# Part 2: Deadband

## What's there now

Twelve buildings, each one tile with no room behind its door. Ten are bunched at the works (about 767 to 771, 973 to 977), the Gauge House is on the
dam's shoulder, and the Dry Run depot is out at the Roadhead. Below the dam is a
gravel yard of 120 tiles, nearly all empty. The dam is 16 tiles of plain wall. Seven people stand at their
posts all day and night, nothing is for sale and nobody has a bed.

## The look

The materials stay as they are: riveted plate, brass, stone for what was there first, stencil lettering, sodium
and oil light. The change is size, and that the whole town is visibly one machine.

**The dam** is the landmark, about 340 m long and about 32 m high.

- Two spillways running white, with spray that carries over the yard.
- A gauge twelve metres across on the face, and beside it a clock with its works showing, which tells the game's time.
- A crane on rails along the top, lamps along the crest, and small lit windows where the galleries run inside.
- You can walk in: the Gallery that's there now, an upper and a lower inspection gallery, and the gauge well. The Dam
  Door is in the Gallery.

**One shaft drives everything.** It comes out of the Turbine Hall and runs down the yard on trestles, with a belt off it to the
Forge, the Winding Shop, the Stores' hoist and the Washhouse. That movement is one effect for the whole yard, since
moving parts on every building would cost too much to draw.

**The empty yard fills up** with sealed works you walk between: pipes down from the dam, settling tanks, stacked stock, a rail crane, sheds. Every
lane, door and named tile stays open.

## The buildings

Every plot, name and tile id stays. Each building gets a new model and rooms fitted to it.

| Building | From outside | Inside |
|---|---|---|
| **The Tally** | A tall roofed board you can read from the dam, benches both sides | Stays open air. Threlfall's desk is under the roof |
| **The Turbine Hall** | Stone, in the toe of the dam, water boiling out below | Four wheels turning, covers off, the logbook on its lectern |
| **The Winding Shop** | Long and glazed, with coils hung in the windows | Benches down both sides, a motor half rewound |
| **The Forge** | Open front, a chimney, the hammer going | The hearth, the drop hammer, tongs in order of jaw |
| **The Stores** | Two floors with a hoist beam | A counter below, racks to the roof and the card index above |
| **The Surgery** | Small, scrubbed, a lamp over the door | The table and instruments, and Ockley's limb bench behind |
| **The Schoolroom** | A bell, and slates drying outside | The crates, the slate and the open clock |
| **The Sleepers** | Three floors of small windows | Two dormitories for the town, and visitors' bunks on the ground floor |
| **The Reckoning** | A small stone room with a light on late | The table, and every wall in figures |
| **The Gauge House** | A stone hut on the dam's shoulder | The float, the drum and the pen |
| **The Standpipe** | The column and trough, now in front of the Washhouse | |
| **The Dry Run** | The depot, redrawn to match | Its three rooms, redressed |
| **The Canteen** (new) | A long low roof, steam, a queue at noon | One hall, one long table, a kitchen you can cook in |
| **The Washhouse** (new) | Plate and tile, always steaming | Tubs and showers fed from the warm lake, and a drying room |

That's about 21 rooms with the dam's.

**Trade.** Padgett sells hand tools, parts and repair stock, and buys salvage at the region's own low price for it.
**Beds.** Visitors' bunks in the Sleepers rent through the ordinary `rent` command.
**Washing** cleans you, through the hygiene system that's already there.

## The thirteen

Threlfall, Cobbald, Machin, Ockley, Padgett, Grieve and Denholm keep who they are and what they say. They get a day: a
bed, a shift, meals in the Canteen, a wash, somewhere to go after. The six new people:

| Who | Where |
|---|---|
| **Fergus Mott** | The Forge |
| **Kezia Corrigall** | The Turbine Hall |
| **Jonah Aske** | The Winding Shop |
| **Piers Hallam** | The Canteen's kitchen |
| **Sunniva Skerrett** | The Washhouse and the Standpipe |
| **Judith Brearley** | The Dry Run |

**What the town does about Blackdamp.** Nobody lies about it. Ask, and they change the subject to something on the
board. Padgett's card index has a drawer with no label, the Canteen cooks eight more dinners than it serves, and Holloway collects them.

Quests 1 to 6 keep their steps and words. Six people and the steps of those quests point at the old tiles, so they move
indoors in the same change as the rooms.

---

# Building it

Blackdamp first, then Deadband. ◆ is where work stops until David has seen pictures and said yes.

| Phase | What gets built |
|---|---|
| **1. The look** | The Lookout's model and the Lower Gallery as a finished room, shown in the Modelshop. The rock material and the tunnel room kind start here ◆ |
| **2. Above ground** | The tiles and trail, the other models, the cloak and its hiding, the pad |
| **3. The rooms** | The rest of the fourteen, the four showpieces, sound |
| **4. The people** | The eight, their routines, the shop, the practice bench, the beds, breaking in |
| **5. The tube** | The seven places and the tunnel between, the Dam Door, the trolley |
| **6. The quests** | 7 to 9, then the closed-paths rule, defecting, and quest 10 |
| **7. Deadband's look** | The dam and the Forge, outside and in ◆ |
| **8. Deadband's outside** | The other buildings, the shaft, the yard |
| **9. Deadband's inside** | Every room, with quests 1 to 6 moved indoors |
| **10. Deadband's life** | The thirteen and their days, trade, beds, food, washing |

Phase 5 opens the door in the dam as it stands, and phase 7 redraws the dam round it.

### Phase 1 as built

| What | Where |
|------|-------|
| The Lookout | `bd_lookout` in [glass/models/blackdamp.js](../../client/game/js/panels/glass/models/blackdamp.js), in metres off one table of corner points, bound to the name The Lookout |
| A room cut in rock | `flags.room.cave`: the rock is [room-cave.js](../../client/shared/room-cave.js), its mesh [gl/room-cave.js](../../client/game/js/panels/gl/room-cave.js), its pictures [gl/room-rock-paint.js](../../client/game/js/panels/gl/room-rock-paint.js) |
| What the Null put in it | `flags.room.decor.works` and three pieces of furniture (`covers`, `fitbench`, `tractorseat`), all in [gl/room-works.js](../../client/game/js/panels/gl/room-works.js) |
| The rooms | [blackdamp-rooms.mjs](../../scripts/content/blackdamp-rooms.mjs) wrote a draft for the Modelshop in this phase, and since phase 3 writes them to `content/` |

See the gallery at `/room-lab.html?zone=zone_blackdamp_lower` on the Modelshop. 

The gallery has one thing the plan didn't: a split in its west wall with lava in it, behind bars somebody dries their
washing on. It's 7.2 m wide at its widest, not 6, so the bench and the repeater stand clear of the rails.

### Phase 2 as built

The three buildings are in the world. Their doors opened in phase 3. The pad works: with 200 standing with the Null, or quest 6
done, its switch box stores a hover car or a VTOL below and brings it back. Shutting down the steam plant to drop the cloak
came with the plant, in phase 3.

| What | Where |
|------|-------|
| The camp, the trail, the pad and their words | [blackdamp-ground.mjs](../../scripts/content/blackdamp-ground.mjs) writes all 77 content files. Edit it, never the files. Its region is `region_blackdamp`, which is on no map, and the open ground reads as the Cinder Flats so the header doesn't give the camp away |
| The Mast House and the Vent | `bd_mast_house` and `bd_vent`, beside the Lookout in [glass/models/blackdamp.js](../../client/game/js/panels/glass/models/blackdamp.js) |
| What's on the ground | [blackdamp-trail.js](../../client/shared/blackdamp-trail.js) is the table, for the tiles and for the prints, the cairn, the standing stones and the pinned cable [glass/camp-trail.js](../../client/game/js/panels/glass/camp-trail.js) draws |
| The cloak's sums | [cloak.js](../../client/shared/cloak.js), off `landforms[].camp` in `content/map/wildlands.json`. The server and the page both use it |
| The hiding | [plugins/cloak](../../plugins/cloak/README.md), through a new engine seam, [veil.js](../../server/engine/veil.js): every reader that lists places or sends a view asks it |
| The cloak in the picture | [glass/cloak.js](../../client/game/js/panels/glass/cloak.js) (the posts, and what shows in a tear) and [gl/cloak.js](../../client/game/js/panels/gl/cloak.js) (the shell) |
| The pad opening | [glass/ground-lift.js](../../client/game/js/panels/glass/ground-lift.js), on the city pads' clock. `flags.covert` makes its tile ordinary ground to every view |

Three things to know before changing it:

- Everything standing on the camp is built with its foot at height 0. The solids pass lifts it by the ground under it, so adding the
  ground's height again leaves it in the air.
- A solid is never faded by its alpha: the solids pass draws anything under 1 as glass, and a black post came out white. A post
  appears from the foot up as you get near.
- The page has the camp's three buildings from the bake, to show in a tear, because the server doesn't send them. So after moving a building,
  run `npm run wildlands:bake`. The cloak's own tests fail if the two differ.
- Ground beside a building is usually trodden to mud with puddles in it. The camp's is swept, so its buildings are left out of that rule (`SWEPT_ROUND`).
- Leaving the ring takes every building out of the picture at once, which GLASS took for a lost graphics context and covered with its last good frame for three seconds. It now does that only when the window has buildings in it (`GL_HOLD_BUILT` in `windshield.js`).

### Phase 3 as built

All fourteen rooms are content and can be walked. The Lookout's hatch and the Mast House's ladder door open for the Null's friends
(200 standing, or quest 6 done), and anybody else is told no by a pipe.

| What | Where |
|------|-------|
| The rooms, their pieces, doors, lights and words | [blackdamp-rooms.mjs](../../scripts/content/blackdamp-rooms.mjs) writes all 152 content files. Edit it, never the files, and run it before `blackdamp-ground.mjs` |
| What stands in them | [gl/room-wireless.js](../../client/game/js/panels/gl/room-wireless.js) (receivers, pens, the listening post, the cloak set), [gl/room-steam.js](../../client/game/js/panels/gl/room-steam.js) (engine, boiler, valve wall, the lava's screen), [gl/room-quarters.js](../../client/game/js/panels/gl/room-quarters.js) (mess, bunks, map table, cage, lockers) and [gl/room-wraith.js](../../client/game/js/panels/gl/room-wraith.js), all on [gl/works-kit.js](../../client/game/js/panels/gl/works-kit.js) |
| What moves | The engine, reels, pens, cloak set and lever: built by [gl/works-live.js](../../client/game/js/panels/gl/works-live.js), run by [works-live.js](../../client/game/js/panels/works-live.js) |
| What it sounds like | [works-sound.js](../../client/game/js/panels/works-sound.js). Each thing is heard from where it stands, and duller for every doorway between you and it |
| What works | [plugins/blackdamp](../../plugins/blackdamp/README.md): the way down, the red lever, the pens, the copper room, and what each room smells of and sounds like |
| Your craft under the pad | A new kind of vehicle stand, `aircraft_below`, in the flight plugin, for any room with `flags.under_pad` |

**The red lever.** `pull lever` in the Steam Plant stops the engine for six minutes. The lamps go out in every room, the pens
stop where they are, and the cloak comes down for anybody outside to see. Pulling it again starts it at once.

Where it differs from the plan above:

- The Hangar is on the west side, though the pad it's under is on the east of the camp. The rooms are a plan of their own and
  aren't drawn under the ground they're below, so nothing shows it.
- The Lava Window's screen is four panes with two gaps, so there's somewhere to feel the heat from.
- The ladder from the Listening Hall up to the Mast House is behind a steel door marked Ladder. The Mast House is a building of its
  own with its own street door, and a flight you can see is only drawn between rooms of one building.
- The Dark Room is sealed copper, the one thing the Null built with its cover on. [building-styles.md](../reference/building-styles.md) says so.

Six things to know before changing it:

- **A room's mesh goes to the graphics card one slice a frame.** The Listening Hall was 900,000 vertices and took longer to
  arrive than anybody would stand there. It's 600,000 now, and `scripts/gl/blackdamp-smoke.mjs` fails a room over 640,000. The sets
  above the first tier are cut coarser.
- **A lamp close to paper turns it white.** The mood's light falls off with the square of the distance, so the pens' and the
  map table's lamps are much weaker than they look.
- **A room with a mood sets its own exposure, and it stops at 14.** Past that the room comes out darker than its lamps say. The
  Listening Hall, the Upper Gallery and the Steam Plant were past it, so their lamps are turned up in one line of the script.
- **The page runs the engine by itself.** The server only says that it's stopped, and what the pens read. A page that has heard
  nothing (the Room Lab) runs the lot.
- **A power pen counts wired places only.** Most of Deadband and the Under has no generator, which reads as unpowered, so their
  pens drew a blackout that never ended. A place with less than a twentieth of it wired has no grid, and the board says so.
- **With the plant stopped the rooms go dark, and the lava lights what it can.** Any other room in the game with its lamps out is
  drawn flat and grey. One cut in rock (`flags.room.cave`) keeps only its lava's light (`dusk` in `room-interiors.js`).

Each phase ends with its pages checked in the browser, the full test run, and this document brought up to date.

## Traps found while planning

- **Placed tiles flatten the mountain.** Within 10 tiles of any placed tile the cone comes down to nothing, and the camp is
  about 4 tiles from the solid rock. Blackdamp's tiles need an exemption in `coneAt`'s distance, or they bite a hole in
  Mount Cinder. Re-bake with `npm run wildlands:bake`.
- **The trail's sides would be the edge of the world.** If its tiles belonged to Deadband, stepping off one would offer the
  crossing to the Reach. Blackdamp gets a region of its own with no entry in `content/map/voids.json`.
- **No roads in that region**, or the trucking system makes a highway to it.
- **Deadband has no generator, on purpose.** Blackdamp's belongs to its own region, so the town stays dark.
- **A sealed door breaks the Null's building rule**, that nothing of theirs is ever sealed. Blackdamp is the one exception, and
  [building-styles.md](../reference/building-styles.md) says so.
- **The baked world is a file in the browser** (`flightsim-world.json`). Somebody reading it could find the camp. The
  cloak hides it from play, not from that.
- **The texture page is nearly full.** New wall materials have to be measured in with the `atlasfit` check.
- **New code goes in new files**: `glass/models/blackdamp.js` and `glass/models/deadband.js`. Several sessions are working in the shared
  renderer, and the working tree has about 1,800 changed files.
- **The Null are fourth in [goals.md](../goals.md)'s order of work.** Starting this moves them up, so that page changes with phase 1.

## Not in this plan

- Buying cable-and-spring limbs.
- Driving the Wraith, or any mech.
- The march itself, and anything past quest 10.
- Bombing Blackdamp from the air.
