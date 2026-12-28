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
- **Loading.** Signing in starts the worker (`AudioEngine.warmVoice()`, since 2026-12-27), and so does turning the setting on in play, or the first line that wants SIBYL. The sign-in screen loads nothing. ORACLE speaks until it's ready, except on air and in the greeting (below).
- **A line.** `speak()` plans it in the voice SIBYL was trained on and keeps the character's own timing and tune, so it lasts as long as ORACLE's and the captions and broadcast holds don't move. The worker makes it in pieces, half a second and then a second and a half at a time, each heard with the frames either side of it, so the pieces are the whole line's own samples. They join ORACLE's chain after the presence peak.
- **The head start.** A line begins 0.12 to 0.6 seconds later than ORACLE's, twice what the first piece took when the device was timed. `speak()` returns it as `lead` (and inside `delay`). A caller that counts a line's length from now has to add it, or it cuts off the last word.
- **A slow device.** Under 3 seconds of speech a second, or after four late lines, SIBYL turns itself off for the session and ORACLE carries on.
- **The cast.** `sibylVoice` gives a name one speaker of their sex, or two mixed, off the name alone, with the pitch moved up to 14% toward their own. So a character always sounds the same. A named voice can ask for one speaker with `sibyl: 'p254'`, as the chrome attendant does, or for a mix with `sibyl: [['p302', 0.5], ['p311', 0.5]]`.
- **On air.** The 16 presenters (the sports booths, the news and morning desks, the show hosts) are each cast by name in `NAMED_VOICES`, no two the same speaker at the same pitch, from `SIBYL_CLEAR`: the 4 American men and 11 American women who aren't breathy (2026-12-24). A narrator, the ballpark's announcer and the PA have no name, so `speak()` takes `announcer` (or `pa`) and draws from the same list. Before that every name drew at random, and Chip Vega and Tug Brennan had both drawn one of the breathiest men. The list is American only: an RP announcer would draw from all the English speakers. The casts in the filmed shows still draw off their names.
- **Waiting to load.** A TV or a seat at the game asks `whenVoiceReady()` before its first line and holds it, up to 8 seconds, so nobody on air starts as ORACLE. The login greeting waits up to 20, on a wait of its own, since it's the first thing said and on a first visit the voice is still downloading. After that, or on a device too slow for SIBYL, ORACLE speaks.
- **Mods.** Such a voice keeps its `mods` (sine LFOs and stepped ones, on `pitch` and `formant`). Pitch is moved before the network hears it. Formant slides the spectrum between the two halves, from 300 Hz up and fully by 800, so the pitch stays put.
- **Who stays with ORACLE.** The Architect's head (architect-head.js), whose voice is several ORACLE renders laid together; robots; doubled and blended voices; and any line that passes `sibyl: false`. The login greeting, Read Aloud's In-world voice, the apartment panel and whispers moved to SIBYL on 2026-12-27. The greeting is one speaker, `p333`, whose own pitch is nearest the one the greeting always had.
- **A whisper.** SIBYL has never heard one, so `hush()` in voice.js makes it from the plain line: the same spectrum with the pitch taken out of it, noise in its place and the low end cut. It's the speaker's own whisper, at any depth from none to all. Six short lines read back by Whisper came out 15% wrong whispered and 6% said.
- **Man or woman.** A name alone doesn't say, and with nothing else to go on the voice was a coin flip, wrong for 237 of 509 NPCs. The game sends it now: on a TV line as `sex` (`_sexOnAir` in plugins/broadcast), on a line said in a room as `data-sex` (server/engine/speaker.js, which reads every message on its way out). A man's pitch is capped at 140 Hz, since a few names rolled one a woman would have. `scripts/voice/cast-sex.mjs` fails if anybody who speaks has no sex on record.
- **The gate.** `scripts/voice/sibyl-smoke.mjs`.
- **Accents.** A line in `rp` goes to the English speakers, and an `nw` one goes to them in RP. Every other accent goes to the North Americans. As of 2026-12-23 only the library's narrator and the chrome attendant ask for `rp`, and only the dressing gantry for `nw`: no character's content gives them an accent.

## The phases

0. **The network (built).** `tools/voice-fit/neural/`.
1. **In a browser (built).** `kernel.js` and `voice.js`, with no library, and a test page. `check.mjs` holds the runtime to PyTorch.
2. **On a phone (not tried).** The test page over the local network. The game times each device for itself, so this decides whether 3 is the right floor, not who gets SIBYL.
3. **In the game (built).** On by default, as above.
4. **A cast (built).** Every eligible voice, as above. There are only 8 men among the 29 North American speakers, so American men repeat sooner than women.
5. **Accents (built, RP only).** VCTK's 33 English speakers, planned in ORACLE's RP. Whisper checks the words, not the accent, so whether they sound British is still for a listener to say. Scottish and Irish speakers would each need an accent ORACLE doesn't have, and the fitted North West voice would need its own speech.
6. **Moods and shouting.** VCTK is read flat, so SIBYL has never heard anger, a whisper or a shout. A whisper is made from the plain line (above). An angry or shouted line gets the pitch and pace of one, in a calm voice. Better needs recordings of people acting.

## Excitement (trained and tested 2026-12-25)

David wants excited lines done better, the play-by-play first. Three things hold them back:

- **Nothing tells the network how hard a line is said.** It gets phones, ORACLE's tracks, pitch and a speaker. In training the tracks are always ORACLE's plan of a calm reading, whatever the recording did, so a raised voice there taught it nothing.
- **It has hardly heard one.** A line counted as raised is 3 semitones over its speaker's middle pitch and 1.5 dB brighter. That's 0.4% of a sample of the VCTK speech and 1.6% of LibriTTS's.
- **The pitch asked for is at the edge of its range.** A big call (`excite` 0.85 to 1) is planned 11 to 12 semitones over the register, and `voice.js` stops it at 5 over the speaker's own. Of VCTK's lines, 99% have a middle pitch within 4.4.

Steps 1 to 3 are built, and since 2026-12-25 a voice with the effort input is in the game. What the runs and blind tests on the way there showed:

- **It uses the number.** On held-out raised lines its error is 0.634 with the effort and 0.665 with effort read as 0. Calm lines came out at 0.657, where they were 0.664.
- **The game's announcers pick it up.** Going from calm to a full call brightens their speakers by 3 to 4 dB, though they never raise their voices in their own recordings. By the scale the number is measured on, a recorded person would do about 6.

David's blind test, 17 pairs against the voice in the game: of nine excited lines he took the new voice on six and the old on three (Tug's goal, Rennie's save, Bijou's winner), and all five calm lines sounded the same. That leans the right way and is too few to be sure (p = 0.51).

**The gravel, and run 5 (2026-12-25).** David heard rasp in run 4. `rasp.py` measures it as the share of voiced frames that repeat better every two cycles than every one: about 3% in recordings, 34% on Chip's home run. The calls sat 8 to 11 semitones over what the announcers were ever recorded at, so the network broke up there. Run 5 is trained to be as clear as the recording (`--clear`) and to stay clear up there (`--reach`), on 108 hours, 34 of them raised, with train-clean-360 in. Held-out error is 0.651.

- **It lost its blind test, on tone.** Of 17 pairs David took the new voice on 3 and the old on 10, with 4 the same, and called it muffled, "like it was recorded in a small box". The game was still brightening the old voice's excited lines with `sibylEffort`'s equaliser and not the new one's, so the new one had 4 dB more bass and 5 dB less above 4 kHz. Calm lines have no equaliser on either, and four of those five sounded the same.
- **So a network with the effort input gets an equaliser too**, its own: the top up by 5 dB from 3 kHz, set from the speakers' own raised recordings. Taking the bottom out as well made a resonant voice thin. He stopped the next test after two pairs: the new voice still sounded "spoken thru a cardboard tube".
- **The tube was a ring at 1 kHz**, 8 dB over its neighbours on excited lines, which wide bands averaged away. The clarity marking caused it: one loud steady harmonic scores as clear, so in the joint stage the two halves learned to make one together. Run 5's vocoder on run 4's acoustic half has no ring, and that pair (`voice-mix-game.bin`) is the voice now under test. `tone.py` checks a test's clips for a ring before anybody hears them. Another run must not train both halves on clarity at once.
- **Height without strain.** David: ORACLE did excitement fairly well, and the new voice is better and more realistic overall. ORACLE lifts a big call 8 to 14 semitones, and SIBYL's speakers crack past 5. Blending in 40% of a naturally higher man (p273, 158 Hz) at a full call takes Chip's home run from 144 to 174 Hz with no more gravel. `excite-test7` asked for the pair with and without it (`excite.mjs --lift`): 5 new to 4 old without, 3 to 4 with. By a stricter measure the blend does add roughness, so it's dropped.
- **The static is the speakers.** David: "static like gravel ... announcers need to have clear resonant voices". Half precision against 8-bit, the equaliser, pitch smoothing and effort hardly change it, and the VCTK men the announcers are cast from measure as rough in their own recordings (18 to 25% of frames) as SIBYL does being them. Several Lombard Grid and LibriTTS men are 3 to 8% and stay clear when they raise their voices. On the game's excited lines g22, g53, l4898, g46, g9 and g14 come out at 11 to 16%, where p345 is 23 and p311 38. `pack.py --also g22,...` puts them in the voice file.
- **In the game (2026-12-25).** David picked g53 by ear. Chip Vega is g53 alone, and the other twelve men on air are g53 with a second clear man, each at a pitch of his own (`sibyl` and `sibylPitch` in `audio-engine.js`). `SIBYL_ON_AIR` keeps the g and l speakers for presenters and announcers. The voice file is run 4's acoustic half with run 5's vocoder and 74 speakers; everybody else keeps their speaker.
- **Pitch stops at 5 semitones again.** Letting a home run go to 7 brought the gravel back (Tug's goal, 0% at 5 and 14% at 7) and he didn't prefer it.

The plan, in order:

1. **An effort input.** Measure each recorded line's effort against its speaker's own middle (pitch, and the balance of 1 to 4 kHz against what's under it) and give it to the acoustic half as one more number a frame. In the game it comes from `excite` and `delivery`. `sibylEffort`'s equaliser was meant to go, and stays.
2. **Speech with effort in it.** The raised lines out of LibriTTS (train-clean-100 for this run; train-clean-360 is there for another), and Lombard Grid, where 54 people each say 50 sentences plainly and 50 raised over noise. Raised lines get a larger share of each batch than their hours.
3. **Set the lift in pitch again**, by ear, once the network has heard voices go up.
4. **A blind test** against the voice in the game, on calm lines as well as big calls, since a run that improves one can spoil the other.

The risk is that the game's speakers never raise their voices in their own recordings, so they have to borrow it from the others. Lombard Grid is there for that: the same person both ways.

| Recordings | Licence | Use |
|---|---|---|
| LibriTTS train-clean-100, and train-clean-360 (27.5 GB) for a second round | CC BY 4.0 | Yes: characters shouting in audiobooks |
| Lombard Grid audio, 0.65 GB | CC BY 4.0 | Yes: raised over noise, not excited, and one sentence pattern |
| CREMA-D, 91 actors | ODbL, share-alike | Not at first: 12 sentences, and what share-alike asks of a trained voice isn't settled |
| Expresso, EARS, RAVDESS | Non-commercial | No |

## Open questions

- Does it hold up over a long passage? The blind test was mostly short lines, and Read Aloud and the library aren't short.
- How close is it to a real person, or to the best free models? It has only been compared with ORACLE.
- What does it cost in bandwidth? On by default, it's 6.6 MB for every player who hears a line, against the budget ([ops-usage-watch.md](../ops-usage-watch.md)).
