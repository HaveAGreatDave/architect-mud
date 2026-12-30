// ROOM · AN ACTION FILM'S SET PIECES, and the parts of them that move. Rows for set-mesh.js SET_PIECES (a tower's lift
// doors, its vault, its glass, its roof and its ducts, a party, a police line), then `createMovers`, which draws what a
// still set can't: a door on its way open, a pane that may have gone, a police car pulling up, a helicopter.
//
// A piece with a moving part is drawn in two halves. Its frame is in the set's mesh with everything else; its leaves are
// `createMovers`' own, a frame at a time, off how far open the script has it (client/shared/stage-action.js openAt).
// A script or a cue finds a piece by its `pid`.
//
// ⚠ Every door here slides or rolls aside. Nothing in this game hangs on a hinge, the vault included.
// ⚠ A PIECE'S +x IS THE VIEWER'S LEFT when it faces the cameras (yaw 180), and K's points are [u, v, y].

import { MAT, createBatch, vtx, grid, ellipsoid, lin } from './ballpark-mesh.js';
import { box as fbox, turned, courtShoe } from './stage-held.js';
import { PD } from '../../../../shared/pd-colours.js';

const { GLOSS, METAL, SATIN, CLOTH, LEATHER, EMISSIVE, MATTE } = MAT;
const TAU = Math.PI * 2, UNLIT = 40;
const num = (v, d) => (Number.isFinite(+v) && v !== '' && v != null ? +v : d);
const F = (k, label, type = 'number') => ({ k, label, type });
const facingOf = (yaw) => { const a = (yaw || 0) * Math.PI / 180; return [Math.sin(a), Math.cos(a)]; };
const frameOf = (K, p, yaw = 180) => { const [fu, fv] = facingOf(p.yaw ?? yaw); return K.frame(p.at[0], p.at[1], fu, fv); };
function rollOf(seed) { let s = ((Math.abs(Math.round(seed)) * 9301 + 49297) % 2147483646) + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function shade(hex, k) {
  const n = parseInt(String(hex).replace('#', ''), 16), c = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k)));
  return '#' + [c(16), c(8), c(0)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
const arc = (n, a0, a1, fn) => { for (let i = 0; i < n; i++) fn(a0 + (a1 - a0) * i / n, a0 + (a1 - a0) * (i + 1) / n); };
// a glowing face on a piece's front
const glow = (K, fr, x0, x1, y0, y1, z, hex, k = 1.7) => fr.front(K.solid, x0, x1, y0, y1, z, K.C(hex, k), EMISSIVE);
// a flat ring (or a disc, r0 0) standing in a frame's x/y plane, facing its front
function ringZ(K, fr, cx, cy, z, r0, r1, hex, k = 1, n = 28, mat = METAL) {
  arc(n, 0, TAU, (a, b) => K.quad(K.solid, [fr.P(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, z), fr.P(cx + Math.cos(b) * r0, cy + Math.sin(b) * r0, z), fr.P(cx + Math.cos(b) * r1, cy + Math.sin(b) * r1, z), fr.P(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, z)], fr.N(0, 0, 1), K.C(hex, k), mat, null, k >= 1.25));
}
// the inside or outside of a round hole through a wall: a band from z0 to z1
function bandZ(K, fr, cx, cy, r, z0, z1, hex, k = 1, out = -1, n = 28, mat = METAL) {
  arc(n, 0, TAU, (a, b) => { const m = (a + b) / 2; K.quad(K.solid, [fr.P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z0), fr.P(cx + Math.cos(b) * r, cy + Math.sin(b) * r, z0), fr.P(cx + Math.cos(b) * r, cy + Math.sin(b) * r, z1), fr.P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z1)], fr.N(out * Math.cos(m), out * Math.sin(m), 0), K.C(hex, k), mat); });
}
// a tube between two points of a piece's frame
function tube(K, fr, a, b, r, hex, k = 1, n = 8, mat = METAL) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, u = d.map((x) => x / L), e = Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let p = [u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]]; const pl = Math.hypot(...p); p = p.map((x) => x / pl);
  const q = [u[1] * p[2] - u[2] * p[1], u[2] * p[0] - u[0] * p[2], u[0] * p[1] - u[1] * p[0]], at = (c, t) => fr.P(...[0, 1, 2].map((i) => c[i] + (p[i] * Math.cos(t) + q[i] * Math.sin(t)) * r));
  arc(n, 0, TAU, (s, t) => { const m = (s + t) / 2; K.quad(K.solid, [at(a, s), at(b, s), at(b, t), at(a, t)], fr.N(...[0, 1, 2].map((i) => p[i] * Math.cos(m) + q[i] * Math.sin(m))), K.C(hex, k), mat, null, k >= 1.25); });
}

// How deep a lift's or a vault's recess goes back from its face. The set's own back wall is behind it, so the piece
// stands this far out from the wall and is walled in round its sides.
const LIFT_D = 1.25, VAULT_D = 1.7;

export function actionPieces({ letterOn }) {
  return {
    lift_doors: {
      label: 'Lift (its doors open on a car or a shaft)', opens: true,
      fields: [F('w', 'Width'), F('h', 'Height'), F('yaw', 'Facing (°)'), F('wall', 'Wall round it (m each side)'), F('top', 'Wall over it (m)'), F('shaft', 'An empty shaft, no car (1)'), F('floor', 'Floor number', 'text'), F('colour', 'Surround', 'text')],
      make: { at: [0, 0], yaw: 180, w: 1.5, h: 2.25, wall: 0.4, top: 0.7, shaft: 0, floor: '30' },
      draw(K, p, set) {
        const w = num(p.w, 1.5), h = num(p.h, 2.25), wl = num(p.wall, 0.4), top = num(p.top, 0.7), fr = frameOf(K, p), c = p.colour || set.palette?.wall || '#2a2e38', X = w / 2, steel = '#8a929c', D = LIFT_D;
        // the wall it's in, and the box behind it
        fr.pbox(X + 0.1, X + 0.1 + wl, 0, h + top, -D, 0, c, 1, null, SATIN); fr.pbox(-X - 0.1 - wl, -X - 0.1, 0, h + top, -D, 0, c, 1, null, SATIN); fr.pbox(-X - 0.1, X + 0.1, h + 0.1, h + top, -D, 0, c, 1, null, SATIN);
        // the surround, standing proud
        for (const s of [-1, 1]) fr.pbox(s > 0 ? X : -X - 0.12, s > 0 ? X + 0.12 : -X, 0, h, -0.16, 0.05, steel, 1.05, null, METAL);
        fr.pbox(-X - 0.12, X + 0.12, h, h + 0.12, -0.16, 0.05, steel, 1.05, null, METAL);
        // the floor lit over the door, and the call buttons
        fr.pbox(-0.22, 0.22, h + 0.18, h + 0.4, 0, 0.03, '#0c0d10', 1, null, GLOSS);
        letterOn(K, fr, String(p.floor || '30'), { y: h + 0.23, z: 0.034, h: 0.12, hex: '#ff8a3a', k: 2.2 });
        fr.pbox(-X - 0.34, -X - 0.24, 1.0, 1.28, 0, 0.025, steel, 0.8, null, METAL);
        glow(K, fr, -X - 0.315, -X - 0.265, 1.17, 1.22, 0.027, '#ffd890', 1.8); glow(K, fr, -X - 0.315, -X - 0.265, 1.06, 1.11, 0.027, '#5a5a62', 1.3);
        if (+p.shaft) {
          // nothing there but the shaft: black, the cables down the middle and a rail each side
          fr.pbox(-X, X, 0, h + 0.1, -D, -D + 0.02, '#060709', 1, null, MATTE); fr.pbox(-X, X, -0.01, 0.004, -D, -0.17, '#030304', 1, null, MATTE);
          for (const x of [-0.12, 0, 0.12]) tube(K, fr, [x, 0, -0.75], [x, h, -0.75], 0.018, '#3a3c42', 1, 6);
          for (const s of [-1, 1]) fr.pbox(s * (X - 0.06) - 0.03, s * (X - 0.06) + 0.03, 0, h, -0.8, -0.72, '#4a4e56', 1, null, METAL);
        } else {
          // the car: warm panels, a mirror strip, a rail and a lit ceiling
          fr.pbox(-X, X, 0, 0.01, -D, -0.17, '#3a2a22', 1, null, SATIN); fr.pbox(-X, X, 0, h, -D, -D + 0.03, '#7a5c3e', 1, null, SATIN);
          for (const s of [-1, 1]) fr.pbox(s > 0 ? X - 0.03 : -X, s > 0 ? X : -X + 0.03, 0, h, -D, -0.17, '#6a4e34', 1, null, SATIN);
          fr.pbox(-X, X, h - 0.05, h, -D, -0.17, '#d8dce0', 1, null, SATIN); fr.pbox(-X + 0.2, X - 0.2, h - 0.055, h - 0.045, -D + 0.2, -0.4, '#fff2d8', 1.9, null, EMISSIVE);
          tube(K, fr, [-X + 0.1, 0.95, -D + 0.09], [X - 0.1, 0.95, -D + 0.09], 0.02, '#d8c08a', 1.1, 8);
          fr.pbox(-X + 0.12, X - 0.12, 1.15, h - 0.25, -D + 0.03, -D + 0.036, '#aab4bc', 1, null, GLOSS);
        }
      },
    },
    slide_door: {
      label: 'Sliding steel door (a hololock)', opens: true,
      fields: [F('w', 'Width'), F('h', 'Height'), F('yaw', 'Facing (°)'), F('wall', 'Wall round it (m each side)'), F('top', 'Wall over it (m)'), F('glass', 'Glazed (1)'), F('text', 'Lettered on it', 'text'), F('colour', 'Wall', 'text')],
      make: { at: [0, 0], yaw: 180, w: 1.05, h: 2.15, wall: 0.8, top: 0.8, glass: 0, text: '' },
      draw(K, p, set) {
        const w = num(p.w, 1.05), h = num(p.h, 2.15), wl = num(p.wall, 0.8), top = num(p.top, 0.8), X = w / 2, fr = frameOf(K, p), c = p.colour || set.palette?.wall || '#2a2e38', st = '#5a616c';
        fr.pbox(X + 0.08, X + 0.08 + wl, 0, h + top, -0.09, 0.09, c, 1, null, SATIN); fr.pbox(-X - 0.08 - wl, -X - 0.08, 0, h + top, -0.09, 0.09, c, 1, null, SATIN); fr.pbox(-X - 0.08, X + 0.08, h + 0.08, h + top, -0.09, 0.09, c, 1, null, SATIN);
        for (const s of [-1, 1]) fr.pbox(s > 0 ? X : -X - 0.08, s > 0 ? X + 0.08 : -X, 0, h + 0.08, -0.11, 0.11, st, 1, null, METAL);
        fr.pbox(-X, X, h, h + 0.08, -0.11, 0.11, st, 1, null, METAL);
        // the reader beside it
        fr.pbox(-X - 0.26, -X - 0.14, 1.05, 1.3, 0.09, 0.115, '#15171b', 1, null, GLOSS); glow(K, fr, -X - 0.24, -X - 0.16, 1.2, 1.27, 0.117, '#49e0ff', 1.7);
      },
    },
    vault_door: {
      label: 'Vault (a round door that rolls aside)', opens: true,
      fields: [F('r', 'Radius'), F('yaw', 'Facing (°)'), F('w', 'Wall width'), F('h', 'Wall height'), F('gold', 'How full it is (0 to 1)'), F('colour', 'Steel', 'text')],
      make: { at: [0, 0], yaw: 180, r: 1.15, w: 6, h: 3.4, gold: 1 },
      draw(K, p) {
        const r = num(p.r, 1.15), w = num(p.w, 6), h = num(p.h, 3.4), fr = frameOf(K, p), c = p.colour || '#6e7681', cy = r + 0.12, D = VAULT_D, n = 28;
        // the wall with a round hole in it
        arc(n, 0, TAU, (a, b) => {
          const out = (t) => { const x = Math.cos(t), y = Math.sin(t), kx = Math.abs(x) > 1e-6 ? (w / 2) / Math.abs(x) : 1e9, ky = y > 1e-6 ? (h - cy) / y : y < -1e-6 ? cy / -y : 1e9, m = Math.min(kx, ky); return [x * m, cy + y * m]; };
          const A = out(a), B = out(b);
          K.quad(K.solid, [fr.P(Math.cos(a) * r, cy + Math.sin(a) * r, 0), fr.P(Math.cos(b) * r, cy + Math.sin(b) * r, 0), fr.P(B[0], B[1], 0), fr.P(A[0], A[1], 0)], fr.N(0, 0, 1), K.C(c, 0.9), SATIN);
        });
        for (const s of [-1, 1]) fr.pbox(s > 0 ? w / 2 - 0.05 : -w / 2, s > 0 ? w / 2 : -w / 2 + 0.05, 0, h, -D, 0, shade(c, 0.6), 1, null, SATIN);
        bandZ(K, fr, 0, cy, r, -0.4, 0.06, '#c8ccd2', 1.05); ringZ(K, fr, 0, cy, 0.06, r, r + 0.13, '#aab0b8', 1.1);
        arc(16, 0, TAU, (a) => { const x = Math.cos(a) * (r + 0.065), y = cy + Math.sin(a) * (r + 0.065); fr.pbox(x - 0.022, x + 0.022, y - 0.022, y + 0.022, 0.06, 0.085, '#5a6068', 1, null, METAL); });
        // plates and rivets, and the rail the door runs along
        for (let x = -w / 2 + 0.75; x < w / 2; x += 1.5) if (Math.abs(x) > r + 0.25) { fr.pbox(x - 0.012, x + 0.012, 0, h, 0, 0.012, shade(c, 0.6), 1, null, METAL); for (let y = 0.25; y < h; y += 0.35) for (const s of [-1, 1]) fr.pbox(x + s * 0.09 - 0.018, x + s * 0.09 + 0.018, y - 0.018, y + 0.018, 0, 0.016, shade(c, 1.25), 1, null, METAL); }
        fr.pbox(-w / 2, w / 2, 0, 0.06, 0.08, 0.48, '#3a3e46', 1, null, METAL); for (let x = -w / 2 + 0.1; x < w / 2; x += 0.18) fr.pbox(x - 0.03, x + 0.03, 0.06, 0.1, 0.12, 0.44, '#5a6068', 1, null, METAL);
        // inside: walls of deposit boxes, gold on the floor and gold light
        const gold = '#e8b440', g = num(p.gold, 1), roll = rollOf(41);
        fr.pbox(-w / 2, w / 2, 0, h, -D, -D + 0.05, '#4a4030', 1, null, SATIN); fr.pbox(-w / 2, w / 2, 0, 0.02, -D, 0, '#2e2820', 1, null, SATIN); fr.pbox(-w / 2, w / 2, h - 0.02, h, -D, 0, '#5a4c34', 1, null, SATIN);
        for (let x = -1.7; x < 1.65; x += 0.34) for (let y = 0.15; y < 2.5; y += 0.22) { fr.pbox(x + 0.012, x + 0.328, y + 0.012, y + 0.208, -D + 0.05, -D + 0.085, roll() < 0.2 ? '#a8925c' : '#8c7a50', 1, null, METAL); fr.pbox(x + 0.15, x + 0.19, y + 0.09, y + 0.13, -D + 0.085, -D + 0.1, '#d8c08a', 1.1, null, METAL); }
        const rows = Math.round(5 * g);
        for (const [bx, bw] of [[-0.62, 5], [0.55, 6]]) for (let j = 0; j < rows; j++) for (let i = 0; i < bw - (j >> 1); i++) for (let q = 0; q < 2; q++) { const x = bx + (i - (bw - (j >> 1)) / 2) * 0.115, z = -D + 0.42 + q * 0.27 + (j % 2) * 0.02; fr.pbox(x, x + 0.1, 0.02 + j * 0.075, 0.085 + j * 0.075, z, z + 0.25, gold, 1.05 + 0.15 * roll(), null, METAL); }
        fr.pbox(-1.0, 1.0, h - 0.05, h - 0.03, -D + 0.3, -0.5, '#ffdc8a', 2, null, EMISSIVE);
      },
    },
    pane: {
      label: 'Pane of glass (it can break)', breaks: true,
      fields: [F('w', 'Width'), F('h', 'Height'), F('y', 'Off the floor (m)'), F('yaw', 'Facing (°)'), F('bars', 'Panes across'), F('frame', 'Frame (1)'), F('tint', 'Tint', 'text'), F('colour', 'Frame colour', 'text')],
      make: { at: [0, 0], yaw: 180, w: 3, h: 2.6, y: 0, bars: 2, frame: 1, tint: '#9cc8d4' },
      draw(K, p) {
        if (p.frame === 0) return;
        const w = num(p.w, 3), h = num(p.h, 2.6), y = num(p.y, 0), n = Math.max(1, Math.round(num(p.bars, 2))), fr = frameOf(K, p), c = p.colour || '#2c3038', T = 0.045;
        fr.pbox(-w / 2 - T, w / 2 + T, y - T, y, -0.05, 0.05, c, 1, null, METAL); fr.pbox(-w / 2 - T, w / 2 + T, y + h, y + h + T, -0.05, 0.05, c, 1, null, METAL);
        for (let i = 0; i <= n; i++) { const x = -w / 2 + (w * i) / n; fr.pbox(x - T / 2, x + T / 2, y, y + h, -0.05, 0.05, c, 1, null, METAL); }
      },
    },
    helipad: {
      label: 'Helipad (a painted ring, an H and edge lights)',
      fields: [F('r', 'Radius'), F('yaw', 'H faces (°)'), F('colour', 'Paint', 'text'), F('text', 'Lettered under the H', 'text')], make: { at: [0, 5], r: 3.6, yaw: 180, colour: '#e8e4d4', text: '' },
      draw(K, p) {
        const r = num(p.r, 3.6), fr = frameOf(K, p), c = p.colour || '#e8e4d4', y = 0.006;
        const flat = (x0, x1, z0, z1, hex, yy = y) => K.quad(K.solid, [fr.P(x0, yy, z0), fr.P(x1, yy, z0), fr.P(x1, yy, z1), fr.P(x0, yy, z1)], [0, 1, 0], K.C(hex), MATTE);
        arc(48, 0, TAU, (a, b) => { const P = (t, q) => fr.P(Math.cos(t) * q, y, Math.sin(t) * q); K.quad(K.solid, [P(a, r - 0.2), P(b, r - 0.2), P(b, r), P(a, r)], [0, 1, 0], K.C(c), MATTE); K.quad(K.solid, [P(a, r + 0.02), P(b, r + 0.02), P(b, r + 0.24), P(a, r + 0.24)], [0, 1, 0], K.C('#a02a24'), MATTE); });
        const H = r * 0.42; flat(-H * 0.75, -H * 0.42, -H, H, c); flat(H * 0.42, H * 0.75, -H, H, c); flat(-H * 0.42, H * 0.42, -H * 0.17, H * 0.17, c);
        for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, x = Math.cos(a) * (r + 0.42), z = Math.sin(a) * (r + 0.42); fr.pbox(x - 0.07, x + 0.07, 0, 0.05, z - 0.07, z + 0.07, '#24262c', 1, null, METAL); fr.pbox(x - 0.045, x + 0.045, 0.05, 0.1, z - 0.045, z + 0.045, i % 2 ? '#7affb0' : '#fff0c0', 2.2, null, EMISSIVE); }
      },
    },
    roof_edge: {
      label: 'Roof parapet', fields: [F('w', 'Length'), F('h', 'Height'), F('yaw', 'Facing (°)'), F('lamps', 'Red lamps'), F('colour', 'Colour', 'text')], make: { at: [0, 0], yaw: 180, w: 8, h: 0.55, lamps: 3, colour: '#4a4e58' },
      draw(K, p) {
        const w = num(p.w, 8), h = num(p.h, 0.55), n = Math.round(num(p.lamps, 3)), fr = frameOf(K, p), c = p.colour || '#4a4e58';
        fr.pbox(-w / 2, w / 2, 0, h, -0.16, 0.12, c, 1, null, MATTE); fr.pbox(-w / 2, w / 2, h, h + 0.06, -0.2, 0.17, shade(c, 1.35), 1, null, SATIN);
        for (let x = -w / 2 + 1; x < w / 2; x += 1.6) fr.pbox(x - 0.01, x + 0.01, 0, h, 0.12, 0.126, shade(c, 0.6), 1, null, MATTE);
        for (let i = 0; i < n; i++) { const x = ((i + 0.5) / n - 0.5) * w; fr.pbox(x - 0.03, x + 0.03, h + 0.06, h + 0.2, -0.04, 0.02, '#2a2c32', 1, null, METAL); K.ball(...fr.P(x, 0, -0.01).slice(0, 2), h + 0.25, 0.055, '#ff3a2a', 2.2, 10); }
      },
    },
    roof_plant: {
      label: 'Roof plant (a cooler with its fan)', fields: [F('w', 'Width'), F('h', 'Height'), F('depth', 'Depth'), F('yaw', 'Facing (°)'), F('colour', 'Colour', 'text')], make: { at: [0, 0], yaw: 180, w: 1.8, h: 1.4, depth: 1.1, colour: '#7c838c' },
      draw(K, p) {
        const w = num(p.w, 1.8), h = num(p.h, 1.4), d = num(p.depth, 1.1), fr = frameOf(K, p), c = p.colour || '#7c838c', r = Math.min(w, h) * 0.34;
        for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) fr.pbox(x - 0.05, x + 0.05, 0, 0.14, -d / 2, d / 2, '#2a2c30', 1, null, MATTE);
        fr.pbox(-w / 2, w / 2, 0.14, h, -d / 2, d / 2, c, 1, null, SATIN); fr.pbox(-w / 2 - 0.02, w / 2 + 0.02, h, h + 0.05, -d / 2 - 0.02, d / 2 + 0.02, shade(c, 1.2), 1, null, SATIN);
        const cx = -w * 0.18, cy = 0.14 + (h - 0.14) / 2; ringZ(K, fr, cx, cy, d / 2 + 0.004, 0, r, '#14161a', 1, 24, MATTE); ringZ(K, fr, cx, cy, d / 2 + 0.03, r, r + 0.05, shade(c, 0.8), 1);
        for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + 0.3; K.quad(K.solid, [fr.P(cx, cy, d / 2 + 0.012), fr.P(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92, d / 2 + 0.01), fr.P(cx + Math.cos(a + 0.6) * r * 0.92, cy + Math.sin(a + 0.6) * r * 0.92, d / 2 + 0.03), fr.P(cx, cy, d / 2 + 0.012)], fr.N(0, 0, 1), K.C('#565c66'), METAL); }
        for (let i = 1; i < 4; i++) ringZ(K, fr, cx, cy, d / 2 + 0.034, r * i / 4 - 0.006, r * i / 4 + 0.006, '#9aa0a8', 1, 24);
        for (let y = 0.3; y < h - 0.12; y += 0.09) fr.pbox(w * 0.24, w / 2 - 0.08, y, y + 0.04, d / 2, d / 2 + 0.02, shade(c, 0.6), 1, null, METAL);
      },
    },
    mast: {
      label: 'Aerial mast', fields: [F('h', 'Height')], make: { at: [0, 0], h: 4 },
      draw(K, p) {
        const h = num(p.h, 4), fr = frameOf(K, p), g = '#8a9098';
        for (let i = 0; i < 3; i++) { const a = i / 3 * TAU, r0 = 0.26, r1 = 0.08; tube(K, fr, [Math.cos(a) * r0, 0, Math.sin(a) * r0], [Math.cos(a) * r1, h, Math.sin(a) * r1], 0.022, g, 1, 6); }
        for (let y = 0.3; y < h - 0.1; y += 0.42) for (let i = 0; i < 3; i++) { const q = (t, yy) => { const r = 0.26 - 0.18 * yy / h; return [Math.cos(t) * r, yy, Math.sin(t) * r]; }; tube(K, fr, q(i / 3 * TAU, y), q((i + 1) / 3 * TAU, Math.min(h, y + 0.3)), 0.011, g, 0.9, 5); }
        K.ball(p.at[0], p.at[1], h + 0.07, 0.075, '#ff3a2a', 2.4, 10);
        for (const [y, s] of [[h * 0.72, 1], [h * 0.55, -1]]) K.lathe(p.at[0] + s * 0.24, p.at[1] - 0.05, [[0, y - 0.19], [0.13, y - 0.13], [0.19, y], [0.13, y + 0.13], [0, y + 0.19]], '#c8ccd2', 1, 12, SATIN);
      },
    },
    duct_run: {
      label: 'Air duct, cut open along its side', fields: [F('w', 'Length'), F('h', 'Height'), F('depth', 'Depth'), F('grilles', 'Lit grilles in the floor')], make: { at: [0, 3], w: 9, h: 1.15, depth: 1.2, grilles: 2 },
      draw(K, p) {
        const w = num(p.w, 9), h = num(p.h, 1.15), d = num(p.depth, 1.2), n = Math.round(num(p.grilles, 2)), fr = K.frame(p.at[0], p.at[1], 0, -1), c = '#8f979f';
        fr.pbox(-w / 2, w / 2, -0.04, 0, -d / 2, d / 2, c, 0.95, null, METAL); fr.pbox(-w / 2, w / 2, h, h + 0.04, -d / 2, d / 2, c, 0.8, null, METAL); fr.pbox(-w / 2, w / 2, 0, h, -d / 2 - 0.04, -d / 2, c, 0.9, null, METAL);
        // each length of it flanged to the next, and pressed with a cross to stiffen it
        for (let x = -w / 2; x <= w / 2 + 0.01; x += 1.15) { fr.pbox(x - 0.03, x + 0.03, 0, 0.035, -d / 2, d / 2, shade(c, 0.75), 1, null, METAL); fr.pbox(x - 0.03, x + 0.03, h - 0.035, h, -d / 2, d / 2, shade(c, 0.6), 1, null, METAL); fr.pbox(x - 0.03, x + 0.03, 0, h, -d / 2, -d / 2 + 0.035, shade(c, 0.75), 1, null, METAL); for (const y of [0.2, 0.55, 0.9]) if (y < h) fr.pbox(x - 0.014, x + 0.014, y - 0.014, y + 0.014, -d / 2 + 0.035, -d / 2 + 0.05, '#c8ccd2', 1.1, null, METAL);
          if (x + 1.15 <= w / 2 + 0.01) for (const s of [-1, 1]) tube(K, fr, [x + 0.08, s > 0 ? 0.06 : h - 0.06, -d / 2 + 0.002], [x + 1.07, s > 0 ? h - 0.06 : 0.06, -d / 2 + 0.002], 0.009, shade(c, 1.15), 1, 5); }
        for (let i = 0; i < n; i++) { const x = ((i + 0.5) / n - 0.5) * w * 0.8; fr.pbox(x - 0.3, x + 0.3, 0, 0.012, -0.24, 0.24, '#ffe0a0', 1.8, null, EMISSIVE); for (let q = -0.26; q <= 0.27; q += 0.065) fr.pbox(x + q - 0.012, x + q + 0.012, 0.012, 0.028, -0.26, 0.26, '#3a3e44', 1, null, METAL); }
      },
    },
    lift_shaft: {
      label: 'Lift shaft (rails, cables, a ladder, doors at each floor)', fields: [F('w', 'Width'), F('h', 'Height'), F('floors', 'Floors shown'), F('from', 'Lowest floor')], make: { at: [0, 6], w: 5, h: 12, floors: 4, from: 27 },
      draw(K, p) {
        const w = num(p.w, 5), h = num(p.h, 12), n = Math.max(1, Math.round(num(p.floors, 4))), fr = frameOf(K, p), c = '#54524e', roll = rollOf(17);
        fr.pbox(-w / 2, w / 2, 0, h, -0.2, 0, c, 1, null, MATTE);
        for (let y = 0; y < h; y += 1.5) { fr.pbox(-w / 2, w / 2, y - 0.012, y + 0.012, 0, 0.006, shade(c, 0.6), 1, null, MATTE); for (let i = 0; i < 3; i++) { const x = (roll() - 0.5) * w * 0.9, y1 = y + roll() * 1.2; fr.pbox(x, x + 0.1 + roll() * 0.3, y1, y1 + 0.05 + roll() * 0.4, 0, 0.004, shade(c, 0.82), 1, null, MATTE); } }
        // the guide rails on their brackets, the ladder and the hoist cables
        for (const x of [-w * 0.32, w * 0.32]) { fr.pbox(x - 0.05, x + 0.05, 0, h, 0.12, 0.17, '#7a828c', 1, null, METAL); fr.pbox(x - 0.012, x + 0.012, 0, h, 0.17, 0.26, '#8a929c', 1, null, METAL); for (let y = 0.6; y < h; y += 1.5) fr.pbox(x - 0.16, x + 0.16, y - 0.06, y + 0.06, 0, 0.12, '#3e434b', 1, null, METAL); }
        for (const x of [-0.2, 0.2]) tube(K, fr, [w * 0.44 + x, 0, 0.16], [w * 0.44 + x, h, 0.16], 0.02, '#b89a3a', 1, 7);
        for (let y = 0.25; y < h; y += 0.3) tube(K, fr, [w * 0.44 - 0.2, y, 0.16], [w * 0.44 + 0.2, y, 0.16], 0.014, '#b89a3a', 1, 6);
        for (const x of [-0.18, -0.06, 0.06, 0.18]) tube(K, fr, [x, 0, 0.75], [x, h, 0.75], 0.016, '#2c2e33', 1, 6);
        // the landing doors, seen from the back, the floor stencilled on each
        const step = h / n;
        for (let i = 0; i < n; i++) { const y = i * step + 0.15; fr.pbox(-0.85, 0.85, y, y + 2.2, 0, 0.05, '#4e555f', 1, null, METAL); fr.pbox(-0.012, 0.012, y, y + 2.2, 0.05, 0.056, '#14161a', 1, null, MATTE); fr.pbox(-1.0, 1.0, y - 0.1, y, 0, 0.32, '#3a3e46', 1, null, METAL); for (const s of [-1, 1]) for (const q of [0.5, 1.6]) fr.pbox(s * 0.45 - 0.3, s * 0.45 + 0.3, y + q, y + q + 0.05, 0.05, 0.08, '#626a75', 1, null, METAL);
          letterOn(K, fr, String(Math.round(num(p.from, 27)) + i), { cx: -1.5, y: y + 0.9, z: 0.01, h: 0.5, hex: '#d8c878', k: 1 }); fr.pbox(1.2, 1.32, y + 2.1, y + 2.3, 0, 0.1, '#2a2c30', 1, null, METAL); glow(K, fr, 1.215, 1.305, y + 2.115, y + 2.285, 0.104, '#ffb060', 2); }
      },
    },
    lift_roof: {
      label: 'Roof of a lift car (stand on it in a shaft)', fields: [F('w', 'Width'), F('depth', 'Depth'), F('y', 'Height of its roof')], make: { at: [0, 4], w: 2.6, depth: 2, y: 0.3 },
      draw(K, p) {
        const w = num(p.w, 2.6), d = num(p.depth, 2), y = num(p.y, 0.3), fr = frameOf(K, p), c = '#5a626c';
        fr.pbox(-w / 2, w / 2, 0, y, -d / 2, d / 2, c, 1, null, METAL); fr.pbox(-w / 2, w / 2, y, y + 0.07, -d / 2, -d / 2 + 0.09, '#d0a020', 1, null, METAL); fr.pbox(-w / 2, w / 2, y, y + 0.07, d / 2 - 0.09, d / 2, '#d0a020', 1, null, METAL);
        fr.pbox(-0.32, 0.32, y, y + 0.035, 0.15, 0.75, '#3a3f47', 1, null, METAL); fr.pbox(-0.1, 0.1, y + 0.035, y + 0.06, 0.4, 0.46, '#b0b6be', 1, null, METAL);
        fr.pbox(-w / 2 + 0.1, w / 2 - 0.1, y, y + 0.16, -0.16, 0.1, '#474d56', 1, null, METAL); fr.pbox(w * 0.22, w * 0.42, y, y + 0.3, -d * 0.4, -d * 0.18, '#7a3a2a', 1, null, SATIN);
      },
    },
    banner: {
      label: 'Hanging banner', fields: [F('text', 'Says', 'text'), F('w', 'Width'), F('h', 'Height'), F('y', 'Bottom edge (m)'), F('yaw', 'Facing (°)'), F('colour', 'Cloth', 'text'), F('ink', 'Lettering', 'text')], make: { at: [0, 0], yaw: 180, text: 'HAPPY YEAR END', w: 5, h: 0.8, y: 2.3, colour: '#8a1f2a', ink: '#ffe6a8' },
      draw(K, p) {
        const w = num(p.w, 5), h = num(p.h, 0.8), y = num(p.y, 2.3), fr = frameOf(K, p), n = 20, sag = (x) => 0.1 * h * (1 - (2 * x / w) ** 2), z = (x) => 0.03 * Math.sin(x * 4.1);
        for (let i = 0; i < n; i++) { const a = -w / 2 + w * i / n, b = a + w / n; K.quad(K.solid, [fr.P(a, y - sag(a), z(a)), fr.P(b, y - sag(b), z(b)), fr.P(b, y + h - sag(b), z(b)), fr.P(a, y + h - sag(a), z(a))], fr.N(-0.12 * Math.cos(a * 4.1), 0, 1), K.C(p.colour || '#8a1f2a'), CLOTH); }
        for (const s of [-1, 1]) tube(K, fr, [s * w / 2, y + h, 0], [s * (w / 2 + 0.3), y + h + 0.5, 0], 0.008, '#d8d0c0', 1, 5);
        letterOn(K, fr, String(p.text || ''), { y: y + h * 0.24, z: 0.05, h: h * 0.42, maxW: w * 0.9, hex: p.ink || '#ffe6a8', k: 1.15 });
      },
    },
    party_table: {
      label: 'Party table (cloth, bottles, a bowl of punch)', fields: [F('w', 'Width'), F('depth', 'Depth'), F('yaw', 'Facing (°)'), F('mess', 'After the party (0 to 1)')], make: { at: [0, 0], yaw: 180, w: 2.4, depth: 0.8, mess: 0 },
      draw(K, p) {
        const w = num(p.w, 2.4), d = num(p.depth, 0.8), fr = frameOf(K, p), roll = rollOf(p.at[0] * 7 + p.at[1] * 13 + 5), H = 0.78, mess = num(p.mess, 0);
        fr.pbox(-w / 2, w / 2, 0.06, H, -d / 2, d / 2, '#e8e2d4', 1, null, CLOTH); fr.pbox(-w / 2 - 0.02, w / 2 + 0.02, H, H + 0.012, -d / 2 - 0.02, d / 2 + 0.02, '#f4efe2', 1, null, CLOTH); fr.pbox(-w / 2 - 0.004, w / 2 + 0.004, H - 0.3, H - 0.24, d / 2, d / 2 + 0.004, '#c89a3a', 1, null, CLOTH);
        const at = (x, z) => fr.P(x, 0, z).slice(0, 2), Y = H + 0.012;
        for (let i = 0; i < 5; i++) { const [u, v] = at(-w * 0.42 + i * 0.13 + roll() * 0.04, -d * 0.2 + roll() * 0.12); if (roll() > mess) K.lathe(u, v, [[0, Y], [0.038, Y], [0.038, Y + 0.17], [0.014, Y + 0.24], [0.013, Y + 0.31], [0, Y + 0.31]], ['#1f4a2c', '#6a1a22', '#b8923a'][i % 3], 1, 10, GLOSS); }
        const [bu, bv] = at(w * 0.02, 0); K.lathe(bu, bv, [[0, Y], [0.09, Y], [0.05, Y + 0.05], [0.17, Y + 0.12], [0.22, Y + 0.23], [0.2, Y + 0.23], [0.15, Y + 0.17], [0, Y + 0.17]], '#c8d4dc', 1, 18, GLOSS); K.lathe(bu, bv, [[0.18, Y + 0.2], [0, Y + 0.205]], '#d8402a', 1.1, 18, GLOSS);
        for (let i = 0; i < 9; i++) { const [u, v] = at(w * (0.14 + 0.32 * roll()), (roll() - 0.5) * d * 0.7); K.lathe(u, v, [[0, Y], [0.03, Y], [0.005, Y + 0.012], [0.005, Y + 0.08], [0.03, Y + 0.11], [0.034, Y + 0.17], [0.03, Y + 0.17], [0, Y + 0.12]], roll() < 0.5 ? '#e8d890' : '#d8e4ea', 1, 9, GLOSS); }
        for (let i = 0; i < 2; i++) { const [u, v] = at(-w * 0.05 - i * 0.34, d * 0.22); K.lathe(u, v, [[0, Y], [0.14, Y + 0.012], [0, Y + 0.014]], '#d8d4c8', 1, 14, GLOSS); for (let q = 0; q < 7; q++) { const a = roll() * TAU, r = roll() * 0.09; K.ball(u + Math.cos(a) * r, v + Math.sin(a) * r, Y + 0.035, 0.024, ['#c87a3a', '#8a3a2a', '#d8b05a'][q % 3], 1, 7, MATTE); } }
      },
    },
    balloons: {
      label: 'Balloons on strings', fields: [F('n', 'How many'), F('h', 'Height')], make: { at: [0, 0], n: 7, h: 2.3 },
      draw(K, p) {
        const n = Math.round(num(p.n, 7)), h = num(p.h, 2.3), roll = rollOf(p.at[0] * 19 + p.at[1] * 3 + 2), fr = K.frame(p.at[0], p.at[1], 0, -1);
        fr.pbox(-0.06, 0.06, 0, 0.09, -0.06, 0.06, '#3a3028', 1, null, SATIN);
        for (let i = 0; i < n; i++) { const a = i / n * TAU + roll(), r = 0.1 + roll() * 0.3, y = h - 0.5 + roll() * 0.6, x = Math.cos(a) * r, z = Math.sin(a) * r, c = ['#c8323a', '#e8b440', '#e8e4da', '#3a5a9a'][i % 4]; tube(K, fr, [0, 0.09, 0], [x, y - 0.16, z], 0.004, '#d8d0c0', 1, 4); K.lathe(p.at[0] + x * -1, p.at[1] - z, [[0, y - 0.17], [0.02, y - 0.155], [0.085, y - 0.08], [0.13, y + 0.02], [0.11, y + 0.11], [0.05, y + 0.165], [0, y + 0.175]], c, 1.05, 14, GLOSS); }
      },
    },
    cubicles: {
      label: 'Open-plan desks (low partitions, lit screens)', fields: [F('n', 'Desks across'), F('yaw', 'Facing (°)'), F('dark', 'Screens off (1)'), F('colour', 'Partitions', 'text')], make: { at: [0, 0], yaw: 180, n: 3, dark: 0, colour: '#5a6a78' },
      draw(K, p) {
        const n = Math.max(1, Math.round(num(p.n, 3))), fr = frameOf(K, p), c = p.colour || '#5a6a78', W = 1.55, roll = rollOf(p.at[0] * 5 + p.at[1] * 23 + 9);
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * W;
          fr.pbox(x - W / 2 + 0.03, x + W / 2 - 0.03, 0.7, 0.735, -0.34, 0.34, '#b8b0a0', 1, null, SATIN); for (const s of [-1, 1]) fr.pbox(x + s * (W / 2 - 0.09) - 0.02, x + s * (W / 2 - 0.09) + 0.02, 0, 0.7, -0.3, 0.3, '#4a4e56', 1, null, SATIN);
          fr.pbox(x - 0.05, x + 0.05, 0.735, 0.86, -0.13, -0.09, '#1c1e24', 1, null, SATIN); fr.pbox(x - 0.27, x + 0.27, 0.86, 1.18, -0.14, -0.105, '#1c1e24', 1, null, SATIN);
          if (!+p.dark) { const sc = ['#3a8ad0', '#2aa088', '#8a9ad0'][i % 3]; fr.pbox(x - 0.25, x + 0.25, 0.88, 1.16, -0.145, -0.141, sc, 1.6, null, EMISSIVE); }
          fr.pbox(x - 0.2, x + 0.2, 0.735, 0.75, 0.06, 0.19, '#2a2c32', 1, null, SATIN); fr.pbox(x + 0.34, x + 0.55, 0.735, 0.755 + roll() * 0.09, -0.1, 0.2, '#e8e2d0', 1, null, MATTE); K.lathe(...fr.P(x - 0.42, 0, 0.1).slice(0, 2), [[0, 0.735], [0.036, 0.735], [0.04, 0.82], [0.034, 0.82], [0, 0.75]], ['#c84a3a', '#e8e4da', '#3a6a9a'][i % 3], 1, 10, GLOSS);
        }
        for (let i = 0; i <= n; i++) { const x = (i - n / 2) * W; fr.pbox(x - 0.025, x + 0.025, 0, 1.22, -0.5, 0.42, c, 1, null, CLOTH); fr.pbox(x - 0.03, x + 0.03, 1.22, 1.25, -0.5, 0.42, '#c8ccd2', 1, null, METAL); }
        fr.pbox(-n * W / 2, n * W / 2, 0, 1.22, -0.52, -0.47, c, 0.95, null, CLOTH); fr.pbox(-n * W / 2, n * W / 2, 1.22, 1.25, -0.525, -0.465, '#c8ccd2', 1, null, METAL);
      },
    },
    lobby_desk: {
      label: 'Reception desk (stone, a lit name)', fields: [F('w', 'Width'), F('yaw', 'Facing (°)'), F('text', 'Lettered on it', 'text'), F('colour', 'Stone', 'text')], make: { at: [0, 0], yaw: 180, w: 3.2, text: 'THE SOLENNE', colour: '#4a4650' },
      draw(K, p) {
        const w = num(p.w, 3.2), fr = frameOf(K, p), c = p.colour || '#4a4650';
        fr.pbox(-w / 2, w / 2, 0, 1.06, 0.12, 0.34, c, 1, null, GLOSS); fr.pbox(-w / 2 - 0.06, w / 2 + 0.06, 1.06, 1.11, 0.02, 0.42, shade(c, 1.5), 1, null, GLOSS); fr.pbox(-w / 2, w / 2, 0.72, 0.76, -0.4, 0.12, '#6a5238', 1, null, SATIN);
        for (const s of [-1, 1]) fr.pbox(s > 0 ? w / 2 - 0.1 : -w / 2, s > 0 ? w / 2 : -w / 2 + 0.1, 0, 1.06, -0.4, 0.34, c, 1, null, GLOSS); fr.pbox(-w / 2, w / 2, 0, 0.05, 0.34, 0.37, '#ffdca0', 1.7, null, EMISSIVE);
        letterOn(K, fr, String(p.text || ''), { y: 0.5, z: 0.352, h: 0.2, maxW: w * 0.8, hex: '#ffe2b0', k: 1.7 });
        fr.pbox(-0.75, -0.25, 0.76, 1.08, -0.16, -0.12, '#1c1e24', 1, null, SATIN); fr.pbox(-0.73, -0.27, 0.79, 1.06, -0.165, -0.161, '#4aa0d8', 1.6, null, EMISSIVE);
      },
    },
    police_barrier: {
      label: 'Police barrier', fields: [F('w', 'Width'), F('yaw', 'Facing (°)'), F('text', 'Says', 'text')], make: { at: [0, 0], yaw: 180, w: 2.2, text: 'SPECTER-PD LINE' },
      draw(K, p) {
        const w = num(p.w, 2.2), fr = frameOf(K, p);
        for (const s of [-1, 1]) for (const z of [-0.22, 0.22]) tube(K, fr, [s * (w / 2 - 0.2), 0.95, 0], [s * (w / 2 - 0.2), 0, z], 0.022, '#c8ccd2', 1, 6);
        fr.pbox(-w / 2, w / 2, 0.76, 0.98, -0.018, 0.018, PD.purple, 1.1, null, SATIN); letterOn(K, fr, String(p.text || ''), { y: 0.81, z: 0.022, h: 0.11, maxW: w * 0.84, hex: '#f0eaff', k: 1.3 });
        for (let x = -w / 2; x < w / 2 - 0.05; x += 0.24) K.quad(K.solid, [fr.P(x, 0.45, 0.019), fr.P(x + 0.12, 0.45, 0.019), fr.P(x + 0.2, 0.57, 0.019), fr.P(x + 0.08, 0.57, 0.019)], fr.N(0, 0, 1), K.C('#e8e4da'), SATIN); fr.pbox(-w / 2, w / 2, 0.45, 0.57, -0.018, 0.017, PD.black, 1, null, SATIN);
      },
    },
    drill_rig: {
      label: 'Vault drill on its stand', fields: [F('yaw', 'Facing (°)')], make: { at: [0, 0], yaw: 0 },
      draw(K, p) {
        const fr = frameOf(K, p, 0), y = 1.25;
        for (const [x, z] of [[-0.35, -0.5], [0.35, -0.5], [0, 0.35]]) tube(K, fr, [0, 1.05, -0.1], [x, 0, z], 0.03, '#d0a020', 1, 7);
        fr.pbox(-0.16, 0.16, y - 0.2, y + 0.16, -0.5, 0.2, '#b8442a', 1, null, SATIN); fr.pbox(-0.12, 0.12, y + 0.16, y + 0.21, -0.4, 0.1, '#2a2c30', 1, null, METAL); for (const [z0, z1, r] of [[0.2, 0.36, 0.09], [0.36, 0.44, 0.06], [0.44, 0.95, 0.028]]) tube(K, fr, [0, y, z0], [0, y, z1], r, '#9aa2ac', 1.05, 12);
        for (const s of [-1, 1]) tube(K, fr, [s * 0.16, y, -0.3], [s * 0.36, y + 0.06, -0.36], 0.02, '#1c1e22', 1, 6); tube(K, fr, [0, y - 0.1, -0.5], [0.25, 0.1, -0.9], 0.02, '#16171a', 1, 6); tube(K, fr, [0.25, 0.02, -0.9], [1.6, 0.02, -1.0], 0.02, '#16171a', 1, 6);
        fr.pbox(-0.06, 0.0, y + 0.02, y + 0.08, -0.505, -0.5, '#5affa0', 2, null, EMISSIVE);
      },
    },
    server_rack: {
      label: 'Server racks', fields: [F('n', 'How many'), F('yaw', 'Facing (°)')], make: { at: [0, 0], yaw: 180, n: 3 },
      draw(K, p) {
        const n = Math.max(1, Math.round(num(p.n, 3))), fr = frameOf(K, p), roll = rollOf(p.at[0] * 3 + 77);
        for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.68; fr.pbox(x - 0.32, x + 0.32, 0, 2.1, -0.35, 0.3, '#1a1c22', 1, null, SATIN); for (let y = 0.12; y < 2; y += 0.145) { fr.pbox(x - 0.28, x + 0.28, y, y + 0.125, 0.3, 0.318, '#2c3038', 1, null, METAL); for (let q = 0; q < 6; q++) if (roll() < 0.7) { const xx = x - 0.25 + q * 0.036; fr.pbox(xx, xx + 0.014, y + 0.05, y + 0.066, 0.318, 0.321, ['#5affa0', '#ffb040', '#49b0ff', '#5affa0'][Math.floor(roll() * 4)], 2, null, EMISSIVE); } } }
      },
    },
    exit_sign: {
      label: 'Exit sign', fields: [F('text', 'Says', 'text'), F('y', 'Height'), F('yaw', 'Facing (°)')], make: { at: [0, 0], yaw: 180, y: 2.4, text: 'EXIT' },
      draw(K, p) { const y = num(p.y, 2.4), fr = frameOf(K, p), t = String(p.text || 'EXIT'), w = 0.2 + t.length * 0.11; fr.pbox(-w / 2, w / 2, y, y + 0.22, -0.03, 0.03, '#0c3a22', 1, null, SATIN); letterOn(K, fr, t, { y: y + 0.055, z: 0.034, h: 0.11, maxW: w * 0.8, hex: '#8affc0', k: 2.1 }); },
    },
    square_column: {
      label: 'Square column (cover)', fields: [F('w', 'Width'), F('h', 'Height'), F('colour', 'Colour', 'text'), F('trim', 'Trim', 'text')], make: { at: [0, 0], w: 0.6, h: 3.4, colour: '#6a6670', trim: '#c89a3a' },
      draw(K, p) { const w = num(p.w, 0.6) / 2, h = num(p.h, 3.4), fr = K.frame(p.at[0], p.at[1], 0, -1), c = p.colour || '#6a6670', t = p.trim || '#c89a3a'; fr.pbox(-w, w, 0, h, -w, w, c, 1, null, GLOSS); for (const [a, b] of [[0, 0.1], [h - 0.16, h - 0.1], [1.02, 1.05]]) fr.pbox(-w - 0.012, w + 0.012, a, b, -w - 0.012, w + 0.012, t, 1, null, METAL); },
    },
    planter: {
      label: 'Low planter (cover)', fields: [F('w', 'Width'), F('yaw', 'Facing (°)'), F('colour', 'Colour', 'text')], make: { at: [0, 0], yaw: 180, w: 1.8, colour: '#3c3a42' },
      draw(K, p) {
        const w = num(p.w, 1.8), fr = frameOf(K, p), c = p.colour || '#3c3a42', roll = rollOf(p.at[0] * 11 + p.at[1] * 7 + 3);
        fr.pbox(-w / 2, w / 2, 0, 0.62, -0.26, 0.26, c, 1, null, GLOSS); fr.pbox(-w / 2 - 0.02, w / 2 + 0.02, 0.56, 0.64, -0.28, 0.28, shade(c, 1.4), 1, null, SATIN); fr.pbox(-w / 2 + 0.05, w / 2 - 0.05, 0.62, 0.645, -0.22, 0.22, '#2c2018', 1, null, MATTE);
        // broad leaves, each two faces folded down the middle
        for (let i = 0; i < w * 16; i++) { const x = (roll() - 0.5) * (w - 0.2), z = (roll() - 0.5) * 0.3, a = roll() * TAU, L = 0.25 + roll() * 0.4, up = 0.25 + roll() * 0.5, dx = Math.cos(a), dz = Math.sin(a), wd = 0.045 + roll() * 0.04, col = K.C(['#2f6a3a', '#3f8248', '#24542e'][i % 3]), tip = [x + dx * L * 0.7, 0.64 + up, z + dz * L * 0.7], mid = [x + dx * L * 0.3, 0.64 + up * 0.72, z + dz * L * 0.3], base = [x, 0.64, z];
          for (const s of [-1, 1]) K.quad(K.solid, [fr.P(...base), fr.P(mid[0] - dz * wd * s, mid[1] - 0.02, mid[2] + dx * wd * s), fr.P(...tip), fr.P(...mid)], fr.N(-dz * s * 0.4, 0.9, dx * s * 0.4), col, CLOTH); }
      },
    },
    shoes: {
      label: 'A pair of high heels, kicked off', fields: [F('y', 'Height'), F('yaw', 'Facing (°)'), F('colour', 'Colour', 'text')], make: { at: [0, 0], yaw: 180, y: 0, colour: '#a01830' },
      draw() { /* createMovers draws them: one's gone once it's `open` */ },
    },
    detonator_pack: {
      label: 'Demolition charges, wired', fields: [F('n', 'How many'), F('y', 'Height'), F('yaw', 'Facing (°)')], make: { at: [0, 0], yaw: 180, n: 3, y: 0 },
      draw(K, p) { const n = Math.round(num(p.n, 3)), y = num(p.y, 0), fr = frameOf(K, p); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.42; fr.pbox(x - 0.14, x + 0.14, y, y + 0.2, -0.06, 0.06, '#c8b070', 1, null, MATTE); for (const s of [-0.09, 0.09]) fr.pbox(x + s - 0.012, x + s + 0.012, y - 0.002, y + 0.202, -0.062, 0.062, '#2a2c30', 1, null, SATIN); fr.pbox(x - 0.05, x + 0.05, y + 0.06, y + 0.14, 0.06, 0.085, '#16181c', 1, null, SATIN); glow(K, fr, x - 0.035, x + 0.035, y + 0.085, y + 0.125, 0.087, '#ff3a2a', 2.1); if (i) tube(K, fr, [x - 0.36, y + 0.17, 0.07], [x - 0.06, y + 0.17, 0.07], 0.007, i % 2 ? '#c83a2a' : '#3a6ac8', 1, 5); } },
    },
  };
}

// ── What moves ─────────────────────────────────────────────────────────────────────────────────────────
// a frame standing at [u, v] facing yaw degrees, in the room
const frameAt = (u, v, yaw, y = 0) => { const a = yaw * Math.PI / 180, s = Math.sin(a), c = Math.cos(a); return { o: [u, y, v], X: [-c, 0, s], Y: [0, 1, 0], Z: [s, 0, c] }; };
const at = (f, x, y, z) => [0, 1, 2].map((i) => f.o[i] + f.X[i] * x + f.Y[i] * y + f.Z[i] * z);
const STEEL = lin('#8d96a1'), DARK = lin('#2a2e35'), EDGE = lin('#c4cad1');

export function createMovers(set) {
  const list = (set?.pieces || []).filter((p) => p.pid || p.type === 'pane'), doors = list.filter((p) => ['lift_doors', 'slide_door', 'vault_door'].includes(p.type)), panes = list.filter((p) => p.type === 'pane');
  function leafPair(b, p, k) {
    const f = frameAt(p.at[0], p.at[1], p.yaw ?? 180), w = num(p.w, 1.5), h = num(p.h, 2.25), X = w / 2, go = k * (X - 0.02);
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? go : -X - go, x1 = s > 0 ? X + go : -go, lo = Math.max(-X, Math.min(x0, x1)), hi = Math.min(X, Math.max(x0, x1));
      if (hi - lo < 0.01) continue;
      fbox(b, f, lo, hi, 0.01, h, -0.13, -0.09, STEEL, METAL);
      for (const q of [0.33, 0.66]) { const x = s > 0 ? go + X * q : -go - X * q; if (x > lo && x < hi) fbox(b, f, x - 0.008, x + 0.008, 0.06, h - 0.06, -0.09, -0.084, DARK, METAL); }
      const e = s > 0 ? go : -go; if (Math.abs(e) < X) fbox(b, f, Math.min(e, e + s * 0.025), Math.max(e, e + s * 0.025), 0.01, h, -0.092, -0.082, DARK, SATIN);
    }
  }
  function leaf(b, g, p, k) {
    const f = frameAt(p.at[0], p.at[1], p.yaw ?? 180), w = num(p.w, 1.05), h = num(p.h, 2.15), X = w / 2, x0 = -X + k * (w - 0.04);
    if (X - x0 < 0.02) return;
    if (+p.glass) { fbox(g, f, x0, X, 0.02, h, -0.02, 0.02, [0.32, 0.5, 0.56], MAT.GLASS ?? GLOSS); fbox(b, f, x0, x0 + 0.05, 0.01, h, -0.03, 0.03, STEEL, METAL); return; }
    fbox(b, f, x0, X, 0.01, h, -0.045, 0.045, STEEL, METAL); fbox(b, f, x0, x0 + 0.04, 0.01, h, -0.052, 0.052, DARK, SATIN);
    for (const [a, c] of [[0.18, 0.9], [1.05, h - 0.18]]) if (X - x0 > 0.3) fbox(b, f, x0 + 0.12, X - 0.04, a, c, 0.045, 0.054, lin('#79828d'), METAL);
    fbox(b, f, x0, X, 0.94, 1.0, 0.046, 0.058, k > 0.02 ? [0.3, 2.2, 1.0] : [2.4, 0.3, 0.24], UNLIT);
  }
  function vaultDisc(b, p, k) {
    const f0 = frameAt(p.at[0], p.at[1], p.yaw ?? 180), r = num(p.r, 1.15) + 0.06, go = k * r * 2.1, c = at(f0, -go, r + 0.06, 0.28), a = go / r, cs = Math.cos(a), sn = Math.sin(a);
    // it rolls: turned by how far it's gone. Its axis is the frame's z
    const f = { o: c, X: f0.Z, Y: [0, 1, 2].map((i) => f0.X[i] * cs + f0.Y[i] * sn), Z: [0, 1, 2].map((i) => f0.Y[i] * cs - f0.X[i] * sn) };
    turned(b, f, [[-0.2, 0.0005], [-0.2, r * 0.9], [-0.14, r * 0.96], [-0.02, r]], lin('#8b939e'), METAL, 40); turned(b, f, [[-0.02, r], [0.12, r], [0.16, r - 0.05], [0.16, r * 0.8]], lin('#a4acb6'), METAL, 40);
    turned(b, f, [[0.16, r * 0.8], [0.12, r * 0.78], [0.12, 0.0005]], lin('#78808b'), METAL, 40); turned(b, f, [[0.12, r * 0.46], [0.17, r * 0.43], [0.17, 0.0005]], lin('#98a0ab'), METAL, 32);
    // the bolts round it, the wheel and its spokes
    for (let i = 0; i < 12; i++) { const t = i / 12 * TAU, q = { ...f, o: at(f, 0.12, Math.cos(t) * r * 0.62, Math.sin(t) * r * 0.62) }; turned(b, q, [[0, r * 0.05], [0.05, r * 0.05], [0.055, 0.0005]], EDGE, METAL, 10); }
    for (let i = 0; i < 5; i++) { const t = i / 5 * TAU, d = [0, 1, 2].map((j) => f.Y[j] * Math.cos(t) + f.Z[j] * Math.sin(t)), e = [0, 1, 2].map((j) => -f.Y[j] * Math.sin(t) + f.Z[j] * Math.cos(t)), q = { o: at(f, 0.24, 0, 0), X: d, Y: f.X, Z: e }; turned(b, q, [[0.02, 0.026], [r * 0.4, 0.022], [r * 0.42, 0.034], [r * 0.46, 0.034], [r * 0.465, 0.0005]], lin('#c8a24a'), METAL, 8); }
    turned(b, f, [[0.17, 0.09], [0.27, 0.09], [0.3, 0.05], [0.3, 0.0005]], lin('#c8a24a'), METAL, 16);
  }
  function glassOf(b, g, p, gone) {
    const f = frameAt(p.at[0], p.at[1], p.yaw ?? 180), w = num(p.w, 3), h = num(p.h, 2.6), y = num(p.y, 0), n = Math.max(1, Math.round(num(p.bars, 2))), t = lin(p.tint || '#9cc8d4');
    if (!gone) { for (let i = 0; i < n; i++) { const x0 = -w / 2 + w * i / n + 0.03, x1 = -w / 2 + w * (i + 1) / n - 0.03; fbox(g, f, x0, x1, y, y + h, -0.006, 0.006, t, GLOSS); for (const [q, r] of [[0.2, 0.28], [0.32, 0.35]]) { const a = x0 + (x1 - x0) * q, c = x0 + (x1 - x0) * r, up = h * 0.72; for (const s of [0]) { void s; const ps = [at(f, a, y + h * 0.12, 0.009), at(f, c, y + h * 0.12, 0.009), at(f, c + 0.25 * w / n, y + up, 0.009), at(f, a + 0.25 * w / n, y + up, 0.009)]; for (const j of [0, 1, 2, 0, 2, 3]) vtx(g, ps[j], f.Z, [0, 0], [0.9, 1.0, 1.05], GLOSS); } } } return; }
    // broken: teeth of it left round the edge of the frame
    const roll = rollOf(p.at[0] * 31 + p.at[1] * 7 + 13), tooth = (x0, y0, x1, y1, x2, y2) => { for (const [x, yy] of [[x0, y0], [x1, y1], [x2, y2]]) vtx(b, at(f, x, yy, 0), f.Z, [0, 0], [t[0] * 0.9 + 0.12, t[1] * 0.9 + 0.12, t[2] * 0.9 + 0.12], GLOSS); };
    for (let x = -w / 2; x < w / 2 - 0.05;) { const s = 0.1 + roll() * 0.22, e = Math.min(w / 2, x + s); if (roll() < 0.8) tooth(x, y, e, y, x + s * roll(), y + 0.06 + roll() * 0.3); if (roll() < 0.8) tooth(x, y + h, e, y + h, x + s * roll(), y + h - 0.06 - roll() * 0.36); x = e; }
    for (let q = y; q < y + h - 0.05;) { const s = 0.1 + roll() * 0.25, e = Math.min(y + h, q + s); for (const sd of [-1, 1]) if (roll() < 0.75) tooth(sd * w / 2, q, sd * w / 2, e, sd * (w / 2 - 0.05 - roll() * 0.22), q + s * roll()); q = e; }
  }
  // a pair kicked off, one on its side: just the one once somebody's had the other
  function shoesOf(b, p, one) {
    for (const [dx, dz, turn, over] of [[-0.09, 0, 14, 0], [0.13, 0.1, -38, 1]]) {
      if (one && !over) continue;
      const f = frameAt(p.at[0] + dx, p.at[1] + dz, num(p.yaw, 180) + turn, num(p.y, 0)), g = over ? { o: [f.o[0], f.o[1] + 0.045, f.o[2]], X: f.Z, Y: f.X, Z: f.Y } : { o: f.o, X: f.Z, Y: f.Y, Z: f.X };
      courtShoe(b, g, 0.24, lin(p.colour || '#a01830'));
    }
  }
  return {
    draw(b, g, S, glows) {
      for (const p of list) if (p.type === 'shoes') shoesOf(b, p, S.open(p.pid) > 0.5);
      for (const p of doors) { const k = S.open(p.pid); if (p.type === 'lift_doors') leafPair(b, p, k); else if (p.type === 'slide_door') leaf(b, g, p, k); else vaultDisc(b, p, k); if (p.type === 'vault_door' && k > 0.05) { const f = frameAt(p.at[0], p.at[1], p.yaw ?? 180), q = at(f, 0, 1.4, 0.2); glows?.push({ p: q, c: [2.6 * k, 1.8 * k, 0.6 * k], r: 4.5 }); } if (p.type === 'lift_doors' && !+p.shaft && k > 0.05) { const f = frameAt(p.at[0], p.at[1], p.yaw ?? 180); glows?.push({ p: at(f, 0, 1.9, -0.3), c: [1.1 * k, 0.95 * k, 0.7 * k], r: 3 }); } }
      for (const p of panes) glassOf(b, g, p, S.broken(p.pid || ''));
      for (const c of Object.values(S.cars || {})) vehicle(b, g, c, S, glows);
    },
  };
}

// ── Vehicles ───────────────────────────────────────────────────────────────────────────────────────────
// Light models of our own: the game's vehicle meshes are a 9 MB file no television show should fetch. Each is built once
// in its own frame (x across, y up, z the way it goes, metres, y 0 the ground) and stamped where it is.
const BUILT = new Map();
const ID = { o: [0, 0, 0], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
// a hull from its cross-sections down its length: each { z, w (half width), y0, y1, r (how square: 2 round, 5 boxy), top (narrower at the top) }
function hull(b, secs, hex, mat, n = 20, caps = true) {
  const pt = (s, j) => { const t = (j / n) * TAU, c = Math.cos(t), q = Math.sin(t), e = 2 / (s.r || 3), x = Math.sign(c) * Math.abs(c) ** e, y = Math.sign(q) * Math.abs(q) ** e, k = 1 - (1 - (s.top ?? 1)) * Math.max(0, y); return [x * s.w * k, (s.y0 + s.y1) / 2 + (y * (s.y1 - s.y0)) / 2, s.z]; };
  const mid = secs.reduce((m, s) => [0, m[1] + (s.y0 + s.y1) / 2 / secs.length, m[2] + s.z / secs.length], [0, 0, 0]);
  grid(b, secs.length, n, (i, j) => pt(secs[i], j % n), { col: Array.isArray(hex) ? hex : lin(hex), mat, centre: mid });
  if (caps) for (const [s, nz] of [[secs[0], -1], [secs[secs.length - 1], 1]]) for (let j = 0; j < n; j++) for (const q of [[0, (s.y0 + s.y1) / 2, s.z], pt(s, j), pt(s, j + 1)]) vtx(b, q, [0, 0, nz * Math.sign(secs[secs.length - 1].z - secs[0].z)], [0, 0], Array.isArray(hex) ? hex : lin(hex), mat);
}
const bx = (b, x0, x1, y0, y1, z0, z1, hex, mat = SATIN) => fbox(b, ID, x0, x1, y0, y1, z0, z1, Array.isArray(hex) ? hex : lin(hex), mat);
const lampOf = (hex, k) => lin(hex).map((v) => v * k);

// A ground car as Coldwater has them: a wedge on four lift pads, off the road by a hand's breadth.
function cruiser(b, g, { body, side, bar }) {
  hull(b, [{ z: -2.3, w: 0.72, y0: 0.46, y1: 0.86, r: 4 }, { z: -2.15, w: 0.92, y0: 0.32, y1: 0.98, r: 4.5 }, { z: -1.2, w: 0.98, y0: 0.26, y1: 1.0, r: 5 }, { z: 0.3, w: 0.98, y0: 0.25, y1: 0.94, r: 5 }, { z: 1.3, w: 0.95, y0: 0.26, y1: 0.8, r: 4.5 }, { z: 2.1, w: 0.86, y0: 0.32, y1: 0.66, r: 4 }, { z: 2.36, w: 0.66, y0: 0.4, y1: 0.58, r: 3.5 }], body, GLOSS, 24);
  hull(b, [{ z: -1.75, w: 0.62, y0: 0.85, y1: 1.02, r: 4 }, { z: -1.1, w: 0.76, y0: 0.85, y1: 1.4, r: 4, top: 0.8 }, { z: -0.2, w: 0.78, y0: 0.85, y1: 1.47, r: 4, top: 0.78 }, { z: 0.35, w: 0.78, y0: 0.8, y1: 1.36, r: 4, top: 0.78 }, { z: 1.15, w: 0.7, y0: 0.7, y1: 0.86, r: 4 }], '#101a24', GLOSS, 20);
  hull(b, [{ z: -1.0, w: 0.6, y0: 1.36, y1: 1.45, r: 5 }, { z: -0.2, w: 0.62, y0: 1.4, y1: 1.505, r: 5 }, { z: 0.2, w: 0.6, y0: 1.36, y1: 1.44, r: 5 }], body, GLOSS, 14);
  for (const s of [-1, 1]) {
    bx(b, s * 0.985 - 0.006, s * 0.985 + 0.006, 0.56, 0.72, -1.95, 1.2, side, SATIN); bx(b, s * 0.99 - 0.006, s * 0.99 + 0.006, 0.3, 0.9, -0.14, -0.125, '#08090b', MATTE);
    bx(b, s * 0.56 - 0.2, s * 0.56 + 0.2, 0.52, 0.58, 2.2, 2.33, lampOf('#fff4d8', 2.6), UNLIT); bx(b, s * 0.6 - 0.22, s * 0.6 + 0.22, 0.7, 0.77, -2.3, -2.2, lampOf('#ff2a20', 2), UNLIT);
    for (const z of [-1.45, 1.4]) { turned(b, { o: [s * 0.72, 0.2, z], X: [0, 1, 0], Y: [1, 0, 0], Z: [0, 0, 1] }, [[-0.05, 0.24], [0.02, 0.32], [0.14, 0.34]], lin('#2a2d34'), METAL, 14); turned(b, { o: [s * 0.72, 0.16, z], X: [0, 1, 0], Y: [1, 0, 0], Z: [0, 0, 1] }, [[-0.01, 0.0005], [-0.01, 0.22]], lampOf('#7ad0ff', 1.5), UNLIT, 14); }
    bx(b, s * 0.98 - 0.1, s * 0.98 + 0.1, 0.96, 1.06, 0.45, 0.6, body, GLOSS);
  }
  if (bar) { bx(b, -0.58, 0.58, 1.5, 1.53, -0.32, -0.06, '#16171b', METAL); bx(b, -0.05, 0.05, 1.53, 1.62, -0.28, -0.1, '#c8ccd2', METAL); }
  void g;
}
// a van: a tall box behind a short nose. `dress` 'ambulance', 'news' or 'armoured'
function van(b, g, { body, side, dress }) {
  const arm = dress === 'armoured', H = arm ? 2.3 : 2.35;
  hull(b, [{ z: -2.7, w: 1.0, y0: 0.4, y1: H, r: 9 }, { z: -2.6, w: 1.04, y0: 0.34, y1: H + 0.04, r: 9 }, { z: 0.9, w: 1.04, y0: 0.34, y1: H + 0.04, r: 9 }, { z: 1.2, w: 1.02, y0: 0.34, y1: H - 0.1, r: 8 }, { z: 1.9, w: 0.98, y0: 0.34, y1: 1.42, r: 7 }, { z: 2.65, w: 0.92, y0: 0.4, y1: 1.12, r: 6 }, { z: 2.78, w: 0.84, y0: 0.5, y1: 1.0, r: 5 }], body, arm ? SATIN : GLOSS, 28);
  // the windscreen, flat on the slope, and the cab's side windows
  for (const q of [[-0.82, 0.82]]) { const ps = [[q[0], 1.5, 1.86], [q[1], 1.5, 1.86], [q[1] * 0.96, 2.12, 1.3], [q[0] * 0.96, 2.12, 1.3]]; for (const j of [0, 1, 2, 0, 2, 3]) vtx(b, ps[j], [0, 0.62, 0.78], [0, 0], lin('#101a24'), GLOSS); if (arm) for (const x of [-0.4, 0, 0.4]) bx(b, x - 0.03, x + 0.03, 1.5, 2.1, 1.35, 1.9, '#2a2d34', METAL); }
  for (const s of [-1, 1]) {
    bx(b, s * 1.035 - 0.008, s * 1.035 + 0.008, arm ? 1.6 : 1.4, 2.0, 0.72, 1.22, '#101a24', GLOSS); bx(b, s * 1.045 - 0.006, s * 1.045 + 0.006, arm ? 0.9 : 1.0, arm ? 1.12 : 1.24, -2.5, 1.5, side, SATIN);
    bx(b, s * 0.6 - 0.18, s * 0.6 + 0.18, 0.78, 0.9, 2.68, 2.76, lampOf('#fff4d8', 2.6), UNLIT); bx(b, s * 0.8 - 0.1, s * 0.8 + 0.1, 0.9, 1.15, -2.74, -2.7, lampOf('#ff2a20', 2), UNLIT);
    for (const z of [-1.8, 1.8]) { const V = { o: [s * 0.78, 0.24, z], X: [0, 1, 0], Y: [1, 0, 0], Z: [0, 0, 1] }; turned(b, V, [[-0.05, 0.3], [0.03, 0.4], [0.18, 0.42]], lin('#2a2d34'), METAL, 14); turned(b, { ...V, o: [s * 0.78, 0.19, z] }, [[-0.01, 0.0005], [-0.01, 0.27]], lampOf('#7ad0ff', 1.5), UNLIT, 14); }
    if (dress === 'ambulance') { bx(b, s * 1.05 - 0.004, s * 1.05 + 0.004, 1.5, 1.72, -1.5, -0.7, '#c8202a', SATIN); bx(b, s * 1.05 - 0.004, s * 1.05 + 0.004, 1.32, 1.9, -1.21, -0.99, '#c8202a', SATIN); }
    if (arm) for (let z = -2.4; z < 1; z += 0.55) for (const y of [0.6, 1.4, 2.1]) bx(b, s * 1.05 - 0.012, s * 1.05 + 0.012, y - 0.03, y + 0.03, z - 0.03, z + 0.03, '#6a7079', METAL);
  }
  if (dress === 'news') { turned(b, { o: [0, 2.4, -1.4], X: [0, 1, 0], Y: [1, 0, 0], Z: [0, 0, 1] }, [[0, 0.09], [0.7, 0.06]], lin('#c8ccd2'), METAL, 10); const d = [0, 0.5, 0.866]; turned(b, { o: [0, 3.15, -1.35], X: d, Y: [1, 0, 0], Z: [0, d[2], -d[1]] }, [[-0.16, 0.0005], [-0.1, 0.32], [0.02, 0.56], [0.04, 0.56], [-0.06, 0.3], [-0.1, 0.0005]], lin('#e8e4da'), SATIN, 22); } else { bx(b, -0.62, 0.62, H + 0.03, H + 0.07, 0.4, 0.66, '#16171b', METAL); }
  void g;
}
// SPECTER-PD's helicopter: a glazed nose, a slab of a cabin with its door open, a boom and a fan in the fin
function chopper(b, g, { body, side }) {
  hull(b, [{ z: -1.5, w: 0.42, y0: 1.25, y1: 1.95, r: 3 }, { z: -1.0, w: 0.86, y0: 0.72, y1: 2.12, r: 3.4 }, { z: -0.2, w: 1.0, y0: 0.55, y1: 2.2, r: 3.6 }, { z: 0.8, w: 1.0, y0: 0.54, y1: 2.14, r: 3.4 }, { z: 1.5, w: 0.88, y0: 0.6, y1: 1.88, r: 3 }, { z: 2.1, w: 0.6, y0: 0.72, y1: 1.42, r: 2.6 }, { z: 2.42, w: 0.24, y0: 0.88, y1: 1.12, r: 2.2 }], body, GLOSS, 26);
  hull(b, [{ z: 0.92, w: 0.985, y0: 1.18, y1: 2.12, r: 3.2 }, { z: 1.45, w: 0.92, y0: 1.08, y1: 1.93, r: 2.9 }, { z: 1.95, w: 0.72, y0: 1.02, y1: 1.6, r: 2.6 }, { z: 2.3, w: 0.4, y0: 1.0, y1: 1.28, r: 2.3 }], '#13202c', GLOSS, 24);
  hull(b, [{ z: -1.9, w: 0.24, y0: 1.35, y1: 1.82, r: 2.4 }, { z: -1.3, w: 0.36, y0: 1.3, y1: 1.92, r: 2.5 }, { z: -3.4, w: 0.17, y0: 1.52, y1: 1.84, r: 2.2 }, { z: -5.2, w: 0.12, y0: 1.66, y1: 1.88, r: 2.2 }].sort((p, q) => p.z - q.z), body, GLOSS, 16);
  hull(b, [{ z: -1.3, w: 0.4, y0: 2.1, y1: 2.34, r: 3 }, { z: -0.6, w: 0.56, y0: 2.1, y1: 2.52, r: 3 }, { z: 0.35, w: 0.46, y0: 2.1, y1: 2.46, r: 3 }, { z: 0.8, w: 0.3, y0: 2.08, y1: 2.24, r: 3 }], '#22242c', SATIN, 16);
  // the fin, with its fan let into it, and the tailplane
  bx(b, -0.05, 0.05, 1.5, 2.9, -5.85, -5.1, body, GLOSS); turned(b, { o: [0, 2.05, -5.4], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }, [[-0.09, 0.36], [-0.09, 0.46], [0.09, 0.46], [0.09, 0.36]], lin('#2a2d34'), METAL, 20); turned(b, { o: [0, 2.05, -5.4], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }, [[-0.06, 0.36], [-0.055, 0.0005]], lin('#0c0d10'), MATTE, 20); turned(b, { o: [0, 2.05, -5.4], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }, [[0.06, 0.36], [0.055, 0.0005]], lin('#0c0d10'), MATTE, 20); bx(b, -0.85, 0.85, 1.72, 1.77, -4.85, -4.5, side, SATIN);
  for (const s of [-1, 1]) {
    bx(b, s * 1.0 - 0.012, s * 1.0 + 0.012, 1.02, 1.26, -0.95, 0.9, side, SATIN); bx(b, s * 0.995 - 0.01, s * 0.995 + 0.01, 0.8, 1.98, -0.62, 0.34, '#0b0d12', MATTE);
    // the skids
    turned(b, { o: [s * 0.95, 0.06, 0], X: [0, 0, 1], Y: [1, 0, 0], Z: [0, 1, 0] }, [[-1.5, 0.0005], [-1.5, 0.045], [1.5, 0.045], [1.75, 0.03], [1.8, 0.0005]], lin('#3a3e46'), METAL, 10); for (const z of [-0.75, 0.75]) { const d = [s * 0.45, -0.55, 0], L = Math.hypot(...d), X = d.map((v) => v / L); turned(b, { o: [s * 0.5, 0.62, z], X, Y: [0, 0, 1], Z: [-X[1], X[0], 0] }, [[0, 0.04], [L, 0.035]], lin('#3a3e46'), METAL, 8); }
    bx(b, s * 0.9 - 0.04, s * 0.9 + 0.04, 1.9, 1.98, -4.7, -4.62, s > 0 ? lampOf('#3aff7a', 2.4) : lampOf('#ff3a2a', 2.4), UNLIT);
  }
  ellipsoid(b, [0, 0.52, 1.35], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.17, 0.17, 0.17], 8, 14, lin('#1a1c22'), GLOSS); turned(b, { o: [0, 0.5, 1.4], X: [0, -0.45, 0.893], Y: [1, 0, 0], Z: [0, 0.893, 0.45] }, [[0.1, 0.13], [0.14, 0.14], [0.141, 0.0005]], lampOf('#f4f8ff', 4), UNLIT, 14);
  turned(b, { o: [0, 2.4, -0.2], X: [0, 1, 0], Y: [1, 0, 0], Z: [0, 0, 1] }, [[0, 0.09], [0.34, 0.07], [0.36, 0.14], [0.44, 0.14], [0.46, 0.0005]], lin('#5a616c'), METAL, 12);
  void g;
}
const KINDS = {
  police_car: (b, g) => cruiser(b, g, { body: PD.black, side: PD.trim, bar: true }),
  ambulance: (b, g) => van(b, g, { body: '#e8e6e0', side: '#c8202a', dress: 'ambulance' }),
  news_van: (b, g) => van(b, g, { body: '#2c4a78', side: '#e8a030', dress: 'news' }),
  armoured_car: (b, g) => van(b, g, { body: PD.plate, side: PD.purple, dress: 'armoured' }),
  helicopter: (b, g) => chopper(b, g, { body: PD.black, side: PD.trim }),
};
const ROOF = { police_car: [1.53, -0.19], ambulance: [2.44, 0.53], armoured_car: [2.38, 0.53] };   // where a light bar sits: its height, and how far forward
function stamp(b, m, f) {
  const S = 12, d = m.data;
  for (let i = 0; i < m.n; i++) { const o = i * S, p = at(f, d[o], d[o + 1], d[o + 2]), n = [0, 1, 2].map((k) => f.X[k] * d[o + 3] + f.Y[k] * d[o + 4] + f.Z[k] * d[o + 5]); vtx(b, p, n, [d[o + 6], d[o + 7]], [d[o + 8], d[o + 9], d[o + 10]], d[o + 11]); }
}
export function vehicleMesh(kind) { let m = BUILT.get(kind); if (!m) { m = createBatch(4096); (KINDS[kind] || KINDS.police_car)(m, null); BUILT.set(kind, m); } return m; }
function vehicle(b, g, c, S, glows) {
  const ca = Math.cos(c.yaw), sa = Math.sin(c.yaw), p = c.pitch || 0, r = c.bank || 0, flies = c.kind === 'helicopter', bob = S.still ? 0 : flies && c.y > 0.3 ? 0.05 * Math.sin(S.t * 1.7) : 0.012 * Math.sin(S.t * 2.6 + c.at[0]);
  // turned about the vertical, then nose down by `pitch` and over by `bank`
  const Z0 = [sa, 0, ca], X0 = [ca, 0, -sa], Z = [0, 1, 2].map((i) => Z0[i] * Math.cos(p) - (i === 1 ? Math.sin(p) : 0)), Y1 = [0, 1, 2].map((i) => Z0[i] * Math.sin(p) + (i === 1 ? Math.cos(p) : 0));
  const X = [0, 1, 2].map((i) => X0[i] * Math.cos(r) + Y1[i] * Math.sin(r)), Y = [0, 1, 2].map((i) => Y1[i] * Math.cos(r) - X0[i] * Math.sin(r)), f = { o: [c.at[0], (c.y || 0) + bob, c.at[1]], X, Y, Z };
  stamp(b, vehicleMesh(c.kind), f);
  const bar = ROOF[c.kind];
  if (bar) {
    // red one side and blue the other, one swelling as the other sinks, never a flash
    const w = S.still ? 0.5 : 0.5 + 0.5 * Math.sin(S.t * 5.2 + c.at[0] * 2), red = lampOf('#ff2a20', 0.5 + 3.2 * w), blue = lampOf('#2a5aff', 0.5 + 3.4 * (1 - w));
    fbox(b, f, 0.06, 0.56, bar[0], bar[0] + 0.11, bar[1] - 0.09, bar[1] + 0.09, red, UNLIT); fbox(b, f, -0.56, -0.06, bar[0], bar[0] + 0.11, bar[1] - 0.09, bar[1] + 0.09, blue, UNLIT);
    glows?.push({ p: at(f, 0.7, bar[0] + 0.35, 0), c: [2.6 * w, 0.16 * w, 0.12 * w], r: 5 }, { p: at(f, -0.7, bar[0] + 0.35, 0), c: [0.12 * (1 - w), 0.34 * (1 - w), 2.8 * (1 - w)], r: 5 });
  }
  if (flies) {
    // the blades and the disc they make, and the searchlight on what's ahead of it
    const top = at(f, 0, 2.8, -0.2), a0 = S.still ? 0.4 : S.t * 23, R = 4.3;
    for (let i = 0; i < 4; i++) { const a = a0 + i * Math.PI / 2, d = [0, 1, 2].map((j) => f.X[j] * Math.cos(a) + f.Z[j] * Math.sin(a)), e = [0, 1, 2].map((j) => -f.X[j] * Math.sin(a) + f.Z[j] * Math.cos(a)); fbox(b, { o: top, X: d, Y: f.Y, Z: e }, 0.1, R, -0.012, 0.012, -0.11, 0.11, lin('#1c1e24'), SATIN); fbox(b, { o: top, X: d, Y: f.Y, Z: e }, R - 0.3, R, -0.014, 0.014, -0.112, 0.112, lin('#d8b020'), SATIN); }
    if (!S.still) for (let i = 0; i < 36; i++) { const P = (t, q) => [0, 1, 2].map((j) => top[j] + (f.X[j] * Math.cos(t) + f.Z[j] * Math.sin(t)) * q), t0 = i / 36 * TAU, t1 = (i + 1) / 36 * TAU, ps = [P(t0, 0.3), P(t1, 0.3), P(t1, R), P(t0, R)]; for (const j of [0, 1, 2, 0, 2, 3]) vtx(g, ps[j], f.Y, [0, 0], [0.05, 0.055, 0.065], SATIN); }
    glows?.push({ p: at(f, 0, -1.2, 4), c: [2.4, 2.6, 3.0], r: 6 });
  }
}
void CLOTH; void LEATHER;
