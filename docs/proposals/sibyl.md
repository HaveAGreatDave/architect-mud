# SIBYL: a neural voice for ORACLE

Status: phases 0, 1, 3, 4 and 5 built (the network, the browser runtime, the cast speaking in the game with a setting to turn it off, and English speakers); phase 2 has a test page and no phone has tried it; phase 6 is design.

**SIBYL** (Speech Inferred By Your Lines) is a small neural network that makes ORACLE's sound. ORACLE still works out a line: the words, how they're said, the timing, the tune, the stress and the accent. SIBYL takes that plan and speaks it, in place of the formant synth.

The name: in Ovid, Apollo gives the Sibyl of Cumae a thousand years and she forgets to ask for youth, so she'll shrink until only her voice is left. It's spelled S-I-B-Y-L, not Sybil. It's a name for us, like GLASS and SIREN; players don't see it.

How to train it, pack it and run the test page is in its [README](../../tools/voice-fit/neural/README.md), with every measurement. This page is what it is and how it works in the game.

## What it is

The network and its runtime are ours, trained from nothing on one PC in two nights. The design follows two papers, and the speech is a public corpus; all three are in [bibliography.md](../reference/bibliography.md).

| Part | Weights | Does | After |
|---|---|---|---|
| Acoustic | 3.4M | ORACLE's tracks, phones and pitch, and a speaker, to a mel spectrum | FastSpeech 2 (Ren et al. 2020) |
| Vocoder | 3.6M | The mel spectrum and pitch to 24 kHz sound | Vocos (Siuzdak 2023) |

It learned from 62 speakers of VCTK (CC BY 4.0), 29 North American and 33 English, 12.9 hours of speech, and can speak as any of them. No other text-to-speech model had a part in it. Don't train it on one's output: Kokoro, the one we looked at, says its own data is of unclear provenance.

## Where it stands (2026-12-23)

The blind test and the word counts in this table are the first voice, before the English speakers:

| | ORACLE as the game has it | SIBYL |
|---|---|---|
| Blind test, 24 pairs, one listener: which is more natural | 0 | 24 |
| Words Whisper got wrong, 12 game lines in two voices | 35% | 15% |

- The blind test's ORACLE clips were made without two of the game's controllers, so it was a little unfair to ORACLE. The word counts are the fair version.
- 7.3 MB to download. On a desktop PC it's 15 to 17 times faster than real time in a worker, and costs the city no frame time we could measure.
- The acoustic half is the weak one. It began to memorise within 15 minutes, so the gain is in more varied speech, not a longer run.
- The voice in the game now is the second one. In 18 of the game's voices, six lines each, Whisper got 12% of its words wrong, against 14% for the first voice on the same lines: 12% for the American voices, 11% for the British ones. Nobody has blind tested it.

## How it differs from the other neural work

[oracle-neural.md](oracle-neural.md) and [oracle-teacher.md](oracle-teacher.md) train small controllers that correct ORACLE's tracks and leave the sound to the formant synth. Three of those are in the game (`oracle-formant.json`, `oracle-source.json`, `oracle-consonant.json`). SIBYL replaces the synth itself. They don't stack yet: SIBYL was trained on tracks without the controllers, so they stay off when ORACLE plans a line for it.

Those plans said the game ships no neural audio. David dropped that rule on 2026-12-22, once SIBYL was our own network running in the player's browser.

## In the game (as built)

The setting is Settings, Sound, Realistic Voices (`audio.sibyl`), on by default since 2026-12-23. The default is in `client/shared/settings.js`, which also turns it on once for a save made while it was off. The engine's own default is off, so the dev panel's Voice Lab still tunes ORACLE.

- **Files.** `client/shared/sibyl/`: `voice.bin` (the network, 7.3 MB, about 6.6 MB as served), `voice.js` and `kernel.js` (the runtime) and `worker.js`. `voice.bin` is written by `tools/voice-fit/neural/web/cast.mjs`; never edit it.
- **Loading.** The first line that wants SIBYL starts the worker, or turning the setting on in play does. Nothing loads at boot. ORACLE speaks until it's ready.
- **A line.** `speak()` plans it in the voice SIBYL was trained on and keeps the character's own timing and tune, so it lasts as long as ORACLE's and the captions and broadcast holds don't move. The worker makes it in pieces, half a second and then a second and a half at a time, each heard with the frames either side of it, so the pieces are the whole line's own samples. They join ORACLE's chain after the presence peak.
- **The head start.** A line begins 0.12 to 0.6 seconds later than ORACLE's, twice what the first piece took when the device was timed. `speak()` returns it as `lead` (and inside `delay`). A caller that counts a line's length from now has to add it, or it cuts off the last word.
- **A slow device.** Under 3 seconds of speech a second, or after four late lines, SIBYL turns itself off for the session and ORACLE carries on.
- **The cast.** `sibylVoice` gives a name one speaker of their sex, or two mixed, off the name alone, with the pitch moved up to 14% toward their own. So a character always sounds the same. A named voice can ask for one speaker with `sibyl: 'p254'`, as the chrome attendant does.
- **Mods.** Such a voice keeps its `mods` (sine LFOs and stepped ones, on `pitch` and `formant`). Pitch is moved before the network hears it. Formant slides the spectrum between the two halves, from 300 Hz up and fully by 800, so the pitch stays put.
- **Who stays with ORACLE.** The Architect, which was fitted by hand; robots; whispers; doubled and blended voices; and Read Aloud.
- **The gate.** `scripts/voice/sibyl-smoke.mjs`.
- **Accents.** A line in `rp` goes to the English speakers, and an `nw` one goes to them in RP. Every other accent goes to the North Americans. As of 2026-12-23 only the library's narrator and the chrome attendant ask for `rp`, and only the dressing gantry for `nw`: no character's content gives them an accent.

## The phases

0. **The network (built).** `tools/voice-fit/neural/`.
1. **In a browser (built).** `kernel.js` and `voice.js`, with no library, and a test page. `check.mjs` holds the runtime to PyTorch.
2. **On a phone (not tried).** The test page over the local network. The game times each device for itself, so this decides whether 3 is the right floor, not who gets SIBYL.
3. **In the game (built).** On by default, as above.
4. **A cast (built).** Every eligible voice, as above. There are only 8 men among the 29 North American speakers, so American men repeat sooner than women.
5. **Accents (built, RP only).** VCTK's 33 English speakers, planned in ORACLE's RP. Whisper checks the words, not the accent, so whether they sound British is still for a listener to say. Scottish and Irish speakers would each need an accent ORACLE doesn't have, and the fitted North West voice would need its own speech.
6. **Moods and shouting.** VCTK is read flat, so SIBYL has never heard anger, a whisper or a shout. A whisper stays with ORACLE. An angry or shouted line gets the pitch and pace of one, in a calm voice. Better needs recordings of people acting.

## Open questions

- Does it hold up over a long passage? The blind test was mostly short lines, and Read Aloud and the library aren't short.
- How close is it to a real person, or to the best free models? It has only been compared with ORACLE.
- What does it cost in bandwidth? On by default, it's 6.6 MB for every player who hears a line, against the budget ([ops-usage-watch.md](../ops-usage-watch.md)).
