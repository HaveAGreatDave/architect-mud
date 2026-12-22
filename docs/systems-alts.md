# One player's characters

**Status:** built (2026-12-22), not yet deployed.

A player may have more than one character, but one player's characters can't move value to each other, and one browser plays one character at a time. This stops a player feeding a main from alts: handing over credits or gear, dropping things for the main to pick up, feeding chips at poker, killing an alt for the price on its head, or sparring to train Dodge.

Every character is its own `players` row and its own login, so nothing in the data says two characters are one person. `server/engine/same-person.js` keeps that link.

## The marks

Each login records up to three marks in `player_links`, one row per character, kind and key, with first and last seen and a login count:

| Kind | What it is | Links characters? |
|---|---|---|
| `device` | A random id the browser keeps in `localStorage` (`architect-device`). `client/game/js/net.js` sends it as `{ type: 'device', id }` before anything else on each socket; the server takes it only before sign-in, once per socket. | Yes |
| `email` | The account's email address. | Yes, when two accounts give the same one |
| `addr` | The address the login came from (`session.addrKey`). | No. A household, a school or a phone network shares one. It's kept for staff to read. |

Every key is a keyed hash (`keyedHash` in `server/engine/auth-tokens.js`, keyed by the token secret), so the table holds no address, email or device id. `player_links` is a runtime table.

## The link

Two characters are the same person when a device or email mark joins them, directly or through other characters. A main played on two browsers joins both browsers' characters. A mark older than `LINK_WINDOW_DAYS` (120) isn't loaded.

The graph is in RAM: `loadPlayerLinks()` reads it once at boot and `noteLogin()` adds to it at each login (in `finishAuth`, before the session starts). The write isn't waited on. `samePerson(a, b)` is sync and costs no query.

## The law

`linkedRefusal(actor, other, { handle, what })` is the one check. It returns an error reply, or null when the move is allowed. Staff are exempt on either side, so a local dev database (where `localRole` makes every new character an admin) is never gated. Guests count: they can't hand anything over (`guest.js`), but they can be handed things, and a guest becomes a full account with `register`.

Where it's asked:

| Path | Where |
|---|---|
| `give`, and passing out of a container (`passid`) | `GIVE` action, `server/engine/actions.js` |
| Picking up what a linked character dropped | `TAKE` action. `dropToGround` remembers the dropper of each ground row for `DROP_MEMORY_MS` (30 minutes), in RAM only |
| Looting a linked character's corpse or sleeping body, and stowing onto one | `linkedLootRefusal` in `server/engine/commands/combat.js`; `loot`, `lootall`, `lootid`, stow by id. A player corpse carries `ownerId` |
| `pay`, `acceptpay` | `plugins/pay` |
| `trade`, accepting a trade | `plugins/trade` |
| `peddle`, `acceptdeal` | `plugins/dealing` |
| `buyware`, `pocket`, hacking the vault, `supply` | `plugins/storefront`, against the deed's owner |
| `wager`, `takewager` | `plugins/sportsbet` |
| Sitting at a table with a buy-in | `joinTable`, `plugins/gametable/table-base.js` |
| `redeem` | `plugins/bounty`: no pay for a linked character's head, and a contract a linked character backed stays up |
| Dodge from PvP | `pvpSwing` in `server/engine/combat.js` awards nothing between linked characters |

**One browser, one character.** `deviceRivals(player, device)` lists the other non-staff characters online from the same device; `finishAuth` signs them out with a `kicked` frame and close code 4001, so their client doesn't redial.

**The first hour.** Separately, a new character can't use the hand-over verbs for an hour after it's made (`newAccountVerbGate` in `server/engine/guest.js`), which slows a farm making characters to funnel their starting value.

**The switch.** The `combat_config` tunable `same_person_gate` set to 0 turns the law and the one-at-a-time rule off. Marks are still recorded.

## What it doesn't catch

- **A second browser or device with no character in common.** Two browsers link only once one character signs in on both. A player who keeps their alt on a separate browser and never crosses over isn't linked.
- **Clearing storage or a modified client.** A new device id is a new device. A client that sends none isn't linked by device.
- **Furniture containers and stashes.** Something an alt leaves in a box for the main isn't tracked. Only the floor is.
- **A ledger of one-way flows.** There's no review yet of transfers that only ever go one way between two characters, which would catch the cases above after the fact.

A family sharing one computer is linked, and there's no staff command yet to clear a link: the switch is the only remedy.

## Related

- [systems-guests.md](systems-guests.md): what a guest can't do.
- [systems-bounties.md](systems-bounties.md): how a head is claimed.
