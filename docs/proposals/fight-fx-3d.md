# Fight effects in the world

**Status: phase 1 built (2026-12-21): your own blows on a street enemy, on foot. Rooms, blows on you, PvP, light on the
street and enemies that don't bleed are design.**

A fight's impact was all on the 2-D overlay ([fight-timeline.md](fight-timeline.md) "The impact"): the hit word, the
impact frame and the caption say the blow, but nothing happened in the street itself. A pistol shot had no muzzle
flash, a knife drew no blood, and a kill dropped nothing on the ground. This adds the matter of a blow to the scene:
blood, grime, smoke, sparks, a flash and a shock ring, standing in GLASS on its depth buffer, so a car or a lamp post in
front of the fight hides them.

## What a blow throws

What the blow throws depends on your weapon's guard (`paper-doll.js` `weaponGuard`, which the street already sends as
your `you` guard) and how it landed:

| Weapon | Hit | Critical | Kill | Miss |
|---|---|---|---|---|
| Bare hands | a smack of light, a puff of grime | and blood, and the shock ring | more blood, the ring, dust as the body drops | nothing (the overlay's smear says it) |
| Club | the smack, grime, a little blood | more blood, the ring | as above | nothing |
| Blade | a spray of blood across the swing, a red mist | 1.7 times as much, the ring | 2.2 times, the ring, the dust | nothing |
| Gun | muzzle flash, smoke, tracer, blood out the far side and a little back | as a hit, larger, the ring | as a hit, larger, the dust | the tracer goes past and strikes the ground beyond: sparks and dust |

It lands on the part you called (head, arm, leg), at the height of that part on the enemy as drawn, and on its side of
the body. Blood and dust that fall stop on the ground. Matter (blood, dust, smoke) is darkened by the night as the
street is; light (sparks, flash, ring, tracer) is added and blooms through the HDR pass like a lamp. Reduced motion keeps
the matter and drops the ring and most of the flash.

## How it's built

- **`client/game/js/panels/fight-fx3d.js`** plans and keeps the records. Each effect is one record: its kind, when it
  began (epoch ms), where (absolute tiles), which way it's thrown, the ground under it, how many and how big, and a seed.
  `KINDS` is the one table of every kind's numbers, in metres and seconds. The records live on the page; the view
  carries them each frame as `fightFx` (freelook-view.js). The list is the same array until one is added or drops out,
  so the street's worker isn't posted it again.
- **`fight-feel.js`** makes them when your blow lands (`land`, at the clip's contact), on the enemy it was thrown at, from
  where that enemy is drawn this frame (`f._abs`), with your eyes for the muzzle.
- **`windshield.js` `glWorldOpts`** turns the records into the camera's frame (`fx3dSink`) on whichever thread paints,
  so the render worker draws them from its own newest view. `gl/install.js` allowlists `fightFx` and `glFightFx`.
- **`client/game/js/panels/gl/fight-fx3d.js`** draws them after the lightning, before the fog. It has no vertex data at
  all: each record is one instanced draw of six vertices a particle, and the vertex shader rolls each particle's way off
  a hash of its instance and the seed and works out where it is at the record's age, as the ballpark's spectacle does
  (`gl/spectacle.js`). Nothing is stepped, so a frame drawn twice, late or on the worker is the same frame. A record
  with `age` is held at that moment, for stills and tests.
- **`RENDER_TUNE.glFightFx`**: 1 every particle, a share of them below that, 0 none. The pass is timed as `fightfx`.

## Cost

A critical pistol shot is nine records and about 90 particles, a kill with a pistol about 130, a punch two records and
about ten. A blow lives for at most 1.4 s, so a fight has a few records alive at a time: one draw call each, no uploads,
no buffers. Measured on the Marrow route bench at 960 by 540 with Lite on, a critical pistol shot held in view on every
frame: the `fightfx` pass is 0.13 ms of GPU a frame (RTX 2070 SUPER).

⚠ Both shaders say `precision highp int`. `uMode` is an int uniform in both stages, a fragment shader's int defaults to
mediump, and the program then fails to link. The first build did, and context.js rebuilt it on every frame of a fight
(7.5 ms a frame on the bench); a layer that fails to build now stays off.

## Phases

1. **Your blows on a street enemy (built 2026-12-21).** Above. Checked: `scripts/client/fight-fx3d-smoke.mjs` (in the
   client gates) holds the table above, that every record can be posted to the worker and drops out on time; stills
   of each weapon through the real layer over a ground and a crate, which hides what's behind it; and the Marrow route
   bench drawing them through the whole GLASS pass. Not yet seen in a live fight in the game.
2. **Light on the street.** A muzzle flash, a spark shower and a critical's flash lighting the walls and the fog for
   a frame or two, through the world pass's light list. The list fades lights in over several frames (`fadeLights`), so
   a flash needs a way in that skips the fade, and the wash is night-only today.
3. **Blows on you and PvP.** The enemy's blow on you throws its matter at your feet and past your shoulder; a gunman's
   muzzle flash at its own hand. Needs the enemy's weapon on its street record. The other player's blows off the tape.
4. **Rooms.** A room's enemy has no street spot the overlay can read (fight-timeline.md "Rooms"); it needs the room's
   people to say where each fighter stands.
5. **What bleeds.** An enemy template says what it throws when hit (`flags.bleeds`: blood, oil, sparks, nothing), so a
   drone sparks and a ghoul bleeds black. Content, not a list of names in the client.
6. **What stays.** A kill's blood left on the ground as a decal for a while, and cleaned up by the zone's stain clock
   ([systems-cleaning.md](../systems-cleaning.md)).
