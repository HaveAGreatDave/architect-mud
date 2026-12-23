// F12 opens photo mode. First you pose the shot: on foot a free camera of its own
// flies off while you stay put (freelook-view.js __photoFreelook), and a lens with a
// focus and blur set by hand works anywhere in GLASS (gl/glass-dof.js setPhotoLens); a right-click
// focuses on whatever is under the pointer.
// Enter or F12 takes it: the frame is caught without the UI (every
// visible canvas, composited in page order), then graded, given effects and a
// border, and saved as a PNG. The capture happens inside an animation frame,
// straight after the renderers draw, so a WebGL canvas without
// preserveDrawingBuffer still reads back whole. Ctrl+F12 is the video
// recorder (recorder.js). Both keys are the player's to move (Settings → Controls, keybinds.js).

import { hotkey } from '../../shared/keybinds.js';

const FONT_DIR = new URL('../../shared/fonts/', import.meta.url);
const FONTS = [['pm-script', 'sacramento.woff2'], ['pm-caps', 'playfair-display-sc.woff2'], ['pm-deco', 'poiret-one.woff2']];
// The greeting card's words come from the game's content (a region's photo_card), sent at
// login. Until then, or in a game with none, the card is a plain one.
const FESTIVE = { greeting: "Season's Greetings", from: '' };
export function setPhotoCard(card) {
  if (!card) return;
  if (typeof card.greeting === 'string') FESTIVE.greeting = card.greeting;
  if (typeof card.from === 'string') FESTIVE.from = card.from;
}

const GRADES = {
  none: '', noir: 'grayscale(1) contrast(1.35) brightness(0.95)', sepia: 'sepia(0.85) contrast(1.1)',
  cinema: 'contrast(1.15) saturate(1.2)', bleach: 'saturate(0.45) contrast(1.3) brightness(1.05)',
  cold: 'saturate(0.9) hue-rotate(-12deg) brightness(1.02)', warm: 'sepia(0.3) saturate(1.3)', vivid: 'saturate(1.7) contrast(1.1)',
};
const BORDERS = { none: 'None', thin: 'Gallery', polaroid: 'Instant', film: 'Film strip', festive: "Season's Greetings" };

let raw = null, ui = null, pending = null, fontsReady = null;
const opt = { grade: 'cinema', vignette: 0.45, grain: 0.25, bloom: 0.2, aberration: 0, scanlines: false, letterbox: true, border: 'none', caption: '', snow: true };

function loadFonts() {
  if (!fontsReady) fontsReady = Promise.all(FONTS.map(([fam, file]) =>
    new FontFace(fam, `url(${new URL(file, FONT_DIR)})`).load().then((f) => document.fonts.add(f)).catch(() => {})));
  return fontsReady;
}

// Every renderer's rAF callback is followed by a microtask; while a shot is
// pending that microtask copies the screen, so the last one of the frame wins
// with every canvas freshly drawn.
function hookFrames() {
  const orig = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => orig((t) => {
    cb(t);
    if (pending) queueMicrotask(() => { if (pending) pending.grab(); });
  });
}

function grabScreen() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight;
  const c = document.createElement('canvas'); c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  for (const cv of document.querySelectorAll('canvas')) {
    if (ui && ui.contains(cv)) continue;
    const r = cv.getBoundingClientRect(), s = getComputedStyle(cv);
    if (r.width * r.height < W * H * 0.04 || s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0 || !cv.width) continue;
    try { g.globalAlpha = +s.opacity || 1; g.drawImage(cv, r.left * dpr, r.top * dpr, r.width * dpr, r.height * dpr); } catch {}
  }
  g.globalAlpha = 1;
  return c;
}

function capture() {
  return new Promise((res) => {
    let last = null;
    pending = { grab: () => { last = grabScreen(); } };
    // Two frames: every renderer has drawn at least once with the hook live.
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
      pending = null; res(last || grabScreen());
    }, 0)));
  });
}

// ---- the picture ----------------------------------------------------------

function seeded(n) { let s = n >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function renderImage() {
  const w = raw.width, h = raw.height, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.filter = GRADES[opt.grade] || 'none'; g.drawImage(raw, 0, 0); g.filter = 'none';
  if (opt.bloom > 0) {
    g.save(); g.globalCompositeOperation = 'screen'; g.globalAlpha = opt.bloom;
    g.filter = `blur(${Math.round(w / 90)}px) brightness(1.3) contrast(1.6)`; g.drawImage(c, 0, 0); g.restore();
  }
  if (opt.aberration > 0) {
    const d = Math.max(1, Math.round(w * 0.004 * opt.aberration)), t = document.createElement('canvas'); t.width = w; t.height = h;
    const tg = t.getContext('2d'); tg.drawImage(c, 0, 0);
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.5;
    for (const [dx, col] of [[-d, '#f00'], [d, '#00f']]) {
      const m = document.createElement('canvas'); m.width = w; m.height = h; const mg = m.getContext('2d');
      mg.drawImage(t, 0, 0); mg.globalCompositeOperation = 'multiply'; mg.fillStyle = col; mg.fillRect(0, 0, w, h);
      g.drawImage(m, dx, 0);
    }
    g.restore();
  }
  if (opt.scanlines) { g.fillStyle = 'rgba(0,0,0,0.22)'; const step = Math.max(2, Math.round(h / 360)); for (let y = 0; y < h; y += step * 2) g.fillRect(0, y, w, step); }
  if (opt.vignette > 0) {
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) / 2);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${opt.vignette})`); g.fillStyle = vg; g.fillRect(0, 0, w, h);
  }
  if (opt.grain > 0) {
    const n = document.createElement('canvas'); n.width = 256; n.height = 256; const ng = n.getContext('2d'), id = ng.createImageData(256, 256), rnd = seeded(7);
    for (let i = 0; i < id.data.length; i += 4) { const v = rnd() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    ng.putImageData(id, 0, 0);
    g.save(); g.globalCompositeOperation = 'overlay'; g.globalAlpha = opt.grain * 0.5; g.fillStyle = g.createPattern(n, 'repeat'); g.fillRect(0, 0, w, h); g.restore();
  }
  if (opt.letterbox) { const bar = Math.max(0, (h - w / 2.39) / 2); g.fillStyle = '#000'; g.fillRect(0, 0, w, bar); g.fillRect(0, h - bar, w, bar); }
  return c;
}

function compose() {
  const img = renderImage(), w = img.width, h = img.height, u = Math.min(w, h) / 100;
  const b = opt.border;
  if (b === 'none') return img;
  if (b === 'thin') return framed(img, u * 3, u * 3, u * 3, u * 3, '#f4f1ea', (g) => { g.strokeStyle = '#222'; g.lineWidth = u * 0.3; g.strokeRect(u * 3, u * 3, w, h); });
  if (b === 'polaroid') return framed(img, u * 5, u * 5, u * 5, u * 22, '#f7f5ef', (g, W, H) => {
    if (!opt.caption) return; g.fillStyle = '#2a2a33'; g.font = `${u * 9}px pm-script, cursive`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(opt.caption, W / 2, H - u * 11);
  });
  if (b === 'film') return framed(img, u * 3, u * 11, u * 3, u * 11, '#0d0b09', (g, W, H) => {
    g.fillStyle = '#e8dcc0'; const hw = u * 3.2, hh = u * 4.4;
    for (let x = u * 2; x < W - hw; x += hw * 2.1) for (const y of [u * 3.3, H - u * 3.3 - hh]) roundRect(g, x, y, hw, hh, u * 0.6);
    g.fillStyle = '#d89a2a'; g.font = `${u * 2.2}px monospace`; g.fillText('KODAK 5219  ' + (opt.caption || '▸ 24'), u * 4, u * 9.6);
  });
  if (b === 'festive') return festive(img, u);
  return img;
}

function framed(img, l, t, r, bt, bg, deco) {
  const W = img.width + l + r, H = img.height + t + bt, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, W, H); g.drawImage(img, l, t); deco?.(g, W, H); return c;
}

function roundRect(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }

// ---- Season's Greetings ---------------------------------------------------

function festive(img, u) {
  const side = u * 8, top = u * 8, foot = u * 30, w = img.width, h = img.height;
  const W = w + side * 2, H = h + top + foot, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), rnd = seeded(1225);
  // Velvet: deep red with a soft light from above and a woven sheen.
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#7d0f1c'); bg.addColorStop(0.55, '#5a0913'); bg.addColorStop(1, '#3a050c');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.06; for (let i = 0; i < 2400; i++) { g.fillStyle = rnd() < 0.5 ? '#fff' : '#000'; g.fillRect(rnd() * W, rnd() * H, u * 0.25, u * 0.25); } g.globalAlpha = 1;
  // The picture, with a dark inner shadow.
  g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = u * 2; g.drawImage(img, side, top); g.restore();
  if (opt.snow) snowOver(g, side, top, w, h, u, rnd);
  // Gold rules: a double fillet round the picture and round the whole card.
  const gold = goldGrad(g, 0, 0, W, H);
  g.strokeStyle = gold; g.lineWidth = u * 0.55; g.strokeRect(side - u * 1.2, top - u * 1.2, w + u * 2.4, h + u * 2.4);
  g.lineWidth = u * 0.2; g.strokeRect(side - u * 2, top - u * 2, w + u * 4, h + u * 4);
  g.lineWidth = u * 0.35; g.strokeRect(u * 2, u * 2, W - u * 4, H - u * 4); g.lineWidth = u * 0.15; g.strokeRect(u * 2.9, u * 2.9, W - u * 5.8, H - u * 5.8);
  fairyLights(g, side, top - u * 3.8, w, u, rnd);
  for (const [x, y, flip] of [[side, top, 1], [side + w, top, -1]]) holly(g, x, y, u * 1.3, flip);
  holly(g, side, top + h, u * 1.1, 1, true); holly(g, side + w, top + h, u * 1.1, -1, true);
  // The words.
  const cx = W / 2, gy = top + h + foot * 0.42;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.font = `${u * 15}px pm-script, 'Brush Script MT', cursive`;
  g.save(); g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = u * 1.2; g.shadowOffsetY = u * 0.6;
  g.fillStyle = goldGrad(g, 0, gy - u * 12, 0, gy + u * 3); g.fillText(FESTIVE.greeting, cx, gy); g.restore();
  g.lineWidth = u * 0.12; g.strokeStyle = 'rgba(255,240,200,0.5)'; g.strokeText(FESTIVE.greeting, cx, gy);
  const sy = gy + foot * 0.3;
  if (FESTIVE.from) {
  g.font = `${u * 4.2}px pm-caps, Georgia, serif`; g.fillStyle = '#f3e6c4';
  if ('letterSpacing' in g) g.letterSpacing = `${u * 0.9}px`;
  g.fillText(FESTIVE.from, cx, sy);
  const tw = g.measureText(FESTIVE.from).width; if ('letterSpacing' in g) g.letterSpacing = '0px';
  for (const s of [-1, 1]) {
    const fx = cx + s * (tw / 2 + u * 5); flake(g, fx, sy - u * 1.4, u * 1.8);
    g.strokeStyle = gold; g.lineWidth = u * 0.2; g.beginPath(); g.moveTo(fx + s * u * 3, sy - u * 1.4); g.lineTo(fx + s * u * 16, sy - u * 1.4); g.stroke();
  }
  }
  return c;
}

function goldGrad(g, x0, y0, x1, y1) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, '#f8e7a1'); gr.addColorStop(0.35, '#d4a63c'); gr.addColorStop(0.5, '#fff3c4'); gr.addColorStop(0.7, '#b8862b'); gr.addColorStop(1, '#f1d27a');
  return gr;
}

function snowOver(g, x, y, w, h, u, rnd) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  for (let i = 0; i < 260; i++) {
    const r = u * (0.12 + rnd() * rnd() * 0.7), px = x + rnd() * w, py = y + rnd() * h;
    g.globalAlpha = 0.35 + rnd() * 0.55; g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = r * 2;
    g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
  }
  // Snow settled along the bottom edge of the picture.
  g.globalAlpha = 0.9; g.shadowBlur = u; g.beginPath(); g.moveTo(x, y + h);
  for (let px = 0; px <= w; px += u * 2) g.lineTo(x + px, y + h - u * (0.6 + Math.sin(px / (u * 7)) * 0.5 + rnd() * 0.5));
  g.lineTo(x + w, y + h); g.closePath(); g.fill(); g.restore();
}

function fairyLights(g, x, y, w, u, rnd) {
  const cols = ['#ff4b4b', '#ffd34b', '#4bd36a', '#4b9bff', '#ff8be0'], n = Math.round(w / (u * 6));
  g.strokeStyle = '#1e3a1e'; g.lineWidth = u * 0.25; g.beginPath();
  for (let i = 0; i <= n; i++) { const px = x + (w * i) / n, py = y + Math.sin((i / n) * Math.PI * 6) * u * 0.9; i ? g.lineTo(px, py) : g.moveTo(px, py); }
  g.stroke();
  for (let i = 1; i < n; i++) {
    const px = x + (w * i) / n, py = y + Math.sin((i / n) * Math.PI * 6) * u * 0.9 + u * 0.9, col = cols[i % cols.length];
    g.save(); g.shadowColor = col; g.shadowBlur = u * 2.5; g.fillStyle = col;
    g.beginPath(); g.ellipse(px, py, u * 0.55, u * 0.85, 0, 0, Math.PI * 2); g.fill(); g.restore();
    g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.arc(px - u * 0.18, py - u * 0.3, u * 0.18, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2a2a2a'; g.fillRect(px - u * 0.3, py - u * 1.25, u * 0.6, u * 0.45);
  }
}

function holly(g, x, y, s, flip, low) {
  g.save(); g.translate(x, y); g.scale(flip * s, (low ? -1 : 1) * s);
  for (const a of [-0.35, 0.55, 1.35]) {
    g.save(); g.rotate(a);
    const lf = g.createLinearGradient(0, -2, 0, 2); lf.addColorStop(0, '#3f8f3a'); lf.addColorStop(1, '#14451a');
    g.fillStyle = lf; g.strokeStyle = '#0b2a10'; g.lineWidth = 0.25; g.beginPath(); g.moveTo(0, 0);
    // A spiked holly leaf: scalloped edges with points.
    for (let i = 1; i <= 4; i++) g.quadraticCurveTo(i * 2.6 - 1.3, -1.2, i * 2.6, -2.3 + (i === 4 ? 2.3 : 0));
    for (let i = 3; i >= 0; i--) g.quadraticCurveTo(i * 2.6 + 1.3, 1.2, i * 2.6, i ? 2.3 : 0);
    g.fill(); g.stroke();
    g.strokeStyle = 'rgba(200,240,180,0.45)'; g.beginPath(); g.moveTo(0.5, 0); g.lineTo(9.5, 0); g.stroke(); g.restore();
  }
  for (const [bx, by] of [[1.6, 0.9], [0.4, 2.2], [2.5, 2.4]]) {
    const br = g.createRadialGradient(bx - 0.3, by - 0.3, 0.1, bx, by, 1.1); br.addColorStop(0, '#ff8a8a'); br.addColorStop(0.4, '#d3121e'); br.addColorStop(1, '#5a0008');
    g.fillStyle = br; g.beginPath(); g.arc(bx, by, 1.05, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

function flake(g, x, y, r) {
  g.save(); g.translate(x, y); g.strokeStyle = '#f6edd2'; g.lineWidth = r * 0.12; g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r);
    g.moveTo(0, -r * 0.55); g.lineTo(-r * 0.25, -r * 0.8); g.moveTo(0, -r * 0.55); g.lineTo(r * 0.25, -r * 0.8); g.stroke();
  }
  g.restore();
}

// ---- the panel ------------------------------------------------------------

function cssOnce() {
  if (document.getElementById('pm-css')) return;
  const l = document.createElement('link'); l.id = 'pm-css'; l.rel = 'stylesheet'; l.href = new URL('photo-mode.css', import.meta.url).href;
  document.head.appendChild(l);
}

function sel(key, map) {
  return `<label>${key[0].toUpperCase() + key.slice(1)}<select data-k="${key}">${Object.entries(map).map(([v, t]) =>
    `<option value="${v}"${opt[key] === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
}
const pct = (v) => Math.round(v * 100) + '%';
const slide = (key, label) => `<label class="pm-slide"><span>${label}<output data-o="${key}">${pct(opt[key])}</output></span><input type="range" min="0" max="1" step="0.05" data-k="${key}" value="${opt[key]}" style="--v:${pct(opt[key])}"></label>`;
const tick = (key, label) => `<label class="pm-tick"><input type="checkbox" data-k="${key}"${opt[key] ? ' checked' : ''}><i></i>${label}</label>`;
const group = (title, body) => `<section class="pm-group"><h3>${title}</h3>${body}</section>`;

function open(shot) {
  raw = shot; cssOnce();
  ui = document.createElement('div'); ui.id = 'photo-mode'; escLock();
  const gradeNames = Object.fromEntries(Object.keys(GRADES).map((k) => [k, k[0].toUpperCase() + k.slice(1)]));
  ui.innerHTML = `<div class="pm-stage"><canvas class="pm-view"></canvas></div>
    <aside class="pm-side"><header><h2>Photo</h2><span class="pm-meta">${shot.width}&times;${shot.height}</span></header>
      <div class="pm-scroll">
      ${group('Frame', sel('border', BORDERS) + tick('letterbox', 'Letterbox 2.39:1'))}
      ${group('Grade', sel('grade', gradeNames))}
      ${group('Lens', slide('vignette', 'Vignette') + slide('grain', 'Film grain') + slide('bloom', 'Bloom') + slide('aberration', 'Lens fringe') + tick('scanlines', 'Scanlines') + tick('snow', 'Snow (festive border)'))}
      ${group('Caption', `<label><input type="text" data-k="caption" maxlength="40" value="${opt.caption.replace(/"/g, '&quot;')}" placeholder="Instant and film borders"></label>`)}
      </div>
      <footer><button class="pm-primary" data-a="save">Save PNG</button>
      <div class="pm-buttons"><button data-a="copy">Copy</button><button data-a="retake">Retake</button><button data-a="close">Close</button></div>
      <p class="pm-hint"><kbd>Esc</kbd> close &middot; <kbd>Ctrl</kbd><kbd>F12</kbd> video</p></footer></aside>`;
  document.body.appendChild(ui);
  const view = ui.querySelector('.pm-view');
  let timer = 0;
  const draw = () => { const out = compose(); view.width = out.width; view.height = out.height; view.getContext('2d').drawImage(out, 0, 0); };
  const redraw = () => { clearTimeout(timer); timer = setTimeout(draw, 30); };
  ui.addEventListener('input', (e) => {
    const k = e.target.dataset.k; if (!k) return;
    opt[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
    if (e.target.type === 'range') { e.target.style.setProperty('--v', pct(opt[k])); const o = ui.querySelector(`output[data-o="${k}"]`); if (o) o.textContent = pct(opt[k]); }
    redraw();
  });
  ui.addEventListener('keydown', (e) => e.stopPropagation());
  ui.addEventListener('click', async (e) => {
    const a = e.target.dataset?.a; if (!a) return;
    if (a === 'close') close();
    else if (a === 'retake') { close(); startPose(); }
    else if (a === 'save') view.toBlob((b) => { const l = document.createElement('a'); l.href = URL.createObjectURL(b); l.download = `architect-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 5000); }, 'image/png');
    else if (a === 'copy') view.toBlob((b) => navigator.clipboard?.write([new ClipboardItem({ 'image/png': b })]).then(() => { e.target.textContent = 'Copied'; }, () => { e.target.textContent = 'No clipboard'; }));
  });
  loadFonts().then(draw);
  draw();
}

function close() { ui?.remove(); ui = null; raw = null; escLock(); }

// ⚠ IN REAL FULLSCREEN ESC IS THE BROWSER'S KEY: it leaves fullscreen and the page never sees the
// press, so Esc threw you out of fullscreen and left the pose running. While photo mode is up it
// asks for the Escape key (the Keyboard Lock API, Chromium only, and active only in fullscreen),
// so one press ends the pose or shuts the editor and fullscreen stays; holding Esc still leaves
// fullscreen, as the browser says. Where the API is missing or refused, nothing changes.
// The release waits a moment because shoot() ends the pose and opens the editor across an await,
// and letting go between them would flash the browser's "hold Esc" note again.
let escHeld = false, escTimer = 0;
function escLock() {
  const kb = navigator.keyboard;
  if (!kb?.lock) return;
  clearTimeout(escTimer);
  if (pose || ui) {
    if (escHeld) return;
    escHeld = true;
    kb.lock(['Escape']).catch(() => { escHeld = false; });
    return;
  }
  escTimer = setTimeout(() => { if (!pose && !ui && escHeld) { escHeld = false; kb.unlock(); } }, 150);
}

// ---- posing: the free camera and the lens, before the shot ------------------

let pose = null;   // { pose (index into POSES), cam, unbind, hud, lens, focus, blur, hideHud, at, unclick }
// Canned poses for you while the camera is up (P / Shift+P), by room clip name (actor3d.js ROOM_CLIPS);
// freelook-view.js reads window.__photoPose and plays it on your figure. Engine-side and generic: no content here.
const POSES = [[null, 'as you are'], ['idleHip', 'hand on hip'], ['idleArms', 'arms folded'], ['idlePockets', 'hands in pockets'],
  ['idleBehind', 'hands behind'], ['guard', 'on guard'], ['flex', 'flex'], ['fistPump', 'fist pump'], ['point', 'point'],
  ['pointLaugh', 'point and laugh'], ['toast', 'toast'], ['wink', 'wink'], ['stare', 'stare'], ['shrug', 'shrug'],
  ['clap', 'clap'], ['handsUp', 'hands up'], ['holdup', 'hold-up'], ['lookBack', 'look back'], ['idleLookUp', 'look up'],
  ['leanIn', 'lean in'], ['phoneScroll', 'on the phone'], ['crouch', 'crouch'], ['groove', 'groove'], ['dance', 'dance'],
  ['swaySing', 'sing along']];
const FOCUS_STEPS = [0, 0.5, 0.7, 1, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22, 32, 45, 64, 90, 128, 180, 256, 360, 512];

async function lensApi() { try { return await import('./panels/gl/glass-dof.js'); } catch { return null; } }

const cell = (label, val, on = true) => `<div class="pm-cell${on ? '' : ' off'}"><small>${label}</small><b>${val}</b></div>`;
const keys = (ks, what) => `<span>${ks.map((k) => `<kbd>${k}</kbd>`).join('')} ${what}</span>`;
function paintHud() {
  if (!pose) return;
  const f = FOCUS_STEPS[pose.focus];
  pose.hud.style.display = pose.hideHud ? 'none' : '';
  pose.frame.style.display = pose.hideHud ? 'none' : '';
  pose.frame.classList.toggle('lens', pose.lens);
  pose.hud.innerHTML = `<div class="pm-read">`
    + (pose.cam ? cell('Zoom', (pose.cam.view()?.fov || 1).toFixed(1) + '&times;') : '')
    + cell('Focus', pose.lens ? (f ? f + ' m' : pose.at ? 'point' : 'auto') : '&mdash;', pose.lens)
    + cell('Blur', pose.blur.toFixed(1), pose.lens)
    + cell('Lens', pose.lens ? 'on' : 'off', pose.lens)
    + (pose.cam ? cell('Pose', POSES[pose.pose][1]) : '')
    + `</div><div class="pm-keys">`
    + (pose.cam ? keys(['W', 'A', 'S', 'D'], 'move') + keys(['Z', 'X'], 'zoom') : '')
    + keys(['[', ']'], 'focus') + keys(['RMB'], 'focus here') + keys(['-', '='], 'blur') + keys(['0'], 'lens')
    + (pose.cam ? keys(['P'], 'pose') : '') + keys(['H'], 'hide')
    + `</div><div class="pm-go">${keys(['Enter'], 'take')}${keys(['Esc'], 'cancel')}</div>`;
}

// the pose list: every pose as a button down the left, the current one lit; P / Shift+P step the same list
function setPose(i) {
  if (!pose?.cam) return;
  pose.pose = (i + POSES.length) % POSES.length; window.__photoPose = POSES[pose.pose][0];
  paintPoses(); paintHud();
}
function paintPoses() {
  const box = pose?.poses; if (!box) return;
  box.style.display = pose.hideHud ? 'none' : '';
  box.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === pose.pose));
  box.querySelector('button.on')?.scrollIntoView({ block: 'nearest' });
}
function buildPoses() {
  const box = document.createElement('div'); box.id = 'pm-poses';
  box.innerHTML = '<b>POSE</b>' + POSES.map(([, label], i) => `<button type="button" data-i="${i}">${label}</button>`).join('');
  box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { setPose(+b.dataset.i); b.blur(); } });
  for (const t of ['pointerdown', 'mousedown', 'wheel']) box.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
  document.body.appendChild(box); return box;
}

async function applyLens() {
  const L = await lensApi();
  if (L && pose) L.setPhotoLens(pose.lens, FOCUS_STEPS[pose.focus], pose.blur, pose.at);
}

async function startPose() {
  cssOnce(); loadFonts();
  pose = { pose: 0, cam: null, unbind: null, hud: document.createElement('div'), frame: document.createElement('div'), lens: false, focus: 0, blur: 1, hideHud: false, at: null, unclick: null };
  escLock();
  // right-click on the picture: the autofocus reads that point instead of the middle, and racks to whatever is there
  const onCtx = (e) => {
    const c = e.target;
    if (!pose || !(c instanceof HTMLCanvasElement)) return;
    e.preventDefault(); e.stopPropagation();
    const b = c.getBoundingClientRect();
    if (!b.width || !b.height) return;
    const u = (e.clientX - b.left) / b.width, v = 1 - (e.clientY - b.top) / b.height;
    pose.at = [Math.max(0.02, Math.min(0.98, u)), Math.max(0.02, Math.min(0.98, v))];
    pose.lens = true; pose.focus = 0;
    applyLens(); paintHud();
  };
  window.addEventListener('contextmenu', onCtx, true);
  pose.unclick = () => window.removeEventListener('contextmenu', onCtx, true);
  pose.hud.id = 'pm-hud'; document.body.appendChild(pose.hud);
  pose.frame.id = 'pm-frame'; pose.frame.innerHTML = '<i></i><i></i><i></i><i></i><em></em><span>&#9679; PHOTO</span>'; document.body.appendChild(pose.frame);
  document.documentElement.classList.add('pm-posing');
  // a free camera where the one-world view is up (freelook-view.js window.__photoFreelook)
  if (window.__photoFreelook && window.__photoView?.()) {
    try {
      const fc = await import('./panels/freecam.js'), v = window.__photoView();
      const cam = fc.createFreeCam();
      cam.open({ x: v.x, y: v.y, z: v.z, yaw: v.yaw, pitch: v.pitch });
      const el = document.querySelector('.ws-wrap') || document.querySelector('canvas');
      const took = pose && window.__photoFreelook(cam);
      if (took) {
        pose.cam = cam; cam.setLens(Math.pow(1.1, 22), 1);   // a long lens for photos, about 8x
        const unp = took !== 'foot' ? fc.bindFreeCamPointer(el, cam) : null;
        // the wheel zooms the lens (Shift+wheel dollies), on foot too, where the pointer isn't bound
        const onWheel = (e) => {
          if (!pose?.cam || !(e.target instanceof Element) || e.target.closest('#pm-hud, #pm-poses')) return;
          e.preventDefault(); e.stopPropagation();
          if (e.shiftKey) pose.cam.dolly(Math.sign(e.deltaY)); else pose.cam.zoom(Math.sign(e.deltaY));
          paintHud();
        };
        window.addEventListener('wheel', onWheel, { capture: true, passive: false });
        pose.unbind = () => { unp?.(); window.removeEventListener('wheel', onWheel, true); };
        pose.poses = buildPoses(); paintPoses();
      }
    } catch (e) { console.warn('[photo] no free camera:', e.message || e); }
  }
  paintHud();
}

async function endPose() {
  if (!pose) return;
  const p = pose; pose = null; window.__photoPose = null; escLock();
  p.unclick?.(); p.hud.remove(); p.frame.remove(); p.poses?.remove(); document.documentElement.classList.remove('pm-posing');
  if (p.cam) { try { p.unbind?.(); } catch {} p.cam.close(); window.__photoFreelook?.(null); }
  const L = await lensApi(); L?.setPhotoLens(false);
}

function poseKey(e) {
  const k = e.key;
  if (k === 'Escape') { endPose(); return true; }
  if (k === 'Enter' || hotkey(e, 'ui.photo')) { if (!e.repeat) shoot(); return true; }
  if (k === '[' || k === ']') { if (!pose.lens) pose.lens = true; pose.focus = Math.max(0, Math.min(FOCUS_STEPS.length - 1, pose.focus + (k === ']' ? 1 : -1))); if (pose.focus) pose.at = null; }
  else if (k === '-' || k === '=' || k === '+') { if (!pose.lens) pose.lens = true; pose.blur = Math.max(0.2, Math.min(4, +(pose.blur + (k === '-' ? -0.2 : 0.2)).toFixed(1))); }
  else if (k === '0') { pose.lens = !pose.lens; if (!pose.lens) pose.at = null; }
  else if (k === 'h' || k === 'H') { pose.hideHud = !pose.hideHud; paintPoses(); }
  else if ((k === 'z' || k === 'Z' || k === 'x' || k === 'X') && pose.cam) { pose.cam.zoom(k === 'z' || k === 'Z' ? -1 : 1); paintHud(); return true; }
  else if ((k === 'p' || k === 'P') && pose.cam) { setPose(pose.pose + (e.shiftKey ? -1 : 1)); return true; }
  else return false;
  applyLens(); paintHud();
  return true;
}

let busy = false;
async function shoot() {
  if (busy) return; busy = true;
  try {
    if (pose) { pose.hud.style.display = 'none'; pose.frame.style.display = 'none'; if (pose.poses) pose.poses.style.display = 'none'; }
    const shot = await capture();
    await endPose();
    open(shot);
  } finally { busy = false; }
}

function toggle() {
  if (ui) { close(); return; }
  if (pose) { shoot(); return; }
  startPose();
}

export function installPhotoMode() {
  hookFrames();
  window.addEventListener('keydown', (e) => {
    if (ui && e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (pose && !e.ctrlKey && !e.altKey && !e.metaKey && poseKey(e)) { e.preventDefault(); e.stopPropagation(); return; }
    if (!hotkey(e, 'ui.photo')) return;   // F12 unless the player moved it (Settings → Controls)
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) toggle();
  }, true);
}
