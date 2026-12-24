# commerce

**Purpose** — shopping. The vendor verbs, the balance display, and — more interestingly — the two rules that make a shop behave like a *place* rather than a menu.

**Vendor services stay in the engine** (stock, pricing, trust, restock). This plugin owns the verbs and the room rules.

## Commands
- `shop` / `browse` — see what they have. Bare `shop` opens the one vendor in the room; `shop <counter>` opens the vendor who serves over a counter flagged `serves: <npcId>`.
- `buy` / `sell` — the transaction.
- `checkout` — settle unpaid goods.
- `balance` — what you are carrying.

## Shop HOURS are a room rule
An interior shop is closed while **every** vendor who works it is off the clock, because nobody is working, not because a flag says so. A closed shop is a locked hololock on every way in, **and that lock is the only thing that keeps you out** (2026-12-24). Hack it or break the door and you walk in. Anyone already inside can stay, and can always walk out.

A `commerce:shop-hours` **shut provider** (`registerShutProvider`, [movement-gates.js](../../server/engine/movement-gates.js)) says "closed" before the step, to the room description, the dpad and the minimap. It says so only while the locks are on, so no surface can disagree with the door.

A room flagged `open_all_hours` has no closing time, whoever trades in it: a rink, a hotel arcade, a bend in the sewer.

## The shop DOOR

[`shopdoor.js`](shopdoor.js). The hours used to be a move gate with no door behind it. Measured before the
lock was built: of the 84 zones a scheduled vendor keeps shop in, **49 had no `doors` row on their
entrance at all** and **32 more had a door carrying no lock** — which is the same defect twice,
because `npcAutoLockable` needs a lock tag, so even the shopkeeper's own lock-up-on-the-way-home
step in [ai-behaviour.js](../../server/engine/ai-behaviour.js) never fired for any of them. "The
door won't give" was a wall wearing a door's words: nothing to unlock, nothing to hack, nothing to
break down.

The lock is an ordinary registered type (`lock:shoplock`), so lock/unlock/hack/bash/burglary/knock
all reach a shopfront through machinery that already exists and none of it is re-implemented here.
The rules:

⚠ **The lock is the whole rule.** There's no hours gate behind it, so every way into a shop from outside it
needs a lock, or closing time shuts nothing. A way in is any step from a room you can reach from the street with
every shop shut: the pavement, a landing, a quay. [regress.js](regress.js) walks the live world and fails on one
without a lock. When the engine's lock gate refuses the step, the `door.refused` hook gives it the shop's name and
hours, and the client puts up the closed sign with **Look at the lock**.

⚠ **Nothing invents a "forced" flag.** A shop door is locked while the shop is shut, so an entrance
standing unlocked during closed hours is one somebody opened. That is the whole test — and it is why
the sync acts only on a **change** of trading state. Re-asserting "closed means locked" every 30
seconds would re-lock the door a player hacked half a minute after they beat it. A forced door stays
forced until the shop next opens and closes again, which is the truth of it: nobody has been back to
secure it.

⚠ **A door with no lock is not a door this system has an opinion about.** `shopEntranceLocks` leaves it out,
since `lock_state` on it would read as permanently beaten. A lock of another kind on an inside door (a VIP stair, a
bathroom bolt) is left alone too.

⚠ **Only the shopkeeper opens a shop.** A cleaner or a clerk who arrives before anybody who sells there lets
themself in and leaves the lock on (`shopStaysShut`, [ai-behaviour.js](../../server/engine/ai-behaviour.js)).

⚠ **Auth is the building, not the shop.** A customer never holds a shop key, so the lock opens for
exactly one person: somebody who lives in the building the shop sits in, since closing time never locks
anybody out of the way home.

**The hours are a card in the door**, derived from `vendor_schedule` — the timetable the vendor
already commutes on — so a shop's posted hours cannot drift from the hours it keeps and nothing is
authored. It reaches `examine door <dir>` through the engine's new `door.describe` gather hook, and
the one-line form is quoted in the refusal, because "about six hours" is only half of what somebody
standing at a locked shopfront wants to know.

Fitted by [`scripts/content/fit-shop-locks.mjs`](../../scripts/content/fit-shop-locks.mjs). Run it with `--write` after
adding a shop; a second run changes nothing.

## Self-service
Goods pulled from a `vendor_stock` display cooler carry an **unpaid mark** (the engine stamps it). `checkout` settles it at a `checkout`-flagged counter. Carrying it out of the shop building emits `shoplifting.caught` for **surveillance** to charge. So a corner shop works exactly the way one does: you can pick things up, and you can also walk out with them.

## `buy` with no vendor present
Hands off to the `storefront.buy_by_name` Action — player-owned shop displays — **before** refusing. That fallback is what lets player storefronts reuse the verb.

## Discovery gaps (known)
`browse` / `buy` / `sell` all target an on-scene vendor NPC, and NPC examine prints only talk and attack. They are discovered through the click-a-vendor shop panel and dialogue. `shop` is exposed on a counter flagged `serves: <npcId>`: `examine` lists it and the room's card on the counter sends it ([shop-interiors.md](../../docs/proposals/shop-interiors.md)). `checkout` is the other exception and **is** exposed — gated on a counter flagged `checkout: <npcId>`, and taught by the unpaid-goods line printed when you pull from a cooler.

## See also
[docs/systems-economy.md](../../docs/systems-economy.md)
