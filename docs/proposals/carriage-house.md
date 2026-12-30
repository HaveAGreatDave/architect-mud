# The Carriage House

**Status: built (2026-12-22). Castellan's dealership at 912,908 on Marrow Street, on the plot Higher Purchase left: the building, its hall, its roof pad, its two staff and its own VTOL field. Its showroom and roof pad have been seen in the running game (2026-12-29); section 7 has what was checked and what's left.**

Castellan Coachbuilders make expensive hover vehicles by hand and nobody has met R. Castellan. This is their
one showroom in Coldwater. It's the third dealership, after [Higher Purchase](vtol-dealership.md) (Brakk) and
[Strike Price](corvane-dealership.md) (Corvane), and it shares its rules and its shared code with them and
nothing of its look.

![From Meltwater Row by day, and from the corner at night](img/carriage-house-side.png)

## 1. The site

912,908 is a corner: Marrow Street on the south, Meltwater Row on the west, Marrow Street Parking on the east
and grass behind. Higher Purchase moved to 912,919 to make room, because Brakk builds freight machines and
belongs beside the works.

## 2. The name

David picked **The Carriage House**. It's plain on purpose: he turned down a round of puns and asked for
something more expensive. The name is on the front once. The side street's board says HOVER CARS, and the keep
has the maker's name, CASTELLAN, under the shield.

## 3. The building

A type arm, `vtol_coachhouse`, in
[dealership-castellan.js](../../client/game/js/panels/glass/models/dealership-castellan.js).

- **A stone carriage house.** Round-headed arches with deep reveals and keystones, two on each street and a
  narrower one for the door. Green joinery with a fan over each, green sign boards and gilt letters.
- **A shut arch round the door** (2026-12-29). The leaves are 1.6 m and the arch is 2.1 m, so the rest is filled: a riveted
  steel post either side, a steel panel over the head with the shield on it, and frosted glass behind bars in the fan. It's
  the same from inside. Until then the leaves stood alone in an open arch, and you could see past them on three sides.
  From inside, the panel comes down to the head the room puts over a sliding street door (2.29 m), and that steel frame is
  cased in green with a brass line (2026-12-30).
- **A keep on the corner**, 13 m to its battlements. It's the tower off Castellan's badge, with the shield on
  both street faces, and it's what you read from the air.
- **A workshop** past the hall on Meltwater Row, behind a pair of shut coach doors with brass straps.
- **A flat roof** with the landing pad in the middle, the lift in a small stone lodge, and two chimneys.
- **Nothing moves**, as on any small building.

The arm names no maker. Its row in the model registry has `dealer: 'castellan'`, and the plan, the cars, the
colours and every fixed piece come from
[client/shared/dealer-castellan.js](../../client/shared/dealer-castellan.js) through `dealer-display.js`. The
arm and the walked rooms draw the same list. Change the hall there, then run `carriage-house.mjs`.

**An arch in a room.** A room's window is a square hole. `panes: [{ ..., bare: true }]` is one with no frame of
its own (room-layout.js, room-mesh.js), and the shared list fills its corners with an arch and hangs the
joinery in it, in plaster on the inside and stone on the street side. From the street the hall is drawn through it with
hardly any pull toward the eye (`BARE_PULL` in windshield.js), because the model has a real hole there: with an ordinary
window's pull, the hall was painted over the near side of the stone arch.

**Map icon:** `bldg_vtol_coachhouse.svg`, the keep and an arch.

## 4. The rooms

`node scripts/content/carriage-house.mjs` writes all of it and can be run again.

| room | what it is |
|---|---|
| **The hall** (`zone_dealer_carriage_showroom`) | 14.4 by 10.1 m and 6.7 m high. Green panelling, oak trusses and brass lamps. The coupe is on a round oak turntable by the arches and the Courser on a smaller one, both in Castellan green with a cream line. A fire with two armchairs at it, a framed letter on the mantel, the sales desk, the showroom computer with 5 m of clear floor in front, and sample boards of paint, hide and veneer |
| **The lift** (`zone_dealer_carriage_lift`) | in the back wall, with two stops |
| **The roof pad** (`zone_dealer_carriage_pad`) | an open deck with a rail. The keep stands on the corner of it: `castellan_roof` in `DEALERSHIPS` redraws it there, because standing on the pad cuts that storey out of the model |
| **The plant room** | the junction box |

![The hall from the door](img/carriage-house-hall.png)

**Every vehicle on show is Castellan green.** The other paints are on the sample board.

**Staff.** Beatrix Garrod sells and Leonard Thackray runs the workshop. They share Corbett Mansions 3-4.

## 5. Sales

The same field as the other two dealers, with no new verb: `af_dealer_carriage` is VTOL only, and the tile has
`dealer_stock: "hover_car, hover_bike"` and `dealer_maker: "Castellan Coachbuilders"`.

## 6. The coupe's name

The coupe is the Castellan Regent ([hover-cars.md](hover-cars.md)), which was the Wraith until 2026-12-22. It's named
once, as `CAR` in dealer-castellan.js, and everything written calls it "the coupe".

## 7. Where it stands

- **Checked by eye** in the Modelshop and the Room Lab: the building from both streets, the corner, the back and
  the air, by day and by night; the hall from ten places; the roof pad by day.
- **Checked in the running game** (2026-12-29): the showroom with only its own two vehicles in it, the street
  outside, and the roof pad: into the seat, off beside the bike and on again with H.
- **Not checked in the running game:** the staff at the desk, buying a car and the lift ride.
- **On landing:** re-bake the shapes and Lite from the merged tree and import the content. Authored lights import
  off, so `scripts/content/seed-runtime.mjs` turns these rooms' on.
