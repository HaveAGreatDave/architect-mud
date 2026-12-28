# AMP Format — Architect Music Player Asset Specification

`.amp` files are plain JSON exports from the devpanel Audio tab. Each file contains either a single preset object or an array of preset objects. The format covers five asset types: **instruments**, **songs**, **sfx**, **ambient**, and **samples**. It's the sound sibling of [bsm-format.md](bsm-format.md); read it before authoring or changing an audio preset.

---

## Instruments

An instrument is a reusable synth voice. Songs reference instruments by ID via `instrument_ids`; the step sequencer substitutes the instrument's config when rendering each note.

```json
{
  "name": "lead_square",
  "category": "cyberpunk",
  "waveform": "square",
  "enabled": 1,
  "config": {
    "adsr": { "a": 0.01, "d": 0.05, "s": 0.7, "r": 0.15 },
    "filter": { "type": "lowpass", "freq": 4000, "q": 1 },
    "vibrato": { "rate": 0, "depth": 0 },
    "tremolo": { "rate": 0, "depth": 0 },
    "noiseMix": 0,
    "gain": 1
  }
}
```

### Fields

| Field | Type | Default | Notes |
|---|---|---|---|
| `name` | string | required | Human label shown in AMP and devpanel |
| `category` | string | `"misc"` | `ui` `combat` `cyberpunk` `environment` `tv` `tv_fx` `misc`, or `voice` for a saved voice (below) |
| `waveform` | string | `"square"` | `square` `sine` `triangle` `sawtooth` `noise` |
| `enabled` | int | `1` | `0` = skipped during export/playback |
| `config` | object | `{}` | Synth recipe — see **Config shape** below |

### Saved voices

The Voice Lab saves a tuned ORACLE voice as an instrument row with `category: "voice"` and
`waveform: "voice"`, so it ships as a file under `content/audio_instruments/` with no table of its
own. Its id is `voice_` plus the name, and its config holds the seed and only the knobs that
differ from what the seed rolls:

```json
{ "id": "voice_rink_announcer", "name": "Rink Announcer", "category": "voice", "waveform": "voice",
  "config": { "seed": "Deadball PA", "voice": { "f0": 150, "drive": 0.3 } } }
```

It isn't an instrument. The Audio tab, its song editor and its Verify check leave voice rows out,
and nothing in the game reads them yet: the Voice Lab saves and loads them.

---

## Songs

A song is a tracker-style pattern that sequences instrument notes across one or more channels. The step sequencer plays 16th notes at `tempo` BPM; each step is either `null` (rest) or a note object.

```json
{
  "name": "neon_crawl",
  "category": "cyberpunk",
  "tempo": 140,
  "loop_start": 0,
  "loop_end": 63,
  "instrument_ids": ["inst_abc123", "inst_def456"],
  "priority": 5,
  "enabled": 1,
  "channels": [
    [
      { "note": "C4", "instrument": "inst_abc123", "vol": 0.8 },
      null,
      { "note": "G4", "instrument": "inst_abc123", "vol": 0.6 },
      null
    ],
    [
      null,
      { "note": "C2", "instrument": "inst_def456", "vol": 1.0 },
      null,
      null
    ]
  ]
}
```

### Fields

| Field | Type | Default | Notes |
|---|---|---|---|
| `name` | string | required | |
| `category` | string | `"misc"` | |
| `tempo` | int | `120` | BPM. Steps are 16th notes (4 steps per beat) |
| `loop_start` | int | `0` | Step index where the loop restarts after `loop_end` |
| `loop_end` | int | `0` | Last step index (inclusive). `0` = play to end of pattern |
| `instrument_ids` | string[] | `[]` | IDs of `audio_instruments` rows used by this pattern |
| `priority` | int | `5` | Voice-stealing priority (1–10, higher wins) |
| `enabled` | int | `1` | |
| `channels` | array of arrays | `[]` | See **Channel / Step shape** below |
| `channel_pan` | float[] | `[]` | Optional per-channel stereo pan (`-1` left … `1` right), parallel to `channels`. Empty = mono. Set by the `.MOD` importer (Amiga L-R-R-L) |
| `swing` | float | none | Optional. `0.5` (or absent) is straight; up to `0.75`. See [Groove](#groove) |

### Channel / Step shape

`channels` is an array of channels. Each channel is an array of steps with length equal to the total number of steps in the pattern (`(loop_end + 1)` or however many steps you authored). Every step is either `null` (silence) or:

```json
{ "note": "C4", "instrument": "inst_abc123", "vol": 0.8 }
```

| Field | Type | Notes |
|---|---|---|
| `note` | string | Standard notation: note name + octave — `C4` `F#3` `Bb5` `Eb2`. `"R"` or `""` = rest |
| `instrument` | string | ID of the instrument row to use for this step |
| `vol` | float | Per-step velocity scalar (0–1). Multiplied against the instrument's `gain` |
| `len` | int | Optional. Holds a synth note this many rows from its onset: its release starts a tenth of a row before the row it ends on, and never before its attack and decay are done. Without it a note is held 0.9 of a row past its attack and decay, which every song before `len` was written against. Sample-backed steps ignore it |
| `fx` | object | Optional tracker effect on a sample-backed step (see **Step effects** below) |
| `nudge` | float | Optional. Moves this note off the grid by a fraction of a row, `-0.25` to `0.5`: a laid-back snare, a pushed bass. See [Groove](#groove) |

**A layered instrument** (`config.layers`, the shape in [Layered configs](#layered-configs-sfx)) plays every layer at the step's pitch, moved by the layer's own `tune` in semitones (`-12` an octave down, `17.57` a glockenspiel's second partial), with the step's `vol` on each layer's gain. That's how one instrument row is an ensemble: two sawtooths a few cents apart, or a drum with a skin and a body. Its level is its layers' gains. A layer that names no `waveform` gets the row's, and the Audio tab's Rack writes it onto the first layer when it saves, so a layered row should name a waveform on every layer, a noise layer too.

### Played once, and rendered

A song loops from `loop_end` back to `loop_start` for as long as it plays. `AudioEngine.playMusic(def, { once: true })` plays it through a single time instead and lets what's ringing ring out, which is how a title card's theme plays ([systems-broadcast.md](systems-broadcast.md#music-cues)). `AudioEngine.renderSong(def)` renders a song once through offline, as `renderSfx` does a cue: synth instruments only, since a sample is decoded on the live context.

`node scripts/audio/song-render.mjs <song name>` renders a shipped song through the real engine on the Node renderer and prints its levels by channel and by bar; `--wav file.wav` writes it in stereo, panned by `channel_pan` and held under -1 dBFS as the master limiter holds it. The Node renderer keeps every node it was given, so it renders a note at a time; a 35-second orchestral song takes about a minute at 48 kHz.

### Groove

A song's `swing` is the share of each eighth the first sixteenth takes, the MPC and Logic
convention: `0.5` is straight, and every off-beat sixteenth (odd row) lands `(swing - 0.5) × 2`
rows late, so `0.6` puts it a fifth of a row behind. A step's `nudge` moves that one note by a
fraction of a row on top of the swing, clamped to `-0.25 .. 0.5`. Neither moves the grid: the loop,
`len`'s release and the dev panel's playhead keep the rows' own times. The live player,
`renderSong` and `song-render.mjs` all apply them. `swing` is a nullable column
(absent in a file means straight); the grid editor doesn't edit it yet but keeps what a song has.
Typical values and the reasons are in [game-music-craft.md](reference/game-music-craft.md#groove).

### Step effects (`fx`)

Sample-backed notes may carry one tracker effect, imported from `.MOD` files. These are perceptual approximations, not a sample-accurate ProTracker replay, and are ignored by synth (oscillator) instruments. A step whose `note` is `null` but which has an `fx` is a *continuation* cell — it modulates the note still ringing on that channel without retriggering.

| `fx.t` | Fields | Effect |
|---|---|---|
| `arp` | `x`, `y` (semitones) | Arpeggio — cycles base / +x / +y once per tick across the row |
| `porta` | `dir` (`1`/`-1`), `speed` | Pitch slide up/down, continues on note-less rows |
| `toneporta` | `speed` | Slides the ringing voice toward the step's note without retriggering |
| `vib` | `rate`, `depth` | Vibrato — detune LFO for the note's duration |
| `volslide` | `up`, `down` | Ramps the ringing voice's volume up/down, continues on note-less rows |

**Note range:** The engine supports octaves 2–6. Middle C is `C4`. Sharps use `#` (`C#4`), flats use `b` (`Bb4`).

---

## SFX

A one-shot sound effect. Self-contained — no instrument reference needed.

```json
{
  "name": "combat_hit",
  "category": "combat",
  "priority": 7,
  "enabled": 1,
  "config": {
    "waveform": "noise",
    "freq": 220,
    "duration": 0.15,
    "noiseMix": 0.7,
    "adsr": { "a": 0.001, "d": 0.08, "s": 0, "r": 0.06 },
    "filter": { "type": "highpass", "freq": 900, "q": 1 },
    "gain": 0.9
  }
}
```

### Fields

| Field | Type | Default | Notes |
|---|---|---|---|
| `name` | string | required | |
| `category` | string | `"misc"` | Picks the bus: `tv` the tv bus, `tv_fx` its effects sub-gain, `ui` the dry ui bus, anything else sfx |
| `priority` | int | `5` | Voice-stealing priority |
| `enabled` | int | `1` | |
| `config` | object | `{}` | Synth recipe — see **Config shape** |

`config.duration` (seconds) determines how long the engine holds before releasing. Required for SFX; ignored for ambient loops.

`config.send` (0–1) overrides the bus's reverb send for this cue alone: `0` is fully dry, `1` is
what the sfx and ambient buses carry. Leave it out and the bus decides, as every existing cue
does. It's a cue-level key, beside `duration`, and ambient beds take it too.

`config.vary` makes the cue a little different every time it plays, so a sound that repeats
isn't the same samples each time. See [Vary](#vary).

`config.duck` ducks other buses while the cue plays: `{ "buses": ["ambient"], "dB": -8 }` pulls the
ambient bus 8 dB down for the cue's `duration` and brings it back, so a shout sits on top of a crowd
bed. `attack` and `release` (seconds) default to 0.03 and 0.5. A held cue keeps the duck until it's
released.

---

## Ambient

A looping background sound, identical in shape to SFX except it loops continuously and has a `loop` flag.

```json
{
  "name": "reactor_hum",
  "category": "environment",
  "priority": 2,
  "loop": 1,
  "enabled": 1,
  "config": {
    "waveform": "sine",
    "freq": 60,
    "gain": 0.15,
    "noiseMix": 0.1,
    "filter": { "type": "lowpass", "freq": 400, "q": 0.7 },
    "adsr": { "a": 0.5, "d": 0.1, "s": 1, "r": 0.5 }
  }
}
```

### Extra field

| Field | Type | Default | Notes |
|---|---|---|---|
| `loop` | int | `1` | Always `1` for ambient — kept for DB consistency |

---

## Config shape (shared by instruments, SFX, ambient)

The `config` object is the synth recipe passed directly to the Web Audio layer builder.

```json
{
  "waveform": "square",
  "freq": 440,
  "duration": 0.4,
  "gain": 1.0,
  "noiseMix": 0.0,
  "detune": 0,
  "adsr": { "a": 0.01, "d": 0.05, "s": 0.7, "r": 0.15 },
  "filter": { "type": "lowpass", "freq": 4000, "q": 1 },
  "vibrato": { "rate": 0, "depth": 0 },
  "tremolo": { "rate": 0, "depth": 0 },
  "fm": { "rate": 60, "depth": 100 },
  "echo": { "mix": 0.3, "delay": 0.18, "feedback": 0.35 },
  "pitchBend": { "to": 880, "time": 0.25 }
}
```

| Field | Type | Default | Notes |
|---|---|---|---|
| `waveform` | string | `"square"` | `square` `sine` `triangle` `sawtooth` `noise` |
| `freq` | float | `440` | Base frequency in Hz. Overridden per-step in songs |
| `duration` | float | `0.4` | Seconds. SFX only — how long before the release phase |
| `gain` | float | `1.0` | Output level scalar (0–1) |
| `noiseMix` | float | `0.0` | 0 = pure oscillator, 1 = pure noise, fractional = blend |
| `noiseSeed` | int | none | Where in the (seeded) noise buffer this layer's noise starts, so two layers or two takes aren't the same grain |
| `noiseRate` | float | `1` | Plays the noise slower or faster: below 1 is darker, the way hiss sampled at a low rate was |
| `detune` | float | `0` | Cents offset applied to the oscillator (synth) or sample playback (sample-backed). Set by the `.MOD` importer to carry per-sample finetune |
| `adsr.a` | float | `0.01` | Attack time in seconds |
| `adsr.d` | float | `0.05` | Decay time in seconds |
| `adsr.s` | float | `0.7` | Sustain level (0–1, fraction of peak gain) |
| `adsr.r` | float | `0.15` | Release time in seconds |
| `adsr.curve` | string | linear | `"exp"` decays and releases exponentially (time constant `d`/3, so after `d` it's 26 dB down), the shape of a struck sound. The timing is the linear envelope's |
| `filter.type` | string | `"lowpass"` | `lowpass` `highpass` `bandpass` `notch` `peaking` `lowshelf` `highshelf` `allpass` |
| `filter.freq` | float | `4000` | Filter cutoff frequency in Hz |
| `filter.q` | float | `1` | Filter resonance / Q factor |
| `filter.gain` | float | — | Boost or cut in dB, for `peaking`, `lowshelf` and `highshelf` only. The other types ignore it |
| `formants` | array | — | A bank of parallel bandpass resonators in place of `filter`: bare Hz (`[700, 1220, 2600]` is roughly /ɑ/) or `{freq, q, gain}` objects |
| `modes` | object | none | A struck object instead of an oscillator: `{hardness, strike, partials: [{freq, decay, gain}]}`, each partial a sine falling to -60 dB over `decay` seconds, at most 8. Only `gain`, `delay`, `pan` and `adsr.r` (the release when stolen) apply. See [systems-procedural-audio.md](systems-procedural-audio.md#struck-surfaces-modes) |
| `noise` | string | `"white"` | The noise colour for `noiseMix`: `white`, `pink` (-3 dB/octave) or `brown` (-6 dB/octave). All three play at the same level |
| `noiseSeed` | int | — | Pins where in the noise buffer this layer starts. Without it each noise layer starts at its own offset |
| `width` | float | `0` | Stereo spread of the layer's noise, 0–1. `0` is mono, as before; `1` is fully decorrelated |
| `pan` | float | `0` | Where the layer sits, `-1` left to `1` right |
| `vibrato.rate` | float | `0` | LFO frequency in Hz (0 = off) |
| `vibrato.depth` | float | `0` | Pitch modulation depth in cents |
| `tremolo.rate` | float | `0` | Amplitude LFO frequency in Hz (0 = off) |
| `tremolo.depth` | float | `0` | Amplitude modulation depth (0–1) |
| `fm.ratio` | float | — | **FM modulation** — modulator frequency as a multiple of `freq`. The form to use for anything played at more than one pitch. Omit or `0` to disable |
| `fm.rate` | float | — | Modulator frequency in absolute Hz. Ignored when `fm.ratio` is set |
| `fm.index` | float | — | Modulation index (deviation ÷ modulator freq). Scale-free, so it holds across pitch |
| `fm.depth` | float | `100` | Frequency deviation in raw Hz. Ignored when `fm.index` is set |
| `fm.indexEnd` | float | — | Index travels here over `fm.time`. A collapsing index is what reads as struck |
| `fm.depthTo` | float | — | The same sweep in raw Hz. Ignored when `fm.indexEnd` is set |
| `fm.ratioTo` / `fm.rateTo` | float | — | Modulator pitch travels here (a multiple of `freq`, or absolute Hz) |
| `fm.time` | float | `0.2` | Seconds for the index and modulator pitch to reach their targets |
| `fm.wave` | string | `"sine"` | Modulator waveform: `sine` `square` `sawtooth` `triangle` |
| `fm.bright` | float | — | How far a note's velocity opens the index. `0`/absent = velocity moves the level only |
| `drive` | float | `0` | **Soft-clip distortion**, 0–1. Sits after the envelope and before the filter, so it behaves like an amplifier: a hard attack is dirtier than the tail |
| `fm.op2` | object | — | A second operator in series — takes the same keys again |
| `echo.mix` | float | — | **Echo** — wet/dry mix (0–1). Omit or `0` to disable |
| `echo.delay` | float | `0.18` | Delay line length in seconds (max 2.0) |
| `echo.feedback` | float | `0.35` | Feedback gain (0–0.95); values near 1 create long reverb tails |
| `pitchBend.to` | float | — | Target frequency in Hz at end of bend |
| `pitchBend.time` | float | `0.2` | Bend duration in seconds |
| `mute` | bool | — | The layer builds nothing and is silent. The Rack writes it when a layer's last source is switched off |
| `sub` | object | — | **Sub oscillator**: `{level, octave, wave}`, a second oscillator one (`octave: 1`) or two (`2`) octaves under `freq`. Follows detune, the bend, vibrato and a `pitch` cable; not FM. `level` 0–1 against the oscillator's own |
| `driveType` | string | `"soft"` | The clipper `drive` uses: `soft` (tanh), `hard` (flat at the rails), `tube` (lopsided, even harmonics, DC blocked after it) or `fuzz`. Every type is full scale in, full scale out |
| `fold.amount` | float | `0.5` | **Wavefolder**, after drive: past full scale the wave folds back instead of clipping. 0 is a soft saturation, 1 about six folds |
| `ring` | object | — | **Ring modulator**, after fold: `{ratio, freq, mix, wave}`. The signal times an oscillator at `ratio` × the note (or `freq` Hz without a ratio), so each partial becomes the sum and the difference. `mix` 0–1, default 1 |
| `filter.slope` | int | `12` | `24` doubles a lowpass, highpass, bandpass or notch with a second, flat stage at the same cutoff |
| `eq` | object | — | **Three-band EQ**, after the filter: `low`, `mid`, `high` in dB (±24), at `lowFreq` (200), `midFreq` (1000, Q `q` 0.9) and `highFreq` (4000) |
| `comp` | object | — | **Compressor**, after the EQ: `threshold` dB (-24), `ratio` (4), `attack` s (0.005), `release` s (0.15), `knee` dB (6), `makeup` dB (0) |
| `phaser` | object | — | **Phaser**, after tremolo: `rate` Hz (0.5), `depth` 0–1 (0.7, two octaves either side at 1), `freq` Hz centre (800), `stages` 2/4/6/8/12 (4), `mix` (0.5, the deepest notches) |
| `chorus` | object | — | **Chorus / flanger**, after the phaser: two delays of `delay` s (0.015) swinging by `depth` (0.3, a fraction of the delay) at `rate` Hz (0.8), one in each ear, with `feedback` (0–0.9) and `mix` (0.5). Under 5 ms with feedback it's a flanger. The layer is stereo from here |
| `echo.heads` | int | `1` | `2` adds a second playback head half a delay further down, so each repeat comes back twice |
| `mods` | array | none | **Patchable modulation**: LFO, envelope, random and sequencer sources patched into the layer's stages. See [Mods](#mods) |
| `rack` | object | none | Editor-only. The Rack keeps switched-off units (`rack.bypass`, with `_src` holding the sources' crossfade while one is off) and cable colours (`rack.colors`) here. SIREN never reads it |

The order of a layer's stages is fixed: oscillator (with FM and the sub) and noise, the envelope, drive, fold, ring, filter or formants, EQ, compressor, tremolo, the `amp` cable's gain, phaser, chorus, echo, pan.

### Mods

`mods` is a list of sources. Each has an `id`, a `type` and a `to` list of cables, and one source with several cables is one oscillator, so its phase is shared. The Audio tab's Rack (`client/devpanel/js/panels/audio-rack.js`) is the editor for it.

```json
"mods": [
  { "id": "lfo1", "type": "lfo", "wave": "triangle", "rate": 3, "fade": 0.4,
    "to": [{ "param": "filter.cutoff", "amount": 1200 }, { "param": "pan", "amount": 0.6 }] },
  { "id": "env1", "type": "env", "a": 0.001, "d": 0.3, "s": 0, "r": 0.2, "to": [{ "param": "fm.index", "amount": 4 }] },
  { "id": "rnd1", "type": "rand", "rate": 8, "seed": 3, "smooth": true, "to": [{ "param": "mod.lfo1.rate", "amount": 2 }] }
]
```

| Source | Keys | Output |
|--------|------|--------|
| `lfo` | `wave` (`sine` `triangle` `square` `sawtooth`), `rate` Hz (default 2), `fade` seconds to fade in | -1..1 |
| `env` | `a` `d` `s` `r`, `curve: "exp"` | 0..1, released with the layer |
| `rand` | `rate` Hz (default 4), `seed`, `smooth` to glide between steps, `density` 0-1 | -1..1, the same steps for the same seed. With `density`, each step is +1 with that chance and -1 otherwise (no glide), so an `amp` cable at 1 gates the layer into sparse bursts: crackle, static, a Geiger counter |
| `seq` | `steps` (up to 64 values, -1..1), `rate` steps a second (default 8), `glide`; `snap: 12` is the Rack's, for editing in twelfths | -1..1, the steps round and round. At 1200 cents into `pitch`, a twelfth is a semitone |

A cable's `amount` is in its target's own unit:

| `param` | Moves | `amount` unit |
|---------|-------|---------------|
| `pitch` | the carrier's detune | cents |
| `fm.index`, `op2.index` | the operator's index | index units, scaled by the operator's Hz like `index` |
| `fm.ratio`, `op2.ratio` | the operator's detune | cents |
| `filter.cutoff` | the biquad's detune | cents, so 1200 is an octave at any cutoff |
| `filter.q` | the biquad's Q | Q |
| `amp` | a gain stage after tremolo, built only for this | 0..1; 1 swings from silence to double |
| `pan` | the layer's panner, built centred if `pan` is unset | -1..1 |
| `echo.time` | the delay line | seconds |
| `echo.feedback` | the feedback gain | 0..1 of the room left under 0.95 |
| `noise.rate` | the noise playback rate | rate |
| `sub.level` | the sub's level | 0..1 |
| `fold.amount` | the level going into the folder | 1 doubles the folds |
| `ring.freq` | the ring oscillator's detune | cents |
| `eq.freq` | the EQ's middle band | cents |
| `phaser.rate`, `phaser.freq` | the phaser's LFO; every stage's centre | Hz; cents |
| `chorus.rate`, `chorus.depth` | the chorus's LFO; its swing | Hz; depth |
| `mod.<id>.rate` | another LFO's rate | Hz |
| `mod.<id>.amount` | another mod's depth (base 1) | depth |

The rules:

- A target whose stage the layer doesn't have is skipped: `filter.cutoff` with `formants` and no `filter`, or `echo.time` with no echo.
- A patch that would close a loop between mods is dropped, the first patch in authored order winning. Web Audio mutes a cycle with no delay in it. The Rack refuses one outright.
- On a held cue (an ambient bed, a held `playSfx`) the `rand` and `seq` steps run as long as it's held: they're scheduled 30 s ahead and topped up while the cue plays, and stop when it's released or its voice is stolen. A one-shot schedules its own length.

#### Mods on a voice

ORACLE takes the same `mods` list, on a named voice (`NAMED_VOICES`) or in `speak()`'s options, where the caller's list wins. A voice has three targets (`VOICE_MOD_TARGETS`), plus `mod.<id>.rate` and `mod.<id>.amount`:

| `param` | what it moves | units |
|---|---|---|
| `pitch` | the glottal pitch, on top of the line's own intonation | cents |
| `formant` | F1 to F5 together: the size of the tract | cents |
| `amp` | the voice's level | gain |

The mods run from the start of the line to its end, and an `env` releases there. On the worklet, `pitch` and `formant` are the `detune` and `formant` AudioParams of `oracle-worklet.js`; on the graph they're the glottal oscillator's and the formant filters' `detune`.
- A layer without `mods` builds exactly the graph it built before. `scripts/audio/mods-smoke.mjs` guards that and the targets; `AudioEngine.MOD_TARGETS` lists them.
- A doubled stage (a 24 dB filter, a second echo head, the sub) takes the cable on each of its params.
- ORACLE doesn't use `buildLayer`, so mods don't reach the voice.
- `playSfx(def, gain, { probe })` calls `probe(kind, id, node, layer)` for each mod's output (`'mod'`) and each compressor (`'comp'`) while the cue builds. The Rack hangs an analyser on each to move its knobs, light its cables and drive its screens as the patch plays. `scripts/audio/fx-smoke.mjs` guards the stages, `mute`, the sequencer and the probe.

### Vary

`config.vary: { pitch, time, filter, gain }` is the most each may move either way on a play: pitch
and filter in cents, time as a fraction (0.08 is ±8%, at most ±0.5), gain in dB. Every play of
`playSfx` draws once and applies it to the whole cue together. Pitch moves every frequency a
layer has (the note, a bend's target, an absolute-rate modulator, a ring oscillator, a struck
object's partials; a ratio and the sub follow the note). Filter moves the biquad and the
formants. Time scales the envelopes, the layer delays, a bend's time, the partials' decays and
the hold, so a lower, slower hit is one draw, not two that disagree.

```json
"vary": { "pitch": 70, "time": 0.08, "filter": 150, "gain": 1.5 }
```

`AudioEngine.renderSfx(def, { vary: seed })` renders one seeded draw; without a seed it renders
the cue as authored, so a render is the same samples every time and the loudness gate measures
what was written. The procedural generators vary themselves and don't use it. Defaults per
category, and why, are in [sfx-craft.md](reference/sfx-craft.md).

### Retro stage (SFX)

A cue-level `retro: { rate, bits }` (beside `duration` and `layers`, not in a layer) sends the whole cue
through sample-and-hold and bit depth on its way to the bus: each sample held for 1/`rate` of a second
(the grit of an 8–16 kHz cartridge sample), then rounded to `bits`, both relative to the cue's own full
scale (`ref`, by default the sum of its layers' gains, a driven layer counted at its clipper's level).
The output rate never changes. It runs in an AudioWorklet (`client/shared/audio-retro-worklet.js`);
without one, `bits` alone goes through a WaveShaper staircase. The CPhL soundset uses it throughout:
see [systems-hockey-sound.md](systems-hockey-sound.md).

`AudioEngine.renderSfx(def)` renders a cue offline through the same graph (a Promise of an
AudioBuffer), and `AudioEngine.wavBytes(buffer)` turns one into a 16-bit WAV.

### FM modulation

`fm` wires an audio-rate modulator oscillator into the carrier's frequency input, producing classic FM synthesis timbres — bells, metallic clangour, bass stabs — depending on the modulator's frequency relative to `freq`, and on the depth.

```json
{ "waveform": "sine", "freq": 220, "fm": { "ratio": 2, "index": 1.4, "indexEnd": 0.1, "time": 0.3 },
  "adsr": { "a": 0.01, "d": 0.4, "s": 0, "r": 0.2 }, "gain": 0.7 }
```

**Reach for `ratio`, not `rate`.** They set the same oscillator, and the choice decides whether
the config is an instrument or one fixed sound. `rate` is absolute Hz, and a song overrides only
`freq` per step — so an instrument played at C2 and at C6 gets the same modulator frequency both
times, which means a different ratio, and a different timbre, at each end of the keyboard.
`ratio` resolves against the carrier, so the spectrum scales with pitch and the voice keeps its
identity. Absolute `rate` is right for a fixed-pitch impact and wrong for anything with notes.

`index` and `depth` are the same choice one level down: `depth` is deviation in raw Hz, `index`
is deviation ÷ modulator frequency — the quantity that stays put when the pitch moves. Set one
or the other; `index` wins.

Quick-reference ratios (`fm.ratio`, or `fm.rate ÷ freq`):

| Ratio | Character |
|---|---|
| 1:1 | Rich fundamental, organ-like |
| 2:1 | Bright, octave-enhanced |
| 3:1 | Metallic, bell-adjacent |
| 7:1 or non-integer | Inharmonic, clangorous, cyberpunk |

#### Sweeping the index

`indexEnd` (or `depthTo` in raw Hz) is the most expressive control in the format. An index that
**collapses** across the note is what reads as a struck object: bright and inharmonic at the
attack, settling toward the carrier as it rings. An index that sits still is a steady buzz, and
one that climbs reads as something being driven past its limits.

`ratioTo` / `rateTo` sweep the modulator's own pitch, which is what makes an impact read as
inharmonic rather than musical, and `time` is shared by both sweeps. A modulator authored with
`ratio` follows its own carrier through a `pitchBend` without being told to — holding the ratio
through a bend is what ratio means, and a modulator left behind turns the bend into a detune.

```json
{ "waveform": "sine", "freq": 261.6,
  "fm": { "ratio": 14, "index": 1.1, "indexEnd": 0.04, "time": 0.4 },
  "adsr": { "a": 0.002, "d": 1.9, "s": 0, "r": 0.6 }, "gain": 0.3 }
```

That is an electric piano. Ratio 14:1 is the Rhodes trick — a high inharmonic modulator over a
sine gives the bell-in-the-attack that defines the sound — and the collapse to 0.04 is the note
settling into a ring.

#### Velocity and timbre

A song step's `vol` is applied to the layer's gain **and** handed to the synth as a velocity. With
`fm.bright` set, that velocity opens the modulation index as well — so playing harder changes what
the note *sounds like*, not just how loud it is, which is most of what separates a piano from a
keyboard. It scales the attack index only; the sweep target is where the note settles, and a hard
note settles in the same place as a soft one.

`bright` is centred on velocity 0.5, so a mid-velocity note is exactly the authored index and the
config reads as written. Omit it and velocity behaves as it always has.

#### A second operator

`fm.op2` is one more operator in **series**: it modulates the modulator, not the carrier. Two
operators into a carrier are just two partials; a stack is where FM stops sounding like
oscillators and starts sounding like a material. It takes the same keys again, and its `ratio` is
against the **note**, not against the operator below it — that is how every FM instrument is
specified, and a ratio-of-a-ratio compounds into numbers nobody can author.

```json
{ "waveform": "sine", "freq": 110,
  "fm": { "ratio": 1, "index": 2, "time": 0.5, "op2": { "ratio": 7, "index": 0.8, "indexEnd": 0 } } }
```

Small `op2` numbers go a long way, because the index compounds through the operator below it.
Each operator is another oscillator per voice and counts against the budget, so a stack on a cue that
fires thirty layers at once isn't free: see the voice budget below.

### Echo

`echo` creates a parallel delay-feedback loop. It is applied per layer in multi-layer configs, so each layer can have its own echo character.

```json
{ "waveform": "square", "freq": 440, "echo": { "mix": 0.4, "delay": 0.25, "feedback": 0.5 } }
```

`echo.feedback` must stay below `1.0` — at or above 1 the loop diverges. The delay line is clamped to 2 seconds.

### Layered configs (SFX)

`config.layers` replaces the single-layer shape. Any config with a `layers` array is treated as a multi-layer sound — each layer is an independent synth voice summed to the same output bus.

The key addition over a flat config is **`delay`**: a per-layer start offset in seconds, relative to when the SFX fires. This lets one SFX asset produce rhythmic sequences — three door raps, a burst-fire shot, a UI chime cascade — without `setTimeout` chains or multiple server messages.

```json
{
  "duration": 1.0,
  "layers": [
    {
      "noiseMix": 0.8,
      "filter": { "type": "bandpass", "freq": 280, "q": 3.5 },
      "adsr": { "a": 0.001, "d": 0.06, "s": 0, "r": 0.18 },
      "gain": 0.85,
      "delay": 0
    },
    {
      "noiseMix": 0.8,
      "filter": { "type": "bandpass", "freq": 280, "q": 3.5 },
      "adsr": { "a": 0.001, "d": 0.06, "s": 0, "r": 0.18 },
      "gain": 0.85,
      "delay": 0.28
    },
    {
      "noiseMix": 0.8,
      "filter": { "type": "bandpass", "freq": 280, "q": 3.5 },
      "adsr": { "a": 0.001, "d": 0.06, "s": 0, "r": 0.18 },
      "gain": 0.85,
      "delay": 0.56
    }
  ]
}
```

**Per-layer fields** — all standard config keys apply plus:

| Field | Type | Default | Notes |
|---|---|---|---|
| `delay` | float | `0` | Seconds before this layer starts, relative to SFX fire time |

`pan`, `width`, `noise` and `noiseSeed` are per layer, so one cue can put a pink crowd wide across
both ears and a white hiss hard left. `send` and `duration` are per cue.

**Rules:**
- Each element in `layers` is a full config object; nested `layers` are not supported.
- `duration` lives at the top level of the config (not inside each layer) and controls the overall hold time before release.
- Layers with `echo` each maintain their own independent delay line.
- Single-layer SFX continue to save in the flat format (no `layers` array) for backward compatibility — existing assets are unaffected.
- The devpanel SFX editor exposes layers as collapsible cards; each card has a **Delay (s)** field alongside Waveform and Frequency in the header row.

---

## Samples

A sample is a stored PCM/WAV clip (base-64 in `data`) that instruments play back instead of synthesizing. Backed by `audio_samples` rows; instruments reference one via `sample_id`. Import/export fields: `name`, `category`, `priority`, `data`, `mime_type`, `base_note`, `loop_start`, `loop_end`, `snes_rate`, `snes_bits`, `echo_mix`, `config`, `enabled`. Finetune is carried in `config.detune`. The `.MOD` importer creates one sample (and a wrapping instrument) per used tracker sample.

---

## Import / Export

All five asset types export to `.amp` files from the devpanel Audio tab (⬇ button per row). The Load button (⬆) on each tab accepts `.amp` or `.json`.

- **Single preset:** the root object is a single asset.
- **Batch:** the root object is a JSON array of assets.
- Importing always creates new rows — source IDs are never carried over, so importing can't silently collide with an existing asset by ID.
- Only fields in the whitelist for that asset type are accepted; unknown fields are ignored.

### `.MOD` import

The Audio tab can import Amiga/ProTracker `.mod` modules (Songs tab → Import MOD). The importer renders one sample + wrapping instrument per used tracker sample and builds a song at the **module's own tempo**. It honors volume, arpeggio, portamento, tone-portamento, vibrato and volume-slide effects (into per-step `fx`), sample finetune (into `config.detune`), pattern break/jump (as the song loop point), and Amiga L-R-R-L stereo panning (into `channel_pan`).

---

## Voice budget

The engine has 64 slots for one-shots and 40 for loops, and a budget of 36 units of work across both (16 on a phone). A whole cue is one voice however many layers it has, but it costs what its layers cost; a song takes one voice per channel it's sounding. With no room, an incoming sound steals from the one that matters least, by priority and how loud it is where you are. If nothing matters less, it's dropped.

A stolen one-shot is cut in 30 ms. A loop with no room sleeps, and comes back when there is some. The whole of it is in [systems-procedural-audio.md](systems-procedural-audio.md#the-voice-pool).

Priority scale: `1` (background ambience) → `10` (critical UI). Songs default to `5`, SFX default to `5`, ambient defaults to `1`.
