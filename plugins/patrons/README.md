# patrons

NPCs out for the evening. As built.

Off shift between 19:00 and 01:00 game time, a resident (an NPC with a `home_zone`) may walk to a bar or a lounge within 15 tiles of home instead of a random street tile. There they:

- sit on a free stool, booth or sofa (stools first at a bar, sofas first in a lounge) with `setPosture`, so ROOM draws them seated;
- order from the bartender on shift (`flags.personality: "bartender"`), up to three rounds, each one counted by `ambient-life/tipsy.js`;
- sip it now and then. The line matches `npc-acts`' `drink`, so ROOM puts a glass in their hand;
- in a lounge, put the set on if nobody has (`room.tvOn`) and turn it off when the last of them leaves;
- stay 8 to 20 minutes, then get up and go, and don't go out again for 90 minutes.

A **bar** is any room with a `bar_counter` furniture row and a seat. A **lounge** is a room with a TV (`flags.tv` or `broadcast_receiver`), a seat and a name like lounge, bar, pub, club, common room or waiting room. Flats and `private_to` rooms never count. `flags.no_patrons` on a zone keeps it off the list; `flags.no_outing` on an NPC keeps them at home. Bartenders, animals and enemies don't go out.

## Hooks

- `npc.outing`: names the venue (engine `HAVE_LIFE`).
- `npc.lingering`: holds a patron in place while seated.
- `room.tvOn`: a lounge set a patron put on.

## Tick

`30s`, and it only runs while somebody is logged in. RAM only; no queries. A restart forgets every visit, and the NPCs wander on as before.

## Drunks

Every NPC is a kind of drunk: `flags.drunk_type` (the NPC editor's Drunk field, under Habits), or rolled from the name by `client/shared/drunk-type.js` when it's blank, so the same person is the same drunk every night. The types and their lines are in that file:

| Type | Share of the rolled | What they do |
| --- | --- | --- |
| happy | 26% | grin, sing, tell everyone they love them |
| chatty | 18% | corner somebody and tell them everything |
| sloppy | 16% | spill, sway, fall off the stool, throw up |
| restrained | 16% | sit very still; stop at three rounds |
| weepy | 12% | go quiet, then cry into it |
| angry | 12% | glare, then square up and start a fight |

How drunk they are is `ambient-life/tipsy.js` (1 merry, 2 loose, 3 gone). Happy, sloppy and angry drinkers go on doubles from the third round. At 3 the bartender cuts them off.

**Fights.** An angry drunk at 2 or more may pick on another NPC in the room (never staff, animals or enemies). It plays in beats: squaring up, a swing that lands or misses, the other one hitting back (an angry one always does) or backing off. Nobody is hurt; it's a scuffle, not combat. Staff on shift (the bartender, a guard, police, a thug) then throw the one who started it out and bar them from that venue for three hours. With no staff, they storm out.

**Going home.** Anyone who leaves at 2 or more staggers home (`npc.homeward` for 25 minutes): stumbling, falling over, throwing up in the gutter, which stains the tile. ROOM plays it from the lines: `npc-acts` has `retch`, `sway`, `punch`, `reel` and `squareup`, and `actor3d.js` the `retch` and `sway` clips.
