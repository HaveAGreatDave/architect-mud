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
