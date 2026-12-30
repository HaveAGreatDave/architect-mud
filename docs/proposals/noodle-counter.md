# Nico's Noodle Bar *(as built)*

**Status: BUILT.** Nico's at 917,908 on Marrow Street, redrawn from a picture David made of it: seats on
the pavement, plants, signs and two sooty floors above. One GLASS arm and the facade tile's prose. The
rooms, the keeper and the map icon didn't change.

Built 2026-12-29.

## 1. What's on it

The `noodle_counter` arm in [noodle-counter.js](../../client/game/js/panels/glass/models/noodle-counter.js),
bound to the shop by name in `NAMED_MODELS`:

- **The counter**, 10 m of it, open to the street under navy and cream curtains, with a lit kitchen behind:
  two shelves of bottles, a steel bench and three round lamps. Nine stools, the number the counter indoors
  has worn patches for. Bowls, chopsticks, sauce bottles and menu cards along the top.
- **The name** in orange tube on a dark board over the awning, lit at every hour. It's the tile's own name.
- **The blade** at the west end, a bowl in tube over RAMEN and NOODLES. It never repeats the name.
- **The awning**, red sheet, with a string of caged bulbs and four paper lanterns along it.
- **On the pavement**: a chalk board, crates of empties, planters, a litter bin, bollards and a cable pole.
- **By the door**: eight plates of rusted steel, and a post with notes pinned on it.
- **Upstairs**: a fire escape with pots on the rails, a condenser and its cables, a window box of ivy and a
  cooler in a window.
- **The roof**: a water tank, the kitchen's flue, a chiller and the stair head.
- **The lane side**: an old painted bowl on the brick, the extract duct, the staff door and the bins.

## 2. Things to know before changing it

- **It's in metres**, measured from the tile's centre, never in `fh` or `h`.
- **The awning's lip stays under 2.95 m.** Higher, and it cuts the feet off the name for somebody on the far
  kerb. Nothing on the string of lights hangs under 2 m.
- **The cable pole stands where a street crossing ties on.** `wireLedge` in `windshield.js` ends its cables on
  the plot line, and this wall is 3.4 m behind it. If the roof's height changes, the cables move and the
  pole's crossarms have to follow.
- **The mass and the picture are two drawings.** `mass` is what collision, the distance LOD and the shadows
  read. Move a wall in one and move it in the other.
- **It's the dearest arm in the city** at about 5,860 faces, just under the old worst. Take something off
  before adding anything.
- The model it replaced is still in `content/building_models/nicosnoodlebar.json`, bound to nothing. Give it
  the name back in `bind` and it wins over the arm.

## 3. What isn't built

The counter room (`zone_broth_counter`) has no `flags.room`, so it's text and not a room you walk. The stools
outside are part of the building's model, and you can't sit on them.
