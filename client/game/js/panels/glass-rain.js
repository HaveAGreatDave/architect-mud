// Rain on a windscreen or canopy, for every seat that paints through windshield.js (aircraft,
// trucks, boats, the helm). Three layers, all on the pane:
//
//   · MIST: a fine film of tiny droplets that builds up while it rains and dries when it stops.
//     It's a mask on a low-res canvas, and where it is, the world behind is drawn blurred.
//   · BEADS: the drops you can count. Each is a little lens: the world through it upside down and
//     magnified, a dark rim and a highlight. They grow by soaking up mist until they're heavy.
//   · RUNNERS: a bead that lets go. Gravity at rest, the slipstream at speed (back and out to the
//     edges, flattening toward horizontal). A runner swallows any bead it touches, sheds a small
//     one now and then, and wipes a clear track through the mist, which fills in again.
//
// The wiper reaches in through `wipe` and erases all three where its blade is.
//
// State lives on the seat's state object (`st.rain`), keyed by the pane's size like the trails
// in windshield.js: a different pane (the side window on a shoulder check) starts dry.
// Nothing here is world state; it's paint.

const MIST_RES = 0.25;          // mist canvas size as a fraction of the pane
const BEAD_CAP = { rain: 70, storm: 120 };

function mkCanvas(w, h) {
  try {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  } catch {}
  return null;
}

function fresh(W, H) {
  const mw = Math.max(16, Math.round(W * MIST_RES)), mh = Math.max(16, Math.round(H * MIST_RES));
  const mist = mkCanvas(mw, mh), mg = mist?.getContext?.('2d') || null;
  return { key: `${Math.round(W)}x${Math.round(H)}`, W, H, mist, mg, mw, mh, beads: [], runners: [],
    snap: null, sg: null, blur: null, bg: null, t: 0, seed: 1 };
}

function rnd(s) { s.seed = (s.seed * 1664525 + 1013904223) >>> 0; return s.seed / 4294967296; }

// opts: { wet 0..1 (0 = drying), storm, speed 0..1, dt, wipe: { pivots, len, ang, active }, scale }
export function rainGlass(ctx, W, H, st, opts) {
  const key = `${Math.round(W)}x${Math.round(H)}`;
  if (!st.rain || st.rain.key !== key) st.rain = fresh(W, H);
  const R = st.rain, dt = Math.min(0.1, Math.max(0, opts.dt || 0));
  const wet = opts.wet || 0, sp = Math.max(0, Math.min(1, opts.speed || 0)), flat = sp * sp;
  const px = Math.max(0.6, Math.min(W, H) / 170);   // a bead's radius unit in pane pixels
  R.t += dt;
  // Nothing on the glass and nothing falling: skip all of it.
  if (!wet && !R.beads.length && !R.runners.length && !R.mistOn) return;

  const mg = R.mg, sx = R.mw / W, sy = R.mh / H;

  // ── Mist: speckle while it rains, evaporate always ──
  if (mg) {
    if (wet > 0) {
      const n = Math.round(wet * (opts.storm ? 1.4 : 0.8) * dt * R.mw * R.mh * 0.012 + rnd(R));
      mg.fillStyle = 'rgba(255,255,255,0.55)';
      for (let i = 0; i < n; i++) {
        mg.beginPath(); mg.arc(rnd(R) * R.mw, rnd(R) * R.mh, 0.4 + rnd(R) * 0.9, 0, 7); mg.fill();
      }
      R.mistOn = true;
    }
    // Drying: faster when it isn't raining, and the slipstream dries a canopy at speed.
    const dry = (wet > 0 ? 0.06 : 0.35) + sp * 0.25;
    mg.globalCompositeOperation = 'destination-out';
    mg.fillStyle = `rgba(0,0,0,${Math.min(1, dry * dt)})`;
    mg.fillRect(0, 0, R.mw, R.mh);
    mg.globalCompositeOperation = 'source-over';
    if (!wet && !R.beads.length && !R.runners.length) { R.dryT = (R.dryT || 0) + dt; if (R.dryT > 8) { mg.clearRect(0, 0, R.mw, R.mh); R.mistOn = false; } }
    else R.dryT = 0;
  }

  // ── Beads land ──
  const cap = (opts.storm ? BEAD_CAP.storm : BEAD_CAP.rain) * (0.5 + 0.5 * wet);
  if (wet > 0) {
    // At speed the drops hit harder and come thicker on the front of the pane.
    R.acc = (R.acc || 0) + dt * wet * (opts.storm ? 38 : 20) * (1 + sp * 1.5);
    while (R.acc >= 1) {
      R.acc -= 1;
      if (R.beads.length >= cap) break;
      const r = (0.8 + Math.pow(rnd(R), 2.2) * 3.4) * px;
      R.beads.push({ x: rnd(R) * W, y: rnd(R) * H, r, grow: 0.15 + rnd(R) * 0.5, a: 0 });
    }
  }

  // ── Beads grow; heavy ones (or any at speed) let go ──
  const letGo = 3.4 * px * (1 - flat * 0.6);
  for (let i = R.beads.length - 1; i >= 0; i--) {
    const b = R.beads[i];
    b.a = Math.min(1, b.a + dt * 6);
    if (wet > 0) b.r += dt * b.grow * px * 0.25 * wet;
    else b.r -= dt * px * 0.12;                         // evaporating
    if (b.r < 0.5 * px) { R.beads.splice(i, 1); continue; }
    if (b.r > letGo || (sp > 0.3 && rnd(R) < dt * sp * 3 * (b.r / (3 * px)))) {
      R.beads.splice(i, 1);
      R.runners.push({ x: b.x, y: b.y, r: b.r, v: 0, wob: rnd(R) * 6.28, shed: 0 });
    }
  }

  // ── Runners ──
  for (let i = R.runners.length - 1; i >= 0; i--) {
    const q = R.runners[i];
    const side = q.x < W / 2 ? -1 : 1;
    // Gravity at rest, slipstream at speed: the same blend the old beads used.
    let dx = side * flat * 1.7, dy = 1 - flat * 0.92;
    // A drop down dry glass picks its way: a small sideways wander, damped at speed.
    dx += Math.sin(R.t * 3 + q.wob) * 0.25 * (1 - flat);
    const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
    const target = (30 + q.r / px * 22) * px * (1 + sp * 4);
    q.v += (target - q.v) * Math.min(1, dt * 4);
    // Stick-slip: at rest a runner stutters, which is the look of a real one.
    const stutter = flat < 0.3 ? (0.35 + 0.65 * (Math.sin(R.t * 9 + q.wob * 3) > -0.2 ? 1 : 0)) : 1;
    const step = q.v * dt * stutter;
    const ox = q.x, oy = q.y;
    q.x += dx * step; q.y += dy * step; q.ang = Math.atan2(dy, dx) - Math.PI / 2;
    q.r -= dt * px * 0.25;                         // it leaves water behind it
    // Clear its track through the mist.
    if (mg && step > 0) {
      mg.globalCompositeOperation = 'destination-out';
      mg.strokeStyle = 'rgba(0,0,0,0.9)'; mg.lineCap = 'round';
      mg.lineWidth = Math.max(1, q.r * 1.6 * sx);
      mg.beginPath(); mg.moveTo(ox * sx, oy * sy); mg.lineTo(q.x * sx, q.y * sy); mg.stroke();
      mg.globalCompositeOperation = 'source-over';
    }
    // Swallow beads in its path.
    for (let j = R.beads.length - 1; j >= 0; j--) {
      const b = R.beads[j], d = Math.hypot(b.x - q.x, b.y - q.y);
      if (d < q.r + b.r * 0.8) { q.r = Math.sqrt(q.r * q.r + b.r * b.r); q.v *= 0.85; R.beads.splice(j, 1); }
    }
    // Shed a small bead behind now and then.
    q.shed += step;
    if (q.shed > 9 * px && q.r > 1.6 * px && R.beads.length < cap * 1.2) {
      q.shed = 0;
      const r = q.r * (0.25 + rnd(R) * 0.2);
      R.beads.push({ x: ox, y: oy, r, grow: 0.05, a: 1 });
      q.r = Math.sqrt(Math.max(0, q.r * q.r - r * r));
    }
    if (q.r < 0.7 * px || q.y > H + q.r * 2 || q.x < -q.r * 2 || q.x > W + q.r * 2) R.runners.splice(i, 1);
  }

  // ── The wiper erases ──
  const w = opts.wipe;
  if (w && w.active) {
    const hit = (x, y) => {
      for (const p of w.pivots) {
        const dx = x - p, dy = y - H * 1.02;
        if (Math.hypot(dx, dy) > w.len) continue;
        if (Math.abs(Math.atan2(dx, -dy) - w.ang) < 0.18) return true;
      }
      return false;
    };
    R.beads = R.beads.filter((b) => !hit(b.x, b.y));
    R.runners = R.runners.filter((q) => !hit(q.x, q.y));
    if (mg) {
      mg.globalCompositeOperation = 'destination-out';
      mg.strokeStyle = '#000'; mg.lineCap = 'round';
      for (const p of w.pivots) {
        mg.lineWidth = Math.max(2, w.len * 0.16 * sx);
        mg.beginPath(); mg.moveTo(p * sx, H * 1.02 * sy);
        mg.lineTo((p + Math.sin(w.ang) * w.len) * sx, (H * 1.02 - Math.cos(w.ang) * w.len) * sy); mg.stroke();
      }
      mg.globalCompositeOperation = 'source-over';
    }
  }

  paint(ctx, W, H, R, px);
}

// What's behind the glass this frame, copied at a reduced size so each bead can bend it.
function snapshot(ctx, W, H, R) {
  const cv = ctx.canvas;
  if (!cv || !(cv.width > 0) || !ctx.getTransform) return false;
  const m = ctx.getTransform();
  if (!m) return false;
  const dw = W * (m.a || 1), dh = H * (m.d || 1);
  const sw = Math.max(16, Math.round(W / 2)), sh = Math.max(16, Math.round(H / 2));
  if (!R.snap || R.snap.width !== sw || R.snap.height !== sh) {
    R.snap = mkCanvas(sw, sh); R.sg = R.snap?.getContext?.('2d') || null;
    R.blur = mkCanvas(sw, sh); R.bg = R.blur?.getContext?.('2d') || null;
  }
  if (!R.sg) return false;
  try { R.sg.clearRect(0, 0, sw, sh); R.sg.drawImage(cv, m.e, m.f, dw, dh, 0, 0, sw, sh); } catch { return false; }
  return true;
}

function paint(ctx, W, H, R, px) {
  const haveSnap = snapshot(ctx, W, H, R);
  // Mist: the world blurred, where the film is.
  if (R.mistOn && R.mist) {
    if (haveSnap && R.bg && 'filter' in R.bg) {
      const bg = R.bg, sw = R.blur.width, sh = R.blur.height;
      bg.globalCompositeOperation = 'source-over';
      bg.clearRect(0, 0, sw, sh);
      bg.filter = 'blur(3px) brightness(1.08)';
      bg.drawImage(R.snap, 0, 0);
      bg.filter = 'none';
      bg.globalCompositeOperation = 'destination-in';
      bg.drawImage(R.mist, 0, 0, sw, sh);
      bg.globalCompositeOperation = 'source-over';
      ctx.drawImage(R.blur, 0, 0, W, H);
    }
    // A faint grey sheen on top, so a dark night still reads as wet glass.
    ctx.save(); ctx.globalAlpha = 0.16; ctx.drawImage(R.mist, 0, 0, W, H); ctx.restore();
  }
  const sx = haveSnap ? R.snap.width / W : 0, sy = haveSnap ? R.snap.height / H : 0;
  const drawBead = (x, y, rx, ry, ang, a) => {
    if (haveSnap && rx > 1.6) {
      // The lens: the world from a patch about 3x the bead's size, flipped, squeezed into it.
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, 7); ctx.clip();
      ctx.globalAlpha = a;
      const k = 3.2, srx = rx * k, sry = ry * k;
      ctx.scale(1, -1);
      try { ctx.drawImage(R.snap, (x - srx) * sx, (y - sry) * sy, srx * 2 * sx, sry * 2 * sy, -rx, -ry, rx * 2, ry * 2); } catch {}
      ctx.restore();
    }
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    // Dark rim (total internal reflection), bright lower crescent, sky-side highlight.
    ctx.globalAlpha = a;
    ctx.strokeStyle = 'rgba(8,14,20,0.45)'; ctx.lineWidth = Math.max(0.6, rx * 0.22);
    ctx.beginPath(); ctx.ellipse(0, 0, rx * 0.92, ry * 0.92, 0, 0, 7); ctx.stroke();
    if (rx > 1.6) {
      ctx.strokeStyle = 'rgba(230,245,255,0.35)'; ctx.lineWidth = Math.max(0.5, rx * 0.12);
      ctx.beginPath(); ctx.ellipse(0, 0, rx * 0.72, ry * 0.72, 0, Math.PI * 0.25, Math.PI * 0.75); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.arc(-rx * 0.3, -ry * 0.38, Math.max(0.5, rx * 0.2), 0, 7); ctx.fill();
    ctx.restore();
  };
  for (const b of R.beads) drawBead(b.x, b.y, b.r, b.r * 0.92, 0, b.a);
  for (const q of R.runners) {
    // Elongated along its motion: a fat head with a little tail.
    const ang = q.ang || 0, stretch = 1 + Math.min(1.2, q.v / (120 * px));
    drawBead(q.x, q.y, q.r * 1.05, q.r * 1.05 * stretch, ang, 1);
  }
}
