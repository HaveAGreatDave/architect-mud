# The city net

**Status: phases 1 to 3 built (the desktop, the shell, Cyd's drive, Dead Air BBS, handles, posts and mail, and floppies with programs that run); phases 4 to 7 are design.** The working name is PRISM. Nothing in the repo uses that name; the in-game paint brand Prismatik is the only near clash.

A dial-up network in the style of a Commodore 64 and the bulletin boards of the 1980s. You sit at a computer, it boots to `READY.`, you dial a number you found on a note, the modem screeches, and you're on somebody's board: menus, posts, mail and files. Some boards hold things worth stealing, and the hack is a skill check you can beat with a puzzle.

## Why it's 8-bit in 2076

The AIs read everything fast and wide. A 300-baud line carrying 40 columns of PETSCII is beneath their notice, and a board run from a flat on a phone line is a place they don't bother to look. So the people who want to talk where the AIs don't listen use the old protocols on purpose. The machines can be anything: a modern PC runs the shell as easily as a beige box. The net is a counterculture, cheap and a bit smug about it.

The tone is house voice ([house-voice.md](../reference/house-voice.md)): boards are written by their sysops and users, so they're documents that tell a story, in plain words, with handles, in-jokes and the odd flame war.

## What there is

- **Terminal.** A furniture row with `flags.terminal`: `{ local: <disk>, line: true|false, owner }`. `line` says it has a phone line and can dial. `local` is the machine's own drive: files and mail, with an optional password.
- **Node.** A board you can dial, authored in `content/net_nodes/<id>.json`: its number, name, sysop, its menu tree, its boards, its files, and a security level per area. Phase 1 nodes are authored; later a player's terminal can host one.
- **Board and post.** A board is a named list of posts on a node. Authored posts live in the node file; player posts go in a feature table.
- **Mail.** Mail between handles on a node. A feature table.
- **File.** Text, a dial list, a login, or a program (a game). Files live on a node, a machine's drive, or a disk.
- **Disk.** A floppy item whose `custom_data` holds files. You copy files onto it, carry it, sell it, and load it on another machine. This makes paydata, dial lists, logins and warez into things you trade.
- **Handle.** Your name on the net, set at the first login on a node. It isn't your character's name unless you choose it.

## Persistence and read tiers

Nothing in a session touches the database on a keystroke ([architecture.md](../architecture.md#read-tiers-where-data-lives-at-runtime)).

- Node definitions are content, loaded at boot into a Map.
- A session (who's on which machine, which node, which screen, the trace clock) is RAM only. A disconnect drops it.
- Handles, player posts and mail are rows in `net_handles`, `net_posts` and `net_mail` (`plugins/citynet/store.js`). A handle is cached per player once looked up. A node's posts are loaded when it's first dialled and written through on a post. A player's mail on a node is read once per connect, and reading a letter is one write.
- A disk's files are its item's `custom_data`, written when you `SAVE`.

## The screen

Using a terminal in ROOM pushes the camera into its monitor, and a 40-column CRT screen takes the room pane: scanlines, phosphor glow, a block cursor, key clicks. The panel is `client/game/js/panels/citynet.js` with its own `citynet.css`, and it borrows the tablet's scanline work in `tablet-os.css`. It mounts into the room pane, so it dispatches `pane:claimed` and `pane:released` ([mobile-layout.md](../reference/mobile-layout.md)).

A computer opens on whatever it was left on. Cyd's opens on the Claude window its monitor shows in ROOM (`paintDesktop` in `gl/room-screens.js`), alt-tabs to the desktop, and the Terminal icon there boots the shell. The monitor in the room still shows Claude.

The panel holds no logic. Every line you type is sent to the server as a command, so the text rung gets the same screens, and the log rung reads them as text.

Dialling is the whole call, as a modem's speaker played it, and it isn't hurried (`client/shared/modem-sound.js`). The relay clicks, dial tone (350 + 440 Hz), the number in DTMF at the Hayes default of 95 ms a digit, a pause while the exchange connects, a ring (440 + 480 Hz), the far end picking up, two seconds of nothing (V.25's billing delay), and then the handshake of the board's own standard: Bell 103 at 300 baud, V.22bis at 2400, V.34 above that. The speaker goes off when the carrier's up (ATM1). It's built sample by sample from the real signals, band-limited to a phone line and pushed through a small speaker, and played on SIREN's sfx bus through `engineNodes`. A 2400 baud call takes about sixteen seconds from the relay to `CONNECT 2400`. The screen keeps the modem's own words in step with the sound: the `ATDT` line, `RINGING`, then `CONNECT`.

A board's text then comes down the line at its speed: a tenth of the baud in characters a second, so 240 at 2400. Lines the last page already had stay put. Hanging up clicks the relay and shows the board's goodbye, then `NO CARRIER`.

A board has one line unless its file says `lines`. While somebody's on it, a call gets the busy signal (480 + 620 Hz) and `BUSY`.

## The logon

Connecting puts up the board's welcome and asks `HANDLE (NEW OR GUEST)?`.

- `GUEST` reads, and can't post or mail.
- `NEW` asks for a handle and a password twice. One handle per player, never a guest. The password is kept as a salted scrypt hash (`net_handles.pass_hash`).
- Your own handle asks `PASSWORD?`, typed blind. Somebody else's handle never logs on, whatever's typed, and the board doesn't say why. Three wrong passwords and the board hangs up.
- `G` at the logon hangs up. A blank answer is asked again.

## The shell and the menus

On a machine you're in the shell. It reads like C64 BASIC and forgives like a modern one: case doesn't matter, and the first letters of a command will do.

| Command | Does |
|---|---|
| `HELP` | Lists the commands. |
| `DIR` | Lists the files on the drive, or on the disk with `DIR 8`. |
| `LIST [file]` | Shows a text file, or what's in memory. A program shows its listing. |
| `LOAD <file>[,8]` | Puts a file in memory, off the machine's drive or, with `,8`, the floppy. |
| `RUN` | Runs the program in memory. `STOP` or Escape breaks out. |
| `SAVE [file]` | Writes memory to the floppy. The machine's drive is read only. |
| `NEW` | Clears memory. |
| `INSERT [label]` / `EJECT` | Puts a floppy you carry in drive 8, or takes it out. |
| `SCRATCH <file>` / `LABEL <name>` | Deletes a file from the floppy, or names it. |
| `DIAL <number>` | Dials a node. |
| `LOGIN` | Opens a password-locked drive. |

Mistakes answer like the real thing: `?SYNTAX  ERROR`, `?FILE NOT FOUND  ERROR`, `?ACCESS DENIED  ERROR  (LEVEL 2)`. Each one says what went wrong.

On a node you're in its menus: numbered choices (`[1] BOARDS  [2] MAIL  [3] FILES  [G] GOODBYE`), a login screen, and the sysop's welcome. `G` or `hangup` drops the line.

The verbs are `use` (on a terminal, already owned by the furniture system; the plugin adds the terminal case), `dial`, `hangup`, and one input verb `net <line>` for whatever's typed while the screen is open. Check [plugins.md](../plugins.md) for collisions before adding them; `net` isn't a client handshake, so it goes in plugins.md as a player verb.

## Hacking

A locked area on a node, or a locked drive, can be hacked instead of logged into.

- **The odds** come from the `hacking` skill against the area's security level, with the `hack_device` deck's `hack_penalty` from [hack-gear.js](../../server/engine/hack-gear.js) added in. A deck you carry is your modem's toolkit; it isn't a disk.
- **The puzzle.** The screen shows a dump of words of one length. You guess; each guess tells you how many letters are in the right place. The skill sets how many guesses you get and how many duds are taken out for you. Solving it gets you in whatever the odds; running out of guesses falls back to the roll.
- **Trace.** While you're on a node you're not entitled to, a trace clock runs. Each failed guess speeds it up. If it finishes before you hang up, the node's owner knows your terminal, and the hack is a crime through the existing crimes and wanted system. Hacking from your own flat is the easiest way to get caught.
- **Skill gain** uses the margin rule in hack-gear.js, like every other hack.

## Reach into the world

Later, some nodes run things: a building's door locks, its cameras, a lift, a shop's alarm. A node that controls something lists it in a `SYSTEMS` menu, and the commands there call the same lock, camera and alarm code the physical hacks use. The rules on what you may do from a screen, and what it costs, are their own and are worked out in that phase.

## The first machines

Residence 24 in the Solenne is Cyd's. His PC (`furn_solenne_b_pc_desk` in the east room) is the first terminal:

- Its drive holds his mail and logs, about him and the Echelon, behind his password. Whether the password can be found in the flat is the first puzzle and is decided when the content is written.
- It has a line, and the number of the city's first public board is in the flat. That board is the first node: a public BBS with a welcome, two or three boards of authored posts and a file area.

## Phases

1. **The shell and one board** (built). The `citynet` plugin with `use`, `dial`, `hangup` and `net`, the desktop and CRT panel (`client/game/js/panels/citynet.js`), Cyd's PC and its drive (`net_drive_cyd`, the password is the cat's name), and Dead Air BBS on 555-0134, read only. Its number is in `PHONE.TXT` on Cyd's drive.
2. **Players on the net** (built). Log on as `NEW` to take a handle and a password: 3 to 12 letters, numbers, `-` or `_`, one per player, never two that differ only by case. P on a board posts a subject and a one-line message, at most one post every 30 seconds. 3 is mail on that board: W writes to a handle, R replies. A guest can read but can't take a handle, post or mail, since a guest's words don't stay.
3. **Disks** (built). The floppy item, sold at Ohm Sweet Ohm for 3; `INSERT`, `SAVE`, `LOAD ,8`, `SCRATCH`, `LABEL`; `[D] DOWNLOAD` from a board's files to the disk in the drive; programs that run (`plugins/citynet/programs.js`: GUESS on Cyd's drive, PADLANDER on Dead Air). A written disk is `custom_data.disk` on its inventory row, at most 16 files; `disk` is an instance key, so blanks stack and written disks don't. A copied file keeps its words and never its lock.
4. **Hacking.** The puzzle, the odds, trace and the crime.
5. **Reach.** `SYSTEMS` menus on nodes that run doors, cameras, lifts and alarms.
6. **Player boards.** A player's terminal with a line can host a node and its sysop runs it.
7. **The portable deck.** A deck that runs the shell when jacked into a wall port or a phone line in the world. Never from nowhere.

## Open questions

- The final name.
- Whether a phone line is a thing a flat has or must be paid for.
