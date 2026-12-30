// The score for HARD LANDING, the film: six cues that all come out of one four-note motif.
//
//   node scripts/content/build-hard-landing-score.mjs           write the songs and their instruments
//   node scripts/content/build-hard-landing-score.mjs --check   fail if the files are behind this script
//   node scripts/audio/song-lint.mjs --module scripts/content/build-hard-landing-score.mjs
//   node scripts/audio/song-render.mjs "Hard Landing (Main Theme)" --wav theme.wav
//
// THE MOTIF is a man going up the stairs with sore feet: up a fourth, back a step, up again
// (D G F A in D minor), in a 3-3-2 rhythm that limps. Every cue has it:
//   Main Theme     the tune itself: the motif, then the motif again a third higher, and down
//   Thirty Floors  the four notes only, once on a low horn and once on a glockenspiel
//   No Shoes       the bass riff, and the trombones over it in long notes
//   Desk Officer   in D major, in slow quarters: one electric piano asks and another answers
//   The Vault      in D major, in half notes on the horns, as the door opens
//   Office Party   in F major, swung, as the band's opening riff
//
// A script plays one with MUSIC <name>. It loops until the next MUSIC line; as a title card's
// theme it plays through once. The Main Theme's two-bar run-up plays only the first time.
//
// It borrows the KSAB orchestra (aud_inst_orch_*), the loops' synths (aud_inst_loop_*), and for the
// party the commercials' lounge band and the Tonight Show's (aud_inst_ad_*, aud_inst_late_*). Two
// instruments are new: a clock and a choir.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { canonicalJson } from './lib.mjs';
import { Song, chord, voiceLead, rng, midi, HAT_ACCENT } from '../audio/compose-lib.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CHECK = process.argv.includes('--check');

// ── the instruments ─────────────────────────────────────────────────────────
const env = (a, d, s, r, curve) => ({ a, d, s, r, ...(curve ? { curve } : {}) });
const vib = (id, rate, cents, fade) => ({ id, type: 'lfo', wave: 'sine', rate, fade, to: [{ param: 'pitch', amount: cents }] });

// The clock: a click at the note's pitch, so C7 and A6 are the tick and the tock.
const TICK = {
  id: 'aud_inst_hl_tick', name: 'Hard Landing: Clock', category: 'film', waveform: 'triangle', enabled: 1, sample_id: null,
  config: { layers: [
    { waveform: 'triangle', gain: 0.3, adsr: env(0.0005, 0.02, 0, 0.015, 'exp') },
    { waveform: 'triangle', noiseMix: 1, noiseSeed: 113, gain: 0.5, adsr: env(0.0005, 0.012, 0, 0.01, 'exp'), filter: { type: 'bandpass', freq: 3400, q: 2.5 } },
  ] },
};
// The choir, on an open "ah": two saws through a vowel's three formants, a soft body under them
// and a little breath, slow to arrive and slow to go.
const CHOIR = {
  id: 'aud_inst_hl_choir', name: 'Hard Landing: Choir', category: 'film', waveform: 'sawtooth', enabled: 1, sample_id: null,
  config: { layers: [
    { waveform: 'sawtooth', detune: -9, gain: 0.3, adsr: env(0.6, 0.5, 0.9, 1.1), formants: [{ freq: 680, q: 4, gain: 1 }, { freq: 1090, q: 6, gain: 0.6 }, { freq: 2600, q: 8, gain: 0.22 }],
      mods: [vib('vb', 5.1, 13, 0.7)], chorus: { rate: 0.4, depth: 0.35, delay: 0.018, mix: 0.45 } },
    { waveform: 'sawtooth', detune: 8, gain: 0.26, adsr: env(0.75, 0.5, 0.9, 1.2), formants: [{ freq: 610, q: 4, gain: 1 }, { freq: 1010, q: 6, gain: 0.55 }, { freq: 2450, q: 8, gain: 0.2 }],
      mods: [vib('vb', 4.7, 15, 0.8)] },
    { waveform: 'triangle', gain: 0.07, adsr: env(0.7, 0.5, 0.9, 1.1), filter: { type: 'lowpass', freq: 1100, q: 0.6 } },
    { waveform: 'sawtooth', noise: 'pink', noiseMix: 1, noiseSeed: 127, gain: 0.02, adsr: env(0.8, 0.5, 0.8, 0.9), filter: { type: 'bandpass', freq: 1900, q: 0.8 } },
  ] },
};
export const NEW_INSTRUMENTS = [TICK, CHOIR];
const INST = {
  tick: TICK.id, choir: CHOIR.id,
  trumpet: 'aud_inst_orch_trumpet', horn: 'aud_inst_orch_horn', trombone: 'aud_inst_orch_trombone',
  strings: 'aud_inst_orch_pad', spicc: 'aud_inst_orch_strings', cellos: 'aud_inst_orch_cellos', glock: 'aud_inst_orch_glock',
  timpani: 'aud_inst_orch_timpani', bassdrum: 'aud_inst_orch_bassdrum', crash: 'aud_inst_orch_crash', swell: 'aud_inst_orch_swell',
  synthbass: 'aud_inst_loop_synthbass', fmbass: 'aud_inst_loop_fmbass', brass: 'aud_inst_loop_brass', pad: 'aud_inst_loop_pad', pump: 'aud_inst_loop_pump',
  epiano: 'aud_inst_loop_epiano', kick: 'aud_inst_loop_kick', snare: 'aud_inst_loop_snare', tom: 'aud_inst_loop_tom', hat: 'aud_inst_loop_hat',
  organ: 'aud_inst_late_organ', lkick: 'aud_inst_late_kick', ride: 'aud_inst_late_hat',
  upright: 'aud_inst_ad_upright', brush: 'aud_inst_ad_brush', sax: 'aud_inst_late_tenor', piano: 'aud_inst_ad_epiano',
};
const NEW = new Map(NEW_INSTRUMENTS.map((r) => [r.id, r]));
const instrumentRow = (id) => {
  if (NEW.has(id)) return NEW.get(id);
  const p = path.join(ROOT, `content/audio_instruments/${id}.json`);
  if (!fs.existsSync(p)) throw new Error(`no instrument ${id}`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
};
export const instruments = Object.values(INST).map(instrumentRow);

const KICK = 'C2', SNARE = 'D3', HAT = 'C5', CRASH = 'C5', BRUSH = 'D4';
const TICKTOCK = ['C7', 'A6'];
const FLATS = { flats: true };

// ── shared writing ──────────────────────────────────────────────────────────
// `text` moved by whole octaves
const octave = (text, n) => text.replace(/([A-G][#b]?)(\d)/g, (_, p, o) => p + (+o + n));
// a chord across three parts, voice-led from the last one
function pads(parts, state, sym, bar, row, len, vol, { lo = 'A3', hi = 'E5', instrument } = {}) {
  state.v = voiceLead(chord(sym), state.v, { lo, hi, n: 3 });
  state.v.forEach((m, i) => parts[i].note(bar, row, m, len, vol, { instrument }));
}
// the clock: every `every` rows, tick then tock
function clock(part, bar, every, vol) {
  for (let r = 0, k = 0; r < 16; r += every, k++) part.note(bar, r, TICKTOCK[k % 2], 1, vol * (r % 8 === 0 ? 1 : 0.78));
}
const roll = (part, bar, from, to, step, note, v0, v1) => { for (let r = from; r <= to; r += step) part.note(bar, r, note, 1, v0 + (v1 - v0) * (r - from) / Math.max(1, to - from)); };
// a bass figure on a chord's root: r root, o octave, f fifth, . rest; each note gated a row short
function bassFig(part, bar, sym, fig, vol) {
  const b = chord(sym).bass;
  let low = midi('C2') + b;
  if (low > midi('G2')) low -= 12;
  const hits = [...fig].map((x, i) => [x, i]).filter(([x]) => x !== '.');
  hits.forEach(([x, i], k) => {
    const next = hits[k + 1]?.[1] ?? 16;
    part.note(bar, i, low + (x === 'o' ? 12 : x === 'f' ? 7 : 0), Math.max(1, next - i - 1), vol * (i % 4 === 0 ? 1 : i % 2 === 0 ? 0.84 : 0.72));
  });
}

// ── 1. Main Theme ───────────────────────────────────────────────────────────
// D minor, 116 bpm, 38 bars:
//   1-2    the run-up: the clock, the drums and the bass on the motif's rhythm
//   3-10   the tune on the horns
//   11-18  the tune on the trumpets, the horns under it, the backbeat in
//   19-26  B: the trumpets in long notes over Bb C Dm Am, climbing
//   27-30  everybody stops but the clock; one horn has the motif, then the whole room gets up
//   31-38  the tune with everything, and home
const TUNE = [
  'D4:3 G4:3 F4:2 A4:8', 'F4:3 Bb4:3 A4:2 C5:8', 'D5:4 C5:2 Bb4:2 A4:4 G4:4', 'A4:6 G4:2 F4:4 E4:4',
  'D4:3 G4:3 F4:2 A4:8', 'F4:3 Bb4:3 A4:2 D5:8', 'C5:3 Bb4:3 A4:2 Bb4:4 G4:4', 'A4:3 G4:3 E4:2 D4:6 r:2',
];
const TUNE_CH = ['Dm', 'F', 'Gm', 'A', 'Dm', 'Bb', 'Gm', 'A'];   // (bar 8 goes home to Dm on three)
const SONG_B = [
  'D5:8 F5:6 E5:2', 'E5:12 C5:4', 'F5:8 A5:6 G5:2', 'G5:4 E5:8 D5:2 E5:2',
  'F5:8 A5:6 G5:2', 'A5:8 G5:4 F5:4', 'G5:8 F5:4 G5:4', 'A5:14 r:2',
];
const SONG_B_CH = ['Bb', 'C', 'Dm', 'Am', 'Bb', 'F', 'Gm', 'A'];
// under B the horns walk against the trumpets
const SONG_B_LOW = ['Bb3:8 D4:8', 'C4:8 G3:8', 'A3:8 D4:8', 'C4:8 A3:8', 'D4:8 F4:8', 'C4:8 A3:8', 'Bb3:8 D4:8', 'C#4:8 E4:6 r:2'];

function theme() {
  const r = rng('hard landing');
  const song = new Song({ name: 'Hard Landing (Main Theme)', tempo: 116, bars: 38, swing: 0.52, key: FLATS, master: 0.62 });
  const P = {
    lead: song.part('lead', 'horn', { pan: 0.05 }), dbl: song.part('dbl', 'trumpet', { pan: -0.22 }),
    br: [0.32, 0.4, 0.48].map((pan, i) => song.part(`br${i}`, 'brass', { pan })),
    str: [-0.45, -0.1, 0.25].map((pan, i) => song.part(`str${i}`, 'strings', { pan })),
    ost: song.part('ost', 'cellos', { pan: -0.3 }), bass: song.part('bass', 'synthbass', { pan: 0 }),
    kick: song.part('kick', 'kick', { pan: 0 }), snare: song.part('snare', 'snare', { pan: 0.04 }),
    tick: song.part('tick', 'tick', { pan: 0.3 }), timp: song.part('timp', 'timpani', { pan: -0.15 }), cym: song.part('cym', 'crash', { pan: -0.2 }),
  };
  const S = {}, B = {};
  const LIMP = 'r..r..r.r.o.r.o.', GALLOP = 'r.rrr.rrr.rrr.rr';
  // the cellos: eighths round the chord, the fifth on the off-beats
  const ost = (bar, sym, vol, from = 0) => {
    const c = chord(sym), root = midi('C3') + c.root - (c.root > 7 ? 12 : 0), third = root + ((c.pcs[1] - c.root + 12) % 12), fifth = root + 7;
    [root, fifth, third, fifth, root, fifth, third, fifth].forEach((m, k) => { if (k * 2 >= from) P.ost.note(bar, k * 2, m, 1, vol * (k % 4 === 0 ? 1 : k % 2 ? 0.74 : 0.86)); });
  };
  const stabs = (bar, sym, hits, vol) => { B.v = voiceLead(chord(sym), B.v, { lo: 'F3', hi: 'C5', n: 3 }); for (const [row, len, v] of hits) B.v.forEach((m, i) => P.br[i].note(bar, row, m, len, vol * v)); };

  // the run-up
  for (const bar of [1, 2]) {
    clock(P.tick, bar, 2, 0.6);
    bassFig(P.bass, bar, 'Dm', bar === 1 ? 'r..r..r.........' : 'r..r..r.r.r.f.f.', 0.8);
    P.kick.hits(bar, 'X..x..x.........', KICK, { scale: 0.9 });
  }
  P.timp.note(1, 0, 'D2', 1, 0.9).note(1, 3, 'D2', 1, 0.6).note(1, 6, 'D2', 1, 0.65).note(2, 0, 'D2', 1, 0.85);
  P.cym.note(1, 0, CRASH, 1, 0.5);
  P.cym.note(2, 0, 'C5', 15, 0.5, { instrument: 'swell' });
  ['A2', 'A2', 'D3', 'D3'].forEach((n, k) => P.timp.note(2, 8 + k * 2, n, 1, 0.5 + 0.1 * k));

  const tuneSection = (bar0, pass) => TUNE.forEach((line, k) => {
    const bar = bar0 + k, sym = TUNE_CH[k], last = k === 7;
    const lead = pass === 1 ? 'horn' : 'trumpet';
    P.lead.instrument = lead;
    // (the second time through, the last bar turns up into B instead of settling)
    P.lead.line(bar, pass === 2 && last ? 'A4:3 G4:3 E4:2 D4:4 A4:2 C5:2' : line, pass === 1 ? 0.8 : 0.84);
    // the double: horns an octave under it, then the trumpets an octave over
    P.dbl.instrument = pass === 2 ? 'horn' : 'trumpet';
    if (pass === 2) P.dbl.line(bar, octave(line, -1), 0.6);
    if (pass === 3) P.dbl.line(bar, octave(line, 1), 0.62);
    // strings: held, and on the last pass restruck on the beat
    const halves = last ? [[sym, 0, 8], ['Dm', 8, 8]] : [[sym, 0, 16]];
    for (const [s, row, len] of halves) {
      if (pass < 3) pads(P.str, S, s, bar, row, len, pass === 1 ? 0.34 : 0.4);
      else for (let q = 0; q < len; q += 4) pads(P.str, S, s, bar, row + q, 4, q ? 0.62 : 0.72, { instrument: 'pump' });
    }
    ost(bar, sym, pass === 1 ? 0.5 : 0.58);
    if (last) ['D3', 'A3', 'F3', 'A3'].forEach((n, q) => { P.ost.note(bar, 8 + q * 2, n, 1, 0.5); });
    // the bass limps with the tune, then gallops
    if (last) { bassFig(P.bass, bar, 'A', 'r..r..r.........', 0.86); ['D2', 'D2', 'A1', 'C2'].forEach((n, q) => P.bass.note(bar, 8 + q * 2, n, 1, 0.76)); }
    else bassFig(P.bass, bar, sym, pass === 3 ? GALLOP : k % 4 === 3 ? 'r..r..r.r.f.o.f.' : LIMP, pass === 1 ? 0.78 : 0.85);
    // the low brass answers in the tune's held notes
    const held = k === 0 || k === 1 || k === 4 || k === 5;
    if (pass > 1 && held) stabs(bar, sym, [[10, 2, 0.8], [12, 3, 1]], pass === 2 ? 0.55 : 0.66);
    if (pass > 1 && last) stabs(bar, 'Dm', [[8, 6, 1]], 0.62);
    if (pass === 3 && !held && !last) stabs(bar, sym, [[0, 3, 1], [6, 2, 0.8]], 0.55);
    // drums
    P.kick.hits(bar, pass === 1 ? (k % 2 ? 'X.....x.x.......' : 'X.......x.....x.') : pass === 2 ? (k % 2 ? 'X..x..x.X.....x.' : 'X..x....X.....x.') : (k % 2 ? 'X..x..x.X..x..x.' : 'X..x..x.X.....xx'), KICK, { scale: 0.92 });
    if (pass > 1) P.snare.hits(bar, last ? '....X.......xxxX' : k % 4 === 1 ? '....X..o....X..o' : k % 4 === 3 ? '....X.......X.xx' : '....X.......X...', SNARE, { scale: pass === 2 ? 0.8 : 0.88 });
    else if (last) roll(P.snare, bar, 8, 15, 1, SNARE, 0.2, 0.75);
    clock(P.tick, bar, 2, pass === 1 ? 0.55 : 0.5);
    if (k % 4 === 0) P.timp.note(bar, 0, 'D2', 1, 0.8).note(bar, 3, 'D2', 1, 0.5).note(bar, 6, 'D2', 1, 0.55);
    if (k % 4 === 3) ['A2', 'A2', 'A2'].forEach((n, q) => P.timp.note(bar, 10 + q * 2, n, 1, 0.5 + 0.12 * q));
    if (k === 0 || (pass === 3 && k === 4)) P.cym.note(bar, 0, CRASH, 1, pass === 1 ? 0.6 : 0.75);
  });
  tuneSection(3, 1);
  tuneSection(11, 2);

  // B
  SONG_B.forEach((line, k) => {
    const bar = 19 + k, sym = SONG_B_CH[k];
    P.lead.instrument = 'trumpet'; P.dbl.instrument = 'horn';
    P.lead.line(bar, line, 0.84 + 0.01 * k);
    P.dbl.line(bar, SONG_B_LOW[k], 0.62);
    pads(P.str, S, sym, bar, 0, 16, 0.5 + 0.015 * k, { lo: 'C4', hi: 'A5' });
    ost(bar, sym, 0.55);
    bassFig(P.bass, bar, sym, k % 4 === 3 ? 'r.r.r.r.r.r.o.f.' : 'r.r.o.r.r.r.o.r.', 0.84);
    P.kick.hits(bar, k % 2 ? 'X.......X.x.....' : 'X.........X.....', KICK, { scale: 0.95 });
    P.snare.hits(bar, k === 7 ? '....X...X.X.XXXX' : k % 2 ? '....X.......X..o' : '....X.......X...', SNARE, { scale: 0.85 });
    clock(P.tick, bar, 4, 0.5);
    if (k % 2 === 0) P.timp.note(bar, 0, { Bb: 'Bb2', Dm: 'D2', Gm: 'G2' }[sym] || 'D2', 1, 0.75);
    if (k % 2 === 1) { B.v = voiceLead(chord(sym), B.v, { lo: 'F3', hi: 'C5', n: 3 }); B.v.forEach((m, i) => P.br[i].note(bar, 8, m, 6, 0.5)); }
    if (k === 0 || k === 4) P.cym.note(bar, 0, CRASH, 1, 0.8);
  });

  // the stop: the clock and one horn; then two bars of everybody getting up
  P.lead.instrument = 'horn';
  P.lead.line(27, 'D4:6 G4:6 F4:4 | A4:14 r:2', 0.6);
  P.lead.line(29, 'F4:3 Bb4:3 A4:2 C5:8 | E5:3 D5:3 C#5:2 E5:6 r:2', 0.76);
  P.dbl.instrument = 'trumpet';
  P.dbl.line(30, 'A4:3 A4:3 A4:2 C#5:6 r:2', 0.66);
  for (const bar of [27, 28, 29, 30]) clock(P.tick, bar, bar < 29 ? 4 : 2, bar < 29 ? 0.75 : 0.6);
  P.timp.note(27, 0, 'D2', 1, 0.7).note(28, 0, 'D2', 1, 0.45);
  P.bass.note(27, 0, 'D2', 6, 0.5).note(28, 0, 'D2', 6, 0.45);
  pads(P.str, S, 'Bb', 29, 0, 16, 0.36); pads(P.str, S, 'A', 30, 0, 15, 0.5);
  bassFig(P.bass, 29, 'Bb', 'r.r.r.r.r.r.r.r.', 0.62); bassFig(P.bass, 30, 'A', 'r.r.r.r.rrrrr...', 0.8);
  ost(29, 'Bb', 0.5); ost(30, 'A', 0.62);
  P.kick.hits(29, 'X.......x.......', KICK, { scale: 0.8 }).hits(30, 'X...x...x.x.....', KICK, { scale: 0.92 });
  roll(P.snare, 29, 8, 15, 2, SNARE, 0.18, 0.34); roll(P.snare, 30, 0, 13, 1, SNARE, 0.3, 0.92);
  roll(P.timp, 30, 0, 12, 2, 'A2', 0.35, 0.85);
  P.cym.note(29, 8, 'C5', 23, 0.6, { instrument: 'swell' });
  tuneSection(31, 3);

  finish(P, r, { tick: 0.1 }, { lead: 1.5, dbl: 1.3, br: 1.3, str: 1.3, ost: 1.2, bass: 0.88, kick: 0.94, snare: 1.1, tick: 1.5, timp: 1.1, cym: 1.1 });
  return song.toSong('song_hard_landing_theme', { instrumentId: (k) => INST[k], category: 'theme', priority: 6, loopStart: 32 });
}

// ── 2. Thirty Floors ────────────────────────────────────────────────────────
// D minor with the flat second leaning on it, 78 bpm, 20 bars. Everything sits either under a
// man's voice or over a woman's: the pulse and the cellos below, the violins held above.
function suspense() {
  const r = rng('thirty floors');
  const song = new Song({ name: 'Hard Landing (Thirty Floors)', tempo: 78, bars: 20, key: FLATS, master: 0.5 });
  const P = {
    hint: song.part('hint', 'horn', { pan: 0.25 }), bell: song.part('bell', 'glock', { pan: 0.4 }),
    hi: song.part('hi', 'strings', { pan: -0.4 }), hi2: song.part('hi2', 'strings', { pan: 0.35 }),
    ost: song.part('ost', 'cellos', { pan: -0.12 }), bass: song.part('bass', 'fmbass', { pan: 0 }),
    drum: song.part('drum', 'bassdrum', { pan: 0 }), tick: song.part('tick', 'tick', { pan: 0.3 }), timp: song.part('timp', 'timpani', { pan: -0.2 }),
    cym: song.part('cym', 'swell', { pan: 0.1 }),
  };
  // four bars at a time: the bass, the two held violins (a bar pair each) and the ostinato
  const BASS = ['D2', 'D2', 'D2', 'D2', 'Bb1', 'Bb1', 'D2', 'D2', 'D2', 'D2', 'D2', 'C2', 'G1', 'G1', 'Eb2', 'Eb2', 'Bb1', 'Bb1', 'A1', 'A1'];
  const HIGH = ['A5', 'A5', 'Bb5', 'A5', 'A5', 'G5', 'Bb5', 'G5', 'F5', 'E5'];
  const HIGH2 = ['D6', 'D6', 'D6', 'Eb6', 'D6', 'E6', 'D6', 'Eb6', 'D6', 'C#6'];
  const OST = {
    D: ['D3:4 F3:4 E3:4 F3:4', 'D3:4 F3:4 G3:4 E3:4'], Bb: ['D3:4 F3:4 E3:4 F3:4', 'D3:4 F3:4 G3:4 F3:4'],
    G: ['D3:4 G3:4 F3:4 G3:4', 'Bb2:4 D3:4 F3:4 D3:4'], Eb: ['Eb3:4 G3:4 F3:4 G3:4', 'Eb3:4 G3:4 F3:4 Eb3:4'],
    A: ['C#3:4 E3:4 D3:4 E3:4', 'C#3:4 E3:4 G3:4 E3:4'], C: ['C3:4 E3:4 D3:4 E3:4', 'C3:4 E3:4 D3:4 E3:4'],
  };
  for (let bar = 1; bar <= 20; bar++) {
    const b = BASS[bar - 1], key = b.replace(/\d/, '');
    // the pulse: a heartbeat, its second beat softer, missing a beat every fourth bar
    P.drum.hits(bar, bar % 4 === 0 ? 'x..o............' : bar % 2 ? 'x..o....x..o....' : 'x..o....o.......', 'C2', { scale: 0.62 });
    P.bass.note(bar, 0, b, bar % 4 === 0 ? 14 : 6, 0.5);
    if (bar % 4 !== 0) P.bass.note(bar, 8, b, 5, 0.36);
    // the ostinato rests for the horn's second bar and the last bar before the loop
    if (bar !== 11 && bar !== 20) P.ost.line(bar, OST[key][bar % 2 ? 0 : 1], bar <= 2 ? 0.34 : 0.42);
    // the clock stops twice, which is worse
    if (!(bar >= 7 && bar <= 8) && !(bar >= 15 && bar <= 16)) clock(P.tick, bar, 4, 0.34);
  }
  HIGH.forEach((n, k) => { P.hi.note(1 + k * 2, 0, n, 32, 0.2 + 0.015 * (k % 5)); P.hi2.note(1 + k * 2, 0, HIGH2[k], 32, 0.15 + 0.012 * (k % 5)); });
  P.hint.line(9, 'D3:8 G3:8 | F3:8 A3:8 | -:16', 0.44);
  P.bell.line(17, 'D6:8 G6:8 | F6:8 A6:8 | -:12 r:4', 0.24);
  for (const [bar, n] of [[1, 'D2'], [5, 'Bb2'], [9, 'D2'], [13, 'G2'], [15, 'Eb2'], [19, 'A2']]) P.timp.note(bar, 0, n, 1, 0.34);
  P.timp.note(20, 8, 'A2', 1, 0.2).note(20, 10, 'A2', 1, 0.24).note(20, 12, 'A2', 1, 0.3).note(20, 14, 'A2', 1, 0.36);
  P.cym.note(8, 0, 'C5', 15, 0.16).note(20, 0, 'C5', 15, 0.22);
  finish(P, r, { tick: 0.12, ost: 0.1 }, { all: 1.5, hint: 1.2, hi: 1.7, hi2: 1.7, tick: 1.8, bell: 1.7 });
  return song.toSong('song_hard_landing_suspense', { instrumentId: (k) => INST[k], category: 'theme', priority: 6 });
}

// ── 3. No Shoes ─────────────────────────────────────────────────────────────
// D minor, 146 bpm, 32 bars, the drums in front:
//   1-8    the riff (the motif in the bass) and the kit, brass stabs in the holes
//   9-16   the fiddles in sixteenths over it, the trombones with the motif in long notes
//   17-24  half time: toms, timpani and low brass, the clock back, climbing to A
//   25-32  all of it at once, by way of Bb, the trombones on the tune's own rhythm
const RIFF = {   // two bars a chord, the motif on each chord's own notes
  Dm: ['D2:3 G2:3 F2:2 A2:2 A2:2 G2:2 F2:2', 'D2:3 G2:3 F2:2 A2:2 G2:2 F2:2 E2:2'],
  Gm: ['G2:3 C3:3 Bb2:2 D3:2 D3:2 C3:2 Bb2:2', 'G2:3 C3:3 Bb2:2 D3:2 C3:2 Bb2:2 A2:2'],
  Bb: ['Bb1:3 Eb2:3 D2:2 F2:2 F2:2 G2:2 F2:2', 'Bb1:3 Eb2:3 D2:2 F2:2 G2:2 F2:2 D2:2'],
  A: ['A1:3 D2:3 C#2:2 E2:2 E2:2 G2:2 E2:2', 'A1:3 D2:3 C#2:2 E2:2 E2:2 G2:2 A2:2'],
};
function fight() {
  const r = rng('no shoes');
  const song = new Song({ name: 'Hard Landing (No Shoes)', tempo: 146, bars: 32, swing: 0.52, key: FLATS, master: 0.62 });
  const P = {
    low: song.part('low', 'trombone', { pan: 0.2 }),
    br: [-0.3, 0.3, 0.42].map((pan, i) => song.part(`br${i}`, 'brass', { pan })),
    fid: song.part('fid', 'spicc', { pan: -0.4 }), bass: song.part('bass', 'synthbass', { pan: 0 }), cel: song.part('cel', 'cellos', { pan: -0.15 }),
    kick: song.part('kick', 'kick', { pan: 0 }), snare: song.part('snare', 'snare', { pan: 0.05 }), tom: song.part('tom', 'tom', { pan: -0.25 }),
    hat: song.part('hat', 'hat', { pan: 0.35 }), tick: song.part('tick', 'tick', { pan: 0.45 }), timp: song.part('timp', 'timpani', { pan: -0.1 }), cym: song.part('cym', 'crash', { pan: -0.3 }),
  };
  const B = {};
  const stab = (bar, sym, hits, vol) => { B.v = voiceLead(chord(sym), B.v, { lo: 'A3', hi: 'E5', n: 3 }); for (const [row, len, v] of hits) B.v.forEach((m, i) => P.br[i].note(bar, row, m, len, vol * v)); };
  const riff = (bar, sym, b, vol, both) => {
    // gated a row short, so it bounces
    const gate = (part, text, v) => { let at = 0; for (const t of text.split(' ')) { const [n, l] = t.split(':'); part.note(bar, at, n, Math.max(1, +l - 1), v * (at === 0 ? 1 : at % 4 === 0 ? 0.92 : 0.84)); at += +l; } };
    gate(P.bass, RIFF[sym][b], vol);
    if (both) gate(P.cel, octave(RIFF[sym][b], 1), vol * 0.62);
  };
  const KICKS = ['X..X..X.X.....X.', 'X..X..X...X.X...'], SNARES = ['....X..o....X.o.', '....X..o.o..X..o'];
  const fill = (bar) => { P.snare.hits(bar, '....X...x.xxXxXX', SNARE, { scale: 0.85 }); [[8, 'G3'], [9, 'G3'], [10, 'D3'], [11, 'D3'], [12, 'C3'], [13, 'C3'], [14, 'A2'], [15, 'A2']].forEach(([row, n], k) => P.tom.note(bar, row, n, 1, 0.6 + 0.04 * k)); };
  const TIMP = { Dm: 'D2', Bb: 'Bb2', Gm: 'G2', A: 'A2' };
  const LOW = {   // the trombones: the motif held long the first time, then at the riff's own speed
    2: ['D3:6 G3:6 F3:4 | A3:14 r:2', 'F3:6 Bb3:6 A3:4 | C4:14 r:2', 'D4:6 C4:2 Bb3:8 | A3:4 Bb3:4 G3:6 r:2', 'A3:6 G3:6 E3:4 | A3:8 C#4:6 r:2'],
    3: ['D3:3 G3:3 F3:2 A3:8 | D3:3 G3:3 F3:2 A3:4 C4:4', 'F3:3 Bb3:3 A3:2 D4:8 | D4:4 C4:4 Bb3:6 r:2', 'D4:6 C4:2 Bb3:8 | G3:3 C4:3 Bb3:2 D4:6 r:2', 'E4:3 D4:3 C#4:2 E4:8 | A3:4 C#4:4 E4:4 r:4'],
  };
  const run = (bar0, pass) => ['Dm', pass === 3 ? 'Bb' : 'Dm', 'Gm', 'A'].forEach((sym, c) => {
    for (let b = 0; b < 2; b++) {
      const bar = bar0 + c * 2 + b, end = c === 3 && b === 1;
      riff(bar, sym, b, 0.88, pass > 1);
      P.kick.hits(bar, KICKS[b], KICK, { scale: 0.97 });
      if (end) fill(bar); else P.snare.hits(bar, SNARES[(b + c) % 2], SNARE, { scale: 0.88 });
      P.hat.hits(bar, pass === 1 ? 'x.x.x.x.x.x.x.x.' : 'xxxxxxxxxxxxxxxx', HAT, { scale: pass === 1 ? 0.72 : 0.62, accent: HAT_ACCENT });
      // the stabs: in the holes the riff leaves, and never the same two bars running
      const STABS = [[[[0, 2, 1]], [[10, 1, 0.8], [13, 2, 1]]], [[[7, 1, 0.8]], [[3, 1, 0.8], [6, 2, 1]]], [[[0, 2, 1], [11, 1, 0.75]], [[13, 2, 1]]], [[[3, 1, 0.8], [6, 2, 1]], [[0, 1, 0.9], [4, 1, 0.9], [8, 3, 1]]]];
      stab(bar, sym, STABS[c][b], pass === 1 ? 0.7 : 0.78);
      if (pass > 1 && !end) {
        const ch = chord(sym), root = midi('D5') + ((ch.root - 2 + 12) % 12) - (((ch.root - 2 + 12) % 12) > 6 ? 12 : 0), third = root + ((ch.pcs[1] - ch.root + 12) % 12);
        // root, root, third, root ... the top note moving, in sixteenths with the 3-3-2 leant on
        const top = [root, root, third, root, root, third, root + 7, root, third, root, root, third, root, root, third, root];
        top.forEach((m, k) => P.fid.note(bar, k, m, 1, [0, 3, 6, 8, 11, 14].includes(k) ? 0.62 : 0.4));
      }
      if (b === 0) P.timp.note(bar, 0, TIMP[sym], 1, 0.8).note(bar, 3, TIMP[sym], 1, 0.55);
      if (b === 1 && !end) P.tom.note(bar, 14, 'D3', 1, 0.55).note(bar, 15, 'A2', 1, 0.6);
    }
    if (pass > 1) P.low.line(bar0 + c * 2, LOW[pass][c], pass === 2 ? 0.66 : 0.76);
    if (c === 0) P.cym.note(bar0, 0, CRASH, 1, 0.85);
  });
  run(1, 1); run(9, 2);
  // half time: hunting each other round the desks
  ['Bb', 'Gm', 'Bb', 'A'].forEach((sym, c) => {
    const bar = 17 + c * 2, root = { Bb: 'Bb1', Gm: 'G1', A: 'A1' }[sym];
    for (let b = 0; b < 2; b++) {
      const at = bar + b;
      P.kick.hits(at, b ? 'X.....x...x.....' : 'X.........x.....', KICK, { scale: 0.92 });
      if (!(c === 3 && b)) P.snare.hits(at, b ? '........X.....o.' : '........X.......', SNARE, { scale: 0.88 });
      clock(P.tick, at, 2, 0.6);
      [['D3', 2], ['D3', 3], ['A2', 6], ['G2', 10], ['A2', 11], ['D3', 14]].forEach(([n, row], k) => { if ((k + b + c) % 4 !== 3 && !(c === 3 && b)) P.tom.note(at, row, n, 1, 0.5 + 0.05 * (k % 3) + 0.03 * c); });
      for (let q = 0; q < 16; q += 2) P.bass.note(at, q, q === 14 && b ? midi(root) + 7 : root, 1, (0.6 + 0.05 * c) * (q % 4 ? 0.82 : 1));
      if (b === 0) P.timp.note(at, 0, TIMP[sym], 1, 0.8);
    }
    P.low.line(bar, ['F3:6 Bb3:6 A3:4 | D4:12 r:4', 'D3:6 G3:6 F3:4 | Bb3:12 r:4', 'F3:6 Bb3:6 A3:4 | D4:8 C4:4 D4:4', 'E4:12 D4:4 | C#4:12 r:4'][c], 0.72 + 0.03 * c);
    stab(bar + 1, sym, c < 3 ? [[4, 2, 0.8], [12, 3, 1]] : [[0, 2, 0.8], [4, 2, 0.9], [8, 2, 1], [12, 2, 1]], 0.62 + 0.05 * c);
  });
  fill(24);
  P.cym.note(17, 0, CRASH, 1, 0.8).note(23, 0, 'C5', 30, 0.6, { instrument: 'swell' });
  run(25, 3);
  finish(P, r, { hat: 0.1, fid: 0.1, tick: 0.1 }, { low: 1.4, br: 1.3, bass: 0.9, snare: 1.15, tom: 1.25, hat: 1.8, tick: 1.5, cel: 1.2 });
  return song.toSong('song_hard_landing_fight', { instrumentId: (k) => INST[k], category: 'theme', priority: 6 });
}

// ── 4. Desk Officer ─────────────────────────────────────────────────────────
// D major, 64 bpm, 12 bars. Him on the left, the desk on the right: she answers with his four
// notes and takes them somewhere kinder. Then the two together. No drums, room for the talk.
function radio() {
  const r = rng('desk officer');
  const song = new Song({ name: 'Hard Landing (Desk Officer)', tempo: 64, bars: 12, swing: 0.54, master: 0.6 });
  const P = {
    him: song.part('him', 'epiano', { pan: -0.25 }), her: song.part('her', 'piano', { pan: 0.28 }),
    left: song.part('left', 'epiano', { pan: -0.1 }), pad: [-0.35, 0, 0.35].map((pan, i) => song.part(`pad${i}`, 'pad', { pan })),
    bass: song.part('bass', 'fmbass', { pan: 0 }),
  };
  const CH = ['D', 'Bm', 'G', 'A', 'D', 'F#m', 'G', 'A', 'Bm', 'G', 'D/F#', 'A'];
  const LEFT = {   // the left hand, an open chord rolled up and let ring
    D: 'D3:2 A3:2 D4:12', Bm: 'B2:2 F#3:2 B3:12', G: 'G2:2 D3:2 B3:12', A: 'A2:2 E3:2 A3:12', 'F#m': 'F#2:2 C#3:2 A3:12', 'D/F#': 'F#2:2 D3:2 A3:12',
  };
  const S = {};
  CH.forEach((sym, k) => {
    const bar = k + 1;
    P.left.line(bar, k % 4 === 3 ? LEFT[sym].replace(/:12$/, ':6 C#4:6') : LEFT[sym], k < 8 ? 0.42 : 0.48);
    pads(P.pad, S, sym, bar, 0, 16, 0.2 + 0.008 * k, { lo: 'F#3', hi: 'D5' });
    const c = chord(sym), low = midi('E1') + ((c.bass - 4 + 12) % 12);
    P.bass.note(bar, 0, low < midi('F#1') ? low + 12 : low, 11, 0.42).note(bar, 12, low < midi('F#1') ? low + 12 : low, 3, 0.28);
  });
  P.him.line(1, 'D4:4 G4:4 F#4:4 A4:4 | -:4 F#4:4 E4:4 D4:4 | D4:4 G4:4 F#4:4 B4:4 | A4:12 r:4', 0.56);
  P.her.line(5, 'D5:4 G5:4 F#5:4 A5:4 | -:4 F#5:4 E5:4 C#5:4 | D5:4 E5:4 D5:4 B4:4 | C#5:12 r:4', 0.42);
  P.him.line(9, 'F#4:6 G4:2 A4:4 F#4:4 | G4:4 F#4:4 E4:4 D4:4 | D4:4 G4:4 F#4:4 A4:4 | -:4 G4:4 E4:8', 0.52);
  P.her.line(9, 'D5:12 C#5:4 | B4:12 r:4 | F#5:12 E5:4 | E5:4 D5:4 C#5:8', 0.34);
  finish(P, r, { left: 0.1 }, { all: 1.5, him: 1.7, her: 1.5, pad: 1.8, bass: 1.4 });
  return song.toSong('song_hard_landing_radio', { instrumentId: (k) => INST[k], category: 'theme', priority: 6 });
}

// ── 5. The Vault ────────────────────────────────────────────────────────────
// 64 bpm, 10 bars. Four bars of an open fifth filling up in the dark, then the door: D major,
// the motif in half notes on the horns, and up through Bb and C to D again a fifth higher.
function vault() {
  const r = rng('the vault');
  const song = new Song({ name: 'Hard Landing (The Vault)', tempo: 64, bars: 10, swing: 0.52, master: 0.62 });
  const P = {
    horn: song.part('horn', 'horn', { pan: 0.1 }), horn2: song.part('horn2', 'trombone', { pan: 0.3 }),
    ch: [-0.4, -0.12, 0.15, 0.42].map((pan, i) => song.part(`ch${i}`, 'choir', { pan })),
    org: [-0.2, 0.2].map((pan, i) => song.part(`org${i}`, 'organ', { pan })), str: song.part('str', 'strings', { pan: -0.3 }),
    ped: song.part('ped', 'fmbass', { pan: 0 }), harp: song.part('harp', 'glock', { pan: 0.35 }), timp: song.part('timp', 'timpani', { pan: -0.1 }), cym: song.part('cym', 'crash', { pan: 0 }),
  };
  // choir (four voices, low to high), organ (two), pedal; a bar each
  const BARS = [
    { ch: ['D3', 'A3', 'D4', 'A4'], org: ['D3', 'A3'], ped: 'D2', v: 0.3 },
    { ch: ['D3', 'B3', 'D4', 'B4'], org: ['D3', 'G3'], ped: 'D2', v: 0.38 },
    { ch: ['E3', 'B3', 'E4', 'B4'], org: ['D3', 'G3'], ped: 'D2', v: 0.48 },
    { ch: ['E3', 'A3', 'E4', 'C#5'], org: ['E3', 'A3'], ped: 'A1', v: 0.6 },
    { ch: ['F#3', 'A3', 'F#4', 'D5'], org: ['D3', 'A3'], ped: 'D2', v: 0.84 },
    { ch: ['F#3', 'B3', 'F#4', 'D5'], org: ['B2', 'F#3'], ped: 'B1', v: 0.8 },
    { ch: ['F3', 'Bb3', 'D4', 'F5'], org: ['Bb2', 'F3'], ped: 'Bb1', v: 0.84 },
    { ch: ['G3', 'C4', 'E4', 'G5'], org: ['C3', 'G3'], ped: 'C2', v: 0.9 },
    { ch: ['A3', 'D4', 'F#4', 'A5'], org: ['D3', 'A3'], ped: 'D2', v: 0.96, len: 32 },
  ];
  BARS.forEach((b, k) => {
    const bar = k + 1, len = b.len || 16;
    b.ch.forEach((n, i) => P.ch[i].note(bar, 0, n, len - (b.len ? 6 : 0), b.v * (i === 3 ? 0.9 : 0.78)));
    b.org.forEach((n, i) => P.org[i].note(bar, 0, n, len - (b.len ? 6 : 0), b.v * 0.6));
    P.ped.note(bar, 0, b.ped, len - (b.len ? 6 : 0), b.v * 0.8);
  });
  // the violins come up with the top of the choir
  P.str.line(3, 'B5:16 | C#6:16 | D6:16 | D6:16 | F5:16 | G5:16 | A5:26 r:6', 0.34);
  // the door
  P.horn.line(5, 'D4:8 G4:8 | F#4:8 A4:8 | F4:4 Bb4:4 A4:4 D5:4 | C5:8 D5:4 E5:4 | F#5:26 r:6', 0.82);
  P.horn2.line(5, 'D3:8 G3:8 | F#3:8 A3:8 | D3:8 F3:8 | E3:8 G3:8 | A3:26 r:6', 0.6);
  // light off the bearer bonds: a glockenspiel running up each chord
  const run = (bar, notes, v) => notes.forEach((n, i) => P.harp.note(bar + (i >> 3), (i % 8) * 2, n, 2, v * (i % 4 ? 0.78 : 1)));
  run(5, ['D5', 'F#5', 'A5', 'D6', 'A5', 'F#5', 'A5', 'D6', 'D5', 'F#5', 'B5', 'D6', 'B5', 'F#5', 'B5', 'D6'], 0.42);
  run(9, ['D5', 'F#5', 'A5', 'D6', 'F#6', 'D6', 'A5', 'F#5', 'D5', 'A5', 'D6', 'F#6', 'A6'], 0.44);
  for (const row of [0, 8]) P.harp.note(2, row, row ? 'D6' : 'A5', 6, 0.16).note(3, row, row ? 'B5' : 'E6', 6, 0.2);
  // the swell into the door
  roll(P.timp, 4, 4, 15, 1, 'A2', 0.12, 0.62);
  P.timp.note(5, 0, 'D2', 1, 0.95).note(7, 0, 'Bb2', 1, 0.6).note(8, 0, 'C3', 1, 0.6);
  roll(P.timp, 8, 8, 15, 1, 'C3', 0.25, 0.7);
  P.timp.note(9, 0, 'D2', 1, 1);
  P.cym.note(4, 2, 'C5', 14, 0.5, { instrument: 'swell' }).note(5, 0, CRASH, 1, 0.7).note(8, 4, 'C5', 12, 0.5, { instrument: 'swell' }).note(9, 0, CRASH, 1, 0.8);
  finish(P, r, {}, { ch: 1.65, org: 0.8, str: 1.6, horn: 1.35, horn2: 1.3, ped: 1.2, harp: 1.6, timp: 1.2, cym: 1.1 });
  return song.toSong('song_hard_landing_vault', { instrumentId: (k) => INST[k], category: 'theme', priority: 6 });
}

// ── 6. Office Party ─────────────────────────────────────────────────────────
// F major, swing at 140, 24 bars (A B A). A row here is an EIGHTH, so the song's own tempo is 70,
// each sixteen rows are two bars of the tune, and `swing` swings the eighths. The sax is behind
// the beat because it's the third set.
function party() {
  const r = rng('office party');
  const song = new Song({ name: 'Hard Landing (Office Party)', tempo: 70, bars: 12, swing: 0.64, key: FLATS, master: 0.62 });
  const P = {
    sax: song.part('sax', 'sax', { pan: 0.12 }), tpt: song.part('tpt', 'trumpet', { pan: 0.3 }),
    pno: [-0.4, -0.34, -0.28].map((pan, i) => song.part(`pno${i}`, 'piano', { pan })), bass: song.part('bass', 'upright', { pan: 0 }),
    ride: song.part('ride', 'ride', { pan: 0.25 }), brush: song.part('brush', 'brush', { pan: -0.1 }), kick: song.part('kick', 'lkick', { pan: 0 }), org: song.part('org', 'organ', { pan: -0.45 }),
  };
  const VOICE = {
    F6: ['A3', 'D4', 'G4'], Dm7: ['A3', 'C4', 'F4'], Gm7: ['Bb3', 'D4', 'F4'], C7: ['Bb3', 'E4', 'A4'], D7: ['A3', 'C4', 'F#4'], Bb6: ['Bb3', 'D4', 'G4'], Am7: ['G3', 'C4', 'E4'],
  };
  // and the same chords turned over, for the bridge and every other bar
  const VOICE_2 = {
    F6: ['C4', 'F4', 'A4'], Dm7: ['C4', 'F4', 'A4'], Gm7: ['F4', 'Bb4', 'D5'], C7: ['E4', 'A4', 'D5'], D7: ['C4', 'F#4', 'A4'], Bb6: ['D4', 'G4', 'Bb4'], Am7: ['C4', 'E4', 'G4'],
  };
  // [chord, its walk] a bar; a bar with two chords comps the first on one and the second on three
  const A1 = [['F6', 'F2 A2 C3 D3'], ['Dm7', 'D3 C3 A2 F2'], ['Gm7', 'G2 Bb2 D3 Bb2'], ['C7', 'C3 Bb2 G2 E2'], ['F6', 'F2 G2 A2 C3'], ['Dm7', 'D3 C3 A2 F#2'], ['Gm7 C7', 'G2 Bb2 C3 E2'], ['F6', 'F2 C3 A2 F2']];
  const B1 = [['Bb6', 'Bb2 A2 G2 F2'], ['Bb6', 'D2 F2 Bb2 G2'], ['Am7', 'A2 C3 E3 C3'], ['Dm7', 'D3 C3 A2 F2'], ['Gm7', 'G2 A2 Bb2 D3'], ['Gm7', 'G2 F2 D2 G2'], ['C7', 'C3 D3 E3 C3'], ['C7', 'Bb2 G2 E2 C2']];
  const A2 = [['F6', 'F2 A2 C3 D3'], ['D7', 'D3 C3 A2 F#2'], ['Gm7', 'G2 Bb2 D3 Bb2'], ['C7', 'C3 Bb2 G2 E2'], ['F6 Dm7', 'F2 A2 D3 A2'], ['Gm7 C7', 'G2 Bb2 C3 E2'], ['F6', 'F2 C3 A2 D3'], ['C7', 'C3 Bb2 G2 E2']];
  const HEAD = [
    'F4:1 Bb4:2 A4:1 C5:3 r:1 r:2 A4:1 Bb4:1 C5:2 A4:2', 'G4:1 Bb4:2 A4:1 D5:3 r:1 r:1 C5:1 Bb4:2 A4:1 G4:3',
    'F4:1 Bb4:2 A4:1 C5:3 r:1 r:2 D5:1 C5:1 A4:2 F4:2', 'G4:2 A4:1 Bb4:1 C5:1 Bb4:1 G4:2 F4:3 r:5',
  ];
  const BRIDGE = ['D5:3 C5:1 Bb4:2 D5:2 F5:6 r:2', 'C5:3 Bb4:1 A4:2 C5:2 D5:6 r:2', 'Bb4:3 A4:1 G4:2 Bb4:2 D5:4 C5:2 Bb4:2', 'C5:3 D5:1 C5:2 Bb4:2 G4:4 r:4'];
  const HEAD_2 = [HEAD[0], HEAD[1], 'F4:1 Bb4:2 A4:1 D5:3 r:1 G4:1 C5:2 Bb4:1 A4:1 G4:2 r:1', 'F4:3 r:5 r:3 C5:1 Bb4:1 A4:1 G4:2'];
  // the trumpet's harmony under the last head, mostly a third or a fourth below
  const UNDER = ['C4:1 F4:2 F4:1 A4:3 r:1 r:8', 'D4:1 G4:2 F4:1 Bb4:3 r:1 r:8', 'C4:1 F4:2 F4:1 A4:3 r:1 E4:1 A4:2 G4:1 F4:1 E4:2 r:1', 'C4:3 r:13'];
  [...A1, ...B1, ...A2].forEach(([syms, walk], k) => {
    const bar = 1 + (k >> 1), row = (k % 2) * 8, two = syms.split(' ');
    walk.split(' ').forEach((n, q) => P.bass.note(bar, row + q * 2, n, 2, q % 2 ? 0.74 : 0.82));
    // the piano: one and the "and" of two; every fourth bar only the "and"s; two chords, one each
    const comp = two.length === 2 ? [[0, two[0], 2], [4, two[1], 2]] : k % 4 === 3 ? [[3, syms, 1], [7, syms, 1]] : k % 2 ? [[1, syms, 1], [4, syms, 2]] : [[0, syms, 2], [3, syms, 1]];
    const voices = (k >= 8 && k < 16) || k % 4 === 1 ? VOICE_2 : VOICE;
    for (const [q, s, len] of comp) voices[s].forEach((n, i) => P.pno[i].note(bar, row + q, n, len, len > 1 ? 0.5 : 0.42));
    P.ride.hits(bar, row ? `........${k % 8 === 7 ? 'x.x.x.xx' : 'x.xxx.xx'}` : 'x.xxx.xx........', 'A5', { scale: 0.5, accent: [1, 0.6, 1.05, 0.62] });
    for (const q of [2, 6]) P.brush.note(bar, row + q, BRUSH, 1, q === 6 ? 0.72 : 0.64, { nudge: 0.06 });
    for (const q of [0, 4]) P.kick.note(bar, row + q, KICK, 1, q ? 0.2 : 0.26);
  });
  HEAD.forEach((l, k) => P.sax.line(1 + k, l, 0.74));
  BRIDGE.forEach((l, k) => P.tpt.line(5 + k, l, 0.62));
  // the sax noodles behind the bridge, where the trumpet breathes
  P.sax.line(5, 'r:14 F4:1 G4:1', 0.5).line(6, 'r:14 A4:1 G4:1', 0.5).line(8, 'r:12 G4:1 A4:1 Bb4:1 G4:1', 0.6);
  HEAD_2.forEach((l, k) => P.sax.line(9 + k, l, 0.76));
  UNDER.forEach((l, k) => P.tpt.line(9 + k, l, 0.3));
  // the organ is somebody's cousin: one held note a chord, only in the bridge
  P.org.line(5, 'D4:16 | C4:16 | Bb3:16 | Bb3:14 r:2', 0.22);
  // a snare-less fill out of the bridge
  P.brush.note(8, 13, BRUSH, 1, 0.5).note(8, 15, BRUSH, 1, 0.6);
  finish(P, r, { ride: 0.12, brush: 0.1 }, { sax: 0.5, tpt: 1.1, pno: 0.95, bass: 1.25, ride: 0.9, brush: 2.2, kick: 1.5, org: 0.9 });
  P.sax.rows.forEach((s, i) => { if (s && i % 16) s.nudge = +(0.1 + r() * 0.08).toFixed(3); });
  return song.toSong('song_hard_landing_party', { instrumentId: (k) => INST[k], category: 'theme', priority: 6 });
}

// Velocities moved a little from the song's seed, then each part to its level. The levels are
// from measuring every channel while it plays (song-render.mjs): the tune within 3 dB of the bass,
// and the two cues that go under talk about 12 dB below the theme.
function finish(P, r, vel, level) {
  for (const [k, p] of Object.entries(P)) for (const part of [p].flat()) {
    part.humanize(r, { vel: vel[k] ?? 0.05 });
    for (const s of part.rows) if (s) s.vol = +Math.min(1, s.vol * (level[k] ?? level.all ?? 1)).toFixed(3);
  }
}

export const songs = [theme(), suspense(), fight(), radio(), vault(), party()];
for (const s of songs) {
  if (s.channels.length > 16) throw new Error(`${s.name}: ${s.channels.length} channels, and a song plays sixteen`);
  s.channels.forEach((c, k) => c.forEach((st, i) => { if (st && i + (st.len || 1) > c.length) throw new Error(`${s.name} ch ${k}: ${st.note} at ${i} runs past the end`); }));
}

// ── write ───────────────────────────────────────────────────────────────────
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const files = [
    ...NEW_INSTRUMENTS.map((r) => [`content/audio_instruments/${r.id}.json`, r]),
    ...songs.map((s) => [`content/audio_songs/${s.id}.json`, s]),
  ];
  let stale = 0;
  for (const [rel, row] of files) {
    const p = path.join(ROOT, rel), want = canonicalJson(row);
    if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === want) continue;
    stale++;
    if (CHECK) console.error(`✗ ${rel} is behind scripts/content/build-hard-landing-score.mjs`);
    else { fs.writeFileSync(p, want, 'utf8'); console.log(`  wrote ${rel}`); }
  }
  if (CHECK && stale) process.exit(1);
  for (const s of songs) {
    const rows = s.channels[0].length, sec = (n) => (n * 15 / s.tempo).toFixed(1);
    console.log(`✓ ${s.name}: ${s.channels.length} channels, ${s.channels.reduce((n, c) => n + c.filter(Boolean).length, 0)} notes, ${sec(rows)} s${s.loop_start ? `, then loops ${sec(rows - s.loop_start)} s` : ', loops whole'}`);
  }
}
