// GLASS 2 · PIECES FOR A SET THAT IS A COMMERCIAL KITCHEN. Rows for set-mesh.js's SET_PIECES, first for
// a church hall's kitchen (Cooking Shit With Neil, St Garneau's basement): stainless counters with a deep
// sink and drawers, a six-burner range, a chest freezer with a stencil on its front, a microwave, a
// pantry rack of tins and boxes, a door with a sign on it, notes taped to the cupboards, a wall cross and
// a phone on a tripod. Each row is a label, its fields and a `draw(K, p, set)` in metres. Nothing here
// names a show: every word on a piece is a field.
//
// ⚠ A PIECE'S +x IS THE VIEWER'S LEFT when it faces the cameras (yaw 180).

import { MAT } from './ballpark-mesh.js';

const { GLOSS, METAL, SATIN } = MAT;

const num = (v, d) => (Number.isFinite(+v) && v !== '' && v != null ? +v : d);
const F = (k, label, type = 'number') => ({ k, label, type });
const listOf = (v, d) => { const l = String(v ?? '').split('|').map((s) => s.trim()).filter(Boolean); return l.length ? l : d; };
function rollOf(seed) { let s = ((Math.abs(Math.round(seed)) * 9301 + 49297) % 2147483646) + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

// the piece's frame: x across (the viewer's left), y up from `y`, z out of its front; `lean` tips it about z
function rig(K, p, yaw = 180, lean = 0, at = null) {
  const a = (p.yaw ?? yaw) * Math.PI / 180, fu = Math.sin(a), fv = Math.cos(a), su = -fv, sv = fu;
  const c = Math.cos(lean), s = Math.sin(lean), [u0, v0] = at || p.at, y0 = num(p.y, 0);
  const T = (x, y, z) => [x * c - y * s, x * s + y * c, z];
  const P = (x, y, z) => { const [X, Y, Z] = T(x, y, z); return [u0 + su * X + fu * Z, v0 + sv * X + fv * Z, y0 + Y]; };
  const N = (x, y, z) => { const [X, Y, Z] = T(x, y, z); return K.nrmOf(su * X + fu * Z, Y, sv * X + fv * Z); };
  return { P, N };
}
function face(K, R, pts, n, hex, k = 1, mat = SATIN) { K.quad(K.solid, pts.map((q) => R.P(...q)), R.N(...n), K.C(hex, k), mat, null, k >= 1.25); }
function rbox(K, R, x0, x1, y0, y1, z0, z1, hex, k = 1, mat = SATIN) {
  face(K, R, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], hex, k, mat);
  face(K, R, [[x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0]], [0, -1, 0], hex, k * 0.7, mat);
  face(K, R, [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]], [0, 0, 1], hex, k, mat);
  face(K, R, [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]], [0, 0, -1], hex, k, mat);
  face(K, R, [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [-1, 0, 0], hex, k * 0.92, mat);
  face(K, R, [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]], [1, 0, 0], hex, k * 0.92, mat);
}
// a flat sheet on the piece's front at depth z
const sheet = (K, R, x0, x1, y0, y1, z, hex, k = 1, mat = SATIN) => face(K, R, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, 1], hex, k, mat);

const STEEL = '#b8bcc2', STEEL_DARK = '#7e8288';

export function canteenPieces({ letterOn }) {
  return {
    steel_counter: {
      label: 'Stainless counter (sink, drawers)', fields: [F('w', 'Width'), F('yaw', 'Facing (°)'), F('sink', 'Deep sink at (across, blank for none)'), F('drawers', 'Drawers (0/1)')],
      make: { at: [0, 0], yaw: 180, w: 2, sink: '', drawers: 1 },
      draw(K, p) {
        const w = num(p.w, 2), R = rig(K, p), D = 0.7, H = 0.91, sx = p.sink === '' || p.sink == null ? null : num(p.sink, 0);
        // the top with an upstand at the back, legs and an undershelf of pans and tubs
        rbox(K, R, -w / 2, w / 2, H - 0.04, H, -D, 0, STEEL, 1.08, METAL);
        rbox(K, R, -w / 2, w / 2, H, H + 0.12, -D, -D + 0.03, STEEL, 1.05, METAL);
        for (const x of [-w / 2 + 0.04, w / 2 - 0.08]) for (const z of [-D + 0.04, -0.08]) rbox(K, R, x, x + 0.04, 0, H - 0.04, z, z + 0.04, STEEL_DARK, 1, METAL);
        rbox(K, R, -w / 2 + 0.04, w / 2 - 0.04, 0.16, 0.19, -D + 0.04, -0.04, STEEL_DARK, 0.95, METAL);
        const roll = rollOf(Math.round(w * 100));
        for (let x = -w / 2 + 0.15; x < w / 2 - 0.3; x += 0.35 + roll() * 0.2) rbox(K, R, x, x + 0.22 + roll() * 0.1, 0.19, 0.3 + roll() * 0.12, -D + 0.12, -0.12, roll() > 0.5 ? '#dcdcd4' : STEEL_DARK, 1, roll() > 0.5 ? GLOSS : METAL);
        if (num(p.drawers, 1)) {
          const n = Math.max(1, Math.round(w / 0.6)), dw = w / n;
          for (let i = 0; i < n; i++) {
            const x0 = -w / 2 + i * dw;
            if (sx != null && Math.abs(x0 + dw / 2 - sx) < 0.4) continue;
            rbox(K, R, x0 + 0.02, x0 + dw - 0.02, H - 0.2, H - 0.05, -0.04, 0, '#c4c8ce', 1.05, METAL);
            rbox(K, R, x0 + dw / 2 - 0.08, x0 + dw / 2 + 0.08, H - 0.13, H - 0.11, 0, 0.025, '#e4e6ea', 1.15, METAL);
          }
        }
        if (sx != null) {
          // the bowl, a tall gooseneck tap and a sprayer
          rbox(K, R, sx - 0.32, sx + 0.32, H - 0.32, H - 0.001, -0.6, -0.08, '#8e9298', 0.75, METAL);
          rbox(K, R, sx - 0.34, sx + 0.34, H - 0.34, H - 0.04, -0.62, -0.06, STEEL, 1, METAL);
          rbox(K, R, sx - 0.02, sx + 0.02, H, H + 0.5, -D + 0.05, -D + 0.09, '#d8dade', 1.15, METAL);
          rbox(K, R, sx - 0.02, sx + 0.02, H + 0.46, H + 0.5, -D + 0.05, -0.35, '#d8dade', 1.15, METAL);
          rbox(K, R, sx - 0.015, sx + 0.015, H + 0.32, H + 0.46, -0.37, -0.34, '#d8dade', 1.15, METAL);
        }
      },
    },
    range: {
      label: 'Six-burner range', fields: [F('w', 'Width'), F('yaw', 'Facing (°)'), F('pan', 'A pan on it (0/1)'), F('back', 'Splash back and shelf (0/1)')],
      make: { at: [0, 0], yaw: 180, w: 0.9, pan: 1, back: 1 },
      draw(K, p) {
        const w = num(p.w, 0.9), R = rig(K, p), D = 0.8, H = 0.9;
        rbox(K, R, -w / 2, w / 2, 0.12, H, -D, 0, STEEL, 1.02, METAL);
        rbox(K, R, -w / 2, w / 2, 0, 0.12, -D + 0.05, -0.05, '#2a2a2c', 1, SATIN);
        // the oven door and its bar, the knob rail
        sheet(K, R, -w / 2 + 0.05, w / 2 - 0.05, 0.18, 0.62, 0.002, '#a8acb2', 1, METAL);
        rbox(K, R, -w / 2 + 0.08, w / 2 - 0.08, 0.66, 0.68, 0.02, 0.05, '#e0e2e6', 1.15, METAL);
        rbox(K, R, -w / 2, w / 2, 0.72, H - 0.02, -0.02, 0.04, '#2c2e32', 1, SATIN);
        for (let i = 0; i < 6; i++) rbox(K, R, -w / 2 + (i + 0.5) * w / 6 - 0.025, -w / 2 + (i + 0.5) * w / 6 + 0.025, 0.78, 0.83, 0.04, 0.07, '#1a1a1a', 1, GLOSS);
        // the cast grates: six burners in two rows of three, a splash back and a shelf over it
        rbox(K, R, -w / 2, w / 2, H, H + 0.01, -D, 0, '#1c1c1e', 1, SATIN);
        for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
          const x = -w / 2 + (c + 0.5) * w / 3, z = -D + (r + 0.5) * D / 2;
          rbox(K, R, x - 0.09, x + 0.09, H + 0.01, H + 0.03, z - 0.09, z + 0.09, '#2e2e30', 1, METAL);
          rbox(K, R, x - 0.04, x + 0.04, H + 0.03, H + 0.045, z - 0.04, z + 0.04, '#3a3a3c', 1, METAL);
        }
        if (num(p.back, 1)) {
          rbox(K, R, -w / 2, w / 2, H, H + 0.55, -D - 0.04, -D, STEEL, 1, METAL);
          rbox(K, R, -w / 2, w / 2, H + 0.5, H + 0.53, -D, -D + 0.25, STEEL, 1.05, METAL);
        }
        if (num(p.pan, 1)) {
          const x = -w / 2 + w / 6, z = -D / 4;
          rbox(K, R, x - 0.14, x + 0.14, H + 0.045, H + 0.11, z - 0.14, z + 0.14, '#3a3a3e', 1, METAL);
          rbox(K, R, x - 0.11, x + 0.11, H + 0.1, H + 0.105, z - 0.11, z + 0.11, '#8a5a30', 1, GLOSS);
          rbox(K, R, x + 0.14, x + 0.42, H + 0.08, H + 0.1, z - 0.015, z + 0.015, '#1a1a1a', 1, SATIN);
        }
      },
    },
    chest_freezer: {
      label: 'Chest freezer (with a stencil)', fields: [F('w', 'Width'), F('yaw', 'Facing (°)'), F('text', 'Stencil on the front', 'text'), F('colour', 'Colour', 'text')],
      make: { at: [0, 0], yaw: 180, w: 1.4, text: '', colour: '#ecece6' },
      draw(K, p) {
        const w = num(p.w, 1.4), R = rig(K, p), c = p.colour || '#ecece6', D = 0.72, H = 0.86;
        rbox(K, R, -w / 2, w / 2, 0.05, H - 0.08, -D, 0, c, 1.02, GLOSS);
        rbox(K, R, -w / 2 - 0.01, w / 2 + 0.01, H - 0.08, H, -D - 0.01, 0.01, c, 1.06, GLOSS);
        rbox(K, R, -w / 2 + 0.03, w / 2 - 0.03, 0, 0.05, -D + 0.03, -0.03, '#2a2a2a', 1, SATIN);
        rbox(K, R, -0.12, 0.12, H - 0.13, H - 0.08, 0.01, 0.04, '#9a9a9a', 1.1, METAL);
        sheet(K, R, w / 2 - 0.2, w / 2 - 0.12, H - 0.2, H - 0.15, 0.002, '#3aa83a', 1.4);
        if (p.text) letterOn(K, R, String(p.text), { y: 0.38, z: 0.004, h: 0.07, maxW: w - 0.16, hex: '#2a2a2a', k: 1 });
      },
    },
    microwave: {
      label: 'Microwave', fields: [F('y', 'Stood on (height)'), F('yaw', 'Facing (°)'), F('open', 'Door open (0/1)')],
      make: { at: [0, 0], y: 0.91, yaw: 180, open: 0 },
      draw(K, p) {
        const R = rig(K, p), W = 0.5, Hh = 0.3, D = 0.38;
        rbox(K, R, -W / 2, W / 2, 0, Hh, -D, 0, '#e4e2dc', 1, GLOSS);
        if (num(p.open, 0)) {
          rbox(K, R, -W / 2 + 0.02, W / 2 - 0.14, 0.03, Hh - 0.03, -D + 0.02, -0.001, '#3a3a36', 0.8, SATIN);
          rbox(K, R, W / 2 - 0.16, W / 2 - 0.14, 0.02, Hh - 0.02, 0, 0.34, '#2a2a2a', 1, GLOSS);
        } else {
          sheet(K, R, -W / 2 + 0.03, W / 2 - 0.15, 0.04, Hh - 0.04, 0.002, '#1c1e1c', 1, GLOSS);
          sheet(K, R, -W / 2 + 0.07, W / 2 - 0.19, 0.08, Hh - 0.08, 0.003, '#3a3a2a', 1.1, GLOSS);
        }
        // the keypad and its clock
        sheet(K, R, W / 2 - 0.12, W / 2 - 0.03, Hh - 0.08, Hh - 0.04, 0.002, '#102010', 1, GLOSS);
        sheet(K, R, W / 2 - 0.11, W / 2 - 0.04, Hh - 0.07, Hh - 0.05, 0.003, '#4aff6a', 1.6);
        for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) sheet(K, R, W / 2 - 0.115 + c * 0.03, W / 2 - 0.095 + c * 0.03, 0.04 + r * 0.035, 0.06 + r * 0.035, 0.002, '#b8b6b0', 1);
      },
    },
    pantry_rack: {
      label: 'Pantry rack of tins and boxes', fields: [F('w', 'Width'), F('h', 'Height'), F('yaw', 'Facing (°)'), F('full', 'How full (0 to 1)')],
      make: { at: [0, 0], yaw: 180, w: 1.2, h: 1.8, full: 0.8 },
      draw(K, p) {
        const w = num(p.w, 1.2), h = num(p.h, 1.8), R = rig(K, p), D = 0.45, full = Math.max(0, Math.min(1, num(p.full, 0.8))), roll = rollOf(Math.round(w * 37 + h * 11));
        for (const x of [-w / 2, w / 2 - 0.03]) for (const z of [-D, -0.03]) rbox(K, R, x, x + 0.03, 0, h, z, z + 0.03, STEEL_DARK, 1, METAL);
        const BOX = ['#e0a020', '#c83a2a', '#2a6ab0', '#f0d040', '#3a8a3a', '#d86a20'];
        for (let s = 0; s < 5; s++) {
          const y = 0.08 + s * (h - 0.1) / 4.6;
          rbox(K, R, -w / 2, w / 2, y, y + 0.02, -D, 0, STEEL, 1, METAL);
          for (let x = -w / 2 + 0.05; x < w / 2 - 0.12; ) {
            const tin = roll() > 0.5, bw = tin ? 0.08 : 0.12 + roll() * 0.08;
            if (roll() < full) {
              if (tin) rbox(K, R, x, x + bw, y + 0.02, y + 0.13, -0.2, -0.1, roll() > 0.5 ? '#c8c8cc' : '#b02a2a', 1, METAL);
              else rbox(K, R, x, x + bw, y + 0.02, y + 0.2 + roll() * 0.1, -0.3, -0.06, BOX[(roll() * BOX.length) | 0], 1, SATIN);
            }
            x += bw + 0.02;
          }
        }
      },
    },
    sign_door: {
      label: 'Door with a sign on it', fields: [F('w', 'Width'), F('yaw', 'Facing (°)'), F('text', 'Sign (a | starts a new line)', 'text'), F('colour', 'Colour', 'text'), F('open', 'Open (0/1)')],
      make: { at: [0, 0], yaw: 180, w: 0.9, text: '', colour: '#8a6a48', open: 0 },
      draw(K, p) {
        const w = num(p.w, 0.9), R = rig(K, p), c = p.colour || '#8a6a48', H = 2.05;
        // the frame, then the leaf shut in it or swung back into the room
        for (const [x0, x1, y0, y1] of [[-w / 2 - 0.07, -w / 2, 0, H + 0.07], [w / 2, w / 2 + 0.07, 0, H + 0.07], [-w / 2, w / 2, H, H + 0.07]]) rbox(K, R, x0, x1, y0, y1, -0.03, 0.03, '#e8e4d8', 1, SATIN);
        if (num(p.open, 0)) { rbox(K, R, -w / 2, -w / 2 + 0.045, 0, H, 0.01, w, c, 1, SATIN); sheet(K, R, -w / 2, w / 2, 0, H, -0.02, '#0c0c0c', 1); return; }
        rbox(K, R, -w / 2, w / 2, 0, H, -0.02, 0.02, c, 1, SATIN);
        rbox(K, R, w / 2 - 0.12, w / 2 - 0.05, 0.98, 1.02, 0.02, 0.07, '#d8d0b0', 1.15, METAL);
        rbox(K, R, -w / 2 + 0.06, w / 2 - 0.06, 0.08, 0.3, 0.02, 0.023, '#c8c8c0', 1.1, METAL);
        const lines = listOf(p.text, []);
        if (lines.length) {
          const top = 1.72, lh = 0.06;
          sheet(K, R, -w / 2 + 0.08, w / 2 - 0.08, top - lines.length * lh - 0.06, top + 0.04, 0.024, '#f4f0e0', 1.05);
          lines.forEach((l, i) => letterOn(K, R, l, { y: top - (i + 1) * lh, z: 0.027, h: 0.042, maxW: w - 0.22, hex: '#1a1a3a', k: 1 }));
        }
      },
    },
    taped_notes: {
      label: 'Notes taped up (a | between notes)', fields: [F('w', 'Spread across'), F('y', 'Height'), F('yaw', 'Facing (°)'), F('text', 'Notes, | between', 'text')],
      make: { at: [0, 0], yaw: 180, w: 1.6, y: 1.5, text: '' },
      draw(K, p) {
        const w = num(p.w, 1.6), R = rig(K, p), notes = listOf(p.text, ['PLEASE']), roll = rollOf(notes.join('').length + Math.round(w * 10)), n = notes.length;
        notes.forEach((note, i) => {
          const cx = -w / 2 + (i + 0.5) * w / n, cy = (roll() - 0.5) * 0.14, nw = Math.min(w / n - 0.04, 0.34), nh = 0.22, z = 0.004 + i * 0.001;
          sheet(K, R, cx - nw / 2, cx + nw / 2, cy - nh / 2, cy + nh / 2, z, '#f8f4e4', 1.08);
          sheet(K, R, cx - 0.05, cx + 0.05, cy + nh / 2 - 0.02, cy + nh / 2 + 0.015, z + 0.001, '#d8d4b8', 1.1, GLOSS);
          const words = note.split(/\s+/), rows = [];
          for (const wd of words) { if (rows.length && (rows[rows.length - 1] + ' ' + wd).length <= 14) rows[rows.length - 1] += ' ' + wd; else rows.push(wd); }
          rows.slice(0, 6).forEach((r, j) => letterOn(K, R, r, { cx, y: cy + nh / 2 - 0.05 - j * 0.03, z: z + 0.001, h: 0.02, maxW: nw - 0.03, hex: '#1a2a6a', k: 1 }));
        });
      },
    },
    wall_cross: {
      label: 'Wooden cross on the wall', fields: [F('y', 'Centre height'), F('yaw', 'Facing (°)'), F('h', 'Height')],
      make: { at: [0, 0], yaw: 180, y: 1.9, h: 0.5 },
      draw(K, p) {
        const h = num(p.h, 0.5), R = rig(K, p), c = '#6a4424';
        rbox(K, R, -0.03, 0.03, -h / 2, h / 2, 0, 0.03, c, 1, SATIN);
        rbox(K, R, -h * 0.3, h * 0.3, h * 0.12, h * 0.22, 0, 0.03, c, 1, SATIN);
      },
    },
    phone_tripod: {
      label: 'Phone on a tripod', fields: [F('h', 'Height'), F('yaw', 'Facing (°)')],
      make: { at: [0, 0], yaw: 180, h: 1.45 },
      draw(K, p) {
        const h = num(p.h, 1.45), yaw = p.yaw ?? 180;
        for (let i = 0; i < 3; i++) { const L = rig(K, { ...p, yaw: yaw + i * 120 + 60 }, 180, 0, null); const lean = 0.32; const top = h - 0.12; for (let j = 0; j < 6; j++) { const t0 = j / 6, t1 = (j + 1) / 6; rbox(K, L, -0.012, 0.012, top * t0, top * t1, (1 - t0) * top * Math.tan(lean) - 0.012, (1 - t0) * top * Math.tan(lean) + 0.012, '#1a1a1c', 1, METAL); } }
        const R = rig(K, p);
        rbox(K, R, -0.02, 0.02, h - 0.16, h - 0.06, -0.02, 0.02, '#1a1a1c', 1, METAL);
        rbox(K, R, -0.04, 0.04, h - 0.06, h + 0.1, -0.006, 0.006, '#101012', 1, GLOSS);
        sheet(K, R, -0.036, 0.036, h - 0.055, h + 0.095, -0.007, '#2a3a5a', 1.3, GLOSS);
        sheet(K, R, 0.018, 0.03, h + 0.075, h + 0.087, 0.007, '#ff2a2a', 1.8);
      },
    },
  };
}
