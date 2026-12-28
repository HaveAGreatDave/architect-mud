// ROOM · THE LIFT'S PANEL (docs/proposals/building-stage.md). A hologram hung off the reader on a lift car's
// right-hand wall: amber light off a brass emitter, in the car's own gold, with a read-out of the floor the car
// is at or passing, where it is in the shaft, and a key for every floor it stops at with that floor's name.
//
// It decides nothing. A button is `floor <n>`, the elevator plugin's verb, typeable in the log; `press` is the
// Stage's, which shuts the doors and sends it.
//
// The hologram is a page bent onto four points of the car each frame (`quadMatrix`), so its buttons are real
// buttons laid out by the browser's own grid. What you see is its photograph, drawn in the car with the car's depth
// (room-holo.js, `decals` below); the page is unseen and takes the clicks.

import { liftButtons, liftPanelAt, liftCallAt } from '../../../shared/room-layout.js';
import { quadMatrix, ensureStyles, lockSheet } from './room-lock.js';
import { createHolo, holoQuad, holoWorks, trackHot } from './room-holo.js';
import { comicOn } from './gl/house-style.js';
import { carIndicators, landingIndicators } from './gl/room-mesh.js';
import { CALL_BUTTON } from './gl/room-decor.js';
import { loadCss } from '../../../shared/dom.js';

// Its own sheet and faces, in before the module is: the panel is never drawn in a fallback face that swaps a
// moment later, or with no sheet. A face that fails or is slow (1.5 s) leaves the fallback rather than a hang.
const SHEET = await loadCss(new URL('./room-lift.css', import.meta.url));
const FACES = [['RLH Michroma', 'michroma'], ['RLH Digit14', 'digit-tech-14'], ['RLH Orbitron', 'orbitron']];
await Promise.race([
  Promise.all(FACES.map(([fam, file]) => {
    try {
      if (typeof FontFace === 'undefined' || !document.fonts) return null;
      return new FontFace(fam, `url(${new URL(`../../../shared/fonts/${file}.woff2`, import.meta.url)})`).load().then((f) => document.fonts.add(f), () => {});
    } catch { return null; }
  })),
  new Promise((r) => setTimeout(r, 1500)),
]);
function ensureSheet() {
  if (document.getElementById('room-lift-css')) return;
  const st = document.createElement('style');
  st.id = 'room-lift-css'; st.textContent = SHEET;
  document.head.appendChild(st);
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// the page's width, px, and how many metres one of its pixels is on the wall (a hololock's card is the same)
const PAGE_W = 400, M_PER_PX = 0.0015;
// how far the hologram hangs off the wall, metres
const HOLO_OFF = 0.17;

let LIFTS = 0;   // a panel's picture is its own (gl/interiors.js decalTexture keys by name)
// The figure over a lift's doors, in the car and on a landing: the floor, and an arrow either side of it while the car
// moves, a fine line when it doesn't. Sized off the glass's own height, `gap` px from the middle to each arrow.
function paintFloor(canvas, tag, going, ink, gap) {
  const g = canvas.getContext('2d', { willReadFrequently: true }), W = canvas.width, H = canvas.height, u = H / 60;
  g.fillStyle = '#050506'; g.fillRect(0, 0, W, H);
  g.font = Math.round(46 * u) + "px 'RLH Digit14', monospace"; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = ink; g.shadowColor = ink; g.shadowBlur = 8;
  g.fillText(tag, W / 2, H / 2 + 2 * u);
  g.shadowBlur = 0;
  for (const s of [-1, 1]) {
    const x = W / 2 + s * gap;
    if (!going) { const w = Math.min(55, W / 2 - gap - 12); g.globalAlpha = 0.55; g.fillRect(x - w, H / 2 - 1.5, 2 * w, 3); g.globalAlpha = 1; continue; }
    g.beginPath(); g.moveTo(x - 17 * u, H / 2 + 12 * u * going); g.lineTo(x + 17 * u, H / 2 + 12 * u * going); g.lineTo(x, H / 2 - 14 * u * going); g.closePath(); g.fill();
  }
}
// The light of a call button (gl/room-decor.js callPlate has its metal): a ring round it and an arrow up and one down on
// its face. Faint and white till it's pressed; then the ring burns in the dial's own amber and the glass glows with it,
// till the doors open. `u` is px a metre.
function paintCall(canvas, lit, ink, u) {
  const g = canvas.getContext('2d', { willReadFrequently: true }), W = canvas.width, c = W / 2, r = (CALL_BUTTON.r + 0.0075) * u;
  g.clearRect(0, 0, W, W);
  if (lit) {
    const G = g.createRadialGradient(c, c, r * 0.5, c, c, CALL_BUTTON.glass / 2 * u);   // gone by the glass's edge
    G.addColorStop(0, ink + '66'); G.addColorStop(0.7, ink + '4d'); G.addColorStop(1, ink + '00');
    g.fillStyle = G; g.fillRect(0, 0, W, W);
  }
  g.strokeStyle = g.fillStyle = lit ? ink : '#d8dee4';
  g.globalAlpha = lit ? 1 : 0.62;
  if (lit) { g.shadowColor = ink; g.shadowBlur = 0.012 * u; }
  g.lineWidth = (lit ? 0.0085 : 0.005) * u;
  g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke();
  if (lit) { g.shadowBlur = 0; g.strokeStyle = '#fff3dc'; g.lineWidth = 0.0028 * u; g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke(); }
  // (the button's face is bright steel, so its arrows are dark on it till it's lit)
  g.globalAlpha = lit ? 1 : 0.85; g.fillStyle = lit ? '#fff0d2' : '#20262b';
  for (const k of [-1, 1]) {
    const y = c + k * 0.0045 * u, w = 0.0105 * u, h = 0.0115 * u;
    g.beginPath(); g.moveTo(c - w, y); g.lineTo(c + w, y); g.lineTo(c, y + k * h); g.closePath(); g.fill();
  }
  g.globalAlpha = 1;
}
/**
 * What's lit at one landing's lifts, in the room you're in: the figure over each pair of doors, where its car is now and
 * which way it's going, and the ring round its call button. `read(car)` says it, as { tag, going, ink, lit }.
 */
export function createLandingDials(L) {
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  // a decal on o's wall, its middle at (m, y) and its face d off the wall
  const lay = (key, wall, src, m, y, hw, hh, d) => {
    const at = (a, h, e = d) => (wall === 'front' ? L.world(a, e, h) : wall === 'back' ? L.world(a, L.d - e, h) : L.world((wall === 'left' ? -1 : 1) * (L.w / 2 - e), a, h));
    const s = wall === 'front' || wall === 'right' ? 1 : -1, q0 = at(m, y), q1 = at(m, y, d + 1);
    return { key: key + ++LIFTS, src, oneSided: true, holo: 1, n: [q1[0] - q0[0], 0, q1[2] - q0[2]], quad: [at(m - s * hw, y + hh), at(m + s * hw, y + hh), at(m + s * hw, y - hh), at(m - s * hw, y - hh)] };
  };
  const all = [];
  for (const { o, m, y0, y1, d, hw } of landingIndicators(L)) {
    const dial = canvasOf(512, Math.max(40, Math.round(512 * (y1 - y0) / (2 * hw))));
    all.push({ car: o.to, said: null, decal: lay('liftdial:', o.wall, dial, m, (y0 + y1) / 2, hw, (y1 - y0) / 2, d), say: (q) => q.tag + ':' + q.going + ':' + q.ink, paint: (q) => paintFloor(dial, q.tag, q.going, q.ink || '#ffb45c', 165) });
    const c = liftCallAt(L, o), ring = canvasOf(256, 256), w = c.hw * 0.98;
    all.push({ car: o.to, said: null, decal: lay('liftcall:', o.wall, ring, c.a, c.y + CALL_BUTTON.up, w, w, c.d + CALL_BUTTON.out + 0.004), say: (q) => (q.lit ? 'lit:' + q.ink : 'idle'), paint: (q) => paintCall(ring, !!q.lit, q.ink || '#ffb45c', 128 / w) });
  }
  return {
    decals(read) {
      for (const D of all) {
        const q = read(D.car), said = D.say(q);
        if (said === D.said) continue;
        D.said = said; D.decal.fresh = true;
        D.paint(q);
      }
      return all.map((D) => D.decal);
    },
  };
}
/**
 * The panel of one open Stage. `project(p, w, h)` is the renderer's; `press(n)` asks for floor n.
 */
export function createRoomLift({ host, project, press }) {
  ensureStyles();   // the hologram's base is room-lock.css; a car with no locked door in sight never had it
  ensureSheet();
  const layer = document.createElement('div');
  layer.className = 'rl-layer';
  host.appendChild(layer);
  const el = document.createElement('div');
  layer.appendChild(el);
  el.style.display = 'none';
  const hot = trackHot(layer), holo = createHolo({ el, css: lockSheet() + SHEET, fonts: FACES, size: () => size });
  el.addEventListener('click', (e) => { const b = e.target.closest('.rlh-fl'); if (b) press(Number(b.dataset.n)); });
  // THE FIGURE OVER THE DOORS, on the band of black glass drawCar hangs there: the floor you're at or passing and which
  // way you're going. You walk in facing the far doors with the panel on the wall beside you, so without it the count
  // was behind your shoulder for the whole ride.
  const over = document.createElement('canvas');
  over.width = 512; over.height = 60;
  let overs = [], overKey = null;
  function paintOver(floor, going) {
    paintFloor(over, tagOf(floor), going, el.style.getPropertyValue('--ink') || '#ffb45c', 130);
    for (const d of overs) d.fresh = true;
  }
  let bs = [], brand = '', skin = '', quad = null, size = [PAGE_W, 400], at = 1, comic = null, shown = null, hidden = true, card = null;

  // A SKINNED PANEL ('flags.lift_panel' on the car, room-lift.css .rlh-skin-<name>): the building's mark over the
  // read-out and a grid of round keys carrying the floor's tag only. The floor's name is on the read-out alone.
  function paintSkin() {
    const n = bs.length, cols = n <= 3 ? Math.max(1, n) : n <= 12 ? 3 : 4, rows = Math.ceil(n / cols);
    // padding 22 + head 44 + screen 104 + two gaps of 16 + rows of 44 with 12 between + 30 for the foot
    size = [PAGE_W, 220 + rows * 56];
    const words = brand.split(/\s+/).filter(Boolean), mark = (words[0] || 'Lift').toUpperCase(), sub = words.slice(1).join(' ').toUpperCase();
    const ticks = bs.map((_, i) => `<i style="top:${n > 1 ? (100 - (i / (n - 1)) * 100).toFixed(1) : 50}%"></i>`).join('');
    const key = (b) => `<button type="button" class="rl-act rlh-fl${b.n === at ? ' rl-here' : ''}" data-n="${b.n}" aria-label="${esc(b.tag + (b.label ? ', ' + b.label : ''))}"><b>${esc(b.tag)}</b></button>`;
    el.className = 'rl-holo rl-lift rlh rlh-skin-' + skin;
    el.style.width = size[0] + 'px'; el.style.height = size[1] + 'px';
    el.innerHTML = `<div class="rlh-head"><span class="rlh-logo"><i>${esc(mark[0])}</i></span><span class="rlh-word"><b>${esc(mark)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></div>
      <div class="rlh-screen"><div class="rlh-rail">${ticks}<span class="rlh-bead"></span></div><div class="rlh-read"><strong class="rlh-num"></strong><span class="rlh-name"></span></div><div class="rlh-dir"><i class="rlh-up">&#9650;</i><i class="rlh-dn">&#9660;</i></div></div>
      <div class="rlh-floors" style="--rl-cols:${cols}">${bs.slice().reverse().map(key).join('')}</div>`;
    shown = null;
  }

  function paint() {
    comic = comicOn();
    if (skin) { paintSkin(); return; }
    // every floor is a key with its name beside it, top floor first: one column for a short building, two, or
    // three for a tower; the page grows to fit and never cuts a row off
    const n = bs.length, cols = n <= 7 ? 1 : n <= 20 ? 2 : 3, rows = Math.ceil(n / cols);
    const btn = (b) => `<button type="button" class="rl-act rlh-fl${b.n === at ? ' rl-here' : ''}" data-n="${b.n}" title="${esc(b.label || '')}" aria-label="${esc(b.tag + (b.label ? ', ' + b.label : ''))}"><b>${esc(b.tag)}</b><span>${esc(b.label || (b.tag === 'L' ? 'Lobby' : 'Floor ' + b.tag))}</span></button>`;
    // padding 18 + head 30 + screen 104 + two gaps of 12 + rows of 34 with 6 between + 26 for the emitter
    size = [PAGE_W, 196 + rows * 40];
    // the building's mark: its initials in a ring, and its name beside it
    const mono = brand ? brand.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() : '';
    // the shaft rail's ticks, lowest at the foot
    const ticks = bs.map((_, i) => `<i style="top:${n > 1 ? (100 - (i / (n - 1)) * 100).toFixed(1) : 50}%"></i>`).join('');
    el.className = 'rl-holo rl-lift rlh';
    el.style.width = size[0] + 'px'; el.style.height = size[1] + 'px';
    el.innerHTML = `<div class="rlh-head"><span class="rlh-mono">${mono ? esc(mono) : '&#9650;'}</span><span class="rlh-brand">${esc(brand || 'Lift')}</span></div>
      <div class="rlh-screen"><div class="rlh-rail">${ticks}<span class="rlh-bead"></span></div><div class="rlh-read"><strong class="rlh-num"></strong><span class="rlh-name"></span></div><div class="rlh-dir"><i class="rlh-up">&#9650;</i><i class="rlh-dn">&#9660;</i></div></div>
      <div class="rlh-floors" style="--rl-cols:${cols}">${bs.slice().reverse().map(btn).join('')}</div>`;
    shown = null;
  }

  // The car's panel, new or on a new floor. A room with no lift has none. `S` is the car's spec with its `lift`;
  // `remote` when the car is the room next door (seen from its landing): drawn the same, but not yours to press.
  let away = false, face = [0, 0, 1];
  function load(L, S = L?.spec, remote = false) {
    const p = S?.lift ? liftPanelAt(S) : null;
    bs = p ? liftButtons(S) : [];
    brand = String(S?.lift?.brand || '');
    skin = /^[a-z]+$/.test(S?.lift?.skin || '') ? S.lift.skin : '';
    card = null; away = remote;
    overs = [];
    if (!p) { quad = null; el.style.display = 'none'; hidden = true; return; }
    at = S.lift.at;
    const tex = 'liftover:' + ++LIFTS;
    overs = remote ? [] : carIndicators(L).map(({ o, m, y0, y1, hw }, i) => {
      // its corners as you face it, left to right, a hair off the glass; 'holo', so it's its own light: as paint,
      // the downlight over the doors bleached it white
      const back = o.wall === 'back', side = o.wall === 'left' ? -1 : 1, e = 0.034, at2 = (a, y, d = e) => (o.wall === 'front' ? L.world(a, d, y) : back ? L.world(a, L.d - d, y) : L.world(side * (L.w / 2 - d), a, y));
      const s = o.wall === 'front' || o.wall === 'right' ? 1 : -1, w = hw * 0.96, q0 = at2(m, y0), q1 = at2(m, y0, e + 1);
      return { key: tex + ':' + i, tex, src: over, fresh: true, oneSided: true, holo: 1, n: [q1[0] - q0[0], 0, q1[2] - q0[2]], quad: [at2(m - s * w, y1), at2(m + s * w, y1), at2(m + s * w, y0), at2(m - s * w, y0)] };
    });
    // a car clad in its own colours (spec.car.glow) lights its panel in that glow; the gold stays
    const g = /^#[0-9a-f]{6}$/i.test(S.car?.glow || '') ? S.car.glow : null;
    if (g) { const n = parseInt(g.slice(1), 16); el.style.setProperty('--glow', 'rgba(' + (n >> 16) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', 0.6)'); el.style.setProperty('--ink', g); }
    else { el.style.removeProperty('--glow'); el.style.removeProperty('--ink'); }
    paint();
    const wm = size[0] * M_PER_PX, hm = size[1] * M_PER_PX, y = Math.max(p.y, 0.45 + hm / 2), u = p.u - HOLO_OFF;
    const f0 = L.world(u, p.v, y), f1 = L.world(u - 1, p.v, y);   // off the right-hand wall, into the car
    face = [f1[0] - f0[0], 0, f1[2] - f0[2]];
    quad = [L.world(u, p.v - wm / 2, y + hm / 2), L.world(u, p.v + wm / 2, y + hm / 2), L.world(u, p.v + wm / 2, y - hm / 2), L.world(u, p.v - wm / 2, y - hm / 2)];
  }

  const tagOf = (n) => bs.find((b) => b.n === n)?.tag ?? String(n);
  // Laid over its four points, every frame. `floor` is the one the read-out shows; `ride` is { from, to } while
  // the car moves, else null.
  function draw(w, h, floor, ride) {
    // the car next door: its panel is a page over the picture, so nothing in the picture hides it, and from the
    // landing it showed through the shaft wall. You press it from inside the car, so it shows only from there.
    if (!quad || away) { if (quad) readout(floor, ride); if (!hidden) { el.style.display = 'none'; hidden = true; } return; }
    readout(floor, ride);
    drawAt(w, h);
  }
  // what it says: the floor, the way it's going, and the key lit
  function readout(floor, ride) {
    if (comic !== comicOn()) paint();
    const going = ride ? Math.sign(ride.to - ride.from) : 0, key = `${floor}:${going}:${ride?.to ?? ''}`;
    if (key !== shown) {
      shown = key;
      paintOver(floor, going);
      const stop = bs.find((b) => b.n === floor);
      // the number it's at or passing, and a name: the floor's own when it stops here, else where it's going
      const name = String((stop || bs.find((b) => b.n === ride?.to))?.label || '').toUpperCase();
      el.querySelector('.rlh-num').textContent = tagOf(floor);
      const nm = el.querySelector('.rlh-name');
      nm.textContent = name;
      // sized to fit the glass on one line (Digit Tech 14 is about 0.72 em a letter with its spacing), never cut off
      nm.style.fontSize = Math.max(9, Math.min(15, 210 / Math.max(1, name.length * 0.72))) + 'px';
      // the bead on the shaft rail: where this floor is among the stops
      const k = bs.findIndex((b) => b.n === floor), bead = el.querySelector('.rlh-bead');
      if (bead && k >= 0) bead.style.top = (bs.length > 1 ? 100 - (k / (bs.length - 1)) * 100 : 50) + '%';
      el.classList.toggle('rl-up', going > 0); el.classList.toggle('rl-down', going < 0);
      for (const b of el.querySelectorAll('.rlh-fl')) {
        b.classList.toggle('rl-going', !!ride && Number(b.dataset.n) === ride.to);
        b.classList.toggle('rl-here', !ride && Number(b.dataset.n) === floor);
      }
    }
  }
  function drawAt(w, h) {
    const q = quad.map((p) => project(p, w, h));
    let m = null;
    if (q.every(Boolean)) {
      let pts = q.map((p) => [p.x, p.y]);
      // seen the other way round: turn it to read
      const area = pts.reduce((s, p, i) => { const n = pts[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0);
      if (area < 0) pts = [pts[1], pts[0], pts[3], pts[2]];
      if (Math.hypot(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]) > 22 && pts.every((p) => Math.abs(p[0]) < 6 * w + 2000 && Math.abs(p[1]) < 6 * h + 2000)) m = quadMatrix(size[0], size[1], pts);
    }
    if (!m) { if (!hidden) { el.style.display = 'none'; hidden = true; } return; }
    if (hidden) { el.style.display = ''; hidden = false; }
    el.style.transform = m;
  }

  // The panel as a decal for the car (gl/interiors.js `holo`), in its own frame
  let decal = null, decalOf = null, decalAt = null;
  function decals(now) {
    layer.style.opacity = holoWorks() ? '0' : '';
    if (!quad) return [];
    holo.tick(now);
    if (!holoWorks() || !holo.ready) return overs;
    if (decalOf !== quad || decalAt !== holo.dims) {
      decalOf = quad; decalAt = holo.dims;
      decal = { key: 'holo:lift' + (++LIFTS), src: holo.canvas, oneSided: true, holo: 1, quad: holoQuad(quad, holo.dims, face), n: face };
    }
    if (holo.fresh) decal.fresh = true;
    return overs.length ? [decal, ...overs] : [decal];
  }

  // The panel as the Stage's card ({ id, name, lift, liftActs }), for F and the number keys, or null in a room
  // with no lift. A car is small enough that you're always at it.
  const aim = () => (quad && !away ? card || (card = { id: 'lift:panel', name: 'Lift', lift: true, liftActs: bs.map((b) => ({ verb: 'floor', label: b.tag, n: b.n })) }) : null);

  return { load, draw, decals, aim, hot: hot.set, get on() { return !!quad; }, stop() { holo.stop(); hot.stop(); layer.remove(); } };
}
