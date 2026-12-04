import { archHeadUpAt } from './architect-head.js';
// THE BROADCAST ROOM'S TELEVISION (plugins/prologue playBroadcast, the server's `tv_words`): you sit, the attendant
// says his line and steps out of the way, and the old set in front of the chair comes on by itself and gives you its
// orders a word at a time: EAT, DRINK, MAKE MONEY, PAY RENT, KILL, DIE, REPEAT, and round again quicker. Then it tears, says DON'T PANIC,
// collapses to a white dot after a long glitch.
// Then something huge walks in, and the Architect's head comes down (architect-head.js) and the camera looks up at it.
//
// freelook-view.js asks `tvWordsScreen(now)` for the set's picture before its own (owTvTick), `tvCamView(view, now)` for
// the camera's moves, `tvSmokeTick(r)` to keep the old smoke cleared, and `escortStepBack(people,
// now)` for where the attendant is standing. Picture only: the server runs the clock and sends the text.

let show = null;   // { t0, beats: [{ at, kind, text }], end, step }
let mesh = null;
const W = 320, H = 240;
let canvas = null, ctx = null, ver = 0;

export function tvWords(msg) {
  const beats = Array.isArray(msg.beats) ? msg.beats : [];
  const end = beats.reduce((m, b) => Math.max(m, b.at), 0) + 4000;
  show = { t0: performance.now(), beats, end, step: msg.step || null, tvEnd: +msg.tvEnd || 0, headEnd: +msg.headEnd || 0 };
}

const beatAt = (t) => { let cur = null; for (const b of show.beats) if (b.at <= t) cur = b; return cur; };
const rnd = (a, b) => a + Math.random() * (b - a);

function snow(k) {
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) { if (Math.random() < k) { const v = Math.random() * 255; d[i] = d[i + 1] = d[i + 2] = v; } }
  ctx.putImageData(img, 0, 0);
}
function word(text, size, jitter = 0) {
  ctx.fillStyle = '#f4f7f2';
  ctx.font = `bold ${size}px Impact, "Arial Black", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(220,255,235,0.8)'; ctx.shadowBlur = 12;
  let s = size;
  while (ctx.measureText(text).width > W * 0.88 && s > 20) { s -= 4; ctx.font = `bold ${s}px Impact, "Arial Black", sans-serif`; }
  ctx.fillText(text, W / 2 + rnd(-jitter, jitter), H / 2 + rnd(-jitter, jitter) * 0.4);
  ctx.shadowBlur = 0;
}
function scanlines(a = 0.18) {
  ctx.fillStyle = `rgba(0,0,0,${a})`;
  for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
}
// tear the picture: slide bands of it sideways, roll it, double it up
function tear(k) {
  const n = 3 + (k * 9 | 0);
  for (let i = 0; i < n; i++) {
    const y = Math.random() * H | 0, h = (4 + Math.random() * 30 * k) | 0, dx = rnd(-60, 60) * k;
    ctx.drawImage(canvas, 0, y, W, h, dx, y + rnd(-6, 6) * k, W, h);
  }
}

// The cycle winds down before the head: colour bars and DIE, turn about, each card holding longer than the last,
// DIE longest as it slows. `span` is how long the cycle runs (die beat to head beat); the cards are laid out from
// the start each frame, so the order is fixed.
const CYCLE_CARDS = ['BARS', 'DIE'];
function cycleCard(e, span) {
  let t = 0;
  for (let slot = 0; slot < 400; slot++) {
    const p = Math.min(1, t / span);
    const card = CYCLE_CARDS[slot % CYCLE_CARDS.length];
    const long = card === 'DIE' ? 1 + 1.5 * p : 1;
    const d = (230 + 900 * p * p) * long;
    if (e < t + d) return { card, p, k: (e - t) / d };
    t += d;
  }
  return { card: 'DIE', p: 1, k: 0 };
}
function cycle(e, span) {
  const { card, p, k } = cycleCard(e, span);
  if (card === 'BARS') { const C = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0']; C.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * W / 7, 0, W / 7 + 1, H); }); }
  else if (card === 'PANIC' && p > 0.25) {
    // DON'T PANIC breaking up: the DON'T jumps and doubles, blocks drop out, the whole line slips on a hold
    const g = (p - 0.25) / 0.75;
    word('DON\'T PANIC', 70, 4 + 14 * g);
    if (Math.random() < 0.5 * g) { ctx.globalAlpha = 0.6; word('DON\'T', 70, 30 * g); ctx.globalAlpha = 1; }
    if (Math.random() < 0.35 * g) { ctx.fillStyle = '#05070a'; ctx.fillRect(rnd(0, W), rnd(0, H), rnd(20, 90), rnd(6, 30)); }
    if (Math.random() < 0.15 * g) ctx.drawImage(canvas, rnd(-30, 30) * g, rnd(-H, H) * 0.25);
    tear(0.6 + g * 0.9 + (k < 0.15 ? 0.8 : 0));
    snow(0.12 + 0.2 * g * Math.random());
    return;
  }
  else word(card === 'PANIC' ? 'DON\'T PANIC' : card, card === 'PANIC' ? 70 : 92, 8 * (1 - 0.5 * p));
  tear((0.8 + Math.random() * 0.6) * (1 - 0.4 * p));
  snow(0.12);
}

// the picture for this frame, or null when the show isn't on (the set's own picture, or dark, takes over)
export function tvWordsScreen(now) {
  if (!show) return null;
  const t = now - show.t0;
  if (t > show.end + 60000) { show = null; return null; }
  if (!canvas) { canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; ctx = canvas.getContext('2d', { willReadFrequently: true }); }
  let b = beatAt(t);
  const head = show.beats.find((x) => x.kind === 'head'), die = show.beats.find((x) => x.kind === 'die');
  // from the die beat until the head shows, the set keeps cycling its cards; it goes out as the head comes down
  if (b && die && t >= die.at && (!head || t < head.at)) b = { kind: 'cycle', at: die.at };
  else if (b && head && t >= head.at) b = { kind: 'die', at: head.at };
  ctx.fillStyle = '#05070a'; ctx.fillRect(0, 0, W, H);
  if (!b) return null;
  const e = t - b.at;
  switch (b.kind) {
    case 'on': {
      // it comes on: a line across the middle opening into snow, flickering
      const open = Math.min(1, e / 500);
      ctx.fillStyle = '#cfe8e0'; ctx.fillRect(0, H / 2 - (H / 2) * open, W, H * open);
      snow(0.6);
      if (Math.random() < 0.15) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
      break;
    }
    case 'word': {
      // each word slams in, a frame of flash and roll, then holds
      if (e < 80) { ctx.fillStyle = '#e8fff4'; ctx.fillRect(0, 0, W, H); }
      word(b.text, 92, e < 200 ? 10 : 1.2);
      if (e < 200) tear(0.4);
      snow(0.04);
      break;
    }
    case 'tear': {
      const k = Math.min(1, e / 2000);
      word(b.text || 'REPEAT', 92, 4 + k * 20);
      tear(0.3 + k);
      snow(0.1 + k * 0.6);
      if (Math.random() < 0.2 * k) ctx.drawImage(canvas, 0, rnd(-H, H) * 0.3);
      break;
    }
    case 'panic': {
      if (Math.random() < 0.12) { snow(0.9); break; }
      word(b.text, 70, 3);
      if (Math.random() < 0.3) tear(0.6);
      snow(0.15);
      break;
    }
    case 'glitch': {
      // the long glitch: colour bars, the words backwards, rolling, blocks torn out, snow, never the same frame twice
      // underneath the noise it cycles on a clock: DIE, DON'T PANIC, colour bars, REPEAT, round and round, so the words read
      const slot = (e / 230) | 0, card = ['DIE', 'PANIC', 'BARS', 'DIE', 'REPEAT', 'BARS'][slot % 6];
      if (Math.random() < 0.7) {
        if (card === 'BARS') { const C = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0']; C.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * W / 7, 0, W / 7 + 1, H); }); }
        else word(card === 'PANIC' ? 'DON\'T PANIC' : card, card === 'PANIC' ? 70 : 92, 8);
        tear(0.8 + Math.random() * 0.6);
        snow(0.12);
        break;
      }
      const r = Math.random();
      if (r < 0.18) { const C = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0']; C.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * W / 7, 0, W / 7 + 1, H); }); }
      else if (r < 0.4) { ctx.save(); ctx.scale(-1, 1); ctx.translate(-W, 0); word(['EAT', 'DIE', 'REPEAT', 'PAY RENT', 'KILL'][Math.random() * 5 | 0], 92, 20); ctx.restore(); }
      else if (r < 0.55) word('DON\'T PANIC', 70, 30);
      else if (r < 0.62) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); }
      else snow(0.9);
      tear(1.2 + Math.random());
      ctx.globalAlpha = 0.5;
      for (let i = 0; i < 4; i++) { ctx.fillStyle = `hsl(${Math.random() * 360},90%,55%)`; ctx.fillRect(Math.random() * W, Math.random() * H, rnd(10, 120), rnd(4, 40)); }
      ctx.globalAlpha = 1;
      if (Math.random() < 0.3) ctx.drawImage(canvas, 0, rnd(-H, H) * 0.4);
      snow(0.15);
      break;
    }
    case 'cycle': cycle(e, head ? Math.max(1000, head.at - die.at) : 8000); if (Math.random() < 0.08) snow(0.9); break;
    case 'die': {
      // smear, then the picture collapses to a line, the line to a white dot, and the dot goes out
      const c = e / 650;   // quicker, so the footfalls come close behind
      if (c < 0.9) { if (Math.random() < 0.5) word('DIE', 92, 18); else { const C = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0']; C.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * W / 7, 0, W / 7 + 1, H); }); } tear(1.4); snow(0.5); }
      else if (c < 1.3) { const h = Math.max(2, H * (1 - (c - 0.9) / 0.4)); ctx.fillStyle = '#f4fff8'; ctx.fillRect(0, H / 2 - h / 2, W, h); }
      else if (c < 1.8) { const w = Math.max(4, W * (1 - (c - 1.3) / 0.5)); ctx.fillStyle = '#ffffff'; ctx.fillRect(W / 2 - w / 2, H / 2 - 2, w, 4); }
      else if (c < 3.2) { const r = 6 * (1 - (c - 1.8) / 1.4); if (r > 0.3) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(W / 2, H / 2, r, 0, Math.PI * 2); ctx.fill(); } }
      break;
    }
    default: break;   // after it's gone out: the footfalls, the head: the set stays dark
  }
  scanlines();
  ver++;
  return { canvas, ver };
}

// ── the smoke (gone: it read too cheap) ──────────────────────────────────────
export function tvSmokeTick(r) { if (r) r.smokeExtra = null; }

// ── the camera while it plays ────────────────────────────────────────────────
// `v` is the view about to be drawn ({ yaw deg, pitch rad, roll rad, fov mul, ... }); handed back moved, or as it came.
// A slow push in on the set while it talks, a kick on every word, a rattle through the glitch, a big jolt on each
// footfall, and when the head comes down, a look up at it held till it's done.
const sm = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
const wob = (t, f, ph) => Math.sin(t * f + ph) * 0.6 + Math.sin(t * f * 2.3 + ph * 1.7) * 0.4;
export function tvCamView(v, now) {
  if (!show || !v) return v;
  const t = now - show.t0, b = beatAt(t);
  if (!b) return v;
  const on = show.beats.find((x) => x.kind === 'on'), head = show.beats.find((x) => x.kind === 'head');
  const tvEnd = show.tvEnd || show.end;
  // look back down as the head goes up, whichever comes first: the server's estimate or the head itself
  const upAt = archHeadUpAt != null && archHeadUpAt > show.t0 ? archHeadUpAt - show.t0 + 600 : Infinity;
  const headEnd = Math.min(show.headEnd || show.end, upAt);
  // the zoom in on the set (fov is a focal multiplier: above 1 is closer), held through the words and the glitch, let go as the dot goes out
  const zin = on ? sm((t - on.at) / 2500) * (1 - sm((t - tvEnd + 1500) / 2000)) : 0;
  let fov = (v.fov || 1) * (1 + 2.0 * zin), yaw = v.yaw, pitch = v.pitch || 0, roll = v.roll || 0;
  // shakes: amplitude (degrees) by beat, decaying from its start
  let amp = 0, e = (t - b.at) / 1000, ts = t / 1000;
  if (b.kind === 'word' && b.big) {
    // the slow REPEATs as it winds down: a big jolt on the first, and bigger on each one after
    const j = show.beats.filter((x) => x.kind === 'word' && x.big && x.at < b.at).length;
    amp = (4.2 + 2.6 * j) * Math.exp(-e * (2.6 - 0.5 * Math.min(2, j)));
  }
  else if (b.kind === 'word') amp = 1.1 * (1 + (b.run || 0) * 0.7) * Math.exp(-e * 9);   // harder each run through
  else if (b.kind === 'tear' || b.kind === 'panic') amp = 0.6 + 1.6 * Math.exp(-e * 5);
  else if (b.kind === 'glitch') amp = 0.7 + Math.min(0.8, e * 0.2) + (Math.random() < 0.06 ? 1.4 : 0);
  else if (b.kind === 'die') amp = 1.2 * Math.exp(-e * 1.5);
  else if (b.kind === 'step') { const i = show.beats.filter((x) => x.kind === 'step' && x.at <= b.at).length; amp = (1.6 + i * 0.9) * Math.exp(-e * 3.2); }
  else if (b.kind === 'line') amp = 0.5 * Math.exp(-e * 4);
  if (amp > 0.001) {
    yaw += amp * wob(ts, 41, 0.3);
    pitch += amp * 0.017 * wob(ts, 47, 1.9);
    roll += amp * 0.012 * wob(ts, 37, 4.1);
  }
  // the look up at the head, and back down when it's gone
  if (head) {
    const up = sm((t - head.at) / 2600) * (1 - sm((t - headEnd) / 2200));
    if (up > 0) pitch += (0.62 - pitch) * up;
  }
  return { ...v, yaw, pitch, roll, fov };
}

// ── the attendant stepping out of the way ────────────────────────────────────
// `step`: { at, to: [u, v], ms } off the server; he goes from where he stands to `to` over `ms`, eased.
export function escortStepBack(people, now) {
  if (!show?.step || !Array.isArray(people)) return people;
  const s = show.step, t = now - show.t0 - s.at;
  if (t <= 0) return people;
  const k = Math.min(1, t / (s.ms || 1500)), ease = k * k * (3 - 2 * k);
  return people.map((p) => {
    if (!p.escort || !Array.isArray(p.at)) return p;
    const from = p._stepFrom || p.at;
    return { ...p, _stepFrom: from, at: [from[0] + (s.to[0] - from[0]) * ease, from[1] + (s.to[1] - from[1]) * ease] };
  });
}

// ── where you look while it plays ────────────────────────────────────────────
// From the moment the set comes on until the head arrives, the set has your eyes: the attendant's quip about you
// sitting down has had its look, and his later lines don't drag the camera off the screen (freelook-view.js
// owTvLookTick aims at it; owAttLookTick stands down). The head's own look (archCam) takes over at 'head'.
export function tvFocus(now) {
  if (!show) return false;
  const t = now - show.t0, on = show.beats.find((x) => x.kind === 'on'), head = show.beats.find((x) => x.kind === 'head');
  return !!on && t >= on.at - 300 && (!head || t < head.at);
}
