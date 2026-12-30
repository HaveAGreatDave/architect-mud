# SIBYL: a neural voice for ORACLE

Status: phases 0, 1, 3, 4 and 5 built (the network, the browser runtime, the cast speaking in the game with a setting to turn it off, and English speakers); phase 2 has a test page and no phone has tried it; phase 6 is design.

**SIBYL** (Speech Inferred By Your Lines) is a small neural network that makes ORACLE's sound. ORACLE still works out a line: the words, how they're said, the stress, the accent and how long it lasts. SIBYL takes that plan, gives it a person's timing and tune, and speaks it, in place of the formant synth.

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

- **Files.** `client/shared/sibyl/`: `voice.bin` (the network, 7.3 MB, about 6.6 MB as served), `voice.js` and `kernel.js` (the runtime) and `worker.js`; and the delivery, `tune.js` and `tune.bin` (0.7 MB). `voice.bin` is written by `tools/voice-fit/neural/web/cast.mjs` and `tune.bin` by `tunesmall.py pack`; never edit them, and pack the second again after a new cast.
- **Loading.** Signing in starts the worker (`AudioEngine.warmVoice()`, since 2026-12-27), and so does turning the setting on in play, or the first line that wants SIBYL. The sign-in screen loads nothing. ORACLE speaks until it's ready, except on air and in the greeting (below).
- **A line.** `speak()` plans it in the voice SIBYL was trained on and keeps the character's own timing and tune, so it lasts as long as ORACLE's and the broadcast holds don't move. The worker makes it in pieces, half a second and then a second and a half at a time, each heard with the frames either side of it, so the pieces are the whole line's own samples. They join ORACLE's chain after the presence peak.
- **The delivery (2026-12-28).** David rated it 4.57 out of 5 on 14 game lines, against 3.43 for ORACLE's, and better in 13 of them; and 4.08 against 3.25 on 12 big calls, worse in none. `tune.js` then gives the line a person's timing and tune: how long each sound is and where the pitch goes, from a small network taught on the recordings. It runs inside `speak()`, on the page's own thread, because the caller is told the line's length at once. The whole line stays as long as it was, to the frame; only the times inside it move, and `opt.trace` gets the new ones, so mouths follow. A character's lilt, a mood's register and the line's pace still count. The same line from the same person is the same reading every time. `opt.learned: false`, or `learned: 0` in `TUNING`, is ORACLE's delivery, and so is every line if `tune.bin` doesn't load.
- **Big calls.** Nobody in the recordings calls a goal. An excited line gets a wider tune than the network's own, up to 1.65 times, and keeps the held, climbing key vowel ORACLE gives it (`TUNING.learnedHold`). A word written drawn out keeps ORACLE's pitch all through. `TUNING.learnedMax` at 0.15 hands excited lines, and every line of a voice sold harder than that, back to ORACLE. A full call is 6 dB louder than small talk (`SIBYL_LOUD`), its effort rises and falls with its pitch, and the breath it opens on is made in a pass of its own ([why](#four-faults-that-werent-the-network-2026-12-29)).
- **The head start.** A line begins 0.12 to 0.6 seconds later than ORACLE's, twice what the first piece took when the device was timed, plus what the delivery takes. `speak()` returns it as `lead` (and inside `delay`). A caller that counts a line's length from now has to add it, or it cuts off the last word.
- **A slow device.** Under 3 seconds of speech a second, or after four late lines, SIBYL rests and ORACLE carries on. A line on time pays a late one back, so the page stopping for a moment now and then doesn't count against it. After 30 seconds, then 1, 2 and every 5 minutes, the worker times itself again and SIBYL comes back if it's fast enough; a voice that failed to load is fetched again, four times at most. Until 2026-12-28 any of these turned it off for the session, so four stutters in an evening put the whole TV back on ORACLE.
- **The cast.** `sibylVoice` gives a name one speaker of their sex, or two mixed, off the name alone, with the pitch moved up to 14% toward their own. So a character always sounds the same. A named voice can ask for one speaker with `sibyl: 'p254'`, as the chrome attendant does, or for a mix with `sibyl: [['p302', 0.5], ['p311', 0.5]]`.
- **On air.** The 16 presenters (the sports booths, the news and morning desks, the show hosts) are each cast by name in `NAMED_VOICES`, no two the same speaker at the same pitch, from `SIBYL_CLEAR`: the 4 American men and 11 American women who aren't breathy (2026-12-24). A narrator, the ballpark's announcer and the PA have no name, so `speak()` takes `announcer` (or `pa`) and draws from the same list. Before that every name drew at random, and Chip Vega and Tug Brennan had both drawn one of the breathiest men. The list is American only: an RP announcer would draw from all the English speakers. The casts in the filmed shows still draw off their names.
- **Waiting to load.** A TV or a seat at the game asks `whenVoiceReady()` before its first line and holds it, up to 8 seconds, so nobody on air starts as ORACLE. The login greeting waits up to 20, on a wait of its own, since it's the first thing said and on a first visit the voice is still downloading. After that, or on a device too slow for SIBYL, ORACLE speaks.
- **Mods.** Such a voice keeps its `mods` (sine LFOs and stepped ones, on `pitch` and `formant`). Pitch is moved before the network hears it. Formant slides the spectrum between the two halves, from 300 Hz up and fully by 800, so the pitch stays put.
- **Who stays with ORACLE.** The Architect's head (architect-head.js), whose voice is several ORACLE renders laid together; robots; doubled and blended voices; and any line that passes `sibyl: false`. The login greeting, Read Aloud's In-world voice, the apartment panel and whispers moved to SIBYL on 2026-12-27. The greeting is one speaker, `p333`, whose own pitch is nearest the one the greeting always had.
- **A whisper.** SIBYL has never heard one, so `hush()` in voice.js makes it from the plain line: the same spectrum with the pitch taken out of it, noise in its place and the low end cut. It's the speaker's own whisper, at any depth from none to all. Six short lines read back by Whisper came out 15% wrong whispered and 6% said.
- **Man or woman.** A name alone doesn't say, and with nothing else to go on the voice was a coin flip, wrong for 237 of 509 NPCs. The game sends it now: on a TV line as `sex` (`_sexOnAir` in plugins/broadcast), on a line said in a room as `data-sex` (server/engine/speaker.js, which reads every message on its way out). A man's pitch is capped at 140 Hz, since a few names rolled one a woman would have. `scripts/voice/cast-sex.mjs` fails if anybody who speaks has no sex on record. The speakers have to be right too: Lombard Grid doesn't say who's a man, and pitch alone called g28 one, so `ALSO` in `cast.mjs` writes each one down.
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
- **In the game (2026-12-25).** David picked g53 by ear. Chip Vega is g53 alone, and the other men on air are g53 with a second clear man, each at a pitch of his own (John Akerson is mostly g14 since 2026-12-28, for a deeper voice) (`sibyl` and `sibylPitch` in `audio-engine.js`). `SIBYL_ON_AIR` keeps the g and l speakers for presenters and announcers. Neil Mcmanistan is g46 and l8629 since 2026-12-28: g28, 40% of him before that, is a woman. The voice file is run 4's acoustic half with run 5's vocoder and 74 speakers; everybody else keeps their speaker.
- **Pitch stops at 5 semitones again.** Letting a home run go to 7 brought the gravel back (Tug's goal, 0% at 5 and 14% at 7) and he didn't prefer it.

### Four faults that weren't the network (2026-12-29)

Measured on 64 big calls as the game makes them, and all fixed in the runtime with the same `voice.bin`:

- **The first word was swallowed.** A call opens on a breath in, and no recording the network learned from starts with one, so it faded in over the first word. In 34 of the 64 the first vowel was more than 6 dB under the line. The breath is now a pass of its own (`mels` in `voice.js`) and the line starts on its first sound, as a recording does. That took it to 18.
- **ORACLE's own excitement was going into the network.** A sold line changes the formant synth's brightness, glottis, loudness, first formant and creak, and those settings were in the tracks SIBYL reads. It learned from calm plans only, and "Oh" came out 20 dB under its line. `speak()` now gives SIBYL the calm settings. That took it from 18 to 2, and gravel on the presenters' calls from 3.7% of frames to 1.3%.
- **A call was as quiet as small talk**, within 0.5 dB. ORACLE's is 5 to 8 dB louder. Every recording is levelled before training, so the network can't know, and `SIBYL_LOUD` adds it afterwards.
- **Effort was one number for a whole line.** A person's rises 0.05 to 0.12 for each semitone they go up. In a raised line it now moves by 0.08 a semitone over the pitch's own average (`contour` in `voice.js`). A plain line stays even.

The gate plays the network's own output for these calls and fails on each of the six. **David rated the voice trained that afternoon level with the one in the game** on 12 lines (3.25 and 3.33 against 3.33 for these fixes alone, and 3.00 for how it was that morning), and heard the same growl and digital crunch in all of them. It was two more faults, in the runtime again:

- **Held vowels fell apart.** "Save" and "live", which he marked, are held for 0.62 and 0.73 s. One vowel in five hundred of the recordings lasts 0.4 s, and after a third of a second the voice went from 98% the same each cycle to about 30%, and 8 dB down. The network now says a held sound in 28 frames, and `mels` spreads the middle of that over the whole hold (`shorten` in `voice.js`). "Live" went from 56% to over 90%.
- **Calls were 5 dB too bright.** People gain 5.6 dB at 3 to 5 kHz when they raise their voices. The network gave a man's call 6.3 by itself, and `sibylEffort`'s shelf made it 9.6. It was set when the network fell short. It's gone.

**The second blind test** (`vctk/neural/calls3`, 12 calls) gave 3.92 as it had been, 4.08 with those two fixes, and 3.83 with the new voice as well. So the `voice.bin` in the game stays. The new voice has the women pushing a call nearly as hard as the men ([README](../../tools/voice-fit/neural/README.md#marked-by-critics-and-asked-for-effort-2026-12-29)), and nobody has heard the difference in two tests. The scores can't be set beside the first test's: the clips that hadn't changed went up too.

### How a call is acted (2026-12-29)

David's notes on those clips and the next lot, as rules in `soldNucleus` and `placeAccents` (`audio-engine.js`), `climb` (`tune.js`), and `punch` and `swell` (`voice.js`). All but the last are for a line sold as a call:

- **Emphasis is volume before it's length.** A word a call hits or lands on is 4 dB louder than what's round it (`TUNING.punch`), and its vowel lasts 0.24 to 0.3 s. "Live" was held for 0.73 s.
- **"Back, back, BAACK!"** A word said three times running is short, short, then longer and louder.
- **"He SHOOTS, he scores!"** The words in `ACTION` are hit wherever they fall. The sentence still lands on its main word.
- **"It's in the net!" climbs**, in pitch (`TUNING.build`), effort and loudness (`TUNING.swell`), and so does any sentence with an action word in it. Every other sentence keeps the tune it was given.
- **"WHAT a game!" but "what a SAVE!"** The first word is hit if the last is only the occasion (`OCCASION`: game, night, finish).
- **"You won't believe this, folks, but we have a WINNER!"** Who it's said to (`ADDRESS`), after a comma, is said low and quick. The mark a "but" puts on the next word also used to hide the main word from the rule that picks it.
- **A call is no quicker than plain speech**, or "in the net" is one blurred word.
- **"What a SHOW we have tonight."** "Tonight", "again" and the rest of `WHEN` give their accent to the word before, in every line.

A word with a secondary stress in it ("tonight", "unbelievable") used to cost its whole sentence the held word, because `~` was read as a drawn-out sound. `isDrawn` is the test for one.

### Buzz (2026-12-29)

`buzz.py` compares the voice with people's recordings, band by band. It was wrong in three ways, and `SOFT` in `voice.js` answers each as the sound is made, with no training:

| | People | Before | Now |
|---|---|---|---|
| Men: how deep the loudness beats at the pitch, under 1 kHz | 46% | 63% | 46% |
| Women: how alike two cycles are, 1 to 3.5 kHz | 65% | 74% | 71% |
| Men: how far the breath over 8 kHz comes and goes with the pulses | 40% | 27% | 40% |

The women's breath hardly moved (21%, where people's is 40%).

Long vowels came apart sooner than the first fix allowed for. "Scores" sank 16 dB in its middle at 0.29 s, with nothing changing in what the network was given. It now says a long vowel in 20 frames, or 15 before an R or an L (`HOLD`, `HOLD_RL`), and the game stretches that. Over 64 calls, the long vowels that drop 9 dB or more went from 19% to 6%.

**The third blind test** (`vctk/neural/calls4`, 11 of 12 lines rated) went to the old delivery: 4.27, against 3.82 for a first version of the rules above and 3.73 with less buzz as well. That version climbed 5 semitones in every sentence ("too sing songy"), held its main words longer ("doesn't need to be stretched out") and broke "scores". It won on the two "shoots" lines. `SOFT` made no difference he could hear: 10 of the 11 scored the same with it, and one a point lower. It's in both new versions of the next test, so that test can't settle whether it stays.

A fourth, `vctk/neural/calls5`, has the same lines as they were, with the rules as they are now, and with those rules but no climb. It isn't rated yet.

The plan, in order:

1. **An effort input.** Measure each recorded line's effort against its speaker's own middle (pitch, and the balance of 1 to 4 kHz against what's under it) and give it to the acoustic half as one more number a frame. In the game it comes from `excite` and `delivery`. `sibylEffort`'s equaliser went on 2026-12-29.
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

- Can pitch and timing be learned from people? They're where SIBYL stops sounding like one: in a blind test on 2026-12-28 David gave the recordings 4.25 out of 5, SIBYL on the person's own pitch and timing 3.83, and SIBYL on ORACLE's 1.50 ([README](../../tools/voice-fit/neural/README.md#where-it-stops-sounding-like-a-person)). No run of SIBYL's touches that. `tune.py` learned them from the recordings the same day: on held-out lines it's as like the speaker as another person is, and it costs no words ([README](../../tools/voice-fit/neural/README.md#pitch-and-timing-learned-from-people)). David rated it 4.00, against 4.08 for the person's own delivery and 1.92 for ORACLE's, on 12 new sentences. A small copy of it is in the game's code ([README](../../tools/voice-fit/neural/README.md#the-same-in-the-game)). Open still: how long it takes on a phone. More read speech isn't the answer either: from run 2 to run 5 it grew from 12.9 hours to 108, and the error on held-out lines only fell from 0.678 to 0.651.
- Does it hold up over a long passage? The blind test was mostly short lines, and Read Aloud and the library aren't short.
- How close is it to a real person, or to the best free models? It has only been compared with ORACLE.
- What does it cost in bandwidth? On by default, it's 6.6 MB for every player who hears a line, against the budget ([ops-usage-watch.md](../ops-usage-watch.md)).
