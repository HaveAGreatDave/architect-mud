// THE GOO LENS: the vat's fluid between your eye and the room while you hang in a release vat (room-vatcycle.js cam
// hands back `goo`). Under the surface the room is blurred and stained lime through it, light comes down in shafts
// from the top, and the bubbles the plunge drove in come up past your face, thick at first and thinning out. When the
// drain takes the fluid its surface comes down past your eye: a bright wobbling waterline sweeps down the view, clear
// air above it and goo below, and once you're out of it the gel left on your eyes slides off in slow runs.
//
// freelook-view.js (GLASS one-world) and room-stage.js call `gooLens(goo, now)` every frame of your arrival, and
// `gooLens(null)` once it's done. Picture and a little sound only: it decides nothing.
import { loadCss } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./vat-goo-lens.css', import.meta.url));
const SCALE = 0.34;           // the canvas against the screen: soft things, so a third is plenty
const MENISCUS = 0.32;        // m of depth either side of the eye that the waterline takes to cross the view
const RUNS_S = 3.2;           // how long the gel on your eyes takes to slide off once you're out

let L = null, spent = false;   // spent: this arrival's lens has run off; nothing more till it's over (a null)
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

function mount() {
  if (!document.getElementById('vgl-css')) { const st = document.createElement('style'); st.id = 'vgl-css'; st.textContent = CSS; document.head.appendChild(st); }
  const root = document.createElement('div'); root.className = 'vgl';
  const tint = document.createElement('div'); tint.className = 'vgl-tint';
  const cv = document.createElement('canvas');
  root.append(tint, cv);
  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add('vgl-on'));
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return { root, tint, cv, g: cv.getContext('2d'), bubbles: [], runs: [], last: 0, wasUnder: false, outAt: 0, nextBlip: 0, reduced, gone: 0 };
}

// a bubble blip through the goo (SIREN): a sine bent upward, low and dull because you're hearing it through fluid
function blip() {
  const f = rnd(120, 260);
  try {
    window.AudioEngine?.playSfx({ id: 'sfx_vat_soak_bubble', name: 'sfx_vat_soak_bubble', category: 'sfx', priority: 2,
      config: { duration: 0.25, layers: [{ waveform: 'sine', freq: f, pitchBend: { to: f * 2.1, time: 0.08 }, filter: { type: 'lowpass', freq: 700, q: 2 }, adsr: { a: 0.004, d: 0.1, s: 0, r: 0.05 }, gain: 0.16 }] } }, 0.45);
  } catch { /* the picture still plays */ }
}

/** One frame of the lens: `goo` from the vat cycle's cam ({ depth, churn, drain, plunge }), or null when it's over. */
export function gooLens(goo, now = performance.now()) {
  if (!goo) {
    spent = false;
    if (L && !L.gone) { const l = L; l.gone = now; l.root.classList.remove('vgl-on'); setTimeout(() => { l.root.remove(); if (L === l) L = null; }, 400); }
    return;
  }
  if (spent) return;
  if (!L || L.gone) { if (goo.depth <= -MENISCUS) return; L = mount(); }
  const S = L, dt = S.last ? Math.min(0.1, (now - S.last) / 1000) : 0; S.last = now;
  const W = Math.max(1, Math.round(innerWidth * SCALE)), H = Math.max(1, Math.round(innerHeight * SCALE));
  if (S.cv.width !== W || S.cv.height !== H) { S.cv.width = W; S.cv.height = H; }
  const g = S.g, t = now / 1000;
  // where the surface crosses the view: 0 the top of the screen, 1 the bottom; deep under, it's above the top
  const line = clamp01(0.5 - goo.depth / MENISCUS * 0.5);
  const under = goo.depth > -MENISCUS;
  if (under) S.wasUnder = true;
  if (S.wasUnder && !under && !S.outAt) {
    S.outAt = now;
    // the gel left on your eyes: fat runs that slide off slowly, each from where the surface left it
    for (let i = 0; i < (S.reduced ? 5 : 11); i++) S.runs.push({ x: rnd(0.02, 0.98), y: rnd(-0.1, 0.5), w: rnd(0.025, 0.07), v: rnd(0.05, 0.16), len: rnd(0.08, 0.3), a: rnd(0.35, 0.7) });
  }
  // the tint stands below the waterline only, with the line's own wobble
  S.tint.style.clipPath = under ? `inset(${(line * 100).toFixed(2)}% 0 0 0)` : 'inset(100% 0 0 0)';
  g.clearRect(0, 0, W, H);
  const yL = line * H;
  if (under) {
    // shafts of light down through the fluid from the top, swaying
    const shafts = S.reduced ? 3 : 6;
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < shafts; i++) {
      const x0 = (0.12 + i * 0.16 + 0.05 * Math.sin(t * 0.4 + i * 1.7)) * W, lean = (0.08 + 0.05 * Math.sin(t * 0.3 + i)) * W;
      const grd = g.createLinearGradient(0, yL, 0, H);
      const k = (0.07 + 0.05 * Math.sin(t * 0.9 + i * 2.3)) * (1 - goo.drain * 0.6);
      grd.addColorStop(0, `rgba(220,255,170,${k.toFixed(3)})`); grd.addColorStop(1, 'rgba(220,255,170,0)');
      g.fillStyle = grd;
      g.beginPath(); g.moveTo(x0, yL); g.lineTo(x0 + W * 0.05, yL); g.lineTo(x0 + W * 0.05 + lean, H); g.lineTo(x0 - W * 0.03 + lean, H); g.closePath(); g.fill();
    }
    // bubbles: many in the churn straight after the plunge, a slow few once it settles; they come up past your face,
    // growing as they near, and wobble because it's thick
    const rate = (S.reduced ? 6 : 16) * (0.25 + 1.6 * Math.max(goo.churn, Math.exp(-Math.max(0, goo.plunge) / 1.4)));
    let n = rate * dt;
    while (n > 0) { if (Math.random() < n) S.bubbles.push({ x: rnd(0.05, 0.95), y: rnd(0.9, 1.15), r: rnd(0.004, 0.014), v: rnd(0.08, 0.2), ph: rnd(0, 6.3), grow: rnd(0.3, 0.9) }); n -= 1; }
    if (now > S.nextBlip && !S.reduced) { blip(); S.nextBlip = now + rnd(350, 1100) / (0.4 + goo.churn); }
  }
  g.globalCompositeOperation = 'source-over';
  if (!under) S.bubbles.length = 0;
  for (let i = S.bubbles.length - 1; i >= 0; i--) {
    const b = S.bubbles[i];
    b.y -= b.v * dt * (1 + (1 - b.y) * 0.6); b.r += b.grow * 0.004 * dt;
    if (b.y < line - 0.01 || b.y < -0.05) { S.bubbles.splice(i, 1); continue; }
    const x = (b.x + 0.012 * Math.sin(t * 3 + b.ph)) * W, y = b.y * H, r = b.r * W;
    g.strokeStyle = 'rgba(230,255,200,0.55)'; g.lineWidth = Math.max(1, r * 0.18);
    g.beginPath(); g.ellipse(x, y, r, r * 0.9, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,255,240,0.6)';
    g.beginPath(); g.arc(x - r * 0.35, y - r * 0.35, r * 0.25, 0, Math.PI * 2); g.fill();
  }
  if (under && line > 0.002) {
    // the waterline: a bright, thick, wobbling lip of gel, with the underside of the surface lit just below it
    g.beginPath();
    for (let x = 0; x <= W; x += 3) { const u = x / W; const y = yL + H * (0.012 * Math.sin(u * 9 + t * 2.4) + 0.008 * Math.sin(u * 23 - t * 3.1)); x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.strokeStyle = 'rgba(230,255,190,0.9)'; g.lineWidth = Math.max(2, H * 0.012); g.stroke();
    g.lineTo(W, yL + H * 0.06); g.lineTo(0, yL + H * 0.06); g.closePath();
    const lg = g.createLinearGradient(0, yL, 0, yL + H * 0.06); lg.addColorStop(0, 'rgba(200,255,150,0.5)'); lg.addColorStop(1, 'rgba(200,255,150,0)');
    g.fillStyle = lg; g.fill();
  }
  // out of it: the runs of gel down your eyes, and the last of the lens fades
  if (S.outAt) {
    const k = (now - S.outAt) / 1000;
    const fade = 1 - clamp01((k - RUNS_S * 0.6) / (RUNS_S * 0.4));
    for (const r of S.runs) {
      r.y += r.v * dt * (0.4 + k * 0.5);
      const x = r.x * W, y = r.y * H, w = r.w * W, l = r.len * H;
      const grd = g.createLinearGradient(0, y - l, 0, y + w);
      grd.addColorStop(0, 'rgba(150,240,90,0)'); grd.addColorStop(0.7, `rgba(150,240,90,${(r.a * 0.5 * fade).toFixed(3)})`); grd.addColorStop(1, `rgba(220,255,180,${(r.a * fade).toFixed(3)})`);
      g.fillStyle = grd;
      g.beginPath(); g.moveTo(x - w * 0.35, y - l); g.quadraticCurveTo(x - w * 0.5, y, x, y + w * 0.5); g.quadraticCurveTo(x + w * 0.5, y, x + w * 0.35, y - l); g.closePath(); g.fill();
    }
    if (k > RUNS_S) { gooLens(null, now); spent = true; }
  }
}
