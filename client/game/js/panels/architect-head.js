// THE ARCHITECT AT THE PIPE (the Collapse; plugins/prologue architectSpeaks): the last thing said to you before you go
// down. A head nearly nine metres tall (the close-up NPC head) comes down through the ceiling, drawn in nothing but cyan lines, hangs over you,
// says its piece in a voice like the floor talking, and goes back up. And the steel roller shutter over the pipe's
// mouth, shut until it has finished, rolling up into its drum when the server says so (`pipe_shutter`).
//
// freelook-view.js calls `collapseTick(r, now, eye)` every frame a room is walked in GLASS; it hangs the head on the
// room as 'headExtra' and the shutter as 'shutterExtra' (glass/interiors-near.js draws them with the room's other
// extras). Picture and voice only: the server decides when the shutter opens and moves you.
import { facing } from '../../../shared/room-layout.js';
import { mouthTrack, textTrack, mouthAt } from '../../../shared/lip-sync.js';   // its mouth moves to its own voice
import { headMesh, FACE, EYE, FACE_STYLES } from './actor-head.js';                                  // the close-up NPC head, drawn as wire
import { voiceDelivery } from '../../../shared/delivery.js';                             // each sentence's own reading

const HEAD = { rx: 3.4, ry: 4.4, rz: 3.7, hang: 5.0, from: 22 };   // metres: half-sizes (nearly 9 m tall), where its middle hangs, where it starts
// the pipe's own sizes (gl/room-decor.js pipe_mouth): bore R, flange out to FO, its face FZ out of the mouth
const PIPE = { R: 0.55, FO: 0.72, FZ: 0.07 };
const SLAT = 0.075, SH_OPEN_MS = 3200;

let mesh = null;
// when the head started back up (performance.now), for the shot looking up at it (tv-words.js); null while it's down
export let archHeadUpAt = null;
let speech = null;                                  // { t0, descend, step, n, end }
let shutter = { open: false, t: 0, now: true };     // shut by default: the server opens it
let lips = null;                                    // { track, t0 }: the line being voiced

// ── messages ─────────────────────────────────────────────────────────────────
export function architectHead(msg) {
  archHeadUpAt = null;
  const lines = Array.isArray(msg.lines) ? msg.lines : [];
  const descend = +msg.descend || 4000, step = +msg.step || 5000, t0 = performance.now();
  // each line's start after the head is down: the server's `at` (timed to the line's length), else every `step`
  const at = (i) => (Array.isArray(msg.at) && Number.isFinite(+msg.at[i]) ? +msg.at[i] : i * step);
  const laughMs = +msg.laugh || 0;
  // `end`: when it starts back up; `up`: how long the going up takes. The last line's laugh moves both to itself.
  // ⚠ Not at(lines.length): `at` has one entry per line, so that fell back to n × step (35 s for seven lines) and the
  // head went back up some 20 s before its last line (2026-12-03). The server sends the whole speech's length; failing
  // that, the last line's start and a generous 9 s for it. The last laugh (cackle) then sets the real end from the voice.
  const speechMs = +msg.speech > 0 ? +msg.speech : at(Math.max(0, lines.length - 1)) + 9000;
  speech = { t0, descend, step, n: lines.length, end: descend + speechMs + 2600, up: 3500 };
  bellsIn();
  // The voice (David, 2026-12-03): the In Between attendant's clarity (audio-engine.js 'chrome attendant': oq 0.65,
  // the 20 dB top shelf, bright 1, no ring or grit on the words) with a bass shelf under it and a slightly longer
  // tract, at a brisk pace so it has energy. Not under about 60 Hz, or its falls clip flat on ORACLE's floor.
  // It ends its sentences as hard as it starts them: the loudness fall is 1+0.5 dB (loudFall, postNuc), not 3+2, and
  // the final pitch fall is halved (nucFallK). Each sentence's reading comes from the server as `reads`.
  const voice = { f0: 76, fshift: 0.9, speed: 1.15, ring: 0, oq: 0.65, jitter: 0.003, breath: 0, lilt: 0.26, decl: 0.08,
    drive: 0, growl: 0, growl2: 0, natural: 1, mic: 0.6, bright: 1, hpcDb: 20, lowHz: 160, lowDb: 7, verb: 0.3,
    stressLen: 0.6, pause: 1.6, loudFall: 1, postNuc: 0.5, nucFallK: 0.5,
    vowels: { AE: { f: [740, 1720, 2420] } }, cons: { P: { asp: 80 } } };
  // Diction (David, 2026-12-17: "plan" came out "plen", and long lines mumbled). `stressLen` was 1.4, which cut every
  // unstressed vowel to half its length; 0.6 gives the small words theirs back. AE opens wider (F1 was 660) and P has
  // more breath after it, and the vast layer sits further under. Chosen with Whisper's likelihood of the script.
  const reads = Array.isArray(msg.reads) ? msg.reads : [];
  const glosses = Array.isArray(msg.gloss) ? msg.gloss : [];
  // Two layers (David's pick by ear, 2026-12-03): the voice made vast, its tract held 300 cents down, in a big stone
  // room, and over it the same words in a clear, dry voice with no ring or grit, so it's imposing and still legible.
  // ORACLE's 'layers' renders both from one timing, so they never drift apart.
  // The vast layer is the enigma: the tract 300 cents down with a little ring, grit and a sub-harmonic, in the stone
  // room, sitting under the clear one so it's felt rather than followed.
  const vast = { voice: { ...voice, ring: 0.2, drive: 0.1, growl: 0.05, growl2: 0.04 }, reverb: 0.35, gain: 0.2, mods: VAST_MODS };
  const clear = (v) => [{ voice: { ...v, ring: 0, drive: 0, growl: 0, growl2: 0 }, reverb: 0.08, gain: 1, mods: [] }];
  // One sentence at a time, queued with a pause between them, so it doesn't run its sentences together;
  // each is captioned at the foot of the screen while it's said.
  let freeAt = 0;                                   // performance.now() the queued voice runs out (no audio: our own estimate)
  lines.forEach((line, i) => setTimeout(() => {
    const lineReads = Array.isArray(reads[i]) ? reads[i] : [reads[i]];
    sentences(line).forEach((shown, k, all) => {
      const read = lineReads[k] || lineReads[0] || null;
      let text = spoken(shown);                     // the hidden words aren't voiced
      // the word it leans on, said in capitals (ORACLE reads an all-caps word as emphasis); the caption keeps its case
      for (const w of read?.stress || []) text = text.replace(new RegExp('\\b' + w + '\\b', 'i'), (m) => m.toUpperCase());
      let delivery = read ? voiceDelivery(read) : null;
      if (read?.slow && !delivery) delivery = { gain: 1, whisper: 0, fshift: 1, mul: {}, add: {} };
      if (read?.slow) delivery.mul.rate = (delivery.mul.rate ?? 1) / Math.max(0.5, Math.min(2, +read.slow));
      let res = null;
      const trace = [];
      try { res = window.AudioEngine?.speak?.(text, { channel: 'scene', seed: 'architect', voice, queue: true, gapMs: SENTENCE_GAP_MS, vary: 1, excite: +(read?.excite ?? 0.3), delivery, space: 'stone', trace, ...vast, layers: clear(voice) }); } catch { /* no audio */ }
      const now = performance.now();
      const at = res ? now + (+res.delay || 0) * 1000 : Math.max(now, freeAt ? freeAt + SENTENCE_GAP_MS : now);
      const dur = res ? (+res.duration || 0) * 1000 : text.length * 85;
      freeAt = at + dur;
      // the mouth follows the voice's own phonemes; with the sound off, the letters at a slow pace
      const track = res && trace.length ? mouthTrack(trace) : textTrack(text, 0.085);
      const gloss = (Array.isArray(glosses[i]) ? glosses[i] : []).filter((g) => new RegExp('\\b' + g[0] + '\\b').test(shown));
      setTimeout(() => { lips = { track, t0: performance.now() }; caption(shown, dur, gloss); }, at - now);
      // each double meaning shows through once, about where its word is said, with the head glitching over it
      for (const [w] of gloss) { const f = shown.indexOf(w) / shown.length; glitches.push({ a: at + dur * f + 250, b: at + dur * f + 1100, s: 0.85 }); }
      // every other sentence it wears somebody else's face for a moment, partway through
      if ((i + k) % 2 === 1) { const a = at + dur * (0.4 + 0.2 * ((i * 3 + k) % 3) / 2); masks.push({ a, b: a + 650 + 250 * (k % 2), i: i * 5 + k * 3 + 1 }); }
      // its worst line (a read marked `worst`, or one read hard) is where it holds together least
      if (read?.worst || +(read?.excite ?? 0) >= 0.4) worst.push({ a: at, b: at + dur, s: read?.worst ? 1 : 0.6 });
      // it glitches where its words do: over each {unsaid} and [glitched] word, at about where it falls in the sentence,
      // the unsaid ones hardest; and a small slip somewhere in most sentences besides
      for (const g of shown.matchAll(/\{[^}]*\}|\[[^\]]*\]/g)) {
        const f0 = g.index / shown.length, f1 = (g.index + g[0].length) / shown.length;
        glitches.push({ a: at + dur * f0 - 150, b: at + dur * f1 + 350, s: g[0][0] === '{' ? 1 : 0.75 });
      }
      if ((i * 3 + k) % 4 !== 3) { const a = at + dur * (0.2 + 0.6 * (((i * 7 + k * 5) % 9) / 9)); glitches.push({ a, b: a + 220, s: 0.4 }); }
      setTimeout(() => { if (capText === shown) caption(''); }, at - now + dur + CAPTION_HOLD_MS);   // held until the next replaces it
      // it finds itself a little funny, and only at the ends: a snicker after its first sentence and after its last,
      // a smirk in the face and a short, quiet "heh" through the nose. A read can still ask for one (`laugh: true`).
      const first = i === 0 && k === 0, last = i === lines.length - 1 && k === all.length - 1;
      // A serious reading (2026-12-03): no snicker after the first sentence; only the last laugh, as it goes.
      if ((last || read?.laugh) && read?.laugh !== false) {
        let lr = null;
        if (last && laughMs) { cackle(voice, freeAt, laughMs); return; }
        const ltext = 'Heh heh.';
        // (`sibyl: false`: the head's voice is ORACLE's own, and its seed is the login greeting's woman)
        try { lr = window.AudioEngine?.speak?.(ltext, { channel: 'scene', seed: 'architect', sibyl: false, voice: { ...voice, lilt: 0.3, speed: 1.15 }, queue: true, gapMs: 150, vary: 1, excite: 0.1, delivery: { gain: 0.6, whisper: 0.35, fshift: 1, mul: {}, add: {} }, reverb: 0.6, space: 'stone' }); } catch { /* no audio */ }
        const la = lr ? performance.now() + (+lr.delay || 0) * 1000 : freeAt + 150, ld = lr ? (+lr.duration || 0) * 1000 : 900;
        laughs.push({ a: la, b: la + ld, s: 0.55, jaw: false });
        freeAt = la + ld;
      }
    });
  }, descend + at(i)));
}

// THE BELLS (David, 2026-12-03): "The Architect's Floor (30s Bell Loop)", looped in the music slot. They fade in as
// the head starts down and out over its rise (collapseTick), and only stop the music if it's still the bells.
const BELLS = Object.freeze({ id: 'architect_head_bells', recording: '/assets/music/the-architects-floor-bells.opus', gain: 2 });
function bellsIn() { try { window.AudioEngine?.fadeTo?.(BELLS, 3); } catch { /* no audio */ } }
function bellsOut(sec) { try { window.AudioEngine?.fadeOutMusic?.(Math.max(1, sec), BELLS.id); } catch { /* no audio */ } }

const VAST_MODS = [{ id: 'big', type: 'seq', steps: [-1], rate: 1, to: [{ param: 'formant', amount: 300 }] }];   // the vast layer's tract, 300 cents down

// THE LAST LAUGH (maniacal, David 2026-12-17): it starts as a chuckle it can't hold in, climbs run over run to a shriek,
// gasps, goes off again harder, and breaks down into a low cackle as the ceiling has it. The head starts up as the laugh
// starts. Run-on words ("hahaha") so the pulses come at a laugh's own rate, not a sentence's. `p` is pitch against the
// voice, `rise` how far a run climbs (0 to 1), `g` loudness, `s` speed, `w` breath, `x` how hard it's thrown, `gap` the
// ms before it. The vast layer sits under it as it does under the words.
export const CACKLE = Object.freeze([
  { t: 'Heh heh heh.', p: 1, rise: 0, g: 0.9, s: 0.95, w: 0.25, x: 0.1, gap: 160 },
  { t: 'Hehehehehe!', p: 1.2, rise: 0.25, g: 1, s: 0.95, w: 0.12, x: 0.3, gap: 90 },
  { t: 'Hahahahaha!', p: 1.5, rise: 0.35, g: 1, s: 1, w: 0.04, x: 0.5, gap: 60 },
  { t: 'HAHAHAHAHAHA!', p: 1.75, rise: 0.4, g: 1.1, s: 0.95, w: 0.02, x: 0.7, gap: 50 },
  { t: 'Hah.', p: 1.3, rise: 0.3, g: 1.2, s: 1, w: 1, x: 0, gap: 60 },                  // the gasp
  { t: 'Hahahahahahaha!', p: 1.95, rise: 0.3, g: 1.1, s: 1.08, w: 0.03, x: 0.8, gap: 40 },
  { t: 'HA! HA! HA!', p: 1.35, rise: 0, g: 1.15, s: 0.9, w: 0.02, x: 0.6, gap: 120 },      // each one barked
  { t: 'Hahahahaha...', p: 1.1, rise: 0, g: 1, s: 0.95, w: 0.1, x: 0.3, gap: 200 },
  { t: 'Hehehehe...', p: 0.9, rise: 0, g: 0.8, s: 0.85, w: 0.2, x: 0.1, gap: 260 },
  { t: 'Heh heh.', p: 0.75, rise: 0, g: 0.5, s: 0.75, w: 0.3, x: 0, gap: 340 },
]);
// One burst's speak() options; `voice` is the speech's own.
export function cackleOpts(voice, b, k) {
  const f = k / (CACKLE.length - 1);              // 0 at the first burst, 1 at the last
  const v = { ...voice, f0: voice.f0 * b.p, lilt: 0.35, decl: b.rise ? -b.rise : 0.25, speed: voice.speed * b.s, breath: 0.4 * b.w, jitter: 0.012, pause: 0.6 };
  return { channel: 'scene', seed: 'architect', queue: true, gapMs: b.gap, vary: 0.8, voice: { ...v, ring: 0.2, drive: 0.15, growl: 0.06 + 0.06 * f, growl2: 0.05 },
    excite: b.x, delivery: { gain: b.g, whisper: b.w, fshift: 1, mul: {}, add: {} }, reverb: 0.5 + 0.4 * f, space: 'stone',
    layers: [{ voice: v, reverb: 0.1 + 0.3 * f, gain: 1, mods: [] }], mods: VAST_MODS };
}
// ⚠ One burst is queued at a time, as the one before it is ending: the voice channel holds three waiting lines and drops
// the rest without a word (QUEUE_MAX), so queueing the lot at once played the first three and lost everything after.
function cackle(voice, freeAt, laughMs) {
  const cur = speech;
  if (!cur) return;
  const burst = (k, free) => {
    if ((speech && speech !== cur) || k >= CACKLE.length) return;   // (speech is null once the head is gone, and it's still laughing)
    const b = CACKLE[k];
    let lr = null;
    try { lr = window.AudioEngine?.speak?.(b.t, cackleOpts(voice, b, k)); } catch { /* no audio */ }
    const now = performance.now();
    const la = lr ? now + (+lr.delay || 0) * 1000 : Math.max(now, free + b.gap), ld = lr ? (+lr.duration || 0) * 1000 : laughMs / CACKLE.length;
    if (!k) { cur.end = Math.max(0, la - cur.t0); cur.up = 2200; }   // a quick rise: the cackle trails after it, not the head after the cackle
    laughs.push({ a: la, b: la + ld, s: Math.max(0.35, Math.min(1, b.g)), jaw: b.g > 0.4 });   // the mouth thrown wide on the big runs
    setTimeout(() => burst(k + 1, la + ld), Math.max(0, la + ld - 250 - now));
  };
  burst(0, freeAt);
}

const SENTENCE_GAP_MS = 650, CAPTION_HOLD_MS = 4000;

// ── the face it pulls ────────────────────────────────────────────────────────
// Laughs are windows of performance.now(); everything else follows the voice and a slow drift of its own, so the
// face is never still while it talks: brows up on the stresses, knitted between, one cocked, the cheeks and the
// corners of the mouth pulled up into a grin, the eyes screwed up when it laughs.
let laughs = [];
let glitches = [];                                  // { a, b, s }: windows of performance.now() it glitches in
function glitchAt(now) {
  glitches = glitches.filter((w) => now < w.b + 300);
  let k = 0;
  for (const w of glitches) k = Math.max(k, Math.min(sm((now - w.a) / 80), 1 - sm((now - w.b) / 250)) * w.s);
  return k;
}
let worst = [];                                   // { a, b, s }: windows of performance.now() it comes apart in
function worstAt(now) {
  worst = worst.filter((w) => now < w.b + 2500);
  let k = 0;
  for (const w of worst) k = Math.max(k, Math.min(sm((now - w.a) / 900), 1 - sm((now - w.b) / 2000)) * w.s);
  return k;
}
const sm =(x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
function exprAt(now, M) {
  let laugh = 0, jaw = 0;
  laughs = laughs.filter((w) => now < w.b + 1000);
  for (const w of laughs) {
    const e = Math.min(sm((now - w.a) / 180), 1 - sm((now - w.b) / 500)) * w.s;
    if (e > laugh) laugh = e;
    if (w.jaw && e > jaw) jaw = e;
  }
  const talk = M.open || 0, live = speech ? 1 : 0;
  const shake = Math.abs(Math.sin(now / 1000 * Math.PI * 4.6));
  return {
    laugh,
    laughJaw: jaw * (0.35 + 0.55 * shake),
    smile: Math.min(1, 0.75 + 0.12 * Math.sin(now / 2300) + 0.5 * laugh),   // the mask: a fixed wide grin, wider when it laughs
    brow: live * (0.9 * talk + 0.7 * laugh + 0.25 * Math.max(0, Math.sin(now / 1700))),
    furrow: live * (1 - laugh) * sm((Math.sin(now / 3100) - 0.2) / 0.6),
    cock: live * (0.5 + 0.5 * Math.sin(now / 4300)),
    squint: Math.min(1, 0.95 * laugh + 0.2 * live),
    sneer: live * (1 - laugh) * 0.5 * (1 + Math.sin(now / 5300)),
  };
}
// moves a point of the face (head metres, before age()) by the expression; lid: 1 upper lid, -1 lower lid
function rig(x, y, z, X, lid) {
  if (!X) return [x, y, z];
  const ax = Math.abs(x), sx = x < 0 ? -1 : 1, g = (cx, cy, wx, wy) => Math.exp(-(((ax - cx) / wx) ** 2) - (((y - cy) / wy) ** 2));
  // the brows: up, the inner ends knitted down and in, the right one cocked higher
  const gb = g(0.035, FACE.browY, 0.035, 0.009), inner = Math.exp(-((ax / 0.02) ** 2));
  y += gb * (0.0055 * X.brow + (sx > 0 ? 0.003 * X.cock : 0)) - gb * inner * 0.004 * X.furrow;
  x -= sx * gb * inner * 0.0025 * X.furrow;
  // the lids screwed up
  if (lid === 1) y -= 0.0035 * X.squint;
  if (lid === -1) y += 0.0028 * X.squint;
  // the cheeks pushed up and out by the grin, the corners of the mouth drawn up and back, one side further (the sneer)
  const gc = g(0.042, FACE.eyeY - 0.03, 0.018, 0.014);
  y += gc * 0.005 * X.smile; z += gc * 0.003 * X.smile;
  const gm = g(0.03, FACE.mouthY, 0.014, 0.012), side = 1 + (sx > 0 ? 0.6 * X.sneer : -0.3 * X.sneer);
  y += gm * 0.006 * X.smile * side; x += sx * gm * 0.004 * X.smile;
  return [x, y, z];
}
function sentences(line) {
  return (String(line).match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [line]).map((s) => s.trim()).filter(Boolean);
}

// ── captions ─────────────────────────────────────────────────────────────────
// Each sentence captioned at the foot of the screen (styles.css .architect-caption, over every floating window), its
// words lit as they're said over the line's length. A word in {braces} is one it doesn't say aloud: left out of the
// voice, and shown breaking up, mostly noise, the real word showing through now and then. A word in [brackets] is
// said aloud but glitches the same way in the caption, showing through more often.
const GLYPHS = '#%&@$*/\<>[]{}=+?!01▓▒░█▀▄';
let capEl = null, capText = '', capTimer = 0, capGlitch = 0;   // capGlitch: how hard the head is glitching now (collapseTick)
const spoken = (text) => text.replace(/\[([^\]]*)\]/g, '$1').replace(/\{[^}]*\}/g, ' ').replace(/\s+([,.!?;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
function caption(text, dur = 0, gloss = []) {
  capText = text;
  clearInterval(capTimer);
  if (!capEl) {
    capEl = document.createElement('div');
    capEl.className = 'architect-caption';
    capEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(capEl);
  }
  if (!text) { capEl.classList.remove('on'); return; }
  capEl.textContent = '';
  const words = [], hid = [];
  for (const part of text.split(/(\{[^}]*\}|\[[^\]]*\])/)) {
    if (!part) continue;
    if (part[0] === '{' || part[0] === '[') {
      const real = part.slice(1, -1), el = document.createElement('span');
      el.className = 'hid'; el.dataset.real = real; if (part[0] === '[') el.dataset.said = '1'; el.setAttribute('aria-hidden', 'true');
      capEl.append(el); hid.push(el);
      continue;
    }
    for (const tok of part.split(/(\s+)/)) {
      if (!tok) continue;
      if (/^\s+$/.test(tok)) { capEl.append(tok); continue; }
      const el = document.createElement('span'); el.className = 'w'; el.textContent = tok;
      const gl = gloss.find((g) => tok.replace(/[^\w']/g, '') === g[0]);
      if (gl) { el.dataset.alt = tok.replace(gl[0], gl[1]); el.dataset.altAt = String(words.length); }
      capEl.append(el); words.push(el);
    }
  }
  capEl.classList.add('on');
  const t0 = performance.now(), span = Math.max(400, dur * 0.92);
  let n = 0;
  const tick = () => {
    const f = (performance.now() - t0) / span;
    words.forEach((w, i) => w.classList.toggle('said', f >= i / Math.max(1, words.length)));
    // while the head glitches its plain words break up too, a few at a time, and the line slips sideways
    if (n % 3 === 0) {
      const g = capGlitch;
      for (const w of words) {
        w.dataset.real ??= w.textContent;
        // a double meaning: just after the word is said its other sense shows through for most of a second
        if (w.dataset.alt) {
          const lit = f - (+w.dataset.altAt) / Math.max(1, words.length);
          const on = lit > 0.02 && lit < 0.02 + 900 / span;
          w.classList.toggle('alt', on);
          if (on) { w.textContent = Math.random() < 0.85 ? w.dataset.alt : w.dataset.real; continue; }
        }
        const hit = g > 0.05 && Math.random() < 0.28 * g;
        w.textContent = hit ? Array.from(w.dataset.real, (c) => (Math.random() < 0.6 ? GLYPHS[(Math.random() * GLYPHS.length) | 0] : c)).join('') : w.dataset.real;
      }
      capEl.style.transform = g > 0.05 ? 'translateX(calc(-50% + ' + ((Math.random() - 0.5) * 14 * g).toFixed(1) + 'px))' : '';
    }
    // the hidden words change slowly (every ~0.6 s), never a fast flicker
    if (n++ % 10) return;
    for (const el of hid) {
      const real = el.dataset.real, show = Math.random() < (el.dataset.said ? 0.35 : 0.12);
      el.classList.toggle('real', show);
      el.textContent = show ? real : Array.from(real, (c) => (c === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join('');
    }
  };
  tick();
  capTimer = setInterval(tick, 60);
}

// whether the pipe's mouth is open (the shutter up or most of the way): pipe-goo.js runs its drip only then
export function pipeMouthOpen() {
  if (!shutter.open) return false;
  return shutter.now || performance.now() - shutter.t > SH_OPEN_MS * 0.7;
}

export function pipeShutter(msg) {
  shutter = { open: !!msg.open, t: performance.now(), now: !!msg.now };
}

// ── the head ─────────────────────────────────────────────────────────────────
// The close-up NPC head (actor-head.js headMesh at HEAD_HD, the sculpted face: brow, sockets, nose, lips, modelled
// ears), scaled up to nearly nine metres and drawn as its own wire, one colour, cut off under the jaw: no neck, it
// floats. Each triangle's longest edge is the diagonal of a quad and is left out, so the lines read as the mesh's rows
// and columns. Over the wire, brighter and thicker: two eyes sunk under their lids (no iris), the nose's ridge and wings, and the
// lips, which open and shape to the voice (drawFeatures).
let wire = null;                                    // { P, E, lipY, chinY }: the mesh's points and the edges drawn
function wireOf() {
  if (wire) return wire;
  const h = headMesh('hd', 'sculpt'), P = h.P, I = h.I, seen = new Set(), E = [];
  const d2 = (a, b) => (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2;
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]], L = [d2(v[0], v[1]), d2(v[1], v[2]), d2(v[2], v[0])];
    const skip = L.indexOf(Math.max(...L));
    for (let k = 0; k < 3; k++) {
      if (k === skip) continue;
      const a = v[k], b = v[(k + 1) % 3];
      if (P[a * 3 + 1] < NECK_Y || P[b * 3 + 1] < NECK_Y) continue;   // the neck
      const key = a < b ? a * 65536 + b : b * 65536 + a;
      if (!seen.has(key)) { seen.add(key); E.push(a, b); }
    }
  }
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 1; i < P.length; i += 3) if (P[i] >= NECK_Y) { y0 = Math.min(y0, P[i]); y1 = Math.max(y1, P[i]); }
  // the face's surface depth at (x, y): the frontmost point of the mesh near it
  const surf = (x, y) => { let z = 0; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i] - x) < 0.005 && Math.abs(P[i + 1] - y) < 0.005 && P[i + 2] > z) z = P[i + 2]; return z; };
  const ridge = [];
  for (let y = FACE.browY - 0.006; y >= FACE.noseBaseY + 0.001; y -= 0.003) ridge.push([0, y, surf(0, y) + 0.001]);
  // the nose's sides: from beside the bridge, widening down to the wings
  const sides = [-1, 1].map((sx) => { const o = []; for (let y = FACE.eyeY - 0.012; y >= FACE.noseBaseY + 0.004; y -= 0.003) { const f = (FACE.eyeY - 0.012 - y) / (FACE.eyeY - 0.016 - FACE.noseBaseY); const x = sx * (0.005 + 0.006 * f * f); o.push([x, y, surf(x, y) + 0.001]); } return o; });
  const wings = [];
  for (let x = -0.011; x <= 0.0111; x += 0.0022) wings.push([x, FACE.noseBaseY + 0.002 + 0.003 * (x / 0.011) ** 2, surf(x, FACE.noseBaseY + 0.002) + 0.001]);
  const lipZ = [];
  for (let i = 0; i <= LIP_N; i++) { const x = -0.03 + 0.06 * i / LIP_N; lipZ.push(surf(x, FACE.mouthY) + 0.002); }
  // the eyes: each globe sunk in its socket and seen only through an almond between two lids. The lids sit on the
  // globe (or the skin, whichever is in front), the upper one higher and fuller, with a fold above it.
  const eyes = [-1, 1].map((sx) => {
    const cx = sx * EYE.man.x, cy = EYE.y, cz = surf(cx, cy) - 0.0055;
    const ballZ = (x, y) => cz + Math.sqrt(Math.max(0, EYE_R * EYE_R - (x - cx) ** 2 - (y - cy) ** 2));
    const A = EYE_R * 1.7, UP = 0.0062, LO = 0.0048, N = 16, TILT = 0.0035;   // the mask's eyes: long almonds, the outer corners raised
    const up = (u) => cy + 0.0006 + TILT * u * sx + UP * (1 - u * u) * (1 - 0.15 * u * sx);  // the upper lid peaks a little toward the nose
    const lo = (u) => cy - 0.0004 + TILT * u * sx - LO * (1 - u * u) ** 0.8;
    const lidPt = (u, y, lift) => { const x = cx + u * A; return [x, y, Math.max(ballZ(x, y), surf(x, y)) + lift]; };
    const span = (f, lift) => Array.from({ length: N + 1 }, (_, i) => { const u = -1 + 2 * i / N; return lidPt(u, f(u), lift); });
    const upper = span(up, 0.0012), lower = span(lo, 0.0012);
    const fold = span((u) => up(u) + 0.0032 * (1 - 0.4 * u * u), 0.0008).slice(2, N - 1);
    for (const p of upper) p.lid = 1; for (const p of fold) p.lid = 1; for (const p of lower) p.lid = -1;
    // the visible globe: a few rows across the opening, each clipped to the lids and laid on the sphere
    const rows = [];
    for (const t of [0.3, 0.5, 0.7]) {
      const o = [];
      for (let i = 0; i <= N; i++) { const u = -0.92 + 1.84 * i / N, y = lo(u) + t * (up(u) - lo(u)), x = cx + u * A; o.push([x, y, ballZ(x, y)]); }
      rows.push(o);
    }
    for (const u of [-0.45, 0, 0.45]) {
      const o = [], x = cx + u * A;
      for (let k = 0; k <= 6; k++) { const y = lo(u) + (up(u) - lo(u)) * (0.08 + 0.84 * k / 6); o.push([x, y, ballZ(x, y)]); }
      rows.push(o);
    }
    // the fill: rows from the lower lid to the upper laid on the globe, filled solid black between them
    const fill = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, o = [];
      for (let i = 0; i <= N; i++) { const u = -1 + 2 * i / N, y = lo(u) + t * (up(u) - lo(u)), x = cx + u * A; o.push([x, y, Math.max(ballZ(x, y), surf(x, y)) + 0.0009]); }
      fill.push(o);
    }
    return { upper, lower, fold, rows, fill };
  });
  // the brows: straight and heavy, low over the eyes, the inner ends pulled down into a scowl; three strokes each for weight
  const brows = [];
  for (const sx of [-1, 1]) for (const dy of [-0.0014, 0, 0.0014]) {
    const o = [];
    for (let i = 0; i <= 12; i++) {
      const f = i / 12, x = sx * (0.011 + 0.042 * f), y = FACE.browY - 0.0025 + 0.004 * Math.sin(f * 2.4) - 0.003 * (1 - f) ** 2 + dy * (1 - 0.5 * f);
      o.push([x, y, surf(x, y) + 0.0015]);
    }
    brows.push(o);
  }
  // the moustache over the upper lip and the goatee down the chin, as hatching: short strokes, thick in the middle
  const hair = [];
  for (let i = -6; i <= 6; i++) {
    const x = i * 0.0042, ya = FACE.mouthY + 0.0062, yb = FACE.mouthY + 0.0115 - 0.0025 * (i / 6) ** 2;
    hair.push([[x * 1.05, ya, surf(x, ya) + 0.002], [x, yb, surf(x, yb) + 0.0015]]);
  }
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.0045, ya = FACE.mouthY - 0.0085, yb = FACE.chinY - 0.009 + 0.004 * (i / 4) ** 2;
    hair.push([[x, ya, surf(x, ya) + 0.002], [x * 1.12, yb, surf(x * 1.12, yb) + 0.002]]);
  }
  for (const sx of [-1, 1]) {                          // the corners of the moustache running down beside the mouth into the goatee
    const o = [];
    for (let k = 0; k <= 6; k++) { const f = k / 6, x = sx * (0.029 - 0.006 * f), y = FACE.mouthY + 0.006 - 0.018 * f; o.push([x, y, surf(x, y) + 0.002]); }
    hair.push(o);
  }
  wire = { P, E: new Uint32Array(E), mid: (y0 + y1) / 2, scale: (HEAD.ry * 2) / (y1 - y0), ridge, wings, lipZ, eyes, sides, brows, hair };
  return wire;
}
// the mouth's line on the sculpted head (FACE: the face runs y 1.515..1.765), and the chin under it
const LIP_Y = 1.562, CHIN_Y = 1.528;
const NECK_Y = 1.529;                              // under this the mesh is neck (its sparse rings), left out
const LIP_N = 16, EYE_R = 0.0095;                   // segments across the lips; an eyeball's radius (head metres)

// The sculpt reads young at this size: a short lower face and a soft brow. age() lengthens the face under the eyes,
// widens the jaw toward the chin and pushes the brow ridge out, in head metres, for the wire and the features alike.
function age(x, y, z) {
  const d = FACE.eyeY - y;
  // David's face: long and lean, a long straight nose standing well out, narrow cheeks, a squarer jaw at the chin
  const n = (FACE.eyeY - y) / (FACE.eyeY - FACE.noseBaseY);
  if (z > 0 && n > 0 && n < 1.15) z += 0.0015 * Math.sin(Math.min(1, n) * Math.PI * 0.85) * Math.max(0, 1 - Math.abs(x) / 0.016);
  if (d > 0) { const f = Math.min(1, d / 0.08); y = FACE.eyeY - d * 1.22; x *= 1 + 0.06 * f * f - 0.07 * Math.sin(Math.min(1, d / 0.05) * Math.PI) * Math.min(1, Math.abs(x) / 0.04); z += 0.004 * f * Math.max(0, z / 0.08); }
  x *= 0.95;
  // the mask: under the mouth the face runs on down into a long, pointed chin, the jaw drawing in to it
  const dm = FACE.mouthY + 0.01 - y;
  if (dm > 0) { const f = Math.min(1, dm / 0.07); y -= dm * 0.16; x *= 1 - 0.22 * f * f; }
  // a smaller nose: the sculpt's own nose pressed back into the face and narrowed
  { const gn = Math.exp(-((x / 0.014) ** 2) - (((y - (FACE.eyeY + FACE.noseBaseY) / 2) / 0.026) ** 2)); if (z > 0) { z -= 0.005 * gn; x *= 1 - 0.25 * gn; } }
  // wide through the cheeks and mouth, so the grin sits inside the face, then drawing in to the chin
  { const gm = Math.exp(-(((y - FACE.mouthY - 0.008) / 0.035) ** 2)); x *= 1.04 + 0.1 * gm; }
  // gaunt: hollow cheeks under a high, hard cheekbone, sunk temples, deep sockets, a thin face over the skull
  if (z > 0) {
    const ax = Math.abs(x), g = (c, s) => Math.exp(-(((ax - c[0]) / s[0]) ** 2) - (((y - c[1]) / s[1]) ** 2));
    z -= 0.011 * g([0.046, FACE.mouthY + 0.012], [0.017, 0.017]);           // the hollow of the cheek
    z += 0.004 * g([0.05, FACE.eyeY - 0.02], [0.016, 0.006]);               // the cheekbone
    z -= 0.006 * g([EYE.man.x, FACE.eyeY], [0.017, 0.011]);                 // the sockets
    x -= Math.sign(x) * 0.005 * g([0.068, FACE.eyeY + 0.03], [0.02, 0.03]); // the temples
    x -= Math.sign(x) * 0.004 * g([0.06, FACE.mouthY], [0.02, 0.02]);       // a narrower lower face
  }
  const b = Math.max(0, 1 - Math.abs(y - FACE.browY) / 0.012);
  if (z > 0) z += 0.006 * b * Math.min(1, z / 0.06);
  return [x, y, z];
}
const INK = '#050506';                              // the eyes' black
// It hangs in a fog: the wire is only a little darker than the void's haze, the near side a touch darker than the far,
// so the eyes, the lit grin and the sparks are most of what you see of it.
const FOG = ['#222c30', '#2a3539', '#323e43', '#39464b', '#404e53', '#47555a', '#4d5c61', '#536368'];

// ── faces under the face ────────────────────────────────────────────────────
// The other sculpted heads share this mesh's topology, so the wire can blend into one and back: it wears people.
// Only heads with the same vertex count are used (a soft head's neck can differ).
const MASKS = Object.keys(FACE_STYLES).filter((k) => k.startsWith('sculpt') && k !== 'sculpt');
const maskP = new Map();
function maskOf(i) {
  const style = MASKS[((i % MASKS.length) + MASKS.length) % MASKS.length];
  if (!maskP.has(style)) { let Q = null; try { Q = headMesh('hd', style).P; } catch { /* none */ } maskP.set(style, Q && Q.length === wireOf().P.length ? Q : null); }
  return maskP.get(style);
}
let masks = [];                                     // { a, b, i }: windows of performance.now() it wears head i
function maskAt(now) {
  masks = masks.filter((w) => now < w.b + 400);
  for (const w of masks) {
    const m = Math.min(sm((now - w.a) / 260), 1 - sm((now - w.b) / 320));
    if (m > 0.001) { const Q = maskOf(w.i); if (Q) return { Q, m }; }
  }
  return null;
}

// small hashes for the crackle and the coming apart: the same edge or group always gets the same numbers
const hash = (n) => { n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const GROUP = 24;                                   // edges that come away together, as one shard

function drawHead(b, W, now, M, flick, eye, XP, FX) {
  const { quad, lin, MAT } = mesh, E = MAT.EMISSIVE;
  const line = lin(FOG[1]), fogs = FOG.map(lin);
  const { P, E: ED, mid, scale } = wireOf(), n = P.length / 3;
  const r = 0.012;                                 // metres: half a line's width
  const mask = maskAt(now), gl = FX?.glitch || 0, gen = Math.floor(now / 110);
  // every point into the world once, the jaw dropped to open the mouth: below the lips, at the front, most at the chin
  const X = new Float32Array(n * 3), hole = new Uint8Array(n);
  const sm0 = XP?.smile || 0, mw = 0.028 * (1 + 0.18 * sm0);
  for (let i = 0; i < n; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    // the grin is a gap in the wire: points between the lips, curving up at the corners as the lips do, are cut out
    { const u = x / mw, yc = FACE.mouthY - 0.002 + 0.006 * sm0 * u ** 4; if (z > 0.03 && Math.abs(u) < 1 && Math.abs(y - yc) < 0.0045 * (1 - u * u) ** 0.5) hole[i] = 1; }
    if (mask) { const Q = mask.Q, m = mask.m; x += (Q[i * 3] - x) * m; y += (Q[i * 3 + 1] - y) * m; z += (Q[i * 3 + 2] - z) * m; }
    if (z > 0) [x, y, z] = rig(x, y, z, XP);
    const open = Math.max(0.4, M.open || 0);   // the grin never shuts, so the jaw always hangs a little
    if (y < LIP_Y && z > 0) {
      const dn = Math.min(1, (LIP_Y - y) / 0.012) * Math.min(1, Math.max(0, (y - CHIN_Y + 0.03) / 0.03)) * Math.min(1, z / 0.06);
      y -= 0.011 * open * dn;
    }
    [x, y, z] = age(x, y, z);
    // the glitch: the head cut into horizontal bands and some bands thrown sideways, re-cut every ~110 ms
    let sx = 0;
    if (gl > 0.02) { const band = Math.floor((y - mid) * scale / 0.45), h = hash(band * 131 + gen * 7); if (h < 0.18 + 0.3 * gl) sx = gl * 1.6 * (hash(band * 17 + gen) - 0.5); }
    const w = W(x * scale + sx, (y - mid) * scale, z * scale);
    X[i * 3] = w[0]; X[i * 3 + 1] = w[1]; X[i * 3 + 2] = w[2];
  }
  // each edge a flat strip turned to the eye: a quarter of a round rod's cost, and the head has ~13k of them
  const ex = eye ? eye[0] : X[0], ey = eye ? eye[1] : X[1] + 10, ez = eye ? eye[2] : X[2];
  // coming apart: shards of the wire drift off along their own line and come back, more of them and further the
  // less it holds itself together (FX.dis, 0..1, highest on its worst line). Slow, so nothing flickers.
  const dis = FX?.dis || 0, ox = [0, 0, 0];
  const shard = (e) => {
    const g = (e / 2 / GROUP) | 0, h0 = hash(g * 3 + 1);
    if (h0 > dis * 0.6) return null;
    const s = Math.sin(now / (900 + 700 * hash(g * 3 + 2)) + 6.28 * hash(g * 3 + 3)), k = dis * Math.max(0, s) ** 2 * (0.6 + 1.6 * hash(g));
    const u = hash(g * 7 + 5) * 6.283, v = Math.acos(2 * hash(g * 7 + 6) - 1);
    ox[0] = k * Math.sin(v) * Math.cos(u); ox[1] = k * Math.cos(v); ox[2] = k * Math.sin(v) * Math.sin(u);
    return ox;
  };
  let d0 = Infinity, d1 = 0;
  for (let i = 0; i < n; i += 7) { const d = Math.hypot(X[i * 3] - ex, X[i * 3 + 1] - ey, X[i * 3 + 2] - ez); if (d < d0) d0 = d; if (d > d1) d1 = d; }
  const dk = (FOG.length - 1) / Math.max(0.1, d1 - d0);
  // far to near: it's drawn over the room with no depth test (gl/interiors.js `over`), so its back must go down first
  const ne = ED.length / 2, ord = new Uint32Array(ne), dist = new Float32Array(ne);
  for (let k = 0; k < ne; k++) { const a = ED[k * 2] * 3; ord[k] = k; dist[k] = (X[a] - ex) ** 2 + (X[a + 1] - ey) ** 2 + (X[a + 2] - ez) ** 2; }
  ord.sort((p, q) => dist[q] - dist[p]);
  for (let k = 0; k < ne; k++) {
    const e = ord[k] * 2;
    if (hole[ED[e]] || hole[ED[e + 1]]) continue;
    const a = ED[e] * 3, c = ED[e + 1] * 3;
    let Ax = X[a], Ay = X[a + 1], Az = X[a + 2], Bx = X[c], By = X[c + 1], Bz = X[c + 2];
    const o = dis > 0.01 ? shard(e) : null;
    if (o) { Ax += o[0]; Ay += o[1]; Az += o[2]; Bx += o[0]; By += o[1]; Bz += o[2]; }
    const dx = Bx - Ax, dy = By - Ay, dz = Bz - Az, vx = Ax - ex, vy = Ay - ey, vz = Az - ez;
    let wx = dy * vz - dz * vy, wy = dz * vx - dx * vz, wz = dx * vy - dy * vx;
    const l = Math.hypot(wx, wy, wz) || 1; wx *= r / l; wy *= r / l; wz *= r / l;
    const vl = Math.hypot(vx, vy, vz) || 1;
    quad(b, [Ax + wx, Ay + wy, Az + wz], [Ax - wx, Ay - wy, Az - wz], [Bx - wx, By - wy, Bz - wz], [Bx + wx, By + wy, Bz + wz], [-vx / vl, -vy / vl, -vz / vl], fogs[Math.max(0, Math.min(FOG.length - 1, Math.round((vl - d0) * dk)))], E);
  }
  drawFeatures(b, W, M, mid, scale, line, E, ex, ey, ez, XP);
  crackle(b, X, ED, now, ex, ey, ez, FX);
}

// ── the crackle ─────────────────────────────────────────────────────────────
// Energy running over the black wire: bolts that walk the mesh from point to joined point, now and then forking, each
// a bright core over a wider coloured glow, living a fifth of a second or so on its own clock (never all at once,
// never a flash). More and longer while it talks, and a storm of them while it glitches (FX.glitch).
let adj = null;                                     // each point's neighbours along the drawn edges
function adjOf(ED, n) {
  if (adj && adj.n === n) return adj;
  const L = Array.from({ length: n }, () => []);
  for (let e = 0; e < ED.length; e += 2) { L[ED[e]].push(ED[e + 1]); L[ED[e + 1]].push(ED[e]); }
  const used = []; for (let i = 0; i < n; i++) if (L[i].length) used.push(i);
  adj = { L, used, n };
  return adj;
}
function crackle(b, X, ED, now, ex, ey, ez, FX) {
  const { quad, lin, MAT } = mesh, E = MAT.EMISSIVE;
  const talk = FX?.talk || 0, dis = FX?.dis || 0, gl = FX?.glitch || 0;
  const { L, used } = adjOf(ED, X.length / 3);
  // enough of them, all the time, that the sparks draw its shape out of the fog; in the room grid's own light
  const N = Math.round(90 + 60 * talk + 30 * dis + 110 * gl);
  const hot = (h, k) => lin(h).map((v) => v * k);   // over 1, as a lamp's is, so the sparks burn in the grid's colour and never read dark
  const core = [hot('#f4ffff', 2.5), hot('#dcfbff', 2.5), hot('#c8f4fa', 2.5)], glow = [hot('#6fd8e6', 2.2), hot('#4fc4d6', 2.2), hot('#8fe6ef', 2.2)];
  const strip = (A, B, r, col, lift) => {
    const vx = A[0] - ex, vy = A[1] - ey, vz = A[2] - ez, vl = Math.hypot(vx, vy, vz) || 1;
    const lx = -vx / vl * lift, ly = -vy / vl * lift, lz = -vz / vl * lift;   // lifted toward the eye, off the wire
    const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2];
    let wx = dy * vz - dz * vy, wy = dz * vx - dx * vz, wz = dx * vy - dy * vx;
    const l = Math.hypot(wx, wy, wz) || 1; wx *= r / l; wy *= r / l; wz *= r / l;
    quad(b, [A[0] + wx + lx, A[1] + wy + ly, A[2] + wz + lz], [A[0] - wx + lx, A[1] - wy + ly, A[2] - wz + lz], [B[0] - wx + lx, B[1] - wy + ly, B[2] - wz + lz], [B[0] + wx + lx, B[1] + wy + ly, B[2] + wz + lz], [-vx / vl, -vy / vl, -vz / vl], col, E);
  };
  const P = (i) => [X[i * 3], X[i * 3 + 1], X[i * 3 + 2]];
  for (let k = 0; k < N; k++) {
    const life = 140 + 260 * hash(k * 13 + 1), off = life * hash(k * 13 + 2);
    const gen = Math.floor((now + off) / life), f = ((now + off) % life) / life;
    const seed = k * 7919 + gen * 104729;
    const fade = Math.sin(Math.PI * f);              // grows and dies smoothly over its life
    if (fade < 0.12) continue;
    const c = (hash(seed + 2) * 3) | 0, len = 6 + ((hash(seed + 1) * (10 + 14 * talk + 16 * gl)) | 0);
    // a bolt grows along its walk over the first half of its life, then burns out
    const shown = Math.max(2, Math.round(len * Math.min(1, f * 2.2)));
    const walk = (start, steps, sd, w) => {
      let i = start, prev = -1, A = P(i);
      for (let j = 0; j < steps; j++) {
        const nb = L[i]; if (!nb.length) break;
        let nxt = nb[(hash(sd + j * 17) * nb.length) | 0];
        if (nxt === prev && nb.length > 1) nxt = nb[(nb.indexOf(nxt) + 1) % nb.length];
        const B = P(nxt), jit = 0.06 + 0.12 * gl;
        const M = [0, 1, 2].map((d) => (A[d] + B[d]) / 2 + jit * (hash(sd + j * 31 + d) - 0.5));   // a kink midway
        for (const [p, q] of [[A, M], [M, B]]) { strip(p, q, (0.05 + 0.03 * gl) * w * fade, glow[c], 0.03); strip(p, q, 0.016 * w * fade, core[c], 0.05); }
        if (w > 0.6 && hash(sd + j * 53) < 0.07 + 0.1 * gl) walk(nxt, 3 + ((hash(sd + j) * 5) | 0), sd + 999 + j, w * 0.6);   // a fork
        prev = i; i = nxt; A = B;
      }
    };
    walk(used[(hash(seed) * used.length) | 0], shown, seed, 1);
  }
}

// The features over the wire, in head metres: polylines laid as strips turned to the eye, twice the wire's width.
function drawFeatures(b, W, M, mid, scale, col, E, ex, ey, ez, X) {
  const { quad } = mesh, { ridge, wings, lipZ, eyes, sides, brows, hair } = wire;
  let r = 0.032;
  const to = (q) => { const p = age(...rig(q[0], q[1], q[2], X, q.lid)); return W(p[0] * scale, (p[1] - mid) * scale, p[2] * scale); };
  const poly = (pts, closed) => {
    const X = pts.map(to);
    for (let i = 0; i < X.length - (closed ? 0 : 1); i++) {
      const A = X[i], B = X[(i + 1) % X.length];
      const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], vx = A[0] - ex, vy = A[1] - ey, vz = A[2] - ez;
      let wx = dy * vz - dz * vy, wy = dz * vx - dx * vz, wz = dx * vy - dy * vx;
      const l = Math.hypot(wx, wy, wz) || 1; wx *= r / l; wy *= r / l; wz *= r / l;
      const vl = Math.hypot(vx, vy, vz) || 1;
      quad(b, [A[0] + wx, A[1] + wy, A[2] + wz], [A[0] - wx, A[1] - wy, A[2] - wz], [B[0] - wx, B[1] - wy, B[2] - wz], [B[0] + wx, B[1] + wy, B[2] + wz], [-vx / vl, -vy / vl, -vz / vl], col, E);
    }
  };
  // the eyes: lids, the fold above, and only the part of each globe the lids leave open
  for (const e of eyes) { poly(e.upper, false); poly(e.lower, false); poly(e.fold, false); }
  // the eyes solid black from lid to lid: no white, no iris, no light in them
  const pitch = mesh.lin('#000000');
  for (const e of eyes) {
    const R = e.fill.map((row) => row.map(to));
    for (let k = 0; k + 1 < R.length; k++) for (let i = 0; i + 1 < R[k].length; i++) {
      const A = R[k][i], B = R[k][i + 1], C = R[k + 1][i + 1], D = R[k + 1][i];
      const vx = A[0] - ex, vy = A[1] - ey, vz = A[2] - ez, vl = Math.hypot(vx, vy, vz) || 1;
      quad(b, A, B, C, D, [-vx / vl, -vy / vl, -vz / vl], pitch, E);
    }
  }
  // the brows, heavier than the wire; the moustache and goatee finer
  r = 0.018; for (const br of brows.filter((_, i) => i % 3 === 1)) poly(br, false);   // the mask has no hair and only a fine brow line

  r = 0.032;
  // the nose: its ridge down from the brow and the wings across its base
  poly(ridge, false); poly(wings, false); for (const sd of sides) poly(sd, false);
  // the lips: outer and inner edges of each, the lower dropping with the jaw, the corners pulled in to round, out to spread
  const w = 0.028 * (1 + 0.2 * (M.wide || 0) + 0.18 * (X?.smile || 0) - 0.35 * (M.round || 0));
  const gap = Math.max(0.0055, 0.011 * (M.open || 0) * (1 - 0.8 * (M.press || 0)));   // the grin never quite shuts
  const lipRow = (f) => Array.from({ length: LIP_N + 1 }, (_, i) => {
    const u = -1 + 2 * i / LIP_N, x = u * w, bow = Math.max(0, 1 - u * u);
    const zi = Math.max(0, Math.min(LIP_N, Math.round((x + 0.03) / 0.06 * LIP_N)));
    return [x, FACE.mouthY + f(bow, u) + 0.006 * (X?.smile || 0) * u * u * u * u - 0.0015 * (X?.sneer || 0) * u, lipZ[zi]];
  });
  poly(lipRow((bw, u) => 0.0045 * bw * (1 - 0.35 * Math.exp(-u * u * 40)) + 0.0015 * gap / 0.011 * bw), false);   // upper, its cupid's bow
  poly(lipRow((bw) => 0.0006 * bw), false);                                                                            // upper's inner edge
  if (gap > 0.0008) poly(lipRow((bw) => -gap * Math.sqrt(bw)), false);                                                // lower's inner edge
  // the grin's inside: a pale cold light between the lips, so the mouth reads as a gap cut through the black
  {
    const U = lipRow((bw) => 0.0006 * bw).map(to), Lo = lipRow((bw) => -gap * Math.sqrt(bw)).map(to);
    const lit = Math.min(1, 0.55 + 0.25 * (M.open || 0) + 0.06 * Math.sin(performance.now() / 600));
    const pale = mesh.lin('#' + [0xb8, 0xd4, 0xe6].map((v) => Math.round(v * lit).toString(16).padStart(2, '0')).join(''));
    for (let i = 0; i < LIP_N; i++) {
      const A = U[i], B = U[i + 1], C = Lo[i + 1], D = Lo[i];
      const vx = A[0] - ex, vy = A[1] - ey, vz = A[2] - ez, vl = Math.hypot(vx, vy, vz) || 1;
      quad(b, A, B, C, D, [-vx / vl, -vy / vl, -vz / vl], pale, E);
    }
  }
  poly(lipRow((bw) => -gap * Math.sqrt(bw) - 0.0048 * bw), false);                                                    // lower
}

// ── the shutter ──────────────────────────────────────────────────────────────
function drawShutter(b, W, C, up) {
  const { quad, rod, lin, MAT } = mesh, M = MAT.METAL;
  const steel = lin('#7d878c'), dark = lin('#3c4246'), rail = lin('#5b6266');
  const hw = PIPE.FO + 0.04, z = PIPE.FZ + 0.03, y0 = C - PIPE.FO - 0.04, y1 = C + PIPE.FO + 0.04;
  // the guide rails either side and the drum it rolls into, over the mouth
  for (const sx of [-1, 1]) quad(b, W(sx * hw, y0, z + 0.03), W(sx * (hw + 0.07), y0, z + 0.03), W(sx * (hw + 0.07), y1 + 0.3, z + 0.03), W(sx * hw, y1 + 0.3, z + 0.03), [0, 0, 1], rail, M);
  quad(b, W(-hw - 0.07, y1, z + 0.09), W(hw + 0.07, y1, z + 0.09), W(hw + 0.07, y1 + 0.3, z + 0.09), W(-hw - 0.07, y1 + 0.3, z + 0.09), [0, 0, 1], rail, M);
  quad(b, W(-hw - 0.07, y1, z + 0.09), W(hw + 0.07, y1, z + 0.09), W(hw + 0.07, y1, z - 0.05), W(-hw - 0.07, y1, z - 0.05), [0, -1, 0], dark, M);
  // the slats, rising into the drum as it opens; each a ribbed strip with a dark seam under it
  const shift = up * (y1 - y0);
  for (let y = y0; y < y1 - 1e-6; y += SLAT) {
    const a = y + shift, c = Math.min(y1, a + SLAT);
    if (a >= y1) continue;
    quad(b, W(-hw, a + 0.008, z), W(hw, a + 0.008, z), W(hw, c, z + 0.012), W(-hw, c, z + 0.012), [0, 0.3, 0.95], steel, M);
    quad(b, W(-hw, a, z - 0.004), W(hw, a, z - 0.004), W(hw, a + 0.008, z), W(-hw, a + 0.008, z), [0, -0.6, 0.8], dark, M);
  }
  if (up < 0.98) { const a = y0 + shift; rod(b, W(-hw, a, z + 0.02), W(hw, a, z + 0.02), 0.014, dark, M); }   // the bottom bar
}

// ── the rush as it comes ────────────────────────────────────────────────────
// A screen-space motion blur while the head is moving fast: the edges of the view smeared outward (a backdrop blur
// masked off the middle) and faint streaks raying out from the centre, both as strong as `k` (0..1). The GL view
// has no velocity buffer, so this is a DOM layer over it; it takes no clicks and goes away at 0.
let rushEl = null;
function rushFx(k) {
  k = Math.max(0, Math.min(1, k));
  if (k < 0.01) { if (rushEl) rushEl.style.display = 'none'; return; }
  if (!rushEl) {
    rushEl = document.createElement('div');
    rushEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:40;'
      + 'background:repeating-conic-gradient(from 0deg at 50% 45%,rgba(216,255,255,0.10) 0deg 0.6deg,transparent 0.6deg 4.5deg);'
      + '-webkit-mask-image:radial-gradient(ellipse at 50% 45%,transparent 18%,#000 70%);mask-image:radial-gradient(ellipse at 50% 45%,transparent 18%,#000 70%);';
    document.body.appendChild(rushEl);
  }
  const b = (k * 9).toFixed(1);
  rushEl.style.display = 'block';
  rushEl.style.opacity = String(0.35 + 0.65 * k);
  rushEl.style.backdropFilter = rushEl.style.webkitBackdropFilter = `blur(${b}px)`;
  rushEl.style.transform = `scale(${1 + 0.04 * k})`;
}

// ── the dread while it hangs ────────────────────────────────────────────────
// A DOM layer over the view: the edges closing in dark red and breathing with its voice, the whole picture sagging
// toward red and contrast, a slow roll bar and scanlines.
let omenEl = null, gradeEl = null;
function omenFx(k, talk, now) {
  k = Math.max(0, Math.min(1, k));
  if (!gradeEl) { gradeEl = document.createElement('div'); gradeEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:38;'; document.body.appendChild(gradeEl); }
  const view = gradeEl;
  if (k < 0.01) { if (omenEl) omenEl.style.display = 'none'; view.style.display = 'none'; return; }
  if (!omenEl) {
    omenEl = document.createElement('div');
    omenEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:39;mix-blend-mode:multiply;';
    const lines = document.createElement('div');
    lines.style.cssText = 'position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,0.22) 0 1px,transparent 1px 3px);mix-blend-mode:normal;';
    const roll = document.createElement('div');
    roll.style.cssText = 'position:absolute;left:0;right:0;height:22%;background:linear-gradient(transparent,rgba(255,255,255,0.05),transparent);mix-blend-mode:screen;';
    omenEl.append(lines, roll); omenEl._roll = roll;
    document.body.appendChild(omenEl);
  }
  const beat = 0.5 + 0.5 * Math.sin(now / 380), v = 0.55 + 0.25 * beat + 0.2 * talk;
  omenEl.style.display = 'block';
  omenEl.style.opacity = String(k);
  omenEl.style.background = `radial-gradient(ellipse at 50% 42%, transparent ${48 - 18 * v}%, rgba(25,4,4,0.7) ${80 - 10 * v}%, #000 100%)`;
  omenEl._roll.style.top = `${((now / 40) % 130) - 25}%`;
  // no flicker, no colour jolts: a flash is a seizure risk (2026-12-02); only slow changes here
  view.style.display = 'block';
  view.style.backdropFilter = view.style.webkitBackdropFilter = `contrast(${1 + 0.25 * k}) saturate(${1 - 0.3 * k})`;
}

// ── it follows you ──────────────────────────────────────────────────────────
// The head turns to where you were half a second ago, and gets there on a slow spring: a beat late to notice, then
// coming round, so stepping aside leaves it looking where you stood for a moment.
let gaze = null;                                    // { yaw, pitch, vy, vp, t, hist: [[t, yaw, pitch]] }
function follow(now, yaw, pitch, snap) {
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  if (!gaze || snap) { gaze = { yaw, pitch, vy: 0, vp: 0, t: now, hist: [[now, yaw, pitch]] }; return { yaw, pitch }; }
  gaze.hist.push([now, yaw, pitch]);
  while (gaze.hist.length > 2 && gaze.hist[1][0] < now - 500) gaze.hist.shift();
  const [, ty, tp] = gaze.hist[0];
  const dt = Math.min(0.1, (now - gaze.t) / 1000); gaze.t = now;
  const w = 3.2, z = 0.9;                            // a slow, nearly critically damped spring
  gaze.vy += (w * w * wrap(ty - gaze.yaw) - 2 * z * w * gaze.vy) * dt; gaze.yaw = wrap(gaze.yaw + gaze.vy * dt);
  gaze.vp += (w * w * (tp - gaze.pitch) - 2 * z * w * gaze.vp) * dt; gaze.pitch += gaze.vp * dt;
  return { yaw: gaze.yaw, pitch: gaze.pitch };
}

// ── the room answers it ─────────────────────────────────────────────────────
// The room's lamps sag while it hangs and dip further with its loud syllables (smoothed, so they ebb, never strobe),
// and each hard syllable shakes a little dust down off the ceiling.
let env = 0, envT = 0, lastThump = 0, armed = true, dust = [];
function roomAnswers(r, now, talk, hold) {
  const room = r.room || r;
  const dt = Math.min(0.1, (now - (envT || now)) / 1000); envT = now;
  env += (talk - env) * (1 - Math.exp(-dt / 0.14));
  room.archGain = hold > 0.01 ? 1 - hold * (0.3 + 0.35 * env) : 1;
  if (room.lampsNow && !room.lampsNow.__arch) {
    const base = room.lampsNow;
    room.lampsNow = Object.assign(() => { const l = base(), g = room.archGain ?? 1; return g >= 0.999 ? l : l.map((p) => ({ ...p, k: (p.k ?? 1) * g })); }, { __arch: true, __pod: base.__pod });
  }
  // a thump: the mouth flung open after being near shut
  if (talk < 0.3) armed = true;
  if (armed && talk > 0.65 && hold > 0.5 && now - lastThump > 450) {
    armed = false; lastThump = now;
    const W = r.L.w || 8, D = r.L.d || 12, H = r.L.h || 3;
    for (let i = 0; i < 14; i++) dust.push({ t0: now, u: (Math.random() - 0.5) * W * 0.9, v: Math.random() * D, y: H - 0.02, s: 0.012 + 0.02 * Math.random(), dr: (Math.random() - 0.5) * 0.2 });
  }
  dust = dust.filter((d) => now - d.t0 < 2600);
}
function drawDust(b, r, now, eye) {
  if (!dust.length) return;
  const { quad, lin, MAT } = mesh, col = lin('#8a8478');
  for (const d of dust) {
    const s = (now - d.t0) / 1000, y = d.y - 0.5 * 1.1 * s * s;
    if (y < 0.05) continue;
    const p = r.L.world(d.u + d.dr * s, d.v, y), h = d.s;
    const vx = eye ? p[0] - eye[0] : 0, vz = eye ? p[2] - eye[2] : 1, l = Math.hypot(vx, vz) || 1;
    const sx = -vz / l * h, sz = vx / l * h;          // a speck turned to you
    quad(b, [p[0] - sx, p[1] - h, p[2] - sz], [p[0] + sx, p[1] - h, p[2] + sz], [p[0] + sx, p[1] + h, p[2] + sz], [p[0] - sx, p[1] + h, p[2] - sz], [-vx / l, 0, -vz / l], col, MAT.EMISSIVE);
  }
}

// `r` is the room being walked; `eye` the player's eye in world space (or null)
export function collapseTick(r, now, eye) {
  const pm = r?.L?.placed?.find((p) => p.form === 'pipe_mouth');
  // the Broadcast: no pipe, but the set (tv-words.js), and the head comes down behind it, over you in the chair
  const set = !pm && speech ? r?.L?.placed?.find((p) => p.arche === 'screen') : null;
  if (!pm && !set) { if (r) { r.headExtra = null; r.shutterExtra = null; } return; }
  if (!mesh) { mesh = import('./gl/ballpark-mesh.js').then((m) => { mesh = m; }).catch(() => { mesh = null; }); return; }
  if (mesh instanceof Promise) return;
  if (pm) {
  // the shutter, in the pipe's own frame (as pipe-goo.js)
  const [fu, fv] = facing(pm.turn), su = -fv, sv = fu;
  const PW = (x, y, z) => r.L.world(pm.u + su * x + fu * z, pm.v + sv * x + fv * z, y);
  const C = Math.max(1.2, (pm.h || 2.3) - 0.75);
  const f = shutter.now ? 1 : Math.min(1, (now - shutter.t) / SH_OPEN_MS);
  const ease = f * f * (3 - 2 * f), up = shutter.open ? ease : 0;
  if (up >= 1) r.shutterExtra = null;
  else { const sb = mesh.createBatch(2048); drawShutter(sb, PW, C, up); r.shutterExtra = { batch: sb, ver: (r.shutterExtra?.ver || 0) + 1 }; }
  }
  // the head: down through the ceiling, hanging in the middle of the room facing you, back up when it's done
  if (!speech) { rushFx(0); omenFx(0, 0, now); (r.room || r).archGain = 1; gaze = null; r.headExtra = null; r.ceilOff = false; r.headAt = null; return; }
  const t = now - speech.t0;
  if (t > speech.end + speech.up) { if (!speech.bellsOut) bellsOut(1); rushFx(0); omenFx(0, 0, now); speech = null; (r.room || r).archGain = 1; gaze = null; r.headExtra = null; r.ceilOff = false; r.headAt = null; return; }
  const down = Math.min(1, t / speech.descend), up2 = Math.max(0, (t - speech.end) / speech.up);
  // the bells go with it: faded out over the whole rise, from the moment it starts up
  if (up2 > 0 && archHeadUpAt == null) archHeadUpAt = now;
  if (up2 > 0 && !speech.bellsOut) { speech.bellsOut = true; bellsOut(speech.up / 1000); }
  const ez = (x) => 1 - (1 - x) ** 3;
  // its speed as a share of its fastest (the ease's slope), coming down and going back up, drives the blur
  omenFx(Math.min(1, t / 1500) * (1 - Math.min(1, up2 * 1.5)), (lips && mouthAt(lips.track, (now - lips.t0) / 1000)?.open) || 0, now);
  rushFx(down < 1 ? (1 - down) ** 1.2 : up2 > 0 ? Math.min(1, up2 * 2) : 0);
  // it stays over the room, its chin a metre above the ceiling, seen through the wireframe ceiling's lines (r.ceilOff, which cuts the ceiling away, stays off:
  // interiors-near.js cuts the room below its ceiling, and the head's batch is drawn uncut, `over`)
  // pitched face-down its lowest point drops by up to its whole half-diagonal (ry and rz), not just ry
  const hang = (r.L.h || 3) + Math.hypot(HEAD.ry, HEAD.rz) + 1, from = hang + 18;
  const cy = from + (hang - from) * ez(down) + (from - hang) * up2 ** 1.5 + 0.08 * Math.sin(now / 900);
  let cu = 0, cv = (r.L.d || 12) / 2;
  // drawn toward you over the room (two-fifths of the way, up to 4 m), so its chin hangs in front of you, not off
  // the top of the view behind the ceiling's lines; fixed once it's down, so it doesn't chase you
  if (pm) {
    const l0 = eye && r.L.local ? r.L.local(eye) : null;
    if (l0 && !speech.at) { const dx = l0[0] - cu, dz = l0[1] - cv, l = Math.hypot(dx, dz) || 1, k = Math.min(7, l * 0.65) / l; speech.at = [cu + dx * k, cv + dz * k]; }
    if (speech.at) [cu, cv] = speech.at;
  }
  if (set) {
    // two metres behind the set, on the far side from where you sit
    const loc0 = eye && r.L.local ? r.L.local(eye) : null;
    const dx = loc0 ? set.u - loc0[0] : 0, dz = loc0 ? set.v - loc0[1] : -1, l = Math.hypot(dx, dz) || 1;
    cu = set.u + dx / l * 2; cv = set.v + dz / l * 2;
  }
  let yaw = 0;
  const loc = eye && r.L.local ? r.L.local(eye) : null;
  if (loc) yaw = Math.atan2(loc[0] - cu, loc[1] - cv);
  // it bows its face down at you, so from below you see eyes at the top, the nose, the mouth at the bottom, not its chin
  const ey = loc && Number.isFinite(loc[2]) ? loc[2] : 1.2;
  const flat = loc ? Math.hypot(loc[0] - cu, loc[1] - cv) : 0;
  let pitch0 = Math.min(1.45, Math.atan2(Math.max(0, cy - ey), flat));
  // it follows you, but like something that size: it notices a beat late (the target it turns to is where you were
  // ~0.5 s ago), then comes round slowly and settles. Snapped to you while it's still coming down.
  ({ yaw, pitch: pitch0 } = follow(now, yaw, pitch0, down < 1));
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  // the mouth: the shape of the line being voiced this moment (lip-sync.js), at rest between lines
  const REST = { open: 0, wide: 0, round: 0, press: 0 };
  let M = (lips && mouthAt(lips.track, (now - lips.t0) / 1000)) || REST;
  const flick = 1;
  const X = exprAt(now, M);
  if (X.laugh > 0) M = { ...M, open: Math.max(M.open || 0, X.laughJaw), wide: Math.max(M.wide || 0, 0.8 * X.laugh) };
  // it throws its head back a little when it laughs, and shakes with it
  const pitch = pitch0 - 0.14 * X.laugh - 0.03 * X.laugh * Math.sin(now / 95);
  const pc = Math.cos(pitch), ps = Math.sin(pitch);
  const HW = (x, y0, z0) => {
    const y = y0 * pc - z0 * ps, z = z0 * pc + y0 * ps;   // pitched about its own ear-to-ear axis, face down
    return r.L.world(cu + x * cs + z * sn, cv - x * sn + z * cs, cy + y);
  };
  // ~13k lines take ~7 ms to lay, so the wire is laid at 30 Hz while it hangs and every frame while it moves fast
  const talk = M.open || 0;
  const hold = Math.min(1, t / 1500) * (1 - Math.min(1, up2 * 1.5));
  const glitch = hold * glitchAt(now);
  const FX = { talk, glitch, dis: hold * Math.min(1, Math.max(0.18 + 0.82 * worstAt(now), 0.75 * glitch)) };
  capGlitch = glitch;
  roomAnswers(r, now, talk, hold, (x, y, z) => r.L.world(x, y, z));
  if (!r.headExtra || now - (r.headBuilt || 0) > (down < 1 || up2 > 0 ? 0 : 33)) {
    const b = mesh.createBatch(1 << 17);
    drawHead(b, HW, now, M, flick, eye, X, FX);
    drawDust(b, r, now, eye);
    r.headExtra = b.n ? { batch: b, ver: (r.headExtra?.ver || 0) + 1, over: true } : null;
    r.headBuilt = now;
  }
  r.ceilOff = false;   // the wireframe ceiling stays: the head is seen through its lines, behind them
  // where the camera looks while it talks (freelook-view.js archCam), and how hard: in as it comes down, out as it goes
  r.headAt = r.L.world(cu, cv, cy - HEAD.ry * 0.1);
  r.headLook = Math.min(1, t / 1800) * (1 - Math.min(1, up2 * 1.5));
}
