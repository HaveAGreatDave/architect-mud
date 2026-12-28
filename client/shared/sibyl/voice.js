// voice.js: SIBYL, ORACLE's neural voice (docs/proposals/sibyl.md), in a browser or Node, with no
// library behind it.
//
//   const v = await NeuralVoice.load(arrayBuffer);        // voice.bin, or pack.py's files
//   const x = v.speak(line, 26);                          // Float32Array at v.sr
//   for (const p of v.stream(line, [[26, 0.7], [3, 0.3]])) // the same sound in pieces, { at, audio, last }
//
// `line` is what speak() posts to the worklet ({ tracks, frames, frame }) with the phone trace on
// it ([{ p, at, acc }]), and `effort`, how hard it's said: 0 is the speaker's middle and about 2 a shout
// (effort.py). A speaker is an index, or a blend: [[index, weight], ...]. The arithmetic
// is tools/voice-fit/neural/model.py's, step for step, and check.mjs beside it holds the two
// together. kernel.js does the matrices; the rest is cheap enough to be plain JavaScript.
import { makeKernel } from './kernel.js';

const D = 256, TILE = 32, UP = 768;
// How many frames either side a frame hears: the convolutions of each half added up (model.py).
const ACT = 51, VOC = 27, FADE = 120;
const EFFORT = 3;                    // model.py's EFFORT
// Phones no training speaker used, as the nearest one they did: the Canadian raised vowels, and
// RP's two in a file with no English speakers.
const ALIAS = { AWC: 'AW', AYC: 'AY', OWC: 'OW', EYC: 'EY' }, ALIAS_RP = { ERR: 'ER', OWR: 'OW' };
// Where slide() starts and is all the way in, Hz. From 0 it dragged the attendant's pitch from 89 to 82 Hz; from
// 150 to 400 he was harder to follow (2026-12-23).
const BEND_LO = 300, BEND_HI = 800;
// hush(): where the bottom of a whisper falls away, Hz, and what makes up for frames of noise adding up quieter than frames of voice.
const HUSH_HZ = 350, HUSH_GAIN = 2;
const up8 = (n) => (n + 7) & ~7;

function halfToFloat(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  return s * (e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (1 + f / 1024) * 2 ** (e - 15));
}

// GELU from a table: it runs over a million times a second of speech, and erf is slow.
const GN = 8192, GR = 6, GELU = new Float32Array(GN + 2);
{
  // erf by its series, which is exact enough at double precision inside +-6/sqrt(2)
  const erf = (z) => { if (z < 0) return -erf(-z); if (z > 4.2) return 1; let t = z, s = z; for (let n = 1; n < 120; n++) { t *= -z * z / n; s += t / (2 * n + 1); } return Math.min(1, s * 2 / Math.sqrt(Math.PI)); };
  for (let i = 0; i < GN + 2; i++) { const x = (i / GN) * 2 * GR - GR; GELU[i] = x * 0.5 * (1 + erf(x / Math.SQRT2)); }
}
function gelu(a, at, n) {
  const k = GN / (2 * GR);
  for (let i = at, e = at + n; i < e; i++) {
    const x = a[i];
    if (x >= GR) continue;
    if (x <= -GR) { a[i] = 0; continue; }
    const u = (x + GR) * k, j = u | 0, g = GELU[j];
    a[i] = g + (GELU[j + 1] - g) * (u - j);
  }
}

// A named voice's `mods` (audio-engine.js buildMods) as cents a frame, for the two targets there's a place
// for here: `pitch`, moved before the network hears it, and `formant`, by sliding the spectrum between the
// halves. Sine LFOs and stepped sequences only.
export function bends(mods, T, dt = 0.01) {
  const out = {};
  for (const m of mods || []) for (const { param, amount } of m.to || []) {
    if ((param !== 'pitch' && param !== 'formant') || (m.type !== 'lfo' && m.type !== 'seq')) continue;
    const y = out[param] ||= new Float32Array(T);
    for (let t = 0; t < T; t++) {
      const x = t * dt * m.rate;
      y[t] += amount * (m.type === 'lfo' ? Math.sin(2 * Math.PI * x) : m.steps[Math.floor(x) % m.steps.length]);
    }
  }
  return out;
}

export class NeuralVoice {
  static async load(buf) {
    const v = new NeuralVoice(), hl = new DataView(buf).getUint32(0, true);
    const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    Object.assign(v, { meta, sr: meta.sr, speakers: meta.speakers });
    const base = 4 + hl, T = {};
    for (const [name, t] of Object.entries(meta.tensors)) {
      const n = t.shape.reduce((a, b) => a * b, 1), at = base + t.at;
      let a;
      if (t.kind === 'f32') a = new Float32Array(buf, at, n);
      else if (t.kind === 'f16') { const h = new Uint16Array(buf, at, n); a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = halfToFloat(h[i]); }
      else {
        const [r, c] = t.shape, s = new Float32Array(buf, at, r), b = new Int8Array(buf, at + r * 4, n);
        a = new Float32Array(n);
        for (let i = 0, k = 0; i < r; i++) for (let j = 0; j < c; j++, k++) a[k] = b[k] * s[i];
      }
      T[name] = { a, shape: t.shape };
    }
    // the matrices go into the kernel's memory, eight outputs to a panel; then the tile buffers; then the line
    const mats = Object.entries(T).filter(([k]) => /(inp|up|down|out)\.weight$/.test(k));
    let at = 0;
    const take = (floats) => { const p = at; at += (floats * 4 + 15) & ~15; return p; };
    const M = {};
    for (const [k, { shape: [r, c] }] of mats) M[k.slice(0, -7)] = { p: take(up8(r) * c), nOut: r, nIn: c, stride: up8(r), panels: up8(r) / 8, bias: T[k.replace('weight', 'bias')].a };
    v.in = take(TILE * 1024); v.hid = take(TILE * 1032); v.tmp = take(TILE * 1032);
    v.lineAt = at;
    v.kernel = await makeKernel(at + 4 * 1024 * 1024);
    v.view();
    for (const [k, { a, shape: [r, c] }] of mats) {
      const p = M[k.slice(0, -7)].p >> 2;
      for (let i = 0; i < r; i++) { const q = p + (i >> 3) * c * 8 + (i & 7); for (let j = 0; j < c; j++) v.f[q + j * 8] = a[i * c + j]; }
    }
    v.T = T; v.M = M;
    v.setupFft();
    v.alias = meta.cast?.some(c => c.accent === 'rp') ? ALIAS : { ...ALIAS, ...ALIAS_RP };
    v.phoneIx = new Map(meta.phones.map((p, i) => [p, i]));
    v.log = new Set(meta.log);
    v.effort = T['ac.inp.weight'].shape[1] === (T['ac.mean'].a.length + 98) * 7;      // a file from before 2026-12-24 has no such input
    return v;
  }

  view() { this.f = new Float32Array(this.kernel.memory.buffer); }
  need(bytes) {
    const m = this.kernel.memory, short = this.lineAt + bytes - m.buffer.byteLength;
    if (short > 0) { m.grow(Math.ceil(short / 65536)); this.view(); }
  }

  // y = x W + b for up to TILE rows; x and y are byte offsets, rows of nIn and stride floats
  mat(M, y, x, rows) {
    this.kernel.mul(y, x, M.p, M.nIn, M.panels, (rows + 3) >> 2);
    const f = this.f, b = M.bias, n = M.nOut;
    for (let t = 0, q = y >> 2; t < rows; t++, q += M.stride) for (let i = 0; i < n; i++) f[q + i] += b[i];
  }

  norm(out, at, inp, from, w, b) {
    let m = 0, s = 0;
    for (let i = 0; i < D; i++) m += inp[from + i];
    m /= D;
    for (let i = 0; i < D; i++) { const d = inp[from + i] - m; s += d * d; }
    const k = 1 / Math.sqrt(s / D + 1e-5);
    for (let i = 0; i < D; i++) out[at + i] = (inp[from + i] - m) * k * w[i] + b[i];
  }

  // the input convolution, seven frames wide: x is T rows of C floats in plain memory
  conv7(M, X, C, T, x) {
    const f = this.f, I = this.in >> 2;
    for (let t0 = 0; t0 < T; t0 += TILE) {
      const n = Math.min(TILE, T - t0);
      for (let t = 0; t < n; t++) for (let k = 0; k < 7; k++) {
        const s = t0 + t + k - 3, row = I + t * C * 7;
        for (let c = 0; c < C; c++) f[row + c * 7 + k] = s < 0 || s >= T ? 0 : X[s * C + c];
      }
      this.mat(M, x + t0 * D * 4, this.in, n);
    }
  }

  // one ConvNeXt block on the line in place; `s` is a second line-sized buffer
  block(p, dil, x, s, T) {
    const f = this.f, W = this.T, dw = W[`${p}.dw.weight`].a, db = W[`${p}.dw.bias`].a, nw = W[`${p}.norm.weight`].a, nb = W[`${p}.norm.bias`].a, g = W[`${p}.g`].a;
    const X = x >> 2, S = s >> 2;
    if (!this.dwT) this.dwT = new Map();
    let k7 = this.dwT.get(p);                                             // tap by channel, so the inner loop runs along memory
    if (!k7) { k7 = Array.from({ length: 7 }, (_, k) => Float32Array.from({ length: D }, (_, c) => dw[c * 7 + k])); this.dwT.set(p, k7); }
    for (let t = 0; t < T; t++) {
      const o = S + t * D;
      for (let c = 0; c < D; c++) f[o + c] = db[c];
      for (let k = 0; k < 7; k++) {
        const q = t + (k - 3) * dil;
        if (q < 0 || q >= T) continue;
        const w = k7[k], r = X + q * D;
        for (let c = 0; c < D; c++) f[o + c] += f[r + c] * w[c];
      }
      this.norm(f, o, f, o, nw, nb);
    }
    const U = this.M[`${p}.up`], Dn = this.M[`${p}.down`], H = this.hid >> 2, O = this.tmp >> 2;
    for (let t0 = 0; t0 < T; t0 += TILE) {
      const n = Math.min(TILE, T - t0);
      this.mat(U, this.hid, s + t0 * D * 4, n);
      gelu(f, H, n * UP);
      this.mat(Dn, this.tmp, this.hid, n);
      for (let t = 0; t < n; t++) { const a = X + (t0 + t) * D, b = O + t * D; for (let c = 0; c < D; c++) f[a + c] += g[c] * f[b + c]; }
    }
  }

  head(net, M, x, T, each) {
    const f = this.f, w = this.T[`${net}.norm.weight`].a, b = this.T[`${net}.norm.bias`].a, I = this.in >> 2, O = this.hid >> 2;
    for (let t0 = 0; t0 < T; t0 += TILE) {
      const n = Math.min(TILE, T - t0);
      for (let t = 0; t < n; t++) this.norm(f, I + t * D, f, (x >> 2) + (t0 + t) * D, w, b);
      this.mat(M, this.hid, this.in, n);
      for (let t = 0; t < n; t++) each(t0 + t, O + t * M.stride);
    }
  }

  // ORACLE's line as the network reads it, at 10 ms frames (say.py's inputs, feats.py's cond)
  // `register`: the pitch in Hz that `line` treats as its speaker's own. Given one, a line said high stays high;
  // without, the line's median lands on the speaker's.
  inputs(line, speaker, pitch = 1, register = 0) {
    const { track, use } = this.meta, NP = track.length, F = line.frames, dt = line.frame, tr = line.tracks;
    const T = (F + 1) >> 1, trace = line.trace.filter(t => t.p !== 'END'), NC = use.length + 3;
    const cond = new Float32Array(T * NC), phone = new Int32Array(T), av = track.indexOf('av');
    const at = [...trace.map(t => t.at), F * dt], end = (F - 1) * dt;
    let i = 0;
    for (let k = 0; k < T; k++) {
      const n = k * 2, t = n * dt, row = k * NC;
      while (i < trace.length - 1 && at[i + 1] <= t) i++;
      use.forEach((c, j) => { const v = tr[n * NP + c]; cond[row + j] = this.log.has(c) ? Math.log(Math.max(v, 1e-3)) : v; });
      cond[row + NC - 3] = trace[i].acc ? 1 : 0;
      cond[row + NC - 2] = Math.min(1, Math.max(0, (t - at[i]) / Math.max(at[i + 1] - at[i], 1e-3)));
      cond[row + NC - 1] = t / end;
      phone[k] = this.phoneIx.get(this.alias[trace[i].p] || trace[i].p) ?? 0;
    }
    // pitch: straight lines in log Hz over the unvoiced frames, octave slips dropped, moved to the speaker's register
    const median = (a) => { const s = Float64Array.from(a).sort(), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    let v = [];
    for (let n = 0; n < F; n++) if (tr[n * NP + av] > 0.05 && tr[n * NP] > 0) v.push(n);
    const f0 = new Float32Array(F);
    if (v.length < 10) for (let n = 0; n < F; n++) f0[n] = Math.max(tr[n * NP], 50);
    else {
      const med = median(v.map(n => tr[n * NP]));
      v = v.filter(n => Math.abs(Math.log2(tr[n * NP] / med)) < 0.9);
      let j = 0;
      for (let n = 0; n < F; n++) {
        while (j < v.length - 1 && v[j + 1] <= n) j++;
        const a = v[j], b = v[Math.min(j + 1, v.length - 1)], la = Math.log(tr[a * NP]), lb = Math.log(tr[b * NP]);
        f0[n] = Math.exp(n <= a || a === b ? la : la + (lb - la) * (n - a) / (b - a));
      }
    }
    const med = median(f0), own = this.register(speaker) * pitch;
    // ORACLE lifts a big call 8 to 14 semitones, which is a voice nobody trained on, so it stops at five. Seven was
    // tried (2026-12-25): it won nothing in the blind tests and brought the gravel back (Tug's goal, 0% of it to 14%).
    const st = Math.min(5, 12 * Math.log2(med / register));
    const k = register > 0 ? own * Math.max(0.75, 2 ** (st / 12)) / med : own / med;
    return { T, cond, phone, effort: Math.max(-EFFORT, Math.min(EFFORT, +line.effort || 0)), f0: Float32Array.from({ length: T }, (_, n) => f0[n * 2] * k) };
  }

  // a speaker's place in the network, and their usual pitch; a blend is between its people in both
  mix(speaker) { return Array.isArray(speaker) ? speaker : [[speaker, 1]]; }
  register(speaker) { let l = 0, w = 0; for (const [i, k] of this.mix(speaker)) { l += k * Math.log(this.meta.f0med[i]); w += k; } return Math.exp(l / w); }
  place(speaker) {
    const sp = this.T['ac.spk.weight'].a, out = new Float32Array(D); let w = 0;
    for (const [i, k] of this.mix(speaker)) { w += k; for (let c = 0; c < D; c++) out[c] += k * sp[i * D + c]; }
    for (let c = 0; c < D; c++) out[c] /= w;
    return out;
  }

  acoustic({ T, cond, phone, f0, effort = 0 }, speaker) {
    const A = this.T, mean = A['ac.mean'].a, std = A['ac.std'].a, em = A['ac.phone.weight'].a, sp = this.place(speaker);
    const NC = mean.length, C = NC + 96 + (this.effort ? 2 : 1), X = new Float32Array(T * C), NM = this.meta.mel;
    const line = up8(T) * D * 4, x = this.lineAt, s = x + line;
    this.need(line * 2);
    for (let t = 0; t < T; t++) {
      for (let c = 0; c < NC; c++) X[t * C + c] = Math.max(-5, Math.min(5, (cond[t * NC + c] - mean[c]) / std[c]));
      for (let c = 0; c < 96; c++) X[t * C + NC + c] = em[phone[t] * 96 + c];
      X[t * C + NC + 96] = Math.log2(f0[t] / 150);
      if (this.effort) X[t * C + C - 1] = effort;
    }
    this.conv7(this.M['ac.inp'], X, C, T, x);
    for (let t = 0, q = x >> 2; t < T; t++, q += D) for (let c = 0; c < D; c++) this.f[q + c] += sp[c];
    for (let i = 0; i < this.meta.layers.ac; i++) this.block(`ac.blocks.${i}`, this.meta.dil[i % 4], x, s, T);
    const mel = new Float32Array(T * NM), f = this.f;
    this.head('ac', this.M['ac.out'], x, T, (t, o) => { for (let c = 0; c < NM; c++) mel[t * NM + c] = f[o + c] * 2 - 5; });
    return mel;
  }

  // Slides frames a to b of a spectrum up or down by `cents` a frame: a smaller or bigger body. Under BEND_LO Hz
  // it stays put and by BEND_HI it's moved all the way, so the voice's lowest harmonics keep to its pitch.
  slide(mel, cents, a, b) {
    const NM = this.meta.mel, row = new Float32Array(NM), M = (f) => 2595 * Math.log10(1 + f / 700), step = M(this.sr / 2) / (NM + 1);
    if (!this.hz) this.hz = Float64Array.from({ length: NM }, (_, c) => 700 * (10 ** ((c + 1) * step / 2595) - 1));
    for (let t = a; t < b; t++) {
      const at = t * NM;
      for (let c = 0; c < NM; c++) row[c] = mel[at + c];
      for (let c = 0; c < NM; c++) {
        const f = this.hz[c], w = Math.max(0, Math.min(1, (f - BEND_LO) / (BEND_HI - BEND_LO)));
        const x = Math.max(0, Math.min(NM - 1, M(f * 2 ** (-cents[t] * w / 1200)) / step - 1)), i = Math.min(NM - 2, x | 0);
        mel[at + c] = row[i] + (row[i + 1] - row[i]) * (x - i);
      }
    }
  }

  // `whisper`, 0 to 1: how much of the voice is taken out (hush below); `t0` is the line's frame these start on.
  vocoder(mel, f0, T, whisper = 0, t0 = 0) {
    const NM = this.meta.mel, C = NM + 1, X = new Float32Array(T * C), line = up8(T) * D * 4, x = this.lineAt, s = x + line;
    this.need(line * 2);
    for (let t = 0; t < T; t++) { for (let c = 0; c < NM; c++) X[t * C + c] = (mel[t * NM + c] + 5) / 2; X[t * C + NM] = Math.log2(f0[t] / 150); }
    this.conv7(this.M['vo.inp'], X, C, T, x);
    const f = this.f, w = this.T['vo.norm0.weight'].a, b = this.T['vo.norm0.bias'].a;
    for (let t = 0, q = x >> 2; t < T; t++, q += D) this.norm(f, q, f, q, w, b);
    for (let i = 0; i < this.meta.layers.vo; i++) this.block(`vo.blocks.${i}`, 1, x, s, T);

    // inverse STFT, two frames to a transform: one rides as the real part, the next as the imaginary
    const { fft: N, hop } = this.meta, H = N >> 1, win = this.win, out = new Float32Array(T * hop + N), sum = new Float32Array(out.length);
    const re = this.re, im = this.im;
    const lay = (k) => {
      this.fft(re, im);
      for (let j = 0; j < 2 && k + j < T; j++) {
        const y = j ? im : re, at = (k + j) * hop;
        for (let n = 0; n < N; n++) { out[at + n] += y[n] * win[n] / N; sum[at + n] += win[n] * win[n]; }
      }
    };
    re.fill(0); im.fill(0);
    const hx = whisper > 0 ? new Float64Array(H + 1) : null, hy = whisper > 0 ? new Float64Array(H + 1) : null;
    this.head('vo', this.M['vo.out'], x, T, (t, o) => {
      if (hx) this.hush(f, o, H, f0[t], t0 + t, whisper, hx, hy);
      for (let q = 0; q <= H; q++) {
        const m = Math.exp(Math.min(6, f[o + q])), p = f[o + H + 1 + q];
        const a = hx ? hx[q] : m * Math.cos(p), c = q === 0 || q === H ? 0 : hx ? hy[q] : m * Math.sin(p);
        // S + iR for the pair, and its mirror image: conj(S) + i conj(R)
        const r = (N - q) % N;
        if (t % 2 === 0) { re[q] = a; im[q] = c; if (r !== q) { re[r] = a; im[r] = -c; } }
        else { re[q] -= c; im[q] += a; if (r !== q) { re[r] += c; im[r] += a; } }
      }
      if (t % 2 === 1 || t === T - 1) { lay(t & ~1); re.fill(0); im.fill(0); }
    });
    const y = new Float32Array((T - 1) * hop);
    for (let n = 0; n < y.length; n++) y[n] = out[n + H] / Math.max(sum[n + H], 1e-8);
    return y;
  }

  // A whisper is the same mouth with breath through it in place of the voice. So a frame's spectrum is evened out
  // across its harmonics, which leaves the vowel's shape and no pitch, given random phases, which makes it noise, and
  // turned down under the first formant, where a whisper has next to nothing. The noise is off the frame's place in the
  // line, so a line in pieces is still the whole line's own samples. `k` of it is laid against the rest of the voice.
  hush(f, o, H, f0, frame, k, re, im) {
    const hz = this.sr / this.meta.fft, W = Math.max(2, Math.round(f0 / hz / 2)), P = (this.sumP ||= new Float64Array(H + 2));
    for (let q = 0; q <= H; q++) P[q + 1] = P[q] + Math.exp(2 * Math.min(6, f[o + q]));
    let r = Math.imul(frame + 1, 0x9E3779B1) | 1;
    const keep = Math.sqrt(1 - k), air = Math.sqrt(k) * HUSH_GAIN;
    for (let q = 0; q <= H; q++) {
      const a = Math.max(0, q - W), b = Math.min(H, q + W), low = (q * hz) ** 2;
      const n = air * Math.sqrt((P[b + 1] - P[a]) / (b + 1 - a)) * low / (low + HUSH_HZ * HUSH_HZ);
      r ^= r << 13; r ^= r >>> 17; r ^= r << 5;
      const u = (r >>> 0) / 4294967296 * 2 * Math.PI, m = keep * Math.exp(Math.min(6, f[o + q])), p = f[o + H + 1 + q];
      re[q] = m * Math.cos(p) + n * Math.cos(u); im[q] = m * Math.sin(p) + n * Math.sin(u);
    }
  }

  setupFft() {
    const N = this.meta.fft, bits = Math.log2(N);
    this.win = Float32Array.from({ length: N }, (_, n) => 0.5 - 0.5 * Math.cos(2 * Math.PI * n / N));
    this.cos = Float64Array.from({ length: N / 2 }, (_, k) => Math.cos(2 * Math.PI * k / N));
    this.sin = Float64Array.from({ length: N / 2 }, (_, k) => Math.sin(2 * Math.PI * k / N));
    this.rev = Uint16Array.from({ length: N }, (_, n) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((n >> b) & 1) << (bits - 1 - b); return r; });
    this.re = new Float64Array(N); this.im = new Float64Array(N);
  }
  // unscaled inverse transform, in place
  fft(re, im) {
    const N = re.length, { cos, sin, rev } = this;
    for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= N; len <<= 1) {
      const h = len >> 1, step = N / len;
      for (let i = 0; i < N; i += len) for (let j = 0, k = 0; j < h; j++, k += step) {
        const a = i + j, b = a + h, c = cos[k], s = sin[k], xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }

  // The line in pieces: the first `first` frames (10 ms each), then `next` at a time. Each half is
  // given the frames either side it can hear, so the pieces are the whole line's own samples. A piece
  // runs FADE samples into the next and the two cross, so a player that resamples each on its own
  // leaves no click. `at` is the sample it starts on.
  *stream(line, speaker, { pitch = 1, register = 0, mods = null, whisper = 0, first = 50, next = 150 } = {}) {
    const { T, cond, phone, f0, effort } = this.inputs(line, speaker, pitch, register), NM = this.meta.mel, NC = cond.length / T, hop = this.meta.hop;
    const mel = new Float32Array(T * NM), end = T - 1;
    const { pitch: drift, formant } = bends(mods, T, hop / this.sr);
    if (drift) for (let t = 0; t < T; t++) f0[t] *= 2 ** (drift[t] / 1200);
    let made = 0;
    for (let a = 0, b; a < end; a = b) {
      b = Math.min(end, a + (a ? next : first));
      if (end - b < 20) b = end;
      const lo = Math.max(0, a - 3 - VOC), hi = Math.min(T, b + 4 + VOC);
      if (hi > made) {
        const s = Math.max(0, made - ACT), e = Math.min(T, hi + ACT);
        const m = this.acoustic({ T: e - s, cond: cond.subarray(s * NC, e * NC), phone: phone.subarray(s, e), f0: f0.subarray(s, e), effort }, speaker);
        mel.set(m.subarray((made - s) * NM, (hi - s) * NM), made * NM);
        if (formant) this.slide(mel, formant, made, hi);
        made = hi;
      }
      const y = this.vocoder(mel.subarray(lo * NM, hi * NM), f0.subarray(lo, hi), hi - lo, whisper, lo), last = b === end;
      const audio = y.slice((a - lo) * hop, (b - lo) * hop + (last ? 0 : FADE));
      if (a) for (let i = 0; i < FADE; i++) audio[i] *= i / FADE;
      if (!last) for (let i = 0, n = audio.length - FADE; i < FADE; i++) audio[n + i] *= 1 - i / FADE;
      yield { at: a * hop, audio, last };
    }
  }

  speak(line, speaker, pitch = 1) {
    const inp = this.inputs(line, speaker, pitch);
    return this.vocoder(this.acoustic(inp, speaker), inp.f0, inp.T);
  }
}
