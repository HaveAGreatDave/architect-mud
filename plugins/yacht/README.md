# yacht

**Purpose** — The Echelon, the private superyacht in Coldwater Basin. This plugin owns
who may board her, who may steer her, how she moves and what her crew do. The rooms,
furniture, and NPCs are plain world content flagged `flags.yacht`; the plugin is the law that keeps
the wrong people off the deck.

## Registered actions

None (specialized actions). Registers a lock type and a move gate imperatively:

- **Lock type `yachtlock`** (`tags['lock:yachtlock']`) — a door that opens for any invited player.
  Tag it `{ ownerOnly: true }` to tighten a threshold to the owner (Cyd) alone — used on Cyd's
  private suite, so even invited guests can't enter her quarters. Not hackable; the invite list (or
  ownership) is the only key.
- **Move gate `yacht:board`** — blocks a foot entry into any `flags.yacht` zone from a non-yacht tile
  unless the mover is invited/admin. The "non-NPC bouncer."

## Commands

- `invite <player>` — add a player to the invite list (admin only).
- `uninvite <player>` — remove a player from the invite list (admin only).
- `invite everyone` opens her to visitors and `uninvite everyone` shuts her again ([open house](#open-house)).
- `con <player>` lets somebody steer her and run her engines, and `con back` takes it back. `con` says who has it (Cyd and admins).
- `invites` — list the invite list (admin only), with whether she's open and who has the con. Admins operate the console but are NOT approved
  to board until they add themselves; only the owner (Cyd) and listed players have access.
- `helm` takes the wheel on her bridge, and lets go of it. `helm chase` opens the view of her from astern. The console's
  controls can all be typed too: `helm half ahead`, `helm port 15`, `helm auto`, `helm berth` ([the list](../../docs/systems-helm.md#verbs-pluginsyachtindexjs-admin-only-from-her-bridge)).
- `sail` with no direction says where she is and what she's doing.
- `sail <direction or bearing> [bell]` brings her round to that heading and holds it (from her bridge, for Cyd, an admin or whoever has the con, as every order to her is).
- `sailto <x> <y> [bell]` lays in a passage to a water tile, and alongside if there's a pier there.
- `engine` below says how her engines and generators are. `engine start|stop|trip|reset [port|starboard|both|one|two|generators|all]`
  works them, and `engine board` stands you at the control room's board (looking is anybody's, working them takes the con).
- `stop` is the ordinary stop verb, and from her bridge it takes the way off her.
- `dock` lowers the gangway to the pier she's lying beside, or brings it in.

## Movement & docking notes

How she moves is in [systems-helm.md](../../docs/systems-helm.md#how-she-moves). In this folder, `ship.js` is the ship on
the real Basin (planning, rehearsing and running a passage, with no server in it), `wheel.js` is who has the wheel and what
their hands are asking for, `engines.js` is the engine room and the watch who keep it
([how it works](../../docs/systems-helm.md#the-engine-room)), and `index.js` is the orders and what follows from them.

- **Her exterior zone's `grid_x`/`grid_y` follow her tile by tile, in RAM**, and `vessel.moved` is emitted each time. The
  interior map never moves. Where she lies is written to the world flag `yacht_echelon_pos` when she stops and read back at
  boot, so a deploy doesn't bring her home.
- **She floats over the water tile under her.** Open water to her is `isNavigable`: water by its terrain, with no pier or
  building on it.
- **The gangway is two `zone_exit_overrides` rows** (`source='yacht_dock'`), one each way between her exterior and the pier,
  guarded by `yacht:board`: only guests walk aboard, and anybody aboard may step ashore. It goes down when she comes to rest
  alongside, starboard-to, and comes in the moment she gets under way.
- **Nobody steps off her while she's under way**: the free camera's `footstep` refuses, since the next tile is water.
- `regress.js` gives her real orders and runs her clock forward (`hurry`), then puts her back where she lay (`putBack`).

## Open house

`house.js` is who's a visitor and where they may go, with no server in it. While she's open, anybody may walk aboard while
she's alongside, and everybody sees her on the map. It's one world flag, `yacht_open_house`, so she stays open through a restart.

- **A room is open because its zone says so:** `flags.open_house`, `'room'` for somewhere to visit and `'way'` for a hall, stair
  or side deck on the way there. `scripts/content/echelon-dress.mjs` writes it (`OPEN_HOUSE`). Every open room can be reached
  through the others, or `regress.js` fails.
- **The gate says no, and the door says it first.** `yacht:board` refuses a visitor anywhere else, and the `room.barred` hook has
  plugins/roomstage show them that door shut, locked and with nothing to hack. It's an ordinary door to everybody else.
- **A visitor is never smitten.** One who turns up somewhere private (teleported, or logged in there) is walked back up to the
  foyer. That includes anybody who flies in on an open day.
- **Shutting her** doesn't put anybody in the water. Visitors are told once she's alongside, have two minutes, and then they're
  walked to the pier. One who logged out aboard while she was open counts as a visitor when they're back, so the same happens to them.
- Being on the invite list is as it was: the whole ship but Cyd's suite.

## Her crew

Five people, written by `scripts/content/echelon-crew.mjs` with their shifts, bunks, rounds and talk (`--check` fails a spot
nobody can walk to, a round outside its shift, or an hour with nobody on watch). `crew.js` runs them.

| | Post | Shift | What they do for you |
|---|---|---|---|
| Beatriz Solano, captain | bridge | 06 to 18 | Takes the wheel when you let go, and answers orders |
| Oskar Lund, engineer | control room | 08 to 20 | Starts the engines when the bridge rings, as fast as they can walk there |
| Dewi Haldane, chief steward | saloon | 09 to 21 | Meets visitors in the foyer |
| Linh Tran, chef | galley | 05 to 14, 16 to 20 | Sends lunch up in the dining room lift at 13:00 and supper at 19:00 |
| Wim Sorrell, deckhand | bridge | 18 to 06 | The night watch, the lines and the gangway |

- **They use the ordinary NPC engine**: shifts, home life and sleep. `flags.no_outing` keeps them aboard, and `flags.bunk` says
  which bed is whose. `flags.ship_crew` says what somebody does (`does`), their `rounds` and their `spots` in each room.
- **Where they stand is a spot in their room**, off its furniture (`spots.js`), and it changes every 50 seconds. The Room text says
  the same thing you'd see (`describe`), so the text game has it too.
- **They can be sent for** (`call`). With nobody on shift the ship runs herself, as she did before there was a crew: an engine is
  still started, and it says the watch below did it.

## Minimap visibility

Registers a `registerMinimapNodeFilter` predicate (engine seam in `world.js`) so the Echelon's
exterior tile renders as a boat **only** for invitees/admins, or everybody while she's open; everyone else sees the open water tile
underneath it (the yacht floats over a real Basin water tile, and `applyMinimapVisibility` resolves
the overlap per viewer). The filter is backed by an in-memory `invitedIds` cache (the DB stays the
security source of truth; the cache only feeds the sync display path). Applies to the sidebar minimap
and the tablet bigmap (zone/regional). The boat glyph is `client/game/assets/zone-icons/boat.svg`,
selected by the exterior tile's `flags.icon = "boat"`.

## Helipad (fly-in access)

The exterior tile carries `flags.airfield_id` + `flags.hangar_interior_zone = zone_echelon_helipad`,
so a Dragonfly (VTOL) can set down on the yacht's map_world tile and `parkAt` disembarks its occupants
into the open-roof helipad interior (`flags.open_sky`). The airfield moves with the yacht. `parkAt`
now emits `zone.entered` on landing, so an uninvited pilot who sets down on the Echelon is smitten by
the same backstop as any other intruder. This is the "only accessible by helicopter" path.

## Secret teleporter (owner's private access)

A concealed closet (`use`, `requiredTag: teleporter`) links Cyd's Embassy apartment (`zone_apt_9`) to
the boarding foyer and back. `doUseTeleporter` self-resolves the closet in the room and gates on
`isInvited`: an approved user is whisked aboard (bypassing docking, but the destination's own
`zone.entered` smite still applies); anyone else gets a mundane "it's just a closet" line so the
mechanism is never disclosed. Furniture: `furn_echelon_closet_embassy` / `furn_echelon_closet_foyer`.

## Events consumed

- `zone.entered` — if an online player who is not approved (not Cyd, not on the list) lands in a
  `flags.yacht` zone (forced, teleported, glitched past the move gate, or flown in), they are smitten
  via `handlePlayerDeath`. The backstop the move gate can't cover, since `TELEPORT` and flight
  arrivals bypass move gates by design. **Exception: her weather deck** (the `flags.vessel` exterior
  tile) — see the waterline below. Standing on open deck is not a trespass; being in her rooms is.

## Dependencies

- `doors` — the lock registry (`registerLockType`) the `yachtlock` type plugs into.

## Data schema

- `yacht_invites(player_id PK → players, added_by, added_at)` — one row per approved non-admin
  player. Admins bypass the list. Runtime state, excluded from the content export.

## Access model

Three layers, in the order a body gets aboard (a visitor on an open day passes the second as far as the open rooms, and the third never touches them): `yachtlock` (interior doors) → `yacht:board` (the
gangway) → `zone.entered` smite (the backstop). Owner: Cyd (an admin).

### The waterline

Her exterior tile is flagged `vessel`, which makes it boardable **from the water by anyone** — swim
out to a tile alongside and `embark` (the mechanic is generic and lives in `plugins/swimming/`; see
[systems-swimming.md](../../docs/systems-swimming.md)). That is deliberate: the gangway is her front
door and has a bouncer, but the waterline is the back of the boat and is meant to be a real way on.
What it does NOT do is open her up —

- the deck counts as **outside** on the way in, so the hatch to the foyer runs `yacht:board` in full
  and refuses an uninvited swimmer;
- the smite skips the deck only (every interior zone is unchanged), so a boarder is turned away, not
  erased;
- walking aboard from a **pier** is still refused — the swim route reaches the deck by `TELEPORT`,
  which never sees a move gate;
- the water tile under her hull is **closed to swimmers** (`swimming:vessel-hull`) — you stop at her
  waterline and climb, you don't swim under her.

## ⚠ An EMP takes the plotter, and she can still be steered

A pulse that lands within twelve tiles of her exterior tile kills the bridge for the duration: the
radar plot goes **empty** (not stale — the helm client clears its plot off an empty list, so a
skipped push would freeze traffic on the glass that is no longer there) and `sailto` refuses.

⚠ **`sail <direction>` keeps working, and that split is the feature.** A ship is steered by eye off
a compass and always has been; what the pulse took is the box that knows where things *are*.
Refusing to let her move at all would strand everybody aboard for the length of the blackout, which
is the "never fatal on its own" rule the hero events are built to — and it applies here with more
force, because she is a building people live in. She joins by answering `vehicle.crewed`, and
⚠ only when somebody is **aboard**: that list also decides where a pulse can land, so an empty ship
at the quay would be an epicentre rolled onto furniture. See
[systems-weather-extreme.md](../../docs/systems-weather-extreme.md).
