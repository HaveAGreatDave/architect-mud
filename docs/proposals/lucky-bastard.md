# The Lucky Bastard, rebuilt

Status: built (the GLASS model, its neon, the floor in ROOM, the slot machines played in 3D, the poker felt, the cashier's cage and the sportsbook with its boards, set and lounge).

The Lucky Bastard at 922,910 on Marrow Street is a 1930s picture-palace front, and since 2026-12 a casino that's kept up. Inside: eleven slot machines, Margo's poker felt, the cashier's cage and Sal Brennock's book on the Deadball and Clusterpuck broadcasts, with a lounge in front of the big set.

Its deco is the casino's own, not the Solenne's black stone and gold or the Meridian's cream stone and bronze: oxblood lacquer walls over verde marble, a black coffered ceiling lit pink round its edge, gilt fans, a white marble floor with a sunburst at the door, and a patterned carpet of black and teal fans on oxblood under the play.

## Phase 1: the building (built)

The `neonvig` arm in `client/game/js/panels/glass/models/downtown.js`, bound by name (`theluckybastard`, `noKit`, so the arm draws every sign itself).

- **The mass.** A black faience plinth, the plum render house (`ty_vig`), a cream faience cornice and two setbacks.
- **The front.** Six fluted faience piers with stepped caps, faience panels between them with gilt chevrons and a gilt lozenge, and a lit poster case in a bronze frame either side of the doors.
- **The pylon** over the doors, stepped at the top, with a mast and an aviation light. It carries the name sign.
- **A sunburst** of gilt rays over the doors, a brass marquee on two chains with a lightbox band (POKER, SLOTS, THE BOOK) and thirteen bulbs under its lip, all lit. Seven bulbs run up each edge of the pylon.
- **The doors** are 3 m wide and 3.1 m high (`LB.doorW`, `LB.doorTop`), a bronze frame round a lit lobby, and go through `drawEntrance`, so ROOM's street door stands in them: glass doors with a gilt trim, an LB monogram and a red runner (`street_door` on the room).

Sizes come from `LB` in `downtown.js`, never from `fh`/`h`, so the rooms don't move when the tile's seed does.

The signs are `client/game/js/panels/glass/casino-neon.js`, registered with the neon kit: `casino.luckybastard` (a horseshoe, LUCKY in magenta, BASTARD in gold, one letter to a line) and `casino.marquee`, and the blade off the corner pier: CASINO down one face and 幸運混蛋 ("lucky bastard") down the other (`casino.blade.en`, `casino.blade.zh`). No tube is out.

After editing the arm, run `npm run shapes:bake` and `npm run lite:bake`.

## Phase 2: the room (built)

`zone_casino_interior` carries `flags.room`: 14 by 13 m and 4.5 m high, inside the model's 15 by 14.3 m. Its street is north (`face: 0`), and the glass doors are in the middle of the front wall, as on the model. It has no window. Spots run from the front wall (v 0) to the back (v 13).

- **The walls.** Verde marble to 1.25 m, oxblood above, black pilasters, gilt fan sconces and a gilt zigzag frieze. The house name is in pink tube over the front wall and SLOTS in channel letters over the machines; enamel plates say "The house takes no markers" and "House keeps 7%", and "Staff only" is on the steel door behind the cage.
- **The floor.** White marble with a black border and a gilt sunburst medallion at the door, a red runner in, and four patterned carpets (`decor.carpets`, `gl/room-casino.js drawCasinoDecor`) under the slot bank, the felt, the lounge and the salon.
- **The ceiling.** Black coffers ruled in gilt, a pink cove, five tiered chandeliers and the card-room lamp over the felt. Two black columns stand at the foyer and two at the ends of the slot island.
- **The left wall and the island.** A bank of four machines on the wall and an island of four back to back, each with a red stool in front, then the card machine.
- **The middle.** Margo's felt with four chairs.
- **The back wall.** The cashier's cage on the left and the book on the right, with the big set between its boards.
- **By the door.** A salon of two sofas and tables, and art on both side walls.

## Phase 3: slot machines in 3D (built)

- **The cabinet** is the `slots` form, 0.76 by 0.72 by 2.12 m, drawn by `gl/room-casino.js` (`slotMachine`): a black marble plinth, a lacquer body in the row's `look.body` with lit side strips in `look.glow`, brass edges, a black door with a brass ziggurat and sunburst, a bill slot, a deck with a leather roll and four lit buttons, the meter, three reels behind a stepped brass bezel, a lit glass with the machine's name over a sunburst, and a three-step lit crown with a finial. The lever's boss is on the player's right. `SLOT` in that file holds where the reels, meter, deck, lever and tray are, and `gl/room-slots.js` draws the moving parts from it, so change them together.
- **Each machine is its own target.** `spin widow 50` plays the Widow Maker; a machine's furniture id works too, and so does the pull-again link. Bare `spin` plays the machine you last played in the room. The machine's card offers Spin (the machine's default bet), Spin ₵25 and Spin ₵100. The High Roller plays ₵25 to ₵500.
- **The server decides, the picture follows.** `plugins/slots` keeps each machine's last pull in RAM (its reels, bet, win, a count and the server's time) and answers `room.boards` with it, and each pull emits `room.boardChanged` with the machine's furniture id, so `plugins/roomstage` sends only that machine's board.
- **What moves** is `gl/room-slots.js`, posed into the room each frame for every slot machine in it: the lever swings down toward you and back, each reel blurs, slows and stops in turn (0.9, 1.35 and 1.8 s after the pull) on the server's symbol, the meter reads the bet and then the win, the bulbs round the glass chase slowly at rest, fast on a win and flash together on a jackpot, and coins drop from the chute into the tray on a win. A pull the room hears of more than 2.5 s late shows already stopped.
- **The sound.** `freelook-view.js owSlotTick` plays `slots-lever`, `slots-reel-stop` once a reel, `slots-coins` and `slots-jackpot` from `client/shared/sfx-catalog.js` as the frame reaches each beat.
- **No 2-D panel in GLASS.** When the room you walk in has the machine, `slots_spin` plays only on the machine (`freelookSlotSpin`); the old slot panel still opens in the text rungs and anywhere else.

Payouts are unchanged.

## Phase 4: poker in 3D (built)

`gl/room-poker.js` draws a hand of hold'em on any `poker` table from `gametable`'s state. Margo's felt has `look.form: 'poker'` and spots for the table and its four chairs.

## Phase 5: the cage and the book in 3D (built)

- **The cashier's cage** is the `cashcage` form (`gl/room-casino.js cashCage`, 3 by 0.9 by 2.8 m): a walnut counter between fluted brass pilasters under a verde marble top, a bronze screen of three barred windows each with a teller's tray and a gilt sunburst in its stepped head, chip racks and banker's lamps on the shelf behind, and a lacquer fascia lettered CASHIER. It has no back panel, so Isolde Farrow, posted behind it, is seen through the glass.
- **The book** is the `sportsbook` form (`sportsBook`, 3.6 by 0.95 by 1.15 m): a walnut counter reeded in brass with rounded ends, a black marble top, a glass screen on brass posts and two writing stations. It stands 1.05 m off the back wall (`BOOK_WALL`), so Sal Brennock stands between it and the wall.
- **The boards** hang on the back wall, 1.7 m wide in brass frames under a stepped gilt cornice: THE LINE on one side (each game on the air, both clubs and prices, Puck or Ball, a shut game struck through, or NOTHING ON and BACK SOON) and THE BOOK on the other (who's at the window, open or shut, and the limits). `furn_casino_book` carries `flags.book_window`, and `plugins/bookie` answers `room.boards` for it and fires `room.boardChanged` when a price lands, a book shuts or a game ends. The boards are in the room's mesh, which is built again only when the book changes (`freelookBoard`).
- **The set.** `furn_casino_book_screen` is a 3 m public TV on the back wall between the boards, at the boards' height, on channel 7.
- **The lounge.** A chesterfield, two wingbacks and a cocktail table face the set on their own carpet.
- **The slips.** The window's card (`client/shared/room-acts.js`) offers Odds, then a ₵50 slip on each side of each open game (`punt 50 <team>`), then Slips. The price on the slip is the one `punt` reads when it writes it, so nothing in the picture decides a bet.
