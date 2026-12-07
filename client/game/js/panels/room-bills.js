// Paper money thrown at a dancer: the notes a tip is paid in (client/shared/tip-bills.js), drawn on the glass over a
// 3D room and following her as the camera moves. What happens to them is what she does with them (tipHow):
//   floor  thrown up over the rail, they tumble down like paper onto the stage at her feet and lie there till she
//          bends over and picks them up, one at a time
//   hip    one folded lengthwise, flicked to her hip and tucked in with a snap
//   chest  fanned in your hand like cards, a flick for each, then the fan slid into her cleavage
// A picture only: the money is the verb's (plugins/strippers), and it plays when the verb is sent. The Room Stage
// (room-stage.js) and a room walked in GLASS (freelook-view.js) both call it.
import { loadCss } from '../../../shared/dom.js';
import { billsFor, tipHow } from '../../../shared/tip-bills.js';
import { cachetSfx } from './cachet-motion.js';

const CSS = await loadCss(new URL('./room-bills.css', import.meta.url));
function ensureCss() {
  if (document.getElementById('room-bills-styles')) return;
  const s = document.createElement('style');
  s.id = 'room-bills-styles';
  s.textContent = CSS;
  document.head.appendChild(s);
}

// a note's flick off the wad, and its landing on the stage; the snap of elastic at the hip
const FLICK = [{ waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 3800, q: 1.4 }, adsr: { a: 0.001, d: 0.035, s: 0, r: 0.03 }, gain: 0.45 },
  { waveform: 'noise', noiseMix: 1, filter: { type: 'highpass', freq: 6000, q: 0.7 }, adsr: { a: 0.002, d: 0.06, s: 0, r: 0.04 }, gain: 0.2 }];
const PAT = [{ waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 1400, q: 0.7 }, adsr: { a: 0.001, d: 0.04, s: 0, r: 0.03 }, gain: 0.3 }];
const SNAP = [{ waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 1800, q: 2.2 }, adsr: { a: 0.001, d: 0.02, s: 0, r: 0.02 }, gain: 0.6 },
  { waveform: 'sine', freq: 340, pitchBend: { to: 180, time: 0.03 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02 }, gain: 0.2 }];
const sfx = (id, layers, vol, ms = 0) => setTimeout(() => { try { cachetSfx(id, 0.12, layers, vol * (0.85 + 0.3 * Math.random())); } catch { /* no audio */ } }, ms);

function noteEl(b) {
  const el = document.createElement('div');
  el.className = 'rb-note';
  el.style.setProperty('--paper', b.paper); el.style.setProperty('--ink', b.ink);
  el.innerHTML = `<i class="rb-v">${b.v}</i><i class="rb-face"></i><i class="rb-v rb-v2">${b.v}</i>`;
  return el;
}
const ease = (t) => 1 - (1 - t) ** 3;
const clamp01 = (t) => Math.max(0, Math.min(1, t));

// host: the element over the 3D view. spots(): { feet, hip, chest } screen points in host pixels (or null while
// she's off screen), asked each frame. amount: the tip. bare: she has nothing left on (tipHow).
export function throwBills(host, spots, amount, { bare = false } = {}) {
  if (!host || typeof spots !== 'function') return;
  ensureCss();
  const how = tipHow(amount, bare), bills = billsFor(amount, how === 'chest' ? 8 : 12);
  if (!bills.length) return;
  const b = host.getBoundingClientRect(), W = b.width, H = b.height;
  if (!W) return;
  const layer = document.createElement('div');
  layer.className = 'rb-layer';
  host.appendChild(layer);
  const t0 = performance.now();
  const notes = bills.map((bill, i) => {
    const el = noteEl(bill);
    layer.appendChild(el);
    // where it leaves your hand, and its own tumble: spin rates, the sway of its fall, where on the stage it lands
    return { el, i, x0: W * (0.44 + 0.12 * Math.random()), y0: H + 24, spinX: 1.6 + 1.6 * Math.random(), spinY: 0.7 + Math.random(), ph: Math.random() * 6.28,
      sway: 18 + 26 * Math.random(), land: [(Math.random() - 0.5) * 70, (Math.random() - 0.3) * 18], lie: (Math.random() - 0.5) * 60, landed: false };
  });
  let last = { feet: null, hip: null, chest: null };
  const where = () => { const s = spots(); if (s) last = { feet: s.feet || last.feet, hip: s.hip || last.hip, chest: s.chest || last.chest }; return last; };
  const put = (n, x, y, tf, op = 1) => { n.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) ${tf}`; n.el.style.opacity = op; };

  // floor: thrown 0.35 s apart up over the rail, a tumbling fall onto the stage, a wait while she bends over, then
  // gathered one at a time (her clip, tipPickUp, picks at 0.38, 0.48 and 0.58 of 4.6 s)
  const PICK = [0.38, 0.48, 0.58].map((k) => k * 4600);
  // chest: the fan in your hand for a beat, then slid in
  const FAN_MS = 300 + 140 * bills.length;
  let done = false;
  function frame(now) {
    if (done) return;
    const t = now - t0, at = where();
    let alive = 0;
    for (const n of notes) {
      if (how === 'floor') {
        const start = n.i * 160, u = (t - start) / 1000;
        if (u < 0) { n.el.style.opacity = 0; alive++; continue; }
        const to = at.feet;
        if (!to) { n.el.style.opacity = 0; alive++; continue; }
        const tx = to.x + n.land[0], ty = to.y + n.land[1];
        // the throw: 0.45 s up to over her head, then the paper's own slow fall, swinging side to side as a leaf does
        const up = 0.45, fall = 1.3;
        if (u < up) {
          const k = ease(u / up), ax = n.x0 + (tx - n.x0) * 0.8, ay = to.y - H * 0.32;
          put(n, n.x0 + (ax - n.x0) * k, n.y0 + (ay - n.y0) * k, `rotateX(${u * 900 * n.spinX}deg) rotateY(${u * 500 * n.spinY}deg)`);
        } else if (u < up + fall) {
          const k = (u - up) / fall, ax = n.x0 + (tx - n.x0) * 0.8, ay = to.y - H * 0.32;
          const sw = Math.sin(k * 7 + n.ph) * n.sway * (1 - k);
          const tilt = Math.cos(k * 7 + n.ph) * 40 * (1 - k);
          put(n, ax + (tx - ax) * k + sw, ay + (ty - ay) * (k * k * 0.6 + k * 0.4), `rotateZ(${tilt + n.lie * k}deg) rotateX(${(1 - k) * 60 * Math.sin(k * 11 + n.ph) + 62 * k}deg)`);
        } else {
          if (!n.landed) { n.landed = true; sfx('sfx_bill_land', PAT, 0.25); }
          // lying on the stage, flat; picked up in turn, each lifting to her hand and gone
          const pickAt = PICK[n.i % PICK.length] + Math.floor(n.i / PICK.length) * 260;
          const g = clamp01((t - pickAt) / 260);
          put(n, tx, ty - 40 * g, `rotateZ(${n.lie}deg) rotateX(${62 * (1 - g)}deg) scale(${1 - 0.5 * g})`, 1 - g);
          if (g >= 1) continue;
        }
        alive++;
      } else if (how === 'hip') {
        // one at a time, folded lengthwise, flicked straight in and tucked
        const start = n.i * 220, u = (t - start) / 1000, to = at.hip;
        if (u < 0 || !to) { n.el.style.opacity = 0; alive++; continue; }
        const fly = 0.5, tuck = 0.35;
        if (u < fly) {
          const k = ease(u / fly);
          put(n, n.x0 + (to.x - n.x0) * k, n.y0 + (to.y - n.y0) * k - Math.sin(k * Math.PI) * 60, `rotateZ(${-30 + 120 * k}deg) scaleY(0.5)`);
        } else if (u < fly + tuck) {
          const k = (u - fly) / tuck;
          if (!n.tucked) { n.tucked = true; sfx('sfx_bill_snap', SNAP, 0.4, 120); }
          put(n, to.x, to.y + 10 * k, `rotateZ(90deg) scaleY(0.5) scaleX(${1 - 0.7 * k})`, 1 - k * k);
        } else continue;
        alive++;
      } else {
        // the fan: the notes spread out in your hand low in the picture, a flick as each comes off the wad
        const to = at.chest, k0 = n.i / Math.max(1, notes.length - 1) - 0.5, fanX = W * 0.5, fanY = H - 70;
        const show = clamp01((t - n.i * 140) / 160);
        if (show > 0 && !n.flicked) { n.flicked = true; sfx('sfx_bill_flick', FLICK, 0.35); }
        if (t < FAN_MS) { put(n, fanX + k0 * 26, fanY + Math.abs(k0) * 10, `rotate(${k0 * 70 * show}deg) translateY(-18px) scale(1.25)`, show); alive++; continue; }
        if (!to) { alive++; continue; }
        const u = (t - FAN_MS) / 1000, fly = 0.55, slide = 0.45;
        if (u < fly) {
          const k = ease(u / fly), sc = 1.25 - 0.75 * k;
          put(n, fanX + k0 * 26 * (1 - k) + (to.x - fanX) * k, fanY + (to.y - fanY) * k - Math.sin(k * Math.PI) * 40, `rotate(${k0 * 70 * (1 - k) + 90 * k}deg) translateY(${-18 * (1 - k)}px) scale(${sc})`);
        } else if (u < fly + slide) {
          const k = (u - fly) / slide;
          if (n.i === 0 && !n.slid) { n.slid = true; sfx('sfx_bill_flick', FLICK, 0.3); }
          // slid down in between: shortening from the top as it goes in
          put(n, to.x, to.y + 8 * k, `rotate(90deg) scale(0.5) scaleX(${1 - 0.85 * k})`, 1 - k * k * k);
        } else continue;
        alive++;
      }
    }
    if (!alive || t > 9000) { done = true; layer.remove(); return; }
    requestAnimationFrame(frame);
  }
  // the throw's own flicks, one per note as it leaves your hand
  if (how !== 'chest') notes.forEach((n) => sfx('sfx_bill_flick', FLICK, 0.3, n.i * (how === 'floor' ? 160 : 220)));
  requestAnimationFrame(frame);
}
