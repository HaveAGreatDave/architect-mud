# freetime

What NPCs do with the hours they aren't working. As built.

Everybody with a home gets a plan for the day (`plan.js`), worked out from their id and the game date, so nothing is stored and a restart agrees. A day runs from 05:00 to 05:00. It's a chain of blocks:

- **Home**, 3 to 5 game hours at a time, and overnight. One person in five keeps late hours.
- **Out**, 2 to 3.5 game hours, split into stops of 35 to 80 minutes.

Each stop is one of (`places.js`, `index.js`):

- **the game**, when one is being played (`venue.lit`) within 30 tiles. A third of people follow the sport and go more often than not; the rest go now and then. They leave when it ends.
- **a walk** round the block, about a third of stops. It's what keeps the streets from emptying.
- **a favourite spot**, two times in three when one is open.
- **anywhere else open** within 18 tiles of home, by the hour: food at mealtimes, bars in the evening, museums and parks by day.

Places are the entry rooms of buildings by `building_type`, park tiles, rooms carrying `flags.stands`, and the bars and lounges `plugins/patrons` answers on `npc.hangouts`. A dwelling, a `private_to` or `residents_only` room and anything flagged `no_patrons` never counts, and a locked front door is shut. Somebody who can't get in after two tries goes elsewhere.

On arrival it emits `npc.visit`, and patrons finds them a seat.

## Favourite spots

`flags.haunt_zones` (or `haunt_zone`) on the NPC, any NPC. With none, three places of different kinds near home are drawn off their id, leaning to what their `personality` likes.

## At home

They use all of it. A home is its `home_zone` plus every dwelling room whose `flags.private_to` is that zone (`server/engine/home-rooms.js`). At home, they move to another room every 50 to 110 game minutes, and to one with a bed between 23:00 and 07:00. Shopkeepers do this too in their off hours.

`flags.home_routine` fixes hours: `[{ "from": 9, "to": 12, "zone": "<a room of their home>" }]`, game clock, and a window may cross midnight. It beats the plan, and they set off 15 minutes before. John Akerson's three windows at his chess board are the example.

## Hooks

- `npc.homeward`: a home block. It waits for anybody another plugin is keeping somewhere.
- `npc.outing`: the place for this stop.
- `npc.lingering`: holds them there until it's over.
- `npc.homeroom`: the room of their home they'd be in now, `{ zone: null }` when they'd be out. First answer wins, and `plugins/gametable` answers first for somebody who has agreed to a game.

`flags.no_outing` on an NPC leaves them out of all of it; so are animals, robots and consorts (`plugins/consort` runs theirs). Work comes first: none of this is asked on shift. RAM only, no queries, no tick of its own.
