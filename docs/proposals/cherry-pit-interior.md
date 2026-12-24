# The Cherry Pit: the interior

**Status:** built 2026-11-08: the four room specs, the round pit, the backstage wall and stair, the stage, runway, banquette, bar, back bar, stools, booths, the VIP couch and table, the office desk and cot, the club dressing (`club: true`: dark paint, bills on the walls, the light rig) and Rudi Kask behind the bar. 2026-11-10: glow strips on the stage lip, runway sides, pit rim and back bar, with the key light, washes and bar lamp brighter; the booths moved west along the north wall, clear of the VIP doorway; the VIP dressed as `club: "vip"` (velvet `tone`, red neon, a ring of bulbs, a pole with its own spot, gl/room-mesh.js `vipRig`); and `lapdance`, a private dance in the VIP for a pass holder (plugins/strippers). 2026-11-16: every dancer clip is a whole number of beats at the club's 124 bpm and starts on a bar (actor3d.js `DANCE_BEAT`), so the hips land with the red wash; seven new moves (`poleKick`, `hipCircle`, `dropLow`, `backArch`, `lookBack`, `shimmy`, `kneelRoll`) and the old ones reworked with heel lifts and follow-through; a tip has her come down to the rail for it, turned to the giver, while they hold it out (`tipTake`, `tipOffer`, plugins/roomstage `tipped`); NPC punters tip now and then for the look of the room (no heat); and everybody not working watches the nearest dancer and idles as a punter (`punter`, `sitPunter`). Later the same day every dancer clip was rebuilt as footwork on planted feet (actor-plant.js, [hd-figure.md](hd-figure.md#feet)): the weight goes from foot to foot and the hips over it, the free foot up on its ball with the knee in, kneeling on the knees with the toes tucked, and nothing slides. 2026-12-05: the floor rebuilt as the picture of two cherries on their stems ("The floor" below): two round stages, two bending catwalks to a knot, a leaf stage for two, pod booths and LED fins (`club: "neo"`), with the round pit, the stage, the runway and the banquette gone; and the dancers on a rota, with an interval and the house lights up at each change of shift ("The rota"); and the VIP moved upstairs behind the stage, with a stair, a bouncer at its foot and a private stage. The bass through the walls is design.

The Cherry Pit is the strip club at 901,907 on Cinder Lane: four rooms on `map_int_mq_cherry`, the
floor, the VIP, the back office under the floor and the utility room behind it. The prose is
written and the people are in. None of the four rooms has a `flags.room`, so the Building Stage
draws it as a shut door. This doc gives each room its spec, lays the building out the way
`buildingLayout` will, and says what stands where.

*The pit, the runway and the plan below are how the floor was first built (2026-11-08). The floor
was rebuilt on 2026-12-05 as two cherries on their stems; "The floor" under "The rooms" is what
stands now.*

The name does the work. The floor had a real pit in it, cut in the shape of a cherry: a round
sunken lounge in the middle of the room, with the runway running out over it as the stem. The
punters sit in the pit, under the runway, and look up at the dancer. It's the club's one idea.
`spec.pit` only cuts rectangles today, so the round pit is the one new piece of engine this needs.

## The plan

Facings come from the exits as they stand, so nothing in the zone files moves:

| Room | Zone | Faces | Why |
|---|---|---|---|
| The floor | `zone_mq_cherry_floor` | west | first compass exit is `east`, the street |
| VIP | `zone_mq_cherry_vip` | north | its one exit is `south` |
| Back office | `zone_mq_cherry_office` | south | first compass exit is `north` |
| Utility room | `zone_mq_cherry_util` | north | its one exit is `south` |

Seen from above, a metre a character, north up:

```
              +--------+
              |  VIP   |
              +---==---+
 +----------------==-------------+
 |  S|                      bar  |
 |  T|=====runway===.          |
 |  A|          .-'''''-.        == street door (east)
 |  G|         (  pit   )        |
 |sss|          '-.___.-'   booth|
 +-------------------------------+
  sss = stairs down, behind the stage's back wall
        back office below them, the utility room north of it
```

You come in through the padded door in the east wall, with Deacon on your right. The bar runs down
the north wall toward the stage. The stage is the west end of the room, and the runway comes off it
straight into the middle of the room and out over the cherry-shaped pit, its stem. The VIP's
doorway is in the north wall, behind the bar's far end, so you walk past Gita to get there.

The stairs down to the office are behind the stage. A wall stands across the back of the stage,
with a strip of backstage behind it, and the stair drops at the south end of that strip. From the
floor you can't see it at all; the dancers come and go round the wall's south end, and so does
anyone the club takes downstairs.

## The rooms

### The floor

The floor is the picture on the sign: two cherries on their stems, with a leaf. Every number below
comes from `scripts/content/cherry-fit.mjs`, which writes the pieces into `content/furniture`; move a
stage there, never by hand. The shapes are `client/shared/club-stage.js`, which the drawing
(`gl/room-club.js`), the walker and the seats (room-layout.js `contribute`) and the server's poles
(plugins/roomstage `polePostsOf`) all read, so what's drawn is what's walked.

```json
"room": { "w": 13, "d": 14, "h": 4.2, "club": "neo", "ground": "marble", "windowless": true,
  "doors": { "down": [5, 0.7], "north": 4.6, "run": 2.2 },
  "walls": [[-5.0, -0.8, 1.4, 1.52], [0.8, 4.3, 1.4, 1.52]],
  "stair": { "at": [-5.45, 0.72], "climb": "right", "w": 0.9, "going": 0.22 } }
```

Thirteen across, fourteen deep. The backstage wall is two runs with a gap in the middle, and the
gap is the dancers' way on.

- **The knot** (`knot`). A round bronze dais in the gap, bound with amber rings, with an arch of
  light and a bead curtain behind it. The dancers come out through the beads.
- **The steps** (`stagesteps`). One flight of four bronze treads up to the leaf's point, its foot in
  the aisle along the south wall, each nosing lit amber, a chrome rail either side. (Until 2026-12-06
  there was a flight each side of the knot, boxed in by the backstage wall, the leaf and the right
  cherry, so nobody could reach them.) The stages are one platform a metre up, so from the leaf you
  can walk onto the knot and out along either stem to a cherry. A stage is solid to
  anyone standing lower than just under its steps' top tread (club-stage.js `stageReach`), so the
  steps are the only way up: not from the floor, and not off a rail stool.
- **The stems** (`catwalk`). Two catwalks of smoked green glass, lit along their edges and down the
  middle, bending out and down from the knot to the cherries. `look.bend` is how far each bows, in
  metres to its right.
- **The cherries** (`roundstage`). Two round stages of red acrylic lit from inside, a metre up, each
  with one pole in the middle, a chrome lip and ten stools round the rail (`look.stools`), open
  where the stem comes in (`look.gap`). One dancer each: the headline spots.
- **The leaf** (`leafstage`). Green glass cut like a leaf, its midrib and veins lit, off the left
  stem by the knot. Two poles, two dancers sharing one crowd.
- **The booths** (`podbooth`). Four curved shells in black gloss round small lit tables, buttoned
  oxblood inside, each turned to look at the stages.
- **The bar.** Along the north wall by the door, with three stools and the back bar behind it.
  Rudi Kask works it (`flags.post`).
- **The dressing.** `club: "neo"` swaps the pasted bills for vertical LED fins in pink and cyan
  (`drawFins`), and the rig for one built round the stages (`stagesRig`): a spot and a halo over
  each cherry, a light bar over the leaf, a strobe head in the middle that doubles as the house
  light, a magenta wash that wanders the floor, a mirror ball and the bar's lamp. The lamps play
  the cue sheet in `gl/club-show.js`.
- **The dark, the strobe and the haze** (2026-12-18). The room is darker: its ambient is
  `CLUB_DARK` in `gl/club-show.js`, a low wine red rather than grey, since the rig's six lamps are
  the renderer's limit. The washes and the stage glow never drop below `FLOOR`, so a dancer and the
  punters still see each other. The strobe only fires in a burst at the hit of a strobe phrase
  (`strobePhrase`, about one phrase in three, so a burst every minute and a half on average). Music
  times the flashes inside a burst and never fires one outside it. A hazer hangs beside each round
  stage's halo (`stagesRig`, `K.fogs`). They puff through the build of every strobe phrase and some
  others (`hazeAt`), so a burst lands on fresh fog. `gl/room-haze.js` marches the haze through the
  room's box against the frame's depth, lit by the rig's lamps as lit that frame. The spots stand as
  cones and the strobe lights the whole room's air. The show runs on the wall clock (`showClock`),
  never the page's, so everybody in the room is on the same beat and sees the same burst.

## The rota

Twelve dancers work the floor in three crews of four, written by `scripts/content/cherry-rota.mjs`
into each one's `vendor_schedule`. The club is open from 14:00 to 6:00 in three shifts: the afternoon
(14 to 20), the evening (20 to 1) and the late (1 to 6). Each day a crew moves back one shift, so nobody goes from an evening straight
into a late, and each dancer has one night off, a different night from the rest of her crew. Glory
and Margaux keep the red room and their own shifts. Kiki Draycott and Dahlia Sorensen were added
for this, sharing Unit 1004 in the Yards.

The night is worked out from the clock and those schedules alone (`client/shared/club-rota.js`
`clubNight`), so the server, the room's text and every viewer's lights agree:

- **The interval.** Each time a shift starts, the club stops for 15 game minutes. Nobody's on a
  pole, nobody takes a tip, the strippers plugin says the lights are coming up, and the server sends
  `club: { house: true }` on `room_view` and `room_people`. The client (`setClubHouse`) eases every
  lamp off the cue sheet to a steady level and lifts the room's ambient, so it's plainly lit.
- **The sets.** After the interval the night runs in 30-minute sets. The dancers on shift take the
  posts headline first (two cherries, then the leaf's two poles), and at each new set they move round
  one place (`rotaPosts`), so everybody gets her turn on a cherry. The plugin names who takes which
  stage.
- **Shut.** With nobody on shift (6 till 14) there's no show and the lights are up.

What's already in the room goes where it reads:

| Furniture | Spot |
|---|---|
| `furn_light_zone_mq_cherry_floor` | the rig over the stages |
| `furn_wanted_board_cherry` (bounty terminal) | back wall, south of the street door |
| `furn_hero_poster_cyd` | back wall over the terminal, curling at one corner |
| `secdev_pd_zone_mq_cherry_floor` (PD camera) | high in the north-east corner, over the door |

### VIP

```json
"room": { "w": 7, "d": 5, "h": 3.0, "club": "vip", "ground": "marble", "windowless": true,
  "doors": { "down": [-2.8, 1.66] } }
```

Upstairs, over the floor's back-left corner behind the stage (2026-12-05; it was a curtained nook off
the north wall). Since 2026-12-06 the floor's flight runs in the backstage strip behind the stage's
west wall, clear of the stages and the booths: you go through the gap at the north end of that wall
and climb east toward the knot (`{ at: [-5.45, 0.72], climb: "right", w: 0.9, going: 0.22 }`). It's
0.9 m wide so its clear landing stops short of the knot, which layRows would otherwise move. The VIP's
`doors.down` (`[1.9, 0.72]`) stands over the flight's top, so its floor takes the well along its front
wall; the couch is on its left wall and the table in front of it, off the well.
The link is the old one turned to `up`/`down`, with the `viplock` door on it.
Ozzie Tembe (`npc_cherry_vip_bouncer`) stands at the foot (`flags.stand`); Deacon keeps the street door.

- Plum velvet and brass: a red neon line low round the walls and a gold one under the ceiling, the
  ring of bulbs over the table (`vipRig`).
- **The private stage** (`furn_cherry_vip_stage`): a `roundstage` in black lacquer with a gold rim and
  pole (`look.body`, `look.metal: "gold"`), no stools. `vipRig` hangs its pink spot over it rather than
  standing a pole of its own. Glory and Margaux take it on their own shifts, by the same rota.
- The curved couch on the front wall, a second sofa on the back wall facing the stage, the glass
  table with the hookah on it, and the humidor on the right wall.

### Back office

```json
"room": { "w": 6, "d": 5, "h": 2.4, "studio": false, "balcony": false }
```

Under the floor, low-ceilinged, carpet gone hard. The stairs land at its back (north) wall's east
end; the beaded curtain to the utility room is the same wall's west end, so `doors.north` needs a
value once the stair's own place is settled (see the open questions).

- Metal desk facing the stairs, chair behind it, so whoever's sitting there sees who comes down.
- The safe, bolted through the floor beside the desk. A piece, not furniture anyone moves.
- The monitor wall on the left (east) wall: six screens cycling the floor, the VIP, the door and the
  bar. The same feeds a player sees at Precinct 9 are a later idea, not this pass.
- The cot in the front-right corner, an unmade blanket on it.
- `furn_light_zone_mq_cherry_office`: a bare fluorescent tube over the desk, one end flickering.

### Utility room

```json
"room": { "w": 4, "d": 4, "h": 2.4, "studio": false, "balcony": false }
```

Behind the beads. Windowless and lit by the junction box's indicators more than its own bulb.

- `furn_jbox_zone_mq_cherry_util` on the front (north) wall, the hacking port under its latch.
- Dead neon tubes stacked against the left wall, the cracked mirror-ball on the floor in the
  corner, coils of stage cable hung on hooks.
- `furn_light_zone_mq_cherry_util`: one caged bulb, usually off.

This room is outside what a player needs to walk, and the walk doesn't need it, but it's four
metres and one piece, so it's specced with the rest.

## The people

Nobody moves zone. These are spots within the floor:

- **The dancers** take the cherries and the leaf by the rota ("The rota" above), worked out on the
  server from the clock, so every viewer sees the same girl on the same stage.
- **Deacon Ruhl** inside the street door. **Gita Halvard** at the stage end of the bar. **Rudi
  Kask** behind the bar, 14:00 to 6:00 with Deacon on the door the same hours, selling drinks and bar food at club prices: swill, beer,
  whiskey, the plasma shot, static fizz, glow cocktail, neon martini, synth champagne, gin and cola,
  and nachos (`item_bar_nachos`), chips, jerky and pickled eggs. He shares Deacon's flat.

## Humidors

Two `vends` cabinets ([plugins/vending](../../plugins/vending/index.js)), so `vend humidor` asks
which one only where both could answer:

- `furn_cherry_humidor` on the floor's north wall, just short of the back bar: cherry cigarillos at 14.
- `furn_cherry_vip_humidor` on the VIP's left wall beside the couch: house cigars at 38.

## Sound

The floor wants its bass bed felt through the walls of the rooms around it: full in the floor,
thinned to the low end and quieter in the VIP and the office, and just a thump in the utility room.
That's the Room Stage's old neighbour-room rule applied to the room's ambient, not a new system.

## Open questions

1. **The stairs.** The stair is behind the stage at the floor's south-west edge. `buildingLayout`
   stands `down` middle under middle and has no stairwell, so it needs to learn
   `flags.room.doors.down`: the stair's place on the upper room, which the office below lines its
   own stair foot up with. The office then sits under the stage end of the floor, not its middle.
2. **The round pit.** `spec.pit` is a rectangle. A `shape: 'round'` pit needs `pitFloorAt` to test
   a circle and a ring for the step, and `gl/room-mesh.js` to draw a curved wall. The notch for the
   stem is drawing only; the walk can treat it as round.
3. **Seats under the runway.** The runway is a solid box at stage height over the pit. Its legs
   are the only part that should block a walker in the pit; check its `solid` box doesn't stop
   people walking under it or sitting on the banquette beneath it.
4. **MIS.** The VIP is `mis_ok`. The stage and runway carry `dance` stations, not anything more;
   whatever the mature layer adds goes through its own gate in [systems-mis.md](../systems-mis.md),
   not through this layout.

## Uniforms, money and the crowd's moves (built 2026-12-24)

- **Uniform.** The staff match. What each wears is in [npc-clothing.md](../npc-clothing.md).
- **Money.** A note is one bent sheet, `noteSheet` in `gl/banknote.js`, and its print is drawn by the room's shader (`BANKNOTE_GLSL`, material 53): one design for all five values, told apart by the ink and the numerals. The notes thrown (`gl/room-tips.js`) and the notes in a hand (`gl/room-held.js`) are the same sheet. A thrown note flutters down, lies curled where it lands and keeps its own wear. The face's `u` runs backward because a room's matrix in GLASS has a reflection in it.
- **Moves.** `stepTouch`, `clapAlong`, `crowdWave` and `nodAlong` (and `sitNodAlong`) in `actor3d.js`, on the club's beat, are in the idle lists of the dancers and the punters.
- **Captured dances.** The dancers also have six clips off motion capture, two of them at the pole, and a share of captured movement in the hand-written moves: [mocap-clips.md](mocap-clips.md#dancing).
- **Graffiti.** None, inside or out: the tag is off the building's model, and `derived-kit.js` paints nothing on a `strip` building's walls.
