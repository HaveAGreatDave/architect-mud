# The Scarletwastes rebuilt, and a war party on every road

> **Status: built, 2026-12-29.** All five parts below. How the town looks and is made is in
> [scarletwastes.md](scarletwastes.md), the meshes are in [wildblood-column.md](wildblood-column.md) and
> the plugin's own reference is [its README](../../plugins/column/README.md). This doc keeps the reasons.

David's brief: make the Scarletwastes the best-looking place in the game, with a wall and a town that look like a
chaotic, terrifying Mad Max; upgrade the convoy, send it round the whole highway and make meeting it
matter. These are the answers that settled the loose ends:

| Question | Answer |
|---|---|
| How far inside does the terror go? | All the way. The buildings are a scrap nightmare inside the wall too. The people, their dialogue and the room text stay kind |
| The wall | Three to four storeys of stacked wrecks, with the living thorn grown through and binding it |
| Scale | The same 17 by 17 box and every existing room. Taller buildings, sealed shanties on the empty ground, one landmark seen across the region |
| Horror | Bones, cages, hooks and giant masks. No bodies. Since then: skulls that frighten instead of cartoon ones, and skeletons in the hanging cages |
| Convoy | A war party of nine |
| Meeting it | Toll or chase, boarding and robbery, being taken prisoner, and your standing decides which |
| Beating it | Yes, a vehicle at a time. Losses stay lost until it gets home |
| World effect | Radio warnings, dust and smoke seen from miles off, and dearer goods on a road it holds |

## What changes in the canon

**Terrifying outside, terrifying inside, and the people are still kind.** The old rule was that the
terror is on the approach and the inside is domestic. The look no longer splits that way: a player who
gets through the gate finds the same scrap and fire on the inside. What stays domestic is what people
do there. The stew, the rota, the school slate and the argument about the bucket are all still said,
in a place that looks like it should eat you. Nothing remarks on it.

Three rules don't move: **no lettering anywhere**, **fire is the only light** (the rigs' salvaged
headlamps are still the one exception), and **the machines under the Fleshery are never seen**.

**The column takes a toll now.** It was a shift and it still is: names against hours on the same
board. The road is theirs in the way the wall is, and somebody has to pay for the water. They'd sooner
be paid than fight. Nobody in it explains this.

## Part 1: the town (built 2026-12-29)

- **The wall** (`thornwall`, 62 tiles). Buses, trucks, tanks and aircraft skin stacked three or four
  storeys high, no two tiles alike, with black thorn climbing through every gap and over the top.
  Outward it leans, with spikes, chains and hanging cages. Inward it's the back of the same heap with
  a plank walk along it. It has to read as one continuous wall from the road and from the air.
- **Towers** at the four corners and either side of both gates, with a flame jet on each.
- **The gate** (`sw_gate`) becomes the thing on the poster: a jaw of girders under one enormous mask
  made of truck bonnets, with fire behind the eyes.
- **The sixteen buildings** keep their tiles, doors and rooms and are each redrawn out of one wreck or
  machine, so you can tell them apart by outline.
- **The landmark**: an airliner standing on its nose in the middle of the town, chained upright, the
  tail about twelve storeys up with a fire burning in it. Seen from the highway.
- **Shanties**: sealed scrap stacks on 60 to 90 of the empty tiles. Lanes, named tiles, tiles with
  anybody or anything on them, and every door's approach stay open, and every open tile stays reachable.
- **The approach and the open desert**: bone totems, gibbet cages and burning drums up the trophy
  road, wrecks half buried along the highway, and a sky and haze of the region's own.
- **The Cages** (`zone_thorn_cages`): one new room behind one new front, where the convoy's prisoners
  wake up. Six of the seven cages on its crane have a skeleton in them and the lowest is empty. So are
  the four in the room.

## Part 2: the war party (built)

Nine vehicles, class `column`. The id is the contact's `id`, and the variant picks the mesh. The table
is `VEHICLES` in [column-route.js](../../client/shared/column-route.js).

| id | variant | what it is | health | chase speed |
|---|---|---|---|---|
| `column_howl` | `howl` | the flagship: a bigger Howl under a crashed aircraft, plough, stacks, flame jets | 900 | never chases |
| `column_cart` | `cart` | the Slake cart, the water tanker | 500 | never chases |
| `column_drum` | `drum` | a flatbed wall of drums and horns with a flamethrower on the front | 400 | never chases |
| `column_hunter_1`, `_2` | `hunter` | spiked pursuit cars on truck axles; they ram | 220 | 100 mph |
| `column_pole_1`, `_2` | `pole` | trucks with riders on tall swaying poles; they board | 260 | 92 |
| `column_runner` | `runner` | the hound-runner and its cage | 120 | never chases |
| `column_bike` | `bike` | a scout bike | 100 | 118 |

They cruise at 60 mph. The chase speeds are set against the trucks you can buy: the Courier does 104 and
gets away, the other three top out between 82 and 96 and don't.

### What a contact carries

`vehicle.contacts` sends each one as it did, with these added:

| field | what |
|---|---|
| `mode` | `convoy`, `halt`, `chase`, `return` or `wreck` |
| `hullPct` | 0 to 100 |
| `flame` | true while its flame jets are lit: the Howl, the drum and any escort in a chase |
| `way` | on the Howl only, for the hounds: `{ s, v, stop, since, pts }`, the road for two tiles behind it and five in front as `[x, y]` points, where along them the Howl is, its speed in tiles a second, whether it's standing, and seconds since it last pulled away |
| `far` | 1 on the Howl alone when it's past the seat's range and inside 70 tiles: draw its smoke and dust, not the rig |

A wreck stays where it stopped, burning, until the column is home.

## Part 3: the road (built)

The six roads, driven as one tour from the Deadleg: Coldwater, Deadwater, the Reach, Coldwater, the
Reach, home, Terminus, home. The Coldwater to Reach road is driven twice because no tour covers all
six without repeating one, and it's the shortest. That's 1,154 tiles and 57 minutes, stops included,
in the week it was measured.

- **It uses the real road.** [roadnet.js](../../plugins/trucking/roadnet.js) already holds this week's
  roads for everybody, so the tour is those routes joined end to end, reversed where they're driven
  the other way. A new week's roads are picked up at the next yard stop.
- **It never goes into a city.** It stops on the road outside and turns round on the open ground there.
- **Where it is lives in RAM.** The clock sets where it starts after a restart. After that it's a
  distance along the tour that stops while it's dealing with somebody.

## Part 4: meeting it (built)

1. **It sees you** within nine tiles, out on the void highway, in a truck, a racer or on foot.
2. **Your standing decides.** Wildblood friends get a raised hand, and can ride along from one stop to
   the next. The Long Watch's and the Ascendants' own are attacked with no offer. Anybody else is
   hailed.
3. **The toll** is a share of what the load is worth, or a flat sum with no load. The column keeps coming
   until the Howl is beside you, and you always get fifteen seconds after that. `toll pay` or `toll cargo`
   settles it until the column is next home. Refuse, run, or say nothing, and the escorts come.
   The line drives round anything standing in the road, and passing it in your own lane is never a ram.
4. **The chase.** Escorts break off, catch up and ram. Ramming goes through the truck's own damage, and
   takes half of it at most. You get away by staying fourteen tiles clear for eight seconds, by reaching
   a region, by lasting two minutes, or by wrecking what's chasing you.
5. **Boarding.** Stop, and the pole crew pull you out of the cab and have 25 seconds to empty the
   trailer. One of them goes for you while the rest carry. Hit any of them and they all do. Beat them
   first and you keep the load. Your truck stays in the room it stopped in.
6. **Losing** wakes you in the Cages, not dead. Talk your way out, pay, break out, or wait six minutes.

⚠ **Everybody comes out on the road outside the North Gate**, whichever way they got out. The gate only
opens to people the town has let in, so a prisoner let go inside the wall could never leave. The column
stops there on its tour, and being let go comes with one ride on it.

## Part 5: hurting it, and what the world feels (built)

- Your own bumper, aircraft guns, missiles and bombs, and gunfire on foot all take a vehicle's health.
- A wreck can be stripped once by each person who hurt it, and it costs Wildblood standing.
- The column repairs in the yard. Until then what's gone is gone, and a column with no Howl goes home.
- Truckers on the CB say which road it's on. A road it holds makes what's made at one end a quarter
  dearer at the other, and pays a quarter more to whoever runs it.

## Limits

- Nothing stored but standing, cargo, credits and truck damage, which already have a home. No new
  tables or columns.
- The tick stops when nobody is online, asks the database nothing, and steers escorts only while there's a chase.
- Buildings go into the GLASS Lite bake, so after changing one run `shapes:bake`, then `lite:bake`, then
  `node scripts/map/plan-bake.mjs`, one at a time because they write the same files, and
  `node scripts/content/thornwarren-rebuild.mjs --write` after changing the town's plan.
- The meshes ship to every 3-D seat. Six files, 700 KB before compression at most.
