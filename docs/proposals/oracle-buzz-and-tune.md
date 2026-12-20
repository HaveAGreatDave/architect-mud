# ORACLE: the buzz and the tune

Status: items 1, 2, 3, 4a, 5, 6a, 6c, 7, 8, 9a and 9b built, 4 and 6 measured and left (mixed excitation, the polyBLAMP pulse, the fitted voice's timbre, running-speech voicing, secondary stress and the rhythm rule, 2026-11-28); the rest is design. Item 1's measurement moved the buzz from where Part 1 first put it: it's 1 to 4 kHz, not above 4.

This is the third look at ORACLE, after [oracle-naturalness.md](oracle-naturalness.md) (ten items, all built) and [oracle-next.md](oracle-next.md) (built but for the second reader), with the controllers of [oracle-neural.md](oracle-neural.md) and [oracle-teacher.md](oracle-teacher.md) on top. Those two surveys took most of what the rule-based literature offers on segments, durations and phrasing. What's left splits two ways: the buzz, which is the source, and the tune, which is how F0 moves. Both stay inside a formant synthesizer.

## Where ORACLE stands

ORACLE already has more of Klatt's system than any open-source formant synth: an LF source per cycle with Rd, jitter, shimmer, creak, F1 following the glottis, tracheal pairs, a nasal pair, locus equations, vowels that drift, Klatt's duration rules with their minimums, given/new deaccenting, compounds, list and tag tunes, a fitted voice, and three VCTK-trained controllers. Whisper's word error on the 200-line gate set is 54% with the controllers and 68% without.

Be clear what the target is. No formant synth has passed for a person, DECtalk included. The goal that's reachable is a voice that's smooth, unbuzzy and plainly meant: nobody notices the synthesis until they listen for it.

## Part 1: the buzz

"Buzz" in formant and LPC speech has a known cause: the source is too periodic and too sharp, above all in the top half of the spectrum. A real voice above about 3 kHz is half air, and what harmonics there are wander in phase from period to period. A synthetic pulse puts a clean comb up there, every harmonic peaking at the same instant every period.

ORACLE's own measurements say the same thing:

- CPP, how periodic the voice is, sits 2.5 dB over David's (23.5 against 21.0) and nothing in the source moved it the right way ([oracle-next.md](oracle-next.md), item 8).
- The DDSP channel filter came out 10 to 15 dB up above 5 kHz: the recording has breath there that the worklet doesn't ([oracle-neural.md](oracle-neural.md), first cut).
- To make up the brightness, the voiced path gets pre-emphasis (`emph` 0.88) on a pulse that's already the flow derivative, and then a 16 dB shelf above 2.8 kHz (`hpcDb`). That lifts the periodic comb, not air. The breath above 4.5 kHz on voicing is `hbK` 0.006, which is next to nothing beside it.

So the brightness is right and its texture is wrong: the top of the spectrum is bright with harmonics where a person's is bright with noise.

### 1. Mixed excitation by band (the main item)

MELP (McCree & Barnwell 1995) was designed to cure exactly this in LPC speech, and it's the best-tested fix there is. The excitation is split into bands, and each band gets its own voicing strength: pulses in a voiced band, noise in an unvoiced one, a mix between. The harmonic-plus-noise model (Stylianou 2001) is the simple version: harmonics below a maximum voiced frequency, noise above it. WORLD's band aperiodicity (Morise et al. 2016) is the modern one, and it's why WORLD doesn't buzz.

In the worklet that's a crossover on the source, before the cascade:

- the LF pulse through a lowpass at the maximum voiced frequency (`mvf`), and noise through the matching highpass, pulsed by the glottal flow as aspiration is now;
- `mvf` a new track, around 4 to 5 kHz on a stressed modal vowel, lower on unstressed and phrase-final ones, lower again on breathy voices and in creak, high on a shout;
- the noise band's level set so the band's energy matches the pulse it replaces, so the brightness that `hpcDb` and `emph` were fitted against stays where it is.

Hermes (1991) found the noise only fuses with the voice when it's pulsed in time with the glottal pulses; steady noise above the harmonics is heard as a separate hiss. The worklet already pulses aspiration (`aspPulse`), so the high band should use the same gate, or better, the flow itself rather than an open/closed step.

How we'd know: a harmonics-to-noise ratio in five bands (0 to 1, 1 to 2, 2 to 4, 4 to 6, 6 to 8 kHz), on David's vowels and on a render. Fit the cut-off to his bands the way `fit-source.mjs` fits brightness. After it, try `hpcDb` lower: some of that shelf is making up for air the voice didn't have.

**Built, and the measure moved the target.** `tools/voice-fit/measure-bands.mjs` takes the ratio period against period on Part 3's vowels. Above 4 kHz the fitted voice was already as noisy as David (`hbK`'s breath covers it). The excess was lower down, 5 to 9 dB too periodic from 1 to 4 kHz:

| dB | 0-1 kHz | 1-2 | 2-4 | 4-6 | 6-8 |
|---|---|---|---|---|---|
| David | 15.4 | 6.3 | 4.1 | -1.1 | -1.7 |
| plain pulse | 18.3 | 11.4 | 12.7 | -2.8 | -3.5 |
| `aper` 0.22 at 600 Hz | 16.2 | 6.7 | 3.3 | -3.3 | -3.5 |

So the worklet doesn't use a maximum voiced frequency in the 4 to 5 kHz range. Above `aperHz` (600 Hz) a share `aper` (0.22) of the pulse's power is swapped for noise matched to it over 20 ms, gated by the flow (a quarter while the folds are shut), and scaled by the period's Rd against the line's, so an accent is clearer and a relaxed phrase end airier. It keeps no new track: the share follows `rd`, which the source controller already moves. The long-term spectrum moved less than 0.6 dB in any third octave, so `bright`, `oq` and `hpcDb` keep their fits. `natural 0` and a buzz voice keep the clean comb. The listening A/B is `oracle-buzz-ab.wav` on the Desktop: for eight lines, David, the plain pulse, then the mix.

**The top, settled (2026-11-30).** Measured with the controllers on (`--nets`; without them `formants.mjs` shows F2 gaps of 150 to 250 Hz that the game never plays), every vowel ran 5 to 9 dB hot from 4.5 to 11 kHz in `vowel-envelope.mjs`. It was the breath, not the shelf: `hbK` 0.006 to 0.003 (every voice) brings 4 to 10 kHz within 2 dB of David, takes the 4 to 6 kHz periodicity from -3.2 to -2.4 dB (his -1.1), and the vowel residual from 2.70 to 2.66 dB. `hpcDb` from 16 down to 4 moved only 2.5 to 4 kHz and no vowel's residual, so it stays. The front vowels' hot F3 and the back vowels' weak F4 (item 6's note below) didn't move with `bwF` or `f4K` either: narrowing B3 made /i/ louder. The A/B is `oracle-breath-ab.wav`: David, 0.006, 0.003.

### 2. Pulse dispersion

**Built (2026-11-28), on for every voice at eight sections and 0.8, which David chose by ear over moderate and none.** `measure-crest.mjs` reads the vowels' crest factor, which a spectrum can't see: David 10.4 dB, the voice 11.7, 1.3 dB peakier. The worklet's `disp` first-order allpass sections at `dispA` on the pulse take it to 11.1 dB at six sections and 0.7, and 10.9 at eight and 0.8 (about 1.5 ms of delay at the bottom, under a period), with the band periodicity unmoved. The A/B is `oracle-dispersion-ab.wav`: off, moderate, strong.

MELP's second fix is a fixed allpass, the pulse dispersion filter, that smears each pulse's energy across the period a little, so the excitation stops being a single spike. It was added because mixed excitation alone left some buzz on the voiced bands. In the worklet it's a short allpass chain on the pulse before the cascade (a few first-order sections, or a fixed 50-tap FIR from a triangle pulse as MELP did), with no new track. A cheaper variant in the same spirit: draw a small random phase per period for the harmonics above about 2 kHz. Try the fixed filter first: one A/B, no tuning.

### 3. Aliasing in the pulse (measured)

`lfAt` is sampled at the output rate, and the LF pulse isn't band-limited: its sharp return phase at `te` makes harmonics past Nyquist, which fold back between the real ones. Measured on a steady pulse with the worklet's own code, energy off the harmonics against energy on them:

| voice | 0 to 4 kHz | 4 to 8 kHz | 8 to 20 kHz |
|---|---|---|---|
| floor (a band-limited pulse) | -45 dB | -42 dB | -42 dB |
| 110 Hz, Rd 1, stressed | -43 | -29 | -16 |
| 110 Hz, Rd 0.6, emphatic | -40 | -24 | -13 |
| 220 Hz, Rd 1 | -41 | -29 | -16 |
| 220 Hz, Rd 0.6 | -38 | -24 | -13 |

A period that's a whole number of samples (300 Hz at 48 kHz) folds every alias onto a harmonic, so it measures clean, but its harmonic levels are still wrong. When F0 moves, the aliases move the other way, which is the grit people hear in cheap synths.

This is real but moderate: the cascade's top cut takes most of what's over 8 kHz, and at 4 to 8 kHz it's 13 to 18 dB over the floor, under the voice. It matters most on pressed and emphatic voices, the ones `hpcDb` lifts most. Fix it with a polyBLAMP correction at `te`, the one corner in the pulse's slope (Esqueda, Välimäki & Bilbao 2016), a few lines in `cycle()` and `process()`; or run the source alone at 2x and decimate. Do this before item 1's fit, so the fit isn't learning the aliases.

**Built.** `lfSample` rounds both corners, at `te` and at the period's start (the pulse's slope jumps there too). Modal voices now measure at the floor: -41 dB at 4 to 8 kHz at 110 and 220 Hz, against -29, and 11 dB better above 8 kHz. Pressed voices improved from -24 to -33 dB but aren't clean: with a return phase shorter than a sample, the exponential itself is the aliasing, and only running the source at 2x would take it off.

### 4. Coefficients in steps

**Measured, no change (2026-11-28).** With the update interval a line constant (`coefEvery`), a 75 Hz voice rendered at 16 samples against every sample differs by 41 dB under the signal, and no more near 3 kHz (the update rate, -36 dB) than in the bands beside it (-37 and -35); at its multiples less. Inaudible; the 16-sample update stays.

The cascade's coefficients are set every 16 samples (3 kHz at 48 kHz), and F1's frequency and bandwidth follow the glottis inside each period. Changing a direct-form resonator's coefficients in steps puts small transients into it at the step rate. Not measured. The check is cheap: set `R[0]` every sample (it's the only one that moves inside a period) and A/B a low male voice, where F1 moves most against the period. If it's audible, keep F1 per sample, or move to a coupled-form resonator, which handles a moving frequency better.

### 4a. Timbre against the speaker (built for the fitted voice, 2026-11-28)

After the mix, three tools compared the fitted voice with David's Part 3 vowel by vowel, through the real worklet with the three controllers loaded as the game plays them:

- `vowel-envelope.mjs`: each vowel's average spectrum in sixth octaves, voice minus speaker. Above 2.2 kHz it rippled about ±5 dB in almost every vowel: 5 dB under at 3 kHz, over at 3.8 and 4.8. The voice's F4 sat at a median 3.56 kHz from the phone tables and its F5 at a fixed 4.8, and neither had been fitted to anyone.
- `glottal.mjs`: David's glottal pulse by inverse filtering (IAIF, Alku 1992), against the voice's by the same analysis. It read the voice back at its own setting (Rd 0.43 at `oq` 0.4) and David at Rd 1.45, with a return phase about 2 ms long where the voice's lasts a sample.
- `fit-timbre.mjs` and `fit-piriform.mjs`: grids scored on the pulse, the long-term spectrum, band periodicity and the ripple.

What held up and went into `data/voice/fitted-voice.json`:

- **F4 and F5 fitted.** F4 scaled by 0.92 (about 3.27 kHz) and F5 at 4.2 kHz with a 300 Hz bandwidth, new voice settings `f4K`, `f5Hz`, `f5Bw` (stock voices keep 1, 4800 and 400). The ripple from 2.2 to 6.4 kHz went from 3.17 to 1.32 dB, the 3 kHz hole from -5.4 to -2.5.
- **`oq` 0.4 to 0.55.** It won on spectrum and periodicity together (2.45 against 3.00 on the combined score).

What didn't, and why:

- **The pulse can't be fitted to.** David's recording loses its bass below about 100 Hz (its silences fall 8 dB at 60 to 80 Hz and 21 dB at 20 to 40, where room noise usually rises). That cut takes his first harmonic down, which is why `oq` was first fitted to its floor against H1-H2: the fit matched the mic. It also reshapes an 84 Hz pulse, so the pulse score sat 0.3 to 0.5 from his at every setting, with or without the same cut put on the voice. His Rd of 1.45 is a lower bound on how lax he is, but not a target.
- **Fant's return phase** (the worklet's is about 15 times shorter than Fant's Ra at Rd 1) made the spectrum and the periodicity worse at every `oq` and shelf tried. It was taken out.
- **A piriform zero** (Dang & Honda 1997) at 4 to 5 kHz made the ripple worse alone (3.17 to 3.35 dB) and added nothing once F4 and F5 sat right. Taken out.

**Bandwidths, next.** `formants.mjs` (LPC per frame, the same method on both) found the voice's F2 about 1.5 times as wide as David's and its F3 about 1.8 times, and its F1 near 80 Hz for every vowel where his rises from about 50 at an F1 of 325 to about 110 at 575. `bwF` had been fitted to VCTK's men. `fit-bandwidths.mjs` scores the bandwidths of F2 and F3 and the levels of F2 to F4 against F1, per vowel, and took that score from 2.60 to 1.77 with `bwF` 0.75, 0.8, 1.2, 1, the shelf at 14 dB, and F1's width rising with F1 (`b1A` 55 Hz plus `b1B` 0.1 per Hz over 325; new voice settings, off on stock voices). /eh/'s F3, for one, went from 355 Hz wide to 245 against his 195. A first version scored averaged spectra and saw no difference: an average over many words is smeared by how much a speaker's formants move from word to word, and a voice whose formants move less looks right there with its peaks too wide. Bandwidths have to be read per frame. The A/B is `oracle-bandwidth-ab.wav`.

Left: front vowels' F2 and F3 still stand 5 to 8 dB too high against F1 (/iy/'s F2 is +1 dB to his -7) and back vowels' 4 to 7 too low. No bandwidth or single tilt fixes both: pre-emphasis, the shelf and the presence peak together lift 2 kHz about 9 dB more than 900 Hz, which is what front vowels' F2 and back vowels' F2 differ by, and the back vowels need the lift where the front ones don't. /er/'s F2 and F3 sit 180 Hz apart in the voice against David's 425 and merge into one peak: a target to refit from Part 3, since Part 1's stressed "heard" set them. A new recording with no bass cut would let the pulse be fitted. The DDSP twin still draws F5 at 4.8 kHz and F4 unscaled. The A/B is `oracle-timbre-ab.wav` on the Desktop: David, the voice with the mix, then the refit.

## Part 2: the tune

ORACLE puts the right accents on the right words. What still sounds synthetic is how F0 gets from one to the next.

### 5. Pitch with momentum (the main item)

Every pitch target is reached by `setTargetAtTime`: a first-order approach, which starts at full speed and slows. So at every new target F0 changes direction instantly, with a kink in its slope. The ear hears that as stepping, the "robot" melody: each syllable is placed, not sung. Real F0 can't do it, because the larynx has mass. Its slope is continuous.

The target approximation model (qTA: Prom-on, Xu & Thipakorn 2009; Xu & Prom-on 2014) is the fit for this. Each syllable has a target, a line with a height and a slope (a rising syllable is a target that rises, not a high point), and F0 approaches it as a third-order, critically damped system. Its position, velocity and acceleration carry over from one syllable into the next. That gives four things ORACLE currently does by hand or not at all:

- no kinks, ever;
- a short syllable that can't reach its target falls short, as people do when they speak fast (ORACLE's undershoot for formants, now for pitch);
- the peak of a rise lands after the syllable that rises, carried by momentum into the next one, which is what English does (item 6);
- one number per voice for how sluggish its larynx is (qTA's strength λ), in place of `glide` and the five hand-set time constants in `pitchAt`.

Fujisaki's model was looked at and passed over in [oracle-naturalness.md](oracle-naturalness.md); qTA is easier to bolt on because it keeps ORACLE's targets as they are and only changes how F0 moves between them. The client already has a second-order system for the cats (`client/shared/second-order.js`); the third-order one is the same idea with one more state. Since the worklet back end reads F0 from a 5 ms track, the approach can be run when the track is written, not in `setTargetAtTime`, so the node graph keeps its own path.

How we'd know: count the kinks. Take the second derivative of F0 on voiced frames in a render and in David's lines, and compare how often it spikes. Whisper's error shouldn't move; this is about naturalness, not words.

**Built for the fitted voice (2026-11-28), with the melody.** David heard the voice as monotone, and `measure-melody.mjs` says what that was. Its overall range was if anything wider than his, but the middle half of each line was narrower (2.65 semitones to his 2.95), it held its pitch still more often (17% of frames to 13%) and moved less from frame to frame (0.103 semitones to 0.129). Pooled over Part 3 relative to each line's median, his top 5% reached +4.6 semitones to the voice's +3.3, and the voice's bottom 5% fell to -4.9 to his -3.2: he speaks upward, accents rising off a floor, and the voice spoke downward. What went in:

- `flowPitch` (TUNING or a voice's `pitchFlow`, λ per second; the fitted voice 80, stock voices off): the worklet's f0 track through qTA's third-order approach.
- The fitted voice's `jitter` 0.028 (the slow wander and the per-cycle jitter, which had measured 1.1% to his 1.4%).
- `fit-melody.mjs`: `decl` × 0.8 and the fall after the nucleus halved (`nucFallK`), and `peakK` 1.25, a new voice setting scaling only rises above the line, since `lilt` deepens the falls with the peaks. The base `f0` came down to 81.4 Hz so the line median stays his 85.6.

Now: middle half 2.77 semitones (his 2.95), held still 14% (13%), movement 0.125 (0.129). The A/B is `oracle-melody-ab.wav`.

The same turn refitted the fitted voice's vowel targets to Part 3's running speech (`fit-reduction.mjs`): the citation targets left front F2 up to 250 Hz high and open F1 up to 95 Hz high, and moving each target 80% of the way twice took the score from 25.9 to 3.0. A uniform pull toward /ə/ (Lindblom 1990) was tried first and gained almost nothing. /ao/ is mostly before an r in Part 3 ("corner", "door"), where the r-vowel pairs fitted from Part 2 set it, so it's fitted already. /aw/ was the formant controller lifting its F1 by about 110 Hz (VCTK's /aw/ opens wider); its targets were trimmed until it measured 520 and 1355 Hz to his 515 and 1350.

**R-colour.** /ɝ/'s F3 measured 2110 Hz to David's 1680, 350 wide to his 110, and 8 dB weak: the voice's r had little r in it. The formant controller lifted F3 about 270 Hz (VCTK's speakers are mostly British and drop the r), and every vowel's F3 got the same bandwidth. `TUNING.rhoticF3`: the controller keeps F1 and F2 on /ɝ/ and /r/ and leaves F3 to the rules, and an F3 under 2.1 kHz, which only an r has, rings up to 1.8 times narrower. With the target at 1555 Hz, /ɝ/ measures 1770 and 180 wide, 9 dB under F1 to his 6. Then F1's width was refitted on the new vowels (`b1A` 55 to 65 Hz; per-frame score 1.28 to 1.16). The A/B is `oracle-r-colour-ab.wav`.

**"pool" as "pyool".** Through "pool" F2 climbed from the /p/'s 960 Hz to 1416 and fell into the /l/: a fronted /ʉ/ in the middle, where American English keeps /u/ back before a dark l. Two causes. The `UW|L` pair fitted from Part 2 started at 1231 Hz, the 20% point catching the /p/; `AW|ER`, `UH|R` and `OY|L` had the same fault (1848, 1778 and 1674 Hz starts their vowels can't have) and fell back to the vowel's own start, while `EH|R`, `AO|R`, `AO|L` and `UH|L`, as far off but real r and l colouring, were kept. And the formant controller fronted /u/ another 200 Hz, as VCTK's speakers do; it now leaves a vowel or liquid that uses one of the speaker's own pairs untouched (`own` on the phone list). "pool" now runs 960, 1080, 790 Hz. The same check found the Part 3 vowel refit had moved the plain /ao/ target while measuring /ao/ tokens set by the pairs, so that target went back to Part 1's.

**F2's width rising with F2** (`b2A` 85 Hz plus `b2B` 0.1 per Hz over 1000, the shelf back to 16 dB): David's B2 runs from about 95 Hz in the back vowels to 165 in /i/, the tables' 120-145 for every vowel. Per-frame score 1.32 to 1.14; back vowels' F2 came up 2 to 3 dB toward his. Front vowels' F3 still stands about 6 dB too high against F1: the brightness lifts are shared with the back vowels, which need them. The A/B is `oracle-pool-b2-ab.wav`.

**Front-vowel F3, measured and left (2026-11-28).** Per vowel, F1 to F4 sit within 100 Hz of David's, yet F3 against F1 is 6.4 dB high in /i/, 5.1 in /ɛ/, 4.9 in /ɪ/ and 4.1 in /æ/, with the voice's B3 already wider than his (240 to 320 Hz against 195 to 225). The back vowels' F3 is about right and their F4 3 to 10 dB low. The source controller isn't it (the same with it off). With matching frequencies, an all-pole cascade sets each peak from the bandwidths, and making F3 both weaker and narrower would take a zero, which nothing in these vowels' anatomy gives. F2 doesn't separate the vowels that need it either: /ɛ/ and /u/ both have F2 near 1.4 kHz, and only /ɛ/ is high. A per-vowel spectral correction fitted to one speaker would fix the numbers without a cause, so it's left.

### 6c. Every voice gets the base's gains (2026-11-28)

David asked for the fitted voice's improvements on every character. What is physiology or running speech went to the defaults; each character keeps its own pitch, range, accent size and flutter:

- `TUNING.pitchFlow` 80 for every worklet voice, and `TUNING.glide` 1.5 to 0.7: with the momentum on top, the old slow approach made pitch slow twice over, accents never reached their targets and downstep vanished. At 0.7 the fitted voice's frame-to-frame movement is 0.128 semitones to David's 0.129, and its peaks land at 1.17 of the vowel, his figure.
- F1 and F2 bandwidths rising with their formant are `WK`'s defaults (`b1A` 65, `b1B` 0.1, `b2A` 85, `b2B` 0.1), scaled in the worklet by a voice's `fshift`, and F3's `bwF` is 1.2.
- `TUNING.finalU` 1.5, the unstressed last syllable's lengthening.
- `BASE_VOWELS`, which every GA and Canadian voice mixes in by its `base`, rebuilt from the fitted voice's running-speech vowels at the table's reference (the voice over 0.96).

`contour-smoke`'s comma and downstep checks were rewritten for the new pitch: the comma's ratio of end over own peak compared only the shapes of two falls (0.914 to 0.915) and now compares where they end; downstep is read at each accent's peak, on a line with syllables between the accents, since five accents in a row never reach their targets in anyone. Its three other failures in the working tree come from an uncommitted edit to the Dex Rime preset it speaks with, which made him a selling voice; with Dex Rime as committed it passes. The A/B is `oracle-characters-ab.wav`: eight characters as committed, then with all of this.

### 6b. Rhythm (measured 2026-11-28)

`measure-rhythm.mjs` gives David a VarcoV of 65 and an nPVI-V of 75.5, close to White and Mattys's (2007) English figures, and the voice 45 and 56, which is where syllable-timed languages measure. But by class (`durparts`) the voice's stress contrast is larger than his (stressed over unstressed 1.66 to his 1.47): what's even is the length of vowels within a class, and part of his variation there is DTW boundary noise (8% of his aligned vowels are under 12 ms), so it wasn't chased. One clear difference was: he stretches an unstressed last syllable ("minute.") 1.67 times and a stressed one 1.17 (Turk and Shattuck-Hufnagel 2007), and the voice's one `final` (0.35) gave both about 1.2. A voice's `finalU` now scales the unstressed, unreduced last vowel apart; the fitted voice's is 1.5, which stretches it 1.48 times. `stressLen` was swept too and moved the rhythm measures little while slowing the rate. The A/B is `oracle-endings-ab.wav`.

**Stops, re-measured from the sound (built 2026-11-28).** By the two sides' boundaries, the time between two vowels with one stop in it was 0.76 of David's, and the vowels round it 1.22 to 1.36 times his. Boundaries from an aligner and from a schedule can disagree in just that way, so the stops were measured from the audio on both sides: the longest stretch between the two vowels' middles more than 20 dB under the louder one. That's real. A /p t k/ closure is 81 ms in David and was 48 in the voice, which had spent the time on its vowels (%V 44.6 to his 37.5). And a /b d g/ between voiced sounds hardly dips in David (6 ms under the line) where the voice's voice bar, at 0.035 of full voicing, dropped for 23 ms: a small seam in every one. Now:

- the voice bar is three times as strong between voiced sounds (`TUNING.vbar`, every voice): 5 ms;
- a voice's `closeK` scales a voiceless stop's closure (0.6 of the stop's length at 1). The fitted voice has 1.6 and every vowel's `durs` at 0.85 of what `fit-durations.mjs` gave it, so the time moved from vowels to closures: 77 ms closures, %V 38.7, 5.75 vowels a second to his 6.02, stressed vowels 1.04 times his and nuclei 1.12. Other voices keep their closures (`TUNING.closeK` 1), since a longer one slows a voice set by ear.

VarcoV and nPVI don't move, being ratios within a class. The A/B is `oracle-stops-ab.wav`.

**Word frequency, tested and left (2026-11-30).** The within-class spread (VarcoV 43 to his 65, ΔC 52 to 82 ms) could have been predictability: common words said faster (Bell et al. 2009). Over 304 content words in 62 Part 3 lines, his stressed vowel's log length against the word's log frequency (counted from the library's 444k words), after vowel, syllable count and phrase-final position: r = -0.03, 0.1% of the spread. Not worth a frequency list.

### 6. Where the peak sits (measured 2026-11-28: no change needed)

`measure-peaks.mjs`: with `pitchFlow` on, a prenuclear peak lands a median 107 ms after its vowel starts, 1.08 of the vowel, 58% of them past its end; David's are 100 ms, 1.17 and 53%. Without the momentum they landed late (140 ms, 66%). The rule below stays as written, unbuilt.


A rising accent peaks a third of the way through its vowel (`peakAt` 0.3). In English that's early. Silverman & Pierrehumbert (1990) measured prenuclear peaks in American English: they land late, often past the end of the accented syllable, later still when the syllable is long, and pulled earlier when the next accent or the phrase end is close ("tonal crowding"). Ladd et al. (1999) found the start and end of the rise stay anchored to the segments as the rate changes: the low at the start of the accented syllable, the high near its end. The nuclear accent, followed by a fall, peaks earlier than a prenuclear one.

So: anchor the low to the start of the accented syllable (its onset consonant, which voiced onsets carry); put a prenuclear peak at the end of the vowel or into the next syllable when one or two unstressed syllables follow; pull it back when the next accent is a syllable away or the phrase ends. With item 5 in, most of the lateness comes free from momentum, and this rule only sets where the target sits.

### 6a. Words run together (built 2026-11-28)

David heard "each word cut together". The loudness at word joins wasn't it: between two voiced sounds the voice and David both dip a median 1.4 dB (`measure-joins.mjs`), and the pitch turns sharply less often than his (`measure-flow.mjs`). What differed was voicing: the voice's unbroken voiced stretches had a median of 110 ms against his 150, so it stopped voicing a third more often, and each stop is a seam. By sound (`TUNING.lenite`, 0 is the old behaviour):

- **/h/ between voiced sounds is breathy voice** [ɦ] ("ahead", "his head"; Pierrehumbert and Talkin 1992), unless stressed. The voice broke voicing on 96% of /h/ against David's 48%; now 56%.
- **The flap is a tap**, voiced through a dip, not a stop's closure: 50% to 28%, his 20%. And **a final /t d/ flaps before a vowel-initial word** whatever its stress ("get it", "at all"; Kahn 1976), where the rule had been inside words only. A flap from /t/ is `DT`, which sounds as `DX` but keeps a little of the vowel's shortening ("beat again" against "bead again"; Fox and Terbeek 1977).
- **/ð/ after a voiced sound** keeps the tract open with half the hiss: 41% to 32%, his 27%.
- **A word ending in a sonorant links**: its juncture holds the sound and changes nothing. Since 2026-12-20 a word ending in an obstruent holds that too, where the juncture had voiced a short vowel ([oracle-clarity.md](oracle-clarity.md)).
- **The glottal catch** on a vowel-initial word mid-phrase is creak with the voice running on, no closure. It broke voicing at every accented one (24 of 24); David breaks 29% of all mid-phrase vowel onsets.

Later the same day (after items 9b and 10): a /dʒ/ between voiced sounds ("engine", "soldiers", and "did you", which yod coalescence already turned to "didja") voices through, its closure at `TUNING.vbar` and the voicing under its hiss at `TUNING.jhVoice` 4.2 of VFRIC. David's broke voicing on 29% of them, the voice's on all, now 25%. Counted per second, short voicing gaps are now as common in the voice as in David (4.75 to his 4.65); the median voiced stretch stays 120 ms to his 150 because the voice voices more in all (85.8 s over Part 3 to his 74.3). The /ð/ gaps (53 per 100 to his 19) don't move with its voicing (`TUNING.dhVoice`, 0.32 to 0.6): they sit after a voiceless sound ("at the"), where the gap's middle falls in the /ð/.

Voiced stretches went from 110 to 120 ms. Vowel onsets after a sonorant still break more than his (48% against 10%), and it isn't anything at the join: every track is smooth through it, and setting the engine's `natural` to 0 brings it to 14%. The likeliest cause is the per-syllable change in voice quality (`tense`), which reshapes the pulse fast enough to lose the pitch tracker. Not settled.

### 7. Secondary stress is thrown away (built 2026-11-28)

**Built**, with item 8 and two more stress faults found on the way. `measure-stress.mjs` scores each syllable on length, pitch and loudness and finds the voice realises the stress it's given (103 of 104 words in Part 3 strongest on the dictionary's vowel), so a wrong stress was always a wrong input. The inputs fixed:

- the lexicon's secondary stress is kept as `~`: full length, a little louder and pressed, no pitch accent (`TUNING.secondary`);
- a deaccented word (said before in the line, or a compound's second part) turns its `*` into `~` instead of dropping it, so it keeps where its stress is;
- a word with two primaries in the lexicon (initialisms, the -teens, "outside", "downstairs", 162 words of the game's text) keeps the last and demotes the others;
- **an initialism in capitals was shouted on its first letter**: a capital word is emphasis, and emphasis promoted the first primary, so "TV" was "T! v". Five letters or fewer with no vowel letter, or a syllable per letter, is now read as letters;
- noun/verb pairs take the verb before an object ("record the show", "they protest the cuts"), where they had needed a cue word before them; twelve pairs added.

The old text of this item follows.

`cmuLook` turns a primary stress digit into `*` and drops the secondary: "conversation", "understand" and "afternoon" have a first syllable that's treated as unstressed. It keeps its full vowel, but gets the unstressed duration and none of the loudness or tension of a stressed one. Klatt's duration rules (1979) count a secondary-stressed vowel as stressed, and the next item needs it as a landing site. Keep the digit as its own mark, give it the stressed duration and a weak, unaccented effort, and let `guessStress` set one on long words the lexicon lacks.

### 8. The rhythm rule

**Built** (`placeAccents` step 5): "thir**teen**" but "**thir**teen **men**", "out**side**" but "**out**side **work**", "T**V**" but "**T**V **show**". Never the nucleus, never across a break.

English moves a stress back to avoid two accents in a row (Liberman & Prince 1977; Hayes 1984): "thir*teen*" but "*thir*teen *men*", "Japa*nese*" but "*Ja*panese *food*", "after*noon*" but "*af*ternoon *tea*". A voice that doesn't do it puts two accents side by side and sounds as if it were reading a word list. The rule: when a word's last primary stress is followed directly by an accented word in the same phrase, and the word has a secondary stress earlier, move the accent to the secondary. It's a pass in `placeAccents` once item 7 is in.

### 9. More tunes, chosen by meaning

ORACLE's shapes are a plain peak, a scoop (L+H*) rolled at random on performing voices, a low nucleus in questions, and a boundary as one multiplier on the last vowel. A ToBI reading of English (Silverman et al. 1992) names a few more that matter, each for a reason ORACLE can see in the text:

- **Contrast takes L+H*.** After "not", "but", "instead", "only", "even", or a word in caps, the scoop says "this one, not that one". Today the scoop is random; the contrast rule is where it belongs. **Built 2026-11-28** (`TUNING.contrast`, every voice): `placeAccents` marks the first accented content word after "not", "but", "instead", "rather", "only", "even", "than" or "versus" in the same phrase with `%` before its stress. "Or" isn't one, since "tea or coffee?" offers a choice. A prenuclear one scoops to a high 40% over a plain accent's; a falling nucleus dips over its onset, peaks a sixth of the way into the vowel and falls from 60%. "Not COFfee" now runs 80, 85, 102 and down to 93 Hz where it fell 106 to 77; "only MARtha" dips to 74 and climbs into its next syllable. There's no recording of David saying contrasts, so this is set from the literature, not fitted. The A/B is `oracle-contrast-ab.wav`, each line off then on.
- **Continuation is L-H%, a dip then a rise**, not a hold a few percent up. Commas, `_C`, rise from below, so "When it rains, the street floods" sounds unfinished in the right way.
- **A plateau before the end of a list item** (H-L%) for the items read as a list rather than asked. **Built 2026-11-28** (`TUNING.listFlat`, every voice). In "She bought apples, pears, plums and a bag of grapes" David's items sat level on his median (+0.5 to +0.1, +0.1 to +0.2, -0.1 to 0.0 semitones), where the voice, which hadn't found the list, rose on each as a continuation (+4.1, +5.7, +2.0) and it sounded like questions. A list item is now its own nucleus kind, `list`: an accent 0.3 of a prenuclear peak (`TUNING.listPeak`) held level to its comma, with no boundary rise. Pears and plums now read +1.7 to -0.4 and +0.4 to -1.2, and the line's median 84 Hz to his 88. The list rule found it too: after the "and" it now skips articles and "of" when it counts ("and a bag of grapes" is three, five words failed it), it takes a comma before the "and" when the items are short ("apples, pears, and grapes"), and a last item has at most three words, so "the door was open, and the lights were off" stays two clauses. `worklet-smoke` checks both ways. The A/B is `oracle-lists-ab.wav`.
- **Downstepped nuclear (!H*)** for a statement that confirms what was said before, which `_given` can tell.

None of these need new tracks: they're entries in `ACC` and choices in `pitchAt`.

**Measured and partly built (2026-11-28).** `measure-boundary.mjs` reads the last vowel before each break at 10 to 90% against the line's median. David's comma vowels rose to +2.8 semitones and held +2.4 at 90%; the voice's rose to +2.9 and fell to -0.3, the half-fall `AC.half` reached in full once `glide` was faster. A comma's nucleus now holds its peak (`TUNING.contHold`). His three yes/no questions ended at +1.8; the voice's ended at -1.2, because the terminal rise was set 180 ms before the voice stopped and the last vowel's own pitch events came later and overrode it. The rise now waits until 40% into the last vowel, and the low accent before it is half as deep (`TUNING.qLow` 0.5), since his started over his median. Now comma +1.5, +1.9, +3.2 to his +1.5, +1.9, +2.8, and the question ends at +3.2. Left: a full stop's last vowel starts and ends lower than his (-4.0 and -4.8 to -0.7 and -2.2), and creak isn't why. The A/B is `oracle-commas-questions-ab.wav`.

David still heard no rise in the questions, and the trace showed why: the measure's "end" had reached past the vowel. Through "Is the shop still OPen?" the voice fell across the stressed OW to -3.1 semitones and rose only on the final /n/ and the silence after. His rose on the stressed syllable of the last word ("PEPper?" already +4.3, "SUNdays?" +1.0 to +2.1). So a yes/no question's nucleus is now a rising accent (`TUNING.qRise`, 0 for the old L*), reached at once from where the pitch is (as a scoop, a short vowel spent itself on the drop), and the terminal rise starts 30% into the nucleus and runs to the end as one movement, the syllables after the nucleus leaving the pitch to it. It ends at least a semitone over the nucleus, whose boundary tone lifts it too. "open?" now climbs steadily from OW to +2.5, "pepper?" from -3.6 to +4.0, "night?" from -0.5 to +3.1. The A/B is `oracle-questions-ab.wav`.

The full stop: David's last vowel started at -0.7 semitones and fell to -2.2; the voice's started at -4.0, rose to -0.9 and fell to -4.8, a rise-fall where he has a fall. The nucleus began its approach at its own vowel, from the sag of the unaccented syllables before it. It now starts 50 ms before the vowel, over the consonant (`TUNING.nucLead`, every voice), and the fitted voice's statement target is 6% higher (`termK` 1.06): -0.7, -0.7, -1.4, -2.7, -3.5, -3.7. The depth of the nuclear fall made no difference; what's left of the deep ending is the phrase's declination, the full stop's boundary tone and creak, a semitone or less each. `worklet-smoke`'s low-F1 check now allows a whole harmonic spacing, since a peak on either harmonic beside F1 is F1 in place and the pitch change moved it to the other one. The A/B is `oracle-statements-ab.wav`.

### 9a. Consonants against the speaker (built 2026-11-28)

`measure-consonants.mjs` reads each fricative's middle and each stop's release for where its noise sits (centre of gravity, 500 Hz to 11 kHz) and how loud it is against the vowel beside it. The weak fricatives were far too quiet (/f/ 8.1 dB under David, /θ/ 5.4, /s/ 3.5), /v/ and /ð/ centred at 4.1 and 3.6 kHz where his sit near 1.9 (his are mostly voice), and every stop release was 3.5 to 4.5 dB under his, the vowel ramping in after the release. Now, for every voice: `PH`'s `ng` for /s f θ/ raised by those amounts; /ð/ voiced at 0.32 with half its hiss in any context but straight after a pause, /v/ at 0.18 with three quarters of its hiss between voiced sounds; and a vowel after a released stop attacks in 4 ms, not 12 (`TUNING.attack`). Every consonant is now within 2.4 dB of him, /v/ at 1663 Hz to his 1856 and /ð/ at 1882 to his 1930. The A/B is `oracle-consonants-ab.wav`.

### 9b. Where the pitch moves, and how a statement ends (built 2026-11-28)

Item 6a left vowel onsets after a sonorant breaking voicing more than David's (48% against 10%). Re-measured on today's build, they don't: the first quarter of a vowel reads unvoiced 10% of the time against his 18%. What's left is the open vowels (/ɑ æ aʊ/), unvoiced at their middle 16% against his 9%; with the pitch held still they read 3%, so it's the tracker losing a moving pitch on a strong high F1 more than anything heard. That led to where the pitch moves.

- **The voice moved its pitch inside the vowel, David over the consonant.** In the middle of a vowel the voice's pitch moved 0.20 semitones a frame against his 0.15, and on consonants 0.16 against his 0.21; after a sonorant his vowel starts on its target, the voice's 0.75 semitones above it and slid down (`measure-micro.mjs`). In target approximation (Xu and Prom-on) the approach runs over the whole syllable, onset included, where ORACLE started each one at the vowel. Now each syllable's target is set from the start of the consonant before its vowel, up to 80 ms, never over a pause and never from a vowel (`TUNING.onsetLead`, every voice). Consonants went to 0.197 a frame, and the slide after a sonorant from 0.75 to 0.40 semitones. The rest is the lag of the approach itself, and a faster `glide` took it no further.
- **The bump after a consonant was smoothed away.** Microprosody was in, but as a 15 ms bump inside `flowPitch`'s smoothing, which took it to nothing. David's vowels start 0.75 semitones over their middle after a voiceless consonant and 0.38 after a voiced obstruent (his rise too, where Hombert's fall). On the worklet the bump is now laid on the pitch track after the smoothing, 1.4 and 0.7 semitones falling back over 40 ms (`TUNING.microPost`, `microVl`, `microVd`, `microTau`); through the tracker that reads 0.41 and 0.33.
- **A statement ended 1.4 semitones deeper than David** (-3.6 under the line's median to his -2.2, `measure-boundary.mjs`). Two targets meet at the end, the last target (`termK`) and the creak's drop to 0.7 of the voice's F0, and the lower one wins, so neither moved it alone. The creak's drop is now scaled per voice (`creakDrop`); the fitted voice has `termK` 1.22 and `creakDrop` 0.25 and ends at -2.4. Questions and commas don't change.

The whole line's melody is where it was (range 5.75 semitones to his 5.72). `contour-smoke.mjs` reads an accent's valley from the vowel before it and its height past the bump, since both now sit outside where it looked. The A/B is `oracle-pitch-ab.wav`.

### 10. Stress that isn't pitch

Sluijter & van Heuven (1996) showed that in Dutch and English a stressed syllable is marked by its spectral balance (more energy above 500 Hz) more than its overall loudness. ORACLE already does this the right way on the worklet: stress presses the folds (`tense` lowers Rd) and the tilt follows. Leave it, and use it for item 7: a secondary stress gets a little of the press and none of the pitch.

**Stress inside a word was overdone (built 2026-11-28).** For each word of two or more vowels, the stressed vowel against the mean of the others (`out/stresscues.mjs`, from `measure-stress.mjs`): David's was ×1.33 as long, 0.23 semitones higher and 2.7 dB louder; the voice's ×1.68, 1.57 and 4.7, so every word sounded read off a card. Across the line, accented vowels over unaccented were the same in both (4.4 and 4.3 dB): David keeps a stressed word's other syllables up and lets the small words carry the contrast, where the voice dropped both alike. Now:

- an unstressed vowel inside a word that has a stress is spared `TUNING.wordUnst` (3.5) dB of a voice's `unaccDb`, so it sits 1.1 dB under the stress, and the fitted voice's `unaccDb` went from 3.4 to 4.6 so the small words keep the line's contrast (`inWordUnstressed`);
- the syllable after a stress in its own word takes 1.3 of the accent's rise (`TUNING.wordPeak`): the peak arrives late and carries on, where it had sagged at once;
- a voice's `stressLen` multiplies `TUNING.stressLen` (it had been read only from the mood); the fitted voice's is 0.7. At 0.45 the length ratio reached 1.45, but the rhythm evened (VarcoV 45 to 41.7, his 65), so it was backed off.

In-word: ×1.53, +0.40 semitones, +2.6 dB; the line's contrast 4.4 dB. Where measure-stress hears a word's strongest syllable off the dictionary's went from 5% to 17% (his 27%, some of it alignment noise). The A/B is `oracle-word-stress-ab.wav`.

## Rhythm and voicing (2026-12-18)

Measured on Part 3, re-aligned with MFA (the setup is in oracle-teacher.md) as well as the old DTW alignment.

**Rhythm.** The old figure, VarcoV 65 against the voice's 43, was mostly alignment noise. Taking the two alignments' covariance as the true variance, David's VarcoV is about 51. After a regression on stress, accent, position and neighbours, his vowel lengths still vary ±23% where the voice's varied ±10%, and that spread has three parts: each phrase's pace (±10%), each word (±8%), and syllables in one word trading time with each other (±19%, neighbours correlated -0.36). His stressed vowel also shortens in a longer word (0.73 of a one-syllable word's; the voice's 0.91). Two rules:

- `polyStress` (TUNING 0; the fitted voice 0.3) shortens a primary-stressed vowel per further syllable in its word. Its ratio against David went from 0.87 to 1.04.
- `durVary` (TUNING 0; the fitted voice 1) is `durVaryShape`: the three parts above, hashed off the phrase's phones so a line says the same every time, mean-corrected so the pace doesn't move. At 1.5 the spread matched his (±23.6%) but David heard it as loose, so the voice has 1.0. VarcoV is now 44.7, and `estimateDuration` still matches the schedule (median 1.013).

**Voicing.** The voice broke voicing in more places than David did (29 unvoiced runs per 100 phones to his 23) and for less time (median 60 ms to his 100): each gap was cut in two by voicing where his ran through.

- `vlLead` (0.02 s, every voice): the voice goes off before a voiceless obstruent that follows a vowel or sonorant, as the folds part before the tongue closes. The first third of a stop was voiced on 50% of frames, his 25%; now 23%. Fricatives went from 43% to 17% (his 14%).
- `edgeDevoice` (1, every voice): /v ð z ʒ/ devoice after a voiceless sound or a pause and before a pause; /l r w j m n/ start voiceless after a voiceless consonant in their word, with the breath carried on; /b d g/ lose the voice bar before a voiceless sound; and a word juncture after a voiceless sound no longer raises the voice for a moment. Unvoiced share, David / before / after: /l r/ after a voiceless consonant 41 / 7 / 44, /w j/ 46 / 3 / 41, a voiced fricative after a voiceless sound 81 / 2 / 91, after a pause 71 / 0 / 78, before a pause 95 / 29 / 86, /b d g/ before a voiceless sound 49 / 17 / 41. Nasals moved least (42 / 3 / 14). Runs are now 26 per 100 phones, median 80 ms.

The A/Bs are `oracle-rhythm-ab.wav` and `oracle-voicing-ab.wav`.

**Word class.** David's content-word vowels ran 1.69 times his function words', the voice's 1.52, and the gap covered a content word's unstressed syllables as much as its stressed ones, so `stressLen` was the wrong lever (it barely moved the function words and shortened unstressed syllables further). `wordClass` (TUNING 0; the fitted voice 1.5) lengthens a content word's vowels 6% and shortens a function word's 5% per unit; a content word is one whose phones carry a stress mark (`strongFrom`). At 1.5 it's 1.64, every word class is within 4% of his, VarcoV 48, and the pace 5.75 syllables a second (his 5.86).

**/p/ and /k/.** Voice onset time read the same way on both sides, from the burst (a 15 dB jump over the closure, 2 ms frames) to three voiced frames in a row: David's /p/ 30 ms by MFA and 50 by DTW, /t/ 30 and 40, /k/ 70 in both. The voice's /p/ was 10, because the fit in oracle-next.md item 4 had set its `asp` to 11.1 against /t/'s 53.8 (probably missing his weak labial burst and timing from the vowel). The fitted voice's `cons` now has /p/ at 45 and /k/ at 62: 30, 40 and 60-70 ms.

**Every voice (2026-12-18).** `durVary` 1, `polyStress` 0.3 and `wordClass` 1.5 are TUNING's defaults, so every character has them, as David asked; all three go through `ev`, so a voice at natural 0 stays even. Every character reads 1.3 to 1.4% slower. timing-smoke checks its rules with `durVary` off (each compares two lines, which the variation gives their own pace) and the estimate with it on; worklet-smoke reads its vowel spread and its /z/ buzz with the three off. The A/B is `oracle-characters-rhythm-ab.wav`.

**Measured and left.** The melody's middle spread (2.49 semitones a line to his 2.95) isn't a gap: where the two alignments agree, his vowels' true spread around the line's trend is 1.1 semitones unaccented and 1.3 accented, no more than the voice's, and the rest is the tracker on a real recording. The line-final vowel is 84 ms in the voice and 101 or 68 in him by the two alignments. Vowels after a voiceless consonant measure more unvoiced in him (24-30% of frames to 11%), but the voice counts a stop's aspiration as the stop's and an aligner gives some of it to the vowel, so the VOT above is the like-for-like measure. Nasals after a voiceless sound are 7 tokens in Part 3, mostly a glottalised /t/ across a word.

**Comma endings: not a real gap.** The audit read a comma's last vowel as ending at +4.1 semitones to David's +0.5. Per line, it's seven commas, with two tracker octave errors and several frames with no pitch; the median moves by 2 semitones when one line changes. A knob scaling the comma's boundary tone was tried and taken out. It needs more commas in the corpus before it can be tuned.

## The others, compared

| System | Kind | Its source | Its tune | What to take |
|---|---|---|---|---|
| DECtalk (Klatt 1987, DEC 1984 on) | rule-based formant | Klatt's glottal pulse, KLSYN88's voicing source in later versions | hat-pattern accents with rules for clash and phrase-final | The listening bar for a rule voice. Builds of 4.x circulate; the licence is unclear, so listen, don't copy |
| eSpeak NG | formant, rule-based | Sums of sine harmonics weighted by formant peaks (`wavegen.c`), with a Klatt option | per-clause tunes: head, nucleus, tail | Why it buzzes: a fully periodic additive source with nothing above it. ORACLE's source is already past it |
| Praat KlattGrid | KLSYN88 reference | LF and the Rosenberg pulses, flutter, open-phase bandwidths, noise by tier | none (it's given tracks) | A/B target for the source and cascade; render the same tracks through both |
| klatt-syn (d'Heureuse, JavaScript, MIT) | Klatt 1980 port | impulse or natural glottal source through a cascade | none | A small JS reference for the cascade |
| VocalTractLab, gnuspeech, Pink Trombone | articulatory | a tube or a two-mass model | gestural | Coarticulation from overlapping gestures; already approximated with loci and drift |
| MELP | LPC codec | mixed excitation by band, aperiodic pulses, pulse dispersion | not TTS | Items 1 and 2: it's how LPC stopped buzzing |
| WORLD / STRAIGHT | vocoder | F0, a smooth envelope and band aperiodicity | not TTS | Item 1's aperiodicity bands, and an analysis tool for David's recording |
| qTA / PENTAtrainer | F0 model | none | target approximation | Item 5 |
| Neural TTS (VITS and others) | neural | learned | learned | Out of scope by design; the controllers already borrow what fits |

## Measuring naturalness, not just words

Whisper's word error measures intelligibility, and a voice can be intelligible and robotic. Two cheap additions to the bench:

- **A MOS predictor.** UTMOS (Saeki et al. 2022) is an open network trained to guess listeners' naturalness scores. It was trained on neural and vocoded speech, so its absolute number on a formant voice means little, but A/B on the same lines it should rank a less buzzy render above a buzzier one. Run it offline in `tools/voice-fit`, never in the game.
- **The two measures above:** band HNR against David (item 1) and the kink count (item 5).

The ear is still the judge. Each item gets an A/B file of David, the current voice and the change, as `oracle-prosody-ab.wav` did.

## Order of work

1. The aliasing fix (item 3): small, and it cleans the ground for the fit.
2. Mixed excitation (item 1) with band HNR in `measure-quality.py`, fitted to David. The biggest gain for the buzz.
3. Pulse dispersion (item 2), one A/B on top of item 1.
4. qTA pitch (item 5), with the kink count. The biggest gain for the tune.
5. Secondary stress, then the rhythm rule (items 7 and 8).
6. Peak alignment and the tunes (items 6 and 9), A/B'd on top of qTA.
7. The coefficient check (item 4), whenever someone's in the worklet.

1 to 3 are worklet-only, so `worklet-smoke` and `fitted-smoke` hold them; the twin in `tools/voice-fit/ddsp/twin.py` needs the same changes or the controllers train against the old source, and the parity check will say so. 4 to 6 change every line's pitch, so `contour-smoke`, `accent-smoke` and the fitted voice's snapshot will move and need re-baselining by ear. Add a row to [bibliography.md](../reference/bibliography.md) for each paper as its item is built.

## Papers

- McCree, A. and Barnwell, T. (1995). A mixed excitation LPC vocoder model for low bit rate speech coding. IEEE Transactions on Speech and Audio Processing 3.
- Stylianou, Y. (2001). Applying the harmonic plus noise model in concatenative speech synthesis. IEEE Transactions on Speech and Audio Processing 9.
- Morise, M., Yokomori, F. and Ozawa, K. (2016). WORLD: a vocoder-based high-quality speech synthesis system for real-time applications. IEICE Transactions on Information and Systems E99-D.
- Hermes, D. (1991). Synthesis of breathy vowels: some research methods. Speech Communication 10.
- Esqueda, F., Välimäki, V. and Bilbao, S. (2016). Rounding corners with BLAMP. DAFx-16.
- Prom-on, S., Xu, Y. and Thipakorn, B. (2009). Modeling tone and intonation in Mandarin and English as a process of target approximation. JASA 125.
- Xu, Y. and Prom-on, S. (2014). Toward invariant functional representations of variable surface fundamental frequency contours: synthesizing speech melody via model-based stochastic learning. Speech Communication 57.
- Lehiste, I. and Peterson, G. (1961). Some basic considerations in the analysis of intonation. JASA 33.
- Hombert, J.-M. (1978). Consonant types, vowel quality, and tone. In Fromkin (ed.), Tone: a linguistic survey.
- Silverman, K. and Pierrehumbert, J. (1990). The timing of prenuclear high accents in English. Papers in Laboratory Phonology I.
- Ladd, D. R., Faulkner, D., Faulkner, H. and Schepman, A. (1999). Constant "segmental anchoring" of F0 movements under changes in speech rate. JASA 106.
- Liberman, M. and Prince, A. (1977). On stress and linguistic rhythm. Linguistic Inquiry 8.
- Hayes, B. (1984). The phonology of rhythm in English. Linguistic Inquiry 15.
- Silverman, K. et al. (1992). ToBI: a standard for labeling English prosody. ICSLP 92.
- Sluijter, A. and van Heuven, V. (1996). Spectral balance as an acoustic correlate of linguistic stress. JASA 100.
- Klatt, D. H. (1979). Synthesis by rule of segmental durations in English sentences.
- Klatt, D. H. (1987). Review of text-to-speech conversion for English. JASA 82.
- Saeki, T. et al. (2022). UTMOS: UTokyo-SaruLab system for VoiceMOS Challenge 2022. Interspeech 2022.
