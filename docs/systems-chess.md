# Chess — as built

**STATUS: BUILT.** Full legal chess on a two-seat table. In a room walked in GLASS you play on the
room's own board ([below](#playing-on-a-rooms-own-board-as-built)); elsewhere it's a canvas-rendered 3D neon
board in the area pane, or an ASCII board in the log. The opponent is Stockfish where the NPC asks for it, or
our own alpha-beta search. Lives in
`plugins/gametable/` alongside poker, sharing one seat/persistence layer.

You can sit down alone: `summon` calls a `flags.chess_player` NPC over to take the chair
opposite, walking them across the city if they aren't already in the room.

---

## 1. Why it lives in the poker plugin

Everything expensive about a board game in a MUD was already built for the felt: seats and
buy-ins, spectators, disconnect retention, a host NPC who walks to the table, the pane
push, and the dirty-checked persistence that keeps an idle table from waking Neon's
compute every ten seconds.

`GameTable`'s header claimed it "contains no game rules", and half of that was true. The
seat/spectator/dealer/persistence half genuinely was game-agnostic; the lifecycle half —
`startHand()` posting blinds, `_onPhaseResult()` branching on flop/turn/river, chips,
auto-fold, bot tilt — was hard poker. So the split was made real:

| File | Holds |
|---|---|
| `table-base.js` | `TableBase` — seats, buy-in, spectators, host NPC + pathfinding, bubbles, `pushPaneAll`, sfx, `_persist`. **No rules.** |
| `game-table.js` | `GameTable extends TableBase` — every line of Hold'em lifecycle, unchanged |
| `chess-table.js` | `ChessTable extends TableBase` — turns, selection, draw offers, the wager, forfeits |
| `tables.js` | The registry. `game_tables.game_type` finally decides something |

**`game_type` was stored and never read** before this — every row became a felt regardless
of what it said. `tableClassFor()` is now the one place that decides, and an unknown type
falls back to poker rather than throwing: a typo in a content file should cost you the
right game, not the plugin's boot.

A subclass must provide `paneType`, `renderPaneFor(pid)`, `_checkAutoStart()` and
`_checkGameViable()`; it may override `inTextMode(pid)`, `sfxType`, `buyInFor(player)` and
`static MAX_SEATS`. Chess sets `MAX_SEATS = 2`.

### Two deliberate differences from the felt

- **No dealer is required.** Poker refuses to deal without one. Two people can play chess
  on a bench, so the host NPC is decoration here — `_dealerSay` already no-ops when
  nobody is present, and `_checkAutoStart` never gates on it.
- **There are no blinds — there is a minimum bet.** Chess has no betting rounds to escalate,
  so the felt's small/big blind pair means nothing here. A board has one number,
  `config.minBet` (default **100**, alias `config.stake` for rows authored before the
  rename), and both sides put up exactly that: `buyInFor()` returns it, winner takes both, a
  draw returns them. `minBet: 0` is a free board and skips TableBase's credits path entirely
  — no escrow, no payout, no refund branch. The dev panel's Games tab shows chess boards a
  single **Minimum bet** field (`POST /gametable/tables/:id/minbet`) instead of
  Blinds/Buy-in, and no dealer line.
- **Every game is played for it, not just the first.** The seat is funded at sit-down by
  TableBase's buy-in, and `_settleStake` empties it — so `startGame` runs `_collectStakes()`
  first, topping each seat back up to `minBet` before `_begin()` deals the pieces. A player
  who can't cover it is stood up; an NPC who can't busts out. Without this the rematch was
  free.

---

## 2. The rules (`games/chess.js`)

Full legal chess: castling including the through-check rule, en passant with its one-move
window, promotion (four ways), check/checkmate/stalemate, threefold repetition, the
fifty-move rule and insufficient material.

Board representation is **0x88** — a 128-entry array where a square is off-board iff
`(i & 0x88)`. That one test replaces every rank/file bounds check, which is why the sliding
pieces are eight lines instead of forty. **Index 0 is a8 and 119 is h1, so White advances
toward LOWER indices** — the single most common source of confusion when editing this file.

Positions are plain objects and `applyMove` returns a NEW one rather than mutating. Nothing
unmakes a move, which costs some allocation and buys the guarantee that no search bug can
corrupt the live game.

**Correctness is proved by perft**, not by inspection: node counts match the published
values for the start position (to depth 4), Kiwipete (to depth 3) and the en-passant-heavy
position 3 (to depth 4). Any change to move generation must still match those, and a perft
that drifts by even one node is a real bug.

`toJSON()` is FEN + the SAN log, so a stuck `game_tables.state` row is readable by eye.

### Two traps already sprung

- **`startFen` is stored separately** because the repetition count runs over the starting
  position followed by every position after a move, and the opening position lives nowhere
  in `history`. Counting the live board separately instead double-counts the last move —
  a "threefold" that fires on the *second* occurrence. It took a regress case shaped like
  `Nf3 Nf6 Ng1 Ng8` twice to see it.
- **Castling rights are lost by CAPTURING a rook on its home square**, not just by moving
  one. Miss that half and an illegal castle happens several moves later with nothing on the
  board to explain it.
- **A dead en passant square isn't part of the position.** The FEN writes one after every
  double push, so the position after `e4` never matched itself later and a threefold came
  two plies late. `repetitionKey` drops the square unless a pawn can legally take there.

---

## 3. Input — and why the verb is `move`

`move` is an engine verb (`server/engine/commands/movement.js`) with `go`/`enter` as
aliases, and plugins beat engine builtins. So `gametable` claims it and **falls through**
— exactly the pattern `raise` (vs. the stat command) and `evict` (vs. admin housing)
already use in this file.

The guard is deliberately narrow. `cmdMoveRouter` returns `undefined` — handing the verb
back to the engine — unless *all* of: you're at a chess table, a game is live, it's your
turn, and the input parses as a legal move. **`move north` must never be eaten**, and a
direction never parses as a chess move.

`parseMove` accepts SAN (`Nf3`, `exd6`, `O-O`, `e8=Q`, with or without `+`/`#`), the
coordinate form (`e2e4`, `e7e8q`), and the spellings people actually type for castling
(`0-0`, `o-o`, `OO`). An unqualified promotion means a queen. A genuinely ambiguous SAN is
**refused rather than guessed** — picking one of two knights for the player is worse than
asking.

`chessmove` is the unambiguous long form; `chesspick` is the first half of a board click.
`board` re-reads the position and `threats` reads the danger in it — both are pulls, and
§5 is why.

---

## 4. The board (`render-chess.js`)

Server-rendered HTML, like the felt. The client holds no board model and decides nothing —
`table_update` in `dispatch.js` hangs the HTML in the area pane, and squares carry
`.poker-cmd` with a literal verb string, so the existing delegated listener in `main.js`
drives the whole thing with no client code of its own.

**The board you actually see is drawn in 3D** by `client/game/js/panels/chess3d.js`, not by
the CSS. `table_update` hangs the server's HTML as before, then `mountChess3D()` reads the
board back out of that markup — `.chess-sq[data-sq]` for the squares, the `.chess-piece`
classes inside them for the men — and replaces the stage with a canvas. **The server's flat
board is still the source of truth and still the fallback**: if the renderer can't run, what
stays on screen is a working board, which is why the mount runs *after* `setAreaPane` and
never instead of it.

The 3D is done **the way the flight sim does it** (`panels/windshield.js`): no WebGL, no
library, no build step. A camera that projects a world point to the screen, depth-sorted
face sinks painted back→front (a 2D context has no z-buffer), and per-face lighting off the
face normal. The one divergence is that windshield queues *closures* — a building face can
paint itself a dozen ways — while every face here is a filled polygon, so the sink holds
plain geometry and skips ~4000 closure allocations a frame.

**There are THREE sinks — slab, board and pieces — and every split is a bug fix, not
tidiness.**
Faces sort by their *average* depth, and a board square is a metre wide: the near half of a
square can sit in front of a piece standing on the square behind it while its average says
otherwise, so the square paints over the piece and **the piece vanishes**. Average-depth
sorting cannot fix that; the two objects genuinely interleave. What resolves it is that no
piece is ever *behind* the board — pieces stand ON the plane. So the board is painted first
and whole, then the pieces on top, ordered **per piece** by the depth of its base (exact for
anything standing on a plane) and only then per face within a piece. A piece's contact
shadow and emitter pad are emitted into the *board* sink, because they lie on the plane too.

The **slab** is the same argument run the other way, and it had its own symptom: the
underside is one quad spanning the whole board, so its average depth equals the average of
the 64 square tops *exactly*. Sorted together that's a coin flip, and when it lost, the
near-black underside painted over the entire checkerboard — **the board losing its squares
at certain angles**. The camera is always above the plane (pitch clamps well clear of 0), so
the slab is always behind the top; saying that outright is both correct and cheaper than
sorting. Each boundary between the three passes is an ordering **fact**, never a comparison.

**Pieces are surfaces of revolution.** A silhouette of `[radius, height]` pairs, spun around
its axis — which is how real chess pieces are made, and why a dozen numbers is enough to get
a shape that reads instantly. Only the two things that *aren't* lathes are special-cased: the
knight's head and the king's cross are extruded polygons on a lathed base, plus the rook's
battlements and the queen's coronet as rings of small blocks. **The knight is the one piece
whose orientation matters**, so it's the one piece turned to face down the board.

**Rendering is on demand.** The scene is static between moves, so it redraws on a camera
change or a pane update and otherwise costs nothing — that is what makes 4000 faces in a 2D
context affordable. There are exactly **two** exceptions, both of them things that must keep
moving after the input that started them: a piece dangling from the cursor, and a king in
check. Each runs its own rAF loop and **each stops itself** the moment it settles.

**Playing and looking are separate gestures**, and conflating them is a bug, not a
simplification: when one press both picked a piece up and swung the camera, the few pixels
of drift between pressing and releasing on a piece read as an orbit and **the move never
fired**. So on a mouse, **left is the game and middle/right are the camera** — left-dragging
over empty board still orbits, because it's the discoverable gesture and costs nothing once
a press that starts on a playable square is claimed by the game before the camera sees it.
Touch has no buttons to split on, so it splits on **finger count**: one finger taps to play
and drags to orbit, two fingers pinch to zoom. A tap is judged by distance travelled, not by
what it landed on — there is only one element and it's a canvas. Wheel zooms; the view bar
is the keyboard-free route to the same camera and the way back from a wild orbit.

The camera lives in `localStorage` and **survives the remount that happens on every single
move**, which is the thing that would be maddening to lose.

### Picking a piece up

Because the camera is on middle and right, **left is free for the whole duration of a press**
— so a piece comes off the board and **dangles from the cursor**, trailing the hand and
swinging when it stops. It also *removed* a rule: a left-press that wandered more than a few
pixels used to be discarded, which is exactly the gesture a player makes when they try to
drag.

The drag **decides nothing**. Mousedown fires the same `chesspick` a click sends, and the
squares the server marks `chessmove` in reply are the only ones the drop can land on. Drop
anywhere else and the piece goes back down via the selected square's *own* `chesspick none`
— a verb the server wrote, not one this file invents. Drop where it started and nothing is
sent at all: that's a click, and a click leaves the piece picked up with its targets showing.

Three things are load-bearing:

- **The drag is module state, not input state.** The server's reply to your own pickup
  remounts the entire pane, rebuilding the canvas and every listener. Anything living in the
  input closure would drop the piece out of your hand at the exact moment the board lit up
  its targets — so the drag survives the remount and re-adopts the fresh listeners, and the
  mount cancels it only if the piece is genuinely gone.
- **A drop can beat the round trip.** A fast drag releases before the server has said where
  the piece may go, and resolving that against a board with no targets on it would silently
  eat a move the player made correctly. So a drop that lands before the update is **held**
  and cashed against the board that arrives.
- **The swing is a pendulum, not an animation curve.** The target tilt is proportional to
  hand *speed* and a spring chases it, so the overshoot when the hand stops is what reads as
  weight. It rotates about a hang point above the piece's crown — rotating about the base
  would be a piece leaning, not a piece swinging. A dashed tether to the plane is the only
  depth cue something not touching anything has.

The inverse projection this needs is **closed-form for a point of known height**, which is
all a drag requires: the hand travels on a fixed horizontal plane, so the cursor ray meets it
exactly once and the answer falls out of `project()`'s own algebra.

**The hand travels on the BOARD plane, and only the piece is lifted off it.** The first pass
carried the hand at hover height instead, and that is what made the drop feel broken anywhere
but straight down: a cursor ray meets the hover plane and the board plane at two different
places — several ranks apart at a low pitch — so the piece hung visibly over one square while
the ring lit on another, and **the middle of a tile, which is exactly where a player aims,
could resolve to a square nowhere near the piece in their hand**. The fix isn't a smarter
pick, it's deleting the second plane. Cursor, tether foot, ring and drop are then one square
by construction at every angle, and `HOVER` is free to be whatever looks carried because it
can no longer affect where anything lands. The smoke asserts the agreement **through
`moveDrag` itself** rather than re-unprojecting, because the bug *was* the height that call
site asked for.

### Check and checkmate

The two moments in a chess game that are **events rather than positions**, and the flat board
could only ever colour a square for them.

**Check** throws a red shockwave off the king's square and puts a hard shudder through the
king itself, rocking on its own foot. It's a warning, so it's over in about a second and the
standing position is untouched. It fires **once per new check** — re-rendering the same
position (a chat line, a resize, the opponent's clock) must not re-bang the drum.

**Checkmate topples the king.** It is the oldest gesture in the game and the one thing a 3D
piece can do that a 2D one cannot: it pivots on the contact edge of its own base and falls
toward the near edge of the board — toward its own player, the way a resigning hand tips a
king — accelerating rather than eased, with one small bounce when it lands. Unlike the check
shudder it is **permanent**: the loop stops with the king down, because the position it fell
out of is the record and a king that stood back up would be erasing it. A red wash comes up
over the board with it, painted as a screen-space quad rather than emitted into the board
sink — one quad spanning all 64 squares has an average depth *identical* to the average of
the squares, which is the same coin-flip sort that once cost the board its checkerboard.

**How it ended is a class, not a sentence.** `statusHTML` marks a checkmate with
`chess-status-mate`, because a king can be standing in check when its player *resigns* —
"the king is attacked and the game is over" is not the same fact as "checkmate", and the
board must not topple for the first one.

The swing, the shudder and the topple are the same operation — a rotation about a pivot —
about three different points, which is the whole reason the second and third were cheap.

**The set is lit metal, not painted plastic**, and three things do that work. The **ambient
floor is low** (0.10), so faces turned away from the key light fall into the dark instead of
sitting at a flat pastel — a high ambient is what made the first pass look like a toy. A
narrow **specular** and a **rim** term give the polish, with the rim cool-shifted toward the
team colour rather than white, because an edge turning away from the key should catch the
room and the room is a neon one. Each piece then carries a **lit core band** let into its
waist — its own emitter, and the only light on a piece that doesn't come from outside it —
plus **contour rings** up the body, the tool marks of the lathe that turned it. Every piece
stands on a hex **emitter pad**, so it reads as docked into the board rather than resting on
it. Contour rings are stroked **once per ring, not per quad**: the per-quad version drew each
line twelve times over and cost 3000 stroke calls a frame against 384 now.

**White reads cyan and Black reads magenta** — the two ends of the room's own palette, read
from the pane's own CSS variables rather than hardcoded, because literal white-on-black loses
the black army entirely at this brightness.

**Nothing in the scene is a literal hex.** Every colour — deck, slab, rim light, etching,
target discs, coordinates, the check shockwave, the floor glow — is mixed at mount out of the
**active theme's** palette (`--cyan`, `--purple`, `--accent`, `--green`, `--red`, `--yellow`,
`--bg`), so a player on a different `[data-theme]` gets a board built out of their own room
rather than one pasted in from someone else's. `readColors` resolves them once per mount and
everything downstream mixes from those.

The mixing is where the groove is, and it's one number: **the board runs a diagonal ramp**.
Light squares go `--cyan` → `--purple` corner to corner; dark squares run the same ramp
*inverted* at a fraction of the strength, so the two cross in the middle; the etched grid runs
it backwards again so the lines stay visible at both ends instead of fading out wherever the
deck brightened. The **slab's rim light** steps the same hue there-and-back across its four
sides (`0, ½, 1, ½` — a there-and-back so the seam where the last side meets the first has no
jump), which matters because that strip is the only colour still on screen when the camera is
nearly edge-on.

**Coverage: `npm run chess3d:smoke`** (in `pretest:regress`). Same bar and same reason as
`shapes:smoke` — a canvas renderer whose only execution path is "a player happens to be
looking at it" has no coverage at all. It draws a full board with every piece type, both
colours and every square state across six camera angles including both pitch clamps, and
checks that picking returns a square. It proves the board *draws*, not that it looks right.

It also drives the two moving parts, because neither is reachable from the DOM. The **drag**
is round-tripped against the forward projection — unproject a screen point at board height
and it must land inside the square picking says is under it — then a hand is dragged across
the board and the pendulum swung to rest, asserting it stays finite, stays inside its clamp,
and that the piece is drawn *once* (in hand, not also standing). The **effects** are scrubbed
across their whole timeline a frame at a time, since the topple is the one transform here
that moves through a full right angle and can invert geometry; the assertions are that the
shockwave is really in the face sink and that the mated king actually moved.

Selection is **server-side and two-step**: `chesspick e2` marks a piece and re-renders with
its legal destinations lit, then a destination click sends the whole move. The extra round
trip buys the legal-move glow for free and keeps the rule that the client never computes
legality. An empty destination gets a floating dot and an occupied one gets a capture ring —
two marks, because "go here" and "take that" are different decisions.

The board flips for Black, so you always look across it from your own side.

### Talking across the board

`say` at a table is intercepted into `playerSay` on **`TableBase`** — which chess has shared
all along — so the bubbles were already being collected. Chess simply never drew them, and a
line spoken across the board went to the log and nowhere else. Rendering them was the whole
fix.

Chat rides the **rail**, which is this board's answer to poker's seat: each player has exactly
one and it is unambiguously theirs, so there is no seat geometry to solve. The near rail's
bubble opens upward and the far rail's opens down, both tails pointing back at whoever spoke,
on the same paper and the same 7-second timer as poker's. It hangs off the rail **right**,
into the width the rail never uses — name and captures sit hard left — so it covers a corner
of the board rather than its middle and the two players' bubbles can't collide.

The `z-index` on `.chess-rail` is load-bearing, not decoration: `.chess-stage-wrap` is a
positioned box holding a transformed stage or a canvas and the top rail comes *before* it in
the DOM, so without it the far player's bubble paints behind the board it's meant to be over.

---

## 5. The written board (`text-chess.js`)

Chess is on the **minigame axis** (`prefersTextMinigames`) by the classification rule: delete
the surface and the player is stuck. The preference is the **same one the felt uses** — a
player who reads poker in the log reads chess in the log, and there is no second switch to
find. It is latched at sit, never read from a tick.

The log gets the whole game, not a summary: an ASCII board at the start, every move as it
lands, the result. If the record in the log isn't enough to keep playing from, the rung
isn't done. `board` prints the position **in both views** — "let me look at it again" is
exactly as reasonable a request with the pane up as without it.

Letters, not glyphs, in the text board: a screen reader says "capital R" and "R"
differently, and `♜` is read as nothing useful at all. Two columns per square, because a
single-column board is unreadably narrow.

### Push a move, pull a position

The board used to be re-sent under **every half-move**, and that was the one thing wrong
with this rung. `#output` is the ONE live region ([systems-display-mode.md](systems-display-mode.md)),
so a re-sent grid is twelve lines spoken again for a position the reader already has, with
the single new fact — what the opponent played — buried at the top of it. Twice a move pair.

So `narrateMove` pushes the **move and its consequence** (`Karla plays Nf3.` · `— check.`
· `▶ Your move.`) and nothing else, and the position is **pulled** with `board`. The rung
contract is untouched: the move stream is a game record you can play from, and `board`
reconstructs the position at any point. Captures are deliberately *not* repeated in the
push — `handleMove` already says "X takes the knight" to the room, and the room log is the
same log.

Two reads close the gap that leaves:

- **`piecesLine`** — every occupied square by side, grouped (`White: king e1, queen d1,
  rooks a1 h1, pawns a2 b2 …`), appended to the pulled board. This is how a player who
  can't see a grid actually holds a position: thirty named facts, not sixty-four cells to
  scan for dots.
- **`threats`** — what of yours is attacked (and whether it's undefended), what of theirs is
  free, and whether you're in check. The pane gives danger away for nothing — a ring round
  a piece reads as threatened at a glance — so the written board owes the same answer or
  the text player is the only one at the table playing blind. It reports the **position,
  never advice**; an opponent-side piece that's attacked *and* defended is a trade, not a
  threat, and listing every one of those is the noise this whole section is about.

The destination list from `chesspick` marks captures the same way the pane does with its two
marks (`From d4: d5 · e5 (takes pawn)`).

---

## 6. The opponent (`bot-chess.js`)

Negamax with alpha-beta, material plus piece-square tables, ordered captures-first so the
cutoffs actually fire.

Three rules shape it:

1. **It must never stall the tick.** The search is capped by `NODE_BUDGET` (12,000) checked
   *inside* the recursion, not by depth alone. A bot that thinks for four seconds has frozen
   the server, not just its game. Regress asserts a move comes back inside 2s from an
   opening, a middlegame and a pawn ending.
2. **It must be beatable.** `CHESS_PERSONAS` set depth and a deliberate per-move blunder
   rate (`patzer` 0.35 → `shark` 0.02). An opponent that plays perfectly at 2 ply is duller
   than one that hangs a rook, and a table nobody can beat is a table nobody sits at twice.
   It never blunders a *forced* move, and regress pins that it takes a mate in one.
3. **It holds no world state.** Given a `ChessGame` it returns a move string — the same
   string a player could have typed.

Mate scores include the depth so mate-in-one beats mate-in-three; without that term the bot
sees them as identical and can shuffle forever.

### Stockfish (`stockfish.js`)

An NPC whose `flags.chess_persona` says `engine: 'stockfish'` with an `elo` plays by Stockfish, and John Akerson
does, at 1200. `chooseBotMove` asks it and falls back to the search above if it isn't installed, fails to start, takes
too long or answers with something illegal, so a game never stalls. An answer that comes after the game has ended or
moved on is dropped.

- **It's a separate process.** One child is started at the first move asked for, searches one position at a time, and
  stops after a few idle minutes. A search is limited by nodes as well as time. The event loop's p99 delay was the
  same with it thinking as with nobody playing (19 ms and 21 ms, measured 2026-12-15).
- **It's GPL-3.0, so it's never committed and never served.** `npm run chess:engine` (and `postinstall`) fetches it into
  `vendor/stockfish/`, which git ignores. Don't import it, bundle it or send it to a browser.
- **A solo game doesn't use it.** A regular playing themselves stays on our own search.
- **Under 1320 it slips.** Stockfish's own Elo scale stops there, so a lower `elo` plays at 1320 and now and then makes
  the move that looks best with no thought for the reply (`slipChance`). `slip` on the persona sets that rate by hand.
- **Measure, don't guess.** `node scripts/chess/elo-match.mjs '<persona json>'` plays a persona against Stockfish at a
  known Elo. Akerson came out at 1188 over 800 games (95%: 1162 to 1213, 2026-12-16). The number is on Stockfish's scale, not Chess.com's.

**An opening book.** `chess_persona.book` names a file in `data/chess-books/`: positions a real player has met, and how
often they chose each move there. It's played first, by those odds, until the game leaves it. Akerson's is built from the
real John Akerson's public Chess.com games since January 2025, at his suggestion: the Vienna as White, the Caro-Kann and
the Slav as Black. It holds positions and counts, no names. Refresh it with
`node scripts/chess/build-book.mjs john_akerson john_akerson --since 2025-01`. A book changes a persona's strength (his is
worth about 50 Elo, so his `slip` is 0.075 and not the 0.05 that 1200 gives), so measure again after.

### Getting it into a chair

The search above was written long before anything could seat it. What seats it now is
`summon` (also `deal`/`call <name>`), the same verb poker uses — because **calling somebody
over is the same act in both games**, so the walk-over lives in `TableBase.summonBot` /
`stepIncomingBots` rather than being written twice. It was lifted out of `GameTable` for
this; poker kept only what actually differs, which is money.

The subclass seams are `botIdFor(npc)`, `seatBot(npc)` (each game owns its seat row) and
`_botPreflight(npc)` — everything that must be settled *before* an opponent sets off, so
nobody crosses the map only to be turned away at the seat. A table that overrides nothing
has no AI opponents at all.

| | Poker | Chess |
|---|---|---|
| Pool flag | `flags.poker_player` | `flags.chess_player` |
| Strength/style | `flags.poker_persona` | `flags.chess_strength` (a `CHESS_PERSONAS` key), or `flags.chess_persona` to override fields |
| Bankroll / cooldown | `flags.poker_bankroll`, `flags.poker_cooldown_until` | `flags.chess_bankroll`, `flags.chess_cooldown_until` |
| Preflight | bankroll, buy-in, bust cooldown, a backer's restake | the same, on chess's own keys |

The rule worth knowing: **a bot must bring its own money or the board mints credits**. An
NPC's stake comes out of `flags.chess_bankroll` at `seatBot` and its winnings go back there
at settle — the same bankroll/backer/bust-cooldown model the felt uses, on any board with a stake. An opponent who can't cover the minimum is restaked by a backer
if it's off cooldown, and busts out (cooldown, stands up) if it's cleaned out mid-session.
Both games write those flags through one `TableBase._saveBotFlags()`. Regress pins the seat,
the debited bankroll and the cooldown refusal.

Two smaller rules: an NPC's AI is frozen while it sits (and **thawed on leave**, or a
summoned opponent is stuck in the chair for an hour), and when the last human stands up any
bot still seated stands up too — an AI waiting alone at a two-seat board is a seat nobody
else can take.

The opponents themselves are ordinary content: `npc_iolanthe_krebs` (`shark`) and
`npc_aldo_ferro` (`patzer`), both resident in the Solenne, giving the room a game you can
lose and a game you can win.

---

## 7. Endings, the clock and the wager

| Ending | What happens |
|---|---|
| Checkmate / stalemate / 50-move / repetition / insufficient material | Called on the board by `_checkGameEnd` |
| `resign` | Instant, no confirmation |
| `offerdraw` → `acceptdraw` / `declinedraw` | A move implicitly declines an outstanding offer |
| Clock out twice in a row | Forfeit |
| `rematch`, once it's over | The next game starts when both have asked |
| `leave` mid-game, or a disconnect that outlives `SEAT_RETAIN_MS` | **Forfeit, stake included** |

Walking away forfeiting is deliberate: a losing player must not be able to save the wager
by closing the tab.

A win takes both stakes, a draw returns them. Seat chips are zeroed *before* the payout so
`leaveTable` can never pay the same stake twice. Colours alternate every game.

**A rematch** (as built). However a game ends, the final position stays on the board and both players are offered
another: Rematch on the strip over the board and on the flat pane, or `rematch` typed. The first to ask waits
("Waiting for Ann"), the other is told ("Ann wants a rematch"), and when both have asked the men are set out and the
game starts 1.5 seconds later with the colours swapped. A stake is put up again, so the button says how much, and
somebody who can't cover it is told so. An opponent the server runs always says yes. If either player gets up or leaves,
the offer is off, and `rematchDelaySecs` (12) after the end the board is set out for whoever sits down next. Until
2026-12-28 the next game started by itself after those 12 seconds, with nothing on screen to say it would.
`ChessTable.askRematch` is the rule and `rematchState` is what the room and the pane read (`again` on the board).

---

## 8. Content

| Thing | Where |
|---|---|
| **Bishop's Blend**, the Solenne's coffee house | `content/zones/zone_solenne_salon.json` |
| Lift button + both connection files | `zone_solenne_elevator.json`, `content/connections/conn_solenne_*_salon*.json` |
| Table + two club chairs (`flags.game_table_id`, `flags.seat_idx`) | `content/furniture/furn_solenne_chess_*.json` |
| Lamps + power | `furn_light_zone_solenne_salon.json`, `content/power_zones/zone_solenne_salon.json` |
| Akerson's table + chairs in the penthouse | `content/furniture/furn_penthouse_chess_*.json` |
| A table's rules (stake, clock, regular) | `flags.game_config` on the table's furniture. A `game_tables` row, where there is one, wins key by key; the two seed scripts aren't needed any more |

The coffee house's table is the one for two players: a free board (`config.minBet` 0) by the west glass, with a club
chair either side of it. It was ₵ 100 a side until 2026-12-28, which turned away guests and anybody without the money.
A board that says nothing still asks for 100.

### A table for any two players

A table with no `practice` regular belongs to whoever sits at it. The first to sit waits, and the strip says so
(`waiting` on the board); when the second sits, the game starts four seconds later, for nothing or for `minBet` each.

- **A chair is a seat.** `boardOf` sends `chairs` (`{ seat: furniture id }`), so Sit down on the card names the very
  chair. Typed by a name the chairs share (`sit club chair`), it's the first one nobody is in.
- **Each player is drawn in their own chair** (`chessTablePeople` in `index.js`), since the room works a chair out by its
  name and two that share one put both players in the first.
- **The set faces White.** The colours swap each game, so `turned` is worked out from which side of the table White's
  chair is on (`seatAtBack`).
- **Getting up.** With no game on, the chair is free for whoever wants it next. In a game the seat and the clock stay
  yours, and sitting back down carries on; still up when it ends, the seat goes then (`setAway`).
- **Seats go about 0.77 m from the middle of the board**, as Akerson's do. At 0.88 m a player's arm stopped short of
  their own back rank.

`summon` still brings an NPC over to a table like this, if nobody else comes.

### A table with a regular (`chess-practice.js`)

A table's config can name a regular: `practice: { npc, chair, tier }`. John Akerson's board in
the Solenne penthouse is the one to copy (`flags.game_config`, `minBet: 0`).

- **Alone, they play themselves.** While nobody is seated and the regular is in the room, awake
  and off shift, they sit in `chair` (a furniture id) and play both sides, a move every 9 to 22
  seconds, at hustler strength with fewer blunders. That game is RAM only: never persisted,
  never staked, never the table's `game`. A finished one stays up 45 seconds, then they set up again.
- **They don't live there.** They get up when `npc.homeroom` names another room of their home, or says
  they'd be out (`plugins/freetime`), and when their shift or their show calls them; the men stay where
  they are. Fixed hours at the board are the NPC's `flags.home_routine`: John Akerson's are 09:00 to
  12:00, 15:00 to 18:30 and 00:30 to 02:00, game time. A game against a player is finished first.
- **They talk about it.** Every couple of minutes, with somebody in the room, they say a line from
  their own `flags.chess_lore`. Akerson's are real chess history (Morphy, the Immortal Game,
  Capablanca, Reykjavik, Deep Blue), told the way he'd tell it.
- **They play you if they like you.** Sit opposite and they sweep their own game and take the real
  seat (`seatBot`) if they know you at least as well as `tier` (a relations tier, `known` when
  unset). Otherwise they say no once and carry on. `flags.chess_lines.accept` and `.refuse` hold
  the words. The regular isn't a `chess_player`, so `summon` can't fetch them from elsewhere.
- **The room draws the board.** `room.boards` (a sync gather) puts `{ board, turn, last,
  practice }` on the table's piece in `room_view`; every move is sent as `room_board`, and the
  client draws the men where it says. `gl/room-chess.js` lays the position out in Staunton
  pieces on the `games` form: turned profiles in a tournament set's proportions, each with a
  head you can tell from above: a ball (pawn), a notched ring (rook), a cut mitre (bishop), a coronet and a brass bead
  (queen), a brass cross (king). The knight is turned about 45 degrees, so whoever owns him sees his profile. The men are
  boxwood and ebony and the squares maple and walnut, so no man stands on a square of his own tone. `chessManFaces` is
  the one drawing of a man, for the board, your hand and the ones taken. White sits at the table's front, a1 is dark, and the queen starts
  on her own colour. `turned` on the board puts White's end at the back instead, when White has the chair on that side,
  settled once a game. The Room Lab draws the opening on any such table, or `?board=` (64
  characters, rank 8 first).

**The men aren't in the room's mesh** (since 2026-12-28). With a game on, the room you're in is built with a bare board
(`{ live: 1 }` on the piece, `owRepiece`), and `chessMenProps` draws the men off the position as a batch of their own,
`room.chessMenExtra`, laid out again only when the position changes (`owChessMen`). Until then every lift and every
drop built the whole room again, which took up to half a second: a man you picked up stood on his square and in your
hand at once, and one you put down was nowhere till the room was ready. A set with no table behind it, and a game seen from the
room next door before you've been in, are still in the mesh. While the bare copy is going up the old one has men on it,
so `menOff` on the batch and on the copy keeps them from both being drawn. `room-chess-smoke.mjs` holds the two sets of men
to the same corners, facing and paint.

---

## 9. Regress

`plugins/gametable/regress.js` covers the rules directly (they're pure and DB-free) rather
than driving a live table. Pinned: the three special moves everyone forgets, both halves of
the castling-rights rule, pins, all five drawn endings, checkmate, turn order and
ownership, every input spelling, SAN disambiguation **in both directions** (a lone piece
must *not* be disambiguated — noise in the log is its own bug), the persistence round trip,
and the bot's legality/latency/mate-finding.

Perft lives outside the suite because depth-4 costs seconds; run it by hand after touching
move generation.

The renderer has no automated coverage beyond "it doesn't throw" — same gap the windshield
had before `shapes:smoke`. It renders from a stub table in about a second if you need it.

---

## Playing on a room's own board (as built)

A board in a room is played on the room's table itself, in a room walked in GLASS; the
flat pane isn't hung while either is open (`table_update` in `dispatch.js`). `client/game/js/panels/gl/room-chess-play.js`
is the hand both views share: press one of your men and drag him to his square, or click him (he lifts) and click
where he goes. Clicking him again, or off the board, puts him back. Either way it sends the typed `chessmove e2e4`,
and the server's `room_board` puts the real position back. It decides
nothing. `boardOf` carries `white` and `black` (player ids) and `over`, which is how it knows whose men are yours.

In GLASS the press is taken in `freelook-view.js owChessPress` before the cat's, the man in your hand is drawn on
`room.chessExtra`, and `room_board` reaches the room through `freelookBoard`. On the Stage it was the pointer handlers
in `room-stage.js` and the props layer.

- **The men.** `boardOf` sends `legal`, every square each man may go to, so the one in your hand lights his squares and
  a drop anywhere else puts him back without asking the server. A man's body counts as his square, since from a chair he
  stands in front of the ones behind. Men taken stand beside the board at the taker's right hand, a king in check has a
  red ring and a beaten one is laid down.
- **Castling and promotion.** Castle by moving the king two squares, and his rook goes too. A pawn put on the last rank
  waits there while the strip asks what he becomes: Queen, Rook, Bishop or Knight. Pressing the board, or getting up,
  takes him back.
- **A new board is a new piece object** (`freelookBoard`), never the old one changed: the building's copy of the room
  can hold the same objects as the view, and `owRepiece` builds again only when the two differ.
- **The chair.** Sitting at a `games` table leans your eye over it and narrows the lens till the board fills the picture
  (`owSit`), aimed so your own back rank is in it. A chess table is 0.64 m high so every square shows.
- **The table's cameras.** V, or View on the strip, goes round your seat, over the board, and from the side
  (`CHESS_CAMS`). You can play from any of them.
- **Turning the view** during a game takes a middle-button drag (`owChessLook`): from your chair it looks round, on a
  table camera it goes round the board. Otherwise the mouse moves nothing but the cursor. A finger still drags the view.
- **The strip** (`room-chess-hud.js`): whose move, your clock, check, the result, and View, Offer draw, Resign, Rematch and Get
  up. All but View are the typed verbs. F gets up too.
- **On a phone or a narrow window** the camera's touch layer owns the glass, so `bindChessTouch` has to bind first.
  `owProject` loads its own projection; when it borrowed the thermostat's, presses in a room without one did nothing.

`scripts/shapes/room-chess-smoke.mjs` plays every kind of move through the hand.

## A table's regular as the only opponent

A board with a `practice` regular (chess-practice.js) is theirs. `summon` there calls nobody else, and only while the
regular is home: alive, awake, off shift, and in the table's room, their `home_zone` or a room listed in
`practice.home`. They can be asked in conversation: a dialogue option gated on `{ "chess_home": true }` whose node
runs the action `CHESS_CHALLENGE` sits you down opposite them if you're in the room, walks them to the board if
they're elsewhere at home, and says their answer. An asked game skips the `tier` gate a walk-up sit-down has.
Once they've said yes they go to the board and stay home for it, for ten minutes or until you sit down.

**A yes brings them.** Saying yes gets them up (`getUp`): out of a chair, a pause, turning in or the start-up stagger,
which their own routine would otherwise sit out. They finish a trip to the bathroom first, and nothing takes them out
of a fight. Once you're in the chair and they're in another room of their home, `practiceTick` sends for them with
`summonBot`, a room a second (`fetchRegular`). It does the same for somebody they know well enough who only sat down.

**In your own words** (`chess-talk.js`). Typed in the dialogue box or said out loud, a line comes through parley's
`npc.request` hook. `readChess` reads it as `ask` ("chess?", "fancy a game?", "I bet I can beat you", "rematch"), as
`talk` ("who taught you chess?", "chess is boring") or as neither. An `ask` is the same challenge as the dialogue
option. `talk` gets `chess_lines.offer`, and a yes to that within a minute is a challenge too. Asked at work or out of
their home they say `chess_lines.out`. A plain "I don't want to play" is never taken for a yes, and neither is a line
about poker, music or a match on TV. Phrases go in the lists in `plugins/gametable/regress.js` when you add one.

Beat them and they take it badly: angry for 15 minutes (`setNpcMood`), less warm toward you (`practice.sore`,
default 12 warmth), and once you've got up they won't play you again till the 15 minutes are up. A rematch asked for
across the board, typed, pressed or said out loud, they always take, win or lose, with a line from
`chess_lines.againLost`, `againWon` or `againDrawn` (`chess.rematch`). Beating you makes them smug. Their
words are `chess_lines.challenged`, `challengedAway`, `offer`, `out`, `busy`, `sore`, `won` and `lost`; ChessTable emits
`chess.finished` with the result for this. John Akerson's board is the first.

## A regular's play, talk and hands (as built)

**Strength.** A persona may carry `quiesce` (plies of captures played out past the search's horizon), `budget` (nodes,
up to 60,000) and `ms` (a time cap, up to a second; node cost varies tenfold with the position). With `quiesce` the
root keeps its best score as alpha. The stock personas carry none of these and play as before. Akerson's
`flags.chess_persona` also names Stockfish (above); what follows is what he falls back on and plays himself with: depth 3, `quiesce` 3, 30,000 nodes, 300 ms, a 3% blunder: over 12 games against `hustler`
he won 10, lost 1 and drew 1, about 120 ms a move.

**Talk.** ChessTable emits `chess.moved` (the table, the mover, the move, the position before and after). The regular
sizes up each move with `quickEval` (bot-chess.js: material and placement with the captures on offer played out, so a
hung piece counts as lost) from their own side, and says a line from `chess_lines`: `yourBlunder` or `yourGoodMove` on
a swing of 220 either way off your move, `giveCheck`/`inCheck`, `myCapture`/`lostPiece`, `winning`/`losing` past 350.
`talkOf` (pure) lists everything worth saying, loudest first, and the first key with lines is used: also
`tookQueen`/`lostQueen`, `iPromote`/`youPromote`, `giveCheckAgain`/`inCheckAgain`, `comeback`, `slipped`, `trade`,
`iCastle`/`youCastle`, `openKing`/`openQueen`/`openOdd`, `myOpening`, `eyeQueen`/`eyePiece`, `endgame`, `ahead`,
`behind` and `even`. While he waits on you there's `slow`, `verySlow` and `yourClock`, and at the end `wonMate`,
`wonResign`, `wonForfeit`, `lostMate` and `drawn`. A line may carry `{piece}` and `{square}`, and none comes round again
till its key has run out. At most one line every 9 seconds, and the quieter keys are skipped about half the time.
Ambient small talk (plugins/ambient-life) leaves him alone during a game. Their mood follows: smug
when well up, annoyed when well down.

**Hands.** Anybody's move but your own, an NPC's or another player's, is played out by their hand before the board shows it
(`createChessActs` in `gl/room-chess-play.js`): the right arm reaches to the man (0.7 s), he comes off his square, is
carried in a low arc (0.85 s) and set down (the server's board shown), and the arm comes back (0.6 s). The hand's goal
is worked out each frame from the board and the clock, and the arm gets there by the figure's own two-bone reach
(`reach` in `figure-reach.js finishArms`, a room point turned into bind space by `room-people.js reachOf`). In GLASS,
whoever plays at a live board is drawn as the close-up figure (`closeupBodies` in `oneworld-people.js`) so they have
hands. They aren't in the crowd's list in the same frame, or they'd be drawn twice (`scripts/client/one-body.mjs`). A capture is two carries, the taken man first; castling is king then rook; a solo game is played the same way.
He looks at you most of the time and at the board when it's his move (`owChessWatch`), and sits with his feet under the
table (`sitTable`). He leans in as far as his arm needs to get there: `leanToReach` in `room-people.js` bends the back and brings that
shoulder round, worked out from the shoulder's distance to the man, so it eases in and out with the hand. Past 32° of
bend the arm straightens before the back goes further, and 49° is the most he bends. From a seat 0.77 m off, half the
squares on his side are within 2 cm of the pinch and the worst is 9 cm; on the far side it's 7 cm for half of them, and
the corner across his body is 32 cm past him.

**Waiting.** Somebody at a board with nothing to move rests on it the way people do (`gl/figure-rest.js`): forearms
crossed on the near edge, chin on a fist, a cheek in a palm, hands folded under the chin, one arm on the edge and the
other laid across the lap, or sat back with both hands in it. Each person has three they go back to, with others between, and
they change every 17 to 33 seconds off their id and the clock, never to the one they just had. A hand never goes past the
rail, the strip between the table's edge and the men. The elbow is what's placed: it goes on the rail, the trunk leans
until the shoulder is an upper arm off it, and the hand comes up to the chin from there. A move is made over the top of
it, and that hand goes back to its rest. At a board the idles come from `sitBoard` and small moments that use the hands
are left out, since a scratch or a look at the watch swept over the men. `__boardRest.only = 'chin'` holds everybody in
one rest, and `scripts/shapes/board-rest.mjs` is the gate. An armchair pulled up to a table counts as a seat at the
table, not a seat at home (`homeSeat` in `room-people.js`): until 2026-12-28 a player in a club chair got the sofa's
ways of sitting, one of which lays an arm along the chair's back.
