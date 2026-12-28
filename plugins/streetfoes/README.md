# streetfoes

**Status:** phase 1 built: placed enemies stand in the street on foot, see you, come at you and give up; the fight is the ordinary tick. Rooms, ranged enemies and per-enemy looks are design.

Placed enemies in GLASS on foot, run as a Yakuza-style street encounter. RAM only: no table, no query.

## How a fight starts on foot

Each enemy on a surface tile within `VIEW_TILES` of a walker gets `enemy._street`, its position in absolute tiles. It starts at a spot on its tile (`client/shared/foe-spot.js`, one hash for the server and the view), and the encounter steps on the `1s` tick:

| State | What it does | Leaves when |
|---|---|---|
| `idle` | Stands in its guard (`threat` clip). | A walker comes within `NOTICE_M`, or looks straight at it (within `STARE_DEG` of their heading) from inside `STARE_M` for `STARE_MS` → `spotted`. Either only if it can see them: the line between them mustn't cross the middle of a building tile (`canSee`). Enemies on its tile that aren't busy are spotted with it. |
| `spotted` | Says its battle cry and walks at you at `SPEED_MS`, or runs at its `RUN_MS` if it has one (the K9 gallops at 5.5 m/s). | You're past `LOSE_M` within `GRACE_MS` → `return`. It reaches `ENGAGE_M`, or the grace runs out with you still in reach → `engaged`. |
| `engaged` | `targetId` is set; `gameLoop`'s tick does the fighting. | Its target clears (you fled or left) → `return`. |
| `return` | Walks home at `HOME_SPEED_MS`. | It's home → `idle`. |

The numbers are `STREETFOE_TUNE` in `index.js`, set close for balancing. Only enemies that are aggressive, territorial or graph-driven notice anyone.

- **Leash:** it never leaves the tiles within `LEASH_TILES` of home, and walks only on street tiles.
- **Changing tile:** crossing onto the next tile moves it to that zone (`moveEnemyToZone`), so the tick's same-zone checks hold.
- **Lurking:** a zone's `flags.foe_lurk` stands its enemies of a kind at authored spots instead, each leaning on the wall behind it while it's `idle` (the record's `ln`, the way it faces, in radians; the view plays `leanWall`, and close up the recipe's own idle done against the wall, `<clip>Lean`, if there is one (the Clonejackers' `wireSparkLean`), else `dealerLean`) and noticing a walker only inside the spot's own `notice_m` (or one staring at it). The view doesn't trust the spot to be against a wall: `windshield.js` `lurkLeanFit` walks back from it to the first place the building is solid from the ground to a head high (`modelWallAt`, so not the air under a floor that juts out) and stands the lurker `LEAN.wall` in front of that; with no wall within 1.5 m it stands in its guard. Author a spot 0.3 m off the ground-floor wall. A spot can be in an alley between two buildings: the lurker walks the tiles its kind's spots are on, and doesn't change zone while it's on one. See [flags-keys.md](../../docs/flags-keys.md).

**Walkers are out of the zone roll.** `registerAggroGate` (server/engine/combat.js) takes anyone with `_onFoot` out of the threat roll and out of a graph's `ACQUIRE_TARGET`, unless this enemy is engaged with them. On foot, the only ways into a fight are an enemy reaching you, or you swinging first.

## What the view gets

`street_foes` holds one street-actor record per enemy in view, plus the ones killed in the last 8 s (`fallenEnemies`):

```
{ t, x, y, b: { k: 'foe', id, px, py, st, c, at, n, hp, hm, tg } }
```

| Field | Meaning |
|---|---|
| `px`, `py` | Where it stands, in absolute tiles. |
| `st` | Its encounter state, or `dead`. |
| `c`, `at` | Its last beat and when: `atk` (it swung, stamped in `enemyAttackPlayer`), `hit` (it was hurt), `die`, `spot`. |
| `n` | Its name. |
| `hp`, `hm` | Its HP and max HP. |
| `tg` | 1 if it's fighting you. |

It's sent when it changes on the tick, on each `foot.pos`, and at once on a beat (`onFoeBeat`).

- **Drawing:** `windshield.js` `drawStreetFoes` draws them apart from the crowd, facing you, from their `gl/bestiary.js` recipe.
  - **People, law and mutants** (a `figure`) are street figures in that look. The close-up figure carries the recipe's `gear`, built on its bones each frame (`gl/street-hd.js`), and its `stretch`.
  - **Beasts and machines** (a `build`) are `gl/street-beasts.js`: each kind is built once and drawn whole. What it's doing is all in its placement: it faces you, bobs as it walks, crouches and lunges to attack, rears at the height of it, is knocked back by a blow and rolls onto its side to die. Fliers and drones bob at the height they're built at. The first sight of a kind builds it, which takes 7 to 300 ms.
- **What each kind swings with:** `FOE_ATKS_OF`, by bestiary group. People throw the overhand, the jabs and the lunge; law swings a baton (`atkBaton`); mutants claw (`atkClaw`) and maul (`atkMaul`).
- **The tag over its head** (`street-tags.js`, `windshield.js` `streetFoeSpots`): no name, and a health bar only while it's fighting, out to 24 m. The one you're locked on to has its health on the fight panel instead. A "!" pops while it's coming at you. It plays `threat` standing, the walk on the move, `atkSwing`/`atkJab`/`atkLunge` for a swing, `hit`, and `die` held, then fades the body.
- **The HUD:** `client/game/js/panels/foot-combat.js` shows the enemy, its HP, the stance row and Attack, Power, Dodge, Flee and Stop. Each is the typed verb.

## Where you stand counts

The tick decides every swing. Through the swing seam (`registerSwingContributor`), this plugin bends a swing by where the two of you stand in the street. The numbers are in `STREETFOE_TUNE`.

- **Reach:** an enemy's swing at a walker more than `REACH_M` (3.2 m) away finds air. So does a walker's own melee swing; a gun or a thrown weapon reaches `SHOT_M` (30 m).
- **The wind-up:** while an enemy is fighting you, its record carries `nx`, when its next swing is due. The view draws it back into its load for the last 0.7 s, so you can see it coming and step out.
- **Pursuit:** an engaged enemy keeps closing on you, so a step back buys one swing and no more.
- **Facing:** turned more than `BACK_DEG` (120°) from it, it has your back (+`BACK_HIT`). Swinging at something you've turned from costs `BLIND_HIT`.
- **A miss is a dodge:** the one missed gets a `dodge` beat and slips the swing (a figure's `dodge` clip, a beast's hop sideways).
- **Stance shows:** `fight berserk` or `aggressive` stands in `threatAgg`, leaning in; `cautious` or `pacifist` stands in `threatCaut`, covered up. Other walkers see yours.
- **Feedback:**
  - a comic star bursts over an enemy when a blow lands
  - the edges of your view flash red when you're struck, harder for a critical
  - in the view from behind, the camera eases back while you fight

## The street reacts

- **Bystanders.** When an enemy engages someone, each NPC on that tile does one of three things. The tile reacts at most once every 30 s (`BYSTANDER`).
  - It backs off to the neighbouring street tile furthest from the fight (`moveEntity`). Its routine walks it back afterwards.
  - It stays and watches.
  - One of them may phone SPECTER: sirens in the distance and a `police.dispatch` event, which gossip hears. **No patrol comes.** SPECTER only sends one after a player suspect, and this suspect is an enemy.
  - Law, a vendor at work and anyone flagged `fearless` stay put.
- **A gang.** Enemies that spot you together fight together, led by the toughest of them.
  - Each comes at you from its own side and keeps it (`SPREAD`, `spreadBearings`). The pack's bearings round you are pushed at least 100° apart, or as far as there's room for, in the order they're already in, so none walks through another. Each walks round to its side no faster than its step, so a gang fans out as it comes in instead of arriving single file.
  - On its own, one comes straight in, as before.
  - The one stepping in for a swing goes for your nearer back quarter, where `BACK_HIT` pays it. The ones waiting their turn pace to and fro on their part of the circle.
  - No two stand in each other: after every step, any two closer than 1.2 m (`SPREAD.apartM`) each give half the difference (`keepApart`).
  - When the leader falls, each of the rest may break (`GANG.breakP`) and run (`rout`) for 5 s before going home.
- **Bodies.** A killed enemy lies where it fell for as long as its corpse exists (`corpse_<instance id>`). Within 2.5 m of it, the HUD offers Loot and Butcher (`loot <corpse>`, `butcher <corpse>`). A body that never gets a corpse fades after its fall.

## Limbs off in a fight, and what that does to how it moves

- **When a limb comes off:** a critical on an arm, a leg, a side's legs or a tail that doesn't kill has a 40% chance of taking it off (`LIMB`). `e._missing` records what's gone, and the record sends it as `ms`.
- **Speed:** what the enemy has left to stand on sets how fast it can move (`client/shared/foe-support.js` `mobility`):
  - by kind, people stand on 2 legs, four-legged beasts on 4, crawlers on 6, and fliers on 2 wings
  - speed is (legs left / legs total) ^ (4 / total), so a person on one leg hops at a quarter of their pace and a dog on three trots at three quarters
  - a person with no legs, a flier with a wing gone, or anything under a third of its legs is down and dragging itself, at 12%
- **Arms:** an arm lost costs a person 2 on its swing.
- **In the view** (`windshield.js` `foeLimp`), its weight falls off its support toward the gap.
  - It leans that way on a damped spring (`SecondOrder`), and every step on what's left kicks it over and it catches itself, so it rocks.
  - A person turns about their feet (the close-up figure's bones, and the crowd's `tumble`); a person who's down drags themselves in the `sprawl` clip.
  - A beast rolls and pitches, and sinks onto its belly when it's down.
- **The part itself:** a person's is cut from the figure's bones (`gl/street-xray.js` `sever`). A beast's is a box cut out of its one mesh by the shader (`gl/street-beasts.js` `cutBox`): its front for a head, a corner low down for a leg, one side for a crawler's legs or a wing. The piece that flies is the same mesh with only that box kept.
- **Beasts get the kill X-ray too:** their own mesh as the blue shell, and a skeleton built for their kind: a spine, skull, ribs and legs; chitin for crawlers; a spine its whole length for long things; wing bones; insides only for a heap; a lit chassis for a machine. The bone under the blow breaks.

## Yakuza panache

`client/game/js/panels/street-panache.js`, after the Yakuza games' street fights. All of it is presentation; the tick fights.
- **The encounter card:** when a gang first sees you, its leader's name slams in on a plate, with a title by its kind and how many are with it.
- **Taunts:** what an enemy shouts as it sees you (`cy`, for 3.5 s) appears in a comic speech balloon over its tag.
- **Heat:** the HUD's meter fills as you land blows (+14, +10 more for a critical) and slip swings (+9), and drains when you're hit (−18). Full, it offers **HEAT ACTION**: that's `pow`, the power attack, and the next blow that lands is frozen as a comic panel with the move's name (`HEAT_MOVES`).
- **The combo:** blows landed in a row, counted from 2. A hit on you or a miss ends it.
- **FIGHT OVER:** 2.5 s after the last enemy on you is down or gone, a stamp with how many you put down, the time and your best combo.

## The engage line

As a fight starts on foot (`spotted` turns `engaged`, or a walker swings first), an enemy with `flags.engage_lines` says one aloud (`engageLine`): over its head as its balloon (`cy`) and as a line in the text. Once a walker in 45 s, so a gang doesn't all talk at once. Nothing waits on it: the camera stays on you and the first swing comes on the beat. (Until 2026-12-18 a fight opened with a 5.4 s camera shot that held the gang's first swing; David took it out as unnecessary.)

## Players fight in the same poses

- **Your own body** (first person, or the view from behind): `freelook-view.js` `selfFightClip` plays the guard while an enemy is on you, an attack when you swing, `hit` when you're struck and `die` when you die. The `combat`, `combat_incoming` and `player_death` messages drive it, through `freelookCombatBeat`.
- **Other walkers:** the server stamps players' beats too (`foeBeat` on a player's swing, a blow landing on them, their death). `street_foes` carries `fighters`, `[{ t, e, c, at }]`: the walkers near you who are in a fight, keyed by their street token. `windshield.js` `fighterClip` poses their figures with the same clips.
- **The guard follows the weapon.** `weaponGuard` (`client/shared/paper-doll.js`) reads the weapon in hand off `garmentOf`'s kind: a knife holds low and forward (`guardKnife`), a sword or machete points out at middle height (`guardSword`), a club, pipe or flail is cocked by the ear (`guardClub`), a pistol, taser or stylus is held out in both hands (`guardPistol`) and a rifle or shotgun goes in the shoulder (`guardRifle`). Fists, or nothing, keep the stance's fist guard. `street_foes` sends your own as `you` and each walker's as `w` on their `fighters` row; the clips are in `actor3d.js`. The weapon isn't drawn in the hand.

## The kill, seen through

Clusterpuck's X-ray (`gl/arena-xray.js`) on the street, through `gl/street-xray.js`.
- **The blow's part:** every blow on an enemy carries the body part it landed on and whether it was a critical (`foeBeat(e, 'hit', { part, crit })`). Its fall carries the last one, sent as `pt` and `cr`.
- **The X-ray:** for 1.3 s from a person-shaped enemy's fall, the close-up figure (`gl/street-hd.js`) draws it as the rink's X-ray instead of the body.
  - The picture goes dark and blue, the flesh becomes a blue shell and the skeleton is lit inside.
  - The bone under the killing blow breaks, played slowed: skull, ribs, humerus or femur.
  - The rink's 21 joints come from the figure's posed bones.
- **A limb off:** a critical kill on an arm, a leg or the head takes it off.
  - Those bones are shrunk to nothing at the shoulder, hip or neck, so the body closes over the stump.
  - The piece is thrown, turning, lands, and lies there while the body does, with the bone and the red showing at its end.
- **Gore** is the rink's own setting (`rinkXrayGore`):
  - `full`: organs and blood
  - `bones`
  - `off`: no X-ray and no limbs off
- **Limits:** only the close-up figure does this (a body far off falls whole), and beasts don't (the rink's skeleton is a person's).

## Freeze frames

A critical you land, a critical landed on you, a kill and your own death each hold the picture for a beat as a printed comic panel: focus lines, a burst and a sound word, from `comic-print.js` `paintFreeze`, the painter the park's and the rink's replays use. It's `client/game/js/panels/street-comic.js`.
- It's on with the comic look (`celShade: 'comic'`) and off for reduced motion.
- At most one every 2.5 s, though a kill or a death always gets one.
- Only the picture stops: the tick and your keys go on.
- The `combat` and `combat_incoming` messages carry `crit` for it.
- **A kill or your death gets a page.** Its freeze waits a beat (0.6 s for a kill), so the print catches the X-ray's break. Then a page of three panels follows (`paintPage`):
  - the run-up, from a reel of small frames taken every 0.4 s while you fight
  - the moment
  - what happened 0.9 s later
  - with the kill's own line from the fight as its narration, a headline, two captions and `STREET COMICS` with the kill's number on its masthead

## Verbs

None. The fight is the weapon plugin's `attack`, `fight`, `pow`, `dodge`, `flee` and `stop`.

## One on you, and the hold

One enemy is your opponent at a time and the rest wait on a circle round you, each on its own side (`opponentOf`, `tokenStep`, `packSpot`); one steps in for a single swing now and
then. While anything is on you, `street_foes` carries `hold: { gx, gy }`, the tile you can't leave till you `flee`. The
`fight.broken` event (plugins/weapon) puts whoever was on you in the `broken` state: they stand off, go home, and leave you
alone for `BROKEN.calmMs`. Records carry `me` (you're swinging at it), `mn` (it's the one on you) and `as` (stepping in). The
whole of it is in [fight-feel.md](../../docs/proposals/fight-feel.md#one-on-you-and-held-till-you-flee-2026-12-16).
