# Fight feel: a street fight like a comic book

**Status:** phases 1 and 2 built (2026-12-09): the slow beat, the lock, first-person fists, whose-blow colours, enemy
tells, one comic page a fight, and called shots on the lock with the server's odds and part effects on enemies. Weapon
viewmodels, the server honouring the lock, and impact clips solved onto the target are design.

A fight on foot used to be hard to read. You never saw your own punch (your swing played on your whole body, behind the
eye), your blow and theirs came close together and looked alike, and a crit, a hurt, a kill and a death each froze the
picture, so a fight turned into a slideshow.

## The beat

Swings went from 3.5 s (you) and 4 s (enemies) to 5 s and 5.5 s, and every damage roll is multiplied by
`beat_damage_scale` (1.4), so a fight lasts about as long in fewer, heavier blows. An enemy never swings within
`BEAT_GAP_MS` (1.6 s) of your swing, so the exchange alternates. All the numbers are in
`client/shared/fight-beat.js`; `server/engine/stance.js` and the client both read it. The two tunables
(`enemy_attack_interval_ms`, `beat_damage_scale`) are rows in `content/combat_config/`.

## On screen (`client/game/js/panels/fight-feel.js`)

One 2-D canvas over GLASS, drawn every frame on foot outside (`fightFeelTick` in freelook-view.js). It decides nothing.

- **The lock.** The nearest enemy fighting you is locked on its own; Tab (Shift+Tab) moves the lock round the others,
  left to right. Inked corner brackets frame it, with its name, its health and two beat rings: yellow fills toward your
  next swing, red toward its. The HUD's Attack button names the locked enemy (foot-combat.js `target`). While a blow is
  on its way the camera eases round onto it.
- **Your fists.** Bare-handed, two inked fists sit low in the frame. A swing winds up before the server answers, either
  `WINDUP_MS` before the predicted beat or on the Attack press, and holds cocked. The answer throws it: a hit drives
  into the locked enemy and stops for a hitstop (`ff-stop`, fight-feel.css), and a miss overreaches. With a weapon
  held, or in the third-person view, no fists are drawn.
- **Whose blow.** Yours are yellow and theirs are red. A blow you land bursts yellow on the enemy with a sound word;
  a blow on you bursts red, and only the edge it came from goes red (`.fc-hurt` is now kept for your death).
- **The tell.** An enemy's next swing is already sent (`nx`, read on our clock as `nxL`), so a red "!" grows over it
  for 850 ms before the swing lands, the lock's brackets go red, and an enemy off screen gets a red arrow at the edge.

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
- The bracket shows the aim and its odds (`AIM: LEFT LEG 18%`, or `CENTRE MASS 54%`). Your fist goes for that part:
  an uppercut for the head, a low blow for the legs, and the burst lands there.
- **What a wound does to an enemy** (plugins/injury enemy.js, read by combat.js and plugins/streetfoes):
  - a leg Hurt adds 0.8 s to its swing and slows its chase to 65%; Maimed, 1.6 s and 35%, and it goes down for 3 s;
  - a head wound dazes it: it loses its turn for 3.5 s (Hurt) or 6 s (Maimed), and the lock says DAZED;
  - an arm keeps what it had: a to-hit penalty, and a `grants.component` weapon lost when maimed.

## The comic page (`street-comic.js`)

Only the blow that ends a fight (the last enemy fighting you goes down) or your own death makes a page; a critical
bursts on the overlay instead. The overlay (your fist, the burst, the lock) is drawn into every panel, and the freeze is
framed on where the blow landed.

The panels are GLASS's own frame, sharp: GLASS already draws the comic look, so the street doesn't run the sports'
print pass (`printPanel` blurs, flattens the colours and lays a dot screen). The moment and what followed are taken at
the GL canvas's full size (up to 4096 px), the run-up reel at 1280 px every 250 ms, and the freeze and the page are
drawn at the screen's pixel density. The freeze runs `paintFreeze` with `clean`: no corner dot screen, no negative
frame, a softer flash, a small shake and thin focus lines; the burst and the word stay. The park's and the rink's
replays keep the full print.

## Still to do

- The server takes `attack <name>`, so two enemies with one name can't be told apart. It should take the lock's token.
- Weapon viewmodels: a pipe, a blade and a pistol in first person, with the same wind-up and hitstop.
- Impact clips: with the lock fixing the target, the enemy's hit reaction could be solved to the blow's side and part.
