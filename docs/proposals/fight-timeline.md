# The fight timeline: one beat you can read, and a choice on every turn

**Status:** phases 0 to 6 built (2026-12-17 and 18): the order of blows on the server, timed to the millisecond, the action
slot with `pow`, `dodge` and the new `brace`, the `fight_beat` tape and its text line over the input, the one panel
inside the view with the tape along its top, the poses and turn colours, all of it in rooms walked in GLASS, and PvP
on the same beat, and an NPC fighting you on it too (2026-12-18). Phase 7, the same day: heavy blows you answer with
Brace or Dodge, the stagger and the counter, the panel in brushed steel, and the opening shot taken out. How it works as built is in [combat.md](../combat.md). It follows [fight-feel.md](fight-feel.md), whose slow beat, lock,
tells and called shots stay; the authority on the rules is [combat.md](../combat.md).

A fight still reads as chaos, on foot and in text. You can't always tell whose swing is coming, your own swing isn't
something you chose, and the screen shows too much at once. This proposal makes a fight feel turn-based without stopping
the clock: one beat in a fixed order, a tape that shows who acts next and what they mean to do, and a choice you queue
for each of your turns. The tick still runs everything, and nobody waits for anybody.

## What's wrong now

1. **The rhythm drifts.** You swing every 5 s (4 to 6 s by stance) and an enemy every 5.5 s. The only rule between them
   is that an enemy waits 1.6 s after your swing (`BEAT_GAP_MS`, combat.js `enemyAttackPlayer`). Its swing slips half a
   second a round against yours, so the gap between your blow and its blow is different every time, and a second enemy
   steps in on its own clock every 11 to 17 s (streetfoes `TOKENS.assistMs`).
2. **You don't choose your swings.** The tick swings for you the moment your attack cooldown lifts (gameLoop.js, four
   loops: enemy, PvP, NPC, a sleeping player). Stance, `pow`, `dodge` and `flee` are the choices, each on its own timer.
3. **Wind-ups are too short to read.** A haymaker clip is 1.15 s with its load at 30%, so about 0.35 s of wind-up. Your
   own wind-up is 550 ms (`WINDUP_MS`), started from a guess at your beat, and it relaxes if the server doesn't answer.
   An enemy's "!" shows for 850 ms. The body doesn't change colour or hold its pose.
4. **Five layers at once.** The fight panel, the fight-feel overlay (ring, "!", bursts, edge arrows, red edges, the part
   picker), the panache (encounter card, heat, combo, fight-over stamp), the damage numbers mid-screen and the stance
   aura, with the log printing under all of it. Nothing says where to look first.
5. **The HUD sits on the cockpit.** `osiris.css` has no rule for it, and `foot-combat.css` fixes it to the window
   (`position: fixed; bottom: 96px; left: 50%`), so in the cockpit layout it covers whatever is under it.
6. **Three fights.** The street on foot has the whole kit. A room walked in GLASS has none of the overlay
   (`fightFeelTick` is off when `s.inside`). Text has the log.

## Decisions (2026-12-17)

David's answers to the design questions:

| Question | Decision |
|---|---|
| Approach | A timeline, after Grandia's: one tape everyone moves along, a choice queued for your next turn, the clock never stops |
| No choice made | Your last action repeats |
| Defence | A choice you make on your own turn (Dodge or Brace), never a reflex test |
| Where | The street on foot, rooms walked in GLASS and text, on one beat |
| Several enemies | One is on you; the rest wait on the tape and show a step-in before it comes |
| Colour | You're always yellow and they're always red, whatever the theme; your own ink takes a slight tint from your stance |
| Panache | Heat and the combo move into the one fight panel; the encounter card and the fight-over stamp stay as short moments |
| Pace | 5 s beats, the enemy's blow fixed between yours, about 2.5 s to choose after it |
| Cockpit | The panel lives inside the 3-D monitor, docked to its edge, never outside it |
| PvP | The same tape; the other player sees your intent only as a plain icon (swing, heavy, guard) |
| Poses | Held key poses: the wind-up held, a smear on the blow, about 100 ms of freeze, a recovery pose |

## What the research says

- **An attack is wind-up, blow and recovery, and the wind-up is the warning.** It works when it's large, colour-coded,
  backed by a sound and always the same; Sekiro's one danger mark is the usual example ([Dark Souls 3's
  attacks](https://www.gamedeveloper.com/game-platforms/anatomy-of-an-enemy-attack-in-dark-souls-3), [readability in
  ARPGs](https://www.gamedeveloper.com/game-platforms/designing-for-difficulty-readability-in-arpgs), [enemy attacks and
  telegraphing](https://gamedeveloper.com/design/enemy-attacks-and-telegraphing)).
- **Show what the enemy will do next.** Slay the Spire's intent icons turn a guess into a plan, and a warning that ever
  lies stops being read ([enemy intent](https://saschb2b.github.io/game-mechanics/concepts/enemy-intent-telegraph),
  [a review](https://www.lesswrong.com/posts/MEimkSwwuRgiPaZaY/review-slay-the-spire)).
- **One shared timeline.** Grandia's IP gauge puts everyone's icon on one bar moving toward ACT. You choose partway
  along, it happens at ACT, and a hard blow in between pushes it back ([Grandia II's
  battles](https://hellandheavennet.com/grandia-2/battle-system.php)).
- **Held poses.** Darkest Dungeon draws an attack as a few held poses and a camera push, not as smooth animation; Red
  Hook gave a talk on its sequel's tools ([GDC Vault](https://gdcvault.com/play/1034466/Independent-Games-Summit-Critical-Combat)).
  Spider-Verse's animation on twos is the same idea in film.

## The beat

One rule for every fight between two sides, in `client/shared/fight-beat.js` so the server and the client sum it alike:

- **Your blow, then theirs, then yours.** Your beat is your swing interval (`swingMsFor`: 5 s, ± stance, × winded). The
  one on you acts at the midpoint between your blows (`foeSlotAt`), never on its own clock. How often it takes the
  slot is credit (`foeTakesSlot`): each of your cycles adds your beat over its interval, and a whole one spends a swing.
  An enemy as fast as you or faster swings every cycle and never banks a second; one slower than you passes now and
  then, and the tape says WAIT. A leg wound lengthens its interval, so it passes more often; its slot doesn't move.
- **Your choice has a window.** After their blow lands you have the rest of the half (about 2.5 s at the normal stance)
  before your own wind-up starts; a choice made later lands on the turn after.
- **A step-in takes the midpoint.** When another enemy steps in (`TOKENS.assistMs`), it takes that cycle's midpoint and
  the one on you waits. The tape shows it a turn ahead, which `TOKENS.leadMs` (2.6 s) already roughly is.
- **Nothing on you, nothing on the tape.** An enemy that's only seen you and is walking up isn't on the beat yet.
- **PvP.** Whoever swings first sets the phase, and the other player's beat is moved to the midpoint, as an enemy's is.
  Each keeps their own interval, with the same WAIT rule.

This replaces the `BEAT_GAP_MS` wait in `enemyAttackPlayer` as the thing that orders blows. It's a law in the engine's
combat (the four loops in gameLoop.js and `enemyAttackPlayer` read it), so it's built through the engine-change path.

## Your turn: the action slot

`pow` already works the way every action will: it's armed early (`player._powQueued`) and the next ordinary swing
spends it. The slot generalises that into `player._nextAct`, RAM only, read by the four auto-attack loops when your beat
comes. Phase 1 built Attack, Power, Dodge and Brace (the enemy and NPC loops spend it; PvP is phase 5). Called shot,
Item and Flee still act when typed, as they did: a called shot already rides your next swing, an item already costs
your swing, and a flee attempt already takes your cycle.

| Action | What your beat does | Typed |
|---|---|---|
| Attack | an ordinary swing (the default) | `attack` |
| Power | the power swing, as `pow` does now, on the shared 10 s move cooldown | `pow` |
| Called shot | a swing at a part, from the picker or `aim <part>` | `aim` |
| Dodge | +5 defence against the next blow, as `dodge` now; no swing this beat | `dodge` |
| Brace | the next blow that lands does half (`BRACE_DAMAGE` 0.5, on the roll before soak); no swing this beat | `brace` (new) |
| Item | take one thing (`takeInFight`, its 12 s cooldown stands) | `use <item>` |
| Flee | the contested roll on this beat, as `flee` now | `flee` |

- **The slot keeps your last choice.** Pick Power once and every beat tries Power; while it's on its cooldown the beat
  swings plainly and the tape says so. Dodge, Brace and Item fall back to Attack after one use, since a held Dodge would
  stall a fight.
- **A typed verb sets the slot, it doesn't act at once.** `pow` already does this. `attack <target>` still picks the
  target at once.
- **Choosing prints nothing.** [combat.md](../combat.md#client-message-contract-combat--loot) says the log must not
  get denser; the tape shows the choice.
- Stance stays the 60 s dial it is, not a per-beat choice.
- `brace` is a new verb: it needs `plugin.json`, a row in [plugins.md](../plugins.md) and a check in the weapon
  plugin's `regress.js`.

## Intent

The tape shows what each fighter will do next, and it never lies: it's what the server will do.

- **Enemies:** swing, heavy (every third blow, phase 7), WAIT, dazed (loses its turn, as a head wound does now), down.
  A heavy is two marks ("!!") on the tape, amber on the panel.
- **You:** your slot.
- **The other player in PvP:** swing, heavy (Power) or guard (Dodge or Brace), never which part they've aimed at.

## The message

One `fight_beat` message to the fighting player, sent when something on it changes (a blow, a choice, a step-in, a
death), never on the tick:

```js
{ type: 'fight_beat', now, cycle,                       // server ms; the cycle's length
  you: { at, act, ready },                              // when your blow lands, your slot, whether the slot's action is off cooldown
  foes: [{ id, name, at, intent }] }                    // the one on you first, then the step-in, then the rest
```

The client reads `at` on its own clock, as freelook-view.js turns `nx` into `nxL` now. On foot this replaces the
guessed wind-up: your blow's time is known, so the wind-up starts on time and never has to relax. `street_foes` keeps
`nx` until the client has moved over.

## One panel, inside the view

The fight panel (`foot-combat.js`) is rebuilt as one panel and mounted inside the view it belongs to: the GLASS view's
wrap on foot and in a room, the log's monitor in text. It's never fixed to the window, so it can't cover the sidebar,
the log or the input in either skin.

From the top:

1. **The tape.** A strip with a NOW mark at the left. You (yellow) and each enemy (red) ride toward it, each with its
   intent icon. The one acting next is the largest, and your own token is lit while there's still time to choose.
2. **The enemy.** Name, health and, while you're aiming, the part and its odds (fightPanel, unchanged).
3. **Your actions.** Attack, Power, a called shot, Dodge, Brace, Flee as keycaps, the slot's one lit, cooldowns swept
   across them; the belt's items beside them.
4. **Heat and combo.** One bar under the actions; HEAT ACTION lights on the Power key when it's full.

The encounter card plays when a fight starts and the fight-over stamp when it ends; nothing else in the
panache keeps a layer of its own. The stance aura round the view goes. Stance becomes a badge on the panel and a tint
on your own ink.

- **Both skins (2026-12-18):** an instrument panel in brushed steel to sit with the cockpit (`foot-combat.css`): a
  grained plate with a screw in each corner, the tape and the enemy behind recessed dark glass, health as a lit
  segment bar, the keys as engraved steel caps whose legend lights in the accent. The steel is the cockpit's
  `--osx-steel` when it's on, else the same sum from the theme. It was a comic panel before.
- **Cockpit:** the same panel docked to the bottom edge of the 3-D monitor, full width, the keys beside the enemy.
  Only the docking is in `osiris.css` under `:root[data-skin="osiris"]`, as [osiris.md](../reference/osiris.md) asks.
- **Phones:** the panel stays inside the view and collapses to the tape and three keys; a phone that has shut the view
  shows the text tape instead ([mobile-layout.md](../reference/mobile-layout.md)).
- **Text:** the tape as one line docked at the bottom of the log, with the slot and a key per action; the log keeps
  the blows.

## Poses and colour

- **Held wind-up.** Each fight clip's `load` (fight-strike.js) becomes a pose held until the blow's `at` comes, at
  least 700 ms for an enemy and 500 ms for you, then the clip plays through the contact. The bake doesn't change:
  holding is a matter of what time the clip is read at.
- **Stepped motion.** While a fight is on, fight clips are read on twos (12 poses a second), the way a comic or
  Spider-Verse holds a drawing. Walking and the crowd stay smooth.
- **Smear and freeze.** The striking limb gets a 2-D smear arc in the fight overlay on the contact frame, then about
  100 ms of freeze, which fight-feel already does for the hitstop. Then the recovery pose.
- **Whose turn.** The fighter winding up or striking is inked in its side's colour (yellow or red) for the wind-up and
  the blow; the others keep the house ink and drop a little in saturation. Your own ink at rest carries your stance:
  orange for berserk, amber for aggressive, yellow for normal, pale yellow for cautious, cream for pacifist. Every
  stance tint stays in the yellow family, so you're never mistaken for an enemy.
- The "!" tell and the ring at the enemy's feet stay, in red, timed off the tape.

Phase 0 found the turn ink is cheap where it matters; see below.

## The impact

*Built 2026-12-17*, after the phases, on David's pick of three mockups: the lettering for every blow, the impact frame
for a critical (a kill had one too until 2026-12-18), the stamped caption for the number. `panels/fight-fx.js` draws all three on the fight
overlay at the blow's contact frame, each a pure function of its record and the time since it began:

- **The hit word.** A white-hot core into the blow's colour with a shock ring, 28 tapered speed lines, sparks flung
  out and falling, and the word slammed in at 2.4 times its size, squashed as it lands and shaken for a beat, extruded
  in its colour's dark over an ink shadow, a cyan and magenta ghost either side for its first 130 ms. It replaced the
  starburst.
- **The impact frame.** The halftone (drawn once per blow, `impactDots`) washes in from the frame in the blow's colour,
  72 ink focus lines close in on where it landed, the view gets an ink border, a kill is slashed across in white, and
  one white frame flashes for under 60 ms. Under it the GLASS picture goes to its negative for 55 ms, then to stark ink
  until it's done (`stopFrame`, `ff-neg`, `ff-ink`). One every 700 ms at most, for photosensitivity.
- **The caption.** A slanted plate with a hard ink shadow and a second plate behind it, stamped down from 2.6 times its
  size with ink ticks round it, a gloss swept across, lifted away at the end. Yellow for yours, orange for a power
  swing, red with a gold number for a critical, black and gold for a kill, red for a blow on you; its tab says where
  it landed, from the `part` the swing's `combat` message now carries.

What the blow throws into the street itself (blood, smoke, sparks, a muzzle flash) is [fight-fx-3d.md](fight-fx-3d.md).

Reduced motion keeps the shapes and drops the flash, the ink filter, the shake and the movement. Checked on a page with
the clock frozen over a stand-in street: an ordinary hit, a power hit, a critical, a kill, a miss, a blow on you and a
critical on you. Not yet seen in a live fight.

## Rooms

A fight in a room walked in GLASS gets the same overlay, tape and panel. Today `fightFeelTick` turns off inside, and
room enemies come from the zone's own tick, not plugins/streetfoes, so there's no `street_foes` record there. The
`fight_beat` message carries what the overlay needs (ids and intents); where an enemy stands comes from the room's
own drawing of it.

*Built 2026-12-17.* The tape entries carry each enemy's health (`hp`, `hm`), so it's all a room needs: the panel's
enemy is the tape's (`foot-combat.js` `tapeFoe`), and the view keeps the tape (`freelookTape`) as its word that a fight
is on (`roomFight`), for your guard, your wind-up, your stance's ink and the overlay. The room's own drawing of an
enemy has no screen spot the overlay can read, so instead of a "!" over its head, the one about to swing gets its "!"
high in the middle of the view with its name under it (`fight-feel.js` `tapeTell`). Turn ink on a room's enemy figure
waits for the room's people to say which of them is fighting you.

## Phase 0: what the sim found (2026-12-17)

`node scripts/fight/beat-sim.mjs` runs 30 five-minute one-on-one fights (every stance; fresh and winded at empty; a hurt
and a maimed leg; a dazing blow every 30 s; step-ins) two ways: today's ordering, and the rule above.

**Today, on the 1 s combat tick:**

- 662 pairs of blows less than `BEAT_GAP_MS` apart, 433 of them inside 100 ms: the same tick. The gap only stops an
  enemy swinging after you; the tick runs the enemy loop first and your auto-attack later in the same tick, so you can
  swing in the instant after it.
- At the cautious stance (5.5 s, the same as an enemy) both timers round up to the same 6 s tick, and every exchange in
  the run landed in one instant.
- 137 times two of theirs in a row, nearly all step-ins, which swing on their own clock.
- The gap from your blow to theirs runs 2 to 6 s, with a spread of 1 to 1.6 s.

**The rule:** no pair of blows inside the gap, never two of theirs in a row, and a pass only when the enemy is slower
than you, in every scenario; the sim exits 1 if any of that breaks. The gap from your blow to theirs is half your beat
every time. You have 1.4 s to choose at berserk, 1.9 s at normal and 2.5 s at pacifist, after the 550 ms wind-up.

**Realising it.** The rule's times have to land when the tape says. On the 1 s tick the worst error is 0.9 s (a 4.5 s
beat puts the slot at 2.25 s). A 250 ms tick gets it to 0.17 s, and a timer set for each blow to 6 ms. Phase 1 should
keep the 1 s tick for deciding and set a timer for each blow it schedules.

**The rates move.** Today's tick rounds an enemy's 5.5 s up to 6 s and your 4.5 s up to 5 s, so both sides swing less
often than the table says: an enemy 9.2 to 10 times a minute against the rule's 11, and you 11 at normal against 12.
On timers both sides would swing at their stated rates, so blows come 10 to 15% more often on both sides. David chose
the stated rates (2026-12-17): `ENEMY_BEAT_MS` and `PLAYER_BEAT_MS` stay as they are.

**Pacifist and the cap.** An enemy can't take more than one slot a cycle, so at 6 s (pacifist) or winded, a 5.5 s
enemy swings every one of your beats, about 8% less often than its own clock. That suits a defensive stance, and it's
the only case the rule slows an enemy.

**Turn ink: one uniform a fighter, where the fighters are drawn.** You and the enemies on you (`v.foes`) are drawn by the
street's close-up figure (`gl/street-hd.js` over `gl/figure-hd.js`), outdoors and in rooms walked in GLASS alike. Its ink
pass is already one `drawElements` per person, its colour the uniform `uCol` (street-hd.js `draw`, and `drawRoom` for a
room's own figures), and its width `uInkK` is set per person after the pixel clamp, so a turn line can be thicker too.
So the turn ink is:

- a view key (`fightInk`: your colour, the acting enemy's token and colour, whether to dim the rest) on the view
  freelook-view.js already posts every frame, so it's on the drawing thread the same frame, with no new message;
- street-hd.js marking the matching records (yours is `self`; an enemy's look id is `'#' + token`);
- figure-hd.js `ink()` setting `uCol` and `uInkK` per record, linearised when the output is.

No shader changes and no extra draw calls, for the 16 close-up people at most. The gaps:

- **The crowd body** (`gl/actors.js`, instanced) takes over for a fighter under 100 px tall, one whose figure isn't
  built yet, or past 16 people. The program is at WebGL's 16 attributes, so the turn rides in free bits (`iLit.z`
  past bit 9, `iHead.w`), and on the ink pass the vertex shader writes the line's colour into a colour varying the ink
  pass doesn't otherwise read (`vColor`, `vSkin`): no new attribute, varying or draw. Built 2026-12-18 (`uTurnCol`,
  `uTurnWide`; not `uInkCol`, which the toon ink already declares in the fragment shader and the link refuses).
  Checked by linking both programs on the real GPU (D3D11) and drawing three crowd bodies red, plain and yellow.
  The crowd doesn't wash out the ones not acting.
- **Beasts and machines** (`gl/street-beasts.js`) had no outline at all. Since 2026-12-17 they're inked like the
  figure: the house ink, its width in pixels, the same mesh drawn first pushed out along its normals and set 4 cm behind
  itself on the eye's ray, rigged bones, cut limbs and flying pieces included, fur shells and a fading beast left
  out. The colour is one uniform (`uInkCol`) a draw, so a turn colour is the same one line as the figure's.
- **Dimming the rest** is cheapest on the CPU, as a desaturated copy of a record's colours. Never change `r.col` in
  place: it's the look's own object. A `uDesat` uniform in figure-hd's lit shaders would relink four large programs,
  which the file's comments put at 30 to 60 s cold on D3D.
- **Unchecked in the game:** whether the city's screen-space ink leaves a dark line just outside a coloured hull.

## Phases

0. **Spike (done 2026-12-17).** Per-figure ink colour in the street and in rooms, and the beat sim over the rule:
   what each found is above.
1. **The beat and the slot (built 2026-12-17).** The midpoint rule (`combat.js` `enemyBlowWait`, the slot decided once
   a cycle, the blow waited out to the millisecond), the player's beat timed the same way (`gameLoop.js` `beatDue`),
   `_nextAct`, `brace`, intent (`beatTape`), `fight_beat`, and the text tape line (`js/fight-tape.js`). The street's
   `nx` and mastery's read window read the tape. The weapon suite checks that a choice repeats, Dodge and Brace fall
   back to Attack, a guard not set by its beat swings plainly, one slot a cycle goes to the most overdue at the
   midpoint, and nothing lands inside the gap; death, `stop` and a flee that gets out clear the slot. The beat sim is
   in the gate manifest. Not yet seen in a live fight in the browser.
2. **The panel (built 2026-12-17).** `foot-combat.js` mounts in `.fl-root` (the GLASS view) with the panache's card and stamp (its pops have since gone to the overlay: "The impact"); the tape is drawn from `fight_beat` every frame (`paintTape`), the
   slot's key lit, heat and the combo in one row, full heat on the Power key, the stance aura gone and the stance a
   badge that opens the row. The cockpit's rules are in `osiris.css`, stacked in a monitor under 720 px (`.narrow`);
   a phone keeps the tape, the enemy and three keys at the bottom right, clear of the walking ring. Checked on a page
   built from the client's own files, with no server: classic and cockpit at a full and a 520 px view, the phone at
   390 px, and the panel's box inside the view's every time; the tape slides toward NOW, the next actor is marked,
   and the pops and panache mount in the view. Not yet seen in the live client at :3000 or on a light theme. The
   text tape's line is phase 1's. The called-shot key (Aim, 2026-12-18) opens the part picker on the enemy you're
   locked on to, as T does, and with nobody locked sends `aim`, which lists the parts; it's hidden on a phone. The log
   docking on a phone is still to do.
3. **Poses and colour (built 2026-12-17).** The pose carries a `turn` (`them`, `you`, `rest`, or `st:<stance>` for
   you at rest: windshield.js drawStreetFoes and foeBeastRecord, freelook-view.js selfTurn), street-hd.js copies it
   onto the figure, and figure-hd.js `ink` draws that line per person from `house-style.js` `TURN_INK`, 1.7 times the
   house width for the one acting, with no shader change; while somebody acts, an enemy that isn't is drawn from a
   washed-out copy of its colours (`dimCol`). Beasts take the colour through their one ink uniform. Fight clips are
   read on twos with the contact drawing held about 110 ms (`fight-strike.js` `fightClipMs`), a wind-up gets into its
   load in 220 ms and holds it (`windHold`), an enemy's keeps holding 400 ms past its time while the blow's message is
   on its way, and your own starts off the tape's time for your next beat (`fightFeelTape`; 800 ms ahead for a power
   swing, none for a dodge or a brace). The smear is a crescent on the overlay on the contact frame, 150 ms
   (`drawSmears`). Checked: the colours and the dimming on a real figure in the Modelshop's bestiary through ROOM's
   renderer (which takes the turn too), the smears on a page with the clock frozen, and `actors`, `actor-feet`,
   `strike-ik`, `house-style` and the street smoke green. Not yet seen in a live street fight, where the figure is
   drawn by street-hd.js. The crowd body (under 100 px) takes the turn ink since 2026-12-18 (above).
4. **Rooms (built 2026-12-17).** The overlay, tape and panel in rooms walked in GLASS, off the tape alone. Checked:
   the panel built from a tape with no street record, its health bar, hiding when the tape empties, and the tape's
   "!" on a page with the clock frozen; regress 13,811/13,811. Not yet seen in a live room fight.
5. **PvP on the tape (built 2026-12-17).** The first to swing leads and the other's blows land at the midpoint of the
   leader's cycle (`combat.js` `pvpHeldMs`, `pvpLead`, `pvpPhase`), landed on time by `gameLoop.js` `beatOnPlayer`,
   which spends the action slot; the tape carries the other player with their health as `swing`, `heavy` or `guard`
   (`pc: 1`), and the panel, the text line and the overlay's "!" (two for a heavy swing) read it. Outdoors a tape
   counts as a fight on its own (`freelook-view.js` `tapeFight`), so your guard and wind-up come off it too. Found on
   the way: a PvP power swing didn't pay its longer recovery, and `attack <them>` mid-fight printed a line instead of
   choosing Attack; both fixed. Checked by regress (the lead, the midpoint, one blow a cycle, the tape's entry and
   intents, the order ending). Not yet seen with two players in the browser. Since 2026-12-18 the other player's
   street figure takes the turn ink: the tape carries their street token (`tk`, person-token.js), the view passes
   it (`pvpInk`), and windshield.js `pvpTurn` inks that figure red through their wind-up and blow.
6. **NPCs and rooms' fighters (built 2026-12-18).** An NPC fighting you takes the same slot as an enemy: `combat.js`
   `foesOn` lists both, `foeId`/`foeLast` read either (`instanceId`/`lastAttack` or `id`/`_lastAttack`), and
   `npcAttackPlayer` waits for its turn as `enemyAttackPlayer` does. The tape marks an NPC `np: 1` with its health,
   and the panel's Attack key names them by name. In a room, whoever the tape says is acting is inked red and the
   rest washed out (`freelook-view.js` `owTurns`, carried onto the records by `room-people.js` `roomFigRecs`, so the
   street's worker draws the same; `street-hd.js` `drawRoom` takes the turn line). Checked by regress (an NPC and an
   enemy share one slot, the more overdue takes it, the tape's entry). Not yet seen in a live room fight. An enemy
   with no fauna model isn't drawn in a room at all (plugins/roomstage sends only beasts), so it has no figure to ink.
7. **Heavy blows, and a reason to defend (built 2026-12-18).** An enemy or NPC's every third blow is a heavy
   (`stance.js` `HEAVY_EVERY`, per foe `flags.heavy_every`, 0 for never; the count starts at an offset from its id
   so the first blow is never one). The tape says it ahead as `heavy`, the panel lights Brace and Dodge amber and
   says a heavy blow is coming. A heavy is +1 to hit and 1.8 times the damage, and a dodge against it is worth 4 more.
   Brace one and it staggers the foe: it loses its next turn (`_dazedUntil`, the tape shows `dazed`). Dodge any blow
   so it misses and your next swing is a counter (`player._opening`, 8 s): +2 to hit and 1.3 times the damage, 1.6
   off a heavy. The overlay names each of them as it happens. Attack stays the default and the fight never
   waits. Checked by the weapon plugin's regress (the cadence, `heavy_every: 0`, the tape, the brace and its
   stagger, the dodge and its counter spent once). Not yet seen in a live fight.

   The same day: the fight's opening shot (`fight-intro.js`, the camera that held you and the foe for a beat) was
   taken out, and the foe says its engage line aloud instead (streetfoes `engageLine`); the comic page for a kill
   went too (fight-feel.md); and clicking an enemy locks on to it.

## Still open

- Whether the enemy's intent shows a damage band (Slay the Spire shows the number). Our damage is rolled, so a band
  from its dice is the honest version.
- Brace's numbers against Dodge's: a sure cut in damage against a chance to take none. Phase 7 gave each its heavy:
  Brace staggers, Dodge opens a counter. Whether either is worth it against an ordinary swing is still open.
- Keys: 1 to 4 are the belt, a click or Tab turns the lock and T opens the picker. The actions need keys of their own.
- Whether more than one enemy can ever be on you at the midpoint, as a hard fight's rule (today's step-in is one blow).
