# streettraffic

**Status:** built.

Hover cars drive the street kit's licensed lane, and they hit people standing in it. The design is
phase 3 of [docs/proposals/ambient-traffic.md](../../docs/proposals/ambient-traffic.md).

## What it does

- A street car is arithmetic, like a sky car: `streetSlot(lane, slot, now, hour)` in
  `client/shared/street-traffic.js`. GLASS draws them (`panels/sky-feed.js`) and this plugin asks the
  same function, so nothing is sent.
- Once a second, for each walker in GLASS whose `_footPos` (from aerialmap) is on the tile the server
  has them on, `streetHitAt` sweeps every car over the last second past their spot. A car whose box
  went through them hits them: one light strike at a zebra crawl, up to three heavy ones at cruise.
- Cars come down onto a lane out of the sky past its end and climb off the far end; only one down on the lane hits.
- A car stops for a walker in its path if it sees them in time, and for a player's vehicle anywhere across the lane (the `map.position` hook: a rig, or a car or aircraft on the ground), honking, then hops over. One that somebody steps out in front of brakes as hard as it can and may still hit them, slower (`streetSweep`, each car's follower kept in RAM a few seconds). A stopped or hopping car hits nobody, the same sums GLASS does. A car that pulls up for a player tells them once.
- A hit that kills goes through `handlePlayerDeath`.
- Fires `street.hit` with the player, the car's id and class, its speed and whether it killed.
- One hit per walker per 6 s.

## Lanes

`content/street_lanes/`, one file per lane, baked into `client/shared/street-lanes.js` by
`node scripts/content/bake-street-lanes.mjs`. The `gen_*` lanes are written from the map snapshot by
`node scripts/content/street-lanes-from-map.mjs`: every straight run of paved kit tiles four or more
long, with a crossing on the middle of each block. Re-run both after the streets change.

## Future work

- A horn for a walker in the lane, as a warning, without stopping.
