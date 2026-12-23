# The 18+ warning

**Status:** built (2026-12-22).

Before anybody can sign in, register or play as a guest, they see a list of what the game contains and are asked what year they were born. It's one screen for everybody, and it doesn't change with a player's settings.

## What a player sees

- The warning comes up over the login screen, and before a saved login is used.
- The year is set on three sliding dials (`client/game/js/dial.js`): drag, scroll, tap, use the arrow keys or type it. They start blank, so nothing is picked for anybody. "Type it instead" swaps them for a plain box.
- The year is enough unless this is the year they turn 18. Then a month dial and a day dial slide out as well.
- Somebody under 18 is told when to come back. That browser is refused for 24 hours, so typing another year straight away doesn't work.
- It's asked once per browser. A new browser or device asks again, because it may be a different person.

## What's kept

- **In the browser:** the version of the warning that was agreed to (`architect_adult_ok`), or the time a refusal ends (`architect_adult_wait`).
- **On the character:** the player flag `adult_confirmed`, holding the version and when it was agreed to (`1|2026-12-22T18:00:00.000Z`).

The date of birth isn't sent to the server or stored anywhere.

## How it fits

- `client/shared/adult-warning.js` holds the list, the version and the age sum. Both sides read it.
- `client/game/js/adult-gate.js` draws the screen. `adultStamp()` gives the version for a sign-in message, sent as `adult`.
- `server/index.js` refuses any message in `ADULT_ONLY_TYPES` that doesn't carry the current version. It does that before the handler runs, so a refusal doesn't use up a saved login's single-use token. `apiRegister` makes the same check.
- `auth_reconnect` is excused, since it only resumes a session that already signed in. So is the dev panel's ghost camera.
- The login terminal waits for the warning to be answered before it starts typing.

## Changing it

- **The game gains something the list doesn't say:** add it to `WARNING_ITEMS` and raise `WARNING_VERSION`. Everybody is asked again, once.
- **A new way to sign in:** add its message to `ADULT_ONLY_TYPES` and send `adult: adultStamp()` with it. `scripts/client/adult-gate-smoke.mjs` fails until both are done.

## What it doesn't do

This is a player's own word, not proof of age. Some laws ask for proof for some content: Ofcom doesn't count self-declared age as an effective check, and Germany only allows pornography to a closed group of verified adults. A paid age check was considered on 2026-12-22 and turned down on cost.

The public pages (the tour, the guide, the lore and the standalone flight sim) don't show the warning.
