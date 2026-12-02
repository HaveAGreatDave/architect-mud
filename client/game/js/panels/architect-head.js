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
import { headMesh, FACE, EYE } from './actor-head.js';                                   // the close-up NPC head, drawn as wire
import { voiceDelivery } from '../../../shared/delivery.js';                             // each sentence's own reading

const HEAD = { rx: 3.4, ry: 4.4, rz: 3.7, hang: 5.0, from: 22 };   // metres: half-sizes (nearly 9 m tall), where its middle hangs, where it starts
// the pipe's own sizes (gl/room-decor.js pipe_mouth): bore R, flange out to FO, its face FZ out of the mouth
const PIPE = { R: 0.55, FO: 0.72, FZ: 0.07 };
const SLAT = 0.075, SH_OPEN_MS = 3200;

let mesh = null;
let speech = null;                                  // { t0, descend, step, n, end }
let shutter = { open: false, t: 0, now: true };     // shut by default: the server opens it
let lips = null;                                    // { track, t0 }: the line being voiced

// ── messages ─────────────────────────────────────────────────────────────────
export function architectHead(msg) {
  const lines = Array.isArray(msg.lines) ? msg.lines : [];
  const descend = +msg.descend || 4000, step = +msg.step || 5000, t0 = performance.now();
  speech = { t0, descend, step, n: lines.length, end: descend + lines.length * step + 2600 };
  // A voice like the floor talking: low but not a rumble, slow, in a lot of stone reverb, a long tract, a little ring and grit, a little sub-harmonic.
  // It performs: a wide range, held stresses and long pauses, so it isn't a drone. Each sentence's own reading
  // (mood, effort, pace, the word it leans on) comes from the server as `reads`, one per sentence.
  const voice = { f0: 88, fshift: 0.88, speed: 0.9, ring: 0.3, oq: 0.5, jitter: 0.004, breath: 0, lilt: 0.34, decl: 0.4, drive: 0.12, growl: 0.05, growl2: 0, natural: 1, stressLen: 1.35, pause: 1.4 };
  const reads = Array.isArray(msg.reads) ? msg.reads : [];
  // One sentence at a time, queued with a pause between them, so it doesn't run its sentences together;
  // each is captioned at the foot of the screen while it's said.
  let freeAt = 0;                                   // performance.now() the queued voice runs out (no audio: our own estimate)
  lines.forEach((line, i) => setTimeout(() => {
    const lineReads = Array.isArray(reads[i]) ? reads[i] : [reads[i]];
    sentences(line).forEach((shown, k) => {
      const read = lineReads[k] || lineReads[0] || null;
      let text = spoken(shown);                     // the hidden words aren't voiced
      // the word it leans on, said in capitals (ORACLE reads an all-caps word as emphasis); the caption keeps its case
      for (const w of read?.stress || []) text = text.replace(new RegExp('\\b' + w + '\\b', 'i'), (m) => m.toUpperCase());
      let delivery = read ? voiceDelivery(read) : null;
      if (read?.slow && !delivery) delivery = { gain: 1, whisper: 0, fshift: 1, mul: {}, add: {} };
      if (read?.slow) delivery.mul.rate = (delivery.mul.rate ?? 1) / Math.max(0.5, Math.min(2, +read.slow));
      let res = null;
      const trace = [];
      try { res = window.AudioEngine?.speak?.(text, { channel: 'scene', seed: 'architect', voice, queue: true, gapMs: SENTENCE_GAP_MS, vary: 1, excite: +(read?.excite ?? -0.05), delivery, reverb: 0.9, space: 'stone', trace }); } catch { /* no audio */ }
      const now = performance.now();
      const at = res ? now + (+res.delay || 0) * 1000 : Math.max(now, freeAt ? freeAt + SENTENCE_GAP_MS : now);
      const dur = res ? (+res.duration || 0) * 1000 : text.length * 85;
      freeAt = at + dur;
      // the mouth follows the voice's own phonemes; with the sound off, the letters at a slow pace
      const track = res && trace.length ? mouthTrack(trace) : textTrack(text, 0.085);
      setTimeout(() => { lips = { track, t0: performance.now() }; caption(shown, dur); }, at - now);
      setTimeout(() => { if (capText === shown) caption(''); }, at - now + dur + CAPTION_HOLD_MS);   // held until the next replaces it
    });
  }, descend + i * step));
}

const SENTENCE_GAP_MS = 650, CAPTION_HOLD_MS = 4000;
function sentences(line) {
  return (String(line).match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [line]).map((s) => s.trim()).filter(Boolean);
}

// ── captions ─────────────────────────────────────────────────────────────────
// Each sentence captioned at the foot of the screen (styles.css .architect-caption, over every floating window), its
// words lit as they're said over the line's length. A word in {braces} is one it doesn't say aloud: left out of the
// voice, and shown breaking up, mostly noise, the real word showing through now and then. A word in [brackets] is
// said aloud but glitches the same way in the caption, showing through more often.
const GLYPHS = '#%&@$*/\<>[]{}=+?!01▓▒░█▀▄';
let capEl = null, capText = '', capTimer = 0;
const spoken = (text) => text.replace(/\[([^\]]*)\]/g, '$1').replace(/\{[^}]*\}/g, ' ').replace(/\s+([,.!?;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
function caption(text, dur = 0) {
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
      capEl.append(el); words.push(el);
    }
  }
  capEl.classList.add('on');
  const t0 = performance.now(), span = Math.max(400, dur * 0.92);
  const tick = () => {
    const f = (performance.now() - t0) / span;
    words.forEach((w, i) => w.classList.toggle('said', f >= i / Math.max(1, words.length)));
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
// and columns. Over the wire, brighter and thicker: two bare eyeballs (no iris), the nose's ridge and wings, and the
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
  const sides = [-1, 1].map((sx) => { const o = []; for (let y = FACE.eyeY - 0.012; y >= FACE.noseBaseY + 0.004; y -= 0.003) { const f = (FACE.eyeY - 0.012 - y) / (FACE.eyeY - 0.016 - FACE.noseBaseY); const x = sx * (0.007 + 0.01 * f * f); o.push([x, y, surf(x, y) + 0.001]); } return o; });
  const wings = [];
  for (let x = -0.017; x <= 0.0171; x += 0.0034) wings.push([x, FACE.noseBaseY + 0.002 + 0.004 * (x / 0.017) ** 2, surf(x, FACE.noseBaseY + 0.002) + 0.001]);
  const lipZ = [];
  for (let i = 0; i <= LIP_N; i++) { const x = -0.03 + 0.06 * i / LIP_N; lipZ.push(surf(x, FACE.mouthY) + 0.002); }
  const eyes = [-1, 1].map((sx) => [sx * EYE.man.x, EYE.y, surf(sx * EYE.man.x, EYE.y) - 0.002]);
  wire = { P, E: new Uint32Array(E), mid: (y0 + y1) / 2, scale: (HEAD.ry * 2) / (y1 - y0), ridge, wings, lipZ, eyes, sides };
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
  if (d > 0) { const f = Math.min(1, d / 0.08); y = FACE.eyeY - d * 1.14; x *= 1 + 0.1 * f; z += 0.004 * f * Math.max(0, z / 0.08); }
  const b = Math.max(0, 1 - Math.abs(y - FACE.browY) / 0.012);
  if (z > 0) z += 0.005 * b * Math.min(1, z / 0.06);
  return [x, y, z];
}
const INK = '#050506';                              // the whole head, wire and features, one black

function drawHead(b, W, now, M, flick, eye) {
  const { quad, lin, MAT } = mesh, E = MAT.EMISSIVE;
  const line = lin(INK);
  const { P, E: ED, mid, scale } = wireOf(), n = P.length / 3;
  const r = 0.016;                                 // metres: half a line's width
  // every point into the world once, the jaw dropped to open the mouth: below the lips, at the front, most at the chin
  const X = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (M.open && y < LIP_Y && z > 0) {
      const dn = Math.min(1, (LIP_Y - y) / 0.012) * Math.min(1, Math.max(0, (y - CHIN_Y + 0.03) / 0.03)) * Math.min(1, z / 0.06);
      y -= 0.011 * M.open * dn;
    }
    [x, y, z] = age(x, y, z);
    const w = W(x * scale, (y - mid) * scale, z * scale);
    X[i * 3] = w[0]; X[i * 3 + 1] = w[1]; X[i * 3 + 2] = w[2];
  }
  // each edge a flat strip turned to the eye: a quarter of a round rod's cost, and the head has ~13k of them
  const ex = eye ? eye[0] : X[0], ey = eye ? eye[1] : X[1] + 10, ez = eye ? eye[2] : X[2];
  for (let e = 0; e < ED.length; e += 2) {
    const a = ED[e] * 3, c = ED[e + 1] * 3;
    const Ax = X[a], Ay = X[a + 1], Az = X[a + 2], Bx = X[c], By = X[c + 1], Bz = X[c + 2];
    const dx = Bx - Ax, dy = By - Ay, dz = Bz - Az, vx = Ax - ex, vy = Ay - ey, vz = Az - ez;
    let wx = dy * vz - dz * vy, wy = dz * vx - dx * vz, wz = dx * vy - dy * vx;
    const l = Math.hypot(wx, wy, wz) || 1; wx *= r / l; wy *= r / l; wz *= r / l;
    const vl = Math.hypot(vx, vy, vz) || 1;
    quad(b, [Ax + wx, Ay + wy, Az + wz], [Ax - wx, Ay - wy, Az - wz], [Bx - wx, By - wy, Bz - wz], [Bx + wx, By + wy, Bz + wz], [-vx / vl, -vy / vl, -vz / vl], line, E);
  }
  drawFeatures(b, W, M, mid, scale, line, E, ex, ey, ez);
}

// The features over the wire, in head metres: polylines laid as strips turned to the eye, twice the wire's width.
function drawFeatures(b, W, M, mid, scale, col, E, ex, ey, ez) {
  const { quad } = mesh, { ridge, wings, lipZ, eyes, sides } = wire, r = 0.032;
  const to = (q) => { const p = age(q[0], q[1], q[2]); return W(p[0] * scale, (p[1] - mid) * scale, p[2] * scale); };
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
  // the eyeballs: bare globes, three latitude rings and four meridians, no iris
  const S = 20;
  for (const [cx, cy, cz] of eyes) {
    for (const la of [-0.6, 0, 0.6]) poly(Array.from({ length: S }, (_, i) => { const a = i / S * 2 * Math.PI; return [cx + EYE_R * Math.cos(la) * Math.cos(a), cy + EYE_R * Math.sin(la), cz + EYE_R * Math.cos(la) * Math.sin(a)]; }), true);
    for (let m = 0; m < 4; m++) { const th = m / 4 * Math.PI; poly(Array.from({ length: S }, (_, i) => { const a = i / S * 2 * Math.PI; return [cx + EYE_R * Math.cos(a) * Math.cos(th), cy + EYE_R * Math.sin(a), cz + EYE_R * Math.cos(a) * Math.sin(th)]; }), true); }
  }
  // the nose: its ridge down from the brow and the wings across its base
  poly(ridge, false); poly(wings, false); for (const sd of sides) poly(sd, false);
  // the lips: outer and inner edges of each, the lower dropping with the jaw, the corners pulled in to round, out to spread
  const w = 0.024 * (1 + 0.3 * (M.wide || 0) - 0.35 * (M.round || 0));
  const gap = 0.011 * (M.open || 0) * (1 - 0.8 * (M.press || 0));
  const lipRow = (f) => Array.from({ length: LIP_N + 1 }, (_, i) => {
    const u = -1 + 2 * i / LIP_N, x = u * w, bow = Math.max(0, 1 - u * u);
    const zi = Math.max(0, Math.min(LIP_N, Math.round((x + 0.03) / 0.06 * LIP_N)));
    return [x, FACE.mouthY + f(bow, u), lipZ[zi]];
  });
  poly(lipRow((bw, u) => 0.0045 * bw * (1 - 0.35 * Math.exp(-u * u * 40)) + 0.0015 * gap / 0.011 * bw), false);   // upper, its cupid's bow
  poly(lipRow((bw) => 0.0006 * bw), false);                                                                            // upper's inner edge
  if (gap > 0.0008) poly(lipRow((bw) => -gap * Math.sqrt(bw)), false);                                                // lower's inner edge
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
  if (!speech) { rushFx(0); r.headExtra = null; r.ceilOff = false; r.headAt = null; return; }
  const t = now - speech.t0;
  if (t > speech.end + 3500) { rushFx(0); speech = null; r.headExtra = null; r.ceilOff = false; r.headAt = null; return; }
  const down = Math.min(1, t / speech.descend), up2 = Math.max(0, (t - speech.end) / 3500);
  const ez = (x) => 1 - (1 - x) ** 3;
  // its speed as a share of its fastest (the ease's slope), coming down and going back up, drives the blur
  rushFx(down < 1 ? (1 - down) ** 1.2 : up2 > 0 ? Math.min(1, up2 * 2) : 0);
  // it stays over the room, its chin a metre above the ceiling, seen through the wireframe ceiling's lines (r.ceilOff, which cuts the ceiling away, stays off:
  // interiors-near.js cuts the room below its ceiling, and the head's batch is drawn uncut, `over`)
  const hang = (r.L.h || 3) + HEAD.ry + 1, from = hang + 18;
  const cy = from + (hang - from) * ez(down) + (from - hang) * up2 * up2 + 0.08 * Math.sin(now / 900);
  let cu = 0, cv = (r.L.d || 12) / 2;
  if (set) {
    // two metres behind the set, on the far side from where you sit
    const loc0 = eye && r.L.local ? r.L.local(eye) : null;
    const dx = loc0 ? set.u - loc0[0] : 0, dz = loc0 ? set.v - loc0[1] : -1, l = Math.hypot(dx, dz) || 1;
    cu = set.u + dx / l * 2; cv = set.v + dz / l * 2;
  }
  let yaw = 0;
  const loc = eye && r.L.local ? r.L.local(eye) : null;
  if (loc) yaw = Math.atan2(loc[0] - cu, loc[1] - cv);
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  // it bows its face down at you, so from below you see eyes at the top, the nose, the mouth at the bottom, not its chin
  const ey = loc && Number.isFinite(loc[2]) ? loc[2] : 1.2;
  const flat = loc ? Math.hypot(loc[0] - cu, loc[1] - cv) : 0;
  const pitch = Math.min(1.45, Math.atan2(Math.max(0, cy - ey), flat));
  const pc = Math.cos(pitch), ps = Math.sin(pitch);
  // the mouth: the shape of the line being voiced this moment (lip-sync.js), at rest between lines
  const REST = { open: 0, wide: 0, round: 0, press: 0 };
  const M = (lips && mouthAt(lips.track, (now - lips.t0) / 1000)) || REST;
  const flick = t < 600 ? (Math.random() < 0.5 ? 0.3 : 1) : 1;
  const HW = (x, y0, z0) => {
    const y = y0 * pc - z0 * ps, z = z0 * pc + y0 * ps;   // pitched about its own ear-to-ear axis, face down
    return r.L.world(cu + x * cs + z * sn, cv - x * sn + z * cs, cy + y);
  };
  // ~13k lines take ~7 ms to lay, so the wire is laid at 30 Hz while it hangs and every frame while it moves fast
  if (!r.headExtra || now - (r.headBuilt || 0) > (down < 1 || up2 > 0 ? 0 : 33)) {
    const b = mesh.createBatch(1 << 17);
    drawHead(b, HW, now, M, flick, eye);
    r.headExtra = b.n ? { batch: b, ver: (r.headExtra?.ver || 0) + 1, over: true } : null;
    r.headBuilt = now;
  }
  r.ceilOff = false;   // the wireframe ceiling stays: the head is seen through its lines, behind them
  // where the camera looks while it talks (freelook-view.js archCam), and how hard: in as it comes down, out as it goes
  r.headAt = r.L.world(cu, cv, cy - HEAD.ry * 0.1);
  r.headLook = Math.min(1, t / 1800) * (1 - Math.min(1, up2 * 1.5));
}
