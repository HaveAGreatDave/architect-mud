// WHAT THE WILDBLOOD WAR PARTY SOUNDS LIKE from a GLASS seat or the street (seat-audio.js asks here for the column's
// contacts and nobody else's).
//
//   howl     the Howl: two engines on open stacks, half a beat apart, with a blower whining over them. The biggest voice on
//            the road, and heard from twice as far as anything else on it.
//   rotgas   the other trucks: one lumpy unsilenced engine and the crackle off its pipe
//   chaser   the hunters, the runner and the scout: small, high and angry
//   burning  a wreck. No engine: fire, and what's in it popping
//   drums    the drum truck, over all of it
//
// THE DRUMS ARE ON THE WALL CLOCK, so everybody hears the same beat, and each hit is asked for a moment early (`at`) and
// lands on time however the frames fall. You hear them before you see anything: from HEAR tiles, under the smoke on the
// horizon (world-feed.js farColumn), and up as it comes. A chase is faster, a halt slower.
//
// The craft is docs/reference/sfx-craft.md: every hit is a transient, a body and a tail, with enough over 250 Hz for a
// laptop, and none of them the same twice. Critic: node scripts/audio/sfx-lint.mjs --module client/game/js/panels/column-audio.js --why
const FADE = { a: 0.8, d: 0, s: 1, r: 0.9 };
const noise = (color, type, freq, q, gain, more = {}) => ({ waveform: 'noise', noiseMix: 1, noise: color, filter: { type, freq, q }, adsr: FADE, gain, ...more });
const wander = (id, rate, seed, to) => ({ id, type: 'rand', rate, seed, smooth: true, to });

export const COLUMN_VOICES = {
  howl: [
    { waveform: 'sawtooth', freq: 41, filter: { type: 'lowpass', freq: 620, q: 1.3 }, tremolo: { rate: 7.1, depth: 0.6 }, adsr: FADE, gain: 0.17, mods: [wander('hunt', 1.1, 31, [{ param: 'pitch', amount: 45 }])] },
    { waveform: 'sawtooth', freq: 55.5, filter: { type: 'lowpass', freq: 900, q: 1.1 }, tremolo: { rate: 6.3, depth: 0.55 }, adsr: FADE, gain: 0.1, mods: [wander('hunt', 0.9, 77, [{ param: 'pitch', amount: 55 }])] },
    noise('brown', 'lowpass', 420, 0.8, 0.17, { tremolo: { rate: 7.1, depth: 0.5 } }),
    noise('pink', 'bandpass', 1150, 0.8, 0.13, { tremolo: { rate: 14.2, depth: 0.75 } }),
    noise('white', 'bandpass', 3000, 1.2, 0.045, { tremolo: { rate: 21, depth: 0.9 } }),
    { waveform: 'sawtooth', freq: 690, filter: { type: 'bandpass', freq: 1400, q: 2.4 }, adsr: FADE, gain: 0.03, mods: [wander('blow', 1.6, 12, [{ param: 'pitch', amount: 90 }, { param: 'amp', amount: 0.4 }])] },
  ],
  rotgas: [
    { waveform: 'sawtooth', freq: 49, filter: { type: 'lowpass', freq: 720, q: 1.4 }, tremolo: { rate: 8.5, depth: 0.6 }, adsr: FADE, gain: 0.14, mods: [wander('hunt', 1.3, 5, [{ param: 'pitch', amount: 50 }])] },
    noise('brown', 'lowpass', 600, 0.8, 0.1),
    noise('pink', 'bandpass', 1300, 0.9, 0.07, { tremolo: { rate: 17, depth: 0.7 } }),
    noise('white', 'bandpass', 2800, 1.4, 0.03, { tremolo: { rate: 13, depth: 0.9 } }),
  ],
  chaser: [
    { waveform: 'sawtooth', freq: 104, filter: { type: 'lowpass', freq: 1900, q: 1.5 }, tremolo: { rate: 24, depth: 0.55 }, adsr: FADE, gain: 0.085, mods: [wander('blip', 2.6, 9, [{ param: 'pitch', amount: 160 }, { param: 'filter.cutoff', amount: 700 }])] },
    { waveform: 'square', freq: 157, filter: { type: 'bandpass', freq: 1250, q: 1.6 }, tremolo: { rate: 19, depth: 0.5 }, adsr: FADE, gain: 0.05, mods: [wander('blip', 2.6, 9, [{ param: 'pitch', amount: 160 }])] },
    noise('white', 'bandpass', 3400, 1.1, 0.045, { tremolo: { rate: 26, depth: 0.9 } }),
    noise('pink', 'bandpass', 700, 0.7, 0.05),
  ],
  burning: [
    noise('brown', 'lowpass', 520, 0.7, 0.16, { mods: [wander('gust', 0.7, 3, [{ param: 'filter.cutoff', amount: 380 }, { param: 'amp', amount: 0.35 }])] }),
    noise('pink', 'bandpass', 1500, 0.6, 0.05, { mods: [wander('gust', 1.9, 8, [{ param: 'amp', amount: 0.6 }])] }),
    noise('white', 'highpass', 2600, 0.7, 0.06, { mods: [{ id: 'pop', type: 'rand', rate: 34, seed: 21, density: 0.1, to: [{ param: 'amp', amount: 1 }] }] }),
  ],
};
// How far one is heard, and how big it stands: `ref` is the distance (tiles) it's at its own level.
const LOUD = { howl: { ref: 3.4, hear: 48 }, rotgas: { ref: 1.8, hear: 30 }, chaser: { ref: 1.3, hear: 24 }, burning: { ref: 0.8, hear: 8 } };
const KIND = { howl: 'howl', hunter: 'chaser', runner: 'chaser', bike: 'chaser' };

/** The voice for one of the column's contacts: { kind, layers, ref, hear }, as traffic-audio.js voiceFor answers. */
export function columnVoice(c) {
  if (!c || c.cls !== 'column') return null;
  const kind = c.mode === 'wreck' ? 'burning' : KIND[c.variant] || (c.variant ? 'rotgas' : 'howl');
  return { kind: 'column:' + kind, layers: COLUMN_VOICES[kind], ...LOUD[kind] };
}

// ── The drums ─────────────────────────────────────────────────────────────────
const hit = (a, d, r = 0.08) => ({ a, d, s: 0, r });
const DRUM = {
  // the big one: hide over a fuel tank, hit with something heavy
  boom: { duration: 1.3, vary: { pitch: 0.5, gain: 1.5 }, layers: [
    { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq: 1900, q: 0.7 }, adsr: hit(0.0015, 0.022, 0.02), gain: 0.3 },
    { waveform: 'sine', freq: 104, pitchBend: { to: 61, time: 0.12 }, adsr: hit(0.002, 0.42, 0.2), gain: 0.3 },
    { waveform: 'sawtooth', freq: 212, filter: { type: 'lowpass', freq: 1500, q: 0.8, to: 420, time: 0.18 }, pitchBend: { to: 148, time: 0.09 }, adsr: hit(0.002, 0.26, 0.1), gain: 0.26 },
    { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'bandpass', freq: 780, q: 0.7, to: 380, time: 0.3 }, adsr: hit(0.004, 0.34, 0.12), gain: 0.42 },
    { waveform: 'noise', noiseMix: 1, noise: 'brown', filter: { type: 'lowpass', freq: 300, q: 0.7 }, adsr: hit(0.01, 0.85, 0.3), gain: 0.13 },
  ] },
  // the smaller barrels, answering it
  tom: { duration: 0.7, vary: { pitch: 1.2, gain: 2 }, layers: [
    { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'bandpass', freq: 2600, q: 0.8 }, adsr: hit(0.001, 0.014, 0.02), gain: 0.22 },
    { waveform: 'sine', freq: 196, pitchBend: { to: 128, time: 0.08 }, adsr: hit(0.002, 0.26, 0.1), gain: 0.27 },
    { waveform: 'triangle', freq: 395, pitchBend: { to: 290, time: 0.06 }, adsr: hit(0.002, 0.14, 0.06), gain: 0.2 },
    { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'bandpass', freq: 900, q: 0.9, to: 480, time: 0.2 }, adsr: hit(0.003, 0.2, 0.1), gain: 0.24 },
  ] },
  // an oil drum's rim with a spanner
  clank: { duration: 0.9, vary: { pitch: 0.8, gain: 2 }, layers: [
    { waveform: 'noise', noiseMix: 1, noise: 'white', filter: { type: 'highpass', freq: 3200, q: 0.7 }, adsr: hit(0.001, 0.012, 0.02), gain: 0.16 },
    { modes: { hardness: 0.75, strike: 0.3, partials: [{ freq: 437, decay: 0.55, gain: 1 }, { freq: 706, decay: 0.5, gain: 0.7 }, { freq: 1163, decay: 0.42, gain: 0.6 }, { freq: 1874, decay: 0.3, gain: 0.4 }, { freq: 2710, decay: 0.2, gain: 0.3 }] }, adsr: hit(0.001, 0.5, 0.1), gain: 0.16 },
    { waveform: 'noise', noiseMix: 1, noise: 'pink', filter: { type: 'bandpass', freq: 520, q: 1.2 }, adsr: hit(0.002, 0.16, 0.12), gain: 0.12 },
  ] },
};
// Two bars of eighths. Capitals are the hard ones; the rests are what makes it march.
const SCORE = [['boom', 'X..x..X.X..x.X..'], ['tom', '..x..x....x.xxXX'], ['clank', '....X.......X...']];
const STEP_MS = { chase: 232, halt: 430, return: 270 }, STEP = 326;
const HEAR = 48, LEAD_MS = 180;
const D = { step: 0, next: 0 };

// `rel(c)` the drum truck in the listener's frame (tiles), `posOf(c)` where to play it; `far` the smoke past the seat's
// range as { x, y } in that frame, or null. `now` the wall clock, ms.
export function columnDrums(ae, list, posOf, rel, far, now = Date.now()) {
  if (!ae?.playSfx) return;
  const c = list.find((k) => k && k.cls === 'column' && k.variant === 'drum' && k.mode !== 'wreck');
  const pos = c ? posOf(c) : far ? [far.x, far.y, 0] : null;
  const r = c ? Math.hypot(...rel(c)) : far ? Math.hypot(far.x, far.y) : Infinity;
  if (!pos || r > HEAR) { D.next = 0; return; }
  const step = (c && STEP_MS[c.mode]) || STEP, g = Math.min(1, (HEAR - r) / 22);
  if (step !== D.step || !D.next || D.next < now - 400 || D.next > now + 2000) { D.step = step; D.next = Math.ceil(now / step) * step; }
  for (; D.next < now + LEAD_MS; D.next += step) {
    const n = Math.round(D.next / step), k = n % 16, bar = Math.floor(n / 16) % 4;
    for (const [id, line] of SCORE) {
      const q = line[k];
      if (q === '.' || (id === 'tom' && bar === 0)) continue;   // the answer drops out one time in four
      try {
        ae.playSfx({ id: 'column_' + id, category: 'ambient', config: DRUM[id], priority: 2 }, g * (q === 'x' ? 0.62 : 1),
          { position: pos, ref: 7, rolloff: 1, maxDistance: HEAR * 1.5, outside: true, air: 1, at: Math.max(0, D.next - now) / 1000 });
      } catch { /* audio is never load-bearing */ }
    }
  }
}
export function columnDrumsStop() { D.next = 0; }

// For the critic and the dev panel's Audio tab.
export const BUILTINS = [
  ...Object.entries(DRUM).map(([k, config]) => ({ id: 'column_' + k, name: 'War drums: ' + k, group: 'column', category: 'ambient', priority: 2, config })),
  ...Object.entries(COLUMN_VOICES).map(([k, layers]) => ({ id: 'column_engine_' + k, name: 'War party: ' + k, group: 'column', category: 'ambient', priority: 1, loop: true, config: { gain: 1, layers } })),
];
globalThis.SFXCatalog?.addBank?.(BUILTINS, 'column', 'The Wildblood war party');
export const _columnAudio = { DRUM, SCORE, D, HEAR };
