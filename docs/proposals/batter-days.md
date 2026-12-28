# Batter Days Fish & Chips *(as built)*

**Status: BUILT.** A chip shop at 919,907 on Ironside Street, in the brick unit that was Tine &
Temper. One facade, two rooms and a cellar, one keeper, six new food items, one GLASS arm and one
map icon.

Built 2026-10-08.

⚠ **Moved on 2026-10-18.** Batter Days now stands at 903,906 on Greenside Row, built onto the front
of the Codfather's fish works, painted blue and orange with awnings and picnic tables. Its rooms,
keeper and dishes moved with it; its old unit here is Unit 5, Ironside Street. The build script below
was replaced by `scripts/content/fish-works.mjs`, and the GLASS section describes the old brick arm,
which is now `ironsideunit`. [fish-works.md](fish-works.md) is the current record.

## 1. Why Tine & Temper went

Tine & Temper sold pans, pots and utensils. Every item on its list was also on the kitchenware rack
at Ration Nine (921,908), across the road and one tile down, and nobody could say what the shop was
for. Its name didn't say what it sold either.

David chose the chip shop from a list of trades Coldwater had none of. It's cheap takeaway food on a
street of depots and yards: Nico's Noodle Bar is two doors along Marrow Street, and the chippy
sells what a driver eats out of paper in the cab.

## 2. The name says the trade

From this building on, a shop's name is a pun followed by what it sells: *Batter Days Fish & Chips*,
not *Batter Days*. The name board on the front carries the whole name. The kit's trade words
(`SIGN_WORD`, `SIGN_HANZI` in windshield.js) say TAKEAWAY and 炸魚 rather than repeat FISH & CHIPS.

## 3. What's there

| id | what |
|---|---|
| `zone_district_918_907` | the facade, `chip_shop`, entrance east onto Ironside Street, map code `BT` |
| `zone_batter_shop` | The Shop: counter, hot cabinet, fryers, menu board, bench, till |
| `zone_batter_prep` | The Prep Room, west of the shop: peeler, chipper, sink, prep table, the drum smoker and the charcoal grill |
| `zone_util_zone_batter_shop` | The Cellar, down from the shop: fat drums and the junction box |
| `npc_batter_fryer` | Gil Hesketh. Open 11:00 to 02:00, to 03:00 on Friday and Saturday, 12:00 to 22:00 on Sunday |

He sells a fish supper (16), chips (6), a battered sausage (7), mushy peas (4), a pickled egg (3),
scraps (1), vinegar and iced tea. The supper is the only `well_fed` item. Scraps at one credit are
the cheapest hot food in the city, on purpose.

Gil lives in Meridian unit 201 next door, the flat Tove Adaska had. `npc_residences` names Kessel
for that flat, so Gil is the second NPC on its `home_zone`.

⚠ **The drum smoker and the charcoal grill are the only public ones in the city.** They came in
with the cooking expansion and stood in the pan shop. They keep their ids (`furn_smoker_drum`,
`furn_charcoal_grill`) and moved to the prep room. Don't delete them with the next refit.

## 4. Building it

```bash
node scripts/content/batter-days.mjs
```

It runs `authorBuilding` under the slug `batter`, then deletes every file that was Tine & Temper's:
two rooms, the map, two power rows, the generator, nine pieces of furniture, the room's link to the
street and Tove. The old ids were the pre-slug kind (`zone_kitchenware`), so no slug could reach
them and the interior couldn't be kept and re-dressed the way Moor or Less kept `hulls`. Each
deletion only fires while the file still says what it used to, so a re-run is safe.

The import's deletion pass drops those rows on deploy. Lights import off (`light_on` is a runtime
column), so on prod run `node --env-file=.env.prod scripts/content/seed-runtime.mjs` once after the
deploy.

## 5. GLASS

The `chippy` arm in [twin-pass.js](../../client/game/js/panels/glass/models/twin-pass.js) replaces
`tine` and keeps its shell: brick on a stone plinth under a stepped slate roof. On it:

- a galvanised flue up the back corner, steaming at every hour, since the arm can't read opening hours;
- one wide lit window, its lower panes fogged, with the door in the middle;
- the name across the brick over the window, lettered from the tile's own name (the `marqueeBand`
  default), so the engine file carries no Coldwater name;
- a tin fish on a bracket over the pavement, drawn edge-on to the street so it reads from up and
  down Ironside;
- an empty hook rail each side of the window, which is what's left of the pan shop;
- three fat drums against the flank.

The registry entry is `batterdaysfishchips` with `trade: 'chip_shop'`. `KIT_DECLINE` drops the
kit's `ground`, `wall` and `signRoof` for the trade, for the reasons in the note above it in
[derived-kit.js](../../client/game/js/panels/glass/derived-kit.js). The type fallback for any
other `chip_shop` is the shop mesh in brick. The map icon is `bldg_chipshop.svg`, a paper cone of
chips.

## 6. The dining room

Built 2026-12-27 by [batter-days-upstairs.mjs](../../scripts/content/batter-days-upstairs.mjs), at the
shop's present site on Greenside Row.

`zone_batter_dining` is the floor over the shop, up a flight of stairs along the shop's west wall. It
has the shop's logo painted on the back wall, two booths by the east windows, a table in the bay over
the front door, two more in the middle and a dumb waiter from the prep room. You order from Gil
downstairs. The Private door leads to the flats and doesn't open.

- **The rooms fit the model.** The `chippy` arm already drew two storeys over the shop with sash
  windows on three sides and a bay, so the room's windows stand where the arm draws them. The floor
  above is still flats.
- **The street door is a person's height now.** The arm drew it 1.5 m high, which didn't matter while
  the shop was text, but the street door ignores a doorway that low (doorway-measure.js `HEAD_M`). The
  shopfront's glass and door go up to 2.2 m, still under the awning.
- **The shop and the prep room are walked too.** They were text only, and a stair needs a room to
  start from. The Tables and the Cellar are still text, behind shut doors.
- **The door at the back of the prep room** is drawn over the link to the Codfather's cutting floor,
  and walking into it is the way through.
- ⚠ **Left is east.** The rooms face the street (`face: 180`), so `left` in a row is the east wall.
- ⚠ **Run it after `fish-works.mjs`**, which writes the shop's old text back.

## 7. The logo

David's logo is a round orange and navy badge with a scowling battered fish in a sailor's hat. The
original is [batter-days-logo.webp](../reference/concept-art/batter-days-logo.webp) and the cut-out the
game draws is `client/game/assets/logos/batter-days.webp`. A room shows it with a `mural` mark
([wall-signs.md](../reference/wall-signs.md#a-picture-on-the-wall)). The shopfront still has its painted
name and the tin fish: one building carries its name once outside.

The badge says EST. 1924 and nothing in the shop's text explains the date yet.

## 8. What isn't built

- **Hot food goes cold.** A supper bought at two is as good at noon the next day.
- **The fish isn't supplied.** Gil says the Codfather delivers at six; nothing moves stock between
  the two vendors.
- **Smoked haddock.** Gil's line about smoking it on the drum has no item behind it.
