// THE GOO LENS: the vat's fluid between your eye and the room while you hang in a release vat (room-vatcycle.js cam
// hands back `goo`). Under the surface the room is blurred and stained lime through it, light comes down in shafts
// from the top, and the bubbles the plunge drove in come up past your face, thick at first and thinning out. When the
// drain takes the fluid its surface comes down past your eye, and once you're out of it the gel left on your eyes
// slides off in slow runs.
//
// It's drawn in the camera's own perspective (goo.yaw, goo.pitch, goo.f), so it holds still in the vat as you look
// round: the surface meets the glass in a ring (goo.wall out, goo.depth over your eye), and every ray steeper than
// that ring meets the surface before the glass. From under it, that part of the view is the surface seen from below:
// the room through it inside Snell's window (41 degrees up and steeper), a dark green mirror outside it. From over it,
// it's the goo you're stood in, below the ring. The bubbles are points in the fluid round you, rising, drawn with the
// camera. Only the runs of gel are on your eyes, so they stay on the screen.
//
// freelook-view.js (GLASS one-world) calls `gooLens(goo, now)` every frame of your arrival, and `gooLens(null)` once
// it's done. Picture and a little sound only: it decides nothing.
import { loadCss } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./vat-goo-lens.css', import.meta.url));
const SCALE = 0.34;           // the canvas against the screen: soft things, so a third is plenty
const MENISCUS = 0.32;        // m: the lens mounts once the surface is this close over or under your eye
const RUNS_S = 3.2;           // how long the gel on your eyes takes to slide off once you're out
const SNELL = Math.asin(1 / 1.33);   // the window's half-angle from straight up (water's, near enough for the goo)
const COLS = 40, ROWS = 36;   // the scan that finds the ring on the screen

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
  return { root, tint, cv, g: cv.getContext('2d'), bubbles: [], runs: [], last: 0, wasUnder: false, outAt: 0, nextBlip: 0, reduced, gone: 0, clip: '' };
}

// a bubble blip through the goo (SIREN): a sine bent upward, low and dull because you're hearing it through fluid
function blip() {
  const f = rnd(120, 260);
  try {
    window.AudioEngine?.playSfx({ id: 'sfx_vat_soak_bubble', name: 'sfx_vat_soak_bubble', category: 'sfx', priority: 2,
      config: { duration: 0.25, layers: [{ waveform: 'sine', freq: f, pitchBend: { to: f * 2.1, time: 0.08 }, filter: { type: 'lowpass', freq: 700, q: 2 }, adsr: { a: 0.004, d: 0.1, s: 0, r: 0.05 }, gain: 0.16 }] } }, 0.45);
  } catch { /* the picture still plays */ }
}

// The camera, in canvas pixels: a point round your eye (an azimuth `az` in radians, turning the way yaw does, `rho` m
// out and `y` m up) to the screen, or null behind you; and a screen pixel back to its ray's elevation. No roll in the vat.
function camOf(goo, W, H) {
  const yaw = (goo.yaw || 0) * Math.PI / 180, p = goo.pitch || 0, cp = Math.cos(p), sp = Math.sin(p);
  const F = (goo.f || 0.6) * W;
  return {
    F,
    put(az, rho, y) {
      const a = az - yaw, right = rho * Math.sin(a), fwd = rho * Math.cos(a);
      const yc = y * cp - fwd * sp, zc = fwd * cp + y * sp;
      return zc < 0.02 ? null : { x: W / 2 + (right / zc) * F, y: H / 2 - (yc / zc) * F, z: zc };
    },
    elev(x, y) {
      const a = (x - W / 2) / F, b = (H / 2 - y) / F;
      return Math.atan2(b * cp + sp, Math.hypot(a, cp - b * sp));
    },
  };
}

// The part of the screen whose rays are steeper than elevation `e0` (`up`) or shallower (!up): a cone about straight
// up or straight down, so convex on the screen and one run down each column. Its outline as [x, y, onEdge] pixels,
// down the left of the runs' tops and back along their bottoms, or null if none of the screen is in it.
function coneOf(C, e0, up, W, H) {
  const inK = (x, y) => (up ? C.elev(x, y) > e0 : C.elev(x, y) < e0);
  const edge = (x, y0, y1) => { let a = y0, b = y1; const ia = inK(x, a); for (let i = 0; i < 7; i++) { const m = (a + b) / 2; if (inK(x, m) === ia) a = m; else b = m; } return (a + b) / 2; };
  const tops = [], bots = [];
  for (let c = 0; c <= COLS; c++) {
    const x = (c / COLS) * W;
    let first = -1, last = -1;
    for (let r = 0; r <= ROWS; r++) if (inK(x, (r / ROWS) * H)) { if (first < 0) first = r; last = r; }
    if (first < 0) continue;
    const yt = first === 0 ? 0 : edge(x, ((first - 1) / ROWS) * H, (first / ROWS) * H);
    const yb = last === ROWS ? H : edge(x, (last / ROWS) * H, ((last + 1) / ROWS) * H);
    tops.push([x, yt, first === 0]); bots.push([x, yb, last === ROWS]);
  }
  if (!tops.length) return null;
  // (a column at the side of the screen is on the edge there too)
  const out = [...tops, ...bots.reverse()];
  for (const q of out) if (q[0] <= 0.5 || q[0] >= W - 0.5) q[2] = true;
  return out;
}
const pct = (q, W, H) => `${((q[0] / W) * 100).toFixed(2)}% ${((q[1] / H) * 100).toFixed(2)}%`;
const fillPoly = (g, P) => { g.beginPath(); P.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); g.fill(); };

/** One frame of the lens: `goo` from the vat cycle's cam ({ depth, churn, drain, plunge, wall } and the view's yaw,
 *  pitch and f, focal over width), or null when it's over. */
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
  const g = S.g, t = now / 1000, C = camOf(goo, W, H);
  const h = goo.depth, R = Math.max(0.2, goo.wall || 0.5), under = h > 0, e0 = Math.atan2(h, R);
  if (under) S.wasUnder = true;
  if (S.wasUnder && h < -0.04 && !S.outAt) {
    S.outAt = now;
    // the gel left on your eyes: fat runs that slide off slowly, each from where the surface left it
    for (let i = 0; i < (S.reduced ? 5 : 11); i++) S.runs.push({ x: rnd(0.02, 0.98), y: rnd(-0.1, 0.5), w: rnd(0.025, 0.07), v: rnd(0.05, 0.16), len: rnd(0.08, 0.3), a: rnd(0.35, 0.7) });
  }
  // K: from under, the rays that meet the surface before the glass (steeper than the ring); from over it, the rays
  // down into the goo (shallower than it). The blur and stain take the goo's part of the screen.
  const K = S.outAt ? null : coneOf(C, e0, under, W, H);
  let clip;
  if (S.outAt) clip = 'inset(100% 0 0 0)';
  else if (under) clip = K ? `polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, ${K.map((q) => pct(q, W, H)).join(', ')}, ${pct(K[0], W, H)}, 0% 0%)` : 'none';
  else clip = K ? `polygon(${K.map((q) => pct(q, W, H)).join(', ')})` : 'inset(100% 0 0 0)';
  if (clip !== S.clip) { S.tint.style.clipPath = clip; S.clip = clip; }
  g.clearRect(0, 0, W, H);
  if (under && K) {
    // the surface from below: a green mirror of the vat's own depths, and the room bright through Snell's window
    g.fillStyle = 'rgba(20,90,30,0.55)'; fillPoly(g, K);
    // (deep under a small surface, the whole of it is inside the window: no mirror ring, and its edge is the waterline)
    const wE = Math.PI / 2 - SNELL, win = wE > e0 + 0.01 ? coneOf(C, wE, true, W, H) : K;
    if (win) {
      const z = C.put(0, 1e-4, 1) || { x: W / 2, y: -H };
      const grd = g.createRadialGradient(z.x, z.y, 0, z.x, z.y, Math.max(W, H) * 0.9);
      grd.addColorStop(0, 'rgba(235,255,210,0.12)'); grd.addColorStop(0.7, 'rgba(180,255,150,0.06)'); grd.addColorStop(1, 'rgba(120,220,100,0.22)');
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,0.9)'; fillPoly(g, win);
      g.globalCompositeOperation = 'source-over'; g.fillStyle = grd; fillPoly(g, win);
      // the surface's ripples, bright lines of light across it that slide and bend
      g.save(); g.beginPath(); win.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); g.clip();
      g.strokeStyle = 'rgba(240,255,220,0.16)'; g.lineWidth = Math.max(1, H * 0.004);
      for (let i = 0; i < 9; i++) {
        g.beginPath();
        for (let x = 0; x <= W; x += 6) { const y = H * (i / 9) + H * 0.03 * Math.sin(x / W * 7 + t * (0.9 + i * 0.13) + i * 2.1) + H * 0.012 * Math.sin(x / W * 19 - t * 1.7 + i); x ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke();
      }
      g.restore();
      // its rim, where it goes over to the mirror, bright and moving with the waves
      g.strokeStyle = 'rgba(220,255,190,0.5)'; g.lineWidth = Math.max(1.5, H * 0.006);
      g.beginPath(); let on = false;
      if (win !== K) for (const q of win) { if (q[2]) { on = false; continue; } const y = q[1] + H * 0.006 * Math.sin(q[0] / W * 17 + t * 2.2); on ? g.lineTo(q[0], y) : g.moveTo(q[0], y); on = true; }
      g.stroke();
    }
  }
  if (under) {
    // shafts of light down through the fluid from the surface, slanting in toward straight up as you look up at it
    const shafts = S.reduced ? 3 : 6, z = C.put(0, 1e-4, 1), zx = z ? z.x : W / 2, zy = z ? Math.max(-8 * H, z.y) : -8 * H;
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < shafts; i++) {
      const xb = (0.05 + i * 0.18 + 0.05 * Math.sin(t * 0.4 + i * 1.7)) * W, wd = (0.06 + 0.03 * Math.sin(t * 0.3 + i)) * W;
      const top = (q) => [zx + (q - zx) * 0.25, zy + (H - zy) * 0.75];   // a quarter of the way out from straight up
      const [ax, ay] = top(xb), [bx, by] = top(xb + wd);
      const y0 = Math.max(0, ay);
      const grd = g.createLinearGradient(0, y0, 0, H);
      const k = (0.07 + 0.05 * Math.sin(t * 0.9 + i * 2.3)) * (1 - goo.drain * 0.6);
      grd.addColorStop(0, `rgba(220,255,170,${k.toFixed(3)})`); grd.addColorStop(1, 'rgba(220,255,170,0)');
      g.fillStyle = grd;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(xb + wd, H); g.lineTo(xb, H); g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    // bubbles: many in the churn straight after the plunge, a slow few once it settles. Points in the fluid round you,
    // rising from below and past your face, growing as they come up, wobbling because it's thick
    const rate = (S.reduced ? 14 : 40) * (0.25 + 1.6 * Math.max(goo.churn, Math.exp(-Math.max(0, goo.plunge) / 1.4)));
    let n = rate * dt;
    while (n > 0) {
      if (Math.random() < n) {
        const close = Math.random() < 0.25;
        S.bubbles.push({ az: rnd(0, Math.PI * 2), rho: close ? rnd(0.06, 0.16) : rnd(0.12, R * 0.95), y: rnd(-1.4, -0.4), r: rnd(0.002, 0.007), v: rnd(0.12, 0.3), ph: rnd(0, 6.3), grow: rnd(0.002, 0.006) });
      }
      n -= 1;
    }
    if (now > S.nextBlip && !S.reduced) { blip(); S.nextBlip = now + rnd(350, 1100) / (0.4 + goo.churn); }
  }
  if (!under) S.bubbles.length = 0;
  for (let i = S.bubbles.length - 1; i >= 0; i--) {
    const b = S.bubbles[i];
    b.y += b.v * dt; b.r += b.grow * dt; b.az += 0.05 * Math.sin(t * 2 + b.ph) * dt / Math.max(0.1, b.rho);
    if (b.y > h) { S.bubbles.splice(i, 1); continue; }   // up through the surface
    const q = C.put(b.az, b.rho, b.y + 0.004 * Math.sin(t * 5 + b.ph));
    if (!q) continue;
    const r = Math.max(0.6, (b.r / q.z) * C.F);
    if (q.x < -r || q.x > W + r || q.y < -r || q.y > H + r) continue;
    // nearer ones are clearer, further ones fade into the green; one right by your eye is a soft blur, not a hoop
    const a = Math.exp(-q.z * 1.6) * Math.min(1, (H * 0.05) / r);
    g.strokeStyle = `rgba(230,255,200,${(0.6 * a).toFixed(3)})`; g.lineWidth = Math.max(0.8, r * 0.1);
    g.beginPath(); g.ellipse(q.x, q.y, r, r * 0.88, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = `rgba(255,255,240,${(0.7 * a).toFixed(3)})`;
    g.beginPath(); g.arc(q.x - r * 0.35, q.y - r * 0.35, r * 0.25, 0, Math.PI * 2); g.fill();
  }
  // the ring where the surface meets the glass: a bright, thick, wobbling lip of gel, brightest as it passes your eye
  if (K && !S.outAt) {
    const k = Math.exp(-Math.abs(h) * 4);
    if (k > 0.03) {
      g.strokeStyle = `rgba(230,255,190,${(0.9 * k).toFixed(3)})`; g.lineWidth = Math.max(2, H * 0.012);
      g.beginPath(); let on = false;
      for (const q of K) {
        if (q[2]) { on = false; continue; }
        const u = q[0] / W, y = q[1] + H * (0.012 * Math.sin(u * 9 + t * 2.4) + 0.008 * Math.sin(u * 23 - t * 3.1));
        on ? g.lineTo(q[0], y) : g.moveTo(q[0], y); on = true;
      }
      g.stroke();
    }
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
