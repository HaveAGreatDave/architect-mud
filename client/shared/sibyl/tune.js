// tune.js: SIBYL's delivery, how long each sound of a line is and where its pitch goes, learned from people.
//
//   const t = await Tune.load(arrayBuffer);                  // tune.bin
//   const said = t.deliver(line, { mix, hz, seed });         // the same line, as a person would say it
//
// `line` is what speak() hands SIBYL ({ tracks, frames, frame, trace }), on ORACLE's rules for timing and tune. What
// comes back is as long, to the frame, so whatever was timed to the line still is. It runs on the page's own thread,
// inside speak(), because a caller is told a line's length at once: one pass of a small network, a few milliseconds.
//
// The network is tools/voice-fit/neural/tune.py's in small (tunesmall.py), and the arithmetic is its, step for step.
// tools/voice-fit/neural/web/tune-check.mjs holds the two together. features() and retime() are what they were both
// trained and tested through, so change them there and here at once by changing them here.
import { makeKernel } from './kernel.js';

export const NUC = ['', 'fall', 'low', 'list', 'cont'];      // the marks speak() leaves on a phrase's last accent; any other reads as ''
// A call rises: each sentence of it climbs, and starts higher than the last did (David, 2026-12-29: "it's in the net! should
// have a rising excitement to it"). People reading aloud fall through a sentence, and that's all the network heard.
const TOP = 7;                                               // semitones over its middle a call may go: "scores" was at 15 over the speaker's own
const LEAST = 0.9;
const HIT = 0.5;                                             // how far over its place in the climb a word is hit, a share of the climb: "he SHOOTS", "WHAT a game"
const SHORT_S = 1.2;                                         // how long (s) a sentence has to be to do all of the climb
const ASKS = new Set(['_Q', '_QW']), ENDS = new Set(['__', '_X', '_XX', '_Q', '_QW', '_P', '_E']);
export const COLS = 7;                                       // sound, accent, NUC, length in s, pitch at three points
const FLOOR = 0.01, ST = 3, OFF = 2.6;                       // tune.py's
const CALM = 0.7;                                            // how much of the noise it starts from: 1 is as varied as people
const LONG_LINE = 120;                                       // sounds. Past this one reading is all it has the time for
const READINGS = 2, END_ST = 2.2;                            // how many it tries, and how far from its middle a sentence ends (semitones)
const WORD_GAP = new Set(['_', '_M']);
const TILE = 32, up8 = (n) => (n + 7) & ~7;

// A line's pitch, joined over its unvoiced stretches in straight lines of log Hz, in semitones from its median.
function pitchOf({ tracks, frames }, NP, av) {
  const st = new Float64Array(frames), on = [];
  for (let n = 0; n < frames; n++) if (tracks[n * NP + av] > 0.05 && tracks[n * NP] > 0) { on.push(n); st[n] = 12 * Math.log2(tracks[n * NP]); }
  if (!on.length) return { st, med: 0 };
  const s = on.map(n => st[n]).sort((a, b) => a - b), med = s[s.length >> 1];
  for (let n = 0, j = 0; n < frames; n++) {
    while (j < on.length - 1 && on[j + 1] <= n) j++;
    const a = on[j], b = on[Math.min(j + 1, on.length - 1)];
    st[n] = n === a ? st[a] : n < a || a === b ? st[a] : st[a] + (st[b] - st[a]) * (n - a) / (b - a);
  }
  return { st: st.map(x => x - med), med };
}

// One row a sound, the closing END left out. `ix` numbers a sound.
export function features(line, NP, av, ix) {
  const { frames, frame } = line, tr = line.trace.filter(t => t.p !== 'END'), at = [...tr.map(t => t.at), frames * frame], { st } = pitchOf(line, NP, av);
  return tr.map((t, i) => {
    const d = at[i + 1] - at[i], p = [1, 3, 5].map(k => st[Math.max(0, Math.min(frames - 1, Math.round((at[i] + d * k / 6) / frame)))]);
    return [ix(t.p), +t.acc || 0, Math.max(0, NUC.indexOf(t.nuc || '')), d, ...p];
  });
}

// The line with each sound as long as `durs` says (s) and the pitch going through three points a sound, semitones from
// `hz`. `frames` is how long the whole is to be, when that's known. `keep`
// is { own, by }: a sound with a number in `by` has the line's own pitch, `own` (st a frame), moved by that. The rest of its tracks stretch with the sounds, as prep.py's do onto a recording.
export function retime(line, NP, durs, pts, hz, frames = 0, keep = null) {
  const { frame } = line, tr = line.trace.filter(t => t.p !== 'END'), r = [...tr.map(t => t.at), line.frames * frame], s = [r[0]];      // a big call's breath in comes before its first sound
  for (const d of durs) s.push(s.at(-1) + Math.max(d, 1e-6));
  frames ||= Math.ceil(s.at(-1) / frame);
  const tracks = new Float32Array(frames * NP), X = [], Y = [];
  // A pause has no pitch: what a reading gives one is noise, and at the end of a line it turned the last sound up.
  const quiet = tr.map(t => t.p[0] === '_'), all = quiet.every(Boolean);
  durs.forEach((d, i) => { if (d > 0.005 && (all || !quiet[i])) [1, 3, 5].forEach((k, j) => { X.push(s[i] + d * k / 6); Y.push(pts[i][j]); }); });
  let i = 0, q = 0;
  const st = new Float64Array(frames);
  for (let n = 0; n < frames; n++) {
    const t = n * frame;
    while (i < durs.length - 1 && s[i + 1] <= t) i++;
    const f = t < s[0] ? n : Math.max(0, Math.min(line.frames - 1, (r[i] + (r[i + 1] - r[i]) * (t - s[i]) / (s[i + 1] - s[i])) / frame)), a = Math.floor(f), b = Math.min(a + 1, line.frames - 1), u = f - a;
    for (let c = 0; c < NP; c++) tracks[n * NP + c] = line.tracks[a * NP + c] * (1 - u) + line.tracks[b * NP + c] * u;
    while (q < X.length - 1 && X[q + 1] <= t) q++;
    const w = Math.min(q + 1, X.length - 1);
    st[n] = t <= X[0] ? Y[0] : q === w ? Y[q] : Y[q] + (Y[w] - Y[q]) * (t - X[q]) / (X[w] - X[q]);
    if (keep?.by[i] != null) { const e = Math.max(0, Math.min(1, (t - s[i]) / 0.04, (s[i + 1] - t) / 0.04)); st[n] += e * (keep.own[a] * (1 - u) + keep.own[b] * u + keep.by[i] - st[n]); }
  }
  // corners off: three points a sound is a path of straight lines, and a larynx has mass
  const R = Math.round(0.015 / frame);
  for (let n = 0; n < frames; n++) {
    let v = 0, k = 0;
    for (let j = -R; j <= R; j++) { const m = Math.max(0, Math.min(frames - 1, n + j)), g = R + 1 - Math.abs(j); v += g * st[m]; k += g; }
    tracks[n * NP] = hz * 2 ** (v / k / 12);
  }
  return { ...line, tracks, frames, trace: line.trace.map((t) => { const k = tr.indexOf(t); return { ...t, at: k < 0 ? t.at : s[k] }; }) };
}

// The same text in the same mouth is the same reading, on every machine.
function noise(seed, n) {
  let h = 0x9e3779b9; for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 0x85ebca6b) >>> 0;
  const r = () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Float32Array.from({ length: n }, () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()));
}

export class Tune {
  static async load(buf) {
    const v = new Tune(), hl = new DataView(buf).getUint32(0, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), T = {};
    for (const [name, t] of Object.entries(meta.tensors)) {
      const n = t.shape.reduce((a, b) => a * b, 1), at = 4 + hl + t.at, [r, c] = t.shape;
      if (t.kind === 'f32') { T[name] = { a: new Float32Array(buf, at, n), shape: t.shape }; continue; }
      const s = new Float32Array(buf, at, r), b = new Int8Array(buf, at + r * 4, n), a = new Float32Array(n);
      for (let i = 0, k = 0; i < r; i++) for (let j = 0; j < c; j++, k++) a[k] = b[k] * s[i];
      T[name] = { a, shape: t.shape };
    }
    const mats = Object.entries(T).filter(([k]) => /(inp|up|down|out)\.weight$/.test(k)), M = {}, D = meta.d;
    let at = 0; const take = (floats) => { const p = at; at += (floats * 4 + 15) & ~15; return p; };
    for (const [k, { shape: [r, c] }] of mats) M[k.slice(0, -7)] = { p: take(up8(r) * c), nOut: r, nIn: c, stride: up8(r), panels: up8(r) / 8, bias: T[k.replace('weight', 'bias')].a };
    v.in = take(TILE * Math.max(D, T['inp.weight'].shape[1])); v.hid = take(TILE * D * 3); v.tmp = take(TILE * D);
    v.kernel = await makeKernel(at); v.f = new Float32Array(v.kernel.memory.buffer);
    for (const [k, { a, shape: [r, c] }] of mats) {
      const p = M[k.slice(0, -7)].p >> 2;
      for (let i = 0; i < r; i++) { const q = p + (i >> 3) * c * 8 + (i & 7); for (let j = 0; j < c; j++) v.f[q + j * 8] = a[i * c + j]; }
    }
    // the narrow convolutions, tap by channel, so the inner loop runs along memory
    v.taps = meta.dil.map((_, b) => Array.from({ length: 7 }, (_, k) => Float32Array.from({ length: D }, (_, c) => T[`blocks.${b}.dw.weight`].a[c * 7 + k])));
    return Object.assign(v, { meta, T, M, D, speakers: meta.speakers, phones: new Map(meta.phones.map((p, i) => [p, i])), mark: meta.phones.map(p => p[0] === '_') });
  }

  // Runs it a few times on nothing, so the first line isn't the one that waits for it to be compiled. Gives what a long
  // line then takes, in seconds.
  warm() {
    const rows = Array.from({ length: 90 }, (_, i) => [i % this.phones.size, 0, 0, 0.08, 0, 0, 0]); let ms = 0;
    for (let i = 0; i < 4; i++) { const t = performance.now(); this.net(rows, new Float32Array(360), [[0, 1]], 0); ms = performance.now() - t; }
    return ms / 1000;
  }

  // y = x W + b for up to TILE rows; x and y are byte offsets
  mat(M, y, x, rows) {
    this.kernel.mul(y, x, M.p, M.nIn, M.panels, (rows + 3) >> 2);
    for (let t = 0, q = y >> 2; t < rows; t++, q += M.stride) for (let i = 0; i < M.nOut; i++) this.f[q + i] += M.bias[i];
  }
  norm(out, at, inp, from, w, b) {
    const D = this.D; let m = 0, s = 0;
    for (let i = 0; i < D; i++) m += inp[from + i];
    m /= D;
    for (let i = 0; i < D; i++) { const d = inp[from + i] - m; s += d * d; }
    const k = 1 / Math.sqrt(s / D + 1e-5);
    for (let i = 0; i < D; i++) out[at + i] = (inp[from + i] - m) * k * w[i] + b[i];
  }

  // The network: rows (features()), noise (N, 4), who it is and how much longer than its rules a line's sounds are, as a
  // log. Gives (N, 4), tune.py's log length and three pitches.
  net(rows, z, mix, pace) {
    const { D, T, M, f } = this, N = rows.length, h = new Float32Array(N * D), y = new Float32Array(N * 4), sp = new Float32Array(D);
    let w = 0; for (const [i, k] of mix) { w += k; for (let c = 0; c < D; c++) sp[c] += k * T.spk.a[i * D + c]; }
    const E = [T['phone.weight'], T['acc.weight'], T['nuc.weight']], I = this.in >> 2, O = this.hid >> 2, B = this.tmp >> 2, C = M.inp.nIn;
    const tiles = (each) => { for (let t0 = 0; t0 < N; t0 += TILE) each(t0, Math.min(TILE, N - t0)); };
    tiles((t0, n) => {
      for (let t = 0; t < n; t++) {
        const x = rows[t0 + t]; let q = I + t * C;
        [x[0], Math.min(2, x[1]), x[2]].forEach((ix, e) => { const c = E[e].shape[1]; for (let k = 0; k < c; k++) f[q++] = E[e].a[ix * c + k]; });
        f[q++] = Math.log(x[3] + FLOOR) + OFF; for (let k = 4; k < 7; k++) f[q++] = x[k] / ST;
        for (let k = 0; k < 4; k++) f[q++] = z[(t0 + t) * 4 + k];
        f[q] = pace;
      }
      this.mat(M.inp, this.hid, this.in, n);
      for (let t = 0; t < n; t++) for (let c = 0; c < D; c++) h[(t0 + t) * D + c] = f[O + t * M.inp.stride + c] + sp[c] / w;
    });
    const s = new Float32Array(N * D);
    this.meta.dil.forEach((dil, b) => {
      const p = `blocks.${b}`, dw = this.taps[b], db = T[`${p}.dw.bias`].a, g = T[`${p}.g`].a, U = M[`${p}.up`], Dn = M[`${p}.down`];
      s.fill(0);
      for (let t = 0; t < N; t++) {
        const o = t * D;
        for (let c = 0; c < D; c++) s[o + c] = db[c];
        for (let k = 0; k < 7; k++) { const q = t + (k - 3) * dil; if (q < 0 || q >= N) continue; const w = dw[k], r = q * D; for (let c = 0; c < D; c++) s[o + c] += h[r + c] * w[c]; }
        this.norm(s, o, s, o, T[`${p}.norm.weight`].a, T[`${p}.norm.bias`].a);
      }
      tiles((t0, n) => {
        f.set(s.subarray(t0 * D, (t0 + n) * D), I);
        this.mat(U, this.hid, this.in, n);
        for (let i = O, e = O + n * U.stride; i < e; i++) f[i] = f[i] > 0 ? f[i] : 0;
        this.mat(Dn, this.tmp, this.hid, n);
        for (let t = 0; t < n; t++) for (let c = 0; c < D; c++) h[(t0 + t) * D + c] += g[c] * f[B + t * D + c];
      });
    });
    tiles((t0, n) => {
      for (let t = 0; t < n; t++) this.norm(f, I + t * D, h, (t0 + t) * D, T['norm.weight'].a, T['norm.bias'].a);
      this.mat(M.out, this.hid, this.in, n);
      for (let t = 0; t < n; t++) for (let k = 0; k < 4; k++) y[(t0 + t) * 4 + k] = f[O + t * M.out.stride + k] + z[(t0 + t) * 4 + k];
    });
    return y;
  }

  // `mix` is who says it, [[speaker, share], ...]; `hz` the pitch the line treats as their own; `seed` picks the reading;
  // `range` is how far the pitch moves against a person's, and `hold` how much of a held vowel (the trace's `held`, the
  // word a big call lands on) is kept from the rules, 0 to 1: its length, and how high it climbs. `build` is how far a call
  // goes up from start to end, semitones.
  deliver(line, { mix, hz, seed = '', range = 1, hold = 0, build = 0, NP, av }) {
    const rows = features(line, NP, av, (p) => this.phones.get(p) ?? 0), N = rows.length;
    if (N < 2) return line;
    const total = line.frames * line.frame, last = N - 1, mark = rows.map(x => this.mark[x[0]]), tail = mark[last] ? rows[last][3] : total - (line.trace.find(t => t.p === 'END')?.at ?? total);
    if (!mark[last]) rows[last][3] -= tail;                 // (no closing mark: the ring after the last sound isn't the sound)
    // Runs of marks between sounds. One with punctuation in it is a written pause; the rest are the gaps between words,
    // which people hardly leave, so those are the network's and count with the sounds.
    const pauses = [];
    for (let i = 0; i < N; i++) if (mark[i]) {
      let e = i; while (e < last && mark[e + 1]) e++;
      if (i && e < last && rows.slice(i, e + 1).some(x => !WORD_GAP.has(this.meta.phones[x[0]]))) pauses.push([i, e]);
      i = e;
    }
    const voiced = (i) => { const t = line.trace[i].at + rows[i][3] / 2; return line.tracks[Math.min(line.frames - 1, Math.round(t / line.frame)) * NP + av] > 0.05; };
    const closing = (() => { let i = N; while (i > 0 && mark[i - 1]) i--; return i; })(), inPause = new Set(pauses.flatMap(([i, e]) => Array.from({ length: e - i + 1 }, (_, k) => i + k)));
    const sum = (a, f) => a.reduce((s, x, i) => s + (i < closing && f(i) ? x : 0), 0), ruled = rows.map(x => x[3]);
    const silence = sum(ruled, i => inPause.has(i)), own = sum(ruled, i => !mark[i]), after = sum(ruled, () => true), talk = after - silence;
    // (it does about a quarter of what it's asked, from 7% quick: tunesmall.py's lines had their rules jittered under it)
    const pace = Math.max(-0.2, Math.min(0.55, (Math.log(Math.max(0.05, talk) / Math.max(0.05, own)) - 0.07) / 0.27));
    // Where each sentence has to end up. The rules know a statement falls and a yes or no question rises; people reading
    // aloud turn a statement up one time in six, and a pitch tracker loses a voice that falls into a creak, so what was
    // learned ends higher than it should. Every noise is a whole reading, so if the first doesn't end as its sentences do
    // there's another, and the nearer of the two is bent the rest of the way from its last accent.
    const ends = [...pauses.map(([i]) => i), closing].map((e) => {
      let i = e - 1; while (i > 0 && (mark[i] || !voiced(i))) i--;
      let from = i; while (from > 0 && !rows[from][1] && !inPause.has(from)) from--;     // back to the last accent
      return { i, from: rows[from][1] ? from : Math.max(0, i - 3), want: Math.sign(rows[i][6]) * (Math.abs(rows[i][6]) > 2 ? END_ST : 0) };
    }).filter(e => e.want && !mark[e.i]);
    let y, short, off = Infinity;
    for (let k = 0; k < (N > LONG_LINE ? 1 : READINGS); k++) {
      const z = noise(k ? `${seed}|${k}` : seed, N * 4); for (let i = 0; i < z.length; i++) z[i] *= CALM;
      const o = this.net(rows, z, mix, pace), mid = rows.map((_, i) => o[i * 4 + 2]).filter((_, i) => !mark[i] && voiced(i)).sort((a, b) => a - b), m = mid[mid.length >> 1] || 0;
      const gaps = ends.map(e => { const g = e.want / ST - (o[e.i * 4 + 3] - m); return Math.sign(g) === Math.sign(e.want) ? g : 0; }), sum = gaps.reduce((s, g) => s + Math.abs(g), 0);
      if (sum < off) { y = o; short = gaps; off = sum; }
      this.readings = k + 1; if (!sum) break;
    }
    ends.forEach((e, q) => { const n = (e.i - e.from + 1) * 3 - 1; for (let i = e.from; i <= e.i; i++) for (let k = 0; k < 3; k++) y[i * 4 + 1 + k] += short[q] * ((i - e.from) * 3 + k) / n; });
    const sec = [], pts = [], kept = rows.map((x, i) => !mark[i] && ruled[i] <= 0.4 && !!hold && !!(line.trace[i].held || (build && x[1] === 2)));     // what a call lands on
    for (let i = 0; i < N; i++) {
      let d = Math.exp(y[i * 4] - OFF) - FLOOR;
      // a drawn-out sound ("noooo") is longer than anybody read one, so it keeps most of what it was written with
      if (!mark[i]) d = Math.max(0.025, Math.min(0.6, d), ruled[i] > 0.4 ? ruled[i] * 0.85 : kept[i] ? ruled[i] * 0.95 * hold : 0);
      if (build && line.trace[i].held) d = Math.min(d, ruled[i] * 1.05);                 // and no more than it, or it starves the words beside it
      sec.push(i < closing ? Math.max(0, d) : ruled[i]); pts.push([1, 2, 3].map(k => Math.max(-14, Math.min(14, y[i * 4 + k] * ST))));
    }
    // To the line's own length. The sounds are pulled to fill the time ORACLE gave its sounds, and the written pauses
    // add up to what its did, each halfway between its length and a person's: pulled together, a line with a full stop
    // in it had its sounds stretched to fill a pause.
    // What a call lands on keeps its length and the rest gives way, but no sound goes under LEAST of what ORACLE gave it: "net"
    // had 0.2 s of its 0.34, and then "in the" had none.
    if (build) rows.forEach((x, i) => { if (line.trace[i].quick) sec[i] = Math.min(sec[i], ruled[i]); });      // "back, back, BAACK": the short ones stay short
    const firm = build ? (i) => kept[i] || ruled[i] > 0.4 || line.trace[i].quick : () => false, held = sum(sec, i => !inPause.has(i) && firm(i)), loose = (i) => i < closing && !inPause.has(i) && !firm(i);
    let k = talk / Math.max(0.01, sum(sec, i => !inPause.has(i))), kh = k;
    if (held) {
      let lo = 0, hi = 4; for (let n = 0; n < 24; n++) { k = (lo + hi) / 2; let t = held; for (let i = 0; i < N; i++) if (loose(i)) t += Math.max(sec[i] * k, ruled[i] * LEAST); if (t > talk) hi = k; else lo = k; }
      for (let i = 0; i < N; i++) if (loose(i)) sec[i] = Math.max(sec[i], ruled[i] * LEAST / k);
      kh = (talk - k * sum(sec, loose)) / held;
    }
    const long = pauses.map(([i, e]) => { let r = 0, m = 0; for (let j = i; j <= e; j++) { r += ruled[j]; m += sec[j]; } return [(r + m) / 2, m]; });
    const all = long.reduce((s, x) => s + x[0], 0);
    for (let i = 0; i < closing; i++) if (!inPause.has(i)) sec[i] *= firm(i) ? kh : k;
    pauses.forEach(([i, e], q) => { const d = long[q][0] * silence / Math.max(1e-6, all), m = long[q][1]; for (let j = i; j <= e; j++) sec[j] = m > 0.02 ? sec[j] * d / m : j === e ? d : 0; });
    if (!mark[last]) sec[last] += tail;
    if (range !== 1) { const v = pts.filter((_, i) => !mark[i]).map(p => p[1]).sort((a, b) => a - b), m = v[v.length >> 1] || 0; for (const p of pts) for (let j = 0; j < 3; j++) p[j] = m + (p[j] - m) * range; }
    const risen = build ? this.climb(rows, pts, sec, mark, voiced, build, (i) => line.trace[i].held || ruled[i] > 0.4) : null;
    if (hold) rows.forEach((x, i) => {
      if (!line.trace[i].held) return;
      const v = pts.filter((_, i) => !mark[i]).map(p => p[1]).sort((a, b) => a - b), m = v[v.length >> 1] || 0, up = [0, 1, 2].map(k => Math.max(0, m + x[4 + k] - pts[i][k]) * hold);
      for (let k = 0; k < 3; k++) pts[i][k] += up[k];
      // the sounds beside it go some of the way, or it's a step
      for (const [j, w, u] of [[i - 1, 0.6, up[0]], [i - 2, 0.3, up[0]], [i + 1, 0.4, up[2]]]) if (j >= 0 && j < last && !mark[j]) for (let k = 0; k < 3; k++) pts[j][k] += u * w;
    });
    if (range > 1.35) for (const p of pts) for (let j = 0; j < 3; j++) p[j] = Math.max(-9, Math.min(build ? TOP : 9, p[j]));      // voice.js drops what's further off as an octave slip
    // A drawn-out sound ("gooooal") climbs, wavers and falls by the rules, as far over the words round it as they had it.
    // The network never heard one, and its three points across a second and a half are an organ note, or a balloon.
    const drawn = ruled.map((d, i) => !mark[i] && d > 0.4 && !line.trace[i].held); let keep = null;
    if (drawn.some(Boolean)) {
      const mid = (f) => { const v = rows.map((_, i) => i).filter(i => !mark[i] && !drawn[i] && voiced(i)).map(f).sort((a, b) => a - b); return v[v.length >> 1] || 0; }, by = mid(i => pts[i][1]) - mid(i => rows[i][5]);
      const up = (i) => by + (risen ? risen[i] : 0);
      keep = { own: pitchOf(line, NP, av).st, by: drawn.map((d, i) => (d ? up(i) : null)) };
      drawn.forEach((d, i) => { if (d) pts[i] = rows[i].slice(4, 7).map(x => x + up(i)); });
    }
    this.stretch = k;                                       // how far the last line's sounds had to be pulled to fit
    return retime(line, NP, sec, pts, hz, line.frames, keep);
  }

  // Takes the slope out of the pitch (`pts`, moved in place) of each sentence with a hit word in it, "he SHOOTS, and it's in
  // the net!", and puts a climb in, leaving its accents as they stood over it. Any other sentence, and a question, keeps its own tune. Gives how far over the line's middle each sound now belongs, semitones.
  climb(rows, pts, sec, mark, voiced, build, landed) {
    const at = [], parts = [[]], to = new Float64Array(rows.length); let s = 0;
    rows.forEach((x, i) => { at.push(s + sec[i] / 2); s += sec[i]; if (!mark[i]) parts.at(-1).push(i); if (ENDS.has(this.meta.phones[x[0]])) { parts.at(-1).asks = ASKS.has(this.meta.phones[x[0]]); parts.push([]); } });
    const said = parts.filter(p => p.some(voiced)), all = said.flat().filter(voiced).map(i => pts[i][1]).sort((a, b) => a - b), mid = all[all.length >> 1] || 0;
    said.forEach((p) => {
      if (p.asks || !p.some(i => rows[i][1] === 2)) return;
      const v = p.filter(voiced), w = v.map(i => Math.max(0.02, sec[i])), W = w.reduce((a, b) => a + b, 0), mean = (f) => v.reduce((a, i, k) => a + w[k] * f(i), 0) / W;
      const t = mean(i => at[i]), y = mean(i => pts[i][1]), d = mean(i => (at[i] - t) ** 2), slope = d > 1e-4 ? mean(i => (at[i] - t) * (pts[i][1] - y)) / d : 0;
      const a = at[p[0]], z = at[p.at(-1)], long = Math.max(0.1, z - a), rise = build * Math.min(1, long / SHORT_S);
      // up to the word it lands on, and down off it if there's more to come: "WHAT a game!"
      const top = Math.max(a + 0.05, at[p.findLast(landed) ?? p.findLast(i => rows[i][1] === 2) ?? p.at(-1)]), on = (u) => rise * (u <= top ? (u - a) / (top - a) - 0.5 : 0.5 - Math.min(1, (z - top) / 0.4) * (u - top) / Math.max(0.05, z - top));
      for (const i of p) if (rows[i][1] === 2 && !landed(i)) for (const [j, w] of [[i - 1, 0.6], [i, 1], [i + 1, 0.6]]) if (p.includes(j) && !mark[j]) for (let k = 0; k < 3; k++) pts[j][k] += build * HIT * w;
      for (const i of p) {
        to[i] = on(at[i]);
        for (let k = 0; k < 3; k++) { const u = at[i] + sec[i] * (k - 1) / 3; pts[i][k] += mid - y - slope * (u - t) + on(u); }
      }
    });
    return to;
  }
}
