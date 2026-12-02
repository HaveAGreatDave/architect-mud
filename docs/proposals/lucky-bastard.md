# The Lucky Bastard, rebuilt

Status: built (the GLASS model, its neon, the floor in ROOM, the slot machines' reels, the poker felt and the book's board).

The Lucky Bastard at 922,910 on Marrow Street is a 1930s picture-palace front that has been let go. The casino inside is the same: slots, Margo's poker felt and Sal Brennock's book on the Deadball and Clusterpuck broadcasts.

## Phase 1: the building (built)

The `neonvig` arm in `client/game/js/panels/glass/models/downtown.js`, bound by name (`theluckybastard`, `noKit`, so the arm draws every sign itself).

- **The mass.** A black faience plinth, the plum render house (`ty_vig`, whose stucco is coming off), a cream faience cornice and two setbacks.
- **The front.** Six fluted faience piers with stepped caps (the third has lost its cap), faience panels between them with gilt chevrons, a tile gone to the brick in each and a rust stain run down from the cornice.
- **The pylon** over the doors, stepped at the top, with a mast and an aviation light. It carries the name sign.
- **A sunburst** of gilt rays over the doors, a brass marquee on two chains with a lightbox band (POKER, SLOTS, THE BOOK) and eleven bulbs under its lip, two of them dead. Bulbs run up both edges of the pylon.
- **The doors** go through `drawEntrance`, so ROOM's street door stands in them.

Sizes come from `LB` in `downtown.js`, never from `fh`/`h`, so the rooms fitted in phase 2 don't move when the tile's seed does.

The signs are `client/game/js/panels/glass/casino-neon.js`, registered with the neon kit: `casino.luckybastard` (a horseshoe, LUCKY in magenta, BASTARD in gold, one letter to a line) and `casino.marquee`, and the blade off the corner pier: a tall board with a round top, CASINO down one face and 幸運混蛋 ("lucky bastard") down the other (`casino.blade.en`, `casino.blade.zh`). The B of BASTARD is always dead, and the C of LUCKY stutters for about a second in every seven. The neon kit's `dead` now takes a comma-separated list, so a sign can have more than one tube out.

New palettes: `ty_vig_faience` and `ty_vig_faience_dk` (stone) and `ty_vig_brass` (brass).

After editing the arm, run `npm run shapes:bake` and `npm run lite:bake`.

## Phase 2: the room (built)

`zone_casino_interior` carries `flags.room`: 14 by 13 m and 4.5 m high, inside the model's 15 by 14.3 m. Its street is north (`face: 0`), and the glass doors are in the middle of the front wall, as on the model. It has no window. Spots run from the front wall (v 0) to the back (v 13).

- **The walls.** Plum flock to a tarnished brass dado rail at 1.1 m, smoke-brown plaster above it, and the house name in pink tube over the back wall. SLOTS is in gold over the machines, there are plates saying NO MARKERS, STAFF ONLY and HOUSE KEEPS 7%, and the steel door with no handle is in the back wall behind the machines.
- **The left wall.** The three slot machines (Lucky Seven, Double or Nothing and the Widow Maker in wood), then the card machine.
- **The middle right.** Margo's felt, four chairs and the green card-room lamp over it.
- **The back wall.** Two ticket windows (`boxoffice`): the cashier's cage (`furn_casino_cage`, where Isolde Farrow stands, `flags.post`) and the book (`furn_casino_book`, where Sal Brennock stands).
- **The rest.** Two ceiling fans, schoolhouse globes, a dead payphone, a hang of old winners' photographs and litter round the machines and the felt.

The slot machine is a new form, `slots` (`prop`, 0.72 by 0.7 by 1.85 m, drawn in `gl/room-stadium.js` beside the card machine). It's an enamel cabinet edged in chrome, with a lit topper lettered with the row's `look.label`, three reels behind glass with the pay line, a coin tray and a pull handle. `look.wood` cases it in wood. The reels stand still until phase 3.

Lighting was already wired: the zone has its power zone, its light and its junction box.

## Phase 3: slot machines in 3D (built)

- **Each machine is its own target.** `spin widow 50` plays the Widow Maker; a machine's furniture id works too, and so does the pull-again link. Bare `spin` plays the machine you last played in the room. The card on the Room Stage offers Spin (the machine's default bet), Spin ₵25 and Spin ₵100.
- **The server decides, the picture follows.** `plugins/slots` keeps each machine's last pull in RAM (its reels, a count and the server's time) and answers `room.boards` with it, and each pull emits `room.boardChanged`. That's the seam the poker felt and the chess boards already use, so `room_view` carries the last pull and `room_board` carries each new one.
- **The reels** are `client/game/js/panels/gl/room-slots.js`, posed into the Stage's props layer each frame beside the poker felt. Each reel blurs, slows and stops in turn (0.9, 1.35 and 1.8 s after the pull) on the server's symbol, the pay line lights when the pull paid, and a jackpot flashes the topper for twelve seconds. A pull the room hears of more than 2.5 s late shows already stopped. Its window numbers (`REEL`) copy the cabinet's in `room-stadium.js`, so move them together.

Payouts are unchanged. A room walked in GLASS (one-world) draws neither the poker felt nor the reels; both are the Room Stage's.

## Phase 4: poker in 3D (built)

This was already built: `gl/room-poker.js` draws a hand of hold'em on any `poker` table from `gametable`'s state. Phase 2 gave Margo's felt its `look.form: 'poker'` and spots for the table and its four chairs, which is all the room needed.

## Phase 5: the book in 3D (built)

- **The board.** `furn_casino_book` carries `flags.book_window`, and `plugins/bookie` answers `room.boards` for it: each game on the air, both prices and records, and whether the book's open. With no bookie in, it's empty. The plugin fires `room.boardChanged` when a price lands, when a book shuts and when a game ends.
- **The slate.** `bookBoard` in `gl/room-stadium.js` chalks it over the window in a brass frame: THE BOOK across its head, then up to four games as each side's club and price. A shut book is struck through, and the slate reads NOTHING ON or BACK SOON when there's no game or no bookie. It's in the room's mesh, and the Stage rebuilds it on each change, a few times a game.
- **The slips.** The window's card (`client/shared/room-acts.js`) offers Odds, then a ₵50 slip on each side of each open game (`punt 50 <team>`), then Slips. The price on the slip is the one `punt` reads when it writes it, so nothing in the picture decides a bet.
