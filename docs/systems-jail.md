# Jail (as built)

Getting **downed while WANTED** no longer prints you at the civic clone facility.
An open file outranks the civic queue: the resurrection grid intercepts your pattern
mid-decant and finishes it in **Precinct 9's own custodial clone vat**
(`furn_precinct_clone_vat`, at the west end of the Block). You come up in custody,
stripped of your gear, and do time. Clean deaths (0 stars) are unaffected: normal
corpse + civic clone-vat respawn.

Owned by the **jail** plugin (`plugins/jail/`). Everything below is what ships.

## Flow

1. **Custodial decant / booking.** `handlePlayerDeath` (engine, `gameLoop.js`) fires the
   `player.respawnZone` hook *before* it spawns the lootable corpse. The jail plugin
   reads the player's `wanted` flag; if ≥ 1 star it:
   - Levies a **booking fine** of **₵50 per half-star × the penalty multiplier**
     (`round(peak / 0.5) × 50 × penaltyMult()`, default multiplier **6**, dev-tunable
     `crime_penalty_multiplier`). All carried cash is **seized at booking**
     (`credits = 0`) and held in `jail_prisoners.held_credits`; at release you get
     back `held_credits − fine` with a seizure/refund receipt. Debt only accrues if
     the fine exceeds what you carried.
   - Pulls the **charge** off the suspect's surveillance rap sheet
     (`WANTED_CHARGES` action; falls back to "multiple outstanding warrants"), read
     *now* because surveillance clears the heat later in this same death.
   - **Confiscates** everything (quest items and `sealed`/`packaged` items excepted):
     contraband (weapons, drugs, hacking decks) goes to the shared **police evidence
     locker** — unless successfully **concealed** (see below); the rest is
     snapshotted into `jail_prisoners.held_items` to hand back on release.
   - **Issues a prison jumpsuit** (`dressInGarb` → `item_prison_jumpsuit`) with underwear
     and shoes, through the engine's `equipStarterOutfit`. Taken alive, you're in it at once;
     dead, it's thrown to you as you come out of the vat (**The arrival**, below), so the
     hook returns `skipOutfit`. It's a "jumpsuit": one garment worn on the torso that also fills
     the legs via its `covers:['legs']` tag (see the equip engine), so a stripped
     prisoner isn't left half-naked. Insert-if-present, so a world missing the item
     (e.g. the regress harness) just skips it. **You keep it at release** — nobody
     launders a jumpsuit for the next occupant. `restoreHeld` clears everything
     *except* `item_prison_jumpsuit` before restoring the held snapshot, and
     unequips the garb (`is_equipped = 0, slot = NULL`) so it can't fight the
     restored clothes for the torso slot: you walk out in your own things, carrying
     the jumpsuit.
   - Writes a `jail_prisoners` row with `release_at = now + stars minutes`.
   - Returns `{ zone: cell, message }` — the engine respawns you in the cell, skips
     the corpse (the cops bagged your gear), and shows the arrest text.
   - **The arrival** (`plugins/jail/arrival.js`). Dead, you come to in the custodial vat
     and an officer walks up while it drains, tells you where you are, throws you the
     jumpsuit and gives you your charge sheet. Taken alive, you're stood on the gangway and
     he walks up with the sheet. The vat is the clone hall's own cycle, started by
     `vat.emerging` with a soak and a hold; the spoken lines run on the same clock, so the
     text rungs get the same scene. `flags.lockup.vat` says where he stands. The vat takes
     one body at a time, and with no officer free nothing waits on one. Anybody hauled in
     while it plays waits in Holding till it's over. The times are in
     [precinct-9.md](proposals/precinct-9.md).
   - The **arrest-notice popup** (`type:'arrest_notice'`) opens as he hands the sheet over:
     charge, sentence, item count, fine, and new balance, in a dismissible "Booking Record"
     window client-side.
2. **Doing time.** You're locked in the **cell block**. You come up in **the Block**
   (`zone_mq_precinct_block`, `CELL_ZONE`): six barred cells down one side of a
   gangway, with a bunk and a toilet in each. Cells 4, 5 and 6 stand open and are
   yours to use; 1 to 3 are shut and hold the people locked up below. Behind the same
   lock are **Holding** (`zone_mq_precinct_holding`, the foot of the stair, with a cage,
   a bench and a cot), the **Wash Block** (`zone_mq_precinct_showers`: the showers, and the
   steel toilet + sink, moved out of the cell) and **The Pit**
   (`zone_mq_precinct_gym`: the prison weight bench, so a sentence is somewhere to
   spend XP rather than dead air). Membership is authored per zone as
   **`flags.cell_block`** and read by `inCellBlock()` — adding another room to the
   block is a content change, not a code one, and a room that *forgets* the flag
   fails safe (walking into it reads as an escape). The block's only exit
   (`up` → Lobby) is a **detention lock** (`door_precinct_cell`,
   `lock:detentionlock`, `canHack:false`) — a lock that reads your *record*, not a
   key (see **The detention lock** below). It ships **locked** in content, stays
   locked forever, and `bookIntoCell` calls `secureCellDoor()` on every booking so
   an admin poking at it can't leave the next stretch servable by walking out.
   Your **wanted HUD keeps your stars and visibly decays** over the sentence (the
   minute tick pushes the remaining stars, computed from `release_at`), hitting zero
   right as you're released. This is a cosmetic countdown — your street heat was
   already cleared on arrest, so you leave clean.
   **`sentence`** (alias `time`) prints your detention record — charge, stars,
   time remaining, and what the desk is holding. The same record reads off the
   **charge sheet** clipped to the bars (`furn_cell_charge_sheet`,
   `flags.charge_sheet`) via a tag-gated `read` specialized action. The booking
   popup states the sentence once and is dismissible, and the star HUD only counts
   in whole stars, so without these a prisoner has no way to ask how long they're
   in for — which is most of why walking out looked like the only move.
3. **Release.** A `setTimeout` fires at the deadline. The officer **on duty for the
   current in-game hour** walks you out: the plugin names them, broadcasts a random
   release line into the cell, zeroes your HUD, TELEPORTs you to the Lobby
   (`zone_mq_precinct_lobby`), restores your held legal items, and hands them back at
   the desk. **The lock is never disengaged** — deleting your `jail_prisoners` row is
   what opens it, because the detention lock authorises on record. So a released
   prisoner walks the door freely while a cellmate still doing time gets nothing (the
   old "release leaves the door open for everyone" tradeoff is gone). Offline
   releases are DB-only.
4. **Pardon (dev).** The devpanel **Emergency** panel carries a *Prison Roll* table
   (who's inside, charge, sentence, fine, time left) with a **Pardon** button per
   row. A pardon is not a separate exit path: `POST /jail/pardon` zeroes the fine
   (which makes the refund whole), pulls `release_at` to `NOW()`, and calls the same
   `release()` — so the gear, the cash and the walk-out are the ordinary ones, and
   nothing has to be kept in sync with them. `GET /jail/prisoners` feeds the table.
   Both are dev/admin/builder/designer only.

## Timing

Sentence = `stars × 1 base-minute × penaltyMult()` (default 6), then scaled through
the world clock (`realMsToGame`) — so with the default ×6 multiplier a 5★ stretch is
~30 base minutes, longer or shorter depending on the game-speed knob. `stars` is
`floor(peak)` where `peak` is the spree's **highest** wanted level, read from
surveillance via the `WANTED_PEAK` action (falling back to the current `wanted` flag
if surveillance isn't loaded) — so decaying 5★ down to ½★ before the takedown still
books a full 5★ sentence + fine. Half-stars round down; a peak under 1★ is a clean
clone-vat death, not jail.

## Duty roster / shifts

Three detention officers cover the day in **8-hour shifts** (game hour `/ 8`):

- `npc_precinct_guard` — **Detention Officer Kohl** (00:00–08:00), pre-existing.
- `npc_precinct_officer_2` — **Detention Officer Pryce** (08:00–16:00), new.
- `npc_precinct_officer_3` — **Detention Officer Marlow** (16:00–24:00), new.

The lobby is their workplace. A minute tick (`syncShift`) keeps **only the on-duty
officer in the lobby** and the other two in the **bullpen** (`zone_mq_precinct_bullpen`),
via `moveEntity`. Whoever's on shift at release time is the one who walks you out and
says the line. The pre-existing street cop **Sergeant Vale** (`npc_pd_officer`) is
unrelated and untouched.

**All three detention officers are full police (2026-07-25).** They already carried
`flags.police` in content; what changed is that the flag now *means* something
everywhere — surveillance's `policeSpot` gives every `flags.police` NPC the same
arrest powers as a hunting unit (spot a wanted suspect in the room → detain at ≤3.5★,
radio it in above that), on top of the `COP_CATCH` witness roll that lets any officer
catch a crime in progress. So the desk officer books anyone who walks into the lobby
wanted, and an escapee who makes the lobby is grabbed on the spot. See
[systems-surveillance.md](systems-surveillance.md) → *Police make you on sight*.

## Cell fixtures

Each open cell in the Block has a `bunk` with two beds (`interactions:['sit','lie']`) and a
steel `toilet` with a basin in its top (`flags.water_source`). Holding has a cot. The
**bodily** (relief/hygiene), **water**, and **posture** (sleep/regen) systems
auto-detect these by `object_type`/flags, so `pee`/`poop`/`flush`/`use sink`/
`wash` and lying down all work while you do time.

**Sleeping in the cell** takes the **`allow_sleep`** zone tag (set on
`zone_mq_precinct_block` and `zone_mq_precinct_holding`). Ordinarily `sleep` requires a sanctuary bundle;
`allow_sleep` (read by `allowsSleep` in `zone-tags.js`, consumed in
`getSleepEligibility` in `apartments.js`) grants rest at the safe-zone rate
**without** making the cell a sanctuary — no forcefield, no combat protection,
no spawn suppression. It's the flag that makes doing your time restful without
turning the holding cell into a safe room.

## Time off for cleaning (2026-12-26)

Cleaning the floor of a cell block takes time off. The cleaning plugin fires `zone.cleaned` with how many marks went, and jail
answers with `onCleaned`: one base minute a mark, scaled like the sentence is, up to a third of the whole sentence. The
whole sentence is `release_at - created_at + time_off_ms`, so what's been served or already taken off doesn't change the
limit. It's one guarded `UPDATE … RETURNING`, which is what keeps several cleans at once inside it, and then the roster, the
release timer and the slate follow the new time. The Block's floor gets a mark every 75 to 150 seconds while a player's in it, up to four.

## What comes back at release

The desk's snapshot (`held_items`) goes back under each row's own id, so what was in a bag is still in it. What was issued
(`ISSUED`: the jumpsuit's underwear and shoes) is taken back. Everything else a prisoner has on them stays theirs: the jumpsuit,
quest items, whatever they palmed, and anything bought inside.

## The evidence locker (`police_evidence`)

- **One shared, global** locker — contraband from every arrest lands in the same
  table.
- **Cap 50.** Each insert evicts the oldest rows past 50 (`ORDER BY created_at DESC
  OFFSET 50`).
- **3-day purge.** An hourly tick deletes rows older than 3 game-scaled days
  (the window runs through `gameMsToReal`).
- **No reclaim path.** Confiscated contraband is gone — this is a graveyard, not a
  property room. (A future "raid the evidence room" feature could surface it.)

**Contraband** = an item whose tags include `weapon` or `drug`, or the id
`item_hack_deck`. Everything else is "legal" and returned on release. Quest items and
`sealed`/`packaged` items are never touched (same carve-out `spawnPlayerCorpse` makes).

## Concealment (beating confiscation)

Contraband can survive booking if it's **concealed**:

- **Proactive:** `conceal <item>` stashes a carried item ahead of time — a Deception
  check vs difficulty 5 (`CONCEAL_DIFFICULTY`).
- **Reactive:** at booking, a live **palm minigame** fires (`conceal_search` message,
  resolved by `concealresolve`): pick one small item (≤ weight 3, `PALM_MAX_WEIGHT`)
  to palm past the scan — a check vs difficulty 6 (`SCAN_DIFFICULTY`), 20 s timeout
  (`CONCEAL_TIMEOUT_MS`).
- A **botched palm** fires a fresh `contraband_possession` charge (`CHARGE_CRIME`).
- Successfully concealed items skip the evidence locker and stay with you in the cell.

## Live arrest (non-lethal)

Jail isn't only downed-while-wanted: the plugin registers an **`ARREST` action** that
books a *live* suspect at ≤ 3.5★ without a death — `bookIntoCell(..., {teleport:true})`
teleports them to the Block and clears their heat via `WANTED_CLEAR`.

## The people locked up (2026-12-25)

The city's own people get thrown in the cells and let out again (`plugins/jail/lockup.js`). It's for a player doing
time: there's somebody else in there, and now and then an officer brings another one down.

- **Who.** An NPC with a home in Coldwater who isn't at work, asleep, in a room with a player, a shopkeeper, police, on
  air, on a team or wanted by a quest (`couldBeHeld`). Whoever a patrol hauls in comes through the `LOCK_UP_NPC` action.
- **Where.** The shut cells only, two to a cell, so a door never closes on a player. Three of the six beds belong to the regulars, which leaves three. The cells, their
  doors and the way in from Holding are content, `flags.lockup` on the Block, written by `scripts/content/precinct-rooms.mjs`.
- **How often.** One every 25 to 55 minutes, or every 6 to 12 with a player in the Block, and the first within about
  four minutes of a player coming in. They stay 25 to 70 minutes of real time. The numbers are `LOCKUP_TUNE`.
- **What you see.** With a player there, the officer on duty walks them in, slides the door back, puts them in, says
  something and goes back up, in the room and as text. With nobody there they're just put in or let out. Inside they
  stand at the bars, sit or lie on the bunk, and say the odd line. The room's text says who's in and what for.
- **What you can do.** Talk to them. You can't hit them through the bars (`npc._noAttack`), and their cells don't open to you.

Whoever's held has `_heldBy = 'jail'`, which keeps the behaviour tick off them. It's all RAM, so a restart sends
everybody home.

### The regulars

A cell with a `regular` (`{ npc, why, charge, left }` on `flags.lockup.cells[]`) always holds that person: Clive Hadley, Brenda
Farrell and Jodie Nowak. `seatRegulars` puts them in at boot and again on any look that finds one missing. They have no release
time, aren't counted in `LOCKUP_TUNE.MOST`, and a full block never lets one out to make room. Jodie sells through the
`BUY_ON_FINE` action: a prisoner has no cash, so the price is added to `jail_prisoners.fine`, up to `TAB_MOST` (₵200) a stay.

### The round

With a player in the Block and nothing else going on, the officer on duty walks `flags.lockup.round` every 5 to 9 minutes:
each cell, then the slate. He has a word for somebody, says so if the floor's dirty, and chalks the slate up. It waits
for an arrival or somebody being brought in to finish, and they wait for it.

### The slate

`furn_block_slate` (`flags.prison_roll`) shows `roll()`: everybody in a cell, then every player on the roster, soonest out
first. It goes to ROOM through `room.boards` as `{ roll: { head, rows } }`, and is sent again (`room.boardChanged`) only when the
words on it change and somebody's there to see. `read slate` and examining it print the same rows.

### The cell walls

`scratch <words>` (`plugins/jail/scratches.js`) puts a line into the wall of an open cell, and it's there for whoever's in next. The walls are the rows
with `flags.cell_wall`: the cell's number, the floor that counts as being in it, its bunk, and the lines that were there from the start.

- **Who:** a prisoner. Not a visitor, a guest (`GUEST_DENIED_VERBS`) or somebody still in the vat.
- **Which wall:** the bunk you're on, or the cell you're standing in (`whereIs`, roomstage). On the walkway you're told to step into a cell. A
  player with only the words gets the wall they've used before, or the emptiest.
- **How much:** 40 characters, one every 20 seconds, eight lines a wall and one of them yours. A full wall loses its oldest.
- **Reading:** `read wall`, `read cell 5 wall`, or examining it. ROOM draws the same lines, sent through `room.boards` as `{ scratches: { lines, days } }`.
- **Staff:** `read wall` numbers the lines and names who wrote them. `scratch wipe <cell|all> [line]` takes them off.

The text is kept as typed, less any control or direction characters, and escaped wherever it's printed. Reads come from memory; the table is read once at
load and written once a scratch.

## The detention lock (2026-07-25)

The cell door's lock type is **`lock:detentionlock`**, registered by the jail plugin
(`registerLockType`, same seam as hololock/keycard/longwatch). It is permanently
engaged and unhackable; what varies is whether it recognises *you*. `detentionAuth`
passes when **both** are true:

- **no wanted stars** — live value via surveillance's `WANTED_STARS` action, falling
  back to the `wanted` player flag;
- **no open `jail_prisoners` row** — a sentence still running is its own gate.

So the lock is, in effect, **gated by wanted stars**: a clean visitor walks into and
out of the holding block freely, a released prisoner walks out the moment their row is
deleted, and anyone carrying heat — or still doing time — is refused. Both reads happen
only on an actual attempt to walk that one door, so this costs nothing anywhere else.

## Jailbreak

There is **one way out before your time's up**: the grate in the Wash Block, below. The door isn't one:
`canHack:false` means no deck bypass, and
the engine door-lock move gate blocks a suspect the detention lock refuses. You leave
when your record closes. (Until 2026-07-24 the door shipped `lock_state:"unlocked"`,
which made the whole lock moot — a prisoner walked `up` and the only consequence was
the escape penalty below.)
The escape machinery still covers any *other* way out of the cell (the door left open
behind an earlier release, the grate, an admin move): the `zone.entered`
listener treats arriving anywhere
**outside the cell block** (`inCellBlock()` — the cell plus every `flags.cell_block`
room) by anything but the guarded release as an escape —
- The legal gear the desk was holding is **bagged into evidence too** (forfeited).
- `WANTED_RAISE` (surveillance action) puts your stars back — a jailbreak is a fresh
  crime, so you leave as a hot fugitive.

Previously the door was a difficulty-10 *hackable* hololock (jailbreak via a smuggled
`item_hack_deck`); that path was closed to make the station police-only.

**The grate** ([grate.js](../plugins/jail/grate.js), [precinct-9.md](proposals/precinct-9.md) section 8d). `unscrew` it
with anything tagged `screw_tool`, four screws at 40 seconds each, then `crawl` through to the Drain Junction. An
officer looks in on his round, after boots on the stair: caught, you lose the tool and get longer. Out through it is an
escape like any other, except that `WANTED_RAISE` carries a `head_start` of a minute. In through it is a visit. A debt
isn't left behind: a negative `held_credits` goes back on the player.

## Persistence

`jail_prisoners` survives restarts. On boot the plugin loads every row and either
releases immediately (deadline already passed while the server was down) or
reschedules the remaining time. Offline players are relocated DB-only; the timer
still returns their items.

### The roster lives in RAM (2026-10-07)

The in-memory `imprisoned` roster maps each prisoner to `{ releaseAt, stars, handle, charge, off, tab }` (the last two are the time taken off and what's been bought on the fine). It is read once
at boot and kept current by every writer, so the 1-minute tick pushes each online prisoner's HUD
star countdown without a round trip:

- booking sets the entry from the INSERT's `RETURNING release_at`
- `release()` (timer, boot catch-up, pardon) and `escape()` clear it, including when their
  `DELETE ... RETURNING` finds the row already gone
- `reincarnatePlayer` and `purgePlayers` delete the row outside the plugin and emit
  `player.wiped`; jail drops the entry and cancels the release timer

If the boot read fails, the tick retries it each minute until one succeeds; a failed read is
never taken for an empty jail. The escape check still treats a roster entry as "maybe" and asks
the table before calling it a breakout, so a stale entry costs one query, never a false escape.
Releases are scheduled by `scheduleRelease` at booking and at boot, not by the tick.

The hourly evidence purge keeps the oldest `created_at` in RAM: read once at boot, set by
`lockUp` when the locker was empty, and re-read by the purge in the same statement as its DELETE.
The hour passes with no query until that row is older than the 3-day window.

## Tables

All are runtime tables (schema exported, rows not) in `SCHEMA_SQL` — apply with
`npm run db:schema`:

- `jail_prisoners(player_id PK, cell_zone, release_zone, release_at, stars, held_items, held_credits, fine, charge, time_off_ms, created_at)`
- `police_evidence(id PK, item_id, quantity, condition, custom_data, source_handle, created_at)`
- `jail_scratches(wall_id, place, text, player_id, handle, created_at)`, keyed on the wall and the place on it

## Content

The cell door, Detention Officer Kohl (`npc_precinct_guard`), the two other officers
(**Pryce**, **Marlow**) and the cells' bunks, toilets and doors are content files in
Precinct 9. The Block, Holding, the release room (Lobby) and the bullpen are its zones. The rooms, and
every piece in the Block, are written by `scripts/content/precinct-rooms.mjs`.

## Files

- `plugins/jail/index.js` — the whole system (fine, booking popup, shift roster, HUD decay,
  the `lock:detentionlock` type + `detentionAuth`, the `sentence` readout)
- `content/doors/door_precinct_cell.json` — the detention lock, authored **locked**
- `content/furniture/furn_cell_charge_sheet.json` — the readable charge sheet on the bars
- `plugins/jail/lockup.js`: the people locked up, the regulars, the round and the slate
- `plugins/jail/scratches.js`: the `scratch` verb and what's on the cell walls
- `client/game/js/panels/gl/room-station.js` and `room-papers.js`: the duty desk, the bullpen and Holding's fittings, and what's printed or scratched on them
- `client/game/js/panels/room-roll.js` and `room-mess.js`: the chalk on the slate, and the dirt on any room's floor
- `content/furniture/furn_precinct_clone_vat.json` — the custodial clone vat at the end of the Block
- `plugins/jail/regress.js` — contraband classification, clean-death passthrough, confiscate↔restore round-trip
- `client/game/js/panels/arrest.js` — the booking-record popup (`arrest_notice`)
- engine seam: `server/engine/gameLoop.js` `handlePlayerDeath` (`player.respawnZone` hook + corpse skip)
- action seam: `plugins/surveillance/index.js` (`WANTED_RAISE`, `WANTED_CHARGES` rap sheet,
  `WANTED_PEAK`, `WANTED_CLEAR`, `CHARGE_CRIME`); the plugin also dispatches `TELEPORT`
  and registers `ARREST`
