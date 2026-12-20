# citynet

The city net, phase 1 of [docs/proposals/city-net.md](../../docs/proposals/city-net.md): a computer you sit at, its desktop, an 8-bit shell, its drive, and a bulletin board you dial.

## How it plays

1. `use computer` at furniture with `flags.terminal`. The screen comes up over the room pane on the Claude window the machine was left on, alt-tabs to the desktop, and shows its icons.
2. Double-click Terminal (or `net open terminal`). The shell boots to `READY.`
3. `DIR`, `LIST <file>`, `LOGIN` for the drive's locked files, `DIAL <number>`, `CLEAR`, `EXIT`. First letters will do when they can only mean one command (`HE` for `HELP`), and `LS` and `CAT` work too. Mistakes answer as a C64 would: `?SYNTAX  ERROR`.
4. Dialling plays the whole call through SIREN's sfx bus (`client/shared/modem-sound.js`): dial tone, the digits, a ring, the billing delay and the handshake of the board's speed. A 2400 baud call takes about sixteen seconds to connect, and the board's text then arrives at 240 characters a second. A board with its one line in use gives the busy signal.
5. The board asks `HANDLE (NEW OR GUEST)?`. `NEW` takes a handle and a password, your own handle asks for its password (three wrong and it hangs up), `GUEST` reads only.
6. On a board, the menus take one key: a number, `Q` to go back, `G` to hang up. `L` logs on from the menu, `P` posts on a board, `3` opens your mail there, `W` writes and `R` replies. Questions (handle, subject, message) take a typed line; an empty one cancels.
7. Floppies: buy one at Ohm Sweet Ohm, `INSERT` it, then `LOAD` a file into memory and `SAVE` it to the disk. `LOAD "NAME",8` reads it back on any machine, `RUN` runs a program (`STOP` breaks out), and `[D]` on a board's file downloads it to the disk in the drive. `DIR 8`, `SCRATCH`, `LABEL`, `EJECT`, `NEW`.
8. Escape backs out a level. `net off` or the power button leaves the computer, and so does leaving the room.

## Verbs

| Verb | Does |
|---|---|
| `use <computer>` | Sits you at a terminal. A specialized action gated on `flags.terminal`; anything else falls through to the other `use` handlers. |
| `net <line>` | Types a line on the screen. The CRT panel sends every line this way, so the log rung gets the same screens as text. |
| `dial <number>` | Dials from the shell, booting it first if you're on the desktop. |
| `hangup` | Drops the line back to the shell. |

## Data

- `flags.terminal` on a furniture row: `{ drive: <net_nodes id>, line: true|false, boot_pass }`. With `boot_pass` the machine asks for a password before it boots: the factory one the first time, then one each player sets for themselves, kept as a hash in the player flag `net_pass:<furniture id>`.
- `net_nodes` rows (`content/net_nodes/`), `kind` `board` or `drive`. A board has `number`, and `data.welcome`, `data.sysop`, `data.boards[].posts[]` and `data.files[]`. A drive has `data.files[]` (a file may be `locked`), `data.password` and `data.hint`.
- The nodes are read off the checkout at boot (`bootSource: 'files'`). Nothing here queries the database.
- A session is RAM only and ends on logout or leaving the room.
- A board's `data.baud` (default 2400) picks its modem standard and text speed, `data.lines` (default 1) how many can be on at once, and `data.goodbye` what it says as it hangs up.
- A written floppy is `custom_data.disk` (`{ label, files[] }`) on its `player_inventory` row; writing a blank from a stack splits it off (`store.writeDisk`). Disks are read at `INSERT` and written on `SAVE`, `SCRATCH`, `LABEL` and download, never per key.
- Programs are `programs.js`: a listing, `start(seed)` and `input(state, line)`. A file names one with `program`.
- Handles, posts and mail are `net_handles`, `net_posts` and `net_mail` (player rows), through `store.js`. One handle per player, unique ignoring case, with a salted scrypt password. Posts are cached per node at its first dial and written through; mail is read once per connect. A post every 30 seconds at most. Guests read only.

## Not built yet

Hacking a board, systems that reach doors and cameras, boards hosted by players and the portable deck. See the proposal's phases.
