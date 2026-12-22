// THOMAS · LIP SYNC. What somebody says, as mouth shapes (docs/systems-expressions.md, "Lips"). A shape (a viseme)
// is six numbers, 0 to 1, that the close-up figure's mouth is drawn from (gl/figure-hd.js): how far the jaw has
// dropped, how far the corners are drawn out or the lips rounded, how hard the lips are pressed, how much of the
// teeth shows, and how far up the tongue is. They're the face's own mouth channels (client/shared/expressions.js
// `jaw`, `wide`, `round`, `press`, `teeth`), so a mood's mouth and a word's are the same kind of thing.
//
// A track is the line's timeline: [{ t, m }], shape `m` from `t` seconds after the line starts.
//   - voiced, it's ORACLE's own: speak() fills `opt.trace` with each phoneme and when it starts (mouthTrack), so the
//     mouth follows the voice's pauses and stretches;
//   - not voiced, it's the same phonemes from ORACLE's neutral phonemize() (AudioEngine.phonemize), paced at reading
//     speed (textTrack). The text and its start time decide it, so every client draws the same mouth and nothing new
//     goes over the wire. With no ORACLE on the page it reads the letters instead.
// mouthAt reads a track at a moment with coarticulation: each sound pulls the lips toward its shape by how much it
// cares (the lips must shut for an M; an S takes whatever rounding the vowel after it has), after Cohen and Massaro's
// dominance model. LIP_TUNE.coart 0 puts back the plain ease from one shape to the next.

export const LIP_TUNE = { coart: 1, phones: 1 };

const S = (open, wide, round, press, teeth, tongue) => ({ open, wide, round, press, teeth, tongue });
export const MOUTHS = {
  rest: S(0, 0, 0, 0, 0, 0),
  mbp: S(0, 0, 0, 1, 0, 0),       // lips shut and pressed: M B P
  fv: S(0.14, 0.15, 0, 0, 1, 0),  // the lower lip up to the top teeth: F V
  th: S(0.22, 0.1, 0, 0, 0.7, 1), // the tongue at the teeth
  ss: S(0.1, 0.55, 0, 0, 1, 0),   // teeth nearly together: S Z T D N
  sh: S(0.2, 0, 0.5, 0, 1, 0),    // teeth together, lips forward: SH CH J
  ee: S(0.2, 1, 0, 0, 1, 0),      // drawn wide
  ih: S(0.32, 0.6, 0, 0, 0.8, 0),
  ah: S(0.58, 0.15, 0, 0, 0.6, 0.15),
  aa: S(1, 0.2, 0, 0, 0.6, 0.15), // the jaw right down
  oh: S(0.62, 0, 0.7, 0, 0.2, 0),
  oo: S(0.24, 0, 1, 0, 0, 0),     // small and round: OO W
  er: S(0.3, 0, 0.35, 0, 0.5, 0),
  ll: S(0.42, 0.1, 0, 0, 0.5, 1), // the tongue up behind the teeth
  kg: S(0.36, 0.1, 0, 0, 0.4, 0.3),
};
// The order the six numbers go in, and the face channel each one is (expressions.js), for whoever needs them as a list.
export const MOUTH_KEYS = ['open', 'wide', 'round', 'press', 'teeth', 'tongue'];
export const MOUTH_CHANNEL = { open: 'jaw', wide: 'wide', round: 'round', press: 'press', teeth: 'teeth', tongue: null };
// ORACLE's phonemes (audio-engine.js PH) to shapes. A diphthong is two, split at 55%. A pause at a comma or a full
// stop is `rest`; the gap between two words is `gap`, the same shape with almost no pull, so connected speech doesn't
// shut its mouth between every word.
const PHONE = {
  IY: 'ee', IH: 'ih', EH: 'ih', AE: 'ah', AA: 'aa', AAR: 'aa', AO: 'oh', UH: 'er', UW: 'oo', ER: 'er', ERR: 'er', AH: 'ah', AX: 'ah',
  EY: ['ih', 'ee'], AY: ['aa', 'ee'], OY: ['oh', 'ee'], OW: ['oh', 'oo'], OWR: ['oh', 'oo'], AW: ['aa', 'oo'],
  AWC: ['oh', 'oo'], AYC: ['ah', 'ee'], OWC: 'oh', EYC: 'ih',
  LOTR: 'oh', AER: 'ah', UWR: 'oo',
  AEN: 'ah', LOTN: 'oh', AAN: 'aa', AON: 'oh', UWN: 'oo', OWN: ['er', 'oo'], EYN: 'ih', ERN: 'er', EHN: 'ih', AYN: ['aa', 'ee'], AWN: ['aa', 'oo'],
  M: 'mbp', B: 'mbp', P: 'mbp', F: 'fv', V: 'fv', TH: 'th', DH: 'th',
  T: 'ss', TQ: 'ss', D: 'ss', DX: 'ss', DT: 'ss', S: 'ss', Z: 'ss', N: 'ss', SH: 'sh', ZH: 'sh', CH: 'sh', JH: 'sh',
  K: 'kg', G: 'kg', NG: 'kg', HH: 'ah', HA: 'aa', HE: 'ih', L: 'll', R: 'er', W: 'oo', Y: 'ee',
  _: 'gap', _M: 'gap',
};
const shapeOf = (m) => MOUTHS[m] || MOUTHS.rest;
// The mouth moves a shade before the sound, as a real one has to, and (LIP_TUNE.coart 0) takes this long between shapes.
const LEAD = 0.04, EASE = 0.085;

// A track off ORACLE's trace ([{ p, at }], END last).
export function mouthTrack(trace) {
  const out = [];
  for (let i = 0; i < trace.length; i++) {
    const { p, at } = trace[i], next = trace[i + 1]?.at ?? at + 0.1, m = PHONE[p];
    if (Array.isArray(m)) { out.push({ t: at - LEAD, m: m[0] }, { t: at + (next - at) * 0.55 - LEAD, m: m[1] }); continue; }
    out.push({ t: at - LEAD, m: m || 'rest' });
  }
  return out;
}

// How long a line takes to read at `perLetter` seconds a letter: a space is half a letter, a stop three.
export function readingTime(text, perLetter = 0.072) {
  let t = 0;
  for (const ch of String(text).toLowerCase()) {
    if (/[a-z0-9]/.test(ch)) t += perLetter;
    else if (ch === ' ') t += perLetter * 0.5;
    else if (/[.,;:!?]/.test(ch)) t += perLetter * 3;
  }
  return t;
}
const LETTER = { a: 'ah', e: 'ih', i: 'ih', o: 'oh', u: 'er', y: 'ee', b: 'mbp', m: 'mbp', p: 'mbp', f: 'fv', v: 'fv', w: 'oo', l: 'll', r: 'er', s: 'ss', z: 'ss', t: 'ss', d: 'ss', n: 'ss', c: 'kg', k: 'kg', g: 'kg', q: 'kg', x: 'ss', h: 'ah', j: 'sh' };
function letterTrack(text, perLetter) {
  const out = []; let t = 0;
  for (const ch of String(text).toLowerCase()) {
    if (LETTER[ch]) { out.push({ t, m: LETTER[ch] }); t += perLetter; continue; }
    if (ch === ' ') { t += perLetter * 0.5; continue; }
    if (/[.,;:!?]/.test(ch)) { out.push({ t, m: 'rest' }); t += perLetter * 3; }
  }
  out.push({ t, m: 'rest' });
  return out;
}
// A line nobody is voicing: ORACLE's phonemes for it, stretched or squeezed to the time it takes to read at
// `perLetter`. `opt.seed` and `opt.accent` as speak() takes them, so the phonemes are the ones that voice would use;
// `opt.phonemize` stands in for ORACLE's (a gate's). Without either it reads the letters.
export function textTrack(text, perLetter = 0.072, opt = {}) {
  const ph = LIP_TUNE.phones ? opt.phonemize || globalThis.AudioEngine?.phonemize : null;
  if (!ph) return letterTrack(text, perLetter);
  let trace;
  try { trace = ph(String(text || ''), { ...(opt.seed ? { seed: opt.seed } : {}), ...(opt.accent ? { accent: opt.accent } : {}) }); } catch { trace = null; }
  const end = trace?.length ? trace[trace.length - 1].at : 0;
  if (!(end > 0)) return letterTrack(text, perLetter);
  const k = readingTime(text, perLetter) / end;
  return mouthTrack(trace.map((x) => ({ p: x.p, at: x.at * k })));
}

// HOW MUCH EACH SOUND CARES about each of the six numbers (MOUTH_KEYS), its dominance. Where two sounds overlap the
// lips go to the weighted mean of their shapes, so a sound with a strong pull gets its shape and a weak one takes its
// neighbours'. The lips must shut for M B P and meet the teeth for F V; the tongue's sounds (S T D N L K G) care about
// the tongue, not the lips, so their lips are the vowel's either side ("soon" is said with round lips from the S).
const V = [1.5, 1, 1.2, 3, 0.8, 0.4];
const DOM = {
  rest: [2, 1.2, 1.2, 1, 1, 1], gap: [0.12, 0.08, 0.08, 0.08, 0.08, 0.08],
  mbp: [12, 0.5, 0.4, 16, 1, 0.5], fv: [4, 0.6, 0.3, 1, 6, 0.5], th: [2, 0.4, 0.3, 0.5, 2, 5],
  ss: [1.5, 0.4, 0.25, 0.5, 2.5, 0.8], sh: [1.5, 1, 3, 0.5, 2.5, 0.5], ll: [1.2, 0.3, 0.2, 0.3, 0.6, 4], kg: [0.6, 0.2, 0.15, 0.2, 0.3, 1],
  er: [1, 0.6, 1.5, 0.5, 0.6, 0.5],
  ee: [1.5, 1.8, 1.2, 3, 0.8, 0.4], ih: V, ah: V, aa: [2, 1, 1.2, 3, 0.8, 0.4], oh: [1.5, 1, 1.6, 3, 0.8, 0.4], oo: [1.5, 1, 2.5, 3, 0.8, 0.4],
};
// How far ahead a sound starts to pull (seconds, per number) and how long after it it lets go. Rounding reaches
// furthest ahead, as it does in people: the lips start forward for "two" before the T.
// A consonant's pull is strong and short, a vowel's gentler and longer (each one's own scale on those): an M shuts
// the lips hard for its own few tens of milliseconds and lets the vowels either side open the jaw all the way.
const AHEAD = [0.05, 0.09, 0.14, 0.025, 0.06, 0.05], AFTER = [0.04, 0.07, 0.09, 0.02, 0.05, 0.04], REACH = 0.45;
const SPAN = { mbp: 0.3, fv: 0.5, th: 0.6, ss: 0.6, sh: 0.7, ll: 0.6, kg: 0.6, gap: 0.6 };

const ease = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
function easedAt(track, t) {
  let lo = 0, hi = track.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (track[mid].t <= t) lo = mid; else hi = mid - 1; }
  const a = shapeOf((track[lo - 1] || { m: 'rest' }).m), b = shapeOf(track[lo].m), k = ease((t - track[lo].t) / EASE), out = {};
  for (const key of MOUTH_KEYS) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}
function coartAt(track, t) {
  const n = track.length, first = track[0].t, end = track[n - 1].t;
  // the first segment whose span might still pull at t, and every one after it within reach
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (track[mid].t <= t - REACH) lo = mid; else hi = mid - 1; }
  const sum = [0, 0, 0, 0, 0, 0], wt = [0, 0, 0, 0, 0, 0];
  const pull = (m, s, e) => {
    const d = t < s ? s - t : t > e ? t - e : 0, D = DOM[m] || DOM.rest, sh = shapeOf(m), k = SPAN[m] || 1;
    for (let c = 0; c < 6; c++) {
      const w = D[c] * Math.exp(-d / ((t < s ? AHEAD[c] : AFTER[c]) * k));
      sum[c] += w * sh[MOUTH_KEYS[c]]; wt[c] += w;
    }
  };
  // at rest before the line and after it, so it comes on and goes off as a mouth does
  if (t < first + REACH) pull('rest', -Infinity, first);
  for (let i = lo; i < n && track[i].t <= t + REACH; i++) pull(track[i].m, track[i].t, i + 1 < n ? track[i + 1].t : Infinity);
  const out = {};
  for (let c = 0; c < 6; c++) out[MOUTH_KEYS[c]] = wt[c] > 0 ? sum[c] / wt[c] : 0;
  return out;
}
// Muscle takes time: the dominance blend can turn over in a few milliseconds where two strong sounds meet (the M after
// a vowel), faster than lips move, so it's read through a short triangle, BLUR seconds either side. A full shut-to-open
// then takes no less than about 40 ms, as the fastest lips do.
const BLUR = 0.035, TAPS = [-1, -0.5, 0, 0.5, 1], TAP_W = [1, 2, 3, 2, 1].map((w) => w / 9);
function smoothAt(track, t) {
  const out = { open: 0, wide: 0, round: 0, press: 0, teeth: 0, tongue: 0 };
  for (let i = 0; i < TAPS.length; i++) {
    const m = coartAt(track, t + TAPS[i] * BLUR);
    for (const k of MOUTH_KEYS) out[k] += m[k] * TAP_W[i];
  }
  return out;
}
// The mouth at `t` seconds into a track, or null once it's over. `on` is how far into the line it is, 0 to 1: it
// comes up over the moment before the first sound and goes down after the last, for blending the mood's mouth under
// the speech (mouthUnder) without a jump at either end.
export function mouthAt(track, t) {
  if (!track?.length) return null;
  const first = track[0].t, end = track[track.length - 1].t, fade = LIP_TUNE.coart ? 0.2 : EASE;
  if (t < first - fade || t > end + fade) return null;
  const out = LIP_TUNE.coart ? smoothAt(track, t) : easedAt(track, t);
  out.on = t < first ? ease((t - first + fade) / fade) : t > end ? 1 - ease((t - end) / fade) : 1;
  return out;
}

// THE MOOD UNDER THE WORDS. `M` is the speech's mouth (mouthAt, `on` its share) or null, `X` the face's channels
// (expressions.js), `cf` what the body's clip does with the mouth ({ open, round }, a yawn) or null. Returns the six
// numbers to draw. Speech has the mouth while it's on, but the mood shows under it: a grin keeps some of its stretch,
// a grimace talks through its teeth, an angry man presses his lips between words. The jaw a mood drops is added on
// top, as it always was. With no speech it's the mood's (and the clip's) mouth as before.
export function mouthUnder(M, X, cf = null) {
  const s = M ? Math.max(0, Math.min(1, M.on ?? 1)) : 0, x = X || {}, mix = (a, b) => a * s + b * (1 - s);
  const m = M || MOUTHS.rest, jaw = x.jaw || 0, wide = x.wide || 0, round = x.round || 0, press = x.press || 0, teeth = x.teeth || 0;
  return {
    open: Math.min(1, mix(m.open || 0, cf?.open ?? 0) + jaw),
    wide: mix((m.wide || 0) + (1 - (m.wide || 0)) * wide * 0.5, wide),
    round: mix((m.round || 0) + (1 - (m.round || 0)) * round * 0.4 * (1 - (m.wide || 0)), cf?.round ?? round),
    press: mix(Math.max(m.press || 0, press * 0.5 * (1 - (m.open || 0))), press),
    // (but shut lips hide them: an M under a grimace is still an M)
    teeth: mix(Math.max(m.teeth || 0, teeth * 0.7 * (1 - (m.press || 0))), teeth),
    tongue: mix(m.tongue || 0, 0),
  };
}
