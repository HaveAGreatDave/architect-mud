# Stored buildings

A stored building has a complete interior and a GLASS model in `content/` but no world tile. Its
rooms exist and its NPCs exist, but there's no way in. Nothing gets deleted, so you can put one back
without rebuilding it.

## The register

Every building that's stored, so they can be looked at again and either re-sited or retired. Add a
row whenever one comes off the map, and take it out when one goes back.

| Building | Trade | Stood at | Stored | Where it is now | Why |
|---|---|---|---|---|---|
| Lather & Lye | barber and bathhouse | 917,908 Marrow Street | 2026-10-08 | rooms only, no tile | gave its plot to Nico's Noodle Bar |
| Vetch Green | green, three tiles | 895 to 897,912 | 2026-10-18 | holding map 1 to 3,2 | the Hughson Coliseum |
| Skeleton Crew | locksmith | 898,905 | 2026-10-18 | holding map 1,5 | out of place by the Glasshouse towers |
| Corner the Market | grocer | 897,907 | 2026-10-18 | holding map 5,5 | out of place by the Glasshouse towers |
| Florist Gump | florist | 909,914 Meltwater Row | 2026-10-18 | holding map 1,7 | Midway Parks Cinema took its plot |
| Rod Almighty | fishing tackle | 908,914 Meltwater Row | 2026-10-18 | holding map 3,7 | taken out for now |
| Loafing Around | bakery | 907,914 Meltwater Row | 2026-10-18 | holding map 5,7 | taken out for now |
| Just My Type | jobbing printer | 913,911 Foundry Way | 2026-10-18 | holding map 1,9 | the Media Lot's gate court |
| Wrap Party | pub | 915,911 Foundry Way | 2026-10-18 | holding map 3,9 | the Media Lot's car park |
| The Deadline | press bar | 912,910 Marrow Street | 2026-10-19 | holding map 5,9 | the Media Lot closed its block; the tile is the backlot |
| Fine Print | bookshop | 903,908 | 2026-12-06 | rooms only, no door | closed by David |
| Slag & Wares | junk shop | 900,903 | 2026-12-06 | rooms only, no door | closed by David |
| Grind House | bladesmith | 912,913 Foundry Way | 2026-10-18 | holding map 7,7 | taken out for now; its film shows at Midway Parks |
| 3, 5 and 7 Sorrel Way, and 19 Hughson Way | Halcyon glass and a sealed tower | 892, 893, 895 and 891,920 | 2026-11-09 | holding map 3, 5, 7 and 1,23 | Hughson Gardens ([hughson-gardens.md](hughson-gardens.md)) |
| Unit 4, Marrow Street | empty shop, once a storefront to buy | 917,910 Marrow Street | 2026-11-22 | rooms only, no tile | Compound Interest took its tile ([compound-interest.md](compound-interest.md)) |
| Stack Overflow | container yard | 925,907 | 2026-11-22 | rooms only, no tile | Airport Road ([airport-landside.md](airport-landside.md)) |
| Negative Equity | photographer | 895,904 Halcyon Boulevard | 2026-11-23 | rooms only, no tile | Shingle Lane down to the beach ([shingle-beach.md](shingle-beach.md)) |
| Fine Print | lending library | 903,908 Greenside Row | 2026-12-06 | rooms only, no tile | taken out; a bare concrete plot |
| Slag & Wares | salvage cart | 902,905 Cinder Lane | 2026-12-06 | rooms only, no tile | taken out; a bare concrete plot |
| Chrome Court | flats, and The Crown on its roof | 895,905 Halcyon Boulevard | 2026-11-23 | rooms only, no tile; its residents moved to the Meridian and 8 Kettle Lane, and the 24 homed there after it was stored moved on 2026-11-28 to the Solenne, the Embassy, Rest Assured and 8 Kettle Lane | the Shingle Pad ([shingle-beach.md](shingle-beach.md)) |
| The Basin breakwaters | West and East Mole, 44 tiles | 878,897 to 900 and row 897 | 2026-11-04 | no tiles; the models and `scripts/content/breakwaters.mjs` are kept ([how to put them back](basin-breakwaters.md#off-the-map)) | taken out for now |

## Lather & Lye (stored 2026-10-08)

The barber's and bathhouse that stood on Marrow Street at 916,908. It gave its tile to Nico's Noodle
Bar, which moved one tile west so that 918,908 could become road (Lever Lane now runs south to
Marrow Street).

What's kept:

- Rooms: `zone_soak_front` (barber floor), `zone_soak_baths`, `zone_util_zone_soak_front`, all on
  `map_int_soak`, with their furniture, lights, junction box and generator.
- Model: `content/building_models/latherlye.json`, bound by name to `Lather & Lye`.
- Barber: `npc_soak_barber` (Nessa Marrit). She still lives in Meridian 403 and still stocks the
  shop, but her `work_zone_id` is `null`, so she spends shift hours off work instead of trying to walk
  to a door that isn't there.

What was taken out, and what you need to put back when you re-site it:

1. A facade tile with `name`/`flags.building_name` `Lather & Lye`, `building_type: bathhouse`,
   `sign_trade: BARBER`, an `entrance`, `facade: true`, `is_building: true`, a `world_exit_zone`,
   and the barber's-pole description (it's in git at `content/zones/zone_district_916_908.json`
   before this change). Run `node scripts/content/sitecheck.mjs` first.
2. `map_int_soak.parent_zone_id`, plus `parent_zone` on the three rooms and
   `flags.world_exit_zone` on `zone_soak_front`, all set to that tile.
3. An exit from `zone_soak_front` back out to the tile, in the facade's entrance direction
   (never `out`), and a connection plus shop-lock door like the deleted
   `conn_district_916_908_north_2k6w` and `door_basic_zone_district_916_908_in`.
4. `npc_soak_barber.work_zone_id` set back to `zone_soak_front`.
5. A map icon for the tile, if the new site's quarter needs one.

## The holding map (2026-10-18)

A second way to store a building keeps its tile. The Charles B. Hughson Coliseum took nine tiles of
Halcyon Fields, and the six buildings and the green on them moved, tiles and all, onto
`map_set_aside`, a map of their own that nothing on the world connects to. Each keeps its facade,
so its door, its map code and its model come back with it, and its keepers carry `flags.set_aside`,
which the game loop reads to pause them in their rooms. How it was done and how to put one back are
in [hughson-coliseum.md](hughson-coliseum.md#3-what-was-set-aside). Reach for it when a whole block
goes, and for the route above when one building gives up its tile to another.

## Skeleton Crew, Rest Assured and Corner the Market (set aside 2026-10-18)

Three Filaments buildings on the Glasshouse's edge, taken out because they butted up against the
Halcyon Boulevard towers and looked out of place. They wait on the holding map until the
Filaments-to-Glasshouse transition along Kettle Green is designed.
`scripts/content/set-aside-kettle-three.mjs` did it.

| Was at | Building | Holding grid | Keeper |
|---|---|---|---|
| 898,905 | Skeleton Crew | 1,5 | Rufus Bandy, set aside |
| 900,905 | Rest Assured | 3,5 | back on the map since 2026-11-25 at 917,904 on Lever Lane, Dilys Trantham with it; Tunstall Buildings since 2026-12-08 (see below) |
| 897,907 | Corner the Market | 5,5 | Basil Quennell: lives in the Filament Buildings, so his `work_zone_id` is `null` instead |

- Each facade keeps its id and moved whole, as the Coliseum's did. With no street on the holding
  map, its `world_exit_zone` names itself.
- Each plot is grass now, `zone_kettle_<x>_<y>`, named Kettle Green, joined both ways to every open
  neighbour, with a `power_zones` row copied from the facade's.
- The one street connection file, `conn_district_898_905_south_nqax`, was removed.
- Run `scripts\oneshots.bat prod` after the deploy: `set-aside-players.mjs` converges, so it moves
  anyone left in these rooms and lists any rented room at Rest Assured.

To put one back, follow the Coliseum's steps, and delete or reuse the `zone_kettle_` tile on its plot.

**Rest Assured went back on 2026-11-25**, not to its old plot but to 917,904 on Lever Lane in the Yards, to house
people from the Yards Tenement's refit. `scripts/content/rest-assured-east.mjs` moved the facade (its id kept, door
east) and put the grass tile that was there, `zone_district_916_904`, in its holding cell 3,5 with
`set_aside_from: '917,904'`. Its rooms are generated (now `client/shared/tunstall-plan.js`, plan-rooms.mjs;
[model-plan.md](model-plan.md)): a rooming house of fifteen single rooms and a shared bathroom a floor over two
ground-floor flats, in the `worn` finish. The hall and Rooms 3 and 4 kept their ids. Its Kettle Green plot at
900,905 stays grass.

**It became Tunstall Buildings on 2026-12-08**: cheap flats, the step up from the hostel, at 30 to 35 credits for a
bedsit and 50 for a ground-floor flat. The ground floor was drawn wider than GLASS can draw a box (0.44 of a tile), so
the rooms poked out of the model. The plan is now `client/shared/tunstall-plan.js`, which the rooms and the `tunstall`
arm in `glass/models/yards.js` both read, so every room's window is one of the model's (the JSON plan is gone).
`scripts/content/tunstall-buildings.mjs` renamed it, set the rents, wrote the prose, furnished the flats, lit every room
and put a steel hololock on the street door. The ids keep `restassured`.

## Florist Gump, Rod Almighty, Loafing Around and the Grind House (set aside 2026-10-18)

Midway Parks Cinema moved from 912,914 onto Florist Gump's plot at 909,914, where it faces
Fisherman's Green across Meltwater Row, and four buildings came off the map for now.
`scripts/content/set-aside-meltwater.mjs` did it.

| Was at | Building | Holding grid | Keeper |
|---|---|---|---|
| 909,914 | Florist Gump | 1,7 | Doreen Fairweather, set aside |
| 908,914 | Rod Almighty | 3,7 | Yusuf Prendergast, set aside |
| 907,914 | Loafing Around | 5,7 | Abel Coyne, set aside |
| 912,913 | Grind House | 7,7 | Vessa Orme: lives in the Meridian, so her `work_zone_id` is `null` instead |

- Each facade moved whole with its id, as the Coliseum's did, and its `world_exit_zone` names itself.
- **Midway kept its id.** `zone_district_912_914` stands at 909,914 with its door north, its door's
  connection turned from east to south, and its auditorium moved behind the foyer. The old street
  link from 912,914 west, `conn_district_912_914_west_cv4h`, was removed.
- The four empty plots (907,914, 908,914, 912,913 and the cinema's old 912,914) are grass named
  Waste Ground, `zone_lot_<x>_<y>`, with a `power_zones` row copied from the building's.
- **The Grind House's film.** Its tape, Sister Steel, was already in Midway's deck and never played.
  It's the late show now, 22:00 to midnight on Friday and Saturday (`flags.deck_programme`), and the
  auditorium's screen takes its picture from the deck in the projection box (`flags.deck_feed`).
  See [systems-broadcast.md](../systems-broadcast.md#media-deck--cassettes).
- Two lines that named the florist were rewritten so nothing points at a shop that isn't there:
  Pavel Ludd's writs node and Just My Type's drying line. Gower Nissen's dialogue says the fair was
  on the green opposite, and has a `film_late` node for the late show.
- Run `scripts\oneshots.bat prod` after the deploy, as for the others.

To put one back, follow the Coliseum's steps, delete or reuse the `zone_lot_` tile on its plot, and
for Florist Gump restore the two florist lines.

## Pill Collins and Ohm Sweet Ohm (set aside 2026-10-18)

Two Greenside Row shops taken out so Grounds for Concern could have a car park and a garden beside it.
[scripts/content/grounds-for-concern.mjs](../../scripts/content/grounds-for-concern.mjs) did it; the
rest is in [grounds-for-concern.md](grounds-for-concern.md).

| Was at | Building | Holding grid | Keeper |
|---|---|---|---|
| 904,908 | Pill Collins | 7,5 | Perpetua Lisk: lives in the Filament Buildings, so her `work_zone_id` is `null` |
| 905,908 | Ohm Sweet Ohm | 9,5 | Teodor Skene: lives in the Yards tenement, so his `work_zone_id` is `null` |

Their plots are `zone_greenside_904_908` (Greenside Gardens) and `zone_greenside_905_908` (Greenside
Car Park). Teodor's signal boards, drone cores and loyalty chips are sold by the Clinkerman now.

## The Yards Tenement's tenth floor (set aside 2026-11-16)

Not a building, a floor of one. The tenement's GLASS model is ten storeys, the ground floor and nine, and its
rooms had a lobby and ten floors of flats, so the top landing and its six flats stood above the roof.
[scripts/content/yards-fit.mjs](../../scripts/content/yards-fit.mjs) moved them onto the holding map.

| Was at | Rooms | Holding grid | People |
|---|---|---|---|
| map_int_yards_tenement, z 10 | Floor 10 and Units 1001 to 1006 | 31 to 33 by 1 to 3, z 10 | the four who lived in 1001 and 1002 moved to 901 and 902 |

- Each room keeps its id, its exits to the landing and `set_aside_from`; its `parent_zone` is null, as the
  holding map's tiles are. Floor 9's way up and `conn_yards_tenement_f10_down_3i9q` were removed.
- Run `scripts\oneshots.bat prod` after the deploy: `set-aside-players.mjs` moves anybody left in these rooms
  and lists any rented one.

To put it back, the model has to grow a storey first (`flags.floors: 11` on 922,902, then `npm run lite:bake`).
