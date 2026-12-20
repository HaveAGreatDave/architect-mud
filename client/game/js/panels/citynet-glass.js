// THE CITY NET ON THE MONITOR IN THE ROOM. When the room is walked in GLASS, a computer in use draws its screen on
// its own monitor (gl/room-screens.js setLiveScreen) instead of over the pane, so you can look round the room while
// you type. The page is the monitor's wide glass, the console filling it: scanlines, a phosphor glow, a little bow to
// the glass, a roll bar, and the picture opening out of a white line when the power comes on.
// Painting decides nothing; panels/citynet.js hands over what's on the screen.

const CW = 1260, CH = 540;
const BLUE = '#3e31a2', LIGHT = '#c4c0ff', BORDER = '#7c70da';
const GLYPH = { claude: '✳', terminal: '▶_', feeds: '◉', bin: '▤' };

let canvas = null, crt = null;
export function screenCanvas() {
  if (!canvas) { canvas = document.createElement('canvas'); canvas.width = CW; canvas.height = CH; }
  return canvas;
}

function wallpaper(g) {
  const grd = g.createLinearGradient(0, 0, CW, CH);
  grd.addColorStop(0, '#1a1030'); grd.addColorStop(0.5, '#2a1450'); grd.addColorStop(1, '#0c2a3a');
  g.fillStyle = grd; g.fillRect(0, 0, CW, CH);
}

function taskbar(g, clock) {
  g.fillStyle = 'rgba(10,10,14,0.88)'; g.fillRect(0, CH - 40, CW, 40);
  g.fillStyle = '#e8e8f0'; g.font = '600 18px "Segoe UI", system-ui, sans-serif'; g.textBaseline = 'middle';
  g.fillText('Shut down (Esc)', 16, CH - 20);
  g.textAlign = 'right'; g.fillText(clock, CW - 16, CH - 20); g.textAlign = 'left';
}

// The desktop: its icons, the first one picked, Enter to open it
function paintDesktop(g, { icons = [], clock }) {
  wallpaper(g);
  icons.forEach((ic, i) => {
    const x = 30 + i * 120, y = 30;
    if (ic.id === 'terminal') { g.fillStyle = 'rgba(127,180,255,0.22)'; g.fillRect(x - 8, y - 8, 104, 116); }
    g.fillStyle = ic.id === 'terminal' ? BLUE : '#30302e';
    round(g, x + 18, y, 52, 52, 10); g.fill();
    g.fillStyle = ic.id === 'terminal' ? LIGHT : '#d97757';
    g.font = 'bold 24px "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(GLYPH[ic.id] || '□', x + 44, y + 27);
    g.fillStyle = '#f0eef6'; g.font = '15px "Segoe UI", system-ui, sans-serif';
    g.fillText(ic.label || '', x + 44, y + 76);
    g.textAlign = 'left';
  });
  g.fillStyle = 'rgba(240,238,246,0.55)'; g.font = '16px "Segoe UI", system-ui, sans-serif';
  g.fillText('Enter opens the Terminal', 30, 170);
  taskbar(g, clock);
}

function round(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// THE TUBE, filling the monitor's wide glass: the C64's 40 by 25 stretched across it, as a widescreen set shows a
// 4:3 picture on zoom, so the letters come out big and wide. Border, screen, glow, scanlines and a roll bar on
// one canvas the size of the page; then the glass bows it, darkens its corners and lays a sheen over it.
// `k` is the scale: 1 for the monitor's texture, more for full screen, which is drawn at the display's own resolution.
const tubes = new Map();   // k -> canvas
const sized = (map, k) => {
  let c = map.get(k);
  if (!c) { if (map.size > 3) map.clear(); c = document.createElement('canvas'); c.width = Math.round(CW * k); c.height = Math.round(CH * k); map.set(k, c); }
  return c;
};
function paintTube(lines, { cursor, border, bg, fg, t, hint, k = 1, pic = null }) {
  const tube = sized(tubes, k);
  const g = tube.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0);
  g.fillStyle = border; g.fillRect(0, 0, CW, CH);
  const bx = 70, by = 34, w = CW - 140, h = CH - 74;
  g.fillStyle = bg; g.fillRect(bx, by, w, h);
  const cw = w / 40, ch = h / 25, fs = Math.round(ch * 1.02), natural = fs * 0.6;
  g.font = `900 ${fs}px "Courier New", monospace`; g.textBaseline = 'top';
  g.fillStyle = fg; g.shadowColor = fg; g.shadowBlur = 6;
  const rows = lines.slice(-25);
  rows.forEach((l, i) => {
    for (let c = 0; c < Math.min(40, l.length); c++) {
      if (l[c] === ' ') continue;
      g.save(); g.translate(bx + c * cw, by + i * ch + 1); g.scale(cw / natural * 0.92, 1); g.fillText(l[c], 0, 0); g.restore();
    }
  });
  g.shadowBlur = 0;
  // a picture in the rows a board left for it (a WARDEN feed, warden-shot.js): a 16:10 frame centred on those rows
  if (pic?.canvas) {
    const top = pic.row - Math.max(0, lines.length - 25), ph = pic.rows * ch, pw = Math.min(w, ph * 1.6);
    if (top >= 0) { g.imageSmoothingEnabled = false; g.drawImage(pic.canvas, bx + (w - pw) / 2, by + top * ch, pw, ph); g.imageSmoothingEnabled = true; }
  }
  if (cursor && Math.floor(t / 400) % 2 === 0) g.fillRect(bx + cursor[0] * cw, by + cursor[1] * ch, cw, ch);
  // the keys you need, small in the bottom border
  if (hint) { g.fillStyle = 'rgba(20,14,60,0.75)'; g.font = '700 15px "Courier New", monospace'; g.textBaseline = 'middle'; g.fillText(hint, bx, CH - 20); }
  g.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < CH; y += 3) g.fillRect(0, y, CW, 1);
  const ry = ((t / 7000) % 1) * (CH + 140) - 70;
  const rb = g.createLinearGradient(0, ry - 70, 0, ry + 70);
  rb.addColorStop(0, 'rgba(255,255,255,0)'); rb.addColorStop(0.5, 'rgba(255,255,255,0.05)'); rb.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rb; g.fillRect(0, ry - 70, CW, 140);
  return tube;
}

// The power coming on: black, a white line across the middle, then the picture opening out of it
const POWER_MS = 750;
function paintShell(g, { lines, cursor, t, colours, power = Infinity, hint, k = 1, pic = null }) {
  g.fillStyle = '#020203'; g.fillRect(0, 0, CW, CH);
  if (power < 120) return;
  const src = paintTube(lines, { cursor, t, hint, k, pic, ...colours });
  const open = power >= POWER_MS ? 1 : power < 300 ? 0.004 : Math.min(1, ((power - 300) / (POWER_MS - 300)) ** 1.6);
  const wide = power < 300 ? (power - 120) / 180 : 1;
  const H = Math.max(2, CH * open), W = CW * Math.min(1, wide), x0 = (CW - W) / 2, y0 = (CH - H) / 2;
  g.save(); g.beginPath(); g.rect(x0, y0, W, H); g.clip();
  // the bow: thin strips, each a little narrower toward the top and bottom
  const strips = 54;
  for (let i = 0; i < strips; i++) {
    const v = (i + 0.5) / strips, d = (v - 0.5) * 2, pinch = 1 - 0.02 * d * d, sw = CW * pinch;
    g.drawImage(src, 0, i * CH / strips * k, CW * k, (CH / strips + 1) * k, (CW - sw) / 2, i * CH / strips, sw, CH / strips + 1);
  }
  g.fillStyle = `rgba(0,0,0,${0.03 + 0.03 * Math.sin(t / 37)})`; g.fillRect(0, 0, CW, CH);
  const vg = g.createRadialGradient(CW / 2, CH / 2, CH * 0.4, CW / 2, CH / 2, CW * 0.6);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.5)');
  g.fillStyle = vg; g.fillRect(0, 0, CW, CH);
  const sh = g.createLinearGradient(0, 0, CW * 0.5, CH);
  sh.addColorStop(0, 'rgba(255,255,255,0.08)'); sh.addColorStop(0.45, 'rgba(255,255,255,0)');
  g.fillStyle = sh; g.fillRect(0, 0, CW, CH);
  // while it warms up, the whole picture is too bright
  if (power < POWER_MS + 400) { g.fillStyle = `rgba(255,255,255,${Math.max(0, 0.85 * (1 - power / (POWER_MS + 400)))})`; g.fillRect(0, 0, CW, CH); }
  g.restore();
}

// What's on the screen now. state: { mode, lines, title, icons, cursor, colours }
// `k` above 1 paints a bigger canvas of the same picture (full screen at the display's resolution).
const screens = new Map();
export function paintScreen(state, t = performance.now(), k = 1) {
  const c = k === 1 ? screenCanvas() : sized(screens, k), g = c.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0);
  const d = new Date();
  const clock = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  g.save();
  if (state.mode === 'desktop') paintDesktop(g, { icons: state.icons, clock });
  else paintShell(g, { ...state, t, k, colours: state.colours || { border: BORDER, bg: BLUE, fg: LIGHT } });
  g.restore();
  return c;
}
