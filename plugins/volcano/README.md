# volcano

**Status:** built: the ash as weather, the bombs, the words. Bombs don't touch trucks, racers or parked aircraft, and nobody tells the news.

What an eruption does to the people round it. Any landform with an `eruption` in `content/map/wildlands.json` counts, and Mount Cinder is the only one. RAM only: one tick a second, no table, no query, no verb.

When a mountain goes off, and how, is `client/shared/eruption.js`. Where its ash falls and its bombs land is `client/shared/fallout.js`. Both are sums off the wall clock and the day's wind, and the page does the same ones to draw them.

## The ash

Only a **blast** throws ash. The plugin registers it with the weather (`registerAshSource`), so a tile it's falling on has `ash` for its weather: the room's line, the HUD, the sounds and the views all follow.

| How thick | What happens |
|---|---|
| 0.15 (`ASH_WORD`) | It's the weather there. A truck gets dirty, and its engine wears about two and a half times as fast. |
| 0.4 (`ASH_CHOKE`) | You choke outdoors without a `sealed` mask. |

People are told when it starts, when it gets too thick to breathe and when it stops. As a blast goes off, anybody it's going to reach is told how long they have.

## The bombs

A blast throws up to 26 and a fountain a few. One landing within 1.4 tiles of somebody on foot hits them (`applyStrikeToPlayer`, explosive), and one within nine tiles is a line. They all come down on the mountain itself, so no town or camp is in range, and since no room stands on the mountain either it's aircraft they hit in practice, flying past or set down on the slopes.

## The words

`lines.js` has them. What you're told depends on how far off you are and whether you can see out.

| Tiles away | What you're told |
|---|---|
| 60 | The shaking, the burst and the end of every eruption. Indoors, what you'd feel of it. |
| 150 | Every burst, if you can see out. |
| 340 | Blasts only, five or six a day. This is Coldwater. |

Quakes are told within 60 to 150 tiles, by size. A room within sight of an eruption gets a line about it while it lasts.

## In the air

`plugins/flight/volcano.js`, from the flight tick: ash stops an engine that breathes enough of it, and a bomb can hit you. See [systems-flight.md](../../docs/systems-flight.md).
