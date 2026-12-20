# The city net

**Status: phases 1 to 3b and 4a built (the desktop, the shell, Cyd's drive, Dead Air BBS, handles, posts and mail, floppies, and games including live ones on the screen); phases 4 to 7 are design.** The working name is PRISM. Nothing in the repo uses that name; the in-game paint brand Prismatik is the only near clash.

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

Using a computer from the room powers its CRT on and goes straight to the console: the picture opens out of a white line, and `EXIT` or Escape powers it off. The Claude window and desktop described next are parked: their code stays (`altTab`, `drawDesktop`, and the session's `desktop` mode, which regress still drives), but nothing opens on them. F2 puts the console over the whole window, drawn at the display's own resolution, and back; the choice is remembered on that device, so a player who likes it full screen gets it full screen every time.

Cyd's monitor shows the Commodore's boot lock when nobody's at it: the light blue border, the banner and `PASSWORD?` (the `basic` page of `paintDesktop` in `gl/room-screens.js`).

**The boot lock.** A terminal with `boot_pass` in `flags.terminal` asks for a password before the shell boots. Each player keeps their own for each machine, as a scrypt hash in the player flag `net_pass:<furniture id>`, so nobody locks anybody else out. The first time, the screen shows the factory password (`boot_pass`, 1234 on Cyd's); typing it asks for a new one of 4 to 16 characters, twice, and the factory one is refused as the new one. A wrong password is `?ACCESS DENIED  ERROR` and the prompt again. Escape at the lock sends `__off` and powers it off. `DIAL` waits until it's unlocked. This is separate from the drive's own `LOGIN`.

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

## The machine: a Commodore with modern touches

The shell is a C64 in its bones: 40 columns, `READY.`, `LOAD "NAME",8`, PETSCII blues, blocks free and `?SYNTAX  ERROR`. The touches from 2076 are small and few, and each one should feel like somebody fitted it later, not like the machine was designed for it.

- **It forgives.** Case doesn't matter, the first letters of a command will do, and `ls`, `cat` and `rm` work as well as `DIR`, `LIST` and `SCRATCH` (built).
- **Tab completes** a file name or a number from the machine's dial list, and up-arrow recalls the last line. Nobody had this in 1984.
- **A clock and a battery** in the top row on a portable deck: `12:04  ▮▮▮▯  LINE 2400`.
- **A real-time screen for games** (built): a live program owns the glass at 60 frames a second, while the rest of the shell stays turn-based.
- **The dial list** (`PHONEBOOK`): numbers you've connected to are kept on the machine, with the board's name once you've seen its welcome. It's a file, so it copies to a floppy and trades.
- **A theme poke.** `POKE 53280,n` sets the border colour and `POKE 53281,n` the background, from the C64's sixteen colours. The machine remembers it while you're sat there.
- **On the room's screen** (built): the CRT is drawn on the monitor in GLASS, so you can look round the room while you type.

What it never gets: windows, a mouse in the shell, fonts, or anything that makes it a modern PC. The desktop outside the shell is modern; the shell is 1984.

## Programs

A file with `program: <id>` runs. Turn-based programs live on the server in `plugins/citynet/programs.js` and take one typed line at a time. Live programs are marked `live` there and run on the screen in `client/game/js/panels/citynet-carts.js`; only their end comes back, as the line `__end <score>`. That score is the player's word for it, so nothing may ever be paid out on a live score. The best score for each game is kept on the session, in RAM.

| Program | Where | Kind | What it is |
|---|---|---|---|
| GUESS | Cyd's drive | turns | Guess the number from 1 to 100 |
| SLUMLORD | Cyd's drive | turns | HAMURABI moved to Old Coldwater: ten years of buying rooms and paying for repairs. Skimp and the tenants burn your car |
| PADLANDER | Dead Air | turns | Land a cargo pod on a roof pad |
| DOCTOR | Dead Air | turns | ELIZA. It turns your words round and asks about your mother |
| SNAKE | Dead Air | live | Eat the `@`; every one makes you longer and faster |
| CYCLES | Dead Air | live | Light cycles against the machine, which gets quicker each time you win |
| ROCKS | Dead Air | live | Dodge the debris falling from the Curtain |

To add a game, add its entry to `PROGRAMS`, its cart to `CARTS` if it's live (regress fails a live program with no cart), and put the file on a node or drive under `content/net_nodes/`.

Programs still to write: a text adventure set in the Under (`UNDERDARK`), a two-player game over the line (`DUEL`: two players on the same board play battleships through mail), `STARTRK` after the 1971 Star Trek, a music tracker that plays through SIREN, and `CHESS` that reads the gametable's engine.

## Hacking

Hacking on the net is built on the systems that already exist, never beside them. Nullcraft's first rule holds: **nothing here invents a second copy of state that already exists** ([systems-nullcraft.md](../systems-nullcraft.md)).

- **Each locked node area and locked drive is a `tech.targets` contributor**, in `plugins/citynet/nulltarget.js`, as surveillance and augments are. The substrate rolls, traces and narrates; the contributor's `apply` opens the area.
- **Trace is Nullcraft's trace.** There's no net trace clock. Its 60% threshold tells the sysop, and 100% drops the line (a lockout). It fades when read, about two minutes to half.
- **Security is derived** from what the node already says: its baud, whether it's a hobby board or a corp's, and the sysop's own level. No `security` number is authored.
- **The odds** are the `hacking` skill against that security with the deck's `hack_penalty` from [hack-gear.js](../../server/engine/hack-gear.js); a failure burns the deck through `damageHackDeck`, and skill gain uses the margin rule.
- **The puzzle** is how the operation is played on a 40-column screen: a dump of words of one length, and each guess says how many letters are in the right place. Skill sets how many guesses you get and how many duds are taken out. Solving it opens the area whatever the roll; running out falls back to the roll. Each wrong guess adds trace.
- **The crime.** A trace that reaches 100% names the line you called from, and the hack is a crime through the existing crimes and wanted system. The line is the point: see payphones below.

## The phone system

- **Exchanges.** A number's first digits say its district: `555-01xx` the Marrow, `555-07xx` Halcyon Fields, `555-09xx` Old Coldwater. A number tells you roughly where a board is before you dial it.
- **A line belongs to a room.** A terminal's `line` is the room's phone line. A trace finds the room.
- **Payphones** are terminals in the street (`flags.terminal` with `public: true`) that take a coin a call. A trace that finds a payphone finds a street corner, and SPECTER-PD goes there, not to your flat. Hacking from home stays the easiest way to get caught.
- **Wiretaps.** SPECTER's `plant` puts a tap on a room's line. A tap logs every number dialled from that line, for the police or for whichever player planted it; `sweep` finds it. A tap is a `security_devices` row like any bug, never a new table.
- **War-dialing.** `SCAN 555-07` is a program that dials a hundred numbers, one at a time, at the modem's own speed. Most are dead air. Some are fax lines, some a voice that says hello, and a few are boards nobody lists. A scan is loud: it adds trace on every exchange it touches.

## Boards as places

Every board is a place with an owner, a mood and something worth finding. The first ones after Dead Air:

- **A corp intranet** (a Halcyon number). Hard to get into, full of paydata, and its sysop is a machine that answers mail too politely. The first hacking target.
- **The Null's board.** Invitation only: a handle already on it vouches for you, and the Null's standing gates the vouch, as Nullcraft's door does.
- **A Wildblood board in the Under**, on a line that shouldn't exist. Slow, at 300 baud. Its posts are the Under's history, and they don't care what the city thinks.
- **A SPECTER honeypot** that looks like a warez board. It logs every handle that downloads and every line that called it. Its file list is a little too good.
- **A church board, a fishing club, a lonely hearts board.** Boards that are just people, because most of the net is.

Boards come alive without a tick: an authored post carries an in-game date and is shown once the clock passes it, so a board's story unfolds over weeks with no writes. NPC sysops answer mail with parley patterns ([systems-parley.md](../systems-parley.md)).

## Paydata

A file worth money is a file with `value`. Download it to a floppy and a fence buys the disk; a corp's file is worth most to its rival ([systems-corps.md](../systems-corps.md): this is the first piece of corp espionage). The job board offers net gigs: "pull `LEDGER.DAT` off 555-0719 and leave the disk in the drop at the Slip." Stolen handles send mail as their owner, which is social engineering: a forged letter to a sysop asking for a password reset.

## Easter eggs

The net is where Architect hides things. The rule: every egg is content (a file, a post, a number, a hidden command answered by a table in `plugins/citynet/eggs.js`), every egg is fair (there's a clue to it somewhere in the world), and none pays out more than a curio. The eggs are listed here so nobody adds one twice; this section is spoilers, and the dev panel never shows it to players.

**In the shell**

- `LOAD "$",8` lists the floppy, as it did on the real thing.
- `SYS 64738` resets the machine to its boot screen. `SYS 49152` answers `?NOTHING THERE. YOU WERE EXPECTING SOMETHING?`
- `POKE 53280,0` and the other colour pokes work (see above). `PEEK(0)` gives a number that changes with the game clock.
- `10 PRINT "HELLO"` / `20 GOTO 10` and `RUN` fills the screen until STOP. Two lines of BASIC are the only BASIC the shell runs, and that's the joke.
- `HELLO`, `HI` answer `READY.`; `XYZZY` answers `NOTHING HAPPENS.`; `PLUGH` answers `A HOLLOW VOICE SAYS "FOOL."`
- `SUDO` answers `?THIS ISN'T THAT KIND OF COMPUTER  ERROR`. `CLAUDE` alt-tabs back to the Claude window.
- `LOAD "*",8,1` on a disk with nothing on it plays a cassette-loading screech and then says `?FILE NOT FOUND  ERROR`.

**On the boards**

- Dead Air's sysop Lowbaud has a mail address. Mail him the word `ENOUGH` and he sends back a number that isn't on any list.
- A post on Dead Air from 2071 is signed by a handle that later shows up on the Null's board.
- The number of the marina office on Cyd's drive answers. The marina's board is two lines long and the second line is about the spanner.
- `555-0000` rings forever and never connects. `555-1984` is a board with one file, `BIGBRO.TXT`, which says only `NOT HIM. US.`
- The vet's number, from `PHONE.TXT`, is a board for cat owners. Scrappy's medical notes are on it, and they're why the password is what it is.
- Dialling the Echelon's own number from Cyd's desk gets a busy signal, because you're on it.

**Cross-system**

- A high score of 1000 in SNAKE puts the handle `KILOBYTE` in your Dead Air mail: the author, impressed, with the source code (a file that LISTs the whole game).
- War-dialing the 01 exchange at three in the morning (game clock) finds a board that's only up at night.
- The SPECTER honeypot's file list includes `HONEYPOT.TXT`. It says `YES.`
- **The Architect's line.** Deep in the Nullcraft ladder there's a number that connects at a baud no modem can do and prints `AUTHENTICATION ACCEPTED. YOU SHOULD NOT BE HERE.` It's the one place on the net where "the AIs don't listen" stops being true, and it's never explained.
- A printed listing in a room: a scrap of paper on a table with a program typed out. Typing it in, line by line, runs it. The only way to get that program.

## The first machines

Residence 24 in the Solenne is Cyd's. His PC (`furn_solenne_b_pc_desk` in the east room) is the first terminal:

- It asks for a password before it boots (the boot lock above).
- Its drive holds his mail and logs, about him and the Echelon, behind his password, which is the cat's name. `SLUMLORD` and `GUESS` are on it.
- It has a line, and the number of the city's first public board is in `PHONE.TXT`. That board is Dead Air.

## Phases

1. **The shell and one board** (built). The `citynet` plugin with `use`, `dial`, `hangup` and `net`, the desktop and CRT panel (`client/game/js/panels/citynet.js`), Cyd's PC and its drive (`net_drive_cyd`, the password is the cat's name), and Dead Air BBS on 555-0134, read only. Its number is in `PHONE.TXT` on Cyd's drive.
2. **Players on the net** (built). Log on as `NEW` to take a handle and a password: 3 to 12 letters, numbers, `-` or `_`, one per player, never two that differ only by case. P on a board posts a subject and a one-line message, at most one post every 30 seconds. 3 is mail on that board: W writes to a handle, R replies. A guest can read but can't take a handle, post or mail, since a guest's words don't stay.
3. **Disks** (built). The floppy item, sold at Ohm Sweet Ohm for 3; `INSERT`, `SAVE`, `LOAD ,8`, `SCRATCH`, `LABEL`; `[D] DOWNLOAD` from a board's files to the disk in the drive; programs that run. A written disk is `custom_data.disk` on its inventory row, at most 16 files; `disk` is an instance key, so blanks stack and written disks don't. A copied file keeps its words and never its lock.
3b. **Games** (built). Live programs on the screen (`citynet-carts.js`): SNAKE, CYCLES and ROCKS; and SLUMLORD and DOCTOR among the turn-based ones.
4. **Hacking.** The `tech.targets` contributor, the puzzle, Nullcraft's trace and the crime. One corp board as the first target.
4a. **The screen in the room** (built, not yet seen in a live room). With the room walked in GLASS the screen is drawn on the computer's own monitor (`citynet-glass.js`, through `setLiveScreen` in `gl/room-screens.js`, which `gl/interiors.js` uploads in place of the still page), so the mouse looks round the room while the keys go to the machine. The shell sits in an emulator window on the 21:9 desktop: a bowed tube, scanlines, phosphor glow, a roll bar and a slight flicker. Every monitor showing the same page shows it, so two machines that should differ need different `look.screen` pages.
4b. **The phone system.** Exchanges, payphones, wiretaps and war-dialing.
4c. **Boards as places.** The Null's board, the Wildblood board, the honeypot, the dated posts, and the first eggs.
5a. **WARDEN cameras** (built). `555-0911`, the WARDEN poles' maintenance line, has guest access left on. A node with `cameras: "warden"` adds `[4] CAMERAS`: a directory of every pole, nine to a page, and a live feed from any one: the corner, the time, the way the lens is pointing (the same sweep GLASS draws, `client/shared/warden.js`) and who's in shot, read off the world's Maps (`plugins/citynet/cameras.js`). The picture is GLASS itself, painted on the player's machine from the pole's lens four times a second and cut to the C64's sixteen colours (`client/game/js/panels/warden-shot.js`) into twelve rows the board leaves blank; the server sends only the pole, the level and a small map window (`cam` on `net_screen`). A feed opens at the lowest resolution: a blocky picture and a count of shapes. `[E] ENHANCE` steps it up three times (320x200, 640x400, 1280x800, full): the picture sharpens from 64 pixels across to 320, and the names go from unreadable to half read to whole. A new camera starts low again. Gridrot posted the number on Dead Air. It's free for now; locking the guest login and making it a hack is phase 4.
5. **Reach.** `SYSTEMS` menus on nodes that run doors, cameras, lifts and alarms. A menu lists what that building's node reaches, and each command calls that device's own `apply` through `tech.targets`; nothing new controls a door.
5b. **Paydata.** File `value`, the fence, net gigs on the job board, forged mail.
6. **Player boards.** A player's terminal with a line can host a node and its sysop runs it.
7. **The portable deck.** A deck that runs the shell when jacked into a wall port or a phone line in the world. Never from nowhere.

## Open questions

- The final name.
- Whether a phone line comes with a flat or is a monthly bill. A bill makes payphones and wiretaps matter more.
