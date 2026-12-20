# skyriders

**Status: built.** An NPC who rides their own hover bike on a sky lane. Eddie Mount on his Swift is the first.

## How it works

A sky lane with a `rider` (an NPC id) is one person's bike: one slot, based on a pad at the lane's first end
(`content/sky_lanes/eddie_run.json`). `scripts/content/bake-sky-lanes.mjs` reads the rider's NPC file and bakes their
look into the lane: their `flags.figure` with `flags.sky_rider.ride` over it (a helmet) and their street token, so
GLASS seats the same face on the saddle that stands on the pavement.

- **Flying**, the bike's contact carries `rider`, and GLASS draws them on it (windshield.js `openHullCrews`,
  angler.js `figureOfSelf`).
- **Parked**, it carries `empty`, so nobody sits on it, and the rider is an ordinary NPC in their `home_zone` beside it.
- This plugin's 5-second tick asks `skyRiderOut` (client/shared/sky-traffic.js), the function GLASS draws the bike
  from. While the bike is out it takes the rider out of the world (no zone, `_aboard` = `sky:<lane>`), as
  plugins/flight/charter.js does a charter pilot, and puts them back in `home_zone` when it lands. The room hears both.

## `flags.sky_rider`

| key | what |
|---|---|
| `lane` | the lane's id; the lane's `rider` must name this NPC back, or the bake fails |
| `ride` | figure keys put on to ride (`hat: 'moto'`, `hat_col`), over `flags.figure` |
| `off`, `on` | what the room hears at lift-off and landing, with `{name}`, `{bike}`, `{his}`, `{he}` |

After editing the rider's figure or the lane, run `node scripts/content/bake-sky-lanes.mjs`.

## Not done

- The rider stands there all day and all night when the bike is down; there's no home to go to.
- The text game's `look up` (describe.js) names the craft overhead but not who's on it.
