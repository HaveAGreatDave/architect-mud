# rolling

## Purpose

Turns **loose leaf into smokeables**. Loose cannabis and loose tobacco are drugs
sold by the gram (`item_loose_cannabis` / `item_loose_tobacco`, stackable — the
`quantity` is the gram count). This plugin owns the single `roll` verb that
converts **1 gram → 1** finished smoke:

- **loose cannabis → a joint** (`item_joint`, stackable — merged into any existing
  joint stack you carry).
- **loose tobacco → a cigarette** (`item_cigarettes` as a hand-rolled loose stack:
  `quantity` + `custom_data.loose`, smoked one at a time — the same shape the
  `smoking` plugin uses for a bummed cigarette).
- **a cigarillo + 2 g of loose cannabis → a blunt** (`item_blunt`). The wrap is any
  carried item tagged `blunt_wrap` (the cherry and gold-band cigarillos).

Usage:

- `roll` — roll one from whichever loose leaf you're carrying.
- `roll <n>` / `roll all` — roll n (capped at the grams on hand).
- `roll <n> cannabis` / `roll <n> tobacco` — disambiguate when you carry both.
- `roll blunt` / `roll blunt <n>` / `roll blunt all`: split cigarillos and refill them.

It's a pure verb: nothing else reads its state. The joint/cigarette items and the
loose-leaf drugs are **content** (content/items and content/drugs). This
plugin only references their item IDs.

## Commands

- `roll` — roll loose cannabis/tobacco into joints/cigarettes (1 gram each), or a cigarillo and 2 g of cannabis into a blunt.

## Hooks

None.

## Content dependencies

- `item_loose_cannabis`, `item_loose_tobacco`
- `item_joint`, `item_blunt`, any item tagged `blunt_wrap`
- `item_cigarettes`
