# ORACLE: what's lost between words

Status: the word gap built (`TUNING.juncture`, every voice, 2026-12-20); the article "a" built (`TUNING.resyl` and `TUNING.hardSchwa`, 2026-12-20); the word-error bench built (`tools/voice-fit/wer-render.mjs` and `wer-local.py`); the rest measured and left.

This is the fourth look at ORACLE, after [oracle-naturalness.md](oracle-naturalness.md), [oracle-next.md](oracle-next.md) and [oracle-buzz-and-tune.md](oracle-buzz-and-tune.md). The first three fitted ORACLE to David's recording. This one works without it: a cloud session has no recording, no GPU and no Hugging Face, so it measures what it can measure alone, which is how many words Whisper can make out. A voice that swallows words doesn't sound natural, however good its tune is, so this isn't only about intelligibility.

## The bench

`wer-render.mjs` says the 200-line gate set ([ddsp/gate-set.json](../../tools/voice-fit/ddsp/gate-set.json)) through the real worklet, with the formant, source and consonant controllers loaded as the game loads them, in any voice: the fitted one, a name's rolled voice, or a voice file. `wer-local.py` scores it with Whisper base.en through sherpa-onnx's ONNX export, which needs only `pip install numpy sherpa-onnx` and fetches its model from GitHub. `compare` pairs two runs line by line and gives the change with a 95% interval, as [gate.py](../../tools/voice-fit/ddsp/gate.py) does. `TUNE='{"knob":value}'` lays a setting over the engine's `TUNING` for an A/B without editing the engine.

It agrees with `gate.py`: the fitted voice scored 55.5% here and 54% there.

Use the full-precision model. The int8 one scored the rolled voices about 3 points worse and eSpeak the same, so it counts the synthesis against itself. A run of three voices takes about four minutes on four cores.

## Where ORACLE stood

Word error on the gate set (full precision), before this change:

| Voice | Word error |
|---|---|
| The fitted voice (David) | 52.4% |
| Nigel (rolled, 105 Hz) | 31.1% |
| Marguerite (rolled, 191 Hz) | 32.8% |
| Hank (rolled, 255 Hz) | 33.3% |
| eSpeak NG, `en-us` | 21.1% |
| eSpeak NG, `en-us+klatt` | 19.1% |

eSpeak is no model for how ORACLE should sound: it's flat and buzzy. But at the same length (505 seconds over the 200 lines against 506 to 546 for ORACLE's) Whisper made out a third more of its words, so ORACLE was losing something segmental. Turning the voices' character off (ring, growl, drive, breath, jitter) changed nothing, and taking out the human variation (`natural` 0) or the controllers made it worse by 7 points, so it wasn't those.

The words it lost pointed at the joins between words: "a" was heard as "the" 38 times over three voices, and "stuffed chair" as "stuff cares".

## The word gap (built)

Every word boundary is a 40 ms juncture (`_` in `PH`, about 30 ms at a rolled voice's speed). After a vowel, nasal, liquid or glide it holds that sound, which item 6a of [oracle-buzz-and-tune.md](oracle-buzz-and-tune.md) built. After an obstruent it relaxed the voice to 0.45 with the hiss off and the tract at the consonant's locus. That's a short vowel: "stuffed chair" came out as [stʌf ə tʃɛɚ], and "days a" as [deɪz ð ə], a voiced dental murmur Whisper took for "the". Real speech has no vowel there.

Now (`TUNING.juncture`, 0 for the old behaviour) the gap after an obstruent holds that obstruent too: a fricative's tail, a voiceless stop's silence, and a voiced stop's release letting go of the voice. Nothing about timing changes, so `estimateDuration`, the broadcast holds and every rhythm measure stay where they were.

| Voice | Before | After |
|---|---|---|
| The fitted voice | 52.4% | 41.1% |
| Nigel | 31.1% | 28.1% |
| Marguerite | 32.8% | 29.1% |
| Hank | 33.3% | 29.6% |
| Dolores (a fourth, checked after) | 33.3% | 29.3% |

Over the first four together that's 5.4 points fewer errors, 95% interval 3.9 to 6.9. It also moves the voice toward David on the one measure of his this could check: over Part 3 the fitted voice was voiced for 93.4 seconds and is now voiced for 88.8 (`measure-flow.mjs`'s tracker; his recording measured 74.3).

A flap is a stop in `PH`, so a word-final flap ("get it") lets go of the voice at the gap too. Keeping the old voice there, or holding the flap's dip through the gap, both read about half a point worse (+0.5, -0.0 to +1.1), so flaps are treated like the other stops.

`fitted-smoke`'s snapshot was re-taken. The pitch tracks are identical with the change and without it (only `av`, `ah` and `af` differ), but the snapshot's median pitch is taken over voiced frames, and the gaps that are no longer voiced had been some of them: "It's cold out there, isn't it?" now measures 97.6 Hz where it measured 93.4. The A/B, old then new, six lines each in the fitted voice, Nigel and Marguerite, was rendered with the bench as `oracle-juncture-ab.wav`.

## The article "a" (built)

After the word gap, "a" was still the word ORACLE lost most: Whisper got it right 114 times out of 252 over the four voices. Where it went wrong depended on what came before it:

| Before "a" | Right | Heard as "the" | Dropped | eSpeak right |
|---|---|---|---|---|
| A line or sentence start (76) | 28 | 8 | 22 | 10 of 19 |
| A nasal (32) | 8 | 16 | 6 | 6 of 8 |
| A fricative (60) | 27 | 13 | 9 | 9 of 15 |
| A stop (60) | 39 | 3 | 0 | 14 of 15 |

Two things did it.

- **The word gap before a vowel.** After a consonant the gap held that consonant for its 30 ms, so "in a" was said with a long /n/, [ɪn nə]. That's how "in the" is said in connected speech, with the /ð/ assimilated to the /n/, and it's what Whisper heard. A word that starts on a vowel takes the consonant before it as its onset ("i-na", "wa-za"), and real speech has no gap there. `TUNING.resyl` scales that gap, between a nasal, fricative, stop, liquid or glide and a vowel-initial word, and it's 0 now. Cutting it to a quarter got most of the gain; taking it out only after nasals got none, since the fricatives were the larger share.
- **The catch on a line-initial "a".** The hard onset starts a vowel-initial word at a phrase start with a glottal catch and about 40 ms of creak. On a 45 ms schwa that's the whole vowel, and Whisper dropped it. `TUNING.hardSchwa` scales the catch on a lone unstressed schwa (the article; "and", "about" and the rest keep theirs, which `worklet-smoke` checks on "And it was over."), and it's 0 now. Halving it (0.4) did nothing.

| | Pooled word error, four voices | "a" right, of 252 |
|---|---|---|
| After the word gap | 32.0% | 114 |
| `resyl` 0 | -1.35 (-2.43 to -0.34) | 148 |
| `resyl` 0.25 and `hardSchwa` 0 | -1.71 (-2.84 to -0.62) | 148 |
| `resyl` 0 and `hardSchwa` 0 (built) | -1.62 (-2.73 to -0.59) | 158 |

As built, "a" after a nasal is right 21 times of 32, after a fricative 39 of 60, and at a line start 37 of 76. The voices scored 40.5% (fitted), 26.7% (Nigel), 26.8% (Marguerite) and 27.5% (Hank).

`resyl` changes timing, unlike the word gap: each such juncture is about 30 ms shorter. `estimateDuration` and the scheduler share `segmentDuration`, so the broadcast holds stay in step. `fitted-smoke`'s snapshot was re-taken for "It's cold out there, isn't it?", 58 ms shorter with two gaps fewer: its median pitch moved to 94.5 Hz from 97.6, since the question's rise is now more of its voiced frames. The A/B, old then new, six lines with "a" in them in the fitted voice, Nigel and Marguerite, was rendered as `oracle-article-ab.wav`.

## Measured and left

Each is the change in word error over Nigel, Marguerite and Hank against the build before it, with its 95% interval. The first nine rows were run on the int8 model, the rest on full precision.

| Setting | Change | Left because |
|---|---|---|
| `hardOnset` 0 | -0.1 (-1.4 to +1.2) | No effect |
| `vvCoart` 0 | +0.1 (-0.9 to +1.2) | No effect |
| `undershoot` 0 | +0.9 (-0.6 to +2.5) | No effect |
| `presenceDb` 6 | +0.1 (-1.0 to +1.2) | No effect |
| `dhVoice` 0.15 | -0.7 (-1.6 to +0.3) | No effect |
| ring, growl, drive and breath off | -0.2 (-1.6 to +1.3) | No effect |
| `natural` 0 | +7.0 (+5.0 to +8.9) | The human variation helps |
| speed 1.3 (rolled 1.45 to 1.75) | -3.6 (-5.3 to -1.7) | Slower is clearer, but the pace was fitted to VCTK's readers |
| The controllers off | +6.7 (+4.4 to +8.8) | They help |
| `lenite` 0 | -2.1 (-3.5 to -0.7) | Split below |
| Its cross-word flap off ("get it" with a /t/) | -1.5 (-2.2 to -0.8), and -0.9 after the word gap | David voices a fifth of his /t/ this way. Taking the gap out after the flap gained nothing (+0.2), so it's the flap Whisper doesn't like |
| Its flap as a tap off (a stop's closure) | -1.2 (-2.1 to -0.4) | Fitted to David's voicing breaks |
| Its /h/, /ð/, /v/ or linking off | -0.3 to +0.3 | No effect |
| `jhVoice` 1 and `vbar` 1 | +0.6 (-0.1 to +1.4) | No effect |
| `stressLen` 1.2 | +1.1 (-0.2 to +2.6) | No effect |
| `finalTaper` 1 | +0.6 (-0.7 to +2.0) | No effect |
| `vcTrans` 1 | +1.4 (+0.6 to +2.3) | Worse; 0.6 stays |
| `nasalMurmur` 1 | 0.0 (-0.8 to +0.9) | No effect |
| `aspiration` 1.3 | -0.2 (-0.7 to +0.4) | No effect |
| `friction` 1.3, `sibilance` 1.2 | 0.0 (-0.6 to +0.7) | No effect |

The knobs earlier sessions tuned against Whisper (`burstVel`, `shLevel`, `nasalMurmur` and the rest) sit where it wants them. The two flap rules cost words and were kept, since they were fitted to David's voicing and a recogniser isn't the judge of that.

On the fitted voice alone (int8, before the word gap), its own `durs` cost 9 points: with them gone it scored 46.1% to 55.5%, and with only its vowel factors gone (0.70 to 0.86 of each vowel's inherent length) 47.7%. Those factors were fitted to David's timing ([oracle-buzz-and-tune.md](oracle-buzz-and-tune.md), 6b), so they stay, but they're most of why the fitted voice reads 12 points worse than the rolled ones.

## What's still lost

After the word gap and the article the rolled voices sit near 27% to eSpeak's 19 to 21%. By word and by sound, against eSpeak on the same lines:

- **"a"** is missed 37% of the time to eSpeak's 25%, down from 54%. Most of what's left is at a line start, where it's still dropped 12 times of 76 or heard as "the" 10 times.
- **Words with /dʒ/, and words starting with /ʃ/**, are missed about twice as often as eSpeak's (37% to 15%, and 32% to 10%). Looked at and paused on 2026-12-20, with these findings:
  - The spectra aren't it. ORACLE's /ʃ/ and /dʒ/ peak at 2.7 to 3.8 kHz with a centroid near 4 kHz, as eSpeak's do, and /s/ sits near 6 kHz.
  - Many "/ʃ/ word" misses are the word-final /p/: "ship" as "sick", "shape" as "shake", "shipped" as "shook". A labial's F2 barely moves after a front vowel, so its burst carries it, and it's weak (about 0.03 of `af` against 0.05 for /k/ or /t/). Raising `burstLab` to 3 made /p/ worse (+0.24 pooled).
  - A word-final /dʒ/ is heard as a nasal or "t-s": "luggage" as "login", "hinge" as "hint", "age" as "dates". Two causes found. `jhRun` asks only that the sound before be voiced, so a final /dʒ/ after a vowel gets `jhVoice` (4.2 × VFRIC) under its hiss; requiring a voiced sound after too changed little (-0.09, /dʒ/ missed 37% to 33%). And the frication of every voiced affricate runs through `murmur`, voicing a closed tract with F1 only, which is a nasal's sound. eSpeak's final /dʒ/ is a silent closure, then about 100 ms of plain hiss.
  - A line-initial /dʒ/ ("jammed" as "meant", "bent", "planned", "dead") gets a 50 ms voice bar before its release. English seldom voices the closure of /b d g dʒ/ after a pause or a voiceless sound.
  - Louder /dʒ/ hiss (×1.6) did nothing, and the consonant controller isn't the cause: off, or with its `af` factor off, it read +0.5 and +0.7, both within noise.
  - Not yet measured when paused: no closure voicing after a pause or a voiceless sound, and no murmur under a /dʒ/ that isn't between voiced sounds.
- **"it", "at", "that" and "with"**, mostly before a consonant. A glottal /t/ there wasn't it: turning `glottalT` off changed nothing (-0.4, -1.4 to +0.6, int8, before the word gap).

## Papers and tools

- Radford, A. et al. (2022). Robust speech recognition via large-scale weak supervision (Whisper). The base.en model through sherpa-onnx's export ([k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), Apache 2.0).
- eSpeak NG ([espeak-ng/espeak-ng](https://github.com/espeak-ng/espeak-ng), GPL-3.0), run as a reference only. Nothing of it is in the game.
