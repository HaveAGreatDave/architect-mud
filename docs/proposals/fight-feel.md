# Fight feel: a street fight like a comic book

**Status:** phases 1 and 2 built (2026-12-09), and the steadier fight on 2026-12-16: the slow beat, one opponent at a
time, a tile you're held on till you flee, the lock the server keeps (turned by clicking an enemy since 2026-12-18),
whose-blow colours, enemy tells, a comic page when you die, and called shots on the lock with the server's odds and part effects on enemies. Weapon viewmodels and impact clips
solved onto the target are design.

A fight on foot used to be hard to read. You never saw your own punch (your swing played on your whole body, behind the
eye), your blow and theirs came close together and looked alike, and a crit, a hurt, a kill and a death each froze the
picture, so a fight turned into a slideshow.

## The beat

Swings went from 3.5 s (you) and 4 s (enemies) to 5 s and 5.5 s, and every damage roll is multiplied by
`beat_damage_scale` (1.4), so a fight lasts about as long in fewer, heavier blows. An enemy never swings within
`BEAT_GAP_MS` (1.6 s) of your swing, so the exchange alternates. All the numbers are in
`client/shared/fight-beat.js`; `server/engine/stance.js` and the client both read it. The two tunables
(`enemy_attack_interval_ms`, `beat_damage_scale`) are rows in `content/combat_config/`.

## One on you, and held till you flee (2026-12-16)

Enemies used to take turns at you two at a time, so whoever you were hitting backed out of reach halfway through, and
walking over a tile edge in a fight was a flee attempt that put you back. Now (plugins/streetfoes):

- **One opponent.** The enemy you're swinging at is the one on you, and it stays. With none picked, the one that's waited
  longest. It's replaced when it's dead, when you turn on another, or when it's dazed and you aren't fighting it. The rest
  wait `TOKENS.waitM` out, each on its own side of you, pacing to and fro. The pack's bearings are kept at least 100°
  apart in the order they're in, and no two stand closer than 1.2 m (plugins/streetfoes `SPREAD`, 2026-12-18). Every 11 to 17 s (`TOKENS.assistMs`) one of them steps in for a single swing, about 2.6 s after
  it starts, with STEPPING IN over its head.
- **Held on the tile.** While anything is on you, your feet stay inside the tile you're fighting on (`holdOf`, sent as
  `hold`; freelook-view.js `fightHoldClamp`). GLASS draws its edge as red blocks, brighter near you and when you push on it
  (`drawFightHold`). No door takes you. Enemies stay on the tile too (`onTile`): one that circled over the edge was in
  another zone, and the tick dropped it out of the fight.
- **Flee breaks it.** `flee`, or the Flee button, is the ordinary contested roll, once an attack cycle until it works or 15 s
  pass. You don't swing while you're trying; Attack turns you back to the fight. It no longer picks an exit on foot. Won,
  everything on you lets go (`disengage` in plugins/weapon, the `fight.broken` event), the edge goes green and fades, and
  you walk out. They stand off for 2.5 s, then go home, and won't come for you again for 10 s (`BROKEN`).

## On screen (`client/game/js/panels/fight-feel.js`)

One 2-D canvas over GLASS, drawn every frame on foot outside (`fightFeelTick` in freelook-view.js). It decides nothing.

- **The lock.** The server's: the enemy you're swinging at (`me`), else the one that's on you (`mn`). Click an enemy (or
  press Use on it at the crosshair) to lock on to it; Tab (Shift+Tab) still turns on the next one round. Either way the
  server takes it too (`attack <id>` while it's on you), and it comes to you. The locked enemy wears yellow corner
  brackets that snap in when the lock changes, with its name under its feet (`fight-feel.js` `lockMark`, `fightFeelPick`). GLASS draws a ring at its feet that fills red toward its next
  swing (`drawFoeRing`). Its name, health, the aim and its odds are on the panel (`fightPanel`), and whose blow comes next is on the panel's tape ([fight-timeline.md](fight-timeline.md)). Each blow that lands leaves a smear on the overlay, yours yellow and theirs red (`drawSmears`). Attack names
  it by its instance id, so two enemies with one name are two enemies.
- **The camera.** It keeps the one you're fighting in front of you, smoothly and all the time, so walking sideways circles
  it. Turn the view by hand and it leaves you alone for 1.5 s. It never swings round to an enemy behind you unless you lock
  onto it. Off with reduced motion.
- **Two views.** In third person the picture comes from a camera behind you. The marks are placed by that camera
  (`s.drawnCam`); the lock's heading and what you can see are your own eyes'. Enemies face and swing at your body, not at the
  camera.
- **Where they are.** The street's worker draws the enemies, so it posts where it drew them with each frame
  (`footFoeSpots`). The page's own copy is stale while the worker paints.
- **Shake.** Only a critical, a kill or your death shakes the view and holds the picture.
- **Whose blow.** Yours are yellow and theirs are red. A blow you land bursts yellow on the enemy with a sound word;
  a blow on you bursts red, and only the edge it came from goes red (`.fc-hurt` is now kept for your death).
- **The tell.** An enemy's next swing is already sent (`nx`, read on our clock as `nxL`), so a red "!" grows over it
  for 850 ms before the swing lands, and an enemy off screen gets a red arrow at the edge.

## Called shots (phase 2)

`aim` already existed as a typed verb (plugins/injury; [combat.md](../combat.md#aiming-aim)). The street fight puts it
on the lock:

- **T** opens the part picker, a comic panel of the locked enemy's body. Each part shows the chance a swing lands
  **there** with that aim, and what wounding it does: DAZE (head), CRIPPLE (a leg, or anything it moves on), WEAKEN
  (an arm, or anything it hits with), DAMAGE (the rest). A wounded part is outlined, a maimed one hatched red. Click a
  part or press its number; 0 or Centre mass is `aim auto`. Time doesn't stop: it's VATS without the pause.
- **The odds are the server's.** The picker sends `aimodds <enemy id>` (silent, not player-typed), and the injury plugin
  answers from `aimOdds` in combat.js: the same terms `playerAttackEnemy` adds up, the exact 2d8 − 2d8 spread, and the
  aimed part's share of where a hit lands (`aimedWeights`). Only a contributor's per-swing `hitMod` is left out. The
  odds are asked again on a new lock, every 4 s in a fight, and after each swing while you're aiming, since a wound
  changes them.
- The panel shows the aim and its odds (`LEFT LEG 18%`, or `CENTRE MASS 54%`). Your fist goes for that part:
  an uppercut for the head, a low blow for the legs, and the burst lands there.
- **What a wound does to an enemy** (plugins/injury enemy.js, read by combat.js and plugins/streetfoes):
  - a leg Hurt adds 0.8 s to its swing and slows its chase to 65%; Maimed, 1.6 s and 35%, and it goes down for 3 s;
  - a head wound dazes it: it loses its turn for 3.5 s (Hurt) or 6 s (Maimed), and the panel says DAZED;
  - an arm keeps what it had: a to-hit penalty, and a `grants.component` weapon lost when maimed.

## The comic page (`street-comic.js`)

Only your own death makes a page. The page for the blow that ended a fight was taken out on 2026-12-18 (it got in the
way), and with it the run-up reel; a kill now gets its sound word and its plate on the overlay and nothing over the view. The overlay (your fist, the burst, the lock) is drawn into every panel, and the freeze is
framed on where the blow landed.

The panels are GLASS's own frame, sharp: GLASS already draws the comic look, so the street doesn't run the sports'
print pass (`printPanel` blurs, flattens the colours and lays a dot screen). The moment and what followed are taken at
the GL canvas's full size (up to 4096 px), and only while a page is wanted (`streetComicFrames`), and the freeze and the page are
drawn at the screen's pixel density. The freeze runs `paintFreeze` with `clean`: no corner dot screen, no negative
frame, a softer flash, a small shake and thin focus lines; the burst and the word stay. The park's and the rink's
replays keep the full print.

## Still to do

- The timeline: one fixed beat, a tape of who acts next and what they mean to do, and a choice queued for each of
  your turns, in the street, in rooms and in text. Design in [fight-timeline.md](fight-timeline.md).
- Weapon viewmodels: a pipe, a blade and a pistol in first person, with the same wind-up and hitstop.
- Impact clips: with the lock fixing the target, the enemy's hit reaction could be solved to the blow's side and part.
