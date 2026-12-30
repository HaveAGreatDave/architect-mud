// Nico's Noodle Bar: the counter that opens onto Marrow Street.
//
// Every arm takes drawTypeModelArm's arguments and its prologue locals, in this order:
//   (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis)
// How a tile becomes a building is in docs/reference/world-rendering.md.
//
// `noodle_counter` is bound to the shop by name in NAMED_MODELS, with `trade: 'noodlebar'` and `noKit`.
// It's drawn from David's picture of the place (docs/proposals/noodle-counter.md): stools on the
// pavement at a timber counter, cloth over it, a red awning hung with lanterns, the name in tube on a dark
// fascia, plants on everything, and two sooty floors with a fire escape above. The name over the awning is
// the tile's own; the blade says what they sell.
//
// Local frame: +y is the street (the counter), +x is the viewer's right, −y the yard.
//
// ⚠ IT'S BUILT IN METRES, NOT IN fh AND h. A stool, a bar top and a door are the size they are whatever the
//    tile rolled, so every number below is a metre from the tile's centre and `U` turns it into tiles. Heights
//    are off the forecourt, which stands `KERB` over the ground to meet the pavement outside.
// ⚠ TWO DRAWINGS OF ONE BUILDING, the Gardens' way (ashway.js). `mass` is what collision, the distance LOD and
//    the occluders read, and it stays out of the mesh; the mesh takes the dressed walls, which stand where the
//    mass's sides do. Move a wall in one and move it in the other.
// ⚠ THE COUNTER IS A REAL OPENING, 1.4 m deep with a kitchen in it. The mass has the same hole.
// ⚠ NOTHING IS OUT PAST ±8.93, the plot. The bridge over Marrow Street lands on the pavement just outside it.
import {
  MESH_SINK, SHAPE_SINK, bakeNeonArt, bakeSignText, bakeWallArt, clamp, draw3DBoxAt, drawFacetDrum, drawSmoke,
  emitSurfaceTextAt, faceYaw, glowPool, reserveSignBand, rgb, signReads,
} from '../../windshield.js';
import { TILE_M } from '../../../../../shared/world-scale.js';
import { dressKit } from '../dress-kit.js';
import { drawEntrance } from '../entrance.js';
import { registerNeonArt } from '../neon-kit.js';
import { bromeliad, leafMass, rnd } from '../tropical.js';
import { registerWallArt } from '../wall-art.js';

const U = 1 / TILE_M;
const KERB = 0.18;                 // the pavement outside is this far over the ground (street-kit.js)

// The plan, in metres.
const X = 7.7, YF = 5.5, YB = -7.7, PLOT = 8.92;
const REC = { x0: -4.5, x1: -3.2, y: 4.1, z: 2.72 };                         // the recess the door is in
const HATCH = { x0: -2.2, x1: 7.2, y: 4.1, z0: 1.0, z1: 2.8 };               // the counter's opening
const GROUND = 3.4, ROOF = 11.2, PARA = 11.95;                               // the shop's ceiling, the roof, the parapet
const FASC = { z0: 3.52, z1: 5.26, y: 5.74, x: 7.85 };
const AWN = { x: 7.85, y0: 5.5, y1: 7.6, z0: 3.48, z1: 2.92, drop: 0.38 };   // from the wall to the lip; `drop` is the red face under it.
// ⚠ The lip stays under 2.95: any higher and it cuts the feet off the name for somebody on the far kerb.
const SIDE_SEATS = 9;

// ── THE ARTWORK ──────────────────────────────────────────────────────────────────────────────
// A bowl of noodles with a pair of chopsticks lifting some, `s` wide, its rim at (cx, cy).
function paintBowl(g, cx, cy, s, c) {
  g.save(); g.translate(cx, cy); g.scale(s, s); g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = c.noodle; g.lineWidth = 0.028;
  for (let i = 0; i < 5; i++) {
    const x = -0.17 + i * 0.07;
    g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 0.07, -0.12, x - 0.05, -0.22, x + 0.05, -0.36); g.stroke();
  }
  g.strokeStyle = c.line; g.lineWidth = 0.032;
  g.beginPath(); g.moveTo(-0.22, -0.40); g.lineTo(0.50, -0.46); g.stroke();
  g.beginPath(); g.moveTo(-0.22, -0.33); g.lineTo(0.52, -0.36); g.stroke();
  g.fillStyle = c.body;
  g.beginPath(); g.moveTo(-0.5, 0); g.bezierCurveTo(-0.47, 0.27, -0.28, 0.36, -0.17, 0.40); g.lineTo(0.17, 0.40);
  g.bezierCurveTo(0.28, 0.36, 0.47, 0.27, 0.5, 0); g.closePath(); g.fill();
  g.strokeStyle = c.band; g.lineWidth = 0.035;
  g.beginPath(); g.moveTo(-0.455, 0.10); g.bezierCurveTo(-0.2, 0.16, 0.2, 0.16, 0.455, 0.10); g.stroke();
  g.strokeStyle = c.line; g.lineWidth = 0.03;
  g.beginPath(); g.moveTo(-0.5, 0); g.lineTo(0.5, 0); g.stroke();
  g.fillStyle = c.line; g.fillRect(-0.14, 0.40, 0.28, 0.045);
  g.restore();
}

// What's printed on the curtains: the bowl on the middle cloth, waves along the hem of the other two. Clear
// everywhere else, so the cloth under it takes the light.
registerWallArt('noodle.noren', (g, w, h, arg) => {
  const navy = arg !== 'cream', ink = navy ? '#ece2c8' : '#26304c';
  paintBowl(g, w / 2, h * 0.50, h * 0.62, { line: ink, body: ink, band: navy ? '#26304c' : '#ece2c8', noodle: ink });
  if (!navy) return;
  g.strokeStyle = ink; g.lineWidth = 3.5;
  const r = h * 0.17;
  for (const [a, b] of [[0, w * 0.32], [w * 0.68, w]]) {
    g.save(); g.beginPath(); g.rect(a, 0, b - a, h * 0.93); g.clip();
    for (let row = 0; row < 2; row++) for (let x = a - r + (row % 2) * r; x < b + r; x += r * 2) {
      const y = h * 0.93 - row * r * 0.72;
      for (const k of [0.94, 0.5]) { g.beginPath(); g.arc(x, y, r * k, Math.PI, 0); g.stroke(); }
    }
    g.restore();
  }
}, { w: 768, h: 208 });

// The steel by the door: eight plates that have rusted, with verdigris run down them from the bolts.
registerWallArt('noodle.patina', (g, w, h, arg) => {
  const s = arg === 'side' ? 41 : 7, R = (i) => rnd(s, i);
  g.fillStyle = '#5a3b28'; g.fillRect(0, 0, w, h);
  const blot = (x, y, r, c, a) => {
    const q = g.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, `rgba(${c},${a})`); q.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  for (let i = 0; i < 70; i++) blot(R(i) * w, R(100 + i) * h, 30 + R(200 + i) * 90, ['126,66,30', '58,96,88', '92,48,28', '74,112,98', '38,30,28'][i % 5], 0.30 + R(300 + i) * 0.3);
  for (let i = 0; i < 46; i++) {      // the runs
    const x = R(400 + i) * w, y = R(450 + i) * h * 0.6, l = 40 + R(500 + i) * 200, q = g.createLinearGradient(0, y, 0, y + l);
    const c = i % 3 ? '30,22,20' : '96,142,126';
    q.addColorStop(0, `rgba(${c},0.42)`); q.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = q; g.fillRect(x, y, 3 + R(550 + i) * 9, l);
  }
  const nx = arg === 'side' ? 2 : 4, ny = 3;
  g.strokeStyle = 'rgba(18,14,14,0.85)'; g.lineWidth = 5;
  for (let i = 0; i <= nx; i++) { g.beginPath(); g.moveTo(w * i / nx, 0); g.lineTo(w * i / nx, h); g.stroke(); }
  for (let j = 0; j <= ny; j++) { g.beginPath(); g.moveTo(0, h * j / ny); g.lineTo(w, h * j / ny); g.stroke(); }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (const [a, b] of [[0.08, 0.08], [0.92, 0.08], [0.08, 0.92], [0.92, 0.92]]) {
    const x = w * (i + a) / nx, y = h * (j + b) / ny;
    g.fillStyle = 'rgba(20,16,16,0.8)'; g.beginPath(); g.arc(x, y + 1.5, 5, 0, 7); g.fill();
    g.fillStyle = 'rgba(176,140,104,0.8)'; g.beginPath(); g.arc(x, y, 3.4, 0, 7); g.fill();
  }
}, { w: 512, h: 512 });

// Notes pinned to the post by the door: orders, a rota, somebody's lost cat. Nothing on them can be read.
registerWallArt('noodle.papers', (g, w, h) => {
  const NOTES = [[0.30, 0.13, 0.42, 0.17, -0.06, '#e8dcc0'], [0.72, 0.17, 0.36, 0.20, 0.09, '#d8c49a'], [0.34, 0.38, 0.50, 0.21, 0.04, '#efe8d6'],
    [0.76, 0.47, 0.34, 0.15, -0.10, '#c8d2c4'], [0.40, 0.66, 0.40, 0.24, -0.03, '#e6d2a6'], [0.74, 0.76, 0.32, 0.17, 0.07, '#efe8d6']];
  NOTES.forEach(([x, y, nw, nh, t, c], i) => {
    const pw = nw * w, ph = nh * h;
    g.save(); g.translate(x * w, y * h); g.rotate(t);
    g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(-pw / 2 + 4, -ph / 2 + 5, pw, ph);
    g.fillStyle = c; g.fillRect(-pw / 2, -ph / 2, pw, ph);
    if (i === 4) paintBowl(g, 0, -ph * 0.02, pw * 0.62, { line: '#3a2c22', body: '#a63226', band: '#efe8d6', noodle: '#8a6a2a' });
    else {
      g.strokeStyle = 'rgba(48,38,34,0.75)'; g.lineWidth = 3;
      for (let k = 0; k < 4; k++) { const ly = -ph * 0.28 + k * ph * 0.18; g.beginPath(); g.moveTo(-pw * 0.38, ly); g.lineTo(pw * (0.10 + 0.28 * rnd(i, k)), ly); g.stroke(); }
      if (i % 2) { g.fillStyle = 'rgba(176,40,34,0.85)'; g.fillRect(pw * 0.16, ph * 0.14, pw * 0.2, pw * 0.2); }
    }
    g.fillStyle = '#b02a22'; g.beginPath(); g.arc(0, -ph * 0.42, 5, 0, 7); g.fill();
    g.restore();
  });
}, { w: 256, h: 448 });

// The chalk board on the pavement: four things, two of them crossed out, as the board indoors has it
// (furn_broth_board).
registerWallArt('noodle.chalk', (g, w, h) => {
  g.fillStyle = '#20241f'; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(210,214,200,0.07)';
  for (let i = 0; i < 16; i++) { g.save(); g.translate(rnd(3, i) * w, rnd(4, i) * h); g.rotate(rnd(5, i) * 3); g.fillRect(-60, -9, 120, 18); g.restore(); }
  const chalk = (t, y, px, c) => { g.fillStyle = c; g.font = `${px}px "Permanent Marker","Segoe Print","Comic Sans MS",cursive`; g.fillText(t, w / 2, y, w * 0.82); };
  g.textAlign = 'center'; g.textBaseline = 'middle';
  chalk('RAMEN', h * 0.12, 58, '#f2c65a');
  g.strokeStyle = '#e8e6da'; g.lineWidth = 4; g.beginPath(); g.moveTo(w * 0.16, h * 0.20); g.lineTo(w * 0.84, h * 0.19); g.stroke();
  ['MISO', 'SHOYU', 'SPICY', 'PORK'].forEach((t, i) => {
    const y = h * (0.29 + i * 0.105);
    chalk(t, y, 40, '#e8e6da');
    if (i % 2) { g.strokeStyle = 'rgba(232,230,218,0.8)'; g.lineWidth = 5; g.beginPath(); g.moveTo(w * 0.18, y + 5); g.lineTo(w * 0.82, y - 7); g.stroke(); }
  });
  paintBowl(g, w / 2, h * 0.82, w * 0.50, { line: '#e8e6da', body: '#b9b8aa', band: '#c8452e', noodle: '#f2c65a' });
}, { w: 256, h: 448 });

// A menu card on the counter.
registerWallArt('noodle.menu', (g, w, h) => {
  g.fillStyle = '#ece2c8'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#a63226'; g.fillRect(0, 0, w, h * 0.2);
  paintBowl(g, w * 0.5, h * 0.46, w * 0.42, { line: '#3a2c22', body: '#a63226', band: '#ece2c8', noodle: '#8a6a2a' });
  g.fillStyle = 'rgba(48,38,34,0.8)';
  for (let k = 0; k < 3; k++) g.fillRect(w * 0.14, h * (0.74 + k * 0.08), w * (0.72 - k * 0.14), h * 0.03);
}, { w: 128, h: 160 });

// The steam off a bowl: soft puffs up two wandering lines. ⚠ Faint on purpose. Drawn as strokes it was white string.
registerWallArt('noodle.steam', (g, w, h) => {
  for (const [x, a, k] of [[0.40, 0.055, 1], [0.60, 0.045, -1]]) for (let i = 0; i <= 22; i++) {
    const t = i / 22, cx = (x + Math.sin(t * 5.5 * k + x * 9) * 0.13 * t) * w, cy = h * (0.93 - 0.80 * t), r = w * (0.09 + 0.17 * t);
    const q = g.createRadialGradient(cx, cy, 0, cx, cy, r), al = a * (1 - t * 0.8);
    q.addColorStop(0, `rgba(250,246,238,${al.toFixed(3)})`); q.addColorStop(1, 'rgba(250,246,238,0)');
    g.fillStyle = q; g.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
}, { w: 128, h: 192 });

// Painted on the brick of the side wall years ago, for people coming up the lane: a bowl, most of it gone.
registerWallArt('noodle.mural', (g, w, h) => {
  g.globalAlpha = 0.62;
  g.fillStyle = '#7a2a20'; g.beginPath(); g.arc(w / 2, h * 0.46, w * 0.46, 0, 7); g.fill();
  paintBowl(g, w / 2, h * 0.54, w * 0.62, { line: '#d8c8a4', body: '#d8c8a4', band: '#7a2a20', noodle: '#d8b45a' });
  g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 260; i++) {     // where the paint has come off the brick
    g.fillStyle = `rgba(0,0,0,${(0.25 + rnd(9, i) * 0.6).toFixed(2)})`;
    g.fillRect(rnd(10, i) * w, rnd(11, i) * h, 6 + rnd(12, i) * 34, 3 + rnd(13, i) * 9);
  }
  g.fillStyle = 'rgba(0,0,0,0.30)';
  for (let y = 0; y < h; y += 13) g.fillRect(0, y, w, 1.6);   // the mortar beds show through
  g.globalCompositeOperation = 'source-over';
}, { w: 512, h: 576 });

// The blade: a bowl in tube over what they sell. 1.7 m by 2.4.
const BLADE = { x: -7.32, t: 0.11, y0: 5.86, y1: 7.56, z0: 3.98, z1: 6.38 };
const BLADE_ASPECT = (BLADE.y1 - BLADE.y0) / (BLADE.z1 - BLADE.z0);
registerNeonArt('noodle.blade', (pen) => {
  const K = BLADE_ASPECT, ORANGE = '#ff6a24', PALE = '#ffe9cf', GOLD = '#ffc850', RED = '#ff3b30';
  pen.board((g, PX, PY, S, shade) => { g.fillStyle = shade('#1e1a1e'); g.fillRect(0, 0, PX(1), PY(1)); g.strokeStyle = shade('#4a3a34'); g.lineWidth = S * 0.03; g.strokeRect(PX(0.015), PY(0.01), PX(0.97), PY(0.98)); });
  // the frame: a rounded rectangle, so the corners are arcs in both axes
  const r = 0.12, frame = [];
  for (const [cx, cy, a0] of [[0.93 - r, 0.05 + r * K, -90], [0.93 - r, 0.95 - r * K, 0], [0.07 + r, 0.95 - r * K, 90], [0.07 + r, 0.05 + r * K, 180]])
    for (let i = 0; i <= 5; i++) { const a = (a0 + i * 18) * Math.PI / 180; frame.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * K]); }
  pen.tube(frame, { color: ORANGE, w: 0.03, closed: true, id: 'frame' });
  // the bowl, rim at 0.40
  const bowl = [];
  for (let i = 0; i <= 14; i++) { const a = Math.PI * i / 14; bowl.push([0.5 + Math.cos(a) * 0.31, 0.40 + Math.sin(a) * 0.27 * K]); }
  pen.tube(bowl, { color: PALE, w: 0.026, smooth: true, id: 'bowl' });
  pen.tube([[0.17, 0.40], [0.83, 0.40]], { color: PALE, w: 0.026, id: 'rim' });
  pen.tube([[0.26, 0.40 + 0.13 * K], [0.5, 0.40 + 0.165 * K], [0.74, 0.40 + 0.13 * K]], { color: RED, w: 0.026, smooth: true, id: 'band' });
  for (let i = 0; i < 4; i++) { const x = 0.36 + i * 0.075; pen.tube([[x, 0.38], [x + 0.045, 0.32], [x - 0.02, 0.26], [x + 0.05, 0.19]], { color: GOLD, w: 0.02, smooth: true, id: 'n' + i }); }
  pen.tube([[0.28, 0.185], [0.80, 0.115]], { color: ORANGE, w: 0.02, id: 's0' });
  pen.tube([[0.29, 0.215], [0.82, 0.165]], { color: ORANGE, w: 0.02, id: 's1' });
  const FACE = '"Varela Round","Arial Rounded MT Bold",sans-serif';
  pen.text('RAMEN', 0.5, 0.71, { size: 0.115, face: FACE, color: ORANGE, w: 0.022, maxW: 0.72, id: 'w0' });
  pen.text('NOODLES', 0.5, 0.845, { size: 0.105, face: FACE, color: ORANGE, w: 0.022, maxW: 0.74, id: 'w1' });
}, { w: 384, h: Math.round(384 / BLADE_ASPECT) });

// ── THE MATERIALS ────────────────────────────────────────────────────────────────────────────
// `lit` is a material family (MAT_ORDER): the shader gives the colour the sun and the dark.
const L = (lit, ...albedo) => ({ lit, albedo });
const TIMBER = L('timber', 134, 90, 54), TIMBER_MID = L('timber', 92, 62, 42), TIMBER_DK = L('timber', 56, 42, 34);
const IRON = L('struct', 44, 43, 46), STEEL = L('metal', 134, 136, 136), DULL = L('struct', 104, 100, 94), RUST = L('plate', 104, 64, 42);
const RED = L('pump', 142, 34, 26), RED_DK = L('pump', 92, 24, 20), BLACK = L('pump', 30, 27, 30), WHITE = L('pump', 208, 206, 194);
const STONE = L('stone', 112, 94, 78), STONE_DK = L('stone', 84, 70, 60), TERRA = L('stucco', 172, 94, 60), SOIL = L('gravel', 52, 38, 30);
const NAVY = L('bale', 40, 48, 76), CREAM = L('bale', 226, 208, 168), PAD = L('pump', 176, 112, 62), CABLE = L('plain', 24, 24, 26);
const PAVE = [L('concrete', 132, 128, 120), L('concrete', 122, 117, 110), L('concrete', 140, 134, 124), L('concrete', 114, 110, 104)];
// What's on the shelves behind the counter: bottles, tins and crockery.
const SHELF = [[164, 52, 36], [214, 176, 92], [70, 96, 74], [226, 214, 190], [92, 58, 40], [196, 110, 48], [60, 74, 104], [232, 226, 210], [118, 140, 96]];

export const NOODLE_ARMS = {
  noodle_counter(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
    const dn = night ? clamp(night, 0, 1) : 0, YAW = faceYaw(E), BR = pal || 'ty_px_brick';
    const z_ = (z) => (z + KERB) * U;
    const K = dressKit(ctx, cam, W3, seed, alpha, true);
    // A colour that holds whatever the light: a lamp, or something a lamp is on. By day and after dark.
    const glow = (day, lit) => ({ fill: rgb(day.map((v, i) => v + (lit[i] - v) * dn)), trim: 0 });

    // ══ THE MASS ══ what you can hit, and what stands in for the place far off
    let k = 0;
    const mass = (x0, x1, y0, y1, z0, z1, p, roof = true) => {
      const s = seed + k++;
      if (MESH_SINK && !SHAPE_SINK) return;
      const [x, y] = F((x0 + x1) / 2 * U, (y0 + y1) / 2 * U);
      draw3DBoxAt(ctx, cam, x, y, (x1 - x0) / 2 * U, z_(z0), z_(z1), p, s, night, alpha, roof, YAW, (y1 - y0) / 2 * U);
    };
    const massDrum = (cx, cy, z0, z1, r0, r1, p) => {
      if (MESH_SINK && !SHAPE_SINK) return;
      const [x, y] = F(cx * U, cy * U);
      drawFacetDrum(ctx, cam, x, y, z_(z0), z_(z1), r0 * U, r1 * U, 10, alpha, () => 'rgb(70,66,62)', 'rgb(60,56,52)', p);
    };
    mass(-X, X, YB, YF, GROUND, ROOF, BR);                                                   // the two floors over the shop
    mass(-X, X, YB, HATCH.y, -KERB, GROUND, BR, false);                                      // the shop behind the counter
    mass(-X, REC.x0, REC.y, YF, -KERB, GROUND, 'ty_dw_rust', false);                         // the steel bay
    mass(REC.x1, HATCH.x0, REC.y, YF, -KERB, GROUND, 'ty_dw_timber', false);                 // the post by the door
    mass(HATCH.x1, X, REC.y, YF, -KERB, GROUND, 'ty_dw_timber', false);                      // and the one at the corner
    mass(HATCH.x0, HATCH.x1, HATCH.y, YF, -KERB, HATCH.z0, 'ty_dw_timber');                  // under the counter
    mass(HATCH.x0 - 0.2, HATCH.x1 + 0.2, YF, 6.12, HATCH.z0, 1.10, 'ty_dw_timber');          // the bar top
    mass(-AWN.x, AWN.x, YF, AWN.y1, AWN.z1 - AWN.drop, FASC.z0, 'ty_dw_rust');               // the awning
    mass(-FASC.x, FASC.x, YF, FASC.y, FASC.z0, FASC.z1, 'ty_dw_slate');                      // the fascia
    mass(-X - 0.1, X + 0.1, YF - 0.3, YF + 0.35, ROOF, PARA, BR);                            // the cornice and the parapet, four sides
    mass(-X - 0.1, X + 0.1, YB - 0.1, YB + 0.25, ROOF, PARA - 0.3, BR);
    for (const s of [-1, 1]) mass(s < 0 ? -X - 0.1 : X - 0.25, s < 0 ? -X + 0.25 : X + 0.1, YB + 0.25, YF - 0.3, ROOF, PARA - 0.3, BR);
    for (const s of [-1, 1]) mass(s < 0 ? -7.84 : 0, s < 0 ? 0 : 7.84, YF, 8.9, -KERB, 0, 'ty_hc_conc');   // the forecourt
    mass(BLADE.x - BLADE.t, BLADE.x + BLADE.t, YF, BLADE.y1, BLADE.z0, BLADE.z1, 'ty_dw_slate');
    for (const z of [5.75, 8.65]) mass(-6.5, -2.9, YF, 6.6, z - 0.08, z, 'ty_pier_steel');   // the fire escape's landings
    mass(3.0, 5.4, 2.7, 5.1, ROOF, 12.3, 'ty_pier_steel');                                   // the tank's stand
    massDrum(-3.9, 4.5, ROOF, 14.0, 0.22, 0.22, 'ty_pier_steel');                            // the kitchen's flue
    mass(-5.6, -3.2, -5.4, -2.8, ROOF, 13.5, BR);                                            // the head of the stair
    mass(X, 8.2, -4.2, -3.5, 2.5, 12.7, 'ty_pier_steel');                                    // the extract duct up the lane side
    mass(X + 0.1, 8.75, -2.9, -0.7, -KERB, 1.0, 'ty_dw_slate');                              // the bins
    // The water tank is drawn as mass in both: it's the highest thing on the place, and scripts/shapes/glmesh.mjs holds
    // the picture's top to the one collision reads.
    {
      const [x, y] = F(4.2 * U, 3.9 * U);
      drawFacetDrum(ctx, cam, x, y, z_(12.3), z_(14.2), 1.12 * U, 1.08 * U, 16, alpha, (q) => rgb([104, 84, 64].map((v) => v * (0.55 + 0.6 * q.nl) * (1 - 0.6 * dn))), rgb([70, 62, 54].map((v) => v * (1 - 0.6 * dn))), 'ty_dw_timber');
    }
    if (SHAPE_SINK) return;

    // ══ THE TOOLS ══ metres in, faces out
    const P = (p) => [p[0] * U, p[1] * U, z_(p[2])];
    const put = (pts, out, mt) => K.put(pts.map(P), out, mt);
    // A big flat sheet, with no chamfer round it: a paving flag with one looked like a cushion. ⚠ Big ones only: a
    // face with its own normals is kept in the far copy of the building (gl/world.js farFaces), whatever its size.
    const sheet = (pts, out, mt) => {
      const at = MESH_SINK ? MESH_SINK.length : 0;
      put(pts, out, mt);
      if (MESH_SINK && MESH_SINK.length > at) { const q = MESH_SINK[at]; q.vn = q.p.map(() => q.n); }
    };
    const box = (x0, x1, y0, y1, z0, z1, mt, sides) => K.box(x0 * U, x1 * U, y0 * U, y1 * U, z_(z0), z_(z1), mt, sides);
    const wall = (nx, ny, at) => {
      const w = K.wall(nx, ny, at * U);
      return {
        lay: (t0, t1, z0, z1, p, d = 0, pt) => w.lay(t0 * U, t1 * U, z_(z0), z_(z1), p, d * U, pt),
        round: (t0, t1, z0, z1, p, holes) => w.layRound(t0 * U, t1 * U, z_(z0), z_(z1), p, holes.map((o) => ({ t0: o.t0 * U, t1: o.t1 * U, z: o.z.map((q) => q.map(z_)) }))),
        rect: (t0, t1, z0, z1, mt, d = 0) => w.rect(t0 * U, t1 * U, z_(z0), z_(z1), mt, d * U),
        bar: (t0, t1, z0, z1, d0, d1, mt, sides) => w.bar(t0 * U, t1 * U, z_(z0), z_(z1), d0 * U, d1 * U, mt, sides),
        glazed: (t0, t1, z0, z1, o) => w.glazed(t0 * U, t1 * U, z_(z0), z_(z1), { depth: 0.16 * U, w: 0.06 * U, edge: 0.13 * U, ...o }),
      };
    };
    // A bar of `n` sides from a to b.
    const rod = (a, b, r, mt, n = 3) => {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, e = d.map((v) => v / l);
      const up = Math.abs(e[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      let s = [e[1] * up[2] - e[2] * up[1], e[2] * up[0] - e[0] * up[2], e[0] * up[1] - e[1] * up[0]];
      const sl = Math.hypot(...s); s = s.map((v) => v / sl);
      const t = [e[1] * s[2] - e[2] * s[1], e[2] * s[0] - e[0] * s[2], e[0] * s[1] - e[1] * s[0]];
      const at = (g) => [0, 1, 2].map((i) => s[i] * Math.cos(g) + t[i] * Math.sin(g));
      for (let i = 0; i < n; i++) {
        const g0 = i / n * 6.2832, g1 = (i + 1) / n * 6.2832, p = at(g0), q = at(g1), o = at((g0 + g1) / 2);
        const c = (v, w) => [v[0] + w[0] * r, v[1] + w[1] * r, v[2] + w[2] * r];
        put([c(a, p), c(b, p), c(b, q), c(a, q)], o, mt);
      }
    };
    // Wire too thin to have a side: one flat strip a length, facing the street.
    const strip = (pts, r, mt) => { for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]], dx2 = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx2, dz) || 1, u = -dz / l * r, v = dx2 / l * r;
      put([[a[0] + u, a[1], a[2] + v], [b[0] + u, b[1], b[2] + v], [b[0] - u, b[1], b[2] - v], [a[0] - u, a[1], a[2] - v]], [0, 1, 0], mt);
    } };
    const run = (pts, r, mt, n) => { for (let i = 0; i + 1 < pts.length; i++) rod(pts[i], pts[i + 1], r, mt, n); };
    // A cable from a to b that hangs `sag` below the straight line.
    const slack = (a, b, sag, n = 6) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - sag * 4 * t * (1 - t)]; });
    // Something turned: `r0` at the foot, `r1` at the head, with a lid of `cap`. Twelve sides or more is shaded round,
    // for the tank and the bin; the rest is small enough that its facets don't show, and drops out of the far copy.
    const drum = (cx, cy, z0, z1, r0, r1, n, mt, cap) => {
      for (let i = 0; i < n; i++) {
        const g0 = i / n * 6.2832, g1 = (i + 1) / n * 6.2832, a = [Math.cos(g0), Math.sin(g0)], b = [Math.cos(g1), Math.sin(g1)], c = (g0 + g1) / 2;
        const pts = [[cx + a[0] * r1, cy + a[1] * r1, z1], [cx + b[0] * r1, cy + b[1] * r1, z1], [cx + b[0] * r0, cy + b[1] * r0, z0], [cx + a[0] * r0, cy + a[1] * r0, z0]];
        const tilt = (r0 - r1) / Math.max(0.001, z1 - z0);
        if (mt.lit && n > 11) K.bent(pts.map(P), [Math.cos(c), Math.sin(c), tilt], mt, [[...a, tilt], [...b, tilt], [...b, tilt], [...a, tilt]]);
        else put(pts, [Math.cos(c), Math.sin(c), tilt], mt);
      }
      if (cap) put(Array.from({ length: n }, (_, i) => { const g = i / n * 6.2832; return [cx + Math.cos(g) * r1, cy + Math.sin(g) * r1, z1]; }), [0, 0, 1], cap);
    };
    // Artwork on a flat face, its corners top left, top right, bottom right, bottom left as you read it.
    // ⚠ THE PULL IS A HAIR. The sign painter's own is most of a metre, and a crate stood in front of the wall
    //    would have the wall's artwork on it.
    const stick = (tex, q) => { if (tex) emitSurfaceTextAt(ctx, cam, q.map((p) => W3(...P(p))), tex, alpha, 0.002, 0.0012); };
    // Leaves take the light like anything else out here: the kit's own colour is for a glasshouse.
    const leaf = (pts, day) => {
      let nx = 0, ny = 0, nz = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
      }
      const s = ny * 0.5 + nz * 0.9 < 0 ? -1 : 1;
      put(pts, [nx * s, ny * s, nz * s], { lit: 'plain', albedo: day.map((v) => Math.min(255, v * 1.12)) });
    };
    // A bushy plant: a clump with leaves standing out of it all round.
    const bush = (cx, cy, z, R, s, n = 11) => {
      leafMass(leaf, cx, cy, z + R * 0.42, R * 0.62, R * 0.55, s);
      for (let i = 0; i < n; i++) {
        const a = i * 2.3999 + rnd(s, i), el = 0.15 + rnd(s, 40 + i) * 1.0, l = R * (0.85 + rnd(s, 80 + i) * 0.35), w = R * 0.17;
        const d = [Math.cos(a) * Math.cos(el), Math.sin(a) * Math.cos(el), Math.sin(el)], sd = [-Math.sin(a) * w, Math.cos(a) * w, 0];
        const o = [cx, cy, z + R * 0.22], at = (t, k2) => [o[0] + d[0] * l * t + sd[0] * k2, o[1] + d[1] * l * t + sd[1] * k2, o[2] + d[2] * l * t - R * 0.28 * t * t];
        const g = 0.8 + rnd(s, 120 + i) * 0.4;
        leaf([at(0.2, 0), at(0.62, 1), at(1, 0), at(0.62, -1)], [70 * g, 128 * g, 56 * g]);
      }
    };
    // Ivy hanging from a point: a stem with leaves either side of it, standing a little off the wall.
    const trail = (x, y, z, len, s) => {
      const n = Math.max(3, Math.round(len / 0.13));
      let px = x, pz = z;
      for (let i = 1; i <= n; i++) {
        const nx = x + Math.sin(i * 0.9 + s) * 0.05 + (rnd(s, i) - 0.5) * 0.05, nz = z - len * i / n, sd = i % 2 ? 1 : -1, R = 0.125 * (1.15 - 0.5 * i / n);
        put([[px - 0.008, y, pz], [px + 0.008, y, pz], [nx + 0.008, y, nz], [nx - 0.008, y, nz]], [0, 1, 0], L('plain', 66, 82, 42));
        const cx = nx + sd * R * 0.75, c = 0.8 + rnd(s, 60 + i) * 0.45;
        leaf([[nx, y + 0.01, nz + R * 0.3], [cx, y + 0.05, nz + R * 0.75], [cx + sd * R * 0.75, y + 0.02, nz - R * 0.35], [cx - sd * R * 0.1, y + 0.03, nz - R * 0.7]], [64 * c, 124 * c, 52 * c]);
        px = nx; pz = nz;
      }
    };
    const pot = (cx, cy, z, r, hh, mt = TERRA) => { drum(cx, cy, z, z + hh, r * 0.72, r, 8, mt, SOIL); drum(cx, cy, z + hh * 0.82, z + hh, r * 1.1, r * 1.1, 8, mt); };

    // ══ THE SHELL ══
    const f = wall(0, 1, YF), e = wall(1, 0, X), w = wall(-1, 0, X), b = wall(0, -1, -YB);
    const BAR = L('struct', 58, 56, 58);
    // A window's lights: they reflect the sky by day, and after dark about half the rooms are in.
    const rooms = (s) => (i, j) => { const on = rnd(seed, s) < 0.5; return { lit: 'tile', fill: rgb([54, 68, 76].map((v, c) => v + ((on ? [255, 208, 142] : [26, 30, 36])[c] * (1 - 0.06 * ((i + j) % 2)) - v) * dn)) }; };
    const LV = [[6.15, 7.6], [9.0, 10.4]];                                   // the two floors' windows, foot and head
    const DOORS = [[5.8, 7.75], [8.7, 10.6]];                                // and the ones onto the fire escape
    f.round(-X, X, GROUND, 10.92, BR, [{ t0: -6.2, t1: -5.2, z: LV }, { t0: -4.4, t1: -3.4, z: DOORS }, { t0: 2.4, t1: 6.8, z: LV }]);
    LV.forEach(([a, c], i) => {
      f.glazed(-6.2, -5.2, a, c, { glass: rooms(10 + i), cols: 1, rows: 2, bar: BAR, stone: STONE_DK });
      f.glazed(-4.4, -3.4, ...DOORS[i], { glass: rooms(12 + i), cols: 1, rows: 3, bar: BAR, stone: STONE_DK, sill: false });
      f.glazed(2.4, 6.8, a, c, { glass: rooms(14 + i), cols: 3, rows: i ? 2 : 1, bar: BAR, stone: STONE_DK });
    });
    // The lane side: an old painted bowl toward the street, two windows a floor behind it, and the yard's steel door.
    e.round(-YF, -YB, -KERB, ROOF, BR, [{ t0: 1.0, t1: 2.3, z: LV }, { t0: 5.2, t1: 6.5, z: LV }]);
    w.round(YB, YF, -KERB, ROOF, BR, [{ t0: -5.4, t1: -4.1, z: LV }, { t0: 0.6, t1: 1.9, z: LV }]);
    b.round(-X, X, -KERB, ROOF, BR, [{ t0: -5.8, t1: -4.3, z: LV }, { t0: -0.8, t1: 0.7, z: LV }, { t0: 4.2, t1: 5.7, z: LV }]);
    LV.forEach(([a, c], i) => {
      const o = (s) => ({ glass: rooms(s + i), cols: 2, rows: 2, bar: BAR, stone: STONE_DK });
      e.glazed(1.0, 2.3, a, c, o(20)); e.glazed(5.2, 6.5, a, c, o(22));
      w.glazed(-5.4, -4.1, a, c, o(24)); w.glazed(0.6, 1.9, a, c, o(26));
      b.glazed(-5.8, -4.3, a, c, o(28)); b.glazed(-0.8, 0.7, a, c, o(30)); b.glazed(4.2, 5.7, a, c, o(32));
    });
    for (const [q, t0, t1] of [[e, -YF, -YB], [w, YB, YF], [b, -X, X]]) {
      q.bar(t0, t1, -KERB, 0.35, 0, 0.05, STONE_DK, 't');                                     // a plinth, a course at each floor and a cap
      q.bar(t0, t1, GROUND, GROUND + 0.18, 0, 0.06, STONE_DK, 'tb');
      q.bar(t0, t1, ROOF - 0.05, ROOF + 0.12, 0, 0.1, STONE, 'tb');
      q.lay(t0, t1, ROOF + 0.12, PARA - 0.36, BR, 0, 0.17);
      q.bar(t0, t1, PARA - 0.36, PARA - 0.3, -0.25, 0.05, STONE, 'tb');
    }
    // The cornice: a corbel, a row of dentils and a slab, with the parapet standing on it.
    f.bar(-X, X, 10.92, 11.04, 0, 0.1, STONE_DK, 'tb');
    f.rect(-X, X, 11.04, 11.24, STONE_DK, 0.02);
    for (let i = 0; i < 34; i++) { const x = -X + 0.12 + i * 0.4538; f.bar(x, x + 0.22, 11.05, 11.24, 0.02, 0.2, STONE, 'lrb'); }
    f.bar(-X - 0.1, X + 0.1, 11.24, 11.4, 0, 0.35, STONE, 'lrtb');
    f.lay(-X, X, 11.4, PARA - 0.07, BR, 0);
    f.bar(-X - 0.05, X + 0.05, PARA - 0.07, PARA, -0.3, 0.07, STONE, 'lrtb');
    K.top(-X * U, X * U, YB * U, YF * U, z_(ROOF + 0.01), BR);
    for (const [nx, ny, at, t0, t1, z] of [[0, -1, -(YF - 0.3), -X, X, PARA - 0.07], [0, 1, YB + 0.25, -X, X, PARA - 0.36], [-1, 0, -(X - 0.25), YB, YF, PARA - 0.36], [1, 0, -(X - 0.25), -YF, -YB, PARA - 0.36]]) wall(nx, ny, at).lay(t0, t1, ROOF, z, BR, 0, 0.3);

    // ══ THE FORECOURT ══ concrete flags, laid in three broken rows, each its own shade
    box(-PLOT, PLOT, YF - 1.4, PLOT, -KERB, -0.02, L('concrete', 70, 68, 64), 'nwet');
    for (let r = 0; r < 3; r++) for (let i = -1; i < 13; i++) {
      const x0 = -PLOT + (i + (r % 2) * 0.5) * 1.373, y0 = YF + r * 1.14;
      const a = Math.max(-PLOT, x0) + 0.012, c = Math.min(PLOT, x0 + 1.373) - 0.012;
      if (c - a > 0.05) sheet([[a, y0 + 0.012, 0], [c, y0 + 0.012, 0], [c, y0 + 1.128, 0], [a, y0 + 1.128, 0]], [0, 0, 1], PAVE[Math.floor(rnd(77, i * 3 + r) * 4)]);
    }
    sheet([[REC.x0, REC.y, 0], [REC.x1, REC.y, 0], [REC.x1, YF, 0], [REC.x0, YF, 0]], [0, 0, 1], PAVE[3]);

    // ══ THE STEEL BAY AND THE DOOR ══
    f.rect(-X, REC.x0, 0, GROUND, RUST);
    f.bar(-X, REC.x0, 0, 0.14, 0, 0.05, IRON, 'tr');
    f.bar(REC.x0 - 0.09, REC.x0, 0.14, GROUND, 0, 0.05, RUST, 'lr');
    f.bar(-X, -X + 0.09, 0.14, GROUND, 0, 0.05, RUST, 'lr');
    const side = [[REC.x0, YF, GROUND], [REC.x0, REC.y, GROUND], [REC.x0, REC.y, 0], [REC.x0, YF, 0]];
    put(side, [1, 0, 0], RUST);
    put([[REC.x1, REC.y, GROUND], [REC.x1, YF, GROUND], [REC.x1, YF, 0], [REC.x1, REC.y, 0]], [-1, 0, 0], TIMBER_DK);
    put([[REC.x0, REC.y, REC.z], [REC.x1, REC.y, REC.z], [REC.x1, YF, REC.z], [REC.x0, YF, REC.z]], [0, 0, -1], TIMBER_DK);
    wall(0, 1, REC.y).rect(REC.x0, REC.x1, 0, REC.z, TIMBER_DK);
    f.bar(REC.x0, REC.x1, REC.z, GROUND, 0, 0.03, TIMBER_DK, 'b');
    if (frontVis) stick(bakeWallArt('noodle.patina', 'front'), [[-X + 0.09, YF + 0.02, GROUND], [REC.x0 - 0.09, YF + 0.02, GROUND], [REC.x0 - 0.09, YF + 0.02, 0.14], [-X + 0.09, YF + 0.02, 0.14]]);
    stick(bakeWallArt('noodle.patina', 'side'), side.map((p) => [p[0] + 0.02, p[1], p[2]]));
    drawEntrance(ctx, cam, F, W3, E, seed, night, alpha, {
      x: (REC.x0 + REC.x1) / 2 * U, y: (REC.y + 0.02) * U, w: 0.5 * U, z0: z_(0), top: z_(2.25), leaves: 1, frameW: 0.07 * U, depth: 0.05 * U,
      frame: [52, 48, 48], lobby: { day: [74, 58, 42], night: [255, 196, 122] }, lamp: '255,206,140', mat: true, step: false, frontVis });

    // ══ THE COUNTER ══
    // The timber round it: the post with the notes on, the one at the corner, the beam over, the boards under.
    const plank = (x0, x1, z0, z1, n, mt) => { const s = (x1 - x0) / n; for (let i = 0; i < n; i++) f.rect(x0 + i * s + 0.008, x0 + (i + 1) * s - 0.008, z0, z1, { ...mt, albedo: mt.albedo.map((v) => v * (0.86 + 0.28 * rnd(31, i + n))) }, 0.015); };
    f.rect(REC.x1, HATCH.x0, 0, GROUND, TIMBER_DK); plank(REC.x1, HATCH.x0, 0.12, GROUND, 5, TIMBER_MID);
    f.rect(HATCH.x1, X, 0, GROUND, TIMBER_DK); plank(HATCH.x1, X, 0.12, GROUND, 3, TIMBER_MID);
    f.rect(HATCH.x0, HATCH.x1, 0, HATCH.z0, TIMBER_DK); plank(HATCH.x0, HATCH.x1, 0.16, HATCH.z0, 34, TIMBER_DK);
    f.bar(REC.x1, X, 0, 0.14, 0, 0.04, IRON, 'lrt');
    f.bar(HATCH.x0, HATCH.x1, HATCH.z1, GROUND, 0, 0.05, TIMBER_MID, 'b');
    box(HATCH.x0 - 0.2, HATCH.x1 + 0.2, YF, 6.12, 1.02, 1.1, TIMBER, 'nwetb');
    box(HATCH.x0 - 0.2, HATCH.x1 + 0.2, 6.02, 6.1, 0.92, 1.02, TIMBER_MID, 'nsweb');
    for (let i = 0; i < 6; i++) { const x = HATCH.x0 + 0.3 + i * 1.76; put([[x, YF, 0.62], [x, 6.0, 1.0], [x, YF, 1.0]], [1, 0, 0], IRON); rod([x, YF + 0.02, 0.62], [x, 5.98, 1.0], 0.02, IRON); }
    if (frontVis) stick(bakeWallArt('noodle.papers'), [[REC.x1 + 0.1, YF + 0.05, 2.5], [HATCH.x0 - 0.1, YF + 0.05, 2.5], [HATCH.x0 - 0.1, YF + 0.05, 1.12], [REC.x1 + 0.1, YF + 0.05, 1.12]]);

    // The kitchen, lamp-lit at every hour. ⚠ Its faces hold their colour: it's a lit room in a wall, and a
    // surface lit from the street would leave it black by day.
    {
      const { x0, x1, y, z0, z1 } = HATCH, kw = wall(0, 1, y), sd = [[96, 74, 54], [214, 160, 104]];
      sheet([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0], glow([138, 106, 74], [246, 198, 134]));
      kw.rect(x0, x1, z0, 1.24, glow([98, 98, 96], [196, 176, 146]), 0.42);                     // the steel bench along the back
      put([[x0, y, 1.24], [x1, y, 1.24], [x1, y + 0.42, 1.24], [x0, y + 0.42, 1.24]], [0, 0, 1], glow([150, 148, 142], [240, 214, 174]));
      put([[x0, y, z1], [x1, y, z1], [x1, YF, z1], [x0, YF, z1]], [0, 0, -1], glow([72, 56, 44], [176, 128, 84]));
      put([[x0, y, z0], [x1, y, z0], [x1, YF, z0], [x0, YF, z0]], [0, 0, 1], glow([64, 50, 40], [150, 110, 74]));
      put([[x0, y, z1], [x0, YF, z1], [x0, YF, z0], [x0, y, z0]], [1, 0, 0], glow(...sd));
      put([[x1, y, z1], [x1, YF, z1], [x1, YF, z0], [x1, y, z0]], [-1, 0, 0], glow(...sd));
      // Two shelves of bottles, tins and bowls, and two pots on the bench under them.
      const block = (a, c, y0, y1, u, v, col) => {
        const g = (q) => glow(col.map((n) => n * 0.68 * q), col.map((n) => Math.min(255, n * 1.1 * q)));
        put([[a, y1, v], [c, y1, v], [c, y1, u], [a, y1, u]], [0, 1, 0], g(1)); put([[a, y0, v], [c, y0, v], [c, y1, v], [a, y1, v]], [0, 0, 1], g(1.12));
        put([[c, y1, v], [c, y0, v], [c, y0, u], [c, y1, u]], [1, 0, 0], g(0.72));
      };
      [1.62, 2.06].forEach((z, r) => {
        block(x0, x1, y, y + 0.26, z - 0.04, z, [116, 78, 48]);
        let x = x0 + 0.12;
        for (let i = 0; x < x1 - 0.2; i++) {
          const q = rnd(51 + r, i), bw = q < 0.3 ? 0.21 : 0.105, bh = q < 0.3 ? 0.13 : 0.17 + rnd(53 + r, i) * 0.13, c = SHELF[Math.floor(rnd(55 + r, i) * SHELF.length)];
          if (rnd(57 + r, i) > 0.14) { block(x, x + bw, y + 0.07, y + 0.07 + Math.min(bw, 0.12), z, z + bh, c); if (bw < 0.12 && bh > 0.25) block(x + 0.034, x + 0.071, y + 0.1, y + 0.13, z + bh, z + bh + 0.07, c.map((v) => v * 0.8)); }
          x += bw + 0.06;
        }
      });
      for (const [px, r] of [[0.2, 0.22], [0.75, 0.17], [4.9, 0.24]]) { const c = [[128, 126, 122], [226, 200, 162]]; drum(px, y + 0.24, 1.24, 1.24 + r * 1.35, r, r, 10, glow(...c), glow([88, 62, 40], [196, 140, 84])); }
      // The posts that split the opening, and three round lamps hung behind the curtains.
      for (const x of [0.93, 4.07]) box(x - 0.06, x + 0.06, YF - 0.16, YF - 0.02, z0 + 0.1, z1, TIMBER_MID, 'nwe');
      const lamp = { fill: 'rgb(255,234,186)', trim: 0 };
      for (const x of [-0.64, 2.5, 5.64]) {
        rod([x, 4.86, z1], [x, 4.86, 1.98], 0.012, CABLE);
        for (let j = 0; j < 4; j++) { const a = -1.5708 + j * 0.7854, c = a + 0.7854; drum(x, 4.86, 1.86 + Math.sin(a) * 0.15, 1.86 + Math.sin(c) * 0.15, Math.cos(a) * 0.15, Math.cos(c) * 0.15, 8, lamp); }
        const [gx, gy] = F(x * U, 5.3 * U);
        glowPool(ctx, cam, gx, gy, z_(1.8), '255,206,132', 16, alpha * (0.10 + 0.34 * dn));
      }
    }

    // The curtains: three cloths to a bay, navy, cream, navy, with a bit of a wave in them.
    rod([HATCH.x0, YF - 0.06, 2.72], [HATCH.x1, YF - 0.06, 2.72], 0.02, TIMBER_MID, 4);
    [[-0.64, NAVY, 'navy'], [2.5, CREAM, 'cream'], [5.64, NAVY, 'navy']].forEach(([cx, cloth, art], gi) => {
      const W = 2.66, pw = W / 3, y = YF - 0.05, z1 = 2.74, z0 = 1.98;
      const at = (x, z) => [x, y + Math.sin(x * 6.4 + gi) * 0.035 * (z1 - z) / (z1 - z0), z];
      for (let p = 0; p < 3; p++) for (let i = 0; i < 4; i++) {
        const x0 = cx - W / 2 + p * pw + 0.02 + (pw - 0.04) * i / 4, x1 = x0 + (pw - 0.04) / 4, hem = z0 + 0.03 * Math.sin(p * 2 + gi);
        put([at(x0, z1), at(x1, z1), at(x1, hem), at(x0, hem)], [0, 1, 0], cloth);
      }
      if (frontVis) stick(bakeWallArt('noodle.noren', art), [[cx - W / 2, y + 0.045, z1], [cx + W / 2, y + 0.045, z1], [cx + W / 2, y + 0.045, z0 + 0.03], [cx - W / 2, y + 0.045, z0 + 0.03]]);
    });

    // Nine stools, the number the counter indoors has worn patches for.
    const seat = (i) => HATCH.x0 + 0.68 + i * 1.02;
    for (let i = 0; i < SIDE_SEATS; i++) {
      const x = seat(i) + (rnd(61, i) - 0.5) * 0.12, y = 6.62 + (rnd(62, i) - 0.5) * 0.12;
      drum(x, y, 0, 0.035, 0.21, 0.19, 8, IRON, IRON);
      drum(x, y, 0.035, 0.66, 0.035, 0.03, 5, DULL);
      const ring = Array.from({ length: 8 }, (_, j) => { const g = j / 7 * 6.2832; return [x + Math.cos(g) * 0.155, y + Math.sin(g) * 0.155, 0.27]; });
      run(ring, 0.011, DULL);
      for (const g of [0.4, 2.5, 4.6]) put([[x, y - 0.01, 0.275], [x, y + 0.01, 0.275], [x + Math.cos(g) * 0.155, y + Math.sin(g) * 0.155, 0.275]], [0, 0, 1], DULL);
      drum(x, y, 0.66, 0.70, 0.12, 0.19, 7, TIMBER_DK);
      drum(x, y, 0.70, 0.78, 0.2, 0.185, 10, PAD, PAD);
    }

    // What's on the counter: five bowls with steam coming off them, chopsticks, bottles, a card between.
    const china = L('tile', 224, 218, 204), china2 = L('tile', 70, 88, 128), broth = L('tile', 206, 132, 62);
    for (const [i, c] of [[0, china], [2, china], [4, china2], [6, china], [8, china2]]) {
      const x = seat(i) + 0.05, y = 5.88;
      drum(x, y, 1.1, 1.125, 0.05, 0.05, 8, c); drum(x, y, 1.125, 1.215, 0.055, 0.125, 9, c, broth);
      strip([[x - 0.13, y + 0.02, 1.225], [x + 0.17, y - 0.03, 1.245]], 0.007, TIMBER); strip([[x - 0.12, y + 0.05, 1.23], [x + 0.17, y + 0.01, 1.262]], 0.007, TIMBER);
      put([[x - 0.05, y - 0.05, 1.219], [x, y - 0.06, 1.219], [x + 0.01, y, 1.219], [x - 0.04, y + 0.01, 1.219]], [0, 0, 1], L('tile', 244, 214, 120));
      if (frontVis) stick(bakeWallArt('noodle.steam'), [[x - 0.17, y, 1.74], [x + 0.17, y, 1.74], [x + 0.17, y, 1.22], [x - 0.17, y, 1.22]]);
    }
    for (const x of [-1.05, 1.0, 3.05, 5.1, 6.9]) {
      const y = 5.72;
      drum(x, y, 1.1, 1.22, 0.045, 0.05, 7, TIMBER_MID, TIMBER_DK);
      for (let j = 0; j < 4; j++) { const g = j * 1.7 + x; strip([[x, y, 1.18], [x + Math.cos(g) * 0.05, y + Math.sin(g) * 0.04, 1.36]], 0.006, TIMBER); }
      for (const [ox, c, bh] of [[0.17, [176, 38, 28], 0.17], [0.27, [44, 28, 22], 0.14]]) { drum(x + ox, y, 1.1, 1.1 + bh, 0.032, 0.03, 6, L('tile', ...c)); drum(x + ox, y, 1.1 + bh, 1.1 + bh + 0.05, 0.03, 0.01, 6, L('pump', ...(bh > 0.15 ? [66, 132, 62] : [176, 38, 28]))); }
      const cx = x + 0.48;
      box(cx - 0.085, cx + 0.085, y - 0.01, y + 0.01, 1.1, 1.32, TIMBER_MID, 'nswet');
      if (frontVis) stick(bakeWallArt('noodle.menu'), [[cx - 0.08, y + 0.016, 1.315], [cx + 0.08, y + 0.016, 1.315], [cx + 0.08, y + 0.016, 1.105], [cx - 0.08, y + 0.016, 1.105]]);
    }

    // ══ THE AWNING ══ red sheet from under the fascia out over the stools, ribbed, with a lip
    {
      const { x, y0, y1, z0, z1, drop } = AWN, n = 16, rib = (y) => z0 + (z1 - z0) * (y - y0) / (y1 - y0);
      for (let i = 0; i < n; i++) {
        const a = -x + 2 * x * i / n, c = a + 2 * x / n, t = { ...RED, albedo: RED.albedo.map((v) => v * (0.92 + 0.16 * rnd(71, i))) };
        sheet([[a, y0, z0], [c, y0, z0], [c, y1, z1], [a, y1, z1]], [0, 0.22, 1], t);
        put([[a, y1, z1], [c, y1, z1], [c, y1, z1 - drop], [a, y1, z1 - drop]], [0, 1, 0], t);
        sheet([[a, y0, z0 - 0.05], [c, y0, z0 - 0.05], [c, y1, z1 - 0.05], [a, y1, z1 - 0.05]], [0, -0.22, -1], RED_DK);
        if (i) box(a - 0.02, a + 0.02, y1 - 0.02, y1 + 0.02, z1 - drop, z1 + 0.03, RED_DK, 'nwet');
        if (i) put([[a - 0.02, y0, z0 + 0.03], [a + 0.02, y0, z0 + 0.03], [a + 0.02, y1, z1 + 0.03], [a - 0.02, y1, z1 + 0.03]], [0, 0.22, 1], RED_DK);
      }
      put([[-x, y1 - 0.03, z1], [x, y1 - 0.03, z1], [x, y1 - 0.03, z1 - drop], [-x, y1 - 0.03, z1 - drop]], [0, -1, 0], RED_DK);
      for (const s of [-1, 1]) put([[s * x, y0, z0], [s * x, y1, z1], [s * x, y1, z1 - drop], [s * x, y0, z0 - 0.3]], [s, 0, 0], RED_DK);
      for (const s of [-1, 1]) put([[s * (x - 0.03), y0, z0], [s * (x - 0.03), y1, z1], [s * (x - 0.03), y1, z1 - drop], [s * (x - 0.03), y0, z0 - 0.3]], [-s, 0, 0], RED_DK);
      for (const bx of [-7.6, REC.x0 + 0.05, HATCH.x0 - 0.15, 0.93, 4.07, 7.45]) {              // the steel it hangs on
        rod([bx, YF, 2.86], [bx, 7.2, rib(7.2) - 0.08], 0.025, IRON, 4); rod([bx, YF, z0 - 0.1], [bx, y1 - 0.05, z1 - 0.08], 0.025, IRON, 4);
      }
    }

    // ══ THE LANTERNS AND THE BULBS ══ strung along the lip on one slack cable
    {
      const y = 7.75, hooks = 8, pitch = 15.2 / hooks, hz = 2.88;   // in front of the red face; nothing on it hangs under 2 m
      const cz = (x) => { const t = ((x + 7.6) / pitch) % 1; return hz - 0.13 * 4 * t * (1 - t); };
      strip(Array.from({ length: hooks * 4 + 1 }, (_, i) => { const x = -7.6 + 15.2 * i / (hooks * 4); return [x, y, i % 4 ? cz(x) : hz]; }), 0.013, CABLE);
      for (let i = 0; i <= hooks; i++) box(-7.6 + pitch * i - 0.015, -7.6 + pitch * i + 0.015, AWN.y1, y + 0.01, hz - 0.015, hz + 0.015, IRON, 'nweb');   // the hooks
      const paper = (z) => glow([226 - z * 26, 62 + z * 30, 34 + z * 10], [255, 104 + z * 60, 52 + z * 26]);
      for (const x of [-7.0, -2.7, 2.5, 7.0]) {
        const top = cz(x) - 0.04, H = 0.47, R = 0.225;
        strip([[x, y, cz(x)], [x, y, top]], 0.009, CABLE);
        const N = 6, prof = (j) => 0.42 + 0.58 * Math.sin(Math.PI * (0.12 + 0.76 * j / N));
        for (let j = 0; j < N; j++) drum(x, y, top - 0.05 - H * (j + 1) / N, top - 0.05 - H * j / N, R * prof(j + 1), R * prof(j), 9, paper(1 - Math.abs(j - 2.5) / 2.5));
        for (let j = 1; j < N; j++) { const r = R * prof(j) * 1.02, z = top - 0.05 - H * j / N; strip(Array.from({ length: 6 }, (_, i) => { const g = Math.PI * i / 5; return [x + Math.cos(g) * r, y + Math.sin(g) * r + 0.004, z]; }), 0.008, glow([150, 34, 22], [206, 58, 30])); }
        drum(x, y, top - 0.06, top, R * 0.5, R * 0.42, 8, BLACK, BLACK); drum(x, y, top - 0.10 - H, top - 0.04 - H, R * 0.4, R * 0.5, 8, BLACK);
        for (let j = 0; j < 3; j++) strip([[x + (j - 1) * 0.02, y, top - 0.10 - H], [x + (j - 1) * 0.03, y, top - 0.22 - H]], 0.007, L('bale', 176, 40, 30));
        const [gx, gy] = F(x * U, y * U);
        glowPool(ctx, cam, gx, gy, z_(top - 0.33), '255,92,48', 15, alpha * (0.12 + 0.42 * dn));
      }
      const amber = { fill: 'rgb(255,214,138)', trim: 0 }, wireC = L('struct', 60, 52, 44);
      for (const x of [-5.9, -4.8, -3.75, -1.35, -0.1, 1.15, 3.8, 4.9, 5.95]) {
        const top = cz(x) - 0.07;
        strip([[x, y, cz(x)], [x, y, top]], 0.009, CABLE);
        drum(x, y, top - 0.07, top, 0.032, 0.026, 6, BLACK);
        for (const [a, c, r0, r1] of [[0.13, 0.07, 0.046, 0.022], [0.195, 0.13, 0.012, 0.046]]) drum(x, y, top - a, top - c, r0, r1, 6, amber);
        for (let j = 0; j < 4; j++) {   // the cage round it
          const g = j / 4 * 6.2832 + 0.4, c = Math.cos(g), s = Math.sin(g);
          strip([[x + c * 0.03, y + s * 0.03, top - 0.05], [x + c * 0.078, y + s * 0.078, top - 0.14], [x, y, top - 0.25]], 0.0055, wireC);
        }
        const [gx, gy] = F(x * U, y * U);
        glowPool(ctx, cam, gx, gy, z_(top - 0.13), '255,196,110', 8, alpha * (0.16 + 0.44 * dn));
      }
      // What it all throws on the flags.
      if (night) for (const x of [-5.6, -1.4, 2.6, 6.4]) { const [gx, gy] = F(x * U, 6.9 * U); glowPool(ctx, cam, gx, gy, z_(0.02), '255,150,84', 24, alpha * 0.26 * dn); }
    }

    // ══ THE NAME ══ in tube on a dark board over the awning, lit at every hour
    box(-FASC.x, FASC.x, YF, FASC.y, FASC.z0, FASC.z1, BLACK, 'nweb');
    put([[-FASC.x, YF, FASC.z1], [FASC.x, YF, FASC.z1], [FASC.x, FASC.y, FASC.z1], [-FASC.x, FASC.y, FASC.z1]], [0, 0, 1], BLACK);
    for (const z of [FASC.z0 + 0.04, FASC.z1 - 0.1]) box(-FASC.x, FASC.x, FASC.y, FASC.y + 0.05, z, z + 0.06, RED_DK, 'nwetb');
    reserveSignBand(6.4 * U, z_(4.45), { floor: z_(FASC.z0), wallTop: z_(FASC.z1), wall: FASC.x * U });
    const NEON = m.neon || '#ff6a24';
    if (frontVis) {
      stick(bakeSignText(String(name || '').toUpperCase(), NEON, 1, false, false, true, { font: 'block', sub: false }),
        [[-5.5, FASC.y + 0.06, 5.05], [7.1, FASC.y + 0.06, 5.05], [7.1, FASC.y + 0.06, 3.86], [-5.5, FASC.y + 0.06, 3.86]]);
      for (const x of [-3.4, 0.8, 5]) { const [gx, gy] = F(x * U, 6.3 * U); glowPool(ctx, cam, gx, gy, z_(4.45), '255,90,52', 26, alpha * (0.07 + 0.25 * dn)); }
    }
    // The conduit that feeds it, round both ends of the board.
    for (const [r, o] of [[0.035, 0], [0.025, 0.11]]) {
      const y = FASC.y + 0.09;
      run([[-7.5 + o, y, 3.72 + o], [-7.5 + o, y, 4.95 - o], [-5.75, y, 4.95 - o]], r, DULL, 5);
      run([[7.72 - o, y, 3.7], [7.72 - o, y, 4.95 - o], [7.25, y, 4.95 - o]], r, DULL, 5);
    }

    // ══ THE BLADE ══ at the west end, read from both ways along the street
    {
      const { x, t, y0, y1, z0, z1 } = BLADE;
      box(x - t, x + t, y0, y1, z0, z1, BLACK, 'nswetb');
      for (const z of [z0 + 0.3, z1 - 0.3]) box(x - 0.03, x + 0.03, YF, y0, z - 0.04, z + 0.04, IRON, 'wetb');
      rod([x, YF, z1 + 0.5], [x, y1 - 0.2, z1], 0.02, IRON, 4);
      const tex = bakeNeonArt('noodle.blade', 1, '', BLADE_ASPECT), O = W3(0, 0, 0);
      for (const s of [-1, 1]) {
        const px = x + s * (t + 0.02), D = W3(s, 0, 0);
        const q = [[px, y0, z1], [px, y1, z1], [px, y1, z0], [px, y0, z0]].map((p) => W3(...P(p)));
        if (tex) emitSurfaceTextAt(ctx, cam, signReads(q, D[0] - O[0], D[1] - O[1]), tex, alpha, 0.002, 0.0012);
        const [gx, gy] = F((x + s * 0.5) * U, 6.7 * U);
        glowPool(ctx, cam, gx, gy, z_(5.2), '255,110,60', 14, alpha * (0.06 + 0.28 * dn));
      }
    }

    // ══ THE FIRE ESCAPE ══ two landings, a ladder between, and one up to the roof
    {
      const x0 = -6.5, x1 = -2.9, y1 = 6.6;
      for (const z of [5.75, 8.65]) {
        for (let i = 0; i < 8; i++) { const y = YF + 0.03 + i * 0.135; box(x0, x1, y, y + 0.085, z - 0.04, z, IRON, 'nstb'); }
        for (const x of [x0, (x0 + x1) / 2, x1]) { box(x - 0.025, x + 0.025, YF, y1, z - 0.11, z - 0.04, IRON, 'nweb'); rod([x, YF, z - 0.95], [x, y1 - 0.12, z - 0.1], 0.024, IRON, 4); }
        for (const dz of [0.1, 1.0]) run([[x0, YF, z + dz], [x0, y1, z + dz], [x1, y1, z + dz], [x1, YF, z + dz]], dz > 0.5 ? 0.024 : 0.015, IRON, 4);
        const n = 21; for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; strip([[x, y1, z], [x, y1, z + 1.0]], 0.012, IRON); }
        for (const x of [x0, x1]) for (let i = 1; i < 6; i++) rod([x, YF + 1.1 * i / 6, z], [x, YF + 1.1 * i / 6, z + 1.0], 0.0105, IRON);
      }
      const ladder = (x, ya, za, yb, zb) => {
        const n = Math.round((zb - za) / 0.31);
        for (const s of [-0.21, 0.21]) rod([x + s, ya, za], [x + s, yb, zb], 0.02, IRON, 4);
        for (let i = 1; i < n; i++) { const t = i / n, y = ya + (yb - ya) * t, z = za + (zb - za) * t; strip([[x - 0.21, y, z], [x + 0.21, y, z]], 0.013, IRON); }
      };
      ladder(-6.05, 6.42, 5.75, 6.1, 9.5);
      ladder(-6.05, 6.75, 4.5, 6.72, 6.9);                                                      // the drop ladder, hauled up
      ladder(-3.15, 5.72, 8.65, 5.98, 12.6);
      // Pots hooked over the rails, and one on the lower landing that's grown down through it.
      for (const [x, z, r, s] of [[-5.1, 9.42, 0.17, 3], [-3.75, 9.42, 0.19, 5], [-4.7, 6.5, 0.17, 8]]) {
        pot(x, y1 + 0.22, z, r, 0.24); bush(x, y1 + 0.22, z + 0.22, 0.34, s); run([[x - r, y1 + 0.2, z + 0.2], [x - r, y1, z + 0.24]], 0.01, IRON); run([[x + r, y1 + 0.2, z + 0.2], [x + r, y1, z + 0.24]], 0.01, IRON);
      }
      pot(-3.4, 6.35, 5.75, 0.2, 0.26); bush(-3.4, 6.4, 6.0, 0.42, 12);
      for (const [x, l, s] of [[-3.78, 0.9, 1], [-3.6, 1.35, 2], [-3.44, 1.1, 3], [-3.28, 1.5, 4], [-3.1, 0.8, 5]]) trail(x, y1 + 0.08, 6.05, l, s);
      for (const [x, l, s] of [[-3.86, 0.75, 6], [-3.66, 0.95, 7], [-5.2, 0.6, 8]]) trail(x, y1 + 0.4, 9.6, l, s);
    }

    // ══ THE CONDENSER AND THE CABLES ══
    {
      const x0 = -1.2, x1 = -0.02, y0 = 5.6, y1 = 6.02, z0 = 7.0, z1 = 7.92, cx = -0.75, cz = 7.46;
      box(x0, x1, y0, y1, z0, z1, WHITE, 'nswetb');
      const disc = (r, y, mt) => put(Array.from({ length: 16 }, (_, i) => { const g = i / 16 * 6.2832; return [cx + Math.cos(g) * r, y, cz + Math.sin(g) * r]; }), [0, 1, 0], mt);
      disc(0.38, y1 + 0.004, L('pump', 150, 148, 140)); disc(0.35, y1 + 0.008, L('pump', 34, 34, 38)); disc(0.08, y1 + 0.03, L('pump', 150, 148, 140));
      for (let i = 0; i < 5; i++) { const g = i / 5 * 6.2832, q = (r, a) => [cx + Math.cos(g + a) * r, y1 + 0.014, cz + Math.sin(g + a) * r]; put([q(0.07, 0), q(0.32, 0.1), q(0.32, 0.72), q(0.07, 0.9)], [0, 1, 0], L('pump', 92, 92, 92)); }
      for (const r of [0.16, 0.25, 0.34]) strip(Array.from({ length: 13 }, (_, i) => { const g = i / 12 * 6.2832; return [cx + Math.cos(g) * r, y1 + 0.035, cz + Math.sin(g) * r]; }), 0.007, DULL);
      for (let i = 0; i < 7; i++) box(-0.32, -0.08, y1, y1 + 0.012, z0 + 0.14 + i * 0.1, z0 + 0.17 + i * 0.1, L('pump', 120, 118, 112), 'nt');
      for (const x of [x0 + 0.15, x1 - 0.15]) { box(x - 0.025, x + 0.025, YF, y1, z0 - 0.06, z0, IRON, 'nswetb'); rod([x, YF, z0 - 0.5], [x, y1 - 0.06, z0 - 0.05], 0.02, IRON, 4); }
      const c = (a, d, s, n = 6) => strip(slack(a, d, s, n), 0.018, CABLE);
      const y = YF + 0.05;
      c([x1, y, 7.2], [2.2, y, 6.9], 0.55); c([x1, y, 7.1], [2.2, y, 6.0], 0.35); c([x0, y, 7.15], [-2.75, y, 7.55], 0.6); c([x0, y, 7.1], [-2.75, y, 6.0], 0.3);
      c([-2.75, y, 5.3], [2.2, y, 5.2], 0.12, 8); c([-0.6, y, 7.0], [-0.35, y, 5.02], -0.03, 4);
      run([[2.2, y, 5.02], [2.2, y, 8.3], [1.5, y, 8.3], [1.5, y, 10.9]], 0.03, DULL, 5);                 // a conduit up to the roof
      for (const [x, z] of [[2.2, 6.9], [-2.75, 7.55], [1.5, 8.3]]) box(x - 0.12, x + 0.12, YF, YF + 0.12, z - 0.15, z + 0.15, DULL, 'nswetb');
      box(-2.2, -0.9, YF, YF + 0.1, 5.35, 5.85, BLACK, 'nwetb'); for (let i = 0; i < 5; i++) box(-2.12, -0.98, YF + 0.1, YF + 0.13, 5.4 + i * 0.09, 5.44 + i * 0.09, DULL, 'nt');   // a vent
    }

    // ══ THE WINDOW BOXES ══ ivy down the front from the first floor, and a cooler in the window over it
    box(2.5, 6.7, YF + 0.04, YF + 0.36, 5.86, 6.12, TIMBER_MID, 'nwetb');
    for (const x of [3.1, 4.6, 6.1]) rod([x, YF, 5.5], [x, YF + 0.3, 5.86], 0.018, IRON, 4);
    for (let i = 0; i < 7; i++) bush(2.75 + i * 0.62, YF + 0.22, 6.08, 0.36 + rnd(91, i) * 0.12, 20 + i, 9);
    for (let i = 0; i < 15; i++) trail(2.6 + i * 0.29, YF + 0.42, 6.16, 0.35 + rnd(93, i) * 0.72, 40 + i);
    box(5.5, 6.3, YF - 0.1, YF + 0.4, 9.02, 9.52, WHITE, 'nwetb');
    for (let i = 0; i < 5; i++) box(5.57, 6.23, YF + 0.4, YF + 0.415, 9.1 + i * 0.08, 9.14 + i * 0.08, DULL, 'nt');

    // ══ ON THE PAVEMENT ══
    // The chalk board, turned a little toward people coming from the crossing.
    {
      const cx = -6.75, cy = 8.05, g = 0.24, c = Math.cos(g), s = Math.sin(g), at = (u, v, z) => [cx + u * c + v * s, cy - u * s + v * c, z], out = (v) => [v * s, v * c, 0.18];
      for (const v of [1, -1]) {
        const y = (z) => v * (0.32 - 0.26 * z / 1.25), q = (u, z, o = 0) => at(u, y(z) + v * o, z);
        put([q(-0.33, 1.2), q(0.33, 1.2), q(0.33, 0.16), q(-0.33, 0.16)], out(v), L('pump', 32, 36, 32));
        for (const u of [-0.36, 0.36]) rod(q(u, 0, 0.005), q(u, 1.27, 0.005), 0.034, TIMBER, 4);
        for (const z of [0.15, 1.22]) rod(q(-0.36, z, 0.005), q(0.36, z, 0.005), 0.032, TIMBER, 4);
      }
      if (frontVis) stick(bakeWallArt('noodle.chalk'), [[-0.32, 1.19], [0.32, 1.19], [0.32, 0.18], [-0.32, 0.18]].map(([u, z]) => at(u, 0.32 - 0.26 * z / 1.25 + 0.012, z)));
    }
    // Crates by the steel: plastic ones and timber ones, and a planter.
    const crate = (x, y, z, hw, hd, hh, mt) => {
      const dk = { ...mt, albedo: mt.albedo.map((v) => v * 0.42) };
      box(x - hw + 0.02, x + hw - 0.02, y - hd + 0.02, y + hd - 0.02, z + 0.01, z + hh * 0.62, dk, 'nswet');
      for (let i = 0; i < 3; i++) { const a = z + hh * (0.02 + i * 0.34); box(x - hw, x + hw, y - hd, y + hd, a, a + hh * 0.26, mt, 'nswe'); }
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(x + a * hw - 0.028, x + a * hw + 0.028, y + c * hd - 0.028, y + c * hd + 0.028, z, z + hh, mt, 'nswe');
    };
    const GREY = L('pump', 92, 96, 98), KRAFT = L('timber', 158, 112, 66);
    crate(-6.35, 6.05, 0, 0.32, 0.24, 0.34, GREY); crate(-6.33, 6.05, 0.35, 0.32, 0.24, 0.34, GREY);
    crate(-5.62, 6.12, 0, 0.32, 0.24, 0.32, KRAFT); crate(-5.6, 6.1, 0.33, 0.31, 0.23, 0.3, KRAFT);
    bromeliad(leaf, -6.33, 6.05, 0.62, 0.5, 6); bromeliad(leaf, -6.45, 6.12, 0.62, 0.36, 9);
    for (let i = 0; i < 6; i++) drum(-5.8 + (i % 3) * 0.19, 6.0 + Math.floor(i / 3) * 0.19, 0.48, 0.66, 0.05, 0.05, 5, L('tile', ...[[70, 104, 66], [146, 92, 44], [70, 104, 66], [176, 60, 40], [146, 92, 44], [70, 104, 66]][i]), L('pump', 206, 190, 150));   // empties
    box(-5.12, -4.66, 5.92, 6.38, 0, 0.36, TIMBER_MID, 'nswet'); bush(-4.89, 6.15, 0.34, 0.5, 31, 14);
    pot(-4.2, 4.72, 0, 0.19, 0.34); bush(-4.2, 4.74, 0.32, 0.42, 33, 12);
    pot(7.62, 6.35, 0, 0.24, 0.42, L('stucco', 66, 78, 92)); bush(7.62, 6.35, 0.4, 0.62, 35, 15);
    pot(8.15, 5.95, 0, 0.19, 0.3); bush(8.15, 5.95, 0.28, 0.44, 37, 12);
    // The litter bin by the post: steel, dented, with a swing lid.
    {
      const x = -2.72, y = 6.08;
      drum(x, y, 0, 0.05, 0.25, 0.25, 12, IRON); drum(x, y, 0.05, 0.42, 0.24, 0.255, 12, STEEL); drum(x, y, 0.42, 0.47, 0.262, 0.262, 12, DULL); drum(x, y, 0.47, 0.84, 0.25, 0.24, 12, STEEL);
      drum(x, y, 0.84, 0.9, 0.268, 0.268, 12, DULL); drum(x, y, 0.9, 1.06, 0.255, 0.1, 12, STEEL, DULL);
      box(x - 0.14, x + 0.14, y + 0.235, y + 0.25, 0.6, 0.76, BLACK, 'n');
    }
    // The cable pole. ⚠ It stands where a street crossing ties on (windshield.js wireLedge: 0.28 tile off the middle, on
    // the plot line, at 0.62 of the roof), because this wall is 3.4 m behind that line and the cables would end in the air.
    {
      const x = -5, y = 8.78;
      drum(x, y, 0, 10.0, 0.15, 0.11, 7, L('timber', 84, 66, 52), IRON);
      for (const z of [8.3, 7.84, 7.37, 6.91]) box(x - 0.42, x + 0.42, y - 0.05, y + 0.05, z - 0.1, z - 0.01, TIMBER_DK, 'nstb');
      drum(x, y - 0.36, 5.55, 6.35, 0.2, 0.2, 7, DULL, IRON);
      for (const [z, tx, tz] of [[7.8, -2.6, 8.15], [6.85, 2.2, 8.2]]) run(slack([x, y, z], [tx, YF + 0.06, tz], 0.35, 5), 0.016, CABLE);
    }
    // Bollards at the kerb.
    for (const x of [-1.5, 1.6, 4.7, 7.8]) {
      drum(x, 8.55, 0, 0.03, 0.14, 0.13, 6, IRON, IRON); drum(x, 8.55, 0.03, 0.84, 0.075, 0.075, 6, L('struct', 92, 94, 98));
      drum(x, 8.55, 0.66, 0.73, 0.079, 0.079, 6, WHITE); drum(x, 8.55, 0.84, 0.89, 0.088, 0.06, 6, IRON, IRON);
    }

    // ══ THE ROOF ══
    {
      const cx = 4.2, cy = 3.9;                                                                  // the water tank on its stand
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) rod([cx + a * 0.85, cy + c * 0.85, ROOF], [cx + a * 0.78, cy + c * 0.78, 12.2], 0.05, IRON, 4);
      for (const s of [-1, 1]) { rod([cx - 0.85, cy + s * 0.85, ROOF], [cx + 0.78, cy + s * 0.78, 12.2], 0.025, IRON); rod([cx + s * 0.85, cy + 0.85, ROOF], [cx + s * 0.78, cy - 0.78, 12.2], 0.025, IRON); }
      box(cx - 1.05, cx + 1.05, cy - 1.05, cy + 1.05, 12.2, 12.3, TIMBER_DK, 'nswetb');
      for (const z of [12.6, 13.2, 13.8]) drum(cx, cy, z, z + 0.06, 1.14, 1.135, 16, IRON);
      drum(cx, cy, 14.2, 14.62, 1.2, 0.12, 16, L('struct', 96, 88, 80), IRON);
      const fx = -3.9, fy = 4.5;                                                                 // the flue
      drum(fx, fy, ROOF, 13.6, 0.2, 0.2, 10, DULL); drum(fx, fy, 12.3, 12.38, 0.23, 0.23, 10, IRON); drum(fx, fy, 13.3, 13.42, 0.25, 0.25, 10, IRON);
      drum(fx, fy, 13.6, 13.72, 0.2, 0.31, 10, DULL); drum(fx, fy, 13.72, 13.98, 0.31, 0.31, 10, DULL, BLACK);
      const [sx, sy] = F(fx * U, fy * U);
      drawSmoke(ctx, cam, sx, sy, z_(14.1), '206,206,202', alpha * 0.8, now, seed + 5);
      const [tx, ty] = F(8 * U, -3.85 * U);
      drawSmoke(ctx, cam, tx, ty, z_(12.75), '196,196,192', alpha * 0.45, now, seed + 9);
      const H = [-5.6, -3.2, -5.4, -2.8];                                                        // the head of the stair
      for (const [nx, ny, at, a, c] of [[0, 1, H[3], H[0], H[1]], [0, -1, -H[2], -H[1], -H[0]], [1, 0, H[1], -H[3], -H[2]], [-1, 0, -H[0], H[2], H[3]]]) wall(nx, ny, at).lay(a, c, ROOF, 13.4, BR);
      box(H[0] - 0.1, H[1] + 0.1, H[2] - 0.1, H[3] + 0.1, 13.4, 13.5, STONE_DK, 'nswetb');
      wall(1, 0, H[1]).rect(3.7, 4.6, ROOF, 13.2, DULL, 0.03);
      for (const [x, y] of [[0.4, 4.4], [1.1, 1.6], [-0.9, -1.5]]) { drum(x, y, ROOF, 11.9, 0.09, 0.09, 7, DULL); drum(x, y, 11.9, 12.05, 0.18, 0.05, 7, DULL, DULL); }
      box(-1.4, 1.2, -5.2, -3.8, ROOF, 12.2, L('metal', 128, 128, 124), 'nswet');                // the chiller
      for (const x of [-0.7, 0.5]) drum(x, -4.5, 12.2, 12.32, 0.46, 0.46, 12, DULL, BLACK);
    }

    // ══ THE LANE, THE YARD AND THE ALLEY ══
    {
      // The extract duct up the lane side, out of the kitchen and over the roof.
      box(X, 8.2, -4.2, -3.5, 2.5, 12.5, L('metal', 138, 138, 134), 'nswb');
      for (const z of [2.5, 4.4, 6.3, 8.2, 10.1, 12.3]) box(X, 8.25, -4.25, -3.45, z, z + 0.1, DULL, 'nswtb');
      box(X, 8.26, -4.26, -3.44, 12.5, 12.7, DULL, 'nswet');
      if (!SHAPE_SINK) { const D = W3(1, 0, 0), O = W3(0, 0, 0), q = [[X + 0.02, 5.0, 9.9], [X + 0.02, 0.0, 9.9], [X + 0.02, 0.0, 4.2], [X + 0.02, 5.0, 4.2]].map((p) => W3(...P(p)));
        const tex = bakeWallArt('noodle.mural'); if (tex) emitSurfaceTextAt(ctx, cam, signReads(q, D[0] - O[0], D[1] - O[1]), tex, alpha, 0.002, 0.0012); }
      // The staff door on the lane, with a lamp over it, and the bins it's for.
      e.rect(4.9, 5.9, -KERB + 0.02, 2.05, DULL, 0.03);
      e.bar(4.8, 4.9, -KERB, 2.15, 0, 0.07, IRON, 'lr'); e.bar(5.9, 6.0, -KERB, 2.15, 0, 0.07, IRON, 'lr'); e.bar(4.8, 6.0, 2.05, 2.15, 0, 0.09, IRON, 'tblr');
      e.bar(5.2, 5.6, 2.32, 2.5, 0, 0.16, glow([206, 190, 150], [255, 224, 160]));
      { const [gx, gy] = F(8.1 * U, -5.4 * U); if (night) glowPool(ctx, cam, gx, gy, z_(2.3), '255,214,150', 12, alpha * 0.45 * dn); }
      for (const [y, c] of [[-1.25, [48, 74, 62]], [-2.35, [58, 60, 66]]]) {
        box(X + 0.14, 8.66, y - 0.46, y + 0.46, -KERB + 0.12, 0.88, L('pump', ...c), 'nsweb');
        put([[X + 0.12, y - 0.5, 1.04], [8.72, y - 0.5, 0.9], [8.72, y + 0.5, 0.9], [X + 0.12, y + 0.5, 1.04]], [0.14, 0, 1], L('pump', ...c.map((v) => v * 1.25)));
        put([[8.72, y - 0.5, 0.9], [8.72, y + 0.5, 0.9], [8.72, y + 0.5, 0.82], [8.72, y - 0.5, 0.82]], [1, 0, 0], L('pump', ...c.map((v) => v * 1.1)));
        for (const s of [-1, 1]) { put([[X + 0.12, y + s * 0.5, 1.04], [8.72, y + s * 0.5, 0.9], [8.72, y + s * 0.5, 0.8], [X + 0.12, y + s * 0.5, 0.8]], [0, s, 0], L('pump', ...c)); for (const x of [X + 0.3, 8.5]) box(x - 0.06, x + 0.06, y + s * 0.36 - 0.03, y + s * 0.36 + 0.03, -KERB, -KERB + 0.13, BLACK, 'nswe'); }
      }
      // Rainwater down three corners, and what's on the other two walls.
      for (const [x, y] of [[X + 0.07, 5.25], [X + 0.07, -7.45], [-X - 0.07, -7.3], [-6.9, YB - 0.07], [7.0, YB - 0.07]]) { rod([x, y, -KERB], [x, y, ROOF - 0.05], 0.05, DULL, 6); box(x - 0.1, x + 0.1, y - 0.1, y + 0.1, ROOF - 0.25, ROOF - 0.05, DULL, 'nsweb'); }
      b.rect(-3.0, -1.9, -KERB + 0.02, 2.1, L('struct', 66, 70, 74), 0.03); b.bar(-3.1, -1.8, 2.1, 2.25, 0, 0.35, IRON, 'lrtb');
      for (const t of [-3.1, -1.9]) b.bar(t, t + 0.1, -KERB, 2.1, 0, 0.06, IRON, 'lr');
      b.bar(-2.65, -2.25, 2.45, 2.62, 0, 0.16, glow([206, 190, 150], [255, 224, 160]));
      { const [gx, gy] = F(2.45 * U, (YB - 0.4) * U); if (night) glowPool(ctx, cam, gx, gy, z_(2.4), '255,214,150', 12, alpha * 0.4 * dn); }
      for (const [t, z, tw, th] of [[2.0, 0.9, 0.6, 0.9], [2.75, 1.0, 0.45, 0.6], [-5.6, 1.3, 1.0, 0.8]]) b.bar(t, t + tw, z, z + th, 0, 0.2, DULL);
      rod([-2.3, YB - 0.08, 1.8], [-2.3, YB - 0.08, 5.2], 0.03, DULL, 5); rod([-2.98, YB - 0.08, 1.6], [-2.98, YB - 0.08, 8.6], 0.03, DULL, 5);
      w.bar(-2.4, -1.4, 1.5, 2.3, 0, 0.14, L('metal', 128, 128, 124)); for (let i = 0; i < 5; i++) w.bar(-2.32, -1.48, 1.58 + i * 0.13, 1.63 + i * 0.13, 0.14, 0.17, DULL, 'tb');
      w.bar(3.0, 3.9, 6.3, 6.95, 0, 0.38, WHITE); w.bar(3.1, 3.12, 5.9, 6.3, 0, 0.3, IRON); w.bar(3.78, 3.8, 5.9, 6.3, 0, 0.3, IRON);
      rod([-X - 0.07, 3.4, 6.3], [-X - 0.07, 3.4, 3.0], 0.025, CABLE, 4);
    }
  },
};
