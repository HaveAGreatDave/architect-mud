/**
 * Procedural material/action audio — SHARED between server and client.
 *
 * Dual-mode like tagCatalog.js / audio-engine.js: attaches to window/globalThis
 * so it loads as a plain <script> in the game client AND is importable by
 * server-side ESM (the regression suite builds cues here to validate them).
 *
 * WHY IT LIVES ON THE CLIENT SIDE OF THE TREE
 *
 * A sizzle at high heat is a field of ~32 randomised burst layers. Serialising
 * those and shipping them to every player in the zone cost 6 KB per cue, and a
 * deglaze fires three at once. So the server no longer sends layers at all — it
 * sends the SEMANTIC parameters plus a seed (~100 bytes), and the client builds
 * the identical field locally. Same sound, 60x less wire.
 *
 * That is also why every random draw below goes through the seeded generator
 * rather than Math.random: given the same seed, server and client must agree
 * exactly, and a cue must be reproducible when someone is trying to tune it.
 */
(function (global) {

  // Mulberry32 — small, fast, and identical in every JS engine, which is the
  // only property that matters here.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // The active draw. Swapped per build so the generators below stay plain
  // functions rather than threading an rng argument through every one of them.
  let rnd = Math.random;


  // ── Material profiles ────────────────────────────────────────────────────────
  //
  // Deliberately acoustic properties, not ingredient names. The cooking plugin
  // maps its own `food_profile` catalog onto these tokens, so this file never
  // learns what a potato is.
  //
  //   hardness   0..1  resistance under a blade — how bright and sharp the transient
  //   moisture   0..1  how much squelch rides under the impact
  //   density    0..1  body — low frequency weight and decay length
  //   viscosity  0..1  how irregular and clingy movement sounds
  //   fat        0..1  fine-grained crackle when it meets heat
  const MATERIALS = {
    hard_food:  { hardness: 0.9, moisture: 0.25, density: 0.6, viscosity: 0.05, fat: 0.05 },
    soft_food:  { hardness: 0.3, moisture: 0.6,  density: 0.35, viscosity: 0.2,  fat: 0.05 },
    wet_meat:   { hardness: 0.45, moisture: 0.9, density: 0.8, viscosity: 0.35, fat: 0.5 },
    bone:       { hardness: 1.0, moisture: 0.15, density: 0.9, viscosity: 0.0,  fat: 0.05 },
    dough:      { hardness: 0.15, moisture: 0.5, density: 0.5, viscosity: 0.8,  fat: 0.2 },
    fat:        { hardness: 0.1, moisture: 0.3,  density: 0.4, viscosity: 0.6,  fat: 1.0 },
    liquid:     { hardness: 0.0, moisture: 1.0,  density: 0.3, viscosity: 0.15, fat: 0.1 },
    thick_sauce:{ hardness: 0.0, moisture: 0.8,  density: 0.6, viscosity: 0.9,  fat: 0.3 },
    bread:      { hardness: 0.35, moisture: 0.2, density: 0.25, viscosity: 0.05, fat: 0.1 },
    dairy:      { hardness: 0.2, moisture: 0.7,  density: 0.5, viscosity: 0.7,  fat: 0.8 },
  };

  // Vessels and tools ring; food does not. Separate table because the same chop
  // can land on a board, and the same stir can knock a pot.
  const SURFACES = {
    wood:    { freq: 260,  decay: 0.13, q: 1.4, noise: 0.5,  bend: 0.82 },
    metal:   { freq: 1650, decay: 0.30, q: 7.0, noise: 0.15, bend: 0.93 },
    ceramic: { freq: 2600, decay: 0.45, q: 9.0, noise: 0.08, bend: 0.97 },
    glass:   { freq: 3200, decay: 0.50, q: 10,  noise: 0.06, bend: 0.98 },
    stone:   { freq: 180,  decay: 0.06, q: 1.2, noise: 0.8,  bend: 0.80 },
    none:    { freq: 400,  decay: 0.08, q: 1.0, noise: 0.7,  bend: 0.85 },
  };

  // ── Modes: what a struck surface rings at ───────────────────────────────────
  //
  // The modal path for `impact` and the resonant footsteps, built by the engine's
  // `layer.modes` (see buildModes in audio-engine.js). A row is a material, not a
  // place, and a surface with no row (`none`, flesh) keeps the filtered-noise path.
  //
  //   f0       Hz of the lowest mode, for a hit of middling weight
  //   ratios   each mode as a multiple of f0. Whole numbers are a note; these aren't,
  //            which is most of why a pan sounds like a pan
  //   gains    each mode's level before the mallet and the strike position
  //   decay    seconds to -60 dB of the lowest mode
  //   damp     how much faster a higher mode dies: decay × ratio^-damp. Wood and
  //            stone lose their top almost at once; metal and glass keep it
  //   hardness 0..1, the surface's own: how much of the top a hit can reach
  //   strike   level of the contact tick
  //   spread   how far each mode's frequency moves between two hits (fraction)
  //   level    gain against the filtered-noise impact it replaces, so a hit is as
  //            loud on either path (scripts/audio/modes-smoke.mjs measures both)
  //
  // The metal ratios are a free bar's, glass a thin plate's, and wood a
  // marimba-like block's, nudged until they sounded like the thing.
  const MODES = {
    metal:   { f0: 480,  ratios: [1, 2.76, 5.40, 8.93, 1.47, 3.91, 6.98, 13.3], gains: [1, 0.8, 0.55, 0.4, 0.5, 0.45, 0.3, 0.2],
               decay: 2.0, damp: 0.5, hardness: 0.85, strike: 0.1, spread: 0.035, level: 1.68 },
    wood:    { f0: 210,  ratios: [1, 2.57, 4.21, 1.62, 6.13], gains: [1, 0.55, 0.35, 0.4, 0.2],
               decay: 0.26, damp: 0.9, hardness: 0.55, strike: 0.2, spread: 0.06, level: 2.34 },
    glass:   { f0: 1650, ratios: [1, 2.32, 4.25, 6.63], gains: [1, 0.7, 0.45, 0.3],
               decay: 1.6, damp: 0.3, hardness: 1.0, strike: 0.07, spread: 0.04, level: 2.03 },
    ceramic: { f0: 1150, ratios: [1, 2.14, 3.83, 5.61, 7.9], gains: [1, 0.65, 0.45, 0.3, 0.2],
               decay: 1.3, damp: 0.4, hardness: 0.95, strike: 0.08, spread: 0.04, level: 2.34 },
    stone:   { f0: 140,  ratios: [1, 1.73, 2.91, 4.1], gains: [1, 0.5, 0.3, 0.2],
               decay: 0.09, damp: 1.1, hardness: 0.7, strike: 0.3, spread: 0.08, level: 2.12 },
  };

  // How many modes each Sound Detail rung builds. Absent (the server, the
  // regress suite, a caller that never asked) is the filtered-noise path, so the
  // modal one is a choice the client makes, never a change under anyone's feet.
  const MODE_LIMIT = { full: 8, limited: 4 };

  // One modal layer for material `mat`. `weight` lowers it and lengthens the ring,
  // as a heavier thing does; `intensity` hits harder, which reaches higher modes.
  // Every draw is seeded, and the strike position moves which modes speak, so two
  // hits on the same pan are never the same hit.
  function modalLayer(mat, { intensity = 0.5, weight = 0.5, limit = 8, ring = 1 } = {}) {
    const m = MODES[mat];
    const i = clamp01(intensity), w = clamp01(weight);
    const size = lerp(1.25, 0.7, w);
    const pos = 0.12 + 0.76 * rnd();
    const partials = [];
    m.ratios.slice(0, limit).forEach((r, k) => {
      const node = Math.abs(Math.sin(Math.PI * (k + 1) * pos));
      partials.push({
        freq: vary(m.f0 * size * r, m.spread),
        decay: vary(m.decay * ring * lerp(0.75, 1.4, w) * Math.pow(r, -m.damp), 0.15),
        gain: vary((m.gains[k] ?? 0.3) * lerp(0.35, 1, node), 0.15),
      });
    });
    // levels sum to one, so the layer's gain is the peak however many modes it has
    const sum = partials.reduce((s, p) => s + p.gain, 0) || 1;
    for (const p of partials) p.gain /= sum;
    const longest = Math.max(...partials.map(p => p.decay));
    return {
      modes: { hardness: clamp01(m.hardness * lerp(0.7, 1.1, i)), strike: m.strike * lerp(0.6, 1.2, i), partials },
      adsr: { a: 0, d: longest, s: 0, r: 0.05 },
    };
  }

  // ── State modifiers ──────────────────────────────────────────────────────────
  //
  // A material class is right about a carrot and a potato, and wrong about a
  // FROZEN carrot. States are the sparse escape hatch: rather than authoring five
  // acoustic numbers onto all 85 food items to capture differences nobody can
  // hear, a state overrides the handful of properties that genuinely change when
  // something is in an unusual condition.
  //
  // `frozen` is the one that earns it, and it costs nothing to know — the cooking
  // system already computes it from the thermal environment for cook timing.
  const STATES = {
    frozen: m => ({ ...m, hardness: Math.max(0.95, m.hardness), moisture: m.moisture * 0.15, density: Math.min(1, m.density + 0.2) }),
    // Cooked-through food has given up its water and softened; worth having for
    // anything that carves a finished roast.
    cooked: m => ({ ...m, hardness: m.hardness * 0.7, moisture: m.moisture * 0.6 }),
  };

  const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));
  const lerp = (a, b, t) => a + (b - a) * clamp01(t);

  // Small constrained wobble so a repeated action never lands identically. The
  // bounds are the spec's: enough to stop it reading as a sample, not so much that
  // a chop stops sounding like the same knife.
  const vary = (v, pct) => v * (1 + (rnd() * 2 - 1) * pct);

  // Resolve a material, then let a state bend it. An unknown material falls back
  // rather than throwing, and an unknown state is simply ignored — both so a
  // content typo degrades to a plausible sound instead of silence.
  const material = (m, state) => {
    const base = MATERIALS[m] || MATERIALS.soft_food;
    const mod = state && STATES[state];
    return mod ? mod(base) : base;
  };
  const surface = s => SURFACES[s] || SURFACES.none;

  const def = (id, duration, layers, priority = 4) => ({
    id, name: id, category: 'sfx', priority,
    config: { duration, layers: layers.filter(Boolean) },
  });

  // ── The dense tier's level, in ONE place ────────────────────────────────────
  //
  // Footsteps, doors and locks were written quiet on purpose — they are the floor
  // of the mix, not events in it. The transport then applies its own sub-1 gain
  // for the same reason (OWN_STEP_GAIN, and the door's 0.6, in plugins/audio).
  // Each was defensible alone; multiplied they put the whole tier 13-20 dB under
  // cues like `chop`, which is below the noise floor of a rain bed — so the tier
  // shipped inaudible and read as "footsteps are broken".
  //
  // The fix belongs HERE rather than in the transport, because those transport
  // numbers each say something true (your own feet against someone else's, a
  // refusal against an open) and raising them past 1 would destroy that reading
  // to fix a problem in the source material.
  //
  // The three constants differ because they exist to CANCEL the three different
  // transport gains — they are not three opinions about loudness. All three land
  // the family at ~6 dB under `chop`, which is the level the tier was always
  // described as having. Retune by changing the 6 dB target, not one family.
  // Steps are the exception, 1.6 dB under the other two since 2026-12-27: they fire
  // on every move, so they sit lower and bassier than anything that happens once.
  const STEP_LEVEL = 2.0;   // × 0.55 own-step × 0.6 game-sfx
  const DOOR_LEVEL = 3.0;   // × 0.6 door × 0.6 game-sfx
  const LOCK_LEVEL = 5.3;   // as door, from a quieter mechanism
  const atLevel = (d, k) => {
    for (const l of d.config.layers) l.gain = (l.gain ?? 1) * k;
    return d;
  };

  // ── IMPACT ───────────────────────────────────────────────────────────────────
  // Utensils on cookware, a plate set down, a mallet on meat. Heavy things are
  // lower and ring longer; small ones are brighter and shorter.
  function impact({ surface: surf = 'metal', intensity = 0.5, weight = 0.5, detail = null } = {}) {
    const i = clamp01(intensity);
    // Modal when the client asked for it and the surface rings; see MODES.
    if (MODES[surf] && MODE_LIMIT[detail]) {
      const l = modalLayer(surf, { intensity: i, weight, limit: MODE_LIMIT[detail] });
      l.gain = vary(MODES[surf].level * (0.16 + 0.2 * i), 0.12);
      // Stone's and wood's modes sit low and say little through a small speaker; the
      // contact is what tells you it was stone or wood. Metal and glass ring high
      // enough to carry their own.
      const s = surface(surf);
      const contact = (surf === 'stone' || surf === 'wood') && { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(Math.max(1800, s.freq * 9), 0.2), q: 1 },
        adsr: { a: 0.0005, d: vary(0.025, 0.3), s: 0, r: 0.02 },
        gain: vary((surf === 'stone' ? 0.5 : 0.35) * Math.max(0.4, s.noise) * (0.4 + i), 0.2) };
      return def('cook_impact', l.adsr.d + 0.05, [l, contact]);
    }
    const s = surface(surf);
    const freq = vary(s.freq * lerp(1.25, 0.7, weight), 0.08);
    const decay = vary(s.decay * lerp(0.7, 1.5, weight), 0.12);
    return def('cook_impact', decay + 0.15, [
      { waveform: 'triangle', freq,
        pitchBend: { to: freq * s.bend, time: decay * 0.35 },
        fm: { rate: freq * vary(3, 0.15), depth: freq * lerp(0.4, 1.6, i) },
        filter: { type: 'bandpass', freq, q: s.q },
        adsr: { a: 0.001, d: decay, s: 0, r: decay * 0.5 },
        gain: vary(0.16 + 0.2 * i, 0.12) },
      s.noise > 0.05 && { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(freq * 1.6, 0.2), q: 1.1 },
        adsr: { a: 0.001, d: vary(0.03, 0.3), s: 0, r: 0.03 },
        gain: vary(0.1 * s.noise * (0.4 + i), 0.2) },
    ]);
  }

  // ── BREAK ────────────────────────────────────────────────────────────────────
  // Something giving way: a pane or a vat coming in, a plate on the floor, a
  // plank splintering. One crack, then the pieces landing. On the modal path each
  // piece is a short modal hit pitched above the whole (smaller pieces ring
  // higher), scattered over 150 to 400 ms and across the stereo field, quieter as
  // they go. Wood has the shortest decays in MODES, so the same pieces read as
  // splinters rather than shards.
  //
  // BREAK_SHARDS is the node budget. A piece costs 2 × modes + 5 nodes (the bank,
  // its strike, its out gain and a panner), and the crack a few more, so full is
  // at most 5 pieces of 3 modes and limited 3 of 2 (modes-smoke.mjs counts them).
  const BREAK_SHARDS = { full: { shards: 5, modes: 3 }, limited: { shards: 3, modes: 2 } };

  function shatter({ surface: surf = 'glass', intensity = 0.7, detail = null } = {}) {
    const i = clamp01(intensity);
    const s = surface(surf);
    // the crack: the first instant of the break, on either path
    const crack = { noiseMix: 1,
      // a stiff surface (its pitch barely bends) cracks brighter
      filter: { type: 'highpass', freq: vary(lerp(900, 2400, (s.bend - 0.8) / 0.18), 0.15), q: 0.8 },
      adsr: { a: 0.0005, d: vary(0.05, 0.25), s: 0, r: 0.04 },
      gain: vary(0.14 + 0.16 * i, 0.12) };
    const budget = MODES[surf] && BREAK_SHARDS[detail];
    if (!budget) {
      // No modes: the crack, and the pieces as bandpassed noise ticks.
      const ticks = [];
      for (let k = 0; k < 3; k++) {
        ticks.push({ noiseMix: 1, delay: 0.04 + (0.11 + 0.36 * i) * (k + rnd()) / 3,
          filter: { type: 'bandpass', freq: vary(s.freq * lerp(1.1, 2, rnd()), 0.15), q: Math.min(3, s.q * 0.6) },
          adsr: { a: 0.001, d: vary(s.decay * 0.4, 0.3), s: 0, r: 0.04 },
          gain: vary((0.3 + 0.35 * i) * (1 - 0.2 * k), 0.2) });
      }
      const end = Math.max(...ticks.map(t => t.delay + t.adsr.d + t.adsr.r));
      crack.gain *= 1.8;   // with nothing ringing under it, the crack carries the break
      return def('break', end + 0.05, [crack, ...ticks], 5);
    }
    const m = MODES[surf];
    const layers = [crack];
    // a harder break throws more pieces further apart in time
    const n = Math.max(2, Math.round(budget.shards * lerp(0.6, 1, i)));
    const span = lerp(0.12, 0.37, i);
    for (let k = 0; k < n; k++) {
      const l = modalLayer(surf, { intensity: i * lerp(1, 0.6, k / n), weight: lerp(0.4, 0, rnd()), limit: budget.modes, ring: lerp(0.5, 0.25, rnd()) });
      // the first is the thing itself, in the middle; the pieces are smaller, so
      // higher, and land to either side
      const up = k === 0 ? 1 : lerp(1.2, 1.9, rnd());
      for (const p of l.modes.partials) p.freq *= up;
      l.delay = k === 0 ? 0.002 : 0.03 + span * (k - 1 + rnd()) / Math.max(1, n - 1);
      l.pan = k === 0 ? 0 : (rnd() * 2 - 1) * 0.6;
      l.gain = vary(m.level * (0.1 + 0.13 * i) * lerp(1, 0.45, k / n), 0.12);
      layers.push(l);
    }
    const end = Math.max(...layers.map(l => (l.delay || 0) + l.adsr.d + l.adsr.r));
    return def('break', end + 0.05, layers, 5);
  }

  // ── CHOP ─────────────────────────────────────────────────────────────────────
  // Impact + blade transient + optional wet squelch. The single most reused
  // generator: every chop, cut, mince and tenderise in the game is this function
  // with different numbers.
  function chop({ material: mat = 'soft_food', intensity = 0.6, board = 'wood', state = null } = {}) {
    const m = material(mat, state);
    const i = clamp01(intensity);
    const b = surface(board);
    // Hard things ring the board; soft things thud into it.
    const bodyFreq = vary(b.freq * lerp(0.8, 1.15, m.hardness), 0.1);
    const bodyDecay = vary(b.decay * lerp(1.2, 0.7, m.hardness), 0.15);
    // The blade itself — bright, brief, and only really present on firm food.
    const bladeFreq = vary(lerp(2000, 6000, m.hardness), 0.1);

    return def('cook_chop', 0.45, [
      { waveform: 'triangle', freq: bodyFreq,
        pitchBend: { to: bodyFreq * 0.8, time: bodyDecay * 0.4 },
        fm: { rate: bodyFreq * vary(2.5, 0.2), depth: bodyFreq * lerp(0.3, 1.2, i) },
        filter: { type: 'lowpass', freq: vary(1800, 0.15), q: 1.2 },
        adsr: { a: 0.001, d: bodyDecay, s: 0, r: bodyDecay * 0.4 },
        gain: vary(0.18 + 0.22 * i * lerp(0.6, 1, m.density), 0.12) },
      m.hardness > 0.2 && { waveform: 'square', freq: bladeFreq,
        fm: { rate: bladeFreq * vary(3.5, 0.2), depth: bladeFreq * lerp(0.8, 2.2, m.hardness) },
        filter: { type: 'highpass', freq: 1800, q: 0.9 },
        adsr: { a: 0, d: vary(lerp(0.02, 0.08, m.hardness), 0.25), s: 0, r: 0.02 },
        gain: vary(0.05 + 0.12 * m.hardness * i, 0.18) },
      // Squelch. Wet food only, and it sits under everything else.
      m.moisture > 0.4 && { noiseMix: 1, delay: 0.004,
        filter: { type: 'lowpass', freq: vary(lerp(400, 900, m.moisture), 0.2), q: 2.2 },
        adsr: { a: 0.002, d: vary(0.07, 0.3), s: 0, r: 0.05 },
        gain: vary(0.09 * m.moisture * (0.5 + i), 0.2) },
    ]);
  }

  // ── SLICE / SCRAPE ───────────────────────────────────────────────────────────
  // Spreading butter, scouring a pan, dragging a spatula. Filtered noise with a
  // moving cutoff; the surface decides where the energy sits.
  function scrape({ surface: surf = 'metal', intensity = 0.5, duration = 0.5 } = {}) {
    const s = surface(surf);
    const i = clamp01(intensity);
    const dur = vary(duration, 0.15);
    const centre = vary(surf === 'wood' ? 700 : 2200, 0.2);
    return def('cook_scrape', dur + 0.2, [
      { noiseMix: 1,
        filter: { type: 'bandpass', freq: centre, q: lerp(0.8, 2.4, i) },
        vibrato: { rate: vary(lerp(3, 14, i), 0.25), depth: centre * 0.2 },
        adsr: { a: vary(0.04, 0.3), d: dur * 0.6, s: 0.5, r: 0.14 },
        gain: vary(0.07 + 0.09 * i, 0.15) },
      surf === 'metal' && { waveform: 'sine', freq: vary(1900, 0.2),
        fm: { rate: vary(4200, 0.2), depth: vary(700, 0.25) },
        filter: { type: 'bandpass', freq: 2100, q: 6 },
        adsr: { a: 0.02, d: dur * 0.5, s: 0.25, r: 0.12 },
        gain: vary(0.035 * (0.5 + i), 0.2) },
    ], 3);
  }

  // ── STIR ─────────────────────────────────────────────────────────────────────
  // Movement through a medium, plus the odd knock against the vessel. Thick things
  // are irregular and cling; thin things are smooth.
  function stir({ material: mat = 'liquid', vessel = 'metal', intensity = 0.5, state = null } = {}) {
    const m = material(mat, state);
    const i = clamp01(intensity);
    const dur = vary(lerp(0.7, 0.45, i), 0.15);
    const base = vary(lerp(90, 260, m.viscosity), 0.15);
    return def('cook_stir', dur + 0.25, [
      // The medium moving.
      { waveform: 'sine', freq: base,
        fm: { rate: base * vary(2, 0.25), depth: base * lerp(0.5, 2.5, m.viscosity) },
        filter: { type: 'lowpass', freq: vary(lerp(600, 1400, m.moisture), 0.2), q: 1.1 },
        adsr: { a: 0.05, d: dur * 0.7, s: 0.4, r: 0.15 },
        gain: vary(0.06 + 0.07 * i, 0.15) },
      { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(lerp(500, 1800, m.moisture), 0.25), q: 1.4 },
        // Thick mixtures pull irregularly; thin ones swish evenly.
        vibrato: { rate: vary(lerp(2.5, 9, m.viscosity), 0.3), depth: 200 },
        adsr: { a: 0.06, d: dur * 0.6, s: 0.35, r: 0.18 },
        gain: vary(0.05 + 0.06 * i * lerp(1, 0.6, m.viscosity), 0.18) },
      // One knock against the pot, placed somewhere in the stroke.
      rnd() < 0.55 && {
        waveform: 'triangle', freq: vary(surface(vessel).freq, 0.12), delay: vary(dur * 0.6, 0.4),
        filter: { type: 'bandpass', freq: surface(vessel).freq, q: surface(vessel).q },
        adsr: { a: 0.001, d: vary(0.09, 0.3), s: 0, r: 0.05 },
        gain: vary(0.07, 0.25) },
    ], 3);
  }

  // ── POUR ─────────────────────────────────────────────────────────────────────
  // Liquid leaving a vessel. Flow widens the spectrum; thick liquids pulse.
  function pour({ material: mat = 'liquid', flow = 0.6, duration = 0.9, state = null } = {}) {
    const m = material(mat, state);
    const f = clamp01(flow);
    const dur = vary(duration, 0.12);
    return def('cook_pour', dur + 0.25, [
      { noiseMix: 1,
        filter: { type: 'lowpass', freq: vary(lerp(700, 4200, f), 0.15), q: 0.9 },
        vibrato: { rate: vary(lerp(2, 7, m.viscosity), 0.3), depth: lerp(60, 300, m.viscosity) },
        adsr: { a: vary(0.05, 0.3), d: dur * 0.6, s: 0.55, r: 0.18 },
        gain: vary(0.07 + 0.08 * f, 0.15) },
      { waveform: 'sine', freq: vary(lerp(140, 320, f), 0.2),
        filter: { type: 'lowpass', freq: 500, q: 1 },
        adsr: { a: 0.04, d: dur * 0.5, s: 0.4, r: 0.15 },
        gain: vary(0.04 + 0.05 * f, 0.2) },
    ], 3);
  }

  // ── SIZZLE ───────────────────────────────────────────────────────────────────
  // Food meeting heat. A noise bed plus a burst field — heat drives density and
  // brightness, fat drives fine crackle, moisture drives irregular pops.
  //
  // FRY_CRACKLE from the spec is this generator at high heat with more bursts,
  // which is why there is no second function for it.
  function sizzle({ material: mat = 'wet_meat', heat = 0.6, duration = 1.2, state = null } = {}) {
    const m = material(mat, state);
    const h = clamp01(heat);
    const dur = vary(duration, 0.1);
    // 4 bursts a second at a bare simmer, ~26 at a hard sear.
    const count = Math.round(lerp(4, 26, h * (0.4 + 0.6 * m.moisture)) * dur);
    const bursts = Array.from({ length: Math.min(40, Math.max(2, count)) }, () => ({
      noiseMix: 1,
      delay: rnd() * dur,
      filter: { type: 'bandpass',
        freq: vary(lerp(1400, 6500, h) * lerp(1, 1.4, m.fat), 0.3),
        q: lerp(1.2, 3.4, m.fat) },
      adsr: { a: 0.001, d: vary(lerp(0.02, 0.09, m.moisture), 0.4), s: 0, r: 0.02 },
      gain: vary(lerp(0.02, 0.05, h) * lerp(0.7, 1.3, m.fat), 0.35),
    }));
    return def('cook_sizzle', dur + 0.3, [
      { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(lerp(1800, 5200, h), 0.15), q: 0.8 },
        adsr: { a: 0.08, d: dur * 0.7, s: 0.5, r: 0.25 },
        gain: vary(0.03 + 0.05 * h, 0.2) },
      ...bursts,
    ], 3);
  }

  // ── BOIL ─────────────────────────────────────────────────────────────────────
  // A liquid bed with bubble events over it. Simmer is sparse and low; a violent
  // boil is dense with real low-frequency weight.
  function boil({ heat = 0.5, duration = 1.4, material: mat = 'liquid', state = null } = {}) {
    const m = material(mat, state);
    const h = clamp01(heat);
    const dur = vary(duration, 0.1);
    const count = Math.round(lerp(3, 18, h) * dur);
    const bubbles = Array.from({ length: Math.min(28, Math.max(2, count)) }, () => {
      const f = vary(lerp(240, 1300, rnd()), 0.15);
      return {
        waveform: 'sine', freq: f, delay: rnd() * dur,
        pitchBend: { to: f * vary(1.35, 0.1), time: 0.05 },
        fm: { rate: f * vary(2.5, 0.3), depth: f * vary(0.6, 0.3) },
        adsr: { a: 0.002, d: vary(lerp(0.05, 0.2, m.viscosity), 0.4), s: 0, r: 0.05 },
        gain: vary(0.03 + 0.04 * h, 0.3),
      };
    });
    return def('cook_boil', dur + 0.3, [
      { noiseMix: 1,
        filter: { type: 'lowpass', freq: vary(lerp(220, 520, h), 0.2), q: 1.2 },
        adsr: { a: 0.1, d: dur * 0.7, s: 0.55, r: 0.3 },
        gain: vary(0.05 + 0.06 * h, 0.2) },
      ...bubbles,
    ], 3);
  }

  // ── The event vocabulary ─────────────────────────────────────────────────────
  //
  // One place mapping a semantic cooking event onto a generator. Anything that
  // emits this vocabulary — smithing, chemistry, repair — gets sound without
  // touching the generators above.
  // ── STREAM ───────────────────────────────────────────────────────────────────
  // A jet of liquid hitting a surface, scaled by how much pressure is behind it.
  //
  // This is the generator that proves the system isn't cooking-specific. The old
  // hand-authored version sounded identical whether you were bursting or barely
  // needed to go, because the only inputs were the surface and a phase. Pressure
  // is the interesting variable and it was the one missing: a full bladder is a
  // hard, high, tight jet that splatters; an almost-empty one is a low, loose,
  // intermittent dribble that barely reaches.
  //
  //   phase: 'start' | 'steady' | 'fade' | 'dribble'
  const STREAM_SURFACES = {
    water:    { main: 700, high: 3400, splash: 2300, body: 150, hiGain: 0.10, splashGain: 0.13 },
    concrete: { main: 900, high: 4200, splash: 3100, body: 120, hiGain: 0.13, splashGain: 0.17 },
    soft:     { main: 520, high: 2400, splash: 1500, body: 110, hiGain: 0.06, splashGain: 0.07 },
    body:     { main: 620, high: 2800, splash: 1800, body: 130, hiGain: 0.08, splashGain: 0.10 },
  };

  function stream({ surface: surf = 'water', intensity = 0.6, phase = 'steady', duration = 1.1 } = {}) {
    const s = STREAM_SURFACES[surf] || STREAM_SURFACES.water;
    const i = clamp01(intensity);
    const start = phase === 'start', fade = phase === 'fade', dribbling = phase === 'dribble';

    // Pressure raises the pitch of the jet, tightens it, and drives the splash.
    // A weak stream is broader, lower and quieter, and barely splatters at all.
    const jet = vary(s.main * lerp(0.62, 1.25, i), 0.06);
    const flutter = vary(lerp(11, 5, i), 0.2);   // slack streams wobble; hard ones are steady
    const gain = lerp(0.07, 0.30, i);

    if (dribbling) {
      // The tail. A few discrete spurts rather than a jet — and the fuller you
      // were, the longer it takes to finish, which is the joke doing real work.
      const spurts = Math.max(1, Math.round(lerp(1, 5, i)));
      return def('sfx_stream_dribble', 0.35 + spurts * 0.22, Array.from({ length: spurts }, (_, n) => ({
        noiseMix: 1,
        delay: n * vary(0.2, 0.35),
        filter: { type: 'bandpass', freq: vary(s.main * lerp(0.5, 0.85, i), 0.2), q: 1.3 },
        adsr: { a: 0.01, d: vary(0.1, 0.3), s: 0, r: 0.08 },
        gain: vary(gain * 0.5 * (1 - n / (spurts + 1)), 0.2),
      })), 3);
    }

    const dur = fade ? 1.3 : duration;
    return def(fade ? 'sfx_stream_fade' : 'sfx_stream', dur, [
      // The body of the jet.
      { noiseMix: 1, filter: { type: 'bandpass', freq: jet, q: lerp(0.4, 0.75, i) },
        tremolo: { rate: start ? flutter * 1.5 : flutter, depth: start ? 0.18 : lerp(0.16, 0.05, i) },
        adsr: fade ? { a: 0.05, d: 0.5, s: 0.15, r: 0.7 }
                   : { a: start ? 0.2 : 0.12, d: 0.1, s: 0.95, r: 0.22 },
        gain: fade ? gain * 0.8 : gain },
      // Airy edge — only really present once there's pressure behind it.
      i > 0.25 && { noiseMix: 1, filter: { type: 'highpass', freq: vary(s.high * lerp(0.7, 1.15, i), 0.1), q: 0.5 },
        adsr: fade ? { a: 0.05, d: 0.5, s: 0.1, r: 0.7 } : { a: start ? 0.06 : 0.14, d: 0.1, s: 0.92, r: 0.22 },
        gain: s.hiGain * i },
      // Splatter where it lands. A dribble doesn't splash.
      !fade && i > 0.3 && { noiseMix: 1, filter: { type: 'bandpass', freq: vary(s.splash, 0.12), q: 0.9 },
        tremolo: { rate: flutter * 1.7, depth: 0.25 },
        adsr: { a: start ? 0.14 : 0.12, d: 0.1, s: 0.85, r: 0.2 },
        gain: s.splashGain * i },
      // Low body of it striking the surface.
      !fade && { waveform: 'sine', freq: start ? s.body * 1.5 : s.body,
        pitchBend: start ? { to: s.body, time: 0.4 } : undefined,
        fm: { rate: s.body * 0.25, depth: s.body * 0.15 },
        adsr: { a: start ? 0.08 : 0.12, d: 0.1, s: 0.9, r: 0.22 },
        gain: 0.05 * lerp(0.5, 1, i) },
    ], 3);
  }

  // ── MICROWAVE ────────────────────────────────────────────────────────────────
  //
  // Not a loop — the audio engine's one-shots are the cheap path, and a cooking
  // session has no tick to ride anyway. Instead it's a short cue built from a
  // small number of turntable REVOLUTIONS: a steady mains hum with a slow wobble
  // riding it, plus one soft mechanical knock per revolution where the cracked
  // plate goes past the same point. Three of those reads as "it's running"
  // without pretending to run for the whole cook.
  function microwave({ revolutions = 3, intensity = 0.6, duration = 1.1, phase = 'running' } = {}) {
    const i = clamp01(intensity);

    // THE BEEP. Three short, flat, identical tones — the one sound in this file
    // that must NOT vary much, because a microwave finishing is a machine
    // announcing itself, not a physical event. The tiny wobble is the cheap
    // piezo drifting, nothing more.
    if (phase === 'done') {
      const tone = vary(2050, 0.015);
      const gap = 0.19;
      return def('cook_microwave_done', gap * 3 + 0.25, Array.from({ length: 3 }, (_, n) => ({
        waveform: 'square', freq: tone, delay: n * gap,
        filter: { type: 'bandpass', freq: tone, q: 6 },
        adsr: { a: 0.002, d: 0.02, s: 0.9, r: 0.02 },
        gain: 0.075,
      })), 5);
    }

    const spin = vary(duration, 0.1);          // one revolution
    const total = spin * revolutions;
    // Mains hum. 50 Hz and its harmonic, because that is what a transformer does.
    const hum = vary(50, 0.04);
    const layers = [
      { waveform: 'sawtooth', freq: hum,
        fm: { rate: hum * 2, depth: hum * lerp(0.5, 1.4, i) },
        filter: { type: 'lowpass', freq: vary(340, 0.15), q: 1.6 },
        // The slow wobble IS the turntable — one cycle per revolution.
        tremolo: { rate: 1 / spin, depth: 0.22 },
        adsr: { a: 0.06, d: 0.2, s: 0.9, r: 0.25 },
        gain: vary(0.05 + 0.05 * i, 0.12) },
      { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(1100, 0.2), q: 0.7 },
        tremolo: { rate: 1 / spin, depth: 0.3 },
        adsr: { a: 0.08, d: 0.2, s: 0.75, r: 0.3 },
        gain: vary(0.022 + 0.02 * i, 0.15) },
    ];
    // One knock per revolution, at the same point each time — a cracked plate
    // catching. Slightly varied so it isn't a metronome.
    for (let n = 0; n < revolutions; n++) {
      layers.push({
        waveform: 'triangle', freq: vary(220, 0.1), delay: n * spin + spin * 0.82,
        filter: { type: 'bandpass', freq: vary(300, 0.15), q: 2.2 },
        adsr: { a: 0.002, d: vary(0.05, 0.3), s: 0, r: 0.04 },
        gain: vary(0.05, 0.2),
      });
    }
    return def('cook_microwave', total + 0.3, layers, 3);
  }

  // ── FLATUS ───────────────────────────────────────────────────────────────────
  //
  // Pressure alone was not enough. Scaling one shape by intensity made every fart
  // the same fart, just longer and lower — and the whole comic value of the thing
  // is that you never quite know which one you're going to get.
  //
  // So there are two axes. PRESSURE (how badly you needed it) sets the register
  // and the length; STYLE picks the shape, and the shape is what makes it a joke
  // rather than a parameter. Styles are multipliers over the same generator, not
  // bespoke sounds — adding one is a row in this table, not a new function.
  //
  //   pitch    ×  base frequency          pulses  discrete bursts (1 = one continuous note)
  //   dur      ×  length                  buzz    × tremolo rate (low = flappy, high = tight)
  //   depth    ×  tremolo depth           noise   × the airy/wet layer
  //   bend     ×  how far the pitch falls  gain   × loudness
  //   min/max  what pressure it can occur at, so an empty gut can't produce a drone
  const FLATUS_STYLES = {
    // The classic. Mid register, decisive, over quickly.
    brassy:   { pitch: 1.00, dur: 1.00, buzz: 1.00, depth: 1.00, bend: 1.00, noise: 1.0, gain: 1.00, pulses: 1, min: 0.2, max: 1 },
    // High, thin, deeply undignified. Only when there's barely anything there.
    squeak:   { pitch: 2.05, dur: 0.45, buzz: 1.55, depth: 0.75, bend: 1.35, noise: 0.5, gain: 0.70, pulses: 1, min: 0,   max: 0.55 },
    // Long, low, and far too confident.
    drone:    { pitch: 0.80, dur: 1.85, buzz: 0.62, depth: 1.10, bend: 0.70, noise: 1.1, gain: 1.05, pulses: 1, min: 0.5, max: 1 },
    // Loose and flappy — the low buzz rate is what makes it sound wet.
    flutter:  { pitch: 0.88, dur: 1.25, buzz: 0.42, depth: 1.35, bend: 0.85, noise: 1.5, gain: 0.95, pulses: 1, min: 0.3, max: 1 },
    // Several separate reports. Ridiculous, and the best one.
    staccato: { pitch: 1.15, dur: 0.30, buzz: 1.25, depth: 0.90, bend: 1.10, noise: 0.8, gain: 0.90, pulses: 4, min: 0.35, max: 1 },
    // Two goes: a short one, a pause, then the real one.
    falter:   { pitch: 1.05, dur: 0.55, buzz: 1.10, depth: 1.00, bend: 1.00, noise: 1.0, gain: 0.85, pulses: 2, min: 0.25, max: 0.9 },
    // Almost no tone at all. Quiet, long, and the room finds out later.
    silent:   { pitch: 0.70, dur: 1.50, buzz: 0.30, depth: 0.45, bend: 0.60, noise: 3.2, gain: 0.32, pulses: 1, min: 0.2, max: 1 },
    // Fast, hard, aggressive. Needs real pressure behind it.
    ripper:   { pitch: 0.95, dur: 0.85, buzz: 1.85, depth: 1.25, bend: 1.20, noise: 1.2, gain: 1.20, pulses: 1, min: 0.6, max: 1 },
  };

  // Pick a style the current pressure can actually produce. Seeded, so the client
  // rebuilds whatever the server rolled.
  function pickFlatusStyle(i) {
    const eligible = Object.keys(FLATUS_STYLES).filter(k => i >= FLATUS_STYLES[k].min && i <= FLATUS_STYLES[k].max);
    if (!eligible.length) return 'brassy';
    return eligible[Math.floor(rnd() * eligible.length)];
  }

  function flatus({ intensity = 0.5, style = null } = {}) {
    const i = clamp01(intensity);
    const name = (style && FLATUS_STYLES[style]) ? style : pickFlatusStyle(i);
    const st = FLATUS_STYLES[name];

    // Pressure sets the register and length; the style bends both.
    const base = vary(lerp(120, 68, i) * st.pitch, 0.12);
    const one = vary(lerp(0.35, 1.25, i) * st.dur, 0.15);
    const gap = one * vary(0.55, 0.3);
    const gain = lerp(0.22, 0.55, i) * st.gain;

    // A multi-pulse style is the same note fired more than once, each a little
    // different and a little smaller — not a separate generator.
    const layers = [];
    for (let n = 0; n < st.pulses; n++) {
      const at = n * (one + gap);
      const fall = n / Math.max(1, st.pulses);          // later pulses run out of steam
      const f = vary(base * (1 - fall * 0.18), 0.07);
      layers.push({
        waveform: 'sawtooth', freq: f, delay: at || undefined,
        pitchBend: { to: f * vary(lerp(0.85, 0.62, i) / st.bend, 0.08), time: one * 0.9 },
        tremolo: { rate: vary(lerp(26, 13, i) * st.buzz, 0.2), depth: clamp01(lerp(0.75, 0.95, i) * st.depth) },
        filter: { type: 'lowpass', freq: vary(lerp(780, 580, i) * st.pitch, 0.12), q: 1.3 },
        adsr: { a: 0.01, d: 0.15, s: 0.7, r: lerp(0.12, 0.32, i) },
        gain: gain * (1 - fall * 0.3),
      });
      layers.push({
        noiseMix: 1, delay: at || undefined,
        filter: { type: 'bandpass', freq: vary(lerp(450, 320, i) * st.pitch, 0.15), q: 1.4 },
        tremolo: { rate: vary(lerp(21, 12, i) * st.buzz, 0.2), depth: 0.7 },
        adsr: { a: 0.01, d: 0.15, s: 0.5, r: 0.15 },
        gain: lerp(0.08, 0.22, i) * st.noise * (1 - fall * 0.3),
      });
    }

    const total = st.pulses * one + (st.pulses - 1) * gap;
    const cue = def('sfx_fart', total + 0.25, layers, 4);
    cue.style = name;   // surfaced so callers can narrate what happened
    return cue;
  }

  // ── INSTRUMENTS ──────────────────────────────────────────────────────────────
  //
  // A struck/plucked musical note, as opposed to everything above it, which is
  // noise made by objects. Same machinery, same layer vocabulary, same "the
  // server sends semantics and the client builds the sound" contract — a note on
  // the wire is `{instrument, note, velocity}`, about 40 bytes, and every ear in
  // the room rebuilds the identical voice locally.
  //
  // DELIBERATELY FREE OF `vary()`. Every other generator here jitters itself so
  // the ninth chop doesn't sound machine-stamped. A note must not: two people
  // standing in the same room have to hear the SAME performance, and they build
  // it independently from the same three numbers. There is no seed on the wire
  // because there is nothing random to reproduce.
  //
  // The classic FM insight the whole table rests on: a modulation index that
  // COLLAPSES across the note is what reads as struck. High index at the attack
  // is the hammer/mallet — bright, inharmonic, metallic — and as it falls the
  // tone settles toward its carrier and rings. `fm.depthTo` in audio-engine.js
  // does exactly this, which is why a piano costs a table row and not a synth.
  //
  //   ratio      modulator frequency as a multiple of the note. Integer ratios
  //              are harmonic (piano, organ); non-integer go bell/metallic.
  //   index      modulation index at the attack, scaled by velocity
  //   indexEnd   where it collapses to — the sustained timbre
  //   bright     how much harder playing opens the index (velocity → timbre,
  //              which is the difference between a keyboard and a piano)
  //   decay      seconds at C4; scaled by `stretch` across the range
  //   stretch    how much longer low notes ring than high ones (1 = not at all)
  //   hammer     gain of the noise transient at the attack. ZERO for the piano —
  //              see the note below; a mechanism click is the point on a music
  //              box and just grit on an upright
  //   wave       carrier waveform
  //
  // THERE IS NO `body` LAYER, AND THERE WAS. It stacked a second tone an OCTAVE
  // DOWN under the fundamental, meant as the soundboard. That is not what a
  // soundboard is: resonance sits at the note's own fundamental, and a tone at
  // half the frequency is a different note. It read exactly as what it was —
  // a second, lower thing ringing under every note and outlasting it, which is
  // what you hear as an echo. Deleted rather than retuned; the idea was wrong,
  // not the number. If a voice wants weight, it belongs in the index, not in a
  // second pitch.
  const INSTRUMENTS = {
    // Upright piano. Ratio 1 with a hard index collapse: the strike is bright
    // and complex, and a half-second later it is nearly a sine ringing out.
    // One layer, nothing under it and nothing on top. A piano note is one sound.
    piano:     { ratio: 1,    index: 2.6, indexEnd: 0.12, bright: 1.5, decay: 1.5, stretch: 2.4, hammer: 0,    wave: 'sine' },
    // Electric piano. Ratio 14:1 is the Rhodes trick — a high inharmonic
    // modulator over a sine gives the bell-in-the-attack that defines the sound.
    rhodes:    { ratio: 14,   index: 1.1, indexEnd: 0.04, bright: 2.2, decay: 1.9, stretch: 1.8, hammer: 0,    wave: 'sine' },
    // Music box / celeste. Non-integer ratio, very short bright attack, long
    // pure ring. The one voice where the mechanism SHOULD be audible.
    musicbox:  { ratio: 3.5,  index: 3.2, indexEnd: 0.02, bright: 1.2, decay: 2.6, stretch: 1.4, hammer: 0.06, wave: 'sine' },
    // Plucked string. Fast decay, index falls almost immediately, sawtooth
    // carrier for the buzz of a wound string.
    pluck:     { ratio: 2,    index: 1.8, indexEnd: 0.20, bright: 1.6, decay: 0.85, stretch: 1.9, hammer: 0.04, wave: 'sawtooth' },
    // Tonewheel-ish organ. No collapse at all (index sits where it starts) and
    // a long flat sustain, which is what makes it read as blown rather than hit.
    //
    // `sustain` is the held level, and it is what makes this voice possible at
    // all. Every other row here is STRUCK: the sound is over on its own schedule
    // and how long a finger sat there is not a question the note asks. A blown
    // voice is the opposite — the note lasts exactly as long as you hold it — and
    // until the panel could release a voice, the organ was a sustained instrument
    // in a struck-only harness, decaying under your hands with a `decay` number
    // standing in for a key nobody was reading.
    //
    // The presence of this key is the whole switch: a row without it takes the
    // struck envelope below, which is byte-for-byte what all five rows took before.
    organ:     { ratio: 1,    index: 0.5, indexEnd: 0.45, bright: 0.4, decay: 0.9, stretch: 1.1, hammer: 0,    wave: 'sine', sustain: 0.62, attack: 0.035 },
  };

  const SEMITONE = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

  // Local copy rather than an import: this file is loaded as a plain <script> in
  // the client and as ESM on the server, and audio-engine.js is browser-only.
  // Same formula, same A440 reference — a disagreement here would be inaudible
  // to one listener and out of tune to another.
  function noteFreq(note) {
    if (typeof note === 'number') return Number.isFinite(note) ? note : null;
    const m = /^([A-G][#b]?)(-?\d+)$/.exec(String(note || '').trim());
    if (!m || SEMITONE[m[1]] === undefined) return null;
    return 440 * Math.pow(2, (((parseInt(m[2], 10) + 1) * 12 + SEMITONE[m[1]]) - 69) / 12);
  }

  // ── One kind of instrument ───────────────────────────────────────────────────
  //
  // There were two instrument systems that could not share a voice: this table
  // (five voices, in code, ratio-relative, velocity reaching the timbre) and
  // `audio_instruments` in the DB (synth rows, absolute Hz, velocity reaching
  // only the level). A song could not use `piano` and a playable instrument
  // could not be authored without editing this file.
  //
  // `ratio`/`index`/`bright` closed the mechanical half of that: a row here is
  // now expressible as an ordinary layer config, so `note()` takes EITHER a named
  // code voice or a config somebody authored in the dev panel, and the tracker
  // can reach the code voices by name. One shape, two places to keep it.
  //
  // What a code voice still has that a config does not is `stretch` — decay that
  // scales with pitch — because that is per-note and a config is per-instrument.
  // A tracker step has its own length anyway, so it loses nothing it was using.
  function voiceConfig(name) {
    const ins = INSTRUMENTS[name];
    if (!ins) return null;
    return {
      waveform: ins.wave,
      fm: { ratio: ins.ratio, index: ins.index / ins.ratio, indexEnd: ins.indexEnd / ins.ratio,
        time: ins.decay * 0.25, bright: ins.bright },
      adsr: ins.sustain > 0
        ? { a: ins.attack ?? 0.02, d: Math.min(0.18, ins.decay * 0.2), s: ins.sustain, r: 0.13 }
        : { a: 0.002, d: ins.decay, s: 0, r: ins.decay * 0.35 },
      gain: 0.25,
    };
  }

  function note({ instrument = 'piano', note: n = 'C4', velocity = 0.75, config = null } = {}) {
    // An authored config takes the generic path: no pitch-stretched decay and no
    // hammer, because neither is expressible in a config and pretending otherwise
    // would make an authored instrument quietly not the thing that was authored.
    if (config) return noteFromConfig(config, n, velocity);
    const ins = INSTRUMENTS[instrument] || INSTRUMENTS.piano;
    const freq = noteFreq(n);
    if (freq == null) return null;
    const v = clamp01(velocity);

    // Decay stretched across the range: a bass note rings, a treble note doesn't.
    // Measured in octaves either side of C4 so the curve is musical, not linear
    // in Hz — an octave down should always be the same amount longer.
    const octaves = Math.log2(freq / 261.63);
    const decay = ins.decay * Math.pow(ins.stretch, -octaves / 2);

    // Velocity opens the modulation index. This is the whole reason a piano
    // sounds different played hard rather than just louder, and it costs one
    // multiply — the layer builder already sweeps the index for us.
    const idx = ins.index * (1 + (v - 0.5) * ins.bright);

    // Struck vs blown. A struck voice decays to nothing on its own schedule and
    // the panel fires and forgets it; a blown one holds at `sustain` until the key
    // comes up, so its decay is a short settle onto that level rather than the
    // whole life of the note. The struck branch is unchanged.
    const held = ins.sustain > 0;
    const env = held
      ? { a: ins.attack ?? 0.02, d: Math.min(0.18, decay * 0.2), s: ins.sustain, r: 0.13 }
      : { a: 0.002, d: decay, s: 0, r: decay * 0.35 };

    const cue = def(`note_${instrument}`, decay + 0.2, [
      // Carrier + collapsing modulator: the note itself.
      //
      // Written in the RATIO/INDEX spelling rather than in absolute Hz, which is
      // the change that finally lets these five voices be ordinary instrument
      // configs — the same shape `audio_instruments` rows are in, so a code voice
      // and an authored one are one kind of thing. `index` divides by `ratio`
      // because the engine's index is against the MODULATOR and the old `depth`
      // here was against the carrier; that division is what makes the two
      // spellings identical rather than merely similar, and regress asserts it.
      { waveform: ins.wave, freq,
        fm: { ratio: ins.ratio, index: idx / ins.ratio, indexEnd: ins.indexEnd / ins.ratio, time: decay * 0.25 },
        adsr: env,
        gain: (0.10 + 0.20 * v) },
      // Mechanism. A few milliseconds of filtered noise riding the attack. Only
      // for voices that genuinely have a mechanism you're meant to hear — on a
      // piano it is not "air", it is grit on the front of every note.
      ins.hammer > 0 && { noiseMix: 1,
        filter: { type: 'bandpass', freq: Math.min(freq * 6, 7000), q: 1.2 },
        adsr: { a: 0.001, d: 0.02, s: 0, r: 0.02 },
        gain: ins.hammer * (0.3 + 0.7 * v) },
    ], 6);
    // The player of the cue has to know whether to keep a handle for the keyup,
    // and the acoustics are this file's property — so the answer travels ON the
    // cue rather than making the panel import the table and ask a second time.
    if (held) cue.sustained = true;
    return cue;
  }

  // A note from an AUTHORED instrument config — a dev-panel row, or a code voice
  // that has been through voiceConfig(). The config decides the timbre; this only
  // supplies the two things a config cannot know, which are the pitch and how
  // hard it was struck.
  function noteFromConfig(config, n, velocity) {
    const freq = noteFreq(n);
    if (freq == null) return null;
    const v = clamp01(velocity);
    const adsr = config.adsr || { a: 0.005, d: 0.6, s: 0, r: 0.2 };
    const layer = { ...config, freq, velocity: v, gain: (config.gain ?? 0.25) * (0.4 + 0.6 * v) };
    const cue = def('note_authored', (adsr.d ?? 0.6) + (adsr.r ?? 0.2) + 0.1, [layer], 6);
    if ((adsr.s ?? 0) > 0) cue.sustained = true;
    return cue;
  }

  // ── FOOTSTEP ─────────────────────────────────────────────────────────────────
  //
  // One step, voiced by what is under it. Fired once per tile entered, so over a
  // walk it is the surface you are crossing rather than a sound effect — which is
  // the whole point: at the `log` rung the room description is abbreviated, and
  // this puts the ground back without spending a line on it.
  //
  //   hardness   0..1  how sharp and bright the strike is (paving vs turf)
  //   grit       0..1  loose material that scatters after the strike
  //   wetness    0..1  suck and slap — marsh, shallow water, a wet floor
  //   give       0..1  how much the surface absorbs; kills the tail
  //   resonance  0..1  a hollow cavity under the foot — boards, a grate, a deck
  //
  // The classes are ACOUSTIC, not places. `stone` is a pavement, a concrete
  // floor, a basalt flat and a redrock shelf, because at the resolution of a
  // footstep those are one sound. The terrain→class and floor→class mappings live
  // in the audio plugin, which owns the world's vocabulary; this file never learns
  // what `alkali` is.
  const FOOTSTEPS = {
    stone:   { hardness: 0.95, grit: 0.12, wetness: 0.0,  give: 0.05, resonance: 0.10 },
    gravel:  { hardness: 0.70, grit: 0.95, wetness: 0.0,  give: 0.25, resonance: 0.05 },
    sand:    { hardness: 0.15, grit: 0.75, wetness: 0.05, give: 0.80, resonance: 0.0  },
    dirt:    { hardness: 0.40, grit: 0.40, wetness: 0.10, give: 0.55, resonance: 0.05 },
    grass:   { hardness: 0.20, grit: 0.30, wetness: 0.20, give: 0.70, resonance: 0.0  },
    // The swish is most of it — a brush layer with almost no strike under it.
    scrub:   { hardness: 0.25, grit: 0.55, wetness: 0.10, give: 0.60, resonance: 0.0  },
    marsh:   { hardness: 0.10, grit: 0.05, wetness: 0.95, give: 0.85, resonance: 0.0  },
    water:   { hardness: 0.05, grit: 0.0,  wetness: 1.00, give: 0.70, resonance: 0.0  },
    // Fine powder. Almost no transient, a long soft hiss.
    ash:     { hardness: 0.10, grit: 0.65, wetness: 0.0,  give: 0.85, resonance: 0.0  },
    snow:    { hardness: 0.20, grit: 0.80, wetness: 0.30, give: 0.75, resonance: 0.0  },
    boards:  { hardness: 0.65, grit: 0.05, wetness: 0.0,  give: 0.20, resonance: 0.85 },
    carpet:  { hardness: 0.10, grit: 0.0,  wetness: 0.0,  give: 0.90, resonance: 0.05 },
    tile:    { hardness: 1.00, grit: 0.05, wetness: 0.0,  give: 0.0,  resonance: 0.35 },
    lino:    { hardness: 0.55, grit: 0.02, wetness: 0.0,  give: 0.30, resonance: 0.20 },
    metal:   { hardness: 0.90, grit: 0.05, wetness: 0.0,  give: 0.05, resonance: 1.00 },
  };

  const footing = s => FOOTSTEPS[s] || FOOTSTEPS.stone;

  // The footings whose strike is modal when the client asks for it, with how long
  // the floor rings against a free piece of the same material: a floor is big,
  // fixed down and damped, so a grate rings a third as long as a dropped pan.
  // `level` is on top of the material's, to match the plain strike it replaces.
  // Four modes at most, at every rung: this fires on nearly every move.
  const FOOT_MODES = {
    stone:  { mat: 'stone',   ring: 1.0, level: 1.38 },
    tile:   { mat: 'ceramic', ring: 0.3, level: 0.6 },
    metal:  { mat: 'metal',   ring: 0.3, level: 0.77 },
    boards: { mat: 'wood',    ring: 0.8, level: 0.83 },
  };

  // `intensity` is weight and pace — sneaking is low, running with a full pack is
  // high. It moves loudness AND brightness, because a heavy step is not simply a
  // louder light one.
  //
  // TWO PARAMETERS EXIST FOR LISTENING TO THIS FOR HOURS, and they are the
  // difference between a footstep system and a tapping noise:
  //
  //   foot   0|1  which foot. A real walk alternates, and two feet that are not
  //               quite the same weight is most of what stops a cadence reading
  //               as a loop. `vary()` alone cannot do this — random jitter is
  //               heard as noise, an alternating pair is heard as WALKING.
  //   wet    0..1 standing water on the surface, from the weather. This is how a
  //               step BLENDS with rain instead of sitting on top of it: in a
  //               downpour the ground is genuinely wet, so the step moves toward
  //               the rain's own spectrum rather than cutting through it.
  function footstep({ surface: surf = 'stone', intensity = 0.5, wet = 0, foot = 0, detail = null } = {}) {
    let f = footing(surf);
    const i = clamp01(intensity);
    const w = clamp01(wet);

    // Rain does not wet a carpet. Wetness only lands where weather reaches, and
    // the caller decides that — but a surface that is already soaking cannot get
    // wetter, so the two combine by taking the higher.
    const wetness = Math.max(f.wetness, w);
    // What the rain ADDS, which is nothing at all to a surface already under
    // water. Using `w` directly here was subtly wrong: it went on softening a
    // marsh that could not get any softer, so rain changed the sound of standing
    // water. Only the delta does anything.
    const added = Math.max(0, w - f.wetness);
    // Water on a hard surface deadens the strike and fills in the top end. That
    // is the whole acoustic reason a wet street sounds quieter than a dry one.
    const hardness = f.hardness * lerp(1, 0.78, added);

    // The trailing foot is fractionally lighter and lower. Small on purpose:
    // enough that the ear stops predicting it, not so much that you sound lame.
    const odd = foot ? 1 : 0;
    const footPitch = odd ? 0.94 : 1.03;
    const footGain = odd ? 0.88 : 1.0;

    // The strike. Hard surfaces are a crack; soft ones are a thud with no top end.
    const freq = vary(lerp(70, 240, hardness) * footPitch, 0.14);
    // Give shortens everything — a carpet swallows the tail the boards would ring.
    const decay = vary(lerp(0.16, 0.045, f.give) * lerp(0.8, 1.15, i), 0.18);

    // Shadowing the table's own fields for the rest of the function, so every
    // layer below reads the weather-adjusted values without threading them.
    f = { ...f, wetness, hardness };

    // The modal strike, on a floor that rings and a client that asked. Water on it
    // shortens the ring the way it deadens the plain strike.
    const fm = MODE_LIMIT[detail] && FOOT_MODES[surf];
    const modal = fm && {
      ...modalLayer(fm.mat, { intensity: i * footGain, weight: 0.8, limit: 4, ring: fm.ring * lerp(1, 0.6, added) }),
      gain: vary(MODES[fm.mat].level * fm.level * (0.05 + 0.10 * i) * lerp(0.55, 1, f.hardness) * footGain, 0.14),
    };
    if (modal) {
      for (const p of modal.modes.partials) p.freq *= footPitch;
      modal.modes.strike = 0;   // the contact layer below is the step's click already
    }

    return atLevel(def('step', modal ? Math.max(0.5, modal.adsr.d + 0.05) : 0.5, [
      modal || { waveform: 'triangle', freq,
        pitchBend: { to: freq * 0.62, time: decay * 0.6 },
        filter: { type: 'lowpass', freq: vary(lerp(500, 3000, f.hardness), 0.15), q: 1.1 },
        adsr: { a: 0.001, d: decay, s: 0, r: decay * 0.5 },
        gain: vary((0.05 + 0.10 * i) * lerp(0.55, 1, f.hardness) * footGain, 0.14) },

      // The contact itself — a few milliseconds of noise across the whole step,
      // which is what stops a soft surface being a pure tone with nothing on top.
      { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(lerp(450, 1700, f.hardness), 0.2), q: lerp(0.7, 1.6, f.hardness) },
        adsr: { a: 0.001, d: vary(lerp(0.05, 0.02, f.hardness), 0.25), s: 0, r: 0.03 },
        gain: vary((0.075 + 0.12 * i) * lerp(0.7, 1.1, f.grit + f.hardness * 0.4) * footGain, 0.18) },

      // The heel. On a hard floor most of a step you can hear is the shoe meeting it,
      // a short tick above the strike. Without it a step on stone or lino
      // was 12 dB quieter through a laptop's speaker than through headphones, so on
      // most machines the hardest floors were the quietest (sfx-lint, 2026-11-02).
      f.hardness > 0.4 && { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(lerp(1300, 2300, f.hardness), 0.15) * footPitch, q: 1.4 },
        adsr: { a: 0.0005, d: vary(0.014, 0.25), s: 0, r: 0.012 },
        gain: vary(0.2 * (f.hardness - 0.2) * (0.75 + 0.45 * i) * footGain, 0.18) },

      // Scatter. Loose material thrown forward and settling AFTER the strike, so
      // it is delayed — gravel that arrived with the impact would read as a hiss.
      f.grit > 0.2 && { noiseMix: 1, delay: vary(0.02, 0.4),
        filter: { type: 'bandpass', freq: vary(lerp(1100, 2200, f.grit), 0.2), q: 0.6 },
        adsr: { a: 0.004, d: vary(lerp(0.05, 0.16, f.grit), 0.3), s: 0, r: 0.07 },
        gain: vary(0.042 * f.grit * (0.5 + i), 0.22) },

      // Suck and slap. The low wobble is what makes marsh read as marsh rather
      // than as quiet gravel — mud releases the foot, it doesn't just absorb it.
      f.wetness > 0.15 && { noiseMix: 1, delay: vary(0.012, 0.3),
        filter: { type: 'lowpass', freq: vary(lerp(500, 1600, f.wetness), 0.25), q: 2.4 },
        vibrato: { rate: vary(lerp(6, 18, f.wetness), 0.3), depth: 180 },
        adsr: { a: 0.005, d: vary(lerp(0.06, 0.20, f.wetness), 0.3), s: 0, r: 0.09 },
        gain: vary(0.045 * f.wetness * (0.5 + i), 0.2) },

      // The cavity under the foot. A board floor and a steel walkway are the same
      // strike over a box; this layer IS the box, and it is why an interior
      // announces itself the moment you step inside.
      f.resonance > 0.1 && { waveform: 'sine', freq: vary(lerp(95, 190, f.hardness), 0.12), delay: 0.004,
        filter: { type: 'bandpass', freq: vary(lerp(180, 420, f.resonance), 0.2), q: lerp(2, 7, f.resonance) },
        adsr: { a: 0.002, d: vary(lerp(0.07, 0.26, f.resonance), 0.22), s: 0, r: 0.10 },
        gain: vary(0.035 * f.resonance * (0.6 + i), 0.18) },
    ], 3), STEP_LEVEL);
  }

  // ── DOOR ─────────────────────────────────────────────────────────────────────
  //
  // Opening and closing, off the door's OWN authored `door_type` — the field has
  // been on every door in the game since long before this existed, so a door makes
  // the right noise with nothing new authored anywhere. Same rule as terrain: the
  // class is derived from what the world already records.
  //
  //   mass      0..1  how much door there is — sets register and how long it takes
  //   ring      0..1  metal. sheet steel and bars ring; a hung panel does not
  //   rattle    0..1  slack in the fitting. the entire character of a cheap door
  //   scrape    0..1  the leaf dragging on its track or its frame
  //   latch     0..1  how much hardware there is to click at the end
  //
  // The two acts are NOT two tables. A close is the same door with the impact at
  // the END of the movement instead of the beginning, which is exactly what the
  // thing sounds like — and it means a new door type is one row, not two.
  const DOORS = {
    basic:      { mass: 0.45, ring: 0.10, rattle: 0.20, scrape: 0.25, latch: 0.70 },
    standard:   { mass: 0.45, ring: 0.10, rattle: 0.20, scrape: 0.25, latch: 0.70 },
    // Loose in the frame and complaining about it. The one players meet most in
    // the cheap parts of town, and it should tell them that before they look.
    shoddy:     { mass: 0.30, ring: 0.05, rattle: 0.95, scrape: 0.60, latch: 0.35 },
    reinforced: { mass: 1.00, ring: 0.55, rattle: 0.05, scrape: 0.20, latch: 1.00 },
    // A rolling shutter: all travel, barely any latch, and a long way down.
    shutter:    { mass: 0.75, ring: 0.80, rattle: 0.55, scrape: 0.95, latch: 0.15 },
    grate:      { mass: 0.55, ring: 1.00, rattle: 0.70, scrape: 0.40, latch: 0.55 },
  };

  const doorKind = d => DOORS[d] || DOORS.basic;

  // `state` is 'open' | 'close', and 'powered' rides in as a separate flag rather
  // than a third state, because a powered door still opens AND closes.
  function door({ surface: kind = 'basic', intensity = 0.5, state = 'open', powered = false } = {}) {
    const d = doorKind(kind);
    const closing = state === 'close';
    const i = clamp01(intensity);

    // Travel time. Heavy doors are slow; a powered one is smooth and unhurried.
    const travel = vary(lerp(0.28, 0.62, d.mass) * (powered ? 1.25 : 1), 0.15);
    // A close lands its impact at the end of the swing; an open leads with the
    // latch coming free and then moves.
    const hitAt = closing ? travel : 0.004;
    const bodyFreq = vary(lerp(180, 62, d.mass), 0.12);

    const layers = [
      // The leaf moving. Present in both directions and the longest thing here.
      { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(lerp(380, 1500, d.scrape), 0.2), q: lerp(0.9, 2.2, d.scrape) },
        vibrato: { rate: vary(lerp(3, 11, d.rattle), 0.3), depth: lerp(40, 260, d.rattle) },
        adsr: { a: vary(0.03, 0.3), d: travel * 0.7, s: 0.45, r: 0.12 },
        gain: vary((0.020 + 0.030 * d.scrape) * (0.6 + 0.5 * i), 0.18) },

      // The impact — the jamb on a close, the door coming off the latch on an open.
      { waveform: 'triangle', freq: bodyFreq, delay: hitAt,
        pitchBend: { to: bodyFreq * 0.7, time: 0.05 },
        filter: { type: 'lowpass', freq: vary(lerp(700, 2600, d.ring), 0.18), q: 1.3 },
        adsr: { a: 0.001, d: vary(lerp(0.06, 0.22, d.mass), 0.2), s: 0, r: 0.09 },
        // A close is decisive; an open is the quieter half of the pair.
        gain: vary((closing ? 0.10 : 0.055) + 0.09 * i * d.mass, 0.15) },

      // The contact. The leaf meeting the jamb (or leaving the strike plate) is a
      // crack well above the body; the body alone was a thud a laptop barely plays.
      { noiseMix: 1, delay: hitAt,
        filter: { type: 'bandpass', freq: vary(lerp(1100, 2600, Math.max(d.ring, 1 - d.mass)), 0.2), q: 1.1 },
        adsr: { a: 0.0005, d: vary(lerp(0.02, 0.045, d.mass), 0.2), s: 0, r: 0.02 },
        gain: vary(((closing ? 0.07 : 0.035) + 0.05 * i) * (0.6 + 0.6 * d.mass), 0.18) },

      // Metal. Bars and sheet steel ring on well after the strike.
      d.ring > 0.3 && { waveform: 'sine', freq: vary(lerp(600, 2100, d.ring), 0.2), delay: hitAt + 0.006,
        fm: { rate: vary(2400, 0.2), depth: vary(420, 0.25) },
        filter: { type: 'bandpass', freq: vary(1700, 0.2), q: 7 },
        adsr: { a: 0.002, d: vary(lerp(0.10, 0.42, d.ring), 0.25), s: 0, r: 0.18 },
        gain: vary(0.030 * d.ring * (0.5 + i), 0.2) },

      // Slack. A cheap door knocks about in its frame for a moment afterwards, and
      // this layer is most of what makes `shoddy` funny.
      d.rattle > 0.3 && { waveform: 'square', freq: vary(lerp(120, 260, d.rattle), 0.2), delay: hitAt + vary(0.05, 0.4),
        filter: { type: 'bandpass', freq: vary(900, 0.25), q: 3.2 },
        tremolo: { rate: vary(lerp(9, 22, d.rattle), 0.25), depth: 0.8 },
        adsr: { a: 0.004, d: vary(0.16 * d.rattle, 0.3), s: 0, r: 0.10 },
        gain: vary(0.022 * d.rattle * (0.5 + i), 0.22) },

      // Hardware. The click at the end of a close, the clack at the start of an open.
      d.latch > 0.2 && { waveform: 'square', freq: vary(2600, 0.15), delay: closing ? travel + 0.03 : 0,
        filter: { type: 'highpass', freq: 1600, q: 1.1 },
        adsr: { a: 0.0005, d: vary(0.022, 0.3), s: 0, r: 0.02 },
        gain: vary(0.030 * d.latch, 0.2) },

      // A servo, where there is one to hear. Deliberately quiet: it is a tell that
      // the door is powered, not a machine noise in its own right.
      powered && { waveform: 'sawtooth', freq: vary(220, 0.1),
        fm: { rate: vary(440, 0.15), depth: vary(90, 0.2) },
        filter: { type: 'bandpass', freq: vary(700, 0.2), q: 4 },
        adsr: { a: 0.02, d: travel * 0.6, s: 0.6, r: 0.14 },
        gain: vary(0.018 * (0.6 + 0.5 * i), 0.15) },
    ];

    return atLevel(def(closing ? 'door_close' : 'door_open', travel + 0.45, layers, 3), DOOR_LEVEL);
  }

  // ── KNOCK ────────────────────────────────────────────────────────────────────
  //
  // Knuckles on a shut door: rap-rap, a beat, rap. Each rap is the leaf's body thudding (pitched by its mass, so a
  // reinforced door is a dull thump and a shoddy one a hollow clack) and the knuckle's contact on top of it; a
  // cheap door rattles in its frame after each. Somebody wants in.
  function knock({ surface: kind = 'basic', intensity = 0.6 } = {}) {
    const d = doorKind(kind), i = clamp01(intensity);
    const gap = vary(0.17, 0.12), hits = [0, gap, gap * 2 + vary(0.16, 0.2)];
    const layers = [];
    hits.forEach((at, n) => {
      const g = (n === 2 ? 1.1 : 0.9) * (0.6 + 0.6 * i), body = vary(lerp(210, 95, d.mass), 0.08);
      layers.push(
        { waveform: 'triangle', freq: body, delay: at, pitchBend: { to: body * 0.78, time: 0.04 },
          filter: { type: 'lowpass', freq: vary(lerp(1400, 700, d.mass), 0.15), q: 1.4 },
          adsr: { a: 0.001, d: vary(lerp(0.07, 0.13, d.mass), 0.15), s: 0, r: 0.05 },
          gain: vary(0.13 * g, 0.12) },
        { noiseMix: 1, delay: at,
          filter: { type: 'bandpass', freq: vary(lerp(1900, 1100, d.mass), 0.15), q: 1.3 },
          adsr: { a: 0.0005, d: vary(0.025, 0.2), s: 0, r: 0.02 },
          gain: vary(0.08 * g, 0.15) },
        d.rattle > 0.3 && { waveform: 'square', freq: vary(lerp(140, 240, d.rattle), 0.2), delay: at + 0.02,
          filter: { type: 'bandpass', freq: vary(850, 0.2), q: 3 },
          tremolo: { rate: vary(18, 0.2), depth: 0.8 },
          adsr: { a: 0.003, d: vary(0.07 * d.rattle, 0.25), s: 0, r: 0.05 },
          gain: vary(0.02 * d.rattle * g, 0.2) },
      );
    });
    return atLevel(def('door_knock', hits[2] + 0.35, layers, 3), DOOR_LEVEL);
  }

  // ── LOCK ─────────────────────────────────────────────────────────────────────
  //
  // The MECHANISM, not the leaf. A door and its lock are two separate sounds
  // because they are two separate things — you can hear a bolt thrown on a door
  // that never moves, and that is most of what makes a locked door legible.
  //
  // Keyed by lock family, derived from the door's own `lock:<family>` tag, which
  // has been authored on every locked door in the game since long before this.
  // Nothing new is authored; an unknown family falls back to a plain deadbolt.
  //
  //   bolt        0..1  how much steel moves, and how far
  //   electronic  0..1  how much of the sound is a TONE rather than metal
  //   pitch       ×     the family's register
  //   travel      s     how long the mechanism takes to do its work
  //
  // THREE cues, and the third is the one that earns its place. `denied` is a
  // refusal you can HEAR — at the log rung a lock that turns you away and a lock
  // that opens must not be the same sound, or a player is reading the log to find
  // out whether the door in front of them just worked.
  const LOCKS = {
    deadbolt:     { bolt: 0.85, electronic: 0.0,  pitch: 1.00, travel: 0.20 },
    // The common electronic lock. A soft click over a held tone.
    hololock:     { bolt: 0.25, electronic: 0.85, pitch: 1.30, travel: 0.28 },
    keycardlock:  { bolt: 0.35, electronic: 0.70, pitch: 1.15, travel: 0.22 },
    // A domestic privacy catch. Barely any mechanism at all.
    privacylock:  { bolt: 0.30, electronic: 0.15, pitch: 1.45, travel: 0.12 },
    viplock:      { bolt: 0.40, electronic: 0.95, pitch: 1.55, travel: 0.30 },
    yachtlock:    { bolt: 0.55, electronic: 0.60, pitch: 1.20, travel: 0.24 },
    // Institutional. Heavy, slow, and audibly not interested in your opinion.
    longwatch:    { bolt: 0.95, electronic: 0.45, pitch: 0.80, travel: 0.38 },
    detentionlock:{ bolt: 1.00, electronic: 0.35, pitch: 0.70, travel: 0.45 },
    // A shop shutter's padlock: a chain and a hasp, no electronics whatsoever.
    shopshutter:  { bolt: 0.75, electronic: 0.0,  pitch: 1.10, travel: 0.18 },
  };

  const lockKind = l => LOCKS[l] || LOCKS.deadbolt;

  function lock({ surface: family = 'deadbolt', state = 'lock', intensity = 0.5 } = {}) {
    const L = lockKind(family);
    const i = clamp01(intensity);
    const denied = state === 'denied';
    const opening = state === 'unlock';
    const dur = vary(L.travel * (denied ? 0.6 : 1), 0.12);
    // Engaging rises and settles; releasing falls away. A denied attempt is the
    // mechanism starting and stopping — the tell is that it never resolves.
    const base = vary(lerp(320, 900, L.electronic) * L.pitch, 0.1);
    const end = denied ? base * 0.55 : (opening ? base * 0.78 : base * 1.22);

    return atLevel(def(`lock_${denied ? 'denied' : opening ? 'unlock' : 'lock'}`, dur + 0.4, [
      // The bolt. Steel sliding and seating.
      L.bolt > 0.1 && { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(lerp(900, 2600, 1 - L.electronic), 0.2), q: lerp(1.2, 3.0, L.bolt) },
        adsr: { a: 0.003, d: dur * 0.55, s: 0.3, r: 0.08 },
        gain: vary(0.035 * L.bolt * (0.5 + i), 0.18) },
      // It seating home — the definite end of the movement. Absent on a refusal,
      // because nothing seated.
      !denied && L.bolt > 0.1 && { waveform: 'triangle', freq: vary(lerp(240, 90, L.bolt), 0.12), delay: dur,
        filter: { type: 'lowpass', freq: vary(1400, 0.2), q: 1.6 },
        adsr: { a: 0.001, d: vary(lerp(0.05, 0.16, L.bolt), 0.2), s: 0, r: 0.07 },
        gain: vary(0.055 * L.bolt * (0.6 + i), 0.15) },
      // The electronics. A held tone that resolves up, down, or not at all.
      L.electronic > 0.1 && { waveform: 'sine', freq: base,
        pitchBend: { to: end, time: dur * 0.8 },
        fm: { rate: base * vary(2, 0.15), depth: base * 0.18 },
        filter: { type: 'bandpass', freq: base, q: 5 },
        adsr: { a: 0.008, d: dur * 0.7, s: 0.5, r: 0.14 },
        gain: vary(0.040 * L.electronic * (0.6 + 0.4 * i), 0.12) },
      // A refusal buzzes. Short, flat, and unmistakably a no — the one cue here
      // that has to survive being heard rather than read.
      denied && { waveform: 'square', freq: vary(base * 0.42, 0.08), delay: dur * 0.5,
        filter: { type: 'lowpass', freq: vary(1100, 0.2), q: 2.0 },
        tremolo: { rate: vary(26, 0.15), depth: 0.9 },
        adsr: { a: 0.004, d: vary(0.16, 0.2), s: 0, r: 0.06 },
        gain: vary(0.055, 0.15) },
    ], 3), LOCK_LEVEL);
  }

  // ── ALARM ────────────────────────────────────────────────────────────────────
  //
  // An intruder alarm has two voices and they are not the same sound at two
  // volumes. The ENTRY CHIRP is the box being polite: it knows somebody has come
  // through the door and it is giving the keyholder their window. The SIREN is
  // what happens when that window closes. Everything about the first is designed
  // to be ignorable and everything about the second is designed not to be, so
  // they are built separately rather than as one cue with a gain on it.
  //
  // ⚠ NO TREMOLO FASTER THAN ~20 Hz AND NO GATE. The photosensitivity rule the
  // drug FX are held to is about LIGHT, but the siren drives a screen pulse at
  // the other end of this feature, and a cue that stutters invites a visual that
  // stutters with it. The siren SWEEPS — a continuous two-tone climb and fall,
  // which is also what the real article does.
  //
  // `intensity` is the alarm's own model, 0 for a bell box somebody's cousin
  // fitted and 1 for the thing a bonded courier's depot wears. It buys pitch and
  // bite, never duration: how long you have is the SERVER's business and this
  // file must not imply an answer to it.
  const ALARM_LEVEL = 4.2;   // as lock, from a thing built to be heard

  function alarm({ state = 'warn', intensity = 0.5 } = {}) {
    const i = clamp01(intensity);
    const siren = state === 'siren';

    // The chirp. One short square blip with a hard edge — the cheapest sound a
    // panel can make, and deliberately a little bit nasty, because it is counting.
    if (!siren) {
      const f = vary(lerp(1750, 2450, i), 0.04);
      return atLevel(def('alarm_warn', 0.34, [
        { waveform: 'square', freq: f,
          filter: { type: 'bandpass', freq: f, q: 7 },
          adsr: { a: 0.002, d: 0.055, s: 0.55, r: 0.05 },
          gain: vary(0.045 * (0.6 + 0.4 * i), 0.1) },
        // Its own second harmonic, quietly — what stops it reading as a test tone.
        { waveform: 'sine', freq: f * 2,
          filter: { type: 'bandpass', freq: f * 2, q: 9 },
          adsr: { a: 0.003, d: 0.05, s: 0.3, r: 0.04 },
          gain: vary(0.014 * i, 0.15) },
        // The relay behind the fascia. A physical click under an electronic
        // sound is the whole difference between a panel and a phone.
        { noiseMix: 1,
          filter: { type: 'bandpass', freq: vary(3200, 0.2), q: 2.4 },
          adsr: { a: 0.001, d: 0.012, s: 0, r: 0.02 },
          gain: vary(0.018, 0.2) },
      ], 4), ALARM_LEVEL);
    }

    // The siren. Two tones a fifth apart sweeping up and back down together, so
    // the interval holds while the pitch moves — that fixed interval is why a
    // real siren sounds urgent rather than merely loud.
    const lo = vary(lerp(620, 820, i), 0.05);
    const hi = lo * 1.5;
    const sweep = vary(lerp(0.85, 0.52, i), 0.1);   // a better box cycles faster
    return atLevel(def('alarm_siren', sweep * 2 + 0.5, [
      { waveform: 'sawtooth', freq: lo,
        pitchBend: { to: lo * 1.9, time: sweep },
        filter: { type: 'bandpass', freq: lo * 1.6, q: 3.2 },
        adsr: { a: 0.02, d: sweep, s: 0.85, r: 0.3 },
        gain: vary(0.055 * (0.7 + 0.3 * i), 0.1) },
      { waveform: 'square', freq: hi,
        pitchBend: { to: hi * 1.9, time: sweep },
        filter: { type: 'bandpass', freq: hi * 1.4, q: 4.0 },
        adsr: { a: 0.02, d: sweep, s: 0.8, r: 0.3 },
        gain: vary(0.038 * (0.7 + 0.3 * i), 0.1) },
      // The room it is in. A siren indoors is mostly the walls giving it back,
      // and without this it sounds like a siren on headphones.
      { noiseMix: 1, delay: 0.04,
        filter: { type: 'bandpass', freq: vary(1500, 0.25), q: 1.1 },
        tremolo: { rate: vary(6.5, 0.2), depth: 0.5 },
        adsr: { a: 0.05, d: sweep * 1.6, s: 0.5, r: 0.4 },
        gain: vary(0.020 * i, 0.2) },
    ], 8), ALARM_LEVEL);
  }

  // ── BIRDS ────────────────────────────────────────────────────────────────────
  //
  // ⚠ THIS FILE MAKES THE SOUND AND DOES NOT OWN HOW OFTEN IT PLAYS. That belongs
  // to the behaviour layer (client/shared/birds.js and the species table beside it),
  // and it is a DESIGN CONSTRAINT rather than a tuning preference: bird calls must
  // stay rare. The rule this file already states for footsteps applies harder here,
  // because a bird is ambient and a footstep is something you did — "a quiet sound
  // repeated identically is more irritating than a loud one that varies", and no
  // amount of vary() rescues a cue that fires every six seconds for as long as you
  // stand in a park.
  //
  // ⚠ AND THE BUDGET IS SHARED ACROSS EVERY SPECIES, NOT HELD PER SPECIES. Five
  // birds each independently "uncommon" is a bird calling constantly — the same
  // arithmetic error as five per-species face caps summing past one face budget.
  // One allowance, spent nearest-first, is the only version that holds.
  //
  // ⚠ AND RARE MEANS BURSTS SEPARATED BY SILENCE, NOT AN EVEN TRICKLE. A flock
  // calls in a flurry and then shuts up for a minute, which is both what geese
  // actually do and the thing that keeps a rare sound an EVENT: a metronomic call
  // at the same low rate is heard as background noise within about a minute, and
  // background noise is exactly the fatigue this is avoiding.
  //
  // ⚠ A CALL PAST ITS BUDGET IS DROPPED, NEVER QUEUED — the footstep rule, for the
  // footstep reason: a queue turns a busy moment into a burst that runs on after
  // the thing that caused it has gone.
  //
  // A bird call is a THROAT, and that is the whole reason it is generated rather
  // than sampled: a syrinx is a resonant tube driven by a rough, unstable source,
  // which is the one thing FM through a formant bank is genuinely good at. The
  // failure mode to design against is not "it sounds cheap" — it is that every
  // synthesised animal drifts toward the same brassy blat, and a goose, a gull
  // and a pigeon then differ only in pitch.
  //
  // ⚠ THE FORMANTS ARE THE SPECIES, NOT THE FUNDAMENTAL. Transposing one voice up
  // and down gives you a small goose and a big goose. What separates a nasal honk
  // from a mournful mew from a soft coo is WHERE the resonances sit and how hard
  // the source is driven through them — so `f0` is the least interesting number
  // in each row, and two species may share it.
  //
  // ⚠ AND THE PITCH MUST NOT BE STABLE. An oscillator holding a note reads as an
  // instrument however good the timbre is. Every voice here falls through the
  // call and carries a little jitter, because what a bird is doing is expelling
  // air through a tube that is changing shape, and the fall is the tell.
  //
  // One row per voice; the other four species land here as rows, not as code.
  const BIRD_VOICES = {
    // The Canada goose. Loud, nasal, brassy and slightly ugly — the brief was
    // "if someone hears it without being told, they should think: that's a
    // goose", which rules out anything clean, tuned or pretty.
    goose: {
      // ⚠ EVERY NUMBER HERE IS MEASURED OFF FIVE REFERENCE RECORDINGS, not chosen.
      // scripts/audio/birdfit.mjs re-runs the measurement; the notes below say what
      // each one was before and why the reference disagreed, because four of the
      // six were wrong in a way that sounded deliberate.
      f0: 150,          // references cluster at 133 and 169; 205 was well above both
      drop: 0.35,       // MEASURED FLAT (133->135, 167->169). The 2.1 semitones here
                        // before came from the brief, and no reference does it.
      dropTime: 0.12,
      // ⚠ RATIO 1, AND THIS IS THE WHOLE 'IT SOUNDS METALLIC' BUG. At ratio 3 the
      // modulator sits three times the carrier, so the sidebands land on harmonics
      // 1, 4, 7, 10, 13 and NOTHING BETWEEN — a sparse comb, which is exactly what
      // a struck bell is. Every reference has all twenty harmonics present. At
      // ratio 1 a sideband lands on every one.
      ratio: 1,
      // ⚠ HIGH, AND MEASURED SO. The reference carries real energy out to h16 (h10 is
      // 0.32 of the peak, h16 is 0.20), and an index only spreads sidebands about
      // index+1 harmonics either side — at 4.2 the call died by h8 and read as dull
      // and small. This is the number that fills the top of the spectrum.
      index: 11,          // enough spread to reach h16; the formants do the shaping
      indexEnd: 6,
      op2: 2,           // integer, and low — a second sparse comb is the same bug again
      op2Index: 1.1, op2End: 0.35,
      modWave: 'sine',
      drive: 0.34,
      // Measured: the peak harmonic is h5-h6 with h1 at 0.08-0.14, which puts the
      // resonances at roughly 800, 1400 and 2080 Hz. The 2550 and 3700 bands that
      // were here are above anything the references carry — 5k-8k is under 1% of
      // their energy.
      // ⚠ DO NOT DELETE THE TOP BAND. It was cut once on the grounds that the
      // references carry nothing up there, and that reading was wrong: reference 01
      // has 31% of its energy in 2-5 kHz. Cutting it dropped the spectral centroid
      // to 862 Hz against the references' 1343, which is audible as the call being
      // BASSIER than a goose - reported by ear before it was measured.
      // ⚠ THE BANK TILTS UPWARD — F1 IS NOT THE LOUDEST BAND. With the gains falling
      // 1/.85/.72/.5 the first formant dominated and held the spectral centroid at
      // 853 Hz against the references' 1343, which is what 'it sounds bassier than it
      // should' measures as. Tilting the weight onto F2/F3 moves it to 1416 without
      // touching a single frequency.
      formants: [{ freq: 670, q: 3.0, gain: 1 }, { freq: 1420, q: 3.2, gain: 0.9 },
        { freq: 2150, q: 2.6, gain: 1 }, { freq: 3050, q: 2.2, gain: 0.8 }],
      // ⚠ THE HONK SWELLS — the loudest moment is 44-72% of the way THROUGH it, so
      // the attack is 75-115 ms and not the 11 ms that was here. This is the other
      // half of 'metallic': a step into a resonator bank is a STRIKE, and a struck
      // resonator is a bell however well the spectrum is tuned.
      adsr: { a: 0.075, d: 0.02, s: 0.88, r: 0.03 },
      // ⚠ BREATHINESS IS NOISE THROUGH THE SAME THROAT, not a burst in front of it.
      // A separate noise layer at the attack is a CLICK; what makes a voice breathy
      // is noise mixed with the harmonic source and shaped by the same resonances,
      // which is what noiseMix on the tone layer does. Measured: the references leak
      // 25.3% of their energy between the harmonics and a pure oscillator leaks none.
      // ⚠ HALF THE LAYER IS NOISE, and that is not a typo. Measured against the
      // references it takes 0.5 to reach their 25% inter-harmonic energy; at 0.16 the
      // call measured 9% and was reported by ear as not breathy enough. A goose is
      // not a clean oscillator with a puff in front of it.
      breathMix: 0.5,
      // ⚠ SHORT, BECAUSE A GAP IS WORSE THAN NO ASPIRATION. At 0.055 the breath had
      // finished before the voice started and the envelope measured a HOLE in the middle
      // of its own attack (0.37, 0.21, 0.09, 0.49 where the references climb 0.27, 0.48,
      // 0.77, 0.84) - breath, silence, honk. The breath has to still be sounding when the
      // voice arrives. Closing this was the single largest improvement in the fit.
      onset: 0.012,     // how long the breath has to itself before the voice starts
      breath: 1100,
      grunt: 0.30,
      jitter: 18,
      vibRate: 6,       // Hz. 4-7 is a voice; anything near 20 is an LFO and sounds like one.
      // ⚠ THE CUE IS SHORTER THAN THE SOUND, and that is not a mistake. A Q-3
      // resonator bank RINGS after its source stops, so the audible tail runs well
      // past the note: at dur 0.21 the call measured 348 ms against a reference of
      // 161. Fit the MEASURED length, never the authored one.
      dur: 0.03,        // measures ~175 ms; references are 145-170 ms of sound
    },

    // The goose's OTHER call: the long, dark honk, where the row above is the short
    // bright contact bark. Measured off a sixth reference (SoundBible 611844731):
    // f0 133.5 Hz and flat, the 7th harmonic (~935 Hz) twice as strong as anything
    // else, almost nothing above h9, centroid 949 Hz against the bark's 1343, and
    // 260 ms long, swelling to its peak 70% of the way through.
    // ⚠ A SECOND ROW, NOT A RETUNE. The bark was tuned to five references and
    // pulled darker once already and reported as too bassy; real geese use both
    // calls, so `voice: 'goose'` picks between them (GOOSE_HONK_SHARE).
    goose_honk: {
      f0: 134,
      drop: 0.3,
      dropTime: 0.2,
      ratio: 1,
      // Lower than the bark's 11: the reference has no energy past h9, so the
      // sidebands only need to reach about h10.
      index: 7,
      indexEnd: 4.5,
      op2: 2,
      op2Index: 0.8, op2End: 0.3,
      modWave: 'sine',
      drive: 0.28,
      // ONE dominant band on h7 with h8 beside it, which is the nasal honk colour.
      // The weak low band holds h1 and h5-h6 at their measured 0.2-0.28.
      formants: [{ freq: 520, q: 2.2, gain: 0.3 }, { freq: 950, q: 5.5, gain: 1 },
        { freq: 1500, q: 3.0, gain: 0.12 }],
      // Slow swell (peak ~70% through), then a fast fall.
      adsr: { a: 0.16, d: 0.03, s: 0.85, r: 0.04 },
      breathMix: 0.35,
      onset: 0.012,
      breath: 900,
      grunt: 0.15,
      jitter: 14,
      vibRate: 5,
      dur: 0.12,        // aims at ~260 ms of sound once the bank's ring is counted
    },

    // The gull. Measured off a reference recording the same way the goose was, and it is a
    // genuinely different animal rather than the goose transposed: shorter (104 ms against 161),
    // peaking earlier (45% through against 59%), and with 83% of its energy inside ONE band
    // against the goose's 45% — a far narrower throat.
    //
    // ⚠ THE REFERENCE HAD TO BE HIGH-PASSED BEFORE IT COULD BE READ AT ALL. An outdoor gull
    // recording carries wind on the microphone, and on this one the rumble was so large that the
    // raw file measured 99.7% of its energy below 100 Hz with its loudest partial at 12 Hz — a
    // spectrum that says "not a bird" while the zero-crossing rate says 2,266 a second. Four
    // cascaded biquads at 300 Hz is what it took; a single pole only got it to 91%.
    gull: {
      f0: 585,          // the reference clusters at 385 and 585 — two birds, and this is the upper
      drop: 1.2,
      dropTime: 0.07,
      ratio: 1,         // a full harmonic series, for the reason the goose's ⚠ gives
      // ⚠ A LOWER INDEX THAN THE GOOSE, WHICH IS THE OPPOSITE OF WHAT A HARSHER BIRD SOUNDS LIKE.
      // The cry is CONCENTRATED, not wide: one band holds 83% of it, so spreading sidebands out to
      // h16 the way the goose does would be spending energy exactly where the reference has none.
      index: 5,
      indexEnd: 2.5,
      op2: 2, op2Index: 0.9, op2End: 0.3,
      modWave: 'sine',
      drive: 0.30,
      // Measured: the peak sits at 1095-1336, with smaller shelves near 2.2k and 3.2k. Narrower
      // than the goose's bank because the measured concentration is more than twice as tight.
      formants: [{ freq: 1200, q: 7.0, gain: 1 }, { freq: 2200, q: 3.6, gain: 0.34 },
        { freq: 3250, q: 3.0, gain: 0.28 }],
      // ⚠ THREE NUMBERS THAT ONLY WORK TOGETHER, and the coordinate search could not find them.
      // Shortening the attack, the hold and the release each moved the distance by LESS than the
      // measurement's own noise floor, so each was rejected on its own; all three at once take the
      // call from 160 ms to 100 against a reference of 104, and the distance from 0.99 to 0.73.
      // A one-parameter-at-a-time search cannot see a group like that, which is worth remembering
      // before trusting the next plateau it reports.
      adsr: { a: 0.032, d: 0.015, s: 0.82, r: 0.015 },
      breathMix: 0.22,
      onset: 0.008,
      breath: 1600,
      // ⚠ NO GRUNT. The "a-" onset is a goose leading into its own honk; a gull cry starts at
      // roughly half level and goes straight up, which the envelope measurement shows plainly
      // (0.517 at the first sample against the goose's 0.265).
      grunt: 0,
      jitter: 22,
      vibRate: 7,
      dur: 0.015,       // measures ~100 ms; references are ~104 ms of sound
    },

    // The feral pigeon. The acoustic opposite of the gull in every way that matters: dark where
    // the gull is bright, soft where it is harsh, and long where it is clipped.
    //
    // ⚠ THIS ONE IS NOT FITTED. The goose and the gull were each measured off reference recordings
    // and searched onto them; this is authored from what a rock pigeon's coo is known to be, and
    // the numbers below are a considered guess rather than a result. Treat it as a first draft: if
    // a recording turns up, the same harness fits it in twenty minutes and will almost certainly
    // move several of these.
    pigeon: {
      f0: 300,
      drop: 2.2,        // a coo falls away at the end, which is most of its shape
      dropTime: 0.22,
      ratio: 1,
      // ⚠ A LOW INDEX, AND LOWER THAN ANYTHING ELSE HERE. A coo is very nearly a pure tone with a
      // couple of harmonics under it — almost all its energy is in the fundamental and the second.
      // Spread it the way a goose is spread and you get a dove-shaped kazoo.
      index: 1.8,
      indexEnd: 0.9,
      op2: 2, op2Index: 0.25, op2End: 0.1,
      modWave: 'sine',
      drive: 0.06,      // barely any: nothing about this sound is broken or driven
      // Two bands and nothing above them. The silence up top IS the sound — a coo is the one bird
      // call here you would describe as dark.
      formants: [{ freq: 520, q: 4.5, gain: 1 }, { freq: 1040, q: 3.2, gain: 0.22 }],
      // Slow in, held, slow out. Nothing in a coo is punchy.
      adsr: { a: 0.09, d: 0.05, s: 0.88, r: 0.12 },
      breathMix: 0.3,   // breathy, which is most of what stops it reading as an organ note
      onset: 0.03,
      breath: 700,      // and the breath is LOW, unlike either of the others
      grunt: 0,
      jitter: 14,
      vibRate: 5,
      dur: 0.3,
    },

    // The songbird. A starling's call, which is the one in this table that is not a CRY at all —
    // it is a whistle with a rattle in it, and the two halves need different mechanisms.
    //
    // ⚠ HIGH RATIO, WHICH NOTHING ELSE HERE USES. The other three are all ratio 1: a full harmonic
    // series through a throat, which is what a honk, a cry and a coo are. A whistle is nearly a
    // pure tone an octave or two up with very little under it, and a starling then drags a metallic
    // rattle across the top. Ratio 1 with the formants moved up gives a small goose; the character
    // is in the modulator sitting well above the carrier.
    //
    // ⚠ AND IT IS NOT FITTED. Like the pigeon, this is authored from what the bird is known to
    // sound like rather than measured off a recording. The harness fits it in twenty minutes if one
    // turns up, and several of these will move when it does.
    songbird: {
      f0: 2600,         // far above everything else here — a whistle, not a throat
      drop: -3.5,       // ⚠ NEGATIVE: it RISES. A starling's whistle sweeps upward, which is most
                        // of what stops it reading as a tiny goose.
      dropTime: 0.09,
      ratio: 3,
      index: 2.2,
      indexEnd: 5.5,    // opening rather than collapsing — the rattle arrives after the whistle
      op2: 7, op2Index: 1.4, op2End: 2.6,
      modWave: 'square',   // the grit that makes it metallic rather than flutey
      drive: 0.22,
      // One band, high, and nothing below it. A bird this size has no chest to speak of.
      formants: [{ freq: 3100, q: 5, gain: 1 }, { freq: 5200, q: 3, gain: 0.45 }],
      adsr: { a: 0.012, d: 0.02, s: 0.7, r: 0.04 },
      breathMix: 0.12,
      onset: 0.006,
      breath: 4200,
      grunt: 0,
      jitter: 40,       // the most unstable pitch in the table, which is what a starling is
      vibRate: 11,
      dur: 0.07,
    },

    // The hawk. The one call in this table that is mostly NOISE with a pitch in it, rather than a
    // pitch with some noise in it — a red-tail's scream is a rasp, and what makes it recognisable
    // is that it tears rather than rings.
    //
    // ⚠ AND IT IS NOT FITTED, like the pigeon and the songbird. Authored from what the bird is
    // known to be; the harness in scripts/audio/birdfit.mjs measures a recording onto it in twenty
    // minutes and several of these will move when one turns up.
    hawk: {
      f0: 900,
      // ⚠ A FAST FALL INTO A LONG HELD RASP, and the second half of that sentence was authored
      // wrong. It read "slides down through most of its length" at dropTime 0.55, and the carrier
      // measured the bend COMPLETE IN ABOUT 120 ms with the remaining 600 flat. The number is what
      // the generator actually does now rather than what the comment wished it did — which is also
      // the right shape for the bird: a red-tail screams "keee-aaahrr", a quick drop and then a
      // held tear, not a slide whistle.
      drop: 5.5,
      dropTime: 0.14,
      ratio: 1,
      // Wide, because the rasp is broadband: the energy has to reach a long way up to read as torn
      // rather than as a tone somebody put a filter on.
      index: 8,
      indexEnd: 9,      // ⚠ OPENING, not collapsing — it gets ROUGHER as it falls, which is the
                        // opposite of every other row here and is what stops the tail going pure.
      op2: 3, op2Index: 2.2, op2End: 3.0,
      modWave: 'sawtooth',
      drive: 0.55,      // the hardest-driven voice in the table
      // ⚠ TWO NARROW BANDS, AND THE THIRD BROAD ONE WAS DELETING THE DESCENT. This is the trap
      // the whole table is prone to and it took a CONTROL to see: a formant bank is FIXED while
      // the carrier slides through it, so if the bank is broad and high the spectrum does not move
      // when the pitch does. Measured as spectral centroid over the call, the authored bank fell
      // 0.39 semitones — against a control with `drop: 0` that fell −0.13. The bend was inaudible,
      // and every reading that did not include the control looked like it was working.
      //
      // Narrowing to two bands the carrier travels THROUGH takes it to 1.88 against that control's
      // 0.64. The cost is level — losing the 4.2k shelf took the peak from 0.53 to 0.28, which is
      // in line with the goose's 0.39 and fine for a bird that is a long way up.
      formants: [{ freq: 1500, q: 5.0, gain: 1 }, { freq: 2600, q: 4.0, gain: 0.5 }],
      // Straight in, held for a long time, and it stops rather than decaying — a scream ends
      // because the bird shuts its beak.
      adsr: { a: 0.02, d: 0.03, s: 0.9, r: 0.04 },
      // ⚠ THE MOST BREATH OF ANY ROW, past even the goose's half. The rasp IS the noise; take it
      // out and what is left is a long descending tone, which is a slide whistle.
      breathMix: 0.6,
      onset: 0.01,
      breath: 2400,
      grunt: 0,
      jitter: 26,
      vibRate: 8,
      // ⚠ LONG, AND DELIBERATELY SO. Every other call here is a syllable; this one is a held
      // scream, and shortening it to match the others deletes the tear that most of the character
      // is in. Measures 750-820 ms against the goose's 154 and the gull's 84.
      dur: 0.72,
    },

    // The vulture. The only row here that is not a CALL, and the only one whose defining fact is
    // anatomical rather than acoustic: a vulture has no syrinx. It physically cannot make a note.
    // Everything else in this table is a voice with noise mixed into it; this is noise with barely
    // enough voice under it to have a throat at all.
    //
    // ⚠ SO THE TONE LAYER IS ALMOST ENTIRELY NOISE, AND THE FORMANTS ARE WHAT MAKE IT AN ANIMAL.
    // Noise through a bandpass is a hiss from a pipe. Noise through a resonator BANK is a hiss from
    // something with a mouth, which is the whole difference and costs nothing — the bank is already
    // there, it just has almost no harmonic source behind it for once.
    //
    // ⚠ AND THE GRUNT IS BACK ON, for the first time since the goose. It is the goose's own field —
    // a low sawtooth leading into the main layer — and it does a completely different job here: a
    // vulture's two sounds are a hiss and a grunt, so the thing that reads as "a goose leading into
    // its honk" reads here as the other half of the animal's entire vocabulary.
    //
    // ⚠ NOT FITTED, like the pigeon, the songbird and the hawk. Authored from what the bird is
    // known to be; scripts/audio/birdfit.mjs measures a recording onto it if one turns up.
    vulture: {
      f0: 220,          // low, and mostly buried — what little of it you hear is the grunt
      drop: 1.5,
      dropTime: 0.2,
      ratio: 1,
      // As low as anything here bar the pigeon. There is no harmonic structure to spread: sidebands
      // on a source that is 5% of the sound are sidebands on nothing.
      index: 1.6,
      indexEnd: 0.8,
      op2: 2, op2Index: 0.3, op2End: 0.12,
      modWave: 'sine',
      drive: 0.18,
      // ⚠ BROAD AND DELIBERATELY UNFOCUSED. Every other bank here has a dominant band that carries
      // the call's pitch; a hiss has no pitch to carry, so what these do is give the noise a mouth
      // shape rather than a note. A high-Q band on a hiss reads as a kettle.
      formants: [{ freq: 700, q: 1.8, gain: 1 }, { freq: 1500, q: 1.6, gain: 0.85 },
        { freq: 2600, q: 1.4, gain: 0.6 }],
      // Slow in, held, slow out. A hiss is something a body does for as long as it has breath.
      adsr: { a: 0.07, d: 0.04, s: 0.9, r: 0.14 },
      // ⚠ THE HIGHEST IN THE TABLE BY A LONG WAY, and it is the species. At the goose's 0.5 this is
      // a small angry goose; at 0.95 it is an animal with no voice, which is the point.
      breathMix: 0.95,
      onset: 0.02,
      breath: 1400,
      // ⚠ THE SECOND-EVER NON-ZERO GRUNT. See the note above: this is not the goose's "a-" onset
      // borrowed, it is the other thing a vulture can actually do.
      grunt: 0.6,
      jitter: 30,
      vibRate: 4,
      dur: 0.45,
    },

    // The peregrine. A harsh "kak" repeated fast (callBurst 3-6 at 160 ms), so each call is short
    // and hard-edged. ⚠ NOT FITTED, like the hawk: authored from what the bird is known to be.
    peregrine: {
      f0: 1900,
      drop: 1.5,
      dropTime: 0.5,
      ratio: 1,
      index: 5,
      indexEnd: 6,
      op2: 3, op2Index: 1.2, op2End: 1.6,
      modWave: 'sawtooth',
      drive: 0.45,
      formants: [{ freq: 2200, q: 5, gain: 1 }, { freq: 3600, q: 4, gain: 0.5 }],
      adsr: { a: 0.004, d: 0.03, s: 0.6, r: 0.03 },
      breathMix: 0.35,
      onset: 0.01,
      breath: 2600,
      grunt: 0,
      jitter: 40,
      vibRate: 0,
      dur: 0.09,
    },
  };

  const birdVoice = (v) => BIRD_VOICES[v] || BIRD_VOICES.goose;
  const SEMI = (n) => Math.pow(2, n / 12);

  /**
   * One call from one bird.
   *
   * `size` is the individual rather than the species — a big goose is the same
   * voice with a longer tube, so it drops the fundamental and the formants
   * TOGETHER. Scaling the fundamental alone is the transposed-sample mistake
   * this file exists to avoid.
   *
   * ⚠ THE BREATH IS A SEPARATE LAYER AND HAS TO BE. The transient is broadband
   * noise and the honk is a driven oscillator; one layer is one source, so the
   * only way to have both is two. It is also what stops the attack reading as a
   * synth note — an animal opens its mouth before it makes the sound.
   */
  function birdCall({ voice = 'goose', intensity = 0.7, size = 0.5, seed } = {}) {
    // ⚠ IT SEEDS ITS OWN GENERATOR, like buildActionCue and for the same reason this
    // file's header states: the server decides WHEN a bird calls and the client renders
    // it, so without a seed the two build different sounds from the same event — and
    // nothing would report it, because both are plausible honks. It also makes the cue
    // reproducible, which is the difference between tuning it and guessing at it.
    const prev = rnd;
    rnd = Number.isFinite(seed) ? mulberry32(seed) : Math.random;
    try { return birdCallInner({ voice, intensity, size }); }
    finally { rnd = prev; }
  }

  // How often a goose gives the long honk rather than the short bark.
  const GOOSE_HONK_SHARE = 0.35;

  function birdCallInner({ voice, intensity, size }) {
    // Drawn from the seeded generator, so the server's event still picks the same call.
    if (voice === 'goose' && rnd() < GOOSE_HONK_SHARE) voice = 'goose_honk';
    const b = birdVoice(voice);
    const i = clamp01(intensity);
    // A bigger bird is a longer tube: down about a fifth across the range, and
    // the formants come with it.
    const tube = lerp(1.18, 0.84, clamp01(size));
    const f0 = vary(b.f0 * tube, 0.06);
    const end = f0 / SEMI(vary(b.drop, 0.25));
    const fShift = tube * vary(1, 0.04);
    const fm = b.formants.map((f) => ({ freq: f.freq * fShift, q: f.q, gain: f.gain }));
    // Loud is not just louder. A bird calling hard drives its own throat harder,
    // so intensity opens the modulation index as well as the gain — the same
    // thing `bright` does for a struck instrument, and most of why a distant
    // contact call and an alarm call are recognisably the same animal.
    const idx = b.index * lerp(0.62, 1.22, i);

    const layers = [
      // The breath. Very short, and gone before the honk is at full level.
      // ⚠ IT LEADS, AND IT IS LOUD. Measured, the references START at 0.40 of their
      // peak level and this was starting at 0.10 — which is the difference between a
      // call that leads with an H and one that simply arrives. A quiet 38 ms tick under
      // the attack is not an aspiration; the breath has to be audible ON ITS OWN before
      // the voiced part comes in, which is what the honk's own delay below leaves room
      // for.
      { noiseMix: 1,
        filter: { type: 'bandpass', freq: vary(b.breath * fShift, 0.18), q: 1.1 },
        adsr: { a: 0.004, d: vary(0.085, 0.25), s: 0.25, r: 0.05 },
        gain: vary(0.30 * (0.5 + i), 0.18) },

      // The "a-" onset — the low grunt a goose leads with. Quiet and almost
      // over before the honk starts, and without it the call is a one-syllable
      // blare that sounds like a car.
      b.grunt > 0 && { waveform: 'sawtooth', freq: vary(f0 * 0.62, 0.06),
        fm: { ratio: 2, index: 1.8, indexEnd: 0.4, time: 0.05 },
        formants: fm,
        drive: b.drive * 0.7,
        adsr: { a: 0.006, d: vary(0.045, 0.25), s: 0, r: 0.03 },
        gain: vary(0.05 * b.grunt * (0.5 + i), 0.2) },

      // The honk itself.
      { waveform: 'sine', freq: f0, delay: vary(b.onset ?? 0.032, 0.2), noiseMix: b.breathMix ?? 0,
        pitchBend: { to: end, time: vary(b.dropTime, 0.2) },
        // Cents, not Hz — the wobble has to mean the same thing on a sparrow as
        // on a goose, and `vibrato.depth` is a detune in cents.
        // ⚠ A FAST, PERFECTLY PERIODIC LFO IS THE MOST SYNTH-SOUNDING THING A VOICE
        // CAN HAVE. This was a hardcoded 19 Hz, which sits in the roughness band where a
        // regular modulation stops reading as a voice and starts reading as an EFFECT —
        // reported by ear as 'sounds like a synth keyboard'. Real vibrato is 4-7 Hz. It
        // is a row field now, because a sparrow's flutter and a goose's wobble are not
        // the same rate, and the whole point of the table is that nothing about a
        // species is welded into the builder.
        vibrato: { rate: vary(b.vibRate ?? 6, 0.3), depth: vary(b.jitter, 0.3) },
        fm: { ratio: b.ratio, index: idx, indexEnd: b.indexEnd, time: vary(0.13, 0.2), wave: b.modWave,
          op2: { ratio: b.op2, index: b.op2Index * lerp(0.7, 1.15, i), indexEnd: b.op2End, time: 0.1 } },
        drive: b.drive,
        // ⚠ FORMANTS OVERRIDE `filter` — a parallel resonator bank, so it does
        // the band emphasis, the sub-bass roll-off and the throat in one move,
        // and a bandpass beside it would be dead configuration.
        formants: fm,
        adsr: { a: vary(b.adsr.a, 0.3), d: vary(b.adsr.d, 0.18), s: b.adsr.s, r: vary(b.adsr.r, 0.25) },
        gain: vary(0.20 * (0.45 + 0.75 * i), 0.12) },
    ];

    return def('bird_' + voice, vary(b.dur, 0.12), layers, 5);
  }

  // ── COMBAT ───────────────────────────────────────────────────────────────────
  //
  // Combat was the largest silent surface in the game: one authored cue on crits
  // and one on kills, so an ordinary exchange — the thing a player spends most of
  // their time doing — made no sound at all.
  //
  // Almost all of it is reuse, and deliberately so. A blade in a body IS `chop`
  // on wet meat, because at the resolution of a sound effect those are the same
  // event; a club is `impact` on the soft surface; an energy weapon on flesh is
  // `sizzle`, which is grim and also exactly right. The mapping lives in the
  // audio plugin, which owns the world's vocabulary — this file never learns what
  // `edged` means.
  //
  // Two things genuinely had no generator, and both are here rather than faked:
  //
  //   whiff    — a MISS. The most common event in any fight, and the one that
  //              makes the layer feel broken when it is silent. It is not a quiet
  //              impact: nothing was struck, so there is no body and no ring,
  //              only moving air.
  //   gunshot  — firearms are a large share of combat and a gunshot is not a
  //              loud thud. The crack is a shock front, not a struck object.

  // A swing that hits nothing. Bandpassed noise whose centre falls as the weapon
  // passes — the whole cue is that fall, which is why there is no tone layer at
  // all. `weight` is the mass being swung: a fist is a short high hiss, a
  // sledgehammer is a low woof you hear across the room.
  function whiff({ weight = 0.35, intensity = 0.5 } = {}) {
    const w = clamp01(weight);
    const i = clamp01(intensity);
    const top = vary(lerp(2600, 900, w), 0.12);
    const dur = vary(lerp(0.11, 0.22, w), 0.15);
    return def('combat_whiff', dur + 0.08, [
      { noiseMix: 1,
        // Down, always. A rising sweep reads as something arriving; this is
        // something leaving, and the direction is most of what sells it.
        filter: { type: 'bandpass', freq: top, q: vary(1.5, 0.2), to: top * vary(0.34, 0.12), time: dur * 0.8 },
        adsr: { a: vary(0.012, 0.3), d: dur * 0.7, s: 0, r: dur * 0.4 },
        gain: vary(0.055 + 0.05 * i, 0.18) },
      // The mass moving. A heavy thing pushes air you hear as much as the edge of it,
      // a low rush under the hiss; a knife has almost none.
      { noiseMix: 1, noise: 'pink',
        filter: { type: 'lowpass', freq: vary(lerp(900, 420, w), 0.15), q: 1.2, to: vary(lerp(500, 220, w), 0.15), time: dur * 0.8 },
        adsr: { a: vary(0.02, 0.3), d: dur * 0.8, s: 0, r: dur * 0.4 },
        gain: vary((0.02 + 0.07 * w) * (0.6 + 0.6 * i), 0.18) },
    ], 4);
  }

  // A firearm discharging. Three things at once, and the order matters more than
  // any single number: a broadband CRACK with effectively no attack, a low body
  // that falls hard (the pressure wave, and what carries down a street), and a
  // short tail of room. `calibre` runs a light pistol (0) to something shoulder-
  // fired (1) — it moves the body down and the crack out of the way.
  function gunshot({ calibre = 0.4, intensity = 0.7, suppressed = false } = {}) {
    const c = clamp01(calibre);
    const i = clamp01(intensity);
    const sup = suppressed ? 0.32 : 1;
    const body = vary(lerp(180, 78, c), 0.1);
    const tail = vary(lerp(0.11, 0.26, c), 0.18) * (suppressed ? 0.5 : 1);
    return def('combat_gunshot', tail + 0.2, [
      // The crack. No attack at all and almost no length — a shock front, not a
      // struck object, which is why nothing here rings.
      { noiseMix: 1,
        filter: { type: 'highpass', freq: vary(lerp(2200, 1300, c), 0.15), q: 0.8 },
        adsr: { a: 0, d: vary(0.018, 0.25), s: 0, r: 0.012 },
        gain: vary((0.30 + 0.16 * i) * sup, 0.12) },
      // The body. A collapsing modulation index over a fast pitch drop is what
      // reads as a concussion rather than a note — the same trick the instrument
      // table uses for a struck string, pushed past where it stays musical.
      { waveform: 'triangle', freq: body,
        pitchBend: { to: body * vary(0.44, 0.1), time: tail * 0.5 },
        fm: { ratio: vary(1.9, 0.15), index: lerp(3.0, 6.5, i), indexEnd: 0.15, time: tail * 0.35 },
        filter: { type: 'lowpass', freq: vary(lerp(900, 520, c), 0.15), q: 1.1 },
        adsr: { a: 0, d: tail, s: 0, r: tail * 0.5 },
        gain: vary((0.22 + 0.2 * i) * lerp(0.85, 1.25, c) * sup, 0.12) },
      // The street answering. Not reverb — one delayed, dull, quiet slap, which
      // is what a single hard transient actually does between buildings.
      !suppressed && { noiseMix: 1, delay: vary(0.055, 0.3),
        filter: { type: 'lowpass', freq: vary(1400, 0.2), q: 0.7 },
        adsr: { a: 0.004, d: vary(0.13, 0.25), s: 0, r: 0.09 },
        gain: vary(0.055 * (0.5 + 0.5 * i), 0.2) },
    ], 7);
  }

  // THE ENTRY POINT. Everything above is deterministic given `rnd`, so seeding
  // here is what makes the client's rebuild bit-identical to whatever the server
  // intended — and what makes a cue reproducible while someone is tuning it.
  //
  // No seed means "vary freely", which is what a purely client-side caller wants.
  //
  // `detail` is the client's Sound Detail rung ('full' or 'limited'), and only the
  // client passes it: with it, a hit, a break or a step on a surface in MODES is modal; without
  // it every cue is the one it always was.
  function buildActionCue({ action, material: mat, intensity = 0.5, surface: surf, vessel, heat, flow, state, powered, wet, foot, weight, calibre, duration, seed, detail } = {}) {
    rnd = Number.isFinite(seed) ? mulberry32(seed) : Math.random;
    try {
      return _build({ action, material: mat, intensity, surface: surf, vessel, heat, flow, state, powered, wet, foot, weight, calibre, duration, detail });
    } finally {
      rnd = Math.random;   // never leave a seeded generator armed for the next caller
    }
  }

  function _build({ action, material: mat, intensity = 0.5, surface: surf, vessel, heat, flow, state, powered, wet, foot, weight, calibre, duration, detail } = {}) {
    switch (action) {
      // Combat. `weight` is separate from `intensity` on purpose: a sledgehammer
      // swung feebly is still a heavy thing moving, and collapsing the two makes
      // every weak blow sound like a small weapon.
      case 'whiff':   return whiff({ weight: weight ?? 0.35, intensity });
      case 'gunshot': return gunshot({ calibre: calibre ?? 0.4, intensity, suppressed: state === 'suppressed' });
      // `surface` carries the surface class for a step and the door_type for a
      // door, so both reach the same one-argument entry point as everything else.
      case 'footstep': return footstep({ surface: surf, intensity, wet, foot, detail });
      case 'door':     return door({ surface: surf, intensity, state, powered });
      case 'lock':     return lock({ surface: surf, intensity, state });
      case 'knock':    return knock({ surface: surf, intensity });
      case 'chop':    return chop({ material: mat, intensity, state });
      case 'impact':  return impact({ surface: surf || vessel || 'metal', intensity, weight: weight ?? intensity, detail });
      case 'break':   return shatter({ surface: surf || vessel || 'glass', intensity, detail });
      case 'scrape':  return scrape({ surface: surf || vessel || 'metal', intensity });
      case 'stir':    return stir({ material: mat, vessel, intensity, state });
      case 'pour':    return pour({ material: mat, flow: flow ?? intensity, state });
      // A pan of food sizzles for a second; an energy weapon hitting a body is
      // over in a quarter of one. The generator already took a duration and the
      // entry point simply never passed it — and because its burst FIELD scales
      // with length, a short one is a handful of layers rather than twenty-one.
      case 'sizzle':  return sizzle({ material: mat, heat: heat ?? intensity, state, ...(duration != null ? { duration } : {}) });
      case 'boil':    return boil({ material: mat, heat: heat ?? intensity, state });
      case 'stream':  return stream({ surface: surf, intensity, phase: state, duration: flow });
      case 'flatus':  return flatus({ intensity, style: state });
      case 'microwave': return microwave({ intensity, revolutions: Math.max(1, Math.round(flow || 3)), phase: state || 'running' });
      // `state` carries the note name and `surface` the instrument, so a note
      // reaches the same one-argument entry point as everything else. Callers
      // that know they want a note should use buildNoteCue below instead.
      // `state` is 'warn' (the entry chirp) or 'siren'; `intensity` is the alarm
      // MODEL, never how urgent the situation is.
      case 'alarm':   return alarm({ state, intensity });
      case 'note':    return note({ instrument: surf, note: state, velocity: intensity });
      default:        return null;
    }
  }



  // ── Dev-panel exposure ───────────────────────────────────────────────────────
  //
  // The tuning knobs of a procedural system are its TABLES, not its cues: there
  // is no single "chop" sound to edit, there is a hardness number that makes
  // every chop brighter. So the tables are surfaced as catalog entries and ride
  // the existing `interface_sfx` override plumbing — same fetch, same editor,
  // same persistence the poker cues already use. No new table, no new endpoint.
  //
  // Reserved ids, namespaced so they can never collide with a real cue.
  const TABLE_IDS = {
    'proc:materials': { name: 'Procedural — materials', ref: () => MATERIALS },
    'proc:surfaces': { name: 'Procedural — surfaces', ref: () => SURFACES },
    'proc:streams': { name: 'Procedural — stream surfaces', ref: () => STREAM_SURFACES },
    'proc:flatus': { name: 'Procedural — fart styles', ref: () => FLATUS_STYLES },
    'proc:instruments': { name: 'Procedural — instrument voices', ref: () => INSTRUMENTS },
    'proc:footsteps': { name: 'Procedural — footing surfaces', ref: () => FOOTSTEPS },
    'proc:modes': { name: 'Procedural: struck-surface modes', ref: () => MODES },
    'proc:doors': { name: 'Procedural — door types', ref: () => DOORS },
    'proc:locks': { name: 'Procedural — lock families', ref: () => LOCKS },
  };

  function defaults() {
    return Object.entries(TABLE_IDS).map(([id, t]) => ({
      id, name: t.name, group: 'procedural', category: 'sfx', priority: 5,
      // The table IS the config. The panel's JSON editor edits it directly.
      config: JSON.parse(JSON.stringify(t.ref())),
    }));
  }

  // Merge saved overrides back over the live tables. Deliberately per-KEY rather
  // than wholesale replacement, so a builder who tunes one material doesn't have
  // to hand-maintain the other nine, and a new material added in code still
  // appears for someone carrying an old override.
  function applyOverrides(rows) {
    for (const r of Array.isArray(rows) ? rows : []) {
      const t = TABLE_IDS[r?.id];
      if (!t) continue;
      let cfg = r.config;
      if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg); } catch { continue; } }
      if (!cfg || typeof cfg !== 'object') continue;
      const table = t.ref();
      for (const [k, v] of Object.entries(cfg)) {
        if (v && typeof v === 'object') table[k] = { ...(table[k] || {}), ...v };
      }
    }
  }

  // A representative cue per action, so the panel's preview button can audition
  // the generators themselves rather than only the tables behind them.
  function previewCue(action, opts) {
    return buildActionCue({ action, intensity: 0.7, material: 'wet_meat', surface: 'metal', detail: 'full', ...opts });
  }

  global.ProceduralSFX = {
    buildActionCue, defaults, applyOverrides, previewCue, TABLE_IDS,
    // Kept as an alias: the system started as cooking-only and the name is in
    // the regression suite and the docs. Same function.
    buildCookingCue: buildActionCue,
    MATERIALS, SURFACES, STATES, STREAM_SURFACES, FLATUS_STYLES, INSTRUMENTS, FOOTSTEPS, DOORS, LOCKS, BIRD_VOICES, MODES, FOOT_MODES, MODE_LIMIT, BREAK_SHARDS,
    chop, impact, shatter, scrape, stir, pour, sizzle, boil, stream, flatus, microwave, note, footstep, door, lock, birdCall,
    // Musical notes have their own entry point rather than riding buildActionCue:
    // there is no seed (nothing is random) and the argument names are the ones a
    // caller actually has — instrument, note, velocity.
    buildNoteCue: (opts) => note(opts),
    // A code voice as an ordinary instrument config, so the tracker (and anything
    // else holding configs rather than names) can play one. The other half of the
    // same bridge is buildNoteCue's `config` option, which plays an authored row.
    voiceConfig,
    noteFreq,
  };
})(typeof window !== 'undefined' ? window : globalThis);
