# Kitchen modules

**Status:** phase 1 built (the units as items, a run found by `joinRuns` in `room-layout.js` and drawn with one worktop by `room-mesh.js`'s `module` case); phases 2 to 5 are design.

Built so far: five items (`item_furn_kitchen_unit_30`, `_45`, `_60`, `_60_butcher`, `_90`), each `flags.look` `{ arche: 'surface', form: 'module', dims, top, front }`. A run takes the first worktop any of its units names. There's no `sinkbase`, `hobbase`, `cornerbase`, `tall`, `wallunit`, `endpanel` or `gap` yet: phase 1 is the plain base unit at four widths.

Kitchen cabinets as pieces you put in a room one at a time, which snap together into a run with one worktop. A sink or a hob goes into a unit's top rather than standing beside it, and a freestanding cooker lines up with the units either side.

## What's there now

- A studio's kitchen is drawn whole by `drawKitchen` (`gl/room-mesh.js`) from `flags.room.kitchen`. You can't move or add a unit.
- Loose pieces with the `sink`, `hob`, `cold` and `cabinet` archetypes, and a `surface` with the `counter` form, already count as a run (`isRun` in `client/shared/room-layout.js`). They may stand flush against each other, where other pieces keep a gap.
- A piece in the studio's run is stretched to the run's depth so its front lines up (`layRows`, around "built to the run's depth").
- `spot.on` puts a piece on a worktop (`counterBase`, `{ on, x }`). A kettle or a microwave uses it today.

So the parts exist. What's missing is a unit that knows it's a module, a worktop that spans the run, and a sink that sits in the top instead of on it.

## The modules

Every module is 0.6 m deep and 0.92 m to the top of the worktop, the same as `STUDIO.top`. Widths are on a 0.15 m step so any two runs of the same length can swap.

| form | width | what it is |
|---|---|---|
| `base` | 0.3, 0.45, 0.6, 0.9 | doors or drawers under the worktop |
| `sinkbase` | 0.6, 0.9 | a base with no drawers, a sink's home |
| `hobbase` | 0.6, 0.9 | a base with an oven or drawers, a hob's home |
| `cornerbase` | 0.9 x 0.9 | turns the run round an inside corner |
| `tall` | 0.6 | floor to 2.1 m: larder, or a housing for a fridge or ovens |
| `wallunit` | 0.3 to 0.9 | hung at 1.45 m over a base |
| `endpanel` | 0.02 | finishes the open end of a run |
| `gap` | 0.6, 0.9 | an empty slot a freestanding cooker or fridge stands in |

Each is an ordinary furniture item with `flags.kitchen_module: '<form>'`, so the shops, the catalog and `arrange` take them with nothing new. A unit's finish (front colour, handle, worktop) is `flags.kitchen` with the same keys as `kitchenOf`: `front`, `top`, `grade`. A run takes the worktop of its first unit unless a unit says otherwise.

## Snapping

In the arrange mode (`client/game/js/panels/room-arrange.js`) a module being dragged snaps, in this order:

1. its back to the nearest wall, if it's within 0.3 m of one;
2. its side to a neighbouring module's side on the same wall, if within 0.15 m, so the two touch;
3. failing a neighbour, its edge to the wall's end or to a 0.15 m step along the wall.

A corner base snaps into an inside corner and joins a run on each wall. A wall unit snaps over a base unit's width. The snap is the client's; the server still checks the result with `spotFits`, which already lets run pieces touch.

## The run

A run is the modules on one wall whose sides touch, found when the room is laid (`layRows`). It's a group of pieces, not a new row: nothing is stored about it, so taking a unit out splits the run in two.

- One worktop is drawn over the whole run, end to end, with a front edge and an upstand at the wall. The units draw their carcass and fronts only.
- An `endpanel`, or the run's last unit when there isn't one, closes the open end.
- A `gap` has no carcass and no worktop. The worktop stops either side of it.

## A sink or hob in a unit

A sink or hob placed on a `sinkbase` or `hobbase` is `spot: { on: <unit id> }` with no `x`. It's centred on the unit and marked inset.

- Its rise is the worktop's height, less its own body: a sink drops its basin into the top, a hob sits flush with it.
- The run's worktop is drawn with a hole the size of the sink or hob's top. `room-mesh.js` already cuts holes this way (the ring hole near "the hole is the ring and nothing else").
- A sink on a sink base is still the `sink` archetype, so `water_source` and washing up work as they do now. A hob is still `hob`, so cooking finds it.
- Moving the unit moves what's in it. Taking the unit out puts the sink or hob back on the floor in front of the run, as a piece on a removed worktop does now.

A sink or hob may also go on a plain `base` that's as wide as it is. A `sinkbase` is just the one the arrange mode offers first.

## A cooker that lines up

A freestanding range or fridge put in a `gap`, or snapped between two units, takes the run's line:

- its front is brought level with the units' fronts, as the studio's run does now (`where.d` stretched to the run's depth);
- a range's top is set to the worktop's height, so the hob is level with the counter either side;
- the worktop either side stops at the cooker's sides, with no lip over it.

## Where the code goes

| part | file |
|---|---|
| the forms, their dims and archetypes | `client/shared/room-layout.js` (`FORM_DIMS`, `formOf`) |
| finding runs, inset rise, cooker alignment | `client/shared/room-layout.js` (`layRows`) |
| snapping while dragging | `client/game/js/panels/room-arrange.js` |
| carcass, fronts, one worktop per run, the hole | `client/game/js/panels/gl/room-mesh.js`, `room-fittings.js` |
| the items | `content/items/` |
| checks | `plugins/roomstage/regress.js`: a run of three gets one worktop, an inset sink still washes, a cooker in a gap is level |

It's all ROOM and content. No new verb and no schema change.

## Phases

1. The modules as items, and the run drawn as one worktop.
2. Snapping in the arrange mode.
3. Sinks and hobs inset, with the hole in the worktop.
4. Cookers and fridges lining up in a gap; wall units.
5. The studio's built-in kitchen redrawn as modules, so an owner can refit it.
