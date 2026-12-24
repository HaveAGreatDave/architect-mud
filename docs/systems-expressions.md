# NPC moods and facial expressions

**Status: built (2026-11-08); lips built 2026-12-22.** Faces move on the close-up sculpted figure only; the lite figure, the crowd body and the map sprites don't show a mood yet. Mouths move with what people say, voiced or not, and a speaker and the one spoken to look at each other ([Lips](#lips)).

An NPC can be in a mood: happy, sad, angry and so on. The server decides which, and the face and the text both show it, so a player in a room in GLASS and a player reading the log see the same thing.

## Moods

The list is fixed, in [client/shared/expressions.js](../client/shared/expressions.js) (`EXPRESSIONS`): `neutral`, `happy`, `amused`, `sad`, `angry`, `afraid`, `disgusted`, `surprised`, `tired`, `drunk`, `confused`, `annoyed`, `sarcastic` (a line tag can set it, [npc-speech.md](proposals/npc-speech.md)), and fourteen a show asks for by name that nothing in the world resolves to yet: `skeptical`, `smug`, `flirty`, `stern`, `laughing`, `crying`, `shocked`, `thinking`, `determined`, `bored`, `pouting`, `grimacing`, `kissing`, `smirking`. It's engine vocabulary, like posture. Adding one means a row in `EXPRESSIONS` and two lines in `MOOD_TELL`.

Each mood is a few of twenty-eight channels, scaled by an intensity from 0 to 1:

| channel | what it does |
|---|---|
| `browIn` | knits the inner brows down and in, and inks the lines between them |
| `browUp` | lifts the inner brows, and inks short lines across the middle of the forehead |
| `lid` | the upper lid: below 0 narrows the eye (by the blink), above 0 shows more of it |
| `smile` | the mouth's corners up: the grin `uSmile` already painted |
| `frown` | the mouth's corners down, with a short line off each |
| `jaw` | the jaw dropped, added to whatever speech is doing |
| `sneer` | lifts the upper lip by the eye-tooth, wrinkles the bridge of the nose and deepens nose to mouth |
| `browL`, `browR` | raises the whole of one brow (below 0, lowers it), with two short creases over a raised one |
| `squint` | raises the cheeks: the lower lids come up, with a crease under each eye |
| `smirk` | one corner of the mouth up: above 0 their left, below 0 their right |
| `cheek` | raises the cheeks under the eyes, on top of what a smile or a squint raises |
| `puff` | puffs the cheeks out |
| `pout` | pushes the lips out |
| `flare` | flares the nostrils |
| `jawSide`, `jawOut` | slides the jaw to their left (below 0, their right), pushes it forward |
| `teeth`, `press`, `round`, `wide` | mouth shapes a mood holds when nobody is talking: bared teeth, pressed lips, a pucker, a stretch. Speech wins while there is any |
| `headP`, `headY`, `headR` | how the head is carried: chin down (below 0, up), turned to their left, tipped to their left shoulder. 1 is about 17 degrees. Halved while they're looking at somebody |
| `gazeX`, `gazeY` | where the eyes go: to their left, and up. The upper lids come down with eyes that look down |

The close-up figure's face moves its surface as well as its paint (`faceRig` in gl/figure-hd.js, fed by `faceRigOf` in gl/room-people.js as `uRigA` to `uRigC`): each brow, the knit, the cheeks, each corner of the mouth, the pout, the nostrils, the upper lip and the jaw. The paint rides on top, so a brow's ridge, a cheek's shadow and the outline go with the expression. The pupil opens with wide eyes and closes with narrowed ones.

A face at rest isn't still: every few seconds, on the person's own clock, something small crosses it (`faceLife`): both brows, one brow, the lips pressed, the nostrils, half a smirk, the eyes narrowing. Not asleep or out cold.
| `winkL`, `winkR` | shuts one eye on its own |

Left and right are the figure's own, so their left is on the viewer's right when they face you.

`blink` scales how often they blink: afraid blinks nearly twice as often, angry and surprised hardly at all.

## Where a mood comes from

[server/engine/npc-mood.js](../server/engine/npc-mood.js) resolves it, in this order; the first that holds wins:

1. **Transient**, from `setNpcMood(npc, mood, { i, secs, force })`. Held in RAM on the NPC (`npc._mood`) with an expiry, and never written to the database. A weaker mood doesn't cut a stronger one short unless `force`.
2. **State.** Asleep (`_ai.homeSleeping`) or out cold (`_ai.dosedOut`) shows nothing.
3. **Base**, from content: `flags.mood` on the NPC, a mood name or `{ mood, i }`. For somebody who is always that way, the widow at the bar.

`npcMoodOf(npc)` returns `{ m, i, s }` or `null`. It's sync and query-free, so it's safe in a room payload and in `look`. `s` is the seconds a transient mood has left.

What sets a transient mood now:

| source | mood |
|---|---|
| being hit (`npc.attacked`) | `angry` for a guard, police, mercenary, thug, bouncer or enforcer (`flags.personality`), otherwise `afraid`; 90 s |
| being woken (`wakeNpc`) | the wake's own mood, `annoyed` or `confused`, for as long as they're held awake |
| `smile at <npc>` | `happy`, mild, 30 s |
| `frown at` / `laugh at <npc>` | `annoyed`, 30 s |
| the `SET_MOOD` action | whatever it says |

### SET_MOOD

For dialogue nodes and scripts. Flat params, as the dialogue editor writes them:

```json
{ "action": "SET_MOOD", "mood": "sad", "i": 0.8, "secs": 120 }
```

With no `npc` it sets the NPC being spoken to (dialogue passes `context.npc`); `npc` names another one in the actor's room by id or name. `mood: "neutral"` clears it. It always forces.

This is a different thing from the dialogue frame's `mood` (`speakerMood` in `dialogue.js`), which is how an NPC regards *you* from your standing with their order, and tints the name plate. That one isn't a face.

## The face

[plugins/roomstage](../plugins/roomstage/index.js) sends `mood` with each NPC in `room_view` and `room_people`, and sends the room again when a mood changes (`onNpcMoodChange`). GLASS passes it to the body (`oneworld-people.js`).

[gl/room-people.js](../client/game/js/panels/gl/room-people.js) `moodFace` eases each person's channels toward their mood (about 200 ms) and lets a transient one go when its `s` runs out, without waiting to be told. It hands [gl/figure-hd.js](../client/game/js/panels/gl/figure-hd.js):

- `uExpr` = (browIn, browUp, lid, frown), `uSneer` and `uExpr2` = (browL, browR, squint, smirk), painted in the face's own ink;
- `uWink` = (winkL, winkR), which shuts one eye's opening in the paint and brings its lid down in the mesh;
- `smile` as the larger of the settled look's and the mood's;
- `jaw` added to the mouth's opening, so speech still works on top of it;
- a narrowed lid as a partial blink, so the real eye's lid geometry follows it.

Asleep or out cold, the face lets go whatever the mood. Only a sculpted figure moves its face.

## The text

`look <npc>` adds a line from `MOOD_TELL`, the mild one below 0.6 intensity and the strong one above: "Marta looks down." / "Marta looks like they have been crying." A neutral NPC gets no line.

## Lips

**Built 2026-12-22.** A person's mouth moves with what they say, in rooms walked in GLASS, cutscenes, the Broadcast Studio and the Figure Lab. It's [client/shared/lip-sync.js](../client/shared/lip-sync.js), gated by `scripts/shapes/visemes.mjs`.

### Shapes

A mouth shape (a viseme) is six numbers from 0 to 1: `open`, `wide`, `round`, `press`, `teeth` and `tongue`. The first five are the face's own `jaw`, `wide`, `round`, `press` and `teeth` channels (`MOUTH_CHANNEL`), so a word's mouth and a mood's are the same kind of thing. There are fifteen shapes (`MOUTHS`), after the animator's mouth chart: `rest`, `mbp` (lips shut), `fv` (lip to the teeth), `th`, `ss`, `sh`, `ee`, `ih`, `ah`, `aa`, `oh`, `oo`, `er`, `ll` and `kg`. Every ORACLE phoneme maps to one, and a diphthong to two, split at 55%. A pause at a comma or a full stop is `rest`. The gap between two words is `gap`: the same shape with almost no pull, so connected speech doesn't shut its mouth between words.

### The timeline

A line's timeline is a list of shapes with the time each starts, from the line's text and the moment it starts. Nothing new goes over the wire, and every client draws the same mouth.

- **Voiced**, it's the voice's own: `speak()` fills `opt.trace` with each phoneme and its start, and `mouthTrack` turns it into shapes 40 ms ahead of the sound, as a real mouth moves before the sound comes.
- **Not voiced** (the sound off, or people too far to hear), `textTrack(text, perLetter, { seed, accent })` asks ORACLE's `AudioEngine.phonemize` for the phonemes that voice would use, in its accent, then stretches them to the time the line takes to read (72 ms a letter, half that for a space, three letters for a stop). The phonemes are the voice's own; the gate holds them equal to `speak()`'s trace.
- With no ORACLE on the page, it falls back to reading the letters, as it always did.

ORACLE doesn't know about the game. `phonemize` is a neutral export ([systems-procedural-audio.md](systems-procedural-audio.md)); lip-sync.js reads it off `globalThis.AudioEngine` or an `opt.phonemize` passed in.

### Brows, nods and blinks on the words

**Built 2026-12-24** ([face-performance.md](proposals/face-performance.md) phase 1), gated by `scripts/shapes/face-beats.mjs`. ORACLE marks the vowel of a stressed word (`acc`) and of a phrase's main accent (`nuc`), in `speak()`'s trace and in `phonemize`. `beatTrack` turns those into moves and `mouthAt` hands them over as `.beat`, so anything that moves a mouth has them:

| Mark | On the face |
|---|---|
| a phrase's main accent | the brows up a little, and a small nod |
| every other stressed word before it | a smaller nod |
| a word in capitals | brows, nod and eyes at their fullest |
| a question's main accent | the brows up to the end of it, and the chin lifts |
| the end of a statement | the chin settles |
| a pause | a blink |

`beatFace` puts them on after the mood's easing, which would smear them, and the nod goes on the head after its spring, which is too slow for one. Their size is the mood's own `beat` (0.35 for bored, 1.3 for angry), more for a yell and less for a whisper, and 0.6 at the sports desks (`beats` on the player). A knitted brow knits harder and hardly lifts. Which words get one goes by their order in the line and never by time, so a line has the same ones voiced and unvoiced; a voiced line loses a word ORACLE has just said, since the voice plays it down too. `LIP_TUNE.beats` 0 turns it all off.

### Coarticulation

`mouthAt(track, t)` reads the timeline at a moment, after Cohen and Massaro's dominance model. Each sound pulls each of the six numbers toward its shape by how much it cares about that number (`DOM`), and the pull falls off with distance in time: ahead of the sound (`AHEAD`) and after it (`AFTER`). The mouth is the weighted mean of every pull in reach. So:

- M, B and P shut the lips hard for their own few tens of milliseconds, and the vowels either side still open the jaw;
- S, T, D, N, L, K and G care about the tongue, not the lips, so their lips are the vowel's: the S of "soup" is rounded and the S of "seep" is spread;
- rounding reaches furthest ahead (140 ms), as it does in people.

The result is read through a 35 ms triangle (`BLUR`), so the mouth never moves faster than lips can. A full shut-to-open takes about 40 ms at the least, and no frame at 60 fps moves any number by more than 0.3. The mouth eases in over the 200 ms before the first sound and out over the 200 ms after the last; `on` says how far, from 0 to 1. `LIP_TUNE.coart` 0 puts back the old ease from one shape to the next, and `LIP_TUNE.phones` 0 puts back reading the letters.

### The mood under the words

`mouthUnder(M, X, cf)` mixes the speech's mouth over the mood's ([gl/room-people.js](../client/game/js/panels/gl/room-people.js) draws it). Speech has the mouth while it's on, but the mood shows under it: a grin keeps half its stretch, a grimace talks through its teeth, and an angry man presses his lips between words. A mood's dropped jaw is added on top. Closed lips hide the teeth, so an M under a grimace is still an M. As a line starts and ends, `on` blends one into the other without a jump.

### Where lines come from

A line reaches the client as a `.speech-line` (`Rusty says to Marta, "..."`, server/engine/npc-speech.js). [npc-bubbles.js](../client/game/js/panels/npc-bubbles.js) `heard()` voices it and sends `npc:voice` with the trace (or none), the speaker's accent and who it's said to (`to`: a name, or `you`). A conversation's own lines (`voiceLine`) are said to `you`. [oneworld-speech.js](../client/game/js/panels/oneworld-speech.js) builds the timeline for the speaker if they're in your room; `mouthOf` reads it each frame.

### Eye contact

While a line is said to somebody, from 400 ms before the words to a second after them, the speaker looks at them and they look back ([freelook-view.js](../client/game/js/panels/freelook-view.js), `toOf` and `speakerTo` in oneworld-speech.js). A line said to `you` looks at your eye. It's the head-and-eyes look of actor-layers.js, through the body's `watch`, held for the line. A dancer playing to you still wins.

### In the Figure Lab

**face channels** has a slider for every channel, with `blink` and `beat`. **from mood** sets them to the mood picked above, and **copy as a row** copies them as a row for `EXPRESSIONS`.

Type a line in **say** and press Enter. It's voiced if the sound is on, and read at reading pace if it isn't. In a pane that runs no frames, `__fig.say(text)` starts a line, `__fig.hold` holds the mouth at that many seconds into it, and `__fig.draw(t)` draws one frame with the body's clock at `t` ms, so only the mouth changes between shots.

### Not built yet

- Eye contact only in the crowd of a room walked in GLASS. The close-up figures that look at you anyway (the attendant) don't take `to`, and nothing on the street does.
- A line said to nobody in particular doesn't pick a listener to look at.
- Before ORACLE's 28k-word lexicon has loaded, `phonemize` uses its letter-to-sound rules, so two clients could differ on a rare word for the first few seconds after the page loads.

## Not built

The plan for faces that act, on TV first, is [face-performance.md](proposals/face-performance.md): its phases 0 to 2 are built, and listeners, timing, passing looks, manners and new shapes aren't.

- Moods on the lite figure, the crowd body and the map sprites.
- Moods from drugs and drink in an NPC (`drunk`, `tired` are in the table for it).
