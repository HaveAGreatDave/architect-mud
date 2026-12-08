# slots

**Purpose** — one-armed bandits. `spin` at a machine flagged `flags.slot_machine` deducts the bet, rolls three weighted reels, renders an ASCII reel window and pays out on matches.

House-favoured RTP, and **reusable for any slot furniture** — the machine is content, the maths is here.

## Commands
- `spin [machine] [bet]` / `slots`: the words that aren't the bet name the machine (`spin widow 50`), or its furniture id. Bare, it's the machine you last played in the room, else the first. Words that name none of them ask which.

## The room
Each machine's last pull (its reels, a count, when) is kept in RAM and answered on `room.boards`, and every pull emits `room.boardChanged`, so the room walked in GLASS spins that machine's reels to the result (`client/game/js/panels/gl/room-slots.js`). The picture decides nothing. A restart forgets the pulls, so the reels show blank until the next one.

## See also
[docs/systems-casino.md](../../docs/systems-casino.md) — The Lucky Bastard: this plugin plus a poker table reusing **gametable**.
