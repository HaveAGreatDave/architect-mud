// A POLICE STATION'S ROOMS, over the cells (gl/room-cells.js has those): the duty desk behind its glass, four desks
// shoved together, and what hangs on the walls and stands about. Precinct 9 (zone_mq_precinct_lobby, _bullpen and
// _holding) is the first station drawn with them.
//
//   dutydesk     a steel counter with armoured glass over it: a frame, a panel to speak through, a tray under the glass,
//                and the officer's own worktop behind
//   deskbank     four desks from four different decades, two and two, back to back
//   corkboard    a framed board. What's pinned to it is painted
//   teamphoto    a framed photograph with a plate under it, and a hockey stick hung on two hooks below
//   bookingcam   a camera on a pole, for the picture on the charge sheet
//   slipperbox   a cardboard box of paper slippers
//   heightchart  painted straight on the wall, so there's nothing here to draw. Nor for 'cellwall'
//
// ⚠ NOTHING HERE HAS WORDS OR PICTURES ON IT. Those are decals (panels/room-papers.js), laid on at the heights this file
// gives (`paperFace`, DESK_GLASS), so the two can't drift apart.
import { MAT } from './ballpark-mesh.js';
import { HUNG_AT } from '../../../../shared/room-layout.js';
// (room-decor.js draws these through drawStationForm: a cycle, and safe, since neither reads the other as it loads)
import { rod } from './room-decor.js';

const { GLOSS, METAL, SATIN, MATTE, CLOTH } = MAT;
const LAMP = 42, GLOW = 40;
const STEEL = { t: 'roomSteel', c: '#b4b9bd' };

// The duty desk's glass, in the piece's own metres: its foot, its head, and how far out from the middle of the desk
export const DESK_GLASS = { y0: 1.2, y1: 2.28, z: 0.13 };
// The face of a hung piece that a picture's laid on: half its width, its foot, its head, and how far out it is
export function paperFace(p) {
  const mid = p.mount ?? HUNG_AT + p.h / 2, back = -p.d / 2;
  if (p.form === 'corkboard') return { x: p.w / 2 - 0.045, y0: mid - p.h / 2 + 0.045, y1: mid + p.h / 2 - 0.045, z: back + 0.028 };
  // the frame takes the top of the piece, the plate and the stick the rest
  if (p.form === 'teamphoto') return { x: p.w / 2 - 0.055, y0: mid - p.h / 2 + 0.24, y1: mid + p.h / 2 - 0.055, z: back + 0.03 };
  // straight on the wall: a chart, and what's scratched in the paint
  return { x: p.w / 2, y0: mid - p.h / 2, y1: mid + p.h / 2, z: back + 0.006 };
}

function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// A stack of case files: card covers a few millimetres out of line, paper showing between them, a coloured tab on some
function files(F, r, x, z, y, n) {
  const { pbox } = F, CARD = ['#c9ad74', '#bfa268', '#d2b987', '#b59a62', '#9aa08a'];
  for (let i = 0; i < n; i++) {
    const t = 0.012 + r() * 0.022, dx = (r() - 0.5) * 0.03, dz = (r() - 0.5) * 0.03, w = 0.118, d = 0.155;
    pbox(x + dx - w, x + dx + w, y, y + 0.002, z + dz - d, z + dz + d, CARD[Math.floor(r() * 5)], 1, null, MATTE);
    pbox(x + dx - w + 0.006, x + dx + w - 0.01, y + 0.002, y + t, z + dz - d + 0.008, z + dz + d - 0.008, '#e8e4d8', 0.97, null, MATTE);
    pbox(x + dx - w, x + dx + w, y + t, y + t + 0.002, z + dz - d, z + dz + d, CARD[Math.floor(r() * 5)], 1, null, MATTE);
    if (r() < 0.45) pbox(x + dx + w - 0.004, x + dx + w + 0.012, y + t * 0.4, y + t, z + dz - 0.1 + r() * 0.12, z + dz - 0.04 + r() * 0.12, ['#b5302a', '#2f6f9a', '#c9a227'][Math.floor(r() * 3)], 1, null, MATTE);
    y += t + 0.002;
  }
  return y;
}
function mug(K, P, x, z, y, hex, full = true) {
  const [u, v] = P(x, 0, z);
  K.lathe(u, v, [[0, y], [0.038, y], [0.041, y + 0.092], [0.037, y + 0.092], [0.035, y + 0.066], [0, y + 0.066]], hex, 1, 16, GLOSS);
  if (full) K.lathe(u, v, [[0, y + 0.0665], [0.0345, y + 0.067]], '#24160c', 1, 16, GLOSS);
}

const FORMS = {
  dutydesk(K, F, p) {
    const { P, N, pbox } = F, hw = p.w / 2, hd = p.d / 2, G = DESK_GLASS, FR = '#39434d', BODY = '#47525d', lamp = K.lampOn !== false, r = rng(p.seed || 9);
    const top = p.h, cy = 1.04, front = hd - 0.1;
    // the counter's front: a scuffed kick plate, four pressed steel panels between ribs, and a navy band under the ledge
    pbox(-hw, hw, 0, 0.12, -hd + 0.3, front - 0.02, '#22282e', 1, null, SATIN);
    pbox(-hw, hw, 0.12, cy - 0.04, front - 0.05, front, BODY, 1, null, SATIN);
    const n = Math.max(2, Math.round(p.w / 0.45)), step = p.w / n;
    for (let i = 0; i < n; i++) {
      const x0 = -hw + i * step + 0.03, x1 = x0 + step - 0.06;
      pbox(x0, x1, 0.18, 0.84, front, front + 0.012, '#525e6a', 1, null, SATIN);
      pbox(x0 + 0.02, x1 - 0.02, 0.2, 0.82, front + 0.012, front + 0.015, '#4c5863', 1, null, SATIN);
      for (const x of [x0 + 0.018, x1 - 0.018]) for (const y of [0.198, 0.822]) pbox(x - 0.006, x + 0.006, y - 0.006, y + 0.006, front + 0.012, front + 0.018, '#9aa2a9', 1, null, METAL);
    }
    pbox(-hw, hw, 0.87, 0.95, front, front + 0.008, '#26304a', 1, null, SATIN);
    // the ends, and the ledge people lean on: steel, rolled over at the front and worn bright where the arms go
    for (const s of [-1, 1]) pbox(s < 0 ? -hw : hw - 0.03, s < 0 ? -hw + 0.03 : hw, 0, cy - 0.04, -hd, front, BODY, 0.95, null, SATIN);
    pbox(-hw - 0.004, hw + 0.004, cy - 0.04, cy, -0.02, hd, '#ffffff', 1, STEEL, METAL);
    pbox(-hw - 0.004, hw + 0.004, cy - 0.07, cy - 0.04, hd - 0.016, hd, '#ffffff', 0.95, STEEL, METAL);
    // the glass and its frame: a sill, a post at each end and two between, a head, and a deep steel band over it
    pbox(-hw, hw, cy, G.y0 - 0.11, G.z - 0.05, G.z + 0.035, FR, 1, null, SATIN);
    const posts = [-hw + 0.03, -hw / 3, hw / 3, hw - 0.03];
    for (const [i, x] of posts.entries()) { const w = i % 3 ? 0.02 : 0.03; pbox(x - w, x + w, cy, G.y1, G.z - 0.05, G.z + 0.035, FR, 1, null, SATIN); }
    pbox(-hw, hw, G.y0 - 0.02, G.y0 + 0.015, G.z - 0.045, G.z + 0.03, FR, 1.05, null, SATIN);
    pbox(-hw, hw, G.y1, top, G.z - 0.14, G.z + 0.05, FR, 1, null, SATIN);
    pbox(-hw + 0.02, hw - 0.02, G.y1 + 0.025, top - 0.025, G.z + 0.05, G.z + 0.056, '#26304a', 1, null, SATIN);
    // two sheets, so it's thick at the edge, with the green you see down armoured glass
    for (let i = 0; i < 3; i++) {
      const x0 = posts[i] + (i ? 0.02 : 0.03), x1 = posts[i + 1] - (i < 2 ? 0.02 : 0.03), y0 = G.y0 + 0.015;
      for (const [z, c] of [[G.z, [0.8, 0.9, 0.87]], [G.z - 0.028, [0.74, 0.86, 0.82]]]) K.quad(K.glass, [P(x0, y0, z), P(x1, y0, z), P(x1, G.y1, z), P(x0, G.y1, z)], N(0, 0, 1), c, GLOSS, null, true);
      for (const x of [x0, x1 - 0.004]) pbox(x, x + 0.004, y0, G.y1, G.z - 0.027, G.z - 0.001, '#4f8f78', 1.15, null, GLOSS);
      // a bolt through each corner
      for (const x of [x0 + 0.045, x1 - 0.045]) for (const y of [y0 + 0.045, G.y1 - 0.045]) pbox(x - 0.011, x + 0.011, y - 0.011, y + 0.011, G.z - 0.034, G.z + 0.01, '#8b939a', 1, null, METAL);
    }
    // the plate you speak through, let into the middle sheet: rows of slots in a steel square. Below the chin, or it's
    // what you see instead of the officer's face
    pbox(-0.1, 0.1, 1.27, 1.4, G.z - 0.036, G.z + 0.014, '#a9b0b6', 1, null, METAL);
    for (let i = 0; i < 5; i++) pbox(-0.08, 0.08, 1.287 + i * 0.023, 1.297 + i * 0.023, G.z + 0.014, G.z + 0.0155, '#15181b', 1, null, MATTE);
    // the tray: a dished steel trough running under the sill from one side to the other
    pbox(-0.2, 0.2, cy + 0.001, cy + 0.007, -0.1, hd - 0.05, '#8f979e', 1, null, METAL);
    for (const s of [-1, 1]) pbox(s < 0 ? -0.215 : 0.2, s < 0 ? -0.2 : 0.215, cy, cy + 0.032, -0.1, hd - 0.05, '#b2b8bd', 1, null, METAL);
    pbox(-0.2, 0.2, cy + 0.008, G.y0 - 0.115, G.z + 0.0355, G.z + 0.037, '#0e1012', 1, null, MATTE);
    // the officer's side: a worktop lower down, a monitor with its back to you, a keyboard, a phone, the day's paper, a mug
    const wy = 0.78, wood = { t: 'roomWood', c: '#7a6248' };
    pbox(-hw + 0.03, hw - 0.03, wy - 0.03, wy, -hd, G.z - 0.06, '#7a6248', 1, wood, SATIN);
    pbox(-hw + 0.06, -hw + 0.46, 0.06, wy - 0.03, -hd + 0.05, -0.02, '#5c6770', 1, null, SATIN);
    for (const y of [0.28, 0.5, 0.72]) pbox(-hw + 0.08, -hw + 0.44, y - 0.2, y - 0.01, -hd + 0.044, -hd + 0.05, '#67727b', 1, null, SATIN);
    const mx = -hw + 0.36;
    pbox(mx - 0.09, mx + 0.09, wy, wy + 0.012, -0.12, 0.02, '#1d2024', 1, null, SATIN);
    pbox(mx - 0.02, mx + 0.02, wy + 0.012, wy + 0.2, -0.04, -0.02, '#1d2024', 1, null, SATIN);
    pbox(mx - 0.22, mx + 0.22, wy + 0.12, wy + 0.42, -0.02, 0.01, '#2a2e33', 1, null, SATIN);
    pbox(mx - 0.2, mx + 0.2, wy + 0.14, wy + 0.4, -0.0225, -0.02, lamp ? '#9fc8ff' : '#0c1016', lamp ? 1.25 : 1, null, lamp ? GLOW : GLOSS);
    pbox(mx - 0.2, mx + 0.2, wy, wy + 0.018, -0.3, -0.17, '#24282d', 1, null, SATIN);
    files(F, r, hw - 0.28, -0.14, wy, 5);
    files(F, r, hw - 0.56, -0.2, wy, 2);
    pbox(0.16, 0.32, wy, wy + 0.045, -0.16, 0.0, '#8a1f1b', 1, null, SATIN);   // the phone
    pbox(0.15, 0.33, wy + 0.045, wy + 0.075, -0.15, -0.105, '#7a1916', 1, null, SATIN);
    mug(K, P, 0.02, -0.12, wy, '#e9e4d6');
    // a striplight under the head, down onto the worktop and the officer's face
    if (lamp) pbox(-hw + 0.25, hw - 0.25, G.y1 - 0.012, G.y1, G.z - 0.13, G.z - 0.07, '#fff6e2', 1.9, null, LAMP);
    return true;
  },
  // four desks, none of them level with the next. `x` runs along the bank; the pair at +z face you, the pair at -z the wall
  deskbank(K, F, p) {
    const { P, pbox } = F, hw = p.w / 2, hd = p.d / 2, r = rng(p.seed || 4), lamp = K.lampOn !== false;
    const KINDS = [
      { top: '#8a6a48', tex: 'roomWood', leg: '#5a4632', ped: '#7a5c3e', h: 0 },      // varnished oak, the oldest
      { top: '#6f7c74', tex: null, leg: '#55615a', ped: '#66736b', h: -0.022 },        // green steel with a lino top
      { top: '#b9b4a6', tex: null, leg: '#7d7a70', ped: '#a8a395', h: 0.012 },         // beige laminate
      { top: '#4a4f56', tex: null, leg: '#2b2f34', ped: '#3c4147', h: -0.01 },         // grey, the newest
    ];
    [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([sx, sz], i) => {
      const k = KINDS[i], y = p.h + k.h, x0 = (sx < 0 ? -hw : 0) + 0.006 + r() * 0.012, x1 = (sx < 0 ? 0 : hw) - 0.006 - r() * 0.012;
      const za = sz * (0.006 + r() * 0.01), zb = sz * (hd - 0.01 - r() * 0.03), z0 = Math.min(za, zb), z1 = Math.max(za, zb), tex = k.tex ? { t: k.tex, c: k.top } : null;
      const at = (z) => (z0 + z1) / 2 + sz * z;   // out from the middle of this desk toward whoever sits at it
      const slab = (a, b, c, d, u, v, hex, q = 1, surf = SATIN) => pbox(a, b, c, d, Math.min(at(u), at(v)), Math.max(at(u), at(v)), hex, q, null, surf);
      pbox(x0, x1, y - 0.032, y, z0, z1, k.top, 1, tex, SATIN);
      pbox(x0 + 0.004, x1 - 0.004, y - 0.05, y - 0.032, z0 + 0.01, z1 - 0.01, k.leg, 1, null, SATIN);
      // a drawer pedestal on one side, legs on the other, a panel down the back
      const px = i % 2 ? x0 + 0.05 : x1 - 0.45;
      pbox(px, px + 0.4, 0.05, y - 0.05, z0 + 0.05, z1 - 0.05, k.ped, 1, null, SATIN);
      for (const [a, b] of [[0.07, 0.36], [0.38, 0.52], [0.54, y - 0.07]]) { slab(px + 0.015, px + 0.385, a, b, 0.33, 0.345, k.ped, 1.08); slab(px + 0.15, px + 0.25, b - 0.05, b - 0.035, 0.345, 0.362, '#b9bfc4', 1, METAL); }
      const lx = i % 2 ? x1 - 0.05 : x0 + 0.05;
      for (const z of [z0 + 0.06, z1 - 0.06]) pbox(lx - 0.02, lx + 0.02, 0, y - 0.05, z - 0.02, z + 0.02, k.leg, 1, null, SATIN);
      // what's on it: a monitor at the back facing its chair, a keyboard, and the files that have taken over the rest
      const mid = (x0 + x1) / 2, mx = mid + (i % 2 ? 0.12 : -0.14);
      if (i === 1 || i === 2) {
        // a deep old set of a monitor, its glass proud of the case
        slab(mx - 0.19, mx + 0.19, y, y + 0.03, -0.32, -0.02, '#9d988a'); slab(mx - 0.2, mx + 0.2, y + 0.03, y + 0.36, -0.3, -0.02, '#b8b2a2');
        slab(mx - 0.16, mx + 0.16, y + 0.075, y + 0.32, -0.02, -0.012, lamp ? '#4fbf74' : '#101812', lamp ? 0.95 : 1, lamp ? GLOW : GLOSS);
        slab(mx - 0.17, mx + 0.17, y + 0.06, y + 0.075, -0.02, -0.004, '#a9a392'); slab(mx - 0.17, mx + 0.17, y + 0.32, y + 0.335, -0.02, -0.004, '#a9a392');
      } else {
        slab(mx - 0.09, mx + 0.09, y, y + 0.012, -0.3, -0.14, '#1d2024'); slab(mx - 0.02, mx + 0.02, y + 0.012, y + 0.2, -0.25, -0.23, '#1d2024');
        slab(mx - 0.24, mx + 0.24, y + 0.12, y + 0.44, -0.23, -0.205, '#24282d');
        slab(mx - 0.225, mx + 0.225, y + 0.135, y + 0.425, -0.205, -0.2025, lamp ? '#8fb8f0' : '#0c1016', lamp ? 1.1 : 1, lamp ? GLOW : GLOSS);
      }
      slab(mx - 0.2, mx + 0.2, y, y + 0.02, 0.06, 0.2, i === 2 ? '#a9a392' : '#24282d');
      files(F, r, i % 2 ? x1 - 0.2 : x0 + 0.18, at(-0.08), y, 4 + Math.floor(r() * 5));
      if (r() < 0.8) files(F, r, i % 2 ? x0 + 0.17 : x1 - 0.17, at(0.13), y, 2 + Math.floor(r() * 4));
      for (let j = 0, m = 1 + Math.floor(r() * 3); j < m; j++) mug(K, P, mx + (i % 2 ? 0.28 : -0.28) + (r() - 0.5) * 0.12, at(0.02 + j * 0.1), y, ['#e9e4d6', '#2f4a6a', '#8a2f2a', '#4b2a72', '#d8c06a'][Math.floor(r() * 5)], r() < 0.6);
      // loose sheets slid off the keyboard, each a hair over the last
      for (let j = 0; j < 3; j++) { const sx0 = mid + (r() - 0.5) * 0.5, sz0 = 0.18 + r() * 0.06; slab(sx0 - 0.1, sx0 + 0.1, y + 0.0015 + j * 0.002, y + 0.0032 + j * 0.002, sz0 - 0.13, sz0 + 0.13, ['#efece2', '#f2e9b8', '#e6ebf0'][j], 1, MATTE); }
    });
    // one lamp between the lot of them, on the oak
    const lx = -hw + 0.62, [bu, bv] = P(lx, 0, 0.12), y = p.h;
    K.lathe(bu, bv, [[0, y], [0.075, y], [0.075, y + 0.018], [0.02, y + 0.03], [0, y + 0.03]], '#2a2a2e', 1, 16, METAL);
    const E = (x, yy, z) => { const q = P(x, 0, z); return [q[0], q[1], yy]; };
    rod(K, E(lx, y + 0.02, 0.12), E(lx + 0.05, y + 0.36, 0.04), 0.007, '#b9bfc4', 1, METAL);
    rod(K, E(lx + 0.05, y + 0.36, 0.04), E(lx - 0.02, y + 0.46, 0.24), 0.007, '#b9bfc4', 1, METAL);
    const [hu, hv] = P(lx - 0.02, 0, 0.26);
    K.lathe(hu, hv, [[0.03, y + 0.5], [0.045, y + 0.49], [0.095, y + 0.4], [0.09, y + 0.4], [0.03, y + 0.47]], '#26304a', 1, 18, SATIN);
    if (lamp) K.lathe(hu, hv, [[0, y + 0.415], [0.03, y + 0.42], [0.024, y + 0.455], [0, y + 0.46]], '#fff0cf', 1.9, 12, LAMP);
    return true;
  },
  corkboard(K, F, p) {
    const { pbox } = F, f = paperFace(p), hw = p.w / 2, back = -p.d / 2, y0 = f.y0 - 0.045, y1 = f.y1 + 0.045, wood = { t: 'roomWood', c: '#8a6a48' };
    pbox(-hw + 0.03, hw - 0.03, y0 + 0.03, y1 - 0.03, back, f.z - 0.004, '#a87c4e', 1, null, MATTE);
    for (const [a, b, c, d] of [[-hw, hw, y1 - 0.05, y1], [-hw, hw, y0, y0 + 0.05], [-hw, -hw + 0.05, y0, y1], [hw - 0.05, hw, y0, y1]]) pbox(a, b, c, d, back, back + 0.042, '#8a6a48', 1, wood, SATIN);
  },
  teamphoto(K, F, p) {
    const { pbox, P } = F, f = paperFace(p), hw = p.w / 2, back = -p.d / 2, y0 = f.y0 - 0.055, y1 = f.y1 + 0.055, FR = '#241d2c';
    pbox(-hw + 0.03, hw - 0.03, y0 + 0.03, y1 - 0.03, back, f.z - 0.006, '#e8e2d2', 1, null, MATTE);
    for (const [a, b, c, d] of [[-hw, hw, y1 - 0.045, y1], [-hw, hw, y0, y0 + 0.045], [-hw, -hw + 0.045, y0, y1], [hw - 0.045, hw, y0, y1]]) pbox(a, b, c, d, back, back + 0.046, FR, 1, null, GLOSS);
    // the plate under it
    pbox(-0.17, 0.17, y0 - 0.062, y0 - 0.02, back, back + 0.008, '#b8923e', 1.05, null, METAL);
    // the stick on its two hooks: a taped butt, a shaft, and a blade taped black
    const W = (x, y, z) => { const q = P(x, 0, z); return [q[0], q[1], y]; }, sy = y0 - 0.125, z = back + 0.05;
    for (const x of [-hw * 0.6, hw * 0.45]) { pbox(x - 0.008, x + 0.008, sy - 0.03, sy + 0.03, back, back + 0.03, '#8b939a', 1, null, METAL); pbox(x - 0.008, x + 0.008, sy - 0.03, sy - 0.016, back + 0.03, z + 0.022, '#8b939a', 1, null, METAL); }
    rod(K, W(-hw * 0.95, sy, z), W(hw * 0.86, sy, z), 0.0125, '#c9a56a', 1, SATIN);
    rod(K, W(-hw * 0.95, sy, z), W(-hw * 0.78, sy, z), 0.0145, '#efeade', 1, CLOTH);
    rod(K, W(hw * 0.84, sy, z), W(hw * 1.0, sy + 0.06, z), 0.0125, '#c9a56a', 1, SATIN);
    pbox(hw * 0.97, hw * 0.97 + 0.055, sy + 0.05, sy + 0.24, z - 0.007, z + 0.007, '#1b1a1f', 1, null, CLOTH);
  },
  bookingcam(K, F, p) {
    const { pbox, P } = F, h = p.h, W = (x, y, z) => { const q = P(x, 0, z); return [q[0], q[1], y]; }, [u, v] = P(0, 0, -0.04), DK = '#2b2f34';
    // a weighted foot, a pole in two lengths with the collar that sets its height, and the camera on a plate
    K.lathe(u, v, [[0, 0], [0.24, 0], [0.245, 0.02], [0.2, 0.036], [0.05, 0.05], [0.032, 0.07], [0, 0.07]], DK, 1, 28, SATIN);
    K.lathe(u, v, [[0.024, 0.06], [0.024, 0.86]], '#5b636b', 1, 14, METAL);
    K.lathe(u, v, [[0.034, 0.84], [0.036, 0.85], [0.036, 0.91], [0.034, 0.92]], DK, 1, 14, SATIN);
    rod(K, W(0.03, 0.88, -0.04), W(0.085, 0.88, -0.04), 0.008, '#8b939a', 1, METAL);
    K.lathe(u, v, [[0.017, 0.9], [0.017, h - 0.22]], '#a4abb1', 1, 14, METAL);
    pbox(-0.06, 0.06, h - 0.22, h - 0.205, -0.12, 0.04, DK, 1, null, SATIN);
    // the camera: a beige box with a lens in a ring of light, a red lamp, and the lead down the pole
    pbox(-0.095, 0.095, h - 0.205, h - 0.05, -0.15, 0.05, '#b8b2a2', 1, null, SATIN);
    pbox(-0.085, 0.085, h - 0.195, h - 0.06, 0.05, 0.056, '#8f897a', 1, null, SATIN);
    const cy = h - 0.128;
    for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; pbox(Math.cos(a) * 0.056 - 0.0095, Math.cos(a) * 0.056 + 0.0095, cy + Math.sin(a) * 0.056 - 0.0095, cy + Math.sin(a) * 0.056 + 0.0095, 0.056, 0.066, K.lampOn === false ? '#c8c8c0' : '#f6f4ea', K.lampOn === false ? 1 : 1.5, null, K.lampOn === false ? SATIN : GLOW); }
    rod(K, W(0, cy, 0.05), W(0, cy, 0.105), 0.041, '#17191c', 1, SATIN);
    rod(K, W(0, cy, 0.1), W(0, cy, 0.107), 0.031, '#101a2a', 1.3, GLOSS);
    pbox(0.068, 0.08, h - 0.072, h - 0.06, 0.056, 0.06, '#e0302a', 1.5, null, GLOW);
    rod(K, W(0.03, h - 0.2, -0.13), W(0.03, 0.9, -0.075), 0.005, '#17191c', 1, SATIN);
    rod(K, W(0.03, 0.9, -0.075), W(0.02, 0.05, -0.075), 0.005, '#17191c', 1, SATIN);
  },
  slipperbox(K, F, p) {
    const { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, C = '#a9855a', r = rng(p.seed || 3), W = (x, y, z) => { const q = P(x, 0, z); return [q[0], q[1], y]; };
    // an open carton: four thin walls, its flaps folded out, and a strip of tape down the front
    for (const s of [-1, 1]) { pbox(s < 0 ? -hw : hw - 0.008, s < 0 ? -hw + 0.008 : hw, 0, h - 0.06, -hd, hd, C, 0.96, null, MATTE); pbox(-hw, hw, 0, h - 0.06, s < 0 ? -hd : hd - 0.008, s < 0 ? -hd + 0.008 : hd, C, 1, null, MATTE); }
    for (const s of [-1, 1]) K.quad(K.solid, [P(s * hw, h - 0.06, -hd), P(s * hw, h - 0.06, hd), P(s * (hw + 0.1), h - 0.13, hd - 0.01), P(s * (hw + 0.1), h - 0.13, -hd + 0.01)], F.N(s * 0.6, 0.8, 0), K.C('#b8946a', 1), MATTE, null, true);
    K.quad(K.solid, [P(-hw, h - 0.06, hd), P(hw, h - 0.06, hd), P(hw - 0.02, h - 0.12, hd + 0.09), P(-hw + 0.02, h - 0.12, hd + 0.09)], F.N(0, 0.8, 0.6), K.C('#b8946a', 1), MATTE, null, true);
    pbox(-0.03, 0.03, 0, h - 0.06, hd, hd + 0.0015, '#d8c49a', 1.05, null, SATIN);
    // the slippers, pale blue paper, flat in pairs and thrown in any way up
    pbox(-hw + 0.01, hw - 0.01, 0.02, h - 0.14, -hd + 0.01, hd - 0.01, '#9fb6c4', 0.8, null, MATTE);
    for (let i = 0; i < 11; i++) {
      const x = (r() - 0.5) * (p.w - 0.2), z = (r() - 0.5) * (p.d - 0.2), a = r() * Math.PI, l = 0.115, y = h - 0.135 + i * 0.0075, tip = (r() - 0.3) * 0.05;
      K.rounded(...F.alongX(), x - l * Math.abs(Math.cos(a)) - 0.035, x + l * Math.abs(Math.cos(a)) + 0.035, z - l * Math.abs(Math.sin(a)) - 0.035, z + l * Math.abs(Math.sin(a)) + 0.035, y, y + 0.024 + Math.max(0, tip), 0.011, i % 3 ? '#c3d6e0' : '#dfe8ec', 1, CLOTH);
    }
    rod(K, W(-0.1, h - 0.04, 0.02), W(0.06, h - 0.02, -0.05), 0.028, '#cfdfe7', 1, CLOTH);
  },
  heightchart() {},
  cellwall() {},
};
// True when `p` is one of these and has been drawn.
export function drawStationForm(K, F, p) {
  const f = FORMS[p.form];
  if (!f) return false;
  f(K, F, p);
  return true;
}
