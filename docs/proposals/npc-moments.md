# NPC moments

**Status:** phases 1 to 3 and the phone built, with ten more moves, steps, pairs and the street (2026-12-29); the rest of phase 4 (text tells, other props, the crowd) is design.

People in a room don't just cycle idles. Now and then they do something small: a yawn, a look at the watch, a hand round the back of the neck, a stretch. What they do, how often and how big depends on where they are in their day and who they are.

## How it works

### The day: `client/shared/npc-day.js`

A pure function of the NPC's id and the clock, like the cats' day (`client/shared/cat-life.js`). Server and client get the same answer with no message.

- **Phase** by the game hour: small, waking, morning, midday, afternoon, evening, late. Somebody with a work manner (bar, shop, guard) is `working` all day.
- **Humour**, drawn every 4-minute block off the phase: busy, idle, restless or tired.
- **Energy**, a curve over the day: low on waking and late, a dip after lunch. Each NPC is a bit of a lark or an owl, which shifts it.
- **Traits** off the id: fidget (how often), tidy (smoothing and cuffs, or scratching and the nose), which hand they favour.

`momentAt(id, day, slot)` says whether an idle slot is a moment and which: the move, the side and the size. The humour sets the rate (busy 12%, restless 40%), the humour and phase weight the moves, and energy picks the size. `momentSpeed(day)` plays a tired person's moments slower.

### The moves: `client/game/js/panels/actor-moments.js`

Thirty moves, each in two sides and three sizes, standing (`mo.<move>.<side><size>`) and seated (`sitMo.…`, which get a `Wide` twin like every seated clip). Each is a resting stance with one arm, both or the head doing the move. The hand goes to the same mark at every size; the size is how far the body goes with it. `pat` and `back` don't exist seated, nor do the ones that need the legs.

**Moves with a step in them.** `pace`, `toes`, `leg`, `ankle`, `dust`, `lace`, `behind` and `twist` use the feet, and `laugh` and `shoulder` were added with them. `MOMENT_STEPS` says, through the move, where each foot goes from where it stands, how high, how it turns and which one has the weight. It travels on the pose as `P.steps`, and actor-stand.js adds it to whatever stance the person is in, so a step starts and ends in their own way of standing. A foot lifts before it travels, and one is always down. Somebody in a skirt or a dress looks at an ankle (`ankle`) and never crouches to a lace.

`MOMENT_GAZE` says where the eyes go during a move (to the side on a look, down to the watch or phone).

### Playing them: `gl/room-people.js`

`idlePlan` takes the day. A slot that's a moment plays its clip once from the start of the slot and holds at rest after it; the rest of the slots are as they always were. `figurePeople` only builds a day when the caller passes `hour` and `now`. Rooms walked in GLASS and the street's close-up people do; cards and sequences don't.

⚠ When the Room Stage went on 2026-12-08, `roomFigRecs` stopped passing them, and nothing failed. For three weeks nobody in the game yawned, looked at a watch or noticed you come close. The gate now checks the three places that have to pass them.

**The street.** Somebody stood on the pavement with nothing to do is marked `idler` and idles as people in rooms do, once they're near enough for the close-up figure. `__streetHD.tune.idles = 0` turns it off.

**Pairs.** Two idle NPCs between 0.5 and 1.9 m apart and facing each other share a clock (`standPairs`). About a third of the time one talks and the other listens, they laugh, or they look the same way, and they look at each other while they do (`ACTOR_STAND_ACTS` in actor3d.js). A player is never made part of one.

### The phone: `gl/figure-reach.js` and `gl/room-held.js`

Every clip with a phone in it (the glance, standing, sitting and lying on it, a call, the dealer's look at his) takes it out of the hip pocket and puts it back. `phoneDraw` keeps where each person's is between the pocket (0) and in use (1), 1.35 s out and 1.15 s back, and `phonePlan` places the arm from that. The way back plays over whatever clip comes next. A clip that needs the hands (a drink, a blow, a pole) has them at once and the phone is dropped. Somebody first seen already on their phone has it out.

- A clip that has it out for only part of itself gives a `win` (its phase) and a `side` in `CLIP_HANDS`. The moments' come from `momentWin`.
- The reach starts from where the hand was last drawn (`keepArms`), because the phone's own clip is already lifting the arm.
- In the pocket it lies along the fingers (`hold.turn`), hidden by the hand. The screen lights on the way up (`hold.wake`).
- The phone is `drawPhone`: case colour, one of three camera layouts, a sticker or a cracked screen, all off the person's id. `phoneProps` draws it on the street's close-up people. The baked crowd body has none.

### On cue: `plugins/roomstage/npc-life.js`

- `npc.moment { npc, move, side, size, delay }` from any plugin plays a moment now. It goes out on the person as `moment: { m, t0 }` and the client plays it from `t0` over the idle, for 7 seconds at most. A clip the server already gave them (eating, a ritual) wins.
- `arrived(main, playerId)`, on `zone.entered` from another room: about 60% of the idle people in the room look round at the newcomer, the size by how far they have to turn. Somebody with their back to the door doesn't.

## Traps

- A move name is checked on the server against `MOMENT_MOVE` in npc-life.js. Add a move to that list and `MOMENT_MOVES` together.
- Moves are angles on a right arm; the left mirrors the twist and the abduction. A target that misses by a few centimetres still reads, one through the head doesn't: look at it in the Figure Lab (`doing` lists every `mo.` clip).
- `scripts/shapes/actor-moments.mjs` checks every move has its clips, that a step slides no planted foot out of any stance and ends where it began, that a pair look at each other, that the game passes the hour, the clock and the eye, the day is pure, nobody sits in one humour for hours, and a phone only appears and goes at the pocket. `actor-feet.mjs` checks the feet of every standing moment.

## Phase 4 (design)

- **Text tells:** what they're doing, read by `look`, through the `moodTell` pattern.
- **Other props:** a prop in the figure's own mesh is part of the figure's key, so a cup for five seconds would rebuild the figure twice. Draw it as the phone is: named in `CLIP_HANDS`, drawn by `gl/room-held.js`.
- **The crowd:** street crowd and far figures play baked clips. Bake a few common moves (phone, look) into the crowd if they're missed.
- **The server's routine:** goToWork and endShift don't reach the client. Sending the day would let the end of a shift show (the watch, a stretch).
