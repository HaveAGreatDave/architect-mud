// A MODEM DIALLING OUT, AS ITS SPEAKER PLAYED IT (the city net, plugins/citynet).
//
// The whole call is built sample by sample from the real signals, then played once through SIREN's
// sfx bus (AudioEngine.engineNodes), so the game's volume and mix apply. Three standards, picked by
// the board's speed:
//
//   bell103  300 baud. Answer tone 2225 Hz, then both FSK carriers: answer 2025/2225, originate 1070/1270.
//   v22bis   2400 baud. ANS 2100 Hz, the answerer's unscrambled ones on its 2400 Hz carrier, then both
//            carriers scrambled (the hiss), 1200 Hz for the caller and 2400 Hz for the answerer.
//   v34      33600. ANSam (2100 Hz, 15 Hz AM, a phase reversal every 450 ms), V.8 CM and JM on the two
//            V.21 channels, INFO0 bongs at 600 bit/s, line probing (the comb of 150 Hz tones), and the
//            long scrambled training hiss.
//
// Every call starts the same way: the relay clicks, dial tone (350 + 440 Hz), the number in DTMF at the
// Hayes default (95 ms a digit, 95 ms between, S11), a silence while the exchange connects, the ringback
// (440 + 480 Hz, two seconds), and the far modem picking up. It waits the V.25 billing delay (two
// seconds of nothing) before it answers. The speaker goes off when the carrier is up (ATM1), so you
// hear the handshake and then silence.
//
// What comes out sounds like a phone line through a small speaker: band-limited to 300-3400 Hz, a
// little line hiss, and a little drive. The timings are the standards' own, so nothing here is rushed.
// `buildCall` is pure (no Web Audio) so a gate can measure what it makes.

const TAU = Math.PI * 2;

const DTMF = {
  1: [697, 1209], 2: [697, 1336], 3: [697, 1477], 4: [770, 1209], 5: [770, 1336], 6: [770, 1477],
  7: [852, 1209], 8: [852, 1336], 9: [852, 1477], 0: [941, 1336], '*': [941, 1209], '#': [941, 1477],
};

export const standardFor = (baud) => (baud <= 300 ? 'bell103' : baud <= 2400 ? 'v22bis' : 'v34');

// A seeded generator, so the same call makes the same noise and a gate can repeat it.
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296); };
}

// ── The writer: everything is added into one buffer at a time ────────────────
function writer(sr, seconds) {
  const out = new Float32Array(Math.ceil(sr * seconds));
  const at = (t) => Math.round(t * sr);
  // a short fade at each end, so no tone starts with a click it never had
  const env = (i, n, ramp) => Math.min(1, i / ramp, (n - i) / ramp);
  return {
    out, sr,
    tones(t0, dur, freqs, amp, ramp = 0.004) {
      const a = at(t0), n = at(dur), r = Math.max(1, at(ramp));
      for (let i = 0; i < n && a + i < out.length; i++) {
        let v = 0; const t = i / sr;
        for (const f of freqs) v += Math.sin(TAU * f * t);
        out[a + i] += v * amp * env(i, n, r);
      }
    },
    // Frequency-shift keying: bits at `rate`, `mark` for 1 and `space` for 0, the phase kept
    // continuous across a change, as a real FSK modem keeps it.
    fsk(t0, bits, rate, mark, space, amp) {
      const a = at(t0), per = sr / rate, n = Math.round(bits.length * per), r = at(0.004);
      let ph = 0;
      for (let i = 0; i < n && a + i < out.length; i++) {
        const f = bits[Math.min(bits.length - 1, Math.floor(i / per))] ? mark : space;
        ph += TAU * f / sr;
        out[a + i] += Math.sin(ph) * amp * env(i, n, r);
      }
    },
    // Phase-shift keying on a carrier: a symbol every 1/rate s, its phase from `phases`, the change
    // eased over a fifth of a symbol so it isn't a hard click. Random phases sound like the hiss;
    // a fixed pattern sounds like a buzzing tone.
    psk(t0, dur, carrier, rate, phases, amp) {
      const a = at(t0), n = at(dur), per = sr / rate, r = at(0.004), ease = per * 0.2;
      let last = phases(0), cur = last, k = 0;
      for (let i = 0; i < n && a + i < out.length; i++) {
        const sym = Math.floor(i / per);
        if (sym !== k) { k = sym; last = cur; cur = phases(sym); }
        const into = i - sym * per;
        const p = into < ease ? last + (cur - last) * (into / ease) : cur;
        out[a + i] += Math.sin(TAU * carrier * (i / sr) + p) * amp * env(i, n, r);
      }
    },
    noise(t0, dur, amp, rand) {
      const a = at(t0), n = at(dur);
      for (let i = 0; i < n && a + i < out.length; i++) out[a + i] += (rand() * 2 - 1) * amp;
    },
    // the relay closing: a short damped knock
    click(t0, amp) {
      const a = at(t0);
      for (let i = 0; i < at(0.025) && a + i < out.length; i++) {
        const t = i / sr;
        out[a + i] += Math.sin(TAU * 180 * t) * Math.exp(-t * 260) * amp + Math.sin(TAU * 1100 * t) * Math.exp(-t * 900) * amp * 0.5;
      }
    },
  };
}

// V.21 bits: CM and JM are ten ones of sync and then octets framed start-0 / stop-1, repeated.
function v8Bits(octets, repeats) {
  const bits = [];
  for (let r = 0; r < repeats; r++) {
    for (let i = 0; i < 10; i++) bits.push(1);
    for (const o of octets) { bits.push(0); for (let b = 0; b < 8; b++) bits.push((o >> b) & 1); bits.push(1); }
  }
  return bits;
}

// ── The call ─────────────────────────────────────────────────────────────────
// Returns { samples, sampleRate, duration, events: [{ t, say }] }. `events` are the moments the
// screen changes: the modem's result codes appear when the speaker would have told you.
export function buildCall({ number = '5550134', baud = 2400, busy = false, sampleRate = 22050, seed = 7 } = {}) {
  const std = standardFor(baud);
  const rand = rng(seed);
  const sr = sampleRate;
  const w = writer(sr, 40);
  const events = [];
  let t = 0.15;

  // off hook
  w.click(t, 0.5); t += 0.12;
  // dial tone, until the modem is sure of it
  w.tones(t, 1.6, [350, 440], 0.16); t += 1.6 + 0.05;
  // the number
  for (const d of String(number).replace(/\D/g, '')) {
    w.tones(t, 0.095, DTMF[d], 0.2, 0.002);
    t += 0.19;
  }
  // the exchange thinking about it
  t += 1.9;
  if (busy) {
    // the busy signal: 480 + 620 Hz, half a second on, half off, until the modem gives up
    for (let i = 0; i < 6; i++) { w.tones(t, 0.5, [480, 620], 0.17); t += 1.0; }
    events.push({ t, say: 'BUSY' });
    w.click(t, 0.4);
    return finish(w, t + 0.4, events, rand);
  }
  // ringback: one ring and most of the gap after it
  w.tones(t, 2.0, [440, 480], 0.16); events.push({ t: t + 0.3, say: 'RINGING' }); t += 2.0 + 1.4;
  // the far end picks up, then the billing delay
  w.click(t, 0.25); t += 2.0;

  if (std === 'bell103') {
    w.tones(t, 1.4, [2225], 0.2); t += 1.4;
    // the caller's mark tone joins the answerer's; a moment of both, then the speaker goes off
    w.tones(t, 0.8, [2225], 0.2); w.tones(t + 0.25, 0.55, [1270], 0.2); t += 0.8;
  } else if (std === 'v22bis') {
    w.tones(t, 3.3, [2100], 0.2); t += 3.3 + 0.075;
    // the answerer's unscrambled ones (USB1): dibit 11 every symbol, a half turn of phase each time,
    // so the 2400 Hz carrier splits into a buzzing pair 300 Hz either side
    let ph = 0;
    w.psk(t, 0.62, 2400, 600, () => (ph += Math.PI), 0.17); t += 0.62;
    // the caller's S1, then both scrambled at 600 symbols a second, at 1200 bits and then 2400
    w.psk(t, 0.1, 1200, 600, (k) => (k % 2 ? Math.PI : 0), 0.15);
    w.psk(t, 0.1, 2400, 600, () => (ph += Math.PI), 0.13); t += 0.1;
    const q = () => Math.floor(rand() * 4) * Math.PI / 2;
    w.psk(t, 1.35, 1200, 600, q, 0.14);
    w.psk(t + 0.1, 1.25, 2400, 600, q, 0.14); t += 1.35;
  } else {
    // ANSam: 2100 Hz, amplitude moved 20% at 15 Hz, the phase turned over every 450 ms
    {
      const a = Math.round(t * sr), n = Math.round(2.6 * sr);
      for (let i = 0; i < n; i++) {
        const tt = i / sr, flip = Math.floor(tt / 0.45) % 2 ? Math.PI : 0;
        w.out[a + i] += Math.sin(TAU * 2100 * tt + flip) * (1 + 0.2 * Math.sin(TAU * 15 * tt)) * 0.16 * Math.min(1, i / 80, (n - i) / 80);
      }
    }
    // CM from the caller on V.21's low channel, over the ANSam's last stretch
    const cm = v8Bits([0xe0, 0xc1, 0x05, 0x94, 0x0a], 5);
    w.fsk(t + 1.5, cm, 300, 980, 1180, 0.15);
    t += 2.6;
    // JM back on the high channel, the CM still going under it
    w.fsk(t, v8Bits([0xe0, 0xc1, 0x05, 0x94, 0x0a], 3), 300, 1650, 1850, 0.15);
    t += v8Bits([0xe0, 0xc1, 0x05, 0x94, 0x0a], 3).length / 300 + 0.1;
    // INFO0: the bongs, a short DPSK burst at 600 bit/s from each side
    const r2 = () => (rand() < 0.5 ? 0 : Math.PI);
    w.psk(t, 0.09, 2400, 600, r2, 0.17); t += 0.25;
    w.psk(t, 0.09, 1200, 600, r2, 0.17); t += 0.3;
    // Tone B and A with their phase reversals, then line probing: L1 and L2, a comb of 150 Hz tones
    w.psk(t, 0.18, 1200, 600, (k) => (k === 60 ? Math.PI : 0), 0.15);
    w.psk(t, 0.18, 2400, 600, (k) => (k === 60 ? Math.PI : 0), 0.12); t += 0.22;
    const comb = []; for (let f = 150; f <= 3750; f += 150) if (![900, 1200, 1800, 2400].includes(f)) comb.push(f);
    w.tones(t, 0.16, comb, 0.03, 0.003); t += 0.16;
    w.tones(t, 0.55, comb, 0.027, 0.003); t += 0.6;
    w.psk(t, 0.12, 1200, 600, () => 0, 0.13); t += 0.2;
    // primary channel training: the long scrambled hiss, the answerer first, then both
    const q = () => Math.floor(rand() * 4) * Math.PI / 2;
    w.psk(t, 1.1, 1800, 3200, q, 0.17); t += 1.1;
    w.psk(t, 0.9, 1800, 3200, q, 0.1);
    w.psk(t, 0.9, 1920, 3000, q, 0.1); t += 0.9;
    w.psk(t, 0.6, 1800, 3200, q, 0.15); t += 0.6;
  }
  // carrier up: the speaker goes quiet
  events.push({ t: t + 0.6, say: `CONNECT ${baud}` });
  return finish(w, t + 0.6, events, rand);
}

// Put it on a phone line and through a little speaker, and trim to length.
function finish(w, end, events, rand) {
  const { sr } = w;
  const n = Math.min(w.out.length, Math.ceil(end * sr));
  const x = w.out.subarray(0, n);
  // line hiss, under everything while the speaker's on
  for (let i = 0; i < n; i++) x[i] += (rand() * 2 - 1) * 0.004;
  // 300-3400 Hz: two first-order high-passes and two low-passes
  const hp = (fc) => { const a = 1 / (1 + TAU * fc / sr); let px = 0, py = 0; for (let i = 0; i < n; i++) { const y = a * (py + x[i] - px); px = x[i]; x[i] = py = y; } };
  const lp = (fc) => { const a = (TAU * fc / sr) / (1 + TAU * fc / sr); let y = 0; for (let i = 0; i < n; i++) { y += a * (x[i] - y); x[i] = y; } };
  hp(300); hp(300); lp(3400); lp(3400);
  // a small speaker pushed a little
  let peak = 0;
  for (let i = 0; i < n; i++) { x[i] = Math.tanh(x[i] * 2.2); peak = Math.max(peak, Math.abs(x[i])); }
  if (peak > 0) for (let i = 0; i < n; i++) x[i] *= 0.7 / peak;
  return { samples: x, sampleRate: sr, duration: n / sr, events };
}

// The click of a modem hanging up, for the end of a call.
export function buildHangup({ sampleRate = 22050 } = {}) {
  const w = writer(sampleRate, 0.3);
  w.click(0.02, 0.5);
  return finish(w, 0.25, [], rng(3));
}

// Play a built call through SIREN's sfx bus (or straight out, when the engine isn't up).
// Returns { stop() }.
export function playCall(call, { level = 0.5 } = {}) {
  const eng = globalThis.AudioEngine?.engineNodes?.('sfx');
  let ctx = eng?.ctx, dest = eng?.bus, own = false;
  if (!ctx) {
    try { ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)(); dest = ctx.destination; own = true; }
    catch { return { stop() {} }; }
  }
  const buf = ctx.createBuffer(1, call.samples.length, call.sampleRate);
  buf.copyToChannel(call.samples, 0);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const g = ctx.createGain(); g.gain.value = level;
  src.connect(g).connect(dest);
  src.start();
  src.onended = () => { g.disconnect(); if (own) ctx.close(); };
  return { stop() { try { src.stop(); } catch { /* already ended */ } } };
}
