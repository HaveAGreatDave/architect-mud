# SIBYL, the neural voice

Status: built and trained twice; the first run beat ORACLE in all 24 pairs of a blind listening test; it runs in the game behind a setting. A phone hasn't been tried. What SIBYL is and the plan for it: [sibyl.md](../../../docs/proposals/sibyl.md).

ORACLE works out the words, timing, tune, stress and accent of a line, as it does now. Here its tracks go to a small neural network instead of the formant synth, and the network makes the sound. It's trained on VCTK's North American and English speakers (CC BY 4.0; credit in [bibliography.md](../../../docs/reference/bibliography.md)).

It's in two halves:

- **Acoustic** (3.4M weights): ORACLE's tracks and phones to a mel spectrum, at 10 ms frames.
- **Vocoder** (3.6M weights): a mel spectrum and a pitch to 24 kHz sound, by inverse STFT, after Vocos (Siuzdak 2023).

The split is what makes the test readable. The vocoder can also play a real recording's spectrum, so there are three versions to compare:

| Version | What it says if it sounds human |
|---|---|
| `ceiling`: a recording's spectrum through the vocoder | The sound half works |
| `neural`: ORACLE's tracks through both halves | The idea works |
| `oracle`: the worklet as the game plays it | (the baseline) |

If only `ceiling` sounds human, the fault is in ORACLE's tracks or the acoustic half, and more hours won't fix it.

## Run it

`$PY` is `~/Hunyuan3D-2/.venv/Scripts/python.exe`. Data and runs stay out of the repo, under `C:/Users/david/datasets/vctk/neural`.

```
$PY tools/voice-fit/neural/prep.py  <vctk> <vctk>/neural/data          # once: 62 speakers, 12.9 hours to train on
$PY tools/voice-fit/neural/train.py <vctk>/neural/data <vctk>/neural/run1 --hours 8
$PY tools/voice-fit/neural/say.py   <vctk>/neural/run1 <vctk>/neural/run1/say
```

`train.py` saves every 15 minutes and writes samples beside each save, so you can listen as it goes. Run the same command again to carry on after a stop; `--hours` then counts from the restart. `say.py` speaks game lines both ways, and times the network on one CPU thread, which is where the game would have to run it. The blind test is `node tools/voice-fit/ddsp/listen.mjs <vctk>/neural/run1/say/blind`, and `--score` tallies it.

Lines 001 to 024 of every speaker are the same passage, so they're held out for all of them.

`say.py --against <run dir or .pt>` puts an earlier voice in ORACLE's place, for a blind test of a new run against the last one.

## Where it stops sounding like a person

`ladder.mjs` says one sentence four ways, and each step down swaps one more thing of the person's for ours. Each is rated from 1 to 5 beside the others, blind, so the biggest drop says what to work on next.

| Version | What's new in it | If the drop is here, work on |
|---|---|---|
| `real` | The recording | |
| `vocoder` | SIBYL's vocoder | The vocoder |
| `person` | SIBYL's acoustic half, on the person's own pitch and timing | The acoustic half |
| `game` | ORACLE's pitch and timing, through the game's `speak()` | ORACLE's tune and timing, which no run of SIBYL's touches |

```
$PY -I tools/voice-fit/neural/ladder.py <vctk> <vctk>/neural/data5 <vctk>/neural/ladder-test
node tools/voice-fit/neural/web/ladder.mjs <vctk>/neural/ladder-test        # --voice <file> for another voice
node tools/voice-fit/neural/web/rate.mjs <vctk>/neural/ladder-test          # http://localhost:5659; --score
```

It's 12 held-out sentences from six American speakers, in the game's own `voice.bin` and runtime. As built on 2026-12-28 the four are within 0.7 dB of each other in every sentence, and Whisper base.en gets 4, 3, 8 and 11 of 183 words wrong, in the table's order.

**Rated 2026-12-28, one listener (David), all 12 sentences.** The drop is ORACLE's pitch and timing:

| Version | Mean, 1 to 5 | Lost from the one above (95% range) |
|---|---|---|
| `real` | 4.25 | |
| `vocoder` | 4.42 | -0.17 (-0.42 to 0.00) |
| `person` | 3.83 | 0.58 (0.17 to 1.08) |
| `game` | 1.50 | 2.33 (1.92 to 2.75) |

`game` came last in all 12. Its pace, register and range of pitch are close to the speakers' own, so the fault is in which sounds get the height and the length. How well two readings of a sentence agree, vowel by vowel in pitch and sound by sound in length (correlation, on these 12):

| | Pitch | Length |
|---|---|---|
| One American VCTK speaker with another | 0.58 | 0.71 |
| ORACLE with the speaker | 0.48 | 0.54 |

ORACLE is under the people's figure on length in all 12 sentences, and on pitch in 9. Some of the length gap may be the aligner, which timed the people and not ORACLE. The test doesn't say which of the two is heard more.

`game-voice.mjs` is the game's `speak()` on a stub audio context, for this and `excite.mjs`.

## Pitch and timing learned from people

`tune.py` replaces ORACLE's timing and tune with ones learned from the recordings (2026-12-28, rated). The game runs a [small copy](#the-same-in-the-game) of it. For each sound it reads what ORACLE's plan says, which sound it is, its accent, its rule length and rule pitch, and who's speaking. It gives back a length and a pitch at three points. SIBYL then makes the sound as before.

```
$PY tools/voice-fit/neural/tune.py prep  <vctk>/neural/data5 <vctk>/neural/tune <vctk> <libritts> <raised100> <raised360>
$PY tools/voice-fit/neural/tune.py train <vctk>/neural/tune <vctk>/neural/tune/run1 --minutes 30
$PY tools/voice-fit/neural/tune.py test  <vctk>/neural/tune <vctk>/neural/tune/run1
```

To rate it, build a test with it in the vocoder's place:

```
$PY -I tools/voice-fit/neural/ladder.py <vctk> <vctk>/neural/data5 <out> --set 2
node tools/voice-fit/neural/web/ladder.mjs <out> --plans
$PY tools/voice-fit/neural/tune.py say <vctk>/neural/tune/run1 <out>/plans.json <out>/said.json
node tools/voice-fit/neural/web/ladder.mjs <out> --tune <out>/said.json
```

- **It's a flow, not an average.** People don't agree on how to say a line, so a network trained to be right on average reads every line the same flat way. This one starts from noise and is walked to one reading. `--calm` is how much noise: 1 is as varied as people, and 0.7 is what `say` uses.
- **The network** is 2.6M weights in SIBYL's own ConvNeXt blocks, over sounds in place of frames.
- **The data** is run 5's, 89,047 lines from 811 speakers, with SIBYL's held-out lines held out here too. Lombard Grid is left out, since all its sentences have one pattern and would teach it that tune.
- **Three pitch points a sound is enough.** A person's pitch rebuilt from them is 0.43 semitones off, of a movement of 2.55.

**Rated 2026-12-28, one listener (David), 12 new sentences from six other speakers.** It takes back nearly all of what ORACLE's delivery lost:

| Version | Mean, 1 to 5 | Lost from the one above (95% range) |
|---|---|---|
| `real` | 5.00 | |
| `person` | 4.08 | 0.92 (0.58 to 1.25) |
| `tune` | 4.00 | 0.08 (-0.25 to 0.42) |
| `game` | 1.92 | 2.08 (1.75 to 2.42) |

`tune` beat `game` in all 12, and against `person` it was better in 2, level in 7 and worse in 3. Two of its three lowest scores were lines it said 11 to 14% quicker than the speaker did. What's left to win is now in SIBYL's acoustic half.

How like the speaker's own reading each one is, on 1,351 held-out VCTK lines:

| | Pitch | Length | Movement in pitch, semitones |
|---|---|---|---|
| ORACLE | 0.37 | 0.57 | 1.94 |
| Somebody else reading the line | 0.55 | 0.72 | 2.05 |
| `tune.py`, calm 0.7 | 0.65 | 0.74 | 1.91 |
| `tune.py`, calm 1 | 0.55 | 0.67 | 2.23 |
| The speaker | 1 | 1 | 2.09 |

A calm draw beats a second person because it leans to the usual reading, and a real person has habits of their own. It isn't a sign that it's better than one.

- **The words held up.** On 60 of the game's lines Whisper base.en gets 26 of 488 words wrong, against 27 on ORACLE's timing. Learned lengths cost words on the formant synth in November, so check this again after any change.
- **It draws sounds short.** At calm 0.7 they came to 0.93 of the speaker's time, so `say` stretches them by `LONG`. Pauses at punctuation were right (206 ms, against 191).
- **Traps.** Limit a batch by its sounds, not its lines: 64 of the longest audiobook lines took 2 GB of the graphics card and ran at 2 steps a second, against 0.4 GB and about 35. `prep` takes about 13 minutes on half the CPU.

Eight passes (4 steps) read nearly as well as the 16 `say` uses: 0.65 on pitch and 0.72 on length, against 0.65 and 0.74. Four passes lose on length (0.65). A pass over a 60-sound line takes 11 ms on one CPU thread in PyTorch.

## The same in the game

`speak()` has to say how long a line is before it returns, so the delivery runs on the page's own thread and has a few milliseconds. `tunesmall.py` teaches a network a quarter of the size to land where the big one does in one pass, in place of sixteen. Each noise the big one starts from always ends at the same reading, so there's nothing to average and the reading stays lively.

```
node tools/voice-fit/neural/web/game-lines.mjs <vctk>/neural/tune/game          # 7,804 of the game's own lines, planned
$PY tools/voice-fit/neural/tunesmall.py train <vctk>/neural/tune <vctk>/neural/tune/run1 <vctk>/neural/tune/game client/shared/sibyl/voice.bin <vctk>/neural/tune/small1 --minutes 40
$PY tools/voice-fit/neural/tunesmall.py test  <vctk>/neural/tune <vctk>/neural/tune/run1 <vctk>/neural/tune/small1
$PY tools/voice-fit/neural/tunesmall.py pack  <vctk>/neural/tune/small1 client/shared/sibyl/voice.bin client/shared/sibyl/tune.bin
node tools/voice-fit/neural/web/tune-check.mjs client/shared/sibyl/tune.bin <vctk>/neural/tune/small1/parity.json
```

On 640 held-out lines, at the speaker's own pace:

| | Pitch, against the speaker | Length | Movement in pitch, semitones |
|---|---|---|---|
| `tune.py`, 16 passes | 0.65 | 0.74 | 1.91 |
| `tunesmall.py`, 1 pass | 0.65 | 0.74 | 1.89 |

- **`tune.bin` goes with `voice.bin`.** It has the same speakers in the same order, and the gate fails if it hasn't. Pack it again after any new cast.
- **It takes** 5 to 8 ms for a middling line in Node, both tries, and 2 to 7 ms a pass in the desktop app's browser. No phone has tried it.
- **A line keeps ORACLE's length, to the frame.** Broadcast holds and captions were timed to it, and it's where a character's own pace is. The sounds are stretched to fill it, by 11% for the middle line, and the written pauses are fitted apart from them: scaled together, a line with a full stop in it had its sounds stretched to fill the pause.
- **Pauses have no pitch.** A pitch tracker's guess at a silence is noise, and through `retime` it turned the last sound of a line up. The two rated tests were made before this was taken out.
- **Endings are steered.** VCTK's readers turn a statement up one time in six, and a real fall often goes into a creak that the tracker loses, so what's learned ends higher than it should. The game tries a second noise when a sentence doesn't end the way ORACLE's rules say, then bends the nearer one from its last accent. Over 28 short lines, statements end 1.5 semitones down (level without this, and 4.4 down on ORACLE's rules), and yes or no questions 2.8 up (1.5 without, 3.3 on the rules).
- **Words.** On 100 game lines through `speak()` Whisper base.en gets 55 of 791 words wrong, against 63 on ORACLE's delivery.

`web/pair.mjs` makes a blind test of the game's own lines, old delivery against new, for `rate.mjs`.

**Rated 2026-12-28, one listener (David), 14 game lines by 14 characters (`game-pair1`):** 4.57 for the new delivery and 3.43 for ORACLE's, 1.14 apart (0.86 to 1.43). The new one was better in 13, level in 1 and worse in none. Don't compare the scores with the tests above: those had a real recording beside every clip, and this had none.

**Big calls** have it too, with ORACLE's held key vowel. `pair.mjs <out> --calls` asks about 12 of the presenters' calls three ways. David's ratings, 2026-12-28 (`calls1`):

| | Mean, 1 to 5 | Better, level, worse than ORACLE's |
|---|---|---|
| Learned, with the hold (in the game) | 4.08 | 8, 4, 0 |
| Learned | 4.08 | 8, 3, 1 |
| ORACLE's | 3.25 | |

The hold is in because it was never worse. Over ORACLE's it's 0.83 better (0.42 to 1.25); between the two learned ones there's nothing in it.

- **What people do.** In the recordings' raised speech (effort over 1.5 and 4 semitones up, 351 lines) people swing their pitch 3.85 semitones, against 3.20 for the same people calm, and hold their longest vowel no longer (0.21 s against 0.20).
- **What the network needs.** Told a line is raised, the big network gives the same lengths (0.99) and nearly the same tune (0.88), only wider. So the small one isn't told: the game widens its tune, up to 1.65 times.
- **The hold.** ORACLE holds and lifts the word a call lands on, 0.26 s on average, and nobody in the recordings does. `TUNING.learnedHold` 1 keeps that on the learned delivery.

Means over the 12 calls (gravel is `rasp.py`'s `sub`; the words are over all 14 lines measured, two of them calm):

| | Swing, semitones | Highest, over the middle | Gravel | Words wrong, of 152 |
|---|---|---|---|---|
| ORACLE's | 2.21 | 4.1 | 4.6% | 12 |
| Learned | 3.12 | 6.8 | 4.4% | 10 |
| Learned, with the hold | 2.95 | 6.4 | 4.1% | 9 |

A word written drawn out ("gooooal") keeps ORACLE's own pitch all the way through, since nobody in the recordings says one: on the network's three points it was flat, or slid down 4 semitones. None was in the test.

A big call opens on a breath in, 0.22 s before its first sound. `retime` used to skip it, which started the call early; the gate checks it now.

## On half the CPU

`cap.py` (one folder up) runs a command in a Windows job object that has only half the CPU's threads, at low priority. Nothing it starts can get out of that, and it prints the CPU and memory used at the end. `libri.sh` and `night.sh` go through it; `CAP=0.75` in front of either gives it more.

Training doesn't need the cap: it uses 5% of a 12-thread CPU, and the joint stage ran no slower capped (2.6 steps a second) than uncapped (1.9), with another program using half the graphics card both times. The card is what it needs. Aligning and preparing are what the cap holds back.

## Adding LibriTTS

VCTK's North American and English speakers are used up, so the third run adds audiobook readers from LibriTTS ([SLR60](https://www.openslr.org/60/), CC BY 4.0, train-clean-100, 7.7 GB). Not LibriTTS-R: a neural model restored its sound, and SIBYL isn't trained on another model's output.

```
bash tools/voice-fit/neural/libri.sh $PY <train-clean-100.tar.gz> <libri> <vctk>/neural/data3
OPTS="--from <vctk>/neural/run2-final.pt --share 0.5" bash tools/voice-fit/neural/night.sh $PY <vctk>/neural/data3 <vctk>/neural/run3 acoustic:30 joint:300
```

- `libri.sh` takes the quietest recordings with a full top end, about 22 hours of them, and no more than 20 minutes from a reader. In the first ten speakers, two had nothing above 8 kHz.
- **Accents.** ORACLE has to plan a line in the reader's own accent. Of the words ORACLE says two ways, the share MFA hears the RP way is 0.04 to 0.32 for VCTK's North Americans and 0.21 to 0.53 for its English, so under 0.24 is planned in GA, over 0.36 in RP, and between is dropped.
- `--share 0.5` keeps half of every batch on VCTK, whose speakers are the ones the game casts. `pack.py` leaves the readers out of the game's file.
- The log scores the readers' held-out lines apart, as `books`. The VCTK score compares with the second run's: `run2-final.pt` reads 0.678, 0.168 and 0.673 through the new loader too.
- **RP's own vowels.** Until this run, START, LOT, TRAP and GOOSE in RP had no number in `feats.py` and shared the tapped T's, in training and in the game. They have their own now, and the English speakers were prepared again for it (`data3`).

## Effort and raised voices

The network is told how hard each moment is said, so a big call can be a raised voice and not a calm one pitched up. `effort.py` measures it from a recording: the balance of 1 to 4 kHz against what's under it, compared with the same speaker saying the same phone, averaged over about a second. 0 is the speaker's middle and 2 is about as hard as anybody in the recordings. Weights from before this start with the new input at nothing, so `--from` still works.

`raised.py` finds the speech to learn it from:

- `libri` scans every line of a LibriTTS set for a second that's 3 semitones and 1.5 dB over the reader's middle. In train-clean-100, with the third run's lines left out, that's 5.3 hours from 87 readers.
- `lombard` takes Lombard Grid ([Zenodo](https://zenodo.org/records/3736465), CC BY 4.0): 54 people, half their sentences plain and half over noise.

```
$PY -I tools/voice-fit/neural/raised.py libri <LibriTTS/train-clean-100> <raised100> --had <libri>
$PY -I tools/voice-fit/neural/raised.py lombard <lombardgrid> <lombard>
bash tools/voice-fit/neural/raised.sh $PY <raised100> <vctk>/neural/data4       # data4 starts as data3's files, linked
OPTS="--from <vctk>/neural/run3-final.pt --share 0.5 --raised 0.25" bash tools/voice-fit/neural/night.sh $PY <vctk>/neural/data4 <vctk>/neural/run4 acoustic:30 joint:300
```

- `--raised 0.25` keeps a quarter of every batch on lines with a raised second in them.
- The log scores held-out raised lines as `raised`, then again with their effort read as 0. The gap between the two is how much the network has learned to use it.
- `web/excite.mjs` is the blind test: the game's own big calls and calm lines, as its presenters, in two voices. `--measure` prints how far each voice's balance and pitch rise.

That run, the fourth, took 5.5 hours on 44.9 hours of speech, 9.6 of them with raised lines. Acoustic error on held-out lines:

| | Run 3 | Run 4 |
|---|---|---|
| Calm (VCTK) | 0.664 | 0.657 |
| Books | 0.940 | 0.647 |
| Raised | 1.125 | 0.634 |
| Raised, effort read as 0 | | 0.665 |

Run 3's figures are from the start of run 4, and it had never heard the new books or Lombard speakers, so only the calm row compares like with like.

**The fifth run (2026-12-25)** went after run 4's gravel: `--clear 1 --reach 1 --ref <vctk>/neural/run4-final.pt` (`train.py`'s header says what each does), with `raised.py` over train-clean-360 added as `data5`. It trained in three legs, `run5a`, `run5b` and `run5`, and came out at 0.651 held out. `rasp.py <run or .pt> <data dir>` measures gravel. Its acoustic half and its vocoder learned to ring at 1 kHz together, which sounds like a cardboard tube, so use its vocoder with run 4's acoustic half. Run `tone.py <test dir>` before asking anybody to listen.

## Marked by critics, and asked for effort (2026-12-29)

Trained on average error alone, the acoustic half comes out smoother than speech. Over the upper half of the spectrum it moved 0.82 as much as the person from vowel to vowel, and 0.73 to 0.77 at the top of a raised line. The women on air, who were never recorded raising their voices, gave 1.1 of an effort of 2, where the men gave 2.

`--stage critics` trains the acoustic half again with two more marks:

- **Critics** on 32, 64 and 128 frames of the spectrum at a time, after GANSpeech. They're told the phone, the pitch and the effort, so they judge a raised vowel as a raised vowel. `--adv` is how much they count.
- **What was asked for.** A quarter as many clips again are the game's speakers put up to 11 semitones higher and up to 2.2 harder than they were recorded, by an amount that changes through the clip. Nobody recorded that, so it's marked on whether the effort arrives and on getting 0.8 dB louder a semitone. `--ask` is how much that counts.

`--stage fit` then trains the vocoder alone, with half of each batch on the new spectra. `--clear` is safe there, since the acoustic half stays as it is.

**Hold it to a voice that doesn't move.** The first try compared a raised line with how the network itself now said the plain one. The plain one drifted after it, and in 8 minutes every calm woman was 9 dB too bright, with better effort scores to show for it. `asked()` compares with the voice `--from` names, and `critics` won't start without one. `bright` in the log is how far each set is from its recordings.

Eight minutes of each strength from the voice in the game, held out:

| | Now | `--adv 0.3` | `--adv 1` |
|---|---|---|---|
| Moves, calm / books / raised | 0.82 / 0.83 / 0.81 | 0.87 / 0.88 / 0.83 | 0.91 / 0.92 / 0.88 |
| Raised lines' error | 0.877 | 0.847 | 0.861 |
| Calm lines too bright, VCTK / on air | -0.2 / -0.9 dB | -1.0 / -0.8 dB | -0.3 / -0.4 dB |
| Effort from the women, 2 asked | 1.1 to 1.2 | 1.9 | 1.9 |

**The long run** was two hours of `critics` at `--adv 1` and one of `fit`. It moves 0.90 / 0.90 / 0.84 as much as the person, and raised lines' error is 0.797. `fit` took the two halves together from 0.705 to 0.670 on held-out lines.

**`match.py`** comes after it. The run left the speakers on air 0.8 dB darker than the voice it started from, g53 and g47 most of all. This moves only each speaker's own row until their calm vowels have the tone of their recordings: from 1.4 dB off in a band to 0.45, in two minutes. Asked for the average tone alone, it made each vowel worse (0.525 from the person's to 0.585), so `--near` holds them where they were.

64 big calls from eight presenters, as the game makes them. Both columns have the runtime's fixes:

| | Voice in the game | Long run, matched |
|---|---|---|
| Effort for 2 asked, men / women | 1.91 / 1.11 | 1.89 / 1.72 |
| dB louder a semitone up (people 0.4 to 1.2) | 0.18 | 0.37 |
| Words Whisper got wrong, calls / calm | 34 of 320 / 0 of 176 | 28 of 320 / 0 of 176 |
| Gravel, calls / calm | 2.3% / 1.7% | 2.4% / 0.8% |
| Ring, calls / calm | 3.8 / 5.4 | 4.0 / 4.9 |

The gravel left is mostly one line, "And that is the game!", from Bijou Pace and Marisa Okoye. A lift in pitch of seven semitones instead of five lost more words (41 of 320 against 28, before `match.py`), so it stays at five.

**David's blind test** (`vctk/neural/calls2`, 12 lines, four ways) couldn't tell it from the voice in the game: the game that morning 3.00, the runtime's fixes alone 3.33, this voice 3.25, and this voice with run 5's vocoder 3.33. The crunch he heard in all four was in the runtime, not the network ([sibyl.md](../../docs/proposals/sibyl.md#four-faults-that-werent-the-network-2026-12-29)). `calls3` asks again with that fixed. The voice isn't in the game.

The second (`calls3`, 12 calls) gave this voice 3.83 and the game's 4.08 with the same fixes, so it isn't in the game. What he hears as buzz is measured by `buzz.py` and put right in the runtime ([sibyl.md](../../../docs/proposals/sibyl.md#buzz-2026-12-29)).

**None of the measures above saw it.** Gravel was averaged over a whole call, and a held vowel is a tenth of one. Follow the longest vowel through time before training anything for roughness.

`web/calls.mjs <voice.bin> <dir>` renders the presenters' calls and calm lines as the game makes them, `calls.py <dir> <dir>` measures them, and `web/calls-test.mjs` makes a blind test of the same folders. Give `calls.py` the voice in the game first: it's what `calm ... bright` is measured from.

## In a browser

`pack.py` writes the voice as one file, and `client/shared/sibyl/` runs it with no library: `kernel.js` is a hand-assembled WebAssembly SIMD matrix multiply and `voice.js` is the rest of the network in JavaScript.

```
$PY tools/voice-fit/neural/pack.py <vctk>/neural/run1 <vctk>/neural/pack
node tools/voice-fit/neural/web/cast.mjs <vctk>/neural/pack    # client/shared/sibyl/voice.bin, the game's copy
node tools/voice-fit/neural/web/check.mjs <vctk>/neural/pack     # against PyTorch, sample by sample
node tools/voice-fit/neural/web/serve.mjs <vctk>/neural/pack     # http://localhost:5656/voice/; --lan for a phone
```

| File | Size | Against PyTorch | Words wrong, man and woman |
|---|---|---|---|
| `voice-f16.bin` | 14.2 MB | 52 dB over its error | (the same sound) |
| `voice-int8.bin` | 7.3 MB | 19 dB | 17% and 11% |

In the desktop app's browser on a 12-thread PC (2026-12-22), in a worker:

- 15 to 17 times faster than real time. A line is made whole before it plays, so the wait is about 60 ms for each second of the first piece; `index.html` cuts a passage into pieces of up to 160 letters.
- Beside the city (`marrow-foot`, Lite, four runs each way in alternating order), talking without a break took 6% of one core. The median frame was 13.6 ms silent and 13.3 ms talking, and the slowest 1% 60 ms both ways, so no cost could be measured.

## Timings (2026-12-22, RTX 2070 Super)

- Steps a second at batch 32: acoustic 22 to 32, vocoder about 5, joint about 5, or 2 when the CPU is busy with something else. Eight hours is about 75,000 acoustic, 85,000 vocoder and 50,000 joint steps.
- One CPU thread speaks 20 to 29 times faster than real time in PyTorch, 35 to 50 ms of work for a second of speech. In a browser it's 12 to 17 times (`web/check.mjs`).
- After a 6-minute rehearsal of the whole run, Whisper base.en heard four held-out sentences through the vocoder all but perfectly (`ceiling`), and short game lines through both halves often right. Long ones were still mostly wrong, and ORACLE as it is was clearer.

## Results (2026-12-22, run1)

Blind test, one listener (David), 12 game lines in both voices: the neural voice was preferred in 24 pairs of 24, with no ties. It asks which of the two is more natural, not whether either passes for a person.

Whisper base.en on 12 game lines in both voices, 100 words a voice. A spelling like "3" for "three" counts as wrong on both sides.

| Voice | ORACLE today | Neural |
|---|---|---|
| Man | 28% of words wrong | 18% |
| Woman | 42% | 11% |

`say.py`'s ORACLE clips, the ones in the blind test, were made without the game's source and consonant controllers (`oracle-source.json`, `oracle-consonant.json`), which `synth.mjs` doesn't load by itself. The table has them on; without them ORACLE got 31% and 48% wrong. The network was trained on tracks without the controllers, so leave them off when planning for it.

Held-out error, lower is better:

| After | Acoustic | Vocoder | Both |
|---|---|---|---|
| The acoustic stage (38 min) | 0.712 | 2.186 | 2.189 |
| The vocoder stage (4.4 h) | 0.712 | 0.170 | 0.706 |
| The joint stage (2.8 h) | 0.645 | 0.173 | 0.639 |

The acoustic stage was at 0.680 after 15 minutes and got worse from there, so it had begun to memorise. The joint stage made most of its gain in the first 15 minutes. A longer run of the same training isn't likely to help; more varied speech or better tracks might.

## Traps

- **Check the log for `EXIT=`, not the task's status.** The first run died of low memory between saves (a segmentation fault, EXIT=139). Carry on with `--stage joint --minutes N`; a plain `--hours` starts all three stages again on top of the saved weights.
- **The speech is read from disk.** `train.py` writes `<data>/flat` once and maps it. It used to hold every hour in memory, twice over while loading.
- **Leave `cudnn.benchmark` off.** It took 5 GB of the card for 5% more speed.
- **`prep.py` uses four workers at low priority.** Nine filled the machine's memory.
- **ORACLE's pitch is moved to the speaker's register** in `say.py`. In training the pitch is the speaker's own, so an unmoved one is a voice the network never heard.

## The second run: English speakers (2026-12-23, in the game)

`prep.py` takes VCTK's 33 English speakers too, with ORACLE planning in RP for them, and `train.py --from <last.pt>` starts from the first run's weights, so the 29 known speakers keep their places. `cast.mjs` marks the English speakers in the game's file, and that mark is what sends British characters to them and has the network read RP's own two vowels.

Windows ran out of memory and killed both long runs (exit 139). `night.sh` runs the stages and starts one again from its last save when that happens. A background task that ends with exit 0 hasn't necessarily finished: look for `ALL DONE` in the log.

It ran 28 minutes of the acoustic stage and 5.5 hours of the joint one, with one crash. Held-out error is on the 62 speakers' own set, so it doesn't compare with the first run's:

| After | Acoustic | Vocoder | Both |
|---|---|---|---|
| The acoustic stage | 0.727 | 0.176 | 0.720 |
| An hour or so of the joint stage | 0.686 | 0.186 | 0.683 |
| The end | 0.678 | 0.168 | 0.673 |

Both voices through the game's own `speak()`, 18 characters with six lines each, words Whisper got wrong:

| Characters | First voice | Second voice |
|---|---|---|
| 10 American | 13.8% | 12.3% |
| 8 British | 13.9%, said by North Americans | 10.8% |

The first voice is kept outside the repo, as `run1-final.pt` and `voice-run1-game.bin`; copying the second of those over `client/shared/sibyl/voice.bin` goes back to it.

## The third run: LibriTTS (2026-12-24, not in the game yet)

`run3` starts from `run2-final.pt` and adds 21.5 hours from 105 LibriTTS readers (all planned in GA) to VCTK's 62 speakers: 33.8 hours to train on, half of each batch from each set. It ran 30 minutes of the acoustic stage and 5 hours of the joint one, under the 50% cap, with no crashes. The capped processes averaged 7 to 8% of the CPU. The joint stage made 76,049 steps at 4.2 a second.

Held-out error. `Old lines` is the same VCTK set as the second run's table; `Books` is LibriTTS lines, whose readers the second voice never heard:

| Voice | Old lines: acoustic | Vocoder | Both | Books: both |
|---|---|---|---|---|
| Second (run2) | 0.679 | 0.168 | 0.673 | 1.079 |
| Third (run3) | 0.664 | 0.167 | 0.662 | 0.662 |

The old lines' score was at 0.662 about two hours into the joint stage and stayed there, so more hours of the same training won't help.

Both voices through the game's own `speak()`, 18 characters, words Whisper base.en got wrong:

| Lines | Characters | Second voice | Third voice |
|---|---|---|---|
| 12 short game lines each | 10 American | 12.4% | 10.5% |
| | 8 British | 12.5% | 12.2% |
| 6 long sentences each | 10 American | 3.2% | 2.5% |
| | 8 British | 2.5% | 1.6% |

On the short lines that's 1.2 points better a character, with a 95% range from 2.7 better to 0.3 worse, so it may be chance.

Blind test against the second voice, one listener (David), 24 pairs from two American speakers (`run3/say/blind`, `say.py --against`): 19 the same, 3 for the third voice, 2 for the second. He can't hear the difference on game lines. A British set of 12 pairs (`run3/say-uk/blind`) hasn't been heard.

The game still has the second voice. The third's file for the game is `voice-run3-game.bin`, outside the repo, made with `cast.mjs <pack dir> <out file>`; copying it over `client/shared/sibyl/voice.bin` puts it in.
