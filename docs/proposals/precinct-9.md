# Precinct 9: the cell block

**Status: built, all five phases (2026-12-26): the Block, its cells and doors, people being locked up and let out, the arrival, the three regulars, the officer's round, the slate, time off for cleaning, the lobby and bullpen upstairs, scratching on the cell walls, and the way out through the grate. Section 1 describes the basement before it.**

Precinct 9 stands at 923,911 on Kessler Street. The jail is its basement, and [systems-jail.md](../systems-jail.md)
is the doc for how a sentence works today. This plan makes that basement a prison worth being locked in.

It's a good next room for one reason: nobody else in the game is made to stay in a room. A sentence is six
minutes a star at the default settings, so a five-star arrest is half an hour in the basement. That's longer than
most players spend looking at any other room, and today there's almost nothing down there to look at or do.

## 1. What was there before

Six rooms on `map_int_mq_precinct`, all with a `flags.room`, all joined up and all walkable. The building check
(`node scripts/content/building-stage.mjs map_int_mq_precinct`) finds no problems. They were laid out by
`scripts/content/precinct-rooms.mjs`, which is the file to edit, never the JSON.

| Room | Size | In it |
|---|---|---|
| Lobby | 5.6 x 5.2 m | duty desk, bench, card machine, a wall screen that says WANTED |
| Bullpen | 4 x 10.2 m | desks, corkboard, filing cabinets |
| Electrical room | 2.2 x 4.2 m | breakers |
| Holding | 7 x 5.6 m | two cages, a cot, a bench, the stair up |
| The Pit | 7 x 6.2 m | weight bench, pull-up frame |
| Wash Block | 7 x 2.6 m | showers, sink, toilet |

The jail itself works: booking, the fine, confiscation, the jumpsuit, the sentence clock, release and the
detention lock on the stair. What's wrong is the place:

| Problem | Why |
|---|---|
| You can't get to the bed | The cot and the bench are inside the cages, and a cage door is always drawn shut and always solid (`cellsOf` in `client/shared/room-layout.js`). Tested on the walk grid: no way to the cot, and the bench stops you a metre short. With the cages taken out, both can be reached. Typing `lie` still works |
| The vat you're reprinted in isn't drawn | `furn_precinct_clone_vat` has no `flags.look`. Nor has the charge sheet |
| You don't wake in it | `handlePlayerDeath` only plays the vat arrival when nothing has taken over the respawn, and jail takes it over. So a jailed player never gets the `vat.emerging` cue |
| Nobody else is in jail | The only people are the three detention officers, and they stay upstairs |
| There's little to do | Lift, wash, sleep, and type `sentence` |

## 2. The idea

**You wake up in a vat at the end of a row of cells, looking down the whole length of it through the glass.**

Six barred doors run away from you down one side of a long low room. There's a strip of daylight across the floor
from each cell's window, people in some of the cells, and an officer walking toward you with your charge
sheet. Then the vat drains, and you're in orange.

It uses the one thing this jail has that no other would: it prints its prisoners. Everything else in the room is
there to be found over the next half hour.

It should feel worn, cold and slightly ridiculous. The precinct is broke, the paperwork is wrong, and
the officers aren't cruel, only busy.

## 3. The plan of the basement

The building's walls are 15.1 m square and the rooms use only the south side of the basement. The north side is
empty, room for 14.4 by 5.9 m, so the cell block fits inside the building as it stands. The GLASS model, the map and the
Lite bake don't change.

North is up. East is Kessler Street.

```
  +------+------+------+------+------+------+
  |  6   |  5   |  4   |  3   |  2   |  1   |   six cells, 2.4 x 2.6 m, a barred window high in each
  +-    -+-    -+-    -+-====-+-====-+-====-+
  |VAT >                                    |   the Block, 14.4 x 5.9 m: a gangway 3.3 m wide
  |                   [roll]                |
  +-----------------+--    ---------+-------+
  |                 |               |       |
  |     The Pit          Holding       Wash |
  |                 |    (stair)    | Block |
  +-----------------+---------------+-------+
```

`====` is a cell door shut on somebody. The doors of 4, 5 and 6 stand open.

| | Building metres (x east, y north) | In the room's own frame (face 90) |
|---|---|---|
| The Block | x -7.2 to 7.2, y 1.3 to 7.2 | `w` 5.9, `d` 14.4, `h` 3.2, `doors: { south: 0.5 }` |
| The cells | y 4.6 to 7.2 | u -2.95 to -0.35, six of 2.4 m along v |
| The vat | the west end of the gangway, facing east | v about 13.6, u about 1.3 |
| Way to Holding | south wall, just past the stair | Holding gets `doors.north: -1.2` and loses its north cage |

One new zone, `zone_mq_precinct_block`, north of Holding, with `cell_block` and `allow_sleep`. It becomes the
plugin's `CELL_ZONE`, and Holding takes the `cell_block` flag instead.

This was laid out in memory against the precinct's real rooms with the building planner, and it finds no clash. A
walker gets from the vat to cells 5 and 6 and to the way out, and can't get into a shut cell. The block can't be
wider than 5.9 m: at 6.2 its north wall comes 20 cm out through the building's. The walk through Holding, from the stair to
the new doorway, hadn't been tested when this was written, and nor had any of it been drawn. Both have been since.

## 4. The rooms

**The Block.** Gloss paint in two bands, bone over police navy, chipped back through older coats at hand height.
Numbers stencilled over the doors, 1 to 6. A cold strip light down the gangway with one tube failing, and one
caged lamp in each cell. A yellow line on the floor you're told to stand behind. A drain down the middle. The
bars are the thing you look at, so they get the detail: a rail at waist height worn to bare steel, a lock box, a food
hatch, and a door that hangs on a track.

**A cell.** A steel bunk with two beds, a toilet with a sink built into its top, a shelf, a blanket, and
what the last person scratched into the wall. Cells 1 to 3 are lived in and look it. 5 and 6
are for players and have only what the precinct issues.

**Holding.** The north cage goes, since the way to the Block is through that wall. The south cage stays as the tank for people
nobody has booked yet. With the vat gone next door it becomes the desk where you're processed: a height chart
on the wall, a camera on a pole, a box of paper slippers.

**The Pit and the Wash Block.** They stay as they are, with the new paint and drains to match.

**Upstairs, a small pass.** The lobby's text promises bulletproof glass and there's none drawn, so the desk gets a screen.
The bullpen gets a District 9 Goons corner: the hockey club is cops out of Precinct 9
([systems-broadcast.md](../systems-broadcast.md)), so there's a team photo, a pennant and a set tuned to the games.

## 5. Who's down there

Three prisoners to start, each with their own lines (`flags.parley`), and cell 4 empty. Names get chosen when
they're written, since they have to be unique.

| Cell | Who | What they're for |
|---|---|---|
| 1 | A man whose file was lost. His sentence is over, but the lock reads the record and there isn't one, so it won't open for him | He explains the lock to you, because he's the one person who understands it. His file is a quest |
| 2 | A woman who gets arrested on purpose when it's cold | Tells you how everything works: the showers, the roll, which officer is on |
| 3 | A dealer doing a short stretch | Trades in small things. She knows about the drain |
| 4 | Empty, its door open | |

**People come and go.** Every so often an officer brings somebody in: an ordinary local, picked up for something
small. They're walked down the gangway, a cell door slides back, they go in and it shuts. They stay a while, say
the odd thing, and get let out to go home. It happens more often while a player is inside, so somebody serving
half an hour sees a few. Somebody a patrol hauls off the street ([specter-patrols.md](specter-patrols.md)) goes
into the same cells. They take the shut cells and the spare beds in them, never 4, 5 or 6, so a door never closes
on a player.

Who can be picked: a local with a home in Coldwater, who isn't at work, asleep, in a room with a player, running a
shop, on air, on a team, or named in a quest. The jail plugin owns everybody locked up, players and NPCs, and the
patrol plugin hands its people over to it.

The officer on duty walks the gangway every few minutes, looks into each cell and goes back up. That's one more
move in the shift code that already swaps the three of them between the lobby and the bullpen.

## 6. Doing time

- **The roll.** A slate by the way in lists everyone inside: name, charge and time left, counting down. It's fed by
  the jail plugin's own list in memory through `room.boards`, the way the Lucky Bastard's odds board is, so it costs no
  query. The list needs each prisoner's name and charge added to it. `sentence` still prints yours.
- **Work it off.** Cleaning the block takes time off your sentence, using the `clean` verb and the floor's own
  stains. There's a limit of a third of the sentence, so a five-star stretch is still twenty minutes.
- **Lift, wash, sleep, talk.** All there already but the talking, and all reachable once the doors open.
- **Leave your mark.** A `scratch` verb puts one short line on your cell's wall, and it stays for the next person.
  The oldest goes when the wall is full. It's public text, so guests can't use it and staff can wipe it.

Everything is a typed verb first. A text player gets the same vat, the same roll and the same people in words.

## 7. Getting out early

Jail has no way out by design: the hackable door was closed in July 2026 so that only the police could open it. The code for an escape
is still there. If you turn up anywhere outside the block, your held gear and cash are forfeit and your stars
come back.

There's now a real place for a way out to go. The Drain Junction under Kessler Street (`zone_under_923_911`) is on
the same level as the Wash Block, right against its east wall, and has no exit on that side. The Wash Block already
has a trench drain running that way.

- **The grate** in the Wash Block takes a tool you had to get from somebody, and several minutes of work while the
  officer isn't on the gangway. Being caught at it adds time.
- **You come out in the sewer** in an orange jumpsuit, wanted, with none of your things.
- **It works from the other side too.** Friends can come up the sewer and open it for you, which is the version
  people will tell each other about.

A second way is there for later. The tile behind the Pit is the old bank's site, and its text already says the vault
under it was emptied and filled with rubble.

## 8. What has to be built

| Piece | Today | Needed |
|---|---|---|
| Cage doors | Always shut and solid | An `open` door in `decor.cells`: the leaf slid back on its track and the gap walkable. Generic, so any lock-up can use it |
| Walls between cells | `flags.room.walls` draws and blocks them | Nothing |
| The bunk, the toilet with a sink, the height chart, the slate | A slab bench and separate pieces | Four new forms, the bunk with two beds to lie on |
| The vat | The clone facility's release vat, 2.9 m tall | Stand it under a 3.2 m ceiling and check the arrival, which was made for the tall Vat Hall |
| Waking in it | Not sent for a jailed player | Built: `plugins/jail/arrival.js` sends `vat.emerging` itself. The gantry is 3.6 m tall and the Block is 3.2, so there isn't one: the officer throws you the jumpsuit |
| The officer's round, the roll, time off for cleaning | None | Changes to `plugins/jail` |
| The grate | None | Built: `plugins/jail/grate.js`, and the escape code as it was (section 8d) |

Two things to check before relying on them:

- **Shadows of the bars across the floor.** They'd make this room, but `INTERIOR_LIGHT` has no setting for a
  room's own lamps casting shadows. If they can't, the daylight from the windows has to do the work.
- **What a jailed player is wearing.** Settled in phase 2. Somebody who died wanted used to get a vat suit as well as the
  jumpsuit. Jail sets `skipOutfit` now and puts on the jumpsuit, underwear and shoes itself.

## 8a. The arrival, as built

Somebody who died wanted wakes in the vat, already in the fluid (the cycle starts at its `tube` beat, 7.4 s in, since the
hose above comes through this room's ceiling). With no gantry there's no shot from outside, so it's their own eyes the whole way.

| From the wake | What happens |
|---|---|
| 0 s | In the fluid, looking down the gangway through the glass |
| about 5 s | The officer comes in from Holding and walks up to the vat |
| 8.6 s | The fluid has gone and the glass slides round |
| 9.2 and 11.6 s | He says you're out, and where you are |
| 16.6 s | He throws the jumpsuit. It lands at 18.3 s and you're in it by 19 s |
| 21.3 s | You're out of the vat and he holds out the charge sheet. The booking record opens a second or two later |
| 26 s | He says which cells are free, then goes back up. Somebody in a cell may ask you something |

The gaps are set by how long his lines take to say aloud, so they move by a second or so. Till he's gone, small talk is held off
(`holdBanterZone`) and nobody else is brought through: somebody hauled in during it waits in Holding (`hushTill`, lockup.js).

Somebody taken alive has no vat: they're stood on the gangway in the jumpsuit and he walks up with the sheet. The vat takes one
body at a time, so a second death inside about 25 s wakes on the gangway too. With no officer free, the jumpsuit is on a hook
and the sheet is on the bars.

## 8b. The regulars, the round and the slate, as built

**The three.** Each has a cell with their name on it in `flags.lockup` (`cells[].regular`), a bed of their own that
nobody else is given, and no release time.

| Cell | Who | What they do |
|---|---|---|
| 1 | Clive Hadley, in over an unpaid water bill | Explains the lock. His sentence ended, but his file was lost, so the door won't open for him. The quest "Filed Under W" finds the file in the bullpen and takes it to Philomena Stocks, on records in the lobby. She stamps it, which makes him officially a prisoner, due out in six to eight weeks. He's delighted, and he stays |
| 2 | Brenda Farrell | Gets herself arrested when it's cold. Tells you about the officers, the slate, the mop and the time off |
| 3 | Jodie Nowak, a dealer | Sells cigarettes, a ration and soap. You've no money inside, so it goes on your fine (`BUY_ON_FINE`), up to 200 credits a stay |

**The round.** Every 5 to 9 minutes with a player in the Block, and within about three minutes of one coming in, the officer on duty
comes down from upstairs, stops at each cell, says something to somebody, and tells you if the floor's dirty. Then he chalks
the slate up again and goes back.

**The slate.** On the wall across from cell 4. It lists the cell, the name, the charge and the time left for everybody in the cells and
every player doing time. `read slate` or examining it prints the same rows as text. It has room for eight lines, then
says how many more there are.

**Cleaning.** The floor gets dirty while there's a player to see it, one mark every minute or two and four at the most, painted
on the floor you walk on. There's a mop and bucket by the way in. A mark cleaned takes one base minute off, and never more than a
third of the whole sentence, counted from the day it started. The limit is worked out inside the one `UPDATE`, so twenty
cleans at once can't get past it. Showing dirt on the floor works in every room in the game, not just this one.

**Two bugs found in the way you're let out, and fixed.** Release used to delete everything a prisoner had on them but the
jumpsuit, which took their quest items, whatever they'd palmed, and anything they'd got inside. Now it takes back only the
issue. And a bag came back from the desk with a new id, so what was in it was lost to it; now it keeps its own.

## 8c. Upstairs, and the cell walls, as built

**The lobby.** The duty desk is a steel counter with armoured glass over it, a tray under the glass, a plate to speak through and a fees list
taped to it (`look.notice` on the row). Whoever's on duty stands behind it (`flags.stand` on each officer). The floor behind the desk and
the stair is the staff's (`flags.room.staff`), so the lobby's visitors don't wait there. The desk can't come further north: the
stair's rail ends 34 cm from it and the landing has to stay clear. The bench moved to the front wall, where it faces the WANTED screen,
and the card machine to the south wall.

**The bullpen.** Four desks from four decades pushed together, the gang board with its red string on the wall by them, and the far end given to the District 9 Goons: a
sofa, a television kept on KSAB, the club's banner, and a team photograph with a stick hung under it. The photograph and the banner get the
club's colours and crest from `flags.club_banner`, like any other club piece.

**Holding.** Opposite the cage are a height chart, the camera pointed at it and a box of paper slippers. The Pit and the Wash Block weren't changed.

**The cell walls.** `scratch <words>` puts one line, 40 characters at the most, into the paint of the open cell you're in. A wall holds eight, over three that were
always there. You get one line a wall, so a second goes over your first, and on a full wall the oldest goes. See
[systems-jail.md](../systems-jail.md#the-cell-walls).

**Which cell you're in.** The server only learns where you stand in a room when the view tells it, and nothing had since the Room Stage was
deleted on 2026-12-08. The walking view now sends it whenever you stop (`owSettle` in `freelook-view.js`), in every room. That also puts other
players in a room where they're really standing.

The shapes are `gl/room-station.js` and what's printed, pinned or scratched on them is `panels/room-papers.js`. Neither
knows about the precinct, so another station or office can use them.

## 8d. The grate, as built

It's at the foot of the Wash Block's wall, past the last shower, and the other side of it is the Drain Junction under
Kessler Street. Both are a furniture row with `flags.drain_grate`; the code is `plugins/jail/grate.js`.

- **The tool** is anything tagged `screw_tool`. Jodie sells a filed-down spoon for ₵90 on your fine, and the
  chemist's sells a screwdriver to anybody coming the other way.
- **The work** is `unscrew`, or F on the grate: four screws at 40 seconds each for one person, less with more hands,
  from either side or both. Stop, and the loose screws go back in, so nobody walking past sees it and what you've done keeps.
- **The officer** looks in on his way to the round. Boots on the stair come first, about nine seconds before he does.
  Caught, you lose the tool and get longer.
- **Off the wall**, it stays off until an officer sees it, so other people can follow. `crawl` goes through.
- **Out** is a jailbreak: your stars are back, and everything the desk held goes into evidence. A debt follows you.
  Nobody knows where the drain comes out until somebody has looked, so the police set off a minute later than usual.
- **In** from the sewer is only a visit. An officer who finds a visitor leaves them alone, unless they're wanted or
  they've been helping with the grate: then they're locked up too.

It's RAM only: a restart puts the grate back on the wall.

## 9. The order

| Phase | What | Checked by |
|---|---|---|
| 1 (built) | The Block as a room: the zone and its text, the cells, doors that open, bunks you can reach, the paint and light, and people being brought in and let out | `building-stage.mjs`, a walk test that reaches every bed, the Room Lab |
| 2 (built) | The arrival: the vat, the wake, the officer and the charge sheet | A real arrest on the local server, once by dying and once by being taken alive |
| 3 (built) | The regulars and the roll: three prisoners, the round, the slate, time off for cleaning | The jail regress, with a check that work can't pass its limit |
| 4 (built) | Upstairs, and `scratch` | The jail regress, and both rooms and a scratched wall looked at in the Room Lab and on the local server |
| 5 | The grate | Regress: out through it is an escape, in through it isn't |

Phases 1 and 2 are the part people will see first, and are worth shipping without the rest. After phase 1,
[systems-jail.md](../systems-jail.md) gets the new room and the new `CELL_ZONE`.

## 10. Decided (2026-12-25)

| Question | Answer | What was turned down |
|---|---|---|
| How big? | The basement, as drawn above. Nothing outside changes and the sewer is on the same level | A three-tier cell hall in the empty upper floors: about 8 m of open height with galleries round it. A bigger sight, but walking on tiers inside one room is new work, and it's nowhere near the drain |
| Is there a way out? | Yes, the grate, in phase 5. It costs you everything the desk is holding | Leave jail with no way out, as it is |
| Does work shorten a sentence? | Yes, by up to a third | A sentence is a sentence |

## 11. Not in this plan

- **Robbing the evidence room.** Everything confiscated from players is in one table with no way to get it back.
  Shelves of other people's real things would be a good heist, but it needs its own plan.
- **Paying someone's bail**, and passing things through the bars. Both move value between players, so both have to go
  through `linkedRefusal` ([systems-alts.md](../systems-alts.md)). `bail` is already the flight plugin's verb.
- **Lights out.** Cell doors that lock at night would have to bind text players as well, so they'd need a real lock per cell.
- **The camera wall in the bullpen**, which is phase 2 of [specter-patrols.md](specter-patrols.md).
