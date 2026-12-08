# strippers

**Purpose** — the strip club economy: NPC dancers who escalate a live show as the
money hits the rail, and the VIP room a big spender earns. A dancer is any NPC
with `flags.stripper = true` and an ordered `flags.clothing_layers` (outermost →
innermost). Tips feed one decaying "stage heat" pool per dancer that peels her
clothing (via the engine's `npc._clothingPeeled`, shown in the examine line) and
ramps her dance text; at 500 heat she is fully naked and the show turns graphic.
Nudity and explicit lines are shown only to players opted into MIS.

## Player verbs

- `tip <dancer> <credits>` — debit credits, add to the dancer's shared stage heat.
  Also accepts `tip <credits> <dancer>`.
- `lapdance <dancer>` (alias `privatedance`): 150₵ for a private dance in the VIP, one of twelve routines (`LAP_ROUTINES`), never the same twice running
  room. Needs the VIP pass. Said on the floor, the dancer leads you through the
  curtain; said in the VIP, she comes in off the floor. Four beats ten seconds
  apart, a layer off each until she is bare, then she goes back to the floor and
  the tick dresses her. Graphic lines are MIS-only. The room's card offers it as a
  **Private dance** button on a dancer.

## Paper money

A tip is paid in notes (`client/shared/tip-bills.js`: 100, 50, 20, 10, 5), and the amount decides what she does
with it (`tipHow`): under 50 it's thrown on the stage and she bends over with her back to you to pick it up
(`tipPickUp`); 50 to 99 goes in the side of her panties (`tipTake`); 100 or more, or 50 when she has nothing left
on, goes in her cleavage (`tipChest`). The card offers 10, 50, 100 and 500. A room walked in GLASS
draw the notes as paper in the room (`client/game/js/panels/gl/room-tips.js`), thrown when the server answers the tip
(`tip_bills` on its reply), so a typed tip throws them too and a refused one throws nothing. They fly at her, she picks
them up or takes them, and tucked ones stay in her waistband or cleavage for 90 seconds. The money is still the verb's.

## Who she plays to

Each player's own tips on a dancer are kept on her (`_fans`, RAM only), cooling by half every five minutes, and the
player with the most is her favourite (`favouriteOf` in `client/shared/tip-bills.js`, `k` 0 to 1, full at 400).
She looks at her favourite (plugins/roomstage sends `fav` and `watch`; the client holds her eyes on that player's own
eye from `k` 0.3), turns to them on the floor from `k` 0.35, and says things only they see on the dance tick: catching
their eye from 0.2, working their end of the stage from 0.5, coming down to them at the rail from 0.8. Becoming her
favourite gets a line on the tip, and the tip's thanks go by your own heat with her, not the room's.

## Escalation

| Shared heat | Show |
|---|---|
| 0–49 | clothed, tame |
| 50–299 | suggestive, first layers come off |
| 300–499 | risqué, nearly bare |
| 500+ | completely naked, graphic (MIS players only) |

Heat cools by 4 every 15s (16 a minute). Once nobody has tipped her for two minutes she starts
putting things back on, one layer a minute, so a dancer left alone is covered again over a few minutes.

For a tip she comes off her pole to the edge of the stage nearest whoever gave it, looking at them, and goes
back once she's taken it (plugins/roomstage `railSpot`). The take clips run 2.3 to 3 seconds.

## VIP

A player who has tipped **1000 total** earns a 24h VIP pass — the player Flag
`stripclub_vip_until` (expiry in ms). The `viplock` door type (registered here)
opens only while that pass is active; it is not hackable.

MIS (sex) is refused in the main room and allowed in the VIP room. That gate is
generic and lives in the **mis** plugin: a dancer carries
`flags.mis_requires_zone_flag = "mis_ok"`, and the VIP zone carries
`flags.mis_ok = true`. Elsewhere the dancer just waves you off — no fleeing, no
fight — so the main-room rule is "tip and watch".

## Hands on a dancer

MIS's `touch`, `grope`, `squeeze` and `fondle` on a dancer go past the bouncer like any other act: on the floor he warns you, then throws you out. In a VIP room (`flags.mis_ok`) she answers the spot you name (`touch candy thigh`: hair, cheek, neck, shoulder, hand, back, waist, thigh) through the `mis.npcTouch` hook. In a room walked in GLASS, anybody with MIS on can press and drag on her with the mouse: the spot is how far down her the pointer is, sent as that same `touch` every 1.8 s while you drag. `room.npcTouch` marks her `dancer`, and `tickled` for 2.5 s after a touch. RAM only.

## Tick usage

- `15s` — each dancer in an occupied zone cools its heat, re-dresses if it dropped
  a tier, and (55% chance) emits a dance line at the current tier.

## Dependencies

- **mis** — the intimacy system and its zone-gated NPC consent path.
- **doors** — the lock registry the `viplock` type plugs into.

## Content contract

Author a dancer NPC with:

```jsonc
"flags": {
  "stripper": true,
  "clothing_layers": ["a sequined dress", "a lace bra", "a g-string"],
  "mis_requires_zone_flag": "mis_ok"
}
```

The VIP zone gets `flags.mis_ok = true`; the door into it is tagged
`{ "lock:viplock": {} }` and left `lock_state = "locked"`.
