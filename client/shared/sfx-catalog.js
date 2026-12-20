/**
 * Interface / Game SFX catalog — the single source of truth for the procedural
 * one-shot sound effects the in-game minigames fire (poker table, the hacking
 * and lock minigames). These are synthesized in-browser through AudioEngine
 * (client/shared/audio-engine.js), wholly separate from the DB-driven world
 * "Sound" system and the DB audio library.
 *
 * Dual-mode like audio-engine.js / tagHelpers.js: attaches to window/globalThis
 * so it loads as a plain <script> in the devpanel (classic scripts) AND is
 * visible to the game client's ESM modules as a global.
 *
 * Each built-in cue has a stable `id` (e.g. 'poker-shuffle', 'hack-move'). The
 * dev panel (Sounds tab → Interface / Game SFX) edits these; edits are stored in
 * the `interface_sfx` table as *overrides* keyed by id, fetched at game boot and
 * layered on top of the built-ins via applyOverrides(). Callers resolve the
 * effective def with get(id) before handing it to AudioEngine.playSfx.
 */
(function (global) {

  // ── Poker helpers (mirror the originals in client/game/js/poker-sfx.js) ─────
  function knock(delay) {
    return [
      { waveform: 'triangle', freq: 170, delay, pitchBend: { to: 90, time: 0.05 },
        adsr: { a: 0.001, d: 0.07, s: 0, r: 0.04 }, gain: 0.5 },
      { waveform: 'noise', delay,
        filter: { type: 'lowpass', freq: 1600, q: 1 },
        adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.25 },
    ];
  }
  function chips(count, spread, gain) {
    return Array.from({ length: count }, (_, i) => ({
      waveform: 'sine', freq: 2400 + (i % 3) * 320, delay: (i / count) * spread,
      filter: { type: 'bandpass', freq: 2600, q: 3 },
      adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain,
    }));
  }

  // ── Kitchen helpers (the shapes of scripts/audio/sfx-lib.mjs's air, crackle and click) ─────
  // A held noise layer: sustained, with a slow attack so it never steps in from silence.
  function bed(seed, filter, gain, extra, mods) {
    return { waveform: 'noise', noiseMix: 1, noiseSeed: seed, ...extra, filter, adsr: { a: 0.3, d: 0.1, s: 1, r: 0.4 }, gain, mods };
  }
  // A slow smooth random on the cutoff (cents) and the level: the bed moving.
  function sway(seed, rate, cutoff, amp) {
    const to = [];
    if (cutoff) to.push({ param: 'filter.cutoff', amount: cutoff });
    if (amp) to.push({ param: 'amp', amount: amp });
    return { id: 'mv', type: 'rand', rate, smooth: true, seed, to };
  }
  // A layer gated into sparse bursts: `density` of `rate` steps a second sound.
  function gate(seed, rate, density) {
    return { id: 'gt', type: 'rand', rate, density, seed, to: [{ param: 'amp', amount: 1 }] };
  }
  // Each burst at its own pitch: a stepped random on the cutoff, in cents.
  function pitchRand(seed, rate, cents) {
    return { id: 'pr', type: 'rand', rate, seed, to: [{ param: 'filter.cutoff', amount: cents }] };
  }
  // A click: a few milliseconds of band-passed noise.
  function tick(seed, delay, freq, gain, decay = 0.006) {
    return { waveform: 'noise', noiseMix: 1, noiseSeed: seed, ...(delay ? { delay } : {}), filter: { type: 'bandpass', freq, q: 1.6 },
      adsr: { a: 0.0003, d: decay, s: 0, r: decay, curve: 'exp' }, gain };
  }
  // Ten knife strokes in a row shouldn't be ten copies of one.
  const THOCK_VARY = { pitch: 40, time: 0.06, filter: 100, gain: 1 };

  // ── The spray can (spray-shake, spray-rattle and the hisses) ────────────────
  // The ball bearing hitting the end of the can: a hard click, the thin tin shell ringing at its
  // own few partials, a dull knock of the can body, and the ball bouncing back a beat later.
  function canClack(at, lvl, seed, tin = 1) {
    return [
      { waveform: 'noise', noiseMix: 1, noiseSeed: seed, delay: at, filter: { type: 'bandpass', freq: 4300, q: 1.4 }, adsr: xp(0.0003, 0.005), gain: +(0.3 * lvl).toFixed(3) },
      { delay: at, gain: +(0.2 * lvl).toFixed(3), adsr: { a: 0, d: 0, s: 0, r: 0.03 }, modes: { hardness: 0.75, strike: 0.18, partials: [
        { freq: Math.round(1240 * tin), decay: 0.06, gain: 1 }, { freq: Math.round(1985 * tin), decay: 0.045, gain: 0.7 },
        { freq: Math.round(2770 * tin), decay: 0.035, gain: 0.55 }, { freq: Math.round(3610 * tin), decay: 0.028, gain: 0.4 },
        { freq: Math.round(4690 * tin), decay: 0.02, gain: 0.3 } ] } },
      { waveform: 'triangle', freq: 460, delay: at, pitchBend: { to: 310, time: 0.012 }, adsr: xp(0.0005, 0.03), gain: +(0.16 * lvl).toFixed(3) },
      { waveform: 'noise', noiseMix: 1, noiseSeed: seed + 1, delay: at + 0.024, filter: { type: 'bandpass', freq: 3500, q: 1.6 }, adsr: xp(0.0003, 0.004), gain: +(0.11 * lvl).toFixed(3) },
    ];
  }
  // The paint sloshing as the can comes back the other way: low, soft, wet.
  const slosh = (at, lvl, seed) => ({ waveform: 'noise', noiseMix: 1, noise: 'pink', noiseSeed: seed, delay: at,
    filter: { type: 'lowpass', freq: 900, q: 0.8 }, adsr: { a: 0.015, d: 0.07, s: 0, r: 0.04, curve: 'exp' }, gain: +(0.09 * lvl).toFixed(3) });
  // The aerosol itself: noise through a small hole, a band round 5-6 kHz with air over it and a
  // little throat under it, fluttering as the pressure does. `held` sustains it for as long as the
  // nozzle's down; otherwise it's a burst `len` long. The valve's crack is on the front.
  function hiss(seed, { held = false, len = 0.14, lvl = 1, flutter = 0.18 } = {}) {
    const env = (a, s) => (held ? { a, d: 0.06, s, r: 0.13 } : { a, d: len, s: 0, r: Math.max(0.05, len * 0.5), curve: 'exp' });
    return [
      { waveform: 'noise', noiseMix: 1, noiseSeed: seed, filter: { type: 'bandpass', freq: 5600, q: 0.75 }, adsr: env(0.018, 0.85), gain: +(0.3 * lvl).toFixed(3),
        mods: [{ id: 'fl', type: 'rand', rate: 17, smooth: true, seed: seed + 1, to: [{ param: 'filter.cutoff', amount: 420 }, { param: 'amp', amount: flutter }] }] },
      { waveform: 'noise', noiseMix: 1, noiseSeed: seed + 2, filter: { type: 'highpass', freq: 9000, q: 0.6 }, adsr: env(0.012, 0.7), gain: +(0.1 * lvl).toFixed(3) },
      { waveform: 'noise', noiseMix: 1, noise: 'pink', noiseSeed: seed + 3, filter: { type: 'bandpass', freq: 2300, q: 1.1 }, adsr: env(0.03, 0.5), gain: +(0.07 * lvl).toFixed(3) },
      { waveform: 'noise', noiseMix: 1, noiseSeed: seed + 4, filter: { type: 'bandpass', freq: 7200, q: 1.2 }, adsr: xp(0.0006, 0.035), gain: +(0.16 * lvl).toFixed(3) },
    ];
  }

  // An exponential one-shot envelope, for the spray cues.
  const xp = (a, d, r = d * 0.5) => ({ a, d, s: 0, r, curve: 'exp' });

  // ── Built-in cues ───────────────────────────────────────────────────────────
  // group is a display bucket ('poker' | 'hack' | 'hololock' | 'vault'); category
  // routes the AudioEngine bus (all 'sfx' here so they answer the SFX volume).

  const BUILTINS = [
    // ── Poker table ──────────────────────────────────────────────────────────
    // Paper riffle — a soft low-passed swish bed under many gentle low-pitched
    // grains, deliberately quiet and un-clicky so it reads as cards fluttering
    // rather than a click train. Looped through the "SHUFFLING UP…" countdown.
    { id: 'poker-shuffle', name: 'Poker — shuffle', group: 'poker', category: 'sfx', priority: 6,
      config: {
        duration: 1.6,
        layers: [
          { waveform: 'noise', delay: 0, filter: { type: 'lowpass', freq: 1100, q: 0.6 },
            adsr: { a: 0.12, d: 0.5, s: 0.25, r: 0.4 }, gain: 0.05 },
          ...Array.from({ length: 22 }, (_, i) => ({
            waveform: 'noise', delay: 0.05 + i * 0.05,
            filter: { type: 'bandpass', freq: 760 + (i % 5) * 70, q: 0.8 },
            adsr: { a: 0.01, d: 0.045, s: 0, r: 0.05 }, gain: 0.055,
          })),
          { waveform: 'noise', delay: 1.15, filter: { type: 'lowpass', freq: 900, q: 0.6 },
            adsr: { a: 0.03, d: 0.2, s: 0, r: 0.14 }, gain: 0.06 },
        ],
      } },
    { id: 'poker-deal', name: 'Poker — deal', group: 'poker', category: 'sfx', priority: 6,
      config: {
        duration: 0.5,
        layers: [0, 0.13, 0.26, 0.39].map((d) => ({
          waveform: 'noise', delay: d,
          filter: { type: 'bandpass', freq: 3200, q: 1.4 },
          adsr: { a: 0.004, d: 0.06, s: 0, r: 0.03 }, gain: 0.35,
        })),
      } },
    { id: 'poker-check', name: 'Poker — check', group: 'poker', category: 'sfx', priority: 6,
      config: { duration: 0.1, layers: [...knock(0), ...knock(0.19)] } },
    { id: 'poker-call', name: 'Poker — call', group: 'poker', category: 'sfx', priority: 6,
      config: { duration: 0.25, layers: chips(4, 0.18, 0.28) } },
    { id: 'poker-raise', name: 'Poker — raise / bet', group: 'poker', category: 'sfx', priority: 6,
      config: { duration: 0.4, layers: chips(8, 0.34, 0.34) } },
    { id: 'poker-fold', name: 'Poker — fold', group: 'poker', category: 'sfx', priority: 5,
      config: {
        duration: 0.5,
        layers: [
          { waveform: 'triangle', freq: 330, delay: 0,
            adsr: { a: 0.02, d: 0.28, s: 0, r: 0.1 }, gain: 0.35 },
          { waveform: 'triangle', freq: 247, delay: 0.16,
            adsr: { a: 0.02, d: 0.34, s: 0, r: 0.12 }, gain: 0.32 },
        ],
      } },
    { id: 'poker-allin', name: 'Poker — all-in', group: 'poker', category: 'sfx', priority: 7,
      config: {
        duration: 0.6,
        layers: [
          { waveform: 'sine', freq: 120, delay: 0, pitchBend: { to: 60, time: 0.18 },
            adsr: { a: 0.002, d: 0.22, s: 0, r: 0.1 }, gain: 0.5 },
          { waveform: 'sawtooth', freq: 220, delay: 0.05, pitchBend: { to: 520, time: 0.4 },
            filter: { type: 'lowpass', freq: 1400, q: 3 },
            adsr: { a: 0.05, d: 0.4, s: 0.2, r: 0.15 }, gain: 0.11 },
          ...chips(14, 0.5, 0.32),
        ],
      } },
    { id: 'poker-turn', name: 'Poker — your turn', group: 'poker', category: 'sfx', priority: 6,
      config: {
        duration: 0.3,
        layers: [
          { waveform: 'sine', freq: 784, delay: 0,
            adsr: { a: 0.005, d: 0.12, s: 0, r: 0.08 }, gain: 0.2 },
          { waveform: 'sine', freq: 1046.5, delay: 0.09,
            adsr: { a: 0.005, d: 0.16, s: 0, r: 0.1 }, gain: 0.18 },
          { waveform: 'triangle', freq: 2093, delay: 0.09,
            adsr: { a: 0.005, d: 0.1, s: 0, r: 0.06 }, gain: 0.05 },
        ],
      } },
    { id: 'poker-win', name: 'Poker — win', group: 'poker', category: 'sfx', priority: 8,
      config: {
        duration: 1.0,
        layers: [
          [523.25, 0], [659.25, 0.09], [783.99, 0.18],
        ].flatMap(([freq, delay]) => ([
          { waveform: 'triangle', freq, delay,
            filter: { type: 'lowpass', freq: 2200, q: 0.5 },
            adsr: { a: 0.03, d: 0.18, s: 0.35, r: 0.55 }, gain: 0.2 },
          { waveform: 'sine', freq: freq * 2, delay: delay + 0.02,
            adsr: { a: 0.04, d: 0.2, s: 0.15, r: 0.45 }, gain: 0.07 },
        ])),
      } },
    { id: 'poker-broke', name: 'Poker — busted / broke', group: 'poker', category: 'sfx', priority: 7,
      config: {
        duration: 0.55,
        layers: [
          [262, 0], [247, 0.42], [233, 0.84], [196, 1.28],
        ].map(([freq, delay], i) => ({
          waveform: 'sawtooth', freq, delay,
          pitchBend: { to: freq * 0.94, time: 0.3 },
          filter: { type: 'lowpass', freq: 1100, q: 2 },
          vibrato: { rate: 6, depth: 8 },
          adsr: { a: 0.03, d: i === 3 ? 0.8 : 0.36, s: 0, r: 0.2 }, gain: 0.34,
        })),
      } },

    // ── Circuit Breach (hacking) ─────────────────────────────────────────────
    { id: 'hack-entry', name: 'Circuit Breach — jack in', group: 'hack', category: 'sfx', priority: 4,
      config: { duration: 0.5, layers: [
        { waveform: 'triangle', freq: 90, pitchBend: { to: 480, time: 0.4 }, filter: { type: 'lowpass', freq: 2400, q: 1 }, adsr: { a: 0.02, d: 0.25, s: 0.3, r: 0.15 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 3000, q: 0.8 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.04 }, gain: 0.12 },
      ] } },
    { id: 'hack-plug', name: 'Circuit Breach — connector seats', group: 'hack', category: 'sfx', priority: 4,
      config: { duration: 0.9, layers: [
        // Servo slide as the plug travels toward the port.
        { waveform: 'sawtooth', freq: 240, pitchBend: { to: 120, time: 0.5 }, filter: { type: 'lowpass', freq: 1400, q: 1 }, adsr: { a: 0.02, d: 0.5, s: 0.2, r: 0.1 }, gain: 0.1 },
        // Seat thunk — the prongs bottom out in the socket (~0.6s in, matching the visual).
        { waveform: 'triangle', freq: 130, delay: 0.6, pitchBend: { to: 55, time: 0.1 }, adsr: { a: 0.001, d: 0.12, s: 0, r: 0.09 }, gain: 0.42 },
        { waveform: 'noise', noiseMix: 1, delay: 0.6, filter: { type: 'bandpass', freq: 850, q: 1.2 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.05 }, gain: 0.32 },
        // Contact click — pins make.
        { waveform: 'square', freq: 1700, delay: 0.66, filter: { type: 'bandpass', freq: 1900, q: 5 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.13 },
      ] } },
    { id: 'hack-move', name: 'Circuit Breach — hop node', group: 'hack', category: 'sfx', priority: 5,
      config: { duration: 0.05, layers: [ { waveform: 'square', freq: 620, adsr: { a: 0.002, d: 0.04, s: 0, r: 0.03 }, filter: { type: 'bandpass', freq: 640, q: 4 }, gain: 0.16 } ] } },
    { id: 'hack-boost', name: 'Circuit Breach — boost', group: 'hack', category: 'sfx', priority: 5,
      config: { duration: 0.16, layers: [ { waveform: 'square', freq: 740, pitchBend: { to: 1180, time: 0.12 }, adsr: { a: 0.003, d: 0.12, s: 0.1, r: 0.05 }, filter: { type: 'bandpass', freq: 1000, q: 3 }, gain: 0.16 } ] } },
    { id: 'hack-alarm', name: 'Circuit Breach — alarm', group: 'hack', category: 'sfx', priority: 6,
      config: { duration: 0.4, layers: [
        { waveform: 'sawtooth', freq: 300, pitchBend: { to: 90, time: 0.35 }, filter: { type: 'lowpass', freq: 1400, q: 1 }, adsr: { a: 0.005, d: 0.2, s: 0.3, r: 0.3 }, gain: 0.22 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 220, q: 2 }, adsr: { a: 0.001, d: 0.09, s: 0, r: 0.06 }, gain: 0.5 },
      ] } },
    { id: 'hack-ping', name: 'Circuit Breach — sensor ping', group: 'hack', category: 'sfx', priority: 6,
      config: { duration: 0.5, layers: [
        { waveform: 'sine', freq: 520, pitchBend: { to: 1400, time: 0.22 }, adsr: { a: 0.01, d: 0.2, s: 0.2, r: 0.2 }, gain: 0.22 },
        { waveform: 'sine', freq: 1400, delay: 0.22, pitchBend: { to: 520, time: 0.24 }, adsr: { a: 0.01, d: 0.22, s: 0, r: 0.15 }, gain: 0.14 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2200, q: 3 }, adsr: { a: 0.002, d: 0.06, s: 0, r: 0.04 }, gain: 0.1 },
      ] } },
    { id: 'hack-force', name: 'Circuit Breach — force gate', group: 'hack', category: 'sfx', priority: 7,
      config: { duration: 0.5, layers: [
        { waveform: 'triangle', freq: 90, pitchBend: { to: 40, time: 0.2 }, adsr: { a: 0.001, d: 0.18, s: 0, r: 0.15 }, gain: 0.45 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 500, q: 1.5 }, adsr: { a: 0.001, d: 0.1, s: 0, r: 0.1 }, gain: 0.4 },
        { waveform: 'noise', noiseMix: 1, delay: 0.08, filter: { type: 'highpass', freq: 3500, q: 1 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.05 }, gain: 0.2 },
      ] } },
    { id: 'hack-win', name: 'Circuit Breach — access granted', group: 'hack', category: 'sfx', priority: 8,
      config: { duration: 0.65, layers: [
        { waveform: 'square', freq: 380, pitchBend: { to: 1600, time: 0.22 }, filter: { type: 'lowpass', freq: 5000, q: 1 }, adsr: { a: 0.005, d: 0.18, s: 0.1, r: 0.08 }, gain: 0.18 },
        { waveform: 'square', freq: 1800, delay: 0.24, adsr: { a: 0.003, d: 0.07, s: 0, r: 0.05 }, filter: { type: 'bandpass', freq: 1800, q: 4 }, gain: 0.22 },
        { waveform: 'square', freq: 2400, delay: 0.34, adsr: { a: 0.003, d: 0.09, s: 0, r: 0.08 }, filter: { type: 'bandpass', freq: 2400, q: 5 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 4000, q: 0.6 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.04 }, gain: 0.08 },
      ] } },
    { id: 'hack-lose', name: 'Circuit Breach — connection severed', group: 'hack', category: 'sfx', priority: 8,
      config: { duration: 0.6, layers: [
        { waveform: 'sawtooth', freq: 160, pitchBend: { to: 40, time: 0.45 }, filter: { type: 'lowpass', freq: 800, q: 1 }, adsr: { a: 0.01, d: 0.25, s: 0.3, r: 0.3 }, gain: 0.22 },
        { waveform: 'noise', noiseMix: 1, delay: 0.08, filter: { type: 'highpass', freq: 2800, q: 1 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.3 },
        { waveform: 'noise', noiseMix: 1, delay: 0.2, filter: { type: 'highpass', freq: 2000, q: 1 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.04 }, gain: 0.26 },
        { waveform: 'square', freq: 70, delay: 0.05, pitchBend: { to: 25, time: 0.4 }, adsr: { a: 0.01, d: 0.3, s: 0.2, r: 0.3 }, gain: 0.14 },
      ] } },

    // ── Hololock Bypass ──────────────────────────────────────────────────────
    { id: 'hololock-entry', name: 'Hololock — engage', group: 'hololock', category: 'sfx', priority: 4,
      config: { duration: 0.4, layers: [
        { waveform: 'triangle', freq: 120, pitchBend: { to: 520, time: 0.32 }, filter: { type: 'lowpass', freq: 2200, q: 1 }, adsr: { a: 0.02, d: 0.2, s: 0.2, r: 0.12 }, gain: 0.18 } ] } },
    { id: 'hololock-set', name: 'Hololock — pin set', group: 'hololock', category: 'sfx', priority: 6,
      config: { duration: 0.12, layers: [
        { waveform: 'square', freq: 880, pitchBend: { to: 1320, time: 0.08 }, adsr: { a: 0.002, d: 0.09, s: 0, r: 0.04 }, filter: { type: 'bandpass', freq: 1200, q: 4 }, gain: 0.18 } ] } },
    { id: 'hololock-miss', name: 'Hololock — miss', group: 'hololock', category: 'sfx', priority: 6,
      config: { duration: 0.18, layers: [
        { waveform: 'sawtooth', freq: 200, pitchBend: { to: 70, time: 0.16 }, filter: { type: 'lowpass', freq: 1000, q: 1 }, adsr: { a: 0.003, d: 0.12, s: 0, r: 0.06 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 300, q: 2 }, adsr: { a: 0.001, d: 0.07, s: 0, r: 0.05 }, gain: 0.28 } ] } },
    { id: 'hololock-win', name: 'Hololock — bypassed', group: 'hololock', category: 'sfx', priority: 8,
      config: { duration: 0.6, layers: [
        { waveform: 'square', freq: 420, pitchBend: { to: 1680, time: 0.22 }, filter: { type: 'lowpass', freq: 5000, q: 1 }, adsr: { a: 0.005, d: 0.16, s: 0.1, r: 0.08 }, gain: 0.16 },
        { waveform: 'square', freq: 2000, delay: 0.24, adsr: { a: 0.003, d: 0.08, s: 0, r: 0.06 }, filter: { type: 'bandpass', freq: 2000, q: 5 }, gain: 0.2 } ] } },
    { id: 'hololock-lose', name: 'Hololock — lockout', group: 'hololock', category: 'sfx', priority: 8,
      config: { duration: 0.55, layers: [
        { waveform: 'sawtooth', freq: 170, pitchBend: { to: 40, time: 0.42 }, filter: { type: 'lowpass', freq: 800, q: 1 }, adsr: { a: 0.01, d: 0.24, s: 0.3, r: 0.28 }, gain: 0.22 },
        { waveform: 'noise', noiseMix: 1, delay: 0.06, filter: { type: 'highpass', freq: 2600, q: 1 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.28 } ] } },

    // ── Spray session (client/game/js/panels/spray-session.js) ───────────────
    // An aerosol is noise through a hole: a bright band round 5 to 6 kHz that flutters, with the
    // ball bearing knocking about inside a thin tin can. Nothing tonal but the last cue, which is
    // the game's, not the can's.
    //
    // One shake: the ball hits the end of the can, and the paint sloshes back. The shake step
    // plays one a stroke, which is why it varies.
    { id: 'spray-shake', name: 'Spray — one shake', group: 'spray', category: 'sfx', priority: 5,
      config: { duration: 0.14, vary: { pitch: 90, time: 0.1, gain: 2 }, layers: [
        ...canClack(0, 1, 5101), slosh(0.012, 1, 5103) ] } },
    // A good shake: the ball going end to end six times, the strokes not quite even.
    { id: 'spray-rattle', name: 'Spray — shake the can', group: 'spray', category: 'sfx', priority: 5,
      config: { duration: 0.56, vary: { pitch: 60, time: 0.12 }, layers: [0, 0.085, 0.175, 0.255, 0.345, 0.43].flatMap((d, i) => [
        ...canClack(d, i % 2 ? 0.72 : 1, 5111 + i * 4, i % 2 ? 1.04 : 1), slosh(d + 0.01, 0.8, 5113 + i * 4) ]) } },
    // A stroke from the keys: a short burst off the nozzle.
    { id: 'spray-tick', name: 'Spray — a stroke', group: 'spray', category: 'sfx', priority: 4,
      config: { duration: 0.2, vary: { filter: 300, gain: 1.5 }, layers: hiss(5141, { len: 0.17, lvl: 0.95 }) } },
    // A section going on: the nozzle held across it while the arm sweeps, so the band rises and
    // falls with the sweep.
    { id: 'spray-fill', name: 'Spray — a section goes on', group: 'spray', category: 'sfx', priority: 6,
      config: { duration: 0.5, vary: { filter: 200 }, layers: hiss(5151, { held: true, lvl: 1.05, flutter: 0.12 }).map((l, i) => (i ? l
        : { ...l, mods: [...l.mods, { id: 'arm', type: 'lfo', rate: 4.2, to: [{ param: 'filter.cutoff', amount: 380 }, { param: 'amp', amount: 0.14 }] }] })) } },
    // The nozzle held down with the mouse or a finger: the hiss for as long as it's held.
    { id: 'spray-hold', name: 'Spray — nozzle held down', group: 'spray', category: 'sfx', priority: 3,
      config: { duration: 0.4, layers: hiss(5161, { held: true, lvl: 0.7 }) } },
    { id: 'spray-sputter', name: 'Spray — sputters', group: 'spray', category: 'sfx', priority: 6,
      config: { duration: 0.32, vary: { pitch: 40 }, layers: [
        ...[[0, 0.3], [0.07, 0.22], [0.15, 0.14]].map(([d, g]) => ({ waveform: 'noise', noiseMix: 1, delay: d, filter: { type: 'bandpass', freq: 2100, q: 1.6 }, adsr: { a: 0.002, d: 0.04, s: 0, r: 0.02 }, gain: g })),
        { waveform: 'sawtooth', freq: 92, pitchBend: { to: 58, time: 0.2 }, filter: { type: 'lowpass', freq: 600, q: 1 }, adsr: { a: 0.004, d: 0.18, s: 0, r: 0.06 }, gain: 0.1 } ] } },
    // The rest of the session's cues are tuned to E and moved by the session itself (spray-session.js
    // `cue`): each stroke that lands plays a stab a step further up the E major scale, each section
    // hits on the note the climb has reached, and the hiss brightens as a stroke fills; spray-done is
    // the release.
    //
    // A stroke filling, a quarter at a time: a short puff off the nozzle.
    { id: 'spray-trace', name: 'Spray: a stroke filling', group: 'spray', category: 'sfx', priority: 3,
      config: { duration: 0.1, vary: { filter: 250, gain: 1 }, layers: hiss(5171, { len: 0.06, lvl: 0.5, flutter: 0.1 }) } },
    // A stroke landed: a stab on the finale's band (spray-done), on E. The session moves it a step
    // up the E major scale every stroke (spray-session.js climb), so a piece builds as it goes up: a
    // slap of the synth bass on E1, the fuzz guitar two octaves over it, a closed hat and one
    // sparkle, over the puff off the nozzle. Low on purpose: a long piece climbs two and a half octaves.
    { id: 'spray-step', name: 'Spray: a stroke lands', group: 'spray', category: 'sfx', priority: 5,
      config: { duration: 0.05, layers: [
        { waveform: 'sawtooth', freq: 41.2, filter: { type: 'lowpass', freq: 420, q: 5 }, drive: 0.5, driveType: 'tube',
          eq: { mid: 7, midFreq: 800, high: -3 }, adsr: { a: 0.002, d: 0.1, s: 0, r: 0.03 }, gain: 0.011,
          mods: [{ id: 'f', type: 'env', a: 0.001, d: 0.08, s: 0, r: 0.05, to: [{ param: 'filter.cutoff', amount: 3000 }] }] },
        { waveform: 'square', freq: 41.2, detune: 10, filter: { type: 'lowpass', freq: 380, q: 3 },
          adsr: { a: 0.002, d: 0.1, s: 0, r: 0.03 }, gain: 0.015,
          mods: [{ id: 'f', type: 'env', a: 0.001, d: 0.08, s: 0, r: 0.05, to: [{ param: 'filter.cutoff', amount: 3000 }] }] },
        { waveform: 'sine', freq: 41.2, adsr: { a: 0.002, d: 0.1, s: 0, r: 0.03 }, gain: 0.028 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 3200, q: 1.2 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.01 }, gain: 0.05 },
        ...[-6, 6].map((dt) => ({
          waveform: 'sawtooth', freq: 164.81, delay: 0.006, detune: dt, pan: dt < 0 ? -0.35 : 0.35,
          drive: 0.8, driveType: 'fuzz', filter: { type: 'lowpass', freq: 3200, q: 1.4 }, eq: { mid: 5, midFreq: 1400, low: -6 },
          adsr: { a: 0.003, d: 0.12, s: 0, r: 0.05 }, gain: 0.0024,
          chorus: { delay: 0.012, depth: 0.3, rate: 1.2, mix: 0.3 } })),
        { waveform: 'noise', noiseMix: 1, delay: 0.004, filter: { type: 'highpass', freq: 8000, q: 1.2 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.14 },
        { waveform: 'sine', freq: 1318.51, delay: 0.02, pan: 0.4, fm: { ratio: 4, index: 1, indexEnd: 0, time: 0.05 },
          adsr: { a: 0.001, d: 0.1, s: 0, r: 0.06 }, gain: 0.009, echo: { delay: 0.12, feedback: 0.2, mix: 0.25 } },
        ...hiss(5181, { len: 0.05, lvl: 0.35 }) ] } },
    // A section on the wall: the band hits it. Kick and snare together, a power chord on the fuzz
    // guitar (E3 B3 E4) and the bass popping on E1, a splash and a short sparkle run. The session
    // moves it to the note the stroke stabs have climbed to (spray-session.js climb), so the hits
    // climb with them.
    { id: 'spray-section', name: 'Spray: a section lands', group: 'spray', category: 'sfx', priority: 6,
      config: { duration: 0.05, layers: [
        { waveform: 'sine', freq: 170, pitchBend: { to: 48, time: 0.07 }, adsr: { a: 0.001, d: 0.18, s: 0, r: 0.05 }, gain: 0.26 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 3000, q: 0.7 }, adsr: { a: 0.001, d: 0.012, s: 0, r: 0.008 }, gain: 0.13 },
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4201, filter: { type: 'bandpass', freq: 2600, q: 0.7 }, adsr: { a: 0.001, d: 0.12, s: 0, r: 0.06 }, gain: 0.17 },
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4231, filter: { type: 'highpass', freq: 5000, q: 0.5 }, adsr: { a: 0.001, d: 0.35, s: 0, r: 0.12 }, gain: 0.045 },
        { waveform: 'sawtooth', freq: 41.2, filter: { type: 'lowpass', freq: 420, q: 5 }, drive: 0.5, driveType: 'tube',
          eq: { mid: 7, midFreq: 800, high: -3 }, adsr: { a: 0.002, d: 0.3, s: 0, r: 0.08 }, gain: 0.011,
          mods: [{ id: 'f', type: 'env', a: 0.001, d: 0.2, s: 0, r: 0.05, to: [{ param: 'filter.cutoff', amount: 3600 }] }] },
        { waveform: 'sine', freq: 41.2, adsr: { a: 0.002, d: 0.3, s: 0, r: 0.08 }, gain: 0.028 },
        ...[164.81, 246.94, 329.63].flatMap((f, i) => [-6, 6].map((dt) => ({
          waveform: 'sawtooth', freq: f, delay: 0.006 + i * 0.008, detune: dt, pan: dt < 0 ? -0.4 : 0.4,
          drive: 0.8, driveType: 'fuzz', filter: { type: 'lowpass', freq: 3000, q: 1.2 }, eq: { mid: 5, midFreq: 1400, low: -6 },
          adsr: { a: 0.003, d: 0.38, s: 0, r: 0.12 }, gain: 0.0016,
          chorus: { delay: 0.012, depth: 0.3, rate: 1.2, mix: 0.3 } }))),
        ...[1318.51, 1661.22, 1975.53, 2637.02, 3322.44].map((f, i) => ({
          waveform: 'sine', freq: f, delay: 0.02 + i * 0.018, pan: -0.6 + i * 0.3,
          fm: { ratio: 3.01, index: 1.4, indexEnd: 0, time: 0.06 },
          adsr: { a: 0.001, d: 0.1, s: 0, r: 0.06 }, gain: 0.012, echo: { delay: 0.1, feedback: 0.2, mix: 0.25 } })) ] } },
    // Shaken enough: the pressure coming up as a rising whistle, and a psst to clear the nozzle.
    { id: 'spray-ready', name: 'Spray: shaken enough', group: 'spray', category: 'sfx', priority: 6,
      config: { duration: 0.42, layers: [
        { waveform: 'sine', freq: 520, pitchBend: { to: 1560, time: 0.22 }, adsr: { a: 0.01, d: 0.24, s: 0, r: 0.1 }, gain: 0.08 },
        ...hiss(5191, { len: 0.2, lvl: 0.8 }).map((l) => ({ ...l, delay: (l.delay || 0) + 0.16 })) ] } },
    // The tag signature: the sound of a tag going up, whichever way it went up (the session, the
    // dialog or a typed `tag`). The release after the session's climbing stabs: one bar of hard
    // funk at 115 bpm on the E blues scale (E G A Bb B D), clipped and mean, on the accolade cue's
    // band: a slap synth bass down in the first octave with ghost notes, octave pops and a slide
    // into the flat third; a hot fuzz guitar doubling it two octaves up; kicks, a hard snare and
    // sixteenth hats with an open one into the landing. It lands on E: a held E1 under the
    // guitar's E4 with vibrato, a crash, and sparkles that have run quietly under the whole bar
    // swelling into an upward run and trailing off. No `vary`: it's a signature.
    { id: 'spray-done', name: 'Spray — piece finished', group: 'spray', category: 'sfx', priority: 8,
      config: { duration: 0.05, send: 0.2, layers: (() => {
        const S = 0.13, at = (n) => +(n * S).toFixed(3);       // a sixteenth at 115 bpm
        const E1 = 41.2, hz = (s) => +(E1 * 2 ** (s / 12)).toFixed(2);   // semitones over E1
        const out = [];
        // The riff: [sixteenth, semitones over E1, decay s, velocity, pop, slide-from semitones]
        const RIFF = [
          [0, 0, 0.07, 1, 0], [1, 0, 0.025, 0.4, 0], [2, 12, 0.06, 1, 1], [3, 10, 0.05, 0.85, 0],
          [4, 7, 0.06, 0.95, 0], [6, 6, 0.05, 0.8, 0], [7, 5, 0.06, 0.9, 0], [8, 3, 0.08, 1, 0, 2],
          [9, 0, 0.025, 0.4, 0], [10, 0, 0.06, 0.95, 0], [11, 12, 0.05, 1, 1], [12, 10, 0.06, 0.9, 0],
          [13, 7, 0.05, 0.85, 0], [14, 12, 0.08, 1, 1], [15, 15, 0.06, 1, 1],
          [16, 0, 0.9, 1, 0],
        ];
        RIFF.forEach(([n, s, len, vel, pop, from], i) => {
          const d = at(n), f = hz(s), last = i === RIFF.length - 1;
          const env = { a: 0.002, d: len, s: 0, r: last ? 0.25 : 0.03 };
          const fenv = [{ id: 'f', type: 'env', a: 0.001, d: last ? 0.4 : Math.max(0.04, len), s: 0, r: 0.05,
            to: [{ param: 'filter.cutoff', amount: (pop ? 3600 : 2600) * vel * vel }] }];
          const pitch = from != null ? { freq: hz(from), pitchBend: { to: f, time: 0.06 } } : { freq: f };
          // the bass
          out.push(
            { waveform: 'sawtooth', ...pitch, delay: d, filter: { type: 'lowpass', freq: 420, q: 5 },
              drive: 0.5, driveType: 'tube', eq: { mid: 7, midFreq: 800, high: -3 }, adsr: env, gain: 0.011 * vel, mods: fenv },
            { waveform: 'square', ...pitch, delay: d, detune: 10, filter: { type: 'lowpass', freq: 380, q: 3 },
              adsr: env, gain: 0.015 * vel, mods: fenv },
            { waveform: 'sine', ...pitch, delay: d, adsr: env, gain: 0.028 * vel },
            { waveform: 'noise', noiseMix: 1, delay: d, filter: { type: 'bandpass', freq: pop ? 3200 : 1800, q: 1.2 },
              adsr: { a: 0.001, d: pop ? 0.03 : 0.02, s: 0, r: 0.01 }, gain: (pop ? 0.06 : 0.035) * vel });
          // the guitar, two octaves up, skipping the ghosts
          if (vel < 0.5) return;
          const g = 24;
          const gp = from != null ? { freq: hz(from + g), pitchBend: { to: hz(s + g), time: 0.06 } } : { freq: hz(s + g) };
          for (const dt of [-6, 6]) out.push({
            waveform: 'sawtooth', ...gp, delay: d + 0.006, detune: dt, pan: dt < 0 ? -0.35 : 0.35,
            drive: 0.95, driveType: 'fuzz', filter: { type: 'lowpass', freq: 4600, q: 2 }, eq: { mid: 5, midFreq: 1400, low: -6 },
            adsr: { a: 0.003, d: last ? 0.6 : len + 0.02, s: 0, r: last ? 0.25 : 0.04 }, gain: 0.0024 * Math.min(1, vel + 0.1),
            chorus: { delay: 0.012, depth: 0.3, rate: 1.2, mix: 0.3 },
            ...(last ? { vibrato: { rate: 5.5, depth: 18 } } : {}) });
        });
        // Drums: kicks on 1, the "a" of 1, the "&" of 2, 3, the "a" of 3, the "&" of 4 and the landing; snare on 2 and 4;
        // sixteenth hats, the offbeats softer, an open one on the "&" of 4 into the landing.
        for (const n of [0, 3, 6, 8, 11, 14, 16]) out.push(
          { waveform: 'sine', freq: 170, delay: at(n), pitchBend: { to: 48, time: 0.07 }, adsr: { a: 0.001, d: 0.18, s: 0, r: 0.05 }, gain: 0.3 * (n === 16 ? 1 : 0.85) },
          { waveform: 'noise', noiseMix: 1, delay: at(n), filter: { type: 'lowpass', freq: 3000, q: 0.7 }, adsr: { a: 0.001, d: 0.012, s: 0, r: 0.008 }, gain: 0.15 });
        for (const [n, seed] of [[4, 4201], [12, 4203]]) out.push(
          { waveform: 'noise', noiseMix: 1, noiseSeed: seed, delay: at(n), filter: { type: 'bandpass', freq: 2600, q: 0.7 }, adsr: { a: 0.001, d: 0.1, s: 0, r: 0.05 }, gain: 0.3 },
          { waveform: 'triangle', freq: 210, delay: at(n), pitchBend: { to: 170, time: 0.04 }, adsr: { a: 0.001, d: 0.07, s: 0, r: 0.04 }, gain: 0.2 });
        for (let n = 0; n < 16; n++) out.push({
          waveform: 'noise', noiseMix: 1, noiseSeed: 4211 + n, delay: at(n) + 0.004, pan: n % 2 ? 0.25 : -0.15,
          filter: { type: 'highpass', freq: 8000, q: 1.2 },
          adsr: { a: 0.001, d: n === 14 ? 0.18 : 0.03, s: 0, r: 0.02 }, gain: 0.25 * (n === 14 ? 0.9 : n % 4 === 0 ? 0.7 : n % 2 ? 0.35 : 0.55) });
        // the crash on the landing
        out.push({ waveform: 'noise', noiseMix: 1, noiseSeed: 4231, delay: at(16), filter: { type: 'highpass', freq: 5000, q: 0.5 }, adsr: { a: 0.001, d: 0.7, s: 0, r: 0.2 }, gain: 0.07 });
        // Sparkles: quiet pings under the bar on E major pentatonic, growing toward the landing…
        const SPK = [3951.07, 2637.02, 4434.92, 3322.44, 2959.96, 2217.46, 3951.07, 4434.92, 2637.02, 2959.96, 3322.44, 4434.92];
        SPK.forEach((f, i) => out.push({
          waveform: 'sine', freq: f, delay: at(i * 1.3 + 0.3), pan: i % 2 ? 0.55 : -0.55,
          fm: { ratio: 4, index: 1, indexEnd: 0, time: 0.05 },
          adsr: { a: 0.001, d: 0.08, s: 0, r: 0.05 }, gain: 0.004 + i * 0.0006,
          echo: { delay: 0.12, feedback: 0.2, mix: 0.25 } }));
        // …a run up the scale on the landing…
        [1318.51, 1479.98, 1661.22, 1975.53, 2217.46, 2637.02, 2959.96, 3322.44, 3951.07, 5274.04].forEach((f, i) => out.push({
          waveform: 'sine', freq: f, delay: at(16) + i * 0.016, pan: -0.7 + i * 0.155,
          fm: { ratio: 3.01, index: 1.4, indexEnd: 0, time: 0.06 },
          adsr: { a: 0.001, d: 0.12, s: 0, r: 0.06 }, gain: 0.016, echo: { delay: 0.09, feedback: 0.2, mix: 0.25 } }));
        // …and pings trailing off after it, sparser and quieter.
        [3951.07, 5274.04, 3322.44, 6644.88, 3951.07, 4434.92, 2959.96, 6644.88].forEach((f, i) => out.push({
          waveform: 'sine', freq: f, delay: at(16) + 0.12 + i * 0.06 + i * i * 0.006, pan: [0.6, -0.6, 0.3, -0.4, 0.2, -0.7, 0.5, -0.2][i],
          fm: { ratio: 4, index: 1.1, indexEnd: 0, time: 0.05 },
          adsr: { a: 0.001, d: 0.08, s: 0, r: 0.05 }, gain: 0.013 * (1 - i / 9), echo: { delay: 0.12, feedback: 0.2, mix: 0.25 } }));
        // A hiss of shimmer swelling into the landing and dying after it.
        out.push({ waveform: 'noise', noiseMix: 1, delay: 0, filter: { type: 'highpass', freq: 7000, q: 0.7 },
          adsr: { a: at(16), d: 0.6, s: 0, r: 0.15 }, gain: 0.012,
          mods: [{ id: 'shim', type: 'rand', rate: 30, seed: 7, density: 0.4, to: [{ param: 'amp', amount: 0.8 }] }] });
        return out;
      })() } },

    // ── Vault Crack ──────────────────────────────────────────────────────────
    { id: 'vault-entry', name: 'Vault — approach', group: 'vault', category: 'sfx', priority: 4,
      config: { duration: 0.5, layers: [
        { waveform: 'triangle', freq: 70, pitchBend: { to: 300, time: 0.4 }, filter: { type: 'lowpass', freq: 1600, q: 1 }, adsr: { a: 0.02, d: 0.26, s: 0.2, r: 0.14 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 900, q: 1.2 }, adsr: { a: 0.001, d: 0.4, s: 0, r: 0.1 }, gain: 0.06 } ] } },
    { id: 'vault-tick', name: 'Vault — dial tick', group: 'vault', category: 'sfx', priority: 3,
      config: { duration: 0.04, layers: [
        { waveform: 'square', freq: 1500, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.01 }, filter: { type: 'bandpass', freq: 1800, q: 6 }, gain: 0.06 } ] } },
    { id: 'vault-set', name: 'Vault — tumbler drops', group: 'vault', category: 'sfx', priority: 6,
      config: { duration: 0.2, layers: [
        { waveform: 'triangle', freq: 220, pitchBend: { to: 90, time: 0.12 }, adsr: { a: 0.002, d: 0.16, s: 0, r: 0.05 }, filter: { type: 'lowpass', freq: 1400, q: 1 }, gain: 0.28 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 260, q: 2 }, adsr: { a: 0.001, d: 0.08, s: 0, r: 0.04 }, gain: 0.22 } ] } },
    { id: 'vault-slip', name: 'Vault — cam slips', group: 'vault', category: 'sfx', priority: 6,
      config: { duration: 0.24, layers: [
        { waveform: 'sawtooth', freq: 420, pitchBend: { to: 130, time: 0.2 }, filter: { type: 'bandpass', freq: 900, q: 2 }, adsr: { a: 0.002, d: 0.16, s: 0, r: 0.06 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 2200, q: 1 }, adsr: { a: 0.001, d: 0.1, s: 0, r: 0.05 }, gain: 0.24 } ] } },
    { id: 'vault-win', name: 'Vault — bolt retracts', group: 'vault', category: 'sfx', priority: 8,
      config: { duration: 0.7, layers: [
        { waveform: 'square', freq: 320, pitchBend: { to: 1200, time: 0.24 }, filter: { type: 'lowpass', freq: 4200, q: 1 }, adsr: { a: 0.005, d: 0.18, s: 0.1, r: 0.08 }, gain: 0.16 },
        { waveform: 'triangle', freq: 150, delay: 0.3, pitchBend: { to: 60, time: 0.22 }, adsr: { a: 0.002, d: 0.24, s: 0, r: 0.1 }, gain: 0.34 },
        { waveform: 'noise', noiseMix: 1, delay: 0.3, filter: { type: 'bandpass', freq: 220, q: 1.5 }, adsr: { a: 0.001, d: 0.12, s: 0, r: 0.06 }, gain: 0.2 } ] } },
    { id: 'vault-lose', name: 'Vault — tamper lockout', group: 'vault', category: 'sfx', priority: 8,
      config: { duration: 0.55, layers: [
        { waveform: 'sawtooth', freq: 180, pitchBend: { to: 44, time: 0.42 }, filter: { type: 'lowpass', freq: 800, q: 1 }, adsr: { a: 0.01, d: 0.24, s: 0.3, r: 0.26 }, gain: 0.22 },
        { waveform: 'noise', noiseMix: 1, delay: 0.05, filter: { type: 'highpass', freq: 2600, q: 1 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.04 }, gain: 0.28 } ] } },

    // ── Synth Lab (cook / splice) ────────────────────────────────────────────
    // The burner roar itself is a live loop (kept local in synthlab.js so its
    // gain can be ridden with the flame); these are the one-shot cues around it.
    { id: 'synth-entry', name: 'Synth Lab — chamber online', group: 'synth', category: 'sfx', priority: 4,
      config: { duration: 0.6, layers: [
        { waveform: 'triangle', freq: 80, pitchBend: { to: 360, time: 0.45 }, filter: { type: 'lowpass', freq: 2200, q: 1 }, adsr: { a: 0.03, d: 0.3, s: 0.25, r: 0.18 }, gain: 0.18 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1200, q: 0.8 }, adsr: { a: 0.08, d: 0.4, s: 0, r: 0.1 }, gain: 0.05 } ] } },
    { id: 'synth-ignite', name: 'Synth Lab — burner ignites', group: 'synth', category: 'sfx', priority: 5,
      config: { duration: 0.35, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 620, q: 1 }, adsr: { a: 0.015, d: 0.28, s: 0, r: 0.08 }, gain: 0.22 },
        { waveform: 'sine', freq: 130, pitchBend: { to: 60, time: 0.2 }, adsr: { a: 0.005, d: 0.2, s: 0, r: 0.08 }, gain: 0.2 } ] } },
    { id: 'synth-inband', name: 'Synth Lab — reaction stabilises', group: 'synth', category: 'sfx', priority: 6,
      config: { duration: 0.25, layers: [
        { waveform: 'sine', freq: 660, adsr: { a: 0.005, d: 0.14, s: 0, r: 0.08 }, gain: 0.13 },
        { waveform: 'sine', freq: 990, delay: 0.05, adsr: { a: 0.005, d: 0.16, s: 0, r: 0.1 }, gain: 0.09 } ] } },
    { id: 'synth-outband', name: 'Synth Lab — reaction drifts', group: 'synth', category: 'sfx', priority: 5,
      config: { duration: 0.18, layers: [
        { waveform: 'sine', freq: 300, pitchBend: { to: 175, time: 0.14 }, adsr: { a: 0.004, d: 0.12, s: 0, r: 0.05 }, gain: 0.09 } ] } },
    { id: 'synth-good', name: 'Synth Lab — clean cook', group: 'synth', category: 'sfx', priority: 8,
      config: { duration: 0.9, layers: [
        [523.25, 0], [659.25, 0.1], [783.99, 0.2], [1046.5, 0.32],
      ].flatMap(([freq, delay]) => ([
        { waveform: 'triangle', freq, delay, filter: { type: 'lowpass', freq: 2600, q: 0.5 }, adsr: { a: 0.02, d: 0.16, s: 0.3, r: 0.5 }, gain: 0.16 },
        { waveform: 'sine', freq: freq * 2, delay: delay + 0.02, adsr: { a: 0.03, d: 0.18, s: 0.12, r: 0.4 }, gain: 0.05 },
      ])) } },
    { id: 'synth-bad', name: 'Synth Lab — botched batch', group: 'synth', category: 'sfx', priority: 8,
      config: { duration: 0.75, layers: [
        { waveform: 'sawtooth', freq: 200, pitchBend: { to: 58, time: 0.5 }, filter: { type: 'lowpass', freq: 1000, q: 1 }, adsr: { a: 0.01, d: 0.3, s: 0.3, r: 0.25 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, delay: 0.06, filter: { type: 'bandpass', freq: 800, q: 1 }, adsr: { a: 0.02, d: 0.5, s: 0, r: 0.1 }, gain: 0.13 } ] } },

    // ── Flight (cockpit / takeoff / landing) ─────────────────────────────────
    // A grounded-real avionics register: engine spin-up, a takeoff-roll rumble,
    // a positive rotation chirp, a warning warble, a flare cue, tyre chirp on
    // touchdown, and the crash. The cockpit panel fires these by id.
    { id: 'flight-startup', name: 'Flight — engine start', group: 'flight', category: 'sfx', priority: 4,
      config: { duration: 0.8, layers: [
        { waveform: 'sawtooth', freq: 34, pitchBend: { to: 128, time: 0.7 }, filter: { type: 'lowpass', freq: 900, q: 1 }, adsr: { a: 0.06, d: 0.5, s: 0.4, r: 0.18 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 520, q: 0.7 }, adsr: { a: 0.1, d: 0.55, s: 0.2, r: 0.14 }, gain: 0.08 } ] } },
    { id: 'flight-roll', name: 'Flight — takeoff roll', group: 'flight', category: 'sfx', priority: 4,
      config: { duration: 0.6, layers: [
        { waveform: 'sawtooth', freq: 96, pitchBend: { to: 150, time: 0.5 }, filter: { type: 'lowpass', freq: 1100, q: 1 }, adsr: { a: 0.04, d: 0.4, s: 0.3, r: 0.14 }, gain: 0.16 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 760, q: 0.8 }, adsr: { a: 0.05, d: 0.45, s: 0.25, r: 0.1 }, gain: 0.1 } ] } },
    { id: 'flight-rotate', name: 'Flight — rotate / liftoff', group: 'flight', category: 'sfx', priority: 8,
      config: { duration: 0.55, layers: [
        { waveform: 'triangle', freq: 260, pitchBend: { to: 900, time: 0.34 }, filter: { type: 'lowpass', freq: 4200, q: 1 }, adsr: { a: 0.006, d: 0.18, s: 0.15, r: 0.12 }, gain: 0.16 },
        { waveform: 'sine', freq: 1500, delay: 0.24, adsr: { a: 0.004, d: 0.1, s: 0, r: 0.06 }, filter: { type: 'bandpass', freq: 1600, q: 4 }, gain: 0.14 } ] } },
    { id: 'flight-abort', name: 'Flight — abort / overrun', group: 'flight', category: 'sfx', priority: 6,
      config: { duration: 0.5, layers: [
        { waveform: 'sawtooth', freq: 240, pitchBend: { to: 70, time: 0.4 }, filter: { type: 'lowpass', freq: 1000, q: 1 }, adsr: { a: 0.004, d: 0.3, s: 0.1, r: 0.1 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 420, q: 1.5 }, adsr: { a: 0.002, d: 0.22, s: 0, r: 0.08 }, gain: 0.18 } ] } },
    { id: 'flight-warn', name: 'Flight — warning warble', group: 'flight', category: 'sfx', priority: 7,
      config: { duration: 0.3, layers: [
        { waveform: 'square', freq: 720, pitchBend: { to: 520, time: 0.12 }, adsr: { a: 0.003, d: 0.1, s: 0.2, r: 0.05 }, filter: { type: 'bandpass', freq: 900, q: 3 }, gain: 0.13 },
        { waveform: 'square', freq: 720, delay: 0.16, pitchBend: { to: 520, time: 0.12 }, adsr: { a: 0.003, d: 0.1, s: 0, r: 0.05 }, filter: { type: 'bandpass', freq: 900, q: 3 }, gain: 0.13 } ] } },
    { id: 'flight-approach', name: 'Flight — approach', group: 'flight', category: 'sfx', priority: 4,
      config: { duration: 0.5, layers: [
        { waveform: 'triangle', freq: 150, pitchBend: { to: 90, time: 0.4 }, filter: { type: 'lowpass', freq: 1400, q: 1 }, adsr: { a: 0.03, d: 0.28, s: 0.2, r: 0.14 }, gain: 0.16 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 700, q: 0.9 }, adsr: { a: 0.06, d: 0.4, s: 0, r: 0.1 }, gain: 0.05 } ] } },
    { id: 'flight-flare', name: 'Flight — flare cue', group: 'flight', category: 'sfx', priority: 6,
      config: { duration: 0.16, layers: [
        { waveform: 'sine', freq: 640, pitchBend: { to: 960, time: 0.1 }, adsr: { a: 0.003, d: 0.11, s: 0, r: 0.04 }, gain: 0.14 } ] } },
    { id: 'flight-touchdown', name: 'Flight — touchdown', group: 'flight', category: 'sfx', priority: 8,
      config: { duration: 0.4, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 320, q: 1.4 }, adsr: { a: 0.002, d: 0.12, s: 0, r: 0.06 }, gain: 0.2 },
        { waveform: 'sine', freq: 520, delay: 0.06, adsr: { a: 0.004, d: 0.12, s: 0, r: 0.06 }, gain: 0.1 },
        { waveform: 'sine', freq: 660, delay: 0.16, adsr: { a: 0.004, d: 0.12, s: 0, r: 0.06 }, gain: 0.09 } ] } },
    { id: 'flight-crash', name: 'Flight — crash', group: 'flight', category: 'sfx', priority: 8,
      config: { duration: 0.85, layers: [
        { waveform: 'sawtooth', freq: 150, pitchBend: { to: 34, time: 0.5 }, filter: { type: 'lowpass', freq: 700, q: 1 }, adsr: { a: 0.005, d: 0.4, s: 0.3, r: 0.3 }, gain: 0.24 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 480, q: 0.7 }, adsr: { a: 0.002, d: 0.5, s: 0.2, r: 0.2 }, gain: 0.2 } ] } },
    { id: 'flight-lock', name: 'Flight — target lock', group: 'flight', category: 'sfx', priority: 6,
      config: { duration: 0.35, layers: [
        { waveform: 'square', freq: 1320, adsr: { a: 0.002, d: 0.05, s: 0.6, r: 0.06 }, filter: { type: 'bandpass', freq: 1400, q: 5 }, gain: 0.08 },
        { waveform: 'square', freq: 1320, delay: 0.12, adsr: { a: 0.002, d: 0.05, s: 0.6, r: 0.06 }, filter: { type: 'bandpass', freq: 1400, q: 5 }, gain: 0.08 } ] } },
    { id: 'flight-guns', name: 'Flight — cannon burst', group: 'flight', category: 'sfx', priority: 8,
      config: { duration: 0.5, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 900, q: 1 }, adsr: { a: 0.001, d: 0.45, s: 0, r: 0.05 }, gain: 0.14 },
        { waveform: 'sawtooth', freq: 90, pitchBend: { to: 50, time: 0.4 }, adsr: { a: 0.001, d: 0.4, s: 0, r: 0.05 }, gain: 0.16 } ] } },

    // ── Boat fishing (client/game/js/panels/boatfish.js) ─────────────────────
    // The seat plays the cast and the lure's splash by name; the reel plays the rest.
    // The rod whipped forward from the thwart: air, then line running off the spool.
    { id: 'boatfish-cast', name: 'Boat fishing: cast', group: 'fishing', category: 'sfx', priority: 6,
      config: { duration: 0.55, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 700, q: 1.2, to: 2600, time: 0.18 }, adsr: { a: 0.02, d: 0.2, s: 0, r: 0.08 }, gain: 0.15 },
        { waveform: 'noise', noiseMix: 1, delay: 0.12, filter: { type: 'highpass', freq: 3200, q: 0.7 }, adsr: { a: 0.01, d: 0.34, s: 0, r: 0.08 }, gain: 0.06 },
        { waveform: 'triangle', freq: 1100, delay: 0.12, pitchBend: { to: 420, time: 0.36 }, filter: { type: 'bandpass', freq: 1300, q: 2 }, adsr: { a: 0.005, d: 0.34, s: 0, r: 0.06 }, gain: 0.05 } ] } },
    // The lure going in, well out from the boat: a small deep plop and a little spray.
    { id: 'boatfish-plop', name: 'Boat fishing: lure lands', group: 'fishing', category: 'sfx', priority: 5,
      config: { duration: 0.4, layers: [
        { waveform: 'sine', freq: 520, pitchBend: { to: 110, time: 0.07 }, adsr: { a: 0.001, d: 0.1, s: 0, r: 0.05 }, gain: 0.26 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 1100, q: 1 }, adsr: { a: 0.001, d: 0.16, s: 0, r: 0.08 }, gain: 0.12 },
        { waveform: 'noise', noiseMix: 1, delay: 0.06, filter: { type: 'highpass', freq: 3600, q: 0.8 }, adsr: { a: 0.001, d: 0.12, s: 0, r: 0.06 }, gain: 0.04 } ] } },
    // The float bobbing on a twitch: a light, high plip.
    { id: 'boatfish-plip', name: 'Boat fishing: float plip', group: 'fishing', category: 'sfx', priority: 4,
      config: { duration: 0.16, layers: [
        { waveform: 'sine', freq: 1400, pitchBend: { to: 620, time: 0.04 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.04 }, gain: 0.14 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2800, q: 2 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.04 } ] } },
    // A fish mouthing the lure: a small dull tap up the line. It's a nibble, so it stays quiet.
    { id: 'boatfish-nibble', name: 'Boat fishing: nibble on the float', group: 'fishing', category: 'sfx', priority: 6,
      config: { duration: 0.16, layers: [
        { waveform: 'triangle', freq: 300, pitchBend: { to: 170, time: 0.04 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.04 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1400, q: 2 }, adsr: { a: 0.001, d: 0.025, s: 0, r: 0.02 }, gain: 0.06 } ] } },
    // The take: the float pulled under, a deep gulp of water closing over it.
    { id: 'boatfish-take', name: 'Boat fishing: the float goes under', group: 'fishing', category: 'sfx', priority: 7,
      config: { duration: 0.34, layers: [
        { waveform: 'sine', freq: 260, pitchBend: { to: 90, time: 0.14 }, adsr: { a: 0.002, d: 0.2, s: 0, r: 0.08 }, gain: 0.34 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 900, q: 1 }, adsr: { a: 0.002, d: 0.12, s: 0, r: 0.06 }, gain: 0.12 } ] } },
    // The strike: the rod swept back through the air.
    { id: 'boatfish-strike', name: 'Boat fishing: the strike', group: 'fishing', category: 'sfx', priority: 7,
      config: { duration: 0.24, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 900, q: 1.2, to: 2800, time: 0.1 }, adsr: { a: 0.012, d: 0.14, s: 0, r: 0.05 }, gain: 0.14 },
        { waveform: 'triangle', freq: 180, pitchBend: { to: 110, time: 0.08 }, adsr: { a: 0.002, d: 0.08, s: 0, r: 0.04 }, gain: 0.12 } ] } },
    // The drag slipping as a fish takes line: a run of quick pawl clicks with a whine in them.
    { id: 'boatfish-drag', name: 'Boat fishing: drag slipping', group: 'fishing', category: 'sfx', priority: 6,
      config: { duration: 0.34, layers: [
        { waveform: 'square', freq: 46, filter: { type: 'bandpass', freq: 2600, q: 3 }, adsr: { a: 0.004, d: 0.28, s: 0.3, r: 0.05 }, gain: 0.1 },
        { waveform: 'sawtooth', freq: 1200, pitchBend: { to: 1050, time: 0.3 }, filter: { type: 'bandpass', freq: 1500, q: 7 }, adsr: { a: 0.01, d: 0.26, s: 0.2, r: 0.05 }, gain: 0.03 } ] } },
    // A fish breaking the surface and slapping back: spray, then a flat wet smack.
    { id: 'boatfish-jump', name: 'Boat fishing: a fish jumps', group: 'fishing', category: 'sfx', priority: 7,
      config: { duration: 0.55, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2600, q: 0.8 }, adsr: { a: 0.002, d: 0.2, s: 0, r: 0.08 }, gain: 0.16 },
        { waveform: 'noise', noiseMix: 1, delay: 0.1, filter: { type: 'bandpass', freq: 1000, q: 1.4 }, adsr: { a: 0.001, d: 0.09, s: 0, r: 0.05 }, gain: 0.2 },
        { waveform: 'sine', freq: 300, delay: 0.1, pitchBend: { to: 120, time: 0.1 }, adsr: { a: 0.001, d: 0.12, s: 0, r: 0.05 }, gain: 0.16 } ] } },
    // The net going under a fish and lifting it clear: a scoop of water and the mesh running.
    { id: 'boatfish-net', name: 'Boat fishing: netted', group: 'fishing', category: 'sfx', priority: 8,
      config: { duration: 0.6, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 1400, q: 1, to: 500, time: 0.3 }, adsr: { a: 0.02, d: 0.34, s: 0, r: 0.1 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, delay: 0.16, filter: { type: 'highpass', freq: 3000, q: 0.8 }, adsr: { a: 0.01, d: 0.3, s: 0, r: 0.1 }, gain: 0.06 } ] } },
    // One pawl click of the reel. Repeated while it winds in, and on a hit knock.
    { id: 'boatfish-click', name: 'Boat fishing: reel click', group: 'fishing', category: 'sfx', priority: 3,
      config: { duration: 0.06, layers: [
        { waveform: 'square', freq: 1500, filter: { type: 'bandpass', freq: 2200, q: 6 }, adsr: { a: 0.001, d: 0.02, s: 0, r: 0.01 }, gain: 0.07 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 4000, q: 1 }, adsr: { a: 0.001, d: 0.012, s: 0, r: 0.008 }, gain: 0.04 } ] } },
    // The line singing under load: a thin rising whine, played while the tension is high.
    { id: 'boatfish-zing', name: 'Boat fishing: line under tension', group: 'fishing', category: 'sfx', priority: 5,
      config: { duration: 0.36, layers: [
        { waveform: 'sawtooth', freq: 1900, pitchBend: { to: 2500, time: 0.3 }, filter: { type: 'bandpass', freq: 2400, q: 8 }, adsr: { a: 0.03, d: 0.22, s: 0.2, r: 0.08 }, gain: 0.04 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 5200, q: 4 }, adsr: { a: 0.03, d: 0.25, s: 0, r: 0.06 }, gain: 0.03 } ] } },
    // The line parting at the rod tip: a crack, a whipping twang, the slack falling away.
    { id: 'boatfish-snap', name: 'Boat fishing: line snaps', group: 'fishing', category: 'sfx', priority: 8,
      config: { duration: 0.5, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 2800, q: 1 }, adsr: { a: 0.001, d: 0.04, s: 0, r: 0.02 }, gain: 0.22 },
        { waveform: 'sawtooth', freq: 1300, pitchBend: { to: 160, time: 0.14 }, filter: { type: 'bandpass', freq: 1500, q: 3 }, adsr: { a: 0.001, d: 0.16, s: 0, r: 0.05 }, gain: 0.16 },
        { waveform: 'noise', noiseMix: 1, delay: 0.1, filter: { type: 'bandpass', freq: 600, q: 0.8, to: 250, time: 0.3 }, adsr: { a: 0.02, d: 0.3, s: 0, r: 0.08 }, gain: 0.07 } ] } },
    // A landed fish dropped in the box: a wet slap, a thump on the boards, water slopping.
    { id: 'boatfish-splash', name: 'Boat fishing: into the box', group: 'fishing', category: 'sfx', priority: 8,
      config: { duration: 0.7, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1400, q: 1 }, adsr: { a: 0.001, d: 0.08, s: 0, r: 0.04 }, gain: 0.22 },
        { waveform: 'triangle', freq: 150, delay: 0.02, pitchBend: { to: 70, time: 0.12 }, adsr: { a: 0.002, d: 0.16, s: 0, r: 0.08 }, gain: 0.32 },
        { waveform: 'noise', noiseMix: 1, delay: 0.14, filter: { type: 'lowpass', freq: 900, q: 1 }, adsr: { a: 0.03, d: 0.3, s: 0, r: 0.14 }, gain: 0.1 },
        { waveform: 'noise', noiseMix: 1, delay: 0.3, filter: { type: 'bandpass', freq: 2200, q: 1.5 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.07 } ] } },

    // ── Fishing (cast / reel) ────────────────────────────────────────────────
    // The reel ratchet as you wind the power up (rising click density is faked
    // with a short bandpassed-noise burst under a climbing tone).
    { id: 'fishing-charge', name: 'Fishing — reel charge', group: 'fishing', category: 'sfx', priority: 5,
      config: { duration: 0.4, layers: [
        { waveform: 'square', freq: 240, pitchBend: { to: 620, time: 0.34 }, filter: { type: 'bandpass', freq: 1400, q: 3 }, adsr: { a: 0.01, d: 0.3, s: 0.2, r: 0.08 }, gain: 0.07 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2600, q: 1.4 }, adsr: { a: 0.02, d: 0.3, s: 0.1, r: 0.06 }, gain: 0.05 } ] } },
    // The cast release — line paying out off the reel: an airy whip that falls away.
    { id: 'fishing-cast', name: 'Fishing — cast away', group: 'fishing', category: 'sfx', priority: 6,
      config: { duration: 0.42, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 1700, q: 0.7 }, adsr: { a: 0.005, d: 0.3, s: 0, r: 0.08 }, gain: 0.13 },
        { waveform: 'triangle', freq: 900, pitchBend: { to: 280, time: 0.3 }, filter: { type: 'bandpass', freq: 1200, q: 1 }, adsr: { a: 0.004, d: 0.26, s: 0, r: 0.08 }, gain: 0.10 } ] } },
    // The float plops onto the water — a fast pitch-drop body under a soft splash.
    { id: 'fishing-splash', name: 'Fishing — float lands', group: 'fishing', category: 'sfx', priority: 5,
      config: { duration: 0.34, layers: [
        { waveform: 'sine', freq: 420, pitchBend: { to: 90, time: 0.06 }, adsr: { a: 0.001, d: 0.12, s: 0, r: 0.05 }, gain: 0.3 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 1400, q: 1 }, adsr: { a: 0.001, d: 0.18, s: 0, r: 0.08 }, gain: 0.16 },
        { waveform: 'noise', noiseMix: 1, delay: 0.05, filter: { type: 'highpass', freq: 3000, q: 0.8 }, adsr: { a: 0.001, d: 0.1, s: 0, r: 0.05 }, gain: 0.07 } ] } },
    // FISH ON — the take: a hard upward yank, a water burst, an alert ping.
    { id: 'fishing-bite', name: 'Fishing — the strike', group: 'fishing', category: 'sfx', priority: 8,
      config: { duration: 0.5, layers: [
        { waveform: 'sawtooth', freq: 150, pitchBend: { to: 520, time: 0.12 }, filter: { type: 'lowpass', freq: 2600, q: 1 }, adsr: { a: 0.002, d: 0.16, s: 0.1, r: 0.1 }, gain: 0.16 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 900, q: 1 }, adsr: { a: 0.001, d: 0.2, s: 0, r: 0.08 }, gain: 0.2 },
        { waveform: 'square', freq: 1200, delay: 0.14, filter: { type: 'bandpass', freq: 1400, q: 5 }, adsr: { a: 0.002, d: 0.08, s: 0, r: 0.05 }, gain: 0.11 } ] } },
    // A single reel click as you engage the drag and start winding in.
    { id: 'fishing-reel', name: 'Fishing — reel bite', group: 'fishing', category: 'sfx', priority: 4,
      config: { duration: 0.1, layers: [
        { waveform: 'square', freq: 620, pitchBend: { to: 900, time: 0.06 }, filter: { type: 'bandpass', freq: 1600, q: 5 }, adsr: { a: 0.002, d: 0.07, s: 0, r: 0.03 }, gain: 0.08 } ] } },
    // Landed — a rising resolve, then the slab slaps onto the dock.
    { id: 'fishing-land', name: 'Fishing — landed', group: 'fishing', category: 'sfx', priority: 8,
      config: { duration: 0.7, layers: [
        { waveform: 'square', freq: 440, pitchBend: { to: 1320, time: 0.22 }, filter: { type: 'lowpass', freq: 5000, q: 1 }, adsr: { a: 0.005, d: 0.16, s: 0.1, r: 0.08 }, gain: 0.13 },
        { waveform: 'triangle', freq: 180, delay: 0.28, pitchBend: { to: 70, time: 0.2 }, adsr: { a: 0.002, d: 0.22, s: 0, r: 0.1 }, gain: 0.3 },
        { waveform: 'noise', noiseMix: 1, delay: 0.28, filter: { type: 'lowpass', freq: 900, q: 1 }, adsr: { a: 0.001, d: 0.12, s: 0, r: 0.06 }, gain: 0.16 } ] } },
    // The line snaps — a sharp twang/crack, then a low sinking-away.
    { id: 'fishing-snap', name: 'Fishing — line snaps', group: 'fishing', category: 'sfx', priority: 8,
      config: { duration: 0.46, layers: [
        { waveform: 'sawtooth', freq: 800, pitchBend: { to: 120, time: 0.1 }, filter: { type: 'bandpass', freq: 1400, q: 3 }, adsr: { a: 0.001, d: 0.14, s: 0, r: 0.05 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, delay: 0.04, filter: { type: 'highpass', freq: 2400, q: 1 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.03 }, gain: 0.2 },
        { waveform: 'triangle', freq: 160, delay: 0.08, pitchBend: { to: 50, time: 0.3 }, adsr: { a: 0.005, d: 0.24, s: 0.2, r: 0.2 }, gain: 0.15 } ] } },

    // ── The Kitchen Stage (client/game/js/panels/kitchen-stage.js) ───────────
    // What the panel itself makes. The verbs' own sounds (a flip striking the
    // pan, a stir) still come from the server's cooking.sfx, so these are only
    // the board, the hob, the fridge, the plate and the change of station.
    // The blade through the food and into the board: a wooden thump and a click.
    { id: 'kitchen-thock', name: 'Kitchen: knife stroke', group: 'kitchen', category: 'sfx', priority: 6,
      config: { duration: 0.18, layers: [
        { waveform: 'triangle', freq: 210, pitchBend: { to: 110, time: 0.05 }, adsr: { a: 0.001, d: 0.09, s: 0, r: 0.04 }, gain: 0.34 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2400, q: 2 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.12 } ] } },
    // A slow blade through something soft: a wet squash, no click.
    { id: 'kitchen-squash', name: 'Kitchen: crushed under the blade', group: 'kitchen', category: 'sfx', priority: 6,
      config: { duration: 0.3, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 700, q: 2 }, adsr: { a: 0.02, d: 0.2, s: 0, r: 0.08 }, gain: 0.22 },
        { waveform: 'sine', freq: 140, pitchBend: { to: 80, time: 0.2 }, adsr: { a: 0.01, d: 0.18, s: 0, r: 0.06 }, gain: 0.14 } ] } },
    // A food set down on the board, or a piece sliding off it.
    { id: 'kitchen-tap', name: 'Kitchen: on the board', group: 'kitchen', category: 'sfx', priority: 3,
      config: { duration: 0.1, layers: [
        { waveform: 'triangle', freq: 340, pitchBend: { to: 220, time: 0.03 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.2 } ] } },
    // The pan tossed: air past the food.
    { id: 'kitchen-whoosh', name: 'Kitchen: toss', group: 'kitchen', category: 'sfx', priority: 5,
      config: { duration: 0.3, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 600, q: 1.5, to: 2200, time: 0.2 }, adsr: { a: 0.04, d: 0.18, s: 0, r: 0.06 }, gain: 0.16 } ] } },
    // The knob's detent.
    { id: 'kitchen-knob', name: 'Kitchen: knob click', group: 'kitchen', category: 'sfx', priority: 3,
      config: { duration: 0.05, layers: [
        { waveform: 'square', freq: 1800, filter: { type: 'bandpass', freq: 2600, q: 6 }, adsr: { a: 0.001, d: 0.02, s: 0, r: 0.01 }, gain: 0.05 } ] } },
    // A plate set down on the slate.
    { id: 'kitchen-clink', name: 'Kitchen: plate down', group: 'kitchen', category: 'sfx', priority: 6,
      config: { duration: 0.5, layers: [
        { waveform: 'sine', freq: 2210, adsr: { a: 0.001, d: 0.3, s: 0, r: 0.15 }, gain: 0.06 },
        { waveform: 'sine', freq: 3170, adsr: { a: 0.001, d: 0.18, s: 0, r: 0.1 }, gain: 0.04 },
        { waveform: 'triangle', freq: 160, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.03 }, gain: 0.18 } ] } },
    // Moving between the board, the hob and the pass: one soft taiko stroke.
    { id: 'kitchen-taiko', name: 'Kitchen: change of station', group: 'kitchen', category: 'sfx', priority: 4,
      config: { duration: 0.45, layers: [
        { waveform: 'sine', freq: 96, pitchBend: { to: 58, time: 0.18 }, adsr: { a: 0.002, d: 0.32, s: 0, r: 0.1 }, gain: 0.3 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 500, q: 1 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.12 } ] } },

    // The hob, held (client/shared/kitchen-sound.js picks one): each loops with
    // AudioEngine.loopSound while its state holds, the dial sets its level, and a change of state
    // crossfades. `loop` is for the critic (scripts/audio/kitchen-sound-smoke.mjs); `duration`
    // is how long the Audio tab's preview holds it.
    // Fat in a dry pan: a bright hiss that wanders, sparse high spits, the odd bigger pop and the
    // oil moving under it.
    { id: 'kitchen-sizzle-dry', name: 'Kitchen: frying, held', group: 'kitchen', category: 'sfx', priority: 2, loop: 1,
      config: { duration: 2.5, layers: [
        bed(4101, { type: 'highpass', freq: 3600, q: 0.7 }, 0.042, { width: 0.6 }, [sway(4102, 1.3, 500, 0.3)]),
        bed(4103, { type: 'bandpass', freq: 5200, q: 1.1 }, 0.054, { width: 0.7 }, [gate(4104, 85, 0.12)]),
        bed(4105, { type: 'bandpass', freq: 2100, q: 2.2 }, 0.048, {}, [gate(4106, 30, 0.05)]),
        bed(4107, { type: 'bandpass', freq: 900, q: 0.8 }, 0.018, { noise: 'pink' }, [sway(4108, 0.8, 0, 0.4)]) ] } },
    // Food sweating in a wet pan, or a liquid at a simmer: duller steam, a soft crackle, a slow
    // blip of a bubble and a low warmth.
    { id: 'kitchen-sizzle-wet', name: 'Kitchen: sweating, held', group: 'kitchen', category: 'sfx', priority: 2, loop: 1,
      config: { duration: 2.5, layers: [
        bed(4201, { type: 'bandpass', freq: 2600, q: 0.6 }, 0.057, { noise: 'pink', width: 0.6 }, [sway(4202, 0.9, 400, 0.3)]),
        bed(4203, { type: 'bandpass', freq: 3400, q: 1.2 }, 0.057, { width: 0.6 }, [gate(4204, 45, 0.07)]),
        bed(4205, { type: 'bandpass', freq: 850, q: 7 }, 0.13, {}, [gate(4206, 14, 0.15), pitchRand(4207, 14, 500)]),
        bed(4208, { type: 'lowpass', freq: 420, q: 0.7 }, 0.048, { noise: 'brown' }, [sway(4209, 0.7, 0, 0.3)]) ] } },
    // A rolling boil: bubbles at scattered pitches, a few big slow ones, the water turning over,
    // bubbles bursting at the surface and a little steam.
    { id: 'kitchen-boil', name: 'Kitchen: rolling boil, held', group: 'kitchen', category: 'sfx', priority: 2, loop: 1,
      config: { duration: 2.5, layers: [
        bed(4301, { type: 'bandpass', freq: 620, q: 9 }, 0.18, {}, [gate(4302, 38, 0.3), pitchRand(4303, 38, 700)]),
        bed(4304, { type: 'bandpass', freq: 300, q: 7 }, 0.18, {}, [gate(4305, 12, 0.25), pitchRand(4306, 12, 500)]),
        bed(4307, { type: 'lowpass', freq: 500, q: 0.7 }, 0.072, { noise: 'brown' }, [sway(4308, 2, 0, 0.4)]),
        bed(4309, { type: 'bandpass', freq: 2400, q: 1.5 }, 0.045, {}, [gate(4310, 60, 0.08)]),
        bed(4311, { type: 'highpass', freq: 4200, q: 0.7 }, 0.023, { noise: 'pink', width: 0.6 }, [sway(4312, 0.6, 300, 0.3)]) ] } },
    // A fridge or a freezer with its door open: the compressor's hum and its harmonics, a rough
    // buzz in the casing and the fan.
    { id: 'kitchen-fridge-hum', name: 'Kitchen: fridge hum, held', group: 'kitchen', category: 'sfx', priority: 2, loop: 1,
      config: { duration: 2.5, layers: [
        { waveform: 'sine', freq: 100, vibrato: { rate: 0.3, depth: 3 }, adsr: { a: 0.4, d: 0.1, s: 1, r: 0.4 }, gain: 0.033 },
        { waveform: 'sawtooth', freq: 100, vibrato: { rate: 0.37, depth: 3 }, filter: { type: 'lowpass', freq: 500, q: 1.2 }, adsr: { a: 0.4, d: 0.1, s: 1, r: 0.4 }, gain: 0.019 },
        { waveform: 'square', freq: 200, filter: { type: 'bandpass', freq: 420, q: 2.5 }, adsr: { a: 0.4, d: 0.1, s: 1, r: 0.4 }, gain: 0.0078,
          mods: [sway(4401, 3, 0, 0.3)] },
        bed(4402, { type: 'bandpass', freq: 1500, q: 0.7 }, 0.013, { noise: 'pink' }, [sway(4403, 0.5, 300, 0.2)]) ] } },
    // A fridge door pulled open: the gasket peels off in three ticks, a soft pop, and cold air.
    { id: 'kitchen-seal-open', name: 'Kitchen: fridge seal, open', group: 'kitchen', category: 'sfx', priority: 4,
      config: { duration: 0.3, vary: { pitch: 25, gain: 0.8 }, layers: [
        tick(4501, 0, 1300, 0.2), tick(4502, 0.012, 1000, 0.15), tick(4503, 0.026, 900, 0.12),
        { waveform: 'triangle', freq: 240, delay: 0.02, pitchBend: { to: 130, time: 0.02 }, adsr: { a: 0.0008, d: 0.06, s: 0, r: 0.03, curve: 'exp' }, gain: 0.37 },
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4504, delay: 0.02, filter: { type: 'bandpass', freq: 480, q: 1.8 }, adsr: { a: 0.0005, d: 0.04, s: 0, r: 0.02, curve: 'exp' }, gain: 0.17 },
        { waveform: 'noise', noiseMix: 1, noise: 'pink', noiseSeed: 4505, delay: 0.03, filter: { type: 'bandpass', freq: 400, q: 1.2 },
          adsr: { a: 0.12, d: 0.2, s: 0, r: 0.08, curve: 'exp' }, gain: 0.1,
          mods: [{ id: 'sw', type: 'env', a: 0.18, d: 0.12, s: 1, r: 0.05, to: [{ param: 'filter.cutoff', amount: 2400 }] }] } ] } },
    // A fridge door shut: the door meets the gasket in a dull thump, a puff of air, and the jars
    // in the door rack knock together.
    { id: 'kitchen-seal-shut', name: 'Kitchen: fridge seal, shut', group: 'kitchen', category: 'sfx', priority: 4,
      config: { duration: 0.3, vary: { pitch: 25, gain: 0.8 }, layers: [
        { waveform: 'sine', freq: 225, pitchBend: { to: 90, time: 0.03 }, adsr: { a: 0.0008, d: 0.12, s: 0, r: 0.06, curve: 'exp' }, gain: 0.24 },
        { waveform: 'triangle', freq: 380, pitchBend: { to: 240, time: 0.012 }, adsr: { a: 0.0005, d: 0.06, s: 0, r: 0.03, curve: 'exp' }, gain: 0.12 },
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4601, filter: { type: 'bandpass', freq: 520, q: 1.6 }, adsr: { a: 0.0004, d: 0.04, s: 0, r: 0.02, curve: 'exp' }, gain: 0.096 },
        { waveform: 'noise', noiseMix: 1, noise: 'pink', noiseSeed: 4602, delay: 0.005, filter: { type: 'lowpass', freq: 1200, q: 0.6 }, adsr: { a: 0.004, d: 0.08, s: 0, r: 0.04, curve: 'exp' }, gain: 0.048 },
        { waveform: 'sine', freq: 3100, delay: 0.045, fm: { ratio: 3.5, index: 1.5, indexEnd: 0.2, time: 0.05 }, adsr: { a: 0.0006, d: 0.08, s: 0, r: 0.04, curve: 'exp' }, gain: 0.024 },
        { waveform: 'sine', freq: 2700, delay: 0.07, fm: { ratio: 3.5, index: 1.2, indexEnd: 0.2, time: 0.05 }, adsr: { a: 0.0006, d: 0.07, s: 0, r: 0.035, curve: 'exp' }, gain: 0.016 } ] } },
    // The knife stroke, by how firm the food is (kitchen-sound.js thockFor). Soft food gives
    // first, a damped squish, and the blade reaches the board after it, low and muffled.
    { id: 'kitchen-thock-soft', name: 'Kitchen: knife through soft food', group: 'kitchen', category: 'sfx', priority: 6,
      config: { duration: 0.12, vary: THOCK_VARY, layers: [
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4701, filter: { type: 'lowpass', freq: 900, q: 1.5 }, adsr: { a: 0.004, d: 0.05, s: 0, r: 0.03, curve: 'exp' }, gain: 0.29 },
        { waveform: 'triangle', freq: 260, delay: 0.012, pitchBend: { to: 150, time: 0.02 }, adsr: { a: 0.0008, d: 0.05, s: 0, r: 0.03, curve: 'exp' }, gain: 0.4 },
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4702, delay: 0.012, filter: { type: 'bandpass', freq: 420, q: 1.8 }, adsr: { a: 0.0005, d: 0.03, s: 0, r: 0.02, curve: 'exp' }, gain: 0.18 },
        tick(4703, 0.012, 2000, 0.09, 0.004) ] } },
    // Medium food: a click as the edge goes in, the board's knock, a thump and the fibres parting.
    { id: 'kitchen-thock-medium', name: 'Kitchen: knife through firm food', group: 'kitchen', category: 'sfx', priority: 6,
      config: { duration: 0.12, vary: THOCK_VARY, layers: [
        tick(4801, 0, 2600, 0.13, 0.005),
        { waveform: 'triangle', freq: 360, pitchBend: { to: 220, time: 0.012 }, adsr: { a: 0.0005, d: 0.07, s: 0, r: 0.035, curve: 'exp' }, gain: 0.26 },
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4802, filter: { type: 'bandpass', freq: 480, q: 1.8 }, adsr: { a: 0.0004, d: 0.045, s: 0, r: 0.025, curve: 'exp' }, gain: 0.15 },
        { waveform: 'sine', freq: 330, pitchBend: { to: 110, time: 0.03 }, adsr: { a: 0.0008, d: 0.09, s: 0, r: 0.045, curve: 'exp' }, gain: 0.28 },
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4803, filter: { type: 'bandpass', freq: 1400, q: 1 }, adsr: { a: 0.002, d: 0.03, s: 0, r: 0.02, curve: 'exp' }, gain: 0.066 } ] } },
    // Hard food: the root snaps under the edge, and the board rings like wood.
    { id: 'kitchen-thock-hard', name: 'Kitchen: knife through hard food', group: 'kitchen', category: 'sfx', priority: 6,
      config: { duration: 0.12, vary: THOCK_VARY, layers: [
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4901, filter: { type: 'bandpass', freq: 3600, q: 0.9 }, adsr: { a: 0.0005, d: 0.018, s: 0, r: 0.012, curve: 'exp' }, gain: 0.28 },
        tick(4902, 0, 5000, 0.11, 0.004),
        // (no waveform: a layer with one plays it and ignores `modes`)
        { gain: 0.28, modes: { hardness: 0.8, strike: 0.1, partials: [
          { freq: 300, decay: 0.14, gain: 1 }, { freq: 771, decay: 0.08, gain: 0.6 }, { freq: 1392, decay: 0.05, gain: 0.36 }, { freq: 2094, decay: 0.04, gain: 0.22 } ] } },
        { waveform: 'sine', freq: 360, pitchBend: { to: 120, time: 0.025 }, adsr: { a: 0.0008, d: 0.08, s: 0, r: 0.04, curve: 'exp' }, gain: 0.3 },
        { waveform: 'noise', noiseMix: 1, noiseSeed: 4903, filter: { type: 'bandpass', freq: 620, q: 1.8 }, adsr: { a: 0.0004, d: 0.04, s: 0, r: 0.02, curve: 'exp' }, gain: 0.14 } ] } },

    // ── Dialogue panel ───────────────────────────────────────────────────────
    // Conversation furniture, all deliberately under the threshold of "an alert":
    // these fire on every talk and every option click, so they read as weight and
    // presence, never as notification. Gains are the lowest in the catalog on
    // purpose — see DIALOGUE_SFX_GAIN in client/game/js/panels/dialogue.js.
    //
    // open — a low body thunk (the conversation taking the floor) under a short
    // breathy swell. No pitch rise: rising = "menu opened", flat = "someone turned
    // to face you".
    { id: 'dialogue-open', name: 'Dialogue — engage', group: 'dialogue', category: 'sfx', priority: 5,
      config: { duration: 0.3, layers: [
        { waveform: 'triangle', freq: 120, pitchBend: { to: 84, time: 0.14 }, adsr: { a: 0.004, d: 0.2, s: 0, r: 0.09 }, gain: 0.3 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 700, q: 1.2 }, adsr: { a: 0.02, d: 0.12, s: 0, r: 0.07 }, gain: 0.1 } ] } },
    // line — the pip that lands as the speaker starts talking, timed with the
    // first characters of the typewriter reveal. One soft mid pip, nothing more.
    { id: 'dialogue-line', name: 'Dialogue — speaker begins', group: 'dialogue', category: 'sfx', priority: 4,
      config: { duration: 0.1, layers: [
        { waveform: 'sine', freq: 660, adsr: { a: 0.003, d: 0.07, s: 0, r: 0.04 }, gain: 0.11 },
        { waveform: 'sine', freq: 990, delay: 0.015, adsr: { a: 0.003, d: 0.05, s: 0, r: 0.03 }, gain: 0.05 } ] } },
    // opt — a dry key press. Short enough to spam through a fast conversation.
    { id: 'dialogue-opt', name: 'Dialogue — choose line', group: 'dialogue', category: 'sfx', priority: 5,
      config: { duration: 0.08, layers: [
        { waveform: 'square', freq: 380, pitchBend: { to: 300, time: 0.03 }, filter: { type: 'lowpass', freq: 2200, q: 1 }, adsr: { a: 0.001, d: 0.04, s: 0, r: 0.02 }, gain: 0.16 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 3000, q: 1 }, adsr: { a: 0.001, d: 0.02, s: 0, r: 0.015 }, gain: 0.07 } ] } },
    // close — the open thunk, inverted and shorter: the floor handed back.
    { id: 'dialogue-close', name: 'Dialogue — disengage', group: 'dialogue', category: 'sfx', priority: 5,
      config: { duration: 0.22, layers: [
        { waveform: 'triangle', freq: 150, pitchBend: { to: 62, time: 0.16 }, adsr: { a: 0.003, d: 0.16, s: 0, r: 0.07 }, gain: 0.24 } ] } },

    // refuse — the shop saying no. A flat descending double-thud with no tail:
    // deliberately the least musical thing in the group, because every other
    // dialogue cue is an invitation and this one is a door. Falls rather than
    // rises for the same reason `close` does.
    { id: 'dialogue-refuse', name: 'Dialogue — vendor refuses', group: 'dialogue', category: 'sfx', priority: 6,
      config: { duration: 0.26, layers: [
        { waveform: 'square', freq: 196, pitchBend: { to: 150, time: 0.05 }, filter: { type: 'lowpass', freq: 1400, q: 1 }, adsr: { a: 0.002, d: 0.06, s: 0, r: 0.03 }, gain: 0.2 },
        { waveform: 'square', freq: 147, delay: 0.09, pitchBend: { to: 110, time: 0.06 }, filter: { type: 'lowpass', freq: 1200, q: 1 }, adsr: { a: 0.002, d: 0.08, s: 0, r: 0.04 }, gain: 0.22 },
        { waveform: 'noise', noiseMix: 1, delay: 0.09, filter: { type: 'lowpass', freq: 600, q: 0.8 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.08 } ] } },

    // ── Interface (every button in the client) ───────────────────────────────
    // The sound contract for the chrome: one delegated listener (client/game/js/ui-sound.js)
    // plays these for any button, tab or pill, so a click answers the hand the way a game menu
    // does. Category 'ui' is the dry bus: the sfx slider moves it and the room reverb never
    // reaches it. They fire constantly, so every one is short, quiet and above the voice band.
    //
    // hover — the faintest tick, felt more than heard. Pointer only, never keyboard focus, so it
    // never talks over a screen reader.
    { id: 'ui-hover', name: 'Interface — hover', group: 'interface', category: 'ui', priority: 2,
      config: { duration: 0.04, layers: [
        { waveform: 'sine', freq: 2400, adsr: { a: 0.001, d: 0.018, s: 0, r: 0.012 }, gain: 0.035 } ] } },
    // confirm — a dry key with a lift: up a fifth, so it reads as "yes".
    { id: 'ui-confirm', name: 'Interface — confirm', group: 'interface', category: 'ui', priority: 4,
      config: { duration: 0.1, layers: [
        { waveform: 'triangle', freq: 880, adsr: { a: 0.001, d: 0.035, s: 0, r: 0.02 }, gain: 0.09 },
        { waveform: 'triangle', freq: 1320, delay: 0.028, adsr: { a: 0.001, d: 0.045, s: 0, r: 0.025 }, gain: 0.07 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 3500, q: 1 }, adsr: { a: 0.001, d: 0.012, s: 0, r: 0.01 }, gain: 0.04 } ] } },
    // cancel — the confirm turned over: down a fourth, a touch lower and softer. Back, close, revert.
    { id: 'ui-cancel', name: 'Interface — back / cancel', group: 'interface', category: 'ui', priority: 4,
      config: { duration: 0.11, layers: [
        { waveform: 'triangle', freq: 660, adsr: { a: 0.001, d: 0.035, s: 0, r: 0.02 }, gain: 0.08 },
        { waveform: 'triangle', freq: 495, delay: 0.03, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.07 } ] } },
    // tab — a switch detent: a click with a short body, no pitch movement. Tabs, segments, pills.
    { id: 'ui-tab', name: 'Interface — tab / toggle', group: 'interface', category: 'ui', priority: 3,
      config: { duration: 0.06, layers: [
        { waveform: 'square', freq: 1150, filter: { type: 'lowpass', freq: 2600, q: 1 }, adsr: { a: 0.001, d: 0.018, s: 0, r: 0.012 }, gain: 0.05 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 4200, q: 2 }, adsr: { a: 0.001, d: 0.01, s: 0, r: 0.008 }, gain: 0.06 } ] } },
    // open — a panel sliding up: a short rising sweep over a breath of air.
    { id: 'ui-open', name: 'Interface — panel open', group: 'interface', category: 'ui', priority: 4,
      config: { duration: 0.16, layers: [
        { waveform: 'sine', freq: 420, pitchBend: { to: 900, time: 0.09 }, adsr: { a: 0.004, d: 0.09, s: 0, r: 0.05 }, gain: 0.07 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2200, q: 0.9 }, adsr: { a: 0.02, d: 0.06, s: 0, r: 0.04 }, gain: 0.04 } ] } },
    // close — the open, falling.
    { id: 'ui-close', name: 'Interface — panel close', group: 'interface', category: 'ui', priority: 4,
      config: { duration: 0.15, layers: [
        { waveform: 'sine', freq: 860, pitchBend: { to: 380, time: 0.09 }, adsr: { a: 0.003, d: 0.08, s: 0, r: 0.05 }, gain: 0.06 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1600, q: 0.9 }, adsr: { a: 0.01, d: 0.05, s: 0, r: 0.04 }, gain: 0.03 } ] } },
    // purchase — the till in a garage (panels/depot-shell.js): the drawer's thunk, then two bright
    // bells up an octave and a fifth. Louder and longer than a confirm, because it is news.
    { id: 'ui-purchase', name: 'Interface — purchase', group: 'interface', category: 'ui', priority: 5,
      config: { duration: 0.6, layers: [
        { waveform: 'sine', freq: 140, pitchBend: { to: 70, time: 0.08 }, adsr: { a: 0.002, d: 0.08, s: 0, r: 0.04 }, gain: 0.14 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2400, q: 1.2 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.07 },
        { waveform: 'triangle', freq: 1568, delay: 0.06, adsr: { a: 0.001, d: 0.22, s: 0, r: 0.12 }, gain: 0.08 },
        { waveform: 'sine', freq: 3136, delay: 0.06, adsr: { a: 0.001, d: 0.12, s: 0, r: 0.08 }, gain: 0.03 },
        { waveform: 'triangle', freq: 2349, delay: 0.16, adsr: { a: 0.001, d: 0.32, s: 0, r: 0.18 }, gain: 0.09 },
        { waveform: 'sine', freq: 4698, delay: 0.16, adsr: { a: 0.001, d: 0.16, s: 0, r: 0.1 }, gain: 0.03 } ] } },

    // ── Accolades ────────────────────────────────────────────────────────────
    // A quick E arpeggio on bass with sparkles on top (accolades-banner.js).
    //   0-390 ms   E1 G#1 B1 and an octave pop on E2 on bass, with an electric
    //              guitar doubling it two octaves up, 130 ms apart, short so it
    //              never gets tiring. One bass voice: a saw
    //              and a detuned square through a resonant lowpass whose
    //              envelope snaps open on each note, tube drive for grit, a
    //              boost round 800 Hz so it speaks in the high mids, a sine sub
    //              an octave down and a pick click on each attack.
    //   kicks      on the first note and on the pop; a hi-hat on every note
    //   sparkles   in E major the whole way: quiet pings and a hiss growing from
    //              the start, a fast upward run on the pop, then pings trailing
    //              off. ~1.3 s in all
    // `duration` is the SUSTAIN HOLD; every layer decays on its own.
    { id: 'accolade-unlock', name: 'Accolades — entry logged', group: 'accolades', category: 'sfx', priority: 9,
      config: { duration: 0.05, layers: [
        // A slap-bass pickup, 130 ms a note, down in the first octave:
        // [note Hz, start s, decay s, slide-from Hz or 0, velocity, pop]
        // E1, G#1, B1 and the octave pop on E2, which rings a little. The pop is
        // brighter with a harder click; the sparkles take over from it.
        ...[
          [41.2,   0,    0.1,  0, 0.9,  0],
          [51.91,  0.13, 0.09, 0, 0.8,  0],
          [61.74,  0.26, 0.09, 0, 0.85, 0],
          [82.41,  0.39, 0.3,  0, 1,    1],
        ].flatMap(([f, d, len, from, vel, pop], i, all) => {
          const last = i === all.length - 1;
          const env = { a: 0.002, d: len, s: 0, r: last ? 0.12 : 0.03 };
          const fenv = [{ id: 'f', type: 'env', a: 0.001, d: last ? 0.2 : Math.max(0.04, len), s: 0, r: 0.05,
            to: [{ param: 'filter.cutoff', amount: (pop ? 3600 : 2600) * vel * vel }] }];
          const pitch = from ? { freq: from, pitchBend: { to: f, time: 0.07 } } : { freq: f };
          const sub = pitch;
          return [
            { waveform: 'sawtooth', ...pitch, delay: d,
              filter: { type: 'lowpass', freq: 420, q: 5 }, drive: 0.5, driveType: 'tube',
              eq: { mid: 7, midFreq: 800, high: -3 },
              adsr: env, gain: 0.011 * vel, mods: fenv },
            { waveform: 'square', ...pitch, delay: d, detune: 10,
              filter: { type: 'lowpass', freq: 380, q: 3 },
              adsr: env, gain: 0.015 * vel, mods: fenv },
            { waveform: 'sine', ...sub, delay: d, adsr: env, gain: 0.028 * vel },
            { waveform: 'noise', noiseMix: 1, delay: d, filter: { type: 'bandpass', freq: pop ? 3200 : 1800, q: 1.2 },
              adsr: { a: 0.001, d: pop ? 0.03 : 0.02, s: 0, r: 0.01 }, gain: (pop ? 0.06 : last ? 0.05 : 0.035) * vel },
          ];
        }),
        // Electric guitar: the arpeggio where the bass used to be, E3 G#3 B3
        // and a held E4 with vibrato. Two detuned saws, fuzz, a cabinet-ish
        // lowpass and a mid bump, chorused a little.
        ...[[164.81, 0, 0.11], [207.65, 0.13, 0.11], [246.94, 0.26, 0.11], [329.63, 0.39, 0.55]].flatMap(([f, d, len], i) => [-6, 6].map(dt => ({
          waveform: 'sawtooth', freq: f, delay: d + 0.006, detune: dt, pan: dt < 0 ? -0.35 : 0.35,
          drive: 0.8, driveType: 'fuzz',
          filter: { type: 'lowpass', freq: 3200, q: 1.4 },
          eq: { mid: 5, midFreq: 1400, low: -6 },
          adsr: { a: 0.003, d: len, s: 0, r: i === 3 ? 0.2 : 0.04 }, gain: 0.0024,
          chorus: { delay: 0.012, depth: 0.3, rate: 1.2, mix: 0.3 },
          ...(i === 3 ? { vibrato: { rate: 5.5, depth: 18 } } : {}),
        }))),
        // Kicks: on the first note and on the pop. A sine falling fast with a
        // short click on top, so it thumps on a laptop as well as a sub.
        ...[[0, 0.85], [0.39, 1]].flatMap(([d, v]) => [
          { waveform: 'sine', freq: 170, delay: d, pitchBend: { to: 48, time: 0.07 },
            adsr: { a: 0.001, d: 0.18, s: 0, r: 0.05 }, gain: 0.3 * v },
          { waveform: 'noise', noiseMix: 1, delay: d, filter: { type: 'lowpass', freq: 3000, q: 0.7 },
            adsr: { a: 0.001, d: 0.012, s: 0, r: 0.008 }, gain: 0.15 * v },
        ]),
        // Hi-hats: a closed tick on each bass note, the pop's a little open.
        ...[[0, 0.7, 0.03], [0.13, 0.5, 0.03], [0.26, 0.6, 0.03], [0.39, 0.9, 0.12]].map(([d, v, len], i) => ({
          waveform: 'noise', noiseMix: 1, delay: d + 0.004, pan: i % 2 ? 0.25 : -0.15,
          filter: { type: 'highpass', freq: 8000, q: 1.2 },
          adsr: { a: 0.001, d: len, s: 0, r: 0.02 }, gain: 0.25 * v,
        })),
        // Sparkles, part 0: quiet pings in the background from the start,
        // growing toward the pop.
        ...[3951, 2637, 5274, 3322.4, 4434.9, 2960, 3951].map((f, i) => ({
          waveform: 'sine', freq: f, delay: 0.02 + i * 0.055 + (i % 2) * 0.012,
          pan: [-0.6, 0.5, -0.3, 0.7, -0.5, 0.3, -0.1][i],
          fm: { ratio: 4, index: 1, indexEnd: 0, time: 0.05 },
          adsr: { a: 0.001, d: 0.08, s: 0, r: 0.05 }, gain: 0.004 + i * 0.0012,
          echo: { delay: 0.12, feedback: 0.2, mix: 0.25 },
        })),
        // Sparkles, part 1: a fast run up E major on the pop, 16 ms a step.
        ...[1975.5, 2637, 3322.4, 3951, 4434.9, 5274].map((f, i) => ({
          waveform: 'sine', freq: f, delay: 0.39 + i * 0.016, pan: -0.7 + i * 0.28,
          fm: { ratio: 3.01, index: 1.4, indexEnd: 0, time: 0.06 },
          adsr: { a: 0.001, d: 0.12, s: 0, r: 0.06 }, gain: 0.016,
          echo: { delay: 0.09, feedback: 0.2, mix: 0.25 },
        })),
        // Sparkles, part 2: high pings trailing off after the pop, sparser and quieter.
        ...[3951, 5274, 3322.4, 6644.9, 3951, 5274, 4434.9, 6644.9].map((f, i) => ({
          waveform: 'sine', freq: f, delay: 0.5 + i * 0.06 + i * i * 0.006,
          pan: [0.6, -0.6, 0.3, -0.4, 0.2, -0.7, 0.5, -0.2][i],
          fm: { ratio: 4, index: 1.1, indexEnd: 0, time: 0.05 },
          adsr: { a: 0.001, d: 0.08, s: 0, r: 0.05 }, gain: 0.013 * (1 - i / 9),
          echo: { delay: 0.12, feedback: 0.2, mix: 0.25 },
        })),
        // A hiss of shimmer under the sparkles.
        { waveform: 'noise', noiseMix: 1, delay: 0, filter: { type: 'highpass', freq: 7000, q: 0.7 },
          adsr: { a: 0.39, d: 0.55, s: 0, r: 0.15 }, gain: 0.016,
          mods: [{ id: 'shim', type: 'rand', rate: 30, seed: 7, density: 0.4, to: [{ param: 'amp', amount: 0.8 }] }] },
      ] } },

    // ── Trading cards (machine + pack opening) ───────────────────────────────
    // The whole point of this set is ESCALATION: a common flips with a dry paper
    // tick and nothing else, and every rung above it adds a layer rather than
    // swapping to a different sound. So the ear learns the ladder — you know
    // you've hit something before you can read the card, which is the only way
    // the reveal animation has anything to land on.
    { id: 'cards-vend', name: 'Cards — machine vends a sleeve', group: 'cards', category: 'sfx', priority: 6,
      config: { duration: 0.5, layers: [
        // Solenoid clunk, auger turn, then the sleeve hitting the tray flap.
        { waveform: 'square', freq: 120, pitchBend: { to: 54, time: 0.09 }, filter: { type: 'lowpass', freq: 900, q: 1 }, adsr: { a: 0.001, d: 0.1, s: 0, r: 0.06 }, gain: 0.36 },
        { waveform: 'noise', noiseMix: 1, delay: 0.06, filter: { type: 'bandpass', freq: 620, q: 1.2 }, adsr: { a: 0.02, d: 0.16, s: 0.2, r: 0.1 }, gain: 0.16 },
        { waveform: 'triangle', freq: 210, delay: 0.28, pitchBend: { to: 130, time: 0.07 }, adsr: { a: 0.001, d: 0.09, s: 0, r: 0.06 }, gain: 0.26 },
        { waveform: 'noise', noiseMix: 1, delay: 0.3, filter: { type: 'highpass', freq: 2600, q: 0.8 }, adsr: { a: 0.001, d: 0.07, s: 0, r: 0.05 }, gain: 0.14 } ] } },

    // ── The vend, as a MECHANISM ─────────────────────────────────────────────
    // The cabinet's four moving parts get four cues, played in sequence by the
    // panel as the sleeve travels: coil turns, sleeve is caught, belt carries it
    // across, chute drops it and the flap bangs. They are deliberately SHORT and
    // dry — this is machinery in a shop, not a fanfare — and they are sequenced
    // rather than mixed, so one set of four covers a vend of any length.
    //
    // `cards-vend` above stays exactly as it was and is now the ACCEPT: the thump
    // of the machine taking your money, before any of this runs.
    { id: 'cards-coil', name: 'Cards — the coil turns', group: 'cards', category: 'sfx', priority: 6,
      config: { duration: 0.8, layers: [
        // Motor: a low saw under a lowpass, spinning up and settling.
        { waveform: 'sawtooth', freq: 62, pitchBend: { to: 94, time: 0.14 }, filter: { type: 'lowpass', freq: 420, q: 3 }, adsr: { a: 0.03, d: 0.1, s: 0.7, r: 0.16 }, gain: 0.1 },
        // Ratchet — the auger's teeth passing. Eight clicks IS the turn; the ear
        // counts them, which is what makes the coil look like it moved.
        ...Array.from({ length: 8 }, (_, i) => ({
          waveform: 'noise', noiseMix: 1, delay: 0.05 + i * 0.062,
          filter: { type: 'bandpass', freq: 1500 + (i % 3) * 260, q: 6 },
          adsr: { a: 0.001, d: 0.024, s: 0, r: 0.018 }, gain: 0.075,
        })),
        { waveform: 'triangle', freq: 150, delay: 0.56, pitchBend: { to: 98, time: 0.06 }, adsr: { a: 0.001, d: 0.07, s: 0, r: 0.05 }, gain: 0.09 } ] } },

    // Caught. A soft foil slap on sprung metal — body first, then the paddle
    // ringing off it. Doubles as the sound of anything light landing in the
    // cabinet, which is why it is not named for the sleeve.
    { id: 'cards-catch', name: 'Cards — caught by the paddle', group: 'cards', category: 'sfx', priority: 5,
      config: { duration: 0.34, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 900, q: 1.1 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.05 }, gain: 0.16 },
        { waveform: 'triangle', freq: 320, pitchBend: { to: 210, time: 0.05 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.05 }, gain: 0.1 },
        { waveform: 'sine', freq: 1180, delay: 0.02, adsr: { a: 0.002, d: 0.16, s: 0, r: 0.1 }, gain: 0.035 } ] } },

    // The belt. Filtered noise with a slow tremolo-ish envelope and a rubber
    // seam ticking past twice — cheap, and unmistakably a conveyor.
    { id: 'cards-belt', name: 'Cards — the belt carries it across', group: 'cards', category: 'sfx', priority: 4,
      config: { duration: 0.9, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 700, q: 1.4 }, adsr: { a: 0.06, d: 0.1, s: 0.75, r: 0.2 }, gain: 0.09 },
        { waveform: 'sawtooth', freq: 84, filter: { type: 'lowpass', freq: 300, q: 2 }, adsr: { a: 0.05, d: 0.1, s: 0.6, r: 0.18 }, gain: 0.055 },
        { waveform: 'noise', noiseMix: 1, delay: 0.24, filter: { type: 'bandpass', freq: 1250, q: 5 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.055 },
        { waveform: 'noise', noiseMix: 1, delay: 0.56, filter: { type: 'bandpass', freq: 1250, q: 5 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.055 } ] } },

    // The chute and the flap. The tumble is a scrape, the flap is a sprung metal
    // BANG, and the two together are the payoff the whole cabinet exists for.
    { id: 'cards-chute', name: 'Cards — down the chute, flap bangs', group: 'cards', category: 'sfx', priority: 7,
      config: { duration: 0.7, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1700, q: 0.9 }, adsr: { a: 0.01, d: 0.16, s: 0.2, r: 0.1 }, gain: 0.12 },
        { waveform: 'square', freq: 190, delay: 0.2, pitchBend: { to: 76, time: 0.07 }, filter: { type: 'lowpass', freq: 1200, q: 1.2 }, adsr: { a: 0.001, d: 0.11, s: 0, r: 0.08 }, gain: 0.3 },
        { waveform: 'noise', noiseMix: 1, delay: 0.2, filter: { type: 'highpass', freq: 2800, q: 0.8 }, adsr: { a: 0.001, d: 0.07, s: 0, r: 0.05 }, gain: 0.13 },
        // The flap swinging back and settling.
        { waveform: 'triangle', freq: 240, delay: 0.36, pitchBend: { to: 160, time: 0.06 }, adsr: { a: 0.001, d: 0.08, s: 0, r: 0.06 }, gain: 0.1 },
        { waveform: 'triangle', freq: 200, delay: 0.5, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.05 }, gain: 0.05 } ] } },

    // ── panel interaction ────────────────────────────────────────────────────
    // ONE tick for every affordance in the cabinet — selecting a coil, pressing a
    // button, closing the panel. Deliberately generic and deliberately tiny: a
    // distinct sound per control would make the machine chatty, and a UI cue that
    // reuses itself is one a player stops hearing and starts feeling.
    // A slot machine on the casino floor (gl/room-slots.js, played by freelook-view.js owSlotTick)
    // The lever: a ratchet of six clicks as it goes down, then the clunk of the catch letting the reels go.
    { id: 'slots-lever', name: 'Slots: lever pulled', group: 'slots', category: 'sfx', priority: 5,
      config: { duration: 0.42, layers: [
        ...[0, 0.026, 0.05, 0.072, 0.093, 0.112].map((delay, i) => ({ waveform: 'noise', noiseMix: 1, delay, filter: { type: 'bandpass', freq: 3200 - i * 180, q: 6 }, adsr: { a: 0.001, d: 0.012, s: 0, r: 0.01 }, gain: 0.16 })),
        { waveform: 'triangle', freq: 150, delay: 0.16, pitchBend: { to: 70, time: 0.08 }, adsr: { a: 0.001, d: 0.1, s: 0, r: 0.06 }, gain: 0.42 },
        { waveform: 'noise', noiseMix: 1, delay: 0.16, filter: { type: 'lowpass', freq: 1400, q: 1 }, adsr: { a: 0.001, d: 0.04, s: 0, r: 0.03 }, gain: 0.2 } ] } },
    // A reel stopping: a short damped thunk and the click of the detent.
    { id: 'slots-reel-stop', name: 'Slots: reel stops', group: 'slots', category: 'sfx', priority: 4,
      config: { duration: 0.18, layers: [
        { waveform: 'triangle', freq: 190, pitchBend: { to: 110, time: 0.05 }, adsr: { a: 0.001, d: 0.07, s: 0, r: 0.04 }, gain: 0.32 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2400, q: 4 }, adsr: { a: 0.001, d: 0.018, s: 0, r: 0.015 }, gain: 0.12 } ] } },
    // A win: coins dropping into the tray, each a bright clink with two inharmonic partials.
    { id: 'slots-coins', name: 'Slots: coins in the tray', group: 'slots', category: 'sfx', priority: 6,
      config: { duration: 1.5, layers: [
        [0.0, 3150], [0.07, 3480], [0.15, 2980], [0.21, 3620], [0.3, 3260], [0.36, 3050], [0.45, 3540], [0.53, 3190], [0.62, 3400], [0.74, 3080], [0.88, 3320], [1.02, 3600],
      ].flatMap(([delay, freq]) => ([
        { waveform: 'sine', freq, delay, adsr: { a: 0.001, d: 0.09, s: 0, r: 0.08 }, gain: 0.06 },
        { waveform: 'sine', freq: freq * 1.52, delay, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.05 }, gain: 0.035 },
      ])) } },
    // A jackpot: the bell over the machine, struck again and again, two notes a third apart.
    { id: 'slots-jackpot', name: 'Slots: jackpot bell', group: 'slots', category: 'sfx', priority: 8,
      config: { duration: 2.6, layers: [
        [0, 880], [0.18, 1108.7], [0.36, 880], [0.54, 1108.7], [0.72, 880], [0.9, 1108.7], [1.08, 880], [1.26, 1108.7],
      ].flatMap(([delay, freq]) => ([
        { waveform: 'sine', freq, delay, adsr: { a: 0.002, d: 0.5, s: 0, r: 0.6 }, gain: 0.09 },
        { waveform: 'sine', freq: freq * 2.76, delay, adsr: { a: 0.002, d: 0.22, s: 0, r: 0.3 }, gain: 0.04 },
      ])) } },

    { id: 'cards-ui', name: 'Cards — panel tick', group: 'cards', category: 'sfx', priority: 3,
      config: { duration: 0.1, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2600, q: 3.5 }, adsr: { a: 0.001, d: 0.025, s: 0, r: 0.02 }, gain: 0.09 },
        { waveform: 'sine', freq: 1046, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.045 } ] } },

    // Refused — an empty coil, a disabled button, not enough credit. A flat
    // detuned pair, the sound every vending machine in the world makes at you.
    { id: 'cards-deny', name: 'Cards — machine refuses', group: 'cards', category: 'sfx', priority: 5,
      config: { duration: 0.32, layers: [
        { waveform: 'square', freq: 196, filter: { type: 'lowpass', freq: 1400, q: 1 }, adsr: { a: 0.002, d: 0.1, s: 0.3, r: 0.08 }, gain: 0.07 },
        { waveform: 'square', freq: 185, filter: { type: 'lowpass', freq: 1400, q: 1 }, adsr: { a: 0.002, d: 0.1, s: 0.3, r: 0.08 }, gain: 0.07 } ] } },

    // The gold under the foil. Fires between the tear and the first card, so it
    // has to read as a REVALUATION rather than a win — a bright rising fifth
    // over a shimmer, deliberately shorter and less final than a legendary flip,
    // because it is a promise about the cards rather than one of them.
    { id: 'cards-hot', name: 'Cards — the sleeve runs hot', group: 'cards', category: 'sfx', priority: 9,
      config: { duration: 1.2, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 3200, q: 0.8 }, adsr: { a: 0.18, d: 0.3, s: 0, r: 0.2 }, gain: 0.08 },
        { waveform: 'sine', freq: 659, delay: 0.02, adsr: { a: 0.004, d: 0.4, s: 0, r: 0.2 }, gain: 0.09 },
        { waveform: 'sine', freq: 988, delay: 0.13, adsr: { a: 0.004, d: 0.5, s: 0, r: 0.26 }, gain: 0.09 },
        { waveform: 'sine', freq: 1319, delay: 0.24, adsr: { a: 0.004, d: 0.75, s: 0, r: 0.36 }, gain: 0.085 },
        { waveform: 'sine', freq: 1319, delay: 0.24, detune: 9, adsr: { a: 0.005, d: 0.75, s: 0, r: 0.36 }, gain: 0.044 },
        { waveform: 'triangle', freq: 2637, delay: 0.28, adsr: { a: 0.006, d: 0.5, s: 0, r: 0.24 }, gain: 0.022 },
        { waveform: 'sine', freq: 3951, delay: 0.42, adsr: { a: 0.004, d: 0.24, s: 0, r: 0.12 }, gain: 0.013 },
        { waveform: 'sine', freq: 3520, delay: 0.66, adsr: { a: 0.004, d: 0.2, s: 0, r: 0.1 }, gain: 0.011 } ] } },

    // Foil, not paper: a bright band-passed rip that CLIMBS as the seam runs,
    // with the crinkle grains riding on top rather than under it.
    { id: 'cards-tear', name: 'Cards — foil sleeve tears', group: 'cards', category: 'sfx', priority: 8,
      config: { duration: 0.66, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1800, q: 0.7 }, adsr: { a: 0.01, d: 0.34, s: 0.3, r: 0.2 }, gain: 0.3 },
        { waveform: 'noise', noiseMix: 1, delay: 0.02, filter: { type: 'highpass', freq: 4200, q: 0.9 }, adsr: { a: 0.02, d: 0.3, s: 0.25, r: 0.22 }, gain: 0.2 },
        ...Array.from({ length: 9 }, (_, i) => ({
          waveform: 'noise', noiseMix: 1, delay: 0.03 + i * 0.048,
          filter: { type: 'bandpass', freq: 3000 + i * 420, q: 4 },
          adsr: { a: 0.001, d: 0.035, s: 0, r: 0.025 }, gain: 0.11 - i * 0.007,
        })),
        // The foil finally giving and the stack shifting inside.
        { waveform: 'noise', noiseMix: 1, delay: 0.45, filter: { type: 'lowpass', freq: 1500, q: 0.7 }, adsr: { a: 0.005, d: 0.14, s: 0, r: 0.1 }, gain: 0.18 } ] } },

    // The prologue's Starter Gear bag (client/game/js/panels/gearbag.js), one cue per beat of its effects.
    { id: 'gearbag-drop', name: 'Gear bag — the pack drops in and lands', group: 'cards', category: 'sfx', priority: 6,
      config: { duration: 0.8, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 600, q: 0.8 }, pitchBend: { to: 200, time: 0.5 }, adsr: { a: 0.25, d: 0.2, s: 0, r: 0.1 }, gain: 0.14 },
        { waveform: 'sine', freq: 110, delay: 0.42, pitchBend: { to: 48, time: 0.18 }, adsr: { a: 0.002, d: 0.22, s: 0, r: 0.12 }, gain: 0.32 },
        { waveform: 'noise', noiseMix: 1, delay: 0.42, filter: { type: 'lowpass', freq: 900, q: 0.7 }, adsr: { a: 0.002, d: 0.12, s: 0, r: 0.08 }, gain: 0.16 } ] } },
    { id: 'gearbag-charge', name: 'Gear bag — strain before the rip', group: 'cards', category: 'sfx', priority: 7,
      config: { duration: 0.4, layers: [
        { waveform: 'sawtooth', freq: 70, pitchBend: { to: 180, time: 0.3 }, filter: { type: 'lowpass', freq: 700, q: 4 }, adsr: { a: 0.08, d: 0.2, s: 0.3, r: 0.08 }, gain: 0.12 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2500, q: 1.5 }, adsr: { a: 0.2, d: 0.1, s: 0, r: 0.08 }, gain: 0.07 } ] } },
    { id: 'gearbag-burst', name: 'Gear bag — the mouth bursts with light', group: 'cards', category: 'sfx', priority: 8,
      config: { duration: 1.6, layers: [
        { waveform: 'sine', freq: 80, pitchBend: { to: 36, time: 0.3 }, adsr: { a: 0.002, d: 0.35, s: 0, r: 0.2 }, gain: 0.35 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 2400, q: 0.7 }, adsr: { a: 0.002, d: 0.3, s: 0, r: 0.25 }, gain: 0.2 },
        { waveform: 'noise', noiseMix: 1, delay: 0.05, filter: { type: 'highpass', freq: 5000, q: 0.7 }, adsr: { a: 0.01, d: 0.9, s: 0, r: 0.4 }, gain: 0.07 },
        ...[523, 659, 784, 1047, 1319].map((f, i) => ({ waveform: 'sine', freq: f, delay: 0.06 + i * 0.07, adsr: { a: 0.004, d: 0.7, s: 0, r: 0.35 }, gain: 0.06 })),
        { waveform: 'triangle', freq: 2093, delay: 0.4, detune: 7, adsr: { a: 0.01, d: 0.8, s: 0, r: 0.4 }, gain: 0.025 } ] } },
    { id: 'gearbag-whoosh', name: 'Gear bag — a card dealt through the air', group: 'cards', category: 'sfx', priority: 5,
      config: { duration: 0.5, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 500, q: 1.4 }, pitchBend: { to: 2600, time: 0.35 }, adsr: { a: 0.18, d: 0.2, s: 0, r: 0.1 }, gain: 0.16 } ] } },
    { id: 'gearbag-reveal', name: 'Gear bag — face up, a shimmer', group: 'cards', category: 'sfx', priority: 6,
      config: { duration: 1.1, layers: [
        ...[1568, 1760, 2093, 2637, 3136].map((f, i) => ({ waveform: 'sine', freq: f, delay: i * 0.045, adsr: { a: 0.003, d: 0.45, s: 0, r: 0.25 }, gain: 0.035 })),
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 6000, q: 0.7 }, adsr: { a: 0.05, d: 0.5, s: 0, r: 0.2 }, gain: 0.05 } ] } },
    { id: 'gearbag-equip', name: 'Gear bag — a wearable piece, heavier sting', group: 'cards', category: 'sfx', priority: 7,
      config: { duration: 0.9, layers: [
        { waveform: 'sine', freq: 98, pitchBend: { to: 55, time: 0.2 }, adsr: { a: 0.002, d: 0.3, s: 0, r: 0.15 }, gain: 0.28 },
        { waveform: 'square', freq: 392, filter: { type: 'lowpass', freq: 1800, q: 1 }, adsr: { a: 0.004, d: 0.4, s: 0, r: 0.2 }, gain: 0.05 },
        { waveform: 'square', freq: 587, delay: 0.09, filter: { type: 'lowpass', freq: 2200, q: 1 }, adsr: { a: 0.004, d: 0.5, s: 0, r: 0.25 }, gain: 0.05 } ] } },
    { id: 'gearbag-tick', name: 'Gear bag — the light moves to another button', group: 'cards', category: 'ui', priority: 3,
      config: { duration: 0.08, layers: [
        { waveform: 'square', freq: 1400, filter: { type: 'lowpass', freq: 3000, q: 1 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.05 } ] } },
    { id: 'gearbag-stow', name: 'Gear bag — the piece lands in your pack', group: 'cards', category: 'sfx', priority: 5,
      config: { duration: 0.5, layers: [
        { waveform: 'sine', freq: 880, pitchBend: { to: 1760, time: 0.08 }, adsr: { a: 0.002, d: 0.12, s: 0, r: 0.08 }, gain: 0.07 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 900, q: 1 }, adsr: { a: 0.002, d: 0.06, s: 0, r: 0.05 }, gain: 0.12 } ] } },

    { id: 'cards-slide', name: 'Cards — card slides off the stack', group: 'cards', category: 'sfx', priority: 4,
      config: { duration: 0.22, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1250, q: 1.1 }, adsr: { a: 0.012, d: 0.11, s: 0, r: 0.07 }, gain: 0.13 },
        { waveform: 'noise', noiseMix: 1, delay: 0.05, filter: { type: 'highpass', freq: 3400, q: 0.8 }, adsr: { a: 0.006, d: 0.07, s: 0, r: 0.05 }, gain: 0.07 } ] } },

    // Common — a dry tick and nothing more. This is the floor the ladder is
    // measured from, so it must be genuinely unexciting.
    { id: 'cards-flip-common', name: 'Cards — flip (common)', group: 'cards', category: 'sfx', priority: 4,
      config: { duration: 0.16, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2100, q: 2 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.035 }, gain: 0.15 },
        { waveform: 'triangle', freq: 300, pitchBend: { to: 190, time: 0.04 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.03 }, gain: 0.1 } ] } },

    // Uncommon — the same tick, plus one clean note. First rung.
    { id: 'cards-flip-uncommon', name: 'Cards — flip (uncommon)', group: 'cards', category: 'sfx', priority: 5,
      config: { duration: 0.34, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2200, q: 2 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.035 }, gain: 0.14 },
        { waveform: 'sine', freq: 784, delay: 0.03, adsr: { a: 0.004, d: 0.22, s: 0, r: 0.1 }, gain: 0.075 },
        { waveform: 'sine', freq: 1568, delay: 0.03, adsr: { a: 0.006, d: 0.15, s: 0, r: 0.08 }, gain: 0.03 } ] } },

    // Rare — a two-note lift with a bell partial over it.
    { id: 'cards-flip-rare', name: 'Cards — flip (rare)', group: 'cards', category: 'sfx', priority: 6,
      config: { duration: 0.6, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2400, q: 2 }, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.035 }, gain: 0.14 },
        { waveform: 'sine', freq: 784, delay: 0.02, adsr: { a: 0.004, d: 0.26, s: 0, r: 0.12 }, gain: 0.085 },
        { waveform: 'sine', freq: 1175, delay: 0.13, adsr: { a: 0.004, d: 0.42, s: 0, r: 0.2 }, gain: 0.085 },
        { waveform: 'sine', freq: 2350, delay: 0.13, adsr: { a: 0.006, d: 0.3, s: 0, r: 0.14 }, gain: 0.035 },
        { waveform: 'triangle', freq: 3520, delay: 0.15, adsr: { a: 0.005, d: 0.2, s: 0, r: 0.1 }, gain: 0.016 } ] } },

    // Epic — three notes, chorused tail, and a sub under it so it has weight.
    { id: 'cards-flip-epic', name: 'Cards — flip (epic)', group: 'cards', category: 'sfx', priority: 8,
      config: { duration: 1.0, layers: [
        { waveform: 'sine', freq: 196, adsr: { a: 0.006, d: 0.5, s: 0.12, r: 0.3 }, gain: 0.1 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 2600, q: 2 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.04 }, gain: 0.13 },
        { waveform: 'sine', freq: 784, delay: 0.02, adsr: { a: 0.004, d: 0.3, s: 0, r: 0.14 }, gain: 0.085 },
        { waveform: 'sine', freq: 1175, delay: 0.12, adsr: { a: 0.004, d: 0.34, s: 0, r: 0.16 }, gain: 0.09 },
        { waveform: 'sine', freq: 1568, delay: 0.24, adsr: { a: 0.004, d: 0.8, s: 0, r: 0.36 }, gain: 0.095 },
        { waveform: 'sine', freq: 1568, delay: 0.24, detune: 11, adsr: { a: 0.005, d: 0.8, s: 0, r: 0.36 }, gain: 0.05 },
        { waveform: 'triangle', freq: 3136, delay: 0.26, adsr: { a: 0.006, d: 0.5, s: 0, r: 0.24 }, gain: 0.028 },
        { waveform: 'sine', freq: 4186, delay: 0.34, adsr: { a: 0.005, d: 0.3, s: 0, r: 0.14 }, gain: 0.013 } ] } },

    // Legendary — a riser that ARRIVES. The 0.42s ramp is the animation's cue to
    // hold the card back; the chord lands with the card, not before it.
    { id: 'cards-flip-legendary', name: 'Cards — flip (legendary)', group: 'cards', category: 'sfx', priority: 9,
      config: { duration: 1.5, layers: [
        // Riser.
        { waveform: 'sawtooth', freq: 90, pitchBend: { to: 700, time: 0.42 }, filter: { type: 'lowpass', freq: 2600, q: 2 }, adsr: { a: 0.1, d: 0.3, s: 0.5, r: 0.12 }, gain: 0.11 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 2000, q: 0.8 }, adsr: { a: 0.3, d: 0.14, s: 0, r: 0.1 }, gain: 0.09 },
        // Impact.
        { waveform: 'sine', freq: 98, delay: 0.44, adsr: { a: 0.004, d: 0.7, s: 0.1, r: 0.4 }, gain: 0.15 },
        { waveform: 'noise', noiseMix: 1, delay: 0.44, filter: { type: 'lowpass', freq: 700, q: 1 }, adsr: { a: 0.001, d: 0.16, s: 0, r: 0.12 }, gain: 0.16 },
        // Chord — root/fifth/octave, chorused, ringing well past the impact.
        { waveform: 'sine', freq: 587, delay: 0.46, adsr: { a: 0.005, d: 0.95, s: 0, r: 0.42 }, gain: 0.1 },
        { waveform: 'sine', freq: 880, delay: 0.46, adsr: { a: 0.005, d: 1.0, s: 0, r: 0.45 }, gain: 0.1 },
        { waveform: 'sine', freq: 880, delay: 0.46, detune: -10, adsr: { a: 0.006, d: 1.0, s: 0, r: 0.45 }, gain: 0.052 },
        { waveform: 'sine', freq: 1175, delay: 0.48, adsr: { a: 0.005, d: 1.1, s: 0, r: 0.5 }, gain: 0.09 },
        { waveform: 'triangle', freq: 1760, delay: 0.5, adsr: { a: 0.007, d: 0.7, s: 0, r: 0.34 }, gain: 0.03 },
        // Glints on the ray sweep.
        { waveform: 'sine', freq: 3520, delay: 0.62, adsr: { a: 0.004, d: 0.2, s: 0, r: 0.1 }, gain: 0.014 },
        { waveform: 'sine', freq: 4186, delay: 0.8, adsr: { a: 0.004, d: 0.18, s: 0, r: 0.09 }, gain: 0.012 },
        { waveform: 'sine', freq: 2794, delay: 1.0, adsr: { a: 0.004, d: 0.16, s: 0, r: 0.08 }, gain: 0.011 } ] } },

    // Architect — admin issue, off the ladder entirely. Reuses the legendary
    // shape one octave down so it reads as heavier rather than louder.
    { id: 'cards-flip-architect', name: 'Cards — flip (architect)', group: 'cards', category: 'sfx', priority: 9,
      config: { duration: 1.6, layers: [
        { waveform: 'sawtooth', freq: 60, pitchBend: { to: 420, time: 0.5 }, filter: { type: 'lowpass', freq: 1800, q: 2.4 }, adsr: { a: 0.12, d: 0.34, s: 0.5, r: 0.14 }, gain: 0.12 },
        { waveform: 'sine', freq: 65, delay: 0.52, adsr: { a: 0.004, d: 0.9, s: 0.12, r: 0.5 }, gain: 0.16 },
        { waveform: 'sine', freq: 294, delay: 0.54, adsr: { a: 0.006, d: 1.2, s: 0, r: 0.55 }, gain: 0.1 },
        { waveform: 'sine', freq: 440, delay: 0.54, detune: 8, adsr: { a: 0.006, d: 1.2, s: 0, r: 0.55 }, gain: 0.09 },
        { waveform: 'sine', freq: 587, delay: 0.58, adsr: { a: 0.006, d: 1.3, s: 0, r: 0.6 }, gain: 0.08 },
        { waveform: 'triangle', freq: 1175, delay: 0.6, adsr: { a: 0.008, d: 0.8, s: 0, r: 0.4 }, gain: 0.026 } ] } },

    // The PLAYER sting — layered ON TOP of whatever rarity flip just fired, never
    // instead of it. A card with somebody's real handle on it is the rarest thing
    // the system can hand you regardless of rank, so it gets its own signal.
    { id: 'cards-player-sting', name: "Cards — it's a PLAYER card", group: 'cards', category: 'sfx', priority: 9,
      config: { duration: 0.9, layers: [
        { waveform: 'sine', freq: 1319, delay: 0.06, adsr: { a: 0.003, d: 0.5, s: 0, r: 0.24 }, gain: 0.055 },
        { waveform: 'sine', freq: 1976, delay: 0.14, adsr: { a: 0.003, d: 0.6, s: 0, r: 0.28 }, gain: 0.045 },
        { waveform: 'sine', freq: 2637, delay: 0.22, adsr: { a: 0.003, d: 0.7, s: 0, r: 0.32 }, gain: 0.035 },
        { waveform: 'triangle', freq: 3951, delay: 0.3, adsr: { a: 0.004, d: 0.4, s: 0, r: 0.2 }, gain: 0.014 } ] } },

    // Dupe — a flat, dead thunk. Deliberately the only unmusical cue in the set.
    { id: 'cards-dupe', name: 'Cards — duplicate', group: 'cards', category: 'sfx', priority: 4,
      config: { duration: 0.3, layers: [
        { waveform: 'sine', freq: 150, pitchBend: { to: 96, time: 0.12 }, adsr: { a: 0.002, d: 0.14, s: 0, r: 0.09 }, gain: 0.12 },
        { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 520, q: 0.8 }, adsr: { a: 0.002, d: 0.1, s: 0, r: 0.07 }, gain: 0.08 } ] } },

    { id: 'cards-stack', name: 'Cards — squared off at the end', group: 'cards', category: 'sfx', priority: 5,
      config: { duration: 0.36, layers: [
        { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 900, q: 1.2 }, adsr: { a: 0.002, d: 0.07, s: 0, r: 0.05 }, gain: 0.16 },
        { waveform: 'noise', noiseMix: 1, delay: 0.09, filter: { type: 'bandpass', freq: 800, q: 1.2 }, adsr: { a: 0.002, d: 0.07, s: 0, r: 0.05 }, gain: 0.13 },
        { waveform: 'triangle', freq: 170, delay: 0.09, pitchBend: { to: 110, time: 0.05 }, adsr: { a: 0.001, d: 0.08, s: 0, r: 0.05 }, gain: 0.11 } ] } },

    // ── Banks ────────────────────────────────────────────────────────────────
    // A BANK is a separate file that authors a themed set of presets in exactly this
    // shape and attaches it to the global. Folding them in here (rather than pasting
    // them into this list) is what makes them dev-panel editable and DB-overridable
    // via `interface_sfx` without this file growing another few hundred lines every
    // time a system gets a soundset.
    //
    // LOAD-ORDER CONTRACT: a bank's <script> must come BEFORE this one in
    // client/devpanel/index.html. If it doesn't, the bank still plays (its own `play()`
    // is self-contained) but the dev panel can't see it — a silent, confusing failure,
    // so the tag order is commented there. A bank that loads after this file joins
    // through addBank() below instead: an ES module (deadball-sfx.js), and on the game
    // page hockey-sfx.js, which the rink view injects on its first mount.
    ...(global.HockeySfx?.BUILTINS || []),
  ];

  const GROUPS = { poker: 'Poker table', hack: 'Circuit Breach (hack)', hololock: 'Hololock Bypass', vault: 'Vault Crack', synth: 'Synth Lab (cook)', flight: 'Flight (cockpit)', fishing: 'Fishing (cast / reel)', dialogue: 'Dialogue (conversation)', interface: 'Interface (buttons, tabs, panels)', accolades: 'Accolades (entry logged)', cards: 'Trading cards (machine / pack opening)', kitchen: 'Kitchen Stage (board, hob, fridge)',procedural: 'Procedural material/action tables', hockey: 'Hockey (Cluster Puck broadcast)', spray: 'Spray can (graffiti)' };

  const _builtinById = new Map(BUILTINS.map(d => [d.id, d]));
  let _overrides = new Map(); // id -> { config, priority, enabled, name }

  function _clone(x) { return JSON.parse(JSON.stringify(x)); }

  // Effective def for playback: built-in with any DB override layered on. Returns
  // null when an override disables the cue (enabled === 0) — a silenced sound.
  function get(id) {
    const base = _builtinById.get(id);
    const ov = _overrides.get(id);
    if (!base) {
      // A wholly custom override row with no built-in (rare) — play it as-is.
      if (ov && ov.enabled !== 0) return { id, name: ov.name || id, category: 'sfx', priority: ov.priority ?? 5, config: ov.config || {} };
      return null;
    }
    if (!ov) return base;
    if (ov.enabled === 0) return null;
    return {
      ...base,
      name: ov.name || base.name,
      priority: ov.priority ?? base.priority,
      config: ov.config || base.config,
    };
  }

  // Replace the override set from DB rows: [{ id, name, grp, config, priority, enabled }].
  function applyOverrides(rows) {
    _overrides = new Map();
    for (const r of (rows || [])) {
      if (!r || !r.id) continue;
      const config = typeof r.config === 'string' ? (() => { try { return JSON.parse(r.config); } catch { return {}; } })() : (r.config || {});
      _overrides.set(r.id, { name: r.name, priority: r.priority, enabled: r.enabled, config, grp: r.grp });
    }
  }

  // The built-in defs (deep-cloned so callers/editors can't mutate the source).
  function defaults() { return BUILTINS.map(_clone); }

  // Merged rows for the dev-panel list: built-in fields with the effective
  // (override or default) values, plus flags the editor uses.
  function list() {
    return BUILTINS.map(b => {
      const ov = _overrides.get(b.id);
      return {
        id: b.id, name: ov?.name || b.name, group: b.group,
        category: b.category, priority: ov?.priority ?? b.priority,
        config: ov?.config ? _clone(ov.config) : _clone(b.config),
        defaultConfig: _clone(b.config), defaultPriority: b.priority, defaultName: b.name,
        overridden: !!ov, enabled: ov ? ov.enabled !== 0 : true,
      };
    });
  }

  // A bank that loads after this file: its presets join the list, under its group's label.
  // Adding the same bank twice changes nothing.
  function addBank(defs, group, label) {
    for (const d of defs || []) {
      if (!d?.id || _builtinById.has(d.id)) continue;
      BUILTINS.push(d);
      _builtinById.set(d.id, d);
    }
    if (group && label) GROUPS[group] = label;
  }

  global.SFXCatalog = { get, applyOverrides, defaults, list, addBank, GROUPS };

})(typeof window !== 'undefined' ? window : globalThis);
