# Face performance: faces that act, on TV first

**Status: phases 0 to 2 built (2026-12-24); phases 3 to 7 are design.** The rig, the moods and the lips it builds on are ([systems-expressions.md](../systems-expressions.md)).

The close-up face has 28 channels, a surface that moves under its paint, and a mouth timed to the voice. On TV it still looks stiff, because a show gives it one face at full strength and holds it. This plan is mostly about timing and direction. New shapes come last.

Everything goes on the face GLASS already draws, so a room gets phases 1, 4, 5 and 6 as well as the TV.

## What was wrong

Read from the code on 2026-12-24, before any of this was built. Phases 1 and 2 answer the first four rows.

| What you see | Why |
|---|---|
| Every mood is at its limit | The player sends `mood: { m, i: 1 }` for every face ([sequence-player.js](../../client/game/js/panels/sequence-player.js) `bodiesAt`). `MOOD` and `beat.face` have nowhere to put a strength |
| The brows and head ignore the words | `speak()` marks each stressed vowel (`acc`) and each phrase's main accent (`nuc`) in its trace. `mouthTrack` keeps the phoneme and the time and drops both |
| A shout looks like talking | `faceEffort` widens the eyes and jaw for a yell, off `effort` on the mouth. The room sends it; the TV player doesn't |
| An angry face with a calm voice | A script's `MOOD` line compiles to a `staging` node. That moves the face only, and the `say` nodes after it carry no mood, so the voice never hears about it. The faces read off stage directions and shouted lines are face only too |
| Listeners are waxworks | Each one holds their eyes on the speaker without a break (`watchHold`), with no reaction, and `onAir` turns off the idle moments |
| Changes look like a morph | `easeExpression` moves all 28 channels at one rate |
| A passing look isn't possible | A person has one mood at a time, and it lasts the beat |

Two counts from the scripts:

- Of 105 sentence-length lines taken from five shows, 3 say their own face (`moodOfSpeech`). The rest play whatever face is on, which is neutral until a `MOOD` or a stage direction.
- The scripts have 131 `MOOD` lines in nine shows. 61 of them use a mood with no row in `VOICE_MOODS` ([delivery.js](../../client/shared/delivery.js)): shocked, stern, smug, determined, bored and others. Those would stay flat in the voice even once it's told.

## Phase 0: something to judge it with

*Built.* The sliders are under **face channels** in the Figure Lab. The reel is `/face-reel.html` on the Broadcast Studio, and its **as it was** box plays it as before phases 1 and 2.

- **A slider per channel in the Figure Lab**, which has only a mood and a strength today, with a button that copies the values as an `EXPRESSIONS` row.
- **A test reel.** One short sequence with a two-shot and close-ups: a plain line, a question, a shout, a joke with a listener, and a mood that changes mid-scene. Captured before each phase and after it, from the same beats.

## Phase 1: the face follows the voice

*Built.* How it works now is in [systems-expressions.md](../systems-expressions.md#brows-nods-and-blinks-on-the-words). It differs from the plan below in three ways: the stressed words with a nod are every other one before the main accent; every pause has a blink; and the sizes come from a `beat` number on each mood's row.

This is phase 2 of [delivery.md](delivery.md), with the details worked out. That phase's other half, the mood's mouth kept under the words, is already built (`mouthUnder`).

`mouthTrack`'s neighbour in [lip-sync.js](../../client/shared/lip-sync.js), `beatTrack(trace)`, turns the marks into a list of face beats, and `beatsAt(track, t)` gives channel amounts at a moment. Pure, like `mouthAt`.

| Mark in the trace | On the face |
|---|---|
| `nuc` (the phrase's main accent) | both brows up a little and a small nod, peaking on the vowel |
| `acc: 1` (a stressed word) | a smaller nod on some of them, no brows |
| `acc: 2` (a word in capitals) | brows and nod at full size, the eyes a little wider |
| `nuc: 'low'` (a question) | the brows stay up to the end of the phrase, the chin lifts |
| `nuc: 'fall'` at a phrase's end | the chin settles down |
| a pause | a blink, if there hasn't been one for a second or so |

The spacing suits it. Over the same 105 lines, ORACLE puts a main accent every 1.6 seconds and a stressed word every half second. So brows go on the main accents only; on every stressed word they'd never stop.

Things to get right:

- **The beats are added after the easing**, as `effortFace` is. `easeExpression` would smear a 150 ms flash.
- **The nod can't go through `headP`.** The head's spring in `lookAround` (`NOTICE.rate` 3.5) is too slow for it, and `headP` is halved while they're looking at somebody, which on TV is always. It goes on `flick`, which is applied after the spring.
- **An unvoiced line needs the marks too.** `phonemize()` returns only phonemes and times, because `estimateDuration` drops the stress on the way out. It has to pass `acc` and `nuc` along. That changes no sound, and the gate checks that a voiced line and an unvoiced one have the same beats.
- **Size depends on the delivery.** A bored or tired person hardly marks a word, and a yell marks them all. The size is scaled by the mood and the effort, and in phase 6 by the person.

## Phase 2: TV gets what the room gets

*Built.* A few things to know:

- The server holds each person's mood on the channel's blackboard (`_setMood`, `_lineMood` in [plugins/broadcast](../../plugins/broadcast/index.js)), and `stageFor` sends the ones standing to a late viewer.
- A line that brings its own delivery (`excite`, a voice, a call) gets no mood and no effort, so the booths sound as they did.
- A shout is anger only in a script's own show, never in one assembled from pools.
- On a show with a direction track, the track's face is what's drawn and the script's `MOOD` is what's said. They're the same until somebody changes a face in the Studio, so change the script too.
- A strength added to a script reaches its track only with `--retrack`, or by setting it in the Studio.
- All seventeen moods got their own voice row but `smirking` (smug) and `kissing` (tender). None has been judged by ear.

1. **Strength.** `MOOD NGUYEN angry 0.4`, and `beat.face[role]` takes `'angry'` or `{ m, i }`. The compiler's pattern takes the last word as the mood, so it has to allow a number after it. The server's `staging` overlay, `trackBeat` and the Broadcast Studio's Face control carry it. A mark inside a spoken line (`[afraid 0.8]`) stays with [delivery.md](delivery.md) phase 4, and would set the same two fields.
2. **One mood for the voice and the face.** The server keeps each person's mood while the show runs, and puts it on their `say` lines as `mood` and `i`. `tv.js` already hands `dl.mood` to the voice. The player takes the face from the line too, which also fixes a viewer who tunes in late and today sees no moods until the next `MOOD`. A mood set by a stage direction, or by a shouted line, goes to both the same way.
3. **Effort.** `effortFromLine` for each line, on the mouth and in the voice. A line that has `excite` keeps it and gets no effort, so the hockey and ballpark booths sound as they do now.
4. **The missing voice rows.** The 17 moods without one get a row in `VOICE_MOODS`, or a pointer to a near one (`shocked` to `surprised`, `stern` to `annoyed`). These are judged by ear, as the others are.

## Phase 3: people who listen

What a listener does is worked out from the line, the listener's id and the time, so nothing new is sent and every viewer sees the same thing. It lives in a new `client/shared/listen.js`.

- **Nods** at some of the speaker's phrase ends, fewer for somebody bored or angry.
- **Eyes that move.** They leave the speaker for half a second now and then: down, to whoever the line is about, or to another listener. `watchHold` becomes mostly instead of always.
- **A reaction a beat late.** Between a quarter and half a second after the words that cause it: a laugh gets a smile, a shout gets a flinch and wide eyes, a shock gets a look at the others. An audience laugh counts as a cause.
- **Turning before the line.** Whoever speaks next draws breath and looks up just before their line, when the timeline knows it's coming. A live show often doesn't, and then they don't.

A `MOOD`, a `beat.face` or a track's direction always wins. A listener in the same shot as the speaker reacts at half size, so they don't pull the eye. In a room, NPCs near a conversation can use the same rules later; that isn't in this phase.

The camera should use it. `autoShot` picks the speaker nearly every time, so a strong reaction gets a cutaway to the listener, at most one every few lines and never over a `CAM` line.

## Phase 4: parts of the face at their own speed

`easeExpression` takes a rate for each group of channels, and each mood says how fast it comes on and goes off.

| Group | Comes on |
|---|---|
| eyes (`gazeX`, `gazeY`) and `lid` | first, fastest |
| brows | just after |
| cheeks, nose, mouth | last of the face |
| head | behind the face, on its own spring as now |

Surprise and shock come on in under 100 ms. Sadness and tiredness take a second or more. Everything leaves more slowly than it arrives, except surprise, which goes quickly or turns into something else. A mood with no numbers of its own keeps today's 200 ms.

The eyes also need small jumps while they're held on somebody, and a blink to go with a big turn of the head.

## Phase 5: passing looks and mixed feelings

- **A flash**: a mood for under a second over the one they're in, then back. `FLASH NGUYEN angry`, or `flash` on a beat. This is the look that gives a liar away.
- **A mix**: `MOOD DONNA happy+afraid` takes the mouth and cheeks from the first and the brows and eyes from the second. Two moods at most.
- **Face acts**: short keyed moves on the channels, in one table beside `EXPRESSIONS`: an eye roll, a double take, a slow blink, a gulp, biting the lip, a look to the lens. A stage direction finds them by its verb, as it finds a body act. "Rolls her eyes" gives a held annoyed face today.

## Phase 6: each person's own face

Everybody makes the same angry face. A small `flags.figure.manner` on the NPC sets how theirs differs, and somebody without one gets mild values from their id:

```json
{ "size": 0.6, "brow": "L", "smile": "R", "blink": 1.3, "nod": 0.5 }
```

That's how big their expressions are, which brow and which corner of the mouth lead, and how much they blink and nod. A flat news anchor and a wild salesman can then share every line of this system. It's read when the face is posed and kept out of `figSig`, or changing it would bake a new figure.

## Phase 7: new things on the face

Only now, and one at a time, each checked in a close-up first:

- **Tears** that well and run, for `crying`. The most missed, because the mood is nearly unreadable without them.
- **A flush** across the cheeks, nose and ears, for anger, drink and embarrassment.
- **Sweat** at the brow and lip.
- **Neck cords** on a yell and a grimace. The jaw opens now and the neck does nothing.
- **Bigger extremes in a close-up**, in the comic manner: the brow and mouth pushed further than a room would want, by a `push` the player sets from the shot's framing.

The figure's shaders are the limit. `scripts/gl/shader-size.mjs` holds each to a budget that was raised on 2026-12-23, and a large function inlined many times has crashed Direct3D before. Each of these is one call site and a few uniforms, measured on the real GPU. The look is inked and flat, with no soft shading.

## Order

Phases 0, 1 and 2 together are the first piece of work. They use marks and fields that already exist, need no new art, and improve every show without touching a script. Phase 3 is next, because reaction shots carry a comedy. Phases 4 to 6 are small and can go in any order. Phase 7 waits until the rest has been judged.

## How it's checked

`scripts/shapes/face-beats.mjs` holds the first three, `sequence.mjs` the last, and the broadcast plugin's regress the moods a show's lines go out in. The listener's waits for phase 3:

- a voiced and an unvoiced line have the same beats, in the same order;
- no beat moves a channel past its range, or faster than a set amount per frame;
- with no mood, no effort and beats at size 0, every channel is exactly today's;
- a listener's behaviour is the same for the same line, id and time;
- `MOOD` without a number still compiles as it did, and all 131 lines in the scripts still parse.

A gate can't say whether it's any good. That's the test reel, watched before and after with the sound on and with it off.

Two risks to watch for on the reel: too much movement, which looks worse than too little, so sizes start low; and the beats being off the words, since a nod that misses its word is worse than none.

## Decided

- A `MOOD` with no number is 0.7, the voice's own `MOOD_I`. 28 of the 131 lines in the shows are at 1 since 2026-12-24, the biggest moment of each scene. 19 of them are followed by the same `MOOD` with no number once the moment has passed, because a mood holds until the next one: the producer's "CUT!" would otherwise have been furious for 44 lines. Coldwater's Finest has none, on purpose.
- The sports desks have phase 1 at 0.6 of its size.

## Question for David

1. **How far should close-ups be pushed in phase 7?** It wants a few stills to choose from.
