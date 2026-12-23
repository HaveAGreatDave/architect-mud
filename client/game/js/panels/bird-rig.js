// THE CLOSE-UP BIRD: one jointed mesh a species, and every pose it takes.
//
// fauna3d.js is the bird at range, about sixty flat facets with one pose standing and sixteen in the air.
// This is the one you see up close. The body is a lofted barrel, the neck a curve of fixed length between
// the shoulders and the head, and the wing a real one: shoulder, elbow, wrist and hand in the wing's own
// plane, with every flight feather its own blade, so the same wing that beats also shuts along the flank.
//
// ⚠ ONE TOPOLOGY FOR EVERY POSE. A pose moves vertices and never adds one, so standing, swimming and
// flying are rows of one table and the GPU can blend any two (gl/birds-hd.js). A part a pose doesn't show
// is tucked inside the body, never left out.
//
// Units are metres, in the bird's own frame: f forward, g right, h up. h = 0 is what it stands on, or the
// waterline when it's swimming, and a flying bird keeps its standing height, as fauna3d.js does.
//
// What a bird is doing is client/shared/bird-moves.js. This file is only what that looks like.
import { CLIPS, MOVES, clipsOf } from '../../../shared/bird-moves.js';

const TAU = Math.PI * 2, PI = Math.PI;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, k) => a + (b - a) * k;
const ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hex = (h) => { const n = parseInt(h.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const mixC = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const mulC = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
// a table of evenly spaced values, read with a smooth curve through them
function curve(T, t) {
  const n = T.length - 1, x = clamp(t, 0, 1) * n, i = Math.min(n - 1, Math.floor(x)), u = x - i;
  const p0 = T[Math.max(0, i - 1)], p1 = T[i], p2 = T[i + 1], p3 = T[Math.min(n, i + 2)];
  return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u);
}

// What a fragment does with a vertex's `pat` (u, v, strength): gl/birds-hd.js FRAG holds the other half.
export const PAT = { plain: 0, scallop: 1, feather: 2, barred: 3, eye: 4, sheen: 5, streak: 6, finebar: 7, star: 8 };

// ── The species ───────────────────────────────────────────────────────────────
// Body profile tables run rump to breast. w, top and bot are shares of the body's half width and its
// heights above and below the centre line; c lifts the centre line, in body heights.
const BODY = {
  w: [0.26, 0.50, 0.72, 0.89, 0.98, 1.0, 0.96, 0.86, 0.70],
  top: [0.16, 0.36, 0.60, 0.82, 0.95, 1.0, 0.98, 0.88, 0.70],
  bot: [0.22, 0.60, 0.84, 0.96, 1.0, 1.0, 0.96, 0.86, 0.72],
  c: [0.46, 0.34, 0.18, 0.07, 0, 0, 0.03, 0.08, 0.13],
};
const SPECIES = {
  goose: {
    La: 0.27, Lf: 0.23, W: 0.105, T: 0.10, B: 0.115, stand: 0.285, tilt: 0.03, float: 0.004,
    neck: { len: 0.36, root: 0.062, top: 0.0235, base: 1.5, at: [0.66, 0.3], sock: 0.2 },
    pose: { nx: 0.34, nz: 0.86, na: 1.15, nb: 1.0 }, fly: { nx: 0.98, nz: 0.1, na: 0.1, nb: 0.12 },
    head: { len: 0.09, w: 0.0285, h: 0.036 }, bill: { len: 0.052, w: 0.0165, h: 0.0215, tip: 0.6, drop: 0.2 }, eye: 0.0052,
    wing: { semi: 0.80, chord: 0.215, prim: 0.44, np: 9, ns: 11, tip: [0.93, 1, 0.98, 0.93, 0.86, 0.79, 0.72, 0.66, 0.61], fw: 0.21, slot: 0.6 },
    tail: { len: 0.115, n: 9, fan: 0.42, shape: 0.14 }, leg: { tib: 0.105, tar: 0.09, r: 0.0085, foot: 0.075, web: 1, stance: 0.052, thigh: 0.034, at: -0.02 },
    col: { back: '#75624c', belly: '#cdc3b3', vent: '#f3f1ea', neck: '#141416', neckB: '#cfc4b2', head: '#121214', cheek: '#f1efe8', bill: '#131316', cere: '#131316',
      cov: '#75624c', covU: '#a59a8c', prim: '#2f2a26', sec: '#57493b', tert: '#6b5946', featherTip: '#8f7f6a', under: '#8d857a', tail: '#191817', tailTip: '#191817', leg: '#1b1a1a', web: '#141314', iris: '#2a1c14', fringe: '#b7a68d' },
    scallop: 0.85, cheek: { x: 0.36, w: 0.23, top: 1.95, lean: -0.22 }, belly: { line: -0.12, vent: 0.27, rump: 0.17 }, flank: 0.5,
  },
  gull: {
    La: 0.19, Lf: 0.17, W: 0.072, T: 0.068, B: 0.078, stand: 0.19, tilt: 0.05, float: 0.022,
    neck: { len: 0.14, root: 0.05, top: 0.027, base: 0.6, at: [0.64, 0.4], sock: 9 },
    pose: { nx: 0.62, nz: 0.72, na: 0.8, nb: 0.9 }, fly: { nx: 0.93, nz: 0.12, na: 0.1, nb: 0.1 },
    head: { len: 0.07, w: 0.027, h: 0.031 }, bill: { len: 0.052, w: 0.009, h: 0.0155, tip: 0.5, hook: 0.45, spot: 1 }, eye: 0.0052, angry: 1,
    wing: { semi: 0.68, chord: 0.135, prim: 0.44, np: 9, ns: 11, tip: [1, 0.98, 0.92, 0.84, 0.76, 0.68, 0.61, 0.55, 0.5], fw: 0.17, slot: 0.15, crank: 0.3 },
    tail: { len: 0.13, n: 9, fan: 0.3, shape: 0 }, leg: { tib: 0.07, tar: 0.066, r: 0.0055, foot: 0.05, web: 1, stance: 0.032, thigh: 0.02, at: 0.0 },
    col: { back: '#a3abb3', belly: '#fbfaf7', vent: '#fdfcf9', neck: '#fbfaf7', neckB: '#fbfaf7', head: '#fcfbf8', cheek: '#fcfbf8', bill: '#e9bb3a', cere: '#d2452c',
      cov: '#a3abb3', covU: '#f4f3ef', prim: '#1c1e22', sec: '#a0a8b0', tert: '#a3abb3', featherTip: '#fbfaf7', under: '#eceae5', tail: '#fdfcf9', tailTip: '#fdfcf9', leg: '#e0a39a', web: '#dd9c94', iris: '#efe19a', fringe: '#bfc6cc' },
    scallop: 0.16, belly: { line: 0.12, vent: 0.24, rump: 0.2 }, flank: 0, primTip: 0.93, secTip: 0.86, eyeRing: '#d88a2a',
  },
  pigeon: {
    La: 0.125, Lf: 0.12, W: 0.058, T: 0.052, B: 0.064, stand: 0.128, tilt: 0.16, float: 0.03,
    neck: { len: 0.098, root: 0.047, top: 0.021, base: 0.9, at: [0.74, 0.42], sock: -9 },
    pose: { nx: 0.42, nz: 0.82, na: 1.0, nb: 1.05 }, fly: { nx: 0.9, nz: 0.2, na: 0.15, nb: 0.15 },
    head: { len: 0.043, w: 0.0165, h: 0.0195 }, bill: { len: 0.02, w: 0.0052, h: 0.0075, tip: 0.5, hook: 0.25, cere: 0.36 }, eye: 0.0044,
    wing: { semi: 0.335, chord: 0.115, prim: 0.44, np: 9, ns: 9, tip: [0.95, 1, 0.97, 0.9, 0.82, 0.74, 0.67, 0.61, 0.56], fw: 0.24, slot: 0.2 },
    tail: { len: 0.105, n: 9, fan: 0.24, shape: 0.05, band: 1 }, leg: { tib: 0.042, tar: 0.036, r: 0.0042, foot: 0.032, web: 0, stance: 0.024, thigh: 0.017, at: 0.0 },
    col: { back: '#8f99a5', belly: '#8d96a2', vent: '#8d96a2', neck: '#57647a', neckB: '#57647a', head: '#5c6878', cheek: '#5c6878', bill: '#34343a', cere: '#e6e3dc',
      cov: '#a7b0ba', covU: '#a7b0ba', prim: '#5d646e', sec: '#949da8', tert: '#9aa3ad', featherTip: '#26282e', under: '#d6d8da', tail: '#77818d', tailTip: '#24262b', leg: '#c1454a', web: '#c1454a', iris: '#e2742a', fringe: '#9aa4af' },
    scallop: 0.12, belly: { line: -0.6, vent: 0.0, rump: 0.13, rumpCol: '#eef0f1' }, flank: 0, sheen: 1, bars: 1, secTip: 0.72,
  },
  hawk: {
    La: 0.2, Lf: 0.17, W: 0.085, T: 0.078, B: 0.088, stand: 0.2, tilt: 0.7, float: 0.03,
    neck: { len: 0.085, root: 0.058, top: 0.034, base: 0.2, at: [0.7, 0.3], sock: 9 },
    pose: { nx: 0.3, nz: 0.86, na: 1.15, nb: 1.25 }, fly: { nx: 0.93, nz: 0.1, na: 0.1, nb: 0.1 },
    head: { len: 0.063, w: 0.031, h: 0.032 }, bill: { len: 0.031, w: 0.0105, h: 0.019, tip: 0.35, hook: 1, cere: 0.34 }, eye: 0.0075, angry: 1,
    wing: { semi: 0.61, chord: 0.215, prim: 0.42, np: 10, ns: 10, tip: [0.7, 0.88, 0.98, 1, 0.96, 0.87, 0.77, 0.69, 0.63, 0.58], fw: 0.23, slot: 1 },
    tail: { len: 0.205, n: 9, fan: 0.16, shape: 0.12, band: 0.35 }, leg: { tib: 0.105, tar: 0.07, r: 0.0085, foot: 0.05, web: 0, talon: 1, stance: 0.035, thigh: 0.04, at: 0.0 },
    col: { back: '#5b4532', belly: '#eadfca', vent: '#efe6d5', neck: '#6d5139', neckB: '#6d5139', head: '#6d5139', cheek: '#8a6a4b', bill: '#2f3036', cere: '#dcb63c',
      cov: '#5b4532', covU: '#d9cbb3', prim: '#33281f', sec: '#4c3a2b', tert: '#57422f', featherTip: '#2b221b', under: '#d8ccb8', tail: '#b5562c', tailTip: '#c9784a', leg: '#ddb43a', web: '#ddb43a', iris: '#6a4322', fringe: '#8d7355' },
    scallop: 0.7, belly: { line: 0.02, vent: 0.1, rump: 0, streak: 1 }, flank: 0, barsF: 6, barsU: 1,
  },
  peregrine: {
    La: 0.17, Lf: 0.155, W: 0.074, T: 0.068, B: 0.078, stand: 0.165, tilt: 0.78, float: 0.03,
    neck: { len: 0.07, root: 0.052, top: 0.0315, base: 0.2, at: [0.7, 0.3], sock: 9 },
    pose: { nx: 0.3, nz: 0.86, na: 1.15, nb: 1.25 }, fly: { nx: 0.93, nz: 0.08, na: 0.1, nb: 0.1 },
    head: { len: 0.053, w: 0.028, h: 0.029 }, bill: { len: 0.023, w: 0.0095, h: 0.0165, tip: 0.35, hook: 1, cere: 0.4 }, eye: 0.0078, angry: 0.6,
    wing: { semi: 0.5, chord: 0.135, prim: 0.52, np: 9, ns: 9, tip: [0.97, 1, 0.93, 0.84, 0.75, 0.67, 0.6, 0.54, 0.49], fw: 0.17, slot: 0.05 },
    tail: { len: 0.15, n: 9, fan: 0.12, shape: 0.05, band: 0.3 }, leg: { tib: 0.085, tar: 0.052, r: 0.0085, foot: 0.055, web: 0, talon: 1, stance: 0.032, thigh: 0.036, at: 0.0 },
    col: { back: '#4c5a69', belly: '#efe7da', vent: '#e9e4da', neck: '#38424e', neckB: '#38424e', head: '#2a323b', cheek: '#f4efe6', bill: '#3b4450', cere: '#e3bd3e',
      cov: '#4c5a69', covU: '#c6c8c8', prim: '#2b323b', sec: '#45525f', tert: '#4c5a69', featherTip: '#8c98a3', under: '#c4c6c6', tail: '#56636f', tailTip: '#dcdcd8', leg: '#e2bb3d', web: '#e2bb3d', iris: '#20130c', fringe: '#6e7d8c' },
    scallop: 0.45, cheek: { x: 0.12, w: 0.2, top: 1.5, lean: 0, throat: 1 }, belly: { line: 0.0, vent: 0.0, rump: 0, bars: 1 }, flank: 0, barsF: 7, barsU: 1, eyeRing: '#e3bd3e',
  },
  vulture: {
    La: 0.25, Lf: 0.22, W: 0.105, T: 0.10, B: 0.11, stand: 0.26, tilt: 0.5, float: 0.03,
    neck: { len: 0.17, root: 0.054, top: 0.0205, base: 0.5, at: [0.68, 0.2], sock: 0.36 },
    pose: { nx: 0.78, nz: 0.42, na: 0.5, nb: 0.7 }, fly: { nx: 0.72, nz: -0.02, na: 0.0, nb: 0.1 },
    head: { len: 0.072, w: 0.0215, h: 0.0255 }, bill: { len: 0.044, w: 0.0105, h: 0.0175, tip: 0.5, hook: 0.9, cere: 0.45 }, eye: 0.0046,
    wing: { semi: 0.86, chord: 0.29, prim: 0.42, np: 10, ns: 11, tip: [0.75, 0.9, 0.98, 1, 0.97, 0.9, 0.8, 0.72, 0.66, 0.61], fw: 0.2, slot: 1.25 },
    tail: { len: 0.23, n: 9, fan: 0.17, shape: 0.35 }, leg: { tib: 0.11, tar: 0.075, r: 0.0085, foot: 0.06, web: 0, stance: 0.05, thigh: 0.036, at: 0.0 },
    col: { back: '#2b2320', belly: '#2e2623', vent: '#302825', neck: '#c25a4e', neckB: '#241d1b', head: '#c4564a', cheek: '#a8443d', bill: '#ece3d0', cere: '#c4564a',
      cov: '#362b26', covU: '#241e1c', prim: '#2a2422', sec: '#332a26', tert: '#362c27', featherTip: '#4b3d35', under: '#8d8883', tail: '#2c2522', tailTip: '#332b27', leg: '#c9b9ad', web: '#c9b9ad', iris: '#2b211c', fringe: '#5a4a40' },
    scallop: 0.7, belly: { line: -0.5, vent: 0, rump: 0 }, flank: 0, twoTone: 1,
  },
  heron: {
    La: 0.24, Lf: 0.2, W: 0.082, T: 0.085, B: 0.09, stand: 0.56, tilt: 0.42, float: 0.03,
    neck: { len: 0.54, root: 0.05, top: 0.0175, base: 0.9, at: [0.78, 0.2], sock: 9 },
    pose: { nx: 0.30, nz: 0.80, na: 0.95, nb: 0.75 }, fly: { nx: 0.12, nz: 0.1, na: 0.1, nb: 0.3 },
    head: { len: 0.092, w: 0.0195, h: 0.024 }, bill: { len: 0.145, w: 0.0085, h: 0.0145, tip: 0.12 }, eye: 0.0058, angry: 0.7,
    wing: { semi: 0.90, chord: 0.3, prim: 0.39, np: 9, ns: 12, tip: [0.92, 1, 1, 0.96, 0.9, 0.84, 0.78, 0.73, 0.69], fw: 0.21, slot: 0.7 },
    tail: { len: 0.13, n: 7, fan: 0.16, shape: 0 }, leg: { tib: 0.27, tar: 0.25, r: 0.0078, foot: 0.1, web: 0, stance: 0.04, thigh: 0.026, at: 0.0, bare: 0.45 },
    col: { back: '#7d8b9b', belly: '#dfe0dd', vent: '#eceae6', neck: '#a9a9ab', neckB: '#a9a9ab', head: '#f4f3ef', cheek: '#17191d', bill: '#d9a13b', cere: '#c98c34',
      cov: '#8492a2', covU: '#b3aca6', prim: '#2b3038', sec: '#3b434e', tert: '#7d8b9b', featherTip: '#99a5b1', under: '#7f8a97', tail: '#7a8795', tailTip: '#7a8795', leg: '#6d6243', web: '#6d6243', iris: '#ecd04c', fringe: '#a9b5c1' },
    scallop: 0.4, cheek: { x: -0.05, w: 0.2, top: 9, lean: 0, brow: 1 }, belly: { line: -0.1, vent: 0.1, rump: 0, streak: 0.6 }, flank: 0, plume: 1,
  },
  duck: {
    La: 0.175, Lf: 0.155, W: 0.084, T: 0.066, B: 0.082, stand: 0.15, tilt: 0.06, float: 0.006,
    neck: { len: 0.15, root: 0.045, top: 0.026, base: 0.8, at: [0.78, 0.45], sock: 0.4 },
    pose: { nx: 0.42, nz: 0.8, na: 1.05, nb: 1.0 }, fly: { nx: 0.97, nz: 0.16, na: 0.12, nb: 0.18 },
    head: { len: 0.066, w: 0.0265, h: 0.031 }, bill: { len: 0.052, w: 0.0105, h: 0.013, tip: 1.35, flat: 1 }, eye: 0.0045,
    wing: { semi: 0.45, chord: 0.13, prim: 0.44, np: 9, ns: 10, tip: [0.96, 1, 0.95, 0.87, 0.79, 0.71, 0.64, 0.58, 0.54], fw: 0.19, slot: 0.2 },
    tail: { len: 0.08, n: 9, fan: 0.3, shape: 0.2, curl: 1 }, leg: { tib: 0.05, tar: 0.045, r: 0.0058, foot: 0.05, web: 1, stance: 0.038, thigh: 0.022, at: -0.02 },
    col: { back: '#8d8578', belly: '#d8d5cd', vent: '#17181a', neck: '#1c5a3c', neckB: '#5a3322', head: '#1c5a3c', cheek: '#1c5a3c', bill: '#cfc23f', cere: '#cfc23f',
      cov: '#8a8174', covU: '#e6e4df', prim: '#5e564c', sec: '#7b7265', tert: '#9a9184', featherTip: '#f2f0ea', under: '#dcdad4', tail: '#eceae4', tailTip: '#d8d5cd', leg: '#e07b2a', web: '#e07b2a', iris: '#1c1410', fringe: '#a89f90' },
    scallop: 0.28, belly: { line: 0.35, vent: 0.2, rump: 0.16 }, flank: 0, sheenHead: 1, ring: 0.36, spec: '#3548a8', breast: '#5a3322', finebar: 1,
  },
  // the starling
  songbird: {
    La: 0.066, Lf: 0.058, W: 0.0325, T: 0.031, B: 0.035, stand: 0.074, tilt: 0.42, float: 0.02,
    neck: { len: 0.046, root: 0.0235, top: 0.0155, base: 0.2, at: [0.58, 0.4], sock: 9 },
    pose: { nx: 0.5, nz: 0.8, na: 0.95, nb: 1.05 }, fly: { nx: 0.93, nz: 0.12, na: 0.1, nb: 0.1 },
    head: { len: 0.035, w: 0.0132, h: 0.0148 }, bill: { len: 0.026, w: 0.0036, h: 0.0056, tip: 0.3 }, eye: 0.003,
    wing: { semi: 0.192, chord: 0.066, prim: 0.5, np: 9, ns: 9, tip: [0.97, 1, 0.93, 0.85, 0.77, 0.7, 0.63, 0.58, 0.54], fw: 0.2, slot: 0.05 },
    tail: { len: 0.062, n: 7, fan: 0.22, shape: -0.05 }, leg: { tib: 0.034, tar: 0.029, r: 0.0021, foot: 0.024, web: 0, stance: 0.0135, thigh: 0.0095, at: 0.0 },
    col: { back: '#1d2224', belly: '#1b1d22', vent: '#2a2a2c', neck: '#1c2028', neckB: '#1c2028', head: '#1d1f28', cheek: '#1d1f28', bill: '#e3bd3c', cere: '#8c98a6',
      cov: '#1f2527', covU: '#4a4038', prim: '#231f1c', sec: '#26231f', tert: '#282622', featherTip: '#a98b62', under: '#6d6155', tail: '#24201d', tailTip: '#24201d', leg: '#b0604a', web: '#b0604a', iris: '#1a1310', fringe: '#dccaa2' },
    scallop: 0.55, belly: { line: -9, vent: 0, rump: 0 }, flank: 0, star: 1,
  },
};
export const RIG_IDS = Object.keys(SPECIES);

// ── The mesh ──────────────────────────────────────────────────────────────────
// `E` collects a species once (triangles and per-vertex looks) and is then refilled with positions for
// each pose. A surface is always a grid; `flip` turns its winding for the left-hand side, so the front of
// every face is the outside.
function emitter() {
  const E = { n: 0, pos: null, idx: [], look: [], weld: [], first: true };
  E.begin = (pos) => { E.n = 0; E.pos = pos; };
  E.grid = (nu, nv, at, look, flip = false, wrap = false, seam = false) => {
    const base = E.n;
    if (E.first && seam) for (let j = 0; j < nv; j++) E.weld.push(base + j * nu, base + j * nu + nu - 1);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const p = at(i, j), o = E.n * 3;
      if (E.first) { E.look.push(look(i, j)); E.pos.push(p[0], p[1], p[2]); } else { E.pos[o] = p[0]; E.pos[o + 1] = p[1]; E.pos[o + 2] = p[2]; }
      E.n++;
    }
    if (E.first) {
      const iu = wrap ? nu : nu - 1;
      for (let j = 0; j + 1 < nv; j++) for (let i = 0; i < iu; i++) {
        const a = base + j * nu + i, b = base + j * nu + (i + 1) % nu, c = a + nu, d = b + nu;
        if (flip) E.idx.push(a, c, b, b, c, d); else E.idx.push(a, b, c, b, d, c);
      }
    }
  };
  return E;
}
const L = (a, o = {}) => ({ a, b: o.b || a, u: o.u || a, m: o.m == null ? -9 : o.m, pat: o.pat || 0, pu: o.pu || 0, pv: o.pv || 0, ps: o.ps || 0, soft: o.soft || 0 });

// A pose is a flat set of numbers over these. Lengths are in the bird's own sizes, never metres:
//   z x        the body up and forward, in standing heights      pitch roll yaw   the body, radians
//   nx ny nz   where the head's base is from the shoulders, in neck lengths, level with the ground
//   na nb      how the neck comes into the head, and how it leaves the body
//   hp hy hr   the head's own pitch, yaw and roll                gape lid   bill open, eye shut
//   fo di hd tw sw sp   the wing: folded, raised, the hand's extra bend, twist, swept back, fanned
//   bz bw      the bill's tip held at a height off the ground, metres, and how firmly      nl  neck drawn in
//   (…R is the right wing's own; without it both wings do the same)
//   tp tf ty   the tail up, fanned, swung                        puff npuff  feathers fluffed
//   lx lz lt   a foot forward, lifted (leg lengths) and tipped   tuck  the legs folded away
export const REST = { z: 0, x: 0, pitch: 0, roll: 0, yaw: 0, sway: 0, nx: 0, ny: 0, nz: 0, na: 0, nb: 0, hp: 0, hy: 0, hr: 0, gape: 0, lid: 0,
  fo: 1, di: 0, hd: 0, tw: 0, sw: 0, sp: 0.4, tp: 0, tf: 0, ty: 0, puff: 0, npuff: 0, nl: 0, bz: 0, bw: 0,
  lxL: 0, lzL: 0, ltL: 0, lxR: 0, lzR: 0, ltR: 0, tuck: 0, wet: 0, air: 0 };

const RINGS = 17, SIDES = 16, NRINGS = 12, NSIDES = 12, HRINGS = 12, HSIDES = 16;

function build(S, P, E, C) {
  // the body's frame: origin at the hips, on the centre line
  const H = lerp(S.stand, S.float, P.wet);
  const ox = P.x * S.stand, oy = P.sway * S.W;
  let oz = H + P.z * S.stand;
  const pt = P.pitch + (P.air ? 0 : S.tilt * (1 - P.wet)), cp = Math.cos(pt), sp = Math.sin(pt);
  const cr = Math.cos(P.roll), sr = Math.sin(P.roll), cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
  const turn = (f, g, h) => {                    // body axes to the bird's: roll, then pitch, then yaw
    const g1 = g * cr - h * sr, h1 = g * sr + h * cr;
    const f2 = f * cp - h1 * sp, h2 = f * sp + h1 * cp;
    return [f2 * cy - g1 * sy, f2 * sy + g1 * cy, h2];
  };
  const W3 = (f, g, h) => { const v = turn(f, g, h); return [v[0] + ox, v[1] + oy, v[2] + oz]; };
  const fl = 1 + 0.16 * P.puff;
  const tOf = (f) => clamp((f + S.La) / (S.La + S.Lf), 0, 1);
  // (the breast shuts as a dome over its last quarter)
  const sect = (t) => {
    const e = t > 0.76 ? Math.sqrt(Math.max(0, 1 - ((t - 0.76) / 0.24) ** 2)) : 1;
    return [curve(BODY.w, t) * S.W * fl * e, curve(BODY.top, t) * S.T * fl * e, curve(BODY.bot, t) * S.B * fl * e, curve(BODY.c, t) * S.T];
  };
  const K = S.col;

  // ⚠ SETTLED ONTO THE GROUND HERE, NOT CLIP BY CLIP. A clip says where the feet want to be; if a leg can't
  // reach, the body comes down to it, and a breast or a tail that would go into the ground is held off it.
  const ashore = (1 - P.wet) * (P.air ? 0 : 1) * (1 - clamp(P.tuck, 0, 1));
  if (!P.air && P.wet < 0.5) {
    const Lg = S.leg, len = Lg.tib + Lg.tar, ch = sect(tOf(Lg.at))[3];
    let drop = 0, up = 0;
    for (const s of [1, -1]) {
      const lx = s > 0 ? P.lxR : P.lxL, lz = s > 0 ? P.lzR : P.lzL, hip = W3(Lg.at, s * Lg.stance, ch - S.B * 0.52);
      const dx = Lg.at + 0.012 + lx * len - hip[0], dy = s * Lg.stance - hip[1], reach = Math.sqrt(Math.max(0, (len * 0.995) ** 2 - dx * dx - dy * dy));
      drop = Math.max(drop, (hip[2] - Lg.r * 0.5 - reach) * (1 - ss(0, 0.12, lz)));
    }
    oz -= drop * ashore;
    for (const t of [0.2, 0.35, 0.5, 0.65, 0.8, 0.9]) { const q = sect(t); up = Math.max(up, 0.004 - W3(lerp(-S.La, S.Lf, t), 0, q[3] - q[2])[2]); }
    oz += up;
  }

  // BODY
  const bl = S.belly;
  // the seam runs along the belly, so the feather rows go round the back unbroken
  const ring = (j) => { const u = j / (RINGS - 1); return u < 0.55 ? u * 1.33 : 0.7315 + 0.2685 * Math.sin((u - 0.55) / 0.45 * PI / 2); };
  E.grid(SIDES + 1, RINGS, (i, j) => {
    const t = ring(j), [w, top, bot, c] = sect(t), a = (i / SIDES) * TAU - PI / 2;
    const s = Math.sin(a), g = Math.cos(a) * w, h = c + (s > 0 ? s * top : s * bot);
    return W3(lerp(-S.La, S.Lf, t), g, h);
  }, (i, j) => {
    const t = ring(j), a = (i / SIDES) * TAU - PI / 2, s = Math.sin(a);
    // `m` over 0 is the pale side: the belly line, lifting at the front, and the white round the vent
    let m = bl.line - s + (t > 0.62 ? (t - 0.62) * 2.6 : 0);
    let b = C.belly;
    if (bl.vent && t < bl.vent + 0.12) { b = mixC(C.vent, C.belly, ss(bl.vent, bl.vent + 0.12, t)); m = Math.max(m, 0.55 - s * 0.9 - Math.max(0, t - bl.vent) * 4); }
    if (bl.rump && t < bl.rump + 0.06) { const rc = C.rumpCol || C.vent; if (s > -0.2) { b = rc; m = Math.max(m, (bl.rump - t) * 9); } }
    let base = C.back;
    if (S.breast && t > 0.66) { base = C.breast; b = C.breast; }
    const flank = S.flank && s < 0.25 && s > -0.75 && t > 0.3 && t < 0.86;
    let pat = PAT.scallop, ps = S.scallop, pv = (1 - t) * 13, pu = (i / SIDES) * 18;
    if (m > 0) { pat = flank ? PAT.scallop : PAT.plain; ps = flank ? S.flank * 0.4 : 0; }
    if (bl.streak && m > 0 && t > 0.35) { pat = PAT.streak; ps = bl.streak * (t < 0.62 ? 1 : 0.35); pu = i * 1.0; pv = t * 9; }
    if (bl.bars && m > 0 && t < 0.86) { pat = PAT.finebar; ps = 0.8; pv = t * 17; }
    if (S.finebar && !(S.breast && t > 0.66) && m > 0) { pat = PAT.finebar; ps = 0.3; pv = t * 44; }
    if (S.star) { pat = PAT.star; ps = s < 0.2 ? 1 : 0.8; pu = (i / SIDES) * 14; pv = (1 - t) * 12; }
    return L(base, { b, m, pat, pu, pv, ps, soft: 0.5 });
  }, false, false, true);

  // the shoulder of the neck, in the bird's frame
  const N = S.neck, [nw, ntop, , nc] = sect(tOf(S.Lf * N.at[0]));
  const base = lerp3(P.air ? S.fly : S.pose, P);
  // the neck leaves lower down the breast the lower it's pointing
  const rd = clamp(Math.sin(base.nb), -1, 1);
  const root = W3(S.Lf * (N.at[0] - 0.12 * Math.max(0, -rd)), 0, nc + ntop * lerp(-0.1, N.at[1], ss(-1, 0.8, rd)));
  const NL = N.len;
  const hyw = P.hy + P.yaw, ch = Math.cos(P.hp), sh = Math.sin(P.hp), cY = Math.cos(hyw), sY = Math.sin(hyw), cR = Math.cos(P.hr), sR = Math.sin(P.hr);
  const F = [ch * cY, ch * sY, sh], G0 = [-sY, cY, 0], U0 = [-sh * cY, -sh * sY, ch];
  const Gh = [0, 1, 2].map((k) => G0[k] * cR + U0[k] * sR), Uh = [0, 1, 2].map((k) => U0[k] * cR - G0[k] * sR);
  const hb = [root[0] + (base.nx * cy - P.ny * sy) * NL, root[1] + (base.nx * sy + P.ny * cy) * NL, root[2] + base.nz * NL];
  if (P.bw > 0) {                                // a bill with something to reach, and no neck longer than itself
    hb[2] = lerp(hb[2], P.bz - F[2] * (S.head.len * 0.69 + S.bill.len), P.bw);
    const dz = clamp(hb[2] - root[2], -NL * 0.99, NL * 0.99), dh = Math.hypot(hb[0] - root[0], hb[1] - root[1]) || 1, mx = Math.sqrt(NL * NL - dz * dz) / dh;
    hb[2] = root[2] + dz;
    if (mx < 1) { hb[0] = root[0] + (hb[0] - root[0]) * mx; hb[1] = root[1] + (hb[1] - root[1]) * mx; }
  }
  { // never longer than the neck is
    const d = [0, 1, 2].map((k) => hb[k] - root[k]), l = Math.hypot(...d), k = l > NL ? NL / l : 1;
    for (let e = 0; e < 3; e++) hb[e] = root[e] + d[e] * k;
  }
  const HP = (f, g, h) => [hb[0] + F[0] * f + Gh[0] * g + Uh[0] * h, hb[1] + F[1] * f + Gh[1] * g + Uh[1] * h, hb[2] + F[2] * f + Gh[2] * g + Uh[2] * h];

  // NECK: a curve of the neck's own length from the shoulder to the back of the head. The handles are
  // solved for that length, so a neck pulled in folds into an S and one reached out goes straight.
  {
    const nbA = base.nb + (P.air ? pt : pt * 0.4), cb = Math.cos(nbA), sb = Math.sin(nbA);
    const T0 = [cb * cy, cb * sy, sb], cn = Math.cos(base.na), sn = Math.sin(base.na);
    const T1 = [0, 1, 2].map((k) => F[k] * cn + Uh[k] * sn);
    const pt3 = (d, t) => {
      const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
      return [0, 1, 2].map((k) => a * root[k] + b * (root[k] + T0[k] * d) + c * (hb[k] - T1[k] * d) + e * hb[k]);
    };
    const len = (d) => { let q = root, s = 0; for (let k = 1; k <= 8; k++) { const r = pt3(d, k / 8); s += Math.hypot(r[0] - q[0], r[1] - q[1], r[2] - q[2]); q = r; } return s; };
    // a neck that's nearly straight can't be made longer by its handles, only doubled back on itself
    const ch3 = [0, 1, 2].map((k) => hb[k] - root[k]), cl3 = Math.hypot(...ch3) || 1, dot = (T) => (T[0] * ch3[0] + T[1] * ch3[1] + T[2] * ch3[2]) / cl3;
    const al = clamp(Math.min(dot(T0), dot(T1)), 0, 1);
    let lo = NL * 0.12, hi = cl3 * 0.5 + NL * 1.9 * (1 - al * al);
    for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (len(m) < NL * (1 - P.nl)) lo = m; else hi = m; }
    const d = (lo + hi) / 2;
    // evenly along the curve, whatever its handles do
    const fine = [], run = [0], FN = 36;
    for (let j = 0; j <= FN; j++) { fine.push(pt3(d, j / FN)); if (j) run.push(run[j - 1] + Math.hypot(fine[j][0] - fine[j - 1][0], fine[j][1] - fine[j - 1][1], fine[j][2] - fine[j - 1][2])); }
    const pts = [];
    for (let j = 0, q = 0; j < NRINGS; j++) {
      const want = run[FN] * j / (NRINGS - 1);
      while (q < FN - 1 && run[q + 1] < want) q++;
      const k = clamp((want - run[q]) / ((run[q + 1] - run[q]) || 1), 0, 1);
      pts.push([0, 1, 2].map((e) => lerp(fine[q][e], fine[q + 1][e], k)));
    }
    let side = [-sy, cy, 0];
    const rings = pts.map((p, j) => {
      const a = pts[Math.max(0, j - 1)], b = pts[Math.min(NRINGS - 1, j + 1)];
      let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...t) || 1; t = t.map((x) => x / l);
      const dt = side[0] * t[0] + side[1] * t[1] + side[2] * t[2];
      side = side.map((x, k) => x - t[k] * dt); const sl = Math.hypot(...side) || 1; side = side.map((x) => x / sl);
      const up = [t[1] * side[2] - t[2] * side[1], t[2] * side[0] - t[0] * side[2], t[0] * side[1] - t[1] * side[0]];
      const u = j / (NRINGS - 1);
      const r = (N.top + (N.root - N.top) * Math.pow(1 - u, 1.6 + N.base)) * (1 + 0.35 * P.npuff * Math.sin(PI * Math.min(1, u * 1.3))) * (u > 0.82 ? Math.sqrt(1 - 0.75 * ((u - 0.82) / 0.18) ** 2) : 1);
      return { p, side: side.slice(), up, r };
    });
    E.grid(NSIDES, NRINGS, (i, j) => {
      const R = rings[j], a = (i / NSIDES) * TAU, c = Math.cos(a) * R.r, s = Math.sin(a) * R.r * 1.06;
      return [0, 1, 2].map((k) => R.p[k] + R.side[k] * c + R.up[k] * s);
    }, (i, j) => {
      const u = j / (NRINGS - 1), a = (i / NSIDES) * TAU, s = Math.sin(a);
      const o = { b: S.belly.line < 0.3 ? mixC(C.neckB, C.back, ss(-0.1, 0.75, s) * 0.8) : C.neckB, m: (N.sock - u) * 8, soft: 0.05 };
      if (S.sheen) { o.pat = PAT.sheen; o.ps = 1 - ss(0.6, 0.95, u) * 0.8; }
      if (S.star) { o.pat = PAT.star; o.ps = 0.75; o.pu = i; o.pv = (1 - u) * 6; }
      if (S.sheenHead && u > N.sock) { o.pat = PAT.sheen; o.ps = 0.45; }
      if (S.ring) { o.b = u < S.ring ? C.breast : [0.95, 0.95, 0.93]; o.m = u < S.ring - 0.05 ? 1 : (N.sock + 0.06 - u) * 8; }
      if (N.sock > 5) o.m = -9;
      let col = C.neck;
      if (S === SPECIES.gull || S === SPECIES.hawk || S === SPECIES.peregrine) { col = s < 0.1 ? C.belly : C.neck; if (S === SPECIES.gull) col = C.neck; }
      if (S === SPECIES.heron) { col = s < -0.55 ? mixC(C.belly, [0.12, 0.12, 0.14], (j % 2) * 0.75) : C.neck; }
      return L(col, o);
    }, false, true);
  }

  // HEAD
  const Hd = S.head, hk = 1 + 0.12 * P.npuff;
  const HW = [0.5, 0.72, 0.9, 1, 0.98, 0.86, 0.66, 0.42], HT = [0.42, 0.74, 0.95, 1, 0.94, 0.78, 0.55, 0.32], HB = [0.55, 0.72, 0.82, 0.86, 0.82, 0.72, 0.56, 0.36];
  const hs = (x) => [curve(HW, x) * Hd.w * hk, curve(HT, x) * Hd.h * hk, curve(HB, x) * Hd.h * hk];
  const hf = (x) => (x - 0.24) * Hd.len;
  E.grid(HSIDES, HRINGS, (i, j) => {
    const x = j / (HRINGS - 1), [w, t, b] = hs(x), a = (i / HSIDES) * TAU, s = Math.sin(a);
    const end = j === 0 ? 0.35 : 1;
    return HP(hf(x), Math.cos(a) * w * end, (s > 0 ? s * t : s * b) * end);
  }, (i, j) => {
    const x = j / (HRINGS - 1), a = (i / HSIDES) * TAU, s = Math.sin(a), q = Math.acos(clamp(-s, -1, 1));  // q: 0 under the chin, π on the crown
    const o = { b: C.cheek, m: -9 };
    const c = S.cheek;
    if (c) {
      if (c.brow) o.m = 1.4 - Math.abs(q - 2.15) * 5 - Math.max(0, x - 0.62) * 8;            // the heron's black stripe over the eye
      else if (c.throat) o.m = 1.25 - q * 0.9 - Math.max(0, 1.9 - Math.abs(x - 0.42) * 11);  // white throat, dark moustache
      else o.m = 1 - Math.abs(x - c.x - c.lean * (q / PI)) / c.w - Math.max(0, q - c.top) * 3.2;
    }
    if (S.sheenHead) { o.pat = PAT.sheen; o.ps = 0.8; }
    if (S.sheen) { o.pat = PAT.sheen; o.ps = 0.15; }
    if (S.star) { o.pat = PAT.star; o.ps = 0.4; o.pu = i; o.pv = x * 8; }
    let col = C.head;
    if (S === SPECIES.hawk) col = q < 1.0 ? C.belly : q < 1.7 ? C.cheek : C.head;
    return L(col, o);
  }, false, true);

  // BILL: the upper half, and the lower on a hinge
  const Bl = S.bill, bf = hf(0.93), bz = -Hd.h * 0.05;
  const shape = (v) => lerp(1, Bl.tip, Math.pow(v, 0.8)) * (v > 0.82 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((v - 0.82) / 0.18, 2) * 0.94)) : 1);
  const hookZ = (v) => -(Bl.hook || 0) * Bl.h * Math.pow(clamp((v - 0.55) / 0.45, 0, 1), 2) * 1.1 - (Bl.drop || 0) * Bl.h * v;
  const NB = 7;
  E.grid(8, NB, (i, j) => {
    const v = j / (NB - 1), a = (i / 7) * PI, w = Bl.w * shape(v), h = Bl.h * (Bl.flat ? lerp(1, 0.28, Math.pow(v, 0.6)) : lerp(1, 0.34, v)) * 0.72 * (v > 0.9 ? 0.7 : 1);
    return HP(bf + Bl.len * v, Math.cos(a) * w, bz + Math.sin(a) * h + hookZ(v) + (i === 0 || i === 7 ? 0 : 0));
  }, (i, j) => { const v = j / (NB - 1); return L(C.bill, { b: C.cere, m: Bl.cere ? (Bl.cere - v) * 6 : -9 }); });
  const cg = Math.cos(P.gape), sg = Math.sin(P.gape), hinge = -0.012 * (Hd.len / 0.08);
  E.grid(6, NB, (i, j) => {
    const v = j / (NB - 1), a = -(i / 5) * PI, w = Bl.w * 0.9 * shape(v * 0.94), h = Bl.h * 0.42 * lerp(1, 0.3, v);
    const f = Bl.len * (Bl.hook > 0.5 ? 0.66 : 0.94) * v - hinge, zz = Math.sin(a) * h - Bl.h * 0.03 + (Bl.hook ? 0 : hookZ(v));
    return HP(bf + hinge + f * cg + zz * sg, Math.cos(a) * w, bz - f * sg + zz * cg);
  }, (i, j) => { const v = j / (NB - 1); return L(mulC(C.bill, 0.86), { b: C.cere, m: Bl.spot ? 1 - Math.abs(v - 0.72) * 7 : Bl.cere ? (Bl.cere * 0.6 - v) * 6 : -9, u: [0.62, 0.3, 0.28] }); }, true);

  // EYES: a low dome each side that draws in under the skin to shut
  for (const s of [1, -1]) {
    const x = 0.6, [w, t] = hs(x), qa = 0.42, R = S.eye * 1.25;
    const c0 = [hf(x), s * Math.cos(qa) * w * 0.985, Math.sin(qa) * t];
    const nrm = [0.18, s * 0.95, 0.24], tf = [0.985, -s * 0.187, 0], tu = [nrm[1] * tf[2] - nrm[2] * tf[1], nrm[2] * tf[0] - nrm[0] * tf[2], nrm[0] * tf[1] - nrm[1] * tf[0]].map((v) => v * s);
    const inr = -P.lid * R * 1.4;
    E.grid(10, 4, (i, j) => {
      const r = j / 3, a = (i / 10) * TAU, z = Math.sqrt(Math.max(0, 1 - r * r)) * R * 0.5 + inr, u = Math.cos(a) * r * R, v = Math.sin(a) * r * R;
      return HP(c0[0] + tf[0] * u + tu[0] * v + nrm[0] * z, c0[1] + tf[1] * u + tu[1] * v + nrm[1] * z, c0[2] + tf[2] * u + tu[2] * v + nrm[2] * z);
    }, (i, j) => { const r = j / 3, a = (i / 10) * TAU; return L(C.iris, { b: C.eyeRing || C.iris, pat: PAT.eye, pu: Math.cos(a) * r, pv: Math.sin(a) * r, ps: S.eyeRing ? 1 : 0 }); }, s > 0, true);
    // the brow: a hard ridge over the eye of the birds that look cross
    const br = (S.angry || 0) * Hd.h * 0.16;
    E.grid(3, 4, (i, j) => {
      const u = lerp(-1.5, 1.7, j / 3) * R, k = i / 2;
      return br ? HP(c0[0] + u, c0[1] + s * (k === 0.5 ? br * 0.75 : -R * 0.5), c0[2] + R * 1.0 + (k - 0.5) * R * 0.7 - j * br * 0.16) : HP(c0[0] + u, c0[1] * 0.5, c0[2] * 0.5);
    }, () => L(S === SPECIES.gull ? C.head : mulC(C.head, 0.8)), s < 0);
  }

  // PLUMES: the heron's two black streamers off the back of the head. Others tuck them inside it.
  for (const s of [1, -1]) {
    const k = S.plume ? 1 : 0;
    E.grid(3, 5, (i, j) => { const v = j / 4; return HP(hf(0.12) - k * v * 0.15, s * (0.004 + k * v * 0.007) + (i - 1) * 0.0035 * k * (1 - v * 0.9), k * (Hd.h * 0.55 - v * v * 0.05)); },
      () => L(C.cheek), s < 0);
  }

  // WINGS
  for (const s of [1, -1]) wing(S, P, E, C, s, W3, sect, tOf);

  // TAIL
  {
    // on the ground a long tail bends up off it (hawk, falcon, vulture)
    let lift = -9;
    if (!P.air && P.wet < 0.5 && cp > 0.2) {
      const d = S.tail.len + S.La * 0.1, f = -S.La * 0.93 - d;
      lift = Math.asin(clamp((((0.014 - oz - f * sp) / cp) - sect(0.04)[3]) / d, -1, 0.95));
    }
    const T = S.tail, [, , , c0] = sect(0.04), fan = T.fan * (0.18 + 1.1 * P.tf), n = T.n;
    for (let k = 0; k < n; k++) {
      const q = (k / (n - 1)) * 2 - 1, ang = q * fan + P.ty, edge = 1 - Math.abs(q);
      const len = T.len * (1 - T.shape * (1 - edge)), wd = T.len * (0.13 + 0.05 * P.tf);
      const tz = Math.max(P.tp + 0.06, lift), lay = (1 - Math.abs(q)) * 0.004;
      E.grid(3, 5, (i, j) => {
        const v = j / 4, w = (i - 1) * wd * [0.7, 1, 1, 0.9, 0.35][j];
        const d = len * v + S.La * 0.1, f = -S.La * 0.93 - Math.cos(ang) * d + Math.sin(ang) * w, g = q * S.W * 0.16 - Math.sin(ang) * d - Math.cos(ang) * w;
        let h = c0 + Math.sin(tz) * d + lay + (i === 1 ? 0.0015 : 0) - v * v * len * 0.05;
        if (T.curl && Math.abs(q) < 0.3) h += Math.max(0, v - 0.45) * len * 0.75;
        return W3(f, -g, h);
      }, (i, j) => {
        const v = j / 4, dark = T.curl && Math.abs(q) < 0.3;
        return L(dark ? [0.08, 0.085, 0.09] : C.tail, { b: C.tailTip, m: T.band ? (T.band >= 1 ? 1 - Math.abs(v - 0.86) * 9 : (v - 0.9) * 10) : -9,
          u: S.belly.vent ? C.vent : C.under, pat: S.barsF ? PAT.barred : PAT.feather, pu: i - 1, pv: v * (S.barsF ? 5 : 1), ps: S === SPECIES.hawk ? 0.12 : 0.6 });
      });
    }
  }

  // LEGS
  const Lg = S.leg, legLen = Lg.tib + Lg.tar;
  for (const s of [1, -1]) {
    const R = s > 0, lx = R ? P.lxR : P.lxL, lz = R ? P.lzR : P.lzL, lt = R ? P.ltR : P.ltL;
    const [, , , ch0] = sect(tOf(Lg.at));
    const hip = W3(Lg.at, s * Lg.stance * 1.0, ch0 - S.B * 0.52);
    const foot0 = [Lg.at + 0.012 + lx * legLen, s * Lg.stance * (P.air ? 1.1 : 1), lz * legLen + Lg.r * 0.5 + (P.air || P.wet > 0.5 ? 0 : Math.max(0, Math.sin(lt)) * Lg.foot * 0.9)];   // toes pointed down come up with it
    // folded away: along the belly under the tail, or trailing on a bird whose legs are longer than that
    const tail = Math.min(S.La * 0.75, legLen * 0.8) + (legLen > S.La * 1.5 ? legLen * 0.55 : 0);
    const [, , abot, ac] = sect(tOf(-tail)), away = W3(-tail, s * S.W * 0.2, ac - abot * (tail > S.La ? 0.2 : 0.92));
    const k = Math.max(P.tuck, 0), foot = [0, 1, 2].map((q) => lerp(foot0[q], away[q], k));
    // two bones, the hock behind
    const dx = foot.map((v, q) => v - hip[q]); let D = Math.hypot(...dx); const maxD = legLen * 0.995;
    if (D > maxD) { for (let q = 0; q < 3; q++) foot[q] = hip[q] + dx[q] * maxD / D; D = maxD; }
    const ax = foot.map((v, q) => (v - hip[q]) / (D || 1)), a0 = clamp((D * D + Lg.tib * Lg.tib - Lg.tar * Lg.tar) / (2 * D || 1), -Lg.tib, Lg.tib);
    const off = Math.sqrt(Math.max(0, Lg.tib * Lg.tib - a0 * a0));
    let back = [-1, 0, 0.0001]; const db = ax[0] * back[0] + ax[2] * back[2];
    if (k > 0.5) back = [-0.2, 0, -1];
    const db2 = ax[0] * back[0] + ax[1] * back[1] + ax[2] * back[2]; void db;
    back = back.map((v, q) => v - ax[q] * db2); const bl2 = Math.hypot(...back) || 1; back = back.map((v) => v / bl2);
    const hock = hip.map((v, q) => v + ax[q] * a0 + back[q] * off);
    const tube = (p, q, r0, r1, n, col, rows = 2, bulge = 0) => {
      let t = q.map((v, e) => v - p[e]); const tl = Math.hypot(...t) || 1; t = t.map((v) => v / tl);
      const sd = [0, 1, 0], dt = t[1], sx = sd.map((v, e) => v - t[e] * dt), sl = Math.hypot(...sx) || 1, sU = sx.map((v) => v / sl);
      const up = [t[1] * sU[2] - t[2] * sU[1], t[2] * sU[0] - t[0] * sU[2], t[0] * sU[1] - t[1] * sU[0]];
      E.grid(n, rows, (i, j) => {
        const v = j / (rows - 1), a = (i / n) * TAU, r = lerp(r0, r1, v) + bulge * Math.sin(PI * v), c = Math.cos(a) * r, z = Math.sin(a) * r;
        return [0, 1, 2].map((e) => p[e] + t[e] * tl * v + sU[e] * c + up[e] * z);
      }, () => L(col), false, true);
    };
    const bare = Lg.bare || 0, mid = hip.map((v, q) => lerp(v, hock[q], 1 - bare));
    const hipIn = hip.map((v, q) => v + (q === 2 ? S.B * 0.25 * (1 - k) : 0));
    tube(hipIn, mid, Lg.thigh, Lg.r * 1.5, 8, Lg.talon ? C.belly : bare ? C.belly : mixC(C.belly, C.back, 0.35), 4, Lg.thigh * 0.12);
    tube(mid, hock, Lg.r * 1.1, Lg.r * 1.15, 5, C.leg);
    tube(hock, foot, Lg.r * 1.15, Lg.r * 0.9, 6, C.leg, 3, -Lg.r * 0.12);
    // the foot: three toes forward and one back, with the web between them on a swimmer
    const tip = lt + k * 1.9, ct = Math.cos(tip), st = Math.sin(tip), close = 1 - 0.75 * clamp(k + Math.max(0, lt) * 0.35, 0, 1);
    const FT = (f, g, h) => [foot[0] + f * ct + h * st, foot[1] + g, foot[2] - f * st + h * ct - Lg.r * 0.4 * (1 - k)];
    const toe = (ang, len, r) => {
      const c = Math.cos(ang * close), q = Math.sin(ang * close), claw = Lg.talon ? 1 : 0;
      E.grid(4, 4, (i, j) => {
        const v = [0, 0.5, 0.88, 1][j], a = (i / 4) * TAU, rr = r * [1.1, 0.95, 0.8, 0.12][j], arch = Math.sin(PI * Math.min(1, v * 1.1)) * len * (0.05 + claw * 0.13);
        const w = Math.cos(a) * rr;
        return FT(c * len * v - q * w, s * (q * len * v + c * w), Math.sin(a) * rr + r * 0.8 + arch - (j === 3 ? r * 0.5 + claw * r * 0.3 : 0));
      }, (i, j) => L(j === 3 ? [0.1, 0.1, 0.11] : C.leg), s < 0, true);
    };
    const fl0 = Lg.foot, spread = Lg.web ? 0.5 : 0.62;
    toe(0, fl0, Lg.r * 0.72); toe(spread, fl0 * 0.86, Lg.r * 0.68); toe(-spread, fl0 * 0.86, Lg.r * 0.68); toe(PI * 0.98 / close, fl0 * (Lg.web ? 0.22 : 0.55), Lg.r * 0.6);
    E.grid(5, 3, (i, j) => {
      const v = j / 2, a = (i / 4 - 0.5) * 2 * spread * close, on = i % 2 === 0, len = fl0 * (i === 2 ? 0.95 : 0.82) * (on ? 1 : 0.8) * v * (Lg.web ? 1 : 0.02);
      return FT(Math.cos(a) * len, s * Math.sin(a) * len, Lg.r * (on ? 0.7 : 0.45) * (Lg.web ? 1 : 0.4));
    }, () => L(C.web), s < 0);
  }
}
// A pose's neck is the species' own carriage plus what the pose adds.
function lerp3(b, P) { return { nx: b.nx + P.nx, nz: b.nz + P.nz, na: b.na + P.na, nb: b.nb + P.nb }; }

// ── The wing ──────────────────────────────────────────────────────────────────
// Laid out flat in its own plane (s out, c forward), then carried to the body: swung about the shoulder,
// bent up or down toward the hand, and, as it shuts, wrapped on to the flank so it lies on the bird's side
// whatever shape that side is.
function wing(S, P, E, C, s, W3, sect, tOf) {
  const R = s > 0, pick = (k) => (R && P[k + 'R'] != null ? P[k + 'R'] : P[k]);
  const W = S.wing, fo = clamp(pick('fo'), 0, 1), di = pick('di'), hd = pick('hd'), tw = pick('tw'), sw = pick('sw'), fan = pick('sp');
  const semi = W.semi, crank = W.crank || 0;
  // the three bones: along the arm shut, out to the side open
  const aH = lerp(-0.25 - sw * 0.3, -1.5, fo), aF = lerp(0.34 + crank - sw * 0.55, 1.12, fo), aM = lerp(-0.16 - crank * 1.1 - sw, -1.66, fo);
  const lH = semi * 0.19, lF = semi * 0.24, lM = semi * 0.15, Lp = semi * W.prim;
  const shC = S.Lf * 0.42, el = [Math.cos(aH) * lH, Math.sin(aH) * lH], wr = [el[0] + Math.cos(aF) * lF, el[1] + Math.sin(aF) * lF];
  const ht = [wr[0] + Math.cos(aM) * lM, wr[1] + Math.sin(aM) * lM];
  const shutK = ss(0.45, 1, fo), th0 = lerp(di, -1.18, shutK), bend = hd * (1 - shutK), wrap = ss(0.5, 0.97, fo);
  const hingeG = S.W * 0.72, hingeH = S.T * 0.42;
  const ctw = Math.cos(tw * (1 - shutK)), stw = Math.sin(tw * (1 - shutK));
  // (s, c, n) in the wing's plane to the bird's frame. `lay` lifts a shut feather off the ones under it.
  const place = (u, c, n, lay) => {
    let g = 0, h = 0; const steps = 5, du = u / steps;
    for (let k = 0; k < steps; k++) { const m = (k + 0.5) * du, a = th0 + bend * ss(semi * 0.16, semi * 0.75, m); g += Math.cos(a) * du; h += Math.sin(a) * du; }
    const aa = th0 + bend * ss(semi * 0.16, semi * 0.75, u);
    const c1 = c * ctw + n * stw, n1 = n * ctw - c * stw;
    g += -Math.sin(aa) * n1; h += Math.cos(aa) * n1;
    let f = shC + c1, gg = hingeG + g, hh = hingeH + h;
    if (wrap > 0) {
      const [w, top, bot, cz] = sect(tOf(f)), aft = clamp((-S.La * 0.55 - f) / (S.La * 0.8), 0, 1);
      const wm = Math.max(w, S.W * lerp(0.6, 0.2, aft)), z = hh - lerp(cz, cz + S.T * 0.15, aft), tb = Math.max(z > 0 ? top : bot, S.T * 0.32);
      const q = Math.hypot(gg / wm, z / tb) || 1, want = (1.035 + lay) / q;
      gg = lerp(gg, gg * want, wrap); hh = lerp(hh, hh - z + z * want, wrap);
    }
    return W3(f, s * gg, hh);
  };
  const NP = W.np, NS = W.ns, chord = W.chord;
  const blade = (bs, bc, ang, len, wd, order, look, droop) => {
    const cd = Math.cos(ang), sd = Math.sin(ang), VS = [0, 0.3, 0.62, 0.86, 1], WS = [0.62, 0.95, 1, 0.74, 0.16];
    E.grid(3, 5, (i, j) => {
      const v = VS[j], w = (i - 1) * wd * WS[j];
      const u = bs + cd * len * v - sd * w, c = bc + sd * len * v + cd * w;
      const n = (1 - shutK) * (order * 0.0009 * semi - v * v * len * droop + (i === 1 ? 0.0018 : 0)) - 0.004 * semi * (1 - shutK);
      return place(u, c, n, (order > 0 ? order * 0.0105 : order * 0.005 - 0.005) + (i === 1 ? 0.003 : 0));
    }, (i, j) => look(i - 1, VS[j]), s < 0);
  };
  const barsF = S.barsF || 0, fpat = barsF ? PAT.barred : PAT.feather;
  // PRIMARIES, outermost first, off the hand
  for (let k = 0; k < NP; k++) {
    const q = k / (NP - 1), b = [lerp(ht[0], wr[0], q), lerp(ht[1], wr[1], q)];
    const slot = W.slot * 0.075 * (3.5 - k) * (k < 5 ? 1 : 0);
    const open = aM - 0.06 - q * (1.16 + 0.1 * fan) + slot * fan * 0.6, shut = -1.585 + q * 0.03;
    const len = Lp * W.tip[k];
    const up = W.slot > 0.5 && k < 6 ? -0.10 * W.slot * (1 - k / 6) : 0.06;
    blade(b[0], b[1], lerp(open, shut, Math.pow(fo, 0.8)), len, Lp * W.fw * 0.5 * (k < 2 && W.slot > 0.5 ? 0.8 : 1), -k * 0.9, (i, v) => L(C.prim, {
      b: S.primTip ? C.belly : C.featherTip, m: S.primTip ? (v - (k === 0 ? 0.8 : 0.96)) * 20 : -9, u: barsF ? C.under : S.twoTone ? C.under : mixC(C.under, C.prim, 0.4),
      pat: fpat, pu: i, pv: v * (barsF || 1), ps: barsF ? 0.5 : 0.75 }), up);
  }
  // SECONDARIES and the tertials inside them, off the forearm and round the elbow
  for (let k = 0; k < NS; k++) {
    const q = k / (NS - 1), tert = k >= NS - 3;
    const b = q < 0.72 ? [lerp(wr[0], el[0], q / 0.72), lerp(wr[1], el[1], q / 0.72)] : [lerp(el[0], 0, (q - 0.72) / 0.28 * 0.8), lerp(el[1], 0, (q - 0.72) / 0.28 * 0.8)];
    const open = lerp(-1.36 - sw * 0.35, -1.6, q), shut = -1.585;
    const len = chord * (tert ? 1.02 : lerp(0.98, 0.94, q)) * lerp(1, tert ? 1.32 : 1.12, fo);
    blade(b[0], b[1], lerp(open, shut, fo), len, chord * 0.16 * (1 + 0.15 * (1 - fo)) * (semi / chord / 3.7), 3 + k * 0.75, (i, v) => {
      let m = S.secTip ? (v - S.secTip) * 14 : -9;
      if (S.spec && k < 7) m = 1 - Math.abs(v - 0.74) * 5.5;
      if (S.bars && k > 5) m = 1 - Math.abs(v - 0.72) * 9;
      const col = tert ? C.tert : C.sec;
      return L(col, { b: S.spec ? C.spec : tert && !S.bars ? C.fringe : C.featherTip, m: tert && !S.bars ? -9 : m, u: S.twoTone ? C.under : mixC(C.under, col, 0.25), pat: fpat, pu: i, pv: v * (barsF || 1), ps: barsF ? 0.4 : 0.9 });
    }, 0.05);
  }
  // THE ARM: the coverts, a closed section from the leading edge back over the quills, top and underside
  const ST = 12, CH = 12;
  E.grid(CH, ST, (i, j) => {
    const q = j / (ST - 1), inn = q < 0.62;
    // the leading edge is the skin stretched from shoulder to wrist, then the hand
    const k = inn ? q / 0.62 : (q - 0.62) / 0.38, bow = Math.sin(PI * Math.min(1, k)) * (inn ? 0.02 : 0) * semi;
    const b = inn ? [lerp(-S.W * 0.12, wr[0], k), lerp(0, wr[1], k) + bow] : [lerp(wr[0], ht[0] + Math.cos(aM) * lM * 0.9, k), lerp(wr[1], ht[1] + Math.sin(aM) * lM * 0.9, k)];
    const ang = lerp(lerp(-1.6, aM - lerp(1.35, 0.45, clamp((q - 0.5) / 0.5, 0, 1)), ss(0.35, 1, q)), -1.585, fo);
    const cl = chord * lerp(lerp(0.66, 0.6, q), 0.12, ss(0.6, 1, q)) * lerp(1, 1.5 - 0.95 * ss(0, 0.62, q), fo), th = chord * lerp(0.085, 0.03, q);
    // round the section: over the top from the trailing edge, round the nose, back underneath
    const a = i / CH, top = a < 0.6, x = top ? 1 - a / 0.6 : (a - 0.6) / 0.4, xx = Math.pow(x, top ? 1.25 : 1.3);
    const n = (top ? 1 : -0.35) * th * 2.2 * Math.sqrt(Math.max(0, xx)) * (1 - xx) + (top ? 0.0035 : -0.004) + 0.012 * semi * (1 - q) * xx * (1 - xx) * 4 * (1 - shutK);
    const lead = 0.014 * semi, u = b[0] + Math.cos(ang) * (cl * xx) + (inn ? 0 : 0), c = b[1] + lead * (1 - xx) + Math.sin(ang) * (cl * xx);
    return place(u, c, n * (1 - shutK * 0.7), (top ? 0.012 : lerp(-0.07, 0.008, ss(0.55, 0.9, xx))) + lerp(0.122, 0.048, ss(0, 0.62, q)) + (top ? 0.045 * (1 - xx) * Math.min(1, xx * 8) : 0));
  }, (i, j) => {
    const q = j / (ST - 1), a = i / CH, top = a < 0.6, x = top ? 1 - a / 0.6 : (a - 0.6) / 0.4;
    if (!top && x < 0.7) return L(C.covU, { u: C.covU, pat: PAT.scallop, pu: q * 12, pv: x * 4, ps: S.scallop * 0.35 });
    let m = -9;
    if (S.bars) m = 1 - Math.abs(x - 0.86) * 9 - Math.max(0, q - 0.55) * 8;
    if (S === SPECIES.gull) m = -9;
    const tip = ss(0.7, 1, q), last = !top || i === 0;
    return L(mixC(C.cov, C.prim, tip * (S === SPECIES.gull || S === SPECIES.goose ? 0.7 : 0.4)), { b: C.featherTip, m, u: last ? C.cov : C.covU, pat: PAT.scallop, pu: q * 13, pv: last ? 5.35 : x * 5.35, ps: last ? 0 : S.scallop });
  }, s < 0, true);
}

// ── The poses ─────────────────────────────────────────────────────────────────
// Each clip is a function of u, 0..1 through it, giving what differs from standing still.
const sin = Math.sin, cos = Math.cos;
const wob = (u, k, p = 0) => sin((u * k + p) * TAU);             // k whole turns, so a loop closes
const span = (u, a, b, c, d) => ss(a, b, u) * (1 - ss(c, d, u)); // up from a to b, held, down from c to d
const hold = (u, keys) => {                                       // [u, value] steps, quick between
  let v = keys[0][1];
  for (const [t, x] of keys) v = lerp(v, x, ss(t, t + 0.035, u));
  return v;
};
// both feet, on a stride: planted and carried back for `duty` of the cycle, then swung through
function gait(u, reach, lift, duty = 0.62) {
  const one = (p) => {
    const t = p - Math.floor(p);
    if (t < duty) return [lerp(reach, -reach, t / duty), 0, 0];
    const k = (t - duty) / (1 - duty), e = k * k * (3 - 2 * k);
    return [lerp(-reach, reach, e), sin(PI * k) * lift, (1 - k) * 0.9 * sin(PI * Math.min(1, k * 1.4))];
  };
  const a = one(u), b = one(u + 0.5);
  return { lxL: a[0], lzL: a[1], ltL: a[2], lxR: b[0], lzR: b[1], ltR: b[2] };
}
// the wingbeat. u 0 is the wing at the top; it comes down open and goes up half shut.
function beat(u, o) {
  const dn = 0.55, down = u < dn, k = down ? u / dn : (u - dn) / (1 - dn);
  const hgt = down ? cos(PI * k) : -cos(PI * k), lag = cos((u - 0.1) * TAU);
  const rec = down ? 0 : sin(PI * k);
  return { fo: o.fold * rec, di: o.mid + o.amp * hgt, hd: -o.flex * rec + o.cup * (down ? -sin(PI * k) * 0.35 + 0.1 : 0.25) + o.bend * lag * 0.2,
    tw: down ? -0.12 * sin(PI * k) : 0.2 * rec, sw: (down ? -0.12 * sin(PI * k) : 0.5 * rec) + (o.sweep || 0), sp: down ? 1 : 0.35, z: -o.heave * hgt * -1 };
}
const STROKE = {
  goose: { amp: 0.62, mid: 0.12, fold: 0.3, flex: 0.85, cup: 0.5, bend: 1.2, heave: 0.03 },
  gull: { amp: 0.55, mid: 0.2, fold: 0.26, flex: 0.8, cup: 0.7, bend: 1.5, heave: 0.05 },
  pigeon: { amp: 0.95, mid: 0.2, fold: 0.42, flex: 0.7, cup: 0.4, bend: 1, heave: 0.03 },
  hawk: { amp: 0.6, mid: 0.12, fold: 0.34, flex: 0.7, cup: 0.4, bend: 1.2, heave: 0.05 },
  peregrine: { amp: 0.5, mid: 0.04, fold: 0.22, flex: 0.45, cup: 0.3, bend: 0.8, heave: 0.02, sweep: 0.18 },
  vulture: { amp: 0.62, mid: 0.24, fold: 0.3, flex: 0.8, cup: 0.4, bend: 1.6, heave: 0.05 },
  heron: { amp: 0.62, mid: 0.06, fold: 0.26, flex: 0.9, cup: 1.1, bend: 1.8, heave: 0.02 },
  duck: { amp: 0.72, mid: 0.08, fold: 0.34, flex: 0.6, cup: 0.35, bend: 0.8, heave: 0.02, sweep: 0.1 },
  songbird: { amp: 0.88, mid: 0.14, fold: 0.44, flex: 0.6, cup: 0.35, bend: 0.8, heave: 0.03, sweep: 0.14 },
};
const GLIDE = {
  goose: { di: 0.06, hd: -0.3, sp: 0.7 }, gull: { di: 0.2, hd: -0.42, sp: 0.4 }, pigeon: { di: 0.62, hd: 0.1, sp: 0.7, tf: 0.5 },
  hawk: { di: 0.08, hd: 0.16, sp: 1.3, tf: 1 }, peregrine: { di: 0.02, hd: -0.06, sw: 0.25, sp: 0.3 },
  vulture: { di: 0.3, hd: 0.14, sp: 1.35, tf: 0.5 }, heron: { di: 0.06, hd: -0.6, sp: 0.9 }, duck: { di: 0.0, hd: -0.35, sw: 0.1, sp: 0.4 },
  songbird: { di: 0.1, hd: -0.12, sw: 0.2, sp: 0.5 },
};
const FLOATS = { wet: 1, tuck: 1 };

function posed(sp, S, clip, u) {
  const st = STROKE[sp], air = { air: 1, tuck: 1 };
  const raptor = sp === 'hawk' || sp === 'peregrine', mv = MOVES[sp], legs = S.leg.tib + S.leg.tar;
  const breathe = { puff: 0.06 * wob(u, 2) };
  switch (clip) {
    // ── standing about ──
    case 'stand': case 'float': {
      const w = clip === 'float';
      const look = hold(u, [[0, 0.1], [0.16, 0.65], [0.38, -0.2], [0.55, -0.75], [0.78, 0.1]]);
      const hunch = sp === 'vulture' ? { nx: -0.2, nz: -0.24, puff: 0.35 } : {};
      return { ...breathe, hy: look, hr: 0.12 * look, nx: 0.02 * wob(u, 1), nz: -0.03 + 0.03 * wob(u, 1, 0.3), roll: 0.02 * wob(u, 1), ty: 0.05 * wob(u, 3) * span(u, 0.6, 0.65, 0.8, 0.85),
        lid: span(u, 0.35, 0.365, 0.37, 0.39) + span(u, 0.76, 0.775, 0.78, 0.8), ...hunch, ...(w ? { ...FLOATS, z: 0.012 * wob(u, 2), pitch: 0.02 * wob(u, 1), nz: 0.02 * wob(u, 1) - 0.08 } : { sway: 0.08 * wob(u, 1) }) };
    }
    case 'walk': {
      const reach = mv.gait.stride * 0.62 / 2 / legs, D = { goose: [0.11, 0.05], duck: [0.17, 0.1], pigeon: [0.03, 0.03], gull: [0.05, 0.04], vulture: [0.12, 0.06], heron: [0.02, 0.01], songbird: [0.09, 0.07] }[sp] || [0.05, 0.03];
      const g = gait(u, reach, { heron: 0.42, pigeon: 0.22, vulture: 0.3 }[sp] || 0.24);
      const o = { ...g, roll: D[0] * wob(u, 1, 0.05), yaw: D[1] * wob(u, 1, 0.3), sway: -0.3 * wob(u, 1, 0.05) * (D[0] > 0.08 ? 1 : 0.4), z: 0.02 * wob(u, 2, 0.1), ty: -D[1] * wob(u, 1, 0.3) };
      // a pigeon's head stands still in the world and then shoots forward, twice a stride; a goose nods
      const v = (u * 2) % 1, thrust = v < 0.7 ? lerp(0.5, -0.5, v / 0.7) : lerp(-0.5, 0.5, ss(0.7, 1, v));
      const bob = { pigeon: mv.gait.stride * 0.5 * 0.7 / S.neck.len, heron: 0.1, goose: 0.045, gull: 0.06, duck: 0.08, vulture: 0.12, songbird: 0.12 }[sp] || 0.05;
      o.nx = bob * thrust; o.nz = -bob * 0.25 * Math.abs(thrust); o.hp = 0.04 * thrust;
      if (sp === 'heron') { o.nx += 0.1; o.nz -= 0.08; }
      return o;
    }
    case 'alert': case 'walert': {
      const w = clip === 'walert', look = hold(u, [[0, 0.9], [0.28, 0.2], [0.5, -0.8], [0.8, -0.1]]);
      const up = { goose: 0.12, heron: 0.3, vulture: 0.35, duck: 0.16, pigeon: 0.14, gull: 0.22, songbird: 0.18 }[sp] ?? 0.12;
      return { nx: -0.14 - (sp === 'heron' ? 0.1 : 0), nz: up, nb: 0.25, na: 0.1, hy: look, puff: -0.25, npuff: -0.2, ...(w ? FLOATS : { z: 0.03, pitch: raptor ? 0 : 0.1 }) };
    }
    case 'sentinel': {
      const look = hold(u, [[0, 1.0], [0.2, 0.35], [0.36, -0.4], [0.56, -1.15], [0.8, -0.1]]);
      return { nx: -0.2, nz: 0.115, nb: 0.35, na: 0.2, hy: look, hp: 0.05, pitch: 0.13, z: 0.03, puff: -0.2, npuff: -0.15, lid: span(u, 0.35, 0.36, 0.365, 0.38) };
    }
    case 'preen': case 'wpreen': {
      // round over the right shoulder, working along the feathers, with a rub on the oil gland
      const w = clip === 'wpreen', nib = wob(u, 14) * 0.5, along = 0.5 + 0.5 * wob(u, 1), r = raptor || sp === 'pigeon' || sp === 'gull' || sp === 'duck';
      const b = S.pose, k = r ? 1.25 : 1, len = S.neck.len;
      const tx = (-S.Lf * 0.5 - along * S.La * 0.5) / len, tg = (S.W * 1.02) / len, tz = (S.T * 0.55 + S.head.h * 0.8) / len;
      return { nx: tx * (sp === 'heron' ? 1 : 1) - b.nx, ny: tg * k, nz: tz - b.nz + 0.02 * nib, na: -0.3, nb: 0.3, hy: 2.55 + 0.12 * nib, hp: -0.55 - 0.1 * along, hr: -0.5, gape: 0.09 + 0.09 * nib,
        lid: 0.6, puff: 0.35, npuff: 0.3, foR: 0.93, yaw: 0.05, roll: 0.05, ty: 0.12 * wob(u, 2), ...(w ? { ...FLOATS } : {}) };
    }
    case 'sleep': case 'wsleep': {
      const w = clip === 'wsleep', len = S.neck.len, b = S.pose;
      if (raptor) return { puff: 0.7, npuff: 0.6, nx: -0.1, nz: -0.25, lid: 1, hp: -0.2, lzR: 0.42, lxR: 0.05, roll: -0.04, sway: -0.35 };
      return { nx: (-S.Lf * 0.55) / len - b.nx, ny: S.W * 0.62 / len, nz: (S.T * 0.85 + S.head.h * 0.5) / len - b.nz, na: -0.1, nb: 0.1, nl: 0.36, hy: 2.8, hp: -0.42, lid: 1, puff: 0.55 + 0.08 * wob(u, 1), npuff: 0.4,
        ...(w ? { ...FLOATS, yaw: 0.05 * wob(u, 1) } : { lzR: 0.6, lxR: -0.1, ltR: 1.2, sway: 0.42, roll: 0.05 }) };
    }
    case 'sit': {
      const low = -(S.stand - S.B * 0.98) / S.stand;
      return { ...breathe, z: low, pitch: -S.tilt * 0.85, lxL: 0.12, lxR: 0.12, puff: 0.4 + 0.05 * wob(u, 2), npuff: 0.15, nx: -0.12, nz: -0.16 + 0.02 * wob(u, 1), hy: hold(u, [[0, 0.3], [0.4, -0.4], [0.75, 0.1]]), lid: 0.35 + 0.65 * span(u, 0.5, 0.6, 0.7, 0.74) };
    }
    case 'flap': case 'wflap': {
      // up tall and four or five big beats on the spot, then a waggle and shut
      const w = clip === 'wflap', on = span(u, 0.05, 0.2, 0.78, 0.92), n = 6, b = beat((u * n) % 1, { amp: 0.75, mid: 0.35, fold: 0.18, flex: 0.6, cup: 0.4, bend: 1, heave: 0 });
      const rise = on * (raptor ? 0.15 : w ? 0.95 : 0.72);
      return { ...b, fo: lerp(1, b.fo, on), pitch: rise, z: on * (w ? 0.42 : 0.16), nz: 0.06 * on, nx: -0.1 * on, nb: 0.2 * on, hp: 0.1 * on, tf: on, tp: -0.2 * on, puff: 0.3 * span(u, 0.85, 0.9, 0.95, 1), roll: 0.12 * wob(u, 14) * span(u, 0.84, 0.88, 0.93, 0.98), ...(w ? { wet: 1, tuck: 1 - on * 0.6 } : {}) };
    }
    case 'stretch': {
      // a wing and the leg on the same side, both reached out behind
      const k = span(u, 0.08, 0.36, 0.66, 0.92), q = 1 + 0.06 * wob(u, 9) * k;
      return { foR: 1 - 0.96 * k * q, diR: ({ hawk: -0.2, peregrine: 0.14, goose: -0.38, duck: -0.3 }[sp] ?? -0.5) * k, hdR: (S.tilt > 0.6 ? 0 : -0.25) * k, swR: 0.85 * k, spR: 1, lxR: -0.52 * k, lzR: 0.34 * k, ltR: 1.5 * k, sway: -0.5 * k, roll: -0.05 * k, nx: 0.12 * k, nz: -0.06 * k, tf: 0.9 * k, ty: 0.15 * k };
    }
    case 'rouse': {
      // every feather up, a shake from the head back, and down
      const k = span(u, 0.02, 0.3, 0.72, 1), sh = span(u, 0.28, 0.36, 0.66, 0.8);
      return { puff: 1.15 * k, npuff: 0.9 * k, roll: 0.17 * wob(u, 7) * sh, hr: 0.6 * wob(u, 7, 0.12) * sh, ty: 0.3 * wob(u, 7, 0.4) * sh, fo: 1 - 0.13 * k, di: 0.1 * k, nz: -0.06 * k, lid: k * 0.5, tf: 0.5 * k };
    }
    case 'tailwag': case 'wtailwag': return { ty: 0.55 * wob(u, 6) * span(u, 0.05, 0.15, 0.75, 1), yaw: 0.05 * wob(u, 6, 0.3) * span(u, 0.05, 0.15, 0.75, 1), tf: 0.4 * span(u, 0, 0.15, 0.75, 1), puff: 0.2 * span(u, 0, 0.2, 0.7, 1), ...(clip === 'wtailwag' ? FLOATS : {}) };
    case 'fold': { const k = 1 - ss(0.15, 1, u); return { fo: 1 - k * 0.95, di: 0.85 * k, hd: 0.2 * k, pitch: 0.2 * k, z: -0.12 * sin(PI * Math.min(1, u * 1.5)) * (1 - u), lxL: 0.1 * k, lxR: 0.1 * k, tf: k, sp: 1, nz: 0.05 * k }; }
    case 'launch': { const k = ss(0, 1, u); return { fo: 1 - k, di: 1.0 * k, hd: 0.2 * k, z: -0.24 * sin(PI * Math.min(1, u * 1.2)), pitch: 0.12 * k - 0.1 * sin(PI * u), nx: 0.2 * k, nz: -0.1 * k, sp: 1, tf: k * 0.6 }; }

    // ── the goose ──
    case 'graze': {
      // the head swept low side to side, plucking: a grip, a tug back, on to the next
      const p = (u * 9) % 1, tug = span(p, 0.25, 0.4, 0.5, 0.8), sweep = 0.38 * wob(u, 1), sweep2 = 0.1 * wob(u, 3);
      const b = S.pose, reach = (0.60 - 0.05 * tug);
            return { pitch: -0.2, z: -0.05, nx: reach - b.nx - 0.02 * wob(u, 9), ny: sweep + sweep2, nz: -0.8 - b.nz, bz: 0.004 + 0.02 * tug, bw: 1, na: -1.2, nb: -1.55, hp: -1.02 + 0.16 * tug, hy: (sweep + sweep2) * 0.9 + 0.25 * tug, hr: 0.3 * tug, gape: 0.24 * span(p, 0.0, 0.12, 0.2, 0.3), tp: 0.1, lxL: 0.07, lxR: -0.09, tf: 0.15 };
    }
    case 'hiss': {
      // neck out low and level, bill open, the wings held off the body
      const lunge = 0.1 * wob(u, 2);
      return { nx: 0.5 + lunge, nz: -0.72 + 0.04 * wob(u, 4), na: -1.0, nb: -0.7, hp: 0.04, hy: 0.1 * wob(u, 2, 0.2), gape: 0.42 + 0.1 * wob(u, 4), fo: 0.74, di: 0.3, sp: 0.4, npuff: 0.3, puff: 0.3, pitch: -0.08, tf: 0.7, tp: 0.15, lxL: 0.1, lxR: -0.1 };
    }
    case 'pump': return { nx: 0.05 + 0.1 * wob(u, 3), nz: -0.02 + 0.12 * wob(u, 3, 0.25), na: 0.1, hp: 0.28 + 0.22 * wob(u, 3, 0.2), hy: 0.25 * wob(u, 1), gape: 0.12 + 0.12 * Math.max(0, wob(u, 3)), pitch: 0.06 };
    case 'honk': {
      const c = [0.18, 0.4, 0.62], g = c.reduce((s, t) => s + span(u, t, t + 0.04, t + 0.08, t + 0.15), 0), k = span(u, 0.02, 0.14, 0.8, 0.96);
      return { nx: 0.02 * k + 0.07 * g, nz: 0.1 * k - 0.02 * g, nb: 0.25 * k, na: 0.15 * k, hp: 0.24 * k - 0.08 * g, gape: 0.62 * g, npuff: 0.18 * g, pitch: 0.08 * k };
    }

    // ── the gull ──
    case 'longcall': {
      // the bow, bill to the breast; then the head thrown right up and the whole bird shaking with it
      const bow = span(u, 0.05, 0.16, 0.24, 0.36), up = span(u, 0.28, 0.42, 0.84, 0.97), c = 0.5 + 0.5 * wob(u, 12);
      return { nx: 0.3 * bow + 0.08 * up, nz: -0.75 * bow + 0.16 * up, na: -0.5 * bow + 0.2 * up, nb: -0.7 * bow, hp: -1.1 * bow + 0.95 * up, gape: 0.4 * bow * c + 0.62 * up * (0.45 + 0.55 * c), npuff: 0.5 * up * c, pitch: -0.12 * bow + 0.05 * up, fo: 1 - 0.08 * up, z: 0.02 * up };
    }
    case 'paddlefoot': {
      // treading the turf to bring the worms up, watching for one
      const l = Math.max(0, wob(u, 3)), r = Math.max(0, wob(u, 3, 0.5));
      return { lzL: 0.2 * l, lzR: 0.2 * r, ltL: 0.3 * l, ltR: 0.3 * r, roll: 0.035 * wob(u, 3), nx: 0.2, nz: -0.16, hp: -0.5, na: -0.3, pitch: -0.08, sway: 0.1 * wob(u, 3) };
    }
    case 'peck': {
      const k = span(u, 0.06, 0.2, 0.28, 0.42) + span(u, 0.5, 0.62, 0.68, 0.82), b = S.pose;
      return { pitch: -(S.tilt + 0.62) * k, z: -0.06 * k, x: -0.05 * k, nx: (0.78 - b.nx) * k, nz: -1.2 * k, bz: 0.002, bw: ss(0.5, 1, k), na: -1.0 * k, nb: -1.3 * k, hp: -1.25 * k, gape: 0.16 * span(u, 0.18, 0.22, 0.25, 0.3), tp: 0.1 * k, hy: 0.4 * (1 - k) * wob(u, 1), lxL: 0.06, lxR: -0.06 };
    }

    // ── the pigeon ──
    case 'coo': {
      // the bowing coo: throat blown up, bow and rise, the tail fanned and swept along the ground
      const b = 0.5 - 0.5 * wob(u, 2, 0.25);
      return { npuff: 1.1, puff: 0.25, nx: -0.08 + 0.26 * b, nz: -0.1 - 0.42 * b, na: -0.35 * b, hp: -0.55 * b - 0.1, pitch: -0.1 - 0.34 * b, yaw: 0.75 * wob(u, 1), hy: 0.0, tf: 0.95 * b, tp: -0.22 - 0.1 * b, ...gait(u * 2, 0.16, 0.2) };
    }
    case 'sunwing': return { z: -(S.stand - S.B * 1.02) / S.stand, pitch: -S.tilt, roll: 0.3, foR: 0.22, diR: 0.95 + 0.03 * wob(u, 1), hdR: 0.2, spR: 1, nx: -0.12, nz: -0.2, lid: 0.7, puff: 0.6, tf: 0.8, lxL: 0.1, lxR: 0.2 };

    // ── the starling ──
    case 'probe': {
      // u is how deep: lean, bill into the turf, and then opened in the ground to prise it apart
      const k = ss(0, 0.62, u), o = ss(0.66, 1, u), b = S.pose;
      return { pitch: -(S.tilt + 0.5) * k, z: -0.1 * k, x: -0.06 * k, nx: (0.8 - b.nx) * k, nz: -1.25 * k, bz: -0.009 * ss(0.5, 1, k), bw: ss(0.45, 1, k), na: -1.0 * k, nb: -1.3 * k, hp: -1.2 * k, gape: 0.34 * o, tp: 0.12 * k };
    }
    case 'sing': {
      // head up, throat bristling, and the half-open wings waved beside it
      const k = 0.75 + 0.25 * wob(u, 1), w = 0.5 + 0.5 * wob(u, 6), t = 0.5 + 0.5 * wob(u, 14);
      return { nx: -0.06, nz: 0.12, na: 0.1, hp: 0.38 + 0.08 * wob(u, 2), hy: 0.25 * wob(u, 1), gape: 0.2 + 0.3 * t, npuff: 1.1 * k, fo: 0.8 - 0.1 * w, di: 0.05 + 0.35 * w, sw: 0.4, sp: 0.5, tp: -0.12, pitch: 0.06 };
    }

    // ── the hunters ──
    case 'scan': {
      // the body still and the head going round in snaps, tilting to look up and down
      const y = hold(u, [[0, 0.2], [0.09, 1.1], [0.2, 0.5], [0.3, -0.3], [0.38, -1.2], [0.52, -0.7], [0.62, 0.1], [0.74, 1.5], [0.88, 0.2]]);
      const t = hold(u, [[0, -0.1], [0.2, -0.45], [0.38, 0.1], [0.52, -0.5], [0.74, 0.15], [0.88, -0.1]]);
      return { ...breathe, hy: y, hp: t, hr: hold(u, [[0, 0], [0.3, 0.3], [0.52, -0.25], [0.74, 0]]), lid: span(u, 0.29, 0.3, 0.31, 0.325) + span(u, 0.73, 0.74, 0.75, 0.765), ty: 0.03 * wob(u, 1) };
    }
    case 'bob': return { nz: 0.42 * Math.abs(wob(u, 1.5)) * span(u, 0, 0.1, 0.85, 1), nx: 0.12 * wob(u, 3) * span(u, 0, 0.1, 0.85, 1), hp: -0.18, hy: 0.15 };
    case 'feak': {
      // the bill wiped on the perch, one side and then the other
      const k = span(u, 0.05, 0.2, 0.8, 0.95), s = wob(u, 3);
      return { pitch: -1.1 * k, nx: 0.5 * k, nz: -0.95 * k, na: -0.6 * k, nb: -1.3 * k, hp: -0.8 * k, hy: 0.6 * s * k, hr: 0.8 * s * k, z: -0.06 * k, tp: 0.25 * k, fo: 1 - 0.04 * k };
    }
    case 'warble': {
      // both wings up over the back until the wrists nearly touch
      const k = span(u, 0.08, 0.38, 0.62, 0.92);
      return { fo: 1 - 0.62 * k, di: 1.3 * k, hd: 0.5 * k, pitch: -0.5 * k, nx: 0.3 * k, nz: -0.3 * k, tf: k, sp: 0.8 };
    }

    // ── the vulture ──
    case 'sun': return { pitch: 0.18, fo: 0.02, di: 0.12 + 0.03 * wob(u, 1), hd: -0.12, tw: -0.95, sp: 1.3, nx: -0.1, nz: 0.12, hy: hold(u, [[0, 0.5], [0.4, -0.5], [0.8, 0.2]]), tf: 0.9, tp: -0.2, lxL: 0.05, lxR: -0.05 };
    case 'tug': {
      const p = (u * 2) % 1, pull = span(p, 0.45, 0.6, 0.66, 0.8), dip = 1 - pull, b = S.pose;
      return { pitch: -0.75 + 0.3 * pull, z: -0.05 + 0.04 * pull, x: -0.1 * pull, nx: 0.82 - b.nx - 0.3 * pull, nz: -1.12 * dip - 0.6 * pull, bz: 0.01, bw: dip, na: -0.4, nb: -1.0, hp: -1.1 + 0.4 * pull, hy: 0.35 * wob(u, 6) * pull, gape: 0.15 * dip, fo: 1 - 0.14 * pull, di: 0.2 * pull, tf: 0.4, lxL: 0.12, lxR: -0.1 };
    }
    case 'squabble': {
      const k = span(u, 0.04, 0.2, 0.72, 0.95), j = 0.5 + 0.5 * wob(u, 4);
      return { fo: 1 - 0.75 * k, di: (0.55 + 0.3 * j) * k, hd: -0.2 * k, sp: 1, pitch: (0.1 - 0.3 * j) * k, z: 0.18 * k * Math.abs(wob(u, 2)), nx: 0.25 * j * k, nz: 0.15 * k * (1 - j), hp: -0.2 * k, gape: 0.5 * k, lxL: 0.3 * k * j, lzL: 0.25 * k * j, tf: k };
    }

    // ── the heron ──
    case 'freeze': return { nx: 0.02 + 0.012 * wob(u, 1), nz: 0.0, hp: -0.16, hy: 0.06 * wob(u, 1, 0.2), lid: span(u, 0.6, 0.61, 0.615, 0.63) };
    case 'strike': {
      // leans over the water by inches, the neck wound back; then it's there and back with a fish
      const aim = ss(0.04, 0.42, u), hit = span(u, 0.5, 0.525, 0.56, 0.64), after = ss(0.6, 0.68, u), gulp = span(u, 0.7, 0.76, 0.88, 0.96), out = 1 - ss(0.62, 0.95, u), a = aim * out;
      return { pitch: -0.4 * a - 0.5 * hit, z: -0.1 * a - 0.08 * hit, nx: 0.12 * a + 0.5 * hit - 0.05 * gulp, nz: -0.3 * a - 1.12 * hit + 0.2 * gulp, na: -0.5 * a - 1.0 * hit, nb: -0.2 * a - 0.8 * hit, hp: -0.55 * a - 0.55 * hit + 1.0 * gulp, gape: 0.25 * span(u, 0.49, 0.51, 0.54, 0.57) + 0.14 * gulp * (0.5 + 0.5 * wob(u, 14)), npuff: 0.5 * gulp * (0.5 + 0.5 * wob(u, 10)), fo: 1 - 0.18 * hit, di: 0.2 * hit, lxL: 0.1 * a, lxR: -0.12 * a, hr: 0.12 * after * out };
    }

    // ── on the water ──
    case 'dabble': {
      const k = span(u, 0.08, 0.22, 0.74, 0.9);
      return { ...FLOATS, pitch: -0.12 * k, nx: 0.42 * k, nz: (-0.95 - (S.pose.nz - 0.8)) * k, na: -1.15 * k, nb: -1.3 * k, hp: -0.8 * k, hy: 0.35 * wob(u, 3) * k, gape: 0.1 * k * (0.5 + 0.5 * wob(u, 14)), ty: 0.12 * wob(u, 4) * k };
    }
    case 'upend': {
      // tail to the sky, feet paddling to hold it there
      const k = span(u, 0.06, 0.2, 0.8, 0.94);
      return { ...FLOATS, tuck: 1 - 0.0 * k, pitch: -1.42 * k, z: 0.06 * k, nx: (0.1 - S.pose.nx) * k, nz: (-0.98 - S.pose.nz) * k, na: -1.1 * k, nb: -2.3 * k, hp: -1.45 * k, ty: 0.22 * wob(u, 5) * k, roll: 0.1 * wob(u, 3) * k, tf: 0.5 * k, tp: 0.12 * k };
    }
    case 'drink': {
      const dip = span(u, 0.08, 0.24, 0.32, 0.48), up = span(u, 0.42, 0.56, 0.8, 0.96);
      return { ...FLOATS, nx: 0.4 * dip, nz: -0.72 * dip + 0.07 * up, na: -0.7 * dip, nb: -0.8 * dip, hp: -0.55 * dip + 0.62 * up, gape: 0.1 * dip + 0.05 * up * (0.5 + 0.5 * wob(u, 9)) };
    }
    case 'headtoss': {
      // the drake's show: up off the water, head thrown back, tail cocked, a shake
      const t = span(u, 0.2, 0.32, 0.4, 0.54), s = span(u, 0.55, 0.62, 0.84, 0.95);
      return { ...FLOATS, pitch: 0.42 * t, z: 0.3 * t, nx: -0.4 * t, nz: -0.1 * t + 0.1 * s, nb: 0.7 * t, hp: 1.0 * t + 0.2 * s, gape: 0.35 * t, tp: 0.6 * t, tf: 0.8 * t, npuff: 0.6 * s, hr: 0.35 * wob(u, 9) * s, ty: 0.3 * wob(u, 9) * s };
    }

    // ── in the air ──
    case 'fly': return { ...air, ...beat(u, st), tf: 0.12, nz: 0.02 * wob(u, 1, 0.1) };
    case 'glide': return { ...air, fo: 0.02, ...GLIDE[sp], di: GLIDE[sp].di + 0.03 * wob(u, 1), tf: GLIDE[sp].tf || 0.2, hy: raptor || sp === 'vulture' ? 0.4 * wob(u, 1) : 0 };
    case 'run': {
      // feet slapping down under the first hard beats
      const g = gait(u, 0.5, 0.34, 0.5), b = beat(u, { ...st, amp: st.amp * 1.1, mid: st.mid + 0.16 });
      return { air: 1, ...b, ...g, pitch: 0.16, tf: 0.8, nz: 0.06 };
    }
    case 'land': {
      // braking: body up, tail spread, wings cupped and beating forward, feet out in front
      const b = beat(u, { ...st, amp: st.amp * 0.62, mid: 0.52, fold: st.fold * 0.7 });
      return { air: 1, ...b, pitch: 0.55, tw: b.tw + 0.45, tf: 1.1, tp: -0.45, lxL: 0.72, lxR: 0.8, lzL: 0.2, lzR: 0.26, ltL: -0.55, ltR: -0.55, nx: -0.12, nz: 0.18, hp: -0.12, na: 0.35 };
    }
    case 'stoop': return { ...air, fo: sp === 'peregrine' ? 0.82 : 0.6, di: -0.1, sw: 0.5, sp: 0, tf: 0, pitch: -0.1, puff: -0.4 };
  }
  return null;
}

// ── What the GPU layer asks for ───────────────────────────────────────────────
const RIGS = new Map();
/**
 * A species' rig: its triangles, its looks, and `row(k)` to work out one pose of the table. `clips` says
 * where each clip's rows start. Made once a species.
 */
export function birdRig(sp) {
  if (RIGS.has(sp)) return RIGS.get(sp);
  const S = SPECIES[sp];
  if (!S) { RIGS.set(sp, null); return null; }
  const C = {};
  for (const k in S.col) C[k] = hex(S.col[k]);
  if (S.breast) C.breast = hex(S.breast);
  if (S.spec) C.spec = hex(S.spec);
  if (S.eyeRing) C.eyeRing = hex(S.eyeRing);
  if (S.belly.rumpCol) C.rumpCol = hex(S.belly.rumpCol);
  const clips = {}; let rows = 0; const table = [];
  for (const c of clipsOf(sp)) {
    const d = CLIPS[c];
    clips[c] = { at: rows, n: d.rows, loop: !!d.loop };
    for (let k = 0; k < d.rows; k++) table.push([c, d.loop ? k / d.rows : k / (d.rows - 1)]);
    rows += d.rows;
  }
  const E = emitter();
  const poseOf = (clip, u) => { const p = posed(sp, S, clip, u); if (!p) throw new Error('bird-rig: ' + sp + ' has no ' + clip); return { ...REST, ...p }; };
  const first = [];
  E.begin(first); build(S, poseOf(table[0][0], table[0][1]), E, C); E.first = false;
  const verts = E.n, index = new Uint16Array(E.idx), pos = new Float32Array(verts * 3), nrm = new Float32Array(verts * 3);
  // vertices shared across a seam or a closed end are welded for their normals only
  const solve = (P) => {
    E.begin(pos); build(S, P, E, C);
    nrm.fill(0);
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (const o of [a, b, c]) { nrm[o] += x; nrm[o + 1] += y; nrm[o + 2] += z; }
    }
    for (let i = 0; i < E.weld.length; i += 2) {
      const a = E.weld[i] * 3, b = E.weld[i + 1] * 3;
      for (let e = 0; e < 3; e++) { const v = nrm[a + e] + nrm[b + e]; nrm[a + e] = v; nrm[b + e] = v; }
    }
    return { pos, nrm };
  };
  const rig = { sp, verts, index, looks: E.look, clips, rows, table, fringe: C.fringe, pose: (clip, u, extra) => solve({ ...poseOf(clip, u), ...extra }), row: (k) => solve(poseOf(table[k][0], table[k][1])) };
  RIGS.set(sp, rig);
  return rig;
}
/** A clip at `u` cycles, as two rows of the table and how far between them. */
export function rigRows(rig, clip, u, out, o) {
  const c = rig.clips[clip];
  if (!c) return false;
  const x = c.loop ? (u - Math.floor(u)) * c.n : clamp(u, 0, 1) * (c.n - 1), k = Math.min(c.n - 1, Math.floor(x));
  out[o] = c.at + k; out[o + 1] = c.at + (c.loop ? (k + 1) % c.n : Math.min(c.n - 1, k + 1)); out[o + 2] = x - k;
  return true;
}
