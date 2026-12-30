# audio

**Purpose** — the procedural SNES-style audio layer: music, SFX and ambience, mostly generated, with recordings layered in where they help. **Entirely separate from the text-based Sound system** (the one that propagates a gunshot through a wall) — this is what your speakers do, that is what the room tells you.

## Commands
- `.createsound` / `.playsound` — authoring and inspection aids.

## REST
- `/audio`

## Events emitted
- `audio.music.changed`
- `audio.sfx.triggered`

## Events consumed
The plugin listens broadly, because almost everything should make a noise:

`zone.entered` · `enemy.killed` · `enemy.attacked` · `player.death` · `item.taken` · `item.dropped` · `device.tuned` · `bodily.sfx` · `flight.strafeIncoming` · `flight.aaFired` · `cooking.sfx` · `movement.step` · `door.sfx` · `player.respawn`

That list is the extension point: a new system makes sound by **emitting an event**, not by importing this plugin.

One exception, and it earns it: **being hit** rides `registerDamageObserver` rather than an event,
because the enemy→player side runs inside `combat.js` and emits nothing a plugin can hear. That
observer is **sync and query-free by contract** — it fires on every incoming swing of every fight, so
everything in it is a table lookup and a socket write.

## Combat

Voiced off two axes that are already on every weapon and enemy: `weapon_skill` going out (it is the
only one that separates a pistol from a bat — both are `kinetic`), `damage_type` coming in (an
enemy's attack is a damage roll, not an item). Nothing new is authored, so a weapon is audible the
day it is tagged. `radiation` maps to `null` deliberately; see
[systems-procedural-audio.md](../../docs/systems-procedural-audio.md#combat).

## The outside: weather and city beds

`soundscape.js` holds the beds a player hears outdoors, or through a door from indoors. Each
weather bed is a field recording with SIREN layers over it (patter and run-off on rain, gusts and a
whistle in wind) and one-shots for drips, gurgles, gusts and rattles. The city bed plays on tiles
whose `ambient_theme` is `city`, `urban`, `residential` or `waterfront`: traffic as a wash, the
mains, rooftop plant, a distant train, clanks, thumps and a pigeon. It's quieter at night, hisses
when the street is wet, and has no horns or sirens.

Most beds layer two or three recordings. Rain comes in three: drizzle (the `drizzle` and `acid`
types), a shower on the street and an awning, and a downpour. Wind comes in four steps by the
tile's kph (`windTierFor`): a breeze with leaves from 25, a wind with gusts from 40, a hard wind
from 60 and a gale from 80. Each step holds until the wind drops 4 kph below its threshold, and
the stronger steps play recorded gusts as one-shots. The city has a bed for each part of the day
(`cityBedKeyFor`). The morning, 05:00 to 09:00, is the dawn chorus over the first cars, a quiet
street and a market putting its stalls up, with shutters going up more often. The day, 09:00 to
22:00, is a busy street from a balcony, the pavement on one and people on it. The night, 22:00 to
05:00, is the far city, a rooftop and a quiet street. A bed changes on the next weather beat after
the hour turns. In the wet the city plays one bed whatever the hour: cars going past on a wet road.

Off the city's streets it's the land's own bed (`LAND_BEDS`): `wasteland`, `forest`, `outdoors` and `coast`, each by day, dusk
and night, and without its insects in winter (`landBedKeyFor`). Rain or snow falling on open ground is all you'd hear of it, so
in the wet there's no land bed. A theme in neither list has none.

`outsideBedsFor(zoneId)` is what a player there should have playing. A zone change sends one `audio_stop` with the ids that
aren't wanted (`scope: 'beds'`, `ids`), then the beds that are. Indoors a bed goes out with two levels, `gain` and `full`, since
one zone can be a room and its balcony ([the outside, from indoors](../../docs/systems-procedural-audio.md#the-outside-from-indoors)).

Every bed is `whole` (`config.whole`): one gain node takes the server's `audio_loop_gain` and the
one-shots go through it too, so a bed heard through a wall drips through the wall as well. A whole
bed starts silent, so always send the loop gain after the ambience. As rendered, rain is about -9 LUFS,
the city -18 and the land -23.

## The industrial ambient bed — what counts as a power device

A room with a live **generator** gets the power-station roar; one with a live
**junction box** gets the utility-room hum; a generator next door bleeds a
fainter version through. Anything else gets silence.

⚠ **The test is `object_type`, never "is it destructible".** It used to be
`hp_max != null`, which is a test for *breakable* — and a microwave is breakable.
So every Solenne apartment, the four Merrow units, the grocery and the
laundromat ran a machine-room drone off a kitchen appliance, a folding table and
a row of dryers: a permanent hum in a bedroom with nothing in the room to explain
it. `isPowerDevice` is now the one predicate, and `plugins/audio/regress.js`
pins each of those rows as NOT qualifying.

## See also
[docs/systems-procedural-audio.md](../../docs/systems-procedural-audio.md)
