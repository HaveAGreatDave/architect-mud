// voice.js: SIBYL, ORACLE's neural voice (docs/proposals/sibyl.md), in a browser or Node, with no
// library behind it.
//
//   const v = await NeuralVoice.load(arrayBuffer);        // voice.bin, or pack.py's files
//   const x = v.speak(line, 26);                          // Float32Array at v.sr
//   for (const p of v.stream(line, [[26, 0.7], [3, 0.3]])) // the same sound in pieces, { at, audio, last }
//
// `line` is what speak() posts to the worklet ({ tracks, frames, frame }) with the phone trace on
// it ([{ p, at, acc }]), and `effort`, how hard it's said: 0 is the speaker's middle and about 2 a shout
// (effort.py), its middle: inputs() moves it with the pitch. A speaker is an index, or a blend: [[index, weight], ...]. The arithmetic
// is tools/voice-fit/neural/model.py's, step for step, and check.mjs beside it holds the two
// together. kernel.js does the matrices; the rest is cheap enough to be plain JavaScript.
import { makeKernel } from './kernel.js';

const D = 256, TILE = 32, UP = 768;
// How many frames either side a frame hears: the convolutions of each half added up (model.py).
const ACT = 51, VOC = 27, FADE = 120;
const EFFORT = 3;                    // model.py's EFFORT
// Nobody shouts a whole line as hard as its key word. In the recordings a raised voice's effort goes with its pitch, both
// averaged over about a second, and further the harder it's said: 0.12 a semitone at 1.5 and nothing in a plain line
// (contour.py, 2026-12-29). So a line's effort rises and falls by this much of itself a semitone, and a plain one is flat.
const EFFORT_ST = 0.08, EFFORT_TOP = 2.6, EFFORT_S = 0.45;
// And it gets louder as it goes up: people by 0.4 to 1.2 dB a semitone (contour.py), the network by 0.2 to 0.4 on its own,
// since its recordings were levelled. This is what it's short of, dB a semitone at full effort, and the most of it.
const LOUD_ST = 0.4, LOUD_MAX = 4, LOUD_MIN = -1;              // (a low opening isn't pressed down any further: it has to be heard)
// A sentence with a hit word in it swells into the word it lands on (`line.swell`, dB): the network lets the end of a line drop, as
// a reader does, and "net" was 4 dB under "shoots". Most of it comes late, so the first word isn't left behind.
// And every word a call hits or lands on is louder than what's round it (`line.punch`, dB), with this long (s) to get there.
const SWELL_S = 1.2, PUNCH_S = 0.06;                                          // how long (s) before it lands a sentence has to be to do all of it
const ENDS = new Set(['_X', '_XX', '_Q', '_QW', '_P', '_E', '__']);
// An announcer holds a vowel for most of a second. In the recordings one in five hundred lasts 0.4 s, and past a third of
// a second the network lost it: "save" and "live" went from 98% the same a cycle to 30%, 8 dB down, which is the gravel on
// the end of a big call (2026-12-29). Before an R or an L it lets go sooner: "scores" sank 16 dB in the middle at 0.29 s. So it
// says a held sound in HOLD frames, or in HOLD_RL, and mels() spreads the middle of that out.
const HOLD = 20, HOLD_RL = 15;
const HELD = new Set('AA AE AH AO AW AX AY EH ER EY IH IY OW OY UH UW ERR OWR L M N NG R W Y'.split(' '));
// Phones no training speaker used, as the nearest one they did: the Canadian raised vowels, and
// RP's two in a file with no English speakers.
const ALIAS = { AWC: 'AW', AYC: 'AY', OWC: 'OW', EYC: 'EY' }, ALIAS_RP = { ERR: 'ER', OWR: 'OW' };
// Where slide() starts and is all the way in, Hz. From 0 it dragged the attendant's pitch from 89 to 82 Hz; from
// 150 to 400 he was harder to follow (2026-12-23).
const BEND_LO = 300, BEND_HI = 800;
// Three ways the network's voice is more of a machine than a person's, which is heard as buzz, and what soften() and the
// inverse STFT do about each (tools/voice-fit/neural/buzz.py measures all three against people):
//   spread   its pulses are too sharp under 1 kHz: each frequency is moved in time by up to this, ms, a different way for each
//   loose    a high voice repeats itself too exactly from 1 to 3.5 kHz: how far each frame's phases stray there, radians
//   flutter  its breath over 4 kHz is a steady hiss, and a person's comes and goes with each pulse: how much of that it gets
const SOFT = { spread: 2, loose: 1.3, flutter: 1 };
const SPREAD_HZ = 370, LOOSE_HZ = [150, 210];                 // how often in frequency the spread turns round; the pitch the looseness starts at, and is all there by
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
    const at = [...trace.map(t => t.at), F * dt], end = (F - 1) * dt, from = at[0] > 0 ? at[0] : 0;
    const lead = Math.min(T - 1, Math.round(from * 100));               // the breath a big call opens on, frames (mels)
    let i = 0;
    for (let k = 0; k < T; k++) {
      const n = k * 2, t = n * dt, row = k * NC;
      while (i < trace.length - 1 && at[i + 1] <= t) i++;
      use.forEach((c, j) => { const v = tr[n * NP + c]; cond[row + j] = this.log.has(c) ? Math.log(Math.max(v, 1e-3)) : v; });
      cond[row + NC - 3] = trace[i].acc ? 1 : 0;
      cond[row + NC - 2] = Math.min(1, Math.max(0, (t - at[i]) / Math.max(at[i + 1] - at[i], 1e-3)));
      cond[row + NC - 1] = Math.max(0, t - from) / (end - from);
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
    // tried (2026-12-25): it won nothing in the blind tests and brought the gravel back (Tug's goal, 0% of it to 14%). On the voice trained
    // to raise itself (2026-12-29) it cost words instead: 13% of a call's wrong, against 9% at five.
    const st = Math.min(this.top ?? 5, 12 * Math.log2(med / register));
    const k = register > 0 ? own * Math.max(0.75, 2 ** (st / 12)) / med : own / med;
    const hz = Float32Array.from({ length: T }, (_, n) => f0[n * 2] * k);
    const loud = new Float32Array(T), hard = this.contour(Math.max(-EFFORT, Math.min(EFFORT, +line.effort || 0)), hz, (n) => tr[Math.min(F - 1, n * 2) * NP + av] > 0.05, loud);
    if (line.swell > 0) this.swell(line, loud);
    if (line.punch > 0) this.punch(line, loud);
    return { T, lead, cond, phone, loud, short: this.shorten(phone, lead), effort: hard, f0: hz };
  }

  // Which frames the network is given where a sound is held past HOLD: `keep`, theirs in the line, and `pos`, where each
  // of the line's frames falls among them. Null for a line with nothing held.
  shorten(phone, lead) {
    const T = phone.length, keep = []; let held = false;
    this.held ||= new Set(this.meta.phones.flatMap((p, i) => (HELD.has(p) ? [i] : [])));
    this.rl ||= new Set(this.meta.phones.flatMap((p, i) => (p === 'R' || p === 'L' ? [i] : [])));
    for (let a = 0, b; a < T; a = b) {
      for (b = a + 1; b < T && b !== lead && phone[b] === phone[a]; b++);
      const n = b - a, most = b < T && this.rl.has(phone[b]) ? HOLD_RL : HOLD, from = Math.round(most * 0.4), out = Math.round(most * 0.35), mid = most - from - out, long = a >= lead && n > most && this.held.has(phone[a]);
      if (long) held = true;
      for (let i = 0; i < (long ? most : n); i++) {
        keep.push(a + (!long || i < from ? i : i >= most - out ? n - most + i : from + Math.round((i - from + 0.5) * (n - from - out) / mid - 0.5)));
      }
    }
    if (!held) return null;
    const pos = new Float32Array(T);
    for (let t = 0, i = 0; t < T; t++) { while (i < keep.length - 2 && keep[i + 1] <= t) i++; pos[t] = Math.min(keep.length - 1, i + (t - keep[i]) / (keep[i + 1] - keep[i])); }
    return { keep, pos };
  }

  swell(line, loud) {
    const said = [], end = line.trace.at(-1).at; let cur = null;
    line.trace.forEach((x, i, all) => {
      if (ENDS.has(x.p)) cur = null;
      else if (x.p[0] !== '_' && x.p !== 'END') { if (!cur) said.push(cur = { a: x.at }); cur.b = all[i + 1]?.at ?? end; if (x.held || cur.b - x.at > 0.4) { cur.top = cur.b; cur.held = 1; } else if (x.acc === 2 && !cur.held) cur.hit = cur.b; if (x.acc === 2) cur.play = 1; }
    });
    const dB = said.map(p => (p.play ? line.swell : 0) * Math.min(1, ((p.top ?? p.hit ?? p.b) - p.a) / SWELL_S)), T = loud.length;
    said.forEach((p, k) => {
      const a = Math.round(p.a * 100), z = Math.round(p.b * 100), b = Math.max(a + 1, Math.round((p.top ?? p.hit ?? p.b) * 100)), off = z - b > 25 ? dB[k] * 0.7 : 0, next = said[k + 1] ? Math.round(said[k + 1].a * 100) : T;
      const start = 0, top = dB[k], then = said[k + 1] ? 0 : top;                 // (never quieter than it was, or its first word is lost)
      for (let n = k ? a : 0; n < Math.min(T, next); n++) {
        const u = Math.max(0, (n - a) / (b - a));
        loud[n] += (u <= 1 ? start + dB[k] * u * u : n < z ? top - off * (n - b) / (z - b) : top - off + (then - top + off) * (n - z) / Math.max(1, next - z)) / 8.686;      // and it dies away into the next one
      }
    });
  }
  punch(line, loud) {
    const tr = line.trace, on = new Float32Array(loud.length), R = PUNCH_S * 100;
    tr.forEach((x, i) => {
      if (!x.held && x.acc !== 2) return;
      let a = i, b = i; while (a > 0 && tr[a - 1].p[0] !== '_') a--; while (b < tr.length - 1 && tr[b].p[0] !== '_' && tr[b].p !== 'END') b++;      // the whole word
      const s = tr[a].at * 100, z = tr[b].at * 100;
      for (let n = Math.max(0, Math.ceil(s - R)); n < Math.min(on.length, z + R); n++) on[n] = Math.max(on[n], 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, (n - s + R) / R, (z + R - n) / R)));
    });
    for (let n = 0; n < loud.length; n++) loud[n] += on[n] * line.punch / 8.686;
  }
  // How hard each frame is said: `e`, moved with the pitch where it's raised. `loud` gets how much louder that makes it, as
  // a mel has it (a natural log of amplitude).
  contour(e, hz, voiced, loud) {
    const T = hz.length, out = new Float32Array(T).fill(e);
    if (!(e > 0) || !this.effort) return out;
    const R = Math.round(EFFORT_S * 100 * 2.5), g = Float64Array.from({ length: R + 1 }, (_, i) => Math.exp(-0.5 * (i / (EFFORT_S * 100)) ** 2));
    const st = Float64Array.from(hz, (f) => 12 * Math.log2(f)), on = Uint8Array.from(hz, (_, n) => +voiced(n)); let mid = 0, all = 0;
    for (let n = 0; n < T; n++) if (on[n]) { mid += st[n]; all++; }
    if (!all) return out;
    mid /= all;
    for (let n = 0; n < T; n++) {
      let v = 0, w = 4;                                                // (effort.py's own: far from any voice it's the line's middle)
      for (let i = Math.max(0, n - R), z = Math.min(T - 1, n + R); i <= z; i++) if (on[i]) { const q = g[Math.abs(i - n)]; v += q * (st[i] - mid); w += q; }
      out[n] = Math.max(0, Math.min(Math.max(e, EFFORT_TOP), e * (1 + EFFORT_ST * v / w)));
      loud[n] = Math.max(LOUD_MIN, Math.min(LOUD_MAX, LOUD_ST * Math.min(1, e / 2) * v / w)) / 8.686;
    }
    return out;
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

  // The spectrum of a line's frames a to b. Every recording it learned from starts on its first sound, so it's never told
  // of a breath before one: given it in the same pass, it faded in over the first word of a big call, which came out 6 dB
  // down, and "Oh, what a hit!" had no "Oh" (2026-12-29). The breath is a pass of its own.
  mels(inp, speaker, a = 0, b = inp.T) {
    const { T, lead = 0, cond, phone, f0, effort, short, loud } = inp, NC = cond.length / T, NM = this.meta.mel, out = new Float32Array((b - a) * NM);
    const lift = () => { if (loud) for (let t = a; t < b; t++) if (loud[t]) for (let c = 0, o = (t - a) * NM; c < NM; c++) out[o + c] += loud[t]; return out; };
    if (short) {
      const { keep, pos } = short, n = keep.length, from = Math.floor(pos[a]), to = Math.min(n, Math.floor(pos[b - 1]) + 2);
      if (!short.inp) {                                                 // here and not in inputs(), since stream() may move f0 first
        const q = short.inp = { T: n, lead, cond: new Float32Array(n * NC), phone: Int32Array.from(keep, t => phone[t]), f0: Float32Array.from(keep, t => f0[t]), effort: effort.length ? Float32Array.from(keep, t => effort[t]) : effort };
        for (let i = 0; i < n; i++) {
          q.cond.set(cond.subarray(keep[i] * NC, (keep[i] + 1) * NC), i * NC);
          q.cond[i * NC + NC - 1] = Math.max(0, i - lead) / (n - 1 - lead);                                    // how far through the line it is
        }
      }
      const m = this.mels(short.inp, speaker, from, to);
      for (let t = a; t < b; t++) {
        const i = Math.floor(pos[t]), w = pos[t] - i, p = (i - from) * NM, z = Math.min(i + 1, n - 1) - from;
        for (let c = 0; c < NM; c++) out[(t - a) * NM + c] = m[p + c] * (1 - w) + m[z * NM + c] * w;
      }
      return lift();
    }
    for (const [lo, hi, from] of [[a, Math.min(b, lead), 0], [Math.max(a, lead), b, lead]]) {
      if (hi <= lo) continue;
      const s = Math.max(from, lo - ACT), e = Math.min(T, hi + ACT);
      const m = this.acoustic({ T: e - s, cond: cond.subarray(s * NC, e * NC), phone: phone.subarray(s, e), f0: f0.subarray(s, e), effort: effort.length ? effort.subarray(s, e) : effort }, speaker);
      out.set(m.subarray((lo - s) * NM, (hi - s) * NM), (lo - a) * NM);
    }
    return lift();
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
      if (this.effort) X[t * C + C - 1] = effort.length ? effort[t] : effort;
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
    const { spread, loose } = this.soft, bin = this.sr / N, turn = this.turn(), stray = this.stray;
    const hx = whisper > 0 ? new Float64Array(H + 1) : null, hy = whisper > 0 ? new Float64Array(H + 1) : null;
    this.head('vo', this.M['vo.out'], x, T, (t, o) => {
      if (hx) this.hush(f, o, H, f0[t], t0 + t, whisper, hx, hy);
      const far = loose * Math.max(0, Math.min(1, (f0[t] - LOOSE_HZ[0]) / (LOOSE_HZ[1] - LOOSE_HZ[0]))) / 2147483648;
      let z = Math.imul(t0 + t + 1, 0x9E3779B1) | 1;           // off the frame's place in the line, as hush's is
      for (let q = 0; q <= H; q++) {
        if (far) { z ^= z << 13; z ^= z >>> 17; z ^= z << 5; }
        const m = Math.exp(Math.min(6, f[o + q])), p = f[o + H + 1 + q] + turn[q] + z * far * stray[q];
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
    return this.soft.flutter > 0 && !(whisper > 0) ? this.flutter(y, this.soft.flutter) : y;
  }

  // The phase each frequency is turned by, so its sound comes a little sooner or later than its neighbours'.
  turn() {
    const { spread } = this.soft; if (this.turned === spread) return this.turns;
    const H = this.meta.fft >> 1, hz = this.sr / this.meta.fft; this.turned = spread; this.turns = new Float64Array(H + 1);
    // the delay goes as a sine up the scale, so the phase is its integral; it's gone by 4 kHz, where there's only breath
    for (let q = 1, p = 0; q < H; q++) { const f = q * hz; p -= 2 * Math.PI * hz * (spread / 1000) * Math.sin(2 * Math.PI * f / SPREAD_HZ) * Math.max(0, 1 - f / 4000); this.turns[q] = p; }
    this.stray = Float64Array.from({ length: H + 1 }, (_, q) => { const f = q * hz; return Math.max(0, Math.min(1, (f - 700) / 500, (4500 - f) / 1000)); });
    return this.turns;
  }

  // The breath over 4 kHz made to come and go with the pulses under it: each sample of it is turned up or down by how loud
  // 1 to 3.5 kHz is now against how loud it's been for the last few pulses. An "s" has nothing under it and is left alone.
  flutter(y, k) {
    const pole = (hz) => 1 - Math.exp(-2 * Math.PI * hz / this.sr), a = pole(4500), b = pole(1000), c = pole(3500), d = pole(1100), e = pole(14);
    let l1 = 0, l2 = 0, m1 = 0, m2 = 0, now = 0, mid = 1e-9, air = 1e-9;
    for (let n = 0; n < y.length; n++) {
      const x = y[n]; l1 += a * (x - l1); l2 += a * (x - l1 - l2); const h = x - l1 - l2;                  // over 4.5 kHz, twice
      m1 += b * (x - m1); m2 += c * (x - m1 - m2);
      now += d * (Math.abs(m2) - now); mid += e * (now - mid); air += e * (Math.abs(h) - air);
      const g = Math.min(2.5, now / mid) - 1; y[n] = x + k * g * h * mid / (mid + air);
    }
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
    this.soft = { ...SOFT };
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
    const inp = this.inputs(line, speaker, pitch, register), { T, f0 } = inp, NM = this.meta.mel, hop = this.meta.hop;
    const mel = new Float32Array(T * NM), end = T - 1;
    const { pitch: drift, formant } = bends(mods, T, hop / this.sr);
    if (drift) for (let t = 0; t < T; t++) f0[t] *= 2 ** (drift[t] / 1200);
    let made = 0;
    for (let a = 0, b; a < end; a = b) {
      b = Math.min(end, a + (a ? next : first));
      if (end - b < 20) b = end;
      const lo = Math.max(0, a - 3 - VOC), hi = Math.min(T, b + 4 + VOC);
      if (hi > made) {
        mel.set(this.mels(inp, speaker, made, hi), made * NM);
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
    return this.vocoder(this.mels(inp, speaker), inp.f0, inp.T);
  }
}
