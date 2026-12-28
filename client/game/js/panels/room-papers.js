// ROOM · WHAT'S PINNED, TAPED AND SCRATCHED UP. The pictures and words on a station's pieces (gl/room-station.js draws the
// boards, frames and glass they're on), each one canvas laid over its piece as a decal:
//
//   teamphoto    a club's team photograph, in its own colours with its crest on every chest. The club comes with the piece
//                (`club`, plugins/stands champions.js off `flags.club_banner`, as a banner's does)
//   corkboard    faces, cards and maps, joined up with red string
//   dutydesk     the sheet taped to the glass (`look.notice`: its heading, then its lines) and the scratches in it
//   heightchart  the lines and numbers somebody is stood against, in centimetres, painted at their true heights
//   cellwall     what's been scratched into the paint. Live: the server sends the lines on the piece
//                (`room.boards`, `{ scratches: { lines: [...] } }`), so a new one shows to everybody in the room
//
// ⚠ NOTHING HERE KNOWS WHICH ROOM IT'S IN. The words are the row's or the server's, and the pictures come off the piece's
// own seed, so they're the same for everybody.
//
// ⚠ A DECAL IS CUT OUT BY ITS ALPHA AND NEVER BLENDED (gl/interiors.js), so a picture paints its own background to the edge.
// What's scratched is the exception: bare edges are what a scratch has.
import { facing, crowdSeed } from '../../../shared/room-layout.js';
import { paperFace, DESK_GLASS } from './gl/room-station.js';
import { paintCrest, crestPicsIn } from './club-crest.js';
import { loadFont } from './room-marks.js';

const FACES = ['Rock Salt', 'Sedgwick Ave', 'Special Elite', 'Overpass', 'Staatliches'];
const hex6 = (h, d) => (/^#[0-9a-f]{6}$/i.test(h || '') ? h : d);
function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const shade = (h, k) => { const n = parseInt(h.slice(1), 16), c = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k))); return `rgb(${c(16)},${c(8)},${c(0)})`; };
const pick = (r, a) => a[Math.floor(r() * a.length)];

const SKIN = ['#f0c9a6', '#d9a273', '#b87a4e', '#8a5636', '#6a4028', '#e6b58c'], HAIR = ['#2a1c14', '#1a1614', '#6a4426', '#a8763e', '#8f8a84', '#4a2a1a'];
const INK = '#17131a';

// A head from the front, `s` across the face: inked, two flat tones, as everybody in the game is drawn.
function head(g, x, y, s, r, { bald = false } = {}) {
  const skin = pick(r, SKIN), hair = pick(r, HAIR), dark = shade(skin, 0.74), beard = r() < 0.4;
  g.lineWidth = Math.max(1, s * 0.055); g.strokeStyle = INK; g.lineJoin = 'round';
  g.fillStyle = dark; g.beginPath(); g.rect(x - s * 0.24, y + s * 0.3, s * 0.48, s * 0.5); g.fill(); g.stroke();
  for (const k of [-1, 1]) { g.fillStyle = skin; g.beginPath(); g.ellipse(x + k * s * 0.5, y + s * 0.04, s * 0.09, s * 0.15, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
  g.fillStyle = skin; g.beginPath(); g.moveTo(x - s * 0.47, y - s * 0.24); g.bezierCurveTo(x - s * 0.5, y + s * 0.34, x - s * 0.28, y + s * 0.62, x, y + s * 0.62);
  g.bezierCurveTo(x + s * 0.28, y + s * 0.62, x + s * 0.5, y + s * 0.34, x + s * 0.47, y - s * 0.24); g.bezierCurveTo(x + s * 0.42, y - s * 0.74, x - s * 0.42, y - s * 0.74, x - s * 0.47, y - s * 0.24); g.closePath(); g.fill();
  g.save(); g.clip(); g.fillStyle = dark; g.fillRect(x + s * 0.2, y - s, s, s * 2);
  if (beard) { g.fillStyle = hair; g.beginPath(); g.moveTo(x - s * 0.6, y + s * 0.14); g.quadraticCurveTo(x - s * 0.3, y + s * 0.3, x, y + s * 0.24); g.quadraticCurveTo(x + s * 0.3, y + s * 0.3, x + s * 0.6, y + s * 0.14); g.lineTo(x + s * 0.6, y + s); g.lineTo(x - s * 0.6, y + s); g.fill(); }
  g.restore(); g.stroke();
  if (!bald) {
    g.fillStyle = hair; g.beginPath(); g.moveTo(x - s * 0.52, y - s * 0.08); g.bezierCurveTo(x - s * 0.64, y - s * 0.9, x + s * 0.64, y - s * 0.9, x + s * 0.52, y - s * 0.08);
    const part = (r() - 0.5) * s * 0.4; g.quadraticCurveTo(x + s * 0.4, y - s * 0.4, x + part, y - s * 0.38); g.quadraticCurveTo(x - s * 0.42, y - s * 0.36, x - s * 0.52, y - s * 0.08); g.fill(); g.stroke();
  }
  // brows, eyes, a nose and a mouth: nobody in this photograph was told to smile and only some did
  g.fillStyle = INK;
  for (const k of [-1, 1]) { g.beginPath(); g.ellipse(x + k * s * 0.2, y + s * 0.03, s * 0.055, s * 0.065, 0, 0, Math.PI * 2); g.fill(); g.save(); g.translate(x + k * s * 0.2, y - s * 0.12); g.rotate(k * (0.08 + r() * 0.16)); g.fillStyle = shade(hair, 0.8); g.fillRect(-s * 0.13, -s * 0.03, s * 0.26, s * 0.06); g.restore(); g.fillStyle = INK; }
  g.lineWidth = Math.max(1, s * 0.05); g.beginPath(); g.moveTo(x - s * 0.02, y + s * 0.05); g.lineTo(x + s * 0.07, y + s * 0.21); g.lineTo(x - s * 0.03, y + s * 0.22); g.stroke();
  const grin = r() < 0.4;
  g.beginPath(); g.moveTo(x - s * 0.16, y + s * 0.36); g.quadraticCurveTo(x, y + s * (grin ? 0.48 : 0.35), x + s * 0.16, y + s * 0.36); g.stroke();
  if (grin) { g.fillStyle = '#f2efe6'; g.beginPath(); g.moveTo(x - s * 0.14, y + s * 0.37); g.quadraticCurveTo(x, y + s * 0.47, x + s * 0.14, y + s * 0.37); g.fill(); if (r() < 0.6) { g.fillStyle = INK; g.fillRect(x + s * (r() < 0.5 ? -0.05 : 0.02), y + s * 0.375, s * 0.045, s * 0.045); } }
}

// ── the team photograph ──
function paintTeam(g, W, H, p) {
  const c = p.club || {}, cols = (c.colours || []).filter((x) => /^#[0-9a-f]{6}$/i.test(x)), a = cols[0] || '#3a4048', b = cols[1] || '#d8d4c8', r = rng(p.seed || 9);
  const ice = H * 0.62, cap = H * 0.9;
  // the rink behind them: dark seats, the boards with a kick strip, and the ice they're stood on
  g.fillStyle = '#1b1a22'; g.fillRect(0, 0, W, ice);
  for (let y = 0; y < ice * 0.72; y += H * 0.045) for (let x = (y / H * 200) % 14; x < W; x += W * 0.016) { g.fillStyle = `rgba(${90 + r() * 60 | 0},${80 + r() * 50 | 0},${100 + r() * 60 | 0},${0.18 + r() * 0.3})`; g.fillRect(x, y, W * 0.009, H * 0.02); }
  g.fillStyle = '#e4e6ea'; g.fillRect(0, ice * 0.72, W, ice * 0.28); g.fillStyle = a; g.fillRect(0, ice * 0.72, W, H * 0.02); g.fillStyle = '#d8b83a'; g.fillRect(0, ice - H * 0.03, W, H * 0.03);
  const fl = g.createLinearGradient(0, ice, 0, cap); fl.addColorStop(0, '#c9d6de'); fl.addColorStop(1, '#eef3f6'); g.fillStyle = fl; g.fillRect(0, ice, W, cap - ice);
  g.strokeStyle = 'rgba(120,150,170,0.35)'; g.lineWidth = 1.5; for (let i = 0; i < 26; i++) { const x = r() * W, y = ice + r() * (cap - ice); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + W * 0.03, y - 4, x + W * 0.07 * (0.5 + r()), y + (r() - 0.5) * 12); g.stroke(); }
  const crest = (x, y, s) => { if (!paintCrest(g, { crest: c.crest, colours: cols }, x, y, s)) { g.fillStyle = b; g.beginPath(); g.arc(x, y, s * 0.4, 0, Math.PI * 2); g.fill(); } };
  // somebody in the club's sweater, to the waist and on down behind whoever's in front: shoulders, arms, two stripes
  const player = (x, y, s, { letter = '', knees = false } = {}) => {
    const w = s * 1.12, h = s * 2.7, wob = (r() - 0.5) * s * 0.1;
    g.lineWidth = Math.max(1.5, s * 0.055); g.strokeStyle = INK; g.lineJoin = 'round';
    if (knees) { g.fillStyle = '#26222c'; g.beginPath(); g.ellipse(x - s * 0.5, y + h * 0.95, s * 0.62, s * 0.4, 0, 0, Math.PI * 2); g.ellipse(x + s * 0.5, y + h * 0.95, s * 0.62, s * 0.4, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = a; g.beginPath(); g.moveTo(x - s * 0.34, y + s * 0.56); g.quadraticCurveTo(x - w, y + s * 0.62, x - w * 1.12, y + s * 1.25); g.lineTo(x - w * 1.18, y + h * 0.86); g.lineTo(x + w * 1.18, y + h * 0.86); g.lineTo(x + w * 1.12, y + s * 1.25); g.quadraticCurveTo(x + w, y + s * 0.62, x + s * 0.34, y + s * 0.56); g.closePath(); g.fill();
    g.save(); g.clip(); g.fillStyle = shade(a, 0.68); g.fillRect(x + w * 0.62, y, w, h); g.fillStyle = b; g.fillRect(x - w * 1.3, y + h * 0.66, w * 2.6, s * 0.17); g.fillRect(x - w * 1.3, y + h * 0.66 + s * 0.27, w * 2.6, s * 0.08);
    g.restore(); g.stroke();
    for (const k of [-1, 1]) { g.beginPath(); g.moveTo(x + k * w * 0.74, y + s * 1.2); g.lineTo(x + k * w * 0.78, y + h * 0.84); g.stroke(); }
    g.fillStyle = b; g.beginPath(); g.moveTo(x - s * 0.36, y + s * 0.52); g.lineTo(x, y + s * 0.98); g.lineTo(x + s * 0.36, y + s * 0.52); g.lineTo(x + s * 0.24, y + s * 0.5); g.lineTo(x, y + s * 0.78); g.lineTo(x - s * 0.24, y + s * 0.5); g.closePath(); g.fill(); g.stroke();
    crest(x, y + s * 1.4, s * 0.86);
    if (letter) { g.fillStyle = b; g.font = `${Math.round(s * 0.42)}px "Staatliches", Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, x + s * 0.68, y + s * 1.02); }
    head(g, x + wob, y, s, r, { bald: r() < 0.16 });
  };
  const s = H * 0.098;
  for (let i = 0; i < 7; i++) player(W * (0.11 + i * 0.13) + (r() - 0.5) * s * 0.25, H * 0.245 + (r() - 0.5) * s * 0.5, s, { letter: i === 3 ? 'C' : i === 1 || i === 5 ? 'A' : '' });
  for (let i = 0; i < 6; i++) if (i !== 2 && i !== 3) player(W * (0.115 + i * 0.154), H * 0.52 + (r() - 0.5) * s * 0.25, s * 1.04, { knees: true });
  // the goalie in the middle of the front, down on one pad with the mask off beside them
  const gx = W * 0.5, gy = H * 0.505, q = s * 1.14;
  g.strokeStyle = INK; g.lineWidth = q * 0.055;
  player(gx, gy, q, {});
  for (const k of [-1, 1]) { g.fillStyle = '#efeadc'; g.save(); g.translate(gx + k * q * 0.95, gy + q * 2.72); g.rotate(k * 0.24); g.beginPath(); g.roundRect(-q * 0.42, -q * 0.62, q * 0.84, q * 1.5, q * 0.2); g.fill(); g.stroke(); g.fillStyle = a; g.fillRect(-q * 0.42, -q * 0.1, q * 0.84, q * 0.16); g.restore(); }
  g.fillStyle = b; g.beginPath(); g.ellipse(gx + q * 2.05, gy + q * 2.75, q * 0.42, q * 0.5, 0, 0, Math.PI * 2); g.fill(); g.stroke(); g.beginPath(); for (let i = -1; i <= 1; i++) { g.moveTo(gx + q * (2.05 + i * 0.2), gy + q * 2.5); g.lineTo(gx + q * (2.05 + i * 0.2), gy + q * 3.05); } g.stroke();
  // the white margin along the foot, with the club on it
  g.fillStyle = '#efe9da'; g.fillRect(0, cap, W, H - cap);
  g.fillStyle = shade(a, 0.9); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${Math.round((H - cap) * 0.7)}px "Staatliches", Impact, sans-serif`; g.fillText(String(c.name || '').toUpperCase(), W / 2, cap + (H - cap) * 0.54);
  // years of strip light have taken the colour out of it from the top
  const fade = g.createLinearGradient(0, 0, W * 0.4, H); fade.addColorStop(0, 'rgba(255,238,200,0.2)'); fade.addColorStop(0.6, 'rgba(255,238,200,0.05)'); g.fillStyle = fade; g.fillRect(0, 0, W, H);
}

// ── the corkboard ──
function paintBoard(g, W, H, p) {
  const r = rng((p.seed || 5) + 31), px = W / (p.w || 1.6);
  g.fillStyle = '#b08455'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) { g.fillStyle = pick(r, ['rgba(92,58,30,0.35)', 'rgba(214,170,116,0.4)', 'rgba(60,36,18,0.28)']); g.fillRect(r() * W, r() * H, 1 + r() * 3.5, 1 + r() * 2.5); }
  // the district as a street plan in the middle, blocks in three hands' colours
  const paper = (x, y, w, h, a, fill, draw) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = 'rgba(30,16,6,0.45)'; g.fillRect(-w / 2 + 5, -h / 2 + 7, w, h); g.fillStyle = fill; g.fillRect(-w / 2, -h / 2, w, h); draw?.(w, h); g.restore(); };
  paper(W * 0.5, H * 0.53, px * 0.62, px * 0.5, -0.02, '#e9e3cf', (w, h) => {
    const marks = ['rgba(181,48,42,0.45)', 'rgba(47,111,154,0.45)', 'rgba(201,162,39,0.5)', null, null];
    for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) { const m = pick(r, marks), x = -w / 2 + w * (0.05 + i * 0.132), y = -h / 2 + h * (0.06 + j * 0.182); g.fillStyle = '#cfc8b0'; g.fillRect(x, y, w * 0.11, h * 0.145); if (m) { g.fillStyle = m; g.fillRect(x, y, w * 0.11, h * 0.145); } }
    g.strokeStyle = 'rgba(40,40,60,0.7)'; g.lineWidth = 3; g.beginPath(); g.arc(w * 0.16, -h * 0.08, h * 0.17, 0.3, 6.1); g.stroke();
  });
  const pins = [[W * 0.42, H * 0.42], [W * 0.56, H * 0.62], [W * 0.6, H * 0.36], [W * 0.46, H * 0.7]];
  // the faces round it, each a photograph with a name on the margin, and a card of typing by some of them
  const spots = [[0.09, 0.26], [0.245, 0.2], [0.1, 0.72], [0.255, 0.76], [0.41, 0.15], [0.62, 0.15], [0.775, 0.22], [0.92, 0.3], [0.78, 0.74], [0.925, 0.76]];
  spots.forEach(([x, y], i) => {
    const w = px * 0.17, h = px * 0.215, cx = W * x + (r() - 0.5) * 10, cy = H * y + (r() - 0.5) * 10, a = (r() - 0.5) * 0.22;
    paper(cx, cy, w, h, a, '#ece8dc', () => {
      g.save(); g.beginPath(); g.rect(-w * 0.43, -h * 0.44, w * 0.86, h * 0.7); g.clip();
      g.fillStyle = pick(r, ['#6f8290', '#8a8478', '#7a6a7c', '#5d6f64']); g.fillRect(-w / 2, -h / 2, w, h);
      g.fillStyle = pick(r, ['#2d3038', '#5a2f2a', '#3a4a3a', '#6a5a3a']); g.beginPath(); g.ellipse(0, h * 0.3, w * 0.42, h * 0.2, 0, 0, Math.PI * 2); g.fill();
      head(g, 0, -h * 0.13, w * 0.42, r, { bald: r() < 0.25 }); g.restore();
      g.fillStyle = 'rgba(30,30,50,0.75)'; g.fillRect(-w * 0.34, h * 0.34, w * (0.4 + r() * 0.28), h * 0.035);
      if (i === 3 || i === 7) { g.strokeStyle = 'rgba(190,30,26,0.9)'; g.lineWidth = w * 0.06; g.beginPath(); g.moveTo(-w * 0.38, -h * 0.4); g.lineTo(w * 0.38, h * 0.22); g.moveTo(w * 0.38, -h * 0.4); g.lineTo(-w * 0.38, h * 0.22); g.stroke(); }
    });
    pins.push([cx, cy - h * 0.42]);
  });
  for (const [x, y, c] of [[0.17, 0.47, '#f1e39a'], [0.84, 0.5, '#f4f1e6'], [0.69, 0.86, '#f1e39a'], [0.35, 0.9, '#e2ecf2']]) paper(W * x, H * y, px * 0.13, px * 0.1, (r() - 0.5) * 0.3, c, (w, h) => { g.fillStyle = 'rgba(40,40,60,0.6)'; for (let i = 0; i < 4; i++) g.fillRect(-w * 0.4, -h * 0.32 + i * h * 0.2, w * (0.45 + r() * 0.35), h * 0.05); });
  // the string: from every pin to a place on the plan, then on between them, which is where it stopped making sense
  g.strokeStyle = '#c2221c'; g.lineWidth = 3.2; g.lineCap = 'round';
  const join = ([x0, y0], [x1, y1]) => { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 8, x1, y1); g.stroke(); };
  pins.slice(4).forEach((q, i) => join(q, pins[i % 4]));
  for (let i = 0; i < 7; i++) join(pins[4 + Math.floor(r() * 10)], pins[4 + Math.floor(r() * 10)]);
  for (const [x, y] of pins) { g.fillStyle = 'rgba(30,16,6,0.4)'; g.beginPath(); g.arc(x + 3, y + 4, 7, 0, Math.PI * 2); g.fill(); g.fillStyle = pick(r, ['#d8342c', '#e6c23a', '#3a78b0', '#e8e8e0']); g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(x - 2, y - 2, 2, 0, Math.PI * 2); g.fill(); }
}

// ── the sheet on the duty desk's glass ──
function paintNotice(g, W, H, p) {
  const [title, ...rows] = p.notice || [], m = W * 0.09;
  g.fillStyle = '#ece7d6'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#26304a'; g.fillRect(0, H * 0.045, W, H * 0.115);
  const fit = (t, face, px, most) => { let s = px; do { g.font = `${s}px "${face}", "Courier New", monospace`; } while (g.measureText(t).width > most && --s > 8); };
  g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#f2efe4'; fit(title || '', 'Overpass', Math.round(H * 0.07), W - m); g.fillText(title || '', W / 2, H * 0.106);
  const step = Math.min(H * 0.1, (H * 0.76) / Math.max(1, rows.length));
  rows.forEach((t, i) => {
    // 'what it is | what it costs': the price hard against the right with dots between
    const [a, b] = String(t).split('|').map((x) => x.trim()), y = H * 0.225 + i * step;
    g.fillStyle = '#22222c'; g.textAlign = 'left'; fit(a, 'Special Elite', Math.round(step * 0.56), b ? W * 0.62 : W - 2 * m); g.fillText(a, m, y);
    if (!b) return;
    const w = g.measureText(a).width; g.textAlign = 'right'; g.fillText(b, W - m, y); const wb = g.measureText(b).width;
    g.fillStyle = 'rgba(34,34,44,0.5)'; for (let x = m + w + 8; x < W - m - wb - 6; x += 9) g.fillRect(x, y + step * 0.14, 2.4, 2.4);
  });
  // the tape at its corners, gone yellow
  g.fillStyle = 'rgba(206,184,112,0.85)'; for (const [x, y, a] of [[0, 0, -0.7], [W, 0, 0.7], [0, H, 0.7], [W, H, -0.7]]) { g.save(); g.translate(x, y); g.rotate(a); g.fillRect(-W * 0.12, -H * 0.028, W * 0.24, H * 0.056); g.restore(); }
}
// what keys and rings and one ashtray have done to the glass. Hair-thin, so it's nearly all nothing
function paintScores(g, W, H, p) {
  const r = rng((p.seed || 7) + 5); g.clearRect(0, 0, W, H); g.lineCap = 'round';
  for (let i = 0; i < 34; i++) { const x = r() * W, y = H * (0.35 + r() * 0.62), a = -0.5 + r() * 1.3, l = W * (0.015 + r() * 0.07); g.strokeStyle = `rgba(226,238,234,${0.35 + r() * 0.5})`; g.lineWidth = 1 + r() * 1.2; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 4, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  // where something was thrown at it: a star, and it held
  const sx = W * 0.8, sy = H * 0.5; g.strokeStyle = 'rgba(236,246,242,0.9)'; for (let i = 0; i < 13; i++) { const a = i / 13 * Math.PI * 2 + r() * 0.3, l = W * (0.02 + r() * 0.045); g.lineWidth = 1.6; g.beginPath(); g.moveTo(sx + Math.cos(a) * 5, sy + Math.sin(a) * 5); g.lineTo(sx + Math.cos(a + 0.12) * l * 0.6, sy + Math.sin(a + 0.12) * l * 0.6); g.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l); g.stroke(); }
}

// ── the height chart: `y0` and `y1` are the real heights of its foot and head ──
function paintChart(g, W, H, p, f) {
  const at = (cm) => H * (1 - (cm / 100 - f.y0) / (f.y1 - f.y0)), r = rng(17);
  g.fillStyle = '#d9d6ca'; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(90,84,66,0.12)'; for (let i = 0; i < 26; i++) g.fillRect(r() * W, r() * H, W * (0.03 + r() * 0.2), 1 + r() * 4);
  // worn away in the middle, where the shoulders have been
  g.fillStyle = 'rgba(122,120,108,0.22)'; g.beginPath(); g.ellipse(W / 2, at(142), W * 0.26, H * 0.13, 0, 0, Math.PI * 2); g.fill();
  g.textBaseline = 'middle';
  for (let cm = Math.ceil(f.y0 * 20) * 5; cm <= f.y1 * 100 - 1; cm += 5) {
    const y = at(cm), ten = cm % 10 === 0;
    g.fillStyle = '#1c1e24'; g.fillRect(0, y - (ten ? 3 : 1.2), W, ten ? 6 : 2.4);
    if (ten && cm < f.y1 * 100 - 5) { g.font = `${Math.round(H * 0.042)}px "Staatliches", Impact, sans-serif`; for (const [x, al] of [[W * 0.04, 'left'], [W * 0.96, 'right']]) { g.textAlign = al; g.fillText(String(cm), x, y - H * 0.0285); } }
  }
}

// ── a cell's wall ──
// A line of it, cut with whatever was to hand: the letters gone over two or three times and never quite in the same place
// (a long line goes in the narrower hand, or it'd come out too small to read)
function cut(g, text, x, y, size, most, r, ink) {
  const long = [...text].length > 13, face = long ? 'Sedgwick Ave' : 'Rock Salt';
  let s = long ? size * 1.45 : size; const set = () => { g.font = `${Math.round(s)}px "${face}", "Segoe Print", cursive`; return g.measureText(text).width; };
  let w = set(); if (w > most) { s = Math.max(s * 0.4, s * most / w); w = set(); }
  g.save(); g.translate(x, y); g.rotate((r() - 0.5) * 0.09); g.textAlign = 'left'; g.textBaseline = 'middle';
  // (stroked as well as filled: a decal is cut out by its alpha, and a hairline would come out as dots)
  g.fillStyle = g.strokeStyle = ink; g.lineJoin = 'round'; g.lineWidth = Math.max(2, s * 0.055);
  for (let i = 0; i < 2; i++) { const dx = (r() - 0.5) * 3, dy = (r() - 0.5) * 3; g.fillText(text, dx, dy, most); g.strokeText(text, dx, dy, most); }
  // the slips, where it ran on past the letter
  g.lineWidth = 2.2; for (let i = 0; i < 3; i++) { const sx = r() * w, sy = (r() - 0.5) * s * 0.5; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + 8 + r() * 22, sy + (r() - 0.3) * 14); g.stroke(); }
  g.restore(); return w;
}
const WALL_ROWS = 6, WALL_COLS = 2;
function paintWall(g, W, H, p, f, live) {
  g.clearRect(0, 0, W, H);
  const lines = (live?.lines || []).slice(0, WALL_ROWS * WALL_COLS), rh = H / WALL_ROWS, cw = W / WALL_COLS;
  // each line keeps its own place on the wall (`at`, off the server), so an old one going doesn't move the rest
  for (const ln of lines) {
    const at = ((ln.at | 0) % (WALL_ROWS * WALL_COLS) + WALL_ROWS * WALL_COLS) % (WALL_ROWS * WALL_COLS), r = rng(crowdSeed(`${p.id}:${ln.text}`));
    const x = (at % WALL_COLS) * cw + cw * (0.03 + r() * 0.1), y = (Math.floor(at / WALL_COLS) + 0.5) * rh + (r() - 0.5) * rh * 0.24;
    cut(g, String(ln.text), x, y, rh * (0.4 + r() * 0.12), cw * 0.86, r, ln.old ? '#9d9a89' : '#ddd7c0');
  }
  // days counted off in fives, low down by the bars where nobody stands
  const r = rng(crowdSeed(p.id)); g.strokeStyle = '#9d9a89'; g.lineWidth = 4; g.lineCap = 'round';
  if (live?.days > 0) for (let i = 0, x = W * 0.03; i < Math.min(40, live.days); i++) { const y = H * 0.93, h = H * 0.075; g.beginPath(); if (i % 5 === 4) { g.moveTo(x - 62, y + h * 0.5); g.lineTo(x + 2, y - h * 0.5); x += 26; } else { g.moveTo(x + r() * 4, y - h * 0.6); g.lineTo(x + r() * 4, y + h * 0.6); x += 15; } g.stroke(); }
}

// ── laying them on ──
const DRAWN = {
  teamphoto: { px: 900, paint: paintTeam, sig: (p) => `${p.club?.name || ''}:${crestPicsIn()}` },
  corkboard: { px: 700, paint: paintBoard },
  heightchart: { px: 620, paint: paintChart },
  cellwall: { px: 800, paint: paintWall, live: (p) => p.board?.scratches || null },
  dutydesk: { px: 900, paint: paintNotice, face: (p) => (p.notice?.length ? { x0: p.w / 6 + 0.1, x1: p.w / 6 + 0.42, y0: 1.5, y1: 1.94, z: DESK_GLASS.z + 0.004 } : null) },
  'dutydesk:scores': { px: 420, paint: paintScores, soft: true, face: (p) => ({ x0: -p.w / 2 + 0.07, x1: p.w / 2 - 0.07, y0: DESK_GLASS.y0 + 0.02, y1: DESK_GLASS.y1 - 0.02, z: DESK_GLASS.z + 0.0025 }) },
};
export const PAPER_FORMS = new Set(Object.keys(DRAWN).filter((k) => !k.includes(':')));

const kept = new WeakMap();   // a layout -> Map(piece id and layer -> decal)
let ready = false, asked = false;
/** The room's papers as decals. Cheap every frame: a canvas is painted only when what's on it changes. */
export function paperDecals(L, pieces) {
  const mine = (L?.placed || []).filter((p) => PAPER_FORMS.has(p.form));
  if (!mine.length) return null;
  if (!asked) { asked = true; Promise.all(FACES.map(loadFont)).then(() => { ready = true; }); }
  if (!ready) return null;
  let have = kept.get(L);
  if (!have) kept.set(L, (have = new Map()));
  const out = [];
  for (const p0 of mine) for (const key of p0.form === 'dutydesk' ? ['dutydesk:scores', 'dutydesk'] : [p0.form]) {
    const D = DRAWN[key], now = (pieces || []).find((x) => x.id === p0.id), p = now ? { ...p0, club: now.club ?? p0.club, board: now.board ?? p0.board } : p0;
    if (p.form === 'teamphoto' && !p.club?.name) continue;
    const k = `${key}:${p.id}`;
    let d = have.get(k);
    if (!d) {
      const c0 = D.face ? D.face(p) : null;
      if (D.face && !c0) continue;
      const f = c0 || { ...paperFace(p) }, x0 = f.x0 ?? -f.x, x1 = f.x1 ?? f.x, [fu, fv] = facing(p.turn), ru = -fv, rv = fu;
      const at = (x, y) => L.world(p.u + ru * x + fu * f.z, p.v + rv * x + fv * f.z, y + (p.y0 || 0)), o = L.world(p.u, p.v, 0), n = L.world(p.u + fu, p.v + fv, 0);
      const c = document.createElement('canvas'); c.width = Math.round((x1 - x0) * D.px); c.height = Math.round((f.y1 - f.y0) * D.px);
      // (a piece's +x is on your left as you face it, so the picture's left edge is at x1)
      d = { key: `paper:${k}`, src: c, f, n: [n[0] - o[0], n[1] - o[1], n[2] - o[2]], quad: [at(x1, f.y1), at(x0, f.y1), at(x0, f.y0), at(x1, f.y0)], ...(D.soft ? { soft: true } : {}) };
      have.set(k, d);
    }
    const live = D.live ? D.live(p) : null, sig = `${D.sig ? D.sig(p) : ''}|${live ? JSON.stringify(live) : ''}`;
    if (d.sig !== sig) { d.sig = sig; D.paint(d.src.getContext('2d', { willReadFrequently: true }), d.src.width, d.src.height, p, d.f, live); d.fresh = true; }
    out.push(d);
  }
  return out.length ? out : null;
}
