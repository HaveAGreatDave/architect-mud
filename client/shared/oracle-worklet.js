/**
 * ORACLE's sample-level back end: an LF glottal source and a Klatt-style cascade, per sample.
 *
 * Loaded by audio-engine.js (loadOracleWorklet) into an AudioContext as an AudioWorklet
 * module, from beside that file. It is not a page script. The default back end: the node
 * graph speaks until this module loads, wherever it can't, and for `backend: 'graph'`
 * (the Voice Lab toggle). The text,
 * phoneme, accent and prosody stages are the same for both, and so is every target they
 * schedule. speak() records those targets into parameter tracks, one frame per FRAME
 * seconds, and posts them here. Nothing here knows a phoneme.
 *
 * Two of the voice's synthiness settings reach this file as line constants: `natural`
 * scales the per-cycle shimmer and open-quotient effort (the engine has already scaled
 * the tracks), and `buzz` mixes a band-limited impulse train into the pulse.
 *
 * What the node graph can't do, and this does:
 *   - a glottal pulse built per CYCLE (the Liljencrants-Fant model), so open quotient,
 *     return phase (spectral tilt), jitter and shimmer change from one period to the next
 *     instead of being one PeriodicWave for the whole line plus LFOs;
 *   - a CASCADE of resonators for the voiced path (and aspiration), as in a real tube, so
 *     formant levels fall out of where the formants are rather than being told;
 *   - a parallel branch for frication and bursts, which bypass the tract as before;
 *   - a nasal pole-zero pair, where the graph has a peaking filter with negative gain.
 *
 * Track layout: Float32Array of frames * NP, NP values per frame, in TRACK order below
 * (audio-engine.js holds the same list). Values are linearly interpolated between frames.
 */
const TRACK = ['f0', 'jitA', 'jitB', 'av', 'ah', 'af', 'f1', 'f2', 'f3', 'f4', 'q1', 'q2', 'q3', 'q4',
  'nf', 'nq', 'nzf', 'nzdb', 'tilt', 'closure', 'rd', 'creak', 'fb', 'ff'];
const NP = TRACK.length;
const IX = Object.fromEntries(TRACK.map((k, i) => [k, i]));
// Smooth random wander, ~9 Hz and ~3 Hz octaves, peak about 1. ⚠ Duplicated in
// audio-engine.js (flutterAt).
function flutterAt(t, salt) {
  const knot = (i) => {
    let h = Math.imul((i | 0) ^ salt, 0x2c1b3c6d); h ^= h >>> 15; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
    return (h >>> 0) / 2147483648 - 1;
  };
  const oct = (x) => { const i = Math.floor(x), u = (1 - Math.cos(Math.PI * (x - i))) / 2; return knot(i) * (1 - u) + knot(i + 1) * u; };
  return 0.65 * oct(t * 9) + 0.45 * oct(t * 3.1 + 517);
}
const TAU = Math.PI * 2;

// Klatt's second-order resonator: y = a*x + b*y1 + c*y2, unity gain at DC.
class Reson {
  constructor() { this.a = 1; this.b = 0; this.c = 0; this.y1 = 0; this.y2 = 0; }
  set(f, bw, T) {
    const r = Math.exp(-Math.PI * bw * T);
    this.c = -r * r;
    this.b = 2 * r * Math.cos(TAU * f * T);
    this.a = 1 - this.b - this.c;
  }
  run(x) {
    const y = this.a * x + this.b * this.y1 + this.c * this.y2;
    this.y2 = this.y1; this.y1 = y;
    return y;
  }
}
// The antiresonator: the resonator's inverse, an FIR zero pair, unity gain at DC.
class AntiReson {
  constructor() { this.a = 1; this.b = 0; this.c = 0; this.x1 = 0; this.x2 = 0; }
  set(f, bw, T) {
    const r = Math.exp(-Math.PI * bw * T);
    const c = -r * r, b = 2 * r * Math.cos(TAU * f * T), a = 1 - b - c;
    this.a = 1 / a; this.b = -b / a; this.c = -c / a;
  }
  run(x) {
    const y = this.a * x + this.b * this.x1 + this.c * this.x2;
    this.x2 = this.x1; this.x1 = x;
    return y;
  }
}

// A shelving biquad (RBJ cookbook, slope 1): `high` lifts above f, else below it.
class Shelf {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0; }
  set(f, db, high, sr) {
    const A = Math.pow(10, db / 40), w = TAU * f / sr, cw = Math.cos(w), al = Math.sin(w) / Math.SQRT2, sa = 2 * Math.sqrt(A) * al;
    const s = high ? 1 : -1;
    const a0 = (A + 1) - s * (A - 1) * cw + sa;
    this.b0 = A * ((A + 1) + s * (A - 1) * cw + sa) / a0;
    this.b1 = -2 * s * A * ((A - 1) + s * (A + 1) * cw) / a0;
    this.b2 = A * ((A + 1) + s * (A - 1) * cw - sa) / a0;
    this.a1 = 2 * s * ((A - 1) - s * (A + 1) * cw) / a0;
    this.a2 = ((A + 1) - s * (A - 1) * cw - sa) / a0;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

// ── The LF pulse ─────────────────────────────────────────────────────────────
// Flow DERIVATIVE over one period, normalised to T0 = 1:
//   open    0..te   E0 * e^(alpha t) * sin(pi t / tp)
//   return  te..1   -(1 / (eps ta)) * (e^(-eps (t-te)) - e^(-eps (1-te)))
// The negative peak at te is the closure, normalised to -1. eps makes the return phase
// meet zero at the period's end; alpha makes the whole period integrate to zero (no net
// flow change per cycle). Both are solved per cycle, which is a few dozen exp() calls a
// period: nothing, at a voice's 80-300 periods a second.
function lfSolve(te, tp, ta) {
  const D = 1 - te;
  let eps = 1 / ta;
  for (let i = 0; i < 12; i++) {             // Newton on eps*ta - 1 + e^(-eps D) = 0
    const e = Math.exp(-eps * D);
    const f = eps * ta - 1 + e, df = ta - D * e;
    const n = eps - f / df;
    if (!(n > 0) || !Number.isFinite(n)) break;
    if (Math.abs(n - eps) < 1e-6 * eps) { eps = n; break; }
    eps = n;
  }
  const eD = Math.exp(-eps * D);
  // area of the return phase (Ee = 1)
  const ret = -(1 / (eps * ta)) * ((1 - eD) / eps - D * eD);
  const wg = Math.PI / tp, swe = Math.sin(wg * te), cwe = Math.cos(wg * te);
  const open = (alpha) => {
    const ea = Math.exp(alpha * te);
    const E0 = -1 / (ea * swe);
    return E0 * (ea * (alpha * swe - wg * cwe) + wg) / (alpha * alpha + wg * wg);
  };
  // The open-phase area falls as alpha rises; bisect for open + ret = 0.
  let lo = -40, hi = 120;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (open(m) + ret > 0) lo = m; else hi = m;
  }
  const alpha = (lo + hi) / 2;
  const E0 = -1 / (Math.exp(alpha * te) * swe);
  // The pulse is continuous, but its slope jumps at two corners: at closure (te), from the
  // open phase's fall to the return phase's rise, and at the period's start, from the end of
  // the return phase to the start of the next opening. Sampled as is, those corners alias
  // (13-18 dB over a band-limited pulse at 4-8 kHz, worst pressed). The jumps, per unit of
  // phase, for lfSample's correction.
  const dTe = 1 / ta + alpha + wg * cwe / swe;
  const d0 = E0 * wg - eD / ta;
  return { te, tp, ta, eps, eD, alpha, wg, E0, dTe, d0 };
}
function lfAt(p, x) {
  if (x < p.te) return p.E0 * Math.exp(p.alpha * x) * Math.sin(p.wg * x);
  return -(1 / (p.eps * p.ta)) * (Math.exp(-p.eps * (x - p.te)) - p.eD);
}
// The pulse at phase x with its two slope corners band-limited (polyBLAMP, Esqueda,
// Välimäki & Bilbao 2016): within a sample of a corner, the difference between a rounded
// and a sharp corner, (1 - |t|)^3 / 6 per unit of slope jump per sample, t the distance in
// samples. `dp` is the phase one sample moves.
function lfSample(p, x, dp) {
  let v = lfAt(p, x);
  const a = (x - p.te) / dp;
  if (a > -1 && a < 1) { const u = 1 - Math.abs(a); v += p.dTe * dp * u * u * u / 6; }
  const b = Math.min(x, 1 - x) / dp;
  if (b < 1) { const u = 1 - b; v += p.d0 * dp * u * u * u / 6; }
  return v;
}

// Fant (1995): the LF timing from Rd, one voice-quality number (0.3 pressed, 1 modal,
// 2.7 breathy), as fractions of a period: te the closure, tp the flow peak, ra the return
// phase. ⚠ The same relations are lfFromRd in audio-engine.js.
function lfFromRd(rd) {
  const ra = (-1 + 4.8 * rd) / 100, rk = (22.4 + 11.8 * rd) / 100;
  const rg = rk / (4 * (0.11 * rd / (0.5 + 1.2 * rk) - ra));
  const tp = 1 / (2 * rg);
  return { te: tp * (1 + rk), tp, ra };
}

// A band-limited impulse train (BLIT) at phase x of a period, M harmonics, its DC taken
// out: sum over k = 1..M of 2 cos(2 pi k x), over 2M + 1, in closed form.
function blit(x, M) {
  const n = 2 * M + 1, s = Math.sin(Math.PI * x);
  const d = Math.abs(s) < 1e-7 ? 1 : Math.sin(n * Math.PI * x) / (n * s);
  return d - 1 / n;
}

// A bandpass with 0 dB at its centre (the RBJ form Web Audio's BiquadFilter uses), for
// the frication branch: a Klatt resonator passes DC, and frication through one would
// carry every low rumble the noise has.
class BandPass {
  constructor() { this.b0 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0; }
  set(f, q, T) {
    const w = TAU * f * T, al = Math.sin(w) / (2 * q), a0 = 1 + al;
    this.b0 = al / a0; this.b2 = -al / a0; this.a1 = -2 * Math.cos(w) / a0; this.a2 = (1 - al) / a0;
  }
  run(x) {
    const y = this.b0 * x + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

// The RBJ highpass, for the frication's flat path (Klatt's bypass): noise with no peak,
// and no rumble under it. Q is linear here; the engine's graph gives Web Audio dB.
class HighPass {
  constructor() { this.b0 = 0; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0; }
  set(f, q, T) {
    const w = TAU * f * T, al = Math.sin(w) / (2 * q), cw = Math.cos(w), a0 = 1 + al;
    this.b0 = (1 + cw) / 2 / a0; this.b1 = -(1 + cw) / a0; this.b2 = this.b0;
    this.a1 = -2 * cw / a0; this.a2 = (1 - al) / a0;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

// Pink noise, Paul Kellett's filter, the same colour as speechNoise() in the engine.
class Pink {
  constructor(seed) { this.s = seed >>> 0 || 1; this.b = new Float64Array(7); }
  white() {
    let x = this.s; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.s = x >>> 0;
    return (this.s / 4294967296) * 2 - 1;
  }
  next() {
    const w = this.white(), b = this.b;
    b[0] = 0.99886 * b[0] + w * 0.0555179; b[1] = 0.99332 * b[1] + w * 0.0750759;
    b[2] = 0.96900 * b[2] + w * 0.1538520; b[3] = 0.86650 * b[3] + w * 0.3104856;
    b[4] = 0.55000 * b[4] + w * 0.5329522; b[5] = -0.7616 * b[5] - w * 0.0168980;
    const y = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362;
    b[6] = w * 0.115926;
    return y * 0.16;    // RMS near 0.5, as the engine's buffer is normalised
  }
}

class OracleVoice extends AudioWorkletProcessor {
  // Patch points for mod sources (buildMods in audio-engine.js), both in cents. `detune`
  // moves the pitch, read once a period; `formant` moves F1 to F5 together, read with the
  // coefficients. At 0 they change nothing.
  static get parameterDescriptors() {
    return [
      { name: 'detune', defaultValue: 0, minValue: -4800, maxValue: 4800, automationRate: 'a-rate' },
      { name: 'formant', defaultValue: 0, minValue: -2400, maxValue: 2400, automationRate: 'a-rate' },
    ];
  }
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.tracks = null; this.frames = 0; this.frame = 0.005; this.t0 = 0;
    this.k = {};       // per-line constants (see speak() in the engine)
    this.T = 1 / sampleRate;
    this.ph = 0; this.period = 0; this.lf = null; this.amp = 1;
    this.cyc = 0;
    this.noise = new Pink(o.seed || 12345);
    this.rand = new Pink((o.seed || 12345) ^ 0x9e3779b9);
    this.salt = (o.seed || 12345) | 0;
    this.R = [0, 1, 2, 3, 4].map(() => new Reson());       // cascade F1-F5
    this.np = new Reson(); this.nz = new AntiReson();      // the nasal pair
    this.tp = [new Reson(), new Reson()]; this.tz = [new AntiReson(), new AntiReson()];   // the tracheal pairs
    this.fb1 = new BandPass(); this.fb2 = new BandPass();  // the frication band, twice
    this.fhp = new HighPass();                             // and its flat path
    this.lpf = 0; this.done = false; this.stopped = false; this.tilt = 0;
    this.emph = 0; this.emphNorm = 1; this.px = 0;
    this.rms = 0; this.n = 0; this.rd = 1;
    // The higher-pole correction: the cascade stops at F5, a throat has more above it, so
    // the voiced path gets a shelf up from `hpcHz` (and a little chest under `lowHz`).
    this.hpc = new Shelf(); this.low = new Shelf(); this.hpcOn = false;
    // The breath on the voice: above ~5 kHz a person's vowel is mostly air, pulsed with the
    // folds. The cascade has nothing there, so noise over `hbHz` rides on voicing at `hbK`.
    this.hb1 = new HighPass(); this.hb2 = new HighPass();
    // MIXED EXCITATION (MELP: McCree & Barnwell 1995): above `aperHz` a share `aper` of the
    // pulse's power is swapped for noise of the same level, pulsed with the glottal flow, so
    // the voice is as bright as before but no longer a clean comb from 1 to 4 kHz, where a
    // person's vowel holds 6 to 9 dB less periodicity than the pulse alone gives.
    this.ahp = new HighPass(); this.nhp = new HighPass();
    this.anoise = new Pink(((o.seed || 12345) ^ 0x5bd1e995) >>> 0);
    this.eg = 0; this.en = 0; this.rmsA = 1 - Math.exp(-1 / (0.02 * sampleRate));
    // PULSE DISPERSION (MELP's second fix for buzz, McCree and Barnwell 1995): `disp`
    // first-order allpass sections at `dispA` on the pulse, which delay its upper harmonics
    // against its lower ones and so spread each pulse through the period. The spectrum stays
    // as it was; the spike doesn't. David's vowels measured 1.3 dB less peaky than the voice's
    // (tools/voice-fit/measure-crest.mjs).
    this.apx = new Float64Array(8); this.apy = new Float64Array(8);
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'line') {
        // The engine sends its track names. A list that drifted out of step with TRACK would
        // shift every control by one, which is noise rather than an error, so say no.
        if (Array.isArray(d.names) && d.names.join() !== TRACK.join()) {
          this.stopped = true;
          this.port.postMessage({ type: 'error', error: 'track list mismatch: engine ' + d.names.join() + ' / worklet ' + TRACK.join() });
          return;
        }
        this.tracks = d.tracks; this.frames = d.frames; this.frame = d.frame; this.t0 = d.t0;
        this.k = d.k || {};
        this.k.ra0 = lfFromRd(Math.max(0.3, Math.min(2.7, +this.k.rd0 || 1))).ra;
        this.emph = Math.max(0, Math.min(0.97, +this.k.emph || 0));
        const w = TAU * 500 / sampleRate;
        this.emphNorm = 1 / Math.hypot(1 - this.emph * Math.cos(w), this.emph * Math.sin(w));
        this.fhp.set(+this.k.flatHz || 2500, +this.k.flatQ || 0.7, this.T);
        this.hpcOn = (+this.k.hpcDb || 0) !== 0 || (+this.k.lowDb || 0) !== 0;
        this.hpc.set(+this.k.hpcHz || 3200, +this.k.hpcDb || 0, true, sampleRate);
        this.low.set(+this.k.lowHz || 200, +this.k.lowDb || 0, false, sampleRate);
        this.hb1.set(+this.k.hbHz || 4500, 0.7, this.T); this.hb2.set(+this.k.hbHz || 4500, 0.7, this.T);
        this.ahp.set(+this.k.aperHz || 1000, 0.7, this.T); this.nhp.set(+this.k.aperHz || 1000, 0.7, this.T);
        // coefficients every `coefEvery` samples, a power of two (16 unless a test asks)
        this.coefMask = Math.max(1, 2 ** Math.round(Math.log2(+this.k.coefEvery || 16))) - 1;
      } else if (d.type === 'stop') this.stopped = true;
    };
  }

  // Track value at line time `lt`, linearly between frames.
  at(i, lt) {
    const tr = this.tracks, fx = lt / this.frame;
    let f = Math.floor(fx);
    if (f < 0) return tr[i];
    if (f >= this.frames - 1) return tr[(this.frames - 1) * NP + i];
    const u = fx - f;
    return tr[f * NP + i] * (1 - u) + tr[(f + 1) * NP + i] * u;
  }

  // A new glottal period starts: draw its length, its amplitude and its shape.
  cycle(lt) {
    const k = this.k;
    let f0 = this.at(IX.f0, lt);
    // jitA is the depth of the slow random flutter, jitB the drawn vowel's 6.3 Hz waver
    // (a deliberate gesture, zero otherwise), sampled once per period ...
    const jA = this.at(IX.jitA, lt), jB = this.at(IX.jitB, lt);
    f0 += jA * flutterAt(lt, this.salt) + jB * Math.sin(TAU * 6.3 * lt);
    // ... and growl as a sub-period FM on the source, as the graph wires it.
    if (k.growl > 0) f0 += k.f0 * k.growl * Math.sin(TAU * k.f0 * k.growlRatio * lt);
    if (k.growl2 > 0) f0 += k.f0 * k.growl2 * Math.sin(TAU * k.f0 * k.growl2Ratio * lt);
    // PER-CYCLE JITTER: the aperiodic half the LFOs can't give. Scaled by how much jitter
    // the line has asked for at this moment, so a creak's end gets rougher on its own.
    const jf = Math.min(0.25, (Math.abs(jA) + Math.abs(jB)) / Math.max(30, f0));
    f0 *= 1 + this.rand.white() * jf * k.cycJitter;
    // CREAK. The engine asks for it over the last syllable of a statement (`creak`, already
    // scaled by `natural`); it comes only as far as F0 has really dropped below the voice's
    // own, since fry is what a voice does when it runs out of pitch. Periods go irregular,
    // and alternate long and short, strong and weak: diplophonia, pairs of cycles.
    const low = Math.max(0, Math.min(1, (k.f0 - f0) / (0.25 * k.f0)));
    const cr = Math.max(0, Math.min(1, this.at(IX.creak, lt))) * low;
    const odd = (this.cyc & 1) === 1;
    if (cr > 0) f0 *= (1 + this.rand.white() * k.creakJit * cr) * (odd ? 1 - k.creakAlt * cr : 1 + k.creakAlt * cr);
    if (this.det) f0 *= Math.pow(2, this.det / 1200);
    f0 = Math.max(40, Math.min(900, f0));
    this.period = 1 / f0;
    // PER-CYCLE SHIMMER: amplitude drawn per period, larger as jitter grows. The engine
    // has already scaled the jitter tracks by the voice's `natural`; the shimmer floor
    // and the effort below scale here, so at natural 0 every period is the same pulse.
    const nat = k.natural ?? 1;
    this.amp = 1 + this.rand.white() * (k.shimmer * nat + jf * 2);
    if (cr > 0 && odd) this.amp *= 1 - k.creakDip * cr;
    // VOICE QUALITY per cycle, as Rd (see `tense` in the engine): the syllable's tension
    // from the track, laxer with breath (it holds the folds apart), pressed by creak, and
    // a little unsteady. Rd sets the open quotient and where the flow peaks.
    const ah = this.at(IX.ah, lt);
    let rd = this.at(IX.rd, lt) * (1 + (k.rdBreath * ah + this.rand.white() * 0.02) * nat) * (1 - k.creakPress * cr);
    rd = Math.max(0.3, Math.min(2.7, rd));
    this.rd = rd;
    const L = lfFromRd(rd);
    // RETURN PHASE = spectral tilt. The graph's tilt lowpass corner becomes Ta = 1/(2 pi Fa),
    // as a fraction of this period, never shorter than a sample; that is the brightness
    // the cascade was levelled against. Rd moves it from there by Fant's own Ra, relative
    // to the voice's base: pressed is a sharper closure and brighter, lax a softer one.
    const tilt = this.at(IX.tilt, lt);
    const ta0 = Math.max(this.T, 1 / (TAU * Math.max(300, tilt))) * f0;
    // (Fant's own Ra, about 15 times longer at Rd 1, was tried on 2026-11-28 and measured
    // worse on the spectrum and on periodicity by band: tools/voice-fit/fit-timbre.mjs.)
    const ta = Math.min(0.2, ta0 * L.ra / k.ra0);
    const te = Math.max(0.3, Math.min(L.te, 0.97 - ta));
    this.lf = lfSolve(te, te * L.tp / L.te, Math.max(ta, 1e-4));
    // BUZZ: the impulse train this period, to the graph's 48 harmonics (or Nyquist),
    // matched to this pulse's RMS so the mix changes the tone and not the level.
    if (k.buzz > 0) {
      this.bM = Math.max(1, Math.min(48, Math.floor(0.45 * sampleRate / f0)));
      let e = 0;
      for (let i = 0; i < 64; i++) { const v = lfAt(this.lf, (i + 0.5) / 64); e += v * v; }
      // blit() is M cosines of amplitude 2 over 2M+1, so its RMS is sqrt(2M) / (2M+1)
      this.bK = Math.sqrt(e / 64) * (2 * this.bM + 1) / Math.sqrt(2 * this.bM);
    }
    this.cyc++;
  }

  // How far the glottis stands open at this point of the period, 0 shut to about 1 at a
  // modal voice's peak: a smooth rise to the flow peak and fall to closure. Lax folds open
  // wider, and above Rd 1 they stop closing fully, so a breathy voice never rings free.
  // Scaled by `natural`.
  openness() {
    const L = this.lf;
    if (!L) return 0;
    const x = this.ph;
    let s = 0;
    if (x < L.tp) s = Math.sin(Math.PI / 2 * x / L.tp) ** 2;
    else if (x < L.te) s = Math.cos(Math.PI / 2 * (x - L.tp) / (L.te - L.tp)) ** 2;
    const leak = 0.4 * Math.max(0, Math.min(1, (this.rd - 1) / 1.7));
    return Math.max(s, leak) * Math.min(1.6, 0.6 + 0.4 * this.rd) * (this.k.natural ?? 1);
  }

  process(inputs, outputs, parameters) {
    const detP = parameters && parameters.detune, fmtP = parameters && parameters.formant;
    const out = outputs[0][0];
    if (this.stopped) return false;
    if (!this.tracks) { out.fill(0); return true; }
    const T = this.T, k = this.k, R = this.R;
    const t0 = this.t0, len = this.frames * this.frame;
    let lt = currentTime - t0;
    if (lt > len + 0.05) {
      if (!this.done) { this.done = true; this.port.postMessage({ type: 'done', rms: Math.sqrt(this.rms / Math.max(1, this.n)), cycles: this.cyc }); }
      return false;
    }
    for (let i = 0; i < out.length; i++, lt += T) {
      if (lt < 0) { out[i] = 0; continue; }
      // Coefficients every 16 samples (a third of a millisecond): far finer than the
      // 5 ms tracks, and an eighth of the trig.
      if (detP) this.det = detP.length > 1 ? detP[i] : detP[0];
      if ((i & this.coefMask) === 0) {
        const fs = k.fshift;
        const fv = fmtP ? (fmtP.length > 1 ? fmtP[i] : fmtP[0]) : 0, fm = fv ? Math.pow(2, fv / 1200) : 1;
        // SOURCE-TRACT INTERACTION. With the glottis open the tract is coupled to the lungs
        // below it: it loses energy there, so F1 damps wider, and F1 rises a little. Both
        // follow the opening through each period, and F1 rings narrow and low in the closed
        // phase. (The bank is updated every 16 samples, which is finer than any open phase
        // a voice has.)
        const gl = this.openness();
        for (let n = 0; n < 4; n++) {
          // F4 is scaled by the voice's `f4K`: the phone tables put it near 3.55 kHz, and a
          // speaker's F4 is his own, fixed by the larynx tube more than the vowel.
          const f = Math.max(60, Math.min(sampleRate * 0.45, this.at(IX.f1 + n, lt) * (n === 3 ? +k.f4K || 1 : 1) * fm));
          const q = Math.max(0.5, this.at(IX.q1 + n, lt));
          // B1 from F1 (`b1A`, `b1B`): a speaker's F1 widens as it rises, about 50 Hz at an
          // F1 of 325 to 110 at 575 for David, where f / q keeps it near 80 for every vowel.
          // ... and B2 from F2 (`b2A`, `b2B`): David's rises from about 95 Hz in the back
          // vowels (F2 near 1000) to 165 in /i/, where the tables gave every vowel 120-145.
          // Too narrow in a front vowel, F2 stands too high and lifts F3 with it; too wide in
          // a back one, its F2 sinks.
          // Both are set at David's tract and scale with a voice's own (`fshift`), so a
          // shorter tract's bands sit at the same width for where its formants are.
          const b0 = n === 0 && k.b1A > 0 ? (k.b1A * fs + (k.b1B || 0) * Math.max(0, f - 325 * fs))
            : n === 1 && k.b2A > 0 ? (k.b2A * fs + (k.b2B || 0) * Math.max(0, f - 1000 * fs))
            : Math.max(30, f / q) * (k.bwF ? k.bwF[n] ?? 1 : 1);
          R[n].set(n === 0 ? f * (1 + k.f1Rise * gl) : f, b0 * k.bwK * (n === 0 ? 1 + k.f1Open * gl : 1), T);
        }
        // F5 is the voice's own too (`f5Hz`, `f5Bw`). Fitted to David it's 4.2 kHz, and with
        // F4 at 0.92 it took the ripple from 2.2 to 6.4 kHz against him from 3.2 to 1.3 dB
        // (tools/voice-fit/fit-piriform.mjs). A piriform zero (Dang & Honda 1997) at 4-5 kHz
        // was tried too and added nothing once these sat right.
        R[4].set(Math.min(sampleRate * 0.45, (+k.f5Hz || 4800) * fs * fm), +k.f5Bw || 400, T);
        const nzf = Math.max(200, this.at(IX.nzf, lt));
        const depth = Math.pow(10, Math.min(0, this.at(IX.nzdb, lt)) / 20);
        // A pole and a zero at one frequency: the notch depth is their bandwidth ratio,
        // so 0 dB is a perfect cancel and -22 dB a deep zero, with no step between.
        this.np.set(nzf, 300, T);
        this.nz.set(nzf, Math.max(15, 300 * depth), T);
        // TRACHEAL COUPLING (KLSYN88; Klatt & Klatt 1990). Through an open glottis the tract
        // couples to the trachea below, which adds its resonances, near 600 and 1550 Hz, each
        // with a zero just above. Closed, or pressed, pole and zero sit on one frequency and
        // cancel. Lax and breathy folds stay apart, so the pairs part and a breathy voice
        // gets the subglottal colour, not just modal voice with noise on it.
        const tc = Math.min(1, gl * Math.max(0, Math.min(1, (this.rd - 0.8) / 1.2)) * (k.trach ?? 1));
        for (let m = 0; m < 2; m++) {
          const tf = (m ? 1550 : 600) * fs;
          this.tp[m].set(tf, m ? 200 : 120, T);
          this.tz[m].set(tf * (1 + 0.14 * tc), (m ? 200 : 120) * (1 + 0.5 * tc), T);
        }
        const nf = Math.max(200, Math.min(sampleRate * 0.45, this.at(IX.nf, lt)));
        const nq = Math.max(0.5, this.at(IX.nq, lt));
        this.fb1.set(nf, nq, T); this.fb2.set(nf, nq, T);
      }
      // The source. A period ends: start the next one.
      if (this.lf === null || this.ph >= 1) {
        if (this.ph >= 1) this.ph -= 1;
        this.cycle(lt);
      }
      let g = lfSample(this.lf, this.ph, T / this.period);
      // (the two sources are nearly uncorrelated, so a plain crossfade sags 3 dB in the
      // middle: divided by the mix's own RMS, it holds the level all the way across)
      if (k.buzz > 0) g = ((1 - k.buzz) * g + k.buzz * blit(this.ph, this.bM) * this.bK) / Math.hypot(1 - k.buzz, k.buzz);
      g *= this.amp;
      const nd = Math.min(8, k.disp | 0);
      if (nd > 0) {
        const a = +k.dispA || 0.5;
        for (let s = 0; s < nd; s++) { const y = -a * g + this.apx[s] + a * this.apy[s]; this.apx[s] = g; this.apy[s] = y; g = y; }
      }
      // The aperiodic share: the pulse's top (g is its low part plus its high part exactly,
      // so `aper` 0 is the plain pulse) turned down by c and noise brought up by s, with
      // c^2 + s^2 = 1 and the noise matched to the top's level over 20 ms. The noise is
      // gated by the flow, strong as the folds part and a quarter while they're shut, or
      // it's heard as a hiss beside the voice rather than in it (Hermes 1991). It follows the
      // period's Rd against the line's own: pressed (an accent, a shout) is clearer, lax (a
      // phrase end, breath) airier, as breathy voices measure (Hillenbrand, Cleveland and
      // Erickson 1994). `natural` 0 and a buzz voice keep the clean comb.
      const rq = Math.max(0.5, Math.min(2, this.rd / Math.max(0.3, +k.rd0 || 1)));
      const ap = Math.min(0.9, (+k.aper || 0) * rq * (k.natural ?? 1) * (1 - (k.buzz || 0)));
      if (ap > 0) {
        const gh = this.ahp.run(g), L = this.lf, ph = this.ph;
        const fl = ph < L.tp ? Math.sin(Math.PI / 2 * ph / L.tp) ** 2 : ph < L.te ? Math.cos(Math.PI / 2 * (ph - L.tp) / (L.te - L.tp)) ** 2 : 0;
        const nh = this.nhp.run(this.anoise.next()) * (0.25 + 0.75 * fl);
        this.eg += (gh * gh - this.eg) * this.rmsA; this.en += (nh * nh - this.en) * this.rmsA;
        g += (Math.sqrt(1 - ap) - 1) * gh + Math.sqrt(ap) * nh * Math.sqrt(this.eg / (this.en + 1e-12));
      }
      this.ph += T / this.period;
      const av = this.at(IX.av, lt), ah = this.at(IX.ah, lt), af = this.at(IX.af, lt);
      const nse = this.noise.next();
      // Aspiration goes INTO the tract, as the graph's aspG does; Klatt modulates it by
      // the glottal opening so breathy voice is noise pulsed at F0, not beside it. Loud
      // in the open phase and down by aspPulse in the closed one, divided by the pulse's
      // own RMS so the depth moves the texture and not the level. `natural` 0 is steady.
      const dp = Math.min(1, k.aspPulse * (k.natural ?? 1)), te = this.lf.te;
      const open = (this.ph < te ? 1 : 1 - dp) / Math.sqrt(te + (1 - te) * (1 - dp) * (1 - dp));
      let x = g * av * k.srcK + nse * ah * k.aspK * (av > 0.05 ? open : 1);
      // Pre-emphasis (see `emph` in the engine's WK): one zero, unity at 500 Hz.
      const xe = (x - this.emph * this.px) * this.emphNorm;
      this.px = x; x = xe;
      // The cascade: nasal pair, then F1 and the rest.
      x = this.nz.run(this.np.run(x));
      for (let m = 0; m < 2; m++) x = this.tz[m].run(this.tp[m].run(x));
      const r1 = R[0].run(x);
      let y = r1;
      for (let n = 1; n < 5; n++) y = R[n].run(y);
      // A CLOSED TRACT radiates only its lowest resonance: the voice bar under /b d g/ and
      // the murmur under /v z/. F1's output alone, crossfaded by the closure track.
      const cl = this.at(IX.closure, lt);
      y = y * (1 - cl) + r1 * cl * k.closureK;
      if (this.hpcOn) y = this.low.run(this.hpc.run(y));
      // The parallel branch: frication and bursts, through a doubled band beside a flat
      // path (the engine's `fb`/`ff` mix, levelled there), then a top cut. Under voicing
      // (/z v ʒ ð/) the noise is pulsed at F0 as aspiration is: the airflow through the
      // constriction rises and falls with the glottis, so the hiss buzzes.
      const fp = av > 0.02 ? Math.min(1, k.fricPulse * (k.natural ?? 1)) : 0;
      const fo = fp > 0 ? (this.ph < te ? 1 : 1 - fp) / Math.sqrt(te + (1 - te) * (1 - fp) * (1 - fp)) : 1;
      const fn = nse * af * fo;
      const fz = (this.fb2.run(this.fb1.run(fn)) * this.at(IX.fb, lt) + this.fhp.run(fn) * this.at(IX.ff, lt)) * k.fricK;
      this.lpf += (fz - this.lpf) * k.lpA;
      let s = y * k.cascK + this.lpf;
      // ... and on the breath of /h/ and aspiration (`hbH` per unit of `ah`), which the
      // cascade can't carry above 5 kHz either.
      if (k.hbK > 0 || k.hbH > 0) s += this.hb2.run(this.hb1.run(nse)) * (av * (k.hbK || 0) * open + ah * (k.hbH || 0));
      out[i] = s;
      this.rms += s * s; this.n++;
    }
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}

registerProcessor('oracle-voice', OracleVoice);
